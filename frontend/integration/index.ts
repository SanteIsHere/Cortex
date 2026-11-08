import {browserHarnessConfig,fakeSession,verifyHarnessServer} from './session';
// Separate explicit bundler entry. Production frontend/index.ts and App.tsx are unchanged.
async function start(){
  const config=browserHarnessConfig({EXPO_PUBLIC_CORTEX_E2E_ENABLE:process.env.EXPO_PUBLIC_CORTEX_E2E_ENABLE,
    EXPO_PUBLIC_CORTEX_E2E_RUN_ID:process.env.EXPO_PUBLIC_CORTEX_E2E_RUN_ID,EXPO_PUBLIC_API_URL:process.env.EXPO_PUBLIC_API_URL,
    EXPO_PUBLIC_FIREBASE_API_KEY:process.env.EXPO_PUBLIC_FIREBASE_API_KEY,EXPO_PUBLIC_FIREBASE_PROJECT_ID:process.env.EXPO_PUBLIC_FIREBASE_PROJECT_ID,
    EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN:process.env.EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN,EXPO_PUBLIC_FIREBASE_STORAGE_BUCKET:process.env.EXPO_PUBLIC_FIREBASE_STORAGE_BUCKET,
    EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID:process.env.EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,EXPO_PUBLIC_FIREBASE_APP_ID:process.env.EXPO_PUBLIC_FIREBASE_APP_ID});
  if(globalThis.location?.hostname!=='127.0.0.1'||globalThis.location?.port!=='8082')throw new Error('Loopback browser origin required.');
  await verifyHarnessServer(config);fakeSession.configure(config);
  const {AppRegistry}=require('react-native-web');const {buildChatHarness}=require('./ChatHarness');
  AppRegistry.registerComponent('CortexOfflineChat',()=>buildChatHarness(config));AppRegistry.runApplication('CortexOfflineChat',{rootTag:document.getElementById('root')});
}
void start().catch(()=>{throw new Error('Offline test shell refused to mount.');});
