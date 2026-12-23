// Tab state stays in the page. Only project definitions and preferences are persisted.
let messages=[],historyTurns=new Map(),traces=[],controller
const sessions=workspace.projects.map(()=>({}))
const session=()=>sessions[workspace.index]
function renderTabs(){
 const tabs=$('tabs'),previous=tabs.scrollLeft
 tabs.innerHTML=workspace.projects.map((g,i)=>`<div class="tab ${workspace.index===i?'current':''}"><button title="${esc(g.name)}">${icon('Workflow',15)}<span>${esc(g.name)}</span></button><button title="Close tab">${icon('X',13)}</button></div>`).join('')
 Array.from(tabs.children).forEach((el,i)=>{
   el.firstChild.onclick=()=>{if(i!==workspace.index)activate(i)}
   el.firstChild.title=workspace.projects[i].name+' · Double-click to rename'
   el.firstChild.setAttribute('aria-current',i===workspace.index?'page':'false')
   el.firstChild.ondblclick=rename
   el.lastChild.setAttribute('aria-label','Close '+workspace.projects[i].name+' tab')
   el.lastChild.onclick=()=>closeTab(i)
 })
 tabs.scrollLeft=previous
 $('viewMode').innerHTML=icon('SlidersHorizontal',16)+(simpleView()?'Simple view':'Advanced view')
 document.body.classList.toggle('simpleView',simpleView())
 document.title=graph.name+' · Sentinel Studio'
}
function stash(){
 Object.assign(session(),{undo,redo,messages,historyTurns,traces,compact:$('compactView').getAttribute('aria-pressed')==='true'})
}
function activate(index,remember=true){
 if(busy)return
 $('home').hidden=true
 if(remember)stash()
 workspace.index=index
 graph=workspace.projects[index]
 const s=session()
 undo=s.undo||[];redo=s.redo||[];messages=s.messages||[];historyTurns=s.historyTurns||new Map();traces=s.traces||[]
 $('filter').value='';library()
 $('compactView').setAttribute('aria-pressed',String(!!s.compact))
 drag=null;tool(false)
 if(mobile())$('library').hidden=true
 closeRun()
 show(mobile()?undefined:graph.nodes.find(n=>n.type==='agent')?.id,false);fit()
 $('tabs').children[index].scrollIntoView({block:'nearest',inline:'nearest'})
}
// Agents from Flowise exports or OpenAI Agent Builder code (web/runtime/importers.js), one project per flow.
function importForeign(){
 if(busy)return
 let fileName
 dialog('Import from another builder','<p>Bring agents over from <b>Flowise</b>: the JSON from Export in a flow, or from Settings → Export for all flows. Or from <b>OpenAI Agent Builder</b>: the Agents SDK code from Code → Agents SDK, in Python or TypeScript.</p><p>Prompts, models, tools, memory, decisions and review steps come across. What Studio does differently is listed in a note on the canvas. Keys are never in these files: add them in Keys &amp; connections.</p>'+
   '<label class="field">File<input type="file" id="foreignFile" accept=".json,.py,.ts,.js,.txt"></label><label class="field">Or paste it here<textarea id="foreignText" rows="8" spellcheck="false"></textarea></label><p id="foreignError" role="alert"></p>','Import',()=>{
   try{
     const results=importWorkflow($('foreignText').value,fileName)
     const ready=workspace.defaultModel&&cloudModel(workspace.defaultModel)&&hasKey(provider(workspace.defaultModel))
     const model=ready?workspace.defaultModel:teamSession?(workspace.defaultModel||'gpt-4.1-mini'):preferredDeviceModel()
     for(const {project} of results){
       project.nodes=project.nodes.map(n=>({...make(n.type,0,0),...n,...(n.type==='agent'&&!n.model?{model}:{})}))
       newProject(project);arrange(false);fit()
     }
     const notes=results.reduce((k,r)=>k+r.notes.length,0)
     toast('Imported '+(results.length>1?results.length+' projects':results[0].project.name)+(notes?' · '+notes+' item'+(notes>1?'s':'')+' to check in Import notes':''))
   }catch(err){$('foreignError').textContent=err.message;return false}
 })
 $('foreignFile').onchange=async()=>{
   const file=$('foreignFile').files[0]
   if(!file)return
   if(file.size>20e6){$('foreignError').textContent='Choose a file under 20 MB.';return}
   fileName=file.name.replace(/\.[^.]+$/,'')
   $('foreignText').value=await file.text();$('foreignError').textContent=''
 }
}
function newProject(g){
 if(busy)return
 if(!workspace.projects.includes(g)&&g.name)g.name=uniqueProjectName(g.name)
 if(typeof g.id!=='string'||[...workspace.projects,...workspace.closed].some(p=>p!==g&&p.id===g.id))g.id=crypto.randomUUID()
 if(graph.placeholder||(!graph.nodes.length&&g.nodes.length&&/^Untitled agent( \d+)?$/.test(graph.name)&&Object.keys(graph).every(k=>['name','nodes','edges'].includes(k))&&!undo.length)){workspace.projects[workspace.index]=g;sessions[workspace.index]={};activate(workspace.index,false);return}
 workspace.projects.push(g);sessions.push({})
 activate(sessions.length-1)
}
function closeTab(i){
 const active=workspace.index
 stash()
 workspace.closed.unshift(workspace.projects.splice(i,1)[0]);sessions.splice(i,1)
 if(!sessions.length){workspace.projects.push(emptyTab());sessions.push({})}
 if(i!==active){workspace.index=active-Number(i<active);save();return}
 activate(Math.min(sessions.length-1,active),false)
 if(graph.placeholder)openHome()
 else toast('Reopen this tab from My projects')
}
function rename(){
 dialog('Rename project','<input aria-label="Project name" type="text" maxlength="64" id="rename" value="'+esc(graph.name)+'">','Save',()=>{
   const name=$('rename').value.trim()
   if(!name){$('rename').focus();return false}
   checkpoint();graph.name=name;save()
 })
 $('rename').select()
}
function download(name,content){
 const a=document.createElement('a')
 a.href=URL.createObjectURL(new Blob([content],{type:'application/json'}))
 a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000)
}
// Lists what changed between a saved project file and the open project, e.g. before committing to git.
function compareWithFile(){
 const input=document.createElement('input')
 input.type='file';input.accept='.json,application/json'
 input.onchange=async()=>{
   const file=input.files[0]
   if(!file)return
   let other
   try{other=JSON.parse(await file.text());if(!Array.isArray(other.nodes)||!Array.isArray(other.edges))throw 0}
   catch{return toast('This file is not a Studio project.')}
   const changes=createWorkflow.diff(other,graph)
   dialog('Changes since '+esc(file.name),changes.length?'<p>From the file to the open project.</p><ul class="diffList">'+changes.map(c=>'<li>'+esc(c)+'</li>').join('')+'</ul>':'<p>No changes. Canvas positions are ignored.</p>',null)
 }
 input.click()
}
async function saveAs(){
 if(!window.showSaveFilePicker)return exportGraph()
 const data=createWorkflow.canonical(graph),tab=session()
 try{
   const handle=await window.showSaveFilePicker({suggestedName:graph.name.replace(/[\\/:*?"<>|]/g,'-')+'.json',types:[{description:'Studio project',accept:{'application/json':['.json']}}]})
   const file=await handle.createWritable()
   await file.write(data);await file.close()
   tab.file=handle.name;toast('Saved '+handle.name)
 }catch(e){if(e.name!=='AbortError'){download(graph.name+'.json',data);toast('File picker unavailable. Downloaded a project copy.')}}
}
function storageInfo(){
 dialog('Storage & exports','<h3>Automatic saves</h3><p>'+(teamSession?'Your projects are saved in your personal workspace on this server.':diskSession?'Your projects are saved in workspace.json in '+esc(diskSession.folder)+'. The previous save is kept as workspace.previous.json. Back up this folder to keep a copy.':'Your projects are saved in this browser. Clearing site data removes these copies.')+'</p><h3>Project files</h3><p>'+(session().file?'Last saved file · '+esc(session().file)+'. ':'')+'Choose a folder for a snapshot of this project. Your browser may save directly to Downloads. Save another copy to include later edits.</p><p>Files include notes and instructions. API keys, chat and traces stay out of project files.</p>','Save a copy…',saveAs)
}
function team(){
 const nodes=[
 make('input',0,182,{value:'What should I know about the museum?'}),
 make('agent',278,0,{name:'Visit planner',role:'Visitor guide',instructions:'Answer from the visitor notes.'}),
 make('agent',278,318,{name:'Ticket guide',role:'Ticket specialist',instructions:'Explain ticket options from the notes.'}),
 make('agent',610,159,{name:'Combine',role:'Editor',instructions:'Combine the two reports into one concise answer.'}),
 make('output',922,182),
 make('knowledge',281,180,{name:'Visitor notes',value:'The museum is open Tuesday to Sunday from 10 am to 5 pm. The accessible entrance is on Garden Street.'}),
 make('knowledge',281,530,{name:'Ticket prices',value:'Museum tickets cost £8 for adults. Children under 16 enter free. Reserve a time slot on weekends.'})
 ]
 
 return {name:'Museum team',sample:'What are the museum hours and ticket prices?',nodes,edges:[[0,1],[0,2],[1,3],[2,3],[3,4],[5,1],[6,2]].map(([a,b])=>[nodes[a].id,nodes[b].id])}
}
// What Studio recommends for this computer's graphics card: the best model already installed, and the best that fits.
let deviceAdvice=null
async function adviseDevice(){
 if(location.protocol!=='http:'||typeof teamSession!=='undefined'&&teamSession)return
 try{
   const r=await fetch('/device',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'status'})})
   const data=r.ok?await r.json():null
   if(data?.supported)deviceAdvice={installed:data.bestInstalled,recommended:data.recommended}
 }catch{}
}
addEventListener('load',()=>adviseDevice())
function preferredDeviceModel(){
 const preferred=workspace.defaultModel
 return preferred&&provider(preferred)==='On device'?preferred:'device:'+(deviceAdvice?.installed||'Qwen/Qwen3.5-2B')
}
function localAssistant(){
 const g=starter()
 g.name='On-device assistant'
 g.sample='Write a friendly one-sentence welcome for a new teammate.'
 g.nodes.length=3
 g.edges.length=2
 Object.assign(g.nodes[0],{name:'Local assistant',role:'General assistant',instructions:'Answer the user directly and concisely.'})
 Object.assign(g.nodes[0],{model:preferredDeviceModel(),systemPrompt:''})
 return g
}
// Deep research on the pattern of GPT Researcher (github.com/assafelovic/gpt-researcher): search the question once to
// learn the ground, plan focused queries from what came back, search them in parallel and read the top pages, keeping
// the passages that match each query, then write a long report with linked citations. One project, no setup:
// the web search works without a key and uses Tavily when one is connected. As in Gemini Deep Research, the user
// first sees a short research plan, can edit it, and the research starts when they approve it. The report can carry
// charts of the figures it found (web/runtime/chart.js).
function deepResearch(){
 const ready=workspace.defaultModel&&cloudModel(workspace.defaultModel)&&hasKey(provider(workspace.defaultModel))
 const model=ready?workspace.defaultModel:teamSession?(workspace.defaultModel||'gpt-4.1-mini'):preferredDeviceModel()
 const g={id:crypto.randomUUID(),name:'Deep research',sample:'Compare the origins and design goals of the Rust and Go programming languages.',budget:{retries:1},nodes:[],edges:[]}
 const input=make('input',0,0,{name:'Question',value:'What should be researched?'})
 const planner=make('agent',0,0,{name:'Plan research',role:'Research planner',model,limit:'900',
   instructions:'Write a short research plan for the question. The user reviews and edits it before the research starts.\nFormat:\nResearch plan\n1. One line for each thing to find out: a sub-question or angle. Use four to six lines that together cover every part of the question: background and key facts, figures and comparisons, recent developments, and any named item the question asks about.\nReport: the report sections, in one line.\nDo not answer the question and do not search. Write in the language of the question.'})
 const review=make('approval',0,0,{name:'Review the plan',value:'Check the research plan. Edit, add or remove steps, then approve to start the research.'})
 const researcher=make('agent',0,0,{name:'Search',role:'Web researcher',model,toolMode:'Automatic',calls:'8',parallel:'6',observe:'16000',afterTools:'Return findings',
   bindings:[{from:input.id,field:'answer',label:'Research question'},{from:review.id,field:'answer',label:'Research plan'}],
   instructions:'You run the web research for the question, following the research plan the user approved; another step writes the report from what you find.\n1. Search the question itself once to see what is out there.\n2. Write one search query for each step of the plan, at most six, and run them all at once.\n3. If an important step still has no good source, search once more for it. Then stop.\nWrite each query as a few specific keywords. Never repeat a query.'})
 const search=make('tool',0,0,{name:'Web research',value:'Web research',results:'5',excerpt:'3000'})
 const writer=make('agent',0,0,{name:'Write report',role:'Research report writer',model,limit:'12000',
   bindings:[{from:input.id,field:'answer',label:'Research question'},{from:review.id,field:'answer',label:'Research plan'},{from:researcher.id,field:'answer',label:'Findings from the web'}],
   instructions:'Write a detailed research report that answers the research question from the findings. Aim for at least 1,200 words when the findings support it, and use every relevant fact, figure and date they contain. Follow the report sections of the research plan.\nRules:\n- Start with a # title, then ## sections and ### subsections. No table of contents.\n- Use a markdown table for comparisons or structured figures.\n- When the findings give at least three comparable figures on one scale, such as prices, shares or values by year, add a chart where it helps the reader, as a code block fenced with ```chart that holds only JSON: {"type":"bar","title":"...","unit":"...","labels":["..."],"series":[{"name":"...","values":[1.5]}]}. Use "line" for values over time and "bar" otherwise, at most four series, one number or null per label, and only figures from the findings, cited in the text next to the chart. At most two charts.\n- Reach your own clear, reasoned conclusion; do not end with vague generalities.\n- Prefer reliable and recent sources, and say where sources disagree or evidence is thin.\n- Cite each fact with a numbered marker such as [1] or [2][5] at the end of the sentence. Number sources in order of first use, one number per URL, and use only URLs that appear in the findings.\n- End with ## Sources: one line per number, as [n] Site or author (year). Title. URL\n- Use only the findings; never invent facts or sources.\n- Write in the language of the question.'})
 const output=make('output',0,0,{name:'Report',value:'Research report'})
 g.nodes.push(input,planner,review,researcher,search,writer,output)
 g.edges.push([input.id,planner.id],[planner.id,review.id],[review.id,researcher.id],[input.id,researcher.id],[search.id,researcher.id],[researcher.id,writer.id],[input.id,writer.id],[review.id,writer.id],[writer.id,output.id])
 return {graph:g,model}
}
// A Wikipedia-style article on the pattern of Stanford STORM (github.com/stanford-oval/storm): research the topic through
// the questions of several editors with different perspectives, draft an outline, write the article with numbered
// citations, a summary lead section and no repetition (STORM's polishing step, done while writing). One project, no setup.
function wikiArticle(){
 const ready=workspace.defaultModel&&cloudModel(workspace.defaultModel)&&hasKey(provider(workspace.defaultModel))
 const model=ready?workspace.defaultModel:teamSession?(workspace.defaultModel||'gpt-4.1-mini'):preferredDeviceModel()
 const g={id:crypto.randomUUID(),name:'Wiki article',sample:'Solid-state battery',budget:{retries:1},nodes:[],edges:[]}
 const input=make('input',0,0,{name:'Topic',value:'Topic of the article'})
 const research=make('agent',0,0,{name:'Research from perspectives',role:'Editorial researcher',model,toolMode:'Automatic',calls:'18',parallel:'6',think:true,observe:'6000',afterTools:'Return findings',
   instructions:'You collect material for an encyclopedia article on the topic; other steps outline and write it.\n1. Use Think to name three editors who would approach this topic from clearly different angles (for example a historian, an engineer and an economist, chosen to fit the topic), plus a curious general reader. Note the questions each would ask an expert.\n2. Search two questions from each editor at the same time.\n3. After each round, use Think to note what each editor learned and the follow-up questions each would ask next, then search those together. Do three rounds.\nCover the definition, background and history, how it works, current state and key figures, uses, debates and criticism, and impact. Write each query as a few specific keywords and never repeat one.'})
 const search=make('tool',0,0,{name:'Web research',value:'Web research',results:'3',excerpt:'2000'})
 const outline=make('agent',0,0,{name:'Draft outline',role:'Encyclopedia editor',model,limit:'1500',
   bindings:[{from:input.id,field:'answer',label:'Topic'},{from:research.id,field:'answer',label:'Research notes'}],
   instructions:'Draft the outline of a Wikipedia-style article on the topic, organised the way an encyclopedia would organise it. Base the sections on what the research notes can support. Use # for the title, ## for sections and ### for subsections, one heading per line, and nothing else: no introduction or summary section, no notes, no sources.'})
 const writer=make('agent',0,0,{name:'Write article',role:'Encyclopedia writer',model,limit:'12000',
   bindings:[{from:input.id,field:'answer',label:'Topic'},{from:outline.id,field:'answer',label:'Outline'},{from:research.id,field:'answer',label:'Research notes'}],
   instructions:'Write the full article, section by section, following the outline. Directly under the # title, start with a lead section of one to three paragraphs that summarises the whole article. Write in a neutral, encyclopedic tone with specific facts, figures and dates from the research notes, and use all the relevant material they contain. Say each thing once: never repeat information across sections. Leave out sections the notes cannot support rather than padding them.\n- Cite each fact with a numbered marker such as [1] or [2][4] at the end of the sentence. Number sources in order of first use, one number per URL, and use only URLs from the research notes.\n- End with ## Sources: one line per number, as [n] Title. URL\n- Never invent facts or sources. Write in the language of the topic.'})
 const output=make('output',0,0,{name:'Article',value:'Wiki article'})
 g.nodes.push(input,research,search,outline,writer,output)
 g.edges.push([input.id,research.id],[search.id,research.id],[input.id,outline.id],[research.id,outline.id],[input.id,writer.id],[outline.id,writer.id],[research.id,writer.id],[writer.id,output.id])
 return {graph:g,model}
}
// A data analyst on the pattern of PandasAI (github.com/sinaptik-ai/pandas-ai): look at the tables, write pandas code
// for the question, run it, fix it from the error, and answer with exact figures or a chart. Files attached in the
// Test panel go to data/; a sample sales table comes with the agent so the sample question works at once.
function sampleSales(){
 const rows=['month,region,category,units,revenue'],regions=['North','South','West'],categories=['Hardware','Software','Services']
 const price={Hardware:240,Software:120,Services:310}
 for(let m=0;m<24;m++)for(const [r,region] of regions.entries())for(const [c,category] of categories.entries()){
   const month=(2024+Math.floor(m/12))+'-'+String(m%12+1).padStart(2,'0')
   // A fixed pattern with seasonality and growth, so the answers do not change between runs.
   const units=Math.round((40+15*r+10*c)*(1+(category==='Software'?0.025:category==='Services'?0.012:-0.004)*m)*(1+0.15*Math.sin((m%12)/12*2*Math.PI+r)))
   rows.push(month+','+region+','+category+','+units+','+units*price[category])
 }
 return rows.join('\n')
}
function dataAnalyst(){
 const ready=workspace.defaultModel&&cloudModel(workspace.defaultModel)&&hasKey(provider(workspace.defaultModel))
 const model=ready?workspace.defaultModel:teamSession?(workspace.defaultModel||'gpt-4.1-mini'):preferredDeviceModel()
 const g={id:crypto.randomUUID(),name:'Data analyst',sample:'Which category grew its revenue the most from 2024 to 2025? Show monthly revenue by category in a chart.',budget:{retries:1},nodes:[],edges:[]}
 const input=make('input',0,0,{name:'Question',value:'Ask about your data · attach CSV or Excel files with Attach'})
 const agent=make('agent',0,0,{name:'Data analyst',role:'Data analyst',model,toolMode:'Autonomous',autonomySteps:'15',code:true,extensions:{web:false},
   instructions:'You answer questions about the user\u2019s data by writing and running Python.\nThe data: files the user attached are in data/; data that comes with this agent is in knowledge/. Use only this data.\n1. Load each file you need with pandas (read_csv, read_excel, read_json, read_parquet) and check its columns, types and a few rows, unless the task already shows them.\n2. Write one script that computes the answer with pandas: filter, group, join and sort in code, never by hand. Print the values the answer needs.\n3. If the script fails or the output looks wrong, read the error, fix the code and run it again.\n4. When a chart helps or is asked for, draw it with matplotlib with a title, axis labels and units, save it as a PNG and share it. Make value labels and tick formats match the numbers: a share of 0.968 is 96.8%, so multiply by 100 before adding a % sign.\n5. Reply with the answer first: the exact figure, or a short markdown table. Then say in one or two sentences how you got it (columns, filters, assumptions such as how you treated missing values). If the data cannot answer the question, say what is missing.'})
 const data=make('knowledge',0,0,{name:'sales.csv',value:sampleSales()})
 const output=make('output',0,0,{name:'Answer',value:'Answer with figures and charts'})
 g.nodes.push(input,agent,data,output)
 g.edges.push([input.id,agent.id],[data.id,agent.id],[agent.id,output.id])
 return {graph:g,model}
}
// The autonomous general assistant, as the starter dialog makes it with its default settings.
function generalAssistant(){
 const ready=workspace.defaultModel&&cloudModel(workspace.defaultModel)&&hasKey(provider(workspace.defaultModel))
 const model=ready?workspace.defaultModel:teamSession?(workspace.defaultModel||'gpt-4.1-mini'):preferredDeviceModel()
 const g=assistantFlow(model,[])
 g.id=crypto.randomUUID();g.sample=autonomousSample;g.budget={retries:1}
 Object.assign(g.nodes.find(n=>n.type==='agent'),{toolMode:'Autonomous',instructions:autonomousInstructions,extensions:{specialists:0,depth:1,packages:'',sources:'',github:false}})
 return {graph:g,model}
}
function templates(){
 const data=[
 ['BookOpen','Research Assistant','Ask questions about your own notes.'],
 ['Workflow','Museum team','Two agents search in parallel. A third combines their answers.'],
 ['Zap','Text tools','Count words or choose another text tool.'],
 
 ['Cpu','On-device assistant','Generate text with your selected on-device model. Set up the model in Models → On device.']]
 if(teamSession)data.pop()
 data.push(['ListFilter','Smart museum','Route questions by topic, then review the answer.'],['Wrench','City weather','Get current weather from Open-Meteo using a city name.'])
 data.push(['ListFilter','CSV quality check','Profile missing values, duplicates and numeric ranges locally.'])
 data.push(...starterKits.map(k=>['BookOpen',k.name,k.goal]))
 // Ready-to-use agents rebuild the design of a leading open-source project, so they do the same job out of the box.
 const ready=[['Bot','Assistant','General assistant','Give it any task. It searches the web, downloads files, writes and runs Python to check its work and makes files such as Excel reports.','Design of smolagents',generalAssistant],
   ['Layers','Research','Deep research','Shows you a research plan to edit, then searches, reads the top pages in parallel and writes a long report with numbered sources and charts.','Design of GPT Researcher',deepResearch],
   ['BookOpen','Writing','Wiki article','Researches a topic through the questions of several editors, outlines it and writes a cited encyclopedia article.','Design of Stanford STORM',wikiArticle],
   ['Database','Data','Data analyst','Attach CSV or Excel files and ask about them. It writes and runs pandas code, fixes its own errors and answers with exact figures and charts.','Design of PandasAI',dataAnalyst]]
 dialog('Explore templates','<div class="kitHeading">Ready to use</div><div class="enterpriseGrid">'+ready.map(([k,area,name,h,origin],i)=>'<button class="enterpriseCard" data-ready="'+i+'"><span>'+icon(k,17)+area+'</span><strong>'+name+'</strong><small>'+h+'</small><b>'+origin+' '+icon('ChevronRight',14)+'</b></button>').join('')+'</div>'+
   '<details class="otherKits"><summary>More examples</summary><div class="kitHeading">Everyday agents</div>'+everydayCards()+'<div class="kitHeading">Business workflows</div>'+kitCards()+'<div class="kitHeading">Starter examples</div>'+data.map(([k,name,h],i)=>`<button class="choice" data-t="${i}">${icon(k,21)}<span>${name}<small>${h}</small></span>${icon('ChevronRight',16)}</button>`).join('')+'</details>')
 $('modal').querySelectorAll('[data-ready]').forEach(b=>b.onclick=()=>{
   // General assistant opens its set-up: work autonomously (the default) or with chosen tools.
   if(ready[+b.dataset.ready][5]===generalAssistant){$('modal').close();return chooseCapabilities()}
   const {graph:g,model}=ready[+b.dataset.ready][5]()
   $('modal').close()
   newProject(g);arrange(false);fit();run();$('query').value=g.sample
   toast('Created '+g.name+' · '+modelLabel(model)+(g.name==='Data analyst'?' · sample sales data attached':' · '+(hasKey('Tavily')?'Tavily':'open web')+' search'))
 })
 $('modal').querySelectorAll('[data-everyday]').forEach(b=>b.onclick=()=>openEveryday(+b.dataset.everyday))
 $('modal').querySelectorAll('[data-industry]').forEach(b=>b.onclick=()=>openKit(+b.dataset.industry))
 $('modal').querySelectorAll('[data-t]').forEach(b=>b.onclick=()=>{
   let t=+b.dataset.t,g=data[t][1]==='On-device assistant'?localAssistant():t===1?team():starter()
   const kit=starterKits.find(k=>k.name===data[t][1])
   if(kit)return previewBuild(proposeBuild(kit.goal,kit))
   if(data[t][1]==='Smart museum')g=smartMuseum()
   if(data[t][1]==='CSV quality check'){
     g.name='CSV quality check'
     g.offline=true
     g.sample='Batch,Line,Units,Rejected\nA1,North,140,2\nA2,South,110,\nA3,North,130,4\nA3,North,130,4'
     Object.assign(g.nodes[0],{name:'Quality analyst',role:'Data analyst',systemPrompt:'',instructions:'Describe the measured data quality issues and suggest checks before analysis. Do not assume missing values are zero.'})
     g.nodes[1].value='Paste CSV with headers'
     g.nodes[2].value='Data profile'
     Object.assign(g.nodes[3],{type:'tool',name:'CSV profile',value:'CSV profile'})
     $('modal').close();newProject(g);run();$('query').value=g.sample
     return
   }
   if(data[t][1]==='City weather'){
     g.name='City weather';g.sample='London'
     Object.assign(g.nodes[0],{name:'Weather guide',role:'Weather reporter'})
     Object.assign(g.nodes[3],{type:'tool',name:'Weather',value:'Weather'})
   }
   if(data[t][1]==='Text tools'){
     g.name='Text tools';g.nodes.length=3;g.edges.length=2;g.sample='Count the words in this sentence.'
     Object.assign(g.nodes[0],{systemPrompt:'',name:'Text assistant',role:roles[3],instructions:''})
     g.nodes[1].value='Enter text to count words'
     const s=make('skill',253,430);g.nodes.push(s);g.edges.push([s.id,g.nodes[0].id])
   }
   $('modal').close();newProject(g)
 })
}
function guide(){
 dialog('Your first agent',`<button class="choice" id="describeTask">${icon('Sparkles',20)}<span>Describe a task<small>Preview a flow, choose steps and try a message.</small></span></button>
 <button class="choice" id="demo">${badge('agent')}<span>1. Try a question<small>Open a research assistant and press Send to search its sample notes.</small></span></button>
 <button class="choice" id="learn">${badge('knowledge')}<span>2. Teach it something<small>Click Knowledge base to replace notes or import a text file. Separate topics with a blank line.</small></span></button>
 <button class="choice" id="learnModel">${badge('model')}<span>3. Add an AI model<small>Choose On device, Claude, Gemini, OpenAI, DeepSeek or Hugging Face for written answers. Local search works without a key.</small></span></button>
 <button class="choice" id="demoTeam">${badge('role')}<span>4. Try a team<small>Watch two agents share their results. Open Flow trace to inspect each handoff.</small></span></button>`)
 for(const [id,fn] of Object.entries({
   describeTask:()=>describeBuild(),demo:()=>{newProject(starter());run();$('query').value=sample()},
   learn:()=>{if(!graph.nodes.some(n=>n.type==='knowledge'))newProject(starter());show(graph.nodes.find(n=>n.type==='knowledge').id)},
   learnModel:()=>setupModel(),demoTeam:()=>{newProject(team());run();$('query').value=sample()}
 }))$(id).onclick=()=>{$('modal').close();fn()}
}
function tips(){
 dialog('Canvas guide','<p>Click Agent to create a connected input and output. Use + beside a selected block to insert another step. Drag between dots to connect. Click a line to choose what it passes or disconnect it. Insert Decision between an input and two agents to route by topic. Put Human approval before Chat output to review drafts. Use Edit → Group agents to fold a team. Try Templates → Starter examples → Smart museum. Use Compact to hide attached resources. Choose Tests &amp; limits for repeatable checks and call budgets.</p><p>Choose a model in Agent settings. With the agent selected, click Tools or Knowledge base in the toolbox to attach it. Drag a component to place it without connecting.</p><p>Click an agent to see its settings on the right. Drag its name, role or model label to move it. Use a pencil to edit inline or the arrow to choose a model.</p><p>To work in parallel, draw two lines from an output dot to two agents. Bring both outputs into another agent. An agent with multiple inputs combines them in connection order. All paths should end at one Chat output.</p><p>Drag empty space to pan. Scroll to zoom. Use V to select, H to pan, Delete to remove, Ctrl+Z to undo and Ctrl+S to save a file.</p>')
}
function arrange(remember=true){
 if(remember)checkpoint()
 let layers
 try{layers=plan()}catch{layers=connectedLayers()}
 let placed=new Set(),x=0
 for(let layer of layers){
   const span=Math.max(...layer.map(n=>Math.max(1,...[true,false].map(b=>attached(n.id).filter(m=>below(m)===b).length))*255))
   layer.forEach((n,i)=>{
     n.x=x+(span-width(n))/2;n.y=(i-(layer.length-1)/2)*515+(n.type==='agent'?0:23)
     placed.add(n)
     for(let b of [true,false]){
       let row=attached(n.id).filter(m=>below(m)===b&&!placed.has(m))
       row.forEach((m,j)=>{placed.add(m);m.x=x+span/2+(j-(row.length-1)/2)*255-width(m)/2;m.y=n.y+(b?210:-160)})
     }
   })
   x+=56+span
 }
 graph.nodes.filter(n=>!placed.has(n)).forEach((n,i)=>{n.x=x;n.y=i*175})
 draw();save();fit()
}

// Credentials live only in page memory and are never stored on graph nodes.
const keys=new Map()
// Desktop only: providers whose key is stored encrypted by the local Studio server. Names only, never values.
const savedKeys=new Set(diskSession?.keys||[])
// Names of providers whose key is set in the Studio server's environment. Never values.
const envKeys=new Set(diskSession?.envKeys||[])
const hasKey=p=>keys.has(p)||savedKeys.has(p)||envKeys.has(p)
const providerInfo={
 OpenAI:{label:'OpenAI API key',env:'OPENAI_API_KEY',link:'https://platform.openai.com/api-keys',get:'Get a key',preset:'gpt-4.1-mini'},
 'Hugging Face':{label:'Hugging Face token',env:'HF_TOKEN',link:'https://huggingface.co/settings/tokens',get:'Get a token with Inference Providers access',preset:'Qwen/Qwen3.5-9B'},
 Anthropic:{label:'Claude API key',env:'ANTHROPIC_API_KEY',link:'https://console.anthropic.com/settings/keys',get:'Get a key in the Claude Console',preset:'claude-opus-5-5',list:['claude-opus-5-5','claude-sonnet-5-5','claude-haiku-5-5'],
   picks:{'claude-opus-5-5':'Opus 5.5 · best for research and multi-step agents','claude-sonnet-5-5':'Sonnet 5.5 · everyday assistants at half the price','claude-haiku-5-5':'Haiku 5.5 · simple, high-volume replies'}},
 Gemini:{label:'Gemini API key',env:'GEMINI_API_KEY',link:'https://aistudio.google.com/apikey',get:'Get a key in Google AI Studio',preset:'',list:[],
   advice:'After you paste the key, Studio loads the Gemini models your key can use.'},
 DeepSeek:{label:'DeepSeek API key',env:'DEEPSEEK_API_KEY',link:'https://platform.deepseek.com/api_keys',get:'Get a key on the DeepSeek platform',preset:'deepseek-v4-pro',list:['deepseek-v4-pro','deepseek-flash'],
   picks:{'deepseek-v4-pro':'V4 Pro · research and multi-step agents','deepseek-flash':'V4 Flash · fast, low-cost replies'}}
}
// Services that work without a key at a lower limit. Studio asks for a key the first time a workflow needs one;
// choosing to go without is remembered per workspace. Keys & connections changes either later.
const serviceInfo={
 Tavily:{label:'Tavily API key',env:'TAVILY_API_KEY',link:'https://app.tavily.com/home',purpose:'Web search for agents and Web research',
   without:'Without a key, Studio searches DuckDuckGo and reads the pages itself. That works, but keyless searches are rate limited and may stop for a while.'},
 GitHub:{label:'GitHub token',env:'GITHUB_TOKEN',link:'https://github.com/settings/personal-access-tokens/new',purpose:'Finding skills in GitHub repositories',
   without:'Without a token, GitHub allows 60 requests an hour from this computer. Skill searches stop until the limit resets. A fine-grained token with read access to public repositories is enough.'}
}
// The services a workflow can use, including its library workflows.
function servicesFor(g){
 const nodes=[...(g?.nodes||[]),...Object.values(g?.library||{}).flatMap(p=>p.nodes||[])]
 const out=new Set()
 for(const n of nodes){
   if(n.type==='agent'&&n.toolMode==='Autonomous'){
     if(n.extensions?.web!==false)out.add('Tavily')
     if(n.extensions?.github||/github\.com/i.test(n.extensions?.sources||''))out.add('GitHub')
   }
   if(n.type==='tool'&&n.value==='Web research'&&n.searchProvider!=='Public sources')out.add('Tavily')
 }
 return [...out]
}
function serviceState(name){
 return keys.has(name)?'Set for this session':savedKeys.has(name)?'Saved on this computer':envKeys.has(name)?'Set in the server environment':(workspace.withoutKeys||[]).includes(name)?'Not set · you chose to go without':'Not set'
}
const validServiceKey=v=>/^\S{8,400}$/.test(v)
async function saveServiceKey(name,key,remember){
 keys.set(name,key)
 workspace.withoutKeys=(workspace.withoutKeys||[]).filter(s=>s!==name);persistProjects()
 if(remember)await changeSavedKey('save',name,key)
}
// Resolves when the person has added keys or chosen to go without. Closing the dialog continues this time only.
function askForServices(g){
 const needed=servicesFor(g).filter(s=>!hasKey(s)&&!(workspace.withoutKeys||[]).includes(s))
 if(!needed.length)return Promise.resolve()
 const disk=diskSession&&!teamSession
 return new Promise(resolve=>{
   dialog(needed.length>1?'Add keys for better results?':'Add a '+serviceInfo[needed[0]].label.replace(/ API key$/,' key')+' for better results?',
     '<div id="serviceAsk">'+needed.map(name=>{const i=serviceInfo[name];return '<h3>'+esc(name)+' · '+esc(i.purpose)+'</h3><p>'+esc(i.without)+'</p><label class="field">'+esc(i.label)+' · <a href="'+i.link+'" target="_blank" rel="noopener noreferrer">get one</a><input type="password" autocomplete="off" data-service="'+esc(name)+'"></label>'}).join('')+
     (disk?'<label class="check"><input type="checkbox" id="rememberService" checked> Remember on this computer, encrypted for your Windows account</label>':'<p>Keys last until you reload Studio.</p>')+
     '<p>Change this any time in Settings → Keys &amp; connections.</p><p role="alert" class="danger" id="serviceIssue"></p></div>','Save and continue',()=>{
       const entries=[...$('serviceAsk').querySelectorAll('input[data-service]')].map(i=>[i.dataset.service,i.value.trim()])
       if(entries.some(([,v])=>v&&!validServiceKey(v))){$('serviceIssue').textContent='Paste the whole key, without spaces.';return false}
       if(!entries.some(([,v])=>v)){$('serviceIssue').textContent='Paste a key, or choose Continue without.';return false}
       const remember=!!$('rememberService')?.checked
       for(const [name,v] of entries)if(v)saveServiceKey(name,v,remember)
       // A service left blank counts as going without.
       const skipped=entries.filter(([,v])=>!v).map(([n])=>n)
       if(skipped.length){workspace.withoutKeys=[...new Set([...(workspace.withoutKeys||[]),...skipped])];persistProjects()}
     })
   $('cancel').textContent='Continue without'
   $('cancel').onclick=()=>{workspace.withoutKeys=[...new Set([...(workspace.withoutKeys||[]),...needed])];persistProjects();$('modal').close()}
   $('modal').addEventListener('close',()=>resolve(),{once:true})
 })
}
// The service section of Keys & connections.
function serviceSettings(){
 const box=$('serviceList')
 if(!box)return
 const disk=diskSession&&!teamSession
 box.replaceChildren(...Object.entries(serviceInfo).map(([name,i])=>{
   const row=document.createElement('div')
   row.className='serviceRow'
   const forget=keys.has(name)||savedKeys.has(name)
   row.innerHTML='<b>'+esc(name)+'</b> · <small>'+esc(i.purpose)+'</small><p>'+esc(serviceState(name))+'.'+(hasKey(name)?'':' '+esc(i.without))+'</p>'+
     '<label class="field">'+esc(i.label)+' · <a href="'+i.link+'" target="_blank" rel="noopener noreferrer">get one</a><input type="password" autocomplete="off"></label>'+
     (disk?'<label class="check"><input type="checkbox" checked> Remember on this computer</label>':'')+
     '<div class="serviceActions"><button class="outline save">Save key</button>'+(forget?'<button class="outline forget">Forget key</button>':'')+
     ((workspace.withoutKeys||[]).includes(name)?'<button class="outline ask">Ask me again</button>':'')+'</div>'
   const input=row.querySelector('input[type=password]')
   row.querySelector('.save').onclick=async()=>{
     const v=input.value.trim()
     if(!validServiceKey(v))return toast('Paste the whole '+i.label+', without spaces.')
     await saveServiceKey(name,v,!!row.querySelector('input[type=checkbox]')?.checked)
     if(!disk)toast(name+' key set for this session')
     serviceSettings()
   }
   if(forget)row.querySelector('.forget').onclick=async()=>{keys.delete(name);if(savedKeys.has(name))await changeSavedKey('forget',name);serviceSettings()}
   if(row.querySelector('.ask'))row.querySelector('.ask').onclick=()=>{workspace.withoutKeys=(workspace.withoutKeys||[]).filter(s=>s!==name);persistProjects();serviceSettings()}
   return row
 }))
}
async function changeSavedKey(action,name,key){
 try{
   const response=await fetch('/keys',{method:'POST',headers:studioHeaders(),body:JSON.stringify({action,provider:name,key})})
   const data=await response.json()
   if(!response.ok)throw Error(data.error)
   savedKeys.clear();data.saved.forEach(k=>savedKeys.add(k))
   toast(action==='save'?name+' key saved on this computer':name+' key removed from this computer')
 }catch(e){toast(e.message||'Could not change the saved key.')}
}
async function loadProviderModels(name){
 const status=$('availability'),list=$('suggestions')
 status.textContent='Checking models available to your key…'
 try{
   const response=await fetch('/provider-models',{method:'POST',headers:studioHeaders(),body:JSON.stringify({provider:name,key:$('key').value.trim()||keys.get(name)})})
   const data=await response.json()
   if(!response.ok)throw Error(data.error)
   if(!list.isConnected||!$('modal').open)return
   list.innerHTML=data.models.map(m=>'<option value="'+esc(m)+'">').join('')
   // Gemini lists models in no useful order: start from the newest stable Flash model.
   const stable=data.models.filter(m=>!/preview|exp|lite|thinking|latest/.test(m))
   const version=m=>Number(m.match(/(\d+(?:\.\d+)?)/)?.[1]||0)
   const best=stable.filter(m=>/flash/.test(m)).sort((a,b)=>version(b)-version(a))[0]||stable[0]||data.models[0]
   if(!$('modelName').value.trim()&&best){$('modelName').value=best;$('modelName').dispatchEvent(new Event('input'))}
   status.textContent=data.models.length+' models available to your key. Type to filter.'
 }catch(e){if($('availability'))status.textContent=e.message||'Could not load models.'}
}
function provider(v){
 return v.startsWith('device:')?'On device':v===models[0]?'Local':v.startsWith('hf:')?'Hugging Face':v.startsWith('claude:')?'Anthropic':v.startsWith('gemini:')?'Gemini':v.startsWith('deepseek:')?'DeepSeek':'OpenAI'
}
const providerName=p=>p==='Anthropic'?'Claude':p
const cloudModel=v=>['OpenAI','Hugging Face','Anthropic','Gemini','DeepSeek'].includes(provider(v))
const modelId=v=>v.replace(/^(hf|device|claude|gemini|deepseek):/,'')
const modelLabel=v=>provider(v)==='On device'?'Local · '+modelId(v).split('/').pop():provider(v)==='Hugging Face'?'HF · '+modelId(v):['Anthropic','Gemini','DeepSeek'].includes(provider(v))?modelId(v):v
const modelFor=n=>n?.model||models[0]
function modelControl(n){
 const v=n||models[0]
 return `<button id="setModel" class="choice">${badge('model')}<span>${esc(v==='Local search'?'Search and tools only':modelLabel(v))}<small>${v===models[0]?'Local mode · Change model':provider(v)==='On device'?'On this computer · Manage model':provider(v)+' · Change model or key'}</small></span>${icon('ChevronRight',14)}</button>`
}
async function loadHuggingFaceModels(){
 const input=$('modelName'),status=$('availability'),picker=$('livePicker')
 if(location.protocol==='file:'){
   status.textContent='Start the Studio server to check model availability.'
   return
 }
 try{
   const response=await fetch('/hf-models')
   if(!response.ok)throw Error()
   const {models}=await response.json()
   if(!input.isConnected||!$('modal').open)return
   const preferred=['Qwen/Qwen3.5-9B','Qwen/Qwen3-14B','Qwen/Qwen3-32B'].filter(id=>models.includes(id))
   const ordered=[...new Set([...preferred,...models])]
   picker.add(new Option('Choose from '+ordered.length+' live models…',''))
   for(const id of ordered)picker.add(new Option(id,id))
   picker.hidden=false
   function update(){
     const id=input.value.trim().split(':')[0]
     const available=models.includes(id)
     picker.value=available?id:''
     status.classList.toggle('danger',!available)
     status.textContent=available?'Listed by Hugging Face. Account access and pricing may vary.':
       'No live provider listed for this ID. Choose a model above before running.'
     $('suggestModel').hidden=available||!preferred.length
     $('suggestModel').textContent='Use '+preferred[0]
   }
   picker.onchange=()=>{if(picker.value)input.value=picker.value;update()}
   $('suggestModel').onclick=()=>{input.value=preferred[0];update()}
   input.oninput=update
   update()
 }catch{
   status.textContent='Could not check availability. You can still enter a chat model ID manually.'
 }
}
const sizeLabel=bytes=>bytes>=1e9?(bytes/1e9).toFixed(bytes>=1e11?0:bytes>=1e10?1:2)+' GB':Math.ceil(bytes/1e6)+' MB'
const contextChoices=[4096,8192,16384,32768,65536,131072,262144]
const tokensLabel=n=>n>=1024?Math.round(n/1024)+'k':String(n)
// Rough graphics memory a setup needs: the share of model weights on the GPU, the KV cache for every parallel request,
// and working buffers. llama.cpp's automatic offload keeps layers on the processor when this does not fit.
function setupMemory(m,s){
 const facts=m.facts||{},kv=(facts.kvPerToken||0)*s.context*s.parallel
 const share=s.device==='cpu'?0:s.layers==='auto'||s.layers==='all'?1:Math.min(1,Number(s.layers)/((facts.layers||32)+1))
 return {gpu:share?m.bytes*share+kv*share+400e6+s.context*s.parallel*3000:0,known:!!facts.kvPerToken,share}
}
function setupSummary(s,data){
 const device=s.device==='auto'?'Best GPU':s.device==='cpu'?'Processor only':s.device.replace(/^NVIDIA (GeForce )?|^AMD (Radeon )?/,'')
 const layers=s.device==='cpu'?'':s.layers==='auto'?' · auto offload':s.layers==='all'?' · all layers on GPU':' · '+s.layers+' GPU layers'
 return device+' · '+tokensLabel(s.context)+' context'+layers+(s.parallel>1?' · '+s.parallel+' at once':'')+(s.thinking?' · thinks first':'')
}
async function deviceSetup(initial){
 const box=$('providerFields')
 box.innerHTML='<div id="deviceInfo">Checking this computer…</div>'
 const info=$('deviceInfo')
 const visible=()=>info.isConnected&&$('modal').open
 $('confirm').disabled=true
 let selectedId=provider(initial)==='On device'?modelId(initial):'',draft=null,notice='',data,adding=false,sourceText='',reveal=true
 async function call(action,extra={}){
   const response=await fetch('/device',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,model:selectedId,...extra})})
   const result=await response.json()
   if(!response.ok)throw Object.assign(Error(result.error),{shown:true})
   return result
 }
 async function update(action='status',extra){
   if(!visible())return
   try{
     data=await call(action,extra)
     if(data.supported)deviceAdvice={installed:data.bestInstalled,recommended:data.recommended}
     if(!visible())return
     notice=''
     if(data.added){selectedId=data.added;draft=null;adding=false;sourceText='';reveal=true}
     render()
     if(data.job&&action!=='cancel')setTimeout(()=>update(),750)
   }catch(error){
     if(!visible())return
     if(error.shown&&data){notice=error.message;render();return}
     info.textContent=location.protocol==='file:'?'Start node server.js and open the local Studio URL.':'Local setup unavailable. Check the Studio server and reopen Models.'
   }
 }
 function render(){
   if(!data.supported){info.textContent='Automatic local setup is available on Windows x64.';return}
   if(!data.models.some(m=>m.id===selectedId))selectedId=data.job?data.id:data.bestInstalled||data.recommended||data.models.find(m=>m.installed)?.id||data.models[0].id
   const chosen=data.models.find(m=>m.id===selectedId)
   const mine=data.setups.filter(s=>s.model===chosen.id)
   const current=mine.find(s=>s.id===data.use[chosen.id])
   const plain={id:'',name:'Default',model:chosen.id,device:'auto',context:chosen.context,layers:'auto',parallel:1}
   const setup=draft||current||plain
   const loading=data.job,active=data.active===chosen.id&&data.activeSetup===(current?.id||'')
   const failed=data.phase==='Failed'&&data.id===chosen.id
   const enough=chosen.remaining+250000000<data.free
   const gpus=data.devices||[]
   const best=gpus.find(d=>d.name===data.auto)
   const target=setup.device==='auto'?best:gpus.find(d=>d.name===setup.device)
   const need=setupMemory(chosen,setup)
   const tight=target&&need.share&&need.gpu>target.free
   const ceiling=Math.min(chosen.facts?.trained||131072,262144)
   const contexts=[...new Set([...contextChoices.filter(n=>n<=ceiling),setup.context])].sort((a,b)=>a-b)
   const shortName=n=>n.replace(/^NVIDIA (GeForce )?|^AMD (Radeon )?|\(R\)|\(TM\)/g,'')
   const memory=`<p class="memory ${tight?'danger':''}">${setup.device==='cpu'?'Runs in system memory, without the graphics card.':
         `Needs about ${sizeLabel(need.gpu)} of graphics memory${need.known?'':' (more for long contexts)'}${target?' · '+sizeLabel(target.free)+' free on '+esc(target.name):''}.`}
         ${tight?(setup.layers==='auto'?' Automatic offload will keep some layers on the processor, which is slower.':' Lower the context or GPU layers, or choose Automatic.'):''}</p>`
   const scroll=info.querySelector('.deviceModels')?.scrollTop
   $('confirm').disabled=loading||!chosen.installed||failed
   info.innerHTML=`
     <p class="hardware">${icon('Cpu',17)} ${esc(best?best.name+' · '+sizeLabel(best.free)+' free'+(gpus.length>1?' (+'+(gpus.length-1)+' more)':''):data.gpu||'Automatic device selection')} · ${sizeLabel(data.free)} free on disk</p>
     <p>Run an open model on this computer. No API key needed. Local prompts stay on this device.</p>
     <div class="deviceModels">${data.models.map(m=>`<button class="deviceOption ${m===chosen?'picked':''}" data-model="${esc(m.id)}" ${loading?'disabled':''}>
       ${icon(m===chosen?'CircleCheck':'CircleDot',18)}
       <span>${esc(m.custom?m.id:m.id.split('/')[1])}<small>${m.id===data.recommended?'Best fit for this computer · ':''}${esc(m.label||'Your model')} · ${sizeLabel(m.bytes)}</small></span>
       <small>${m.installed?'Installed':m.source==='file'?'On this computer':'Download'}</small></button>`).join('')}</div>
     <details class="addModel" ${adding?'open':''}><summary>${icon('Plus',15)} Add your own model</summary>
       <p>Paste a Hugging Face link to a .gguf file, or the full path of a .gguf file on this computer.</p>
       <div class="row"><input id="modelSource" placeholder="https://huggingface.co/…/model-Q4_K_M.gguf or D:\\Models\\model.gguf" value="${esc(sourceText)}">
       <button id="addModel" class="outline" ${loading?'disabled':''}>Add</button></div></details>
     <section class="runSetup">
       <div class="row"><strong>How it runs</strong>
         <select id="setupPick" aria-label="Setup for this model" ${loading?'disabled':''}>
           <option value="">Default · ${esc(setupSummary(plain,data))}</option>
           ${mine.map(s=>`<option value="${esc(s.id)}" ${s.id===(draft?draft.id:current?.id)?'selected':''}>${esc(s.name)}</option>`).join('')}
           ${draft&&!draft.id?'<option selected>New setup</option>':''}
         </select>
         ${draft?'':`<button id="editSetup" class="ghost" title="${current?'Edit this setup':'New setup'}">${icon(current?'Pencil':'Plus',15)}${current?'Edit':'New'}</button>`}
       </div>
       ${draft?`<div class="setupEditor">
         <label class="field">Name<input id="setupName" maxlength="60" value="${esc(draft.name)}"></label>
         <label class="field">Device<select id="setupDevice">
           <option value="auto">Best GPU${data.auto?' ('+esc(shortName(data.auto))+')':''}</option>
           ${gpus.map(d=>`<option value="${esc(d.name)}" ${draft.device===d.name?'selected':''}>${esc(d.name)} · ${sizeLabel(d.free)} free</option>`).join('')}
           ${draft.device!=='auto'&&draft.device!=='cpu'&&!gpus.some(d=>d.name===draft.device)?`<option selected value="${esc(draft.device)}">${esc(draft.device)} (not found)</option>`:''}
           <option value="cpu" ${draft.device==='cpu'?'selected':''}>Processor only (slow)</option></select></label>
         <label class="field">Context per request<select id="setupContext">${contexts.map(n=>`<option value="${n}" ${n===draft.context?'selected':''}>${n.toLocaleString()} tokens</option>`).join('')}</select></label>
         <label class="field">GPU offload<select id="setupLayers" ${draft.device==='cpu'?'disabled':''}>
           <option value="auto">Automatic: fit to graphics memory</option><option value="all" ${draft.layers==='all'?'selected':''}>All layers on the GPU</option>
           <option value="some" ${typeof draft.layers==='number'?'selected':''}>Set the number of layers</option></select></label>
         ${typeof draft.layers==='number'&&draft.device!=='cpu'?`<label class="field">GPU layers${chosen.facts?.layers?' (model has '+chosen.facts.layers+')':''}<input id="setupLayerCount" type="number" min="0" max="999" value="${draft.layers}"></label>`:''}
         <label class="field">Requests at once<select id="setupParallel">${[1,2,3,4].map(n=>`<option ${n===draft.parallel?'selected':''}>${n}</option>`).join('')}</select></label>
         ${chosen.reasons?`<label class="check"><input type="checkbox" id="setupThinking" ${draft.thinking?'checked':''}><span>Think before answering<small>Slower, but more accurate on hard, multi-step tasks. Off, the model answers straight away.</small></span></label>`:''}
         ${memory}
         <div class="row"><button id="saveSetup">${icon('Check',15)}Save setup</button><button id="closeSetup" class="ghost">Cancel</button>
           ${draft.id?`<button id="deleteSetup" class="ghost danger">${icon('Trash2',15)}Delete</button>`:''}</div>
       </div>`:current?`<p class="setupLine">${esc(setupSummary(setup,data))}</p>`:''}
       ${draft?'':memory}
       <p class="hint">Saved setups apply on this computer to every agent that uses this model. Projects only store the model name.</p>
     </section>
     ${notice?`<p class="danger" role="alert">${esc(notice)}</p>`:''}
     ${loading?`<p aria-live="polite">${esc(data.phase)} · ${Math.floor(100*data.done/data.total)}%</p>
       <progress value="${data.done}" max="${data.total}"></progress><button id="cancelDevice" class="outline">Cancel setup</button>`:
       `<p class="${failed||!enough?'danger':''}">${failed?esc(data.error):active?'Ready · '+esc(data.device)+(data.layers&&data.device!=='CPU'?' · '+esc(data.layers):''):chosen.installed?'Installed. Apply to load automatically on the first message.':!enough?'Free up disk space to continue.':chosen.source==='file'?'Studio needs its runtime ('+sizeLabel(chosen.remaining)+' from GitHub) before it can load this file.':'Downloads '+sizeLabel(chosen.remaining)+' from Hugging Face and any required runtime from GitHub.'}</p>
       ${!active?`<button id="prepareDevice" class="outline full" ${(!enough&&!chosen.installed)||draft?'disabled':''}>${icon(chosen.installed?'Play':'Download',16)}${chosen.installed?'Load and check device':'Download and set up'}</button>`:'<button id="releaseDevice" class="outline">Unload from memory</button>'}`}
     <details><summary>Storage and runtime</summary><p>llama.cpp with Vulkan. The model unloads after 10 idle minutes.${chosen.path?' Model file: '+esc(chosen.path)+'.':''} Files stay in <br>${esc(data.folder)}</p>
       ${chosen.custom&&!loading?`<button id="removeModel" class="ghost danger">${icon('Trash2',15)}Remove ${esc(chosen.id)}${chosen.source==='file'?' from the list':' and its download'}</button>`:''}</details>
     <input type="hidden" id="modelName" value="${esc(chosen.id)}">`
   const list=info.querySelector('.deviceModels')
   if(scroll!==undefined)list.scrollTop=scroll
   if(reveal){const picked=list.querySelector('.picked');if(picked)list.scrollTop+=picked.getBoundingClientRect().top-list.getBoundingClientRect().top-4;reveal=false}
   const read=()=>{
     const layers=$('setupLayers')?.value
     return {...draft,name:$('setupName').value,device:$('setupDevice').value,context:Number($('setupContext').value),
       layers:layers==='some'?Number($('setupLayerCount')?.value??chosen.facts?.layers??20):layers,parallel:Number($('setupParallel').value),
       ...($('setupThinking')?.checked?{thinking:true}:{thinking:undefined})}
   }
   info.querySelectorAll('[data-model]').forEach(b=>b.onclick=()=>{selectedId=b.dataset.model;draft=null;notice='';render()})
   if(draft)for(const id of ['setupDevice','setupContext','setupLayers','setupParallel','setupThinking'])if($(id))$(id).onchange=()=>{draft=read();render()}
   if($('setupLayerCount'))$('setupLayerCount').onchange=()=>{draft=read();render()}
   if($('setupName'))$('setupName').oninput=()=>{draft.name=$('setupName').value}
   $('setupPick').onchange=()=>{
     const id=$('setupPick').value
     if(draft&&!draft.id&&$('setupPick').selectedOptions[0].text==='New setup')return
     draft=null
     if(id||current)update('use-setup',{setup:id})
   }
   if($('editSetup'))$('editSetup').onclick=()=>{
     draft=current?{...current}:{...plain,name:(data.auto||'GPU').replace(/^NVIDIA (GeForce )?/,'')+' · '+tokensLabel(plain.context)}
     render();$('setupName').focus()
   }
   if($('closeSetup'))$('closeSetup').onclick=()=>{draft=null;notice='';render()}
   if($('saveSetup'))$('saveSetup').onclick=async()=>{
     const next=read()
     try{data=await call('save-setup',{setup:next});draft=null;notice='';render();toast('Setup saved')}
     catch(e){notice=e.message;draft=next;render()}
   }
   if($('deleteSetup'))$('deleteSetup').onclick=()=>{const id=draft.id;draft=null;update('delete-setup',{setup:id})}
   if($('addModel'))$('addModel').onclick=()=>{
     const source=sourceText=$('modelSource').value.trim()
     adding=true
     if(!source){$('modelSource').focus();return}
     $('addModel').disabled=true;$('addModel').textContent='Checking…'
     update('add-model',{source})
   }
   if($('removeModel'))$('removeModel').onclick=()=>update('remove-model')
   for(const [id,op] of Object.entries({prepareDevice:'prepare',cancelDevice:'cancel',releaseDevice:'unload'})){
     const button=$(id)
     if(button)button.onclick=()=>{button.disabled=true;$('confirm').disabled=true;update(op)}
   }
 }
 await update()
}

function setupModel(target=node(selected)){
 const agents=graph.nodes.filter(n=>['agent','decision'].includes(n.type))
 const agent=target===null?null:agents.includes(target)?target:agents[0]
 const choices=teamSession?['Local','API']:['Local','On device','API']
 const providers=['Anthropic','Gemini','OpenAI','DeepSeek','Hugging Face']
 const current=()=>$('applyTo')?.value===''?(workspace.defaultModel||models[0]):modelFor(node($('applyTo')?.value||agent?.id))
 dialog(agents.length?'Choose a model':'Connect a model',`
 <label class="field" ${agents.length?'':'hidden'}>Apply to<select id="applyTo">${agents.map(m=>`<option value="${m.id}" ${agent===m?'selected':''}>${esc(m.name)}</option>`).join('')}<option value="" ${agent?"":"selected"}>New agents only</option></select></label>
 <div class="segments" role="group" aria-label="Model source">${choices.map(c=>'<button data-mode="'+c+'">'+(c==='Local'?'No AI':c==='On device'?'This computer':c)+'</button>').join('')}</div>
 <label class="field" id="providerChoice" hidden>API provider<select id="apiProvider">${providers.map(c=>'<option value="'+c+'">'+(c==='Anthropic'?'Anthropic (Claude)':c==='Gemini'?'Google (Gemini)':c)+'</option>').join('')}</select></label>
 <div id="providerFields"></div>
 <label class="check"><input id="asDefault" type="checkbox"> Use for new agents</label>
 <div class="danger" id="problem" role="alert"></div>`,agents.length?'Use this model':'Save',()=>{
   const name=$('modelName')?.value.trim(),key=$('key')?.value.trim()
   if(active!=='Local'&&(!/^[\w./:-]{1,150}$/.test(name)||/^(device|hf):/.test(name)||/^(hf_|sk-)/.test(name))){
     $('problem').textContent='Enter a model ID, not a key or URL.';return false
   }
   if($('priceIn')){
     const input=$('priceIn').value,output=$('priceOut').value,id=active+'/'+name
     if(input!==''&&output!==''&&$('priceIn').validity.valid&&$('priceOut').validity.valid)workspace.prices={...workspace.prices,[id]:{input:Number(input),output:Number(output)}}
     else if(input===''&&output===''&&workspace.prices?.[id]){const rest={...workspace.prices};delete rest[id];workspace.prices=rest}
     else if(input!==''||output!==''){$('problem').textContent='Enter both prices, or leave both blank.';return false}
   }
   if(key)keys.set(active,key)
   const remember=$('rememberKey')
   if(remember?.checked&&key)changeSavedKey('save',active,key)
   else if(remember&&!remember.checked&&savedKeys.has(active))changeSavedKey('forget',active)
   const value=active==='Local'?models[0]:({'On device':'device:',OpenAI:'','Hugging Face':'hf:',Anthropic:'claude:',Gemini:'gemini:',DeepSeek:'deepseek:'})[active]+name
   const a=node($('applyTo')?.value)
   let chooses=false
   if($('asDefault').checked||!a){workspace.defaultModel=value;delete workspace.defaultOptions}
   if(a){
     checkpoint()
     if(a.model!==value){delete a.limit;delete a.temperature}
     a.model=value
     chooses=preferAutomatic(a)
     if($('panel').classList.contains('researchDesk')){const q=$('query')?.value;save();run();if($('query'))$('query').value=q||''}
     else show(a.id)
   }else save()
   toast('Model settings updated'+(chooses?'. With several tools, the model now chooses which to use.':''))
 })
 let active
 function select(c){
   if(c==='API')c=$('apiProvider').value
   const api=providers.includes(c)
   const mode=api?'API':choices.includes(c)?c:'Local'
   if(api)$('apiProvider').value=c
   else c=mode
   $('providerChoice').hidden=!api
   active=c;$('problem').textContent=''
   $('asDefault').closest('label').hidden=!$('applyTo').value
   if(!$('applyTo').value)$('asDefault').checked=false
   $('modal').querySelectorAll('.segments button').forEach(b=>{
     const selected=b.dataset.mode===mode
     b.classList.toggle('on',selected)
     b.setAttribute('aria-pressed',String(selected))
   })
   const hf=c==='Hugging Face'
   const initial=$('applyTo')?.value===''?workspace.defaultModel||models[0]:current()
   $('confirm').disabled=false
   if(c==='On device'){deviceSetup(initial);return}
   if(c==='Local'){$('providerFields').innerHTML='<p>No AI model: the agent searches your notes or runs text tools in your browser and returns matching passages, without writing an answer. Choose a model to get written answers.</p>';return}
   const p=providerInfo[c],remembered=savedKeys.has(c),fromEnv=envKeys.has(c)&&!remembered&&!keys.has(c),listed=!!p.list
   const preset=provider(initial)===c?modelId(initial):p.preset
   const picks=p.picks||{},picked=picks[preset]?preset:''
   $('providerFields').innerHTML=`
   <p><a href="${p.link}" target="_blank" rel="noopener noreferrer">${p.get}</a>, then paste it here.${p.advice?' '+p.advice:''}</p>
   <label class="field">${p.label}<input id="key" type="password" autocomplete="off" placeholder="${remembered?'Saved on this computer · leave blank to keep':keys.has(c)?'Key set · leave blank to keep':fromEnv?'Using '+p.env+' from the Studio server':'Paste your key'}"></label>
   ${diskSession?`<label class="check"><input id="rememberKey" type="checkbox" ${remembered||!keys.has(c)?'checked':''}> Remember on this computer (encrypted for your Windows account)</label>`:''}
   ${keys.has(c)?'<button id="forget" class="danger">Forget session key</button>':''}
   ${Object.keys(picks).length?`<label class="field">Model<select id="modelPick">${Object.entries(picks).map(([id,label])=>'<option value="'+esc(id)+'" '+(id===picked?'selected':'')+'>'+esc(label)+'</option>').join('')}<option value="" ${picked?'':'selected'}>Other model ID…</option></select></label>`:''}
   <label class="field" id="modelIdField">Model ID
   ${hf?'<select id="livePicker" aria-label="Live Hugging Face models" hidden></select>':''}
   <input type="text" id="modelName" list="suggestions" value="${esc(preset)}" placeholder="${listed?'Paste your key to load models, or type a model ID':''}" autocomplete="off"></label>
   ${hf?'<p id="availability" aria-live="polite">Checking the public Hugging Face catalog…</p><button id="suggestModel" class="outline" hidden></button>':'<datalist id="suggestions">'+(listed?p.list:models.slice(1)).map(m=>'<option value="'+esc(m)+'">').join('')+'</datalist>'}
   ${listed?'<p id="availability" class="hint" aria-live="polite"></p>':''}
   <p id="modelPrice" class="hint"></p>
   ${location.protocol!=='file:'?'<button id="testKey" class="outline">Test connection</button><p id="keyStatus" role="status"></p>':''}
   <details class="modelMore"><summary>More options</summary>
   ${listed?'<button id="loadModels" class="outline">Load all models available to my key</button>':''}
   <div class="priceFields"><label class="field">Your input price<input id="priceIn" type="number" min="0" step="any" placeholder="$ per million tokens"></label><label class="field">Your output price<input id="priceOut" type="number" min="0" step="any" placeholder="$ per million tokens"></label></div>
   <p class="hint">For costs in runs and tests, and MODEL_PRICES in deployments. Blank uses the list price where Studio knows one.</p>
   <p>Charges go to your ${providerName(c)} account.${c==='Anthropic'?' Claude models ignore the temperature setting.':''} ${diskSession?'Keys you don’t remember last until you reload.':'One key per provider, shared across Studio tabs until you reload.'} Keys never go into saved projects. ${teamSession?'Requests go through the Studio host.':'Leave the key blank to use '+p.env+' from the Studio server’s environment.'}</p></details>
   ${location.protocol==='file:'?'<p class="danger">Run node server.js and open the local URL to use cloud models.</p>':''}`
   if(hf)loadHuggingFaceModels()
   if($('modelPick')){
     $('modelIdField').hidden=!!picked
     $('modelPick').onchange=()=>{
       $('modelIdField').hidden=!!$('modelPick').value
       if($('modelPick').value)$('modelName').value=$('modelPick').value
       else{$('modelName').value='';$('modelName').focus()}
       $('modelName').dispatchEvent(new Event('input'))
     }
   }
   // Gemini model names change often: load them as soon as a key is pasted.
   if(listed&&!p.list.length)$('key').addEventListener('change',()=>{if($('key').value.trim())loadProviderModels(c)})
   const showPrice=()=>{
     const own=workspace.prices?.[c+'/'+$('modelName').value.trim()],price=own||listPrices[c+'/'+$('modelName').value.trim()]
     if($('priceIn')&&document.activeElement!==$('priceIn')&&document.activeElement!==$('priceOut')){$('priceIn').value=own?.input??'';$('priceOut').value=own?.output??''}
     $('modelPrice').textContent=price?(own?'Your price':'List price')+': $'+price.input+' input and $'+price.output+' output per million tokens. A short chat usually costs '+(price.input*0.003+price.output*0.0008<0.01?'under a cent':'about $'+(price.input*0.003+price.output*0.0008).toFixed(2))+'.':''
   }
   $('modelName').addEventListener('input',showPrice);showPrice()
   if($('testKey'))$('testKey').onclick=async()=>{
     const button=$('testKey'),status=$('keyStatus'),model=$('modelName').value.trim()
     if(!/^[\w./:-]{1,150}$/.test(model)){status.textContent='Enter a model ID first.';return}
     button.disabled=true;status.textContent='Sending a one-word test message…'
     try{
       const response=await fetch('/generate',{method:'POST',headers:studioHeaders(),signal:AbortSignal.timeout(60000),body:JSON.stringify({provider:c,model,key:$('key').value.trim()||keys.get(c),instructions:'Reply with the single word OK.',input:'Test',history:[],passages:'',limit:16})})
       const data=await response.json().catch(()=>({error:'Start the latest Studio server and reload.'}))
       if(!response.ok)throw Error(data.error)
       status.textContent='Connected · '+model+' replied. Select '+$('confirm').textContent+' to finish.'
     }catch(e){status.textContent=e.name==='TimeoutError'?'No reply within a minute. Check your connection and try again.':'Not connected · '+e.message}
     finally{button.disabled=false}
   }
   if(listed){
     $('loadModels').onclick=()=>loadProviderModels(c)
     if(hasKey(c)&&!teamSession||keys.has(c))loadProviderModels(c)
   }
   if($('forget'))$('forget').onclick=()=>{keys.delete(c);select(c)}
 }
 $('apiProvider').onchange=e=>select(e.target.value)
 $('modal').querySelectorAll('.segments button').forEach(b=>b.onclick=()=>{
   if(!b.classList.contains('on'))select(b.dataset.mode)
 })
 if($('applyTo'))$('applyTo').onchange=()=>select(provider($('applyTo').value?current():workspace.defaultModel||models[0]))
 select(provider(current()))
 $('modal').addEventListener('close',()=>{if($('key'))$('key').value=''},{once:true})
}
// Opt-in local memory stays outside project JSON, deployment bundles and team workspaces.
function deviceMemory(project,history,write=false){
 if(teamSession||project!==graph)return history
 const next=new Map(history)
 savedTeams(project,next,write)
 for(const m of project.nodes.filter(n=>n.type==='memory')){
   const key='studio-memory:'+m.id
   try{
     const text=localStorage.getItem(key)
     if(!text)continue
     const stored=JSON.parse(text),updated=[]
     for(const a of project.nodes.filter(n=>n.type==='agent'&&!n.noMemory&&provider(modelFor(n))==='On device'&&attached(n.id).includes(m))){
       const saved=stored.find(r=>r.id===a.id&&r.model===a.model)
       // Browser storage is small: the latest 50 turns are kept (the engine compacts what is sent to the model).
       if(write){
         updated.push({id:a.id,model:a.model,pairs:(history.get(a.id)||[]).slice(-50).map(pair=>pair.map(v=>v.slice(0,4000)))})
       }else if(saved&&!history.has(a.id))next.set(a.id,saved.pairs.slice(-50))
     }
     if(write)localStorage.setItem(key,JSON.stringify(updated))
   }catch{toast('Could not access saved turns in this browser.')}
 }
 return next
}
function memorySettings(m){
 if(teamSession)return
 const key='studio-memory:'+m.id
 const box=$('memorySettings')
 if(!box)return
 try{
   const enabled=localStorage.getItem(key)!==null
   box.innerHTML='<p>Optional for on-device agents. Saves up to 4,000 characters per message in this browser across restarts. Anyone using this browser profile can access them. Project exports exclude saved turns.</p><button class="outline full" id="keepTurns">'+(enabled?'Forget saved turns and disable':'Remember on this device')+'</button>'
   $('keepTurns').onclick=()=>{
     try{
       if(enabled){
         localStorage.removeItem(key)
         for(const a of graph.nodes.filter(n=>n.type==='agent'&&attached(n.id).includes(m)))historyTurns.delete(a.id)
       }else localStorage.setItem(key,'[]')
       memorySettings(m)
     }catch{toast('Browser storage is unavailable.')}
   }
 }catch{box.textContent='Browser storage is unavailable.'}
}
async function readSkillText(file){
 if(!file||file.size>96000)throw Error('Choose a skill file up to 24,000 characters.')
 const text=(await file.text()).replace(/^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/,'').trim()
 if(!text||text.length>24000)throw Error('Choose a skill file up to 24,000 characters.')
 return text
}
function importSkill(){
 let refs=[],reading=0
 const agent=make('agent',270,110,{name:'Skill assistant',systemPrompt:'',role:'Assistant',instructions:''})
 dialog('Import a Markdown skill','<p>Review these instructions before you use them. Studio sends them to the selected model. Choose supporting text explicitly. Matching passages can be sent to the model. Scripts and external integrations are excluded.</p><label class="field">Skill file<input id="importGuide" type="file" accept=".md,.txt"></label><label class="field">Instructions<textarea rows="10" id="guidePreview" maxlength="24000"></textarea></label><label class="field">Supporting notes (optional)<input multiple type="file" accept=".md,.txt,.csv" id="skillNotes"></label><p id="notesReady"></p><label class="field">Run before the model<select id="skillAction"><option>Keep input unchanged</option><option>Unique lines</option><option>Extract links</option><option>Format JSON</option><option>Word count</option></select></label><p id="guideModel">Checking available models…</p>','Create agent',()=>{
   if(reading){toast('Wait for files to finish loading.');return false}
   const guide=$('guidePreview').value.trim()
   if(!guide){toast('Add instructions first.');return false}
   const input=make('input',0,130,{value:'Ask the agent to use your skill'})
   const output=make('output',560,130)
   const skill=make('skill',270,350,{name:'Imported skill',value:'Markdown instructions',guide})
   const nodes=[agent,input,output,skill],edges=[[input.id,agent.id],[agent.id,output.id],[skill.id,agent.id]]
   function attachResource(type,name,value){
     const n=make(type,270+(nodes.length-3)*245,350,{name,value})
     nodes.push(n);edges.push([n.id,agent.id])
   }
   if(refs.length)attachResource('knowledge','Skill references',refs.join('\n\n'))
   if($('skillAction').selectedIndex>0)attachResource('skill',$('skillAction').value,$('skillAction').value)
   newProject({name:'Skill assistant',nodes,edges})
   if(modelFor(agent)===models[0]){show(agent.id);queueMicrotask(()=>setupModel(agent))}
   else run()
 })
 const label=$('guideModel'),button=$('confirm')
 button.disabled=true
 selectWriter(agent).finally(()=>{
   label.textContent=modelFor(agent)===models[0]?'Choose a model after creating the agent.':modelLabel(agent.model)
   button.disabled=false
 })
 const preview=$('guidePreview')
 const notes=$('notesReady')
 $('skillNotes').onchange=async e=>{
   const files=Array.from(e.target.files)
   reading++;refs=[];e.target.disabled=true;notes.textContent='Reading notes…'
   try{
     if(files.length>10||files.some(f=>!/[.](md|txt|csv)$/i.test(f.name))||files.reduce((a,f)=>a+f.size,0)>400000)throw Error('Use up to ten text files totaling 400 KB.')
     refs=await Promise.all(files.map(async f=>(await f.text()).split(/\n\s*\n/).map(t=>'['+f.name+'] '+t).join('\n\n')))
     notes.textContent=files.map(f=>f.name).join(', ')
   }catch(error){notes.textContent=error.message;e.target.value=''}finally{reading--;e.target.disabled=false}
 }
 $('importGuide').onchange=async e=>{
   reading++;e.target.disabled=true
   try{preview.value=await readSkillText(e.target.files[0])}
   catch(error){preview.value='';toast(error.message)}finally{reading--;e.target.disabled=false}
 }
}
const menus={
 File:[['Sparkles','Create an agent…',()=>describeBuild()],['FolderOpen','My projects',openHome],...(!teamSession&&location.protocol==='http:'?[['Upload','Local deployments',()=>deploymentManager()]]:[]),['Plus','Blank canvas',blankProject],['LayoutTemplate','New from template',templates],['FolderOpen','Open file…',()=>$('importFile').click()],['BookOpen','Import SKILL.md…',importSkill],['Upload','Import from Flowise or Agent Builder…',importForeign],['Pencil','Rename',rename],['Download','Export project…',saveAs],['Files','Compare with file…',compareWithFile]],
 Edit:[['CircleCheck','Check workflow',()=>checkWorkflow()],['WandSparkles','Improve with AI…',()=>$('improveDesign').disabled?toast('Choose an AI model for an agent first. Improve with AI uses it to suggest changes.'):improveDesign()],['Layers','Group agents…',groupAgents],['Undo2','Undo',()=>restore(undo,redo)],['Redo2','Redo',()=>restore(redo,undo)],['Workflow','Auto arrange',arrange],['Maximize','Fit to view',fit]],
 Tabs:[['Plus','New blank tab',blankProject],['Copy','Duplicate project',duplicateProject],['ChevronRight','Next tab',()=>activate((workspace.index+1)%sessions.length)],['X','Close tab',()=>closeTab(workspace.index)]],
 Settings:[['KeyRound','Keys & connections',()=>connections()],['CircleCheck','Tests & limits',openHarness],['Search','Web research',()=>searchSettings()],['BrainCircuit','Model library',()=>modelLibrary()],['ShieldCheck','Permissions',security],['Folder','Storage & exports',storageInfo]],
 Help:[['Sparkles','Quick start',guide],['CircleHelp','Canvas guide',tips]]
}
function initWorkspace(){
 $('openHarness').onclick=openHarness
 $('projects').innerHTML=icon('FolderOpen',18)
 $('projects').onclick=openHome
 // The logo returns to the project library.
 for(const b of document.querySelectorAll('main .brand')){b.title='My projects';b.setAttribute('role','link');b.tabIndex=0;b.onclick=openHome;b.onkeydown=e=>{if(e.key==='Enter')openHome()}}
 for(const [name,opts] of Object.entries(menus)){
   const b=document.createElement('button');b.textContent=name;b.onclick=()=>menu(b,opts);$('menus').append(b)
 }
 $('models').innerHTML=icon('BrainCircuit',17)+'<span>Models</span>'
 $('models').onclick=()=>modelLibrary()
 $('viewMode').onclick=()=>setView(!simpleView())
 $('models').title='Models and API keys';$('security').title='Permissions';$('security').setAttribute('aria-label','Permissions');$('run').title='Run workflow'
 $('newTab').innerHTML=icon('Plus',17);$('newTab').onclick=blankProject;configureNavigation()
 $('guide').innerHTML=icon('Sparkles',16)+'Quick start';$('guide').onclick=guide;$('guide').hidden=true
 $('compactView').innerHTML=icon('Layers',18)
 $('library').hidden=mobile();library();show(mobile()?undefined:selected,false);fit()
 window.onresize=fit
 function localLink(){
   if(location.hash==='#research'){history.replaceState(null,'',location.pathname);openPaperDesk();return}
   if(location.hash==='#business'){history.replaceState(null,'',location.pathname);openHome();templates();return}
   if(location.hash==='#build'){history.replaceState(null,'',location.pathname);openHome();describeBuild();return}
   if(location.hash==='#smart'){
     history.replaceState(null,'',location.pathname)
     const index=workspace.projects.findIndex(p=>p.name==='Smart museum'&&p.nodes.some(n=>n.type==='decision'))
     if(index<0)newProject(smartMuseum());else activate(index)
     run();if($('query'))$('query').value=sample()
     return
   }
   if(location.hash!=='#local')return
   history.replaceState(null,'',location.pathname)
   if(teamSession){openHome();return}
   const i=workspace.projects.findIndex(g=>g.name==='On-device assistant'&&g.nodes.some(m=>m.type==='agent'&&provider(modelFor(m))==='On device'))
   if(i<0)newProject(localAssistant())
   else activate(i)
 }
 window.addEventListener('hashchange',localLink)
 if(['#local','#smart','#build','#business','#research'].includes(location.hash))localLink()
 else if(firstRun||graph.placeholder||location.hash==='#home')openHome()
}


function profileValues(agent){
 return {model:modelFor(agent),temperature:agent.temperature??'',limit:agent.limit??''}
}
function saveProfile(agent){
 dialog('Save model preset','<p>'+esc(modelLabel(agent.model))+' · Includes temperature and output settings. No credentials are saved.</p><label class="field">Preset name<input id="profileName" maxlength="60" value="'+esc(modelLabel(agent.model))+'"></label><p class="danger" id="profileError"></p>','Save preset',()=>{
   const name=$('profileName').value.trim()
   const list=workspace.presets??=[]
   if(!name||list.some(p=>p.name===name)){$('profileError').textContent='Choose a unique preset name.';return false}
   if(!/^[\w./:-]{1,160}$/.test(agent.model)||/^(hf_|sk-)/.test(modelId(agent.model))){$('profileError').textContent='Check the model ID.';return false}
   list.push({name,...profileValues(agent)})
   save();toast('Saved to model library')
 })
}
function modelLibrary(target=node(selected)){
 const agents=graph.nodes.filter(n=>n.type==='agent'||n.type==='decision')
 const list=workspace.presets||[]
 if(!list.length)return setupModel(target)
 dialog('Model library','<label class="field">Apply to<select id="presetAgent">'+agents.map(a=>'<option value="'+a.id+'" '+(a===target?'selected':'')+'>'+esc(a.name)+'</option>').join('')+'<option value="">New agents only</option></select></label><p>Choose a preset to apply a copy. Keys are managed separately for this session.</p>'+
 list.map((item,i)=>'<div class="preset"><button data-preset="'+i+'" class="choice">'+icon('BrainCircuit')+'<span>'+esc(item.name)+'<small>'+esc(modelLabel(item.model))+' · '+esc(item.limit||'Default')+' tokens</small></span></button><button data-forget="'+i+'" aria-label="Remove preset '+esc(item.name)+'">'+icon('Trash2',16)+'</button></div>').join('')+
 '<button class="outline full" id="configureProvider">Configure model or API key</button>')
 const current=()=>node($('presetAgent').value)
 $('configureProvider').onclick=()=>setupModel(current()||null)
 $('modal').querySelectorAll('[data-preset]').forEach(b=>b.onclick=()=>{
   const a=current(),profile=profileValues(list[+b.dataset.preset])
   $('modal').close()
   if(a){checkpoint();Object.assign(a,profile);show(a.id)}
   else{workspace.defaultModel=profile.model;workspace.defaultOptions=profile;save()}
   toast('Preset applied')
 })
 $('modal').querySelectorAll('[data-forget]').forEach(b=>b.onclick=()=>{
   const a=current()
   if(!confirm('Remove this saved model preset? Agents using a copy will keep their settings.'))return
   list.splice(+b.dataset.forget,1);save();modelLibrary(a)
 })
}
function autonomousServices(g){
 return g?.nodes.some(n=>n.type==='agent'&&n.toolMode==='Autonomous')?['autonomous web search, downloads and read-only tools']:[]
}
function testAutonomous(signal,counts={models:0},spend=costMeter(),activity){
 return (n,payload,event,run)=>requestAutonomous(n,payload,signal,{run,counts,spend,activity,testing:true})
}
async function openHarness(fromDeploy=false){
 if(busy)return
 await askForServices(graph)
 const modelsUsed=[...new Set(graph.nodes.filter(n=>['agent','decision'].includes(n.type)).map(n=>modelFor(n)).filter(m=>m!==models[0]))]
 const online=graph.nodes.filter(n=>n.type==='tool'&&!['Table lookup','Case check','CSV profile','Custom tool'].includes(n.value)).map(n=>n.mcpName||n.value)
 const baseline=graph.revisedFrom&&workspace.projects.find(p=>p.id===graph.revisedFrom&&p!==graph)
 const baselineOnline=baseline?baseline.nodes.filter(n=>n.type==='tool'||['agent','decision'].includes(n.type)&&cloudModel(modelFor(n))).map(n=>n.type==='tool'?n.name:modelLabel(modelFor(n))):[]
 const external=[...new Set([...modelsUsed.filter(m=>provider(m)!=='On device').map(modelLabel),...online,...baselineOnline,...autonomousServices(graph),...autonomousServices(baseline)])]
 const cases=workflowDefaults(graph)
 const budget=graph.budget||{}
 dialog('Tests & limits · '+esc(graph.name),'<div id="harness"><p>Set limits for every run, then test this workflow with fresh memory. Tests stop at the first human review and show its draft.</p>'+
   '<div class="hLimits">'+['models','tools'].map(k=>'<label class="field">'+(k==='models'?'Model calls':'Tool calls')+' per run<input type="number" min="0" max="500" id="cap'+k+'" value="'+esc(budget[k])+'" placeholder="No additional limit"></label>').join('')+'</div>'+
   '<small>0 blocks calls. Blank keeps the workflow defaults. Limits also apply after deployment.</small><details class="hAdvanced"><summary>Context, recovery and evaluation</summary><div class="hLimits"><label class="field">Context limit per call (characters)<input id="capcontext" type="number" min="100" max="75000" placeholder="Model default" value="'+esc(budget.context)+'"></label><label class="field">Additional model attempts<select id="capretries">'+[0,1,2].map(i=>'<option '+(budget.retries===i?'selected':'')+'>'+i+'</option>').join('')+'</select></label><label class="field">Target duration per test (seconds)<input id="timeGoal" type="number" min="1" max="600" value="'+esc(graph.evaluation?.seconds)+'" placeholder="No target"></label><label class="field">Cost per call for models without a known price ($)<input id="callPrice" type="number" min="0" step="any" value="'+esc(graph.evaluation?.price)+'" placeholder="Optional"></label></div><p>Context counts instructions, input, references and memory. Oversized calls stop. Retries count toward your budget and may incur charges. Costs use token counts and list prices for Claude models, and your rate for other cloud models. Use In order to check one phrase per line, ignoring case.</p></details><h3>Test cases</h3><p class="hint">Up to 200 cases. AI judge asks a model whether the answer meets the expectation you describe, for answers that can be worded many ways.</p><div id="testRows"></div><div class="rowActions"><button class="outline" id="moreTests">+ Add case</button> <button class="outline" id="importChats" title="Import transcripts.jsonl downloaded from a deployed agent">Import chats</button><input type="file" id="chatFile" accept=".jsonl,.json,.txt" hidden> <button class="outline" id="importCsv" title="Columns: input, expected, check">Import CSV</button><input type="file" id="csvFile" accept=".csv,.txt" hidden> <button class="outline" id="exportCsv">Export CSV</button></div><label class="field">Compare with another model or original workflow · compare pass rate, time and cost<select id="compareModel"><option value="">No comparison</option>'+(baseline?'<option selected value="@original">Original workflow &middot; '+esc(baseline.name)+'</option>':'')+planningModels().filter(m=>!modelsUsed.includes(m)).map(m=>'<option value="'+esc(m)+'">'+esc(modelLabel(m))+'</option>').join('')+'</select></label><label class="field">AI judge model · use a capable model; small models misjudge<select id="judgeModel"><option value="">Default model, or this project’s first AI model</option>'+[...new Set([...modelsUsed,...planningModels()])].map(m=>'<option value="'+esc(m)+'" '+(graph.evaluation?.judge===m?'selected':'')+'>'+esc(modelLabel(m))+'</option>').join('')+'</select></label>'+
   '<p>Saving includes test inputs and expectations in project files. Results stay in this dialog unless downloaded.</p>'+
   (external.length?'<label class="check"><input type="checkbox" id="agreeTests"> Allow online calls for this batch to '+esc(external.join(', '))+'. Inputs, model instructions, documents and results may be shared. Charges may apply.</label>':'')+
   '<p id="testStatus" role="status"></p><div id="testResults"></div><button hidden id="downloadTests" class="outline">Download results</button></div>',fromDeploy===true?'Save and return to Deploy':'Save settings',()=>{
     try{
       const data=read()
       checkpoint()
       graph.budget=data.budget;graph.evaluation=data.evaluation;graph.testCases=data.testCases.filter(t=>t.input)
       save();toast('Harness settings saved')
       if(fromDeploy===true)$('modal').addEventListener('close',()=>deploy(),{once:true})
     }catch(e){$('testStatus').textContent=e.message;return false}
   })
 $('testStatus').insertAdjacentHTML('beforebegin',evolutionControls(graph))
 const root=$('testRows'),status=$('testStatus'),results=$('testResults'),downloadButton=$('downloadTests')
 function append(t={}){
   const row=document.createElement('div')
   row.className='hCase'
   row.innerHTML='<textarea rows="2" aria-label="Test input" placeholder="Input">'+esc(t.input)+'</textarea><select aria-label="Check type">'+['Contains','Equals','Excludes','In order','Valid JSON','Source passage','Cited synthesis','AI judge'].map(v=>'<option '+(t.match===v?'selected':'')+'>'+v+'</option>').join('')+'</select><textarea rows="2" aria-label="Expected output" placeholder="Expected text">'+esc(t.expected)+'</textarea><button title="Remove case">×</button>'
   const select=row.children[1],expected=row.children[2]
   const update=()=>{
     expected.disabled=['Valid JSON','Source passage','Cited synthesis'].includes(select.value)
     expected.placeholder=expected.disabled?'No expected text needed':select.value==='In order'?'One phrase per line':select.value==='AI judge'?'What a good answer must do, e.g. says returns take 30 days and asks for the receipt':'Expected text'
   }
   select.onchange=update;update()
   row.lastChild.onclick=()=>{row.remove();$('moreTests').disabled=false;invalidate()}

   root.append(row);$('moreTests').disabled=root.children.length>=200
 }
 cases.forEach(append)
 function invalidate(){
   if(!results.children.length)return
   status.textContent='Test settings changed. Run again to update results.'
   results.replaceChildren()
   downloadButton.hidden=true
 }
 $('harness').addEventListener('input',e=>{if(e.target.id!=='agreeTests')invalidate()})
 $('moreTests').onclick=()=>{append();invalidate()}
 $('importChats').onclick=()=>$('chatFile').click()
 $('chatFile').onchange=async e=>{
   const file=e.target.files[0]
   e.target.value=''
   if(!file)return
   try{
     if(file.size>50000000)throw Error('Choose a transcript file under 50 MB.')
     const room=200-[...root.children].filter(r=>r.children[0].value.trim()).length
     if(room<=0)throw Error('Remove a case first. Tests hold up to 200 cases.')
     const existing=new Set([...root.children].map(r=>r.children[0].value.trim().toLowerCase().replace(/\s+/g,' ')))
     const {cases,turns}=createWorkflow.chatCases(await file.text(),200)
     const fresh=cases.filter(c=>!existing.has(c.input.toLowerCase().replace(/\s+/g,' '))).slice(0,room)
     if(!turns)throw Error('No chats found. Choose transcripts.jsonl downloaded from a deployed agent or from Operations.')
     if(!fresh.length)throw Error('These chats are already in your tests.')
     for(const r of [...root.children])if(!r.children[0].value.trim()&&!r.children[2].value.trim())r.remove()
     for(const c of fresh){
       append({input:c.input,match:'Contains',expected:''})
       root.lastChild.children[0].title=(c.rating==='down'?'Rated not helpful':c.rating==='up'?'Rated helpful':'Not rated')+(c.note?': '+c.note:'')+(c.answer?'\nEarlier answer: '+c.answer.slice(0,600):'')
     }
     const poor=fresh.filter(c=>c.rating==='down').length
     invalidate()
     status.textContent='Imported '+fresh.length+' chat'+(fresh.length===1?'':'s')+(poor?', '+poor+' rated not helpful':'')+'. Add the text each answer should contain, or remove cases you do not need. Chats can include personal details: review them before saving.'
   }catch(err){status.textContent=err.message}
 }

 $('importCsv').onclick=()=>$('csvFile').click()
 $('csvFile').onchange=async e=>{
   const file=e.target.files[0]
   e.target.value=''
   if(!file)return
   try{
     if(file.size>5000000)throw Error('Choose a CSV file under 5 MB.')
     const rows=parseCsv(await file.text()).filter(r=>r.some(v=>v.trim()))
     const head=rows[0]?.map(h=>h.trim().toLowerCase())||[]
     const at=name=>head.indexOf(name)
     const hasHeader=at('input')>=0
     const body=hasHeader?rows.slice(1):rows
     const checks=['Contains','Equals','Excludes','In order','Valid JSON','Source passage','Cited synthesis','AI judge']
     const room=200-[...root.children].filter(r=>r.children[0].value.trim()).length
     if(!body.length)throw Error('No rows found. Use columns input, expected and check.')
     for(const r of [...root.children])if(!r.children[0].value.trim()&&!r.children[2].value.trim())r.remove()
     const added=body.slice(0,room).map(r=>{
       const input=r[hasHeader?at('input'):0]||'',expected=r[hasHeader?at('expected'):1]||'',check=(r[hasHeader?at('check'):2]||'').trim()
       return {input:input.trim(),expected,match:checks.find(c=>c.toLowerCase()===check.toLowerCase())||(expected.trim()?'Contains':'Contains')}
     }).filter(c=>c.input)
     added.forEach(append)
     invalidate()
     status.textContent='Imported '+added.length+' case'+(added.length===1?'':'s')+(body.length>room?'. Skipped '+(body.length-room)+' over the 200-case limit.':'.')
   }catch(err){status.textContent=err.message}
 }
 $('exportCsv').onclick=()=>{
   const cell=v=>'"'+String(v??'').replaceAll('"','""')+'"'
   download('test-cases.csv',['input,expected,check',...[...root.children].map(r=>[r.children[0].value,r.children[2].value,r.children[1].value].map(cell).join(','))].join('\r\n'))
 }
 function read(){
   const budget={}
   for(const k of ['tools','models']){
     const el=$('cap'+k)
     if(!el.validity.valid)throw Error('Use whole numbers between 0 and 500.')
     if(el.value!=='')budget[k]=+el.value
   }
   const testCases=Array.from(root.children,r=>({input:r.children[0].value,match:r.children[1].value,expected:r.children[2].disabled?'':r.children[2].value}))
   if(testCases.some(t=>!t.input.trim()&&(t.expected.trim()||t.input)))throw Error('Enter a question for each test or remove the incomplete case.')
   if(testCases.some(t=>t.input.trim()&&t.match==='AI judge'&&!t.expected.trim()))throw Error('Describe what a good answer must do for each AI judge case.')
   for(const id of ['capcontext','timeGoal','callPrice'])if(!$(id).validity.valid)throw Error('Review context, time and cost settings.')
   if($('capcontext').value)budget.context=Number($('capcontext').value)
   if(+$('capretries').value)budget.retries=Number($('capretries').value)
   return {budget,testCases,evaluation:{seconds:$('timeGoal').value,price:$('callPrice').value,...($('judgeModel').value?{judge:$('judgeModel').value}:{})}}
 }
 let control
 const launch=document.createElement('button')
 launch.id='runTests';launch.className='outline';launch.textContent='Run tests'
 $('confirm').before(launch)
 $('modal').addEventListener('close',()=>control?.abort(),{once:true})
 launch.onclick=async()=>{
   if(control){control.abort();return}
   const locked=[...$('harness').querySelectorAll('button,input,select,textarea'),$('confirm')].filter(el=>!el.disabled)
   const sets=[]
   try{
     const data=read()
     if(!data.testCases.length||data.testCases.some(c=>!c.input.trim()))throw Error('Enter input for each case.')
     if(external.length&&!$('agreeTests').checked)throw Error('Review online access before running the batch.')
     const other=$('compareModel').value,skill=$('evolveSkill')?.value
     let proposal
     if(skill&&other)throw Error('Select No comparison first. Skill improvement compares the candidate automatically.')
     if(skill&&graph.nodes.some(n=>n.type==='action'||n.type==='tool'&&studioSecurity().approvalNeeded(n)))throw Error('Use a test workflow without write actions for automatic improvement.')
     const variants=[{label:modelsUsed.length===1?modelLabel(modelsUsed[0]):'Current models',graph:{...structuredClone(graph),budget:data.budget}}]
     if(other==='@original'&&baseline){
       variants[0].label='Revised'
       variants.push({label:'Original',graph:structuredClone(baseline)})
     }else if(other)variants.push({label:modelLabel(other),graph:withModel({...structuredClone(graph),budget:data.budget},other)})
     for(const v of variants){v.graph=withLibrary(v.graph);createWorkflow(v.graph).plan()}
     control=new AbortController()
     const signal=control.signal
     locked.forEach(el=>el.disabled=true)
     results.replaceChildren();downloadButton.hidden=true;launch.textContent='Stop'
     for(const v of variants){
       const records=new Array(data.testCases.length)
       // On-device models handle one request at a time. Cloud batches run four cases at once.
       const width=v.graph.nodes.some(n=>['agent','decision'].includes(n.type)&&provider(modelFor(n))==='On device')?1:4
       let next=0,done=0
       const heading=document.createElement('h3')
       heading.textContent=v.label
       if(variants.length>1)results.append(heading)
       const box=document.createElement('div');results.append(box)
       const flow=createWorkflow(v.graph)
       async function worker(){
         while(next<data.testCases.length){
           const i=next++,c=data.testCases[i]
           signal.throwIfAborted()
           const result={...c,model:v.label,models:0,tools:0,steps:[]},meter=costMeter()
           const start=performance.now()
           try{
             const iterator=flow.execute(c.input,new Map(),{
               autonomous:testAutonomous(signal,result,meter),
               signal,script:runScript,search:publicSearch,mcp:requestMcp,http:requestHttp,builtin:requestBuiltin,action:noAction,
               generate:r=>{result.models++;return generateAnswer(r,null,signal,false,meter)},
               lookupStarted:()=>result.tools++,
               finish:(n,state)=>result.steps.push(n.name+' · '+state)
             })
             const response=await iterator.next()
             if(!response.done)await iterator.return()
             result.draft=!response.done
             result.output=response.done?response.value.answer:response.value.draft
             if(c.match==='AI judge'){const verdict=await judgeAnswer(c,result.output,signal,meter,data.evaluation.judge);result.status=verdict.pass?'Pass':'Fail';result.reason=verdict.reason}
             else result.status=checkExpectation(c,result.output)
           }catch(e){
             signal.throwIfAborted()
             result.status='Error';result.output=e.message
           }
           result.ms=Math.round(performance.now()-start)
           result.tokens={input:meter.input,output:meter.output}
           if(meter.input||meter.output||meter.unpriced)result.estimatedCostUSD=Number((meter.usd+(data.evaluation.price!==''?meter.unpriced*Number(data.evaluation.price):0)).toFixed(6))
           if(meter.unpriced&&data.evaluation.price==='')result.unpricedCalls=meter.unpriced
           if(data.evaluation.seconds&&result.ms>1000*data.evaluation.seconds&&result.status!=='Error'){result.status='Fail';result.overTime=true}
           records[i]=result
           const detail=document.createElement('details')
           detail.open=result.status!=='Pass'&&data.testCases.length<=20
           detail.innerHTML='<summary>'+esc(result.status)+' · Case '+(i+1)+(result.draft?' · Draft only':'')+' · '+result.models+' model calls · '+result.tools+' tool calls · '+result.ms+' ms'+(result.overTime?' · Too slow':'')+(result.estimatedCostUSD!=null?' · Est. USD '+result.estimatedCostUSD+(result.unpricedCalls?' + '+result.unpricedCalls+' unpriced':''):'')+'</summary>'+(result.reason?'<p>Judge · '+esc(result.reason)+'</p>':'')+'<pre>'+esc(result.output)+'</pre><small>'+esc(result.steps.join(' → '))+'</small>'
           detail.style.order=i;box.append(detail)
           status.textContent=v.label+' · '+(++done)+' of '+data.testCases.length+' cases done…'
         }
       }
       box.style.display='flex';box.style.flexDirection='column'
       await Promise.all(Array.from({length:Math.min(width,data.testCases.length)},worker))
       sets.push({label:v.label,records})
       if(skill&&sets.length===1){
         status.textContent='Reviewing failures and improving the skill...'
         proposal=await evolveSkill(v.graph,skill,records,signal)
         if(proposal.copy)variants.push({label:'Candidate',graph:withLibrary(proposal.copy)})
       }
     }
     const summary=sets.map(s=>batchSummary(s.label,s.records))
     status.textContent=summary.map(s=>s.text).join(' | ')
     if(sets.length>1){
       const table=document.createElement('table');table.className='compareTable'
       table.innerHTML='<tr><th>Version</th><th>Passed</th><th>Failed</th><th>Avg time</th><th>Avg cost per chat</th></tr>'+summary.map(s=>'<tr><td>'+esc(s.label)+'</td><td>'+s.passed+' of '+s.total+'</td><td>'+s.failed+'</td><td>'+(s.ms/1000).toFixed(1)+' s</td><td>'+(s.cost==null?'—':'$'+s.cost.toFixed(4))+'</td></tr>').join('')
       results.prepend(table)
     }
     signal.throwIfAborted()
     if(proposal?.note)status.textContent+=' '+proposal.note
     if(proposal?.copy)recordEvolution(proposal,data,betterSkill(sets[0].records,sets[1].records))
     const records=sets[0].records
     const tested={...graph,budget:data.budget,evaluation:data.evaluation,testCases:data.testCases}
     session().lastCheck={signature:JSON.stringify(tested),total:records.length,passed:records.filter(r=>r.status==='Pass').length,failed:records.filter(r=>r.status==='Fail'||r.status==='Error').length,drafts:records.filter(r=>r.draft).length,cost:summary[0].cost,ms:summary[0].ms}
     downloadButton.hidden=false
     downloadButton.onclick=()=>download('harness-results.json',JSON.stringify(sets.flatMap(s=>s.records),null,2))
   }catch(e){status.textContent=control?.signal.aborted?'Stopped':e.message}
   finally{
     launch.textContent='Run tests';locked.forEach(el=>el.disabled=false);control=null
     if($('agreeTests'))$('agreeTests').checked=false
   }
 }
}
function checkExpectation(c,output){return createWorkflow.checkExpectation(c,output)}

// Adds the projects a workflow calls as tools, and the ones they call, for deployment.
function withLibrary(g){
 const all=[...workspace.projects,...workspace.closed],library={},queue=[g]
 while(queue.length){
   const p=queue.shift()
   for(const t of p.nodes.filter(n=>n.type==='tool'&&n.value==='Workflow')){
     if(library[t.flow]||t.flow===g.id)continue
     const sub=all.find(x=>x.id===t.flow)
     if(sub){library[t.flow]=sub;queue.push(sub)}
   }
 }
 return Object.keys(library).length?{...g,library}:g
}
function workflowDefaults(g){
 const paper=g.nodes.some(n=>n.type==='tool'&&n.value==='Paper search')&&g.nodes.some(n=>n.behavior==='Report')
 const agents=g.nodes.filter(n=>n.type==='agent')
 const notes=agents.length===1&&modelFor(agents[0])===models[0]&&!g.nodes.some(n=>['tool','function'].includes(n.type))
   ?g.nodes.find(n=>n.type==='knowledge'&&n.value?.trim()&&g.edges.some(([from,to])=>from===n.id&&to===agents[0].id)):null
 const sample=webExample(g)||g.sample||notes?.value.trim().split(/\s+/).slice(0,5).join(' ')||'Hello'
 const inputs=g.examples?.length?g.examples.slice(0,5):[sample]
 const synthesis=paper&&agents.some(n=>n.behavior==='Report'&&modelFor(n)!==models[0]&&!/0\.5B/i.test(modelFor(n)))
 const cases=g.testCases?.length?g.testCases.slice(0,200):inputs.map(input=>({input,match:notes?'Source passage':synthesis?'Cited synthesis':'Contains',expected:''}))
 return cases.map(t=>paper&&!t.expected&&t.match==='Contains'?{...t,match:'In order',expected:'## Sources\n[1]\nhttps://'}:{...t})
}
function testDisclosure(g){
 const services=new Set(autonomousServices(g))
 for(const n of g.nodes){
   if(['agent','decision'].includes(n.type)&&cloudModel(modelFor(n)))services.add(provider(modelFor(n)))
   if(n.type==='tool'&&!['Table lookup','Case check','CSV profile','Custom tool'].includes(n.value))services.add(n.value==='Paper search'?'OpenAlex / Crossref':n.value==='Web research'?(n.searchProvider==='Tavily'||n.searchProvider!=='Public sources'&&hasKey('Tavily')?'Tavily':'Wikipedia / Google News'):n.mcpName||n.value)
 }
 if(!services.size)return 'Runs locally with fresh memory.'
 return 'Running sends data to '+[...services].join(', ')+(services.size===1&&services.has('OpenAlex / Crossref')?'. Use public topics only.':'. Check inputs before running. Charges may apply.')
}
function quickTest(box){
 const launch=box.querySelector('#testBeforeDeploy'),edit=box.querySelector('#configureTests'),status=box.querySelector('#releaseCheck')
 const samples=workflowDefaults(graph)
 const summary=document.createElement('p')
 summary.textContent=(samples.length===1?'Test question · '+samples[0].input:samples.length+' test cases')+(samples[0]?.match==='Source passage'?' · Checks for a matching passage':samples[0]?.match==='Cited synthesis'?' · Checks for a written report citing at least two linked abstracts':'')+' · '+testDisclosure(graph)
 launch.before(summary)
 if(samples.length>1){const preview=document.createElement('details');preview.innerHTML='<summary>View test inputs</summary>'+samples.map(c=>'<p>'+esc(c.input)+'</p>').join('');launch.before(preview)}
 edit.onclick=()=>{$('modal').addEventListener('close',()=>openHarness(true),{once:true});$('modal').close()}
 let control
 launch.onclick=async()=>{
   if(control){control.abort();return}
   const project=structuredClone(graph),tab=session()
   const abort=control=new AbortController(),signal=abort.signal
   const stop=()=>abort.abort()
   $('modal').addEventListener('close',stop,{once:true})
   const observer=new MutationObserver(()=>{if(!box.isConnected)stop()})
   observer.observe($('modal'),{subtree:true,childList:true})
   launch.textContent='Stop test';edit.disabled=true
   status.classList.remove('danger')
   box.querySelectorAll('.quickResult').forEach(el=>el.remove())
   const result={signature:JSON.stringify(project),passed:0,failed:0,total:samples.length,drafts:0}
   delete tab.lastCheck
   try{
     const workflow=createWorkflow(project)
     workflow.plan()
     for(const [i,c] of samples.entries()){
       signal.throwIfAborted()
       status.textContent='Running test '+(i+1)+' of '+samples.length+'…'
       const start=performance.now()
       let output='',label
       try{
         const it=workflow.execute(c.input,new Map(),{signal,autonomous:testAutonomous(signal,undefined,undefined,(n,text)=>{if(!signal.aborted)status.textContent=n.name+' - '+text}),script:runScript,search:publicSearch,mcp:requestMcp,http:requestHttp,builtin:requestBuiltin,action:noAction,
           generate:r=>generateAnswer(r,null,signal),activity:(n,text)=>{if(!signal.aborted)status.textContent=n.name+' · '+text}})
         const reply=await it.next()
         if(!reply.done){result.drafts++;await it.return()}
         output=reply.done?reply.value.answer:reply.value.draft
         label=c.match==='AI judge'?((await judgeAnswer(c,output,signal)).pass?'Pass':'Fail'):checkExpectation(c,output)
         if(project.evaluation?.seconds&&performance.now()-start>1000*Number(project.evaluation.seconds))label='Fail'
         if(label==='Inspect')label=output?.trim()?'Completed':'Fail'
       }catch(e){signal.throwIfAborted();label='Error';output=e.message}
       if(label==='Pass')result.passed++
       if(label==='Fail'||label==='Error')result.failed++
       const detail=document.createElement('details')
       detail.className='quickResult';detail.open=label==='Error'||label==='Fail'
       detail.innerHTML='<summary>'+label+' · '+((performance.now()-start)/1000).toFixed(1)+' s · View output</summary><pre>'+esc(output)+'</pre>'
       box.append(detail)
     }
     tab.lastCheck=result
     status.textContent=testSummary(result)
     status.classList.toggle('danger',!!result.failed)
   }catch(e){status.textContent=signal.aborted?'Test stopped.':e.message}
   finally{
     observer.disconnect();$('modal').removeEventListener('close',stop)
     control=null;launch.textContent='Run workflow tests';edit.disabled=false
   }
 }
}
function testSummary(test){
 const ungraded=test.total-test.failed-test.passed
 return test.passed+' passed · '+test.failed+' failed'+(ungraded?' · '+ungraded+' completed without expectations':'')+(test.drafts?' · '+test.drafts+' stopped at review':'')+(test.ms?' · '+(test.ms/1000).toFixed(1)+' s per chat':'')+(test.cost!=null?' · about $'+test.cost.toFixed(4)+' per chat':'')
}
// Layout for a flow that does not validate yet: each step goes one column after its furthest connected predecessor.
function connectedLayers(){
 const flow=graph.nodes.filter(n=>!config(n)&&n.type!=='note'),depth=new Map(flow.map(n=>[n.id,0]))
 for(let pass=0;pass<flow.length;pass++){
   let changed=false
   for(const [a,b] of graph.edges)if(depth.has(a)&&depth.has(b)&&depth.get(b)<depth.get(a)+1&&depth.get(a)+1<flow.length){depth.set(b,depth.get(a)+1);changed=true}
   if(!changed)break
 }
 const layers=[]
 for(const n of flow)(layers[depth.get(n.id)]??=[]).push(n)
 return layers.filter(Boolean)
}
// Simple view hides settings most agents do not need. It changes what is shown, never what runs.
const simpleView=()=>workspace.view!=='advanced'
function setView(simple){
 workspace.view=simple?'simple':'advanced'
 persistProjects()
 document.body.classList.toggle('simpleView',simple)
 $('viewMode').innerHTML=icon('SlidersHorizontal',16)+(simple?'Simple view':'Advanced view')
 library()
 if(selected&&node(selected)&&mode==='edit')show(selected)
 toast(simple?'Simple view · advanced settings are hidden but still apply':'Advanced view · all settings shown')
}
// RFC 4180 style: quoted fields may contain commas, quotes ("") and line breaks.
function parseCsv(text){
 const rows=[];let row=[],field='',quoted=false
 for(let i=0;i<text.length;i++){
   const ch=text[i]
   if(quoted){
     if(ch==='"'&&text[i+1]==='"'){field+='"';i++}
     else if(ch==='"')quoted=false
     else field+=ch
   }else if(ch==='"'&&!field)quoted=true
   else if(ch===',')row.push(field),field=''
   else if(ch==='\n'||ch==='\r'){if(ch==='\r'&&text[i+1]==='\n')i++;row.push(field);rows.push(row);row=[];field=''}
   else field+=ch
 }
 if(field||row.length){row.push(field);rows.push(row)}
 return rows
}
// A copy of the project with every AI step on another model, for side-by-side tests.
function withModel(g,model){
 for(const n of g.nodes)if(['agent','decision'].includes(n.type)&&modelFor(n)!==models[0]){n.model=model;delete n.limit;delete n.temperature}
 for(const p of Object.values(g.library||{}))withModel(p,model)
 return g
}
// Asks a model whether an answer meets the expectation. Uses the default model, or the project's first AI model.
async function judgeAnswer(c,output,signal,meter,chosen){
 const judge=[chosen||graph.evaluation?.judge,workspace.defaultModel,...graph.nodes.filter(n=>['agent','decision'].includes(n.type)).map(n=>modelFor(n))].find(m=>m&&m!==models[0])
 if(!judge)throw Error('AI judge needs an AI model. Set a default model in Models.')
 const reply=await generateAnswer({provider:provider(judge),model:modelId(judge),history:[],passages:'',temperature:0,limit:300,
   instructions:'You check answers from an AI assistant. Decide whether the answer meets the expectation. Judge only what the expectation asks for. Reply with JSON only: {"pass":true or false,"reason":"one short sentence"}.',
   input:'Question:\n'+c.input.slice(0,4000)+'\n\nExpectation:\n'+c.expected.slice(0,4000)+'\n\nAnswer:\n'+String(output).slice(0,12000),
   json:{name:'verdict',schema:{type:'object',properties:{pass:{type:'boolean'},reason:{type:'string'}},required:['pass','reason'],additionalProperties:false}}},null,signal,false,meter)
 const raw=String(reply).replace(/<think>[\s\S]*?<\/think>/gi,'')
 let verdict
 try{verdict=JSON.parse(raw.slice(raw.indexOf('{'),raw.lastIndexOf('}')+1))}catch{}
 if(typeof verdict?.pass!=='boolean')throw Error('The AI judge did not return a verdict. Try a larger model.')
 return {pass:verdict.pass,reason:String(verdict.reason||'').slice(0,300)}
}
function batchSummary(label,records){
 const priced=records.filter(r=>r.estimatedCostUSD!=null)
 const s={label,total:records.length,passed:records.filter(r=>r.status==='Pass').length,failed:records.filter(r=>['Fail','Error'].includes(r.status)).length,
   inspect:records.filter(r=>r.status==='Inspect').length,ms:records.reduce((t,r)=>t+r.ms,0)/Math.max(1,records.length),
   cost:priced.length?priced.reduce((t,r)=>t+r.estimatedCostUSD,0)/priced.length:null}
 s.text=label+': '+s.passed+' passed · '+s.failed+' failed'+(s.inspect?' · '+s.inspect+' without expectations':'')+' · '+(s.ms/1000).toFixed(1)+' s avg'+(s.cost!=null?' · about $'+s.cost.toFixed(4)+' per chat':'')
 return s
}
