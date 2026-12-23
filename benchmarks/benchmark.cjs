// Run from benchmark.py. Use the real Studio graph, freezing its evidence for the other agent.
const fs=require('fs'),vm=require('vm'),{paperSearch,deploymentSpec}=require('../web/runtime/remote')
const studio=vm.createContext({make:(type,x,y,n)=>({id:crypto.randomUUID(),type,name:type,...n})})
vm.runInContext(fs.readFileSync(require.resolve('../web/enterprise.js'),'utf8'),studio)
const project=studio.paperDesk(),writer=project.nodes.find(n=>n.behavior==='Report')
writer.model='device:Qwen/Qwen3.5-2B'
const question=process.argv[2],signal=AbortSignal.timeout(300000)
let evidence,calls=0
async function generate(r){
 calls++
 evidence??=r.passages
 const messages=[{role:'system',content:r.instructions+'\nUse the retrieved passages as reference material.'},{role:'user',content:'Reference material:\n'+r.passages+'\n\n'+r.input}]
 const res=await fetch('http://127.0.0.1:'+process.env.BENCH_PORT+'/v1/chat/completions',{method:'POST',headers:{Authorization:'Bearer '+process.env.BENCH_KEY,'Content-Type':'application/json'},signal,body:JSON.stringify({model:r.model,messages,max_tokens:r.limit||1600,temperature:r.temperature??0.1})})
 if(!res.ok)throw Error('Local model rejected benchmark request.')
 return (await res.json()).choices[0].message.content
}
async function run(){
 const {value}=await deploymentSpec(project).workflow.execute(question,new Map(),{signal,generate,search:(q,s,f)=>paperSearch(q,f,s)}).next()
 if(!evidence||!value.answer.includes('## Sources')||calls<2)throw Error('Incomplete benchmark. Check index and model access.')
 process.stdout.write(JSON.stringify({question,answer:value.answer,evidence,calls}))
}
run()
