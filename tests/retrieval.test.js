const test=require('node:test')
const assert=require('node:assert/strict')
const createWorkflow=require('../web/runtime/engine'),flow=createWorkflow({nodes:[],edges:[]})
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

test('a document writer keeps its answer, reads short notes whole and says when no source is named',async()=>{
  const {deploymentSpec}=require('../web/runtime/remote')
  const project={name:'Guide',nodes:[{id:'i',type:'input'},{id:'a',type:'agent',name:'Writer',model:'gpt-4.1-mini',requireEvidence:true},{id:'k',type:'knowledge',name:'Terms',value:'Refunds within 30 days.'},{id:'o',type:'output'}],edges:[['i','a'],['k','a'],['a','o']]}
  const {workflow}=deploymentSpec(project)
  const run=async(flow,input,generate)=>(await flow.execute(input,new Map(),{signal:new AbortController().signal,generate}).next()).value.answer
  const ask=(input,generate)=>run(workflow,input,generate)
  // A question in other words still reaches the model with the notes.
  assert.equal(await ask('warranty',async r=>{assert.match(r.passages,/Refunds within 30 days/);return 'The notes do not say. [Terms · 1]'}),'The notes do not say. [Terms · 1]')
  assert.match(await ask('refunds',async()=>'90 days'),/^90 days\n\n\*\*No source\.\*\* /)
  // Brackets that are not source marks are ordinary text.
  assert.match(await ask('write an email about refunds',async()=>'Dear [Customer], 30 days. [Terms · 1]\n\n[Your Name]'),/\[Your Name\]$/)
  assert.match(await ask('refunds',async()=>'90 days [Terms · 1, 7]'),/^90 days \[Terms · 1, 7\]\n\n\*\*Unverified sources\.\*\* Not among the passages it read: Terms · 7\.$/)
  assert.equal(await ask('refunds',async r=>'30 days '+r.passages.slice(r.passages.indexOf('['))),'30 days [Terms · 1]')
  // Long notes: the best passages, or how the documents begin when no words match.
  const long={...structuredClone(project)}
  long.nodes.find(n=>n.type==='knowledge').value=Array.from({length:40},(_,i)=>'Paragraph '+i+' covers refunds and deliveries in some detail. '+'More on deliveries. '.repeat(15)).join('\n\n')
  let given
  await run(deploymentSpec(long).workflow,'zebra',async r=>{given=r.passages;return 'Not covered.'})
  assert.match(given,/^Paragraph 0 /);assert.ok(given.length>3000&&given.length<8000)
  // No notes at all: nothing to answer from.
  const none={...structuredClone(project)};none.nodes.find(n=>n.type==='knowledge').value=''
  assert.match(await run(createWorkflow(none),'refunds',()=>assert.fail('model called')),/No matching/)
})
