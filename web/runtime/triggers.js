// Triggers: a live agent starts by itself when a file arrives in a folder or an email arrives in Gmail, Outlook or any
// IMAP mailbox.
// In the browser and in a deployed agent the runtime files share one scope; in Node each loads what it uses.
// Each trigger is {name, kind: 'folder', folder, message} or {name, kind: 'email', service: 'google'|'microsoft'|'imap',
// words, message}. The run gets the message, then the file attached or the email's text. Results go to the
// transcripts or Automatic runs, like schedules; Action steps can send them on.
if(typeof connectorInbox!=='function'&&typeof require==='function')var {connectorInbox}=require('./connectors')
if(typeof imapNewMail!=='function'&&typeof require==='function')var {imapNewMail,parseEmail}=require('./imap')
function checkTriggers(list){
 if(list==null)return undefined
 if(!Array.isArray(list)||list.length>10)throw Error('Add up to ten triggers.')
 const names=new Set()
 return list.map((t,i)=>{
   if(!t||typeof t!=='object'||!['folder','email'].includes(t.kind))throw Error('Choose what starts trigger '+(i+1)+'.')
   const name=String(t.name||'').trim().slice(0,60)||(t.kind==='folder'?'New file':'New email')+(i?' '+(i+1):'')
   if(names.has(name.toLowerCase()))throw Error('Give each trigger its own name.')
   names.add(name.toLowerCase())
   const message=typeof t.message==='string'?t.message.trim():''
   if(message.length>4000)throw Error('Keep the message of '+name+' to 4,000 characters.')
   const out={name,kind:t.kind,message:message||(t.kind==='folder'?'A new file arrived. Work on it.':'A new email arrived. Work on it.')}
   if(t.kind==='folder'){
     const folder=typeof t.folder==='string'?t.folder.trim():''
     if(folder.length>500)throw Error('Shorten the folder of '+name+'.')
     if(folder&&!/^(?:[A-Za-z]:[\\/]|\\\\|\/)/.test(folder))throw Error('Give the full path of the folder for '+name+', such as C:\\Users\\you\\Invoices or /home/you/invoices.')
     if(folder)out.folder=folder
   }else{
     if(!['google','microsoft','imap'].includes(t.service))throw Error('Choose Gmail, Outlook or another mailbox for '+name+'.')
     out.service=t.service
     const words=typeof t.words==='string'?t.words.trim():''
     if(words.length>200)throw Error('Use up to 200 characters of words for '+name+'.')
     if(words)out.words=words
   }
   return out
 })
}
// The folder a trigger watches on this computer, or on a server: WATCH_<NAME>_FOLDER, else inbox/<name> in its data
// folder.
function triggerSlug(t){return String(t.name).toUpperCase().replace(/[^A-Z0-9]+/g,'_').replace(/^_+|_+$/g,'').slice(0,40)||'TRIGGER'}
// Media types by file extension, for the files a folder trigger attaches.
const triggerTypes={pdf:'application/pdf',png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',webp:'image/webp',gif:'image/gif',
 csv:'text/csv',tsv:'text/tab-separated-values',txt:'text/plain',md:'text/markdown',json:'application/json',xml:'application/xml',html:'text/html',htm:'text/html',
 xlsx:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',docx:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
 pptx:'application/vnd.openxmlformats-officedocument.presentationml.presentation',mp3:'audio/mpeg',wav:'audio/wav',m4a:'audio/mp4',ogg:'audio/ogg',webm:'audio/webm'}
// Starts the triggers; run({message, attachments, source, mail}) does the work (mail: an email's sender wrote part of it) and runs finish one at a time per trigger.
// options: state {get(key), set(key, value)} remembers handled files and emails across restarts; env and store give
// the account sign-in; folderFor(trigger) is the folder to watch; seconds sets how often folders (10) and inboxes (60)
// are checked; report(trigger, error) hears problems; accepts lists what the agent takes besides text (images, pdf,
// files, audio), for the files attached to emails from an IMAP mailbox. Returns a function that stops them.
function startTriggers(list,run,{state,env={},store,folderFor=t=>t.folder,seconds={folder:10,email:60},accepts=[],report=(t,e)=>console.error('Trigger "'+t.name+'": '+e.message)}={}){
 const fs=require('node:fs'),path=require('node:path')
 const timers=[]
 let stopped=false
 for(const t of list||[]){
   const key=t.kind+':'+t.name
   let busy=false,lastError=''
   const problem=e=>{if(e.message!==lastError){lastError=e.message;report(t,Error((typeof hideSecrets==='function'?hideSecrets:require('./security').hideSecrets)(String(e.message))))}}
   const tick=async()=>{
     if(busy||stopped)return
     busy=true
     try{await (t.kind==='folder'?checkFolder:t.service==='imap'?checkMailbox:checkInbox)();lastError=''}
     catch(e){problem(e)}
     finally{busy=false}
   }
   // Files already in the folder when the trigger starts are left alone. A new file runs once it stops changing.
   const growing=new Map()
   async function checkFolder(){
     const dir=folderFor(t)
     if(!dir)throw Error('Choose the folder to watch.')
     fs.mkdirSync(dir,{recursive:true})
     const files=fs.readdirSync(dir,{withFileTypes:true}).filter(e=>e.isFile()&&!/^(?:\.|~\$)|\.(?:tmp|part|crdownload|download)$/i.test(e.name)).map(e=>{
       const s=fs.statSync(path.join(dir,e.name));return {name:e.name,sig:s.size+':'+Math.round(s.mtimeMs),size:s.size}
     })
     const saved=state?.get(key)
     if(!saved){state?.set(key,{seen:Object.fromEntries(files.map(f=>[f.name,f.sig]))});return}
     const seen=saved.seen||{}
     for(const f of files){
       if(stopped)return
       if(seen[f.name]===f.sig)continue
       if(growing.get(f.name)!==f.sig){growing.set(f.name,f.sig);continue}
       growing.delete(f.name)
       seen[f.name]=f.sig
       const names=Object.keys(seen)
       if(names.length>5000)for(const old of names.slice(0,names.length-5000))delete seen[old]
       state?.set(key,{seen})
       const type=triggerTypes[f.name.split('.').pop().toLowerCase()]
       const source=t.name+' · '+f.name
       if(f.size>25e6){await run({message:'',source,error:f.name+' is larger than 25 MB, so it was not sent to the agent.'});continue}
       if(!type){await run({message:'',source,error:f.name+' is not a file type the agent can read.'});continue}
       await run({message:t.message+'\n\nNew file: '+f.name,attachments:[{name:f.name,type,data:fs.readFileSync(path.join(dir,f.name)).toString('base64')}],source})
     }
   }
   // Emails that arrive after the trigger starts, with all of its words when it has any.
   async function checkInbox(){
     const saved=state?.get(key)
     if(!saved){state?.set(key,{since:Date.now(),ids:[]});return}
     const found=await connectorInbox(env,t.service,saved.since,undefined,store)
     const words=String(t.words||'').toLowerCase().split(/\s+/).filter(Boolean)
     for(const m of found){
       if(stopped)return
       if(saved.ids.includes(m.id))continue
       saved.ids=[...saved.ids,m.id].slice(-200);saved.since=Math.max(saved.since,m.at)
       state?.set(key,saved)
       const text=m.text.toLowerCase()
       if(words.length&&!words.every(w=>text.includes(w)))continue
       await run({mail:true,message:t.message+'\n\n'+m.text,source:t.name+' · '+(m.subject||'(no subject)').slice(0,80)})
     }
   }
   // Any mailbox over IMAP, from WATCH_<NAME>_IMAP. Mail stays unread; the last UID read is remembered.
   async function checkMailbox(){
     const setting='WATCH_'+triggerSlug(t)+'_IMAP',url=env[setting]
     if(!url)throw Error('Set '+setting+' to the mailbox of '+t.name+', such as imaps://user:password@imap.example.com.')
     const saved=state?.get(key)?.imap
     const r=await imapNewMail(url,saved)
     if(!saved||saved.validity!==r.validity){state?.set(key,{imap:{validity:r.validity,uid:r.uid}});return}
     const words=String(t.words||'').toLowerCase().split(/\s+/).filter(Boolean)
     const kind=typeof attachmentKind==='function'?attachmentKind:require('./attachments').attachmentKind
     for(const m of r.messages){
       if(stopped)return
       state?.set(key,{imap:{validity:r.validity,uid:m.uid}})
       if(!m.raw){await run({message:'',source:t.name,error:'An email of '+Math.round(m.size/1e6)+' MB is larger than 25 MB, so it was not sent to the agent.'});continue}
       const mail=parseEmail(m.raw)
       const text=['From: '+mail.from,mail.to&&'To: '+mail.to,'Date: '+mail.date,'Subject: '+mail.subject].filter(Boolean).join('\n')+'\n\n'+mail.text.slice(0,15000)
       if(words.length&&!words.every(w=>text.toLowerCase().includes(w)))continue
       // Attached files go along when the agent takes them; the others are named in the message.
       const typed=mail.attachments.map(a=>({...a,type:a.type==='application/octet-stream'&&triggerTypes[a.name.split('.').pop().toLowerCase()]||a.type}))
       const sent=[],skipped=[]
       for(const a of typed)(accepts.includes(kind(a.type))&&sent.length<10&&sent.reduce((n,x)=>n+x.data.length,0)+a.data.length<=25e6?sent:skipped).push(a)
       const note=skipped.length?'\n\nAlso attached, not sent to the agent: '+skipped.map(a=>a.name).join(', '):''
       await run({mail:true,message:t.message+'\n\n'+text+note,...(sent.length?{attachments:sent.map(a=>({name:a.name,type:a.type,data:a.data.toString('base64')}))}:{}),source:t.name+' · '+(mail.subject||'(no subject)').slice(0,80)})
     }
   }
   const every=(t.kind==='folder'?seconds.folder:seconds.email)*1000
   tick()
   const timer=setInterval(tick,every);timer.unref?.()
   timers.push(timer)
 }
 return ()=>{stopped=true;timers.forEach(clearInterval)}
}
// Remembered trigger progress in a JSON file, written atomically.
function triggerState(file){
 const fs=require('node:fs')
 let data
 const load=()=>{if(!data){try{data=JSON.parse(fs.readFileSync(file,'utf8'))}catch{data={}}}return data}
 return {
   get:key=>load()[key],
   set(key,value){
     load()[key]=value
     try{fs.mkdirSync(require('node:path').dirname(file),{recursive:true});fs.writeFileSync(file+'.tmp',JSON.stringify(data),{mode:0o600});fs.renameSync(file+'.tmp',file)}
     catch(e){console.error('Could not save trigger progress: '+e.message)}
   }
 }
}
if(typeof module!=='undefined')module.exports={checkTriggers,startTriggers,triggerState,triggerSlug,triggerTypes}
