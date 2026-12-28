// Connected accounts: Google (Drive, Gmail), Microsoft 365 (OneDrive, SharePoint, Outlook), Notion, Jira and
// Confluence (Atlassian), and GitHub. Agents use them through tools whose runs are {kind:'connector', service, operation}.
// The same code runs on the Studio server and in deployed agents, reading the same settings:
//   Google      STUDIO_GOOGLE_CLIENT_ID, STUDIO_GOOGLE_CLIENT_SECRET, STUDIO_GOOGLE_REFRESH_TOKEN
//   Microsoft   STUDIO_MICROSOFT_CLIENT_ID, STUDIO_MICROSOFT_REFRESH_TOKEN, optional STUDIO_MICROSOFT_TENANT
//   Notion      STUDIO_NOTION_TOKEN
//   Atlassian   STUDIO_ATLASSIAN_URL (https://your-site.atlassian.net), STUDIO_ATLASSIAN_EMAIL, STUDIO_ATLASSIAN_TOKEN
//   GitHub      GITHUB_TOKEN
// Google and Microsoft sign in with OAuth: the refresh token gives short-lived access tokens, kept in memory. A new
// refresh token from Microsoft is handed to store.save, so it outlives the old one. Node only.
if(typeof attachedFileText!=='function'&&typeof require==='function')var {attachedFileText,htmlDocumentText}=require('./attachments')
if(typeof readPdfText!=='function'&&typeof require==='function')var {readPdfText}=require('./pdf')

// Everything is inside one function, so its helpers stay out of the scope the runtime files share.
var {connectorServices,connectorOAuth,connectorScopes,connectorManifests,connectorRequirements,connectorRequest,connectorTokenStore,connectorInbox,microsoftTenant,adfText,adf}=(function(){
const connectorLimit=15000
const str=(description,extra={})=>({type:'string',description,...extra})
// Each service, the settings it needs and what its tools do. scope says which permission the operation needs when
// the account signs in with OAuth.
const connectorServices={
 google:{name:'Google',settings:['STUDIO_GOOGLE_CLIENT_ID','STUDIO_GOOGLE_CLIENT_SECRET','STUDIO_GOOGLE_REFRESH_TOKEN'],operations:{
   drive_search:{name:'Google Drive search',scope:'drive',description:'Searches the files in Google Drive, including shared drives, by words in their name or content. Returns names, links and file IDs for Google Drive read.',
     inputs:{query:str('Words to look for in file names and content')},required:['query']},
   drive_read:{name:'Google Drive read',scope:'drive',description:'Reads the text of a Google Drive file: Google Docs, Sheets (first sheet, as CSV), Slides, PDF, Word, Excel, PowerPoint, text and CSV files.',
     inputs:{file:str('The file ID or link from Google Drive search')},required:['file']},
   gmail_search:{name:'Gmail search',scope:'gmail',description:'Searches Gmail with Gmail search syntax, such as "from:anna invoice newer_than:30d". Returns sender, subject, date, a snippet and the message ID.',
     inputs:{query:str('Gmail search, such as from:anna subject:invoice newer_than:7d')},required:['query']},
   gmail_read:{name:'Gmail read',scope:'gmail',description:'Reads one Gmail message: sender, recipients, date, subject and text.',
     inputs:{id:str('The message ID from Gmail search')},required:['id']},
   gmail_draft:{name:'Gmail draft',scope:'gmail.compose',effects:'write',description:'Saves an email as a draft in Gmail. It is not sent: the person reviews and sends it from Gmail.',
     inputs:{to:str('Recipients, separated by commas'),subject:str('Subject'),body:str('The text of the email')},required:['to','subject','body']}
 }},
 microsoft:{name:'Microsoft 365',settings:['STUDIO_MICROSOFT_CLIENT_ID','STUDIO_MICROSOFT_REFRESH_TOKEN'],operations:{
   files_search:{name:'OneDrive and SharePoint search',scope:'files',description:'Searches OneDrive and SharePoint files the person can open, by words in their name or content. Returns names, links and file IDs for OneDrive and SharePoint read.',
     inputs:{query:str('Words to look for')},required:['query']},
   files_read:{name:'OneDrive and SharePoint read',scope:'files',description:'Reads the text of a OneDrive or SharePoint file: Word, Excel, PowerPoint, PDF, text, CSV and HTML files.',
     inputs:{file:str('The file ID from OneDrive and SharePoint search, or the file’s link')},required:['file']},
   mail_search:{name:'Outlook search',scope:'mail',description:'Searches Outlook mail by words, a sender or a subject. Returns sender, subject, date, a preview and the message ID.',
     inputs:{query:str('Words to look for, such as invoice from:anna')},required:['query']},
   mail_read:{name:'Outlook read',scope:'mail',description:'Reads one Outlook message: sender, recipients, date, subject and text.',
     inputs:{id:str('The message ID from Outlook search')},required:['id']},
   mail_draft:{name:'Outlook draft',scope:'mail.write',effects:'write',description:'Saves an email as a draft in Outlook. It is not sent: the person reviews and sends it from Outlook.',
     inputs:{to:str('Recipients, separated by commas'),subject:str('Subject'),body:str('The text of the email')},required:['to','subject','body']}
 }},
 notion:{name:'Notion',settings:['STUDIO_NOTION_TOKEN'],operations:{
   notion_search:{name:'Notion search',description:'Searches the Notion pages and databases shared with the integration, by title. Returns titles, links and IDs for Notion read.',
     inputs:{query:str('Words in the title')},required:['query']},
   notion_read:{name:'Notion read',description:'Reads a Notion page as text, with its headings, lists, tables and sub-pages, or the rows of a Notion database.',
     inputs:{page:str('The page or database ID, or its link')},required:['page']}
 }},
 atlassian:{name:'Jira and Confluence',settings:['STUDIO_ATLASSIAN_URL','STUDIO_ATLASSIAN_EMAIL','STUDIO_ATLASSIAN_TOKEN'],operations:{
   jira_search:{name:'Jira search',description:'Finds Jira issues with JQL, such as project = SUP AND status != Done ORDER BY updated DESC. Returns keys, summaries, status and assignees.',
     inputs:{jql:str('A JQL query')},required:['jql']},
   jira_issue:{name:'Jira issue',description:'Reads one Jira issue: summary, status, people, dates, description and comments.',
     inputs:{key:str('The issue key, such as SUP-123')},required:['key']},
   jira_create:{name:'Jira create issue',effects:'write',description:'Creates a Jira issue.',
     inputs:{project:str('The project key, such as SUP'),summary:str('A one-line summary'),description:str('The description'),type:str('The issue type, such as Task, Bug or Story. Task when empty.')},required:['project','summary']},
   jira_comment:{name:'Jira comment',effects:'write',description:'Adds a comment to a Jira issue.',
     inputs:{key:str('The issue key, such as SUP-123'),comment:str('The comment')},required:['key','comment']},
   confluence_search:{name:'Confluence search',description:'Searches Confluence pages by their words. Returns titles, spaces, links, page IDs and an excerpt.',
     inputs:{query:str('Words to look for')},required:['query']},
   confluence_read:{name:'Confluence read',description:'Reads a Confluence page as text.',
     inputs:{page:str('The page ID or link')},required:['page']}
 }},
 github:{name:'GitHub',settings:['GITHUB_TOKEN'],operations:{
   github_search:{name:'GitHub issue search',description:'Searches GitHub issues and pull requests with GitHub search syntax, such as repo:owner/name is:open label:bug.',
     inputs:{query:str('GitHub search, such as repo:owner/name is:open crash')},required:['query']},
   github_issue:{name:'GitHub issue',description:'Reads a GitHub issue or pull request with its comments.',
     inputs:{repo:str('owner/name'),number:{type:'integer',description:'The issue or pull request number'}},required:['repo','number']},
   github_file:{name:'GitHub file',description:'Reads a file from a GitHub repository, or lists a folder.',
     inputs:{repo:str('owner/name'),path:str('The file or folder path, such as README.md or src'),ref:str('Optional branch, tag or commit')},required:['repo','path']},
   github_code_search:{name:'GitHub code search',description:'Searches code on GitHub, such as "parseConfig repo:owner/name". Returns files and links.',
     inputs:{query:str('GitHub code search')},required:['query']},
   github_create_issue:{name:'GitHub create issue',effects:'write',description:'Opens a GitHub issue.',
     inputs:{repo:str('owner/name'),title:str('The title'),body:str('The text')},required:['repo','title']},
   github_comment:{name:'GitHub comment',effects:'write',description:'Comments on a GitHub issue or pull request.',
     inputs:{repo:str('owner/name'),number:{type:'integer',description:'The issue or pull request number'},body:str('The comment')},required:['repo','number','body']}
 }}
}
// OAuth for the services that sign in: where to sign in, and the permissions each scope asks for.
const connectorOAuth={
 google:{authorize:'https://accounts.google.com/o/oauth2/v2/auth',token:'https://oauth2.googleapis.com/token',secret:true,
   scopes:{base:['openid','email'],drive:['https://www.googleapis.com/auth/drive.readonly'],gmail:['https://www.googleapis.com/auth/gmail.readonly'],'gmail.compose':['https://www.googleapis.com/auth/gmail.compose']},
   extra:{access_type:'offline',prompt:'consent',include_granted_scopes:'true'}},
 microsoft:{authorize:tenant=>'https://login.microsoftonline.com/'+tenant+'/oauth2/v2.0/authorize',token:tenant=>'https://login.microsoftonline.com/'+tenant+'/oauth2/v2.0/token',secret:false,
   scopes:{base:['offline_access','User.Read'],files:['Files.Read.All','Sites.Read.All'],mail:['Mail.Read'],'mail.write':['Mail.ReadWrite']},
   extra:{prompt:'select_account'}}
}
function connectorScopes(service,parts){
 const o=connectorOAuth[service]
 return [...new Set([...o.scopes.base,...parts.flatMap(p=>o.scopes[p]||[])])]
}
function microsoftTenant(env){const t=String(env.STUDIO_MICROSOFT_TENANT||'common').trim();return /^[\w.-]{1,100}$/.test(t)?t:'common'}

// The settings a tool needs in a deployment.
function connectorRequirements(service){return connectorServices[service]?.settings||[]}
// Tool files for the chosen operations of a service, as Studio adds them.
function connectorManifests(service,operations){
 const s=connectorServices[service]
 if(!s)throw Error('Unknown connected service.')
 return operations.filter(op=>s.operations[op]).map(op=>{
   const o=s.operations[op]
   return {sentinelTool:1,id:'connector.'+service+'.'+op.replace(/_/g,'-'),name:o.name,description:o.description,
     inputs:{type:'object',properties:o.inputs,...(o.required?{required:o.required}:{})},effects:o.effects||'read',runs:{kind:'connector',service,operation:op}}
 })
}

// ---- Access
const accessCache=new Map()
class ConnectorError extends Error{}
const oops=message=>new ConnectorError(message)
async function connectorAccess(env,service,signal,store){
 const need=k=>{const v=String(env[k]||'').trim();if(!v)throw oops(connectorServices[service].name+' is not connected. Connect it in Keys & connections'+(service==='github'?'':' or set '+k)+'.');return v}
 if(service==='notion')return {base:'https://api.notion.com/v1',headers:{Authorization:'Bearer '+need('STUDIO_NOTION_TOKEN'),'Notion-Version':'2022-06-28'}}
 if(service==='github')return {base:'https://api.github.com',headers:{Authorization:'Bearer '+need('GITHUB_TOKEN'),Accept:'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28','User-Agent':'Sentinel-Studio'}}
 if(service==='atlassian'){
   let site
   try{site=new URL(need('STUDIO_ATLASSIAN_URL'))}catch{throw oops('Set STUDIO_ATLASSIAN_URL to your Atlassian site, such as https://your-team.atlassian.net.')}
   if(site.protocol!=='https:'||site.username||site.password)throw oops('Use the https:// address of your Atlassian site.')
   return {base:site.origin,headers:{Authorization:'Basic '+Buffer.from(need('STUDIO_ATLASSIAN_EMAIL')+':'+need('STUDIO_ATLASSIAN_TOKEN')).toString('base64'),Accept:'application/json'}}
 }
 const prefix=service==='google'?'STUDIO_GOOGLE_':'STUDIO_MICROSOFT_'
 const client=need(prefix+'CLIENT_ID'),refresh=store?.get?.(service)||need(prefix+'REFRESH_TOKEN')
 const cached=accessCache.get(service+'\n'+client+'\n'+refresh)
 if(cached&&cached.expires>Date.now()+60000)return cached.access
 const o=connectorOAuth[service],tenant=microsoftTenant(env)
 const form={client_id:client,grant_type:'refresh_token',refresh_token:refresh,...(service==='google'?{client_secret:need(prefix+'CLIENT_SECRET')}:{scope:'https://graph.microsoft.com/.default offline_access'})}
 const res=await fetch(typeof o.token==='function'?o.token(tenant):o.token,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams(form),signal})
 const data=await res.json().catch(()=>({}))
 if(!res.ok||!data.access_token)throw oops(connectorServices[service].name+' did not renew the sign-in ('+(data.error_description||data.error||res.status)+'). Connect the account again in Keys & connections.')
 const access={base:service==='google'?'https://www.googleapis.com':'https://graph.microsoft.com/v1.0',headers:{Authorization:'Bearer '+data.access_token}}
 accessCache.set(service+'\n'+client+'\n'+(data.refresh_token||refresh),{access,expires:Date.now()+(Number(data.expires_in)||3600)*1000})
 if(data.refresh_token&&data.refresh_token!==refresh)await store?.save?.(service,data.refresh_token)
 return access
}
// One request to a service. Errors say who refused and why, in words a person can act on.
async function call(access,service,path,{method='GET',body,headers={},raw=false,signal}={}){
 const res=await fetch(/^https:\/\//.test(path)?path:access.base+path,{method,headers:{...access.headers,...(body!==undefined?{'Content-Type':'application/json'}:{}),...headers},body:body===undefined?undefined:JSON.stringify(body),signal,redirect:'follow'})
 if(!res.ok){
   const data=await res.json().catch(()=>null)
   const detail=String(data?.error?.message||data?.message||data?.errorMessages?.join(' ')||data?.error_description||(typeof data?.error==='string'?data.error:'')||'').slice(0,300)
   const name=connectorServices[service].name
   if(res.status===401)throw oops(name+' refused the sign-in (401'+(detail?': '+detail:'')+'). Connect the account again in Keys & connections.')
   if(res.status===403)throw oops(name+' refused access (403'+(detail?': '+detail:'')+'). The account or token may lack this permission.')
   if(res.status===404)throw oops(name+' found nothing there (404'+(detail?': '+detail:'')+'). Check the ID or link.')
   if(res.status===429)throw oops(name+' asks to slow down (429). Try again in a minute.')
   throw oops(name+' could not answer ('+res.status+(detail?': '+detail:'')+').')
 }
 if(raw)return res
 if(res.status===204)return null
 return res.json()
}
const fit=text=>{const s=String(text||'').trim();return s.length>connectorLimit?s.slice(0,connectorLimit)+'\n\n[Cut to '+connectorLimit.toLocaleString('en-US')+' characters.]':s}
const clean=v=>String(v??'').replace(/[\r\t]+/g,' ').trim()
const need=(args,key,ask)=>{const v=clean(args[key]);if(!v)throw oops(ask);return v}
function htmlText(html){
 if(typeof htmlDocumentText==='function')return htmlDocumentText(String(html||''))
 return String(html||'').replace(/<(script|style)[\s\S]*?<\/\1>/gi,'').replace(/<br\s*\/?>|<\/(p|div|li|h\d|tr)>/gi,'\n').replace(/<[^>]+>/g,'').replace(/&nbsp;/g,' ').replace(/&amp;/g,'&').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&#39;/g,"'").replace(/\n{3,}/g,'\n\n').trim()
}
// The text of downloaded file bytes, by its name and type.
async function fileText(name,type,bytes){
 const lower=String(name||'').toLowerCase()
 if(bytes.length>25e6)throw oops(name+' is larger than 25 MB. Open a smaller file.')
 if(/pdf/.test(type)||lower.endsWith('.pdf'))return (await readPdfText(bytes.toString('base64'),{name,limit:connectorLimit*4})).text
 if(/\.(docx|xlsx|pptx|html?)$/.test(lower))return attachedFileText({name,type,data:bytes.toString('base64')},{limit:connectorLimit*4})
 if(/^text\/|json|xml|csv|javascript/.test(type||'')||/\.(txt|md|csv|tsv|json|xml|ya?ml|log|ini|py|js|ts|sql|sh)$/.test(lower))return bytes.toString('utf8')
 throw oops(name+' is not a document Studio can read as text ('+(type||'unknown type')+').')
}
const listOf=s=>clean(s).split(/[,;]/).map(a=>a.trim()).filter(Boolean)
function addresses(s){
 const list=listOf(s)
 if(!list.length||list.length>50||!list.every(a=>/^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$/.test(a)))throw oops('Give the recipients as email addresses separated by commas.')
 return list
}

// ---- Google
const driveId=s=>{const v=clean(s);return (v.match(/\/d\/([\w-]{10,})/)||v.match(/[?&]id=([\w-]{10,})/)||v.match(/^([\w-]{10,})$/)||[])[1]||(()=>{throw oops('Give a Google Drive file ID or link.')})()}
const qEscape=s=>s.replace(/\\/g,'\\\\').replace(/'/g,"\\'")
const exportTypes={'application/vnd.google-apps.document':'text/plain','application/vnd.google-apps.spreadsheet':'text/csv','application/vnd.google-apps.presentation':'text/plain'}
const b64url=s=>Buffer.from(s,'utf8').toString('base64').replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'')
const fromB64url=s=>Buffer.from(String(s||'').replace(/-/g,'+').replace(/_/g,'/'),'base64').toString('utf8')
function gmailBody(part){
 if(!part)return ''
 const parts=[part,...(function flat(p){return (p.parts||[]).flatMap(c=>[c,...flat(c)])})(part)]
 const plain=parts.find(p=>p.mimeType==='text/plain'&&p.body?.data)
 if(plain)return fromB64url(plain.body.data)
 const html=parts.find(p=>p.mimeType==='text/html'&&p.body?.data)
 return html?htmlText(fromB64url(html.body.data)):''
}
const header=(m,name)=>(m.payload?.headers||[]).find(h=>h.name.toLowerCase()===name.toLowerCase())?.value||''
const mimeWord=s=>/^[\x20-\x7e]*$/.test(s)?s:'=?UTF-8?B?'+Buffer.from(s,'utf8').toString('base64')+'?='
async function google(op,args,access,signal){
 const o={signal}
 if(op==='drive_search'){
   const q="fullText contains '"+qEscape(need(args,'query','Give words to search for.'))+"' and trashed=false"
   const data=await call(access,'google','/drive/v3/files?'+new URLSearchParams({q,pageSize:'10',fields:'files(id,name,mimeType,modifiedTime,webViewLink,owners(displayName))',supportsAllDrives:'true',includeItemsFromAllDrives:'true',corpora:'allDrives'}),o)
   if(!data.files?.length)return 'No Google Drive files match.'
   return data.files.map((f,i)=>(i+1)+'. '+f.name+' · '+f.mimeType.replace('application/vnd.google-apps.','Google ')+' · changed '+String(f.modifiedTime||'').slice(0,10)+(f.owners?.[0]?' · '+f.owners[0].displayName:'')+'\n   ID '+f.id+' · '+f.webViewLink).join('\n')
 }
 if(op==='drive_read'){
   const id=driveId(args.file)
   const meta=await call(access,'google','/drive/v3/files/'+id+'?fields=id,name,mimeType,size,webViewLink&supportsAllDrives=true',o)
   let text
   if(exportTypes[meta.mimeType])text=await (await call(access,'google','/drive/v3/files/'+id+'/export?mimeType='+encodeURIComponent(exportTypes[meta.mimeType]),{...o,raw:true})).text()
   else if(/^application\/vnd\.google-apps\./.test(meta.mimeType))throw oops(meta.name+' is a '+meta.mimeType.slice(28)+', which has no text to read.')
   else{
     if(Number(meta.size)>25e6)throw oops(meta.name+' is larger than 25 MB. Open a smaller file.')
     const res=await call(access,'google','/drive/v3/files/'+id+'?alt=media&supportsAllDrives=true',{...o,raw:true})
     text=await fileText(meta.name,meta.mimeType,Buffer.from(await res.arrayBuffer()))
   }
   return fit(meta.name+' ('+meta.webViewLink+')\n\n'+text)
 }
 if(op==='gmail_search'){
   const list=await call(access,'google','/gmail/v1/users/me/messages?'+new URLSearchParams({q:need(args,'query','Give a Gmail search.'),maxResults:'10'}),o)
   if(!list.messages?.length)return 'No Gmail messages match.'
   const found=await Promise.all(list.messages.map(m=>call(access,'google','/gmail/v1/users/me/messages/'+m.id+'?format=metadata&metadataHeaders=From&metadataHeaders=Subject&metadataHeaders=Date',o)))
   return found.map((m,i)=>(i+1)+'. '+header(m,'Subject')+'\n   From '+header(m,'From')+' · '+header(m,'Date')+'\n   '+clean(m.snippet)+'\n   ID '+m.id).join('\n')
 }
 if(op==='gmail_read'){
   const id=need(args,'id','Give the message ID.')
   if(!/^[\w-]{6,64}$/.test(id))throw oops('Give the message ID from Gmail search.')
   const m=await call(access,'google','/gmail/v1/users/me/messages/'+id+'?format=full',o)
   return fit(['From: '+header(m,'From'),'To: '+header(m,'To'),header(m,'Cc')&&'Cc: '+header(m,'Cc'),'Date: '+header(m,'Date'),'Subject: '+header(m,'Subject')].filter(Boolean).join('\n')+'\n\n'+(gmailBody(m.payload)||clean(m.snippet)))
 }
 if(op==='gmail_draft'){
   const to=addresses(args.to),subject=need(args,'subject','Give a subject.').replace(/[\r\n]+/g,' '),body=String(args.body||'')
   const raw=['To: '+to.join(', '),'Subject: '+mimeWord(subject),'MIME-Version: 1.0','Content-Type: text/plain; charset=UTF-8','Content-Transfer-Encoding: base64','',Buffer.from(body,'utf8').toString('base64')].join('\r\n')
   const d=await call(access,'google','/gmail/v1/users/me/drafts',{...o,method:'POST',body:{message:{raw:b64url(raw)}}})
   return 'Saved a Gmail draft to '+to.join(', ')+' ("'+subject+'"). It has not been sent. Draft ID '+d.id+'.'
 }
}

// ---- Microsoft 365
function graphFile(s){
 const v=clean(s)
 if(/^https:\/\//.test(v))return '/shares/u!'+Buffer.from(v,'utf8').toString('base64').replace(/=+$/,'').replace(/\//g,'_').replace(/\+/g,'-')+'/driveItem'
 const m=v.match(/^([\w!.-]{5,200})\/([\w!.-]{5,200})$/)
 if(!m)throw oops('Give the file ID from OneDrive and SharePoint search, or the file’s link.')
 return '/drives/'+m[1]+'/items/'+m[2]
}
const who=r=>r?.emailAddress?(r.emailAddress.name?r.emailAddress.name+' <'+r.emailAddress.address+'>':r.emailAddress.address):''
async function microsoft(op,args,access,signal){
 const o={signal}
 if(op==='files_search'){
   const words=need(args,'query','Give words to search for.')
   let hits
   try{
     const data=await call(access,'microsoft','/search/query',{...o,method:'POST',body:{requests:[{entityTypes:['driveItem'],query:{queryString:words},from:0,size:10}]}})
     hits=data.value?.[0]?.hitsContainers?.flatMap(c=>c.hits||[])||[]
   }catch(e){
     // Personal Microsoft accounts have no Microsoft Search: their own OneDrive is searched instead.
     if(signal?.aborted)throw e
     const data=await call(access,'microsoft',"/me/drive/root/search(q='"+encodeURIComponent(words.replace(/'/g,"''"))+"')?$top=10",o)
     hits=(data.value||[]).map(resource=>({resource}))
   }
   if(!hits.length)return 'No OneDrive or SharePoint files match.'
   return hits.map((h,i)=>{const r=h.resource||{};return (i+1)+'. '+r.name+' · changed '+String(r.lastModifiedDateTime||'').slice(0,10)+(r.lastModifiedBy?.user?.displayName?' by '+r.lastModifiedBy.user.displayName:'')+(h.summary?'\n   '+htmlText(h.summary).replace(/\s+/g,' '):'')+'\n   ID '+r.parentReference?.driveId+'/'+r.id+' · '+r.webUrl}).join('\n')
 }
 if(op==='files_read'){
   const path=graphFile(args.file)
   const meta=await call(access,'microsoft',path+'?$select=name,size,file,webUrl,folder',o)
   if(meta.folder)throw oops(meta.name+' is a folder. Give a file.')
   if(Number(meta.size)>25e6)throw oops(meta.name+' is larger than 25 MB. Open a smaller file.')
   const res=await call(access,'microsoft',path+'/content',{...o,raw:true})
   return fit(meta.name+' ('+meta.webUrl+')\n\n'+await fileText(meta.name,meta.file?.mimeType,Buffer.from(await res.arrayBuffer())))
 }
 if(op==='mail_search'){
   const q=need(args,'query','Give words to search for.').replace(/"/g,'')
   const data=await call(access,'microsoft','/me/messages?'+new URLSearchParams({$search:'"'+q+'"',$top:'10',$select:'id,subject,from,receivedDateTime,bodyPreview'}),o)
   if(!data.value?.length)return 'No Outlook messages match.'
   return data.value.map((m,i)=>(i+1)+'. '+m.subject+'\n   From '+who(m.from)+' · '+String(m.receivedDateTime||'').slice(0,16).replace('T',' ')+'\n   '+clean(m.bodyPreview).slice(0,200)+'\n   ID '+m.id).join('\n')
 }
 if(op==='mail_read'){
   const id=need(args,'id','Give the message ID.')
   if(!/^[\w=+\/-]{10,400}$/.test(id))throw oops('Give the message ID from Outlook search.')
   const m=await call(access,'microsoft','/me/messages/'+encodeURIComponent(id)+'?$select=subject,from,toRecipients,ccRecipients,receivedDateTime,body',{...o,headers:{Prefer:'outlook.body-content-type="text"'}})
   return fit(['From: '+who(m.from),'To: '+(m.toRecipients||[]).map(who).join(', '),m.ccRecipients?.length&&'Cc: '+m.ccRecipients.map(who).join(', '),'Date: '+m.receivedDateTime,'Subject: '+m.subject].filter(Boolean).join('\n')+'\n\n'+(m.body?.contentType==='html'?htmlText(m.body.content):String(m.body?.content||'')))
 }
 if(op==='mail_draft'){
   const to=addresses(args.to),subject=need(args,'subject','Give a subject.')
   const d=await call(access,'microsoft','/me/messages',{...o,method:'POST',body:{subject,body:{contentType:'Text',content:String(args.body||'')},toRecipients:to.map(address=>({emailAddress:{address}}))}})
   return 'Saved an Outlook draft to '+to.join(', ')+' ("'+subject+'"). It has not been sent. Find it in Drafts'+(d.webLink?': '+d.webLink:'.')
 }
}

// ---- Notion
const notionId=s=>{const v=clean(s).replace(/-/g,''),m=v.match(/([0-9a-f]{32})(?:\?|#|$)/i)||v.match(/([0-9a-f]{32})/i);if(!m)throw oops('Give a Notion page ID or link.');return m[1]}
const rich=list=>(list||[]).map(t=>t.plain_text||'').join('')
function notionTitle(item){
 if(item.object==='database')return rich(item.title)||'Untitled database'
 const prop=Object.values(item.properties||{}).find(p=>p.type==='title')
 return rich(prop?.title)||'Untitled'
}
function notionValue(p){
 switch(p?.type){
   case 'title':case 'rich_text':return rich(p[p.type])
   case 'number':return p.number??''
   case 'select':case 'status':return p[p.type]?.name||''
   case 'multi_select':return p.multi_select.map(s=>s.name).join(', ')
   case 'date':return p.date?p.date.start+(p.date.end?' → '+p.date.end:''):''
   case 'checkbox':return p.checkbox?'yes':'no'
   case 'url':case 'email':case 'phone_number':return p[p.type]||''
   case 'people':return p.people.map(x=>x.name||'').join(', ')
   case 'formula':return p.formula?.[p.formula.type]??''
   default:return ''
 }
}
async function notionBlocks(access,id,signal,depth,budget){
 const lines=[]
 let cursor
 do{
   const data=await call(access,'notion','/blocks/'+id+'/children?page_size=100'+(cursor?'&start_cursor='+cursor:''),{signal})
   for(const b of data.results||[]){
     if(budget.left--<=0)return lines
     const t=b[b.type]||{},text=rich(t.rich_text),pad='  '.repeat(depth)
     const line={heading_1:'# '+text,heading_2:'## '+text,heading_3:'### '+text,bulleted_list_item:'- '+text,numbered_list_item:'1. '+text,to_do:'['+(t.checked?'x':' ')+'] '+text,quote:'> '+text,callout:'> '+text,
       code:'```\n'+text+'\n```',child_page:'Sub-page: '+(t.title||''),child_database:'Database: '+(t.title||''),table_row:'| '+(t.cells||[]).map(rich).join(' | ')+' |',divider:'---',bookmark:t.url||'',equation:t.expression||''}[b.type]??text
     if(line)lines.push(pad+line)
     if(b.has_children&&depth<3&&!['child_page','child_database'].includes(b.type))lines.push(...await notionBlocks(access,b.id,signal,depth+1,budget))
   }
   cursor=data.has_more?data.next_cursor:null
 }while(cursor&&budget.left>0)
 return lines
}
async function notion(op,args,access,signal){
 if(op==='notion_search'){
   const data=await call(access,'notion','/search',{signal,method:'POST',body:{query:need(args,'query','Give words to search for.'),page_size:10}})
   if(!data.results?.length)return 'No Notion pages match. Pages must be shared with the integration (… → Connections in Notion).'
   return data.results.map((r,i)=>(i+1)+'. '+notionTitle(r)+' · '+(r.object==='database'?'database':'page')+' · edited '+String(r.last_edited_time||'').slice(0,10)+'\n   ID '+r.id+' · '+r.url).join('\n')
 }
 if(op==='notion_read'){
   const id=notionId(args.page)
   let page
   try{page=await call(access,'notion','/pages/'+id,{signal})}
   catch(e){
     // A database: its rows, each with its properties.
     const db=await call(access,'notion','/databases/'+id,{signal}).catch(()=>{throw e})
     const rows=await call(access,'notion','/databases/'+id+'/query',{signal,method:'POST',body:{page_size:50}})
     return fit(notionTitle(db)+' ('+db.url+')\n\n'+(rows.results||[]).map(r=>'- '+Object.entries(r.properties||{}).map(([k,p])=>k+': '+notionValue(p)).filter(s=>!/: $/.test(s)).join(' · ')).join('\n'))
   }
   const props=Object.entries(page.properties||{}).filter(([,p])=>p.type!=='title').map(([k,p])=>k+': '+notionValue(p)).filter(s=>!/: $/.test(s))
   const body=await notionBlocks(access,id,signal,0,{left:400})
   return fit(notionTitle(page)+' ('+page.url+')\n'+(props.length?props.join('\n')+'\n':'')+'\n'+body.join('\n'))
 }
}

// ---- Atlassian
function adfText(node){
 if(!node)return ''
 if(typeof node==='string')return node
 if(node.type==='text')return node.text||''
 if(node.type==='hardBreak')return '\n'
 if(node.type==='mention')return node.attrs?.text||''
 const inner=(node.content||[]).map(adfText).join(node.type==='bulletList'||node.type==='orderedList'?'':'')
 if(['paragraph','heading','codeBlock','blockquote','rule'].includes(node.type))return inner+'\n'
 if(node.type==='listItem')return '- '+inner
 if(node.type==='tableRow')return '| '+(node.content||[]).map(c=>adfText(c).trim()).join(' | ')+' |\n'
 return inner
}
const adf=text=>({type:'doc',version:1,content:String(text||'').split(/\n{2,}/).filter(Boolean).map(p=>({type:'paragraph',content:p.split('\n').flatMap((l,i)=>[...(i?[{type:'hardBreak'}]:[]),...(l?[{type:'text',text:l}]:[])])}))})
const issueKey=s=>{const k=clean(s).toUpperCase();if(!/^[A-Z][A-Z0-9_]{0,30}-\d{1,9}$/.test(k))throw oops('Give the issue key, such as SUP-123.');return k}
async function atlassian(op,args,access,signal){
 const o={signal},browse=k=>access.base+'/browse/'+k
 if(op==='jira_search'){
   const data=await call(access,'atlassian','/rest/api/3/search/jql?'+new URLSearchParams({jql:need(args,'jql','Give a JQL query.'),maxResults:'20',fields:'summary,status,assignee,priority,issuetype,updated'}),o)
   if(!data.issues?.length)return 'No Jira issues match.'
   return data.issues.map(i=>i.key+' · '+i.fields.summary+' · '+(i.fields.status?.name||'')+' · '+(i.fields.assignee?.displayName||'unassigned')+(i.fields.priority?.name?' · '+i.fields.priority.name:'')+' · updated '+String(i.fields.updated||'').slice(0,10)+'\n   '+browse(i.key)).join('\n')
 }
 if(op==='jira_issue'){
   const key=issueKey(args.key)
   const i=await call(access,'atlassian','/rest/api/3/issue/'+key+'?fields=summary,status,assignee,reporter,priority,issuetype,created,updated,description,comment,labels',o)
   const f=i.fields
   const comments=(f.comment?.comments||[]).slice(-20).map(c=>'- '+(c.author?.displayName||'')+', '+String(c.created||'').slice(0,10)+': '+adfText(c.body).trim())
   return fit(key+': '+f.summary+'\n'+[f.issuetype?.name,f.status?.name,f.priority?.name&&'priority '+f.priority.name,'assignee '+(f.assignee?.displayName||'none'),'reporter '+(f.reporter?.displayName||''),'created '+String(f.created||'').slice(0,10),'updated '+String(f.updated||'').slice(0,10),f.labels?.length&&'labels '+f.labels.join(', ')].filter(Boolean).join(' · ')+'\n'+browse(key)+'\n\n'+(adfText(f.description).trim()||'No description.')+(comments.length?'\n\nComments:\n'+comments.join('\n'):''))
 }
 if(op==='jira_create'){
   const project=clean(args.project).toUpperCase()
   if(!/^[A-Z][A-Z0-9_]{0,30}$/.test(project))throw oops('Give the project key, such as SUP.')
   const r=await call(access,'atlassian','/rest/api/3/issue',{...o,method:'POST',body:{fields:{project:{key:project},summary:need(args,'summary','Give a summary.').slice(0,250),issuetype:{name:clean(args.type)||'Task'},...(clean(args.description)?{description:adf(args.description)}:{})}}})
   return 'Created '+r.key+': '+browse(r.key)
 }
 if(op==='jira_comment'){
   const key=issueKey(args.key)
   await call(access,'atlassian','/rest/api/3/issue/'+key+'/comment',{...o,method:'POST',body:{body:adf(need(args,'comment','Give the comment.'))}})
   return 'Commented on '+key+': '+browse(key)
 }
 if(op==='confluence_search'){
   const words=need(args,'query','Give words to search for.').replace(/["\\]/g,' ')
   const data=await call(access,'atlassian','/wiki/rest/api/search?'+new URLSearchParams({cql:'type=page AND text ~ "'+words+'"',limit:'10'}),o)
   if(!data.results?.length)return 'No Confluence pages match.'
   return data.results.map((r,i)=>(i+1)+'. '+r.content?.title+(r.resultGlobalContainer?.title?' · '+r.resultGlobalContainer.title:'')+'\n   '+htmlText(r.excerpt||'').replace(/\s+/g,' ').slice(0,240)+'\n   ID '+r.content?.id+' · '+access.base+'/wiki'+(r.url||'')).join('\n')
 }
 if(op==='confluence_read'){
   const v=clean(args.page),id=(v.match(/\/pages\/(\d+)/)||v.match(/pageId=(\d+)/)||v.match(/^(\d+)$/)||[])[1]
   if(!id)throw oops('Give the Confluence page ID or link.')
   const p=await call(access,'atlassian','/wiki/api/v2/pages/'+id+'?body-format=storage',o)
   return fit(p.title+' ('+access.base+'/wiki'+(p._links?.webui||'')+')\n\n'+htmlText(p.body?.storage?.value||''))
 }
}

// ---- GitHub
const repoName=s=>{const r=clean(s).replace(/^https:\/\/github\.com\//,'').replace(/\.git$/,'').replace(/\/$/,'');if(!/^[\w.-]{1,100}\/[\w.-]{1,100}$/.test(r)||r.split('/').some(p=>/^\.+$/.test(p)))throw oops('Give the repository as owner/name.');return r}
const number=v=>{const n=Number(v);if(!Number.isInteger(n)||n<1)throw oops('Give the issue or pull request number.');return n}
async function github(op,args,access,signal){
 const o={signal}
 if(op==='github_search'){
   const data=await call(access,'github','/search/issues?'+new URLSearchParams({q:need(args,'query','Give a GitHub search.'),per_page:'10'}),o)
   if(!data.items?.length)return 'No GitHub issues or pull requests match.'
   return data.items.map(i=>(i.pull_request?'PR ':'Issue ')+i.repository_url.split('/').slice(-2).join('/')+'#'+i.number+' · '+i.title+' · '+i.state+' · '+(i.user?.login||'')+' · updated '+String(i.updated_at).slice(0,10)+'\n   '+i.html_url).join('\n')
 }
 if(op==='github_issue'){
   const repo=repoName(args.repo),n=number(args.number)
   const [i,comments]=await Promise.all([call(access,'github','/repos/'+repo+'/issues/'+n,o),call(access,'github','/repos/'+repo+'/issues/'+n+'/comments?per_page=30',o)])
   return fit((i.pull_request?'Pull request ':'Issue ')+repo+'#'+n+': '+i.title+'\n'+i.state+' · by '+i.user?.login+' · '+String(i.created_at).slice(0,10)+(i.labels?.length?' · labels '+i.labels.map(l=>l.name).join(', '):'')+(i.assignees?.length?' · assigned '+i.assignees.map(a=>a.login).join(', '):'')+'\n'+i.html_url+'\n\n'+(i.body||'No description.')+(comments.length?'\n\nComments:\n'+comments.map(c=>'- '+c.user?.login+', '+String(c.created_at).slice(0,10)+': '+c.body).join('\n'):''))
 }
 if(op==='github_file'){
   const repo=repoName(args.repo),path=clean(args.path).replace(/^\/+/,'')
   if(!path||path.split('/').includes('..'))throw oops('Give the path of a file or folder in the repository.')
   const data=await call(access,'github','/repos/'+repo+'/contents/'+path.split('/').map(encodeURIComponent).join('/')+(clean(args.ref)?'?ref='+encodeURIComponent(clean(args.ref)):''),o)
   if(Array.isArray(data))return fit(repo+'/'+path+':\n'+data.map(f=>(f.type==='dir'?f.name+'/':f.name)).join('\n'))
   if(data.encoding!=='base64')throw oops(path+' is too large to read through the GitHub API.')
   const bytes=Buffer.from(data.content,'base64')
   return fit(data.html_url+'\n\n'+await fileText(data.name,'',bytes).catch(()=>{throw oops(path+' is not a text file.')}))
 }
 if(op==='github_code_search'){
   const data=await call(access,'github','/search/code?'+new URLSearchParams({q:need(args,'query','Give a code search.'),per_page:'10'}),o)
   if(!data.items?.length)return 'No code matches.'
   return data.items.map(i=>i.repository.full_name+' · '+i.path+'\n   '+i.html_url).join('\n')
 }
 if(op==='github_create_issue'){
   const repo=repoName(args.repo)
   const i=await call(access,'github','/repos/'+repo+'/issues',{...o,method:'POST',body:{title:need(args,'title','Give a title.').slice(0,250),body:String(args.body||'')}})
   return 'Opened '+repo+'#'+i.number+': '+i.html_url
 }
 if(op==='github_comment'){
   const repo=repoName(args.repo),n=number(args.number)
   const c=await call(access,'github','/repos/'+repo+'/issues/'+n+'/comments',{...o,method:'POST',body:{body:need(args,'body','Give the comment.')}})
   return 'Commented on '+repo+'#'+n+': '+c.html_url
 }
}

// Runs one operation of a connected service and returns its answer as text. store, optional, keeps renewed
// refresh tokens: {get(service), save(service, token)}.
function connectorRequest(env,request,args,signal,store){return (typeof withoutSecrets==='function'?withoutSecrets:require('./security').withoutSecrets)(env,()=>connectorCall(env,request,args,signal,store))}
async function connectorCall(env,{service,operation},args,signal,store){
 const s=connectorServices[service]
 if(!s||!Object.hasOwn(s.operations,operation))throw oops('Unknown connected service operation.')
 const timeout=AbortSignal.timeout(60000),both=signal?AbortSignal.any([signal,timeout]):timeout
 try{
   const access=await connectorAccess(env,service,both,store)
   ;(typeof rememberSecrets==='function'?rememberSecrets:require('./security').rememberSecrets)({ACCESS_TOKEN:String(access.headers.Authorization||'').replace(/^\w+ /,'')})
   const run={google,microsoft,notion,atlassian,github}[service]
   return {answer:await run(operation,args||{},access,both)}
 }catch(e){
   if(e instanceof ConnectorError)throw Error(e.message)
   if(e?.name==='TimeoutError')throw Error(s.name+' did not answer within a minute.')
   if(e?.name==='AbortError')throw e
   throw Error(s.name+' could not be reached ('+(e?.cause?.code||e?.message||'network error')+').')
 }
}
// Emails that arrived in the Gmail or Outlook inbox after since (milliseconds), oldest first, up to 10, for email
// triggers: [{id, at, from, subject, text}] with text as From, Date and Subject lines, then the message.
async function connectorInbox(env,service,since,signal,store){
 if(!['google','microsoft'].includes(service))throw Error('Email triggers read Gmail or Outlook.')
 const both=signal?AbortSignal.any([signal,AbortSignal.timeout(60000)]):AbortSignal.timeout(60000)
 try{
   const access=await connectorAccess(env,service,both,store),o={signal:both}
   const mail=(id,at,from,to,subject,body)=>({id,at,from,subject,text:fit(['From: '+from,to&&'To: '+to,'Date: '+new Date(at).toUTCString(),'Subject: '+subject].filter(Boolean).join('\n')+'\n\n'+String(body||'').trim())})
   if(service==='google'){
     const list=await call(access,'google','/gmail/v1/users/me/messages?'+new URLSearchParams({q:'in:inbox after:'+Math.floor(since/1000),maxResults:'10'}),o)
     const found=await Promise.all((list.messages||[]).map(m=>call(access,'google','/gmail/v1/users/me/messages/'+m.id+'?format=full',o)))
     return found.map(m=>mail(m.id,Number(m.internalDate),header(m,'From'),header(m,'To'),header(m,'Subject'),gmailBody(m.payload)||clean(m.snippet))).filter(m=>m.at>since).sort((a,b)=>a.at-b.at)
   }
   const data=await call(access,'microsoft','/me/mailFolders/inbox/messages?'+new URLSearchParams({$filter:'receivedDateTime gt '+new Date(since).toISOString(),$orderby:'receivedDateTime asc',$top:'10',$select:'id,subject,from,toRecipients,receivedDateTime,body'}),{...o,headers:{Prefer:'outlook.body-content-type="text"'}})
   return (data.value||[]).map(m=>mail(m.id,Date.parse(m.receivedDateTime),who(m.from),(m.toRecipients||[]).map(who).join(', '),m.subject||'',m.body?.content)).filter(m=>m.at>since)
 }catch(e){
   if(e instanceof ConnectorError)throw Error(e.message)
   if(e?.name==='TimeoutError')throw Error(connectorServices[service].name+' did not answer within a minute.')
   throw e
 }
}
// A deployed agent keeps the refresh token Microsoft renews in connector-tokens.json in its data folder, as long as
// the setting it replaced is unchanged: a new STUDIO_MICROSOFT_REFRESH_TOKEN from the administrator wins.
function connectorTokenStore(folder,env){
 const fs=require('node:fs'),file=require('node:path').join(folder,'connector-tokens.json'),crypto=require('node:crypto')
 const setting=s=>String(env[s==='google'?'STUDIO_GOOGLE_REFRESH_TOKEN':'STUDIO_MICROSOFT_REFRESH_TOKEN']||'').trim()
 const hash=v=>crypto.createHash('sha256').update(v).digest('hex')
 const read=()=>{try{return JSON.parse(fs.readFileSync(file,'utf8'))}catch{return {}}}
 return {
   get(service){const s=read()[service];return s&&s.from===hash(setting(service))?s.token:''},
   async save(service,token){
     const all=read();all[service]={from:hash(setting(service)),token}
     try{fs.mkdirSync(folder,{recursive:true});fs.writeFileSync(file+'.tmp',JSON.stringify(all),{mode:0o600});fs.renameSync(file+'.tmp',file)}
     catch{console.error('Could not save connector-tokens.json. Check the data folder.')}
   }
 }
}
return {connectorServices,connectorOAuth,connectorScopes,connectorManifests,connectorRequirements,connectorRequest,connectorTokenStore,connectorInbox,microsoftTenant,adfText,adf}
})()
if(typeof module!=='undefined')module.exports={connectorServices,connectorOAuth,connectorScopes,connectorManifests,connectorRequirements,connectorRequest,connectorTokenStore,connectorInbox,microsoftTenant,adfText,adf}
