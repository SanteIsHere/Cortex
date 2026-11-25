/** Inert monotonic deadline capabilities. No watchdog, timer, request header or production default. */
import {performance} from 'node:perf_hooks';
export class VectorDeadlineInterrupted extends Error {
  constructor(readonly reason: 'timeout' | 'cancelled') {super('Vector processing budget is unavailable.');}
}
export interface VectorDeadline {
  readonly signal?: AbortSignal;
  remainingMs(): number;
  checkActive(): void;
  /** A nested cap can shorten a budget, never extend its parent's absolute cutoff. */
  cap(milliseconds: number): VectorDeadline;
}
const duration = (ms: number) => {
  if (!Number.isFinite(ms) || ms <= 0 || ms > 2147483647) throw new RangeError('Invalid Vector budget.');
  return ms;
};
function at(expires: number, now: () => number, signal?: AbortSignal): VectorDeadline {
  return Object.freeze({signal,
    remainingMs: () => Math.max(0, expires - now()),
    checkActive() {
      if (signal?.aborted) throw new VectorDeadlineInterrupted('cancelled');
      if (now() >= expires) throw new VectorDeadlineInterrupted('timeout');
    },
    cap: (ms: number) => at(Math.min(expires, now() + duration(ms)), now, signal),
  });
}
/** One local stage cutoff, optionally intersected with the request cutoff by its caller. */
export function createVectorStageDeadline(timeoutMs: number, now: () => number = () => performance.now()): VectorDeadline {
  return at(now() + duration(timeoutMs), now);
}
/** Explicit caller policy only: finalization reserve is provisional and must be measured. */
export function createVectorProcessingBudget(options: {timeoutMs: number; finalizationReserveMs: number; now?: () => number; signal?: AbortSignal}) {
  const total = duration(options.timeoutMs), reserve = duration(options.finalizationReserveMs);
  if (reserve >= total) throw new RangeError('Insufficient Vector processing budget.');
  const now = options.now ?? (() => performance.now()), started = now();
  if (!Number.isFinite(started)) throw new RangeError('Invalid Vector clock.');
  return Object.freeze({
    // Processing/enrichment must stop before the reserved tail; finalization/reconciliation share the root cutoff.
    processing: at(started + total - reserve, now, options.signal),
    finalization: at(started + total, now, options.signal),
  });
}
