// The Code view: the open project as YAML beside the canvas (web/runtime/project-code.js). When the code is valid, typing
// updates the canvas; changes on the canvas rewrite the code while you are not typing in it. The editor (CodeMirror 5)
// and the YAML reader load the first time the view opens.
let codeEditor,codeKeysMap=new Map(),codeFor,codeTimer,codeRefreshTimer,codeBurst=false,codeLoading,codeMarked
const codeDefaults=t=>({name:types[t]?.[0],...structuredClone(defaults[t]||{})})
function loadCodeEditor(){
 return codeLoading??=new Promise((ok,fail)=>{
   const css=document.createElement('link');css.rel='stylesheet';css.href='vendor/codemirror/codemirror.css';document.head.append(css)
   const files=['vendor/js-yaml.min.js','vendor/codemirror/codemirror.js','vendor/codemirror/yaml.js','vendor/codemirror/javascript.js','vendor/codemirror/python.js']
   const next=i=>{
     if(i===files.length)return ok()
     const s=document.createElement('script');s.src=files[i]
     s.onload=()=>next(i+1);s.onerror=()=>{codeLoading=undefined;fail(Error('Could not load the code editor. Reload Studio.'))}
     document.head.append(s)
   }
   next(0)
 })
}
// Steps written in code have no place on the canvas yet: put each beside the step it takes input from.
function placeSteps(project){
 const placed=project.nodes.filter(n=>Number.isFinite(n.x)&&Number.isFinite(n.y))
 let below=placed.length?Math.max(...placed.map(n=>n.y))+160:0
 for(const n of project.nodes){
   if(Number.isFinite(n.x)&&Number.isFinite(n.y))continue
   const sources=project.edges.filter(([,b])=>b===n.id).map(([a])=>project.nodes.find(m=>m.id===a)).filter(m=>Number.isFinite(m?.x))
   const taken=m=>project.nodes.some(o=>o!==n&&Number.isFinite(o.x)&&Math.abs(o.x-m.x)<120&&Math.abs(o.y-m.y)<80)
   if(sources.length){
     const spot={x:Math.max(...sources.map(m=>m.x))+300,y:sources[0].y}
     while(taken(spot))spot.y+=110
     Object.assign(n,spot)
   }else{n.x=placed.length?Math.min(...placed.map(m=>m.x)):0;n.y=below;below+=110}
 }
 return project
}
function markCode(error,note){
 if(!codeEditor)return
 if(codeMarked!=null){codeEditor.removeLineClass(codeMarked,'background','codeErrorLine');codeMarked=null}
 const status=$('codeStatus')
 status.textContent=error?error.message:note||'In step with the canvas'
 status.classList.toggle('error',!!error)
 if(error?.line&&error.line<=codeEditor.lineCount()){codeMarked=error.line-1;codeEditor.addLineClass(codeMarked,'background','codeErrorLine')}
}
function refreshCode(force){
 if(!codeEditor||$('codePane').hidden)return
 if(codeFor!==graph.id){codeKeysMap=new Map();codeFor=graph.id;force=true}
 if(!force&&codeEditor.hasFocus())return
 const {text,keys}=projectToCode(graph,{defaults:codeDefaults,keys:codeKeysMap})
 codeKeysMap=keys
 if(text!==codeEditor.getValue()){
   const scroll=codeEditor.getScrollInfo()
   codeEditor.setValue(text);codeEditor.clearHistory();codeEditor.scrollTo(scroll.left,scroll.top)
 }
 markCode()
}
// Canvas changes reach the code a moment later, so dragging a block does not rewrite it on every frame.
function scheduleCodeRefresh(){
 if(!codeEditor||$('codePane').hidden)return
 clearTimeout(codeRefreshTimer);codeRefreshTimer=setTimeout(()=>refreshCode(),150)
}
function applyCode(){
 if(busy){markCode(Error('Wait for the run to finish, then edit again.'));return}
 let result,next
 try{
   result=codeToProject(codeEditor.getValue(),graph,{defaults:codeDefaults,keys:codeKeysMap})
   next=placeSteps(result.project)
   checkProjectShape(next)
 }catch(e){markCode(e);return}
 const plain=p=>JSON.stringify({...p,nodes:p.nodes.map(({x,y,...n})=>n)})
 codeKeysMap=result.keys
 if(plain(next)===plain(graph)){markCode();return}
 // One undo step for each stretch of typing.
 if(!codeBurst){checkpoint();codeBurst=true}
 graph=next
 save();show(node(selected)?.id,false)
 let warning
 try{deploymentSpec(withLibrary(graph))}catch(e){warning='Applied. To run it: '+e.message}
 markCode(undefined,warning||'Applied to the canvas')
}
async function toggleCode(open=$('codePane').hidden){
 const pane=$('codePane')
 // Code and the run panel share the right side: opening one closes the other.
 if(open)closeRun()
 pane.hidden=!open
 $('codeView').setAttribute('aria-pressed',String(open))
 fit()
 if(!open)return
 if(!codeEditor){
   $('codeStatus').textContent='Loading the editor…'
   try{await loadCodeEditor()}catch(e){$('codeStatus').textContent=e.message;return}
   codeEditor=CodeMirror($('codeHost'),{mode:'yaml',lineNumbers:true,lineWrapping:true,tabSize:2,indentUnit:2,
     extraKeys:{Tab:cm=>cm.somethingSelected()?cm.indentSelection('add'):cm.replaceSelection('  '),'Shift-Tab':cm=>cm.indentSelection('subtract')}})
   codeEditor.on('change',(cm,change)=>{
     if(change.origin==='setValue')return
     $('codeStatus').textContent='Editing…';$('codeStatus').classList.remove('error')
     clearTimeout(codeTimer);codeTimer=setTimeout(applyCode,400)
   })
   codeEditor.on('blur',()=>{codeBurst=false;if(!$('codeStatus').classList.contains('error'))scheduleCodeRefresh()})
 }
 refreshCode(true)
 codeEditor.refresh()
}
// Upgrades a code textarea to the code editor: line numbers, highlighting and indentation. The textarea keeps the value
// and still fires input events, so the handlers already on it keep working.
function codeArea(area,language){
 loadCodeEditor().then(()=>{
   if(!area.isConnected||area.dataset.editor)return
   area.dataset.editor='true'
   const indent=language==='Python'?'    ':'  ',max=area.maxLength>0?area.maxLength:Infinity
   const cm=CodeMirror.fromTextArea(area,{mode:language==='Python'?'python':'javascript',lineNumbers:true,indentUnit:indent.length,tabSize:indent.length,viewportMargin:Infinity,
     extraKeys:{Tab:c=>c.somethingSelected()?c.indentSelection('add'):c.replaceSelection(indent),'Shift-Tab':c=>c.indentSelection('subtract')}})
   cm.getWrapperElement().classList.add('inlineCode')
   cm.getWrapperElement().setAttribute('aria-label',area.getAttribute('aria-label')||'Code')
   cm.on('beforeChange',(c,change)=>{
     if(change.origin==='setValue'||!change.update)return
     if(c.getValue().length-c.getRange(change.from,change.to).length+change.text.join('\n').length>max)change.cancel()
   })
   cm.on('change',()=>{cm.save();area.dispatchEvent(new Event('input'))})
 }).catch(()=>{})
}
function codeFileName(ext){return (graph.name||'workflow').replace(/[^\w.-]+/g,'-').replace(/^-+|-+$/g,'')+'.studio.'+ext}
$('codeView').innerHTML=icon('Braces',16)+'Code'
$('codeView').onclick=()=>toggleCode()
$('codeClose').innerHTML=icon('X',16)
$('codeClose').onclick=()=>toggleCode(false)
$('codeCopy').onclick=async()=>{try{await navigator.clipboard.writeText(codeEditor.getValue());toast('Code copied')}catch{toast('Copy is unavailable here. Select the text and copy it.')}}
$('codeDownload').onclick=()=>download(codeFileName('yaml'),codeEditor.getValue())
// Keep the code in step with everything that redraws or saves the canvas: edits, undo, tabs and imports.
{
 const drawCanvas=draw,saveProject=save
 draw=function(...args){const out=drawCanvas.apply(this,args);scheduleCodeRefresh();return out}
 save=function(...args){const out=saveProject.apply(this,args);scheduleCodeRefresh();return out}
}
