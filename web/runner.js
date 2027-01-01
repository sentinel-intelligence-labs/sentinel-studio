// Run traces are always recorded; they stay in memory for the last 10 runs per tab.
const tracking=()=>true
function webExample(g){
 const ordinary=!g.sample||/^(?:what can you help me with|hello)[?!. ]*$/i.test(g.sample)
 if(ordinary&&g.nodes.some(n=>n.type==='tool'&&n.value==='Weather'))return 'What is the weather in Bristol today?'
 return ordinary&&g.nodes.some(n=>n.type==='tool'&&n.value==='Web research')?'How do solar panels work?':''
}
const sample=()=>webExample(graph)||graph.sample||(graph.nodes.some(n=>n.type==='knowledge'&&n.value.includes('Sentinel Studio'))?'How do I build an agent?':studioLanguage.translate.entry?.('What can you help me with?')||'What can you help me with?')
const plan=()=>createWorkflow(graph).plan({draft:true})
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
// Chat input and Chat output only pass the message along: their rows show only when something went wrong there.
const plumbing=e=>['input','output'].includes(e.nodeType)&&(e.status===undefined||['Done','Skipped'].includes(e.status))
// The agent's plan as one checklist that changes in place, above the steps.
function planChecklist(steps){
 if(!steps?.length)return ''
 const done=steps.filter(s=>s.status==='done').length
 return '<div class="actPlan"><small>Plan · '+done+' of '+steps.length+' done</small><ul>'+steps.map(s=>'<li class="'+s.status+'">'+icon(s.status==='done'?'CircleCheck':s.status==='in_progress'?'CircleDot':'Circle',13)+'<span>'+esc(s.title)+'</span></li>').join('')+'</ul></div>'
}
function activityRows(trace){
 const feed=trace.feed||trace.steps.map((e,i)=>({step:i}))
 return planChecklist(trace.plan)+feed.map((item,k)=>{
   if(item.step!=null){
     const e=trace.steps[item.step]
     if(plumbing(e))return ''
     const state=e.status===undefined?'running':['Done','Skipped'].includes(e.status)?e.status.toLowerCase():'failed'
     const glyph=state==='running'?'LoaderCircle':state==='failed'?'CircleX':'CircleCheck'
     return '<details class="actRow actStep '+state+'" data-k="'+k+'"><summary>'+icon(glyph,14)+'<b>'+esc(e.name)+'</b><small>'+esc(state==='running'?'Running':e.status)+(e.ms!=null&&state!=='running'?' · '+activitySeconds(e.ms):'')+'</small></summary><div class="actBody"></div></details>'
   }
   if(item.changes)return changesBlock(item.changes,k)
   if(item.tool?.question)return questionBlock(item.tool.question,k)
   if(item.tool?.code)return codeBlock(item.tool,k)
   if(item.tool){
     const t=item.tool
     return '<details class="actRow actTool '+t.status+'" data-k="'+k+'"><summary>'+icon(t.status==='running'?'LoaderCircle':t.status==='failed'?'CircleX':'Wrench',13)+'<span>'+esc(t.name)+(t.detail?' · '+esc(String(t.detail).slice(0,90)):'')+'</span>'+(t.branch?'<small>'+esc(t.branch)+'</small>':'')+'</summary><div class="actBody"></div></details>'
   }
   const {name,text,url}=item.line
   const link=url&&/^\/agent-files\/[a-f0-9]{32}\/[^\s<>"']+$/.test(url)
   const content=link?'<a class="sharedFile" download href="'+esc(url)+'">'+icon('Download',14)+' '+esc(text)+'</a>':esc(text)
   return '<div class="actRow actLine"><small>'+esc(name)+'</small><span>'+content+'</span></div>'
 }).join('')+(trace.thinking!=null&&!trace.finished?'<div class="actRow actThinking">'+icon('LoaderCircle',13)+'<span>Thinking'+(trace.thinking?' ('+tokensShort(trace.thinking)+(trace.thinking===1?' token)':' tokens)'):'…')+'</span></div>':'')
}
// What the task changed in its workspace: each file with the lines added and removed; a click shows the changes.
function changesBlock(list,k){
 const stat=f=>f.code?'written by code':f.created?'new · '+f.added+' line'+(f.added===1?'':'s'):'+'+f.added+' −'+f.removed
 const lines=text=>String(text||'').split('\n').map(l=>'<span class="'+(l[0]==='+'?'add':l[0]==='-'?'del':'')+'">'+esc(l)+'</span>').join('\n')
 return '<details class="actRow actChanges" data-k="'+k+'"><summary>'+icon('FileText',13)+'<span>Changed files · '+list.length+'</span></summary><div class="changeList">'+
   list.map(f=>f.diff?'<details class="actRow changeFile"><summary><span translate="no">'+esc(f.name)+'</span><small>'+stat(f)+'</small></summary><pre class="diff">'+lines(f.diff)+'</pre></details>':'<div><span translate="no">'+esc(f.name)+'</span><small>'+stat(f)+'</small></div>').join('')+'</div></details>'
}
// The agent's question: its answers to choose from and a box for one's own, until the person answers.
function questionBlock(q,k){
 const waiting=q.status==='waiting'
 return '<div class="actRow actQuestion'+(waiting?' waiting':'')+'" data-k="'+k+'"><div class="codeHead">'+icon(waiting?'CircleHelp':'CircleCheck',13)+'<b>'+esc(q.text)+'</b></div>'+(q.detail?'<p class="askDetail" translate="no">'+esc(q.detail)+'</p>':'')+
   (waiting?'<div class="askChoices">'+q.choices.map(c=>'<button class="outline" data-answer="'+esc(q.id)+'" data-choice="'+esc(c)+'">'+esc(c)+'</button>').join('')+'</div><form class="askOwn" data-answer="'+esc(q.id)+'"><input aria-label="Your answer" placeholder="'+(q.choices.length?'Or write your own answer':'Your answer')+'"><button class="primary">Answer</button></form>':
     '<p class="codeNote">'+(q.answer?esc(q.answer):'No answer')+'</p>')+'</div>'
}
const tokensShort=n=>n<1000?String(n):(n/1000).toFixed(1).replace(/\.0$/,'')+'k'
// A command or program the agent runs, as coding agents show it: the language, what goes in, what comes out, and
// for a command on this computer, Allow and Deny until the person decides.
function codeBlock(t,k){
 const a=t.approval,state=a?.status==='waiting'?'waiting':a?.status==='denied'?'denied':t.background==='running'?'background':t.status
 const label=a?.auto&&state!=='denied'?'Allowed for this chat':{waiting:'Waiting for you',denied:'Denied',background:'Running in the background',running:'Running',failed:'Failed',done:'Done'}[state]||''
 const lines=(text,most)=>{const all=String(text).replace(/\s+$/,'').split('\n');return esc(all.slice(0,most).join('\n'))+(all.length>most?'\n'+esc('… '+(all.length-most)+' more lines'):'')}
 const out=t.result!=null?String(t.result).replace(/^(Finished|Failed) in [\d.]+ s \(exit code -?\d+\)\.\s*(Output:\s*)?/,'').replace(/^Started in the background as job \d+\..*$/s,''):''
 return '<div class="actRow actCode '+state+'" data-k="'+k+'"><div class="codeHead">'+icon(state==='running'||state==='background'?'LoaderCircle':state==='failed'||state==='denied'?'CircleX':state==='waiting'?'CircleDot':'CircleCheck',13)+'<b>'+esc(t.code.lang)+'</b>'+(t.branch?'<small>'+esc(t.branch)+'</small>':'')+'<small>'+esc(label)+'</small></div>'+
   '<div class="codeIO"><span>IN</span><pre>'+lines(t.code.text,t.code.lang==='Browser'||t.code.lang==='Action'?24:8)+'</pre></div>'+
   (state==='waiting'?'<div class="codeAsk"><span>'+(t.code.lang==='Action'?'Allow this action?':t.code.lang==='Browser'?'Allow this in the agent\'s browser?':'Run this on your computer?')+'</span><button class="primary" data-approve="'+esc(a.id)+'" data-allow="1">Allow</button>'+(a.key?'<button class="outline" data-approve="'+esc(a.id)+'" data-allow="1" data-chat="1" title="'+esc(a.key)+'">Allow for this chat</button>':'')+'<button class="outline" data-approve="'+esc(a.id)+'">Deny</button></div>':'')+
   (out.trim()||t.backgroundOutput?'<div class="codeIO"><span>OUT</span><pre>'+lines(out.trim()?out:t.backgroundOutput,14)+'</pre></div>':'')+
   (t.background==='done'?'<p class="codeNote">Background job finished'+(t.exit!=null?' with exit code '+t.exit:'')+'.</p>':'')+'</div>'
}
function activitySummary(trace){
 const steps=trace.steps.filter(e=>!plumbing(e)).length
 if(!trace.finished){
   const waiting=(trace.feed||[]).some(i=>i.tool?.approval?.status==='waiting'),asked=(trace.feed||[]).some(i=>i.tool?.question?.status==='waiting')
   return icon('LoaderCircle',14)+'<b>'+(asked?'Waiting for your answer':waiting?'Waiting for your approval':'Working')+'…</b>'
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
// Actions a workflow step in this page waits on, by the id its Allow and Deny buttons carry.
const pageAsks=new Map()
// What the person allowed for this chat (Allow for this chat), until the chat is cleared.
const chatAllowed=new WeakMap()
function allowedHere(){if(!chatAllowed.has(messages))chatAllowed.set(messages,new Set());return chatAllowed.get(messages)}
// Desktop only. Persist a pointer, never prompt contents. An ordinary message starts fresh.
const resumeRequests=new WeakMap()
function recoveryKey(n){
 if(!diskSession||!graph.id||graph.nodes.filter(a=>a.type==='agent').length!==1||graph.nodes.some(a=>['action','function','approval','decision'].includes(a.type)))return ''
 return 'studio-resume:'+graph.id+':'+n.id
}
function rememberCheckpoint(key,id,model){
 if(!key)return
 try{
   if(id)localStorage.setItem(key,JSON.stringify({id,model,at:Date.now()}))
   else localStorage.removeItem(key)
 }catch{}
}
async function offerRecovery(){
 const compose=$('compose'),n=graph.nodes.find(a=>a.type==='agent'&&a.toolMode==='Autonomous')
 if(!compose||!n||busy)return
 const key=recoveryKey(n)
 if(!key)return
 const send=$('send')
 compose.querySelector('.recoverTask')?.remove()
 let saved
 try{
   saved=JSON.parse(localStorage.getItem(key))
   if(!saved||saved.model!==modelFor(n))return
   if(Date.now()-saved.at>=86400000){rememberCheckpoint(key);return}
   const r=await fetch('/agent',{method:'POST',headers:studioHeaders(),body:JSON.stringify({action:'checkpoint',resume:saved.id})})
   if(!r.ok||!compose.isConnected||busy)return
   if(!(await r.json()).available){rememberCheckpoint(key);return}
 }catch{return}
 if(!compose.isConnected||busy||compose.querySelector('.recoverTask'))return
 const row=document.createElement('div')
 row.className='recoverTask'
 row.innerHTML='<small><span>Interrupted task saved</span> '+esc(new Date(saved.at).toLocaleString())+'. <span>Check any external actions before continuing.</span></small><div class="row"><button class="outline">Resume task</button><button class="ghost">Dismiss</button></div>'
 const [resume,dismiss]=row.querySelectorAll('button')
 dismiss.onclick=()=>{rememberCheckpoint(key);row.remove()}
 resume.onclick=()=>{
   if(busy)return
   prior=$('query').value
   resumeRequests.set(send,saved.id)
   const q=$('query')
   q.value='Continue from the last saved step. Check what already succeeded before repeating any actions.'
   q.dispatchEvent(new Event('input'))
   q.focus()
   row.querySelector('small').textContent='Press Send to continue the saved task. Cancel to start fresh.'
   resume.hidden=true
   dismiss.textContent='Cancel'
   dismiss.onclick=()=>{resumeRequests.delete(send);q.value=prior;q.dispatchEvent(new Event('input'));row.remove();offerRecovery()}
 }
 let prior
 compose.prepend(row)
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
 // The answer to the agent's question goes to the run that is waiting for it.
 const answer=(id,text)=>{
   const item=(chat._log.flatMap(([,t])=>t?.feed||[])).find(i=>i.tool?.question?.id===id)?.tool
   if(item){item.question.status='answered';item.question.answer=text;item.status='done'}
   fetch('/agent',{method:'POST',headers:studioHeaders(),body:JSON.stringify({action:'approve',id,answer:text})}).catch(()=>{})
   refreshActivity()
 }
 chat.addEventListener('submit',e=>{
   const form=e.target.closest('form.askOwn')
   if(!form)return
   e.preventDefault()
   const text=form.querySelector('input').value.trim()
   if(text)answer(form.dataset.answer,text)
 })
 chat.addEventListener('click',e=>{
   const choice=e.target.closest('button[data-choice]')
   if(choice){answer(choice.dataset.answer,choice.dataset.choice);return}
   // Allow or Deny for a command on this computer goes to the run that is waiting for it.
   const ask=e.target.closest('[data-approve]')
   if(ask){
     const item=(chat._log.flatMap(([,t])=>t?.feed||[])).find(i=>i.tool?.approval?.id===ask.dataset.approve)?.tool
     if(item)item.approval.status=ask.dataset.allow?'allowed':'denied'
     if(item&&ask.dataset.chat&&item.approval.key)allowedHere().add(item.approval.key)
     // An action a workflow step waits on in this page is answered here; the rest go to the server's run.
     const local=pageAsks.get(ask.dataset.approve)
     if(local){pageAsks.delete(ask.dataset.approve);local(!!ask.dataset.allow);refreshActivity();return}
     fetch('/agent',{method:'POST',headers:studioHeaders(),body:JSON.stringify({action:'approve',id:ask.dataset.approve,allow:!!ask.dataset.allow})}).catch(()=>{})
     refreshActivity()
     return
   }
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
 if(split<0)return esc(answerWords(answer))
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
 const body=esc(answerWords(answer.slice(0,split))).replace(/^#{1,3} (.+)$/gm,'<strong class="subhead">$1</strong>').replace(/\*\*([^*\n]+)\*\*/g,'<strong>$1</strong>').replace(/\[(\d+)\]/g,(s,i)=>links.has(i)?links.get(i)+s+'</a>':s)
 return body+'<details><summary>'+esc(answerWords('Sources'))+' · '+esc(answerWords(parts[0]))+'</summary><ol>'+items+'</ol></details>'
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
   .replace(/^([ \t]*)[-*][ \t]+(?=\S)/gm,'$1• ')
}
// What Studio wrote itself in an answer, such as "No matching row.", is translated; any other words stay.
const answerWords=s=>studioLanguage.translate.answer?.(s)??s
function chatText(s){
 s=answerWords(s)
 // An autonomous agent's sources show as numbered links under its answer, as on the deployed chat page.
 const {text,sources}=answerSources(s)
 const host=u=>{try{return new URL(u).hostname.replace(/^www\./,'')}catch{return u}}
 // The site names each source; when one site gives several, their page titles tell them apart.
 const label=x=>sources.filter(y=>host(y.url)===host(x.url)).length>1?x.title:host(x.url)
 return answerParts(text).map(p=>p.chart?chartSvg(p.chart,studioLanguage.translate):chatLines(p.text)).join('')+
   (sources.length?'<div class="answerSources">'+sources.map((x,i)=>'<a href="'+esc(x.url)+'" target="_blank" rel="noopener noreferrer" title="'+esc(x.title+'\n'+x.url)+'"><span>'+(i+1)+'</span><em>'+esc(label(x))+'</em></a>').join('')+'</div>':'')
}
function chatLines(s){
 return chatMarkdown(esc(s)).replace(/^Download · (.+?) → (\/agent-files\/[a-f0-9]{32}\/[^\s<>"']+)$/gm,
   // Charts and other images also show in the answer.
   (line,label,link)=>(/\.(png|jpe?g|gif|webp|svg)$/i.test(link)?'<img class="chartPreview" src="'+link+'" alt="'+label+'" loading="lazy">':/\.mp4$/i.test(link)?'<video class="chartPreview" src="'+link+'" controls playsinline preload="metadata"></video>':'')+'<a class="download" href="'+link+'" download>'+icon('Download',14)+' '+label+'</a>').replace(/^https:\/\/news\.google\.com\/(?:rss\/)?articles\/[^\s<>"']+$/gm,
   link=>'<a href="'+link+'" target="_blank" rel="noopener noreferrer">'+esc(answerWords('Read article'))+'</a>')
   .replace(/^https:\/\/en\.wikipedia\.org\/wiki\/[^\s<>"']+$/gm,
   link=>'<a href="'+link+'" target="_blank" rel="noopener noreferrer">'+esc(answerWords('Read on Wikipedia'))+'</a>')
}
// One answer read aloud at a time: the device's voices, or OpenAI speech through the Studio server.
let speaking=null
function stopReading(){
 window.speechSynthesis?.cancel()
 if(speaking){speaking.pause();speaking=null}
 document.querySelectorAll('#chat button[data-speak].on').forEach(b=>{b.classList.remove('on');b.innerHTML=icon('Volume2',14)+'Read aloud'})
}
async function readAloud(answer,button){
 const again=button.classList.contains('on');stopReading();if(again)return
 const speech=speechSettings(graph),words=speakableText(answerWords(answer))
 if(!speech||!words)return
 button.classList.add('on');button.innerHTML=icon('Square',14)+'Stop'
 const done=()=>{if(button.classList.contains('on')){button.classList.remove('on');button.innerHTML=icon('Volume2',14)+'Read aloud'}}
 if(speech.engine==='Device voice'){
   if(!window.speechSynthesis){toast('This browser cannot read aloud.');return done()}
   const chunks=[];let part=''
   for(const p of words.match(/[^.!?\n]+[.!?]*\s*|\n/g)||[words]){if((part+p).length>220&&part){chunks.push(part);part=p}else part+=p}
   if(part.trim())chunks.push(part)
   chunks.forEach((c,i)=>{const u=new SpeechSynthesisUtterance(c);if(i===chunks.length-1)u.onend=u.onerror=done;speechSynthesis.speak(u)})
   return
 }
 try{
   const response=await fetch('/speak',{method:'POST',headers:studioHeaders(),body:JSON.stringify({text:words,voice:speech.voice,model:speech.model,key:keys.get('OpenAI')})})
   if(!response.ok)throw Error((await response.json().catch(()=>({}))).error||'Could not read the answer aloud.')
   const url=URL.createObjectURL(await response.blob()),audio=new Audio(url)
   if(!button.classList.contains('on'))return URL.revokeObjectURL(url)
   speaking=audio
   audio.onended=audio.onerror=()=>{URL.revokeObjectURL(url);if(speaking===audio)speaking=null;done()}
   await audio.play()
 }catch(e){toast(e.message);done()}
}
function renderChat(log=messages){
 const desk=$('panel').classList.contains('researchDesk'),chat=$('chat')
 // Messages and answers keep their own words in every interface language.
 chat.innerHTML=log.map(([k,s],i)=>k==='steps'?activityBlock(s,i):'<div class="'+k+'"'+(k.startsWith('msg')?' translate="no"':'')+'>'+(desk&&k==='msg'?researchAnswer(s):k==='msg'?chatText(s):esc(s))+'</div>').join('')
 bindActivity(chat,log)
 // Copy the original response, including Markdown and unshortened source links.
 const labels=chat.querySelectorAll('.small')
 let index=0
 log.forEach(([kind,text],i)=>{
   if(kind!=='small')return
   const label=labels[index++]
   if(log[i+1]?.[0]!=='msg'||text)return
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
   // The answer's actions sit under it, as in other chat apps.
   label.classList.add('answerActions')
   label.append(copy)
   label.nextElementSibling?.after(label)
   // Read aloud as the deployed chat page does, when the Chat output is set to.
   if(speechSettings(graph)){
     const say=document.createElement('button')
     say.innerHTML=icon('Volume2',14)+'Read aloud';say.dataset.speak=''
     say.onclick=()=>readAloud(answer,say)
     label.append(say)
   }
 })
 if(desk){
   if(!log.length)chat.innerHTML='<div class="deskIntro">'+icon('BookOpenText',32)+'<h1>What would you like to research?</h1><p>Explore surveys, recent studies and evaluations. Follow citations back to the original papers.</p></div>'
   $('example').hidden=!!log.length
   const last=Array.from(chat.querySelectorAll('.user')).at(-1)
   if(last)chat.scrollTop=last.offsetTop-12
 }else{
   if(!busy)$('compose')?.refreshExamples?.()
   const last=chat.lastElementChild?.classList.contains('answerActions')?chat.lastElementChild.previousElementSibling:chat.lastElementChild
   // A short answer can still be clipped by the Copy row below it. Align its first line and let the browser clamp scrolling.
   if(last?.matches('.msg:not(.user)')){
     chat.scrollTop+=last.getBoundingClientRect().top-chat.getBoundingClientRect().top-6
   }else chat.scrollTop=chat.scrollHeight
 }
}
function testView(p){
 const cases=session().testView==='cases'
 p.classList.toggle('casesView',cases)
 if(cases){
   const box=$('testCasesBox'),notice=box.querySelector('.connectNotice')
   box.replaceChildren(testCasesPanel())
   if(notice)box.prepend(notice)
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
// The chat beside the canvas says what stops the workflow from running. After a change that fixes or causes that, it is
// built again, without taking the person away from the step they are working on.
let runNotice=null,runRefresh
function runWarning(target){
 try{createWorkflow(target?isolatedGraph(target):graph).plan({draft:true});return ''}catch(e){return e.message}
}
function refreshRun(){
 clearTimeout(runRefresh)
 if(!runNotice)return
 runRefresh=setTimeout(()=>{
   const shown=runNotice,panel=$('panel')
   if(!shown||busy||shown.graph!==graph.id||panel.hidden||!panel.contains(shown.at)||$('modal').open)return
   const target=node(shown.target)
   if(shown.target&&!target||runWarning(target)===shown.warning)return
   const before={selected,mode,link},active=document.activeElement
   run(target)
   ;({selected,mode,link}=before)
   draw()
   if(active?.isConnected&&active!==document.body)active.focus()
   else document.activeElement?.blur()
 },250)
}
// view: 'chat' or 'cases'; left out, the panel stays on the view it showed last in this tab.
function run(target,view){
 if(busy)return
 if(mobile())$('library').hidden=$('settings').hidden=true
 const single=target?.type==='agent'&&target.behavior!=='Supervisor'
 // Drafts live in this tab's session only. Agent tests and workflow tests are independent.
 const current=session(),drafts=current.drafts??=new Map()
 current.testTarget=single?target.id:null
 const scope=current.testTarget
 if(view)current.testView=view
 const project=single?isolatedGraph(target):graph
 // A single-agent trial has its own transcript. Editing the graph starts a new one.
 if(current.baseLog!==messages){current.baseLog=messages;current.agentLogs=new Map()}
 if(single&&!current.agentLogs.has(scope))current.agentLogs.set(scope,[])
 const log=single?current.agentLogs.get(scope):messages
 const memory=single?new Map():deviceMemory(project,historyTurns)
 mode='run';selected=single?target.id:null;link=null;draw()
 if(!$('codePane').hidden)toggleCode(false)
 const p=$('panel');p.hidden=false;p.className='chat'
 let levels,problemNode,missingModel,warning=''
 try{levels=createWorkflow(project).plan({draft:true})}catch(e){warning=e.message;problemNode=node(e.nodeId);missingModel=e.code==='MODEL_REQUIRED'&&problemNode}
 const agents=(levels||[]).flat().filter(n=>['agent','decision'].includes(n.type))
 if(location.protocol==='file:'&&agents.some(n=>provider(modelFor(n))!=='Local'))warning='Start the Studio server to run AI models.'
 const cloud=(levels||[]).flat().filter(n=>['agent','decision'].includes(n.type)&&cloudModel(modelFor(n)))
 const online=agents.flatMap(n=>attached(n.id)).filter(onlineTool)
 const names=cloud.map(n=>n.name+' → '+providerName(provider(modelFor(n)))+' / '+modelId(modelFor(n)))
 // Only autonomous agents that reach the internet or this computer's screen are named: code alone runs offline.
 for(const n of agents.filter(a=>a.toolMode==='Autonomous'&&(a.extensions?.web!==false||a.extensions?.browser===true||a.extensions?.computer===true)))names.push(n.name+' works autonomously · '+[n.extensions?.web===false?'':'searches the web ('+(hasKey('Tavily')?'Tavily':'DuckDuckGo')+'), opens and downloads public pages and files',n.extensions?.browser===true?'uses a web browser on this computer to open pages, click and fill in forms (you allow each step that submits or buys something)':'',n.extensions?.computer===true?'uses this computer\'s screen, mouse and keyboard once you allow it':'',n.code===false?'':'runs code in a sandbox without internet access'].filter(Boolean).reduce((text,part,i,all)=>text+(i===0?'':i===all.length-1?'; and ':'; ')+part,''))
 const papersOnly=online.length&&online.every(t=>t.value==='Paper search')&&!cloud.length
 if(online.length)names.push(...new Set(online.map(t=>t.value==='Web research'?(t.searchProvider==='Tavily'||t.searchProvider!=='Public sources'&&hasKey('Tavily')?'Web research · Tavily':'Web research · DuckDuckGo and the pages it finds') :t.value==='Plugin'?t.name+' · '+pluginLabel(t)+' receives the tool inputs':t.value==='MCP tool'?'MCP · '+t.mcpName+' receives the input or generated query':t.value==='HTTP API'?t.name+' · '+(t.method==='POST'?'POST':'GET')+' '+((t.url||'').match(/^https?:\/\/([^/?#]+)/)?.[1]||'API')+' receives the input':t.value+' · online tool')))
  const localAuto=agents.length===1&&agents[0].allowDirect&&agents[0].toolMode==='Automatic'&&provider(modelFor(agents[0]))==='On device'&&online.length&&
    project.nodes.every(n=>['agent','tool','input','output','memory','knowledge','note'].includes(n.type))&&online.every(t=>assistantCapabilities().some(m=>m.name===t.value))
 p.innerHTML=heading(single?'Test agent':'Test workflow',icon('Play',16))+'<div class="section">'+(warning?'<p class="danger">'+esc(warning)+'</p>':'')+'</div><div id="chat" class="scroll"></div><div id="taskBoard" aria-live="polite"></div><div id="progress"></div>'+(warning?'<div class="section"><button class="primary full" id="back">Check workflow</button></div>':'<div id="testTuneBox" hidden></div><div id="compose"><button class="example" id="example">Try “'+esc(sample())+'”</button>'+'<div id="dataFiles"></div><textarea rows="3" id="query" placeholder="'+esc(levels[0][0].value)+'"></textarea><label class="check"><input id="debugMode" type="checkbox"> Step through this run</label><div class="runActions">'+attachButton(project)+(createWorkflow.adjustable(project)?'<button class="outline iconOnly" id="testTune" title="Tools and skills" aria-label="Tools and skills" aria-expanded="false">'+icon('SlidersHorizontal',16)+'</button>':'')+'<button class="outline" id="pauseRun" hidden>Pause</button><button style="flex:1" class="primary" id="send">'+icon('Send',16)+'Send</button></div></div>')
 panelTabs(single?'Test':current.testView==='cases'?'Test cases':'Chat',selected)
 runNotice={graph:graph.id,target:single?target.id:null,warning:runWarning(single?target:null),at:$('chat')}
 // Chat to try the workflow by hand; Test cases to run saved questions through it and check the answers.
 if(!warning&&!single){
   const cases=document.createElement('div');cases.id='testCasesBox';cases.className='scroll'
   p.append(cases)
   const notes=project.nodes.filter(n=>n.type==='knowledge')
   if(notes.length===1&&agents.length===1&&modelFor(agents[0])===models[0]&&attached(agents[0].id).includes(notes[0])){
     const actions=document.createElement('div')
     actions.className='notesActions'
     const edit=document.createElement('button')
     edit.innerHTML=icon('Pencil',14)+(current.exampleNotes?'Edit sample':'Edit notes')
     edit.onclick=()=>{if(!busy){closeRun();show(notes[0].id);$('settings').querySelector('[data-key=value]')?.focus()}}
     actions.append(edit)
     if(current.exampleNotes){
       const own=document.createElement('button')
       own.textContent='Create from my notes';own.onclick=()=>{if(!busy)notesStarter()}
       actions.append(own)
     }
     p.querySelector('.section').append(actions)
   }
   testView(p)
 }
 if($('testTune'))$('testTune').onclick=()=>{const box=$('testTuneBox');box.hidden=!box.hidden;$('testTune').setAttribute('aria-expanded',String(!box.hidden));if(!box.hidden)testChoices(project)}
 if($('attachData'))dataAttachments(project)
 const setupCheck=!warning&&location.protocol!=='file:'?connectNotice(p,agents,()=>{
   if(!busy&&session()===current)run(single?node(scope):undefined)
 }):null
 if($('testCasesBox'))$('testCasesBox').setupCheck=setupCheck
 if(setupCheck)setupCheck.then(setup=>{if(!setup&&p.isConnected)offerRecovery()})
 const writer=agents.find(n=>n.behavior==='Report')
 const desk=!single&&graph.desk&&writer&&!warning
 if(desk)researchView(p,writer,papersOnly)
 if(!single&&project.reviewKit&&enterpriseKits[project.reviewKit]){
   const button=document.createElement('button')
   button.className='outline full';button.id='reviewInputs';button.textContent='Edit case or add another'
   button.onclick=()=>{if(!busy)openKit(project.reviewKit,graph)}
   p.querySelector('.section').append(button)
 }
 const alone=graph.nodes.filter(n=>n.type==='agent'&&n.behavior!=='Supervisor'&&graph.nodes.filter(x=>x.type!=='note').length>isolatedGraph(n).nodes.length)
 if(alone.length){
   const box=document.createElement('label');box.className='field testScope'
   box.innerHTML='Test<select id="testScope"><option value="">Whole workflow</option>'+alone.map(a=>'<option value="'+a.id+'"'+(single&&a.id===target.id?' selected':'')+'>'+esc(a.name||'Agent')+' only</option>').join('')+'</select>'
   box.querySelector('select').onchange=e=>run(node(e.target.value)||undefined)
   p.querySelector('.section').append(box)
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
   if(missingModel){
     $('back').textContent='Set up model'
     $('back').onclick=()=>setupModel(missingModel,()=>{if(session()===current)run(single?target:undefined)})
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
 query.addEventListener('input',e=>{if(e.isTrusted)$('undoExample')?.remove()})
 query.addEventListener('blur',remember)
 for(const example of $('compose').querySelectorAll('.example')){
   if(!desk)example.textContent='Use example: '+(example.id==='secondCase'?project.examples[1]:sample())
   example.title=example.textContent
   example.onclick=()=>{
     const before=query.value
     query.value=example.id==='secondCase'?project.examples[1]:sample()
     query.dispatchEvent(new Event('input'))
     if(before.trim()&&!desk&&!$('undoExample')){
       const undo=document.createElement('button')
       undo.id='undoExample';undo.className='outline';undo.textContent='Restore my message'
       undo.onclick=()=>{undo.remove();query.value=before;query.dispatchEvent(new Event('input'));query.focus()}
       query.before(undo)
     }
     query.focus()
   }
 }
 // A suggestion already in the message box is not offered again.
 const compose=$('compose')
 const examples=()=>{
   if(!compose.isConnected||desk)return
   for(const ex of compose.querySelectorAll('.example')){
     const message=(ex.id==='secondCase'?project.examples[1]:sample()).trim()
     ex.hidden=query.value.trim()===message||log.some(([kind,value])=>kind==='msg user'&&value===message)
   }
 }
 compose.refreshExamples=examples
 query.addEventListener('input',examples);setTimeout(examples)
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
 const consent=[...new Set(names)].join('\n')
 $('send').onclick=async()=>{
   // While an autonomous agent works, a written message is added to its task; with an empty box the button stops the run.
   if(busy&&steering&&$('query').value.trim())return steerTestRun()
   if(busy)return controller.abort()
   const setup=await setupCheck
   if(!query.isConnected||busy||$('modal').open)return
   // Setup that finishes here, such as installing the Python tools, says true and the message goes.
   if(setup&&await setup()!==true||busy||!query.isConnected)return
   const voice=(chatData.get(project.id)||[]).some(f=>attachmentKind(f.type)==='audio')
   const q=$('query').value.trim();if(!q&&!voice){$('query').focus();$('query').placeholder='Enter a message before sending';return}
   // The first time this workflow needs an optional service key, offer to add it or go without.
   if(online.some(t=>t.value==='Web research'&&t.searchProvider!=='Public sources'))await askForServices(project)
   if(busy||!query.isConnected)return
   if(names.length&&graph.offline)return toast('Local-only mode is on. Check Settings → Permissions.')
   if(cloud.length&&location.protocol==='file:')return toast('Run node server.js and open the local URL first.')
   if(localAuto)execute(levels,q,project,log,memory,cache,{names,online})
   else if(createWorkflow(project).webGreeting(q)||desk&&papersOnly)execute(levels,q,project,log,memory,cache)
   else if(papersOnly)dialog('Search public papers?','<p>Studio sends your topic to OpenAlex and, if needed, Crossref. Only share public information. No cloud model key is needed.</p>','Search papers',()=>execute(levels,q,project,log,memory,cache))
   // Asked once per project; again only when the models or services it would use change.
   else if(names.length&&graph.onlineConsent!==consent)dialog('Allow online requests?',`<p>${[...new Set(names)].map(esc).join('<br>')}</p><p>${online.some(t=>t.value!=='Plugin')?'Online tools send input or model-generated queries to Google News, Wikipedia, Open-Meteo, OpenAlex, Crossref or Tavily. A supervisor can use earlier findings in new queries. ':''}${online.some(t=>t.value==='Plugin')?'Imported tools send their inputs to the MCP servers and APIs named above. ':''}${online.length?'Only submit material you can share. ':''}${cloud.length?(project.nodes.some(n=>n.behavior==='Report')?'Paper reports with evidence checks can use two writing calls. ':'')+'Cloud models receive your message, instructions, notes, earlier results and memory'+(project.nodes.some(n=>n.toolMode==='Autonomous')?', plus what the agent finds and the output of its code':'')+'. '+(cloud.some(n=>provider(modelFor(n))==='Hugging Face')?'Hugging Face may route to partners. ':'')+'Charges may apply.':''}</p><p>Studio asks again only if this changes. To keep a project offline, use Settings → Permissions.</p>`,'Allow',()=>{graph.onlineConsent=consent;save(false);execute(levels,q,project,log,memory,cache)})
   else execute(levels,q,project,log,memory,cache)
 }
 $('query').onkeydown=e=>{if((!busy||steering&&$('query').value.trim())&&!e.isComposing&&e.key==='Enter'&&!e.shiftKey){e.preventDefault();$('send').click()}}
 $('query').addEventListener('input',sendLabel)
}
// The autonomous task that is running in the test chat and takes added messages: its run id and its activity line.
let steering=null
function sendLabel(){
 if(!busy||!$('send'))return
 $('send').textContent=steering&&$('query').value.trim()?'Add to task':'Stop'
}
async function steerTestRun(){
 const text=$('query').value.trim(),{run,say}=steering
 const response=await fetch('/agent',{method:'POST',headers:studioHeaders(),body:JSON.stringify({action:'steer',run,text})}).catch(()=>null)
 const data=await response?.json().catch(()=>({}))
 if(!response?.ok)return toast(data?.error||'The message could not be added. Try again.')
 $('query').value='';sendLabel()
 say('You added · '+text)
}
// Tools and skills switched off and skills added in the Test panel, per project, for this session only: what a person
// can do on the chat page of an agent that lets people change them (createWorkflow.withChoices).
const chatChoices=new Map()
function testChoices(project){
 const box=$('testTuneBox'),parts=createWorkflow.adjustable(project)
 if(!box||!parts)return
 const c=chatChoices.get(graph.id)||{off:[],skills:[]}
 chatChoices.set(graph.id,c)
 const row=p=>'<label class="check"><input type="checkbox" data-choice="'+esc(p.id)+'"'+(c.off.includes(p.id)?'':' checked')+'><span'+(p.capability?'':' translate="no"')+'>'+esc(p.name)+'</span></label>'
 box.innerHTML='<p class="hint">As people see it on the chat page. Only for this test session.</p>'+
   (parts.tools.length?'<h3>Tools</h3>'+parts.tools.map(row).join(''):'')+'<h3>Skills</h3>'+parts.skills.map(row).join('')+
   c.skills.map((s,i)=>'<div class="ownSkill"><label class="check"><input type="checkbox" data-own="'+i+'"'+(s.off?'':' checked')+'><span translate="no">'+esc(s.name)+'</span><small>Yours</small></label><button class="iconOnly" data-unskill="'+i+'" title="Remove" aria-label="Remove">'+icon('X',14)+'</button></div>').join('')+
   (c.skills.length<createWorkflow.ownSkillLimit?'<details id="testSkillBox"><summary>Add a skill</summary><label class="field">Name<input id="testSkillName" maxlength="60"></label><label class="field">Instructions<textarea id="testSkillGuide" rows="4" maxlength="24000"></textarea></label><div class="flex"><button class="outline" id="testSkillFile">Upload SKILL.md</button><input type="file" id="testSkillInput" accept=".md,.txt,text/markdown" hidden><button class="outline" id="testSkillAdd">Add</button></div></details>':'')
 box.querySelectorAll('[data-choice]').forEach(el=>el.onchange=()=>{c.off=c.off.filter(id=>id!==el.dataset.choice);if(!el.checked)c.off.push(el.dataset.choice)})
 box.querySelectorAll('[data-own]').forEach(el=>el.onchange=()=>{const s=c.skills[+el.dataset.own];if(el.checked)delete s.off;else s.off=true})
 box.querySelectorAll('[data-unskill]').forEach(b=>b.onclick=()=>{c.skills.splice(+b.dataset.unskill,1);testChoices(project)})
 if(!$('testSkillAdd'))return
 $('testSkillFile').onclick=()=>$('testSkillInput').click()
 $('testSkillInput').onchange=async e=>{
   const f=e.target.files[0];if(!f)return
   try{const text=await f.text();$('testSkillGuide').value=skillText(text);$('testSkillName').value=(text.match(/^---\r?\n[\s\S]*?^name:\s*(.+)$/m)?.[1]||f.name.replace(/\.md$/i,'')).trim().replace(/^["']|["']$/g,'').slice(0,60)}catch(err){toast(err.message)}
 }
 $('testSkillAdd').onclick=()=>{
   const name=$('testSkillName').value.trim(),guide=$('testSkillGuide').value.trim()
   if(!name)return $('testSkillName').focus()
   if(!guide)return $('testSkillGuide').focus()
   c.skills.push({name,guide});testChoices(project)
 }
}
// Files attached in the Test panel, per project, for this session only. Images and PDF files go to the model with the
// question; autonomous agents also find every file in data/.
const chatData=new Map()
const seeTypes=['image/png','image/jpeg','image/webp','image/gif','application/pdf']
const chatImages=id=>(chatData.get(id)||[]).filter(f=>seeTypes.includes(f.type)).slice(0,4).map(({name,type,data})=>({name,type,data}))
// The paperclip offers what the Chat input accepts, as deployments do; with nothing ticked there is no paperclip.
function attachButton(project){
 const accepts=acceptedInputs(project)
 if(!accepts.length)return ''
 const names={images:'images',pdf:'PDF files',files:'files such as CSV or Excel',audio:'audio'}
 const types=accepts.includes('files')?'':[accepts.includes('images')?'image/png,image/jpeg,image/webp,image/gif,video/*':'',accepts.includes('pdf')?'application/pdf':'',accepts.includes('audio')?'audio/*':''].filter(Boolean).join(',')
 const kinds=accepts.map(k=>names[k]),title='Attach '+(kinds.length>1?kinds.slice(0,-1).join(', ')+' or '+kinds.at(-1):kinds[0])+(accepts.includes('files')?', 25 MB in all':': up to four, 10 MB in all')
 return '<button class="outline iconOnly" id="attachData" aria-label="Attach files" title="'+esc(title)+'">'+icon('Paperclip',16)+'</button><input type="file" id="dataInput" '+(types?'accept="'+types+'" ':'')+'multiple hidden>'+
   (accepts.includes('audio')&&navigator.mediaDevices&&window.MediaRecorder?'<button class="outline iconOnly" id="recordVoice" aria-label="Record a voice message" title="Record a voice message">'+icon('Mic',16)+'</button>':'')
}
function dataAttachments(project){
 const accepts=acceptedInputs(project),names={images:'images',pdf:'PDF files',files:'files such as CSV or Excel',audio:'audio'}
 const files=chatData.get(project.id)||[]
 chatData.set(project.id,files)
 // Files attached before the Chat input changed are dropped if it no longer accepts them.
 for(let i=files.length-1;i>=0;i--)if(!accepts.includes(attachmentKind(files[i].type)))files.splice(i,1)
 const show=()=>{$('dataFiles').innerHTML=files.map((f,i)=>'<span class="dataChip'+(attachmentKind(f.type)==='audio'?' audio':'')+'">'+icon(attachmentKind(f.type)==='audio'?'Mic':'FileText',13)+esc(f.name)+'<button data-drop="'+i+'" title="Remove '+esc(f.name)+'" aria-label="Remove '+esc(f.name)+'">'+icon('X',12)+'</button></span>').join('')
   $('dataFiles').querySelectorAll('[data-drop]').forEach(b=>b.onclick=()=>{if(!busy){files.splice(+b.dataset.drop,1);show()}})}
 show();files.refresh=()=>{if($('dataFiles'))show()}
 $('attachData').onclick=()=>{if(!busy)$('dataInput').click()}
 // Files chosen with the paperclip, or images pasted into the message, such as a copy from the Snipping Tool.
 const add=async list=>{
   for(let file of list){
     // A video becomes contact sheets of its frames and its soundtrack, when the agent reads images, as on the chat page.
     if(/^video\//.test(file.type)&&accepts.includes('images')){
       const room=4-files.filter(f=>['images','pdf'].includes(attachmentKind(f.type))).length
       if(room<1){toast('Attach up to four images or PDF files; a video takes one for each minute and a half.');continue}
       try{const parts=await videoParts(file,room,accepts.includes('audio')&&files.filter(f=>attachmentKind(f.type)==='audio').length<3);await add([...parts.sheets,...(parts.sound?[parts.sound]:[])])}catch(e){toast(e.message)}
       continue
     }
     // The same rule as every deployment: what the Chat input accepts, up to four images or PDF files (10 MB).
     let kind=attachmentKind(file.type)
     const visual=files.filter(f=>['images','pdf'].includes(attachmentKind(f.type))),sounds=files.filter(f=>attachmentKind(f.type)==='audio')
     // Audio becomes 16 kHz WAV here, as on the chat page, then text before the run.
     if(kind==='audio'&&accepts.includes('audio')){
       if(sounds.length>=3){toast('Attach up to three audio files or voice messages.');continue}
       try{file=await audioToWav(file)}catch(e){toast(e.message);continue}
       if(sounds.reduce((n,f)=>n+f.size,0)+file.size>20e6){toast(file.name+' is too long: audio is limited to 20 MB in all, about ten minutes.');continue}
     }
     if(!accepts.includes(kind)){toast(file.name+': this agent accepts text'+(accepts.length?', '+accepts.map(k=>names[k]).join(' and '):' only')+'. Change it in the Chat input block.');continue}
     if(['images','pdf'].includes(kind)&&visual.length>=4){toast('Attach up to four images or PDF files.');continue}
     if(['images','pdf'].includes(kind)&&visual.reduce((n,f)=>n+f.size,0)+file.size>10e6){toast(file.name+' is too large: images and PDF files are limited to 10 MB in all.');continue}
     if(files.length>=10){toast('Attach up to ten files.');break}
     if(files.reduce((n,f)=>n+f.size,0)+file.size>25e6){toast(file.name+' is too large: attached files are limited to 25 MB in all.');continue}
     const data=await new Promise((ok,fail)=>{const r=new FileReader();r.onload=()=>ok(String(r.result).split(',')[1]||'');r.onerror=fail;r.readAsDataURL(file)})
     if(kind==='files'&&!project.nodes.some(n=>n.type==='agent'&&n.toolMode==='Autonomous')&&!readableFile({name:file.name,data})){toast(file.name+' can\'t be read as text. Attach CSV, Excel (.xlsx), Word (.docx), PowerPoint (.pptx), JSON, HTML or other text files.');continue}
     const at=files.findIndex(f=>f.name===file.name)
     at<0?files.push({name:file.name,size:file.size,type:file.type,data}):files.splice(at,1,{name:file.name,size:file.size,type:file.type,data})
   }
   show()
 }
 $('dataInput').onchange=async e=>{await add(e.target.files);e.target.value=''}
 // A voice message from the microphone, until pressed again (ten minutes at most).
 if($('recordVoice')){
   let recorder=null
   $('recordVoice').onclick=async()=>{
     const b=$('recordVoice')
     if(recorder)return recorder.stop()
     if(busy)return
     let stream
     try{stream=await navigator.mediaDevices.getUserMedia({audio:true})}catch{return toast('Allow the microphone in your browser to record a voice message.')}
     const chunks=[],began=Date.now()
     recorder=new MediaRecorder(stream)
     recorder.ondataavailable=e=>{if(e.data.size)chunks.push(e.data)}
     recorder.onstop=async()=>{
       clearInterval(tick);stream.getTracks().forEach(t=>t.stop())
       const type=(recorder.mimeType||'audio/webm').split(';')[0];recorder=null
       b.classList.remove('recording');b.innerHTML=icon('Mic',16);b.title='Record a voice message'
       const stamp=new Date().toTimeString().slice(0,8).replace(/:/g,'')
       await add([new File(chunks,'Voice message '+stamp+'.webm',{type})])
     }
     recorder.start();b.classList.add('recording');b.title='Stop recording'
     const show=()=>{const s=Math.floor((Date.now()-began)/1000);b.innerHTML=icon('Square',14)+'<span>'+Math.floor(s/60)+':'+String(s%60).padStart(2,'0')+'</span>';if(s>=600&&recorder)recorder.stop()}
     show();const tick=setInterval(show,500)
   }
 }
 $('query').addEventListener('paste',e=>{
   const pasted=pastedImages(e.clipboardData)
   if(!pasted.length)return
   e.preventDefault()
   if(!busy)add(pasted)
 })
}
// An autonomous agent works on the Studio server. Its steps stream in as they happen; the answer comes at the end.
async function requestAutonomous(n,payload,signal,{activity=()=>{},spend,counts,updateCounts=()=>{},run,testing=false,toolCall,thinking=()=>{},plan,changes}){
 const model=modelFor(n),request={provider:provider(model),model:modelId(model)}
 // Skills saved in My blocks and read-only tools from My tools are available too, besides what is attached.
 const skills=[...payload.skills]
 for(const b of workspace.blocks||[])if(b.type==='skill'&&b.value==='Markdown instructions'&&b.guide?.trim()&&!skills.some(s=>s.name===b.name)&&skills.length<20)skills.push({name:b.name,description:b.description||'',guide:b.guide})
 const blocks=[...payload.blocks]
 for(const m of myTools().filter(m=>m.effects==='read'))if(!blocks.some(t=>t.plugin?.id===m.id)&&blocks.length<40)blocks.push({type:'tool',value:'Plugin',name:m.name,plugin:structuredClone(m)})
 const key=testing?'':recoveryKey(n),resume=key?resumeRequests.get($('send')):undefined
 if(key){resumeRequests.delete($('send'));$('compose')?.querySelector('.recoverTask')?.remove()}
 const response=await fetch('/agent',{method:'POST',headers:studioHeaders(),signal,body:JSON.stringify({...request,...(resume?{resume}:{}),zone:Intl.DateTimeFormat().resolvedOptions().timeZone,key:keys.get(request.provider),serviceKeys:{Tavily:keys.get('Tavily')},task:payload.task,history:payload.history,extensions:payload.extensions,hasRules:payload.hasRules,instructions:payload.instructions,
   skills,blocks,documents:payload.documents,images:payload.images,files:testing?undefined:(chatData.get(graph.id)||[]).filter(f=>attachmentKind(f.type)!=='audio').map(f=>({name:f.name,data:f.data})),toolLimit:payload.toolLimit,approvals:payload.approvals,approvalRules:payload.approvalRules,planFirst:payload.planFirst,...(payload.helper?{helper:{...payload.helper,key:keys.get(payload.helper.provider)}}:{}),limit:payload.limit,temperature:payload.temperature,...(payload.share===false?{share:false}:{}),...(payload.draw?{draw:payload.draw,imageKey:keys.get(payload.draw.engine)}:{}),...(payload.film?{film:payload.film,filmKey:keys.get(payload.film.engine)}:{}),...(payload.steps?{turns:payload.steps}:{}),code:payload.code})})
 if(!(response.headers.get('content-type')||'').includes('ndjson')){
   const data=await response.json().catch(()=>({error:'Start the latest Studio server and reload.'}))
   throw Error(data.error)
 }
 const say=text=>activity(n,text)
 if(!testing)startActivity(n)
 const names={spawn_agent:'Delegating',install_package:'Installing package',update_plan:'Planning',web_search:'Searching',fetch_url:'Opening',browser_open:'Opening in the browser',browser_view:'Reading the page',browser_click:'Clicking',browser_type:'Typing',browser_back:'Going back',browser_screenshot:'Looking at the page',run_python:'Running code',run_shell:'Running a command',shell_output:'Checking a command',shell_stop:'Stopping a command',read_pdf:'Reading a PDF',view_image:'Looking at an image',list_files:'Listing files',read_file:'Reading',write_file:'Writing',share_file:'Sharing',generate_image:'Creating an image',find_tools:'Finding tools',call_tool:'Using',load_skill:'Loading skill',propose_skill:'Proposing a skill'}
 const reader=response.body.pipeThrough(new TextDecoderStream()).getReader()
 let buffer='',final,workspaceId=''
 const calls=new Map(),jobs=new Map()
 let shell=null,browserAsk=null,questionAsk=null
 // A step like one allowed for this chat is allowed at once; the rest wait for Allow or Deny.
 const approvalFor=e=>{
   const key=createWorkflow.approvalKey(e),auto=!!key&&allowedHere().has(key)
   if(auto)fetch('/agent',{method:'POST',headers:studioHeaders(),body:JSON.stringify({action:'approve',id:e.id,allow:true})}).catch(()=>{})
   return {id:e.id,status:auto?'allowed':'waiting',key,...(auto?{auto:true}:{})}
 }
 for(;;){
   const {done,value}=await reader.read()
   if(done)break
   buffer+=value
   const lines=buffer.split('\n');buffer=lines.pop()
   for(const line of lines.filter(l=>l.trim())){
     const part=JSON.parse(line),e=part.event
     if(!e){final=part;continue}
     if(!testing)activityEvent(n,e)
     // While the model writes, the chat shows Thinking with the tokens so far; anything it then does ends that line.
     if(e.type==='thinking'){thinking(e.tokens);continue}
     // Until it finishes, the task counts as stopped, so a crash or a lost connection can continue too.
     if(e.type==='workspace'){workspaceId=e.id;continue}
     if(e.type==='checkpoint'){if(e.id===workspaceId)rememberCheckpoint(key,e.id,model);continue}
     if(['tool','result','note','plan','file','specialist'].includes(e.type))thinking(null)
     // The run's id: messages the person writes while it works are added to this task.
     if(e.type==='run'){if(!testing){steering={run:e.id,say};sendLabel()}continue}
     if(e.type==='steer'){say('The agent read your message');continue}
     if(e.type==='approval'){
       // A browser step that commits to something: shown as its own block with Allow and Deny.
       // The agent's question to the person, with its answers to choose from.
       if(e.shell==='question'||e.shell==='plan'){
         if(e.status==='waiting'){questionAsk={name:'Question',detail:'',status:'running',question:{id:e.id,...(e.shell==='plan'?{text:'Approve this plan before the agent acts outside its workspace?',detail:String(e.command||'')}:{text:String(e.command||'')}),choices:Array.isArray(e.choices)?e.choices.map(String):[],status:'waiting'}};toolCall?.(questionAsk);continue}
       }
       if(questionAsk?.question.id===e.id){questionAsk.question.status='answered';if(e.answer)questionAsk.question.answer=e.answer;questionAsk.status='done';questionAsk=null;toolCall?.(null);continue}
       if((e.shell==='browser'||e.shell==='tool'||e.shell==='computer')&&e.status==='waiting'){
         const kind=e.shell==='tool'?'Action':e.shell==='computer'?'Computer':'Browser'
         browserAsk={name:kind,detail:'',status:'running',code:{lang:kind,text:String(e.command||'')},approval:approvalFor(e)}
         toolCall?.(browserAsk);continue
       }
       if(browserAsk?.approval.id===e.id){browserAsk.approval.status=e.status;browserAsk.status=e.status==='allowed'?'done':'failed';browserAsk=null;toolCall?.(null);continue}
       if(shell&&e.status==='waiting')shell.approval=approvalFor(e)
       else if(shell?.approval?.id===e.id)shell.approval.status=e.status
       toolCall(null);continue
     }
     if(e.type==='background'){
       const item=e.status==='running'?shell:jobs.get(e.job)
       if(item){
         if(e.status==='running'){jobs.set(e.job,item);item.background='running'}
         else{item.background='done';item.exit=e.exit;item.backgroundOutput=String(e.text||'')}
       }
       toolCall(null);continue
     }
     if(e.type==='model'){run.modelStarted();counts.models++;updateCounts();thinking(0)}
     else if(e.type==='usage'){spend.add(request,usageTokens(e.usage)||{input:0,output:0});updateCounts()}
     else if(e.type==='tool'){
       run.lookupStarted()
       const i=e.input||{},detail=i.role||i.package||i.source||i.query||i.url||i.path||i.prompt||(e.name==='browser_type'?i.text:'')||i.name||(e.name==='run_python'?String(i.code||'').split('\n').find(l=>l.trim()&&!/^\s*(#|import |from )/.test(l))?.trim():'')||''
       if(toolCall){
         // The agent's name only helps when the workflow has several agents.
         const item={name:(graph.nodes.filter(x=>x.type==='agent').length>1?n.name+' · ':'')+(names[e.name]||e.name),detail,input:e.input,branch:e.branch||'',status:'running',
           ...(e.name==='run_shell'?{code:{lang:i.shell==='bash'?'Bash':'PowerShell',text:String(i.command||'')}}:e.name==='run_python'&&!i.from?{code:{lang:'Python',text:String(i.code||'')||'Run '+String(i.path||'')}}:{})},key=e.name+'|'+(e.branch||'')
         if(e.name==='run_shell')shell=item
         if(!calls.has(key))calls.set(key,[])
         calls.get(key).push(item);toolCall(item)
       }else say((e.branch?e.branch+' / ':'')+(names[e.name]||e.name)+(detail?' · '+String(detail).slice(0,90):''))
     }
     else if(e.type==='result'&&toolCall&&calls.get(e.name+'|'+(e.branch||''))?.length){
       const item=calls.get(e.name+'|'+(e.branch||'')).shift()
       item.status=e.error?'failed':'done';item.result=String(e.text||'');toolCall(null)
     }
     else if(e.type==='result'&&e.error)say('Problem · '+e.text.split('\n').find(l=>l.trim()&&!/^(Failed|Errors:)/.test(l))?.slice(0,120))
     else if(e.type==='plan'&&plan&&!e.branch)plan(e.steps)
     else if(e.type==='changes'&&changes&&!e.branch)changes(e.files)
     else if(e.type==='changes')continue
     else if(e.type==='plan')say('Plan · '+e.steps.map(s=>(s.status==='done'?'✓ ':s.status==='in_progress'?'→ ':'')+s.title).join(' · ').slice(0,300))
     else if(e.type==='specialist')say(e.name+' '+({Started:'started',Completed:'completed',Limited:'reached its limit'}[e.status]||'failed')+' · '+e.detail.slice(0,100))
     else if(e.type==='note')say(e.text.slice(0,160))
     else if(e.type==='file')activity(n,'Shared · '+e.file.name,e.branch?undefined:e.file.url)
   }
 }
 thinking(null)
 if(workspaceId&&final&&!final.error&&!final.stopped)rememberCheckpoint(key)
 if(!final||final.error)throw Error(final?.error||'The agent stopped early. Try again.')
 // Steps that failed and never worked, as Studio saw them, whatever the answer says.
 for(const f of final.failed||[])say('Not done · '+f.tool.replace(/_/g,' ')+' · '+f.error)
 if(final.stopped)say(final.stopped==='repeats'?'Stopped · the agent repeated the same steps without progress':'Stopped at the '+(final.stopped==='time'?'time':'step')+' limit')
 if(!testing)for(const skill of final.proposals||[])offerSkill(n,skill)
 return final
}
// What an autonomous agent uses while it works appears on the canvas below it, one card per kind of step.
// The cards are not workflow blocks: they are never saved, deployed or undone. They stay after the run so people
// can look back, and clear when the next run starts.
let liveRun=null
const activityKinds={
 web_search:['search','Web search','Search'],fetch_url:['pages','Web pages','ArrowUpRight'],run_python:['code','Python code','SquareTerminal'],run_shell:['shell','Commands','SquareTerminal'],browser_open:['browser','Browser','MousePointer2'],browser_view:['browser','Browser','MousePointer2'],browser_click:['browser','Browser','MousePointer2'],browser_type:['browser','Browser','MousePointer2'],browser_back:['browser','Browser','MousePointer2'],browser_screenshot:['browser','Browser','MousePointer2'],...Object.fromEntries(['screenshot','click','type','key','scroll','drag','move'].map(a=>['computer_'+a,['computer','Computer','Hand']])),
 install_package:['packages','Python packages','Layers'],load_skill:['skills','Skills','BookOpen'],
 spawn_agent:['specialists','Specialists','UserRound'],generate_image:['images','Images','Image'],list_files:['files','Files','Files'],read_file:['files','Files','Files'],write_file:['files','Files','Files'],share_file:['files','Files','Files'],
 edit_file:['files','Files','Files'],search_files:['files','Files','Files'],shell_output:['shell','Commands','SquareTerminal'],shell_stop:['shell','Commands','SquareTerminal'],read_pdf:['files','Files','Files'],view_image:['files','Files','Files']
}
// What an autonomous agent may use, from its settings: each shows on the canvas below it, faded until used.
function capabilityCards(n){
 const ext=n.extensions||{},card=(key,title,glyph)=>({key,title,glyph,steps:[],idle:true})
 return [
   ...(ext.web===false?[]:[card('search','Web search','Search'),card('pages','Web pages','ArrowUpRight')]),
   ...(n.code===false?[]:[card('code','Python code','SquareTerminal')]),
   ...(ext.shell===true?[card('shell','Commands','SquareTerminal')]:[]),
   ...(ext.browser===true?[card('browser','Browser','MousePointer2')]:[]),
   ...(ext.computer===true?[card('computer','Computer','Hand')]:[]),
   ...(ext.packages&&n.code!==false?[card('packages','Python packages','Layers')]:[]),
   ...(+ext.specialists?[card('specialists','Specialists','UserRound')]:[]),
   card('files','Files','Files')
 ]
}
function startActivity(n){
 liveRun={project:graph,agent:n.id,cards:new Map(),pending:new Map()}
 closeActivityDetail();drawActivity()
}
function clearActivity(){liveRun=null;closeActivityDetail();drawActivity()}
function activityEvent(n,e){
 if(!liveRun||liveRun.project!==graph||liveRun.agent!==n.id)return
 const i=e.input||{}
 // Each specialist the agent starts gets its own card: its role, what it does as it works, and its report.
 if(e.type==='specialist'){
   const key='agent:'+e.name,[role,...rest]=String(e.detail||'').split(' - ')
   const added=!liveRun.cards.has(key)
   const card=liveRun.cards.get(key)||{key,title:role||e.name,glyph:'UserRound',steps:[],specialist:e.name}
   card.status=e.status
   if(e.status==='Started')card.task=rest.join(' - ');else card.report=rest.join(' - ')
   liveRun.cards.set(key,card);drawActivity()
   if(added&&!manualView)fit()
   return
 }
 if(e.type==='tool'){
   if(['update_plan','find_tools','propose_skill'].includes(e.name))return
   // A specialist's own steps go on its card.
   const owner=e.branch&&e.name!=='spawn_agent'&&liveRun.cards.get('agent:'+String(e.branch).split('/')[0])
   const [key,title,glyph]=owner?[owner.key,owner.title,owner.glyph]:activityKinds[e.name]||(e.name==='call_tool'?['tool:'+String(i.name||'Tool'),String(i.name||'Studio tool'),'Wrench']:['other:'+e.name,e.name.replace(/_/g,' '),'Wrench'])
   const added=!liveRun.cards.has(key)
   const card=liveRun.cards.get(key)||{key,title,glyph,steps:[]}
   liveRun.cards.set(key,card)
   const label=e.name==='run_python'?String(i.code||''):e.name==='run_shell'?String(i.command||''):e.name==='shell_output'?'Check background job '+i.job:e.name==='shell_stop'?'Stop background job '+i.job:e.name==='call_tool'?JSON.stringify(i.input??i.inputs??i.arguments??{}):String(i.query||i.url||i.package||i.role||i.task||i.prompt||i.name||i.source||i.path||'')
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
// Cards under each autonomous agent: what it may use, filled in with what it used in the current or last run.
function activityBoxes(){
 return graph.nodes.filter(a=>a.type==='agent'&&a.toolMode==='Autonomous'&&!concealed(a)).flatMap(a=>{
   const used=liveRun&&liveRun.project===graph&&liveRun.agent===a.id?liveRun.cards:new Map()
   const cards=capabilityCards(a).map(c=>used.get(c.key)||c)
   for(const [key,c] of used)if(!cards.some(x=>x.key===key))cards.push(c)
   const near=graph.nodes.filter(m=>m!==a&&!concealed(m)&&Math.abs(m.x+width(m)/2-(a.x+width(a)/2))<520&&m.y>=a.y)
   const top=Math.max(a.y+height(a),...near.map(m=>m.y+height(m)))+70
   const center=a.x+width(a)/2
   return cards.map((card,i)=>({card,agent:a,i,x:center-100+((i%3)-1)*224,y:top+Math.floor(i/3)*118,w:200,h:86}))
 })
}
function drawActivity(){
 const layer=$('activityNodes'),lines=$('activityLines')
 if(!layer)return
 const boxes=activityBoxes()
 layer.innerHTML=boxes.map(({card,x,y,w},i)=>{
   if(card.idle)return '<button class="liveNode idle" data-card="'+i+'" style="left:'+x+'px;top:'+y+'px;width:'+w+'px" title="Change what this agent can use">'+
     '<span class="liveTop">'+icon(card.glyph,17)+'<b>'+esc(card.title)+'</b></span><small>'+(card.key==='code'&&agentSupport.code===false?'Not installed':card.key==='browser'&&agentSupport.browser===false?'Browser not found':'Available')+'</small></button>'
   if(card.specialist){
     const working=card.status==='Started',last=card.steps.at(-1)
     const summary=working?(last?(last.label.split('\n').find(l=>l.trim())||'').slice(0,80):'Starting…'):(card.status==='Completed'?'Done':card.status==='Limited'?'Stopped at its limit':'Problem')+' · '+card.steps.length+' step'+(card.steps.length===1?'':'s')
     return '<button class="liveNode specialist'+(working?' running':'')+(card.status==='Failed'?' failed':'')+'" data-card="'+i+'" style="left:'+x+'px;top:'+y+'px;width:'+w+'px" title="Show what this specialist did">'+
       '<span class="liveTop">'+icon(card.glyph,17)+'<b>'+esc(card.title)+'</b></span><small>'+esc(summary)+'</small></button>'
   }
   const failed=card.steps.filter(s=>s.status==='failed').length,count=card.steps.length
   const last=card.steps.at(-1)
   const summary=card.key==='code'?count+(count===1?' run':' runs')+(failed?' · '+failed+' fixed or failed':''):card.key==='files'&&card.shared?.length?'Shared '+card.shared.join(', '):
     (last.label.split('\n').find(l=>l.trim())||'').slice(0,80)
   return '<button class="liveNode '+(liveRun.active===card.key?'running':'')+(failed&&failed===count?' failed':'')+'" data-card="'+i+'" style="left:'+x+'px;top:'+y+'px;width:'+w+'px" title="Show what the assistant did">'+
     '<span class="liveTop">'+icon(card.glyph,17)+'<b>'+esc(card.title)+'</b>'+(count>1?'<i>'+count+'</i>':'')+'</span><small>'+esc(summary)+'</small></button>'
 }).join('')
 // The first row links to the agent; later rows hang below the card above them.
 const line=(a,b)=>{const dy=(b.y-a.y)*.5;return '<path d="M'+a.x+' '+a.y+' C'+a.x+' '+(a.y+dy)+' '+b.x+' '+(b.y-dy)+' '+b.x+' '+b.y+'" fill="none" stroke="#9aa9c2" stroke-width="1.6" stroke-dasharray="4 4"/>'}
 lines.innerHTML=boxes.map((b,k)=>{const a=b.agent,above=boxes[k-3]
   return line(b.i<3?{x:a.x+width(a)/2,y:a.y+height(a)}:{x:above.x+b.w/2,y:above.y+above.h},{x:b.x+b.w/2,y:b.y})}).join('')
 // A used card shows what the agent did; an unused one opens the agent's settings.
 layer.querySelectorAll('.liveNode').forEach(b=>b.onclick=()=>{
   if(lastPanMoved)return
   const box=boxes[+b.dataset.card]
   if(box.card.idle){if(!busy)extensionDialog(box.agent);return}
   activityDetail(box.card,b)
 })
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
   (card.specialist?'<p class="hint">A temporary specialist the agent started for part of the task. Not part of the saved workflow.</p>'+(card.task?'<p><b>Task</b><br>'+esc(card.task.slice(0,1000))+'</p>':''):
   '<p class="hint">Added by the assistant during the run. Not part of the saved workflow.</p>')+'<ol class="liveSteps">'+card.steps.map(s=>
   '<li class="'+s.status+'"><small>'+(s.branch?esc(s.branch)+' · ':'')+status[s.status]+'</small>'+
   (s.tool==='run_python'?'<pre>'+esc(s.label.slice(0,6000))+'</pre>':'<b>'+esc(s.label.slice(0,300))+'</b>')+(s.detail?'<span>'+esc(s.detail.slice(0,400))+'</span>':'')+
   (s.result?'<details><summary>Result</summary><pre>'+esc(s.result)+'</pre></details>':'')+'</li>').join('')+'</ol>'+
   (card.report?'<details open><summary>Report</summary><pre>'+esc(card.report.slice(0,8000))+'</pre></details>':'')+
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
   dialog('Save skill to My blocks',field('skillName','Name',skill.name)+field('skillDescription','When to use it',skill.description)+'<label class="field">Instructions<textarea id="skillGuide" rows="14"></textarea></label><p>Agents follow a saved skill when it fits the task. Remove anything you do not want repeated.</p>','Save skill',()=>{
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
// Searches knowledge by meaning on the Studio server, which runs the embedding and reranking models.
async function searchDocuments(passages,query,signal,details){
 const response=await fetch('/search',{method:'POST',headers:studioHeaders(),body:JSON.stringify({passages,query,...(details?{details:true}:{})}),signal})
 const data=await response.json()
 if(!response.ok)throw Error(data.error)
 return data.matches
}
// Trying a workflow in Studio never sends anything; only a published agent does.
const noAction=async()=>({answer:createWorkflow.notSent})
// SQL tools run on the Studio server, which holds each database's connection string.
async function requestDatabase(request,input,signal){
 const response=await fetch('/database',{method:'POST',headers:studioHeaders(),body:JSON.stringify({request,input}),signal})
 const data=await response.json().catch(()=>({error:'Start the latest Studio server and reload.'}))
 if(!response.ok)throw Error(data.error)
 return data
}
async function requestConnector(request,input,signal){
 const response=await fetch('/connector',{method:'POST',headers:studioHeaders(),body:JSON.stringify({request,input}),signal})
 const data=await response.json().catch(()=>({error:'Start the latest Studio server and reload.'}))
 if(!response.ok)throw Error(data.error)
 return data
}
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
 const m={input:0,output:0,cached:0,usd:0,unpriced:0}
 m.add=(request,usage)=>{
   if(['On device','Local'].includes(request.provider))return
   if(!usage){m.unpriced++;return}
   m.input+=usage.input;m.output+=usage.output;m.cached+=usage.cached||0
   const cost=usageCost(request.provider,request.model,usage,workspace.prices)
   if(cost==null)m.unpriced++;else m.usd+=cost
 }
 return m
}
function costLabel(m){
 if(!m||!m.input&&!m.output&&!m.unpriced)return ''
 const usd=m.usd?'$'+(m.usd<0.01?m.usd.toFixed(4):m.usd.toFixed(2)):'$0'
 return (m.unpriced?(m.usd?usd+' + ':'')+'no price for '+m.unpriced+' call'+(m.unpriced===1?'':'s'):'≈ '+usd)+' · '+(m.input+m.output).toLocaleString()+' tokens'+(m.cached?' · '+Math.round(m.cached/m.input*100)+'% of input cached':'')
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
   const modal=$('modal'),shown=review.action?review.draft:answerWords(review.draft)
   dialog(review.action?'Confirm before sending':'Review before continuing','<p>'+esc(review.prompt)+'</p>'+(review.action?'<p class="hint">This is a test, so nothing is sent. The published agent sends the message when the person chooses Send.</p>':'')+'<label class="field">'+(review.action?'Message':'Draft')+'<small>Edit it if needed.</small><textarea id="draft" rows="9" maxlength="250000">'+esc(shown)+'</textarea></label><p id="draftError" role="alert"></p>',review.action?'Continue':'Approve and continue',()=>{
     const text=$('draft').value.trim()
     if(!text){$('draftError').textContent='Enter a draft or decline.';return false}
     // Approved unchanged, a draft goes on as the agent wrote it, not in the words shown here.
     finish({approved:true,text:text===shown.trim()?review.draft:text})
   })
   $('cancel').textContent=review.action?'Stop':'Decline and stop'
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
 $('undoExample')?.remove()
 let failedNode,failedRequest=false
 busy=true;controller=new AbortController()
 // The tool and skill choices made in the Test panel, as a person's choices on the chat page.
 const mine=chatChoices.get(graph.id)
 const workflow=createWorkflow(createWorkflow.withChoices(project,mine&&{off:mine.off,skills:mine.skills.filter(s=>!s.off).map(({name,guide})=>({name,guide}))}))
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
 $('query').value='';$('query').dispatchEvent(new Event('input'));$('send').textContent='Stop';log.push(['msg user',q||'Voice message']);{const named=(chatData.get(graph.id)||[]).filter(f=>attachmentKind(f.type)!=='audio').map(f=>f.name);if(named.length)log.push(['small','Attached: '+named.join(', ')])}if(trace)log.push(['steps',trace]);renderChat(log);draw()
 $('panel').querySelectorAll('.panelTabs button,#testScope,#keyFree,#editDesk,#controlResearch,#otherResearch,#writer,#reviewInputs').forEach(b=>b.disabled=true)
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
 const activity=(n,detail,url)=>{if(trace){trace.feed.push({line:{name:n.name,text:detail,...(url?{url}:{})}});refreshActivity()}}
 const toolCall=item=>{if(trace&&item)trace.feed.push({tool:item});refreshActivity()}
 const thinking=tokens=>{if(trace){trace.thinking=tokens;refreshActivity()}}
 const plan=steps=>{if(trace){trace.plan=steps;refreshActivity()}}
 const changes=files=>{if(trace){trace.feed.push({changes:files});refreshActivity()}}
 const running=new Set()
 let declined=false
 const askOnline=permission&&confirmToolUse(permission.names,signal)
 const hooks={
   draft:true,
   async beforeTool(tool){
     if(askOnline&&permission.online.some(t=>t.id===tool.id)&&!await askOnline(tool)){
       declined=!signal.aborted
       controller.abort()
       signal.throwIfAborted()
     }
   },
   originalQuestion:q,reusePapers:reuse,planSearches:!reuse&&!!$('planSearches')?.checked,
   signal,gate,activity,script:runScript,mcp:requestMcp,http:requestHttp,database:requestDatabase,connector:requestConnector,builtin:requestBuiltin,action:noAction,searchDocuments,record:!!trace,
   facts:savedFacts(project),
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
     return generateAnswer(request,event,signal,true,spend).finally(updateCounts)
   },
   lookupStarted(){counts.tools++;updateCounts()},
   // A tool that changes something waits for Allow or Deny in the run's activity.
   approve(n,request,stop){
     const id='page'+Math.random().toString(36).slice(2)
     if(!trace)return Promise.resolve(confirm('Allow this action?\n\n'+String(request.command||'').slice(0,600)))
     const key=createWorkflow.approvalKey(request)
     if(key&&allowedHere().has(key)){toolCall({name:n.name,detail:'',status:'done',code:{lang:'Action',text:String(request.command||'')},approval:{id,status:'allowed',key,auto:true}});return Promise.resolve(true)}
     const item={name:n.name,detail:'',status:'running',code:{lang:'Action',text:String(request.command||'')},approval:{id,status:'waiting',key}}
     toolCall(item)
     return new Promise(resolve=>{
       const done=allow=>{item.approval.status=allow?'allowed':'denied';item.status=allow?'done':'failed';refreshActivity();resolve(allow)}
       pageAsks.set(id,done)
       ;(stop||signal).addEventListener('abort',()=>{if(pageAsks.delete(id))done(false)},{once:true})
     })
   },
   async autonomous(n,payload,event,run){
     await gate()
     return requestAutonomous(n,payload,signal,{activity,spend,counts,updateCounts,run,toolCall,thinking,plan,changes})
   },
   afterStage:(level,results,paths)=>$('debugMode').checked?inspectStage(level,results,paths,signal):undefined,
   delay:()=>new Promise(resolve=>setTimeout(resolve,260)),
   begin(n,event,active,sources,job){
     if(job){counts.tasks++;updateCounts()}
     if(job)$('n'+n.id)?.classList.remove('skipped','done')
     if(job)activity(n,'Round '+job.round+' · '+job.task.slice(0,100))
     if(event&&trace){event.nodeType=n.type;trace.steps.push(event);trace.feed.push({step:trace.steps.length-1});refreshActivity()}
     if(!active)return
     running.add(n.name)
     // The activity list's heading already says what runs.
     if(!trace)$('progress').textContent='Running '+[...running].join(' + ')+'…'
     $('n'+n.id)?.classList.add('active')
     document.querySelectorAll('.wire').forEach(line=>{
       const [a,b]=graph.edges[+line.dataset.edge]
       if(b===n.id&&sources.some(m=>m.id===a))line.classList.add('flowing')
     })
   },
   finish(n,status){
     if(status==='Failed')failedNode??=n.id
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
 let heardVoice=false,spoken=null
 try{
   const images=chatImages(graph.id)
   if(images.length)hooks.images=images
   // Audio becomes text first, as in every deployment; the chat shows what was heard.
   const audio=(chatData.get(graph.id)||[]).filter(f=>attachmentKind(f.type)==='audio')
   let message=q
   if(audio.length){
     $('progress').textContent='Transcribing audio…'
     const response=await fetch('/transcribe',{method:'POST',headers:studioHeaders(),signal,body:JSON.stringify({audio:audio.map(({name,type,data})=>({name,type,data})),transcribe:transcriber(project),key:keys.get('OpenAI')})})
     const data=await response.json().catch(()=>({error:'Start the latest Studio server and reload.'}))
     if(!response.ok)throw Error(data.error)
     const files=chatData.get(graph.id);for(const a of audio)files.splice(files.indexOf(a),1)
     files.refresh?.()
     // What was heard goes right under the message.
     log.splice(log.findLastIndex(l=>l[0]==='msg user')+1,0,...data.heard.map(h=>['small','Heard: “'+h.text+'”']))
     renderChat(log)
     message=withTranscripts(q,data.heard)
     heardVoice=true
     if(trace)trace.question=message
   }
   // Files such as CSV or Excel reach agents that don't work autonomously as text, as in every deployment.
   const dataFiles=(chatData.get(graph.id)||[]).filter(f=>attachmentKind(f.type)==='files')
   if(dataFiles.length&&!project.nodes.some(n=>n.type==='agent'&&n.toolMode==='Autonomous')){
     const read=[]
     for(const f of dataFiles)read.push({name:f.name,text:await attachedFileText(f)})
     message=withFileText(message,read)
     if(trace)trace.question=message
   }
   const iterator=workflow.execute(message,memory,hooks)
   let result=await iterator.next()
   while(!result.done){
     await gate();signal.throwIfAborted()
     $('progress').textContent='Waiting for review…'
     const decision=await reviewDraft(result.value,signal)
     signal.throwIfAborted()
     result=await iterator.next(decision)
   }
   log.push(['small',''],['msg',result.value.answer])
   // Sent files leave the message box, as on the deployed chat page; a failed run keeps them for another try.
   {const sent=chatData.get(graph.id);if(sent){sent.length=0;sent.refresh?.()}}
   spoken=result.value.answer
   if(result.value.answer!=='Declined. The workflow stopped.'&&project.nodes.some(n=>n.behavior==='Report'))reportText=result.value.answer
   if(cache&&!reuse&&collected.size&&reportText){
     cache.clear()
     for(const [focus,result] of collected)cache.set(focus,result)
     $('reuseLabel').hidden=false
   }
   if(project===graph){historyTurns=result.value.memory;deviceMemory(project,historyTurns,true)}
   if(result.value.facts){saveFacts(project,result.value.facts);const m=graph.nodes.find(n=>n.type==='memory'&&n.facts);if(project===graph&&m&&$('factsList'))showFacts(m)}
   for(const [key,pairs] of result.value.memory)memory.set(key,pairs)
 }catch(e){
   failedRequest=!signal.aborted&&!declined
   if(e.nodeId)failedNode=e.nodeId
   if(declined||!signal.aborted){$('query').value=q;$('query').dispatchEvent(new Event('input'))}
   log.push(['msg',declined?'Online tools declined. Your message is ready to edit.':signal.aborted?'Stopped.':e.message])
 }
 finally{
   if(cache)$('reusePapers').disabled=false
   if($('planSearches'))$('planSearches').disabled=!!reuse
   // The activity block folds to a summary in the chat; skill offers stay open below it.
   pause.hidden=true
   if(trace){trace.counts={...counts,cost:costLabel(spend)};trace.finished=new Date().toISOString()}
   busy=false;steering=null;$('panel').querySelectorAll('.panelTabs button,#testScope,#keyFree,#editDesk,#controlResearch,#otherResearch,#writer,#reviewInputs').forEach(b=>b.disabled=false);$('debugMode').disabled=false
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
   if(failedRequest&&!$('panel').classList.contains('researchDesk')){
     const bad=node(failedNode)
     const help=document.createElement('div')
     help.className='runRepair'
     help.innerHTML='<small>Check any actions that already ran before sending again.</small>'
     const fix=document.createElement('button')
     fix.className='outline';fix.textContent=bad?'Edit '+bad.name:'Check workflow'
     fix.onclick=()=>{
       if(!bad)return checkWorkflow()
       if(folded(bad))expandGroup(folded(bad).first)
       closeRun();show(bad.id);fit()
     }
     help.append(fix)
     $('chat').append(help)
     $('chat').scrollTop=$('chat').scrollHeight
   }
   offerRecovery()
   // A voice message gets a spoken answer when the Chat output reads answers aloud, as in the deployed chat page.
   if(heardVoice&&spoken&&speechSettings(graph)?.auto){const say=[...$('chat').querySelectorAll('button[data-speak]')].at(-1);if(say)readAloud(spoken,say)}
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
   if(!w.children(n).length){
     const candidates=byType('agent').filter(a=>n.value==='Markdown instructions'?a.behavior!=='Supervisor':['tool','skill','knowledge'].includes(n.type)||!attached(a.id).some(m=>m.type===n.type))
     if(candidates.length===1){
       const target=candidates[0]
       issue('Connect '+n.name+' to '+target.name,'This resource is unused. Click to connect it. Undo is available.',()=>{connect(n.id,target.id);fit()})
     }else issue(n.name+' is unused','Open settings to choose an agent for this resource.',()=>reveal(n))
   }
   else if(n.type==='skill'&&n.value==='Markdown instructions'&&!n.guide?.trim())issue(n.name+' needs instructions','Write instructions or import a skill file.',()=>{reveal(n);$('settings').querySelector('[data-key=guide]')?.focus()})
   else if(n.type==='skill'&&n.value==='Markdown instructions'){
     for(const a of w.children(n)){
       if(a.behavior==='Supervisor')issue(n.name+' needs a writing agent','Open the supervisor and disconnect this skill before attaching it to a writer.',()=>reveal(a))
       else if(modelFor(a)===models[0])issue('Choose a model for '+a.name,'Written skills need an AI model to follow the instructions.',()=>{reveal(a);modelLibrary(a)})
     }
   }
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
// Bind the check to this composer. Switching projects reuses the panel element.
async function connectNotice(p,agents,again){
 const compose=$('compose'),send=$('send'),chat=session()
 const current=()=>compose?.isConnected&&send?.isConnected
 const target=agents.find(n=>cloudModel(modelFor(n))&&!modelConnected(modelFor(n)))
 let missing=target,text,setting=null
 if(target){
   text=target.name+' needs a connection to '+providerName(provider(modelFor(target)))+'.'
 }else{
   const devices=agents.filter(n=>provider(modelFor(n))==='On device')
   if(devices.length){
     try{
       const res=await fetch('/device',{method:'POST',headers:studioHeaders(),body:JSON.stringify({action:'status'}),signal:AbortSignal.timeout(10000)})
       const data=await res.json()
       if(!res.ok||!Array.isArray(data.models))throw Error()
       missing=devices.find(n=>!data.models.some(m=>m.id===modelId(modelFor(n))&&m.installed))
       if(missing)text=modelId(modelFor(missing)).split('/').pop()+' is not installed.'
       if(missing&&data.job&&data.id===modelId(modelFor(missing)))setting=data
     }catch{
       missing=devices[0]
       text='Could not check the local model. Reopen model settings to check the connection or choose another model.'
     }
   }
 }
 if(!current())return
 if(missing){
   const box=document.createElement('div')
   box.className='section connectNotice';box.setAttribute('role','status')
   box.textContent=text
   p.querySelector('.section').after(box)
   send.textContent='Set up model'
   // While its model downloads, the panel shows how far it is, and offers Send as soon as the model is ready.
   if(setting){
     box.innerHTML='<p role="status"></p><progress aria-label="Setup progress"></progress>'
     send.textContent='Show setup'
     const wanted=setting.id
     const draw=data=>{
       box.querySelector('p').textContent=setupProgress(data)
       const bar=box.querySelector('progress')
       if(data.total>0){bar.max=data.total;bar.value=Number(data.done)||0}else bar.removeAttribute('value')
     }
     draw(setting)
     const changed=e=>{
       if(!current())return removeEventListener('devicesetup',changed)
       const data=e.detail
       if(data.job&&data.id===wanted)return draw(data)
       removeEventListener('devicesetup',changed)
       if(data.phase!=='Failed'){if(!$('modal').open)again();return}
       box.textContent=data.error||'Setup failed. Retry above or choose another model.'
       send.textContent='Set up model'
     }
     addEventListener('devicesetup',changed)
     watchSetup()
   }
   const setup=()=>{
     if(busy||!current()||$('modal').open)return
     setupModel(node(missing.id)||missing,again)
   }
   const cases=$('testCasesBox')
   if(cases){
     const notice=document.createElement('div')
     notice.className='section connectNotice'
     notice.textContent=setting?'Setup is running. You can close this window and return later.':text
     const button=document.createElement('button')
     button.className='outline full';button.textContent=setting?'Show setup':'Set up model';button.onclick=setup
     notice.append(button);cases.prepend(notice)
   }
   return setup
 }
 if(!agents.some(a=>a.toolMode==='Autonomous'&&a.code!==false))return
 try{
   const state=await sandboxRequest('status')
   if(!current())return
   agentSupport=state
   drawActivity()
   if(state.code||!state.supported||chat.withoutPython)return
   const box=document.createElement('div')
   box.className='section connectNotice'
   box.innerHTML='<p role="status">This agent uses Python for calculations, charts and files. Studio installs its own copy once (150 MB) and leaves any Python on this computer alone.</p><button class="outline full">Continue without Python</button>'
   p.querySelector('.section').after(box)
   const label=send.innerHTML
   send.textContent='Install and send'
   const skip=box.querySelector('button')
   const done=()=>{box.remove();if(current())send.innerHTML=label}
   skip.onclick=()=>{chat.withoutPython=true;done()}
   let installing
   const install=async()=>{
     skip.hidden=true;send.disabled=true
     box.querySelector('p').textContent='Installing Python tools. This takes a minute or so on most connections.'
     try{
       const result=await sandboxRequest('install')
       if(!result.code)throw Error('The sandbox is not ready yet.')
       agentSupport={...agentSupport,...result}
       done();drawActivity()
       return true
     }catch(e){
       box.querySelector('p').textContent=e.message
       skip.hidden=false
       if(current())send.textContent='Retry installing'
       return false
     }finally{installing=null;if(current())send.disabled=false}
   }
   // Asked before a message or a test run goes: true when nothing is left to set up.
   return ()=>!box.isConnected||(installing??=install())
 }catch{} // Chat can still run when Python setup is unavailable.
}
