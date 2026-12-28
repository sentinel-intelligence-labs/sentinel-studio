// Builds the Studio packages in dist/: Windows x64 (zip), macOS (Apple silicon and Intel) and Linux (x64 and arm64)
// as .tar.gz, each with the Node.js runtime it needs, and the Team edition when Sentinel Studio Pro is in pro/.
// Runs on any system with Node 24: the archives are written here, so file modes are right wherever it runs.
//   node scripts/package.cjs                 every package
//   node scripts/package.cjs linux-x64 Team  only those
//   node scripts/package.cjs --sign key.pem --notes "What changed"   also writes dist/release.json and its signature
//   node scripts/package.cjs --sign key.ppk --no-build   signs the packages already in dist
//   node scripts/package.cjs --verify        checks dist/release.json, its signature and every package
// The signing key is Ed25519, kept outside the repository: a PuTTY .ppk file, an OpenSSH private key or PEM. A key
// with a passphrase asks for it, or reads SIGNING_PASSPHRASE. backend/updates.js lists the public keys it may be.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),zlib=require('node:zlib')
const root=path.join(__dirname,'..'),cache=path.join(root,'.pilot-build'),dist=path.join(root,'dist')
const {unzipEntry}=require('../web/runtime/workspace')
const NODE='24.24.0'
// Node.js builds from nodejs.org, pinned to SHASUMS256.txt for that release.
const targets={
 'Windows-x64':{node:'win-x64.zip',sha:'97cde0e6f2bfc44422cdb37ea507ca06f257b8bd70852ee532d44684e46561fc',bin:'node.exe',launcher:'Start Sentinel Studio.cmd',format:'zip'},
 'macOS-arm64':{node:'darwin-arm64.tar.gz',sha:'a729e07b7a04780eaf657544ab0a6d6c25a64a06f835cbc4caf50d9fe4126e14',bin:'bin/node',launcher:'Start Sentinel Studio.command',format:'tar'},
 'macOS-x64':{node:'darwin-x64.tar.gz',sha:'584e8ea7a28ae61bd74d550c23883026b6febf7c0def35588a0ff62128875272',bin:'bin/node',launcher:'Start Sentinel Studio.command',format:'tar'},
 'Linux-x64':{node:'linux-x64.tar.gz',sha:'dde10a3a9dc4b3a942ecd0aef322dd9ed3ad869eebe7988cfba8101efd6ea937',bin:'bin/node',launcher:'start-sentinel-studio.sh',format:'tar'},
 'Linux-arm64':{node:'linux-arm64.tar.gz',sha:'b6f6681e3560e4d61ffbcd6686e25640624276f4b6b28015647bbeee0fb9a5a8',bin:'bin/node',launcher:'start-sentinel-studio.sh',format:'tar'}
}
const common=['package.json','server.js','scripts/studio-cli.cjs',...fs.readdirSync(root).filter(f=>/^README(\.[\w-]+)?\.md$/.test(f)),...fs.readdirSync(path.join(root,'docs')).filter(f=>/^Studio-guide(\.[\w-]+)?\.md$/.test(f)).map(f=>'docs/'+f),'examples/Studio-Guide.json','studio.config.example.json','LICENSE','NOTICE']
const sha256=buf=>crypto.createHash('sha256').update(buf).digest('hex')

// ---- archives ----
// A file in a tar archive: ustar headers, with the long-name prefix field for deep paths.
function tarEntry(name,data,mode){
 const header=Buffer.alloc(512)
 let prefix=''
 if(Buffer.byteLength(name)>100){const cut=name.lastIndexOf('/',155);prefix=name.slice(0,cut);name=name.slice(cut+1)}
 if(Buffer.byteLength(name)>100||Buffer.byteLength(prefix)>155)throw Error('Path too long for tar: '+prefix+'/'+name)
 const put=(text,at,len)=>header.write(text,at,len,'utf8')
 const octal=(n,len)=>n.toString(8).padStart(len-1,'0')+'\0'
 put(name,0,100);put(octal(mode,8),100,8);put(octal(0,8),108,8);put(octal(0,8),116,8)
 put(octal(data?data.length:0,12),124,12);put(octal(Math.floor(Date.now()/1000),12),136,12)
 put('        ',148,8);put(data?'0':'5',156,1);put('ustar\0',257,6);put('00',263,2);put(prefix,345,155)
 let sum=0;for(const b of header)sum+=b
 put(sum.toString(8).padStart(6,'0')+'\0 ',148,8)
 return data?[header,data,Buffer.alloc((512-data.length%512)%512)]:[header]
}
function writeTarGz(file,entries){
 const parts=[]
 for(const e of entries)parts.push(...tarEntry(e.name,e.data,e.mode))
 parts.push(Buffer.alloc(1024))
 fs.writeFileSync(file,zlib.gzipSync(Buffer.concat(parts),{level:9}))
}
// A zip archive with deflated files, for Windows, which opens zip files without extra software.
function writeZip(file,entries){
 const local=[],central=[]
 let offset=0
 const time=new Date(),dosTime=(time.getHours()<<11)|(time.getMinutes()<<5)|(time.getSeconds()>>1),dosDate=((time.getFullYear()-1980)<<9)|((time.getMonth()+1)<<5)|time.getDate()
 for(const e of entries.filter(e=>e.data)){
   const name=Buffer.from(e.name),data=zlib.deflateRawSync(e.data,{level:9}),crc=zlib.crc32(e.data)
   const head=Buffer.alloc(30);head.writeUInt32LE(0x04034b50,0);head.writeUInt16LE(20,4);head.writeUInt16LE(0x0800,6);head.writeUInt16LE(8,8)
   head.writeUInt16LE(dosTime,10);head.writeUInt16LE(dosDate,12);head.writeUInt32LE(crc,14);head.writeUInt32LE(data.length,18);head.writeUInt32LE(e.data.length,22);head.writeUInt16LE(name.length,26)
   const dir=Buffer.alloc(46);dir.writeUInt32LE(0x02014b50,0);dir.writeUInt16LE(0x0314,4);dir.writeUInt16LE(20,6);dir.writeUInt16LE(0x0800,8);dir.writeUInt16LE(8,10)
   dir.writeUInt16LE(dosTime,12);dir.writeUInt16LE(dosDate,14);dir.writeUInt32LE(crc,16);dir.writeUInt32LE(data.length,20);dir.writeUInt32LE(e.data.length,24);dir.writeUInt16LE(name.length,28)
   dir.writeUInt32LE(((0o100000|e.mode)<<16)>>>0,38);dir.writeUInt32LE(offset,42)
   local.push(head,name,data);central.push(dir,name)
   offset+=30+name.length+data.length
 }
 const size=central.reduce((n,b)=>n+b.length,0),count=entries.filter(e=>e.data).length
 const end=Buffer.alloc(22);end.writeUInt32LE(0x06054b50,0);end.writeUInt16LE(count,8);end.writeUInt16LE(count,10);end.writeUInt32LE(size,12);end.writeUInt32LE(offset,16)
 fs.writeFileSync(file,Buffer.concat([...local,...central,end]))
}
// One file out of a .tar.gz, such as bin/node from a Node.js release.
function untarEntry(gz,wanted){
 const tar=zlib.gunzipSync(gz)
 for(let at=0;at+512<=tar.length;){
   const name=tar.toString('utf8',at,at+100).replace(/\0.*$/s,''),prefix=tar.toString('utf8',at+345,at+500).replace(/\0.*$/s,'')
   if(!name)break
   const size=parseInt(tar.toString('utf8',at+124,at+136).replace(/\0.*$/s,'').trim()||'0',8)
   if((prefix?prefix+'/':'')+name===wanted)return tar.subarray(at+512,at+512+size)
   at+=512+Math.ceil(size/512)*512
 }
 throw Error(wanted+' is not in the archive.')
}

// ---- contents ----
async function nodeRuntime(target){
 const t=targets[target],archive=path.join(cache,'node-v'+NODE+'-'+t.node)
 fs.mkdirSync(cache,{recursive:true})
 if(!fs.existsSync(archive)||sha256(fs.readFileSync(archive))!==t.sha){
   console.log('Downloading Node.js '+NODE+' for '+target)
   const response=await fetch('https://nodejs.org/dist/v'+NODE+'/node-v'+NODE+'-'+t.node)
   if(!response.ok)throw Error('Could not download Node.js for '+target)
   fs.writeFileSync(archive,Buffer.from(await response.arrayBuffer()))
 }
 const bytes=fs.readFileSync(archive)
 if(sha256(bytes)!==t.sha)throw Error('Node.js archive checksum mismatch for '+target)
 const folder='node-v'+NODE+'-'+t.node.replace(/\.(zip|tar\.gz)$/,'')
 const read=name=>t.format==='zip'?unzipEntry(bytes,folder+'/'+name):untarEntry(bytes,folder+'/'+name)
 return {node:read(t.bin),license:read('LICENSE'),bin:path.basename(t.bin)}
}
function walk(dir){return fs.readdirSync(path.join(root,dir),{withFileTypes:true}).flatMap(d=>d.isDirectory()?walk(dir+'/'+d.name):[dir+'/'+d.name])}
function appFiles(team){
 const files=[...common,...fs.readdirSync(path.join(root,'backend')).filter(f=>fs.statSync(path.join(root,'backend',f)).isFile()).map(f=>'backend/'+f),...walk('web'),...walk('catalog')]
 if(team)files.push(...fs.readdirSync(path.join(root,'pro')).filter(f=>/\.(js|cjs|md)$/.test(f)).map(f=>'pro/'+f))
 return files
}
// Where each file goes in the package: guides beside the README, the launcher and START HERE at the top.
function placed(file){
 if(/^docs\/Studio-guide(\.[\w-]+)?\.md$/.test(file)||file==='examples/Studio-Guide.json')return path.basename(file)
 return file
}
async function build(edition,preview){
 const team=edition==='Team'
 const t=targets[edition],top='Sentinel-Studio-'+edition
 const entries=[]
 const add=(name,data,mode=0o644)=>entries.push({name:top+'/'+name,data,mode})
 for(const file of appFiles(team)){
   let data=fs.readFileSync(path.join(root,file))
   if(/^README(\.[\w-]+)?\.md$/.test(file))data=Buffer.from(data.toString('utf8').replaceAll('(docs/Studio-guide.','(Studio-guide.').replaceAll('(docs/Developer-guide.md','(https://github.com/sentinel-intelligence-labs/sentinel-studio/blob/main/docs/Developer-guide.md'))
   add(placed(file),data)
 }
 if(t){
   const {node,license,bin}=await nodeRuntime(edition)
   add('runtime/'+bin,node,0o755);add('runtime/LICENSE',license)
   // Launchers for macOS and Linux need Unix line endings, whatever the checkout used.
   const launcher=fs.readFileSync(path.join(root,'scripts',t.launcher))
   add(t.launcher,t.format==='zip'?launcher:Buffer.from(launcher.toString('utf8').replace(/\r\n/g,'\n')),0o755)
   add('START HERE.txt',Buffer.from(startHere(edition)))
 }
 fs.mkdirSync(dist,{recursive:true})
 const file=path.join(dist,top+(preview?'-'+preview:'')+(t?.format==='zip'||team?'.zip':'.tar.gz'))
 if(t?.format==='zip'||team)writeZip(file,entries);else writeTarGz(file,entries)
 console.log(path.relative(root,file)+'  '+sha256(fs.readFileSync(file)))
}
function startHere(edition){
 const mac=edition.startsWith('macOS'),win=edition.startsWith('Windows')
 const where=win?'%LOCALAPPDATA%\\Sentinel Studio':mac?'~/Library/Application Support/Sentinel Studio':'~/.local/share/sentinel-studio'
 return `Sentinel Studio  |  ${edition.replace('-',' ')}
${'='.repeat(20+edition.length)}

1. ${win?'Choose Extract All and open the extracted folder. Use a writable location.':mac?'Double-click the .tar.gz file in Finder to unpack it, and move the folder where you keep apps.':'Unpack it: tar -xzf '+'Sentinel-Studio-'+edition+'.tar.gz'}
2. ${win?'Double-click Start Sentinel Studio.cmd. Leave the console open while working.':mac?'Double-click Start Sentinel Studio.command. The package is not signed by Apple, so macOS blocks it the first\n   time: open System Settings > Privacy & Security, scroll down and choose Open Anyway (the button is there for\n   about an hour). Leave the Terminal window open while working.':'Run ./start-sentinel-studio.sh in the folder. Leave it running while working.'}
3. Studio opens in a window of its own (with Chrome, Edge, Brave or Chromium), or else in your browser.
   If needed, visit http://127.0.0.1:4180. Settings > Add to ${win?'Start menu':mac?'Applications':'applications menu'} lets you start it\n   from there next time. Keep this folder where it is.
4. Choose Templates > Data analyst and press Send. Studio offers to set up a local model, or to add a key
   for Claude, Gemini, OpenAI, DeepSeek or OpenRouter. Local models run on ${mac?'Apple silicon with Metal':'the graphics card with Vulkan, or on the processor'}.

Projects and remembered keys are saved in ${where} and stay there when you install a new version. Back up that
folder to keep a copy. Keys are encrypted ${win?'for your Windows account':mac?'with a key kept in your Keychain':'with a key kept in your keyring, or in a file only your account can read'}.

Studio runs in the launcher window: closing that window stops it. To close the window and keep Studio running,
or to start it when you sign in, choose Settings > Keep Studio running. Stop Studio there stops it completely.
See Studio-guide.md for details. This package bundles Node.js ${NODE}; see runtime/LICENSE and web/vendor/ for the
Lucide and PDF.js licenses.
`
}
// release.json lists each desktop package with its size and SHA-256; release.json.sig signs those exact bytes.
function signRelease(keyFile,notes,passphrase){
 const {signManifest,verifyManifest,releasePrivateKey,releasePublicKey,releaseKeys}=require('../backend/updates')
 const text=fs.readFileSync(keyFile,'utf8'),pub=releasePublicKey(releasePrivateKey(text,passphrase))
 if(!releaseKeys.includes(pub))throw Error('This key ('+pub+') is not one Studio trusts. Add its public key to releaseKeys in backend/updates.js first.')
 const version=JSON.parse(fs.readFileSync(path.join(root,'package.json'),'utf8')).version
 const files={}
 for(const edition of Object.keys(targets)){
   const name='Sentinel-Studio-'+edition+(targets[edition].format==='zip'?'.zip':'.tar.gz'),file=path.join(dist,name)
   if(!fs.existsSync(file))continue
   const data=fs.readFileSync(file)
   files[edition]={name,size:data.length,sha256:sha256(data)}
 }
 if(!Object.keys(files).length)throw Error('Build the packages first.')
 const bytes=Buffer.from(JSON.stringify({product:'sentinel-studio',version,date:new Date().toISOString(),notes:String(notes||'').slice(0,2000),files},null,1))
 const signature=signManifest(bytes,text,passphrase)
 verifyManifest(bytes,signature)
 fs.writeFileSync(path.join(dist,'release.json'),bytes)
 fs.writeFileSync(path.join(dist,'release.json.sig'),signature+'\n')
 console.log('dist/release.json signed for '+version+': '+Object.keys(files).join(', '))
}
function verifyRelease(){
 const {verifyManifest}=require('../backend/updates')
 const m=verifyManifest(fs.readFileSync(path.join(dist,'release.json')),fs.readFileSync(path.join(dist,'release.json.sig'),'utf8'))
 for(const [edition,f] of Object.entries(m.files)){
   const data=fs.readFileSync(path.join(dist,f.name))
   if(data.length!==f.size||sha256(data)!==f.sha256)throw Error(f.name+' does not match release.json.')
   console.log(edition+'  '+f.name+'  ok')
 }
 console.log('Release '+m.version+' is signed and every package matches.')
}
async function main(){
 const args=process.argv.slice(2)
 if(args.includes('--verify'))return verifyRelease()
 const option=name=>{const i=args.indexOf(name);if(i<0)return undefined;const v=args[i+1];args.splice(i,2);if(!v)throw Error(name+' needs a value.');return v}
 const preview=option('--preview')
 if(preview&&(!/^[a-z0-9][a-z0-9.-]{0,48}$/i.test(preview)||args.includes('--sign')))throw Error('Use a short preview name without signing.')
 const key=option('--sign'),notes=option('--notes'),skip=args.includes('--no-build')
 if(skip)args.splice(args.indexOf('--no-build'),1)
 // A key with a passphrase: SIGNING_PASSPHRASE, else asked here without showing it, before the long build.
 let passphrase=process.env.SIGNING_PASSPHRASE
 if(key&&!passphrase)try{require('../backend/updates').releasePrivateKey(fs.readFileSync(key,'utf8'))}catch(e){
   if(!/passphrase/i.test(e.message)||!process.stdin.isTTY)throw e
   passphrase=await new Promise(resolve=>{
     process.stdout.write('Passphrase for '+path.basename(key)+': ')
     let typed='';process.stdin.setRawMode(true);process.stdin.resume();process.stdin.setEncoding('utf8')
     const on=c=>{for(const ch of c){
       if(ch==='\r'||ch==='\n'){process.stdin.setRawMode(false);process.stdin.pause();process.stdin.off('data',on);process.stdout.write('\n');return resolve(typed)}
       if(ch==='\u0003'){process.stdout.write('\n');process.exit(130)}
       typed=ch==='\u007f'||ch==='\b'?typed.slice(0,-1):typed+ch}}
     process.stdin.on('data',on)
   })
 }
 if(key&&skip)return signRelease(key,notes,passphrase)
 const asked=args
 const editions=[...Object.keys(targets),'Team'].filter(e=>!asked.length||asked.some(a=>e.toLowerCase()===a.toLowerCase()))
 if(!editions.length)throw Error('Choose from: '+[...Object.keys(targets),'Team'].join(', '))
 for(const edition of editions){
   // The team edition is Sentinel Studio Pro, a separate private repository checked out in the pro folder.
   if(edition==='Team'&&!fs.existsSync(path.join(root,'pro','team.js'))){console.log('Skipping the team edition: Sentinel Studio Pro is not in the pro folder.');continue}
   await build(edition,preview)
 }
 if(key)signRelease(key,notes,passphrase)
}
module.exports={writeTarGz,writeZip,untarEntry,targets,signRelease}
if(require.main===module)main().catch(e=>{console.error(e.message);process.exitCode=1})
