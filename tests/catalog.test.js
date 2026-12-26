const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto')
const {catalog,checkConnector,checkIndex,checkSource,defaultSource}=require('../backend/catalog')
const createWorkflow=require('../web/runtime/engine')
const sha=data=>crypto.createHash('sha256').update(data).digest('hex')

test('a catalog index keeps valid https items, resolves relative files and marks only Studio’s own as reviewed',()=>{
  const hash='a'.repeat(64)
  const items=[
    {id:'ok.tool',kind:'tool',name:'Tool',url:'tools/t.json',sha256:hash,reviewed:true,description:'x'.repeat(400)},
    {id:'ok.tool',kind:'tool',name:'Twice',url:'tools/t.json',sha256:hash},
    {id:'bad kind',kind:'tool',name:'Spaces in id',url:'a.json',sha256:hash},
    {id:'plugin.js',kind:'script',name:'Not a kind',url:'a.js',sha256:hash},
    {id:'no.hash',kind:'skill',name:'No hash',url:'a.md'},
    {id:'plain.http',kind:'skill',name:'Plain http',url:'http://example.com/a.md',sha256:hash},
    {id:'ok.skill',kind:'skill',name:'Skill',url:'https://example.com/s.md',sha256:hash.toUpperCase()}]
  const own=checkIndex({studioCatalog:1,items},defaultSource)
  assert.deepEqual(own.map(i=>i.id),['ok.tool','ok.skill'])
  assert.equal(own[0].url,defaultSource.replace('index.json','tools/t.json'))
  assert.equal(own[0].description.length,300)
  assert.equal(own[0].reviewed,true)
  assert.equal(own[1].sha256,hash)
  const other=checkIndex({studioCatalog:1,items},'https://team.example/index.json')
  assert.equal(other[0].reviewed,false,'another catalog cannot claim Studio reviewed its items')
  assert.throws(()=>checkIndex({items:[]},defaultSource),/not a Studio catalog/)
})

test('catalog addresses are https only, and empty means Studio’s own',()=>{
  assert.equal(checkSource(''),defaultSource)
  assert.equal(checkSource('https://team.example/c/index.json'),'https://team.example/c/index.json')
  for(const bad of ['http://team.example/index.json','file:///C:/index.json','https://user:pw@team.example/index.json','not a url'])
    assert.throws(()=>checkSource(bad),/https:\/\//,bad)
})

test('an item installs only when its file matches the hash in the index read now',async()=>{
  const tool=Buffer.from(JSON.stringify({sentinelTool:1,id:'acme.t',name:'T',description:'Does a thing.',inputs:{type:'object',properties:{q:{type:'string'}},required:['q']},runs:{kind:'steps',steps:[{op:'Uppercase'}]}}))
  const skill=Buffer.from('\uFEFF---\nname: S\n---\nBe brief.')
  let served=tool
  const files={}
  const index=()=>Buffer.from(JSON.stringify({studioCatalog:1,items:[
    {id:'acme.t',kind:'tool',name:'T',url:'t.json',sha256:sha(tool)},
    {id:'acme.s',kind:'skill',name:'S',url:'s.md',sha256:sha(skill)}]}))
  const read=async url=>{files[url]=(files[url]||0)+1;return {data:url.endsWith('index.json')?index():url.endsWith('t.json')?served:skill}}
  const store=catalog({read})
  const source='https://team.example/c/index.json'
  const listed=await store.list(source)
  assert.equal(listed.official,false)
  assert.deepEqual(listed.items.map(i=>i.url),['https://team.example/c/t.json','https://team.example/c/s.md'])
  assert.equal((await store.get(source,'acme.t')).content.name,'T')
  assert.equal((await store.get(source,'acme.s')).content,'---\nname: S\n---\nBe brief.')
  served=Buffer.from(tool.toString().replace('Does a thing.','Does another thing.'))
  await assert.rejects(store.get(source,'acme.t'),/changed after it was listed/)
  await assert.rejects(store.get(source,'acme.gone'),/no longer in the catalog/)
  await assert.rejects(catalog({read:async()=>({data:Buffer.from('x'),truncated:true})}).list(source),/larger than 2 MB/)
})

test('every item in Studio’s own catalog matches its hash and opens in Studio',()=>{
  const root=path.join(__dirname,'..')
  const index=JSON.parse(fs.readFileSync(path.join(root,'catalog','index.json'),'utf8'))
  const items=checkIndex(index,defaultSource)
  assert.equal(items.length,index.items.length,'every listed item is valid')
  for(const item of index.items){
    const data=fs.readFileSync(path.join(root,'catalog',item.url))
    assert.ok(!data.includes(13),item.url+' must use LF line endings, as GitHub serves it')
    assert.equal(sha(data),item.sha256,item.url+' changed: run node scripts/catalog.cjs')
    if(item.kind==='tool'){const c=JSON.parse(data);for(const t of c.sentinelToolPack===1?c.tools:[c])assert.equal(['steps','http','code'].includes(createWorkflow.toolManifest(t).runs.kind),true)}
    if(item.kind==='template'){const t=JSON.parse(data);assert.equal(t.studioTemplate,1);assert.equal(typeof t.agent.instructions,'string')}
    if(item.kind==='skill')assert.ok(data.toString().replace(/^---[\s\S]*?---\n/,'').trim().length<=24000)
    if(item.kind==='connector')assert.match(checkConnector(JSON.parse(data)).url,/^https:\/\//)
  }
})

test('a connector is an MCP Registry server entry with one https streamable-http remote',()=>{
  const ok={name:'app.linear/linear',title:'Linear',description:'Issues.',websiteUrl:'https://linear.app',remotes:[{type:'sse',url:'https://x.example/sse'},{type:'streamable-http',url:'https://mcp.linear.app/mcp'}],_meta:{'ai.sentinel-intelligence/studio':{category:'Project management'}}}
  assert.deepEqual(checkConnector(ok),{name:'app.linear/linear',title:'Linear',description:'Issues.',url:'https://mcp.linear.app/mcp',website:'https://linear.app/',category:'Project management'})
  assert.throws(()=>checkConnector({...ok,remotes:[{type:'streamable-http',url:'http://mcp.linear.app/mcp'}]}),/https address/)
  assert.throws(()=>checkConnector({...ok,remotes:[{type:'streamable-http',url:'https://{tenant}.example/mcp'}]}),/https address/)
  assert.throws(()=>checkConnector({...ok,title:''}),/title/)
  assert.throws(()=>checkConnector({...ok,name:'no slash'}),/name/)
})

test('the template gallery reads Studio’s own catalog live, then its last copy, then the one it shipped with',async t=>{
  const os=require('node:os'),root=fs.mkdtempSync(path.join(os.tmpdir(),'studio-cat-')),cache=path.join(root,'cache')
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}))
  const template=v=>Buffer.from(JSON.stringify({studioTemplate:1,name:'Paper '+v,agent:{instructions:'Revise.'}}))
  const index=(data,v)=>Buffer.from(JSON.stringify({studioCatalog:1,items:[{id:'studio.paper',kind:'template',name:'Paper '+v,url:'templates/paper.json',sha256:sha(data),category:'Research',icon:'SquarePen',
    translations:{zh:{name:'论文 '+v,bad:'x'},'not a lang':{name:'x'}}}]}))
  // The copy that came with this Studio.
  fs.mkdirSync(path.join(root,'catalog','templates'),{recursive:true})
  fs.writeFileSync(path.join(root,'catalog','templates','paper.json'),template('shipped'))
  fs.writeFileSync(path.join(root,'catalog','index.json'),index(template('shipped'),'shipped'))
  let online=true,reads=0,clock=0
  const read=async url=>{reads++;if(!online)throw Error('offline');return {data:url.endsWith('index.json')?index(template('live'),'live'):template('live')}}
  const store=catalog({read,root,cache,now:()=>clock})
  const live=await store.list('')
  assert.deepEqual([live.items[0].name,live.offline,live.items[0].category,live.items[0].icon],['Paper live',undefined,'Research','SquarePen'])
  assert.deepEqual(live.items[0].translations,{zh:{name:'论文 live'}})
  assert.equal((await store.get('','studio.paper')).content.name,'Paper live')
  // Within 15 minutes the gallery uses the last copy without asking GitHub; a file read once is kept.
  online=false;reads=0
  assert.equal((await store.list('',undefined,{quick:true})).items[0].name,'Paper live')
  assert.equal((await store.get('','studio.paper')).content.name,'Paper live')
  assert.equal(reads,0)
  // Offline later: the last copy, marked offline.
  clock=60*60000
  const later=await store.list('',undefined,{quick:true})
  assert.deepEqual([later.items[0].name,later.offline],['Paper live',true])
  // Never online: the shipped copy, and its file from the Studio folder.
  const fresh=catalog({read,root,cache:path.join(root,'empty')})
  assert.equal((await fresh.list('')).items[0].name,'Paper shipped')
  assert.equal((await fresh.get('','studio.paper')).content.name,'Paper shipped')
  // Another catalog has no fallback.
  await assert.rejects(fresh.list('https://team.example/index.json'),/offline/)
  // Local mode never asks GitHub.
  online=true;reads=0
  const local=catalog({read,root,cache,local:true})
  assert.equal((await local.list('')).items[0].name,'Paper shipped')
  assert.equal(reads,0)
})

test('a template updated on GitHub opens in its new version even while Studio’s list is still fresh',async t=>{
  const os=require('node:os'),dir=fs.mkdtempSync(path.join(os.tmpdir(),'studio-cat-'))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  const file=v=>Buffer.from(JSON.stringify({studioTemplate:1,name:'Paper',agent:{instructions:'Version '+v}}))
  let version=1
  const index=()=>Buffer.from(JSON.stringify({studioCatalog:1,items:[{id:'studio.paper',kind:'template',name:'Paper',url:'templates/paper.json',sha256:sha(file(version))}]}))
  const read=async url=>({data:url.endsWith('index.json')?index():file(version)})
  const store=catalog({read,root:dir,cache:path.join(dir,'cache'),now:()=>0})
  await store.list('')
  version=2
  assert.equal((await store.get('','studio.paper')).content.agent.instructions,'Version 2')
  assert.equal((await store.list('',undefined,{quick:true})).items[0].sha256,sha(file(2)),'the list was read again')
})
