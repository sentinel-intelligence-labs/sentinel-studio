// Tab state stays in the page. Only project definitions and preferences are persisted.
let messages=[],historyTurns=new Map(),traces=[],controller
const sessions=workspace.projects.map(()=>({}))
const session=()=>sessions[workspace.index]
function renderTabs(){
 const tabs=$('tabs'),previous=tabs.scrollLeft
 tabs.innerHTML=workspace.projects.map((g,i)=>`<div class="tab ${workspace.index===i?'current':''}"><button title="${esc(g.name)}">${icon('Workflow',15)}<span>${esc(g.name)}</span></button><button title="Close tab">${icon('X',13)}</button></div>`).join('')
 Array.from(tabs.children).forEach((el,i)=>{
   el.firstChild.onclick=()=>{if(i!==workspace.index)activate(i)}
   el.firstChild.title=editHint(workspace.projects[i].name,'name')
   el.firstChild.setAttribute('aria-current',i===workspace.index?'page':'false')
   el.firstChild.ondblclick=()=>{if(i===workspace.index)rename()}
   el.lastChild.setAttribute('aria-label','Close '+workspace.projects[i].name+' tab')
   el.lastChild.onclick=()=>closeTab(i)
 })
 tabs.scrollLeft=previous
 document.title=graph.name+' · Sentinel Studio'
}
function stash(){
 Object.assign(session(),{undo,redo,messages,historyTurns,traces,compact:$('compactView').getAttribute('aria-pressed')==='true'})
}
function activate(index,remember=true){
 if(busy)return
 if(remember)stash()
 workspace.index=index
 graph=workspace.projects[index]
 const s=session()
 undo=s.undo||[];redo=s.redo||[];messages=s.messages||[];historyTurns=s.historyTurns||new Map();traces=s.traces||[]
 $('filter').value='';library()
 $('compactView').setAttribute('aria-pressed',String(!!s.compact))
 drag=null
 if(mobile())$('library').hidden=true
 closeRun()
 show(mobile()?undefined:graph.nodes.find(n=>n.type==='agent')?.id,false);fit()
 $('tabs').children[index].scrollIntoView({block:'nearest',inline:'nearest'})
}
// Agents from Flowise exports or OpenAI Agent Builder code (web/runtime/importers.js), one project per flow.
function importForeign(){
 if(busy)return
 let fileName
 dialog('Import from another builder','<p>Bring agents over from <b>Flowise</b>: the JSON from Export in a flow, or from Settings → Export for all flows. Or from <b>OpenAI Agent Builder</b>: the Agents SDK code from Code → Agents SDK, in Python or TypeScript.</p><p>Prompts, models, tools and steps come across; differences are listed in a note on the canvas. Add keys in Keys &amp; connections.</p>'+
   '<label class="field">File<input type="file" id="foreignFile" accept=".json,.py,.ts,.js,.txt"></label><label class="field">Or paste it here<textarea id="foreignText" rows="8" spellcheck="false"></textarea></label><p id="foreignError" role="alert"></p>','Import',()=>{
   try{
     const results=importWorkflow($('foreignText').value,fileName)
     const model=startingModel()
     for(const {project,notes,source} of results){
       const note=project.nodes.find(n=>n.type==='note')
       if(note)note.value=importNote(source,notes,s=>studioLanguage.translate(s)||s)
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
 toast('Reopen this tab from My projects')
}
// Rename the open project in its tab, the same way blocks are renamed on the canvas.
function rename(){
 const label=$('tabs').querySelector('.tab.current button:first-child')
 if(!label)return
 editInPlace(label,{value:graph.name,name:'Project name',maxLength:64,commit:raw=>{
   const name=raw.trim()
   if(!name||name===graph.name)return
   checkpoint();graph.name=name;save();renderTabs()
 }})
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
const adviceFrom=data=>({installed:data.bestInstalled,recommended:data.recommended,models:(data.models||[]).filter(m=>m.installed).map(m=>'device:'+m.id)})
async function adviseDevice(){
 if(location.protocol!=='http:')return
 try{
   const r=await fetch('/device',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'status'})})
   const data=r.ok?await r.json():null
   if(data?.supported)deviceAdvice=adviceFrom(data)
   if(data?.job)watchSetup()
 }catch{}
}
// Follows a model's setup until it ends, also when its window is closed: each step goes out as a devicesetup event.
let setupWatch=null
function watchSetup(){
 return setupWatch??=(async()=>{
   for(let missed=0;missed<10;){
     await new Promise(r=>setTimeout(r,1000))
     let data
     try{
       const r=await fetch('/device',{method:'POST',headers:{'Content-Type':'application/json'},signal:AbortSignal.timeout(12000),body:JSON.stringify({action:'status'})})
       if(!r.ok)throw Error()
       data=await r.json();missed=0
     }catch{missed++;continue}
     if(!data.supported)return
     if(!data.job){
       deviceAdvice=adviceFrom(data)
       if(data.phase==='Ready'&&data.id&&!$('modal').open)toast(data.id.split('/').pop()+' is ready.')
     }
     dispatchEvent(new CustomEvent('devicesetup',{detail:data}))
     if(!data.job)return
   }
 })().finally(()=>{setupWatch=null})
}
// "Downloading model.gguf · 45% · about 3 minutes left". The time comes from the speed since the download was first seen.
let setupPace=null
function setupProgress(data,now=Date.now()){
 const done=Number(data.done)||0
 if(!(data.total>0))return data.phase
 const line=data.phase+' · '+Math.min(100,Math.floor(100*done/data.total))+'%'
 if(!/^Downloading/.test(data.phase)){setupPace=null;return line}
 // Each file starts the measure again: what an earlier download left counts as done at once.
 if(!setupPace||setupPace.id!==data.id||setupPace.phase!==data.phase||done<setupPace.done)setupPace={id:data.id,phase:data.phase,done,at:now}
 const seconds=(now-setupPace.at)/1000,rate=(done-setupPace.done)/seconds
 if(seconds<5||!(rate>0))return line
 const minutes=Math.ceil((data.total-done)/rate/60)
 return line+' · '+(minutes<=1?'about a minute left':minutes<100?'about '+minutes+' minutes left':'about '+Math.round(minutes/60)+' hours left')
}
addEventListener('load',()=>adviseDevice())
function preferredDeviceModel(){
 const preferred=workspace.defaultModel
 const id=deviceAdvice?.installed||deviceAdvice?.recommended
 return preferred&&provider(preferred)==='On device'?preferred:id?'device:'+id:startingModel()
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
 const model=startingModel()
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
 g.testCases=readyCases('Deep research')
 return {graph:g,model}
}
// A Wikipedia-style article on the pattern of Stanford STORM (github.com/stanford-oval/storm): research the topic through
// the questions of several editors with different perspectives, draft an outline, write the article with numbered
// citations, a summary lead section and no repetition (STORM's polishing step, done while writing). One project, no setup.
function wikiArticle(){
 const model=startingModel()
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
 g.testCases=readyCases('Wiki article')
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
 const model=startingModel()
 const g={id:crypto.randomUUID(),name:'Data analyst',sample:'Which category added the most revenue from 2024 to 2025, as an amount? Show monthly revenue by category in a chart.',budget:{retries:1},nodes:[],edges:[]}
 const input=make('input',0,0,{name:'Question',value:'Ask about your data · attach CSV or Excel files with Attach'})
 const agent=make('agent',0,0,{name:'Data analyst',role:'Data analyst',model,toolMode:'Autonomous',autonomySteps:'15',code:true,extensions:{specialists:3,depth:1,packages:'',web:false,shell:true},
   instructions:'You answer questions about the user\u2019s data by writing and running Python.\nThe data: files the user attached are in data/; data that comes with this agent is in knowledge/. Use only this data.\n1. Load each file you need with pandas (read_csv, read_excel, read_json, read_parquet) and check its columns, types and a few rows, unless the task already shows them.\n2. Write one script that computes the answer with pandas: filter, group, join and sort in code, never by hand. Print the values the answer needs.\n3. If the script fails or the output looks wrong, read the error, fix the code and run it again.\n4. When a chart helps or is asked for, draw it with matplotlib with a title, axis labels and units, save it as a PNG and share it. Make value labels and tick formats match the numbers: a share of 0.968 is 96.8%, so multiply by 100 before adding a % sign.\n5. Reply with the answer first: the exact figure, or a short markdown table. Then say in one or two sentences how you got it (columns, filters, assumptions such as how you treated missing values). If the data cannot answer the question, say what is missing.'})
 const data=make('knowledge',0,0,{name:'sales.csv',value:sampleSales()})
 const output=make('output',0,0,{name:'Answer',value:'Answer with figures and charts'})
 g.nodes.push(input,agent,data,output)
 g.edges.push([input.id,agent.id],[data.id,agent.id],[agent.id,output.id])
 g.testCases=readyCases('Data analyst')
 return {graph:g,model}
}
// Five test cases for each ready-made agent, so Test → Test cases has something to run from the start. AI judge
// criteria say what a good answer must do; the Data analyst figures come from the sample sales table.
const readyTests={
 "General assistant": [
  {
   "input": "What is the sum of all prime numbers below 1,000?",
   "match": "AI judge",
   "expected": "Says 76,127, worked out with code rather than from memory."
  },
  {
   "input": "Download the daily closing prices of Apple and Microsoft for the last month, calculate their correlation and make an Excel file with a chart.",
   "match": "AI judge",
   "expected": "Uses real downloaded prices for both companies, gives a correlation between -1 and 1, and shares an Excel file with a chart. Does not invent prices."
  },
  {
   "input": "Who won the 2023 Booker Prize, and what is the winning novel called?",
   "match": "AI judge",
   "expected": "Paul Lynch, for Prophet Song, with a source."
  },
  {
   "input": "Make a CSV file with the number of days in each month of 2027.",
   "match": "AI judge",
   "expected": "Shares a CSV file with 12 months, where February has 28 days."
  },
  {
   "input": "Summarise the attached report in three bullet points.",
   "match": "AI judge",
   "expected": "Says no report is attached and asks for it. Does not invent a summary."
  }
 ],
 "Deep research": [
  {
   "input": "Compare the origins and design goals of the Rust and Go programming languages.",
   "match": "AI judge",
   "expected": "A report that covers where each language came from (Rust at Mozilla, Go at Google) and their design goals (memory safety without a garbage collector for Rust; simplicity and fast builds for Go), with numbered sources."
  },
  {
   "input": "What does recent research say about the health effects of intermittent fasting?",
   "match": "AI judge",
   "expected": "Covers effects on weight and metabolic health, notes the limits of the evidence or where studies disagree, and cites numbered sources."
  },
  {
   "input": "How did the 2022 CHIPS and Science Act change semiconductor manufacturing investment in the United States?",
   "match": "AI judge",
   "expected": "Explains what the act funds (about 52 billion dollars for semiconductors), names major announced factory projects, and cites numbered sources."
  },
  {
   "input": "Compare heat pumps and gas boilers for heating a home in northern Europe.",
   "match": "AI judge",
   "expected": "Compares running cost, upfront cost, emissions and performance in cold weather, with numbered sources."
  },
  {
   "input": "What caused the Late Bronze Age collapse?",
   "match": "AI judge",
   "expected": "Presents several debated explanations, such as the Sea Peoples, drought, earthquakes and the breakdown of trade, as competing views, with numbered sources."
  }
 ],
 "Wiki article": [
  {
   "input": "Solid-state battery",
   "match": "AI judge",
   "expected": "An encyclopedia-style article on how solid-state batteries work, their history, advantages and remaining challenges, with cited sources and a neutral tone."
  },
  {
   "input": "Ada Lovelace",
   "match": "AI judge",
   "expected": "An article on her life and her work with Charles Babbage on the Analytical Engine, including her published notes with the first algorithm, with cited sources."
  },
  {
   "input": "Great Barrier Reef",
   "match": "AI judge",
   "expected": "An article on its location, ecology, threats such as coral bleaching, and protection, with cited sources."
  },
  {
   "input": "CRISPR gene editing",
   "match": "AI judge",
   "expected": "An article explaining how CRISPR-Cas9 works, its discovery (Doudna and Charpentier, Nobel Prize 2020), uses and the ethical debate, with cited sources."
  },
  {
   "input": "Hanseatic League",
   "match": "AI judge",
   "expected": "An article on its origins, member cities such as Lübeck, its trade and its decline, with cited sources."
  }
 ],
 "Data analyst": [
  {
   "input": "Which category added the most revenue from 2024 to 2025, as an amount? Show monthly revenue by category in a chart.",
   "match": "AI judge",
   "expected": "Names Services as the largest increase in revenue (from 889,080 to 1,012,460), may add that Software grew fastest in percent (26.5%), and includes a chart of monthly revenue by category."
  },
  {
   "input": "Which region had the highest revenue in 2025?",
   "match": "AI judge",
   "expected": "West, with 758,950."
  },
  {
   "input": "What was the total revenue in 2025?",
   "match": "AI judge",
   "expected": "1,857,500."
  },
  {
   "input": "Which month had the highest total revenue?",
   "match": "AI judge",
   "expected": "December 2025, with 172,190."
  },
  {
   "input": "How did Hardware revenue change from 2024 to 2025?",
   "match": "AI judge",
   "expected": "It fell by about 4.8%, from 464,640 to 442,320."
  }
 ]
}
const readyCases=name=>(readyTests[name]||[]).map(c=>({...c}))
// The autonomous general assistant, as the starter dialog makes it with its default settings.
function generalAssistant(){
 const model=startingModel()
 const g=assistantFlow(model,[])
 g.id=crypto.randomUUID();g.sample=autonomousSample;g.budget={retries:1};g.testCases=readyCases('General assistant')
 Object.assign(g.nodes.find(n=>n.type==='agent'),{toolMode:'Autonomous',instructions:autonomousInstructions,extensions:autonomousDefaults()})
 return {graph:g,model}
}
async function templates(){
 const catalog={mine:await templateCatalog()}
 // Ready-to-use agents rebuild the design of a leading open-source project, so they do the same job out of the box.
 const ready=[['Bot','Assistant','General assistant','Search the web, run code and create files.','Based on smolagents',generalAssistant],
   ['Layers','Research','Deep research','Review a plan and get a report with sources.','Based on GPT Researcher',deepResearch],
   ['BookOpen','Writing','Wiki article','Write a cited article from several perspectives.','Based on Stanford STORM',wikiArticle],
   ['Database','Data','Data analyst','Explore spreadsheets and chart the results.','Based on PandasAI',dataAnalyst]]
 dialog('Templates','<div class="notesTemplate"><strong>Ask a question about a document</strong><button class="outline" id="startExample">Run example</button><button class="outline" id="startNotes">Use my notes</button></div><div class="enterpriseGrid">'+ready.map(([k,area,name,h,origin],i)=>'<button class="enterpriseCard" data-ready="'+i+'" title="'+esc(origin)+'"><span>'+icon(k,17)+'<strong>'+name+'</strong></span><small>'+h+'</small></button>').join('')+'</div>'+
   '<button class="libraryBanner" id="libraryTemplates"><span class="bannerIcon">'+icon('Library',20)+'</span><span><strong>Library</strong><small id="moreTemplates">Ready-made agents for everyday work</small></span>'+icon('ChevronRight',16)+'</button>'+
   (catalog.mine.length?'<div class="kitHeading">My templates</div>'+templateRows(catalog.mine):'')+
   (userTemplatesHere()?'<div class="templateActions">'+(!graph.placeholder&&graph.nodes.length?'<button class="outline" id="saveTemplate">'+icon('Download',15)+'Save this project as a template</button>':'')+'<button class="outline" id="importTemplate">'+icon('Upload',15)+'Import template…</button><input type="file" id="templateFile" accept=".json,application/json" hidden></div>':''))
 $('startNotes').onclick=()=>notesStarter()
 $('startExample').onclick=()=>{
   const kit=starterKits[0]
   $('modal').close()
   try{startNotesWorkflow({name:kit.name,sample:kit.sample,notes:kit.topics.map(t=>t[2]).join('\n\n')},true)}
   catch(error){toast(error.message)}
 }
 $('libraryTemplates').onclick=()=>openLibrary('template')
 // Names the catalog's templates, so the row says what is there.
 requestCatalog('list',{quick:true}).then(({items})=>{
   const lang=(document.documentElement.lang||'en').toLowerCase()
   const names=items.filter(i=>i.kind==='template').map(i=>i.translations?.[lang]?.name||i.translations?.[lang.split('-')[0]]?.name||i.name)
   const line=$('moreTemplates')
   if(!line||!names.length)return
   line.replaceChildren(names.slice(0,3).join(', '),names.length>3?' and '+(names.length-3)+' more':'')
 }).catch(()=>{})
 $('modal').querySelectorAll('[data-template]').forEach(b=>b.onclick=()=>{const [kind,i]=b.dataset.template.split(':');openTemplate(catalog[kind][+i])})
 $('modal').querySelectorAll('[data-delete-template]').forEach(b=>b.onclick=async()=>{
   if(!confirm('Delete this template?'))return
   try{await userTemplates('delete',{file:b.dataset.deleteTemplate});templates()}catch(e){toast(e.message)}
 })
 if($('saveTemplate'))$('saveTemplate').onclick=()=>{$('modal').close();saveAsTemplate()}
 if($('importTemplate')){
   $('importTemplate').onclick=()=>$('templateFile').click()
   $('templateFile').onchange=e=>{const file=e.target.files[0];if(file)importTemplate(file)}
 }
 $('modal').querySelectorAll('[data-ready]').forEach(b=>b.onclick=()=>{
   // General assistant opens its set-up: work autonomously (the default) or with chosen tools.
   if(ready[+b.dataset.ready][5]===generalAssistant){$('modal').close();return chooseCapabilities()}
   const {graph:g,model}=ready[+b.dataset.ready][5]()
   $('modal').close()
   newProject(g);arrange(false);fit();run();$('query').value=g.sample
   toast('Created '+g.name+' · '+modelLabel(model)+(g.name==='Data analyst'?' · sample sales data attached':' · '+(hasKey('Tavily')?'Tavily':'open web')+' search'))
 })
}

// Examples built into Studio: the business workflows and the starter examples. The Library lists them with the
// catalog's templates; each opens as a new project.
function builtinTemplates(){
 const data=[
 ['BookOpen','Research Assistant','Ask questions about your own notes.'],
 ['Workflow','Museum team','Two agents search in parallel. A third combines their answers.'],
 ['Zap','Text tools','Count words or choose another text tool.'],
 
 ['Cpu','On-device assistant','Generate text with your selected on-device model. Set up the model in Models → Local models.']]
 data.push(['ListFilter','Smart museum','Route questions by topic, then review the answer.'],['Wrench','City weather','Get current weather from Open-Meteo using a city name.'])
 data.push(['ListFilter','CSV quality check','Profile missing values, duplicates and numeric ranges locally.'])
 data.push(...starterKits.map(k=>['BookOpen',k.name,k.goal]))
 return [
   ...enterpriseKits.map((k,i)=>({id:'builtin:kit:'+i,name:k.name,description:k.description,icon:k.icon,category:k.area,open:()=>openKit(i)})),
   ...data.map(([k,name,h])=>({id:'builtin:start:'+name,name,description:h,icon:k,category:'Examples',open:()=>openStarter(name)}))]
}
function openStarter(name){
   let g=name==='On-device assistant'?localAssistant():name==='Museum team'?team():starter()
   const kit=starterKits.find(k=>k.name===name)
   if(kit)return previewBuild(proposeBuild(kit.goal,kit))
   if(name==='Smart museum')g=smartMuseum()
   if(name==='CSV quality check'){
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
   if(name==='City weather'){
     g.name='City weather';g.sample='London'
     Object.assign(g.nodes[0],{name:'Weather guide',role:'Weather reporter'})
     Object.assign(g.nodes[3],{type:'tool',name:'Weather',value:'Weather'})
   }
   if(name==='Text tools'){
     g.name='Text tools';g.nodes.length=3;g.edges.length=2;g.sample='Count the words in this sentence.'
     Object.assign(g.nodes[0],{systemPrompt:'',name:'Text assistant',role:roles[3],instructions:''})
     g.nodes[1].value='Enter text to count words'
     const s=make('skill',253,430);g.nodes.push(s);g.edges.push([s.id,g.nodes[0].id])
   }
   $('modal').close();newProject(g)
}
function guide(){
 const tile=(k,c,bg)=>'<span class="ic" style="--c:'+c+';--bg:'+bg+'">'+icon(k,18)+'</span>'
 dialog('Your first agent',`<button class="choice" id="describeTask">${tile('Sparkles','#3265fa','#eef3ff')}<span>Describe a task<small>Preview a flow, choose steps and try a message.</small></span></button>
 <button class="choice" id="demo">${tile('LayoutTemplate','#3265fa','#eef3ff')}<span>Start from a template<small>Open a ready-made agent, such as Data analyst, and press Send.</small></span></button>
 <button class="choice" id="learnModel">${badge('model')}<span>Choose an AI model<small>Use a model on this computer, or connect Claude, Gemini, OpenAI, DeepSeek or OpenRouter.</small></span></button>
 <button class="choice" id="learn">${badge('knowledge')}<span>Give it knowledge<small>Add documents the agent can search and cite.</small></span></button>
 <button class="choice" id="demoTeam">${tile('Play','#0f8a5f','#e7f6ee')}<span>Test and publish<small>Open Test &amp; deploy to chat with it, then publish a chat page others can use.</small></span></button>`)
 for(const [id,fn] of Object.entries({
   describeTask:()=>describeBuild(),demo:()=>templates(),
   learn:()=>{if(!graph.nodes.some(n=>n.type==='knowledge'))newProject(starter());show(graph.nodes.find(n=>n.type==='knowledge').id)},
   learnModel:()=>setupModel(),demoTeam:()=>run()
 }))$(id).onclick=()=>{$('modal').close();fn()}
}
function tips(){
 dialog('Canvas guide','<p>Click Agent to create a connected input and output. Click + on a connection to insert a step. Drag between dots to connect. Click a line to choose what it passes or disconnect it. Insert Decision between an input and two agents to route by topic. Put Human approval before Chat output to review drafts. Use Edit → Group agents to fold a team.</p><p>Choose a model in Agent settings. With the agent selected, click Tools or Knowledge base in the toolbox to attach it. Drag a component to place it without connecting.</p><p>Click an agent to see its settings on the right. Drag its name, role or model label to move it. Use a pencil to edit inline or the arrow to choose a model.</p><p>To work in parallel, draw two lines from an output dot to two agents. Bring both outputs into another agent. An agent with multiple inputs combines them in connection order. All paths should end at one Chat output.</p><p>Drag empty space to pan. Scroll to zoom. Delete removes a block, / finds one, Ctrl+Z undoes and Ctrl+S saves a file.</p>')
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
// Custom model endpoints by name: saved in Keys & connections, or set in the server environment (CUSTOM_NAME_URL).
const customEndpoints=new Set(diskSession?.customEndpoints||[])
const hasKey=p=>p==='Custom'?customEndpoints.size>0:keys.has(p)||savedKeys.has(p)||envKeys.has(p)
// Whether a model can run here: its provider's key, or for a custom endpoint, that endpoint.
const modelConnected=v=>provider(v)==='Custom'?customEndpoints.has(modelId(v).split(':')[0]):hasKey(provider(v))
// The API providers: the company, then the models it is known for. Model lists load live from each provider, so
// they stay current, and the newest model is chosen once the list loads.
const providerInfo={
 Anthropic:{title:'Anthropic (Claude)',env:'ANTHROPIC_API_KEY',link:'https://console.anthropic.com/settings/keys'},
 Gemini:{title:'Google (Gemini)',env:'GEMINI_API_KEY',link:'https://aistudio.google.com/apikey'},
 OpenAI:{title:'OpenAI (GPT)',env:'OPENAI_API_KEY',link:'https://platform.openai.com/api-keys'},
 DeepSeek:{title:'DeepSeek (DeepSeek V4)',env:'DEEPSEEK_API_KEY',link:'https://platform.deepseek.com/api_keys'},
 // One key for models from many companies. Its model list and prices are public, so they load without a key.
 OpenRouter:{title:'OpenRouter (models from every major lab)',env:'OPENROUTER_API_KEY',link:'https://openrouter.ai/settings/keys'},
 // Hugging Face serves thousands of models, so it takes a model ID instead of a list.
 'Hugging Face':{title:'Hugging Face (open models such as Qwen)',env:'HF_TOKEN',link:'https://huggingface.co/settings/tokens',typed:true},
 // Any OpenAI-compatible chat API you name: a server on this computer or your company's, or another cloud.
 Custom:{title:'Custom endpoint (Ollama, LM Studio, vLLM, Azure, Mistral, Groq…)',env:'CUSTOM_NAME_URL',link:''}
}
// Services that work without a key at a lower limit. Studio asks for a key the first time a workflow needs one;
// choosing to go without is remembered per workspace. Keys & connections changes either later.
const serviceInfo={
 Tavily:{label:'Tavily API key',env:'TAVILY_API_KEY',link:'https://app.tavily.com/home',purpose:'Web search for agents and Web research',
   without:'Without a key, Studio searches DuckDuckGo and reads the pages itself. That works, but keyless searches are rate limited and may stop for a while.'},
 GitHub:{label:'GitHub token',env:'GITHUB_TOKEN',link:'https://github.com/settings/personal-access-tokens/new',purpose:'Adding skills from GitHub links',
   without:'Without a token, GitHub allows 60 requests an hour from this computer. A fine-grained token with read access to public repositories is enough.'},
 // Chat apps (Deployments → Automations) for agents published on this computer.
 Telegram:{label:'Telegram bot token',env:'TELEGRAM_BOT_TOKEN',link:'https://t.me/BotFather',purpose:'Agents that answer in Telegram',
   without:'Needed only for agents with Telegram in Deployments → Automations. Create a bot with @BotFather and paste its token.'},
 'Slack bot':{label:'Slack bot token (xoxb-…)',env:'SLACK_BOT_TOKEN',link:'https://api.slack.com/apps',purpose:'Agents that answer in Slack',
   without:'Needed only for agents with Slack in Deployments → Automations, with the Slack app token. Find it under OAuth & Permissions in your Slack app.'},
 'Slack app':{label:'Slack app token (xapp-…)',env:'SLACK_APP_TOKEN',link:'https://api.slack.com/apps',purpose:'Slack Socket Mode, so no public address is needed',
   without:'Needed only for agents with Slack in Deployments → Automations. Turn on Socket Mode in your Slack app and create an app-level token with connections:write.'}
}
// The services a workflow can use, including its library workflows.
function servicesFor(g){
 const nodes=[...(g?.nodes||[]),...Object.values(g?.library||{}).flatMap(p=>p.nodes||[])]
 const out=new Set()
 for(const n of nodes){
   if(n.type==='agent'&&n.toolMode==='Autonomous'){
     if(n.extensions?.web!==false)out.add('Tavily')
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
 const disk=diskSession
 return new Promise(resolve=>{
   dialog(needed.length>1?'Add keys for better results?':'Add a '+serviceInfo[needed[0]].label.replace(/ API key$/,' key')+' for better results?',
     '<div id="serviceAsk">'+needed.map(name=>{const i=serviceInfo[name];return '<h3>'+esc(name)+' · '+esc(i.purpose)+'</h3><p>'+esc(i.without)+'</p><label class="field">'+esc(i.label)+' · <a href="'+i.link+'" target="_blank" rel="noopener noreferrer">get one</a><input type="password" autocomplete="off" data-service="'+esc(name)+'"></label>'}).join('')+
     (disk?'<label class="check"><input type="checkbox" id="rememberService" checked> Remember on this computer, encrypted for your account</label>':'<p>Keys last until you reload Studio.</p>')+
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
 const disk=diskSession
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
   if(action==='save'){liveModels.delete(name);loadNewest()}else newestLive.delete(name)
   const what=name.startsWith('imap:')?'Mailbox':name+' key'
   toast(action==='save'?what+' saved on this computer':what+' removed from this computer')
 }catch(e){toast(e.message||'Could not change the saved key.')}
}
// A provider's model as Studio stores it.
const modelValue=(p,id)=>({OpenAI:'','Hugging Face':'hf:',Anthropic:'claude:',Gemini:'gemini:',DeepSeek:'deepseek:',OpenRouter:'openrouter:'})[p]+id
// Studio names no models of its own: new agents start on the newest model of each connected provider, from its live list.
const newestLive=new Map()
async function loadNewest(){
 await Promise.all(['Anthropic','OpenAI','Gemini','DeepSeek','OpenRouter'].filter(hasKey).map(async p=>{
   try{const id=latestModels((await fetchModels(p)).models||[])[0];if(id)newestLive.set(p,modelValue(p,id))}catch{}
 }))
 return [...newestLive.values()]
}
if(typeof addEventListener==='function')addEventListener('load',()=>setTimeout(()=>loadNewest(),0))
// The model a new agent starts on: the default model when it can run here, else one installed on this computer, else
// the newest model of a connected provider, else the model Studio recommends installing.
function startingModel(){
 const d=workspace.defaultModel,local=typeof deviceAdvice==='undefined'?null:deviceAdvice
 if(d&&(provider(d)==='On device'||cloudModel(d)&&hasKey(provider(d))))return d
 if(local?.installed)return 'device:'+local.installed
 const live=[...newestLive.values()][0]
 if(live)return live
 if(local?.recommended)return 'device:'+local.recommended
 return d||models[0]
}
// Each provider's models, newest first, loaded once per page: what the key can use, or before a key is added the
// latest from the public catalog.
const liveModels=new Map()
async function fetchModels(name){
 if(liveModels.has(name))return liveModels.get(name)
 const response=await fetch('/provider-models',{method:'POST',headers:studioHeaders(),body:JSON.stringify({provider:name,key:$('key')?.value.trim()||keys.get(name)})})
 const data=await response.json().catch(()=>({}))
 if(!response.ok)throw Error(data.error||'Could not load the '+name+' model list.')
 const result={models:data.models,names:data.names||{},abilities:data.abilities}
 // Prices the provider publishes (OpenRouter) count as list prices for costs in runs and deployments.
 for(const [id,price] of Object.entries(data.prices||{}))listPrices[name+'/'+id]??=price
 liveModels.set(name,result)
 return result
}
// What the key can make besides chat, as its model list shows: checked before a run finds out the hard way.
function showAbilities(c,abilities){
 const box=$('abilities')
 if(!box)return
 const kinds=[['images','Create images'],['video','Create videos'],...(c==='OpenAI'?[['speech','Speak answers']]:[])]
 box.hidden=!abilities
 if(!abilities)return
 box.innerHTML='<span>With this key:</span> '+kinds.map(([k,label])=>'<span class="ability">'+(abilities[k]?.length?icon('Check',13):icon('X',13))+label+'</span>').join(' · ')+
   (abilities.video?.length?'':'. <span>'+(c==='Gemini'?'Video needs a Google project with billing.':'Video needs a verified OpenAI organisation.')+'</span>')
}
// The latest models: dated snapshots, previews and aliases are left out of the short list (Other model ID has them all).
const latestModels=ids=>{
 const current=ids.filter(id=>!/preview|exp|latest|thinking|-\d{4}-\d{2}-\d{2}$|-\d{8}$|-\d{4}$/i.test(id))
 return (current.length?current:ids).slice(0,8)
}
// A readable name from a model ID: claude-opus-5-5 → Claude Opus 5.5, gpt-4.1-mini → GPT-4.1 Mini.
function modelTitle(id,names={}){
 if(names[id])return names[id]
 const words=id.split('/').pop().split('-'),out=[]
 for(const w of words){
   if(/^\d+$/.test(w)&&/^\d+(\.\d+)*$/.test(out.at(-1)||''))out[out.length-1]+='.'+w
   else out.push(/^gpt$/i.test(w)?'GPT':w==='deepseek'?'DeepSeek':/^v\d/i.test(w)?w.toUpperCase():/^[a-z]/.test(w)&&!/^o\d/.test(w)?w[0].toUpperCase()+w.slice(1):w)
 }
 return out.join(' ').replace(/^GPT (?=\d)/,'GPT-')
}
function provider(v){
 return v.startsWith('device:')?'On device':v===models[0]?'Local':v.startsWith('hf:')?'Hugging Face':v.startsWith('claude:')?'Anthropic':v.startsWith('gemini:')?'Gemini':v.startsWith('deepseek:')?'DeepSeek':v.startsWith('openrouter:')?'OpenRouter':v.startsWith('custom:')?'Custom':'OpenAI'
}
const providerName=p=>p==='Anthropic'?'Claude':p
const cloudModel=v=>['OpenAI','Hugging Face','Anthropic','Gemini','DeepSeek','OpenRouter','Custom'].includes(provider(v))
const modelId=v=>v.replace(/^(hf|device|claude|gemini|deepseek|openrouter|custom):/,'')
const modelLabel=v=>provider(v)==='On device'?'Local · '+modelId(v).split('/').pop():provider(v)==='Custom'?modelId(v).replace(/^([A-Z0-9_]+):(?:.*\/)?/,(_,name)=>name.replace(/_/g,' ')+' · '):provider(v)==='Hugging Face'?'HF · '+modelId(v):['Anthropic','Gemini','DeepSeek','OpenRouter'].includes(provider(v))?modelId(v):v
const modelFor=n=>n?.model||models[0]
function modelControl(n){
 const v=n||models[0]
 return `<button id="setModel" class="choice">${badge('model')}<span>${esc(v==='Local search'?'No AI model':modelLabel(v))}<small>${v===models[0]?'Choose a model':provider(v)==='On device'?(deviceAdvice?.models&&!deviceAdvice.models.includes(v)?'Not installed. Set up model':'Manage local model'):modelConnected(v)?provider(v)+' · Change model or key':'Connect '+providerName(provider(v))}</small></span>${icon('ChevronRight',14)}</button>`
}
const sizeLabel=bytes=>bytes>=1e9?(bytes/1e9).toFixed(bytes>=1e11?0:bytes>=1e10?1:2)+' GB':Math.ceil(bytes/1e6)+' MB'
const contextChoices=[4096,8192,16384,32768,65536,131072,262144]
const tokensLabel=n=>n>=1024?Math.round(n/1024)+'k':String(n)
// Rough graphics memory a setup needs: the share of model weights on the GPU, the KV cache for every parallel request,
// and working buffers. llama.cpp's automatic offload keeps layers on the processor when this does not fit.
// Context memory: Automatic halves the KV cache (8-bit) only when full precision would not fit, as backend/local.js does.
function setupMemory(m,s,free){
 const facts=m.facts||{},full=(facts.kvPerToken||0)*s.context*s.parallel
 const share=s.device==='cpu'?0:s.layers==='auto'||s.layers==='all'?1:Math.min(1,Number(s.layers)/((facts.layers||32)+1))
 const need=kv=>share?m.bytes*share+kv*share+400e6+s.context*s.parallel*3000:0
 const small=s.device!=='cpu'&&(s.kv==='q8_0'||s.kv!=='f16'&&!!facts.kvPerToken&&free>0&&m.bytes+full+400e6+s.context*s.parallel*3000>free*0.9)
 return {gpu:need(small?full/2:full),known:!!facts.kvPerToken,share,small}
}
function setupSummary(s,data){
 const device=s.device==='auto'?'Best GPU':s.device==='cpu'?'Processor only':s.device.replace(/^NVIDIA (GeForce )?|^AMD (Radeon )?/,'')
 const layers=s.device==='cpu'?'':s.layers==='auto'?' · auto offload':s.layers==='all'?' · all layers on GPU':' · '+s.layers+' GPU layers'
 return device+' · '+tokensLabel(s.context)+' context'+layers+(s.parallel>1?' · '+s.parallel+' at once':'')+(s.kv==='q8_0'?' · 8-bit context memory':s.kv==='f16'?' · full-precision context memory':'')+(s.lookup?' · reuses text':'')+(s.thinking?' · thinks first':'')
}
async function deviceSetup(initial,state={}){
 const box=$('providerFields')
 box.innerHTML='<div id="deviceInfo">Checking this computer…</div>'
 const info=$('deviceInfo')
 const visible=()=>info.isConnected&&$('modal').open
 $('confirm').disabled=true;$('confirm').hidden=true
 let selectedId=provider(initial)==='On device'?modelId(initial):'',draft=null,notice='',data,adding=false,sourceText='',reveal=true,deleting='',poll
 if(state.snapshot)({selectedId,draft,adding,sourceText}=state.snapshot)
 state.leave=()=>{
   clearTimeout(poll)
   state.snapshot={selectedId,draft,adding:info.querySelector('.addModel')?.open??adding,sourceText}
 }
 async function call(action,extra={}){
   const response=await fetch('/device',{method:'POST',headers:{'Content-Type':'application/json'},signal:AbortSignal.timeout(action==='status'?12000:90000),body:JSON.stringify({action,model:selectedId,...extra})})
   const result=await response.json()
   if(!response.ok)throw Object.assign(Error(result.error),{shown:true})
   return result
 }
 async function update(action='status',extra){
   if(!visible())return
   try{
     data=await call(action,extra)
     if(data.supported)deviceAdvice=adviceFrom(data)
     if(data.job)watchSetup()
     if(!visible())return
     notice=''
     if(info.querySelector('.addModel'))adding=info.querySelector('.addModel').open
     if(data.added){selectedId=data.added;draft=null;adding=false;sourceText='';reveal=true}
     if(action==='remove-model')deleting=''
     // Progress polls must leave open disclosures, text selection and keyboard focus intact.
     if(action==='status'&&data.job&&info.querySelector('#deviceProgress'))progress()
     else render()
     clearTimeout(poll)
     if(data.job)poll=setTimeout(()=>update(),750)
   }catch(error){
     if(!visible())return
     if(error.shown&&data){notice=error.message;render();return}
     $('confirm').hidden=true;$('modelNext').textContent=''
     info.textContent=location.protocol==='file:'?'Start node server.js and open the local Studio URL.':'Studio could not check this computer. Retry here or choose API above.'
     const again=document.createElement('button')
     again.className='outline full';again.id='retryDevice';again.textContent='Check again'
     again.onclick=()=>{again.disabled=true;again.textContent='Checking...';update()}
     info.append(again)
   }
 }
 function progress(){
   const bar=$('deviceProgress'),done=Number(data.done)||0
   if(data.total>0){bar.max=data.total;bar.value=done}else bar.removeAttribute('value')
   $('devicePhase').textContent=setupProgress(data)
 }
 function render(){
   const storageOpen=info.querySelector('.deviceStorage')?.open
   const source=$('modelSource'),focusSource=source&&document.activeElement===source
   const selection=focusSource&&[source.selectionStart,source.selectionEnd]
   if(!data.supported){info.textContent='Local models run on Windows x64, Linux (x64 or arm64) and Macs with Apple silicon. Use a custom endpoint such as Ollama on other computers.';return}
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
   const need=setupMemory(chosen,setup,target?.free)
   const tight=target&&need.share&&need.gpu>target.free
   const ceiling=Math.min(chosen.facts?.trained||131072,262144)
   const contexts=[...new Set([...contextChoices.filter(n=>n<=ceiling),setup.context])].sort((a,b)=>a-b)
   const shortName=n=>n.replace(/^NVIDIA (GeForce )?|^AMD (Radeon )?|\(R\)|\(TM\)/g,'')
   const memory=`<p class="memory ${tight?'danger':''}">${setup.device==='cpu'?'Runs in system memory, without the graphics card.':
         `Needs about ${sizeLabel(need.gpu)} of graphics memory${need.known?'':' (more for long contexts)'}${need.small&&setup.kv!=='q8_0'?' with 8-bit context memory':''}${target?' · '+sizeLabel(target.free)+' free on '+esc(target.name):''}.`}
         ${tight?(setup.layers==='auto'?' Automatic offload will keep some layers on the processor, which is slower.':' Lower the context or GPU layers, or choose Automatic.'):''}</p>`
   const scroll=info.querySelector('.deviceModels')?.scrollTop
   // List installed, partly downloaded and user-added models, plus the one being set up and the one chosen: the model an agent or template
   // names, or with nothing installed the best fit for this computer, so it can be downloaded in one click.
   // Other models come in through Add your own model.
   const shown=data.models.filter(m=>m.installed||m.custom||m.downloaded||loading&&m.id===data.id||m===chosen)
   const name=m=>m.custom?m.id:m.id.split('/')[1]
   const speed=m=>data.speeds?.[m.id+'|'+(data.use[m.id]||'')]
   const measured=shown.filter(m=>m.installed&&speed(m)).sort((a,b)=>speed(b)-speed(a))
   const fastest=measured.length>1&&measured[0]
   const installedLabel=m=>speed(m)?speed(m)+' tokens/s':'Installed'
   // Deleting a built-in model frees its download. Your own model leaves the list, and its download too unless it is a
   // file you pointed to.
   const removable=m=>m.installed||m.custom||m.downloaded>0
   const prepare=active||loading?'':'<button id="prepareDevice" class="outline" '+((!enough&&!chosen.installed)||draft?'disabled':'')+'>'+icon(chosen.installed?'Play':'Download',16)+(chosen.installed?'Load and check device':chosen.source==='file'?'Set up':chosen.downloaded?'Continue':'Download and set up')+'</button>'
   const option=m=>deleting===m.id?`<div class="deviceRow confirmDelete"><span>${m.custom&&m.source==='file'?'Remove '+esc(name(m))+' from the list? The file stays on this computer.':'Delete '+esc(name(m))+'? This frees '+sizeLabel(m.downloaded||m.bytes)+'.'}</span>
       <button class="danger" data-delete="${esc(m.id)}">${m.custom&&m.source==='file'?'Remove':'Delete'}</button><button class="ghost" data-keep>Cancel</button></div>`:
     `<div class="deviceRow"><button class="deviceOption ${m===chosen?'picked':''}" data-model="${esc(m.id)}" ${loading?'disabled':''}>
       ${icon(m===chosen?'CircleCheck':'CircleDot',18)}
       <span>${esc(name(m))}</span>
       ${m.installed?'<small>'+esc(installedLabel(m))+'</small>':m.downloaded&&!(loading&&m.id===data.id)?'<small>'+Math.floor(100*m.downloaded/m.bytes)+'% downloaded</small>':''}</button>
       ${m===chosen&&!m.installed?prepare:''}
       ${removable(m)?`<button class="ghost iconOnly" data-ask-delete="${esc(m.id)}" title="${m.custom&&m.source==='file'?'Remove from the list':'Delete'} ${esc(name(m))}" aria-label="${m.custom&&m.source==='file'?'Remove from the list':'Delete'} ${esc(name(m))}" ${loading?'disabled':''}>${icon('Trash2',15)}</button>`:''}</div>`

   const pending=loading||!chosen.installed||failed||!!draft
   $('confirm').disabled=pending;$('confirm').hidden=pending
   $('modelNext').textContent=loading?'Setup is running. You can close this window and return later.':draft?'Save or cancel the setup changes to continue.':failed?'Setup failed. Retry above or choose another model.':!chosen.installed?(!enough?'Free up disk space or choose a smaller model.':''):''
   $('cancel').textContent=loading?'Close':'Cancel'
   info.innerHTML=`
     <p class="hardware">${icon('Cpu',17)} ${esc(best?best.name+' · '+sizeLabel(best.free)+' free'+(gpus.length>1?' (+'+(gpus.length-1)+' more)':''):data.gpu||'Automatic device selection')} · ${sizeLabel(data.free)} free on disk</p>
     <p>${chosen.id===data.recommended&&!chosen.installed&&data.gpuEstimate?'Recommended for your GPU memory':'Run an open model on this computer.'}</p>
     <div class="deviceModels">${shown.map(option).join('')}</div>
     ${fastest?'<p class="hint">Fastest measured in this session: '+esc(name(fastest))+' ('+speed(fastest)+' tokens/s). Speed varies with the task.</p>':''}
     <details class="addModel" ${adding?'open':''}><summary>${icon('Plus',15)} Add your own model</summary>
       <p>Paste a Hugging Face link to a .gguf file, or the full path of a .gguf file on this computer.</p>
       <div class="row"><input id="modelSource" aria-label="Model file or Hugging Face link" placeholder="https://huggingface.co/…/model-Q4_K_M.gguf or D:\\Models\\model.gguf" value="${esc(sourceText)}">
       <button id="addModel" class="outline" ${loading?'disabled':''}>Add</button></div></details>
     <section class="runSetup">
       <div class="row"><strong>How it runs</strong>
         <select id="setupPick" aria-label="Setup for this model" ${loading?'disabled':''}>
           <option value="">Default · ${esc(setupSummary(plain,data))}</option>
           ${mine.map(s=>`<option value="${esc(s.id)}" ${s.id===(draft?draft.id:current?.id)?'selected':''}>${esc(s.name)}</option>`).join('')}
           ${draft&&!draft.id?'<option selected>New setup</option>':''}
         </select>
         ${draft?'':`<button id="editSetup" ${loading?'disabled':''} class="ghost" title="${current?'Edit this setup':'New setup'}">${icon(current?'Pencil':'Plus',15)}${current?'Edit':'New'}</button>`}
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
         <label class="field">Context memory<select id="setupKv" ${draft.device==='cpu'?'disabled':''}><option value="auto">Automatic</option><option value="f16" ${draft.kv==='f16'?'selected':''}>Full precision</option><option value="q8_0" ${draft.kv==='q8_0'?'selected':''}>8-bit · half the memory</option></select></label>
         <label class="check"><input type="checkbox" id="setupLookup" ${draft.lookup?'checked':''}><span>Reuse text from the conversation<small>Faster when answers repeat text from the message or documents, such as corrections, extraction and quotes.</small></span></label>
         ${chosen.reasons?`<label class="check"><input type="checkbox" id="setupThinking" ${draft.thinking?'checked':''}><span>Think before answering<small>Slower, but more accurate on hard, multi-step tasks. Off, the model answers straight away.</small></span></label>`:''}
         ${memory}
         <div class="row"><button id="saveSetup">${icon('Check',15)}Save setup</button><button id="closeSetup" class="ghost">Cancel</button>
           ${draft.id?`<button id="deleteSetup" class="ghost danger">${icon('Trash2',15)}Delete</button>`:''}</div>
       </div>`:current?`<p class="setupLine">${esc(setupSummary(setup,data))}</p>`:''}
       ${draft?'':memory}
       ${chosen.installed?`<p class="visionLine">${icon(chosen.vision==='ready'?'Image':'FileText',15)}<span>${chosen.vision==='ready'?'Sees images and reads the text of PDF files.':
         chosen.vision==='missing'?'Reads the text of PDF files. To see images it needs its image reader ('+sizeLabel(chosen.visionBytes)+').':'Reads the text of PDF files. This model can\'t see images.'}</span>
         ${chosen.vision==='missing'?`<button id="addVision" class="ghost" ${loading?'disabled':''}>Add image reading</button>`:''}</p>`:''}
     </section>
     ${notice?`<p class="danger" role="alert">${esc(notice)}</p>`:''}
     ${loading?`<p id="devicePhase" role="status"></p><progress id="deviceProgress" aria-label="Setup progress"></progress><button id="cancelDevice" class="outline">Cancel setup</button>`:
       `<p class="${failed||!enough?'danger':''}">${failed?esc(data.error):active?'Ready · '+esc(data.device)+(data.layers&&data.device!=='CPU'?' · '+esc(data.layers):'')+(data.smallKv?' · 8-bit context memory':'')+(data.speeds?.[chosen.id+'|'+(current?.id||'')]?' · '+'{} tokens/s'.replace('{}',data.speeds[chosen.id+'|'+(current?.id||'')]):''):chosen.installed?'':!enough?'Free up disk space to continue.':chosen.source==='file'?'Studio needs its runtime ('+sizeLabel(chosen.remaining)+' from GitHub) before it can load this file.':'Downloads '+sizeLabel(chosen.remaining)+' from Hugging Face and any required runtime from GitHub.'}</p>
       ${!active?(chosen.installed?prepare:''):'<button id="releaseDevice" class="outline">Unload from memory</button>'}`}
     <details class="deviceStorage" ${storageOpen?'open':''}><summary>Storage and runtime</summary><p>llama.cpp with Vulkan. The model unloads after 10 idle minutes.${chosen.path?' Model file: '+esc(chosen.path)+'.':''} Files stay in ${esc(data.folder)}.</p></details>
     <input type="hidden" id="modelName" value="${esc(chosen.id)}">`
   if(loading){
     const rows=info.querySelector('.deviceModels')
     rows.after($('devicePhase'),$('deviceProgress'),$('cancelDevice'))
     progress()
   }
   if(failed&&$('prepareDevice'))$('prepareDevice').textContent='Retry setup'
   if(failed||notice){const reason=info.querySelector('.danger:not(.memory):not(button)');if(reason)info.querySelector('.deviceModels').after(reason)}
   const input=$('modelSource')
   input.oninput=()=>{sourceText=input.value}
   info.querySelector('.addModel').ontoggle=e=>{if(e.target.isConnected)adding=e.target.open}
   input.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();$('addModel').click()}}
   if(focusSource&&adding){input.focus({preventScroll:true});input.setSelectionRange(...selection)}
   const list=info.querySelector('.deviceModels')
   if(scroll!==undefined)list.scrollTop=scroll
   if(reveal){const picked=list.querySelector('.picked');if(picked)list.scrollTop+=picked.getBoundingClientRect().top-list.getBoundingClientRect().top-4;reveal=false}
   const read=()=>{
     const layers=$('setupLayers')?.value
     return {...draft,name:$('setupName').value,device:$('setupDevice').value,context:Number($('setupContext').value),
       layers:layers==='some'?Number($('setupLayerCount')?.value??chosen.facts?.layers??20):layers,parallel:Number($('setupParallel').value),
       kv:$('setupKv').value==='auto'?undefined:$('setupKv').value,lookup:$('setupLookup').checked||undefined,
       ...($('setupThinking')?.checked?{thinking:true}:{thinking:undefined})}
   }
   info.querySelectorAll('[data-model]').forEach(b=>b.onclick=()=>{selectedId=b.dataset.model;draft=null;notice='';render()})
   if(draft)for(const id of ['setupDevice','setupContext','setupLayers','setupParallel','setupKv','setupLookup','setupThinking'])if($(id))$(id).onchange=()=>{draft=read();render()}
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
     if(!source){$('modelSource').focus();$('problem').textContent='Paste a link or the path to a GGUF model file.';return}
     $('addModel').disabled=true;$('addModel').textContent='Checking…'
     update('add-model',{source})
   }
   info.querySelectorAll('[data-ask-delete]').forEach(b=>b.onclick=()=>{deleting=b.dataset.askDelete;render()})
   info.querySelectorAll('[data-keep]').forEach(b=>b.onclick=()=>{deleting='';render()})
   info.querySelectorAll('[data-delete]').forEach(b=>b.onclick=()=>{
     b.disabled=true
     // The command names the model it acts on through selectedId.
     const keep=selectedId;selectedId=b.dataset.delete
     update('remove-model').then(()=>{if(data.models.some(m=>m.id===keep))selectedId=keep;render()})
   })
   // Add image reading downloads the model's vision file, then loads the model again with it.
   for(const [id,op] of Object.entries({prepareDevice:'prepare',addVision:'prepare',cancelDevice:'cancel',releaseDevice:'unload'})){
     const button=$(id)
     if(button)button.onclick=()=>{button.disabled=true;$('confirm').disabled=true;update(op,id==='addVision'?{vision:true}:undefined)}
   }
 }
 await update()
}

function modelScopeOptions(agents,target){
 const options=agents.map(a=>`<option value="${esc(a.id)}" ${a===target?'selected':''}>${esc(a.name)}</option>`)
 if(agents.length)options.push(`<option value="*" ${target==='*'?'selected':''}>All agents (current and new)</option>`)
 options.push(`<option value="" ${target==null?'selected':''}>New agents only</option>`)
 return options.join('')
}
function setupModel(target=node(selected),afterClose,{publishing=false}={}){
 let saving
 const agents=graph.nodes.filter(n=>['agent','decision'].includes(n.type))
 const agent=target===null?null:agents.includes(target)?target:agents[0]
 const choices=['Local','On device','API']
 // Hugging Face is no longer offered for new choices. An agent that already uses it keeps it in the list, and its
 // projects and deployments still run.
 const providers=Object.keys(providerInfo).filter(c=>c!=='Hugging Face'||agents.some(n=>provider(modelFor(n))==='Hugging Face')||provider(workspace.defaultModel||models[0])==='Hugging Face')
 // Apply to: one agent, every agent in the project and new ones (*), or new agents only ('').
 // Apply to changes the destination only. Keep the draft independent of that choice.
 const initial=agent?modelFor(agent):workspace.defaultModel||models[0]
 dialog(agents.length?'Choose a model':'Connect a model',`
 ${publishing?'<p class="publishModelHint">Choose a local model or a saved API connection. You will return to publishing after this step.</p>':''}
 <label class="field" ${agents.length?'':'hidden'}>Apply to<select id="applyTo">${modelScopeOptions(agents,target==="*"?"*":agent)}</select></label>
 <div class="segments" role="group" aria-label="Model source">${choices.map(c=>'<button data-mode="'+c+'">'+(c==='Local'?'No AI':c==='On device'?'Local models':c)+'</button>').join('')}</div>
 <label class="field" id="providerChoice" hidden>API provider<select id="apiProvider">${providers.map(c=>'<option value="'+c+'">'+esc(providerInfo[c].title)+'</option>').join('')}</select></label>
 <div id="providerFields"></div>
 <div id="modelNext" role="status"></div>
 <div class="danger" id="problem" role="alert"></div>`,agents.length?'Use this model':'Save',()=>{
   const name=$('modelName')?.value.trim(),key=$('key')?.value.trim()
   const invalid=(field,message)=>{
     $('modal').querySelectorAll('.modelIssue').forEach(t=>t.remove())
     const input=$(field)
     $('problem').textContent=message
     if(input)input.closest('label.field')?.removeAttribute('hidden')
     if(input){
       const tip=document.createElement('small')
       tip.className='modelIssue danger';tip.id='modelIssue';tip.setAttribute('role','alert');tip.textContent=message
       input.closest('label,.keyRow')?.after(tip)
       if(tip.isConnected)$('problem').textContent=''
       input.setAttribute('aria-invalid','true')
       input.setAttribute('aria-describedby',tip.isConnected?'modelIssue':'problem')
       input.focus();input.scrollIntoView({block:'center'})
     }
     return false
   }
   if((publishing||afterClose)&&providerInfo[active]?.env){
     if(!key&&!keys.has(active)&&!savedKeys.has(active)&&!envKeys.has(active))return invalid('key','Enter an API key or choose Local models to run on this computer.')
     if(publishing&&!envKeys.has(active)&&!$('rememberKey')?.checked)return invalid('rememberKey','Select Remember on this computer so the published agent can use this key, or choose Local models.')
   }
   if(active!=='Local'&&(!/^[\w./:-]{1,150}$/.test(name)||/^(device|hf):/.test(name)||/^(hf_|sk-)/.test(name))){
     return invalid('modelName',name?'Enter a model ID, not a key or URL.':'Choose a model or enter its model ID.')
   }
   if($('priceIn')){
     const input=$('priceIn').value,output=$('priceOut').value,id=active+'/'+(active==='Custom'?$('customName')?.value+':':'')+name
     if(input!==''&&output!==''&&$('priceIn').validity.valid&&$('priceOut').validity.valid)workspace.prices={...workspace.prices,[id]:{input:Number(input),output:Number(output),...($('priceCached')?.value!==''&&$('priceCached')?.validity.valid?{cached:Number($('priceCached').value)}:{})}}
     else if(input===''&&output===''&&workspace.prices?.[id]){const rest={...workspace.prices};delete rest[id];workspace.prices=rest}
     else if(input!==''||output!==''){$('problem').textContent='Enter both prices, or leave both blank.';return false}
   }
   if(key)keys.set(active,key)
   const remember=$('rememberKey')
   if(remember?.checked&&(key||(!savedKeys.has(active)&&keys.has(active))))saving=changeSavedKey('save',active,key||keys.get(active))
   else if(remember&&!remember.checked&&savedKeys.has(active))saving=changeSavedKey('forget',active)
   if(active==='Custom'&&!$('customName')?.value){$('problem').textContent='Save the endpoint first.';return false}
   const value=active==='Local'?models[0]:active==='Custom'?'custom:'+$('customName').value+':'+name:({'On device':'device:',OpenAI:'','Hugging Face':'hf:',Anthropic:'claude:',Gemini:'gemini:',DeepSeek:'deepseek:',OpenRouter:'openrouter:'})[active]+name
   const all=$('applyTo')?.value==='*',a=all?null:node($('applyTo')?.value),targets=all?agents:a?[a]:[]
   let chooses=false
   if(!a){workspace.defaultModel=value;delete workspace.defaultOptions}
   if(targets.length){
     checkpoint()
     for(const t of targets){
       if(t.model!==value){delete t.limit;delete t.temperature}
       t.model=value
       chooses=preferAutomatic(t)||chooses
     }
     if($('panel').classList.contains('researchDesk')){const q=$('query')?.value;save();run();if($('query'))$('query').value=q||''}
     else if(a)show(a.id)
     else if(agents.includes(node(selected)))show(selected)
     else{save();draw()}
   }else save()
   toast((all?'All agents now use '+modelLabel(value):'Model settings updated')+(chooses?'. With several tools, the model now chooses which to use.':''))
 })
 if(typeof afterClose==='function')$('modal').addEventListener('close',async()=>{await saving;afterClose()},{once:true})
 // Returning to a blocked task must configure that agent, not a future project.
 if(afterClose&&agent){
   const scope=$('applyTo')
   for(const option of [...scope.options])if(option.value!==agent.id&&option.value!=='*')option.remove()
   scope.value=agent.id
   if(scope.options.length===1)scope.parentElement.hidden=true
 }
 const confirmLabel=$('confirm').textContent
 $('modal').querySelector('#providerFields').addEventListener('input',e=>{
   $('modal').querySelectorAll('.modelIssue').forEach(t=>t.remove())
   $('providerFields').querySelectorAll('[aria-invalid]').forEach(field=>{field.removeAttribute('aria-invalid');field.removeAttribute('aria-describedby')})
   $('problem').textContent=''
 })
 // Keep each provider's form in this dialog only. Never copy keys into a project.
 const drafts=new Map(),deviceDraft={},fields=$('providerFields')
 let active,resume
 function select(c){
   if(c==='API')c=$('apiProvider').value
   const api=providers.includes(c)
   const mode=api?'API':choices.includes(c)?c:'Local'
   if(api)$('apiProvider').value=c
   else c=mode
   if(active==='On device')deviceDraft.leave?.()
   if(providers.includes(active)&&active!==c){
     const form=document.createDocumentFragment()
     form.append(...fields.childNodes)
     drafts.set(active,{form,resume})
   }
   resume=null
   $('providerChoice').hidden=!api
   active=c;$('problem').textContent='';$('cancel').textContent='Cancel'
   $('modelNext').textContent='';$('confirm').hidden=false;$('confirm').textContent=confirmLabel
   $('modal').querySelectorAll('.segments button').forEach(b=>{
     const selected=b.dataset.mode===mode
     b.classList.toggle('on',selected)
     b.setAttribute('aria-pressed',String(selected))
   })
   $('confirm').disabled=false
   if(drafts.has(c)){
     const saved=drafts.get(c)
     drafts.delete(c)
     fields.replaceChildren(saved.form)
     resume=saved.resume
     resume?.()
     return
   }
   if(c==='On device'){deviceSetup(initial,deviceDraft);return}
   if(c==='Local'){$('providerFields').innerHTML='<p>Without a model, the agent shows matching passages from its knowledge and runs its tools, but does not write answers.</p>';return}
   if(c==='Custom'){customSetup(initial);return}
   const p=providerInfo[c],remembered=savedKeys.has(c),fromEnv=envKeys.has(c)&&!remembered&&!keys.has(c)
   // An agent already on this provider keeps its model; otherwise the newest model is chosen once the list loads.
   const kept=provider(initial)===c,preset=kept?modelId(initial):''
   // One layout for every provider: the key with its link, a note on charges, the optional price, then the model.
   $('providerFields').innerHTML=`
   <label class="field" for="key">API key · <a href="${p.link}" target="_blank" rel="noopener noreferrer">Get a key</a></label>
   <div class="row keyRow"><input id="key" type="password" autocomplete="off" aria-label="API key" placeholder="${remembered?'Saved on this computer · leave blank to keep':keys.has(c)?'Key set · leave blank to keep':fromEnv?'Using '+p.env+' from the Studio server':'Paste your key'}">
   <button id="setPrice" class="outline" title="Optional: your price per million tokens, for costs in runs and deployments">Set your price (optional)</button></div>
   <p class="hint keyNote">Charges go to your ${providerName(c)} account. Keys never go into saved projects.</p>
   <div class="priceFields" hidden><label class="field">Input price, $ per 1M tokens<input id="priceIn" type="number" min="0" step="any"></label><label class="field">Output price, $ per 1M tokens<input id="priceOut" type="number" min="0" step="any"></label><label class="field">Cached input price, $ per 1M tokens (optional)<input id="priceCached" type="number" min="0" step="any"></label></div>
   ${diskSession?`<label class="check"><input id="rememberKey" type="checkbox" ${remembered||!keys.has(c)?'checked':''}> Remember on this computer (encrypted for your account)</label>`:''}
   ${keys.has(c)?'<button id="forget" class="danger">Forget session key</button>':''}
   <label class="field" ${p.typed?'hidden':''}>Model<select id="modelPick"></select></label>
   <label class="field" id="modelIdField" hidden>Model ID<input type="text" id="modelName" list="suggestions" value="${esc(preset)}" autocomplete="off" ${p.typed?'placeholder="owner/model, for example Qwen/Qwen3.5-9B"':''}></label>
   <datalist id="suggestions"></datalist>
   <p id="availability" class="hint" aria-live="polite"></p><p id="abilities" class="hint" hidden></p>
   ${location.protocol!=='file:'?'<button id="testKey" class="outline">Test connection</button><p id="keyStatus" role="status"></p>':'<p class="danger">Run node server.js and open the local URL to use cloud models.</p>'}`
   // The Model list shows the latest models by name; Other model ID takes any ID the provider offers.
   const fill=(ids,names={})=>{
     const value=$('modelName').value.trim(),short=latestModels(ids)
     if(value&&!short.includes(value)&&ids.includes(value))short.unshift(value)
     $('modelPick').innerHTML=short.map(id=>'<option value="'+esc(id)+'">'+esc(modelTitle(id,names))+'</option>').join('')+'<option value="">Other model ID…</option>'
     $('suggestions').innerHTML=ids.map(id=>'<option value="'+esc(id)+'">').join('')
     const pick=short.includes(value)?value:value||touched?'':short[0]||''
     $('modelPick').value=pick
     $('modelIdField').hidden=!!pick
     if(pick&&pick!==value){$('modelName').value=pick;$('modelName').dispatchEvent(new Event('input'))}
   }
   let touched=false
   $('modelName').addEventListener('input',()=>{if(!$('modelIdField').hidden)touched=true})
   fill(preset?[preset]:[])
   if(p.typed)$('modelIdField').hidden=false
   $('modelPick').onchange=()=>{
     touched=true
     $('modelIdField').hidden=!!$('modelPick').value
     if($('modelPick').value)$('modelName').value=$('modelPick').value
     else{$('modelName').value='';$('modelName').focus()}
     $('modelName').dispatchEvent(new Event('input'))
   }
   const picker=$('modelPick')
   let requestNumber=0
   const load=()=>{
     if(location.protocol==='file:'||p.typed)return
     resume=load
     const request=++requestNumber
     $('availability').textContent='Loading the latest models…'
     fetchModels(c).then(({models:ids,names,abilities})=>{if(picker.isConnected&&request===requestNumber&&active===c){resume=null;fill(ids,names);$('availability').textContent='';showAbilities(c,abilities)}})
       .catch(e=>{if(picker.isConnected&&request===requestNumber){resume=null;$('availability').textContent=e.message}})
   }
   $('key').addEventListener('change',()=>{if($('key').value.trim()){liveModels.delete(c);load()}})
   load()
   // Your own price for the model, as your account is billed. It sets costs in runs
   // and tests, and MODEL_PRICES in deployments. The fields open when the model already has one.
   priceEditor(c)()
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
   if($('forget'))$('forget').onclick=()=>{keys.delete(c);select(c)}
 }
 function priceEditor(provider){
   const prices=new Map(),box=fields.querySelector('.priceFields'),button=$('setPrice')
   const input=$('priceIn'),output=$('priceOut'),cached=$('priceCached'),model=$('modelName'),endpoint=$('customName')
   let previous
   const show=()=>{
     const id=provider+'/'+(endpoint?endpoint.value+':':'')+model.value.trim()
     if(id===previous)return
     if(previous&&!previous.endsWith('/'))prices.set(previous,{input:input.value,output:output.value,cached:cached?.value})
     const own=prices.get(id)||workspace.prices?.[id]
     // A price entered before the first list arrives belongs to the first model.
     if(!previous?.endsWith('/')||own){
       input.value=own?.input??'';output.value=own?.output??''
       if(cached)cached.value=own?.cached??''
     }
     previous=id
     if(own)box.hidden=false
     button.hidden=!box.hidden||!!endpoint&&!endpoint.value
   }
   button.onclick=()=>{box.hidden=false;button.hidden=true;input.focus()}
   model.addEventListener('input',show)
   return show
 }
 // A custom endpoint can have its own list of models.
 function customSetup(initial){
   const kept=provider(initial)==='Custom'?/^custom:([A-Z0-9_]+):(.+)$/.exec(initial):null
   const names=[...customEndpoints],chosen=kept?.[1]||names[0]||''
   const editable=!!diskSession
   $('providerFields').innerHTML=`
   <label class="field">Endpoint<select id="customName">${names.map(n=>'<option value="'+esc(n)+'" '+(n===chosen?'selected':'')+'>'+esc(n)+'</option>').join('')}${editable?'<option value="">New endpoint…</option>':''}</select></label>
   <div id="newEndpoint" hidden>
     <label class="field">Name<input id="endpointName" maxlength="40" placeholder="OLLAMA" autocomplete="off"></label>
     <label class="field">Address<input id="endpointUrl" placeholder="http://127.0.0.1:11434/v1" autocomplete="off"></label>
     <label class="field">API key (optional)<input id="endpointKey" type="password" autocomplete="off" placeholder="Leave blank if the server needs none"></label>
     <button id="saveEndpoint" class="outline">Save endpoint</button>
   </div>
   <p class="hint">Any OpenAI-compatible chat API: Ollama (http://127.0.0.1:11434/v1), LM Studio (http://127.0.0.1:1234/v1), vLLM, llama.cpp, Azure OpenAI, Mistral, Groq or a company gateway. Plain http works only for a server on this computer. ${editable?'Studio saves the address in Keys & connections and the key encrypted on this computer.':'Start the Studio server to set this up.'} Deployments read CUSTOM_NAME_URL and CUSTOM_NAME_KEY.</p>
   <label class="field">Model<select id="modelPick"></select></label>
   <label class="field" id="modelIdField" hidden>Model ID<input type="text" id="modelName" value="${esc(kept?.[2]||'')}" autocomplete="off"></label>
   <p id="availability" class="hint" aria-live="polite"></p>
   <button id="setPrice" class="outline" title="Optional: your price per million tokens, for costs in runs and deployments">Set your price (optional)</button>
   <div class="priceFields" hidden><label class="field">Input price, $ per 1M tokens<input id="priceIn" type="number" min="0" step="any"></label><label class="field">Output price, $ per 1M tokens<input id="priceOut" type="number" min="0" step="any"></label><label class="field">Cached input price, $ per 1M tokens (optional)<input id="priceCached" type="number" min="0" step="any"></label></div>
   <div class="row"><button id="testKey" class="outline">Test connection</button>${editable?'<button id="removeEndpoint" class="outline">Remove endpoint</button>':''}</div><p id="keyStatus" role="status"></p>`
   // A price for this endpoint's model, as for other providers: costs in runs and MODEL_PRICES in deployments.
   const showPrice=priceEditor('Custom')
   const pick=$('modelPick'),field=$('modelIdField'),idInput=$('modelName'),status=$('availability')
   function fill(ids){
     const value=idInput.value.trim()
     pick.innerHTML=ids.map(id=>'<option value="'+esc(id)+'">'+esc(id)+'</option>').join('')+'<option value="">Other model ID…</option>'
     pick.value=ids.includes(value)?value:value?'':ids[0]||''
     field.hidden=!!pick.value
     if(pick.value)idInput.value=pick.value
     showPrice()
   }
   pick.onchange=()=>{field.hidden=!!pick.value;if(pick.value)idInput.value=pick.value;else{idInput.value='';idInput.focus()};showPrice()}
   async function load(){
     const name=$('customName').value
     $('newEndpoint').hidden=!!name||!editable
     if($('removeEndpoint'))$('removeEndpoint').hidden=!name
     pick.closest('label').hidden=!name
     if(!name){fill([]);field.hidden=true;status.textContent='';return}
     status.dataset.loading='1'
     status.textContent='Loading the models '+name+' offers…'
     try{
       const response=await fetch('/provider-models',{method:'POST',headers:studioHeaders(),body:JSON.stringify({provider:'Custom',name})})
       const data=await response.json().catch(()=>({}))
       if(!response.ok)throw Error(data.error||'Could not load the model list.')
       if(!pick.isConnected||$('customName')?.value!==name)return
       fill(data.models||[]);status.textContent=data.models?.length?'':'The server lists no models. Enter the model ID.'
     }catch(e){if(pick.isConnected&&$('customName')?.value===name){fill([]);field.hidden=false;status.textContent=e.message+' You can still enter a model ID.'}}
     finally{if(pick.isConnected&&$('customName')?.value===name)delete status.dataset.loading}
   }
   const endpoint=$('customName'),secret=$('endpointKey'),modelDrafts=new Map()
   let lastEndpoint=endpoint.value
   endpoint.onchange=()=>{
     modelDrafts.set(lastEndpoint,idInput.value)
     lastEndpoint=endpoint.value
     idInput.value=modelDrafts.get(lastEndpoint)||''
     fill([])
     load()
   }
   resume=()=>{if(status.dataset.loading)load()}
   if($('removeEndpoint'))$('removeEndpoint').onclick=async()=>{
     const name=$('customName').value
     if(!name||!confirm('Remove the '+name+' endpoint and its saved key? Agents that use it stop working until you add it again.'))return
     const response=await fetch('/connections',{method:'POST',headers:studioHeaders(),body:JSON.stringify({action:'model-forget',name})})
     const data=await response.json().catch(()=>({}))
     if(!response.ok){if(endpoint.isConnected)$('problem').textContent=data.error||'Could not remove the endpoint.';return}
     customEndpoints.delete(name);endpoint.querySelector('option[value="'+name+'"]')?.remove();if(endpoint.isConnected)endpoint.onchange();else status.dataset.loading='1'
   }
   if($('saveEndpoint'))$('saveEndpoint').onclick=async()=>{
     const name=$('endpointName').value.trim().toUpperCase().replace(/[^A-Z0-9]+/g,'_').replace(/^_+|_+$/g,'')
     try{
       const response=await fetch('/connections',{method:'POST',headers:studioHeaders(),body:JSON.stringify({action:'model-save',name,url:$('endpointUrl').value.trim(),key:$('endpointKey').value.trim()})})
       const data=await response.json().catch(()=>({error:'Start the latest Studio server and reload.'}))
       if(!response.ok)throw Error(data.error)
       customEndpoints.add(name)
       if(![...endpoint.options].some(o=>o.value===name))endpoint.insertAdjacentHTML('afterbegin','<option value="'+esc(name)+'">'+esc(name)+'</option>')
       endpoint.value=name;secret.value=''
       if(endpoint.isConnected){$('problem').textContent='';endpoint.onchange()}
       else status.dataset.loading='1'
     }catch(e){if(endpoint.isConnected)$('problem').textContent=e.message;else status.textContent=e.message}
   }
   $('testKey').onclick=async()=>{
     const s=$('keyStatus'),model=idInput.value.trim(),name=$('customName').value
     if(!name||!model){s.textContent='Choose an endpoint and a model first.';return}
     const button=$('testKey')
     button.disabled=true;s.textContent='Sending a one-word test message…'
     try{
       const response=await fetch('/generate',{method:'POST',headers:studioHeaders(),signal:AbortSignal.timeout(90000),body:JSON.stringify({provider:'Custom',model:name+':'+model,instructions:'Reply with the single word OK.',input:'Test',history:[],passages:'',limit:16})})
       const data=await response.json().catch(()=>({error:'Start the latest Studio server and reload.'}))
       if(!response.ok)throw Error(data.error)
       s.textContent='Connected · '+model+' replied. Select '+$('confirm').textContent+' to finish.'
     }catch(e){s.textContent=e.name==='TimeoutError'?'No reply within 90 seconds. Check that the server is running.':'Not connected · '+e.message}
     finally{button.disabled=false}
   }
   load()
 }
 $('apiProvider').onchange=e=>select(e.target.value)
 $('modal').querySelectorAll('.segments button').forEach(b=>b.onclick=()=>{
   if(!b.classList.contains('on'))select(b.dataset.mode)
 })
 select(provider(initial))
 $('modal').addEventListener('close',()=>{
   for(const root of [fields,...Array.from(drafts.values(),d=>d.form)]){
     root.querySelectorAll('input[type=password]').forEach(input=>input.value='')
   }
   drafts.clear()
 },{once:true})
}
// Opt-in local memory stays outside project JSON and deployment bundles.
function deviceMemory(project,history,write=false){
 if(project!==graph)return history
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
// Facts the agents remember about the person testing (Memory block → Remember facts). Like the chat page, Studio keeps
// them in this browser, outside the project, exports and deployments.
const factsKept=new Map()
function savedFacts(project){
 if(factsKept.has(project.id))return factsKept.get(project.id)
 try{
   const list=JSON.parse(localStorage.getItem('studio-facts:'+project.id)||'[]')
   return Array.isArray(list)?list.filter(f=>typeof f==='string').slice(-30):[]
 }catch{return []}
}
function saveFacts(project,list){
 list=list.map(f=>String(f).trim().slice(0,200)).filter(Boolean).slice(-30)
 factsKept.set(project.id,list)
 try{list.length?localStorage.setItem('studio-facts:'+project.id,JSON.stringify(list)):localStorage.removeItem('studio-facts:'+project.id)}catch{toast('Could not save what the agent remembers in this browser.')}
}
function showFacts(m){
 const box=$('factsList')
 if(!box)return
 const facts=savedFacts(graph)
 box.innerHTML='<h3>What the agent remembers</h3>'+(facts.length?facts.map((f,i)=>'<div class="sourceRow factRow"><input data-fact="'+i+'" value="'+esc(f)+'" maxlength="200" aria-label="Remembered fact"><button class="outline" data-forget="'+i+'" title="Forget this" aria-label="Forget this fact">'+icon('Trash2',15)+'</button></div>').join('')+'<button class="outline full" id="forgetFacts">Forget everything</button>':'<p class="hint">Nothing yet. Tell the agent about yourself in a test chat, for example your name or how you like answers.</p>')
 const change=list=>{saveFacts(graph,list);showFacts(m)}
 box.querySelectorAll('[data-fact]').forEach(input=>input.onchange=()=>{const next=[...facts];next[+input.dataset.fact]=input.value;change(next)})
 box.querySelectorAll('[data-forget]').forEach(b=>b.onclick=()=>change(facts.filter((_,i)=>i!==+b.dataset.forget)))
 if($('forgetFacts'))$('forgetFacts').onclick=()=>change([])
}
function memorySettings(m){
 const box=$('memorySettings')
 if(!box)return
 box.innerHTML=(m.facts?'<div id="factsList"></div>':'')+'<div id="deviceTurns"></div>'
 showFacts(m)
 const key='studio-memory:'+m.id,turns=$('deviceTurns')
 try{
   const enabled=localStorage.getItem(key)!==null
   turns.innerHTML='<p>Keeps chats in this browser across restarts. Not included in exports.</p><button class="outline full" id="keepTurns">'+(enabled?'Forget saved turns and disable':'Remember on this device')+'</button>'
   $('keepTurns').onclick=()=>{
     try{
       if(enabled){
         localStorage.removeItem(key)
         for(const a of graph.nodes.filter(n=>n.type==='agent'&&attached(n.id).includes(m)))historyTurns.delete(a.id)
       }else localStorage.setItem(key,'[]')
       memorySettings(m)
     }catch{toast('Browser storage is unavailable.')}
   }
 }catch{turns.textContent='Browser storage is unavailable.'}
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
 dialog('Import a Markdown skill','<label class="field">Skill file<input id="importGuide" type="file" accept=".md,.txt"></label><label class="field">Instructions<textarea rows="10" id="guidePreview" maxlength="24000"></textarea></label><label class="field">Supporting notes (optional)<input multiple type="file" accept=".md,.txt,.csv" id="skillNotes"></label><p id="notesReady"></p>','Create agent',()=>{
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
   newProject({name:'Skill assistant',nodes,edges})
   if(modelFor(agent)===models[0]){show(agent.id);queueMicrotask(()=>setupModel(agent))}
   else run()
 })
 const button=$('confirm')
 button.disabled=true
 selectWriter(agent).finally(()=>{button.disabled=false})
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
const projectSite='https://github.com/sentinel-intelligence-labs/sentinel-studio'
// Help → Studio guide. A language file names its own guide as the translation of this path; without one the English opens.
function openGuide(){window.open(projectSite+'/blob/main/'+(studioLanguage.translate('docs/Studio-guide.md')||'docs/Studio-guide.md'),'_blank','noopener')}
// Help → Report a problem: a new GitHub issue with the version and system filled in. Nothing is sent until the person
// submits it there, and nothing from their projects is included.
async function reportProblem(){
 const about=[]
 if(location.protocol==='http:'){
   const [version,system]=await Promise.all([updateCall('status').then(s=>s.current).catch(()=>''),backgroundCall('status').then(s=>({win32:'Windows',darwin:'macOS',linux:'Linux'})[s.platform]).catch(()=>'')])
   if(version)about.push('Studio '+version)
   if(system)about.push(system)
 }
 const browser=navigator.userAgent.match(/(Edg|Firefox|Chrome|Version)\/(\d+)/)
 if(browser)about.push(({Edg:'Edge',Version:'Safari'}[browser[1]]||browser[1])+' '+browser[2])
 const body='**What happened?**\n\n\n**What did you do just before?**\n\n\n---\n'+about.join(' · ')+'\n\n<!-- Please leave out API keys and personal data. For a security problem, report it privately instead: '+projectSite+'/security/advisories/new -->\n'
 window.open(projectSite+'/issues/new?body='+encodeURIComponent(body),'_blank','noopener')
}
const menus={
 File:[['Sparkles','Create an agent…',()=>describeBuild()],['LayoutTemplate','Templates…',templates],['Library','Library…',()=>openLibrary()],['Plus','Blank canvas',blankProject],'-',
   ['FolderOpen','My projects…',myProjects],['FolderOpen','Open file…',()=>$('importFile').click()],['BookOpen','New agent from SKILL.md…',importSkill],['Upload','Import from Flowise or Agent Builder…',importForeign],'-',
   ['Pencil','Rename',rename],['Copy','Duplicate',duplicateProject],['Download','Export…',saveAs],['Files','Compare with file…',compareWithFile],
   ...(location.protocol==='http:'?['-',['Upload','Local deployments',()=>deploymentManager()]]:[])],
 Edit:[['Undo2','Undo',()=>restore(undo,redo)],['Redo2','Redo',()=>restore(redo,undo)],'-',['CircleCheck','Check workflow',()=>checkWorkflow()],['WandSparkles','Improve with AI…',()=>$('improveDesign').disabled?toast('Choose a model for an agent first.'):improveDesign()],['Layers','Group agents…',groupAgents],['Workflow','Auto arrange',arrange]],
 View:[['Plus','Zoom in',()=>$('plus').click()],['Minus','Zoom out',()=>$('minus').click()],['Maximize','Fit to view',fit],'-',
   ['Search','Find a block',findBlock],[()=>$('compactView').getAttribute('aria-pressed')==='true'?'Check':'Layers','Hide resources attached to agents',()=>$('compactView').click()],
   [()=>$('codeView').getAttribute('aria-pressed')==='true'?'Check':'Braces','Project as code',()=>$('codeView').click()],[()=>$('library').hidden?'PanelLeft':'Check','Components panel',toggleLibrary],'-',
   ['ChevronRight','Next tab',()=>activate((workspace.index+1)%sessions.length)],['X','Close tab',()=>closeTab(workspace.index)]],
 // Studio-wide settings first, then this project's.
 Settings:[['BrainCircuit','Models',()=>modelLibrary()],['KeyRound','Keys & connections',()=>connections()],'-',['ShieldCheck','Permissions',security],['CircleCheck','Test settings',openHarness],['BookOpen','Project resources',()=>{if(!busy)resourceBrowser(node(selected))}]],
 Help:[['Sparkles','Quick start',guide],['CircleHelp','Canvas guide',tips],['BookOpen','Studio guide',openGuide],'-',['Flag','Report a problem',reportProblem]]
}
menus.Settings.push('-',['Settings2','Language',languageSettings],['Moon','Appearance',appearanceSettings])
if(location.protocol==='http:')menus.Help.push('-',['Download','Updates',studioUpdates])
if(location.protocol==='http:')menus.Settings.push(['Power','Keep Studio running',backgroundSettings])
// Settings → Add to Start menu (Applications on a Mac): starts Studio without looking for its folder. Choosing it again
// removes it. Only the downloaded package on this computer offers it. After an hour with Studio, it is mentioned once.
if(location.protocol==='http:')setTimeout(async()=>{
 let s
 try{s=await backgroundCall('status')}catch{return}
 if(!s.packaged)return
 const [added,add,now,gone,tip]=s.platform==='win32'?['In the Start menu','Add to Start menu','Sentinel Studio is in the Start menu.','Sentinel Studio is no longer in the Start menu.','Start Studio without its folder: Settings → Add to Start menu.']:
   s.platform==='darwin'?['In Applications','Add to Applications','Sentinel Studio is in Applications.','Sentinel Studio is no longer in Applications.','Start Studio without its folder: Settings → Add to Applications.']:
   ['In the applications menu','Add to applications menu','Sentinel Studio is in the applications menu.','Sentinel Studio is no longer in the applications menu.','Start Studio without its folder: Settings → Add to applications menu.']
 menus.Settings.push([()=>s.inApps?'Check':'AppWindow',()=>s.inApps?added:add,async()=>{
   try{s=await backgroundCall('apps',{on:!s.inApps});toast(s.inApps?now:gone)}catch(e){toast(e.message)}
 }])
 const first=Number(localStorage.getItem('studioFirstUse'))||Date.now()
 localStorage.setItem('studioFirstUse',first)
 if(!s.inApps&&Date.now()-first>3600e3&&!localStorage.getItem('studioAppsTip')){localStorage.setItem('studioAppsTip','1');toast(tip)}
},1500)
// Settings → Keep Studio running. Studio stops when its last window closes; here it can carry on, start at sign-in, or
// be stopped at once. A copy that runs in a terminal stops with that terminal instead.
async function backgroundCall(action,extra={}){
 const r=await fetch('/background',{method:'POST',headers:studioHeaders(),body:JSON.stringify({action,...extra})})
 const data=await r.json().catch(()=>({error:'Start the latest Studio server and reload.'}))
 if(!r.ok)throw Error(data.error)
 return data
}
function backgroundSettings(){
 dialog('Keep Studio running','<div id="backgroundBox"><p>Checking…</p></div>')
 async function draw(){
   const box=$('backgroundBox')
   if(!box)return
   let s
   try{s=await backgroundCall('status')}catch(e){box.innerHTML='<p class="danger">'+esc(e.message)+'</p>';return}
   const option=(id,on,label)=>'<label class="check"><input type="checkbox" id="'+id+'"'+(on?' checked':'')+'> '+label+'</label>'
   box.innerHTML='<p>Schedules, triggers, chat apps such as Telegram, and shared links work only while Studio runs.</p>'+
     (s.background?option('bgKeep',s.keep,'Keep running when I close Studio')
       :'<p class="hint">'+(s.packaged?'Studio runs in a terminal window now. Closing that window stops it.':'This copy runs from source. Closing its terminal stops Studio.')+'</p>')+
     (s.packaged?option('bgLogin',s.atLogin,'Start in the background each time I sign in to this computer')+
       (s.elsewhere?'<p class="hint">Sign-in now starts a Studio in another folder. Turn this off and on to start this one instead.</p>':''):'')+
     (s.background&&s.keep?'<p class="hint">To see Studio again after closing it, start it as usual.</p>':'')+
     '<div id="bgStopBox"><button class="outline danger" id="bgQuit">Stop Studio</button></div>'
   const change=(id,action)=>{if($(id))$(id).onchange=async e=>{try{await backgroundCall(action,{on:e.target.checked})}catch(err){toast(err.message)}draw()}}
   change('bgKeep','keep');change('bgLogin','login')
   // Asks here, in words, before stopping: one click must not stop everything by surprise.
   $('bgQuit').onclick=()=>{
     $('bgStopBox').innerHTML='<p><b>Stop Studio completely?</b></p><div class="releaseButtons"><button class="outline" id="bgStay">Keep running</button><button class="primary danger" id="bgStop">Stop Studio</button></div>'
     $('bgStay').onclick=draw
     $('bgStop').onclick=async()=>{
       try{await backgroundCall('quit')}catch(e){return toast(e.message)}
       box.innerHTML='<div class="runState stopped">'+icon('CircleStop',18)+'<div><b>Studio has stopped</b><small>You can close this page. Start Studio again to continue.</small></div></div>'
     }
   }
 }
 draw()
}
// Help → Updates: signed updates of the downloaded package (backend/updates.js).
async function updateCall(action){
 const r=await fetch('/updates',{method:'POST',headers:studioHeaders(),body:JSON.stringify({action})})
 const data=await r.json().catch(()=>({}))
 if(!r.ok&&!data.current)throw Error(data.error||'Could not reach Studio.')
 if(!r.ok&&action==='restart')throw Error(data.error)
 return data
}
function studioUpdates(){
 dialog('Updates','<div id="updateBox"><p>Checking…</p></div>')
 async function draw(action='status',working){
   const box=$('updateBox')
   if(!box)return
   if(working)box.querySelectorAll('button').forEach(b=>b.disabled=true),box.insertAdjacentHTML('beforeend','<p role="status">'+esc(working)+'</p>')
   let s
   try{s=await updateCall(action)}catch(e){box.innerHTML='<p class="danger">'+esc(e.message)+'</p>';return}
   const when=s.checked?new Date(s.checked).toLocaleString():''
   box.innerHTML='<p>Sentinel Studio <b>'+esc(s.current)+'</b>'+(s.applied&&!s.applied.rollback?' · updated from '+esc(s.applied.from):'')+'</p>'+
     (!s.packaged?'<p>This copy runs from source. Update it with git pull.</p>':
     s.ready?'<p><b>'+(s.ready.rollback?'Version '+esc(s.ready.version)+' is ready to go back to.':'Version '+esc(s.ready.version)+' is downloaded and checked.')+'</b> Restart Studio to use it. Projects, keys and local agents stay as they are.</p><button class="primary" id="updRestart">Restart now</button>':
     s.latest?'<p><b>Version '+esc(s.latest)+' is available.</b></p>'+(s.notes?'<p class="hint">'+esc(s.notes)+'</p>':'')+'<button class="primary" id="updDownload">Download and check</button>':
     '<p>'+(when?'Up to date · checked '+esc(when):'Not checked yet.')+'</p>')+
     (s.error?'<p class="danger">'+esc(s.error)+'</p>':'')+
     (s.packaged?'<div class="releaseButtons"><button class="outline" id="updCheck">Check now</button>'+(s.previous?'<button class="outline" id="updBack">Go back to '+esc(s.previous)+'</button>':'')+'</div>':'')+
     '<p class="hint">'+({auto:'Studio checks once a day and downloads new versions in the background. Each package is signed by Sentinel and checked before it is used, and the version it replaces is kept so you can go back.',notify:'Studio checks once a day and tells you when a new version is out (updates is set to notify).',off:'Update checks are off (updates is set to off).'}[s.mode]||'')+'</p>'
   const on=(id,fn)=>{if($(id))$(id).onclick=fn}
   on('updCheck',()=>draw('check','Checking…'))
   on('updDownload',()=>draw('download','Downloading and checking the package…'))
   on('updBack',()=>draw('rollback'))
   on('updRestart',async()=>{
     try{await updateCall('restart')}catch(e){toast(e.message);return}
     box.innerHTML='<p role="status">Restarting Studio…</p>'
     await new Promise(r=>setTimeout(r,1500))
     for(let i=0;i<90;i++){
       try{const r=await fetch('/studio-status',{cache:'no-store'});if(r.ok){location.reload();return}}catch{}
       await new Promise(r=>setTimeout(r,1000))
     }
     box.innerHTML='<p class="danger">Studio did not come back. Start it again with the launcher.</p>'
   })
 }
 draw()
}
// Once per version: say when an update is ready or has just been put in place.
if(location.protocol==='http:')setTimeout(async()=>{
 try{
   const s=await updateCall('status'),seen=localStorage.getItem('studioUpdateSeen')
   const note=s.ready&&!s.ready.rollback?['ready:'+s.ready.version,'Version '+s.ready.version+' is ready. Restart from Help → Updates.']:s.applied&&!s.applied.rollback?['applied:'+s.applied.version,'Updated to '+s.applied.version+'.']:null
   if(note&&seen!==note[0]){localStorage.setItem('studioUpdateSeen',note[0]);toast(note[1])}
 }catch{}
},20000)
// Studio's language, kept in this browser. Studio reloads to draw everything in the new language.
// Light, dark or the system's choice. It applies at once and is kept in this browser.
function appearanceSettings(){
 const now=studioTheme.choice()
 dialog('Appearance','<div class="segments" role="radiogroup" aria-label="Appearance">'+[['','System'],['light','Light'],['dark','Dark']].map(([v,l])=>'<button type="button" role="radio" data-theme="'+v+'" class="'+(now===v?'on':'')+'" aria-checked="'+(now===v)+'">'+l+'</button>').join('')+'</div>'+
   '<p class="hint">System follows your device. When the device has no preference, Studio is dark.</p>')
 for(const b of document.querySelectorAll('[data-theme]'))b.onclick=()=>{
   studioTheme.set(b.dataset.theme)
   for(const x of document.querySelectorAll('[data-theme]')){x.classList.toggle('on',x===b);x.setAttribute('aria-checked',String(x===b))}
 }
}
function languageSettings(){
 const auto=uiLanguages[pickLanguage('')]
 dialog('Language','<label class="field">Studio’s language<select id="uiLanguage"><option value="">Automatic · follows the browser</option>'+
   Object.entries(uiLanguages).map(([code,name])=>'<option value="'+code+'" translate="no" '+(studioLanguage.choice===code?'selected':'')+'>'+name+'</option>').join('')+'</select></label>'+
   '<p class="hint" id="autoLanguage">The browser’s language gives <span translate="no">'+esc(auto)+'</span>.</p>'+
   '<p class="hint">Agents answer in the language people write in. A chat page’s language is set under Chat output → Customize the chat page.</p>'+
   '<button class="primary" id="applyLanguage">Apply</button>')
 $('applyLanguage').onclick=()=>{
   if(busy)return toast('Wait for the run to finish, then change the language.')
   try{if($('uiLanguage').value)localStorage.setItem('studio.language',$('uiLanguage').value);else localStorage.removeItem('studio.language')}catch{return toast('This browser does not allow Studio to keep the choice.')}
   location.reload()
 }
}
function initWorkspace(){
 // The logo opens My projects.
 for(const b of document.querySelectorAll('main .brand')){
   if(location.hash==='#desktop')b.innerHTML=icon('FolderOpen',20)+'My projects'
   b.title='My projects';b.setAttribute('role','link');b.tabIndex=0;b.onclick=myProjects;b.onkeydown=e=>{if(e.key==='Enter')myProjects()}}
 for(const [name,opts] of Object.entries(menus)){
   const b=document.createElement('button');b.textContent=name;b.onclick=()=>menu(b,opts);$('menus').append(b)
 }
 $('models').innerHTML=icon('BrainCircuit',17)+'<span>Models</span>'
 $('models').onclick=()=>modelLibrary()
 $('models').title='Models and API keys';$('security').title='Permissions';$('security').setAttribute('aria-label','Permissions');$('run').title='Test the workflow, inspect runs and deploy it'
 $('newTab').innerHTML=icon('Plus',17);$('newTab').onclick=blankProject;configureNavigation()
 $('guide').innerHTML=icon('Sparkles',16)+'Quick start';$('guide').onclick=guide;$('guide').hidden=true
 $('compactView').innerHTML=icon('Layers',18)
 $('library').hidden=mobile();library();show(mobile()?undefined:selected,false);fit()
 window.onresize=fit
 function localLink(){
   if(location.hash==='#research'){history.replaceState(null,'',location.pathname);openPaperDesk();return}
   if(location.hash==='#business'){history.replaceState(null,'',location.pathname);templates();return}
   if(location.hash==='#build'){history.replaceState(null,'',location.pathname);describeBuild();return}
   if(location.hash==='#smart'){
     history.replaceState(null,'',location.pathname)
     const index=workspace.projects.findIndex(p=>p.name==='Smart museum'&&p.nodes.some(n=>n.type==='decision'))
     if(index<0)newProject(smartMuseum());else activate(index)
     run();if($('query'))$('query').value=sample()
     return
   }
   if(location.hash!=='#local')return
   history.replaceState(null,'',location.pathname)
   const i=workspace.projects.findIndex(g=>g.name==='On-device assistant'&&g.nodes.some(m=>m.type==='agent'&&provider(modelFor(m))==='On device'))
   if(i<0)newProject(localAssistant())
   else activate(i)
 }
 window.addEventListener('hashchange',localLink)
 if(['#local','#smart','#build','#business','#research'].includes(location.hash))localLink()
 else if(location.hash==='#home'){history.replaceState(null,'',location.pathname);myProjects()}
}


function profileValues(agent){
 return {model:modelFor(agent),temperature:agent.temperature??'',limit:agent.limit??''}
}
function modelLibrary(target=node(selected)){
 const agents=graph.nodes.filter(n=>n.type==='agent'||n.type==='decision')
 const list=workspace.presets||[]
 if(!list.length)return setupModel(target)
 dialog('Model library','<label class="field">Apply to<select id="presetAgent">'+modelScopeOptions(agents,target)+'</select></label><p>Choose a preset to apply a copy. Keys are managed separately for this session.</p>'+
 list.map((item,i)=>'<div class="preset"><button data-preset="'+i+'" class="choice">'+icon('BrainCircuit')+'<span>'+esc(item.name)+'<small>'+esc(modelLabel(item.model))+' · '+esc(item.limit||'Default')+' tokens</small></span></button><button data-forget="'+i+'" aria-label="Remove preset '+esc(item.name)+'">'+icon('Trash2',16)+'</button></div>').join('')+
 '<button class="outline full" id="configureProvider">Configure model or API key</button>')
 const current=()=>$('presetAgent').value==='*'?'*':node($('presetAgent').value)
 $('configureProvider').onclick=()=>setupModel(current()||null)
 $('modal').querySelectorAll('[data-preset]').forEach(b=>b.onclick=()=>{
   const a=current(),profile=profileValues(list[+b.dataset.preset])
   $('modal').close()
   if(!a||a==='*'){workspace.defaultModel=profile.model;workspace.defaultOptions=profile}
   if(a){
     checkpoint()
     for(const t of a==='*'?agents:[a])Object.assign(t,profile)
     if(a!=='*')show(a.id)
     else if(agents.includes(node(selected)))show(selected)
     else{save();draw()}
   }else save()
   toast('Preset applied')
 })
 $('modal').querySelectorAll('[data-forget]').forEach(b=>b.onclick=()=>{
   const a=current()
   if(!confirm('Remove this saved model preset? Agents using a copy will keep their settings.'))return
   list.splice(+b.dataset.forget,1);save();modelLibrary(a)
 })
}
function autonomousServices(g){
 const agents=(g?.nodes||[]).filter(n=>n.type==='agent'&&n.toolMode==='Autonomous')
 return [...(agents.some(n=>n.extensions?.web!==false)?['autonomous web search, downloads and read-only tools']:[]),...(agents.some(n=>n.extensions?.browser===true)?['the websites the agent opens in its browser']:[])]
}
function testAutonomous(signal,counts={models:0},spend=costMeter(),activity){
 return (n,payload,event,run)=>requestAutonomous(n,payload,signal,{run,counts,spend,activity,testing:true})
}
// Test settings: the test questions and their checks, a comparison or skill improvement, and the limits every run
// uses. Changes save as they are made; Test → Test cases runs them.
async function openHarness(after){
 if(busy)return
 const modelsUsed=[...new Set(graph.nodes.filter(n=>['agent','decision'].includes(n.type)).map(n=>modelFor(n)).filter(m=>m!==models[0]))]
 const cases=workflowDefaults(graph)
 const budget=graph.budget||{}
 dialog('Test settings · '+esc(graph.name),'<div id="harness"><div class="segments" role="tablist"><button type="button" role="tab" data-pane="tests" class="on" aria-selected="true">Tests</button><button type="button" role="tab" data-pane="limits" aria-selected="false">Limits</button></div><div data-pane-box="limits" hidden><p>Limits apply to every run, in tests and after deployment.</p>'+
   '<div class="hLimits">'+['models','tools'].map(k=>'<label class="field">'+(k==='models'?'Model calls':'Tool calls')+' per run<input type="number" min="0" max="500" id="cap'+k+'" value="'+esc(budget[k])+'" placeholder="No additional limit"></label>').join('')+'</div>'+
   '<small>Leave blank for the defaults; 0 blocks calls.</small><details class="hAdvanced"><summary>Context, recovery and evaluation</summary><div class="hLimits"><label class="field">Context limit per call (characters)<input id="capcontext" type="number" min="100" max="75000" placeholder="Model default" value="'+esc(budget.context)+'"></label><label class="field">Additional model attempts<select id="capretries">'+[0,1,2].map(i=>'<option '+(budget.retries===i?'selected':'')+'>'+i+'</option>').join('')+'</select></label><label class="field">Target duration per test (seconds)<input id="timeGoal" type="number" min="1" max="600" value="'+esc(graph.evaluation?.seconds)+'" placeholder="No target"></label><label class="field">Cost per call for models without a known price ($)<input id="callPrice" type="number" min="0" step="any" value="'+esc(graph.evaluation?.price)+'" placeholder="Optional"></label></div><p>Calls over the context limit stop. Retries count toward the budget.</p></details></div><div data-pane-box="tests" id="testsPane"><p class="hint">Each test starts with fresh memory. Up to 200 cases; AI judge asks a model whether the answer meets the expectation.</p><div id="testRows"></div><div class="rowActions"><button class="outline" id="moreTests">+ Add case</button> <button class="outline" id="suggestTests" title="An AI model drafts five cases from the instructions, tools and knowledge. Review them before running.">Suggest cases</button> <details class="caseMenu"><summary class="outline">Import / export</summary><div><button id="importChats" title="transcripts.jsonl downloaded from a deployed agent">Import chats…</button><button id="importCsv" title="Columns: input, expected, check">Import CSV…</button><button id="exportCsv">Export CSV</button></div></details><input type="file" id="chatFile" accept=".jsonl,.json,.txt" hidden><input type="file" id="csvFile" accept=".csv,.txt" hidden></div><label class="field">AI judge model<select id="judgeModel"><option value="">Default model, or this project’s first AI model</option>'+judgeModels(modelsUsed).map(m=>'<option value="'+esc(m)+'" '+(graph.evaluation?.judge===m?'selected':'')+'>'+esc(modelLabel(m))+'</option>').join('')+'</select><small>Small models often misjudge.</small></label>'+
   '</div><p id="settingsStatus" class="danger" role="alert"></p></div>')
 $('testsPane').insertAdjacentHTML('beforeend',evolutionControls(graph))
 if($('evolveSkill'))$('evolveSkill').value=graph.evaluation?.improve||''
 const tabs=$('harness').querySelectorAll('[data-pane]')
 tabs.forEach(b=>b.onclick=()=>tabs.forEach(x=>{const on=x===b;x.classList.toggle('on',on);x.setAttribute('aria-selected',String(on));$('harness').querySelector('[data-pane-box="'+x.dataset.pane+'"]').hidden=!on}))
 const root=$('testRows'),status=$('settingsStatus')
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
   row.lastChild.onclick=()=>{row.remove();$('moreTests').disabled=false;keep()}

   root.append(row);$('moreTests').disabled=root.children.length>=200
 }
 cases.forEach(append)
 if(!cases.length)append()
 // Each valid change is saved; until a change is valid, the message says what to fix. One undo step per window.
 let timer,undoable=true
 function keep(){
   clearTimeout(timer)
   timer=setTimeout(()=>{
     if(!$('harness'))return
     try{
       const data=read(),testCases=data.testCases.filter(t=>t.input.trim())
       status.textContent=''
       if(JSON.stringify([graph.budget||{},graph.evaluation||{},graph.testCases||[]])===JSON.stringify([data.budget,data.evaluation,testCases]))return
       if(undoable){checkpoint();undoable=false}
       graph.budget=data.budget;graph.evaluation=data.evaluation;graph.testCases=testCases
       save()
     }catch(e){status.textContent=e.message}
   },300)
 }
 $('harness').addEventListener('input',keep)
 $('harness').addEventListener('change',keep)
 $('modal').addEventListener('close',()=>{if(timer){clearTimeout(timer);timer=null;try{const data=read();graph.budget=data.budget;graph.evaluation=data.evaluation;graph.testCases=data.testCases.filter(t=>t.input.trim());save()}catch{}}},{once:true})
 if(after)$('modal').addEventListener('close',after,{once:true})
 $('moreTests').onclick=()=>{append()}
 // The import and export menu closes once an item is chosen.
 $('harness').querySelector('.caseMenu div').addEventListener('click',e=>{if(e.target.closest('button'))e.currentTarget.parentElement.open=false})
 $('suggestTests').onclick=async()=>{
   const button=$('suggestTests'),label=button.textContent
   const room=200-[...root.children].filter(r=>r.children[0].value.trim()).length
   if(room<=0){status.textContent='Remove a case first. Tests hold up to 200 cases.';return}
   button.disabled=true;button.textContent='Suggesting…';status.textContent=''
   try{
     const existing=[...root.children].map(r=>r.children[0].value.trim()).filter(Boolean)
     const fresh=(await suggestCases(graph,existing,$('judgeModel').value)).slice(0,room)
     if(!$('harness'))return
     for(const r of [...root.children])if(!r.children[0].value.trim()&&!r.children[2].value.trim())r.remove()
     fresh.forEach(append)
     keep()
   }catch(err){status.textContent=err.message}
   finally{button.disabled=false;button.textContent=label}
 }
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
     keep()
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
     keep()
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
   return {budget,testCases,evaluation:{seconds:$('timeGoal').value,price:$('callPrice').value,...($('judgeModel').value?{judge:$('judgeModel').value}:{}),...($('evolveSkill')?.value?{improve:$('evolveSkill').value}:{})}}
 }
}
// Models for the AI judge: the ones this project uses first, then the default model, presets and the models of other
// projects and the models installed on this computer, each only if it can run now (a model on this computer, or a
// cloud model with its key).
function judgeModels(used=[]){
 const all=[...used,workspace.defaultModel,...(deviceAdvice?.models||[]),...(workspace.presets||[]).map(p=>p.model),...workspace.projects.flatMap(p=>p.nodes.filter(n=>['agent','decision'].includes(n.type)).map(n=>n.model))]
 return [...new Set(all)].filter(m=>m&&m!==models[0]&&(provider(m)==='On device'||cloudModel(m)&&hasKey(provider(m))||used.includes(m)))
}
// Runs the test questions through the workflow, four at a time on cloud models, with each answer, its calls, time and
// estimated cost; also the compared version, or a skill improved from the failures, when Test settings asks for one.
// The online services it uses are confirmed once per project, and again when they change.
async function runTestBatch({status,results,downloadButton,signal}){
 const modelsUsed=[...new Set(graph.nodes.filter(n=>['agent','decision'].includes(n.type)).map(n=>modelFor(n)).filter(m=>m!==models[0]))]
 const baseline=graph.revisedFrom&&workspace.projects.find(p=>p.id===graph.revisedFrom&&p!==graph)
 const sets=[]
 const data={budget:graph.budget||{},testCases:workflowDefaults(graph),evaluation:graph.evaluation||{}}
 if(!data.testCases.length)throw Error('Add a test question in Test settings.')
 const skill=graph.nodes.some(n=>n.id===data.evaluation.improve)?data.evaluation.improve:''
 // A revised workflow is tested beside its original, unless a skill is being improved, which compares by itself.
 const original=!skill&&baseline
 const external=[...new Set([...testServices(graph),...(original?testServices(baseline):[])])]
 if(external.length&&graph.testConsent!==external.join('\n')){
   const allowed=await new Promise(resolve=>{
     dialog('Run tests online?','<p>'+external.map(esc).join('<br>')+'</p><p>Test questions, instructions, documents and answers go to these services. Charges may apply. Studio asks again if this list changes.</p>','Run tests',()=>{graph.testConsent=external.join('\n');save();resolve(true)})
     $('modal').addEventListener('close',()=>resolve(false),{once:true})
   })
   if(!allowed||signal.aborted)return null
 }
 let proposal
 if(skill&&graph.nodes.some(n=>n.type==='action'||n.type==='tool'&&studioSecurity().approvalNeeded(n)))throw Error('Use a test workflow without write actions for automatic improvement.')
 const variants=[{label:modelsUsed.length===1?modelLabel(modelsUsed[0]):'Current models',graph:{...structuredClone(graph),budget:data.budget}}]
 if(original){
   variants[0].label='Revised'
   variants.push({label:'Original',graph:structuredClone(baseline)})
 }
 for(const v of variants){v.graph=withLibrary(v.graph);createWorkflow(v.graph).plan({draft:true})}
 results.replaceChildren();downloadButton.hidden=true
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
           draft:true,signal,script:runScript,search:publicSearch,mcp:requestMcp,http:requestHttp,builtin:requestBuiltin,action:noAction,searchDocuments,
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
       // Each result is titled with its question, then what the run took.
       const count=(n,word)=>n+' '+word+(n===1?'':'s'),question=String(c.input||'').replace(/\s+/g,' ').trim()
       detail.innerHTML='<summary><span><b>'+esc(result.status)+'</b> · '+esc(question.length>90?question.slice(0,90)+'…':question)+'<small>'+(result.draft?'Draft only · ':'')+count(result.models,'model call')+' · '+count(result.tools,'tool call')+' · '+(result.ms/1000).toFixed(1)+' s'+(result.overTime?' · Too slow':'')+(result.estimatedCostUSD!=null?' · Est. USD '+result.estimatedCostUSD+(result.unpricedCalls?' + '+result.unpricedCalls+' unpriced':''):'')+'</small></span></summary>'+(result.reason?'<p>Judge · '+esc(result.reason)+'</p>':'')+'<pre>'+esc(result.output)+'</pre><small>'+esc(result.steps.join(' → '))+'</small>'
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
 session().lastCheck={signature:JSON.stringify(graph),total:records.length,passed:records.filter(r=>r.status==='Pass').length,failed:records.filter(r=>r.status==='Fail'||r.status==='Error').length,drafts:records.filter(r=>r.draft).length,cost:summary[0].cost,ms:summary[0].ms}
 downloadButton.hidden=false
 downloadButton.onclick=()=>download('test-results.json',JSON.stringify(sets.flatMap(s=>s.records),null,2))
 return session().lastCheck
}
// The cloud models and online services a test run of this workflow uses.
function testServices(g){
 const online=g.nodes.filter(n=>n.type==='tool'&&!['Table lookup','Case check','CSV profile','Custom tool'].includes(n.value)).map(n=>n.mcpName||n.value)
 const cloud=[...new Set(g.nodes.filter(n=>['agent','decision'].includes(n.type)).map(n=>modelFor(n)).filter(m=>m!==models[0]&&provider(m)!=='On device'))].map(modelLabel)
 return [...new Set([...cloud,...online,...autonomousServices(g)])]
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
 // Without saved cases, only a check that means something is filled in; a plain Contains with no expected text
 // would pass any answer, so there is none.
 const match=notes?'Source passage':synthesis?'Cited synthesis':paper?'Contains':''
 const cases=g.testCases?.length?g.testCases.slice(0,200):match?inputs.map(input=>({input,match,expected:''})):[]
 return cases.map(t=>paper&&!t.expected&&t.match==='Contains'?{...t,match:'In order',expected:'## Sources\n[1]\nhttps://'}:{...t})
}
function testDisclosure(g){
 const services=new Set(autonomousServices(g))
 let paid=false
 for(const n of g.nodes){
   if(['agent','decision'].includes(n.type)&&cloudModel(modelFor(n))){services.add(provider(modelFor(n)));paid=true}
   if(onlineTool(n)&&!['Paper search','Weather','Wikipedia','News search','Currency'].includes(n.value))paid=true
   if(onlineTool(n))services.add(n.value==='Paper search'?'OpenAlex / Crossref':n.value==='Web research'?(n.searchProvider==='Tavily'||n.searchProvider!=='Public sources'&&hasKey('Tavily')?'Tavily':'Wikipedia / Google News'):n.mcpName||n.value)
 }
 if(!services.size)return 'Runs locally with fresh memory.'
 return 'Running sends data to '+[...services].join(', ')+(services.size===1&&services.has('OpenAlex / Crossref')?'. Use public topics only.':paid?'. Check inputs before running. Charges may apply.':'. Check inputs before running.')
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
// Asks a model whether an answer meets the expectation. Uses the default model, or the project's first AI model.
// Suggest cases in Test settings: one model call drafts five AI-judge cases from what the agent is set up to do.
function testSuggestionModel(g,chosen){
 return [chosen||g.evaluation?.judge,workspace.defaultModel,...g.nodes.filter(n=>['agent','decision'].includes(n.type)).map(n=>modelFor(n))].find(m=>m&&m!==models[0])
}
async function suggestCases(g,existing=[],chosen){
 const model=testSuggestionModel(g,chosen)
 if(!model)throw Error('Suggesting cases needs an AI model. Set a default model in Models.')
 const blocks=g.nodes.map(n=>n.type==='agent'?'Agent '+(n.name||'')+': '+[n.role,n.systemPrompt].filter(Boolean).join('\n').slice(0,3000)+(n.toolMode==='Autonomous'?' (works autonomously: searches the web, reads and writes files, runs code)':'')
   :n.type==='knowledge'?'Knowledge '+(n.name||'')+': '+String(n.value||'').slice(0,1500)
   :['tool','function','skill','action'].includes(n.type)?n.type[0].toUpperCase()+n.type.slice(1)+': '+(n.name||n.value||''):'').filter(Boolean)
 const reply=await generateAnswer({provider:provider(model),model:modelId(model),history:[],passages:'',temperature:0.3,limit:4000,
   instructions:'You write test cases for an AI agent. Write 5 realistic requests a person would send it, covering typical requests and edge cases such as missing details or a request it should decline. For each, write what a good answer must do, specific enough for a reviewer to decide pass or fail. Use only what the setup shows; do not invent facts the agent cannot know. Write in the language of the setup. Reply with JSON only: {"tests":[{"input":"...","expected":"..."}]}.',
   input:'Agent name: '+(g.name||'')+'\n\n'+blocks.join('\n\n').slice(0,12000)+(existing.length?'\n\nExisting test inputs (write different ones):\n'+existing.slice(0,50).join('\n').slice(0,4000):''),
   json:{name:'tests',schema:{type:'object',properties:{tests:{type:'array',items:{type:'object',properties:{input:{type:'string'},expected:{type:'string'}},required:['input','expected'],additionalProperties:false}}},required:['tests'],additionalProperties:false}}},null,null,false)
 const raw=String(reply).replace(/<think>[\s\S]*?<\/think>/gi,'')
 let data
 try{data=JSON.parse(raw.slice(raw.indexOf('{'),raw.lastIndexOf('}')+1))}catch{}
 const seen=new Set(existing.map(t=>t.toLowerCase()))
 const tests=(Array.isArray(data?.tests)?data.tests:[]).map(t=>({input:String(t?.input||'').trim().slice(0,4000),expected:String(t?.expected||'').trim().slice(0,4000),match:'AI judge'}))
   .filter(t=>t.input&&t.expected&&!seen.has(t.input.toLowerCase())).slice(0,5)
 if(!tests.length)throw Error('The model did not suggest usable cases. Try again or choose a larger model as AI judge.')
 return tests
}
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
