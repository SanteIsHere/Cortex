import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createChatApi, ChatApiError} from '../src/services/chatApi';
import {sendGuestChat} from '../src/services/guestChat';
import {RequestInterrupted, type RequestClock} from '../src/services/boundedRequest';
import {ChatNetworkError, vectorFailureMessage, VECTOR_REQUEST_TIMEOUT_MS} from '../src/services/vectorRequest';
class Clock implements RequestClock {
  entries=new Map<number,()=>void>();sequence=0;delays:number[]=[];
  set(callback:()=>void,ms:number){this.delays.push(ms);this.entries.set(++this.sequence,callback);return this.sequence;}
  clear(handle:unknown){this.entries.delete(handle as number);}
  expire(){const callbacks=[...this.entries.values()];this.entries.clear();callbacks.forEach(c=>c());}
}
function deferred<T>(){let resolve!:(value:T)=>void,reject!:(reason:unknown)=>void;const promise=new Promise<T>((r,j)=>{resolve=r;reject=j;});return {promise,resolve,reject};}
const flush=()=>new Promise<void>(resolve=>setImmediate(resolve));
const ok=(saved:boolean)=>saved?{conversations:[],nextCursor:null}:{reply:'Fixture reply',recommendations:[]};
const timeout=(e:unknown)=>e instanceof RequestInterrupted&&e.kind==='timeout';
function request(saved:boolean,token:()=>Promise<string>,fetcher:typeof fetch,signal:AbortSignal,clock:Clock){
  return saved?createChatApi('https://fixture.invalid/api',token,fetcher,{clock}).list(signal)
    :sendGuestChat('https://fixture.invalid/api','Fixture prompt',null,signal,fetcher,{getToken:token,clock});
}
for(const saved of [true,false])for(const stage of ['token','fetch','json'] as const){
  test(`${saved?'saved':'stateless'} deadline bounds stalled ${stage} and ignores late completion`,async()=>{
    const clock=new Clock(),late=deferred<any>(),controller=new AbortController();let calls=0,completed=0;
    const token=()=>stage==='token'?late.promise:Promise.resolve('synthetic-token');
    const fetcher=(async()=>{calls++;if(stage==='fetch')return late.promise;if(stage==='json')return {ok:true,status:200,json:()=>late.promise} as Response;return new Response(JSON.stringify(ok(saved)));}) as typeof fetch;
    const work=request(saved,token,fetcher,controller.signal,clock).then(value=>{completed++;return value;});
    const rejected=assert.rejects(work,timeout);await flush();assert.deepEqual(clock.delays,[VECTOR_REQUEST_TIMEOUT_MS]);
    assert.equal(calls,stage==='token'?0:1);clock.expire();await rejected;assert.equal(clock.entries.size,0);
    late.resolve(stage==='token'?'late-token':stage==='fetch'?new Response(JSON.stringify(ok(saved))):ok(saved));await flush();
    assert.equal(calls,stage==='token'?0:1);assert.equal(completed,0);
  });
}
test('late dependency rejection after timeout is consumed safely',async()=>{
  const clock=new Clock(),late=deferred<string>();let calls=0;
  const work=request(true,()=>late.promise,(async()=>{calls++;throw Error();}) as typeof fetch,new AbortController().signal,clock);
  const rejected=assert.rejects(work,timeout);await flush();clock.expire();await rejected;late.reject(new Error('private detail'));await flush();assert.equal(calls,0);
});
for(const saved of [true,false]){
  test(`${saved?'saved':'stateless'} cancellation terminates a stalled token without a late send`,async()=>{
    const clock=new Clock(),late=deferred<string>(),abort=new AbortController();let calls=0;
    const work=request(saved,()=>late.promise,(async()=>{calls++;throw Error();}) as typeof fetch,abort.signal,clock);
    const rejected=assert.rejects(work,e=>e instanceof RequestInterrupted&&e.kind==='cancelled');await flush();abort.abort();await rejected;
    late.resolve('late-token');await flush();assert.equal(calls,0);assert.equal(clock.entries.size,0);
  });
  test(`${saved?'saved':'stateless'} distinguishes network, HTTP and authentication errors without leaking details`,async()=>{
    for(const status of [400,401,403,429,500,503]){
      const clock=new Clock();let calls=0;
      const fetcher=(async()=>{calls++;return new Response('private server detail',{status});}) as typeof fetch;
      await assert.rejects(request(saved,async()=>'synthetic',fetcher,new AbortController().signal,clock),e=>{
        assert.ok(e instanceof ChatApiError);assert.equal(e.status,status);assert.ok(!vectorFailureMessage(e,saved).includes('private'));
        if(status===401)assert.match(vectorFailureMessage(e,saved),/session|sign in/i);
        else if(status===403)assert.match(vectorFailureMessage(e,saved),/account/i);
        else if(status!==429)assert.match(vectorFailureMessage(e,saved),new RegExp(String(status)));
        return true;
      });assert.equal(calls,saved&&status===401?2:1);assert.equal(clock.entries.size,0);
    }
    const clock=new Clock();let calls=0;
    await assert.rejects(request(saved,async()=>'synthetic',(async()=>{calls++;throw new TypeError('private URL/token');}) as typeof fetch,new AbortController().signal,clock),e=>e instanceof ChatNetworkError&&!String(e).includes('private'));
    assert.equal(calls,1);assert.equal(clock.entries.size,0);
    for(const network of [true,false])await assert.rejects(request(saved,async()=>{throw {code:network?'auth/network-request-failed':'auth/user-token-expired',message:'private token'};},(async()=>{throw Error('must not fetch');}) as typeof fetch,new AbortController().signal,new Clock()),e=>network?e instanceof ChatNetworkError:e instanceof ChatApiError&&e.status===401);
  });
}
test('saved 401 refresh shares the original deadline and cannot send with a late refresh token',async()=>{
  const clock=new Clock(),refresh=deferred<string>();let calls=0;const tokens:boolean[]=[];
  const api=createChatApi('https://fixture.invalid/api',async force=>{tokens.push(!!force);return force?refresh.promise:'original';},(async()=>{calls++;return new Response('{}',{status:401});}) as typeof fetch,{clock});
  const work=api.list(new AbortController().signal),rejected=assert.rejects(work,timeout);await flush();assert.deepEqual(tokens,[false,true]);
  clock.expire();await rejected;refresh.resolve('late-refresh');await flush();assert.equal(calls,1);assert.equal(clock.delays.length,1);
});
test('saved send preserves the exact request ID and payload through the existing 401 refresh',async()=>{
  const clock=new Clock(),id='00000000-0000-4000-8000-000000000001',requestId='00000000-0000-4000-8000-000000000002';
  const input={requestId,expectedLastTurnNo:0,message:'Fixture prompt',filter:'Steam Deck',ignoreUserPreferences:true};
  const bodies:unknown[]=[];
  const api=createChatApi('https://fixture.invalid/api',async()=>'synthetic',(async(_url,init)=>{bodies.push(JSON.parse(String(init?.body)));return new Response('{}',{status:bodies.length===1?401:503});}) as typeof fetch,{clock});
  await assert.rejects(api.send(id,input,new AbortController().signal),e=>e instanceof ChatApiError&&e.status===503);
  assert.deepEqual(bodies,[input,input]);assert.equal(clock.delays.length,1);
});
test('successful requests clean timers and malformed success responses are safely classified',async()=>{
  for(const saved of [true,false]){
    const clock=new Clock();await request(saved,async()=>'synthetic',(async()=>new Response(JSON.stringify(ok(saved)))) as typeof fetch,new AbortController().signal,clock);assert.equal(clock.entries.size,0);
    await assert.rejects(request(saved,async()=>'synthetic',(async()=>new Response('not json')) as typeof fetch,new AbortController().signal,new Clock()),e=>e instanceof ChatApiError&&e.code==='INVALID_RESPONSE');
  }
});
test('timeout, cancellation and network copy is distinct and warns against uncertain resend',()=>{
  assert.match(vectorFailureMessage(new RequestInterrupted('timeout'),true),/status before retrying/);
  assert.match(vectorFailureMessage(new RequestInterrupted('timeout')),/still be processing/);
  assert.match(vectorFailureMessage(new RequestInterrupted('cancelled')),/cancelled/);
  assert.match(vectorFailureMessage(new ChatNetworkError()),/connection/);
});


for (const saved of [true, false]) for (const phase of ['fetch','json'] as const) {
  test(`${saved?'saved':'stateless'} cancellation during ${phase} aborts transport and cleans the timer`, async () => {
    const clock=new Clock(),abort=new AbortController(),late=deferred<any>();let transportSignal:AbortSignal|null=null,calls=0;
    const fetcher=(async (_url,init)=>{calls++;transportSignal=init!.signal as AbortSignal;
      return phase==='fetch'?late.promise:{ok:true,status:200,json:()=>late.promise} as Response;
    }) as typeof fetch;
    const work=request(saved,async()=>'synthetic',fetcher,abort.signal,clock);
    const rejected=assert.rejects(work,e=>e instanceof RequestInterrupted&&e.kind==='cancelled');
    await flush();abort.abort();await rejected;assert.equal(clock.entries.size,0);assert.ok((transportSignal as AbortSignal|null)?.aborted);
    late.resolve(phase==='fetch'?new Response(JSON.stringify(ok(saved))):ok(saved));await flush();assert.equal(calls,1);
  });
}


for(const saved of [true,false])test(`${saved?'saved':'stateless'} local monotonic expiry fences a late token even before timer delivery`,async()=>{
 const clock=new Clock();let now=0,calls=0;const token=async()=>{now=60000;return 'synthetic';};const fetcher=(async()=>{calls++;return new Response(JSON.stringify(ok(saved)));}) as typeof fetch;
 const work=saved?createChatApi('https://fixture.invalid/api',token,fetcher,{clock,now:()=>now}).list(new AbortController().signal):sendGuestChat('https://fixture.invalid/api','Fixture',null,new AbortController().signal,fetcher,{getToken:token,clock,now:()=>now});
 await assert.rejects(work,timeout);assert.equal(calls,0);assert.equal(clock.entries.size,0);assert.deepEqual(clock.delays,[60000]);
});
for(const saved of [true,false])test(`${saved?'saved':'stateless'} local expiry fences parsed response even if timer delivery is delayed`,async()=>{
 const clock=new Clock();let now=0;
 const fetcher=(async()=>({ok:true,status:200,json:async()=>{now=60001;return ok(saved);}} as Response)) as typeof fetch;
 const work=saved?createChatApi('https://fixture.invalid/api',async()=>'synthetic',fetcher,{clock,now:()=>now}).list(new AbortController().signal):sendGuestChat('https://fixture.invalid/api','Fixture',null,new AbortController().signal,fetcher,{clock,now:()=>now});
 await assert.rejects(work,timeout);assert.equal(clock.entries.size,0);
});
test('expired first 401 cannot start forced refresh or reset the original timer',async()=>{
 const clock=new Clock();let now=0,calls=0,tokens=0;const api=createChatApi('https://fixture.invalid/api',async()=>{tokens++;return 'synthetic';},(async()=>{calls++;now=60000;return new Response('{}',{status:401});}) as typeof fetch,{clock,now:()=>now});
 await assert.rejects(api.list(new AbortController().signal),timeout);assert.equal(tokens,1);assert.equal(calls,1);assert.deepEqual(clock.delays,[60000]);
});
test('saved 401 retry snapshots input once, preserves IDs/filters, and sends no coordination headers',async()=>{
 const clock=new Clock(),bodies:string[]=[],headers:string[][]=[];const input={requestId:'00000000-0000-4000-8000-000000000002',expectedLastTurnNo:3,message:'Immutable fixture',filter:'Steam Deck',ignoreUserPreferences:true};const original=structuredClone(input);let tokens=0;
 const api=createChatApi('https://fixture.invalid/api',async()=>{if(++tokens===2)input.filter='Caller mutated payload';return 'synthetic';},(async(_url,init)=>{bodies.push(String(init?.body));headers.push(Object.keys(init?.headers ?? {}).map(key=>key.toLowerCase()).sort());return new Response('{}',{status:bodies.length===1?401:503});}) as typeof fetch,{clock});
 await assert.rejects(api.send('00000000-0000-4000-8000-000000000001',input,new AbortController().signal),e=>e instanceof ChatApiError&&e.status===503);
 assert.deepEqual(bodies.map(body=>JSON.parse(body)),[original,original]);assert.deepEqual(headers,[['authorization','content-type'],['authorization','content-type']]);assert.deepEqual(clock.delays,[60000]);
});
test('guest has one generation request, keeps Incognito payload and never emits budget headers or refresh retries',async()=>{
 const clock=new Clock();let calls=0;const fetcher=(async(_url,init)=>{calls++;assert.deepEqual(Object.keys(init?.headers ?? {}).map(key=>key.toLowerCase()).sort(),['authorization','content-type']);assert.deepEqual(JSON.parse(String(init?.body)),{message:'Fixture',filter:'Puzzle',ignoreUserPreferences:true});return new Response('{}',{status:401});}) as typeof fetch;
 await assert.rejects(sendGuestChat('https://fixture.invalid/api','Fixture','Puzzle',new AbortController().signal,fetcher,{getToken:async()=>'synthetic',ignoreUserPreferences:true,clock}),e=>e instanceof ChatApiError&&e.status===401);assert.equal(calls,1);
});
test('DELETE acknowledgements preserve removeAll/remove contracts and retain bounded 401 refresh',async()=>{
 for(const [method,status] of [['removeAll',200],['remove',204]] as const){const clock=new Clock();let calls=0;const forces:boolean[]=[];
  const api=createChatApi('https://fixture.invalid/api',async force=>{forces.push(!!force);return 'synthetic';},(async(_url,init)=>{calls++;assert.equal(init?.method,'DELETE');assert.equal(init?.body,undefined);return calls===1?new Response('{}',{status:401}):new Response(null,{status});}) as typeof fetch,{clock});
  if(method==='removeAll')await api.removeAll(new AbortController().signal);else await api.remove('fixture-id',new AbortController().signal);
  assert.deepEqual(forces,[false,true]);assert.equal(calls,2);assert.equal(clock.entries.size,0);assert.deepEqual(clock.delays,[60000]);
 }
});
test('removeAll token stalls time out without dispatching deletion, and HTTP 503 is never automatically retried',async()=>{
 const clock=new Clock(),token=deferred<string>();let calls=0;
 const api=createChatApi('https://fixture.invalid/api',()=>token.promise,(async()=>{calls++;return new Response('{}');}) as typeof fetch,{clock});const work=api.removeAll(new AbortController().signal),rejected=assert.rejects(work,timeout);await flush();clock.expire();await rejected;token.resolve('late');await flush();assert.equal(calls,0);
 const uncertain=createChatApi('https://fixture.invalid/api',async()=>'synthetic',(async()=>{calls++;return new Response(JSON.stringify({code:'CHAT_PERSISTENCE_UNCERTAIN'}),{status:503});}) as typeof fetch,{clock:new Clock()});await assert.rejects(uncertain.removeAll(new AbortController().signal),e=>e instanceof ChatApiError&&e.status===503);assert.equal(calls,1);
});
test('conflict and unknown failure display never includes private backend messages',()=>{
 assert.match(vectorFailureMessage(new ChatApiError(409,'STALE_TURN','private SQL/password text'),true),/conversation changed/i);
 for(const error of [new ChatApiError(409,'STALE_TURN','private SQL'),new Error('private provider detail')])assert.ok(!vectorFailureMessage(error,true).includes('private'));
});

test('candidate remaining-time hints after token and authorized 401 refresh share one real frontend deadline',async()=>{
 let now=0,calls=0;const clock=new Clock(),forces:boolean[]=[],remaining:number[]=[],bodies:string[]=[];
 const input={requestId:'00000000-0000-4000-8000-000000000002',expectedLastTurnNo:0,message:'Fixture',filter:'PC'};
 const api=createChatApi('https://fixture.invalid/api',async force=>{forces.push(!!force);now+=force?14000:13000;return 'synthetic';},(async(_url,init)=>{
  calls++;remaining.push(60000-now);bodies.push(String(init?.body));assert.ok(!Object.keys(init?.headers??{}).some(key=>key.toLowerCase()==='x-vector-remaining-ms'));
  if(calls===1){now+=2000;return new Response('{}',{status:401});}
  now+=500;return {status:503,ok:false,json:async()=>{now+=500;return {code:'CHAT_PERSISTENCE_UNCERTAIN'};}} as Response;
 }) as typeof fetch,{clock,now:()=>now});
 await assert.rejects(api.send('00000000-0000-4000-8000-000000000001',input,new AbortController().signal),error=>error instanceof ChatApiError&&error.code==='CHAT_PERSISTENCE_UNCERTAIN');
 assert.deepEqual(forces,[false,true]);assert.deepEqual(remaining,[47000,31000]);assert.deepEqual(remaining.map(ms=>Math.min(45000,ms-5000)),[42000,26000]);assert.equal(bodies[0],bodies[1]);assert.deepEqual(clock.delays,[60000]);assert.equal(calls,2);assert.equal(now,30000);
});
test('exhausted force-refresh allowance cannot dispatch a second saved request or advertise a refreshed budget',async()=>{
 let now=0,calls=0;const clock=new Clock(),forces:boolean[]=[];
 const api=createChatApi('https://fixture.invalid/api',async force=>{forces.push(!!force);now+=force?50000:10000;return 'synthetic';},(async()=>{calls++;now+=1000;return new Response('{}',{status:401});}) as typeof fetch,{clock,now:()=>now});
 await assert.rejects(api.list(new AbortController().signal),timeout);assert.equal(calls,1);assert.deepEqual(forces,[false,true]);assert.deepEqual(clock.delays,[60000]);assert.equal(clock.entries.size,0);
});
