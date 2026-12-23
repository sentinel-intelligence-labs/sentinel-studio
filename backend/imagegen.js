// Images on this computer for agents that create them: stable-diffusion.cpp's server with Z-Image Turbo. Like the
// language models, the runtime and the model files are data in local-models.json, pinned by size and SHA-256 and
// checked after download. The server starts on first use, answers only on this computer, keeps its weights in RAM
// between images (so a language model can keep the graphics card) and stops after ten idle minutes.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),net=require('node:net')
const {spawn,execFile}=require('node:child_process')
const {promisify}=require('node:util')
const {pipeline}=require('node:stream/promises')
const {setTimeout:delay}=require('node:timers/promises')
const exec=promisify(execFile)
const {config}=require('./config')
const {images:catalog}=require('./local-models.json')
const root=config.localFolder
const runtime=path.join(root,catalog.runtime.folder)
const binary=path.join(runtime,'sd-server.exe'),cli=path.join(runtime,'sd-cli.exe')
const supported=process.platform==='win32'&&process.arch==='x64'
const filePath=f=>path.join(root,f.name)
const present=f=>fs.statSync(filePath(f),{throwIfNoEntry:false})?.size===f.size
const model=catalog.models[0]
const files=()=>[catalog.runtime,...Object.values(model.files)]
let state={phase:'Idle'},job,worker,idle,starting=null

const installed=()=>fs.existsSync(binary)&&Object.values(model.files).every(present)
function status(){
 return {supported,...state,job:!!job,active:!!worker?.ready,
   models:[{id:model.id,label:model.label,bytes:files().reduce((n,f)=>n+f.size,0),installed:installed(),remaining:files().reduce((n,f)=>n+(present(f)?0:f.size),0)}]}
}
async function download(f,signal){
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
const tarExe=()=>{const own=path.join(process.env.SystemRoot||'C:\\Windows','System32','tar.exe');return fs.existsSync(own)?own:'tar.exe'}
async function install(signal){
 if(!supported)throw Error('Images on this computer need Windows x64. Choose OpenAI or Gemini in the Chat output settings.')
 fs.mkdirSync(root,{recursive:true})
 const remaining=files().reduce((n,f)=>n+(present(f)?0:f.size),0),disk=fs.statfsSync(root)
 if(disk.bavail*disk.bsize<remaining+500e6)throw Error('Free up disk space before installing: Z-Image Turbo needs '+Math.ceil(remaining/1e9)+' GB.')
 state={phase:'Starting',done:0,total:files().reduce((n,f)=>n+f.size,0)}
 for(const f of files())await download(f,signal)
 if(!fs.existsSync(binary)){
   state.phase='Installing'
   fs.mkdirSync(runtime,{recursive:true})
   await exec(tarExe(),['-xf',catalog.runtime.name,'-C',runtime],{cwd:root,windowsHide:true,timeout:120000})
   if(!fs.existsSync(binary))throw Error('The image runtime was not found after extraction.')
 }
}
// The graphics card to draw on: a dedicated card when there is one (an integrated GPU is far slower), else the CPU.
async function device(){
 try{
   const {stdout}=await exec(cli,['--list-devices'],{windowsHide:true,timeout:30000})
   const list=[...stdout.matchAll(/^(Vulkan\d+)\t(.+)$/gm)].map(m=>({id:m[1],name:m[2].trim()}))
   const pick=list.find(d=>/NVIDIA|Radeon RX|Radeon Pro|Arc\b/i.test(d.name))||list.find(d=>!/Intel|UHD|Iris|Graphics Controller/i.test(d.name))
   return pick?pick.id.toLowerCase():'cpu'
 }catch{return 'cpu'}
}
function freePort(){
 return new Promise((resolve,reject)=>{const s=net.createServer();s.once('error',reject);s.listen(0,'127.0.0.1',()=>{const {port}=s.address();s.close(()=>resolve(port))})})
}
function stop(){clearTimeout(idle);if(worker){worker.child.kill();worker=null}}
const later=()=>{clearTimeout(idle);idle=setTimeout(stop,600000);idle.unref?.()}
// The address of a running image server, starting it if needed.
async function url(signal){
 if(!installed())throw Error('Z-Image Turbo is not installed. Select the Chat output block and install it under Returns → Images.')
 if(worker?.ready){later();return worker.url}
 while(starting)await starting.catch(()=>{})
 if(worker?.ready){later();return worker.url}
 stop()
 starting=(async()=>{
   const port=await freePort(),backend=await device(),out=path.join(runtime,'output')
   fs.mkdirSync(out,{recursive:true})
   const child=spawn(binary,['--listen-ip','127.0.0.1','--listen-port',String(port),'--model-dir',runtime,'--output-dir',out,'--no-media-view',
     '--diffusion-model',filePath(model.files.diffusion),'--llm',filePath(model.files.llm),'--vae',filePath(model.files.vae),
     '--backend',backend,'--offload-to-cpu','--steps','8','--cfg-scale','1.0'],{windowsHide:true,stdio:'ignore',cwd:runtime})
   const w={child,ready:false,url:'http://127.0.0.1:'+port}
   worker=w
   child.on('exit',()=>{if(worker===w)worker=null})
   for(let i=0;i<240;i++){
     signal?.throwIfAborted()
     if(worker!==w)throw Error('The image server stopped. Check that the graphics driver is up to date, then try again.')
     const ok=await fetch(w.url+'/v1/models',{signal:AbortSignal.timeout(1000)}).then(r=>r.ok,()=>false)
     if(ok){w.ready=true;later();return w.url}
     await delay(250)
   }
   stop();throw Error('The image server did not start. Try again.')
 })()
 try{return await starting}finally{starting=null}
}
async function command(action){
 if(action==='status')return status()
 if(action==='cancel'){job?.abort();return status()}
 if(action==='install'){
   if(job)throw Error('Wait for the current download to finish.')
   job=new AbortController()
   const signal=job.signal
   install(signal).then(()=>{state={phase:'Idle'}},e=>{state={phase:'Idle',error:signal.aborted?'Download cancelled.':e.message}}).finally(()=>{job=null})
   return status()
 }
 throw Error('Unknown image action.')
}
module.exports={command,url,status,installed,stop}
