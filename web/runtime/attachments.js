// What a chat may attach and how it reaches the model: accepted inputs, file text, audio transcripts, images for
// the provider, and images the agents create.
// In the browser and in a deployed agent the runtime files share one scope; in Node each loads what it uses.
if(typeof markupTools!=='function')var markupTools=require('./security').markupTools
// Streams a run to a chat page as JSON lines: progress for the status line; act lines for the step list (a block
// starting, each thing it does, and how it ended); step lines for autonomous agents; then the result, written by the caller.
// owner is who may answer the Allow or Deny questions for commands the agent wants to run.
// A message may be audio alone: it becomes the message once transcribed.
function hasAudio(data){return Array.isArray(data?.attachments)&&data.attachments.some(a=>attachmentKind(String(a?.type||''))==='audio')}
// Images and PDF files attached to a chat message, for models that can read them: up to four, 10 MB in all.
// What a workflow's Chat input takes besides text: images, PDF files, and other files such as CSV or Excel for agents
// that work autonomously (they find them in data/). Projects from before the setting take images and PDF files, and
// files when an agent works autonomously. The same rule holds in Studio's test panel and in every deployment.
// Audio (voice messages and audio files) is only accepted when ticked; it becomes text before the run (transcribeAudio).
function acceptedInputs(project){
 const nodes=project?.nodes||[],input=nodes.find(n=>n.type==='input')
 // Workflows saved before the choice existed accept files only with an autonomous agent.
 const autonomous=nodes.some(n=>n.type==='agent'&&n.toolMode==='Autonomous')
 const list=Array.isArray(input?.accepts)?input.accepts:autonomous?['images','pdf','files']:['images','pdf']
 return ['images','pdf','files','audio'].filter(k=>list.includes(k))
}
// How a workflow's agents create images, when its Chat output returns them and an agent works autonomously:
// {engine:'Z-Image Turbo'|'OpenAI'|'Gemini', model} or null. The cloud model can be changed, as names move quickly.
function imageMaker(project){
 const nodes=project?.nodes||[],out=nodes.find(n=>n.type==='output')
 if(!Array.isArray(out?.returns)||!out.returns.includes('images')||!nodes.some(n=>n.type==='agent'&&n.toolMode==='Autonomous'))return null
 const engine=['Z-Image Turbo','OpenAI','Gemini'].includes(out.draw)?out.draw:'Z-Image Turbo'
 const model=engine==='Z-Image Turbo'?engine:typeof out.drawModel==='string'&&/^[\w.:-]{1,80}$/.test(out.drawModel.trim())?out.drawModel.trim():engine==='OpenAI'?'gpt-image-2':'gemini-3.1-flash-image'
 return {engine,model}
}
// One image from a text prompt: {data (base64), type}. shape is square, landscape or portrait. OpenAI and a
// stable-diffusion.cpp server share the OpenAI image format; Gemini returns the image as a part of its reply.
// env.imageUrl is desktop Studio's own Z-Image server; a package uses LOCAL_IMAGE_URL, that server's base address.
async function generateImage({prompt,shape='square'},draw,env,signal){
 prompt=String(prompt||'').trim().slice(0,4000)
 if(!prompt)throw Error('Describe the image to create.')
 const sizes={square:['1024x1024','1:1'],landscape:['1536x1024','3:2'],portrait:['1024x1536','2:3']},[size,ratio]=sizes[shape]||sizes.square
 let res,data
 if(draw.engine==='Gemini'){
   if(!env.GEMINI_API_KEY)throw Error('Add a Gemini key to create images, or choose another engine in the Chat output settings.')
   res=await fetch('https://generativelanguage.googleapis.com/v1beta/models/'+encodeURIComponent(draw.model)+':generateContent',{method:'POST',redirect:'error',signal,headers:{'Content-Type':'application/json','x-goog-api-key':env.GEMINI_API_KEY},
     body:JSON.stringify({contents:[{role:'user',parts:[{text:prompt}]}],generationConfig:{responseModalities:['IMAGE'],imageConfig:{aspectRatio:ratio}}})})
   data=await res.json().catch(()=>({}))
   const part=data?.candidates?.[0]?.content?.parts?.find(p=>p.inlineData?.data)
   if(res.ok&&part)return {data:part.inlineData.data,type:part.inlineData.mimeType||'image/png'}
 }else{
   let url,headers={'Content-Type':'application/json'},body={prompt,n:1,size}
   if(draw.engine==='OpenAI'){
     if(!env.OPENAI_API_KEY)throw Error('Add an OpenAI key to create images, or choose another engine in the Chat output settings.')
     url='https://api.openai.com/v1/images/generations';headers.Authorization='Bearer '+env.OPENAI_API_KEY;body.model=draw.model
   }else{
     const base=typeof env.imageUrl==='function'?await env.imageUrl(signal):env.LOCAL_IMAGE_URL
     if(!base)throw Error('Set LOCAL_IMAGE_URL to a stable-diffusion.cpp server to create images.')
     url=String(base).replace(/\/+$/,'')+'/v1/images/generations'
     if(env.LOCAL_IMAGE_TOKEN)headers.Authorization='Bearer '+env.LOCAL_IMAGE_TOKEN
     // Z-Image Turbo makes a good image in 8 steps without guidance; smaller sizes keep it quick on a laptop.
     body.size={square:'1024x1024',landscape:'1216x832',portrait:'832x1216'}[shape]||'1024x1024'
     body.prompt=prompt+' <sd_cpp_extra_args>{"sample_params":{"sample_steps":8,"guidance":{"txt_cfg":1}}}</sd_cpp_extra_args>'
     body.output_format='png'
   }
   res=await fetch(url,{method:'POST',headers,body:JSON.stringify(body),signal})
   data=await res.json().catch(()=>({}))
   if(res.ok&&data?.data?.[0]?.b64_json)return {data:data.data[0].b64_json,type:'image/'+(data.output_format||'png')}
 }
 const reason=data?.error?.message||data?.error
 throw Error('Image creation failed'+(typeof reason==='string'?': '+reason.slice(0,300):' (HTTP '+res.status+')')+'.')
}
// Videos the agents create, when the Chat output returns them: OpenAI (Sora) or Google (Veo). Without a model set,
// the newest video model the key can use is picked when the first video is made.
function videoMaker(project){
 const nodes=project?.nodes||[],out=nodes.find(n=>n.type==='output')
 if(!Array.isArray(out?.returns)||!out.returns.includes('videos')||!nodes.some(n=>n.type==='agent'&&n.toolMode==='Autonomous'))return null
 const engine=out.film==='Gemini'?'Gemini':'OpenAI'
 const model=typeof out.filmModel==='string'&&/^[\w.:-]{1,80}$/.test(out.filmModel.trim())?out.filmModel.trim():''
 return {engine,model}
}
// The newest video model a key can use, from the provider's own list.
const newestVideo=new Map()
async function newestVideoModel(engine,env,signal){
 const key=engine==='Gemini'?env.GEMINI_API_KEY:env.OPENAI_API_KEY
 if(newestVideo.has(engine+key))return newestVideo.get(engine+key)
 let ids=[]
 if(engine==='Gemini'){
   const r=await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000',{headers:{'x-goog-api-key':key},redirect:'error',signal})
   const data=await r.json().catch(()=>({}))
   if(!r.ok)throw Error('Could not list the Gemini video models (HTTP '+r.status+').')
   ids=(data.models||[]).filter(m=>/veo/i.test(m.name)&&(m.supportedGenerationMethods||[]).includes('predictLongRunning')).map(m=>({id:m.name.replace(/^models\//,''),rank:m.name}))
 }else{
   const r=await fetch('https://api.openai.com/v1/models',{headers:{Authorization:'Bearer '+key},signal})
   const data=await r.json().catch(()=>({}))
   if(!r.ok)throw Error('Could not list the OpenAI video models (HTTP '+r.status+').')
   ids=(data.data||[]).filter(m=>/^sora/i.test(m.id)).map(m=>({id:m.id,rank:String(m.created||0).padStart(12,'0')+m.id}))
 }
 // Highest version first; a dated or numbered name sorts after an older one.
 const pick=ids.sort((a,b)=>b.rank.localeCompare(a.rank,undefined,{numeric:true}))[0]?.id
 if(!pick)throw Error('This '+engine+' key has no video model. Set one under Create videos with, or check the key.')
 newestVideo.set(engine+key,pick)
 return pick
}
// What a key can make besides chat, from the models it lists, chosen as image, video and speech creation choose:
// {images:[ids], video:[ids], speech:[ids]}. list is OpenAI's /v1/models data or Gemini's v1beta models.
function keyAbilities(provider,list){
 const out={images:[],video:[],speech:[]}
 for(const m of Array.isArray(list)?list:[]){
   const id=String(m?.id||m?.name||'').replace(/^models\//,''),methods=m?.supportedGenerationMethods||[]
   if(!/^[\w./:-]{1,150}$/.test(id))continue
   if(provider==='OpenAI'){
     if(/^(gpt-image|dall-e)/.test(id))out.images.push(id)
     if(/^sora/.test(id))out.video.push(id)
     if(/tts/.test(id))out.speech.push(id)
   }else if(provider==='Gemini'){
     if(/veo/i.test(id)&&methods.includes('predictLongRunning'))out.video.push(id)
     if(/image/i.test(id)&&methods.includes('generateContent')||/imagen/i.test(id)&&methods.includes('predict'))out.images.push(id)
     if(/tts/i.test(id))out.speech.push(id)
   }
 }
 return out
}
// One video from a text prompt: {data (Buffer), type, model}. Both providers make it in the background; this waits,
// checking every few seconds, for up to ten minutes. shape is landscape or portrait; seconds is 4, 8 or 12.
async function generateVideo({prompt,shape='landscape',seconds=8},film,env,signal,{wait=5000,progress=()=>{}}={}){
 prompt=String(prompt||'').trim().slice(0,4000)
 if(!prompt)throw Error('Describe the video to create.')
 const key=film.engine==='Gemini'?env.GEMINI_API_KEY:env.OPENAI_API_KEY
 if(!key)throw Error('Add '+(film.engine==='Gemini'?'a Gemini':'an OpenAI')+' key to create videos, or choose another engine in the Chat output settings.')
 const model=film.model||await newestVideoModel(film.engine,env,signal)
 const portrait=shape==='portrait',length=[4,8,12].includes(Number(seconds))?Number(seconds):8
 const until=Date.now()+600000,pause=()=>new Promise((ok,no)=>{const t=setTimeout(ok,wait);signal?.addEventListener('abort',()=>{clearTimeout(t);no(signal.reason||Error('Stopped'))},{once:true})})
 const fail=(res,data)=>{const reason=data?.error?.message||data?.error;throw Error('Video creation failed'+(typeof reason==='string'?': '+reason.slice(0,300):' (HTTP '+res.status+')')+'.')}
 if(film.engine==='Gemini'){
   const head={'Content-Type':'application/json','x-goog-api-key':key}
   let res=await fetch('https://generativelanguage.googleapis.com/v1beta/models/'+encodeURIComponent(model)+':predictLongRunning',{method:'POST',redirect:'error',signal,headers:head,
     // Veo makes 4, 6 or 8 seconds; a longer request gets its longest.
     body:JSON.stringify({instances:[{prompt}],parameters:{aspectRatio:portrait?'9:16':'16:9',durationSeconds:Math.min(8,length)}})})
   let op=await res.json().catch(()=>({}))
   if(!res.ok||!op.name)fail(res,op)
   while(!op.done){
     if(Date.now()>until)throw Error('The video was not ready after ten minutes.')
     await pause();progress('Making the video')
     res=await fetch('https://generativelanguage.googleapis.com/v1beta/'+op.name,{headers:head,redirect:'error',signal})
     op=await res.json().catch(()=>({}))
     if(!res.ok)fail(res,op)
   }
   if(op.error)fail(res,op)
   const uri=op.response?.generateVideoResponse?.generatedSamples?.[0]?.video?.uri
   if(!/^https:\/\/generativelanguage\.googleapis\.com\//.test(uri||''))throw Error('Video creation failed: Gemini returned no video. The prompt may have been declined.')
   // The key goes along only while the download stays at Google: fetch would send this header to any address it is sent to.
   let file,at=new URL(uri)
   for(let hop=0;hop<6;hop++){
     file=await fetch(at.href,{headers:at.protocol==='https:'&&at.hostname.endsWith('.googleapis.com')?{'x-goog-api-key':key}:{},redirect:'manual',signal})
     const next=file.status>=300&&file.status<400&&file.headers.get('location')
     if(!next)break
     await file.body?.cancel();at=new URL(next,at)
     if(at.protocol!=='https:')throw Error('The video could not be downloaded.')
   }
   if(!file.ok)throw Error('The video could not be downloaded (HTTP '+file.status+').')
   return {data:Buffer.from(await file.arrayBuffer()),type:'video/mp4',model}
 }
 const head={Authorization:'Bearer '+key}
 let res=await fetch('https://api.openai.com/v1/videos',{method:'POST',signal,headers:{...head,'Content-Type':'application/json'},body:JSON.stringify({model,prompt,size:portrait?'720x1280':'1280x720',seconds:String(length)})})
 let job=await res.json().catch(()=>({}))
 if(!res.ok||!job.id)fail(res,job)
 while(job.status!=='completed'){
   if(job.status==='failed')fail(res,job)
   if(Date.now()>until)throw Error('The video was not ready after ten minutes.')
   await pause();progress('Making the video'+(job.progress?' · '+job.progress+'%':''))
   res=await fetch('https://api.openai.com/v1/videos/'+encodeURIComponent(job.id),{headers:head,signal})
   job=await res.json().catch(()=>({}))
   if(!res.ok)fail(res,job)
 }
 const file=await fetch('https://api.openai.com/v1/videos/'+encodeURIComponent(job.id)+'/content',{headers:head,signal})
 if(!file.ok)throw Error('The video could not be downloaded (HTTP '+file.status+').')
 return {data:Buffer.from(await file.arrayBuffer()),type:'video/mp4',model}
}
function attachmentKind(type){return /^image\/(png|jpeg|webp|gif)$/.test(type)?'images':type==='application/pdf'?'pdf':/^audio\/[\w.+-]+(;.*)?$/.test(type)?'audio':'files'}
// How audio becomes text: Whisper on this computer (or the package's whisper.cpp server), or OpenAI.
// Spoken answers, set on the Chat output: the device's own voices in the chat page, or OpenAI speech made on the
// server. auto speaks the answer to a voice message without a click. Null when answers are not spoken.
const openaiVoices=['alloy','ash','ballad','coral','echo','fable','nova','onyx','sage','shimmer','verse']
function speechSettings(project){
 const out=(project?.nodes||[]).find(n=>n.type==='output')
 if(!['Device voice','OpenAI'].includes(out?.speak))return null
 return {engine:out.speak,auto:out.speakAuto!==false,
   ...(out.speak==='OpenAI'?{voice:openaiVoices.includes(out.voice)?out.voice:'coral',model:typeof out.speechModel==='string'&&/^[\w.:-]{1,80}$/.test(out.speechModel.trim())?out.speechModel.trim():''}:{})}
}
// The part of an answer worth hearing: no Markdown marks, code, link addresses, tables' rules or source lists, and at
// most about 4,000 characters, ending at a sentence.
function speakableText(text){
 let s=String(text||'').replace(/\r/g,'')
 s=s.split(/\n\s*(?:#{1,6}\s*)?\**(?:Evidence|Sources|References)\**:?\s*\n/i)[0]
 s=s.replace(/```[\s\S]*?(```|$)/g,' ').replace(/`([^`]*)`/g,'$1')
 s=s.replace(/!\[[^\]]*\]\([^)]*\)/g,' ').replace(/\[([^\]]+)\]\((?:[^)(]|\([^)]*\))*\)/g,'$1').replace(/\[\d+(?:,\s*\d+)*\]/g,'').replace(/https?:\/\/\S+/g,' ')
 s=s.replace(/^\s*\|?\s*:?-{2,}.*$/gm,'').replace(/[ \t]*\|[ \t]*/g,', ').replace(/^[ \t]*,[ \t]*|[ \t]*,[ \t]*$/gm,'')
 s=s.replace(/^\s{0,3}#{1,6}\s+(.+)$/gm,'$1.').replace(/^\s*>\s?/gm,'').replace(/^\s*(?:[-*+]|\d+[.)])\s+/gm,'').replace(/(\*\*|__|\*|_|~~)(?=\S)([\s\S]*?\S)\1/g,'$2')
 s=s.replace(/<[^>]+>/g,' ').replace(/[ \t]+/g,' ').replace(/ +([.,;:!?])/g,'$1').replace(/[ \t]+$/gm,'').replace(/\n\s*\n+/g,'\n').trim()
 if(s.length<=4000)return s
 const cut=s.slice(0,4000),end=Math.max(cut.lastIndexOf('. '),cut.lastIndexOf('.\n'),cut.lastIndexOf('? '),cut.lastIndexOf('! '))
 return end>2000?cut.slice(0,end+1):cut
}
// The newest speech model an OpenAI key lists, when the Chat output names none.
const newestSpeech=new Map()
async function newestSpeechModel(env,signal){
 const key=env.OPENAI_API_KEY
 if(newestSpeech.has(key))return newestSpeech.get(key)
 const r=await fetch('https://api.openai.com/v1/models',{headers:{Authorization:'Bearer '+key},signal})
 const data=await r.json().catch(()=>({}))
 if(!r.ok)throw Error('Could not list the OpenAI speech models (HTTP '+r.status+').')
 const pick=(data.data||[]).filter(m=>/tts/.test(m.id)).sort((a,b)=>(b.created||0)-(a.created||0)||b.id.localeCompare(a.id,undefined,{numeric:true}))[0]?.id
 if(!pick)throw Error('This OpenAI key has no speech model. Set one under Speech model, or check the key.')
 newestSpeech.set(key,pick)
 return pick
}
// OpenAI speech for one answer, as MP3 bytes.
async function synthesizeSpeech(text,speech,env,signal){
 if(speech?.engine!=='OpenAI')throw Error('This agent speaks with the device’s own voice.')
 if(!env.OPENAI_API_KEY)throw Error('Add an OpenAI key to speak answers, or choose the device’s voice in the Chat output settings.')
 const input=String(text||'').trim()
 if(!input||input.length>4096)throw Error('Send up to 4,096 characters to speak.')
 const res=await fetch('https://api.openai.com/v1/audio/speech',{method:'POST',headers:{Authorization:'Bearer '+env.OPENAI_API_KEY,'Content-Type':'application/json'},
   body:JSON.stringify({model:speech.model||await newestSpeechModel(env,signal),voice:speech.voice,input,response_format:'mp3'}),signal})
 if(!res.ok){
   const detail=await res.json().catch(()=>null)
   throw Error('OpenAI could not speak the answer ('+res.status+(detail?.error?.message?': '+String(detail.error.message).slice(0,200):'')+').')
 }
 const audio=Buffer.from(await res.arrayBuffer())
 if(!audio.length)throw Error('OpenAI returned no audio.')
 return audio
}
function transcriber(project){const input=(project?.nodes||[]).find(n=>n.type==='input');return ['Whisper small','Whisper base','OpenAI'].includes(input?.transcribe)?input.transcribe:'Whisper small'}
// Each audio attachment as text, before the run, so every model, on this computer or in the cloud, works with it.
// env.speechUrl is desktop Studio's own Whisper; a package uses LOCAL_TRANSCRIBE_URL, a whisper.cpp server's /inference.
async function transcribeAudio(list,project,env,signal){
 const how=transcriber(project),heard=[]
 for(const a of list){
   const form=new FormData()
   form.append('file',new Blob([Buffer.from(a.data,'base64')],{type:a.type.split(';')[0]}),a.name)
   let res
   if(how==='OpenAI'){
     if(!env.OPENAI_API_KEY)throw Error('Add an OpenAI key to transcribe audio, or choose Whisper in the Chat input settings.')
     form.append('model','gpt-transcribe')
     res=await fetch('https://api.openai.com/v1/audio/transcriptions',{method:'POST',headers:{Authorization:'Bearer '+env.OPENAI_API_KEY},body:form,signal})
   }else{
     const url=typeof env.speechUrl==='function'?await env.speechUrl(how,signal):env.LOCAL_TRANSCRIBE_URL
     if(!url)throw Error('Set LOCAL_TRANSCRIBE_URL to a whisper.cpp server to transcribe audio.')
     form.append('response_format','json')
     res=await fetch(url,{method:'POST',body:form,signal,headers:env.LOCAL_TRANSCRIBE_TOKEN?{Authorization:'Bearer '+env.LOCAL_TRANSCRIBE_TOKEN}:{}})
   }
   const data=await res.json().catch(()=>({}))
   if(!res.ok)throw Error('Transcription failed'+(typeof data?.error?.message==='string'?': '+data.error.message.slice(0,200):' (HTTP '+res.status+')')+'.')
   const text=String(data?.text||'').replace(/\s+/g,' ').trim()
   if(!text)throw Error('No speech was heard in '+a.name+'. Record again, or type the message.')
   heard.push({name:a.name,text:text.slice(0,20000)})
 }
 return heard
}
// Attached files such as CSV or Excel as text, for agents that don't work autonomously and for knowledge: text files as
// they are, each sheet of an Excel workbook as CSV, a Word document's paragraphs, each PowerPoint slide with its speaker
// notes, and a web page's readable text. Each is cut at limit characters (60,000 for attachments).
async function attachedFileText(file,{limit=60000}={}){
 const {blocks,firstBlock,inside,withoutBlocks,openTags,withoutTags}=markupTools()
 const bin=typeof atob==='function'?atob(file.data):Buffer.from(file.data,'base64').toString('latin1')
 const bytes=new Uint8Array(bin.length);for(let i=0;i<bin.length;i++)bytes[i]=bin.charCodeAt(i)
 const utf8=b=>new TextDecoder().decode(b)
 // A file of a few kilobytes can unpack to gigabytes, so what is unpacked from one file is counted.
 let entries,room=200e6
 const unzip=async name=>{
   const view=new DataView(bytes.buffer)
   if(!entries){
     entries=new Map()
     let end=bytes.length-22
     while(end>=0&&view.getUint32(end,true)!==0x06054b50)end--
     if(end<0)throw Error(file.name+' is damaged.')
     for(let i=0,at=view.getUint32(end+16,true),n=view.getUint16(end+10,true);i<n;i++){
       const length=view.getUint16(at+28,true),key=utf8(bytes.subarray(at+46,at+46+length))
       if(!entries.has(key))entries.set(key,at)
       at+=46+length+view.getUint16(at+30,true)+view.getUint16(at+32,true)
     }
   }
   const at=entries.get(name)
   if(at===undefined)return null
   const size=view.getUint32(at+20,true),local=view.getUint32(at+42,true)
   const start=local+30+view.getUint16(local+26,true)+view.getUint16(local+28,true),data=bytes.subarray(start,start+size)
   const reader=(view.getUint16(at+10,true)===0?new Blob([data]).stream():new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).getReader()
   const chunks=[]
   for(let part;!(part=await reader.read()).done;){
     room-=part.value.length
     if(room<0){reader.cancel().catch(()=>{});throw Error(file.name+' is too large once unpacked. Split it, or save the part you need as text or CSV.')}
     chunks.push(part.value)
   }
   return new Blob(chunks).text()
 }
 const plain=x=>withoutTags(x).replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&apos;/g,"'").replace(/&#(\d+);/g,(_,c)=>String.fromCharCode(+c)).replace(/&amp;/g,'&')
 const cell=v=>/[",\n]/.test(v)?'"'+v.replace(/"/g,'""')+'"':v
 const name=file.name.toLowerCase()
 let text
 if(/\.xlsx$/.test(name)){
   const strings=blocks((await unzip('xl/sharedStrings.xml'))||'','si').map(s=>plain(withoutBlocks(s,['rPh'])))
   const rels=Object.fromEntries(openTags((await unzip('xl/_rels/workbook.xml.rels'))||'',['Relationship']).map(m=>[m.text.match(/Id="([^"]+)"/)?.[1],m.text.match(/Target="([^"]+)"/)?.[1]]))
   const sheets=openTags((await unzip('xl/workbook.xml'))||'',['sheet']).map(m=>({name:plain(m.text.match(/name="([^"]*)"/)?.[1]||''),target:rels[m.text.match(/r:id="([^"]+)"/)?.[1]]}))
   if(!sheets.length)throw Error(file.name+' has no sheets.')
   const parts=[]
   let left=limit
   for(const sheet of sheets){
     if(left<0)break
     const xml=await unzip('xl/'+String(sheet.target||'').replace(/^\/?xl\//,'').replace(/^\//,''))
     if(!xml)continue
     const rows=[]
     for(const block of blocks(xml,'row')){
       // Rows past the limit would be cut off below.
       if(left<0)break
       const r=inside(block),out=[],start=/<c\b/g,last=r.lastIndexOf('</c>')
       for(let m;(m=start.exec(r));){
         const end=r.indexOf('>',m.index)
         if(end<0)break
         const tag=r.slice(m.index,end),close=tag.endsWith('/')||end>last?-1:r.indexOf('</c>',end)
         start.lastIndex=close<0?end+1:close+4
         const ref=tag.match(/r="([A-Z]+)/)?.[1],type=tag.match(/t="(\w+)"/)?.[1],body=close<0?'':r.slice(end+1,close)
         const v=inside(firstBlock(body,'v'))
         const value=type==='s'?strings[+v]??'':type==='inlineStr'?plain(inside(firstBlock(body,'is'))):type==='b'?(v==='1'?'TRUE':'FALSE'):plain(v)
         const col=ref?[...ref.slice(0,4)].reduce((n,ch)=>n*26+ch.charCodeAt(0)-64,0)-1:out.length
         // Excel's last column is XFD.
         if(col<16384)out[col]=cell(value)
       }
       rows.push(Array.from(out,v=>v||'').join(','))
       left-=rows.at(-1).length+1
     }
     parts.push((sheets.length>1?'Sheet '+sheet.name+':\n':'')+rows.join('\n'))
   }
   text=parts.join('\n\n')
 }else if(/\.docx$/.test(name)){
   const xml=await unzip('word/document.xml')
   if(!xml)throw Error(file.name+' is not a Word document.')
   text=blocks(xml,'w:p').map(p=>plain(p.replace(/<w:tab\/>/g,'\t'))).join('\n')
 }else if(/\.pptx$/.test(name)){
   // Slides in the order the presentation lists them; a slide's text, then its speaker notes.
   const target=(rels,id)=>openTags(rels,['Relationship']).find(t=>t.text.match(/\bId="([^"]+)"/)?.[1]===id)?.text.match(/Target="([^"]+)"/)?.[1]
   const rels=(await unzip('ppt/_rels/presentation.xml.rels'))||''
   const order=openTags((await unzip('ppt/presentation.xml'))||'',['p:sldId']).slice(0,2000).map(m=>target(rels,m.text.match(/r:id="([^"]+)"/)?.[1])).filter(Boolean)
   if(!order.length)throw Error(file.name+' is not a PowerPoint presentation.')
   const paragraphs=xml=>blocks(String(xml||''),'a:p').map(p=>plain(p.replace(/<a:br\/>/g,'\n').replace(/<\/a:t>/g,'$&'))).map(t=>t.trim()).filter(Boolean)
   const slides=[]
   let left=limit
   for(const [i,t] of order.entries()){
     if(left<0)break
     const part='ppt/'+t.replace(/^\/?ppt\//,'').replace(/^\//,'')
     const own=(await unzip(part.replace(/slides\/(slide\d+\.xml)$/,'slides/_rels/$1.rels')))||''
     const notesFile=own.match(/Target="\.\.\/notesSlides\/(notesSlide\d+\.xml)"/)?.[1]
     // Tables become rows with cells separated by |.
     const slide=String(await unzip(part)||''),xml=withoutBlocks(slide,['a:tbl'])
     const tables=blocks(slide,'a:tbl').flatMap(t=>blocks(t,'a:tr').map(r=>blocks(r,'a:tc').map(c=>paragraphs(c).join(' ')).join(' | ')))
     const body=[...paragraphs(xml),...tables],notes=notesFile?paragraphs(await unzip('ppt/notesSlides/'+notesFile)).filter(t=>!/^\d+$/.test(t)):[]
     if(body.length||notes.length)slides.push('Slide '+(i+1)+'\n'+body.join('\n')+(notes.length?'\nSpeaker notes: '+notes.join(' '):''))
     left-=slides.at(-1)?.length||0
   }
   text=slides.join('\n\n')
 }else if(/\.html?$/.test(name)){
   text=htmlDocumentText(utf8(bytes))
 }else{
   if(!readableFile(file))throw Error(file.name+' can\'t be read as text. Attach CSV, Excel (.xlsx), Word (.docx), PowerPoint (.pptx), JSON, HTML or other text files.')
   text=utf8(bytes)
 }
 return text.length>limit?text.slice(0,limit)+'\n[cut at '+limit.toLocaleString('en-US')+' characters]':text
}
// A saved web page's readable text: the main content when it is marked, headings and blocks as paragraphs, table cells
// separated by |, and no scripts, styles or menus.
function htmlDocumentText(html){
 const named={amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",nbsp:' ',ndash:'–',mdash:'—',hellip:'…',rsquo:'’',lsquo:'‘',rdquo:'”',ldquo:'“'}
 const decode=s=>s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi,(m,e)=>{
   if(e[0]==='#'){const code=e[1].toLowerCase()==='x'?parseInt(e.slice(2),16):Number(e.slice(1));return code>0&&code<0x110000?String.fromCodePoint(code):m}
   return named[e.toLowerCase()]??m
 })
 const {withoutComments,firstBlock,inside,withoutBlocks,replaceTags,withoutTags}=markupTools()
 let s=withoutComments(String(html))
 const title=decode(inside(firstBlock(s,'title')).replace(/\s+/g,' ').trim())
 s=withoutBlocks(s,['script','style','noscript','svg','template','iframe','head'])
 s=firstBlock(s,'main')||firstBlock(s,'article')||s
 s=withoutBlocks(s,['nav','footer','aside','form'])
 s=replaceTags(replaceTags(s.replace(/<br\s*\/?>/gi,'\n'),['li'],'\n- '),['h[1-6]'],'\n\n').replace(/<\/(p|div|section|article|h[1-6]|ul|ol|table|blockquote|pre|dl|header|main)>/gi,'\n\n').replace(/<\/tr>/gi,'\n').replace(/<\/t[dh]>/gi,' | ')
 s=decode(withoutTags(s))
 s=s.split('\n').map(l=>l.replace(/[ \t\u00a0]+/g,' ').trim()).join('\n').replace(/\n{3,}/g,'\n\n').trim()
 return title&&!s.startsWith(title)?title+'\n\n'+s:s
}
// Whether an attached file can be read as text: Excel and Word documents, or a file without zero bytes at its start.
function readableFile(file){
 if(/\.(xlsx|docx|pptx)$/i.test(file.name))return true
 if(/\.(xls|doc|ppt|zip|7z|rar|exe|dll|bin)$/i.test(file.name))return false
 const head=String(file.data).slice(0,10668),bin=typeof atob==='function'?atob(head):Buffer.from(head,'base64').toString('latin1')
 return !bin.includes('\0')
}
// The message with attached files' text after it.
function withFileText(message,list){
 return [String(message||'').trim(),...list.map(f=>'Attached file '+f.name+':\n'+f.text)].filter(Boolean).join('\n\n')
}
// The message the workflow gets: a lone voice message is the message; otherwise transcripts follow the text.
function withTranscripts(message,heard){
 const text=String(message||'').trim()
 if(!heard?.length)return text
 if(!text&&heard.length===1)return heard[0].text
 return [text,...heard.map(h=>'Transcript of '+h.name+':\n'+h.text)].filter(Boolean).join('\n\n')
}
// Attachments with a message: up to four images or PDF files (10 MB), and with files up to ten in all (25 MB).
// project limits them to what its Chat input accepts.
function checkAttachments(list,project){
 if(list==null)return undefined
 const accepts=project?acceptedInputs(project):['images','pdf']
 const names={images:'images',pdf:'PDF files',files:'files such as CSV or Excel',audio:'audio'}
 if(!Array.isArray(list)||!list.every(a=>a&&typeof a.name==='string'&&a.name.length<=120&&typeof a.type==='string'&&a.type.length<=200&&typeof a.data==='string'&&/^[A-Za-z0-9+/=]*$/.test(a.data)))
   throw Object.assign(Error('Check the attached files.'),{attachments:true})
 const refused=list.find(a=>!accepts.includes(attachmentKind(a.type)))
 if(refused)throw Object.assign(Error(accepts.length?'This agent doesn\'t accept '+names[attachmentKind(refused.type)]+'. It accepts text, '+accepts.map(k=>names[k]).join(' and ')+'.':'This agent accepts text only.'),{attachments:true})
 // Agents that don't work autonomously read files as text.
 const unreadable=project&&!project.nodes?.some(n=>n.type==='agent'&&n.toolMode==='Autonomous')&&list.find(a=>attachmentKind(a.type)==='files'&&!readableFile(a))
 if(unreadable)throw Object.assign(Error(unreadable.name+' can\'t be read as text. Attach CSV, Excel (.xlsx), Word (.docx), PowerPoint (.pptx), JSON, HTML or other text files.'),{attachments:true})
 const visual=list.filter(a=>['images','pdf'].includes(attachmentKind(a.type))),size=l=>l.reduce((n,a)=>n+a.data.length,0)
 const audio=list.filter(a=>attachmentKind(a.type)==='audio')
 if(audio.length>3||size(audio)>27e6)throw Object.assign(Error('Attach up to three audio files or voice messages, 20 MB in all.'),{attachments:true})
 if(visual.length>4||size(visual)>14e6||list.length>10||size(list)>34e6)
   throw Object.assign(Error(accepts.includes('files')?'Attach up to ten files, 25 MB in all, of which up to four images or PDF files (10 MB).':'Attach up to four images or PDF files, 10 MB in all.'),{attachments:true})
 return list.length?list.map(({name,type,data})=>({name,type,data})):undefined
}
// The attachments as message parts in the provider's own format.
function attachmentParts(provider,list){
 // Local models see images through their vision file, and read PDF files as text read from them beforehand, on this
 // computer or in the server package (the PDF's text property).
 if(provider==='On device')return list.map(a=>{
   if(a.type==='text/plain')return {type:'text',text:'Attached file '+a.name+' (text from the PDF):\n'+a.text}
   if(a.type==='application/pdf'){
     // Text read from the PDF before the run (runConversation and Studio do this for local models).
     if(typeof a.text==='string')return {type:'text',text:'Attached file '+a.name+' (text from the PDF):\n'+a.text}
     throw Error('This PDF could not be read for the local model. Attach images of its pages, or choose a Claude or OpenAI model.')
   }
   return {type:'image_url',image_url:{url:'data:'+a.type+';base64,'+a.data}}
 })
 if(provider==='DeepSeek')throw Error('DeepSeek models can\'t read images or PDF files. Choose a Claude, Gemini or OpenAI model for this agent.')
 if(provider==='Anthropic')return list.map(a=>({type:a.type==='application/pdf'?'document':'image',source:{type:'base64',media_type:a.type,data:a.data}}))
 return list.map(a=>{
   if(a.type!=='application/pdf')return {type:'image_url',image_url:{url:'data:'+a.type+';base64,'+a.data}}
   if(!['OpenAI','OpenRouter'].includes(provider))throw Error((provider==='Gemini'?'Gemini':'This model')+' can\'t read PDF files here. Choose a Claude or OpenAI model, or paste the text.')
   return {type:'file',file:{filename:a.name,file_data:'data:application/pdf;base64,'+a.data}}
 })
}
if(typeof module!=='undefined')module.exports={keyAbilities,hasAudio,acceptedInputs,imageMaker,generateImage,videoMaker,generateVideo,newestVideoModel,newestSpeechModel,attachmentKind,transcriber,transcribeAudio,attachedFileText,htmlDocumentText,readableFile,speechSettings,speakableText,synthesizeSpeech,openaiVoices,withFileText,withTranscripts,checkAttachments,attachmentParts}
