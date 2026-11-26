/** Candidate timing policy only; normal runtime is intentionally unchanged. */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {createServer} from 'node:http';
import type {AddressInfo} from 'node:net';
import express from 'express';
import cors from 'cors';
import {proposedAllowance,BudgetInputError,timing,PROPOSED_HEADER,SERVER_MS,RESERVE_MS} from './vectorCoordinationFixture';
import {createVectorProcessingBudget,createVectorStageDeadline} from '../src/services/vectorDeadline';
import {currentVectorDeadline,withVectorExecution,withVectorFinalization} from '../src/services/vectorExecution';
const code=(status:number)=>(error:unknown)=>error instanceof BudgetInputError&&error.status===status;
for(const value of ['',null,[],['45000','45000'],'0','00045','-1','1.5','NaN','Infinity','60001','99999','45000, 45000',' 45000','45000 ','45000\n','45000\t','5e4',45000,true,{}])test(`reject malformed experimental budget: ${JSON.stringify(value)}`,()=>assert.throws(()=>proposedAllowance(value),code(400)));
test('untrusted allowances can shorten but never extend server policy; absent header preserves the server cap',()=>{
 assert.equal(proposedAllowance(undefined),45000);assert.equal(proposedAllowance('60000'),45000);assert.equal(proposedAllowance('45000'),40000);assert.equal(proposedAllowance('15001'),10001);assert.throws(()=>proposedAllowance('15000'),code(408));assert.throws(()=>proposedAllowance('5000'),code(408));
});
for(const count of [3,7,10] as const)test(`${count}-game timeline keeps one ceiling and a finalization reserve`,t=>{
 const result=timing({count});assert.equal(result.outcome,'completed');assert.equal(result.retained,true);assert.equal(result.calls.generation,1);assert.ok(result.serverMs<45000);assert.equal(result.delivered,true);t.diagnostic(JSON.stringify({count,serverMs:result.serverMs,clientMs:result.now,allowance:result.allowance}));
});
test('slow authentication stops at its actual five-second cap before reservation or generation',()=>{
 const result=timing({auth:7000});assert.equal(result.outcome,'auth-timeout');assert.equal(result.serverMs,5000);assert.equal(result.calls.generation,0);assert.equal(result.calls.finalization,0);
});
test('eligible attempt timeout may fall back, but prefixes can leave no minimum allowance for another model',()=>{
 const fast=timing({attempts:[{ms:100,outcome:'eligible'},{ms:11000,outcome:'ok'}]});assert.equal(fast.calls.generation,2);assert.equal(fast.outcome,'completed');
 const slow=timing({reservation:8000,freeze:9000,attempts:[{ms:12000,outcome:'eligible'},{ms:12000,outcome:'ok'}]});assert.equal(slow.calls.generation,1);assert.equal(slow.retained,false);assert.equal(slow.outcome,'failed-turn');
});
test('stalled shared difficulty wait is caller-bounded and does not get a fresh generation allowance',()=>{
 const saved=timing({difficulty:Infinity});assert.equal(saved.trace.find(s=>s.stage==='difficulty')?.ms,4000);assert.equal(saved.outcome,'completed');
 const stateless=timing({saved:false,difficulty:Infinity});assert.equal(stateless.trace.find(s=>s.stage==='difficulty')?.ms,20000);assert.equal(stateless.calls.generation,1);assert.equal(stateless.retained,true);
});
test('processing cutoff retains a validated reply while optional enrichment is shortened and seven-second persistence completes',()=>{
 const result=timing({auth:4000,reservation:6000,freeze:9000,attempts:[{ms:11000,outcome:'ok'}],enrichment:9000,finalization:7000});
 assert.equal(result.retained,true);assert.equal(result.outcome,'completed');assert.ok(result.trace.find(s=>s.stage.startsWith('enrichment'))!.ms<5000);assert.ok(result.serverMs<45000);
});
test('eleven-second finalization or overlong reconciliation stays uncertain, never restarts generation',()=>{
 for(const input of [{finalization:11000},{finalization:7000,lostAck:true,reconciliation:4000}]){const result=timing(input);assert.equal(result.outcome,'persistence-uncertain');assert.equal(result.retained,true);assert.equal(result.calls.generation,1);assert.equal(result.calls.finalization,1);}
 const recovered=timing({lostAck:true,reconciliation:2000});assert.equal(recovered.outcome,'completed');assert.equal(recovered.calls.reconciliation,1);
});
test('disconnect after validation stops optional work while required persistence may complete without a client response',()=>{
 const result=timing({disconnect:true});assert.equal(result.retained,true);assert.equal(result.outcome,'completed');assert.equal(result.delivered,false);assert.ok(!result.trace.some(s=>s.stage.startsWith('enrichment')));assert.equal(result.calls.generation,1);
});
test('401 refresh consumes the original client allowance; coordination can shorten generation rather than promise success',()=>{
 const input={token:10000,refreshMs:25000,attempts:[{ms:11900,outcome:'ok' as const}],finalization:9000,response:9000};
 const uncoordinated=timing({...input,coordinated:false});assert.equal(uncoordinated.delivered,false);
 const coordinated=timing(input);assert.ok(coordinated.allowance<45000);assert.ok(coordinated.serverMs<=coordinated.allowance);assert.equal(coordinated.retained,false);assert.equal(coordinated.calls.generation,0);
});
test('dispatch hints cannot prove arrival/return time under unbounded network latency',()=>{
 const result=timing({token:15000,outbound:30000,response:15000});assert.equal(result.delivered,false);assert.ok(result.allowance<=45000);
});
test('inherited deadlines cannot expand in nested scopes; finalization uses only the original root',()=>{
 let now=0;const budget=createVectorProcessingBudget({timeoutMs:45000,finalizationReserveMs:10000,now:()=>now});
 withVectorExecution({processingDeadline:budget.processing,finalizationDeadline:budget.finalization},()=>{
  now=34000;withVectorExecution({processingDeadline:createVectorStageDeadline(999999,()=>now)},()=>assert.equal(currentVectorDeadline()?.remainingMs(),1000));now=35000;assert.throws(()=>currentVectorDeadline()?.checkActive());withVectorFinalization(()=>{assert.equal(currentVectorDeadline()?.remainingMs(),10000);now=45000;assert.throws(()=>currentVectorDeadline()?.checkActive());});
 });
});
test('current cors default reflects proposed headers in an isolated preflight fixture, not evidence about a proxy/browser deployment',async()=>{
 const app=express();app.use(cors());const server=createServer(app);await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));
 try{const response=await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/api/chat/conversations/x/messages`,{method:'OPTIONS',headers:{Origin:'http://localhost:8082','Access-Control-Request-Method':'POST','Access-Control-Request-Headers':'authorization,content-type,'+PROPOSED_HEADER.toLowerCase()}});assert.equal(response.status,204);assert.match(response.headers.get('access-control-allow-headers')??'',/x-vector-remaining-ms/);}finally{await new Promise<void>((r,j)=>server.close(error=>error?j(error):r()));}
});
test('no executable watchdog, production flag or coordination header is introduced into runtime sources',()=>{
 const root=resolve(__dirname,'../src');const walk=(path:string):string[]=>readdirSync(path,{withFileTypes:true}).flatMap(e=>e.isDirectory()?walk(join(path,e.name)):e.name.endsWith('.ts')?[join(path,e.name)]:[]);
 for(const file of walk(root))assert.doesNotMatch(readFileSync(file,'utf8'),/vectorCoordinationFixture|X-Vector-Remaining-Ms|VECTOR_WATCHDOG_ENABLED|createVectorWatchdog/);
 assert.equal(SERVER_MS-RESERVE_MS,35000);
});

import {retainVectorResponse} from '../src/services/vectorExecution';
import {createVectorAuthGate} from '../src/middleware/vectorAuth';
import {createSavedChatOwnedTransactions} from '../src/database/savedChatStorage';
import {createVectorDatabase} from '../src/database/vectorDatabase';
import {createVectorConnectionAdmission} from '../src/database/vectorAdmission';
import {chatService} from '../src/services/chatService';
import type {Pool} from 'mysql2/promise';
import type {DecodedIdToken} from 'firebase-admin/auth';
import {EventEmitter} from 'node:events';
import {Clock,setup,reserved,deferred,flush,alice,reply} from './savedChatTransactionFixture';


const CEILING=45000,RESERVE=10000,CLIENT=60000;
test('actual Vector auth gate expires a stalled verifier under injected candidate timing without dispatch',async()=>{
 const clock=new Clock(),budget=createVectorProcessingBudget({timeoutMs:CEILING,finalizationReserveMs:RESERVE,now:()=>clock.now()}),gate=deferred<DecodedIdToken>();let next=0,status=0;
 const req=Object.assign(new EventEmitter(),{headers:{authorization:'Bearer synthetic'},aborted:false}),res=Object.assign(new EventEmitter(),{destroyed:false,writableEnded:false,headersSent:false,status(value:number){status=value;return this;},json(){return this;}});
 const work=withVectorExecution({processingDeadline:budget.processing},()=>createVectorAuthGate(()=>gate.promise,{timer:clock,now:()=>clock.now()})(req as any,res as any,()=>{next++;}));await flush();clock.advance(5000);await work;assert.equal(status,503);gate.resolve({uid:'fixture'} as DecodedIdToken);await flush();assert.equal(next,0);assert.equal(clock.timers.size,0);
});
async function actualFinalization(reserve:number,lostAck:boolean,reconcileDelay:number){
 const s=setup(),saved=await reserved(s),budget=createVectorProcessingBudget({timeoutMs:CEILING,finalizationReserveMs:reserve,now:()=>s.clock.now()});
 const storage=createSavedChatOwnedTransactions(createVectorDatabase({getConnection:s.connection},s.clock),{timeoutMs:10000,acquireTimeoutMs:2000,statementTimeoutMs:5000});const service=chatService(s.f.pool as unknown as Pool,s.f.users,undefined,undefined,storage,storage);
 s.clock.advance(CEILING-reserve);let read=0;s.hooks.read=async()=>{read++;s.clock.time+=read<=4?1500:reconcileDelay;};s.hooks.write=async()=>{s.clock.time+=500;};if(lostAck)s.f.loseNextCommit();
 const work=withVectorExecution({processingDeadline:budget.processing,finalizationDeadline:budget.finalization},()=>service.complete(alice,saved.id,saved.input.requestId,saved.r.attemptId,reply));return {s,saved,work};
}
test('real adapter/fake engine confirms 7s finalization fits 10s but not 5s; no TiDB guarantee asserted',async()=>{
 const adequate=await actualFinalization(10000,false,0);assert.equal((await adequate.work).status,'completed');assert.equal(adequate.s.clock.now(),42000);
 const short=await actualFinalization(5000,false,0);await assert.rejects(short.work,(e:any)=>e.code==='CHAT_PERSISTENCE_UNCERTAIN');await flush();assert.equal(short.s.f.messages.length,2);assert.equal(short.s.f.messages[1].status,'pending');
});
test('actual uncertain COMMIT reconciles only while original root permits; no finalization write replay',async()=>{
 const recovered=await actualFinalization(10000,true,500);assert.equal((await recovered.work).status,'completed');assert.equal(recovered.s.sql.filter(s=>s.includes('SET m.status = ?, m.content')).length,1);
 const expired=await actualFinalization(10000,true,1100);await assert.rejects(expired.work,(e:any)=>e.code==='CHAT_PERSISTENCE_UNCERTAIN');await flush();assert.equal(expired.s.f.messages[1].status,'completed','fake engine committed; API correctly stayed uncertain');assert.equal(expired.s.sql.filter(s=>s.includes('SET m.status = ?, m.content')).length,1);
});
test('actual retained reply survives metadata cancellation and finalizes within candidate root with one generation',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});let generations=0;const optional=new AbortController(),metadata=deferred<void>(),entered=deferred<void>();
 const s=setup(undefined,async()=>{generations++;retainVectorResponse(reply);entered.resolve();await metadata.promise;return reply;},true),saved=await reserved(s);
 // Complete the seed turn, then evaluate a fresh send under the injected candidate budget.
 await s.service.complete(alice,saved.id,saved.input.requestId,saved.r.attemptId,reply);
 const budget=createVectorProcessingBudget({timeoutMs:CEILING,finalizationReserveMs:RESERVE,now:()=>s.clock.now()});
 const work=withVectorExecution({processingDeadline:budget.processing,finalizationDeadline:budget.finalization,optionalSignal:optional.signal},()=>s.service.send(alice,saved.id,{requestId:'77777777-7777-4777-8777-777777777777',expectedLastTurnNo:1,message:'Timing fixture',filter:null}));await entered.promise;optional.abort();s.clock.advance(35000);metadata.resolve();assert.equal((await work).status,'completed');assert.equal(generations,1);assert.equal(s.f.messages.length,4);
});
test('never-settling acquisition retains admission even after every client/server allowance expires',async()=>{
 const admission=createVectorConnectionAdmission(2),a=deferred<number>(),b=deferred<number>();const first=admission.acquire(()=>a.promise),second=admission.acquire(()=>b.promise);const clock=new Clock();clock.advance(CLIENT*10);
 assert.equal(admission.snapshot().outstanding,2);await assert.rejects(admission.acquire(async()=>3),(e:any)=>e.code==='VECTOR_DATABASE_BUSY');a.resolve(1);b.resolve(2);await Promise.all([first,second]);assert.equal(admission.snapshot().outstanding,0);
});
