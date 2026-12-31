const test=require('node:test'),assert=require('node:assert/strict')
const fs=require('node:fs'),os=require('node:os'),path=require('node:path')
const {createShell,shellKinds:shells,askInChat,answerApproval}=require('../web/runtime/shell')
const {runAutonomous}=require('../web/runtime/autonomy')
const {streamedReply}=require('../web/runtime/remote')

const folder=()=>fs.mkdtempSync(path.join(os.tmpdir(),'shell-'))
const kind=shells()[0]
const echo=text=>kind==='powershell'?'Write-Output "'+text+'"':'echo "'+text+'"'

test('a denied command never runs, and an allowed one runs in the workspace folder',{skip:!kind},async()=>{
 const cwd=folder(),asked=[]
 let allow=false
 const shell=createShell({cwd,approve:async r=>{asked.push(r);return allow}})
 const denied=await shell.run({command:kind==='powershell'?'Set-Content made.txt hi':'echo hi > made.txt',shell:kind})
 assert.equal(denied.denied,true)
 assert.ok(!fs.existsSync(path.join(cwd,'made.txt')))
 assert.equal(asked[0].shell,kind)
 allow=true
 const ran=await shell.run({command:kind==='powershell'?'(Get-Location).Path':'pwd -W 2>/dev/null || pwd',shell:kind})
 assert.equal(ran.error,false)
 assert.match(ran.content,/^Finished/)
 // The native call expands Windows short names (C:\Users\RUNNER~1), which PowerShell reports in full.
 assert.equal(fs.realpathSync.native(ran.output.trim()).toLowerCase(),fs.realpathSync.native(cwd).toLowerCase())
})

// Secrets come in variables of any name, so commands see a short list of variables instead of all but some.
test('commands see system settings and folders, and no other variable unless it is named',{skip:!kind},async()=>{
 const secret=['TEST_SHELL_API_KEY','ACCESS_KEYS','WATCH_NEW_ORDER_IMAP','OTEL_EXPORTER_OTLP_HEADERS','DATABASE_URL','AWS_ACCESS_KEY_ID','SIGNING_PASSPHRASE','STUDIO_DB_SHOP_URL','STUDIO_TOKEN_PATH','MY_OWN_SETTING']
 const values={...Object.fromEntries(secret.map(k=>[k,'secret-'+k])),TEST_SHELL_HOME:'a-folder',SHELL_VARIABLES:undefined}
 const before=Object.fromEntries(Object.keys(values).map(k=>[k,process.env[k]]))
 const set=o=>{for(const [k,v] of Object.entries(o))v===undefined?delete process.env[k]:process.env[k]=v}
 const list=async()=>(await createShell({cwd:folder(),approve:async()=>true}).run({command:kind==='powershell'?'Get-ChildItem env: | ForEach-Object { $_.Name + "=" + $_.Value }':'env',shell:kind})).output
 try{
   set(values)
   const seen=await list()
   assert.doesNotMatch(seen,/secret-/)
   assert.match(seen,/TEST_SHELL_HOME=a-folder/)
   assert.match(seen,/^PATH=./im)
   process.env.SHELL_VARIABLES='database_url, MY_OWN_SETTING'
   assert.deepEqual([...(await list()).matchAll(/=secret-(\w+)/g)].map(m=>m[1]).sort(),['DATABASE_URL','MY_OWN_SETTING'])
 }finally{set(before)}
})

test('a failing command says so with its exit code',{skip:!kind},async()=>{
 const shell=createShell({cwd:folder(),approve:async()=>true})
 const r=await shell.run({command:'exit 3',shell:kind})
 assert.equal(r.error,true)
 assert.match(r.content,/exit code 3/)
})

test('background commands report when they finish and their output can be read',{skip:!kind},async()=>{
 const events=[]
 const shell=createShell({cwd:folder(),approve:async()=>true,emit:e=>events.push(e)})
 const r=await shell.run({command:echo('from the background'),shell:kind,background:true})
 assert.equal(r.background,1)
 assert.deepEqual(events[0],{type:'background',job:1,status:'running'})
 // Checking right away waits for the command instead of reporting that nothing happened yet. On a busy computer the
 // output can come before the exit, so it reads again until the command has finished.
 let seen=''
 for(let i=0;i<5&&!/Finished with exit code/.test(seen);i++)seen+=await shell.output({job:1,wait_seconds:30})
 assert.match(seen,/from the background/)
 assert.match(seen,/Finished with exit code 0/)
 for(let i=0;i<50&&events.length<2;i++)await new Promise(ok=>setTimeout(ok,100))
 assert.equal(events[1].status,'done')
 assert.equal(events[1].exit,0)
 assert.match(await shell.output({job:1}),/No new output/)
 await assert.rejects(shell.output({job:9}),/no background job 9/)
})

test('agents get run_shell only when a shell is given, and see what came back',async()=>{
 const seen=[],ran=[]
 const replies=[{text:'',calls:[{id:'s1',name:'run_shell',input:{command:'git status',shell:'powershell'}}]},{text:'Clean.',calls:[]}]
 const turn=async r=>{seen.push(r.tools.map(t=>t.name));return replies.shift()}
 const shell={shells:['powershell'],run:async i=>{ran.push(i);return {content:'Finished in 0.1 s (exit code 0).\n\nOutput:\nnothing to commit',output:'nothing to commit',error:false}},output:()=>'',stop:()=>'',stopAll:()=>{}}
 const events=[]
 const result=await runAutonomous({task:'Is the repo clean?',turn,caps:{shell},limits:{review:false},emit:e=>events.push(e)})
 assert.ok(seen[0].includes('run_shell')&&seen[0].includes('shell_output'))
 assert.equal(ran[0].command,'git status')
 assert.equal(result.answer,'Clean.')
 assert.ok(events.some(e=>e.type==='result'&&e.name==='run_shell'&&/nothing to commit/.test(e.text)))
 const without=[]
 await runAutonomous({task:'x',turn:async r=>{without.push(r.tools.map(t=>t.name));return {text:'Done.',calls:[]}},caps:{},limits:{review:false}})
 assert.ok(!without[0].includes('run_shell'))
})

test('an agent does not use or change the Python on the computer unless the person asks for that',async()=>{
 const own=runAutonomous.ownPython,ask='Which category grew the most? Draw a chart.'
 for(const c of ['pip install pandas matplotlib','python -m pip install pandas','conda install numpy','python3 analysis.py','python3 -c "import pandas"','ls; python report.py'])assert.match(own(c,ask,false),/^Not run/,c)
 assert.match(own('pip install pandas',ask,true),/run_python/)
 for(const c of ['ls knowledge/sales.csv','git status','cd C:/work/shop && python -m pytest','pip install -r requirements.txt','python --version','npm install'])assert.equal(own(c,ask,false),'',c)
 for(const a of ['Install pandas with pip','Run C:/work/report.py','Is my Python up to date?'])assert.equal(own('pip install pandas',a,false),'',a)
 const ran=[],replies=[{text:'',calls:[{id:'p1',name:'run_shell',input:{command:'pip install pandas',shell:'bash'}}]},{text:'Services.',calls:[]}],seen=[]
 const shell={shells:['bash'],run:async i=>{ran.push(i);return {content:'Finished.',output:'',error:false}},output:()=>'',stop:()=>'',stopAll:()=>{}}
 const result=await runAutonomous({task:ask,turn:async r=>{seen.push(r.instructions);return replies.shift()||{text:'Services.',calls:[]}},caps:{shell,pythonMissing:true},limits:{review:false}})
 assert.equal(ran.length,0)
 assert.match(seen[0],/Python tools are not installed/)
 assert.match(result.answer,/^Services\.\n\nWorked out without Python, so figures may be wrong\./)
 assert.doesNotMatch(result.answer,/Not done|Not run/)
})

// A streamed reply, as the provider sends it.
const sse=lines=>new Response(lines.map(l=>'data: '+JSON.stringify(l)+'\n\n').join('')+'data: [DONE]\n\n',{headers:{'content-type':'text/event-stream'}})

test('OpenAI-style streams give the text, tool calls and a running token count',async()=>{
 const counts=[]
 const r=await streamedReply(sse([
   {choices:[{delta:{reasoning_content:'Let me think about this.'}}]},
   {choices:[{delta:{content:'Hello '}}]},
   {choices:[{delta:{content:'there.'}}]},
   {choices:[{delta:{tool_calls:[{index:0,id:'c1',function:{name:'run_shell',arguments:'{"command":'}}]}}]},
   {choices:[{delta:{tool_calls:[{index:0,function:{arguments:'"dir"}'}}]}}]},
   {choices:[],usage:{prompt_tokens:10,completion_tokens:42}}
 ]),n=>counts.push(n))
 const message=r.message
 assert.equal(message.content,'Hello there.')
 assert.equal(message.tool_calls[0].function.name,'run_shell')
 assert.equal(JSON.parse(message.tool_calls[0].function.arguments).command,'dir')
 assert.equal(r.usage.completion_tokens,42)
 assert.ok(counts.length>=2)
 assert.ok(counts.every((n,i)=>!i||n>=counts[i-1]))
})

test('Anthropic-style streams give the text and tool input',async()=>{
 const counts=[]
 const r=await streamedReply(sse([
   {type:'message_start',message:{usage:{input_tokens:5}}},
   {type:'content_block_start',index:0,content_block:{type:'thinking',thinking:''}},
   {type:'content_block_delta',index:0,delta:{type:'thinking_delta',thinking:'Considering the options here.'}},
   {type:'content_block_start',index:1,content_block:{type:'text',text:''}},
   {type:'content_block_delta',index:1,delta:{type:'text_delta',text:'Checking.'}},
   {type:'content_block_start',index:2,content_block:{type:'tool_use',id:'t1',name:'run_shell',input:{}}},
   {type:'content_block_delta',index:2,delta:{type:'input_json_delta',partial_json:'{"command":"ls"}'}},
   {type:'content_block_stop',index:2},
   {type:'message_delta',usage:{output_tokens:30}}
 ]),n=>counts.push(n),'anthropic')
 const text=r.content.find(b=>b.type==='text'),tool=r.content.find(b=>b.type==='tool_use')
 assert.equal(text.text,'Checking.')
 assert.deepEqual(tool.input,{command:'ls'})
 assert.ok(counts.length>=1)
})

test('a command longer than the approval box can show is refused before anyone is asked',{skip:!kind},async()=>{
 let asked=0
 const shell=createShell({cwd:folder(),approve:async()=>{asked++;return true}})
 await assert.rejects(shell.run({command:echo('x'.repeat(4100)),shell:kind}),/under 4,000 characters/)
 assert.equal(asked,0)
})
