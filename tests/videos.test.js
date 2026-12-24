const test=require('node:test')
const assert=require('node:assert/strict')
const {videoMaker,generateVideo,newestVideoModel,deploymentSpec}=require('../web/runtime/remote')
const {runAutonomous}=require('../web/runtime/autonomy')

const mp4=Buffer.from('000000186674797069736f6d','hex')
const flow=(output,mode='Autonomous')=>({name:'Teaser',nodes:[{id:'i',type:'input'},{id:'a',type:'agent',name:'Director',model:'claude:claude-sonnet-5-5',toolMode:mode},{id:'o',type:'output',...output}],edges:[['i','a'],['a','o']]})

test('videos are created only when the Chat output returns them and an agent works autonomously',()=>{
  assert.equal(videoMaker(flow({returns:['text','images']})),null)
  assert.equal(videoMaker(flow({returns:['text','videos']},'Automatic')),null)
  assert.deepEqual(videoMaker(flow({returns:['text','videos']})),{engine:'OpenAI',model:''})
  assert.deepEqual(videoMaker(flow({returns:['videos'],film:'Gemini',filmModel:' veo-3.1-generate-preview '})),{engine:'Gemini',model:'veo-3.1-generate-preview'})
  assert.equal(videoMaker(flow({returns:['videos'],filmModel:'../x'})).model,'')
})

test('deployments name the key video creation needs and keep the choice',()=>{
  const spec=deploymentSpec(flow({returns:['text','videos'],film:'Gemini',filmModel:'veo-3.1-generate-preview'}))
  assert.ok(spec.requirements.includes('GEMINI_API_KEY'))
  const out=spec.project.nodes.find(n=>n.type==='output')
  assert.deepEqual([out.returns,out.film,out.filmModel],[['text','videos'],'Gemini','veo-3.1-generate-preview'])
  assert.ok(deploymentSpec(flow({returns:['text','videos']})).requirements.includes('OPENAI_API_KEY'))
})

test('the newest video model is the one the key lists',async t=>{
  const real=global.fetch
  t.after(()=>{global.fetch=real})
  global.fetch=async url=>/googleapis/.test(url)
    ?new Response(JSON.stringify({models:[{name:'models/veo-3.0-generate-001',supportedGenerationMethods:['predictLongRunning']},{name:'models/veo-3.1-generate-preview',supportedGenerationMethods:['predictLongRunning']},{name:'models/gemini-3-pro',supportedGenerationMethods:['generateContent']}]}))
    :new Response(JSON.stringify({data:[{id:'sora-2',created:100},{id:'sora-3',created:200},{id:'gpt-6',created:300}]}))
  assert.equal(await newestVideoModel('Gemini',{GEMINI_API_KEY:'g-list'}),'veo-3.1-generate-preview')
  assert.equal(await newestVideoModel('OpenAI',{OPENAI_API_KEY:'o-list'}),'sora-3')
  global.fetch=async()=>new Response(JSON.stringify({data:[{id:'gpt-6'}]}))
  await assert.rejects(newestVideoModel('OpenAI',{OPENAI_API_KEY:'o-none'}),/no video model/)
})

test('one prompt becomes one video with OpenAI or Gemini, waiting until it is ready',async t=>{
  const real=global.fetch,calls=[]
  t.after(()=>{global.fetch=real})
  let polls=0
  global.fetch=async(url,init={})=>{
    url=String(url);calls.push({url,method:init.method||'GET',headers:init.headers,body:init.body&&JSON.parse(init.body)})
    if(url.endsWith('/content')||url.includes('files/clip'))return new Response(mp4)
    if(url==='https://api.openai.com/v1/videos')return new Response(JSON.stringify({id:'video_1',status:'queued'}))
    if(url.includes('/v1/videos/'))return new Response(JSON.stringify({id:'video_1',status:++polls<2?'in_progress':'completed',progress:50}))
    if(url.endsWith(':predictLongRunning'))return new Response(JSON.stringify({name:'operations/op1'}))
    if(url.endsWith('operations/op1'))return new Response(JSON.stringify(++polls<4?{name:'operations/op1'}:{name:'operations/op1',done:true,response:{generateVideoResponse:{generatedSamples:[{video:{uri:'https://generativelanguage.googleapis.com/v1beta/files/clip:download?alt=media'}}]}}}))
    return new Response('{}',{status:404})
  }
  const steps=[]
  const o=await generateVideo({prompt:'A paper boat on a rainy street',shape:'portrait',seconds:12},{engine:'OpenAI',model:'sora-2'},{OPENAI_API_KEY:'sk-test'},undefined,{wait:1,progress:s=>steps.push(s)})
  assert.deepEqual([o.type,o.model,o.data.equals(mp4)],['video/mp4','sora-2',true])
  assert.deepEqual(calls[0].body,{model:'sora-2',prompt:'A paper boat on a rainy street',size:'720x1280',seconds:'12'})
  assert.equal(calls[0].headers.Authorization,'Bearer sk-test')
  assert.ok(steps.length>=1)
  calls.length=0
  const g=await generateVideo({prompt:'A paper boat'},{engine:'Gemini',model:'veo-3.1-generate-preview'},{GEMINI_API_KEY:'g'},undefined,{wait:1})
  assert.equal(g.model,'veo-3.1-generate-preview')
  assert.match(calls[0].url,/models\/veo-3\.1-generate-preview:predictLongRunning$/)
  assert.deepEqual(calls[0].body.parameters,{aspectRatio:'16:9',durationSeconds:8})
  assert.equal(calls.at(-1).headers['x-goog-api-key'],'g')
  await assert.rejects(generateVideo({prompt:'x'},{engine:'OpenAI',model:'sora-2'},{}),/OpenAI key/)
  await assert.rejects(generateVideo({prompt:' '},{engine:'OpenAI',model:'sora-2'},{OPENAI_API_KEY:'k'}),/Describe the video/)
  global.fetch=async()=>new Response(JSON.stringify({error:{message:'This request was blocked by moderation.'}}),{status:400})
  await assert.rejects(generateVideo({prompt:'x'},{engine:'OpenAI',model:'sora-2'},{OPENAI_API_KEY:'k'}),/Video creation failed: This request was blocked/)
  // Stopping the run stops the wait.
  global.fetch=async url=>new Response(JSON.stringify(String(url).endsWith('/videos')?{id:'v',status:'queued'}:{id:'v',status:'in_progress'}))
  const stop=new AbortController();setTimeout(()=>stop.abort(Error('Stopped')),30)
  await assert.rejects(generateVideo({prompt:'x'},{engine:'OpenAI',model:'sora-2'},{OPENAI_API_KEY:'k'},stop.signal,{wait:1000}),/Stopped/)
})

test('the agent creates a video with a tool; it is saved under videos/ and shared with the answer',async()=>{
  const store=new Map(),files={list:()=>[...store].map(([name,data])=>({name,size:data.length})),read:name=>({name,data:store.get(name)}),write:(name,data)=>{store.set(name,data);return {name,size:data.length}}}
  const replies=[
    {text:'',calls:[{id:'1',name:'generate_video',input:{prompt:'A paper boat sails down a rainy street, slow tracking shot',shape:'landscape',seconds:8,name:'Paper Boat!'}}]},
    {text:'Here is the video.',calls:[]}]
  const seen=[],asked=[]
  const result=await runAutonomous({task:'Make a teaser',turn:async r=>{seen.push(r.tools.map(t=>t.name));return replies.shift()},
    caps:{files,share:false,fileUrl:n=>'/files/'+'a'.repeat(32)+'/'+n,film:async req=>{asked.push(req);return {data:mp4,type:'video/mp4',model:'sora-2'}}}})
  assert.ok(seen[0].includes('generate_video'))
  assert.deepEqual(asked,[{prompt:'A paper boat sails down a rainy street, slow tracking shot',shape:'landscape',seconds:8}])
  assert.deepEqual([...store.keys()],['videos/paper-boat.mp4'])
  assert.deepEqual(result.files.map(f=>f.name),['videos/paper-boat.mp4'])
  const plain=[];await runAutonomous({task:'x',turn:async r=>{plain.push(r.tools.map(t=>t.name));return {text:'ok',calls:[]}},caps:{files}})
  assert.ok(!plain[0].includes('generate_video'))
})

test('a text-only chat still shows the videos the agent created',async()=>{
  const createWorkflow=require('../web/runtime/engine')
  let job
  const hooks={signal:new AbortController().signal,generate:async()=>({text:'',calls:[]}),
    autonomous:async(n,j)=>{job=j;return {answer:'Done.\n\nDownload · videos/teaser.mp4 → /files/'+'b'.repeat(32)+'/videos/teaser.mp4\nDownload · notes.txt → /files/'+'b'.repeat(32)+'/notes.txt'}}}
  const it=createWorkflow(flow({returns:['text','videos'],film:'Gemini'})).execute('Make a teaser',new Map(),hooks);let r;while(!(r=await it.next()).done);
  assert.deepEqual(job.film,{engine:'Gemini',model:''})
  assert.equal(r.value.answer,'Done.\n\nDownload · videos/teaser.mp4 → /files/'+'b'.repeat(32)+'/videos/teaser.mp4')
})

test('a key’s model list shows what it can make besides chat, chosen the way creating them chooses',()=>{
  const {keyAbilities}=require('../web/runtime/remote')
  assert.deepEqual(keyAbilities('OpenAI',[{id:'gpt-6'},{id:'gpt-image-2'},{id:'dall-e-3'},{id:'sora-2'},{id:'gpt-4o-mini-tts'},{id:'whisper-1'}]),
    {images:['gpt-image-2','dall-e-3'],video:['sora-2'],speech:['gpt-4o-mini-tts']})
  assert.deepEqual(keyAbilities('OpenAI',[{id:'gpt-6'}]),{images:[],video:[],speech:[]})
  // Gemini lists Veo only for projects that can use it, and video needs the long-running method video creation calls.
  assert.deepEqual(keyAbilities('Gemini',[
    {name:'models/gemini-4-flash',supportedGenerationMethods:['generateContent']},
    {name:'models/gemini-3.1-flash-image',supportedGenerationMethods:['generateContent']},
    {name:'models/veo-3.1-generate-preview',supportedGenerationMethods:['predictLongRunning']},
    {name:'models/veo-listed-only',supportedGenerationMethods:[]},
    {name:'models/gemini-3-flash-tts',supportedGenerationMethods:['generateContent']}]),
    {images:['gemini-3.1-flash-image'],video:['veo-3.1-generate-preview'],speech:['gemini-3-flash-tts']})
  assert.deepEqual(keyAbilities('Gemini',undefined),{images:[],video:[],speech:[]})
})
