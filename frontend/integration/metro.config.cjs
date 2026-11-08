if(process.env.EXPO_NO_DOTENV!=='1'||process.env.EXPO_PUBLIC_CORTEX_E2E_ENABLE!=='LOCAL_FAKE_ONLY')throw new Error('Explicit offline bundler opt-in required.');
const {getDefaultConfig}=require('@expo/metro-config');
const path=require('node:path');
const root=path.resolve(__dirname,'..'),config=getDefaultConfig(root);
config.resolver.resolveRequest=(context,name,platform)=>{
  if(platform==='web'&&name==='react-native')name='react-native-web';
  const result=context.resolveRequest(context,name,platform);
  if(result.type==='sourceFile'){
    if(result.filePath===path.join(root,'src/services/chatAuth.ts'))return {type:'sourceFile',filePath:path.join(__dirname,'authShim.ts')};
    if(result.filePath===path.join(root,'src/services/firebase.ts')||/[\/]node_modules[\/](?:firebase|@firebase)[\/]/.test(result.filePath))throw new Error('Firebase is forbidden in the isolated browser shell.');
  }
  return result;
};
module.exports=config;
