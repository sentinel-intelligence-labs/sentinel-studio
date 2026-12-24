// The on-device helpers (speech to text, images and document search) share this: files pinned by size and SHA-256 in
// local-models.json and checked after download, a runtime unpacked from its zip, a background install with progress,
// and a server that starts on first use, answers only on this computer and stops after ten idle minutes.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),net=require('node:net')
const {execFile}=require('node:child_process')
const {promisify}=require('node:util')
const {pipeline}=require('node:stream/promises')
const {setTimeout:delay}=require('node:timers/promises')
const exec=promisify(execFile)
const {config}=require('./config')
const root=config.localFolder
const supported=process.platform==='win32'&&process.arch==='x64'
const filePath=f=>path.join(root,f.name)
const present=f=>fs.statSync(filePath(f),{throwIfNoEntry:false})?.size===f.size
const remaining=files=>files.reduce((n,f)=>n+(present(f)?0:f.size),0)

// Downloads a pinned file, or checks one already on disk. A file that fails the check is set aside and downloaded again.
async function download(f,state,signal){
 const target=filePath(f),tmp=target+'.part'
 if(present(f)){
   state.phase='Checking '+f.name
   const digest=crypto.createHash('sha256')
   for await(const chunk of fs.createReadStream(target)){signal.throwIfAborted();digest.update(chunk)}
   if(digest.digest('hex')===f.hash){state.done+=f.size;return}
   await fs.promises.rename(target,target+'.invalid-'+Date.now())
 }
 state.phase='Downloading '+f.name
 const res=await fetch(f.url,{signal:AbortSignal.any([signal,AbortSignal.timeout(6*3600000)])})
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
// Downloads the files, the runtime zip first, and unpacks the runtime when its program is missing.
// spare is the free disk space to keep beyond the downloads; tooSmall(bytes) says what to free.
async function install({runtime,binary,files,spare,tooSmall},state,signal){
 fs.mkdirSync(root,{recursive:true})
 const all=[runtime,...files],disk=fs.statfsSync(root)
 if(disk.bavail*disk.bsize<remaining(all)+spare)throw Error(tooSmall?tooSmall(remaining(all)):'Free up disk space before installing.')
 Object.assign(state,{done:0,total:all.reduce((n,f)=>n+f.size,0)})
 for(const f of all)await download(f,state,signal)
 if(!fs.existsSync(binary)){
   state.phase='Installing'
   const folder=path.join(root,runtime.folder)
   fs.mkdirSync(folder,{recursive:true})
   await exec(tarExe(),['-xf',runtime.name,'-C',folder],{cwd:root,windowsHide:true,timeout:120000})
   if(!fs.existsSync(binary))throw Error('The runtime was not found after extraction. Try installing again.')
 }
}
// A background install. status() shows its progress and the last error; start(run, id) runs run(state, signal).
function installer(){
 let state={phase:'Idle'},job=null
 return {
   status:()=>({...state,job:!!job}),
   busy:()=>!!job,
   cancel:()=>job?.abort(),
   start(run,id){
     if(job)throw Error('Wait for the current download to finish.')
     job=new AbortController()
     const signal=job.signal
     state={...(id?{id}:{}),phase:'Starting',done:0,total:0}
     run(state,signal).then(()=>{state={phase:'Idle'}},e=>{state={phase:'Idle',error:signal.aborted?'Download cancelled.':e.message}}).finally(()=>{job=null})
   }
 }
}
function freePort(){
 return new Promise((resolve,reject)=>{const s=net.createServer();s.once('error',reject);s.listen(0,'127.0.0.1',()=>{const {port}=s.address();s.close(()=>resolve(port))})})
}
// A server that starts on first use. start(port, key) spawns it and returns {child, url, health}: the address callers use and
// the one that answers once it is ready. warm(url), when given, runs once it answers, so the first real request is not
// the slow one. One server runs at a time per helper; asking for another key restarts it.
function helperServer({start,warm,steps=120,stopped,failed}){
 let worker,idle,starting=null
 const stop=()=>{clearTimeout(idle);if(worker){worker.child.kill();worker=null}}
 const later=()=>{clearTimeout(idle);idle=setTimeout(stop,600000);idle.unref?.()}
 process.once('exit',stop)
 async function url(key,signal){
   if(worker?.key===key&&worker.ready){later();return worker.url}
   while(starting)await starting.catch(()=>{})
   if(worker?.key===key&&worker.ready){later();return worker.url}
   stop()
   starting=(async()=>{
     const w={key,ready:false,...await start(await freePort(),key)}
     worker=w
     w.child.on('exit',()=>{if(worker===w)worker=null})
     for(let i=0;i<steps;i++){
       signal?.throwIfAborted()
       if(worker!==w)throw Error(stopped)
       if(await fetch(w.health,{signal:AbortSignal.timeout(1000)}).then(r=>r.ok,()=>false)){
         await warm?.(w.url).catch(()=>{})
         w.ready=true;later();return w.url
       }
       await delay(250)
     }
     stop();throw Error(failed)
   })()
   try{return await starting}finally{starting=null}
 }
 return {url,stop,active:()=>worker?.ready?worker.key:null}
}
module.exports={root,supported,filePath,present,remaining,install,installer,helperServer}
