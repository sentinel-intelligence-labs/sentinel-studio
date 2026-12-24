const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs'),os=require('node:os'),path=require('node:path')
const {acceptedInputs,attachmentKind,checkAttachments,transcribeAudio,withTranscripts,deploymentSpec,createAgentServer}=require('../web/runtime/remote')

// A tiny WAV, as the chat page sends a voice message.
const voice={name:'Voice message 101500.wav',type:'audio/wav',data:Buffer.from('RIFF....WAVEfmt ').toString('base64')}
const flow=(input,model='claude:claude-sonnet-5-5')=>({name:'Voice',nodes:[{id:'i',type:'input',...input},{id:'a',type:'agent',name:'Helper',model},{id:'o',type:'output'}],edges:[['i','a'],['a','o']]})

test('audio is a kind of input of its own, accepted only when ticked',()=>{
  assert.equal(attachmentKind('audio/wav'),'audio')
  assert.equal(attachmentKind('audio/webm;codecs=opus'),'audio')
  assert.equal(attachmentKind('audio/mpeg'),'audio')
  // Projects from before the setting, and inputs without audio, refuse it.
  assert.deepEqual(acceptedInputs(flow({})),['images','pdf'])
  assert.throws(()=>checkAttachments([voice],flow({})),/doesn't accept audio/)
  assert.deepEqual(acceptedInputs(flow({accepts:['audio']})),['audio'])
  assert.equal(checkAttachments([voice],flow({accepts:['audio']})).length,1)
  // Up to three, 20 MB in all.
  assert.throws(()=>checkAttachments([voice,voice,voice,voice],flow({accepts:['audio']})),/up to three audio/)
  assert.throws(()=>checkAttachments([{...voice,data:'A'.repeat(28e6)}],flow({accepts:['audio']})),/20 MB/)
})

test('a lone voice message is the message; otherwise transcripts follow the text',()=>{
  assert.equal(withTranscripts('',[{name:'Voice message.wav',text:'What is the weather in Oslo?'}]),'What is the weather in Oslo?')
  assert.equal(withTranscripts('Summarise this call',[{name:'call.wav',text:'Hello, it is Anna.'}]),'Summarise this call\n\nTranscript of call.wav:\nHello, it is Anna.')
  assert.equal(withTranscripts(' Hi ',undefined),'Hi')
})

test('audio is transcribed by a whisper.cpp server or by OpenAI, and silence is refused',async t=>{
  const real=global.fetch,calls=[]
  t.after(()=>{global.fetch=real})
  let reply={text:' Hello.\n How are you?\n'}
  global.fetch=async(url,init)=>{calls.push({url:String(url),init,form:Object.fromEntries([...init.body.entries()].map(([k,v])=>[k,typeof v==='string'?v:v.type]))});return new Response(JSON.stringify(reply),{status:200})}
  const local=flow({accepts:['audio'],transcribe:'Whisper base'})
  // Desktop Studio starts its own Whisper; a package names its server.
  let asked
  assert.deepEqual(await transcribeAudio([voice],local,{speechUrl:async id=>{asked=id;return 'http://127.0.0.1:9/inference'}}),[{name:voice.name,text:'Hello. How are you?'}])
  assert.equal(asked,'Whisper base')
  assert.equal(calls.at(-1).url,'http://127.0.0.1:9/inference')
  assert.deepEqual(calls.at(-1).form,{file:'audio/wav',response_format:'json'})
  await transcribeAudio([voice],local,{LOCAL_TRANSCRIBE_URL:'http://10.0.0.5:8090/inference'})
  assert.equal(calls.at(-1).url,'http://10.0.0.5:8090/inference')
  await assert.rejects(transcribeAudio([voice],local,{}),/LOCAL_TRANSCRIBE_URL/)
  const cloud=flow({accepts:['audio'],transcribe:'OpenAI'})
  await transcribeAudio([voice],cloud,{OPENAI_API_KEY:'sk-test'})
  assert.equal(calls.at(-1).url,'https://api.openai.com/v1/audio/transcriptions')
  assert.equal(calls.at(-1).form.model,'gpt-transcribe')
  assert.equal(calls.at(-1).init.headers.Authorization,'Bearer sk-test')
  await assert.rejects(transcribeAudio([voice],cloud,{}),/OpenAI key/)
  reply={text:'  '}
  await assert.rejects(transcribeAudio([voice],local,{LOCAL_TRANSCRIBE_URL:'http://x/inference'}),/No speech was heard/)
})

test('deployments list what transcription needs and keep the choice',()=>{
  const local=deploymentSpec(flow({accepts:['audio']}))
  assert.ok(local.requirements.includes('LOCAL_TRANSCRIBE_URL'))
  const cloud=deploymentSpec(flow({accepts:['audio','images'],transcribe:'OpenAI'}))
  assert.ok(cloud.requirements.includes('OPENAI_API_KEY'))
  assert.equal(cloud.project.nodes.find(n=>n.type==='input').transcribe,'OpenAI')
  assert.ok(!deploymentSpec(flow({})).requirements.some(k=>/TRANSCRIBE/.test(k)))
})

test('a deployed agent hears a voice message, answers it, and says what it heard',async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'agent-'))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  fs.mkdirSync(path.join(dir,'data'))
  fs.writeFileSync(path.join(dir,'chat.html'),'<p>chat</p>')
  fs.writeFileSync(path.join(dir,'data','workflow.json'),JSON.stringify(flow({accepts:['audio']})))
  const key='a'.repeat(40)
  const server=createAgentServer({AGENT_TOKEN:key,ANTHROPIC_API_KEY:'k',LOCAL_TRANSCRIBE_URL:'http://whisper.test/inference'},path.join(dir,'data'))
  await new Promise(r=>server.listen(0,'127.0.0.1',r))
  t.after(()=>server.close())
  const url='http://127.0.0.1:'+server.address().port+'/chat'
  const real=global.fetch,sent=[]
  global.fetch=async(target,init)=>{
    if(String(target).startsWith('http://127.0.0.1'))return real(target,init)
    if(String(target)==='http://whisper.test/inference')return new Response(JSON.stringify({text:' What is two plus two?'}),{status:200})
    sent.push(JSON.parse(init.body))
    return new Response(JSON.stringify({content:[{type:'text',text:'Four.'}],usage:{input_tokens:5,output_tokens:2}}),{status:200,headers:{'Content-Type':'application/json'}})
  }
  t.after(()=>{global.fetch=real})
  const post=body=>real(url,{method:'POST',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify(body)})
  const res=await post({message:'',attachments:[voice]})
  const data=await res.json()
  assert.equal(res.status,200,JSON.stringify(data))
  assert.equal(data.answer,'Four.')
  assert.deepEqual(data.heard,[{name:voice.name,text:'What is two plus two?'}])
  assert.match(JSON.stringify(sent.at(-1).messages.at(-1)),/What is two plus two\?/)
  // The audio itself never reaches the model.
  assert.doesNotMatch(JSON.stringify(sent.at(-1)),/UklGR/)
  // Without audio, an empty message is still refused.
  assert.equal((await post({message:''})).status,400)
})

test('Whisper on this computer: two pinned models, installed on request, never started unless installed',async()=>{
  const {spawnSync}=require('node:child_process')
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'speech-'))
  const script=`const s=require(${JSON.stringify(path.join(__dirname,'..','backend','speech.js'))});(async()=>{const st=s.status();let err='';try{await s.url('Whisper small')}catch(e){err=e.message}let bad='';try{await s.url('large')}catch(e){bad=e.message}console.log(JSON.stringify({st,err,bad}))})()`
  const out=spawnSync(process.execPath,['-e',script],{env:{...process.env,STUDIO_LOCAL_FOLDER:dir},encoding:'utf8'})
  fs.rmSync(dir,{recursive:true,force:true})
  const {st,err,bad}=JSON.parse(out.stdout)
  assert.deepEqual(st.models.map(m=>m.id),['Whisper small','Whisper base'])
  assert.ok(st.models.every(m=>!m.installed&&m.bytes>50e6&&m.remaining>=m.bytes))
  assert.match(err,/not installed/)
  assert.match(bad,/Choose Whisper small/)
  const {speech}=require('../backend/local-models.json')
  for(const f of [...Object.values(speech.runtimes),...speech.models.map(m=>m.file)])assert.match(f.hash,/^[0-9a-f]{64}$/)
})
