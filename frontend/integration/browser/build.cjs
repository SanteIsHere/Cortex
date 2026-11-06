// Child process only, with a constructed allowlisted environment. No .env, credentials or sockets.
const fs=require('node:fs'),path=require('node:path');
const {browserConfig}=require('./policy.cjs');
async function build(config){
  if(process.env.EXPO_NO_DOTENV!=='1'||process.env.EXPO_PUBLIC_CORTEX_E2E_ENABLE!=='LOCAL_FAKE_ONLY')throw new Error('Offline build environment required.');
  const deny=()=>{throw new Error('Network is forbidden while building the fixture bundle.');};
  const net=require('node:net');net.connect=deny;net.createConnection=deny;net.Socket.prototype.connect=deny;
  require('node:tls').connect=deny;for(const name of ['node:http','node:https']){const api=require(name);api.request=deny;api.get=deny;}
  globalThis.fetch=deny;const dns=require('node:dns');for(const key of ['lookup','resolve','resolve4','resolve6'])dns[key]=deny;
  require('node:dgram').Socket.prototype.send=deny;
  const Metro=require('metro'),{FileStore}=require('metro-cache');
  const metro=await Metro.loadConfig({cwd:config.root,config:path.join(config.root,'integration/metro.config.cjs')});metro.maxWorkers=1;metro.resolver.useWatchman=false;
  metro.cacheStores=[new FileStore({root:path.join(config.directory,'metro-cache')})];
  metro.reporter={update(event){if(event.type==='bundling_error')throw new Error('Fixture bundle failed.');}};
  metro.serializer={...metro.serializer,processModuleFilter(module){
    if(/[/\\](?:firebase|@firebase)[/\\]|[/\\]src[/\\]services[/\\]firebase\.ts$|[/\\]frontend[/\\]App\.tsx$/.test(module.path))throw new Error('Forbidden production/auth module in fixture bundle.');return true;}};
  await Metro.runBuild(metro,{entry:path.join(config.root,'integration/index.ts'),out:path.join(config.directory,'bundle.js'),platform:'web',dev:false,minify:false,sourceMap:false});
  if(!fs.existsSync(path.join(config.directory,'bundle.js')))throw new Error('No fixture bundle.');
}
if(require.main===module){const config=browserConfig(process.env);void build(config).catch(error=>{console.error('Offline fixture build refused or failed.');if(typeof error?.targetModuleName==='string'&&/^[a-zA-Z0-9@._/:-]+$/.test(error.targetModuleName))console.error('Unresolved module:',error.targetModuleName);if(typeof error?.originModulePath==='string'&&error.originModulePath.startsWith(config.root))console.error('Importing source:',error.originModulePath);const location=String(error?.message||'').match(/Failed to get the SHA-1 for: ([^\n]+)/);if(location&&location[1].startsWith(config.root))console.error('Unindexed fixture source:',location[1]);console.error(String(error?.stack||'').split('\n').filter(line=>line.trim().startsWith('at ')).slice(0,7).join('\n'));process.exitCode=1;});}
module.exports={build};
