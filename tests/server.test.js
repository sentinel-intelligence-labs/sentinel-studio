// Studio picks its data folder when loaded; tests never use the real one.
const studioData=require('node:fs').mkdtempSync(require('node:path').join(require('node:os').tmpdir(),'studio-test-'))
process.env.STUDIO_DATA=studioData
process.on('exit',()=>require('node:fs').rmSync(studioData,{recursive:true,force:true}))
const test=require('node:test')
const assert=require('node:assert/strict')
const {Readable}=require('node:stream')
const handle=require('../server')
const local=require('../backend/local')

const host='127.0.0.1:'+(process.env.PORT||4180)
test('on-device requests never call a hosted provider or forward keys',async t=>{
  const remote=t.mock.method(globalThis,'fetch',async()=>{throw Error()})
  const inference=t.mock.method(local,'generate',async()=>({answer:'Generated locally',device:'GPU'}))
  const result=await request('On device')
  assert.equal(result.data.answer,'Generated locally')
  assert.equal(remote.mock.callCount(),0)
  const [model,messages]=inference.mock.calls[0].arguments
  assert.equal(model,'example-model')
  assert.match(messages.at(-1).content,/Text.*Hello/s)
  assert.ok(!JSON.stringify(messages).includes('dummy-value'))
})
test('unknown local model IDs cannot initiate downloads',async()=>{
  await assert.rejects(local.command('prepare',{model:'unknown'}),/Add unknown in Models → Local models/)
})
async function request(provider, origin='http://'+host){
  const payload={provider,model:'example-model',instructions:'Write a summary',input:'Hello',key:'dummy-value',history:[['one','two']],passages:'Text'}
  const req=Object.assign(Readable.from([JSON.stringify(payload)]),{
    method:'POST',url:'/generate',headers:{host,origin,'content-type':'application/json'}
  })
  const result={}
  await handle(req,{
    writeHead(status){result.status=status},
    end(body){result.data=JSON.parse(body)},
    on(){}
  })
  return result
}
for(const [provider,domain] of [['OpenAI','api.openai.com'],['Hugging Face','router.huggingface.co']]){
  test(provider+' chat adapter',async t=>{
    const mock=t.mock.method(globalThis,'fetch',async()=>Response.json({choices:[{message:{content:'Reply'}}]}))
    assert.deepEqual(await request(provider),{status:200,data:{answer:'Reply'}})
    const [url,options]=mock.mock.calls[0].arguments
    assert.equal(url,'https://'+domain+'/v1/chat/completions')
    assert.equal(options.headers.Authorization,'Bearer dummy-value')
    assert.equal(options.redirect,'error')
    const data=JSON.parse(options.body)
    assert.equal(data.model,'example-model')
    assert.equal(data.messages.length,4)
    assert.match(data.messages.at(-1).content,/Hello.*Text/s)
    assert.ok(!options.body.includes('dummy-value'))
  })
}
test('reject unsupported destinations and cross-origin requests before fetching',async t=>{
  const mock=t.mock.method(globalThis,'fetch',async()=>{throw Error()})
  assert.equal((await request('unknown')).status,400)
  assert.equal((await request('OpenAI','https://example.org')).status,403)
  assert.equal(mock.mock.callCount(),0)
})
test('public catalog only lists live models and sends no credentials',async t=>{
  const mock=t.mock.method(globalThis,'fetch',async()=>Response.json({data:[
    {id:'unavailable',providers:[]},
    {id:'offline',providers:[{status:'offline'}]},
    {id:'live',providers:[{status:'live'}]}
  ]}))
  let body
  await handle({headers:{host},method:'GET',url:'/hf-models'},{
    setHeader(){},writeHead(){},end(data){body=JSON.parse(data)}
  })
  assert.deepEqual(body.models,['live'])
  const [url,opts]=mock.mock.calls[0].arguments
  assert.equal(url,'https://router.huggingface.co/v1/models')
  assert.equal(opts.headers,undefined)
})
for(const [status,reason,expected] of [
  [400,'Model is not supported by any provider','unavailable'],
  [400,'Maximum context length exceeded','Shorten'],
  [401,'Invalid token','Authentication failed'],
  [403,'Permission denied','Inference Providers'],
  [402,'Payment required','credits'],
  [429,'Rate limited','limit reached']
]){
  test('Hugging Face '+status+' reports '+expected,async t=>{
    t.mock.method(globalThis,'fetch',async()=>Response.json({error:{message:reason+' private-data'}},{status}))
    const {data}=await request('Hugging Face')
    assert.ok(data.error.includes(expected))
    assert.ok(!data.error.includes('private-data'))
  })
}


test('the local model runs on a dedicated GPU before built-in graphics, and on the one with most free memory',()=>{
 const list=(...rows)=>'Available devices:\n'+rows.map((r,i)=>'  Vulkan'+i+': '+r).join('\n')
 // An RTX 5090 added to a laptop is listed after the processor's Intel Arc graphics.
 assert.equal(local.pickDevice(list('Intel(R) Arc(TM) 140T GPU (16GB) (18361 MiB, 17593 MiB free)','NVIDIA GeForce RTX 5090 (32404 MiB, 31635 MiB free)')).name,'NVIDIA GeForce RTX 5090')
 assert.equal(local.pickDevice(list('NVIDIA RTX PRO 500 Blackwell Generation Laptop GPU (6113 MiB, 5900 MiB free)','NVIDIA GeForce RTX 5090 (32404 MiB, 31635 MiB free)')).id,'Vulkan1')
 assert.equal(local.pickDevice(list('Intel(R) Arc(TM) 140T GPU (16GB) (18361 MiB, 17593 MiB free)')).id,'Vulkan0')
 assert.equal(local.pickDevice(list('Microsoft Basic Render Driver (512 MiB)')).id,'Vulkan0')
 assert.equal(local.pickDevice('Available devices:\n'),null)
})
// A fake request and response for the handler, with the body as given and the reply collected.
async function raw(method,url,body){
  const req=Object.assign(Readable.from(body==null?[]:[body]),{method,url,headers:{host,origin:'http://'+host,'content-type':'application/json'},socket:{remoteAddress:'127.0.0.1',localPort:4180}})
  const result={}
  await handle(req,{
    headersSent:false,
    writeHead(status){result.status=status;this.headersSent=true},
    setHeader(){},
    end(text){result.data=text?JSON.parse(text):null},
    on(){}
  })
  return result
}
test('every route rejects a body that is not a JSON object before doing anything',async()=>{
  // The routes table in server.js, read from its source so a new route is covered too.
  const source=require('node:fs').readFileSync(require.resolve('../server'),'utf8')
  const table=source.match(/const settingsRoutes=\{([^}]*)\}[\s\S]*?const routes=\{\.\.\.settingsRoutes,([^}]*)\}/)
  const urls=[...(table[1]+','+table[2]).matchAll(/'(\/[a-z-]+)':/g)].map(m=>m[1])
  assert.ok(urls.length>20)
  for(const url of urls)for(const body of ['','null','[]','"text"','{not json'])assert.equal((await raw('POST',url,body)).status,400,url+' '+body)
})
test('an unexpected error in a request is answered with 500 and never left as an unhandled rejection',async t=>{
  const security=require('../backend/security')
  t.mock.method(security,'webFile',()=>{throw Error('broken')})
  const quiet=t.mock.method(console,'error',()=>{})
  let unhandled=0;const count=()=>unhandled++
  process.on('unhandledRejection',count)
  try{
    const result=await raw('GET','/style.css')
    await new Promise(r=>setImmediate(r))
    assert.equal(result.status,500)
    assert.match(result.data.error,/could not finish/)
    assert.equal(unhandled,0)
    assert.match(quiet.mock.calls[0].arguments[0],/broken/)
  }finally{process.off('unhandledRejection',count)}
})
