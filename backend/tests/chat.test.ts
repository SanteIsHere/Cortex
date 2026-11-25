import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import express from 'express';
import type { Pool } from 'mysql2/promise';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { chatService } from '../src/services/chatService';
import { userService } from '../src/services/userService';
import { createChatRouter } from '../src/routes/chatRouter';
import { validate } from '../src/database/validation';
import { chatUuid, chatMessageText, createConversationInput, conversationPageInput,
  messagePageInput, encodeConversationCursor, decodeConversationCursor } from '../src/database/chatValidation';
import type { ConversationDto, ChatMessageDto } from '../src/types/chat';

const id = '123e4567-e89b-42d3-a456-426614174000';
const key = '123e4567-e89b-42d3-a456-426614174001';
const alice = { uid: 'alice', email: 'alice@example.test' };
const bob = { uid: 'bob', email: 'bob@example.test' };
const errorStatus = (status: number) => (error: any) => error.status === status;
import { fixture } from './chatFixture';

test('UUID normalization, strict create input, and message boundaries', () => {
  assert.equal(validate(chatUuid, id.toUpperCase()), id);
  for (const input of ['', 'invalid', id + "' OR 1=1"]) assert.throws(() => validate(chatUuid, input));
  assert.throws(() => validate(createConversationInput, { creationKey: key, owner_user_id: 2 }));
  assert.equal(validate(chatMessageText, '  hello  '), 'hello');
  assert.equal(validate(chatMessageText, 'x'.repeat(4000)).length, 4000);
  for (const input of ['', '  ', 'x'.repeat(4001)]) assert.throws(() => validate(chatMessageText, input));
});
test('pagination rejects coercion tricks, arrays, invalid cursors and unknown fields', () => {
  assert.equal(validate(conversationPageInput, {}).limit, 20);
  for (const limit of ['0', '-1', '1.2', '101', '2junk', ['2']]) assert.throws(() => validate(conversationPageInput, { limit }));
  assert.throws(() => validate(messagePageInput, { limit: '51' }));
  assert.throws(() => validate(messagePageInput, { beforeTurn: '0' }));
  assert.throws(() => validate(conversationPageInput, { owner: 'bob' }));
  const cursor = { updatedAt: '2026-11-04T12:00:00.000Z', conversationId: id };
  assert.deepEqual(decodeConversationCursor(encodeConversationCursor(cursor)), cursor);
  for (const input of ['!', 'e30', 'x'.repeat(513)]) assert.throws(() => decodeConversationCursor(input));
});
test('creation is idempotent per owner and uses transactions', async () => {
  const f = fixture();
  const first = await f.service.create(alice, { creationKey: key });
  const replay = await f.service.create(alice, { creationKey: key.toUpperCase() });
  const other = await f.service.create(bob, { creationKey: key });
  assert.equal(first.created, true); assert.equal(replay.created, false);
  assert.equal(first.conversation.conversationId, replay.conversation.conversationId);
  assert.notEqual(first.conversation.conversationId, other.conversation.conversationId);
  assert.equal(f.conversations.length, 2);
  assert.equal(f.calls.filter(c => c === 'commit').length, 2);
  assert.equal(f.calls.filter(c => c === 'rollback').length, 1);
  assert.equal('owner' in first.conversation, false);
});
test('simultaneous creation-key replays converge in the service fixture', async () => {
  const f = fixture();
  const results = await Promise.all([f.service.create(alice, { creationKey: key }), f.service.create(alice, { creationKey: key })]);
  assert.equal(f.conversations.length, 1);
  assert.equal(results[0].conversation.conversationId, results[1].conversation.conversationId);
  assert.deepEqual(results.map(result => result.created).sort(), [false, true]);
});
test('CRUD isolates owners, including message reads and deletes', async () => {
  const f = fixture(); const { conversation } = await f.service.create(alice, { creationKey: key });
  assert.equal((await f.service.get(alice, conversation.conversationId)).conversationId, conversation.conversationId);
  assert.equal((await f.service.list(bob)).conversations.length, 0);
  await assert.rejects(f.service.get(bob, conversation.conversationId), errorStatus(404));
  await assert.rejects(f.service.messages(bob, conversation.conversationId), errorStatus(404));
  await assert.rejects(f.service.remove(bob, conversation.conversationId), errorStatus(404));
  f.seedTurn(conversation.conversationId, 1);
  await f.service.remove(alice, conversation.conversationId);
  assert.equal(f.messages.length, 0);
  await assert.rejects(f.service.get(alice, conversation.conversationId), errorStatus(404));
  await assert.rejects(f.service.remove(alice, conversation.conversationId), errorStatus(404));
});
test('keyset conversation pagination is stable for equal timestamps', async () => {
  const f = fixture();
  for (let i = 0; i < 3; i++) await f.service.create(alice, { creationKey: key.slice(0, -1) + i });
  const seen = new Set<string>(); let cursor: string | undefined;
  for (let i = 0; i < 3; i++) {
    const page = await f.service.list(alice, { limit: '1', ...(cursor ? { cursor } : {}) });
    assert.equal(page.conversations.length, 1); seen.add(page.conversations[0].conversationId);
    cursor = page.nextCursor || undefined;
    if (i === 2) assert.equal(page.nextCursor, null);
  }
  assert.equal(seen.size, 3);
});
test('message pages preserve pairs, explicit order and exclusive turn cursor', async () => {
  const f = fixture(); const { conversation } = await f.service.create(alice, { creationKey: key });
  assert.deepEqual(await f.service.messages(alice, conversation.conversationId), { messages: [], nextBeforeTurn: null });
  f.seedTurn(conversation.conversationId, 1); f.seedTurn(conversation.conversationId, 3); f.seedTurn(conversation.conversationId, 7);
  const page = await f.service.messages(alice, conversation.conversationId, { limit: '2' });
  assert.deepEqual(page.messages.map(m => [m.turnNo, m.role]), [[3, 'user'], [3, 'assistant'], [7, 'user'], [7, 'assistant']]);
  assert.equal(page.nextBeforeTurn, 3);
  const older = await f.service.messages(alice, conversation.conversationId, { beforeTurn: '3', limit: '2' });
  assert.deepEqual(older.messages.map(m => m.turnNo), [1, 1]); assert.equal(older.nextBeforeTurn, null);
});
test('all service operations reject inactive or absent identities before chat SQL', async () => {
  const f = fixture();
  for (const identity of [{ uid: 'inactive' }, { uid: '' }]) {
    const status = identity.uid ? 403 : 401;
    for (const operation of [() => f.service.create(identity, { creationKey: key }), () => f.service.list(identity),
      () => f.service.get(identity, id), () => f.service.messages(identity, id), () => f.service.remove(identity, id)]) {
      await assert.rejects(operation(), errorStatus(status));
    }
  }
  assert.equal(f.calls.length, 0);
});
test('existing SQL user service rejects inactive Firebase UID', async () => {
  const service = userService({ async query(sql: string, args: unknown[]) {
    assert.match(sql, /BINARY firebase_id/); assert.deepEqual(args, ['inactive', 'inactive']);
    return [[{ user_id: 1, is_active: 0 }]];
  } } as unknown as Pool);
  await assert.rejects(service.ensure('inactive'), errorStatus(403));
});
test('unexpected persistence error rolls back and releases connection', async () => {
  const events: string[] = [];
  const connection = { async beginTransaction() {}, async execute() { throw new Error('offline'); },
    async rollback() { events.push('rollback'); }, async commit() { events.push('commit'); }, release() { events.push('release'); } };
  const service = chatService({ async getConnection() { return connection; }, async query() { return [[]]; } } as unknown as Pool,
    { async find() { return { user_id: 1, is_active: true } as any; } });
  await assert.rejects(service.create(alice, { creationKey: key }), errorStatus(503));
  assert.deepEqual(events, ['rollback', 'release']);
});
test('migration is additive and fresh schema contains identical chat DDL', () => {
  const migration = readFileSync(resolve(__dirname, '../database/migrations/004_chat_history.sql'), 'utf8');
  const schema = readFileSync(resolve(__dirname, '../database/schema.sql'), 'utf8');
  assert.ok(schema.endsWith(migration));
  assert.equal((migration.match(/CREATE TABLE /g) || []).length, 2);
  assert.doesNotMatch(migration, /AUTO_INCREMENT|CHECK\s*\(|DROP TABLE|ALTER TABLE/);
  for (const name of ['fk_chat_conversations_owner', 'fk_chat_messages_conversation', 'uq_chat_messages_turn_role', 'uq_chat_messages_request_role']) assert.ok(migration.includes(name));
});

test('HTTP contracts: authentication, verified ownership, validation, replay and safe errors', async () => {
  const f = fixture(); const app = express(); app.use(express.json());
  app.use('/api/chat', createChatRouter((req: any, res, next) => {
    const token = req.headers.authorization;
    if (!['Bearer alice', 'Bearer bob', 'Bearer inactive'].includes(token)) { res.status(401).json({ error: 'Unauthorized' }); return; }
    req.user = { uid: token.slice(7) }; next();
  }, f.service));
  const server: Server = createServer(app);
  await new Promise<void>(done => server.listen(0, '127.0.0.1', done));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/chat`;
  const request = (path: string, token = 'alice', method = 'GET', body?: unknown) => fetch(base + path, {
    method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  try {
    assert.equal((await fetch(base + '/conversations')).status, 401);
    assert.equal((await request('/conversations', 'invalid')).status, 401);
    assert.equal((await request('/conversations', 'inactive')).status, 403);
    assert.equal((await request('/conversations', 'alice', 'POST', { creationKey: key, uid: 'bob' })).status, 400);
    const created = await request('/conversations', 'alice', 'POST', { creationKey: key });
    assert.equal(created.status, 201);
    const createdBody: unknown = await created.json();
    assert.ok(createdBody && typeof createdBody === 'object' && 'conversation' in createdBody);
    const { conversation } = createdBody;
    assert.ok(conversation && typeof conversation === 'object' && 'conversationId' in conversation && typeof conversation.conversationId === 'string');
    assert.equal((await request('/conversations', 'alice', 'POST', { creationKey: key })).status, 200);
    assert.equal((await request('/conversations?limit=0')).status, 400);
    assert.equal((await request('/conversations?cursor=e30')).status, 400);
    assert.equal((await request('/conversations/not-a-uuid')).status, 400);
    assert.equal((await request(`/conversations/${conversation.conversationId}`, 'bob')).status, 404);
    assert.equal((await request(`/conversations/${conversation.conversationId}/messages`, 'bob')).status, 404);
    assert.deepEqual(await (await request(`/conversations/${conversation.conversationId}/messages`)).json(), { messages: [], nextBeforeTurn: null });
    assert.equal((await request(`/conversations/${conversation.conversationId}`, 'bob', 'DELETE')).status, 404);
    assert.equal((await request(`/conversations/${conversation.conversationId}`, 'alice', 'DELETE')).status, 204);
    assert.equal((await request(`/conversations/${conversation.conversationId}`)).status, 404);
    f.service.list = async () => { throw new Error('private driver details'); };
    const failed = await request('/conversations'); assert.equal(failed.status, 500);
    assert.equal((await failed.text()).includes('private driver details'), false);
  } finally { server.closeAllConnections(); await new Promise<void>((done, reject) => server.close(error => error ? reject(error) : done())); }
});
