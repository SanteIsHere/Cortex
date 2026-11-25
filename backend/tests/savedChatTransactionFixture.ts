import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import type {Pool} from 'mysql2/promise';
import {fixture} from './chatFixture';
import {chatService} from '../src/services/chatService';
import {chatContextStore} from '../src/services/chatContextStore';
import {createSavedChatOwnedTransactions} from '../src/database/savedChatStorage';
import {createVectorDatabase, type VectorDriverConnection, type VectorDatabaseClock} from '../src/database/vectorDatabase';
import {VECTOR_MODEL, VECTOR_PROMPT_VERSION} from '../src/services/vectorPrompt';
import type {ChatProvider, ChatProviderInput} from '../src/types/chat';

export class Clock implements VectorDatabaseClock {
  time=0;id=0;timers=new Map<number,{at:number;callback:()=>void}>();now(){return this.time;}
  set(callback:()=>void,ms:number){this.timers.set(++this.id,{at:this.time+ms,callback});return this.id;}
  clear(id:unknown){this.timers.delete(id as number);}
  advance(ms:number){this.time+=ms;for(const [id,t] of [...this.timers])if(t.at<=this.time){this.timers.delete(id);t.callback();}}
}
export function deferred<T>(){let resolve!:(value:T)=>void,reject!:(error:unknown)=>void;const promise=new Promise<T>((r,j)=>{resolve=r;reject=j;});return {promise,resolve,reject};}
export const flush=()=>new Promise<void>(r=>setImmediate(r));
export const alice={uid:'alice'},bob={uid:'bob'},reply={reply:'Stored answer',recommendations:[]};
export const request=()=>({requestId:randomUUID(),expectedLastTurnNo:0,message:'A puzzle game',filter:'Puzzle'});
export const code=(value:string)=>(e:any)=>e.code===value;
export const context={model:VECTOR_MODEL,promptVersion:VECTOR_PROMPT_VERSION,preferences:{preferredDifficulty:'Any' as const,availableTimeMinutes:null,userPlatforms:[],favoriteGenres:[]},effectiveFilter:'Puzzle',difficultyContext:''};

// A fake engine, not proof of mysql2/TiDB behavior. Its queue serializes locks, and destroy
// simulates server cleanup after the outstanding fake statement settles. Production never
// calls rollback/release on destroyed connections; the fake engine must unlock its own queue.
export function setup(signal?:AbortSignal,provider?:ChatProvider,allDurable=false){
  const f=fixture(),clock=new Clock(),events:string[]=[],sql:string[]=[],pending:Promise<VectorDriverConnection>[]=[],handles:{destroyed:number;released:number;active:number}[]=[];
  const hooks:{read?:(sql:string)=>Promise<void>;write?:(sql:string)=>Promise<void>;commit?:()=>Promise<void>}={};
  async function connection():Promise<VectorDriverConnection>{
    const raw=await f.pool.getConnection(),h={destroyed:0,released:0,active:0};handles.push(h);let flight:Promise<unknown>|undefined, began=false;
    // The old state-machine fixture decrements its transaction counter on every raw release.
    // Balance that fake-only bookkeeping for newly supported standalone account reads.
    const balance=()=>{if(!began){void raw.beginTransaction();began=true;}};
    const run=<T>(kind:string,work:()=>Promise<T>):Promise<T>=>{events.push(kind);h.active++;const promise=work().finally(()=>{h.active--;});flight=promise;return promise;};
    return {
      query:(query,values=[])=>run('read',async()=>{sql.push(query);await hooks.read?.(query);
        if(query.includes('FROM users WHERE firebase_id')){assert.deepEqual(values,[values[0],values[0]]);assert.match(query,/BINARY firebase_id = BINARY/);const user=await f.users.find(String(values[0]));return [user?[user]:[],[]];}
        if(query.includes('SELECT c.conversation_id')){f.calls.push(query);assert.match(query,/owner.is_active = TRUE/);assert.match(query,/active_attempt_id = \?/);assert.match(query,/lease_expires_at > UTC_TIMESTAMP/);assert.ok(query.endsWith('FOR UPDATE'));
          const [owner,id,req,attempt,turn]=values;return [f.conversations.filter(c=>c.owner===owner&&c.conversationId===id&&c.activeRequestId===req&&c.activeAttemptId===attempt&&c.lastTurnNo===turn&&c.status==='active'&&c.expiresAt>f.now).map(c=>({conversation_id:c.conversationId})),[]];}
        if(query.includes('SELECT m.content')){f.calls.push(query);assert.ok(query.endsWith('FOR UPDATE'));const [owner,id,req,turn]=values;
          const allowed=f.conversations.some(c=>c.owner===owner&&c.conversationId===id);return [allowed?f.messages.filter(m=>m.conversationId===id&&m.requestId===req&&m.turnNo===turn&&m.role==='user'&&m.status==='completed').map(m=>({content:m.content,requestHash:m.requestHash,requestContext:m.requestContext})):[],[]];}
        return raw.query(query,values);
      }),
      execute:(query,values=[])=>run('write',async()=>{sql.push(query);await hooks.write?.(query);
        if(query.includes('SET m.request_context =')){f.calls.push(query);const [value,,,owner,id,req,turn]=values;
          if(!f.conversations.some(c=>c.owner===owner&&c.conversationId===id))return [{affectedRows:0},[]];
          const pair=f.messages.filter(m=>m.conversationId===id&&m.requestId===req&&m.turnNo===turn);pair.forEach(m=>{m.requestContext=value;});return [{affectedRows:pair.length},[]];}
        return raw.execute(query,values);
      }),
      beginTransaction:()=>run('begin',()=>{began=true;return raw.beginTransaction();}),
      commit:()=>run('commit',async()=>{await raw.commit();await hooks.commit?.();}),
      rollback:()=>run('rollback',()=>raw.rollback()),
      release(){assert.equal(h.active,0);assert.equal(h.destroyed,0);events.push('release');h.released++;balance();raw.release();},
      destroy(){assert.equal(h.destroyed,0);events.push('destroy');h.destroyed++;void Promise.resolve(flight).catch(()=>{}).then(()=>{balance();return raw.rollback();}).catch(()=>{}).then(()=>raw.release());},
    };
  }
  const pool={getConnection:()=>pending.shift()??connection()};
  let scopes=0;const db=createVectorDatabase(pool,clock);
  const storage=createSavedChatOwnedTransactions({scope: limits=>{scopes++;return db.scope(limits);}},{timeoutMs:100,acquireTimeoutMs:80,statementTimeoutMs:80,signal});
  const service=chatService(f.pool as unknown as Pool,f.users,provider,undefined,storage,allDurable?storage:undefined);
  const store=chatContextStore(f.pool as unknown as Pool,undefined,storage);
  return {f,clock,events,sql,pending,handles,hooks,storage,service,store,connection,get scopes(){return scopes;}};
}
export async function create(s:ReturnType<typeof setup>){return (await s.f.service.create(alice,{creationKey:randomUUID()})).conversation.conversationId;}
export async function reserved(s:ReturnType<typeof setup>){const id=await create(s),input=request(),r=await s.service.reserve(alice,id,input);const providerInput:ChatProviderInput={...input,ownerUserId:1,conversationId:id,turnNo:1,attemptId:r.attemptId!,ignoreUserPreferences:false};return {id,input,r,providerInput};}
