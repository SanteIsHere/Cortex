/** Trusted server-side Vector context. No default timeout, watchdog or client-header parsing. */
import {AsyncLocalStorage} from 'node:async_hooks';
import type {VectorDeadline} from './vectorDeadline';
export interface VectorExecution {
  retainResponse?: (response:unknown)=>void;
  processingDeadline?: VectorDeadline;
  finalizationDeadline?: VectorDeadline;
  optionalSignal?: AbortSignal;

}
interface Context extends VectorExecution {finalizing?: boolean}
const execution = new AsyncLocalStorage<Context>();
export function intersectVectorDeadlines(...values: (VectorDeadline | undefined)[]): VectorDeadline | undefined {
  const deadlines = [...new Set(values.filter((value): value is VectorDeadline => !!value))];
  if (!deadlines.length) return undefined;
  if (deadlines.length === 1) return deadlines[0];
  const signals = deadlines.flatMap(d => d.signal ? [d.signal] : []);
  return Object.freeze({signal: signals.length ? AbortSignal.any(signals) : undefined,
    remainingMs: () => Math.min(...deadlines.map(d => d.remainingMs())),
    checkActive: () => {for (const d of deadlines) d.checkActive();},
    cap: (ms: number) => intersectVectorDeadlines(...deadlines.map(d => d.cap(ms)))!,
  });
}
export function withVectorExecution<T>(context: VectorExecution, work: () => T): T {
  const parent = execution.getStore();
  const signals = [parent?.optionalSignal, context.optionalSignal].filter((s): s is AbortSignal => !!s);
  return execution.run({...parent,
    retainResponse:context.retainResponse??parent?.retainResponse,
    processingDeadline: intersectVectorDeadlines(parent?.processingDeadline, context.processingDeadline),
    finalizationDeadline: intersectVectorDeadlines(parent?.finalizationDeadline, context.finalizationDeadline),
    optionalSignal: signals.length ? AbortSignal.any(signals) : undefined,
  }, work);
}
export function currentVectorDeadline(): VectorDeadline | undefined {
  const context = execution.getStore();
  return context?.finalizing ? context.finalizationDeadline ?? context.processingDeadline : context?.processingDeadline;
}
export function currentVectorOptionalSignal(): AbortSignal | undefined {return execution.getStore()?.optionalSignal;}
export function vectorOptionalSignal(local?: AbortSignal): AbortSignal | undefined {
  const signals = [local, currentVectorOptionalSignal()].filter((s): s is AbortSignal => !!s);
  return signals.length ? AbortSignal.any(signals) : undefined;
}
export function withVectorFinalization<T>(work: () => T): T {
  return execution.run({...execution.getStore(), finalizing: true}, work);
}
export function checkVectorProcessingActive(): void {
  currentVectorOptionalSignal()?.throwIfAborted();
  currentVectorDeadline()?.checkActive();
}

/** Used only to preserve existing non-Vector provider behavior. */
export function hasVectorExecution(): boolean {return execution.getStore() !== undefined;}


/** Trusted shared work owns its lifetime independently of individual subscribers. */
export function withIndependentVectorExecution<T>(context: VectorExecution, work: () => T): T {
  return execution.run({...context}, work);
}

/** Only trusted orchestration supplies this callback; detach/validation occur at the receiver. */
export function retainVectorResponse(value:unknown):void {execution.getStore()?.retainResponse?.(value);}
