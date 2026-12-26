// Templates. The gallery's are the templates of Studio's own catalog (catalog/templates, see catalog/README.md),
// read live from GitHub so new ones need no new Studio; the server falls back to its cached or shipped copy.
// Ones people save or import are JSON files in the templates folder of the Studio data folder.
// A template holds either an agent recipe ("agent") or a whole project exported from Studio ("project").
//   agent.tools      built-in tool names, connected to the agent; the model chooses when to use them
//   agent.notes      a knowledge block with sample content the user replaces with their own
//   agent.fields     structured output, one "name (text|list|number|yes/no): description" per line
//   agent.hideEvidence  leave tool results out of the answer, for drafts people send on
//   agent.tests      test cases for Test → Run tests; match is Contains, Excludes, Equals, In order, Valid JSON or AI judge
const userTemplatesHere=()=>!teamSession&&location.protocol==='http:'
// The templates people saved or imported, for Explore templates. The catalog's are in the Library (library.js).
async function templateCatalog(){
 if(!userTemplatesHere())return []
 try{return (await userTemplates('list')).templates||[]}catch{return []}
}
async function userTemplates(action,extra={}){
 const response=await fetch('/user-templates',{method:'POST',headers:studioHeaders(),body:JSON.stringify({action,...extra})})
 const data=await response.json().catch(()=>({error:'Start the latest Studio server and reload.'}))
 if(!response.ok)throw Error(data.error)
 return data
}
// What Studio checks before a template file is offered: the same shape the server accepts.
function checkTemplate(t){
 if(!t||typeof t!=='object'||t.studioTemplate!==1||typeof t.name!=='string'||!t.name.trim()||t.name.length>80)throw Error('This is not a Studio template.')
 if(t.agent){if(typeof t.agent!=='object'||typeof t.agent.instructions!=='string')throw Error(t.name+': the agent needs instructions.')}
 else checkProjectShape({...t.project,name:t.name})
}
// The model for a new template: the default model when it can run, otherwise the largest model installed on
// this computer, otherwise the small on-device model the test panel offers to install.
async function everydayModel(){
 const preferred=workspace.defaultModel
 if(preferred&&(provider(preferred)==='On device'||hasKey(provider(preferred))))return preferred
 if(!teamSession&&location.protocol!=='file:'){
   try{
     const response=await fetch('/device',{method:'POST',headers:studioHeaders(),body:JSON.stringify({action:'status'}),signal:AbortSignal.timeout(2500)})
     // The model Studio recommends among those installed, as for new agents elsewhere.
     const best=(await response.json()).bestInstalled
     if(best)return 'device:'+best
   }catch{}
 }
 return preferred||(teamSession?'gpt-4.1-mini':'device:Qwen/Qwen3.5-2B')
}
// A template as a new project: an agent recipe becomes one agent with its tools and notes.
function templateGraph(template,model){
 if(!template.agent){
   const g=structuredClone(template.project)
   g.name=template.name
   delete g.id;delete g.placeholder
   checkProjectShape(g)
   return inlineSettings(g)
 }
 const t={...template.agent,name:template.name,area:template.category||'Assistant'}
 const input=make('input',0,220,{name:'Message',value:'Paste or type your request'})
 const agent=make('agent',300,200,{name:t.name,role:t.area,model,instructions:t.instructions})
 if(t.requireEvidence)agent.requireEvidence=true
 if(t.fields)Object.assign(agent,{output:'JSON',schema:t.fields})
 if(t.calls)agent.calls=String(t.calls)
 if(t.hideEvidence)agent.hideEvidence=true
 if(t.tools?.length&&provider(model)!=='Local')agent.toolMode='Automatic'
 const output=make('output',600,220,{name:'Reply',value:t.fields?'Fields as JSON':'Agent response'})
 const parts=(t.tools||[]).map((name,i)=>{const n=make('tool',300+i*255,420,{name,value:name});delete n.table;return n})
 if(t.notes)parts.push(make('knowledge',300+parts.length*255,420,{name:t.notes.name,value:t.notes.value}))
 return {name:t.name,sample:t.sample,nodes:[input,agent,output,...parts],edges:[[input.id,agent.id],[agent.id,output.id],...parts.map(p=>[p.id,agent.id])],
   testCases:(t.tests||[]).map(c=>({...c}))}
}
async function openTemplate(t){
 const previous=graph,model=t.agent?await everydayModel():null
 if(busy||graph!==previous)return
 let g
 try{g=templateGraph(t,model)}catch(e){return toast(e.message)}
 $('modal').close()
 newProject(g);if(!t.agent)arrange(false);fit();run()
 const sample=t.agent?t.agent.sample:t.project.sample
 if($('query')&&sample)$('query').value=sample
 toast(t.name+(model?' · '+modelLabel(model):'')+(t.agent?.notes?' · Replace the sample '+t.agent.notes.name.toLowerCase()+' with your own':''))
}
// The current project as a template in the data folder, or a template file someone shared.
function saveAsTemplate(){
 if(!userTemplatesHere())return toast('Templates are saved by the Studio desktop server.')
 dialog('Save as template','<label class="field">Name<input id="templateName" maxlength="80" value="'+esc(graph.name)+'"></label><label class="field">Category<input id="templateCategory" maxlength="40" placeholder="Customer service"></label><label class="field">Description<textarea id="templateDescription" rows="3" maxlength="300"></textarea></label>','Save',async()=>{
   const project=JSON.parse(createWorkflow.canonical(graph))
   const t={studioTemplate:1,name:$('templateName').value.trim()||graph.name,category:$('templateCategory').value.trim()||'My templates',icon:'LayoutTemplate',description:$('templateDescription').value.trim(),project}
   try{await userTemplates('save',{template:t});toast('Saved '+t.name+' to your templates.')}catch(e){toast(e.message);return false}
 })
}
async function importTemplate(file){
 try{
   const t=JSON.parse(await file.text())
   checkTemplate(t)
   await userTemplates('save',{template:t})
   toast('Added '+t.name+' to your templates.')
   templates()
 }catch(e){toast(/JSON|Unexpected/.test(e.message)?'Choose a template JSON file.':e.message)}
}
function templateRows(list){
 const known=k=>typeof icons!=='undefined'&&Object.hasOwn(icons,k)?k:'LayoutTemplate'
 return '<div class="templateRows">'+list.map((t,i)=>'<div class="templateRow"><button class="choice" data-template="mine:'+i+'">'+icon(known(t.icon),18)+'<span>'+esc(t.name)+(t.description?'<small>'+esc(t.description)+'</small>':'')+'</span></button>'+
   '<button class="templateDelete iconOnly" data-delete-template="'+esc(t.file)+'" title="Delete '+esc(t.name)+'" aria-label="Delete '+esc(t.name)+'">'+icon('Trash2',14)+'</button></div>').join('')+'</div>'
}
// Studio's catalog and others: templates, tool files and skills, listed in a JSON index (see catalog/README.md)
// and shown in the Library. Studio shows what each item can do, read from the file itself, before it is used.
// Installed items follow the agent's Approvals setting like everything else.
async function requestCatalog(action,extra={}){
 const response=await fetch('/catalog',{method:'POST',headers:studioHeaders(),body:JSON.stringify({action,source:workspace.catalogSource||'',...extra})})
 const data=await response.json().catch(()=>({error:'Start the latest Studio server and reload.'}))
 if(!response.ok)throw Error(data.error)
 return data
}
const catalogKinds={template:['LayoutTemplate','Template'],tool:['Wrench','Tool'],skill:['BookOpen','Skill'],connector:['Cable','Connector']}
// The MCP server name a connector is saved under: its title in capitals, such as HUGGING_FACE.
const mcpServerName=title=>String(title||'').toUpperCase().replace(/[^A-Z0-9]+/g,'_').replace(/^_+|_+$/g,'').slice(0,40)||'MCP'
// MCP servers in Keys & connections, read when the Library opens, so connectors know whether they are connected.
let mcpServers=new Set()
// What an item can do, read from its own file: what it reaches, what it changes and what it needs.
function catalogEffects(item,content){
 if(item.kind==='skill')return [['Instructions only. An agent reads them when they fit the task; they cannot run anything themselves.']]
 if(item.kind==='connector'){
   const remote=(content?.remotes||[]).find(r=>r?.type==='streamable-http')
   let host=''
   try{host=new URL(remote.url).host}catch{throw Error('This connector has no https address.')}
   return [['Adds '+host+' to Keys & connections as '+mcpServerName(content.title)+'.'],
     ['If it needs a sign-in, your browser opens it. The sign-in stays on this computer, never in projects.'],
     ['Then pick the tools agents may use.']]
 }
 if(item.kind==='tool'){
   const list=content?.sentinelToolPack===1?content.tools:Array.isArray(content)?content:[content]
   if(!Array.isArray(list)||!list.length||list.length>100)throw Error('A tool file holds 1 to 100 tools.')
   return list.map(raw=>{
     const m=createWorkflow.toolManifest(raw),r=m.runs
     const host=toolWhere(m).replace(/^API · /,'')
     const where=r.kind==='steps'?m.name+': runs on this computer.':r.kind==='code'?m.name+': runs its own '+r.language+' code in a sandbox on this computer, without internet or access to your files.':r.kind==='http'?m.name+': sends its inputs to '+host+(r.credential?' with your '+r.credential+' key.':'.'):r.kind==='mcp'?m.name+': uses your MCP server named '+r.server+'.':r.kind==='sql'?m.name+': uses your database named '+r.connection+'.':m.name+': uses your '+toolWhere(m)+' account.'
     return [where,m.effects==='write'?'Can change data, so each call waits for the agent’s Approvals setting.':'Reads only.',...(r.kind==='http'?['Approve '+host+' in Keys & connections before first use.']:[])]
   })
 }
 checkTemplate(content)
 const out=[['Opens as a new project. Nothing runs until you press Send.']]
 if(content.agent){
   if(content.agent.tools?.length)out.push(['Uses '+content.agent.tools.join(', ')+'.'])
   return out
 }
 const nodes=content.project.nodes||[]
 for(const n of nodes.filter(n=>n.type==='agent'&&n.toolMode==='Autonomous'))
   out.push([n.name+' works autonomously.',n.code===false?'':'It runs code in a sandbox.',n.extensions?.browser===true?'It uses a web browser.':'',n.extensions?.computer===true?'It uses the screen, mouse and keyboard once you allow it.':''].filter(Boolean))
 const tools=[...new Set(nodes.filter(n=>n.type==='tool').map(n=>n.value==='Plugin'&&n.plugin?n.name+' ('+toolWhere(n.plugin)+')':n.name))]
 if(tools.length)out.push(['Tools: '+tools.join(', ')+'.'])
 const sends=nodes.filter(n=>n.type==='action').map(n=>n.name)
 if(sends.length)out.push(['Sends results on: '+sends.join(', ')+'.'])
 return out
}
// What Studio installed from catalogs, by item id: the file's hash and what it became, so updates and removal find it.
function catalogInstalled(){
 if(!workspace.catalogInstalled||typeof workspace.catalogInstalled!=='object')workspace.catalogInstalled={}
 return workspace.catalogInstalled
}
// none, installed or update. A tool or skill removed by hand since counts as not installed.
function catalogState(item){
 const had=catalogInstalled()[item.id]
 if(!had||had.kind!==item.kind)return 'none'
 const present=item.kind==='connector'?mcpServers.has(had.name):item.kind==='tool'?(had.tools||[]).some(id=>myTools().some(t=>t.id===id)):item.kind==='skill'?(workspace.blocks||[]).some(b=>b.type==='skill'&&b.name===had.name):!!had.file
 if(!present)return 'none'
 return had.sha256===item.sha256?'installed':'update'
}
async function removeFromCatalog(item){
 const had=catalogInstalled()[item.id]
 if(!had)return
 if(had.kind==='connector'){if(mcpServers.has(had.name)){await mcpCall({action:'mcp-forget',name:had.name});mcpServers.delete(had.name)}}
 else if(had.kind==='tool'){workspace.tools=myTools().filter(t=>!(had.tools||[]).includes(t.id))}
 else if(had.kind==='skill'){workspace.blocks=(workspace.blocks||[]).filter(b=>!(b.type==='skill'&&b.name===had.name));library()}
 else await userTemplates('delete',{file:had.file})
 delete catalogInstalled()[item.id]
 persistProjects()
 toast('Removed '+item.name)
}
// A SKILL.md without its front matter, as Import SKILL.md reads it.
function skillText(text){
 const body=String(text||'').replace(/^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/,'').trim()
 if(!body||body.length>24000)throw Error('A skill holds up to 24,000 characters.')
 return body
}
