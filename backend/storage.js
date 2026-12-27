// Desktop workspace file. Same version protocol as the team server: a write must name the version it replaces.
// Long document texts in knowledge blocks are kept apart, in documents/<sha256>.txt, each written once: the workspace
// names them with "valueRef" in place of "value", so an autosave does not send or write them again. Loading puts the
// texts back, so the rest of Studio sees whole blocks. Documents no saved copy names are removed after a while.
const {whenUnlocked,replaceFile}=require('./replace-file')
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto')
const hash=text=>crypto.createHash('sha256').update(text).digest('hex')
const limit=50000000,documentLimit=60000000
const isRef=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v)
// Every object in a workspace that names a document instead of holding its text.
function documentRefs(data,found=[]){
 if(Array.isArray(data))for(const v of data)documentRefs(v,found)
 else if(data&&typeof data==='object'){
   if(isRef(data.valueRef)&&data.value===undefined)found.push(data)
   for(const v of Object.values(data))if(v&&typeof v==='object')documentRefs(v,found)
 }
 return found
}
function valid(data){
 return Array.isArray(data?.projects)&&!!data.projects[data.index]&&data.projects.every(p=>Array.isArray(p?.nodes)&&Array.isArray(p?.edges))
}
function workspaceStore(dir){
 const file=path.join(dir,'workspace.json'),backup=path.join(dir,'workspace.previous.json'),docs=path.join(dir,'documents')
 const docFile=id=>path.join(docs,id+'.txt')
 // Removes documents that neither the workspace nor its last good copy names, once they are ten minutes old (a
 // document is stored just before the save that names it).
 function tidy(texts){
   const named=new Set(texts.flatMap(t=>[...t.matchAll(/"valueRef":"([a-f0-9]{64})"/g)].map(m=>m[1])))
   let names=[]
   try{names=fs.readdirSync(docs)}catch{return}
   for(const name of names){
     const id=name.replace(/\.txt$/,''),at=path.join(docs,name)
     try{if(!named.has(id)&&Date.now()-fs.statSync(at).mtimeMs>600000)fs.rmSync(at)}catch{}
   }
 }
 function read(){
   try{return fs.readFileSync(file,'utf8')}
   catch(e){if(e.code==='ENOENT')return 'null';throw e}
 }
 return {
   limit,
   load(){
     const text=read(),workspace=JSON.parse(text)
     for(const o of documentRefs(workspace)){
       try{o.value=fs.readFileSync(docFile(o.valueRef),'utf8')}
       catch{o.value='';o.missing='This document is missing from the documents folder in the Studio data folder. Add it again.'}
       delete o.valueRef
     }
     return {version:hash(text),workspace}
   },
   documentLimit,
   // Keeps one document text; returns its id, the SHA-256 of the text.
   putDocument(text){
     const id=hash(text),at=docFile(id)
     if(!fs.existsSync(at)){
       fs.mkdirSync(docs,{recursive:true,mode:0o700})
       fs.writeFileSync(at+'.tmp',text,{mode:0o600})
       replaceFile(at+'.tmp',at)
     }else fs.utimesSync(at,new Date(),new Date())
     return id
   },
   save(text,expected){
     const current=read()
     if(expected!==hash(current))return {conflict:true}
     let data
     try{data=JSON.parse(text)}catch{return {invalid:true}}
     if(!valid(data))return {invalid:true}
     const missing=[...new Set(documentRefs(data).map(o=>o.valueRef))].filter(id=>!fs.existsSync(docFile(id)))
     if(missing.length)return {missing}
     fs.mkdirSync(dir,{recursive:true,mode:0o700})
     // Keep the last good copy for manual recovery.
     if(current!=='null')whenUnlocked(()=>fs.writeFileSync(backup,current,{mode:0o600}))
     whenUnlocked(()=>fs.writeFileSync(file+'.tmp',text,{mode:0o600}))
     replaceFile(file+'.tmp',file)
     tidy([text,current])
     return {version:hash(text)}
   }
 }
}
module.exports={workspaceStore,valid,hash,documentRefs}
