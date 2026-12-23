const test=require('node:test')
const assert=require('node:assert/strict')
const {imageMaker,generateImage,deploymentSpec}=require('../web/runtime/remote')
const {runAutonomous}=require('../web/runtime/autonomy')

const png=Buffer.from('89504e470d0a1a0a0000000d49484452','hex').toString('base64')
const flow=(output,mode='Autonomous')=>({name:'Poster',nodes:[{id:'i',type:'input'},{id:'a',type:'agent',name:'Designer',model:'claude:claude-sonnet-5-5',toolMode:mode},{id:'o',type:'output',...output}],edges:[['i','a'],['a','o']]})

test('images are created only when the Chat output returns them and an agent works autonomously',()=>{
  assert.equal(imageMaker(flow({})),null)
  assert.equal(imageMaker(flow({returns:['text','files']})),null)
  assert.equal(imageMaker(flow({returns:['text','images']},'Automatic')),null)
  assert.deepEqual(imageMaker(flow({returns:['text','images']})),{engine:'Z-Image Turbo',model:'Z-Image Turbo'})
  assert.deepEqual(imageMaker(flow({returns:['images'],draw:'OpenAI'})),{engine:'OpenAI',model:'gpt-image-2'})
  assert.deepEqual(imageMaker(flow({returns:['images'],draw:'Gemini',drawModel:' gemini-nano-banana-3 '})),{engine:'Gemini',model:'gemini-nano-banana-3'})
  // A model ID is a name, never a path or address.
  assert.equal(imageMaker(flow({returns:['images'],draw:'OpenAI',drawModel:'../x?y'})).model,'gpt-image-2')
})

test('deployments name what image creation needs and keep the choice',()=>{
  assert.ok(deploymentSpec(flow({returns:['text','images']})).requirements.includes('LOCAL_IMAGE_URL'))
  const cloud=deploymentSpec(flow({returns:['text','images'],draw:'Gemini',drawModel:'gemini-3-pro-image'}))
  assert.ok(cloud.requirements.includes('GEMINI_API_KEY'))
  const out=cloud.project.nodes.find(n=>n.type==='output')
  assert.deepEqual([out.returns,out.draw,out.drawModel],[['text','images'],'Gemini','gemini-3-pro-image'])
  assert.ok(!deploymentSpec(flow({})).requirements.some(k=>/IMAGE/.test(k)))
})

test('one prompt becomes one image with OpenAI, Gemini or a stable-diffusion.cpp server',async t=>{
  const real=global.fetch,calls=[]
  t.after(()=>{global.fetch=real})
  global.fetch=async(url,init)=>{
    calls.push({url:String(url),headers:init.headers,body:JSON.parse(init.body)})
    if(/googleapis/.test(url))return new Response(JSON.stringify({candidates:[{content:{parts:[{text:'Here it is'},{inlineData:{mimeType:'image/png',data:png}}]}}]}),{status:200})
    return new Response(JSON.stringify({data:[{b64_json:png}],output_format:'png'}),{status:200})
  }
  const local=await generateImage({prompt:'A red bicycle',shape:'landscape'},{engine:'Z-Image Turbo'},{imageUrl:async()=>'http://127.0.0.1:9/'})
  assert.deepEqual(local,{data:png,type:'image/png'})
  assert.equal(calls.at(-1).url,'http://127.0.0.1:9/v1/images/generations')
  assert.equal(calls.at(-1).body.size,'1216x832')
  assert.match(calls.at(-1).body.prompt,/^A red bicycle <sd_cpp_extra_args>\{"sample_params":\{"sample_steps":8/)
  await generateImage({prompt:'A red bicycle'},{engine:'Z-Image Turbo'},{LOCAL_IMAGE_URL:'http://10.0.0.7:8368',LOCAL_IMAGE_TOKEN:'t'})
  assert.equal(calls.at(-1).url,'http://10.0.0.7:8368/v1/images/generations')
  assert.equal(calls.at(-1).headers.Authorization,'Bearer t')
  await generateImage({prompt:'A red bicycle',shape:'portrait'},{engine:'OpenAI',model:'gpt-image-2'},{OPENAI_API_KEY:'sk-test'})
  assert.equal(calls.at(-1).url,'https://api.openai.com/v1/images/generations')
  assert.deepEqual([calls.at(-1).body.model,calls.at(-1).body.size,calls.at(-1).body.prompt],['gpt-image-2','1024x1536','A red bicycle'])
  const g=await generateImage({prompt:'A red bicycle'},{engine:'Gemini',model:'gemini-3.1-flash-image'},{GEMINI_API_KEY:'g'})
  assert.equal(g.type,'image/png')
  assert.match(calls.at(-1).url,/models\/gemini-3\.1-flash-image:generateContent$/)
  assert.equal(calls.at(-1).headers['x-goog-api-key'],'g')
  assert.deepEqual(calls.at(-1).body.generationConfig,{responseModalities:['IMAGE'],imageConfig:{aspectRatio:'1:1'}})
  await assert.rejects(generateImage({prompt:'x'},{engine:'OpenAI',model:'gpt-image-2'},{}),/OpenAI key/)
  await assert.rejects(generateImage({prompt:'x'},{engine:'Z-Image Turbo'},{}),/LOCAL_IMAGE_URL/)
  await assert.rejects(generateImage({prompt:' '},{engine:'Z-Image Turbo'},{}),/Describe the image/)
  global.fetch=async()=>new Response(JSON.stringify({error:{message:'Your request was rejected by the safety system.'}}),{status:400})
  await assert.rejects(generateImage({prompt:'x'},{engine:'OpenAI',model:'gpt-image-2'},{OPENAI_API_KEY:'k'}),/Image creation failed: Your request was rejected/)
})

test('the agent creates an image with a tool; it is saved under images/ and shared with the answer',async()=>{
  const store=new Map(),files={list:()=>[...store].map(([name,data])=>({name,size:data.length})),read:name=>({name,data:store.get(name)}),write:(name,data)=>{store.set(name,data);return {name,size:data.length}}}
  const replies=[
    {text:'',calls:[{id:'1',name:'generate_image',input:{prompt:'A poster of Oslo at dusk with the words "Visit Oslo"',shape:'portrait',name:'Oslo Poster!'}}]},
    {text:'',calls:[{id:'2',name:'generate_image',input:{prompt:'Another version',shape:'square',name:'oslo-poster'}}]},
    {text:'Here are two posters.',calls:[]}]
  const seen=[],asked=[]
  const turn=async r=>{seen.push(r.tools.map(t=>t.name));return replies.shift()}
  const result=await runAutonomous({task:'Make a poster',turn,caps:{files,share:false,fileUrl:n=>'/files/'+'a'.repeat(32)+'/'+n,draw:async req=>{asked.push(req);return {data:png,type:'image/png'}}}})
  assert.ok(seen[0].includes('generate_image'))
  assert.ok(!seen[0].includes('share_file'))
  assert.deepEqual(asked.map(a=>a.shape),['portrait','square'])
  assert.deepEqual([...store.keys()],['images/oslo-poster.png','images/oslo-poster-2.png'])
  assert.deepEqual(result.files.map(f=>f.name),['images/oslo-poster.png','images/oslo-poster-2.png'])
  // Without the setting there is no tool.
  const plain=[];await runAutonomous({task:'x',turn:async r=>{plain.push(r.tools.map(t=>t.name));return {text:'ok',calls:[]}},caps:{files}})
  assert.ok(!plain[0].includes('generate_image'))
})

test('a text-only chat still shows the images the agent created, and nothing else it shared',async()=>{
  const createWorkflow=require('../web/runtime/engine')
  const graph=flow({returns:['text','images']})
  let job
  const hooks={signal:new AbortController().signal,generate:async()=>({text:'',calls:[]}),
    autonomous:async(n,j)=>{job=j;return {answer:'Done.\n\nDownload · images/poster.png → /files/'+'b'.repeat(32)+'/images/poster.png\nDownload · notes.txt → /files/'+'b'.repeat(32)+'/notes.txt'}}}
  const it=createWorkflow(graph).execute('Make a poster',new Map(),hooks);let r;while(!(r=await it.next()).done);
  assert.deepEqual(job.draw,{engine:'Z-Image Turbo',model:'Z-Image Turbo'})
  assert.equal(job.share,false)
  assert.equal(r.value.answer,'Done.\n\nDownload · images/poster.png → /files/'+'b'.repeat(32)+'/images/poster.png')
})
