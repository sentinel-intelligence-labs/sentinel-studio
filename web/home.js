// Projects live in the Studio data folder on this computer. session.js sets studioDisk; without the server it is null.
const diskSession=window.studioDisk
const schemaVersion=1
const studioHeaders=()=>({'Content-Type':'application/json'})
let firstRun=false,migrating=false,dirty=false,writing=false,blocked=false,queued='',lastSaved='',saveTimer
function emptyTab(){return {...starter(true),placeholder:true}}
function loadProjects(){
 let data,reason='Could not load your saved workspace. Reload Studio or export any new work before leaving.'
 try{
   if(diskSession===undefined)throw Error('Workspace unavailable')
   if(diskSession?.error){reason=diskSession.error;throw Error(reason)}
   if(diskSession?.workspace)data=diskSession.workspace
   else{
     const saved=localStorage.getItem('studio-tabs'),old=localStorage.getItem('sentinel-v1')
     data=saved?JSON.parse(saved):old?{projects:[JSON.parse(old)],index:0}:null
     // First start with disk storage: copy the browser workspace into the data folder. The browser copy stays as a fallback.
     migrating=!!(diskSession&&data)
   }
   if(data&&(!Array.isArray(data.projects)||!data.projects[data.index]||!data.projects.every(p=>Array.isArray(p.nodes)&&Array.isArray(p.edges))))throw Error()
   if(data?.schemaVersion>schemaVersion){reason='This workspace was saved by a newer version of Studio. Update Studio before editing it.';throw Error(reason)}
 }catch{
   blocked=true
   setTimeout(()=>saveProblem(reason))
   data=null
 }
 firstRun=!data
 if(!data)data={projects:[emptyTab()],index:0}
 if(!Array.isArray(data.closed))data.closed=[]
 // Stable ids let one project call another as a tool. New ids are saved right away so references survive a reload.
 const ids=new Set()
 let assigned=false
 for(const p of [...data.projects,...data.closed]){
   if(typeof p.id!=='string'||ids.has(p.id)){p.id=crypto.randomUUID();assigned=true}
   ids.add(p.id)
 }
 data.schemaVersion=schemaVersion
 lastSaved=firstRun||migrating||assigned?'':JSON.stringify(data)
 if((migrating||assigned)&&!blocked)setTimeout(()=>persistProjects())
 return data
}
function backupProjects(){
   const files={}
   workspace.projects.concat(workspace.closed).filter(g=>!g.placeholder).forEach((g,i)=>{
     const slug=g.name.replace(/[^a-z0-9_-]+/gi,'-').slice(0,60)
     files['project-'+(i+1)+'-'+slug+'.json']=JSON.stringify(g)
   })
   const a=document.createElement('a')
   a.href=URL.createObjectURL(zipFiles(files));a.download='Studio-backup.zip';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000)
}
// A ZIP from Export projects: its projects go to My projects. One that is already there, unchanged, is left alone; one
// that differs from the project here is added beside it, so restoring never overwrites newer work.
async function restoreProjects(file){
 const files=await unzipFiles(file,name=>/\.json$/i.test(name)&&!/(^|\/)(__MACOSX\/|\.)/.test(name)),failed=[]
 let added=0,same=0,reset=false
 for(const [name,text] of Object.entries(files)){
   let g
   try{g=JSON.parse(text);checkProjectShape(g);delete g.placeholder;inlineSettings(g)}catch{failed.push(name.split('/').pop());continue}
   const all=[...workspace.projects,...workspace.closed],here=all.find(p=>p.id===g.id)
   if(here&&JSON.stringify(here)===JSON.stringify(g)){same++;continue}
   if(createWorkflow.askFirst(g))reset=true
   if(here||typeof g.id!=='string'||!/^[\da-f-]{36}$/i.test(g.id))g.id=crypto.randomUUID()
   if(all.some(p=>p.name===g.name))g.name=uniqueProjectName(g.name)
   workspace.closed.unshift(g);added++
 }
 if(!added&&!same)throw Error('There is no Studio project in this ZIP file.')
 if(added)save()
 myProjects()
 const note=added?added===1?'1 project restored.':added+' projects restored.':'These projects are already here.'
 if(failed.length)dialog('Some files were not restored','<p>'+esc(note)+'</p><p>Studio could not read these files:</p><p translate="no">'+failed.slice(0,10).map(esc).join('<br>')+'</p>')
 else toast(note)
 if(reset)toast('This file may come from someone else, so agents ask before they act and folders and web pages sync only when you click Sync.')
}
function saveProblem(reason,retry=false){
 dirty=true
 $('saved').textContent='Not saved'
 $('saveWarning').hidden=false
 $('saveWarning').innerHTML='<span>'+esc(reason)+'</span><button id="backupAll">Download backup</button>'+(retry?'<button id="retrySave">Retry</button>':'')
 $('backupAll').onclick=backupProjects
 if(retry)$('retrySave').onclick=()=>{blocked=false;persistProjects()}
}
function markSaved(){
 dirty=false;$('saveWarning').hidden=true
 $('saved').innerHTML=icon('CloudCheck',16)+(diskSession?'Saved on this computer':'Saved in browser')
}
// Typing saves after a short pause, so a large workspace is not copied on every keystroke.
function persistProjects(){
 if(blocked)return
 dirty=true
 clearTimeout(saveTimer)
 saveTimer=setTimeout(writeProjects,250)
}
function writeProjects(){
 saveTimer=undefined
 if(blocked)return
 const text=JSON.stringify(workspace)
 if(diskSession){
   queued=text
   if(!writing&&text===lastSaved){markSaved();return}
   $('saved').textContent='Saving…'
   void syncDisk()
   return
 }
 try{
   if(localStorage.getItem('studio-tabs')!==text)localStorage.setItem('studio-tabs',text)
   lastSaved=text;markSaved()
 }catch{saveProblem('Browser storage is full or unavailable. Back up your projects before closing Studio.',true)}
}
// On the desktop, long document texts go to the data folder once, and the saved workspace names them by their
// SHA-256 (see backend/storage.js). storedDocuments remembers which texts the folder has.
const documentSize=20000,storedDocuments=new Map()
async function storeDocument(text){
 if(storedDocuments.has(text))return storedDocuments.get(text)
 const response=await fetch('/documents',{method:'POST',headers:studioHeaders(),body:text,signal:AbortSignal.timeout(60000)})
 if(!response.ok)throw Error()
 const {id}=await response.json()
 storedDocuments.set(text,id)
 return id
}
async function diskText(text){
 if(!diskSession||text.length<documentSize)return text
 const data=JSON.parse(text),blocks=[]
 const walk=v=>{
   if(Array.isArray(v))v.forEach(walk)
   else if(v&&typeof v==='object'){
     if(v.type==='knowledge'&&typeof v.value==='string'&&v.value.length>=documentSize)blocks.push(v)
     Object.values(v).forEach(x=>{if(x&&typeof x==='object')walk(x)})
   }
 }
 walk(data)
 if(!blocks.length)return text
 const texts=new Set(blocks.map(b=>b.value))
 for(const b of blocks){b.valueRef=await storeDocument(b.value);delete b.value;delete b.missing}
 for(const old of storedDocuments.keys())if(!texts.has(old))storedDocuments.delete(old)
 return JSON.stringify(data)
}
async function syncDisk(){
 if(writing||blocked||!dirty)return
 const text=queued
 writing=true
 try{
   const save=async()=>fetch('/workspace',{method:'POST',headers:{...studioHeaders(),'If-Match':diskSession.version},body:await diskText(text),signal:AbortSignal.timeout(15000)})
   let result=await save()
   // The documents folder lost a text Studio thought it had: store them again.
   if(result.status===422){storedDocuments.clear();result=await save()}
   if(result.status===409){blocked=true;return saveProblem('Another window saved a newer workspace. Download your changes, then reload.')}
   if(result.status===413){blocked=true;return saveProblem('Workspace too large. Back up your projects and reduce the notes.',true)}
   if(!result.ok)throw Error()
   diskSession.version=(await result.json()).version
   lastSaved=text
   migrating=false
   if(queued===text)markSaved()
 }catch{blocked=true;saveProblem('Cannot save to the Studio data folder. Check that Studio is running and the folder is writable, then retry.',true)}
 finally{writing=false;if(!blocked&&dirty&&queued!==lastSaved)void syncDisk()}
}
// Browser storage is written at once when the page goes away; a disk save still pending asks first.
window.addEventListener('pagehide',()=>{if(saveTimer&&!diskSession){clearTimeout(saveTimer);writeProjects()}})
window.addEventListener('beforeunload',e=>{if(saveTimer&&!diskSession){clearTimeout(saveTimer);writeProjects()}if(dirty){e.preventDefault();e.returnValue=true}})
window.addEventListener('storage',e=>{
 if(!diskSession&&e.key==='studio-tabs'&&e.newValue!==lastSaved){
   blocked=true
   saveProblem('This workspace changed in another browser tab. Back up any edits and reload.')
 }
})
function openSaved(i){
 const n=workspace.projects.length
 if(i<n)activate(i)
 else newProject(workspace.closed.splice(i-n,1)[0])
}
// File → My projects, or the logo: every project, open tabs first. A closed project opens again or can be deleted.
function myProjects(){
 if(busy)return
 const items=workspace.projects.concat(workspace.closed),open=workspace.projects.length
 const agents=g=>{const n=g.nodes.filter(m=>m.type==='agent').length;return n+' '+(n===1?'agent':'agents')}
 const rows=items.map((g,i)=>g.placeholder?'':'<div class="projectRow"><button title="'+esc(g.name)+'" data-open="'+i+'">'+icon('Workflow')+'<span>'+esc(g.name)+'</span><small>'+agents(g)+' · '+(i<open?'Open tab':'Saved')+'</small></button>'+
   '<button class="ghost" title="Rename project" aria-label="Rename '+esc(g.name)+'" data-rename="'+i+'">'+icon('Pencil',15)+'</button>'+
   (i>=open?'<button aria-label="Delete '+esc(g.name)+'" title="Delete project" class="danger" data-delete="'+i+'">'+icon('Trash2',16)+'</button>':'')+'</div>').join('')
 dialog('My projects','<div class="projectTools"><label class="librarySearch">'+icon('Search',16)+'<input id="findProject" type="search" aria-label="Find a project" placeholder="Find a project"></label><button id="newProjectTab" class="primary">'+icon('Plus',15)+'Blank canvas</button></div>'+
   '<div id="projectList"><p id="noProjects" hidden>No matching projects.</p>'+(rows||'<p>Your projects will appear here.</p>')+'</div>'+
   '<p class="storageHint">'+(diskSession?'Projects save automatically to workspace.json in '+esc(diskSession.folder)+'. The previous save is kept as workspace.previous.json.':'Projects are saved in this browser. Download a backup before changing browsers or clearing data.')+'</p>'+
   '<div class="projectActions"><button id="importProject" class="outline">'+icon('FolderOpen',16)+'Open file or backup…</button><button id="exportAll" class="outline" '+(rows?'':'disabled')+'>'+icon('Download',16)+'Export projects</button></div>')
 const d=$('modal')
 $('newProjectTab').onclick=()=>{d.close();blankProject()}
 const filter=$('findProject')
 filter.oninput=()=>{
   const q=filter.value.trim().toLocaleLowerCase()
   let visible=0
   for(const b of d.querySelectorAll('[data-open]')){
     const g=items[+b.dataset.open]
     b.closest('.projectRow').hidden=![g.name,...g.nodes.map(n=>n.name||'')].some(name=>name.toLocaleLowerCase().includes(q))
     if(!b.closest('.projectRow').hidden)visible++
   }
   $('noProjects').hidden=!q||!!visible||!rows
 }
 filter.onkeydown=e=>{
   if(e.key==='Enter'){e.preventDefault();d.querySelector('.projectRow:not([hidden]) [data-open]')?.click()}
 }
 d.querySelectorAll('[data-rename]').forEach(b=>b.onclick=()=>{
   const i=+b.dataset.rename,g=items[i],label=b.closest('.projectRow').querySelector('[data-open]')
   if(!label)return
   editInPlace(label,{value:g.name,name:'Project name',maxLength:64,commit:value=>{
     const name=value.trim()
     if(!name||name===g.name)return
     if(g===graph)checkpoint()
     g.name=name
     label.querySelector('span').textContent=name;label.title=name
     b.setAttribute('aria-label','Rename '+name)
     b.parentElement.querySelector('[data-delete]')?.setAttribute('aria-label','Delete '+name)
     save();filter.oninput()
   }})
 })
 $('importProject').onclick=()=>{d.close();$('importFile').click()}
 $('exportAll').onclick=backupProjects
 d.querySelectorAll('[data-open]').forEach(b=>b.onclick=()=>{d.close();openSaved(+b.dataset.open)})
 d.querySelectorAll('[data-delete]').forEach(b=>b.onclick=()=>{
   const index=+b.dataset.delete-workspace.projects.length
   dialog('Delete saved project?','<p>This permanently removes '+esc(workspace.closed[index].name)+' from this workspace. Back up any work you want to keep first.</p>','Delete project',()=>{
     for(const m of workspace.closed[index].nodes.filter(n=>n.type==='memory')){
       try{localStorage.removeItem('studio-memory:'+m.id)}catch{}
     }
     for(const n of workspace.closed[index].nodes.filter(n=>n.behavior==='Supervisor')){
       try{localStorage.removeItem(teamKey(workspace.closed[index],n))}catch{}
     }
     workspace.closed.splice(index,1);save();setTimeout(myProjects)
   })
 })
}
// Documents that knowledge, connected folders and design references read. Images and scanned PDF pages are read with
// OCR on the Studio server; older binary Office formats (.doc, .xls, .ppt) must be saved in the newer format first.
const noteTypes=['txt','md','markdown','csv','tsv','json','html','htm','pdf','docx','xlsx','pptx','png','jpg','jpeg','webp','bmp','tif','tiff']
const noteAccept=noteTypes.map(t=>'.'+t).join(',')
const imageTypes=['png','jpg','jpeg','webp','bmp','tif','tiff']
// The languages OCR reads in scans and images: the languages of this browser and of Studio, at most two, and
// English. Nobody has to choose; OCR fetches each language's data the first time it is needed.
const ocrCodes={nl:'nld',de:'deu',fr:'fra',es:'spa',it:'ita',pt:'por',pl:'pol',tr:'tur',uk:'ukr',ru:'rus',ar:'ara',hi:'hin',ja:'jpn',ko:'kor'}
function ocrLanguages(languages=[...(navigator.languages||[navigator.language]),studioLanguage.code]){
 const codes=languages.map(l=>{const [base,region]=String(l||'').toLowerCase().split('-');return base==='zh'?(['tw','hk','mo','hant'].includes(region)?'chi_tra':'chi_sim'):ocrCodes[base]}).filter(Boolean)
 return [...new Set(codes)].slice(0,2).concat('eng')
}
async function ocrImage(blob,signal){
 if(location.protocol==='file:')throw Error('Start Studio through its launcher to read scanned pages.')
 const bytes=new Uint8Array(await blob.arrayBuffer())
 let bin='';for(let i=0;i<bytes.length;i+=32768)bin+=String.fromCharCode.apply(null,bytes.subarray(i,i+32768))
 const response=await fetch('/ocr',{method:'POST',headers:studioHeaders(),body:JSON.stringify({image:btoa(bin),languages:ocrLanguages()}),signal})
 const data=await response.json().catch(()=>({error:'Start the latest Studio server and reload.'}))
 if(!response.ok)throw Error(data.error)
 return data.text
}
// status, if given, shows progress, such as each scanned page as it is read.
async function readNotes(file,{status}={}){
 if(file.size>25000000)throw Error('Choose a document under 25 MB.')
 const ext=file.name.split('.').pop().toLowerCase()
 let text=''
 if(['txt','md','markdown','csv','tsv','json'].includes(ext))text=await file.text()
 else if(['html','htm','xlsx','pptx'].includes(ext)){
   const bytes=new Uint8Array(await file.arrayBuffer())
   let bin='';for(let i=0;i<bytes.length;i+=32768)bin+=String.fromCharCode.apply(null,bytes.subarray(i,i+32768))
   try{text=await attachedFileText({name:file.name,data:btoa(bin)},{limit:500001})}
   catch{throw Error('Could not read '+file.name+'. Use an unlocked file saved by '+(ext==='xlsx'?'Excel':ext==='pptx'?'PowerPoint':'a web browser')+'.')}
 }else if(imageTypes.includes(ext)){
   status?.('Reading the text in '+file.name+'… The first time, Studio downloads the OCR engine (about 50 MB).')
   text=await ocrImage(file)
   if(text.trim())text=file.name+'\n'+text
 }else if(ext==='pdf'){
   if(location.protocol==='file:')throw Error('Start Studio through its launcher for PDF import.')
   let doc,task,scanned=0
   try{
     const pdf=await import('./vendor/pdf.min.mjs')
     pdf.GlobalWorkerOptions.workerSrc='./vendor/pdf.worker.min.mjs'
     task=pdf.getDocument({data:await file.arrayBuffer(),isEvalSupported:false,useWasm:false})
     doc=await task.promise
   }catch{await task?.destroy();throw Error('Use an unlocked PDF.')}
   try{
     if(doc.numPages>300)throw Error('Use a PDF of up to 300 pages.')
     for(let i=1;i<=doc.numPages;i++){
       const page=await doc.getPage(i)
       let paragraph=(await page.getTextContent()).items.map(v=>v.str).join(' ').trim()
       // A page without a text layer is a scan: it is drawn at about 300 dpi and read with OCR.
       if(paragraph.replace(/\s/g,'').length<20){
         status?.('Reading scanned page '+i+' of '+doc.numPages+' in '+file.name+'…'+(scanned?'':' The first time, Studio downloads the OCR engine (about 50 MB).'))
         const base=page.getViewport({scale:1}),scale=Math.min(300/72,4000/Math.max(base.width,base.height))
         const view=page.getViewport({scale}),canvas=document.createElement('canvas')
         canvas.width=Math.ceil(view.width);canvas.height=Math.ceil(view.height)
         await page.render({canvasContext:canvas.getContext('2d'),viewport:view}).promise
         const image=await new Promise(r=>canvas.toBlob(r,'image/png'))
         canvas.width=canvas.height=0
         const read=(await ocrImage(image)).trim()
         if(read.replace(/\s/g,'').length>paragraph.replace(/\s/g,'').length)paragraph=read
         scanned++
       }
       if(paragraph)text+=file.name+' · p. '+i+'\n'+paragraph+'\n\n'
       page.cleanup()
       if(text.length>500000)break
     }
   }finally{await task.destroy()}
 }else if(ext==='docx'){
   try{text=await wordText(await file.arrayBuffer())}
   catch{throw Error('Use an unlocked .docx file with a smaller text body.')}
 }else throw Error(['doc','xls','ppt'].includes(ext)?'Save '+file.name+' as .'+ext+'x first, then add it.':'Choose a text, Markdown, CSV, JSON, HTML, PDF, Word, Excel, PowerPoint or image file.')
 if(!text.trim())throw Error('No readable text found in '+file.name+'.')
 if(text.length>500000)throw Error('Choose up to 500,000 characters of text.')
 return text.trim()
}
// Reads one file from a zip (Word and Excel files are zips). No embedded files, relationships or macros are opened.
async function zipEntry(buffer,name,limit=5000000){
 const view=new DataView(buffer),decoder=new TextDecoder()
 const u16=i=>view.getUint16(i,true),u32=i=>view.getUint32(i,true)
 let p=buffer.byteLength-22
 while(p>0&&u32(p)!==0x06054b50)p--
 const count=u16(p+10)
 p=u32(p+16)
 for(let i=0;i<count;i++){
   if(u32(p)!==0x02014b50)throw Error()
   const len=u16(p+28)
   if(decoder.decode(new Uint8Array(buffer,p+46,len))===name){
     const local=u32(p+42),offset=local+30+u16(local+26)+u16(local+28)
     let stream=new Blob([new Uint8Array(buffer,offset,u32(p+20))]).stream()
     if(u16(p+10)===8)stream=stream.pipeThrough(new DecompressionStream('deflate-raw'))
     else if(u16(p+10)!==0)throw Error()
     const reader=stream.getReader()
     let xml=''
     for(;;){
       const {value,done}=await reader.read()
       if(done)break
       xml+=decoder.decode(value,{stream:true})
       if(xml.length>limit){await reader.cancel();throw Error()}
     }
     if(xml.includes('<!DOCTYPE'))throw Error()
     return xml
   }
   p+=46+len+u16(p+30)+u16(p+32)
 }
 return null
}
// Read only the main Word body.
async function wordText(buffer){
 const xml=await zipEntry(buffer,'word/document.xml')
 if(xml===null)throw Error()
 const doc=new DOMParser().parseFromString(xml,'application/xml')
 return Array.from(doc.getElementsByTagNameNS('*','p'),el=>Array.from(el.getElementsByTagNameNS('*','t'),v=>v.textContent).join('')).join('\n\n')
}
// The first sheet of an Excel workbook as tab-separated text. Formulas give their last saved value; dates stay Excel day numbers.
async function sheetText(buffer){
 const xml=await zipEntry(buffer,'xl/worksheets/sheet1.xml',40000000)
 if(xml===null)throw Error()
 const shared=await zipEntry(buffer,'xl/sharedStrings.xml',40000000)
 const parse=t=>new DOMParser().parseFromString(t,'application/xml')
 const strings=shared?Array.from(parse(shared).getElementsByTagNameNS('*','si'),si=>Array.from(si.getElementsByTagNameNS('*','t'),t=>t.textContent).join('')):[]
 const column=ref=>[...ref.replace(/\d+$/,'')].reduce((n,c)=>n*26+c.charCodeAt(0)-64,0)-1
 const rows=[]
 for(const row of parse(xml).getElementsByTagNameNS('*','row')){
   const cells=[]
   for(const c of row.getElementsByTagNameNS('*','c')){
     const type=c.getAttribute('t'),v=c.getElementsByTagNameNS('*','v')[0]?.textContent??''
     const value=type==='s'?strings[+v]??'':type==='inlineStr'?Array.from(c.getElementsByTagNameNS('*','t'),t=>t.textContent).join(''):type==='b'?(v==='1'?'TRUE':'FALSE'):v
     cells[c.getAttribute('r')?column(c.getAttribute('r')):cells.length]=String(value).replace(/[\t\r\n]+/g,' ')
   }
   if(cells.some(Boolean))rows.push(Array.from(cells,v=>v??'').join('\t'))
   if(rows.length>20001)break
 }
 return rows.join('\n')
}

const starterKits=[
 {name:'Retail support',goal:'Route refund and shipping questions to different agents. Check store policies and ask me to review the answer.',sample:'When can I get a refund?',topics:[
 ['Returns guide','return, returns, exchange, refund, refunds','Returns and refunds are available within 30 days with a receipt.'],
 ['Delivery guide','shipping, delivery, ship, tracking, order','Standard shipping takes 3–5 business days. Order tracking arrives by email.']]},
 {name:'Employee onboarding',goal:'Help new employees find onboarding and leave policies in our handbook.',sample:'How do I request leave?',topics:[
 ['First day guide','start, onboarding, laptop, first, badge','On your first day, collect your badge and laptop from reception.'],
 ['Leave guide','leave, vacation, holiday, absence','Request leave in the staff portal and select your manager for approval.']]},
 {name:'Campus services',goal:'Answer student questions about the library and course enrollment.',sample:'What are the library hours?',topics:[
 ['Library guide','library, books, hours, opening','The library opens from 8 am to 8 pm on weekdays. Books are due after two weeks.'],
 ['Enrollment guide','course, courses, enrollment, enroll, register, registration','Register for courses in the student portal. Enrollment closes on Friday.']]}
]
function newsTopic(goal){
 if(!/\b(?:news|headlines?|market updates?)\b/i.test(goal)||/\b(?:my documents|my notes|newsletter)\b/i.test(goal))return ''
 const clean=goal.replace(/\b(?:finiacial|finacial|finanical|financal)\b/gi,'financial')
 const subject=clean.match(/\b(?:news|headlines?|updates?)\s+(?:about|for|on|from|covering)\s+([^.!?\n]+)/i)?.[1]
   ||clean.match(/\b(?:search|look up|monitor|track)\s+(?:on |for )?(?:the )?([^.!?\n]+?)\s+and\s+(?:provide|give|send|show|report|summarize)/i)?.[1]
   ||clean.replace(/^.*?\b(?:find|give me|show me|fetch|get|search for|provide|summarize|track)\b\s*/i,'').replace(/\b(?:news|headlines?|updates?)\b.*$/i,'')
 const topic=subject.replace(/^(?:(?:the|latest|recent|today's|current|me|a|an)\s+)+/i,'').split(/\s+(?:and then|and send|and summarize|every|daily|weekly)\b/i)[0].trim()
 if(/^(?:financial|stock) markets?$/i.test(topic))return topic.toLowerCase().replace(/markets?$/,'markets')
 if(/\b(?:financial|stock) markets?\b/i.test(clean)&&(!topic||topic.length>60))return 'financial markets'
 return topic&&topic.length<=80&&!/\bagent\b/i.test(topic)?topic:'top stories'
}
function headlinePlan(base){
 const summary=/\b(?:summari[sz]\w*|briefing|takeaways|digest)\b/i.test(base.goal)
 const topic=newsTopic(base.goal)
 return {...base,name:'News monitor',sample:topic,steps:summary?['News search','AI response']:['News search'],
   writer:'Summarize only the supplied headlines. Name the publishers and dates. Do not infer facts from articles you have not read.',
   tests:[{input:topic,match:'Contains',expected:'https://news.google.com/'}]}
}
function proposeBuild(goal,example=null){
 if(!example&&newsTopic(goal))return headlinePlan({goal,topics:[],notes:'',review:!/(?:no|without) (?:human )?(?:approval|review)/i.test(goal)&&/\b(?:approve|approval|human review)\b/i.test(goal)})

 const pair=goal.match(/\b(?:route|split|separate|handle)\s+(?:questions (?:about|on) )?([\w -]{2,35}?)\s+(?:and|or|vs)\s+([\w -]{2,35}?)(?=\s+(?:questions|requests|topics|to|using|with|from|then)\b|[.,;]|$)/i)
 const custom=pair&&{custom:true,name:'Topic guides',sample:pair[1],topics:pair.slice(1).map(term=>[term.trim()+' guide',term.trim(),''])}
 const kit=example||custom
 const steps=[]
 const actions=[
   [/weather|temperature/i,'Weather'],[/wikipedia|wiki\b/i,'Wikipedia'],
   [/currenc|exchange rates?|\b(?:usd|eur|gbp|jpy|dollars?|euros?|pounds|yen)\b/i,'Currency'],
   [/time ?zones?|what time|local time|days? (?:between|until|left)|deadlines?|calendar dates?/i,'Date and time'],
   [/calculat|arithmetic|percentages?|averages?|sums? up|work out (?:the )?(?:cost|price|total)|vat\b/i,'Calculator'],
   [/\btables?\b|csv|spreadsheets?/i,'Table'],
   [/web ?pages?|websites?|\burls?\b|links? (?:I|they|users?) (?:paste|send|share)/i,'Read web page'],
   [/summari[sz]|rewrite|compose|translate|draft|write (?:a|an)|classify|extract/i,'AI response']
 ]
 for(const [pattern,kind] of actions){
   const index=goal.search(pattern)
   if(index>=0)steps.push({kind,index})
 }
 // A trip planner needs the weather, local times and money where it is going.
 const trip=goal.search(/\b(?:travel\w*|trips?|holidays?|vacations?|itinerar\w*)\b/i)
 if(trip>=0)for(const kind of ['Weather','Date and time','Currency'])if(!steps.some(s=>s.kind===kind))steps.push({kind,index:trip})
 if(!kit&&/notes?|documents?|manual|knowledge|policy|policies|handbook|pdf|files?|docx|upload/i.test(goal)){
   steps.push({kind:'Search notes',index:-1})
 }
 if(!kit&&!steps.length)steps.push({kind:'AI response',index:0})
 // Question answering over documents always gets a written answer. Without a model, the review step offers to connect one.
 if(steps.some(s=>s.kind==='Search notes')&&!steps.some(s=>s.kind==='AI response')&&/\b(answer|respond|reply|questions?|support|explain|help|writ\w*|draft\w*|compos\w*|creat\w*|generat\w*|prepar\w*|turn\w* into)\b/i.test(goal))steps.push({kind:'AI response',index:999})
 steps.sort((a,b)=>a.index-b.index)
 const first=steps[0]?.kind
 const subject=goal.match(/\b(?:about|on|regarding)\s+(?:our |the |my |your )?([a-z][\w -]{2,40}?)(?=\s+(?:from|using|in|with|and|then)\b|[.,;]|$)/i)?.[1]
 const sample=kit?.sample||({Weather:'London',Wikipedia:'Natural history museum','Search notes':subject?'What should I know about '+subject.trim()+'?':''}[first]??'What can you help me with?')
 return {goal,kit,name:kit?.name||(subject&&first==='Search notes'&&subject.trim()[0].toUpperCase()+subject.trim().slice(1)+' assistant')||(!steps.some(s=>s.kind==='AI response')&&({'Search notes':'Knowledge guide',Weather:'Weather guide',Wikipedia:'Research guide'})[first])||goalTitle(goal)||'Writing assistant',sample,
   topics:kit?structuredClone(kit.topics):[],steps:steps.map(s=>s.kind),review:wantsReview(goal)&&!/\b(no|without|skip)\s+(?:a |an |my |human )?(review|approval)/i.test(goal),notes:''}
}
// "Get my approval", and the everyday ways to ask for it: "let me check it", "ask me first", "before it is sent".
function wantsReview(goal){
 return /\b(approv\w*|review|confirm\w*|sign[- ]?off)\b/i.test(goal)||
   /\b(?:let|ask|wait for|check with) (?:me|us|my \w+|a (?:person|human|manager|colleague))\b[^.;]{0,40}\b(?:check|edit|correct|decide|first|before)\b/i.test(goal)||
   /\b(?:before|until) (?:(?:\w+ ){1,3}(?:is|are|gets?|goes) (?:sent|posted|published|delivered|out)|(?:you |it )?(?:send|post|publish)(?:s|es|ing)?)\b/i.test(goal)&&/\b(?:I|me|we|us|my|person|human|manager)\b[^.;]{0,30}\b(?:check|read|see|look|edit|decide)\b/i.test(goal)
}
// A short name from what the person asked for: "Write LinkedIn posts from my notes" rather than "Writer".
function goalTitle(goal){
 let t=String(goal||'').split(/[.?!;:\n。？！；：]|,\s|\s(?:and then|then|so that|because)\s/i)[0].trim()
 t=t.replace(/^(?:please\s+)?(?:(?:i|we)(?:\s+would)?\s+(?:want|need|like)\s+(?:to\s+)?)?(?:(?:have|build|create|make|set up|get)\s+)?(?:(?:an?|the|my|our)\s+)?(?:(?:ai|small|simple)\s+)?(?:(?:agent|assistant|bot|workflow|tool|app)\s+)?(?:(?:that|which|to|for|who)\s+(?:can\s+|will\s+)?)?(?:helps?\s+(?:me|us)\s+(?:to\s+)?|helps?\s+to\s+)?/i,'')
 let words=t.split(/\s+/).filter(Boolean)
 // A long request stops before its first linking word after the verb and object: "into three bullet points" goes.
 if(words.length>6){const cut=words.findIndex((w,i)=>i>=2&&/^(?:about|into|in|for|with|from|using|by|so|as|that|which|when|and|or|to)$/i.test(w));words=words.slice(0,cut>0?cut:6)}
 // Whole words only, up to 48 characters.
 while(words.length>1&&words.join(' ').length>48)words.pop()
 t=words.join(' ').replace(/(?:\s+(?:a|an|the|of|for|to|from|with|and|or|in|on|about|into|my|our|your|their))+$/i,'').trim()
 return t?t[0].toUpperCase()+t.slice(1):''
}
function buildGraph(d){
 const input=make('input',0,0),g={nodes:[input],edges:[],name:d.name,sample:d.sample}
 let incoming=[input],x=260
 function append(n){
   g.nodes.push(n)
   incoming.forEach(m=>g.edges.push([m.id,n.id]))
   incoming=[n];x+=300
 }
 function attach(agent,type,value,name){
   const part=make(type,agent.x+3,agent.y+180,{name,value})
   g.nodes.push(part);g.edges.push([part.id,agent.id])
 }
 if(d.topics.length){
   const route=make('decision',x,0,{name:'Choose topic',rules:[],value:'Which topic do you mean? '+d.topics.map(t=>t[0]).join(' or ')})
   append(route)
   incoming=d.topics.map(([name,topic,text],i)=>{
     const a=make('agent',x,i*330-165,{name,role:name,model:'Local search',instructions:'Answer using the connected notes.'})
     g.nodes.push(a);g.edges.push([route.id,a.id]);route.rules.push({target:a.id,topic})
     attach(a,'knowledge',text,name+' notes')
     return a
   })
   x+=300
 }
 // Several lookup tools go to one agent whose model chooses among them, rather than a chain with one tool per agent.
 const lookups=d.steps.filter(k=>lookupKinds.includes(k)),together=lookups.length>1
 let joined=false
 for(const [i,kind] of d.steps.entries()){
   if(together&&lookupKinds.includes(kind)){
     if(joined)continue
     joined=true
     const writer=d.steps.findIndex((k,j)=>j>i&&k==='AI response'),profile=writer>=0?d.profiles?.[writer]:null
     const a=make('agent',x,0,{name:profile?.name||'Assistant',role:profile?.role||'Looks things up and answers',instructions:[d.goal,profile?.instructions].filter(Boolean).join('\n'),model:d.model})
     if(d.model&&typeof provider==='function'&&provider(d.model)!=='Local')a.toolMode='Automatic'
     append(a)
     lookups.forEach((k,j)=>{const t=make('tool',a.x+3+j*255,a.y+180,{name:k,value:k});delete t.table;g.nodes.push(t);g.edges.push([t.id,a.id])})
     if(d.steps.includes('Search notes'))attach(a,'knowledge',d.notes,'Reference notes')
     continue
   }
   // The joined agent writes the answer itself, and it searches the notes too.
   if(together&&(kind==='AI response'&&d.steps.slice(0,i).some(k=>lookupKinds.includes(k))&&!d.steps.slice(i+1).includes('AI response')||kind==='Search notes'))continue
   if(['Search notes','News search'].includes(kind)&&d.steps[i+1]==='AI response')continue
   const ai=kind==='AI response'
   const grounded=ai&&d.steps[i-1]==='Search notes'
   const a=make('agent',x,0,{name:ai?'Writer':kind,role:ai?'Writing assistant':kind==='Search notes'?'Finds matching passages':kind,instructions:ai?d.goal:'Use the connected information to answer the question.',model:ai?d.model:'Local search'})
   const profile=d.profiles?.[i]
   if(ai&&profile){
     a.name=profile.name||a.name
     a.role=profile.role||a.role
     a.instructions=[d.goal,profile.instructions].filter(Boolean).join('\n')
   }
   append(a)
   const service=d.connections?.get(kind)
   if(grounded){
     a.requireEvidence=true
     attach(a,'knowledge',d.notes,'Reference notes')
   }
   else if(ai&&d.steps[i-1]==='News search'){
     a.toolMode='All connected'
     attach(a,'tool','News search','News search')
   }
   else if(service){
     const tool=make('tool',a.x+3,a.y+180,blockData(service))
     g.nodes.push(tool);g.edges.push([tool.id,a.id])
   }else if(kind==='Search notes')attach(a,'knowledge',d.notes,'Reference notes')
   else if(!ai)attach(a,lookupKinds.includes(kind)?'tool':'skill',kind,kind)
 }
 // A lone agent takes the project's name, so the canvas says what it does.
 const agents=g.nodes.filter(n=>n.type==='agent')
 if(agents.length===1&&['Writer','Assistant',...d.steps].includes(agents[0].name)&&d.name)agents[0].name=d.name
 if(d.review)append(make('approval',x,0,{name:'Review answer'}))
 append(make('output',x,0))
 if(d.tests?.length)g.testCases=d.tests.filter(t=>t.input&&t.expected).map(t=>({...t}))
 createWorkflow(g).plan({draft:true})
 return g
}
// Preserve explicit sequential assignments even when a small planner folds them into a single writer.
function sequentialPlan(d){
 const count=d.goal.match(/\b(two|three|four|[234])[- ]agents?\b/i)?.[1]?.toLowerCase()
 const wanted=({two:2,three:3,four:4})[count]||Number(count)
 if(!wanted||d.kit||/\bparallel\b/i.test(d.goal))return d
 const parts=d.goal.split(/(?:\bfirst\b|\bthen\b|\bnext\b|\bfinally\b|\b(?:second|third|fourth)\b)[,: ]*/i).slice(1).map(v=>v.trim()).filter(Boolean)
 if(parts.length!==wanted)return d
 const steps=d.steps.filter(k=>k!=='AI response')
 if(steps.some(k=>k!=='Search notes'))return d
 if(d.steps.filter(k=>k==='AI response').length===wanted)return d
 d.steps=[...steps,...parts.map(()=>'AI response')]
 d.profiles=[...steps.map(()=>null),...parts.map((task,i)=>({
   name:task.replace(/[.!,;]+$/,'').slice(0,48),
   role:i===0?'Evidence analyst':i===wanted-1?'Report writer':'Analyst',
   instructions:task+(i===wanted-1?'':' Pass on supporting details and source references for the next step.')
 }))]
 d.writer='Perform only your assigned step. Preserve source references and distinguish unknowns from verified facts.'
 return d
}
// Match specific operational requests, leaving general questions to the free-form builder.
function businessTemplate(goal){
 const rules=[
   /\b(?:credit risk|credit review|loan underwriting|commercial credit)\b/i,
   /\b(?:trial referral|trial readiness|trial intake)\b/i,
   /\b(?:quality incident|manufacturing defect|production incident)\b/i,
   /\b(?:invoice matching|match invoices?|three[- ]way match|invoice reconciliation)\b/i,
   /\b(?:suppliers?|vendors?|bids?)\b/i
 ]
 const id=rules.findIndex(r=>r.test(goal))+1
 if(id===5&&!/\b(?:qualif\w*|risk\w*|delivery|bids?|evaluat\w*|compar\w*|screen\w*)\b/i.test(goal))return 0
 return id
}
function previewBusiness(id,goal){
 const kit=enterpriseKits[id],g=enterpriseGraph(kit)
 const gaps=setupGaps(goal)
 if(id===5&&/alternativ|compar/i.test(goal))gaps.push('Review one bid per run. Enter each alternative as a separate case.')
 const cases=kit.cases.map((input,i)=>({input,match:'Contains',expected:i?'0 for review':'Follow-up'}))
 const details=kit.workers.map(([name,task],i)=>'<label class="field">'+esc(name)+'<input data-specialist="'+i+'" maxlength="60" value="'+esc(name)+'"></label><small>'+esc(task)+'</small>').join('')
 dialog('Review your workflow','<div id="builder"><p>'+esc(goal)+'</p><label class="field">Project name<input id="projectTitle" maxlength="60" value="'+esc(kit.name)+'"></label><p>'+esc(kit.description)+' Run on demand with fictional records. Replace them in Case data before using this with your team.</p>'+gapNotice(gaps,true)+'<h3>Three parallel checks</h3>'+details+'<h3>Report and human review</h3><p>Open each rules block to change thresholds and evidence. Review the combined draft before accepting it.</p><label class="check"><input id="includeCases" type="checkbox" checked> Include two editable tests for an exception and a matching case</label><p>The sample checks run without a model key. Test the sample cases before deploying.</p></div>','Create workflow',()=>{
   g.name=$('projectTitle').value.trim()||kit.name
   const specialists=g.nodes.filter(n=>n.type==='agent'&&!['Supervisor','Report'].includes(n.behavior))
   $('builder').querySelectorAll('[data-specialist]').forEach((el,i)=>{
     const a=specialists[i]
     if(el.value.trim())a.name=a.role=el.value.trim()
   })
   if($('includeCases').checked)g.testCases=cases
   if(gaps.length)g.generatedGaps=gaps
   newProject(g)
 })
 $('cancel').textContent='Back'
 $('cancel').onclick=()=>describeBuild(goal)
}

// Use the same graph builder and test runner as a project made by hand.
function startNotesWorkflow({name,sample,notes},example=false){
 const project=buildGraph({name,sample,notes,steps:['Search notes'],topics:[]})
 newProject(project)
 if(graph!==project)return
 arrange(false)
 session().exampleNotes=example
 run(undefined,'chat')
 const input=$('query')
 if(!input)return
 input.value=sample
 input.dispatchEvent(new Event('input'))
 $('send').click()
}
function notesStarter(){
 const draft=session().notesDraft||{}
 dialog('Ask your notes',`
   <p>Paste a document or choose a file. The agent will find matching passages without an AI model.</p>
   <label class="field">Agent name<input id="notesName" maxlength="80" value="${esc(draft.name??'My notes assistant')}"></label>
   <label class="field">Notes<textarea id="notesText" rows="5" maxlength="500000" placeholder="Separate passages with a blank line.">${esc(draft.notes||'')}</textarea></label>
   <label class="field">Add a file<input type="file" id="notesFile" accept="${noteAccept}"><small>File text is added to your notes. Notes are saved with the project.</small></label>
   <p id="readingNotes" role="status"></p>
   <label class="field">First question<input id="notesQuestion" maxlength="400" value="${esc(draft.sample||'')}" placeholder="Ask about something in the notes"></label>
   <p role="alert" id="notesIssue" class="danger"></p>`,'Create and try',()=>{
     const task=read()
     if(!task.name)return issue(name,'Give your agent a name.')
     if(!task.notes)return issue(notes,'Paste some notes or add a file first.')
     if(!task.sample)return issue(question,'Enter a question to try with these notes.')
     const current=session()
     try{
       startNotesWorkflow(task)
       delete current.notesDraft
     }catch(e){return issue(notes,e.message)}
   })
 const name=$('notesName'),notes=$('notesText'),question=$('notesQuestion'),file=$('notesFile')
 const error=$('notesIssue'),reading=$('readingNotes'),confirm=$('confirm'),current=session()
 const read=()=>({name:name.value.trim(),notes:notes.value.trim(),sample:question.value.trim()})
 const issue=(field,text)=>{
   error.textContent=text
   field.closest('label').after(error)
   field.setAttribute('aria-describedby','notesIssue')
   field.setAttribute('aria-invalid','true')
   field.focus()
   field.scrollIntoView({block:'center'})
   return false
 }
 for(const field of [name,notes,question]){
   field.oninput=()=>{
     for(const input of [name,notes,question,file]){input.removeAttribute('aria-invalid');input.removeAttribute('aria-describedby')}
     error.textContent=''
     current.notesDraft={name:name.value,notes:notes.value,sample:question.value}
   }
 }
 file.onchange=async()=>{
   const input=file.files[0]
   if(!input)return
   const active=()=>file.isConnected&&$('modal').open&&session()===current
   file.disabled=confirm.disabled=true
   reading.textContent='Reading document...'
   try{
     const content=await readNotes(input,{status:message=>{if(active())reading.textContent=message}})
     if(!active())return
     const value=[notes.value.trim(),content.trim()].filter(Boolean).join('\n\n')
     if(!content.trim())throw Error('No text was found. Try another file or paste the text.')
     if(value.length>500000)throw Error('Use up to 500,000 characters in total.')
     notes.value=value;notes.oninput()
     reading.textContent=input.name+' added'
   }catch(e){if(active()){reading.textContent='';issue(file,e.message)}}
   finally{file.value='';file.disabled=confirm.disabled=false}
 }
 notes.focus()
}
function describeBuild(initial=''){
 const examples=[{name:'Deep research',goal:'Build a deep researcher.'},{name:'My documents',goal:'Find matching passages in my documents.'},{name:'Route by topic',goal:'Route questions about parking and food to separate agents.'},{name:'Uppercase and count',goal:'Convert my text to uppercase, then count the words.'},{name:'Market news',goal:'Find the latest financial market news.'},{name:'Supplier risk',goal:'Review supplier delivery risks and prepare a weekly report.'},{name:'Weather',goal:'Look up weather for a city and let me review the result.'}]
 dialog('Create an agent','<div id="builder"><p class="stepLine">1 of 2 · Your task</p><label class="field">What should your agent do?<textarea rows="4" id="goal" maxlength="1500" placeholder="Answer questions from my notes, then let me approve the answer.">'+esc(initial)+'</textarea></label><h3>Try a starting point</h3><div class="kitList">'+examples.map((k,i)=>'<button class="outline" data-kit="'+i+'">'+esc(k.name)+'</button>').join('')+'</div><div role="alert" id="buildError" class="danger"></div></div>','Preview workflow',()=>{
   if(!$('goal').value.trim()){$('buildError').textContent='Describe a task or choose a starting point.';$('goal').focus();return false}
   const goal=$('goal').value.trim()
   if($('planWith').value){planner.plan();return false}
   if(!setupGaps(goal).length&&/\b(deep research(?:er)?|literature review|research (?:on|about|into))\b/i.test(goal)&&!/(?:my (?:notes|documents|files)|approv|offline)/i.test(goal)){
     openPaperDesk(/^(?:build|create|make) /i.test(goal)?'':goal)
     return
   }
   const kit=businessTemplate(goal)
   const draft=sequentialPlan(proposeBuild(goal))
   if(kit&&!draft.steps.includes('News search')&&!draft.profiles&&!draft.steps.includes('Search notes'))previewBusiness(kit,goal)
   else previewBuild(draft)
   return false
 })
 const planner=planningControls()
 // The starting points are ready-made, so they need no model. Writing your own task goes back to the model.
 const plan=$('planWith'),preferred=plan.value
 let chosen=false
 plan.addEventListener('change',()=>{chosen=true})
 const planWith=value=>{if(!chosen&&plan.value!==value){plan.value=value;plan.onchange()}}
 $('goal').addEventListener('input',()=>{$('buildError').textContent='';planWith(preferred)})
 $('goal').focus()
 $('modal').scrollTop=0
 document.querySelectorAll('[data-kit]').forEach(b=>b.onclick=()=>{
   $('buildError').textContent=''
   $('goal').value=examples[+b.dataset.kit].goal
   planWith('')
   $('goal').focus()
 })
}
function previewBuild(d){
 d.profiles??=d.steps.map(()=>null)
 const gaps=[...new Set([...setupGaps(d.goal),...(d.missing||[])])]
 const writerInstructions=d.steps.includes('News search')?d.writer:(d.writer||d.goal)+(gaps.length?'\nUse only the information you are given. Mention missing details only when they matter for the answer. Never claim to have sent anything, contacted another person or checked an external system.':'')
 const saved=(workspace.blocks||[]).filter(b=>b.type==='tool'&&b.value==='MCP tool'&&b.mcpName)
 d.connections=new Map(saved.map(b=>['Connected tool · '+b.name,b]))
 const kinds=[...planKinds,...d.connections.keys()],possible=planningModels()
 if(!possible.length)possible.push(models[0])
 const topics=d.topics.map(([name,terms,body],i)=>'<details class="kitNotes" '+(d.kit.custom?'open':'')+'><summary>'+esc(name)+' · edit notes</summary><label class="field">Route words<input data-terms="'+i+'" value="'+esc(terms)+'"></label><label class="field">Reference notes<textarea rows="3" data-body="'+i+'">'+esc(body)+'</textarea></label></details>').join('')
 dialog('Review your workflow','<div id="builder"><p class="stepLine">2 of 2 · Check the steps and try a question</p><label class="field">Project name<input id="projectTitle" maxlength="60" value="'+esc(d.name)+'"></label><p id="flowPreview"></p><div id="scopeReview" aria-live="polite"></div>'+
 (topics?'<p>'+(d.kit.custom?'Add notes for each topic to get started.':'These sample policies are fictional. Replace them before sharing.')+'</p>'+topics:'')+
 '<div id="buildSteps"></div><button id="addAction" class="outline">+ Add step</button><p id="limits"></p><button class="outline" id="addWriter">Add agent</button>'+
 '<div id="addNotes"><label class="field">Reference notes<textarea rows="3" id="sourceNotes" placeholder="Paste facts your agent should use.">'+esc(d.notes||'')+'</textarea><small>Optional.</small></label><label class="field">Or import a document<input type="file" id="sourceFile" accept="'+noteAccept+'"></label><p class="hint">You can also add documents, folders or web pages after creating the agent.</p></div>'+
 '<div id="addModel"><label class="field">Model<select id="writerModel">'+possible.map((v,i)=>'<option value="'+i+'">'+esc(v===models[0]?'No AI model':modelLabel(v))+'</option>').join('')+'</select></label><p class="hint" id="writerNote"></p><label class="field">Agent instructions<textarea rows="2" id="writerGoal">'+esc(writerInstructions)+'</textarea></label></div>'+
 '<label class="check"><input type="checkbox" id="needsReview" '+(d.review?'checked':'')+'>Review before showing the final answer</label><label class="field">Test message<input id="firstTest" maxlength="400" value="'+esc(d.sample)+'"></label><p class="danger" id="buildError" role="alert"></p></div>','Create and try',()=>{
   const error=$('buildError')
   d.name=$('projectTitle').value.trim()
   d.notes=$('sourceNotes').value.trim()
   d.sample=$('firstTest').value.trim()
   d.model=possible[+$('writerModel').value]
   d.goal=$('writerGoal').value.trim()
   d.review=$('needsReview').checked
   d.topics.forEach((t,i)=>{t[1]=document.querySelector('[data-terms="'+i+'"]').value.trim();t[2]=document.querySelector('[data-body="'+i+'"]').value.trim()})
   try{
     if(!d.name)throw Error('Name your project first.')
     if(d.topics.some(t=>!t[1]||!t[2]))throw Error('Fill in the route words and notes for both topics.')
     if(d.steps.includes('Search notes')&&d.notes.length>500000)throw Error('Reference notes are limited to 500,000 characters. Add long documents after creating the agent.')
     if(d.steps.includes('AI response')&&!d.goal)throw Error('Add agent instructions.')
     if(!d.sample)d.sample='What can you help me with?'
     const g=buildGraph(d)
     if(gaps.length)g.generatedGaps=gaps
     newProject(g)
     // The test starts with the sample message; an empty knowledge base gets a reminder to add sources.
     const empty=g.nodes.find(n=>n.type==='knowledge'&&!n.value.trim())
     run();if($('query'))$('query').value=sample()
     // When every model is ready (a cloud model with its key, or one installed here) the sample goes at once; otherwise
     // the test panel shows what to set up first.
     const usable=m=>cloudModel(m)&&hasKey(provider(m))||provider(m)==='On device'&&typeof deviceAdvice!=='undefined'&&!!deviceAdvice?.models?.includes(m)
     const ready=!(d.steps.includes('AI response')&&d.model===models[0])&&g.nodes.filter(n=>n.type==='agent'&&n.model!==models[0]).every(n=>usable(n.model))
     // It waits for this dialog to close, so a question such as Allow online requests? stays open.
     if(ready&&!empty)$('modal').addEventListener('close',()=>setTimeout(()=>{if($('query')?.value.trim()&&!$('send')?.disabled)$('send').click()}),{once:true})
     if(empty)toast('Add documents, a folder or a web page to '+empty.name+' for answers from your own sources.')
   }catch(e){error.textContent=e.message;error.scrollIntoView({block:'nearest'});return false}
 })
 const ready=possible.findIndex(m=>m===workspace.defaultModel||cloudModel(m)&&hasKey(provider(m))||provider(m)==='On device'&&typeof deviceAdvice!=='undefined'&&!!deviceAdvice?.models?.includes(m))
 if(ready>0)$('writerModel').value=String(ready)
 $('writerModel').onchange=()=>{
   const m=possible[+$('writerModel').value],name=providerName(provider(m))
   $('writerNote').textContent=m===models[0]?'No model is connected yet. The test panel helps you set one up.':provider(m)==='On device'?(typeof deviceAdvice!=='undefined'&&deviceAdvice?.models?.includes(m)?'Installed on this computer. Runs free.':'Runs free on this computer. It isn’t installed yet; the test panel offers to set it up.'):cloudModel(m)&&!hasKey(provider(m))?name+' isn’t connected yet. You can still create the agent; the test panel asks for the key before the first message.':'Sends questions and matching notes to '+name+' when you test. Charges may apply.'
 }
 $('writerModel').onchange()
 $('cancel').textContent='Back'
 $('cancel').onclick=()=>d.kit&&!d.kit.custom?templates():describeBuild(d.goal)
 const preview=()=>{
   $('flowPreview').textContent=['Chat input',...(d.kit?['Decision']:[]),...previewSteps(d.steps).map(stepName),...($('needsReview').checked?['Human approval']:[]),'Chat output'].join(' → ')
   $('scopeReview').innerHTML=gapNotice(gaps,$('needsReview').checked)
   $('confirm').textContent='Create and try'
   $('addWriter').hidden=!d.steps.some(k=>['Search notes','News search'].includes(k))||d.steps.includes('AI response')||d.steps.length>=8
   $('addNotes').hidden=!d.steps.includes('Search notes')
   $('addModel').hidden=!d.steps.includes('AI response')
   $('limits').textContent=(d.steps.includes('News search')?'Google News receives your public topic and returns up to five headlines from the last seven days. No API key required. ':'')+(d.steps.some(k=>d.connections.has(k))?'Connected tools send the previous step’s output to the configured MCP server. ':'')+(d.steps.some(k=>['Weather','Wikipedia'].includes(k))?'Online lookups send their input to a public service. ':'')+(d.steps.includes('Search notes')?(d.steps.some((k,i)=>k==='Search notes'&&d.steps[i+1]==='AI response')?'The AI agent receives your question and matching notes together. ':'Search returns matching passages. Add an Agent step for a written answer. '):'')+(d.kit?'':'This quick draft goes by keywords and can miss parts of your request. ')+'Only these steps run. To send answers to Slack, Teams or email, add an Action block on the canvas.'
   $('addAction').disabled=d.steps.length>=8
 }
 function render(){
   $('buildSteps').innerHTML=d.steps.map((kind,i)=>'<div class="buildRow"><label class="field">Step '+(i+1)+'<select>'+kinds.map(k=>'<option value="'+esc(k)+'" '+(k===kind?'selected':'')+'>'+esc(stepName(k))+'</option>').join('')+'</select></label><button aria-label="Remove step '+(i+1)+'" '+(!d.kit&&d.steps.length===1?'disabled':'')+'>'+icon('Trash2',16)+'</button></div>').join('')
   $('buildSteps').querySelectorAll('.buildRow').forEach((row,i)=>{
     const a=d.profiles[i]
     if(d.steps[i]==='AI response'&&a){
       const panel=document.createElement('details')
       panel.innerHTML='<summary>Step '+(i+1)+' &middot; '+esc(a.name||'Writer')+' settings</summary>'
       for(const [key,title] of [['name','Agent name'],['role','Role'],['instructions','Step instructions']]){
         const label=document.createElement('label'),field=document.createElement(key==='instructions'?'textarea':'input')
         label.className='field';label.textContent=title
         field.value=a[key];field.maxLength=key==='instructions'?1500:key==='role'?100:50
         field.oninput=()=>{a[key]=field.value.trim();if(key==='name')panel.firstChild.textContent='Step '+(i+1)+' - '+(a.name||'Writer')+' settings'}
         label.append(field);panel.append(label)
       }
       row.after(panel)
     }
     row.querySelector('select').onchange=e=>{d.steps[i]=e.target.value;d.profiles[i]=e.target.value==='AI response'?{name:'Writer',role:'Writing assistant',instructions:''}:null;render()}
     row.querySelector('button').onclick=()=>{d.steps.splice(i,1);d.profiles.splice(i,1);render()}
   })
   preview()
 }
 if(d.tests?.length){
   const section=document.createElement('details')
   section.innerHTML='<summary>Suggested tests ('+d.tests.length+') &middot; review before using</summary><p>Expected text must appear exactly. Clear an input to omit a test. You can change the checks in Test settings.</p>'
   for(const t of d.tests)for(const key of ['input','expected']){
     const label=document.createElement('label'),field=document.createElement('input')
     label.className='field';label.textContent=key==='input'?'Test input':'Expected text'
     field.value=t[key];field.oninput=()=>t[key]=field.value.trim()
     label.append(field);section.append(label)
   }
   $('buildError').before(section)
 }
 $('needsReview').onchange=preview
 $('addWriter').onclick=()=>{d.profiles[d.steps.length]={name:'Writer',role:'Writing assistant',instructions:''};d.steps.push('AI response');render();$('writerModel').focus()}
 $('addAction').onclick=()=>{d.profiles[d.steps.length]={name:'Writer',role:'Writing assistant',instructions:''};d.steps.push('AI response');render()}
 $('sourceFile').onchange=async e=>{
   const file=e.target.files[0],error=$('buildError'),notes=$('sourceNotes'),button=$('confirm')
   if(!file)return
   button.disabled=true
   try{notes.value=await readNotes(file);error.textContent=''}catch(err){error.textContent=err.message}finally{button.disabled=false}
 }
 render()
 $('modal').scrollTop=0
}

function setupGaps(goal){
 const services=['Shopify','Slack','Salesforce','HubSpot','Zendesk','Jira','Stripe','Gmail','Outlook','Microsoft Teams','SharePoint','Google Drive','Google Sheets','SAP','ServiceNow','WhatsApp','Discord','Notion','QuickBooks','PostgreSQL','MySQL','GitHub']
 const gaps=services.filter(s=>new RegExp('\\b'+s+'\\b','i').test(goal)).map(s=>s+' connection')
 if(/\b(?:daily|weekly|hourly|monthly|every (?:day|week|month|monday)|monitor\w*)\b/i.test(goal))gaps.push('Scheduled runs')
 // Its own mailbox, rather than a message pasted into the chat.
 if(!gaps.some(g=>/^(Gmail|Outlook) /.test(g))&&(/\b(?:inbox|mailbox)\b/i.test(goal)||/\b(?:read|check|watch|monitor|fetch|go through|triage|sort|answer|reply to|respond to)\b(?: \w+){0,4} (?:e-?mails)\b/i.test(goal)))gaps.push('Reading your mailbox')
 // Sending, not writing: "draft a reply email" is the agent's own answer; "email it to the team" goes to someone.
 if(/\b(?:notify|forward|escalate|send)\b|\b(?:e-?mail|message|text) (?:it|them|to|him|her|me|us|my|our|their|everyone|every)\b|\be-?mail (?:the|a|an|this|that) (?:[\w-]+ ){0,4}to\b|\b(?:it|they|each|repl(?:y|ies)|answers?|messages?|drafts?|e-?mails?) (?:is|are|gets?) (?:sent|forwarded|posted)\b|\bpost (?:[\w-]+ ){0,3}(?:to|in|on) (?:slack|teams|discord|telegram|whatsapp|(?:a|the|our|my) channel|#)/i.test(goal))gaps.push('Automatic delivery to another person')
 if(/\b(?:uncertain|unsure|if|when|unless|confidence|escalat\w*)\b/i.test(goal)&&/\b(?:approv\w*|review|escalat\w*|manager|supervisor)\b/i.test(goal))gaps.push('Conditional escalation')
 if(/\b(?:order status|track (?:an |my )?order|check (?:the )?inventory)\b/i.test(goal))gaps.push('Live order or inventory lookup')
 if(/\b(?:payment|charge a card|issue (?:a )?refund|book (?:a )?\w+)\b/i.test(goal))gaps.push('Transaction or booking')
 return gaps
}
function gapNotice(gaps,review){
 if(!Array.isArray(gaps)||!gaps.length)return ''
 const tips={'Reading your mailbox':'The agent works on the text you paste. To let it read email, connect Google or Microsoft 365 under Settings → Keys & connections → Accounts.',
   'Scheduled runs':'After publishing, add a schedule under Deployments → Automations. An agent that waits for approval can’t run on a schedule.',
   'Automatic delivery to another person':'After creating, add an Action step to post to Slack or Teams, send an email or call a webhook.',
   'Conditional escalation':'After creating, add a Human approval step, or a Decision block that routes hard cases to an Action step.',
   'Live order or inventory lookup':'After creating, connect your order system with a Tools → HTTP API block.',
   'Transaction or booking':'Studio agents don’t take payments or bookings on their own. Use an Action step with a webhook to hand these to your own system.'}
 const tip=g=>tips[g]||(/^(Gmail|Outlook|Microsoft Teams|SharePoint|Google Drive|Google Sheets|Jira|GitHub|Notion) connection$/.test(g)?'After creating, connect it under Settings → Keys & connections → Accounts and add its tools to the agent.':
   /^(PostgreSQL|MySQL) connection$/.test(g)?'After creating, connect it under Settings → Keys & connections → Databases.':/ connection$/.test(g)?'After creating, connect it with a Tools → HTTP API or MCP block, or an Action step.':'')
 return '<div class="scopeNotice"><strong>Not built automatically</strong><p>These parts of your request need another step.</p><ul>'+gaps.filter(g=>typeof g==='string').map(g=>'<li><b>'+esc(g)+'</b>'+(tip(g)?' · '+esc(tip(g)):'')+'</li>').join('')+'</ul>'+(review?'<p>Review pauses every answer for the person using the chat.</p>':'')+'</div>'
}

// The steps as buildGraph builds them: two or more lookups become one agent that writes the answer and searches the notes.
function previewSteps(steps){
 const lookups=steps.filter(k=>lookupKinds.includes(k))
 if(lookups.length<2)return steps
 const out=[]
 steps.forEach((k,i)=>{
   if(lookupKinds.includes(k)){if(k===lookups[0])out.push('Agent ('+lookups.join(', ')+(steps.includes('Search notes')?', knowledge base':'')+')');return}
   if(k==='Search notes'||k==='AI response'&&steps.slice(0,i).some(m=>lookupKinds.includes(m))&&!steps.slice(i+1).includes('AI response'))return
   out.push(k)
 })
 return out
}
// The wizard's steps under the names of the blocks they become on the canvas.
const stepName=k=>({'Search notes':'Knowledge base','AI response':'Agent'})[k]||k
// Tools that look things up. The Quick draft connects two or more of them to one agent.
const lookupKinds=['Weather','Wikipedia','News search','Currency','Date and time','Calculator','Table','Read web page']
const planKinds=['Search notes','News search','Weather','Wikipedia','Currency','Date and time','Calculator','Table','Read web page','AI response']
// Models already installed on this computer, the recommended one first; the one Studio recommends installing when there is none.
function installedHere(){
 const advice=typeof deviceAdvice==='undefined'?null:deviceAdvice
 return advice?.models?.length?[...new Set([advice.installed&&'device:'+advice.installed,...advice.models].filter(Boolean))]:advice?.recommended?['device:'+advice.recommended]:[]
}
function planningModels(){
 return [...new Set([workspace.defaultModel,...(workspace.presets||[]).map(p=>p.model),...workspace.projects.flatMap(p=>p.nodes.filter(n=>n.type==='agent').map(n=>n.model)),...installedHere(),...newestLive.values()].filter(m=>m&&m!==models[0]))]
}
function planningControls(source=null){
 // Only models that can run now: cloud models with a key, and the model on this computer.
 const options=planningModels().filter(m=>provider(m)==='On device'?deviceAdvice?.models?.includes(m):!source?.offline&&cloudModel(m)&&modelConnected(m)),root=document.createElement('div')
 root.innerHTML='<label class="field">Draft the steps with<select id="planWith"><option value="">Quick draft · no AI needed</option>'+options.map((m,i)=>'<option value="'+(i+1)+'">AI draft · '+esc(modelLabel(m))+'</option>').join('')+'</select></label><p id="planHint"></p>'+(options.length?'':'<button class="ghost" id="planSetup">Connect a model for AI drafts</button>')
 if(source){
   root.querySelector('option').remove()
   root.insertAdjacentHTML('beforeend','<label class="check"><input type="checkbox" id="allowResources">Suggest additional tools and saved blocks</label>')
 }
 else root.insertAdjacentHTML('beforeend','<label class="field" id="modeLabel">How should the agents work?<select id="designMode"><option value="">Automatic</option>'+Object.entries(designModes).map(([key,name])=>'<option value="'+key+'">'+name+'</option>').join('')+'</select></label><label id="designFileLabel" class="field">Reference document (optional)<input type="file" id="designFile" accept="'+noteAccept+'"><small>Only the filename goes to the designer. The agent can use the document during runs.</small></label>')
 $('buildError').before(root)
 const choice=$('planWith'),hint=$('planHint'),goal=$('goal'),submit=$('confirm')
 // With a model ready, it drafts the steps: one with a key, else the one on this computer. Quick draft stays one click away.
 // The smallest test model cannot plan.
 const cloud=options.findIndex(m=>cloudModel(m)&&hasKey(provider(m)))
 const ready=options.includes(workspace.defaultModel)?options.indexOf(workspace.defaultModel):cloud>=0?cloud:options.findIndex(m=>provider(m)==='On device'&&!/0\.5B/i.test(m))
 choice.closest('label').hidden=!options.length
 if(ready>=0)choice.value=String(ready+1)
 choice.onchange=()=>{
   const m=options[+choice.value-1]
   hint.hidden=!m&&!source
   hint.textContent=!m?'':provider(m)==='On device'?'Your description will be processed on this computer.':'Generate sends your description to '+provider(m)+'. Charges may apply. Exclude private data.'
   if(!source)$('designFileLabel').hidden=$('modeLabel').hidden=!m
   if(m&&cloudModel(m))hint.textContent='Sends your request, resource names and descriptions'+(source?', agent instructions and any selected run summary':'')+' to '+provider(m)+'. Charges may apply.'
   if(source&&!m)hint.textContent='Connect a model before requesting changes.'
   submit.disabled=!!source&&!m
   submit.textContent=source?'Suggest changes':m?'Generate AI plan':'Preview workflow'
 }
 choice.addEventListener('change',()=>{$('buildError').textContent=''})
 choice.onchange()
 if($('planSetup'))$('planSetup').onclick=()=>{
   const previous=goal.value
   $('modal').addEventListener('close',()=>source?improveDesign(previous):describeBuild(previous),{once:true})
   setupModel(null)
 }
 root.plan=async()=>{
   const model=options[+choice.value-1],input=goal.value.trim()
   if(!model)return
   const cancel=new AbortController()
   $('modal').addEventListener('close',()=>cancel.abort(),{once:true})
   root.parentElement.querySelectorAll('button,input,textarea,select').forEach(b=>b.disabled=true)
   submit.disabled=true;submit.textContent='Planning…';$('buildError').textContent=''
   try{
     const trace=source&&$('includeTrace')?.checked?traces[0].steps.map(e=>({name:e.name,status:e.status,tools:e.tools?.map(t=>t.name)})):null
     const options={goal:input,model,catalog:source&&!$('allowResources').checked?[]:designCatalog(),mode:$('designMode')?.value||'',source,trace}
     const file=$('designFile')?.files[0]
     if(file)options.catalog.unshift({key:'Uploaded document',name:file.name,description:'User-provided reference document: '+file.name,block:{type:'knowledge',name:file.name,value:await readNotes(file)}})
     const result=await requestDesign(options,AbortSignal.any([cancel.signal,AbortSignal.timeout(180000)]),submit)
     if(root.isConnected&&!cancel.signal.aborted)previewDesign(result,options)
   }catch(e){
     if(!root.isConnected||cancel.signal.aborted)return
     const error=$('buildError')
     error.textContent=e.name==='TimeoutError'?'Planning took too long. Your description is still here.':e.message
     if(!source&&!$('designFile')?.files.length){
       const fallback=document.createElement('button')
       fallback.id='quickFallback';fallback.className='outline full';fallback.textContent='Preview a quick draft without AI'
       fallback.onclick=()=>{choice.value='';choice.onchange();submit.click()}
       error.append(fallback)
     }
     error.scrollIntoView({block:'nearest'})
   }
   finally{if(root.isConnected){root.parentElement.querySelectorAll('button,input,textarea,select').forEach(b=>b.disabled=false);submit.disabled=false;choice.onchange()}}
 }
 return root
}

function serverOrigin(value){
 const url=new URL(value.trim())
 const dev=['localhost','127.0.0.1','[::1]'].includes(url.hostname)&&url.protocol==='http:'
 if(!dev&&url.protocol!=='https:'||url.username||url.password||url.pathname!=='/'||url.search||url.hash)throw Error('Invalid server address')
 return url.origin
}
function servers(){
 return Array.isArray(workspace.destinations)?workspace.destinations:[]
}
// open: 'api' or 'servers' expands that section, for callers that send people here for one thing.
function connections(onReturn,open){
 const connected=[...['Anthropic','Gemini','OpenAI','DeepSeek','OpenRouter','Hugging Face'].filter(hasKey).map(providerName),...[...customEndpoints].map(n=>n.replace(/_/g,' ')+' (custom endpoint)')]
 dialog('Keys & connections','<div id="connectionHub"><h3>AI models</h3><p>'+(connected.length?'Connected: '+esc(connected.join(', '))+'.':'No cloud model keys yet. Models on this computer need none.')+(workspace.defaultModel?' New agents use '+esc(modelLabel(workspace.defaultModel))+'.':'')+'</p><p>'+(diskSession?'Keys you choose to remember are encrypted for your account on this computer.':'Keys last until you reload Studio.')+'</p><button class="outline" id="hubModels">'+(connected.length?'Change models or keys':'Connect a model')+'</button>'+'<details class="hubSection" '+(open==='services'?'open':'')+'><summary>Search and data services</summary><p>Optional keys for services agents use. Without one, a service still works with lower limits.</p><div id="serviceList"></div></details>'+(diskSession?'<details class="hubSection" '+(open==='api'?'open':'')+'><summary>Slack, Teams, email and APIs</summary><p>Hosts your HTTP tools may call, and their secrets. Secrets are never saved in projects.</p><label class="field">Approved hosts<textarea id="apiHosts" rows="3" placeholder="api.example.com&#10;hooks.slack.com"></textarea><small>One per line, *.example.com includes subdomains.</small></label><button class="outline" id="saveHosts">Save hosts</button><div id="credList"></div><details><summary>Add a secret</summary><label class="field">Name<input id="credName" maxlength="40" placeholder="CRM"><small>Used as the credential name in tools.</small></label><label class="field">Header<input id="credHeader" maxlength="60" placeholder="X-API-Key"><small>Optional, Bearer token in Authorization if blank.</small></label><label class="field">Secret<input id="credSecret" type="password" autocomplete="off"></label><button class="outline" id="saveCred">Save secret</button></details><p id="apiStatus" role="status"></p></details>':'')+'<details class="hubSection" '+(open==='mcp'?'open':'')+'><summary>MCP servers</summary><p>Connect MCP servers, then import the tools your agents may use. Addresses and tokens stay on this computer and are never saved in projects.</p>'+(diskSession?'<div id="mcpList"></div><details><summary>Add an MCP server</summary><label class="field">Name<input id="mcpName" maxlength="40" placeholder="GITHUB"><small>Letters, numbers or _.</small></label><label class="field">Connects through<select id="mcpKind"><option value="url">A web address (Streamable HTTP)</option><option value="command">A program on this computer (stdio)</option></select></label><div id="mcpUrlFields"><label class="field">Address<input id="mcpUrl" type="url" placeholder="https://mcp.example.com/mcp"></label><label class="field">Token<input id="mcpToken" type="password" autocomplete="off"><small>Optional, sent as a Bearer token. Leave it empty to sign in if the server asks.</small></label></div><div id="mcpCommandFields" hidden><label class="field">Command<input id="mcpCommand" autocomplete="off" placeholder="npx -y @modelcontextprotocol/server-filesystem C:/Shared"><small>The program and its arguments.</small></label><label class="field">Variables<textarea id="mcpEnv" rows="2" autocomplete="off" placeholder="GITHUB_PERSONAL_ACCESS_TOKEN=..."></textarea><small>Optional, KEY=value per line, saved encrypted.</small></label><p class="hint">Studio starts the program when an agent first uses it and stops it after ten idle minutes. It runs with your account’s access, so add only servers you trust. npx works without installing Node: Studio downloads npm the first time. Python servers run with uvx once uv is installed.</p></div><button class="outline" id="saveMcp">Save server</button></details>':'<p>Start the Studio server to set this up.</p>')+'<button id="hubDiscover" class="outline">Import tools</button><p id="mcpStatus" role="status"></p></details>'+
   accountsSection(open)+'<details class="hubSection" '+(open==='databases'?'open':'')+'><summary>Databases</summary><p>Let agents look up data in PostgreSQL, MySQL or MariaDB, SQL Server or SQLite. Connection strings stay encrypted on this computer and are never saved in projects. Agents only read, in a read-only transaction, unless you allow changes.</p>'+
   (diskSession?'<div id="dbList"></div><details><summary>Add a database</summary><label class="field">Name<input id="dbName" maxlength="40" placeholder="SALES"><small>Letters, numbers or _.</small></label>'+
     '<label class="field">Connection string, or the full path of a SQLite file<input id="dbUrl" type="password" autocomplete="off" placeholder="postgres://reader:password@db.example.com:5432/sales"></label>'+
     '<p class="hint">Examples: postgres://user:password@host:5432/name?sslmode=require · mysql://user:password@host:3306/name · sqlserver://user:password@host:1433/name · C:/Data/shop.db. Studio downloads the driver the first time. Use a database user that may only read what agents need.</p>'+
     '<label class="check"><input type="checkbox" id="dbWrite"> Allow tools that change data · each change waits for the agent\'s Approvals setting</label><button class="outline" id="saveDb">Save and test</button></details>':
     '<p>Start the Studio server to set this up.</p>')+
   '<button id="hubDatabaseTools" class="outline">Add database tools</button><p id="dbStatus" role="status"></p></details><details class="hubSection" '+(open==='servers'?'open':'')+'><summary>Deployment servers</summary><p>Save the address only. Deploy checks the server with a token before you can replace a workflow.</p><div id="destList"></div><label class="field">Name<input id="destName" maxlength="50" placeholder="Staging"></label><label class="field">Server address<input id="destOrigin" type="url" placeholder="https://agent.example.com"></label><button class="outline" id="saveDest">Save server</button><p id="destError" role="alert"></p></details></div>')
 if(typeof onReturn==='function'){
   const back=document.createElement('button')
   back.className='outline full';back.textContent='Return to server check';back.onclick=onReturn
   $('connectionHub').prepend(back)
 }
 $('hubModels').onclick=()=>setupModel(null)
 serviceSettings()
 if($('apiHosts'))apiConnections()
 if($('mcpList'))mcpConnections()
 if($('dbList'))databaseConnections()
 if($('acctList'))accountConnections()
 $('hubAccountTools').onclick=()=>accountTools()
 $('hubDiscover').onclick=()=>importMcpTools()
 $('hubDatabaseTools').onclick=()=>databaseTools()
 function render(){
   $('destList').replaceChildren()
   servers().forEach((s,i)=>{
     const row=document.createElement('div')
     row.className='resourceLine'
     row.innerHTML='<b>'+esc(s.name)+'<br><small>'+esc(s.origin)+'</small></b><button class="outline">Remove</button>'
     row.querySelector('button').onclick=()=>{workspace.destinations.splice(i,1);persistProjects();render()}
     $('destList').append(row)
   })
 }
 $('saveDest').onclick=()=>{
   const name=$('destName').value.trim(),error=$('destError')
   let origin
   try{origin=serverOrigin($('destOrigin').value)}catch{error.textContent='Use HTTPS or a loopback server without paths, query strings or credentials.';return}
   if(!name||servers().some(s=>s.origin===origin||s.name.toLowerCase()===name.toLowerCase())){error.textContent='Choose a unique name and address.';return}
   workspace.destinations=[...servers(),{name,origin}]
   persistProjects();render();$('destName').value=$('destOrigin').value=error.textContent=''
 }
 render()
}
// Desktop API hosts and secrets. The server keeps secrets; the page only sees names and header names.
async function apiConnections(){
 const status=$('apiStatus')
 async function call(body){
   const response=await fetch('/connections',{method:'POST',headers:studioHeaders(),body:JSON.stringify(body)})
   const data=await response.json().catch(()=>({error:'Start the latest Studio server and reload.'}))
   if(!response.ok)throw Error(data.error)
   return data
 }
 function render(data){
   if(!$('apiHosts'))return
   $('apiHosts').value=data.hosts.join('\n')
   $('credList').replaceChildren(...data.credentials.map(c=>{
     const row=document.createElement('div')
     row.className='resourceLine'
     row.innerHTML='<b>'+esc(c.name)+'<br><small>'+(c.kind==='email'?esc('Mailbox '+c.account):c.host?esc('Webhook at '+c.host):c.header?esc(c.header)+' header · saved':'Bearer token · saved')+'</small></b><button class="outline">Remove</button>'
     row.querySelector('button').onclick=()=>call({action:'forget',name:c.name}).then(d=>{render(d);status.textContent='Removed '+c.name+'.'},e=>status.textContent=e.message)
     return row
   }))
   if(data.serverHosts.length)status.textContent='Also approved by the server environment: '+data.serverHosts.join(', ')
 }
 try{render(await call({action:'list'}))}catch(e){status.textContent=e.message;return}
 // The list arrives after a moment; by then the person may have left this view.
 if(!$('saveHosts'))return
 $('saveHosts').onclick=()=>call({action:'hosts',hosts:$('apiHosts').value.split(/[\n,]/)}).then(d=>{render(d);status.textContent='Hosts saved.'},e=>status.textContent=e.message)
 $('saveCred').onclick=async()=>{
   try{
     const d=await call({action:'save',name:$('credName').value.trim(),header:$('credHeader').value.trim(),secret:$('credSecret').value.trim()})
     $('credName').value=$('credHeader').value=$('credSecret').value=''
     render(d);status.textContent='Secret saved.'
   }catch(e){status.textContent=e.message}
 }
}
