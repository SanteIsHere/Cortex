import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createVectorProcessingBudget, VectorDeadlineInterrupted} from '../src/services/vectorDeadline';
import {createVectorConnectionAdmission, vectorAdmissionFor, VECTOR_MAX_OUTSTANDING_ACQUISITIONS, VectorAdmissionRejected, type VectorConnectionAdmission} from '../src/database/vectorAdmission';
import {createVectorDatabase, VectorDatabaseInterrupted, type VectorDriverConnection, type VectorDriverPool} from '../src/database/vectorDatabase';
import {chatPersistence} from '../src/database/chatPersistence';
import {Clock, deferred, flush} from './vectorInfrastructureFixture';
const limits={timeoutMs:100,acquireTimeoutMs:20,statementTimeoutMs:80};
function connection(){const calls:string[]=[];const raw:VectorDriverConnection={
 query:async()=>{calls.push('read');return [[{value:1}],[]];},execute:async()=>{calls.push('write');return [{affectedRows:1},[]];},
 beginTransaction:async()=>{calls.push('begin');},commit:async()=>{calls.push('commit');},rollback:async()=>{calls.push('rollback');},
 release:()=>{calls.push('release');},destroy:()=>{calls.push('destroy');},
};return {raw,calls};}
const interrupted=(reason='timeout')=>(e:unknown)=>e instanceof VectorDatabaseInterrupted&&e.reason===reason;

test('budget construction is inert and nested caps cannot extend the original deadline',()=>{
 const clock=new Clock(),budget=createVectorProcessingBudget({timeoutMs:100,finalizationReserveMs:30,now:()=>clock.now()});
 assert.equal(clock.timers.size,0);clock.advance(20);const child=budget.processing.cap(100);assert.equal(child.remainingMs(),50);
 clock.advance(49);assert.equal(child.remainingMs(),1);clock.advance(1);assert.throws(()=>child.checkActive(),VectorDeadlineInterrupted);assert.equal(budget.finalization.remainingMs(),30);assert.equal(clock.timers.size,0);
});
test('processing cutoff preserves provisional finalization tail rather than starting a new budget',async()=>{
 const clock=new Clock(),budget=createVectorProcessingBudget({timeoutMs:100,finalizationReserveMs:30,now:()=>clock.now()}),d=connection();
 const db=createVectorDatabase({getConnection:async()=>d.raw},clock);clock.advance(70);
 await assert.rejects(db.scope({...limits,deadline:budget.processing}).read('SELECT value'),interrupted());assert.equal(d.calls.length,0);
 const final=db.scope({...limits,deadline:budget.finalization});await final.transaction(async tx=>{await tx.write('UPDATE fixture SET value=?',[1]);});final.dispose();
 assert.deepEqual(d.calls,['begin','write','commit','release']);clock.advance(30);
 await assert.rejects(db.scope({...limits,deadline:budget.finalization}).read('SELECT value'),interrupted());
});
test('inherited budget expires while acquisition stalls, even with a fresh local scope timeout',async()=>{
 const clock=new Clock(),budget=createVectorProcessingBudget({timeoutMs:100,finalizationReserveMs:30,now:()=>clock.now()}),late=deferred<VectorDriverConnection>(),d=connection(),pool={getConnection:()=>late.promise},admission=vectorAdmissionFor(pool);
 clock.advance(90);const scope=createVectorDatabase(pool,clock).scope({...limits,deadline:budget.finalization});const rejection=assert.rejects(scope.read('SELECT value'),interrupted());await flush();clock.advance(11);await rejection;
 assert.equal(admission.snapshot().outstanding,1);scope.dispose();late.resolve(d.raw);await flush();assert.deepEqual(d.calls,['destroy']);assert.equal(admission.snapshot().outstanding,0);
});
test('parent cancellation reaches database waits even if local scope has a different signal',async()=>{
 const clock=new Clock(),parent=new AbortController(),local=new AbortController(),budget=createVectorProcessingBudget({timeoutMs:100,finalizationReserveMs:30,now:()=>clock.now(),signal:parent.signal});
 const late=deferred<VectorDriverConnection>(),d=connection();const scope=createVectorDatabase({getConnection:()=>late.promise},clock).scope({...limits,deadline:budget.finalization,signal:local.signal});
 const rejection=assert.rejects(scope.read('SELECT value'),interrupted('cancelled'));await flush();parent.abort();await rejection;late.resolve(d.raw);await flush();assert.deepEqual(d.calls,['destroy']);scope.dispose();
});
test('local cancellation cannot be overridden by an unexpired parent deadline',async()=>{
 const clock=new Clock(),local=new AbortController(),budget=createVectorProcessingBudget({timeoutMs:100,finalizationReserveMs:30,now:()=>clock.now()}),d=connection();local.abort();
 await assert.rejects(createVectorDatabase({getConnection:async()=>d.raw},clock).scope({...limits,deadline:budget.finalization,signal:local.signal}).read('SELECT value'),interrupted('cancelled'));assert.equal(d.calls.length,0);
});
test('pool saturation rejects new Vector acquisition without submitting another driver queue entry',async()=>{
 const clock=new Clock(),late=deferred<VectorDriverConnection>(),d=connection(),admission=createVectorConnectionAdmission(1);let calls=0;
 const db=createVectorDatabase({getConnection:()=>{calls++;return late.promise;}},clock,admission),first=db.scope(limits),second=db.scope(limits);
 const rejection=assert.rejects(first.read('SELECT value'),interrupted());await flush();await assert.rejects(second.read('SELECT value'),VectorAdmissionRejected);assert.equal(calls,1);
 clock.advance(21);await rejection;first.dispose();second.dispose();assert.equal(admission.snapshot().outstanding,1);
 await assert.rejects(db.scope(limits).read('SELECT value'),VectorAdmissionRejected);assert.equal(calls,1);
 late.resolve(d.raw);await flush();assert.equal(admission.snapshot().outstanding,0);assert.deepEqual(d.calls,['destroy']);
});
test('multiple Vector adapter instances share an exact per-pool acquisition bound after caller timeouts',async()=>{
 const clock=new Clock(),pending=Array.from({length:VECTOR_MAX_OUTSTANDING_ACQUISITIONS},()=>deferred<VectorDriverConnection>());let calls=0;
 const pool={getConnection:()=>pending[calls++].promise},db1=createVectorDatabase(pool,clock),db2=createVectorDatabase(pool,clock),admission=vectorAdmissionFor(pool),scopes=[];
 const rejected=[];for(let i=0;i<pending.length;i++){const scope=(i%2?db1:db2).scope(limits);scopes.push(scope);rejected.push(assert.rejects(scope.read('SELECT value'),interrupted()));}
 await flush();assert.equal(calls,pending.length);await assert.rejects(db2.scope(limits).read('SELECT value'),VectorAdmissionRejected);assert.equal(calls,pending.length);
 clock.advance(21);await Promise.all(rejected);scopes.forEach(s=>s.dispose());assert.equal(admission.snapshot().outstanding,pending.length);
 for(const promise of pending){const d=connection();promise.resolve(d.raw);await flush();assert.deepEqual(d.calls,['destroy']);}
 assert.equal(admission.snapshot().outstanding,0);
});
test('cancellation/disposal does not free unsettled admission; late rejection is safely observed',async()=>{
 const clock=new Clock(),late=deferred<VectorDriverConnection>(),abort=new AbortController(),admission=createVectorConnectionAdmission(1);
 const db=createVectorDatabase({getConnection:()=>late.promise},clock,admission),scope=db.scope({...limits,signal:abort.signal});
 const rejection=assert.rejects(scope.read('SELECT value'),interrupted('cancelled'));await flush();abort.abort();await rejection;scope.dispose();assert.equal(admission.snapshot().outstanding,1);
 late.reject(Error('private fake driver error'));await flush();assert.equal(admission.snapshot().outstanding,0);
});
test('successful, rejected and synchronously throwing acquisitions each release admission exactly once',async()=>{
 const admission=createVectorConnectionAdmission(1);assert.equal(await admission.acquire(async()=>42),42);assert.equal(admission.snapshot().outstanding,0);
 await assert.rejects(admission.acquire(async()=>{throw Error('fake');}));assert.equal(admission.snapshot().outstanding,0);
 await assert.rejects(admission.acquire(()=>{throw Error('synchronous fake');}));assert.equal(admission.snapshot().outstanding,0);
});
test('admission slot becomes reusable after late acquisition cleanup',async()=>{
 const clock=new Clock(),late=deferred<VectorDriverConnection>(),first=connection(),second=connection(),admission=createVectorConnectionAdmission(1);let calls=0;
 const db=createVectorDatabase({getConnection:()=>++calls===1?late.promise:Promise.resolve(second.raw)},clock,admission);
 const rejection=assert.rejects(db.scope(limits).read('SELECT value'),interrupted());await flush();clock.advance(21);await rejection;late.resolve(first.raw);await flush();
 assert.deepEqual(await db.scope(limits).read('SELECT value'),[[{value:1}],[]]);assert.deepEqual(first.calls,['destroy']);assert.deepEqual(second.calls,['read','release']);assert.equal(admission.snapshot().outstanding,0);
});
test('admission does not alter the shared pool and busy errors retain sanitized persistence mapping',async()=>{
 const late=deferred<VectorDriverConnection>(),pool:VectorDriverPool={getConnection:()=>late.promise},original=pool.getConnection,admission=createVectorConnectionAdmission(1),clock=new Clock();
 const db=createVectorDatabase(pool,clock,admission),scope=db.scope(limits),first=scope.read('SELECT value'),rejection=assert.rejects(first,interrupted());await flush();assert.equal(pool.getConnection,original);
 await assert.rejects(chatPersistence(()=>db.scope(limits).read('SELECT value')),(e:any)=>e.status===503&&e.code==='CHAT_PERSISTENCE_UNCERTAIN');
 clock.advance(21);await rejection;late.reject(Error('fake'));await flush();assert.equal(admission.snapshot().outstanding,0);
});
test('admission rejects unsafe capacity values without creating any queue',()=>{
 for(const limit of [0,-1,1.5,NaN,Infinity,1025])assert.throws(()=>createVectorConnectionAdmission(limit));
});

test('admission metrics start empty, are frozen, and preserve the original two-field snapshot contract',()=>{
 const clock=new Clock(),admission=createVectorConnectionAdmission(8,{now:()=>clock.now()}),metrics=admission.diagnostics();
 assert.deepEqual(admission.snapshot(),{outstanding:0,limit:8});assert.equal(Object.isFrozen(metrics),true);assert.equal(metrics.saturated,false);
 for(const [key,value] of Object.entries(metrics)){assert.ok(typeof value==='number'||typeof value==='boolean');if(key!=='limit')assert.ok(value===0||value===false);}
 assert.ok(!('reset' in admission));
});
test('eight stalled acquisitions remain counted as timed-out unsettled; rejection creates no ninth queue entry',async()=>{
 const clock=new Clock(),admission=createVectorConnectionAdmission(8,{now:()=>clock.now()}),pending=Array.from({length:8},()=>deferred<VectorDriverConnection>());let calls=0;
 const db=createVectorDatabase({getConnection:()=>pending[calls++].promise},clock,admission),scopes=Array.from({length:8},()=>db.scope(limits));
 const waiting=scopes.map(scope=>assert.rejects(scope.read('SELECT value'),interrupted()));await flush();let metrics=admission.diagnostics();
 assert.equal(metrics.outstanding,8);assert.equal(metrics.activeAcquisitions,8);assert.equal(metrics.timedOutUnsettled,0);assert.equal(metrics.saturated,true);assert.equal(metrics.saturationTotal,1);
 await assert.rejects(db.scope(limits).read('SELECT value'),VectorAdmissionRejected);assert.equal(calls,8);assert.equal(admission.diagnostics().rejectedTotal,1);
 clock.advance(21);await Promise.all(waiting);scopes.forEach(scope=>scope.dispose());metrics=admission.diagnostics();
 assert.equal(metrics.outstanding,8);assert.equal(metrics.activeAcquisitions,0);assert.equal(metrics.timedOutUnsettled,8);assert.equal(metrics.overdueUnsettled,8);assert.equal(metrics.timedOutTotal,8);assert.equal(metrics.deadlineExceededTotal,8);assert.equal(metrics.oldestOutstandingMs,21);assert.equal(metrics.oldestAbandonedMs,21);
 await assert.rejects(db.scope(limits).read('SELECT value'),VectorAdmissionRejected);assert.equal(admission.diagnostics().rejectedTotal,2);assert.equal(calls,8);
 for(let i=0;i<8;i++){const d=connection();pending[i].resolve(d.raw);await flush();assert.deepEqual(d.calls,['destroy']);metrics=admission.diagnostics();assert.equal(metrics.outstanding,7-i);assert.equal(metrics.timedOutUnsettled,7-i);assert.equal(metrics.settledTotal,i+1);assert.equal(metrics.lateCleanupAttemptsTotal,i+1);assert.equal(metrics.lateCleanupSucceededTotal,i+1);}
 metrics=admission.diagnostics();assert.equal(metrics.saturated,false);assert.equal(metrics.activeAcquisitions,0);assert.equal(metrics.oldestOutstandingMs,0);assert.equal(metrics.oldestAbandonedMs,0);assert.equal(clock.timers.size,0);
});
test('cancelled waiters and timed-out waiters are distinct but both retain capacity until actual settlement',async()=>{
 const clock=new Clock(),admission=createVectorConnectionAdmission(2,{now:()=>clock.now()}),a=deferred<VectorDriverConnection>(),b=deferred<VectorDriverConnection>(),abort=new AbortController();let calls=0;
 const db=createVectorDatabase({getConnection:()=>++calls===1?a.promise:b.promise},clock,admission),cancelled=db.scope({...limits,signal:abort.signal}),timed=db.scope(limits);
 const first=assert.rejects(cancelled.read('SELECT value'),interrupted('cancelled')),second=assert.rejects(timed.read('SELECT value'),interrupted());await flush();clock.advance(5);abort.abort();await first;let metrics=admission.diagnostics();
 assert.equal(metrics.activeAcquisitions,1);assert.equal(metrics.cancelledUnsettled,1);assert.equal(metrics.timedOutUnsettled,0);assert.equal(metrics.outstanding,2);
 clock.advance(16);await second;metrics=admission.diagnostics();assert.equal(metrics.activeAcquisitions,0);assert.equal(metrics.cancelledUnsettled,1);assert.equal(metrics.timedOutUnsettled,1);assert.equal(metrics.overdueUnsettled,2);assert.equal(metrics.cancelledTotal,1);assert.equal(metrics.timedOutTotal,1);
 a.reject(new Error('private driver token/SQL account detail'));b.reject(new Error('private detail'));await flush();metrics=admission.diagnostics();assert.equal(metrics.outstanding,0);assert.equal(metrics.settledTotal,2);assert.equal(metrics.acquisitionFailuresTotal,2);assert.equal(metrics.lateCleanupAttemptsTotal,0);
});
test('deadline observation catches overdue acquisitions even before delayed timeout callbacks run, with no timers of its own',async()=>{
 const clock=new Clock(),admission=createVectorConnectionAdmission(1,{now:()=>clock.now()}),late=deferred<number>();const work=admission.acquire(()=>late.promise,20);
 clock.time=30;let metrics=admission.diagnostics();assert.equal(metrics.activeAcquisitions,0);assert.equal(metrics.timedOutUnsettled,1);assert.equal(metrics.overdueUnsettled,1);assert.equal(metrics.timedOutTotal,0);assert.equal(metrics.deadlineExceededTotal,1);
 for(let i=0;i<10;i++)assert.equal(admission.diagnostics().deadlineExceededTotal,1);assert.equal(clock.timers.size,0);assert.equal(admission.snapshot().outstanding,1);
 late.resolve(7);assert.equal(await work,7);metrics=admission.diagnostics();assert.equal(metrics.outstanding,0);assert.equal(metrics.deadlineExceededTotal,1);assert.equal(metrics.settledTotal,1);
});
test('late cleanup failure is counted without raw errors, retry, release, or dependent SQL',async()=>{
 const clock=new Clock(),admission=createVectorConnectionAdmission(1,{now:()=>clock.now()}),late=deferred<VectorDriverConnection>(),d=connection();d.raw.destroy=()=>{d.calls.push('destroy');throw new Error('private certificate SQL/password detail');};
 const scope=createVectorDatabase({getConnection:()=>late.promise},clock,admission).scope(limits),rejection=assert.rejects(scope.read('SELECT private_column WHERE value=?',['private SQL value']),interrupted());await flush();clock.advance(21);await rejection;late.resolve(d.raw);await flush();
 const metrics=admission.diagnostics();assert.deepEqual(d.calls,['destroy']);assert.equal(metrics.outstanding,0);assert.equal(metrics.lateCleanupAttemptsTotal,1);assert.equal(metrics.lateCleanupFailedTotal,1);assert.equal(metrics.lateCleanupSucceededTotal,0);assert.ok(!JSON.stringify(metrics).includes('private'));assert.equal(metrics.rejectedTotal,0);
});
test('successful acquisition, sync throw and async rejection settle once and retain original request errors',async()=>{
 const admission=createVectorConnectionAdmission(1),failure=new Error('private failure');assert.equal(await admission.acquire(async()=>42),42);
 await assert.rejects(admission.acquire(()=>{throw failure;}),error=>error===failure);await assert.rejects(admission.acquire(async()=>{throw failure;}),error=>error===failure);
 const metrics=admission.diagnostics();assert.equal(metrics.admittedTotal,3);assert.equal(metrics.settledTotal,3);assert.equal(metrics.acquisitionFailuresTotal,2);assert.equal(metrics.saturationTotal,3);assert.equal(metrics.outstanding,0);assert.equal(metrics.timedOutTotal,0);
});
test('default same-pool Vector adapters expose the same diagnostics without instrumenting the shared pool',async()=>{
 const clock=new Clock(),late=deferred<VectorDriverConnection>(),pool={getConnection:()=>late.promise},original=pool.getConnection,admission=vectorAdmissionFor(pool);
 assert.equal(vectorAdmissionFor(pool),admission);const scope=createVectorDatabase(pool,clock).scope(limits),rejection=assert.rejects(scope.read('SELECT value'),interrupted());await flush();
 assert.equal(admission.diagnostics().activeAcquisitions,1);assert.equal(pool.getConnection,original);clock.advance(21);await rejection;assert.equal(admission.diagnostics().timedOutUnsettled,1);
 const d=connection();late.resolve(d.raw);await flush();assert.equal(vectorAdmissionFor(pool).diagnostics().lateCleanupSucceededTotal,1);assert.deepEqual(d.calls,['destroy']);assert.equal(pool.getConnection,original);
});
test('metrics track queued acquisitions rather than established connections or in-flight statements',async()=>{
 const clock=new Clock(),admission=createVectorConnectionAdmission(1,{now:()=>clock.now()}),d=connection(),read=deferred<unknown>(),entered=deferred<void>();
 d.raw.query=async()=>{d.calls.push('read');entered.resolve();return read.promise;};const scope=createVectorDatabase({getConnection:async()=>d.raw},clock,admission).scope(limits),work=scope.read('SELECT value');await entered.promise;
 assert.equal(admission.diagnostics().outstanding,0);assert.equal(admission.diagnostics().settledTotal,1);read.resolve([[{value:1}],[]]);await work;assert.deepEqual(d.calls,['read','release']);assert.equal(admission.diagnostics().lateCleanupAttemptsTotal,0);
});
test('throwing or rejecting monitoring sinks cannot affect request results, counters or SQL ordering',async()=>{
 const clock=new Clock(),admission=createVectorConnectionAdmission(1,{now:()=>clock.now()}),d=connection(),db=createVectorDatabase({getConnection:async()=>d.raw},clock,admission);
 admission.report(()=>{throw new Error('private collector credentials');});admission.report(async()=>{throw new Error('private sink failure');});await flush();
 assert.deepEqual(await db.scope(limits).read('SELECT value'),[[{value:1}],[]]);assert.deepEqual(d.calls,['read','release']);assert.equal(admission.diagnostics().monitoringFailuresTotal,2);assert.equal(admission.diagnostics().outstanding,0);assert.ok(!JSON.stringify(admission.diagnostics()).includes('private'));
});
test('a stalled monitoring sink is bounded to one pending sample and does not stall acquisitions',async()=>{
 const admission=createVectorConnectionAdmission(1),sink=deferred<void>();let calls=0;admission.report(()=>{calls++;return sink.promise;});
 for(let i=0;i<20;i++)admission.report(()=>{calls++;});assert.equal(calls,1);assert.equal(admission.diagnostics().monitoringSkippedTotal,20);assert.equal(await admission.acquire(async()=>42),42);
 sink.resolve();await flush();admission.report(()=>{calls++;});await flush();assert.equal(calls,2);assert.equal(admission.diagnostics().outstanding,0);
});
test('instrumentation clock failure/regression never rejects acquisition or produces invalid/negative ages',async()=>{
 let current=100,broken=false;const admission=createVectorConnectionAdmission(1,{now:()=>{if(broken)throw new Error('private clock detail');return current;}}),late=deferred<number>(),work=admission.acquire(()=>late.promise,10);
 current=90;assert.equal(admission.diagnostics().oldestOutstandingMs,0);broken=true;assert.equal(admission.diagnostics().outstanding,1);late.resolve(42);assert.equal(await work,42);assert.ok(admission.diagnostics().monitoringFailuresTotal>=2);
 broken=false;current=NaN;assert.equal(await admission.acquire(async()=>7),7);const metrics=admission.diagnostics();assert.ok(Object.values(metrics).every(value=>typeof value==='boolean'||(Number.isFinite(value)&&value>=0)));
});
test('repeated samples do not free stuck attempts, reset counters, or start any driver work',async()=>{
 const admission=createVectorConnectionAdmission(1),late=deferred<number>();let starts=0;const work=admission.acquire(()=>{starts++;return late.promise;});
 for(let i=0;i<100;i++){admission.diagnostics();admission.snapshot();}assert.equal(starts,1);assert.equal(admission.snapshot().outstanding,1);assert.equal(admission.diagnostics().admittedTotal,1);assert.equal(admission.diagnostics().settledTotal,0);
 await assert.rejects(admission.acquire(async()=>{starts++;return 9;}),VectorAdmissionRejected);assert.equal(starts,1);late.resolve(42);assert.equal(await work,42);assert.equal(admission.diagnostics().outstanding,0);
});

test('throwing injected tracking callbacks cannot suppress late destruction or replace a timeout error',async()=>{
 const clock=new Clock(),base=createVectorConnectionAdmission(1),admission:VectorConnectionAdmission={...base,
  acquire:(start,remaining)=>base.acquire(()=>start({interrupted(){throw new Error('private tracking failure');},lateCleanup(){throw new Error('private tracking failure');}}),remaining)};
 const late=deferred<VectorDriverConnection>(),d=connection(),scope=createVectorDatabase({getConnection:()=>late.promise},clock,admission).scope(limits);
 const rejection=assert.rejects(scope.read('SELECT value'),interrupted());await flush();clock.advance(21);await rejection;assert.equal(base.snapshot().outstanding,1);late.resolve(d.raw);await flush();assert.deepEqual(d.calls,['destroy']);assert.equal(base.snapshot().outstanding,0);
});

test('failure reading optional acquisition diagnostic metadata cannot stop an otherwise valid operation',async()=>{
 const clock=new Clock(),admission=createVectorConnectionAdmission(1),d=connection();let remainingReads=0;
 const deadline={remainingMs(){if(++remainingReads===2)throw new Error('private optional observation failure');return 100;},checkActive(){},cap(){return this;}};
 const scope=createVectorDatabase({getConnection:async()=>d.raw},clock,admission).scope({...limits,deadline});
 assert.deepEqual(await scope.read('SELECT value'),[[{value:1}],[]]);assert.deepEqual(d.calls,['read','release']);assert.equal(admission.diagnostics().outstanding,0);assert.equal(admission.diagnostics().settledTotal,1);
});
test('invalid local deadline/reserve values reject without starting timers or services',()=>{
 for(const [timeoutMs,finalizationReserveMs] of [[0,1],[100,100],[100,101],[Infinity,5],[100,0],[NaN,5]])assert.throws(()=>createVectorProcessingBudget({timeoutMs,finalizationReserveMs}));
});
