/** Offline policy/SDK wiring tests: fake generation, clocks and providers. */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {GenerateContentResponse,type GenerateContentParameters} from '@google/genai';
import type {Pool} from 'mysql2/promise';
import {createVectorFallback,VECTOR_GENERATION_BUDGET_MS,VECTOR_MIN_ATTEMPT_MS,isEligibleVectorFallback} from '../src/services/vectorFallback';
import {withVectorExecution} from '../src/services/vectorExecution';
import {createVectorStageDeadline} from '../src/services/vectorDeadline';
import {VectorProviderFailure} from '../src/services/vectorProvider';
import {DatabaseError} from '../src/database/errors';
import {recommendationContext,DIFFICULTY_CONTEXT_TTL_MS} from '../src/services/recommendationContext';
import {deferred,flush} from './vectorInfrastructureFixture';
const attempts=[{model:'fixture-primary',timeoutMs:12000},{model:'fixture-secondary',timeoutMs:12000},{model:'fixture-fallback',timeoutMs:12000}];
const request={contents:'Fixture content',config:{systemInstruction:'Fixture server instruction',responseMimeType:'application/json'}};
const response=()=>new GenerateContentResponse();
const failed=(status:number)=>Object.assign(new Error('Fixture private error'),{status});
const outcome=(expected:string)=>(error:unknown)=>error instanceof VectorProviderFailure&&error.outcome===expected;
test('eligible fallback preserves attempt order, request content/configuration and documented SDK abort signal',async()=>{
 const calls:GenerateContentParameters[]=[],value=response();
 const send=createVectorFallback(async input=>{calls.push(input);if(calls.length===1)throw failed(503);if(calls.length===2)throw failed(429);return value;},attempts);
 assert.equal(await send(request),value);assert.deepEqual(calls.map(c=>c.model),attempts.map(a=>a.model));
 for(const call of calls){assert.equal(call.contents,request.contents);assert.equal(call.config?.systemInstruction,request.config.systemInstruction);assert.equal(call.config?.responseMimeType,'application/json');assert.equal(call.config?.httpOptions?.timeout,12000);assert.ok(call.config?.abortSignal instanceof AbortSignal);}
 assert.equal('abortSignal' in request.config,false);assert.equal(VECTOR_GENERATION_BUDGET_MS,28000);assert.equal(VECTOR_MIN_ATTEMPT_MS,10000);
});
test('noneligible model failure never triggers a second attempt',async()=>{
 let calls=0;const send=createVectorFallback(async()=>{calls++;throw failed(400);},attempts);await assert.rejects(send(request));assert.equal(calls,1);
 for(const status of [429,500,503])assert.equal(isEligibleVectorFallback(failed(status)),true);
 assert.equal(isEligibleVectorFallback(failed(403)),false);assert.equal(isEligibleVectorFallback({status:503}),false);
});
test('individual model timeout aborts that attempt and permits fallback without parent cancellation',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});let now=0;const signals:AbortSignal[]=[],late=deferred<GenerateContentResponse>(),entered=deferred<void>();
 const send=createVectorFallback(async input=>{signals.push(input.config!.abortSignal!);if(signals.length===1){entered.resolve();return late.promise;}return response();},attempts,{now:()=>now});
 const work=send(request);await entered.promise;now=12000;t.mock.timers.tick(12000);await work;assert.equal(signals.length,2);assert.equal(signals[0].aborted,true);assert.equal(signals[1].aborted,false);late.resolve(response());await flush();assert.equal(signals.length,2);
});
test('two full attempt timeouts exhaust eligibility and never introduce a third attempt under ten seconds',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});let now=0,calls=0;const gates=[deferred<GenerateContentResponse>(),deferred<GenerateContentResponse>()],entered=[deferred<void>(),deferred<void>()];
 const send=createVectorFallback(async()=>{const i=calls++;entered[i].resolve();return gates[i].promise;},attempts,{now:()=>now});
 const work=assert.rejects(send(request),outcome('timeout'));await entered[0].promise;now=12000;t.mock.timers.tick(12000);await entered[1].promise;now=24000;t.mock.timers.tick(12000);await work;assert.equal(calls,2);gates.forEach(g=>g.resolve(response()));await flush();
});
test('parent cancellation aborts active SDK work and never starts fallback, including late rejection',async()=>{
 const abort=new AbortController(),late=deferred<GenerateContentResponse>(),entered=deferred<void>();let calls=0,signal:AbortSignal|undefined;
 const send=createVectorFallback(async input=>{calls++;signal=input.config?.abortSignal;entered.resolve();return late.promise;},attempts);
 const rejected=assert.rejects(withVectorExecution({optionalSignal:abort.signal},()=>send(request)),outcome('cancelled'));await entered.promise;abort.abort();await rejected;assert.equal(signal?.aborted,true);late.reject(failed(503));await flush();assert.equal(calls,1);
});
test('an explicit SDK caller signal is a parent cancellation, never an eligible model AbortError',async()=>{
 const abort=new AbortController(),entered=deferred<void>(),late=deferred<GenerateContentResponse>();let calls=0;
 const send=createVectorFallback(async()=>{calls++;entered.resolve();return late.promise;},attempts);
 const rejected=assert.rejects(send({...request,config:{...request.config,abortSignal:abort.signal}}),outcome('cancelled'));await entered.promise;abort.abort();await rejected;late.resolve(response());await flush();assert.equal(calls,1);
});
test('inherited allowance below ten seconds starts no attempt',async()=>{
 let calls=0,now=0;const send=createVectorFallback(async()=>{calls++;return response();},attempts,{now:()=>now});
 await assert.rejects(withVectorExecution({processingDeadline:createVectorStageDeadline(9000,()=>now)},()=>send(request)),outcome('timeout'));assert.equal(calls,0);
});
test('inherited exhaustion after an eligible failure cannot start fallback',async()=>{
 let now=0,calls=0;const send=createVectorFallback(async()=>{calls++;now=15000;throw failed(503);},attempts,{now:()=>now});
 await assert.rejects(withVectorExecution({processingDeadline:createVectorStageDeadline(15000,()=>now)},()=>send(request)),outcome('timeout'));assert.equal(calls,1);
});
test('a delayed timer cannot publish a late model result or start another generation',async()=>{
 let now=0,calls=0;const late=deferred<GenerateContentResponse>(),entered=deferred<void>();
 const send=createVectorFallback(async()=>{calls++;entered.resolve();return late.promise;},attempts,{now:()=>now});
 const work=assert.rejects(send(request));await entered.promise;now=29000;late.resolve(response());await work;assert.equal(calls,1);
});
test('database uncertainty remains the original error, not an eligible provider failure',async()=>{
 const db=new DatabaseError(503,'CHAT_PERSISTENCE_UNCERTAIN','Fixture uncertainty');let calls=0;
 const send=createVectorFallback(async()=>{calls++;throw db;},attempts);await assert.rejects(send(request),error=>error===db);assert.equal(calls,1);
});
test('sanitized generation diagnostics have fixed keys and cannot break generation',async()=>{
 const reports:unknown[]=[];const send=createVectorFallback(async()=>response(),attempts,{report:record=>{reports.push(record);throw Error('private collector');}});
 await send(request);assert.deepEqual(Object.keys(reports[0] as object),['attempt','model','outcome','elapsedMs']);assert.equal(JSON.stringify(reports).includes('Fixture'),false);
});
test('successful attempts report the answering model and token counts for benchmarking',async()=>{
 const reports:any[]=[];
 const withUsage=()=>Object.assign(new GenerateContentResponse(),{usageMetadata:{promptTokenCount:2140,thoughtsTokenCount:0,candidatesTokenCount:412}});
 let calls=0;const send=createVectorFallback(async()=>{if(calls++===0)throw failed(503);return withUsage();},attempts,{report:record=>{reports.push(record);}});
 await send(request);
 assert.deepEqual(reports[0],{attempt:1,model:'fixture-primary',outcome:'failed',elapsedMs:reports[0].elapsedMs});
 assert.deepEqual(reports[1],{attempt:2,model:'fixture-secondary',outcome:'ok',elapsedMs:reports[1].elapsedMs,promptTokens:2140,thoughtTokens:0,outputTokens:412});
});
test('installed SDK types and node transport expose the documented cancellation interface',()=>{
 const root=resolve(__dirname,'../node_modules/@google/genai');const meta=JSON.parse(readFileSync(root+'/package.json','utf8'));assert.match(meta.version,/^2\./);
 assert.match(readFileSync(root+'/dist/genai.d.ts','utf8'),/abortSignal\?: AbortSignal/);assert.match(readFileSync(root+'/dist/node/index.cjs','utf8'),/params\.config[^\n]*abortSignal/);
 const service=readFileSync(resolve(__dirname,'../src/services/geminiService.ts'),'utf8');assert.match(service,/GEMINI_LITE_MODEL \|\| VECTOR_MODEL, timeoutMs: 12_000/);assert.match(service,/VECTOR_SECONDARY_MODEL, timeoutMs: 12_000/);assert.match(service,/VECTOR_FALLBACK_MODEL, timeoutMs: 12_000/);assert.equal((service.match(/error instanceof DatabaseError \|\| error instanceof ChatProviderError/g)||[]).length,2);
});
const catalog={games:[],pagination:{page:1,pageSize:40,total:0,hasMore:false,hasPrev:false}};
test('shared difficulty lookup outlives one cancelled subscriber and retains its one-hour cache',async()=>{
 const gate=deferred<typeof catalog>(),abort=new AbortController();let calls=0;const context=recommendationContext({} as Pool,async()=>{calls++;return gate.promise;},()=>'shared',()=>{});
 const a=withVectorExecution({optionalSignal:abort.signal},()=>context.getDifficultyContextForGenre('RPG','Easy')),rejected=assert.rejects(a,outcome('cancelled'));
 const b=context.getDifficultyContextForGenre('RPG','Easy');await flush();abort.abort();await rejected;gate.resolve(catalog);assert.equal(await b,'shared');assert.equal(await context.getDifficultyContextForGenre('RPG','Easy'),'shared');assert.equal(calls,1);assert.equal(DIFFICULTY_CONTEXT_TTL_MS,3600000);
});
test('a permanently stalled difficulty entry expires independently and the next caller can try again',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});let calls=0,builds=0;const late=deferred<typeof catalog>();
 const context=recommendationContext({} as Pool,async()=>{calls++;return calls===1?late.promise:catalog;},()=>{builds++;return 'fresh';},()=>{});
 const first=context.getDifficultyContextForGenre('RPG','Easy');await flush();t.mock.timers.tick(20000);assert.equal(await first,'');assert.equal(builds,0);assert.equal(await context.getDifficultyContextForGenre('RPG','Easy'),'fresh');assert.equal(calls,2);late.resolve(catalog);await flush();assert.equal(builds,1);assert.equal(await context.getDifficultyContextForGenre('RPG','Easy'),'fresh');
});
test('failed shared entries are evicted, without changing the next request or genre/difficulty key',async()=>{
 let calls=0;const context=recommendationContext({} as Pool,async()=>{if(++calls===1)throw failed(503);return catalog;},()=>'retried',()=>{});
 assert.equal(await context.getDifficultyContextForGenre('RPG','Easy'),'');assert.equal(await context.getDifficultyContextForGenre('RPG','Easy'),'retried');assert.equal(calls,2);
});


test('fractional monotonic remaining allowance is floored for the SDK integer timeout without extending the root',async()=>{
 let timeout:number|undefined,now=0;
 const send=createVectorFallback(async input=>{timeout=input.config?.httpOptions?.timeout;return response();},attempts,{now:()=>now});
 await withVectorExecution({processingDeadline:createVectorStageDeadline(11500.75,()=>now)},()=>send(request));assert.equal(timeout,11500);
});
