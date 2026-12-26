const sourceTag=p=>p.trim().match(/^\[([^\]\n]+)\] /)?.[1]
function sourceStatus(s){
 if(s.error)return 'Last sync failed · '+s.error
 if(!s.synced)return 'Not synced yet'
 const mins=Math.round((Date.now()-Date.parse(s.synced))/60000)
 return s.count+(s.count===1?' file':' files')+(s.skipped?' · '+s.skipped+' skipped':'')+' · synced '+(mins<1?'just now':mins<60?mins+' min ago':mins<1440?Math.round(mins/60)+' h ago':new Date(s.synced).toLocaleDateString())
}
function withoutSource(value,labels){
 const old=new Set(labels||[])
 return value.split(/\n\s*\n/).filter(p=>p.trim()&&!old.has(sourceTag(p))).join('\n\n')
}
async function syncSource(n,s,signal){
 const response=await fetch('/sources',{method:'POST',headers:studioHeaders(),signal,body:JSON.stringify(s.kind==='folder'?{action:'folder',path:s.path}:{action:'url',url:s.url,pages:s.pages||1})})
 const data=await response.json().catch(()=>({error:'Restart Studio to use connected sources.'}))
 if(!response.ok)throw Error(data.error||'Could not read this source.')
 const root=s.kind==='folder'?s.path.replace(/[\\/]+$/,'').split(/[\\/]/).pop()+'/':''
 const labels=[],passages=[]
 let failed=0
 for(const f of data.files){
   let text=f.text
   try{if(text===undefined)text=await readNotes(new File([Uint8Array.from(atob(f.data),c=>c.charCodeAt(0))],f.name.split('/').pop()))}
   catch{failed++;continue}
   const label=(root+(f.title&&s.kind!=='folder'?f.title+' · ':'')+f.name).replace(/[\[\]\n]/g,'').slice(0,160)
   const parts=[]
   let heading=''
   for(const p of String(text).split(/\n\s*\n/).map(p=>p.trim()).filter(Boolean)){
     // Headings join the passage below them, so a search finds the section title with its text.
     if(/^#{1,6}\s/.test(p)||p.length<70&&!/[.!?:;,)]$/.test(p)&&!p.includes('\n')){heading+=(heading?' · ':'')+p.replace(/^#+\s*/,'');continue}
     parts.push((heading?heading+'\n':'')+p);heading=''
   }
   if(heading)parts.push(heading)
   if(!parts.length){if(s.files?.includes(label))failed++;continue}
   labels.push(label);passages.push(...parts.map(p=>'['+label+'] '+p))
 }
 const skipped=data.skipped.length+failed
 if(s.files?.length&&skipped)throw Error('Skipped '+skipped+' file(s) or pages. Kept the previous snapshot. Check the source and retry.')
 if(!labels.length)throw Error('No readable passages. Kept existing notes. To clear them, remove this source.')
 const kept=withoutSource(n.value,s.files)
 const value=[kept,...passages].filter(Boolean).join('\n\n')
 if(value.length>500000)throw Error('This source adds '+Math.round(passages.join('').length/1000)+'k characters. A knowledge block holds up to 500k. Choose a smaller folder or fewer pages.')
 return {value,labels,skipped}
}
function renderSources(n){
 const box=$('sourceBox')
 if(!box)return
 const list=n.sources||[],desktop=diskSession&&!teamSession
 // One place to add notes: files from anywhere, and on the desktop a folder or a website that stays in sync.
 box.innerHTML='<div class="field"><span>Add</span><div class="addRow"><button class="outline" id="addFiles" type="button" aria-haspopup="menu">'+icon('FileUp',15)+'Files or folder</button>'+
   (desktop?'<button class="outline" id="showPage" type="button" aria-expanded="false">'+icon('ArrowUpRight',15)+'Web page</button>':'')+
   '</div><small>PDF, Word, Excel, PowerPoint, text, HTML, CSV or images'+(desktop?'. Folders and web pages stay in sync.':'.')+'</small><input id="upload" type="file" multiple hidden accept="'+noteAccept+'"><input id="uploadFolder" type="file" webkitdirectory hidden></div>'+
   (desktop?'<form class="field addForm" id="folderForm" hidden><span class="flex"><input id="srcFolder" aria-label="Folder on this computer" placeholder="C:\\Users\\you\\OneDrive\\Policies" autocomplete="off"><button class="primary" id="addFolder">Add</button></span></form>'+
   '<form class="field addForm" id="pageForm" hidden><span class="flex"><input id="srcUrl" type="url" aria-label="Web page" placeholder="https://docs.example.com/guide/" autocomplete="off"><button class="primary" id="addUrl">Add</button></span><select id="srcPages" aria-label="Pages"><option value="1">This page only</option><option value="10">Up to 10 linked pages under this address</option><option value="25">Up to 25 linked pages</option></select></form>':'')+
   '<p role="status" class="hint" id="srcStatus"></p>'+
   (list.length?list.map((s,i)=>'<div class="sourceRow"><span title="'+esc(s.path||s.url)+'"><b>'+esc(s.kind==='folder'?'Folder · '+s.path.replace(/[\\/]+$/,'').split(/[\\/]/).pop():s.url.replace(/^https?:\/\//,'')+(s.pages>1?' · up to '+s.pages+' pages':''))+'</b><small'+(s.error?' class="danger"':'')+'>'+esc(sourceStatus(s))+'</small></span>'+(desktop?'<button class="outline" data-sync="'+i+'">Sync</button>':'')+'<button class="outline" data-drop="'+i+'" title="Remove this source and its passages" aria-label="Remove source">'+icon('Trash2',15)+'</button></div>').join('')+
   (desktop?'<label class="field">Sync<select id="srcEvery">'+[['manual','When I click Sync'],['daily','Daily while Studio is open'],['hourly','Hourly while Studio is open']].map(([v,l])=>'<option value="'+v+'" '+((n.refresh||'manual')===v?'selected':'')+'>'+l+'</option>').join('')+'</select><small>Deployed agents keep the notes from when you published.</small></label>':''):'')
 const status=$('srcStatus')
 // Files, or a folder: on the desktop the system's folder picker, and the folder then stays in sync; elsewhere the
 // browser reads the folder's documents once. Without a picker the path can be typed.
 const openForm=(form,input)=>{box.querySelectorAll('.addForm').forEach(f=>f.hidden=f.id!==form);$('showPage')?.setAttribute('aria-expanded',String(form==='pageForm'));$(input).focus()}
 async function pickFolder(){
   if(!desktop)return $('uploadFolder').click()
   status.textContent='Choose a folder in the window that opened…'
   try{
     const r=await fetch('/sources',{method:'POST',headers:studioHeaders(),body:JSON.stringify({action:'pick'})}),data=await r.json()
     if(!r.ok)throw Error(data.error)
     status.textContent=''
     if(!data.path)return
     if(list.some(s=>s.path===data.path))return status.textContent='This folder is already connected.'
     run({kind:'folder',path:data.path},true)
   }catch(e){status.textContent=e.message;openForm('folderForm','srcFolder')}
 }
 $('addFiles').onclick=e=>menu(e.currentTarget,[['FileUp','Files…',()=>$('upload').click()],['Folder','Folder…',pickFolder]])
 if($('showPage'))$('showPage').onclick=()=>$('pageForm').hidden?openForm('pageForm','srcUrl'):($('pageForm').hidden=true,$('showPage').setAttribute('aria-expanded','false'))
 box.querySelectorAll('.addForm').forEach(f=>f.onsubmit=e=>e.preventDefault())
 async function run(s,isNew){
   box.querySelectorAll('button').forEach(b=>b.disabled=true)
   status.textContent='Reading '+(s.kind==='folder'?'folder':'website')+'…'
   try{
     const r=await syncSource(n,s)
     if(node(n.id)!==n||(!isNew&&!n.sources?.includes(s)))return
     checkpoint()
     if(isNew)(n.sources||=[]).push(s)
     n.value=r.value;Object.assign(s,{files:r.labels,count:r.labels.length,skipped:r.skipped,synced:new Date().toISOString(),error:undefined})
     toast('Synced '+r.labels.length+(r.labels.length===1?' file':' files')+' into '+(n.name||'Knowledge base')+'.')
     if(selected===n.id)show(n.id);else save()
   }catch(e){
     if(!isNew){s.error=e.message.slice(0,200);save()}
     if(status.isConnected){status.textContent=e.message;box.querySelectorAll('button').forEach(b=>b.disabled=false)}
   }
 }
 box.querySelectorAll('[data-sync]').forEach(b=>b.onclick=()=>run(list[b.dataset.sync]))
 box.querySelectorAll('[data-drop]').forEach(b=>b.onclick=()=>{
   if(!b.dataset.confirm){b.dataset.confirm='1';b.textContent='Remove source and its passages?';b.classList.add('danger');return}
   const s=list[b.dataset.drop]
   checkpoint();n.value=withoutSource(n.value,s.files);n.sources=list.filter(x=>x!==s);if(!n.sources.length)delete n.sources
   show(n.id)
 })
 if($('addFolder'))$('addFolder').onclick=()=>{
   const path=$('srcFolder').value.trim()
   if(!path)return status.textContent='Enter the folder path.'
   if(list.some(s=>s.path===path))return status.textContent='This folder is already connected.'
   run({kind:'folder',path},true)
 }
 if($('addUrl'))$('addUrl').onclick=()=>{
   const url=$('srcUrl').value.trim()
   if(!/^https?:\/\/\S+$/i.test(url))return status.textContent='Enter a full address starting with https://'
   if(list.some(s=>s.url===url))return status.textContent='This page is already connected.'
   run({kind:'url',url,pages:Number($('srcPages').value)},true)
 }
 if($('srcEvery'))$('srcEvery').onchange=e=>{checkpoint();n.refresh=e.target.value;save()}
}
// Refreshes due sources in the open project in the background. Runs only while Studio is open.
let sourceSync=false
async function refreshSources(){
 if(sourceSync||busy||!diskSession||teamSession||document.hidden)return
 sourceSync=true
 try{
   const project=graph
   for(const n of project.nodes.filter(n=>n.type==='knowledge'&&n.sources?.length&&['daily','hourly'].includes(n.refresh))){
     const every=n.refresh==='hourly'?3600000:86400000
     for(const s of n.sources.filter(s=>!s.synced||Date.now()-Date.parse(s.synced)>=every)){
       try{
         const r=await syncSource(n,s)
         if(graph!==project||busy||!project.nodes.includes(n)||!n.sources?.includes(s))return
         n.value=r.value;Object.assign(s,{files:r.labels,count:r.labels.length,skipped:r.skipped,synced:new Date().toISOString(),error:undefined})
       }catch(e){s.error=e.message.slice(0,200);s.synced=new Date().toISOString()}
       save()
       if(selected===n.id)show(n.id)
     }
   }
 }finally{sourceSync=false}
}
setTimeout(refreshSources,8000)
setInterval(refreshSources,300000)
