const http=require('node:http')
const {spawn}=require('node:child_process')
const port=Number(process.env.PORT||4180)
const url='http://127.0.0.1:'+port
delete process.env.STUDIO_URL
// A downloaded update goes in place before Studio's own files load.
const path=require('node:path'),fs=require('node:fs'),root=path.join(__dirname,'..')
try{require('./updates').applyStaged(root,{log:console.log})}
catch(e){console.error('The update could not be put in place ('+e.message+'). Studio starts with the version it had.')}
// After Restart in Help → Updates the browser tab reloads by itself, so no new tab opens.
const marker=path.join(root,'.update','restarting'),restarted=fs.existsSync(marker)
if(restarted)fs.rmSync(marker,{force:true})
const handler=require('../server')
handler.keepRunning()
function open(){
  console.log('Open '+url+' in your browser.')
  if(process.env.STUDIO_NO_OPEN==='1'||restarted)return
  // The system's way to open a link: Explorer on Windows, open on macOS, xdg-open on Linux desktops.
  const tab=()=>{
    const opener=process.platform==='win32'?'explorer.exe':process.platform==='darwin'?'open':'xdg-open'
    const browser=spawn(opener,[url],{windowsHide:true,stdio:'ignore',detached:process.platform!=='win32'})
    browser.on('error',()=>console.log('Copy the address above into your browser.'))
    browser.unref()
  }
  // Its own window by default. Detached, so closing Studio's console never closes a browser it started.
  const app=require('./config').config.window==='app'&&require('./window').appBrowser()
  if(!app)return tab()
  const browser=spawn(app,['--app='+url+'/#desktop'],{windowsHide:true,stdio:'ignore',detached:true})
  browser.on('error',tab)
  browser.unref()
}
const server=http.createServer(handler)
// Moving to the background starts this copy while the windowed one is still stopping, so it waits for the port.
let waits=0
server.on('error',async e=>{
  if(e.code==='EADDRINUSE'&&process.env.STUDIO_TAKE_OVER==='1'&&waits++<60)return setTimeout(()=>server.listen(port,'127.0.0.1'),250)
  if(e.code==='EADDRINUSE'){
    try{
      const status=await fetch(url+'/studio-status',{redirect:'error',signal:AbortSignal.timeout(1500)})
      if((await status.json()).studio==='pilot-1'){
        console.log('Studio is already open.');open();return
      }
    }catch{}
  }
  console.error('Studio could not start. Check whether another app is using port '+port+'.')
  process.exitCode=1
})
server.on('listening',()=>{
  console.log('Sentinel Studio | '+({win32:'Windows',darwin:'macOS',linux:'Linux'}[process.platform]||process.platform)+(process.env.STUDIO_BACKGROUND==='1'?'\nRunning in the background.\n':'\nStudio is running in this window. Closing it, or pressing Ctrl+C, stops Studio.\nTo close this window and keep Studio running, choose Settings > Keep Studio running.\n'))
  open()
})
server.listen(port,'127.0.0.1')
process.on('SIGINT',()=>process.exit(0))
process.on('SIGTERM',()=>process.exit(0))

