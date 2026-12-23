const test=require('node:test')
const assert=require('node:assert/strict')
const flow=require('../web/runtime/engine')({nodes:[],edges:[]})
const filler=n=>Array.from({length:n},(_,i)=>'Section '+i+' describes general company background and history in detail.').join(' ')

test('a long PDF page is split into bounded passages that keep the page in the citation',()=>{
  const page='handbook.pdf · p. 7\n'+filler(30)+' Employees accrue 25 vacation days per year and request leave in the staff portal. '+filler(30)
  const [best,...rest]=flow.retrieve([{type:'knowledge',name:'Handbook',value:page}],'How many vacation days do employees get?')
  assert.match(best.text,/25 vacation days/)
  assert.ok(best.text.length<=1000)
  assert.match(best.source,/^Handbook · p\. 7 · \d+$/)
  assert.ok(rest.every(p=>p.text.length<=1000))
})

test('markdown headings label the passages beneath them',()=>{
  const notes='# Returns\n\nItems can be returned within 30 days.\n\n# Shipping\n\nOrders ship in 2 days.'
  const [hit]=flow.retrieve([{type:'knowledge',name:'FAQ',value:notes}],'When do orders ship?')
  assert.equal(hit.text,'Orders ship in 2 days.')
  assert.match(hit.source,/^FAQ · Shipping · \d+$/)
})

test('rare specific terms outrank common words across many passages',()=>{
  const notes=Array.from({length:40},(_,i)=>'Policy '+i+': customers should contact support about their order.').join('\n\n')+'\n\nPolicy 99: damaged parcels are replaced free of charge when reported with a photo.'
  const [hit]=flow.retrieve([{type:'knowledge',name:'Policies',value:notes}],'My parcel arrived damaged, what should I do?')
  assert.match(hit.text,/damaged parcels/)
})

test('word forms match through stemming and unrelated questions return nothing',()=>{
  const notes=[{type:'knowledge',name:'P',value:'Refunds are processed within 5 business days.\n\nOur stores open at 9.'}]
  assert.match(flow.retrieve(notes,'how long until my refund is processed')[0].text,/Refunds/)
  assert.deepEqual(flow.retrieve(notes,'quantum chromodynamics'),[])
})

test('document writer requires real citations and skips the model without evidence',async()=>{
  const {deploymentSpec}=require('../web/runtime/remote')
  const project={name:'Guide',nodes:[{id:'i',type:'input'},{id:'a',type:'agent',name:'Writer',model:'gpt-4.1-mini',requireEvidence:true},{id:'k',type:'knowledge',name:'Terms',value:'Refunds within 30 days.'},{id:'o',type:'output'}],edges:[['i','a'],['k','a'],['a','o']]}
  const {workflow}=deploymentSpec(project)
  const ask=async(input,generate)=>(await workflow.execute(input,new Map(),{signal:new AbortController().signal,generate}).next()).value.answer
  assert.match(await ask('warranty',()=>assert.fail('model called')),/No matching/)
  for(const reply of ['90 days','90 days [Missing]']){
    assert.match(await ask('refunds',async()=>reply),/^Refunds within 30 days\. \[Terms/)
  }
  const cited=await ask('refunds',async r=>'30 days '+r.passages.slice(r.passages.indexOf('[')))
  assert.match(cited,/^30 days \[Terms/)
})
