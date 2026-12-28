// Images on this computer for agents that create them: stable-diffusion.cpp's server with Z-Image Turbo. The runtime
// and the model files are pinned in local-models.json. The server keeps its weights in RAM between images, so a
// language model can keep the graphics card.
const fs=require('node:fs'),path=require('node:path')
const {spawn,execFile}=require('node:child_process')
// The programs get system settings and folders, not Studio's keys.
const {shellEnv}=require('../web/runtime/shell')
const {promisify}=require('node:util')
const exec=promisify(execFile)
const {root,filePath,present,remaining,install,installer,helperServer}=require('./helpers')
const {pinFor,platformName}=require('./platform')
const {images:catalog}=require('./local-models.json')
// The stable-diffusion.cpp build for this computer: Windows x64 and Linux x64 with Vulkan, macOS on Apple silicon with Metal.
const pin=pinFor(catalog.runtimes),supported=!!pin
const runtime=pin?path.join(root,pin.folder):''
const binary=pin?path.join(runtime,pin.binary):'',cli=pin?path.join(runtime,pin.cli):''
const model=catalog.models[0]
const files=Object.values(model.files)
const jobs=installer()

const installed=()=>fs.existsSync(binary)&&files.every(present)
function status(){
 return {supported,...jobs.status(),active:!!server.active(),
   models:[{id:model.id,label:model.label,bytes:[pin,...files].filter(Boolean).reduce((n,f)=>n+f.size,0),installed:installed(),remaining:remaining([pin,...files].filter(Boolean))}]}
}
// The graphics card to draw on: a dedicated card when there is one (an integrated GPU is far slower), else the CPU.
async function device(){
 // A Mac draws with Metal, which the build picks itself.
 if(process.platform==='darwin')return null
 try{
   const {stdout}=await exec(cli,['--list-devices'],{windowsHide:true,timeout:30000,env:{...shellEnv(),...(process.platform==='linux'?{LD_LIBRARY_PATH:[runtime,process.env.LD_LIBRARY_PATH].filter(Boolean).join(':')}:{})}})
   const list=[...stdout.matchAll(/^((?:Vulkan|CUDA)\d+)\t(.+)$/gm)].map(m=>({id:m[1],name:m[2].trim()}))
   const pick=list.find(d=>/NVIDIA|Radeon RX|Radeon Pro|Arc\b/i.test(d.name))||list.find(d=>!/Intel|UHD|Iris|Graphics Controller/i.test(d.name))
   return pick?pick.id.toLowerCase():'cpu'
 }catch{return 'cpu'}
}
const server=helperServer({
 steps:240,stopped:'The image server stopped. Check that the graphics driver is up to date, then try again.',failed:'The image server did not start. Try again.',
 async start(port){
   const backend=await device(),out=path.join(runtime,'output')
   fs.mkdirSync(out,{recursive:true})
   const child=spawn(binary,['--listen-ip','127.0.0.1','--listen-port',String(port),'--model-dir',runtime,'--output-dir',out,'--no-media-view',
     '--diffusion-model',filePath(model.files.diffusion),'--llm',filePath(model.files.llm),'--vae',filePath(model.files.vae),
     ...(backend?['--backend',backend]:[]),'--offload-to-cpu','--steps','8','--cfg-scale','1.0'],{windowsHide:true,stdio:'ignore',cwd:runtime,
     env:{...shellEnv(),...(process.platform==='linux'?{LD_LIBRARY_PATH:[runtime,process.env.LD_LIBRARY_PATH].filter(Boolean).join(':')}:{})}})
   const url='http://127.0.0.1:'+port
   return {child,url,health:url+'/v1/models'}
 }
})
// The address of a running image server, starting it if needed.
async function url(signal){
 if(!installed())throw Error('Z-Image Turbo is not installed. Select the Chat output block and install it under Returns → Images.')
 return server.url(model.id,signal)
}
async function command(action){
 if(action==='status')return status()
 if(action==='cancel'){jobs.cancel();return status()}
 if(action==='install'){
   if(!supported)throw Error('Images on this computer are not available for '+platformName()+' on '+process.arch+'. Choose OpenAI or Gemini in the Chat output settings.')
   jobs.start((state,signal)=>install({runtime:pin,binary,files,spare:500e6,
     tooSmall:bytes=>'Free up disk space before installing: Z-Image Turbo needs '+Math.ceil(bytes/1e9)+' GB.'},state,signal))
   return status()
 }
 throw Error('Unknown image action.')
}
module.exports={command,url,status,installed,stop:server.stop}
