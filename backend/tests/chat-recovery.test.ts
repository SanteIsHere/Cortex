import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Pool } from 'mysql2/promise';
import express from 'express';
import { fixture } from './chatFixture';
import { chatService } from '../src/services/chatService';
import { createChatRouter } from '../src/routes/chatRouter';
import { transaction } from '../src/database/transaction';
const alice = { uid: 'alice' }, bob = { uid: 'bob' };
const reply = { reply: 'A durable answer', recommendations: [] };
const input = (expectedLastTurnNo = 0) => ({ requestId: randomUUID(), expectedLastTurnNo, message: 'A quiet puzzle game', filter: '< 30 Mins' });
const code = (expected: string) => (error: any) => error.code === expected;
async function create(f: ReturnType<typeof fixture>) {
  return (await f.service.create(alice, { creationKey: randomUUID() })).conversation.conversationId;
}

test('restored filtered request retries from persisted data only after client/process state loss', async () => {
  let entered!: () => void, releaseOld!: (value: unknown) => void;
  const started = new Promise<void>(done => { entered = done; });
  const f = fixture(async () => { entered(); return new Promise(resolve => { releaseOld = resolve; }); });
  const id = await create(f);
  // The simulated browser's entire original send payload leaves scope here.
  const oldWorker = (() => f.service.send(alice, id, input()))();
  await started;
  const hashBefore = f.messages.map(m => m.requestHash);
  f.advance(91000);
  let calls = 0;
  const freshProcess = chatService(f.pool as unknown as Pool, f.users, async restoredInput => {
    calls++;
    assert.equal(f.activeTransactions, 0);
    assert.equal(restoredInput.message, 'A quiet puzzle game');
    assert.equal(restoredInput.filter, '< 30 Mins');
    return reply;
  });
  // Restore IDs from the server API; never recover message/filter from client storage.
  const restoredHistory = await freshProcess.messages(alice, id);
  const requestId = restoredHistory.messages[0].requestId;
  assert.equal((await freshProcess.retrieveTurn(alice, id, requestId)).status, 'pending');
  const recovered = await freshProcess.retryRequest(alice, id, requestId);
  assert.equal(recovered.status, 'completed'); assert.equal(recovered.turnNo, 1);
  assert.equal(calls, 1); assert.equal(f.messages.length, 2); assert.equal(f.conversations[0].lastTurnNo, 1);
  assert.deepEqual(f.messages.map(m => m.requestHash), hashBefore);
  assert.equal(f.messages[1].attemptCount, 2);
  releaseOld({ reply: 'obsolete answer', recommendations: [] });
  assert.equal((await oldWorker).messages[1].content, reply.reply);
  assert.equal(f.messages[1].content, reply.reply);
});
test('server retry replays completed and live pending states without provider invocation', async () => {
  let calls = 0;
  const f = fixture(async () => { calls++; return reply; }); const id = await create(f), request = input();
  const reserved = await f.service.reserve(alice, id, request);
  assert.equal((await f.service.retryRequest(alice, id, request.requestId)).status, 'pending'); assert.equal(calls, 0);
  await f.service.complete(alice, id, request.requestId, reserved.attemptId, reply);
  const noProvider = chatService(f.pool as unknown as Pool, f.users);
  assert.equal((await noProvider.retryRequest(alice, id, request.requestId)).status, 'completed');
  assert.equal(calls, 0); assert.equal(f.messages[1].attemptCount, 1);
});
test('failed provider turn retries using original filter then completed replay is read-only', async () => {
  let calls = 0;
  const f = fixture(async received => { assert.equal(received.filter, '< 30 Mins'); if (++calls === 1) throw new Error('private provider detail'); return reply; });
  const id = await create(f), request = input();
  assert.equal((await f.service.send(alice, id, request)).status, 'failed');
  assert.equal((await f.service.retryRequest(alice, id, request.requestId)).status, 'completed');
  assert.equal((await f.service.retryRequest(alice, id, request.requestId)).status, 'completed');
  assert.equal(calls, 2); assert.equal(f.messages.length, 2);
});
test('expired retry fences the old attempt while replacement provider is still running', async () => {
  let entered!: () => void, release!: (value: unknown) => void;
  const started = new Promise<void>(done => { entered = done; });
  const f = fixture(async () => { entered(); return new Promise(resolve => { release = resolve; }); });
  const id = await create(f), request = input(), old = await f.service.reserve(alice, id, request);
  f.advance(91000);
  const retry = f.service.retryRequest(alice, id, request.requestId); await started;
  await assert.rejects(f.service.complete(alice, id, request.requestId, old.attemptId, reply), code('STALE_ATTEMPT'));
  await assert.rejects(f.service.fail(alice, id, request.requestId, old.attemptId), code('STALE_ATTEMPT'));
  release(reply); assert.equal((await retry).status, 'completed'); assert.equal(f.messages.length, 2);
});
test('exhausted expired request releases conversation through server-only retry', async () => {
  const f = fixture(async () => reply), id = await create(f), request = input();
  for (let i = 0; i < 3; i++) { await f.service.reserve(alice, id, request); f.advance(91000); }
  const noProvider = chatService(f.pool as unknown as Pool, f.users);
  await assert.rejects(noProvider.retryRequest(alice, id, request.requestId), code('RETRY_LIMIT_REACHED'));
  assert.equal((await f.service.retrieveTurn(alice, id, request.requestId)).status, 'failed');
  assert.equal(f.conversations[0].activeRequestId, null);
  await assert.rejects(f.service.retryRequest(alice, id, request.requestId), code('RETRY_LIMIT_REACHED'));
  assert.equal((await f.service.send(alice, id, input(1))).status, 'completed');
});
test('expired request requiring generation returns unavailable rather than indefinite processing without provider', async () => {
  const f = fixture(), id = await create(f), request = input();
  await f.service.reserve(alice, id, request); f.advance(91000);
  await assert.rejects(f.service.retryRequest(alice, id, request.requestId), code('CHAT_PROVIDER_UNAVAILABLE'));
  assert.equal(f.messages[1].attemptCount, 1);
});
test('server retry rejects unowned, missing, inactive, and malformed persisted requests', async () => {
  const f = fixture(async () => reply), id = await create(f), request = input();
  await f.service.reserve(alice, id, request);
  await assert.rejects(f.service.retryRequest(bob, id, request.requestId), code('CONVERSATION_NOT_FOUND'));
  await assert.rejects(f.service.retryRequest(alice, id, randomUUID()), code('CHAT_REQUEST_NOT_FOUND'));
  await assert.rejects(f.service.retryRequest({ uid: 'inactive' }, id, request.requestId), code('ACCOUNT_INACTIVE'));
  await assert.rejects(f.service.retryRequest({ uid: 'deleted' }, id, request.requestId), code('CHAT_ACCOUNT_REQUIRED'));
  f.advance(91000); f.messages[0].requestContext = JSON.stringify({ filter: 'changed', expectedLastTurnNo: 0 });
  await assert.rejects(f.service.retryRequest(alice, id, request.requestId), code('CHAT_DATA_INVALID'));
});
test('send retries temporary finalization failure with one provider call and one provider attempt', async () => {
  let providerCalls = 0;
  const f = fixture(async () => { providerCalls++; f.failNextCommit(); return reply; }); const id = await create(f);
  const turn = await f.service.send(alice, id, input());
  assert.equal(turn.status, 'completed'); assert.equal(providerCalls, 1); assert.equal(f.messages[1].attemptCount, 1);
  assert.equal(f.calls.filter(sql => sql.includes('SET m.status = ?')).length, 2);
});
test('finalization retry survives reconciliation query failure without regenerating', async () => {
  let providerCalls = 0;
  const f = fixture(async () => { providerCalls++; f.failCommits(1, true); return reply; }); const id = await create(f);
  assert.equal((await f.service.send(alice, id, input())).status, 'completed');
  assert.equal(providerCalls, 1); assert.equal(f.messages.length, 2);
});
test('three failed finalizations stop with one uncertainty response and no false completion', async () => {
  let providerCalls = 0;
  const f = fixture(async () => { providerCalls++; f.failCommits(3, true); return reply; }); const id = await create(f), request = input();
  await assert.rejects(f.service.send(alice, id, request), code('CHAT_PERSISTENCE_UNCERTAIN'));
  assert.equal(f.calls.filter(sql => sql.includes('SET m.status = ?')).length, 3);
  assert.equal(providerCalls, 1); assert.equal(f.messages[1].attemptCount, 1);
  assert.equal((await f.service.retrieveTurn(alice, id, request.requestId)).status, 'pending');
});
test('lease expiry during finalization retry fences the retained response', async () => {
  const f = fixture(async () => { f.failNextCommit(); f.onNextCommitFailure(() => f.advance(91000)); return reply; });
  const id = await create(f), request = input();
  await assert.rejects(f.service.send(alice, id, request), code('STALE_ATTEMPT'));
  assert.equal(f.messages[1].status, 'pending'); assert.equal(f.messages[1].content, null);
});
test('creation/reservation reconciliation failures map to the same safe retryable error', async () => {
  const f = fixture(async () => { throw new Error('must not call'); });
  f.failCommits(1, true);
  await assert.rejects(f.service.create(alice, { creationKey: randomUUID() }), code('CHAT_PERSISTENCE_UNCERTAIN'));
  const id = await create(f);
  f.failCommits(1, true);
  await assert.rejects(f.service.send(alice, id, input()), code('CHAT_PERSISTENCE_UNCERTAIN'));
  assert.equal(f.messages.length, 0);
});
test('rollback failure does not replace original transaction error and connection is released', async () => {
  const original = new Error('original transaction failure'), cleanup = new Error('rollback failure'); let released = false;
  const pool = { async getConnection() { return { async beginTransaction() {}, async commit() {},
    async rollback() { throw cleanup; }, release() { released = true; } }; } } as unknown as Pool;
  await assert.rejects(transaction(pool, async () => { throw original; }), error => error === original);
  assert.equal(released, true);
});
test('lost commit acknowledgement still reconciles completion without another finalization write', async () => {
  const f = fixture(async () => { f.loseNextCommit(); f.failNextRollback(); return reply; }), id = await create(f);
  assert.equal((await f.service.send(alice, id, input())).status, 'completed');
  assert.equal(f.calls.filter(sql => sql.includes('SET m.status = ?')).length, 1);
});
test('HTTP retry contract: payload-free recovery, 202/200/409, ownership, auth and sanitized 503', async () => {
  let failProvider = false;
  const f = fixture(async () => { if (failProvider) throw new Error('private provider detail'); return reply; });
  const id = await create(f), request = input(); await f.service.reserve(alice, id, request);
  const app = express(); app.use(express.json());
  app.use('/api/chat', createChatRouter((req: any, res, next) => {
    const token = req.headers.authorization;
    if (!['Bearer alice', 'Bearer bob'].includes(token)) { res.status(401).json({ error: 'Unauthorized' }); return; }
    req.user = { uid: token.slice(7) }; next();
  }, f.service));
  const server = createServer(app); await new Promise<void>(done => server.listen(0, '127.0.0.1', done));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/chat/conversations/${id}`;
  const retry = (requestId: string, token = 'alice', body?: unknown) => fetch(base + '/requests/' + requestId + '/retry', {
    method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  try {
    assert.equal((await retry(request.requestId, 'invalid')).status, 401);
    assert.equal((await retry(request.requestId, 'bob')).status, 404);
    assert.equal((await retry(request.requestId, 'alice', { filter: null })).status, 400);
    assert.equal((await retry(randomUUID())).status, 404);
    assert.equal((await retry(request.requestId)).status, 202);
    f.advance(91000);
    const recovered = await retry(request.requestId); assert.equal(recovered.status, 200);
    const recoveredBody: unknown = await recovered.json();
    assert.ok(recoveredBody && typeof recoveredBody === 'object' && 'status' in recoveredBody);
    assert.equal(recoveredBody.status, 'completed');
    assert.equal((await retry(request.requestId, 'alice', {})).status, 200);
    const failed = input(1), attempt = await f.service.reserve(alice, id, failed);
    await f.service.fail(alice, id, failed.requestId, attempt.attemptId);
    failProvider = true;
    const response = await retry(failed.requestId); assert.equal(response.status, 200);
    const responseBody: unknown = await response.json();
    assert.ok(responseBody && typeof responseBody === 'object' && 'status' in responseBody);
    assert.equal(responseBody.status, 'failed');
    f.failNextQuery();
    const unavailable = await retry(failed.requestId); assert.equal(unavailable.status, 503);
    assert.deepEqual(await unavailable.json(), { error: 'Chat persistence could not be confirmed; retrieve or retry using the same request ID or creation key.', code: 'CHAT_PERSISTENCE_UNCERTAIN' });
    // A third provider attempt fails; a subsequent retry reports bounded exhaustion.
    assert.equal((await retry(failed.requestId)).status, 200);
    assert.equal((await retry(failed.requestId)).status, 409);
  } finally { server.closeAllConnections(); await new Promise<void>((done, reject) => server.close(error => error ? reject(error) : done())); }
});

test('replacement attempt fences a retained response between finalization retries', async () => {
  let replacement: ReturnType<ReturnType<typeof fixture>['service']['reserve']> | undefined;
  const request = input();
  let id: string;
  const f = fixture(async () => {
    f.failNextCommit();
    f.onNextCommitFailure(() => {
      f.advance(91000);
      replacement = f.service.reserve(alice, id, request);
    });
    return reply;
  });
  id = await create(f);
  await assert.rejects(f.service.send(alice, id, request), code('STALE_ATTEMPT'));
  assert.ok(replacement);
  const claimed = await replacement;
  assert.ok(claimed?.attemptId);
  assert.equal(f.messages[1].status, 'pending'); assert.equal(f.messages[1].content, null);
  assert.equal(f.messages[1].attemptCount, 2);
});
