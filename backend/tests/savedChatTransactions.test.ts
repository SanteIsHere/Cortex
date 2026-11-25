import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import type {Pool} from 'mysql2/promise';
import {fixture} from './chatFixture';
import {chatContextStore} from '../src/services/chatContextStore';
import {createSavedChatOwnedTransactions} from '../src/database/savedChatStorage';
import {createVectorDatabase, type VectorDriverConnection} from '../src/database/vectorDatabase';
import {setup, create, reserved, deferred, flush, alice, bob, reply, request, code, context} from './savedChatTransactionFixture';

test('reservation uses one owned transaction and preserves legacy SQL/order and immutable pair',async()=>{
 const s=setup(),id=await create(s),input=request(),start=s.f.calls.length;
 const r=await s.service.reserve(alice,id,input);assert.ok(r.attemptId);assert.equal(s.f.messages.length,2);
 assert.deepEqual(s.events,['begin','read','read','write','write','write','write','write','read','commit','release']);
 const f=fixture(),other=(await f.service.create(alice,{creationKey:randomUUID()})).conversation.conversationId,before=f.calls.length;
 await f.service.reserve(alice,other,input);assert.deepEqual(s.f.calls.slice(start),f.calls.slice(before));
 assert.deepEqual(s.f.messages.map(m=>[m.role,m.requestHash,m.requestContext,m.attemptCount]),f.messages.map(m=>[m.role,m.requestHash,m.requestContext,m.attemptCount]));
 assert.equal(s.clock.timers.size,0);
});
test('concurrent duplicate reservation yields exactly one owned attempt; changed hash conflicts',async()=>{
 const s=setup(),id=await create(s),input=request();const results=await Promise.all([s.service.reserve(alice,id,input),s.service.reserve(alice,id,input)]);
 assert.equal(results.filter(r=>r.attemptId!==null).length,1);assert.equal(s.f.messages.length,2);
 const writes=s.events.filter(e=>e==='write').length;
 for(const changed of [{...input,message:'Changed'},{...input,filter:null},{...input,ignoreUserPreferences:true}])await assert.rejects(s.service.reserve(alice,id,changed),code('IDEMPOTENCY_CONFLICT'));
 assert.equal(s.events.filter(e=>e==='write').length,writes);assert.equal(s.f.activeTransactions,0);
});
test('owner/inactive/deleted account checks and competing request fencing are unchanged',async()=>{
 const s=setup(),id=await create(s);for(const uid of ['deleted','inactive'])await assert.rejects(s.service.reserve({uid},id,request()),(e:any)=>e.status===403);
 assert.equal(s.handles.length,0);await assert.rejects(s.service.reserve(bob,id,request()),(e:any)=>e.status===404);
 await s.service.reserve(alice,id,request());await assert.rejects(s.service.reserve(alice,id,request()),code('CONVERSATION_BUSY'));assert.equal(s.f.messages.length,2);
});
test('lost reservation COMMIT acknowledgement destroys connection then reconciles once without repeating writes',async()=>{
 const s=setup(),id=await create(s),input=request();s.f.loseNextCommit();const r=await s.service.reserve(alice,id,input);
 assert.ok(r.attemptId);assert.equal(s.f.messages.length,2);assert.equal(s.handles[0].destroyed,1);assert.equal(s.handles[0].released,0);
 assert.equal(s.sql.filter(q=>q.startsWith('INSERT INTO chat_messages')).length,2);assert.equal(s.f.calls.filter(q=>q==='commit').length,3); // create, reservation, fresh reconciliation
 assert.equal(s.f.activeTransactions,0);
});
test('cancellation during applied COMMIT is uncertain and reconciles on a fresh connection',async()=>{
 const abort=new AbortController(),s=setup(abort.signal),id=await create(s),input=request(),gate=deferred<void>(),entered=deferred<void>();
 s.hooks.commit=async()=>{entered.resolve();await gate.promise;};const work=s.service.reserve(alice,id,input);await entered.promise;abort.abort();await flush();
 assert.equal(s.handles[0].destroyed,1);assert.equal(s.handles[0].released,0);gate.resolve();const r=await work;
 assert.ok(r.attemptId);assert.equal(s.f.messages.length,2);assert.equal(s.sql.filter(q=>q.startsWith('INSERT INTO chat_messages')).length,2);assert.equal(s.f.activeTransactions,0);
});
test('failed reservation commit or failed reconciliation stays sanitized 503 with no blind retry',async()=>{
 for(const reconciliationFails of [false,true]){const s=setup(),id=await create(s);s.f.failCommits(1,reconciliationFails);
 await assert.rejects(s.service.reserve(alice,id,request()),code('CHAT_PERSISTENCE_UNCERTAIN'));
 assert.equal(s.sql.filter(q=>q.startsWith('INSERT INTO chat_messages')).length,2);assert.equal(s.handles[0].destroyed,1);assert.equal(s.handles[0].released,0);
 assert.equal(s.f.messages.length,0);assert.equal(s.f.activeTransactions,0);}
});
test('late acquisition is never used; failed reconciliation returns 503 without new reservation writes',async()=>{
 const s=setup(),id=await create(s),late=deferred<VectorDriverConnection>();s.pending.push(late.promise);
 const rejection=assert.rejects(s.service.reserve(alice,id,request()),code('CHAT_PERSISTENCE_UNCERTAIN'));await flush();s.clock.advance(81);await rejection;
 late.resolve(await s.connection());await flush();assert.deepEqual(s.events,['destroy']);assert.equal(s.f.messages.length,0);assert.equal(s.handles[0].released,0);
});
test('cancelled reservation read cannot initiate INSERTs even after its late callback resolves',async()=>{
 const abort=new AbortController(),s=setup(abort.signal),id=await create(s),gate=deferred<void>(),entered=deferred<void>();
 s.hooks.read=async()=>{entered.resolve();await gate.promise;};const rejection=assert.rejects(s.service.reserve(alice,id,request()),code('CHAT_PERSISTENCE_UNCERTAIN'));
 await entered.promise;abort.abort();await flush();assert.equal(s.handles[0].destroyed,1);gate.resolve();await rejection;assert.ok(!s.events.includes('write'));assert.equal(s.f.messages.length,0);
});
test('nested reservation reads use original absolute deadline and cannot initiate writes after expiration',async()=>{
 const s=setup(),id=await create(s);s.hooks.read=async()=>{s.clock.time+=60;};
 await assert.rejects(s.service.reserve(alice,id,request()),code('CHAT_PERSISTENCE_UNCERTAIN'));assert.equal(s.sql.length,2);assert.ok(!s.events.includes('write'));assert.equal(s.f.messages.length,0);assert.equal(s.handles[0].destroyed,1);
});
test('expired attempt recovery preserves hash and stale workers cannot finalize; completed replay never invokes provider',async()=>{
 let generated=0;const s=setup(undefined,async()=>{generated++;return reply;}),{id,input,r}=await reserved(s),hash=s.f.messages[0].requestHash;
 s.f.advance(91000);const next=await s.service.reserve(alice,id,input);assert.notEqual(next.attemptId,r.attemptId);
 await assert.rejects(s.service.complete(alice,id,input.requestId,r.attemptId,reply),code('STALE_ATTEMPT'));
 await s.service.complete(alice,id,input.requestId,next.attemptId,reply);assert.equal((await s.service.send(alice,id,input)).status,'completed');
 assert.equal(generated,0);assert.equal(s.f.messages.length,2);assert.equal(s.f.messages[0].requestHash,hash);
});
test('finalization-only retry and browser-restored filtered recovery remain on unchanged paths',async()=>{
 let generated=0;const s=setup(undefined,async input=>{generated++;assert.equal(input.filter,'Puzzle');s.f.failCommits(1);return reply;}),{id,input}=await reserved(s);
 s.f.advance(91000);assert.equal((await s.service.retryRequest(alice,id,input.requestId)).status,'completed');assert.equal(generated,1);
 const before=s.events.length; // completed replay must not run provider/finalization again
 assert.equal((await s.service.retryRequest(alice,id,input.requestId)).status,'completed');assert.equal(generated,1);assert.equal(s.events.length,before);
});
test('freezing uses owner/attempt/lease locked reads then exactly one pair update and COMMIT',async()=>{
 const s=setup(),{providerInput}=await reserved(s);s.events.length=0;s.sql.length=0;
 assert.deepEqual(await s.store.freezeRequest(providerInput,context),context);
 assert.deepEqual(s.events,['begin','read','read','write','commit','release']);
 assert.deepEqual(s.f.messages.map(m=>JSON.parse(m.requestContext).generationContext),[context,context]);
 const before=s.events.filter(e=>e==='write').length;
 assert.deepEqual(await s.store.freezeRequest(providerInput,{...context,difficultyContext:'Changed later'}),context);
 assert.equal(s.events.filter(e=>e==='write').length,before);
});
test('freezing rejects wrong owners, stale attempts, expired leases and altered original payload without writes',async()=>{
 const s=setup(),{providerInput}=await reserved(s);s.events.length=0;
 for(const changed of [{...providerInput,ownerUserId:2},{...providerInput,attemptId:randomUUID()}])await assert.rejects(s.store.freezeRequest(changed,context),code('STALE_ATTEMPT'));
 await assert.rejects(s.store.freezeRequest({...providerInput,filter:'Other'},context),code('CHAT_DATA_INVALID'));
 s.f.advance(91000);await assert.rejects(s.store.freezeRequest(providerInput,context),code('STALE_ATTEMPT'));assert.ok(!s.events.includes('write'));
});
test('cancelled freezing read is fenced before updating context, including late read completion',async()=>{
 const abort=new AbortController(),s=setup(abort.signal),{providerInput}=await reserved(s),gate=deferred<void>(),entered=deferred<void>();s.events.length=0;
 s.hooks.read=async()=>{entered.resolve();await gate.promise;};const rejection=assert.rejects(s.store.freezeRequest(providerInput,context),code('CHAT_PERSISTENCE_UNCERTAIN'));
 await entered.promise;abort.abort();gate.resolve();await rejection;await flush();assert.ok(!s.events.includes('write'));assert.equal(JSON.parse(s.f.messages[0].requestContext).generationContext,undefined);
});
test('uncertain freezing COMMIT returns 503 and later attempt safely observes already-frozen context',async()=>{
 const abort=new AbortController(),s=setup(abort.signal),{providerInput}=await reserved(s),gate=deferred<void>(),entered=deferred<void>();s.events.length=0;
 s.hooks.commit=async()=>{entered.resolve();await gate.promise;};const rejection=assert.rejects(s.store.freezeRequest(providerInput,context),code('CHAT_PERSISTENCE_UNCERTAIN'));
 await entered.promise;abort.abort();await rejection;assert.equal(s.handles.at(-1)!.destroyed,1);gate.resolve();await flush();
 const fresh=createSavedChatOwnedTransactions(createVectorDatabase({getConnection:s.connection}),{timeoutMs:100,acquireTimeoutMs:80,statementTimeoutMs:80});s.hooks.commit=undefined;
 const store=chatContextStore(s.f.pool as unknown as Pool,undefined,fresh);assert.deepEqual(await store.freezeRequest(providerInput,{...context,difficultyContext:'New candidate'}),context);
 assert.equal(s.events.filter(e=>e==='write').length,1);assert.equal(s.f.activeTransactions,0);
});
test('production explicitly injects reservation, freezing and remaining durable capabilities',()=>{
 const source=readFileSync(resolve(__dirname,'../src/routes/chat.ts'),'utf8');assert.match(source,/chatContextStore\(pool, reads, transactions\)/);assert.match(source,/chatService\(pool, users, provider, reads, transactions, transactions\)/);
 const turns=readFileSync(resolve(__dirname,'../src/services/chatTurns.ts'),'utf8');assert.match(turns,/durableStorage \? operation : reservations/);
});

test('cancelled in-flight reservation INSERT cannot initiate the second INSERT or commit',async()=>{
 const abort=new AbortController(),s=setup(abort.signal),id=await create(s),gate=deferred<void>(),entered=deferred<void>();
 s.hooks.write=async()=>{entered.resolve();await gate.promise;};const rejection=assert.rejects(s.service.reserve(alice,id,request()),code('CHAT_PERSISTENCE_UNCERTAIN'));
 await entered.promise;abort.abort();await flush();assert.equal(s.handles[0].destroyed,1);gate.resolve();await rejection;
 assert.equal(s.events.filter(e=>e==='write').length,1);assert.ok(!s.events.includes('commit'));assert.equal(s.f.messages.length,0);assert.equal(s.f.activeTransactions,0);
});
test('freezing scope shares one original deadline across both reads and issues no late update',async()=>{
 const s=setup(),{providerInput}=await reserved(s);s.events.length=0;s.hooks.read=async()=>{s.clock.time+=60;};
 await assert.rejects(s.store.freezeRequest(providerInput,context),code('CHAT_PERSISTENCE_UNCERTAIN'));await flush();
 assert.deepEqual(s.events,['begin','read','read','destroy']);assert.equal(JSON.parse(s.f.messages[0].requestContext).generationContext,undefined);
});
test('exhaustion cleanup and failed-turn retries remain unchanged behind injected reservation storage',async()=>{
 const s=setup(),id=await create(s),input=request();
 for(let n=0;n<3;n++){await s.service.reserve(alice,id,input);s.f.advance(91000);}
 await assert.rejects(s.service.retryRequest(alice,id,input.requestId),code('RETRY_LIMIT_REACHED'));
 assert.equal((await s.service.retrieveTurn(alice,id,input.requestId)).status,'failed');assert.equal(s.f.conversations[0].activeRequestId,null);
 const next=await s.service.reserve(alice,id,{...request(),expectedLastTurnNo:1});assert.equal(next.turn.turnNo,2);
 await s.service.fail(alice,id,next.turn.requestId,next.attemptId);const retry=await s.service.reserve(alice,id,{requestId:next.turn.requestId,expectedLastTurnNo:1,message:'A puzzle game',filter:'Puzzle'});
 assert.equal(retry.turn.turnNo,2);assert.equal(s.f.messages.length,4);
});
