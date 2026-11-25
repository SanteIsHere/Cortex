import { boundedRequest, assertRequestActive, RequestInterrupted, type RequestOptions } from './boundedRequest';

/** Includes token acquisition, transport and response parsing; unrelated requests retain their default. */
export const VECTOR_REQUEST_TIMEOUT_MS = 60000;
export class ChatApiError extends Error {
  constructor(public readonly status: number, public readonly code: string, message: string) { super(message); }
}
export class ChatNetworkError extends Error {
  constructor() { super('Could not reach Vector. Check your connection.'); }
}
/** Local monotonic deadline only; never transmitted in headers or request bodies. */
export interface VectorRequestDeadline { remainingMs(): number }
export type VectorRequestOptions = Pick<RequestOptions, 'clock' | 'timeoutMs'> & { now?: () => number };
const elapsedNow = () => typeof globalThis.performance?.now === 'function' ? globalThis.performance.now() : Date.now();
export function vectorRequest<T>(operation: (signal: AbortSignal, deadline: VectorRequestDeadline) => Promise<T>, signal: AbortSignal, options: VectorRequestOptions = {}): Promise<T> {
  const now = options.now ?? elapsedNow, started = now(), timeoutMs = options.timeoutMs ?? VECTOR_REQUEST_TIMEOUT_MS;
  if (!Number.isFinite(started)) throw new Error('Invalid Vector clock.');
  let elapsed = 0;
  const deadline: VectorRequestDeadline = Object.freeze({ remainingMs() {
    const current = now();
    if (!Number.isFinite(current)) throw new Error('Invalid Vector clock.');
    // Even fallback clock regressions must never increase the local allowance.
    elapsed = Math.max(elapsed, current - started, 0);
    return Math.max(0, Math.floor(timeoutMs - elapsed));
  }});
  return boundedRequest(async requestSignal => {
    assertVectorRequestActive(requestSignal, deadline);
    try { return await operation(requestSignal, deadline); }
    finally { assertVectorRequestActive(requestSignal, deadline); } // Includes parsing, even when timer delivery is delayed.
  }, { ...options, signal, timeoutMs });
}
function assertVectorRequestActive(signal: AbortSignal, deadline?: VectorRequestDeadline): void {
  assertRequestActive(signal);
  if (deadline && deadline.remainingMs() <= 0) throw new RequestInterrupted('timeout');
}
export async function vectorToken(getToken: (force?: boolean) => Promise<string>, force: boolean, signal: AbortSignal, deadline?: VectorRequestDeadline): Promise<string> {
  assertVectorRequestActive(signal, deadline);
  try {
    const token = await getToken(force);
    assertVectorRequestActive(signal, deadline); // A token resolving after the deadline must never start a request.
    if (!token) throw new ChatApiError(401, 'UNAUTHORIZED', 'Please sign in again.');
    return token;
  } catch (error) {
    assertVectorRequestActive(signal, deadline);
    if (error instanceof ChatApiError || error instanceof RequestInterrupted) throw error;
    if (error && typeof error === 'object' && 'code' in error && error.code === 'auth/network-request-failed') throw new ChatNetworkError();
    throw new ChatApiError(401, 'AUTHENTICATION_FAILED', 'Could not verify your session. Please sign in again.');
  }
}
export async function vectorFetch(fetcher: typeof fetch, url: string, init: RequestInit, signal: AbortSignal, deadline?: VectorRequestDeadline): Promise<Response> {
  assertVectorRequestActive(signal, deadline);
  try { const response = await fetcher(url, { ...init, signal }); assertVectorRequestActive(signal, deadline); return response; }
  catch { assertVectorRequestActive(signal, deadline); throw new ChatNetworkError(); }
}
export async function vectorJson(response: Response, signal: AbortSignal): Promise<any> {
  let data: any;
  try { data = await response.json(); }
  catch {
    assertRequestActive(signal);
    if (response.ok) throw new ChatApiError(502, 'INVALID_RESPONSE', 'Vector returned an invalid response.');
    data = {};
  }
  assertRequestActive(signal);
  if (!response.ok) throw new ChatApiError(response.status, typeof data?.code === 'string' ? data.code : 'CHAT_REQUEST_FAILED',
    typeof data?.error === 'string' ? data.error : 'Chat request failed.');
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new ChatApiError(502, 'INVALID_RESPONSE', 'Vector returned an invalid response.');
  return data;
}
/** UI copy is deliberately independent of raw Firebase/transport/provider error messages. */
export function vectorFailureMessage(error: unknown, saved = false): string {
  if (error instanceof RequestInterrupted) return error.kind === 'cancelled' ? 'Vector request cancelled.'
    : saved ? 'Vector took too long to respond. Check this turn’s status before retrying.'
      : 'Vector took too long to respond. The server may still be processing your message.';
  if (error instanceof ChatNetworkError) return saved ? 'Could not reach Vector. Check your connection, then check this turn’s status.' : error.message;
  if (error instanceof ChatApiError) {
    if (error.status === 401) return 'Your session could not be verified. Please sign in again.';
    if (error.status === 403) return 'Your account cannot access Vector. Sign in again or contact your team.';
    if (error.code === 'INVALID_RESPONSE') return 'Vector returned an invalid response. Please try again later.';
    if (error.status === 409) return error.code === 'RETRY_LIMIT_REACHED' ? 'This turn has reached its retry limit. Start a new message.' : 'This conversation changed. Reload it before continuing.';
    if (error.status === 429) return 'Vector is busy. Please try again later.';
    return `Vector request failed (HTTP ${error.status}). Please try again later.`;
  }
  return 'Vector is unavailable. Please try again later.';
}
