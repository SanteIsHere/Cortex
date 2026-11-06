import {test} from 'node:test';
import assert from 'node:assert/strict';
import {browserHarnessConfig,fakeSession,verifyHarnessServer} from '../integration/session';
test('browser harness requires explicit fake mode, run ID and exact local API',async()=>{
  const env={EXPO_PUBLIC_CORTEX_E2E_ENABLE:'LOCAL_FAKE_ONLY',EXPO_PUBLIC_CORTEX_E2E_RUN_ID:'0123456789abcdef',EXPO_PUBLIC_API_URL:'http://127.0.0.1:5100/api'};
  assert.throws(()=>browserHarnessConfig({}));assert.throws(()=>browserHarnessConfig({...env,EXPO_PUBLIC_API_URL:'https://production.invalid/api'}));
  assert.throws(()=>browserHarnessConfig({...env,EXPO_PUBLIC_FIREBASE_API_KEY:'not-allowed'}));
  const config=browserHarnessConfig(env);fakeSession.configure(config);fakeSession.select('alice');assert.ok(fakeSession.current()?.uid.endsWith('_alice'));
  fakeSession.select('bob');assert.ok(fakeSession.current()?.uid.endsWith('_bob'));fakeSession.select(null);assert.equal(fakeSession.current(),null);
  await assert.rejects(verifyHarnessServer(config,(async()=>new Response(JSON.stringify({mode:'production',runId:config.runId}))) as typeof fetch));
  await verifyHarnessServer(config,(async()=>new Response(JSON.stringify({mode:'isolated-chat-harness',runId:config.runId}))) as typeof fetch);
});
