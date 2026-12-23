const http=require('node:http')
const {spawn}=require('node:child_process')
const port=Number(process.env.PORT||4180)
const url='http://127.0.0.1:'+port
delete process.env.STUDIO_URL
const handler=require('../server')
function open(){
  console.log('Open '+url+' in your browser.')
  if(process.env.STUDIO_NO_OPEN!=='1'){
    const browser=spawn('explorer.exe',[url],{windowsHide:true,stdio:'ignore'})
    browser.on('error',()=>console.log('Copy the address above into your browser.'))
    browser.unref()
  }
}
const server=http.createServer(handler)
server.on('error',async e=>{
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
server.listen(port,'127.0.0.1',()=>{
  console.log('Sentinel Studio | Windows pilot\nKeep this window open. Press Ctrl+C to stop Studio.\n')
  open()
})
process.on('SIGINT',()=>process.exit(0))
process.on('SIGTERM',()=>process.exit(0))

