import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {recommendationCount,selectVectorCandidates,recommendationCountNotice} from '../src/services/recommendationCount';
import {enrichVectorCards} from '../src/services/vectorEnrichment';
import {fitRecommendationList,snapshotFromHydrated} from '../src/services/chatRecommendation';
import {providerReply,recommendationList} from '../src/database/chatValidation';
import {createGameCache} from '../src/services/vectorGameCache';
import type {HydrationDependencies} from '../src/services/recommendationHydration';
import {integrated} from './chatVectorFixture';
import {flush} from './vectorInfrastructureFixture';
const candidates=(n:number)=>Array.from({length:n},(_,i)=>({rankPosition:i+1,gameTitle:'Game '+(i+1),matchRationale:'Original rationale '+i,platforms:['PC']}));
for(const [message,count] of [['Find games',3],['Give me one game',1],['Recommend five games',5],['Give me seven games',7],['Give me 10 recommendations',10],['Give me more games',3],['Give me seven more games',7],['Tell me more about the second game',0],['Give me 50 games',10]] as const){
 test(`count policy: ${message}`,()=>assert.equal(recommendationCount(message).count,count));
}
test('explicit quantities preserve natural maximum notices and never fabricate missing games',()=>{
 assert.match(recommendationCountNotice('Reply','Give me twenty games'),/up to 10 games/);
 assert.match(recommendationCountNotice('Reply','Give me seven games',2),/includes 2/);
 assert.equal(selectVectorCandidates(candidates(2),'Give me seven games').length,2);
 assert.equal(selectVectorCandidates(candidates(10),'ordinary prompt').length,3);
 assert.equal(selectVectorCandidates(candidates(10),'Tell me more about the second game').length,0);
});
test('additional recommendations exclude earlier titles, deduplicate and preserve ranked order; explicit repetition is honored',()=>{
 const input=[{gameTitle:'Gamma',rankPosition:3},{gameTitle:'Alpha',rankPosition:1},{gameTitle:'Beta',rankPosition:2},{gameTitle:'Béta',rankPosition:4}];
 assert.deepEqual(selectVectorCandidates(input,'Give me more games',['Alpha']).map(c=>c.gameTitle),['Beta','Gamma']);
 assert.deepEqual(selectVectorCandidates(input,'Recommend the same games again',['Alpha']).map(c=>c.gameTitle),['Alpha','Beta','Gamma']);
 assert.equal(recommendationCount('More games, do not repeat').allowRepeat,false);
});
for(const n of [1,3,5,7,10])test(`saved ${n}-card generation is durable, ordered and replayed without regeneration`,async()=>{
 const h=integrated();let calls=0;h.deps.generate=async req=>{calls++;assert.match(req.config.systemInstruction,/default to 3/);assert.equal(req.config.maxOutputTokens,4096);return {text:JSON.stringify({reply:'Generated reply',recommendations:candidates(n)})};};h.deps.hydration.rawg.searchGames=async()=>({games:[]});
 const owner={uid:'alice'},id=(await h.f.service.create(owner,{creationKey:randomUUID()})).conversation.conversationId,input={requestId:randomUUID(),expectedLastTurnNo:0,message:`Give me ${n} games`,filter:null};
 const turn=await h.f.service.send(owner,id,input);assert.equal(turn.status,'completed');assert.equal(turn.messages[1].recommendations.length,n);assert.deepEqual(turn.messages[1].recommendations.map(c=>c.title),candidates(n).map(c=>c.gameTitle));
 assert.ok(turn.messages[1].recommendations.every(c=>c.gameId===null&&c.external_api_id===null));
 assert.deepEqual(await h.f.service.retryRequest(owner,id,input.requestId),turn);assert.equal(calls,1);assert.equal(h.f.messages.length,2);
});
test('more-games saved follow-up filters completed predecessor recommendations without changing hashes or retry context',async()=>{
 const h=integrated();let calls=0;h.deps.generate=async()=>({text:JSON.stringify({reply:'Generated reply',recommendations:candidates(++calls===1?3:10)})});h.deps.hydration.rawg.searchGames=async()=>({games:[]});
 const owner={uid:'alice'},id=(await h.f.service.create(owner,{creationKey:randomUUID()})).conversation.conversationId;
 await h.f.service.send(owner,id,{requestId:randomUUID(),expectedLastTurnNo:0,message:'Recommend games',filter:null});
 const input={requestId:randomUUID(),expectedLastTurnNo:1,message:'Give me seven more games',filter:'PC'};
 const turn=await h.f.service.send(owner,id,input);assert.equal(turn.status,'completed');assert.deepEqual(turn.messages[1].recommendations.map(c=>c.title),candidates(10).slice(3).map(c=>c.gameTitle));
 const hashes=h.f.messages.map(m=>m.requestHash);assert.deepEqual(await h.f.service.retryRequest(owner,id,input.requestId),turn);assert.equal(calls,2);assert.deepEqual(h.f.messages.map(m=>m.requestHash),hashes);
});
test('larger Incognito request never loads profile/library or writes recommendation history',async()=>{
 const h=integrated();h.deps.preferences=async()=>{throw Error('No profile lookup');};h.deps.library=async()=>{throw Error('No library lookup');};h.deps.generate=async()=>({text:JSON.stringify({reply:'Reply',recommendations:candidates(7)})});
 const owner={uid:'alice'},id=(await h.f.service.create(owner,{creationKey:randomUUID()})).conversation.conversationId;
 assert.equal((await h.f.service.send(owner,id,{requestId:randomUUID(),expectedLastTurnNo:0,message:'Give me seven games',filter:null,ignoreUserPreferences:true})).messages[1].recommendations.length,7);assert.equal(h.recorded.length,0);
});
test('ten large snapshots fit the unchanged aggregate persistence bound without dropping recommendations',async()=>{
 const deps:HydrationDependencies={rawg:{searchGames:async()=>({games:[]}),getGameDetails:async()=>({})},cacheGame:async()=>null,recordRecommendation:async()=>null,difficultyLabel:()=>null};
 const cards=await enrichVectorCards(candidates(10),{userId:null,preferredDifficulty:'Any'},deps);
 const snapshots=cards.map(card=>snapshotFromHydrated({...card,description:'x'.repeat(12000),matchRationale:'x'.repeat(4000)})!);
 const fit=fitRecommendationList(snapshots);assert.equal(fit.length,10);assert.ok(Buffer.byteLength(JSON.stringify(fit),'utf8')<=32768);assert.equal(recommendationList.safeParse(fit).success,true);assert.equal(providerReply.safeParse({reply:'Original reply',recommendations:fit}).success,true);
});
test('Medium remains the unknown-difficulty default; known labels and existing preferences remain intact',async()=>{
 const deps:HydrationDependencies={rawg:{searchGames:async()=>({games:[]}),getGameDetails:async()=>({})},cacheGame:async()=>null,recordRecommendation:async()=>null,difficultyLabel:()=>null};
 assert.equal((await enrichVectorCards(candidates(1),{userId:null,preferredDifficulty:'Any'},deps))[0].difficulty,'Medium');
 assert.equal((await enrichVectorCards(candidates(1),{userId:null,preferredDifficulty:'Hard'},deps))[0].difficulty,'Hard');
 deps.difficultyLabel=()=> 'Easy';assert.equal((await enrichVectorCards(candidates(1),{userId:null,preferredDifficulty:'Hard'},deps))[0].difficulty,'Easy');
});
test('already resolved metadata is never fetched again by optional game-cache enrichment',async()=>{
 let details=0,writes=0;
 const cache=createGameCache({read:async()=>[[],[]],write:async()=>{writes++;return [{insertId:1},[]];}},async()=>{details++;return {};},()=>{});
 assert.equal(await cache({id:'42',api_source:'igdb',name:'Game',metadataResolved:true}),1);assert.equal(details,0);assert.equal(writes,1);
});
for(const n of [3,5,7,10])for(const mode of ['fast','slow','failed'] as const)test(`timing simulation ${n} ${mode}`,async t=>{
 t.mock.timers.enable({apis:['setTimeout']});let now=0,active=0,max=0,searches=0,details=0,writes=0,finished=false;
 const dependencies:HydrationDependencies={rawg:{searchGames:async title=>{searches++;return {games:[{external_api_id:title.split(' ')[1],api_source:'igdb'}]};},getGameDetails:async id=>{details++;active++;max=Math.max(max,active);try{if(mode==='failed')throw Error('Fixture metadata failure');await new Promise<void>(resolve=>setTimeout(resolve,mode==='fast'?100:3000));return {external_api_id:id,api_source:'igdb',rating:4,platforms:'PC'};}finally{active--;}}},cacheGame:async()=>{writes++;return 1;},recordRecommendation:async()=>{writes++;return 1;},difficultyLabel:()=>null};
 const work=enrichVectorCards(candidates(n),{userId:1,preferredDifficulty:'Any'},dependencies,{now:()=>now});void work.then(()=>{finished=true;});await flush();
 for(let step=0;!finished&&step<51;step++){now+=100;t.mock.timers.tick(100);await flush();}
 const cards=await work,complete=cards.filter(c=>c.rawgExternalId).length;
 assert.equal(cards.length,n);assert.ok(max<=2);assert.ok(now<=5000);assert.equal(searches,details);
 if(mode==='fast'){assert.equal(now,Math.ceil(n/2)*100);assert.equal(complete,n);assert.equal(writes,n*2);}else if(mode==='slow'){assert.equal(now,5000);assert.equal(complete,2);assert.equal(writes,0);assert.equal(details,Math.min(4,n));}else{assert.equal(now,0);assert.equal(complete,0);assert.equal(writes,0);}
 t.diagnostic(JSON.stringify({n,mode,mockEnrichmentMs:now,searches,details,maxConcurrency:max,metadataComplete:complete,optionalWrites:writes,assumedGenerationMs:1000,assumptionPlusMeasuredMs:1000+now}));
});


test('ordinary inventory quantities do not increase workload; explicit adjective-rich quantities are honored',()=>{
 assert.equal(recommendationCount('I own seven games and want something new').count,3);
 assert.equal(recommendationCount('Suggest five underrated indie puzzle games').count,5);
 assert.equal(recommendationCount('I own seven games; recommend one new game').count,1);
 assert.equal(selectVectorCandidates([{gameTitle:'東京'},{gameTitle:'京都'}],'Give me five games').length,2);
});

test('restored failed filtered seven-game request keeps count and frozen context without a browser payload',async()=>{
 const h=integrated();let fail=true,calls=0;
 h.deps.generate=async req=>{calls++;assert.match(req.config.systemInstruction,/count for this request: 7/);assert.match(req.contents.at(-1)!.parts[0].text,/Steam Deck/);if(fail)throw Error('Fixture generation failure');return {text:JSON.stringify({reply:'Seven games',recommendations:candidates(7)})};};
 h.deps.hydration.rawg.searchGames=async()=>({games:[]});const owner={uid:'alice'},id=(await h.f.service.create(owner,{creationKey:randomUUID()})).conversation.conversationId;
 const input={requestId:randomUUID(),expectedLastTurnNo:0,message:'Give me seven games',filter:'Steam Deck'};
 assert.equal((await h.f.service.send(owner,id,input)).status,'failed');const hashes=h.f.messages.map(m=>m.requestHash),context=h.f.messages[0].requestContext;
 h.deps.preferences=async()=>{throw Error('Do not reload frozen preferences');};h.deps.library=async()=>{throw Error('Do not reload frozen library');};fail=false;
 const turn=await h.f.service.retryRequest(owner,id,input.requestId);assert.equal(turn.status,'completed');assert.equal(turn.messages[1].recommendations.length,7);assert.equal(calls,2);assert.deepEqual(h.f.messages.map(m=>m.requestHash),hashes);assert.equal(h.f.messages[0].requestContext,context);
});
test('ordinary default path enriches only three cards even if the model returns a larger valid list',async()=>{
 const {createStatelessVectorHandler}=await import('../src/services/statelessVector');let generation=0,lookups=0,body:unknown;
 const handler=createStatelessVectorHandler({identify:async()=>null,preferences:async()=>({preferredDifficulty:'Any',availableTimeMinutes:null,userPlatforms:[],favoriteGenres:[]}),library:async()=>[],difficultyContext:async()=>'',generate:async()=>{generation++;return {reply:'Reply',recommendations:candidates(10)};},hydration:{rawg:{searchGames:async()=>{lookups++;return {games:[]};},getGameDetails:async()=>{throw Error('No details without match');}},cacheGame:async()=>{throw Error('No cache without identity');},recordRecommendation:async()=>{throw Error('No guest history');},difficultyLabel:()=>null}});
 await handler({body:{message:'Recommend games'}} as import('express').Request,{json(value:unknown){body=value;return this;}} as import('express').Response,()=>{});
 assert.equal(generation,1);assert.equal(lookups,3);assert.ok(body&&typeof body==='object'&&'recommendations' in body&&Array.isArray(body.recommendations));assert.equal(body.recommendations.length,3);
});


test('explicit conversational quantities without a repeated games noun are honored',()=>{
 assert.equal(recommendationCount('Give me five').count,5);assert.equal(recommendationCount('Recommend one for Xbox').count,1);assert.equal(recommendationCount('Give me seven more').count,7);
 assert.equal(recommendationCount('Recommend 7 Days to Die').count,3);
});


test('aggregate fitting never trims valid generated rationale when the list already fits',()=>{
 const cards=candidates(10).map((candidate,i)=>({gameId:null,title:candidate.gameTitle,rating:null,sessionLength:null,platforms:[],matchRationale:i===0?'r'.repeat(4000):'Short rationale',difficulty:'Medium' as const}));
 const fitted=fitRecommendationList(cards);assert.deepEqual(fitted,cards);assert.notEqual(fitted,cards);
 const withMetadata=cards.map(card=>({...card,description:'d'.repeat(9000)}));const reduced=fitRecommendationList(withMetadata);assert.equal(reduced[0].matchRationale,cards[0].matchRationale);assert.ok(Buffer.byteLength(JSON.stringify(reduced))<=32768);
});
