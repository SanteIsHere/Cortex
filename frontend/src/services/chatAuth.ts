import { auth } from './firebase';
import { chatTokenProvider } from './chatIdentity';
export function freshChatToken(uid: string, forceRefresh = false): Promise<string> {
  return chatTokenProvider(uid, () => auth?.currentUser ?? null)(forceRefresh);
}

export function isCurrentChatUser(uid: string): boolean { return auth?.currentUser?.uid === uid; }
