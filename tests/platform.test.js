const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs'),os=require('node:os'),path=require('node:path')
const {pinFor,platformKey,unpack,unzipAll}=require('../backend/platform')
const {writeTarGz,writeZip,untarEntry,targets}=require('../scripts/package.cjs')
const pins=require('../backend/local-models.json')
const temp=t=>{const dir=fs.mkdtempSync(path.join(os.tmpdir(),'studio-platform-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));return dir}

test('every downloaded runtime is pinned per platform with its size, hash and program',()=>{
 const sets={llama:pins.runtimes,whisper:pins.speech.runtimes,images:pins.images.runtimes}
 for(const [name,set] of Object.entries(sets)){
   assert.ok(set['win32-x64'],name+' keeps the Windows build')
   for(const [key,p] of Object.entries(set)){
     assert.match(key,/^(win32|darwin|linux)-(x64|arm64)$/)
     assert.match(p.hash,/^[0-9a-f]{64}$/,name+' '+key)
     assert.ok(p.size>1e6&&/^https:\/\/github\.com\//.test(p.url)&&p.binary&&p.folder&&p.name,name+' '+key)
   }
 }
 // Apple silicon and Linux get local models; macOS speech uses Homebrew's whisper-server instead of a download.
 for(const key of ['darwin-arm64','linux-x64','linux-arm64'])assert.ok(pins.runtimes[key],key)
 assert.equal(pins.speech.system,'whisper-server')
 assert.equal(pinFor({[platformKey]:{a:1}}).a,1)
 assert.equal(pinFor({'plan9-mips':{}}),null)
})

test('package archives keep file modes, long paths and contents',t=>{
 const dir=temp(t)
 const long='Sentinel-Studio-Linux-x64/web/vendor/'+'deep/'.repeat(20)+'file.js'
 const entries=[{name:'top/runtime/node',data:Buffer.from('#!/bin/sh\necho hi\n'),mode:0o755},{name:long,data:Buffer.from('long'),mode:0o644}]
 writeTarGz(path.join(dir,'a.tar.gz'),entries)
 const gz=fs.readFileSync(path.join(dir,'a.tar.gz'))
 assert.equal(untarEntry(gz,'top/runtime/node').toString(),'#!/bin/sh\necho hi\n')
 assert.equal(untarEntry(gz,long).toString(),'long')
 writeZip(path.join(dir,'a.zip'),entries)
 const out=path.join(dir,'zip')
 unzipAll(fs.readFileSync(path.join(dir,'a.zip')),out,1)
 assert.equal(fs.readFileSync(path.join(out,'runtime','node'),'utf8'),'#!/bin/sh\necho hi\n')
 if(process.platform!=='win32')assert.ok(fs.statSync(path.join(out,'runtime','node')).mode&0o100)
 assert.equal(Object.keys(targets).length,5)
})

test('unpacking refuses files outside the target folder',t=>{
 const dir=temp(t)
 writeZip(path.join(dir,'evil.zip'),[{name:'../evil.txt',data:Buffer.from('x'),mode:0o644}])
 assert.throws(()=>unzipAll(fs.readFileSync(path.join(dir,'evil.zip')),path.join(dir,'out'),0),/outside its folder/)
 assert.ok(!fs.existsSync(path.join(dir,'evil.txt')))
})

test('tar.gz runtimes unpack with their top folder removed',async t=>{
 const dir=temp(t)
 writeTarGz(path.join(dir,'r.tar.gz'),[{name:'llama-b1/llama-server',data:Buffer.from('bin'),mode:0o755}])
 await unpack(path.join(dir,'r.tar.gz'),path.join(dir,'out'),{strip:1})
 assert.equal(fs.readFileSync(path.join(dir,'out','llama-server'),'utf8'),'bin')
})
