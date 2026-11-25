import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import express from 'express';
import { fixture } from './chatFixture';
import { createChatRouter } from '../src/routes/chatRouter';
import { validate } from '../src/database/validation';
import { conversationPageInput, decodeConversationCursor, encodeConversationCursor, sendMessageInput, providerReply } from '../src/database/chatValidation';
const alice = { uid: 'alice' }, bob = { uid: 'bob' };
const status = (code: string) => (error: any) => error.code === code;
const input = (expectedLastTurnNo = 0) => ({ requestId: randomUUID(), expectedLastTurnNo, message: 'A relaxing game', filter: null });
const reply = { reply: 'Try this game.', recommendations: [] };
async function conversation(f: ReturnType<typeof fixture>) {
  return (await f.service.create(alice, { creationKey: randomUUID() })).conversation.conversationId;
}

test('successful send persists one ordered pair; provider runs outside transactions', async () => {
  let calls = 0;
  const f = fixture(async received => { calls++; assert.equal(f.activeTransactions, 0); assert.equal(received.message, 'A relaxing game'); return reply; });
  const id = await conversation(f), request = input();
  const turn = await f.service.send(alice, id, request);
  assert.equal(turn.status, 'completed'); assert.equal(turn.turnNo, 1);
  assert.deepEqual(turn.messages.map(m => [m.role, m.status]), [['user', 'completed'], ['assistant', 'completed']]);
  assert.equal(f.conversations[0].activeAttemptId, null);
  assert.deepEqual(await f.service.send(alice, id, request), turn); assert.equal(calls, 1);
  assert.deepEqual(await f.service.retrieveTurn(alice, id, request.requestId), turn);
  assert.equal((await f.service.messages(alice, id)).messages.length, 2);
});
test('provider rejection preserves user message and creates durable failed assistant; same-key retry succeeds', async () => {
  let calls = 0;
  const f = fixture(async () => { if (++calls === 1) throw new Error('private provider failure'); return reply; });
  const id = await conversation(f), request = input();
  const failed = await f.service.send(alice, id, request);
  assert.equal(failed.status, 'failed'); assert.equal(failed.messages[0].content, request.message);
  assert.equal(failed.messages[1].content, null); assert.equal(failed.messages[1].errorCode, 'PROVIDER_FAILED');
  const retried = await f.service.send(alice, id, request);
  assert.equal(retried.status, 'completed'); assert.equal(retried.turnNo, 1); assert.equal(f.messages.length, 2);
  assert.equal(f.messages.find(m => m.role === 'assistant')!.attemptCount, 2);
});
test('pending duplicate does not invoke provider and payload/hash mismatches conflict', async () => {
  let calls = 0;
  const f = fixture(async () => { calls++; return reply; }); const id = await conversation(f), request = input();
  const reserved = await f.service.reserve(alice, id, request);
  assert.ok(reserved.attemptId);
  assert.equal((await f.service.send(alice, id, request)).status, 'pending'); assert.equal(calls, 0);
  for (const changed of [{ ...request, message: 'Different' }, { ...request, filter: '< 30 Mins' }, { ...request, expectedLastTurnNo: 1 }]) {
    await assert.rejects(f.service.reserve(alice, id, changed), status('IDEMPOTENCY_CONFLICT'));
  }
  assert.equal(f.messages.length, 2);
});
test('concurrent different sends reserve only one turn; stale expected numbers are rejected', async () => {
  const f = fixture(), id = await conversation(f), a = input(), b = input();
  const result = await Promise.allSettled([f.service.reserve(alice, id, a), f.service.reserve(alice, id, b)]);
  assert.equal(result.filter(r => r.status === 'fulfilled').length, 1);
  const rejected = result.find(r => r.status === 'rejected');
  assert.equal(rejected?.status === 'rejected' && rejected.reason.code, 'CONVERSATION_BUSY');
  const winner = result[0]; assert.equal(winner.status, 'fulfilled');
  if (winner.status !== 'fulfilled') throw new Error('fixture reservation failed');
  await f.service.complete(alice, id, a.requestId, winner.value.attemptId, reply);
  await assert.rejects(f.service.reserve(alice, id, b), status('STALE_CONVERSATION'));
  assert.equal((await f.service.reserve(alice, id, { ...b, expectedLastTurnNo: 1 })).turn.turnNo, 2);
});
test('expired lease can be reclaimed only by its request; stale and late workers cannot overwrite', async () => {
  const f = fixture(), id = await conversation(f), request = input();
  const first = await f.service.reserve(alice, id, request);
  f.advance(91000);
  await assert.rejects(f.service.complete(alice, id, request.requestId, first.attemptId, reply), status('STALE_ATTEMPT'));
  await assert.rejects(f.service.reserve(alice, id, input(1)), status('ACTIVE_TURN_EXPIRED'));
  const retry = await f.service.retry(alice, id, request);
  assert.notEqual(retry.attemptId, first.attemptId);
  await assert.rejects(f.service.fail(alice, id, request.requestId, first.attemptId), status('STALE_ATTEMPT'));
  await f.service.complete(alice, id, request.requestId, retry.attemptId, reply);
  // Already completed replay is read-only, even from an obsolete worker.
  assert.equal((await f.service.complete(alice, id, request.requestId, first.attemptId, { reply: 'late', recommendations: [] })).messages[1].content, reply.reply);
});
test('three attempts maximum; exhausted expired turn is failed and releases the conversation', async () => {
  const f = fixture(), id = await conversation(f), request = input();
  for (let i = 0; i < 3; i++) { assert.ok((await f.service.retry(alice, id, request)).attemptId); f.advance(91000); }
  await assert.rejects(f.service.retry(alice, id, request), status('RETRY_LIMIT_REACHED'));
  assert.equal((await f.service.retrieveTurn(alice, id, request.requestId)).status, 'failed');
  assert.equal(f.conversations[0].activeAttemptId, null);
  assert.equal((await f.service.reserve(alice, id, input(1))).turn.turnNo, 2);
  await assert.rejects(f.service.retry(alice, id, request), status('CONVERSATION_BUSY'));
});
test('old failed turns cannot be retried after a later turn', async () => {
  const f = fixture(), id = await conversation(f), request = input();
  const first = await f.service.reserve(alice, id, request);
  await f.service.fail(alice, id, request.requestId, first.attemptId, 'PROVIDER_TIMEOUT');
  const second = input(1), reserved = await f.service.reserve(alice, id, second);
  await f.service.complete(alice, id, second.requestId, reserved.attemptId, reply);
  await assert.rejects(f.service.retry(alice, id, request), status('TURN_SUPERSEDED'));
});
test('invalid provider result is failed durably; valid ranked recommendations are persisted', async () => {
  const f = fixture(async () => ({ reply: 'hello', recommendations: [{ gameId: 101, title: 'incomplete' }] }));
  const id = await conversation(f), request = input();
  assert.equal((await f.service.send(alice, id, request)).messages[1].errorCode, 'PROVIDER_INVALID');
  const reserved = await f.service.retry(alice, id, request);
  const snapshot = { gameId: null, external_api_id: '42', title: 'Game', rating: 4,
    sessionLength: '30 mins', platforms: ['PC'], matchRationale: 'Fits your request' };
  const second = { ...snapshot, external_api_id: '43', title: 'Second', rankPosition: 2, playtime: 12, difficulty: 'Hard' as const };
  const complete = await f.service.complete(alice, id, request.requestId, reserved.attemptId, { reply: 'Try Game', recommendations: [snapshot, second] });
  assert.deepEqual(complete.messages[1].recommendations, [snapshot, second]);
  assert.deepEqual((await f.service.messages(alice, id)).messages[1].recommendations, [snapshot, second]);
  assert.throws(() => validate(providerReply, { reply: 'x', recommendations: Array.from({length:11},()=>snapshot) }));
});
test('turn operations are owner-scoped and never provision missing SQL accounts', async () => {
  const f = fixture(async () => reply), id = await conversation(f), request = input();
  const reserved = await f.service.reserve(alice, id, request);
  for (const operation of [() => f.service.reserve(bob, id, request), () => f.service.retrieveTurn(bob, id, request.requestId),
    () => f.service.complete(bob, id, request.requestId, reserved.attemptId, reply), () => f.service.fail(bob, id, request.requestId, reserved.attemptId)]) {
    await assert.rejects(operation(), status('CONVERSATION_NOT_FOUND'));
  }
  for (const uid of ['deleted', 'new']) {
    await assert.rejects(f.service.create({ uid }, { creationKey: randomUUID() }), status('CHAT_ACCOUNT_REQUIRED'));
    await assert.rejects(f.service.list({ uid }), status('CHAT_ACCOUNT_REQUIRED'));
    await assert.rejects(f.service.send({ uid }, id, request), status('CHAT_ACCOUNT_REQUIRED'));
  }
  await assert.rejects(f.service.send({ uid: 'inactive' }, id, request), status('ACCOUNT_INACTIVE'));
  assert.equal(f.messages.length, 2);
});
test('stored malformed roles, JSON, state, UUIDs, and timestamps are rejected safely', async () => {
  for (const corrupt of [
    (row: any) => { row.role = 'system'; },
    (row: any) => { row.recommendations = '{bad'; },
    (row: any) => { row.recommendations = JSON.stringify({ title: 'wrong shape' }); },
    (row: any) => { row.recommendations = JSON.stringify([{ title: 'wrong shape' }]); },
    (row: any) => { row.status = 'unknown'; },
    (row: any) => { row.messageId = 'invalid'; },
    (row: any) => { row.createdAt = '0999-01-01T00:00:00.000Z'; },
    (row: any) => { row.requestHash = 'f'.repeat(64); },
    (row: any) => { row.requestContext = JSON.stringify({ filter: null, expectedLastTurnNo: '0' }); },
  ]) {
    const f = fixture(), id = await conversation(f), request = input();
    await f.service.reserve(alice, id, request); corrupt(f.messages[1]);
    await assert.rejects(f.service.retrieveTurn(alice, id, request.requestId), status('CHAT_DATA_INVALID'));
  }
});
test('creation reconciles statement duplicates, commit conflicts, and lost acknowledgement without reinserting', async () => {
  const f = fixture(), creationKey = randomUUID();
  const first = await f.service.create(alice, { creationKey });
  f.deferDuplicateUntilCommit();
  const reconciled = await f.service.create(alice, { creationKey });
  assert.equal(reconciled.created, false); assert.equal(reconciled.conversation.conversationId, first.conversation.conversationId);
  assert.equal(f.conversations.length, 1);
  f.loseNextCommit(); const nextKey = randomUUID();
  const lost = await f.service.create(alice, { creationKey: nextKey });
  assert.equal(lost.created, false); assert.equal(f.conversations.length, 2);
  f.failNextCommit();
  await assert.rejects(f.service.create(alice, { creationKey: randomUUID() }), status('CHAT_PERSISTENCE_UNCERTAIN'));
  assert.equal(f.conversations.length, 2);
});
test('reservation and finalization reconcile lost commits; failed reservation never calls provider', async () => {
  let calls = 0;
  const f = fixture(async () => { calls++; return reply; }), id = await conversation(f), request = input();
  f.loseNextCommit(); const reservation = await f.service.reserve(alice, id, request); assert.ok(reservation.attemptId);
  assert.equal(f.messages.length, 2);
  f.loseNextCommit(); assert.equal((await f.service.complete(alice, id, request.requestId, reservation.attemptId, reply)).status, 'completed');
  const next = input(1); f.failNextCommit();
  await assert.rejects(f.service.send(alice, id, next), status('CHAT_PERSISTENCE_UNCERTAIN'));
  assert.equal(calls, 0); assert.equal(f.messages.length, 2);
  assert.equal((await f.service.send(alice, id, next)).status, 'completed'); assert.equal(calls, 1);
});
test('transient finalization commit failure retries the same result without regeneration', async () => {
  const f = fixture(), id = await conversation(f), request = input();
  const reservation = await f.service.reserve(alice, id, request);
  f.failNextCommit();
  assert.equal((await f.service.complete(alice, id, request.requestId, reservation.attemptId, reply)).status, 'completed');
  assert.equal((await f.service.retrieveTurn(alice, id, request.requestId)).status, 'completed');
  assert.equal(f.messages.find(m => m.role === 'assistant')!.attemptCount, 1);
});
test('deleting a conversation fences an in-flight worker', async () => {
  const f = fixture(), id = await conversation(f), request = input();
  const reservation = await f.service.reserve(alice, id, request);
  await f.service.remove(alice, id);
  await assert.rejects(f.service.complete(alice, id, request.requestId, reservation.attemptId, reply), status('CONVERSATION_NOT_FOUND'));
  assert.equal(f.messages.length, 0);
});
test('strict request, snapshot and cursor validation handles size and integer boundaries', () => {
  for (const changed of [{ expectedLastTurnNo: -1 }, { expectedLastTurnNo: 4294967295 }, { expectedLastTurnNo: '0' }, { filter: '' }, { filter: 'x'.repeat(101) }, { owner: 'bob' }]) {
    assert.throws(() => validate(sendMessageInput, { ...input(), ...changed }));
  }
  assert.throws(() => validate(providerReply, { reply: 'x'.repeat(12001) }));
  assert.throws(() => validate(providerReply, { reply: 'hello', unexpected: true }));
  assert.throws(() => validate(conversationPageInput, { cursor: '' }));
  for (const updatedAt of ['0999-01-01T00:00:00.000Z', '2026-02-30T00:00:00.000Z']) {
    assert.throws(() => decodeConversationCursor(encodeConversationCursor({ updatedAt, conversationId: randomUUID() })));
  }
});
test('send without configured provider returns 503 without reserving a turn', async () => {
  const f = fixture(), id = await conversation(f);
  await assert.rejects(f.service.send(alice, id, input()), status('CHAT_PROVIDER_UNAVAILABLE'));
  assert.equal(f.messages.length, 0); assert.equal(f.conversations[0].lastTurnNo, 0);
});
test('HTTP send and retrieval return durable results and pending duplicates return 202', async () => {
  const f = fixture(async () => reply), id = await conversation(f), request = input();
  const app = express(); app.use(express.json());
  app.use('/api/chat', createChatRouter((req: any, _res, next) => { req.user = { uid: 'alice' }; next(); }, f.service));
  const server = createServer(app); await new Promise<void>(done => server.listen(0, '127.0.0.1', done));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/chat/conversations/${id}`;
  const post = (body: unknown) => fetch(base + '/messages', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  try {
    assert.equal((await post(request)).status, 200);
    const retrieved = await fetch(base + '/requests/' + request.requestId);
    assert.equal(retrieved.status, 200);
    const retrievedBody: unknown = await retrieved.json();
    assert.ok(retrievedBody && typeof retrievedBody === 'object' && 'status' in retrievedBody);
    assert.equal(retrievedBody.status, 'completed');
    const next = input(1); await f.service.reserve(alice, id, next);
    assert.equal((await post(next)).status, 202);
    assert.equal((await post({ ...next, message: 'changed' })).status, 409);
    assert.equal((await post({ ...next, requestId: 'invalid' })).status, 400);
  } finally { server.closeAllConnections(); await new Promise<void>((done, reject) => server.close(error => error ? reject(error) : done())); }
});

test('overlapping HTTP-style sends with the same key invoke the fake provider once', async () => {
  let unblock!: (value: unknown) => void, started!: () => void;
  const entered = new Promise<void>(done => { started = done; });
  let calls = 0;
  const f = fixture(async () => { calls++; started(); return new Promise(resolve => { unblock = resolve; }); });
  const id = await conversation(f), request = input();
  const first = f.service.send(alice, id, request);
  await entered;
  assert.equal(f.activeTransactions, 0);
  assert.equal((await f.service.send(alice, id, request)).status, 'pending');
  assert.equal(calls, 1);
  unblock(reply);
  assert.equal((await first).status, 'completed');
});
test('strict stored lease flags, recommendation byte bounds and turn overflow', async () => {
  const f = fixture(), id = await conversation(f), request = input();
  await f.service.reserve(alice, id, request);
  f.conversations[0].expiresAt = null;
  await assert.rejects(f.service.retrieveTurn(alice, id, request.requestId), status('CHAT_DATA_INVALID'));
  const oversized = { gameId: null, title: 'Game', rating: 4, sessionLength: '30 mins',
    platforms: Array.from({ length: 30 }, () => 'é'.repeat(100)),
    matchRationale: 'é'.repeat(4000), description: 'é'.repeat(12000) };
  assert.throws(() => validate(providerReply, { reply: 'hello', recommendations: [oversized] }));
  const other = fixture(), otherId = await conversation(other);
  other.conversations[0].lastTurnNo = 4294967295;
  await assert.rejects(other.service.reserve(alice, otherId, input()), status('STALE_CONVERSATION'));
});
