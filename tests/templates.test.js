// Templates are JSON files: the gallery's in catalog/templates, saved and imported ones in the data folder.
const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),vm=require('node:vm')
const {userTemplates,checkTemplate}=require('../backend/templates')
const createWorkflow=require('../web/runtime/engine')
const folder=path.join(__dirname,'..','catalog','templates')

test('every gallery template is listed in the catalog, valid, and builds a working agent',()=>{
  const index=JSON.parse(fs.readFileSync(path.join(folder,'..','index.json'),'utf8')).items.filter(i=>i.kind==='template').map(i=>i.url.replace('templates/',''))
  const files=fs.readdirSync(folder).filter(f=>f.endsWith('.json')).sort()
  assert.deepEqual([...index].sort(),files)
  const {templateGraph}=vm.runInNewContext(fs.readFileSync(path.join(__dirname,'..','web','templates.js'),'utf8')+'\n;({templateGraph})',
    {provider:()=>'On device',make:(type,x,y,data)=>({id:crypto.randomUUID(),type,x,y,...data})})
  for(const f of index){
    const t=JSON.parse(fs.readFileSync(path.join(folder,f),'utf8'))
    checkTemplate(t)
    const g=templateGraph(t,'device:test')
    assert.equal(g.name,t.name)
    assert.deepEqual(['input','agent','output'].map(type=>g.nodes.filter(n=>n.type===type).length),[1,1,1],f)
    assert.equal(g.nodes.find(n=>n.type==='agent').instructions,t.agent.instructions)
    assert.equal(createWorkflow(g).children(g.nodes.find(n=>n.type==='input'))[0].type,'agent',f)
  }
})

test('saved and imported templates stay in the data folder and can be replaced and deleted',()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'studio-templates-'))
  try{
    const store=userTemplates(dir)
    assert.deepEqual(store.list(),[])
    const project={name:'x',nodes:[{id:'a1',type:'input',x:0,y:0,name:'In'}],edges:[]}
    assert.equal(store.save({studioTemplate:1,name:'Weekly Report!',project,file:'../evil.json'}),'weekly-report.json')
    assert.equal(store.save({studioTemplate:1,name:'Weekly report',category:'Ops',project}),'weekly-report.json')
    assert.deepEqual(store.list().map(t=>[t.name,t.category,t.file]),[['Weekly report','Ops','weekly-report.json']])
    assert.ok(fs.existsSync(path.join(dir,'templates','weekly-report.json')))
    fs.writeFileSync(path.join(dir,'templates','broken.json'),'{')
    assert.equal(store.list().length,1,'unreadable files are skipped')
    assert.throws(()=>store.save({name:'No marker',project}),/not a Studio template/)
    assert.throws(()=>store.save({studioTemplate:1,name:'Empty'}),/needs an agent with instructions or a project/)
    assert.throws(()=>store.remove('../workspace.json'),/Unknown template/)
    store.remove('weekly-report.json')
    assert.deepEqual(store.list(),[])
  }finally{fs.rmSync(dir,{recursive:true,force:true})}
})
