// Studio updates for the packaged desktop edition. Each release publishes release.json, listing every package with its
// size and SHA-256, and release.json.sig, an Ed25519 signature of those exact bytes made with Sentinel's release key.
// Studio checks the signature against the public keys below, downloads the package for this computer, checks its
// SHA-256, and unpacks it into .update/ready in the install folder. The launcher puts it in place at the next start
// and keeps the version it replaced in .update/previous, so Help → Updates can go back to it.
// Settings: STUDIO_UPDATES=off (or "updates": "off" in studio.config.json) turns checks off, "notify" checks without
// downloading; STUDIO_UPDATE_URL points at another folder that serves release.json.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),zlib=require('node:zlib')
// Ed25519 public keys (raw 32 bytes, base64). A new key is added here one release before the old one is retired.
const releaseKeys=['7ICAozYRC+v8G0cbXNeqGtrm5hWTA7wCY3cO/HJomq0=']
const defaultSource='https://github.com/sentinel-intelligence-labs/sentinel-studio/releases/latest/download/'
const editions={'win32-x64':'Windows-x64','darwin-arm64':'macOS-arm64','darwin-x64':'macOS-x64','linux-x64':'Linux-x64','linux-arm64':'Linux-arm64'}
// Files the launcher scripts and the runtime need; they are swapped by the launcher, not copied over while running.
const launchers=['Start Sentinel Studio.cmd','Start Sentinel Studio.command','start-sentinel-studio.sh']

function compareVersions(a,b){
 const p=v=>String(v).replace(/^v/,'').split(/[.+-]/).slice(0,3).map(n=>Number(n)||0)
 const x=p(a),y=p(b)
 for(let i=0;i<3;i++)if(x[i]!==y[i])return x[i]<y[i]?-1:1
 return 0
}
// The signature must come from one of the keys; returns the manifest.
function verifyManifest(bytes,signature,keys=releaseKeys){
 const sig=Buffer.from(String(signature||'').trim(),'base64')
 const ok=sig.length===64&&keys.some(k=>{
   const key=crypto.createPublicKey({key:Buffer.concat([Buffer.from('302a300506032b6570032100','hex'),Buffer.from(k,'base64')]),format:'der',type:'spki'})
   return crypto.verify(null,bytes,key,sig)
 })
 if(!ok)throw Error('The update is not signed with Sentinel\'s release key, so it was not used.')
 const m=JSON.parse(bytes.toString('utf8'))
 if(m.product!=='sentinel-studio'||!/^\d+\.\d+\.\d+$/.test(m.version||'')||!m.files||typeof m.files!=='object')throw Error('The update description is not valid.')
 return m
}
function signManifest(bytes,privatePem){return crypto.sign(null,bytes,crypto.createPrivateKey(privatePem)).toString('base64')}

// Every file of a package archive: [{name, data, mode}], with the top folder removed and unsafe paths refused.
function archiveFiles(buf,format){
 const out=[]
 const put=(name,data,mode)=>{
   const rel=name.replace(/^[^/]+\//,'')
   if(!rel||rel.endsWith('/'))return
   if(rel.split('/').some(p=>p===''||p==='.'||p==='..')||/^[a-z]:/i.test(rel)||rel.startsWith('/'))throw Error('The package contains an unsafe path: '+name)
   out.push({name:rel,data,mode})
 }
 if(format==='zip'){
   let end=buf.length-22
   while(end>=0&&buf.readUInt32LE(end)!==0x06054b50)end--
   if(end<0)throw Error('The package is not a zip archive.')
   let at=buf.readUInt32LE(end+16)
   for(let i=0,n=buf.readUInt16LE(end+10);i<n;i++){
     if(buf.readUInt32LE(at)!==0x02014b50)throw Error('The package is damaged.')
     const method=buf.readUInt16LE(at+10),size=buf.readUInt32LE(at+20),length=buf.readUInt16LE(at+28),local=buf.readUInt32LE(at+42),attr=buf.readUInt32LE(at+38)
     const name=buf.toString('utf8',at+46,at+46+length)
     const start=local+30+buf.readUInt16LE(local+26)+buf.readUInt16LE(local+28),raw=buf.subarray(start,start+size)
     if(!name.endsWith('/'))put(name,method===8?zlib.inflateRawSync(raw):method===0?Buffer.from(raw):(()=>{throw Error('Unsupported compression in the package.')})(),(attr>>>16)&0o777||0o644)
     at+=46+length+buf.readUInt16LE(at+30)+buf.readUInt16LE(at+32)
   }
   return out
 }
 const tar=zlib.gunzipSync(buf)
 for(let at=0;at+512<=tar.length;){
   const field=(a,b)=>tar.toString('utf8',a,b).replace(/\0.*$/s,'')
   const name=field(at,at+100),prefix=field(at+345,at+500)
   if(!name)break
   const size=parseInt(field(at+124,at+136).trim()||'0',8),type=field(at+156,at+157),mode=parseInt(field(at+100,at+108).trim()||'644',8)
   if(type==='0'||type==='')put((prefix?prefix+'/':'')+name,Buffer.from(tar.subarray(at+512,at+512+size)),mode)
   at+=512+Math.ceil(size/512)*512
 }
 return out
}

// Puts a staged update in place. Called by the launcher before Studio starts; returns what it did.
// The app files it replaces are copied to .update/previous first. A new Node.js runtime is left as runtime/node.new
// for the launcher script, which swaps it before the next start.
function applyStaged(root,{log=()=>{}}={}){
 const dir=path.join(root,'.update'),ready=path.join(dir,'ready'),info=path.join(ready,'.release.json')
 if(!fs.existsSync(info))return null
 const release=JSON.parse(fs.readFileSync(info,'utf8'))
 const files=[]
 const list=(base,rel='')=>{for(const d of fs.readdirSync(path.join(base,rel),{withFileTypes:true})){const r=rel?rel+'/'+d.name:d.name;if(d.isDirectory())list(base,r);else if(r!=='.release.json')files.push(r)}}
 list(ready)
 const previous=path.join(dir,'previous'),back=path.join(dir,'previous-new')
 fs.rmSync(back,{recursive:true,force:true})
 // The version being replaced, so it can come back.
 for(const r of files){
   if(r.startsWith('runtime/'))continue
   const from=path.join(root,r)
   if(fs.existsSync(from)){fs.mkdirSync(path.dirname(path.join(back,r)),{recursive:true});fs.copyFileSync(from,path.join(back,r))}
 }
 fs.writeFileSync(path.join(back,'.release.json'),JSON.stringify({version:currentVersion(root),date:new Date().toISOString(),rollback:true}))
 // If copying stops halfway, the files already replaced are put back.
 const done=[]
 try{
   for(const r of files){
     if(r.startsWith('runtime/')||launchers.includes(r))continue
     fs.mkdirSync(path.dirname(path.join(root,r)),{recursive:true})
     fs.copyFileSync(path.join(ready,r),path.join(root,r))
     done.push(r)
   }
 }catch(e){
   for(const r of done){try{if(fs.existsSync(path.join(back,r)))fs.copyFileSync(path.join(back,r),path.join(root,r))}catch{}}
   throw e
 }
 fs.rmSync(previous,{recursive:true,force:true})
 fs.renameSync(back,previous)
 fs.rmSync(ready,{recursive:true,force:true})
 fs.writeFileSync(path.join(dir,'applied.json'),JSON.stringify({version:release.version,from:JSON.parse(fs.readFileSync(path.join(previous,'.release.json'),'utf8')).version,date:new Date().toISOString(),rollback:!!release.rollback}))
 log((release.rollback?'Went back to Sentinel Studio ':'Updated Sentinel Studio to ')+release.version+'.')
 return release
}
function currentVersion(root){try{return JSON.parse(fs.readFileSync(path.join(root,'package.json'),'utf8')).version||'0.0.0'}catch{return '0.0.0'}}

// The updater for one install folder. mode: 'auto' (download in the background), 'notify' or 'off'.
function updater({root=path.join(__dirname,'..'),mode='auto',source=defaultSource,fetch=globalThis.fetch,keys=releaseKeys,platform=process.platform+'-'+process.arch,packaged}={}){
 const dir=path.join(root,'.update')
 const edition=editions[platform]
 // A copy run from source (a git checkout) is updated with git, not by replacing files.
 const isPackage=packaged??(fs.existsSync(path.join(root,'runtime'))&&!fs.existsSync(path.join(root,'.git')))
 const state={current:currentVersion(root),mode,status:'idle',checked:null,latest:null,notes:'',error:''}
 try{const a=JSON.parse(fs.readFileSync(path.join(dir,'applied.json'),'utf8'));if(a.version===state.current)state.applied=a}catch{}
 const readyRelease=()=>{try{return JSON.parse(fs.readFileSync(path.join(dir,'ready','.release.json'),'utf8'))}catch{return null}}
 const previousRelease=()=>{try{return JSON.parse(fs.readFileSync(path.join(dir,'previous','.release.json'),'utf8'))}catch{return null}}
 let job=null
 async function get(name,most){
   const r=await fetch(new URL(name,source),{signal:AbortSignal.timeout(name.endsWith('.json')||name.endsWith('.sig')?20000:600000)})
   if(!r.ok)throw Error('The update server answered HTTP '+r.status+' for '+name+'.')
   const data=Buffer.from(await r.arrayBuffer())
   if(data.length>most)throw Error(name+' is larger than expected.')
   return data
 }
 async function check(){
   if(!isPackage)throw Error('This copy runs from source. Update it with git pull.')
   if(!edition)throw Error('Updates are not published for this system.')
   state.status='checking';state.error=''
   try{
     const bytes=await get('release.json',1e6),manifest=verifyManifest(bytes,(await get('release.json.sig',1e4)).toString(),keys)
     state.checked=new Date().toISOString()
     const file=manifest.files[edition]
     const newer=compareVersions(manifest.version,state.current)>0&&file
     state.latest=newer?manifest.version:null;state.notes=newer?String(manifest.notes||'').slice(0,2000):''
     state.status='idle'
     return newer?{manifest,file}:null
   }catch(e){state.status='error';state.error=e.message;throw e}
 }
 async function download(){
   const found=await check()
   if(!found)return status()
   const {manifest,file}=found
   if(readyRelease()?.version===manifest.version)return status()
   state.status='downloading'
   try{
     if(!/^Sentinel-Studio-[\w-]+\.(zip|tar\.gz)$/.test(file.name||'')||!/^[0-9a-f]{64}$/.test(file.sha256||'')||!(file.size>0&&file.size<400e6))throw Error('The update description is not valid.')
     const data=await get(file.name,file.size)
     if(data.length!==file.size||crypto.createHash('sha256').update(data).digest('hex')!==file.sha256)throw Error('The downloaded package does not match the signed checksum, so it was not used.')
     const files=archiveFiles(data,file.name.endsWith('.zip')?'zip':'tar')
     if(!files.some(f=>f.name==='server.js')||!files.some(f=>f.name==='backend/launcher.cjs'))throw Error('The package is incomplete.')
     const tmp=path.join(dir,'ready-tmp')
     fs.rmSync(tmp,{recursive:true,force:true})
     for(const f of files){fs.mkdirSync(path.dirname(path.join(tmp,f.name)),{recursive:true});fs.writeFileSync(path.join(tmp,f.name),f.data,{mode:f.mode})}
     fs.writeFileSync(path.join(tmp,'.release.json'),JSON.stringify({version:manifest.version,date:manifest.date,notes:manifest.notes||''}))
     // A new Node.js runtime waits beside the running one; the launcher script swaps it at the next start.
     const bin=files.find(f=>/^runtime\/node(\.exe)?$/.test(f.name))
     if(bin){
       const now=path.join(root,bin.name)
       const same=fs.existsSync(now)&&crypto.createHash('sha256').update(fs.readFileSync(now)).digest('hex')===crypto.createHash('sha256').update(bin.data).digest('hex')
       if(!same)fs.writeFileSync(path.join(root,bin.name.replace(/(\.exe)?$/,'.new$1')),bin.data,{mode:0o755})
     }
     fs.rmSync(path.join(dir,'ready'),{recursive:true,force:true})
     fs.renameSync(tmp,path.join(dir,'ready'))
     state.status='idle'
   }catch(e){state.status='error';state.error=e.message;throw e}
   return status()
 }
 // Going back stages the saved previous version the same way.
 function rollback(){
   const prev=previousRelease()
   if(!prev)throw Error('There is no earlier version to go back to.')
   fs.rmSync(path.join(dir,'ready'),{recursive:true,force:true})
   fs.cpSync(path.join(dir,'previous'),path.join(dir,'ready'),{recursive:true})
   return status()
 }
 function status(){
   const ready=readyRelease(),prev=previousRelease()
   return {current:state.current,packaged:isPackage,mode:state.mode,status:job?'working':state.status,checked:state.checked,latest:state.latest,notes:state.notes,error:state.error,
     ...(ready?{ready:{version:ready.version,rollback:!!ready.rollback}}:{}),...(prev&&!ready?{previous:prev.version}:{}),...(state.applied?{applied:state.applied}:{})}
 }
 const once=work=>job??=work().finally(()=>{job=null})
 // Checks at start and once a day; automatic mode also downloads.
 function start(){
   if(mode==='off'||!isPackage||!edition)return ()=>{}
   const run=()=>once(mode==='auto'?download:check).catch(()=>{})
   const first=setTimeout(run,15000),daily=setInterval(run,86400000)
   first.unref?.();daily.unref?.()
   return ()=>{clearTimeout(first);clearInterval(daily)}
 }
 return {status,check:()=>once(check).then(status),download:()=>once(download),rollback,start}
}
module.exports={releaseKeys,compareVersions,verifyManifest,signManifest,archiveFiles,applyStaged,updater,currentVersion,editions}
