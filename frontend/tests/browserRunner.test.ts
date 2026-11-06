import {test} from 'node:test';
import assert from 'node:assert/strict';
const {browserConfig,allowedRequest,buildEnvironment}=require('../integration/browser/policy.cjs');
const {createFixtures}=require('../integration/browser/fixtures.cjs');
const {run}=require('../integration/browser/runner.cjs');
const runId='0123456789abcdef',env={CORTEX_BROWSER_ENABLE:'OFFLINE_FIXTURES_ONLY',CORTEX_BROWSER_RUN_ID:runId};
test('browser runner fails before filesystem/browser work without explicit opt-in',async()=>{
  await assert.rejects(run({}));assert.throws(()=>browserConfig({...env,NODE_OPTIONS:'preload'}));assert.throws(()=>browserConfig({...env,DATABASE_PASSWORD:'not-read'}));
  assert.throws(()=>browserConfig({...env,CORTEX_BROWSER_CHROME:'/tmp/untrusted-browser'}));
});
test('browser network allows only exact fixture origins and child environment never inherits service data',()=>{
  for(const url of ['https://127.0.0.1:5100/api','http://localhost:5100/api','http://127.0.0.1:5100.evil/api','https://firebase.googleapis.com','http://user:pass@127.0.0.1:5100/api','http://127.0.0.1:4000'])assert.equal(allowedRequest(url),false);
  assert.equal(allowedRequest('http://127.0.0.1:5100/api/chat'),true);assert.equal(allowedRequest('http://127.0.0.1:8082/bundle.js'),true);
  const child=buildEnvironment(browserConfig(env),{PATH:'/test/bin',UNRELATED_SECRET:'do-not-copy'});
  assert.equal(child.UNRELATED_SECRET,undefined);assert.equal(child.EXPO_NO_DOTENV,'1');assert.equal(child.EXPO_OFFLINE,'1');assert.equal(child.EXPO_NO_TELEMETRY,'1');
});
test('memory API fixtures enforce identity, ownership, stable requests, failed/pending retries and deletion',()=>{
  const f=createFixtures(runId),alice=`Bearer cortex-local-${runId}-alice`,bob=`Bearer cortex-local-${runId}-bob`;
  assert.equal(f.handle('GET','/api/chat/conversations',undefined).status,401);
  for(const token of [alice,bob])assert.equal(f.handle('POST','/api/auth/sync',token,{}).status,201);
  const c=f.handle('POST','/api/chat/conversations',alice,{creationKey:'key'}).data.conversation;
  assert.equal(f.handle('GET',`/api/chat/conversations/${c.conversationId}`,bob).status,404);
  const path=`/api/chat/conversations/${c.conversationId}`,input={requestId:'00000000-0000-4000-8000-000000000099',expectedLastTurnNo:0,message:'Fixture',filter:'Steam Deck'};
  f.failNext();assert.equal(f.handle('POST',path+'/messages',alice,input).data.status,'failed');
  assert.equal(f.handle('POST',path+'/messages',alice,{...input,filter:'changed'}).status,409);
  assert.equal(f.handle('POST',path+`/requests/${input.requestId}/retry`,alice,{}).data.status,'completed');
  assert.equal(f.rows('alice',c.conversationId).length,2);
  const pending=f.seedPending('alice',c.conversationId,'Steam Deck');assert.equal(f.handle('GET',path+`/requests/${pending.requestId}`,alice).data.status,'pending');
  assert.equal(f.handle('POST',path+`/requests/${pending.requestId}/retry`,alice,{filter:'changed'}).status,400);
  assert.equal(f.handle('POST',path+`/requests/${pending.requestId}/retry`,alice).data.status,'completed');
  assert.equal(f.rows('alice',c.conversationId).length,4);assert.equal(f.handle('DELETE',path,bob).status,404);assert.equal(f.handle('DELETE',path,alice).status,204);
});
test('memory fixture pages whole exchanges and does not save guest cards before explicit authenticated action',()=>{
  const f=createFixtures(runId),a=`Bearer cortex-local-${runId}-alice`;f.handle('POST','/api/auth/sync',a,{});
  const c=f.handle('POST','/api/chat/conversations',a,{creationKey:'key'}).data.conversation,path=`/api/chat/conversations/${c.conversationId}`;
  for(let i=0;i<23;i++)f.handle('POST',path+'/messages',a,{requestId:`00000000-0000-4000-8000-${i.toString().padStart(12,'0')}`,expectedLastTurnNo:i,message:'Fixture',filter:null});
  const first=f.handle('GET',path+'/messages',a).data;assert.equal(first.messages.length,40);
  assert.equal(f.handle('GET',path+`/messages?beforeTurn=${first.nextBeforeTurn}`,a).data.messages.length,6);
  assert.equal(f.handle('POST','/api/recommendations/chat',undefined,{}).status,200);assert.equal(f.saved('alice').length,0);
  assert.equal(f.handle('POST','/api/library',a,{game:{id:'3498'}}).status,200);assert.equal(f.saved('alice').length,1);assert.equal(f.saved('bob').length,0);
});

test('frontend shell launcher rejects Node preloads before executing a Node child',()=>{
  const {spawnSync}=require('node:child_process');
  const path=require('node:path');
  for(const launcher of ['../integration/browser/run.sh']) {
    const result=spawnSync('/bin/sh',[path.resolve(__dirname,launcher)],{env:{PATH:'/usr/bin:/bin',NODE_OPTIONS:'--require=/nonexistent-forbidden-preload'},encoding:'utf8'});
    assert.equal(result.status,1);assert.match(result.stderr,/Node preloads/);assert.doesNotMatch(result.stderr,/Cannot find module/);
  }
});
