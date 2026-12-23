const test=require('node:test')
const assert=require('node:assert/strict')
const vm=require('node:vm'),fs=require('node:fs')
const createWorkflow=require('../web/runtime/engine')
const context={structuredClone,createWorkflow,models:['Local search'],modelFor:a=>a.model,withLibrary:g=>g,provider:()=> 'On device',modelId:m=>m.slice(7),
 make:(type,x,y,data)=>({id:crypto.randomUUID(),type,x,y,name:type,...data})}
vm.runInNewContext(fs.readFileSync(require.resolve('../web/designer.js'),'utf8'),context)
const catalog=[{key:'Calculator',block:{type:'tool',name:'Calculator',value:'Calculator'},description:'Math',name:'Calculator'}]
const options={goal:'Assess a proposal',model:'device:test',catalog}
const agent={name:'Reviewer',role:'Analyst',instructions:'Review cost.',resources:['Calculator'],skillName:'Audit',skillGuide:'Check quantities.'}
const base={name:'Assessment',mode:'single',approval:false,agents:[agent],tests:[{input:'Inspect',expected:'Include costs'}]}
const compile=(patch={},opts={})=>context.compileDesign(JSON.stringify({...base,...patch}),{...options,...opts})
for(const mode of ['single','sequence','parallel','delegate'])test('designer builds an executable '+mode+' workflow with optional tools and skills',async()=>{
 const agents=mode==='single'?[agent]:[agent,{...agent,name:'Second',resources:[]}]
 const {g}=compile({mode,agents})
 assert.equal(g.testCases[0].match,'AI judge')
 assert.equal(g.nodes.filter(n=>n.behavior==='Supervisor').length,Number(mode==='delegate'))
 assert.equal(g.nodes.filter(n=>n.type==='skill').length,agents.length)
 const flow=createWorkflow(g)
 const answers=[]
 const run=await flow.execute('Check',new Map(),{record:true,signal:new AbortController().signal,generate:async r=>{
   if(r.instructions.includes('Assign unique workers')){assert.equal(r.json.name,'assignments');return '{"tasks":[{"worker":1,"task":"Inspect"},{"worker":2,"task":"Check"}]}'}
   if(r.tools)return '{"calls":[]}'
   answers.push(r.instructions)
   return 'Reviewed'
 }}).next()
 if(mode==='delegate')assert.ok(answers.filter(t=>t.includes('Check quantities.')).length>=2)
 assert.ok(run.done)
 assert.match(run.value.answer,/Reviewed/)
 assert.ok(answers.some(t=>t.includes('Check quantities.')))
})
test('reject invented capabilities, mode changes, empty tests and broken JSON',()=>{
 assert.throws(()=>compile({agents:[{...agent,resources:['Imaginary connector']}]}),/Unknown resource/)
 assert.throws(()=>compile({},{mode:'parallel'}),/execution mode/)
 assert.throws(()=>compile({tests:[]}),/test input/)
 assert.throws(()=>context.compileDesign('hello',options),/execution mode/)
})
test('revision preserves original settings, connections, tests and user edits',()=>{
 const {g}=compile({approval:true})
 g.id=crypto.randomUUID()
 g.budget={models:9}
 const old=structuredClone(g)
 const {g:copy}=compile({agents:[{index:1,instructions:'Check twice',resources:[]}]},{source:g})
 assert.deepEqual(structuredClone(g),old)
 assert.equal(copy.id,undefined)
 assert.deepEqual(copy.budget,g.budget)
 assert.deepEqual(copy.edges,old.edges)
 assert.equal(copy.nodes.find(n=>n.type==='agent').instructions,'Check twice')
 assert.equal(copy.testCases.length,2)
 assert.ok(copy.nodes.some(n=>n.type==='approval'))
})
test('planner sees descriptions but no saved document or skill content',()=>{
 const resource={...catalog[0],block:{type:'knowledge',value:'private text'}}
 const request=context.designRequest('Check','device:test',[resource],'single')
 assert.doesNotMatch(JSON.stringify(request),/private text/)
})
