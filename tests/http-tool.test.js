const test=require('node:test')
const assert=require('node:assert/strict')
const http=require('node:http')
const {httpTool,deploymentSpec,runConversation}=require('../web/runtime/remote')
const createWorkflow=require('../web/runtime/engine')

let server,base,last
test.before(async()=>{
  server=http.createServer((req,res)=>{
    let body='';req.on('data',c=>body+=c);req.on('end',()=>{
      last={method:req.method,url:req.url,headers:req.headers,body}
      if(req.url.startsWith('/fail')){res.writeHead(500);return res.end('secret upstream detail')}
      if(req.url.startsWith('/big')){res.writeHead(200);return res.end('x'.repeat(250000))}
      res.writeHead(200,{'Content-Type':'application/json'})
      res.end(JSON.stringify({data:{status:'Shipped',items:[1,2]},echo:body}))
    })
  })
  await new Promise(r=>server.listen(0,'127.0.0.1',r))
  base='http://127.0.0.1:'+server.address().port
})
test.after(()=>server.close())
const env={STUDIO_HTTP_HOSTS:'127.0.0.1',STUDIO_HTTP_KEY_CRM:'token-1'}
const signal=()=>AbortSignal.timeout(5000)

test('GET fills the address, sends the server credential and extracts a field',async()=>{
  const result=await httpTool(env,{name:'Orders',url:base+'/orders?q={{input}}',field:'data.status',credential:'crm'},'A&B 7',signal())
  assert.deepEqual(result,{answer:'Shipped',value:'Shipped',status:'200'})
  assert.equal(last.method,'GET')
  assert.equal(last.url,'/orders?q=A%26B%207')
  assert.equal(last.headers.authorization,'Bearer token-1')
  const raw=await httpTool({...env,STUDIO_HTTP_HEADER_CRM:'X-Api-Key'},{name:'Orders',url:base+'/o',field:'data.items',credential:'CRM'},'x',signal())
  assert.equal(raw.value,'[1,2]')
  assert.equal(last.headers['x-api-key'],'token-1')
  assert.equal(last.headers.authorization,undefined)
})

test('POST escapes the input inside the JSON body',async()=>{
  await httpTool(env,{name:'Ticket',method:'POST',url:base+'/tickets',body:'{"text":"{{input}}"}'},'He said "hi"\nbye',signal())
  assert.equal(last.method,'POST')
  assert.deepEqual(JSON.parse(last.body),{text:'He said "hi"\nbye'})
  await assert.rejects(httpTool(env,{name:'Ticket',method:'POST',url:base+'/t',body:'{bad'},'x',signal()),/valid JSON/)
})

test('hosts, schemes and credentials come only from server settings',async()=>{
  await assert.rejects(httpTool({},{name:'A',url:base+'/a'},'x',signal()),/STUDIO_HTTP_HOSTS/)
  await assert.rejects(httpTool({STUDIO_HTTP_HOSTS:'api.example.com'},{name:'A',url:base+'/a'},'x',signal()),/not an approved API host/)
  await assert.rejects(httpTool({STUDIO_HTTP_HOSTS:'example.org'},{name:'A',url:'http://example.org/a'},'x',signal()),/HTTPS/)
  await assert.rejects(httpTool(env,{name:'A',url:base+'/a',credential:'OTHER'},'x',signal()),/STUDIO_HTTP_KEY_OTHER/)
  await assert.rejects(httpTool({STUDIO_HTTP_HOSTS:'*.example.com'},{name:'A',url:'https://user:pw@api.example.com/'},'x',signal()),/HTTPS/)
})

test('upstream failures and oversized replies do not leak content',async()=>{
  await assert.rejects(httpTool(env,{name:'A',url:base+'/fail'},'x',signal()),e=>/HTTP 500/.test(e.message)&&!e.message.includes('secret'))
  await assert.rejects(httpTool(env,{name:'A',url:base+'/big'},'x',signal()),/200,000/)
  await assert.rejects(httpTool(env,{name:'A',url:base+'/o',field:'missing'},'x',signal()),/no field/)
})

function project(method){
  const nodes=[{id:'i',type:'input',name:'In'},{id:'a',type:'agent',name:'Agent'},{id:'t',type:'tool',name:'Orders',value:'HTTP API',url:base+'/orders?q={{input}}',field:'data.status',credential:'crm',method},{id:'o',type:'output',name:'Out'}]
  return {name:'API',nodes,edges:[['i','a'],['t','a'],['a','o']]}
}
test('POST waits for the agent\'s Approvals setting; GET deploys with its server settings',async()=>{
  assert.doesNotThrow(()=>createWorkflow(project('POST')).plan())
  // Deployed with nobody in the chat to allow it, a POST is not sent; with Full access it is.
  const post=deploymentSpec(project('POST'))
  last=null
  let reply=await runConversation({...post,threads:new Map(),pending:new Map()},{message:'order 7'},signal(),async()=>'unused',env)
  assert.equal(last,null)
  assert.match(reply.answer,/^Orders was not run: it changes data, and nobody was there to allow it\./)
  const open=project('POST');open.nodes.find(n=>n.id==='a').approvals='Full access'
  reply=await runConversation({...deploymentSpec(open),threads:new Map(),pending:new Map()},{message:'order 7'},signal(),async()=>'unused',env)
  assert.equal(last.method,'POST')
  assert.equal(reply.answer,'Shipped')
  const spec=deploymentSpec(project('GET'))
  assert.deepEqual(spec.requirements.sort(),['STUDIO_HTTP_HOSTS','STUDIO_HTTP_KEY_CRM'])
  assert.equal(spec.project.nodes.find(n=>n.id==='t').url,base+'/orders?q={{input}}')
  reply=await runConversation({...spec,threads:new Map(),pending:new Map()},{message:'order 42'},signal(),async()=>'unused',env)
  assert.equal(reply.answer,'Shipped')
  assert.equal(last.url,'/orders?q=order%2042')
  assert.throws(()=>createWorkflow({...project('GET'),offline:true}).plan(),/Local-only/)
})
