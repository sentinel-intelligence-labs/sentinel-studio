// npm packages Studio installs on first use, such as database drivers and the OCR engine. Each set of pinned versions
// goes into its own folder under the local folder, installed with npm without running install scripts, and is loaded
// from there. A half-finished install never replaces a working one.
const fs=require('node:fs'),path=require('node:path'),{createRequire}=require('node:module')
const {execFile}=require('node:child_process')
const {config}=require('./config')
const {npmCli}=require('./npm')
const pending=new Map()
// dependencies: {name: exact version}. Returns a require function for the folder.
async function packageFolder(group,key,dependencies,what){
 if(!/^[a-z0-9-]{1,40}$/.test(group)||!/^[a-z0-9._@-]{1,80}$/i.test(key))throw Error('Unknown package.')
 for(const [name,version] of Object.entries(dependencies))if(!/^(@[a-z0-9.-]+\/)?[a-z0-9._-]{1,80}$/.test(name)||!/^\d+\.\d+\.\d+$/.test(version))throw Error('Unknown package.')
 const dir=path.join(config.localFolder,group,key)
 const done=()=>Object.keys(dependencies).every(name=>fs.existsSync(path.join(dir,'node_modules',...name.split('/'),'package.json')))
 if(!done()){
   if(!pending.has(dir))pending.set(dir,install(dir,dependencies,what).finally(()=>pending.delete(dir)))
   await pending.get(dir)
 }
 return {dir,require:createRequire(path.join(dir,'package.json'))}
}
async function install(dir,dependencies,what){
 const cli=await npmCli()
 const temp=dir+'.tmp'
 fs.rmSync(temp,{recursive:true,force:true})
 fs.mkdirSync(temp,{recursive:true})
 fs.writeFileSync(path.join(temp,'package.json'),JSON.stringify({private:true,dependencies}))
 try{
   await new Promise((resolve,reject)=>execFile(process.execPath,[cli,'install','--omit=dev','--ignore-scripts','--no-audit','--no-fund','--loglevel=error'],{cwd:temp,windowsHide:true,timeout:600000,maxBuffer:4e6},
     (e,out,err)=>e?reject(Error('Could not install '+what+': '+String(err||e.message).trim().split('\n').slice(-3).join(' ').slice(0,300))):resolve()))
   if(!Object.keys(dependencies).every(name=>fs.existsSync(path.join(temp,'node_modules',...name.split('/'),'package.json'))))throw Error(what+' was not found after installing. Try again.')
   fs.rmSync(dir,{recursive:true,force:true})
   fs.renameSync(temp,dir)
 }finally{fs.rmSync(temp,{recursive:true,force:true})}
}
module.exports={packageFolder}
