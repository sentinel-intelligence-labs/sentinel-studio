const http=require('node:http'),fs=require('node:fs'),crypto=require('node:crypto')
// Shell commands that wait for the person's Allow or Deny, by request id.
const approvals=new Map()
// Ports, folders and time limits: backend/config.js, set in studio.config.json or environment variables.
const {config}=require('./backend/config')
const port=config.port
const hosted=!!process.env.STUDIO_URL
const local=hosted?null:require('./backend/local')

// Local deployments live in the data folder so they survive installing a new version. Older versions kept them next to the app.
function releaseFolder(){
 const path=require('node:path'),target=path.join(dataDir,'releases'),old=path.join(__dirname,'studio-data','releases')
 try{if(!fs.existsSync(target)&&fs.existsSync(old)&&path.resolve(old)!==path.resolve(target))fs.cpSync(old,target,{recursive:true})}
 catch{console.error('Could not move local deployments to '+target+'. Copy the releases folder there manually.')}
 return target
}
// Shared local agents are served on the next port to the local network. Only /apps/<id> with a share code answers there.
const networkPort=config.sharePort
let network
function shareOnNetwork(){
 if(network||hosted||require.main!==module)return
 network=require('node:http').createServer((req,res)=>releases.network(req,res).catch(()=>{if(!res.headersSent)res.writeHead(500);res.end()}))
 network.on('error',e=>{console.error('Network sharing is unavailable: '+e.message);network=null})
 network.listen(networkPort,'0.0.0.0',()=>console.log('Sharing local agents on port '+networkPort))
}
function networkAddresses(){
 return Object.values(require('node:os').networkInterfaces()).flat().filter(a=>a&&a.family==='IPv4'&&!a.internal).map(a=>'http://'+a.address+':'+networkPort)
}
const {chatCompletion,providerKey,usageTokens}=require('./web/runtime/remote')
// Desktop keeps projects and remembered keys in a per-user folder that survives installing a new version.
// The team server has its own storage.
const dataDir=config.dataFolder
const desktop=hosted?null:{store:require('./backend/storage').workspaceStore(dataDir),keys:require('./backend/keys').keyStore(dataDir)}
if(desktop)desktop.connections=require('./backend/connections').connections(dataDir,desktop.keys)
const releases=hosted?null:require('./backend/releases')(local,releaseFolder(),async()=>{await desktop.keys.ready;return desktop.connections.env()},()=>shareOnNetwork(),()=>sandbox())
// Autonomous agents' workspaces and code sandbox, created on first use.
let agentSandboxes
const sandbox=()=>agentSandboxes??=require('./backend/sandbox').sandboxes(config.localFolder)
// Access checks, served files and page headers: backend/security.js.
const security=require('./backend/security')
const webRoot=require('node:path').join(__dirname,'web')
// Public availability only. Never include a user's token in a catalog request.
let catalog,refresh
async function liveModels(){
 if(catalog?.expires>Date.now())return catalog.ids
 if(!refresh)refresh=(async()=>{
   const response=await fetch('https://router.huggingface.co/v1/models',{
     redirect:'error',signal:AbortSignal.timeout(7000)
   })
   if(!response.ok)throw Error('Catalog unavailable')
   const {data}=await response.json()
   const ids=data.filter(m=>typeof m.id==='string'&&m.providers?.some(p=>p.status==='live')).map(m=>m.id).sort()
   if(!ids.length)throw Error('Empty catalog')
   catalog={ids,expires:Date.now()+300000}
   return ids
 })().finally(()=>{refresh=null})
 return refresh
}

function failure(provider,model,status,data){
 const prefix=provider+' ('+status+') · '
 const reason=String(data?.error?.message||data?.error||data?.message||'')
 // Only return known diagnostics. Upstream error text can echo private inputs.
 if(status===401||/api.key not valid|invalid.*api.key|invalid x-api-key/i.test(reason))return prefix+'Authentication failed. Replace the key in Models.'
 if(status===403)return prefix+(provider==='Hugging Face'?'Check token permissions for Inference Providers and access to this model.':'Check your project permissions for this model.')
 if(status===402||/insufficient.quota|credits exhausted/i.test(reason))return prefix+'Check your account credits and billing.'
 if(status===429)return prefix+'Request limit reached. Wait before retrying or check your quota.'
 if(status>=500)return prefix+'The service could not complete this request. Try again later.'
 if(/context.length|too many tokens|maximum context|input too long/i.test(reason))return prefix+'Shorten the question, instructions or connected notes.'
 if(status===404||/model.*(not supported|unsupported|not found|not available|does not exist|not deployed)|no (inference )?provider/i.test(reason))return prefix+model+' is unavailable for this request. Choose another chat model in Models.'
 if(/max_tokens|max_completion_tokens/i.test(reason))return prefix+'This model rejected the output token settings. Try another chat model.'
 return prefix+'The request was rejected for '+model+'. Check the chat model ID and input size.'
}

async function handle(req,res,teamOrigin){
 const json=(status,obj)=>{res.writeHead(status,{'Content-Type':'application/json'});res.end(JSON.stringify(obj))}
 const host=req.headers.host
 if(!teamOrigin&&!security.localOnly(req,port||req.socket.localPort))return json(403,{error:'Local access only'})
 if(!teamOrigin&&releases&&(req.url==='/releases'||req.url.startsWith('/apps/')))return releases(req,res)
 if(req.url==='/studio-status'&&req.method==='GET')return json(200,{studio:'pilot-1'})
 if(!teamOrigin&&releases&&req.url==='/network'&&req.method==='GET')return json(200,{addresses:networkAddresses(),listening:!!network})
 if(req.url==='/session.js'&&req.method==='GET'){
   res.writeHead(200,{'Content-Type':'text/javascript','Cache-Control':'no-store'})
   if(!desktop||teamOrigin)return res.end('window.studioTeam=null')
   let disk
   try{await desktop.keys.ready;disk={...desktop.store.load(),keys:desktop.keys.list(),envKeys:Object.entries({Anthropic:'ANTHROPIC_API_KEY',Gemini:'GEMINI_API_KEY',DeepSeek:'DEEPSEEK_API_KEY',OpenRouter:'OPENROUTER_API_KEY',OpenAI:'OPENAI_API_KEY','Hugging Face':'HF_TOKEN',Tavily:'TAVILY_API_KEY',GitHub:'GITHUB_TOKEN'}).filter(([,v])=>process.env[v]).map(([k])=>k),folder:dataDir}}
   catch{disk={error:'Could not read workspace.json in the Studio data folder. Restore workspace.previous.json or move the file aside, then reload.'}}
   return res.end('window.studioTeam=null;window.studioDisk=JSON.parse('+JSON.stringify(JSON.stringify(disk))+')')
 }
 if(desktop&&!teamOrigin&&req.url==='/workspace'&&req.method==='POST'){
   if(!security.sameOrigin(req,'http://'+host))return json(403,{error:'Request denied'})
   let text=''
   req.setEncoding('utf8')
   for await(const chunk of req){text+=chunk;if(text.length>desktop.store.limit)return json(413,{error:'Workspace too large.'})}
   try{
     const result=desktop.store.save(text,req.headers['if-match'])
     if(result.conflict)return json(409,{error:'Workspace changed in another window.'})
     if(result.invalid)return json(400,{error:'Invalid workspace.'})
     return json(200,result)
   }catch{return json(500,{error:'Cannot write to the Studio data folder.'})}
 }
 if(req.method==='GET'&&req.url==='/hf-models'){
   res.setHeader('Cache-Control','no-store')
   try{return json(200,{models:await liveModels()})}
   catch{return json(503,{error:'Could not load the Hugging Face catalog.'})}
 }
 // Files an autonomous agent shared. The run id in the address is random and unguessable.
 if(req.method==='GET'&&req.url.startsWith('/agent-files/')){
   const [, , id,...rest]=req.url.split('?')[0].split('/')
   try{
     const file=sandbox().read(id,rest.map(decodeURIComponent).join('/'))
     const name=file.name.split('/').pop(),ext=(name.match(/\.([a-z0-9]+)$/i)?.[1]||'').toLowerCase()
     const types={xlsx:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',csv:'text/csv',json:'application/json',txt:'text/plain',md:'text/markdown',png:'image/png',svg:'image/svg+xml',pdf:'application/pdf',html:'text/html',docx:'application/vnd.openxmlformats-officedocument.wordprocessingml.document'}
     res.writeHead(200,{'Content-Type':(types[ext]||'application/octet-stream'),'Content-Disposition':'attachment; filename="'+name.replace(/[^\w.\- ]/g,'_')+'"','X-Content-Type-Options':'nosniff','Content-Security-Policy':"sandbox; default-src 'none'",'Cache-Control':'no-store'})
     return res.end(file.data)
   }catch(e){return json(404,{error:e.message})}
 }
 const asset=req.method==='GET'&&security.webFile(webRoot,req.url)
 if(asset){
 const [file,type]=asset
 res.writeHead(200,{'Content-Type':type+'; charset=utf-8','Content-Security-Policy':security.pagePolicy})
 return res.end(fs.readFileSync(file))
 }
 if(!['/generate','/agent','/device','/research','/mcp','/functions','/keys','/provider-models','/http-tool','/tool','/connections','/action','/sources','/speech','/transcribe','/imagegen'].includes(req.url)||!security.sameOrigin(req,teamOrigin||'http://'+host))return json(403,{error:'Request denied'})
 if(teamOrigin&&req.url==='/device')return json(403,{error:'Use the Windows edition for on-device models.'})
 if(teamOrigin&&req.url==='/imagegen')return json(403,{error:'Use the Windows edition to create images on this computer.'})
 if(teamOrigin&&req.url==='/speech')return json(403,{error:'Use the Windows edition for speech to text on this computer.'})
 try{
 let body=''
 req.setEncoding('utf8')
 // Autonomous runs may carry data files attached to the chat, so /agent accepts more.
 const most=req.url==='/agent'||req.url==='/transcribe'?40e6:req.url==='/generate'?15e6:600000
 for await(const chunk of req){body+=chunk;if(body.length>most)return json(413,{error:req.url==='/agent'?'Attached files are limited to 25 MB in all.':'Shorten the notes or question.'})}
 const {provider,model,key,instructions,input,passages,history,action,limit,temperature,focus,stream,tools,json:format,options,setup,source,images:attached}=JSON.parse(body)
 let images
 try{images=require('./web/runtime/remote').checkAttachments(attached)}catch(e){return json(400,{error:e.message})}
 const param=p=>typeof p?.name==='string'&&/^[A-Za-z_][\w-]{0,63}$/.test(p.name)&&(p.description===undefined||typeof p.description==='string'&&p.description.length<=300)
 // Up to 16 tools plus Think. Tool plugins send their input schema, which the provider receives as is.
 const schemaOk=s=>s===undefined||s&&typeof s==='object'&&!Array.isArray(s)&&s.type==='object'&&JSON.stringify(s).length<=8000
 if(tools!==undefined&&!(Array.isArray(tools)&&tools.length<=17&&tools.every(t=>Number.isInteger(t?.id)&&t.id>0&&t.id<=17&&typeof t.description==='string'&&t.description.length<=600&&(t.params===undefined||Array.isArray(t.params)&&t.params.length<=16&&t.params.every(param))&&schemaOk(t.schema))))return json(400,{error:'Check the tool list.'})
 if(format!==undefined&&!(format&&typeof format==='object'&&typeof format.schema==='object'&&JSON.stringify(format).length<=20000))return json(400,{error:'Check the output format.'})
 const saved=name=>!teamOrigin&&desktop?.keys.get(name)
 if(req.url==='/connections'){
   if(!desktop||teamOrigin)return json(403,{error:'Connections are managed by the server administrator.'})
   await desktop.keys.ready
   try{return json(200,await desktop.connections.change(JSON.parse(body)))}
   catch(e){return json(422,{error:e.message})}
 }
 if(req.url==='/sources'){
   if(!desktop||teamOrigin||hosted)return json(403,{error:'Connected folders and web pages are available in the desktop edition. Upload documents instead.'})
   const abort=new AbortController()
   res.on('close',()=>abort.abort())
   const {path:folder,url,pages}=JSON.parse(body),sources=require('./backend/sources')
   try{return json(200,action==='folder'?await sources.readFolder(folder,abort.signal):await sources.readPages(url,pages,abort.signal))}
   catch(e){return json(422,{error:abort.signal.aborted?'Stopped.':e.message})}
 }
 if(req.url==='/keys'){
   if(!desktop||teamOrigin)return json(403,{error:'Keys can only be remembered by the desktop edition.'})
   try{return json(200,await desktop.keys.change(action,provider,key))}
   catch(e){return json(422,{error:e.message})}
 }
 if(req.url==='/provider-models'){
   if(!['Anthropic','Gemini','DeepSeek','OpenAI','OpenRouter'].includes(provider))return json(400,{error:'Choose Claude, Gemini, OpenAI, DeepSeek or OpenRouter.'})
   // OpenRouter publishes its models, with names and prices, without a key.
   if(provider==='OpenRouter'){
     try{return json(200,{...require('./backend/model-catalog').openRouter(await (await fetch('https://openrouter.ai/api/v1/models',{redirect:'error',signal:AbortSignal.timeout(15000)})).json()),source:'provider'})}
     catch{return json(502,{error:'Could not load the OpenRouter model list.'})}
   }
   if(desktop)await desktop.keys.ready
   const token=key||saved(provider)||(!teamOrigin&&process.env[providerKey(provider)])
   // The public catalog names and dates models. Without a key, its latest chat models are the list.
   const catalog=require('./backend/model-catalog')
   let known=[]
   try{known=catalog.released(await catalog.load(),provider)}catch{}
   if(!token){
     const list=catalog.chat(known,provider)
     if(!list.length)return json(502,{error:'Could not load the latest models. Paste your key to list them.'})
     return json(200,{models:list.map(m=>m.id),names:catalog.names(list),source:'catalog'})
   }
   try{
     const claude=provider==='Anthropic'
     const response=await fetch(claude?'https://api.anthropic.com/v1/models?limit=100':provider==='DeepSeek'?'https://api.deepseek.com/models':provider==='OpenAI'?'https://api.openai.com/v1/models':'https://generativelanguage.googleapis.com/v1beta/openai/models',{redirect:'error',signal:AbortSignal.timeout(10000),
       headers:claude?{'x-api-key':token,'anthropic-version':'2026-10-21'}:{Authorization:'Bearer '+token}})
     const data=await response.json().catch(()=>null)
     if(!response.ok)return json(502,{error:failure(provider,'',response.status,data)})
     // Newest first: Claude lists its models that way; OpenAI gives creation times; Gemini names carry the version.
     // OpenAI and Gemini also list models that cannot chat, such as speech, image and embedding models.
     const version=id=>Number(id.match(/(\d+(?:\.\d+)?)/)?.[1]||0)
     const list=(data?.data||[]).map(m=>({id:String(m.id||'').replace(/^models\//,''),name:claude&&typeof m.display_name==='string'?m.display_name.slice(0,80):undefined,created:Number(m.created)||0}))
       .filter(m=>/^[\w./:-]{1,150}$/.test(m.id)&&(claude||provider==='DeepSeek'||
         provider==='OpenAI'&&/^(gpt-|o\d|chatgpt-)/.test(m.id)&&!/audio|realtime|tts|transcribe|image|search|embedding|instruct|moderation/.test(m.id)||
         provider==='Gemini'&&/^gemini/.test(m.id)&&!/embedding|image|tts|audio|live/.test(m.id)))
     if(provider==='OpenAI')list.sort((a,b)=>b.created-a.created)
     if(provider==='Gemini')list.sort((a,b)=>version(b.id)-version(a.id))
     const ids=catalog.order([...new Set(list.map(m=>m.id))],known)
     return json(200,{models:ids,names:{...catalog.names(known),...Object.fromEntries(list.filter(m=>m.name).map(m=>[m.id,m.name]))},source:'provider'})
   }catch{return json(502,{error:'Could not load the '+provider+' model list.'})}
 }
 if((limit!==undefined&&(!Number.isInteger(limit)||limit<1||limit>16384))||(temperature!==undefined&&!(typeof temperature==='number'&&temperature>=0&&temperature<=2)))return json(400,{error:'Check the model output settings.'})
 if(req.url==='/functions'){
   if(teamOrigin||hosted)return json(403,{error:'Use the desktop edition for code blocks.'})
   const runtime=require('./backend/functions.cjs'),abort=new AbortController()
   res.on('close',()=>abort.abort())
   try{
     if(action==='status')return json(200,{ready:runtime.ready()})
     if(action==='install')return json(200,await runtime.configure())
     const {op,source}=JSON.parse(body)
     return json(200,{output:await runtime.run(op,source,input,abort.signal)})
   }catch(e){return json(422,{error:e.message})}
 }
 if(req.url==='/agent'){
   const b=JSON.parse(body),sb=sandbox()
   const supported=process.platform==='win32'&&process.arch==='x64'&&!teamOrigin&&!hosted
   if(action==='status')return json(200,{code:supported&&sb.ready(),data:supported&&sb.dataReady(),supported})
   if(action==='install'){
     if(!supported)return json(403,{error:'The code sandbox runs in the Windows desktop edition.'})
     try{await sb.prepare();return json(200,{code:true,data:sb.dataReady(),supported})}catch(e){return json(422,{error:e.message})}
   }
   // The person's answer to a shell command the agent wants to run.
   if(action==='approve'){
     const decide=approvals.get(b.id)
     if(!decide)return json(404,{error:'This request has ended.'})
     decide(b.allow===true)
     return json(200,{ok:true})
   }
   const {task,skills=[],blocks=[],documents=[],turns,toolLimit,code:allowCode}=b
   if(b.extensions!=null&&(typeof b.extensions!=='object'||JSON.stringify(b.extensions).length>12000))return json(400,{error:'Check agent capabilities.'})
   if(toolLimit!==undefined&&(!Number.isSafeInteger(toolLimit)||toolLimit<0))return json(400,{error:'Check the tool call limit.'})
   if(typeof task!=='string'||!task.trim()||task.length>20000)return json(400,{error:'Write a task of up to 20,000 characters.'})
   // The conversation is compacted to the model's context window before it is sent; this only bounds the request.
   if(history!==undefined&&!(Array.isArray(history)&&history.length<=400&&history.every(t=>Array.isArray(t)&&t.length===2&&t.every(v=>typeof v==='string'))&&history.flat().reduce((n,v)=>n+v.length,0)<=4e6))return json(400,{error:'Check the conversation history.'})
   if(!(Array.isArray(skills)&&skills.length<=20&&skills.every(s=>s&&typeof s.name==='string'&&s.name.length<=80&&typeof s.guide==='string'&&s.guide.length<=30000&&(s.description===undefined||typeof s.description==='string'))))return json(400,{error:'Check the skills.'})
   if(!(Array.isArray(blocks)&&blocks.length<=40&&JSON.stringify(blocks).length<=200000))return json(400,{error:'Check the tools.'})
   // Data files attached to the chat: name and base64 content, up to ten and 25 MB in all.
   const files=b.files
   if(files!==undefined&&!(Array.isArray(files)&&files.length<=10&&files.every(f=>f&&typeof f.name==='string'&&f.name.length<=120&&typeof f.data==='string'&&/^[A-Za-z0-9+/=]*$/.test(f.data))&&files.reduce((n,f)=>n+f.data.length,0)<=34e6))return json(400,{error:'Attach up to ten files, 25 MB in all.'})
   if(!(Array.isArray(documents)&&documents.length<=20&&documents.every(d=>d&&typeof d.name==='string'&&typeof d.text==='string')&&JSON.stringify(documents).length<=2000000))return json(400,{error:'Check the attached documents.'})
   if(turns!==undefined&&!(Number.isInteger(turns)&&turns>=1&&turns<=60))return json(400,{error:'Allow 1 to 60 steps.'})
   if(typeof instructions!=='string'&&instructions!==undefined)return json(400,{error:'Check the instructions.'})
   const device=provider==='On device'
   if(device&&teamOrigin)return json(400,{error:'On-device models require the Windows edition. Choose a hosted model instead.'})
   if(!device&&!providerKey(provider))return json(400,{error:'Choose a supported model provider.'})
   if(typeof model!=='string'||!model.match(/^[\w./:-]{1,150}$/))return json(400,{error:'Check the model ID in Models.'})
   if(desktop)await desktop.keys.ready
   const token=device?'':key||saved(provider)||(!teamOrigin&&process.env[providerKey(provider)])
   if(!device&&!token)return json(400,{error:(provider==='Anthropic'?'Claude':provider)+' isn’t connected yet. Open Models and add your key.'})
   const remote=require('./web/runtime/remote'),abort=new AbortController()
   // The project's image engine, checked the same way as in a deployment.
   const draw=b.draw&&remote.imageMaker({nodes:[{type:'agent',toolMode:'Autonomous'},{type:'output',returns:['images'],draw:b.draw.engine,drawModel:b.draw.model}]})
   res.on('close',()=>abort.abort())
   const signal=AbortSignal.any([abort.signal,AbortSignal.timeout(20*60*1000)])
   const env=desktop&&!teamOrigin?desktop.connections.env():process.env
   const hooks={builtin:(name,input)=>remote.builtinTool(name,input,signal),
     search:(q,s,focus)=>focus==='News search'?remote.newsSearch(q,signal):remote.paperSearch(q,focus,signal),
     mcp:(name,input)=>remote.mcpRequest(env,name,input,signal),http:(tool,input)=>remote.httpTool(env,tool,input,signal)}
   // Service keys: one entered for this session, else one saved on this computer, else the server environment.
   const services=b.serviceKeys
   if(services!==undefined&&!(services&&typeof services==='object'&&Object.entries(services).every(([k,v])=>['Tavily','GitHub'].includes(k)&&(v==null||typeof v==='string'&&v.length<=400))))return json(400,{error:'Check the service keys.'})
   const tavily=services?.Tavily||saved('Tavily')||(!teamOrigin&&process.env.TAVILY_API_KEY)
   const github=services?.GitHub||saved('GitHub')||(!teamOrigin&&process.env.GITHUB_TOKEN)
   // A local model reads attached PDF files as text extracted here.
   if(device&&images)try{images=await require('./backend/pdf-text').localAttachments(images,local.attachmentRoom(model))}catch(e){return json(400,{error:e.message})}
   const turn=device?async r=>{
     const out=await local.generate(model,remote.agentMessages({...r,provider:'On device'}),signal,{tools:r.tools.map(t=>({type:'function',function:{name:t.name,description:t.description,parameters:t.schema}})),limit:limit||4096,temperature:temperature??0.2,onTokens:r.onTokens})
     return remote.agentReply(out.message,out.usage)
   }:r=>remote.agentTurn({...r,provider,model,limit,temperature},token,AbortSignal.any([signal,AbortSignal.timeout(Math.max(config.cloudAnswerSeconds,180)*1000)]))
   res.writeHead(200,{'Content-Type':'application/x-ndjson','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'})
   const line=obj=>{if(!res.writableEnded)res.write(JSON.stringify(obj)+'\n')}
   // PowerShell and Bash on this computer, in desktop Studio only. Each command is shown in the chat and waits for
   // Allow or Deny; an unanswered request is denied after 10 minutes, and when the chat stops.
   const shell=supported&&b.extensions?.shell===true?({cwd,emit,signal:taskSignal})=>require('./web/runtime/shell').createShell({cwd,emit,signal:taskSignal,
     approve:request=>new Promise(resolve=>{
       const id=crypto.randomBytes(16).toString('hex')
       const done=allow=>{clearTimeout(timer);approvals.delete(id);signal.removeEventListener('abort',deny);line({event:{type:'approval',id,status:allow?'allowed':'denied'}});resolve(allow)}
       const deny=()=>done(false),timer=setTimeout(deny,600000)
       approvals.set(id,done);signal.addEventListener('abort',deny,{once:true})
       line({event:{type:'approval',id,status:'waiting',...request}})
     })}):undefined
   try{
     const result=await require('./web/runtime/autonomy').agentTask({task,images,history:history||[],instructions:instructions||'',skills,blocks,documents,files,extensions:b.extensions,hasRules:b.hasRules===true,...(b.share===false?{share:false}:{}),...(draw?{draw}:{}),toolLimit,steps:turns,code:allowCode!==false&&supported,provider,model},
       {turn:r=>{line({event:{type:'model'}});return turn(r)},workspaces:sb,
       // Images the agent creates, with the engine the project's Chat output names: the keys in Studio, or Z-Image here.
       generateImage:(request,how,signal)=>remote.generateImage(request,how,{OPENAI_API_KEY:typeof b.imageKey==='string'&&how.engine==='OpenAI'&&b.imageKey||saved('OpenAI')||undefined,GEMINI_API_KEY:typeof b.imageKey==='string'&&how.engine==='Gemini'&&b.imageKey||saved('Gemini')||undefined,...(teamOrigin?{}:{imageUrl:signal=>require('./backend/imagegen').url(signal)})},signal),
       vision:device?async id=>((await local.status()).models||[]).find(m=>m.id===id)?.vision==='ready':undefined,tavily,github,hooks,signal,shell,emit:event=>line({event}),fileUrl:(id,name)=>'/agent-files/'+id+'/'+name.split('/').map(encodeURIComponent).join('/'),limits:{window:device?local.contextFor(model):remote.contextTokens(provider,model)}})
     const tokens=usageTokens(result.usage.input||result.usage.output?{input_tokens:result.usage.input,output_tokens:result.usage.output}:null)
     line({done:true,answer:result.answer,files:result.files,sources:result.sources,proposals:result.proposals,plan:result.plan,steps:result.steps,turns:result.turns,stopped:result.stopped,...(tokens?{usage:tokens}:{})})
   }catch(e){
     // The on-device engine runs on this computer, so its own reason is shown; provider text is filtered.
     line({error:e.status&&!device?failure(provider,model,e.status,e.data):signal.aborted?'Stopped.':String(e.message||'The agent stopped unexpectedly.')})
   }
   return res.end()
 }
 if(req.url==='/action'){
   const abort=new AbortController()
   res.on('close',()=>abort.abort())
   const n=JSON.parse(body).node
   if(!n||typeof n!=='object')return json(400,{error:'Choose an action.'})
   const node=Object.fromEntries(['name','value','credential','to','subject'].map(k=>[k,typeof n[k]==='string'?n[k].slice(0,500):'']))
   const env=desktop&&!teamOrigin?(await desktop.keys.ready,desktop.connections.env()):process.env
   try{return json(200,await require('./web/runtime/remote').sendAction(env,node,typeof input==='string'?input.slice(0,200000):'',abort.signal))}
   catch(e){return json(502,{error:abort.signal.aborted?'Stopped.':e.message})}
 }
 if(req.url==='/http-tool'){
   const abort=new AbortController()
   res.on('close',()=>abort.abort())
   const {tool}=JSON.parse(body)
   const env=desktop&&!teamOrigin?(await desktop.keys.ready,desktop.connections.env()):process.env
   try{return json(200,await require('./web/runtime/remote').httpTool(env,tool&&typeof tool==='object'?tool:{},input,abort.signal))}
   catch(e){return json(502,{error:abort.signal.aborted?'Stopped.':e.message})}
 }
 if(req.url==='/tool'){
   const abort=new AbortController()
   res.on('close',()=>abort.abort())
   const {name}=JSON.parse(body)
   if(!['Read web page'].includes(name)||!input||typeof input!=='object')return json(400,{error:'Choose a built-in tool.'})
   try{return json(200,await require('./web/runtime/remote').builtinTool(name,input,abort.signal))}
   catch(e){return json(502,{error:abort.signal.aborted?'Stopped.':e.message})}
 }
 if(req.url==='/mcp'){
   const abort=new AbortController()
   res.on('close',()=>abort.abort())
   // On the desktop, MCP servers added in Connections join the server settings.
   const env=desktop&&!teamOrigin?(await desktop.keys.ready,desktop.connections.env()):process.env
   try{return json(200,await require('./web/runtime/remote').mcpRequest(env,JSON.parse(body).name,input,abort.signal))}
   catch(e){return json(502,{error:/^(MCP |Use HTTPS|Set STUDIO_|Select an approved|Choose an MCP|Provide the inputs)|reported an error: /.test(e.message)?e.message:'Could not connect to the configured MCP service.'})}
 }
 if(req.url==='/research'){
   const abort=new AbortController()
   res.on('close',()=>abort.abort())
   try{if(focus==='News search')return json(200,await require('./web/runtime/remote').newsSearch(input,abort.signal))
   if(focus)return json(200,await require('./web/runtime/remote').paperSearch(input,focus,abort.signal));if(desktop)await desktop.keys.ready;return json(200,await require('./web/runtime/remote').webResearch(input,key||saved('Tavily')||(!teamOrigin&&process.env.TAVILY_API_KEY),abort.signal,options&&typeof options==='object'?options:{}))}
   catch(error){return json(502,{error:error.message})}
 }
 // Whisper on this computer: install and status, from the Chat input settings.
 if(req.url==='/speech'){
   try{return json(200,await require('./backend/speech').command(action,{id:JSON.parse(body).id}))}
   catch(e){return json(400,{error:e.message})}
 }
 // Z-Image Turbo on this computer: install and status, from the Chat output settings.
 if(req.url==='/imagegen'){
   try{return json(200,await require('./backend/imagegen').command(action))}
   catch(e){return json(400,{error:e.message})}
 }
 // The Test panel's audio, as text, the same way a deployment transcribes it before the run.
 if(req.url==='/transcribe'){
   const b=JSON.parse(body),remote=require('./web/runtime/remote')
   if(!Array.isArray(b.audio)||!b.audio.length||!b.audio.every(a=>remote.attachmentKind(String(a?.type||''))==='audio'))return json(400,{error:'Attach audio to transcribe.'})
   const project={nodes:[{type:'input',accepts:['audio'],transcribe:b.transcribe}]}
   const abort=new AbortController()
   res.on('close',()=>abort.abort())
   try{
     const list=remote.checkAttachments(b.audio,project)
     const env={OPENAI_API_KEY:typeof key==='string'&&key||saved('OpenAI')||undefined,...(teamOrigin?{}:{speechUrl:(id,signal)=>require('./backend/speech').url(id,signal)})}
     return json(200,{heard:await remote.transcribeAudio(list,project,env,abort.signal)})
   }catch(e){return json(400,{error:e.message})}
 }
 if(req.url==='/device'){
   await local.readyGPU
   try{return json(200,await local.command(action,{model,setup,source,vision:JSON.parse(body).vision}))}
   catch(e){return json(400,{error:e.message})}
 }
 if(provider==='On device'){
   if(teamOrigin)return json(400,{error:'On-device models require the Windows edition. Choose a hosted model instead.'})
   const abort=new AbortController()
   res.on('close',()=>abort.abort())
   const user=(passages?'Reference material:\n'+passages+'\n\n':'')+input
   try{
     // Attached images go to the model's vision; PDF files go in as their text.
     const files=images&&require('./web/runtime/remote').attachmentParts('On device',await require('./backend/pdf-text').localAttachments(images,local.attachmentRoom(model)))
     const messages=[{role:'system',content:instructions+'\nUse the retrieved passages as reference material.'},
       ...(history||[]).flatMap(([user,assistant])=>[{role:'user',content:user},{role:'assistant',content:assistant}]),
       {role:'user',content:files?[{type:'text',text:user},...files]:user}]
     return json(200,await local.generate(model,messages,abort.signal,{temperature,limit,json:format}))}
   catch(e){return json(503,{error:e.message})}
 }
 if(!providerKey(provider))return json(400,{error:'Choose a supported model provider.'})
 if(typeof model!=='string'||!model.match(/^[\w./:-]{1,150}$/))return json(400,{error:'Check the model ID in Models.'})
 if(desktop)await desktop.keys.ready
 const token=key||saved(provider)||(!teamOrigin&&process.env[providerKey(provider)])
 if(!token)return json(400,{error:(provider==='Anthropic'?'Claude':provider)+' isn’t connected yet. Open Models and add your key.'})
 const abort=new AbortController()
 res.on('close',()=>abort.abort())
 // Streamed replies switch to one JSON object per line after the first text arrives. Earlier failures stay plain JSON.
 let answer,usage,started=false
 const line=obj=>res.write(JSON.stringify(obj)+'\n')
 const onDelta=stream===true?text=>{
   if(!started){res.writeHead(200,{'Content-Type':'application/x-ndjson','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});started=true}
   line({delta:text})
 }:undefined
 const reply=(status,obj)=>{if(!started)return json(status,obj);line(obj);res.end()}
 // Long answers get more time: a reasoning model writing a full report can take several minutes. DeepSeek also
 // reasons before it answers (see the room in chatCompletion), so its time allows for that too.
 const answerTokens=Number(limit)||0,allowed=answerTokens+(provider==='DeepSeek'?Math.max(16384,Math.min(2*answerTokens,32768)):0)
 const seconds=Math.max(config.cloudAnswerSeconds,Math.ceil(allowed/40))
 try{({answer,usage}=await chatCompletion({provider,model,instructions,input,passages,history,temperature,limit,tools,json:format,images},token,AbortSignal.any([abort.signal,AbortSignal.timeout(seconds*1000)]),undefined,onDelta))}
 catch(e){
   if(e.name==='TimeoutError'&&!abort.signal.aborted)return reply(504,{error:'The model did not finish within '+seconds+' seconds. Lower the output limit, choose a faster model or raise STUDIO_CLOUD_ANSWER_SECONDS.'})
   if(e.status)return reply(502,{error:failure(provider,model,e.status,e.data)})
   if(/can't (?:read|see) (?:images|PDF)/.test(e.message))return reply(400,{error:e.message})
   if(/^(?:Claude|OpenAI|Gemini|DeepSeek|OpenRouter|Hugging Face) (?:declined|reached|stopped)/.test(e.message))return reply(502,{error:e.message})
   if(started)return reply(502,{error:'The reply stopped early. Try again.'})
   throw e
 }
 if(typeof answer!=='string'||!answer.trim())return reply(502,{error:'No text returned. Try a different chat model.'})
 const tokens=usageTokens(usage)
 reply(200,{answer,...(tokens?{usage:tokens}:{})})
 }catch{if(res.headersSent)res.end();else json(502,{error:'Model request failed. Check the connection and try again.'})}
}
module.exports=handle
if(require.main===module){
 // The team edition is Sentinel Studio Pro, a separate commercial package installed in the pro folder.
 if(hosted&&!fs.existsSync(require('node:path').join(__dirname,'pro','team.js'))){console.error('The team edition needs Sentinel Studio Pro in the pro folder. See docs/Editions.md.');process.exit(1)}
 const handler=hosted?require('./pro/team').teamHandler(handle,process.env.STUDIO_URL):handle
 const bind=hosted&&process.env.STUDIO_CONTAINER==='1'?'0.0.0.0':'127.0.0.1'
 const server=http.createServer(handler)
 server.listen(port,bind,()=>console.log('Sentinel Studio '+(process.env.STUDIO_URL||'http://127.0.0.1:'+server.address().port)))
 try{if(releases?.shared())shareOnNetwork()}catch{}
}

