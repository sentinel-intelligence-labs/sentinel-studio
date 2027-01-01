const $=id=>document.getElementById(id)
const esc=v=>String(v??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const icon=(k,s=18)=>`<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${icons[k]}</svg>`
const types={
 agent:['Agent','Bot','#2867ed','#e7efff'],model:['Model','BrainCircuit','#8051e8','#f0eaff'],prompt:['System prompt','FileText','#de8315','#fff2dc'],role:['Role','UserRound','#3863ce','#e7edff'],
 input:['Chat input','MessageSquareText','#079b80','#dbf7f0'],output:['Chat output','MessageSquareReply','#078aa1','#dcf6fc'],
 knowledge:['Knowledge base','Database','#de4b8e','#fce7f2'],memory:['Memory','Layers','#7455d8','#eeeaff'],
 skill:['Skills','BookOpen','#8051e8','#f0eaff'],function:['Code step','Workflow','#087969','#dcf6ef'],note:['Note','StickyNote','#bd9120','#fff5cc']
}
Object.assign(types,{decision:['Decision','Workflow','#7954ce','#f2edff'],approval:['Human approval','CircleCheck','#007e72','#ddfaf4'],action:['Action','Send','#c2410c','#ffedd5'],tool:['Tools','Wrench','#bb5f11','#fff2d9']})
const flowType=n=>['agent','decision','approval','function','action'].includes(n.type)
// One line under each component name says what it is for.
const purposes={agent:'Answers with a model, tools and knowledge',tool:'Search, lookups and APIs for an agent',skill:'Reusable instructions an agent follows',function:'Reshapes text between blocks, with ready-made steps or code',input:'Where the user’s message comes in',output:'Shows the final answer',knowledge:'Documents the agent can search',memory:'Remembers earlier turns',decision:'Sends each message down one path',approval:'Pauses so a person can review',action:'Sends an email, message or webhook'}
const categories={'Build':['agent','tool','skill','function'],'Input & output':['input','output'],'Resources':['knowledge','memory'],'Workflow':['decision','approval','action']}
const badge=(k,s=18)=>`<span class="ic" style="--c:${types[k][2]};--bg:${types[k][3]}">${icon(types[k][1],s)}</span>`
const roles=['Research assistant','Writing assistant','Customer support','General assistant','Custom']
const models=['Local search']
const defaults={function:{value:'Trim',steps:[{op:'Trim'}]},decision:{value:'Please clarify the topic.'},approval:{value:'Review the draft before continuing.'},action:{value:'Slack message',credential:'',confirm:true},tool:{value:'Table lookup',table:'Adult | £8\nChild | Free'},agent:{role:'General assistant',instructions:'Answer the user’s message clearly and concisely. When knowledge is connected, base the answer on it and cite your sources.'},model:{value:models[0]},role:{value:roles[0]},prompt:{value:'Use only verified information. If you are unsure, say so.'},knowledge:{value:''},memory:{value:'4'},skill:{value:'Word count'},note:{value:'Click to edit'},input:{value:'Ask a question'},output:{value:'Agent response'}}
// A Case check made without records starts with an example check, not the Table lookup sample.
const make=(type,x,y,data={})=>({id:crypto.randomUUID(),type,x,y,name:types[type][0],...defaults[type],...(type==='tool'&&data.value==='Case check'&&data.table===undefined?{table:'CASE1 | Units | 8 | >=10 | Order log | Check balance | Two units pending'}:{}),...data})
function starter(blank=false){
 if(blank)return {name:'Untitled agent',nodes:[],edges:[]}
 const nodes=[make('agent',250,204,{name:'Research agent',model:models[0],systemPrompt:defaults.prompt.value}),make('input',0,223),make('output',540,223),make('knowledge',253,447,{value:'Sentinel Studio lets you build agents by connecting components on a visual canvas.\n\nTo build an agent, connect Chat input to an Agent and the Agent to Chat output. Choose a model in Agent settings and attach a knowledge base.\n\nLocal search ranks matching passages from connected notes without sending them to a model provider.\n\nTo run an agent, click Run workflow and type your question in the chat panel.'})]
 return {name:'Research Assistant',nodes,edges:[[1,0],[0,2],[3,0]].map(([a,b])=>[nodes[a].id,nodes[b].id])}
}
const workspace=loadProjects()
// Upgrade earlier projects without changing prompt order or sharing edits between agents.
function inlineSettings(g){
 for(const n of g.nodes){
   if(['tool','skill'].includes(n.type)&&['Tool','Skill'].includes(n.name))n.name='Tools'
   if(n.type==='agent'&&n.field){
     const mapped=n.bindings??=[]
     for(const [a,b] of g.edges){
       if(b===n.id&&!mapped.some(m=>m.from===a)&&g.nodes.some(p=>p.id===a&&['input','agent','decision','approval','function','action'].includes(p.type)))mapped.push({from:a,field:n.field,label:''})
     }
     delete n.field
   }
 }
 const previous=new Map(g.nodes.filter(n=>['model','role','prompt'].includes(n.type)).map(n=>[n.id,n]))
 if(!previous.size)return g
 const used=new Set()
 for(const a of g.nodes.filter(n=>n.type==='agent')){
   const settings=g.edges.filter(([from,to])=>to===a.id&&previous.has(from)).map(([from])=>previous.get(from))
   const model=settings.find(m=>m.type==='model')
   const role=settings.find(m=>m.type==='role')
   const prompts=settings.filter(m=>m.type==='prompt')
   if(model){a.model=model.value;used.add(model.id)}
   if(role){a.role=role.value||a.role;used.add(role.id)}
   if(prompts.length){
     a.systemPrompt=[...(a.systemPrompt?[a.systemPrompt]:[]),...prompts.map(p=>p.value)].join('\n')
     prompts.forEach(p=>used.add(p.id))
   }
 }
 const unused=[...previous.values()].filter(m=>!used.has(m.id))
 if(unused.length)g.unusedSettings=[...(Array.isArray(g.unusedSettings)?g.unusedSettings:[]),...unused]
 g.nodes=g.nodes.filter(n=>!previous.has(n.id))
 g.edges=g.edges.filter(([from,to])=>!previous.has(from)&&!previous.has(to))
 return g
}
workspace.projects.concat(workspace.closed).forEach(inlineSettings)
delete workspace.expandModels
let graph=workspace.projects[workspace.index]
// Whether a text is a name, role or text someone gave a project, block or tool, which no language file translates.
function ownWords(text){
 const named=x=>x&&(x.name===text||x.role===text||x.label===text||x.value===text)
 return [...workspace.projects,...workspace.closed].some(g=>named(g)||g.nodes?.some(named))||named(graph)||graph.nodes.some(named)||myTools().some(named)||(workspace.blocks||[]).some(named)
}
let selected=graph.nodes[0]?.id, undo=[], redo=[], view={x:0,y:0,z:1},drag,link,pan=false,timeout,mode='edit',busy=false
const node=id=>graph.nodes.find(n=>n.id===id), config=n=>!['agent','input','output','note','decision','approval','function','action'].includes(n.type)
const attached=id=>graph.edges.filter(e=>e[1]===id).map(e=>node(e[0])).filter(config)
const snapshot=()=>JSON.stringify(graph)
function save(refreshTabs=true){
 // A blank tab becomes a project once something is put on it.
 if(graph.placeholder&&graph.nodes.length)delete graph.placeholder
 workspace.projects[workspace.index]=graph
 persistProjects()
 if(refreshTabs)renderTabs()
 $('undo').disabled=!undo.length||busy;$('redo').disabled=!redo.length||busy
 refreshRun()
}
function checkpoint(previous=snapshot()){
 undo.push(previous);if(undo.length>60)undo.shift();redo=[];messages=[];historyTurns=new Map()
}
function restore(from,to){
 if(!from.length||busy)return
 to.push(snapshot());graph=JSON.parse(from.pop());messages=[];historyTurns=new Map();link=null;closeRun();show(node(selected)?.id);fit()
}
function toast(s){clearTimeout(timeout);$('toast').textContent=s;timeout=setTimeout(()=>$('toast').textContent='',3300)}
const mobile=()=>innerWidth<=1000
const rect=()=>$('canvas').getBoundingClientRect()
function point(e){let r=rect();return {x:(e.clientX-r.x-view.x)/view.z,y:(e.clientY-r.y-view.y)/view.z}}
function transform(){
 let {x,y,z}=view
 $('world').style.transform='translate('+x+'px,'+y+'px) scale('+z+')'
 $('canvas').style.backgroundSize=Math.max(12,20*z)+'px '+Math.max(12,20*z)+'px'
 $('canvas').style.backgroundPosition=x+'px '+y+'px'
 $('scale').textContent=Math.round(z*100)+'%'
}
const width=n=>n.type==='agent'?234:config(n)?228:194
function agentFooter(n){
 const label=n.behavior==='Supervisor'&&modelFor(n)===models[0]?'Supervisor · Local rules':n.behavior==='Report'&&modelFor(n)===models[0]?'Report · Local rules':modelFor(n)===models[0]&&createWorkflow(graph).parents(n).length>1&&!attached(n.id).length?'Merge answers · No AI':modelFor(n)===models[0]?(attached(n.id).some(m=>['tool','skill'].includes(m.type))?'Local tools · No AI':attached(n.id).some(m=>m.type==='knowledge')?'Search only · No AI':'No AI · Choose model'):modelLabel(n.model)
 const title=label
 return `<div class="modelChip ${n.model?'':'empty'}" title="${esc(title)}" >${icon('BrainCircuit',16)}<span>${esc(label)}</span><button class="quickModel" title="Choose model" aria-label="Edit model for ${esc(n.name)}">${icon('ChevronDown',15)}</button></div>`
}
let manualView=false,lastPanMoved=false
function fit(){
 manualView=false
 let a=graph.nodes.filter(n=>!concealed(n)&&(!folded(n)||folded(n).first===n)).map(n=>({x:n.x,y:n.y,w:width(n),h:height(n)})).concat(activityBoxes()),r=rect()
 if(!a.length){view={x:0,y:0,z:1};return transform()}
 let x=Math.min(...a.map(n=>n.x)),y=Math.min(...a.map(n=>n.y))
 let w=Math.max(...a.map(n=>n.x+n.w))-x,h=Math.max(...a.map(n=>n.y+n.h))-y
 let z=Math.max(.08,Math.min(1,(r.width-56)/w,(r.height-145)/h))
 view={x:(r.width-w*z)/2-x*z,y:(r.height-h*z)/2-y*z,z};transform()
}
function zoom(z,x=rect().width/2,y=rect().height/2){
 manualView=true
 z=Math.max(.08,Math.min(2,z));view={x:x-(x-view.x)*z/view.z,y:y-(y-view.y)*z/view.z,z};transform()
}
const height=n=>$('n'+n.id)?.offsetHeight||98
const below=n=>['knowledge','skill','memory','tool'].includes(n.type)
// A resource block (knowledge, memory, tools, skills) connects from the side that faces its agent: its top when it sits
// below the agent, its bottom when above. Agents take resources at the bottom or the top.
function facesUp(n){
 const m=node(graph.edges.find(([a])=>a===n.id)?.[1])
 return m?n.y+height(n)/2>m.y+height(m)/2:below(n)
}
function ports(n){
 if(n.type==='agent')return {in:[0,.5],out:[1,.5],base:[.5,1],top:[.5,0]}
 if(flowType(n))return {in:[0,.5],out:[1,.5]}
 if(n.type==='note')return {}
 if(config(n))return {out:[.5,facesUp(n)?0:1]}
 return n.type==='input'?{out:[1,.5]}:{in:[0,.5]}
}
function pos(n,p){
 let [x,y]=ports(n)[p]
 return {x:n.x+x*width(n),y:n.y+y*height(n)}
}
function drawLines(pointer){
 let path=(a,b,v,index)=>{
 let dx=v?0:Math.max(35,Math.abs(a.x-b.x)*.5),dy=v?(b.y-a.y)*.55:0
 return `<path d="M${a.x} ${a.y} C${a.x+dx} ${a.y+dy} ${b.x-dx} ${b.y-dy} ${b.x} ${b.y}" fill="none" stroke="#7199f8" stroke-width="2" ${index==null?'stroke-dasharray="5 4"':`class="wire" data-edge="${index}"`}><title>Click to inspect connection</title></path>`
 }
 // A connection that would pass behind another block, such as one that skips a step in a row, leaves from the top of
 // its block and runs in a lane above the blocks in between to the top of the next. Overlapping lanes stack, longer
 // connections higher, and several on one block attach side by side, so the lines stay apart.
 const shown=graph.nodes.filter(o=>o.type!=='note'&&$('n'+o.id)?.offsetParent)
 // Each block's height is read once per redraw: reading it for every connection made large canvases slow to drag.
 const tall=new Map(shown.map(o=>[o,height(o)]))
 const between=(a,b,n,m)=>shown.filter(o=>o!==n&&o!==m&&o.x<Math.max(a.x,b.x)-4&&o.x+width(o)>Math.min(a.x,b.x)+4&&o.y<Math.max(a.y,b.y)+8&&o.y+tall.get(o)>Math.min(a.y,b.y)-8)
 const arcs=[]
 const parts=graph.edges.map(([a,b],i)=>{
   if(concealed(node(a)))return null
   let n=folded(node(a))?.first||node(a),m=folded(node(b))?.first||node(b)
   if(n===m)return null
   const from=pos(n,'out'),to=pos(m,config(n)?(m.type!=='agent'||facesUp(n)?'base':'top'):'in')
   const hidden=!config(n)&&from.x<to.x&&between(from,to,n,m)
   if(hidden?.length){const arc={i,n,m,from,to,top:Math.min(n.y,m.y,...hidden.map(o=>o.y))};arcs.push(arc);return arc}
   return {i,from,to,v:config(n)}
 })
 arcs.sort((x,y)=>(x.to.x-x.from.x)-(y.to.x-y.from.x))
 for(const [k,arc] of arcs.entries())arc.lane=arcs.slice(0,k).filter(o=>o.from.x<arc.to.x&&arc.from.x<o.to.x&&o.top<arc.top+60).reduce((lane,o)=>Math.max(lane,o.lane+1),0)
 // Outgoing lines attach right of the block's centre and incoming ones left of it; the higher lane attaches nearer the centre so lines on one block never cross.
 const spots=new Map(),spot=(o,side)=>{const key=o.id+side,k=spots.get(key)||0;spots.set(key,k+1);return o.x+width(o)/2+side*(10+k*14)}
 for(const arc of [...arcs].sort((x,y)=>y.lane-x.lane)){arc.from={x:spot(arc.n,1),y:arc.n.y};arc.to={x:spot(arc.m,-1),y:arc.m.y}}
 const over=(a,b,y,index)=>{
   // Up from the top of the block to the lane, across, and down onto the top of the next block, with rounded corners.
   const r=10
   const d='M'+a.x+' '+a.y+' V'+(y+r)+' Q'+a.x+' '+y+' '+(a.x+r)+' '+y+' H'+(b.x-r)+' Q'+b.x+' '+y+' '+b.x+' '+(y+r)+' V'+b.y
   return '<path d="'+d+'" fill="none" stroke="#7199f8" stroke-width="2" class="wire" data-edge="'+index+'"><title>Click to inspect connection</title></path>'
 }
 const pieces=parts.map(e=>!e?'':e.lane!=null?over(e.from,e.to,e.top-28-e.lane*16,e.i):path(e.from,e.to,e.v,e.i))
 // A + in the middle of each connection between steps inserts a step there.
 if(mode==='edit'&&!busy)pieces.push(...parts.map(e=>{
   if(!e||e.v||graph.edges[e.i].some(id=>folded(node(id))))return ''
   const x=(e.from.x+e.to.x)/2,y=e.lane!=null?e.top-28-e.lane*16:(e.from.y+e.to.y)/2
   return '<g class="edgeAdd" data-add="'+e.i+'" transform="translate('+x+' '+y+')"><title>Add a step here</title><circle r="9"/><path d="M-4 0H4M0 -4V4"/></g>'
 }))
 if(link&&pointer)pieces.push(path(pos(node(link.id),link.port),pointer,config(node(link.id))))
 // While a block or a new connection is dragged, only the lines that moved are replaced, so the browser repaints
 // those alone; every other redraw writes all of them.
 const box=$('lines'),shownPieces=pieces.filter(Boolean),old=box._pieces
 if((drag?.id||link)&&old?.length===shownPieces.length&&box.childElementCount===shownPieces.length)shownPieces.forEach((s,i)=>{if(s!==old[i])box.children[i].outerHTML=s})
 else box.innerHTML=shownPieces.join('')
 box._pieces=shownPieces
 drawActivity()
}
function rolePicker(input){
 return `<div class="rolePicker">${input}
   <button type="button" class="roleToggle" aria-haspopup="menu" aria-expanded="false" aria-label="Choose a role" title="Choose a role">${icon('ChevronDown',15)}</button>
   <div class="roleOptions" role="menu" aria-label="Role presets" popover="auto"></div>
 </div>`
}
function bindRolePicker(box){
 const input=box.querySelector('input,textarea'),toggle=box.querySelector('.roleToggle'),list=box.querySelector('.roleOptions')
 const open=()=>list.matches(':popover-open')
 function showRoles(){
   if(open()){list.hidePopover();return}
   const current=roles.indexOf(input.value)
   const active=current<0?roles.length-1:current
   list.innerHTML=roles.map((role,i)=>`<button type="button" role="menuitemradio" aria-checked="${i===active}">${role==='Custom'?'Type a custom role…':esc(role)}${i===active?icon('Check',15):''}</button>`).join('')
   const rect=box.getBoundingClientRect()
   list.style.width=Math.min(innerWidth-20,Math.max(218,rect.width))+'px'
   list.showPopover()
   const below=innerHeight-rect.bottom-12,above=rect.top-12
   const up=below<list.offsetHeight&&above>below
   list.style.maxHeight=Math.max(50,up?above:below)+'px'
   list.style.left=Math.max(8,Math.min(rect.left,innerWidth-list.offsetWidth-8))+'px'
   list.style.top=(up?rect.top-list.offsetHeight-4:rect.bottom+4)+'px'
   toggle.setAttribute('aria-expanded','true')
   Array.from(list.children).forEach((button,i)=>button.onclick=()=>{
     list.hidePopover()
     input.focus({preventScroll:true})
     if(roles[i]==='Custom'){
       const before=input.value
       input.value=''
       input.addEventListener('blur',()=>{if(!input.value.trim()){input.value=before;input.dispatchEvent(new Event('input',{bubbles:true}))}},{once:true})
       return
     }
     if(input.value!==roles[i]){
       input.value=roles[i]
       input.dispatchEvent(new Event('input',{bubbles:true}))
     }
     input.blur()
     toggle.focus({preventScroll:true})
   })
   list.children[active].focus({preventScroll:true})
 }
 toggle.onclick=showRoles
 list.ontoggle=()=>toggle.setAttribute('aria-expanded',String(open()))
 box.addEventListener('keydown',e=>{
   if(e.isComposing)return
   if(!open()){
     if(e.key==='ArrowDown'&&(e.target.tagName!=='TEXTAREA'||e.altKey)){
       e.preventDefault();showRoles()
     }
     return
   }
   e.stopPropagation()
   const i=Array.from(list.children).indexOf(e.target)
   const length=list.children.length
   if(e.key==='Escape'||e.key==='Tab'){
     if(e.key==='Escape')e.preventDefault()
     list.hidePopover();toggle.focus({preventScroll:true})
   }else if(['ArrowUp','ArrowDown','Home','End'].includes(e.key)){
     e.preventDefault()
     const next=e.key==='Home'?0:e.key==='End'?length-1:(i+(e.key==='ArrowDown'?1:-1)+length)%length
     list.children[next].focus()
   }
 })
}
function agentCard(n){
 const row=key=>{
   const label=key==='name'?'name':modelFor(n)===models[0]?'role label':'role'
   return '<span class="cardLabel" data-edit="'+key+'" title="'+esc(editHint(n[key],key))+'">'+esc(n[key]||'Add '+label)+'</span>'
 }
 return (attached(n.id).some(concealed)?'<button class="resourceCount" title="Show attached resources">'+attached(n.id).length+' linked</button>':'')+'<div class="nodeTop">'+badge('agent',24)+row('name')+'</div><div class="summary">'+row('role')+'</div>'+agentFooter(n)
}
// Names are renamed the same way everywhere, in tabs and on blocks: double-click the name and type. Enter or
// clicking away saves; Escape cancels.
function editHint(value,key){return (value?value+' · ':'')+(key==='name'?'Double-click to rename':'Double-click to edit')}
function editInPlace(label,{value,name,maxLength,multiline,commit}){
 const input=document.createElement(multiline?'textarea':'input')
 input.className='cardField'
 input.setAttribute('aria-label',name)
 if(maxLength)input.maxLength=maxLength
 input.value=value
 if(!multiline)input.size=Math.max(4,value.length+1)
 label.replaceWith(input)
 let cancelled=false
 input.onkeydown=e=>{
   e.stopPropagation()
   if(e.isComposing)return
   if(e.key==='Escape'){e.preventDefault();cancelled=true;input.blur()}
   if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();input.blur()}
 }
 input.oninput=()=>{if(!multiline)input.size=Math.max(4,input.value.length+1)}
 input.onpointerdown=input.onclick=input.ondblclick=e=>e.stopPropagation()
 input.onblur=()=>{input.replaceWith(label);if(!cancelled)commit(input.value)}
 input.focus({preventScroll:true});input.select()
}
function inlineEdit(label){
 const id=label.closest('.node').dataset.id,key=label.dataset.edit
 if(mode==='run'){
   show(id)
   return inlineEdit($('n'+id).querySelector('[data-edit='+key+']'))
 }
 const n=node(id)
 editInPlace(label,{value:n[key]||'',name:(n.type==='agent'?'Agent ':'Block ')+key,maxLength:key==='name'?60:0,multiline:key==='role'&&String(n.role||'').includes('\n'),commit:raw=>{
   const value=key==='name'?raw.trim()||n.name||'Agent':raw
   if(value===n[key])return
   checkpoint()
   n[key]=value
   label.textContent=value||(key==='value'?'Add text':'Add '+key);label.title=editHint(value,key)
   const field=$('settings').querySelector('[data-key="'+key+'"]')
   if(selected===n.id&&field)field.value=value
   save(false)
 }})
}
function draw(){
 refreshCanvasActions()
 $('nodes').innerHTML=graph.nodes.map(n=>{
 if(concealed(n))return ''
 const group=folded(n)
 if(group){
   if(group.first!==n)return ''
   return '<div class="node folded" style="left:'+n.x+'px;top:'+n.y+'px;width:'+width(n)+'px" id="n'+n.id+'"><button class="fold" data-expand="'+n.id+'">'+icon('Layers')+esc(n.foldName)+' · '+group.members.length+'</button><div class="summary">Click to expand</div></div>'
 }
 let k=n.type
 let desc=k==='tool'&&n.value==='Plugin'?pluginLabel(n):k==='tool'&&n.value==='Workflow'?'Runs '+(createWorkflow(graph).library(n.flow)?.name||'· choose a project'):k==='input'&&graph.reviewKit?'Edit cases · '+(graph.sample||'Add data'):k==='tool'&&n.value==='Case check'?requirementGroups(n).length+' '+(requirementGroups(n).length===1?'rule':'rules')+' · Edit requirements':k==='decision'?(n.routeField?'Routes on '+n.routeField+' · '+(n.rules?.length||0)+' paths':(n.rules?.length||0)+' topics · '+(modelFor(n)==='Local search'?'Keywords':'AI')):k==='knowledge'?(n.value.trim()?(c=>c+(c===1?' passage':' passages'))(passageCount(n)):'Add text or files'):k==='memory'?(n.facts?'Whole conversation · remembers facts':'Whole conversation · compacted to fit'):k==='action'?(n.value==='Email'&&!n.credential?'Choose a mailbox':n.value==='Email'&&!n.to?'Add recipients':(n.value==='Email'?'Email to '+n.to:n.value)+' · '+(n.credential?(n.confirm===false?'Sends automatically':'Asks before sending'):'Choose a connection')):n.value
 return `<div id="n${n.id}" data-id="${n.id}" class="node ${k} ${selected===n.id?'selected':''}" style="left:${n.x}px;top:${n.y}px;width:${width(n)}px">`+
 (k==='note'?esc(n.value):k==='agent'?agentCard(n):`<div class="nodeTop">${badge(k,21)}<strong data-edit="name" title="${esc(editHint(n.name,'name'))}">${esc(n.name)}</strong></div>`+(['input','output'].includes(k)&&!graph.reviewKit?`<div class="summary"><span data-edit="value" title="${esc(editHint(n.value,'value'))}">${esc(desc)}</span></div>`:`<div class="summary">${esc(desc)}</div>`))+
 (mode==='edit'?'<button class="nodeDelete" title="Delete" aria-label="Delete '+esc(n.name)+'">'+icon('X',13)+'</button>':'')+
 (selected===n.id&&mode==='edit'&&(flowType(n)||n.type==='input')&&(n.type==='decision'||!graph.edges.some(([a,b])=>a===n.id&&!config(node(b))&&node(b)?.type!=='note'))?'<button class="insertStep" title="Add next step" aria-label="Add next step">'+icon('Plus',16)+'</button>':'')+
 Object.entries(ports(n)).map(([p,[x,y]])=>`<button class="port ${link?.id===n.id&&link.port===p?'ready':''}" data-port="${p}" style="left:${100*x}%;top:${100*y}%" title="${config(n)?"Connect to an agent":{in:"Connect the step before",out:"Connect the next step",base:"Connect knowledge, memory, tools or skills",top:"Connect knowledge, memory, tools or skills"}[p]}"></button>`).join('')+'</div>'
 }).join('')
 $('nodes').querySelectorAll('.node:not(.agent):not(.folded)').forEach(card=>{
   card.tabIndex=0
   card.setAttribute('aria-label','Settings for '+node(card.dataset.id).name)
   card.onkeydown=e=>{
     if(e.target!==card||!['Enter',' '].includes(e.key))return
     e.preventDefault();show(card.dataset.id);$('settings').querySelector('[data-key=name]')?.focus()
   }
 })
 $('nodes').querySelectorAll('.insertStep').forEach(b=>b.onclick=()=>insertStep(node(b.closest('.node').dataset.id)))
 $('nodes').querySelectorAll('.nodeDelete').forEach(b=>b.onclick=()=>remove(b.closest('.node').dataset.id))
 $('nodes').querySelectorAll('[data-expand]').forEach(b=>b.onclick=()=>expandGroup(node(b.dataset.expand)))
 $('nodes').querySelectorAll('.node.agent').forEach(card=>{
   const count=card.querySelector('.resourceCount')
   if(count)count.onclick=()=>{show(card.dataset.id);$('browseResources')?.scrollIntoView({block:'nearest'})}
   card.tabIndex=0
   card.setAttribute('aria-label','Agent settings for '+node(card.dataset.id).name)
   card.onkeydown=e=>{
     if(e.target!==card||!['Enter',' '].includes(e.key))return
     e.preventDefault()
     show(card.dataset.id)
     $('settings').querySelector('[data-key=name]').focus()
   }
 })
 $('nodes').querySelectorAll('.quickModel').forEach(b=>b.onclick=()=>{
   const agent=node(b.closest('.node').dataset.id)
   show(agent.id);modelLibrary(agent)
 })
 drawLines()
}
function connect(a,b){
 if(a===b)return toast('Choose another component.')
 let s=node(a),t=node(b)
 if(s.type==='output'||t.type==='input'||(flowType(s)&&config(t)))[s,t]=[t,s]
 if(!(t.type==='agent'&&config(s)||flowType(t)&&(s.type==='input'||flowType(s))||flowType(s)&&t.type==='output'))return toast('Connect this component to an agent.')
 if(graph.edges.some(e=>e[0]===s.id&&e[1]===t.id))return
 if(config(s)&&!['knowledge','skill','tool'].includes(s.type)&&attached(t.id).some(n=>n.type===s.type))return toast('Disconnect the current '+types[s.type][0]+' first.')
 checkpoint();graph.edges.push([s.id,t.id])
 const auto=s.type==='tool'&&preferAutomatic(t)
 show(t.id)
 if(auto)toast('With several tools, the model now chooses which to use.')
}
const textSkills=['Word count','Uppercase','Lowercase','Unique lines','Extract links','Format JSON','Markdown instructions']
// Built-in tools come from the engine's registry, so a new tool appears here without other changes.
const toolCatalog=createWorkflow({nodes:[],edges:[]}).toolCatalog
function onlineTool(t){
 return t.type==='tool'&&!['Table lookup','Case check','CSV profile','Custom tool'].includes(t.value)&&!toolCatalog[t.value]?.offline&&!(t.value==='Plugin'&&['steps','code'].includes(t.plugin?.runs?.kind))
}
// Studio's own tools come from its plugin catalog, then the blocks that connect to other systems.
const actions=[...textSkills,...createWorkflow({nodes:[],edges:[]}).firstPartyTools().map(m=>m.name),'MCP tool','HTTP API','Workflow']
function add(type,p,source,action,definition){
 if(busy)return
 if(!source&&!definition&&!action){
   if(type==='function')return recipeEditor(type,p)
   if(type==='skill'||type==='tool'){
     const skill=type==='skill'
     const names=skill?textSkills.filter(v=>v!=='Markdown instructions'):actions.filter(v=>!textSkills.includes(v))
     dialog(skill?'Skills':'Tools',(skill?'<button id="browseSkills" class="outline full">'+icon('Library',16)+'Skills in the library</button><div class="skillStarts"><button id="newBlock" class="outline">'+icon('Plus',16)+'Write a skill</button><button id="importSkillFile" class="outline">'+icon('Upload',16)+'Import SKILL.md…</button><button id="skillFromLink" class="outline">'+icon('ArrowUpRight',16)+'From a link…</button></div><input type="file" id="skillFile" accept=".md,.txt,text/markdown" hidden>'+
       '<form id="skillLinkBox" hidden><label class="field">Link to a SKILL.md, a GitHub folder or a JSON list of skills<span class="flex"><input id="skillLink" type="url" maxlength="2000" placeholder="https://github.com/anthropics/skills"><button class="primary" id="getSkillLink">Get</button></span></label><p role="alert" class="danger" id="skillLinkIssue"></p><div id="skillLinkList" class="choiceGrid"></div></form><h3 class="toolHeading">Text steps</h3>':toolSources())+'<div class="choiceGrid">'+names.map((name,i)=>'<button class="choice" data-tool="'+i+'">'+icon(skill?'BookOpen':'Wrench')+'<span>'+esc(name)+'</span></button>').join('')+'</div>')
     $('newBlock').onclick=()=>{
       $('modal').close()
       if(skill)add('skill',p,null,null,{type:'skill',value:'Markdown instructions',name:'New skill',guide:''})
       else recipeEditor('tool',p)
     }
     if(skill){
       $('browseSkills').onclick=()=>openLibrary('skill')
       $('importSkillFile').onclick=()=>$('skillFile').click()
       // From a link: Studio reads the file, or lists the skills a GitHub folder or JSON list offers to pick from.
       const fromLink=async address=>{
         $('skillLinkIssue').textContent='';$('getSkillLink').disabled=true
         try{
           const r=await fetch('/skill-link',{method:'POST',headers:studioHeaders(),body:JSON.stringify({address})}),data=await r.json()
           if(!r.ok)throw Error(data.error||'Could not read this link.')
           if(data.skill){const s=data.skill;$('modal').close();return add('skill',p,null,null,{type:'skill',value:'Markdown instructions',name:s.name,description:s.description,guide:s.guide})}
           $('skillLinkList').innerHTML=data.skills.map((s,i)=>'<button type="button" class="choice" data-link="'+i+'" title="'+esc(s.description)+'">'+icon('BookOpen')+'<span translate="no">'+esc(s.name)+'</span></button>').join('')
           $('skillLinkList').querySelectorAll('[data-link]').forEach(b=>b.onclick=()=>fromLink(data.skills[+b.dataset.link].url))
         }catch(err){$('skillLinkIssue').textContent=err.message}
         finally{$('getSkillLink').disabled=false}
       }
       $('skillFromLink').onclick=()=>{$('skillLinkBox').hidden=false;$('skillLink').focus()}
       $('skillLinkBox').onsubmit=e=>{e.preventDefault();const v=$('skillLink').value.trim();if(v)fromLink(v)}
       $('skillFile').onchange=async e=>{
         const file=e.target.files[0]
         if(!file)return
         try{
           if(file.size>100000)throw Error('Choose a skill file under 100 KB.')
           const text=await file.text(),head=/^---\r?\n([\s\S]*?)\r?\n---/.exec(text)?.[1]||''
           const field=k=>(new RegExp('^'+k+':\\s*(.*)$','m').exec(head)?.[1]||'').replace(/^["']|["']$/g,'').trim()
           const guide=skillText(text),name=(field('name')||file.name.replace(/\.\w+$/,'').replace(/^SKILL$/i,'Imported skill')).slice(0,80)
           $('modal').close()
           add('skill',p,null,null,{type:'skill',value:'Markdown instructions',name,description:field('description').slice(0,300),guide})
         }catch(err){toast(err.message)}
       }
     }
     if(!skill){
       bindToolSources()
       const descriptions=new Map(createWorkflow({nodes:[],edges:[]}).firstPartyTools().map(t=>[t.name,t.description]))
       const tools=[...$('modal').querySelectorAll('[data-tool]')]
       const list=tools[0].parentElement
       list.classList.add('studioChoices')
       list.previousElementSibling.insertAdjacentHTML('beforebegin','<label class="field"><input id="toolFilter" type="search" aria-label="Find a built-in tool" placeholder="Search tools"></label><p hidden id="toolEmpty" role="status">No matching built-in tools. Try a different search or open the library above.</p>')
       for(const b of tools){
         const text=descriptions.get(names[+b.dataset.tool])
         if(text){b.title=text;b.setAttribute('aria-description',text)}
       }
       const input=$('toolFilter')
       const heading=list.previousElementSibling
       heading.remove()
       $('browseTools').after(input.parentElement,$('toolEmpty'),list)
       input.oninput=()=>{
         const terms=input.value.toLowerCase().trim().split(/\s+/)
         tools.forEach(b=>b.hidden=!terms.every(term=>(b.textContent+' '+b.title).toLowerCase().includes(term)))
         $('toolEmpty').hidden=tools.some(b=>!b.hidden)
       }
       input.onkeydown=e=>{
         const matches=tools.filter(b=>!b.hidden)
         if(e.key==='Enter'&&!e.isComposing&&matches.length===1){e.preventDefault();matches[0].click()}
       }
     }
     $('modal').querySelectorAll('[data-tool]').forEach(b=>b.onclick=()=>{$('modal').close();add(type,p,null,names[+b.dataset.tool])})
     return
   }
 }
 if(mobile())$('library').hidden=true
 let r=rect(),a=node(selected),n=make(type,0,0)
 if(definition)Object.assign(n,structuredClone(definition))
 if(action){n.value=action;n.name=action
   // The sample key | value table belongs to Table lookup. A Table tool with it would ignore tables pasted in messages.
   if(type==='tool'&&action!=='Table lookup'&&n.table===defaults.tool.table)delete n.table
   if(action==='Case check')n.table='CASE1 | Units | 8 | >=10 | Order log | Check balance | Two units pending'}
 if(!source&&type==='agent'){n.systemPrompt=defaults.prompt.value;applyDefaults(n)}
 if(source)Object.assign(n,structuredClone(source),{bindings:undefined,id:n.id,name:source.name+' copy',foldId:undefined,rules:undefined})
 n.x=p?p.x-width(n)/2:(r.width/2-view.x)/view.z-width(n)/2;n.y=p?p.y-45:(r.height/2-view.y)/view.z-45
 if(!p){
 if(a){n.x=a.x+(config(n)?0:265);n.y=a.y+(config(n)?(below(n)?215:-190):0)}
 while(graph.nodes.some(m=>Math.abs(m.x-n.x)<235&&Math.abs(m.y-n.y)<145))n.x+=255
 }
 checkpoint()
 if(!source&&['agent','function'].includes(type)&&!graph.nodes.some(m=>flowType(m)||['input','output'].includes(m.type))){
   const start=make('input',n.x-255,n.y+20),end=make('output',n.x+290,n.y+20)
   graph.nodes.push(start,end);graph.edges.push([start.id,n.id],[n.id,end.id])
 }
 if(type==='knowledge'&&!source&&!definition&&meaningInstalled)n.search='meaning'
 graph.nodes.push(n)
 if(source?.type==='agent'){
   for(const resource of attached(source.id)){
     const copy={...structuredClone(resource),id:crypto.randomUUID(),x:n.x,y:n.y+180}
     while(graph.nodes.some(m=>Math.abs(m.x-copy.x)<235&&Math.abs(m.y-copy.y)<145))copy.x+=255
     graph.nodes.push(copy);graph.edges.push([copy.id,n.id])
   }
   toast('Copied agent and resources. Connect the new agent to the workflow.')
 }
 if(!source&&!p&&a?.type==='agent'&&config(n)&&(!attached(a.id).some(m=>m.type===n.type)||['knowledge','skill','tool'].includes(n.type))){
 graph.edges.push([n.id,a.id]);toast('Connected to '+a.name+(preferAutomatic(a)?'. With several tools, the model now chooses which to use.':''))
 }
 const before=!source&&!p&&flowType(n)?joinLine(n,a):null
 show(n.id)
 if(before)arrange(false)
 if(!p||type==='agent'||type==='function')fit()
}
// Puts a new step where the workflow continues: after the selected step, or before Chat output. Returns the step before
// it, or null when more than one place fits, so the person draws the line.
function joinLine(n,after){
 const w=createWorkflow(graph),start=graph.nodes.find(m=>m.type==='input'),end=graph.nodes.find(m=>m.type==='output')
 if(!start||!end||w.parents(n).length)return null
 if(!w.children(start).length&&!w.parents(end).length){graph.edges.push([start.id,n.id],[n.id,end.id]);return start}
 const ends=w.parents(end),from=after&&after!==n&&(flowType(after)||after===start)?after:ends.length===1?ends[0]:null
 if(!from||from.behavior==='Supervisor')return null
 const next=w.children(from)
 if(next.length>1)return null
 if(next.length)putBetween(from,n,next[0])
 else graph.edges.push([from.id,n.id])
 return from
}
// The line from a to b now goes through n. What it passed and a decision's route go to the new step.
function putBetween(a,n,b){
 graph.edges.find(e=>e[0]===a.id&&e[1]===b.id)[1]=n.id
 for(const r of a.rules||[])if(r.target===b.id)r.target=n.id
 if(b.bindings)b.bindings=b.bindings.filter(r=>r.from!==a.id)
 graph.edges.push([n.id,b.id])
}
// The steps around a deleted step are joined, unless several lines come in and go out, or one side decides or hands out tasks.
function closeGap(n){
 if(!flowType(n)||n.behavior==='Supervisor')return
 const w=createWorkflow(graph),before=w.parents(n).filter(m=>!config(m)),after=w.children(n)
 if(!before.length||!after.length||before.length>1&&after.length>1||n.type==='decision'&&after.length>1||before.some(m=>m.behavior==='Supervisor'))return
 for(const a of before)for(const b of after){
   if(a.type==='input'&&b.type==='output'||graph.edges.some(e=>e[0]===a.id&&e[1]===b.id))continue
   graph.edges.push([a.id,b.id])
   if(after.length===1)for(const r of a.rules||[])if(r.target===n.id)r.target=b.id
 }
}
// An agent with an AI model and several tools lets the model choose among them (Behavior → Lookup tools → Automatic).
// Running every tool on every message suits a single tool or a fixed pipeline. Case check needs fixed selection,
// and a choice the person made is kept. Tools that change data wait for the agent's Approvals setting.
function preferAutomatic(a){
 const tools=attached(a.id).filter(m=>m.type==='tool')
 if(a.toolMode!==undefined||provider(modelFor(a))==='Local'||tools.length<2)return false
 if(tools.some(studioSecurity().fixedSelection))return false
 a.toolMode='Automatic'
 return true
}
function remove(id){
 if(!node(id)||busy)return
 const deleted=node(id).name
 checkpoint();closeGap(node(id));graph.nodes=graph.nodes.filter(n=>n.id!==id);graph.edges=graph.edges.filter(e=>!e.includes(id));for(const m of graph.nodes){if(m.bindings)m.bindings=m.bindings.filter(b=>b.from!==id);if(m.rules)m.rules=m.rules.filter(r=>r.target!==id)}show();toast(deleted+' removed. Use Undo to restore it.')
}
function menu(el,opts){
 const p=$('popup');p.hidden=false
 // '-' separates groups; a label can be worked out when the menu opens, such as a toggle's state.
 const items=opts.filter(o=>o!=='-')
 p.innerHTML=opts.map(o=>o==='-'?'<hr>':'<button>'+icon(typeof o[0]==='function'?o[0]():o[0],16)+esc(typeof o[1]==='function'?o[1]():o[1])+'</button>').join('')
 Array.from(p.querySelectorAll('button')).forEach((b,i)=>b.onclick=()=>{p.hidden=true;items[i][2]()})
 p.onkeydown=e=>{
   if(e.key==='Escape'){e.stopPropagation();p.hidden=true;el.focus();return}
   if(!['ArrowDown','ArrowUp'].includes(e.key))return
   e.preventDefault()
   const opts=[...p.querySelectorAll('button:not(:disabled)')]
   opts[(opts.indexOf(document.activeElement)+(e.key==='ArrowDown'?1:-1)+opts.length)%opts.length]?.focus()
 }
 p.querySelector('button:not(:disabled)')?.focus()
 let r=el.getBoundingClientRect()
 p.style.left=Math.min(innerWidth-p.offsetWidth-8,r.left)+'px';p.style.top=Math.min(innerHeight-p.offsetHeight-8,r.bottom+4)+'px'
}
document.addEventListener('pointerdown',e=>{if(!e.target.closest('#popup'))$('popup').hidden=true})
function library(){
 let q=$('filter').value.toLowerCase()
 $('items').innerHTML=Object.entries(categories).map(([title,keys])=>{
 let list=keys.filter(k=>[types[k][0],...k==='tool'?actions.filter(x=>!textSkills.includes(x)):k==='skill'?textSkills:k==='knowledge'?['documents','files','PDF','notes','RAG']:k==='agent'?['AI','model','prompt','role']:k==='function'?['function','transform','code','scripts','Python','JavaScript']:[]].some(s=>s.toLowerCase().includes(q.trim())))
 return list.length?`<div class="category"><button class="group">${title}${icon('ChevronDown',15)}</button><div>${list.map(k=>`<button class="item" draggable="true" data-type="${k}" title="${esc(purposes[k])}">${badge(k)}<span class="itemText"><span>${types[k][0]}</span><small>${purposes[k]}</small></span>${icon('GripVertical',15)}</button>`).join('')}</div></div>`:''
 }).join('')||'<p>No matching components.</p>'
 renderSaved(q)
 if($('myBlocks'))$('items').querySelector(':scope > p')?.remove()
 $('items').insertAdjacentHTML('afterbegin','<button class="outline libraryLink" id="libraryLink" title="Templates, tools and skills to add">'+icon('Library',16)+'Library…</button>')
 $('libraryLink').onclick=()=>openLibrary()
 document.querySelectorAll('.group').forEach(b=>b.onclick=()=>{let d=b.nextElementSibling;d.hidden=!d.hidden;b.lastElementChild.style.transform=d.hidden?'rotate(-90deg)':''})
 document.querySelectorAll('.item').forEach(b=>{
 b.ondragstart=e=>e.dataTransfer.setData('text/plain',b.dataset.type)
 b.onclick=()=>add(b.dataset.type)
 })
}
$('filter').oninput=library
$('canvas').ondragover=e=>e.preventDefault()
$('canvas').ondrop=e=>{
 e.preventDefault()
 const k=e.dataTransfer.getData('text/plain')
 if(/^saved:\d+$/.test(k))return addSaved(Number(k.slice(6)),point(e))
 if(k==='note'||Object.values(categories).flat().includes(k))add(k,point(e))
}
$('canvas').onwheel=e=>{
 if(e.target.closest('.roleOptions'))return
 $('canvas').querySelector('.roleOptions:popover-open')?.hidePopover()
 e.preventDefault();zoom(view.z*Math.exp(-e.deltaY*.001),e.clientX-rect().x,e.clientY-rect().y)
}
$('canvas').onpointerdown=e=>{
 if(e.target.closest('.bar')||e.button===2)return
 const el=e.target.closest('.node'),id=el?.dataset.id,n=node(id),btn=e.target.closest('button'),port=btn?.dataset.port
 if(pan||e.button===1||busy){drag={x:e.clientX-view.x,y:e.clientY-view.y};return}
 if(link){
 let l=link;link=null;draw()
 if(n){connect(...(l.port==='out'?[l.id,id]:[id,l.id]));return}
 }
 if(port){link={id,port};btn.classList.add('ready');return}
 if(btn||e.target.closest('.cardField,.folded'))return
 if(document.activeElement?.matches('.cardField'))document.activeElement.blur()
 const plus=e.target.closest('.edgeAdd')
 if(plus){const [a,b]=graph.edges[+plus.dataset.add];insertStep(node(a),node(b));return}
 const line=e.target.closest('.wire')
 if(line){if(graph.edges[+line.dataset.edge].some(id=>folded(node(id))))return toast('Expand the group to edit connections.');connectionPanel(+line.dataset.edge);return}
 if(!n){drag={x:e.clientX-view.x,y:e.clientY-view.y,blank:true};return}
 drag={id,x:e.clientX,y:e.clientY,x0:n.x,y0:n.y,before:snapshot(),edit:e.target.closest('[data-edit]')?.dataset.edit}
}
// Selecting a block redraws the canvas, so the browser's dblclick never arrives; two quick clicks on the same name
// count as a double-click here.
let lastTap
// Pointer moves are handled once per screen frame: mice can report several moves per frame, and each redraws the lines.
let moveFrame=0,lastMove=null
window.onpointermove=e=>{lastMove=e;if(!moveFrame)moveFrame=requestAnimationFrame(()=>{moveFrame=0;pointerMoved(lastMove)})}
function flushMove(){if(moveFrame){cancelAnimationFrame(moveFrame);moveFrame=0;pointerMoved(lastMove)}}
function pointerMoved(e){
 if(link)drawLines(point(e))
 if(!drag)return
 if(!drag.id){manualView=true;view.x=e.clientX-drag.x;view.y=e.clientY-drag.y;drag.moved=true;transform();return}
 let n=node(drag.id)
 if(!n)return
 if(Math.hypot(e.clientX-drag.x,e.clientY-drag.y)<4&&!drag.moved)return
 drag.moved=true;n.x=drag.x0+(e.clientX-drag.x)/view.z;n.y=drag.y0+(e.clientY-drag.y)/view.z
 let el=$('n'+drag.id);el.style.left=n.x+'px';el.style.top=n.y+'px';drawLines()
}
window.onpointerup=e=>{
 flushMove()
 if(link){
 let id=e.target.closest('.node')?.dataset.id
 if(id&&id!==link.id){let l=link;link=null;draw();connect(...(l.port==='out'?[l.id,id]:[id,l.id]))}
 }
 if(!drag)return
 let d=drag;drag=null;lastPanMoved=!!d.moved
 if(d.id){
   if(d.moved){checkpoint(d.before);save();return}
   show(d.id)
   const t=lastTap,now=Date.now()
   lastTap={id:d.id,edit:d.edit,at:now}
   if(d.edit&&t?.id===d.id&&t.edit===d.edit&&now-t.at<500){lastTap=null;const label=$('n'+d.id)?.querySelector('[data-edit='+d.edit+']');if(label)inlineEdit(label)}
 }
 else if(d.blank&&!d.moved&&mode==='edit')show()
}
const heading=(title,extra='')=>`<div class="heading"><div class="flex">${extra}${title}</div><button title="Close" class="close">${icon('X')}</button></div>`
// Block settings open in the left column in place of the components; the back button returns to them.
// Testing and run history live in the run panel on the right, so both can be open together.
function closeRun(){
 const p=$('panel')
 if(busy||p.hidden)return
 p.hidden=true;p.className='';p.replaceChildren()
 if(mode!=='edit'){mode='edit';selected=$('settings').hidden?undefined:selected}
 draw();fit()
}
const dockedHeading=(title,extra='')=>`<div class="heading"><button title="Back to components" aria-label="Back to components" class="close back">${icon('ArrowLeft',18)}</button><div class="flex">${extra}${title}</div></div>`
const field=(key,label,v,options,rows)=>{const [name,...tail]=String(label).split(' · '),note=tail.length?'<small>'+tail.join(' · ').replace(/^./,c=>c.toUpperCase()).replace(/[^.!?]$/,'$&.')+'</small>':'';return `<label class="field">${name}${options?`<select data-key="${key}">${options.map(s=>`<option ${s===v?'selected':''}>${esc(s)}</option>`).join('')}</select>`:rows?`<textarea data-key="${key}" rows="${rows}">${esc(v)}</textarea>`:`<input data-key="${key}" value="${esc(v)}" maxlength="60">`}${note}</label>`}
// The agent's role is the second line of its card, so it sits under Name like every block's second line.
function roleField(n){
 return '<div class="field"><label for="detailRole">Role</label>'+rolePicker(n.role.includes('\n')||n.role.length>60?
   `<textarea id="detailRole" data-key="role" rows="3">${esc(n.role)}</textarea>`:
   `<input id="detailRole" data-key="role" autocomplete="off" value="${esc(n.role)}" placeholder="Type a role, such as Tax adviser">`)+'</div>'
}
function agentFields(n){
 return roleField(n)+modelControl(n.model)+(modelFor(n)===models[0]?'':field('instructions','Instructions',n.instructions,null,4))
}
// Advanced settings of an agent, grouped. They render with the side panel and move into the Advanced settings
// window while it is open, so every change saves and refreshes the same way.
function agentAdvanced(n){
 const ai=modelFor(n)!==models[0]
 const group=(title,body)=>body?'<section class="advGroup"><h3>'+title+'</h3>'+body+'</section>':''
 const check=(key,label,hint)=>'<label class="check"><input type="checkbox" data-block="'+key+'" '+(n[key]?'checked':'')+'><span>'+label+(hint?'<small>'+hint+'</small>':'')+'</span></label>'
 const rules=ai?field('systemPrompt','For every reply',n.systemPrompt||'',null,3)+'<p class="hint">Every reply must meet these rules. The model checks its answer against them before sending.</p><button id="promptPreview" class="outline full" aria-expanded="false">Preview combined instructions</button><div id="promptBox" hidden><pre class="previewText" id="promptText"></pre><p class="hint">Retrieved content, conversation history and provider-specific reference guidance are added when you run.</p></div>':''
 const json=n.output==='JSON'
 const answer=ai&&(json||n.requireEvidence||n.hideEvidence)?'<p class="hint">Clear a box to turn it off.</p>'+(json?'<label class="check"><input type="checkbox" id="namedFields" checked><span>Return named fields<small>Studio asks the model for these fields and checks the reply has each one. Later steps can use a field, and a Decision can route on it.</small></span></label>':'')+
   (json?'<label class="field">Fields<textarea data-key="schema" rows="5" placeholder="need_clarification (yes/no): true if the request is ambiguous&#10;topics (list): subtopics to research">'+esc(n.schema||'')+'</textarea><small>One per line: name (text, list, number or yes/no): description.</small></label>':'')+
   (n.requireEvidence?check('requireEvidence','Require a citation for document answers','Adds a note when an answer names no passage from the documents.'):'')+
   (n.hideEvidence?check('hideEvidence','Leave tool results out of the answer','For drafts such as emails. Runs still show them.'):''):''
 const team=n.behavior==='Supervisor'?behaviorFields(n)+(ai&&!n.noMemory?check('teamMemory','Share recent findings between specialists across turns'):''):''
 const model=ai?'<p class="hint">Leave blank for the provider’s defaults.</p><label class="field">Temperature<input type="number" min="0" max="2" step="0.1" data-key="temperature" value="'+esc(n.temperature)+'"><small>0 to 2.</small></label><label class="field">Max output tokens<input type="number" min="1" max="16384" data-key="limit" value="'+esc(n.limit)+'"><small>Up to 16384.</small></label>'+(n.toolMode==='Autonomous'?'<label class="field">Helper model<select data-key="helperModel"><option value="">Same model</option>'+[...new Set([n.helperModel,...planningModels()])].filter(m=>m&&m!==models[0]&&provider(m)!=='On device').map(m=>'<option value="'+esc(m)+'"'+(n.helperModel===m?' selected':'')+'>'+esc(modelLabel(m))+'</option>').join('')+'</select><small>A cheaper model for summaries in long tasks and the Approve for me reviewer.</small></label>':''):''
 const limits=['noCloud','noOnline','noMemory'].some(k=>n[k])?'<p class="hint">Clear a box to lift it.</p>'+(n.noCloud?check('noCloud','Block cloud models'):'')+(n.noOnline?check('noOnline','Block online tools'):'')+(n.noMemory?check('noMemory','Disable chat memory'):''):''
 return group('Rules',rules)+group('Answer',answer)+group('Team',team)+group('Report',n.behavior==='Report'?behaviorFields(n):'')+
   (n.behavior==='Supervisor'?'':group('Repeat and failures',repeatFields(n,true)))+group('Model',model)+group('Restrictions',limits)
}
// The Advanced settings row: what is changed from the defaults, or what is there.
function advancedSummary(n){
 const on=[]
 if(n.systemPrompt)on.push('Rules')
 if(n.each)on.push('Repeat for each item')
 if(Number(n.retries))on.push('Retries')
 return on.length?on.join(' · '):'Rules, answer and team'
}
function openAdvanced(n){
 dialog('Advanced settings','<div id="advancedHost"></div>')
 const modal=$('modal')
 modal.dataset.agent=n.id
 modal.addEventListener('close',()=>{delete modal.dataset.agent;if(selected===n.id&&node(n.id))show(n.id)},{once:true})
 moveAdvanced(true)
}
// Puts the panel's freshly bound advanced settings into the open window, keeping the scroll position.
function moveAdvanced(first){
 const host=$('advancedHost'),source=$('agentAdvanced')
 if(!host||!source)return
 const top=$('modal').scrollTop
 host.replaceChildren(...source.childNodes)
 if(!first)$('modal').scrollTop=top
}
// Lets an agent call another project as a tool.
function workflowToolFields(n){
 const options=[...workspace.projects,...workspace.closed].filter(p=>p!==graph&&!p.placeholder&&typeof p.id==='string')
 const open=workspace.projects.findIndex(p=>p.id===n.flow&&p!==graph)
 return '<p>Runs another project as a tool and returns its final answer.</p><label class="field">Workflow<select data-key="flow"><option value="">Choose a project</option>'+
   options.map(p=>'<option value="'+esc(p.id)+'" '+(p.id===n.flow?'selected':'')+'>'+esc(p.name)+'</option>').join('')+'</select></label>'+
   field('description','When should the agent use it?',n.description||'',null,2)+(open>=0?'<button class="outline full" id="openFlow">Open '+esc(workspace.projects[open].name)+'</button>':'')+
   (options.length?'':'<p>Create another project first. A workflow tool runs another project of yours as one step.</p>')
}
// What a chat message may carry and what the answer may include. The Test panel and every deployment refuse the rest.
const autonomousAgent=()=>graph.nodes.some(m=>m.type==='agent'&&m.toolMode==='Autonomous')
function acceptFields(n){
 const list=Array.isArray(n.accepts)?n.accepts:autonomousAgent()?['images','pdf','files']:['images','pdf']
 const box=(key,label,hint='')=>'<label class="check"><input type="checkbox" data-accept="'+key+'" '+(list.includes(key)?'checked ':'')+'><span>'+label+hint+'</span></label>'
 return '<fieldset class="modalities"><legend>Accepts</legend><label class="check"><input type="checkbox" checked disabled>Text</label>'+box('images','Images')+box('pdf','PDF files')+
   box('files','Files such as CSV or Excel')+box('audio','Audio')+
   (list.includes('audio')?'<label class="field">Transcribe with<select data-transcribe>'+[['Whisper small','On this computer · Whisper small'],['Whisper base','On this computer · Whisper base (faster)'],['OpenAI','OpenAI · gpt-transcribe']].map(([v,l])=>'<option value="'+v+'" '+((n.transcribe||'Whisper small')===v?'selected':'')+'>'+l+'</option>').join('')+'</select></label><div id="speechStatus"></div>':'')+
   '</fieldset>'
}
// Reading answers aloud in the chat page: the device's voices, or OpenAI speech made on the server.
function speechFields(n){
 const on=['Device voice','OpenAI'].includes(n.speak)?n.speak:''
 return '<label class="field">Read answers aloud<select data-speak-with>'+[['','No'],['Device voice','With the device’s own voice · free, nothing is sent'],['OpenAI','With OpenAI speech · natural voices, uses the OpenAI key']].map(([v,l])=>'<option value="'+v+'" '+(on===v?'selected':'')+'>'+l+'</option>').join('')+'</select></label>'+
   (on?'<label class="check"><input type="checkbox" data-speak-auto '+(n.speakAuto!==false?'checked':'')+'><span>Read the answer to a voice message without a click</span></label>':'')+
   (on==='OpenAI'?'<label class="field">Voice<select data-voice>'+openaiVoices.map(v=>'<option '+((n.voice||'coral')===v?'selected':'')+'>'+v+'</option>').join('')+'</select></label>'+
     '<label class="field">Speech model<input data-speech-model autocomplete="off" spellcheck="false" value="'+esc(n.speechModel||'')+'" placeholder="Newest your key can use"></label><p class="hint">Spending limits in a deployment count speech at SPEECH_PRICE.</p>':'')
}
function returnFields(n){
 const list=Array.isArray(n.returns)?n.returns:['text','files'],auto=autonomousAgent()
 const box=(key,label)=>'<label class="check"><input type="checkbox" data-return="'+key+'" '+(auto&&list.includes(key)?'checked ':'')+(auto?'':'disabled ')+'><span>'+label+'</span></label>'
 const engine=['Z-Image Turbo','OpenAI','Gemini'].includes(n.draw)?n.draw:'Z-Image Turbo'
 return '<fieldset class="modalities"><legend>Returns</legend><label class="check"><input type="checkbox" checked disabled>Text</label>'+
   box('files','Files')+box('images','Images')+box('videos','Videos')+(auto?'':'<p class="hint">Files, images and videos need an autonomous agent.</p>')+
   (auto&&list.includes('images')?'<label class="field">Create images with<select data-draw>'+[['Z-Image Turbo','On this computer · Z-Image Turbo'],['OpenAI','OpenAI'],['Gemini','Gemini']].map(([v,l])=>'<option value="'+v+'" '+(engine===v?'selected':'')+'>'+l+'</option>').join('')+'</select></label>'+
     (engine==='Z-Image Turbo'?'':'<label class="field">Image model<input data-draw-model autocomplete="off" spellcheck="false" value="'+esc(n.drawModel||'')+'" placeholder="'+(engine==='OpenAI'?'gpt-image-2':'gemini-3.1-flash-image')+'"></label>')+'<div id="imageStatus"></div>':'')+
   (auto&&list.includes('videos')?'<label class="field">Create videos with<select data-film>'+[['OpenAI','OpenAI · Sora'],['Gemini','Gemini · Veo']].map(([v,l])=>'<option value="'+v+'" '+((n.film==='Gemini'?'Gemini':'OpenAI')===v?'selected':'')+'>'+l+'</option>').join('')+'</select></label>'+
     '<label class="field">Video model<input data-film-model autocomplete="off" spellcheck="false" value="'+esc(n.filmModel||'')+'" placeholder="Newest your key can use"></label><p class="hint">A video takes a few minutes and is billed by the provider per second of video.</p><div id="filmStatus" role="status"></div>':'')+
   '</fieldset>'+speechFields(n)+
   '<button class="outline full" id="designPageOut">'+icon('Pencil',14)+'Customize the chat page</button>'
}
// Whether the key for the chosen video engine lists a video model, so a missing one shows here rather than in a run.
async function filmStatus(n){
 const box=$('filmStatus'),engine=n.film==='Gemini'?'Gemini':'OpenAI'
 if(!box||location.protocol==='file:')return
 if(!hasKey(engine)){box.innerHTML='<p class="modeHint">Add '+esc(engine)+' in Models to create videos.</p>';return}
 try{
   const {abilities}=await fetchModels(engine)
   if(!$('filmStatus')||(n.film==='Gemini'?'Gemini':'OpenAI')!==engine||!abilities)return
   box.innerHTML=abilities.video.length?'<p class="modeHint">'+icon('Check',13)+'Your '+esc(engine)+' key can create videos.</p>'
     :'<p class="danger"><span>Your '+esc(engine)+' key has no video model.</span> <span>'+(engine==='Gemini'?'Video needs a Google project with billing.':'Video needs a verified OpenAI organisation.')+'</span></p>'
 }catch{}
}
// Whether an on-device helper (Whisper, Z-Image Turbo, search by meaning) is on this computer, with Install and its
// progress. o names its box, its server route and request, the model in the status reply, and the deployment setting.
async function helperStatus(o){
 const box=$(o.box)
 if(!box)return
 const again=()=>helperStatus(o),Name=o.name[0].toUpperCase()+o.name.slice(1)
 if(location.protocol==='file:'){box.innerHTML='<p class="modeHint">'+esc(Name)+' runs in Studio on your computer. Deployments use '+o.deploy+'.</p>';return}
 const ask=action=>fetch(o.route,{method:'POST',headers:studioHeaders(),body:JSON.stringify({action,...o.body})}).then(r=>r.json())
 let s
 try{s=await ask('status')}catch{box.innerHTML='<p class="modeHint">Start the latest Studio server to use '+esc(o.name)+'.</p>';return}
 if(!$(o.box)||!o.current())return
 const m=o.model(s)
 box.innerHTML=s.error&&!s.job?'<p class="danger">'+esc(s.error)+'</p>':''
 if(!s.supported){box.innerHTML+='<p class="modeHint">'+o.unsupported+'</p>';return}
 if(s.job){
   box.innerHTML+='<p class="modeHint">'+esc(s.phase||'Installing')+' · '+Math.round(100*(s.done||0)/(s.total||1))+'%</p><button class="outline full" data-helper="cancel">Cancel</button>'
   box.querySelector('[data-helper=cancel]').onclick=()=>ask('cancel').then(again)
   setTimeout(again,1000);return
 }
 if(m?.installed){if(o.quiet)return;box.innerHTML+='<p class="modeHint">'+esc(Name)+' is installed on this computer. Deployments on a server use '+o.deploy+'.</p>';return}
 const left=m?.remaining||0,size=left>=1e9?Math.round(left/1e8)/10+' GB':Math.round(left/1e6)+' MB'
 box.innerHTML+=(m?.label?'<p class="modeHint">'+esc(m.label)+'</p>':'')+'<button class="outline full" data-helper="install">'+icon('Download',15)+'Install '+esc(o.name)+' · '+size+'</button>'
 box.querySelector('[data-helper=install]').onclick=()=>ask('install').then(r=>{if(r.error)toast(r.error);again()})
}
// The chosen Whisper model; OpenAI needs only its key.
function speechStatus(n){
 const box=$('speechStatus'),id=n.transcribe||'Whisper small'
 if(box&&id==='OpenAI'){box.innerHTML='<p class="modeHint">'+(hasKey('OpenAI')?'Uses your OpenAI key.':'Add an OpenAI key in Models.')+' Deployments use OPENAI_API_KEY.</p>';return}
 helperStatus({box:'speechStatus',route:'/speech',body:{id},name:id,deploy:'LOCAL_TRANSCRIBE_URL',unsupported:'Whisper is not available for this computer’s system. Choose OpenAI.',
   model:s=>s.models?.find(x=>x.id===id),current:()=>(n.transcribe||'Whisper small')===id})
}
// Z-Image Turbo; OpenAI and Gemini need only their key.
function imageStatus(n){
 const box=$('imageStatus'),engine=['OpenAI','Gemini'].includes(n.draw)?n.draw:'Z-Image Turbo'
 if(box&&engine!=='Z-Image Turbo'){box.innerHTML='<p class="modeHint">'+(hasKey(engine)?'Uses your '+engine+' key. ':'Add a '+engine+' key in Models. ')+'Deployments use '+(engine==='OpenAI'?'OPENAI_API_KEY':'GEMINI_API_KEY')+'.</p>';return}
 helperStatus({box:'imageStatus',route:'/imagegen',body:{},name:'Z-Image Turbo',deploy:'LOCAL_IMAGE_URL',unsupported:'Z-Image Turbo is not available for this computer’s system. Choose OpenAI or Gemini.',
   model:s=>s.models?.[0],current:()=>!['OpenAI','Gemini'].includes(n.draw)})
}
// Search by meaning: the embedding and reranking models on this computer. Once they are installed, new knowledge
// bases search by meaning too.
let meaningInstalled=false
if(location.protocol!=='file:')setTimeout(()=>fetch('/search',{method:'POST',headers:studioHeaders(),body:JSON.stringify({action:'status'})}).then(r=>r.json()).then(s=>{meaningInstalled=!!s.installed}).catch(()=>{}),3000)
function searchStatus(n){
 const box=$('searchStatus')
 if(box&&n.search!=='meaning'){box.replaceChildren();return}
 helperStatus({box:'searchStatus',route:'/search',body:{},name:'search by meaning',deploy:'LOCAL_EMBED_URL and LOCAL_RERANK_URL',quiet:true,unsupported:'Search by meaning is not available for this computer’s system.',
   model:s=>{meaningInstalled=!!s.installed;return {installed:s.installed,remaining:s.remaining}},current:()=>n.search==='meaning'})
}
// Keep a next action in view while the settings themselves scroll.
function bindNextStep(n,p){
 const resource=['knowledge','tool','skill','memory'].includes(n.type)
 if(!resource&&n.type!=='agent')return
 const footer=document.createElement('div')
 footer.className='blockNext'
 p.append(footer)
 const agents=graph.nodes.filter(a=>a.type==='agent')
 const owners=resource?agents.filter(a=>attached(a.id).includes(n)):[]
 const tip=document.createElement('small')
 tip.setAttribute('role','status')
 footer.append(tip)
 const button=(label,fn,primary=true)=>{
   const b=document.createElement('button')
   b.className=(primary?'primary':'outline')+' full'
   b.textContent=label;b.onclick=()=>{if(!busy&&node(n.id)===n)fn()}
   footer.append(b)
   return b
 }
 if(!resource){
   let broken=false
   try{createWorkflow(graph).plan({draft:true})}catch{broken=true}
   const needsWriter=modelFor(n)===models[0]&&attached(n.id).some(m=>m.type==='skill'&&m.value==='Markdown instructions')
   const missing=modelFor(n)===models[0]&&!attached(n.id).some(m=>['tool','knowledge','skill'].includes(m.type))&&n.behavior!=='Supervisor'&&!n.field&&!n.bindings?.length
   const model=modelFor(n)
   const setup=cloudModel(model)&&!modelConnected(model)||provider(model)==='On device'&&deviceAdvice?.models&&!deviceAdvice.models.includes(model)
   if(setup||missing||needsWriter&&n.behavior!=='Supervisor'){
     // The model row is the only setup action in agent settings.
     footer.remove()
     p.querySelector('#setModel')?.classList.add('modelNeeded')
     if(needsWriter)p.querySelector('#setModel small').textContent='Written skills need an AI model to follow the instructions.'
     return
   }else if(broken){
     tip.textContent='The workflow needs attention before testing.'
     button('Check workflow',checkWorkflow)
   }else{
     button('Test workflow',()=>run(undefined,'chat'))
   }
   if(agents.length>1&&n.behavior!=='Supervisor')button('Test this agent only',()=>run(n,'chat'),false)
   return
 }
 const guide=n.type==='skill'&&n.value==='Markdown instructions'
 const needed=()=>guide&&!n.guide?.trim()?'guide':n.type==='knowledge'&&!n.value?.trim()?'value':n.value==='HTTP API'&&!n.url?.trim()?'url':''
 const hints={guide:'Write instructions or import a skill file.',value:'Paste notes or add a document.',url:'Enter the web address this tool should call.'}
 const focusMissing=()=>{
   const field=p.querySelector('[data-key="'+needed()+'"]')
   if(field){field.focus();field.scrollIntoView({block:'center'})}
 }
 const update=()=>{
   const key=needed()
   tip.textContent=key?hints[key]:owners.length?'':'Not connected'
   if(owners.length)next.textContent=key?({guide:'Add instructions',value:'Add knowledge',url:'Enter address'})[key]:owners.length===1?(agents.length===1?'Back to agent':'Back to '+owners[0].name):'Open agent'
 }
 let next
 if(owners.length){
   let owner
   if(owners.length>1){
     owner=document.createElement('select')
     owner.setAttribute('aria-label','Connected agent')
     for(const a of owners)owner.add(new Option(a.name,a.id))
     footer.append(owner)
   }
   next=button('',()=>{if(needed())return focusMissing();show(owner?.value||owners[0].id)})
   if(n.type==='knowledge'&&owners.length===1&&agents.length===1){
     const test=button('Test with these notes',()=>run(undefined,'chat'),false)
     const refresh=()=>test.hidden=!!needed()
     p.querySelector('.scroll').addEventListener('input',refresh)
     refresh()
   }
 }else{
   const eligible=agents.filter(a=>(!guide||a.behavior!=='Supervisor')&&(n.type!=='memory'||!attached(a.id).some(item=>item.type==='memory')))
   let pick
   if(eligible.length>1){
     pick=document.createElement('select')
     pick.setAttribute('aria-label','Connect to agent')
     for(const a of eligible)pick.add(new Option(a.name,a.id))
     footer.append(pick)
   }
   if(eligible.length)button(eligible.length===1?'Connect to '+eligible[0].name:'Connect to agent',()=>{
     const a=pick?node(pick.value):eligible[0]
     if(!a)return
     connect(n.id,a.id)
     if(needed()){show(n.id);focusMissing()}
     fit()
   })
   else if(!agents.length||guide)button('Add an agent and connect',()=>{
     add('agent')
     const a=node(selected)
     if(a?.type==='agent'){connect(n.id,a.id);if(needed()){show(n.id);focusMissing()}fit()}
   })
   else{button('Manage resources',()=>resourceBrowser());tip.textContent='Each agent already has memory. Disconnect one to replace it.';return}
 }
 update()
 p.querySelector('.scroll').addEventListener('input',update)
}
function show(id,details=true){
 const previousWidth=rect().width
 const previous=mode==='edit'&&selected===id&&!$('settings').hidden&&$('settings').querySelector('.scroll')
 const scrollTop=previous?.scrollTop||0
 // A settings change can rebuild the form. Keep keyboard navigation on the same control.
 const focused=document.activeElement
 const focusRoot=previous&&[previous,$('advancedHost')].find(root=>root?.contains(focused))
 let restoreFocus
 if(focusRoot&&focused.matches('select,input[type=checkbox]')){
   const attr=['data-key','data-accept','data-return','data-draw-with','data-film-with','data-speak-with'].find(a=>focused.hasAttribute(a))
   if(focused.id)restoreFocus='#'+CSS.escape(focused.id)
   else if(attr)restoreFocus=focused.tagName+'['+attr+'="'+CSS.escape(focused.getAttribute(attr))+'"]'
 }
 const expanded=previous?Array.from(previous.querySelectorAll('details[open]>summary'),s=>studioLanguage.english(s.textContent)):[]
 selected=id;mode='edit';link=null
 const n=node(id),agent=n?.type==='agent'
 const p=$('settings')
 p.replaceChildren()
 p.hidden=!n||!details;$('inspect').hidden=!p.hidden
 $('openLibrary').hidden=!$('library').hidden
 draw();save()
 if(previousWidth!==rect().width)fit()
 if(p.hidden)return
 let a=attached(id),k=n.type
 // Each block starts with the two lines its card shows: Name, then its role, placeholder or label where it has one.
 let html=field('name','Name',n.name)
 if(k==='agent'){
 html+=agentFields(n)+resourcePanel(n)+
   '<button class="choice advancedRow" id="openAdvanced">'+icon('SlidersHorizontal',18)+'<span>Advanced settings<small>'+esc(advancedSummary(n))+'</small></span>'+icon('ChevronRight',16)+'</button>'+
   (n.foldId?'<div class="groupActions"><button class="outline" id="refold">Collapse team</button><button id="ungroup">Ungroup</button></div>':'')+
   '<div id="agentAdvanced" hidden>'+agentAdvanced(n)+'</div>'
 }else if(isRecipe(n))html+=(k==='tool'?field('description','When should an agent use this tool?',n.description||'',null,2):'')+'<p class="hint">'+esc(n.steps?.map(s=>s.op).join(' → '))+'</p><button id="editRecipe" class="outline full">Edit and test steps</button>'+(k==='function'?repeatFields(n):'')
 else if(k==='decision'||k==='tool'||k==='skill'||k==='approval')html+=workflowFields(n)
 else if(k==='action')html+=actionFields(n)
 else if(k==='knowledge')html+=(n.missing&&!n.value?'<p class="danger">'+esc(n.missing)+'</p>':'')+field('value','Notes · separate passages with blank lines',n.value,null,11)+'<div id="sourceBox"></div>'+
   '<label class="check"><input type="checkbox" id="searchMeaning"'+(n.search==='meaning'?' checked':'')+'><span>Search by meaning too<small>Also finds passages that say it in other words or another language.</small></span></label><div id="searchStatus"></div>'+
   '<label class="field">Try a search<span class="flex"><input id="searchTerms" placeholder="Type a question"><button id="searchTest" class="outline">'+icon('Search',15)+'Search</button></span></label><div id="searchHits" aria-live="polite"></div>'+
   '<details class="passageMore"><summary>Passage size</summary><div class="passageFields"><label class="field">Size<input type="number" data-key="chunkSize" min="200" max="3000" step="100" placeholder="700" value="'+esc(n.chunkSize??'')+'"><small>Characters</small></label><label class="field">Overlap<input type="number" data-key="chunkOverlap" min="0" max="1500" step="50" placeholder="Automatic" value="'+esc(n.chunkOverlap??'')+'"><small>Characters</small></label></div><p class="hint">Leave empty for most documents.</p></details>'
 else if(k==='memory')html+='<p>Keeps the whole conversation. Older turns are summarised when it gets long.</p><label class="check"><input type="checkbox" data-block="facts" '+(n.facts?'checked':'')+'><span>Remember facts the person shares, across chats<small>Such as their name, role or how they like answers. Each person sees and can edit the list in the chat page.</small></span></label><div id="memorySettings"></div>'
 else if(k==='output')html+=returnFields(n)
 else html+=field('value',k==='input'?'Placeholder':'Note',n.value,null,k==='note'?7:0)+(k==='input'?acceptFields(n):'')
 let others=k==='agent'?a:graph.edges.filter(e=>e.includes(id)).map(e=>node(e.find(x=>x!==id)))
 p.innerHTML=dockedHeading((k==='skill'?'Skill':k==='tool'?'Tool':types[k][0])+' settings')+'<div class="scroll"><div class="section">'+html+'</div>'+
 (agent||k==='note'||!others.length||['tool','skill','knowledge','memory'].includes(k)&&others.every(m=>m.type==='agent')?'':`<div class="section"><h3>Connected components</h3>${others.map(m=>`<button class="linked" data-ref="${m.id}">${badge(m.type)}<span>${esc(m.name)}</span>${icon('ChevronRight',16)}</button>`).join('')}</div>`)+
 '</div>'
 p.querySelector('.close').onclick=()=>show()
 bindNextStep(n,p)
 if(isRecipe(n))$('editRecipe').onclick=()=>recipeEditor(k,null,n)
 if($('openFlow'))$('openFlow').onclick=()=>{const i=workspace.projects.findIndex(p=>p.id===n.flow);if(i>=0){stash();activate(i)}}
 if($('sourceBox'))renderSources(n)
 if(k==='skill'&&n.value==='Markdown instructions'){
   const guide=p.querySelector('[data-key="guide"]')
   guide.placeholder='Example: When summarizing notes, start with the decision. Then list each action, owner and due date. Mark missing details as unknown.'
   guide.rows=6
   const b=document.createElement('button')
   b.className='outline full';b.id='saveBlock';b.textContent='Save to My blocks'
   b.onclick=()=>saveBlock(n)
   p.querySelector('.section').append(b)
 }
 bindWorkflowFields(n,p)
 bindCasePanel(n,p)
 bindRepeat(n,p)
 if(agent){
   bindResources(n,p)
   if(p.querySelector('.rolePicker'))bindRolePicker(p.querySelector('.rolePicker'))

 }
 bindOptions(n,p)
 p.querySelectorAll('[data-accept]').forEach(b=>b.onchange=()=>{checkpoint();n.accepts=[...p.querySelectorAll('[data-accept]:checked')].map(c=>c.dataset.accept);save();if(b.dataset.accept==='audio')show(n.id)})
 const transcribe=p.querySelector('[data-transcribe]')
 if(transcribe){transcribe.onchange=()=>{checkpoint();n.transcribe=transcribe.value;save();speechStatus(n)};speechStatus(n)}
 if($('designPageOut'))$('designPageOut').onclick=()=>designChatPage()
 p.querySelectorAll('[data-return]').forEach(b=>b.onchange=()=>{checkpoint();n.returns=['text',...[...p.querySelectorAll('[data-return]:checked')].map(c=>c.dataset.return)];save();if(['images','videos'].includes(b.dataset.return))show(n.id)})
 const speakWith=p.querySelector('[data-speak-with]')
 if(speakWith)speakWith.onchange=()=>{checkpoint();if(speakWith.value)n.speak=speakWith.value;else delete n.speak;save();show(n.id)}
 const speakAuto=p.querySelector('[data-speak-auto]')
 if(speakAuto)speakAuto.onchange=()=>{checkpoint();n.speakAuto=speakAuto.checked;save()}
 const voice=p.querySelector('[data-voice]')
 if(voice)voice.onchange=()=>{checkpoint();n.voice=voice.value;save()}
 const speechModel=p.querySelector('[data-speech-model]')
 if(speechModel)speechModel.onchange=()=>{checkpoint();const v=speechModel.value.trim();if(v&&!/^[\w.:-]{1,80}$/.test(v))return toast('Enter a model ID, or leave it empty for the newest.');if(v)n.speechModel=v;else delete n.speechModel;save()}
 const drawWith=p.querySelector('[data-draw]')
 if(drawWith){drawWith.onchange=()=>{checkpoint();n.draw=drawWith.value;delete n.drawModel;save();show(n.id)};imageStatus(n)}
 const drawModel=p.querySelector('[data-draw-model]')
 if(drawModel)drawModel.onchange=()=>{checkpoint();const v=drawModel.value.trim();if(v&&!/^[\w.:-]{1,80}$/.test(v))return toast('Enter a model ID such as '+drawModel.placeholder+'.');if(v)n.drawModel=v;else delete n.drawModel;save()}
 const filmWith=p.querySelector('[data-film]')
 if(filmWith){filmWith.onchange=()=>{checkpoint();n.film=filmWith.value;delete n.filmModel;save();show(n.id)};filmStatus(n)}
 const filmModel=p.querySelector('[data-film-model]')
 if(filmModel)filmModel.onchange=()=>{checkpoint();const v=filmModel.value.trim();if(v&&!/^[\w.:-]{1,80}$/.test(v))return toast('Enter a model ID, or leave it empty for the newest.');if(v)n.filmModel=v;else delete n.filmModel;save()}
 if($('setModel'))$('setModel').onclick=()=>modelLibrary(n)
 p.querySelectorAll('[data-ref]').forEach(b=>b.onclick=()=>show(b.dataset.ref,true))
 p.querySelectorAll('[data-key]').forEach(el=>{
 let initial=true
 el.oninput=()=>{
   if(initial)checkpoint()
   initial=false
   n[el.dataset.key]=el.value
   if(el.dataset.key==='value'&&['skill','tool'].includes(n.type)){
     if(n.value==='Case check'&&n.table===defaults.tool.table)n.table='CASE1 | Units | 8 | >=10 | Order log | Check balance | Two units pending'
     n.type=textSkills.includes(n.value)?'skill':'tool'
     if(n.type==='tool'&&n.table===undefined)n.table=defaults.tool.table
     if([...Object.keys(toolCatalog),'Tool','Tools','Skill','Uppercase','Lowercase','Weather','News search','Wikipedia','Table lookup','Word count','Workflow','Web research','Paper search'].includes(n.name))n.name=n.value
   }
   const details=el.closest('.promptSettings')
   if(details)details.querySelector('summary span').textContent=Array.from(details.querySelectorAll('textarea')).some(t=>t.value.trim())?'Set':'Optional'
   draw();save()
   if(n.type==='action'&&el.dataset.key==='value'){
     // A mailbox can't post to Slack: another kind of message has its own places to send.
     delete n.credential
     if(n.name==='Action'||['Slack message','Teams message','Email','Webhook'].includes(n.name))n.name=n.value;show(n.id)}
 }
 el.onblur=()=>initial=true
 if(el.tagName==='SELECT')el.onchange=()=>show(id)
 })
 if(k==='memory')memorySettings(n)
 if(n.behavior==='Supervisor')teamSettings(n,p)
 if(n.toolMode==='Autonomous'&&$('sandboxState'))sandboxSettings($('sandboxState'))
 expandTextFields(p)
 for(const summary of p.querySelectorAll('details>summary'))if(expanded.includes(studioLanguage.english(summary.textContent)))summary.parentElement.open=true
 if(scrollTop)p.querySelector('.scroll').scrollTop=scrollTop
 if($('pluginSettings'))pluginSettings(n)
 if($('openConnections'))$('openConnections').onclick=()=>connections(null,'api')
 if($('openAdvanced'))$('openAdvanced').onclick=()=>openAdvanced(n)
 if($('namedFields'))$('namedFields').onchange=e=>{
   checkpoint()
   if(e.target.checked){n.output='JSON';n.schema=n.schema||'answer (text): the reply'}else delete n.output
   save();show(n.id)
 }
 // While Advanced settings is open for this agent, it shows the settings just bound; another block closes it.
 if($('modal').dataset.agent){if($('modal').dataset.agent===id)moveAdvanced();else $('modal').close()}
 if(restoreFocus){
   const root=focusRoot===$('advancedHost')?focusRoot:p
   root.querySelector(restoreFocus)?.focus({preventScroll:true})
 }
 if($('listMcp'))$('listMcp').onclick=async()=>{
   const box=$('mcpOptions')
   if(graph.offline){box.textContent='Local-only mode is enabled.';return}
   box.textContent='Checking approved tools…'
   try{
     const {tools,host}=await requestMcp()
     box.textContent=tools.length?host:'No approved tools with text, number or yes/no inputs are available.'
     for(const t of tools){
       const b=document.createElement('button')
       b.textContent=t.name+' · '+t.params.map(p=>p.name).join(', ');b.className='outline full'
       b.onclick=()=>{
         checkpoint();n.mcpName=t.name;n.name=t.name
         // Tools with several inputs list them so an agent's tool loop can fill each one.
         if(t.params.length>1)n.params=t.params.map(p=>p.name+': '+p.description+(p.type!=='string'?' ('+(p.type==='boolean'?'true or false':p.type==='integer'?'whole number':'number')+')':'')+(p.required?'':' (optional)')).join('\n');else delete n.params
         if(t.description&&!n.description)n.description=t.description
         show(n.id)
       }
       box.append(b)
     }
   }catch(e){box.textContent=e.message}
 }
 if($('skillFile'))$('skillFile').onchange=async e=>{
   const f=e.target.files[0]
   if(!f)return
   if(f.size>96000)return toast('Use up to 24,000 characters.')
   const area=p.querySelector('[data-key="guide"]')
   try{
     const body=await readSkillText(f)
     if(!area.isConnected||busy)return
     if(!body||body.length>24000)return toast('Choose a nonempty skill up to 24,000 characters.')
     area.value=body;area.dispatchEvent(new Event('input'));area.focus()
   }catch{toast('Could not read this skill file.')}
 }
 if($('tableFile'))$('tableFile').onchange=async e=>{
   const f=e.target.files[0]
   if(!f)return
   try{
     if(f.size>40e6)throw Error('Choose a file up to 40 MB.')
     let text
     if(/\.xlsx$/i.test(f.name)){try{text=await sheetText(await f.arrayBuffer())}catch{throw Error('Use an unlocked .xlsx file. Only the first sheet is read.')}}
     else text=await f.text()
     if(!text.trim())throw Error('No rows found in '+f.name+'.')
     if(text.length>500000)throw Error('Use a table up to 500,000 characters, like knowledge notes. Remove columns or rows the agent does not need.')
     if(node(id)!==n||busy)return;checkpoint();n.table=text;if(selected===id)show(id);else save()
   }catch(err){toast(err.message)}
 }
 // Documents chosen one by one, or every document in a folder the browser read (up to 300, skipping hidden folders).
 const readUploads=async e=>{
 const folder=e.target.id==='uploadFolder',status=t=>{if($('srcStatus'))$('srcStatus').textContent=t}
 const files=Array.from(e.target.files).filter(f=>!folder||noteTypes.includes(f.name.split('.').pop().toLowerCase())&&!/(^|\/)\./.test(f.webkitRelativePath||'')).slice(0,folder?300:Infinity)
 if(folder&&e.target.files.length&&!files.length){e.target.value='';return toast('No documents found in this folder.')}
 if(!files.length)return
 e.target.disabled=true
 try{
   const parts=[]
   let skipped=0
   for(const f of files){
     status('Reading '+f.name+'…')
     // In a folder, a document that can't be read is skipped; one chosen on its own says why.
     let text
     try{text=await readNotes(f,{status})}catch(err){if(!folder)throw err;skipped++;continue}
     const label=(folder&&f.webkitRelativePath||f.name).replace(/[\[\]\n]/g,'').slice(0,160)
     parts.push(text.split(/\n\s*\n/).map(part=>'['+label+'] '+part).join('\n\n'))
   }
   status('')
   const content=parts.join('\n\n')
   if(content.length+n.value.length>500000)throw Error('Use up to 500,000 characters per knowledge base.')
   if(node(id)!==n||busy)return;checkpoint();n.value+=(n.value?'\n\n':'')+content;if(selected===id)show(id);else save();if(skipped)toast('Skipped {} documents that could not be read.'.replace('{}',skipped))}catch(err){status('');toast(err.message)}
 finally{if(e.target.isConnected){e.target.disabled=false;e.target.value=''}}
 }
 if($('upload'))$('upload').onchange=readUploads
 if($('uploadFolder'))$('uploadFolder').onchange=readUploads
}
function dialog(title,content,ok,fn){
 let d=$('modal')
 d.innerHTML=heading(title)+content+(ok?'<div class="actions"><button id="cancel">Cancel</button><button class="primary" id="confirm">'+ok+'</button></div>':'')
 d.querySelector('.close').onclick=()=>d.close()
 if(ok){$('cancel').onclick=()=>d.close();$('confirm').onclick=()=>{if(fn()!==false)d.close()}}
 d.scrollTop=0
 d.showModal()
 if(document.activeElement===d.querySelector('.close')){d.tabIndex=-1;d.focus({preventScroll:true})}
}
function security(){
 dialog('Permissions','<label class="check"><input id="offline" type="checkbox" '+(graph.offline?'checked':'')+'><span><b>Keep this project offline</b><small>Blocks cloud models, online tools such as web search, news and weather, and deployment.</small></span></label>')
 $('offline').onchange=e=>{checkpoint();graph.offline=e.target.checked;save()}
}
function exportGraph(){
  download(graph.name+'.json',createWorkflow.canonical(graph))
}
// The checks a project must pass before it opens: known step types, settings of the right type, unique ids and
// connections the canvas allows. Used by Open and by the Code view; the message names what to fix.
function checkProjectShape(g){
 if(typeof g?.name!=='string'||!Array.isArray(g.nodes)||!Array.isArray(g.edges))throw Error('A project needs a name, steps and connections.')
 if(g.nodes.length>300)throw Error('A project can have up to 300 steps.')
 const ids=new Map()
 for(const n of g.nodes){
 if(n.type==='skill'&&n.name==='Skill')n.name='Tools'
 const what=(typeof n.name==='string'&&n.name)||n.type||'A step'
 if(typeof n.type!=='string'||!Object.hasOwn(types,n.type))throw Error(what+' has an unknown type.')
 if(typeof n.name!=='string')throw Error('Each step needs a name.')
 if(n.model!==undefined&&typeof n.model!=='string')throw Error(what+': model must be text.')
 if(n.systemPrompt!==undefined&&typeof n.systemPrompt!=='string')throw Error(what+': systemPrompt must be text.')
 if(!Number.isFinite(n.x)||!Number.isFinite(n.y)||typeof n.id!=='string'||!/^[\da-f-]+$/i.test(n.id)||ids.has(n.id))throw Error(what+' has an invalid id or position.')
 // Studio leaves out settings a step does not use, such as the table of a web search.
 const unused=k=>n[k]===undefined&&(['credential','confirm'].includes(k)||k==='table'&&!['Table lookup','Case check'].includes(n.value))
 const wrong=Object.entries(defaults[n.type]).find(([k,v])=>k!=='steps'&&typeof n[k]!==typeof v&&!unused(k))
 if(wrong)throw Error(what+': '+wrong[0]+' must be '+(typeof wrong[1]==='boolean'?'true or false.':'text.'))
 if(isRecipe(n))createWorkflow(g).validateSteps(n.steps)
 if(n.bindings!==undefined&&(!Array.isArray(n.bindings)||n.bindings.some(b=>typeof b?.from!=='string'||typeof b.field!=='string'||typeof b.label!=='string')))throw Error(what+': each input under bindings needs from, field and label.')
 if(n.rules!==undefined&&(!Array.isArray(n.rules)||n.rules.some(r=>typeof r?.target!=='string'||typeof r.topic!=='string')))throw Error(what+': each route under rules needs a target and a topic.')
 ids.set(n.id,n)
 }
 if(g.edges.some(e=>!Array.isArray(e)||e.length!==2))throw Error('Each connection joins two steps.')
 for(const [a,b] of g.edges)if(a===b||!ids.has(a)||!ids.has(b)||!ports(ids.get(a)).out||!ports(ids.get(b)).in||(config(ids.get(a))&&ids.get(b).type!=='agent'))throw Error((ids.get(b)?.name||'A step')+' cannot take input from '+(ids.get(a)?.name||'that step')+'.')
}
$('importFile').onchange=async e=>{
 let file=e.target.files[0];if(!file)return;e.target.value=''
 try{
 if(/\.zip$/i.test(file.name)){if(!busy)await restoreProjects(file);return}
 const text=await file.text()
 // A project saved as code (File → Export as YAML, or written by hand) opens too.
 let g
 if(/\.ya?ml$/i.test(file.name)){await loadCodeEditor();g=placeSteps(codeToProject(text,null,{defaults:codeDefaults}).project)}
 else g=JSON.parse(text)
 checkProjectShape(g)
 delete g.placeholder
 const reset=createWorkflow.askFirst(g)
 newProject(inlineSettings(g))
 if(reset)toast('This file may come from someone else, so agents ask before they act and folders and web pages sync only when you click Sync.')
 }catch(err){dialog('Cannot open file','<p>Choose a project file exported from Studio, as JSON or YAML, or a ZIP from Export projects.</p>'+(err?.message&&!/JSON|Unexpected/.test(err.message)?'<p>'+esc(err.message)+'</p>':''))}
}
function toggleLibrary(){let l=$('library');l.hidden=!l.hidden;$('openLibrary').hidden=!l.hidden;if(mobile()&&!l.hidden)show();fit()}
for(let [id,k,fn,label] of [
 ['undo','Undo2',()=>restore(undo,redo)],['redo','Redo2',()=>restore(redo,undo)],['run','Play',()=>run(undefined,'chat'),'Test & deploy'],['security','ShieldCheck',security],['collapse','PanelLeft',toggleLibrary],['openLibrary','PanelLeft',toggleLibrary],['glass','Search'],['note','StickyNote',()=>add('note')],['layout','Workflow',()=>arrange()],['minus','Minus',()=>zoom(view.z-.1)],['plus','Plus',()=>zoom(view.z+.1)],['fit','Maximize',fit],['inspect','SlidersHorizontal',()=>show(selected||graph.nodes[0]?.id,true)]
]){
 $(id).innerHTML=icon(k,id==='run'?16:18)+(label?'<span>'+label+'</span>':'');$(id).onclick=fn
}
$('scale').onclick=()=>focusBlock(node(selected))
window.onkeydown=e=>{
 if($('modal').open||busy||['TEXTAREA','INPUT','SELECT'].includes(e.target.tagName))return
 if(e.key==='Escape'){if(!$('popup').hidden){$('popup').hidden=true;return}if(!link&&!$('settings').hidden){show();fit();return}if(!link&&!$('panel').hidden&&!busy){closeRun();return}link=null;$('popup').hidden=true;draw()}
 if(e.ctrlKey||e.metaKey){
 if(e.key.toLowerCase()==='s'){e.preventDefault();saveAs();return}
 if(e.key.toLowerCase()==='c'&&!e.shiftKey&&!e.altKey&&mode==='edit'&&node(selected)&&!String(window.getSelection()||'')){e.preventDefault();copyBlock();return}
 if(e.key.toLowerCase()==='v'&&!e.shiftKey&&!e.altKey&&copiedBlock){e.preventDefault();pasteBlock();return}
 if(['z','y'].includes(e.key.toLowerCase())){e.preventDefault();if(e.shiftKey||e.key==='y')restore(redo,undo);else restore(undo,redo)}
 return
 }
 if(e.key==='/'&&!e.altKey){e.preventDefault();findBlock();return}
 if(['Delete','Backspace'].includes(e.key)&&mode==='edit')remove(selected)
}
// Ctrl+C and Ctrl+V copy the selected block, in this project or into another tab. An agent brings its knowledge,
// tools, skills and memory along.
let copiedBlock=null
function copyBlock(){
 const n=node(selected)
 copiedBlock={project:graph,block:structuredClone(n),resources:n.type==='agent'?attached(n.id).map(m=>structuredClone(m)):[]}
 toast('Copied '+n.name+'. Press Ctrl+V to paste.')
}
function pasteBlock(){
 if(busy||!copiedBlock)return
 const {project,block,resources}=copiedBlock,here=project===graph&&node(block.id),agent=node(selected)
 add(block.type,null,block)
 const n=node(selected)
 // Knowledge, tools, skills and memory pasted while an agent is selected join that agent.
 if(n&&agent?.type==='agent'&&config(n)){connect(n.id,agent.id);return}
 if(here||!n||n.type!=='agent'||!resources.length)return
 for(const r of resources){
   const copy={...structuredClone(r),id:crypto.randomUUID(),x:n.x,y:n.y+180}
   while(graph.nodes.some(m=>Math.abs(m.x-copy.x)<235&&Math.abs(m.y-copy.y)<145))copy.x+=255
   graph.nodes.push(copy);graph.edges.push([copy.id,n.id])
 }
 show(n.id)
}



// Where an action sends from or to. Passwords and webhook addresses stay in this computer's key store; the project keeps
// only the connection's name.
const destinations={
 Email:{kinds:['email'],label:'Send from',add:'Add a mailbox'},
 'Slack message':{kinds:['slack'],label:'Channel',add:'Add a Slack channel',help:'In Slack, create an app with an incoming webhook for the channel and copy the webhook’s address.',example:'https://hooks.slack.com/services/…'},
 'Teams message':{kinds:['teams'],label:'Channel',add:'Add a Teams channel',help:'In the Teams channel, add the Workflows template “Post to a channel when a webhook request is received” and copy its address.',example:'https://….powerplatform.com/…'},
 Webhook:{kinds:['webhook','slack','teams'],label:'Send to',add:'Add a webhook',help:'Copy the address of a webhook from Zapier, Make, n8n, Power Automate or your own service.',example:'https://hooks.example.com/…'}
}
function actionFields(n){
 const d=destinations[n.value]
 return field('value','Send',n.value,Object.keys(destinations))+(!d?'':diskSession
  ?'<label class="field">'+d.label+'<select data-key="credential" id="destination"><option value="'+esc(n.credential||'')+'" translate="no">'+esc(n.credential||'')+'</option></select></label><button class="outline full" id="addDestination">'+icon('Plus',15)+d.add+'</button>'
  :'<label class="field">Connection name<input data-key="credential" maxlength="40" placeholder="SUPPORT_SLACK" value="'+esc(n.credential||'')+'"><small>The server reads its address from STUDIO_HTTP_KEY_ and this name.</small></label>')+
  (n.value==='Email'?'<label class="field">To<input data-key="to" maxlength="1000" value="'+esc(n.to||'')+'"><small>Up to 10 addresses, separated by commas. The model cannot change them.</small></label><label class="field">Subject<input data-key="subject" maxlength="200" value="'+esc(n.subject||'')+'"></label>':'')+
  '<label class="check"><input type="checkbox" data-block="confirm" '+(n.confirm===false?'':'checked')+'> Ask before sending (recommended)</label>'+
  '<p>'+(n.value==='Webhook'?'Sends JSON with the message, and its fields when the reply is JSON. ':'')+(n.confirm===false?'Every run sends without review.':'The chat user sees the message, can edit it and must choose Send.')+' Only the published agent sends; tests in Studio never do.</p>'
}
async function callConnections(body){
 const response=await fetch('/connections',{method:'POST',headers:studioHeaders(),body:JSON.stringify(body)})
 const data=await response.json().catch(()=>({error:'Start the latest Studio server and reload.'}))
 if(!response.ok)throw Error(data.error)
 return data
}
function bindDestination(n){
 const list=$('destination'),d=destinations[n.value]
 if(!list)return
 $('addDestination').onclick=()=>addDestination(n)
 callConnections({action:'list'}).then(data=>{
   if(!list.isConnected)return
   const fit=data.credentials.filter(c=>d.kinds.includes(c.kind)),name=String(n.credential||'').toUpperCase()
   const known=fit.some(c=>c.name===name)
   list.innerHTML=(known?'':'<option value="'+esc(n.credential||'')+'">'+esc(name?name+' (not saved on this computer)':fit.length?'Choose…':'None saved yet')+'</option>')+
     fit.map(c=>'<option value="'+esc(c.name)+'" translate="no"'+(c.name===name?' selected':'')+'>'+esc(c.account||c.name)+'</option>').join('')
 }).catch(()=>{})
}
// The outgoing mail servers of common providers. Others mostly use smtp. and the domain; either can be changed.
const mailServers={'googlemail.com':'smtp.gmail.com','outlook.com':'smtp-mail.outlook.com:587','hotmail.com':'smtp-mail.outlook.com:587','live.com':'smtp-mail.outlook.com:587','yahoo.com':'smtp.mail.yahoo.com','icloud.com':'smtp.mail.me.com:587','me.com':'smtp.mail.me.com:587','gmx.com':'mail.gmx.com','gmx.net':'mail.gmx.net','foxmail.com':'smtp.qq.com'}
function addDestination(n){
 const d=destinations[n.value],mail=n.value==='Email'
 dialog(d.add,(mail
   ?'<label class="field">Email address<input id="mailAddress" type="email" maxlength="200" autocomplete="off"></label>'+
    '<label class="field">Password<input id="mailPassword" type="password" maxlength="200" autocomplete="new-password"><small>Many providers, such as Gmail, Yahoo and iCloud, need an app password. You make one in your account’s security settings.</small></label>'+
    '<label class="field">Mail server<input id="mailServer" maxlength="200" placeholder="smtp.example.com" autocomplete="off"><small>The outgoing (SMTP) server.</small></label>'
   :'<p>'+d.help+'</p><label class="field">Webhook address<input id="hookUrl" type="password" maxlength="2000" placeholder="'+d.example+'" autocomplete="off"></label>'+
    '<label class="field">Name<input id="hookName" maxlength="36" placeholder="Support channel"><small>Optional. How you recognise it in Studio.</small></label>')+
   '<p class="hint">Encrypted on this computer and never saved in the project.</p><p id="destinationStatus" role="alert"></p>',mail?'Sign in and save':'Save',()=>{
   const button=$('confirm'),status=$('destinationStatus')
   if(button.disabled)return false
   button.disabled=true;status.className=''
   status.textContent=mail?'Signing in to the mail server…':''
   callConnections(mail?{action:'mail-save',address:$('mailAddress').value,password:$('mailPassword').value,server:$('mailServer').value}:{action:'webhook-save',kind:n.value,url:$('hookUrl').value,name:$('hookName').value}).then(data=>{
     const open=button.isConnected&&$('modal').open
     if(open)$('modal').close()
     if(!graph.nodes.includes(n))return
     checkpoint();n.credential=data.saved
     if(selected===n.id&&mode==='edit')show(n.id);else save()
     toast(mail?'The mailbox works and is saved.':'Saved.')
   }).catch(e=>{status.className='danger';status.textContent=e.message;button.disabled=false})
   return false
 })
 if(!mail)return $('hookUrl').focus()
 // The mail server follows the address until the person types one.
 let own=false
 $('mailServer').oninput=()=>own=!!$('mailServer').value.trim()
 $('mailAddress').oninput=()=>{
   const domain=$('mailAddress').value.trim().toLowerCase().split('@')[1]||''
   if(!own)$('mailServer').value=/^[^.]+\.[^.]/.test(domain)?mailServers[domain]||'smtp.'+domain:''
 }
 $('mailAddress').focus()
}
function workflowFields(n){
 if(n.type==='approval')return field('value','Instructions for the reviewer',n.value,null,3)+'<p>The chat user can edit, approve or decline. Declining stops this run.</p>'
 if(n.type==='tool'&&n.value==='Plugin')return pluginFields(n)
 if(n.type==='tool'||n.type==='skill')return field('value',n.type==='skill'?'Skill type':'Tool type',n.value,actions.filter(name=>name===n.value||textSkills.includes(name)===(n.type==='skill')))+(n.value==='Markdown instructions'?'<p>Describe when to use the skill and what to do. You can also import the instructions from a file.</p><label class="field">Import skill<input type="file" id="skillFile" accept=".md,.txt"></label>'+field('guide','Instructions',n.guide||'',null,10):n.type==='skill'?'<p>Transforms incoming text on this device before model processing.</p>':'')+(n.type==='skill'?'':(n.value==='Case check'?'<button id="records" class="primary full">Edit records</button><details class="advanced"><summary>Bulk edit</summary>'+field('table','Case records · one check per line',n.table,null,10)+'<p>Case ID | measure | actual | expected | source | action | optional follow-up. Use a single alphanumeric ID. Compare text or numbers with &lt;, &gt;, &lt;= or &gt;=.</p></details>':n.value==='News search'?'<p>Recent Google News headlines for a topic. No key needed.</p>':n.value==='Paper search'?field('focus','Research focus',n.focus||'Recent research',['Recent research','Surveys','Evaluations','Replication studies'])+'<p>Searches OpenAlex and Crossref. Internet required. No keys.</p>':n.value==='Workflow'?workflowToolFields(n):n.value==='Web research'?field('searchProvider','Search provider',n.searchProvider||'Automatic',['Automatic','Public sources','Tavily'])+'<p>Uses Tavily if connected, otherwise DuckDuckGo. No key needed.</p><p>Without a Tavily key, searches are rate limited.</p><details class="advanced"><summary>Search settings</summary><label class="field">Results per search<input type="number" min="1" max="10" data-key="results" placeholder="3" value="'+esc(n.results||'')+'"><small>1 to 10.</small></label><label class="field">Tavily search depth<select data-key="depth">'+['basic','advanced'].map(v=>'<option '+((n.depth||'basic')===v?'selected':'')+'>'+v+'</option>').join('')+'</select></label><label class="field">Characters kept per page<input type="number" min="200" max="20000" data-key="excerpt" placeholder="1800" value="'+esc(n.excerpt||'')+'"><small>200 to 20,000.</small></label><p>Advanced depth costs more Tavily credits.</p></details>':n.value==='HTTP API'?'<p>Calls an API you approved. Its host and key are kept in Keys & connections, never in the project.</p>'+
 '<label class="field">Method<select data-key="method">'+['GET','POST'].map(m=>'<option '+((n.method||'GET')===m?'selected':'')+'>'+m+'</option>').join('')+'</select></label>'+
 '<label class="field">Address<input data-key="url" maxlength="2000" placeholder="https://api.example.com/orders?q={{input}}" value="'+esc(n.url||'')+'"><small>{{input}} is replaced by the incoming text.</small></label>'+
 (n.method==='POST'?'<label class="field">JSON body<textarea data-key="body" rows="4" maxlength="4000" placeholder="{&quot;query&quot;:&quot;{{input}}&quot;}">'+esc(n.body||'')+'</textarea></label><p>POST can change data, so each call waits for the agent\'s Approvals setting.</p>':'')+
 '<label class="field">Response field<input data-key="field" maxlength="200" value="'+esc(n.field||'')+'"><small>Optional, such as data.status.</small></label>'+
 '<label class="field">Credential name<input data-key="credential" maxlength="40" placeholder="CRM" value="'+esc(n.credential||'')+'"><small>Optional.</small></label>'+
 '<label class="field">Parameters<textarea data-key="params" rows="3" maxlength="2000" placeholder="city: City name&#10;day: Day of the week">'+esc(n.params||'')+'</textarea><small>Optional, one “name: description” per line. Use {{name}} in the address or body.</small></label>'+
 '<label class="field">Description for the agent<textarea data-key="description" rows="2" maxlength="500">'+esc(n.description||'')+'</textarea></label>'+
 (diskSession?'<p>Approve this API’s host and save its credential in Keys & connections.</p><button class="outline full" id="openConnections">Open Keys & connections</button>':'')+
 '<details class="advanced"><summary>Server settings</summary><p>STUDIO_HTTP_HOSTS lists approved host names separated by commas. Use *.example.com to include subdomains. For a credential named CRM, set STUDIO_HTTP_KEY_CRM. Studio sends it as a Bearer token unless STUDIO_HTTP_HEADER_CRM names another header. Restart the server after changes.</p></details>'
 :n.value==='MCP tool'?'<p>Connect one approved read-only tool. Its inputs are sent to the configured server.'+(n.params?' The agent fills these inputs in a tool loop · '+esc(n.params.split('\n').map(l=>l.split(':')[0]).join(', '))+'.':'')+'</p><button class="outline full" id="listMcp">'+esc(n.mcpName||'Choose MCP tool')+'</button><div id="mcpOptions"></div>':n.value==='CSV profile'?'<p>Profiles CSV pasted into chat: missing values, duplicates and numeric ranges.</p>':toolCatalog[n.value]?(n.value==='Table'?field('table','Table · copy it from a spreadsheet, or CSV with the column names on the first line',n.table||'',null,8)+'<label class="field">Or load a CSV or Excel file<input id="tableFile" type="file" accept=".csv,.tsv,.txt,.xlsx"></label>':'')+'<p>'+esc(toolCatalog[n.value].summary)+'</p>':n.value==='Table lookup'?field('table','One key | value per line',n.table,null,6)+'<p>Finds the longest matching key in the incoming message. Runs offline.</p>':'<p>'+(n.value==='Weather'?'Current weather or a forecast up to 16 days ahead, from Open-Meteo.':'Sends a short topic to Wikipedia to find article links.')+'</p>'))
 const w=createWorkflow(graph),paths=w.children(n)
 const incomingFields=[...new Set(w.parents(n).flatMap(p=>w.fieldsFor(p)))].filter(f=>f!=='answer')
 const byField=!!n.routeField
 return '<p>Connect to two or more agents. Each matching path runs. Use * for an optional fallback.</p>'+(incomingFields.length||byField?'<label class="field">Route by<select data-key="routeField"><option value="">Message topic</option>'+[...new Set([...incomingFields,...(byField?[n.routeField]:[])])].map(f=>'<option '+(f===n.routeField?'selected':'')+'>'+esc(f)+'</option>').join('')+'</select></label>':'')+
 (byField?'<p>Enter the value that sends the message down each path, such as yes or no. Separate several values with commas.</p>':'<button class="outline full" id="setModel">'+esc(modelFor(n)==='Local search'?'Match keywords · Change':modelLabel(n.model))+'</button><p>'+(modelFor(n)==='Local search'?'Separate words or phrases with commas. Choose a model above for AI classification.':'Describe the topic for each destination.')+'</p>')+paths.map(m=>'<label class="field">Send to '+esc(m.name)+'<textarea rows="2" data-topic="'+m.id+'">'+esc(w.topic(n,m))+'</textarea></label>').join('')+field('value','When no path matches',n.value,null,2)
}
function bindWorkflowFields(n,p){
 p.querySelectorAll('[data-topic]').forEach(el=>{
   el.onfocus=()=>checkpoint()
   el.oninput=()=>{
     n.rules=[...(n.rules||[]).filter(r=>r.target!==el.dataset.topic),{target:el.dataset.topic,topic:el.value}]
     draw();save()
   }
 })
}
function smartMuseum(){
 const g=team(),[input,visit,ticket,combine,output]=g.nodes
 g.name='Smart museum'
 g.sample='How much is an adult ticket?'
 const route=make('decision',246,182,{name:'Route by topic',value:'Are you asking about opening hours or tickets?',rules:[
   {target:visit.id,topic:'hours, time, times, open, opening, close, when, entrance, accessible, visit'},
   {target:ticket.id,topic:'price, prices, ticket, tickets, admission, cost, adult, adults, child, children, free, fee, how much'}]})
 const review=make('approval',1110,182,{name:'Review answer'})
 for(const n of g.nodes.slice(1))n.x+=246
 output.x=1360
 g.nodes.push(route,review)
 g.edges=g.edges.map(([a,b])=>[a===input.id?route.id:a,b===output.id?review.id:b])
 g.edges.push([input.id,route.id],[review.id,output.id])
 return g
}
function groupAgents(){
 const agents=graph.nodes.filter(n=>n.type==='agent')
 dialog('Group agents','<p>Choose at least two agents. Their private attachments fold with them. Click a group to expand it.</p><label class="field">Group name<input id="foldName" maxlength="50" value="Agent team"></label>'+agents.map(n=>'<label class="check"><input type="checkbox" data-fold="'+n.id+'" '+(n.id===selected?'checked':'')+'>'+esc(n.name)+'</label>').join('')+'<p id="foldError" role="alert"></p>','Group',()=>{
   const members=Array.from(document.querySelectorAll('[data-fold]:checked'),e=>node(e.dataset.fold))
   if(members.length<2){$('foldError').textContent='Select at least two agents.';return false}
   checkpoint()
   const foldId=crypto.randomUUID(),foldName=$('foldName').value.trim()||'Agent team'
   members.forEach(n=>Object.assign(n,{foldId,foldName,expanded:false}))
   show();fit()
 })
}
function folded(n){
 if(mode==='run'||!n)return
 const destinations=config(n)?graph.edges.filter(([a])=>a===n.id).map(([,b])=>node(b)):[n]
 const id=destinations[0]?.foldId
 if(!id||destinations.some(m=>m.type!=='agent'||m.foldId!==id))return
 const members=graph.nodes.filter(m=>m.type==='agent'&&m.foldId===id)
 if(members.length>1&&!members.some(m=>m.expanded))return {first:members[0],members}
}
function expandGroup(n){
 checkpoint()
 for(const m of folded(n).members)m.expanded=true
 show(n.id);fit()
}
// The run panel's tabs: test the workflow, with each run's activity in the chat, and deploy it.
function panelTabs(active,id){
 const root=$('panel'),target=node(id)||node(session().testTarget)
 const tabs=document.createElement('div')
 const testAgent=target?.type==='agent'&&target.behavior!=='Supervisor'&&session().testTarget===target.id
 tabs.className='panelTabs'
 // One row: a single agent has Test; a workflow has Chat, to try it by hand, and Test cases, to run saved questions.
 // Deployments, the agents published on this computer, is a tab in desktop Studio.
 const titles={Test:'Test only this agent',Chat:'Try the workflow by hand','Test cases':'Run saved questions through the workflow and check the answers',Deploy:'Publish this workflow and set up where it runs',Deployments:'Agents published on this computer: share, pause, delete and versions'}
 for(const name of [...(testAgent?['Test']:['Chat','Test cases']),'Deploy',...(desktopPublishing()?['Deployments']:[])]){
   const b=document.createElement('button')
   b.textContent=name
   b.title=titles[name]
   b.setAttribute('aria-pressed',String(name===active))
   b.onclick=()=>{
     if(busy||b.getAttribute('aria-pressed')==='true')return
     if(name==='Test')run(target)
     else if(name==='Chat'||name==='Test cases'){
       const view=name==='Chat'?'chat':'cases'
       if($('testCasesBox')){session().testView=view;tabs.querySelectorAll('button').forEach(x=>x.setAttribute('aria-pressed',String(x===b)));testView(root)}
       else run(undefined,view)
     }
     else if(name==='Deployments')deploymentsTab()
     else deploy()
   }
   tabs.append(b)
 }
 root.querySelector('.heading').after(tabs)
}
function isolatedGraph(agent){
 const a={...agent,field:'',bindings:[]}
 const input=make('input',0,0,{value:'Enter the text this agent would receive'})
 const output=make('output',0,0)
 return {name:a.name,budget:graph.budget,offline:graph.offline,page:graph.page,nodes:[input,a,...attached(a.id),output],edges:[[input.id,a.id],[a.id,output.id],...attached(a.id).map(c=>[c.id,a.id])]}
}
function bindOptions(n,p){
 if($('records')){
   $('records').onclick=()=>editRecords(n)
   const control=document.createElement('label')
   control.className='check'
   control.innerHTML='<input type="checkbox">Flag only if both numeric limits fail (two checks per case)'
   control.firstChild.checked=!!n.combineLimits
   control.firstChild.onchange=e=>{checkpoint();n.combineLimits=e.target.checked;save()}
   $('records').after(control)
 }
 p.querySelectorAll('[data-block]').forEach(b=>b.onchange=()=>{
   checkpoint();n[b.dataset.block]=b.checked;save()
   if(b.dataset.block==='facts')memorySettings(n)
   if(b.dataset.block==='teamMemory'){
     if(!b.checked)try{localStorage.removeItem(teamKey(graph,n))}catch{}
     show(n.id)
   }
   if(n.type==='action'){draw();show(n.id)}
 })
 if(n.type==='action')bindDestination(n)
 // The combined instructions open under the rules and follow what you type.
 if($('promptPreview')){
   const box=$('promptBox'),text=$('promptText'),button=$('promptPreview')
   const refresh=()=>{text.textContent=agentPrompt(n,attached(n.id).filter(s=>s.type==='skill'&&s.value==='Markdown instructions'&&s.guide?.trim()).map(s=>s.guide),n.toolMode==='Autonomous')}
   button.onclick=()=>{box.hidden=!box.hidden;button.setAttribute('aria-expanded',String(!box.hidden));refresh()}
   for(const el of p.querySelectorAll('[data-key="role"],[data-key="systemPrompt"],[data-key="instructions"]'))el.addEventListener('input',()=>setTimeout(()=>{if(!box.hidden)refresh()}))
 }
 if($('refold')){
   const members=graph.nodes.filter(m=>m.foldId===n.foldId)
   $('refold').onclick=()=>{checkpoint();members.forEach(m=>delete m.expanded);show();fit()}
   $('ungroup').onclick=()=>{checkpoint();members.forEach(m=>{delete m.foldName;delete m.foldId;delete m.expanded});show(n.id);fit()}
 }
 if($('searchMeaning')){
   $('searchMeaning').onchange=e=>{checkpoint();if(e.target.checked)n.search='meaning';else delete n.search;save();searchStatus(n);$('searchHits').replaceChildren()}
   searchStatus(n)
 }
 if($('searchTerms'))$('searchTerms').onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();$('searchTest').click()}}
 if($('searchTest'))$('searchTest').onclick=async()=>{
   const q=$('searchTerms').value.trim(),box=$('searchHits')
   if(!q)return $('searchTerms').focus()
   let hits
   const passages=knowledgePassages([n])
   try{
     if(n.search==='meaning'){box.innerHTML='<p class="modeHint">Searching…</p>';hits=await searchDocuments(passages,q,undefined,true)}
     else hits=createWorkflow(graph).retrieve([n],q)
   }catch(e){box.innerHTML='<p class="danger">'+esc(e.message)+'</p>';return}
   // Each passage with its scores: keywords (BM25), meaning (closeness to the question) and the reranker's.
   const number=(v,d)=>Number(v).toFixed(d)
   // Inside the block's own settings its name is known: "Handbook · p. 3 · 12" reads "p. 3 · Passage 12".
   const hitLabel=source=>{const rest=source.startsWith(n.name+' · ')?source.slice(n.name.length+3):source,m=rest.match(/^(.*?)(?: · )?(\d+)$/);return m?[m[1],'Passage {}'.replace('{}',m[2])].filter(Boolean).join(' · '):rest}
   const scores=hit=>hit.scores?['Keywords {}'.replace('{}',number(hit.scores.keywords,2)),'Meaning {}'.replace('{}',number(hit.scores.meaning,2)),'Reranker {}'.replace('{}',number(hit.scores.reranker,3))]:['Keywords {}'.replace('{}',number(hit.score,2))]
   box.innerHTML='<p class="hint">'+(hits.length?'Best of {} passages'.replace('{}',passages.length):'')+'</p>'+(hits.map(hit=>'<p class="searchHit" title="'+esc(scores(hit).join(' · '))+'"><b translate="no">'+esc(hitLabel(hit.source))+'</b></p><pre class="previewText" translate="no">'+esc(hit.text)+'</pre>').join('')||'<p>No matches. Try another phrase.</p>')
 }
}
// How many passages a knowledge block has, as search splits it. The last few counts are kept, as the canvas redraws often.
const passageCounts=new Map()
function passageCount(n){
 const key=n.value+'\u0000'+(n.chunkSize??'')+'\u0000'+(n.chunkOverlap??'')
 if(!passageCounts.has(key)){
   if(passageCounts.size>20)passageCounts.delete(passageCounts.keys().next().value)
   passageCounts.set(key,knowledgePassages([n]).length)
 }
 return passageCounts.get(key)
}
function connectionPanel(index){
 const [from,to]=graph.edges[index],a=node(from),b=node(to)
 const p=$('settings')
 show()
 selected=undefined;p.hidden=false;$('inspect').hidden=true
 const mapping=b.bindings?.find(m=>m.from===from)
 const options=createWorkflow(graph).availableFields(b,[a])
 const last=traces[0]?.steps.find(s=>s.id===from)?.fields
 const configOnly=config(a)
 p.innerHTML=dockedHeading('Connection')+'<div class="scroll section"><h3>'+esc(a.name)+' → '+esc(b.name)+'</h3>'+
 (configOnly?'<p>This resource is attached to the agent.</p>':'<label class="field">Pass this field<select id="mapField">'+options.map(k=>'<option value="'+k+'" '+(k===(mapping?.field||b.field)?'selected':'')+'>'+esc(k==='answer'?'Full answer':k)+'</option>').join('')+'</select></label><label class="field">Label when combining inputs<input id="mapLabel" maxlength="60" placeholder="'+esc(a.name)+'" value="'+esc(mapping?.label)+'"></label><button class="primary full" id="applyMap">Apply mapping</button><p>Last recorded output</p><pre class="previewText" id="mapExample"></pre>')+
 '</div><footer><button class="danger" id="disconnect">'+icon('Trash2',16)+'Disconnect</button></footer>'
 draw();fit()
 document.querySelector('.wire[data-edge="'+index+'"]')?.classList.add('picked')
 p.querySelector('.close').onclick=()=>show()
 const clear=()=>{b.bindings=(b.bindings||[]).filter(m=>m.from!==from)}
 $('disconnect').onclick=()=>{
   checkpoint();clear();graph.edges.splice(index,1)
   if(a.rules)a.rules=a.rules.filter(r=>r.target!==to)
   show();fit()
 }
 if(configOnly)return
 const update=()=>{$('mapExample').textContent=last?.[$('mapField').value]??'Run with tracking on to preview this field.'}
 $('mapField').onchange=update;update()
 $('applyMap').onclick=()=>{
   checkpoint();clear()
   b.bindings.push({from,field:$('mapField').value,label:$('mapLabel').value.trim()})
   show(b.id);toast('Connection updated')
 }
}

// After a block, or on the connection to dest.
function insertStep(n,dest){
 const choices=['agent','decision','approval','function','action']
 if(!dest&&!graph.nodes.some(m=>m.type==='output')&&n.type!=='input')choices.push('output')
 const next=dest?[dest]:createWorkflow(graph).children(n)
 const split=!dest&&(next.length>1||n.type==='decision')
 dialog(split?'Add a branch':'Add next step','<p>'+esc(split?'Connect a new branch from '+n.name:next.length?'Insert between '+n.name+' and '+next[0].name:'Continue from '+n.name)+'</p>'+choices.map(k=>'<button class="choice" data-insert="'+k+'">'+badge(k)+'<span>'+types[k][0]+'</span></button>').join(''))
 $('modal').querySelectorAll('[data-insert]').forEach(b=>b.onclick=()=>{
   const type=b.dataset.insert
   const m=make(type,dest?(n.x+dest.x)/2:n.x+280,dest?(n.y+dest.y)/2:n.y)
   if(type==='agent')applyDefaults(m)
   $('modal').close()
   checkpoint()
   graph.nodes.push(m)
   if(dest){
     putBetween(n,m,dest)
     show(m.id);arrange(false)
     return
   }
   if(next.length===1&&!split){
     const dest=next[0]
     const edge=graph.edges.find(e=>e[0]===n.id&&e[1]===dest.id)
     edge[0]=m.id
     if(dest.bindings)dest.bindings=dest.bindings.filter(r=>r.from!==n.id)
   }
   graph.edges.push([n.id,m.id])
   show(m.id);arrange(false)
 })
}
// A new agent starts on the model new agents use everywhere: the default, one installed here, or the newest of a key.
function applyDefaults(n){
 const model=startingModel()
 if(model!==models[0])n.model=model
 if(workspace.defaultOptions?.model===n.model)Object.assign(n,workspace.defaultOptions)
}
function isRecipe(n){return n.type==='function'||n.type==='tool'&&n.value==='Custom tool'}
function blockData(n){
 const result={}
 for(const key of ['type','name','value','description','guide','steps','mcpName','focus','table','combineLimits'])if(n[key]!==undefined)result[key]=structuredClone(n[key])
 return result
}
function reviseBlock(saved,item){
 const version=saved.version||1
 dialog('Update '+esc(item.name)+'?','<p>Save as version '+(version+1)+' or as a separate copy.</p><button id="forkBlock" class="outline full">Save as a separate copy</button>','Save version '+(version+1),()=>{
   const previous=[...(saved.previous||[]),{version,data:blockData(saved)}].slice(-9)
   workspace.blocks[workspace.blocks.indexOf(saved)]={...item,version:version+1,previous}
   save();library();toast('Updated '+item.name)
 })
 $('forkBlock').onclick=()=>{
   let i=2
   while(workspace.blocks.some(b=>b.name===item.name+' '+i))i++
   workspace.blocks.push({...item,name:item.name+' '+i,version:1})
   save();library();$('modal').close()
 }
}
function manageBlock(b,i){
 const versions=[{version:b.version||1,data:blockData(b)},...[...(b.previous||[])].reverse()]
 dialog('Manage saved block',field('blockName','Name',b.name)+'<p>Placed blocks keep their own settings. Choose a version to inspect or place a copy.</p><label class="field">Version<select id="blockVersion">'+versions.map((v,j)=>'<option value="'+j+'">v'+v.version+(j===0?' · Latest':'')+'</option>').join('')+'</select></label><p id="needsBlock"></p><pre id="blockPreview"></pre><button id="placeBlock" class="outline full">Add this version to canvas</button><button id="forgetBlock" class="danger">Remove all versions from My blocks</button>','Rename',()=>{
   const name=$('modal').querySelector('[data-key=blockName]').value.trim()
   if(!name||workspace.blocks.some(t=>t!==b&&t.name===name)){toast('Choose a unique name');return false}
   b.name=name;save();library()
 })
 const current=()=>versions[Number($('blockVersion').value)].data
 const display=()=>{
   const block=current()
   $('needsBlock').textContent=block.value==='Plugin'?pluginLabel(block):block.value==='Markdown instructions'?'Requires an agent with a model. Review all instructions before use.':block.mcpName?'Requires approved MCP tool '+block.mcpName:block.type==='tool'&&!isRecipe(block)&&!['Case check','Table lookup','CSV profile'].includes(block.value)&&!toolCatalog[block.value]?.offline?'Requires an online service.':'Runs locally.'
   $('blockPreview').textContent=block.guide||block.table||JSON.stringify(block.steps||block.value,null,2)
 }
 $('blockVersion').onchange=display;display()
 $('placeBlock').onclick=()=>{const data=blockData(current());data.name=b.name;$('modal').close();add(data.type,null,null,null,data)}
 $('forgetBlock').onclick=e=>{
   if(!e.target.dataset.confirm){e.target.dataset.confirm='1';e.target.textContent='Confirm removal of all versions';return}
   workspace.blocks.splice(i,1);save();library();$('modal').close()
 }
}
function saveBlock(n){
 try{
   if(!['skill','function','tool','knowledge'].includes(n.type)||!n.name?.trim())throw Error('Name your block first.')
   if(n.type==='knowledge'&&!n.value.trim())throw Error('Add notes before saving this knowledge base.')
   if(isRecipe(n))createWorkflow(graph).validateSteps(n.steps)
   if(n.value==='Markdown instructions'&&!n.guide?.trim())throw Error('Write instructions or import a skill file first.')
   if(n.value==='MCP tool'&&!n.mcpName)throw Error('Choose an approved MCP tool first.')
   const list=workspace.blocks??=[]
   const item=blockData(n)
   const same=list.find(b=>b.name===item.name&&b.type===item.type)
   if(same){queueMicrotask(()=>reviseBlock(same,item));return}
   let i=2
   while(list.some(b=>b.name===item.name))item.name=n.name+' '+i++
   list.push({...item,version:1,used:Date.now()});save();$('filter').value='';library()
   toast('Saved '+item.name+' to My blocks')
 }catch(e){toast(e.message)}
}
function addSaved(i,p){
 const source=workspace.blocks?.[i]
 if(!source||!['tool','skill','function','knowledge'].includes(source.type))return
 source.used=Date.now();persistProjects()
 add(source.type,p,null,null,blockData(source))
}
// My blocks in the side panel: the pinned ones, then the ones used last. A search finds all of them; the Library lists all.
const sideBlocks=6
function renderSaved(q){
 const list=$('items')
 const all=(workspace.blocks||[]).map((b,i)=>[i,b]).filter(([,b])=>['function','tool','skill','knowledge'].includes(b.type))
 const found=q.trim()?all.filter(([,b])=>String(b.name).toLowerCase().includes(q.trim())):[...all].sort(([i,a],[j,b])=>(b.pinned===true)-(a.pinned===true)||(b.used||0)-(a.used||0)||j-i).filter(([,b],n)=>b.pinned===true||n<sideBlocks)
 for(const [i,b] of found){
   let group=$('myBlocks')
   if(!group){const category=document.createElement('div');category.className='category';category.innerHTML='<button class="group">My blocks'+icon('ChevronDown',15)+'</button><div id="myBlocks"></div>';list.prepend(category);group=$('myBlocks')}
   const row=document.createElement('div')
   row.className='savedBlock'
   row.innerHTML='<button draggable="true" title="'+esc(b.name)+'">'+badge(b.type)+'<span>'+esc(b.name)+(b.version>1?' · v'+b.version:'')+'</span>'+(b.pinned===true?'<span class="pinned" title="Pinned">'+icon('Pin',13)+'</span>':'')+'</button><button title="Manage block" aria-label="Manage '+esc(b.name)+'">'+icon('SlidersHorizontal',15)+'</button>'
   row.firstChild.onclick=()=>addSaved(i)
   row.firstChild.ondragstart=e=>e.dataTransfer.setData('text/plain','saved:'+i)
   row.lastChild.onclick=()=>manageBlock(b,i)
   group.append(row)
 }
 if($('myBlocks')&&found.length<all.length&&!q.trim()){
   const more=document.createElement('button')
   more.className='savedMore';more.textContent='All my blocks ({})…'.replace('{}',all.length)
   more.onclick=()=>openLibrary('mine')
   $('myBlocks').append(more)
 }
 if($('myBlocks'))list.querySelector(':scope > p')?.remove()
}
function usesCode(project){
 return project.nodes.some(n=>isRecipe(n)&&Array.isArray(n.steps)&&n.steps.some(s=>s.op==='Python'||s.op==='JavaScript'))
}
async function codeService(data,signal){
 const res=await fetch('/functions',{method:'POST',headers:studioHeaders(),body:JSON.stringify(data),signal})
 const value=await res.json()
 if(!res.ok)throw Error(value.error||'Studio could not run this code.')
 return value
}
async function runScript(op,source,input,signal){
 return (await codeService({op,source,input},signal)).output
}
function recipeEditor(type,point,n){
 const engine=createWorkflow(graph)
 const steps=structuredClone(n?.steps||[{op:'Trim'}])
 const label=type==='function'?'code step':'tool'
 dialog((n?'Edit ':'Create ')+label,'<div id="recipe"><p>'+(type==='function'?'Changes the text passing between blocks, such as trimming it or formatting JSON.':'Attach this tool to an agent. It uses the incoming text or the query chosen by the agent.')+' Each step uses the previous result.</p><label class="field">Name<input id="recipeName" maxlength="60" value="'+esc(n?.name||'')+'" placeholder="e.g. Format invoice number"></label><div id="operations"></div><button id="appendOp" class="outline">'+icon('Plus',15)+'Add step</button><div id="codeSetup" hidden><p>Desktop WebAssembly · Get the current value from <code>text</code>. Print the result with <code>print(...)</code>. No packages, network or shared folders. 3 seconds and 64 MiB guest memory per step.</p><button id="prepareCode" class="outline">Install runtimes from GitHub</button><button id="tryCode" class="primary">Run preview</button><p role="status" id="codeState"></p></div><div class="recipePreview"><label class="field">Test input<textarea rows="3" id="recipeInput">  INV-103  </textarea></label><label class="field">Output<textarea rows="3" readonly id="recipeOutput"></textarea></label></div><label class="check"><input type="checkbox" id="storeRecipe" '+(n?'':'checked')+'> Save a copy in My blocks</label><p id="recipeError" class="danger" role="alert"></p></div>',n?'Apply changes':'Add to canvas',()=>{
   const name=$('recipeName').value.trim()
   try{
     if(!name)throw Error('Enter a name for this '+label+'.')
     engine.validateSteps(steps)
     const data={name,type,steps,value:type==='tool'?'Custom tool':steps.map(t=>t.op).join(' → ')}
     if(n){checkpoint();Object.assign(n,data);show(n.id)}
     else add(type,point,null,null,data)
     if($('storeRecipe').checked)saveBlock(data)
   }catch(e){$('recipeError').textContent=e.message;return false}
 })
 const codeSetup=$('codeSetup'),tryCode=$('tryCode'),prepareCode=$('prepareCode'),codeState=$('codeState')
 const cancel=new AbortController()
 $('modal').addEventListener('close',()=>cancel.abort(),{once:true})
 let checkId=0,previewId=0,runningPreview=false
 async function checkCode(action){
   const id=++checkId
   prepareCode.disabled=tryCode.disabled=true;codeState.textContent=action==='install'?'Downloading and verifying runtime files…':'Checking installation…'
   try{
     const data=await codeService({action},cancel.signal)
     if(id!==checkId)return
     prepareCode.hidden=data.ready;tryCode.disabled=!data.ready;codeState.textContent=data.ready?'Runtimes verified.':'Install once to run code on this computer.'
   }catch(e){if(id===checkId)codeState.textContent=e.message}
   finally{if(id===checkId)prepareCode.disabled=false}
 }
 prepareCode.onclick=()=>checkCode('install')
 tryCode.onclick=async()=>{
   const out=$('recipeOutput')
   const id=++previewId
   runningPreview=true
   tryCode.disabled=true;codeState.textContent='Running preview…'
   try{
     engine.validateSteps(steps)
     const value=await engine.runSteps(structuredClone(steps),$('recipeInput').value,null,{script:runScript,signal:cancel.signal})
     if(id!==previewId)return
     out.value=value;out.classList.remove('danger');codeState.textContent='Preview finished.'
   }catch(e){if(id!==previewId)return;out.value=e.message;out.classList.add('danger');codeState.textContent='Preview failed.'}
   finally{runningPreview=false;tryCode.disabled=false;if(id!==previewId)codeState.textContent="Steps or input changed. Run preview again."}
 }
 function preview(){
   previewId++
   if(!codeSetup.hidden&&!tryCode.disabled)codeState.textContent='Run preview to see your changes.'
   const out=$('recipeOutput')
   try{out.value=engine.applySteps(steps,$('recipeInput').value);out.classList.remove('danger')}
   catch(e){out.value=e.message;out.classList.add('danger')}
 }
 function drawSteps(){
   const root=$('operations')
   root.replaceChildren()
   codeSetup.hidden=!steps.some(s=>['JavaScript','Python'].includes(s.op))
   if(!codeSetup.hidden&&!runningPreview)checkCode('status')
   steps.forEach((s,i)=>{
     const line=document.createElement('div')
     line.className='opRow'
     const hint={'JSON field':'Path, e.g. invoice.total','Template':'Use {{input}} or {{original}}','Replace':'Find text','Round':'Decimal places','Add':'Number','Multiply':'Factor'}[s.op]
     line.innerHTML='<b>'+(i+1)+'</b><select aria-label="Operation '+(i+1)+'">'+engine.operations.filter(op=>!['JavaScript','Python'].includes(op)||desktopPublishing()||op===s.op).map(op=>'<option '+(op===s.op?'selected':'')+'>'+op+'</option>').join('')+'</select><div class="opArgs">'+(hint?'<input aria-label="'+hint+'" placeholder="'+hint+'" value="'+esc(s.a)+'">':'')+(s.op==='Replace'?'<input placeholder="Replace with" aria-label="Replace with" value="'+esc(s.b)+'">':'')+'</div><button title="Move up" '+(!i?'disabled':'')+'>↑</button><button title="Remove step" '+(steps.length===1?'disabled':'')+'>×</button>'
     if(['JavaScript','Python'].includes(s.op)){
       const code=document.createElement('textarea')
       code.setAttribute('aria-label',s.op+' code');code.maxLength=4000;code.rows=5;code.spellcheck=false;code.value=s.a||''
       code.oninput=()=>{s.a=code.value;preview()}
       line.querySelector('.opArgs').append(code)
       codeArea(code,s.op)
     }
     line.querySelector('select').onchange=e=>{
       const op=e.target.value
       steps[i]={op,a:op==='Python'?'print(text.strip())':op==='JavaScript'?'print(text.trim())':''}
       drawSteps()
     }
     line.querySelectorAll('input').forEach((el,j)=>el.oninput=()=>{s[j?'b':'a']=el.value;preview()})
     line.querySelector('button').onclick=()=>{steps.splice(i-1,0,...steps.splice(i,1));drawSteps()}
     line.lastChild.onclick=()=>{steps.splice(i,1);drawSteps()}
     root.append(line)
   })
   $('appendOp').disabled=steps.length>=16
   preview()
 }
 $('appendOp').onclick=()=>{steps.push({op:'Template',a:'{{input}}'});drawSteps()}
 $('recipeInput').oninput=preview
 drawSteps()
 $('recipeName').focus()
}

// Repeat for each item and If it fails, for agents and function steps (repeated in engine.js).
function repeatFields(n,bare){
 const tries=Number(n.retries)||0,carry=n.onError==='Continue'
 const state=n.each||tries||carry?'On':'Optional'
 return (bare?'<div class="repeatSettings">':'<details class="repeatSettings"'+(n.each||tries||carry?' open':'')+'><summary>Repeat and failures <span>'+state+'</span></summary>')+
 '<label class="check"><input type="checkbox" id="eachToggle" '+(n.each?'checked':'')+'><span><b>Repeat for each item</b><small>Runs this step once for each line of its input, or each element of a JSON list. The answers come back together, and as a list in the items field.</small></span></label>'+
 (n.each?'<div class="row"><label class="field">Most items<input type="number" min="1" max="500" data-repeat="eachLimit" value="'+esc(n.eachLimit||50)+'"></label><label class="field">At the same time<input type="number" min="1" max="10" data-repeat="eachParallel" value="'+esc(n.eachParallel||3)+'"></label></div>':'')+
 '<label class="field">If it fails, try again<select data-repeat="retries">'+[0,1,2,3].map(v=>'<option value="'+v+'"'+(tries===v?' selected':'')+'>'+['No','Once','Twice','Three times'][v]+'</option>').join('')+'</select></label>'+
 '<label class="field">If it still fails<select data-repeat="onError"><option value="Stop">Stop the run</option><option value="Continue"'+(carry?' selected':'')+'>Continue with the error</option></select><small>'+
 (carry?'The step answers with the error and sets the fields failed and error. A Decision can route on failed.':'The run stops and shows the error.')+'</small></label>'+(bare?'</div>':'</details>')
}
function bindRepeat(n,p){
 if($('eachToggle'))$('eachToggle').onchange=e=>{
   checkpoint()
   if(e.target.checked)n.each=true;else{delete n.each;delete n.eachLimit;delete n.eachParallel}
   save();show(n.id)
 }
 const plain={eachLimit:'50',eachParallel:'3',retries:'0',onError:'Stop'}
 p.querySelectorAll('[data-repeat]').forEach(el=>el.onchange=()=>{
   const key=el.dataset.repeat,v=el.value.trim()
   checkpoint()
   if(!v||v===plain[key])delete n[key];else n[key]=key==='onError'?v:Number(v)
   save();show(n.id)
 })
}
function concealed(n){
 return $('compactView').getAttribute('aria-pressed')==='true'&&mode==='edit'&&config(n)&&n.id!==selected&&graph.edges.some(([id])=>id===n.id)
}
// Whether an agent can change things: tools that write, or working autonomously with a shell or browser.
const acting=(n,links=attached(n.id))=>n.toolMode==='Autonomous'&&modelFor(n)!==models[0]||links.some(t=>t.type==='tool'&&studioSecurity().approvalNeeded(t))
const approvalHelp={'Ask for approval':'The person chatting allows each action that changes something.',
 'Approve for me':'A reviewer model allows what the request clearly asks for and asks about the rest.',
 'Full access':'Everything runs without asking, also in scheduled and webhook runs.'}
function resourcePanel(n){
 const links=attached(n.id)
 const canAct=modelFor(n)!==models[0]&&!['Supervisor','Report'].includes(n.behavior)&&n.output!=='JSON'
 const label={knowledge:'Knowledge',tool:'Tools',skill:'Skills',memory:'Memory'}
 return '<section class="agentResources"><div><h3>Resources</h3><button id="browseResources">All resources</button></div>'+
 (canAct||acting(n,links)?'<div class="autonomyBox">':'')+(canAct?'<label class="check autonomy"><input type="checkbox" id="autonomyToggle" '+(n.toolMode==='Autonomous'?'checked':'')+'><span><b>Work autonomously</b><small>Let the agent plan and choose tools.</small></span></label>':'')+autonomyExtras(n,links,canAct)+(canAct||acting(n,links)?'</div>':'')+
 Object.entries(label).map(([type,name])=>{
   const items=links.filter(m=>m.type===type)
   return '<div class="resourceLine">'+badge(type)+'<b>'+name+'</b><span>'+items.length+'</span>'+
   (type==='memory'&&items.length?'':'<button data-create="'+type+'" aria-label="Add '+name+'">+ Add</button>')+'</div>'+
   items.map(m=>'<div class="resourceLine attachedRow"><button data-ref="'+m.id+'">'+esc(m.name)+'</button><button data-detach="'+m.id+'" title="Disconnect from this agent" aria-label="Disconnect '+esc(m.name)+'">'+icon('X',14)+'</button></div>').join('')
 }).join('')+'</section>'
}
// Under Work autonomously: its capabilities, and the approvals for anything that changes data.
function autonomyExtras(n,links,canAct){
 return (canAct&&n.toolMode==='Autonomous'?'<button id="editExtensions">'+icon('SlidersHorizontal',14)+'Capabilities, code and limits</button>':'')+
 (acting(n,links)?'<label class="field approvalField">Approvals<select id="approvalMode">'+createWorkflow.approvalModes.filter(m=>m!=='Approve for me'||modelFor(n)!==models[0]||n.approvals===m).map(m=>'<option'+((n.approvals||'Ask for approval')===m?' selected':'')+'>'+m+'</option>').join('')+'</select><small>'+approvalHelp[n.approvals||'Ask for approval']+'</small></label>'+(n.toolMode==='Autonomous'?'<label class="check planFirst"><input type="checkbox" id="planFirst"'+(n.planFirst?' checked':'')+'><span>Plan first<small>The person approves the agent\'s plan before it acts outside its workspace.</small></span></label>':'')+approvalRulesBox(n):'')
}
// Always allow and Never allow, one per line, beside the Approvals setting they refine.
function approvalRulesBox(n){
 const r=n.approvalRules||{},count=(r.allow?.length||0)+(r.deny?.length||0)
 return '<details class="approvalRules"'+(count?' open':'')+'><summary>Allow and block'+(count?'<span>'+count+'</span>':'')+'</summary>'+
   '<label class="field">Always allow<textarea id="allowRules" rows="2" placeholder="git status">'+esc((r.allow||[]).join('\n'))+'</textarea></label>'+
   '<label class="field">Never allow<textarea id="denyRules" rows="2" placeholder="git push">'+esc((r.deny||[]).join('\n'))+'</textarea></label>'+
   '<small>One per line: how a command starts, or a tool\'s name. Never allow also applies with Full access.</small></details>'
}
function bindResources(n,p){
 if($('editExtensions'))$('editExtensions').onclick=()=>extensionDialog(n)
 if($('approvalMode'))$('approvalMode').onchange=e=>{
   checkpoint()
   if(e.target.value==='Ask for approval')delete n.approvals;else n.approvals=e.target.value
   save();show(n.id)
 }
 if($('planFirst'))$('planFirst').onchange=e=>{checkpoint();if(e.target.checked)n.planFirst=true;else delete n.planFirst;save()}
 for(const id of ['allowRules','denyRules'])if($(id)){
   $(id).onfocus=()=>checkpoint()
   $(id).oninput=()=>{
     const lines=x=>$(x).value.split('\n').map(l=>l.trim()).filter(Boolean).slice(0,50).map(l=>l.slice(0,200))
     const rules={allow:lines('allowRules'),deny:lines('denyRules')}
     if(rules.allow.length||rules.deny.length)n.approvalRules=rules;else delete n.approvalRules
     save()
   }
 }
 if($('autonomyToggle'))$('autonomyToggle').onchange=e=>{
   checkpoint()
   n.toolMode=e.target.checked?'Autonomous':attached(n.id).some(t=>t.type==='tool')?'Automatic':undefined
   // An agent made autonomous for the first time starts with the usual capabilities.
   if(e.target.checked&&!n.extensions)n.extensions=autonomousDefaults()
   if(!n.toolMode)delete n.toolMode
   save();show(n.id)
 }
 $('browseResources').onclick=()=>resourceBrowser(n)
 p.querySelectorAll('[data-create]').forEach(b=>b.onclick=()=>add(b.dataset.create))
 p.querySelectorAll('[data-detach]').forEach(b=>b.onclick=()=>{
   const m=node(b.dataset.detach)
   checkpoint()
   graph.edges=graph.edges.filter(([a,z])=>a!==m.id||z!==n.id)
   show(n.id);fit();toast('Disconnected. The resource stays in this project.')
 })
}
function resourceBrowser(target){
 const agents=graph.nodes.filter(n=>n.type==='agent')
 dialog('Project resources','<div id="resourceHub"><label class="field">Add to<select id="resourceTarget"><option value="">No agent, just browse</option>'+
 agents.map(n=>'<option value="'+n.id+'" '+(target===n||!target&&agents.length===1?'selected':'')+'>'+esc(n.name)+'</option>').join('')+
 '</select></label><label class="field">Find a resource<input id="resourceSearch" placeholder="Name, tool or resource type"></label><div id="resourceResults"></div></div>')
 const root=$('resourceResults')
 function render(){
   root.replaceChildren()
   const agent=node($('resourceTarget').value)
   const q=$('resourceSearch').value.trim().toLowerCase()
   const linked=agent?attached(agent.id):[]
   function group(title,items,renderItem){
     const matched=items.filter(m=>[m.name,m.type,types[m.type][0],...(['tool','skill'].includes(m.type)?[m.value]:[])].join(' ').toLowerCase().includes(q))
     if(!matched.length)return
     const head=document.createElement('h3')
     head.textContent=title;root.append(head)
     matched.forEach(m=>{
       const row=document.createElement('div')
       row.className='resourceLine'
       row.innerHTML=badge(m.type)+'<b>'+esc(m.name)+'</b>'
       function action(label,fn){
         const b=document.createElement('button')
         b.textContent=label
         b.onclick=()=>{$('modal').close();fn()}
         row.append(b)
       }
       renderItem(m,action,row)
       root.append(row)
     })
   }
   function selectAgent(){
     if(agent&&folded(agent))expandGroup(agent)
     show(agent?.id)
   }
   group('In this project',graph.nodes.filter(config),(m,action,row)=>{
     const count=graph.edges.filter(([a])=>a===m.id).length
     const hint=document.createElement('small')
     hint.textContent=linked.includes(m)?'Connected':count?'Used by '+count:'Unused'
     row.append(hint)
     action('Edit',()=>{if(folded(m))expandGroup(folded(m).first);show(m.id);fit()})
     if(agent&&!linked.includes(m)&&!(m.type==='memory'&&linked.some(l=>l.type==='memory')))action('Connect',()=>{selectAgent();connect(m.id,agent.id);fit()})
   })
   group('My blocks · add a copy',(workspace.blocks||[]).filter(m=>['tool','function','skill','knowledge'].includes(m.type)),(m,action)=>{
     action(m.type==='function'?'Add step':agent?'Attach copy':'Add copy',()=>{selectAgent();addSaved(workspace.blocks.indexOf(m))})
   })
   group('New resources',['knowledge','tool','skill','memory'].map(type=>({type,name:types[type][0]})).filter(m=>m.type!=='memory'||!linked.some(l=>l.type==='memory')),(m,action)=>{
     action(agent?'+ Add':'Create',()=>{selectAgent();add(m.type)})
   })
   if(!root.children.length)root.textContent='No matches. Search by name or try Tools or Skills.'
 }
 $('resourceTarget').onchange=render
 $('resourceSearch').oninput=render
 render()
}
$('compactView').onclick=()=>{
 if(busy)return
 const b=$('compactView')
 const compact=b.getAttribute('aria-pressed')!=='true'
 b.setAttribute('aria-pressed',String(compact))
 if(mode==='edit'&&compact&&selected&&node(selected)&&config(node(selected)))show()
 draw();fit()
}
