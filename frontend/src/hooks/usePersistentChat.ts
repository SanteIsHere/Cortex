import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { createChatApi } from '../services/chatApi';
import { freshChatToken } from '../services/chatAuth';
import { PersistentChatController } from '../services/persistentChat';
import { API_BASE_URL } from '../services/apiConfig';

const empty = { conversations: [], nextCursor: null, active: null, messages: [], nextBeforeTurn: null, pending: null,
  accountVerified: false, loading: false, busy: false, error: null, fatal: false };
const noopSubscribe = () => () => {};
export function usePersistentChat(uid: string | null, visible: boolean, loginRevision = 0) {
  const controller = useMemo(() => uid ? new PersistentChatController(uid, createChatApi(
    API_BASE_URL, force => freshChatToken(uid, force))) : null, [uid]);
  const state = useSyncExternalStore(controller?.subscribe ?? noopSubscribe, controller?.getSnapshot ?? (() => empty), controller?.getSnapshot ?? (() => empty));
  useEffect(() => { if (visible) void controller?.start(); return () => controller?.pause(); }, [controller, visible, loginRevision]);
  useEffect(() => () => controller?.dispose(), [controller]);
  return { controller, state };
}
