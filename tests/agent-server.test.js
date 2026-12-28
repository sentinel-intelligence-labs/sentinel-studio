const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs'),os=require('node:os'),path=require('node:path')
const {createAgentServer,conversationLog}=require('../web/runtime/remote')
const key='a'.repeat(40),admin='b'.repeat(40)

function memoryProject(){
  const nodes=[{id:'i',type:'input',name:'In'},{id:'a',type:'agent',name:'Guide'},{id:'k',type:'knowledge',name:'Notes',value:'The museum opens at 9.'},{id:'m',type:'memory',name:'Memory',value:'4'},{id:'o',type:'output',name:'Out'}]
  return {name:'Guide',nodes,edges:[['i','a'],['k','a'],['m','a'],['a','o']]}
}
function folder(project=memoryProject()){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'agent-'))
  fs.mkdirSync(path.join(dir,'data'))
  fs.writeFileSync(path.join(dir,'chat.html'),'<p>chat</p>')
  fs.writeFileSync(path.join(dir,'data','workflow.json'),JSON.stringify(project))
  return dir
}
async function start(t,dir,env={}){
  const server=createAgentServer({AGENT_TOKEN:key,DEPLOY_TOKEN:admin,...env},path.join(dir,'data'))
  await new Promise(r=>server.listen(0,'127.0.0.1',r))
  t.after(()=>server.close())
  const url='http://127.0.0.1:'+server.address().port
  const call=(route,body,headers={Authorization:'Bearer '+key})=>fetch(url+route,{method:'POST',headers:{'Content-Type':'application/json',...headers},body:JSON.stringify(body)})
  return {server,url,call}
}

test('chat memory survives a restart and transcripts record answers and ratings',async t=>{
  const dir=folder()
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  const first=await start(t,dir)
  const reply=await (await first.call('/chat',{message:'When does the museum open?'})).json()
  assert.match(reply.answer,/opens at 9/)
  assert.match(reply.turn,/^[0-9a-f-]{36}$/)
  first.server.close()
  const second=await start(t,dir)
  const next=await (await second.call('/chat',{message:'And the museum?',session:reply.session})).json()
  assert.equal(next.session,reply.session)
  assert.equal((await second.call('/feedback',{turn:reply.turn,rating:'down',note:'Too short'})).status,200)
  assert.equal((await second.call('/feedback',{turn:reply.turn,rating:'meh'})).status,400)
  assert.equal((await fetch(second.url+'/admin/transcripts',{headers:{Authorization:'Bearer '+key}})).status,401)
  const lines=(await (await fetch(second.url+'/admin/transcripts',{headers:{Authorization:'Bearer '+admin}})).text()).trim().split('\n').map(JSON.parse)
  assert.deepEqual(lines.map(l=>l.type),['turn','turn','feedback'])
  assert.equal(lines[0].message,'When does the museum open?')
  assert.deepEqual([lines[2].turn,lines[2].rating,lines[2].note],[reply.turn,'down','Too short'])
})

test('a published Table tool keeps its table',async t=>{
  const project={name:'Sales',nodes:[{id:'i',type:'input',name:'In'},{id:'a',type:'agent',name:'Agent',model:'Local search'},{id:'t',type:'tool',name:'Table',value:'Table',table:'Product,Units\nWidget,5\nWidget,7\nGadget,9'},{id:'o',type:'output',name:'Out'}],edges:[['i','a'],['t','a'],['a','o']]}
  const dir=folder(require('../web/runtime/remote').deploymentSpec(project).project)
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  const {call}=await start(t,dir)
  assert.match((await (await call('/chat',{message:'total Units by Product'})).json()).answer,/Widget: 12/)
})

test('TRANSCRIPT_DAYS=0 records nothing and refuses feedback',async t=>{
  const dir=folder()
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  const {call}=await start(t,dir,{TRANSCRIPT_DAYS:'0'})
  const reply=await (await call('/chat',{message:'museum hours'})).json()
  assert.equal(reply.turn,undefined)
  assert.equal((await call('/feedback',{turn:'0'.repeat(36),rating:'up'})).status,400)
  assert.ok(!fs.existsSync(path.join(dir,'data','transcripts.jsonl')))
  assert.throws(()=>createAgentServer({AGENT_TOKEN:key,TRANSCRIPT_DAYS:'soon'},path.join(dir,'data')),/TRANSCRIPT_DAYS/)
})

test('old transcript records are removed after the retention period',()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'log-'))
  const old=new Date(Date.now()-40*86400000).toISOString()
  fs.writeFileSync(path.join(dir,'transcripts.jsonl'),JSON.stringify({type:'turn',at:old})+'\n'+JSON.stringify({type:'turn',at:new Date().toISOString()})+'\nnot json\n')
  const log=conversationLog(dir,'30')
  log.prune()
  assert.equal(log.read().trim().split('\n').length,1)
  fs.rmSync(dir,{recursive:true,force:true})
})

test('public mode serves listed websites without a token, with limits and a widget',async t=>{
  const dir=folder()
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  const site='https://www.example.com'
  const {url,call}=await start(t,dir,{PUBLIC_ORIGINS:site,PUBLIC_RATE:'2'})
  const preflight=await fetch(url+'/chat',{method:'OPTIONS',headers:{Origin:site}})
  assert.equal(preflight.status,204)
  assert.equal(preflight.headers.get('access-control-allow-origin'),site)
  const ok=await call('/chat',{message:'museum'},{Origin:site})
  assert.equal(ok.status,200)
  assert.equal(ok.headers.get('access-control-allow-origin'),site)
  assert.equal((await call('/chat',{message:'museum'},{Origin:'https://evil.example'})).status,401)
  await call('/chat',{message:'museum'},{Origin:site})
  assert.equal((await call('/chat',{message:'museum'},{Origin:site})).status,429)
  // Token users are not affected by visitor limits.
  assert.equal((await call('/chat',{message:'museum'})).status,200)
  const widget=await fetch(url+'/widget.js')
  assert.match(widget.headers.get('content-type'),/javascript/)
  const code=await widget.text()
  assert.doesNotThrow(()=>new Function(code))
})

test('behind a proxy, a visitor cannot get around the limit with a made-up address',async t=>{
  const dir=folder()
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  const site='https://www.example.com'
  const {call}=await start(t,dir,{PUBLIC_ORIGINS:site,PUBLIC_RATE:'2',TRUST_PROXY:'1'})
  const visit=forwarded=>call('/chat',{message:'museum'},{Origin:site,'X-Forwarded-For':forwarded}).then(r=>r.status)
  assert.deepEqual([await visit('1.1.1.1, 203.0.113.9'),await visit('2.2.2.2, 203.0.113.9'),await visit('3.3.3.3, 203.0.113.9')],[200,200,429])
  assert.equal(await visit('203.0.113.10'),200)
})

test('public mode refuses approval steps and malformed origins',t=>{
  const project=memoryProject()
  project.nodes.push({id:'r',type:'approval',name:'Review'})
  project.edges=[['i','r'],['r','a'],['k','a'],['m','a'],['a','o']]
  const dir=folder(project)
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  assert.throws(()=>createAgentServer({AGENT_TOKEN:key,PUBLIC_ORIGINS:'https://www.example.com'},path.join(dir,'data')),/Human approval/)
  assert.throws(()=>createAgentServer({AGENT_TOKEN:key,PUBLIC_ORIGINS:'https://www.example.com/path'},path.join(dir,'data')),/exact HTTPS origins/)
  assert.doesNotThrow(()=>createAgentServer({AGENT_TOKEN:key},path.join(dir,'data')).close())
})
test('chat transcripts become test inputs with poorly rated answers first',()=>{
 const createWorkflow=require('../web/runtime/engine')
 const lines=[
   {type:'turn',id:'a',message:'Opening hours?',answer:'9-5'},
   {type:'turn',id:'b',message:'Refund policy?',answer:'No idea'},
   {type:'turn',id:'c',message:'  opening   HOURS? ',answer:'9-5'},
   {type:'turn',id:'d',message:'(review approved)',answer:'Sent'},
   {type:'turn',id:'e',message:'Thanks',answer:'Welcome'},
   {type:'feedback',turn:'b',rating:'down',note:'wrong'},
   {type:'feedback',turn:'e',rating:'up'},
   {type:'feedback',turn:'zzz',rating:'down'}
 ].map(e=>JSON.stringify(e)).join('\n')+'\nnot json\n'
 const {cases,turns,rated}=createWorkflow.chatCases(lines)
 assert.deepEqual(cases.map(c=>c.input),['Refund policy?','opening   HOURS?','Thanks'])
 assert.equal(cases[0].note,'wrong')
 assert.equal(turns,4)
 assert.equal(rated,2)
 assert.equal(createWorkflow.chatCases(lines,1).cases.length,1)
 assert.equal(createWorkflow.chatCases('').cases.length,0)
})
test('named access keys, streamed progress, readiness, metrics and draining',async t=>{
  const dir=folder()
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  const crm='c'.repeat(40)
  const logs=[],original=console.log
  console.log=line=>logs.push(String(line))
  t.after(()=>{console.log=original})
  const {server,url,call}=await start(t,dir,{ACCESS_KEYS:'crm:'+crm,CHAT_TIMEOUT:'300',MAX_CONCURRENT:'2'})
  assert.equal((await call('/chat',{message:'When does the museum open?'},{Authorization:'Bearer '+'z'.repeat(40)})).status,401)
  const streamed=await call('/chat',{message:'When does the museum open?',stream:true},{Authorization:'Bearer '+crm})
  assert.match(streamed.headers.get('content-type'),/ndjson/)
  const lines=(await streamed.text()).trim().split('\n').map(l=>JSON.parse(l))
  const result=lines.at(-1)
  assert.match(result.answer,/opens at 9/)
  const record=fs.readFileSync(path.join(dir,'data','transcripts.jsonl'),'utf8').trim().split('\n').map(l=>JSON.parse(l)).find(r=>r.id===result.turn)
  assert.equal(record.client,'crm')
  assert.ok(logs.some(l=>{const e=JSON.parse(l);return e.type==='request'&&e.route==='/chat'&&e.client==='crm'&&e.status===200&&!l.includes('museum')}))
  assert.deepEqual(await (await fetch(url+'/ready')).json(),{ready:true,inFlight:0})
  assert.equal((await fetch(url+'/metrics',{headers:{Authorization:'Bearer '+key}})).status,401)
  const metrics=await (await fetch(url+'/metrics',{headers:{Authorization:'Bearer '+admin}})).text()
  assert.match(metrics,/sentinel_chats_total 1/)
  assert.match(metrics,/sentinel_requests_total\{route="\/chat",status="401"\} 1/)
  assert.equal(await server.drain(1000),0)
  assert.equal((await fetch(url+'/ready')).status,503)
  assert.equal((await call('/chat',{message:'hi'})).status,503)
  for(const [env,msg] of [[{ACCESS_KEYS:'bad name:'+crm},/ACCESS_KEYS/],[{ACCESS_KEYS:'crm:short'},/ACCESS_KEYS/],[{ACCESS_KEYS:'crm:'+admin},/ACCESS_KEYS/],[{CHAT_TIMEOUT:'5'},/CHAT_TIMEOUT/],[{MAX_CONCURRENT:'0'},/MAX_CONCURRENT/]])
    assert.throws(()=>createAgentServer({AGENT_TOKEN:key,DEPLOY_TOKEN:admin,...env},path.join(dir,'data')),msg)
})

test('a temporary lock during chat save preserves the latest history after restart',t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'memory-'))
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
 const log=conversationLog(dir,0)
 log.saveThreads('v1',new Map())
 const rename=fs.renameSync
 let calls=0
 t.mock.method(fs,'renameSync',(source,target)=>{
   if(++calls<=2)throw Object.assign(Error('locked'),{code:'EPERM'})
   return rename(source,target)
 })
 const threads=new Map([['one',{until:Date.now()+60000,history:new Map([['agent',[['hello','welcome']]]])}]])
 log.saveThreads('v1',threads)
 assert.equal(calls,3)
 assert.deepEqual(conversationLog(dir,0).loadThreads('v1'),threads)
})

test('a deployed agent is an MCP server: initialize, list its one tool, call it and continue the session',async t=>{
  const dir=folder()
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  const {url,call}=await start(t,dir)
  const rpc=async(method,params,id=1,headers)=>(await call('/mcp',{jsonrpc:'2.0',id,method,...(params?{params}:{})},headers)).json()
  assert.equal((await call('/mcp',{jsonrpc:'2.0',method:'initialize'},{})).status,401)
  assert.equal((await fetch(url+'/mcp',{headers:{Authorization:'Bearer '+key}})).status,405)
  const init=await rpc('initialize',{protocolVersion:'2025-03-26',capabilities:{},clientInfo:{name:'test',version:'1'}})
  assert.equal(init.result.protocolVersion,'2025-03-26')
  assert.equal(init.result.serverInfo.title,'Guide')
  assert.equal((await call('/mcp',{jsonrpc:'2.0',method:'notifications/initialized'})).status,202)
  const {tools}=(await rpc('tools/list')).result
  assert.deepEqual(tools.map(x=>x.name),['ask_guide'])
  assert.deepEqual(tools[0].inputSchema.required,['message'])
  const first=(await rpc('tools/call',{name:'ask_guide',arguments:{message:'When does the museum open?'}})).result
  assert.equal(first.isError,undefined)
  assert.match(first.structuredContent.answer,/opens at 9/)
  assert.match(first.content[0].text,/session/)
  const next=(await rpc('tools/call',{name:'ask_guide',arguments:{message:'And then?',session:first.structuredContent.session}},2)).result
  assert.equal(next.structuredContent.session,first.structuredContent.session)
  assert.equal((await rpc('tools/call',{name:'other',arguments:{message:'x'}})).error.code,-32602)
  assert.equal((await rpc('tools/call',{name:'ask_guide',arguments:{}})).error.code,-32602)
  assert.equal((await rpc('resources/list')).error.code,-32601)
  assert.equal((await rpc('ping')).result && 'ok','ok')
})

test('the chat widget takes the title of the chat page design',()=>{
  const {chatWidget}=require('../web/runtime/remote')
  const plain=chatWidget()
  assert.match(plain,/background:#3267ef;color:#fff/)
  assert.match(plain,/script\.dataset\.title\|\|say\('Chat with us'\)/)
  const designed=chatWidget({title:'Acme "help"'})
  assert.match(designed,/script\.dataset\.title\|\|"Acme \\"help\\""/)
  assert.doesNotThrow(()=>new Function(designed))
})
