/** Vector acquisitions only. Does not change the shared pool or remove mysql2 queue entries. */
import {performance} from 'node:perf_hooks';
export class VectorAdmissionRejected extends Error {
  readonly code = 'VECTOR_DATABASE_BUSY';
  constructor(){super('Vector database capacity is temporarily unavailable.');}
}
export type VectorAcquisitionInterruption = 'timeout' | 'cancelled';
/** Observation only: no connection, SQL, cancellation or capacity-release capability. */
export interface VectorAcquisitionTracking {
  interrupted(reason: VectorAcquisitionInterruption): void;
  lateCleanup(outcome: 'succeeded' | 'failed'): void;
}
export interface VectorAdmissionMetrics {
  outstanding: number; limit: number; activeAcquisitions: number;
  timedOutUnsettled: number; cancelledUnsettled: number; overdueUnsettled: number;
  saturated: boolean; oldestOutstandingMs: number; oldestAbandonedMs: number;
  admittedTotal: number; settledTotal: number; acquisitionFailuresTotal: number;
  saturationTotal: number; rejectedTotal: number; timedOutTotal: number; cancelledTotal: number;
  deadlineExceededTotal: number; lateCleanupAttemptsTotal: number; lateCleanupSucceededTotal: number; lateCleanupFailedTotal: number;
  monitoringFailuresTotal: number; monitoringSkippedTotal: number;
}
export interface VectorConnectionAdmission {
  acquire<T>(start: (tracking: VectorAcquisitionTracking) => Promise<T>, remainingMs?: number): Promise<T>;
  snapshot(): Readonly<{outstanding: number; limit: number}>;
  diagnostics(): Readonly<VectorAdmissionMetrics>;
  /** Explicit, trusted out-of-band sampler. At most one in-flight sink; never awaited by acquisition. */
  report(sink: (metrics: Readonly<VectorAdmissionMetrics>) => unknown): void;
}
interface Attempt {started: number; deadline?: number; reason?: VectorAcquisitionInterruption; overdue: boolean; cleanup: boolean}
export function createVectorConnectionAdmission(limit: number, options: {now?: () => number} = {}): VectorConnectionAdmission {
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 1024) throw new RangeError('Invalid Vector admission limit.');
  const attempts=new Set<Attempt>(), now=options.now??(()=>performance.now());
  let lastNow=0,reporting=false;
  const counts={admittedTotal:0,settledTotal:0,acquisitionFailuresTotal:0,saturationTotal:0,rejectedTotal:0,timedOutTotal:0,cancelledTotal:0,
    deadlineExceededTotal:0,lateCleanupAttemptsTotal:0,lateCleanupSucceededTotal:0,lateCleanupFailedTotal:0,monitoringFailuresTotal:0,monitoringSkippedTotal:0};
  const increment=(key:keyof typeof counts)=>{counts[key]=Math.min(Number.MAX_SAFE_INTEGER,counts[key]+1);};
  // Instrumentation failure must not reject an acquisition or change its original error/outcome.
  const time=()=>{try{const value=now();if(!Number.isFinite(value)||value<0)throw new Error();lastNow=Math.max(lastNow,value);}catch{increment('monitoringFailuresTotal');}return lastNow;};
  const age=(started:number,current:number)=>Math.min(Number.MAX_SAFE_INTEGER,Math.max(0,current-started));
  const observeOverdue=(attempt:Attempt,current:number)=>{
    const overdue=attempt.deadline!==undefined&&current>=attempt.deadline;
    if(overdue&&!attempt.overdue){attempt.overdue=true;increment('deadlineExceededTotal');}
    return attempt.overdue;
  };
  const diagnostics=():Readonly<VectorAdmissionMetrics>=>{
    const current=time();let activeAcquisitions=0,timedOutUnsettled=0,cancelledUnsettled=0,overdueUnsettled=0,oldestOutstandingMs=0,oldestAbandonedMs=0;
    for(const attempt of attempts){
      const overdue=observeOverdue(attempt,current),elapsed=age(attempt.started,current);
      oldestOutstandingMs=Math.max(oldestOutstandingMs,elapsed);if(overdue)overdueUnsettled++;
      if(attempt.reason==='cancelled')cancelledUnsettled++;
      else if(attempt.reason==='timeout'||overdue)timedOutUnsettled++;
      else activeAcquisitions++;
      if(attempt.reason||overdue)oldestAbandonedMs=Math.max(oldestAbandonedMs,elapsed);
    }
    return Object.freeze({...counts,outstanding:attempts.size,limit,activeAcquisitions,timedOutUnsettled,cancelledUnsettled,overdueUnsettled,
      saturated:attempts.size===limit,oldestOutstandingMs,oldestAbandonedMs});
  };
  return Object.freeze({
    async acquire<T>(start:(tracking:VectorAcquisitionTracking)=>Promise<T>,remainingMs?:number):Promise<T>{
      if(attempts.size>=limit){increment('rejectedTotal');throw new VectorAdmissionRejected();}
      const started=time(),attempt:Attempt={started,overdue:false,cleanup:false};
      // Relative observation only, from the adapter's actual acquisition cutoff; never a new timeout policy.
      if(typeof remainingMs==='number'&&Number.isFinite(remainingMs)&&remainingMs>=0)attempt.deadline=started+remainingMs;
      attempts.add(attempt);increment('admittedTotal');if(attempts.size===limit)increment('saturationTotal');
      const tracking:VectorAcquisitionTracking=Object.freeze({
        interrupted(reason:VectorAcquisitionInterruption){
          if((reason!=='timeout'&&reason!=='cancelled')||attempt.reason)return;
          attempt.reason=reason;increment(reason==='timeout'?'timedOutTotal':'cancelledTotal');
          if(reason==='timeout'&&!attempt.overdue){attempt.overdue=true;increment('deadlineExceededTotal');}
        },
        lateCleanup(outcome:'succeeded'|'failed'){
          if((outcome!=='succeeded'&&outcome!=='failed')||attempt.cleanup)return;
          attempt.cleanup=true;increment('lateCleanupAttemptsTotal');increment(outcome==='succeeded'?'lateCleanupSucceededTotal':'lateCleanupFailedTotal');
        },
      });
      // Only actual driver settlement frees capacity, including rejection/synchronous throw.
      try{return await start(tracking);}catch(error){increment('acquisitionFailuresTotal');throw error;}
      finally{observeOverdue(attempt,time());attempts.delete(attempt);increment('settledTotal');}
    },
    snapshot:()=>Object.freeze({outstanding:attempts.size,limit}),
    diagnostics,
    report(sink:(metrics:Readonly<VectorAdmissionMetrics>)=>unknown):void{
      if(reporting){increment('monitoringSkippedTotal');return;}
      reporting=true;
      try{void Promise.resolve(sink(diagnostics())).then(()=>{reporting=false;},()=>{reporting=false;increment('monitoringFailuresTotal');});}
      catch{reporting=false;increment('monitoringFailuresTotal');}
    },
  });
}
export const VECTOR_MAX_OUTSTANDING_ACQUISITIONS = 8;
const byPool = new WeakMap<object, VectorConnectionAdmission>();
/** Multiple Vector adapters for one pool share one process-local cap. Other routes are unaffected. */
export function vectorAdmissionFor(pool: object): VectorConnectionAdmission {
  let admission=byPool.get(pool);
  if (!admission) {admission=createVectorConnectionAdmission(VECTOR_MAX_OUTSTANDING_ACQUISITIONS);byPool.set(pool,admission);}
  return admission;
}
