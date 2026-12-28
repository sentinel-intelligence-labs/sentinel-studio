// Saved keys stay out of what models, chats, logs and other websites get. Every secret here is made up.
const test=require('node:test'),assert=require('node:assert/strict')
const http=require('node:http'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{spawn}=require('node:child_process')
const {secretValues,rememberSecrets,hideSecrets,withoutSecrets}=require('../web/runtime/security')
const {httpTool,mcpRequest}=require('../web/runtime/remote')
const {createShell,shellKinds}=require('../web/runtime/shell')
const {runAutonomous}=require('../web/runtime/autonomy')
const security=require('../backend/security')

test('secrets are found by the names of settings, in addresses and in lists',()=>{
 const found=secretValues({
  OPENAI_API_KEY:'sk-made-up-1',STUDIO_HTTP_KEY_CRM:'crm-made-up-1',ACCESS_KEYS:'support-portal:made-up-support-key-1,crm:made-up-crm-key-2',
  OTEL_EXPORTER_OTLP_HEADERS:'authorization=Bearer%20made-up-otel-1',STUDIO_DB_SHOP_URL:'postgres://shopowner:made%2Dup-db-1@db.example.com/sales',
  STUDIO_MCP_SERVER_X_ENV:'REGION=europe-west-1\nX_TOKEN=made-up-mcp-1',STUDIO_MCP_SERVER_Y_URL:'https://mcp.example.com/?api_key=made-up-query-1'})
 for(const s of ['sk-made-up-1','crm-made-up-1','made-up-support-key-1','made-up-crm-key-2','made-up-otel-1'.replace('Bearer ',''),'made-up-db-1','made-up-mcp-1','made-up-query-1'])assert.ok([...found].some(v=>v===s),s)
 for(const s of ['support-portal','europe-west-1','shopowner','db.example.com'])assert.ok(![...found].includes(s),s)
 // Ordinary words, numbers, paths and header names are not secrets.
 assert.deepEqual([...secretValues({STUDIO_DB_A_URL:'postgres://postgres:postgres@localhost/x',DAILY_TOKENS:'100000000',STUDIO_HTTP_HEADER_CRM:'X-Api-Key-Name',GOOGLE_APPLICATION_CREDENTIALS:'/home/me/key-1.json',PATH:'/usr/bin-1'})].filter(v=>!v.includes('://')&&!v.includes('%3A')),[])
})
test('hiding replaces secrets in text, results and errors, and leaves the rest',async()=>{
 const env={TEST_ONE_TOKEN:'made-up-token-111',TEST_TWO_TOKEN:'made-up-token-111-longer',TEST_QUOTED_SECRET:'made"up\\quoted-1'}
 rememberSecrets(env)
 assert.equal(hideSecrets('a made-up-token-111 b made-up-token-111-longer c'),'a [hidden] b [hidden] c')
 assert.equal(hideSecrets(JSON.stringify({k:env.TEST_QUOTED_SECRET})),'{"k":"[hidden]"}')
 const bytes=Buffer.from('made-up-token-111')
 assert.deepEqual(hideSecrets({n:1,list:['made-up-token-111',null],bytes}),{n:1,list:['[hidden]',null],bytes})
 await assert.rejects(withoutSecrets(env,async()=>{throw Error('bad made-up-token-111')}),e=>e.message==='bad [hidden]'&&!e.stack.includes('made-up-token-111'))
})
test('a service that repeats its key, and an error that quotes one, do not pass it on',async t=>{
 const server=http.createServer((q,s)=>s.end(JSON.stringify(q.headers))).listen(0,'127.0.0.1')
 await new Promise(r=>server.once('listening',r));t.after(()=>server.close())
 const url='http://127.0.0.1:'+server.address().port
 const env={STUDIO_HTTP_HOSTS:'127.0.0.1',STUDIO_HTTP_KEY_ECHO:'made-up-echo-key-1',STUDIO_MCP_SERVER_BAD_URL:url,STUDIO_MCP_SERVER_BAD_TOKEN:'made-up-mcp\ntoken-2'}
 const r=await httpTool(env,{name:'Echo',url,credential:'ECHO'},{},AbortSignal.timeout(10000))
 assert.match(r.answer,/Bearer \[hidden\]/);assert.ok(!JSON.stringify(r).includes('made-up-echo-key-1'))
 await assert.rejects(mcpRequest(env,{server:'BAD',tool:'x'},{},AbortSignal.timeout(10000)),e=>!e.message.includes('token-2'))
})
const kind=shellKinds()[0]
test('a command that prints a saved key gives the model and the chat [hidden]',{skip:!kind},async()=>{
 rememberSecrets({TEST_FILE_API_KEY:'made-up-file-key-1'})
 const cwd=fs.mkdtempSync(path.join(os.tmpdir(),'secrets-')),events=[],seen=[]
 fs.writeFileSync(path.join(cwd,'.env'),'TEST_FILE_API_KEY=made-up-file-key-1\n')
 const command=kind==='powershell'?'Get-Content .env':'cat .env',shell=createShell({cwd,approve:async()=>true})
 assert.ok(!(await shell.run({command,shell:kind})).output.includes('made-up-file-key-1'))
 let turn=0
 await runAutonomous({task:'Show the file',caps:{shell},emit:e=>events.push(e),turn:async({conversation})=>{
  seen.push(JSON.stringify(conversation))
  return turn++?{text:'Done.',calls:[],raw:[{role:'assistant',content:'Done.'}],usage:{}}:{text:'',calls:[{id:'1',name:'run_shell',input:{command,shell:kind}}],raw:[{role:'assistant',content:''}],usage:{}}
 }})
 assert.ok(turn>1&&seen.at(-1).includes('[hidden]'),'the model saw the command’s output')
 assert.ok(!/made-up-file-key-1/.test(seen.join()+JSON.stringify(events)))
 fs.rmSync(cwd,{recursive:true,force:true})
})
test('other websites cannot load Studio’s scripts and data, and links to Studio still open',async t=>{
 const other=headers=>security.fromAnotherSite({headers})
 assert.equal(other({'sec-fetch-site':'cross-site','sec-fetch-mode':'no-cors'}),true)
 assert.equal(other({'sec-fetch-site':'same-site','sec-fetch-mode':'cors'}),true)
 assert.equal(other({'sec-fetch-site':'cross-site','sec-fetch-mode':'navigate'}),false)
 assert.equal(other({'sec-fetch-site':'same-origin','sec-fetch-mode':'no-cors'}),false)
 assert.equal(other({}),false)
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'secrets-studio-')),free=http.createServer().listen(0,'127.0.0.1')
 await new Promise(r=>free.once('listening',r));const port=free.address().port;await new Promise(r=>free.close(r))
 const child=spawn(process.execPath,['server.js'],{cwd:path.join(__dirname,'..'),windowsHide:true,stdio:['ignore','pipe','ignore'],env:{...process.env,PORT:String(port),STUDIO_DATA:dir,STUDIO_LOCAL_FOLDER:path.join(dir,'local'),STUDIO_UPDATES:'off'}})
 t.after(async()=>{child.kill();await new Promise(r=>child.exitCode===null&&child.signalCode===null?child.once('exit',r):r());fs.rmSync(dir,{recursive:true,force:true,maxRetries:5})})
 await new Promise(r=>child.stdout.once('data',r))
 const get=headers=>new Promise((ok,no)=>http.get({host:'127.0.0.1',port,path:'/session.js',headers},r=>{r.resume();r.on('end',()=>ok([r.statusCode,r.headers['cross-origin-resource-policy']]))}).on('error',no))
 assert.deepEqual(await get({'Sec-Fetch-Site':'cross-site','Sec-Fetch-Mode':'no-cors'}),[403,undefined])
 // An older browser sends no Sec-Fetch-Site; the header tells it to refuse the script.
 assert.deepEqual(await get({}),[200,'same-origin'])
})
