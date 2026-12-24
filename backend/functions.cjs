const {root,install,wasmtimeName,wasmtimePin}=require('./install-functions.cjs')
const path=require('node:path'),fs=require('node:fs'),{spawn}=require('node:child_process'),crypto=require('node:crypto')
let jobs=0,setup
const digest={ [wasmtimeName]:wasmtimePin()?.binary||'unsupported','qjs.wasm':'2c218412cb8b17e46ee91bea7556ec38f5b9b6bd6312fddd3ceeed14aa71eaaa','python.wasm':'e5dc5a398b07b54ea8fdb503bf68fb583d533f10ec3f930963e02b9505f7a763'}
// Each file is hashed once per process, and again only when its size or modification time changes.
const verified=new Map()
function ready(){
 try{return Object.entries(digest).every(([name,expected])=>{
   const file=path.join(root,name),s=fs.statSync(file),stamp=s.size+':'+s.mtimeMs
   if(verified.get(file)===stamp)return true
   const ok=crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')===expected
   if(ok)verified.set(file,stamp);else verified.delete(file)
   return ok
 })}
 catch{return false}
}
async function configure(){
 if(jobs)throw Error('Wait for running functions to finish.')
 if(!setup)setup=install().finally(()=>setup=null)
 await setup
 if(!ready())throw Error('Check function runtime files.')
 return {ready:true}
}
// Python ends its traceback with the error; QuickJS prints the error first, then the stack.
function failure(error,python){
 const lines=error.trim().split('\n').map(l=>l.trim()).filter(Boolean)
 return (python?lines.slice(-2):lines.filter(l=>!l.startsWith('at ')).slice(0,2)).join(' ').slice(0,350)
}
async function run(op,source,input,signal){
 if(!['Python','JavaScript'].includes(op)||typeof input!=='string'||input.length>50000||typeof source!=='string'||!source.trim()||source.length>4000)throw Error('Use a script of 1–4,000 characters and input up to 50,000 characters.')
 if(jobs>=2||setup)throw Error('Function runtime busy. Try again shortly.')
 if(!ready())throw Error('Open the function editor and choose Install runtimes.')
 signal.throwIfAborted()
 const python=op==='Python'
 const args=python?['python.wasm','-']:['qjs.wasm','--std','-e','std.evalScript(std.in.readAsString())']
 const payload=(python?'text = ':'const text = ')+JSON.stringify(input)+(python?'\n':';\n')+source+'\n'
 jobs++
 try{return await new Promise((resolve,reject)=>{
   const child=spawn(path.join(root,wasmtimeName),['run','-W','max-memory-size=67108864','-W','timeout=3s','-W','fuel=1500000000',...args],{
     cwd:root,windowsHide:true,env:process.platform==='win32'?{SystemRoot:process.env.SystemRoot,TEMP:process.env.TEMP}:{},stdio:['pipe','pipe','pipe'],signal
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
     if(code!==0||/Traceback \(most recent/.test(error))return reject(Error(/fuel|interrupt|timeout/i.test(error)?'Function exceeded its execution limit.':'Function failed. '+failure(error,python)))
     if(!out.trim())return reject(Error('Print a result with print(...).'))
     resolve(out.replace(/\r?\n$/,''))
   })
   child.stdin.on('error',()=>{})
   child.stdin.end(payload)
 })}finally{jobs--}
}
module.exports={run,configure,ready}
