const test=require('node:test')
const assert=require('node:assert/strict')
const {deploymentSpec}=require('../web/runtime/remote')
function sample(){
  return {
    name:'Example',apiKey:'private-field',
    nodes:[
      {id:'input',type:'input'},
      {id:'agent',type:'agent',name:'Guide',role:'Guide',instructions:'Explain',systemPrompt:'Keep it short',key:'private-field'},
      {id:'output',type:'output'},
      {id:'notes',name:'Schedule',type:'knowledge',value:'Museum hours 9 to 5'},
      {id:'unused',type:'knowledge',value:'private-field'},
      {id:'sticky',type:'note',value:'private-field'}
    ],
    edges:[['input','agent'],['agent','output'],['notes','agent']]
  }
}
test('packs only used workflow fields and runs the same retrieval as the editor',()=>{
  const {project,workflow,requirements}=deploymentSpec(sample())
  assert.equal(project.nodes.length,4)
  assert.ok(!JSON.stringify(project).includes('private-field'))
  assert.deepEqual(requirements,[])
  assert.equal(workflow.prepare(project.nodes[1],'museum',null,new Map()),'Museum hours 9 to 5 [Schedule · 1]')
})
test('locally restricted and cyclic projects cannot be deployed',()=>{
  assert.throws(()=>deploymentSpec({...sample(),offline:true}),/Local-only/)
  const cycle=sample()
  cycle.edges.push(['agent','agent'])
  assert.throws(()=>deploymentSpec(cycle),/loop/)
})
test('keeps parallel handoffs in connection order',()=>{
  const g=sample()
  g.nodes.push({id:'two',name:'Second',type:'agent'},{id:'skill',type:'skill',value:'Uppercase'})
  g.edges.push(['input','two'],['skill','two'],['two','output'])
  const {workflow,levels}=deploymentSpec(g)
  assert.deepEqual(levels.map(l=>l.length),[1,2,1])
  const second=workflow.prepare(levels[1][1],'test',null,new Map())
  const results=new Map([['two',second],['agent','One']])
  assert.equal(workflow.incoming(levels[2][0],results).input,'Guide\nOne\n\nSecond\nTEST')
})
for(const [model,setting] of [['hf:owner/id','HF_TOKEN'],['device:Qwen/sample','LOCAL_MODEL_URL'],['gpt-4.1-mini','OPENAI_API_KEY']]){
  test('identifies server requirement '+setting,()=>{
    const graph=sample()
    graph.nodes[1].model=model
    const {requirements,workflow,project}=deploymentSpec(graph)
    assert.deepEqual(requirements,[setting])
    const {request}=workflow.prepare(project.nodes[1],'museum',null,new Map())
    assert.equal(request.instructions,'Guide\nExplain\n\nMandatory rules for every reply:\nKeep it short\nCheck the answer against these rules, including its exact format, before sending.')
    assert.equal(request.model,model.replace(/^(hf|device):/,''))
  })
}

function toolProject(type,value,extra={}){
 const project=sample()
 project.nodes[3]={id:'notes',type,value,...extra}
 return project
}
test('CSV profile checks missing fields, quoted delimiters, duplicates and invalid rows',async()=>{
 const project=toolProject('tool','CSV profile')
 project.nodes[1].noOnline=true
 const {workflow,requirements}=deploymentSpec(project)
 assert.deepEqual(requirements,[])
 const run=q=>workflow.execute(q,new Map(),{signal:new AbortController().signal}).next()
 const {value}=await run('Batch,Units\n"X,A",2\nB,\n"X,A",2\nC,5')
 assert.match(value.answer,/4 rows · 2 columns · 1 duplicate row/)
 assert.match(value.answer,/Units · 1 missing · 2 distinct · min 2 · max 5 · mean 3/)
 await assert.rejects(run('A,B\nnot enough fields'),/CSV/)
})
test('new text skills run locally in deployed workflows',()=>{
 const cases=[['Unique lines',' a\nb\n a','a\nb'],['Format JSON','[1]','[\n  1\n]'],['Extract links','See https://example.org twice https://example.org','https://example.org']]
 for(const [name,input,expected] of cases){
   const {workflow,project}=deploymentSpec(toolProject('skill',name))
   assert.equal(workflow.prepare(project.nodes[1],input,null,new Map()),expected)
 }
})
test('instruction skills survive export as plain text and require a writing model',async()=>{
 const g=toolProject('skill','Markdown instructions',{guide:'Summarize in three sentences.',script:'never-export'})
 assert.throws(()=>deploymentSpec(g),/writing agent/)
 g.nodes[1].model='device:Qwen/Qwen3.5-2B'
 const {workflow,project}=deploymentSpec(g)
 assert.ok(!JSON.stringify(project).includes('never-export'))
 const {request}=workflow.prepare(project.nodes[1],'Example',null,new Map())
 assert.match(request.instructions,/Summarize in three sentences/)
 assert.equal(request.input,'Example')
})

test('MCP discovers and calls an approved single-text tool over loopback, closes sessions and blocks writes',async t=>{
 const {mcpRequest}=require('../web/runtime/remote')
 const calls=[]
 const server=require('node:http').createServer(async(req,res)=>{
   if(req.method==='DELETE'){calls.push('close');res.writeHead(204);res.end();return}
   let data=''
   for await(const chunk of req)data+=chunk
   const {id,method,params}=JSON.parse(data)
   calls.push(method)
   if(method==='notifications/initialized'){res.writeHead(202);res.end();return}
   const tool={name:'lookup',inputSchema:{type:'object',properties:{query:{type:'string'}}}}
   let result
   if(method==='initialize'){
     res.setHeader('Mcp-Session-Id','demo')
     result={protocolVersion:params.protocolVersion,capabilities:{tools:{}}}
   }else if(method==='tools/list'){
     result={tools:[tool,{...tool,name:'unlisted'},{...tool,name:'write',annotations:{readOnlyHint:false}}]}
   }else{
     assert.equal(req.headers['mcp-session-id'],'demo')
     assert.deepEqual(params,{name:'lookup',arguments:{query:'Silver'}})
     result={content:[{type:'text',text:'7 days'}]}
     res.setHeader('Content-Type','text/event-stream')
     return res.end('data: '+JSON.stringify({jsonrpc:'2.0',id,result})+'\n\n')
   }
   res.setHeader('Content-Type','application/json')
   res.end(JSON.stringify({jsonrpc:'2.0',id,result}))
 })
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
 t.after(()=>server.close())
 const env={STUDIO_MCP_URL:'http://127.0.0.1:'+server.address().port,STUDIO_MCP_TOOLS:'lookup,write'}
 const signal=new AbortController().signal
 assert.deepEqual((await mcpRequest(env,null,null,signal)).tools,[{name:'lookup',arg:'query',description:'',params:[{name:'query',type:'string',required:true,description:'query'}]}])
 await assert.rejects(mcpRequest(env,'write','test',signal),/approved/)
 const {workflow,requirements}=deploymentSpec(toolProject('tool','MCP tool',{mcpName:'lookup'}))
 assert.deepEqual(requirements,['STUDIO_MCP_URL','STUDIO_MCP_TOOLS'])
 const {value}=await workflow.execute('Silver',new Map(),{signal,mcp:(...args)=>mcpRequest(env,...args)}).next()
 assert.equal(value.answer,'7 days')
 assert.equal(calls.filter(m=>m==='tools/call').length,1)
 assert.equal(calls.filter(m=>m==='close').length,3)
})

test('MCP tools with several typed inputs get converted arguments from a tool loop',async t=>{
 const {mcpRequest}=require('../web/runtime/remote')
 const received=[]
 const server=require('node:http').createServer(async(req,res)=>{
   if(req.method==='DELETE'){res.writeHead(204);return res.end()}
   let data=''
   for await(const chunk of req)data+=chunk
   const {id,method,params}=JSON.parse(data)
   if(method==='notifications/initialized'){res.writeHead(202);return res.end()}
   const result=method==='initialize'?{protocolVersion:params.protocolVersion,capabilities:{tools:{}}}:
     method==='tools/list'?{tools:[{name:'orders',description:'Find orders',inputSchema:{type:'object',properties:{customer:{type:'string',description:'Customer ID'},limit:{type:'integer'},open:{type:'boolean'}},required:['customer']}},
       {name:'nested',inputSchema:{type:'object',properties:{filter:{type:'object'}}}}]}:
     (received.push(params.arguments),{content:[{type:'text',text:'2 orders'}]})
   res.setHeader('Content-Type','application/json')
   res.end(JSON.stringify({jsonrpc:'2.0',id,result}))
 })
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
 t.after(()=>server.close())
 const env={STUDIO_MCP_URL:'http://127.0.0.1:'+server.address().port,STUDIO_MCP_TOOLS:'orders,nested'}
 const signal=new AbortController().signal
 const {tools}=await mcpRequest(env,null,null,signal)
 assert.deepEqual(tools.map(t=>t.name),['orders'])
 assert.deepEqual(tools[0].params.map(p=>[p.name,p.type,p.required]),[['customer','string',true],['limit','integer',false],['open','boolean',false]])
 assert.equal((await mcpRequest(env,'orders',{customer:'C-9',limit:'5',open:'yes'},signal)).answer,'2 orders')
 assert.deepEqual(received.pop(),{customer:'C-9',limit:5,open:true})
 assert.equal((await mcpRequest(env,'orders','C-1',signal)).answer,'2 orders')
 assert.deepEqual(received.pop(),{customer:'C-1'})
 await assert.rejects(mcpRequest(env,'orders',{customer:'C-9',limit:'2.5'},signal),/whole number/)
 await assert.rejects(mcpRequest(env,'orders',{limit:'2'},signal),/needs customer/)
 // In a deployed workflow, the agent's tool loop fills each input.
 const project={name:'Orders',nodes:[{id:'i',type:'input'},{id:'a',type:'agent',name:'Desk',model:'claude:claude-haiku-5-5',toolMode:'Automatic'},
   {id:'t',type:'tool',value:'MCP tool',name:'orders',mcpName:'orders',params:'customer: Customer ID\nlimit: Max orders (whole number) (optional)'},{id:'o',type:'output'}],edges:[['i','a'],['t','a'],['a','o']]}
 const {workflow}=deploymentSpec(project)
 let turn=0
 const generate=async r=>{
   turn++
   if(turn===1){
     assert.match(r.tools[0].description,/args: customer, limit/)
     return JSON.stringify({calls:[{tool:1,args:{customer:'C-7',limit:'3'}}]})
   }
   return 'Customer C-7 has 2 orders.'
 }
 const {value}=await workflow.execute('How many orders for C-7?',new Map(),{signal,generate,mcp:(...args)=>mcpRequest(env,...args)}).next()
 assert.match(value.answer,/^Customer C-7 has 2 orders\./)
 assert.deepEqual(received.pop(),{customer:'C-7',limit:3})
})
