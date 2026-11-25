/** V2 compatibility only: fake driver, static source inspection, no live pool/bootstrap/provider imports. */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {resolve,join} from 'node:path';
import type {Pool,PoolConnection} from 'mysql2/promise';
import {createVectorDatabase,VectorDatabaseInterrupted,type VectorDriverConnection,type VectorDriverPool} from '../src/database/vectorDatabase';
import {createVectorConnectionAdmission,VECTOR_MAX_OUTSTANDING_ACQUISITIONS} from '../src/database/vectorAdmission';
import {createVectorProcessingBudget,createVectorStageDeadline} from '../src/services/vectorDeadline';
import {currentVectorDeadline,withVectorExecution,withVectorFinalization,vectorOptionalSignal,checkVectorProcessingActive} from '../src/services/vectorExecution';
import {chatPersistence} from '../src/database/chatPersistence';
import {Clock,deferred,flush} from './vectorInfrastructureFixture';
const root=resolve(__dirname,'..');
const read=(name:string)=>readFileSync(join(root,name),'utf8');
const limits={timeoutMs:100,acquireTimeoutMs:20,statementTimeoutMs:30};
function driver(){
 const events:string[]=[],statements:{sql:string;values:unknown[]}[]=[];
 const connection:VectorDriverConnection={query:async(sql,values=[])=>{events.push('read');statements.push({sql,values});return [[{value:1}],[]];},execute:async(sql,values=[])=>{events.push('write');statements.push({sql,values});return [{affectedRows:1},[]];},
  beginTransaction:async()=>{events.push('begin');},commit:async()=>{events.push('commit');},rollback:async()=>{events.push('rollback');},release:()=>{events.push('release');},destroy:()=>{events.push('destroy');}};
 return {connection,events,statements};
}
// Verify actual installed mysql2 types structurally; never instantiate either argument.
const acceptsMysql2=(pool:Pool,connection:PoolConnection)=>{const driverPool:VectorDriverPool=pool;const owned:VectorDriverConnection=connection;return {driverPool,owned};};void acceptsMysql2;

test('V2 mysql2 public destruction removes a pooled handle, without claiming server cancellation',()=>{
 const version=JSON.parse(read('node_modules/mysql2/package.json')).version;assert.match(version,/^3\./);
 assert.match(read('node_modules/mysql2/lib/promise/pool_connection.js'),/destroy\(\)\s*\{\s*return this\.connection\.destroy\(\)/);
 assert.match(read('node_modules/mysql2/lib/pool_connection.js'),/destroy\(\)\s*\{\s*this\._removeFromPool\(\);\s*super\.destroy\(\)/);
 assert.match(read('node_modules/mysql2/lib/base/connection.js'),/destroy\(\)\s*\{\s*this\.close\(\)/);
 assert.match(read('node_modules/mysql2/lib/base/connection.js'),/this\.stream\.end\(\)/);
});
test('V2 pool remains ten with its existing queue policy; eight outstanding attempts is not a connection reservation',async()=>{
 const config=read('src/config/dbConn.ts');assert.match(config,/connectionLimit:\s*10/);assert.match(config,/waitForConnections:\s*true/);assert.match(config,/queueLimit:\s*0/);assert.equal(VECTOR_MAX_OUTSTANDING_ACQUISITIONS,8);
 const admission=createVectorConnectionAdmission(VECTOR_MAX_OUTSTANDING_ACQUISITIONS),held:object[]=[];
 for(let i=0;i<10;i++)held.push(await admission.acquire(async()=>({})));
 assert.equal(held.length,10);assert.equal(admission.snapshot().outstanding,0);assert.equal(admission.diagnostics().admittedTotal,10);
});
test('Phase 6 imports are limited to approved Vector consumers; infrastructure has no bootstrap side effects',()=>{
 const newFiles=new Set(['src/database/vectorDatabase.ts','src/database/vectorAdmission.ts','src/services/vectorDeadline.ts','src/services/vectorExecution.ts']);
 const walk=(directory:string):string[]=>readdirSync(join(root,directory),{withFileTypes:true}).flatMap(entry=>entry.isDirectory()?walk(directory+'/'+entry.name):entry.name.endsWith('.ts')?[directory+'/'+entry.name]:[]);
 const consumers=new Set(['src/database/savedChatStorage.ts','src/services/savedChatReads.ts','src/services/chatService.ts','src/services/chatTurns.ts','src/services/vectorProvider.ts','src/services/vectorEnrichment.ts','src/services/igdbTransport.ts','src/services/gameMetadata.ts','src/services/recommendationEnrichment.ts','src/services/vectorFallback.ts','src/services/recommendationContext.ts','src/middleware/vectorAuth.ts','src/services/vectorHydrationDependencies.ts','src/services/vectorGameCache.ts','src/services/geminiChatAdapter.ts','src/services/statelessVector.ts','src/routes/chat.ts','src/routes/recommendations.ts','src/routes/vectorRequestScope.ts']);
 for(const file of walk('src'))if(!newFiles.has(file)&&!consumers.has(file))assert.doesNotMatch(read(file),/(?:from\s*|import\s*\(|require\s*\()\s*['"][^'"]*(?:vectorDatabase|vectorAdmission|vectorDeadline|vectorExecution)['"]/i,file);
 for(const file of newFiles)assert.doesNotMatch(read(file),/from\s*['"][^'"]*(?:dbConn|firebase|geminiService|igdbService|rawgService)|dotenv|process\.env|createPool|createConnection/);
 const clock=new Clock();let acquisitions=0;const db=createVectorDatabase({getConnection:async()=>{acquisitions++;return driver().connection;}},clock);const scope=db.scope(limits);withVectorExecution({},()=>{});scope.dispose();assert.equal(acquisitions,0);assert.equal(clock.timers.size,0);assert.equal(currentVectorDeadline(),undefined);
});
test('nested execution contexts cannot reset acquisition deadlines and restore the outer context afterward',async()=>{
 const clock=new Clock(),late=deferred<VectorDriverConnection>(),d=driver();let acquisitions=0;
 const db=createVectorDatabase({getConnection:()=>{acquisitions++;return late.promise;}},clock),parent=createVectorProcessingBudget({timeoutMs:100,finalizationReserveMs:30,now:()=>clock.now()});
 const work=withVectorExecution({processingDeadline:parent.processing,finalizationDeadline:parent.finalization},()=>withVectorExecution({processingDeadline:createVectorStageDeadline(1000,()=>clock.now())},async()=>{
  clock.advance(65);assert.equal(currentVectorDeadline()!.remainingMs(),5);const scope=db.scope(limits);const rejected=assert.rejects(scope.read('SELECT fixture'),e=>e instanceof VectorDatabaseInterrupted&&e.reason==='timeout');await flush();clock.advance(5);await rejected;scope.dispose();
 }));await work;late.resolve(d.connection);await flush();assert.equal(acquisitions,1);assert.deepEqual(d.events,['destroy']);assert.equal(currentVectorDeadline(),undefined);assert.equal(clock.timers.size,0);
});
test('explicit finalization capability inherits its original root rather than an expired processing cutoff',async()=>{
 const clock=new Clock(),budget=createVectorProcessingBudget({timeoutMs:100,finalizationReserveMs:30,now:()=>clock.now()}),d=driver();let acquisitions=0;const db=createVectorDatabase({getConnection:async()=>{acquisitions++;return d.connection;}},clock);
 await withVectorExecution({processingDeadline:budget.processing,finalizationDeadline:budget.finalization},async()=>{
  clock.advance(75);assert.throws(checkVectorProcessingActive);await withVectorFinalization(async()=>{
   const scope=db.scope(limits);await scope.transaction(async tx=>{await tx.write('UPDATE chat_messages SET status = ?',['completed']);});scope.dispose();
   clock.advance(25);await assert.rejects(db.scope(limits).read('SELECT fixture'),e=>e instanceof VectorDatabaseInterrupted&&e.reason==='timeout');
  });
 });assert.equal(acquisitions,1);assert.deepEqual(d.events,['begin','write','commit','release']);
});
test('optional cancellation is explicitly passed to optional storage and does not cancel a separately authorized root',async()=>{
 const clock=new Clock(),optional=new AbortController(),budget=createVectorProcessingBudget({timeoutMs:100,finalizationReserveMs:30,now:()=>clock.now()}),d=driver();let acquisitions=0;const db=createVectorDatabase({getConnection:async()=>{acquisitions++;return d.connection;}},clock);
 await withVectorExecution({processingDeadline:budget.processing,finalizationDeadline:budget.finalization,optionalSignal:optional.signal},async()=>{
  optional.abort();assert.throws(checkVectorProcessingActive);await assert.rejects(db.scope({...limits,signal:vectorOptionalSignal()}).read('SELECT fixture'),e=>e instanceof VectorDatabaseInterrupted&&e.reason==='cancelled');
  await withVectorFinalization(async()=>{const scope=db.scope(limits);await scope.transaction(async tx=>{await tx.write('UPDATE chat_messages SET status = ?',['completed']);});scope.dispose();});
 });assert.equal(acquisitions,1);assert.deepEqual(d.events,['begin','write','commit','release']);
});
test('adapter accepts actual V2 owner-scoped library/title/deletion SQL and preserves parameter/result shapes',async()=>{
 const library=read('src/services/recommendationContext.ts').match(/`(SELECT g\.title, ugl\.status,[\s\S]*?LIMIT 40)`/)?.[1];
 const title=read('src/services/chatTurns.ts').match(/'(UPDATE chat_conversations SET title = \?[^']+)'/)?.[1];
 const deletions=[...read('src/services/chatService.ts').matchAll(/'(DELETE FROM chat_conversations WHERE[^']+)'/g)].map(match=>match[1]);
 assert.ok(library);assert.ok(title);assert.equal(deletions.length,2);assert.match(library,/WHERE ugl\.user_id = \?/);assert.match(title,/conversation_id = \? AND owner_user_id = \?/);
 const clock=new Clock(),d=driver(),scope=createVectorDatabase({getConnection:async()=>d.connection},clock).scope(limits);
 // Separate handles per operation: the fake object is reused only after its simulated release.
 assert.deepEqual(await scope.read(library,[27]),[[{value:1}],[]]);await scope.transaction(async tx=>{await tx.write(title,['First message','New conversation','fixture-conversation',27]);});
 for(const sql of deletions)await scope.write(sql,sql.includes('conversation_id')?['fixture-conversation',27]:[27]);scope.dispose();
 assert.deepEqual(d.statements.map(statement=>statement.sql),[library,title,...deletions]);assert.deepEqual(d.statements.map(statement=>statement.values),[[27],['First message','New conversation','fixture-conversation',27],['fixture-conversation',27],[27]]);
});
test('diagnostic failure during an uncertain COMMIT never adds SQL, retry, rollback or release',async()=>{
 const clock=new Clock(),admission=createVectorConnectionAdmission(8,{now:()=>clock.now()}),d=driver(),ack=deferred<void>(),entered=deferred<void>(),abort=new AbortController();
 d.connection.commit=async()=>{d.events.push('commit');admission.report(()=>{throw new Error('private collector failure');});entered.resolve();await ack.promise;};
 const scope=createVectorDatabase({getConnection:async()=>d.connection},clock,admission).scope({...limits,signal:abort.signal});
 const work=chatPersistence(()=>scope.transaction(async tx=>{await tx.write('UPDATE chat_messages SET status = ?',['completed']);}));const rejected=assert.rejects(work,(error:unknown)=>error instanceof Error&&'code' in error&&error.code==='CHAT_PERSISTENCE_UNCERTAIN');await entered.promise;abort.abort();await rejected;ack.resolve();await flush();
 assert.deepEqual(d.events,['begin','write','commit','destroy']);assert.equal(admission.diagnostics().monitoringFailuresTotal,1);assert.equal(admission.diagnostics().outstanding,0);assert.equal(d.statements.length,1);
});
