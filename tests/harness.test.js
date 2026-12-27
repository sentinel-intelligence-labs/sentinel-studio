// The parts of the agent loop that let it work with any model: budgets from the context window, recovery from an
// over-long request, tool calls written as text or with broken JSON, and the file tools coding agents rely on.
const test=require('node:test'),assert=require('node:assert/strict')
const {runAutonomous}=require('../web/runtime/autonomy')
const {toolInput,textToolCalls,agentReply,contextTokens}=require('../web/runtime/remote')

// A scripted model. It writes no compaction summaries, so these tests see the cutting that follows a failed one.
function scripted(replies){
 const seen=[]
 const turn=async r=>{if(r.instructions===runAutonomous.summaryInstructions)throw Error('No summary in this test');seen.push(structuredClone({conversation:r.conversation,instructions:r.instructions}));const next=replies.shift();return typeof next==='function'?next(r):next}
 return {turn,seen}
}
const call=(name,input,id=name)=>({id,name,input})
function memoryFiles(){
 const store=new Map()
 return {store,list:()=>[...store].map(([name,data])=>({name,size:data.length})),
   read:name=>{if(!store.has(name))throw Error('No file named '+name+' in the workspace.');return {name,data:store.get(name)}},
   write:(name,data)=>{const b=Buffer.isBuffer(data)?data:Buffer.from(String(data));store.set(name,b);return {name,size:b.length}}}
}
const results=seen=>seen.at(-1).conversation.filter(m=>m.role==='tool').flatMap(m=>m.results)

test('broken JSON from smaller models is repaired',()=>{
 assert.deepEqual(toolInput('{"a": 1,}'),{a:1})
 assert.deepEqual(toolInput('```json\n{"code": "print(1)\nprint(2)"}\n```'),{code:'print(1)\nprint(2)'})
 assert.deepEqual(toolInput('{"ok": True, "x": None}'),{ok:true,x:null})
 assert.deepEqual(toolInput('{"re": "\\d+"}'),{re:'\\d+'})
 assert.equal(toolInput('not json'),null)
 const r=agentReply({content:'',tool_calls:[{id:'1',function:{name:'run_python',arguments:'{"code":"x=1",}'}}]})
 assert.deepEqual(r.calls[0].input,{code:'x=1'});assert.equal(r.calls[0].invalid,undefined)
})

test('tool calls written as text are found only for real tools',()=>{
 const names=['web_search','run_python']
 assert.deepEqual(textToolCalls('<tool_call>\n{"name": "web_search", "arguments": {"query": "nobel"}}\n</tool_call>',names).map(c=>[c.name,c.input]),[['web_search',{query:'nobel'}]])
 assert.equal(textToolCalls('[TOOL_CALLS][{"name":"run_python","arguments":{"code":"1"}},{"name":"web_search","arguments":{"query":"a"}}]',names).length,2)
 assert.equal(textToolCalls('```json\n{"name":"web_search","parameters":{"query":"x"}}\n```',names)[0].input.query,'x')
 // An answer that shows JSON, or names an unknown tool, stays an answer.
 assert.equal(textToolCalls('Here is the config you asked for, with an explanation of every field. '.repeat(6)+'\n```json\n{"name":"web_search","arguments":{}}\n```',names).length,0)
 assert.equal(textToolCalls('{"name":"delete_everything","arguments":{}}',names).length,0)
})

test('a call written as text runs, and the loop goes on',async()=>{
 const {turn,seen}=scripted([
   {text:'<tool_call>{"name":"list_files","arguments":{}}</tool_call>',calls:[]},
   {text:'Empty.',calls:[]}
 ])
 const r=await runAutonomous({task:'x',turn,caps:{files:memoryFiles()},limits:{review:false}})
 assert.equal(r.answer,'Empty.')
 assert.match(results(seen)[0].content,/workspace is empty/)
 const sent=seen[1].conversation.find(m=>m.role==='assistant')
 assert.equal(sent.calls[0].name,'list_files');assert.equal(sent.raw,undefined)
})

test('an empty reply and an announced step get one nudge each, and a closing remark is not nudged',async()=>{
 const {turn,seen}=scripted([
   {text:'',calls:[]},
   {text:'Let me search for that.',calls:[]},
   {text:'',calls:[call('list_files',{})]},
   {text:'Nothing there. Let me know if you need more.',calls:[]}
 ])
 const r=await runAutonomous({task:'x',turn,caps:{files:memoryFiles()},limits:{review:false}})
 assert.equal(r.answer,'Nothing there. Let me know if you need more.')
 const asked=seen.at(-1).conversation.filter(m=>m.role==='user').map(m=>m.content)
 assert.match(asked[1],/reply was empty/);assert.match(asked[2],/Do that now/)
 assert.equal(seen.length,4)
 // When the nudged model says it was already done, the fuller first reply stays the answer.
 const {turn:done}=scripted([{text:'The total is 42. I will stop here.',calls:[]},{text:'Done.',calls:[]}])
 assert.equal((await runAutonomous({task:'x',turn:done,caps:{},limits:{review:false}})).answer,'The total is 42. I will stop here.')
})

test('a file the answer names but never shared is shared, and made-up links are removed',async()=>{
 const files=memoryFiles();files.write('loan_schedule.csv','payment\n954.83');files.write('scratch.py','y');files.write('outputs/python-output-1.txt','z')
 const {turn}=scripted([{text:'The payment is 954.83. Download: [loan_schedule.csv](sandbox:/loan_schedule.csv)',calls:[]}])
 const r=await runAutonomous({task:'x',turn,caps:{files,fileUrl:n=>'/f/'+n},limits:{review:false}})
 assert.deepEqual(r.files.map(f=>[f.name,f.url]),[['loan_schedule.csv','/f/loan_schedule.csv']])
 assert.equal(r.answer,'The payment is 954.83. Download: loan_schedule.csv')
})

test('inputs are coerced to the types the tool expects',async()=>{
 let got
 const {turn}=scripted([{text:'',calls:[call('run_python',{code:'print(1)',path:'',timeout_seconds:'30'})]},{text:'Done.',calls:[]}])
 await runAutonomous({task:'x',turn,caps:{files:memoryFiles(),runPython:async(code,seconds)=>{got=seconds;return {ok:true,seconds:1,exit:0,stdout:'1'}}},limits:{review:false}})
 assert.equal(got,30)
})

test('budgets follow the model context window, and an over-long request is compacted and sent again',async()=>{
 const big='x'.repeat(30000)
 let tries=0
 const {turn,seen}=scripted([
   {text:'',calls:[call('read_file',{path:'a.txt',start_line:1},'r1')]},
   {text:'',calls:[call('read_file',{path:'a.txt',start_line:1},'r2')]},
   ()=>{tries++;throw Object.assign(Error('Provider rejected request'),{status:400,data:{error:{message:'This model\'s maximum context length is 8192 tokens'}}})},
   ()=>{tries++;return {text:'Done.',calls:[]}},
 ])
 const files=memoryFiles();files.write('a.txt',big)
 const r=await runAutonomous({task:'x',turn,caps:{files},limits:{window:8192,review:false}})
 assert.equal(r.answer,'Done.')
 // An 8K window gets an observation limit well under the 12,000 characters a large model gets.
 assert.ok(results(seen)[0].content.length<4000)
 assert.equal(tries,2)
 // Unrelated errors are not retried.
 let calls=0
 const failing=async()=>{calls++;throw Object.assign(Error('Rate limit exceeded'),{status:429})}
 await assert.rejects(runAutonomous({task:'x',turn:failing,caps:{},limits:{window:8192}}),/Rate limit/)
 assert.equal(calls,2)
 assert.equal(contextTokens('Gemini','gemini-2.5-pro'),1000000)
})

test('edit_file replaces one exact match, tolerates indentation, and refuses unclear edits',async()=>{
 const files=memoryFiles();files.write('a.py','def f():\n    x = 1\n    return x\n\nprint(f())\n')
 const {turn,seen}=scripted([
   {text:'',calls:[call('edit_file',{path:'a.py',old_text:'x = 1',new_text:'x = 2'},'e1')]},
   {text:'',calls:[call('edit_file',{path:'a.py',old_text:'def f():\n  x = 2\n  return x',new_text:'def f():\n    return 3'},'e2')]},
   {text:'',calls:[call('edit_file',{path:'a.py',old_text:'nothing like this',new_text:'y'},'e3')]},
   {text:'Done.',calls:[]}
 ])
 await runAutonomous({task:'x',turn,caps:{files},limits:{review:false}})
 assert.equal(files.store.get('a.py').toString(),'def f():\n    return 3\n\nprint(f())\n')
 const r=results(seen)
 assert.match(r[0].content,/Edited a\.py/);assert.equal(r[2].error,true);assert.match(r[2].content,/not found/)
})

test('search_files finds lines, and long output is kept in a file to search',async()=>{
 const files=memoryFiles();files.write('data.csv','name,year\nCurie,1903\nEinstein,1921\n')
 const long=Array.from({length:3000},(_,i)=>'row '+i).join('\n')
 const {turn,seen}=scripted([
   {text:'',calls:[call('search_files',{pattern:'19(03|21)',path:''})]},
   {text:'',calls:[call('run_python',{code:'x',path:'',timeout_seconds:10})]},
   {text:'Done.',calls:[]}
 ])
 await runAutonomous({task:'x',turn,caps:{files,runPython:async()=>({ok:true,seconds:1,exit:0,stdout:long})},limits:{review:false}})
 const r=results(seen)
 assert.equal(r[0].content,'data.csv:2: Curie,1903\ndata.csv:3: Einstein,1921')
 assert.match(r[1].content,/Output:\nrow 0\n[\s\S]*all of it is saved in outputs\/python-output-1\.txt\) …\n[\s\S]*row 2999\n\(Better: change the code to print only what you need/)
 assert.equal(files.store.get('outputs/python-output-1.txt').toString(),long)
})

test('read-only calls in one turn run at the same time',async()=>{
 let running=0,most=0
 const search=async()=>{running++;most=Math.max(most,running);await new Promise(r=>setTimeout(r,30));running--;return {answer:'ok'}}
 const {turn}=scripted([{text:'',calls:[call('web_search',{query:'a'},'a'),call('web_search',{query:'b'},'b'),call('web_search',{query:'c'},'c')]},{text:'Done.',calls:[]}])
 await runAutonomous({task:'x',turn,caps:{search},limits:{review:false}})
 assert.equal(most,3)
})

test('a saved HTML page comes with a hint to read its tables through studio, not regular expressions',async()=>{
 const {turn,seen}=scripted([{text:'',calls:[call('fetch_url',{url:'https://en.wikipedia.org/wiki/List',save_as:'list.html',look_for:''})]},{text:'Done.',calls:[]}])
 const caps={files:memoryFiles(),runPython:async()=>({}),dataLibs:true,codeTools:async()=>({}),readPage:async()=>({}),
   download:async url=>({url,type:'text/html; charset=UTF-8',data:Buffer.from('<!DOCTYPE html><html><table></table></html>')})}
 await runAutonomous({task:'x',turn,caps,limits:{review:false}})
 assert.match(results(seen)[0].content,/studio\.tables\("https:\/\/en\.wikipedia\.org\/wiki\/List"\)/)
})

test('a server error is retried once, and a model that keeps failing mid-task ends with what was done',async()=>{
 const err=()=>Object.assign(Error('Local generation failed: Failed to parse input'),{status:500})
 const {turn}=scripted([()=>{throw err()},{text:'',calls:[call('list_files',{})]},{text:'Done.',calls:[]}])
 assert.equal((await runAutonomous({task:'x',turn,caps:{files:memoryFiles()},limits:{review:false}})).answer,'Done.')
 const {turn:broken}=scripted([{text:'',calls:[call('list_files',{})]},()=>{throw err()},()=>{throw err()},()=>{throw err()},()=>{throw err()}])
 const r=await runAutonomous({task:'x',turn:broken,caps:{files:memoryFiles()},limits:{review:false}})
 assert.equal(r.stopped,'error')
 assert.match(r.answer,/stopped responding before the task was finished \(Local generation failed: Failed to parse input\)/)
 // Before any work, the error is the result.
 const {turn:dead}=scripted([()=>{throw err()},()=>{throw err()}])
 await assert.rejects(runAutonomous({task:'x',turn:dead,caps:{},limits:{review:false}}),/Failed to parse input/)
})

test('in a very long line, search_files shows the text around each match and read_file says how to find it',async()=>{
 const html='<html>'+'<div class="nav">menu</div>'.repeat(400)+'<th>Capital</th><td>Oslo</td>'+'<span>x</span>'.repeat(300)+'<th>Population</th><td>5,633,770</td>'+'</html>'
 const files=memoryFiles();files.write('norway.html','<!DOCTYPE html>\n'+html+'\n')
 const {turn,seen}=scripted([
   {text:'',calls:[call('search_files',{pattern:'Capital|Population',path:'norway.html'},'s')]},
   {text:'',calls:[call('read_file',{path:'norway.html',start_line:2},'r')]},
   {text:'Done.',calls:[]}
 ])
 await runAutonomous({task:'x',turn,caps:{files},limits:{review:false,window:8192}})
 const [found,read]=results(seen)
 assert.match(found.content,/^norway\.html:2 \(\d+ characters\): …[^\n]*<th>Capital<\/th><td>Oslo<\/td>[^\n]*\[at character \d+\]\n    …[^\n]*<th>Population<\/th><td>5,633,770<\/td>/)
 assert.match(read.content,/Line 2 alone is \d+ characters\. search_files shows the text around a match inside it\./)
})
