const fs=require('node:fs'),fsp=require('node:fs/promises'),path=require('node:path'),http=require('node:http'),{spawn}=require('node:child_process');
const {browserConfig,allowedRequest,buildEnvironment}=require('./policy.cjs');
const {createFixtures}=require('./fixtures.cjs'),{Cdp}=require('./cdp.cjs'),{BrowserDriver}=require('./driver.cjs');
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function listen(server,port){await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(port,'127.0.0.1',resolve);});}
async function close(server){if(server?.listening){server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}}
async function run(env){
  const config=browserConfig(env);if(Number(process.versions.node.split('.')[0])<22||typeof WebSocket!=='function')throw new Error('Existing Node 22+ required.');
  if(!fs.existsSync(config.chrome))throw new Error('Approved installed browser is unavailable; no automatic download.');
  await fsp.mkdir(path.dirname(config.directory),{recursive:true});await fsp.mkdir(config.directory); // Exclusive fresh run: no profile/artifact reuse.
  await fsp.mkdir(path.join(config.directory,'tmp'));await fsp.mkdir(path.join(config.directory,'chrome'));
  const fixture=createFixtures(config.runId),servers=[],violations=[],trace=[],steps=[],assertions=[];let chrome,cdp,session,instance;
  try{
    const proxy=http.createServer((_req,res)=>{res.writeHead(403);res.end();});proxy.on('connect',(_req,socket)=>{socket.on('error',()=>{});socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');});proxy.on('clientError',(_error,socket)=>socket.destroy());
    servers.push(proxy);await listen(proxy,0);const proxyPort=proxy.address().port;
    const api=http.createServer(async(req,res)=>{
      if(req.headers.host!=='127.0.0.1:5100'){res.writeHead(403);res.end();return;}
      const headers={'Access-Control-Allow-Origin':'http://127.0.0.1:8082','Access-Control-Allow-Headers':'Authorization,Content-Type','Access-Control-Allow-Methods':'GET,POST,DELETE,OPTIONS','Content-Type':'application/json'};
      if(req.method==='OPTIONS'){res.writeHead(204,headers);res.end();return;}
      try{let raw='';for await(const chunk of req){raw+=chunk;if(raw.length>65536)throw new Error('Fixture body too large.');}
        const reply=fixture.handle(req.method,req.url,req.headers.authorization,raw?JSON.parse(raw):undefined);trace.push({method:req.method,path:req.url,status:reply.status});res.writeHead(reply.status,headers);res.end(reply.data===null?'':JSON.stringify(reply.data));}
      catch{res.writeHead(400,headers);res.end(JSON.stringify({error:'Invalid fixture request.'}));}
    });servers.push(api);await listen(api,5100); // Fails on occupied port; never attaches to an existing backend.
    const child=spawn(process.execPath,[path.join(__dirname,'build.cjs')],{cwd:config.root,env:buildEnvironment(config,env),stdio:['ignore','pipe','pipe']});
    const log=fs.createWriteStream(path.join(config.directory,'build.log'));child.stdout.pipe(log,{end:false});child.stderr.pipe(log,{end:false});
    await new Promise((resolve,reject)=>{const timer=setTimeout(()=>{child.kill('SIGTERM');reject(new Error('Offline bundle deadline exceeded.'));},90000);child.once('error',error=>{clearTimeout(timer);reject(error);});child.once('exit',code=>{clearTimeout(timer);code===0?resolve():reject(new Error('Offline fixture bundle failed; see local build.log.'));});});
    log.end();
    const bundle=await fsp.readFile(path.join(config.directory,'bundle.js'));
    const web=http.createServer((req,res)=>{
      if(req.headers.host!=='127.0.0.1:8082'){res.writeHead(403);res.end();return;}
      if(req.url==='/bundle.js'){res.writeHead(200,{'Content-Type':'application/javascript'});res.end(bundle);return;}
      if(req.url!=='/'){res.writeHead(404);res.end();return;}
      res.writeHead(200,{'Content-Type':'text/html','Content-Security-Policy':"default-src 'none'; script-src 'self' 'unsafe-eval'; style-src 'self' 'unsafe-inline'; connect-src http://127.0.0.1:5100; img-src 'self' data:; font-src 'self'; frame-src 'none'; worker-src 'none'; object-src 'none'"});
      res.end('<!doctype html><html><head><meta charset="utf-8"><style>html,body,#root{height:100%;margin:0}</style></head><body><div id="root"></div><script src="/bundle.js"></script></body></html>');
    });servers.push(web);await listen(web,8082);
    const profile=path.join(config.directory,'chrome');
    chrome=spawn(config.chrome,['--headless=new',`--user-data-dir=${profile}`,`--disk-cache-dir=${path.join(config.directory,'disk-cache')}`,`--crash-dumps-dir=${path.join(config.directory,'crashes')}`,
      '--remote-debugging-address=127.0.0.1','--remote-debugging-port=0','--no-first-run','--no-default-browser-check','--disable-background-networking','--disable-component-update','--disable-sync','--disable-breakpad','--disable-crash-reporter','--password-store=basic','--use-mock-keychain',
      '--disable-features=MediaRouter,OptimizationHints,AutofillServerCommunication',`--proxy-server=http://127.0.0.1:${proxyPort}`,'--proxy-bypass-list=127.0.0.1','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1','about:blank'],
      {cwd:config.directory,env:{PATH:env.PATH||'',TMPDIR:path.join(config.directory,'tmp'),LANG:'en_US.UTF-8'},stdio:['ignore','ignore','pipe']});
    let chromeFailure=false;chrome.once('error',()=>{chromeFailure=true;});
    chrome.stderr.pipe(fs.createWriteStream(path.join(config.directory,'chrome.log')));
    let endpoint;const deadline=Date.now()+15000;
    while(Date.now()<deadline){if(chromeFailure||chrome.exitCode!==null)throw new Error('Fresh browser exited before debugger startup.');try{const lines=(await fsp.readFile(path.join(profile,'DevToolsActivePort'),'utf8')).trim().split('\n');endpoint=`ws://127.0.0.1:${Number(lines[0])}${lines[1]}`;break;}catch{await delay(60);}}
    if(!endpoint)throw new Error('Browser debugger did not start.');cdp=await Cdp.connect(endpoint);
    const {targetId}=await cdp.send('Target.createTarget',{url:'about:blank'});session=(await cdp.send('Target.attachToTarget',{targetId,flatten:true})).sessionId;
    cdp.on('Fetch.requestPaused',event=>{if(event.sessionId!==session)return;const ok=allowedRequest(event.params.request.url);
      if(!ok)violations.push('Blocked non-fixture request');void cdp.send(ok?'Fetch.continueRequest':'Fetch.failRequest',ok?{requestId:event.params.requestId}:{requestId:event.params.requestId,errorReason:'BlockedByClient'},session).catch(()=>{});});
    await cdp.send('Page.enable',{},session);await cdp.send('Runtime.enable',{},session);await cdp.send('Network.enable',{},session);
    await cdp.send('Network.setBypassServiceWorker',{bypass:true},session);await cdp.send('Fetch.enable',{patterns:[{urlPattern:'*',requestStage:'Request'}]},session);
    await cdp.send('Emulation.setDeviceMetricsOverride',{width:1280,height:1000,deviceScaleFactor:1,mobile:false},session);
    await cdp.send('Page.navigate',{url:'http://127.0.0.1:8082/'},session);
    instance=new BrowserDriver(cdp,session,fixture);
    const driver=new Proxy(instance,{get(target,key){const value=target[key];if(typeof value!=='function')return value;return async(...args)=>{
      const step={name:String(key),status:'running'};steps.push(step);try{const result=await value.apply(target,args);step.status='passed';return result;}
      catch(error){step.status='failed';if(String(key).startsWith('expect')||key==='verifyDesign'){assertions.push(String(key));return;}
        throw new Error(`Browser scenario ${String(key)} failed: ${error instanceof Error?error.message:'unknown error'}`);}
    };}});await driver.openVector();
    const ts=require('typescript'),source=fs.readFileSync(path.join(config.root,'integration/browserScenarios.ts'),'utf8'),module={exports:{}};
    new Function('exports','module',ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(module.exports,module);
    await module.exports.runBrowserScenarios(driver);if(assertions.length)throw new Error(`Offline browser assertions failed: ${assertions.join(', ')}`);if(violations.length)throw new Error('Application attempted a non-fixture request.');
    const image=await cdp.send('Page.captureScreenshot',{format:'png'},session);await fsp.writeFile(path.join(config.directory,'vector.png'),Buffer.from(image.data,'base64'));
    await fsp.writeFile(path.join(config.directory,'result.json'),JSON.stringify({mode:'offline-memory-fixtures',runId:config.runId,status:'passed',externalRequests:violations.length},null,2));
    console.log('Offline mounted browser scenarios passed. Database/provider/Firebase execution: none.');
  }finally{
    await fsp.writeFile(path.join(config.directory,'scroll-geometry.json'),JSON.stringify(instance?.geometry??[],null,2));
    await fsp.writeFile(path.join(config.directory,'scenario-steps.json'),JSON.stringify(steps,null,2));
    await fsp.writeFile(path.join(config.directory,'fixture-trace.json'),JSON.stringify(trace,null,2));
    if(cdp&&session){try{const shot=await cdp.send('Page.captureScreenshot',{format:'png'},session);await fsp.writeFile(path.join(config.directory,'last-frame.png'),Buffer.from(shot.data,'base64'));}catch{}}
    if(cdp){try{await Promise.race([cdp.send('Browser.close'),delay(1500)]);}catch{}cdp.close();}
    if(chrome&&chrome.exitCode===null){chrome.kill('SIGTERM');await delay(300);if(chrome.exitCode===null)chrome.kill('SIGKILL');}
    for(const server of servers.reverse())await close(server);
  }
}
if(require.main===module)void run(process.env).catch(error=>{console.error(error instanceof Error?error.message:'Offline browser runner failed.');process.exitCode=1;});
module.exports={run};
