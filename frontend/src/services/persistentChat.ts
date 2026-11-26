import type { ChatApi } from './chatApi';
import { ChatApiError } from './chatApi';
import { vectorFailureMessage } from './vectorRequest';
import { browserChatStorage, ChatStorage, newChatRequestId } from './chatStorage';
import type { ChatTurn, Conversation, PersistentMessage, SendChatInput } from '../types/chat';
import { chatTitleFromMessage, DEFAULT_CHAT_TITLE } from './chatPresentation';
export interface ActiveChatRequest { requestId: string; status: 'pending' | 'failed' | 'uncertain'; exhausted?: boolean }
export interface PersistentChatState {
  conversations: Conversation[]; nextCursor: string | null; active: Conversation | null;
  messages: PersistentMessage[]; nextBeforeTurn: number | null; pending: ActiveChatRequest | null;
  accountVerified: boolean; loading: boolean; busy: boolean; error: string | null; fatal: boolean;
}
export interface ChatScheduler { set(callback: () => void, milliseconds: number): unknown; clear(handle: unknown): void }
const scheduler: ChatScheduler = { set: (callback, milliseconds) => setTimeout(callback, milliseconds), clear: handle => clearTimeout(handle as ReturnType<typeof setTimeout>) };
const initial = (): PersistentChatState => ({ conversations: [], nextCursor: null, active: null, messages: [], nextBeforeTurn: null,
  pending: null, accountVerified: false, loading: false, busy: false, error: null, fatal: false });
const delays = [1000, 2000, 4000, 8000, 10000, 10000];
const sortMessages = (messages: PersistentMessage[]) => [...messages].sort((a, b) => a.turnNo - b.turnNo || ((a.role === 'user' ? 0 : 1) - (b.role === 'user' ? 0 : 1)));
export function chatCanSend(state: PersistentChatState): boolean {
  if (state.loading || state.busy || state.fatal) return false;
  // No open conversation is a blank draft: the first message creates one.
  if (!state.active) return state.accountVerified;
  return state.active.status === 'active' && !state.active.processing &&
    state.pending?.status !== 'pending' && state.pending?.status !== 'uncertain';
}
/** Framework-independent controller: all asynchronous results are fenced by lifecycle/selection epoch. */
export class PersistentChatController {
  private state = initial();
  private listeners = new Set<() => void>();
  private epoch = 0;
  private running = false;
  private abort = new AbortController();
  private timer: unknown;
  private pollGeneration = 0;
  private outgoing = new Map<string, SendChatInput>();
  constructor(private uid: string, private api: ChatApi, private storage: ChatStorage = browserChatStorage,
    private clock: ChatScheduler = scheduler, private uuid: () => string = newChatRequestId) {}
  getSnapshot = () => this.state;
  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
  private patch(value: Partial<PersistentChatState>) { this.state = { ...this.state, ...value }; this.listeners.forEach(listener => listener()); }
  private valid(epoch: number) { return this.running && this.epoch === epoch; }
  private savePending(id: string | null) {
    if (!this.state.active) return;
    const saved = this.storage.read(this.uid), pending = { ...saved.pending };
    if (id) pending[this.state.active.conversationId] = id; else delete pending[this.state.active.conversationId];
    this.storage.write(this.uid, { ...saved, activeId: this.state.active.conversationId, pending });
  }
  private scope() {
    this.pollGeneration++; this.abort.abort(); if (this.timer !== undefined) this.clock.clear(this.timer);
    this.timer = undefined; this.abort = new AbortController(); this.running = true;
    return ++this.epoch;
  }
  pause() { this.pollGeneration++; this.running = false; this.epoch++; this.abort.abort(); if (this.timer !== undefined) this.clock.clear(this.timer); this.timer = undefined;
    this.patch({ busy: false, loading: false }); }
  dispose() { this.pause(); this.outgoing.clear(); this.patch(initial()); this.listeners.clear(); }
  private failure(error: unknown, epoch: number, loading = false) {
    if (!this.valid(epoch)) return;
    const fatal = error instanceof ChatApiError && [401, 403].includes(error.status);
    const text = fatal ? (error instanceof ChatApiError && error.status === 403
      ? 'Your account cannot access saved chat. Sign in again or contact your team.' : 'Your session expired. Sign in again to access saved chat.')
      : loading ? 'Saved chats could not be loaded right now.'
      : error instanceof ChatApiError && error.status === 409 ? vectorFailureMessage(error, true)
      : error instanceof ChatApiError && error.status === 503 ? 'Chat could not confirm this request. Check its status or retry the same request.'
      : vectorFailureMessage(error, true);
    this.patch({ error: text, fatal, ...(fatal ? { accountVerified: false } : {}), busy: false, loading: false });
  }
  async start() {
    const epoch = this.scope(); this.patch({ loading: true, error: null, fatal: false, accountVerified: false });
    try {
      const page = await this.api.list(this.abort.signal); if (!this.valid(epoch)) return;
      this.patch({ accountVerified: true, conversations: page.conversations, nextCursor: page.nextCursor });
      const saved = this.storage.read(this.uid);
      const id = saved.activeId ?? page.conversations[0]?.conversationId;
      if (id) {
        try { await this.openInScope(id, epoch); }
        catch (error) {
          if (!(error instanceof ChatApiError) || error.status !== 404 || !this.valid(epoch)) throw error;
          this.storage.write(this.uid, { ...saved, activeId: null });
          const fallback = page.conversations.find(c => c.conversationId !== id);
          if (fallback) await this.openInScope(fallback.conversationId, epoch);
          else this.patch({ active: null, messages: [], pending: null });
        }
      } else this.patch({ active: null, messages: [], pending: null });
    } catch (error) { this.failure(error, epoch, true); }
    finally { if (this.valid(epoch)) this.patch({ loading: false }); }
  }
  private async openInScope(id: string, epoch: number) {
    let [active, page] = await Promise.all([this.api.get(id, this.abort.signal), this.api.messages(id, this.abort.signal)]);
    if (!this.valid(epoch)) return;
    // The two GETs do not share a SQL snapshot. Re-read once if a concurrent send
    // changed the last turn between them, rather than leaving an unidentifiable active request.
    const last = () => Math.max(0, ...page.messages.map(m => m.turnNo));
    if (last() !== active.lastTurnNo) {
      [active, page] = await Promise.all([this.api.get(id, this.abort.signal), this.api.messages(id, this.abort.signal)]);
      if (!this.valid(epoch)) return;
      if (last() !== active.lastTurnNo) throw new ChatApiError(503, 'CHAT_READ_CHANGED', 'Conversation changed. Reload it.');
    }
    const messages = sortMessages(page.messages);
    const lastAssistant = [...messages].reverse().find(message => message.role === 'assistant' && message.turnNo === active.lastTurnNo);
    if (lastAssistant) active = { ...active, processing: lastAssistant.status === 'pending' };
    const saved = this.storage.read(this.uid), uncertainId = saved.pending[id];
    const pending: ActiveChatRequest | null = lastAssistant && lastAssistant.status !== 'completed'
      ? { requestId: lastAssistant.requestId, status: lastAssistant.status, exhausted: lastAssistant.errorCode === 'RETRY_LIMIT_REACHED' }
      : uncertainId && !messages.some(message => message.requestId === uncertainId)
        ? { requestId: uncertainId, status: 'uncertain' } : null;
    this.patch({ accountVerified: true, active, messages, nextBeforeTurn: page.nextBeforeTurn, pending, error: null });
    this.storage.write(this.uid, { ...saved, activeId: id }); this.savePending(pending?.status === 'pending' || pending?.status === 'uncertain' ? pending.requestId : null);
    if (pending && pending.status !== 'failed') this.pollLater(epoch, pending.requestId, 0);
  }
  async open(id: string) {
    const epoch = this.scope(); this.patch({ active: null, messages: [], pending: null, nextBeforeTurn: null, loading: true, busy: false, error: null });
    try { await this.openInScope(id, epoch); } catch (error) { this.failure(error, epoch, true); }
    finally { if (this.valid(epoch)) this.patch({ loading: false }); }
  }
  /** Start a blank draft. Nothing is stored until the first message is sent. */
  newChat() {
    if (!this.running || this.state.busy || this.state.loading || this.state.fatal) return;
    this.scope();
    this.storage.write(this.uid, { ...this.storage.read(this.uid), activeId: null });
    this.patch({ active: null, messages: [], pending: null, nextBeforeTurn: null, error: null });
  }
  /** Create the conversation for a draft; the stored creation key makes a retried create idempotent. */
  private async createInScope(epoch: number): Promise<Conversation | null> {
    const saved = this.storage.read(this.uid), creationKey = saved.creationKey ?? this.uuid();
    this.storage.write(this.uid, { ...saved, creationKey });
    const active = await this.api.create(creationKey, this.abort.signal); if (!this.valid(epoch)) return null;
    this.patch({ accountVerified: true, active, messages: [], pending: null, nextBeforeTurn: null,
      conversations: [active, ...this.state.conversations.filter(c => c.conversationId !== active.conversationId)] });
    this.storage.write(this.uid, { ...this.storage.read(this.uid), activeId: active.conversationId, creationKey: null });
    return active;
  }
  async moreConversations() {
    if (!this.state.nextCursor || this.state.busy || this.state.loading || this.state.fatal) return;
    const epoch = this.epoch; this.patch({ busy: true });
    try {
      const page = await this.api.list(this.abort.signal, this.state.nextCursor); if (!this.valid(epoch)) return;
      const known = new Map(this.state.conversations.map(c => [c.conversationId, c])); page.conversations.forEach(c => known.set(c.conversationId, c));
      this.patch({ conversations: [...known.values()], nextCursor: page.nextCursor });
    } catch (error) { this.failure(error, epoch); } finally { if (this.valid(epoch)) this.patch({ busy: false }); }
  }
  async olderMessages() {
    if (!this.state.active || !this.state.nextBeforeTurn || this.state.busy || this.state.loading || this.state.fatal) return;
    const epoch = this.epoch, id = this.state.active.conversationId; this.patch({ busy: true });
    try {
      const page = await this.api.messages(id, this.abort.signal, this.state.nextBeforeTurn); if (!this.valid(epoch)) return;
      const known = new Map(this.state.messages.map(m => [m.messageId, m])); page.messages.forEach(m => known.set(m.messageId, m));
      this.patch({ messages: sortMessages([...known.values()]), nextBeforeTurn: page.nextBeforeTurn });
    } catch (error) { this.failure(error, epoch); } finally { if (this.valid(epoch)) this.patch({ busy: false }); }
  }
  private accept(turn: ChatTurn, epoch: number, requestId: string) {
    if (!this.valid(epoch) || turn.conversationId !== this.state.active?.conversationId || turn.requestId !== requestId) return;
    const messages = this.state.messages.filter(message => message.requestId !== requestId);
    const active = { ...this.state.active, lastTurnNo: Math.max(this.state.active.lastTurnNo, turn.turnNo), processing: turn.status === 'pending' };
    const pending: ActiveChatRequest | null = turn.status === 'completed' ? null : { requestId, status: turn.status,
      exhausted: turn.messages.some(m => m.errorCode === 'RETRY_LIMIT_REACHED') };
    this.patch({ active, messages: sortMessages([...messages, ...turn.messages]), pending,
      error: turn.status === 'failed' ? 'Vector could not complete this turn. Retry it or send a new message.' : null });
    if (turn.status !== 'pending') this.outgoing.delete(requestId);
    this.savePending(turn.status === 'pending' ? requestId : null);
  }
  async send(message: string, filter: string | null, ignoreUserPreferences = false) {
    const text = message.trim();
    if (!chatCanSend(this.state) || !text || text.length > 4000) return false;
    const epoch = this.epoch;
    if (!this.state.active) {
      this.patch({ busy: true, error: null });
      try { if (!(await this.createInScope(epoch))) return false; }
      catch (error) { this.failure(error, epoch); if (this.valid(epoch)) this.patch({ busy: false }); return false; }
    }
    let active = this.state.active!;
    // The first message names the chat; show it now (the server saves the same title).
    if (active.lastTurnNo === 0 && active.title === DEFAULT_CHAT_TITLE) {
      active = { ...active, title: chatTitleFromMessage(text) };
      const titled = active;
      this.patch({ active: titled, conversations: this.state.conversations.map(c => c.conversationId === titled.conversationId ? { ...c, title: titled.title } : c) });
    }
    const input: SendChatInput = { requestId: this.uuid(), expectedLastTurnNo: active.lastTurnNo, message: text, filter,
      ...(ignoreUserPreferences ? { ignoreUserPreferences: true } : {}) };
    this.outgoing.set(input.requestId, input);
    this.patch({ busy: true, pending: { requestId: input.requestId, status: 'uncertain' }, error: null,
      messages: [...this.state.messages, { messageId: input.requestId, conversationId: active.conversationId, turnNo: active.lastTurnNo + 1,
        role: 'user', requestId: input.requestId, status: 'completed', content: text, recommendations: [], errorCode: null,
        createdAt: new Date().toISOString(), completedAt: new Date().toISOString() }] });
    this.savePending(input.requestId);
    try {
      const turn = await this.api.send(active.conversationId, input, this.abort.signal); this.accept(turn, epoch, input.requestId);
      if (this.valid(epoch) && turn.status === 'pending') this.pollLater(epoch, input.requestId, 0);
    } catch (error) {
      this.failure(error, epoch);
      if (!this.valid(epoch)) return true;
      if (error instanceof ChatApiError && error.status === 409) {
        this.outgoing.delete(input.requestId); this.savePending(null);
        await this.openInScope(active.conversationId, epoch).catch(e => this.failure(e, epoch));
      } else if (error instanceof ChatApiError && error.status === 400) {
        this.outgoing.delete(input.requestId);
        this.patch({ pending: null, messages: this.state.messages.filter(m => m.requestId !== input.requestId) }); this.savePending(null);
      } else if (!this.state.fatal) this.pollLater(epoch, input.requestId, 0);
    } finally { if (this.valid(epoch)) this.patch({ busy: false }); }
    return true;
  }
  async retry() {
    const active = this.state.active, pending = this.state.pending;
    if (!active || !pending || this.state.busy || this.state.loading || this.state.fatal || pending.exhausted) return;
    this.pollGeneration++;
    const epoch = this.epoch; if (this.timer !== undefined) this.clock.clear(this.timer); this.timer = undefined;
    this.patch({ busy: true, error: null });
    try {
      // Always re-read server state before retrying. Recovery endpoint has NO payload.
      let turn: ChatTurn;
      let resent = false;
      try { turn = await this.api.turn(active.conversationId, pending.requestId, this.abort.signal); }
      catch (error) {
        const original = this.outgoing.get(pending.requestId);
        if (!(error instanceof ChatApiError) || error.status !== 404 || !original) throw error;
        turn = await this.api.send(active.conversationId, original, this.abort.signal); resent = true;
      }
      if (!this.valid(epoch)) return;
      if (!resent && turn.status !== 'completed') {
        // A retry may reserve work even if its HTTP response is lost. Do not leave
        // the previously failed turn sendable while this outcome is uncertain.
        this.patch({ pending: { requestId: pending.requestId, status: 'uncertain' } }); this.savePending(pending.requestId);
        turn = await this.api.retry(active.conversationId, pending.requestId, this.abort.signal);
      }
      this.accept(turn, epoch, pending.requestId);
      if (this.valid(epoch) && turn.status === 'pending') this.pollLater(epoch, pending.requestId, 0);
    } catch (error) {
      this.failure(error, epoch);
      if (this.valid(epoch) && error instanceof ChatApiError && error.code === 'RETRY_LIMIT_REACHED') {
        const turn = await this.api.turn(active.conversationId, pending.requestId, this.abort.signal).catch(() => null);
        if (turn) this.accept(turn, epoch, pending.requestId);
      } else if (this.valid(epoch) && error instanceof ChatApiError && error.status === 409) {
        await this.openInScope(active.conversationId, epoch).catch(e => this.failure(e, epoch));
      } else if (this.valid(epoch) && !this.state.fatal && this.state.pending?.status !== 'failed') {
        this.pollLater(epoch, pending.requestId, 0);
      }
    } finally { if (this.valid(epoch)) this.patch({ busy: false }); }
  }
  private pollLater(epoch: number, requestId: string, attempt: number) {
    if (!this.valid(epoch)) return;
    if (this.timer !== undefined) this.clock.clear(this.timer);
    if (attempt >= delays.length) { this.patch({ error: 'This request is not finished or confirmed yet. Check status or retry; your request ID is preserved.' }); return; }
    const generation = this.pollGeneration;
    this.timer = this.clock.set(() => { this.timer = undefined; void this.poll(epoch, requestId, attempt, generation); }, delays[attempt]);
  }
  private async poll(epoch: number, requestId: string, attempt: number, generation: number) {
    const active = this.state.active; if (!active || !this.valid(epoch) || generation !== this.pollGeneration || this.state.fatal) return;
    try {
      const turn = await this.api.turn(active.conversationId, requestId, this.abort.signal);
      if (generation !== this.pollGeneration) return;
      this.accept(turn, epoch, requestId);
      if (this.valid(epoch) && turn.status === 'pending') this.pollLater(epoch, requestId, attempt + 1);
    } catch (error) { if (generation !== this.pollGeneration) return; this.failure(error, epoch); if (this.valid(epoch) && !this.state.fatal) this.pollLater(epoch, requestId, attempt + 1); }
  }
  /** Deletes any saved chat from History. Deleting a non-active chat leaves the open chat untouched. */
  async deleteConversation(id: string) {
    if (id === this.state.active?.conversationId) return this.deleteActive();
    if (this.state.busy || this.state.loading || this.state.fatal) return;
    const epoch = this.epoch; this.patch({ busy: true, error: null });
    try {
      await this.api.remove(id, this.abort.signal);
      if (!this.valid(epoch)) return; this.forgetConversation(id);
      this.patch({ conversations: this.state.conversations.filter(c => c.conversationId !== id) });
    } catch (error) {
      // Already gone (e.g. deleted in another tab): drop it from the list instead of showing an error.
      if (error instanceof ChatApiError && error.status === 404) { if (this.valid(epoch)) this.patch({ conversations: this.state.conversations.filter(c => c.conversationId !== id) }); }
      else this.failure(error, epoch);
    } finally { if (this.valid(epoch)) this.patch({ busy: false }); }
  }
  /** Clear history: deletes every saved chat and resets to a new, empty chat. */
  async clearHistory() {
    if (this.state.busy || this.state.loading || this.state.fatal) return;
    const epoch = this.scope(); this.patch({ busy: true, error: null });
    try {
      await this.api.removeAll(this.abort.signal); if (!this.valid(epoch)) return;
      this.outgoing.clear();
      this.storage.write(this.uid, { activeId: null, pending: {}, creationKey: null });
      this.patch({ conversations: [], nextCursor: null, active: null, messages: [], pending: null, nextBeforeTurn: null });
    } catch (error) { this.failure(error, epoch); } finally { if (this.valid(epoch)) this.patch({ busy: false }); }
  }
  private forgetConversation(id: string) {
    const saved = this.storage.read(this.uid);
    if (!(id in saved.pending) && saved.activeId !== id) return;
    const pending = { ...saved.pending }; delete pending[id];
    this.storage.write(this.uid, { ...saved, pending, activeId: saved.activeId === id ? null : saved.activeId });
  }
  async deleteActive() {
    if (!this.state.active || this.state.busy || this.state.loading || this.state.fatal) return;
    const id = this.state.active.conversationId, epoch = this.scope(); this.patch({ busy: true, error: null });
    try {
      await this.api.remove(id, this.abort.signal); if (!this.valid(epoch)) return;
      const saved = this.storage.read(this.uid), pending = { ...saved.pending }; delete pending[id];
      this.storage.write(this.uid, { ...saved, activeId: null, pending });
      this.patch({ conversations: this.state.conversations.filter(c => c.conversationId !== id), active: null, messages: [], pending: null, nextBeforeTurn: null });
    } catch (error) { this.failure(error, epoch); } finally { if (this.valid(epoch)) this.patch({ busy: false }); }
  }
}
