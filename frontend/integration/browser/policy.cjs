const path=require('node:path');
const ROOT=path.resolve(__dirname,'../..');
const CHROME=['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome','/usr/bin/chromium','/usr/bin/chromium-browser'];
function browserConfig(env){
  if(env.CORTEX_BROWSER_ENABLE!=='OFFLINE_FIXTURES_ONLY'||!/^[a-f0-9]{16}$/.test(env.CORTEX_BROWSER_RUN_ID||''))throw new Error('Explicit offline browser opt-in/run ID required.');
  if(Object.keys(env).some(key=>/^(DATABASE_|FIREBASE_|EXPO_PUBLIC_FIREBASE_|CORTEX_E2E_|GEMINI_API_KEY$|RAWG_API_KEY$|GOOGLE_APPLICATION_CREDENTIALS$|NODE_OPTIONS$|NODE_PATH$)/.test(key)))throw new Error('Inherited service/preload configuration rejected.');
  if(env.EXPO_PUBLIC_API_URL&&env.EXPO_PUBLIC_API_URL!=='http://127.0.0.1:5100/api')throw new Error('Wrong API target.');
  const chrome=env.CORTEX_BROWSER_CHROME||CHROME[process.platform==='darwin'?0:1];
  if(!CHROME.includes(chrome))throw new Error('Unapproved browser executable.');
  return Object.freeze({runId:env.CORTEX_BROWSER_RUN_ID,chrome,directory:path.join(ROOT,'integration/.local',env.CORTEX_BROWSER_RUN_ID),root:ROOT});
}
function allowedRequest(value){
  try{const url=new URL(value);return ['http://127.0.0.1:8082','http://127.0.0.1:5100'].includes(url.origin)&&!url.username&&!url.password;}catch{return false;}
}
function buildEnvironment(config,env){
  return {CORTEX_BROWSER_ENABLE:'OFFLINE_FIXTURES_ONLY',CORTEX_BROWSER_RUN_ID:config.runId,CORTEX_BROWSER_CHROME:config.chrome,PATH:env.PATH||'',TMPDIR:path.join(config.directory,'tmp'),LANG:'en_US.UTF-8',CI:'1',EXPO_OFFLINE:'1',EXPO_NO_TELEMETRY:'1',EXPO_NO_DOTENV:'1',
    EXPO_PUBLIC_CORTEX_E2E_ENABLE:'LOCAL_FAKE_ONLY',EXPO_PUBLIC_CORTEX_E2E_RUN_ID:config.runId,EXPO_PUBLIC_API_URL:'http://127.0.0.1:5100/api'};
}
module.exports={ROOT,CHROME,browserConfig,allowedRequest,buildEnvironment};
