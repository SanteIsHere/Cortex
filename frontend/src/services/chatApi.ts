import type { ChatTurn, Conversation, ConversationPage, MessagePage, PersistentMessage, SendChatInput } from '../types/chat';
export class ChatApiError extends Error {
  constructor(public readonly status: number, public readonly code: string, message: string) { super(message); }
}
export interface ChatApi {
  list(signal: AbortSignal, cursor?: string): Promise<ConversationPage>;
  create(creationKey: string, signal: AbortSignal): Promise<Conversation>;
  get(id: string, signal: AbortSignal): Promise<Conversation>;
  messages(id: string, signal: AbortSignal, beforeTurn?: number): Promise<MessagePage>;
  send(id: string, input: SendChatInput, signal: AbortSignal): Promise<ChatTurn>;
  turn(id: string, requestId: string, signal: AbortSignal): Promise<ChatTurn>;
  retry(id: string, requestId: string, signal: AbortSignal): Promise<ChatTurn>;
  remove(id: string, signal: AbortSignal): Promise<void>;
  /** Deletes all of the user's saved chats. */
  removeAll(signal: AbortSignal): Promise<void>;
}
const object = (value: unknown): Record<string, any> => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new ChatApiError(502, 'INVALID_RESPONSE', 'Chat returned an invalid response.');
  return value as Record<string, any>;
};
const timestamp = (value: unknown): value is string => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(value) && Number.isFinite(Date.parse(value));
const uint = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 4294967295;
const text = (value: unknown, max: number): value is string => typeof value === 'string' && value.length <= max;
const uuid = (value: unknown): value is string => typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
function check(valid: boolean): asserts valid { if (!valid) throw new ChatApiError(502, 'INVALID_RESPONSE', 'Chat returned an invalid response.'); }
function conversation(value: unknown): Conversation {
  const c = object(value);
  check(uuid(c.conversationId) && text(c.title, 120) && ['active', 'archived'].includes(c.status) &&
    uint(c.lastTurnNo) && typeof c.processing === 'boolean' &&
    timestamp(c.createdAt) && timestamp(c.updatedAt));
  return c as Conversation;
}
function message(value: unknown): PersistentMessage {
  const m = object(value);
  check(uuid(m.messageId) && uuid(m.conversationId) && uuid(m.requestId) && uint(m.turnNo) && m.turnNo > 0 &&
    ['user', 'assistant'].includes(m.role) && ['pending', 'completed', 'failed'].includes(m.status) &&
    (m.content === null || text(m.content, 12000)) && timestamp(m.createdAt) &&
    (m.completedAt === null || timestamp(m.completedAt)) && (m.errorCode === null || text(m.errorCode, 64)));
  check(Array.isArray(m.recommendations) && m.recommendations.length <= 3);
  for (const card of m.recommendations) {
    const r = object(card);
    check(text(r.title, 255) && r.title.length > 0 && Array.isArray(r.platforms) && r.platforms.length <= 30 && r.platforms.every((p: unknown) => text(p, 100)) &&
      (r.gameId === null || (Number.isInteger(r.gameId) && r.gameId > 0 && r.gameId <= 2147483647)) && (r.rating === null || (typeof r.rating === 'number' && Number.isFinite(r.rating) && r.rating >= 0 && r.rating <= 5)) &&
      (r.sessionLength === null || text(r.sessionLength, 100)) && (r.matchRationale === null || text(r.matchRationale, 4000)));
    check((r.external_api_id == null || (typeof r.external_api_id === 'string' && /^[1-9]\d{0,99}$/.test(r.external_api_id))) &&
      (r.description === undefined || text(r.description, 12000)) && (r.genre === undefined || text(r.genre, 500)) &&
      (r.coverUrl === undefined || (text(r.coverUrl, 2048) && /^https?:\/\//i.test(r.coverUrl))) &&
      (r.difficulty == null || ['Easy', 'Medium', 'Hard', 'Variable'].includes(r.difficulty)) &&
      (r.rankPosition === undefined || (Number.isInteger(r.rankPosition) && r.rankPosition >= 1 && r.rankPosition <= 3)) &&
      (r.playtime == null || (Number.isInteger(r.playtime) && r.playtime >= 0)) &&
      (r.api_source === undefined || r.api_source === 'igdb' || r.api_source === 'rawg'));
  }
  if (m.role === 'user') check(m.status === 'completed' && typeof m.content === 'string' && m.content.trim().length > 0 &&
    m.content.length <= 4000 && m.recommendations.length === 0 && m.errorCode === null && m.completedAt !== null);
  else if (m.status === 'completed') check(typeof m.content === 'string' && m.content.trim().length > 0 && m.errorCode === null && m.completedAt !== null);
  else check(m.content === null && m.recommendations.length === 0 && (m.status === 'pending'
    ? m.completedAt === null && m.errorCode === null : m.completedAt !== null && typeof m.errorCode === 'string'));
  return m as PersistentMessage;
}
function turn(value: unknown): ChatTurn {
  const t = object(value);
  check(uuid(t.conversationId) && uuid(t.requestId) && uint(t.turnNo) && t.turnNo > 0 && ['pending', 'completed', 'failed'].includes(t.status) && Array.isArray(t.messages));
  const messages = t.messages.map(message);
  check(messages.length === 2 && messages.every((m: PersistentMessage) => m.conversationId === t.conversationId && m.requestId === t.requestId && m.turnNo === t.turnNo));
  check(messages.filter((m: PersistentMessage) => m.role === 'user').length === 1 &&
    messages.filter((m: PersistentMessage) => m.role === 'assistant' && m.status === t.status).length === 1);
  return { ...t, messages } as ChatTurn;
}
export function createChatApi(baseUrl: string, token: (forceRefresh?: boolean) => Promise<string>, fetcher: typeof fetch = fetch): ChatApi {
  async function request(path: string, signal: AbortSignal, method = 'GET', body?: unknown): Promise<any> {
    const timeout = new AbortController();
    const abort = () => timeout.abort(); signal.addEventListener('abort', abort);
    if (signal.aborted) timeout.abort();
    const timer = setTimeout(abort, 60000);
    try {
      for (let attempt = 0; attempt < 2; attempt++) {
        const idToken = await token(attempt === 1);
        if (signal.aborted) throw new Error('Request cancelled');
        const response = await fetcher(`${baseUrl.replace(/\/$/, '')}/chat${path}`, {
          method, signal: timeout.signal, headers: { Authorization: `Bearer ${idToken}`, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        });
        if (response.status === 401 && attempt === 0) continue;
        if (response.status === 204) return undefined;
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new ChatApiError(response.status, typeof data.code === 'string' ? data.code : 'CHAT_REQUEST_FAILED',
          typeof data.error === 'string' ? data.error : 'Chat request failed.');
        return data;
      }
      throw new ChatApiError(401, 'UNAUTHORIZED', 'Please sign in again.');
    } finally { clearTimeout(timer); signal.removeEventListener('abort', abort); }
  }
  return {
    async list(signal, cursor) {
      const data = object(await request(`/conversations?limit=20${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`, signal));
      check(Array.isArray(data.conversations) && (data.nextCursor === null || typeof data.nextCursor === 'string'));
      return { conversations: data.conversations.map(conversation), nextCursor: data.nextCursor };
    },
    async create(creationKey, signal) { return conversation(object(await request('/conversations', signal, 'POST', { creationKey })).conversation); },
    async get(id, signal) { const c = conversation(object(await request(`/conversations/${encodeURIComponent(id)}`, signal)).conversation); check(c.conversationId === id); return c; },
    async messages(id, signal, beforeTurn) {
      const data = object(await request(`/conversations/${encodeURIComponent(id)}/messages?limit=20${beforeTurn ? `&beforeTurn=${beforeTurn}` : ''}`, signal));
      check(Array.isArray(data.messages) && (data.nextBeforeTurn === null || (Number.isInteger(data.nextBeforeTurn) && data.nextBeforeTurn > 0)));
      const messages = data.messages.map(message); check(messages.every((m: PersistentMessage) => m.conversationId === id));
      check(new Set(messages.map((m: PersistentMessage) => m.messageId)).size === messages.length);
      return { messages, nextBeforeTurn: data.nextBeforeTurn };
    },
    async send(id, input, signal) { const t = turn(await request(`/conversations/${encodeURIComponent(id)}/messages`, signal, 'POST', input)); check(t.conversationId === id && t.requestId === input.requestId); return t; },
    async turn(id, requestId, signal) { const t = turn(await request(`/conversations/${encodeURIComponent(id)}/requests/${encodeURIComponent(requestId)}`, signal)); check(t.conversationId === id && t.requestId === requestId); return t; },
    async retry(id, requestId, signal) { const t = turn(await request(`/conversations/${encodeURIComponent(id)}/requests/${encodeURIComponent(requestId)}/retry`, signal, 'POST')); check(t.conversationId === id && t.requestId === requestId); return t; },
    async remove(id, signal) { await request(`/conversations/${encodeURIComponent(id)}`, signal, 'DELETE'); },
    async removeAll(signal) { await request('/conversations', signal, 'DELETE'); },
  };
}
