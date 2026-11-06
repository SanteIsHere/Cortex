export const REQUEST_TIMEOUT_MS = 30000;
export class RequestInterrupted extends Error {
  constructor(public readonly kind: 'timeout' | 'cancelled') {
    super(kind === 'timeout' ? 'Request timed out. Its outcome could not be confirmed.' : 'Request cancelled. It may already have reached the server.');
  }
}
export interface RequestClock { set(callback: () => void, milliseconds: number): unknown; clear(handle: unknown): void }
export interface RequestOptions { signal?: AbortSignal; timeoutMs?: number; clock?: RequestClock }
const clock: RequestClock = { set: (callback, milliseconds) => setTimeout(callback, milliseconds), clear: handle => clearTimeout(handle as ReturnType<typeof setTimeout>) };
export function assertRequestActive(signal?: AbortSignal): void {
  if (signal?.aborted) throw new RequestInterrupted('cancelled');
}
/** Hard UI deadline covers token lookup, fetch and body parsing, even if a dependency ignores abort. No retries. */
export async function boundedRequest<T>(operation: (signal: AbortSignal) => Promise<T>, options: RequestOptions = {}): Promise<T> {
  assertRequestActive(options.signal);
  const milliseconds = options.timeoutMs ?? REQUEST_TIMEOUT_MS;
  if (!Number.isFinite(milliseconds) || milliseconds < 1 || milliseconds > 60000) throw new Error('Invalid request deadline.');
  const timerClock = options.clock ?? clock, controller = new AbortController();
  let rejectInterrupted!: (error: RequestInterrupted) => void;
  const interrupted = new Promise<never>((_resolve, reject) => { rejectInterrupted = reject; });
  const interrupt = (kind: 'timeout' | 'cancelled') => {
    // Reject the sanitized error before aborting fetch, whose rejection may otherwise win the race.
    rejectInterrupted(new RequestInterrupted(kind)); controller.abort();
  };
  const cancel = () => interrupt('cancelled');
  options.signal?.addEventListener('abort', cancel, { once: true });
  const timer = timerClock.set(() => interrupt('timeout'), milliseconds);
  try {
    return await Promise.race([Promise.resolve().then(() => { assertRequestActive(controller.signal); return operation(controller.signal); }), interrupted]);
  } finally {
    timerClock.clear(timer); options.signal?.removeEventListener('abort', cancel);
  }
}
export interface RequestAttempt { signal: AbortSignal; controller: AbortController }
/** Cancel and stale finally blocks cannot release or publish a newer attempt. */
export class RequestScope {
  private active: RequestAttempt | null = null;
  begin(): RequestAttempt {
    this.cancel(); const controller = new AbortController();
    return this.active = { controller, signal: controller.signal };
  }
  current(attempt: RequestAttempt): boolean { return this.active === attempt && !attempt.signal.aborted; }
  finish(attempt: RequestAttempt): boolean {
    if (this.active !== attempt) return false;
    this.active = null; return true;
  }
  cancel(): boolean {
    const attempt = this.active; this.active = null; attempt?.controller.abort(); return !!attempt;
  }
}
