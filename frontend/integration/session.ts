export type HarnessAccount = 'alice'|'bob'|'fresh';
export interface BrowserHarnessConfig { runId:string; apiUrl:'http://127.0.0.1:5100/api' }
export function browserHarnessConfig(env:Readonly<Record<string,string|undefined>>):BrowserHarnessConfig {
  if(env.EXPO_PUBLIC_CORTEX_E2E_ENABLE!=='LOCAL_FAKE_ONLY' || !/^[a-f0-9]{16}$/.test(env.EXPO_PUBLIC_CORTEX_E2E_RUN_ID??'') ||
    env.EXPO_PUBLIC_API_URL!=='http://127.0.0.1:5100/api' || Object.keys(env).some(key=>key.startsWith('EXPO_PUBLIC_FIREBASE_')&&env[key]))
    throw new Error('Isolated browser harness configuration rejected.');
  return {runId:env.EXPO_PUBLIC_CORTEX_E2E_RUN_ID!,apiUrl:'http://127.0.0.1:5100/api'};
}
let config:BrowserHarnessConfig|null=null, account:HarnessAccount|null=null;
export const fakeSession={
  configure(value:BrowserHarnessConfig){config=value;account=null;
    try{const saved=globalThis.localStorage?.getItem(`cortex-e2e-session:${value.runId}`);if(['alice','bob','fresh'].includes(saved??''))account=saved as HarnessAccount;}catch{}
  },
  current(){if(!config)throw new Error('Harness session not configured.');return account?{uid:`e2e_${config.runId}_${account}`,token:`cortex-local-${config.runId}-${account}`}:null;},
  select(value:HarnessAccount|null){if(!config)throw new Error('Harness session not configured.');account=value;
    try{if(value)globalThis.localStorage?.setItem(`cortex-e2e-session:${config.runId}`,value);else globalThis.localStorage?.removeItem(`cortex-e2e-session:${config.runId}`);}catch{}
  },
};
export async function verifyHarnessServer(config:BrowserHarnessConfig,fetcher:typeof fetch=fetch){
  const response=await fetcher('http://127.0.0.1:5100/__harness',{redirect:'error',signal:AbortSignal.timeout(5000)});
  const data=await response.json();if(!response.ok||data.mode!=='isolated-chat-harness'||data.runId!==config.runId)throw new Error('Wrong local test server.');
}
