// Run with node benchmarks/everyday.cjs [model id]. Uses local inference and
// public sources for the market brief. Review the JSON lines against the input.
const fs=require('node:fs'),vm=require('node:vm')
const createWorkflow=require('../web/runtime/engine')
const remote=require('../web/runtime/remote')
const generate=require('./local-generate.cjs')
const model='device:'+(process.argv[2]||'Qwen/Qwen3.5-2B')
const cases=require('./everyday.json')
// Use the same graph factory as the UI, with no access to a user's workspace.
const {templateGraph}=vm.runInNewContext(
 fs.readFileSync(require.resolve('../web/templates.js'),'utf8')+'\n;({templateGraph})',
 {provider:()=> 'On device',make:(type,x,y,data)=>({id:crypto.randomUUID(),type,x,y,...data})})
const folder=require('node:path').join(__dirname,'../catalog/templates')
const everydayAgents=require(folder+'/../index.json').items.filter(i=>i.kind==='template').map(i=>require(folder+'/../'+i.url))
async function run(){
 let failed=0
 for(const [name,input] of Object.entries(cases)){
   const t=everydayAgents.find(t=>t.name===name)
   const calls=[]
   try{
     if(!t)throw Error('Template not found')
     const flow=createWorkflow(templateGraph(t,model))
     const hooks={generate,signal:AbortSignal.timeout(240000),activity:(_,message)=>calls.push(message),
       search:(q,s,f,o)=>f==='News search'?remote.newsSearch(q,s):remote.webResearch(q,undefined,s,o)}
     const {value}=await flow.execute(input,new Map(),hooks).next()
     if(!value?.answer)throw Error('No answer')
     console.log(JSON.stringify({model,name,input,calls,answer:value.answer}))
   }catch(e){
     failed++
     console.log(JSON.stringify({model,name,input,calls,error:e.message}))
   }
 }
 return failed?1:0
}
// Flush the report before exiting so the local model worker is unloaded immediately.
run().then(code=>process.stdout.write('',()=>process.exit(code))).catch(e=>{console.error(e);process.exit(1)})
