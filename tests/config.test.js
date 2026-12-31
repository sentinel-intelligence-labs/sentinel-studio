const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const os=require('node:os')
const path=require('node:path')
const {load,settings,localDefault}=require('../backend/config')
const createWorkflow=require('../web/runtime/engine')

const folder=fs.mkdtempSync(path.join(os.tmpdir(),'studio-config-'))
test.after(()=>fs.rmSync(folder,{recursive:true,force:true}))
function withEnv(values,run){
 const before=Object.fromEntries(Object.keys(values).map(k=>[k,process.env[k]]))
 for(const [k,v] of Object.entries(values))v===undefined?delete process.env[k]:process.env[k]=v
 try{return run()}finally{for(const [k,v] of Object.entries(before))v===undefined?delete process.env[k]:process.env[k]=v}
}
const clear=Object.fromEntries(Object.values(settings).map(s=>[s.env,undefined]))

test('settings come from the environment, then studio.config.json, then defaults',()=>{
 const file=path.join(folder,'studio.config.json')
 fs.writeFileSync(file,JSON.stringify({$comment:'mine',port:5000,localFolder:'models',cloudAnswerSeconds:300}))
 withEnv(clear,()=>{
   const c=load(file)
   assert.equal(c.port,5000)
   assert.equal(c.sharePort,5001)
   assert.equal(c.localFolder,path.join(folder,'models'))
   assert.equal(c.cloudAnswerSeconds,300)
   assert.equal(c.localIdleMinutes,10)
 })
 withEnv({...clear,PORT:'0',STUDIO_CLOUD_ANSWER_SECONDS:'60'},()=>{
   const c=load(file)
   assert.equal(c.port,0)
   assert.equal(c.cloudAnswerSeconds,60)
 })
 withEnv(clear,()=>assert.equal(load(path.join(folder,'missing.json')).port,4180))
})

test('models stay with the data, unless this copy already has a .studio-local folder',()=>{
 const at=path.join(folder,'app'),data=path.join(folder,'data')
 fs.mkdirSync(at,{recursive:true})
 assert.equal(localDefault({dataFolder:data},at),path.join(data,'local'))
 fs.mkdirSync(path.join(at,'.studio-local'))
 assert.equal(localDefault({dataFolder:data},at),path.join(at,'.studio-local'))
})

test('a mistake in studio.config.json stops Studio with a message that says what to fix',()=>{
 const file=path.join(folder,'bad.json')
 withEnv(clear,()=>{
   fs.writeFileSync(file,'{"port":')
   assert.throws(()=>load(file),/Fix .*bad\.json/)
   fs.writeFileSync(file,JSON.stringify({prot:4180}))
   assert.throws(()=>load(file),/Unknown setting .*prot.*Known: port/)
   fs.writeFileSync(file,JSON.stringify({localIdleMinutes:0}))
   assert.throws(()=>load(file),/"localIdleMinutes" .* from 1 to 1440/)
   fs.writeFileSync(file,JSON.stringify({dataFolder:7}))
   assert.throws(()=>load(file),/folder path/)
   fs.writeFileSync(file,JSON.stringify({shellVariables:'GH_TOKEN; rm'}))
   assert.throws(()=>load(file),/variable names separated by commas/)
   fs.writeFileSync(file,JSON.stringify({shellVariables:'GH_TOKEN, DATABASE_URL'}))
   assert.equal(load(file).shellVariables,'GH_TOKEN, DATABASE_URL')
 })
 withEnv({...clear,PORT:'eighty'},()=>assert.throws(()=>load(file),/PORT must be a whole number/))
})

test('built-in tools are modules: each returns shared helpers and tools, in Studio’s tool order',()=>{
 const kit={groundedPlaces:()=>[]}
 const names=[]
 for(const make of createWorkflow.toolModules()){
   const {shared,tools}=make(kit)
   assert.equal(typeof shared,'object')
   for(const [name,t] of Object.entries(tools)){
     names.push(name)
     for(const key of ['description','summary','schema','rules','run'])assert.ok(t[key],name+' has '+key)
   }
   Object.assign(kit,shared)
 }
 assert.deepEqual(names,['Calculator','Date and time','Table','Read web page','Currency'])
 const manifests=createWorkflow({nodes:[],edges:[]}).firstPartyTools().map(m=>m.name)
 assert.deepEqual(manifests.slice(0,5),names)
})

test('a new tool module needs only a description, an input schema, rules and run',async()=>{
 function toolWordCount(){
   const count=text=>String(text).trim().split(/\s+/).filter(Boolean).length
   return {tools:{'Word count':{offline:true,description:'counting words',summary:'Counts words.',schema:{text:{type:'string'}},
     rules:text=>({text}),run:i=>({answer:count(i.text)+' words',result:count(i.text)})}}}
 }
 const listed=createWorkflow.toolModules
 createWorkflow.toolModules=()=>[...listed(),toolWordCount]
 try{
   const flow=createWorkflow({nodes:[{id:'i',type:'input',name:'Input'},{id:'a',type:'agent',name:'Agent',model:'Local search'},{id:'o',type:'output',name:'Output'},{id:'t',type:'tool',name:'Word count',value:'Word count'}],
     edges:[['i','a'],['a','o'],['t','a']]})
   assert.ok(flow.firstPartyTools().some(m=>m.id==='sentinel.word-count'&&m.runs.where==='device'))
   const {value}=await flow.execute('one two three',new Map(),{signal:new AbortController().signal,generate:async r=>r.passages}).next()
   assert.match(value.answer,/3 words/)
 }finally{createWorkflow.toolModules=listed}
})
