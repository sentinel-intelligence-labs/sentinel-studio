// Run traces are always recorded; they stay in memory for the last 10 runs per tab.
const tracking=()=>true
function webExample(g){
 const ordinary=!g.sample||/^(?:what can you help me with|hello)[?!. ]*$/i.test(g.sample)
 if(ordinary&&g.nodes.some(n=>n.type==='tool'&&n.value==='Weather'))return 'What is the weather in Bristol today?'
 return ordinary&&g.nodes.some(n=>n.type==='tool'&&n.value==='Web research')?'How do solar panels work?':''
}
const sample=()=>webExample(graph)||graph.sample||(graph.nodes.some(n=>n.type==='knowledge'&&n.value.includes('Sentinel Studio'))?'How do I build an agent?':'What can you help me with?')
const plan=()=>createWorkflow(graph).plan()
// Each test run shows its activity in the chat, like a coding agent: one line per workflow step or tool call,
// filled in live and folded to a summary when the answer arrives. Details load only when a line is opened.
function traceDetail(e){
 const section=(title,content)=>'<b>'+esc(title)+'</b><pre>'+esc(content)+'</pre>'
 if(e.status==='Skipped')return '<p>No active incoming path.</p>'
 const detail=(e.revision?section('Evidence ledger',e.revision.ledger)+section('Report instructions',e.revision.request.instructions):'')+(e.routing?section(e.routing.method,e.routing.topics.join(' · ')||'No match')+section('Skipped paths',e.routing.skipped.join(', ')||'None'):'')+
   (e.tools||[]).map(t=>section(t.name+' · '+t.query,t.result.answer)).join('')+(e.assignments?section('Task history',e.assignments.map(r=>'Round '+r.round+' · '+r.worker+' · '+r.task).join('\n')):'')+(e.review?section('Review',e.review):'')+(e.memory?section('Memory',e.memory):'')
 const inputs=e.incoming?.length?e.incoming.map(m=>section('From '+m.from,m.value)).join(''):section('Your question',e.input||'')
 const skills=(e.skills||[]).map(s=>section(s.name+' · '+s.action,s.result)).join('')
 const notes=e.sources?.length?section('Matching notes',e.matches):''
 const model=e.request?section(e.request.provider+' · '+e.request.model+(e.device?' · '+e.device:''),e.request.instructions)+
   (e.request.history?.length?section('Memory',e.request.history.map(([q,a])=>'You · '+q+'\nAgent · '+a).join('\n\n')):''):''
 const output=e.status===undefined?'<p>Still running…</p>':e.output===undefined?section('Problem',e.error||''):section(e.to?.length?'Sent to '+e.to.join(', '):e.routing?'No matching path':'Result',e.output)
 return inputs+detail+skills+notes+model+output+'<details><summary>Technical details</summary><pre>'+esc(JSON.stringify(e,null,2))+'</pre></details>'
}
const activitySeconds=ms=>ms<1000?ms+' ms':(ms/1000).toFixed(1)+' s'
function activityRows(trace){
 const feed=trace.feed||trace.steps.map((e,i)=>({step:i}))
 return feed.map((item,k)=>{
   if(item.step!=null){
     const e=trace.steps[item.step],state=e.status===undefined?'running':['Done','Skipped'].includes(e.status)?e.status.toLowerCase():'failed'
     const glyph=state==='running'?'LoaderCircle':state==='failed'?'CircleX':'CircleCheck'
     return '<details class="actRow actStep '+state+'" data-k="'+k+'"><summary>'+icon(glyph,14)+'<b>'+esc(e.name)+'</b><small>'+esc(state==='running'?'Running':e.status)+(e.ms!=null&&state!=='running'?' · '+activitySeconds(e.ms):'')+'</small></summary><div class="actBody"></div></details>'
   }
   if(item.tool){
     const t=item.tool
     return '<details class="actRow actTool '+t.status+'" data-k="'+k+'"><summary>'+icon(t.status==='running'?'LoaderCircle':t.status==='failed'?'CircleX':'Wrench',13)+'<span>'+esc(t.name)+(t.detail?' · '+esc(String(t.detail).slice(0,90)):'')+'</span>'+(t.branch?'<small>'+esc(t.branch)+'</small>':'')+'</summary><div class="actBody"></div></details>'
   }
   return '<div class="actRow actLine"><small>'+esc(item.line.name)+'</small><span>'+esc(item.line.text)+'</span></div>'
 }).join('')
}
function activitySummary(trace){
 const steps=trace.steps.length
 if(!trace.finished){
   const running=trace.steps.filter(e=>e.status===undefined).map(e=>e.name)
   return icon('LoaderCircle',14)+'<b>'+(running.length?'Running '+esc(running.join(' + ')):'Working')+'…</b>'
 }
 const c=trace.counts||{}
 return icon('Workflow',14)+'<b>'+steps+' step'+(steps===1?'':'s')+'</b><small>'+[c.tasks?c.tasks+' tasks':'',c.models?c.models+' model call'+(c.models===1?'':'s'):'',c.tools?c.tools+' tool call'+(c.tools===1?'':'s'):'',c.cost||'',activitySeconds(Date.parse(trace.finished)-Date.parse(trace.started))].filter(Boolean).join(' · ')+'</small>'
}
function activityBlock(trace,index){
 return '<details class="runActivity" data-log="'+index+'"'+(trace.finished?'':' open data-live')+'><summary>'+activitySummary(trace)+'</summary><div class="actList">'+activityRows(trace)+'</div>'+
   (trace.finished?'<button class="link actExport">'+icon('Download',13)+'Export run</button>':'')+'</details>'
}
function fillActivity(row,trace){
 const item=(trace.feed||trace.steps.map((e,i)=>({step:i})))[+row.dataset.k],body=row.querySelector('.actBody')
 if(!item||!body)return
 if(item.step!=null){
   const e=trace.steps[item.step]
   body.innerHTML=traceDetail(e)
   // Opening a step points at its block on the canvas.
   document.querySelectorAll('.node.traced').forEach(el=>el.classList.remove('traced'))
   $('n'+e.id)?.classList.add('traced')
 }else if(item.tool){
   const t=item.tool
   body.innerHTML='<b>Input</b><pre>'+esc(JSON.stringify(t.input??{},null,2))+'</pre>'+(t.result!=null?'<b>'+(t.status==='failed'?'Problem':'Result')+'</b><pre>'+esc(t.result.slice(0,20000))+'</pre>':'<p>Still running…</p>')
 }
}
function bindActivity(chat,log){
 chat._log=log
 if(chat._bound)return
 chat._bound=true
 chat.addEventListener('toggle',e=>{
   const row=e.target
   if(!row.matches?.('.actRow[open]'))return
   const block=row.closest('.runActivity'),trace=chat._log[+block.dataset.log]?.[1]
   if(trace)fillActivity(row,trace)
 },true)
 chat.addEventListener('click',e=>{
   const button=e.target.closest('.actExport')
   if(!button)return
   const trace=chat._log[+button.closest('.runActivity').dataset.log]?.[1]
   if(trace)download('run-'+trace.started.replace(/[:.]/g,'-')+'.json',JSON.stringify({...trace,feed:undefined},null,2))
 })
}
// Redraws the live block without touching the rest of the chat, keeping opened lines open.
let activityFrame=0
function refreshActivity(){
 if(activityFrame)return
 activityFrame=requestAnimationFrame(()=>{
   activityFrame=0
   const chat=$('chat'),block=chat?.querySelector('.runActivity[data-live]')
   if(!block)return
   const trace=chat._log[+block.dataset.log]?.[1]
   if(!trace)return
   const near=chat.scrollHeight-chat.scrollTop-chat.clientHeight<60
   const open=[...block.querySelectorAll('.actRow[open]')].map(row=>row.dataset.k)
   block.querySelector('summary').innerHTML=activitySummary(trace)
   const list=block.querySelector('.actList')
   list.innerHTML=activityRows(trace)
   for(const k of open){const row=list.querySelector('[data-k="'+k+'"]');if(row){row.open=true;fillActivity(row,trace)}}
   if(near)chat.scrollTop=chat.scrollHeight
 })
}
function researchAnswer(answer){
 const split=answer.lastIndexOf('\n\n## Sources\n\n')
 if(split<0)return esc(answer)
 const parts=answer.slice(split).trim().split('\n\n').slice(1)
 const links=new Map()
 const items=parts.slice(1).map(part=>{
   const m=part.match(/^\[(\d+)\] (.+)\n(https:\/\/\S+)$/)
   if(!m)return esc(part)
   try{
     const url=new URL(m[3])
     if(!['doi.org','openalex.org'].includes(url.hostname))return esc(part)
     links.set(m[1],'<a target="_blank" rel="noopener noreferrer" href="'+esc(url.href)+'" title="'+esc(m[2])+'">')
     return '<li>'+links.get(m[1])+esc(m[2])+'</a></li>'
   }catch{return esc(part)}
 }).join('')
 const body=esc(answer.slice(0,split)).replace(/^#{1,3} (.+)$/gm,'<strong class="subhead">$1</strong>').replace(/\*\*([^*\n]+)\*\*/g,'<strong>$1</strong>').replace(/\[(\d+)\]/g,(s,i)=>links.has(i)?links.get(i)+s+'</a>':s)
 return body+'<details><summary>Sources · '+esc(parts[0])+'</summary><ol>'+items+'</ol></details>'
}
// Common Markdown in model answers, applied after escaping: headings, bold, inline code, bullets and tables.
function chatMarkdown(html){
 const cells=row=>row.trim().replace(/^\||\|$/g,'').split('|').map(c=>c.trim())
 return html.replace(/(?:^\|.*\|[ \t]*(?:\n|$)){2,}/gm,block=>{
   const rows=block.trim().split('\n'),rule=/^\|?[\s:|-]+\|?$/.test(rows[1]||'')
   if(!rule)return block
   const body=rows.slice(2).map(r=>'<tr>'+cells(r).map(c=>'<td>'+c+'</td>').join('')+'</tr>').join('')
   return '<table class="mdTable"><thead><tr>'+cells(rows[0]).map(c=>'<th>'+c+'</th>').join('')+'</tr></thead><tbody>'+body+'</tbody></table>'
 }).replace(/^#{1,4} (.+)$/gm,'<strong class="subhead">$1</strong>')
   .replace(/\*\*([^*\n]+)\*\*/g,'<strong>$1</strong>')
   .replace(/`([^`\n]+)`/g,'<code>$1</code>')
   .replace(/^([ \t]*)[-*] (?=\S)/gm,'$1• ')
}
function chatText(s){
 return answerParts(s).map(p=>p.chart?chartSvg(p.chart):chatLines(p.text)).join('')
}
function chatLines(s){
 return chatMarkdown(esc(s)).replace(/^Download · (.+?) → (\/agent-files\/[a-f0-9]{32}\/[^\s<>"']+)$/gm,
   // Charts and other images also show in the answer.
   (line,label,link)=>'<a class="download" href="'+link+'" download>'+icon('Download',14)+' '+label+'</a>'+(/\.(png|jpe?g|gif|webp|svg)$/i.test(link)?'<img class="chartPreview" src="'+link+'" alt="'+label+'" loading="lazy">':'')).replace(/^https:\/\/news\.google\.com\/(?:rss\/)?articles\/[^\s<>"']+$/gm,
   link=>'<a href="'+link+'" target="_blank" rel="noopener noreferrer">Read article</a>')
   .replace(/^https:\/\/en\.wikipedia\.org\/wiki\/[^\s<>"']+$/gm,
   link=>'<a href="'+link+'" target="_blank" rel="noopener noreferrer">Read on Wikipedia</a>')
}
function renderChat(log=messages){
 const desk=$('panel').classList.contains('researchDesk'),chat=$('chat')
 chat.innerHTML=log.map(([k,s],i)=>k==='steps'?activityBlock(s,i):'<div class="'+k+'">'+(desk&&k==='msg'?researchAnswer(s):k==='msg'?chatText(s):esc(s))+'</div>').join('')
 bindActivity(chat,log)
 // Copy the original response, including Markdown and unshortened source links.
 const labels=chat.querySelectorAll('.small')
 let index=0
 log.forEach(([kind],i)=>{
   if(kind!=='small')return
   const label=labels[index++]
   if(log[i+1]?.[0]!=='msg')return
   const answer=log[i+1][1]
   const copy=document.createElement('button')
   copy.innerHTML=icon('Copy',14)+'Copy'
   copy.setAttribute('aria-label','Copy response')
   copy.onclick=async()=>{
     try{
       await navigator.clipboard.writeText(answer)
       copy.textContent='Copied'
       setTimeout(()=>copy.innerHTML=icon('Copy',14)+'Copy',1500)
     }catch{
       dialog('Copy response','<textarea id="copyAnswer" readonly aria-label="Response" rows="10"></textarea>')
       $('copyAnswer').value=answer
       $('copyAnswer').select()
     }
   }
   label.classList.add('answerLabel')
   label.append(copy)
 })
 if(desk){
   if(!log.length)chat.innerHTML='<div class="deskIntro">'+icon('BookOpenText',32)+'<h1>What would you like to research?</h1><p>Explore surveys, recent studies and evaluations. Follow citations back to the original papers.</p></div>'
   $('example').hidden=!!log.length
   const last=Array.from(chat.querySelectorAll('.user')).at(-1)
   if(last)chat.scrollTop=last.offsetTop-12
 }else{
   const last=chat.lastElementChild
   if(last?.matches('.msg:not(.user)')&&last.offsetHeight>chat.clientHeight){
     const start=last.previousElementSibling?.classList.contains('answerLabel')?last.previousElementSibling:last
     chat.scrollTop+=start.getBoundingClientRect().top-chat.getBoundingClientRect().top-6
   }else chat.scrollTop=chat.scrollHeight
 }
}
function researchView(p,writer,papersOnly){
 p.classList.add('researchDesk')
 p.querySelector('.heading').hidden=true
 p.querySelector('.panelTabs').hidden=true
 p.querySelector('.section').hidden=true
 const model=modelFor(writer)
 p.insertAdjacentHTML('afterbegin','<div class="deskNav"><b>'+icon('BookOpenText',19)+' Deep research desk</b><button id="controlResearch">Settings</button><button id="otherResearch">Research modes</button><button id="deskDeploy">'+icon('Upload',16)+'Deploy</button><button class="outline" id="editDesk">'+icon('Workflow',16)+'Edit workflow</button></div>')
 $('editDesk').onclick=()=>closeRun()
 $('deskDeploy').onclick=()=>deploy()
 $('controlResearch').onclick=()=>researchControls(writer)
 $('otherResearch').onclick=()=>researchDialog()
 $('compose').querySelector('.check').hidden=true
 $('query').rows=2
 $('query').placeholder='Ask a research question…'
 $('query').setAttribute('aria-label','Research question')
 $('query').maxLength=2000
 $('compose').querySelector('.runActions').insertAdjacentHTML('afterbegin','<button class="outline" id="writer">'+icon('BrainCircuit',16)+esc(model===models[0]?'Excerpts only · Set up AI':modelLabel(model))+'</button>')
 $('writer').onclick=()=>setupModel(writer)
 if(/0\.5B/i.test(model))$('writer').append(' · Brief summary')
 $('compose').insertAdjacentHTML('beforeend','<label id="reuseLabel" class="check" hidden><input type="checkbox" id="reusePapers">Ask about these papers without a new search</label><small id="searchNotice">'+(papersOnly?'Send shares your topic with OpenAlex and, if needed, Crossref. Use public information only.':'Online tools or cloud models require confirmation.')+'</small>')
}
function run(target){
 if(busy)return
 if(mobile())$('library').hidden=true
 const single=target?.type==='agent'&&target.behavior!=='Supervisor'
 // Drafts live in this tab's session only. Agent tests and workflow tests are independent.
 const current=session(),drafts=current.drafts??=new Map()
 current.testTarget=single?target.id:null
 const scope=current.testTarget
 const project=single?isolatedGraph(target):graph
 // A single-agent trial has its own transcript. Editing the graph starts a new one.
 if(current.baseLog!==messages){current.baseLog=messages;current.agentLogs=new Map()}
 if(single&&!current.agentLogs.has(scope))current.agentLogs.set(scope,[])
 const log=single?current.agentLogs.get(scope):messages
 const memory=single?new Map():deviceMemory(project,historyTurns)
 mode='run';selected=single?target.id:null;link=null;draw()
 if(!$('codePane').hidden)toggleCode(false)
 const p=$('panel');p.hidden=false;p.className='chat'
 let levels,problemNode,warning=''
 try{levels=createWorkflow(project).plan()}catch(e){warning=e.message;problemNode=node(e.nodeId)}
 const agents=(levels||[]).flat().filter(n=>['agent','decision'].includes(n.type))
 const needsSetup=agents.find(n=>{
   const service=provider(modelFor(n))
   if(service==='Local')return false
   if(location.protocol==='file:')return true
   return teamSession&&(service==='On device'||!keys.has(service))
 })
 if(needsSetup)warning=location.protocol==='file:'?'Start the Studio server to run AI models.':provider(needsSetup.model)==='On device'?'This agent uses a Windows model. Select an available model for the team server.':'Add a '+provider(needsSetup.model)+' key for '+needsSetup.name+' before running.'
 const cloud=(levels||[]).flat().filter(n=>['agent','decision'].includes(n.type)&&cloudModel(modelFor(n)))
 const catalog=createWorkflow({nodes:[],edges:[]}).toolCatalog
 const online=agents.flatMap(n=>attached(n.id)).filter(t=>t.type==='tool'&&!['Table lookup','Case check','CSV profile','Custom tool'].includes(t.value)&&!catalog[t.value]?.offline&&!(t.value==='Plugin'&&t.plugin?.runs?.kind==='steps'))
 const names=cloud.map(n=>n.name+' → '+providerName(provider(modelFor(n)))+' / '+modelId(modelFor(n)))
 for(const n of agents.filter(a=>a.toolMode==='Autonomous'))names.push(n.name+' works autonomously · searches the web ('+(hasKey('Tavily')?'Tavily':'DuckDuckGo')+'), opens and downloads public pages and files, and runs code in a sandbox without internet access')
 const papersOnly=online.length&&online.every(t=>t.value==='Paper search')&&!cloud.length
 if(online.length)names.push(...new Set(online.map(t=>t.value==='Web research'?(t.searchProvider==='Tavily'||t.searchProvider!=='Public sources'&&hasKey('Tavily')?'Web research · Tavily':'Web research · DuckDuckGo and the pages it finds') :t.value==='Plugin'?t.name+' · '+pluginLabel(t)+' receives the tool inputs':t.value==='MCP tool'?'MCP · '+t.mcpName+' receives the input or generated query':t.value==='HTTP API'?t.name+' · '+(t.method==='POST'?'POST':'GET')+' '+((t.url||'').match(/^https?:\/\/([^/?#]+)/)?.[1]||'API')+' receives the input':t.value+' · online tool')))
  const localAuto=agents.length===1&&agents[0].allowDirect&&agents[0].toolMode==='Automatic'&&provider(modelFor(agents[0]))==='On device'&&online.length&&
    project.nodes.every(n=>['agent','tool','input','output','memory','knowledge','note'].includes(n.type))&&online.every(t=>assistantCapabilities().some(m=>m.name===t.value))
 p.innerHTML=heading(single?'Test agent':'Test workflow',icon('Play',16))+'<div class="section">'+(warning?'<p class="danger">'+esc(warning)+'</p>':'')+'</div><div id="chat" class="scroll"></div><div id="taskBoard" aria-live="polite"></div><div id="progress"></div>'+(warning?'<div class="section"><button class="primary full" id="back">Check workflow</button></div>':'<div id="testSettingsBox" hidden></div><div id="compose"><button class="example" id="example">Try “'+esc(sample())+'”</button>'+'<div id="dataFiles"></div><textarea rows="3" id="query" placeholder="'+esc(levels[0][0].value)+'"></textarea><label class="check"><input id="debugMode" type="checkbox"> Step through this run</label><div class="runActions"><button class="outline iconOnly" id="testSettings" title="Tests & limits" aria-label="Tests & limits" aria-expanded="false">'+icon('Settings2',16)+'</button>'+(project.nodes.some(n=>n.toolMode==='Autonomous')?'<button class="outline iconOnly" id="attachData" aria-label="Attach files" title="Attach images, PDF files or data files such as CSV, Excel and JSON, 25 MB in all">'+icon('Paperclip',16)+'</button><input type="file" id="dataInput" multiple hidden>':'<button class="outline iconOnly" id="attachData" aria-label="Attach files" title="Attach images or PDF files for models that can read them: up to four, 10 MB in all">'+icon('Paperclip',16)+'</button><input type="file" id="dataInput" accept="image/png,image/jpeg,image/webp,image/gif,application/pdf" multiple hidden>')+'<button class="outline" id="pauseRun" hidden>Pause</button><button style="flex:1" class="primary" id="send">'+icon('Send',16)+'Send</button></div></div>')
 panelTabs('Test',selected)
 // The test questions and call caps used by tests and deployments open from the settings icon by Send.
 if($('testSettings')){
   $('testSettingsBox').append(releaseSettings())
   $('testSettings').onclick=()=>{const box=$('testSettingsBox');box.hidden=!box.hidden;$('testSettings').setAttribute('aria-expanded',String(!box.hidden))}
 }
 if($('attachData'))dataAttachments(project)
 if(!warning&&!teamSession&&location.protocol!=='file:')connectNotice(p,agents)
 const writer=agents.find(n=>n.behavior==='Report')
 const desk=!single&&graph.desk&&writer&&!warning
 if(desk)researchView(p,writer,papersOnly)
 if(!single&&project.reviewKit&&enterpriseKits[project.reviewKit]){
   const button=document.createElement('button')
   button.className='outline full';button.id='reviewInputs';button.textContent='Edit case or add another'
   button.onclick=()=>{if(!busy)openKit(project.reviewKit,graph)}
   p.querySelector('.section').append(button)
 }
 if(single){
   const all=document.createElement('button')
   all.className='outline full';all.textContent='Switch to full workflow';all.id='fullTest'
   all.onclick=()=>run();p.querySelector('.section').append(all)
 }
 if(!desk&&!single&&!graph.offline&&!papersOnly&&graph.name.startsWith('Deep research desk')){
   const option=document.createElement('button')
   option.className='outline full';option.id='keyFree';option.textContent='Open paper search · No key'
   option.onclick=()=>{if(!busy)openPaperDesk($('query')?.value.trim()||log.filter(([k])=>k==='msg user').at(-1)?.[1])}
   p.querySelector('.section').append(option)
 }
 p.querySelector('.close').onclick=closeRun
 fit()
 if(warning){
   $('back').onclick=()=>{if(single)show(target.id);else{show();checkWorkflow()}}
   if(single)$('back').textContent='Configure agent'
   if(problemNode){
     $('back').textContent='Configure '+problemNode.name
     $('back').onclick=()=>{if(folded(problemNode))expandGroup(folded(problemNode).first);show(problemNode.id);fit()}
   }
   if(needsSetup&&teamSession){
     $('back').textContent='Set up model'
     $('back').onclick=()=>{show(needsSetup.id);setupModel(needsSetup)}
   }
   return
 }
 if(Array.isArray(project.examples)&&project.examples.length>1){
   $('example').textContent='Try '+project.examples[0]
   const second=document.createElement('button')
   second.className='example';second.textContent='Try '+project.examples[1];second.id='secondCase'
   $('example').after(second)
 }
 const query=$('query')
 query.setAttribute('aria-label',desk?'Research question':'Test message')
 query.title='Enter to send, Shift+Enter for a new line'
 if(drafts.has(scope))query.value=drafts.get(scope)
 const remember=()=>query.value?drafts.set(scope,query.value):drafts.delete(scope)
 query.addEventListener('input',remember)
 query.addEventListener('blur',remember)
 for(const example of $('compose').querySelectorAll('.example')){
   example.title=example.textContent
   example.onclick=()=>{query.value=example.id==='secondCase'?project.examples[1]:sample();remember();query.focus()}
 }
 renderChat(log);query.focus()
 const cache=desk&&modelFor(writer)!==models[0]&&online.length&&online.every(t=>t.value==='Paper search')?new Map():null
 if(cache&&provider(modelFor(writer))==='On device'&&agents.some(n=>n.behavior==='Supervisor'&&modelFor(n)===models[0])){
   $('reuseLabel').insertAdjacentHTML('beforebegin','<label class="check"><input type="checkbox" id="planSearches">Plan searches locally and send AI-generated phrases to public indexes</label>')
 }
 if(cache){
   const notice=$('searchNotice').textContent
   $('reusePapers').onchange=()=>{
     const reuse=$('reusePapers').checked
     if($('planSearches'))$('planSearches').disabled=reuse
     $('searchNotice').textContent=reuse?'Uses the last search results. Your follow-up stays out of public search indexes.':notice
     $('query').placeholder=reuse?'Ask a follow-up about these papers…':'Ask a research question…'
   }
 }
 $('send').onclick=async()=>{
   if(busy)return controller.abort()
   const q=$('query').value.trim();if(!q){$('query').focus();$('query').placeholder='Enter a message before sending';return}
   // The first time this workflow needs an optional service key, offer to add it or go without.
   await askForServices(project)
   if(busy)return
   if(names.length&&graph.offline)return toast('Local-only mode is on. Check Settings → Permissions.')
   if(cloud.length&&location.protocol==='file:')return toast('Run node server.js and open the local URL first.')
   if(localAuto)execute(levels,q,project,log,memory,cache,{names,online})
   else if(createWorkflow(project).webGreeting(q)||desk&&papersOnly)execute(levels,q,project,log,memory,cache)
   else if(papersOnly)dialog('Search public papers?','<p>Studio sends your topic to OpenAlex and, if needed, Crossref. Only share public information. No cloud model key is needed.</p>','Search papers',()=>execute(levels,q,project,log,memory,cache))
   else if(names.length)dialog('Allow online requests?',`<p>${[...new Set(names)].map(esc).join('<br>')}</p><p>${online.some(t=>t.value!=='Plugin')?'Online tools send input or model-generated queries to Google News, Wikipedia, Open-Meteo, OpenAlex, Crossref or Tavily. A supervisor can use earlier findings in new queries. ':''}${online.some(t=>t.value==='Plugin')?'Imported tools send their inputs to the MCP servers and APIs named above. ':''}${online.length?'Only submit material you can share. ':''}${cloud.length?(project.nodes.some(n=>n.behavior==='Report')?'Paper reports with evidence checks can use two writing calls. ':'')+'Cloud models receive your message, instructions, notes, earlier results and memory'+(project.nodes.some(n=>n.toolMode==='Autonomous')?', plus what the agent finds and the output of its code':'')+'. '+(cloud.some(n=>provider(modelFor(n))==='Hugging Face')?'Hugging Face may route to partners. ':'')+'Charges may apply.':''}</p>`,'Allow this run',()=>execute(levels,q,project,log,memory,cache))
   else execute(levels,q,project,log,memory,cache)
 }
 $('query').onkeydown=e=>{if(!busy&&!e.isComposing&&e.key==='Enter'&&!e.shiftKey){e.preventDefault();$('send').click()}}
}
// Files attached in the Test panel, per project, for this session only. Images and PDF files go to the model with the
// question; autonomous agents also find every file in data/.
const chatData=new Map()
const seeTypes=['image/png','image/jpeg','image/webp','image/gif','application/pdf']
const chatImages=id=>(chatData.get(id)||[]).filter(f=>seeTypes.includes(f.type)).slice(0,4).map(({name,type,data})=>({name,type,data}))
function dataAttachments(project){
 const autonomous=project.nodes.some(n=>n.toolMode==='Autonomous')
 const files=chatData.get(project.id)||[]
 chatData.set(project.id,files)
 const show=()=>{$('dataFiles').innerHTML=files.map((f,i)=>'<span class="dataChip">'+icon('FileText',13)+esc(f.name)+'<button data-drop="'+i+'" title="Remove '+esc(f.name)+'" aria-label="Remove '+esc(f.name)+'">'+icon('X',12)+'</button></span>').join('')
   $('dataFiles').querySelectorAll('[data-drop]').forEach(b=>b.onclick=()=>{if(!busy){files.splice(+b.dataset.drop,1);show()}})}
 show()
 $('attachData').onclick=()=>{if(!busy)$('dataInput').click()}
 $('dataInput').onchange=async e=>{
   for(const file of e.target.files){
     if(!autonomous&&!seeTypes.includes(file.type)){toast(file.name+': attach images or PDF files. Data files need an autonomous agent.');continue}
     if(!autonomous&&files.length>=4){toast('Attach up to four images or PDF files.');break}
     if(!autonomous&&files.reduce((n,f)=>n+f.size,0)+file.size>10e6){toast(file.name+' is too large: images and PDF files are limited to 10 MB in all.');continue}
     if(files.length>=10){toast('Attach up to ten files.');break}
     if(files.reduce((n,f)=>n+f.size,0)+file.size>25e6){toast(file.name+' is too large: attached files are limited to 25 MB in all.');continue}
     const data=await new Promise((ok,fail)=>{const r=new FileReader();r.onload=()=>ok(String(r.result).split(',')[1]||'');r.onerror=fail;r.readAsDataURL(file)})
     const at=files.findIndex(f=>f.name===file.name)
     at<0?files.push({name:file.name,size:file.size,type:file.type,data}):files.splice(at,1,{name:file.name,size:file.size,type:file.type,data})
   }
   e.target.value='';show()
 }
}
// An autonomous agent works on the Studio server. Its steps stream in as they happen; the answer comes at the end.
async function requestAutonomous(n,payload,signal,{activity=()=>{},spend,counts,updateCounts=()=>{},run,testing=false,toolCall}){
 const model=modelFor(n),request={provider:provider(model),model:modelId(model)}
 // Skills saved in My blocks and read-only tools from My tools are available too, besides what is attached.
 const skills=[...payload.skills]
 for(const b of workspace.blocks||[])if(b.type==='skill'&&b.value==='Markdown instructions'&&b.guide?.trim()&&!skills.some(s=>s.name===b.name)&&skills.length<20)skills.push({name:b.name,description:b.description||'',guide:b.guide})
 const blocks=[...payload.blocks]
 for(const m of myTools().filter(m=>m.effects==='read'))if(!blocks.some(t=>t.plugin?.id===m.id)&&blocks.length<40)blocks.push({type:'tool',value:'Plugin',name:m.name,plugin:structuredClone(m)})
 const response=await fetch('/agent',{method:'POST',headers:studioHeaders(),signal,body:JSON.stringify({...request,key:keys.get(request.provider),serviceKeys:{Tavily:keys.get('Tavily'),GitHub:keys.get('GitHub')},task:payload.task,history:payload.history,extensions:payload.extensions,hasRules:payload.hasRules,instructions:payload.instructions,
   skills,blocks,documents:payload.documents,images:payload.images,files:testing?undefined:(chatData.get(graph.id)||[]).map(f=>({name:f.name,data:f.data})),toolLimit:payload.toolLimit,limit:payload.limit,temperature:payload.temperature,...(payload.steps?{turns:payload.steps}:{}),code:payload.code})})
 if(!(response.headers.get('content-type')||'').includes('ndjson')){
   const data=await response.json().catch(()=>({error:'Start the latest Studio server and reload.'}))
   throw Error(data.error)
 }
 const say=text=>activity(n,text)
 if(!testing)startActivity(n)
 const names={spawn_agent:'Delegating',install_package:'Installing package',find_skills:'Finding skills',fetch_skill:'Fetching skill',update_plan:'Planning',web_search:'Searching',fetch_url:'Opening',run_python:'Running code',list_files:'Listing files',read_file:'Reading',write_file:'Writing',share_file:'Sharing',find_tools:'Finding tools',call_tool:'Using',load_skill:'Loading skill',propose_skill:'Proposing a skill'}
 const reader=response.body.pipeThrough(new TextDecoderStream()).getReader()
 let buffer='',final
 const calls=new Map()
 for(;;){
   const {done,value}=await reader.read()
   if(done)break
   buffer+=value
   const lines=buffer.split('\n');buffer=lines.pop()
   for(const line of lines.filter(l=>l.trim())){
     const part=JSON.parse(line),e=part.event
     if(!e){final=part;continue}
     if(!testing)activityEvent(n,e)
     if(e.type==='model'){run.modelStarted();counts.models++;updateCounts()}
     else if(e.type==='usage'){spend.add(request,{input:Number(e.usage.input_tokens??e.usage.prompt_tokens??0),output:Number(e.usage.output_tokens??e.usage.completion_tokens??0)});updateCounts()}
     else if(e.type==='tool'){
       run.lookupStarted()
       const i=e.input||{},detail=i.role||i.package||i.source||i.query||i.url||i.path||i.name||(e.name==='run_python'?String(i.code||'').split('\n').find(l=>l.trim()&&!/^\s*(#|import |from )/.test(l))?.trim():'')||''
       if(toolCall){
         const item={name:n.name+' · '+(names[e.name]||e.name),detail,input:e.input,branch:e.branch||'',status:'running'},key=e.name+'|'+(e.branch||'')
         if(!calls.has(key))calls.set(key,[])
         calls.get(key).push(item);toolCall(item)
       }else say((e.branch?e.branch+' / ':'')+(names[e.name]||e.name)+(detail?' · '+String(detail).slice(0,90):''))
     }
     else if(e.type==='result'&&toolCall&&calls.get(e.name+'|'+(e.branch||''))?.length){
       const item=calls.get(e.name+'|'+(e.branch||'')).shift()
       item.status=e.error?'failed':'done';item.result=String(e.text||'');toolCall(null)
     }
     else if(e.type==='result'&&e.error)say('Problem · '+e.text.split('\n').find(l=>l.trim()&&!/^(Failed|Errors:)/.test(l))?.slice(0,120))
     else if(e.type==='plan')say('Plan · '+e.steps.map(s=>(s.status==='done'?'✓ ':s.status==='in_progress'?'→ ':'')+s.title).join(' · ').slice(0,300))
     else if(e.type==='specialist')say(e.name+' '+e.status+' - '+e.detail.slice(0,100))
     else if(e.type==='note')say(e.text.slice(0,160))
     else if(e.type==='file')say('Shared · '+e.file.name)
   }
 }
 if(!final||final.error)throw Error(final?.error||'The agent stopped early. Try again.')
 if(final.stopped)say(final.stopped==='repeats'?'Stopped · the agent repeated the same steps without progress':'Stopped at the '+(final.stopped==='time'?'time':'step')+' limit')
 if(!testing)for(const skill of final.proposals||[])offerSkill(n,skill)
 return final
}
// What an autonomous agent uses while it works appears on the canvas below it, one card per kind of step.
// The cards are not workflow blocks: they are never saved, deployed or undone. They stay after the run so people
// can look back, and clear when the next run starts.
let liveRun=null
const activityKinds={
 web_search:['search','Web search','Search'],fetch_url:['pages','Web pages','ArrowUpRight'],run_python:['code','Python code','SquareTerminal'],
 install_package:['packages','Python packages','Layers'],find_skills:['skills','Skills','BookOpen'],fetch_skill:['skills','Skills','BookOpen'],load_skill:['skills','Skills','BookOpen'],
 spawn_agent:['specialists','Specialists','UserRound'],list_files:['files','Files','Files'],read_file:['files','Files','Files'],write_file:['files','Files','Files'],share_file:['files','Files','Files']
}
function startActivity(n){
 liveRun={project:graph,agent:n.id,cards:new Map(),pending:new Map()}
 closeActivityDetail();drawActivity()
}
function clearActivity(){liveRun=null;closeActivityDetail();drawActivity()}
function activityEvent(n,e){
 if(!liveRun||liveRun.project!==graph||liveRun.agent!==n.id)return
 const i=e.input||{}
 if(e.type==='tool'){
   if(['update_plan','find_tools','propose_skill'].includes(e.name))return
   const [key,title,glyph]=activityKinds[e.name]||(e.name==='call_tool'?['tool:'+String(i.name||'Tool'),String(i.name||'Studio tool'),'Wrench']:['other:'+e.name,e.name.replace(/_/g,' '),'Wrench'])
   const added=!liveRun.cards.has(key)
   const card=liveRun.cards.get(key)||{key,title,glyph,steps:[]}
   liveRun.cards.set(key,card)
   const label=e.name==='run_python'?String(i.code||''):e.name==='call_tool'?JSON.stringify(i.input??i.inputs??i.arguments??{}):String(i.query||i.url||i.package||i.role||i.task||i.name||i.source||i.path||'')
   const step={tool:e.name,branch:e.branch||'',label,detail:e.name==='fetch_url'&&i.save_as?'Saved as '+i.save_as:e.name==='spawn_agent'&&i.task?String(i.task):'',status:'running'}
   card.steps.push(step)
   const queue=liveRun.pending.get(e.name+'|'+step.branch)||[]
   queue.push(step);liveRun.pending.set(e.name+'|'+step.branch,queue)
   liveRun.active=key
   drawActivity()
   if(added&&!manualView)fit()
 }else if(e.type==='result'){
   const step=liveRun.pending.get(e.name+'|'+(e.branch||''))?.shift()
   if(!step)return
   step.status=e.error?'failed':'done';step.result=String(e.text||'')
   liveRun.active=null
   drawActivity()
 }else if(e.type==='file'){
   const card=liveRun.cards.get('files')
   if(card)card.shared=[...(card.shared||[]),e.file.name]
   drawActivity()
 }
}
// Card positions: rows of three below the agent and anything already attached to it.
function activityBoxes(){
 const a=liveRun&&liveRun.project===graph&&node(liveRun.agent)
 if(!a||!liveRun.cards.size)return []
 const near=graph.nodes.filter(m=>!concealed(m)&&Math.abs(m.x+width(m)/2-(a.x+width(a)/2))<520&&m.y>=a.y)
 const top=Math.max(a.y+height(a),...near.map(m=>m.y+height(m)))+70
 const center=a.x+width(a)/2
 return [...liveRun.cards.values()].map((card,i)=>({card,x:center-100+((i%3)-1)*224,y:top+Math.floor(i/3)*118,w:200,h:86}))
}
function drawActivity(){
 const layer=$('activityNodes'),lines=$('activityLines')
 if(!layer)return
 const boxes=activityBoxes(),a=boxes.length&&node(liveRun.agent)
 layer.innerHTML=boxes.map(({card,x,y,w},i)=>{
   const failed=card.steps.filter(s=>s.status==='failed').length,count=card.steps.length
   const last=card.steps.at(-1)
   const summary=card.key==='code'?count+(count===1?' run':' runs')+(failed?' · '+failed+' fixed or failed':''):card.key==='files'&&card.shared?.length?'Shared '+card.shared.join(', '):
     (last.label.split('\n').find(l=>l.trim())||'').slice(0,80)
   return '<button class="liveNode '+(liveRun.active===card.key?'running':'')+(failed&&failed===count?' failed':'')+'" data-card="'+i+'" style="left:'+x+'px;top:'+y+'px;width:'+w+'px" title="Show what the assistant did">'+
     '<span class="liveTop">'+icon(card.glyph,17)+'<b>'+esc(card.title)+'</b>'+(count>1?'<i>'+count+'</i>':'')+'</span><small>'+esc(summary)+'</small></button>'
 }).join('')
 const base=a&&{x:a.x+width(a)/2,y:a.y+height(a)}
 // The first row links to the agent; later rows hang below the card above them.
 const line=(a,b)=>{const dy=(b.y-a.y)*.5;return '<path d="M'+a.x+' '+a.y+' C'+a.x+' '+(a.y+dy)+' '+b.x+' '+(b.y-dy)+' '+b.x+' '+b.y+'" fill="none" stroke="#9aa9c2" stroke-width="1.6" stroke-dasharray="4 4"/>'}
 lines.innerHTML=boxes.map(({x,y,w},i)=>line(i<3?base:{x:boxes[i-3].x+w/2,y:boxes[i-3].y+boxes[i-3].h},{x:x+w/2,y})).join('')
 layer.querySelectorAll('.liveNode').forEach(b=>b.onclick=()=>{if(!lastPanMoved)activityDetail(boxes[+b.dataset.card].card,b)})
 const open=$('activityDetail')
 if(open&&!open.hidden){const card=liveRun?.cards.get(open.dataset.key);if(card)fillActivityDetail(card);else closeActivityDetail()}
}
// A Studio tool or one of My tools that the assistant used can join the workflow as a connected block.
function keepable(name){return assistantCapabilities().some(m=>m.name===name)||myTools().some(m=>m.name===name&&m.effects==='read')}
function keepTool(name){
 const a=node(liveRun?.agent)
 if(!a||busy)return
 if(attached(a.id).some(t=>t.type==='tool'&&(t.value===name||t.name===name))){toast(name+' is already connected to '+a.name+'.');return}
 checkpoint()
 attachCapabilities(graph,a,[myTools().find(m=>m.name===name&&m.effects==='read')||name])
 liveRun.cards.delete('tool:'+name);closeActivityDetail();save();draw();toast(name+' is now a tool block connected to '+a.name+'.')
}
document.addEventListener('pointerdown',e=>{if(!e.target.closest('#activityDetail,.liveNode'))closeActivityDetail()})
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&$('activityDetail')&&!$('activityDetail').hidden){closeActivityDetail();e.stopPropagation()}},true)
function closeActivityDetail(){const d=$('activityDetail');if(d)d.hidden=true}
function activityDetail(card,anchor){
 let d=$('activityDetail')
 if(!d){d=document.createElement('section');d.id='activityDetail';d.setAttribute('role','dialog');d.setAttribute('aria-label','Assistant activity');document.body.append(d)}
 d.dataset.key=card.key;d.hidden=false
 fillActivityDetail(card)
 const r=anchor.getBoundingClientRect()
 d.style.left=Math.max(8,Math.min(r.left,innerWidth-d.offsetWidth-8))+'px'
 d.style.top=Math.max(8,Math.min(r.bottom+8,innerHeight-d.offsetHeight-8))+'px'
}
function fillActivityDetail(card){
 const d=$('activityDetail'),scroll=d.querySelector('.liveSteps')?.scrollTop
 const status={running:'Running…',done:'Done',failed:'Problem'}
 d.innerHTML='<div class="heading"><div class="flex">'+icon(card.glyph,17)+esc(card.title)+'</div><button class="close" title="Close">'+icon('X')+'</button></div>'+
   '<p class="hint">Added by the assistant during the run. Not part of the saved workflow.</p><ol class="liveSteps">'+card.steps.map(s=>
   '<li class="'+s.status+'"><small>'+(s.branch?esc(s.branch)+' · ':'')+status[s.status]+'</small>'+
   (s.tool==='run_python'?'<pre>'+esc(s.label.slice(0,6000))+'</pre>':'<b>'+esc(s.label.slice(0,300))+'</b>')+(s.detail?'<span>'+esc(s.detail.slice(0,400))+'</span>':'')+
   (s.result?'<details><summary>Result</summary><pre>'+esc(s.result)+'</pre></details>':'')+'</li>').join('')+'</ol>'+
   (card.shared?.length?'<p>Shared with you: '+card.shared.map(esc).join(', ')+'</p>':'')+
   (card.key.startsWith('tool:')&&!busy&&keepable(card.title)?'<button class="outline" id="keepTool">Keep as a tool block</button>':'')
 d.querySelector('.close').onclick=closeActivityDetail
 if($('keepTool'))$('keepTool').onclick=()=>keepTool(card.title)
 if(scroll!=null)d.querySelector('.liveSteps').scrollTop=scroll
}
// A skill the agent proposed. It joins My blocks only after a person reviews and saves it.
function offerSkill(n,skill){
 const board=$('taskBoard')
 if(!board)return
 const row=document.createElement('div')
 row.className='proposal'
 row.innerHTML='<b>'+esc(n.name)+' proposed a skill</b><small>'+esc(skill.name)+' · '+esc(skill.description)+'</small><button class="outline">Review and save</button>'
 row.querySelector('button').onclick=()=>{
   dialog('Save skill to My blocks',field('skillName','Name',skill.name)+field('skillDescription','When to use it',skill.description)+'<label class="field">Instructions<textarea id="skillGuide" rows="14"></textarea></label><p>Review the instructions before saving. Agents follow a saved skill when it fits the task: remove anything you do not want repeated, such as private details or untrusted sources.</p>','Save skill',()=>{
     const name=$('modal').querySelector('[data-key=skillName]').value.trim(),description=$('modal').querySelector('[data-key=skillDescription]').value.trim(),guide=$('skillGuide').value.trim()
     if(!name||!guide){toast('Give the skill a name and instructions.');return false}
     saveBlock({type:'skill',value:'Markdown instructions',name,description,guide})
     row.querySelector('button').disabled=true;row.querySelector('button').textContent='Saved'
   })
   $('skillGuide').value=skill.instructions
 }
 board.append(row);board.scrollTop=board.scrollHeight
}
async function requestHttp(tool,input,signal){
 const {name,method,url,body,field,credential}=tool
 const response=await fetch('/http-tool',{method:'POST',headers:studioHeaders(),body:JSON.stringify({tool:{name,method,url,body,field,credential},input}),signal})
 const data=await response.json()
 if(!response.ok)throw Error(data.error)
 return data
}
// Built-in tools that need a server, such as Read web page, run on the Studio server.
async function requestBuiltin(name,input,tool,signal){
 const response=await fetch('/tool',{method:'POST',headers:studioHeaders(),body:JSON.stringify({name,input}),signal})
 const data=await response.json()
 if(!response.ok)throw Error(data.error)
 return data
}
// Runs an action through the Studio server, which holds the connection secret. Tests use noAction instead.
async function requestAction(n,text,signal){
 const {name,value,credential,to,subject}=n
 const response=await fetch('/action',{method:'POST',headers:studioHeaders(),body:JSON.stringify({node:{name,value,credential,to,subject},input:text}),signal})
 const data=await response.json().catch(()=>({error:'Start the latest Studio server and reload.'}))
 if(!response.ok)throw Error(data.error)
 return data
}
const noAction=async n=>({answer:'Test run · '+n.value+' not sent.'})
async function requestMcp(name,input,signal){
 const response=await fetch('/mcp',{method:'POST',headers:studioHeaders(),body:JSON.stringify({name,input}),signal})
 const data=await response.json()
 if(!response.ok)throw Error(data.error)
 return data
}
// Shows a cloud model's reply while it is being written. The finished answer still arrives through the workflow.
function liveDraft(name){
 const chat=$('chat')
 if(!chat)return null
 const el=document.createElement('div')
 el.className='msg drafting';el.hidden=true
 chat.append(el)
 return {
   update(text){
     el.hidden=false
     el.textContent=(name?name+' · ':'')+'writing…\n'+(text.length>2000?'…'+text.slice(-2000):text)
     chat.scrollTop=chat.scrollHeight
   },
   remove(){el.remove()}
 }
}
// Adds up tokens and estimated cost for one run or test case. Prices are USD per million tokens.
function costMeter(){
 const m={input:0,output:0,usd:0,unpriced:0}
 m.add=(request,usage)=>{
   if(['On device','Local'].includes(request.provider))return
   if(!usage){m.unpriced++;return}
   m.input+=usage.input;m.output+=usage.output
   const cost=usageCost(request.provider,request.model,usage,workspace.prices)
   if(cost==null)m.unpriced++;else m.usd+=cost
 }
 return m
}
function costLabel(m){
 if(!m||!m.input&&!m.output&&!m.unpriced)return ''
 const usd=m.usd?'$'+(m.usd<0.01?m.usd.toFixed(4):m.usd.toFixed(2)):'$0'
 return (m.unpriced?(m.usd?usd+' + ':'')+'no price for '+m.unpriced+' call'+(m.unpriced===1?'':'s'):'≈ '+usd)+' · '+(m.input+m.output).toLocaleString()+' tokens'
}
async function generateAnswer(request,event,signal,stream=false,meter){
 const live=stream&&!['On device','Local'].includes(request.provider)?liveDraft(event?.name):null
 try{
   const response=await fetch('/generate',{method:'POST',headers:studioHeaders(),body:JSON.stringify({...request,key:keys.get(request.provider),...(live?{stream:true}:{})}),signal})
   const type=response.headers.get('content-type')||''
   if(type.includes('application/x-ndjson')){
     const reader=response.body.pipeThrough(new TextDecoderStream()).getReader()
     let buffer='',text='',final
     for(;;){
       const {done,value}=await reader.read()
       if(done)break
       buffer+=value
       const lines=buffer.split('\n');buffer=lines.pop()
       for(const line of lines.filter(l=>l.trim())){
         const part=JSON.parse(line)
         if(typeof part.delta==='string'){text+=part.delta;live?.update(text)}else final=part
       }
     }
     if(!final||final.error)throw Error(final?.error||'The reply stopped early. Try again.')
     meter?.add(request,final.usage)
     return final.answer
   }
   if(!type.includes('application/json'))throw Error('Start the latest Studio server and reload.')
   const data=await response.json()
   if(!response.ok)throw Error(data.error)
   if(event&&data.device)event.device=data.device
   meter?.add(request,data.usage)
   return data.answer
 }finally{live?.remove()}
}
function reviewDraft(review,signal){
 return new Promise(resolve=>{
   const modal=$('modal')
   dialog(review.action?'Confirm before sending':'Review before continuing','<p>'+esc(review.prompt)+'</p><label class="field">'+(review.action?'Message':'Draft')+' · edit if needed<textarea id="draft" rows="9" maxlength="250000">'+esc(review.draft)+'</textarea></label><p id="draftError" role="alert"></p>',review.action?'Send':'Approve and continue',()=>{
     const text=$('draft').value.trim()
     if(!text){$('draftError').textContent='Enter a draft or decline.';return false}
     finish({approved:true,text})
   })
   $('cancel').textContent=review.action?'Don’t send and stop':'Decline and stop'
   const decline=()=>finish({approved:false})
   function finish(value){
     signal.removeEventListener('abort',decline)
     modal.removeEventListener('close',decline)
     modal.close();resolve(value)
   }
   signal.addEventListener('abort',decline,{once:true})
   modal.addEventListener('close',decline,{once:true})
 })
}
// For a local automatic agent, wait for a real online tool selection before asking.
// Share one decision between concurrent calls in this run.
function confirmToolUse(names,signal){
 let permission
 return tool=>permission??=new Promise(resolve=>{
   const modal=$('modal')
   const decline=()=>resolve(false)
   dialog('Allow online tools?', '<p>The assistant selected <b>'+esc(tool.name)+'</b>. Allow online tools for this message? They may send input or generated queries to their services.</p><p>'+names.map(esc).join('<br>')+'</p>', 'Allow this run',()=>{
     modal.removeEventListener('close',decline)
     resolve(true)
   })
   modal.addEventListener('close',decline,{once:true})
   signal.addEventListener('abort',()=>{if(modal.open)modal.close()},{once:true})
 })
}
async function execute(levels,q,project,log,memory,cache,permission){
 busy=true;controller=new AbortController()
 const workflow=createWorkflow(project)
 const reuse=cache&&$('reusePapers').checked,collected=new Map()
 if(cache)$('reusePapers').disabled=true
 if($('planSearches'))$('planSearches').disabled=true
 const signal=controller.signal
 const trace=tracking()?{project:project.name,started:new Date().toISOString(),question:q,steps:[]}:null
 // The canvas stays open for looking around: pan, zoom and the assistant's activity. Editing waits until the run ends.
 for(const el of [$('library'),document.querySelector('header'),$('workspace')])el.inert=true
 document.body.classList.add('running');clearActivity()
 $('panel').querySelector('.close').disabled=true
 if(trace)trace.feed=[]
 $('query').value='';$('query').dispatchEvent(new Event('input'));$('send').textContent='Stop';log.push(['msg user',q]);if(trace)log.push(['steps',trace]);renderChat(log);draw()
 $('panel').querySelectorAll('.panelTabs button,#fullTest,#keyFree,#editDesk,#controlResearch,#otherResearch,#writer,#reviewInputs').forEach(b=>b.disabled=true)
 $('debugMode').disabled=true
 const board=$('taskBoard'),pause=$('pauseRun')
 let paused=false,resume=null,reportText=''
 board.replaceChildren()
 pause.hidden=false;pause.textContent='Pause'
 pause.onclick=()=>{
   paused=!paused
   pause.textContent=paused?'Resume':'Pause'
   if(paused)$('progress').textContent='Pausing before the next task…'
   else{resume?.();resume=null}
 }
 const gate=async()=>{
   if(!paused)return
   $('progress').textContent='Paused between tasks'
   if(!resume){
     let release
     const waiting=new Promise(resolve=>{release=resolve})
     resume=()=>{signal.removeEventListener('abort',release);release()}
     resume.waiting=waiting
     signal.addEventListener('abort',release,{once:true})
   }
   await resume.waiting
   signal.throwIfAborted()
 }
 const counts={models:0,tools:0,tasks:0},spend=costMeter()
 const updateCounts=()=>{if(trace)trace.counts={...counts,cost:costLabel(spend)}}
 const activity=(n,detail)=>{if(trace){trace.feed.push({line:{name:n.name,text:detail}});refreshActivity()}}
 const toolCall=item=>{if(trace&&item)trace.feed.push({tool:item});refreshActivity()}
 const running=new Set()
 let declined=false
 const askOnline=permission&&confirmToolUse(permission.names,signal)
 const hooks={
   async beforeTool(tool){
     if(askOnline&&permission.online.some(t=>t.id===tool.id)&&!await askOnline(tool)){
       declined=!signal.aborted
       controller.abort()
       signal.throwIfAborted()
     }
   },
   originalQuestion:q,reusePapers:reuse,planSearches:!reuse&&!!$('planSearches')?.checked,
   signal,gate,activity,script:runScript,mcp:requestMcp,http:requestHttp,builtin:requestBuiltin,action:requestAction,record:!!trace,
   cachePapers:(focus,result)=>collected.set(focus,result),
   async search(input,signal,focus,options){
     if(reuse){
       if(!cache.has(focus))throw Error('Start a new search to collect more evidence.')
       return cache.get(focus)
     }
     const result=await publicSearch(input,signal,focus,options)
     if(cache)collected.set(focus,result)
     return result
   },
   async generate(request,event){
     await gate()
     signal.throwIfAborted()
     counts.models++;updateCounts()
     return generateAnswer(request,event,signal,!event?.requireEvidence,spend).finally(updateCounts)
   },
   lookupStarted(){counts.tools++;updateCounts()},
   async autonomous(n,payload,event,run){
     await gate()
     return requestAutonomous(n,payload,signal,{activity,spend,counts,updateCounts,run,toolCall})
   },
   afterStage:(level,results,paths)=>$('debugMode').checked?inspectStage(level,results,paths,signal):undefined,
   delay:()=>new Promise(resolve=>setTimeout(resolve,260)),
   begin(n,event,active,sources,job){
     if(job){counts.tasks++;updateCounts()}
     if(job)$('n'+n.id)?.classList.remove('skipped','done')
     if(job)activity(n,'Round '+job.round+' · '+job.task.slice(0,100))
     if(event&&trace){trace.steps.push(event);trace.feed.push({step:trace.steps.length-1});refreshActivity()}
     if(!active)return
     running.add(n.name)
     $('progress').textContent='Running '+[...running].join(' + ')+'…'
     $('n'+n.id)?.classList.add('active')
     document.querySelectorAll('.wire').forEach(line=>{
       const [a,b]=graph.edges[+line.dataset.edge]
       if(b===n.id&&sources.some(m=>m.id===a))line.classList.add('flowing')
     })
   },
   finish(n,status){
     running.delete(n.name)
     refreshActivity()
     const el=$('n'+n.id)
     if(!el)return
     el.classList.remove('active')
     el.classList.add(status==='Done'?'done':status==='Skipped'?'skipped':'failed')
     document.querySelectorAll('.flowing').forEach(line=>{
       if(graph.edges[+line.dataset.edge][1]===n.id){line.classList.remove('flowing');line.classList.add('travelled')}
     })
   },
   rejected(n,draft){
     $('n'+n.id).classList.add('failed')
     if(trace){trace.steps.push({name:n.name,id:n.id,status:'Declined',input:draft,incoming:[],to:[],error:'Stopped by reviewer',ms:0});trace.feed.push({step:trace.steps.length-1});refreshActivity()}
   }
 }
 try{
   const images=chatImages(graph.id)
   if(images.length)hooks.images=images
   const iterator=workflow.execute(q,memory,hooks)
   let result=await iterator.next()
   while(!result.done){
     await gate();signal.throwIfAborted()
     $('progress').textContent='Waiting for review…'
     const decision=await reviewDraft(result.value,signal)
     signal.throwIfAborted()
     result=await iterator.next(decision)
   }
   log.push(['small',levels.at(-1)[0].value],['msg',result.value.answer])
   if(result.value.answer!=='Declined. The workflow stopped.'&&project.nodes.some(n=>n.behavior==='Report'))reportText=result.value.answer
   if(cache&&!reuse&&collected.size&&reportText){
     cache.clear()
     for(const [focus,result] of collected)cache.set(focus,result)
     $('reuseLabel').hidden=false
   }
   if(project===graph){historyTurns=result.value.memory;deviceMemory(project,historyTurns,true)}
   for(const [key,pairs] of result.value.memory)memory.set(key,pairs)
 }catch(e){if(declined||!signal.aborted){$('query').value=q;$('query').dispatchEvent(new Event('input'))}log.push(['msg',declined?'Online tools declined. Your message is ready to edit.':signal.aborted?'Stopped.':e.message])}
 finally{
   if(cache)$('reusePapers').disabled=false
   if($('planSearches'))$('planSearches').disabled=!!reuse
   // The activity block folds to a summary in the chat; skill offers stay open below it.
   pause.hidden=true
   if(trace){trace.counts={...counts,cost:costLabel(spend)};trace.finished=new Date().toISOString()}
   busy=false;$('panel').querySelectorAll('.panelTabs button,#fullTest,#keyFree,#editDesk,#controlResearch,#otherResearch,#writer,#reviewInputs').forEach(b=>b.disabled=false);$('debugMode').disabled=false
   document.querySelectorAll('.flowing').forEach(l=>l.classList.remove('flowing'))
   for(const el of [$('library'),document.querySelector('header'),$('workspace')])el.inert=false
 document.body.classList.remove('running')
   $('panel').querySelector('.close').disabled=false
   $('progress').replaceChildren()
   if(trace){traces.unshift(trace);traces.length=Math.min(traces.length,10)}
   if(reportText){
     const saveReport=document.createElement('button')
     saveReport.className='outline';saveReport.id='saveReport'
     saveReport.textContent='Download report · Markdown'
     saveReport.onclick=()=>download(project.desk?'research.md':'reviewed-report.md',reportText)
     $('progress').append(saveReport)
     if(project.desk||Number.isInteger(project.reviewKit)&&templateSources[project.reviewKit]){
       const compare=document.createElement('button')
       compare.className='outline';compare.id='compareReport'
       compare.textContent='Compare with reference'
       compare.onclick=()=>compareReport(project.desk?0:project.reviewKit,q,reportText)
       $('progress').append(compare)
     }
   }
   $('send').innerHTML=icon('Send',16)+'Send';renderChat(log);$('query').focus()
 }
}
function checkWorkflow(){
 const issues=[]
 const w=createWorkflow(graph)
 const byType=type=>graph.nodes.filter(n=>n.type===type)
 function issue(label,hint,action){issues.push({label,hint,action})}
 function reveal(n){
   if(!n)return
   if(folded(n))expandGroup(folded(n).first)
   show(n.id);fit()
   $('n'+n.id)?.classList.add('problem')
 }
 for(const type of ['input','agent','output']){
   if(type==='agent'&&byType('function').length)continue
   const list=byType(type)
   if(!list.length)issue('Add '+types[type][0],'Click here to place it on the canvas.',()=>add(type))
   else if(type!=='agent'&&list.length>1)issue('Use one '+types[type][0],'Inspect the extra component and remove it if unused.',()=>reveal(list.at(-1)))
 }
 const main=graph.nodes.filter(n=>flowType(n)||n.type==='input'||n.type==='output')
 for(const n of main){
   if(n.type!=='input'&&!w.parents(n).length){
     const candidates=main.filter(m=>m!==n&&m.type!=='output'&&!(n.type==='output'&&m.type==='input')&&!w.children(m).length)
     const from=candidates.length===1?candidates[0]:null
     const visited=new Set()
     function reaches(m){
       if(m===from)return true
       if(visited.has(m))return false
       visited.add(m);return w.children(m).some(reaches)
     }
     if(from&&!reaches(n))issue('Connect '+from.name+' → '+n.name,'Click to add this missing connection. Undo is available.',()=>{connect(from.id,n.id);fit()})
     else issue(n.name+' needs an input','Drag from a previous output to the left dot.',()=>reveal(n))
   }
   if(n.type!=='output'&&!w.children(n).length){
     const siblings=w.parents(n).flatMap(parent=>w.children(parent)).filter(m=>m!==n&&m.type===n.type)
     const targets=[...new Set(siblings.flatMap(m=>w.children(m)))]
     if(n.type==='agent'&&targets.length===1&&targets[0]!==n&&['approval','output'].includes(targets[0].type)){
       const target=targets[0]
       issue('Connect '+n.name+' → '+target.name,'Use the same destination as the parallel branch. Click to connect.',()=>{connect(n.id,target.id);fit()})
     }else issue(n.name+' has no destination','Connect its right dot to the next step.',()=>reveal(n))
   }
   if(n.type==='agent'&&!['Supervisor','Report'].includes(n.behavior)&&modelFor(n)==='Local search'&&w.parents(n).length===1&&!n.field&&!n.bindings?.length&&!attached(n.id).some(m=>['tool','knowledge','skill'].includes(m.type))){
     issue('Give '+n.name+' a task','Choose a model, or click Knowledge base or Tools in the toolbox.',()=>reveal(n))
   }
   if(graph.offline&&n.model&&cloudModel(n.model))issue('Local-only mode blocks '+n.name,'Choose an on-device model or local search.',()=>{reveal(n);setupModel(n)})
 }
 for(const n of graph.nodes.filter(config)){
   if(!w.children(n).length)issue(n.name+' is unused','Connect its dot to an agent or delete it.',()=>reveal(n))
   else if(n.type==='knowledge'&&!n.value.trim())issue(n.name+' is empty','Paste notes or choose a document.',()=>reveal(n))
 }
 try{w.plan()}catch(e){
   if(!issues.length||e.nodeId&&!issues.some(i=>i.label.includes(node(e.nodeId)?.name)))issue(e.message,e.nodeId?'Open the affected component.':'Return to the canvas to check connections.',()=>reveal(node(e.nodeId)))
 }
 dialog('Workflow check',issues.length?'<p>Select a suggestion to fix the workflow.</p>'+issues.map(i=>'<button class="choice checkIssue">'+icon('ChevronRight',16)+'<span>'+esc(i.label)+'<small>'+esc(i.hint)+'</small></span></button>').join(''):'<p>Connections and component settings look good. Try a message to check model access and live services.</p><button class="primary full" id="testFlow">Try a message</button>')
 if($('testFlow'))$('testFlow').onclick=()=>{$('modal').close();run()}
 $('modal').querySelectorAll('.checkIssue').forEach((b,i)=>b.onclick=()=>{$('modal').close();issues[i].action()})
}
function inspectStage(level,results,paths,signal){
 return new Promise((resolve,reject)=>{
   const area=$('progress')
   const cards=level.map(n=>{
     const skipped=!results.has(n.id)
     const summary=skipped?'Skipped':paths.has(n.id)?'Route → '+(paths.get(n.id).map(id=>node(id).name).join(', ')||'No matches'):results.get(n.id)
     return '<strong>'+esc(n.name)+'</strong><pre>'+esc(summary)+'</pre>'
   }).join('')
   area.innerHTML='<div id="debugStep">'+cards+'<div class="actions"><button id="finishRun">Run to end</button><button id="nextStage" class="primary">Next step</button></div></div>'
   const stop=()=>reject(signal.reason)
   if(signal.aborted)return stop()
   signal.addEventListener('abort',stop,{once:true})
   function next(){
     signal.removeEventListener('abort',stop)
     area.replaceChildren()
     resolve()
   }
   $('nextStage').onclick=next
   $('finishRun').onclick=()=>{$('debugMode').checked=false;next()}
 })
}

initWorkspace()

// Desktop: offer to connect a model before the first message, instead of failing after Send.
async function connectNotice(p,agents){
 const missing=agents.find(n=>cloudModel(modelFor(n))&&!hasKey(provider(modelFor(n))))
 let target=missing,text,label
 if(missing){
   const name=providerName(provider(modelFor(missing)))
   text=missing.name+' uses '+name+', which isn’t connected on this computer yet.';label='Connect '+name
 }else{
   const device=agents.find(n=>provider(modelFor(n))==='On device')
   if(!device)return
   let entry
   try{
     const data=await (await fetch('/device',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'status',model:modelId(device.model)})})).json()
     entry=data.models?.find(m=>m.id===modelId(device.model))
     if(!data.supported||!Array.isArray(data.models)||entry?.installed)return
   }catch{return}
   target=device;text=device.name+' uses '+modelId(device.model).split('/').pop()+', which runs on this computer but isn’t '+(entry?'installed':'added')+' yet.';label='Set up the model'
 }
 if(!p.isConnected||!$('compose')||p.querySelector('.connectNotice'))return
 const box=document.createElement('div')
 box.className='section connectNotice';box.setAttribute('role','status')
 box.innerHTML='<p>'+esc(text)+'</p><button class="primary full">'+esc(label)+'</button>'
 box.querySelector('button').onclick=()=>{
   if(busy)return
   setupModel(target)
   $('modal').addEventListener('close',()=>{if(!busy)run()},{once:true})
 }
 p.querySelector('.section').after(box)
}
