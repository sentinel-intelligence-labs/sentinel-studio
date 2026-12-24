const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto')
const {catalog,checkIndex,checkSource,defaultSource}=require('../backend/catalog')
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
    if(item.kind==='tool'){const c=JSON.parse(data);for(const t of c.sentinelToolPack===1?c.tools:[c])assert.equal(createWorkflow.toolManifest(t).runs.kind==='steps'||createWorkflow.toolManifest(t).runs.kind==='http',true)}
    if(item.kind==='template'){const t=JSON.parse(data);assert.equal(t.studioTemplate,1);assert.equal(typeof t.agent.instructions,'string')}
    if(item.kind==='skill')assert.ok(data.toString().replace(/^---[\s\S]*?---\n/,'').trim().length<=24000)
  }
})
