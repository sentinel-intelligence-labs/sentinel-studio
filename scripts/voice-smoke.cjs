// Live voice on a deployed agent's chat page, in Chrome with a pretend microphone that plays a WAV file (quiet, then
// a tone, then quiet) and a pretend whisper.cpp server. The page should hear the tone as speech, send it, read the
// answer aloud and listen again; speaking over the answer stops it.
const {chromium}=require('playwright')
const assert=require('node:assert/strict')
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),http=require('node:http')
const remote=require('../web/runtime/remote')

function wav(file){
 const rate=16000,parts=[[1.5,0],[1.4,0.35],[4,0]],samples=[]
 for(const [seconds,level] of parts)for(let i=0;i<seconds*rate;i++)samples.push(level?Math.sin(i*2*Math.PI*220/rate)*level*(0.6+0.4*Math.sin(i*2*Math.PI*3/rate)):(Math.random()-0.5)*0.002)
 const data=Buffer.alloc(samples.length*2)
 samples.forEach((s,i)=>data.writeInt16LE(Math.round(Math.max(-1,Math.min(1,s))*32767),i*2))
 const head=Buffer.alloc(44)
 head.write('RIFF',0);head.writeUInt32LE(36+data.length,4);head.write('WAVE',8);head.write('fmt ',12);head.writeUInt32LE(16,16);head.writeUInt16LE(1,20);head.writeUInt16LE(1,22)
 head.writeUInt32LE(rate,24);head.writeUInt32LE(rate*2,28);head.writeUInt16LE(2,32);head.writeUInt16LE(16,34);head.write('data',36);head.writeUInt32LE(data.length,40)
 fs.writeFileSync(file,Buffer.concat([head,data]))
}
async function main(){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'voice-smoke-'))
 let whisper,server,browser
 try{
   wav(path.join(dir,'speech.wav'))
   let heard=0
   whisper=http.createServer((req,res)=>{req.resume();req.on('end',()=>{heard++;res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({text:'What is on today'}))})})
   await new Promise(r=>whisper.listen(0,'127.0.0.1',r))
   const project={name:'Voice',nodes:[{id:'i',type:'input',name:'In',accepts:['audio']},{id:'f',type:'function',name:'Echo',steps:[{op:'Template',a:'You said: {{input}}'}]},{id:'o',type:'output',name:'Out'}],edges:[['i','f'],['f','o']]}
   const spec=remote.deploymentSpec(project),data=path.join(dir,'data')
   fs.mkdirSync(data);fs.writeFileSync(path.join(data,'workflow.json'),JSON.stringify(spec.project))
   fs.writeFileSync(path.join(dir,'chat.html'),require('../web/runtime/chat-page').chatPage('server',undefined,'Voice',[],['audio']))
   const token='t'.repeat(40)
   server=remote.createAgentServer({AGENT_TOKEN:token,LOG_REQUESTS:'0',LOCAL_TRANSCRIBE_URL:'http://127.0.0.1:'+whisper.address().port+'/inference'},data)
   await new Promise(r=>server.listen(0,'127.0.0.1',r))
   browser=await chromium.launch({channel:'chrome',args:['--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream','--use-file-for-fake-audio-capture='+path.join(dir,'speech.wav')]})
   const context=await browser.newContext({permissions:['microphone']})
   // Reading aloud is recorded instead of played, and takes a second.
   await context.addInitScript(()=>{
     window.spoken=[]
     const synth={speaking:false,cancel(){window.cancelled=(window.cancelled||0)+1;clearTimeout(synth.t)},speak(u){window.spoken.push(u.text);synth.t=setTimeout(()=>u.onend&&u.onend(),1000)},getVoices:()=>[]}
     Object.defineProperty(window,'speechSynthesis',{value:synth})
   })
   const p=await context.newPage()
   const errors=[];p.on('pageerror',e=>errors.push(e.message))
   p.setDefaultTimeout(20000)
   await p.goto('http://127.0.0.1:'+server.address().port+'/')
   await p.fill('#token',token)
   await p.waitForSelector('#talk:not([hidden])')
   await p.click('#talk')
   await p.waitForSelector('#talk[aria-pressed="true"]')
   await p.waitForFunction(()=>document.getElementById('status').textContent.startsWith('Listening'))
   // The tone is heard as speech; after the pause it is sent, answered and read aloud.
   await p.waitForFunction(()=>window.spoken.length>0,null,{timeout:30000})
   assert.match(await p.evaluate(()=>window.spoken[0]),/You said: .*What is on today/)
   assert.ok(heard>=1)
   await p.waitForFunction(()=>document.getElementById('status').textContent.startsWith('Listening'),null,{timeout:10000})
   await p.click('#talk')
   await p.waitForSelector('#talk[aria-pressed="false"]')
   console.log('Live voice passed')
   // A video, recorded here from a moving picture and a tone, becomes a contact sheet of its frames and its sound.
   await p.evaluate(()=>setAccepts(['images','audio']))
   assert.match(await p.getAttribute('#files','accept'),/video\/\*/)
   await p.evaluate(async()=>{
     const canvas=document.createElement('canvas');canvas.width=320;canvas.height=180
     const g=canvas.getContext('2d'),audio=new AudioContext(),tone=audio.createOscillator(),out=audio.createMediaStreamDestination()
     tone.connect(out);tone.start()
     const stream=new MediaStream([...canvas.captureStream(30).getVideoTracks(),...out.stream.getAudioTracks()])
     const recorder=new MediaRecorder(stream,{mimeType:'video/webm'}),chunks=[]
     recorder.ondataavailable=e=>chunks.push(e.data)
     const began=performance.now(),paint=()=>{const t=performance.now()-began;g.fillStyle='hsl('+(t/10%360)+',80%,50%)';g.fillRect(0,0,320,180);if(t<2500)requestAnimationFrame(paint)}
     paint();recorder.start()
     await new Promise(r=>setTimeout(r,2500));await new Promise(r=>{recorder.onstop=r;recorder.stop()})
     tone.stop();audio.close()
     await addFiles([new File(chunks,'Clip.webm',{type:'video/webm'})])
   })
   await p.waitForFunction(()=>attachments.length===2,null,{timeout:20000})
   const parts=await p.evaluate(()=>attachments.map(a=>({name:a.name,type:a.type,size:a.size})))
   assert.equal(parts[0].type,'image/jpeg');assert.match(parts[0].name,/^Clip · frames 0:00–0:02\.jpg$/);assert.ok(parts[0].size>2000)
   assert.deepEqual([parts[1].type,parts[1].name],['audio/wav','Clip · sound.wav'])
   const sheet=await p.evaluate(()=>new Promise(ok=>{const i=new Image();i.onload=()=>ok([i.width,i.height]);i.src='data:image/jpeg;base64,'+attachments[0].data}))
   assert.deepEqual(sheet,[960,540])
   assert.deepEqual(errors,[])
   console.log('Video attachment passed')
 }finally{
   await browser?.close();server?.close();whisper?.close()
   fs.rmSync(dir,{recursive:true,force:true,maxRetries:5})
 }
}
main().catch(e=>{console.error(e);process.exitCode=1})
