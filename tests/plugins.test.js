// Tool plugins: the manifest format, the MCP tool factory, agents using plugins, and deployment.
const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),http=require('node:http')
const createWorkflow=require('../web/runtime/engine')
const {deploymentSpec,mcpRequest}=require('../web/runtime/remote')
const {keyStore}=require('../backend/keys')
const {connections}=require('../backend/connections')

const signal=new AbortController().signal
const orders={sentinelTool:1,id:'acme.orders',name:'Order lookup',version:'2.1',description:'Finds a customer’s orders by customer ID.',
  inputs:{type:'object',properties:{customer:{type:'string',description:'Customer ID such as C-7'},limit:{type:'integer',description:'Most orders to return'}},required:['customer']},
  fields:['count'],runs:{kind:'mcp',server:'shop',tool:'find_orders'}}
// An agent wired to one plugin, with optional extra nodes before the agent.
function project(plugin,agent={},before=[]){
  const nodes=[{id:'i',type:'input'},...before,{id:'a',type:'agent',name:'Desk',model:'claude:claude-haiku-5-5',...agent},{id:'t',type:'tool',value:'Plugin',name:plugin.name,plugin},{id:'o',type:'output'}]
  const chain=['i',...before.map(n=>n.id),'a']
  return {name:'Shop',nodes,edges:[...chain.slice(1).map((id,i)=>[chain[i],id]),['t','a'],['a','o']]}
}

test('tool manifests are checked and normalised, and code runs only as a sandboxed code tool',()=>{
  const m=createWorkflow.toolManifest(orders)
  assert.equal(m.runs.server,'SHOP')
  assert.equal(m.effects,'read')
  assert.deepEqual(m.inputs.required,['customer'])
  const bad=(change,pattern)=>assert.throws(()=>createWorkflow.toolManifest({...orders,...change}),pattern)
  bad({sentinelTool:2},/not a Sentinel tool/)
  bad({id:'Acme Orders'},/lower-case/)
  bad({id:'sentinel.orders'},/reserved/)
  bad({description:''},/when to use/)
  bad({effects:'maybe'},/read or write/)
  bad({runs:{kind:'script',source:'process.exit()'}},/mcp, http, sql, connector, steps or code/)
  bad({runs:{kind:'steps',steps:[{op:'Python',a:'print(1)'}]}},/cannot contain Python/)
  bad({inputs:{type:'object',properties:{filter:{type:'object'}}}},/Nested objects/)
  bad({runs:{kind:'http',url:'https://api.acme.com/orders/{{order}}'}},/\{\{order\}\} is not one of the inputs/)
  // A POST can change data, whatever the file says.
  assert.equal(createWorkflow.toolManifest({...orders,effects:'read',runs:{kind:'http',method:'POST',url:'https://api.acme.com/orders',body:'{"customer":"{{customer}}"}'}}).effects,'write')
  // Unknown keys are dropped.
  assert.equal(createWorkflow.toolManifest({...orders,script:'x'}).script,undefined)
})

test('every Studio tool is described in the same plugin format',()=>{
  const tools=createWorkflow({nodes:[],edges:[]}).firstPartyTools()
  assert.ok(tools.length>=13)
  for(const m of tools){
    assert.equal(m.sentinelTool,1)
    assert.match(m.id,/^sentinel\./)
    assert.equal(m.runs.kind,'builtin')
    assert.ok(m.description&&m.inputs.type==='object')
  }
  for(const name of ['Calculator','Currency','Weather','Wikipedia','Web research','Paper search'])assert.ok(tools.some(m=>m.name===name),name)
})

test('tool arguments are converted to their declared types',()=>{
  const inputs=createWorkflow.toolSchema({properties:{n:{type:'integer'},tags:{type:'array',items:{type:'string'}},open:{type:'boolean'},size:{type:'string',enum:['S','M']}},required:['n']})
  assert.deepEqual(createWorkflow.toolArgs(inputs,{n:'1,200',tags:'a, b',open:'yes',size:'M'}),{n:1200,tags:['a','b'],open:true,size:'M'})
  assert.throws(()=>createWorkflow.toolArgs(inputs,{n:'2.5'}),/whole number/)
  assert.throws(()=>createWorkflow.toolArgs(inputs,{n:1,size:'XL'}),/one of: S, M/)
  assert.throws(()=>createWorkflow.toolArgs(inputs,{}),/needs n/)
})

test('MCP tools become manifests, and tools not marked read-only count as writes',()=>{
  const read=createWorkflow.fromMcp('github',{name:'search_issues',title:'Search issues',description:'Search issues in a repository',
    inputSchema:{type:'object',properties:{q:{type:'string'},limit:{type:['integer','null']}},required:['q']},annotations:{readOnlyHint:true}})
  assert.equal(read.id,'mcp.github.search_issues')
  assert.equal(read.name,'Search issues')
  assert.equal(read.effects,'read')
  assert.equal(read.inputs.properties.limit.type,'integer')
  assert.deepEqual(read.runs,{kind:'mcp',server:'GITHUB',tool:'search_issues'})
  assert.equal(createWorkflow.fromMcp('github',{name:'create_issue',inputSchema:{type:'object',properties:{title:{type:'string'}}}}).effects,'write')
  assert.throws(()=>createWorkflow.fromMcp('github',{name:'nested',inputSchema:{type:'object',properties:{filter:{type:'object'}}}}),/Nested/)
})

test('an agent in a tool loop gets the plugin’s schema and fills its typed inputs',async()=>{
  const calls=[]
  let turn=0
  const generate=async r=>{
    turn++
    if(turn===1){
      assert.match(r.tools[0].description,/^Order lookup · Finds a customer’s orders.*args: customer, limit \(optional\)/)
      assert.deepEqual(r.tools[0].schema.required,['customer'])
      assert.equal(r.tools[0].schema.properties.limit.type,'integer')
      return JSON.stringify({calls:[{tool:1,query:'C-7',args:{customer:'C-7',limit:'3'}}]})
    }
    if(turn===2)return '{"calls":[]}'
    assert.match(r.passages,/2 open orders/)
    return 'C-7 has 2 open orders.'
  }
  const mcp=async(name,args)=>{calls.push([name,args]);return {answer:'2 open orders',data:{count:2}}}
  const w=createWorkflow(project(orders,{toolMode:'Automatic',calls:'3'}))
  w.plan()
  const {value}=await w.execute('How many orders does C-7 have?',new Map(),{signal,generate,mcp,activity:()=>{}}).next()
  assert.match(value.answer,/C-7 has 2 open orders/)
  assert.deepEqual(calls,[[{server:'SHOP',tool:'find_orders',write:false},{customer:'C-7',limit:3}]])
})

test('with fixed selection the model prepares the plugin’s inputs from the message',async()=>{
  const requests=[]
  const generate=async r=>{
    requests.push(r)
    if(r.json?.name==='tool_inputs'){
      assert.deepEqual(Object.keys(r.json.schema.properties.tool1.properties),['customer','limit'])
      assert.match(r.instructions,/tool Order lookup: Finds/)
      return JSON.stringify({tool1:{customer:'C-9',limit:''}})
    }
    return 'Found them.'
  }
  const got=[]
  const w=createWorkflow(project(orders))
  await w.execute('Orders for customer C-9 please',new Map(),{signal,generate,mcp:async(n,a)=>{got.push(a);return {answer:'1 order'}}}).next()
  assert.deepEqual(got,[{customer:'C-9'}])
})

test('declared output fields come from structured MCP results and JSON replies',async()=>{
  const w=createWorkflow({nodes:[],edges:[]})
  const mcp=async()=>({answer:'2 orders',data:{count:2,items:['a']}})
  assert.deepEqual(await w.tryTool({value:'Plugin',plugin:{...orders,fields:['count','items']}},{args:{customer:'C-1'}},{mcp}),{count:2,items:'["a"]',answer:'2 orders'})
  const api={...orders,fields:['numFound'],runs:{kind:'http',url:'https://api.acme.com/s?q={{customer}}'}}
  assert.deepEqual(await w.tryTool({value:'Plugin',plugin:api},{args:{customer:'x'}},{http:async()=>({answer:'{"numFound":7,"docs":[]}'})}),{numFound:7,answer:'{"numFound":7,"docs":[]}'})
})

test('without a model, a one-input plugin gets the message; several inputs need a model',async()=>{
  const steps={sentinelTool:1,id:'acme.shout',name:'Shout',description:'Upper-cases text.',inputs:{type:'object',properties:{text:{type:'string'}},required:['text']},runs:{kind:'steps',steps:[{op:'Uppercase'}]}}
  const local=createWorkflow({...project(steps,{model:''}),offline:true})
  local.plan()
  const {value}=await local.execute('quiet please',new Map(),{signal}).next()
  assert.match(value.answer,/QUIET PLEASE/)
  const two={...orders,inputs:{...orders.inputs,required:['customer','limit']}}
  assert.throws(()=>createWorkflow(project(two,{model:''})).plan(),/several inputs\. Choose an AI model/)
})

test('plugins that can change data plan without a Human approval step, and local-only mode blocks network tools',()=>{
  const write={...orders,id:'acme.refund',name:'Refund',effects:'write',runs:{kind:'mcp',server:'shop',tool:'refund'}}
  createWorkflow(project(write)).plan()
  createWorkflow(project(write,{toolMode:'Automatic'})).plan()
  createWorkflow(project(write,{},[{id:'r',type:'approval',name:'Review'}])).plan()
  assert.throws(()=>createWorkflow({...project(orders,{model:''}),offline:true}).plan(),/Local-only mode blocks Order lookup/)
  assert.throws(()=>createWorkflow(project(orders,{noOnline:true})).plan(),/blocks online tools/)
  assert.throws(()=>createWorkflow(project({...orders,runs:{kind:'shell'}})).plan(),/^Error: Order lookup · Set runs.kind/)
})

test('deployments carry the checked manifest and name the MCP server and API settings they need',()=>{
  const api={...orders,id:'acme.stock',name:'Stock',runs:{kind:'http',url:'https://api.acme.com/stock?sku={{customer}}',credential:'acme'}}
  const p=project(orders)
  p.nodes.push({id:'t2',type:'tool',value:'Plugin',name:'Stock',plugin:{...api,private:'x'}})
  p.edges.push(['t2','a'])
  const {project:out,requirements}=deploymentSpec(p)
  const nodes=out.nodes.filter(n=>n.value==='Plugin')
  assert.equal(nodes.length,2)
  assert.equal(nodes[1].plugin.private,undefined)
  assert.deepEqual(requirements.filter(r=>/MCP|HTTP/.test(r)).sort(),['STUDIO_HTTP_HOSTS','STUDIO_HTTP_KEY_ACME','STUDIO_MCP_SERVER_SHOP_URL'])
  assert.throws(()=>deploymentSpec(project({...orders,id:'BAD ID'})),/Order lookup · .*lower-case/)
})

// A small MCP server over Streamable HTTP with one read-only tool, one unannotated tool and one that fails.
async function mcpServer(t){
  const received=[]
  const server=http.createServer(async(req,res)=>{
    if(req.method==='DELETE'){res.writeHead(204);return res.end()}
    let data=''
    for await(const chunk of req)data+=chunk
    const {id,method,params}=JSON.parse(data)
    if(method==='notifications/initialized'){res.writeHead(202);return res.end()}
    received.push({method,params,auth:req.headers.authorization})
    const result=method==='initialize'?{protocolVersion:params.protocolVersion,capabilities:{tools:{}}}:
      method==='tools/list'?{tools:[
        {name:'find_orders',description:'Finds orders',inputSchema:{type:'object',properties:{customer:{type:'string'}},required:['customer']},annotations:{readOnlyHint:true}},
        {name:'refund',description:'Refunds an order',inputSchema:{type:'object',properties:{order:{type:'string'}}}},
        {name:'broken',inputSchema:{type:'object'},annotations:{readOnlyHint:true}}]}:
      params.name==='broken'?{isError:true,content:[{type:'text',text:'Customer not found'}]}:
      {content:[{type:'text',text:params.name+' done for '+JSON.stringify(params.arguments)}],structuredContent:{count:2}}
    res.setHeader('Content-Type','application/json')
    res.end(JSON.stringify({jsonrpc:'2.0',id,result}))
  })
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
  t.after(()=>server.close())
  return {url:'http://127.0.0.1:'+server.address().port,received}
}

test('named MCP servers list their tools for import and run them with live read-only checks',async t=>{
  const {url,received}=await mcpServer(t)
  const env={STUDIO_MCP_SERVER_SHOP_URL:url,STUDIO_MCP_SERVER_SHOP_TOKEN:'tok',STUDIO_MCP_URL:url}
  assert.deepEqual((await mcpRequest(env,{servers:true},null,signal)).servers,['DEFAULT','SHOP'])
  const listed=await mcpRequest(env,{server:'shop',list:true},null,signal)
  assert.deepEqual(listed.tools.map(t=>t.name),['find_orders','refund','broken'])
  assert.equal(received.at(-1).auth,'Bearer tok')
  const imported=listed.tools.map(t=>createWorkflow.fromMcp(listed.server,t))
  assert.deepEqual(imported.map(m=>m.effects),['read','write','read'])
  const ran=await mcpRequest(env,{server:'SHOP',tool:'find_orders',write:false},{customer:'C-1'},signal)
  assert.equal(ran.answer,'find_orders done for {"customer":"C-1"}')
  assert.deepEqual(ran.data,{count:2})
  // The server's own annotations decide, whatever the manifest says.
  await assert.rejects(mcpRequest(env,{server:'SHOP',tool:'refund',write:false},{order:'7'},signal),/can change data/)
  assert.match((await mcpRequest(env,{server:'SHOP',tool:'refund',write:true},{order:'7'},signal)).answer,/refund done/)
  await assert.rejects(mcpRequest(env,{server:'SHOP',tool:'broken'},{},signal),/broken reported an error: Customer not found/)
  await assert.rejects(mcpRequest(env,{server:'SHOP',tool:'missing'},{},signal),/not available on SHOP/)
  await assert.rejects(mcpRequest(env,{server:'OTHER',tool:'x'},{},signal),/STUDIO_MCP_SERVER_OTHER_URL/)
  // An administrator can limit which tools of a server are offered.
  const limited={...env,STUDIO_MCP_SERVER_SHOP_TOOLS:'find_orders'}
  assert.deepEqual((await mcpRequest(limited,{server:'SHOP',list:true},null,signal)).tools.map(t=>t.name),['find_orders'])
  await assert.rejects(mcpRequest(limited,{server:'SHOP',tool:'refund',write:true},{order:'7'},signal),/not available/)
  // The project-level DEFAULT server is the one set with STUDIO_MCP_URL.
  assert.match((await mcpRequest(env,{server:'DEFAULT',tool:'find_orders'},{customer:'C-2'},signal)).answer,/C-2/)
})

test('desktop connections keep MCP servers, with tokens in the key store',async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'studio-mcp-'))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  const keys=keyStore(dir,'win32',async(mode,values)=>values)
  const c=connections(dir,keys,{STUDIO_MCP_SERVER_CORP_URL:'https://corp.example.com/mcp'})
  await assert.rejects(c.change({action:'mcp-save',name:'shop',url:'http://shop.example.com/mcp'}),/HTTPS/)
  await assert.rejects(c.change({action:'mcp-save',name:'bad name',url:'https://x.example.com'}),/connection name/)
  await c.change({action:'mcp-save',name:'shop',url:'https://shop.example.com/mcp',token:'abc'})
  const env=c.env()
  assert.equal(env.STUDIO_MCP_SERVER_SHOP_URL,'https://shop.example.com/mcp')
  assert.equal(env.STUDIO_MCP_SERVER_SHOP_TOKEN,'abc')
  const summary=c.summary()
  assert.deepEqual(summary.mcp,[{name:'SHOP',url:'https://shop.example.com/mcp',token:true,signedIn:false}])
  assert.deepEqual(summary.serverMcp,['CORP'])
  assert.ok(!JSON.stringify(summary).includes('abc'))
  // MCP tokens are not listed as API connection secrets.
  assert.deepEqual(summary.credentials,[])
  await c.change({action:'mcp-forget',name:'SHOP'})
  assert.equal(c.env().STUDIO_MCP_SERVER_SHOP_TOKEN,undefined)
  assert.deepEqual(c.summary().mcp,[])
})

test('a packaged agent server runs tool plugins with the bundled runtime',async t=>{
  const shout={sentinelTool:1,id:'acme.shout',name:'Shout',description:'Upper-cases text.',inputs:{type:'object',properties:{text:{type:'string'}},required:['text']},runs:{kind:'steps',steps:[{op:'Uppercase'}]}}
  const files=require('./package-builder.cjs')()(deploymentSpec(project(shout,{model:''})),'http://127.0.0.1:4180')
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pkg-plugin-'))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  for(const [name,text] of Object.entries(files)){fs.mkdirSync(path.dirname(path.join(dir,name)),{recursive:true});fs.writeFileSync(path.join(dir,name),text)}
  const {createAgent}=require(path.join(dir,'runtime.cjs'))
  assert.match((await createAgent(JSON.parse(files['data/workflow.json']),{}).chat('quiet please')).answer,/QUIET PLEASE/)
})

test('an agent with many tools sees the best matches and finds the rest with Find tools',async()=>{
  const plugin=(id,name,description)=>({...orders,id:'acme.'+id,name,description,runs:{kind:'mcp',server:'shop',tool:id}})
  const many=[...Array.from({length:44},(_,i)=>plugin('t'+i,'Lookup '+i,'Looks up record kind '+i+'.')),plugin('fx','Currency converter','Converts amounts between currencies.')]
  const nodes=[{id:'i',type:'input'},{id:'a',type:'agent',name:'Desk',model:'claude:claude-haiku-5-5',toolMode:'Automatic',calls:'4'},...many.map((p,i)=>({id:'t'+i,type:'tool',value:'Plugin',name:p.name,plugin:p})),{id:'o',type:'output'}]
  const w=createWorkflow({name:'Shop',nodes,edges:[['i','a'],...many.map((p,i)=>['t'+i,'a']),['a','o']]})
  w.plan()
  const seen=[],called=[]
  const generate=async r=>{
    if(r.json?.name==='message_parts')return '{"parts":[]}'
    if(r.json?.name==='tool_calls'){
      seen.push(r.tools.map(t=>t.description.split(' · ')[0]))
      // The tool list written into the instructions is the same shortlist.
      assert.equal(r.instructions.includes('Currency converter'),r.tools.some(t=>/^Currency converter/.test(t.description)))
      const find=r.tools.find(t=>/^Find tools/.test(t.description))
      const fx=r.tools.find(t=>/^Currency converter/.test(t.description))
      if(seen.length===1)return JSON.stringify({calls:[{tool:find.id,query:'currency'}]})
      if(seen.length===2)return JSON.stringify({calls:[{tool:fx.id,query:'10 EUR',args:{customer:'10 EUR'}}]})
      return '{"calls":[]}'
    }
    return '10 EUR is 11 USD.'
  }
  const mcp=async(name)=>{called.push(name.tool);return {answer:'11 USD'}}
  const {value}=await w.execute('How much is 10 euro in dollars?',new Map(),{signal,generate,mcp,activity:()=>{}}).next()
  assert.match(value.answer,/11 USD/)
  assert.ok(seen[0].length<10&&seen[0].includes('Find tools')&&!seen[0].includes('Currency converter'))
  assert.ok(seen[1].includes('Currency converter'))
  assert.deepEqual(called,['fx'])
})
