const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs'),os=require('node:os'),path=require('node:path')
const {createAgentServer,speechSettings,speakableText,synthesizeSpeech}=require('../web/runtime/remote')
const {chatPage}=require('../web/runtime/chat-page')
const key='a'.repeat(40),admin='b'.repeat(40)

const project=(out={})=>({name:'Guide',nodes:[{id:'i',type:'input',name:'In'},{id:'a',type:'agent',name:'Guide'},{id:'k',type:'knowledge',name:'Notes',value:'The museum opens at 9.'},{id:'o',type:'output',name:'Out',...out}],edges:[['i','a'],['k','a'],['a','o']]})
function folder(p){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'speech-'))
  fs.mkdirSync(path.join(dir,'data'))
  fs.writeFileSync(path.join(dir,'chat.html'),chatPage('server','',p.name,[],['images'],{},speechSettings(p)))
  fs.writeFileSync(path.join(dir,'data','workflow.json'),JSON.stringify(p))
  return dir
}
async function start(t,dir,env={}){
  const server=createAgentServer({AGENT_TOKEN:key,DEPLOY_TOKEN:admin,...env},path.join(dir,'data'))
  await new Promise(r=>server.listen(0,'127.0.0.1',r))
  t.after(()=>server.close())
  const url='http://127.0.0.1:'+server.address().port
  const call=(route,body)=>fetch(url+route,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+key},body:JSON.stringify(body)})
  return {url,call}
}
const speakAttr=page=>page.match(/<body[^>]*data-speak="([^"]*)"/)?.[1]
// OpenAI speech answered here: the model list has two speech models; every speech request is recorded and gets a few
// MP3-like bytes.
function fakeOpenAI(t,reply=()=>new Response(Buffer.from('ID3fake-mp3'),{headers:{'Content-Type':'audio/mpeg'}})){
  const real=globalThis.fetch,sent=[]
  globalThis.fetch=async(url,init)=>{
    if(String(url)==='https://api.openai.com/v1/models')return new Response(JSON.stringify({data:[{id:'tts-1',created:100},{id:'gpt-6-mini-tts',created:300},{id:'gpt-6',created:400}]}))
    if(String(url).startsWith('https://api.openai.com/')){sent.push({url:String(url),init,body:JSON.parse(init.body)});return reply()}
    return real(url,init)
  }
  t.after(()=>{globalThis.fetch=real})
  return sent
}

test('speech settings come from the Chat output and fall back to safe values',()=>{
  assert.equal(speechSettings(project()),null)
  assert.equal(speechSettings(project({speak:'Loudly'})),null)
  assert.deepEqual(speechSettings(project({speak:'Device voice'})),{engine:'Device voice',auto:true})
  assert.deepEqual(speechSettings(project({speak:'OpenAI',speakAuto:false,voice:'nova',speechModel:' tts-1 '})),{engine:'OpenAI',auto:false,voice:'nova',model:'tts-1'})
  assert.deepEqual(speechSettings(project({speak:'OpenAI',voice:'robot',speechModel:'bad model; drop'})),{engine:'OpenAI',auto:true,voice:'coral',model:''})
})

test('spoken text leaves out Markdown, code, links, tables and sources',()=>{
  const said=speakableText('## Opening hours\n\nThe **museum** opens at `9` [1]. See [the site](https://example.com/a_(b)) or https://example.com.\n\n- Monday: closed\n- Tuesday: open\n\n| Day | Hours |\n|---|---|\n| Sat | 10-5 |\n\n```js\nconsole.log(1)\n```\n\nSources:\n1. https://example.com')
  assert.equal(said,'Opening hours.\nThe museum opens at 9. See the site or\nMonday: closed\nTuesday: open\nDay, Hours\nSat, 10-5')
  const long=('This sentence is about the museum. ').repeat(200)
  const cut=speakableText(long)
  assert.ok(cut.length<=4000&&cut.endsWith('.'))
  assert.equal(speakableText(''),'')
})

test('OpenAI speech sends the voice and model and explains failures',async t=>{
  const sent=fakeOpenAI(t)
  const audio=await synthesizeSpeech('Hello there.',{engine:'OpenAI',voice:'nova',model:'tts-1'},{OPENAI_API_KEY:'sk-test'})
  assert.equal(audio.toString(),'ID3fake-mp3')
  assert.equal(sent[0].url,'https://api.openai.com/v1/audio/speech')
  assert.equal(sent[0].init.headers.Authorization,'Bearer sk-test')
  assert.deepEqual(sent[0].body,{model:'tts-1',voice:'nova',input:'Hello there.',response_format:'mp3'})
  await assert.rejects(synthesizeSpeech('Hi',{engine:'OpenAI',voice:'nova',model:'tts-1'},{}),/Add an OpenAI key/)
  await assert.rejects(synthesizeSpeech('Hi',{engine:'Device voice'},{OPENAI_API_KEY:'sk-test'}),/device/)
  await assert.rejects(synthesizeSpeech('x'.repeat(5000),{engine:'OpenAI',voice:'nova',model:'tts-1'},{OPENAI_API_KEY:'sk-test'}),/4,096/)
})

test('a deployed agent reads answers aloud within its spending limit',async t=>{
  const p=project({speak:'OpenAI',voice:'sage'}),dir=folder(p)
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:5}))
  assert.throws(()=>createAgentServer({AGENT_TOKEN:key},path.join(dir,'data')),/OPENAI_API_KEY/)
  const sent=fakeOpenAI(t)
  assert.throws(()=>createAgentServer({AGENT_TOKEN:key,OPENAI_API_KEY:'sk-test',DAILY_BUDGET_USD:'0.001'},path.join(dir,'data')),/SPEECH_PRICE/)
  const {url,call}=await start(t,dir,{OPENAI_API_KEY:'sk-test',DAILY_BUDGET_USD:'0.001',SPEECH_PRICE:'15'})
  const page=await (await fetch(url+'/')).text()
  assert.equal(speakAttr(page),'{&quot;engine&quot;:&quot;server&quot;,&quot;auto&quot;:true}')
  assert.ok(page.includes('function speakableText'))
  const res=await call('/speak',{text:'The museum opens at 9.'})
  assert.equal(res.status,200)
  assert.equal(res.headers.get('content-type'),'audio/mpeg')
  assert.equal(Buffer.from(await res.arrayBuffer()).toString(),'ID3fake-mp3')
  assert.equal(sent[0].body.voice,'sage')
  // No speech model set: the newest one the key lists.
  assert.equal(sent[0].body.model,'gpt-6-mini-tts')
  const spend=JSON.parse(fs.readFileSync(path.join(dir,'data','spending.json'),'utf8'))
  assert.ok(Math.abs(spend.total-22*15e-6)<1e-9)
  // 0.001 US dollars buys about 66 characters, so a longer answer is refused before OpenAI is asked.
  assert.equal((await call('/speak',{text:'x'.repeat(100)})).status,429)
  assert.equal(sent.length,1)
  assert.equal((await call('/speak',{text:''})).status,400)
  assert.equal((await fetch(url+'/speak',{method:'POST',headers:{'Content-Type':'application/json'},body:'{"text":"hi"}'})).status,401)
})

test('speech follows the live workflow and needs OpenAI to be chosen',async t=>{
  const dir=folder(project({speak:'Device voice',speakAuto:false}))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:5}))
  const sent=fakeOpenAI(t)
  const {url,call}=await start(t,dir,{OPENAI_API_KEY:'sk-test'})
  assert.equal(speakAttr(await (await fetch(url+'/')).text()),'{&quot;engine&quot;:&quot;device&quot;,&quot;auto&quot;:false}')
  assert.equal((await call('/speak',{text:'Hello.'})).status,404)
  assert.equal(sent.length,0)
  const {version}=await (await fetch(url+'/admin/workflow',{headers:{Authorization:'Bearer '+admin}})).json()
  const replaced=await fetch(url+'/admin/workflow',{method:'PUT',headers:{'Content-Type':'application/json',Authorization:'Bearer '+admin,'If-Match':version},body:JSON.stringify(project())})
  assert.equal(replaced.status,200)
  assert.equal(speakAttr(await (await fetch(url+'/')).text()),'')
})

test('a chat page without speech has no read-aloud settings',()=>{
  assert.equal(speakAttr(chatPage('server','','Guide',[],['images'],{})),'')
  assert.equal(speakAttr(chatPage('local','','Guide',[],['images'],{},{engine:'OpenAI',auto:false})),'{&quot;engine&quot;:&quot;server&quot;,&quot;auto&quot;:false}')
})
