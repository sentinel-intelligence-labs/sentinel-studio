// Templates. Built-in ones are JSON files in web/templates (listed in its index.json); ones people save or
// import are JSON files in the templates folder of the Studio data folder. See web/templates/README.md.
// A template holds either an agent recipe ("agent") or a whole project exported from Studio ("project").
//   agent.tools      built-in tool names, connected to the agent; the model chooses when to use them
//   agent.notes      a knowledge block with sample content the user replaces with their own
//   agent.fields     structured output, one "name (text|list|number|yes/no): description" per line
//   agent.hideEvidence  leave tool results out of the answer, for drafts people send on
//   agent.tests      test cases for Test → Run tests; match is Contains, Excludes, Equals, In order or Valid JSON
let builtinTemplates
const userTemplatesHere=()=>!teamSession&&location.protocol==='http:'
async function templateCatalog(){
 if(!builtinTemplates){
   try{
     const index=await (await fetch('templates/index.json')).json()
     builtinTemplates=(await Promise.all(index.templates.map(f=>fetch('templates/'+f).then(r=>r.json()).then(t=>({...t,file:f}),()=>null)))).filter(Boolean)
   }catch{builtinTemplates=[]}
 }
 let mine=[]
 if(userTemplatesHere())try{mine=(await userTemplates('list')).templates||[]}catch{}
 return {builtin:builtinTemplates,mine}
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
function templateCards(list,kind){
 const known=k=>typeof icons!=='undefined'&&Object.hasOwn(icons,k)?k:'LayoutTemplate'
 return '<div class="enterpriseGrid">'+list.map((t,i)=>'<div class="templateCard"><button class="enterpriseCard" data-template="'+kind+':'+i+'"><span>'+icon(known(t.icon),17)+esc(t.category||'Template')+'</span><strong>'+esc(t.name)+'</strong><small>'+esc(t.description||'')+'</small><b>'+esc(t.agent?(t.agent.tools||[]).concat(t.agent.notes?[t.agent.notes.name]:[]).join(' · ')||(t.agent.fields?'Structured fields':'Writing'):(t.project.nodes.filter(n=>n.type==='agent').length+' agent'+(t.project.nodes.filter(n=>n.type==='agent').length===1?'':'s')))+'</b></button>'+
   (kind==='mine'?'<button class="templateDelete iconOnly" data-delete-template="'+esc(t.file)+'" title="Delete '+esc(t.name)+'" aria-label="Delete '+esc(t.name)+'">'+icon('Trash2',14)+'</button>':'')+'</div>').join('')+'</div>'
}
