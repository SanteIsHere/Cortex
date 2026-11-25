import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PersistentChatController, chatCanSend, type ChatScheduler } from '../src/services/persistentChat';
import { createChatApi, ChatApiError, type ChatApi } from '../src/services/chatApi';
import type { ChatStorage, SavedChatSession } from '../src/services/chatStorage';
import { canSaveRecommendation, chatTitleFromMessage, libraryPayload, persistentMessage } from '../src/services/chatPresentation';
import { chatTokenProvider, type ChatAuthUser } from '../src/services/chatIdentity';
import { sendGuestChat } from '../src/services/guestChat';
import type { ChatTurn, Conversation, PersistentMessage, SendChatInput } from '../src/types/chat';
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const time = '2026-11-04T12:00:00.000Z';
const card = { gameId: null, external_api_id: '3498', title: 'Test Game', rating: null, sessionLength: null,
  platforms: ['PC'], matchRationale: null, difficulty: null };
const conversation = (n = 1, lastTurnNo = 0, processing = false): Conversation => ({ conversationId: id(n), title: 'New conversation',
  status: 'active', lastTurnNo, processing, createdAt: time, updatedAt: time });
function turn(status: ChatTurn['status'] = 'completed', requestId = id(90), n = 1, conversationId = id(1)): ChatTurn {
  const message = (role: 'user' | 'assistant'): PersistentMessage => ({ messageId: id(n * 10 + (role === 'user' ? 1 : 2)),
    conversationId, requestId, turnNo: n, role, status: role === 'user' ? 'completed' : status,
    content: role === 'user' ? 'Something for Steam Deck' : status === 'completed' ? 'Try this game.' : null,
    recommendations: role === 'assistant' && status === 'completed' ? [{ ...card, platforms: [...card.platforms] }] : [],
    errorCode: role === 'assistant' && status === 'failed' ? 'PROVIDER_FAILED' : null,
    createdAt: time, completedAt: role === 'user' || status !== 'pending' ? time : null });
  return { conversationId, requestId, turnNo: n, status, messages: [message('user'), message('assistant')] };
}
class Storage implements ChatStorage {
  data = new Map<string, SavedChatSession>();
  read(uid: string) { return this.data.get(uid) ?? { activeId: null, pending: {}, creationKey: null }; }
  write(uid: string, data: SavedChatSession) { this.data.set(uid, structuredClone(data)); }
}
class Clock implements ChatScheduler {
  callbacks = new Map<number, () => void>(); sequence = 0; delays: number[] = [];
  set(callback: () => void, ms: number) { this.delays.push(ms); this.callbacks.set(++this.sequence, callback); return this.sequence; }
  clear(handle: unknown) { this.callbacks.delete(handle as number); }
  async tick() { const entry = this.callbacks.entries().next().value; if (entry) { this.callbacks.delete(entry[0]); entry[1](); await flush(); } }
}
const flush = () => new Promise<void>(resolve => setImmediate(resolve));
function deferred<T>() { let resolve!: (value: T) => void; const promise = new Promise<T>(r => { resolve = r; }); return { promise, resolve }; }
function fixture(overrides: Partial<ChatApi> = {}, storage = new Storage(), uid = 'alice') {
  const calls: { operation: string; args: unknown[] }[] = [];
  const api: ChatApi = {
    async list() { return { conversations: [conversation()], nextCursor: null }; },
    async create() { return conversation(); }, async get() { return conversation(); },
    async messages() { return { messages: [], nextBeforeTurn: null }; },
    async send(_id, input) { return turn('completed', input.requestId); },
    async turn(_id, requestId) { return turn('pending', requestId); },
    async retry(_id, requestId) { return turn('completed', requestId); }, async remove() {}, async removeAll() {}, ...overrides,
  };
  for (const key of Object.keys(api) as (keyof ChatApi)[]) {
    const original = api[key] as (...args: unknown[]) => Promise<unknown>;
    (api as any)[key] = (...args: unknown[]) => { calls.push({ operation: key, args }); return original(...args); };
  }
  const clock = new Clock(); let sequence = 100;
  const controller = new PersistentChatController(uid, api, storage, clock, () => id(sequence++));
  return { controller, calls, clock, storage };
}
test('refresh and reopen restore server messages in explicit turn/role order and keep nullable snapshots', async () => {
  const stored = turn(); const storage = new Storage();
  storage.write('alice', { activeId: id(1), pending: {}, creationKey: null });
  const f = fixture({ get: async () => conversation(1, 1), messages: async () => ({ messages: [...stored.messages].reverse(), nextBeforeTurn: null }) }, storage);
  await f.controller.start();
  assert.deepEqual(f.controller.getSnapshot().messages.map(m => m.role), ['user', 'assistant']);
  const rendered = persistentMessage(f.controller.getSnapshot().messages[1]);
  assert.equal(rendered.recommendations?.length, 1);
  assert.equal(rendered.recommendations?.[0].rating, null); assert.equal(rendered.recommendations?.[0].gameId, null);
  f.controller.pause(); await f.controller.start(); assert.equal(f.controller.getSnapshot().messages.length, 2);
  assert.equal(f.calls.filter(c => c.operation === 'send').length, 0);
});
test('restoration without browser storage selects latest server conversation', async () => {
  const f = fixture(); await f.controller.start(); assert.equal(f.controller.getSnapshot().active?.conversationId, id(1));
});
test('switching conversations fences slow responses even when transport ignores abort', async () => {
  const slow = deferred<Conversation>(); const f = fixture({ get: async n => n === id(2) ? slow.promise : conversation(Number(n.slice(-1))),
    messages: async () => ({ messages: [], nextBeforeTurn: null }) });
  await f.controller.start(); const opening = f.controller.open(id(2)); await f.controller.open(id(3));
  slow.resolve(conversation(2)); await opening;
  assert.equal(f.controller.getSnapshot().active?.conversationId, id(3));
});
test('new conversation creation reuses creationKey after persistence uncertainty', async () => {
  let attempt = 0;
  const f = fixture({ list: async () => ({ conversations: [], nextCursor: null }),
    create: async () => { if (++attempt === 1) throw new ChatApiError(503, 'CHAT_PERSISTENCE_UNCERTAIN', 'uncertain'); return conversation(); } });
  await f.controller.start();
  assert.equal(await f.controller.send('first try', null), false);
  assert.equal(await f.controller.send('second try', null), true);
  const keys = f.calls.filter(c => c.operation === 'create').map(c => c.args[0]); assert.equal(keys.length, 2); assert.equal(keys[0], keys[1]);
  assert.equal(f.storage.read('alice').creationKey, null);
});
test('a blank draft is sendable and New Chat creates nothing until the first message', async () => {
  const f = fixture({ list: async () => ({ conversations: [], nextCursor: null }) });
  await f.controller.start();
  assert.equal(f.controller.getSnapshot().active, null); assert.equal(chatCanSend(f.controller.getSnapshot()), true);
  f.controller.newChat();
  assert.equal(f.calls.filter(c => c.operation === 'create').length, 0);
  assert.equal(await f.controller.send('hello', 'Casual'), true);
  assert.equal(f.calls.filter(c => c.operation === 'create').length, 1);
  assert.equal(f.controller.getSnapshot().active?.conversationId, id(1));
});
test('load failures are reported as a load problem, not a request problem', async () => {
  const f = fixture({ list: async () => { throw new ChatApiError(503, 'CHAT_PERSISTENCE_UNCERTAIN', 'uncertain'); } });
  await f.controller.start();
  assert.equal(f.controller.getSnapshot().error, 'Saved chats could not be loaded right now.');
  assert.equal(chatCanSend(f.controller.getSnapshot()), false);
});
test('send uses stable requestId/expected turn and prevents duplicate sends while active', async () => {
  const response = deferred<ChatTurn>(); const f = fixture({ get: async () => conversation(1, 3), messages: async () => ({ messages: turn('completed', id(93), 3).messages, nextBeforeTurn: null }), send: async () => response.promise });
  await f.controller.start(); const sending = f.controller.send('hello', 'Steam Deck');
  assert.equal(await f.controller.send('duplicate', null), false); assert.equal(chatCanSend(f.controller.getSnapshot()), false);
  const input = f.calls.find(c => c.operation === 'send')!.args[1] as SendChatInput;
  assert.equal(input.expectedLastTurnNo, 3); assert.equal(input.filter, 'Steam Deck');
  response.resolve(turn('completed', input.requestId, 4)); await sending;
  assert.equal(f.controller.getSnapshot().messages.length, 4); assert.equal(f.controller.getSnapshot().pending, null);
});
test('filtered pending request recovers after refresh via server request only, without client filter or duplicate messages', async () => {
  const storage = new Storage(); let reserved: SendChatInput | undefined; let final: ChatTurn | undefined;
  const first = fixture({ send: async (_id, input) => { reserved = input; return turn('pending', input.requestId); } }, storage);
  await first.controller.start(); await first.controller.send('Something for Steam Deck', 'Steam Deck'); first.controller.dispose();
  // Only durable owner-scoped server records survive. Original browser payload is discarded.
  const requestId = reserved!.requestId;
  const restored = fixture({ get: async () => conversation(1, 1, true),
    messages: async () => ({ messages: turn('pending', requestId).messages, nextBeforeTurn: null }),
    turn: async () => final ?? turn('pending', requestId),
    retry: async (...args) => { assert.equal(args.length, 3); final = turn('completed', requestId); return final; },
  }, storage);
  await restored.controller.start(); await restored.controller.retry();
  assert.equal(restored.calls.filter(c => c.operation === 'send').length, 0);
  assert.equal(restored.calls.find(c => c.operation === 'retry')!.args[1], requestId);
  assert.equal(restored.controller.getSnapshot().messages.length, 2);
  assert.equal(restored.controller.getSnapshot().pending, null); assert.equal(reserved!.filter, 'Steam Deck');
  // Lease expiry/hash preservation are server responsibilities; this fixture models the response contract only.
});
test('202 polling is bounded, read-only, and pauses cleanly on close', async () => {
  const f = fixture({ send: async (_id, input) => turn('pending', input.requestId) });
  await f.controller.start(); await f.controller.send('hello', null);
  for (let n = 0; n < 10; n++) await f.clock.tick();
  assert.equal(f.calls.filter(c => c.operation === 'turn').length, 6); assert.equal(f.calls.filter(c => c.operation === 'retry').length, 0);
  assert.deepEqual(f.clock.delays, [1000, 2000, 4000, 8000, 10000, 10000]);
  assert.match(f.controller.getSnapshot().error!, /request ID is preserved/);
  f.controller.pause(); assert.equal(f.clock.callbacks.size, 0);
});
test('failed 200 envelope remains failed, completed replay skips retry/provider endpoint', async () => {
  let current = turn('failed'); const f = fixture({ get: async () => conversation(1, 1),
    messages: async () => ({ messages: current.messages, nextBeforeTurn: null }), turn: async () => current });
  await f.controller.start(); assert.equal(f.controller.getSnapshot().pending?.status, 'failed'); assert.equal(chatCanSend(f.controller.getSnapshot()), true);
  current = turn('completed'); await f.controller.retry();
  assert.equal(f.controller.getSnapshot().pending, null); assert.equal(f.calls.filter(c => c.operation === 'retry').length, 0);
});
test('failed retry uses original request ID and exhausted request cannot be retried', async () => {
  const failed = turn('failed'); const f = fixture({ get: async () => conversation(1, 1), messages: async () => ({ messages: failed.messages, nextBeforeTurn: null }) });
  await f.controller.start(); await f.controller.retry();
  assert.equal(f.calls.find(c => c.operation === 'retry')!.args[1], failed.requestId);
  failed.messages[1].errorCode = 'RETRY_LIMIT_REACHED';
  const exhausted = fixture({ get: async () => conversation(1, 1), messages: async () => ({ messages: failed.messages, nextBeforeTurn: null }) });
  await exhausted.controller.start(); await exhausted.controller.retry(); assert.equal(exhausted.calls.filter(c => c.operation === 'retry').length, 0);
  assert.equal(chatCanSend(exhausted.controller.getSnapshot()), true);
});
test('503 send uncertainty keeps original ID and reconciles completed response', async () => {
  const f = fixture({ send: async () => { throw new ChatApiError(503, 'CHAT_PERSISTENCE_UNCERTAIN', 'uncertain'); }, turn: async (_id, req) => turn('completed', req) });
  await f.controller.start(); await f.controller.send('hello', 'Casual');
  const requestId = f.controller.getSnapshot().pending!.requestId;
  assert.equal(f.storage.read('alice').pending[id(1)], requestId);
  await f.clock.tick(); assert.equal(f.controller.getSnapshot().pending, null);
  assert.equal(f.calls.filter(c => c.operation === 'send').length, 1);
});
test('uncertain unreserved request resends immutable in-memory payload only after 404', async () => {
  let count = 0; const f = fixture({ send: async (_id, input) => { if (++count === 1) throw new Error('network'); return turn('completed', input.requestId); },
    turn: async () => { throw new ChatApiError(404, 'REQUEST_NOT_FOUND', 'missing'); } });
  await f.controller.start(); await f.controller.send('hello', 'Casual'); await f.controller.retry();
  const sends = f.calls.filter(c => c.operation === 'send'); assert.deepEqual(sends[0].args[1], sends[1].args[1]);
  assert.equal(f.calls.filter(c => c.operation === 'retry').length, 0);
});
test('409 concurrent-send conflict reloads durable server state and clears rejected optimistic request', async () => {
  const f = fixture({ send: async () => { throw new ChatApiError(409, 'STALE_TURN', 'stale'); } });
  await f.controller.start(); await f.controller.send('stale', null);
  assert.equal(f.controller.getSnapshot().messages.length, 0); assert.equal(f.controller.getSnapshot().pending, null);
  assert.equal(chatCanSend(f.controller.getSnapshot()), true);
});
test('401/403 disable saved chat without calling guest endpoints', async () => {
  for (const status of [401, 403]) {
    const f = fixture({ list: async () => { throw new ChatApiError(status, 'DENIED', 'denied'); } });
    await f.controller.start(); assert.equal(f.controller.getSnapshot().fatal, true); assert.equal(f.controller.getSnapshot().accountVerified, false);
    assert.equal(await f.controller.send('hello', null), false); assert.deepEqual(f.calls.map(c => c.operation), ['list']);
  }
});
test('message and conversation pagination merge duplicates in stable explicit order', async () => {
  const latest = turn('completed', id(92), 2), old = turn();
  const f = fixture({ get: async () => conversation(1, 2),
    list: async (_signal, cursor) => ({ conversations: cursor ? [conversation(), conversation(2)] : [conversation()], nextCursor: cursor ? null : 'cursor' }),
    messages: async (_id, _signal, before) => ({ messages: before ? [...old.messages, ...latest.messages] : latest.messages, nextBeforeTurn: before ? null : 2 }),
  });
  await f.controller.start(); await f.controller.olderMessages(); await f.controller.moreConversations();
  assert.deepEqual(f.controller.getSnapshot().messages.map(m => m.turnNo), [1, 1, 2, 2]);
  assert.equal(f.controller.getSnapshot().conversations.length, 2);
});
test('conversation deletion clears active messages and request hints', async () => {
  const f = fixture(); await f.controller.start(); await f.controller.deleteActive();
  assert.equal(f.controller.getSnapshot().active, null); assert.equal(f.storage.read('alice').activeId, null);
  assert.equal(f.calls.filter(c => c.operation === 'remove').length, 1);
});
test('logout/account switch discards in-memory state and late old-account responses', async () => {
  const slow = deferred<ChatTurn>(); const storage = new Storage(); const alice = fixture({ send: async () => slow.promise }, storage);
  await alice.controller.start(); const sending = alice.controller.send('private', null);
  alice.controller.dispose(); const bob = fixture({ list: async () => ({ conversations: [], nextCursor: null }) }, storage, 'bob'); await bob.controller.start();
  slow.resolve(turn('completed', id(100))); await sending;
  assert.equal(alice.controller.getSnapshot().messages.length, 0); assert.equal(bob.controller.getSnapshot().messages.length, 0);
  assert.equal(bob.controller.getSnapshot().active, null); assert.equal(storage.read('bob').activeId, null);
});
test('stale in-flight polling cannot replace a completed manual recovery result', async () => {
  const oldPoll = deferred<ChatTurn>(); let reads = 0;
  const f = fixture({ send: async (_id, input) => turn('pending', input.requestId),
    turn: async (_id, requestId) => ++reads === 1 ? oldPoll.promise : turn('pending', requestId) });
  await f.controller.start(); await f.controller.send('hello', null); await f.clock.tick();
  await f.controller.retry(); oldPoll.resolve(turn('pending', id(100))); await flush();
  assert.equal(f.controller.getSnapshot().pending, null); assert.equal(f.controller.getSnapshot().messages[1].status, 'completed');
});
test('nullable recommendation renders faithfully and Library gating requires external RAWG ID', () => {
  assert.equal(persistentMessage(turn().messages[1]).recommendations?.[0].rating, null);
  assert.equal(canSaveRecommendation({ ...card, external_api_id: null, gameId: 3498 }), false);
  for (const invalid of ['', '-1', '0', '12bad', '1'.repeat(101)]) assert.equal(canSaveRecommendation({ ...card, external_api_id: invalid }), false);
  assert.equal(canSaveRecommendation(card), true);
  const payload = libraryPayload(card); assert.equal(payload.game.id, '3498'); assert.equal(payload.game.difficulty, null);
  assert.equal(payload.game.description_raw, null); assert.deepEqual(payload.game.genres, []);
  assert.throws(() => libraryPayload({ ...card, external_api_id: null }));
});
test('API maps 202/200 envelope, refreshes tokens on 401, and retries with no payload', async () => {
  const tokens: boolean[] = [], requests: { url: string; init: RequestInit }[] = [];
  const api = createChatApi('https://mock.invalid/api', async force => { tokens.push(!!force); return force ? 'fresh' : 'current'; }, (async (url, init) => {
    requests.push({ url: String(url), init: init! });
    if (requests.length === 1) return new Response(JSON.stringify({ error: 'expired', code: 'UNAUTHORIZED' }), { status: 401 });
    return new Response(JSON.stringify(turn(requests.length === 2 ? 'pending' : 'completed')), { status: requests.length === 2 ? 202 : 200 });
  }) as typeof fetch);
  const signal = new AbortController().signal;
  assert.equal((await api.retry(id(1), id(90), signal)).status, 'pending');
  assert.deepEqual(tokens, [false, true]); assert.equal(requests[1].init.body, undefined);
  assert.equal((requests[1].init.headers as any).Authorization, 'Bearer fresh');
  assert.equal((await api.turn(id(1), id(90), signal)).status, 'completed'); assert.deepEqual(tokens, [false, true, false]);
});
test('API keeps sanitized persistence/account error statuses without guest fallback', async () => {
  for (const status of [403, 409, 503]) {
    const api = createChatApi('https://mock.invalid/api', async () => 'fake', (async () => new Response(JSON.stringify({ error: 'Safe error', code: 'CHAT_PERSISTENCE_UNCERTAIN' }), { status })) as typeof fetch);
    await assert.rejects(api.list(new AbortController().signal), error => error instanceof ChatApiError && error.status === status);
  }
});
test('UID-bound token getter rejects logout/account switch before or during token refresh', async () => {
  const pending = deferred<string>(); let user: ChatAuthUser | null = { uid: 'alice', getIdToken: async () => pending.promise };
  const getter = chatTokenProvider('alice', () => user); const request = getter();
  user = { uid: 'bob', getIdToken: async () => 'bob-token' }; pending.resolve('alice-token');
  await assert.rejects(request, ChatApiError); await assert.rejects(getter(), ChatApiError);
  user = null; await assert.rejects(getter(), ChatApiError);
});
test('guest remains ephemeral on original endpoint without tokens or persistent API calls', async () => {
  const calls: { url: string; init: RequestInit }[] = [];
  const response = await sendGuestChat('https://mock.invalid/api', 'hello', 'Casual', new AbortController().signal, (async (url, init) => {
    calls.push({ url: String(url), init: init! }); return new Response(JSON.stringify({ reply: 'Guest reply', recommendations: [card, { ...card, title: 'Second', rankPosition: 2 }] }));
  }) as typeof fetch);
  assert.equal(calls.length, 1); assert.equal(calls[0].url, 'https://mock.invalid/api/recommendations/chat');
  assert.equal((calls[0].init.headers as any).Authorization, undefined);
  assert.deepEqual(JSON.parse(String(calls[0].init.body)), { message: 'hello', filter: 'Casual' });
  assert.equal(response.text, 'Guest reply'); assert.equal(response.recommendations?.length, 2);
  assert.equal(response.recommendations?.[0].rating, null); assert.equal(response.recommendations?.[1].rankPosition, 2);
});

test('completion between metadata and message GETs does not leave input permanently blocked', async () => {
  const f = fixture({ get: async () => conversation(1, 1, true), messages: async () => ({ messages: turn().messages, nextBeforeTurn: null }) });
  await f.controller.start(); assert.equal(f.controller.getSnapshot().active?.processing, false);
  assert.equal(chatCanSend(f.controller.getSnapshot()), true);
});
test('inconsistent restoration snapshot is re-read once and settles on the newest turn', async () => {
  let reads = 0;
  const f = fixture({ get: async () => conversation(1, ++reads === 1 ? 0 : 1), messages: async () => ({ messages: turn().messages, nextBeforeTurn: null }) });
  await f.controller.start(); assert.equal(reads, 2); assert.equal(f.controller.getSnapshot().active?.lastTurnNo, 1);
});
test('persistently changing restoration snapshots stop after bounded re-read with a retryable error', async () => {
  const f = fixture({ get: async () => conversation(1, 2), messages: async () => ({ messages: turn().messages, nextBeforeTurn: null }) });
  await f.controller.start(); assert.equal(f.calls.filter(c => c.operation === 'get').length, 2);
  assert.equal(f.controller.getSnapshot().active, null); assert.equal(f.controller.getSnapshot().loading, false);
  assert.equal(f.controller.getSnapshot().fatal, false); assert.ok(f.controller.getSnapshot().error);
});
test('uncertainty after retry preserves ID and never silently creates another request', async () => {
  const pending = turn('pending');
  const f = fixture({ get: async () => conversation(1, 1, true), messages: async () => ({ messages: pending.messages, nextBeforeTurn: null }),
    retry: async () => { throw new ChatApiError(503, 'CHAT_PERSISTENCE_UNCERTAIN', 'uncertain'); } });
  await f.controller.start(); await f.controller.retry(); assert.equal(f.controller.getSnapshot().pending?.requestId, pending.requestId);
  assert.match(f.controller.getSnapshot().error!, /could not confirm/); assert.equal(f.calls.filter(c => c.operation === 'send').length, 0);
});
test('API rejects malformed, duplicate-role and mismatched-owner-conversation payloads safely', async () => {
  const bad = turn(); bad.messages[1].role = 'user';
  const unsafe = turn(); (unsafe.messages[1].recommendations[0] as any).description = { injected: true };
  const tooMany = turn(); tooMany.messages[1].recommendations = Array.from({length:11},()=>card);
  const badRank = turn(); (badRank.messages[1].recommendations[0] as any).rankPosition = 11;
  const legacy = turn(); (legacy.messages[1] as any).recommendation = card; delete (legacy.messages[1] as any).recommendations;
  for (const payload of [bad, unsafe, tooMany, badRank, legacy, turn('completed', id(90), 1, id(2))]) {
    const api = createChatApi('https://mock.invalid/api', async () => 'fake', (async () => new Response(JSON.stringify(payload))) as typeof fetch);
    await assert.rejects(api.turn(id(1), id(90), new AbortController().signal), e => e instanceof ChatApiError && e.code === 'INVALID_RESPONSE');
  }
});
test('historical oversized optional cover remains on card but does not invalidate Library save', () => {
  const coverUrl = 'https://mock.invalid/' + 'x'.repeat(600);
  const original = { ...card, coverUrl }; const payload = libraryPayload(original);
  assert.equal(payload.game.background_image, null); assert.equal(payload.game.cover_image_url, null);
  assert.equal(payload.game.id, '3498'); assert.equal(original.coverUrl, coverUrl);
});
test('deleted saved conversation falls back to a current owner conversation', async () => {
  const storage = new Storage(); storage.write('alice', { activeId: id(2), pending: {}, creationKey: null });
  const f = fixture({ get: async key => { if (key === id(2)) throw new ChatApiError(404, 'CONVERSATION_NOT_FOUND', 'missing'); return conversation(); } }, storage);
  await f.controller.start(); assert.equal(f.controller.getSnapshot().active?.conversationId, id(1));
});

test('Library lookup gate becomes verified only after authenticated chat succeeds', async () => {
  const response = deferred<{ conversations: Conversation[]; nextCursor: null }>();
  const f = fixture({ list: async () => response.promise }); const loading = f.controller.start();
  assert.equal(f.controller.getSnapshot().accountVerified, false);
  response.resolve({ conversations: [], nextCursor: null }); await loading;
  assert.equal(f.controller.getSnapshot().accountVerified, true);
});

test('503 after retrying a failed turn locks new sends until the server outcome is reconciled', async () => {
  const failed = turn('failed');
  const f = fixture({ get: async () => conversation(1, 1), messages: async () => ({ messages: failed.messages, nextBeforeTurn: null }),
    turn: async () => failed, retry: async () => { throw new ChatApiError(503, 'CHAT_PERSISTENCE_UNCERTAIN', 'uncertain'); } });
  await f.controller.start(); await f.controller.retry();
  assert.equal(f.controller.getSnapshot().pending?.status, 'uncertain'); assert.equal(chatCanSend(f.controller.getSnapshot()), false);
  assert.equal(f.storage.read('alice').pending[id(1)], failed.requestId); assert.equal(f.clock.callbacks.size, 1);
});

// Stage 5.1 regression coverage: these exercise real helpers/controllers, not a mounted RN renderer.
import { synchronizeLogin, chatMayStart } from '../src/services/chatLogin';
import { createGuestSaveIntent, bindGuestSaveIntent, guestSaveForOwner } from '../src/services/guestSaveIntent';
import { confirmGuestLibrarySave } from '../src/services/guestLibrarySave';
import { chatDifficultyLabel } from '../src/services/chatPresentation';
import { ChatScrollPolicy } from '../src/services/chatScroll';

test('same-UID successful explicit login can restart a controller stopped by account authentication error', async () => {
  let synchronized = false; const f = fixture({ list: async () => {
    if (!synchronized) throw new ChatApiError(403, 'CHAT_ACCOUNT_REQUIRED', 'account unavailable');
    return { conversations: [], nextCursor: null };
  } });
  await f.controller.start(); assert.equal(f.controller.getSnapshot().fatal, true);
  f.controller.pause();
  await synchronizeLogin(async () => { synchronized = true; }, () => true, () => {});
  await f.controller.start();
  assert.equal(f.controller.getSnapshot().fatal, false); assert.equal(f.controller.getSnapshot().accountVerified, true);
});
test('first login waits for SQL sync completion even when Firebase UID becomes available earlier', async () => {
  const sync = deferred<string>(); let loginInProgress = true; let complete = false;
  const f = fixture();
  const login = synchronizeLogin(() => sync.promise, () => true, () => { complete = true; });
  assert.equal(chatMayStart(true, true, loginInProgress), false); assert.equal(f.calls.length, 0);
  sync.resolve('synced'); await login; loginInProgress = false;
  if (chatMayStart(true, true, loginInProgress)) await f.controller.start();
  assert.equal(complete, true); assert.equal(f.calls.filter(call => call.operation === 'list').length, 1);
});
test('failed SQL synchronization never calls login completion or provisions from the chat controller', async () => {
  let completed = false;
  await assert.rejects(synchronizeLogin(async () => { throw new Error('sync unavailable'); }, () => true, () => { completed = true; }));
  assert.equal(completed, false);
  const f = fixture({ list: async () => { throw new ChatApiError(403, 'CHAT_ACCOUNT_REQUIRED', 'missing'); } });
  await f.controller.start(); assert.deepEqual(f.calls.map(call => call.operation), ['list']);
});
test('SQL synchronization result from a replaced account is never published as successful login', async () => {
  const sync = deferred<string>(); let current = true, completed = false;
  const login = synchronizeLogin(() => sync.promise, () => current, () => { completed = true; });
  current = false; sync.resolve('alice'); await assert.rejects(login, /account changed/); assert.equal(completed, false);
});
test('chat readiness keeps restored auth and explicit in-progress login distinct from signed-out guest mode', () => {
  assert.equal(chatMayStart(true, false, false), false); assert.equal(chatMayStart(true, true, true), false);
  assert.equal(chatMayStart(false, true, false), false); assert.equal(chatMayStart(true, true, false), true);
});
test('Variable difficulty stays Variable; Easy Medium Hard retain existing labels and missing stays absent', () => {
  assert.equal(chatDifficultyLabel('Variable', 'Medium'), 'Variable');
  for (const value of ['Easy', 'Medium', 'Hard']) assert.equal(chatDifficultyLabel(value, value), value);
  assert.equal(chatDifficultyLabel(null, 'Medium'), null); assert.equal(chatDifficultyLabel(undefined, 'Medium'), null);
});
test('guest Save retains only a copied selected card and binds it to one authenticated account', () => {
  const original = { ...card, platforms: ['PC'] }; const intent = createGuestSaveIntent(original, id(110));
  original.platforms.push('Changed'); assert.deepEqual(intent.card.platforms, ['PC']);
  assert.deepEqual(Object.keys(intent).sort(), ['card', 'id', 'ownerUid']);
  assert.equal(guestSaveForOwner(intent, 'alice'), null);
  const bound = bindGuestSaveIntent(intent, 'alice')!;
  assert.equal(guestSaveForOwner(bound, 'alice')?.card.external_api_id, '3498');
  assert.equal(guestSaveForOwner(bound, 'bob'), null); assert.equal(bindGuestSaveIntent(bound, 'bob'), null);
  assert.equal(guestSaveForOwner(bound, null), null);
});
test('login binding alone performs no Library calls; explicit confirmation saves with correct external ID', async () => {
  const calls: { method: string; body?: BodyInit | null }[] = [];
  const intent = bindGuestSaveIntent(createGuestSaveIntent(card, id(110)), 'alice')!;
  const fetcher = (async (_url, init) => {
    calls.push({ method: init?.method ?? 'GET', body: init?.body });
    return new Response(JSON.stringify(init?.method === 'POST' ? { game_id: 42 } : { library: [] }));
  }) as typeof fetch;
  assert.equal(calls.length, 0);
  const result = await confirmGuestLibrarySave(intent, 'alice', 'https://mock.invalid/api', async () => 'fake-token', () => true, fetcher);
  assert.deepEqual(calls.map(call => call.method), ['GET', 'POST']);
  assert.equal(JSON.parse(String(calls[1].body)).game.id, '3498'); assert.equal(result.gameId, 42);
});
test('confirming guest Save never removes or changes an already-saved Library entry', async () => {
  const calls: string[] = [], intent = bindGuestSaveIntent(createGuestSaveIntent(card, id(110)), 'alice')!;
  const result = await confirmGuestLibrarySave(intent, 'alice', 'https://mock.invalid/api', async () => 'fake', () => true, (async (_url, init) => {
    calls.push(init?.method ?? 'GET'); return new Response(JSON.stringify({ library: [{ external_api_id: '3498', game_id: 42, status: 'playing' }] }));
  }) as typeof fetch);
  assert.equal(result.alreadySaved, true); assert.deepEqual(calls, ['GET']);
});
test('guest Save confirmation rejects another account before any Library request', async () => {
  const intent = bindGuestSaveIntent(createGuestSaveIntent(card, id(110)), 'alice')!;
  let calls = 0;
  await assert.rejects(confirmGuestLibrarySave(intent, 'bob', 'https://mock.invalid/api', async () => 'fake', () => true,
    (async () => { calls++; return new Response('{}'); }) as typeof fetch));
  assert.equal(calls, 0);
});
test('account switch while checking Library prevents guest Save POST and success publication', async () => {
  const response = deferred<Response>(), intent = bindGuestSaveIntent(createGuestSaveIntent(card, id(110)), 'alice')!;
  let current = true, calls = 0;
  const saving = confirmGuestLibrarySave(intent, 'alice', 'https://mock.invalid/api', async () => 'fake', () => current,
    (async () => { calls++; return response.promise; }) as typeof fetch);
  await flush(); current = false; response.resolve(new Response(JSON.stringify({ library: [] })));
  await assert.rejects(saving, /Account changed/); assert.equal(calls, 1);
});
test('failed guest Save can be explicitly resumed without treating a failed response as success', async () => {
  const intent = bindGuestSaveIntent(createGuestSaveIntent(card, id(110)), 'alice')!;
  const failed = (async () => new Response('{}', { status: 503 })) as typeof fetch;
  await assert.rejects(confirmGuestLibrarySave(intent, 'alice', 'https://mock.invalid/api', async () => 'fake', () => true, failed));
  const result = await confirmGuestLibrarySave(intent, 'alice', 'https://mock.invalid/api', async () => 'fake', () => true,
    (async (_url, init) => new Response(JSON.stringify(init?.method === 'POST' ? { game_id: 42 } : { library: [] }))) as typeof fetch);
  assert.equal(result.gameId, 42);
});
const renderTurn = (n: number) => turn('completed', id(90 + n), n).messages.map(persistentMessage);
test('initial restoration scrolls to latest exchange regardless of remaining history cursor', () => {
  const policy = new ChatScrollPolicy(); policy.update('conversation', renderTurn(21));
  assert.deepEqual(policy.onSize(1500), { kind: 'bottom' });
});
test('pagination preserves viewport including the final older page without scrolling to bottom', () => {
  const policy = new ChatScrollPolicy(); const latest = renderTurn(3);
  policy.update('conversation', latest); policy.onSize(1000); policy.onScroll(200);
  policy.beginPrepend(); policy.update('conversation', [...renderTurn(2), ...latest]);
  assert.deepEqual(policy.onSize(1500), { kind: 'offset', offset: 700 });
  policy.onScroll(700); policy.beginPrepend(); policy.update('conversation', [...renderTurn(1), ...renderTurn(2), ...latest]);
  // Includes removal of the final Load earlier header in the total measured delta.
  assert.deepEqual(policy.onSize(1900), { kind: 'offset', offset: 1100 });
  assert.equal(policy.onSize(1900), null);
});
test('new user message and completed assistant response scroll to the latest exchange', () => {
  const policy = new ChatScrollPolicy(); const history = renderTurn(1);
  policy.update('conversation', history); policy.onSize(1000); policy.onScroll(200, 400);
  const pending = turn('pending', id(92), 2).messages.map(persistentMessage);
  policy.update('conversation', [...history, ...pending]); assert.deepEqual(policy.onSize(1200), { kind: 'bottom' });
  const done = renderTurn(2); policy.update('conversation', [...history, ...done]);
  assert.deepEqual(policy.onSize(1400), { kind: 'bottom' });
});
test('switching conversations resets scroll geometry and failed pagination does not jump', () => {
  const policy = new ChatScrollPolicy(); policy.update('alice-chat-1', renderTurn(1)); policy.onSize(1000); policy.onScroll(200);
  policy.beginPrepend(); policy.cancelPrepend(); assert.equal(policy.onSize(1000), null);
  policy.update('alice-chat-2', renderTurn(2)); assert.deepEqual(policy.onSize(500), { kind: 'bottom' });
});

test('stale login attempt cannot initiate SQL sync after its account has changed', async () => {
  let calls = 0;
  await assert.rejects(synchronizeLogin(async () => { calls++; }, () => false, () => {}), /account changed/);
  assert.equal(calls, 0);
});
test('pending reply completion during older-page fetch does not force a bottom jump', () => {
  const policy = new ChatScrollPolicy(); const pending = turn('pending', id(93), 3).messages.map(persistentMessage);
  policy.update('conversation', pending); policy.onSize(1000); policy.onScroll(200, 400); policy.beginPrepend();
  const completed = renderTurn(3); policy.update('conversation', completed);
  assert.equal(policy.onSize(1200), null);
  policy.onScroll(250); policy.update('conversation', [...renderTurn(2), ...completed]);
  assert.deepEqual(policy.onSize(1600), { kind: 'offset', offset: 650 });
});

// Stage 6A: fake clocks/transports only; no Firebase, network or SQL calls.
import { boundedRequest, RequestInterrupted, RequestScope, REQUEST_TIMEOUT_MS } from '../src/services/boundedRequest';
const interruptedBy = (kind: 'timeout' | 'cancelled') => (error: unknown) => error instanceof RequestInterrupted && error.kind === kind;
test('SQL synchronization has a hard 30-second bound even when transport ignores abort', async () => {
  const clock = new Clock(), late = deferred<string>(); let calls = 0, completed = 0, signal!: AbortSignal;
  const sync = synchronizeLogin(s => { calls++; signal = s; return late.promise; }, () => true, () => { completed++; }, { clock });
  const rejected = assert.rejects(sync, interruptedBy('timeout')); await flush();
  assert.deepEqual(clock.delays, [REQUEST_TIMEOUT_MS]); await clock.tick(); await rejected;
  assert.equal(signal.aborted, true); assert.equal(calls, 1); assert.equal(completed, 0); assert.equal(clock.callbacks.size, 0);
  late.resolve('late server commit'); await flush(); assert.equal(completed, 0);
});
test('Cancel releases stalled SQL sync and suppresses late success without retry', async () => {
  const clock = new Clock(), abort = new AbortController(), late = deferred<string>(); let completed = 0;
  const sync = synchronizeLogin(() => late.promise, () => true, () => { completed++; }, { signal: abort.signal, clock });
  const rejected = assert.rejects(sync, interruptedBy('cancelled')); await flush(); abort.abort(); await rejected;
  assert.equal(clock.callbacks.size, 0); late.resolve('ignored'); await flush(); assert.equal(completed, 0);
});
test('successful bounded request clears timer and removes caller abort listener', async () => {
  const clock = new Clock(), abort = new AbortController(); let inner!: AbortSignal;
  assert.equal(await boundedRequest(async signal => { inner = signal; return 42; }, { clock, signal: abort.signal }), 42);
  assert.equal(clock.callbacks.size, 0); abort.abort(); assert.equal(inner.aborted, false);
});
test('pre-cancelled requests do not begin side effects or schedule a deadline', async () => {
  const clock = new Clock(), abort = new AbortController(); abort.abort(); let calls = 0;
  await assert.rejects(boundedRequest(async () => { calls++; }, { signal: abort.signal, clock }), interruptedBy('cancelled'));
  assert.equal(calls, 0); assert.equal(clock.callbacks.size, 0);
});
test('invalid/unbounded deadlines are rejected before executing a request', async () => {
  for (const timeoutMs of [0, -1, Infinity, NaN, 60001]) {
    let calls = 0; await assert.rejects(boundedRequest(async () => { calls++; }, { timeoutMs })); assert.equal(calls, 0);
  }
});
test('guest Save deadline includes token lookup and never sends after a late token', async () => {
  const clock = new Clock(), lateToken = deferred<string>(); let calls = 0;
  const intent = bindGuestSaveIntent(createGuestSaveIntent(card, id(110)), 'alice')!;
  const saving = confirmGuestLibrarySave(intent, 'alice', 'https://mock.invalid/api', () => lateToken.promise, () => true,
    (async () => { calls++; return new Response('{}'); }) as typeof fetch, { clock });
  const rejected = assert.rejects(saving, interruptedBy('timeout')); await clock.tick(); await rejected;
  lateToken.resolve('fake'); await flush(); assert.equal(calls, 0);
});
test('guest Save bounds stalled JSON parsing and cannot POST after late Library body', async () => {
  const clock = new Clock(), body = deferred<{ library: unknown[] }>(); let calls = 0, signal!: AbortSignal;
  const intent = bindGuestSaveIntent(createGuestSaveIntent(card, id(110)), 'alice')!;
  const saving = confirmGuestLibrarySave(intent, 'alice', 'https://mock.invalid/api', async () => 'fake', () => true,
    (async (_url, init) => { calls++; signal = init!.signal!; return { ok: true, json: () => body.promise }; }) as typeof fetch, { clock });
  const rejected = assert.rejects(saving, interruptedBy('timeout')); await flush(); await clock.tick(); await rejected;
  assert.equal(signal.aborted, true); body.resolve({ library: [] }); await flush(); assert.equal(calls, 1);
});
test('guest Save Cancel during ignored GET abort remains usable and prevents a late POST', async () => {
  const clock = new Clock(), abort = new AbortController(), late = deferred<Response>(); let calls = 0;
  const intent = bindGuestSaveIntent(createGuestSaveIntent(card, id(110)), 'alice')!;
  const saving = confirmGuestLibrarySave(intent, 'alice', 'https://mock.invalid/api', async () => 'fake', () => true,
    (async () => { calls++; return late.promise; }) as typeof fetch, { signal: abort.signal, clock });
  const rejected = assert.rejects(saving, interruptedBy('cancelled')); await flush(); abort.abort(); await rejected;
  late.resolve(new Response(JSON.stringify({ library: [] }))); await flush();
  assert.equal(calls, 1); assert.equal(clock.callbacks.size, 0);
});
test('POST timeout is uncertain, never automatically replays, and explicit retry checks existing Library first', async () => {
  const clock = new Clock(), late = deferred<Response>(), calls: string[] = []; let committed = false;
  const intent = bindGuestSaveIntent(createGuestSaveIntent(card, id(110)), 'alice')!;
  const transport = (async (_url, init) => {
    calls.push(init?.method ?? 'GET');
    if (init?.method === 'POST') { committed = true; return late.promise; }
    return new Response(JSON.stringify({ library: committed ? [{ external_api_id: '3498', game_id: 42 }] : [] }));
  }) as typeof fetch;
  const saving = confirmGuestLibrarySave(intent, 'alice', 'https://mock.invalid/api', async () => 'fake', () => true, transport, { clock });
  const rejected = assert.rejects(saving, interruptedBy('timeout')); await flush(); await clock.tick(); await rejected;
  assert.deepEqual(calls, ['GET', 'POST']);
  const recovered = await confirmGuestLibrarySave(intent, 'alice', 'https://mock.invalid/api', async () => 'fake', () => true, transport, { clock });
  assert.equal(recovered.alreadySaved, true); assert.deepEqual(calls, ['GET', 'POST', 'GET']);
  late.resolve(new Response(JSON.stringify({ game_id: 42 }))); await flush(); assert.equal(clock.callbacks.size, 0);
});
test('guest Save Cancel during POST does not falsely report success or automatically repeat a write', async () => {
  const clock = new Clock(), abort = new AbortController(), late = deferred<Response>(); let writes = 0, successes = 0;
  const intent = bindGuestSaveIntent(createGuestSaveIntent(card, id(110)), 'alice')!;
  const saving = confirmGuestLibrarySave(intent, 'alice', 'https://mock.invalid/api', async () => 'fake', () => true,
    (async (_url, init) => { if (init?.method === 'POST') { writes++; return late.promise; } return new Response(JSON.stringify({ library: [] })); }) as typeof fetch,
    { clock, signal: abort.signal }).then(value => { successes++; return value; });
  const rejected = assert.rejects(saving, interruptedBy('cancelled')); await flush(); abort.abort(); await rejected;
  late.resolve(new Response(JSON.stringify({ game_id: 42 }))); await flush(); assert.equal(writes, 1); assert.equal(successes, 0);
});
test('Cancel and a stale finally block cannot finish or unlock a newer login/Save attempt', () => {
  const scope = new RequestScope(), old = scope.begin(); assert.equal(scope.current(old), true);
  assert.equal(scope.cancel(), true); assert.equal(old.signal.aborted, true);
  const current = scope.begin(); assert.equal(scope.finish(old), false); assert.equal(scope.current(current), true);
  assert.equal(scope.finish(current), true); assert.equal(scope.cancel(), false);
});
test('failed transport cleans deadline without retry and preserves its original safe failure', async () => {
  const clock = new Clock(); let calls = 0;
  await assert.rejects(boundedRequest(async () => { calls++; throw new Error('Safe failure'); }, { clock }), /Safe failure/);
  assert.equal(clock.callbacks.size, 0); assert.equal(calls, 1);
});


test('asynchronous restoration follows each measured content expansion', () => {
  const policy = new ChatScrollPolicy();
  policy.update('async', []); assert.equal(policy.onSize(0), null);
  policy.update('async', renderTurn(21));
  for (const height of [800, 1900, 5767]) assert.deepEqual(policy.onSize(height), {kind:'bottom'});
});
test('prepend retains anchor across repeated variable-height layouts and final page removal', () => {
  const policy = new ChatScrollPolicy(), last = renderTurn(5);
  policy.update('pages', last); policy.onSize(2000); policy.onScroll(80, 400);
  policy.beginPrepend(); policy.update('pages', [...renderTurn(4), ...last]);
  assert.deepEqual(policy.onSize(2500), {kind:'offset',offset:580});
  policy.onScroll(580,400);
  assert.deepEqual(policy.onSize(2687), {kind:'offset',offset:767});
  assert.equal(policy.onSize(2687),null);
  policy.onScroll(120,400); policy.beginPrepend();
  policy.update('pages', [...renderTurn(1),...renderTurn(4),...last]);
  assert.deepEqual(policy.onSize(3100),{kind:'offset',offset:533});
  assert.deepEqual(policy.onSize(3076),{kind:'offset',offset:509});
  assert.equal(policy.onSize(3076),null);
  policy.update('pages',[...renderTurn(1),...renderTurn(4),...last,...renderTurn(6)]);
  assert.deepEqual(policy.onSize(3500),{kind:'bottom'});
});

test('layout-generated scroll events cannot cancel bottom following; explicit user scrolling can', () => {
  const policy = new ChatScrollPolicy(); policy.update('layout',renderTurn(1));
  policy.onSize(1000); policy.onScroll(200,400);
  assert.deepEqual(policy.onSize(1600),{kind:'bottom'});
  policy.onUserScroll(); policy.onScroll(100,400);
  assert.equal(policy.onSize(1700),null);
  policy.update('layout',[...renderTurn(1),...renderTurn(2)]);
  assert.deepEqual(policy.onSize(2000),{kind:'bottom'});
});

test('saved chat sends the personalization toggle and renders ranked cards in rank order', async () => {
  const sent: SendChatInput[] = [];
  const ranked = turn(); ranked.messages[1].recommendations = [
    { ...card, title: 'Third', rankPosition: 3 }, { ...card, title: 'First', rankPosition: 1, playtime: 12, rating: 4.5 }, { ...card, title: 'Second', rankPosition: 2 }];
  const f = fixture({ send: async (_id, input) => { sent.push(input); return { ...ranked, requestId: input.requestId, messages: ranked.messages.map(m => ({ ...m, requestId: input.requestId })) }; } });
  await f.controller.start();
  assert.equal(await f.controller.send('anything', null, true), true);
  assert.equal(sent[0].ignoreUserPreferences, true);
  const rendered = persistentMessage(f.controller.getSnapshot().messages[1]);
  assert.deepEqual(rendered.recommendations?.map(c => c.title), ['First', 'Second', 'Third']);
  assert.equal(rendered.recommendations?.[0].playtime, 12);
  await f.controller.send('tailored', null);
  assert.equal('ignoreUserPreferences' in sent[1], false);
  const api = createChatApi('https://mock.invalid/api', async () => 'fake', (async () => new Response(JSON.stringify(ranked))) as typeof fetch);
  assert.equal((await api.turn(id(1), id(90), new AbortController().signal)).messages[1].recommendations.length, 3);
});
test('Library saves from chat send the card source (older cards default to RAWG)', () => {
  assert.equal(libraryPayload({ ...card, api_source: 'igdb' }).game.api_source, 'igdb');
  assert.equal(libraryPayload(card).game.api_source, 'rawg');
});
test('the first message names a new chat in the header and History list; later messages do not rename it', async () => {
  const f = fixture({ list: async () => ({ conversations: [], nextCursor: null }) });
  await f.controller.start();
  await f.controller.send('  can you recommend a   cozy farming game for the Switch?  ', null);
  const titled = 'Can you recommend a cozy farming game for the Switch?';
  assert.equal(f.controller.getSnapshot().active?.title, titled);
  assert.equal(f.controller.getSnapshot().conversations[0].title, titled);
  await f.controller.send('something shorter please', null);
  assert.equal(f.controller.getSnapshot().active?.title, titled);
});
test('chat titles trim long messages on a word boundary and never split emoji', () => {
  assert.equal(chatTitleFromMessage('   '), 'New conversation');
  const long = chatTitleFromMessage('I want a long open world RPG with crafting, base building and a really strong story please');
  assert.ok(Array.from(long).length <= 60); assert.ok(long.endsWith('…')); assert.ok(!long.includes('  '));
  assert.equal(long, 'I want a long open world RPG with crafting, base building…');
  const emoji = chatTitleFromMessage('🎮'.repeat(80));
  assert.equal(Array.from(emoji).length, 60); assert.ok(!emoji.includes('�'));
});
test('deleting a chat from History that is not open removes it without disturbing the open chat', async () => {
  const storage = new Storage();
  storage.write('alice', { activeId: id(1), pending: { [id(2)]: id(77) }, creationKey: null });
  const f = fixture({ list: async () => ({ conversations: [conversation(1, 1), conversation(2, 1)], nextCursor: null }),
    get: async () => conversation(1, 1), messages: async () => ({ messages: turn('completed', id(91), 1).messages, nextBeforeTurn: null }) }, storage);
  await f.controller.start();
  await f.controller.deleteConversation(id(2));
  const snapshot = f.controller.getSnapshot();
  assert.deepEqual(f.calls.filter(c => c.operation === 'remove').map(c => c.args[0]), [id(2)]);
  assert.deepEqual(snapshot.conversations.map(c => c.conversationId), [id(1)]);
  assert.equal(snapshot.active?.conversationId, id(1)); assert.equal(snapshot.messages.length, 2);
  assert.equal(storage.read('alice').activeId, id(1)); assert.deepEqual(storage.read('alice').pending, {});
});
test('deleting the open chat from History behaves like the existing delete', async () => {
  const f = fixture(); await f.controller.start();
  await f.controller.deleteConversation(id(1));
  assert.equal(f.controller.getSnapshot().active, null); assert.equal(f.storage.read('alice').activeId, null);
  assert.deepEqual(f.controller.getSnapshot().conversations, []);
});
test('a chat already deleted elsewhere is dropped from History without an error', async () => {
  const f = fixture({ list: async () => ({ conversations: [conversation(1), conversation(2)], nextCursor: null }),
    remove: async () => { throw new ChatApiError(404, 'CONVERSATION_NOT_FOUND', 'Conversation not found.'); } });
  await f.controller.start(); await f.controller.deleteConversation(id(2));
  assert.deepEqual(f.controller.getSnapshot().conversations.map(c => c.conversationId), [id(1)]);
  assert.equal(f.controller.getSnapshot().error, null);
});
test('clear history deletes every chat, resets to a new chat and forgets saved request hints', async () => {
  const storage = new Storage();
  storage.write('alice', { activeId: id(1), pending: { [id(1)]: id(77) }, creationKey: null });
  const f = fixture({ list: async () => ({ conversations: [conversation(1, 1), conversation(2, 1)], nextCursor: 'more' }),
    get: async () => conversation(1, 1), messages: async () => ({ messages: turn('completed', id(91), 1).messages, nextBeforeTurn: null }) }, storage);
  await f.controller.start(); await f.controller.clearHistory();
  const snapshot = f.controller.getSnapshot();
  assert.equal(f.calls.filter(c => c.operation === 'removeAll').length, 1);
  assert.deepEqual(snapshot.conversations, []); assert.equal(snapshot.nextCursor, null);
  assert.equal(snapshot.active, null); assert.deepEqual(snapshot.messages, []); assert.equal(snapshot.busy, false);
  assert.deepEqual(storage.read('alice'), { activeId: null, pending: {}, creationKey: null });
  assert.equal(await f.controller.send('fresh start', null), true); // a new chat can be started right away
});
test('a failed clear keeps every chat and reports the error', async () => {
  const f = fixture({ removeAll: async () => { throw new ChatApiError(503, 'CHAT_PERSISTENCE_UNCERTAIN', 'uncertain'); } });
  await f.controller.start(); await f.controller.clearHistory();
  assert.equal(f.controller.getSnapshot().conversations.length, 1); assert.ok(f.controller.getSnapshot().error);
});
test('clear history calls DELETE /conversations', async () => {
  const requests: { url: string; method?: string }[] = [];
  const api = createChatApi('http://api.test/api', async () => 'token',
    (async (url: string, init: RequestInit) => { requests.push({ url, method: init.method }); return new Response(null, { status: 200 }); }) as any);
  await api.removeAll(new AbortController().signal);
  assert.deepEqual(requests, [{ url: 'http://api.test/api/chat/conversations', method: 'DELETE' }]);
});


// V2 reliability: use the actual bounded API where timing matters, keeping upstream controller cases intact.
import { ChatNetworkError } from '../src/services/vectorRequest';
test('timed-out parsed send retains original recovery ID/title and cannot publish a late assistant',async()=>{
 const requestClock=new Clock(),body=deferred<unknown>(),entered=deferred<void>();let original:SendChatInput|undefined;
 const api=createChatApi('https://mock.invalid/api',async()=>'synthetic',(async(_url,init)=>{original=JSON.parse(String(init?.body));return {ok:true,status:200,json:()=>{entered.resolve();return body.promise;}} as Response;}) as typeof fetch,{clock:requestClock});
 const f=fixture({send:api.send,turn:async(_id,requestId)=>turn('completed',requestId)});await f.controller.start();const sending=f.controller.send('a relaxing game','Steam Deck');await entered.promise;
 await requestClock.tick();await sending;const pending=f.controller.getSnapshot().pending;assert.ok(pending);assert.equal(pending.requestId,original?.requestId);assert.match(f.controller.getSnapshot().error!,/status before retrying/);assert.equal(f.controller.getSnapshot().active?.title,'A relaxing game');assert.equal(f.controller.getSnapshot().messages.length,1);
 body.resolve(turn('completed',pending.requestId));await flush();assert.equal(f.controller.getSnapshot().messages.length,1);assert.equal(f.storage.read('alice').pending[id(1)],pending.requestId);
 await f.clock.tick();assert.equal(f.controller.getSnapshot().pending,null);assert.equal(f.controller.getSnapshot().messages.length,2);assert.equal(f.calls.filter(call=>call.operation==='send').length,1);assert.equal(requestClock.callbacks.size,0);f.controller.dispose();
});
test('network-failed send preserves recovery state without displaying private transport errors',async()=>{
 const f=fixture({send:async()=>{throw new ChatNetworkError();}});await f.controller.start();await f.controller.send('a puzzle','Puzzle');assert.match(f.controller.getSnapshot().error!,/connection.*status/i);assert.equal(f.controller.getSnapshot().pending?.status,'uncertain');assert.equal(f.calls.filter(call=>call.operation==='send').length,1);f.controller.dispose();
});
test('switching while a send ignores abort cannot change the selected chat or its busy state',async()=>{
 const late=deferred<ChatTurn>();const f=fixture({get:async value=>conversation(value===id(1)?1:2),send:async()=>late.promise});await f.controller.start();const sending=f.controller.send('first conversation',null);await f.controller.open(id(2));const input=f.calls.find(call=>call.operation==='send')!.args[1] as SendChatInput;
 late.resolve(turn('completed',input.requestId));await sending;assert.equal(f.controller.getSnapshot().active?.conversationId,id(2));assert.deepEqual(f.controller.getSnapshot().messages,[]);assert.equal(f.controller.getSnapshot().busy,false);assert.equal(f.storage.read('alice').pending[id(1)],input.requestId);f.controller.dispose();
});
for(const action of ['delete','clear'] as const)test(`${action} fences an in-flight pending poll and prevents history from reappearing`,async()=>{
 const late=deferred<ChatTurn>(),pending=turn('pending');const f=fixture({get:async()=>conversation(1,1,true),messages:async()=>({messages:pending.messages,nextBeforeTurn:null}),turn:async()=>late.promise});await f.controller.start();await f.clock.tick();
 if(action==='delete')await f.controller.deleteActive();else await f.controller.clearHistory();late.resolve(turn('completed'));await flush();assert.equal(f.controller.getSnapshot().active,null);assert.deepEqual(f.controller.getSnapshot().messages,[]);assert.deepEqual(f.controller.getSnapshot().conversations,[]);assert.deepEqual(f.storage.read('alice').pending,{});assert.equal(f.clock.callbacks.size,0);f.controller.dispose();
});
test('stale non-active deletion cannot erase browser hints written after switching conversations',async()=>{
 const removed=deferred<void>();const storage=new Storage();storage.write('alice',{activeId:id(1),pending:{[id(2)]:id(77)},creationKey:null});
 const f=fixture({list:async()=>({conversations:[conversation(1),conversation(2),conversation(3)],nextCursor:null}),get:async value=>conversation(Number(value.slice(-1))),remove:async()=>removed.promise},storage);
 await f.controller.start();const deleting=f.controller.deleteConversation(id(2));await f.controller.open(id(3));storage.write('alice',{...storage.read('alice'),pending:{[id(2)]:id(88)}});removed.resolve();await deleting;
 assert.equal(f.controller.getSnapshot().active?.conversationId,id(3));assert.equal(storage.read('alice').pending[id(2)],id(88));assert.equal(f.controller.getSnapshot().busy,false);f.controller.dispose();
});
test('late clear-history completion after account disposal cannot erase newer saved state',async()=>{
 const cleared=deferred<void>(),storage=new Storage(),f=fixture({removeAll:async()=>cleared.promise},storage);await f.controller.start();const clearing=f.controller.clearHistory();f.controller.dispose();
 storage.write('alice',{activeId:id(3),pending:{[id(3)]:id(88)},creationKey:null});cleared.resolve();await clearing;assert.equal(storage.read('alice').activeId,id(3));assert.deepEqual(f.controller.getSnapshot().messages,[]);assert.equal(f.controller.getSnapshot().active,null);
});

test('larger restored recommendation lists retain order and nullable identity/difficulty metadata safely',async()=>{
 for(const n of [1,5,7,10]){const payload=turn();payload.messages[1].recommendations=Array.from({length:n},(_,i)=>({...card,title:'Game '+i,rankPosition:i+1,difficulty:'Medium' as const,external_api_id:i===0?null:String(100+i)}));
 const api=createChatApi('https://mock.invalid/api',async()=> 'fake',(async()=>new Response(JSON.stringify(payload))) as typeof fetch);
 const restored=await api.turn(id(1),id(90),new AbortController().signal);const message=persistentMessage(restored.messages[1]);assert.equal(message.recommendations?.length,n);assert.deepEqual(message.recommendations?.map(c=>c.rankPosition),Array.from({length:n},(_,i)=>i+1));assert.equal(canSaveRecommendation(message.recommendations![0]),false);if(n>1)assert.equal(canSaveRecommendation(message.recommendations![1]),true);
 }
});


test('guest larger lists preserve nullable identity without enabling unsafe Library saves',async()=>{
 const response={reply:'Ten games',recommendations:Array.from({length:10},(_,i)=>({...card,external_api_id:null,title:'Game '+i,rankPosition:i+1,difficulty:'Medium'}))};
 const message=await sendGuestChat('https://mock.invalid/api','Give me ten games',null,new AbortController().signal,(async()=>new Response(JSON.stringify(response))) as typeof fetch);
 assert.equal(message.recommendations?.length,10);assert.ok(message.recommendations?.every(card=>card.gameId===null&&card.rating===null&&card.difficulty==='Medium'&&!canSaveRecommendation(card)));
});
