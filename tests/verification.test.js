const test=require('node:test')
const assert=require('node:assert/strict')
const workflow=require('../web/runtime/engine')
const {runAutonomous}=require('../web/runtime/autonomy')
const {tools:{Calculator},shared:{verifyNumber}}=require('../web/runtime/tools/calculator')({})

test('function commas separate arguments, arithmetic supports thousands',()=>{
 for(const [expression,expected] of [['sum(2,100)',102],['median(-1,0,123)',0],['mean(0.5,100)',50.25],['1,000 + 5',1005],['median(11,13,9,100,2,21)',12]]){
   assert.equal(Calculator.run({expression}).result,expected)
 }
 assert.equal(verifyNumber('Calculate the average of -4, 100, and 3.','0'),'33')
 assert.equal(verifyNumber('15% of 240','99'),'36')
 assert.equal(verifyNumber('What is (10 + 3) / 2?','6.50'),'6.50')
 for(const q of ['mean of 1,000 and 3','Sum of 4 and 3 except 4','12 / 7 rounded','2 + 3 then multiply by 4','Find invoice 234','1 / 0'])assert.equal(verifyNumber(q,'42'),undefined)
})

test('a successful code call cannot certify a wrong number or bypass a stop hook',async()=>{
 const request='Find the median of 11, 13, 9, 100, 2 and 21. Return only the number.'
 let seen,calls=0
 const result=await runAutonomous({task:request,request,turn:async()=>++calls===1?{calls:[{id:'p',name:'run_python',input:{code:'print(13)'}}]}:{text:'13'},
   caps:{files:{list:()=>[]},runPython:async()=>({ok:true,exit:0,stdout:'13',stderr:'',files:[],seconds:0.1})},beforeStop:({answer})=>{seen=answer}})
 assert.equal(seen,'12')
 assert.equal(result.answer,'12')
 assert.equal(result.failed,undefined)
 const off=await runAutonomous({task:request,request,turn:async()=>({text:'13'}),review:'off'})
 assert.equal(off.answer,'13')
})

const good='Finding [1].\n## Sources\n[1] Page\nhttps://example.org/a'
const bad=good.replace('/a','/invented')
const search=async()=>({answer:'Page https://example.org/a',sources:[{url:'https://example.org/a',excerpt:'Finding documented here.'}]})
test('citation audit checks numbered references against tool URLs',()=>{
 const urls=['https://example.org/a','https://example.org/b']
 const check=s=>workflow.auditCitations(s,urls)
 assert.equal(check(good),'')
 assert.equal(check(good.replace('[1].','[1, 2].')+'\n[2] https://example.org/b'),'')
 for(const draft of [bad,good.replace('[1].','[2].'),good+'\n[1] https://example.org/a',good+'\n[2] https://example.org/b',good.replace('https://example.org/a','')])assert.match(check(draft),/\[\d\]/)
 assert.equal(check('A list of values: [1, 2, 3]'),'')
 // Without a list of its own, the tool results Studio shows below the answer are the list.
 assert.equal(check('Finding [1].'),'')
 assert.match(workflow.auditCitations('Finding [1].',urls,true),/\[1\]/)
})

test('a writer inherits search evidence and repairs an invented link once',async()=>{
 const graph={nodes:[{id:'i',type:'input'},{id:'a',type:'agent',name:'Search',model:'gpt-4.1',afterTools:'Return findings'},{id:'w',type:'tool',value:'Web research'},{id:'b',type:'agent',name:'Write',model:'gpt-4.1',instructions:'Draft a report'},{id:'o',type:'output'}],edges:[['i','a'],['w','a'],['a','b'],['b','o']]}
 for(const repaired of [true,false]){
   let calls=0
   const run=workflow(graph).execute('Topic',new Map(),{signal:new AbortController().signal,search,generate:async r=>{if(r.instructions.startsWith('Check each claim'))return '[{"id":1,"supported":true,"quotes":{"1":"Finding documented here."}}]'
     if(!r.instructions.startsWith('Draft a report'))return '{}';return ++calls===2&&repaired?good:bad}})
   const result=(await run.next()).value
   assert.equal(calls,2)
   if(repaired)assert.equal(result.answer,good)
   else assert.match(result.answer,/Unverified sources/)
 }
})

test('autonomous reports cannot drop references to pass a retry',async()=>{
 const replies=[{calls:[{id:'s',name:'web_search',input:{query:'Topic'}}]},{text:bad},{text:'All good.'}]
 const result=await runAutonomous({task:'Research',caps:{search},turn:async()=>replies.shift()})
 assert.match(result.answer,/reference check/)
 assert.equal(replies.length,0)
})

const passage='The pilot enrolled 42 people. Waiting times did not decrease.'
const sourceMap=new Map([['https://example.org/a',passage]])
const report=good.replace('Finding','The pilot enrolled 42 people')
const verdict=JSON.stringify([{id:1,supported:true,quotes:{1:'The pilot enrolled 42 people.'}}])
const negative=JSON.stringify([{id:1,supported:false,quotes:{}}])

test('claim check isolates cited passages and requires genuine supporting quotes',async()=>{
 const sources=new Map([...sourceMap,['https://example.org/b','A separate study found an improvement.']])
 const verify=reply=>workflow.reviewCitations(report,sources,async(_,input)=>{
   assert.deepEqual(JSON.parse(input)[0].excerpts,{1:passage})
   return reply
 })
 assert.equal((await verify(verdict)).issue,'')
 for(const invalid of ['[]','bad JSON',null,verdict.replace('42','100'),verdict.replace('"1":','"2":')]){
   const result=await verify(invalid)
   assert.match(result.issue,/Could not verify.*\[1\]/)
   assert.equal(result.repair,false)
 }
 assert.equal((await verify(negative)).repair,true)
 assert.match((await workflow.reviewCitations(report,new Map([['https://example.org/a','']]),()=>assert.fail())).issue,/Could not verify/)
})

test('multiple citations need quotes from all listed sources and every claim must receive a verdict',async()=>{
 const sources=new Map([...sourceMap,['https://example.org/b','The second trial enrolled 88 people.']])
 const draft=report.replace('people [1]','people, the second trial enrolled 88 [1, 2]')+'\n[2] https://example.org/b'
 const check=reply=>workflow.reviewCitations(draft,sources,async()=>reply)
 assert.ok((await check(verdict)).issue)
 assert.equal((await check(verdict.replace('42 people."','42 people.","2":"enrolled 88 people."'))).issue,'')
 const two=report.replace(' [1].',' [1]. Waiting times decreased [1].')
 assert.ok((await workflow.reviewCitations(two,sources,async()=>verdict)).issue)
})

test('autonomous claim correction is rechecked without tools and charged to the run',async()=>{
 const search=async()=>({answer:passage,sources:[{url:'https://example.org/a',excerpt:passage}]})
 const answers=[{calls:[{id:'s',name:'web_search',input:{query:'Topic'}}]},{text:report.replace('42','420')},{text:report}]
 let checks=0
 const result=await runAutonomous({task:'Report',caps:{search},turn:async r=>{
   if(!r.helper)return answers.shift()
   assert.deepEqual(r.tools,[])
   return {text:++checks===1?negative:verdict,usage:{input:80,output:12}}
 }})
 assert.equal(result.answer,report)
 assert.equal(checks,2)
 assert.equal(result.usage.input,160)
 assert.equal(result.turns,5)
})

test('autonomous review respects turn limits and review off',async()=>{
 for(const review of ['off','auto']){
   const replies=[{calls:[{id:'s',name:'web_search',input:{query:'Topic'}}]},{text:report}]
   const result=await runAutonomous({task:'Research',review,limits:{turns:2},caps:{search:async()=>({answer:passage,sources:[{url:'https://example.org/a',excerpt:passage}]})},turn:async()=>replies.shift()})
   if(review==='off')assert.equal(result.answer,report)
   else assert.match(result.answer,/Could not verify/)
 }
})

test('a source list is recognised in any language, and numbered steps are not one',()=>{
 const check=s=>workflow.auditCitations(s,['https://example.org/a'])
 for(const heading of ['## 来源','参考资料：','## Quellen','**Fuentes**','## Sources and links','']){
   assert.equal(check('Finding [1].\n\n'+heading+'\n[1] Page https://example.org/a'),'',heading)
   assert.match(check('Finding [1].\n\n'+heading+'\n[1] Page https://example.org/invented'),/\[1\]/,heading)
 }
 assert.equal(check('Finding [1].\n\n1. Open https://example.org/setup\n2. Sign in'),'')
})

test('every claim of a long report is checked',async()=>{
 const body=Array.from({length:40},()=>'The pilot enrolled 42 people [1].').join('\n')
 let seen=0
 const result=await workflow.reviewCitations(body+'\n## Sources\n[1] https://example.org/a',sourceMap,async(_,input)=>{
   const rows=JSON.parse(input);seen+=rows.length
   return JSON.stringify(rows.map(r=>({id:r.id,supported:true,quotes:{1:'The pilot enrolled 42 people.'}})))
 })
 assert.equal(seen,40)
 assert.equal(result.issue,'')
})

test('a claim is compared with the part of a long page it is about',()=>{
 const filler='Unrelated paragraph about the weather. '.repeat(400)
 for(const [claim,fact] of [['The pilot enrolled 42 people','In total the pilot enrolled 42 people.'],['试点共招募四十二人','该试点共招募四十二人参加。']]){
   const excerpt=workflow.claimExcerpt(claim,filler+fact+filler)
   assert.ok(excerpt.includes(fact)&&excerpt.length<=3300)
 }
})

test('thousands separators group, list separators separate, and an unclear list asks',()=>{
 for(const [expression,expected] of [['sqrt(1,000,000)',1000],['round(1,234.5)',1235],['round(1234.567,2)',1234.57],['abs(-1,500) + 1',1501],['max(1,200, 3,400)',3400],['1,234 + max(2,3)',1237],['sum(1,200, sqrt(1,000,000))',2200],['mean(100,200,300)',200]])
   assert.equal(Calculator.run({expression}).result,expected,expression)
 const unclear=Calculator.run({expression:'max(1,200,3,400)'})
 assert.equal(unclear.clarification,true)
 assert.match(unclear.answer,/Write thousands without commas/)
 for(const [text,expected] of [['What is the average of 1,200 and 3,400?',2300],['sum of 2, 100 and 5',107],['square root of 1,000,000',1000]])
   assert.equal(Calculator.run(Calculator.rules(text)).result,expected,text)
})

test('the answer survives a check that only says it is fine, and a correction replaces it',async()=>{
 const draft='North sold 198 and South sold 115 after refunds. The table lists both regions.'
 const run=async(reply,request='Report sales by region')=>{const replies=[{text:draft},{text:reply}];return (await runAutonomous({task:request,request,caps:{},review:'always',turn:async()=>replies.shift()})).answer}
 for(const reply of ['VERIFIED','**VERIFIED**','Verified: all parts present.','VERIFIED - no changes','Everything checks out.','一切正确。'])assert.equal(await run(reply),draft,reply)
 for(const reply of ['313','[]','{"North":200}'])assert.equal(await run(reply),reply)
 assert.equal(await run(draft.replace('198','200')),draft.replace('198','200'))
 // An exact answer the request spells out is a correction, however short.
 assert.equal(await run('UNKNOWN','Give the price. If it is missing, answer exactly UNKNOWN.'),'UNKNOWN')
})

test('sources read by a specialist or by code count for the report that cites them',async()=>{
 const {agentTask}=require('../web/runtime/autonomy'),{agentWorkspaces}=require('../web/runtime/workspace'),web=require('../web/runtime/web-tools')
 const fs=require('node:fs'),os=require('node:os'),path=require('node:path')
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'studio-sources-')),online=web.searchWeb
 web.searchWeb=async()=>({answer:passage,sources:[{url:'https://example.org/a',excerpt:passage}]})
 try{
   const spaces=agentWorkspaces(dir,{ready:()=>false,packages:[]})
   const coding={...spaces,ready:()=>true,dataReady:()=>true,runPython:async(id,source,signal,seconds,bridge)=>({ok:true,exit:0,stdout:(await bridge('search',{query:'Pilot'})).text,stderr:'',files:[],seconds:0.1})}
   for(const [workspaces,first] of [[spaces,{name:'spawn_agent',input:{role:'Reader',task:'Find the enrolment',files:[]}}],[coding,{name:'run_python',input:{code:'import studio'}}]]){
     const answers={parent:[{calls:[{id:'d',...first}]},{text:report}],child:[{calls:[{id:'s',name:'web_search',input:{query:'Pilot'}}]},{text:'42 people enrolled.'}]}
     let checks=0
     const result=await agentTask({task:'Report the enrolment',code:workspaces===coding,extensions:{specialists:1,depth:1}},{workspaces,fileUrl:(_,n)=>n,
       turn:async r=>{if(r.helper){checks++;return {text:verdict}}return answers[/Your specialist role/.test(r.instructions)?'child':'parent'].shift()}})
     assert.equal(checks,1,first.name)
     assert.equal(result.answer,report)
   }
 }finally{web.searchWeb=online;fs.rmSync(dir,{recursive:true,force:true,maxRetries:5})}
})
