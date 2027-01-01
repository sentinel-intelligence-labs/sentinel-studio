// Desktop connections: approved API hosts, header names, MCP server and custom model addresses and database settings in a
// plain file; secrets, MCP tokens and database connection strings in the encrypted key store.
// env() gives deployed and draft runs the same variables a server would read, so tools work without restarts.
const {replaceFile}=require('./replace-file')
const fs=require('node:fs'),path=require('node:path')
const {providerKey}=require('../web/runtime/remote')
const {hostPattern,checkAddress}=require('./security')
const {mcpCommandLine,mcpEnvironment}=require('../web/runtime/mcp-stdio')
const {databaseTarget}=require('../web/runtime/database')
const {accounts}=require('./accounts')
const {mcpSignIn}=require('./mcp-signin')
const {smtpSend,webhookAddress}=require('../web/runtime/web-tools')
function connections(dir,keys,base=process.env){
 const file=path.join(dir,'connections.json')
 let data={hosts:[],headers:{},mcp:{},models:{},databases:{}}
 try{if(fs.existsSync(file))data={hosts:[],headers:{},mcp:{},models:{},databases:{},...JSON.parse(fs.readFileSync(file,'utf8'))}}
 catch{console.error('connections.json could not be read. Approve API hosts again in Connections.')}
 function save(){
   fs.mkdirSync(dir,{recursive:true})
   fs.writeFileSync(file+'.tmp',JSON.stringify(data,null,1),{mode:0o600})
   replaceFile(file+'.tmp',file)
 }
 const account=accounts(data,keys,save),signin=mcpSignIn(keys)
 function env(){
   const out={...base}
   const hosts=[...new Set([...(base.STUDIO_HTTP_HOSTS||'').split(',').map(h=>h.trim().toLowerCase()).filter(Boolean),...data.hosts])]
   if(hosts.length)out.STUDIO_HTTP_HOSTS=hosts.join(',')
   for(const p of ['OpenAI','Hugging Face','Anthropic','Gemini','DeepSeek','OpenRouter']){const v=keys.get(p);if(v)out[providerKey(p)]=v}
   if(keys.get('Tavily'))out.TAVILY_API_KEY=keys.get('Tavily')
   if(keys.get('GitHub'))out.GITHUB_TOKEN=keys.get('GitHub')
   // IMAP mailboxes of email triggers, saved in Deployments → Automations.
   for(const name of keys.list().filter(k=>k.startsWith('imap:')))out['WATCH_'+name.slice(5)+'_IMAP']=keys.get(name)
   // Chat apps that connect out from this computer.
   for(const [name,k] of [['Telegram','TELEGRAM_BOT_TOKEN'],['Slack bot','SLACK_BOT_TOKEN'],['Slack app','SLACK_APP_TOKEN']])if(keys.get(name))out[k]=keys.get(name)
   for(const name of keys.list().filter(k=>k.startsWith('conn:'))){
     const id=name.slice(5)
     out['STUDIO_HTTP_KEY_'+id]=keys.get(name)
     if(data.headers[id])out['STUDIO_HTTP_HEADER_'+id]=data.headers[id]
   }
   // An MCP server is an address with an optional token, or a program with optional variables (which may hold keys).
   for(const [id,s] of Object.entries(data.mcp||{})){
     if(s.command){
       out['STUDIO_MCP_SERVER_'+id+'_COMMAND']=s.command
       if(keys.get('mcpenv:'+id))out['STUDIO_MCP_SERVER_'+id+'_ENV']=keys.get('mcpenv:'+id)
     }else{
       out['STUDIO_MCP_SERVER_'+id+'_URL']=s.url
       if(keys.get('mcp:'+id))out['STUDIO_MCP_SERVER_'+id+'_TOKEN']=keys.get('mcp:'+id)
       // A sign-in replaces a pasted token.
       Object.assign(out,signin.env(id))
     }
   }
   // Custom model endpoints: the same CUSTOM_NAME_URL and CUSTOM_NAME_KEY a server package reads.
   for(const [id,s] of Object.entries(data.models||{})){
     out['CUSTOM_'+id+'_URL']=s.url
     if(keys.get('model:'+id))out['CUSTOM_'+id+'_KEY']=keys.get('model:'+id)
   }
   // Databases: the connection string is a secret; STUDIO_DB_NAME_WRITE=1 lets approved tools change data.
   for(const [id,s] of Object.entries(data.databases||{})){
     if(!keys.get('db:'+id))continue
     out['STUDIO_DB_'+id+'_URL']=keys.get('db:'+id)
     if(s.write)out['STUDIO_DB_'+id+'_WRITE']='1';else delete out['STUDIO_DB_'+id+'_WRITE']
   }
   return account.env(out)
 }
 function summary(){
   return {hosts:data.hosts,credentials:keys.list().filter(k=>k.startsWith('conn:')).map(k=>({name:k.slice(5),header:data.headers[k.slice(5)]||'',...secretKind(keys.get(k))})),serverHosts:(base.STUDIO_HTTP_HOSTS||'').split(',').map(h=>h.trim()).filter(Boolean),
     mcp:Object.entries(data.mcp||{}).map(([name,s])=>s.command?{name,command:s.command,env:!!keys.get('mcpenv:'+name)}:{name,url:s.url,token:!!keys.get('mcp:'+name),signedIn:signin.signedIn(name)}),
     serverMcp:[...new Set(Object.keys(base).map(k=>k.match(/^STUDIO_MCP_SERVER_([A-Z0-9_]{1,40})_(URL|COMMAND)$/)?.[1]).filter(Boolean))],
     models:Object.entries(data.models||{}).map(([name,s])=>({name,url:s.url,key:!!keys.get('model:'+name)})),
     serverModels:customServers(base),
     databases:Object.entries(data.databases||{}).map(([name,s])=>({name,engine:s.engine,write:!!s.write,saved:!!keys.get('db:'+name)})),
     serverDatabases:databaseServers(base),accounts:account.summary(base)}
 }
 // A free name for a new destination: the given words, or one made from what it is, with a number when taken.
 function freeName(words,fallback){
   const base=(String(words||'').normalize('NFKD').toUpperCase().replace(/[^A-Z0-9]+/g,'_').replace(/^_+|_+$/g,'')||fallback).slice(0,36)
   let name=base
   for(let i=2;keys.get('conn:'+name);i++)name=base+'_'+i
   return name
 }
 // A mailbox that actions send from. Studio signs in to its mail server, without sending, before it is saved.
 async function saveMailbox({address,password,server}){
   address=String(address||'').trim();password=String(password||'').trim()
   if(!/^[^\s@<>,;"]+@[^\s@<>,;"]+$/.test(address))throw Error('Enter your email address.')
   if(!password)throw Error('Enter the password.')
   const [,host,port]=/^([A-Za-z0-9.-]{1,200})(?::(\d{1,5}))?$/.exec(String(server||'').trim())||[]
   if(!host||port&&!(+port>0&&+port<65536))throw Error('Enter the mail server, such as smtp.example.com.')
   // Google shows app passwords in groups of four letters with spaces between them.
   if(/^([a-z]{4} ){3}[a-z]{4}$/.test(password))password=password.replace(/ /g,'')
   const link=port=>(port===465?'smtps':'smtp')+'://'+encodeURIComponent(address)+':'+encodeURIComponent(password)+'@'+host+':'+port
   // Port 465 is encrypted from the start; any other port turns encryption on after connecting.
   let secret,problem
   for(const p of port?[+port]:[465,587]){
     try{await smtpSend(link(p),null,AbortSignal.timeout(12000));secret=link(p);break}
     catch(e){problem=e.refused||!problem?e:problem;if(e.refused)break}
   }
   if(!secret)throw problem
   const saved=keys.list().find(k=>k.startsWith('conn:')&&secretKind(keys.get(k)).account===address)?.slice(5)
   const name=saved||freeName(address.split('@')[1].split('.')[0],'MAIL')
   await keys.change('save','conn:'+name,secret)
   return {...summary(),saved:name}
 }
 // A Slack or Teams channel or another webhook that actions post to.
 async function saveWebhook({kind,url,name:words}){
   url=String(url||'').trim()
   webhookAddress(kind,url)
   const name=freeName(words,{'Slack message':'SLACK','Teams message':'TEAMS'}[kind]||'WEBHOOK')
   await keys.change('save','conn:'+name,url)
   return {...summary(),saved:name}
 }
 async function change(body){
   const {action}=body||{}
   if(action==='list')return summary()
   if(/^(account-|oauth-start$)/.test(action||'')){const out=await account.change(body);return out||summary()}
   if(action==='hosts'){
     const hosts=Array.isArray(body.hosts)?[...new Set(body.hosts.map(h=>String(h).trim().toLowerCase()).filter(Boolean))]:null
     if(!hosts||hosts.length>50||!hosts.every(h=>hostPattern.test(h)))throw Error('Enter host names such as api.example.com or *.example.com, one per line.')
     data.hosts=hosts;save();return summary()
   }
   if(action==='mail-save')return saveMailbox(body)
   if(action==='webhook-save')return saveWebhook(body)
   const name=String(body.name||'').toUpperCase()
   if(!/^[A-Z0-9_]{1,40}$/.test(name))throw Error('Use letters, numbers or _ for the connection name.')
   // An MCP server is a name and an address, or a name and a program on this computer. Its token or variables, if
   // any, are kept with the other secrets.
   if(action==='mcp-save'&&body.command!==undefined){
     const command=String(body.command||'').trim()
     mcpCommandLine(command)
     if(typeof body.env==='string'&&body.env.trim())mcpEnvironment(body.env)
     if(Object.keys(data.mcp).length>=20&&!data.mcp[name])throw Error('Remove an MCP server before adding another.')
     if(typeof body.env==='string'&&body.env.trim())await keys.change('save','mcpenv:'+name,body.env.trim())
     else if(body.env===null&&keys.get('mcpenv:'+name))await keys.change('forget','mcpenv:'+name)
     if(keys.get('mcp:'+name))await keys.change('forget','mcp:'+name)
     data.mcp[name]={command};save();return summary()
   }
   if(action==='mcp-save'){
     let url
     try{url=new URL(String(body.url||'').trim())}catch{throw Error('Enter the MCP server address, such as https://mcp.example.com/mcp.')}
     checkAddress(url,'Use an HTTPS address, or http:// on this computer.')
     if(Object.keys(data.mcp).length>=20&&!data.mcp[name])throw Error('Remove an MCP server before adding another.')
     if(typeof body.token==='string'&&body.token.trim())await keys.change('save','mcp:'+name,body.token)
     if(keys.get('mcpenv:'+name))await keys.change('forget','mcpenv:'+name)
     data.mcp[name]={url:url.href};save();return summary()
   }
   // Sign in to a server at an address (saved first when given). Returns the sign-in page to open, if it needs one.
   if(action==='mcp-signin'){
     if(body.url!==undefined)await change({action:'mcp-save',name,url:body.url})
     const s=data.mcp[name]
     if(!s?.url)throw Error('Add the MCP server’s address first.')
     const result=await signin.start(name,s.url,body.redirect,{clientId:body.clientId,clientSecret:body.clientSecret})
     return {...summary(),...result}
   }
   if(action==='mcp-signout'){await signin.forget(name);return summary()}
   if(action==='mcp-copy')return {settings:signin.serverSettings(name)}
   if(action==='mcp-forget'){
     await signin.forget(name)
     if(keys.get('mcp:'+name))await keys.change('forget','mcp:'+name)
     if(keys.get('mcpenv:'+name))await keys.change('forget','mcpenv:'+name)
     delete data.mcp[name];save();return summary()
   }
   // A custom model endpoint is a name and an address. Its key, if any, is kept with the other secrets.
   if(action==='model-save'){
     let url
     try{url=new URL(String(body.url||'').trim())}catch{throw Error('Enter the address of the model server, such as http://127.0.0.1:11434/v1.')}
     checkAddress(url,'Use an HTTPS address, or http:// on this computer.')
     if(Object.keys(data.models).length>=20&&!data.models[name])throw Error('Remove a custom endpoint before adding another.')
     if(typeof body.key==='string'&&body.key.trim())await keys.change('save','model:'+name,body.key)
     else if(body.key===null&&keys.get('model:'+name))await keys.change('forget','model:'+name)
     data.models[name]={url:url.href};save();return summary()
   }
   // A database: its connection string is kept with the secrets; the engine and whether tools may change data are not secret.
   if(action==='db-save'){
     const given=typeof body.url==='string'&&body.url.trim()
     if(!given&&!keys.get('db:'+name))throw Error('Enter the connection string, such as postgres://user:password@host:5432/sales.')
     const target=databaseTarget(given||keys.get('db:'+name))
     if(target.engine==='sqlite'&&!path.isAbsolute(target.file))throw Error('Give the full path of the SQLite file.')
     if(target.url&&target.url.protocol!=='sqlite:'&&!target.url.hostname)throw Error('Add the database server’s host name to the connection string.')
     if(Object.keys(data.databases).length>=20&&!data.databases[name])throw Error('Remove a database before adding another.')
     if(given)await keys.change('save','db:'+name,given)
     data.databases[name]={engine:target.engine,write:body.write===true};save();return summary()
   }
   if(action==='db-forget'){
     if(keys.get('db:'+name))await keys.change('forget','db:'+name)
     delete data.databases[name];save();return summary()
   }
   if(action==='model-forget'){
     if(keys.get('model:'+name))await keys.change('forget','model:'+name)
     delete data.models[name];save();return summary()
   }
   if(action==='save'){
     const header=String(body.header||'').trim()
     if(header&&!/^[A-Za-z0-9-]{1,60}$/.test(header))throw Error('Use letters, numbers or - for the header name.')
     await keys.change('save','conn:'+name,body.secret)
     if(header)data.headers[name]=header;else delete data.headers[name]
     save();return summary()
   }
   if(action==='forget'){
     await keys.change('forget','conn:'+name)
     delete data.headers[name];save();return summary()
   }
   throw Error('Unknown connection action.')
 }
 return {env,change,summary,finishSignIn:async(params,signal)=>await signin.finish(params,signal)||account.finish(params,signal),accountStore:account.store}
}
// What a saved secret is for, without the secret: a mailbox with its address, a webhook, or a key for an API.
function secretKind(secret){
 let url
 try{url=new URL(secret)}catch{return {kind:'key'}}
 if(['smtp:','smtps:'].includes(url.protocol)){
   try{return {kind:'email',account:decodeURIComponent(url.username)}}catch{return {kind:'email'}}
 }
 if(!['http:','https:'].includes(url.protocol))return {kind:'key'}
 const host=url.hostname.toLowerCase()
 return {kind:host==='hooks.slack.com'?'slack':/\.(logic\.azure\.com|powerplatform\.com|powerautomate\.com|webhook\.office\.com)$/.test(host)?'teams':'webhook',host}
}
// Custom model endpoints set in the server environment (CUSTOM_NAME_URL).
function customServers(env){return Object.keys(env).map(k=>k.match(/^CUSTOM_([A-Z0-9_]{1,40})_URL$/)?.[1]).filter(Boolean)}
// Databases set in the server environment (STUDIO_DB_NAME_URL).
function databaseServers(env){return Object.keys(env).map(k=>k.match(/^STUDIO_DB_([A-Z0-9_]{1,40})_URL$/)?.[1]).filter(Boolean)}
module.exports={connections,customServers,databaseServers}
