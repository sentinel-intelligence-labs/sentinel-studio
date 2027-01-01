// The deployed agent: its spec, the conversation runner, createAgent for code, and the HTTP server with its chat
// page, API, MCP endpoint, webhooks, single sign-on and trace export.
// In the browser and in a deployed agent the runtime files share one scope; in Node each loads what it uses.
if(typeof securityRules!=='function')var securityRules=require('./security').securityRules
if(typeof rememberSecrets!=='function')var rememberSecrets=require('./security').rememberSecrets
if(typeof hideSecrets!=='function')var hideSecrets=require('./security').hideSecrets
if(typeof hasAudio!=='function')var {hasAudio,acceptedInputs,imageMaker,generateImage,videoMaker,generateVideo,attachmentKind,transcriber,transcribeAudio,attachedFileText,withFileText,withTranscripts,checkAttachments,speechSettings,synthesizeSpeech}=require('./attachments')
if(typeof providerKey!=='function')var {providerKey,customModel,customEndpoint,chatCompletion,agentTurn,usageTokens,usageCost}=require('./providers')
if(typeof mcpRequest!=='function')var {mcpRequest,httpTool,newsSearch,paperSearch,webResearch,sendAction,builtinTool}=require('./web-tools')
if(typeof checkSchedules!=='function')var {checkSchedules,startSchedules}=require('./schedules')
if(typeof checkTriggers!=='function')var {checkTriggers,startTriggers,triggerState,triggerSlug}=require('./triggers')
if(typeof checkChannels!=='function')var {channelKinds,checkChannels,channelRequirements,startChannels,channelState,chatWords}=require('./channels')
// Node only: databases are reached from the Studio server and deployed agents, never from the page.
if(typeof databaseRequest!=='function'&&typeof require==='function')var {databaseRequest,vectorDatabase}=require('./database')
if(typeof connectorRequest!=='function'&&typeof require==='function')var {connectorRequest,connectorRequirements,connectorTokenStore}=require('./connectors')
// Renewed sign-ins of connected accounts, kept in the data folder of the agent server running in this process.
var agentConnectorStore
if(typeof knowledgeSearch!=='function')var {knowledgeSearch,meaningModels,searchesByMeaning,knowledgePassages}=require('./search')
// Settings for servers on the agent's own host. Desktop Studio runs these itself for deployments on this computer.
const localServices=['LOCAL_MODEL_URL','LOCAL_TRANSCRIBE_URL','LOCAL_IMAGE_URL','LOCAL_EMBED_URL','LOCAL_RERANK_URL']
// This file is also bundled into the standalone Node server. Only accept runtime fields.
// Whether a required setting is present. A named MCP server is set by its address or by the program that runs it.
function settingPresent(env,k){return !!env[k]||/^STUDIO_MCP_SERVER_[A-Z0-9_]{1,40}_URL$/.test(k)&&!!env[k.replace(/_URL$/,'_COMMAND')]}
function deploymentSpec(source,depth=0){
 if(source.offline)throw Error('Local-only mode is enabled. Review Security before deploying this project.')
 const nodes=[],edges=[],ids=new Map()
 if(!Array.isArray(source.nodes)||source.nodes.length>300||!Array.isArray(source.edges)||source.edges.length>2000)throw Error('Check the workflow size and connections.')
 for(const n of source.nodes){
   if(!['input','output','agent','skill','memory','knowledge','note','decision','approval','function','tool','action'].includes(n.type)||typeof n.id!=='string'||ids.has(n.id))throw Error('Invalid component.')
   ids.set(n.id,n.type)
 }
 const used=new Set()
 for(const pair of source.edges){
   if(!Array.isArray(pair)||pair.length!==2)throw Error('Invalid connection.')
   const [a,b]=pair
   if(!ids.has(a)||!ids.has(b)||['output','note'].includes(ids.get(a))||!['agent','output','decision','approval','function','action'].includes(ids.get(b))||(ids.get(b)!=='agent'&&!['input','agent','decision','approval','function','action'].includes(ids.get(a))))throw Error('Check the connections into Chat output.')
   edges.push([a,b]);used.add(a)
 }
 for(const n of source.nodes){
   if(n.type==='note'||(!['agent','output','input','decision','approval','function','action'].includes(n.type)&&!used.has(n.id)))continue
   const item={id:n.id,type:n.type,name:String(n.name||n.type)}
   if(n.type==='agent'||n.type==='decision'){
     for(const key of ['role','instructions','systemPrompt','model'])item[key]=String(n[key]||'')
     if(/^(hf_|sk-|AIza)/.test(item.model.replace(/^(hf|device|claude|gemini|deepseek|openrouter|custom):/,'')))throw Error('Check model IDs. Never use a key as a model name.')
     if(n.type==='agent'&&n.field)item.field=String(n.field)
     if(n.type==='decision'){
       item.value=String(n.value||'')
       item.rules=(n.rules||[]).filter(r=>edges.some(([a,b])=>a===n.id&&b===r.target)).map(r=>({target:r.target,topic:String(r.topic||'')}))
     }
   }else item.value=String(n.value||'')
   if(n.type==='knowledge'&&n.search==='meaning')item.search='meaning'
   if(n.type==='memory'&&n.facts)item.facts=true
   if(n.type==='tool'&&['Custom tool','HTTP API'].includes(n.value))item.description=String(n.description||'')
   if(n.type==='tool'&&n.value==='HTTP API')for(const key of ['method','url','body','field','credential','params'])item[key]=String(n[key]||'')
   if(n.type==='tool'&&n.value==='Workflow'){item.flow=String(n.flow||'');item.description=String(n.description||'')}
   if(n.type==='tool'&&n.value==='Web research')for(const key of ['results','depth','excerpt','searchProvider'])if(n[key]!=null&&n[key]!=='')item[key]=String(n[key])
   if(n.type==='decision'&&n.routeField)item.routeField=String(n.routeField)
   // What the chat takes and returns besides text (see acceptedInputs).
   if(n.type==='input'&&Array.isArray(n.accepts))item.accepts=['images','pdf','files','audio'].filter(k=>n.accepts.includes(k))
   if(n.type==='input'&&['Whisper small','Whisper base','OpenAI'].includes(n.transcribe))item.transcribe=n.transcribe
   if(n.type==='output'&&Array.isArray(n.returns))item.returns=['text',...['files','images','videos'].filter(k=>n.returns.includes(k))]
   if(n.type==='output'&&['OpenAI','Gemini'].includes(n.film))item.film=n.film
   if(n.type==='output'&&typeof n.filmModel==='string'&&/^[\w.:-]{1,80}$/.test(n.filmModel.trim()))item.filmModel=n.filmModel.trim()
   if(n.type==='output'&&['Z-Image Turbo','OpenAI','Gemini'].includes(n.draw))item.draw=n.draw
   if(n.type==='output'&&typeof n.drawModel==='string'&&/^[\w.:-]{1,80}$/.test(n.drawModel.trim()))item.drawModel=n.drawModel.trim()
   // Answers read aloud (see speechSettings).
   if(n.type==='output'&&['Device voice','OpenAI'].includes(n.speak)){
     item.speak=n.speak;if(n.speakAuto===false)item.speakAuto=false
     if(n.speak==='OpenAI'){const s=speechSettings({nodes:[n]});item.voice=s.voice;item.speechModel=s.model}
   }
   if(n.type==='action'){for(const key of ['credential','to','subject'])if(n[key])item[key]=String(n[key]);if(n.confirm===false)item.confirm=false}
   if(n.type==='function'||n.type==='tool'&&n.value==='Custom tool')item.steps=n.steps?.map(s=>({op:s.op,a:s.a,b:s.b}))
   // Repeat for each item and If it fails.
   if(['agent','function'].includes(n.type)){if(n.each)item.each=true;for(const key of ['eachLimit','eachParallel','retries','onError'])if(n[key]!=null&&n[key]!=='')item[key]=String(n[key])}
   if(n.type==='tool'&&n.value==='Case check'&&n.combineLimits)item.combineLimits=true
   if(n.type==='tool'&&n.value==='MCP tool'){item.mcpName=String(n.mcpName||'');if(n.params)item.params=String(n.params)}
   if(n.type==='tool'&&n.value==='Plugin'){
     const engine=typeof createWorkflow==='function'?createWorkflow:require('./engine')
     const label=String(n.name||'Tool')+' · '
     try{item.plugin=engine.toolManifest(n.plugin)}catch(e){throw Error(e.message.startsWith(label)?e.message:label+e.message)}
   }
   if(n.type==='skill'&&n.value==='Markdown instructions')item.guide=String(n.guide||'')
   if(n.type==='tool'&&n.value==='Paper search')item.focus=String(n.focus||'Recent research')
   if(n.type==='tool'&&['Table','Table lookup','Case check'].includes(n.value))item.table=String(n.table||'')
   if(Array.isArray(n.bindings))item.bindings=n.bindings.filter(r=>edges.some(([a,b])=>a===r.from&&b===n.id)).map(r=>({from:r.from,field:String(r.field),label:String(r.label||'')}))
   if(n.type==='agent'){
     for(const key of ['behavior','reviewMode','reviewScope','caseType','paperCount','rounds','tasks','toolMode','calls','output','schema','parallel','observe','afterTools','autonomySteps','approvals','helperModel'])if(n[key]!=null&&n[key]!=='')item[key]=String(n[key])
     for(const flag of ['noCloud','noOnline','noMemory','think','requireEvidence','expandEvidence','repairCitations','hideEvidence','allowDirect','allFirst','teamMemory','planFirst'])if(n[flag])item[flag]=true
     for(const param of ['temperature','limit'])if(n[param]!=null&&n[param]!=='')item[param]=String(n[param])
     if(n.code===false)item.code=false
     if(n.approvalRules&&typeof n.approvalRules==='object')item.approvalRules=(typeof createWorkflow==='function'?createWorkflow:require('./engine')).approvalRules(n.approvalRules)
     if(n.toolMode==='Autonomous'&&n.extensions)item.extensions={...(['off','always'].includes(n.extensions.review)?{review:n.extensions.review}:{}),specialists:n.extensions.specialists,depth:n.extensions.depth,packages:n.extensions.packages,...(n.extensions.web===false?{web:false}:{}),...(n.extensions.shell===true?{shell:true}:{}),...(n.extensions.browser===true?{browser:true}:{}),...(n.extensions.computer===true?{computer:true}:{})}
   }
   nodes.push(item)
 }
 const project={name:String(source.name||'Agent'),nodes,edges}
 if(typeof source.id==='string')project.id=source.id
 const page=pageDesign(source.page)
 if(page)project.page=page
 // The examples the builder wrote, offered as first messages on the chat page.
 if(typeof source.sample==='string'&&source.sample.trim())project.sample=source.sample.trim().slice(0,200)
 if(Array.isArray(source.examples))project.examples=source.examples.filter(t=>typeof t==='string'&&t.trim()).slice(0,3).map(t=>t.trim().slice(0,200))
 if(source.budget)project.budget={models:source.budget.models,tools:source.budget.tools,context:source.budget.context,retries:source.budget.retries}
 if(depth===0&&source.schedules?.length){
   // Nobody is there to approve a scheduled run.
   if(nodes.some(n=>n.type==='approval'||n.type==='action'&&n.confirm!==false))throw Error('Scheduled runs can\'t stop for a person to approve. Remove the Human approval steps, or turn off confirmation on Action steps, or remove the schedules.')
   project.schedules=checkSchedules(source.schedules)
 }
 const requirements=new Set()
 // Triggers: a new file in a folder or a new email starts a run, which nobody is there to approve.
 if(depth===0&&source.triggers?.length){
   if(nodes.some(n=>n.type==='approval'||n.type==='action'&&n.confirm!==false))throw Error('Runs started by a trigger can\'t stop for a person to approve. Remove the Human approval steps, or turn off confirmation on Action steps, or remove the triggers.')
   project.triggers=checkTriggers(source.triggers)
   for(const t of project.triggers)if(t.kind==='email'){if(t.service==='imap')requirements.add('WATCH_'+triggerSlug(t)+'_IMAP');else connectorRequirements(t.service).forEach(k=>requirements.add(k))}
 }
 // Chat apps: Telegram, Slack, WhatsApp and Microsoft Teams, each with its tokens in the server settings.
 if(depth===0&&source.channels?.length){
   project.channels=checkChannels(source.channels)
   channelRequirements(project.channels).forEach(k=>requirements.add(k))
 }
 // Workflows used as tools travel with the project in one flat library.
 const flows=[...new Set(nodes.filter(n=>n.type==='tool'&&n.value==='Workflow').map(n=>n.flow))]
 if(flows.length){
   if(depth>=3)throw Error('Workflows can be nested at most three levels deep.')
   project.library={}
   for(const id of flows){
     const sub=source.library?.[id]
     if(!sub||typeof sub!=='object')throw Error('A workflow used as a tool is missing. Open it in Studio, then deploy again.')
     const inner=deploymentSpec({...sub,id,library:source.library},depth+1)
     const {library,...own}=inner.project
     Object.assign(project.library,library||{},{[id]:own})
     inner.requirements.forEach(r=>requirements.add(r))
   }
 }
 const workflow=(typeof createWorkflow==='function'?createWorkflow:require('./engine'))(project)
 const levels=workflow.plan()
 if(nodes.some(n=>n.type==='tool'&&n.value==='MCP tool')){requirements.add('STUDIO_MCP_URL');requirements.add('STUDIO_MCP_TOOLS')}
 // Tool plugins name their MCP server or API host; the deployment supplies the address and keys.
 for(const {plugin:{runs}} of nodes.filter(n=>n.type==='tool'&&n.value==='Plugin')){
   if(runs.kind==='mcp')requirements.add(runs.server==='DEFAULT'?'STUDIO_MCP_URL':'STUDIO_MCP_SERVER_'+runs.server+'_URL')
   if(runs.kind==='http'){requirements.add('STUDIO_HTTP_HOSTS');if(runs.credential)requirements.add('STUDIO_HTTP_KEY_'+runs.credential)}
   if(runs.kind==='sql')requirements.add('STUDIO_DB_'+runs.connection+'_URL')
   if(runs.kind==='connector')connectorRequirements(runs.service).forEach(r=>requirements.add(r))
 }
 if(nodes.some(n=>n.type==='tool'&&n.value==='Web research'&&n.searchProvider==='Tavily'))requirements.add('TAVILY_API_KEY')
 for(const n of nodes.filter(n=>n.type==='tool'&&n.value==='HTTP API')){
   requirements.add('STUDIO_HTTP_HOSTS')
   if(n.credential)requirements.add('STUDIO_HTTP_KEY_'+n.credential.toUpperCase())
 }
 for(const n of nodes.filter(n=>n.type==='action'))requirements.add('STUDIO_HTTP_KEY_'+n.credential.toUpperCase())
 for(const n of nodes.filter(n=>n.type==='agent'||n.type==='decision')){
   const provider=workflow.provider(workflow.modelFor(n))
   if(providerKey(provider))requirements.add(providerKey(provider))
   if(provider==='On device')requirements.add('LOCAL_MODEL_URL')
   // A custom endpoint needs its address; its key is optional (CUSTOM_NAME_KEY).
   if(provider==='Custom'){const c=customModel(workflow.modelFor(n).slice(7));if(c)requirements.add('CUSTOM_'+c.name+'_URL')}
 }
 // Voice messages and audio files: OpenAI's transcription, or a whisper.cpp server the package is pointed at.
 if(acceptedInputs(project).includes('audio'))requirements.add(transcriber(project)==='OpenAI'?'OPENAI_API_KEY':'LOCAL_TRANSCRIBE_URL')
 // Images the agents create: OpenAI, Gemini, or a stable-diffusion.cpp server the package is pointed at.
 const draw=imageMaker(project)
 if(draw)requirements.add({OpenAI:'OPENAI_API_KEY',Gemini:'GEMINI_API_KEY'}[draw.engine]||'LOCAL_IMAGE_URL')
 // Videos the agents create: OpenAI or Gemini.
 const film=videoMaker(project)
 if(film)requirements.add(film.engine==='Gemini'?'GEMINI_API_KEY':'OPENAI_API_KEY')
 // Answers read aloud with OpenAI speech.
 if(speechSettings(project)?.engine==='OpenAI')requirements.add('OPENAI_API_KEY')
 // Knowledge searched by meaning: the embedding and reranking servers the package is pointed at.
 if(searchesByMeaning(nodes)){requirements.add('LOCAL_EMBED_URL');requirements.add('LOCAL_RERANK_URL')}
 if(JSON.stringify(project).length>4000000)throw Error('Workflow too large. Reduce the connected notes to under 4 MB.')
 // Python and JavaScript code steps, in steps, custom tools and code tool plugins, run in the code sandbox too.
 const scripts=[...nodes,...Object.values(project.library||{}).flatMap(p=>p.nodes)].some(n=>Array.isArray(n.steps)&&n.steps.some(s=>['Python','JavaScript'].includes(s?.op))||n.type==='tool'&&n.plugin?.runs?.kind==='code')
 // Autonomous agents need a workspace, and a code sandbox unless code is turned off for every one of them.
 const autonomous=[...nodes,...Object.values(project.library||{}).flatMap(p=>p.nodes)].filter(n=>n.type==='agent'&&n.toolMode==='Autonomous')
 // Anyone who finds an open bot can chat with it, so an agent that runs code on this server lists who may.
 if(autonomous.length&&project.channels?.some(c=>!c.users))throw Error('A chat app open to everyone cannot include autonomous agents. List the people who may chat in '+project.channels.filter(c=>!c.users).map(c=>channelKinds[c.kind].title).join(' and ')+', or choose Automatic tools for the agent.')
 return {project,workflow,levels,requirements:[...requirements],...(scripts?{scripts:true}:{}),...(autonomous.length?{autonomous:{code:autonomous.some(n=>n.code!==false),...(autonomous.some(n=>n.code!==false&&n.extensions?.packages)?{packages:true}:{})}}:{})}
}

// Messages a chat adds to the autonomous task it is running, by run id, with the chat's owner. Shared like the
// shell's approvals, so the chat's own POST finds them.
// What a failed run tells the caller. Only the provider's status is used: its error text can echo private inputs.
function runFailure(status){
 if(status===401)return 'Run failed: the model provider did not accept the key. Replace it in the agent settings.'
 if(status===402)return 'Run failed: the model provider account is out of credits. Check billing with the provider.'
 if(status===403)return 'Run failed: the key has no access to this model.'
 if(status===404)return 'Run failed: the model provider does not offer this model. Check the model ID.'
 if(status===429)return 'Run failed: the model provider\'s request limit or quota was reached. Wait, or check the quota with the provider.'
 if(status>=500)return 'Run failed: the model provider could not complete the request. Try again later.'
 return 'Run failed. Check model access and input length.'
}
function agentSteering(){return globalThis.studioAgentSteering??=new Map()}
// The chat's own message for its running task: [status, reply].
function steerTask(data,owner){
 const entry=typeof data?.run==='string'&&agentSteering().get(data.run),text=typeof data?.text==='string'?data.text.trim().slice(0,8000):''
 if(!entry||entry.owner!==owner)return [404,{error:'This task has ended. Send the message again to start a new one.'}]
 if(!text)return [400,{error:'Write a message.'}]
 if(entry.box.length>=20)return [429,{error:'The agent has not read your earlier messages yet.'}]
 entry.box.push(text)
 return [200,{ok:true}]
}
function chatStream(res,owner='local'){
 let last=0,lines=0,steps=0
 const write=o=>res.write(JSON.stringify(o)+'\n')
 // An autonomous agent asks for added messages at each step; the first time, the chat page learns the run id.
 let run=null
 const inbox=()=>{
   if(!run){
     run={id:require('node:crypto').randomBytes(12).toString('hex'),owner,box:[]}
     agentSteering().set(run.id,run);res.on('close',()=>agentSteering().delete(run.id))
     write({act:'run',run:run.id})
   }
   return run.box.splice(0)
 }
 const shown=n=>n&&!['input','output','note'].includes(n.type)
 const label=(n,text)=>(n?.name?n.name+' · ':'')+String(text).slice(0,200)
 const progress=(n,text)=>{
   if(shown(n)&&lines++<400)write({act:'line',id:n.id,text:String(text).slice(0,200)})
   if(Date.now()-last<300)return
   last=Date.now();write({progress:label(n,text)})
 }
 return {progress,overrides:{
   step:(n,text)=>{if(steps++<300)write({step:label(n,text)})},
   heard:list=>write({heard:list}),
   inbox,
   begin:(n,event,active)=>{if(active&&shown(n))write({act:'start',id:n.id,name:String(n.name||n.type).slice(0,80),kind:n.type})},
   // The model writing (tokens so far), and code it runs: what went in, then what came out.
   thinking:(n,tokens)=>{if(shown(n))write({act:'think',id:n.id,tokens:Number(tokens)||0})},
   code:(n,c)=>{
     if(!shown(n)||lines++>=400)return
     write(c.out!==undefined?{act:'out',id:n.id,text:String(c.out).slice(0,4000),error:!!c.error}:{act:'code',id:n.id,lang:String(c.lang),text:String(c.text).slice(0,4000)})
     // The block shows the code, so only the status line says what is happening.
     if(c.text!==undefined){last=Date.now();write({progress:label(n,'Running '+c.lang)})}
   },
   plan:(n,steps)=>{if(shown(n)&&lines++<400)write({act:'plan',id:n.id,steps:(steps||[]).slice(0,20).map(s=>({title:String(s.title).slice(0,200),status:String(s.status)}))})},
   changes:(n,files)=>{if(shown(n))write({act:'changes',id:n.id,files:(files||[]).slice(0,40).map(f=>({name:String(f.name).slice(0,200),...(f.code?{code:true}:{created:!!f.created,added:Number(f.added)||0,removed:Number(f.removed)||0,diff:String(f.diff||'').slice(0,6000)})}))})},
   finish:(n,status)=>{if(shown(n)&&status!=='Skipped')write({act:'end',id:n.id,status})},
   approve:(n,request)=>(typeof askInChat==='function'?askInChat:require('./shell').askInChat)(write,fn=>res.on('close',fn),owner,request,n?.id)
 }}
}

async function runConversation(spec,data,signal,generate,env,script,lookupStarted,activity,overrides){
   const {threads,pending}=spec
   let {workflow}=spec
   script??=spec.script
   let state,decision,heard
   if(data.review){
     state=pending.get(data.review)
     pending.delete(data.review)
     if(!state||state.until<=Date.now())return {error:'Review expired. Start a new message.'}
     decision={approved:data.approved===true,text:typeof data.text==='string'?data.text:undefined}
   }else{
     const previous=threads.get(data.session)
     // The person's own tool and skill choices, when an agent lets people change them (createWorkflow.withChoices).
     if(data.choices){
       const engine=typeof createWorkflow==='function'?createWorkflow:require('./engine'),adjusted=engine.withChoices(spec.project,data.choices)
       if(adjusted!==spec.project){workflow=engine(adjusted);workflow.plan()}
     }
     const history=previous&&previous.until>Date.now()?previous.history:new Map()
     // An autonomous agent works in its own workspace on this server. Its model turns go through generate, so
     // spending caps, fallbacks and usage apply to every step; progress lines name each step.
     // run is the engine's budgeted hooks: its generate counts each step against the workflow's model call limit.
     const autonomous=(n,job,event,run=state.hooks)=>{
       const names={spawn_agent:'Delegating',install_package:'Installing package',update_plan:'Planning',web_search:'Searching',fetch_url:'Opening',browser_open:'Opening in the browser',browser_view:'Reading the page',browser_click:'Clicking',browser_type:'Typing',browser_back:'Going back',browser_screenshot:'Looking at the page',computer_screenshot:'Looking at the screen',computer_click:'Clicking',computer_type:'Typing',computer_key:'Pressing keys',computer_scroll:'Scrolling',computer_drag:'Dragging',computer_move:'Pointing',generate_video:'Creating a video',run_python:'Running code',read_pdf:'Reading a PDF',view_image:'Looking at an image',read_file:'Reading',write_file:'Writing',list_files:'Checking files',share_file:'Sharing',generate_image:'Creating an image',find_tools:'Finding tools',call_tool:'Using a tool',load_skill:'Reading a skill',propose_skill:'Noting a skill'}
       // A task that stopped before it finished, in this chat: the next message continues it in the same workspace.
       const resumes=spec.resumes??=new Map(),resumeKey=String(data.session||'')+'|'+n.id
       const resume=data.session?resumes.get(resumeKey):undefined
       // Each step becomes a progress line, and a step line for clients that show the full list.
       const emit=e=>{
         if(e.type==='workspace'){if(data.session){resumes.delete(resumeKey);resumes.set(resumeKey,e.id);if(resumes.size>1000)resumes.delete(resumes.keys().next().value)}return}
         // The chat page shows the model's output as it streams, and Python code with what it printed.
         if(e.type==='thinking')return state.hooks.thinking?.(n,e.tokens)
         // The agent's own plan: one checklist in its step that changes in place.
         if(e.type==='plan'&&!e.branch)return state.hooks.plan?.(n,e.steps)
         // What the task changed in its workspace, once at the end.
         if(e.type==='changes')return e.branch?undefined:state.hooks.changes?.(n,e.files)
         // Code shows as a block instead of a progress line; the step list still gets its line.
         const asCode=(e.name==='run_python'&&!e.input?.from||e.name==='run_shell')&&state.live?.code
         if(asCode){
           if(e.type==='tool')state.hooks.code(n,e.name==='run_shell'?{lang:e.input?.shell==='bash'?'Bash':'PowerShell',text:String(e.input?.command||'')}:{lang:'Python',text:String(e.input?.code||'')||'Run '+String(e.input?.path||'')})
           if(e.type==='result')return state.hooks.code(n,{out:String(e.text||'').replace(/^(Finished|Failed) in [\d.]+ s \(exit code -?\d+\)\.\s*(Output:\s*)?/,''),error:!!e.error})
         }
         const i=e.input||{},where=e.branch?e.branch+' / ':'',detail=i.role||i.package||i.source||i.query||i.url||i.path||i.prompt||(e.name==='browser_type'?i.text:'')||(e.name==='run_python'?String(i.code||'').split('\n').find(l=>l.trim()&&!/^\s*(#|import |from )/.test(l))?.trim():'')
         const text=e.type==='tool'?where+(names[e.name]||e.name)+(detail?' · '+String(detail).slice(0,80):''):
           e.type==='specialist'?e.name+' '+({Started:'started',Completed:'completed',Limited:'reached its limit'}[e.status]||'failed')+(e.detail?' · '+String(e.detail).slice(0,100):''):
           e.type==='result'&&e.error?where+'Problem · '+(String(e.text||'').split('\n').find(l=>l.trim())||'').replace(/^Error:\s*/,'').slice(0,120):
           e.type==='file'?'Shared · '+e.file.name:
           e.type==='background'?'Background job '+e.job+(e.status==='running'?' · running':' · finished, exit code '+e.exit):''
         if(!text)return
         if(!asCode)state.hooks.activity?.(n,text)
         state.hooks.step?.(n,text)
       }
       return (typeof agentTask==='function'?agentTask:require('./autonomy').agentTask)({...job,...(resume?{resume}:{}),...(typeof data.zone==='string'?{zone:data.zone.slice(0,64)}:{})},{turn:r=>{
         // Side work (summaries, the Approve for me reviewer) goes to the agent's helper model when one is set; if that
         // fails, the agent's own model does it.
         const own=()=>{if(!r.helper)state.hooks.thinking?.(n,0);return run.generate({...r,provider:job.provider,model:job.model,temperature:job.temperature,...(job.limit?{limit:job.limit}:{})})}
         return r.helper&&job.helper?.model?run.generate({...r,provider:job.helper.provider,model:job.helper.model,temperature:0,limit:1500}).catch(e=>{if(state.hooks.signal?.aborted)throw e;return own()}):own()
       },
         // A local model sees images when its model server has a vision file: Studio checks; a package is told in LOCAL_MODEL_VISION.
         vision:job.provider==='On device'?(typeof env.localVision==='function'?env.localVision:env.LOCAL_MODEL_VISION==='1'):undefined,
         workspaces:spec.workspaces,beforeTool:run.lookupStarted,tavily:env.TAVILY_API_KEY,hooks:state.hooks,signal:state.hooks.signal,fileUrl:spec.fileUrl,generateImage:(request,how,signal)=>generateImage(request,how,env,signal),generateVideo:(request,how,signal)=>generateVideo(request,how,env,signal),emit,limits:spec.autonomyLimits,
         // Whoever is chatting is asked (ask); a run with nobody to ask (schedule, webhook, app) gets 'unattended'. The
         // agent's Approvals setting decides when to ask, through the approve it gives the shell and the browser.
         ask:request=>state.live?.approve?state.live.approve(n,request):'unattended',mail:state.live?.mail,
         // What the person adds in the chat while the agent works.
         inbox:()=>state.live?.inbox?.()||[],
         shell:({cwd,emit,signal,approve})=>(typeof createShell==='function'?createShell:require('./shell').createShell)({cwd,emit,signal,approve:approve||(request=>state.live?.approve?state.live.approve(n,request):'unattended')}),
         // The browser on this server: the step that waits for Allow shows in the chat like a command.
         browser:spec.browserProfile?({signal,approve})=>(typeof createBrowser==='function'?createBrowser:require('./browser').createBrowser)({profile:spec.browserProfile,signal,
           note:text=>state.hooks.code?.(n,{lang:'Browser',text}),approve:approve||(request=>state.live?.approve?state.live.approve(n,request):'unattended')}):undefined,
         // The screen, mouse and keyboard of the computer this package runs on.
         computer:({signal,approve})=>(typeof createComputer==='function'?createComputer:require('./computer').createComputer)({signal,approve:approve||(request=>state.live?.approve?state.live.approve(n,request):'unattended')})}).then(r=>{if(!r.stopped||r.stopped==='repeats')resumes.delete(resumeKey);return r})
     }
     // The engine copies its hooks when a run starts, so the per-request ones (this request's stream) are looked up live:
     // a run resumed after a review reports to the new request.
     const live=name=>(...args)=>state.live[name]?.(...args)
     // Search by meaning: Studio's own models for a deployment on this computer, otherwise the servers in the settings.
     const searchDocuments=typeof env.searchDocuments==='function'?env.searchDocuments:(passages,query,signal)=>knowledgeSearch(passages,query,spec.meaning??=meaningModels(env),{signal})
     // Tools that change data in workflow agents ask whoever is chatting, like commands (see createWorkflow.actionApproval).
     const hooks={autonomous,script,searchDocuments,action:(n,text,signal)=>sendAction(env,n,text,signal),mcp:(name,input,signal)=>mcpRequest(env,name,input,signal),http:(tool,input,signal)=>httpTool(env,tool,input,signal),database:(request,input,signal)=>databaseRequest(env,request,input,signal),connector:(request,input,signal)=>connectorRequest(env,request,input,signal,env.connectorStore||agentConnectorStore),builtin:(name,input,tool,signal)=>builtinTool(name,input,signal),search:(q,s,focus,options)=>focus==='News search'?newsSearch(q,s):focus?paperSearch(q,focus,s):webResearch(q,env.TAVILY_API_KEY,s,options),...overrides,approve:(n,request)=>state.live?.approve?state.live.approve(n,request):'unattended',activity:live('activity'),step:live('step'),begin:live('begin'),finish:live('finish'),thinking:live('thinking'),code:live('code'),plan:live('plan'),changes:live('changes')}
     // Images and PDF files go to the models; other files go to autonomous agents' workspaces, or as text to other agents.
     const attached=checkAttachments(data.attachments,spec.project)
     const images=attached?.filter(a=>['images','pdf'].includes(attachmentKind(a.type))),files=attached?.filter(a=>attachmentKind(a.type)==='files')
     const audio=attached?.filter(a=>attachmentKind(a.type)==='audio')
     const works=spec.project.nodes.some(n=>n.type==='agent'&&n.toolMode==='Autonomous')
     if(files?.length&&works)hooks.files=files
     // Local models take a PDF as its text, read here once, as Studio does; cloud models still get the file itself.
     if(images?.some(a=>a.type==='application/pdf')&&spec.project.nodes.some(n=>/^device:/.test(String(n.model||''))))
       for(const a of images)if(a.type==='application/pdf'&&typeof a.text!=='string')a.text=await (typeof readPdfText==='function'?readPdfText:require('./pdf').readPdfText)(a.data,{name:a.name,limit:100000}).then(r=>r.text,()=>undefined)
     if(images?.length)hooks.images=images
     let message=data.message
     if(audio?.length){
       activity?.(undefined,'Transcribing audio')
       heard=await transcribeAudio(audio,spec.project,env,signal)
       overrides?.heard?.(heard)
       message=withTranscripts(message,heard)
     }
     if(files?.length&&!works){
       const read=[]
       for(const f of files)read.push({name:f.name,text:await attachedFileText(f).catch(e=>{throw Object.assign(e,{attachments:true})})})
       message=withFileText(message,read)
     }
     // Facts the person shared in earlier chats, which their chat page keeps and sends with each message.
     if(Array.isArray(data.memory))hooks.facts=data.memory
     state={hooks,session:previous?data.session:crypto.randomUUID(),iterator:workflow.execute(message,history,hooks)}
   }
   state.hooks.generate=r=>generate(r,signal)
   state.hooks.lookupStarted=lookupStarted
   state.live={activity,step:overrides?.step,begin:overrides?.begin,finish:overrides?.finish,thinking:overrides?.thinking,code:overrides?.code,plan:overrides?.plan,changes:overrides?.changes,approve:overrides?.approve,mail:overrides?.mail,inbox:overrides?.inbox}
   state.hooks.signal=signal
   let turn
   try{turn=await state.iterator.next(decision)}
   catch(e){
     // The answer was written but could not be sent: the person gets it, with the reason, instead of only an error.
     if(!e.unsent||signal?.aborted)throw e
     console.error('An action could not send its message: '+hideSecrets(e.message))
     return {answer:e.unsent+'\n\n**Not sent.** '+e.message,unsent:e.message,...(threads.has(state.session)?{session:state.session}:{})}
   }
   const {done,value}=turn
   if(!done){
     if(pending.size>=32)throw Error('Too many reviews')
     const review=crypto.randomUUID()
     state.until=Date.now()+600000
     pending.set(review,state)
     return {review,draft:value.draft,prompt:value.prompt,name:value.name,...(value.action?{action:value.action}:{})}
   }
   const reply={answer:value.answer,...(heard?{heard}:{}),...(value.facts?{memory:value.facts}:{})}
   if(value.memory.size){
     reply.session=state.session
     if(threads.size>=100)threads.delete(threads.keys().next().value)
     threads.set(reply.session,{history:value.memory,until:Date.now()+1800000})
   }
   return reply
 }

// Gives a spec with autonomous agents its workspaces, and one with autonomous agents or code steps its code sandbox
// (SANDBOX_DIR, by default ./sandbox).
function agentRunSpace(spec,env,folder,fileUrl,sandboxDir){
 if(!spec.autonomous&&!spec.scripts)return spec
 const space=typeof agentWorkspaces==='function'?{agentWorkspaces,sandboxRuntime}:require('./workspace')
 const runtime=space.sandboxRuntime(env.SANDBOX_DIR||sandboxDir||require('node:path').join(process.cwd(),'sandbox'))
 if(spec.scripts){
   if(!runtime.scriptsReady())throw Error('This workflow has Python or JavaScript steps. Install the code sandbox with node sandbox-install.cjs, or set SANDBOX_DIR to its folder.')
   spec.script=runtime.runScript
 }
 if(!spec.autonomous)return spec
 if(spec.autonomous.code&&!runtime.ready())throw Error('An autonomous agent in this workflow runs code. Install the code sandbox with node sandbox-install.cjs, or set SANDBOX_DIR to its folder.')
 spec.workspaces=space.agentWorkspaces(folder,runtime)
 spec.fileUrl=fileUrl
 // The agents' web browser keeps its own profile (cookies and sign-ins) in the data folder.
 spec.browserProfile=require('node:path').join(folder,'browser')
 return spec
}

// Runs a project from your own code: const agent=createAgent(project,process.env); await agent.chat('Hello').
// chat returns {answer,session} or, at a review step, {review,draft,name,prompt}; pass the review ID to review().
// test(cases) runs Studio test cases without sending actions and grades them the way Studio does.
function createAgent(project,env=process.env){
 rememberSecrets(env)
 const spec=deploymentSpec(project)
 const missing=spec.requirements.filter(k=>!settingPresent(env,k))
 if(missing.length)throw Error('Missing settings: '+missing.join(', '))
 spec.threads=new Map();spec.pending=new Map()
 // Autonomous agents keep task files under AGENT_WORKSPACES; shared files are returned as paths on this computer.
 if(spec.autonomous||spec.scripts){
   const path=require('node:path'),folder=env.AGENT_WORKSPACES||path.join(require('node:os').tmpdir(),'sentinel-agent-runs')
   agentRunSpace(spec,env,folder,(id,name)=>path.join(folder,id,'work',...name.split('/')))
 }
 const generate=(r,signal)=>generateForServer(env,r,signal)
 const quiet={action:async()=>({answer:(typeof createWorkflow==='function'?createWorkflow:require('./engine')).notSent})}
 const open=()=>new AbortController().signal
 // memory is what an agent remembers about this person from earlier chats; a reply carries the new list when it changes.
 // choices are the person's own tool and skill choices: {off:[ids],skills:[{name,guide}]} (see createWorkflow.withChoices).
 const chat=(message,{session,memory,choices,signal=open()}={})=>runConversation(spec,{message:String(message),session,...(memory?{memory}:{}),...(choices?{choices}:{})},signal,generate,env)
 const review=(id,approved,text,{signal=open()}={})=>runConversation(spec,{review:id,approved:approved===true,text},signal,generate,env)
 // A model reference such as claude:claude-sonnet-5-5, gemini:gemini-3-pro or hf:org/model, as Studio writes them.
 const model=ref=>{
   const [, prefix, id]=String(ref).match(/^(claude|gemini|deepseek|openrouter|hf|device|openai|custom):(.+)$/)||[]
   if(!prefix)throw Error('Write the judge model as claude:<model>, gemini:<model>, deepseek:<model>, openrouter:<model>, hf:<model>, openai:<model>, custom:<NAME>:<model> or device:<model>.')
   return {provider:{claude:'Anthropic',gemini:'Gemini',deepseek:'DeepSeek',openrouter:'OpenRouter',hf:'Hugging Face',device:'On device',openai:'OpenAI',custom:'Custom'}[prefix],model:id}
 }
 async function judge(c,answer,ref,signal){
   const reply=await generate({...model(ref),history:[],passages:'',temperature:0,limit:300,
     instructions:'You check answers from an AI assistant. Decide whether the answer meets the expectation. Judge only what the expectation asks for. Reply with JSON only: {"pass":true or false,"reason":"one short sentence"}.',
     input:'Question:\n'+String(c.input).slice(0,4000)+'\n\nExpectation:\n'+String(c.expected).slice(0,4000)+'\n\nAnswer:\n'+String(answer).slice(0,12000),
     json:{name:'verdict',schema:{type:'object',properties:{pass:{type:'boolean'},reason:{type:'string'}},required:['pass','reason'],additionalProperties:false}}},signal)
   const raw=String(reply).replace(/<think>[\s\S]*?<\/think>/gi,'')
   let verdict
   try{verdict=JSON.parse(raw.slice(raw.indexOf('{'),raw.lastIndexOf('}')+1))}catch{}
   if(typeof verdict?.pass!=='boolean')throw Error('The AI judge did not return a verdict. Try a larger model.')
   return verdict
 }
 async function test(cases=project.testCases||[],{judgeModel=env.STUDIO_JUDGE_MODEL||project.evaluation?.judge,signal=open(),onResult}={}){
   const results=[]
   for(const c of cases.filter(c=>String(c?.input??'').trim())){
     const start=Date.now()
     let output='',status,reason
     try{
       const reply=await runConversation({...spec,threads:new Map(),pending:new Map()},{message:String(c.input)},signal,generate,env,undefined,undefined,undefined,quiet)
       if(reply.error)throw Error(reply.error)
       output=reply.review?reply.draft:reply.answer
       if(c.match==='AI judge'){
         if(!judgeModel)throw Error('Set STUDIO_JUDGE_MODEL to grade AI judge cases.')
         const v=await judge(c,output,judgeModel,signal);status=v.pass?'Pass':'Fail';reason=v.reason
       }else status=(typeof createWorkflow==='function'?createWorkflow:require('./engine')).checkExpectation(c,output)
       const seconds=Number(project.evaluation?.seconds)
       if(seconds&&Date.now()-start>seconds*1000){status='Fail';reason='Slower than '+seconds+' s'}
     }catch(e){if(signal?.aborted)throw e;status='Error';reason=e.message}
     const result={input:c.input,status,output,...(reason?{reason}:{}),ms:Date.now()-start}
     results.push(result);onResult?.(result)
   }
   return {results,passed:results.filter(r=>r.status==='Pass').length,failed:results.filter(r=>['Fail','Error'].includes(r.status)).length}
 }
 return {chat,review,test,requirements:spec.requirements}
}
// How the chat page of a deployed agent looks, as the builder designed it: only known fields, checked, or null.
function pageDesign(page){
 if(!page||typeof page!=='object')return null
 const text=(v,max)=>typeof v==='string'&&v.trim()?v.trim().slice(0,max):undefined
 const design={
   title:text(page.title,60),greeting:text(page.greeting,80),intro:text(page.intro,240),
   logo:typeof page.logo==='string'&&page.logo.length<=400000&&/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(page.logo)?page.logo:undefined,
   theme:['light','dark'].includes(page.theme)?page.theme:undefined,
   language:typeof page.language==='string'&&/^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})?$/.test(page.language)?page.language:undefined,
   starters:Array.isArray(page.starters)?page.starters.map(s=>text(s,200)).filter(Boolean).slice(0,1):undefined
 }
 if(!design.starters?.length)delete design.starters
 for(const k of Object.keys(design))if(design[k]===undefined)delete design[k]
 return Object.keys(design).length?design:null
}
async function generateForServer(env,r,signal,onUsage,reserve){
  const local=r.provider==='On device'
  let url,key
  if(local){
    url=new URL(env.LOCAL_MODEL_URL)
    if(!securityRules().isLoopback(url))throw Error('Use a loopback model server.')
    key=env.LOCAL_MODEL_TOKEN
  }else if(r.provider==='Custom'){
    // Any OpenAI-compatible server named in the settings: CUSTOM_NAME_URL and, if it needs one, CUSTOM_NAME_KEY.
    const c=customEndpoint(env,r.model)
    url=c.url;key=c.key;r={...r,model:c.model}
  }else if(!providerKey(r.provider))throw Error('Choose a supported model provider.')
  else key=env[providerKey(r.provider)]
  // An autonomous agent's turn: native tool calls, and the whole reply comes back.
  if(r.conversation){
    let reply
    try{reply=await agentTurn(r,key,signal,url,reserve)}
    catch(e){throw e.status?Object.assign(Error('Provider rejected request'),{status:e.status}):e}
    onUsage?.(reply.usage)
    return reply
  }
  let result
  try{result=await chatCompletion(r,key,signal,url,undefined,reserve)}
  catch(e){throw e.status?Object.assign(Error('Provider rejected request'),{status:e.status}):e}
  onUsage?.(result.usage)
  if(typeof result.answer!=='string'||!result.answer.trim())throw Error('Empty response')
  return result.answer
}

// Saves chat memory and transcripts for a deployed agent as plain files in its data folder.
// Pending reviews hold a paused run and stay in memory. days=0 turns transcripts off.
function conversationLog(folder,days){
 const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto')
 const threadsFile=path.join(folder,'threads.json'),file=path.join(folder,'transcripts.jsonl')
 const keep=days===undefined||days===''?30:Number(days)
 if(!Number.isInteger(keep)||keep<0||keep>3650)throw Error('Set TRANSCRIPT_DAYS to a whole number of days from 0 to 3650.')
 const write=(target,text)=>{
   const tmp=target+'.tmp'
   fs.writeFileSync(tmp,text,{mode:0o600})
   // Windows can briefly lock either file during replacement. Keep the last
   // good snapshot in place and retry only the atomic rename, in write order.
   for(let attempt=0;;attempt++){
     try{return fs.renameSync(tmp,target)}
     catch(error){
       if(attempt>=5||!['EPERM','EBUSY','EACCES'].includes(error.code))throw error
       Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,4*2**attempt)
     }
   }
 }
 function prune(){
   if(!fs.existsSync(file))return
   const cutoff=Date.now()-keep*86400000
   const lines=fs.readFileSync(file,'utf8').split('\n').filter(line=>{try{return Date.parse(JSON.parse(line).at)>=cutoff}catch{return false}})
   write(file,lines.map(l=>l+'\n').join(''))
 }
 const daily=setInterval(()=>{try{prune()}catch{console.error('Transcript cleanup failed. Check the data folder.')}},86400000)
 daily.unref()
 return {
   enabled:keep>0,
   prune,
   loadThreads(version){
     try{
       const saved=JSON.parse(fs.readFileSync(threadsFile,'utf8'))
       if(saved.version!==version)return new Map()
       return new Map(saved.threads.filter(([,t])=>t.until>Date.now()).map(([id,t])=>[id,{until:t.until,history:new Map(t.history)}]))
     }catch{return new Map()}
   },
   saveThreads(version,threads){
     try{write(threadsFile,JSON.stringify({version,threads:[...threads].map(([id,t])=>[id,{until:t.until,history:[...t.history]}])}))}
     catch{console.error('Could not save chat memory. Check the data folder.')}
   },
   record(entry){
     if(!keep)return
     const id=crypto.randomUUID()
     fs.appendFileSync(file,JSON.stringify({type:'turn',id,at:new Date().toISOString(),...entry})+'\n',{mode:0o600})
     return id
   },
   feedback(turn,rating,note,extra={}){
     if(!keep)throw Error('Feedback is turned off on this server.')
     if(typeof turn!=='string'||!/^[0-9a-f-]{36}$/.test(turn)||!['up','down'].includes(rating)||(note!==undefined&&(typeof note!=='string'||note.length>1000)))throw Error('Send a turn ID and a rating of up or down.')
     fs.appendFileSync(file,JSON.stringify({type:'feedback',turn,rating,note:note?.trim()||undefined,at:new Date().toISOString(),...extra})+'\n',{mode:0o600})
   },
   read(){return fs.existsSync(file)?fs.readFileSync(file,'utf8'):''}
 }
}

// The message a webhook starts a run with: its "message" field, or the event it sent, so the agent can act on it.
function webhookMessage(body,type=''){
 const text=String(body||'').trim()
 if(/json/i.test(type)||/^[{[]/.test(text)){
   let data
   try{data=JSON.parse(text)}catch{throw Error('Send JSON, or text with a text/plain content type.')}
   if(typeof data?.message==='string'&&data.message.trim())return data.message.trim().slice(0,20000)
   return ('A webhook sent this event:\n'+JSON.stringify(data,null,1)).slice(0,20000)
 }
 if(!text)throw Error('Send a message.')
 return ('A webhook sent this message:\n'+text).slice(0,20000)
}
// The one tool a deployed agent offers over MCP: a message in, the agent's answer out.
function mcpTool(project){
 const name=String(project?.name||'').toLowerCase().replace(/[^a-z0-9]+/g,'_').replace(/^_+|_+$/g,'').slice(0,48)||'agent'
 const agent=(project?.nodes||[]).find(n=>n.type==='agent')
 const about=String(project?.description||agent?.role||'').trim().slice(0,400)
 return {name:'ask_'+name,title:project?.name||'Agent',
   description:'Ask the '+(project?.name||'Sentinel Studio')+' agent and get its answer.'+(about?' '+about:''),
   inputSchema:{type:'object',properties:{message:{type:'string',description:'What to ask or tell the agent'},session:{type:'string',description:'Optional: the session from an earlier answer, to continue that conversation'}},required:['message']},
   outputSchema:{type:'object',properties:{answer:{type:'string'},session:{type:'string'}},required:['answer']}}
}

// Answers one MCP JSON-RPC message for an agent. run(data) chats like /chat and returns [status, reply].
// Returns {status, body}, or null for a notification, which gets no reply.
async function mcpAnswer(msg,project,version,run){
 if(!msg||Array.isArray(msg)||msg.jsonrpc!=='2.0'||typeof msg.method!=='string')return {status:400,body:{jsonrpc:'2.0',id:null,error:{code:-32600,message:'Send one JSON-RPC 2.0 request.'}}}
 if(msg.id===undefined||msg.id===null)return null
 const answer=result=>({status:200,body:{jsonrpc:'2.0',id:msg.id,result}}),fail=(code,message)=>({status:200,body:{jsonrpc:'2.0',id:msg.id,error:{code,message}}})
 const tool=mcpTool(project)
 if(msg.method==='initialize'){
   const asked=msg.params?.protocolVersion
   return answer({protocolVersion:['2025-06-18','2025-03-26','2024-11-05'].includes(asked)?asked:'2025-06-18',capabilities:{tools:{}},serverInfo:{name:tool.name,title:project.name||'Sentinel Studio agent',version:String(version||'1').slice(0,12)}})
 }
 if(msg.method==='ping')return answer({})
 if(msg.method==='tools/list')return answer({tools:[tool]})
 if(msg.method!=='tools/call')return fail(-32601,'Method not found')
 if(msg.params?.name!==tool.name)return fail(-32602,'Unknown tool. Call '+tool.name+'.')
 const args=msg.params.arguments||{}
 if(typeof args.message!=='string'||!args.message.trim())return fail(-32602,'Give the message to send to the agent.')
 const [code,reply]=await run({message:args.message,...(typeof args.session==='string'?{session:args.session}:{})})
 if(code!==200||reply.error)return answer({content:[{type:'text',text:reply.error||'The agent could not answer.'}],isError:true})
 if(reply.review)return answer({content:[{type:'text',text:'This agent needs a person to approve a step before it can answer. Use its chat page for this request.'}],isError:true})
 const text=reply.answer+(reply.session?'\n\n(To continue this conversation, call '+tool.name+' again with session "'+reply.session+'".)':'')
 return answer({content:[{type:'text',text}],structuredContent:{answer:reply.answer,...(reply.session?{session:reply.session}:{})}})
}

// The server's settings from its environment, checked once at start. Throws with what to fix.
function serverSettings(env){
 const auth=env.AGENT_TOKEN,admin=env.DEPLOY_TOKEN
 if(!auth||auth.length<32||(admin&&(admin.length<32||auth===admin)))throw Error('Use distinct random access tokens of at least 32 characters. See SETUP.md.')
 // Optional public chat for listed websites, for example a support widget. No token, rate limited per visitor.
 const origins=new Set((env.PUBLIC_ORIGINS||'').split(',').map(s=>s.trim()).filter(Boolean))
 for(const o of origins){let u;try{u=new URL(o)}catch{};if(!u||u.origin!==o||u.protocol!=='https:'&&u.hostname!=='localhost')throw Error('List exact HTTPS origins in PUBLIC_ORIGINS, such as https://www.example.com.')}
 const rate=env.PUBLIC_RATE===undefined?10:Number(env.PUBLIC_RATE)
 if(!Number.isInteger(rate)||rate<1||rate>1000)throw Error('Set PUBLIC_RATE to 1–1000 messages per minute per visitor.')
 // Named keys let several apps share one agent; transcripts and logs show which app sent each message.
 const clients=new Map([['default',auth]])
 for(const entry of (env.ACCESS_KEYS||'').split(',').map(s=>s.trim()).filter(Boolean)){
   const [name,...rest]=entry.split(':'),key=rest.join(':')
   if(!/^[A-Za-z0-9_-]{1,40}$/.test(name)||name==='default'||clients.has(name)||key.length<32||key===admin||[...clients.values()].includes(key))throw Error('Write ACCESS_KEYS as name:key pairs separated by commas. Use unique names and random keys of at least 32 characters.')
   clients.set(name,key)
 }
 // The webhook's key, the last part of its address.
 const trigger=env.TRIGGER_KEY
 if(trigger!==undefined&&(!/^[A-Za-z0-9_-]{32,}$/.test(trigger)||trigger===admin||[...clients.values()].includes(trigger)))throw Error('Set TRIGGER_KEY to its own random key of at least 32 letters, digits, - or _. See SETUP.md.')
 const setting=(name,fallback,min,max)=>{
   const v=env[name]===undefined||env[name]===''?fallback:Number(env[name])
   if(!Number.isInteger(v)||v<min||v>max)throw Error('Set '+name+' to a whole number from '+min+' to '+max+'.')
   return v
 }
 // A chat has no time limit unless CHAT_TIMEOUT sets one. MODEL_TIMEOUT is a guard against a model call that never
 // answers, so a stuck provider cannot hold a chat, or a trigger run nobody watches, forever.
 const timeout=env.CHAT_TIMEOUT?setting('CHAT_TIMEOUT',0,10,86400)*1000:0,modelTimeout=setting('MODEL_TIMEOUT',1800,10,86400)*1000
 const capacity=setting('MAX_CONCURRENT',4,1,64)
 // Spending caps in US dollars per UTC day: DAILY_BUDGET_USD for the server, CLIENT_DAILY_BUDGET_USD for each app key,
 // each signed-in person, and public visitors together, priced with MODEL_PRICES.
 const money=name=>{
   if(env[name]===undefined||env[name]==='')return null
   const v=Number(env[name])
   if(!(v>0&&v<=1e6))throw Error('Set '+name+' to an amount in US dollars, such as 20.')
   return v
 }
 const budget=money('DAILY_BUDGET_USD'),clientBudget=money('CLIENT_DAILY_BUDGET_USD')
 const prices={}
 for(const entry of (env.MODEL_PRICES||'').split(',').map(s=>s.trim()).filter(Boolean)){
   const m=entry.match(/^([^/=]+)\/([^=]+)=(\d+(?:\.\d+)?)\/(\d+(?:\.\d+)?)(?:\/(\d+(?:\.\d+)?))?$/)
   if(!m)throw Error('Write MODEL_PRICES as Provider/model=input/output, or input/output/cached input, in dollars per million tokens, such as Gemini/gemini-3-flash=0.3/2.5.')
   prices[m[1].trim()+'/'+m[2].trim()]={input:Number(m[3]),output:Number(m[4]),...(m[5]!=null?{cached:Number(m[5])}:{})}
 }
 // SPEECH_PRICE: what spoken answers cost, in US dollars per million characters, as the deployer's account is billed.
 const speechPrice=env.SPEECH_PRICE===undefined||env.SPEECH_PRICE===''?null:Number(env.SPEECH_PRICE)
 if(speechPrice!==null&&!(speechPrice>=0&&speechPrice<=1e6))throw Error('Set SPEECH_PRICE to US dollars per million characters, such as 15.')
 // FALLBACK_MODEL, written like claude:claude-haiku-5-5, answers when the main model's provider fails or is overloaded.
 const fallback=env.FALLBACK_MODEL?(()=>{
   const m=String(env.FALLBACK_MODEL).match(/^(claude|gemini|deepseek|openrouter|hf|openai|custom):(.+)$/)
   if(!m)throw Error('Write FALLBACK_MODEL as claude:<model>, gemini:<model>, deepseek:<model>, openrouter:<model>, hf:<model>, openai:<model> or custom:<NAME>:<model>.')
   const provider={claude:'Anthropic',gemini:'Gemini',deepseek:'DeepSeek',openrouter:'OpenRouter',hf:'Hugging Face',openai:'OpenAI',custom:'Custom'}[m[1]]
   if(provider==='Custom')customEndpoint(env,m[2])
   else if(!env[providerKey(provider)])throw Error('FALLBACK_MODEL needs '+providerKey(provider)+'.')
   return {provider,model:m[2]}
 })():null
 return {auth,admin,origins,rate,clients,trigger,timeout,modelTimeout,capacity,budget,clientBudget,prices,speechPrice,fallback}
}

// Today's spending, kept in spending.json, and holds for model calls still running.
function spendingLedger(folder,{budget,clientBudget,prices}){
 const fs=require('node:fs'),spendFile=require('node:path').join(folder,'spending.json')
 let spend={day:'',total:0,clients:{}}
 try{spend={...spend,...JSON.parse(fs.readFileSync(spendFile,'utf8'))}}catch{}
 const spent=()=>{const day=new Date().toISOString().slice(0,10);if(spend.day!==day)spend={day,total:0,clients:{}};return spend}
 const holds=new Set()
 // Reserve against both limits synchronously, before the provider receives the request.
 // Count serialized bytes plus framing allowance and the provider's full output allowance.
 // Returns the hold, false when a cap would be passed, or nothing when no cap applies.
 function reserve(request,who,body,output){
   if(!(budget||clientBudget)||!providerKey(request.provider))return
   return holdAmount(who,usageCost(request.provider,request.model,{input:Buffer.byteLength(body)+512,output},prices))
 }
 // A hold of a known amount, such as speech priced by its characters.
 function holdAmount(who,amount){
   if(!(budget||clientBudget))return
   const s=spent()
   let total=s.total,client=s.clients[who]||0
   for(const hold of holds){
     total+=hold.amount
     if(hold.who===who)client+=hold.amount
   }
   if(amount==null||!Number.isFinite(amount)||budget&&total+amount>budget||clientBudget&&client+amount>clientBudget)return false
   const hold={who,amount}
   holds.add(hold)
   return hold
 }
 function charge(who,cost){
   if(!cost)return
   const s=spent()
   s.total+=cost;s.clients[who]=(s.clients[who]||0)+cost
   try{fs.writeFileSync(spendFile+'.tmp',JSON.stringify(s),{mode:0o600});fs.renameSync(spendFile+'.tmp',spendFile)}
   catch{console.error('Could not save spending.json. Check the data folder.')}
 }
 return {spent,reserve,holdAmount,release:hold=>holds.delete(hold),charge}
}

// A request body of up to most characters, or null when it is longer.
async function readBody(req,most){
 let body=''
 req.setEncoding('utf8')
 for await(const chunk of req){body+=chunk;if(body.length>most)return null}
 return body
}

function createAgentServer(env,folder){
 rememberSecrets(env)
 const http=require('node:http'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto')
 const file=path.join(folder,'workflow.json')
 const {auth,admin,origins,rate,clients,trigger,timeout,modelTimeout,capacity,budget,clientBudget,prices,speechPrice,fallback}=serverSettings(env)
 const ledger=spendingLedger(folder,{budget,clientBudget,prices}),spent=ledger.spent
 agentConnectorStore=connectorTokenStore(folder,env)
 const digest=s=>crypto.createHash('sha256').update(s).digest()
 const permitted=(req,key)=>!!key&&securityRules().sameSecret(req.headers.authorization,'Bearer '+key)
 const client=req=>[...clients].find(([,key])=>permitted(req,key))?.[0]
 const metrics={requests:new Map(),chats:0,failures:0,seconds:0,cost:0,input:0,output:0,fallbacks:0,capped:0}
 const sso=singleSignOn(env,auth)
 const traces=traceExporter(env)
 const logRequests=env.LOG_REQUESTS!=='0'
 const page=fs.readFileSync(path.join(folder,'..','chat.html'),'utf8')
 const log=conversationLog(folder,env.TRANSCRIPT_DAYS)
 log.prune()
 // Passage vectors for search by meaning, kept across workflow versions so unchanged documents are not read again:
 // in memory, or in PostgreSQL with pgvector when STUDIO_VECTOR_URL is set, so restarts and other copies reuse them.
 const vectors=env.STUDIO_VECTOR_URL?vectorDatabase(env.STUDIO_VECTOR_URL,String(env.LOCAL_EMBED_URL||'').replace(/\/+$/,'')):new Map()
 function compile(input){
   const spec=deploymentSpec(input)
   const missing=spec.requirements.filter(k=>!settingPresent(env,k))
   if(missing.length)throw Error('Missing server settings: '+missing.join(', '))
   if(budget||clientBudget){
     // A cap needs a price for every cloud model the workflow (and its sub-workflows) can call.
     const refs=new Set(),walk=v=>{if(Array.isArray(v))v.forEach(walk);else if(v&&typeof v==='object'){if(typeof v.model==='string'&&v.model&&['agent','decision'].includes(v.type))refs.add(v.model);Object.values(v).forEach(walk)}}
     walk(spec.project)
     const unpriced=[...refs].map(ref=>({provider:spec.workflow.provider(ref),model:spec.workflow.modelId(ref)})).concat(fallback?[fallback]:[])
       .filter(m=>providerKey(m.provider)&&usageCost(m.provider,m.model,{input:0,output:0},prices)===null).map(m=>m.provider+'/'+m.model)
     if(unpriced.length)throw Error('Spending caps need prices for '+[...new Set(unpriced)].join(', ')+'. Add them to MODEL_PRICES.')
     if(speechSettings(spec.project)?.engine==='OpenAI'&&speechPrice===null)throw Error('Spending caps need a price for spoken answers. Set SPEECH_PRICE in US dollars per million characters.')
   }
   if(origins.size&&spec.project.nodes.some(n=>n.type==='approval'))throw Error('Public chat cannot include Human approval steps. Remove PUBLIC_ORIGINS or the approval step.')
   // Anonymous visitors should not run code and downloads on this server.
   if(origins.size&&spec.autonomous)throw Error('Public chat cannot include autonomous agents. Remove PUBLIC_ORIGINS or choose Automatic tools for the agent.')
   agentRunSpace(spec,env,path.join(folder,'runs'),(id,name)=>'/files/'+id+'/'+name.split('/').map(encodeURIComponent).join('/'),path.join(folder,'..','sandbox'))
   // With CHAT_TIMEOUT, an autonomous agent stops a minute early to write its summary.
   if(spec.autonomous&&timeout)spec.autonomyLimits={seconds:Math.max(5,timeout/1000-60)}
   // Documents searched by meaning are read now, so the first chat does not wait for them.
   if(spec.requirements.includes('LOCAL_EMBED_URL')){
     spec.meaning=meaningModels(env,vectors)
     spec.meaning.embed(knowledgePassages([...spec.project.nodes,...Object.values(spec.project.library||{}).flatMap(p=>p.nodes)]).map(p=>p.text))
       .catch(e=>console.error('Could not read the documents for search by meaning: '+hideSecrets(e.message)))
   }
   spec.version=digest(JSON.stringify(spec.project)).toString('hex')
   spec.threads=log.loadThreads(spec.version)
   spec.pending=new Map()
   return spec
 }
 let active=compile(JSON.parse(fs.readFileSync(file,'utf8'))),inFlight=0,closing=false
 // Scheduled runs of the live workflow. They count toward the spending limits and show in transcripts as "schedule".
 const quiet={on(){},writableFinished:true}
 const background=(message,who)=>converse({message},who,undefined,quiet,false,undefined,()=>{}).then(([code,reply])=>{if(code!==200)console.error('The '+who+' run stopped: '+(reply?.error||code))})
 let stopSchedules=startSchedules(active.project.schedules,s=>background(s.message,'schedule'))
 // Triggers watch WATCH_<NAME>_FOLDER, or inbox/<name> in the data folder, and the connected Gmail or Outlook inbox.
 const triggerRun=({message,attachments,source,error,mail})=>error?(console.error('Trigger '+source+': '+error),Promise.resolve()):
   converse({message,...(attachments?{attachments}:{})},'trigger',undefined,quiet,false,undefined,()=>{},mail?{mail}:undefined).then(([code,reply])=>{if(code!==200)console.error('The trigger run '+source+' stopped: '+(reply?.error||code))})
 const watchSeconds=env.WATCH_SECONDS?Number(env.WATCH_SECONDS):10
 if(!Number.isInteger(watchSeconds)||watchSeconds<1||watchSeconds>3600)throw Error('Set WATCH_SECONDS to a whole number of seconds from 1 to 3600.')
 const watch=()=>startTriggers(active.project.triggers,triggerRun,{state:triggerState(path.join(folder,'triggers.json')),env,store:agentConnectorStore,seconds:{folder:watchSeconds,email:Math.max(60,watchSeconds)},accepts:acceptedInputs(active.project),
   folderFor:t=>env['WATCH_'+triggerSlug(t)+'_FOLDER']||path.join(folder,'inbox',triggerSlug(t).toLowerCase())})
 let stopTriggers=watch()
 // Chat apps answer like the chat page. Telegram and Slack connect out; WhatsApp and Teams post to /bot/<app>.
 const channelAsk=(data,overrides,who)=>converse(data,who,undefined,quiet,false,undefined,()=>{},overrides).then(([,reply])=>reply)
 const sharedFor=url=>{
   const [, , id,...rest]=url.split('/')
   try{return active.workspaces?.read(id,rest.map(decodeURIComponent).join('/'))}catch{return null}
 }
 const publicBase=/^https:\/\/[^/\s]+\/?$/.test(env.PUBLIC_URL||'')?env.PUBLIC_URL:undefined
 const talk=()=>startChannels(active.project.channels,channelAsk,{env,state:channelState(path.join(folder,'channels.json')),files:sharedFor,base:publicBase,greeting:active.project.page?.greeting,language:active.project.page?.language,report:(t,e)=>console.error(e.message)})
 let channels=talk()
 const visitors=new Map()
 const cleanup=setInterval(()=>{
   for(const [id,pause] of active.pending)if(pause.until<Date.now())active.pending.delete(id)
   for(const [id,thread] of active.threads)if(thread.until<Date.now())active.threads.delete(id)
   for(const [ip,times] of visitors)if(times.every(t=>Date.now()-t>60000))visitors.delete(ip)
 },60000)
 cleanup.unref()
 function meteredGenerate(meter,who,stop){
   return async(r,signal)=>{
     const call=async(request,fallbackUsed)=>{
       let hold
       function reserve(body,output){
         hold=ledger.reserve(request,who,body,output)
         if(hold===false){meter.capped=true;stop();throw Error('Spending limit reached')}
       }
       const record={provider:request.provider,model:request.model,start:Date.now(),fallback:fallbackUsed}
       meter.calls.push(record)
       try{
         return await generateForServer(env,request,signal?AbortSignal.any([signal,AbortSignal.timeout(modelTimeout)]):AbortSignal.timeout(modelTimeout),u=>{
           const t=usageTokens(u),c=usageCost(request.provider,request.model,t,prices)
           if(t){record.input=t.input;record.output=t.output;meter.input+=t.input;meter.output+=t.output}
           const cost=c??hold?.amount
           if(cost!=null){record.cost=cost;meter.cost+=cost;ledger.charge(who,cost)}
           ledger.release(hold)
         },reserve)
       }catch(e){record.error=e.status?'http_'+e.status:e.name||'error';throw e}
       finally{ledger.release(hold);record.end=Date.now()}
     }
     try{return await call(r)}
     catch(e){
       // Not on cancellation, invalid requests (4xx other than 408/429) or when the fallback is the same model.
       if(!fallback||signal?.aborted||meter.capped||(e.status&&e.status<500&&![408,429].includes(e.status))||(fallback.provider===r.provider&&fallback.model===r.model))throw e
       metrics.fallbacks++
       return call({...r,provider:fallback.provider,model:fallback.model},true)
     }
   }
 }
 // Runs one chat message for the chat page, API clients and MCP clients alike: checks, spending caps, the run, the transcript.
 // Returns [status, reply]. With stream, progress and step lines are written to res before the reply.
 async function converse(data,who,origin,res,stream,traceparent,setUsage,live){
   if(data?.review){
     if(typeof data.approved!=='boolean'||(data.text!==undefined&&(typeof data.text!=='string'||data.text.length>250000)))return [400,{error:'Choose a review action.'}]
   }else if(typeof data?.message!=='string'||!data.message.trim()&&!hasAudio(data)||data.message.length>20000)return [400,{error:'Enter a message.'}]
   try{checkAttachments(data.attachments,active.project)}catch(e){return [400,{error:e.message}]}
   if(data.memory!==undefined&&!(Array.isArray(data.memory)&&data.memory.length<=30&&data.memory.every(f=>typeof f==='string'&&f.length<=300)))return [400,{error:'Check the remembered facts.'}]
   try{(typeof createWorkflow==='function'?createWorkflow:require('./engine')).checkChoices(data.choices)}catch(e){return [400,{error:e.message}]}
   if(closing)return [503,{error:'Server restarting. Try again shortly.'}]
   if(inFlight>=capacity)return [429,{error:'Server busy. Try again shortly.'}]
   {
     const s=spent()
     if(budget&&s.total>=budget||clientBudget&&(s.clients[who]||0)>=clientBudget){metrics.capped++;return [429,{error:'The daily spending limit for this agent has been reached. Try again tomorrow.'}]}
   }
   const controller=new AbortController()
   const meter={input:0,output:0,cost:0,calls:[],capped:false}
   setUsage(meter)
   const trace=traces?.start(traceparent)
   let code=500
   res.on('close',()=>{if(!res.writableFinished)controller.abort()})
   inFlight++
   const started=Date.now()
   // With "stream":true the reply is JSON lines: progress updates while the workflow runs, then the result.
   let progress,step
   if(stream){
     res.writeHead(200,{'Content-Type':'application/x-ndjson'})
     ;({progress,overrides:step}=chatStream(res,who))
   }else if(live)step=live
   try{
     const response=await runConversation(active,data,timeout?AbortSignal.any([controller.signal,AbortSignal.timeout(timeout)]):controller.signal,meteredGenerate(meter,who,()=>controller.abort()),env,undefined,undefined,progress,step)
     if(typeof response.answer==='string'){
       log.saveThreads(active.version,active.threads)
       try{
         const turn=log.record({session:response.session,message:data.review?'(review '+(data.approved?'approved':'declined')+')':data.message,answer:response.answer,ms:Date.now()-started,client:who,...(origin?{origin}:{})})
         if(turn)response.turn=turn
       }catch{console.error('Could not record the transcript. Check the data folder.')}
     }
     metrics.chats++
     return [code=response.error?409:200,response]
   }catch(e){
     metrics.chats++;metrics.failures++
     if(meter.capped){metrics.capped++;return [code=429,{error:'This call exceeds the remaining daily spending limit. Try a smaller request or wait for other calls to finish.'}]}
     return [code=502,{error:(/^(TimeoutError|AbortError)$/.test(e?.name)||/\b(timed out|aborted)\b/i.test(e?.message))&&!controller.signal.aborted?(timeout&&Date.now()-started>=timeout-1000?'The run took longer than CHAT_TIMEOUT allows.':'The model did not answer within MODEL_TIMEOUT.'):runFailure(e?.status)}]
   }
   finally{
     metrics.seconds+=(Date.now()-started)/1000;controller.abort();inFlight--
     metrics.cost+=meter.cost;metrics.input+=meter.input;metrics.output+=meter.output
     traces?.send(trace,{start:started,end:Date.now(),client:who,workflow:active.project.name,cost:meter.cost,input:meter.input,output:meter.output,status:code},meter.calls)
   }
 }

 // ---- Routes. Each receives the request's context c: req, res and json(status,obj), plus who sent the request and
 // what it used, for the request log.

 // One JSON line per request on standard output. Message content is never logged.
 const loggedRoutes=['/','/health','/ready','/widget.js','/metrics','/chat','/mcp','/feedback','/speak','/admin/workflow','/admin/transcripts','/login','/logout','/auth/me','/bot/whatsapp','/bot/teams']
 function logRequest(c){
   const {req,res}=c,begun=Date.now()
   res.on('finish',()=>{
     const route=loggedRoutes.includes(req.url)?req.url:req.url.startsWith('/auth/callback')?'/auth/callback':req.url.startsWith('/files/')?'/files':req.url.startsWith('/hook/')?'/hook':'other'
     const key=route+' '+res.statusCode
     metrics.requests.set(key,(metrics.requests.get(key)||0)+1)
     if(logRequests&&!['/health','/ready'].includes(route))console.log(JSON.stringify({type:'request',at:new Date().toISOString(),method:req.method,route,status:res.statusCode,ms:Date.now()-begun,client:c.who,...(c.usage?{tokens:c.usage.input+c.usage.output,cost:Number(c.usage.cost.toFixed(6))}:{})}))
   })
 }
 function chatPage({res}){
   res.writeHead(200,{'Content-Type':'text/html;charset=utf-8','Content-Security-Policy':"default-src 'none'; img-src 'self' data:; media-src 'self' blob:; connect-src 'self'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'"})
   // Reading aloud follows the live workflow, which Studio may have replaced since the package was made.
   const speech=speechSettings(active.project),said=speech?JSON.stringify({engine:speech.engine==='OpenAI'?'server':'device',auto:!!speech.auto}).replace(/"/g,'&quot;'):''
   return res.end(String(page).replace(/data-speak="[^"]*"/,()=>'data-speak="'+said+'"'))
 }
 function readiness({json}){
   try{fs.accessSync(folder,fs.constants.W_OK);return json(closing?503:200,{ready:!closing,inFlight})}
   catch{return json(503,{ready:false,error:'The data folder is not writable.'})}
 }
 // Prometheus counters, for METRICS_TOKEN or the deploy token.
 function metricsText({req,res,json}){
   if(!permitted(req,env.METRICS_TOKEN||admin))return json(401,{error:'Access denied.'})
   res.writeHead(200,{'Content-Type':'text/plain; version=0.0.4'})
   return res.end(['# TYPE sentinel_requests_total counter',...[...metrics.requests].map(([k,n])=>{const [route,status]=k.split(' ');return 'sentinel_requests_total{route="'+route+'",status="'+status+'"} '+n}),
     '# TYPE sentinel_chats_total counter','sentinel_chats_total '+metrics.chats,'# TYPE sentinel_chat_failures_total counter','sentinel_chat_failures_total '+metrics.failures,
     '# TYPE sentinel_chat_seconds_total counter','sentinel_chat_seconds_total '+metrics.seconds.toFixed(3),'# TYPE sentinel_in_flight gauge','sentinel_in_flight '+inFlight,
     '# TYPE sentinel_tokens_total counter','sentinel_tokens_total{direction="input"} '+metrics.input,'sentinel_tokens_total{direction="output"} '+metrics.output,
     '# TYPE sentinel_cost_usd_total counter','sentinel_cost_usd_total '+metrics.cost.toFixed(6),'# TYPE sentinel_spend_today_usd gauge','sentinel_spend_today_usd '+spent().total.toFixed(6),
     '# TYPE sentinel_fallbacks_total counter','sentinel_fallbacks_total '+metrics.fallbacks,'# TYPE sentinel_capped_total counter','sentinel_capped_total '+metrics.capped].join('\n')+'\n')
 }
 function signedInUser({req,json}){
   const user=sso.enabled?sso.user(req):null
   return json(user||!sso.enabled?200:401,{sso:!!sso.enabled,...(user?{user}:{})})
 }
 // The support widget's script, for the websites in PUBLIC_ORIGINS.
 function widgetScript({res,json}){
   if(!origins.size)return json(404,{error:'Unknown route.'})
   res.writeHead(200,{'Content-Type':'text/javascript;charset=utf-8','Cross-Origin-Resource-Policy':'cross-origin'})
   return res.end(chatWidget(active.project.page))
 }
 const pageRoutes={'/':chatPage,'/health':({json})=>json(200,{ok:true}),'/ready':readiness,'/metrics':metricsText,'/auth/me':signedInUser,'/widget.js':widgetScript}
 async function signIn({req,res,json}){
   if(req.url==='/logout')return sso.logout(req,res)
   try{return req.url==='/login'?await sso.login(req,res):await sso.callback(req,res)}
   catch{return json(502,{error:'The identity provider could not be reached.'})}
 }
 // Files an autonomous agent shared. The task id in the address is random and unguessable; files expire after a day.
 function sharedFile({req,res,json}){
   const [, , id,...rest]=req.url.split('?')[0].split('/')
   let file
   try{file=active.workspaces.read(id,rest.map(decodeURIComponent).join('/'))}catch{return json(404,{error:'This file is not available. Files are kept for a day.'})}
   const name=file.name.split('/').pop(),ext=(name.match(/\.([a-z0-9]+)$/i)?.[1]||'').toLowerCase()
   const types={xlsx:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',csv:'text/csv',json:'application/json',txt:'text/plain',md:'text/markdown',png:'image/png',mp4:'video/mp4',pdf:'application/pdf',docx:'application/vnd.openxmlformats-officedocument.wordprocessingml.document'}
   res.writeHead(200,{'Content-Type':types[ext]||'application/octet-stream','Content-Disposition':'attachment; filename="'+name.replace(/[^\w.\- ]/g,'_')+'"','Content-Security-Policy':"sandbox; default-src 'none'"})
   return res.end(file.data)
 }
 // The agent as an MCP server (Streamable HTTP, JSON responses), so Claude, ChatGPT, Cursor or n8n can use it as a tool.
 // Same access keys, spending caps and transcripts as /chat.
 async function mcpRoute(c){
   const {req,res,json}=c
   if(req.method!=='POST')return json(405,{error:'Use POST: this MCP server answers JSON-RPC requests.'})
   if(!(c.who=client(req)))return json(401,{error:'Access denied. Send an access key as a Bearer token.'})
   let msg
   try{
     const body=await readBody(req,520000)
     if(body===null)return json(413,{error:'Request too large.'})
     msg=JSON.parse(body)
   }catch{return json(400,{jsonrpc:'2.0',id:null,error:{code:-32700,message:'Parse error'}})}
   const out=await mcpAnswer(msg,active.project,active.version,data=>converse(data,c.who,undefined,res,false,req.headers.traceparent,m=>c.usage=m))
   if(!out){res.writeHead(202);return res.end()}
   return json(out.status,out.body)
 }
 // Optional webhook: POST /hook/<TRIGGER_KEY> starts a run, so a form, a CRM or a monitoring tool can hand the agent work.
 async function hookRoute(c){
   const {req,json}=c
   if(!trigger||!securityRules().sameSecret(req.url.slice(6),trigger))return json(404,{error:'Unknown route.'})
   if(req.method!=='POST')return json(405,{error:'Use POST.'})
   c.who='webhook'
   let message
   try{
     const body=await readBody(req,100000)
     if(body===null)return json(413,{error:'Request too large.'})
     message=webhookMessage(body,req.headers['content-type'])
   }catch(e){return json(400,{error:e.message})}
   // The run continues after the reply, so senders with short timeouts are not kept waiting.
   background(message,'webhook')
   return json(202,{accepted:true})
 }
 // Public visitors may send PUBLIC_RATE messages a minute each. Behind a reverse proxy set TRUST_PROXY=1 so limits
 // apply to the visitor, not the proxy. The last address is the one the proxy added; a visitor can make up the others.
 function withinRate(req){
   const ip=(env.TRUST_PROXY==='1'&&String(req.headers['x-forwarded-for']||'').split(',').pop().trim())||req.socket?.remoteAddress||'unknown'
   const times=(visitors.get(ip)||[]).filter(t=>Date.now()-t<60000)
   if(times.length>=rate)return false
   visitors.set(ip,[...times,Date.now()])
   return true
 }
 // The deploy token for Studio's requests; an app key or a signed-in person for chats. Signed-in people use their
 // session cookie, and their requests must come from this agent's own page. Returns [status, reply] when refused.
 function refusal(c,manage){
   const {req}=c
   if(manage?permitted(req,admin):(c.who=client(req)))return
   const user=!manage&&!req.headers.authorization&&sso.enabled?sso.user(req):null
   if(!user)return [401,{error:sso.enabled&&!manage?'Sign in first.':'Access denied.'}]
   if(req.method==='POST'&&req.headers.origin!==sso.origin)return [403,{error:'Request denied.'}]
   c.who='sso:'+user
 }
 // The deployment as Studio's Deploy panel shows it.
 const deploymentStatus=()=>({service:'sentinel-agent-v1',workflowVersion:11,version:active.version,name:active.project.name,transcripts:log.enabled,public:origins.size>0,sso:!!sso.enabled,
   spending:{day:spent().day,total:Number(spent().total.toFixed(6)),budget,clientBudget},fallback:fallback?fallback.provider+'/'+fallback.model:null,
   configured:['STUDIO_MCP_URL','STUDIO_MCP_TOOLS','TAVILY_API_KEY','HF_TOKEN','OPENAI_API_KEY','ANTHROPIC_API_KEY','GEMINI_API_KEY','DEEPSEEK_API_KEY','OPENROUTER_API_KEY','LOCAL_MODEL_URL','LOCAL_TRANSCRIBE_URL','LOCAL_IMAGE_URL','LOCAL_EMBED_URL','LOCAL_RERANK_URL','STUDIO_VECTOR_URL',...Object.keys(env).filter(k=>/^CUSTOM_[A-Z0-9_]{1,40}_URL$/.test(k)).sort(),...[...new Set(Object.keys(env).map(k=>k.match(/^STUDIO_MCP_SERVER_([A-Z0-9_]{1,40})_(URL|COMMAND)$/)?.[1]).filter(Boolean))].sort().map(n=>'STUDIO_MCP_SERVER_'+n+'_URL'),...Object.keys(env).filter(k=>/^STUDIO_DB_[A-Z0-9_]{1,40}_URL$/.test(k)).sort(),'GITHUB_TOKEN','STUDIO_GOOGLE_CLIENT_ID','STUDIO_GOOGLE_CLIENT_SECRET','STUDIO_GOOGLE_REFRESH_TOKEN','STUDIO_MICROSOFT_CLIENT_ID','STUDIO_MICROSOFT_REFRESH_TOKEN','STUDIO_NOTION_TOKEN','STUDIO_ATLASSIAN_URL','STUDIO_ATLASSIAN_EMAIL','STUDIO_ATLASSIAN_TOKEN'].filter(k=>settingPresent(env,k))})
 function transcripts({req,res,json}){
   if(req.method!=='GET')return json(405,{error:'Use GET.'})
   res.writeHead(200,{'Content-Type':'application/x-ndjson','Content-Disposition':'attachment; filename="transcripts.jsonl"'})
   return res.end(log.read())
 }
 // A new workflow from Studio. If-Match must name the running version, so an older copy cannot overwrite a newer one.
 function replaceWorkflow({req,json},data){
   if(req.headers['if-match']!==active.version)return json(409,{error:'The deployment changed. Check the server again.'})
   let next
   try{next=compile(data)}catch(e){return json(422,{error:/^Public chat/.test(e.message)?e.message:'Review workflow and provider settings.'})}
   try{
     fs.writeFileSync(file+'.tmp',JSON.stringify(next.project),{mode:0o600})
     fs.renameSync(file+'.tmp',file)
     active=next
     log.saveThreads(active.version,active.threads)
     stopSchedules();stopSchedules=startSchedules(active.project.schedules,s=>background(s.message,'schedule'))
     stopTriggers();stopTriggers=watch()
     channels.stop();channels=talk()
   }catch{return json(500,{error:'Cannot save workflow. Check the server data directory.'})}
   return json(200,deploymentStatus())
 }
 // An answer read aloud with OpenAI speech, counted in the spending limits at SPEECH_PRICE, like model calls.
 async function speak({req,res,json},data,who){
   const speech=speechSettings(active.project)
   if(speech?.engine!=='OpenAI')return json(404,{error:'This agent reads answers aloud with the device’s own voice.'})
   const text=typeof data?.text==='string'?data.text.trim():''
   if(!text||text.length>4096)return json(400,{error:'Send up to 4,096 characters to read aloud.'})
   const cost=speechPrice===null?0:text.length*speechPrice/1e6,hold=ledger.holdAmount(who,cost)
   if(hold===false){metrics.capped++;return json(429,{error:'The daily spending limit for this agent has been reached. Try again tomorrow.'})}
   const abort=new AbortController();res.on('close',()=>abort.abort())
   try{
     const audio=await synthesizeSpeech(text,speech,env,AbortSignal.any([abort.signal,AbortSignal.timeout(60000)]))
     ledger.charge(who,cost);metrics.cost+=cost
     res.writeHead(200,{'Content-Type':'audio/mpeg','Content-Length':audio.length,'Cache-Control':'no-store'});res.end(audio)
   }catch(e){return json(502,{error:e.message})}
   finally{ledger.release(hold)}
 }
 function feedback({json},data){
   try{log.feedback(data?.turn,data?.rating,data?.note);return json(200,{ok:true})}
   catch(e){return json(400,{error:e.message})}
 }

 const server=http.createServer(async(req,res)=>{
   res.setHeader('Cache-Control','no-store')
   res.setHeader('X-Content-Type-Options','nosniff')
   const json=(status,obj)=>{
     if(res.headersSent){res.end(JSON.stringify(obj)+'\n');return}
     res.writeHead(status,{'Content-Type':'application/json'});res.end(JSON.stringify(obj))
   }
   const c={req,res,json}
   logRequest(c)
   if(req.method==='GET'&&Object.hasOwn(pageRoutes,req.url))return pageRoutes[req.url](c)
   if(sso.enabled&&req.method==='GET'&&(req.url==='/login'||req.url==='/logout'||req.url.startsWith('/auth/callback?')))return signIn(c)
   // Studio manages the deployment from its own origin.
   const manage=['/admin/workflow','/admin/transcripts'].includes(req.url)
   if(manage&&req.headers.origin){
     if(req.headers.origin!==env.STUDIO_ORIGIN)return json(403,{error:'Studio origin is not allowed.'})
     res.setHeader('Access-Control-Allow-Origin',env.STUDIO_ORIGIN)
     res.setHeader('Access-Control-Allow-Methods','GET, PUT')
     res.setHeader('Access-Control-Allow-Headers','Authorization, Content-Type, If-Match')
     if(req.method==='OPTIONS'){res.writeHead(204);return res.end()}
   }
   if(req.method==='GET'&&req.url.startsWith('/files/')&&active.workspaces)return sharedFile(c)
   if(req.url==='/mcp')return mcpRoute(c)
   if(req.url.startsWith('/hook/'))return hookRoute(c)
   if(/^\/bot\/(whatsapp|teams)(\?|$)/.test(req.url)){
     c.who=req.url.slice(5).split('?')[0]
     const body=req.method==='POST'?await readBody(req,1000000):''
     if(body===null)return json(413,{error:'Request too large.'})
     const [status,reply,type]=await channels.webhook(c.who,req,body)
     if(type){res.writeHead(status,{'Content-Type':type});return res.end(reply)}
     return json(status,reply)
   }
   if(!manage&&!['/chat','/feedback','/speak'].includes(req.url))return json(404,{error:'Unknown route.'})
   const visitor=!manage&&origins.has(req.headers.origin)
   if(visitor){
     res.setHeader('Access-Control-Allow-Origin',req.headers.origin)
     res.setHeader('Vary','Origin')
     res.setHeader('Access-Control-Allow-Methods','POST')
     res.setHeader('Access-Control-Allow-Headers','Content-Type')
     if(req.method==='OPTIONS'){res.writeHead(204);return res.end()}
     if(!withinRate(req))return json(429,{error:'Too many messages. Wait a minute and try again.'})
     c.who='public'
   }else{
     const refused=refusal(c,manage)
     if(refused)return json(...refused)
   }
   if(req.url==='/admin/transcripts')return transcripts(c)
   if(manage&&req.method==='GET')return json(200,deploymentStatus())
   if(req.method!==(manage?'PUT':'POST')||!req.headers['content-type']?.startsWith('application/json'))return json(400,{error:'Expected JSON.'})
   let data
   try{
     const body=await readBody(req,manage?4000000:36e6)
     if(body===null)return json(413,{error:'Request too large.'})
     data=JSON.parse(body)
   }catch{return json(400,{error:'Invalid request.'})}
   if(manage)return replaceWorkflow(c,data)
   if(req.url==='/feedback')return feedback(c,data)
   if(req.url==='/speak')return speak(c,data,c.who)
   // Allow or Deny for a command the agent wants to run, from the chat that was asked.
   if(data?.action==='approve'){const [code,reply]=(typeof answerApproval==='function'?answerApproval:require('./shell').answerApproval)(data,c.who);return json(code,reply)}
   // A message the chat adds to the task its agent is working on.
   if(data?.action==='steer'){const [code,reply]=steerTask(data,c.who);return json(code,reply)}
   const [code,reply]=await converse(data,c.who,visitor?req.headers.origin:undefined,res,data.stream===true,req.headers.traceparent,m=>c.usage=m)
   return json(code,reply)
 })
 server.on('close',()=>{clearInterval(cleanup);stopSchedules();stopTriggers();channels.stop()})
 // Stops new chats, waits for running ones (up to ms), then saves chat memory.
 server.drain=async(ms=30000)=>{
   closing=true;stopSchedules();stopTriggers();channels.stop()
   const until=Date.now()+ms
   while(inFlight>0&&Date.now()<until)await new Promise(r=>setTimeout(r,200))
   log.saveThreads(active.version,active.threads)
   return inFlight
 }
 return server
}

// Sign-in for the chat page through your identity provider (Microsoft Entra ID, Google, Okta, Auth0, Keycloak…)
// with OpenID Connect: authorization code flow with PKCE, ID token signature and claim checks, signed session cookie.
function singleSignOn(env,secret,fetcher=fetch){
 const crypto=require('node:crypto')
 if(!env.OIDC_ISSUER)return {enabled:false}
 const issuer=env.OIDC_ISSUER.replace(/\/+$/,''),client=env.OIDC_CLIENT_ID
 let site
 try{site=new URL(env.PUBLIC_URL)}catch{}
 const local=u=>['localhost','127.0.0.1','[::1]'].includes(u.hostname)
 if(!client||!site||site.pathname!=='/'||!(site.protocol==='https:'||local(site)))throw Error('Single sign-on needs OIDC_CLIENT_ID and PUBLIC_URL, the HTTPS address of this agent such as https://agent.example.com.')
 if(!/^https:\/\//.test(issuer)&&!local(new URL(issuer)))throw Error('OIDC_ISSUER must be an HTTPS address.')
 const domains=(env.OIDC_ALLOWED_DOMAINS||'').split(',').map(s=>s.trim().toLowerCase().replace(/^@/,'')).filter(Boolean)
 const emails=new Set((env.OIDC_ALLOWED_EMAILS||'').split(',').map(s=>s.trim().toLowerCase()).filter(Boolean))
 if(!domains.length&&!emails.size&&env.OIDC_ALLOW_ALL!=='1')throw Error('Set OIDC_ALLOWED_DOMAINS or OIDC_ALLOWED_EMAILS to choose who may sign in, or OIDC_ALLOW_ALL=1 when your identity provider already limits access.')
 const hours=Number(env.OIDC_SESSION_HOURS||12)
 if(!(hours>0&&hours<=720))throw Error('Set OIDC_SESSION_HOURS from 1 to 720.')
 const origin=site.origin,callback=origin+'/auth/callback',secure=site.protocol==='https:'
 const key=crypto.createHmac('sha256',secret).update('sentinel-sso-v1').digest()
 const b64=v=>Buffer.from(v).toString('base64url')
 const sign=obj=>{const body=b64(JSON.stringify(obj));return body+'.'+crypto.createHmac('sha256',key).update(body).digest('base64url')}
 const open=token=>{
   const [body,mac]=String(token||'').split('.')
   if(!body||!mac)return null
   const want=crypto.createHmac('sha256',key).update(body).digest()
   const got=Buffer.from(mac,'base64url')
   if(got.length!==want.length||!crypto.timingSafeEqual(got,want))return null
   try{const v=JSON.parse(Buffer.from(body,'base64url'));return v.exp>Date.now()?v:null}catch{return null}
 }
 const cookies=req=>Object.fromEntries(String(req.headers.cookie||'').split(';').map(c=>c.trim().split('=')).filter(p=>p.length>=2).map(([k,...v])=>[k,v.join('=')]))
 const cookie=(name,value,seconds,path='/')=>name+'='+value+'; Path='+path+'; HttpOnly; SameSite=Lax; Max-Age='+seconds+(secure?'; Secure':'')
 let discovered,keys
 async function config(){
   if(discovered&&discovered.until>Date.now())return discovered
   const r=await fetcher(issuer+'/.well-known/openid-configuration',{redirect:'error',signal:AbortSignal.timeout(10000)})
   const d=await r.json()
   if(!r.ok||d.issuer?.replace(/\/+$/,'')!==issuer||!d.authorization_endpoint||!d.token_endpoint||!d.jwks_uri)throw Error('Identity provider settings could not be read.')
   return discovered={...d,until:Date.now()+3600000}
 }
 async function publicKey(kid,refresh){
   if(!keys||refresh){const c=await config();const r=await fetcher(c.jwks_uri,{redirect:'error',signal:AbortSignal.timeout(10000)});keys=(await r.json()).keys||[]}
   const jwk=keys.find(k=>k.kid===kid)||(!kid&&keys.length===1?keys[0]:null)
   if(!jwk&&!refresh)return publicKey(kid,true)
   if(!jwk)throw Error('Unknown signing key.')
   return crypto.createPublicKey({key:jwk,format:'jwk'})
 }
 async function verify(idToken,nonce){
   const [h,p,s]=String(idToken).split('.')
   const header=JSON.parse(Buffer.from(h,'base64url')),claims=JSON.parse(Buffer.from(p,'base64url'))
   const algs={RS256:['sha256',{}],PS256:['sha256',{padding:crypto.constants.RSA_PKCS1_PSS_PADDING,saltLength:32}],ES256:['sha256',{dsaEncoding:'ieee-p1363'}]}
   if(!algs[header.alg])throw Error('Unsupported token signature.')
   const k=await publicKey(header.kid)
   const [hash,options]=algs[header.alg]
   if(!crypto.verify(hash,Buffer.from(h+'.'+p),{key:k,...options},Buffer.from(s,'base64url')))throw Error('Invalid token signature.')
   const now=Date.now()/1000,aud=[].concat(claims.aud)
   if(claims.iss?.replace(/\/+$/,'')!==issuer||!aud.includes(client)||(aud.length>1&&claims.azp&&claims.azp!==client)||!(claims.exp>now-60)||claims.iat>now+300||claims.nonce!==nonce)throw Error('Invalid token claims.')
   return claims
 }
 function allowed(claims){
   const email=String(claims.email||claims.preferred_username||'').toLowerCase()
   if(claims.email_verified===false)return null
   if(env.OIDC_ALLOW_ALL==='1')return email||claims.sub
   if(!email.includes('@'))return null
   return emails.has(email)||domains.includes(email.split('@').pop())?email:null
 }
 const redirect=(res,to,set)=>{res.writeHead(302,{Location:to,...(set?{'Set-Cookie':set}:{})});res.end()}
 return {
   enabled:true,origin,
   // The signed-in person for a request, or null.
   user(req){return open(cookies(req).sentinel_session)?.user||null},
   async login(req,res){
     const c=await config()
     const flow={state:b64(crypto.randomBytes(18)),nonce:b64(crypto.randomBytes(18)),verifier:b64(crypto.randomBytes(32)),exp:Date.now()+600000}
     const url=new URL(c.authorization_endpoint)
     for(const [k,v] of Object.entries({response_type:'code',client_id:client,redirect_uri:callback,scope:env.OIDC_SCOPES||'openid email profile',state:flow.state,nonce:flow.nonce,code_challenge:b64(crypto.createHash('sha256').update(flow.verifier).digest()),code_challenge_method:'S256'}))url.searchParams.set(k,v)
     redirect(res,url.href,cookie('sentinel_flow',sign(flow),600,'/auth'))
   },
   async callback(req,res){
     const query=new URL(req.url,origin).searchParams
     const flow=open(cookies(req).sentinel_flow)
     const words=chatWords('',(typeof acceptedLanguages==='function'?acceptedLanguages:require('./i18n').acceptedLanguages)(req.headers['accept-language']))
     const fail=text=>{res.writeHead(403,{'Content-Type':'text/html;charset=utf-8','Set-Cookie':cookie('sentinel_flow','',0,'/auth')});res.end('<!doctype html><html lang="'+words.code+'"><meta charset="utf-8"><title>'+words('Sign-in failed')+'</title><p style="font:16px system-ui;margin:10vh auto;max-width:520px">'+words(text)+' <a href="/login">'+words('Try again')+'</a></p>')}
     if(!flow||!query.get('code')||query.get('state')!==flow.state)return fail('The sign-in link expired or was already used.')
     try{
       const c=await config()
       const form=new URLSearchParams({grant_type:'authorization_code',code:query.get('code'),redirect_uri:callback,code_verifier:flow.verifier,client_id:client})
       const headers={'Content-Type':'application/x-www-form-urlencoded',Accept:'application/json'}
       if(env.OIDC_CLIENT_SECRET)headers.Authorization='Basic '+Buffer.from(encodeURIComponent(client)+':'+encodeURIComponent(env.OIDC_CLIENT_SECRET)).toString('base64')
       const r=await fetcher(c.token_endpoint,{method:'POST',headers,body:form,redirect:'error',signal:AbortSignal.timeout(15000)})
       const tokens=await r.json().catch(()=>({}))
       if(!r.ok||!tokens.id_token)throw Error('token')
       const user=allowed(await verify(tokens.id_token,flow.nonce))
       if(!user)return fail('Your account is not allowed to use this agent. Ask its owner for access.')
       redirect(res,'/',[cookie('sentinel_session',sign({user:String(user).slice(0,200),exp:Date.now()+hours*3600000}),hours*3600),cookie('sentinel_flow','',0,'/auth')])
     }catch{fail('Sign-in could not be completed.')}
   },
   logout(req,res){redirect(res,'/',cookie('sentinel_session','',0))}
 }
}
// Sends one trace per chat to an OpenTelemetry collector (OTLP over HTTP, JSON): the chat and each model call,
// with token counts, cost and status. Message text is never included.
function traceExporter(env,fetcher=fetch){
 const endpoint=env.OTEL_EXPORTER_OTLP_TRACES_ENDPOINT||(env.OTEL_EXPORTER_OTLP_ENDPOINT?env.OTEL_EXPORTER_OTLP_ENDPOINT.replace(/\/+$/,'')+'/v1/traces':'')
 if(!endpoint)return null
 const url=new URL(endpoint)
 if(!['https:','http:'].includes(url.protocol))throw Error('Set OTEL_EXPORTER_OTLP_ENDPOINT to the collector address, such as http://otel-collector:4318.')
 const headers={'Content-Type':'application/json'}
 for(const pair of (env.OTEL_EXPORTER_OTLP_HEADERS||'').split(',').map(s=>s.trim()).filter(Boolean)){
   const i=pair.indexOf('=')
   if(i<1)throw Error('Write OTEL_EXPORTER_OTLP_HEADERS as name=value pairs separated by commas.')
   headers[decodeURIComponent(pair.slice(0,i).trim())]=decodeURIComponent(pair.slice(i+1).trim())
 }
 const service=env.OTEL_SERVICE_NAME||'sentinel-agent'
 const id=bytes=>require('node:crypto').randomBytes(bytes).toString('hex')
 const value=v=>typeof v==='number'?(Number.isInteger(v)?{intValue:String(v)}:{doubleValue:v}):typeof v==='boolean'?{boolValue:v}:{stringValue:String(v)}
 const attributes=o=>Object.entries(o).filter(([,v])=>v!==undefined&&v!==null).map(([key,v])=>({key,value:value(v)}))
 const nano=ms=>String(BigInt(Math.round(ms*1000))*1000n)
 let warned=false
 // traceparent from the caller joins its distributed trace.
 return {
   start(traceparent){
     const m=String(traceparent||'').match(/^00-([0-9a-f]{32})-([0-9a-f]{16})-[0-9a-f]{2}$/)
     return {traceId:m?.[1]||id(16),parent:m?.[2],spanId:id(8)}
   },
   send(ctx,chat,calls){
     const spans=[{traceId:ctx.traceId,spanId:ctx.spanId,...(ctx.parent?{parentSpanId:ctx.parent}:{}),name:'chat',kind:2,startTimeUnixNano:nano(chat.start),endTimeUnixNano:nano(chat.end),
       attributes:attributes({'sentinel.client':chat.client,'sentinel.workflow':chat.workflow,'sentinel.cost_usd':chat.cost,'gen_ai.usage.input_tokens':chat.input,'gen_ai.usage.output_tokens':chat.output,'sentinel.model_calls':calls.length,'http.response.status_code':chat.status}),
       status:{code:chat.status<400?1:2}},
       ...calls.map(c=>({traceId:ctx.traceId,spanId:id(8),parentSpanId:ctx.spanId,name:'chat '+c.model,kind:3,startTimeUnixNano:nano(c.start),endTimeUnixNano:nano(c.end),
         attributes:attributes({'gen_ai.operation.name':'chat','gen_ai.system':c.provider,'gen_ai.request.model':c.model,'gen_ai.usage.input_tokens':c.input,'gen_ai.usage.output_tokens':c.output,'sentinel.cost_usd':c.cost,'sentinel.fallback':c.fallback||undefined,'error.type':c.error}),
         status:{code:c.error?2:1}}))]
     const body={resourceSpans:[{resource:{attributes:attributes({'service.name':service})},scopeSpans:[{scope:{name:'sentinel-agent'},spans}]}]}
     return fetcher(url,{method:'POST',headers,body:JSON.stringify(body),redirect:'error',signal:AbortSignal.timeout(5000)})
       .then(r=>{r.body?.cancel();if(!r.ok)throw Error(r.status)})
       .catch(e=>{if(!warned){warned=true;console.error('Could not send traces to '+url.host+' ('+(e.message||e)+'). Later failures are not logged.')}})
   }
 }
}

// Script for an approved website: <script src="https://agent.example.com/widget.js" data-title="Ask us" defer></script>
// The chat page design's colour and title carry over to the widget; a data-title on the script tag still wins.
function chatWidget(design){
 const title=typeof design?.title==='string'&&design.title.trim()?design.title.trim().slice(0,60):''
 // The widget's own words, in the design's language or in each one there is, for the reader's browser to choose from.
 const said=['Chat with us','Close','Message','Send','Helpful','Not helpful','Replies are written by AI and may be wrong. Do not share sensitive information.','Could not reach the assistant. Try again later.',
   'Too many messages. Wait a minute and try again.','Server busy. Try again shortly.','Server restarting. Try again shortly.','The daily spending limit for this agent has been reached. Try again tomorrow.']
 const packs=typeof chatPageText==='object'?chatPageText:require('./i18n').chatPageText,only=design?.language
 const table=Object.fromEntries((only?[only]:Object.keys(packs)).filter(c=>packs[c]).map(c=>[c,Object.fromEntries(said.filter(t=>packs[c][t]).map(t=>[t,packs[c][t]]))]))
 const code=`(()=>{
${typeof pickLanguage==='function'?pickLanguage:require('./i18n').pickLanguage}
const words=${JSON.stringify(table).replace(/</g,'\\u003c')},lang=pickLanguage(${JSON.stringify(only||'')},null,['en',...Object.keys(words)]),say=t=>words[lang]?.[t]||t
const script=document.currentScript,base=new URL(script.src).origin,title=script.dataset.title||'Chat with us'
const host=document.createElement('div');document.body.append(host)
const root=host.attachShadow({mode:'open'})
root.innerHTML='<style>:host{all:initial}*{box-sizing:border-box;font:15px system-ui}.open{position:fixed;right:20px;bottom:20px;background:#3267ef;color:#fff;border:0;border-radius:24px;padding:12px 18px;cursor:pointer;box-shadow:0 6px 24px #0003;z-index:2147483646}section{position:fixed;right:20px;bottom:76px;width:min(380px,calc(100vw - 40px));height:min(540px,calc(100vh - 110px));background:#fff;border-radius:14px;box-shadow:0 10px 40px #0004;display:flex;flex-direction:column;overflow:hidden;z-index:2147483647}section[hidden]{display:none}header{background:#3267ef;color:#fff;padding:12px 14px;font-weight:600;display:flex;justify-content:space-between}header button{background:none;border:0;color:#fff;cursor:pointer;font-size:18px}.log{flex:1;overflow:auto;padding:12px;background:#f6f8fc}.log p{white-space:pre-wrap;overflow-wrap:anywhere;background:#fff;border-radius:10px;padding:10px;margin:8px 0;line-height:1.5;color:#172340}.log p.user{background:#e6eeff;margin-left:15%}.rate{display:flex;gap:6px;margin:-4px 0 8px}.rate button{border:1px solid #d6deed;background:#fff;border-radius:8px;cursor:pointer;padding:2px 8px}.rate button:disabled{opacity:.5}form{display:flex;gap:8px;padding:10px;border-top:1px solid #e3e8f2}textarea{flex:1;resize:none;border:1px solid #d6deed;border-radius:8px;padding:8px}form button{background:#3267ef;color:#fff;border:0;border-radius:8px;padding:0 14px;cursor:pointer}form button:disabled{opacity:.5}small{display:block;padding:0 12px 10px;color:#5a6a88;font-size:12px}</style><button class="open"></button><section hidden role="dialog"><header><span></span><button class="close" aria-label="Close">×</button></header><div class="log" aria-live="polite"></div><form><textarea rows="2" maxlength="8000" required aria-label="Message"></textarea><button>Send</button></form><small></small></section>'
const $=s=>root.querySelector(s),panel=$('section'),log=$('.log'),entry=$('textarea'),send=$('form button')
$('.open').textContent=title;$('header span').textContent=title;send.textContent=say('Send');$('small').textContent=say('Replies are written by AI and may be wrong. Do not share sensitive information.')
$('.close').setAttribute('aria-label',say('Close'));entry.setAttribute('aria-label',say('Message'))
$('.open').onclick=()=>{panel.hidden=!panel.hidden;if(!panel.hidden)entry.focus()}
$('.close').onclick=()=>{panel.hidden=true}
let session
function add(text,kind){const p=document.createElement('p');p.className=kind;p.textContent=text;log.append(p);log.scrollTop=log.scrollHeight;return p}
function rate(turn){
 const row=document.createElement('div');row.className='rate'
 for(const [rating,label] of [['up','👍'],['down','👎']]){
  const b=document.createElement('button');b.textContent=label;b.setAttribute('aria-label',say(rating==='up'?'Helpful':'Not helpful'))
  b.onclick=async()=>{row.querySelectorAll('button').forEach(x=>x.disabled=true);try{await fetch(base+'/feedback',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({turn,rating})})}catch{}}
  row.append(b)
 }
 log.append(row)
}
entry.onkeydown=e=>{if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();$('form').requestSubmit()}}
$('form').onsubmit=async e=>{
 e.preventDefault()
 const message=entry.value.trim()
 if(!message||send.disabled)return
 add(message,'user');entry.value='';send.disabled=true
 const wait=add('…','reply')
 try{
  const res=await fetch(base+'/chat',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({message,session})})
  const data=await res.json()
  wait.textContent=res.ok?data.answer:say(data.error)
  if(res.ok){session=data.session||session;if(data.turn)rate(data.turn)}
 }catch{wait.textContent=say('Could not reach the assistant. Try again later.')}
 finally{send.disabled=false;entry.focus()}
}
})()`
 return code.replace("script.dataset.title||'Chat with us'",()=>'script.dataset.title||'+(title?JSON.stringify(title):"say('Chat with us')"))
}

if(typeof module!=='undefined')module.exports={localServices,deploymentSpec,runFailure,chatStream,runConversation,agentRunSpace,createAgent,pageDesign,generateForServer,conversationLog,webhookMessage,mcpTool,mcpAnswer,serverSettings,spendingLedger,readBody,createAgentServer,singleSignOn,traceExporter,chatWidget}
