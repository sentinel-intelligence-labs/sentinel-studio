// The Library: everything that can be added to a project, in one window with search and filters. It lists
// Studio's catalog (templates, tools, skills and connectors to MCP servers, read live from GitHub, see catalog/README.md) and what is yours:
// templates you saved, My tools and My blocks. Each item shows what it can do before it is used; Open as new
// project or Add to canvas installs it first when it is not installed yet. The left panel keeps the core
// blocks and the blocks you pinned or used last.
const libraryKinds={all:'All',template:'Templates',tool:'Tools',skill:'Skills',connector:'Connectors',mine:'Mine'}
const libraryLabels={template:['LayoutTemplate','Template'],tool:['Wrench','Tool'],skill:['BookOpen','Skill'],connector:['Cable','Connector'],function:['Braces','Function'],knowledge:['Database','Knowledge']}
let libraryView={kind:'all',category:'',query:''}
// Everything the Library lists, as entries with one shape. Items installed from the catalog are listed once,
// as the catalog item, except under Mine, which lists all that is yours.
async function libraryEntries(){
 let items=[],official=true,problem=''
 try{({items,official}=await requestCatalog('list',{quick:true}))}catch(e){problem=e.message}
 let templates=[]
 if(userTemplatesHere())try{templates=(await userTemplates('list')).templates||[]}catch{}
 if(diskSession&&!teamSession)try{mcpServers=new Set(((await mcpCall({action:'list'})).mcp||[]).map(s=>s.name))}catch{}
 const lang=(document.documentElement.lang||'en').toLowerCase()
 const taken={tools:new Set(),names:new Set(),files:new Set()}
 const entries=items.filter(i=>catalogKinds[i.kind]).map(i=>{
   const state=catalogState(i),had=catalogInstalled()[i.id]
   if(state!=='none'){(had.tools||[]).forEach(id=>taken.tools.add(id));if(had.name)taken.names.add(had.name);if(had.file)taken.files.add(had.file)}
   return {id:'catalog:'+i.id,kind:i.kind,name:i.name,description:i.description,author:i.author,category:i.category||'',icon:i.icon,
     own:i.translations?.[lang]||i.translations?.[lang.split('-')[0]],item:i,state,reviewed:i.reviewed}
 })
 const builtin=builtinTemplates().map(t=>({id:t.id,kind:'template',name:t.name,description:t.description,category:t.category,icon:t.icon,builtin:t,reviewed:true}))
 entries.push(...builtin)
 const mine=[
   ...templates.map(t=>({id:'template:'+t.file,kind:'template',name:t.name,description:t.description||'',category:t.category||'',icon:t.icon,template:t,fromCatalog:taken.files.has(t.file)})),
   ...myTools().map(m=>({id:'tool:'+m.id,kind:'tool',name:m.name,description:m.description||m.summary||'',category:'',tool:m,fromCatalog:taken.tools.has(m.id)})),
   ...(workspace.blocks||[]).map((b,i)=>({b,i})).filter(({b})=>['tool','skill','function','knowledge'].includes(b.type)).map(({b,i})=>({id:'block:'+i,kind:b.type,name:b.name,description:b.description||'',category:'',block:i,pinned:b.pinned===true,fromCatalog:b.type==='skill'&&taken.names.has(b.name)}))
 ].map(e=>({...e,mine:true}))
 return {entries:[...entries,...mine],official,problem}
}
function libraryText(e,key){return e.own?.[key]||e[key]||''}
async function openLibrary(kind){
 if(location.protocol==='file:')return toast('Open Studio from its server to use the library.')
 if(kind)libraryView={kind,category:'',query:''}
 const view=libraryView
 dialog('Library',
   '<div class="catalogKinds" role="group" aria-label="Show">'+Object.entries(libraryKinds).map(([k,label])=>'<button class="outline" data-kind="'+k+'" aria-pressed="'+(k===view.kind)+'">'+label+'</button>').join('')+'</div>'+
   '<div class="libraryFilters"><label class="librarySearch">'+icon('Search',16)+'<input id="librarySearch" type="search" placeholder="Search by name, description or author" aria-label="Search the library"></label><select id="libraryCategory" aria-label="Category" hidden></select></div>'+
   '<div id="libraryList" role="status">Loading…</div>'+
   (userTemplatesHere()?'<details class="otherKits"><summary>Catalog address</summary><p>Use another catalog, such as your team’s. Leave it empty for Studio’s own.</p><label class="field">Address<input id="catalogSource" placeholder="https://…/index.json" value="'+esc(workspace.catalogSource||'')+'"></label><button class="outline" id="catalogLoad">Use this catalog</button></details>':''))
 const modal=$('modal'),box=$('libraryList')
 $('librarySearch').value=view.query
 let data={entries:[],official:true,problem:''}
 const draw=()=>{
   const words=view.query.trim().toLowerCase().split(/\s+/).filter(Boolean)
   const ofKind=data.entries.filter(e=>view.kind==='mine'?e.mine:!e.fromCatalog&&(view.kind==='all'||e.kind===view.kind))
   const categories=[...new Set(ofKind.map(e=>libraryText(e,'category')).filter(Boolean))].sort((a,b)=>a.localeCompare(b))
   if(view.category&&!categories.includes(view.category))view.category=''
   const pick=$('libraryCategory'),count=c=>ofKind.filter(e=>libraryText(e,'category')===c).length
   pick.hidden=categories.length<2
   pick.innerHTML='<option value="">All categories</option>'+categories.map(c=>'<option value="'+esc(c)+'" translate="no">'+esc(c)+' ('+count(c)+')</option>').join('')
   pick.value=view.category
   pick.onchange=()=>{view.category=pick.value;draw()}
   const shown=ofKind.filter(e=>(!view.category||libraryText(e,'category')===view.category)&&words.every(w=>[libraryText(e,'name'),libraryText(e,'description'),e.author||'',libraryText(e,'category'),e.name,e.description].join(' ').toLowerCase().includes(w)))
   const badge={installed:'<span class="catalogState">Installed</span>',update:'<span class="catalogState update">Update available</span>'}
   box.innerHTML=(data.problem?'<p class="hint">'+esc(data.problem)+'</p>':'')+(data.official?'':'<p class="hint">Items from this catalog are not reviewed by Studio.</p>')+
     (shown.length?'<div class="enterpriseGrid">'+shown.map(e=>{
       const [k,label]=libraryLabels[e.kind],known=e.icon&&Object.hasOwn(icons,e.icon)?e.icon:k
       const translated=key=>e.own?.[key]?' translate="no"':''
       return '<button class="enterpriseCard" data-entry="'+esc(e.id)+'"><span'+translated('category')+'>'+icon(known,17)+esc(libraryText(e,'category')||label)+'</span><strong'+translated('name')+'>'+esc(libraryText(e,'name'))+'</strong><small'+translated('description')+'>'+esc(libraryText(e,'description'))+'</small><b>'+
         (e.mine?'<span>'+(e.pinned?'Pinned':'Mine')+'</span>':(e.reviewed?'':'<span class="notReviewed">Not reviewed</span>')+(e.author&&e.author!=='Sentinel Studio'?'<span>'+'By {}'.replace('{}',esc(e.author))+'</span>':''))+(badge[e.state]||'')+'</b></button>'
     }).join('')+'</div>':'<p>'+(!data.entries.length?'The library is empty.':words.length||view.category?'Nothing matches your search.':view.kind==='mine'?'Nothing of yours yet. What you install or save appears here.':'Nothing of this kind yet.')+'</p>')
   box.querySelectorAll('[data-entry]').forEach(b=>b.onclick=()=>libraryDetails(data.entries.find(e=>e.id===b.dataset.entry)))
 }
 $('librarySearch').oninput=()=>{view.query=$('librarySearch').value;draw()}
 modal.querySelectorAll('[data-kind]').forEach(b=>b.onclick=()=>{
   view.kind=b.dataset.kind;view.category=''
   modal.querySelectorAll('[data-kind]').forEach(x=>x.setAttribute('aria-pressed',String(x===b)))
   draw()
 })
 const load=async()=>{
   box.textContent='Loading…'
   const next=await libraryEntries()
   if(box.isConnected){data=next;draw()}
 }
 if($('catalogLoad'))$('catalogLoad').onclick=()=>{workspace.catalogSource=$('catalogSource').value.trim();persistProjects();load()}
 $('librarySearch').focus()
 load()
}
// One item: what it is, what it can do, and Open as new project or Add to canvas.
async function libraryDetails(e){
 if(!e)return
 const canvas=true,agent=node(selected)
 const agentName=agent?.type==='agent'?agent.name:''
 let content=e.template||e.tool,effects=[]
 const block=e.block!==undefined?workspace.blocks[e.block]:null
 if(e.builtin){
   effects=[['Opens as a new project. Nothing runs until you press Send.']]
 }else if(e.item){
   try{({content}=await requestCatalog('get',{id:e.item.id}));if(e.kind==='template'&&content.project)createWorkflow.askFirst(content.project);effects=catalogEffects(e.item,content)}catch(err){return toast(err.message)}
 }else if(block){
   if(block.value==='Markdown instructions')effects=catalogEffects({kind:'skill'})
 }else try{effects=catalogEffects({kind:e.kind},content)}catch(err){return toast(err.message)}
 const tools=e.kind==='tool'?(e.tool?[e.tool]:content.sentinelToolPack===1?content.tools:Array.isArray(content)?content:[content]):[]
 const guide=e.kind==='skill'?(block?block.guide||'':skillText(content)):''
 const [kindIcon,kindLabel]=libraryLabels[e.kind]
 const meta=['<span'+(e.own?.category?' translate="no"':'')+'>'+icon(e.icon&&Object.hasOwn(icons,e.icon)?e.icon:kindIcon,13)+esc(libraryText(e,'category')||kindLabel)+'</span>',
   e.mine?'<span>'+icon('UserRound',13)+'Yours</span>':e.reviewed?'':'<span class="community">Community item, not reviewed by Studio</span>',
   e.author&&e.author!=='Sentinel Studio'?'<span>'+'By {}'.replace('{}',esc(e.author))+'</span>':'',
   e.state==='installed'?'<span class="catalogState">Installed</span>':e.state==='update'?'<span class="catalogState update">Update available</span>':''].join('')
 const connector=e.kind==='connector',connects=connector&&diskSession&&!teamSession
 const placing=!connector&&e.kind!=='template'&&canvas
 const main=connector?(connects?(e.state==='none'?'Connect':'Choose tools'):''):e.kind==='template'?'Open as new project':placing?'Add to canvas':''
 const extra=[]
 if(connects&&e.state!=='none')extra.push(['libraryRemove','Remove'])
 if(e.item&&!connector&&(e.kind!=='template'||userTemplatesHere())){
   const save=e.kind==='template'?'Save to My templates':e.kind==='tool'?'Add to My tools':'Add to My blocks'
   if(e.state==='none')extra.push(['libraryInstall',save])
   if(e.state==='update')extra.push(['libraryInstall','Update'])
   if(e.state!=='none')extra.push(['libraryRemove','Remove'])
 }
 if(e.template)extra.push(['libraryRemove','Delete template'])
 if(e.tool)extra.push(['libraryRemove','Remove from My tools'])
 if(block)extra.push(['libraryPin',block.pinned?'Unpin from the side panel':'Pin to the side panel'],['libraryManage','Manage…'])
 dialog(libraryText(e,'name'),'<button class="outline" id="libraryBack">'+icon('ArrowLeft',15)+'Library</button>'+
   '<p class="libraryLead"'+(e.own?.description?' translate="no"':'')+'>'+esc(libraryText(e,'description'))+'</p><div class="libraryMeta">'+meta+'</div>'+
   (effects.length?'<section class="libraryEffects"><h3>What it can do</h3><ul>'+effects.map((parts,i)=>'<li>'+icon('CircleCheck',15)+'<div>'+parts.map(p=>'<span>'+esc(p)+'</span>').join(' ')+'</div>'+(placing&&tools.length>1?'<button class="outline" data-place="'+i+'">Add</button>':'')+'</li>').join('')+'</ul></section>':'')+
   (guide?'<label class="field">Instructions<textarea rows="10" readonly id="librarySkill"></textarea></label>':'')+
   (e.state==='update'?'<p class="hint">You have an older version. Using it here updates it.</p>':'')+
   (connector?(connects?'':'<p class="hint">'+'On a server, the administrator sets STUDIO_MCP_SERVER_{}_URL to its address.'.replace('{}',esc(mcpServerName(e.item.name)))+'</p>'):placing?'<p class="hint">'+(agentName?'Connects to {}.'.replace('{}',esc(agentName)):'Select an agent first to connect it.')+'</p>':e.kind!=='template'?'<p class="hint">Open a project to add it to the canvas.</p>':'')+
   '<div class="actions">'+extra.map(([id,label])=>'<button class="outline" id="'+id+'">'+label+'</button>').join('')+(main?'<button class="primary" id="libraryMain">'+main+'</button>':'')+'</div>')
 $('modal').querySelector('.heading>.flex').prepend($('libraryBack'))
 if(guide)$('librarySkill').value=guide
 $('libraryBack').onclick=()=>openLibrary()
 const remember=extra=>{catalogInstalled()[e.item.id]={kind:e.kind,sha256:e.item.sha256,...extra};persistProjects()}
 // Installs or updates a catalog item; returns what it became.
 const install=async()=>{
   if(e.kind==='tool'){const added=installTools(tools);remember({tools:added.map(m=>m.id)});return added}
   if(e.kind==='skill'){
     const same=(workspace.blocks||[]).find(b=>b.type==='skill'&&b.name===e.item.name)
     if(same&&e.state!=='none'){Object.assign(same,{description:e.item.description,guide,version:(same.version||1)+1});persistProjects();library()}
     else if(!same)saveBlock({type:'skill',value:'Markdown instructions',name:e.item.name,description:e.item.description,guide})
     remember({name:e.item.name})
     return (workspace.blocks||[]).findIndex(b=>b.type==='skill'&&b.name===e.item.name)
   }
   const old=catalogInstalled()[e.item.id]?.file,{file}=await userTemplates('save',{template:content})
   if(old&&old!==file)await userTemplates('delete',{file:old}).catch(()=>{})
   remember({file})
   return file
 }
 const done=message=>{toast(message);openLibrary()}
 const act=(id,fn)=>{if($(id))$(id).onclick=async()=>{try{await fn()}catch(err){toast(err.message)}}}
 act('libraryMain',async()=>{
   if(connector){
     const name=mcpServerName(content.title),url=content.remotes.find(r=>r.type==='streamable-http').url
     if(e.state==='none'){
       toast('Finish signing in on the page that opened.')
       try{await mcpSignIn(name,url)}
       catch(err){
         if(/register themselves/.test(err.message)){$('modal').close();connections(null,'mcp');return toast(err.message)}
         throw err
       }
       mcpServers.add(name);remember({name})
     }
     $('modal').close();return importMcpTools(name)
   }
   if(e.builtin){$('modal').close();return e.builtin.open()}
   if(e.kind==='template'){checkTemplate(content);return openTemplate(content)}
   if(e.kind==='tool'){
     const list=e.item&&e.state!=='installed'?await install():e.item?myTools().filter(m=>(catalogInstalled()[e.item.id].tools||[]).includes(m.id)):[e.tool]
     $('modal').close();list.forEach(placeTool)
     return
   }
   const i=e.item?(e.state==='installed'?(workspace.blocks||[]).findIndex(b=>b.type==='skill'&&b.name===catalogInstalled()[e.item.id].name):await install()):e.block
   $('modal').close();addSaved(i)
 })
 $('modal').querySelectorAll('[data-place]').forEach(b=>b.onclick=async()=>{
   try{
     const list=e.item&&e.state!=='installed'?await install():null
     const m=list?list[+b.dataset.place]:createWorkflow.toolManifest(tools[+b.dataset.place])
     $('modal').close();placeTool(myTools().find(t=>t.id===m.id)||m)
   }catch(err){toast(err.message)}
 })
 act('libraryInstall',async()=>{
   const made=await install()
   done(e.kind==='tool'?'Added '+made.map(m=>m.name).join(', ')+' to My tools':e.kind==='skill'?(e.state==='update'?'Updated '+e.item.name:'Added '+e.item.name+' to My blocks'):'Added '+content.name+' to your templates.')
 })
 act('libraryRemove',async()=>{
   if(e.item){await removeFromCatalog(e.item);return openLibrary()}
   if(e.template){
     if(!confirm('Delete this template?'))return
     await userTemplates('delete',{file:e.template.file});return done('Removed '+e.name)
   }
   workspace.tools=myTools().filter(t=>t.id!==e.tool.id);persistProjects();done('Removed '+e.name)
 })
 act('libraryPin',()=>{
   if(block.pinned)delete block.pinned;else block.pinned=true
   persistProjects();library();libraryDetails({...e,pinned:block.pinned===true})
 })
 act('libraryManage',()=>manageBlock(block,e.block))
}
