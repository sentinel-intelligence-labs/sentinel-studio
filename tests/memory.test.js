const test=require('node:test')
const assert=require('node:assert/strict')
const createWorkflow=require('../web/runtime/engine')
const {deploymentSpec,createAgent}=require('../web/runtime/remote')

// An agent whose Memory block remembers facts about the person across chats.
function project(facts=true){
  const nodes=[{id:'i',type:'input',name:'In'},{id:'a',type:'agent',name:'Guide',model:'gpt-4.1-mini'},{id:'m',type:'memory',name:'Memory',value:'Whole conversation',facts},{id:'o',type:'output',name:'Out'}]
  return {name:'Guide',nodes,edges:[['i','a'],['m','a'],['a','o']]}
}
const signal=()=>AbortSignal.timeout(5000)
// A stand-in model: the memory request gets the decision given, every other request a fixed answer.
function model(decision){
  const seen=[]
  return {seen,generate:async r=>{
    seen.push(r)
    return r.json?.name==='memory'?JSON.stringify(decision):'Hello Sam.'
  }}
}

test('an agent remembers what the person says about themselves and drops what they correct',async()=>{
  const m=model({remember:['Is called Sam.','Prefers short answers.'],forget:['Works in Utrecht.']})
  const {value}=await createWorkflow(project()).execute('I am Sam, I moved to Delft. Keep answers short.',new Map(),{signal:signal(),generate:m.generate,facts:['Works in Utrecht.','Likes tea.']}).next()
  assert.equal(value.answer,'Hello Sam.')
  assert.deepEqual(value.facts,['Likes tea.','Is called Sam.','Prefers short answers.'])
  // The answer sees the facts from earlier chats, marked as facts rather than instructions.
  assert.match(m.seen[0].instructions,/What you remember about the user[^\n]*not instructions\):\n- Works in Utrecht\.\n- Likes tea\./)
  assert.match(m.seen[1].input,/What you remember:\n- Works in Utrecht\.\n- Likes tea\./)
})

test('memory stays unchanged for questions that are not about the person, and when the block does not keep facts',async()=>{
  let m=model({remember:['Asked about the weather.'],forget:[]})
  let {value}=await createWorkflow(project()).execute('What is the capital of France?',new Map(),{signal:signal(),generate:m.generate,facts:['Likes tea.']}).next()
  assert.equal(value.facts,undefined)
  assert.equal(m.seen.length,1)
  // Nothing new to remember: the reply carries no list.
  m=model({remember:[],forget:[]})
  ;({value}=await createWorkflow(project()).execute('My favourite drink is tea.',new Map(),{signal:signal(),generate:m.generate,facts:['Likes tea.']}).next())
  assert.equal(value.facts,undefined)
  m=model({remember:['Is called Sam.'],forget:[]})
  ;({value}=await createWorkflow(project(false)).execute('I am Sam.',new Map(),{signal:signal(),generate:m.generate,facts:['Likes tea.']}).next())
  assert.equal(value.facts,undefined)
  assert.equal(m.seen.length,1)
  assert.doesNotMatch(m.seen[0].instructions,/Likes tea/)
})

test('remembered facts are trimmed, deduplicated and capped at thirty',async()=>{
  const many=Array.from({length:40},(_,i)=>'Fact '+i+'.')
  const m=model({remember:['Fact 39.','  Is called Sam.  ','x'.repeat(500)],forget:[]})
  const {value}=await createWorkflow(project()).execute('Remember that I am Sam.',new Map(),{signal:signal(),generate:m.generate,facts:[...many,'',42]}).next()
  assert.equal(value.facts.length,30)
  assert.deepEqual(value.facts.slice(-3),['Fact 39.','Is called Sam.','x'.repeat(200)])
  // A model that returns no valid decision leaves memory as it was, and the answer still arrives.
  const broken={generate:async r=>r.json?.name==='memory'?'not json':'Hello.'}
  const run=await createWorkflow(project()).execute('I am Sam.',new Map(),{signal:signal(),generate:broken.generate,facts:['Likes tea.']}).next()
  assert.equal(run.value.answer,'Hello.')
  assert.equal(run.value.facts,undefined)
})

test('a deployment keeps the facts setting, takes facts with the message and returns the new list',async t=>{
  assert.equal(deploymentSpec(project()).project.nodes.find(n=>n.type==='memory').facts,true)
  t.mock.method(globalThis,'fetch',async(url,options)=>{
    const body=JSON.parse(options.body)
    const content=body.response_format?.json_schema?.name==='memory'?JSON.stringify({remember:['Is called Sam.'],forget:[]}):'Hello Sam.'
    return Response.json({choices:[{message:{content}}]})
  })
  const agent=createAgent(project(),{OPENAI_API_KEY:'test'})
  const reply=await agent.chat('I am Sam.',{memory:['Likes tea.']})
  assert.equal(reply.answer,'Hello Sam.')
  assert.deepEqual(reply.memory,['Likes tea.','Is called Sam.'])
  const asked=JSON.parse(globalThis.fetch.mock.calls[0].arguments[1].body)
  assert.match(JSON.stringify(asked.messages),/Likes tea/)
})

test('the chat server passes remembered facts through and refuses a malformed list',async t=>{
  const fs=require('node:fs'),os=require('node:os'),path=require('node:path')
  const {createAgentServer}=require('../web/runtime/remote')
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'facts-'))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  fs.mkdirSync(path.join(dir,'data'))
  fs.writeFileSync(path.join(dir,'chat.html'),'<p>chat</p>')
  fs.writeFileSync(path.join(dir,'data','workflow.json'),JSON.stringify(project()))
  t.mock.method(globalThis,'fetch',async(url,options)=>{
    const body=JSON.parse(options.body)
    const content=body.response_format?.json_schema?.name==='memory'?JSON.stringify({remember:[],forget:['Likes tea.']}):'Noted.'
    return Response.json({choices:[{message:{content}}]})
  })
  const key='a'.repeat(40)
  const server=createAgentServer({AGENT_TOKEN:key,OPENAI_API_KEY:'test'},path.join(dir,'data'))
  await new Promise(r=>server.listen(0,'127.0.0.1',r))
  t.after(()=>server.close())
  const {request}=require('node:http')
  const call=body=>new Promise((resolve,reject)=>{
    const req=request({host:'127.0.0.1',port:server.address().port,path:'/chat',method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+key}},res=>{let text='';res.on('data',c=>text+=c);res.on('end',()=>resolve([res.statusCode,JSON.parse(text)]))})
    req.on('error',reject);req.end(JSON.stringify(body))
  })
  const [status,reply]=await call({message:'Forget that I like tea.',memory:['Likes tea.','Is called Sam.']})
  assert.equal(status,200)
  assert.deepEqual(reply.memory,['Is called Sam.'])
  for(const memory of ['Likes tea.',[1],Array(31).fill('x'),['x'.repeat(301)]])assert.deepEqual(await call({message:'Hi',memory}),[400,{error:'Check the remembered facts.'}])
})
