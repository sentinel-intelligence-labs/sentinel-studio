// Workspaces and the code sandbox for autonomous agents. Runs on the Studio server and inside deployed agents:
// deploy.js copies these functions into a package's runtime.cjs, so each keeps its requires and constants inside.
// Each task gets a private folder. Code runs in CPython compiled to WebAssembly (WASI) under wasmtime: it sees only
// the task's own folders, has no network, and stops at its time, memory and output limits.

// The sandbox files, pinned by SHA-256. wasmtime's archive and the binary inside it are both checked.
function sandboxPins(){
 const gh='https://github.com/'
 const wasmtime=(arch,os,archive,binary)=>({url:gh+'bytecodealliance/wasmtime/releases/download/v51.0.2/wasmtime-v51.0.2-'+arch+'-'+os+(os==='windows'?'.zip':'.tar.xz'),archive,
   entry:'wasmtime-v51.0.2-'+arch+'-'+os+'/wasmtime'+(os==='windows'?'.exe':''),binary})
 return {
   wasmtime:{
     'win32-x64':wasmtime('x86_64','windows','a6f7ecb37e22c52475e2a42577cb3b6ddc6ed5e87647db59a871f18ecb5675bf','7442de3425eea8e3ddb037ab20a48cfe3934fa4e440bb77bb109228bf6353115'),
     'linux-x64':wasmtime('x86_64','linux','e612cc8230a5c48671944e35d5f49ebe485c4280ab5caed201ec52b6e5f6ebfe','350f6263d388ba8ecfbdaa4e5cdd1d8bf6e4701ef77d4edd494292e142cacf61'),
     'linux-arm64':wasmtime('aarch64','linux','fdf4d72d805860fe370c1f97d4ff92558525f817a58d0f0020add8479bc6f875','fe201699c53e1a4031a62052c6bb012bb895ffe35ff123399fba2ae1d13b76ea'),
     'darwin-x64':wasmtime('x86_64','macos','510bc1f89269edaeac11f2d030cc90fe72775f8a854eb0b80ac3f82823390d5e','0882f1858a8e0048013baff6690a6f2fc5f85317f09f36e6915867a284f97bb7'),
     'darwin-arm64':wasmtime('aarch64','macos','69412c86047507c7d450f50e225f2ef5225b1b6488243e028d82e20a7445e601','514d365cb6a6a0c461e31a1f6e7eb95fac0e0411f456dfb6bf9e46837d3ecada')
   },
   // QuickJS for JavaScript code steps.
   quickjs:{url:gh+'quickjs-ng/quickjs/releases/download/v0.18.0/qjs-wasi.wasm',sha:'2c218412cb8b17e46ee91bea7556ec38f5b9b6bd6312fddd3ceeed14aa71eaaa'},
   python:{url:gh+'vmware-archive/webassembly-language-runtimes/releases/download/python/3.12.0%2B20231211-040d5a6/python-3.12.0.wasm',sha:'e5dc5a398b07b54ea8fdb503bf68fb583d533f10ec3f930963e02b9505f7a763'},
   // Pure-Python packages, both MIT licensed.
   packages:[
     {name:'openpyxl-3.1.5-py2.py3-none-any.whl',url:'https://files.pythonhosted.org/packages/c0/da/977ded879c29cbd04de313843e76868e6e13408a94ed6b987245dc7c8506/openpyxl-3.1.5-py2.py3-none-any.whl',sha:'5282c12b107bffeef825f4617dc029afaf41d0ea60823bbb665ef3079dc79de2'},
     {name:'et_xmlfile-2.0.0-py3-none-any.whl',url:'https://files.pythonhosted.org/packages/c1/8b/5fe2cc11fee489817272089c4203e679c63b570a5aaeb18d852ae3cbba6a/et_xmlfile-2.0.0-py3-none-any.whl',sha:'7a91720bc756843502c3b7504c77b8fe44217c85c537d85037f0f536151b2caa'}
   ]
 }
}

// The installed sandbox in dir (wasmtime, python.wasm, packages/), for agentWorkspaces. ready() checks every hash.
function sandboxRuntime(dir){
 const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto')
 const pins=sandboxPins(),pin=pins.wasmtime[process.platform+'-'+process.arch]
 const hash=file=>crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')
 const runtime={
   wasmtime:path.join(dir,process.platform==='win32'?'wasmtime.exe':'wasmtime'),python:path.join(dir,'python.wasm'),quickjs:path.join(dir,'qjs.wasm'),
   packages:pins.packages.map(p=>path.join(dir,'packages',p.name)),
   data:dataEngine(path.join(dir,'data'))
 }
 let checked=false
 runtime.ready=()=>{
   if(checked)return true
   try{checked=!!pin&&hash(runtime.wasmtime)===pin.binary&&hash(runtime.python)===pins.python.sha&&pins.packages.every((p,i)=>hash(runtime.packages[i])===p.sha)}catch{checked=false}
   return checked
 }
 // Python and JavaScript code steps need QuickJS as well.
 let scripts=false
 runtime.scriptsReady=()=>scripts||=runtime.ready()&&(()=>{try{return hash(runtime.quickjs)===pins.quickjs.sha}catch{return false}})()
 runtime.runScript=(op,source,input,signal)=>{
   if(!runtime.scriptsReady())throw Error('This workflow has Python or JavaScript steps. Install the code sandbox with node sandbox-install.cjs, or set SANDBOX_DIR to its folder.')
   return runScript(runtime,op,source,input,signal)
 }
 return runtime
}

// Runs a Python or JavaScript code step: the script gets the step's input as text and prints its answer. wasmtime
// gives it no files, network or environment, 64 MiB of memory and three seconds. Two run at a time.
// paths: {wasmtime, python, quickjs}. The Studio server and deployed agents both run code steps through this.
async function runScript(paths,op,source,input,signal){
 const {spawn}=require('node:child_process'),path=require('node:path')
 if(!['Python','JavaScript'].includes(op)||typeof input!=='string'||input.length>50000||typeof source!=='string'||!source.trim()||source.length>4000)throw Error('Use a script of 1–4,000 characters and input up to 50,000 characters.')
 runScript.jobs??=0
 if(runScript.jobs>=2)throw Error('Function runtime busy. Try again shortly.')
 signal?.throwIfAborted()
 const python=op==='Python'
 const args=python?[path.basename(paths.python),'-']:[path.basename(paths.quickjs),'--std','-e','std.evalScript(std.in.readAsString())']
 const payload=(python?'text = ':'const text = ')+JSON.stringify(input)+(python?'\n':';\n')+source+'\n'
 // Python ends its traceback with the error; QuickJS prints the error first, then the stack.
 const failure=error=>{
   const lines=error.trim().split('\n').map(l=>l.trim()).filter(Boolean)
   return (python?lines.slice(-2):lines.filter(l=>!l.startsWith('at ')).slice(0,2)).join(' ').slice(0,350)
 }
 runScript.jobs++
 try{return await new Promise((resolve,reject)=>{
   const child=spawn(paths.wasmtime,['run','-W','max-memory-size=67108864','-W','timeout=3s','-W','fuel=1500000000',...args],{
     cwd:path.dirname(paths.python),windowsHide:true,env:process.platform==='win32'?{SystemRoot:process.env.SystemRoot,TEMP:process.env.TEMP}:{},stdio:['pipe','pipe','pipe'],...(signal?{signal}:{})
   })
   let error='',out='',stopped=''
   const stop=reason=>{stopped=reason;child.kill()}
   const timer=setTimeout(()=>stop('Function timed out.'),9000)
   child.on('error',()=>{clearTimeout(timer);reject(Error('Cannot run the function. Check runtime installation.'))})
   child.stdout.setEncoding('utf8');child.stderr.setEncoding('utf8')
   child.stdout.on('data',s=>{out+=s;if(out.length>50000)stop('Function output exceeds 50,000 characters.')})
   child.stderr.on('data',s=>{if(error.length<4000)error+=s})
   child.on('close',code=>{
     clearTimeout(timer)
     if(stopped)return reject(Error(stopped))
     if(code!==0||/Traceback \(most recent/.test(error))return reject(Error(/fuel|interrupt|timeout/i.test(error)?'Function exceeded its execution limit.':'Function failed. '+failure(error)))
     if(!out.trim())return reject(Error('Print a result with print(...).'))
     resolve(out.replace(/\r?\n$/,''))
   })
   child.stdin.on('error',()=>{})
   child.stdin.end(payload)
 })}finally{runScript.jobs--}
}

// Downloads the sandbox for this computer into dir and checks every file. Used by a package's sandbox-install.cjs.
async function installSandbox(dir,options={}){
 const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),{execFileSync}=require('node:child_process')
 const pins=sandboxPins(),pin=pins.wasmtime[process.platform+'-'+process.arch]
 if(!pin)throw Error('The code sandbox supports Linux and macOS (x64 or arm64) and Windows x64.')
 const hash=buf=>crypto.createHash('sha256').update(buf).digest('hex')
 async function get(url,sha,target){
   if(fs.existsSync(target)&&hash(fs.readFileSync(target))===sha)return
   const response=await fetch(url,{signal:AbortSignal.timeout(300000)})
   if(!response.ok)throw Error('Download failed: '+url)
   const body=Buffer.from(await response.arrayBuffer())
   if(hash(body)!==sha)throw Error('File verification failed: '+url)
   fs.mkdirSync(path.dirname(target),{recursive:true})
   fs.writeFileSync(target+'.tmp',body);fs.renameSync(target+'.tmp',target)
 }
 fs.mkdirSync(dir,{recursive:true})
 await get(pins.python.url,pins.python.sha,path.join(dir,'python.wasm'))
 await get(pins.quickjs.url,pins.quickjs.sha,path.join(dir,'qjs.wasm'))
 for(const p of pins.packages)await get(p.url,p.sha,path.join(dir,'packages',p.name))
 const binary=path.join(dir,process.platform==='win32'?'wasmtime.exe':'wasmtime')
 if(!(fs.existsSync(binary)&&hash(fs.readFileSync(binary))===pin.binary)){
   const archive=path.join(dir,process.platform==='win32'?'wasmtime.zip':'wasmtime.tar.xz')
   await get(pin.url,pin.archive,archive)
   const unpack=path.join(dir,'unpack')
   fs.rmSync(unpack,{recursive:true,force:true});fs.mkdirSync(unpack)
   // On Windows, the system's bsdtar: another tar.exe on PATH (Git's GNU tar) cannot open zip files.
   execFileSync(process.platform==='win32'?path.join(process.env.SystemRoot||'C:\\Windows','System32','tar.exe'):'tar',[process.platform==='win32'?'-xf':'-xJf',archive,'-C',unpack,pin.entry],{windowsHide:true})
   const extracted=path.join(unpack,pin.entry)
   if(hash(fs.readFileSync(extracted))!==pin.binary)throw Error('wasmtime failed verification.')
   fs.renameSync(extracted,binary);fs.chmodSync(binary,0o755)
   fs.rmSync(unpack,{recursive:true,force:true});fs.rmSync(archive,{force:true})
 }
 if(!sandboxRuntime(dir).ready())throw Error('Check the code sandbox files.')
 if(options.data!==false)await installDataEngine(path.join(dir,'data'))
}

// The data engine: CPython 3.14 in Pyodide with NumPy, pandas and matplotlib compiled to WebAssembly, run by Deno.
// Pyodide is not a security boundary (Python can reach JavaScript), so Deno's permissions are: the engine runs with
// read access to the engine files and one task folder, write access to that task's work and tmp folders, and no
// network, environment, programs or native libraries. Every file is pinned by SHA-256.
function dataEnginePins(){
 const deno=(target,archive,binary)=>({url:'https://github.com/denoland/deno/releases/download/v2.9.9/deno-'+target+'.zip',archive,binary,entry:target.includes('windows')?'deno.exe':'deno'})
 const cdn='https://cdn.jsdelivr.net/pyodide/v314.0.8/full/'
 return {
   deno:{
     'win32-x64':deno('x86_64-pc-windows-msvc','efdeb5d780faba02b4af2dddaaae6b360c188f97f0e43774df56e0240b7aeade','0c4af03c7512cd49fb3133539a75d4df13359ea4dc60fbf0029c8303ec061b88'),
     'linux-x64':deno('x86_64-unknown-linux-gnu','96d071a7efe3104f3aab665ea4cfd7be8268a9b0e1ecdb4648b0108da91dd909','db2a5857522380eb5181819a52be76d0d2dec03145873e0da95a322bf9ebd730'),
     'linux-arm64':deno('aarch64-unknown-linux-gnu','038787cef2029b4c8260abfea17bbfd7b7af2d62e023d4d629d0006848c36df1','f09244447cc8b457198f4979fd1533b7ad6d65816ac5260aecbe8d1d508e12a5'),
     'darwin-x64':deno('x86_64-apple-darwin','a9b39ef1fb1839eb3a5c37573f3967ce43be4ea0cc0592cacec7a924b2f9e6cb','020cfa102189d8da4f8d4f0b74490edec1d8211033a55af2eba144740b51a9f1'),
     'darwin-arm64':deno('aarch64-apple-darwin','09a92f9c78ae8f6215631156dd5585f038aa81f9e20d185d6f8a7dcfe925e17f','ae2721a7c8ab143131475fe3c28f36ac8b8a0fc0570821cb441e39e2f9e7f98d')
   },
   // Pyodide 314.0.8 and the packages NumPy, pandas and matplotlib need (BSD, MIT, Apache, PSF and HPND licenses).
   files:[
     ['pyodide.mjs','1bb8cc14f9405aaa7cd4e00c12edd0a8539de9cc026618d6ee5a9663f367dc70'],
     ['pyodide.asm.mjs','22514b8be6980e28a02c8b1d6387ce8dfe666fc4edf8d547cff5dce29ff4d972'],
     ['pyodide.asm.wasm','e14d49ceca9b4a0e274ea918f3a898de2d3880b6e5573a6cfe1a2267ecc70329'],
     ['python_stdlib.zip','2bd3394a145bfbbe5bbc9d9d6ab9136abbb986c6fef6c142b3a2962227aa5c28'],
     ['pyodide-lock.json','5dc2fc119108bc148c7457dc86e7675b5c87e1cafd420b9c34c1eaef7b36c010'],
     ['numpy-2.4.6-cp314-cp314-pyemscripten_2026_0_wasm32.whl','a292c1f5d7d8a2208cd5e94fc467604c131cabcd2fc14fed6eefde121e7fabdf'],
     ['pandas-3.0.2-cp314-cp314-pyemscripten_2026_0_wasm32.whl','45ff57772cc2f366a8582c7d3097cc4e6676342ecd5a3c08184a43462d5a02ae'],
     ['matplotlib-3.10.8-cp314-cp314-pyemscripten_2026_0_wasm32.whl','722857932f8f62eac64f8439af15c94d427f9fb945f9590cd242805c983d2d54'],
     ['python_dateutil-2.9.0.post0-py2.py3-none-any.whl','9b13365edf9c188f570baf9c540bbb3029ada2a2dacb9694b3659941693ee9e5'],
     ['pytz-2026.1.post1-py2.py3-none-any.whl','b8249d6450146e0b61e6d710dc02ebb35a904796c4c2f97fe87d4ac5872db36a'],
     ['contourpy-1.3.3-cp314-cp314-pyemscripten_2026_0_wasm32.whl','0ac15ebf9f820d2d1c3526388aa2818b631cb6c4aae1682efd6b4cc12c1f302c'],
     ['cycler-0.12.1-py3-none-any.whl','8ee450085f15b47f78b034d60059af6a3649e98fa5dde073363437742cc0b4ea'],
     ['fonttools-4.62.1-py3-none-any.whl','0d1516e073fd0a8d8e6d9af46417b6a26209a42518024a18f7085e72d2599605'],
     ['kiwisolver-1.5.0-cp314-cp314-pyemscripten_2026_0_wasm32.whl','47781998156721147c128a3c74547d5703e0e3cc454d8203e629339368308a93'],
     ['packaging-26.1-py3-none-any.whl','565acbbea54da30348b6d68b6a54373e6f777987db9f1db6966b4b3a5060d303'],
     ['pillow-12.2.0-cp314-cp314-pyemscripten_2026_0_wasm32.whl','e29838b7a756e4ee0f27a9cfa9a387ee0dfa2e9dd44be2dd595130b9f9d93ac3'],
     ['pyparsing-3.3.2-py3-none-any.whl','f0dd8225b5f8e945980b400bd465b4b90cb0498a2eede0d9dbea98372f6110c5'],
     ['six-1.17.0-py2.py3-none-any.whl','228c50f73aa7addf2c2ccf2979c256802a59ab69cad8152b31b9443cc8140f42']
   ].map(([name,sha])=>({name,sha,url:cdn+name})),
   libraries:'NumPy 2.4, pandas 3.0 and matplotlib 3.10',
   // Larger libraries (about 44 MB together), downloaded the first time a program imports them, by the module it
   // imports. SciPy, scikit-learn, statsmodels and polars come with Pyodide; seaborn is pure Python from PyPI and
   // needs NumPy, pandas and matplotlib loaded for it. BSD and MIT licenses.
   extraFiles:Object.fromEntries([
     ['scipy-1.18.0-cp314-cp314-pyemscripten_2026_0_wasm32.whl','17ee329a957863516d1bb6a6aaa0c60576fac027e9cd3d43de27f58b5b599b50'],
     ['scikit_learn-1.8.0-cp314-cp314-pyemscripten_2026_0_wasm32.whl','432f560f54c5283d13e9d7c11dddc8bdf2f15aec326cc1d7314f600786154181'],
     ['joblib-1.5.3-py3-none-any.whl','fb2860ff70d0b6b43a3df5e3ce52d3a938ad2fcacd80a3f2f3f37e930843e607'],
     ['threadpoolctl-3.6.0-py3-none-any.whl','3521783ffb6bf212e03fb67ec1955af206d6ba7ea09ac21f200875077bbbe7c2'],
     ['statsmodels-0.14.6-cp314-cp314-pyemscripten_2026_0_wasm32.whl','8ee50091810f8ac540a4b94eeba777028cfe8200a78bc5367ea01ad2d6a3a951'],
     ['patsy-1.0.2-py2.py3-none-any.whl','64e931013dc7c23d2661327531b04c4370605cd439cdee4bb1a55846c5f41771'],
     ['polars-1.33.1-cp314-cp314-pyemscripten_2026_0_wasm32.whl','5131b0d5c92c7a24fe904c3c48c3dc2be16be9a8cae77a2cff064136346b7fab'],
     ['lxml-6.1.3-cp314-cp314-pyemscripten_2026_0_wasm32.whl','6a0b98f57a538cb6af4868c3499efec2bb52f7ed59fed94b7fbf195d6e40281f'],
     ['typing_extensions-4.15.0-py3-none-any.whl','4fec68770a05408e668a4fa53d6bf4f0f684b9dacf820c7c5d6e97d3ad225e29'],
     ['charset_normalizer-3.4.7-py3-none-any.whl','9e437ef92fa51f06eedeb1ef092c0a887bd24fe0d40b1e900191117ce1653121']
   ].map(([name,sha])=>[name,{sha,url:cdn+name}]).concat([
     // Word, PowerPoint and PDF files: python-docx and python-pptx (MIT), XlsxWriter (BSD), reportlab and pypdf (BSD).
     ['python_docx-1.2.0-py3-none-any.whl',{sha:'3fd478f3250fbbbfd3b94fe1e985955737c145627498896a8a6bf81f4baf66c7',url:'https://files.pythonhosted.org/packages/d0/00/1e03a4989fa5795da308cd774f05b704ace555a70f9bf9d3be057b680bcf/python_docx-1.2.0-py3-none-any.whl',pure:true,preload:'import lxml, typing_extensions'}],
     ['python_pptx-1.0.2-py3-none-any.whl',{sha:'160838e0b8565a8b1f67947675886e9fea18aa5e795db7ae531606d68e785cba',url:'https://files.pythonhosted.org/packages/d9/4f/00be2196329ebbff56ce564aa94efb0fbc828d00de250b1980de1a34ab49/python_pptx-1.0.2-py3-none-any.whl',pure:true,preload:'import lxml, typing_extensions, PIL'}],
     ['xlsxwriter-3.3.7-py3-none-any.whl',{sha:'84de3a3305e003b4d5a8dfaa48af9b62dc0f3c8a216bda967d032e9e6ec738ae',url:'https://files.pythonhosted.org/packages/ec/ae/fff452ce6310e87e8b94ea9b941123320b0b1567367466afab7c9ef8d60c/xlsxwriter-3.3.7-py3-none-any.whl',pure:true}],
     ['reportlab-4.4.10-py3-none-any.whl',{sha:'5abc815746ae2bc44e7ff25db96814f921349ca814c992c7eac3c26029bf7c24',url:'https://files.pythonhosted.org/packages/8a/2e/e1798b8b248e1517e74c6cdf10dd6edd485044e7edf46b5f11ffcc5a0add/reportlab-4.4.10-py3-none-any.whl',pure:true,preload:'import PIL, charset_normalizer'}],
     ['pypdf-7.4.2-py3-none-any.whl',{sha:'50c057d2928b337757944aff50d9da4f72666381f9f94f3684f490f1380bd3f7',url:'https://files.pythonhosted.org/packages/22/9e/d1dfa9f3fe72390050fff365c34137aab93f9d46771046fdd33ba0281ada/pypdf-7.4.2-py3-none-any.whl',pure:true}],
['seaborn-0.13.2-py3-none-any.whl',{sha:'636f8336facf092165e27924f223d3c62ca560b1f2bb5dff7ab7fad265361987',url:'https://files.pythonhosted.org/packages/83/11/00d3c3dfc25ad54e731d91449895a79e4bf2384dc3ac01809010ba88f6d5/seaborn-0.13.2-py3-none-any.whl',pure:true,preload:'import numpy, pandas, matplotlib'}]])),
   extras:{
     scipy:['scipy-1.18.0-cp314-cp314-pyemscripten_2026_0_wasm32.whl'],
     sklearn:['scipy-1.18.0-cp314-cp314-pyemscripten_2026_0_wasm32.whl','joblib-1.5.3-py3-none-any.whl','threadpoolctl-3.6.0-py3-none-any.whl','scikit_learn-1.8.0-cp314-cp314-pyemscripten_2026_0_wasm32.whl'],
     statsmodels:['scipy-1.18.0-cp314-cp314-pyemscripten_2026_0_wasm32.whl','patsy-1.0.2-py2.py3-none-any.whl','statsmodels-0.14.6-cp314-cp314-pyemscripten_2026_0_wasm32.whl'],
     polars:['polars-1.33.1-cp314-cp314-pyemscripten_2026_0_wasm32.whl'],
     seaborn:['seaborn-0.13.2-py3-none-any.whl'],
     docx:['lxml-6.1.3-cp314-cp314-pyemscripten_2026_0_wasm32.whl','typing_extensions-4.15.0-py3-none-any.whl','python_docx-1.2.0-py3-none-any.whl'],
     pptx:['lxml-6.1.3-cp314-cp314-pyemscripten_2026_0_wasm32.whl','typing_extensions-4.15.0-py3-none-any.whl','xlsxwriter-3.3.7-py3-none-any.whl','python_pptx-1.0.2-py3-none-any.whl'],
     xlsxwriter:['xlsxwriter-3.3.7-py3-none-any.whl'],
     reportlab:['charset_normalizer-3.4.7-py3-none-any.whl','reportlab-4.4.10-py3-none-any.whl'],
     pypdf:['pypdf-7.4.2-py3-none-any.whl'],
     lxml:['lxml-6.1.3-cp314-cp314-pyemscripten_2026_0_wasm32.whl']
   }
 }
}
// One file out of a zip archive, so installing needs no unzip tool. Stored or deflated entries.
function unzipEntry(zip,name,maxBytes){
 const zlib=require('node:zlib')
 let end=zip.length-22
 while(end>=0&&zip.readUInt32LE(end)!==0x06054b50)end--
 if(end<0)throw Error('Not a zip archive.')
 let at=zip.readUInt32LE(end+16)
 for(let i=0,n=zip.readUInt16LE(end+10);i<n;i++){
   if(zip.readUInt32LE(at)!==0x02014b50)throw Error('Damaged zip archive.')
   const method=zip.readUInt16LE(at+10),size=zip.readUInt32LE(at+20),nameLength=zip.readUInt16LE(at+28),local=zip.readUInt32LE(at+42)
   if(zip.toString('utf8',at+46,at+46+nameLength)===name){
     if(zip.readUInt32LE(local)!==0x04034b50)throw Error('Damaged zip archive.')
     const start=local+30+zip.readUInt16LE(local+26)+zip.readUInt16LE(local+28),data=zip.subarray(start,start+size)
     if(maxBytes!==undefined){
       const length=zip.readUInt32LE(at+24)
       if(length>maxBytes||data.length!==size||method!==0&&method!==8)throw Error('Invalid or oversized zip entry.')
       const bytes=method===0?data:zlib.inflateRawSync(data,{maxOutputLength:Math.max(1,length)})
       if(bytes.length!==length||zlib.crc32(bytes)!==zip.readUInt32LE(at+16))throw Error('Damaged zip entry.')
       return bytes
     }
     if(method===0)return Buffer.from(data)
     if(method===8)return zlib.inflateRawSync(data)
     throw Error('Unsupported zip compression.')
   }
   at+=46+nameLength+zip.readUInt16LE(at+30)+zip.readUInt16LE(at+32)
 }
 throw Error(name+' is not in the archive.')
}
// The installed data engine in dir (deno, pyodide/), for agentWorkspaces. ready() checks every hash once.
function dataEngine(dir){
 const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto')
 const pins=dataEnginePins(),pin=pins.deno[process.platform+'-'+process.arch]
 const hash=file=>crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')
 const engine={dir,deno:path.join(dir,process.platform==='win32'?'deno.exe':'deno'),pyodide:path.join(dir,'pyodide'),runner:path.join(dir,'runner.mjs'),libraries:pins.libraries}
 let checked=false
 engine.ready=()=>{
   if(checked)return true
   try{checked=!!pin&&hash(engine.deno)===pin.binary&&pins.files.every(f=>hash(path.join(engine.pyodide,f.name))===f.sha)}catch{checked=false}
   return checked
 }
 // The runner is Studio's own code: rewritten when it differs, outside the folders a run can write.
 engine.prepare=()=>{
   const text='('+dataEngineRunner.toString()+')()\n'
   try{if(fs.readFileSync(engine.runner,'utf8')===text)return}catch{}
   fs.writeFileSync(engine.runner+'.tmp',text);fs.renameSync(engine.runner+'.tmp',engine.runner)
 }
 return engine
}
// Downloads the data engine for this computer into dir (about 70 MB) and checks every file.
async function installDataEngine(dir){
 const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto')
 const pins=dataEnginePins(),pin=pins.deno[process.platform+'-'+process.arch]
 if(!pin)throw Error('The data engine supports Linux and macOS (x64 or arm64) and Windows x64.')
 const hash=buf=>crypto.createHash('sha256').update(buf).digest('hex')
 async function get(url,sha){
   const response=await fetch(url,{signal:AbortSignal.timeout(600000)})
   if(!response.ok)throw Error('Download failed: '+url)
   const body=Buffer.from(await response.arrayBuffer())
   if(hash(body)!==sha)throw Error('File verification failed: '+url)
   return body
 }
 const put=(target,body)=>{fs.mkdirSync(path.dirname(target),{recursive:true});fs.writeFileSync(target+'.tmp',body);fs.renameSync(target+'.tmp',target)}
 for(const f of pins.files){
   const target=path.join(dir,'pyodide',f.name)
   if(fs.existsSync(target)&&hash(fs.readFileSync(target))===f.sha)continue
   put(target,await get(f.url,f.sha))
 }
 const binary=path.join(dir,process.platform==='win32'?'deno.exe':'deno')
 if(!(fs.existsSync(binary)&&hash(fs.readFileSync(binary))===pin.binary)){
   const program=unzipEntry(await get(pin.url,pin.archive),pin.entry)
   if(hash(program)!==pin.binary)throw Error('Deno failed verification.')
   put(binary,program);fs.chmodSync(binary,0o755)
 }
 if(!dataEngine(dir).ready())throw Error('Check the data engine files.')
}
// Programs that import these run in the data engine: its bundled libraries and every extra it downloads.
const dataModules=['numpy','pandas','matplotlib','PIL','studio',...Object.keys(dataEnginePins().extras)].join('|')
const dataImports=new RegExp('^[ \\t]*(?:import[ \\t]+[^\\n#]*\\b(?:'+dataModules+')\\b|from[ \\t]+(?:'+dataModules+')\\b)','m')
// The larger libraries a program imports (dataEnginePins().extras), downloaded once into the engine's folder and
// checked. Returns the pure-Python wheels to put on the path and the imports to load for them first.
const verifiedExtras=new Set()
async function dataExtras(engine,code,allowDownload=true){
 const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto')
 const pins=dataEnginePins(),tops=new Set()
 for(const m of String(code).matchAll(/^[ \t]*(?:from[ \t]+([A-Za-z_]\w*)|import[ \t]+([^\n#]+))/gm))
   (m[1]?[m[1]]:m[2].split(',').map(part=>part.trim().split(/[\s.]/)[0])).forEach(t=>tops.add(t))
 const files=[...new Set([...tops].flatMap(t=>pins.extras[t]||[]))]
 const hash=buf=>crypto.createHash('sha256').update(buf).digest('hex')
 for(const name of files){
   const pin=pins.extraFiles[name],target=path.join(engine.pyodide,name)
   if(verifiedExtras.has(target))continue
   if(!(fs.existsSync(target)&&hash(fs.readFileSync(target))===pin.sha)){
     const library=Object.keys(pins.extras).find(t=>tops.has(t)&&pins.extras[t].includes(name))
     if(!allowDownload)throw Error(library+' is not installed and downloads are disabled. Use installed libraries such as NumPy or pandas.')
     let body
     try{
       const response=await fetch(pin.url,{signal:AbortSignal.timeout(600000)})
       if(!response.ok)throw Error('HTTP '+response.status)
       body=Buffer.from(await response.arrayBuffer())
     }catch(e){throw Error(library+' is downloaded the first time a program uses it, and the download failed ('+e.message+'). Check the internet connection, or use NumPy and pandas.')}
     if(hash(body)!==pin.sha)throw Error('The '+library+' download failed verification.')
     fs.writeFileSync(target+'.tmp',body);fs.renameSync(target+'.tmp',target)
   }
   verifiedExtras.add(target)
 }
 const pure=files.filter(name=>pins.extraFiles[name].pure)
 return {pure,preload:pure.map(name=>pins.extraFiles[name].preload).filter(Boolean).join('\n')}
}
// The program Deno runs for one task (written to runner.mjs). Arguments: the Pyodide folder and the task folder.
// Each line on stdin runs tmp/main.py with the task's files at /work; tmp/result.json gets the output and "done"
// follows on stdout. Imported libraries stay loaded between runs of the same task.
async function dataEngineRunner(){
 const [engine,task]=Deno.args
 const sep=engine.includes('\\')?'\\':'/',join=(...p)=>p.join(sep),LIMIT=100000
 const encoder=new TextEncoder(),decoder=new TextDecoder(),chunk=new Uint8Array(65536)
 let pending=''
 let out='',err=''
 const take=(s,add)=>s.length<LIMIT?s+add.slice(0,LIMIT-s.length):s
 const {loadPyodide}=await import(new URL('file:///'+join(engine,'pyodide.mjs').replace(/\\/g,'/').replace(/^\/+/,'')).href)
 const py=await loadPyodide({indexURL:join(engine,''),stdout:s=>{out=take(out,s+'\n')},stderr:s=>{err=take(err,s+'\n')}})
 const FS=py.FS,wheels=new Set()
 FS.mkdirTree('/pkgs')
 // A deprecation inside matplotlib's own plotting code would otherwise follow every chart.
 py.runPython('import os, sys, warnings\nos.environ["MPLBACKEND"] = "Agg"\nos.environ["HOME"] = "/work"\nwarnings.filterwarnings("ignore", message="The [xy] parameter as float was deprecated")')
 // Code can use the web through Studio: "import studio". Each call is a line to Studio on stdout, and the program waits
 // for the answer on stdin. Deno itself has no network permission.
 py.registerJsModule('_studio_host',{call:(name,args)=>{writeAll('call '+JSON.stringify({name,args})+'\n');const reply=readLine();if(reply===null)throw Error('Studio stopped answering.');return reply}})
 py.runPython('import sys, types, json, base64, os\ndef _studio_module():\n    import _studio_host\n    m = types.ModuleType("studio")\n    m.__doc__ = "Studio for this task: web_search(query), read_page(url), tables(url), download(url, save_as=None) and tool(name, inputs)."\n    def _call(name, **args):\n        r = json.loads(_studio_host.call(name, json.dumps(args)))\n        if "error" in r:\n            raise RuntimeError(r["error"])\n        return r\n    def web_search(query):\n        """Search the web. Returns the results as text: titles, addresses and excerpts."""\n        return _call("search", query=str(query))["text"]\n    def read_page(url):\n        """The readable text of a web page (the whole page, up to about 500,000 characters)."""\n        return _call("read", url=str(url))["text"]\n    def tables(url):\n        """The tables of a web page: dicts with caption, rows (cell text, merged cells filled in) and links (each cell link or empty)."""\n        return _call("tables", url=str(url))["tables"]\n    def download(url, save_as=None):\n        """Download a file (up to 20 MB). Returns its bytes and, with save_as, also saves it in the workspace."""\n        data = base64.b64decode(_call("download", url=str(url))["data"])\n        if save_as:\n            folder = os.path.dirname(save_as)\n            if folder:\n                os.makedirs(folder, exist_ok=True)\n            with open(save_as, "wb") as f:\n                f.write(data)\n        return data\n    def tool(name, inputs=None, **more):\n        """Use a Studio tool by name, with its inputs as a dict or as keywords. Returns its result as text."""\n        args = dict(inputs or {})\n        args.update(more)\n        return _call("tool", name=str(name), input=args)["text"]\n    m.web_search, m.read_page, m.tables, m.download, m.tool = web_search, read_page, tables, download, tool\n    sys.modules["studio"] = m\n_studio_module()')
 const clear=dir=>{for(const name of FS.readdir(dir)){if(name==='.'||name==='..')continue;const p=dir+'/'+name;if(FS.isDir(FS.stat(p).mode)){clear(p);FS.rmdir(p)}else FS.unlink(p)}}
 async function run(){
   out='';err=''
   const result={ok:false}
   try{
     const code=await Deno.readTextFile(join(task,'tmp','main.py'))
     // Pure-Python wheels (openpyxl and packages the task installed) are unpacked, since some read their own files
     // by path, such as the blank document python-docx starts from.
     for await(const e of Deno.readDir(join(task,'pkgs'))){
       if(!e.isFile||!e.name.endsWith('.whl')||wheels.has(e.name))continue
       const dir='/pkgs/'+e.name.slice(0,-4)
       FS.writeFile(dir+'.whl',await Deno.readFile(join(task,'pkgs',e.name)))
       wheels.add(e.name)
       py.runPython('import zipfile\nzipfile.ZipFile('+JSON.stringify(dir+'.whl')+').extractall('+JSON.stringify(dir)+')\nos.remove('+JSON.stringify(dir+'.whl')+')\nsys.path.insert(0, '+JSON.stringify(dir)+')')
     }
     // Bundled packages the program imports. Nothing is downloaded.
     // tmp/preload.py names libraries that pure-Python packages such as seaborn need loaded first.
     let preload='';try{preload=await Deno.readTextFile(join(task,'tmp','preload.py'))}catch{}
     await py.loadPackagesFromImports(code+'\n'+preload,{messageCallback:()=>{},errorCallback:s=>{err=take(err,s+'\n')}})
     const before=new Map()
     async function copyIn(host,guest,rel=''){
       for await(const e of Deno.readDir(host)){
         const h=join(host,e.name),g=guest+'/'+e.name,r=rel+e.name
         if(e.isDirectory){FS.mkdirTree(g);await copyIn(h,g,r+'/')}
         else if(e.isFile){const data=await Deno.readFile(h);FS.writeFile(g,data);before.set(r,data)}
       }
     }
     FS.mkdirTree('/work');clear('/work')
     await copyIn(join(task,'work'),'/work')
     FS.writeFile('/tmp/main.py',code)
     try{
       py.runPython('os.chdir("/work"); sys.argv = ["main.py"]\nexec(compile(open("/tmp/main.py", encoding="utf-8").read(), "main.py", "exec"), {"__name__": "__main__"})')
       result.ok=true
     }catch(e){err=take(err,String(e.message||e).replace(/^PythonError: /,''))}
     try{py.runPython('import sys\nif "matplotlib.pyplot" in sys.modules: sys.modules["matplotlib.pyplot"].close("all")')}catch{}
     // Files written or changed by the program go back to the task folder; files it deleted are removed.
     const seen=new Set()
     async function copyOut(guest,host,rel=''){
       for(const name of FS.readdir(guest)){
         if(name==='.'||name==='..')continue
         const g=guest+'/'+name,h=join(host,name),r=rel+name,st=FS.stat(g)
         if(FS.isDir(st.mode)){await Deno.mkdir(h,{recursive:true});await copyOut(g,h,r+'/')}
         else if(FS.isFile(st.mode)){
           seen.add(r)
           const data=FS.readFile(g),old=before.get(r)
           if(!old||old.length!==data.length||!old.every((b,i)=>b===data[i]))await Deno.writeFile(h,data)
         }
       }
     }
     await copyOut('/work',join(task,'work'))
     for(const r of before.keys())if(!seen.has(r))await Deno.remove(join(task,'work',...r.split('/'))).catch(()=>{})
   }catch(e){err=take(err,'The data engine failed: '+String(e.message||e))}
   result.stdout=out;result.stderr=err
   await Deno.writeTextFile(join(task,'tmp','result.json'),JSON.stringify(result))
 }
 // stdin is read synchronously, so a web call from inside a running program can wait for its answer.
 function readLine(){
   while(!pending.includes('\n')){
     const n=Deno.stdin.readSync(chunk)
     if(n===null)return null
     pending+=decoder.decode(chunk.subarray(0,n),{stream:true})
   }
   const i=pending.indexOf('\n'),line=pending.slice(0,i)
   pending=pending.slice(i+1)
   return line
 }
 function writeAll(text){
   const bytes=encoder.encode(text)
   for(let done=0;done<bytes.length;)done+=Deno.stdout.writeSync(bytes.subarray(done))
 }
 writeAll('ready\n')
 while(readLine()!==null){
   await run()
   writeAll('done\n')
 }
}

// Python package versions (PEP 440), version specifiers and environment markers, as far as
// choosing pure-Python wheels for the sandbox needs them.
function pythonVersion(text){
 const m=/^\s*v?(?:(\d+)!)?(\d+(?:\.\d+)*)(?:[-_.]?(a|b|c|rc|alpha|beta|pre|preview)[-_.]?(\d*))?(?:-(\d+)|[-_.]?(post|rev|r)[-_.]?(\d*))?(?:[-_.]?(dev)[-_.]?(\d*))?(?:\+[a-z0-9.]+)?\s*$/i.exec(String(text))
 if(!m)return null
 const pre=m[3]?[{a:0,alpha:0,b:1,beta:1,c:2,rc:2,pre:2,preview:2}[m[3].toLowerCase()],+m[4]||0]:null
 const post=m[5]!=null?+m[5]:m[6]?+m[7]||0:null
 const dev=m[8]?+m[9]||0:null
 const compare=(a,b)=>{
   if(a.epoch!==b.epoch)return a.epoch-b.epoch
   for(let i=0;i<Math.max(a.release.length,b.release.length);i++){const d=(a.release[i]||0)-(b.release[i]||0);if(d)return d}
   // Order within one release: dev, pre-releases, the release, post-releases.
   const stage=v=>v.pre?v.pre:v.dev!=null&&v.post==null?[-1,0]:[3,0]
   const [sa,sb]=[stage(a),stage(b)]
   if(sa[0]!==sb[0])return sa[0]-sb[0]
   if(sa[1]!==sb[1])return sa[1]-sb[1]
   const pa=a.post??-1,pb=b.post??-1
   if(pa!==pb)return pa-pb
   const da=a.dev??Infinity,db=b.dev??Infinity
   return da===db?0:da<db?-1:1
 }
 return {epoch:+m[1]||0,release:m[2].split('.').map(Number),pre,post,dev,unstable:!!(pre||dev!=null),compare}
}
// True when version meets every clause of a specifier such as ">=1.2,<2" or "~=3.1". Blank means any version.
function versionMatches(version,specifier){
 const v=pythonVersion(version)
 if(!v)return false
 return String(specifier||'').split(',').map(s=>s.trim()).filter(Boolean).every(clause=>{
   const m=/^(~=|===|==|!=|<=|>=|<|>)\s*(\S+)$/.exec(clause)
   if(!m)return false
   const [,op,target]=m
   if(op==='===')return String(version).trim()===target
   if((op==='=='||op==='!=')&&target.endsWith('.*')){
     const prefix=pythonVersion(target.slice(0,-2))
     const same=!!prefix&&prefix.epoch===v.epoch&&prefix.release.every((x,i)=>(v.release[i]||0)===x)
     return op==='=='?same:!same
   }
   const t=pythonVersion(target)
   if(!t)return false
   const c=v.compare(v,t)
   if(op==='~=')return t.release.length>1&&c>=0&&t.release.slice(0,-1).every((x,i)=>(v.release[i]||0)===x)
   return {'==':c===0,'!=':c!==0,'<=':c<=0,'>=':c>=0,'<':c<0,'>':c>0}[op]
 })
}
// Evaluates a dependency's environment marker for the sandbox: CPython 3.12 on WASI. No extras are requested.
function markerMatches(marker){
 const env={python_version:'3.12',python_full_version:'3.12.0',implementation_version:'3.12.0',sys_platform:'wasi',os_name:'posix',platform_system:'',
   platform_machine:'wasm32',platform_release:'',platform_version:'',implementation_name:'cpython',platform_python_implementation:'CPython',extra:''}
 const tokens=[],pattern=/\s*(\(|\)|not\s+in\b|in\b|and\b|or\b|===|==|!=|<=|>=|~=|<|>|"[^"]*"|'[^']*'|[A-Za-z_][\w.]*)/y
 let m,pos=0
 const text=String(marker||'')
 while(pos<text.length&&(m=pattern.exec(text))){tokens.push(m[1].replace(/\s+/g,' '));pos=pattern.lastIndex}
 if(text.slice(pos).trim())throw Error('Unsupported marker: '+text)
 let i=0
 const value=()=>{
   const t=tokens[i++]
   if(t==null)throw Error('Unsupported marker: '+text)
   if(/^["']/.test(t))return {text:t.slice(1,-1)}
   if(!(t in env))throw Error('Unsupported marker: '+text)
   return {text:env[t],version:/version$/.test(t)}
 }
 const compare=()=>{
   if(tokens[i]==='('){i++;const r=or();if(tokens[i++]!==')')throw Error('Unsupported marker: '+text);return r}
   const left=value(),op=tokens[i++],right=value()
   if(op==='in')return right.text.includes(left.text)
   if(op==='not in')return !right.text.includes(left.text)
   if((left.version||right.version)&&!['===',undefined].includes(op)){
     if(left.version&&pythonVersion(right.text))return versionMatches(left.text,op+right.text)
     if(right.version&&pythonVersion(left.text)){const flip={'<':'>','>':'<','<=':'>=','>=':'<=','==':'==','!=':'!=','~=':'~='}[op];return flip?versionMatches(right.text,flip+left.text):false}
   }
   if(op==='=='||op==='===')return left.text===right.text
   if(op==='!=')return left.text!==right.text
   throw Error('Unsupported marker: '+text)
 }
 const and=()=>{let r=compare();while(tokens[i]==='and'){i++;const n=compare();r=r&&n}return r}
 const or=()=>{let r=and();while(tokens[i]==='or'){i++;const n=and();r=r||n}return r}
 const result=or()
 if(i!==tokens.length)throw Error('Unsupported marker: '+text)
 return result
}

// Private task folders under folder/<32-hex id>/{work,tmp,pkgs}. The id is random and also the capability for
// downloading a task's files. runtime comes from sandboxRuntime; without it the workspace still holds files.
function agentWorkspaces(folder,runtime){
 const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),{spawn}=require('node:child_process')
 const dataReady=()=>!!runtime?.data?.ready()
 const packageNote=()=>dataReady()?'Python standard library plus NumPy, pandas, matplotlib (save charts with plt.savefig), SciPy, scikit-learn, statsmodels, polars, seaborn, openpyxl for Excel files with native charts, python-docx for Word, python-pptx for PowerPoint, reportlab for writing PDF and pypdf for reading PDF. There is no internet inside the sandbox.':'Python 3.12 standard library (csv, json, statistics, sqlite3, datetime, math, re, zipfile) plus openpyxl for Excel files with native charts. There is no internet inside the sandbox and no numpy, pandas or matplotlib.'
 const limits={seconds:120,memory:1024*1024*1024,output:100000,fileBytes:20*1024*1024,workBytes:200*1024*1024,files:500}
 const ready=()=>!!runtime?.ready()
 const validId=id=>typeof id==='string'&&/^[a-f0-9]{32}$/.test(id)
 // Task folders older than a day are removed when a new task starts.
 function sweep(){
   try{
     for(const name of fs.readdirSync(folder)){
       const dir=path.join(folder,name)
       if(validId(name)&&Date.now()-fs.statSync(dir).mtimeMs>24*3600*1000)fs.rmSync(dir,{recursive:true,force:true})
     }
   }catch{}
 }
 function create(){
   // Only this account may open the folder: it holds what people attached and what agents made.
   fs.mkdirSync(folder,{recursive:true,mode:0o700})
   sweep()
   const id=crypto.randomBytes(16).toString('hex')
   for(const sub of ['work','tmp','pkgs'])fs.mkdirSync(path.join(folder,id,sub),{recursive:true,mode:0o700})
   return id
 }
 function folderOf(id){
   if(!validId(id))throw Error('Unknown workspace.')
   const dir=path.join(folder,id)
   if(!fs.existsSync(dir))throw Error('This workspace has expired.')
   return dir
 }
 // A path inside the workspace, as the agent writes it: "data.csv", "/work/data.csv" or "out/report.xlsx".
 function resolve(id,name){
   const work=path.join(folderOf(id),'work')
   const clean=String(name||'').trim().replace(/\\/g,'/').replace(/^\/?work\//,'')
   if(!clean||clean.length>200||/(^|\/)\.\.(\/|$)|^[a-z]:|\0/i.test(clean))throw Error('Use a file name inside the workspace, such as data/prices.csv.')
   const full=path.resolve(work,clean)
   if(full!==work&&!full.startsWith(work+path.sep))throw Error('Use a file name inside the workspace.')
   // Code cannot make links that leave the workspace, but check the real path anyway.
   if(fs.existsSync(full)){
     const real=fs.realpathSync(full),realWork=fs.realpathSync(work)
     if(real!==realWork&&!real.startsWith(realWork+path.sep))throw Error('Use a file name inside the workspace.')
   }
   return {full,name:path.relative(work,full).split(path.sep).join('/')}
 }
 function list(id){
   const work=path.join(folderOf(id),'work'),out=[]
   const walk=dir=>{
     for(const entry of fs.readdirSync(dir,{withFileTypes:true})){
       if(out.length>=limits.files)return
       const full=path.join(dir,entry.name)
       if(entry.isDirectory())walk(full)
       else if(entry.isFile()){const s=fs.statSync(full);out.push({name:path.relative(work,full).split(path.sep).join('/'),size:s.size,modified:s.mtimeMs})}
     }
   }
   walk(work)
   return out.sort((a,b)=>a.name.localeCompare(b.name))
 }
 const used=id=>list(id).reduce((sum,f)=>sum+f.size,0)
 function write(id,name,content){
   const {full,name:clean}=resolve(id,name)
   const data=Buffer.isBuffer(content)?content:Buffer.from(String(content),'utf8')
   // Videos the agent creates are larger than other files.
   const video=/^videos\/[\w-]+\.mp4$/.test(clean)
   if(data.length>(video?5:1)*limits.fileBytes)throw Error(video?'Videos are limited to 100 MB.':'Files are limited to 20 MB.')
   if(used(id)+data.length>limits.workBytes)throw Error('The workspace is full (200 MB).')
   fs.mkdirSync(path.dirname(full),{recursive:true})
   fs.writeFileSync(full,data)
   return {name:clean,size:data.length}
 }
 function read(id,name){
   const {full,name:clean}=resolve(id,name)
   if(!fs.existsSync(full)||!fs.statSync(full).isFile())throw Error('No file named '+clean+' in the workspace.')
   return {name:clean,data:fs.readFileSync(full)}
 }
 // Wheels are kept outside the guest's mounts and copied into its import path per run.
 // No source builds, host pip or package setup scripts. Required dependencies are resolved and installed with the
 // package: the newest stable version that meets every constraint and has a pure-Python wheel for Python 3.12.
 async function installPackage(id,spec,signal=new AbortController().signal){
   const dir=folderOf(id)
   if(!ready())throw Error('Install the code sandbox first.')
   const match=/^([a-z0-9][a-z0-9_.-]{0,69})(?:==([a-z0-9][a-z0-9.+_-]{0,49}))?$/i.exec(spec)
   if(!match)throw Error('Use a PyPI package name, optionally followed by ==version.')
   const normal=n=>String(n).toLowerCase().replace(/[-_.]+/g,'-')
   const wheelName=file=>normal(path.basename(file).split('-')[0])
   const wheelVersion=file=>path.basename(file).split('-')[1]
   const extra=path.join(dir,'extra')
   fs.mkdirSync(extra,{recursive:true})
   const prior=fs.readdirSync(extra)
   // What the task can already import: the sandbox's own wheels and earlier installs.
   const present=new Map([...(runtime.packages||[]),...prior].map(f=>[wheelName(f),{version:wheelVersion(f),file:path.basename(f)}]))
   async function get(url,host,max){
     const target=new URL(url)
     if(target.origin!=='https://'+host||target.username||target.password)throw Error('Invalid PyPI download location.')
     const response=await fetch(target,{redirect:'error',signal:AbortSignal.any([signal,AbortSignal.timeout(30000)])})
     if(!response.ok)throw Error('PyPI returned '+response.status+' for '+target.pathname.split('/')[2]+'. Check the package and version.')
     const chunks=[]
     let size=0
     for await(const chunk of response.body){
       if((size+=chunk.length)>max)throw Error('PyPI download exceeds the size limit.')
       chunks.push(chunk)
     }
     return Buffer.concat(chunks)
   }
   const pure=(file,name)=>!file.yanked&&file.packagetype==='bdist_wheel'&&/^[a-z0-9_.+-]+-(?:py2\.)?py3(?:12)?-none-any\.whl$/i.test(file.filename)&&
     wheelName(file.filename)===name&&(!file.requires_python||versionMatches('3.12.0',file.requires_python.replace(/\s+/g,'')))
   // Chooses the version and wheel of one package, and reads that version's own dependencies.
   async function choose(name,specifier){
     const info=JSON.parse(await get('https://pypi.org/pypi/'+name+'/json','pypi.org',30000000))
     const releases=Object.entries(info.releases||{}).map(([version,files])=>({version,parsed:pythonVersion(version),files:files||[]})).filter(r=>r.parsed)
     const pinned=/^===?[^,*]+$/.test(specifier)
     const fits=releases.filter(r=>versionMatches(r.version,specifier)&&(pinned||!r.parsed.unstable)).sort((a,b)=>b.parsed.compare(b.parsed,a.parsed))
     if(!fits.length)throw Error('No release of '+name+' matches '+(specifier||'a stable version')+'.')
     const pick=fits.find(r=>r.files.some(f=>pure(f,name)))
     if(!pick)throw Error(name+(specifier?' '+specifier:'')+' has no pure-Python wheel for Python 3.12. It may need native code, which the sandbox cannot run. Use a different package or the standard library.')
     const wheel=pick.files.find(f=>pure(f,name))
     if(wheel.size>10000000)throw Error('Choose a package below 10 MB: '+name+' is larger.')
     const meta=pick.version===info.info?.version?info:JSON.parse(await get('https://pypi.org/pypi/'+name+'/'+encodeURIComponent(pick.version)+'/json','pypi.org',6000000))
     const requires=[]
     for(const line of meta.info?.requires_dist||[]){
       const m=/^\s*([A-Za-z0-9][A-Za-z0-9._-]*)\s*(?:\[[^\]]*\])?\s*(?:@\s*\S+)?\s*\(?\s*([^;()]*?)\s*\)?\s*(?:;\s*(.+))?$/.exec(line)
       if(!m)throw Error(name+' lists a dependency the sandbox cannot read: '+line)
       if(/@/.test(line.split(';')[0]))throw Error(name+' needs a package from a direct link, which is not supported: '+line)
       let needed
       try{needed=markerMatches(m[3])}catch{needed=!/\bextra\s*==/.test(m[3]||'')}
       if(needed)requires.push({name:normal(m[1]),specifier:m[2].replace(/\s+/g,''),by:name})
     }
     return {name,version:pick.version,wheel,requires}
   }
   const plan=new Map(),queue=[{name:normal(match[1]),specifier:match[2]?'=='+match[2]:'',by:''}]
   while(queue.length){
     const item=queue.shift()
     const why=item.by?' ('+item.by+' needs '+item.name+(item.specifier||'')+')':''
     const have=present.get(item.name)||plan.get(item.name)
     if(have){
       if(!versionMatches(have.version,item.specifier))throw Error(item.name+' '+have.version+' is already in use'+why+'. Start a new task, or install a matching version first.')
       continue
     }
     if(prior.length+plan.size>=16)throw Error('At most 16 additional packages per task, including dependencies.')
     const chosen=await choose(item.name,item.specifier).catch(e=>{throw Error(e.message+why)})
     plan.set(item.name,chosen)
     queue.push(...chosen.requires)
   }
   if(!plan.size)return 'Already installed: '+present.get(normal(match[1])).file
   // Every wheel is downloaded and checked before any is added, so a failed install leaves the task unchanged.
   const files=[]
   let total=0
   for(const p of plan.values()){
     const data=await get(p.wheel.url,'files.pythonhosted.org',10000000)
     if(data.length!==p.wheel.size||crypto.createHash('sha256').update(data).digest('hex')!==p.wheel.digests?.sha256)throw Error('Wheel verification failed for '+p.name+'.')
     if((total+=data.length)>40000000)throw Error('The packages exceed 40 MB per task.')
     files.push([p.wheel.filename,data])
   }
   for(const [file,data] of files)fs.writeFileSync(path.join(extra,file),data,{flag:'wx'})
   const [top,...deps]=[...plan.values()]
   return 'Installed '+top.name+' '+top.version+(deps.length?' with its dependencies '+deps.map(d=>d.name+' '+d.version).join(', '):'')+'. Import it in Python to check.'
 }
 let jobs=0
 async function runPython(id,code,signal,seconds=limits.seconds,bridge,allowDownload=true){
   if(typeof code!=='string'||!code.trim()||code.length>100000)throw Error('Write Python code of up to 100,000 characters.')
   if(!ready())throw Error('The code sandbox is not installed yet.')
   if(jobs>=2)throw Error('Two programs are already running. Try again when one finishes.')
   const dir=folderOf(id),pkgs=path.join(dir,'pkgs')
   // Each run gets its own copy of the verified packages, so code cannot change what later runs import.
   fs.rmSync(pkgs,{recursive:true,force:true});fs.mkdirSync(pkgs)
   const wheels=runtime.packages.map(p=>path.basename(p))
   runtime.packages.forEach(p=>fs.copyFileSync(p,path.join(pkgs,path.basename(p))))
   const extra=path.join(dir,'extra')
   if(fs.existsSync(extra))for(const file of fs.readdirSync(extra)){
     fs.copyFileSync(path.join(extra,file),path.join(pkgs,file))
     wheels.push(file)
   }
   const before=new Map(list(id).map(f=>[f.name,f.modified]))
   // The code runs as main.py, so tracebacks give the agent its own line numbers.
   fs.writeFileSync(path.join(dir,'tmp','main.py'),code)
   // Programs that use NumPy, pandas, matplotlib or the larger libraries run in the data engine when it is installed.
   if(dataReady()&&dataImports.test(code)){
     // Larger libraries come down the first time a program imports them.
     const extra=await dataExtras(runtime.data,code,allowDownload)
     fs.writeFileSync(path.join(dir,'tmp','preload.py'),extra.preload)
     for(const file of extra.pure){fs.copyFileSync(path.join(runtime.data.pyodide,file),path.join(pkgs,file));wheels.push(file)}
     return runData(id,before,signal,seconds,bridge)
   }
   // Clear errors for what the sandbox lacks, so the agent changes approach instead of debugging sockets.
   const runner=[
     'import os,sys,socket,importlib.abc',
     'os.chdir("/work");sys.argv=["main.py"]',
     'def _offline(*a,**k): raise ConnectionError("The sandbox has no internet. Download files with the fetch_url tool (save_as), then read them here by name.")',
     'socket.getaddrinfo=socket.create_connection=_offline',
     'class _Missing(importlib.abc.MetaPathFinder):',
     ' def find_spec(self,name,path=None,target=None):',
     '  top=name.split(".")[0]',
     '  if top=="studio": raise ModuleNotFoundError("Web access from code needs the data engine, which is not installed. Use the web_search and fetch_url tools.")',
     '  if top in ("numpy","pandas","matplotlib","scipy","requests","httpx","yfinance","xlsxwriter","seaborn","sklearn","polars","docx","pptx","reportlab","pypdf","lxml"):',
     '   raise ModuleNotFoundError(top+" is not available in the sandbox. Use the standard library (csv, statistics, math, json, datetime) and openpyxl for Excel files and charts; download data with fetch_url.")',
     'sys.meta_path.append(_Missing())',
     'import urllib.request',
     'urllib.request.urlopen=_offline',
     'exec(compile(open("/tmp/main.py",encoding="utf-8").read(),"main.py","exec"),{"__name__":"__main__"})'
   ].join('\n')+'\n'
   const timeout=Math.max(5,Math.min(limits.seconds,Number(seconds)||limits.seconds))
   jobs++
   try{
     const started=Date.now()
     const {code:exit,out,error,stopped}=await new Promise((resolve,reject)=>{
       const child=spawn(runtime.wasmtime,['run','-W','max-memory-size='+limits.memory,'-W','timeout='+timeout+'s','-S','tcp=n','-S','udp=n',
         '--dir',path.join(dir,'work')+'::/work','--dir',path.join(dir,'tmp')+'::/tmp','--dir',pkgs+'::/pkgs',
         '--env','PYTHONPATH='+wheels.map(n=>'/pkgs/'+n).join(':'),'--env','HOME=/work','--env','PYTHONDONTWRITEBYTECODE=1','--env','PYTHONIOENCODING=utf-8','--env','TMPDIR=/tmp',
         runtime.python,'-c',runner],{cwd:path.dirname(runtime.python),windowsHide:true,env:process.platform==='win32'?{SystemRoot:process.env.SystemRoot,TEMP:process.env.TEMP}:{},stdio:['pipe','pipe','pipe'],signal})
       let out='',error='',stopped=''
       const stop=reason=>{stopped=reason;child.kill()}
       const timer=setTimeout(()=>stop('The program ran longer than '+timeout+' seconds and was stopped.'),(timeout+10)*1000)
       child.on('error',e=>{clearTimeout(timer);if(signal?.aborted)reject(e);else reject(Error('Could not start the code sandbox.'))})
       child.stdout.setEncoding('utf8');child.stderr.setEncoding('utf8')
       child.stdout.on('data',s=>{out+=s;if(out.length>limits.output)stop('The program printed more than 100,000 characters and was stopped. Print a summary instead.')})
       child.stderr.on('data',s=>{if(error.length<20000)error+=s})
       child.on('close',code=>{clearTimeout(timer);resolve({code,out,error,stopped})})
       child.stdin.on('error',()=>{})
       child.stdin.end()
     })
     signal?.throwIfAborted()
     const after=list(id)
     const changed=after.filter(f=>before.get(f.name)!==f.modified).map(f=>({name:f.name,size:f.size}))
     const trimmed=s=>s.length>limits.output?s.slice(0,limits.output)+'\n…':s
     let note=stopped
     if(!note&&exit!==0&&/timeout|interrupt|wasm trap/i.test(error)&&!/Traceback/.test(error))note='The program exceeded its time or memory limit.'
     if(used(id)>limits.workBytes)note=(note?note+' ':'')+'The workspace is over 200 MB. Delete large files.'
     return {ok:exit===0&&!stopped,exit,stdout:trimmed(out),stderr:error.replace(/  File "<string>", line \d+, in <module>\n/g,'').replace(/\n?Error: failed to run main module[\s\S]*$/,'').trim().slice(-8000),files:changed,seconds:Math.round((Date.now()-started)/100)/10,...(note?{note}:{})}
   }finally{jobs--}
 }
 // Data engines stay running per task, so later runs skip loading Python and the libraries. At most two run at a
 // time; an idle one is stopped after ten minutes, when its task is removed, or to make room for another task.
 const engines=new Map()
 function stopEngine(id){const e=engines.get(id);if(!e)return;engines.delete(id);clearTimeout(e.idle);try{e.child.kill()}catch{}}
 function startEngine(id){
   const dir=folderOf(id),data=runtime.data
   data.prepare()
   if(engines.size>=2){
     const idle=[...engines].filter(([,e])=>!e.busy).sort((a,b)=>a[1].used-b[1].used)[0]
     if(!idle)throw Error('Two programs are already running. Try again when one finishes.')
     stopEngine(idle[0])
   }
   const child=spawn(data.deno,['run','--no-prompt','--no-config','--no-lock','--no-npm','--no-remote','--v8-flags=--wasm-max-mem-pages='+Math.floor(limits.memory/65536),
     '--allow-read='+data.pyodide+','+dir,'--allow-write='+path.join(dir,'work')+','+path.join(dir,'tmp'),data.runner,data.pyodide,dir],
     {cwd:data.dir,windowsHide:true,stdio:['pipe','pipe','pipe'],env:{DENO_DIR:path.join(folder,'.deno'),DENO_NO_UPDATE_CHECK:'1',NO_COLOR:'1',...(process.platform==='win32'?{SystemRoot:process.env.SystemRoot}:{})}})
   const e={child,busy:false,used:Date.now(),lines:[],waiting:null,log:''}
   child.stdout.setEncoding('utf8');child.stderr.setEncoding('utf8')
   child.stdout.on('data',s=>{e.lines.push(...s.split('\n').filter(Boolean));e.waiting?.()})
   child.stderr.on('data',s=>{if(e.log.length<4000)e.log+=s})
   child.stdin.on('error',()=>{})
   child.on('error',()=>{e.dead=true;e.waiting?.()})
   child.on('close',()=>{e.dead=true;e.waiting?.();if(engines.get(id)===e)engines.delete(id)})
   e.next=ms=>new Promise((resolve,reject)=>{
     const timer=setTimeout(()=>{e.waiting=null;reject(Error('timeout'))},ms)
     const check=()=>{
       if(e.lines.length){clearTimeout(timer);e.waiting=null;resolve(e.lines.shift())}
       else if(e.dead){clearTimeout(timer);e.waiting=null;reject(Error('exited'))}
       else e.waiting=check
     }
     check()
   })
   engines.set(id,e)
   return e
 }
 async function runData(id,before,signal,seconds,bridge){
   const timeout=Math.max(5,Math.min(limits.seconds,Number(seconds)||limits.seconds))
   const started=Date.now()
   let e=engines.get(id)
   if(e?.busy)throw Error('A program is already running in this task.')
   const fresh=!e
   if(!e)e=startEngine(id)
   e.busy=true;clearTimeout(e.idle)
   const abort=()=>stopEngine(id)
   signal?.addEventListener('abort',abort,{once:true})
   let note='',result={ok:false,stdout:'',stderr:''}
   try{
     // Starting the engine takes a few seconds and does not count against the program's time.
     if(fresh)await e.next(60000).catch(()=>{throw Error('Could not start the data engine.'+(e.log?' '+e.log.trim().split('\n').pop().slice(0,300):''))})
     const resultFile=path.join(folderOf(id),'tmp','result.json')
     fs.rmSync(resultFile,{force:true})
     e.child.stdin.write('run\n')
     // Web calls from the program are answered here. Time spent waiting for them does not count against the program.
     try{
       let deadline=Date.now()+timeout*1000,calls=0
       for(;;){
         const line=await e.next(Math.max(1,deadline-Date.now()))
         if(!line.startsWith('call '))break
         const asked=Date.now()
         let reply
         try{
           if(!bridge)throw Error('Calls to Studio from code are not available for this agent. Use the tools instead.')
           if(++calls>30)throw Error('A program can make up to 30 calls to Studio.')
           const request=JSON.parse(line.slice(5))
           reply=await bridge(String(request.name),JSON.parse(request.args||'{}'))
         }catch(error){
           if(signal?.aborted)throw error
           reply={error:String(error?.message||error).slice(0,500)}
         }
         deadline+=Date.now()-asked
         e.child.stdin.write(JSON.stringify(reply)+'\n')
       }
     }
     catch(error){
       stopEngine(id)
       note=error.message==='timeout'?'The program ran longer than '+timeout+' seconds and was stopped.':'The program exceeded its memory limit or stopped the data engine.'
     }
     if(!note)result=JSON.parse(fs.readFileSync(resultFile,'utf8'))
     // A fatal error inside Pyodide leaves it unusable: the next run starts a new engine.
     if(/fatally failed|fatal error/i.test(result.stderr))stopEngine(id)
   }finally{
     signal?.removeEventListener('abort',abort)
     e.busy=false;e.used=Date.now()
     if(engines.get(id)===e){e.idle=setTimeout(()=>stopEngine(id),600000);e.idle.unref?.()}
   }
   signal?.throwIfAborted()
   const changed=list(id).filter(f=>before.get(f.name)!==f.modified).map(f=>({name:f.name,size:f.size}))
   if(used(id)>limits.workBytes)note=(note?note+' ':'')+'The workspace is over 200 MB. Delete large files.'
   const stderr=String(result.stderr||'').replace(/  File "\/lib\/python[^"]*", line \d+, in [^\n]*\n(?:    [^\n]*\n)?/g,'').trim().slice(-8000)
   return {ok:!!result.ok&&!note,exit:result.ok&&!note?0:1,stdout:String(result.stdout||'').slice(0,limits.output),stderr,files:changed,seconds:Math.round((Date.now()-started)/100)/10,engine:'data',...(note?{note}:{})}
 }
 // A stopped engine may hold its files for a moment on Windows, so removal retries.
 function remove(id){stopEngine(id);try{fs.rmSync(folderOf(id),{recursive:true,force:true,maxRetries:10,retryDelay:100})}catch{}}
 // A task's checkpoint, saved after each round beside its files (not in work/, so the agent does not see it): a run
 // that stopped can continue from it while the workspace lasts.
 function saveState(id,state){
   try{
     const dir=folderOf(id),file=path.join(dir,'tmp','checkpoint.json')
     fs.writeFileSync(file+'.new',JSON.stringify(state))
     fs.renameSync(file+'.new',file)
     const now=new Date()
     fs.utimesSync(dir,now,now)
     return true
   }catch{return false}
 }
 function loadState(id){try{return JSON.parse(fs.readFileSync(path.join(folderOf(id),'tmp','checkpoint.json'),'utf8'))}catch{return null}}
 return {ready,dataReady,create,list,read,write,resolve,installPackage,runPython,remove,validId,saveState,loadState,get packageNote(){return packageNote()},limits}
}
if(typeof module!=='undefined')module.exports={sandboxPins,sandboxRuntime,runScript,installSandbox,agentWorkspaces,pythonVersion,versionMatches,markerMatches,dataEnginePins,unzipEntry,dataEngine,installDataEngine,dataEngineRunner,dataExtras}
