// Speech to text on this computer for voice messages and audio files: whisper.cpp's server with a Whisper model.
// Like the language models, the runtime and the models are data in local-models.json, pinned by size and SHA-256 and
// checked after download. The server starts on first use with the model a project asks for, answers only on this
// computer, and stops after ten idle minutes.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),net=require('node:net'),os=require('node:os')
const {spawn,execFile}=require('node:child_process')
const {promisify}=require('node:util')
const {pipeline}=require('node:stream/promises')
const {setTimeout:delay}=require('node:timers/promises')
const exec=promisify(execFile)
const {config}=require('./config')
const {speech}=require('./local-models.json')
const root=config.localFolder
const runtime=path.join(root,speech.runtime.folder)
// The zip holds the programs in Release\.
const binary=path.join(runtime,'Release','whisper-server.exe')
const supported=process.platform==='win32'&&process.arch==='x64'
const filePath=f=>path.join(root,f.name)
const present=f=>fs.statSync(filePath(f),{throwIfNoEntry:false})?.size===f.size
const model=id=>speech.models.find(m=>m.id===id)
let state={phase:'Idle'},job,worker,idle

function status(){
 const ready=fs.existsSync(binary)
 return {supported,...state,job:!!job,active:worker?.ready?worker.id:null,
   models:speech.models.map(m=>({id:m.id,label:m.label,bytes:m.file.size,installed:ready&&present(m.file),remaining:[speech.runtime,m.file].reduce((n,f)=>n+(present(f)?0:f.size),0)}))}
}
const installed=id=>{const m=model(id);return !!m&&fs.existsSync(binary)&&present(m.file)}

async function download(f,signal){
 const target=filePath(f),tmp=target+'.part'
 if(present(f)){
   const digest=crypto.createHash('sha256')
   for await(const chunk of fs.createReadStream(target)){signal.throwIfAborted();digest.update(chunk)}
   if(digest.digest('hex')===f.hash){state.done+=f.size;return}
   await fs.promises.rename(target,target+'.invalid-'+Date.now())
 }
 state.phase='Downloading '+f.name
 const res=await fetch(f.url,{signal:AbortSignal.any([signal,AbortSignal.timeout(3*3600000)])})
 if(!res.ok)throw Error('Download failed (HTTP '+res.status+'). Check your network and try again.')
 const digest=crypto.createHash('sha256')
 let count=0
 async function* checked(){
   for await(const chunk of res.body){
     count+=chunk.length
     if(count>f.size)throw Error('Unexpected file size.')
     digest.update(chunk);state.done+=chunk.length
     yield chunk
   }
 }
 try{
   await pipeline(checked(),fs.createWriteStream(tmp),{signal})
   if(count!==f.size||digest.digest('hex')!==f.hash)throw Error('File verification failed. Retry the download.')
   await fs.promises.rename(tmp,target)
 }finally{await fs.promises.rm(tmp,{force:true}).catch(()=>{})}
}
// Windows ships bsdtar, which reads zip files; a GNU tar earlier on PATH does not.
const tarExe=()=>{const own=path.join(process.env.SystemRoot||'C:\\Windows','System32','tar.exe');return fs.existsSync(own)?own:'tar.exe'}
async function install(id,signal){
 const m=model(id)
 if(!m)throw Error('Choose Whisper small or Whisper base.')
 if(!supported)throw Error('Speech to text on this computer needs Windows x64. Choose OpenAI in the Chat input settings.')
 fs.mkdirSync(root,{recursive:true})
 const files=[speech.runtime,m.file],remaining=files.reduce((n,f)=>n+(present(f)?0:f.size),0)
 const disk=fs.statfsSync(root)
 if(disk.bavail*disk.bsize<remaining+100e6)throw Error('Free up disk space before installing.')
 state={id,phase:'Starting',done:0,total:files.reduce((n,f)=>n+f.size,0)}
 for(const f of files)await download(f,signal)
 if(!fs.existsSync(binary)){
   state.phase='Installing'
   fs.mkdirSync(runtime,{recursive:true})
   await exec(tarExe(),['-xf',speech.runtime.name,'-C',runtime],{cwd:root,windowsHide:true,timeout:120000})
   if(!fs.existsSync(binary))throw Error('The speech runtime was not found after extraction.')
 }
}
function freePort(){
 return new Promise((resolve,reject)=>{const s=net.createServer();s.once('error',reject);s.listen(0,'127.0.0.1',()=>{const {port}=s.address();s.close(()=>resolve(port))})})
}
function stop(){clearTimeout(idle);if(worker){worker.child.kill();worker=null}}
const later=()=>{clearTimeout(idle);idle=setTimeout(stop,600000);idle.unref?.()}
let starting=null
// The address of a running server for this model, starting it if needed. One model runs at a time.
async function url(id,signal){
 if(!model(id))throw Error('Choose Whisper small, Whisper base or OpenAI to transcribe audio.')
 if(!installed(id))throw Error(id+' is not installed. Select the Chat input block and install it under Accepts → Audio.')
 if(worker?.id===id&&worker.ready){later();return worker.url}
 while(starting)await starting.catch(()=>{})
 if(worker?.id===id&&worker.ready){later();return worker.url}
 stop()
 starting=(async()=>{
   const port=await freePort(),threads=Math.max(2,Math.min(8,Math.floor(os.cpus().length/2)))
   const child=spawn(binary,['-m',filePath(model(id).file),'--host','127.0.0.1','--port',String(port),'-l','auto','-t',String(threads)],{windowsHide:true,stdio:'ignore',cwd:runtime})
   const w={id,child,ready:false,url:'http://127.0.0.1:'+port+'/inference'}
   worker=w
   child.on('exit',()=>{if(worker===w)worker=null})
   for(let i=0;i<120;i++){
     signal?.throwIfAborted()
     if(worker!==w)throw Error('The speech server stopped. Try again.')
     const ok=await fetch('http://127.0.0.1:'+port+'/health',{signal:AbortSignal.timeout(1000)}).then(r=>r.ok,()=>false)
     if(ok){w.ready=true;later();return w.url}
     await delay(250)
   }
   stop();throw Error('The speech server did not start. Try again.')
 })()
 try{return await starting}finally{starting=null}
}
// Models → install and status, from the Chat input settings.
async function command(action,input={}){
 if(action==='status')return status()
 if(action==='cancel'){job?.abort();return status()}
 if(action==='install'){
   if(job)throw Error('Wait for the current download to finish.')
   job=new AbortController()
   const signal=job.signal
   install(input.id,signal).then(()=>{state={phase:'Idle'}},e=>{state={phase:'Idle',error:signal.aborted?'Download cancelled.':e.message}}).finally(()=>{job=null})
   return status()
 }
 throw Error('Unknown speech action.')
}
module.exports={command,url,status,installed,stop}
