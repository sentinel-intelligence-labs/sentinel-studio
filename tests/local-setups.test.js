const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const os=require('node:os')
const path=require('node:path')

const folder=fs.mkdtempSync(path.join(os.tmpdir(),'studio-setups-'))
process.env.STUDIO_SETUPS_FILE=path.join(folder,'setups.json')
const local=require('../backend/local')
const gguf=require('../backend/gguf')
test.after(()=>fs.rmSync(folder,{recursive:true,force:true}))

// A small GGUF header: numbers, a string and a long string array that must be skipped.
function ggufFile(file,meta){
 const parts=[]
 const u32=n=>{const b=Buffer.alloc(4);b.writeUInt32LE(n);parts.push(b)}
 const u64=n=>{const b=Buffer.alloc(8);b.writeBigUInt64LE(BigInt(n));parts.push(b)}
 const str=t=>{const b=Buffer.from(t);u64(b.length);parts.push(b)}
 parts.push(Buffer.from('GGUF'));u32(3);u64(0);u64(Object.keys(meta).length+1)
 str('tokenizer.ggml.tokens');u32(9);u32(8);u64(3000);for(let i=0;i<3000;i++)str('token'+i)
 for(const [k,v] of Object.entries(meta)){
   str(k)
   if(typeof v==='string'){u32(8);str(v)}else{u32(4);u32(v)}
 }
 fs.writeFileSync(file,Buffer.concat(parts))
}
const sample={'general.architecture':'llama','general.name':'Tiny','llama.block_count':16,'llama.context_length':65536,
 'llama.embedding_length':2048,'llama.attention.head_count':32,'llama.attention.head_count_kv':8}

test('model files are read for layers, trained context and KV cache size',()=>{
 const file=path.join(folder,'tiny-Q4_K_M.gguf')
 ggufFile(file,sample)
 // 16 layers × 8 KV heads × (64 + 64) values × 2 bytes per token
 assert.deepEqual(gguf.describe(gguf.readMeta(file)),{arch:'llama',name:'Tiny',layers:16,trained:65536,kvPerToken:32768})
 fs.writeFileSync(path.join(folder,'bad.gguf'),'not a model')
 assert.throws(()=>gguf.readMeta(path.join(folder,'bad.gguf')),/\.gguf model file/)
})

test('setups are checked before they are saved',()=>{
 const base={name:'5090 · 9B · 32k',model:'Qwen/Qwen3.5-9B',device:'NVIDIA GeForce RTX 5090',context:32768,layers:'all',parallel:2}
 assert.equal(local.checkSetup(base).context,32768)
 assert.throws(()=>local.checkSetup({...base,name:' '}),/Name the setup/)
 assert.throws(()=>local.checkSetup({...base,model:'Someone/Else'}),/Choose a model/)
 assert.throws(()=>local.checkSetup({...base,context:1000}),/between 2,048/)
 // Qwen2.5 3B was trained on 32,768 tokens, so a longer context is refused.
 assert.throws(()=>local.checkSetup({...base,model:'Qwen/Qwen2.5-3B-Instruct',context:65536}),/32,768/)
 assert.throws(()=>local.checkSetup({...base,parallel:8}),/Parallel/)
 assert.throws(()=>local.checkSetup({...base,layers:-1}),/GPU layers/)
 assert.equal(local.checkSetup({...base,layers:'20'}).layers,20)
})

test('a saved setup decides how its model runs, for every agent on this computer',async()=>{
 const before=local.setupFor({id:'Qwen/Qwen3.5-9B',context:32768})
 assert.deepEqual([before.device,before.context,before.layers,before.parallel],['auto',32768,'auto',1])
 const result=await local.command('save-setup',{setup:{name:'Big context',model:'Qwen/Qwen3.5-9B',device:'cpu',context:65536,layers:'auto',parallel:1}})
 const saved=result.setups.find(s=>s.name==='Big context')
 assert.equal(result.use['Qwen/Qwen3.5-9B'],saved.id)
 assert.equal(JSON.parse(fs.readFileSync(process.env.STUDIO_SETUPS_FILE,'utf8')).setups[0].context,65536)
 assert.equal(local.setupFor({id:'Qwen/Qwen3.5-9B'}).context,65536)
 await assert.rejects(local.command('save-setup',{setup:{...saved,id:undefined}}),/already has this name/)
 await local.command('delete-setup',{setup:saved.id})
 assert.equal(local.setupFor({id:'Qwen/Qwen3.5-9B',context:32768}).context,32768)
})

test('setups become llama.cpp settings: device, GPU layers, context per request and parallel slots',()=>{
 const m={id:'Qwen/Qwen3.5-2B',thinks:true,files:[{name:'Qwen3.5-2B-Q4_K_M.gguf'}]}
 const gpu={id:'Vulkan1',name:'NVIDIA GeForce RTX 5090'}
 const arg=(list,flag)=>list[list.indexOf(flag)+1]
 const a=local.serverArgs(m,{context:32768,layers:'auto',parallel:2},gpu)
 assert.equal(arg(a,'--device'),'Vulkan1');assert.equal(arg(a,'-ngl'),'auto')
 assert.equal(arg(a,'-c'),'65536');assert.equal(arg(a,'-np'),'2');assert.equal(arg(a,'--reasoning'),'off')
 const cpu=local.serverArgs(m,{context:8192,layers:'all',parallel:1},null)
 assert.equal(arg(cpu,'--device'),'none');assert.equal(arg(cpu,'-ngl'),'0')
 assert.equal(arg(local.serverArgs(m,{context:8192,layers:30,parallel:1},gpu),'-ngl'),'30')
 // A setup that thinks before answering leaves reasoning on, and keeps the choice when saved.
 assert.ok(!local.serverArgs(m,{context:8192,layers:'all',parallel:1,thinking:true},gpu).includes('--reasoning'))
 assert.equal(local.checkSetup({name:'Thinks',model:'Qwen/Qwen3.5-2B',device:'auto',context:16384,layers:'all',parallel:1,thinking:true}).thinking,true)
 assert.equal(local.checkSetup({name:'Fast',model:'Qwen/Qwen3.5-2B',device:'auto',context:16384,layers:'all',parallel:1,thinking:'yes'}).thinking,undefined)
 const list=local.parseDevices('  Vulkan0: Intel(R) Arc(TM) 140T GPU (16GB) (18361 MiB, 17593 MiB free)\n  Vulkan1: NVIDIA GeForce RTX 5090 (32404 MiB, 31635 MiB free)')
 // A GPU is saved by name, so it is found again if Windows numbers the devices differently.
 assert.equal(local.resolveDevice('Intel(R) Arc(TM) 140T GPU (16GB)',list).device.id,'Vulkan0')
 assert.equal(local.resolveDevice('cpu',list).device,null)
 const missing=local.resolveDevice('NVIDIA GeForce RTX 4090',list)
 assert.equal(missing.device.id,'Vulkan1');assert.match(missing.note,/not found/)
})

test('speed options: 8-bit context memory when the context would not fit, and reusing text from the conversation',()=>{
  // 5 GB of weights and 128 KiB of KV cache per token, on a card with 12 GB free.
  const m={id:'Qwen/Qwen3.5-9B',thinks:true,files:[{name:'not-downloaded.gguf',size:5e9}],facts:{kvPerToken:131072}}
  const gpu={id:'Vulkan1',name:'NVIDIA GeForce RTX 4080 Laptop GPU',free:12e9}
  const has=(setup,device=gpu)=>local.serverArgs(m,{layers:'auto',parallel:1,...setup},device)
  assert.ok(!has({context:8192}).includes('-ctk'))
  const long=has({context:65536})
  assert.equal(long[long.indexOf('-ctk')+1],'q8_0');assert.equal(long[long.indexOf('-ctv')+1],'q8_0')
  // A setup can ask for either; the processor keeps full precision unless asked.
  assert.ok(!has({context:65536,kv:'f16'}).includes('-ctk'))
  assert.ok(has({context:8192,kv:'q8_0'}).includes('-ctk'))
  assert.ok(!has({context:65536},null).includes('-ctk'))
  // Two requests at once need twice the context memory.
  assert.ok(has({context:32768,parallel:2}).includes('-ctk'));assert.ok(!has({context:32768}).includes('-ctk'))
  const lookup=has({context:8192,lookup:true})
  assert.equal(lookup[lookup.indexOf('--spec-type')+1],'ngram-simple')
  assert.ok(!has({context:8192}).includes('--spec-type'))
  const base={name:'Fast rewrite',model:'Qwen/Qwen3.5-2B',device:'auto',context:16384,layers:'all',parallel:1}
  assert.deepEqual([local.checkSetup({...base,kv:'q8_0',lookup:true}).kv,local.checkSetup({...base,kv:'q8_0',lookup:true}).lookup],['q8_0',true])
  assert.equal(local.checkSetup({...base,kv:'auto'}).kv,undefined)
  assert.equal(local.checkSetup({...base,lookup:'yes'}).lookup,undefined)
  assert.throws(()=>local.checkSetup({...base,kv:'q4_0'}),/Context memory/)
})

test('your own GGUF file can be added and removed without deleting it',async()=>{
 const file=path.join(folder,'My Model-Q5_K_M.gguf')
 ggufFile(file,sample)
 await assert.rejects(local.command('add-model',{source:'model.gguf'}),/full path/)
 await assert.rejects(local.command('add-model',{source:path.join(folder,'missing.gguf')}),/No file/)
 const result=await local.command('add-model',{source:'"'+file+'"'})
 assert.equal(result.added,'local/My-Model-Q5_K_M')
 const m=result.models.find(x=>x.id===result.added)
 assert.deepEqual([m.custom,m.source,m.facts.trained,m.context],[true,'file',65536,8192])
 await assert.rejects(local.command('add-model',{source:file}),/already in your list/)
 await local.command('save-setup',{setup:{name:'Mine',model:m.id,device:'auto',context:4096,layers:'all',parallel:1}})
 const after=await local.command('remove-model',{model:m.id})
 assert.ok(!after.models.some(x=>x.id===m.id))
 assert.ok(!after.setups.some(s=>s.model===m.id))
 assert.ok(fs.existsSync(file))
 await assert.rejects(local.command('remove-model',{model:'owner/unknown'}),/Unknown model/)
})

test('a Hugging Face GGUF link is pinned to its commit, size and hash when added',async t=>{
 const sha='a'.repeat(40),oid='b'.repeat(64)
 const head=path.join(folder,'head.gguf');ggufFile(head,sample)
 const calls=[]
 t.mock.method(globalThis,'fetch',async(url,options)=>{
   calls.push(String(url))
   if(url.includes('/revision/'))return Response.json({sha})
   if(url.includes('/tree/'))return Response.json([{path:'Q4/tiny-00001-of-00002.gguf',size:5e9,lfs:{oid}},{path:'Q4/tiny-00002-of-00002.gguf',size:1e9,lfs:{oid}}])
   assert.equal(options.headers.Range,'bytes=0-25165823')
   return new Response(fs.readFileSync(head),{status:206})
 })
 await assert.rejects(local.command('add-model',{source:'https://example.com/model.gguf'}),/Hugging Face link/)
 const result=await local.command('add-model',{source:'https://huggingface.co/owner/tiny-GGUF/blob/main/Q4/tiny-00001-of-00002.gguf'})
 assert.equal(result.added,'owner/tiny')
 assert.match(calls[1],new RegExp('/tree/'+sha+'/Q4$'))
 const m=result.models.find(x=>x.id==='owner/tiny')
 assert.deepEqual([m.bytes,m.installed,m.facts.layers,m.source],[6e9,false,16,'hf'])
 const stored=JSON.parse(fs.readFileSync(process.env.STUDIO_SETUPS_FILE,'utf8')).models.find(x=>x.id==='owner/tiny')
 assert.equal(stored.files[1].url,'https://huggingface.co/owner/tiny-GGUF/resolve/'+sha+'/Q4/tiny-00002-of-00002.gguf')
 assert.equal(stored.files[0].hash,oid)
 assert.equal(stored.files[0].name,'hf--owner--tiny-GGUF--tiny-00001-of-00002.gguf')
 await local.command('remove-model',{model:'owner/tiny'})
})

test('sliding-window models count only their global layers in the KV cache',()=>{
 // Gemma 4 style: 6 layers, every third global with one KV head of 512; the sliding layers keep a fixed window.
 const meta={'general.architecture':'gemma4','gemma4.block_count':6,'gemma4.context_length':262144,'gemma4.attention.key_length':512,
   'gemma4.attention.head_count_kv':[8,8,1,8,8,1],'gemma4.attention.sliding_window_pattern':[true,true,false,true,true,false]}
 assert.equal(gguf.describe(meta).kvPerToken,2*1*(512+512)*2)
 delete meta['gemma4.attention.head_count_kv'];meta['gemma4.attention.head_count_kv']=2
 assert.equal(gguf.describe(meta).kvPerToken,2*2*(512+512)*2)
})

test('Studio recommends Gemma 4 wherever it fits, else the strongest model that fits the graphics card',()=>{
 const card=gb=>[{id:'Vulkan1',name:'NVIDIA GeForce RTX',total:gb*1073741824,free:gb*1073741824}]
 assert.equal(local.recommend(card(6)),'Qwen/Qwen3.5-2B')
 assert.equal(local.recommend(card(8)),'Qwen/Qwen3.5-9B')
 assert.equal(local.recommend(card(12)),'google/gemma-4-12B-it')
 assert.equal(local.recommend(card(24)),'google/gemma-4-12B-it')
 assert.equal(local.recommend(card(48)),'google/gemma-4-12B-it')
})
