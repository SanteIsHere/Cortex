import {test} from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {createServer} from 'node:http';
import type {AddressInfo} from 'node:net';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import express, {type Request, type Response} from 'express';
import type {DecodedIdToken} from 'firebase-admin/auth';
import {createVectorAuthGate} from '../src/middleware/vectorAuth';
import {createVectorProcessingBudget} from '../src/services/vectorDeadline';
import {withVectorExecution} from '../src/services/vectorExecution';
import {createChatRouter} from '../src/routes/chatRouter';
import {vectorRequestScope} from '../src/routes/vectorRequestScope';
import {createStatelessVectorHandler} from '../src/services/statelessVector';
import {DatabaseError} from '../src/database/errors';
import {Clock, deferred, flush, setup, reserved, alice, reply} from './savedChatTransactionFixture';
const decoded=(uid='alice')=>({uid,sub:uid,email:uid+'@fixture.invalid',aud:'fixture',iss:'fixture',iat:1,exp:9999999999,auth_time:1,firebase:{identities:{},sign_in_provider:'password'}} as DecodedIdToken);
function surfaces(...headers:[header?:string]){
 const header=headers.length?headers[0]:'Bearer fixture-token';
 const request=Object.assign(new EventEmitter(),{headers:header===undefined?{}:{authorization:header},aborted:false,user:undefined as DecodedIdToken|undefined}) as unknown as Request & {user?:DecodedIdToken};
 const emitter=new EventEmitter();let status=200;const bodies:unknown[]=[];
 const response=Object.assign(emitter,{destroyed:false,writableEnded:false,headersSent:false,status(value:number){status=value;return this;},json(value:unknown){bodies.push(value);this.writableEnded=true;this.headersSent=true;return this;}}) as unknown as Response;
 return {request,response,bodies,get status(){return status;}};
}
const timeout=(value:ReturnType<typeof surfaces>)=>{assert.equal(value.status,503);assert.deepEqual(value.bodies,[{code:'VECTOR_AUTH_TIMEOUT',error:'Authentication deadline exceeded.'}]);};

test('required auth rejects missing/malformed headers before verification or handler dispatch',async()=>{
 for(const header of [undefined,'','Basic fixture','Bearer','Bearer a b','Bearer fixture-token ','Bearer fixture-token\n']){const f=surfaces(header);let calls=0,next=0;await createVectorAuthGate(async()=>{calls++;return decoded();})(f.request,f.response,()=>{next++;});assert.equal(f.status,401);assert.equal(calls,0);assert.equal(next,0);assert.equal(f.request.user,undefined);}
});
test('optional auth permits true guests only and clears any pre-existing request identity',async()=>{
 const f=surfaces(undefined);f.request.user=decoded('other');let next=0,calls=0;await createVectorAuthGate(async()=>{calls++;return decoded();},{optional:true})(f.request,f.response,()=>{next++;});assert.equal(next,1);assert.equal(calls,0);assert.equal(f.request.user,undefined);assert.equal(f.bodies.length,0);
 for(const header of ['','Basic fixture','Bearer broken token']){const invalid=surfaces(header);await createVectorAuthGate(async()=>decoded(),{optional:true})(invalid.request,invalid.response,()=>{throw Error('No anonymous fallback');});assert.equal(invalid.status,401);}
});
test('verified claims dispatch exactly once and timers/listeners are removed at authorization',async()=>{
 const clock=new Clock(),budget=createVectorProcessingBudget({timeoutMs:100,finalizationReserveMs:30,now:()=>clock.now()}),f=surfaces();let calls=0,next=0;
 await withVectorExecution({processingDeadline:budget.processing},()=>createVectorAuthGate(async token=>{assert.equal(token,'fixture-token');calls++;return decoded();},{timer:clock})(f.request,f.response,()=>{next++;}));
 assert.equal(calls,1);assert.equal(next,1);assert.equal(f.request.user?.uid,'alice');assert.equal(clock.timers.size,0);assert.equal(f.request.listenerCount('aborted'),0);assert.equal(f.response.listenerCount('close'),0);
});
test('stalled verification expires at inherited processing cutoff; late success cannot dispatch or assign identity',async()=>{
 const clock=new Clock(),budget=createVectorProcessingBudget({timeoutMs:100,finalizationReserveMs:30,now:()=>clock.now()}),f=surfaces(),gate=deferred<DecodedIdToken>();let next=0,sql=0,gemini=0;
 const work=withVectorExecution({processingDeadline:budget.processing},()=>createVectorAuthGate(()=>gate.promise,{timer:clock})(f.request,f.response,()=>{next++;sql++;gemini++;}));await flush();clock.advance(70);await work;timeout(f);
 gate.resolve(decoded());await flush();assert.equal(next+sql+gemini,0);assert.equal(f.request.user,undefined);assert.equal(clock.timers.size,0);assert.equal(f.bodies.length,1);
});
test('late verifier rejection after expiry is observed without another response or unhandled rejection',async()=>{
 const clock=new Clock(),budget=createVectorProcessingBudget({timeoutMs:100,finalizationReserveMs:30,now:()=>clock.now()}),f=surfaces(),gate=deferred<DecodedIdToken>();let next=0;
 const work=withVectorExecution({processingDeadline:budget.processing},()=>createVectorAuthGate(()=>gate.promise,{timer:clock})(f.request,f.response,()=>{next++;}));await flush();clock.advance(71);await work;gate.reject({code:'auth/id-token-expired',message:'PRIVATE_FIXTURE'});await flush();timeout(f);assert.equal(next,0);
});
test('late completion cannot sneak past absolute expiry when the timer callback has not run',async()=>{
 const clock=new Clock(),budget=createVectorProcessingBudget({timeoutMs:100,finalizationReserveMs:30,now:()=>clock.now()}),f=surfaces(),gate=deferred<DecodedIdToken>();let next=0;
 const work=withVectorExecution({processingDeadline:budget.processing},()=>createVectorAuthGate(()=>gate.promise,{timer:clock})(f.request,f.response,()=>{next++;}));await flush();clock.time=71;gate.resolve(decoded());await work;timeout(f);assert.equal(next,0);assert.equal(clock.timers.size,0);
});
test('nested longer deadline cannot refresh authentication allowance; early timer re-arms remaining time only',async()=>{
 const clock=new Clock(),a=createVectorProcessingBudget({timeoutMs:100,finalizationReserveMs:30,now:()=>clock.now()}),b=createVectorProcessingBudget({timeoutMs:1000,finalizationReserveMs:30,now:()=>clock.now()}),f=surfaces(),gate=deferred<DecodedIdToken>();
 const work=withVectorExecution({processingDeadline:a.processing},()=>withVectorExecution({processingDeadline:b.processing},()=>createVectorAuthGate(()=>gate.promise,{timer:clock})(f.request,f.response,()=>{throw Error('No late dispatch');})));await flush();clock.time=20;
 const [id,entry]=[...clock.timers][0];clock.timers.delete(id);entry.callback();assert.equal(clock.timers.size,1);clock.advance(50);await work;timeout(f);gate.resolve(decoded());await flush();assert.equal(clock.timers.size,0);
});
test('expired or pre-cancelled request starts no verification, including optional guest mode',async()=>{
 for(const optional of [false,true]){const clock=new Clock(),budget=createVectorProcessingBudget({timeoutMs:100,finalizationReserveMs:30,now:()=>clock.now()}),f=surfaces(optional?undefined:'Bearer fixture-token');let calls=0;clock.advance(71);
 await withVectorExecution({processingDeadline:budget.processing},()=>createVectorAuthGate(async()=>{calls++;return decoded();},{optional,timer:clock})(f.request,f.response,()=>{throw Error('No expired dispatch');}));timeout(f);assert.equal(calls,0);}
 const f=surfaces(),abort=new AbortController();abort.abort();let calls=0;await withVectorExecution({optionalSignal:abort.signal},()=>createVectorAuthGate(async()=>{calls++;return decoded();})(f.request,f.response,()=>{throw Error('No cancelled dispatch');}));assert.equal(f.status,503);assert.equal(calls,0);
});
test('invalid Firebase tokens preserve 401 and never become anonymous optional requests',async()=>{
 for(const optional of [false,true])for(const code of ['auth/invalid-id-token','auth/id-token-expired','auth/id-token-revoked','auth/argument-error']){const f=surfaces();let next=0;await createVectorAuthGate(async()=>{throw {code,message:'PRIVATE_FIXTURE_TOKEN'};},{optional})(f.request,f.response,()=>{next++;});assert.equal(f.status,401);assert.equal(next,0);assert.ok(!JSON.stringify(f.bodies).includes('PRIVATE'));}
});
test('infrastructure/unknown verifier failures are sanitized 503, never false invalid-token 401',async()=>{
 for(const error of [{code:'auth/internal-error',message:'PRIVATE_SQL_OR_KEY'},new Error('PRIVATE_URL'),{code:'unknown'},undefined]){const f=surfaces();await createVectorAuthGate(async()=>{throw error;},{optional:true})(f.request,f.response,()=>{throw Error('No anonymous fallback');});assert.equal(f.status,503);assert.deepEqual(f.bodies,[{code:'VECTOR_AUTH_UNAVAILABLE',error:'Authentication is temporarily unavailable.'}]);}
 const f=surfaces();await createVectorAuthGate(async()=>({} as DecodedIdToken))(f.request,f.response,()=>{throw Error('No malformed principal');});assert.equal(f.status,503);
});
test('client disconnect during verification sends no late response and never dispatches database/provider work',async()=>{
 for(const event of ['aborted','close']){const f=surfaces(),gate=deferred<DecodedIdToken>();let next=0;const work=createVectorAuthGate(()=>gate.promise)(f.request,f.response,()=>{next++;});await flush();
 if(event==='aborted'){f.request.aborted=true;f.request.emit('aborted');}else{f.response.destroyed=true;f.response.emit('close');}await work;gate.resolve(decoded());await flush();assert.equal(next,0);assert.equal(f.bodies.length,0);assert.equal(f.request.user,undefined);assert.equal(f.request.listenerCount('aborted'),0);assert.equal(f.response.listenerCount('close'),0);}
});
test('inherited deadline cancellation and optional cancellation terminate a stalled verification safely',async()=>{
 for(const root of [false,true]){const f=surfaces(),clock=new Clock(),abort=new AbortController(),budget=createVectorProcessingBudget({timeoutMs:100,finalizationReserveMs:30,now:()=>clock.now(),signal:root?abort.signal:undefined}),gate=deferred<DecodedIdToken>();let next=0;
 const work=withVectorExecution({processingDeadline:budget.processing,optionalSignal:root?undefined:abort.signal},()=>createVectorAuthGate(()=>gate.promise,{timer:clock})(f.request,f.response,()=>{next++;}));await flush();abort.abort();await work;assert.equal(f.status,503);assert.equal((f.bodies[0] as any).code,'VECTOR_AUTH_CANCELLED');gate.resolve(decoded());await flush();assert.equal(next,0);assert.equal(clock.timers.size,0);}
});
test('without inherited deadline auth has a bounded local timer; cancellation still fences the verifier',async()=>{
 const f=surfaces(),clock=new Clock(),abort=new AbortController(),gate=deferred<DecodedIdToken>();const work=withVectorExecution({optionalSignal:abort.signal},()=>createVectorAuthGate(()=>gate.promise,{timer:clock})(f.request,f.response,()=>{throw Error('No late dispatch');}));await flush();assert.equal(clock.timers.size,1);abort.abort();await work;gate.reject(Error('late private failure'));await flush();assert.equal(clock.timers.size,0);
});
test('disconnect after authorization does not interrupt already-authorized durable finalization',async()=>{
 const s=setup(undefined,undefined,true),{id,input,r}=await reserved(s),clock=s.clock,budget=createVectorProcessingBudget({timeoutMs:100,finalizationReserveMs:30,now:()=>clock.now()}),optional=new AbortController(),f=surfaces(),entered=deferred<void>(),commit=deferred<void>();
 s.hooks.commit=async()=>{entered.resolve();await commit.promise;};let durable:Promise<unknown>|undefined;
 await withVectorExecution({processingDeadline:budget.processing,finalizationDeadline:budget.finalization,optionalSignal:optional.signal},()=>createVectorAuthGate(async()=>decoded(),{timer:clock})(f.request,f.response,()=>{durable=s.service.complete(alice,id,input.requestId,r.attemptId,reply);}));
 await entered.promise;assert.equal(f.response.listenerCount('close'),0);f.response.destroyed=true;f.response.emit('close');optional.abort();commit.resolve();const result=await durable as any;assert.equal(result.status,'completed');assert.equal(s.f.messages[1].content,reply.reply);assert.equal(s.f.activeTransactions,0);
});
async function server(app:express.Express,work:(base:string)=>Promise<void>){const http=createServer(app);await new Promise<void>(r=>http.listen(0,'127.0.0.1',r));try{await work('http://127.0.0.1:'+(http.address() as AddressInfo).port);}finally{http.closeAllConnections();await new Promise<void>((r,j)=>http.close(error=>error?j(error):r()));}}
test('mounted saved Vector router requires verified tokens and preserves inactive-account 403',async()=>{
 const s=setup(),app=express();let verifies=0;const verify=async(token:string)=>{verifies++;if(token==='bad')throw {code:'auth/id-token-expired'};return decoded(token==='inactive'?'inactive':'alice');};app.use(express.json());app.use('/api/chat',createChatRouter(createVectorAuthGate(verify),s.service));
 await server(app,async base=>{assert.equal((await fetch(base+'/api/chat/conversations')).status,401);assert.equal((await fetch(base+'/api/chat/conversations',{headers:{Authorization:'Bearer bad'}})).status,401);assert.equal((await fetch(base+'/api/chat/conversations',{headers:{Authorization:'Bearer inactive'}})).status,403);assert.equal((await fetch(base+'/api/chat/conversations',{headers:{Authorization:'Bearer valid'}})).status,200);});assert.equal(verifies,3);
});
test('mounted stateless Vector permits absent credentials, rejects invalid supplied credentials and preserves 403',async()=>{
 const app=express();let generations=0,accounts=0;app.use(express.json());
 app.post('/chat',vectorRequestScope,createVectorAuthGate(async token=>{if(token==='bad')throw {code:'auth/invalid-id-token'};if(token==='network')throw {code:'auth/internal-error'};return decoded(token==='inactive'?'inactive':'alice');},{optional:true}),createStatelessVectorHandler({
 identify:async req=>{accounts++;if((req as any).user?.uid==='inactive')throw new DatabaseError(403,'ACCOUNT_INACTIVE','Account is inactive.');return 1;},library:async()=>[],preferences:async()=>({preferredDifficulty:'Any',availableTimeMinutes:null,userPlatforms:[],favoriteGenres:[]}),difficultyContext:async()=>'',generate:async()=>{generations++;return reply;},hydration:{rawg:{searchGames:async()=>({games:[]}),getGameDetails:async()=>({})},cacheGame:async()=>1,recordRecommendation:async()=>1,difficultyLabel:()=> 'Easy'},
 }));
 await server(app,async base=>{const post=(token?:string,ignoreUserPreferences=true)=>fetch(base+'/chat',{method:'POST',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:JSON.stringify({message:'Fixture',ignoreUserPreferences})});
 assert.equal((await post()).status,200);assert.equal((await post('bad')).status,401);assert.equal((await post('network')).status,503);assert.equal((await post('inactive',false)).status,403);assert.equal((await post('valid',false)).status,200);});assert.equal(generations,2);assert.equal(accounts,2);
});
test('Vector-only production wiring leaves shared middleware and non-Vector routes unchanged',()=>{
 const global=readFileSync(resolve(__dirname,'../src/middleware/auth.ts'),'utf8');assert.ok(!global.includes('createVectorAuthGate'));assert.match(global,/await auth.verifyIdToken\(token\)/);
 const saved=readFileSync(resolve(__dirname,'../src/routes/chat.ts'),'utf8');assert.match(saved,/createChatRouter\(authenticateVector/);
 const stateless=readFileSync(resolve(__dirname,'../src/routes/recommendations.ts'),'utf8');assert.match(stateless,/vectorRequestScope, createVectorAuthGate\(token=>auth.verifyIdToken\(token\),\{optional:true\}\)/);assert.match(stateless,/const userId = await getOptionalUserId\(req\)/);
 for(const file of ['auth.ts','library.ts','preferences.ts']){const source=readFileSync(resolve(__dirname,'../src/routes',file),'utf8');assert.ok(!source.includes('createVectorAuthGate'));}
});


test('standalone five-second auth budget fences late success without an inherited watchdog',async()=>{
 const f=surfaces(),clock=new Clock(),gate=deferred<DecodedIdToken>();let dispatch=0;
 const work=createVectorAuthGate(()=>gate.promise,{timer:clock,now:()=>clock.now()})(f.request,f.response,()=>{dispatch++;});await flush();clock.advance(5000);await work;
 assert.equal(f.status,503);assert.deepEqual(f.bodies,[{code:'VECTOR_AUTH_TIMEOUT',error:'Authentication deadline exceeded.'}]);gate.resolve(decoded());await flush();assert.equal(dispatch,0);assert.equal(f.request.user,undefined);assert.equal(clock.timers.size,0);
});
