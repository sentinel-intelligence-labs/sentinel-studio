const {replaceFile}=require('./replace-file')
const fs=require('node:fs')
const path=require('node:path')
const crypto=require('node:crypto')
const {spawn,execFile}=require('node:child_process')
const {promisify}=require('node:util')
const {pipeline}=require('node:stream/promises')
const {setTimeout:delay}=require('node:timers/promises')
const net=require('node:net')
const gguf=require('./gguf')
const exec=promisify(execFile)
const {config}=require('./config')
const root=config.localFolder
const saved=process.env.STUDIO_SETUPS_FILE||path.join(root,'setups.json')
// The built-in model list and the pinned llama.cpp runtime are data: edit local-models.json to change them.
// Other models come only from the person at this computer, through Models → Local models: a public Hugging Face GGUF
// link (pinned to its commit and hash when added) or a .gguf file. Projects name a model ID and never supply paths or URLs.
const {runtimes,models:catalog}=require('./local-models.json')
const {pinFor,platformName,unpack,makeRunnable}=require('./platform')
// The llama.cpp build for this computer: Windows x64, macOS on Apple silicon, or Linux x64 or arm64.
const engine=pinFor(runtimes)
const runtime=engine?path.join(root,engine.folder):''
const binary=engine?path.join(runtime,engine.binary):''
const filePath=f=>path.join(root,f.name)
const present=f=>fs.statSync(filePath(f),{throwIfNoEntry:false})?.size===f.size
const supported=!!engine
// What the runtime needs from the environment, and nothing else (no keys): on Linux its own folder for its libraries.
function runtimeEnv(){
 const pick=['SystemRoot','PATH','TEMP','TMP','TMPDIR','USERPROFILE','HOME','LANG','XDG_RUNTIME_DIR','VK_ICD_FILENAMES','VK_DRIVER_FILES']
 const env=Object.fromEntries(pick.filter(k=>process.env[k]).map(k=>[k,process.env[k]]))
 if(process.platform==='linux')env.LD_LIBRARY_PATH=[runtime,process.env.LD_LIBRARY_PATH].filter(Boolean).join(':')
 return env
}
let gpu='',state={phase:'Idle'},job,worker
// The NVIDIA card's name and memory for the first estimate, before the runtime is installed (none on a Mac).
const readyGPU=supported&&process.platform!=='darwin'?exec(process.platform==='win32'?'nvidia-smi.exe':'nvidia-smi',['--query-gpu=name,memory.total','--format=csv,noheader'],{windowsHide:true,timeout:6000})
 .then(({stdout})=>{gpu=stdout.trim().split('\n')[0]}).catch(()=>{}):Promise.resolve()

// ---- Saved setups: computer-wide, kept beside the downloaded models ----
let store
function load_store(){
 if(store)return store
 try{store=JSON.parse(fs.readFileSync(saved,'utf8'))}catch{store={}}
 store={models:Array.isArray(store.models)?store.models:[],setups:Array.isArray(store.setups)?store.setups:[],use:store.use&&typeof store.use==='object'?store.use:{}}
 return store
}
function persist(){
 fs.mkdirSync(path.dirname(saved),{recursive:true})
 const tmp=saved+'.tmp'
 fs.writeFileSync(tmp,JSON.stringify(store,null,1))
 replaceFile(tmp,saved)
}
const models=()=>[...catalog,...load_store().models]
const modelPath=m=>m.path||filePath(m.files[0])
// A model's vision file (llama.cpp's mmproj) lets it see images. Built-in and Hugging Face models download it with the
// model; a model file on this computer uses an mmproj file in the same folder. Text works without it.
const visionDownload=m=>m.vision?.url?[m.vision]:[]
const modelFiles=m=>[...(m.files||[]),...visionDownload(m)]
function visionPath(m){
 if(m.vision?.url)return present(m.vision)?filePath(m.vision):null
 if(!m.path)return null
 const dir=path.dirname(m.path)
 try{
   // Do not load another model's projector just because it shares a downloads folder.
   const files=fs.readdirSync(dir).filter(n=>/\.gguf$/i.test(n))
   const stem=n=>n.toLowerCase().replace(/\.gguf$/,'').replace(/-\d{5}-of-\d{5}$/,'')
     .split(/[-_ ]+/).filter(t=>t!=='mmproj').join('-')
     .replace(/(^|-)(?:bf16|f16|f32|i?q[0-9]+(?:-[a-z0-9]+)*)$/,'')
   const model=stem(path.basename(m.path))
   const candidates=files.filter(n=>/mmproj/i.test(n))
   const named=candidates.filter(n=>model&&stem(n)===model)
   const alone=files.every(n=>/mmproj/i.test(n)||stem(n)===model)
   const matches=named.length?named:alone?candidates.filter(n=>!stem(n)):[]
   const found=matches.sort((a,b)=>visionRank(a)-visionRank(b))[0]
   return found?path.join(dir,found):null
 }catch{return null}
}
// Of several vision files, F16 first: BF16 is slower on some graphics cards and F32 twice the size.
const visionRank=n=>/f16/i.test(n)&&!/bf16/i.test(n)?0:/bf16/i.test(n)?1:/q8/i.test(n)?2:/f32/i.test(n)?4:3
const vision=m=>visionPath(m)?'ready':visionDownload(m).length?'missing':'none'
function splitParts(file){
 const match=path.basename(file).match(/^(.*)-00001-of-(\d{5})\.gguf$/i)
 if(!match)return [file]
 return Array.from({length:Number(match[2])},(_,i)=>path.join(path.dirname(file),match[1]+'-'+String(i+1).padStart(5,'0')+'-of-'+match[2]+'.gguf'))
}
function modelBytes(m){
 if(!m.path)return m.files.reduce((s,f)=>s+f.size,0)
 return splitParts(m.path).reduce((s,f)=>s+(fs.statSync(f,{throwIfNoEntry:false})?.size||0),0)
}
const hasFiles=m=>m.path?splitParts(m.path).every(f=>fs.existsSync(f)):m.files.every(present)
const facts=new Map()
// Reads layer count, trained context and KV size from the model file once it is on disk.
function modelFacts(m){
 if(!hasFiles(m))return m.facts||null
 const file=modelPath(m),stat=fs.statSync(file),key=file+':'+stat.size+':'+stat.mtimeMs
 if(!facts.has(key)){
   try{const d=gguf.describe(gguf.readMeta(file));facts.set(key,{layers:d.layers,trained:d.trained,kvPerToken:d.kvPerToken})}
   catch{facts.set(key,m.facts||null)}
 }
 return facts.get(key)
}
const defaults=m=>({device:'auto',context:m.context||4096,layers:'auto',parallel:1})
// The setup an agent's model runs with: the one last chosen for that model, otherwise safe defaults.
function setupFor(m){
 const s=load_store(),chosen=s.setups.find(x=>x.id===s.use[m.id]&&x.model===m.id)
 return chosen||{id:'',name:'Default',model:m.id,...defaults(m)}
}
function checkSetup(input){
 const s=load_store()
 if(!input||typeof input!=='object')throw Error('Check the setup.')
 const name=String(input.name??'').trim()
 if(!name||name.length>60)throw Error('Name the setup (up to 60 characters).')
 const m=models().find(x=>x.id===input.model)
 if(!m)throw Error('Choose a model for this setup.')
 const device=input.device==='auto'||input.device==='cpu'?input.device:String(input.device??'')
 if(!device||device.length>120)throw Error('Choose a device.')
 const ceiling=Math.min(modelFacts(m)?.trained||131072,262144)
 const context=Number(input.context)
 if(!Number.isInteger(context)||context<2048||context>ceiling)throw Error('Choose a context between 2,048 and '+ceiling.toLocaleString('en-US')+' tokens.')
 const layers=input.layers==='auto'||input.layers==='all'?input.layers:Number(input.layers)
 if(typeof layers==='number'&&!(Number.isInteger(layers)&&layers>=0&&layers<=999))throw Error('GPU layers must be Automatic, All or a number from 0 to 999.')
 const parallel=Number(input.parallel)
 if(![1,2,3,4].includes(parallel))throw Error('Parallel requests must be 1 to 4.')
 const id=typeof input.id==='string'&&s.setups.some(x=>x.id===input.id)?input.id:crypto.randomBytes(6).toString('hex')
 if(s.setups.some(x=>x.id!==id&&x.name.toLowerCase()===name.toLowerCase()))throw Error('Another setup already has this name.')
 const kv=input.kv===undefined||input.kv==='auto'?'auto':input.kv
 if(!['auto','f16','q8_0'].includes(kv))throw Error('Context memory must be Automatic, Full precision or 8-bit.')
 return {id,name,model:m.id,device,context,layers,parallel,...(input.thinking===true?{thinking:true}:{}),...(kv==='auto'?{}:{kv}),...(input.lookup===true?{lookup:true}:{})}
}

// ---- Adding your own model ----
const safeId=text=>text.replace(/[^\w.-]+/g,'-').replace(/^-+|-+$/g,'').slice(0,100)||'model'
function uniqueId(base){
 const taken=new Set(models().map(m=>m.id))
 let id=base,n=2
 while(taken.has(id))id=base+'-'+n++
 return id
}
async function hfJson(url,signal){
 const res=await fetch(url,{signal:AbortSignal.any([signal,AbortSignal.timeout(20000)]),headers:{Accept:'application/json'}})
 if([401,403,404].includes(res.status))throw Error('This model is private, gated or missing. Use a public GGUF file.')
 if(!res.ok)throw Error('Hugging Face did not respond (HTTP '+res.status+'). Try again.')
 return res.json()
}
async function addHuggingFace(link,signal){
 const match=link.match(/^https:\/\/(?:huggingface\.co|hf\.co)\/([\w.-]+)\/([\w.-]+)\/(?:resolve|blob)\/([\w.-]+)\/((?:[\w.-]+\/)*[\w.-]+\.gguf)(?:\?.*)?$/i)
 if(!match)throw Error('Paste a Hugging Face link to a .gguf file, such as https://huggingface.co/owner/repo/blob/main/model-Q4_K_M.gguf.')
 const [,owner,repo,revision,file]=match
 const info=await hfJson('https://huggingface.co/api/models/'+owner+'/'+repo+'/revision/'+encodeURIComponent(revision),signal)
 if(!/^[0-9a-f]{40}$/.test(info.sha||''))throw Error('Could not pin this model version. Try again.')
 const folder=path.posix.dirname(file)==='.'?'':path.posix.dirname(file)
 const listing=await hfJson('https://huggingface.co/api/models/'+owner+'/'+repo+'/tree/'+info.sha+(folder?'/'+folder.split('/').map(encodeURIComponent).join('/'):''),signal)
 const parts=splitParts(file).map(p=>p.replace(/\\/g,'/'))
 const prefix='hf--'+safeId(owner)+'--'+safeId(repo)+'--'
 const files=parts.map(p=>{
   const entry=Array.isArray(listing)&&listing.find(x=>x.path===p)
   if(!entry?.lfs?.oid||!entry.size)throw Error('Could not find '+path.posix.basename(p)+' in this model. Check the link.')
   return {name:prefix+path.posix.basename(p),size:entry.size,hash:entry.lfs.oid,
     url:'https://huggingface.co/'+owner+'/'+repo+'/resolve/'+info.sha+'/'+p.split('/').map(encodeURIComponent).join('/')}
 })
 // The repository's vision file, when it has one, comes with the model so it can see images.
 const projector=(Array.isArray(listing)?listing:[]).filter(x=>/mmproj[^/]*\.gguf$/i.test(x.path)&&x.lfs?.oid&&x.size).sort((a,b)=>visionRank(a.path)-visionRank(b.path))[0]
 const visionFile=projector&&{name:prefix+path.posix.basename(projector.path),size:projector.size,hash:projector.lfs.oid,
   url:'https://huggingface.co/'+owner+'/'+repo+'/resolve/'+info.sha+'/'+projector.path.split('/').map(encodeURIComponent).join('/')}
 const stem=path.posix.basename(file).replace(/(-00001-of-\d{5})?\.gguf$/i,'')
 if(load_store().models.some(m=>m.files?.[0]?.url===files[0].url))throw Error('This model is already in your list.')
 // The first megabytes hold the metadata: reading them now confirms the file is a GGUF model and gives the memory estimate.
 let modelFactsNow=null
 const head=await fetch(files[0].url,{headers:{Range:'bytes=0-25165823'},signal:AbortSignal.any([signal,AbortSignal.timeout(120000)])})
 if(head.ok){
   const tmp=path.join(root,'.head-'+crypto.randomBytes(4).toString('hex'))
   fs.mkdirSync(root,{recursive:true})
   try{
     fs.writeFileSync(tmp,Buffer.from(await head.arrayBuffer()))
     const d=gguf.describe(gguf.readMeta(tmp))
     modelFactsNow={layers:d.layers,trained:d.trained,kvPerToken:d.kvPerToken}
   }catch(e){if(/^Choose a \.gguf/.test(e.message))throw Error('That link is not a GGUF model file.')}finally{fs.rmSync(tmp,{force:true})}
 }
 return {id:uniqueId(safeId(owner)+'/'+safeId(stem)),label:owner+'/'+repo,source:'hf',files,...(visionFile?{vision:visionFile}:{}),facts:modelFactsNow,context:Math.min(modelFactsNow?.trained||4096,8192)}
}
function addFile(file){
 if(!path.isAbsolute(file)||!/\.gguf$/i.test(file))throw Error('Enter the full path to a .gguf file, such as D:\\Models\\my-model-Q4_K_M.gguf.')
 const stat=fs.statSync(file,{throwIfNoEntry:false})
 if(!stat?.isFile())throw Error('No file was found at that path.')
 const missing=splitParts(file).find(f=>!fs.existsSync(f))
 if(missing)throw Error('The model is split into parts and '+path.basename(missing)+' is missing.')
 if(load_store().models.some(m=>m.path&&path.resolve(m.path).toLowerCase()===path.resolve(file).toLowerCase()))throw Error('This model is already in your list.')
 const d=gguf.describe(gguf.readMeta(file))
 const stem=path.basename(file).replace(/(-00001-of-\d{5})?\.gguf$/i,'')
 return {id:uniqueId('local/'+safeId(stem)),label:'File on this computer',source:'file',path:path.resolve(file),
   facts:{layers:d.layers,trained:d.trained,kvPerToken:d.kvPerToken},context:Math.min(d.trained||4096,8192)}
}
async function addModel(source,signal){
 const s=load_store()
 if(s.models.length>=30)throw Error('Remove a model before adding another.')
 const text=String(source??'').trim().replace(/^"(.*)"$/,'$1')
 const m=/^https?:/i.test(text)?await addHuggingFace(text,signal):addFile(text)
 s.models.push(m)
 persist()
 return m
}
function removeModel(id){
 const s=load_store(),m=s.models.find(x=>x.id===id)
 const built=catalog.find(x=>x.id===id)
 if(!m&&!built)throw Error('Unknown model '+id+'.')
 if(worker?.id===id)unload()
 // A built-in model loses its download but stays in the list to download again, with its setups kept for then.
 if(built){for(const f of modelFiles(built))fs.rmSync(filePath(f),{force:true});return}
 // Downloads made by Studio are deleted; a file you pointed to stays where it is.
 for(const f of modelFiles(m))fs.rmSync(filePath(f),{force:true})
 s.models=s.models.filter(x=>x!==m)
 s.setups=s.setups.filter(x=>x.model!==id)
 delete s.use[id]
 persist()
}

// ---- Devices ----
// Chooses the GPU from llama.cpp's device list: dedicated NVIDIA or AMD cards before Intel Arc, then the most
// free memory, so an added card such as an RTX 5090 wins over the processor's built-in graphics.
function parseDevices(text){
 return Array.from(String(text).matchAll(/((?:Vulkan|MTL|Metal|CUDA|ROCm)\d+): (.+?) \((\d+) MiB(?:, (\d+) MiB free)?/g),d=>({id:d[1],name:d[2],total:Number(d[3])*1048576,free:Number(d[4]??d[3])*1048576}))
}
function pickDevice(text){
 const devices=typeof text==='string'?parseDevices(text):text
 const rank=d=>/NVIDIA|Radeon RX|Apple/i.test(d.name)?2:/Intel.*Arc/i.test(d.name)?1:0
 return [...devices].sort((a,b)=>rank(b)-rank(a)||b.free-a.free)[0]||null
}
let deviceList={at:0,list:[]}
async function devices(fresh){
 if(!supported||!fs.existsSync(binary))return []
 if(!fresh&&Date.now()-deviceList.at<20000)return deviceList.list
 try{
   const {stdout,stderr}=await exec(binary,['--list-devices'],{windowsHide:true,timeout:15000,cwd:runtime,env:runtimeEnv()})
   deviceList={at:Date.now(),list:parseDevices(stdout+'\n'+stderr)}
 }catch{deviceList={at:Date.now(),list:[]}}
 return deviceList.list
}
// A dedicated graphics card with this much free memory, for the small helper models: null without one.
async function helperDevice(bytes){
 const d=pickDevice(await devices())
 return d&&/NVIDIA|Radeon RX|Intel.*Arc|Apple/i.test(d.name)&&d.free>=bytes?d:null
}
// Turns a saved choice into llama.cpp arguments. A GPU saved by name is found again even if its number changes.
function resolveDevice(choice,list){
 if(choice==='cpu')return {device:null}
 if(choice==='auto')return {device:pickDevice(list)}
 const found=list.find(d=>d.name===choice)
 return found?{device:found}:{device:pickDevice(list),note:choice+' was not found'}
}
// Speed and memory options, measured with llama.cpp b13525 on an RTX 4080 Laptop GPU (12 GB) with Qwen3.5-9B and
// Gemma 4 12B. llama.cpp already fits layers, flash attention and Mixture of Experts weights to the card (--fit, -ngl
// auto, -fa auto), so Studio leaves those to it.
// - Context memory: an 8-bit KV cache needs half the memory and was about 2% slower. Automatic uses it only when the
//   context would not fit in graphics memory at full precision, where it keeps more layers on the GPU.
// - Reuse text (prompt lookup, --spec-type ngram-simple): drafts tokens from text already in the conversation. Answers
//   that copy from the message, such as corrections and extraction, came 28 to 52% faster; free writing was unchanged.
//   A draft model (Qwen3.5-2B for Qwen3.5-9B) halved the speed of free writing, so Studio does not offer one.
function smallContextMemory(m,setup,device){
 if(setup.kv==='q8_0')return true
 if(setup.kv==='f16'||!(device?.free>0))return false
 try{
   const kvPerToken=modelFacts(m)?.kvPerToken
   if(!kvPerToken)return false
   const tokens=setup.context*setup.parallel
   return modelBytes(m)+kvPerToken*tokens+400e6+tokens*3000>device.free*0.9
 }catch{return false}
}
function serverArgs(m,setup,device){
 const layers=!device?'0':setup.layers==='auto'||setup.layers==='all'?setup.layers:String(setup.layers)
 const projector=visionPath(m)
 return ['-m',modelPath(m),...(projector?['--mmproj',projector]:[]),'--alias',m.id,'--offline','--no-webui','--device',device?.id||'none','-lv','4','-ngl',layers,
   '-c',String(setup.context*setup.parallel),'-np',String(setup.parallel),'--no-kv-unified',
   ...(smallContextMemory(m,setup,device)?['-ctk','q8_0','-ctv','q8_0']:[]),
   ...(setup.lookup===true?['--spec-type','ngram-simple']:[]),
   // Reasoning is off for speed unless the setup asks the model to think before it answers.
   ...((m.thinks||!catalog.includes(m))&&setup.thinking!==true?['--reasoning','off']:[])]
}

// The strongest catalog model whose default setup fits the graphics card, with the same estimate as the setup dialog:
// weights, the KV cache for the context, and working buffers, within 90% of the card's memory. Without a known card,
// the small model that runs well on a processor.
const recommendationMemory=list=>pickDevice(list)?.total||Number(gpu.match(/(\d+)\s*MiB/)?.[1]||0)*1048576
function recommend(list,installedOnly){
 const memory=recommendationMemory(list)
 const fits=m=>{const context=m.context||4096;return modelBytes(m)+(modelFacts(m)?.kvPerToken||0)*context+400e6+context*3000<=memory*0.9}
 const ranked=catalog.filter(m=>m.rank&&(!installedOnly||hasFiles(m))).sort((a,b)=>b.rank-a.rank)
 const choice=memory?ranked.find(fits):ranked.find(m=>m.id==='Qwen/Qwen3.5-2B')
 if(choice||!installedOnly)return choice?.id||null
 // Prefer an existing local setup to requiring a second download. Do not select auxiliary embedding models.
 const candidates=[...ranked,...load_store().models.filter(hasFiles)]
 return candidates.sort((a,b)=>modelBytes(a)-modelBytes(b))[0]?.id||null
}
// The disk the models go to. Their folder may not exist yet.
function diskSpace(){
 let folder=root
 while(!fs.existsSync(folder)&&path.dirname(folder)!==folder)folder=path.dirname(folder)
 return fs.statfsSync(folder)
}
async function status(){
 const disk=diskSpace(),s=load_store(),runtimeReady=fs.existsSync(binary)
 const list=await devices()
 return {supported,gpu,free:disk.bavail*disk.bsize,folder:root,active:worker?.ready?worker.id:null,activeSetup:worker?.ready?worker.setup:null,
   device:worker?.device,layers:worker?.ready?worker.layers:'',smallKv:!!worker?.ready&&worker.smallKv,speeds:Object.fromEntries(speeds),job:!!job,...state,devices:list.map(({name,total,free})=>({name,total,free})),auto:pickDevice(list)?.name,
   setups:s.setups,use:s.use,recommended:recommend(list),gpuEstimate:!!recommendationMemory(list),bestInstalled:runtimeReady?recommend(list,true):null,
   models:models().map(m=>({id:m.id,label:m.label||'',custom:!catalog.includes(m),reasons:!!m.thinks||!catalog.includes(m),source:m.source||'catalog',path:m.path,
     installed:hasFiles(m)&&runtimeReady,vision:vision(m),visionBytes:visionDownload(m)[0]?.size||0,bytes:modelBytes(m),context:m.context||4096,facts:modelFacts(m),
     remaining:[engine,...modelFiles(m)].filter(Boolean).reduce((sum,f)=>sum+(present(f)?0:f.size),0)}))}
}
async function download(f,signal){
 const target=filePath(f),tmp=target+'.part'
 const cached=present(f)
 state.phase=cached?'Checking files':'Downloading '+f.name.split('--').pop()
 const digest=crypto.createHash('sha256')
 let count=0
 try{
   let source
   if(cached)source=fs.createReadStream(target)
   else{
     const res=await fetch(f.url,{signal:AbortSignal.any([signal,AbortSignal.timeout(6*3600000)])})
     if(!res.ok)throw Error('Download failed (HTTP '+res.status+'). Check your network and try again.')
     source=res.body
   }
   async function* checked(){
     for await(const chunk of source){
       signal.throwIfAborted()
       count+=chunk.length
       if(count>f.size)throw Error('Unexpected file size.')
       digest.update(chunk)
       state.done+=chunk.length
       yield chunk
     }
   }
   if(cached){for await(const chunk of checked()){ /* verify before use */ }}
   else await pipeline(checked(),fs.createWriteStream(tmp,{flags:'w'}),{signal})
   if(count!==f.size||digest.digest('hex')!==f.hash){
     if(cached)await fs.promises.rename(target,target+'.invalid-'+Date.now())
     throw Error('File verification failed. Retry the download.')
   }
   if(!cached)await fs.promises.rename(tmp,target)
 }finally{
   if(!cached)await fs.promises.rm(tmp,{force:true}).catch(()=>{})
 }
}
// A new model comes with its vision file; one already installed gets it only when the person adds image reading.
async function install(m,signal,withVision){
 if(!supported)throw Error('Local models are not available for '+platformName()+' on '+process.arch+'. They run on Windows x64, Linux x64 or arm64, and Macs with Apple silicon.')
 fs.mkdirSync(root,{recursive:true})
 const files=[engine,...m.files||[],...(withVision?visionDownload(m):[])]
 const remaining=files.reduce((s,f)=>s+(present(f)?0:f.size),0)
 const disk=diskSpace()
 if(disk.bavail*disk.bsize<remaining+250000000)throw Error('Free up disk space before installing.')
 if(m.path&&!hasFiles(m))throw Error('The model file was moved or deleted. Remove it and add it again.')
 state={id:m.id,phase:'Starting',done:0,total:files.reduce((s,f)=>s+f.size,0)}
 for(const file of files)await download(file,signal)
 signal.throwIfAborted()
 if(!fs.existsSync(binary)){
   state.phase='Installing runtime'
   fs.mkdirSync(runtime,{recursive:true})
   await unpack(path.join(root,engine.name),runtime,{strip:engine.strip||0})
   makeRunnable(binary)
   if(!fs.existsSync(binary))throw Error('The GPU runtime was not found after extraction.')
   deviceList.at=0
 }
}
// One model is loaded at a time, so several agents share the same graphics memory. A setup with parallel
// requests lets that many agents use the loaded model at once; other requests wait their turn.
let idle,requests=0,running=0,loading=null,waiters=[]
const wake=()=>{const list=waiters;waiters=[];list.forEach(f=>f())}
function unload(){
 clearTimeout(idle)
 const w=worker
 worker=null
 if(w)w.child.kill()
}
function releaseLater(){
 clearTimeout(idle)
 idle=setTimeout(()=>{if(!requests&&!job)unload()},config.localIdleMinutes*60000)
 idle.unref()
}
function getModel(id){
 const model=models().find(m=>m.id===id)
 if(!model)throw Error('Add '+(typeof id==='string'?id:'this model')+' in Models → Local models, or choose another model.')
 return model
}
function freePort(){
 return new Promise((resolve,reject)=>{
   const s=net.createServer()
   s.once('error',reject)
   s.listen(0,'127.0.0.1',()=>{
     const port=s.address().port
     s.close(()=>resolve(port))
   })
 })
}
const setupKey=(m,setup)=>JSON.stringify([m.id,modelPath(m),visionPath(m),setup.device,setup.context,setup.layers,setup.parallel,setup.thinking===true,setup.kv||'auto',setup.lookup===true])
// The speed of the last answer of each setup, in tokens per second, by model and setup id ('' for the default).
const speeds=new Map()
function noteSpeed(m,setup,timings){
 if(!(timings?.predicted_n>=16&&timings.predicted_per_second>0))return
 if(speeds.size>60)speeds.delete(speeds.keys().next().value)
 speeds.set(m.id+'|'+(setup.id||''),Math.round(timings.predicted_per_second*10)/10)
}
async function load(m,setup,signal){
 signal.throwIfAborted()
 const key=setupKey(m,setup)
 if(worker?.ready&&worker.key===key)return worker
 if(!supported||!hasFiles(m)||!fs.existsSync(binary))throw Error('Open Models → Local models and '+(m.path?'check the model file':'download this model')+' first.')
 unload()
 const {device,note}=resolveDevice(setup.device,await devices(true))
 signal.throwIfAborted()
 const port=await freePort()
 const secret=crypto.randomBytes(32).toString('hex')
 const child=spawn(binary,[...serverArgs(m,setup,device),'--host','127.0.0.1','--port',String(port)],{
   windowsHide:true,cwd:runtime,stdio:['ignore','ignore','pipe'],
   env:{...runtimeEnv(),LLAMA_API_KEY:secret}
 })
 const w=worker={id:m.id,key,setup:setup.id,parallel:setup.parallel,context:setup.context,child,url:'http://127.0.0.1:'+port,smallKv:smallContextMemory(m,setup,device),
   headers:{Authorization:'Bearer '+secret,'Content-Type':'application/json'},device:'CPU',layers:''}
 let log=''
 child.stderr.on('data',buf=>{
   const text=buf.toString()
   if(log.length<200000)log+=text
   const offload=text.match(/offloaded (\d+)\/(\d+) layers to GPU/i)
   if(offload)w.layers=offload[1]+' of '+offload[2]+' layers on GPU'
   if(device&&/offloaded [1-9]\d*\/\d+ layers to GPU|(Vulkan|MTL|Metal|CUDA)\d+ .*model buffer size/i.test(text))w.device='GPU · '+device.name+(note?' ('+note+')':'')
 })
 const exited=()=>{if(worker===w)worker=null}
 child.on('error',exited);child.on('exit',exited)
 try{
   for(let i=0;i<1200;i++){
     await delay(250,null,{signal})
     if(worker!==w){
       const memory=/out of memory|failed to allocate|ErrorOutOfDeviceMemory/i.test(log)
       throw Error(memory?'Not enough graphics memory for this setup. Lower the context or GPU layers, or choose a smaller model.':'The local engine stopped. Check available memory and your graphics driver.')
     }
     const response=await fetch(w.url+'/v1/models',{headers:w.headers,redirect:'error',signal:AbortSignal.timeout(1500)}).catch(()=>null)
     if(!response?.ok)continue
     const health=await fetch(w.url+'/health',{headers:w.headers,redirect:'error',signal:AbortSignal.timeout(1500)}).catch(()=>null)
     if(!health?.ok)continue
     w.ready=true;releaseLater()
     return w
   }
   throw Error('Loading timed out. Try a smaller model.')
 }catch(error){
   if(worker===w)unload()
   throw error
 }
}
// Waits until the model is loaded with this setup and a request slot is free.
async function acquire(m,setup,signal){
 const key=setupKey(m,setup)
 for(;;){
   signal.throwIfAborted()
   if(loading){await loading.catch(()=>{});continue}
   if(worker?.ready&&worker.key===key){
     if(running<worker.parallel){running++;return worker}
   }else if(!running){
     loading=load(m,setup,signal)
     try{await loading}finally{loading=null;wake()}
     continue
   }
   await new Promise(resolve=>{waiters.push(resolve);signal.addEventListener('abort',resolve,{once:true})})
 }
}
function prepare(id,addVision){
 if(job||requests)throw Error('Please wait for the current local task to finish.')
 const model=getModel(id)
 const controller=job=new AbortController()
 const signal=controller.signal
 install(model,signal,addVision||!hasFiles(model)).then(async()=>{
   state.phase='Loading model'
   await load(model,setupFor(model),signal)
   state={id,phase:'Ready'}
 }).catch(e=>{
   state={id,phase:signal.aborted?'Cancelled':'Failed',error:signal.aborted?'':e.code?'Check disk space and the local model runtime.':e.message==='fetch failed'?'Download failed. Check the network and retry.':e.message}
 }).finally(()=>{job=null;releaseLater()})
}
async function generate(id,messages,signal,options={}){
 if(job)throw Error('Wait for the local model setup to finish.')
 const model=getModel(id),setup=setupFor(model)
 // Images need the model's vision file; PDF files arrive here as text.
 if(messages.some(m=>Array.isArray(m.content)&&m.content.some(p=>p.type==='image_url'))&&!visionPath(model)){
   const name=model.id.split('/').pop()
   throw Error(vision(model)==='missing'?name+' needs its image reader to see images. Open Models → Local models, choose '+name+' and select Add image reading.':
     name+' can\'t see images. Choose a local model that can, such as Gemma 4 or Qwen3.5, or a Claude, Gemini or OpenAI model.')
 }
 requests++
 let held=false
 try{
   const w=await acquire(model,setup,signal)
   held=true
   const longest=setup.context>=32768?4096:setup.context>=16384||model.thinks||!catalog.includes(model)?1600:640
   const response=await fetch(w.url+'/v1/chat/completions',{
     method:'POST',headers:w.headers,redirect:'error',signal:AbortSignal.any([signal,AbortSignal.timeout(config.localAnswerSeconds*1000)]),
     body:JSON.stringify({model:id,messages,
       // No output limit given (Infinity): the model writes until it ends or the context is full.
       ...(Number.isFinite(options.limit||longest)?{max_tokens:Math.min((options.limit||longest)*(setup.thinking===true?2:1),setup.context)}:{}),temperature:options.temperature??0.25,
       // A JSON schema becomes a grammar, so even small models return the requested fields.
       ...(options.json?.schema?{response_format:{type:'json_schema',json_schema:{name:'output',schema:options.json.schema}}}:{}),
       // Autonomous agents use native tool calls; the reply is the whole message.
       ...(options.tools?.length?{tools:options.tools,tool_choice:'auto',parallel_tool_calls:true}:{}),
       // With onTokens the reply streams, so the chat can show how much the model has written.
       ...(options.onTokens?{stream:true,stream_options:{include_usage:true}}:{})})
   })
   if(!response.ok){
     // The engine's own reason, such as a tool call it could not parse, helps the agent loop and the person decide what to do.
     const reason=String((await response.json().catch(()=>null))?.error?.message||'').slice(0,300)
     throw Object.assign(Error(response.status===400&&/context|too long|exceed/i.test(reason||'context')?'Shorten the input or notes to fit the local context, or choose a setup with a longer context in Models → Local models.':'Local generation failed'+(reason?': '+reason:'. Try loading this model again.')),{status:response.status,reason})
   }
   let data
   if(options.onTokens){
     const s=await require('../web/runtime/remote').streamedReply(response,options.onTokens,undefined,{loops:true})
     data={choices:[{message:s.message}],usage:s.usage,timings:s.timings}
   }else data=await response.json()
   noteSpeed(model,setup,data.timings)
   if(options.tools)return {message:data.choices?.[0]?.message,usage:data.usage,device:w.device}
   const answer=data.choices?.[0]?.message?.content
   if(typeof answer!=='string'||!answer.trim())throw Error('The local model returned no text.')
   return {answer,device:w.device}
 }finally{
   if(held){running--;wake()}
   requests--;releaseLater()
 }
}
process.once('exit',unload)
async function command(action,input={}){
 const id=input.model,busy=job||requests
 if(action==='status')return status()
 if(action==='prepare')prepare(id,input.vision===true)
 else if(action==='cancel')job?.abort()
 else if(action==='unload'&&!busy){unload();state={phase:'Idle'}}
 else if(action==='save-setup'){
   const setup=checkSetup(input.setup),s=load_store()
   const at=s.setups.findIndex(x=>x.id===setup.id)
   if(at<0&&s.setups.length>=30)throw Error('Delete a setup before adding another.')
   if(at<0)s.setups.push(setup);else s.setups[at]=setup
   s.use[setup.model]=setup.id
   persist()
 }else if(action==='use-setup'){
   const s=load_store(),setup=s.setups.find(x=>x.id===input.setup)
   if(input.setup&&!setup)throw Error('That setup no longer exists.')
   if(setup)s.use[setup.model]=setup.id
   else delete s.use[getModel(id).id]
   persist()
 }else if(action==='delete-setup'){
   const s=load_store()
   s.setups=s.setups.filter(x=>x.id!==input.setup)
   for(const [model,setup] of Object.entries(s.use))if(setup===input.setup)delete s.use[model]
   persist()
 }else if(action==='add-model'&&!busy){
   const m=await addModel(input.source,AbortSignal.timeout(180000))
   return {...await status(),added:m.id}
 }else if(action==='remove-model'&&!busy)removeModel(id)
 else throw Error('Local engine busy or unknown action.')
 return status()
}
// The context window an on-device model runs with: its saved setup, or the default.
const contextFor=id=>{const m=models().find(x=>x.id===id);return m?setupFor(m).context:4096}
// How many characters of PDF text fit beside a message: about half the context, at three characters a token.
const attachmentRoom=id=>Math.max(4000,Math.floor(contextFor(id)*1.5))
module.exports={engine,llamaBinary:binary,runtimeFolder:runtime,runtimeEnv,command,generate,helperDevice,contextFor,attachmentRoom,visionPath,recommend,status,readyGPU,pickDevice,parseDevices,serverArgs,smallContextMemory,resolveDevice,checkSetup,setupFor,_reset:()=>{store=undefined}}
