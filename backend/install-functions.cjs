// The function and sandbox runtime: wasmtime for this computer (the same pinned builds deployments use), CPython and
// QuickJS compiled to WebAssembly. Every download is checked against its SHA-256.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto')
const {config}=require('./config')
const {sandboxPins}=require('../web/runtime/workspace')
const {unpack}=require('./platform')
const root=path.join(config.localFolder,'functions')
const wasmtimePin=()=>sandboxPins().wasmtime[process.platform+'-'+process.arch]
const wasmtimeName=process.platform==='win32'?'wasmtime.exe':'wasmtime'
const assets=[
 ['python.wasm','vmware-archive/webassembly-language-runtimes/releases/download/python/3.12.0%2B20231211-040d5a6/python-3.12.0.wasm','e5dc5a398b07b54ea8fdb503bf68fb583d533f10ec3f930963e02b9505f7a763'],
 ['qjs.wasm','quickjs-ng/quickjs/releases/download/v0.18.0/qjs-wasi.wasm','2c218412cb8b17e46ee91bea7556ec38f5b9b6bd6312fddd3ceeed14aa71eaaa']
]
async function install(){
 const pin=wasmtimePin()
 if(!pin)throw Error('The function runtime supports Windows x64, macOS and Linux (x64 or arm64).')
 fs.mkdirSync(root,{recursive:true})
 for(const [file,url,digest] of assets){
   const target=path.join(root,file)
   const hash=buf=>crypto.createHash('sha256').update(buf).digest('hex')
   if(fs.existsSync(target)&&hash(fs.readFileSync(target))===digest)continue
   const response=await fetch('https://github.com/'+url,{signal:AbortSignal.timeout(180000)})
   if(!response.ok)throw Error('Download failed. Retry setup.')
   const body=Buffer.from(await response.arrayBuffer())
   if(hash(body)!==digest)throw Error('File verification failed.')
   fs.writeFileSync(target+'.tmp',body)
   fs.renameSync(target+'.tmp',target)
 }
 const binary=path.join(root,wasmtimeName),hash=buf=>crypto.createHash('sha256').update(buf).digest('hex')
 if(fs.existsSync(binary)&&hash(fs.readFileSync(binary))===pin.binary)return
 const archive=path.join(root,path.basename(new URL(pin.url).pathname))
 if(!(fs.existsSync(archive)&&hash(fs.readFileSync(archive))===pin.archive)){
   const response=await fetch(pin.url,{signal:AbortSignal.timeout(300000)})
   if(!response.ok)throw Error('Download failed. Retry setup.')
   const body=Buffer.from(await response.arrayBuffer())
   if(hash(body)!==pin.archive)throw Error('File verification failed.')
   fs.writeFileSync(archive,body)
 }
 const folder=path.join(root,'unpack')
 fs.rmSync(folder,{recursive:true,force:true})
 await unpack(archive,folder)
 const extracted=path.join(folder,pin.entry)
 if(hash(fs.readFileSync(extracted))!==pin.binary)throw Error('wasmtime failed verification.')
 fs.renameSync(extracted,binary);fs.chmodSync(binary,0o755)
 fs.rmSync(folder,{recursive:true,force:true});fs.rmSync(archive,{force:true})
}
module.exports={root,install,wasmtimeName,wasmtimePin}
if(require.main===module)install().then(()=>console.log('Verified all three downloads.')).catch(e=>{console.error(e.message);process.exitCode=1})
