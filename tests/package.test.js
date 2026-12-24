const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),vm=require('node:vm'),cp=require('node:child_process')
const createWorkflow=require('../web/runtime/engine')
const remote=require('../web/runtime/remote')

const builder=require('./package-builder.cjs')
const project={name:'Guide',nodes:[{id:'i',type:'input',name:'In'},{id:'a',type:'agent',name:'Guide'},{id:'k',type:'knowledge',name:'Notes',value:'The museum opens at 9.'},{id:'o',type:'output',name:'Out'}],
  edges:[['i','a'],['k','a'],['a','o']],
  testCases:[{input:'When does the museum open?',expected:'opens at 9',match:'Contains'},{input:'When does the museum open?',expected:'closed',match:'Contains'},{input:'',expected:'x'}]}

test('the server package runs from code and its tests run in CI',async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pkg-'))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  const spec=remote.deploymentSpec(project)
  const files=builder()(spec,'http://127.0.0.1:4180',{testCases:project.testCases})
  assert.deepEqual(JSON.parse(files['tests.json']).map(c=>c.expected),['opens at 9','closed'])
  assert.match(files.Dockerfile,/COPY agent\.cjs runtime\.cjs chat\.html/)
  assert.match(files['.dockerignore'],/!runtime\.cjs/)
  assert.ok(!('tests.json' in builder()(spec,'x')))
  for(const [name,text] of Object.entries(files)){fs.mkdirSync(path.dirname(path.join(dir,name)),{recursive:true});fs.writeFileSync(path.join(dir,name),text)}
  const {createAgent,createAgentServer}=require(path.join(dir,'runtime.cjs'))
  // The bundle carries the production settings' helpers.
  createAgentServer({AGENT_TOKEN:'t'.repeat(40),DAILY_BUDGET_USD:'1',MODEL_PRICES:'Anthropic/claude-haiku-5-5=0.1/0.5',FALLBACK_MODEL:'claude:claude-haiku-5-5',ANTHROPIC_API_KEY:'k',OTEL_EXPORTER_OTLP_ENDPOINT:'http://127.0.0.1:9',
    OIDC_ISSUER:'https://login.example.com',OIDC_CLIENT_ID:'app',PUBLIC_URL:'http://localhost:8080',OIDC_ALLOW_ALL:'1'},path.join(dir,'data')).close()
  const agent=createAgent(JSON.parse(files['data/workflow.json']),{})
  assert.match((await agent.chat('When does the museum open?')).answer,/opens at 9/)
  const run=cp.spawnSync(process.execPath,['test.cjs'],{cwd:dir,encoding:'utf8',windowsHide:true})
  assert.equal(run.status,1,run.stderr)
  assert.match(run.stdout,/^Pass /m)
  assert.match(run.stdout,/^Fail /m)
  assert.match(run.stdout,/1 passed, 1 failed/)
  fs.writeFileSync(path.join(dir,'tests.json'),JSON.stringify([project.testCases[0]]))
  assert.equal(cp.spawnSync(process.execPath,['test.cjs'],{cwd:dir,windowsHide:true}).status,0)
  assert.throws(()=>createAgent({...project,nodes:project.nodes.map(n=>n.type==='agent'?{...n,model:'claude:claude-haiku-5-5'}:n)},{}),/ANTHROPIC_API_KEY/)
})

test('createAgent tests skip actions and need a judge model for AI judge cases',async()=>{
  const g={name:'Notify',nodes:[{id:'i',type:'input'},{id:'a',type:'agent',name:'Writer'},{id:'k',type:'knowledge',name:'Notes',value:'Ship on Friday.'},
    {id:'s',type:'action',name:'Post',value:'Webhook',credential:'HOOK',confirm:false},{id:'o',type:'output'}],edges:[['i','a'],['k','a'],['a','s'],['s','o']]}
  const agent=remote.createAgent(g,{STUDIO_HTTP_KEY_HOOK:'http://127.0.0.1:9/never'})
  const {results}=await agent.test([{input:'When do we ship?',expected:'not sent',match:'Contains'},{input:'When do we ship?',expected:'Friday',match:'AI judge'}])
  assert.equal(results[0].status,'Pass')
  assert.equal(results[1].status,'Error')
  assert.match(results[1].reason,/STUDIO_JUDGE_MODEL/)
})

test('project files are stable and changes read as a list',()=>{
  const a=JSON.parse(JSON.stringify(project))
  a.nodes[1].x=10.6;a.nodes[1].temperature=1.5
  const text=createWorkflow.canonical(a)
  assert.equal(text,createWorkflow.canonical(JSON.parse(text)))
  assert.match(text,/\["i", "a"\]/)
  assert.match(text,/"id": "a",\n\s+"type": "agent",\n\s+"name": "Guide"/)
  assert.match(text,/"temperature": 1\.5/)
  assert.match(text,/"x": 11/)
  const b=JSON.parse(text)
  b.nodes[1].instructions='Be brief';b.nodes[1].x=400;b.nodes.splice(2,1);b.edges=b.edges.filter(e=>!e.includes('k'));b.edges.push(['i','o'])
  assert.deepEqual(createWorkflow.diff(a,b),['Removed Notes (knowledge)','Changed Guide (agent) · instructions: (none) → Be brief','Connected In → Out','Disconnected Notes → Guide'])
  assert.deepEqual(createWorkflow.diff(a,a),[])
})

test('the command line tests, compares and formats project files',t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'cli-'))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  const cli=(...a)=>cp.spawnSync(process.execPath,[path.join(__dirname,'..','scripts','studio-cli.cjs'),...a],{cwd:dir,encoding:'utf8',windowsHide:true,env:{PATH:process.env.PATH}})
  fs.writeFileSync(path.join(dir,'a.json'),JSON.stringify(project))
  const failing=cli('test','a.json')
  assert.equal(failing.status,1,failing.stderr)
  assert.match(failing.stdout,/1 passed, 1 failed/)
  assert.equal(cli('format','a.json','--check').status,1)
  assert.equal(cli('format','a.json').status,0)
  assert.equal(cli('format','a.json','--check').status,0)
  const b={...project,nodes:project.nodes.map(n=>n.id==='a'?{...n,name:'Host'}:n)}
  fs.writeFileSync(path.join(dir,'b.json'),JSON.stringify(b))
  assert.match(cli('diff','a.json','b.json').stdout,/Changed Host \(agent\) · name: Guide → Host/)
  assert.equal(cli('nope').status,2)
})

test('packaged Web research answers greetings locally and searches without a Tavily key',async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'web-search-'))
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
 const g=structuredClone(project)
 const tool=g.nodes.find(n=>n.id==='k')
 Object.assign(tool,{type:'tool',name:'Web research',value:'Web research',results:'1'})
 const spec=remote.deploymentSpec(g)
 assert.deepEqual(spec.requirements,[])
 const files=builder()(spec,'http://127.0.0.1:4180')
 const file=path.join(dir,'runtime.cjs')
 fs.writeFileSync(file,files['runtime.cjs'])
 const {createAgent}=require(file)
 const agent=createAgent(JSON.parse(files['data/workflow.json']),{})
 const calls=[]
 t.mock.method(global,'fetch',async url=>{
   calls.push(url)
   if(url.startsWith('https://news.google.com/')){
     return new Response('<rss><channel><item><title>Energy markets</title><source>Daily</source><pubDate>'+new Date().toUTCString()+'</pubDate><link>https://news.google.com/rss/articles/example</link></item></channel></rss>')
   }
   assert.equal(new URL(url).hostname,'en.wikipedia.org')
   assert.equal(new URL(url).searchParams.get('gsrlimit'),'1')
   return Response.json({query:{pages:[{title:'Solar panel',fullurl:'https://en.wikipedia.org/wiki/Solar_panel',extract:'Photovoltaic cells.'}]}})
 })
 // The packaged agent searches DuckDuckGo first. Offline here, so Wikipedia stands in.
 const looked=[]
 t.mock.method(require('node:dns'),'lookup',(host,o,done)=>{looked.push(host);(typeof o==='function'?o:done)(Object.assign(Error('offline'),{code:'ENOTFOUND'}))})
 assert.match((await agent.chat('What can you help me with?')).answer,/look up/)
 assert.equal(calls.length,0)
 assert.match((await agent.chat('Solar panels')).answer,/Photovoltaic cells/)
 assert.ok(looked.includes('html.duckduckgo.com'))
 assert.match((await agent.chat('Latest news about energy')).answer,/Energy markets/)
 assert.equal(calls.length,2)
 tool.searchProvider='Public sources'
 const publicAgent=createAgent(g,{TAVILY_API_KEY:'ignored'})
 assert.match((await publicAgent.chat('Solar panels')).answer,/Photovoltaic cells/)
 tool.searchProvider='Tavily'
 assert.deepEqual(remote.deploymentSpec(g).requirements,['TAVILY_API_KEY'])
 assert.throws(()=>createAgent(g,{}),/TAVILY_API_KEY/)
})

test('a deployed agent carries the built-in tools, and its page reader refuses private addresses',async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pkg-'))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  const tools={name:'Tools',nodes:[{id:'i',type:'input',name:'In'},{id:'a',type:'agent',name:'Helper',model:'Local search'},{id:'c',type:'tool',name:'Calculator',value:'Calculator'},{id:'w',type:'tool',name:'Read web page',value:'Read web page'},{id:'o',type:'output',name:'Out'}],
    edges:[['i','a'],['c','a'],['w','a'],['a','o']]}
  const files=builder()(remote.deploymentSpec(tools),'http://127.0.0.1:4180')
  fs.writeFileSync(path.join(dir,'runtime.cjs'),files['runtime.cjs'])
  const {createAgent}=require(path.join(dir,'runtime.cjs'))
  const agent=createAgent(JSON.parse(files['data/workflow.json']),{})
  // The page reader refuses the address; with two tools that refusal is reported and the run goes on.
  assert.match((await agent.chat('What is 15% of 240? Also read http://169.254.169.254/latest/meta-data/')).answer,/Tool error · Addresses on this computer or a private network cannot be read/)
  await assert.rejects(createAgent({...tools,nodes:tools.nodes.filter(n=>n.id!=='c'),edges:tools.edges.filter(e=>!e.includes('c'))},{}).chat('Read http://169.254.169.254/latest/meta-data/'),/private network/)
  const calc=createAgent({...tools,nodes:tools.nodes.filter(n=>n.id!=='w'),edges:tools.edges.filter(e=>!e.includes('w'))},{})
  assert.match((await calc.chat('What is 15% of 240?')).answer,/= 36/)
})

test('prices saved in Models go into MODEL_PRICES for the models the package uses',()=>{
  const priced={...project,nodes:project.nodes.map(n=>n.type==='agent'?{...n,model:'deepseek:deepseek-flash'}:n)}
  const prices={'DeepSeek/deepseek-flash':{input:0.15,output:0.6},'DeepSeek/deepseek-v4-pro':{input:0.66,output:1.98}}
  const text=Object.values(builder()(remote.deploymentSpec(priced),'x',{prices})).join('\n')
  assert.match(text,/MODEL_PRICES=DeepSeek\/deepseek-flash=0\.15\/0\.6\b/)
  assert.ok(!text.includes('deepseek-v4-pro=0.66'),'only models the agent uses')
  assert.ok(!Object.values(builder()(remote.deploymentSpec(priced),'x')).join('\n').includes('MODEL_PRICES=De'))
})

test('the deployed chat page carries the chart code and its script parses',()=>{
  const page=builder()(remote.deploymentSpec(project),'x')['chat.html']
  const scripts=[...page.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m=>m[1])
  assert.ok(scripts.some(s=>s.includes('function chartSvg(')&&s.includes('function answerParts(')))
  for(const s of scripts)new vm.Script(s)
})

test('the runtime carries every runtime file whole, so new helpers need no packaging step',()=>{
  const runtime=builder()(remote.deploymentSpec(project),'x')['runtime.cjs']
  for(const f of ['runtime/engine.js','runtime/agent-server.js','runtime/providers.js','runtime/tools/currency.js','runtime/workspace.js'])
    assert.ok(runtime.includes(fs.readFileSync(path.join(__dirname,'..','web',f),'utf8')),f)
  assert.match(runtime,/function chatEndpoint\(provider\)/)
})
