// Database drivers for SQL tools in Studio. Each pinned package (see databaseDriverPins in web/runtime/database.js) is
// installed once with npm into the local folder, without running install scripts, and loaded from there.
// Deployed agents list the same packages in their package.json instead.
const fs=require('node:fs'),path=require('node:path'),{createRequire}=require('node:module')
const {execFile}=require('node:child_process')
const {config}=require('./config')
const {npmCli}=require('./npm')
const pending=new Map()
const folder=(name,version)=>path.join(config.localFolder,'drivers',name+'-'+version)
async function loadDriver(name,version){
 if(!/^[a-z0-9-]{1,40}$/.test(name)||!/^\d+\.\d+\.\d+$/.test(version||''))throw Error('Unknown database driver.')
 const dir=folder(name,version)
 const load=()=>createRequire(path.join(dir,'package.json'))(name)
 if(fs.existsSync(path.join(dir,'node_modules',name,'package.json')))return load()
 if(!pending.has(dir))pending.set(dir,install(name,version,dir).finally(()=>pending.delete(dir)))
 await pending.get(dir)
 return load()
}
async function install(name,version,dir){
 const cli=await npmCli()
 const temp=dir+'.tmp'
 fs.rmSync(temp,{recursive:true,force:true})
 fs.mkdirSync(temp,{recursive:true})
 fs.writeFileSync(path.join(temp,'package.json'),JSON.stringify({private:true,dependencies:{[name]:version}}))
 try{
   await new Promise((resolve,reject)=>execFile(process.execPath,[cli,'install','--omit=dev','--ignore-scripts','--no-audit','--no-fund','--loglevel=error'],{cwd:temp,windowsHide:true,timeout:300000,maxBuffer:4e6},
     (e,out,err)=>e?reject(Error('Could not install the '+name+' database driver: '+String(err||e.message).trim().split('\n').slice(-3).join(' ').slice(0,300))):resolve()))
   if(!fs.existsSync(path.join(temp,'node_modules',name,'package.json')))throw Error('The '+name+' database driver was not found after installing. Try again.')
   fs.rmSync(dir,{recursive:true,force:true})
   fs.renameSync(temp,dir)
 }finally{fs.rmSync(temp,{recursive:true,force:true})}
}
module.exports={loadDriver}
