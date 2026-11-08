export interface SavedChatSession { activeId: string | null; pending: Record<string, string>; creationKey: string | null }
export interface ChatStorage { read(uid: string): SavedChatSession; write(uid: string, value: SavedChatSession): void }
const memory = new Map<string, SavedChatSession>();
export const browserChatStorage: ChatStorage = {
  read(uid) {
    try {
      const raw = globalThis.localStorage?.getItem(`cortex-chat-session:${uid}`);
      if (raw) {
        const value = JSON.parse(raw);
        const validId = (id: unknown) => typeof id === 'string' && /^[0-9a-f-]{36}$/i.test(id);
        if ((value.activeId === null || validId(value.activeId)) && (value.creationKey === null || validId(value.creationKey)) && value.pending && typeof value.pending === 'object') {
          const pending: Record<string, string> = {};
          for (const [id, request] of Object.entries(value.pending)) if (validId(id) && validId(request)) pending[id] = String(request);
          return { activeId: value.activeId, pending, creationKey: value.creationKey };
        }
      }
    } catch { /* Browser storage may be unavailable; transcripts remain server-owned. */ }
    return memory.get(uid) ?? { activeId: null, pending: {}, creationKey: null };
  },
  write(uid, value) {
    memory.set(uid, value);
    try { globalThis.localStorage?.setItem(`cortex-chat-session:${uid}`, JSON.stringify(value)); } catch { /* No tokens or transcripts are stored here. */ }
  },
};
export function newChatRequestId(): string {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  const bytes = new Uint8Array(16);
  if (globalThis.crypto?.getRandomValues) globalThis.crypto.getRandomValues(bytes);
  else for (let i = 0; i < 16; i++) bytes[i] = Math.floor(Math.random() * 256);
  bytes[6] = (bytes[6] & 15) | 64; bytes[8] = (bytes[8] & 63) | 128;
  const hex = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0,8)}-${hex.slice(8,12)}-${hex.slice(12,16)}-${hex.slice(16,20)}-${hex.slice(20)}`;
}
