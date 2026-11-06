// Bundler alias only in integration/metro.config.cjs. Never imported by production App.
import { fakeSession } from './session';
export async function freshChatToken(uid:string,_force=false):Promise<string>{
  const identity=fakeSession.current();if(!identity||identity.uid!==uid)throw new Error('Harness account changed.');return identity.token;
}
export function isCurrentChatUser(uid:string):boolean{return fakeSession.current()?.uid===uid;}
