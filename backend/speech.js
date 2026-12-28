// Speech to text on this computer for voice messages and audio files: whisper.cpp's server with a Whisper model.
// The runtime and the models are pinned in local-models.json. The server starts with the model a project asks for.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os')
const {spawn}=require('node:child_process')
// The programs get system settings and folders, not Studio's keys.
const {shellEnv}=require('../web/runtime/shell')
const {root,filePath,present,remaining,install,installer,helperServer}=require('./helpers')
const {pinFor,platformName,systemProgram}=require('./platform')
const {speech}=require('./local-models.json')
// The pinned whisper.cpp build for this computer, or on a Mac the whisper-server Homebrew installs.
const pin=pinFor(speech.runtimes)
const system=!pin&&process.platform==='darwin'?()=>systemProgram(speech.system):()=>null
const runtime=pin?path.join(root,pin.folder):''
const programPath=()=>pin?path.join(runtime,pin.binary):system()||''
const supported=!!pin||process.platform==='darwin'
const model=id=>speech.models.find(m=>m.id===id)
const jobs=installer()
const installed=id=>{const m=model(id);const b=programPath();return !!m&&!!b&&fs.existsSync(b)&&present(m.file)}

const server=helperServer({
 stopped:'The speech server stopped. Try again.',failed:'The speech server did not start. Try again.',
 start(port,id){
   const threads=Math.max(2,Math.min(8,Math.floor(os.cpus().length/2)))
   const child=spawn(programPath(),['-m',filePath(model(id).file),'--host','127.0.0.1','--port',String(port),'-l','auto','-t',String(threads)],{windowsHide:true,stdio:'ignore',cwd:runtime||root,
     env:{...shellEnv(),...(process.platform==='linux'&&runtime?{LD_LIBRARY_PATH:[runtime,process.env.LD_LIBRARY_PATH].filter(Boolean).join(':')}:{})}})
   return {child,url:'http://127.0.0.1:'+port+'/inference',health:'http://127.0.0.1:'+port+'/health'}
 }
})
function status(){
 return {supported,...jobs.status(),active:server.active(),
   models:speech.models.map(m=>({id:m.id,label:m.label,bytes:m.file.size,installed:installed(m.id),remaining:remaining([pin,m.file].filter(Boolean))}))}
}
// The address of a running server for this model, starting it if needed. One model runs at a time.
async function url(id,signal){
 if(!model(id))throw Error('Choose Whisper small, Whisper base or OpenAI to transcribe audio.')
 if(!installed(id))throw Error(id+' is not installed. Select the Chat input block and install it under Accepts → Audio.')
 return server.url(id,signal)
}
// Models → install and status, from the Chat input settings.
async function command(action,input={}){
 if(action==='status')return status()
 if(action==='cancel'){jobs.cancel();return status()}
 if(action==='install'){
   const m=model(input.id)
   if(!m)throw Error('Choose Whisper small or Whisper base.')
   if(!supported)throw Error('Speech to text on this computer is not available for '+platformName()+' on '+process.arch+'. Choose OpenAI in the Chat input settings.')
   if(!pin&&!system())throw Error('Install whisper.cpp first: run brew install whisper-cpp in Terminal, then try again. Or choose OpenAI in the Chat input settings.')
   jobs.start((state,signal)=>install({runtime:pin,binary:programPath(),files:[m.file],spare:100e6},state,signal),m.id)
   return status()
 }
 throw Error('Unknown speech action.')
}
module.exports={command,url,status,installed,stop:server.stop}
