/** Vector-only connection ownership. Inert until explicitly instantiated; no global pool/config imports. */
import { performance } from 'node:perf_hooks';
import {currentVectorDeadline, intersectVectorDeadlines} from '../services/vectorExecution';
import {VectorDeadlineInterrupted, type VectorDeadline} from '../services/vectorDeadline';
import {vectorAdmissionFor, type VectorConnectionAdmission, type VectorAcquisitionTracking} from './vectorAdmission';

export type VectorDatabaseStage = 'acquire' | 'read' | 'write' | 'begin' | 'work' | 'commit' | 'rollback' | 'dispose';
export class VectorDatabaseInterrupted extends Error {
  readonly code = 'VECTOR_DATABASE_INTERRUPTED';
  constructor(readonly reason: 'timeout' | 'cancelled', readonly stage: VectorDatabaseStage, readonly outcomeUncertain: boolean) {
    super('Vector database operation could not be confirmed.');
  }
}
export class VectorDatabaseUsageError extends Error {
  constructor() { super('Invalid Vector database operation or connection lifecycle.'); }
}
export type VectorDatabaseValue = string | number | bigint | boolean | Date | null | Buffer | Uint8Array
  | VectorDatabaseValue[] | { [key: string]: VectorDatabaseValue };
/** Structurally compatible with mysql2's promise PoolConnection. Raw connections are never given to work callbacks. */
export interface VectorDriverConnection {
  query(sql: string, values?: VectorDatabaseValue[]): Promise<unknown>;
  execute(sql: string, values?: VectorDatabaseValue[]): Promise<unknown>;
  beginTransaction(): Promise<void>;
  commit(): Promise<void>;
  rollback(): Promise<void>;
  release(): void;
  destroy(): void;
}
export interface VectorDriverPool { getConnection(): Promise<VectorDriverConnection> }
export interface VectorDatabaseClock {
  now(): number;
  set(callback: () => void, milliseconds: number): unknown;
  clear(handle: unknown): void;
}
export interface VectorDatabaseLimits {
  /** Relative to scope creation, never reset by subsequent statements or reconciliation. */
  timeoutMs: number;
  acquireTimeoutMs: number;
  statementTimeoutMs: number;
  signal?: AbortSignal;
  /** Optional inherited absolute cutoff; inert until a caller explicitly supplies it. */
  deadline?: VectorDeadline;
}
export interface VectorStatements {
  /** Results keep the driver's [rows/result, fields] shape; use parameters for values. */
  read<T = unknown>(sql: string, values?: readonly VectorDatabaseValue[]): Promise<T>;
  write<T = unknown>(sql: string, values?: readonly VectorDatabaseValue[]): Promise<T>;
}
export interface VectorDatabaseScope extends VectorStatements {
  transaction<T>(work: (connection: VectorStatements) => Promise<T>): Promise<T>;
  /** Bounds a nontransactional algorithm (including non-SQL awaits) by this scope's original cutoff. */
  run<T>(work: (statements: VectorStatements) => Promise<T>): Promise<T>;
  /** Synchronous fence for retry waits and dependent application work; never extends the scope. */
  checkActive(): void;
  dispose(): void;
}
const clock: VectorDatabaseClock = {
  now: () => performance.now(),
  set: (callback, ms) => setTimeout(callback, ms),
  clear: handle => clearTimeout(handle as ReturnType<typeof setTimeout>),
};
type TransactionState = 'none' | 'starting' | 'active' | 'committing' | 'done';
interface Owned {
  raw: VectorDriverConnection;
  closed: boolean;
  inFlight: boolean;
  writing: boolean;
  transaction: TransactionState;
  failure?: unknown;
  listeners: Set<(error: unknown) => void>;
}
/** The caller chooses budgets. This module does not change live routes, global pool settings or retry policy. */
export function createVectorDatabase(pool: VectorDriverPool, timer: VectorDatabaseClock = clock, admission: VectorConnectionAdmission = vectorAdmissionFor(pool)) {
  return {
    scope(limits: VectorDatabaseLimits): VectorDatabaseScope {
      const { timeoutMs, acquireTimeoutMs, statementTimeoutMs, signal, deadline: explicitDeadline } = limits;
      const inherited = intersectVectorDeadlines(explicitDeadline, currentVectorDeadline());
      for (const ms of [timeoutMs, acquireTimeoutMs, statementTimeoutMs]) {
        if (!Number.isFinite(ms) || ms <= 0 || ms > 2147483647) throw new VectorDatabaseUsageError();
      }
      const deadline = timer.now() + timeoutMs;
      if (!Number.isFinite(deadline)) throw new VectorDatabaseUsageError();
      const owned = new Set<Owned>(), cancellation = new AbortController();
      let disposed = false;
      let callbackInterruption: 'timeout' | 'cancelled' | undefined;
      const uncertain = (h?: Owned) => !!h && (h.writing || !['none', 'done'].includes(h.transaction));
      const interrupted = (reason: 'timeout' | 'cancelled', stage: VectorDatabaseStage, h?: Owned) =>
        new VectorDatabaseInterrupted(reason, stage, uncertain(h));
      const discard = (h: Owned, failure?: unknown) => {
        if (h.closed) return;
        h.closed = true; h.failure = failure; owned.delete(h);
        // Public mysql2 PoolConnection.destroy() removes it from the pool. Never fall back to release().
        try { h.raw.destroy(); } catch { /* Cleanup must not replace the original error or release unsafe state. */ }
        for (const listener of [...h.listeners]) listener(failure ?? new VectorDatabaseUsageError());
      };
      const check = (stage: VectorDatabaseStage, h?: Owned) => {
        if (h?.closed) throw h.failure ?? new VectorDatabaseUsageError();
        if (disposed || cancellation.signal.aborted || signal?.aborted) throw interrupted('cancelled', stage, h);
        try { inherited?.checkActive(); } catch (error) {
          if (error instanceof VectorDeadlineInterrupted) throw interrupted(error.reason, stage, h);
          throw error;
        }
        if (timer.now() >= deadline) throw interrupted('timeout', stage, h);
      };
      /** Observe every eventual settlement, including late acquisition/rejection; no dangling race rejection. */
      function bounded<T>(stage: VectorDatabaseStage, budget: number, operation: () => Promise<T>, h?: Owned,
        lateValue?: (value: T) => void, onFailure?: (error: unknown) => void): Promise<T> {
        return new Promise<T>((resolve, reject) => {
          let settled = false, timeout: unknown;
          const expires = Math.min(deadline, timer.now() + budget, timer.now() + (inherited?.remainingMs() ?? Infinity));
          const cleanup = () => {
            if (timeout !== undefined) timer.clear(timeout);
            signal?.removeEventListener('abort', abort); inherited?.signal?.removeEventListener('abort', abort); cancellation.signal.removeEventListener('abort', abort);
            h?.listeners.delete(fail);
          };
          const fail = (error: unknown) => {
            if (settled) return;
            settled = true; cleanup();
            try { onFailure?.(error); } catch { /* Monitoring cannot affect cleanup or request results. */ }
            if (h && (stage !== 'work' || error instanceof VectorDatabaseInterrupted)) discard(h, error);
            reject(error);
          };
          const abort = () => fail(interrupted(callbackInterruption ?? 'cancelled', stage, h));
          try { check(stage, h); } catch (error) { fail(error); return; }
          signal?.addEventListener('abort', abort, { once: true }); inherited?.signal?.addEventListener('abort', abort, { once: true }); cancellation.signal.addEventListener('abort', abort, { once: true });
          h?.listeners.add(fail);
          timeout = timer.set(() => fail(interrupted('timeout', stage, h)), Math.max(0, expires - timer.now()));
          Promise.resolve().then(() => { check(stage, h); return operation(); }).then(value => {
            if (settled) { try { lateValue?.(value); } catch { /* No unsafe release or unobserved cleanup rejection. */ } return; }
            try {
              check(stage, h);
              if (timer.now() >= expires) throw interrupted('timeout', stage, h);
            } catch (error) {
              try { lateValue?.(value); } catch { /* Preserve the original interruption. */ }
              fail(error); return;
            }
            settled = true; cleanup(); resolve(value);
          }, fail);
        });
      }
      async function acquire(): Promise<Owned> {
        let tracking: VectorAcquisitionTracking | undefined;
        const raw = await bounded('acquire', acquireTimeoutMs, () => {
          let remainingMs: number | undefined;
          try { remainingMs=Math.max(0,Math.min(acquireTimeoutMs,deadline-timer.now(),inherited?.remainingMs()??Infinity)); }
          catch { /* Optional diagnostic metadata cannot prevent the already-authorized acquisition. */ }
          return admission.acquire(observation => {tracking=observation;return pool.getConnection();},remainingMs);
        }, undefined, c => {
          // Keep the original destroy-only late cleanup. Record outcome without exposing connection/error data.
          try { c.destroy();try{tracking?.lateCleanup('succeeded');}catch{/* Diagnostics are best effort. */} }
          catch { try{tracking?.lateCleanup('failed');}catch{/* Never replace request outcomes. */} }
        }, error => {if(error instanceof VectorDatabaseInterrupted)tracking?.interrupted(error.reason);});
        const h: Owned = { raw, closed: false, inFlight: false, writing: false, transaction: 'none', listeners: new Set() };
        owned.add(h);
        try { check('acquire', h); return h; } catch (error) { discard(h, error); throw error; }
      }
      const finish = (h: Owned) => {
        if (h.closed) return;
        if (h.inFlight || !['none', 'done'].includes(h.transaction)) { discard(h); return; }
        h.closed = true; owned.delete(h);
        try { h.raw.release(); } catch { try { h.raw.destroy(); } catch { /* Never retry a release. */ } }
      };
      async function statement<T>(h: Owned, mode: 'read' | 'write', sql: string, values: readonly VectorDatabaseValue[] = []): Promise<T> {
        try {
          check(mode, h);
          // No DDL, session changes or manual transaction control through the callback facade.
          const verb = sql.trimStart().match(/^(SELECT|SHOW|EXPLAIN|INSERT|UPDATE|DELETE)\b/i)?.[1].toUpperCase();
          if (sql.includes(';') || !(mode === 'read' ? ['SELECT'] : ['INSERT', 'UPDATE', 'DELETE']).includes(verb ?? '')) throw new VectorDatabaseUsageError();
          if (h.inFlight) throw new VectorDatabaseUsageError();
          h.inFlight = true; h.writing = mode === 'write';
          return await bounded(mode, statementTimeoutMs, () => {
            check(mode, h);
            return mode === 'read' ? h.raw.query(sql, [...values]) : h.raw.execute(sql, [...values]);
          }, h) as T;
        } catch (error) { discard(h, error); throw error; }
        finally { h.inFlight = false; h.writing = false; }
      }
      /** Attach an observer even if a misbehaving callback forgets to await its statement. */
      const observe = <T>(promise: Promise<T>) => { void promise.catch(() => {}); return promise; };
      const facade = (h: Owned): VectorStatements => Object.freeze({
        read: <T>(sql: string, values?: readonly VectorDatabaseValue[]) => observe(statement<T>(h, 'read', sql, values)),
        write: <T>(sql: string, values?: readonly VectorDatabaseValue[]) => observe(statement<T>(h, 'write', sql, values)),
      });
      async function single<T>(mode: 'read' | 'write', sql: string, values?: readonly VectorDatabaseValue[]): Promise<T> {
        const h = await acquire();
        try { return await statement<T>(h, mode, sql, values); } finally { finish(h); }
      }
      async function control(h: Owned, stage: 'begin' | 'commit' | 'rollback', operation: () => Promise<void>) {
        check(stage, h);
        if (h.inFlight) { const error = new VectorDatabaseUsageError(); discard(h, error); throw error; }
        h.inFlight = true;
        try { await bounded(stage, statementTimeoutMs, operation, h); } finally { h.inFlight = false; }
      }
      const scope: VectorDatabaseScope = Object.freeze({
        checkActive: () => check('work'),
        read: <T>(sql: string, values?: readonly VectorDatabaseValue[]) => single<T>('read', sql, values),
        write: <T>(sql: string, values?: readonly VectorDatabaseValue[]) => single<T>('write', sql, values),
        async run<T>(work: (statements: VectorStatements) => Promise<T>): Promise<T> {
          let interruptedWrite = false;
          try { return await bounded('work', deadline - timer.now(), () => work(Object.freeze({read: scope.read, write: scope.write})), undefined, undefined, error => {
            if (error instanceof VectorDatabaseInterrupted) callbackInterruption = error.reason;
            interruptedWrite = [...owned].some(handle => uncertain(handle));
          }); }
          catch (error) {
            if (error instanceof VectorDatabaseInterrupted && (interruptedWrite || error.outcomeUncertain)) {
              throw new VectorDatabaseInterrupted(error.reason, error.stage, true);
            }
            throw error;
          } finally { scope.dispose(); }
        },
        async transaction<T>(work: (connection: VectorStatements) => Promise<T>): Promise<T> {
          const h = await acquire();
          try {
            h.transaction = 'starting'; await control(h, 'begin', () => h.raw.beginTransaction()); h.transaction = 'active';
            try {
              const result = await bounded('work', deadline - timer.now(), () => work(facade(h)), h);
              check('commit', h);
              h.transaction = 'committing'; await control(h, 'commit', () => h.raw.commit()); h.transaction = 'done';
              return result;
            } catch (original) {
              // Never issue rollback concurrently with an operation or after a lost COMMIT acknowledgement.
              if (!h.closed && !h.inFlight && h.transaction === 'active') {
                try { await control(h, 'rollback', () => h.raw.rollback()); h.transaction = 'done'; }
                catch { discard(h, original); }
              }
              throw original;
            }
          } finally { finish(h); }
        },
        dispose() {
          if (disposed) return;
          disposed = true;
          for (const h of [...owned]) discard(h, interrupted('cancelled', 'dispose', h));
          cancellation.abort();
        },
      });
      return scope;
    },
  };
}
