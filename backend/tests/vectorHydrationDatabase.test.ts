import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {createVectorDatabase, VectorDatabaseInterrupted, type VectorDriverConnection, type VectorDatabaseClock} from '../src/database/vectorDatabase';
import {createVectorHydrationDependencies, SAVED_VECTOR_DATABASE_TIMEOUT_MS} from '../src/services/vectorHydrationDependencies';
import {createGameCache} from '../src/services/vectorGameCache';
import {hydrateRecommendations} from '../src/services/recommendationHydration';
import {integrated} from './chatVectorFixture';
class Clock implements VectorDatabaseClock {
  time=0;id=0;timers=new Map<number,{at:number;callback:()=>void}>();now(){return this.time;}
  set(callback:()=>void,ms:number){this.timers.set(++this.id,{at:this.time+ms,callback});return this.id;}
  clear(id:unknown){this.timers.delete(id as number);}
  advance(ms:number){this.time+=ms;for(const [id,t] of [...this.timers])if(t.at<=this.time){this.timers.delete(id);t.callback();}}
}
function deferred<T>(){let resolve!:(value:T)=>void,reject!:(error:unknown)=>void;const promise=new Promise<T>((r,j)=>{resolve=r;reject=j;});return {promise,resolve,reject};}
const flush=()=>new Promise<void>(resolve=>setImmediate(resolve));
const metadata={external_api_id:'42',api_source:'igdb' as const,title:'Woodle',cover_image_url:'https://fixture.invalid/game.png',rating:4.2,genre:'Puzzle',platforms:'PC'};
const game={id:'42',api_source:'igdb' as const,name:'Woodle',cover_image_url:metadata.cover_image_url,rawg_rating:4.2,genres:[{name:'Puzzle'}],platforms:[{platform:{name:'PC'}}]};
function fixture(existing:any[]=[]){
  const clock=new Clock(),calls:{kind:string;sql:string;values:unknown[]}[]=[],handles:{active:number;released:number;destroyed:number}[]=[],lateAcquisitions:Promise<VectorDriverConnection>[]=[];
  let read=async(sql:string):Promise<unknown>=>[sql.includes('FROM games')?existing:sql.includes('FROM genres')?[{genre_id:3}]:[{platform_id:4}],[]];
  let write=async(sql:string):Promise<unknown>=>[{insertId:sql.includes('INTO recommendations')?91:71,affectedRows:1},[]];
  function connection():VectorDriverConnection{
    const h={active:0,released:0,destroyed:0};handles.push(h);
    const run=async(kind:string,sql:string,values:unknown[]=[]):Promise<unknown>=>{calls.push({kind,sql,values});h.active++;try{return await(kind==='read'?read(sql):write(sql));}finally{h.active--;}};
    return {query:(sql,values)=>run('read',sql,values),execute:(sql,values)=>run('write',sql,values),
      beginTransaction:async()=>{throw Error('Optional operation must not start a transaction');},commit:async()=>{throw Error('Optional operation must not commit');},rollback:async()=>{throw Error('Optional operation must not rollback');},
      release(){assert.equal(h.active,0);h.released++;},destroy(){h.destroyed++;}};
  }
  const pool={getConnection:()=>lateAcquisitions.length?lateAcquisitions.shift()!:Promise.resolve(connection())};
  let details=async()=>metadata as Record<string,unknown>;
  const deps=createVectorHydrationDependencies(createVectorDatabase(pool,clock),{
    rawg:{searchGames:async()=>({games:[{external_api_id:'42',api_source:'igdb' as const}]}),getGameDetails:async()=>details()},difficultyLabel:()=>null,
  });
  return {clock,calls,handles,lateAcquisitions,connection,deps,read(fn:typeof read){read=fn;},write(fn:typeof write){write=fn;},details(fn:typeof details){details=fn;}};
}
const timeout=(e:unknown)=>e instanceof VectorDatabaseInterrupted&&e.reason==='timeout';

test('both Vector production routes bind adapter-backed optional operations',()=>{
  const route=readFileSync(resolve(__dirname,'../src/routes/chat.ts'),'utf8');
  assert.match(route,/hydration:\s*createVectorHydrationDependencies\(database, hydrationDependencies\)/);
  const stateless=readFileSync(resolve(__dirname,'../src/routes/recommendations.ts'),'utf8');assert.match(stateless,/hydration:\s*createVectorHydrationDependencies\(vectorDatabase, hydrationDependencies\)/);
  assert.equal(SAVED_VECTOR_DATABASE_TIMEOUT_MS,2000);
});
test('cache and optional history use adapter connections with the original SQL, source and parameters',async()=>{
  const f=fixture();assert.equal(await f.deps.cacheGame(game),71);assert.equal(await f.deps.recordRecommendation(1,71,1,'Fixture rationale'),91);
  assert.deepEqual(f.calls.map(c=>c.kind),['read','write','write','read','write','write','read','write','write']);
  assert.deepEqual(f.calls[0].values,['igdb','42']);assert.deepEqual(f.calls.at(-1)!.values,[1,71,1,'Fixture rationale']);
  assert.ok(f.handles.every(h=>h.released===1&&h.destroyed===0));assert.equal(f.clock.timers.size,0);
});
test('late cache connection acquisition is destroyed without any cache/history SQL',async()=>{
  const f=fixture(),late=deferred<VectorDriverConnection>();f.lateAcquisitions.push(late.promise);
  const work=f.deps.cacheGame(game),rejected=assert.rejects(work,timeout);await flush();f.clock.advance(2001);await rejected;
  late.resolve(f.connection());await flush();assert.equal(f.calls.length,0);assert.equal(f.handles[0].destroyed,1);assert.equal(f.handles[0].released,0);
});
test('cancelled SQL cache read cannot initiate a write when it eventually resolves',async()=>{
  const f=fixture(),late=deferred<unknown>(),abort=new AbortController();f.read(()=>late.promise);
  const work=f.deps.cacheGame(game,abort.signal),rejected=assert.rejects(work,e=>e instanceof VectorDatabaseInterrupted&&e.reason==='cancelled');
  await flush();abort.abort();await rejected;late.resolve([[],[]]);await flush();assert.deepEqual(f.calls.map(c=>c.kind),['read']);
  assert.equal(f.handles[0].destroyed,1);assert.equal(f.handles[0].released,0);assert.equal(f.clock.timers.size,0);
});
test('late metadata read inside cache cannot initiate SQL writes after cancellation',async()=>{
  const f=fixture(),late=deferred<Record<string,unknown>>(),abort=new AbortController();f.details(()=>late.promise);
  const work=f.deps.cacheGame({id:'42',name:'Woodle',genres:[],platforms:[]},abort.signal);await flush();abort.abort();late.resolve(metadata);
  await assert.rejects(work,e=>e instanceof VectorDatabaseInterrupted&&e.reason==='cancelled');assert.deepEqual(f.calls.map(c=>c.kind),['read']);assert.equal(f.handles[0].released,1);
});
test('cache scope deadline applies across statements, not a fresh deadline per write',async()=>{
  const f=fixture();f.read(async()=>{f.clock.advance(2001);return [[],[]];});
  await assert.rejects(f.deps.cacheGame(game),timeout);assert.deepEqual(f.calls.map(c=>c.kind),['read']);assert.equal(f.handles[0].released,0);assert.equal(f.handles[0].destroyed,1);
});
test('delayed optional writes are uncertain and never released, replayed or followed by dependent writes',async()=>{
  const f=fixture(),late=deferred<unknown>();let applied=false;f.write(async()=>{applied=true;return late.promise;});
  const work=f.deps.cacheGame(game),rejected=assert.rejects(work,e=>e instanceof VectorDatabaseInterrupted&&e.outcomeUncertain);await flush();f.clock.advance(2001);await rejected;
  assert.equal(applied,true);late.resolve([{insertId:71},[]]);await flush();assert.deepEqual(f.calls.map(c=>c.kind),['read','write']);
  assert.equal(f.handles[1].destroyed,1);assert.equal(f.handles[1].released,0);assert.equal(f.clock.timers.size,0);
});
test('history write lost acknowledgement is not retried or reported successful',async()=>{
  const f=fixture(),error={code:'PROTOCOL_CONNECTION_LOST'};let applied=0;f.write(async()=>{applied++;throw error;});
  await assert.rejects(f.deps.recordRecommendation(1,71,1,'Fixture'),e=>e===error);assert.equal(applied,1);assert.equal(f.handles[0].destroyed,1);assert.equal(f.handles[0].released,0);
});
test('the existing hydration database timer forwards cancellation to the adapter',async context=>{
  context.mock.timers.enable({apis:['setTimeout']});const f=fixture(),late=deferred<unknown>();let entered!:()=>void;const started=new Promise<void>(r=>{entered=r;});
  f.read(async()=>{entered();return late.promise;});
  const work=hydrateRecommendations([{rankPosition:1,gameTitle:'Woodle'}],{userId:1,preferredDifficulty:'Any',databaseTimeoutMs:2000,parallelLookups:true},f.deps);
  await started;context.mock.timers.tick(2000);const [card]=await work;
  assert.equal(card.internalGameId,null);assert.equal(card.rawgExternalId,'42');assert.equal(card.title,'Woodle');assert.equal(f.handles[0].destroyed,1);assert.equal(f.handles[0].released,0);
  late.resolve([[],[]]);await flush();assert.ok(f.calls.every(c=>c.kind==='read'));assert.equal(f.clock.timers.size,0);
});
function attach(){
  const h=integrated(),f=fixture([{game_id:71,cover_image_url:metadata.cover_image_url,rawg_rating:4.2}]);h.deps.hydration=f.deps;
  return {h,f};
}
test('saved provider keeps a valid reply and snapshot after an adapter read timeout; completed retry never regenerates',async context=>{
  context.mock.timers.enable({apis:['setTimeout']});const {h,f}=attach(),late=deferred<unknown>();let entered!:()=>void;const started=new Promise<void>(r=>{entered=r;});
  f.read(async()=>{entered();return late.promise;});const alice={uid:'alice'},id=(await h.f.service.create(alice,{creationKey:randomUUID()})).conversation.conversationId;
  const input={requestId:randomUUID(),expectedLastTurnNo:0,message:'Fixture prompt',filter:'Steam Deck'},work=h.f.service.send(alice,id,input);
  await started;context.mock.timers.tick(2000);const result=await work;
  assert.equal(result.status,'completed');assert.equal(result.messages[1].content,'Try Woodle.');assert.equal(result.messages[1].recommendations[0].gameId,null);assert.equal(result.messages[1].recommendations[0].external_api_id,'42');
  late.resolve([[],[]]);await flush();assert.equal((await h.f.service.send(alice,id,input)).status,'completed');assert.equal(h.requests.length,1);assert.equal(h.f.messages.length,2);assert.ok(f.calls.every(c=>c.kind==='read'));
});
test('adapter-backed optional writes do not repeat when durable finalization retries or loses its acknowledgement',async()=>{
  for(const lost of [false,true]){const {h,f}=attach();let history=0;f.write(async sql=>{assert.match(sql,/INSERT INTO recommendations/);history++;if(lost)h.f.loseNextCommit();else h.f.failCommits(1);return [{insertId:91},[]];});
    const alice={uid:'alice'},id=(await h.f.service.create(alice,{creationKey:randomUUID()})).conversation.conversationId;
    const input={requestId:randomUUID(),expectedLastTurnNo:0,message:'Fixture prompt',filter:null};
    const result=await h.f.service.send(alice,id,input);assert.equal(result.status,'completed');assert.equal(result.messages[1].recommendations[0].recommendationId,91);
    assert.equal((await h.f.service.retryRequest(alice,id,input.requestId)).status,'completed');assert.equal(history,1);assert.equal(h.requests.length,1);assert.equal(h.f.messages.length,2);
  }
});
test('extracted legacy cache algorithm still updates only missing metadata and preserves warning/fallback behavior',async()=>{
  const calls:{sql:string;values:readonly unknown[]|undefined}[]=[],warnings:unknown[]=[];
  const cache=createGameCache({read:async(sql,values)=>{calls.push({sql,values});return [[{game_id:9,cover_image_url:null,rawg_rating:null}],[]];},write:async(sql,values)=>{calls.push({sql,values});return [{affectedRows:1},[]];}},async()=>{throw Error('must not fetch');},(...args)=>{warnings.push(args);});
  assert.equal(await cache(game),9);assert.equal(calls.length,2);assert.match(calls[1].sql,/UPDATE games/);assert.deepEqual(calls[1].values,[metadata.cover_image_url,4.2,9]);assert.equal(warnings.length,0);
  const fallback=createGameCache({read:async()=>[[],[]],write:async()=>[{insertId:8},[]]},async()=>{throw Error('fake metadata failure');},(...args)=>{warnings.push(args);});
  assert.equal(await fallback({id:1,name:'Fixture'}),8);assert.equal(warnings.length,1);
});

test('saved turn survives an unconfirmed optional history write without publishing its late result',async context=>{
  context.mock.timers.enable({apis:['setTimeout']});const {h,f}=attach(),late=deferred<unknown>();let entered!:()=>void,applied=0;
  const started=new Promise<void>(r=>{entered=r;});f.write(async()=>{applied++;entered();return late.promise;});
  const alice={uid:'alice'},id=(await h.f.service.create(alice,{creationKey:randomUUID()})).conversation.conversationId;
  const input={requestId:randomUUID(),expectedLastTurnNo:0,message:'Fixture prompt',filter:null},pending=h.f.service.send(alice,id,input);
  await started;context.mock.timers.tick(2000);const completed=await pending;
  assert.equal(completed.status,'completed');assert.equal(completed.messages[1].content,'Try Woodle.');assert.equal(completed.messages[1].recommendations[0].recommendationId,null);
  assert.equal(applied,1);assert.equal(f.handles[1].destroyed,1);assert.equal(f.handles[1].released,0);
  late.resolve([{insertId:91},[]]);await flush();const restored=await h.f.service.retrieveTurn(alice,id,input.requestId);
  assert.equal(restored.messages[1].recommendations[0].recommendationId,null);assert.equal(h.requests.length,1);assert.equal(f.clock.timers.size,0);
});
test('overlapping saved sends preserve one durable turn, payload hash and one optional history insert',async()=>{
  const {h,f}=attach();let entered!:()=>void,release!:()=>void;
  const started=new Promise<void>(r=>{entered=r;}),wait=new Promise<void>(r=>{release=r;}),generate=h.deps.generate;
  h.deps.generate=async input=>{entered();await wait;return generate(input);};
  const alice={uid:'alice'},id=(await h.f.service.create(alice,{creationKey:randomUUID()})).conversation.conversationId;
  const input={requestId:randomUUID(),expectedLastTurnNo:0,message:'Fixture prompt',filter:'Steam Deck'};
  const first=h.f.service.send(alice,id,input);await started;const hashes=h.f.messages.map(m=>m.requestHash);
  assert.equal((await h.f.service.send(alice,id,input)).status,'pending');release();assert.equal((await first).status,'completed');
  assert.equal((await h.f.service.retryRequest(alice,id,input.requestId)).status,'completed');
  assert.equal(h.requests.length,1);assert.equal(h.f.messages.length,2);assert.deepEqual(h.f.messages.map(m=>m.requestHash),hashes);
  assert.equal(f.calls.filter(c=>c.sql.includes('INSERT INTO recommendations')).length,1);
});
