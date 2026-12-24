// Signed updates of the packaged desktop edition: check, download, put in place at the next start, and go back.
const test=require('node:test'),assert=require('node:assert/strict')
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto')
const {compareVersions,verifyManifest,signManifest,archiveFiles,applyStaged,updater}=require('../backend/updates')
const {writeZip,writeTarGz}=require('../scripts/package.cjs')

const temp=t=>{const dir=fs.mkdtempSync(path.join(os.tmpdir(),'updates-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:5}));return dir}
const {publicKey,privateKey}=crypto.generateKeyPairSync('ed25519')
const pub=publicKey.export({type:'spki',format:'der'}).subarray(12).toString('base64'),pem=privateKey.export({type:'pkcs8',format:'pem'})
const sha=b=>crypto.createHash('sha256').update(b).digest('hex')

// An install folder with version 1.0.0, and a 1.1.0 package served by a pretend update server.
function release(t,{format='zip',edition='Windows-x64',tamper=false,key=pem}={}){
  const root=temp(t),dist=temp(t)
  const put=(name,text)=>{fs.mkdirSync(path.dirname(path.join(root,name)),{recursive:true});fs.writeFileSync(path.join(root,name),text)}
  put('package.json',JSON.stringify({version:'1.0.0'}));put('server.js','old server');put('backend/launcher.cjs','old launcher');put('runtime/node.exe','NODE1');put('Start Sentinel Studio.cmd','old cmd')
  const top='Sentinel-Studio-'+edition+'/',entries=[['package.json',JSON.stringify({version:'1.1.0'})],['server.js','new server'],['backend/launcher.cjs','new launcher'],['backend/added.js','added'],['runtime/node.exe','NODE2'],['Start Sentinel Studio.cmd','new cmd']]
    .map(([name,text])=>({name:top+name,data:Buffer.from(text),mode:0o644}))
  const name='Sentinel-Studio-'+edition+(format==='zip'?'.zip':'.tar.gz'),file=path.join(dist,name)
  if(format==='zip')writeZip(file,entries);else writeTarGz(file,entries)
  const data=fs.readFileSync(file)
  const manifest=Buffer.from(JSON.stringify({product:'sentinel-studio',version:'1.1.0',date:'2026-12-24T00:00:00Z',notes:'Faster runs',files:{[edition]:{name,size:data.length,sha256:tamper?sha('other'):sha(data)}}}))
  const served={'release.json':manifest,'release.json.sig':Buffer.from(signManifest(manifest,key)),[name]:data}
  const fetch=async url=>{const f=served[String(url).split('/').pop()];return f?new Response(f):new Response('missing',{status:404})}
  return {root,fetch}
}

test('versions compare, and only manifests signed with a release key are used',()=>{
  assert.equal(compareVersions('1.10.0','1.9.3'),1)
  assert.equal(compareVersions('v2.0.0','2.0.0'),0)
  assert.equal(compareVersions('1.0.0','1.0.1'),-1)
  const bytes=Buffer.from(JSON.stringify({product:'sentinel-studio',version:'1.2.0',files:{}}))
  assert.equal(verifyManifest(bytes,signManifest(bytes,pem),[pub]).version,'1.2.0')
  assert.throws(()=>verifyManifest(Buffer.from(bytes.toString().replace('1.2.0','9.9.9')),signManifest(bytes,pem),[pub]),/not signed with Sentinel's release key/)
  const other=crypto.generateKeyPairSync('ed25519').privateKey.export({type:'pkcs8',format:'pem'})
  assert.throws(()=>verifyManifest(bytes,signManifest(bytes,other),[pub]),/not signed/)
  assert.throws(()=>archiveFiles((()=>{const f=path.join(os.tmpdir(),'evil-'+process.pid+'.zip');writeZip(f,[{name:'top/../../evil.js',data:Buffer.from('x'),mode:0o644}]);const b=fs.readFileSync(f);fs.rmSync(f);return b})(),'zip'),/unsafe path/)
})

test('an update is downloaded, checked, put in place at the next start, and can be undone',async t=>{
  const {root,fetch}=release(t)
  const u=updater({root,fetch,keys:[pub],platform:'win32-x64',packaged:true,source:'https://updates.example/latest/'})
  assert.deepEqual((await u.check()).latest,'1.1.0')
  const staged=await u.download()
  assert.deepEqual(staged.ready,{version:'1.1.0',rollback:false})
  assert.equal(fs.readFileSync(path.join(root,'server.js'),'utf8'),'old server')
  assert.equal(fs.readFileSync(path.join(root,'runtime/node.new.exe'),'utf8'),'NODE2')
  // The launcher puts it in place; its own script and the runtime are left to the launcher script.
  assert.equal(applyStaged(root).version,'1.1.0')
  assert.equal(fs.readFileSync(path.join(root,'server.js'),'utf8'),'new server')
  assert.equal(fs.readFileSync(path.join(root,'backend/added.js'),'utf8'),'added')
  assert.equal(fs.readFileSync(path.join(root,'Start Sentinel Studio.cmd'),'utf8'),'old cmd')
  assert.equal(fs.readFileSync(path.join(root,'runtime/node.exe'),'utf8'),'NODE1')
  assert.equal(applyStaged(root),null)
  const after=updater({root,fetch,keys:[pub],platform:'win32-x64',packaged:true}).status()
  assert.equal(after.current,'1.1.0')
  assert.deepEqual([after.applied.from,after.previous],['1.0.0','1.0.0'])
  // Going back stages the saved version, which the next start puts in place.
  const back=updater({root,fetch,keys:[pub],platform:'win32-x64',packaged:true})
  assert.deepEqual(back.rollback().ready,{version:'1.0.0',rollback:true})
  applyStaged(root)
  assert.equal(fs.readFileSync(path.join(root,'server.js'),'utf8'),'old server')
  assert.equal(JSON.parse(fs.readFileSync(path.join(root,'package.json'),'utf8')).version,'1.0.0')
})

test('macOS and Linux packages unpack the same way, and a changed package is refused',async t=>{
  const linux=release(t,{format:'tar',edition:'Linux-x64'})
  const u=updater({root:linux.root,fetch:linux.fetch,keys:[pub],platform:'linux-x64',packaged:true})
  assert.equal((await u.download()).ready.version,'1.1.0')
  const bad=release(t,{tamper:true})
  const v=updater({root:bad.root,fetch:bad.fetch,keys:[pub],platform:'win32-x64',packaged:true})
  await assert.rejects(v.download(),/does not match the signed checksum/)
  assert.equal(v.status().ready,undefined)
  const forged=release(t,{key:crypto.generateKeyPairSync('ed25519').privateKey.export({type:'pkcs8',format:'pem'})})
  await assert.rejects(updater({root:forged.root,fetch:forged.fetch,keys:[pub],platform:'win32-x64',packaged:true}).check(),/not signed/)
  await assert.rejects(updater({root:forged.root,fetch:forged.fetch,keys:[pub],platform:'win32-x64',packaged:false}).check(),/runs from source.*git pull/)
})

test('the update settings are checked',()=>{
  const {load}=require('../backend/config')
  const file=path.join(os.tmpdir(),'studio-config-'+process.pid+'.json')
  try{
    fs.writeFileSync(file,JSON.stringify({updates:'notify',updateSource:'https://mirror.example/studio/'}))
    assert.deepEqual([load(file).updates,load(file).updateSource],['notify','https://mirror.example/studio/'])
    fs.writeFileSync(file,JSON.stringify({updates:'sometimes'}))
    assert.throws(()=>load(file),/one of auto, notify, off/)
    fs.writeFileSync(file,JSON.stringify({updateSource:'http://mirror.example/'}))
    assert.throws(()=>load(file),/https:\/\/ address ending in \//)
  }finally{fs.rmSync(file,{force:true})}
})
