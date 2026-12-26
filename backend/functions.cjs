const {root,install,wasmtimeName,wasmtimePin}=require('./install-functions.cjs')
const path=require('node:path'),fs=require('node:fs'),crypto=require('node:crypto'),{runScript}=require('../web/runtime/workspace')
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
// Code steps run through the same runner as deployed agents (runScript in web/runtime/workspace.js).
async function run(op,source,input,signal){
 if(setup)throw Error('Function runtime busy. Try again shortly.')
 if(!['Python','JavaScript'].includes(op)||typeof input!=='string'||input.length>50000||typeof source!=='string'||!source.trim()||source.length>4000)throw Error('Use a script of 1–4,000 characters and input up to 50,000 characters.')
 if(!ready())throw Error('Open the function editor and choose Install runtimes.')
 jobs++
 try{return await runScript({wasmtime:path.join(root,wasmtimeName),python:path.join(root,'python.wasm'),quickjs:path.join(root,'qjs.wasm')},op,source,input,signal)}
 finally{jobs--}
}
module.exports={run,configure,ready}
