// Desktop workspace file. Same version protocol as the team server: a write must name the version it replaces.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto')
const hash=text=>crypto.createHash('sha256').update(text).digest('hex')
const limit=50000000
function valid(data){
 return Array.isArray(data?.projects)&&!!data.projects[data.index]&&data.projects.every(p=>Array.isArray(p?.nodes)&&Array.isArray(p?.edges))
}
function workspaceStore(dir){
 const file=path.join(dir,'workspace.json'),backup=path.join(dir,'workspace.previous.json')
 function read(){
   try{return fs.readFileSync(file,'utf8')}
   catch(e){if(e.code==='ENOENT')return 'null';throw e}
 }
 return {
   limit,
   load(){
     const text=read()
     return {version:hash(text),workspace:JSON.parse(text)}
   },
   save(text,expected){
     const current=read()
     if(expected!==hash(current))return {conflict:true}
     let data
     try{data=JSON.parse(text)}catch{return {invalid:true}}
     if(!valid(data))return {invalid:true}
     fs.mkdirSync(dir,{recursive:true,mode:0o700})
     // Keep the last good copy for manual recovery.
     if(current!=='null')fs.writeFileSync(backup,current,{mode:0o600})
     fs.writeFileSync(file+'.tmp',text,{mode:0o600})
     fs.renameSync(file+'.tmp',file)
     return {version:hash(text)}
   }
 }
}
module.exports={workspaceStore,valid,hash}
