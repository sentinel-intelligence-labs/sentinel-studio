const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto')
const root=path.join(__dirname,'..','.studio-local','functions')
const assets=[
 ['wasmtime.zip','bytecodealliance/wasmtime/releases/download/v51.0.2/wasmtime-v51.0.2-x86_64-windows.zip','a6f7ecb37e22c52475e2a42577cb3b6ddc6ed5e87647db59a871f18ecb5675bf'],
 ['python.wasm','vmware-archive/webassembly-language-runtimes/releases/download/python/3.12.0%2B20231211-040d5a6/python-3.12.0.wasm','e5dc5a398b07b54ea8fdb503bf68fb583d533f10ec3f930963e02b9505f7a763'],
 ['qjs.wasm','quickjs-ng/quickjs/releases/download/v0.18.0/qjs-wasi.wasm','2c218412cb8b17e46ee91bea7556ec38f5b9b6bd6312fddd3ceeed14aa71eaaa']
]
async function install(){
 if(process.platform!=='win32'||process.arch!=='x64')throw Error('Windows x64 required.')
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
 require('node:child_process').execFileSync('tar.exe',['-xf','wasmtime.zip','--strip-components','1','wasmtime-v51.0.2-x86_64-windows/wasmtime.exe'],{cwd:root,windowsHide:true})
}
module.exports={root,install}
if(require.main===module)install().then(()=>console.log('Verified all three downloads.')).catch(e=>{console.error(e.message);process.exitCode=1})
