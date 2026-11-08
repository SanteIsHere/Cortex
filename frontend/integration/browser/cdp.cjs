class Cdp {
  constructor(socket){this.socket=socket;this.sequence=0;this.pending=new Map();this.listeners=new Map();
    socket.addEventListener('message',event=>{const value=JSON.parse(String(event.data));if(value.id){const pending=this.pending.get(value.id);if(!pending)return;this.pending.delete(value.id);clearTimeout(pending.timer);value.error?pending.reject(new Error(`Browser protocol ${value.error.code}`)):pending.resolve(value.result);}else{for(const listener of this.listeners.get(value.method)||[])listener(value);}});
  }
  static async connect(url){if(!/^ws:\/\/127\.0\.0\.1:\d+\/devtools\/browser\/[a-f0-9-]+$/.test(url))throw new Error('Wrong debugging endpoint.');
    const socket=new WebSocket(url);await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(new Error('Browser connection timed out.')),10000);socket.addEventListener('open',()=>{clearTimeout(timer);resolve();},{once:true});socket.addEventListener('error',()=>{clearTimeout(timer);reject(new Error('Browser connection failed.'));},{once:true});});return new Cdp(socket);
  }
  send(method,params={},sessionId){const id=++this.sequence;return new Promise((resolve,reject)=>{const timer=setTimeout(()=>{this.pending.delete(id);reject(new Error(`Browser protocol timeout: ${method}`));},15000);this.pending.set(id,{resolve,reject,timer});this.socket.send(JSON.stringify({id,method,params,...(sessionId?{sessionId}:{})}));});}
  on(method,listener){const list=this.listeners.get(method)||[];list.push(listener);this.listeners.set(method,list);}
  close(){for(const pending of this.pending.values()){clearTimeout(pending.timer);pending.reject(new Error('Browser closed.'));}this.pending.clear();this.socket.close();}
}
module.exports={Cdp};
