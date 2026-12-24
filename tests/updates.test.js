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

test('release keys are read from PuTTY .ppk files, OpenSSH files and PEM',()=>{
  const {releasePrivateKey,releasePublicKey}=require('../backend/updates')
  // PuTTY's own test keys (test/cryptsuite.py), without and with the passphrase test-passphrase.
  const head='PuTTY-User-Key-File-2: ssh-ed25519\nEncryption: ENC\nComment: ed25519-key-20200105\nPublic-Lines: 2\nAAAAC3NzaC1lZDI1NTE5AAAAIHJCszOHaI9X/yGLtjn22f0hO6VPMQDVtctkym6F\nJH1W\nPrivate-Lines: 1\n'
  const clear=head.replace('ENC','none')+'AAAAIGvvIpl8jyqn8Xufkw6v3FnEGtXF3KWw55AP3/AGEBpY\nPrivate-MAC: 2a629acfcfbe28488a1ba9b6948c36406bc28422\n'
  const locked=head.replace('ENC','aes256-cbc')+'4/jKlTgC652oa9HLVGrMjHZw7tj0sKRuZaJPOuLhGTvb25Jzpcqpbi+Uf+y+uo+Z\nPrivate-MAC: 5b1f6f4cc43eb0060d2c3e181bc0129343adba2b\n'
  const want=Buffer.from('7242b33387688f57ff218bb639f6d9fd213ba54f3100d5b5cb64ca6e85247d56','hex').toString('base64')
  assert.equal(releasePublicKey(releasePrivateKey(clear)),want)
  assert.equal(releasePublicKey(releasePrivateKey(locked.replace(/\n/g,'\r\n'),'test-passphrase')),want)
  assert.throws(()=>releasePrivateKey(locked),/has a passphrase/)
  assert.throws(()=>releasePrivateKey(locked,'wrong'),/Wrong passphrase/)
  const m=Buffer.from(JSON.stringify({product:'sentinel-studio',version:'1.0.0',files:{}}))
  assert.equal(verifyManifest(m,signManifest(m,clear),[want]).version,'1.0.0')
  // An OpenSSH private key file, laid out as ssh-keygen writes it, for a key made here.
  const pair=crypto.generateKeyPairSync('ed25519'),seed=pair.privateKey.export({format:'der',type:'pkcs8'}).subarray(-32),pub=Buffer.from(releasePublicKey(pair.privateKey),'base64')
  const str=b=>{const n=Buffer.alloc(4);n.writeUInt32BE(b.length);return Buffer.concat([n,Buffer.from(b)])},u32=v=>{const n=Buffer.alloc(4);n.writeUInt32BE(v);return n}
  const pubBlob=Buffer.concat([str('ssh-ed25519'),str(pub)])
  let inner=Buffer.concat([u32(7),u32(7),str('ssh-ed25519'),str(pub),str(Buffer.concat([seed,pub])),str('test')])
  inner=Buffer.concat([inner,Buffer.from([1,2,3,4,5,6,7].slice(0,(8-inner.length%8)%8))])
  const body=Buffer.concat([Buffer.from('openssh-key-v1\0','latin1'),str('none'),str('none'),str(''),u32(1),str(pubBlob),str(inner)]).toString('base64')
  const openssh='-----BEGIN OPENSSH PRIVATE KEY-----\n'+body.match(/.{1,70}/g).join('\n')+'\n-----END OPENSSH PRIVATE KEY-----\n'
  assert.equal(releasePublicKey(releasePrivateKey(openssh)),pub.toString('base64'))
  assert.throws(()=>releasePrivateKey(openssh.replace(body.match(/.{1,70}/g).join('\n'),Buffer.concat([Buffer.from('openssh-key-v1\0','latin1'),str('aes256-ctr'),str('bcrypt'),str(''),u32(1),str(pubBlob),str(inner)]).toString('base64'))),/has a passphrase/)
  assert.throws(()=>releasePrivateKey(head.replace('ssh-ed25519','ssh-rsa')),/Ed25519/)
  const pem=crypto.generateKeyPairSync('ed25519').privateKey
  assert.equal(releasePublicKey(releasePrivateKey(pem.export({format:'pem',type:'pkcs8'}))),releasePublicKey(pem))
})
