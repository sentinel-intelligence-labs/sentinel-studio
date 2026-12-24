// Workspaces and code sandbox for autonomous agents (desktop edition). The workspaces and the sandbox itself are
// agentWorkspaces in web/runtime/workspace.js, shared with deployed agents. Here Studio installs the files: the same
// pinned wasmtime and python.wasm as code steps, plus the hash-checked Python packages.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto')
const functions=require('./functions.cjs'),{root:runtimeRoot,install:installRuntime,wasmtimeName}=require('./install-functions.cjs')
const {sandboxPins,agentWorkspaces,dataEngine,installDataEngine}=require('../web/runtime/workspace')
const packages=sandboxPins().packages

function sandboxes(folder){
 const store=path.join(runtimeRoot,'packages')
 const hash=file=>crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')
 let packagesChecked=false
 function packagesReady(){
   if(!packagesChecked)try{packagesChecked=packages.every(p=>hash(path.join(store,p.name))===p.sha)}catch{}
   return packagesChecked
 }
 const runtime={wasmtime:path.join(runtimeRoot,wasmtimeName),python:path.join(runtimeRoot,'python.wasm'),packages:packages.map(p=>path.join(store,p.name)),
   ready:()=>functions.ready()&&packagesReady(),
   // NumPy, pandas and matplotlib: installed with the sandbox, used when a program imports them.
   data:dataEngine(path.join(runtimeRoot,'data'))}
 const workspaces=agentWorkspaces(path.join(folder,'agent-runs'),runtime)
 let preparing=null
 // Downloads the WebAssembly runtime, the packages and the data engine, checking every file against its pinned hash.
 async function prepare(){
   if(runtime.ready()&&runtime.data.ready())return
   preparing??=(async()=>{
     if(!functions.ready())await installRuntime()
     fs.mkdirSync(store,{recursive:true})
     for(const p of packages){
       const target=path.join(store,p.name)
       if(fs.existsSync(target)&&hash(target)===p.sha)continue
       const response=await fetch(p.url,{redirect:'error',signal:AbortSignal.timeout(120000)})
       if(!response.ok)throw Error('Could not download the Python packages. Check the connection and retry.')
       const body=Buffer.from(await response.arrayBuffer())
       if(crypto.createHash('sha256').update(body).digest('hex')!==p.sha)throw Error('A Python package failed verification.')
       fs.writeFileSync(target+'.tmp',body);fs.renameSync(target+'.tmp',target)
     }
     packagesChecked=false
     if(!runtime.ready())throw Error('Check the code sandbox files.')
     if(!runtime.data.ready())await installDataEngine(runtime.data.dir)
   })().finally(()=>preparing=null)
   return preparing
 }
 // Assigned, not spread: packageNote is a getter that follows the data engine.
 return Object.assign(workspaces,{prepare})
}
module.exports={sandboxes}
