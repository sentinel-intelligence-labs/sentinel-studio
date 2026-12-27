const test=require('node:test')
const assert=require('node:assert/strict')
const vm=require('node:vm'),fs=require('node:fs')
const {deploymentSpec,webResearch}=require('../web/runtime/remote')
const createWorkflow=require('../web/runtime/engine')
const {enterpriseKits}=require('../web/enterprise')
const studio=vm.createContext({make(type,x,y,n){return {id:crypto.randomUUID(),type,x,y,name:type,...n}}})
vm.runInContext(fs.readFileSync(require.resolve('../web/enterprise'),'utf8'),studio)
function project(i,live=false){
 const g=studio.enterpriseGraph(enterpriseKits[i],live)
 if(live)for(const n of g.nodes)if(n.type==='agent')n.model='gpt-test'
 return JSON.parse(JSON.stringify(g))
}
function start(g,hooks={}){
 return deploymentSpec(g).workflow.execute(g.sample,new Map(),{record:true,signal:new AbortController().signal,...hooks})
}
for(let i=1;i<enterpriseKits.length;i++)test(enterpriseKits[i].name+' checks every specialist and follows up exceptions',async()=>{
 const g=project(i)
 for(const [j,id] of g.examples.entries()){
   g.sample=id
   const events=[]
   const iterator=start(g,{begin:(n,event)=>events.push(event)})
   const stage=await iterator.next()
   assert.equal(stage.done,false)
   assert.match(stage.value.draft,j===0?/Follow-up/:/0 for review/)
   assert.equal(events.filter(e=>e.job?.round===1).length,3)
   assert.equal(events.filter(e=>e.job?.round===2).length,j===0?3:0)
   const outcome=await iterator.next({approved:j===0,text:'Reviewed'})
   assert.equal(outcome.value.answer,j===0?'Reviewed':'Declined. The workflow stopped.')
 }
})
test('offline research includes all three local sources',async()=>{
 const {value}=await start(project(0)).next()
 assert.match(value.draft,/Demo bids/)
 assert.match(value.draft,/Demo SLA/)
 assert.match(value.draft,/Demo questionnaire/)
})
test('supervisor reassigns tasks using findings and stops at task cap',async()=>{
 const g=project(0,true)
 g.nodes[1].tasks='3';g.nodes[1].rounds='4'
 const calls=[],requests=[]
 const it=start(g,{
   generate:async r=>{
     if(r.instructions.includes('Plan research')){
       requests.push(r.input)
       return JSON.stringify({tasks:requests.length===1?[{worker:1,task:'one'},{worker:2,task:'two'}]:[{worker:3,task:'three'},{worker:2,task:'four'}]})
     }
     if(r.instructions.includes('Choose one tool'))return r.input.includes('source evidence')?'{"tool":0}':JSON.stringify({tool:1,query:r.input.split('\n')[0]})
     return 'source evidence summary'
   },
   search:async q=>{calls.push(q);return {answer:'source evidence '+q}}
 })
 const {value}=await it.next()
 assert.deepEqual(calls.sort(),['one','three','two'])
 assert.match(requests[1],/source evidence/)
 assert.equal(requests.length,2)
 assert.match(value.draft,/source evidence three/)
 assert.ok(deploymentSpec(g).requirements.includes('TAVILY_API_KEY'))
})
test('skips duplicate calls and rejects invalid model assignments',async()=>{
 const g=project(0,true)
 await assert.rejects(start(g,{generate:async()=>'{"tasks":[{"worker":42,"task":"unknown"}]}'}).next(),/unknown worker/)
 let calls=0
 const it=start(g,{generate:async r=>r.instructions.includes('Plan research')?'{"tasks":[{"worker":1,"task":"news"}]}':r.instructions.includes('Choose one tool')?'{"tool":1,"query":"news"}':'summary',search:async()=>{calls++;return {answer:'source'}}})
 await it.next()
 assert.equal(calls,1)
})
test('mandatory checks and offline restrictions cannot be bypassed by planning',()=>{
 const g=project(2)
 g.nodes[1].model='gpt-test'
 assert.throws(()=>deploymentSpec(g),/mandatory case/)
 const live=project(0,true)
 live.offline=true
 assert.throws(()=>createWorkflow(live).plan(),/cloud|Local-only/)
})
test('web connector requests page text and labels fallback snippets',async t=>{
 t.mock.method(global,'fetch',async(url,init)=>{
   assert.equal(url,'https://api.tavily.com/search')
   assert.equal(JSON.parse(init.body).include_raw_content,true)
   return Response.json({results:[{title:'Paper',url:'https://example.org/',raw_content:'Page'},{title:'B',url:'https://example.org/b',content:'Summary'}]})
 })
 const result=await webResearch('research','test',new AbortController().signal)
 assert.match(result.answer,/Page excerpt/)
 assert.match(result.answer,/Search snippet/)
})


test('empty or malformed research plans and tool choices recover without extra rounds',async()=>{
 for(const raw of ['{"tasks":[]}','{}','not JSON']){
   const g=project(0,true)
   g.sample='Do a research on SotA research on LLM safety'
   const queries=[]
   const {value}=await start(g,{
     generate:async r=>r.instructions.includes('Plan research')?raw:r.instructions.includes('Choose one tool')?'{"tool":0}':'Summary',
     search:async q=>{queries.push(q);return {answer:'Verified test source'}}
   }).next()
   assert.equal(queries.length,3)
   assert.equal(new Set(queries).size,3)
   assert.match(value.draft,/Verified test source/)
 }
})
test('paper desk needs no keys, searches three perspectives and deduplicates references',async t=>{
 const g=JSON.parse(JSON.stringify(studio.paperDesk()))
 const {paperSearch}=require('../web/runtime/remote')
 g.sample='Do a research on SotA research on LLM safety'
 const queries=[]
 t.mock.method(global,'fetch',async url=>{
   const q=new URL(url).searchParams.get('search')
   queries.push(q)
   return Response.json({results:['common',q].map(title=>({title,publication_date:'2025-01-01',id:'https://openalex.org/'+title}))})
 })
 assert.deepEqual(deploymentSpec(g).requirements,[])
 const {value}=await start(g,{search:(q,s,f)=>paperSearch(q,f,s)}).next()
 assert.deepEqual(queries.sort(),['LLM safety','LLM safety benchmark','LLM safety survey','large language models safety survey'])
 assert.match(value.answer,/4 papers from OpenAlex/)
 assert.equal(value.answer.split('https://openalex.org/common').length,2)
})
test('paper desk falls back to Crossref and fails honestly if both indexes are offline',async t=>{
 const {paperSearch}=require('../web/runtime/remote')
 let offline=false
 t.mock.method(global,'fetch',async url=>{
   if(offline||url.includes('openalex'))throw Error('unavailable')
   return Response.json({message:{items:[{title:['Test title'],DOI:'example',published:{'date-parts':[[2025,4]]}}]}})
 })
 const g=JSON.parse(JSON.stringify(studio.paperDesk()))
 const search=(q,s,f)=>paperSearch(q,f,s)
 assert.match((await start(g,{search}).next()).value.answer,/Crossref/)
 offline=true
 await assert.rejects(start(g,{search}).next(),/Could not reach OpenAlex/)
})

test('paper writer drafts and reviews the original question with deduplicated, numbered evidence',async()=>{
 const g=JSON.parse(JSON.stringify(studio.paperDesk()))
 g.nodes.find(n=>n.behavior==='Report').model='gpt-test'
 const search=async(q,s,focus)=>({focus,topic:q,answer:'raw search output',sources:[{title:'A study',url:'https://doi.org/example',date:'2025',index:'Crossref',excerpt:'Measured change.'}]})
 const calls=[]
 const answer='The study found a change [1]. The available abstract does not establish whether this finding transfers to other settings.'
 const result=await start(g,{search,generate:async r=>{calls.push(r);return calls.length===3?'[{"id":1,"supported":true,"quotes":{"1":"Measured change."}}]':answer}}).next()
 assert.equal(result.done,true)
 assert.equal(calls.length,3)
 assert.match(calls[2].instructions,/Check each claim/)
 assert.equal(JSON.parse(calls[2].input)[0].excerpts[1],'Measured change.')
 assert.match(calls[0].instructions,/evidence ledger/)
 assert.ok(calls[1].input.includes(answer))
 assert.match(calls[1].instructions,/original abstracts/)
 assert.equal(calls[0].input,g.sample)
 assert.match(calls[0].passages,/\[1\] A study.*\nMeasured change/)
 assert.ok(result.value.answer.startsWith(answer))
 assert.doesNotMatch(result.value.answer,/raw search output|Draft for human review/)
 for(const generate of [async()=>answer.replace('[1]','[8]'),async()=>{throw Error('private details')}]){
   const {value}=await start(g,{search,generate}).next()
   assert.match(value.answer,/“Measured change.” \[1\]/)
   assert.doesNotMatch(value.answer,/\[8\]|private details/)
 }
})

test('compact local summaries keep evidence links and avoid unsupported rankings',async()=>{
 const g=JSON.parse(JSON.stringify(studio.paperDesk()))
 g.nodes.find(n=>n.behavior==='Report').model='device:Qwen/Qwen2.5-0.5B-Instruct'
 const search=async(q,s,focus)=>({focus,topic:q,answer:'Test',sources:[{title:'Evidence',url:'https://doi.org/example',date:'2025',index:'Crossref',excerpt:'A trial reported an improvement.'}]})
 const generate=async()=> 'The first test was the hardest trial to reproduce across this entire research field.'
 const {value}=await start(g,{search,generate}).next()
 assert.match(value.answer,/cannot establish a reliable ranking/)
 assert.doesNotMatch(value.answer,/hardest trial/)
 assert.match(value.answer,/Supporting evidence/)
 assert.match(value.answer,/“A trial reported an improvement.” \[1\]/)
})

test('optional planning uses a focused query then retries an empty search once with the original question',async()=>{
 const g=JSON.parse(JSON.stringify(studio.paperDesk()))
 g.nodes.find(n=>n.behavior==='Report').model='device:Qwen/Qwen3.5-2B'
 const calls=[]
 const generate=async r=>r.instructions.startsWith('Check each claim')?'[{"id":1,"supported":true,"quotes":{"1":"Some findings."}}]':r.instructions.includes('queries')?'{"queries":["focused query"]}':'This result comes from the supplied paper [1]. There is not enough information to draw a broader conclusion.'
 const search=async(q,s,focus)=>{
   calls.push(q)
   const sources=q==='focused query'?[]:[{title:'Evidence',url:'https://doi.org/example',date:'2025',index:'OpenAlex',excerpt:'Some findings.'}]
   return {focus,topic:q,answer:'Results',sources}
 }
 const {value}=await start(g,{planSearches:true,originalQuestion:g.sample,generate,search}).next()
 assert.equal(calls.filter(q=>q===g.sample).length,3)
 assert.equal(calls.filter(q=>q==='focused query').length,1)
 assert.match(value.answer,/This result comes/)
})

test('local document matching keeps exact labeled values and marks unsupported fields unknown',()=>{
 const text='Coverage ratio was 1.45. Leverage was 4.8. Largest buyer share was 33%. Statements are signed.'
 const bad=JSON.stringify({records:[{row:5,value:'complete',quote:'Ownership is complete.'}]})
 const rows=studio.evidenceRows(['Coverage ratio','Leverage','Largest buyer share (%)','Statements','Ownership'],bad,text)
 assert.deepEqual(Array.from(rows,r=>r?.value),['1.45','4.8','33','signed',undefined])
 assert.equal(studio.evidenceRows(['Slot count'],JSON.stringify({records:[{row:1,value:'1',quote:'Available 10 slots'}]}),'Available 10 slots')[0],null)
})
test('AI may order actions but invented case facts cannot enter the report',async()=>{
 const g=project(2)
 g.nodes.find(n=>n.behavior==='Report').model='device:Qwen/Qwen3.5-2B'
 const bad=await start(g,{generate:async()=> 'Three slots available'}).next()
 assert.doesNotMatch(bad.value.draft,/Three slots available/)
 assert.match(bad.value.draft,/Recorded 0 · Expected >=1/)
 assert.match(bad.value.draft,/AI ordering unavailable/)
 const good=await start(g,{generate:async()=> '{"order":[3,1,2]}'}).next()
 assert.match(good.value.draft,/1. Site operations · Request a scheduling review/)
 assert.match(good.value.draft,/Recorded 0 · Expected >=1/)
})
test('new invoice project retains combined dollar and percentage tolerances through deployment',async()=>{
 const g=project(4)
 g.sample='INV402'
 const pricing=g.nodes.find(n=>n.combineLimits)
 pricing.table=pricing.table.replace('INV402 | Price variance (%) | 0.5','INV402 | Price variance (%) | 10')
 assert.match((await start(g).next()).value.draft,/Checks clear/)
 pricing.table=pricing.table.replace('INV402 | Unit price gap (USD) | 0.5','INV402 | Unit price gap (USD) | 10')
 assert.match((await start(g).next()).value.draft,/Price review/)
 pricing.table=pricing.table.replace('INV402 | Unit price gap (USD) | 10','INV402 | Unit price gap (USD) | ?')
 assert.match((await start(g).next()).value.draft,/Missing evidence/)
})
test('research depth and evidence checks remain independently configurable',async()=>{
 const g=JSON.parse(JSON.stringify(studio.paperDesk()))
 const reporter=g.nodes.find(n=>n.behavior==='Report')
 Object.assign(reporter,{paperCount:'1',reviewMode:'Single pass',model:'gpt-test'})
 const search=async(q,s,focus)=>({focus,answer:'results',sources:[1,2,3].map(i=>({title:focus+i,url:'https://doi.org/'+i+focus,index:'OpenAlex',date:'2026',excerpt:'Short passage.'}))})
 let count=0
 const result=await start(g,{search,generate:async()=>{count++;return 'The following papers are relevant [1]. The available passages are too brief to draw more general conclusions.'}}).next()
 assert.equal(count,1)
 assert.match(result.value.answer,/3 papers from OpenAlex/)
 reporter.paperCount='12'
 assert.throws(()=>deploymentSpec(g),/1 to 4/)
})

test('specialist requirements update matching cases and carry into deployed checks',async()=>{
 const g=project(1)
 const tool=g.nodes.find(n=>n.value==='Case check')
 const group=studio.requirementGroups(tool)[0]
 assert.equal(group.ids.length,2)
 const before=studio.caseRowsOf(tool)
 tool.table=studio.changeRequirement(tool,group,'Coverage ratio','>=9','')
 const after=studio.caseRowsOf(tool)
 assert.ok(after.filter(r=>r[1]===group.metric).every(r=>r[3]==='>=9'))
 assert.deepEqual(after.map(r=>[r[2],r[4],r[5]]),before.map(r=>[r[2],r[4],r[5]]))
 assert.match((await start(g).next()).value.draft,/Expected >=9/)
 tool.table=studio.changeRequirement(tool,null,'New measure','present','Request evidence')
 assert.equal(studio.caseRowsOf(tool).filter(r=>r[1]==='New measure'&&r[2]==='?').length,2)
 assert.throws(()=>studio.changeRequirement(tool,null,'New measure','yes','Verify'),/already exists/)
 assert.throws(()=>studio.changeRequirement(tool,group,'Bad','>=invalid',''),/numeric limit/)
})
test('combined pricing checks keep their two-limit behavior until explicitly changed',()=>{
 const t=project(4).nodes.find(n=>n.combineLimits)
 assert.throws(()=>studio.changeRequirement(t,null,'Additional check','yes','Review'),/two numeric limits/)
})

test('the desk fills one abstract gap, respects tool limits and keeps follow-ups offline',async()=>{
 const g=JSON.parse(JSON.stringify(studio.paperDesk()))
 const writer=g.nodes.find(n=>n.behavior==='Report')
 writer.paperCount='1'
 const calls=[]
 const search=async(q,s,focus)=>{
   calls.push(q)
   const extra=q.includes('large language models')
   const paper={title:focus+' title',date:'2025',url:'https://doi.org/'+focus,index:'OpenAlex'}
   const sources=[paper]
   if(extra||focus==='Evaluations')sources.push({...paper,title:focus+' analysis',url:paper.url+'/2',excerpt:'The abstract reports a controlled comparison.'})
   return {focus,topic:'LLM safety',query:q,answer:'results',sources}
 }
 const run=async options=>{
   calls.length=0
   return (await start(g,{search,...options}).next()).value.answer
 }
 const report=await run()
 assert.equal(calls.length,4)
 assert.match(report,/Surveys analysis/)
 assert.match(report,/Evaluations analysis/)
 assert.match(report,/Evidence is missing for Recent research/)
 await run({reusePapers:true})
 assert.equal(calls.length,3)
 g.budget={tools:3}
 await run()
 assert.equal(calls.length,3)
})

test('a single-source draft cannot stand in for a multi-source synthesis',async()=>{
 const g=JSON.parse(JSON.stringify(studio.paperDesk()))
 g.nodes.find(n=>n.behavior==='Report').model='gpt-test'
 const search=async(q,s,focus)=>({focus,answer:'results',sources:[{title:focus,date:'2025',url:'https://doi.org/'+focus,index:'OpenAlex',excerpt:'Measured outcome.'}]})
 const generate=async()=> 'This unsupported conclusion [1] treats one observation as a consensus across all papers and all possible settings.'
 const {value}=await start(g,{search,generate}).next()
 assert.doesNotMatch(value.answer,/unsupported conclusion/)
 assert.match(value.answer,/Measured outcome/)
})

test('local research retries invalid citations once and honors model call limits',async()=>{
 const g=JSON.parse(JSON.stringify(studio.paperDesk()))
 g.nodes.find(n=>n.behavior==='Report').model='device:Qwen/Qwen3.5-2B'
 const search=async(q,s,focus)=>({focus,answer:'results',sources:[{title:focus,date:'2025',url:'https://doi.org/'+focus,index:'OpenAlex',excerpt:'Measured outcome. Method '+focus+'.'}]})
 let calls=0
 const generate=async r=>{
   calls++
   if(r.instructions.startsWith('Check each claim'))return JSON.stringify([{id:1,supported:true,quotes:JSON.parse(r.input)[0].excerpts}])
   return calls===3?'The two papers use different experimental methods [1, 2]. Their measurements cannot be compared without checking how the methods were implemented.':'Missing references'
 }
 const result=await start(g,{search,generate}).next()
 assert.equal(createWorkflow.checkExpectation({match:'Cited synthesis'},result.value.answer),'Pass')
 assert.match(result.value.answer,/experimental methods \[1\] \[2\]/)
 assert.equal(calls,4)
 calls=0
 g.budget={models:3}
 const unchecked=await start(g,{search,generate}).next()
 assert.equal(calls,3)
 assert.match(unchecked.value.answer,/Could not verify/)
 assert.equal(createWorkflow.checkExpectation({match:'Cited synthesis'},unchecked.value.answer),'Fail')
 calls=0
 g.budget={models:2}
 const limited=await start(g,{search,generate}).next()
 assert.equal(calls,2)
 assert.equal(createWorkflow.checkExpectation({match:'Cited synthesis'},limited.value.answer),'Fail')
 assert.match(limited.value.answer,/Measured outcome/)
})
