// Downloads of the files pinned by size and SHA-256 in local-models.json, or when a model is added: local models, the
// on-device helpers and their runtimes. A download that stops (network, Cancel, Studio closed) stays beside its target
// as .part, and the next one continues it. The hash of the whole file decides whether it is used.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto')
const {setTimeout:delay}=require('node:timers/promises')
const root=require('./config').config.localFolder
const filePath=f=>path.join(root,f.name)
const partPath=f=>filePath(f)+'.part'
const size=file=>fs.statSync(file,{throwIfNoEntry:false})?.size
const present=f=>size(filePath(f))===f.size
// The bytes already on disk: all of a finished file, or what a stopped download left.
const downloaded=f=>present(f)?f.size:Math.min(size(partPath(f))||0,f.size)
const remaining=files=>files.reduce((n,f)=>n+f.size-downloaded(f),0)
function remove(f){for(const file of [filePath(f),partPath(f)])fs.rmSync(file,{force:true})}

// The waits between tries after a lost connection. Each received byte starts them again.
const waits=[1000,2000,4000,8000,15000,30000],stall=60000
const failed=(message,retry)=>Object.assign(Error(message),{retry})

// Downloads f, or checks the copy on disk, and adds its bytes to state.done.
const running=new Set()
async function download(f,state,signal){
 // Local models and search by meaning share a runtime: the second waits for the first, then finds the file.
 while(running.has(f.name))await delay(250,undefined,{signal})
 running.add(f.name)
 try{await fetchPinned(f,state,signal)}finally{running.delete(f.name)}
}
async function fetchPinned(f,state,signal){
 const target=filePath(f),part=partPath(f),start=state.done
 let digest,count
 const reset=()=>{digest=crypto.createHash('sha256');count=0;state.done=start}
 const add=chunk=>{digest.update(chunk);count+=chunk.length;state.done=start+count}
 const read=async file=>{
   reset();state.phase='Checking files'
   for await(const chunk of fs.createReadStream(file,{highWaterMark:1<<20})){signal.throwIfAborted();add(chunk)}
 }
 const valid=()=>count===f.size&&digest.digest('hex')===f.hash
 if(present(f)){
   await read(target)
   if(valid())return
   await fs.promises.rm(target,{force:true})
 }
 reset()
 if(size(part)>f.size)await fs.promises.rm(part,{force:true})
 else if(size(part))await read(part)
 const continued=count>0
 const file=await fs.promises.open(part,continued?'r+':'w')
 try{
   // One request for what is missing. Bytes are counted once written, so a retry continues from the file's end.
   const receive=async()=>{
     const quiet=new AbortController(),timer=setTimeout(()=>quiet.abort(),stall)
     try{
       const res=await fetch(f.url,{headers:count?{Range:'bytes='+count+'-'}:{},signal:AbortSignal.any([signal,quiet.signal])}).catch(()=>{throw failed('',true)})
       // A server that does not continue sends the whole file again.
       const from=res.status===206?Number(/^bytes (\d+)-/.exec(res.headers.get('content-range')||'')?.[1]??-1):0
       if(count&&(res.status===416||res.ok&&from!==count)){
         await file.truncate(0);reset()
         if(res.status===416||from){await res.body?.cancel();return}
       }
       if(!res.ok){await res.body?.cancel();throw failed('Download failed (HTTP '+res.status+'). Check your network and try again.',res.status===429||res.status>=500)}
       const reader=res.body.getReader()
       for(;;){
         const {done,value}=await reader.read().catch(()=>{throw failed('',true)})
         if(done)break
         timer.refresh()
         if(count+value.length>f.size){await reader.cancel();throw Error('Unexpected file size.')}
         for(let at=0;at<value.length;)at+=(await file.write(value,at,value.length-at,count+at)).bytesWritten
         add(value)
       }
       if(count<f.size)throw failed('',true)
     }finally{clearTimeout(timer)}
   }
   let tries=0,received=false
   while(count<f.size){
     signal.throwIfAborted()
     state.phase='Downloading '+f.name.split('--').pop()
     const before=count
     try{await receive()}
     catch(e){
       signal.throwIfAborted()
       if(count>before){received=true;tries=0}
       // Without a single byte there is no connection to wait for, so the person hears it at once.
       if(!e.retry||!received||tries===waits.length)
         throw e.message?e:Error(count?'The download stopped. Check the network and retry to continue it.':'Download failed. Check the network and retry.')
       state.phase='Reconnecting'
       await delay(waits[tries++],undefined,{signal})
     }
   }
 }finally{await file.close()}
 if(valid()){await fs.promises.rename(part,target);return}
 await fs.promises.rm(part,{force:true})
 // What was left on disk may be damaged or from another version of the file: start once more from the beginning.
 if(continued){state.done=start;return fetchPinned(f,state,signal)}
 throw Error('File verification failed. Retry the download.')
}
module.exports={root,filePath,partPath,present,downloaded,remaining,remove,download}
