import React,{useState} from 'react';
import {View,Text,Pressable} from 'react-native';
import type {ChatScreenProps} from '../src/components/ChatModal';
import {fakeSession,HarnessAccount,BrowserHarnessConfig} from './session';
import {createGuestSaveIntent,bindGuestSaveIntent,guestSaveForOwner,GuestSaveIntent} from '../src/services/guestSaveIntent';
import {newChatRequestId} from '../src/services/chatStorage';
import {synchronizeLogin} from '../src/services/chatLogin';
/** This test shell mounts actual ChatModal, not production App/AuthModal or Firebase SDK. */
export function buildChatHarness(config:BrowserHarnessConfig){
  // Required after configuration + server handshake, with the test-only auth module alias.
  const ChatModal=require('../src/components/ChatModal').default as React.ComponentType<ChatScreenProps>;
  return function ChatHarness(){
    const [identity,setIdentity]=useState(fakeSession.current()),[visible,setVisible]=useState(true),[busy,setBusy]=useState(false),[revision,setRevision]=useState(0);
    const [intent,setIntent]=useState<GuestSaveIntent|null>(null),[error,setError]=useState<string|null>(null);
    const login=async(account:HarnessAccount)=>{
      if(busy)return;setBusy(true);setError(null);
      const next={uid:`e2e_${config.runId}_${account}`,token:`cortex-local-${config.runId}-${account}`};
      try{await synchronizeLogin(async signal=>{const response=await fetch(config.apiUrl+'/auth/sync',{method:'POST',redirect:'error',signal,
        headers:{Authorization:`Bearer ${next.token}`,'Content-Type':'application/json'},body:JSON.stringify({first_name:account,last_name:'Fixture'})});
        if(!response.ok)throw new Error('Local sync failed.');return response.json();},()=>true,()=>{
          setIntent(old=>identity&&identity.uid!==next.uid?null:bindGuestSaveIntent(old,next.uid));fakeSession.select(account);setIdentity(next);setRevision(n=>n+1);setVisible(true);
        });}catch{setError('Local test login failed.');}finally{setBusy(false);}
    };
    return <View style={{flex:1}}>
      <Text>ISOLATED TEST SHELL — fake identities/providers only</Text>
      {(['alice','bob','fresh'] as const).map(account=><Pressable key={account} accessibilityRole="button" accessibilityLabel={`Harness login ${account}`} disabled={busy} onPress={()=>void login(account)}><Text>Login {account}</Text></Pressable>)}
      <Pressable accessibilityRole="button" accessibilityLabel="Harness logout" disabled={busy} onPress={()=>{fakeSession.select(null);setIdentity(null);setIntent(null);}}><Text>Logout</Text></Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel="Harness open Vector" onPress={()=>setVisible(true)}><Text>Open Vector</Text></Pressable>
      {error&&<Text>{error}</Text>}
      <ChatModal key={identity?.uid??'guest'} visible={visible} authUid={identity?.uid??null} authToken={identity?.token??null}
        authRestoring={busy} loginRevision={revision} onClose={()=>setVisible(false)}
        onGuestSaveRequested={card=>{setIntent(createGuestSaveIntent(card,newChatRequestId()));setVisible(false);}}
        guestSaveIntent={guestSaveForOwner(intent,identity?.uid??null)} onDismissGuestSave={id=>setIntent(old=>old?.id===id?null:old)}/>
    </View>;
  };
}
