const test=require('node:test')
const assert=require('node:assert/strict')
const createWorkflow=require('../web/runtime/engine')
const {deploymentSpec,runConversation}=require('../web/runtime/agent-server')
const {chatPage}=require('../web/runtime/chat-page')

// An agent with a tool and a skill. Without an AI model (Local search) it takes no skills, so it offers no menu.
function project(ai=true){
  const nodes=[{id:'i',type:'input',name:'In'},{id:'a',type:'agent',name:'Writer',model:ai?'gpt-4.1-mini':'Local search',toolMode:'Automatic'},
    {id:'t',type:'tool',name:'Calculator',value:'Calculator'},{id:'s',type:'skill',name:'House style',value:'Markdown instructions',guide:'Write in British English.'},{id:'o',type:'output',name:'Out'}]
  return {name:'Writer',nodes,edges:[['i','a'],['t','a'],['s','a'],['a','o']]}
}
const signal=()=>AbortSignal.timeout(5000)
// The instructions of the request that writes the answer (other requests prepare tool inputs).
const answered=seen=>seen.filter(r=>!r.json).at(-1).instructions

test('the menu lists the tools and skills of agents with an AI model',()=>{
  assert.equal(createWorkflow.adjustable(project(false)),null)
  assert.deepEqual(createWorkflow.adjustable(project()),{tools:[{id:'t',name:'Calculator'}],skills:[{id:'s',name:'House style'}]})
  // A supervisor cannot take skills either.
  const p=project();p.nodes[1].behavior='Supervisor'
  assert.equal(createWorkflow.adjustable(p),null)
})

test('choices switch tools and skills off and add the person\'s own skills, only for agents with an AI model',()=>{
  const c={off:['t','s','i','unknown'],skills:[{name:'Short',guide:'Answer in two sentences.'}]}
  const p=createWorkflow.withChoices(project(),c)
  assert.deepEqual(p.edges.filter(([,b])=>b==='a').map(([a])=>a).sort(),['i','own-skill-1'])
  assert.deepEqual(p.nodes.at(-1),{id:'own-skill-1',type:'skill',value:'Markdown instructions',name:'Short',guide:'Answer in two sentences.'})
  // The builder's project is not changed, and an agent without an AI model runs as it was built.
  assert.equal(project().edges.length,4)
  const fixed=project(false)
  assert.equal(createWorkflow.withChoices(fixed,c),fixed)
  for(const bad of [[],{off:'t'},{skills:[{name:'',guide:'x'}]},{skills:[{name:'x',guide:'y'.repeat(24001)}]},{skills:Array.from({length:9},()=>({name:'x',guide:'y'}))}])
    assert.throws(()=>createWorkflow.checkChoices(bad),/Check the tool and skill choices/)
  assert.doesNotThrow(()=>createWorkflow.checkChoices(undefined))
})

test('the model reads the person\'s own skills and not the skills they switched off',async()=>{
  const seen=[],generate=async r=>{seen.push(r);return r.json?'{"tool1":{"expression":""}}':'Done.'}
  const p=createWorkflow.withChoices(project(),{off:['s'],skills:[{name:'Short',guide:'Answer in two sentences.'}]})
  await createWorkflow(p).execute('Write a note',new Map(),{signal:signal(),generate}).next()
  assert.match(answered(seen),/Answer in two sentences\./)
  assert.doesNotMatch(answered(seen),/British English/)
})

test('deployments keep the setting and apply each person\'s choices per message',async()=>{
  const spec=deploymentSpec(project())
  Object.assign(spec,{threads:new Map(),pending:new Map()})
  const seen=[],generate=async r=>{seen.push(r);return r.json?'{"tool1":{"expression":""}}':'Done.'}
  await runConversation(spec,{message:'Write a note',choices:{off:['s'],skills:[{name:'Short',guide:'Answer in two sentences.'}]}},signal(),generate,{})
  assert.match(answered(seen),/Answer in two sentences\./)
  assert.doesNotMatch(answered(seen),/British English/)
  // The next message without choices runs the agent as the builder made it.
  await runConversation(spec,{message:'Write a note'},signal(),generate,{})
  assert.match(answered(seen),/British English/)
  assert.doesNotMatch(answered(seen),/two sentences/)
})

test('an agent that works autonomously lists what the builder let it do, and each can be switched off',()=>{
  const p=project();Object.assign(p.nodes[1],{toolMode:'Autonomous',extensions:{shell:true,specialists:3}})
  assert.deepEqual(createWorkflow.adjustable(p).tools.map(t=>t.id),['capability:code','capability:web','capability:specialists','capability:shell','t'])
  const agent=createWorkflow.withChoices(p,{off:['capability:web','capability:shell','capability:code']}).nodes.find(n=>n.id==='a')
  assert.equal(agent.code,false)
  assert.deepEqual(agent.extensions,{shell:false,specialists:3,web:false})
  // Capabilities the builder left off are not offered, so nobody can turn them on.
  assert.ok(!createWorkflow.adjustable(p).tools.some(t=>t.id==='capability:browser'))
  // Choices only take away: a request that asks for more gets the agent as the builder made it.
  const asked=createWorkflow.withChoices(p,{off:['capability:browser'],on:['capability:browser'],tools:[{id:'x',value:'Shell'}]})
  assert.deepEqual(asked.nodes,p.nodes)
  assert.deepEqual(asked.edges,p.edges)
})

test('the chat page shows the Tools and skills button in the sidebar when there is something to change',()=>{
  const offered=createWorkflow.adjustable(project())
  const page=chatPage('server','','Writer',[],[],null,null,offered)
  assert.match(page,/id="tune"[^>]*data-choices="\{&quot;tools&quot;:\[\{&quot;id&quot;:&quot;t&quot;,&quot;name&quot;:&quot;Calculator&quot;\}\]/)
  assert.match(chatPage('server','','Writer',[],[],null,null,null),/id="tune"[^>]*data-choices=""/)
})

test('local autonomous tools work offline without exposing network capabilities',()=>{
  const p=project(),a=p.nodes[1]
  p.offline=true
  Object.assign(a,{model:'device:local',toolMode:'Autonomous',extensions:{web:false}})
  const w=createWorkflow(p)
  assert.doesNotThrow(()=>w.plan())
  const local=w.agentToolCatalog([],{online:false}).map(t=>t.name)
  assert.ok(local.includes('Calculator'))
  assert.ok(!local.includes('Weather'))
  assert.ok(w.agentToolCatalog().some(t=>t.name==='Weather'))
  for(const key of ['web','shell','browser','computer','packages']){
    a.extensions[key]=key==='packages'?'*':true
    assert.throws(()=>w.plan(),/capabilities that can go online/)
    a.extensions={web:false}
  }
  a.helperModel='gpt-4.1-mini'
  assert.throws(()=>w.plan(),/helper model/)
  delete a.helperModel
  Object.assign(p.nodes.at(-1),{returns:['images'],draw:'Gemini'})
  assert.throws(()=>w.plan(),/cloud image/)
})
