const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs'),os=require('node:os'),path=require('node:path')
const {Readable}=require('node:stream')
// The editor server picks its data folder when loaded.
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'studio-desktop-'))
process.env.STUDIO_DATA=dir
const {workspaceStore,hash}=require('../backend/storage')
const {keyStore}=require('../backend/keys')
const handle=require('../server')
test.after(()=>fs.rmSync(dir,{recursive:true,force:true}))

const host='127.0.0.1:'+(process.env.PORT||4180)
const workspace=name=>JSON.stringify({projects:[{name,nodes:[],edges:[]}],index:0})
async function call(url,{method='POST',body='',headers={}}={}){
  const req=Object.assign(Readable.from(body?[body]:[]),{method,url,headers:{host,origin:'http://'+host,'content-type':'application/json',...headers}})
  const result={}
  await handle(req,{writeHead(status){result.status=status},setHeader(){},end(text){result.text=text},on(){}})
  return result
}
const session=async()=>{
  const {text}=await call('/session.js',{method:'GET'})
  const window={}
  new Function('window',text)(window)
  return window
}

test('workspace store requires the current version and keeps the previous copy',()=>{
  const folder=fs.mkdtempSync(path.join(os.tmpdir(),'studio-store-'))
  const store=workspaceStore(folder)
  assert.deepEqual(store.load(),{version:hash('null'),workspace:null})
  assert.deepEqual(store.save(workspace('A'),'stale'),{conflict:true})
  assert.deepEqual(store.save('{"projects":[]}',hash('null')),{invalid:true})
  const first=store.save(workspace('A'),hash('null'))
  assert.equal(first.version,hash(workspace('A')))
  store.save(workspace('B'),first.version)
  assert.equal(store.load().workspace.projects[0].name,'B')
  assert.equal(JSON.parse(fs.readFileSync(path.join(folder,'workspace.previous.json'),'utf8')).projects[0].name,'A')
  fs.rmSync(folder,{recursive:true,force:true})
})

test('desktop editor serves and saves the workspace from its data folder',async()=>{
  const start=await session()
  assert.equal(start.studioTeam,null)
  assert.equal(start.studioDisk.workspace,null)
  assert.deepEqual(start.studioDisk.keys,[])
  const saved=await call('/workspace',{body:workspace('Disk'),headers:{'if-match':start.studioDisk.version}})
  assert.equal(saved.status,200)
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir,'workspace.json'),'utf8')).projects[0].name,'Disk')
  // A second window with the old version cannot overwrite newer work.
  assert.equal((await call('/workspace',{body:workspace('Stale'),headers:{'if-match':start.studioDisk.version}})).status,409)
  assert.equal((await call('/workspace',{body:workspace('Other'),headers:{'if-match':JSON.parse(saved.text).version,origin:'https://example.org'}})).status,403)
  const next=await session()
  assert.equal(next.studioDisk.workspace.projects[0].name,'Disk')
})

test('long documents are kept apart from the workspace file and put back when it loads',async()=>{
  const start=await session(),long='Leave policy. '.repeat(3000)
  const stored=await call('/documents',{body:long})
  assert.equal(stored.status,200)
  const {id}=JSON.parse(stored.text)
  assert.equal(id,hash(long))
  assert.equal(fs.readFileSync(path.join(dir,'documents',id+'.txt'),'utf8'),long)
  const slim=JSON.stringify({projects:[{name:'Docs',nodes:[{id:1,type:'knowledge',name:'Handbook',valueRef:id}],edges:[]}],index:0,blocks:[{type:'knowledge',name:'Saved',valueRef:id}]})
  // A save that names a document the folder does not have is refused, so Studio stores it again.
  const unknown=await call('/workspace',{body:slim.replaceAll(id,'0'.repeat(64)),headers:{'if-match':start.studioDisk.version}})
  assert.equal(unknown.status,422)
  assert.deepEqual(JSON.parse(unknown.text).missing,['0'.repeat(64)])
  const saved=await call('/workspace',{body:slim,headers:{'if-match':start.studioDisk.version}})
  assert.equal(saved.status,200)
  assert.ok(fs.statSync(path.join(dir,'workspace.json')).size<1000)
  const next=await session()
  assert.equal(next.studioDisk.workspace.projects[0].nodes[0].value,long)
  assert.equal(next.studioDisk.workspace.projects[0].nodes[0].valueRef,undefined)
  assert.equal(next.studioDisk.workspace.blocks[0].value,long)
  // A document that is no longer named is removed once it is old; one still named stays.
  const other=JSON.parse((await call('/documents',{body:'Old notes. '.repeat(3000)})).text).id
  const old=new Date(Date.now()-3600000)
  fs.utimesSync(path.join(dir,'documents',other+'.txt'),old,old)
  fs.utimesSync(path.join(dir,'documents',id+'.txt'),old,old)
  const again=await call('/workspace',{body:slim.replace('Docs','Docs 2'),headers:{'if-match':JSON.parse(saved.text).version}})
  assert.equal(again.status,200)
  assert.ok(fs.existsSync(path.join(dir,'documents',id+'.txt')))
  assert.ok(!fs.existsSync(path.join(dir,'documents',other+'.txt')))
  assert.equal((await call('/documents',{body:'x',headers:{origin:'https://example.org'}})).status,403)
  // Without its document the block still opens, and says what is missing.
  fs.rmSync(path.join(dir,'documents',id+'.txt'))
  assert.match((await session()).studioDisk.workspace.projects[0].nodes[0].missing,/missing/)
  fs.rmSync(path.join(dir,'workspace.json'));fs.rmSync(path.join(dir,'workspace.previous.json'))
})

test('a damaged workspace file blocks editing instead of being replaced',async()=>{
  fs.writeFileSync(path.join(dir,'workspace.json'),'{broken')
  const {studioDisk}=await session()
  assert.match(studioDisk.error,/workspace.previous.json/)
  fs.rmSync(path.join(dir,'workspace.json'))
})

test('saved keys are encrypted at rest, reloadable and never returned',async()=>{
  const folder=fs.mkdtempSync(path.join(os.tmpdir(),'studio-keys-'))
  // Stand-in for DPAPI that visibly transforms values.
  const protect=async(mode,values)=>Object.fromEntries(Object.entries(values).map(([k,v])=>[k,mode==='protect'?Buffer.from(v).toString('base64'):Buffer.from(v,'base64').toString()]))
  const store=keyStore(folder,'win32',protect)
  assert.deepEqual(await store.change('save','Anthropic','sk-ant-example'),{saved:['Anthropic']})
  await assert.rejects(store.change('save','Unknown','x'),/supported provider/)
  await assert.rejects(store.change('save','Gemini','two words'),/single provider key/)
  assert.ok(!fs.readFileSync(path.join(folder,'keys.json'),'utf8').includes('sk-ant-example'))
  const reloaded=keyStore(folder,'win32',protect)
  await reloaded.ready
  assert.equal(reloaded.get('Anthropic'),'sk-ant-example')
  assert.deepEqual(await reloaded.change('forget','Anthropic'),{saved:[]})
  // macOS and Linux keep keys too, encrypted with a key from the Keychain, the Secret Service or a private file.
  const linux=fs.mkdtempSync(path.join(os.tmpdir(),'studio-keys-linux-'))
  const sealedStore=keyStore(linux,'linux')
  await sealedStore.change('save','OpenAI','sk-linux-secret')
  assert.ok(!fs.readFileSync(path.join(linux,'keys.json'),'utf8').includes('sk-linux-secret'))
  const again=keyStore(linux,'linux');await again.ready
  assert.equal(again.get('OpenAI'),'sk-linux-secret')
  fs.rmSync(linux,{recursive:true,force:true})
  fs.rmSync(folder,{recursive:true,force:true})
})

test('key changes are refused from other origins and unsupported providers',async()=>{
  assert.equal((await call('/keys',{body:JSON.stringify({action:'save',provider:'OpenAI',key:'sk-x'}),headers:{origin:'https://example.org'}})).status,403)
  const rejected=await call('/keys',{body:JSON.stringify({action:'save',provider:'Unknown',key:'sk-x'})})
  assert.equal(rejected.status,422)
})

test('saving a workspace waits out a short file lock, and other errors still show',t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'lock-'))
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
 const store=workspaceStore(dir),project=name=>JSON.stringify({index:0,projects:[{name,nodes:[],edges:[]}]})
 const {version}=store.save(project('one'),store.load().version)
 const rename=fs.renameSync
 let code='EPERM',calls=0
 t.mock.method(fs,'renameSync',(from,to)=>{
   if(code!=='EPERM'||++calls<=2)throw Object.assign(Error('locked'),{code})
   return rename(from,to)
 })
 const saved=store.save(project('two'),version)
 assert.equal(calls,3)
 assert.equal(store.load().workspace.projects[0].name,'two')
 code='ENOSPC'
 assert.throws(()=>store.save(project('three'),saved.version),{code:'ENOSPC'})
 assert.equal(store.load().workspace.projects[0].name,'two','the last good copy stays')
})
