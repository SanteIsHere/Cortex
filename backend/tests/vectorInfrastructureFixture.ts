import type {VectorDatabaseClock} from '../src/database/vectorDatabase';
export class Clock implements VectorDatabaseClock {
  time=0;id=0;timers=new Map<number,{at:number;callback:()=>void}>();now(){return this.time;}
  set(callback:()=>void,ms:number){this.timers.set(++this.id,{at:this.time+ms,callback});return this.id;}
  clear(id:unknown){this.timers.delete(id as number);}
  advance(ms:number){this.time+=ms;for(const [id,t] of [...this.timers])if(t.at<=this.time){this.timers.delete(id);t.callback();}}
}
export function deferred<T>(){let resolve!:(value:T)=>void,reject!:(error:unknown)=>void;const promise=new Promise<T>((r,j)=>{resolve=r;reject=j;});return {promise,resolve,reject};}
export const flush=()=>new Promise<void>(r=>setImmediate(r));
