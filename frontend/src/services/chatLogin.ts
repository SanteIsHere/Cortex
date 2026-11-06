import { boundedRequest, assertRequestActive, type RequestOptions } from './boundedRequest';
/** Only explicit login calls this sync; restoring saved chat never provisions accounts. */
export async function synchronizeLogin<T>(sync: (signal: AbortSignal) => Promise<T>, stillCurrent: () => boolean,
  complete: (result: T) => void, options: RequestOptions = {}): Promise<void> {
  if (!stillCurrent()) throw new Error('Your account changed. Please sign in again.');
  const result = await boundedRequest(sync, options);
  assertRequestActive(options.signal);
  if (!stillCurrent()) throw new Error('Your account changed. Please sign in again.');
  complete(result);
}
export function chatMayStart(visible: boolean, sessionReady: boolean, loginInProgress: boolean): boolean {
  return visible && sessionReady && !loginInProgress;
}
