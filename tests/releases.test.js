const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),http=require('node:http')
const releases=require('../backend/releases')
const flow=op=>({name:'Demo',nodes:[{type:'input',id:'i'},{type:'function',id:'f',steps:[{op}]},{type:'output',id:'o'}],edges:[['i','f'],['f','o']]})
async function setup(t,device={status:()=>({models:[]})}){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'studio-releases-'))
 let handler=releases(device,root)
 const server=http.createServer((req,res)=>handler(req,res))
 await new Promise(r=>server.listen(0,'127.0.0.1',r))
 t.after(()=>{server.close();fs.rmSync(root,{recursive:true,force:true})})
 const origin='http://127.0.0.1:'+server.address().port
 return {origin,restart(){handler=releases(device,root)},async post(body,route='/releases',from=origin){
   const response=await fetch(origin+route,{method:'POST',headers:{Origin:from,'Content-Type':'application/json'},body:JSON.stringify(body)})
   return {code:response.status,...await response.json()}
 }}
}
test('release survives restart, supports restore, enforces revision checks and only deletes after pause',async t=>{
 const {post,restart}=await setup(t)
 const create=await post({action:'publish',project:flow('Uppercase')})
 assert.equal(create.code,200)
 const {id,revision}=create,route='/apps/'+id
 assert.equal((await post({message:'Hi',revision},route)).answer,'HI')
 restart()
 assert.equal((await post({message:'Hi',revision},route)).answer,'HI')
 const next=await post({action:'publish',project:flow('Lowercase'),id,revision})
 assert.equal(next.live,2)
 assert.equal((await post({message:'Hi',revision},route)).code,409)
 assert.equal((await post({message:'Hi',revision:next.revision},route)).answer,'hi')
 assert.equal((await post({action:'pause',id,revision})).code,422)
 const restored=await post({action:'restore',id,revision:next.revision,number:1})
 assert.equal((await post({message:'Hi',revision:restored.revision},route)).answer,'HI')
 const paused=await post({action:'pause',id,revision:restored.revision})
 assert.equal((await post({message:'Hi',revision:paused.revision},route)).code,409)
 assert.equal((await post({action:'delete',id,revision:paused.revision})).deleted,true)
 assert.equal((await post({action:'info'},route)).code,404)
 // A live agent is deleted in one step, without pausing it first.
 const other=await post({action:'publish',project:flow('Uppercase')})
 assert.equal((await post({action:'delete',id:other.id,revision:other.revision})).deleted,true)
 assert.equal((await post({action:'list'})).items.length,0)
})
test('desktop publication refuses external origins, hosted models, uninstalled models and local-only projects',async t=>{
 const {post}=await setup(t)
 assert.equal((await post({action:'list'},'/releases','https://example.com')).code,403)
 for(const model of ['gpt-test','device:missing']){
   const g=flow('Trim')
   g.nodes[1]={id:'f',type:'agent',model}
   assert.equal((await post({action:'publish',project:g})).code,422)
 }
 assert.equal((await post({action:'publish',project:{...flow('Trim'),offline:true}})).code,422)
})
test('published drafts stop for a human and only continue once',async t=>{
 const {post}=await setup(t)
 const g=flow('Uppercase')
 g.nodes.push({type:'approval',name:'Review',id:'a'})
 g.edges=[['i','f'],['f','a'],['a','o']]
 const {id,revision}=await post({action:'publish',project:g})
 const url='/apps/'+id
 const {draft,review}=await post({message:'check',revision},url)
 assert.equal(draft,'CHECK')
 const decision={review,approved:true,text:'edited',revision}
 assert.equal((await post(decision,url)).answer,'edited')
 assert.equal((await post(decision,url)).code,409)
})

test('local chat runs a published Python and JavaScript pipeline',{skip:!require('../backend/functions.cjs').ready()},async t=>{
 const {post}=await setup(t)
 const project=flow('Python')
 project.nodes[1].steps=[{op:'Python',a:'print(text.upper())'},{op:'JavaScript',a:'print(text+"!")'}]
 const {id,revision,code}=await post({action:'publish',project})
 assert.equal(code,200)
 const result=await post({message:'hello',revision},'/apps/'+id)
 assert.equal(result.answer,'HELLO!',result.error)
})

test('desktop paper desk runs after restart and distinguishes unsupported external services',async t=>{
 const vm=require('node:vm')
 const studio=vm.createContext({make(type,x,y,n){return {id:crypto.randomUUID(),type,x,y,name:type,...n}}})
 vm.runInContext(fs.readFileSync(require.resolve('../web/enterprise'),'utf8'),studio)
 const g=JSON.parse(JSON.stringify(studio.paperDesk()))
 const {post,restart}=await setup(t)
 const release=await post({action:'publish',project:g})
 assert.equal(release.code,200,release.error)
 restart()
 const url='/apps/'+release.id
 assert.equal((await post({action:'info'},url)).papers,true)
 const normal=global.fetch
 t.mock.method(global,'fetch',(url,opts)=>{
   if(String(url).startsWith('http://127.0.0.1:'))return normal(url,opts)
   assert.equal(new URL(url).hostname,'api.openalex.org')
   return Response.json({results:[{title:'Sample paper',publication_date:'2025-01-01',id:'https://openalex.org/W123'}]})
 })
 const result=await post({message:g.sample,revision:release.revision},url)
 assert.match(result.answer,/https:\/\/openalex.org\/W123/)
 g.nodes.find(n=>n.type==='tool').value='Weather'
 assert.equal((await post({action:'publish',project:g})).code,422)
})

test('with this computer\'s keys, local agents use cloud models and can be shared on the network with a code',async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'studio-releases-'))
 let env={},shares=0
 const handler=releases({status:()=>({models:[]})},root,async()=>env,()=>shares++)
 const local=http.createServer((req,res)=>handler(req,res)),lan=http.createServer((req,res)=>handler.network(req,res))
 await Promise.all([local,lan].map(s=>new Promise(r=>s.listen(0,'127.0.0.1',r))))
 t.after(()=>{local.close();lan.close();fs.rmSync(root,{recursive:true,force:true})})
 const at=s=>'http://127.0.0.1:'+s.address().port
 const post=async(server,body,route='/releases',headers={})=>{
   const response=await fetch(at(server)+route,{method:'POST',headers:{Origin:at(server),'Content-Type':'application/json',...headers},body:JSON.stringify(body)})
   return {code:response.status,...await response.json()}
 }
 const project={name:'Helper',nodes:[{type:'input',id:'i'},{type:'agent',id:'a',name:'Helper',model:'claude:claude-haiku-5-5',instructions:'Help.'},{type:'output',id:'o'}],edges:[['i','a'],['a','o']]}
 const refused=await post(local,{action:'publish',project})
 assert.equal(refused.code,422)
 assert.match(refused.error,/Claude key in Models/)
 env={ANTHROPIC_API_KEY:'k'}
 const realFetch=globalThis.fetch
 globalThis.fetch=async(url,options)=>String(url).startsWith('https://api.anthropic.com')?Response.json({content:[{type:'text',text:'Cloud reply'}],usage:{input_tokens:3,output_tokens:2}}):realFetch(url,options)
 t.after(()=>{globalThis.fetch=realFetch})
 const live=await post(local,{action:'publish',project})
 assert.equal(live.code,200)
 const route='/apps/'+live.id
 assert.equal((await post(local,{message:'Hi',revision:live.revision},route)).answer,'Cloud reply')
 assert.equal((await post(lan,{action:'info'},route)).code,404)
 const shared=await post(local,{action:'share',id:live.id,revision:live.revision})
 assert.equal(shares,1)
 assert.ok(shared.share.length>=32)
 assert.equal((await post(lan,{action:'info'},route)).code,403)
 assert.equal((await post(lan,{action:'info'},route,{'X-Share-Code':shared.share.slice(1)+'x'})).code,403)
 assert.equal((await post(lan,{message:'Hi',revision:shared.revision},route,{'X-Share-Code':shared.share})).answer,'Cloud reply')
 assert.equal((await post(lan,{action:'list'},'/releases',{'X-Share-Code':shared.share})).code,404)
 assert.equal(handler.shared(),true)
 const stopped=await post(local,{action:'unshare',id:live.id,revision:shared.revision})
 assert.equal(stopped.share,undefined)
 assert.equal((await post(lan,{action:'info'},route,{'X-Share-Code':shared.share})).code,404)
})

test('desktop team findings survive restart only with explicit opt-in, and can be forgotten',async t=>{
 // Like the real local engine, status answers asynchronously.
 const device={status:async()=>({models:[{id:'demo',installed:true}]}),generate:async(_,messages)=>{
   const prior=messages.filter(m=>m.role==='assistant').map(m=>m.content)
   return {answer:prior.length?'Recovered '+prior.join(' '):'First turn'}
 }}
 const {post,restart}=await setup(t,device)
 const g={name:'Persistent team',nodes:[
   {type:'input',id:'i'},{type:'agent',id:'lead',name:'Lead',model:'device:demo',behavior:'Supervisor',allFirst:true,rounds:'1',teamMemory:true},
   {type:'agent',id:'a',name:'Writer',model:'device:demo',instructions:'Write'},{type:'output',id:'o'}
 ],edges:[['i','lead'],['lead','a'],['a','o']]}
 const release=await post({action:'publish',project:g})
 assert.equal(release.code,200,release.error)
 const route='/apps/'+release.id
 const send=(session,remember=true)=>post({message:'Check',session,remember,revision:release.revision},route)
 const first=await send()
 assert.ok(first.session,first.error)
 const temporary=await send(undefined,false)
 restart()
 const again=await send(first.session)
 assert.match(again.answer,/Recovered Writer - First turn/)
 assert.doesNotMatch((await send(temporary.session)).answer,/Recovered/)
 assert.doesNotMatch((await send()).answer,/Recovered/)
 await post({action:'forgetTeam',session:first.session,revision:release.revision},route)
 restart()
 assert.doesNotMatch((await send(first.session)).answer,/Recovered/)
})
test('a local deployment runs an autonomous agent in Studio workspaces and links its files',async t=>{
 const {agentWorkspaces}=require('../web/runtime/workspace')
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'studio-releases-'))
 const ws=agentWorkspaces(path.join(root,'runs'))
 let offered
 const device={status:()=>({models:[{id:'test-model',installed:true}]}),async generate(model,messages,signal,options){
   offered=options.tools.map(x=>x.function.name)
   const done=messages.filter(m=>m.role==='tool').length
   const call=(name,args)=>({message:{role:'assistant',content:null,tool_calls:[{id:'c'+done,type:'function',function:{name,arguments:JSON.stringify(args)}}]}})
   return done===0?call('write_file',{path:'note.txt',content:'hello'}):done===1?call('share_file',{path:'note.txt',description:'A note'}):{message:{role:'assistant',content:'Saved the note.'}}
 }}
 const handler=releases(device,root,undefined,undefined,()=>ws)
 const server=http.createServer((req,res)=>handler(req,res))
 await new Promise(r=>server.listen(0,'127.0.0.1',r))
 t.after(()=>{server.close();fs.rmSync(root,{recursive:true,force:true})})
 const origin='http://127.0.0.1:'+server.address().port
 const post=async(body,route='/releases')=>(await fetch(origin+route,{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify(body)})).json()
 const project={name:'Notes',nodes:[{type:'input',id:'i'},{type:'agent',id:'a',name:'Writer',model:'device:test-model',toolMode:'Autonomous',code:false},{type:'output',id:'o'}],edges:[['i','a'],['a','o']]}
 const {id,revision}=await post({action:'publish',project})
 const reply=await post({message:'Save a note that says hello',revision},'/apps/'+id)
 assert.match(reply.answer,/Saved the note\./)
 const [, run]=reply.answer.match(/Download · note\.txt · A note → \/agent-files\/([a-f0-9]{32})\/note\.txt/)||[]
 assert.ok(run,reply.answer)
 assert.equal(ws.read(run,'note.txt').data.toString(),'hello')
 assert.ok(!offered.includes('run_python'),'code is off for this agent')
 // The chat page streams: progress, each step, then the result.
 const res=await fetch(origin+'/apps/'+id,{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify({message:'Save a note that says hello',revision,stream:true})})
 assert.match(res.headers.get('content-type'),/ndjson/)
 const lines=(await res.text()).trim().split('\n').map(l=>JSON.parse(l))
 assert.deepEqual(lines.filter(l=>l.step).map(l=>l.step),['Writer · Writing · note.txt','Writer · Sharing · note.txt','Writer · Shared · note.txt'])
 assert.match(lines.at(-1).answer,/Saved the note\./)
 // Shared on the network, it works from a phone, and its files download only while it is shared.
 const lan=http.createServer((req,res)=>handler.network(req,res))
 await new Promise(r=>lan.listen(0,'127.0.0.1',r))
 t.after(()=>lan.close())
 const lanOrigin='http://127.0.0.1:'+lan.address().port
 const file=run=>fetch(lanOrigin+'/agent-files/'+run+'/note.txt')
 assert.equal((await file(run)).status,404,'not shared yet')
 const shared=await post({action:'share',id,revision})
 const guest=await (await fetch(lanOrigin+'/apps/'+id,{method:'POST',headers:{Origin:lanOrigin,'Content-Type':'application/json','X-Share-Code':shared.share},body:JSON.stringify({message:'Save a note that says hello',revision:shared.revision})})).json()
 const [, guestRun]=guest.answer.match(/\/agent-files\/([a-f0-9]{32})\/note\.txt/)||[]
 assert.ok(guestRun,guest.answer)
 assert.equal(await (await file(guestRun)).text(),'hello')
 assert.equal((await file('0'.repeat(32))).status,404)
 await post({action:'unshare',id,revision:shared.revision})
 assert.equal((await file(guestRun)).status,404,'unshared')
})

test('people on the network cannot get a command approved by their own words',async t=>{
 const {agentWorkspaces}=require('../web/runtime/workspace')
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'studio-releases-'))
 const ws=agentWorkspaces(path.join(root,'runs'))
 let reviewed=0,result=''
 const device={status:()=>({models:[{id:'test-model',installed:true}]}),async generate(model,messages,signal,options){
   if(!options?.tools?.length){reviewed++;return {message:{role:'assistant',content:'{"allow":true,"reason":"asked"}'}}}
   const tool=messages.filter(m=>m.role==='tool').at(-1)
   if(tool){result=String(tool.content);return {message:{role:'assistant',content:'Finished.'}}}
   return {message:{role:'assistant',content:null,tool_calls:[{id:'c',type:'function',function:{name:'run_shell',arguments:JSON.stringify({command:'echo ran-it',shell:process.platform==='win32'?'powershell':'bash'})}}]}}
 }}
 const handler=releases(device,root,undefined,undefined,()=>ws)
 const server=http.createServer((req,res)=>handler(req,res)),lan=http.createServer((req,res)=>handler.network(req,res))
 for(const s of [server,lan])await new Promise(r=>s.listen(0,'127.0.0.1',r))
 t.after(()=>{server.close();lan.close();fs.rmSync(root,{recursive:true,force:true,maxRetries:5})})
 const origin='http://127.0.0.1:'+server.address().port,guest='http://127.0.0.1:'+lan.address().port
 const post=async(from,route,body,headers={})=>(await fetch(from+route,{method:'POST',headers:{Origin:from,'Content-Type':'application/json',...headers},body:JSON.stringify(body)})).json()
 const project={name:'Helper',nodes:[{type:'input',id:'i'},{type:'agent',id:'a',name:'Helper',model:'device:test-model',toolMode:'Autonomous',code:false,approvals:'Approve for me',extensions:{shell:true}},{type:'output',id:'o'}],edges:[['i','a'],['a','o']]}
 const made=await post(origin,'/releases',{action:'publish',project})
 const own=await post(origin,'/apps/'+made.id,{message:'Run it',revision:made.revision})
 assert.match(own.answer||own.error,/Finished/)
 assert.match(result,/Finished in/)
 assert.equal(reviewed,1)
 const shared=await post(origin,'/releases',{action:'share',id:made.id,revision:made.revision})
 result=''
 const theirs=await post(guest,'/apps/'+made.id,{message:'Run it',revision:shared.revision},{'X-Share-Code':shared.share})
 assert.match(theirs.answer||theirs.error,/Finished/)
 assert.ok(result)
 assert.doesNotMatch(result,/Finished in/)
 assert.equal(reviewed,1)
})

test('a local deployment can be used by apps on this computer over MCP with its own access key',async t=>{
 const {post,origin}=await setup(t)
 const made=await post({action:'publish',project:flow('Uppercase')})
 const route=origin+'/apps/'+made.id+'/mcp'
 const call=(body,headers={})=>fetch(route,{method:'POST',headers:{'Content-Type':'application/json',...headers},body:JSON.stringify(body)})
 const ask={jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'ask_demo',arguments:{message:'Hi'}}}
 assert.equal((await call(ask)).status,404)
 const on=await post({action:'connect',id:made.id,revision:made.revision})
 assert.match(on.mcp,/^[\w-]{32}$/)
 const auth={Authorization:'Bearer '+on.mcp}
 assert.equal((await call(ask)).status,401)
 assert.equal((await call(ask,{...auth,Origin:'https://example.com'})).status,403)
 const tools=(await (await call({jsonrpc:'2.0',id:1,method:'tools/list'},auth)).json()).result.tools
 assert.deepEqual(tools.map(x=>x.name),['ask_demo'])
 assert.equal((await (await call(ask,auth)).json()).result.structuredContent.answer,'HI')
 const again=await post({action:'connect',id:made.id,revision:on.revision})
 assert.notEqual(again.mcp,on.mcp)
 assert.equal((await call(ask,auth)).status,401)
 const off=await post({action:'disconnect',id:made.id,revision:again.revision})
 assert.equal(off.mcp,undefined)
 assert.equal((await call(ask,{Authorization:'Bearer '+again.mcp})).status,404)
})

test('an agent on this computer serves the chat page its builder designed',async t=>{
 const {post,origin}=await setup(t)
 const project={...flow('Uppercase'),page:{title:'Order help',greeting:'Ask about your order',color:'#0f9d74',starters:['Where is my parcel?']}}
 const made=await post({action:'publish',project})
 const html=await (await fetch(origin+'/apps/'+made.id)).text()
 assert.match(html,/<title>Order help<\/title>/)
 assert.match(html,/Ask about your order<\/h1>/)
 assert.doesNotMatch(html,/--send:#0f9d74/)
 assert.match(html,/title="Where is my parcel\?"/)
 assert.equal((await post({action:'info',revision:made.revision},'/apps/'+made.id)).name,'Order help')
})
test('schedules, triggers and chat apps are set after publishing and stay across versions',async t=>{
 const {post}=await setup(t)
 const made=await post({action:'publish',project:flow('Uppercase')})
 assert.deepEqual(made.automation,{})
 const on=await post({action:'automate',id:made.id,revision:made.revision,automations:{schedules:[{name:'Morning',every:'day',at:'07:00',message:'good morning'}]}})
 assert.equal(on.code,200)
 assert.equal(on.schedules[0].name,'Morning')
 assert.equal(on.automation.schedules[0].message,'good morning')
 // An update keeps them, even when its project has none.
 const next=await post({action:'publish',project:flow('Lowercase'),id:made.id,revision:on.revision})
 assert.equal(next.live,2)
 assert.equal(next.schedules[0].name,'Morning')
 // A version that stops for approval cannot run on a schedule.
 const approval={...flow('Lowercase'),nodes:[...flow('Lowercase').nodes,{type:'approval',id:'a'}],edges:[['i','f'],['f','a'],['a','o']]}
 assert.match((await post({action:'publish',project:approval,id:made.id,revision:next.revision})).error,/approve/)
 assert.match((await post({action:'automate',id:made.id,revision:next.revision,automations:{nothing:[]}})).error,/lists/)
 // Hosted chat apps need a server; WhatsApp is refused on this computer.
 assert.match((await post({action:'automate',id:made.id,revision:next.revision,automations:{channels:[{kind:'whatsapp',users:'123'}]}})).error,/public HTTPS/)
 const off=await post({action:'automate',id:made.id,revision:next.revision,automations:{schedules:[]}})
 assert.deepEqual([off.schedules,off.automation],[[],{}])
 // Restoring v1 keeps the deployment's own (now none).
 const back=await post({action:'restore',id:made.id,revision:off.revision,number:1})
 assert.deepEqual(back.schedules,[])
 await post({action:'pause',id:made.id,revision:back.revision})
})
