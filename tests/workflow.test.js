const test=require('node:test')
const assert=require('node:assert/strict')
const {deploymentSpec,createAgentServer}=require('../web/runtime/remote')
function project(){
 const nodes=['input','decision','agent','agent','approval','output','tool','skill'].map((type,i)=>({id:String(i),name:'Step '+i,type}))
 nodes[1].rules=[{target:'2',topic:'adult, child'},{target:'3',topic:'hours'}]
 nodes[1].value='Which topic?'
 Object.assign(nodes[6],{value:'Table lookup',table:'Adult | Eight pounds\nChild | Free'})
 nodes[7].value='Uppercase'
 return {nodes,edges:['01','12','13','62','73','24','34','45'].map(p=>p.split(''))}
}
const execute=(g,q,generate)=>deploymentSpec(g).workflow.execute(q,new Map(),{signal:new AbortController().signal,generate})
test('conditional routes skip unrelated branches, merge matches and ask on no match',async()=>{
 const g=project()
 assert.equal((await execute(g,'unknown').next()).value.answer,'Which topic?')
 assert.equal((await execute(g,'adult').next()).value.draft,'Adult · Eight pounds')
 assert.match((await execute(g,'child hours').next()).value.draft,/Free.*CHILD HOURS/s)
 const it=execute(g,'hours')
 await it.next()
 assert.match((await it.next({approved:false})).value.answer,/Declined/)
 g.nodes[1].model='gpt-test'
 assert.equal((await execute(g,'times',async()=>'[2]').next()).value.draft,'TIMES')
})
test('named fields map lookup values and online tools respect offline projects',async()=>{
 const g=project()
 g.edges=['01','12','14','62','23','73','34','45'].map(p=>p.split(''))
 g.nodes[1].rules[1].target='4'
 g.nodes[3].field='value'
 assert.equal((await execute(g,'adult').next()).value.draft,'EIGHT POUNDS')
 g.nodes[6].value='Weather';g.offline=true
 assert.throws(()=>require('../web/runtime/engine')(g).plan(),/Local-only/)
})
test('a deployed approval can resume only once, with the approved edit',async t=>{
 const fs=require('node:fs'),path=require('node:path')
 const dir=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'studio-flow-'))
 fs.mkdirSync(path.join(dir,'data'))
 fs.writeFileSync(path.join(dir,'chat.html'),'chat')
 fs.writeFileSync(path.join(dir,'data','workflow.json'),JSON.stringify(project()))
 const key='a'.repeat(40)
 const server=createAgentServer({AGENT_TOKEN:key},path.join(dir,'data'))
 t.after(()=>{server.close();fs.rmSync(dir,{recursive:true,force:true})})
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
 const chat=async body=>(await fetch('http://127.0.0.1:'+server.address().port+'/chat',{method:'POST',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify(body)})).json()
 const {review,draft}=await chat({message:'adult'})
 assert.equal(draft,'Adult · Eight pounds')
 assert.equal((await chat({review,approved:true,text:'Edited'})).answer,'Edited')
 assert.match((await chat({review,approved:true})).error,/expired/)
})

test('connection mappings carry only the requested field and survive deployment',async()=>{
 const g=project()
 g.nodes[4].bindings=[{from:'2',field:'value',label:'Refund'}]
 const it=execute(g,'adult hours')
 assert.equal((await it.next()).value.draft,'Refund\nEight pounds\n\nStep 3\nADULT HOURS')
 g.nodes[4].bindings[0].field='city'
 assert.throws(()=>deploymentSpec(g),/Edit the connection/)
})
test('agent restrictions and output controls survive deployment',()=>{
 const g=project(),a=g.nodes[2]
 a.model='gpt-test'
 a.noCloud=true
 assert.throws(()=>deploymentSpec(g),/cannot use cloud/)
 a.noCloud=false;a.noMemory=true
 g.nodes.push({id:'8',type:'memory',value:'4'});g.edges.push(['8','2'])
 a.limit='300';a.temperature='0'
 const {project:copy,workflow}=deploymentSpec(g)
 const prepared=workflow.prepare(copy.nodes[2],'adult',null,new Map([['2',[['question','answer']]]]))
 assert.equal(prepared.request.temperature,0)
 assert.equal(prepared.request.limit,300)
 assert.deepEqual(prepared.request.history,[])
 a.limit='-1'
 assert.throws(()=>deploymentSpec(g),/output limit/)
 a.limit='300';a.noOnline=true;g.nodes[6].value='Wikipedia'
 assert.throws(()=>deploymentSpec(g),/blocks online tools/)
})

test('standalone functions preserve step order, inputs and templates in deployment',async()=>{
 const fn={id:'f',type:'function',name:'Invoice total',steps:[
   {op:'JSON field',a:'invoice.amount'},{op:'Multiply',a:'1.2'},{op:'Round',a:'2'},{op:'Template',a:'USD {{input}}'}
 ]}
 const g={nodes:[{id:'i',type:'input'},fn,{id:'o',type:'output'}],edges:[['i','f'],['f','o']]}
 const answer=await execute(g,'{"invoice":{"amount":15}}').next()
 assert.equal(answer.value.answer,'USD 18.00')
 await assert.rejects(execute(g,'{}').next(),/Missing JSON field/)
 fn.steps=[{op:'Replace',a:'-',b:' '},{op:'Uppercase'},{op:'Template',a:'{{input}} ({{original}})'}]
 assert.equal((await execute(g,'a-b').next()).value.answer,'A B (a-b)')
 fn.steps=[{op:'script'}]
 assert.throws(()=>deploymentSpec(g),/function steps/)
})
test('custom tools execute locally, tool limits survive deployment and wrappers fail closed',async()=>{
 const g=project()
 Object.assign(g.nodes[6],{value:'Custom tool',steps:[{op:'Trim'},{op:'Uppercase'}]})
 g.nodes[2].noOnline=true
 const r=await execute(g,' adult ').next()
 assert.match(r.value.draft,/ADULT/)
 g.budget={tools:0}
 await assert.rejects(execute(g,'adult').next(),/tool call limit/)
 g.budget={tools:-1}
 assert.throws(()=>deploymentSpec(g),/Harness limits/)
})
test('model call budget stops before invoking the provider',async()=>{
 const g=project()
 g.budget={models:0}
 g.nodes[3].model='gpt-test'
 let calls=0
 await assert.rejects(execute(g,'hours',async()=>{calls++;return 'answer'}).next(),/model call limit/)
 assert.equal(calls,0)
})

test('context budget stops before generation and retries count against model calls',async()=>{
 const g=project()
 g.nodes[3].model='gpt-test'
 let calls=0
 const generate=async()=>{if(++calls===1)throw Error('network unavailable');return 'Recovered'}
 g.budget={context:100}
 await assert.rejects(execute(g,'hours '.repeat(80),generate).next(),/context limit/)
 assert.equal(calls,0)
 g.budget={models:2,retries:1}
 assert.equal((await execute(g,'hours',generate).next()).value.draft,'Recovered')
 assert.equal(calls,2)
 calls=0
 g.budget.models=1
 await assert.rejects(execute(g,'hours',generate).next(),/model call limit/)
 assert.equal(calls,1)
})

test('local search matches return variants and avoids unrelated warranty answers',()=>{
 const flow=require('../web/runtime/engine')({nodes:[],edges:[]})
 const notes=[{type:'knowledge',name:'Policy',value:'Unopened products can be returned for 30 days with the receipt.\n\nShipping usually takes 3 days.'}]
 for(const question of ['How long do I have to return an item?','Is a receipt required for refunds?']){
   assert.match(flow.retrieve(notes,question)[0].text,/30 days/)
 }
 assert.deepEqual(flow.retrieve(notes,'Do you offer a warranty?'),[])
})

test('memory keeps the whole conversation and compacts it when it nears the context window',async()=>{
 const g={nodes:[{id:'i',type:'input'},{id:'a',type:'agent',name:'Agent',model:'device:qwen'},{id:'m',type:'memory',value:'4'},{id:'o',type:'output'}],
   edges:[['i','a'],['m','a'],['a','o']]}
 const {workflow}=deploymentSpec(g),seen=[]
 const generate=async r=>{seen.push(r);return r.instructions.startsWith('Summarise')?'User is Ana; budget is 40 euros.':'ok'}
 const run=(q,history)=>workflow.execute(q,history,{signal:new AbortController().signal,generate}).next()
 // Short conversations go to the model whole: no fixed number of turns.
 const short=new Map([['a',Array.from({length:10},(_,i)=>['q'+i,'a'+i])]])
 let r=await run('next',short)
 assert.equal(seen.at(-1).history.length,10)
 assert.equal(r.value.memory.get('a').length,11)
 // An on-device model has about 4,096 tokens: a long conversation is summarised, the recent turns kept word for word.
 seen.length=0
 const long=new Map([['a',Array.from({length:20},(_,i)=>['question '+i+' '+'x'.repeat(300),'answer '+i+' '+'y'.repeat(300)])]])
 r=await run('and now?',long)
 // The older turns do not fit in one request, so they are summarised in chunks, from the start.
 const summaries=seen.filter(r=>r.instructions.startsWith('Summarise'))
 assert.ok(summaries.length>1&&summaries.length<=4)
 assert.match(summaries[0].input,/question 0 /)
 assert.match(summaries[1].input,/^Summary so far:/)
 const sent=seen.at(-1).history
 assert.deepEqual(sent[0],['(Earlier conversation)','User is Ana; budget is 40 euros.'])
 assert.match(sent.at(-1)[0],/^question 19/)
 assert.ok(sent.length<20&&sent.flat().join('').length<=8192)
 // The compacted history is what the session remembers, plus the new turn.
 const kept=r.value.memory.get('a')
 assert.equal(kept[0][0],'(Earlier conversation)')
 assert.deepEqual(kept.at(-1),['and now?','ok'])
})
