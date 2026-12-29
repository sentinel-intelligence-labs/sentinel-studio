const http=require('node:http'),fs=require('node:fs'),crypto=require('node:crypto')
// Ports, folders and time limits: backend/config.js, set in studio.config.json or environment variables.
const {config}=require('./backend/config')
const port=config.port
// Commands of agents, in Studio and in agents shared from this computer, read it from the environment.
if(config.shellVariables)process.env.SHELL_VARIABLES=config.shellVariables
const hosted=!!process.env.STUDIO_URL
const local=hosted?null:require('./backend/local')

// Local deployments live in the data folder so they survive installing a new version. Older versions kept them next to the app.
function releaseFolder(){
 const path=require('node:path'),target=path.join(dataDir,'releases'),old=path.join(__dirname,'studio-data','releases')
 // Older installs kept local deployments beside server.js. They move to the default data folder only: a folder chosen
 // with STUDIO_DATA (a second profile, a test) starts empty.
 try{if(!process.env.STUDIO_DATA&&!fs.existsSync(target)&&fs.existsSync(old)&&path.resolve(old)!==path.resolve(target))fs.cpSync(old,target,{recursive:true})}
 catch{console.error('Could not move local deployments to '+target+'. Copy the releases folder there manually.')}
 return target
}
// Shared local agents are served on the next port to the local network. Only /apps/<id> with a share code answers there.
const networkPort=config.sharePort
let network
function shareOnNetwork(){
 if(network||hosted||!keepRunning.on)return
 network=require('node:http').createServer((req,res)=>releases.network(req,res).catch(()=>{if(!res.headersSent)res.writeHead(500);res.end()}))
 network.on('error',e=>{console.error('Network sharing is unavailable: '+e.message);network=null})
 network.listen(networkPort,'0.0.0.0',()=>console.log('Sharing local agents on port '+networkPort))
}
function networkAddresses(){
 return Object.values(require('node:os').networkInterfaces()).flat().filter(a=>a&&a.family==='IPv4'&&!a.internal).map(a=>'http://'+a.address+':'+networkPort)
}
const remote=require('./web/runtime/remote'),{chatCompletion,providerKey,usageTokens}=remote
// MCP servers started with npx get npm first when Studio's Node has none; they stop when Studio exits.
require('./web/runtime/mcp-stdio').setMcpPrepare(args=>require('./backend/npm').prepareMcpProgram(args))
remote.setDatabaseDrivers((name,version)=>require('./backend/drivers').loadDriver(name,version))
// Desktop keeps projects and remembered keys in a per-user folder that survives installing a new version.
// The team server has its own storage.
const dataDir=config.dataFolder
const desktop=hosted?null:{store:require('./backend/storage').workspaceStore(dataDir),keys:require('./backend/keys').keyStore(dataDir)}
if(desktop)desktop.connections=require('./backend/connections').connections(dataDir,desktop.keys)
const releases=hosted?null:require('./backend/releases')(local,releaseFolder(),async()=>{await desktop.keys.ready;return {...desktop.connections.env(),connectorStore:desktop.connections.accountStore}},()=>shareOnNetwork(),()=>sandbox(),()=>stopWhenClosed.on)
// Autonomous agents' workspaces and code sandbox, created on first use.
let agentSandboxes
const sandbox=()=>agentSandboxes??=require('./backend/sandbox').sandboxes(config.localFolder)
// Access checks, served files and page headers: backend/security.js.
const security=require('./backend/security')
const {rememberSecrets,hideSecrets}=require('./web/runtime/security')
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
 if(Array.isArray(data))data=data[0] // Gemini's compatible endpoint wraps its error in a list.
 const reason=String(data?.error?.message||data?.error||data?.message||'')
 // Only return known diagnostics. Upstream error text can echo private inputs.
 if(status===401||/api.key not valid|invalid.*api.key|invalid x-api-key/i.test(reason))return prefix+'Authentication failed. Replace the key in Models.'
 if(status===403)return prefix+(provider==='Hugging Face'?'Check token permissions for Inference Providers and access to this model.':'Check your project permissions for this model.')
 if(status===402||/insufficient.quota|credits exhausted/i.test(reason))return prefix+'Check your account credits and billing.'
 if(status===429)return prefix+'Request limit reached. Wait before retrying or check your quota.'
 if(status>=500)return prefix+'The service could not complete this request. Try again later.'
 if(/context.length|too many tokens|maximum context|input too long/i.test(reason))return prefix+'Shorten the question, instructions or connected notes.'
 if(status===404||/model.*(not supported|unsupported|not found|not available|does not exist|not deployed)|no (inference )?provider/i.test(reason)){
   // A retired model's error can name its replacement ("use models/gemini-4-carbon"); only a model ID is passed on.
   const next=reason.match(/\buse (?:models\/)?([a-z][a-z0-9.]*(?:-[a-z0-9.]+)+)\b/i)?.[1]
   return prefix+model+' is unavailable for this request. '+(next&&next!==model&&next.length<=80?provider+' suggests '+next+'. Choose it in Models.':'Choose another chat model in Models.')
 }
 if(/max_tokens|max_completion_tokens/i.test(reason))return prefix+'This model rejected the output token settings. Try another chat model.'
 return prefix+'The request was rejected for '+model+'. Check the chat model ID and input size.'
}

// A request passes three steps in handle: Studio's own pages and files, then the checks every POST request
// shares, then the route in the table below. Each route receives the request context c: the request and
// response, json(status,obj), the parsed body as data with its common fields, and the caller's keys.

// ---- Pages and files

// The desktop page's remembered projects and keys. The team edition keeps its own.
async function sessionScript({res,teamOrigin}){
 res.writeHead(200,{'Content-Type':'text/javascript','Cache-Control':'no-store'})
 if(!desktop||teamOrigin)return res.end('window.studioTeam=null')
 let disk
 try{await desktop.keys.ready;disk={...desktop.store.load(),keys:desktop.keys.list(),envKeys:Object.entries({Anthropic:'ANTHROPIC_API_KEY',Gemini:'GEMINI_API_KEY',DeepSeek:'DEEPSEEK_API_KEY',OpenRouter:'OPENROUTER_API_KEY',OpenAI:'OPENAI_API_KEY','Hugging Face':'HF_TOKEN',Tavily:'TAVILY_API_KEY',GitHub:'GITHUB_TOKEN',Telegram:'TELEGRAM_BOT_TOKEN','Slack bot':'SLACK_BOT_TOKEN','Slack app':'SLACK_APP_TOKEN'}).filter(([,v])=>process.env[v]).map(([k])=>k),customEndpoints:[...new Set([...desktop.connections.summary().models.map(m=>m.name),...require('./backend/connections').customServers(process.env)])],folder:dataDir}}
 catch{disk={error:'Could not read workspace.json in the Studio data folder. Restore workspace.previous.json or move the file aside, then reload.'}}
 return res.end('window.studioTeam=null;window.studioDisk=JSON.parse('+JSON.stringify(JSON.stringify(disk))+')'+(stopWhenClosed.on?'\n'+require('./backend/open-windows').pageScript:''))
}
async function hfModels({res,json}){
 res.setHeader('Cache-Control','no-store')
 try{return json(200,{models:await liveModels()})}
 catch{return json(503,{error:'Could not load the Hugging Face catalog.'})}
}
// GET addresses answered before Studio's files. Network sharing is for local deployments on the desktop.
const pageRoutes={
 '/studio-status':({json})=>json(200,{studio:'pilot-1',version:require('./backend/updates').currentVersion(__dirname)}),
 '/network':({json,teamOrigin})=>!teamOrigin&&releases?json(200,{addresses:networkAddresses(),listening:!!network}):json(403,{error:'Request denied'}),
 '/session.js':sessionScript,
 '/hf-models':hfModels}
// Files an autonomous agent shared. The run id in the address is random and unguessable.
function agentFile({req,res,json}){
 const [, , id,...rest]=req.url.split('?')[0].split('/')
 try{
   const file=sandbox().read(id,rest.map(decodeURIComponent).join('/'))
   const name=file.name.split('/').pop(),ext=(name.match(/\.([a-z0-9]+)$/i)?.[1]||'').toLowerCase()
   const types={xlsx:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',csv:'text/csv',json:'application/json',txt:'text/plain',md:'text/markdown',png:'image/png',mp4:'video/mp4',svg:'image/svg+xml',pdf:'application/pdf',html:'text/html',docx:'application/vnd.openxmlformats-officedocument.wordprocessingml.document'}
   res.writeHead(200,{'Content-Type':(types[ext]||'application/octet-stream'),'Content-Disposition':'attachment; filename="'+name.replace(/[^\w.\- ]/g,'_')+'"','X-Content-Type-Options':'nosniff','Content-Security-Policy':"sandbox; default-src 'none'",'Cache-Control':'no-store'})
   return res.end(file.data)
 }catch(e){return json(404,{error:e.message})}
}
async function saveWorkspace({req,json,host}){
 if(!security.sameOrigin(req,'http://'+host))return json(403,{error:'Request denied'})
 let text=''
 req.setEncoding('utf8')
 for await(const chunk of req){text+=chunk;if(text.length>desktop.store.limit)return json(413,{error:'Workspace too large.'})}
 try{
   const result=desktop.store.save(text,req.headers['if-match'])
   if(result.conflict)return json(409,{error:'Workspace changed in another window.'})
   if(result.invalid)return json(400,{error:'Invalid workspace.'})
   if(result.missing)return json(422,{error:'Documents missing.',missing:result.missing})
   return json(200,result)
 }catch{return json(500,{error:'Cannot write to the Studio data folder.'})}
}
// One long document text from a knowledge block, kept apart from the workspace file (see backend/storage.js).
async function saveDocument({req,json,host}){
 if(!security.sameOrigin(req,'http://'+host))return json(403,{error:'Request denied'})
 let text=''
 req.setEncoding('utf8')
 for await(const chunk of req){text+=chunk;if(text.length>desktop.store.documentLimit)return json(413,{error:'This document is too large.'})}
 try{return json(200,{id:desktop.store.putDocument(text)})}
 catch{return json(500,{error:'Cannot write to the Studio data folder.'})}
}

// ---- Shared helpers for the POST routes

// Stops the work when the page closes the request.
function stopOnClose(res){
 const abort=new AbortController()
 res.on('close',()=>abort.abort())
 return abort.signal
}
// Settings for actions, HTTP tools and MCP servers. On the desktop, Connections join the server environment.
async function serviceEnv(teamOrigin){
 if(!desktop||teamOrigin)return process.env
 await desktop.keys.ready
 const env=desktop.connections.env()
 rememberSecrets(env)
 return env
}
// The provider and model a chat or agent run names.
function modelProblem(provider,model){
 if(provider!=='On device'&&provider!=='Custom'&&!providerKey(provider))return 'Choose a supported model provider.'
 if(typeof model!=='string'||!model.match(/^[\w./:-]{1,150}$/))return 'Check the model ID in Models.'
}
const notConnected=provider=>(provider==='Anthropic'?'Claude':provider)+' isn’t connected yet. Open Models and add your key.'
const deviceOnly='On-device models run in Studio on your own computer. Choose a hosted model instead.'
// Any number of tools, each with its own id. Tool plugins send their input schema, which the provider receives as is.
function toolsProblem(tools,format){
 const param=p=>typeof p?.name==='string'&&/^[A-Za-z_][\w-]{0,63}$/.test(p.name)&&(p.description===undefined||typeof p.description==='string'&&p.description.length<=300)
 const schemaOk=s=>s===undefined||s&&typeof s==='object'&&!Array.isArray(s)&&s.type==='object'&&JSON.stringify(s).length<=8000
 if(tools!==undefined&&!(Array.isArray(tools)&&new Set(tools.map(t=>t?.id)).size===tools.length&&tools.every(t=>Number.isSafeInteger(t?.id)&&t.id>0&&typeof t.description==='string'&&t.description.length<=600&&(t.params===undefined||Array.isArray(t.params)&&t.params.length<=16&&t.params.every(param))&&schemaOk(t.schema))))return 'Check the tool list.'
 if(format!==undefined&&!(format&&typeof format==='object'&&typeof format.schema==='object'&&JSON.stringify(format).length<=20000))return 'Check the output format.'
}
const settingsProblem=(limit,temperature)=>(limit!==undefined&&(!Number.isInteger(limit)||limit<1||limit>16384))||(temperature!==undefined&&!(typeof temperature==='number'&&temperature>=0&&temperature<=2))

// ---- Settings: connections, sources, keys and model lists

async function changeConnections({req,json,data,teamOrigin}){
 if(!desktop||teamOrigin)return json(403,{error:'Connections are managed by the server administrator.'})
 await desktop.keys.ready
 // Google and Microsoft send the browser back to this Studio after sign-in.
 if(data?.action==='oauth-start'||data?.action==='mcp-signin')data.redirect='http://localhost:'+(port||req.socket.localPort)+'/oauth/callback'
 try{return json(200,await desktop.connections.change(data))}
 catch(e){return json(422,{error:e.message})}
}
async function readSources({res,json,data,action,teamOrigin}){
 if(!desktop||teamOrigin||hosted)return json(403,{error:'Connected folders and web pages are available in the desktop edition. Upload documents instead.'})
 const signal=stopOnClose(res),{path:folder,url,pages}=data,sources=require('./backend/sources')
 try{return json(200,action==='pick'?{path:await sources.pickFolder(signal)}:action==='folder'?await sources.readFolder(folder,signal):await sources.readPages(url,pages,signal))}
 catch(e){return json(422,{error:signal.aborted?'Stopped.':e.message})}
}
async function changeKeys({json,action,provider,key,teamOrigin}){
 if(!desktop||teamOrigin)return json(403,{error:'Keys can only be remembered by the desktop edition.'})
 try{return json(200,await desktop.keys.change(action,provider,key))}
 catch(e){return json(422,{error:e.message})}
}
async function listModels({json,provider,key,secret,data,teamOrigin}){
 // A custom endpoint lists what its server offers at /models, next to /chat/completions.
 if(provider==='Custom'){
   let endpoint
   try{endpoint=remote.customEndpoint(await serviceEnv(teamOrigin),String(data.name||'')+':x')}catch(e){return json(400,{error:e.message})}
   try{
     const response=await fetch(endpoint.url.replace(/\/chat\/completions$/,'/models'),{headers:endpoint.key?{Authorization:'Bearer '+endpoint.key}:{},redirect:'error',signal:AbortSignal.timeout(15000)})
     const body=await response.json().catch(()=>({}))
     if(!response.ok)return json(502,{error:failure(endpoint.name,'',response.status,body)})
     const list=Array.isArray(body.data)?body.data:Array.isArray(body.models)?body.models:[]
     return json(200,{models:[...new Set(list.map(m=>String(m.id||m.name||'')).filter(id=>/^[\w./:@-]{1,200}$/.test(id)))].sort(),names:{},source:'provider'})
   }catch{return json(502,{error:'Could not reach the '+endpoint.name+' model server. Check that it is running and its address.'})}
 }
 if(!['Anthropic','Gemini','DeepSeek','OpenAI','OpenRouter'].includes(provider))return json(400,{error:'Choose Claude, Gemini, OpenAI, DeepSeek or OpenRouter.'})
 const modelCatalog=require('./backend/model-catalog')
 // OpenRouter publishes its models, with names and prices, without a key.
 if(provider==='OpenRouter'){
   try{return json(200,{...modelCatalog.openRouter(await (await fetch('https://openrouter.ai/api/v1/models',{redirect:'error',signal:AbortSignal.timeout(15000)})).json()),source:'provider'})}
   catch{return json(502,{error:'Could not load the OpenRouter model list.'})}
 }
 const token=await secret(provider,key,providerKey(provider))
 // The public catalog names and dates models. Without a key, its latest chat models are the list.
 let known=[]
 try{known=modelCatalog.released(await modelCatalog.load(),provider)}catch{}
 if(!token){
   const list=modelCatalog.chat(known,provider)
   if(!list.length)return json(502,{error:'Could not load the latest models. Paste your key to list them.'})
   return json(200,{models:list.map(m=>m.id),names:modelCatalog.names(list),source:'catalog'})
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
   const ids=modelCatalog.order([...new Set(list.map(m=>m.id))],known)
   // What else the key can make (images, video, speech), so Models shows it before a run finds out.
   let abilities
   if(provider==='OpenAI')abilities=remote.keyAbilities('OpenAI',data?.data)
   if(provider==='Gemini')try{
     const native=await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000',{headers:{'x-goog-api-key':token},redirect:'error',signal:AbortSignal.timeout(15000)})
     if(native.ok)abilities=remote.keyAbilities('Gemini',(await native.json()).models)
   }catch{}
   return json(200,{models:ids,names:{...modelCatalog.names(known),...Object.fromEntries(list.filter(m=>m.name).map(m=>[m.id,m.name]))},source:'provider',...(abilities?{abilities}:{})})
 }catch{return json(502,{error:'Could not load the '+provider+' model list.'})}
}

// ---- Code blocks and autonomous agents

async function runFunction({res,json,data,action,input,teamOrigin}){
 if(teamOrigin||hosted)return json(403,{error:'Use the desktop edition for code blocks.'})
 const runtime=require('./backend/functions.cjs'),signal=stopOnClose(res)
 try{
   if(action==='status')return json(200,{ready:runtime.ready()})
   if(action==='install')return json(200,await runtime.configure())
   return json(200,{output:await runtime.run(data.op,data.source,input,signal)})
 }catch(e){return json(422,{error:e.message})}
}
// An agent run's request, checked before any work starts. Returns what to fix, if anything.
function agentProblem({data:{task,skills=[],blocks=[],documents=[],files,turns,toolLimit,extensions},history,instructions}){
 if(extensions!=null&&(typeof extensions!=='object'||JSON.stringify(extensions).length>12000))return 'Check agent capabilities.'
 if(toolLimit!==undefined&&(!Number.isSafeInteger(toolLimit)||toolLimit<0))return 'Check the tool call limit.'
 if(typeof task!=='string'||!task.trim()||task.length>20000)return 'Write a task of up to 20,000 characters.'
 // The conversation is compacted to the model's context window before it is sent; this only bounds the request.
 if(history!==undefined&&!(Array.isArray(history)&&history.length<=400&&history.every(t=>Array.isArray(t)&&t.length===2&&t.every(v=>typeof v==='string'))&&history.flat().reduce((n,v)=>n+v.length,0)<=4e6))return 'Check the conversation history.'
 if(!(Array.isArray(skills)&&skills.length<=20&&skills.every(s=>s&&typeof s.name==='string'&&s.name.length<=80&&typeof s.guide==='string'&&s.guide.length<=30000&&(s.description===undefined||typeof s.description==='string'))))return 'Check the skills.'
 if(!(Array.isArray(blocks)&&blocks.length<=40&&JSON.stringify(blocks).length<=200000))return 'Check the tools.'
 // Data files attached to the chat: name and base64 content, up to ten and 25 MB in all.
 if(files!==undefined&&!(Array.isArray(files)&&files.length<=10&&files.every(f=>f&&typeof f.name==='string'&&f.name.length<=120&&typeof f.data==='string'&&/^[A-Za-z0-9+/=]*$/.test(f.data))&&files.reduce((n,f)=>n+f.data.length,0)<=34e6))return 'Attach up to ten files, 25 MB in all.'
 if(!(Array.isArray(documents)&&documents.length<=20&&documents.every(d=>d&&typeof d.name==='string'&&typeof d.text==='string')&&JSON.stringify(documents).length<=2000000))return 'Check the attached documents.'
 if(turns!==undefined&&!(Number.isInteger(turns)&&turns>=1&&turns<=60))return 'Allow 1 to 60 steps.'
 if(typeof instructions!=='string'&&instructions!==undefined)return 'Check the instructions.'
}
// Shell commands and browser steps that wait for the person's Allow or Deny, by request id.
const approvals=new Map()
// Messages for autonomous tasks that are running, by the run id each task's stream starts with.
const agentInboxes=new Map()
// Each request is shown in the chat and waits for Allow or Deny; an unanswered request is denied after 10 minutes,
// and when the chat stops.
function askPerson(signal,line){
 return request=>new Promise(resolve=>{
   const id=crypto.randomBytes(16).toString('hex')
   const done=allow=>{clearTimeout(timer);approvals.delete(id);signal.removeEventListener('abort',deny);line({event:{type:'approval',id,status:allow?'allowed':'denied',...(typeof allow==='string'?{answer:allow}:{})}});resolve(allow)}
   const deny=()=>done(false),timer=setTimeout(deny,600000)
   approvals.set(id,done);signal.addEventListener('abort',deny,{once:true})
   line({event:{type:'approval',id,status:'waiting',...request}})
 })
}
// PowerShell and Bash on this computer, in desktop Studio only. approve, from the agent, applies its Approvals setting.
function approvedShell(signal,line){
 const ask=askPerson(signal,line)
 return ({cwd,emit,signal:taskSignal,approve})=>require('./web/runtime/shell').createShell({cwd,emit,signal:taskSignal,approve:approve||ask})
}
// A web browser on this computer, in desktop Studio only, with its own profile in the Studio data folder.
function approvedBrowser(signal,line){
 const ask=askPerson(signal,line)
 return ({signal:taskSignal,approve})=>require('./web/runtime/browser').createBrowser({profile:require('node:path').join(dataDir,'browser'),signal:taskSignal,approve:approve||ask})
}
// The screen, mouse and keyboard of this computer, in desktop Studio only.
function approvedComputer(signal,line){
 const ask=askPerson(signal,line)
 return ({signal:taskSignal,approve})=>require('./web/runtime/computer').createComputer({signal:taskSignal,approve:approve||ask})
}
async function runAgent(c){
 const {res,json,data:b,action,teamOrigin,provider,key,instructions,history,limit,temperature,saved,secret}=c
 let {model}=c
 let {images}=c
 const sb=sandbox(),supported=!!require('./web/runtime/workspace').sandboxPins().wasmtime[process.platform+'-'+process.arch]&&!teamOrigin&&!hosted
 if(action==='checkpoint'&&!teamOrigin&&!hosted){
   const state=typeof b.resume==='string'&&sb.validId(b.resume)&&sb.loadState(b.resume)
   return json(200,{available:!!state})
 }
 if(action==='status')return json(200,{code:supported&&sb.ready(),data:supported&&sb.dataReady(),supported,browser:supported&&!!require('./web/runtime/browser').findBrowser()})
 if(action==='install'){
   if(!supported)return json(403,{error:teamOrigin||hosted?'The code sandbox runs in Studio on your computer.':'The code sandbox is not available for this operating system.'})
   try{await sb.prepare();return json(200,{code:true,data:sb.dataReady(),supported})}catch(e){return json(422,{error:e.message})}
 }
 // A message the person adds while an autonomous task runs: the agent reads it at its next step.
 if(action==='steer'){
   const box=agentInboxes.get(b.run),text=typeof b.text==='string'?b.text.trim().slice(0,8000):''
   if(!box)return json(404,{error:'This task has ended. Send the message again to start a new one.'})
   if(!text)return json(400,{error:'Write a message.'})
   if(box.length>=20)return json(429,{error:'The agent has not read your earlier messages yet.'})
   box.push(text)
   return json(200,{ok:true})
 }
 // The person's answer to a step the agent wants to take (Allow or Deny), or to its question (the answer's text).
 if(action==='approve'){
   const decide=approvals.get(b.id)
   if(!decide)return json(404,{error:'This request has ended.'})
   decide(typeof b.answer==='string'?b.answer.slice(0,2000):b.allow===true)
   return json(200,{ok:true})
 }
 if(b.resume&&(!sb.validId(b.resume)||!sb.loadState(b.resume)))return json(409,{error:'This saved task is no longer available. Start a new task.'})
 const problem=agentProblem(c)
 if(problem)return json(400,{error:problem})
 const {task,skills=[],blocks=[],documents=[],files,turns,toolLimit,code:allowCode}=b
 const device=provider==='On device'
 if(device&&teamOrigin)return json(400,{error:deviceOnly})
 const wrongModel=modelProblem(provider,model)
 if(wrongModel)return json(400,{error:wrongModel})
 let token=device?'':provider==='Custom'?'':await secret(provider,key,providerKey(provider)),url
 if(provider==='Custom'){
   try{({url,key:token,model}=remote.customEndpoint(await serviceEnv(teamOrigin),model))}catch(e){return json(400,{error:e.message})}
 }else if(!device&&!token)return json(400,{error:notConnected(provider)})
 // The project's image engine, checked the same way as in a deployment.
 const draw=b.draw&&remote.imageMaker({nodes:[{type:'agent',toolMode:'Autonomous'},{type:'output',returns:['images'],draw:b.draw.engine,drawModel:b.draw.model}]})
 // The project's video engine, the same way.
 const film=b.film&&remote.videoMaker({nodes:[{type:'agent',toolMode:'Autonomous'},{type:'output',returns:['videos'],film:b.film.engine,filmModel:b.film.model}]})
 // A test run goes on until it ends or the person stops it (closing the chat stops it too).
 const signal=stopOnClose(res)
 const env=await serviceEnv(teamOrigin)
 const hooks={builtin:(name,input)=>remote.builtinTool(name,input,signal),
   search:(q,s,focus)=>focus==='News search'?remote.newsSearch(q,signal):remote.paperSearch(q,focus,signal),
   mcp:(name,input)=>remote.mcpRequest(env,name,input,signal),http:(tool,input)=>remote.httpTool(env,tool,input,signal),database:(request,input)=>remote.databaseRequest(env,request,input,signal),connector:(request,input)=>remote.connectorRequest(env,request,input,signal,accountStore(teamOrigin)),
   // Code tools run in the sandbox on this computer; a team server has no sandbox.
   ...(teamOrigin||hosted?{}:{script:(op,source,input,s)=>require('./backend/functions.cjs').run(op,source,input,s||signal)})}
 // Service keys: one entered for this session, else one saved on this computer, else the server environment.
 const services=b.serviceKeys
 if(services!==undefined&&!(services&&typeof services==='object'&&Object.entries(services).every(([k,v])=>k==='Tavily'&&(v==null||typeof v==='string'&&v.length<=400))))return json(400,{error:'Check the service keys.'})
 const tavily=await secret('Tavily',services?.Tavily,'TAVILY_API_KEY')
 // A local model reads attached PDF files as text extracted here.
 if(device&&images)try{images=await require('./backend/pdf-text').localAttachments(images,local.attachmentRoom(model))}catch(e){return json(400,{error:e.message})}
 // A local agent step may write as much as the model's context holds, unless the agent sets an output limit.
 let turn=device?async r=>{
   const out=await local.generate(model,remote.agentMessages({...r,provider:'On device'}),signal,{tools:r.tools.map(t=>({type:'function',function:{name:t.name,description:t.description,parameters:t.schema}})),limit:limit||Infinity,temperature:temperature??0.2,onTokens:r.onTokens})
   return remote.agentReply(out.message,out.usage)
 }:r=>remote.agentTurn({...r,provider,model,limit,temperature},token,AbortSignal.any([signal,AbortSignal.timeout(Math.max(config.cloudAnswerSeconds,180)*1000)]),url)
 // The agent's helper model for side work (summaries, the Approve for me reviewer): a cloud model with its key.
 // When it is not usable, or fails, the agent's own model does that work.
 let helper=null
 const h=b.helper
 if(h&&typeof h.provider==='string'&&typeof h.model==='string'&&!['On device','Custom'].includes(h.provider)&&!modelProblem(h.provider,h.model)){
   const hToken=await secret(h.provider,typeof h.key==='string'?h.key:undefined,providerKey(h.provider)).catch(()=>'')
   if(hToken)helper=r=>remote.agentTurn({...r,provider:h.provider,model:h.model,limit:1500,temperature:0},hToken,AbortSignal.any([signal,AbortSignal.timeout(180000)]))
 }
 const ownTurn=turn
 turn=r=>r.helper&&helper?helper(r).catch(e=>{if(signal.aborted)throw e;return ownTurn(r)}):ownTurn(r)
 res.writeHead(200,{'Content-Type':'application/x-ndjson','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'})
 const line=obj=>{if(!res.writableEnded)res.write(JSON.stringify(obj)+'\n')}
 const shell=supported&&b.extensions?.shell===true?approvedShell(signal,line):undefined
 const browser=supported&&b.extensions?.browser===true?approvedBrowser(signal,line):undefined
 const computer=supported&&b.extensions?.computer===true?approvedComputer(signal,line):undefined
 const run=crypto.randomBytes(12).toString('hex'),inbox=[]
 agentInboxes.set(run,inbox)
 line({event:{type:'run',id:run}})
 try{
   const result=await require('./web/runtime/autonomy').agentTask({task,images,history:history||[],instructions:instructions||'',skills,blocks,documents,files,extensions:b.extensions,hasRules:b.hasRules===true,...(require('./web/runtime/engine').approvalModes.includes(b.approvals)?{approvals:b.approvals}:{}),...(b.approvalRules?{approvalRules:require('./web/runtime/engine').approvalRules(b.approvalRules)}:{}),...(b.planFirst===true?{planFirst:true}:{}),...(typeof b.resume==='string'?{resume:b.resume}:{}),...(b.share===false?{share:false}:{}),...(draw?{draw}:{}),...(film?{film}:{}),toolLimit,steps:turns,code:allowCode!==false&&supported,provider,model,...(typeof b.zone==='string'?{zone:b.zone.slice(0,64)}:{})},
     {turn:r=>{line({event:{type:'model'}});return turn(r)},workspaces:sb,
     // Images the agent creates, with the engine the project's Chat output names: the keys in Studio, or Z-Image here.
     generateImage:(request,how,signal)=>remote.generateImage(request,how,{OPENAI_API_KEY:typeof b.imageKey==='string'&&how.engine==='OpenAI'&&b.imageKey||saved('OpenAI')||undefined,GEMINI_API_KEY:typeof b.imageKey==='string'&&how.engine==='Gemini'&&b.imageKey||saved('Gemini')||undefined,...(teamOrigin?{}:{imageUrl:signal=>require('./backend/imagegen').url(signal)})},signal),
     // Videos the agent creates, with the key entered in Studio or saved on this computer.
     generateVideo:(request,how,signal)=>remote.generateVideo(request,how,{OPENAI_API_KEY:typeof b.filmKey==='string'&&how.engine==='OpenAI'&&b.filmKey||saved('OpenAI')||undefined,GEMINI_API_KEY:typeof b.filmKey==='string'&&how.engine==='Gemini'&&b.filmKey||saved('Gemini')||undefined},signal),
     vision:device?async id=>((await local.status()).models||[]).find(m=>m.id===id)?.vision==='ready':undefined,tavily,hooks,signal,shell,browser,computer,ask:askPerson(signal,line),inbox:()=>inbox.splice(0),emit:event=>line({event}),fileUrl:(id,name)=>'/agent-files/'+id+'/'+name.split('/').map(encodeURIComponent).join('/'),limits:{window:device?local.contextFor(model):remote.contextTokens(provider,model)}})
   const tokens=usageTokens(result.usage.input||result.usage.output?{input_tokens:result.usage.input,output_tokens:result.usage.output}:null)
   line({done:true,answer:result.answer,files:result.files,sources:result.sources,proposals:result.proposals,plan:result.plan,steps:result.steps,turns:result.turns,stopped:result.stopped,failed:result.failed,...(tokens?{usage:tokens}:{})})
 }catch(e){
   // The on-device engine runs on this computer, so its own reason is shown; provider text is filtered.
   line({error:e.status&&!device?failure(provider,model,e.status,e.data):signal.aborted?'Stopped.':hideSecrets(String(e.message||'The agent stopped unexpectedly.'),[token])})
 }finally{agentInboxes.delete(run)}
 return res.end()
}

// ---- Tools a test run calls one at a time

async function sendAction({res,json,data,input,teamOrigin}){
 const signal=stopOnClose(res),n=data.node
 if(!n||typeof n!=='object')return json(400,{error:'Choose an action.'})
 const node=Object.fromEntries(['name','value','credential','to','subject'].map(k=>[k,typeof n[k]==='string'?n[k].slice(0,500):'']))
 const env=await serviceEnv(teamOrigin)
 try{return json(200,await remote.sendAction(env,node,typeof input==='string'?input.slice(0,200000):'',signal))}
 catch(e){return json(502,{error:signal.aborted?'Stopped.':e.message})}
}
async function callHttpTool({res,json,data:{tool},input,teamOrigin}){
 const signal=stopOnClose(res),env=await serviceEnv(teamOrigin)
 try{return json(200,await remote.httpTool(env,tool&&typeof tool==='object'?tool:{},input,signal))}
 catch(e){return json(502,{error:signal.aborted?'Stopped.':e.message})}
}
async function callBuiltinTool({res,json,data:{name},input}){
 const signal=stopOnClose(res)
 if(!['Read web page'].includes(name)||!input||typeof input!=='object')return json(400,{error:'Choose a built-in tool.'})
 try{return json(200,await remote.builtinTool(name,input,signal))}
 catch(e){return json(502,{error:signal.aborted?'Stopped.':e.message})}
}
async function callMcp({res,json,data,input,teamOrigin}){
 const signal=stopOnClose(res),env=await serviceEnv(teamOrigin)
 try{return json(200,await remote.mcpRequest(env,data.name,input,signal))}
 catch(e){return json(502,{error:/^(MCP |Use HTTPS|Set STUDIO_|Select an approved|Choose an MCP|Provide the inputs|The MCP server program|Close the quote|Enter the program|Write the MCP server|An MCP server can)|reported an error: |is set by Studio for MCP/.test(e.message)?e.message:'Could not connect to the configured MCP service.'})}
}
// Text from an image or a scanned page, read on this computer. The page sends one image at a time.
async function readText({res,json,data}){
 const ocr=require('./backend/ocr')
 if(data?.languages===true)return json(200,{languages:ocr.ocrLanguages})
 if(typeof data?.image!=='string'||data.image.length>27e6||!/^[A-Za-z0-9+/=]+$/.test(data.image))return json(400,{error:'Send one image under 20 MB.'})
 try{return json(200,await ocr.readImage(Buffer.from(data.image,'base64'),data.languages,stopOnClose(res)))}
 catch(e){return json(/Choose up to|Send /.test(e.message)?400:502,{error:e.message})}
}
// An answer read aloud with OpenAI speech, for Studio's test chat. Deployed agents have their own /speak.
async function speakText({res,json,data,key,secret}){
 const text=typeof data?.text==='string'?data.text.trim():''
 if(!text||text.length>4096)return json(400,{error:'Send up to 4,096 characters to read aloud.'})
 const voice=remote.openaiVoices.includes(data.voice)?data.voice:'coral'
 const model=typeof data.model==='string'&&/^[\w.:-]{1,80}$/.test(data.model)?data.model:''
 const token=await secret('OpenAI',key,'OPENAI_API_KEY')
 if(!token)return json(400,{error:notConnected('OpenAI')})
 try{
   const audio=await remote.synthesizeSpeech(text,{engine:'OpenAI',voice,model},{OPENAI_API_KEY:token},AbortSignal.any([stopOnClose(res),AbortSignal.timeout(60000)]))
   res.writeHead(200,{'Content-Type':'audio/mpeg','Content-Length':audio.length,'Cache-Control':'no-store'});return res.end(audio)
 }catch(e){return json(502,{error:e.message})}
}
// The interface languages in web/i18n, as scripts for the page: languages.js names them and carries the chat page's
// words (deploying writes them into each chat page); <code>.js carries Studio's words in one language.
function languageScript({req,res,json}){
 const i18n=require('./web/runtime/i18n'),packs=i18n.studioPacks(),code=(req.url.match(/^\/i18n\/([\w-]+)\.js$/)||[])[1]
 const send=text=>{res.writeHead(200,{'Content-Type':'text/javascript; charset=utf-8','Content-Security-Policy':security.pagePolicy,'Cache-Control':'no-cache'});res.end(text)}
 const data=v=>JSON.stringify(v).replace(/</g,'\\u003c').replace(/\u2028/g,'\\u2028').replace(/\u2029/g,'\\u2029')
 if(code==='languages')return send('var uiLanguages='+data(i18n.uiLanguages)+'\nvar chatPageText='+data(i18n.chatPageText)+'\n')
 if(!i18n.languageCode(code)||!packs[code])return json(404,{error:'Unknown language.'})
 return send('studioCatalog('+data(code)+','+data(packs[code])+')\n')
}
// SQL tools: the server holds the connection string, so a page only names the database.
async function callDatabase({res,json,data,input,teamOrigin}){
 const signal=stopOnClose(res),env=await serviceEnv(teamOrigin)
 // The databases this server knows, with their engine and whether tools may change them; never their addresses.
 if(data?.list===true)return json(200,{databases:Object.keys(env).map(k=>k.match(/^STUDIO_DB_([A-Z0-9_]{1,40})_URL$/)?.[1]).filter(Boolean).sort().map(name=>{
   let engine='unknown'
   try{engine=remote.databaseTarget(env['STUDIO_DB_'+name+'_URL']).engine}catch{}
   return {name,engine,write:env['STUDIO_DB_'+name+'_WRITE']==='1'}
 })})
 const r=data?.request
 if(!r||typeof r!=='object'||Array.isArray(r)||typeof r.connection!=='string'||r.query!=null&&(typeof r.query!=='string'||r.query.length>20000))return json(400,{error:'Check the database request.'})
 const request={connection:r.connection,...(r.query?{query:r.query}:{}),...(r.schema===true?{schema:true}:{}),write:r.write===true}
 try{return json(200,await remote.databaseRequest(env,request,input&&typeof input==='object'&&!Array.isArray(input)?input:{},signal))}
 catch(e){return json(502,{error:e.message})}
}
// Connected accounts: Google, Microsoft 365, Notion, Jira and Confluence, GitHub. The server holds the sign-ins.
const accountStore=teamOrigin=>!teamOrigin&&desktop?desktop.connections.accountStore:undefined
async function callConnector({res,json,data,input,teamOrigin}){
 const signal=stopOnClose(res),env=await serviceEnv(teamOrigin),r=data?.request
 // Which services this server can use, and for Google and Microsoft what the sign-in allows; never a secret.
 if(data?.list===true){
   const accounts=!teamOrigin&&desktop?desktop.connections.summary().accounts:{}
   return json(200,{services:Object.entries(remote.connectorServices).map(([service,s])=>({service,name:s.name,configured:remote.connectorRequirements(service).every(k=>String(env[k]||'').trim()),...(accounts[service]?.permissions?.length?{permissions:accounts[service].permissions}:{})}))})
 }
 if(!r||typeof r!=='object'||typeof r.service!=='string'||typeof r.operation!=='string')return json(400,{error:'Check the account tool.'})
 try{return json(200,await remote.connectorRequest(env,{service:r.service,operation:r.operation},input&&typeof input==='object'&&!Array.isArray(input)?input:{},signal,accountStore(teamOrigin)))}
 catch(e){return json(502,{error:signal.aborted?'Stopped.':e.message})}
}
// The browser returns here from Google or Microsoft after the person signs in.
async function oauthCallback({req,res}){
 const words=require('./web/runtime/i18n').studioWords(req.headers['accept-language'])
 const page=(ok,text)=>{
   res.writeHead(ok?200:400,{'Content-Type':'text/html; charset=utf-8','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'",'Cache-Control':'no-store','Referrer-Policy':'no-referrer'})
   res.end('<!doctype html><html lang="'+words.code+'"><meta charset="utf-8"><title>Sentinel Studio</title><body style="font:16px system-ui;margin:15vh auto;max-width:34em;padding:0 1em"><h1 style="font-size:1.3em">'+words(ok?'Connected':'Not connected')+'</h1><p>'+words(text).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'})[c])+'</p>')
 }
 if(!desktop)return page(false,'Accounts are connected in Studio on your computer.')
 await desktop.keys.ready
 const r=await desktop.connections.finishSignIn(new URL(req.url,'http://127.0.0.1').searchParams,AbortSignal.timeout(30000))
 return page(r.ok,r.text)
}
async function research({res,json,input,focus,key,options,secret}){
 const signal=stopOnClose(res)
 try{
   if(focus==='News search')return json(200,await remote.newsSearch(input,signal))
   if(focus)return json(200,await remote.paperSearch(input,focus,signal))
   return json(200,await remote.webResearch(input,await secret('Tavily',key,'TAVILY_API_KEY'),signal,options&&typeof options==='object'?options:{}))
 }catch(error){return json(502,{error:error.message})}
}

// ---- Templates, speech, images and models on this computer

// Templates saved or imported on this computer, in the data folder's templates folder.
function userTemplates({json,data,action}){
 const store=require('./backend/templates').userTemplates(dataDir)
 try{
   if(action==='list')return json(200,{templates:store.list(),folder:store.folder})
   if(action==='save')return json(200,{file:store.save(data.template)})
   if(action==='delete'){store.remove(data.file);return json(200,{deleted:true})}
   return json(400,{error:'Unknown action.'})
 }catch(e){return json(400,{error:e.message})}
}
// The community catalog: lists shared templates, tool files and skills, and reads one checked against its hash.
async function communityCatalog({json,data,action,teamOrigin}){
 // The template gallery reads Studio's own catalog, quickly; browsing and other catalogs wait longer.
 const quick=data.quick===true,signal=AbortSignal.timeout(quick?6000:30000)
 // A team server shows the templates of Studio's own catalog; other catalogs and installing are for the desktop.
 if((teamOrigin||hosted)&&data.source)return json(403,{error:'Use Studio on your computer to browse other catalogs.'})
 try{
   const store=require('./backend/catalog').catalog({root:__dirname,cache:require('node:path').join(dataDir,'catalog-cache'),local:process.env.STUDIO_CATALOG==='local'})
   if(action==='list')return json(200,await store.list(data.source,signal,{quick}))
   if(action==='get')return json(200,await store.get(data.source,String(data.id||''),signal))
   return json(400,{error:'Unknown action.'})
 }catch(e){return json(400,{error:signal.aborted?'The catalog took too long to answer.':e.message})}
}
// Skills → From a link: one skill file to add, or the skills a GitHub folder or JSON list offers.
async function skillLink({json,data,secret}){
 const signal=AbortSignal.timeout(30000)
 try{return json(200,await require('./web/runtime/skill-links').skillLinks({signal,github:await secret('GitHub',null,'GITHUB_TOKEN')})(String(data.address||'').slice(0,2000)))}
 catch(e){return json(400,{error:signal.aborted?'The link took too long to answer.':e.message})}
}
// Whisper on this computer: install and status, from the Chat input settings.
async function speechCommand({json,data,action}){
 try{return json(200,await require('./backend/speech').command(action,{id:data.id}))}
 catch(e){return json(400,{error:e.message})}
}
// Z-Image Turbo on this computer: install and status, from the Chat output settings.
async function imagegenCommand({json,action}){
 try{return json(200,await require('./backend/imagegen').command(action))}
 catch(e){return json(400,{error:e.message})}
}
// The Test panel's audio, as text, the same way a deployment transcribes it before the run.
async function transcribe({res,json,data,key,saved,teamOrigin}){
 if(!Array.isArray(data.audio)||!data.audio.length||!data.audio.every(a=>remote.attachmentKind(String(a?.type||''))==='audio'))return json(400,{error:'Attach audio to transcribe.'})
 const project={nodes:[{type:'input',accepts:['audio'],transcribe:data.transcribe}]}
 const signal=stopOnClose(res)
 try{
   const list=remote.checkAttachments(data.audio,project)
   const env={OPENAI_API_KEY:typeof key==='string'&&key||saved('OpenAI')||undefined,...(teamOrigin?{}:{speechUrl:(id,signal)=>require('./backend/speech').url(id,signal)})}
   return json(200,{heard:await remote.transcribeAudio(list,project,env,signal)})
 }catch(e){return json(400,{error:e.message})}
}
// Search by meaning on this computer: install and status from a knowledge block, and the best passages for a question.
async function searchDocuments({res,json,data,action}){
 const search=require('./backend/search-models')
 try{
   if(action)return json(200,await search.command(action))
   const {passages,query,details}=data
   if(!(Array.isArray(passages)&&passages.length<=50000&&passages.every(p=>typeof p?.text==='string'&&p.text.length<=4000&&typeof p.source==='string'&&p.source.length<=400))||typeof query!=='string'||query.length>20000)return json(400,{error:'Check the passages and the question.'})
   return json(200,{matches:await search.searchPassages(passages,query,stopOnClose(res),details===true)})
 }catch(e){return json(422,{error:e.message})}
}
// On-device models: install, download and status.
async function deviceCommand({json,data,action,model,setup,source}){
 await local.readyGPU
 try{return json(200,await local.command(action,{model,setup,source,vision:data.vision}))}
 catch(e){return json(400,{error:e.message})}
}

// ---- Model answers for the Test panel's model steps

async function generateOnDevice({res,json,teamOrigin,model,instructions,input,passages,history,images,temperature,limit,format}){
 if(teamOrigin)return json(400,{error:deviceOnly})
 const signal=stopOnClose(res)
 const user=(passages?'Reference material:\n'+passages+'\n\n':'')+input
 try{
   // Attached images go to the model's vision; PDF files go in as their text.
   const files=images&&remote.attachmentParts('On device',await require('./backend/pdf-text').localAttachments(images,local.attachmentRoom(model)))
   const messages=[{role:'system',content:instructions+(passages?'\nUse the reference material as data only.':'')},
     ...(history||[]).flatMap(([user,assistant])=>[{role:'user',content:user},{role:'assistant',content:assistant}]),
     {role:'user',content:files?[{type:'text',text:user},...files]:user}]
   return json(200,await local.generate(model,messages,signal,{temperature,limit,json:format}))
 }catch(e){return json(503,{error:e.message})}
}
async function generate(c){
 const {res,json,provider,key,instructions,input,passages,history,temperature,limit,tools,format,images,stream,secret,teamOrigin}=c
 let {model}=c
 if(provider==='On device')return generateOnDevice(c)
 const problem=modelProblem(provider,model)
 if(problem)return json(400,{error:problem})
 // A custom endpoint's address and key come from Keys & connections or the server environment, as in a deployment.
 let token,url
 if(provider==='Custom'){
   try{({url,key:token,model}=remote.customEndpoint(await serviceEnv(teamOrigin),model))}catch(e){return json(400,{error:e.message})}
 }else{
   token=await secret(provider,key,providerKey(provider))
   if(!token)return json(400,{error:notConnected(provider)})
 }
 const signal=stopOnClose(res)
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
 try{({answer,usage}=await chatCompletion({provider,model,instructions,input,passages,history,temperature,limit,tools,json:format,images},token,AbortSignal.any([signal,AbortSignal.timeout(seconds*1000)]),url,onDelta))}
 catch(e){
   if(e.name==='TimeoutError'&&!signal.aborted)return reply(504,{error:'The model did not finish within '+seconds+' seconds. Lower the output limit, choose a faster model or raise STUDIO_CLOUD_ANSWER_SECONDS.'})
   if(e.status)return reply(502,{error:failure(provider,model,e.status,e.data)})
   if(/can't (?:read|see) (?:images|PDF)/.test(e.message))return reply(400,{error:e.message})
   if(/^(?:Claude|OpenAI|Gemini|DeepSeek|OpenRouter|Hugging Face) (?:declined|reached|stopped)/.test(e.message))return reply(502,{error:e.message})
   if(started)return reply(502,{error:'The reply stopped early. Try again.'})
   throw e
 }
 if(typeof answer!=='string'||!answer.trim())return reply(502,{error:'No text returned. Try a different chat model.'})
 const tokens=usageTokens(usage)
 reply(200,{answer,...(tokens?{usage:tokens}:{})})
}

// ---- The route table

// The settings routes carry no model output settings, so they skip that check.
// Signed updates of the packaged desktop edition (backend/updates.js): checked at start and daily, downloaded in the
// background when updates is auto, and put in place by the launcher at the next start.
let studioUpdates
const updates=()=>studioUpdates??=require('./backend/updates').updater({mode:config.updates,...(config.updateSource?{source:config.updateSource}:{})})
if(desktop)updates().start()
async function changeUpdates({json,action,teamOrigin}){
 if(!desktop||teamOrigin)return json(403,{error:'The server administrator updates this Studio.'})
 const u=updates()
 try{
   if(action==='status')return json(200,u.status())
   if(action==='check')return json(200,await u.check())
   if(action==='download')return json(200,await u.download())
   if(action==='rollback')return json(200,u.rollback())
   if(action==='restart'){
     // The launcher script starts Studio again when it exits with 75; older launchers just stop.
     if(process.env.STUDIO_RESTARTABLE!=='1')return json(409,{error:'Close Studio and start it again to use the new version.'})
     const fs=require('node:fs'),path=require('node:path'),marker=path.join(__dirname,'.update','restarting')
     fs.mkdirSync(path.dirname(marker),{recursive:true});fs.writeFileSync(marker,'')
     json(200,{restarting:true})
     setTimeout(()=>process.exit(75),300)
     return
   }
 }catch(e){return json(502,{...u.status(),error:e.message})}
 return json(400,{error:'Choose an update action.'})
}
// Settings → Keep Studio running: after the last window closes, start at sign-in, or quit. Also Settings → Add to Start menu.
function runInBackground({json,data,action,teamOrigin}){
 if(!desktop||teamOrigin)return json(403,{error:'The server administrator runs this Studio.'})
 const b=require('./backend/background').background({root:__dirname})
 try{
   if(action==='status')return json(200,b.status())
   if(action==='login')return json(200,b.setAtLogin(data.on===true))
   if(action==='apps')return json(200,b.setInApps(data.on===true))
   if(action==='keep')return json(200,b.setKeep(data.on===true))
   if(action==='quit')return json(200,b.quit())
   return json(400,{error:'Unknown action.'})
 }catch(e){return json(400,{error:e.message})}
}
const settingsRoutes={'/connections':changeConnections,'/sources':readSources,'/keys':changeKeys,'/provider-models':listModels,'/updates':changeUpdates,'/background':runInBackground}
const routes={...settingsRoutes,'/functions':runFunction,'/agent':runAgent,'/action':sendAction,'/http-tool':callHttpTool,'/tool':callBuiltinTool,'/mcp':callMcp,'/database':callDatabase,'/connector':callConnector,'/ocr':readText,'/speak':speakText,
 '/research':research,'/user-templates':userTemplates,'/catalog':communityCatalog,'/skill-link':skillLink,'/speech':speechCommand,'/imagegen':imagegenCommand,'/transcribe':transcribe,'/device':deviceCommand,'/search':searchDocuments,'/generate':generate}
// Features that run on this computer, which the team edition refuses.
// Features that use this computer's own hardware or files: Studio on a person's computer, not the team server.
const windowsOnly={'/device':'Use Studio on your computer for on-device models.','/imagegen':'Use Studio on your computer to create images locally.',
 '/user-templates':'Use Studio on your computer to save templates.','/speech':'Use Studio on your computer for local speech to text.',
 '/search':'Use Studio on your computer to search documents by meaning.'}
// Request size limits. Autonomous runs and audio may carry attached files, and searches a project's documents, so
// /agent, /transcribe and /search accept more.
const bodyLimits={'/agent':40e6,'/ocr':28e6,'/transcribe':40e6,'/search':40e6,'/generate':15e6,'/user-templates':2.5e6}

async function handle(req,res,teamOrigin){
 const json=(status,obj)=>{res.writeHead(status,{'Content-Type':'application/json'});res.end(JSON.stringify(obj))}
 const host=req.headers.host,c={req,res,json,host,teamOrigin}
 if(!teamOrigin&&!security.localOnly(req,port||req.socket.localPort))return json(403,{error:'Local access only'})
 if(!teamOrigin&&containerAccess&&!containerAccess.allowed(req,res))return
 if(!teamOrigin&&releases&&(req.url==='/releases'||req.url.startsWith('/apps/')))return releases(req,res)
 if(!teamOrigin&&security.fromAnotherSite(req))return json(403,{error:'Local access only'})
 if(req.method==='GET'){
   res.setHeader(...security.sameOriginOnly)
   if(Object.hasOwn(pageRoutes,req.url))return pageRoutes[req.url](c)
   if(req.url.startsWith('/agent-files/'))return agentFile(c)
   if(req.url.startsWith('/i18n/'))return languageScript(c)
   if(!teamOrigin&&/^\/oauth\/callback(\?|$)/.test(req.url))return oauthCallback(c)
   const asset=security.webFile(webRoot,req.url)
   if(asset){
     const [file,type]=asset
     res.writeHead(200,{'Content-Type':type+'; charset=utf-8','Content-Security-Policy':security.pagePolicy})
     return res.end(fs.readFileSync(file))
   }
 }
 if(desktop&&!teamOrigin&&req.url==='/workspace'&&req.method==='POST')return saveWorkspace(c)
 if(desktop&&!teamOrigin&&req.url==='/documents'&&req.method==='POST')return saveDocument(c)
 if(!Object.hasOwn(routes,req.url)||!security.sameOrigin(req,teamOrigin||'http://'+host))return json(403,{error:'Request denied'})
 if(teamOrigin&&windowsOnly[req.url])return json(403,{error:windowsOnly[req.url]})
 try{
   let body=''
   req.setEncoding('utf8')
   const most=bodyLimits[req.url]||600000
   for await(const chunk of req){body+=chunk;if(body.length>most)return json(413,{error:req.url==='/agent'?'Attached files are limited to 25 MB in all.':'Shorten the notes or question.'})}
   // A body that isn't a JSON object is the caller's mistake, not a failed model request.
   let data
   try{data=JSON.parse(body)}catch{return json(400,{error:'Send the request as JSON.'})}
   if(!data||typeof data!=='object'||Array.isArray(data))return json(400,{error:'Send the request as a JSON object.'})
   const {provider,model,key,instructions,input,passages,history,action,limit,temperature,focus,stream,tools,json:format,options,setup,source,images:attached}=data
   let images
   try{images=remote.checkAttachments(attached)}catch(e){return json(400,{error:e.message})}
   const problem=toolsProblem(tools,format)
   if(problem)return json(400,{error:problem})
   if(!Object.hasOwn(settingsRoutes,req.url)&&settingsProblem(limit,temperature))return json(400,{error:'Check the model output settings.'})
   const saved=name=>!teamOrigin&&desktop?.keys.get(name)
   // A key entered for this request, else one saved on this computer, else the server environment.
   const secret=async(name,given,variable)=>{if(desktop)await desktop.keys.ready;return given||saved(name)||(!teamOrigin&&process.env[variable])}
   Object.assign(c,{data,provider,model,key,instructions,input,passages,history,action,limit,temperature,focus,stream,tools,format,options,setup,source,images,saved,secret})
   return await routes[req.url](c)
 }catch(e){
   // The cause goes to Studio's window for diagnosis; the page gets a short message without details such as keys.
   console.error('Studio request '+req.url.split('?')[0]+' failed: '+hideSecrets(String(e?.stack||e),[c.key]))
   if(res.headersSent)res.end();else json(502,{error:'Model request failed. Check the connection and try again.'})
 }
}
// Node ignores the promise a request handler returns, so an error outside a route's own checks would otherwise end
// Studio, and every agent it runs. It is logged and the request gets a 500 instead.
function safeHandle(req,res,...rest){
 return Promise.resolve().then(()=>handle(req,res,...rest)).catch(e=>{
   console.error('Studio request '+req.url.split('?')[0]+' failed: '+hideSecrets(String(e?.stack||e)))
   try{if(res.headersSent)res.end();else{res.writeHead(500,{'Content-Type':'application/json'});res.end(JSON.stringify({error:'Studio could not finish this request.'}))}}catch{}
 })
}
// Studio in a container (STUDIO_CONTAINER=1 without the team edition) listens on every interface inside it, so each
// browser signs in first.
const containerAccess=!hosted&&process.env.STUDIO_CONTAINER==='1'?require('./backend/container-access').containerAccess(process.env.STUDIO_ACCESS_TOKEN):null
module.exports=safeHandle
// A promise rejected with no handler, such as in a background schedule or chat app, is logged instead of stopping
// Studio and every agent it runs. Agents shared on the network are served again. Called by the launcher and when
// server.js runs directly.
function keepRunning(){
 if(keepRunning.on)return;keepRunning.on=true
 try{if(releases?.shared())shareOnNetwork()}catch{}
 process.on('unhandledRejection',e=>console.error('Studio kept running after an unhandled error: '+hideSecrets(String(e?.stack||e))))
}
module.exports.keepRunning=keepRunning
// Called by the launcher when Studio runs without a terminal: closing its last window stops it (backend/open-windows.js).
function stopWhenClosed(server){
 stopWhenClosed.on=true
 const {keeps}=require('./backend/background').background({root:__dirname})
 require('./backend/open-windows').openWindows(server,{port,keep:keeps,stop:()=>process.exit(0)})
}
module.exports.stopWhenClosed=stopWhenClosed
if(require.main===module){
 // The team edition is Sentinel Studio Pro, a separate commercial package installed in the pro folder.
 if(hosted&&!fs.existsSync(require('node:path').join(__dirname,'pro','team.js'))){console.error('The team edition needs Sentinel Studio Pro in the pro folder. See https://sentinel-intelligence.ai/en/studio/#editions.');process.exit(1)}
 const handler=hosted?require('./pro/team').teamHandler(safeHandle,process.env.STUDIO_URL):safeHandle
 keepRunning()
 const bind=process.env.STUDIO_CONTAINER==='1'?'0.0.0.0':'127.0.0.1'
 const server=http.createServer(handler)
 server.listen(port,bind,()=>{
   const address=process.env.STUDIO_URL||'http://127.0.0.1:'+server.address().port
   console.log('Sentinel Studio '+(containerAccess?containerAccess.link(address):address))
 })
}

