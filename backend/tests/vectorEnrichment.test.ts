import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {enrichVectorCards, VECTOR_METADATA_CONCURRENCY} from '../src/services/vectorEnrichment';
import {createStatelessVectorHandler} from '../src/services/statelessVector';
import {retainVectorResponse, withVectorExecution} from '../src/services/vectorExecution';
import {createVectorProcessingBudget} from '../src/services/vectorDeadline';
import {DatabaseError} from '../src/database/errors';
import {providerReply} from '../src/database/chatValidation';
import type {HydrationDependencies} from '../src/services/recommendationHydration';
import {integrated} from './chatVectorFixture';
import {Clock, setup, deferred, flush, alice, reply} from './savedChatTransactionFixture';
const options={userId:1,preferredDifficulty:'Any' as const};
const candidates=[{rankPosition:1,gameTitle:'Alpha',matchRationale:'Original alpha reason',sessionLength:'20 mins',platforms:['PC']},{rankPosition:2,gameTitle:'Beta',matchRationale:'Original beta reason'},{rankPosition:3,gameTitle:'Gamma'}];
function deps(){const events:string[]=[];const dependencies:HydrationDependencies={rawg:{searchGames:async title=>({games:[{external_api_id:String(candidates.findIndex(c=>c.gameTitle===title)+1),api_source:'igdb'}]}),getGameDetails:async id=>({external_api_id:id,api_source:'igdb',title:'Provider title',rating:4.2,cover_image_url:'https://fixture.invalid/image',platforms:'PC'})},cacheGame:async game=>{events.push('cache:'+game.id);return Number(game.id)+10;},recordRecommendation:async(_user,game,rank)=>{events.push('history:'+game+':'+rank);return game+100;},difficultyLabel:()=>null};return {dependencies,events};}

test('bounded metadata workers preserve deterministic candidate order and validated text',async()=>{
 const f=deps(),gates=[deferred<Record<string,unknown>>(),deferred<Record<string,unknown>>(),deferred<Record<string,unknown>>()];let active=0,max=0;const started:number[]=[];
 f.dependencies.rawg.getGameDetails=async id=>{const index=Number(id)-1;started.push(index);active++;max=Math.max(max,active);try{return await gates[index].promise;}finally{active--;}};
 const work=enrichVectorCards(candidates,options,f.dependencies);await flush();assert.deepEqual(started,[0,1]);gates[1].resolve({external_api_id:'2',api_source:'igdb',title:'Provider beta',rating:3});await flush();assert.deepEqual(started,[0,1,2]);gates[2].resolve({external_api_id:'3',api_source:'igdb'});gates[0].resolve({external_api_id:'1',api_source:'igdb',title:'Canonical alpha'});
 const result=await work;assert.ok(max<=VECTOR_METADATA_CONCURRENCY);assert.deepEqual(result.map(c=>c.title),['Alpha','Beta','Gamma']);assert.deepEqual(result.map(c=>c.rankPosition),[1,2,3]);assert.equal(result[0].matchRationale,'Original alpha reason');assert.equal(result[0].sessionLength,'20 mins');assert.deepEqual(f.events,['cache:1','history:11:1','cache:2','history:12:2','cache:3','history:13:3']);
});
test('one shared deadline retains completed partial metadata but does not give a late game a fresh budget',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});const f=deps(),clock=new Clock(),gates=[deferred<Record<string,unknown>>(),deferred<Record<string,unknown>>(),deferred<Record<string,unknown>>()];let calls=0;
 f.dependencies.rawg.getGameDetails=async id=>{calls++;return gates[Number(id)-1].promise;};
 const work=enrichVectorCards(candidates,options,f.dependencies,{now:()=>clock.now()});await flush();clock.advance(3000);t.mock.timers.tick(3000);gates[0].resolve({external_api_id:'1',api_source:'igdb',rating:4});gates[1].resolve({external_api_id:'2',api_source:'igdb',cover_image_url:'https://fixture.invalid/beta'});await flush();assert.equal(calls,3);
 clock.advance(2000);t.mock.timers.tick(2000);const result=await work,copy=structuredClone(result);assert.equal(result[0].rawgExternalId,'1');assert.equal(result[1].rawgExternalId,'2');assert.equal(result[2].rawgExternalId,null);assert.deepEqual(f.events,[]);
 gates[2].resolve({external_api_id:'3',api_source:'igdb'});await flush();assert.deepEqual(result,copy);assert.deepEqual(f.events,[]);
});
test('partial malformed optional metadata never discards valid external IDs, images or generated text',async()=>{
 const f=deps();f.dependencies.rawg.getGameDetails=async()=>({external_api_id:'42',api_source:'igdb',title:[],description:'x'.repeat(50000),cover_image_url:'https://fixture.invalid/cover',rating:'bad',platforms:['PC',null,{},'Switch'],difficulty:'Variable'});f.dependencies.cacheGame=async()=>{throw Error('Optional cache unavailable');};
 const [card]=await enrichVectorCards([candidates[0]],options,f.dependencies);assert.equal(card.title,'Alpha');assert.equal(card.rawgExternalId,'42');assert.equal(card.internalGameId,null);assert.equal(card.rating,null);assert.equal(card.coverUrl,'https://fixture.invalid/cover');assert.deepEqual(card.platforms,['PC','Switch']);assert.equal(card.difficulty,'Variable');assert.equal(card.description?.length,12000);
});
test('missing metadata yields nullable unknown fields without fabricated identifiers or ratings',async()=>{
 const f=deps();f.dependencies.rawg.searchGames=async()=>({games:[]});const [card]=await enrichVectorCards([candidates[2]],options,f.dependencies);
 assert.equal(card.rawgExternalId,null);assert.equal(card.internalGameId,null);assert.equal(card.recommendationId,null);assert.equal(card.rating,null);assert.equal(card.sessionLength,'30 mins');assert.equal(card.difficulty,'Medium');assert.deepEqual(card.platforms,[]);assert.deepEqual(f.events,[]);
});
test('optional writes keep their two-second cap and also share the remaining total enrichment budget',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});const f=deps(),clock=new Clock(),cacheA=deferred<number>(),historyA=deferred<number>(),cacheB=deferred<number>();let signalB:AbortSignal|undefined;
 f.dependencies.cacheGame=async(game,signal)=>{f.events.push('cache:'+game.id);if(game.id==='1')return cacheA.promise;signalB=signal;return cacheB.promise;};f.dependencies.recordRecommendation=async()=>{f.events.push('history');return historyA.promise;};
 const work=enrichVectorCards(candidates.slice(0,2),options,f.dependencies,{now:()=>clock.now()});await flush();clock.advance(1500);t.mock.timers.tick(1500);cacheA.resolve(11);await flush();clock.advance(2000);t.mock.timers.tick(2000);await flush();assert.deepEqual(f.events,['cache:1','history','cache:2']);
 clock.advance(1500);t.mock.timers.tick(1500);const cards=await work;assert.equal(cards[0].internalGameId,11);assert.equal(cards[0].recommendationId,null);assert.equal(cards[1].internalGameId,null);assert.equal(signalB?.aborted,true);
 historyA.resolve(91);cacheB.resolve(12);await flush();assert.equal(cards[0].recommendationId,null);assert.deepEqual(f.events,['cache:1','history','cache:2']);
});
test('duplicate candidates reuse optional cache/history outcomes and never replay uncertain writes',async()=>{
 const f=deps();f.dependencies.rawg.searchGames=async()=>({games:[{external_api_id:'42',api_source:'igdb'}]});const cards=await enrichVectorCards([candidates[0],candidates[0]],options,f.dependencies);
 assert.deepEqual(f.events,['cache:42','history:52:1']);assert.equal(cards[0].recommendationId,cards[1].recommendationId);
 const failed=deps();failed.dependencies.rawg.searchGames=f.dependencies.rawg.searchGames;failed.dependencies.cacheGame=async()=>{failed.events.push('cache');throw Error('Unknown write outcome');};await enrichVectorCards([candidates[0],candidates[0]],options,failed.dependencies);assert.deepEqual(failed.events,['cache']);
});
test('processing cutoff and client cancellation return retained candidates without subsequent optional writes',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});
 for(const disconnect of [true,false]){const f=deps(),clock=new Clock(),budget=createVectorProcessingBudget({timeoutMs:100,finalizationReserveMs:30,now:()=>clock.now()}),abort=new AbortController(),gate=deferred<Record<string,unknown>>();f.dependencies.rawg.getGameDetails=async()=>gate.promise;
 const work=withVectorExecution({processingDeadline:budget.processing,optionalSignal:abort.signal},()=>enrichVectorCards([candidates[0]],options,f.dependencies,{now:()=>clock.now()}));await flush();if(disconnect)abort.abort();else{clock.advance(71);t.mock.timers.tick(71);}const result=await work;assert.equal(result[0].title,'Alpha');assert.equal(result[0].rawgExternalId,null);gate.resolve({external_api_id:'42',api_source:'igdb'});await flush();assert.deepEqual(f.events,[]);}
});
test('saved handoff is detached and survives provider-envelope expiry, replay and late mutation',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});const gate=deferred<void>(),entered=deferred<void>(),original={reply:'Retained generated reply',recommendations:[]};let generations=0;
 const s=setup(undefined,async()=>{generations++;retainVectorResponse(original);original.reply='Mutated external object';entered.resolve();await gate.promise;retainVectorResponse({reply:'Late reply',recommendations:[]});return {reply:'Late reply',recommendations:[]};},true),id=(await s.f.service.create(alice,{creationKey:randomUUID()})).conversation.conversationId,input={requestId:randomUUID(),expectedLastTurnNo:0,message:'Fixture',filter:null};
 const work=s.service.send(alice,id,input);await entered.promise;t.mock.timers.tick(45000);const result=await work;assert.equal(result.status,'completed');assert.equal(result.messages[1].content,'Retained generated reply');const sql=s.sql.length;gate.resolve();await flush();assert.equal(s.sql.length,sql);assert.equal((await s.service.send(alice,id,input)).messages[1].content,'Retained generated reply');assert.equal(generations,1);assert.equal(s.f.messages.length,2);
});
test('invalid handoff cannot manufacture a successful durable response',async()=>{
 const s=setup(undefined,async()=>{retainVectorResponse({reply:[],recommendations:[]});throw Error('Provider failed');},true),id=(await s.f.service.create(alice,{creationKey:randomUUID()})).conversation.conversationId;
 const result=await s.service.send(alice,id,{requestId:randomUUID(),expectedLastTurnNo:0,message:'Fixture',filter:null});assert.equal(result.status,'failed');
});
test('retained reply never overrides required persistence uncertainty or a database-context error',async()=>{
 for(const contextError of [false,true]){let generations=0;const s=setup(undefined,async()=>{generations++;retainVectorResponse(reply);if(contextError)throw new DatabaseError(503,'CHAT_PERSISTENCE_UNCERTAIN','Safe uncertainty');s.f.failCommits(9);throw Error('Optional stage failed');},true),id=(await s.f.service.create(alice,{creationKey:randomUUID()})).conversation.conversationId;
 await assert.rejects(s.service.send(alice,id,{requestId:randomUUID(),expectedLastTurnNo:0,message:'Fixture',filter:null}),(e:any)=>e.code==='CHAT_PERSISTENCE_UNCERTAIN');assert.equal(generations,1);assert.equal(s.f.messages[1].status,'pending');assert.equal(s.f.messages.length,2);}
});
test('saved adapter publishes a validated baseline before metadata and retains it on cancellation',async()=>{
 const h=integrated(),abort=new AbortController(),gate=deferred<Record<string,unknown>>(),entered=deferred<void>();h.deps.hydration.rawg.getGameDetails=async()=>{entered.resolve();return gate.promise;};
 const id=(await h.f.service.create(alice,{creationKey:randomUUID()})).conversation.conversationId,input={requestId:randomUUID(),expectedLastTurnNo:0,message:'Fixture puzzle',filter:null};const work=withVectorExecution({optionalSignal:abort.signal},()=>h.f.service.send(alice,id,input));await entered.promise;abort.abort();const result=await work;assert.equal(result.status,'completed');assert.equal(result.messages[1].content,'Try Woodle.');assert.equal(result.messages[1].recommendations[0].title,'Woodle');assert.equal(h.requests.length,1);
 gate.resolve({external_api_id:'42',api_source:'igdb'});await flush();assert.equal(h.recorded.length,0);assert.deepEqual(await h.f.service.retrieveTurn(alice,id,input.requestId),result);
});
test('stateless compatibility keeps validated reply/cards and nullable IDs when shared budget expires',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});const f=deps(),gate=deferred<Record<string,unknown>>(),entered=deferred<void>();f.dependencies.rawg.getGameDetails=async()=>{entered.resolve();return gate.promise;};let body:any,status=200,generations=0;
 const handler=createStatelessVectorHandler({identify:async()=>null,library:async()=>[],preferences:async()=>({preferredDifficulty:'Any',availableTimeMinutes:null,userPlatforms:[],favoriteGenres:[]}),difficultyContext:async()=>'',generate:async()=>{generations++;return {reply:'Stateless retained reply',recommendations:candidates};},hydration:f.dependencies});
 const res={status(value:number){status=value;return this;},json(value:unknown){body=value;return this;}};const work=handler({body:{message:'Fixture',ignoreUserPreferences:true}} as any,res as any,()=>{});await entered.promise;t.mock.timers.tick(5000);await work;assert.equal(status,200);assert.equal(body.reply,'Stateless retained reply');assert.deepEqual(body.recommendations.map((c:any)=>c.title),['Alpha','Beta','Gamma']);assert.ok(body.recommendations.every((c:any)=>c.gameId===null&&c.external_api_id===null));assert.equal(generations,1);
 const copy=structuredClone(body);gate.resolve({external_api_id:'42'});await flush();assert.deepEqual(body,copy);assert.deepEqual(f.events,[]);
});
test('malformed stateless generation fails validation before enrichment',async()=>{
 const f=deps();let status=0;const handler=createStatelessVectorHandler({identify:async()=>null,library:async()=>[],preferences:async()=>({preferredDifficulty:'Any',availableTimeMinutes:null,userPlatforms:[],favoriteGenres:[]}),difficultyContext:async()=>'',generate:async()=>({reply:'Valid text',recommendations:[{gameTitle:'Bad',platforms:'bad'}]} as any),hydration:f.dependencies});
 await handler({body:{message:'Fixture',ignoreUserPreferences:true}} as any,{status(value:number){status=value;return this;},json(){return this;}} as any,()=>{});assert.equal(status,500);assert.deepEqual(f.events,[]);
});
test('published provider snapshots still satisfy unchanged durable DTO validation',async()=>{
 const h=integrated(),published:unknown[]=[];const id=(await h.f.service.create(alice,{creationKey:randomUUID()})).conversation.conversationId;
 const result=await withVectorExecution({retainResponse:value=>published.push(value)},()=>h.f.service.send(alice,id,{requestId:randomUUID(),expectedLastTurnNo:0,message:'Fixture',filter:null}));assert.equal(result.status,'completed');assert.ok(providerReply.safeParse({reply:result.messages[1].content,recommendations:result.messages[1].recommendations}).success);
 // The saved service owns its own handoff rather than exposing process-local callbacks in public DTOs.
 assert.ok(!JSON.stringify(result).includes('retainResponse'));assert.equal(h.requests.length,1);
});

test('metadata source remains bound to the actual lookup namespace when an optional field is malformed',async()=>{
 const f=deps();f.dependencies.rawg.searchGames=async()=>({games:[{external_api_id:'42',api_source:'igdb'}]});f.dependencies.rawg.getGameDetails=async(_id,source)=>{assert.equal(source,'igdb');return {external_api_id:'42',api_source:'malformed',rating:4};};
 const [card]=await enrichVectorCards([candidates[0]],options,f.dependencies);assert.equal(card.apiSource,'igdb');assert.equal(card.rawgExternalId,'42');assert.deepEqual(f.events,['cache:42','history:52:1']);
});

test('concurrent process-local handoffs remain isolated to their original execution contexts',async()=>{
 const gate=deferred<void>(),a:unknown[]=[],b:unknown[]=[];
 const first=withVectorExecution({retainResponse:value=>a.push(value)},async()=>{await gate.promise;retainVectorResponse({reply:'Alice fixture',recommendations:[]});});
 const second=withVectorExecution({retainResponse:value=>b.push(value)},async()=>{await gate.promise;retainVectorResponse({reply:'Bob fixture',recommendations:[]});});
 gate.resolve();await Promise.all([first,second]);assert.deepEqual(a,[{reply:'Alice fixture',recommendations:[]}]);assert.deepEqual(b,[{reply:'Bob fixture',recommendations:[]}]);
});
