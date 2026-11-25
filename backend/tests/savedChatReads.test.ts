import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createVectorDatabase, VectorDatabaseInterrupted, VectorDatabaseUsageError,
  type VectorDriverConnection, type VectorDriverPool, type VectorDatabaseClock, type VectorStatements} from '../src/database/vectorDatabase';
import {chatPersistence} from '../src/database/chatPersistence';
import type {Pool} from 'mysql2/promise';

// Compile-time structural contract: production pool is accepted without casting or importing its bootstrap.
const acceptsMysqlPool = (pool: Pool) => createVectorDatabase(pool); void acceptsMysqlPool;
class Clock implements VectorDatabaseClock {
  time=0;id=0;timers=new Map<number,{at:number;callback:()=>void}>();
  now(){return this.time;}
  set(callback:()=>void,ms:number){this.timers.set(++this.id,{at:this.time+ms,callback});return this.id;}
  clear(id:unknown){this.timers.delete(id as number);}
  advance(ms:number){this.time+=ms;for(const [id,t] of [...this.timers])if(t.at<=this.time){this.timers.delete(id);t.callback();}}
}
function deferred<T>(){let resolve!:(v:T)=>void,reject!:(e:unknown)=>void;const promise=new Promise<T>((r,j)=>{resolve=r;reject=j;});return {promise,resolve,reject};}
const flush=()=>new Promise<void>(resolve=>setImmediate(resolve));
const limits={timeoutMs:100,acquireTimeoutMs:20,statementTimeoutMs:30};
function driver(){
  const calls:string[]=[],statements:{sql:string;values:unknown[]|undefined}[]=[];let active=0,released=0,destroyed=0;
  let read=async()=>[[{value:1}],[]] as unknown,write=async()=>[{affectedRows:1},[]] as unknown;
  let begin=async()=>{},commit=async()=>{},rollback=async()=>{};
  const invoke=async(name:string,work:()=>Promise<unknown>)=>{calls.push(name);active++;try{return await work();}finally{active--;}};
  const connection:VectorDriverConnection={
    query:async(sql,values)=>{statements.push({sql,values});return invoke('read',read);},execute:async(sql,values)=>{statements.push({sql,values});return invoke('write',write);},
    beginTransaction:async()=>{await invoke('begin',begin);},commit:async()=>{await invoke('commit',commit);},rollback:async()=>{await invoke('rollback',rollback);},
    release(){assert.equal(active,0,'never release an in-flight connection');calls.push('release');released++;},
    destroy(){calls.push('destroy');destroyed++;},
  };
  return {connection,calls,statements,get released(){return released;},get destroyed(){return destroyed;},
    read(fn:typeof read){read=fn;},write(fn:typeof write){write=fn;},begin(fn:typeof begin){begin=fn;},commit(fn:typeof commit){commit=fn;},rollback(fn:typeof rollback){rollback=fn;}};
}
function fixture(){const clock=new Clock(),connections:ReturnType<typeof driver>[]=[],pending:Promise<VectorDriverConnection>[]=[];let acquires=0;
  const pool:VectorDriverPool={getConnection(){acquires++;if(pending.length)return pending.shift()!;const d=driver();connections.push(d);return Promise.resolve(d.connection);}};
  return {clock,connections,pending,pool,db:createVectorDatabase(pool,clock),get acquires(){return acquires;}};
}
const interrupted=(stage?:string,reason='timeout')=>(e:unknown)=>e instanceof VectorDatabaseInterrupted&&e.reason===reason&&(!stage||e.stage===stage);


import {createSavedChatReadStorage} from '../src/database/savedChatStorage';
import {createSavedChatReads} from '../src/services/savedChatReads';
import {chatRequestHash} from '../src/database/chatRequestHash';
import {chatService} from '../src/services/chatService';
import {chatContextStore} from '../src/services/chatContextStore';
import {recommendationContext} from '../src/services/recommendationContext';
const id='11111111-1111-4111-8111-111111111111';
const row={conversationId:id,title:'Chat',status:'active',lastTurnNo:0,processing:0,createdAt:'2026-11-16T12:00:00.000000Z',updatedAt:'2026-11-16T12:00:00.000000Z'};
const identity={uid:'Owner'};
function reads(f:ReturnType<typeof fixture>){return createSavedChatReads(createSavedChatReadStorage(f.db),limits);}
function enqueue(f:ReturnType<typeof fixture>,rows:unknown[]){const d=driver();d.read(async()=>[rows,[]]);f.pending.push(Promise.resolve(d.connection));return d;}
const uncertain=(e:any)=>e.status===503&&e.code==='CHAT_PERSISTENCE_UNCERTAIN';
test('read storage exposes only read and fences leaked capabilities after completion',async()=>{
 const f=fixture();let leaked:any;await createSavedChatReadStorage(f.db).usingRead(limits,async r=>{assert.deepEqual(Object.keys(r),['read']);leaked=r;await r.read('SELECT value');});
 await assert.rejects(leaked.read('SELECT value'));assert.equal(f.acquires,1);
});
test('list/get retain legacy DTOs, owner predicates and exact case-sensitive UID lookup',async()=>{
 for(const method of ['list','get'] as const){const f=fixture(),o=enqueue(f,[{user_id:7,is_active:true}]),d=enqueue(f,[row]);
 const result=await reads(f)[method](identity,method==='get'?id:{});
 const legacy=chatService({query:async()=>[[row],[]]} as unknown as Pool,{find:async()=>({user_id:7,is_active:true})} as any);
 assert.deepEqual(result,await legacy[method](identity,method==='get'?id:{}));
 assert.deepEqual(o.statements[0].values,['Owner','Owner']);assert.match(o.statements[0].sql,/BINARY firebase_id = BINARY/);
 assert.match(d.statements[0].sql,/owner_user_id = \?/);assert.deepEqual(d.statements[0].values,method==='get'?[id,7]:[7,21]);
 assert.equal(o.released,1);assert.equal(d.released,1);
 }
});
test('missing authentication, absent/inactive SQL accounts and unowned conversations fail closed',async()=>{
 for(const [account,code] of [[[], 'CHAT_ACCOUNT_REQUIRED'],[[{user_id:7,is_active:false}],'ACCOUNT_INACTIVE']] as const){const f=fixture();enqueue(f,[...account]);await assert.rejects(reads(f).list(identity),(e:any)=>e.code===code);assert.equal(f.acquires,1);}
 const f=fixture();await assert.rejects(reads(f).list({uid:''}),(e:any)=>e.status===401);assert.equal(f.acquires,0);
 enqueue(f,[{user_id:8,is_active:true}]);const d=enqueue(f,[]);await assert.rejects(reads(f).get(identity,id),(e:any)=>e.status===404);assert.deepEqual(d.statements[0].values,[id,8]);
});
test('preferences preserve legacy result and SQL while sharing a single scope',async()=>{
 const f=fixture(),data=[[{preferred_difficulty:'Normal',available_time_minutes:30}],[{name:'PC'}],[{name:'RPG'}]],queries:any[]=[];
 const drivers=data.map(rows=>enqueue(f,rows));
 const expected=await recommendationContext({query:async(sql:any,values:any)=>{queries.push({sql,values});return [data[queries.length-1],[]];}} as unknown as Pool,undefined as any,undefined as any).getUserFullPreferences(7);
 assert.deepEqual(await reads(f).preferences(7),expected);
 assert.equal(f.acquires,3);assert.deepEqual(drivers.map(d=>({sql:d.statements[0].sql.replace(/\s+/g,' ').trim(),values:d.statements[0].values})),queries.map(q=>({...q,sql:q.sql.replace(/\s+/g,' ').trim()})));
});
test('stalled owner acquisition destroys a late connection and never starts conversation lookup',async()=>{
 const f=fixture(),late=deferred<VectorDriverConnection>(),d=driver();f.pending.push(late.promise);
 const rejection=assert.rejects(reads(f).list(identity),uncertain);await flush();f.clock.advance(21);await rejection;late.resolve(d.connection);await flush();assert.deepEqual(d.calls,['destroy']);assert.equal(f.acquires,1);
});
test('cancelled/delayed ownership reads cannot initiate dependent reads',async()=>{
 for(const cancel of [true,false]){const f=fixture(),d=driver(),late=deferred<unknown>(),abort=new AbortController();d.read(()=>late.promise);f.pending.push(Promise.resolve(d.connection));
 const rejection=assert.rejects(reads(f).get(identity,id,{signal:abort.signal}),uncertain);await flush();if(cancel)abort.abort();else f.clock.advance(31);await rejection;
 late.resolve([[{user_id:7,is_active:true}],[]]);await flush();assert.equal(f.acquires,1);assert.deepEqual(d.calls,['read','destroy']);}
});
test('nested preference reads cannot reset the original operation deadline',async()=>{
 const f=fixture();for(let i=0;i<2;i++){const d=driver();d.read(async()=>{f.clock.time+=60;return [[],[]];});f.pending.push(Promise.resolve(d.connection));}
 await assert.rejects(createSavedChatReads(createSavedChatReadStorage(f.db),{timeoutMs:100,acquireTimeoutMs:100,statementTimeoutMs:100}).preferences(7),uncertain);assert.equal(f.acquires,2);
});
test('pre-cancelled reads acquire nothing; independent later operation still works',async()=>{
 const f=fixture(),abort=new AbortController();abort.abort();await assert.rejects(reads(f).preferences(7,{signal:abort.signal}),uncertain);assert.equal(f.acquires,0);
 enqueue(f,[]);enqueue(f,[]);enqueue(f,[]);assert.deepEqual(await reads(f).preferences(7),{preferredDifficulty:'Any',availableTimeMinutes:null,userPlatforms:[],favoriteGenres:[]});
});
test('history query and results exactly match legacy owner-scoped completed predecessor reads',async()=>{
 const input={ownerUserId:7,attemptId:id,conversationId:id,requestId:id,turnNo:4,message:'test',filter:null,ignoreUserPreferences:false};
 const f=fixture(),d=enqueue(f,[{sentinel:1}]);let sql='',values:unknown;
 const legacy=chatContextStore({query:async(s:any,v:any)=>{sql=s;values=v;return [[{sentinel:1}],[]];}} as unknown as Pool);
 assert.deepEqual(await reads(f).history(input),await legacy.history(input));
 assert.equal(d.statements[0].sql.replace(/\s+/g,' ').trim(),sql.replace(/\s+/g,' ').trim());assert.deepEqual(d.statements[0].values,values);
});
test('read-only injection reaches service/store without invoking legacy pool or provisioning',async()=>{
 const bad=()=>{throw Error('legacy path used');};const pool={query:bad,getConnection:bad} as unknown as Pool;
 const result={conversations:[],nextCursor:null};const injected={list:async()=>result,get:async()=>row,loadRequest:async()=>({filter:null,expectedLastTurnNo:0}),history:async()=>[]};
 const service=chatService(pool,{find:bad} as any,undefined,injected as any);assert.equal(await service.list(identity),result);assert.equal(await service.get(identity,id),row);
 const store=chatContextStore(pool,injected as any);assert.deepEqual(await store.history({} as any),[]);assert.deepEqual(await store.loadRequest({} as any),{filter:null,expectedLastTurnNo:0});
});

test('stored filtered request retains hash validation, owner predicates and legacy parsing',async()=>{
 const input={ownerUserId:7,attemptId:id,conversationId:id,requestId:id,turnNo:1,message:'test',filter:'RPG',ignoreUserPreferences:false};
 const context={filter:'RPG',expectedLastTurnNo:0};
 const data={content:input.message,requestContext:JSON.stringify(context),requestHash:chatRequestHash({...input,expectedLastTurnNo:0})};
 const f=fixture(),d=enqueue(f,[data]);let query='',params:unknown;
 const legacy=chatContextStore({query:async(s:any,v:any)=>{query=s;params=v;return [[data],[]];}} as unknown as Pool);
 assert.deepEqual(await reads(f).loadRequest(input),await legacy.loadRequest(input));
 assert.equal(d.statements[0].sql.replace(/\s+/g,' ').trim(),query.replace(/\s+/g,' ').trim());assert.deepEqual(d.statements[0].values,params);
 enqueue(f,[{...data,requestHash:'invalid'}]);await assert.rejects(reads(f).loadRequest(input),(e:any)=>e.code==='CHAT_DATA_INVALID');
 enqueue(f,[]);await assert.rejects(reads(f).loadRequest({...input,ownerUserId:8}),(e:any)=>e.status===404);
});
