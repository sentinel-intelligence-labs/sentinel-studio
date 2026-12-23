const test=require('node:test')
const assert=require('node:assert/strict')
const createWorkflow=require('../web/runtime/engine')
const {httpTool}=require('../web/runtime/remote')
const api=require('node:vm').runInNewContext(require('node:fs').readFileSync(require.resolve('../web/automation.js'),'utf8')+'\n;({apiOperations,apiManifest,betterSkill})',{crypto,URL,createWorkflow})
const entry=()=>api.apiOperations({openapi:'3.1.0',paths:{'/items/{item}':{get:{summary:'Item details',parameters:[{in:'path',name:'item',schema:{type:'string'}},{in:'query',name:'format',schema:{type:'string'}}]}}}})[0]
const config={name:'Item',description:'Find one item',base:'https://example.com',optional:[],pick:'data.name'}
test('generated tools use named inputs, approved hosts and a response field',async t=>{
 const plugin=api.apiManifest(entry(),config)
 assert.deepEqual(plugin.inputs.required,['item'])
 const w=createWorkflow({nodes:[],edges:[]})
 const run=hosts=>w.tryTool({value:'Plugin',plugin},{args:{item:'a/b'}},{http:(tool,values,signal)=>httpTool({STUDIO_HTTP_HOSTS:hosts},tool,values,signal)})
 await assert.rejects(run('other.example.com'),/approved/)
 t.mock.method(global,'fetch',async url=>{
   assert.equal(String(url),'https://example.com/items/a%2Fb')
   return Response.json({data:{name:'A'}})
 })
 assert.equal((await run('example.com')).answer,'A')
 global.fetch.mock.mockImplementation(async()=>new Response('Error',{status:503}))
 await assert.rejects(run('example.com'),/503/)
})
test('API wizard rejects unresolved fields and unsupported operations and preserves write approvals',()=>{
 assert.throws(()=>api.apiManifest(entry(),{...config,base:'https://user:key@example.com'}),/HTTPS/)
 assert.throws(()=>api.apiManifest({...entry(),fields:[]},config),/unresolved/)
 assert.throws(()=>api.apiOperations({openapi:'3.0',paths:{'/item':{delete:{}}}}),/GET or POST/)
 const [op]=api.apiOperations({openapi:'3.0.3',paths:{'/notes':{post:{requestBody:{content:{'application/json':{schema:{$ref:'#/components/schemas/Note'}}}}}}},components:{schemas:{Note:{properties:{title:{type:'string'}},required:['title']}}}})
 const m=api.apiManifest(op,config)
 assert.equal(m.effects,'write')
 assert.equal(m.runs.body,'{"title":"{{title}}"}')
})
test('automatic skill revisions require strict improvement, no regressions and complete runs',()=>{
 const P={status:'Pass'},F={status:'Fail'}
 assert.ok(api.betterSkill([P,F],[P,P]))
 for(const after of [[P,F],[F,P],[P,{status:'Error'}],[P,{...P,draft:true}],[P]])assert.equal(api.betterSkill([P,F],after),false)
 assert.equal(api.betterSkill([P,F,F,F],[F,P,P,P]),false)
})
