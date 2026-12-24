// Templates. The gallery's are the templates of Studio's own catalog (catalog/templates, see catalog/README.md),
// read live from GitHub so new ones need no new Studio; the server falls back to its cached or shipped copy.
// Ones people save or import are JSON files in the templates folder of the Studio data folder.
// A template holds either an agent recipe ("agent") or a whole project exported from Studio ("project").
//   agent.tools      built-in tool names, connected to the agent; the model chooses when to use them
//   agent.notes      a knowledge block with sample content the user replaces with their own
//   agent.fields     structured output, one "name (text|list|number|yes/no): description" per line
//   agent.hideEvidence  leave tool results out of the answer, for drafts people send on
//   agent.tests      test cases for Test → Run tests; match is Contains, Excludes, Equals, In order or Valid JSON
const userTemplatesHere=()=>!teamSession&&location.protocol==='http:'
// The catalog's templates as gallery cards. Each is read, checked against its hash, when it is opened.
async function templateCatalog(){
 let builtin=[]
 if(location.protocol!=='file:')try{
   const r=await fetch('/catalog',{method:'POST',headers:studioHeaders(),body:JSON.stringify({action:'list',source:'',quick:true})})
   if(r.ok){
     const lang=(document.documentElement.lang||'en').toLowerCase()
     builtin=(await r.json()).items.filter(i=>i.kind==='template').map(i=>{
       const own=i.translations?.[lang]||i.translations?.[lang.split('-')[0]]
       return {catalogId:i.id,name:i.name,description:i.description,category:i.category,icon:i.icon,author:i.author,own}
     })
   }
 }catch{}
 let mine=[]
 if(userTemplatesHere())try{mine=(await userTemplates('list')).templates||[]}catch{}
 return {builtin,mine}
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
 if(t.catalogId){
   try{t=(await requestCatalog('get',{id:t.catalogId,source:''})).content;checkTemplate(t)}catch(e){return toast(e.message)}
 }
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
function templateCards(list,kind){
 const known=k=>typeof icons!=='undefined'&&Object.hasOwn(icons,k)?k:'LayoutTemplate'
 return '<div class="enterpriseGrid">'+list.map((t,i)=>'<div class="templateCard"><button class="enterpriseCard" data-template="'+kind+':'+i+'"><span'+(t.own?.category?' translate="no"':'')+'>'+icon(known(t.icon),17)+esc(t.own?.category||t.category||'Template')+'</span><strong'+(t.own?.name?' translate="no"':'')+'>'+esc(t.own?.name||t.name)+'</strong><small'+(t.own?.description?' translate="no"':'')+'>'+esc(t.own?.description||t.description||'')+'</small><b>'+esc(t.catalogId?(t.author&&t.author!=='Sentinel Studio'?'By '+t.author:''):t.agent?(t.agent.tools||[]).concat(t.agent.notes?[t.agent.notes.name]:[]).join(' · ')||(t.agent.fields?'Structured fields':'Writing'):(t.project.nodes.filter(n=>n.type==='agent').length+' agent'+(t.project.nodes.filter(n=>n.type==='agent').length===1?'':'s')))+'</b></button>'+
   (kind==='mine'?'<button class="templateDelete iconOnly" data-delete-template="'+esc(t.file)+'" title="Delete '+esc(t.name)+'" aria-label="Delete '+esc(t.name)+'">'+icon('Trash2',14)+'</button>':'')+'</div>').join('')+'</div>'
}
// The community catalog: templates, tool files and skills people share, listed in a JSON index (see catalog/README.md).
// Studio shows what each item can do, read from the file itself, before anything is installed. Installed items
// follow the agent's Approvals setting like everything else.
async function requestCatalog(action,extra={}){
 const response=await fetch('/catalog',{method:'POST',headers:studioHeaders(),body:JSON.stringify({action,source:workspace.catalogSource||'',...extra})})
 const data=await response.json().catch(()=>({error:'Start the latest Studio server and reload.'}))
 if(!response.ok)throw Error(data.error)
 return data
}
const catalogKinds={template:['LayoutTemplate','Template'],tool:['Wrench','Tool'],skill:['BookOpen','Skill']}
async function openCatalog(kind='all'){
 if(!userTemplatesHere())return toast('Use Studio on your computer to browse the community catalog.')
 dialog('Community catalog','<p>Templates, tools and skills people share. Studio shows what each one can do before you install it.</p>'+
   '<div class="catalogKinds">'+[['all','All'],['template','Templates'],['tool','Tools'],['skill','Skills']].map(([k,label])=>'<button class="outline" data-kind="'+k+'" aria-pressed="'+(k===kind)+'">'+label+'</button>').join('')+'</div>'+
   '<label class="field">Search<input id="catalogSearch" type="search" placeholder="Name, description or author"></label>'+
   '<div id="catalogList" role="status">Loading…</div>'+
   '<details class="otherKits"><summary>Catalog address</summary><p>Use another catalog, such as your team’s. Leave it empty for Studio’s own.</p><label class="field">Address<input id="catalogSource" placeholder="https://…/index.json" value="'+esc(workspace.catalogSource||'')+'"></label><button class="outline" id="catalogLoad">Use this catalog</button></details>')
 let items=[],official=true
 const box=$('catalogList')
 const draw=()=>{
   const words=$('catalogSearch').value.trim().toLowerCase().split(/\s+/).filter(Boolean)
   const shown=items.filter(i=>(kind==='all'||i.kind===kind)&&words.every(w=>(i.name+' '+i.description+' '+i.author).toLowerCase().includes(w)))
   const state={installed:'<span class="catalogState">Installed</span>',update:'<span class="catalogState update">Update available</span>'}
   box.innerHTML=shown.length?'<div class="enterpriseGrid">'+shown.map(i=>'<button class="enterpriseCard" data-item="'+esc(i.id)+'"><span>'+icon(catalogKinds[i.kind][0],17)+catalogKinds[i.kind][1]+'</span><strong>'+esc(i.name)+'</strong><small>'+esc(i.description)+'</small><b>'+(i.reviewed?icon('ShieldCheck',14)+'<span>Reviewed</span>':'<span>Community</span>')+(i.author?'<span> · '+esc(i.author)+'</span>':'')+(state[catalogState(i)]||'')+'</b></button>').join('')+'</div>'
     :'<p>'+(!items.length?'This catalog is empty.':words.length?'Nothing matches your search.':'Nothing of this kind yet.')+'</p>'
   if(!official)box.insertAdjacentHTML('afterbegin','<p class="hint">Items from this catalog are not reviewed by Studio.</p>')
   box.querySelectorAll('[data-item]').forEach(b=>b.onclick=()=>installFromCatalog(items.find(i=>i.id===b.dataset.item),()=>openCatalog(kind)))
 }
 $('catalogSearch').oninput=draw
 const load=async()=>{
   box.textContent='Loading…'
   try{({items,official}=await requestCatalog('list'));draw()}catch(e){box.textContent=e.message}
 }
 $('modal').querySelectorAll('[data-kind]').forEach(b=>b.onclick=()=>{
   kind=b.dataset.kind
   $('modal').querySelectorAll('[data-kind]').forEach(x=>x.setAttribute('aria-pressed',String(x===b)))
   draw()
 })
 $('catalogLoad').onclick=()=>{workspace.catalogSource=$('catalogSource').value.trim();persistProjects();load()}
 load()
}
// What an item can do, read from its own file: what it reaches, what it changes and what it needs.
function catalogEffects(item,content){
 if(item.kind==='skill')return [['Instructions only. An agent reads them when they fit the task; they cannot run anything themselves.']]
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
 const present=item.kind==='tool'?(had.tools||[]).some(id=>myTools().some(t=>t.id===id)):item.kind==='skill'?(workspace.blocks||[]).some(b=>b.type==='skill'&&b.name===had.name):!!had.file
 if(!present)return 'none'
 return had.sha256===item.sha256?'installed':'update'
}
async function removeFromCatalog(item){
 const had=catalogInstalled()[item.id]
 if(!had)return
 if(had.kind==='tool'){workspace.tools=myTools().filter(t=>!(had.tools||[]).includes(t.id))}
 else if(had.kind==='skill'){workspace.blocks=(workspace.blocks||[]).filter(b=>!(b.type==='skill'&&b.name===had.name));library()}
 else await userTemplates('delete',{file:had.file})
 delete catalogInstalled()[item.id]
 persistProjects()
 toast('Removed '+item.name)
}
async function installFromCatalog(item,back){
 let content,effects
 try{({content}=await requestCatalog('get',{id:item.id}));effects=catalogEffects(item,content)}catch(e){return toast(e.message)}
 const state=catalogState(item)
 const remember=extra=>{catalogInstalled()[item.id]={kind:item.kind,sha256:item.sha256,...extra};persistProjects()}
 dialog((state==='update'?'Update ':'Install ')+item.name,'<p>'+esc(item.description)+'</p><p><b>'+(item.reviewed?'Reviewed by Studio':'Community item, not reviewed by Studio')+'</b>'+(item.author?' · <span>'+esc(item.author)+'</span>':'')+'</p>'+
   '<h3>What it can do</h3><ul>'+effects.map(parts=>'<li>'+parts.map(p=>'<span>'+esc(p)+'</span>').join(' ')+'</li>').join('')+'</ul>'+
   (item.kind==='skill'?'<label class="field">Instructions<textarea rows="10" readonly id="catalogSkill"></textarea></label>':'')+
   (state==='none'?'':'<p class="hint">'+(state==='update'?'You have an older version. Updating replaces it.':'This is installed.')+'</p><button class="outline full" id="catalogRemove">Remove</button>'),state==='update'?'Update':state==='installed'?'Install again':'Install',()=>{
   try{
     if(item.kind==='tool'){
       const list=content.sentinelToolPack===1?content.tools:Array.isArray(content)?content:[content]
       const added=installTools(list)
       remember({tools:added.map(m=>m.id)})
       toast('Added '+added.map(m=>m.name).join(', ')+' to My tools')
     }else if(item.kind==='skill'){
       const guide=skillText(content),same=(workspace.blocks||[]).find(b=>b.type==='skill'&&b.name===item.name)
       // An update replaces the installed skill's instructions in place.
       if(same&&state!=='none'){Object.assign(same,{description:item.description,guide,version:(same.version||1)+1});persistProjects();library();toast('Updated '+item.name)}
       else saveBlock({type:'skill',value:'Markdown instructions',name:item.name,description:item.description,guide})
       remember({name:item.name})
     }else{
       const old=catalogInstalled()[item.id]?.file
       userTemplates('save',{template:content}).then(async({file})=>{
         if(old&&old!==file)await userTemplates('delete',{file:old}).catch(()=>{})
         remember({file});toast('Added '+content.name+' to your templates.');templates()
       },e=>toast(e.message))
     }
   }catch(e){toast(e.message);return false}
 })
 if(item.kind==='skill')$('catalogSkill').value=skillText(content)
 if(state!=='none')$('catalogRemove').onclick=async()=>{
   try{await removeFromCatalog(item);$('modal').close();back?.()}catch(e){toast(e.message)}
 }
}
// A SKILL.md without its front matter, as Import SKILL.md reads it.
function skillText(text){
 const body=String(text||'').replace(/^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/,'').trim()
 if(!body||body.length>24000)throw Error('A skill holds up to 24,000 characters.')
 return body
}
