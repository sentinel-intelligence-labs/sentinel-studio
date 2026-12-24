const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),http=require('node:http')
const {keyStore}=require('../backend/keys')
const {connections,customServers}=require('../backend/connections')
const {customModel,customEndpoint,contextTokens}=require('../web/runtime/providers')
const {createAgent,deploymentSpec}=require('../web/runtime/remote')

// A small OpenAI-compatible server on this computer: it lists one model and answers every chat with the
// model ID it was asked for, so the tests can check which model and key reached it.
function fakeServer(t,key){
 const seen=[]
 const server=http.createServer((req,res)=>{
   let body='';req.on('data',c=>body+=c);req.on('end',()=>{
     seen.push({url:req.url,auth:req.headers.authorization,body:body&&JSON.parse(body)})
     if(key&&req.headers.authorization!=='Bearer '+key){res.writeHead(401,{'Content-Type':'application/json'});return res.end('{"error":{"message":"bad key"}}')}
     res.writeHead(200,{'Content-Type':'application/json'})
     if(req.url.endsWith('/models'))return res.end(JSON.stringify({data:[{id:'llama3.2:latest'}]}))
     const {model}=JSON.parse(body)
     res.end(JSON.stringify({choices:[{message:{role:'assistant',content:'Hello from '+model}}],usage:{prompt_tokens:5,completion_tokens:3}}))
   })
 })
 return new Promise(resolve=>server.listen(0,'127.0.0.1',()=>{t.after(()=>server.close());resolve({base:'http://127.0.0.1:'+server.address().port+'/v1',seen})}))
}
const project=model=>({name:'Custom',nodes:[{id:'1',type:'input',name:'Chat input',x:0,y:0},{id:'2',type:'agent',name:'Helper',role:'Helper',model,x:200,y:0},{id:'3',type:'output',name:'Chat output',x:400,y:0}],edges:[['1','2'],['2','3']]})

test('custom model values name an endpoint and a model, which may itself contain colons and slashes',()=>{
 assert.deepEqual(customModel('OLLAMA:llama3.2:latest'),{name:'OLLAMA',model:'llama3.2:latest'})
 assert.deepEqual(customModel('VLLM:Qwen/Qwen3-8B'),{name:'VLLM',model:'Qwen/Qwen3-8B'})
 assert.equal(customModel('ollama:llama3'),null)
 assert.equal(customModel('OLLAMA:'),null)
 assert.equal(contextTokens('Custom'),32000)
})

test('the endpoint address comes from CUSTOM_NAME_URL and only https or this computer is allowed',()=>{
 const local=customEndpoint({CUSTOM_OLLAMA_URL:'http://127.0.0.1:11434/v1/'},'OLLAMA:llama3.2:latest')
 assert.equal(local.url,'http://127.0.0.1:11434/v1/chat/completions')
 assert.equal(local.model,'llama3.2:latest')
 assert.ok(!local.key)
 const azure=customEndpoint({CUSTOM_AZURE_URL:'https://example.openai.azure.com/openai/v1/chat/completions',CUSTOM_AZURE_KEY:'k'},'AZURE:gpt-4.1')
 assert.equal(azure.url,'https://example.openai.azure.com/openai/v1/chat/completions')
 assert.equal(azure.key,'k')
 assert.throws(()=>customEndpoint({},'OLLAMA:x'),/CUSTOM_OLLAMA_URL/)
 assert.throws(()=>customEndpoint({CUSTOM_LAN_URL:'http://192.168.1.5:8000/v1'},'LAN:x'),/HTTPS|https/)
 assert.throws(()=>customEndpoint({CUSTOM_X_URL:'http://127.0.0.1:1/v1'},'bad'),/./)
})

test('Studio saves custom endpoints in Keys & connections and passes them to runs as settings',async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'studio-custom-'))
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
 const keys=keyStore(dir,'win32',async(mode,values)=>values)
 const c=connections(dir,keys,{CUSTOM_GATEWAY_URL:'https://llm.example.com/v1'})
 await c.change({action:'model-save',name:'ollama',url:'http://127.0.0.1:11434/v1'})
 await c.change({action:'model-save',name:'GROQ',url:'https://api.groq.com/openai/v1',key:'gsk-secret'})
 await assert.rejects(c.change({action:'model-save',name:'LAN',url:'http://10.0.0.5/v1'}),/HTTPS/)
 await assert.rejects(c.change({action:'model-save',name:'BAD',url:'not a url'}),/address/)
 const env=c.env()
 assert.equal(env.CUSTOM_OLLAMA_URL,'http://127.0.0.1:11434/v1')
 assert.equal(env.CUSTOM_OLLAMA_KEY,undefined)
 assert.equal(env.CUSTOM_GROQ_KEY,'gsk-secret')
 const summary=c.summary()
 assert.deepEqual(summary.models.map(m=>[m.name,m.key]),[['OLLAMA',false],['GROQ',true]])
 assert.deepEqual(summary.serverModels,['GATEWAY'])
 assert.ok(!JSON.stringify(summary).includes('gsk-secret'))
 // A saved key stays until it is replaced or cleared; forgetting the endpoint removes both.
 await c.change({action:'model-save',name:'GROQ',url:'https://api.groq.com/openai/v1'})
 assert.equal(c.env().CUSTOM_GROQ_KEY,'gsk-secret')
 await c.change({action:'model-save',name:'GROQ',url:'https://api.groq.com/openai/v1',key:null})
 assert.equal(c.env().CUSTOM_GROQ_KEY,undefined)
 await c.change({action:'model-forget',name:'OLLAMA'})
 assert.equal(connections(dir,keys,{}).env().CUSTOM_OLLAMA_URL,undefined)
 assert.deepEqual(customServers({CUSTOM_A_URL:'x',CUSTOM_A_KEY:'y',OTHER:'z'}),['A'])
})

test('a deployed agent on a custom endpoint needs its address, sends the key and the plain model ID',async t=>{
 const {base,seen}=await fakeServer(t,'s3cret')
 const p=project('custom:LOCAL:llama3.2:latest')
 assert.ok(deploymentSpec(p).requirements.includes('CUSTOM_LOCAL_URL'))
 const agent=createAgent(p,{CUSTOM_LOCAL_URL:base,CUSTOM_LOCAL_KEY:'s3cret'})
 const reply=await agent.chat('Hi')
 assert.match(reply.answer,/Hello from llama3\.2:latest/)
 const call=seen.find(s=>s.url==='/v1/chat/completions')
 assert.equal(call.auth,'Bearer s3cret')
 assert.equal(call.body.model,'llama3.2:latest')
 await assert.rejects(createAgent(p,{CUSTOM_LOCAL_URL:base,CUSTOM_LOCAL_KEY:'wrong'}).chat('Hi'),e=>e.status===401)
 await assert.rejects(async()=>createAgent(p,{}).chat('Hi'),/CUSTOM_LOCAL_URL/)
})

test('a custom endpoint without a key sends no Authorization header',async t=>{
 const {base,seen}=await fakeServer(t)
 const reply=await createAgent(project('custom:OLLAMA:llama3.2:latest'),{CUSTOM_OLLAMA_URL:base}).chat('Hi')
 assert.match(reply.answer,/Hello from/)
 assert.equal(seen.find(s=>s.url==='/v1/chat/completions').auth,undefined)
})
