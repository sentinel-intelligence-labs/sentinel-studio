// Code tools: tool files whose Python or JavaScript runs in Studio's sandbox, with no files or network.
const test=require('node:test')
const assert=require('node:assert/strict')
const createWorkflow=require('../web/runtime/engine')

const tool={sentinelTool:1,id:'acme.word-count',name:'Word count',description:'Counts the words in a text.',
 inputs:{type:'object',properties:{text:{type:'string'},min:{type:'number'}},required:['text']},fields:['words'],
 runs:{kind:'code',language:'Python',source:'import json\nargs = json.loads(text)\nprint(json.dumps({"words": len(args["text"].split())}))'}}

test('a code tool file is checked and always reads only',()=>{
 const m=createWorkflow.toolManifest({...tool,effects:'write'})
 assert.equal(m.effects,'read')
 assert.deepEqual(m.runs,{kind:'code',language:'Python',source:tool.runs.source})
 assert.equal(createWorkflow.toolManifest(tool).effects,'read')
 assert.throws(()=>createWorkflow.toolManifest({...tool,runs:{kind:'code',language:'Ruby',source:'puts 1'}}),/Python or JavaScript/)
 assert.throws(()=>createWorkflow.toolManifest({...tool,runs:{kind:'code',language:'Python',source:''}}),/Add the code/)
 assert.throws(()=>createWorkflow.toolManifest({...tool,runs:{kind:'code',language:'Python',source:'x'.repeat(4001)}}),/4000 characters/)
})

test('a code tool runs through the sandbox hook with its inputs as JSON, even offline',async()=>{
 const n={id:2,type:'tool',value:'Plugin',name:tool.name,plugin:createWorkflow.toolManifest(tool)}
 const graph={offline:true,nodes:[{id:1,type:'input',name:'Question'},n,{id:3,type:'output',name:'Answer'}],edges:[[1,2],[2,3]]}
 const seen=[]
 const result=await createWorkflow(graph).tryTool(n,{args:{text:'one two three'}},{script:async(op,source,input)=>{seen.push([op,source,input]);return JSON.stringify({words:JSON.parse(input).text.split(' ').length})}})
 assert.deepEqual(seen,[['Python',tool.runs.source,'{"text":"one two three"}']])
 assert.equal(result.words,3)
 await assert.rejects(createWorkflow(graph).tryTool(n,{args:{text:'a'}},{}),/needs Studio on your computer/)
})

test('autonomous agents see code tools and run them through the same hook',async()=>{
 const block={id:2,type:'tool',value:'Plugin',name:tool.name,plugin:createWorkflow.toolManifest(tool)}
 const w=createWorkflow({nodes:[],edges:[]})
 const entry=w.agentToolCatalog([block]).find(t=>t.name==='Word count')
 assert.ok(entry)
 const result=await w.runAgentTool(entry,{text:'a b'},{script:async()=>'{"words":2}'})
 assert.equal(result.answer,'{"words":2}')
})

test('the sandbox runs a code tool when the function runtimes are installed',async t=>{
 const runtime=require('../backend/functions.cjs')
 if(!runtime.ready())return t.skip('function runtimes are not installed')
 const n={id:2,type:'tool',value:'Plugin',name:tool.name,plugin:createWorkflow.toolManifest(tool)}
 const w=createWorkflow({nodes:[{id:1,type:'input',name:'Question'},n],edges:[[1,2]]})
 const result=await w.tryTool(n,{args:{text:'sandboxed code tools work'}},{script:runtime.run})
 assert.equal(result.words,4)
})
