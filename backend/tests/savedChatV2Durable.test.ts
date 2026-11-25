/** V2-only transaction regressions. Fake engine: not TiDB lock/commit evidence. */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import type {Pool} from 'mysql2/promise';
import {chatService} from '../src/services/chatService';
import {createSavedChatOwnedTransactions} from '../src/database/savedChatStorage';
import {createVectorDatabase} from '../src/database/vectorDatabase';
import {generationContext} from '../src/database/vectorValidation';
import {setup,create,reserved,request,alice,bob,reply,context,code,deferred,flush} from './savedChatTransactionFixture';
function fresh(s:ReturnType<typeof setup>){const storage=createSavedChatOwnedTransactions(createVectorDatabase({getConnection:s.connection},s.clock),{timeoutMs:100,acquireTimeoutMs:80,statementTimeoutMs:80});return chatService(s.f.pool as unknown as Pool,s.f.users,undefined,undefined,storage,storage);}
test('V2 automatic title is written between last-turn and lease updates in the same reservation transaction',async()=>{
 const s=setup(undefined,undefined,true),id=await create(s),input=request();s.sql.length=0;
 await s.service.reserve(alice,id,input);assert.equal(s.f.conversations[0].title,input.message);
 const title=s.sql.findIndex(q=>q.includes('SET title ='));assert.ok(title>0);assert.match(s.sql[title-1],/SET last_turn_no/);assert.match(s.sql[title+1],/SET active_request_id/);
 assert.equal(s.events.filter(e=>e==='begin').length,1);assert.equal(s.events.filter(e=>e==='commit').length,1);
});
test('failed reservation commit rolls back title, pair, turn and lease atomically',async()=>{
 const s=setup(undefined,undefined,true),id=await create(s);s.f.failCommits(1);
 await assert.rejects(s.service.reserve(alice,id,request()),code('CHAT_PERSISTENCE_UNCERTAIN'));await flush();
 assert.equal(s.f.conversations[0].title,'New conversation');assert.equal(s.f.conversations[0].lastTurnNo,0);assert.equal(s.f.conversations[0].activeRequestId,null);assert.equal(s.f.messages.length,0);
});
test('completed replay and later turns never overwrite an existing custom title',async()=>{
 const s=setup(undefined,undefined,true),id=await create(s);s.f.conversations[0].title='Custom title';const input=request(),r=await s.service.reserve(alice,id,input);
 await s.service.complete(alice,id,input.requestId,r.attemptId,reply);assert.equal((await s.service.reserve(alice,id,input)).attemptId,null);
 await s.service.reserve(alice,id,{...request(),expectedLastTurnNo:1});assert.equal(s.f.conversations[0].title,'Custom title');assert.equal(s.f.messages.length,4);
});
test('bounded single-delete preserves owner isolation, cascades messages, and never recreates a deleted conversation',async()=>{
 const s=setup(undefined,undefined,true),{id,input,r}=await reserved(s);await assert.rejects(s.service.remove(bob,id),(e:unknown)=>e instanceof Error&&'status' in e&&e.status===404);
 assert.equal(s.f.conversations.length,1);s.sql.length=0;await s.service.remove(alice,id);assert.equal(s.f.conversations.length,0);assert.equal(s.f.messages.length,0);
 assert.equal(s.sql.filter(q=>q.startsWith('DELETE ')).length,1);assert.ok(!s.sql.some(q=>q.startsWith('INSERT ')));
 await assert.rejects(s.service.complete(alice,id,input.requestId,r.attemptId,reply),(e:unknown)=>e instanceof Error&&'status' in e&&e.status===404);
});
test('removeAll remains owner-scoped and returns its original count, including zero',async()=>{
 const s=setup(undefined,undefined,true);await create(s);await create(s);await s.f.service.create(bob,{creationKey:randomUUID()});s.sql.length=0;
 assert.equal(await s.service.removeAll(alice),2);assert.equal(s.f.conversations.length,1);assert.equal(s.f.conversations[0].owner,2);assert.equal(await s.service.removeAll(alice),0);
 assert.ok(s.sql.filter(q=>q.startsWith('DELETE ')).every(q=>q==='DELETE FROM chat_conversations WHERE owner_user_id = ?'));
});
for(const bulk of [false,true])test(`${bulk?'bulk':'single'} deletion with lost acknowledgement returns uncertainty without repeating the write`,async()=>{
 const s=setup(undefined,undefined,true),id=await create(s),gate=deferred<void>(),entered=deferred<void>();let writes=0;
 s.hooks.write=async query=>{if(query.startsWith('DELETE ')){writes++;entered.resolve();await gate.promise;}};
 const pending=bulk?s.service.removeAll(alice):s.service.remove(alice,id),rejected=assert.rejects(pending,code('CHAT_PERSISTENCE_UNCERTAIN'));
 await entered.promise;s.clock.advance(81);await rejected;assert.equal(writes,1);assert.equal(s.handles.at(-1)!.destroyed,1);assert.equal(s.handles.at(-1)!.released,0);
 gate.resolve();await flush();assert.equal(writes,1);assert.equal(s.f.conversations.length,0);
});
test('cancelled ownership read cannot dispatch deletion or removeAll',async()=>{
 for(const bulk of [false,true]){const abort=new AbortController(),s=setup(abort.signal,undefined,true),id=await create(s),gate=deferred<void>(),entered=deferred<void>();
 s.hooks.read=async()=>{entered.resolve();await gate.promise;};const rejected=assert.rejects(bulk?s.service.removeAll(alice):s.service.remove(alice,id),code('CHAT_PERSISTENCE_UNCERTAIN'));
 await entered.promise;abort.abort();await rejected;gate.resolve();await flush();assert.equal(s.f.conversations.length,1);assert.ok(!s.sql.some(q=>q.startsWith('DELETE ')));}
});
test('owned context freezing preserves empty/unavailable/Incognito representations and never replaces frozen context',async()=>{
 for(const library of [{library:[]},{libraryUnavailable:true as const},{}]){const s=setup(undefined,undefined,true),{providerInput}=await reserved(s),value=generationContext.parse({...context,...library});
 assert.deepEqual(await s.store.freezeRequest(providerInput,value),value);assert.deepEqual(await s.store.freezeRequest(providerInput,{...context,library:[]}),value);
 const stored=JSON.parse(s.f.messages[0].requestContext).generationContext;assert.deepEqual(stored,value);assert.equal(s.sql.filter(q=>q.includes('SET m.request_context =')).length,1);}
});
test('a cancelled context COMMIT can be recovered by a fresh bounded connection without replacing frozen library',async()=>{
 const abort=new AbortController(),s=setup(abort.signal,undefined,true),{providerInput}=await reserved(s),gate=deferred<void>(),entered=deferred<void>();
 s.hooks.commit=async()=>{entered.resolve();await gate.promise;};const value=generationContext.parse({...context,libraryUnavailable:true});
 const rejected=assert.rejects(s.store.freezeRequest(providerInput,value),code('CHAT_PERSISTENCE_UNCERTAIN'));await entered.promise;abort.abort();await rejected;gate.resolve();await flush();s.hooks.commit=undefined;
 // Retrieval is separately authorized; no automatic repeated freeze/write.
 const restored=await fresh(s).retrieveTurn(alice,providerInput.conversationId,providerInput.requestId);assert.equal(restored.status,'pending');assert.equal(JSON.parse(s.f.messages[0].requestContext).generationContext.libraryUnavailable,true);assert.equal(s.sql.filter(q=>q.includes('SET m.request_context =')).length,1);
});

test('owned Incognito freezing retains the immutable preference flag and never adds personalized library fields',async()=>{
 const s=setup(undefined,undefined,true),id=await create(s),input={...request(),ignoreUserPreferences:true},r=await s.service.reserve(alice,id,input);
 const providerInput={ownerUserId:1,conversationId:id,requestId:input.requestId,turnNo:1,attemptId:r.attemptId!,message:input.message,filter:input.filter,ignoreUserPreferences:true};
 await s.store.freezeRequest(providerInput,context);
 for(const message of s.f.messages){const stored=JSON.parse(message.requestContext);assert.equal(stored.ignoreUserPreferences,true);assert.equal(stored.generationContext.library,undefined);assert.equal(stored.generationContext.libraryUnavailable,undefined);}
});
test('legacy strict context contract rejects availability markers: mixed-version deployment remains blocked',()=>{
 // Remove only the new availability field from the underlying object to model the
 // earlier strict validator; current refinements are not weakened at runtime.
 const legacy=generationContext.innerType().innerType().omit({libraryUnavailable:true}).strict();
 assert.equal(legacy.safeParse(context).success,true);assert.equal(generationContext.safeParse(context).success,true);
 assert.equal(legacy.safeParse({...context,library:[]}).success,true);
 assert.equal(legacy.safeParse({...context,libraryUnavailable:true}).success,false);
 assert.equal(generationContext.safeParse({...context,libraryUnavailable:true}).success,true);
 assert.equal(generationContext.safeParse({...context,library:[],libraryUnavailable:true}).success,false);
});
