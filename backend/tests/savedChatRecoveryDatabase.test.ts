import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import type {Pool} from 'mysql2/promise';
import {chatService} from '../src/services/chatService';
import {createSavedChatOwnedTransactions, withSavedChatOperation} from '../src/database/savedChatStorage';
import {createVectorDatabase, type VectorDriverConnection} from '../src/database/vectorDatabase';
import {setup, create, reserved, deferred, flush, alice, bob, reply, request, code} from './savedChatTransactionFixture';
const uncertain=code('CHAT_PERSISTENCE_UNCERTAIN');
function fresh(s:ReturnType<typeof setup>){const storage=createSavedChatOwnedTransactions(createVectorDatabase({getConnection:s.connection},s.clock),{timeoutMs:100,acquireTimeoutMs:80,statementTimeoutMs:80});return chatService(s.f.pool as unknown as Pool,s.f.users,undefined,undefined,storage,storage);}
const businessSql=(calls:string[])=>calls.filter(sql=>!/^(begin|commit|rollback|release)$/.test(sql)&&!sql.includes('FROM users WHERE firebase_id'));

test('finalization preserves legacy SQL/order, ownership and response shape through explicit transactions',async()=>{
 const s=setup(undefined,undefined,true),{id,input,r}=await reserved(s);s.events.length=0;s.sql.length=0;
 const turn=await s.service.complete(alice,id,input.requestId,r.attemptId,reply);
 assert.deepEqual(s.events,['read','release','begin','read','read','write','write','read','commit','release']);
 const t=setup(),other=await reserved(t),before=t.f.calls.length;
 const legacy=await t.f.service.complete(alice,other.id,other.input.requestId,other.r.attemptId,reply);
 assert.deepEqual(businessSql(s.sql),businessSql(t.f.calls.slice(before)));
 assert.deepEqual(turn.messages.map(m=>[m.role,m.status,m.content]),legacy.messages.map(m=>[m.role,m.status,m.content]));assert.equal(s.f.activeTransactions,0);
});
test('lost finalization COMMIT acknowledgement reconciles on fresh connections within the same scope',async()=>{
 const s=setup(undefined,undefined,true),{id,input,r}=await reserved(s),scopes=s.scopes,handles=s.handles.length;s.events.length=0;s.sql.length=0;s.f.loseNextCommit();
 const turn=await s.service.complete(alice,id,input.requestId,r.attemptId,reply);assert.equal(turn.status,'completed');assert.equal(s.scopes,scopes+1);
 assert.equal(s.handles.filter(h=>h.destroyed).length,1);assert.equal(s.handles.filter(h=>h.destroyed)[0].released,0);
 assert.ok(s.handles.length>=handles+4);assert.equal(s.events.filter(e=>e==='write').length,2);assert.equal(s.events.filter(e=>e==='commit').length,2);assert.equal(s.f.activeTransactions,0);
});
test('finalization-only retry retains detached validated reply and never invokes provider again',async()=>{
 const result={reply:'Immutable generated answer',recommendations:[]};let generations=0;
 const s=setup(undefined,async()=>{generations++;s.f.failCommits(1);s.f.onNextCommitFailure(()=>{result.reply='MUTATED';});return result;},true),id=await create(s),input=request(),scopes=s.scopes;
 const turn=await s.service.send(alice,id,input);assert.equal(turn.messages[1].content,'Immutable generated answer');assert.equal(generations,1);assert.equal(s.scopes,scopes+2);
 assert.equal(s.f.messages.length,2);assert.equal((await s.service.send(alice,id,input)).messages[1].content,'Immutable generated answer');assert.equal(generations,1);
});
test('finalization retries remain bounded at three attempts under repeated commit/reconciliation failures',async()=>{
 let generations=0;const s=setup(undefined,async()=>{generations++;s.f.failCommits(9);return reply;},true),id=await create(s),scopes=s.scopes;
 await assert.rejects(s.service.send(alice,id,request()),uncertain);assert.equal(generations,1);assert.equal(s.scopes,scopes+2);
 assert.equal(s.sql.filter(q=>q.includes('SET m.status = ?, m.content')).length,3);assert.equal(s.f.messages.length,2);assert.equal(s.f.messages[1].status,'pending');assert.equal(s.f.activeTransactions,0);
});
test('cancellation during in-flight finalization COMMIT returns uncertainty without late queries or release',async()=>{
 const abort=new AbortController(),s=setup(abort.signal,undefined,true),{id,input,r}=await reserved(s),gate=deferred<void>(),entered=deferred<void>();s.sql.length=0;
 s.hooks.commit=async()=>{entered.resolve();await gate.promise;};const rejection=assert.rejects(s.service.complete(alice,id,input.requestId,r.attemptId,reply),uncertain);
 await entered.promise;abort.abort();await rejection;const count=s.sql.length;assert.equal(s.handles.at(-1)!.destroyed,1);assert.equal(s.handles.at(-1)!.released,0);
 gate.resolve();await flush();assert.equal(s.sql.length,count);s.hooks.commit=undefined;
 assert.equal((await fresh(s).retrieveTurn(alice,id,input.requestId)).status,'completed');assert.equal(s.f.messages.length,2);
});
test('cancelled reconciliation cannot start dependent reads or repeat finalization writes',async()=>{
 const abort=new AbortController(),s=setup(abort.signal,undefined,true),{id,input,r}=await reserved(s),gate=deferred<void>(),entered=deferred<void>();s.sql.length=0;s.f.loseNextCommit();
 s.hooks.read=async sql=>{if(sql.includes('FROM users WHERE firebase_id')&&s.handles.some(h=>h.destroyed)){entered.resolve();await gate.promise;}};
 const rejection=assert.rejects(s.service.complete(alice,id,input.requestId,r.attemptId,reply),uncertain);await entered.promise;abort.abort();await rejection;
 const count=s.sql.length;gate.resolve();await flush();assert.equal(s.sql.length,count);assert.equal(s.sql.filter(q=>q.includes('SET m.status = ?, m.content')).length,1);assert.equal(s.f.messages[1].status,'completed');
});
test('expired finalization budget never resets for reconciliation or retry',async()=>{
 const s=setup(undefined,undefined,true),{id,input,r}=await reserved(s),scopes=s.scopes;s.sql.length=0;
 s.f.failCommits(1);s.f.onNextCommitFailure(()=>{s.clock.time+=101;});
 await assert.rejects(s.service.complete(alice,id,input.requestId,r.attemptId,reply),uncertain);assert.equal(s.scopes,scopes+1);
 assert.equal(s.sql.filter(q=>q.includes('SET m.status = ?, m.content')).length,1);assert.equal(s.sql.filter(q=>q.includes('FROM users WHERE firebase_id')).length,1);await flush();assert.equal(s.f.messages[1].status,'pending');
});
test('reconciliation acquisition is capped by remaining original budget and destroys a late connection',async()=>{
 const s=setup(undefined,undefined,true),{id,input,r}=await reserved(s),late=deferred<VectorDriverConnection>(),entered=deferred<void>(),scopes=s.scopes;
 s.hooks.commit=async()=>{s.hooks.commit=undefined;s.clock.time+=60;s.pending.push(late.promise);entered.resolve();throw Error('lost acknowledgement');};
 const rejection=assert.rejects(s.service.complete(alice,id,input.requestId,r.attemptId,reply),uncertain);await entered.promise;await flush();s.clock.advance(41);await rejection;
 const count=s.sql.length;late.resolve(await s.connection());await flush();assert.equal(s.sql.length,count);assert.equal(s.handles.at(-1)!.destroyed,1);assert.equal(s.handles.at(-1)!.released,0);assert.equal(s.scopes,scopes+1);
});
test('reservation uncertainty now shares reconciliation deadline and preserves request/hash without reinsert',async()=>{
 const s=setup(undefined,undefined,true),id=await create(s),input=request(),scopes=s.scopes;s.f.loseNextCommit();
 const reservation=await s.service.reserve(alice,id,input);assert.ok(reservation.attemptId);assert.equal(s.scopes,scopes+1);assert.equal(s.f.messages.length,2);assert.equal(s.sql.filter(q=>q.startsWith('INSERT INTO chat_messages')).length,2);
 await assert.rejects(s.service.reserve(alice,id,{...input,filter:'Changed'}),code('IDEMPOTENCY_CONFLICT'));
});
test('cancelled reservation COMMIT does not reset scope to reconcile or create a duplicate turn',async()=>{
 const abort=new AbortController(),s=setup(abort.signal,undefined,true),id=await create(s),input=request(),gate=deferred<void>(),entered=deferred<void>();
 s.hooks.commit=async()=>{entered.resolve();await gate.promise;};const rejection=assert.rejects(s.service.reserve(alice,id,input),uncertain);await entered.promise;abort.abort();await rejection;
 const count=s.sql.length;gate.resolve();await flush();s.hooks.commit=undefined;assert.equal(s.sql.length,count);assert.equal((await fresh(s).retrieveTurn(alice,id,input.requestId)).status,'pending');assert.equal(s.f.messages.length,2);
});
test('duplicate overlapping sends invoke provider once, retain original hashes, and use no DB scope during generation',async()=>{
 const gate=deferred<unknown>(),entered=deferred<void>();let generations=0;
 const s=setup(undefined,async()=>{generations++;assert.equal(s.f.activeTransactions,0);entered.resolve();return gate.promise;},true),id=await create(s),input=request();
 const first=s.service.send(alice,id,input);await entered.promise;const hashes=s.f.messages.map(m=>m.requestHash);assert.equal((await s.service.send(alice,id,input)).status,'pending');assert.equal(generations,1);
 s.clock.advance(1000);gate.resolve(reply);assert.equal((await first).status,'completed');assert.deepEqual(s.f.messages.map(m=>m.requestHash),hashes);assert.equal(s.f.messages.length,2);
});
test('stale attempts and expired leases cannot overwrite replies; completed replay remains read-only',async()=>{
 const s=setup(undefined,undefined,true),{id,input,r}=await reserved(s);s.f.advance(91000);await assert.rejects(s.service.complete(alice,id,input.requestId,r.attemptId,reply),code('STALE_ATTEMPT'));
 const next=await s.service.reserve(alice,id,input);await assert.rejects(s.service.fail(alice,id,input.requestId,r.attemptId),code('STALE_ATTEMPT'));
 await s.service.complete(alice,id,input.requestId,next.attemptId,reply);const writes=s.events.filter(e=>e==='write').length;
 const replay=await s.service.complete(alice,id,input.requestId,r.attemptId,{reply:'Stale response',recommendations:[]});assert.equal(replay.messages[1].content,reply.reply);assert.equal(s.events.filter(e=>e==='write').length,writes);
});
test('bounded lease exhaustion cleanup frees conversation and keeps original request ID/hash',async()=>{
 const s=setup(undefined,undefined,true),id=await create(s),input=request();for(let i=0;i<3;i++){await s.service.reserve(alice,id,input);s.f.advance(91000);}
 const hash=s.f.messages[0].requestHash,scopes=s.scopes;await assert.rejects(s.service.retryRequest(alice,id,input.requestId),code('RETRY_LIMIT_REACHED'));assert.equal(s.scopes,scopes+1);
 assert.equal(s.f.messages[1].status,'failed');assert.equal(s.f.messages[1].errorCode,'RETRY_LIMIT_REACHED');assert.equal(s.f.messages[0].requestHash,hash);assert.equal(s.f.conversations[0].activeAttemptId,null);
 assert.equal((await s.service.reserve(alice,id,{...request(),expectedLastTurnNo:1})).turn.turnNo,2);
});
test('cancellation during lease cleanup cannot issue dependent lease-clear write and can recover later',async()=>{
 const abort=new AbortController(),s=setup(abort.signal,undefined,true),id=await create(s),input=request();for(let i=0;i<3;i++){await s.service.reserve(alice,id,input);s.f.advance(91000);}
 const gate=deferred<void>(),entered=deferred<void>();s.sql.length=0;s.hooks.write=async()=>{entered.resolve();await gate.promise;};
 const rejection=assert.rejects(s.service.retryRequest(alice,id,input.requestId),uncertain);await entered.promise;abort.abort();await rejection;gate.resolve();await flush();
 assert.equal(s.sql.filter(q=>q.includes('SET active_request_id = NULL')).length,0);assert.equal(s.f.messages[1].status,'pending');assert.equal(s.f.conversations[0].activeRequestId,input.requestId);
 s.hooks.write=undefined;await assert.rejects(fresh(s).retryRequest(alice,id,input.requestId),code('RETRY_LIMIT_REACHED'));assert.equal(s.f.messages[1].status,'failed');
});
test('locked pagination retains turn pairs, chronological ordering, cursors and legacy SQL/results',async()=>{
 const s=setup(undefined,undefined,true),id=await create(s);for(let n=0;n<3;n++){const input={...request(),expectedLastTurnNo:n},r=await s.service.reserve(alice,id,input);await s.service.complete(alice,id,input.requestId,r.attemptId,reply);}
 for(const page of [{limit:'1'},{limit:'1',beforeTurn:'3'},{limit:'2',beforeTurn:'2'}]){s.sql.length=0;const result=await s.service.messages(alice,id,page),queries=businessSql(s.sql),before=s.f.calls.length;
 assert.deepEqual(result,await s.f.service.messages(alice,id,page));assert.deepEqual(queries,businessSql(s.f.calls.slice(before)));assert.equal(result.messages.length%2,0);assert.ok(queries[0].endsWith('FOR UPDATE'));}
});
test('bounded recovery/pagination enforce accounts and owner isolation without provisioning',async()=>{
 const s=setup(undefined,undefined,true),{id,input}=await reserved(s);
 for(const uid of ['deleted','new','inactive']){await assert.rejects(s.service.messages({uid},id),(e:any)=>e.status===403);await assert.rejects(s.service.retrieveTurn({uid},id,input.requestId),(e:any)=>e.status===403);}
 for(const operation of [()=>s.service.messages(bob,id),()=>s.service.retrieveTurn(bob,id,input.requestId),()=>s.service.retryRequest(bob,id,input.requestId)])await assert.rejects(operation(),(e:any)=>e.status===404);
 assert.equal(s.f.messages.length,2);
});
test('restored filtered retry shares recovery/reservation budget, keeps immutable context and invokes provider outside it',async()=>{
 let generations=0;const s=setup(undefined,async input=>{generations++;assert.equal(input.filter,'Puzzle');assert.equal(s.f.activeTransactions,0);s.clock.advance(200);return reply;},true),{id,input}=await reserved(s),hash=s.f.messages[0].requestHash;s.f.advance(91000);
 const scopes=s.scopes;assert.equal((await s.service.retryRequest(alice,id,input.requestId)).status,'completed');assert.equal(s.scopes,scopes+2);assert.equal(generations,1);assert.equal(s.f.messages.length,2);assert.equal(s.f.messages[0].requestHash,hash);
 assert.equal((await s.service.retryRequest(alice,id,input.requestId)).status,'completed');assert.equal(generations,1);
});
test('late recovery reads cannot initiate dependent reservation writes after cancellation',async()=>{
 const abort=new AbortController(),s=setup(abort.signal,undefined,true),{id,input}=await reserved(s);s.f.advance(91000);s.sql.length=0;
 const gate=deferred<void>(),entered=deferred<void>();s.hooks.read=async sql=>{if(sql.includes('m.attempt_count')){entered.resolve();await gate.promise;}};
 const rejection=assert.rejects(s.service.retryRequest(alice,id,input.requestId),uncertain);await entered.promise;abort.abort();await rejection;const count=s.sql.length;gate.resolve();await flush();assert.equal(s.sql.length,count);assert.equal(s.f.messages[1].attemptCount,1);
});
test('production durable send/retrieval paths do not fall back to global pool reads',async()=>{
 const s=setup(undefined,async()=>reply,true),id=await create(s),input=request();s.f.pool.query=async()=>{throw Error('Unexpected global pool read');};
 assert.equal((await s.service.send(alice,id,input)).status,'completed');assert.equal((await s.service.retrieveTurn(alice,id,input.requestId)).status,'completed');assert.equal((await s.service.messages(alice,id)).messages.length,2);
});
test('operation facade fences leaked work and nested operations cannot reset its deadline',async()=>{
 const s=setup(undefined,undefined,true);let leaked:typeof s.storage|undefined;const scopes=s.scopes;
 await withSavedChatOperation(s.storage,async operation=>{leaked=operation;assert.equal(operation.operation,undefined);await withSavedChatOperation(operation,async same=>{assert.equal(same,operation);s.clock.advance(101);assert.throws(()=>same.checkActive!());});});
 assert.equal(s.scopes,scopes+1);await assert.rejects(leaked!.transaction(async()=>{}));assert.equal(s.handles.length,0);
});

test('conversation creation and commit-conflict reconciliation share scope and never repeat INSERT',async()=>{
 const s=setup(undefined,undefined,true),key={creationKey:randomUUID()},scopes=s.scopes;s.f.loseNextCommit();
 const result=await s.service.create(alice,key);assert.equal(result.created,false);assert.equal(s.scopes,scopes+1);assert.equal(s.f.conversations.length,1);
 assert.equal(s.sql.filter(q=>q.startsWith('INSERT INTO chat_conversations')).length,1);assert.equal(s.handles.filter(h=>h.destroyed).length,1);
 assert.deepEqual((await s.service.create(alice,key)).conversation,result.conversation);assert.equal(s.f.conversations.length,1);
});
test('cancelled conversation creation COMMIT stays uncertain; same creation key can safely recover later',async()=>{
 const abort=new AbortController(),s=setup(abort.signal,undefined,true),key={creationKey:randomUUID()},gate=deferred<void>(),entered=deferred<void>();
 s.hooks.commit=async()=>{entered.resolve();await gate.promise;};const rejection=assert.rejects(s.service.create(alice,key),uncertain);await entered.promise;abort.abort();await rejection;
 const count=s.sql.length;gate.resolve();await flush();s.hooks.commit=undefined;assert.equal(s.sql.length,count);
 const restored=await fresh(s).create(alice,key);assert.equal(restored.created,false);assert.equal(s.f.conversations.length,1);
});
test('failed assistant finalization lost acknowledgement is reconciled without changing failure or original message',async()=>{
 const s=setup(undefined,undefined,true),{id,input,r}=await reserved(s);s.f.loseNextCommit();
 const failed=await s.service.fail(alice,id,input.requestId,r.attemptId,'PROVIDER_TIMEOUT');assert.equal(failed.status,'failed');assert.equal(failed.messages[0].content,input.message);assert.equal(failed.messages[1].errorCode,'PROVIDER_TIMEOUT');assert.equal(s.f.conversations[0].activeAttemptId,null);
});
