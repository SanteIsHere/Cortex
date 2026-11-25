/** TEST-ONLY hypothesis model. No middleware, environment gate, connection or production imports. */
import {createVectorProcessingBudget} from '../src/services/vectorDeadline';
export const PROPOSED_HEADER='X-Vector-Remaining-Ms';
export const CLIENT_MS=60000,SERVER_MS=45000,RESERVE_MS=10000,MARGIN_MS=5000;
export class BudgetInputError extends Error {constructor(readonly status:400|408){super('Test budget input rejected.');}}
/** Selectively reused previous allowance formula; never used by a runtime route. */
export function proposedAllowance(value:unknown,cap=SERVER_MS,reserve=RESERVE_MS):number {
 if(value===undefined)return cap;
 if(typeof value!=='string'||!/^\d{1,5}$/.test(value)||!Number.isSafeInteger(Number(value))||Number(value)<=0||Number(value)>CLIENT_MS||String(Number(value))!==value||value.startsWith('0'))throw new BudgetInputError(400);
 const result=Math.min(cap,Number(value)-MARGIN_MS);
 if(result<=reserve)throw new BudgetInputError(408);
 return result;
}
export interface TimingCase {
 saved?:boolean;count?:3|7|10;token?:number;refreshMs?:number;outbound?:number;response?:number;parse?:number;coordinated?:boolean;
 auth?:number;reservation?:number;load?:number;preferences?:number;library?:number;difficulty?:number;freeze?:number;history?:number;
 attempts?:{ms:number;outcome:'ok'|'eligible'|'invalid'}[];enrichment?:number;finalization?:number;reconciliation?:number;lostAck?:boolean;disconnect?:boolean;reserve?:number;
}
export function timing(input:TimingCase={}){
 let now=0;const trace:{stage:string;ms:number;complete:boolean}[]=[],calls={generation:0,finalization:0,reconciliation:0};const advance=(stage:string,ms:number,complete=true)=>{now+=ms;trace.push({stage,ms,complete});};
 advance('token',input.token??1000);advance('401-and-force-refresh',input.refreshMs??0);
 const dispatchRemaining=CLIENT_MS-now;advance('outbound',input.outbound??500);const arrival=now,reserve=input.reserve??RESERVE_MS;
 let allowance:number;
 try{allowance=proposedAllowance(input.coordinated===false?undefined:String(Math.floor(dispatchRemaining)),SERVER_MS,reserve);}catch(error){return {outcome:'admission-rejected',retained:false,now,arrival,serverMs:0,delivered:false,calls,trace,allowance:0};}
 const budget=createVectorProcessingBudget({timeoutMs:allowance,finalizationReserveMs:reserve,now:()=>now});
 const finish=(outcome:string,retained=false)=>{const serverMs=now-arrival;advance('response',input.response??1000);advance('parse',input.parse??500);return {outcome,retained,now,arrival,serverMs,delivered:!input.disconnect&&now<CLIENT_MS,calls,trace,allowance};};
 const step=(stage:string,wanted:number,remaining:number)=>{const ms=Math.max(0,Math.min(wanted,remaining));const complete=wanted<remaining;advance(stage,ms,complete);return complete;};
 if(!step('auth',input.auth??500,Math.min(5000,budget.processing.remainingMs())))return finish('auth-timeout');
 const saved=input.saved!==false;
 if(saved&&!step('reservation',input.reservation??500,Math.min(10000,budget.processing.remainingMs())))return finish('persistence-uncertain');
 for(const [stage,ms,cap] of [['load',saved?(input.load??100):0,2000],['preferences',input.preferences??100,2000],['difficulty',input.difficulty??100,saved?4000:20000],['library',input.library??100,2000],['freeze',saved?(input.freeze??100):0,10000],['history',saved?(input.history??100):0,2000]] as const){
  const completed=step(stage,ms,Math.min(cap,budget.processing.remainingMs()));
  if(!completed&&!['difficulty','library'].includes(stage))return finish(saved?'persistence-uncertain':'required-read-timeout');
 }
 const generationStart=now;let retained=false;
 for(const attempt of input.attempts??[{ms:11000,outcome:'ok' as const}]){
  const left=Math.min(28000-(now-generationStart),budget.processing.remainingMs());if(left<10000||calls.generation>=3)break;
  calls.generation++;const ok=step('generation-'+calls.generation,attempt.ms,Math.min(12000,left));
  if(ok&&attempt.outcome==='ok'){retained=true;break;}if(ok&&attempt.outcome==='invalid')break;
 }
 if(retained&&!input.disconnect)step('enrichment-'+(input.count??3),input.enrichment??Math.ceil((input.count??3)/2)*100,Math.min(5000,budget.processing.remainingMs()));
 if(!saved)return finish(retained?'completed':'provider-timeout',retained);
 calls.finalization++;const finalStart=now;
 if(!step('finalization',input.finalization??7000,Math.min(10000,budget.finalization.remainingMs())))return finish('persistence-uncertain',retained);
 if(input.lostAck){calls.reconciliation++;if(!step('fresh-reconciliation',input.reconciliation??1000,Math.min(10000-(now-finalStart),budget.finalization.remainingMs())))return finish('persistence-uncertain',retained);}
 return finish(retained?'completed':'failed-turn',retained);
}
