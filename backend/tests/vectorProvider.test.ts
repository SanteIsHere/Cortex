import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {createIgdbTransport} from '../src/services/igdbTransport';
import {createMetadataRouter} from '../src/services/gameMetadata';
import {resolveRecommendedGame} from '../src/services/recommendationEnrichment';
import {runVectorProvider, providerJson, VectorProviderFailure} from '../src/services/vectorProvider';
import {withVectorExecution} from '../src/services/vectorExecution';
import {createVectorProcessingBudget} from '../src/services/vectorDeadline';
import {DatabaseError} from '../src/database/errors';
import {integrated} from './chatVectorFixture';
import {randomUUID} from 'node:crypto';
import {Clock,deferred,flush,setup,alice,reply} from './savedChatTransactionFixture';
const sdkRequest={model:'fixture-model',contents:'Fixture content',config:{systemInstruction:'Server instruction',responseMimeType:'application/json',httpOptions:{timeout:30000}}};
const failure=(outcome:string)=>(error:unknown)=>error instanceof VectorProviderFailure&&error.outcome===outcome;
const json=(value:unknown,status=200)=>new Response(JSON.stringify(value),{status});
const noop=()=>{};

test('Twitch token delay cancellation aborts fetch and cannot start IGDB or cache a late token',async()=>{
 const abort=new AbortController(),gate=deferred<Response>(),entered=deferred<void>();let tokenCalls=0,gameCalls=0,signal:AbortSignal|undefined;
 const fetcher=(async(url,init)=>{if(String(url).includes('/oauth2/token')){tokenCalls++;if(tokenCalls===1){signal=init?.signal as AbortSignal;entered.resolve();return gate.promise;}return json({access_token:'fixture-access-token',expires_in:3600});}gameCalls++;return json([]);}) as typeof fetch;
 const transport=createIgdbTransport({clientId:'fixture-client',clientSecret:'fixture-secret',fetcher});
 const rejected=assert.rejects(withVectorExecution({optionalSignal:abort.signal},()=>transport.queryIgdb('games','fields id;')),failure('cancelled'));await entered.promise;abort.abort();await rejected;assert.equal(signal?.aborted,true);gate.resolve(json({access_token:'late-fixture-token',expires_in:3600}));await flush();assert.equal(gameCalls,0);
 await withVectorExecution({},()=>transport.queryIgdb('games','fields id;'));assert.equal(tokenCalls,2);assert.equal(gameCalls,1);
});
test('cancellation while reading token body fences late JSON and all dependent IGDB requests',async()=>{
 const abort=new AbortController(),body=deferred<unknown>(),entered=deferred<void>();let calls=0;
 const fetcher=(async()=>{calls++;return {ok:true,status:200,json:()=>{entered.resolve();return body.promise;}} as Response;}) as typeof fetch;
 const transport=createIgdbTransport({clientId:'fixture',clientSecret:'fixture',fetcher});const rejected=assert.rejects(withVectorExecution({optionalSignal:abort.signal},()=>transport.queryIgdb('games','fields id;')),failure('cancelled'));
 await entered.promise;abort.abort();await rejected;body.resolve({access_token:'fixture-token'});await flush();assert.equal(calls,1);
});
test('token acquisition and IGDB game/playtime chain share the original processing cutoff',async()=>{
 const clock=new Clock(),budget=createVectorProcessingBudget({timeoutMs:100,finalizationReserveMs:30,now:()=>clock.now()});const urls:string[]=[];
 const fetcher=(async url=>{urls.push(String(url));clock.time+=40;return urls.length===1?json({access_token:'fixture-token',expires_in:3600}):json([{id:42}]);}) as typeof fetch;
 const transport=createIgdbTransport({clientId:'fixture',clientSecret:'fixture',fetcher,now:()=>clock.now()});
 await assert.rejects(withVectorExecution({processingDeadline:budget.processing},async()=>{await transport.queryIgdb('games','fields id;');await transport.queryIgdb('game_time_to_beats','fields game_id;');}),failure('timeout'));
 assert.equal(urls.length,2);assert.ok(!urls.some(url=>url.includes('game_time_to_beats')));
});
test('late search completion cannot initiate a source-specific detail request',async()=>{
 const abort=new AbortController(),search=deferred<{games:{external_api_id:string}[]}>(),entered=deferred<void>();let details=0;
 const work=withVectorExecution({optionalSignal:abort.signal},()=>resolveRecommendedGame('Fixture',{searchGames:async()=>{entered.resolve();return search.promise;},getGameDetails:async()=>{details++;return {};}}));const rejected=assert.rejects(work,failure('cancelled'));await entered.promise;abort.abort();await rejected;search.resolve({games:[{external_api_id:'42'}]});await flush();assert.equal(details,0);
});
test('ordinary IGDB failure still falls back to RAWG, preserving ID-source routing and metadata',async()=>{
 let rawg=0,details=0;const router=createMetadataRouter({igdb:{search:async()=>{throw Error('Private provider response');},browse:async()=>({games:[]}),details:async()=>{throw Error('Wrong ID source');}},rawg:{search:async()=>{rawg++;return {games:[{external_api_id:'42',api_source:'rawg' as const}]};},browse:async()=>({games:[]}),details:async id=>{details++;assert.equal(id,'42');return {title:'Fixture game',external_api_id:id,api_source:'rawg'};}}},{warn:noop});
 const value=await withVectorExecution({},()=>resolveRecommendedGame('Fixture',{searchGames:query=>router.search(query,1,1,{}),getGameDetails:(id,source)=>router.details(id,source??'rawg')}));assert.deepEqual(value,{title:'Fixture game',external_api_id:'42',api_source:'rawg'});assert.equal(rawg,1);assert.equal(details,1);
});
test('cancelled IGDB does not invoke RAWG fallback or poison provider health',async()=>{
 const abort=new AbortController(),gate=deferred<Response>(),entered=deferred<void>();let rawg=0;
 const transport=createIgdbTransport({clientId:'fixture',clientSecret:'fixture',fetcher:(async url=>{if(String(url).includes('/oauth2/token'))return json({access_token:'fixture-token'});entered.resolve();return gate.promise;}) as typeof fetch});
 const router=createMetadataRouter({igdb:{search:()=>transport.queryIgdb('games','fields id;'),browse:async()=>[],details:async()=>({})},rawg:{search:async()=>{rawg++;return [];},browse:async()=>[],details:async()=>({})}},{warn:noop});
 const work=withVectorExecution({optionalSignal:abort.signal},()=>router.search('Fixture',1,1,{})),rejected=assert.rejects(work,failure('cancelled'));await entered.promise;abort.abort();await rejected;gate.resolve(json([]));await flush();assert.equal(rawg,0);assert.equal(router.isAvailable('igdb'),true);
});
test('a local 6-second IGDB timeout may use RAWG while the parent request remains active',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});const gate=deferred<Response>(),entered=deferred<void>();let rawg=0;
 const transport=createIgdbTransport({clientId:'fixture',clientSecret:'fixture',fetcher:(async url=>{if(String(url).includes('/oauth2/token'))return json({access_token:'fixture-token'});entered.resolve();return gate.promise;}) as typeof fetch});
 const router=createMetadataRouter({igdb:{search:()=>transport.queryIgdb('games','fields id;'),browse:async()=>[],details:async()=>({})},rawg:{search:async()=>{rawg++;return [];},browse:async()=>[],details:async()=>({})}},{warn:noop});
 const work=withVectorExecution({},()=>router.search('Fixture',1,1,{}));await entered.promise;t.mock.timers.tick(6000);assert.deepEqual(await work,[]);assert.equal(rawg,1);gate.resolve(json([]));await flush();
});
test('RAWG body consumption receives cancellation and cannot dispatch dependent operations',async()=>{
 const abort=new AbortController(),body=deferred<unknown>(),entered=deferred<void>();let signal:AbortSignal|undefined,dependent=0;
 const work=withVectorExecution({optionalSignal:abort.signal},()=>providerJson('rawg',(async(_url,init)=>{signal=init?.signal as AbortSignal;return {ok:true,status:200,json:()=>{entered.resolve();return body.promise;}} as Response;}) as typeof fetch,'https://fixture.invalid/games',{},6000,()=>Error('private HTTP'))).then(()=>{dependent++;});
 const rejected=assert.rejects(work,failure('cancelled'));await entered.promise;abort.abort();await rejected;body.resolve({results:[]});await flush();assert.equal(signal?.aborted,true);assert.equal(dependent,0);
});
test('unsupported provider late rejection is consumed and sanitized diagnostics distinguish outcomes',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});const events:{stage:string;outcome:string}[]=[],report=(stage:any,outcome:any)=>events.push({stage,outcome}),late=deferred<unknown>(),entered=deferred<void>();
 const timed=assert.rejects(runVectorProvider('gemini',async()=>{entered.resolve();return late.promise;},{timeoutMs:30,report}),failure('timeout'));await entered.promise;t.mock.timers.tick(30);await timed;late.reject(Error('PRIVATE_FIXTURE_PROMPT'));await flush();
 const abort=new AbortController();abort.abort();await assert.rejects(withVectorExecution({optionalSignal:abort.signal},()=>runVectorProvider('igdb',async()=>[],{report})),failure('cancelled'));
 await assert.rejects(runVectorProvider('rawg',async()=>{throw Error('PRIVATE_FIXTURE_TOKEN');},{report}),failure('failed'));
 assert.deepEqual(events.map(e=>e.outcome),['timeout','cancelled','failed']);assert.ok(!JSON.stringify(events).includes('PRIVATE'));
});
test('database uncertainty is not reclassified as failed AI generation',async()=>{
 const original=new DatabaseError(503,'CHAT_PERSISTENCE_UNCERTAIN','Safe persistence uncertainty');await assert.rejects(runVectorProvider('vector',async()=>{throw original;},{report:noop}),error=>error===original);
});
test('non-Vector metadata retains normal success behavior without manufacturing a request deadline',async()=>{
 const value=await providerJson('rawg',(async(_url,init)=>{assert.ok(init?.signal instanceof AbortSignal);return json({results:[{id:42}]});}) as typeof fetch,'https://fixture.invalid/games',{},6000,()=>Error('HTTP'));
 assert.deepEqual(value,{results:[{id:42}]});
});
test('production SDK/fetch wiring uses supported aborts without an overall watchdog or changed timeout constants',()=>{
 const gemini=readFileSync(resolve(__dirname,'../src/services/geminiService.ts'),'utf8');assert.match(gemini,/createVectorFallback/);assert.ok(!gemini.includes("console.error('Error invoking Gemini API:', error)"));
 const rawg=readFileSync(resolve(__dirname,'../src/services/rawgService.ts'),'utf8');assert.match(rawg,/providerJson<RawgSearchResponse>\('rawg'/);assert.match(rawg,/RAWG_TIMEOUT_MS = 6000/);
 const igdb=readFileSync(resolve(__dirname,'../src/services/igdbService.ts'),'utf8');assert.match(igdb,/createIgdbTransport/);assert.match(igdb,/fenceVectorProvider\('igdb'\)/);
});

test('cancellation during optional metadata preserves validated saved reply and durable completion',async()=>{
 const h=integrated(),abort=new AbortController(),gate=deferred<Record<string,unknown>>(),entered=deferred<void>();h.deps.hydration.rawg.getGameDetails=async()=>{entered.resolve();return gate.promise;};
 const id=(await h.f.service.create(alice,{creationKey:randomUUID()})).conversation.conversationId;
 const work=withVectorExecution({optionalSignal:abort.signal},()=>h.f.service.send(alice,id,{requestId:randomUUID(),expectedLastTurnNo:0,message:'Fixture puzzle',filter:null}));await entered.promise;abort.abort();const turn=await work;
 assert.equal(turn.status,'completed');assert.equal(turn.messages[1].content,'Try Woodle.');assert.equal(h.requests.length,1);assert.equal(h.recorded.length,0);assert.equal(h.f.messages.length,2);
 gate.resolve({external_api_id:'42',title:'Late metadata'});await flush();assert.equal(h.recorded.length,0);assert.equal(h.f.messages[1].content,'Try Woodle.');
});
test('existing 45-second provider cutoff aborts its child context so late work cannot start another provider',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});const gate=deferred<void>(),entered=deferred<void>();let requests=0;
 const s=setup(undefined,async()=>{entered.resolve();await gate.promise;await runVectorProvider('rawg',async()=>{requests++;return {};},{report:noop});return reply;},true);
 const id=(await s.f.service.create(alice,{creationKey:randomUUID()})).conversation.conversationId,work=s.service.send(alice,id,{requestId:randomUUID(),expectedLastTurnNo:0,message:'Fixture',filter:null});
 await entered.promise;t.mock.timers.tick(45000);const turn=await work;assert.equal(turn.status,'failed');const calls=s.sql.length;gate.resolve();await flush();assert.equal(requests,0);assert.equal(s.sql.length,calls);assert.equal(s.f.messages[1].status,'failed');
});

test('delayed timer delivery cannot publish a provider result after its original local cutoff',async()=>{
 let now=0,signal:AbortSignal|undefined;const gate=deferred<unknown>(),entered=deferred<void>();
 const work=runVectorProvider('gemini',async value=>{signal=value;entered.resolve();return gate.promise;},{timeoutMs:100,now:()=>now,report:noop});const rejected=assert.rejects(work,failure('timeout'));
 await entered.promise;now=101;gate.resolve({text:'Late output'});await rejected;assert.equal(signal?.aborted,true);
});
