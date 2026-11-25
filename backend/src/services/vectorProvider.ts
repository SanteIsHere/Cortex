import {performance} from 'node:perf_hooks';
/** Supported abort propagation plus late-result fencing; no default overall watchdog or raw diagnostics. */
import {DatabaseError} from '../database/errors';
import {ChatProviderError} from './chatProviderError';
import {VectorDeadlineInterrupted} from './vectorDeadline';
import {currentVectorDeadline, currentVectorOptionalSignal, hasVectorExecution, withVectorExecution} from './vectorExecution';
export type VectorProviderStage = 'gemini' | 'twitch' | 'igdb' | 'rawg' | 'metadata' | 'difficulty' | 'vector';
export type VectorProviderOutcome = 'cancelled' | 'timeout' | 'failed';
export class VectorProviderFailure extends ChatProviderError {
  constructor(readonly stage: VectorProviderStage, readonly outcome: VectorProviderOutcome) {super(outcome === 'timeout' ? 'PROVIDER_TIMEOUT' : 'PROVIDER_FAILED');}
}
function reason(signal: AbortSignal): VectorProviderOutcome {
  return signal.reason instanceof VectorProviderFailure ? signal.reason.outcome : signal.reason instanceof Error && signal.reason.name === 'TimeoutError' ? 'timeout' : 'cancelled';
}
export function fenceVectorProvider(stage: VectorProviderStage): void {
  if (!hasVectorExecution()) return;
  const signal=currentVectorOptionalSignal();
  if(signal?.aborted)throw new VectorProviderFailure(stage,reason(signal));
  try {currentVectorDeadline()?.checkActive();}catch(error){throw new VectorProviderFailure(stage,error instanceof VectorDeadlineInterrupted?error.reason:'failed');}
}
export function reportVectorProvider(stage: VectorProviderStage, outcome: VectorProviderOutcome): void {
  console.warn('[Vector provider]',{stage,outcome});
}
export async function runVectorProvider<T>(stage: VectorProviderStage, work: (signal: AbortSignal) => Promise<T>, options: {timeoutMs?: number; onInterrupt?: () => void; report?: typeof reportVectorProvider; now?: () => number} = {}): Promise<T> {
  const deadline=currentVectorDeadline(), parent=currentVectorOptionalSignal(), controller=new AbortController();
  const report=options.report??reportVectorProvider;
  if(options.timeoutMs!==undefined && (!Number.isFinite(options.timeoutMs)||options.timeoutMs<=0||options.timeoutMs>2147483647))throw new RangeError('Invalid provider timeout.');
  const now=options.now??(()=>performance.now()), localCutoff=now()+(options.timeoutMs??Infinity);
  const check=()=>{fenceVectorProvider(stage);if(now()>=localCutoff)throw new VectorProviderFailure(stage,'timeout');};
  return new Promise<T>((resolve,reject)=>{
    let settled=false,timer:ReturnType<typeof setTimeout>|undefined;
    const cleanup=()=>{if(timer!==undefined)clearTimeout(timer);parent?.removeEventListener('abort',abort);deadline?.signal?.removeEventListener('abort',abort);};
    const fail=(error: unknown)=>{
      if(settled)return;settled=true;cleanup();
      if(error instanceof DatabaseError){reject(error);return;}
      const safe=error instanceof VectorProviderFailure?error:error instanceof ChatProviderError?error:new VectorProviderFailure(stage,'failed');
      const outcome=safe instanceof VectorProviderFailure?safe.outcome:safe.code==='PROVIDER_TIMEOUT'?'timeout':'failed';
      if(outcome!=='failed'){controller.abort(safe);try{options.onInterrupt?.();}catch{/* Cleanup cannot change the outcome. */}}
      try{report(stage,outcome);}catch{/* Diagnostics cannot affect provider results. */}reject(safe);
    };
    const abort=()=>fail(new VectorProviderFailure(stage,parent?.aborted?reason(parent):deadline?.signal?.aborted?reason(deadline.signal):'cancelled'));
    try{check();}catch(error){fail(error);return;}
    parent?.addEventListener('abort',abort,{once:true});deadline?.signal?.addEventListener('abort',abort,{once:true});
    const milliseconds=Math.min(options.timeoutMs??Infinity,deadline?.remainingMs()??Infinity);
    if(Number.isFinite(milliseconds))timer=setTimeout(()=>fail(new VectorProviderFailure(stage,'timeout')),Math.max(0,Math.ceil(milliseconds)));
    // The observer survives logical completion. A non-cooperative promise is never allowed to dispatch a late result.
    Promise.resolve().then(()=>{if(settled)throw new VectorProviderFailure(stage,'cancelled');check();return withVectorExecution({optionalSignal:controller.signal},()=>work(controller.signal));}).then(value=>{
      if(settled)return;try{check();}catch(error){fail(error);return;}
      settled=true;cleanup();resolve(value);
    },error=>{
      if(settled)return;
      try{check();}catch(interrupted){fail(interrupted);return;}
      if(error instanceof Error && (['TimeoutError','RequestTimeoutError'].includes(error.name) || ('status' in error && error.status===504))){fail(new VectorProviderFailure(stage,'timeout'));return;}
      if(error instanceof Error && error.name==='AbortError'){fail(new VectorProviderFailure(stage,'cancelled'));return;}
      fail(error);
    });
  });
}
/** The body read remains inside the abort/fence scope; never return a late body to a chained request. */
export async function providerJson<T>(stage: 'twitch' | 'igdb' | 'rawg', fetcher: typeof fetch, url: string, init: RequestInit, timeoutMs: number, httpError: (status: number) => Error): Promise<T> {
  const request=async(signal:AbortSignal)=>{
    fenceVectorProvider(stage);const response=await fetcher(url,{...init,signal});fenceVectorProvider(stage);
    if(!response.ok)throw httpError(response.status);
    const value=await response.json() as T;fenceVectorProvider(stage);return value;
  };
  if(!hasVectorExecution())return request(AbortSignal.timeout(timeoutMs));
  return runVectorProvider(stage,request,{timeoutMs});
}
