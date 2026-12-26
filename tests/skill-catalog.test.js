const test=require('node:test')
const assert=require('node:assert/strict')
const createWorkflow=require('../web/runtime/engine')

// An agent with three skills. Long skills (more than 6,000 characters together) go through the catalog first.
function project(size=3000){
  const long=text=>(text+' ').repeat(Math.ceil(size/(text.length+1))).trim()
  const nodes=[{id:'i',type:'input',name:'In'},{id:'a',type:'agent',name:'Writer',model:'gpt-4.1-mini'},
    {id:'s1',type:'skill',name:'House style',value:'Markdown instructions',description:'British spelling and short sentences for every reply',guide:long('Write in British English.')},
    {id:'s2',type:'skill',name:'Invoice check',value:'Markdown instructions',guide:'# Check invoices against orders\n'+long('Compare each invoice line.')},
    {id:'s3',type:'skill',name:'Legal review',value:'Markdown instructions',description:'Contract clauses and liability',guide:long('Flag unlimited liability.')},
    {id:'o',type:'output',name:'Out'}]
  return {name:'Writer',nodes,edges:[['i','a'],['s1','a'],['s2','a'],['s3','a'],['a','o']]}
}
async function run(p,message,reply){
  const seen=[]
  const it=createWorkflow(p).execute(message,new Map(),{signal:AbortSignal.timeout(5000),generate:async r=>{seen.push(r);return reply(r,seen.length)}})
  const {value}=await it.next()
  return {seen,value}
}

test('long skills: the model sees a catalog of summaries, and only the skill it asks for is read in full',async()=>{
  const {seen,value}=await run(project(),'Check this invoice',r=>r.tools?JSON.stringify({calls:[{tool:1,query:'Invoice check',args:{name:'Invoice check'}}]}):'Checked.')
  assert.equal(value.answer,'Checked.')
  assert.equal(seen.length,2)
  const [pick,answer]=seen
  // The catalog lists names and descriptions (or a skill's first line), never the instructions themselves.
  assert.match(pick.instructions,/Only their summaries are listed here/)
  assert.match(pick.instructions,/- House style: British spelling and short sentences/)
  assert.match(pick.instructions,/- Invoice check: Check invoices against orders/)
  assert.doesNotMatch(pick.instructions,/Compare each invoice line|Write in British English/)
  assert.deepEqual(pick.tools[0].schema.properties.name.enum,['House style','Invoice check','Legal review'])
  assert.equal(pick.history.length,0)
  assert.match(answer.instructions,/Compare each invoice line/)
  assert.doesNotMatch(answer.instructions,/Write in British English|Flag unlimited liability/)
})

test('models without native tools answer the catalog in JSON, and asking for nothing reads nothing',async()=>{
  const {seen}=await run(project(),'Hello',r=>r.tools?'{"skills":[]}':'Hi.')
  assert.equal(seen.length,2)
  assert.doesNotMatch(seen[1].instructions,/Compare each invoice line|Write in British English|Flag unlimited liability/)
  const named=await run(project(),'Review the liability clause',r=>r.tools?'{"skills":["Legal review","Unknown"]}':'Done.')
  assert.match(named.seen[1].instructions,/Flag unlimited liability/)
  assert.doesNotMatch(named.seen[1].instructions,/Compare each invoice line/)
})

test('a reply that is not a decision falls back to the skill that best matches the message',async()=>{
  const {seen}=await run(project(),'Review the contract clauses for liability',r=>r.tools?'I would use the legal skill':'Done.')
  assert.match(seen[1].instructions,/Flag unlimited liability/)
  assert.doesNotMatch(seen[1].instructions,/Write in British English/)
})

test('short skills go in whole, without the extra request',async()=>{
  const {seen}=await run(project(400),'Check this invoice',()=>'Checked.')
  assert.equal(seen.length,1)
  assert.match(seen[0].instructions,/Write in British English/)
  assert.match(seen[0].instructions,/Compare each invoice line/)
  assert.match(seen[0].instructions,/Flag unlimited liability/)
})

test('each message chooses again: a skill read for one message is not kept for the next',async()=>{
  const flow=createWorkflow(project())
  const seen=[]
  let pick='Invoice check'
  const generate=async r=>{seen.push(r);return r.tools?JSON.stringify({skills:pick?[pick]:[]}):'ok'}
  await flow.execute('Check this invoice',new Map(),{signal:AbortSignal.timeout(5000),generate}).next()
  pick=''
  await flow.execute('Thanks',new Map(),{signal:AbortSignal.timeout(5000),generate}).next()
  assert.match(seen[1].instructions,/Compare each invoice line/)
  assert.doesNotMatch(seen[3].instructions,/Compare each invoice line/)
})
