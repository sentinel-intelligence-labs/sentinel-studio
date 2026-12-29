// Starts Studio without a window and exits. The start scripts run it with "open": it waits until Studio answers, opens
// Studio's window and closes the terminal it ran in. If Studio does not start it exits with 1, and the start script
// runs Studio in the terminal instead, where the error can be read. Without "open" it runs at sign-in, from the
// shortcut in the Startup folder on Windows (background.js), and opens nothing. With "run", on Windows, it stays and does
// what the start script does in a terminal: it runs Studio, and runs it again after an update.
const path=require('node:path'),fs=require('node:fs'),root=path.join(__dirname,'..')
const start=()=>require('./background').background({root}).startHidden()
function run(){
 const file=name=>path.join(root,'runtime',name)
 // An update may bring a new Node.js runtime. Windows does not replace a running program, but lets it be renamed.
 try{fs.rmSync(file('node.old.exe'),{force:true})}catch{}
 if(fs.existsSync(file('node.new.exe')))try{
   fs.renameSync(file('node.exe'),file('node.old.exe'))
   try{fs.renameSync(file('node.new.exe'),file('node.exe'))}catch(e){fs.renameSync(file('node.old.exe'),file('node.exe'));throw e}
 }catch{} // The start script replaces it at the next start.
 // The hidden console given to Studio serves every program it starts, so none opens a window of its own.
 const child=require('node:child_process').spawn(file('node.exe'),[path.join(__dirname,'launcher.cjs')],{cwd:root,windowsHide:true,stdio:'ignore'})
 child.on('error',()=>process.exit(1))
 child.on('exit',code=>code===75?run():process.exit(code??1))
}
async function open(){
 const url='http://127.0.0.1:'+require('./config').config.port
 const running=()=>fetch(url+'/studio-status',{redirect:'error',signal:AbortSignal.timeout(1500)}).then(r=>r.json()).then(s=>s.studio==='pilot-1').catch(()=>false)
 if(!await running()){
   console.log('Starting Sentinel Studio...')
   const child=start()
   let ended=false
   child.on('exit',()=>{ended=true});child.on('error',()=>{ended=true})
   while(!await running()){
     if(ended)return 1
     await new Promise(r=>setTimeout(r,150))
   }
 }
 const window=require('./window')
 await window.openStudio(url)
 window.closeTerminal()
 return 0
}
if(process.argv[2]==='open')open().catch(e=>{console.error(e.message);return 1}).then(code=>{process.exitCode=code})
else if(process.argv[2]==='run')run()
else start()
