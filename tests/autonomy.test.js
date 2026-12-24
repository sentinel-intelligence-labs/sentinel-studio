const test=require('node:test'),assert=require('node:assert/strict')
const fs=require('node:fs'),os=require('node:os'),path=require('node:path')
const {runAutonomous}=require('../web/runtime/autonomy')
const {agentTurn,agentMessages,agentReply}=require('../web/runtime/remote')

// A scripted model: each turn returns the next reply and records what it was sent. Compaction summaries are answered
// apart (summary: a text, or an Error to throw) and recorded in summaries.
function scripted(replies,summary='Summary of the earlier steps.'){
 const seen=[],summaries=[]
 const turn=async r=>{if(r.instructions===runAutonomous.summaryInstructions){summaries.push(r.conversation[0].content);if(summary instanceof Error)throw summary;return {text:summary}};seen.push(structuredClone({conversation:r.conversation,tools:r.tools.map(t=>t.name),instructions:r.instructions}));const next=replies.shift();return typeof next==='function'?next(r):next}
 return {turn,seen,summaries}
}
const call=(name,input,id=name)=>({id,name,input})
function memoryFiles(){
 const store=new Map()
 return {store,list:()=>[...store].map(([name,data])=>({name,size:data.length})),
   read:name=>{if(!store.has(name))throw Error('No file named '+name+' in the workspace.');return {name,data:store.get(name)}},
   write:(name,data)=>{const b=Buffer.isBuffer(data)?data:Buffer.from(String(data));store.set(name,b);return {name,size:b.length}}}
}

test('a check that fixes a file replaces the draft answer',async()=>{
 const files=memoryFiles()
 const {turn,seen}=scripted([
   {text:'',calls:[call('write_file',{path:'a.txt',content:'1'})]},
   {text:'',calls:[call('read_file',{path:'a.txt'})]},
   {text:'',calls:[call('list_files',{})]},
   {text:'Draft.',calls:[]},
   {text:'',calls:[call('write_file',{path:'a.txt',content:'2'})]},
   {text:'Fixed the file.',calls:[]}
 ])
 const result=await runAutonomous({task:'x',turn,caps:{files}})
 assert.equal(result.answer,'Fixed the file.')
 // Without a proposal yet, the check also invites a reusable skill.
 assert.match(seen[4].conversation.at(-1).content,/propose_skill/)
})

test('pages are read for what the agent looks for, and a full context summarises the older steps once',async()=>{
 const asked=[]
 const page='P'.repeat(9000)
 const {turn,seen,summaries}=scripted([
   {text:'',calls:[call('fetch_url',{url:'https://a.example/list',save_as:'',look_for:'2004 laureates'},'f1')]},
   {text:'',calls:[call('fetch_url',{url:'https://b.example/',save_as:'',look_for:''},'f2')]},
   {text:'',calls:[call('fetch_url',{url:'https://c.example/',save_as:'',look_for:''},'f3')]},
   {text:'',calls:[call('fetch_url',{url:'https://d.example/',save_as:'',look_for:''},'f4')]},
   {text:'Done.',calls:[]}
 ])
 const caps={files:memoryFiles(),readPage:async(url,focus)=>{asked.push(focus);return {answer:page,shortened:true}}}
 await runAutonomous({task:'Count laureates',turn,caps,limits:{context:20000,review:false}})
 assert.equal(asked[0],'2004 laureates')
 // Until the context is full each request starts with the one before it, so a provider's prompt cache can reuse it.
 const prefix=(a,b)=>JSON.stringify(b.conversation).startsWith(JSON.stringify(a.conversation).slice(0,-1))
 assert.ok(prefix(seen[0],seen[1])&&prefix(seen[1],seen[2]))
 // Then the older rounds became one summary in the task message, and the last two rounds stayed whole.
 assert.equal(summaries.length,1)
 assert.match(summaries[0],/Count laureates[\s\S]*a\.example/)
 const last=seen.at(-1).conversation
 assert.match(last[0].content,/^Count laureates[\s\S]*<earlier-work>[\s\S]*Summary of the earlier steps\./)
 const pages=last.filter(m=>m.role==='tool').map(m=>m.results[0].content)
 assert.equal(pages.length,2)
 assert.ok(pages.every(p=>p.length>8000))
 // A shortened page says how to get all of it.
 assert.match(pages[1],/Save it with save_as/)
})

test('when the summary fails, older pages keep their start and end',async()=>{
 const page='S'.repeat(4500)+'E'.repeat(4500)
 const {turn,seen}=scripted(['a','b','c','d'].map(x=>({text:'',calls:[call('fetch_url',{url:'https://'+x+'.example/',save_as:'',look_for:''},x)]})).concat({text:'Done.',calls:[]}),Error('offline'))
 await runAutonomous({task:'Read pages',turn,caps:{files:memoryFiles(),readPage:async()=>({answer:page})},limits:{context:20000,review:false}})
 const pages=seen.at(-1).conversation.filter(m=>m.role==='tool').map(m=>m.results[0].content)
 assert.equal(pages.length,4)
 assert.match(pages[0],/^S+\n… \(\d+ characters cut after you read it; open the page again if you need more\) …\nE+$/)
 assert.ok(pages[2].length>8000&&pages[3].length>8000)
})

test('agents whose code can use the web are told how',async()=>{
 const run=async codeTools=>{const {turn,seen}=scripted([{text:'Done.',calls:[]}]);await runAutonomous({task:'x',turn,caps:{files:memoryFiles(),runPython:async()=>({}),dataLibs:true,codeTools}});return seen[0].instructions}
 assert.match(await run(async()=>({text:''})),/import studio[\s\S]*read_page/)
 assert.doesNotMatch(await run(undefined),/import studio/)
})

test('a short calculation without files or errors answers without the review turn',async()=>{
 const {turn,seen}=scripted([
   {text:'',calls:[call('update_plan',{steps:[{title:'Count',status:'in_progress'}]}),call('run_python',{code:'print(26)',timeout_seconds:30},'p1')]},
   {text:'',calls:[call('run_python',{code:'print(26)',timeout_seconds:30},'p2')]},
   {text:'',calls:[call('run_python',{code:'print("check")',timeout_seconds:30},'p3')]},
   {text:'26',calls:[]}
 ])
 const result=await runAutonomous({task:'Count them',turn,caps:{files:memoryFiles(),runPython:async()=>({ok:true,exit:0,stdout:'26\n',stderr:'',files:[],seconds:0.1})}})
 assert.equal(result.answer,'26')
 assert.equal(seen.length,4)
 // The plan is made alongside the first action, not in a turn of its own.
 assert.match(seen[0].instructions,/same turn as your first action/)
})

test('autonomous agent plans, downloads, runs code, shares a file and proposes a skill',async()=>{
 const files=memoryFiles(),events=[]
 const {turn,seen}=scripted([
   {text:'I will plan.',calls:[call('update_plan',{steps:[{title:'Get prices',status:'in_progress'},{title:'Build report',status:'pending'}]})]},
   {text:'',calls:[call('fetch_url',{url:'https://data.example/a.csv',save_as:'data/a.csv'})]},
   {text:'',calls:[call('run_python',{code:'print(1)',timeout_seconds:30})]},
   {text:'',calls:[call('share_file',{path:'out/report.xlsx',description:'Correlation report'}),call('propose_skill',{name:'Correlation report',description:'Prices to Excel',instructions:'1. Download CSV\n2. Correlate'})]},
   {text:'The report is attached.',calls:[]},
   {text:'Verified. Checklist: 1. prices ✓',calls:[]}
 ])
 const caps={
   download:async url=>({url,type:'text/csv',data:Buffer.from('Date,Close\n2026-01-02,10\n'),truncated:false}),
   readPage:async()=>({answer:'page'}),
   files,
   runPython:async code=>{files.write('out/report.xlsx',Buffer.from([80,75,3,4,0,0]));return {ok:true,exit:0,stdout:'corr 0.9\n',stderr:'',files:[{name:'out/report.xlsx',size:6}],seconds:0.4}},
   fileUrl:name=>'/agent-files/x/'+name
 }
 const result=await runAutonomous({task:'Correlate five stocks into Excel',turn,caps,emit:e=>events.push(e)})
 // The check found nothing to change, so the draft stays the answer instead of the checklist.
 assert.equal(result.answer,'The report is attached.')
 assert.deepEqual(result.files,[{name:'out/report.xlsx',size:6,description:'Correlation report',url:'/agent-files/x/out/report.xlsx'}])
 assert.equal(result.proposals[0].name,'Correlation report')
 assert.equal(result.plan.length,2)
 assert.equal(result.turns,6)
 // The first answer after real work is followed by one review against the request.
 assert.match(seen[5].conversation.at(-1).content,/check your work against the request[\s\S]*charts/)
 assert.doesNotMatch(seen[5].conversation.at(-1).content,/propose_skill/,'no nudge after a proposal')
 // The download was saved and previewed; code output and written files came back to the model.
 assert.equal(files.store.get('data/a.csv').toString(),'Date,Close\n2026-01-02,10\n')
 const toolTurns=seen.at(-1).conversation.filter(m=>m.role==='tool')
 assert.match(toolTurns[1].results[0].content,/Saved 25 bytes .* to data\/a\.csv[\s\S]*Date,Close/)
 assert.match(toolTurns[2].results[0].content,/Finished[\s\S]*corr 0\.9[\s\S]*out\/report\.xlsx/)
 assert.ok(events.some(e=>e.type==='plan')&&events.some(e=>e.type==='file')&&events.some(e=>e.type==='proposal'))
 // Only tools with capabilities are offered; the sandbox note and workspace rules are in the instructions.
 assert.ok(seen[0].tools.includes('run_python')&&!seen[0].tools.includes('web_search')&&!seen[0].tools.includes('find_tools'))
 assert.match(seen[0].instructions,/private workspace/)
})

test('tool errors, unknown tools, invalid inputs and repeats become observations',async()=>{
 const {turn,seen}=scripted([
   {calls:[call('nope',{}),{id:'b',name:'read_file',input:{},invalid:true},call('read_file',{path:'missing.txt',start_line:1})]},
   {calls:[call('list_files',{},'l1')]},{calls:[call('list_files',{},'l2')]},{calls:[call('list_files',{},'l3')]},
   {text:'Could not finish.',calls:[]}
 ])
 const result=await runAutonomous({task:'x',turn,caps:{files:memoryFiles()},limits:{review:false}})
 const [first,,,third]=seen.at(-1).conversation.filter(m=>m.role==='tool')
 assert.match(first.results[0].content,/no tool named nope/)
 assert.match(first.results[1].content,/not valid JSON/)
 assert.match(first.results[2].content,/Error: No file named missing\.txt/)
 assert.ok(first.results.every(r=>r.error))
 assert.match(third.results[0].content,/already made this exact call twice/)
 assert.equal(result.answer,'Could not finish.')
})

test('a model that keeps repeating refused calls is stopped and asked for its summary',async()=>{
 const same=()=>({calls:[call('read_file',{path:'gone.txt',start_line:1})]})
 const {turn,seen}=scripted([same(),same(),same(),same(),same(),{text:'Summary.',calls:[]}])
 const result=await runAutonomous({task:'x',turn,caps:{files:memoryFiles()},limits:{review:false}})
 assert.equal(result.stopped,'repeats')
 assert.equal(result.turns,5,'two real attempts, then three refused turns')
 const tool=seen.at(-1).conversation.filter(m=>m.role==='tool')
 assert.match(tool[2].results[0].content,/gave this result:\nError: No file named gone\.txt/)
 assert.match(seen.at(-1).conversation.at(-1).content,/repeated the same calls/)
 assert.equal(result.answer,'Summary.')
})

test('the step limit ends with a summary turn and Studio tools are discoverable',async()=>{
 const catalog=[{name:'Currency',description:'Converts amounts between currencies',schema:{type:'object',properties:{amount:{type:'string'}}},block:{}}]
 const ran=[]
 const {turn,seen}=scripted([
   {calls:[call('find_tools',{query:'convert currency'})]},
   {calls:[call('call_tool',{name:'currency',input:{amount:'10 USD to EUR'}})]},
   r=>({text:'Summary: converted.',calls:[]})
 ])
 const result=await runAutonomous({task:'x',turn,limits:{turns:2},caps:{catalog,runTool:async(entry,input)=>{ran.push([entry.name,input]);return {answer:'9.2 EUR'}}}})
 assert.deepEqual(ran,[['Currency',{amount:'10 USD to EUR'}]])
 const tools=seen[1].conversation.filter(m=>m.role==='tool')
 assert.match(tools[0].results[0].content,/## Currency[\s\S]*Inputs: \{"amount"/)
 assert.equal(result.stopped,'turns')
 assert.match(seen[2].conversation.at(-1).content,/step limit/)
 assert.ok(seen[2].tools.length>0,'tools stay defined on the summary turn')
 assert.equal(result.answer,'Summary: converted.')
})

test('without a summary, long tool outputs keep their start and end as the conversation grows',async()=>{
 const big='x'.repeat(5000)
 const replies=Array.from({length:8},(_, i)=>({calls:[call('read_file',{path:'big'+i+'.txt',start_line:1},'r'+i)]}))
 replies.push({text:'ok',calls:[]})
 const files=memoryFiles();for(let i=0;i<8;i++)files.write('big'+i+'.txt',big)
 const {turn,seen}=scripted(replies,Error('offline'))
 await runAutonomous({task:'x',turn,caps:{files},limits:{context:12000,review:false}})
 const results=seen.at(-1).conversation.filter(m=>m.role==='tool').map(m=>m.results[0].content.length)
 assert.ok(results[0]<500&&results.at(-1)>4000,'oldest shortened, newest whole: '+results)
})

test('without a summary, long code the model sent earlier is shortened too, in the provider copy as well',async()=>{
 const code='print(1)\n'.repeat(600)
 const replies=Array.from({length:8},(_, i)=>{
   const input={path:'s'+i+'.py',content:code}
   return {calls:[call('write_file',input,'w'+i)],raw:{role:'assistant',content:null,tool_calls:[{id:'w'+i,type:'function',function:{name:'write_file',arguments:JSON.stringify(input)},extra_content:{google:{thought_signature:'sig'+i}}}]}}
 })
 replies.push({text:'ok',calls:[]})
 const {turn,seen}=scripted(replies,Error('offline'))
 await runAutonomous({task:'x',turn,caps:{files:memoryFiles()},limits:{context:20000,review:false}})
 const sent=seen.at(-1).conversation.filter(m=>m.role==='assistant')
 assert.ok(sent[0].calls[0].input.content.length<500&&sent.at(-1).calls[0].input.content.length>5000)
 const first=sent[0].raw.tool_calls[0]
 assert.ok(JSON.parse(first.function.arguments).content.length<500)
 assert.equal(first.extra_content.google.thought_signature,'sig0')
})

test('skills are listed and loaded on demand',async()=>{
 const {turn,seen}=scripted([{calls:[call('load_skill',{name:'Excel reports'})]},{text:'done',calls:[]}])
 await runAutonomous({task:'x',turn,caps:{skills:[{name:'Excel reports',description:'Make Excel files with charts',guide:'# Excel\nUse openpyxl.'}]}})
 assert.match(seen[0].instructions,/Excel reports: Make Excel files with charts/)
 assert.equal(seen[1].conversation.at(-1).results[0].content,'# Excel\nUse openpyxl.')
})

test('agent turns use each provider\'s native tool format and keep raw assistant messages',async()=>{
 const sent=[],original=global.fetch
 global.fetch=async(url,init)=>{
   sent.push({url,body:JSON.parse(init.body),headers:init.headers})
   const anthropic=String(url).includes('anthropic')
   return {ok:true,json:async()=>anthropic?{content:[{type:'thinking',thinking:'t',signature:'s'},{type:'text',text:'Let me look.'},{type:'tool_use',id:'tu1',name:'web_search',input:{query:'q'}}],stop_reason:'tool_use',usage:{input_tokens:5,output_tokens:2}}:
     {choices:[{finish_reason:'tool_calls',message:{role:'assistant',content:null,reasoning_content:'hidden',tool_calls:[{id:'c1',type:'function',function:{name:'web_search',arguments:'{"query":"q"}'},extra_content:{google:{thought_signature:'sig'}}}]}}],usage:{prompt_tokens:5,completion_tokens:2}}}
 }
 try{
   const tools=[{name:'web_search',description:'Search',schema:{type:'object',properties:{query:{type:'string'}},required:['query']}}]
   const conversation=[{role:'user',content:'task'}]
   const claude=await agentTurn({provider:'Anthropic',model:'claude-sonnet-5-5',instructions:'sys',conversation,tools},'k',AbortSignal.timeout(1000))
   assert.deepEqual(claude.calls,[{id:'tu1',name:'web_search',input:{query:'q'}}])
   assert.equal(claude.raw[0].type,'thinking')
   const next=[...conversation,{role:'assistant',text:claude.text,calls:claude.calls,raw:claude.raw},{role:'tool',results:[{id:'tu1',content:'result',error:false}]}]
   await agentTurn({provider:'Anthropic',model:'claude-sonnet-5-5',instructions:'sys',conversation:next,tools},'k',AbortSignal.timeout(1000))
   const body=sent[1].body
   assert.equal(body.tools[0].input_schema.properties.query.type,'string')
   assert.equal(body.messages[1].content[0].type,'thinking','thinking blocks go back unchanged')
   assert.deepEqual(body.messages[2].content[0],{type:'tool_result',tool_use_id:'tu1',content:'result',cache_control:{type:'ephemeral'}})
   assert.equal(body.system[0].cache_control.type,'ephemeral')
   assert.equal(claude.raw.at(-1).cache_control,undefined,'stored messages are not changed')

   const gemini=await agentTurn({provider:'Gemini',model:'gemini-3-flash',instructions:'sys',conversation,tools},'k',AbortSignal.timeout(1000))
   assert.deepEqual(gemini.calls,[{id:'c1',name:'web_search',input:{query:'q'}}])
   assert.equal(gemini.raw.reasoning_content,undefined)
   const messages=agentMessages({instructions:'sys',conversation:[...conversation,{role:'assistant',text:'',calls:gemini.calls,raw:gemini.raw},{role:'tool',results:[{id:'c1',content:'r'}]}]})
   assert.equal(messages[2].tool_calls[0].extra_content.google.thought_signature,'sig','Gemini thought signatures are kept')
   assert.deepEqual(messages[3],{role:'tool',tool_call_id:'c1',content:'r'})
   assert.equal(sent[2].body.tools[0].function.name,'web_search')
   const deepseek=await agentTurn({provider:'DeepSeek',model:'deepseek-v4-pro',instructions:'sys',conversation,tools},'k',AbortSignal.timeout(1000))
   assert.equal(sent[3].url,'https://api.deepseek.com/chat/completions')
   assert.equal(deepseek.raw.reasoning_content,'hidden','DeepSeek reasoning goes back with its tool calls')
   assert.equal(agentReply({content:'hi',tool_calls:[{id:'x',function:{name:'a',arguments:'{bad'}}]}).calls[0].invalid,true)
 }finally{global.fetch=original}
})

const sandboxReady=(()=>{try{return require('../backend/functions.cjs').ready()}catch{return false}})()
test('the code sandbox writes Excel files in its workspace and cannot leave it',{skip:!sandboxReady&&'code sandbox not installed'},async()=>{
 const {sandboxes}=require('../backend/sandbox')
 const sb=sandboxes(fs.mkdtempSync(path.join(os.tmpdir(),'studio-sandbox-')))
 await sb.prepare()
 const id=sb.create(),signal=AbortSignal.timeout(60000)
 sb.write(id,'data/in.csv','a,b\n1,2\n2,4\n3,7\n')
 const ok=await sb.runPython(id,'import csv,statistics\nfrom openpyxl import Workbook\nfrom openpyxl.chart import LineChart,Reference\nrows=list(csv.DictReader(open("data/in.csv")))\nwb=Workbook();ws=wb.active;ws.append(["a","b"])\nfor r in rows: ws.append([int(r["a"]),int(r["b"])])\nc=LineChart();c.add_data(Reference(ws,min_col=2,min_row=1,max_row=4),titles_from_data=True);ws.add_chart(c,"D2")\nwb.save("report.xlsx")\nprint(round(statistics.correlation([1,2,3],[2,4,7]),3))',signal)
 assert.equal(ok.ok,true,ok.stderr)
 assert.equal(ok.stdout.trim(),'0.993')
 assert.deepEqual(ok.files.map(f=>f.name),['report.xlsx'])
 assert.ok(sb.read(id,'report.xlsx').data.includes('xl/charts/chart1.xml'))
 const escape=await sb.runPython(id,'import socket\nfor p in ["/C:/Windows/win.ini","../../x","/etc/passwd"]:\n  try:\n    open(p).read();print("READ",p)\n  except Exception as e: print("blocked")\ntry:\n  socket.create_connection(("1.1.1.1",80),timeout=2);print("NET")\nexcept Exception: print("no network")',signal)
 assert.doesNotMatch(escape.stdout,/READ|NET/)
 const failed=await sb.runPython(id,'x=1\nraise ValueError("boom")',signal)
 assert.equal(failed.ok,false)
 assert.match(failed.stderr,/File "main\.py", line 2[\s\S]*ValueError: boom/)
 assert.throws(()=>sb.resolve(id,'../outside.txt'),/inside the workspace/)
 assert.throws(()=>sb.read('nothex','a'),/Unknown workspace/)
})

test('the skill that matches the task is read up front',async()=>{
 const skills=[{name:'Stock price history to Excel',description:'Daily stock prices, returns, correlations and Excel charts',guide:'Use the chart API.'},{name:'Meeting notes',description:'Summarise meetings',guide:'x'}]
 const {turn,seen}=scripted([{text:'ok',calls:[]}])
 const events=[]
 await runAutonomous({task:'Download stock prices for five companies, compute correlations and make an Excel report with charts',turn,caps:{skills},emit:e=>events.push(e)})
 assert.match(seen[0].conversation[0].content,/A saved skill matches this task[\s\S]*<skill name="Stock price history to Excel">\nUse the chart API\./)
 assert.ok(events.some(e=>e.type==='note'&&/Stock price history/.test(e.text)))
 const other=scripted([{text:'ok',calls:[]}])
 await runAutonomous({task:'What is the capital of France?',turn:other.turn,caps:{skills}})
 assert.equal(other.seen[0].conversation[0].content,'What is the capital of France?')
})

test('run_python runs a saved workspace file by name',async()=>{
 const files=memoryFiles();files.write('analysis.py','print(42)')
 const ran=[]
 const {turn,seen}=scripted([{calls:[call('run_python',{code:'',path:'analysis.py',timeout_seconds:30})]},{text:'done',calls:[]}])
 await runAutonomous({task:'x',turn,caps:{files,runPython:async code=>{ran.push(code);return {ok:true,exit:0,stdout:'42',stderr:'',files:[],seconds:0.1}}}})
 assert.deepEqual(ran,['print(42)'])
 assert.match(seen[1].conversation.at(-1).results[0].content,/Finished[\s\S]*42/)
})

test('the workflow model call limit bounds an autonomous agent and counts its steps',async()=>{
 const createWorkflow=require('../web/runtime/engine')
 const graph=models=>({name:'A',budget:{models,context:200},nodes:[{id:'i',type:'input'},{id:'a',type:'agent',name:'A',model:'claude:claude-sonnet-5-5',toolMode:'Autonomous',autonomySteps:'40'},{id:'o',type:'output'}],edges:[['i','a'],['a','o']]})
 let job,calls=0
 const hooks={signal:new AbortController().signal,generate:async()=>{calls++;return {text:'',calls:[]}},
   autonomous:async(n,j,event,run)=>{job=j;await run.generate({conversation:[],instructions:'x'.repeat(5000)});await run.generate({conversation:[],instructions:''});return {answer:'Done.'}}}
 const out=await (async()=>{const it=createWorkflow(graph(5)).execute('Do it',new Map(),hooks);let r;while(!(r=await it.next()).done);return r.value})()
 assert.equal(job.steps,4,'one call is kept for the summary')
 assert.equal(calls,2,'autonomous turns skip the context check and go through the counted generate')
 assert.match(out.answer,/Done\./)
 await assert.rejects(async()=>{const it=createWorkflow(graph(1)).execute('Do it',new Map(),hooks);while(!(await it.next()).done);},/model call limit/)
})

test('deployed autonomous agents respect rules and share one tool budget across workers',async()=>{
 const {deploymentSpec,runConversation}=require('../web/runtime/remote')
 const worker=id=>({type:'agent',id,name:id,model:'gpt-4.1',toolMode:'Autonomous',code:false,temperature:'0',systemPrompt:'Every answer must start with ACME.'})
 const g={name:'Team',nodes:[{id:'i',type:'input'},worker('a'),worker('b'),{type:'output',id:'o'}],edges:[['i','a'],['a','b'],['b','o']]}
 for(const tools of [0,1,2]){
   const spec=deploymentSpec({...g,budget:{tools}})
   let invoked=0,tracked=0
   Object.assign(spec,{threads:new Map(),pending:new Map(),workspaces:{create:()=>1,list:()=>{invoked++;return []}}})
   const generate=async r=>{
     assert.equal(r.temperature,0)
     assert.match(r.instructions,/Every answer must start with ACME/)
     return r.conversation.length===1?{calls:[call('list_files',{})]}:{text:'ACME done',calls:[]}
   }
   const result=runConversation(spec,{message:'Inventory'},new AbortController().signal,generate,{},undefined,()=>tracked++)
   if(tools<2)await assert.rejects(result,/tool call limit/)
   else assert.equal((await result).answer,'ACME done')
   assert.equal(invoked,tools)
   assert.equal(tracked,tools)
 }
})
test('one model turn cannot run more tools than the remaining allowance',async()=>{
 const files=memoryFiles()
 const {turn}=scripted([{calls:['one','two'].map(path=>call('write_file',{path,content:path},path))}])
 await assert.rejects(runAutonomous({task:'test',turn,caps:{files},limits:{tools:1}}),/tool call limit/)
 assert.deepEqual([...files.store.keys()],['one'])
})

test('an autonomous answer ends with its sources, which the chat shows as links',async()=>{
 const {answerSources}=require('../web/runtime/chat-page'),createWorkflow=require('../web/runtime/engine')
 const graph={name:'A',nodes:[{id:'i',type:'input'},{id:'a',type:'agent',name:'A',model:'claude:claude-sonnet-5-5',toolMode:'Autonomous'},{id:'o',type:'output'}],edges:[['i','a'],['a','o']]}
 const hooks={signal:new AbortController().signal,generate:async()=>({text:'',calls:[]}),
   autonomous:async()=>({answer:'Oslo has 729,000 people.',sources:[{title:'Population → Oslo',url:'https://www.ssb.no/en/oslo'},{title:'Bad',url:'javascript:alert(1)'}]})}
 const it=createWorkflow(graph).execute('How many people live in Oslo?',new Map(),hooks);let r;while(!(r=await it.next()).done);
 assert.match(r.value.answer,/Oslo has 729,000 people\.\n\nSource · Population - Oslo → https:\/\/www\.ssb\.no\/en\/oslo$/)
 const parts=answerSources(r.value.answer)
 assert.equal(parts.text,'Oslo has 729,000 people.')
 assert.deepEqual(parts.sources,[{title:'Population - Oslo',url:'https://www.ssb.no/en/oslo'}])
 // A case report's own "Source ·" lines, without an address, stay in the text.
 assert.equal(answerSources('Source · records.csv row 4').sources.length,0)
})

test('sources are the pages the agent opened first, then the top results of its searches',async()=>{
 const vm=require('node:vm'),fs=require('node:fs'),path=require('node:path'),os=require('node:os')
 const {agentWorkspaces}=require('../web/runtime/workspace')
 const runtime=path.join(__dirname,'..','web','runtime')
 const context=vm.createContext({require:id=>require(id.startsWith('./')?path.join(runtime,id):id),console,Buffer,URL,AbortSignal,AbortController,setTimeout,clearTimeout,TextDecoder,
   createWorkflow:require('../web/runtime/engine'),
   searchWeb:async q=>({answer:'results for '+q,sources:[{title:q+' one',url:'https://one.example/'+q.length},{title:q+' two',url:'https://two.example/'+q.length},{title:q+' three',url:'https://three.example/'+q.length}]}),
   readWebPage:async url=>({title:'Opened page',url,answer:'page text'}),pageTables:async()=>[]})
 vm.runInContext(fs.readFileSync(path.join(__dirname,'..','web','runtime','autonomy.js'),'utf8'),context)
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'sources-'))
 const replies=[{calls:[{id:'1',name:'web_search',input:{query:'oslo'}},{id:'2',name:'web_search',input:{query:'bergen'}}]},{calls:[{id:'3',name:'fetch_url',input:{url:'https://www.ssb.no/en/oslo'}}]},{text:'Oslo is bigger.'}]
 try{
   const r=await context.agentTask({task:'Compare Oslo and Bergen',code:false},{turn:async()=>replies.shift(),workspaces:agentWorkspaces(dir,{ready:()=>false,packages:[]}),fileUrl:(_,n)=>n,limits:{review:false}})
   assert.equal(r.answer,'Oslo is bigger.')
   assert.deepEqual([...r.sources].map(s=>s.url),['https://www.ssb.no/en/oslo','https://one.example/4','https://one.example/6','https://two.example/4'])
   assert.equal(r.sources[0].title,'Opened page')
 }finally{fs.rmSync(dir,{recursive:true,force:true})}
})

test('a Chat output that returns text only keeps files out of the answer, in Studio and every deployment',async()=>{
 const createWorkflow=require('../web/runtime/engine'),{deploymentSpec}=require('../web/runtime/remote')
 const graph={name:'A',nodes:[{id:'i',type:'input',accepts:['images','csv']},{id:'a',type:'agent',name:'A',model:'claude:claude-sonnet-5-5',toolMode:'Autonomous'},{id:'o',type:'output',returns:['text']}],edges:[['i','a'],['a','o']]}
 let job
 const hooks={signal:new AbortController().signal,generate:async()=>({text:'',calls:[]}),
   autonomous:async(n,j)=>{job=j;return {answer:'Revenue rose 4%.\n\nDownload · report.xlsx → /files/'+'a'.repeat(32)+'/report.xlsx'}}}
 const it=createWorkflow(graph).execute('Summarise the sales',new Map(),hooks);let r;while(!(r=await it.next()).done);
 assert.equal(job.share,false)
 assert.equal(r.value.answer,'Revenue rose 4%.')
 // Deployments keep both settings, without unknown kinds.
 const spec=deploymentSpec(graph)
 assert.deepEqual(spec.project.nodes.find(n=>n.type==='input').accepts,['images'])
 assert.deepEqual(spec.project.nodes.find(n=>n.type==='output').returns,['text'])
 // Without the share tool the agent is told to answer in text.
 const {turn,seen}=scripted([{text:'Revenue rose 4%.',calls:[]}])
 await runAutonomous({task:'Summarise',turn,caps:{files:memoryFiles(),share:false}})
 assert.ok(!seen[0].tools.includes('share_file'))
 assert.match(seen[0].instructions,/text only/)
 const open=scripted([{text:'Done.',calls:[]}])
 await runAutonomous({task:'Summarise',turn:open.turn,caps:{files:memoryFiles()}})
 assert.ok(open.seen[0].tools.includes('share_file'))
})

test('a picture the answer embeds by file name shows with the download links, not as Markdown',async()=>{
 const files=memoryFiles()
 files.write('chart.png',Buffer.from([137,80,78,71]))
 const {turn}=scripted([
   {text:'',calls:[call('share_file',{path:'chart.png',description:'Monthly revenue'})]},
   {text:'Services grew most.\n\n![Monthly revenue](chart.png)\n![Logo](missing.png) above.',calls:[]}
 ])
 const result=await runAutonomous({task:'Chart revenue',turn,caps:{files,fileUrl:name=>'/agent-files/x/'+name},emit:()=>{}})
 assert.equal(result.answer,'Services grew most.\n\nLogo above.')
 assert.equal(result.files[0].name,'chart.png')
})

test('read-only calls of one step run together, a call that writes runs alone, and results keep the model\'s order',async()=>{
 const log=[]
 const files=memoryFiles(),write=files.write
 files.write=(name,data)=>{log.push('write '+name);return write(name,data)}
 const search=async q=>{log.push('start '+q);await new Promise(r=>setTimeout(r,q==='one'?40:10));log.push('end '+q);return {answer:'found '+q,sources:[]}}
 const {turn,seen}=scripted([
   {calls:[call('web_search',{query:'one'},'s1'),call('web_search',{query:'two'},'s2'),call('write_file',{path:'n.txt',content:'x'},'w'),call('web_search',{query:'three'},'s3')]},
   {text:'Done.',calls:[]}
 ])
 await runAutonomous({task:'x',turn,caps:{files,search},limits:{review:false}})
 // one and two overlap; the write waits for both; three starts after the write.
 assert.deepEqual(log,['start one','start two','end two','end one','write n.txt','start three','end three'])
 assert.deepEqual(seen[1].conversation.at(-1).results.map(r=>r.id),['s1','s2','w','s3'])
})

test('messages the person adds while the agent works reach it at the next step, also when it was about to finish',async()=>{
 const box=[],events=[]
 const {turn,seen}=scripted([
   r=>{box.push('Use metres, not feet');return {calls:[call('list_files',{},'l')]}},
   r=>{box.push('Also give the total');return {text:'The heights in metres.',calls:[]}},
   {text:'The heights in metres, and the total.',calls:[]}
 ])
 const result=await runAutonomous({task:'List the heights',turn,caps:{files:memoryFiles()},limits:{review:false},inbox:()=>box.splice(0),emit:e=>events.push(e)})
 // The first joins the tool result the model has not seen yet; the start of the conversation is unchanged.
 assert.match(seen[1].conversation.at(-1).results[0].content,/The person added while you were working[\s\S]*- Use metres, not feet/)
 assert.equal(seen[1].conversation[0].content,'List the heights')
 // The second came with a finished answer, so the task went on.
 assert.match(seen[2].conversation.at(-1).content,/- Also give the total/)
 assert.equal(result.answer,'The heights in metres, and the total.')
 assert.deepEqual(events.filter(e=>e.type==='steer').map(e=>e.text),['Use metres, not feet','Also give the total'])
})

test('a step that failed and never worked is owned up to, and Studio reports it whatever the answer says',async()=>{
  const store=new Map(),files={list:()=>[...store].map(([name,data])=>({name,size:data.length})),read:name=>({name,data:store.get(name)}),write:(name,data)=>{store.set(name,data);return {name,size:data.length}}}
  const film=async()=>{throw Error('This Gemini key has no video model. Set one under Create videos with, or check the key.')}
  // The model claims success; Studio asks it to say what was not done, and it does.
  const asked=[]
  const replies=[
    {text:'',calls:[{id:'1',name:'generate_video',input:{prompt:'Glowing tiles',seconds:4}}]},
    {text:'I have submitted the video request.',calls:[]},
    {text:'I could not make the video: this Gemini key has no video model.',calls:[]}]
  const result=await runAutonomous({task:'Make a 4 second ad',turn:async r=>{asked.push(r.conversation.at(-1));return replies.shift()},caps:{files,film}})
  assert.match(asked.at(-1).content,/These steps failed and did not work later:\n- generate_video: This Gemini key has no video model/)
  assert.match(asked.at(-1).content,/Never say a failed step worked, was submitted/)
  assert.equal(result.answer,'I could not make the video: this Gemini key has no video model.')
  assert.deepEqual(result.failed,[{tool:'generate_video',error:'This Gemini key has no video model. Set one under Create videos with, or check the key.'}])
  // With no turn left to ask, Studio adds the note itself.
  const last=[{text:'',calls:[{id:'1',name:'generate_video',input:{prompt:'x'}}]},{text:'Submitted.',calls:[]}]
  const short=await runAutonomous({task:'x',turn:async()=>last.shift(),caps:{files,film},limits:{turns:2}})
  assert.match(short.answer,/^Submitted\.\n\nNot done: generate video failed \(This Gemini key has no video model/)
  // A step that failed, then worked, is not reported; nor is a page that could not be read.
  let tries=0
  const retry=[{text:'',calls:[{id:'1',name:'generate_video',input:{prompt:'x'}}]},{text:'',calls:[{id:'2',name:'generate_video',input:{prompt:'x again'}}]},{text:'Done.',calls:[]}]
  const fixed=await runAutonomous({task:'x',turn:async()=>retry.shift(),caps:{files,film:async()=>{if(!tries++)throw Error('Busy');return {data:Buffer.from('v'),type:'video/mp4',model:'m'}}},limits:{review:false}})
  assert.equal(fixed.failed,undefined)
  assert.equal(fixed.answer,'Done.')
})
