/** Offline V2 library, required-read and stateless integration; fake drivers/providers only. */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import type {Request,Response} from 'express';
import type {Pool} from 'mysql2/promise';
import {createVectorDatabase,type VectorDriverConnection} from '../src/database/vectorDatabase';
import {createVectorConnectionAdmission} from '../src/database/vectorAdmission';
import {createSavedChatReadStorage} from '../src/database/savedChatStorage';
import {createSavedChatReads} from '../src/services/savedChatReads';
import {recommendationContext} from '../src/services/recommendationContext';
import {createStatelessVectorHandler,type StatelessVectorDependencies} from '../src/services/statelessVector';
import {withVectorExecution} from '../src/services/vectorExecution';
import {generationContext} from '../src/database/vectorValidation';
import {integrated} from './chatVectorFixture';
import {Clock,deferred,flush} from './vectorInfrastructureFixture';
const limits={timeoutMs:100,acquireTimeoutMs:20,statementTimeoutMs:30};
function fixture(rows:unknown[]=[]) {
 const clock=new Clock(),calls:{sql:string;values:unknown[]}[]=[],handles:{released:number;destroyed:number}[]=[];
 let result=async()=>[rows,[]] as unknown;
 const connection=():VectorDriverConnection=>{const handle={released:0,destroyed:0};handles.push(handle);return {
  query:async(sql,values=[])=>{calls.push({sql,values});return result();},execute:async()=>{throw Error('Read-only path attempted write');},
  beginTransaction:async()=>{throw Error('Unexpected transaction');},commit:async()=>{throw Error('Unexpected commit');},rollback:async()=>{throw Error('Unexpected rollback');},
  release:()=>{handle.released++;},destroy:()=>{handle.destroyed++;}};};
 const admission=createVectorConnectionAdmission(8,{now:()=>clock.now()});
 const database=createVectorDatabase({getConnection:async()=>connection()},clock,admission);
 return {clock,calls,handles,admission,connection,database,reads:createSavedChatReads(createSavedChatReadStorage(database),limits),setResult:(fn:typeof result)=>{result=fn;}};
}
const unavailable=(error:unknown)=>error instanceof Error&&'code' in error&&error.code==='CHAT_PERSISTENCE_UNCERTAIN';
test('library SQL, owner, priority, forty-entry limit and eight bounded reviews match upstream',async()=>{
 const rows=Array.from({length:40},(_,i)=>({title:'Game '+i,status:'completed',rating:5,review_text:' '+ 'x'.repeat(240)+' '})),f=fixture(rows);
 const actual=await f.reads.library(7);let legacySql='',legacyValues:unknown;
 const legacy=recommendationContext({query:async(sql:string,values:unknown)=>{legacySql=sql;legacyValues=values;return [rows,[]];}} as unknown as Pool,async()=>{throw Error('No provider');},()=>{throw Error('No provider');});
 assert.deepEqual(actual,await legacy.getLibraryContext(7));assert.equal(f.calls[0].sql.trim(),legacySql.trim());assert.deepEqual(f.calls[0].values,legacyValues);
 assert.equal(actual.length,40);assert.equal(actual.filter(row=>row.review).length,8);assert.equal(actual[0].review?.length,200);assert.deepEqual(f.calls[0].values,[7]);
});
test('a genuinely empty library stays empty; a required preference read failure is not empty preferences',async()=>{
 const f=fixture();assert.deepEqual(await f.reads.library(1),[]);f.setResult(async()=>{throw Error('private fixture failure');});
 await assert.rejects(f.reads.preferences(1),unavailable);assert.equal(f.calls.length,2);
});
test('library statement deadline destroys the in-flight handle and discards late rows',async()=>{
 const f=fixture(),late=deferred<unknown>();f.setResult(()=>late.promise);
 const pending=f.reads.library(3),rejected=assert.rejects(pending,unavailable);await flush();f.clock.advance(31);await rejected;
 late.resolve([[{title:'Late',status:'playing',rating:4}],[]]);await flush();assert.equal(f.handles[0].destroyed,1);assert.equal(f.handles[0].released,0);assert.equal(f.calls.length,1);assert.equal(f.clock.timers.size,0);
});
test('eight stalled library acquisitions stay counted through timeout; ninth fails closed; late handles are destroyed',async()=>{
 const clock=new Clock(),late=Array.from({length:8},()=>deferred<VectorDriverConnection>()),admission=createVectorConnectionAdmission(8,{now:()=>clock.now()}),f=fixture();let count=0;
 const db=createVectorDatabase({getConnection:()=>late[count++].promise},clock,admission),reads=createSavedChatReads(createSavedChatReadStorage(db),limits);
 const pending=late.map(()=>assert.rejects(reads.library(9),unavailable));await flush();await assert.rejects(reads.preferences(9),unavailable);assert.equal(count,8);
 clock.advance(21);await Promise.all(pending);assert.equal(admission.snapshot().outstanding,8);
 late.forEach(item=>item.resolve(f.connection()));await flush();assert.equal(admission.snapshot().outstanding,0);assert.ok(f.handles.every(h=>h.destroyed===1&&h.released===0));assert.equal(f.calls.length,0);
});
for(const available of [true,false])test(`saved frozen library records ${available?'known-empty':'unavailable'} distinctly and retry preserves it`,async()=>{
 const h=integrated();h.deps.library=async()=>{if(!available)throw Error('private fixture');return [];};
 const id=(await h.f.service.create({uid:'alice'},{creationKey:randomUUID()})).conversation.conversationId;
 const input={requestId:randomUUID(),expectedLastTurnNo:0,message:'Fixture',filter:'PC'};assert.equal((await h.f.service.send({uid:'alice'},id,input)).status,'completed');
 const frozen=JSON.parse(h.f.messages[0].requestContext).generationContext;
 if(available){assert.deepEqual(frozen.library,[]);assert.equal(frozen.libraryUnavailable,undefined);}else{assert.equal(frozen.library,undefined);assert.equal(frozen.libraryUnavailable,true);}
 h.deps.library=async()=>{throw Error('Completed replay must not reread');};assert.equal((await h.f.service.retryRequest({uid:'alice'},id,input.requestId)).status,'completed');assert.equal(h.requests.length,1);
});
test('Incognito skips preferences/library and stores neither personalized library nor availability marker',async()=>{
 const h=integrated();h.deps.library=async()=>{throw Error('Incognito library lookup');};h.deps.preferences=async()=>{throw Error('Incognito preference lookup');};
 const id=(await h.f.service.create({uid:'alice'},{creationKey:randomUUID()})).conversation.conversationId;
 assert.equal((await h.f.service.send({uid:'alice'},id,{requestId:randomUUID(),expectedLastTurnNo:0,message:'Fixture',filter:null,ignoreUserPreferences:true})).status,'completed');
 const frozen=JSON.parse(h.f.messages[0].requestContext).generationContext;assert.equal(frozen.library,undefined);assert.equal(frozen.libraryUnavailable,undefined);assert.equal(h.recorded.length,0);
});
test('unavailable marker rejects contradictory library data and leaves legacy frozen contexts valid',async()=>{
 const h=integrated(),id=(await h.f.service.create({uid:'alice'},{creationKey:randomUUID()})).conversation.conversationId;
 await h.f.service.send({uid:'alice'},id,{requestId:randomUUID(),expectedLastTurnNo:0,message:'Fixture',filter:null});
 const frozen=JSON.parse(h.f.messages[0].requestContext).generationContext;
 assert.equal(generationContext.safeParse({...frozen,libraryUnavailable:true}).success,false);
 const {library,...legacy}=frozen;assert.equal(generationContext.safeParse(legacy).success,true);assert.equal(generationContext.safeParse({...legacy,libraryUnavailable:false}).success,false);
});
test('library cancellation before freeze never initiates a context write or generation',async()=>{
 const h=integrated(),controller=new AbortController();let freezes=0;const freeze=h.store.freezeRequest;h.store.freezeRequest=async(...args)=>{freezes++;return freeze(...args);};
 h.deps.library=async()=>{controller.abort();throw Error('cancelled fixture');};
 const id=(await h.f.service.create({uid:'alice'},{creationKey:randomUUID()})).conversation.conversationId;
 const result=await withVectorExecution({optionalSignal:controller.signal},()=>h.f.service.send({uid:'alice'},id,{requestId:randomUUID(),expectedLastTurnNo:0,message:'Fixture',filter:null}));
 assert.equal(result.status,'failed');assert.equal(freezes,0);assert.equal(h.requests.length,0);assert.equal(JSON.parse(h.f.messages[0].requestContext).generationContext,undefined);
});
test('one caller cancellation does not cancel a shared difficulty promise',async()=>{
 const pending=deferred<{games:never[];pagination:{page:number;pageSize:number;total:number;hasMore:boolean;hasPrev:boolean}}>(),abort=new AbortController();let calls=0;
 const context=recommendationContext({} as Pool,()=>{calls++;return pending.promise;},()=>'shared',()=>{});
 const a=withVectorExecution({optionalSignal:abort.signal},()=>context.getDifficultyContextForGenre('RPG','Easy')),b=context.getDifficultyContextForGenre('RPG','Easy');
 const cancelled=assert.rejects(a);abort.abort();pending.resolve({games:[],pagination:{page:1,pageSize:40,total:0,hasMore:false,hasPrev:false}});await cancelled;assert.equal(await b,'shared');assert.equal(calls,1);
});
function stateless() {
 const captured:Parameters<StatelessVectorDependencies['generate']>[0][]=[],calls:string[]=[];let code=200,body:unknown;
 const deps:StatelessVectorDependencies={identify:async()=>{calls.push('identify');return 7;},preferences:async()=>{calls.push('preferences');return {preferredDifficulty:'Easy',availableTimeMinutes:30,userPlatforms:['PC'],favoriteGenres:['RPG']};},library:async()=>{calls.push('library');return [];},difficultyContext:async()=>'',generate:async input=>{captured.push(input);return {reply:'Fixture reply',recommendations:[]};},hydration:{rawg:{searchGames:async()=>{throw Error('No provider');},getGameDetails:async()=>{throw Error('No provider');}},cacheGame:async()=>{throw Error('No cache');},recordRecommendation:async()=>{throw Error('No history');},difficultyLabel:()=>null}};
 const response={status(value:number){code=value;return this;},json(value:unknown){body=value;return this;}} as unknown as Response;
 return {deps,captured,calls,run:async(input:unknown={message:'Fixture'})=>{await createStatelessVectorHandler(deps)({body:input} as Request,response,()=>{});return {code,body};}};
}
test('stateless required preferences fail rather than generating with defaults',async()=>{
 const f=stateless();f.deps.preferences=async()=>{throw Error('private SQL error');};const result=await f.run();assert.equal(result.code,500);assert.equal(f.captured.length,0);assert.deepEqual(result.body,{reply:"Vector's encountering some issues, please try again later.",error:'VECTOR_UNREACHABLE'});
});
test('stateless empty versus unavailable library remains distinguishable without changing response shape',async()=>{
 const f=stateless();assert.deepEqual(await f.run(),{code:200,body:{reply:'Fixture reply',recommendations:[]}});assert.deepEqual(f.captured[0].library,[]);
 f.deps.library=async()=>{throw Error('unavailable');};assert.equal((await f.run()).code,200);assert.equal(f.captured[1].library,undefined);
});
test('stateless Incognito bypasses identity, preferences, library and history',async()=>{
 const f=stateless();assert.equal((await f.run({message:'Fixture',ignoreUserPreferences:true})).code,200);assert.deepEqual(f.calls,[]);assert.equal(f.captured[0].preferredDifficulty,'Any');assert.deepEqual(f.captured[0].library,[]);
});
test('stateless library exclusion, preferences and filter stay intact',async()=>{
 const f=stateless();f.deps.library=async()=>[{title:'Woodle',status:'completed',rating:4,review:'Good'}];f.deps.generate=async input=>{f.captured.push(input);return {reply:'Fixture reply',recommendations:[{rankPosition:1,gameTitle:'Woodle',matchRationale:'Fixture',platforms:['PC']}]};};
 assert.deepEqual((await f.run({message:'Fixture',filter:'Steam Deck'})).body,{reply:'Fixture reply',recommendations:[]});assert.equal(f.captured[0].filter,'Steam Deck');assert.deepEqual(f.captured[0].userPlatforms,['PC']);assert.equal(f.captured[0].library?.[0].review,'Good');
});
test('stateless production-style bounded preferences fail before provider dispatch on statement timeout',async()=>{
 const f=fixture(),late=deferred<unknown>(),s=stateless();f.setResult(()=>late.promise);s.deps.preferences=f.reads.preferences;
 const work=s.run();await flush();f.clock.advance(31);assert.equal((await work).code,500);assert.equal(s.captured.length,0);assert.equal(f.calls.length,1);late.resolve([[],[]]);await flush();assert.equal(f.handles[0].destroyed,1);
});
test('stateless cancelled library read does not dispatch a new provider request',async()=>{
 const f=stateless(),controller=new AbortController();f.deps.library=async()=>{controller.abort();throw Error('cancelled');};
 const result=await withVectorExecution({optionalSignal:controller.signal},()=>f.run());assert.equal(result.code,500);assert.equal(f.captured.length,0);
});

test('failed-turn retry reuses frozen unavailable library without rereading or changing original request hashes',async()=>{
 const h=integrated();h.deps.library=async()=>{throw Error('unavailable');};h.fail(true);
 const id=(await h.f.service.create({uid:'alice'},{creationKey:randomUUID()})).conversation.conversationId;
 const input={requestId:randomUUID(),expectedLastTurnNo:0,message:'Fixture',filter:'Steam Deck'};
 assert.equal((await h.f.service.send({uid:'alice'},id,input)).status,'failed');const hashes=h.f.messages.map(row=>row.requestHash);
 h.fail(false);h.deps.library=async()=>{throw Error('Retry must use frozen library');};let lookups=0;h.deps.library=async()=>{lookups++;return [{title:'Different',status:'playing',rating:5}];};
 assert.equal((await h.f.service.retryRequest({uid:'alice'},id,input.requestId)).status,'completed');assert.equal(lookups,0);assert.equal(h.f.messages.length,2);assert.deepEqual(h.f.messages.map(row=>row.requestHash),hashes);assert.equal(JSON.parse(h.f.messages[0].requestContext).generationContext.libraryUnavailable,true);
});
test('required saved preferences/history failures never generate or become optional library fallback',async()=>{
 for(const stage of ['preferences','history'] as const){const h=integrated();let freezes=0;const freeze=h.store.freezeRequest;h.store.freezeRequest=async(...args)=>{freezes++;return freeze(...args);};
 if(stage==='preferences')h.deps.preferences=async()=>{throw Error('required preferences failed');};else h.store.history=async()=>{throw Error('required history failed');};
 const id=(await h.f.service.create({uid:'alice'},{creationKey:randomUUID()})).conversation.conversationId;
 assert.equal((await h.f.service.send({uid:'alice'},id,{requestId:randomUUID(),expectedLastTurnNo:0,message:'Fixture',filter:null})).status,'failed');assert.equal(h.requests.length,0);if(stage==='preferences')assert.equal(freezes,0);
 }
});


test('outer callback timeout retains timeout diagnostics when it disposes a pending acquisition first',async()=>{
 const clock=new Clock(),late=deferred<VectorDriverConnection>(),admission=createVectorConnectionAdmission(8,{now:()=>clock.now()}),f=fixture();
 const reads=createSavedChatReads(createSavedChatReadStorage(createVectorDatabase({getConnection:()=>late.promise},clock,admission)),{timeoutMs:20,acquireTimeoutMs:20,statementTimeoutMs:20});
 const work=assert.rejects(reads.library(7),unavailable);await flush();
 // Model real event-loop ordering: the outer timer fires, followed by its microtasks,
 // before the equal-time acquisition timer is delivered.
 const first=[...clock.timers.entries()].sort((a,b)=>a[0]-b[0])[0];clock.time=20;clock.timers.delete(first[0]);first[1].callback();await work;
 assert.equal(admission.diagnostics().timedOutUnsettled,1);assert.equal(admission.diagnostics().cancelledUnsettled,0);
 late.resolve(f.connection());await flush();assert.equal(admission.snapshot().outstanding,0);assert.equal(f.handles[0].destroyed,1);
});
