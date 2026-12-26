const test=require('node:test')
const assert=require('node:assert/strict')
const createWorkflow=require('../web/runtime/engine')
const {deploymentSpec,chatCompletion,httpTool}=require('../web/runtime/remote')

const id=()=>crypto.randomUUID()
const signal=()=>new AbortController().signal
async function finish(it,decision){const r=await it.next(decision);assert.equal(r.done,true);return r.value}

// Clarify → route on a yes/no field → either ask back or continue with a bound field.
function clarifyProject(){
 const input={id:id(),type:'input',name:'Chat input'},output={id:id(),type:'output',name:'Chat output'}
 const clarify={id:id(),type:'agent',name:'Clarify',model:'claude:claude-opus-5-5',role:'Scoper',instructions:'Decide if the question is clear.',output:'JSON',
   schema:'need_clarification (yes/no): true if the request is ambiguous\nquestion (text): what to ask the user\nbrief (text): the research brief\ntopics (list): subtopics'}
 const route={id:id(),type:'decision',name:'Clear?',routeField:'need_clarification',rules:[]}
 const ask={id:id(),type:'function',name:'Ask back',steps:[{op:'Template',a:'Question: {{input}}'}],bindings:[{from:route.id,field:'question',label:'Question'}]}
 const write={id:id(),type:'agent',name:'Writer',model:'claude:claude-opus-5-5',role:'Writer',instructions:'Write',bindings:[{from:route.id,field:'topics',label:'Topics'}]}
 route.rules=[{target:ask.id,topic:'yes'},{target:write.id,topic:'*'}]
 return {id:id(),name:'Clarify flow',nodes:[input,clarify,route,ask,write,output],edges:[[input.id,clarify.id],[clarify.id,route.id],[route.id,ask.id],[route.id,write.id],[ask.id,output.id],[write.id,output.id]]}
}

test('structured output feeds field routing and bound fields',async()=>{
 const g=clarifyProject()
 const seen=[]
 const generate=async r=>{
   seen.push(r)
   if(r.json)return r.input.includes('jaguar')?'```json\n{"need_clarification":true,"question":"The animal or the car?","brief":"","topics":[]}\n```':'{"need_clarification":"no","question":"","brief":"Compare A and B","topics":["A history","B history"]}'
   return 'REPORT for '+r.input
 }
 const flow=createWorkflow(g)
 assert.deepEqual(flow.availableFields(g.nodes[3]).sort(),['answer','brief','need_clarification','question','topics'])
 const asked=await finish(flow.execute('tell me about jaguar',new Map(),{signal:signal(),generate}))
 assert.equal(asked.answer,'Question: The animal or the car?')
 assert.equal(seen[0].json.schema.properties.topics.type,'array')
 assert.deepEqual(seen[0].json.schema.required,['need_clarification','question','brief','topics'])
 const done=await finish(createWorkflow(g).execute('compare A and B',new Map(),{signal:signal(),generate}))
 assert.equal(done.answer,'REPORT for A history\nB history')
})

test('a malformed structured reply is repaired once, then fails clearly',async()=>{
 const g=clarifyProject()
 let calls=0
 const generate=async r=>{calls++;if(r.json)return calls===1?'not json':'{"need_clarification":false,"question":"","brief":"b","topics":"one\\ntwo"}';return 'ok'}
 assert.equal((await finish(createWorkflow(g).execute('q',new Map(),{signal:signal(),generate}))).answer,'ok')
 assert.equal(calls,3)
 await assert.rejects(createWorkflow(g).execute('q',new Map(),{signal:signal(),generate:async()=>'nope'}).next(),/did not return the requested fields/)
 g.nodes[1].schema='bad line here!'
 assert.throws(()=>createWorkflow(g).plan(),/Write each output field/)
 g.nodes[1].schema='a\na'
 assert.throws(()=>createWorkflow(g).plan(),/different name/)
 g.nodes[1].schema='a';g.nodes[1].model=''
 assert.throws(()=>createWorkflow(g).plan(),/needs a standard agent with an AI model/)
})

// A researcher sub-workflow (tool loop with think) called in parallel by a supervisor (open_deep_research shape).
function researchLibrary(){
 const rIn={id:id(),type:'input',name:'Task'},rOut={id:id(),type:'output',name:'Notes'}
 const researcher={id:id(),type:'agent',name:'Researcher',model:'device:Qwen/Qwen3.5-2B',role:'Researcher',instructions:'Research the task.',toolMode:'Automatic',calls:'4',think:true,afterTools:'Return findings'}
 const wiki={id:id(),type:'tool',name:'Table',value:'Table lookup',table:'rust | Rust began at Mozilla in 2006\ngo | Go began at Google in 2007'}
 const compress={id:id(),type:'agent',name:'Compress',model:'device:Qwen/Qwen3.5-2B',role:'Editor',instructions:'Keep facts and sources.'}
 const sub={id:id(),name:'Researcher',nodes:[rIn,researcher,wiki,compress,rOut],edges:[[rIn.id,researcher.id],[wiki.id,researcher.id],[researcher.id,compress.id],[compress.id,rOut.id]]}
 const input={id:id(),type:'input',name:'Question'},output={id:id(),type:'output',name:'Report'}
 const lead={id:id(),type:'agent',name:'Lead researcher',model:'device:Qwen/Qwen3.5-2B',role:'Lead',instructions:'Delegate research.',toolMode:'Automatic',calls:'6',parallel:'3',think:true,afterTools:'Return findings'}
 const tool={id:id(),type:'tool',name:'Conduct research',value:'Workflow',flow:sub.id}
 const report={id:id(),type:'agent',name:'Final report',model:'device:Qwen/Qwen3.5-2B',role:'Writer',instructions:'Write the report.'}
 const main={id:id(),name:'Deep research',nodes:[input,lead,tool,report,output],edges:[[input.id,lead.id],[tool.id,lead.id],[lead.id,report.id],[report.id,output.id]],library:{[sub.id]:sub}}
 return {main,sub}
}
function researchModel(log){
 return async r=>{
   log.push(r)
   if(r.instructions.includes('Delegate research')&&r.tools){
     if(!r.input.includes('[1]'))return JSON.stringify({calls:[{tool:1,query:'rust'},{tool:1,query:'go'},{tool:2,query:'Plan: compare both histories'}]})
     return '{"calls":[]}'
   }
   if(r.instructions.includes('Research the task')&&r.tools){
     if(!r.input.includes('[1]'))return JSON.stringify({tool:1,query:r.input.includes('rust')?'rust':'go'})
     if(!r.input.includes('[2]'))return JSON.stringify({calls:[{tool:2,query:'Enough on this topic'}]})
     return '{"tool":0}'
   }
   if(r.instructions.includes('Keep facts'))return 'NOTES('+r.input.split('\n')[0]+') '+r.input.match(/began at \w+ in \d+/)?.[0]
   return 'FINAL REPORT\n'+r.input
 }
}

test('a supervisor runs a researcher workflow in parallel with think steps and returns findings',async()=>{
 const {main}=researchLibrary()
 const log=[],activity=[]
 const result=await finish(createWorkflow(main).execute('Compare Rust and Go',new Map(),{signal:signal(),generate:researchModel(log),activity:(n,t)=>activity.push(n.name+': '+t)}))
 assert.match(result.answer,/^FINAL REPORT/)
 assert.match(result.answer,/began at Mozilla in 2006/)
 assert.match(result.answer,/began at Google in 2007/)
 assert.match(result.answer,/Reflection · Plan: compare both histories/)
 const lead=log.find(r=>r.instructions.includes('Delegate research')&&r.tools)
 assert.equal(lead.parallel,3)
 assert.equal(lead.tools.length,2)
 assert.equal(lead.json.schema.properties.calls.maxItems,3)
 assert.ok(activity.some(a=>a.startsWith('Lead researcher: Conduct research › Researcher')))
})

test('workflow tools share the run budget, refuse approvals and self-calls, and deploy with their library',async()=>{
 const {main,sub}=researchLibrary()
 const capped={...structuredClone(main),budget:{models:4}}
 await assert.rejects(createWorkflow(capped).execute('Compare',new Map(),{signal:signal(),generate:researchModel([])}).next(),/model call limit/)
 const spec=deploymentSpec(main)
 assert.deepEqual(Object.keys(spec.project.library),[sub.id])
 assert.ok(spec.requirements.includes('LOCAL_MODEL_URL'))
 const deployed=await finish(spec.workflow.execute('Compare Rust and Go',new Map(),{signal:signal(),generate:researchModel([])}))
 assert.match(deployed.answer,/Mozilla in 2006/)
 assert.throws(()=>deploymentSpec({...main,library:{}}),/missing/)
 const withApproval=structuredClone(main)
 const s=withApproval.library[sub.id]
 const gate={id:id(),type:'approval',name:'Check'}
 s.nodes.push(gate);s.edges=s.edges.filter(([a])=>a!==s.nodes[3].id).concat([[s.nodes[3].id,gate.id],[gate.id,s.nodes[4].id]])
 assert.throws(()=>createWorkflow(withApproval).plan(),/human approval step/)
 const loop=structuredClone(main)
 loop.library[sub.id].nodes.push({id:'t2',type:'tool',name:'Back',value:'Workflow',flow:main.id})
 loop.library[sub.id].edges.push(['t2',loop.library[sub.id].nodes[1].id])
 loop.library[main.id]=loop
 assert.throws(()=>createWorkflow(loop).plan(),/already running/)
})

test('failed lookups become observations and loop settings are validated',async()=>{
 const g={id:id(),name:'Loop',nodes:[{id:'i',type:'input'},{id:'a',type:'agent',name:'A',model:'gpt-4.1',instructions:'Find it.',toolMode:'Automatic',calls:'3'},{id:'t',type:'tool',name:'API',value:'HTTP API',url:'https://api.example.com/q?x={{city}}&y={{day}}',params:'city: City name\nday: Day of week'},{id:'o',type:'output'}],edges:[['i','a'],['t','a'],['a','o']]}
 let turn=0
 const requests=[]
 const out=await finish(createWorkflow(g).execute('weather',new Map(),{signal:signal(),
   http:async(tool,args)=>{requests.push(args);throw Error('Server said no')},
   generate:async r=>{if(r.tools){turn++;assert.deepEqual(r.tools[0].params.map(p=>p.name),['city','day']);return turn===1?JSON.stringify({calls:[{tool:1,query:'x',args:{city:'Oslo',day:'Monday'}}]}):'{"calls":[]}'}return 'answer from '+r.passages}}))
 assert.deepEqual(requests,[{city:'Oslo',day:'Monday'}])
 assert.match(out.answer,/Tool error · Server said no/)
 for(const [k,v,msg] of [['calls','2.5',/whole number of tool calls/],['parallel','11',/parallel/],['observe','50',/observation/]]){
   const bad=structuredClone(g);bad.nodes[1][k]=v
   assert.throws(()=>createWorkflow(bad).plan(),msg)
 }
 const badParam=structuredClone(g);badParam.nodes[2].url='https://api.example.com/{{other}}'
 assert.throws(()=>createWorkflow(badParam).plan(),/placeholder/)
})

test('HTTP tools fill named parameters',async t=>{
 const mock=t.mock.method(globalThis,'fetch',async()=>new Response('{"ok":1}',{headers:{'content-type':'application/json'}}))
 await httpTool({STUDIO_HTTP_HOSTS:'api.example.com'},{name:'W',url:'https://api.example.com/w?c={{city}}&d={{day}}'},{city:'São Paulo',day:'Mon'},signal())
 assert.equal(String(mock.mock.calls[0].arguments[0]),'https://api.example.com/w?c=S%C3%A3o%20Paulo&d=Mon')
 await assert.rejects(httpTool({STUDIO_HTTP_HOSTS:'api.example.com'},{name:'W',url:'https://api.example.com/w?c={{city}}'},{day:'Mon'},signal()),/needs a value for \{\{city\}\}/)
})

test('providers receive JSON schemas and return several tool calls',async t=>{
 const schema={type:'object',properties:{a:{type:'string'}},required:['a'],additionalProperties:false}
 let mock=t.mock.method(globalThis,'fetch',async()=>Response.json({choices:[{message:{content:'{"a":"x"}'}}]}))
 await chatCompletion({provider:'OpenAI',model:'gpt-4.1',instructions:'',input:'',passages:'',json:{name:'output',schema}},'k',signal())
 assert.deepEqual(JSON.parse(mock.mock.calls[0].arguments[1].body).response_format,{type:'json_schema',json_schema:{name:'output',schema,strict:true}})
 mock.mock.restore()
 mock=t.mock.method(globalThis,'fetch',async()=>Response.json({choices:[{message:{content:'{"a":"x"}'}}]}))
 await chatCompletion({provider:'Hugging Face',model:'m',instructions:'',input:'',passages:'',json:{schema}},'k',signal())
 assert.equal(JSON.parse(mock.mock.calls[0].arguments[1].body).response_format,undefined)
 mock.mock.restore()
 mock=t.mock.method(globalThis,'fetch',async()=>Response.json({content:[{type:'tool_use',name:'tool_1',input:{query:'a'}},{type:'tool_use',name:'tool_2',input:{query:'b'}}],stop_reason:'tool_use'}))
 const r=await chatCompletion({provider:'Anthropic',model:'claude-opus-5-5',instructions:'',input:'',passages:'',tools:[{id:1,description:'x'},{id:2,description:'y',params:[{name:'query',description:'q'}]}]},'k',signal())
 assert.deepEqual(JSON.parse(r.answer).calls.map(c=>[c.tool,c.query]),[[1,'a'],[2,'b']])
 mock.mock.restore()
 mock=t.mock.method(globalThis,'fetch',async()=>Response.json({content:[{type:'text',text:'{"a":"x"}'}],stop_reason:'end_turn'}))
 await chatCompletion({provider:'Anthropic',model:'claude-opus-5-5',instructions:'',input:'',passages:'',limit:200,json:{schema}},'k',signal())
 assert.deepEqual(JSON.parse(mock.mock.calls[0].arguments[1].body).output_config,{effort:'low',format:{type:'json_schema',schema}})
})

test('an agent that returns findings is asked once to use a tool and never answers from memory',async t=>{
 const realFetch=globalThis.fetch
 t.after(()=>{globalThis.fetch=realFetch})
 const g={id:id(),name:'Gather',nodes:[{id:'i',type:'input'},{id:'a',type:'agent',name:'Finder',model:'gpt-4.1',instructions:'Find it.',toolMode:'Automatic',calls:'3',afterTools:'Return findings'},{id:'t',type:'tool',name:'Wiki',value:'Wikipedia'},{id:'o',type:'output'}],edges:[['i','a'],['t','a'],['a','o']]}
 const prompts=[]
 const run=decline=>finish(createWorkflow(g).execute('topic',new Map(),{signal:signal(),
   generate:async r=>{if(!r.tools)return 'made up';prompts.push(r.instructions);return prompts.length===2&&!decline?'{"calls":[{"tool":1,"query":"topic"}]}':'{"calls":[]}'},
   lookup:async()=>({answer:'Found fact'})}))
 globalThis.fetch=async()=>({ok:true,json:async()=>({query:{pages:[{title:'Topic',fullurl:'https://en.wikipedia.org/wiki/Topic',extract:'Found fact',index:1}]}})})
 const out=await run(false)
 assert.match(out.answer,/Found fact/)
 assert.doesNotMatch(out.answer,/made up/)
 assert.match(prompts[0],/a few keywords, not a sentence/)
 assert.doesNotMatch(prompts[0],/not used any tool/)
 assert.match(prompts[1],/not used any tool yet/)
 prompts.length=0
 await assert.rejects(run(true),/Finder did not use any tool/)
 assert.equal(prompts.length,2)
})

test('a web research agent that names no tool, even after a reminder, searches the message',async t=>{
 t.mock.method(globalThis,'fetch',async()=>Response.json({}))
 const g={id:id(),name:'Brief',nodes:[{id:'i',type:'input'},{id:'a',type:'agent',name:'Briefer',model:'gpt-4.1',instructions:'Brief me.',toolMode:'Automatic',calls:'3'},{id:'w',type:'tool',name:'Web',value:'Web research'},{id:'k',type:'tool',name:'Wiki',value:'Wikipedia'},{id:'o',type:'output'}],edges:[['i','a'],['w','a'],['k','a'],['a','o']]}
 const asked=[],prompts=[]
 const out=await finish(createWorkflow(g).execute('Brief me on Spotify.',new Map(),{signal:signal(),
   generate:async r=>{if(!r.tools)return 'Brief written';prompts.push(r.instructions);return prompts.length===1?'{"calls":[]}':'not json'},
   activity:(n,text)=>asked.push(text)}))
 assert.match(prompts[1],/needs sources from the tools/)
 assert.deepEqual(asked.filter(a=>/first tool call|Searching/.test(a)),['Asking for a first tool call','Searching the message'])
 assert.match(out.answer,/Brief written/)
})

test('a web research agent that returns findings still searches the message when the model names no tool',async t=>{
 t.mock.method(globalThis,'fetch',async()=>Response.json({}))
 const g={id:id(),name:'Research',nodes:[{id:'i',type:'input'},{id:'a',type:'agent',name:'Search',model:'gpt-4.1',instructions:'Research it.',toolMode:'Automatic',calls:'3',parallel:'6',afterTools:'Return findings'},{id:'w',type:'tool',name:'Web',value:'Web research'},{id:'o',type:'output'}],edges:[['i','a'],['w','a'],['a','o']]}
 const asked=[],queries=[]
 const out=await finish(createWorkflow(g).execute('Rust and Go origins',new Map(),{signal:signal(),
   generate:async r=>r.tools?'{"calls":[]}':'unused',
   lookup:async(tool,q)=>{queries.push(q);return {answer:'Found sources'}},
   activity:(n,text)=>asked.push(text)}))
 assert.deepEqual(asked.filter(a=>/first tool call|Searching/.test(a)),['Asking for a first tool call','Searching the message'])
 assert.doesNotMatch(out.answer||'',/No web sources/)
})

test('a planner that first replies in prose is asked once more for JSON',async()=>{
 const g={id:id(),name:'Sum',nodes:[{id:'i',type:'input'},{id:'a',type:'agent',name:'Analyst',model:'gpt-4.1',instructions:'Answer.',toolMode:'Automatic',calls:'2'},{id:'c',type:'tool',name:'Calc',value:'Calculator'},{id:'d',type:'tool',name:'Dates',value:'Date and time'},{id:'o',type:'output'}],edges:[['i','a'],['c','a'],['d','a'],['a','o']]}
 const prompts=[]
 const out=await finish(createWorkflow(g).execute('What is 12 times 7?',new Map(),{signal:signal(),
   generate:async r=>{if(!r.tools)return r.passages||'none';prompts.push(r.instructions);return prompts.length===1?'I would use the calculator.':prompts.length===2?'{"calls":[{"tool":1,"query":"12 * 7"}]}':'{"calls":[]}'}}))
 assert.match(prompts[1],/not valid JSON/)
 assert.match(out.answer,/84/)
})

test('optional automatic tools permit a direct response and preserve selection after deployment',async()=>{
 const agent={id:id(),type:'agent',name:'Assistant',model:'gpt-4.1',instructions:'Help',toolMode:'Automatic',allowDirect:true}
 const input={id:id(),type:'input',name:'Input'},output={id:id(),type:'output',name:'Response'}
 const tool={id:id(),type:'tool',name:'Research',value:'Web research',searchProvider:'Public sources'}
 const g={id:id(),name:'Assistant',nodes:[input,agent,output,tool],edges:[[input.id,agent.id],[tool.id,agent.id],[agent.id,output.id]]}
 const spec=deploymentSpec(g)
 assert.ok(spec.project.nodes.find(n=>n.type==='agent').allowDirect)
 for(const w of [createWorkflow(g),spec.workflow]){
   let planned=false
   const result=await finish(w.execute('Rewrite this',new Map(),{
     signal:signal(),beforeTool:()=>assert.fail('No lookup expected'),
     generate:async r=>{if(!r.tools)return 'Rewritten';planned=true;return '{"calls":[]}'},
     search:()=>assert.fail('Unexpected web request')
   }))
   assert.ok(planned)
   assert.equal(result.answer,'Rewritten')
 }
})
