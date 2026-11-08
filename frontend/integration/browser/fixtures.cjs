// Deterministic memory protocol fixture only. No backend, SQL, Firebase, SDK, or external imports.
const {createHash}=require('node:crypto');
function createFixtures(runId){
  if(!/^[a-f0-9]{16}$/.test(runId))throw new Error('Invalid fixture run.');
  const users=new Map(),conversations=new Map(),library=new Map(),opened=new Map();let sequence=0,time=0,fail=false;
  const id=()=>`00000000-0000-4000-8000-${(++sequence).toString(16).padStart(12,'0')}`;
  const stamp=()=>new Date(Date.UTC(2026,0,1)+time++).toISOString();
  const card={gameId:null,external_api_id:'3498',title:'Local Fixture Game',rating:null,sessionLength:null,platforms:['PC'],matchRationale:null,difficulty:'Variable'};
  const accountFor=header=>['alice','bob','fresh'].find(a=>header===`Bearer cortex-local-${runId}-${a}`)||null;
  const response=(status,data)=>({status,data});
  const metadata=c=>({conversationId:c.id,title:c.title,status:'active',lastTurnNo:c.turns.length,processing:c.turns.some(t=>t.status==='pending'),createdAt:c.createdAt,updatedAt:c.updatedAt});
  const envelope=(c,t)=>({conversationId:c.id,requestId:t.requestId,turnNo:t.turnNo,status:t.status,messages:t.messages});
  const complete=(c,t)=>{t.status='completed';Object.assign(t.messages[1],{status:'completed',content:'Local fixture response.'+(t.input.message.startsWith('Pagination fixture')?'\nVariable-height fixture paragraph. '.repeat(t.turnNo%5):''),recommendation:{...card,platforms:[...card.platforms]},completedAt:stamp(),errorCode:null});c.updatedAt=stamp();};
  function reserve(c,input,pending=false){
    const turnNo=c.turns.length+1,createdAt=stamp(),requestId=input.requestId;
    const t={requestId,turnNo,input:{...input},hash:createHash('sha256').update(JSON.stringify(input)).digest('hex'),status:pending?'pending':fail?'failed':'completed',messages:[]};
    t.messages=['user','assistant'].map(role=>({messageId:id(),conversationId:c.id,turnNo,role,requestId,status:role==='user'?'completed':t.status,
      content:role==='user'?input.message:null,recommendation:null,errorCode:role==='assistant'&&t.status==='failed'?'PROVIDER_FAILED':null,createdAt,completedAt:role==='user'||t.status==='failed'?stamp():null}));
    c.turns.push(t);c.updatedAt=stamp();if(t.status==='completed')complete(c,t);fail=false;return t;
  }
  function handle(method,raw,header,body){
    const url=new URL(raw,'http://127.0.0.1:5100'),p=url.pathname;
    if(p==='/__harness'&&method==='GET')return response(200,{mode:'isolated-chat-harness',storage:'memory-fixture',runId});
    if(p==='/api/recommendations/chat'&&method==='POST')return response(200,{reply:'Local guest fixture.',recommendation:{...card}});
    const account=accountFor(header);if(!account)return response(401,{error:'Test authentication required.',code:'UNAUTHORIZED'});
    if(p==='/api/auth/sync'&&method==='POST'){const created=!users.has(account);users.set(account,true);return response(created?201:200,{user:{first_name:account,firebase_id:`e2e_${runId}_${account}`}});}
    if(!users.has(account))return response(403,{error:'Account required.',code:'CHAT_ACCOUNT_REQUIRED'});
    if(p==='/api/library'){
      const saved=library.get(account)||[];
      if(method==='GET')return response(200,{library:saved});
      if(method==='POST'&&/^[1-9]\d*$/.test(String(body?.game?.id))){if(!saved.some(g=>g.external_api_id===String(body.game.id)))saved.push({game_id:1,external_api_id:String(body.game.id),status:body.status||'backlog'});library.set(account,saved);return response(200,{status:'success',game_id:1});}
    }
    if(p==='/api/library/1'&&method==='DELETE'){library.set(account,[]);return response(200,{status:'removed'});}
    if(p==='/api/chat/conversations'){
      if(method==='POST'){
        if(typeof body?.creationKey!=='string')return response(400,{error:'Invalid creation key.'});
        let c=[...conversations.values()].find(c=>c.owner===account&&c.creationKey===body.creationKey);const created=!c;
        if(!c){c={id:id(),owner:account,creationKey:body.creationKey,title:'New conversation',createdAt:stamp(),updatedAt:stamp(),turns:[]};conversations.set(c.id,c);}
        opened.set(account,c.id);return response(created?201:200,{conversation:metadata(c)});
      }
      const all=[...conversations.values()].filter(c=>c.owner===account).sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt)||b.id.localeCompare(a.id));
      const cursor=url.searchParams.get('cursor'),start=cursor?all.findIndex(c=>c.id===cursor)+1:0,limit=Number(url.searchParams.get('limit')||20);
      const selected=all.slice(start,start+limit);return response(200,{conversations:selected.map(metadata),nextCursor:start+limit<all.length?selected.at(-1).id:null});
    }
    const match=p.match(/^\/api\/chat\/conversations\/([a-f0-9-]+)(.*)$/),c=match&&conversations.get(match[1]);
    if(!c||c.owner!==account)return response(404,{error:'Conversation not found.'});
    const suffix=match[2];if(!suffix&&method==='GET'){opened.set(account,c.id);return response(200,{conversation:metadata(c)});}
    if(!suffix&&method==='DELETE'){conversations.delete(c.id);return response(204,null);}
    if(suffix==='/messages'&&method==='GET'){
      const turns=c.turns.filter(t=>!url.searchParams.has('beforeTurn')||t.turnNo<Number(url.searchParams.get('beforeTurn'))),limit=Number(url.searchParams.get('limit')||20),selected=turns.slice(-limit);
      return response(200,{messages:selected.flatMap(t=>t.messages),nextBeforeTurn:turns.length>limit?selected[0].turnNo:null});
    }
    if(suffix==='/messages'&&method==='POST'){
      if(typeof body?.requestId!=='string'||typeof body.message!=='string')return response(400,{error:'Invalid message.'});
      const old=c.turns.find(t=>t.requestId===body.requestId);
      if(old){if(JSON.stringify(old.input)!==JSON.stringify(body))return response(409,{error:'Request changed.',code:'IDEMPOTENCY_CONFLICT'});return response(old.status==='pending'?202:200,envelope(c,old));}
      if(c.turns.some(t=>t.status==='pending')||body.expectedLastTurnNo!==c.turns.length)return response(409,{error:'Reload conversation.',code:'STALE_CONVERSATION'});
      const t=reserve(c,body);return response(200,envelope(c,t));
    }
    const request=suffix.match(/^\/requests\/([a-f0-9-]+)(\/retry)?$/),t=request&&c.turns.find(t=>t.requestId===request[1]);
    if(!t)return response(404,{error:'Request not found.'});
    if(request[2]&&method==='POST'){
      if(body&&Object.keys(body).length)return response(400,{error:'Retry must be bodyless.'});
      if(t.status!=='completed')complete(c,t);
    }
    return response(200,envelope(c,t));
  }
  return {handle,accountFor,current(account){return opened.get(account)||null;},failNext(){fail=true;},
    seedPending(account,conversationId,filter){const c=conversations.get(conversationId);if(!c||c.owner!==account)throw new Error('Wrong fixture owner.');return envelope(c,reserve(c,{requestId:id(),expectedLastTurnNo:c.turns.length,message:'Recover filtered fixture',filter},true));},
    rows(account,conversationId){const c=conversations.get(conversationId);return c?.owner===account?c.turns.flatMap(t=>t.messages):[];},
    saved(account){return library.get(account)||[];},
    conversations(account){return [...conversations.values()].filter(c=>c.owner===account).sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt)).map(metadata);}};
}
module.exports={createFixtures};
