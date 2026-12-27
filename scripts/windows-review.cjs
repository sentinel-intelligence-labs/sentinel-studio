// Run on Windows with candidate ZIP and optionally an older trusted Studio ZIP.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),net=require('node:net')
const {spawn,execFileSync}=require('node:child_process'),{once}=require('node:events')
const assert=require('node:assert/strict'),{chromium}=require('playwright')
const [candidate,prior]=process.argv.slice(2)
// Exercise the actual package with a disposable signing identity. No release
// secrets or application trust settings change. The fixture serves only localhost.
async function stageUpgrade(root,current,archive){
 const {updater,signManifest,releasePublicKey,verifyManifest}=require('../backend/updates')
 const crypto=require('node:crypto'),http=require('node:http')
 const {privateKey}=crypto.generateKeyPairSync('ed25519')
 const keys=[releasePublicKey(privateKey)]
 const name='Sentinel-Studio-Windows-x64.zip',bytes=fs.readFileSync(archive)
 const version=dir=>JSON.parse(fs.readFileSync(path.join(dir,'package.json'))).version
 const target=version(current)
 // Previews can have the same version. Change only the disposable older copy's metadata.
 if(version(root)===target){
   const file=path.join(root,'package.json'),pkg=JSON.parse(fs.readFileSync(file))
   pkg.version='0.0.1';fs.writeFileSync(file,JSON.stringify(pkg))
 }
 const from=version(root)
 const manifest=Buffer.from(JSON.stringify({product:'sentinel-studio',version:target,date:new Date().toISOString(),files:{
   'Windows-x64':{name,size:bytes.length,sha256:crypto.createHash('sha256').update(bytes).digest('hex')}
 }}))
 const signature=signManifest(manifest,privateKey.export({format:'pem',type:'pkcs8'}))
 assert.throws(()=>verifyManifest(manifest,signature),/not signed/)
 const files=new Map([['/release.json',manifest],['/release.json.sig',signature],['/'+name,bytes]])
 const server=http.createServer((req,res)=>{
   if(!files.has(req.url))res.writeHead(404)
   res.end(files.get(req.url))
 })
 server.listen(0,'127.0.0.1')
 await once(server,'listening')
 try{
   const options={root,keys,platform:'win32-x64',source:'http://127.0.0.1:'+server.address().port+'/'}
   const update=updater(options)
   const bad=Buffer.from(bytes);bad[bad.length-1]^=1
   files.set('/'+name,bad)
   await assert.rejects(update.download(),/signed checksum/)
   assert.ok(!update.status().ready)
   files.set('/'+name,bytes)
   assert.equal((await update.download()).ready.version,target)
   assert.equal(version(root),from)
   return ()=>{
     assert.equal(version(root),target)
     assert.equal(updater(options).rollback().ready.version,from)
     return ()=>assert.equal(version(root),from)
   }
 }finally{server.closeAllConnections();server.close()}
}
async function main(){
 if(process.platform!=='win32'||!candidate)throw Error('Usage on Windows: node scripts/windows-review.cjs candidate.zip [previous.zip]')
 const temp=fs.mkdtempSync(path.join(os.tmpdir(),'Studio review '))
 function unpack(zip,name){
   const dest=path.join(temp,name)
   fs.mkdirSync(dest)
   execFileSync('tar.exe',['-xf',path.resolve(zip),'-C',dest],{windowsHide:true})
   const cwd=path.join(dest,'Sentinel-Studio-Windows-x64')
   for(const file of ['Start Sentinel Studio.cmd','runtime/node.exe','backend/launcher.cjs'])assert.ok(fs.existsSync(path.join(cwd,file)),file)
   return cwd
 }
 let browser
 async function launch(cwd,data,task){
   const socket=net.createServer()
   socket.listen(0,'127.0.0.1');await once(socket,'listening')
   const port=socket.address().port
   await new Promise(resolve=>socket.close(resolve))
   const child=spawn(path.join(cwd,'runtime/node.exe'),['backend/launcher.cjs'],{cwd,windowsHide:true,stdio:['ignore','pipe','inherit'],
    env:{...process.env,PORT:String(port),STUDIO_NO_OPEN:'1',STUDIO_DATA:data,STUDIO_LOCAL_FOLDER:path.join(temp,'models'),STUDIO_CATALOG:'local',STUDIO_BACKGROUND:'0',STUDIO_URL:''}})
   const exit=once(child,'exit')
   let page
   try{
     const ready=new Promise(resolve=>{
       let log=''
       child.stdout.on('data',chunk=>{log+=chunk;if(log.includes('Open http://127.0.0.1:'))resolve()})
     })
     await Promise.race([ready,exit.then(()=>{throw Error('Launcher failed')}),
       new Promise((_,reject)=>setTimeout(()=>reject(Error('Launcher timeout')),30000).unref())])
     page=await browser.newPage({viewport:{width:1092,height:614}})
     page.setDefaultTimeout(15000)
     const errors=[]
     page.on('pageerror',e=>errors.push(e.message))
     await page.goto('http://127.0.0.1:'+port+'/#desktop')
     await task(page)
     assert.deepEqual(errors,[])
   }finally{
     if(child.exitCode===null)child.kill()
     await exit
     await page?.close()
   }
 }
 try{
   const current=unpack(candidate,'current')
   browser=await chromium.launch({channel:'chrome'})
   for(const [label,cwd] of [['clean',current],...(prior?[['upgrade',unpack(prior,'previous')]]:[])]){
     const dir=path.join(temp,label),mark='Returns desk '+label
     fs.mkdirSync(dir)
     await launch(cwd,dir,async p=>{
       const start=Date.now()
       await p.click('#startTemplate');await p.click('#startNotes')
       await p.fill('#notesName',mark)
       await p.fill('#notesText','A return needs a receipt within 42 days of purchase.')
       await p.fill('#notesQuestion','How many days do I have for a return?')
       await p.click('#confirm')
       await p.waitForSelector('#chat .msg:not(.user):has-text("42 days")')
       console.log(label,'first answer in',Date.now()-start,'ms (scripted)')
       const file=path.join(dir,'workspace.json')
       for(let i=0;i<100;i++){
         if(fs.existsSync(file)&&fs.readFileSync(file,'utf8').includes(mark))return
         await new Promise(resolve=>setTimeout(resolve,100))
       }
       throw Error('Workspace not saved')
     })
     const reopen=async p=>{
       await p.waitForSelector('.node.knowledge')
       assert.ok((await p.innerText('body')).includes(mark))
       await p.click('#run')
       await p.fill('#query','How many days do I have for a return?')
       await p.click('#send')
       await p.waitForSelector('#chat .msg:not(.user):has-text("42 days")')
       console.log(label,'saved project survived interruption and reopened with a verified answer')
     }
     if(label==='clean')await launch(current,dir,reopen)
     else{
       const rollback=await stageUpgrade(cwd,current,candidate)
       await launch(cwd,dir,reopen)
       const verify=rollback()
       await launch(cwd,dir,reopen)
       verify()
       console.log('Signed package, corrupt archive rejection and rollback passed')
     }
   }
 }finally{
   await browser?.close()
   fs.rmSync(temp,{recursive:true,force:true,maxRetries:5})
 }
}
main().catch(e=>{console.error(e);process.exitCode=1})
