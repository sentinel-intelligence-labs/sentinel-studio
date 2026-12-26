// Search by meaning on this computer: Qwen3 embedding and reranking models in llama.cpp's server. They run on a
// dedicated graphics card with room for them (reranking twelve passages takes about 0.1 s there and several seconds on
// a processor), otherwise on the processor, and start on first use. Passage vectors are kept in the data folder, so
// each document is read once.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os')
const {spawn}=require('node:child_process')
const {root,filePath,present,remaining,install,installer,helperServer}=require('./helpers')
const {platformName}=require('./platform')
const {config}=require('./config')
const {search}=require('./local-models.json')
// The same llama.cpp build as local models.
const {engine:runtime,llamaBinary:binary,runtimeFolder:folder,runtimeEnv}=require('./local')
const supported=!!runtime
const {knowledgeSearch,meaningModels}=require('../web/runtime/search')
const files=[search.embed.file,search.rerank.file]
const jobs=installer()
const installed=()=>fs.existsSync(binary)&&files.every(present)

// warm sends one small request, since a graphics card compiles its programs on the first.
function llamaServer(model,mode,name,warm){
 return helperServer({stopped:'The '+name+' model stopped. Try again.',failed:'The '+name+' model did not start. Try again.',warm,
   async start(port){
     const threads=Math.max(2,Math.min(8,Math.floor(os.cpus().length/2))),gpu=await require('./local').helperDevice(1.5e9)
     const child=spawn(binary,['-m',filePath(model.file),...mode,'--host','127.0.0.1','--port',String(port),'--device',gpu?.id||'none','-ngl',gpu?'99':'0',
       '-c','8192','-b','8192','-ub','8192','-t',String(threads),'--no-webui','--offline'],{windowsHide:true,stdio:'ignore',cwd:folder,env:runtimeEnv()})
     const url='http://127.0.0.1:'+port
     return {child,url,health:url+'/health'}
   }})
}
const post=(url,body)=>fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(60000)})
const embedder=llamaServer(search.embed,['--embedding','--pooling','last'],'embedding',url=>post(url+'/v1/embeddings',{input:['Warm up']}))
const reranker=llamaServer(search.rerank,['--reranking'],'reranking',url=>post(url+'/v1/rerank',{query:'Warm up',documents:['Warm up']}))

// The addresses of the two servers, starting them if needed.
async function urls(signal){
 if(!installed())throw Error('Search by meaning is not installed. Select a knowledge block and install it under Search.')
 const [embed,rerank]=await Promise.all([embedder.url(search.embed.id,signal),reranker.url(search.rerank.id,signal)])
 return {embed,rerank}
}
// Passage vectors by text hash: a file of records, each the 32-byte SHA-256 of the passage and its vector.
function vectorStore(file,dims){
 const map=new Map(),fresh=[],record=32+dims*4
 let loaded=false
 function load(){
   if(loaded)return
   loaded=true
   let buffer
   try{buffer=fs.readFileSync(file)}catch{return}
   for(let at=0;at+record<=buffer.length;at+=record)
     map.set(buffer.toString('hex',at,at+32),new Float32Array(buffer.buffer.slice(buffer.byteOffset+at+32,buffer.byteOffset+at+record)))
 }
 return {
   get(key){load();return map.get(key)},
   set(key,vector){load();map.set(key,vector);if(vector.length===dims)fresh.push(key)},
   save(){
     if(!fresh.length)return
     const out=Buffer.alloc(fresh.length*record)
     fresh.forEach((key,i)=>{out.write(key,i*record,'hex');Buffer.from(map.get(key).buffer).copy(out,i*record+32)})
     fresh.length=0
     try{fs.mkdirSync(path.dirname(file),{recursive:true});fs.appendFileSync(file,out)}
     catch{console.error('Could not save search vectors in '+file+'. Documents will be read again next time.')}
   }
 }
}
let models
const meaning=()=>models??=meaningModels({searchUrls:urls},vectorStore(path.join(config.dataFolder,'search',search.embed.id+'.vectors'),1024))
// The best passages for a question, from the passages a project's knowledge blocks hold.
const searchPassages=(passages,query,signal,details)=>knowledgeSearch(passages,query,meaning(),{signal,details})

function status(){
 return {supported,...jobs.status(),installed:installed(),active:!!embedder.active(),
   bytes:[runtime,...files].filter(Boolean).reduce((n,f)=>n+f.size,0),remaining:remaining([runtime,...files].filter(Boolean))}
}
// Install and status, from a knowledge block's Search setting.
async function command(action){
 if(action==='status')return status()
 if(action==='cancel'){jobs.cancel();return status()}
 if(action==='install'){
   if(!supported)throw Error('Search by meaning on this computer is not available for '+platformName()+' on '+process.arch+'. Use keyword search instead.')
   jobs.start((state,signal)=>install({runtime,binary,files,spare:300e6},state,signal))
   return status()
 }
 throw Error('Unknown search action.')
}
module.exports={command,urls,searchPassages,status,installed,stop:()=>{embedder.stop();reranker.stop()}}
