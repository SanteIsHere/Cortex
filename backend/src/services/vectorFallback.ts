/** Pure transport-injected upstream Gemini attempt policy. No live SDK client on import. */
import {performance} from 'node:perf_hooks';
import type {GenerateContentParameters,GenerateContentResponse,ThinkingConfig} from '@google/genai';
import {DatabaseError} from '../database/errors';
import {withVectorExecution} from './vectorExecution';
import {ChatProviderError} from './chatProviderError';
import {fenceVectorProvider,runVectorProvider,VectorProviderFailure} from './vectorProvider';
import {currentVectorDeadline} from './vectorExecution';
export interface VectorAttempt {model:string;timeoutMs:number;delayMs?:number;thinkingConfig?:ThinkingConfig}
export const VECTOR_GENERATION_BUDGET_MS=28000;
export const VECTOR_MIN_ATTEMPT_MS=10000;
export function isEligibleVectorFallback(error:unknown):boolean {
 if(!(error instanceof Error))return false;
 if(['TimeoutError','AbortError','RequestTimeoutError'].includes(error.name))return true;
 const status=(error as {status?:number}).status;
 return status===429 || (typeof status==='number' && status>=500);
}
class AttemptFailure extends ChatProviderError {
 constructor(readonly eligible:boolean,readonly outcome:'timeout'|'failed'){super(outcome==='timeout'?'PROVIDER_TIMEOUT':'PROVIDER_FAILED');}
}
/** Per-attempt log record: model name, timing and token counts only, never prompt or reply text. */
export interface VectorAttemptReport {
 attempt:number;model:string;outcome:'ok'|'failed'|'timeout'|'cancelled';elapsedMs:number;
 promptTokens?:number;thoughtTokens?:number;outputTokens?:number;
}
/** Token counts from a successful response, for benchmarking; fields Gemini omits are left out. */
function usageCounts(response?:GenerateContentResponse):Pick<VectorAttemptReport,'promptTokens'|'thoughtTokens'|'outputTokens'> {
 const usage=response?.usageMetadata;if(!usage)return {};
 const count=(value:unknown)=>typeof value==='number'&&Number.isFinite(value)?value:undefined;
 const counts={promptTokens:count(usage.promptTokenCount),thoughtTokens:count(usage.thoughtsTokenCount),outputTokens:count(usage.candidatesTokenCount)};
 return Object.fromEntries(Object.entries(counts).filter(([,value])=>value!==undefined));
}
export function createVectorFallback(transport:(request:GenerateContentParameters)=>Promise<GenerateContentResponse>,attempts:readonly VectorAttempt[],options:{now?:()=>number;report?:(record:Readonly<VectorAttemptReport>)=>void}={}) {
 const now=options.now??(()=>performance.now());
 return (request:Omit<GenerateContentParameters,'model'>):Promise<GenerateContentResponse> => {
  const cutoff=now()+VECTOR_GENERATION_BUDGET_MS;
  const report=(attempt:number,outcome:VectorAttemptReport['outcome'],start:number,response?:GenerateContentResponse)=>{try{options.report?.(Object.freeze({attempt,model:attempts[attempt-1].model,outcome,elapsedMs:Math.max(0,Math.round(now()-start)),...usageCounts(response)}));}catch{/* Diagnostics cannot change results. */}};
  return withVectorExecution({optionalSignal:request.config?.abortSignal},()=>runVectorProvider('gemini',async()=>{
   let lastError:unknown=new VectorProviderFailure('gemini','timeout');
   for(let index=0;index<attempts.length;index++){
    fenceVectorProvider('gemini');
    const attempt=attempts[index];
    if(attempt.delayMs){await runVectorProvider('gemini',()=>new Promise<void>(resolve=>setTimeout(resolve,attempt.delayMs)),{timeoutMs:Math.max(1,cutoff-now()),report:()=>{}});}
    fenceVectorProvider('gemini');
    const remaining=Math.min(cutoff-now(),currentVectorDeadline()?.remainingMs()??Infinity);
    if(remaining<VECTOR_MIN_ATTEMPT_MS)break;
    const start=now(),timeoutMs=Math.floor(Math.min(attempt.timeoutMs,remaining));
    try{
     const response=await runVectorProvider('gemini',async signal=>{
      try{return await transport({...request,model:attempt.model,config:{...request.config,...(attempt.thinkingConfig?{thinkingConfig:attempt.thinkingConfig}:{}),abortSignal:signal,httpOptions:{...request.config?.httpOptions,timeout:timeoutMs}}});}
      catch(error){if(error instanceof DatabaseError || error instanceof ChatProviderError)throw error;
       const timeout=error instanceof Error && (['TimeoutError','AbortError','RequestTimeoutError'].includes(error.name)||('status' in error&&error.status===504));
       throw new AttemptFailure(isEligibleVectorFallback(error),timeout?'timeout':'failed');}
     },{timeoutMs,now,report:()=>{}});
     report(index+1,'ok',start,response);return response;
    }catch(error){
     report(index+1,error instanceof VectorProviderFailure?error.outcome:error instanceof AttemptFailure?error.outcome:'failed',start);
     // A model's timer may allow fallback. Parent interruption never does.
     fenceVectorProvider('gemini');lastError=error;
     if(!(error instanceof AttemptFailure&&error.eligible) && !(error instanceof VectorProviderFailure&&error.outcome==='timeout'))break;
    }
   }
   throw lastError;
  },{timeoutMs:VECTOR_GENERATION_BUDGET_MS,now,report:()=>{}}));
 };
}
