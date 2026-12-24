// Repeat for each item and If it fails: a step that runs once per item, tries again, and stops or carries on.
const test=require('node:test')
const assert=require('node:assert/strict')
const createWorkflow=require('../web/runtime/engine')
const remote=require('../web/runtime/remote')

createWorkflow.retryDelay=1
const signal=new AbortController().signal
function flow(middle,after=[]){
  return {name:'Batch',nodes:[{id:'i',type:'input',name:'In'},...middle,...after,{id:'o',type:'output',name:'Out'}],
    edges:[['i',middle[0].id],...(after.length?after.map(n=>[middle[0].id,n.id]).concat(after.map(n=>[n.id,'o'])):[[middle[0].id,'o']])]}
}
async function run(project,question,hooks={}){
  const w=createWorkflow(project)
  w.plan()
  const activity=[]
  const {value}=await w.execute(question,new Map(),{signal,activity:(n,text)=>activity.push(text),...hooks}).next()
  return {...value,activity}
}
const agent=extra=>({id:'a',type:'agent',name:'Writer',model:'claude:claude-haiku-5-5',instructions:'Answer.',...extra})

test('a function step runs once for each line, and once for each element of a JSON list',async()=>{
  const upper={id:'f',type:'function',name:'Shout',steps:[{op:'Uppercase'}],each:true}
  let r=await run(flow([upper]),'apple\n\n banana \ncherry')
  assert.equal(r.answer,'## 1. apple\n\nAPPLE\n\n## 2. banana\n\nBANANA\n\n## 3. cherry\n\nCHERRY')
  assert.ok(r.activity.includes('Item 3 of 3'))
  r=await run(flow([upper]),'["one",{"name":"two"}]')
  assert.match(r.answer,/## 1\. one\n\nONE\n\n## 2\. \{"name":"two"\}\n\n\{"NAME":"TWO"\}/)
  // Without items the step says so, and more items than the limit stop the run with a clear message.
  r=await run(flow([{...upper,steps:[{op:'Trim'}]}]),'   ')
  await assert.rejects(run(flow([{...upper,eachLimit:2}]),'a\nb\nc'),/received 3 items and runs on at most 2/)
})

test('items run a few at a time, keep their order, and come back as a list a later step can read',async()=>{
  let active=0,most=0
  const generate=async r=>{active++;most=Math.max(most,active);await new Promise(res=>setTimeout(res,20+Math.random()*20));active--;return 'Reply to '+r.input}
  const next={id:'b',type:'function',name:'Count',steps:[{op:'Template',a:'{{input}}'}],bindings:[{from:'a',field:'items',label:'Items'}]}
  const project=flow([agent({each:true,eachParallel:2})],[next])
  project.edges=[['i','a'],['a','b'],['b','o']]
  const r=await run(project,'one\ntwo\nthree\nfour\nfive',{generate})
  assert.equal(most,2)
  assert.deepEqual(JSON.parse(r.answer),['Reply to one','Reply to two','Reply to three','Reply to four','Reply to five'])
})

test('agents with structured output return one object per item',async()=>{
  const generate=async r=>JSON.stringify({city:r.input.toUpperCase(),size:r.input.length})
  const a=agent({each:true,output:'JSON',schema:'city: The city\nsize (number): Letters'})
  const r=await run(flow([a]),'oslo\nbergen',{generate})
  assert.deepEqual(JSON.parse(r.answer),[{city:'OSLO',size:4},{city:'BERGEN',size:6}])
})

test('a failing step is tried again, then stops the run or carries on with the error',async()=>{
  let calls=0
  const flaky=fails=>async()=>{if(++calls<=fails)throw Error('Server error 500');return 'Fine'}
  let r=await run(flow([agent({retries:2})]),'Hi',{generate:flaky(2)})
  assert.equal(r.answer,'Fine')
  assert.equal(calls,3)
  assert.ok(r.activity.some(t=>/^Trying again \(2 of 2\)/.test(t)))
  calls=0
  await assert.rejects(run(flow([agent({retries:1})]),'Hi',{generate:flaky(5)}),/Server error 500/)
  assert.equal(calls,2)
  // Continue: the step answers with the error, and a Decision routes on failed.
  const decision={id:'d',type:'decision',name:'Check',routeField:'failed',rules:[{target:'ok',topic:'no'},{target:'bad',topic:'yes'}]}
  const ok={id:'ok',type:'function',name:'Done',steps:[{op:'Template',a:'Sent: {{input}}'}]}
  const bad={id:'bad',type:'function',name:'Report',steps:[{op:'Template',a:'Problem: {{input}}'}]}
  const project={name:'Route',nodes:[{id:'i',type:'input',name:'In'},agent({onError:'Continue'}),decision,ok,bad,{id:'o',type:'output',name:'Out'}],
    edges:[['i','a'],['a','d'],['d','ok'],['d','bad'],['ok','o'],['bad','o']]}
  calls=0
  r=await run(project,'Hi',{generate:flaky(9)})
  assert.equal(r.answer,'Problem: Writer failed: Server error 500')
  r=await run(project,'Hi',{generate:async()=>'All good'})
  assert.equal(r.answer,'Sent: All good')
})

test('with Continue, one failed item does not stop the others',async()=>{
  const generate=async r=>{if(r.input==='bad')throw Error('Cannot read bad');return 'Read '+r.input}
  const r=await run(flow([agent({each:true,onError:'Continue'})]),'good\nbad\nfine',{generate})
  assert.match(r.answer,/## 1\. good\n\nRead good\n\n## 2\. bad\n\nWriter failed: Cannot read bad\n\n## 3\. fine\n\nRead fine/)
  // Without it, the first failed item stops the run.
  await assert.rejects(run(flow([agent({each:true})]),'good\nbad\nfine',{generate}),/Cannot read bad/)
})

test('the settings are checked, offered as fields, and travel with deployments',()=>{
  const plan=extra=>createWorkflow(flow([agent(extra)])).plan()
  assert.throws(()=>plan({eachLimit:900}),/1 to 500 items/)
  assert.throws(()=>plan({eachParallel:0}),/1 to 10 items at a time/)
  assert.throws(()=>plan({retries:4}),/0 to 3 more tries/)
  assert.throws(()=>plan({onError:'Ignore'}),/what happens when Writer fails/)
  const pick={name:'Pick',nodes:[{id:'i',type:'input',name:'In'},agent(),{id:'d',type:'decision',name:'Pick',each:true,rules:[{target:'o',topic:'x'},{target:'p',topic:'*'}]},{id:'p',type:'function',name:'Other',steps:[{op:'Trim'}]},{id:'o',type:'output',name:'Out'}],
    edges:[['i','a'],['a','d'],['d','o'],['d','p'],['p','o']]}
  assert.throws(()=>createWorkflow(pick).plan(),/apply to agents and function steps/)
  const project=flow([agent({each:true,eachLimit:20,eachParallel:4,retries:2,onError:'Continue'})])
  const item=remote.deploymentSpec(project).project.nodes.find(n=>n.id==='a')
  assert.deepEqual([item.each,item.eachLimit,item.eachParallel,item.retries,item.onError],[true,'20','4','2','Continue'])
  createWorkflow(remote.deploymentSpec(project).project).plan()
})
