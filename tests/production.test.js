const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),http=require('node:http'),crypto=require('node:crypto')
const {createAgentServer}=require('../web/runtime/remote')
const key='a'.repeat(40),admin='b'.repeat(40)

const project=(model='claude:claude-haiku-5-5')=>({name:'Desk',nodes:[{id:'i',type:'input'},{id:'a',type:'agent',name:'Desk',model},{id:'o',type:'output'}],edges:[['i','a'],['a','o']]})
function folder(t,p=project()){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'prod-'))
  fs.mkdirSync(path.join(dir,'data'))
  fs.writeFileSync(path.join(dir,'chat.html'),'<p>chat</p>')
  fs.writeFileSync(path.join(dir,'data','workflow.json'),JSON.stringify(p))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  return path.join(dir,'data')
}
// Fakes the Claude API; other requests (to the test servers) go through.
function fakeClaude(t,reply){
  const real=globalThis.fetch,calls=[]
  t.mock.method(globalThis,'fetch',async(url,options)=>{
    if(!String(url).startsWith('https://api.anthropic.com'))return real(url,options)
    const body=JSON.parse(options.body)
    calls.push(body.model)
    const [status,data]=reply(body.model,calls.length)
    return new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json'}})
  })
  return calls
}
const ok=(text,input=1000000,output=0)=>[200,{content:[{type:'text',text}],usage:{input_tokens:input,output_tokens:output}}]
async function start(t,data,env){
  const server=createAgentServer({AGENT_TOKEN:key,DEPLOY_TOKEN:admin,ANTHROPIC_API_KEY:'k',LOG_REQUESTS:'0',MODEL_PRICES:'Anthropic/claude-haiku-5-5=0.1/0.5',...env},data)
  await new Promise(r=>server.listen(0,'127.0.0.1',r))
  t.after(()=>server.close())
  const url='http://127.0.0.1:'+server.address().port
  const chat=(message,headers={Authorization:'Bearer '+key})=>fetch(url+'/chat',{method:'POST',headers:{'Content-Type':'application/json',...headers},body:JSON.stringify({message})})
  return {url,chat}
}

test('a daily spending cap stops chats and is saved across restarts',async t=>{
  fakeClaude(t,()=>ok('Hello',100,8000))
  const data=folder(t)
  const {chat,url}=await start(t,data,{DAILY_BUDGET_USD:'0.009'})
  assert.equal((await chat('one')).status,200)
  assert.equal((await chat('two')).status,200)
  const capped=await chat('three')
  assert.equal(capped.status,429)
  assert.match((await capped.json()).error,/daily spending limit/)
  const saved=JSON.parse(fs.readFileSync(path.join(data,'spending.json'),'utf8'))
  assert.equal(saved.total.toFixed(5),'0.00802')
  assert.equal(saved.clients.default.toFixed(5),'0.00802')
  const metrics=await (await fetch(url+'/metrics',{headers:{Authorization:'Bearer '+admin}})).text()
  assert.match(metrics,/sentinel_cost_usd_total 0\.008020/)
  assert.match(metrics,/sentinel_tokens_total\{direction="input"\} 200/)
  assert.match(metrics,/sentinel_capped_total 1/)
  const status=await (await fetch(url+'/admin/workflow',{headers:{Authorization:'Bearer '+admin}})).json()
  assert.equal(status.spending.budget,0.009)
  const again=await start(t,data,{DAILY_BUDGET_USD:'0.009'})
  assert.equal((await again.chat('four')).status,429)
})

test('per-app caps apply to each access key separately',async t=>{
  fakeClaude(t,()=>ok('Hello',100,8000))
  const other='c'.repeat(40)
  const {chat}=await start(t,folder(t),{CLIENT_DAILY_BUDGET_USD:'0.006',ACCESS_KEYS:'crm:'+other})
  assert.equal((await chat('one')).status,200)
  assert.equal((await chat('two')).status,429)
  assert.equal((await chat('one',{Authorization:'Bearer '+other})).status,200)
})

test('caps need a price for every cloud model; MODEL_PRICES adds one',t=>{
  const data=folder(t,project('gemini:gemini-3-flash'))
  assert.throws(()=>createAgentServer({AGENT_TOKEN:key,GEMINI_API_KEY:'g',DAILY_BUDGET_USD:'5'},data),/prices for Gemini\/gemini-3-flash.*MODEL_PRICES/)
  assert.throws(()=>createAgentServer({AGENT_TOKEN:key,GEMINI_API_KEY:'g',DAILY_BUDGET_USD:'5',MODEL_PRICES:'gemini-3-flash:0.3'},data),/Write MODEL_PRICES/)
  createAgentServer({AGENT_TOKEN:key,GEMINI_API_KEY:'g',DAILY_BUDGET_USD:'5',MODEL_PRICES:'Gemini/gemini-3-flash=0.3/2.5'},data).close()
  assert.throws(()=>createAgentServer({AGENT_TOKEN:key,GEMINI_API_KEY:'g',DAILY_BUDGET_USD:'lots'},data),/US dollars/)
})

test('an overloaded provider falls back to FALLBACK_MODEL once',async t=>{
  const calls=fakeClaude(t,model=>model==='claude-haiku-5-5'?[529,{error:{type:'overloaded_error'}}]:ok('From the fallback',10,5))
  const {chat,url}=await start(t,folder(t),{FALLBACK_MODEL:'claude:claude-sonnet-5-5'})
  const reply=await (await chat('hello')).json()
  assert.match(reply.answer,/From the fallback/)
  assert.deepEqual(calls,['claude-haiku-5-5','claude-sonnet-5-5'])
  assert.match(await (await fetch(url+'/metrics',{headers:{Authorization:'Bearer '+admin}})).text(),/sentinel_fallbacks_total 1/)
  assert.throws(()=>createAgentServer({AGENT_TOKEN:key,ANTHROPIC_API_KEY:'k',FALLBACK_MODEL:'gemini:gemini-3-flash'},folder(t)),/GEMINI_API_KEY/)
  assert.throws(()=>createAgentServer({AGENT_TOKEN:key,ANTHROPIC_API_KEY:'k',FALLBACK_MODEL:'haiku'},folder(t)),/FALLBACK_MODEL/)
})

test('a rejected request does not fall back',async t=>{
  const calls=fakeClaude(t,()=>[400,{error:{type:'invalid_request_error'}}])
  const {chat}=await start(t,folder(t),{FALLBACK_MODEL:'claude:claude-sonnet-5-5'})
  assert.equal((await chat('hello')).status,502)
  assert.deepEqual(calls,['claude-haiku-5-5'])
})

test('each chat is sent to an OpenTelemetry collector without message text',async t=>{
  fakeClaude(t,()=>ok('The secret answer',1200,300))
  const received=[]
  const collector=http.createServer(async(req,res)=>{let body='';for await(const c of req)body+=c;received.push({url:req.url,auth:req.headers['x-api-key'],body});res.end('{}')})
  await new Promise(r=>collector.listen(0,'127.0.0.1',r))
  t.after(()=>collector.close())
  const {chat}=await start(t,folder(t),{OTEL_EXPORTER_OTLP_ENDPOINT:'http://127.0.0.1:'+collector.address().port,OTEL_EXPORTER_OTLP_HEADERS:'x-api-key=abc%3D',OTEL_SERVICE_NAME:'support-agent'})
  const parent='0af7651916cd43dd8448eb211c80319c',caller='b7ad6b7169203331'
  assert.equal((await chat('my private question',{Authorization:'Bearer '+key,traceparent:'00-'+parent+'-'+caller+'-01'})).status,200)
  for(let i=0;i<50&&!received.length;i++)await new Promise(r=>setTimeout(r,20))
  const [{url,auth,body}]=received
  assert.equal(url,'/v1/traces')
  assert.equal(auth,'abc=')
  assert.doesNotMatch(body,/private question|secret answer/)
  const {resourceSpans:[rs]}=JSON.parse(body)
  assert.deepEqual(rs.resource.attributes,[{key:'service.name',value:{stringValue:'support-agent'}}])
  const [root,call]=rs.scopeSpans[0].spans
  assert.equal(root.traceId,parent);assert.equal(root.parentSpanId,caller);assert.equal(root.name,'chat')
  assert.equal(call.parentSpanId,root.spanId);assert.equal(call.name,'chat claude-haiku-5-5')
  const attr=Object.fromEntries(call.attributes.map(a=>[a.key,Object.values(a.value)[0]]))
  assert.equal(attr['gen_ai.usage.input_tokens'],'1200');assert.equal(attr['gen_ai.system'],'Anthropic')
})

test('people sign in with OpenID Connect and chat with their session',async t=>{
  fakeClaude(t,()=>ok('Hi'))
  const {privateKey,publicKey}=crypto.generateKeyPairSync('rsa',{modulusLength:2048})
  const jwk={...publicKey.export({format:'jwk'}),kid:'k1',alg:'RS256',use:'sig'}
  let issuer,nonce,email='ana@example.com',seenToken
  const b64=v=>Buffer.from(JSON.stringify(v)).toString('base64url')
  const idp=http.createServer(async(req,res)=>{
    res.setHeader('Content-Type','application/json')
    if(req.url==='/.well-known/openid-configuration')return res.end(JSON.stringify({issuer,authorization_endpoint:issuer+'/authorize',token_endpoint:issuer+'/token',jwks_uri:issuer+'/jwks'}))
    if(req.url==='/jwks')return res.end(JSON.stringify({keys:[jwk]}))
    if(req.url==='/token'){
      let body='';for await(const c of req)body+=c
      seenToken={form:new URLSearchParams(body),auth:req.headers.authorization}
      const head=b64({alg:'RS256',kid:'k1'}),claims=b64({iss:issuer,aud:'agent-app',sub:'u1',email,email_verified:true,nonce,iat:Math.floor(Date.now()/1000),exp:Math.floor(Date.now()/1000)+300})
      const sig=crypto.sign('sha256',Buffer.from(head+'.'+claims),privateKey).toString('base64url')
      return res.end(JSON.stringify({id_token:head+'.'+claims+'.'+sig,access_token:'x'}))
    }
    res.writeHead(404);res.end('{}')
  })
  await new Promise(r=>idp.listen(0,'127.0.0.1',r))
  t.after(()=>idp.close())
  issuer='http://127.0.0.1:'+idp.address().port
  const port=await new Promise(r=>{const s=http.createServer().listen(0,'127.0.0.1',()=>{const p=s.address().port;s.close(()=>r(p))})})
  const site='http://127.0.0.1:'+port
  const env={OIDC_ISSUER:issuer,OIDC_CLIENT_ID:'agent-app',OIDC_CLIENT_SECRET:'s3cret',PUBLIC_URL:site,OIDC_ALLOWED_DOMAINS:'example.com',AGENT_TOKEN:key,ANTHROPIC_API_KEY:'k',LOG_REQUESTS:'0'}
  assert.throws(()=>createAgentServer({...env,OIDC_ALLOWED_DOMAINS:''},folder(t)),/OIDC_ALLOWED_DOMAINS/)
  assert.throws(()=>createAgentServer({...env,PUBLIC_URL:'http://agent.example.com'},folder(t)),/PUBLIC_URL/)
  const server=createAgentServer(env,folder(t))
  await new Promise(r=>server.listen(port,'127.0.0.1',r))
  t.after(()=>server.close())
  assert.deepEqual(await (await fetch(site+'/auth/me')).json(),{sso:true})
  async function signIn(){
    const login=await fetch(site+'/login',{redirect:'manual'})
    assert.equal(login.status,302)
    const to=new URL(login.headers.get('location'))
    assert.equal(to.origin+to.pathname,issuer+'/authorize')
    assert.equal(to.searchParams.get('redirect_uri'),site+'/auth/callback')
    assert.equal(to.searchParams.get('code_challenge_method'),'S256')
    nonce=to.searchParams.get('nonce')
    const flow=login.headers.get('set-cookie').split(';')[0]
    const back=await fetch(site+'/auth/callback?code=abc&state='+to.searchParams.get('state'),{redirect:'manual',headers:{Cookie:flow}})
    return {back,flow,state:to.searchParams.get('state')}
  }
  const {back,flow,state}=await signIn()
  assert.equal(back.status,302)
  assert.equal(seenToken.form.get('code_verifier').length,43)
  assert.equal(seenToken.auth,'Basic '+Buffer.from('agent-app:s3cret').toString('base64'))
  const session=back.headers.getSetCookie().find(c=>c.startsWith('sentinel_session=')).split(';')[0]
  assert.deepEqual(await (await fetch(site+'/auth/me',{headers:{Cookie:session}})).json(),{sso:true,user:'ana@example.com'})
  const post=(headers)=>fetch(site+'/chat',{method:'POST',headers:{'Content-Type':'application/json',...headers},body:JSON.stringify({message:'hi'})})
  assert.equal((await post({Cookie:session,Origin:site})).status,200)
  assert.equal((await post({Cookie:session})).status,403)
  assert.equal((await post({Cookie:session,Origin:'https://evil.example'})).status,403)
  assert.equal((await post({Cookie:session.slice(0,-3)+'xyz',Origin:site})).status,401)
  assert.equal((await post({Authorization:'Bearer '+key})).status,200)
  // A replayed state is refused, and accounts outside the allowed domains cannot sign in.
  assert.equal((await fetch(site+'/auth/callback?code=abc&state='+state,{redirect:'manual'})).status,403)
  email='eve@other.example'
  assert.equal((await signIn()).back.status,403)
  assert.equal((await fetch(site+'/auth/callback?code=abc&state=wrong',{redirect:'manual',headers:{Cookie:flow}})).status,403)
})

test('parallel chats cannot spend the same daily allowance',{timeout:5000},async t=>{
  const original=global.fetch
  let release,entered
  const wait=new Promise(resolve=>release=resolve)
  const started=new Promise(resolve=>entered=resolve)
  t.mock.method(global,'fetch',async(url,options)=>{
    if(!String(url).startsWith('https://api.anthropic.com'))return original(url,options)
    entered()
    await wait
    return Response.json(ok('Done',100,100)[1])
  })
  const {chat}=await start(t,folder(t),{DAILY_BUDGET_USD:'0.006'})
  const first=chat('first')
  await started
  try{
    assert.equal((await chat('second')).status,429)
  }finally{release()}
  assert.equal((await first).status,200)
  assert.equal((await chat('third')).status,200)
})

test('oversized calls stop before dispatch and missing usage counts against the client limit',async t=>{
  const calls=fakeClaude(t,()=>[200,{content:[{type:'text',text:'Hello'}]}])
  const {chat}=await start(t,folder(t),{CLIENT_DAILY_BUDGET_USD:'0.005'})
  assert.equal((await chat('x'.repeat(18000))).status,429)
  assert.equal(calls.length,0)
  assert.equal((await chat('first')).status,200)
  assert.equal((await chat('second')).status,429)
  assert.equal(calls.length,1)
})
