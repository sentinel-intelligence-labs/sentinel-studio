function uniqueProjectName(base){
 const names=new Set([...workspace.projects,...workspace.closed].filter(p=>!p.placeholder).map(p=>p.name))
 let name=base
 for(let i=2;names.has(name);i++)name=base+' '+i
 return name
}
function blankProject(){
 newProject({...starter(true),name:uniqueProjectName('Untitled agent')})
}
function duplicateProject(){
 const copy=structuredClone(graph)
 copy.name=uniqueProjectName(graph.name+' copy')
 const ids=new Map(copy.nodes.map(n=>[n.id,crypto.randomUUID()]))
 for(const n of copy.nodes){
   n.id=ids.get(n.id)
   for(const b of n.bindings||[])b.from=ids.get(b.from)||b.from
   for(const r of n.rules||[])r.target=ids.get(r.target)||r.target
 }
 copy.edges=copy.edges.map(([a,b])=>[ids.get(a),ids.get(b)])
 newProject(copy)
}
function refreshCanvasActions(){
 const empty=!graph.nodes.length
 $('blankStart').hidden=!empty
 for(const id of ['layout','fit','findBlock','inspect','compactView'])$(id).disabled=empty
 const runButton=$('run')
 if(runButton.dataset.blank!==String(empty)){
   runButton.dataset.blank=String(empty)
   runButton.title=empty?'Describe a task':'Test the workflow, inspect runs and deploy it'
   runButton.innerHTML=icon(empty?'Plus':'Play',16)+'<span>'+(empty?'Create agent':'Test & deploy')+'</span>'
   runButton.onclick=()=>empty?describeBuild():run(undefined,'chat')
 }
 $('improveDesign').disabled=!graph.nodes.some(n=>n.type==='agent'&&n.model&&n.model!==models[0])
 $('improveDesign').hidden=$('improveDesign').disabled
 $('inspect').hidden=empty||!$('settings').hidden
 $('inspect').title=selected?'Show selected block settings':'Show first agent or block settings'
}
function configureNavigation(){
 setupSidebars()
 $('findBlock').innerHTML=icon('Search',18)
 $('findBlock').onclick=findBlock
 $('newTab').title='New blank tab'
 $('newTab').setAttribute('aria-label','New blank tab')
 $('improveDesign').innerHTML=icon('WandSparkles',18)
 $('improveDesign').onclick=()=>improveDesign()
 $('startAgent').onclick=()=>add('agent')
 $('startTemplate').onclick=templates
 $('startTask').onclick=()=>describeBuild()
 $('blankStart').onpointerdown=e=>e.stopPropagation()
 $('inspect').onclick=()=>show(node(selected)?.id||graph.nodes.find(n=>n.type==='agent')?.id||graph.nodes[0]?.id)
 $('blankStart').onwheel=e=>e.stopPropagation()
}

// Widths belong to this browser, independently of the shared workflow.
function setupSidebars(){
 const main=document.querySelector('main'),side=$('side'),library=$('library'),panel=$('panel')
 const narrow=matchMedia('(max-width:1000px)')
 const sync=[]
 function separator(side,pane,label,min,maxWidth){
   const right=side==='right',direction=()=>right?-1:1
   const key='studio-'+side+'-width',prop='--'+side+'-width'
   const bar=document.createElement('div')
   bar.id=side+'Resize';bar.className='paneResize';bar.tabIndex=0
   bar.setAttribute('role','separator')
   bar.setAttribute('aria-label','Resize '+label)
   bar.setAttribute('aria-controls',pane.id)
   bar.setAttribute('aria-orientation','vertical')
   bar.title='Drag or use arrow keys to resize '+label+'. Double-click or press Enter to reset.'
   main.append(bar)
   let dragStart
   const clamp=w=>Math.max(min,Math.min(maxWidth(),Math.round(w)))
   function update(){
     bar.setAttribute('aria-valuemin',min)
     bar.setAttribute('aria-valuemax',maxWidth())
     bar.setAttribute('aria-valuenow',pane.offsetWidth||min)
   }
   sync.push(update)
   function storeWidth(){
     try{
       const value=main.style.getPropertyValue(prop)
       if(value)localStorage.setItem(key,value)
       else localStorage.removeItem(key)
     }catch{}
   }
   try{
     const saved=localStorage.getItem(key)
     if(/^\d{3}px$/.test(saved))main.style.setProperty(prop,saved)
   }catch{}
   function change(w){
     const before=rect().width
     if(w==null)main.style.removeProperty(prop)
     else main.style.setProperty(prop,clamp(w)+'px')
     const delta=rect().width-before
     if(delta){
       if(manualView){view.x+=delta/2;transform()}
       else fit()
     }
     sync.forEach(fn=>fn())
   }
   bar.onpointerdown=e=>{
     if(e.button!==0||!e.isPrimary)return
     e.preventDefault()
     bar.setPointerCapture(e.pointerId)
     dragStart={x:e.clientX,width:pane.offsetWidth}
     bar.classList.add('resizing')
   }
   bar.onpointermove=e=>{
     if(dragStart&&bar.hasPointerCapture(e.pointerId))change(dragStart.width+direction()*(e.clientX-dragStart.x))
   }
   bar.onlostpointercapture=()=>{
     dragStart=null;bar.classList.remove('resizing');storeWidth()
   }
   bar.ondblclick=()=>{change();storeWidth()}
   bar.onkeydown=e=>{
     const step=e.shiftKey?64:16
     if(e.key==='Enter')change()
     else if(e.key==='Home')change(min)
     else if(e.key==='End')change(maxWidth())
     else if(['ArrowLeft','ArrowRight'].includes(e.key))change(pane.offsetWidth+direction()*(e.key==='ArrowLeft'?-step:step))
     else return
     e.preventDefault();e.stopPropagation();storeWidth()
   }
 }
 // The left column holds the components or, in their place, the selected block's settings.
 separator('left',side,'components and settings',220,()=>Math.min(560,Math.floor(innerWidth*.4)))
 separator('right',panel,'settings and test panel',300,()=>Math.max(300,Math.min(840,innerWidth-side.offsetWidth-350)))
 const update=()=>sync.forEach(fn=>fn())
 const observer=new ResizeObserver(update)
 for(const el of [panel,side,main])observer.observe(el)
 const refresh=()=>{
   if(narrow.matches&&!panel.hidden)library.hidden=true
   $('openLibrary').hidden=!library.hidden
 }
 narrow.onchange=()=>{
   library.hidden=narrow.matches
   refresh();fit()
 }
 new MutationObserver(refresh).observe(panel,{attributes:true,attributeFilter:['hidden']})
}

// The inline fields and expanded editor use the same undo and save handlers.
function expandTextFields(root){
 for(const area of root.querySelectorAll('label.field > textarea[data-key]')){
   const label=area.parentElement,title=label.firstChild.textContent.trim()
   const button=document.createElement('button')
   button.className='expandText';button.type='button'
   button.innerHTML=icon('Maximize',14)+'Expand'
   button.setAttribute('aria-label','Expand '+title)
   label.before(button)
   button.onclick=()=>{
     const start=area.selectionStart,end=area.selectionEnd
     // The larger editor saves as you type, like the field it opened from.
     dialog(esc(title),'<textarea id="expandedText" aria-label="'+esc(title)+'"></textarea>')
     const editor=$('expandedText')
     editor.oninput=()=>{
       if(!area.isConnected||area.value===editor.value)return
       area.value=editor.value
       area.dispatchEvent(new Event('input',{bubbles:true}))
     }
     $('modal').addEventListener('close',()=>{if(area.isConnected)area.dispatchEvent(new Event('change',{bubbles:true}))},{once:true})
     editor.value=area.value
     if(area.maxLength>=0)editor.maxLength=area.maxLength
     editor.focus();editor.setSelectionRange(start,end)
   }
 }
}

function focusBlock(n){
 if(!n)return zoom(1)
 const r=rect()
 const z=Math.min(1,(r.width-40)/width(n),(r.height-110)/height(n))
 manualView=true
 view={x:r.width/2-(n.x+width(n)/2)*z,y:r.height/2-(n.y+height(n)/2)*z,z:Math.max(.08,z)}
 transform()
}
function findBlock(){
 if(busy||!graph.nodes.length)return
 dialog('Find a block','<label class="search">'+icon('Search',16)+'<input id="blockSearch" type="search" aria-label="Find a block" placeholder="Name, type, role or model"></label><div id="blockMatches"></div>')
 const input=$('blockSearch'),list=$('blockMatches')
 const render=()=>{
   const terms=input.value.trim().toLowerCase().split(/\s+/)
   list.replaceChildren()
   for(const n of graph.nodes){
     const detail=[types[n.type][0],n.role,n.model&&modelLabel(n.model),n.type==='tool'&&n.value].filter(Boolean).join(' / ')
     const text=(n.name+' '+detail).toLowerCase()
     if(!terms.every(term=>text.includes(term)))continue
     const row=document.createElement('button')
     row.innerHTML=badge(n.type)+'<span>'+esc(n.name)+'<small>'+esc(detail)+'</small></span>'
     row.onclick=()=>{
       $('modal').close()
       show(n.id,innerWidth>720)
       if(folded(n)){expandGroup(n);if(innerWidth<=720)show(n.id,false)}
       focusBlock(n)
     }
     list.append(row)
   }
   if(!list.children.length)list.innerHTML='<p>No matching blocks in this workflow.</p>'
   list.scrollTop=0
 }
 input.oninput=render
 input.onkeydown=e=>{
   if(e.isComposing)return
   if(e.key==='Enter'){e.preventDefault();list.querySelector('button')?.click()}
   if(e.key==='ArrowDown'){e.preventDefault();list.querySelector('button')?.focus()}
 }
 list.onkeydown=e=>{
   if(!['ArrowUp','ArrowDown'].includes(e.key))return
   e.preventDefault()
   const next=e.key==='ArrowDown'?e.target.nextElementSibling:e.target.previousElementSibling||input
   next?.focus()
 }
 render();input.focus()
}
