// What differs between Windows, macOS and Linux for the programs Studio downloads: which pinned build fits this
// computer, how to unpack it, and where to find a program the person installed themselves.
const fs=require('node:fs'),path=require('node:path'),zlib=require('node:zlib')
const {execFile}=require('node:child_process')
const {promisify}=require('node:util')
const exec=promisify(execFile)
const platformKey=process.platform+'-'+process.arch
// local-models.json keeps one entry per platform, such as "win32-x64", "darwin-arm64" or "linux-x64".
function pinFor(pins){return pins&&typeof pins==='object'?pins[platformKey]||null:null}
const platformName=()=>({win32:'Windows',darwin:'macOS',linux:'Linux'})[process.platform]||process.platform
// The system tar: on Windows the bsdtar in System32 (it reads zip files; Git's GNU tar earlier on PATH does not).
function tarProgram(){
 if(process.platform!=='win32')return 'tar'
 const own=path.join(process.env.SystemRoot||'C:\\Windows','System32','tar.exe')
 return fs.existsSync(own)?own:'tar.exe'
}
// Unpacks a .zip or .tar.gz/.tar.xz archive into folder, dropping the first strip folder levels. GNU tar on Linux
// cannot read zip files, so zip archives there are unpacked here, keeping file modes and links.
async function unpack(archive,folder,{strip=0}={}){
 fs.mkdirSync(folder,{recursive:true})
 if(/\.zip$/i.test(archive)&&process.platform==='linux')return unzipAll(fs.readFileSync(archive),folder,strip)
 const args=[/\.zip$/i.test(archive)?'-xf':/\.xz$/i.test(archive)?'-xJf':'-xzf',archive,'-C',folder]
 if(strip)args.push('--strip-components',String(strip))
 await exec(tarProgram(),args,{windowsHide:true,timeout:300000,maxBuffer:16e6})
}
function unzipAll(zip,folder,strip){
 let end=zip.length-22
 while(end>=0&&zip.readUInt32LE(end)!==0x06054b50)end--
 if(end<0)throw Error('Not a zip archive.')
 const root=path.resolve(folder)
 let at=zip.readUInt32LE(end+16)
 for(let i=0,n=zip.readUInt16LE(end+10);i<n;i++){
   if(zip.readUInt32LE(at)!==0x02014b50)throw Error('Damaged zip archive.')
   const method=zip.readUInt16LE(at+10),size=zip.readUInt32LE(at+20),nameLength=zip.readUInt16LE(at+28),local=zip.readUInt32LE(at+42)
   const mode=zip.readUInt32LE(at+38)>>>16,name=zip.toString('utf8',at+46,at+46+nameLength)
   at+=46+nameLength+zip.readUInt16LE(at+30)+zip.readUInt16LE(at+32)
   const parts=name.split('/').filter(Boolean).slice(strip)
   if(!parts.length)continue
   const target=path.resolve(root,...parts)
   if(!target.startsWith(root+path.sep))throw Error('The archive has a file outside its folder.')
   if(name.endsWith('/')){fs.mkdirSync(target,{recursive:true});continue}
   if(zip.readUInt32LE(local)!==0x04034b50)throw Error('Damaged zip archive.')
   const start=local+30+zip.readUInt16LE(local+26)+zip.readUInt16LE(local+28),raw=zip.subarray(start,start+size)
   const data=method===0?Buffer.from(raw):method===8?zlib.inflateRawSync(raw):null
   if(!data)throw Error('Unsupported zip compression.')
   fs.mkdirSync(path.dirname(target),{recursive:true})
   fs.rmSync(target,{force:true})
   if((mode&0o170000)===0o120000){
     const link=data.toString('utf8')
     if(path.isAbsolute(link)||!path.resolve(path.dirname(target),link).startsWith(root+path.sep))throw Error('The archive has a link outside its folder.')
     fs.symlinkSync(link,target)
   }else{
     fs.writeFileSync(target,data)
     if(mode&0o111)fs.chmodSync(target,mode&0o777)
   }
 }
}
// A program the person installed, such as whisper-server from Homebrew: the PATH first, then the usual folders.
function systemProgram(name){
 const exts=process.platform==='win32'?['.exe','.cmd']:['']
 const folders=[...(process.env.PATH||'').split(path.delimiter),...(process.platform==='win32'?[]:['/opt/homebrew/bin','/usr/local/bin','/usr/bin'])].filter(Boolean)
 for(const folder of folders)for(const ext of exts){
   const file=path.join(folder,name+ext)
   try{if(fs.statSync(file).isFile())return file}catch{}
 }
 return null
}
// Makes the unpacked programs runnable: archives made on another system may lose the executable bit.
function makeRunnable(...files){if(process.platform!=='win32')for(const f of files)try{fs.chmodSync(f,0o755)}catch{}}
module.exports={platformKey,pinFor,platformName,tarProgram,unpack,unzipAll,systemProgram,makeRunnable}
