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

test('late acquisition after deadline is destroyed once, never used or released',async()=>{
  const f=fixture(),late=deferred<VectorDriverConnection>(),d=driver();f.pending.push(late.promise);
  const scope=f.db.scope(limits),work=scope.read('SELECT value'),rejected=assert.rejects(work,interrupted('acquire'));
  await flush();f.clock.advance(21);await rejected;late.resolve(d.connection);await flush();
  assert.deepEqual(d.calls,['destroy']);assert.equal(f.clock.timers.size,0);scope.dispose();
});
test('cancellation during acquisition also cleans a late connection; late rejection is observed',async()=>{
  for(const rejects of [false,true]){const f=fixture(),late=deferred<VectorDriverConnection>(),abort=new AbortController(),d=driver();f.pending.push(late.promise);
    const scope=f.db.scope({...limits,signal:abort.signal}),work=scope.read('SELECT value'),rejected=assert.rejects(work,interrupted('acquire','cancelled'));
    await flush();abort.abort();await rejected;if(rejects)late.reject(Error('private driver error'));else late.resolve(d.connection);await flush();
    assert.equal(d.destroyed,rejects?0:1);assert.equal(d.released,0);assert.equal(f.clock.timers.size,0);
  }
});
test('expired, disposed and pre-cancelled scopes acquire nothing',async()=>{
  const f=fixture(),abort=new AbortController();abort.abort();
  await assert.rejects(f.db.scope({...limits,signal:abort.signal}).read('SELECT value'),interrupted('acquire','cancelled'));
  const expired=f.db.scope(limits);f.clock.advance(101);await assert.rejects(expired.write('INSERT INTO fixture VALUES (?)',[1]),interrupted());
  const disposed=f.db.scope(limits);disposed.dispose();await assert.rejects(disposed.read('SELECT value'),interrupted(undefined,'cancelled'));assert.equal(f.acquires,0);
});
test('successful standalone reads/writes release idle connections and preserve parameter/result shapes',async()=>{
  const f=fixture(),scope=f.db.scope(limits);assert.deepEqual(await scope.read('SELECT value WHERE id=?',[1]),[[{value:1}],[]]);
  assert.deepEqual(await scope.write('UPDATE fixture SET value=?',[2]),[{affectedRows:1},[]]);
  assert.equal(f.connections.length,2);assert.deepEqual(f.connections.map(d=>d.statements[0].values),[[1],[2]]);for(const d of f.connections){assert.equal(d.released,1);assert.equal(d.destroyed,0);}assert.equal(f.clock.timers.size,0);scope.dispose();
});
test('transaction owns begin, statements, commit and release in order; leaked facades are fenced',async()=>{
  const f=fixture(),scope=f.db.scope(limits);let leaked!:VectorStatements;
  assert.equal(await scope.transaction(async tx=>{leaked=tx;await tx.read('SELECT value');await tx.write('INSERT INTO fixture VALUES (?)',[1]);return 42;}),42);
  const d=f.connections[0];assert.deepEqual(d.calls,['begin','read','write','commit','release']);
  await assert.rejects(leaked.write('UPDATE fixture SET value=2'),VectorDatabaseUsageError);assert.equal(d.calls.length,5);assert.equal(f.clock.timers.size,0);
});
test('callback errors rollback before release and rollback failures preserve the original error',async()=>{
  for(const fails of [false,true]){const f=fixture(),d=driver(),original=new Error('original callback failure');f.pending.push(Promise.resolve(d.connection));
    if(fails)d.rollback(async()=>{throw Error('rollback detail');});
    await assert.rejects(f.db.scope(limits).transaction(async tx=>{await tx.write('UPDATE fixture SET value=1');throw original;}),e=>e===original);
    assert.deepEqual(d.calls,['begin','write','rollback',fails?'destroy':'release']);assert.equal(f.clock.timers.size,0);
  }
});
test('slow read is destroyed and its late callback cannot initiate a write, commit or rollback',async()=>{
  const f=fixture(),d=driver(),late=deferred<unknown>();d.read(()=>late.promise);f.pending.push(Promise.resolve(d.connection));let leaked!:VectorStatements;
  const scope=f.db.scope(limits),work=scope.transaction(async tx=>{leaked=tx;await tx.read('SELECT value');await tx.write('UPDATE fixture SET value=2');});
  const rejected=assert.rejects(work,interrupted('read'));await flush();f.clock.advance(31);await rejected;
  late.resolve([[{value:1}],[]]);await flush();await assert.rejects(leaked.write('INSERT INTO fixture VALUES (1)'));
  assert.deepEqual(d.calls,['begin','read','destroy']);assert.equal(f.clock.timers.size,0);
});
test('an idle callback crossing the request deadline is fenced before its next write',async()=>{
  const f=fixture(),pause=deferred<void>();let leaked!:VectorStatements;
  const scope=f.db.scope(limits),work=scope.transaction(async tx=>{leaked=tx;await pause.promise;await tx.write('UPDATE fixture SET value=2');});
  const rejected=assert.rejects(work,interrupted('work'));await flush();f.clock.advance(101);await rejected;pause.resolve();await flush();
  assert.deepEqual(f.connections[0].calls,['begin','destroy']);await assert.rejects(leaked.read('SELECT value'));assert.equal(f.clock.timers.size,0);
});
test('cancellation during COMMIT reports uncertainty, never retries/rolls back/releases, and maps to 503',async()=>{
  const f=fixture(),d=driver(),ack=deferred<void>(),abort=new AbortController();let committed=false;
  d.commit(async()=>{committed=true;await ack.promise;});f.pending.push(Promise.resolve(d.connection));
  const scope=f.db.scope({...limits,signal:abort.signal});let observed:unknown;
  const work=chatPersistence(async()=>{try{return await scope.transaction(async tx=>{await tx.write('INSERT INTO fixture VALUES (?)',['stable-request-id']);});}catch(e){observed=e;throw e;}});
  const rejected=assert.rejects(work,(e:any)=>e.status===503&&e.code==='CHAT_PERSISTENCE_UNCERTAIN');await flush();abort.abort();await rejected;
  assert.ok(committed);assert.ok(observed instanceof VectorDatabaseInterrupted&&observed.outcomeUncertain);
  ack.resolve();await flush();assert.deepEqual(d.calls,['begin','write','commit','destroy']);assert.equal(f.clock.timers.size,0);
});
test('lost COMMIT acknowledgement preserves driver error and permits read-only caller reconciliation on a fresh connection',async()=>{
  const f=fixture(),d=driver(),error={code:'PROTOCOL_CONNECTION_LOST'},store=new Set<string>();
  d.commit(async()=>{store.add('stable-request-id');throw error;});f.pending.push(Promise.resolve(d.connection));
  const scope=f.db.scope(limits);await assert.rejects(scope.transaction(async tx=>{await tx.write('INSERT INTO fixture VALUES (?)',['stable-request-id']);}),e=>e===error);
  assert.deepEqual(d.calls,['begin','write','commit','destroy']);
  const fresh=driver();fresh.read(async()=>[[{completed:store.has('stable-request-id')}],[]]);f.pending.push(Promise.resolve(fresh.connection));
  assert.deepEqual(await scope.read('SELECT completed WHERE request_id=?',['stable-request-id']),[[{completed:true}],[]]);
  assert.deepEqual(fresh.calls,['read','release']);assert.equal(d.calls.filter(x=>x==='write').length,1);
});
test('per-operation acquisition timeout does not reset the scope deadline or prevent fresh reconciliation',async()=>{
  const f=fixture(),late=deferred<VectorDriverConnection>(),d=driver();f.pending.push(late.promise);const scope=f.db.scope(limits);
  const work=scope.read('SELECT value'),rejected=assert.rejects(work,interrupted('acquire'));await flush();f.clock.advance(21);await rejected;
  await scope.read('SELECT value');late.resolve(d.connection);await flush();assert.equal(d.destroyed,1);f.clock.advance(80);
  await assert.rejects(scope.read('SELECT value'),interrupted());assert.equal(f.acquires,2);
});
test('driver statement rejection destroys the connection; beginning/commit failures never return uncertain state to pool',async()=>{
  for(const stage of ['begin','read','write','commit']){const f=fixture(),d=driver(),error={code:'ER_LOCK_DEADLOCK'};f.pending.push(Promise.resolve(d.connection));
    if(stage==='begin')d.begin(async()=>{throw error;});if(stage==='read')d.read(async()=>{throw error;});if(stage==='write')d.write(async()=>{throw error;});if(stage==='commit')d.commit(async()=>{throw error;});
    await assert.rejects(f.db.scope(limits).transaction(async tx=>{await tx.read('SELECT value');await tx.write('UPDATE fixture SET value=1');}),e=>e===error);
    assert.equal(d.destroyed,1);assert.equal(d.released,0);assert.equal(f.clock.timers.size,0);
  }
});
test('concurrent/unawaited statements are not queued behind a timed-out transaction',async()=>{
  for(const concurrent of [false,true]){const f=fixture(),d=driver(),late=deferred<unknown>();d.read(()=>late.promise);f.pending.push(Promise.resolve(d.connection));
    await assert.rejects(f.db.scope(limits).transaction(async tx=>{const first=tx.read('SELECT value');if(concurrent)await Promise.all([first,tx.write('UPDATE fixture SET value=2')]);}));
    late.resolve([[],[]]);await flush();assert.equal(d.calls.includes('commit'),false);assert.equal(d.calls.includes('write'),false);assert.equal(d.destroyed,1);assert.equal(d.released,0);assert.equal(f.clock.timers.size,0);
  }
});
test('dispose aborts active operations; invalid limits and manual transaction/DDL SQL never dispatch',async()=>{
  for(const key of ['timeoutMs','acquireTimeoutMs','statementTimeoutMs'])for(const invalid of [0,-1,NaN,Infinity,2147483648])assert.throws(()=>fixture().db.scope({...limits,[key]:invalid}),VectorDatabaseUsageError);
  for(const sql of ['COMMIT','BEGIN','ROLLBACK','CREATE TABLE fixture (id INT)','SELECT 1; COMMIT']){const f=fixture();await assert.rejects(f.db.scope(limits).read(sql),VectorDatabaseUsageError);assert.deepEqual(f.connections[0].calls,['destroy']);}
  const f=fixture(),d=driver(),late=deferred<unknown>();d.read(()=>late.promise);f.pending.push(Promise.resolve(d.connection));const scope=f.db.scope(limits);
  const work=scope.read('SELECT value'),rejected=assert.rejects(work,interrupted(undefined,'cancelled'));await flush();scope.dispose();scope.dispose();await rejected;
  late.reject(Error('late private driver error'));await flush();assert.equal(d.destroyed,1);assert.equal(d.released,0);assert.equal(f.clock.timers.size,0);
});

test('late BEGIN, write and COMMIT completions cannot release or resume a discarded transaction',async()=>{
  for(const stage of ['begin','write','commit'] as const){
    const f=fixture(),d=driver(),late=deferred<any>();f.pending.push(Promise.resolve(d.connection));
    if(stage==='begin')d.begin(()=>late.promise);if(stage==='write')d.write(()=>late.promise);if(stage==='commit')d.commit(()=>late.promise);
    const work=f.db.scope(limits).transaction(async tx=>{await tx.write('INSERT INTO fixture VALUES (?)',['stable-id']);return 'completed';});
    const rejected=assert.rejects(work,e=>e instanceof VectorDatabaseInterrupted&&e.stage===stage&&e.outcomeUncertain);
    await flush();f.clock.advance(31);await rejected;const callsBefore=[...d.calls];late.resolve(stage==='write'?[{affectedRows:1},[]]:undefined);await flush();
    assert.deepEqual(d.calls,callsBefore);assert.equal(d.released,0);assert.equal(d.destroyed,1);assert.equal(d.calls.includes('rollback'),false);assert.equal(f.clock.timers.size,0);
  }
});
test('rollback timeout preserves the original callback error and never releases uncertain state',async()=>{
  const f=fixture(),d=driver(),late=deferred<void>(),original=new Error('original callback failure');d.rollback(()=>late.promise);f.pending.push(Promise.resolve(d.connection));
  const work=f.db.scope(limits).transaction(async tx=>{await tx.write('UPDATE fixture SET value=1');throw original;});
  const rejected=assert.rejects(work,e=>e===original);await flush();f.clock.advance(31);await rejected;late.resolve();await flush();
  assert.deepEqual(d.calls,['begin','write','rollback','destroy']);assert.equal(f.clock.timers.size,0);
});
test('cancelling one Vector scope does not close another scope or change the injected pool',async()=>{
  const f=fixture(),one=driver(),two=driver(),first=deferred<unknown>(),second=deferred<unknown>(),abort=new AbortController();
  one.read(()=>first.promise);two.read(()=>second.promise);f.pending.push(Promise.resolve(one.connection),Promise.resolve(two.connection));
  const getConnection=f.pool.getConnection,a=f.db.scope({...limits,signal:abort.signal}),b=f.db.scope(limits);
  const left=a.read('SELECT value'),right=b.read('SELECT value'),rejected=assert.rejects(left,interrupted(undefined,'cancelled'));
  await flush();abort.abort();await rejected;assert.equal(one.destroyed,1);assert.equal(two.destroyed,0);assert.equal(two.released,0);
  second.resolve([[{value:2}],[]]);assert.deepEqual(await right,[[{value:2}],[]]);first.reject(Error('late driver failure'));await flush();
  a.dispose();b.dispose();assert.equal(two.released,1);assert.equal(two.destroyed,0);assert.equal(f.pool.getConnection,getConnection);assert.equal(f.clock.timers.size,0);
});
