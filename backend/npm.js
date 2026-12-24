// npm for MCP servers started with npx or npm. The Node that ships with Studio has no npm, so the first such server
// downloads the npm package from the npm registry once, checks it against the registry's SHA-512 integrity, and
// unpacks it in the local folder. A Node installed with npm, or one in a container image, is used as it is.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto')
const {execFile}=require('node:child_process')
const {promisify}=require('node:util')
const exec=promisify(execFile)
const {config}=require('./config')
const folder=()=>path.join(config.localFolder,'npm')
const own=()=>path.join(folder(),'package','bin')
// npm next to the Node that runs Studio (an installed Node) or the copy Studio downloaded.
function npmDir(){
 const dir=path.dirname(process.execPath)
 return [path.join(dir,'node_modules','npm','bin'),path.join(dir,'..','lib','node_modules','npm','bin'),own()].find(d=>fs.existsSync(path.join(d,'npx-cli.js')))
}
const npmFound=()=>!!npmDir()
let pending=null
// npm's command-line script, downloaded first if this Node has none.
async function npmCli(){
 if(!npmFound()){pending??=install().finally(()=>{pending=null});await pending}
 return path.join(npmDir(),'npm-cli.js')
}
// Called before an MCP program starts: only npx and npm need this, and only once.
async function prepareMcpProgram(args){
 if(!/^(npx|npm)(\.cmd)?$/i.test(args[0]||''))return
 if(fs.existsSync(path.join(own(),'npx-cli.js')))process.env.STUDIO_NPM_DIR=own()
 if(npmFound())return
 pending??=install().finally(()=>{pending=null})
 await pending
}
async function install(){
 const meta=await (await fetch('https://registry.npmjs.org/npm/latest',{signal:AbortSignal.timeout(30000)})).json()
 const [kind,expected]=String(meta?.dist?.integrity||'').split('-')
 if(kind!=='sha512'||!expected||!/^https:\/\/registry\.npmjs\.org\//.test(meta.dist.tarball||''))throw Error('Could not read the npm release from the npm registry.')
 const response=await fetch(meta.dist.tarball,{signal:AbortSignal.timeout(120000)})
 if(!response.ok)throw Error('Could not download npm ('+response.status+').')
 const bytes=Buffer.from(await response.arrayBuffer())
 if(bytes.length>50e6||crypto.createHash('sha512').update(bytes).digest('base64')!==expected)throw Error('The npm download did not match its checksum. Try again.')
 const target=folder(),temp=target+'.tmp',archive=path.join(config.localFolder,'npm.tgz')
 fs.mkdirSync(config.localFolder,{recursive:true})
 fs.rmSync(temp,{recursive:true,force:true});fs.mkdirSync(temp,{recursive:true})
 fs.writeFileSync(archive,bytes)
 try{
   // Windows 10 and later ship bsdtar, which reads .tgz; a GNU tar earlier on the PATH may not handle C:\ paths.
   const tar=process.platform==='win32'&&fs.existsSync(path.join(process.env.SystemRoot||'C:\\Windows','System32','tar.exe'))?path.join(process.env.SystemRoot||'C:\\Windows','System32','tar.exe'):'tar'
   await exec(tar,['-xzf',archive,'-C',temp],{windowsHide:true,timeout:120000})
   if(!fs.existsSync(path.join(temp,'package','bin','npx-cli.js')))throw Error('npm was not found after unpacking. Try again.')
   fs.rmSync(target,{recursive:true,force:true})
   fs.renameSync(temp,target)
 }finally{fs.rmSync(archive,{force:true});fs.rmSync(temp,{recursive:true,force:true})}
 process.env.STUDIO_NPM_DIR=own()
}
module.exports={prepareMcpProgram,npmFound,npmCli}
