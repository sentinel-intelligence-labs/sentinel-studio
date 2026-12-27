// Run each customer journey with its own disk workspace and browser profile.
const {spawn}=require('node:child_process')
const {once}=require('node:events')
const fs=require('node:fs'),path=require('node:path'),os=require('node:os')
async function check(name){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'studio-check-'))
 fs.mkdirSync(path.join(dir,'releases'))
 // STUDIO_CATALOG=local: templates come from this checkout's catalog/, not from GitHub.
 const env={...process.env,STUDIO_DATA:dir,STUDIO_URL:'',PORT:'0',STUDIO_CATALOG:'local'}
 const server=spawn(process.execPath,['server.js'],{env,windowsHide:true,stdio:['ignore','pipe','inherit']})
 const stopped=once(server,'exit')
 try{
   const [line]=await Promise.race([once(server.stdout,'data'),stopped.then(()=>{throw Error('Studio failed to start')})])
   env.PORT=new URL(String(line).trim().split(' ').pop()).port
   const child=spawn(process.execPath,['scripts/'+name+'.cjs'],{env,windowsHide:true,stdio:'inherit'})
   const [code]=await once(child,'exit')
   if(code!==0)throw Error(name+' failed')
 }finally{
   server.kill()
   await stopped
   fs.rmSync(dir,{recursive:true,force:true,maxRetries:5})
 }
}
async function main(){
 const failed=[]
 for(const name of ['first-run','first-result','builder-journey','draft-switching','layout-review','browser-smoke','customer-review','deployment-smoke','voice-smoke'])try{await check(name)}catch(e){failed.push(e.message)}
 if(failed.length)throw Error(failed.join('; '))
}
main().catch(e=>{console.error(e);process.exitCode=1})
