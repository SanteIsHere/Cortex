import { ChatApiError } from './chatApi';
export interface ChatAuthUser { uid: string; getIdToken(forceRefresh?: boolean): Promise<string> }
export function chatTokenProvider(uid: string, currentUser: () => ChatAuthUser | null) {
  return async (forceRefresh = false): Promise<string> => {
    const user = currentUser();
    if (!user || user.uid !== uid) throw new ChatApiError(401, 'UNAUTHORIZED', 'Please sign in again.');
    const token = await user.getIdToken(forceRefresh);
    if (currentUser()?.uid !== uid) throw new ChatApiError(401, 'UNAUTHORIZED', 'Your account changed.');
    return token;
  };
}
