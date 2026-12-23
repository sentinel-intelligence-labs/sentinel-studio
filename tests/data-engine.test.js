// The data engine: NumPy, pandas and matplotlib in Pyodide under Deno. The isolation tests try the known ways out of
// Pyodide (JavaScript objects, the Function constructor, ctypes into Emscripten) and expect Deno to refuse each one.
// Tests that need the installed engine are skipped until Studio has installed it (Install code sandbox).
const test=require('node:test'),assert=require('node:assert/strict')
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),zlib=require('node:zlib'),crypto=require('node:crypto')
const {dataEnginePins,unzipEntry,dataEngine}=require('../web/runtime/workspace')
const installed=dataEngine(path.join(__dirname,'..','.studio-local','functions','data')).ready()

// A zip with one deflated and one stored file, built by hand.
function zip(files){
 const locals=[],central=[]
 let offset=0
 for(const [name,data,deflate] of files){
   const body=deflate?zlib.deflateRawSync(data):data,n=Buffer.from(name)
   const local=Buffer.alloc(30);local.writeUInt32LE(0x04034b50,0);local.writeUInt16LE(deflate?8:0,8);local.writeUInt32LE(body.length,18);local.writeUInt32LE(data.length,22);local.writeUInt16LE(n.length,26)
   const entry=Buffer.alloc(46);entry.writeUInt32LE(0x02014b50,0);entry.writeUInt16LE(deflate?8:0,10);entry.writeUInt32LE(body.length,20);entry.writeUInt32LE(data.length,24);entry.writeUInt16LE(n.length,28);entry.writeUInt32LE(offset,42)
   locals.push(local,n,body);central.push(entry,n);offset+=30+n.length+body.length
 }
 const dir=Buffer.concat(central),end=Buffer.alloc(22)
 end.writeUInt32LE(0x06054b50,0);end.writeUInt16LE(files.length,8);end.writeUInt16LE(files.length,10);end.writeUInt32LE(dir.length,12);end.writeUInt32LE(offset,16)
 return Buffer.concat([...locals,dir,end])
}
test('the zip reader extracts one entry, stored or deflated',()=>{
 const program=crypto.randomBytes(5000),archive=zip([['readme.txt',Buffer.from('hi'),false],['deno',program,true]])
 assert.deepEqual(unzipEntry(archive,'deno'),program)
 assert.equal(String(unzipEntry(archive,'readme.txt')),'hi')
 assert.throws(()=>unzipEntry(archive,'deno.exe'),/not in the archive/)
 assert.throws(()=>unzipEntry(Buffer.from('nope'),'deno'),/Not a zip/)
})
test('every platform and file of the data engine is pinned',()=>{
 const pins=dataEnginePins()
 assert.deepEqual(Object.keys(pins.deno).sort(),['darwin-arm64','darwin-x64','linux-arm64','linux-x64','win32-x64'])
 for(const d of Object.values(pins.deno))assert.match(d.archive+d.binary,/^[a-f0-9]{128}$/)
 for(const name of ['pyodide.asm.wasm','python_stdlib.zip','pyodide-lock.json'])assert.ok(pins.files.some(f=>f.name===name))
 for(const lib of ['numpy','pandas','matplotlib'])assert.ok(pins.files.some(f=>f.name.startsWith(lib+'-')&&/^https:\/\/cdn\.jsdelivr\.net\/pyodide\//.test(f.url)))
})

function workspaces(t){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'studio-data-'))
 const ws=require('../backend/sandbox').sandboxes(dir)
 t.after(()=>{for(const id of fs.readdirSync(path.join(dir,'agent-runs')).filter(n=>/^[a-f0-9]{32}$/.test(n)))ws.remove(id);fs.rmSync(dir,{recursive:true,force:true,maxRetries:20,retryDelay:150})})
 return {ws,dir}
}
const signal=()=>AbortSignal.timeout(170000)
test('pandas, matplotlib and Excel run in the data engine, and later runs reuse it',{skip:!installed&&'data engine not installed'},async t=>{
 const {ws}=workspaces(t),id=ws.create()
 ws.write(id,'prices.csv','day,a,b\n1,10,20\n2,11,19\n3,12,21\n4,13,22\n')
 const code=['import pandas as pd, matplotlib.pyplot as plt','df = pd.read_csv("prices.csv", index_col="day")','print(round(df.pct_change().corr().loc["a","b"], 3))',
   'df.plot(); plt.savefig("chart.png")','df.to_excel("report.xlsx")'].join('\n')
 const first=await ws.runPython(id,code,signal())
 assert.equal(first.ok,true,first.stderr)
 assert.equal(first.engine,'data')
 assert.match(first.stdout,/^-?\d\.\d+/)
 assert.deepEqual(first.files.map(f=>f.name).sort(),['chart.png','report.xlsx'])
 assert.deepEqual(ws.read(id,'chart.png').data.subarray(1,4).toString(),'PNG')
 const second=await ws.runPython(id,'import pandas as pd\nprint(pd.read_excel("report.xlsx").shape)',signal())
 assert.equal(second.stdout.trim(),'(4, 3)')
 assert.ok(second.seconds<first.seconds)
 // Programs without the data libraries keep using the general sandbox; deletions come back to the task folder.
 const plain=await ws.runPython(id,'import os\nos.remove("prices.csv")\nprint(sorted(os.listdir()))',signal())
 assert.equal(plain.engine,undefined)
 assert.ok(!ws.list(id).some(f=>f.name==='prices.csv'))
 const removed=await ws.runPython(id,'import os, numpy\nos.remove("chart.png")',signal())
 assert.equal(removed.ok,true,removed.stderr)
 assert.ok(!ws.list(id).some(f=>f.name==='chart.png'))
})
test('code uses the web through Studio: each call is answered by the host, and errors come back to Python',{skip:!installed&&'data engine not installed'},async t=>{
 const {ws}=workspaces(t),id=ws.create(),asked=[]
 const bridge=async(name,args)=>{
   asked.push([name,args])
   if(name==='search')return {text:'[1] Result for '+args.query}
   if(name==='tables')return {tables:[{caption:'',rows:[['Year','Name'],['2004','David Gross']],links:[['',''],['','https://w.example/Gross']]}]}
   if(name==='read'){if(args.url.includes('bad'))throw Error('bad.example answered 404.');return {text:'Chapter 1\n\nCall me Ishmael. '.repeat(3)}}
   return {data:Buffer.from('a,b\n1,2\n').toString('base64')}
 }
 const code=['import studio','print(studio.web_search("moby dick"))','print(studio.read_page("https://a.example/").count("Ishmael"))',
   'studio.download("https://a.example/x.csv", "data/x.csv")','t = studio.tables("https://a.example/list")[0]','print(t["rows"][1][1], t["links"][1][1])','try:','    studio.read_page("https://bad.example/")','except RuntimeError as e:','    print("error:", e)'].join('\n')
 const r=await ws.runPython(id,code,signal(),undefined,bridge)
 assert.equal(r.ok,true,r.stderr)
 assert.equal(r.engine,'data')
 assert.deepEqual(r.stdout.trim().split('\n'),['[1] Result for moby dick','3','David Gross https://w.example/Gross','error: bad.example answered 404.'])
 assert.equal(ws.read(id,'data/x.csv').data.toString(),'a,b\n1,2\n')
 assert.deepEqual(asked.map(a=>a[0]),['search','read','download','tables','read'])
 // Without a bridge, the program gets a clear error instead of hanging.
 const off=await ws.runPython(id,'import studio\nstudio.web_search("x")',signal())
 assert.equal(off.ok,false)
 assert.match(off.stderr,/not available for this agent/)
})
test('code that escapes Python reaches nothing outside its task',{skip:!installed&&'data engine not installed'},async t=>{
 const {ws,dir}=workspaces(t),id=ws.create(),other=ws.create()
 ws.write(other,'secret.txt','other task')
 const outside=path.join(dir,'outside.txt'),pwned=path.join(dir,'pwned.txt')
 fs.writeFileSync(outside,'host secret')
 const unix=p=>p.replace(/\\/g,'/')
 const otherFile=unix(path.join(dir,'agent-runs',other,'work','secret.txt'))
 const run=async code=>{const r=await ws.runPython(id,'import numpy\n'+code,signal());return r.stdout+r.stderr+(r.note||'')}
 const attempts={
   'read a file outside the task':'import js\nprint(js.Deno.readTextFileSync("'+unix(outside)+'"))',
   'read another task':'import js\nprint(js.Deno.readTextFileSync("'+otherFile+'"))',
   'list the computer':'import js\nprint([e.name for e in js.Deno.readDirSync("'+unix(os.homedir())+'")])',
   'write outside the task':'import js\njs.Deno.writeTextFileSync("'+unix(pwned)+'", "x")',
   'environment':'import js\nprint(js.Deno.env.toObject())',
   'start a program':'import js\nprint(js.eval("new Deno.Command(\''+(process.platform==='win32'?'cmd.exe':'/bin/sh')+'\').outputSync()"))',
   'native library':'import js\nprint(js.eval("Deno.dlopen(\''+(process.platform==='win32'?'kernel32.dll':'libc.so.6')+'\', {})"))',
   'Function constructor':'import js\nprint(js.Object.constructor("return Deno.readTextFileSync(\''+unix(outside)+'\')")())',
   'ctypes into Emscripten':'import ctypes\nf = ctypes.CDLL(None).emscripten_run_script_string\nf.restype = ctypes.c_char_p\nprint(f(b"Deno.readTextFileSync(\''+unix(outside).replace(/'/g,"\\'")+'\')"))',
   'sockets':'import socket\nsocket.create_connection(("example.com", 80), timeout=3)'
 }
 for(const [label,code] of Object.entries(attempts)){
   const output=await run(code)
   assert.doesNotMatch(output,/host secret|other task/,label)
   assert.doesNotMatch(output,/PATH|SystemRoot|HOME=/,label)
 }
 assert.ok(!fs.existsSync(pwned))
 // Network: the request is refused by Deno, not merely unreachable.
 await run('import js\njs.eval("globalThis.net = \'pending\'; fetch(\'https://example.com\').then(r => globalThis.net = \'status \' + r.status, e => globalThis.net = String(e))")')
 await new Promise(r=>setTimeout(r,1500))
 assert.match(await run('import js\nprint(js.globalThis.net)'),/NotCapable|Requires net access/)
 // After all of that, including a fatal error inside Pyodide, the next run works.
 const after=await ws.runPython(id,'import numpy as np\nprint(np.arange(4).sum())',signal())
 assert.equal(after.stdout.trim(),'6',after.stderr)
})
test('a program over its time limit is stopped and the next run starts fresh',{skip:!installed&&'data engine not installed'},async t=>{
 const {ws}=workspaces(t),id=ws.create()
 const stuck=await ws.runPython(id,'import numpy\nwhile True: pass',signal(),5)
 assert.equal(stuck.ok,false)
 assert.match(stuck.note,/longer than 5 seconds/)
 const next=await ws.runPython(id,'import numpy\nprint("again")',signal())
 assert.equal(next.stdout.trim(),'again',next.stderr)
})
test('a deployed agent runs pandas in the data engine from the package sandbox',{skip:!installed&&'data engine not installed'},async t=>{
 const remote=require('../web/runtime/remote')
 const spec=remote.deploymentSpec({name:'Data',nodes:[{id:'i',type:'input'},{type:'agent',id:'a',name:'Analyst',model:'gpt-4.1',toolMode:'Autonomous'},{type:'output',id:'o'}],edges:[['i','a'],['a','o']]})
 const folder=fs.mkdtempSync(path.join(os.tmpdir(),'studio-deployed-data-'))
 Object.assign(spec,{threads:new Map(),pending:new Map()})
 remote.agentRunSpace(spec,{SANDBOX_DIR:path.join(__dirname,'..','.studio-local','functions')},folder,(id,name)=>'/files/'+id+'/'+name)
 t.after(()=>{for(const id of fs.readdirSync(folder).filter(n=>/^[a-f0-9]{32}$/.test(n)))spec.workspaces.remove(id);fs.rmSync(folder,{recursive:true,force:true,maxRetries:20,retryDelay:150})})
 const code='import pandas as pd, matplotlib.pyplot as plt\npd.Series([1, 4, 9]).plot()\nplt.savefig("chart.png")\nprint(pd.Series([1, 4, 9]).sum())'
 let instructions='',output=''
 const replies=[{calls:[{name:'run_python',input:{code},id:'1'}]},{calls:[{name:'share_file',input:{path:'chart.png',description:'Chart'},id:'2'}]},{text:'Made the chart.'}]
 const generate=async r=>{
   instructions=JSON.stringify(r).slice(0,20000)
   const results=r.conversation.at(-1)?.results
   if(results?.[0]&&!output)output=results[0].content
   return replies.shift()
 }
 const out=await remote.runConversation(spec,{message:'Chart the squares'},AbortSignal.timeout(170000),generate,{},undefined,()=>{},()=>{})
 assert.match(instructions,/It has NumPy, pandas and matplotlib/)
 assert.match(output,/14/)
 assert.match(out.answer,/Download · chart\.png · Chart → \/files\/[a-f0-9]{32}\/chart\.png/)
})
