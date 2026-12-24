// Connected accounts in Studio: the Accounts section of Keys & connections on the desktop, and Add account tools.
// Sign-ins and tokens stay on the Studio server (backend/accounts.js) and deployed agents read them from settings
// (runtime/connectors.js). The page only sees who is connected and what they allowed.
const accountPermissions={
 google:[['drive','Google Drive','search and read files'],['gmail','Gmail','search and read mail'],['gmail.compose','Gmail drafts','save drafts, never send']],
 microsoft:[['files','OneDrive and SharePoint','search and read files'],['mail','Outlook','search and read mail'],['mail.write','Outlook drafts','save drafts, never send']]
}
// The section in Keys & connections.
function accountsSection(open){
 const local=diskSession&&!teamSession
 return '<details class="hubSection" '+(open==='accounts'?'open':'')+'><summary>Accounts</summary><p>Let agents use Google Drive and Gmail, OneDrive, SharePoint and Outlook, Notion, Jira and Confluence, and GitHub. Sign-ins stay '+(local?'encrypted on this computer':'on the server')+' and are never saved in projects. Tools that create something, such as a draft, an issue or a comment, wait for a person to approve each run.</p>'+
   (local?'<div id="acctList"></div>':'<p>The server administrator sets the account settings, such as STUDIO_GOOGLE_REFRESH_TOKEN or STUDIO_NOTION_TOKEN. The Deploy guide lists them.</p>')+
   '<button id="hubAccountTools" class="outline">Add account tools</button><p id="acctStatus" role="status"></p></details>'
}
async function accountCall(body){
 const response=await fetch('/connections',{method:'POST',headers:studioHeaders(),body:JSON.stringify(body)})
 const data=await response.json().catch(()=>({error:'Start the latest Studio server and reload.'}))
 if(!response.ok)throw Error(data.error)
 return data
}
// Renders each service with its state and settings. While a browser sign-in is open, it checks again every few seconds.
async function accountConnections(){
 const list=$('acctList'),status=$('acctStatus')
 if(!list)return
 let accounts,waiting=null
 const field=(label,id,value='',type='text',placeholder='')=>'<label class="field">'+label+'<input id="'+id+'" type="'+type+'" autocomplete="off" value="'+esc(value)+'" placeholder="'+esc(placeholder)+'"></label>'
 const checks=(service,a)=>accountPermissions[service].map(([p,name,what])=>'<label class="check"><input type="checkbox" data-perm="'+service+'" value="'+p+'"'+((a.permissions?.length?a.permissions.includes(p):!p.includes('.'))?' checked':'')+'> '+esc(name)+' · '+esc(what)+'</label>').join('')
 const state=a=>a.connected?'Connected'+(a.account?' as '+a.account:''):a.server?'Set on the server':'Not connected'
 const perms=(service,a)=>a.connected&&a.permissions?.length?' · '+accountPermissions[service].filter(([p])=>a.permissions.includes(p)).map(x=>x[1]).join(', '):''
 const card=(service,title,body,a)=>'<details class="acct" data-service="'+service+'"><summary><b>'+esc(title)+'</b> <small class="'+(a.connected?'ok':'')+'">'+esc(state(a)+perms(service,a))+'</small></summary>'+body+'</details>'
 function render(){
   const g=accounts.google,m=accounts.microsoft,n=accounts.notion,t=accounts.atlassian,h=accounts.github
   const opened=[...list.querySelectorAll('details.acct[open]')].map(d=>d.dataset.service)
   list.innerHTML=
     card('google','Google · Drive and Gmail','<p class="hint">In Google Cloud Console, enable the Google Drive API and Gmail API, then create an OAuth client ID of type Desktop app under APIs &amp; Services → Credentials. Publish the OAuth consent screen: while it is in testing, Google ends the sign-in after seven days.</p>'+
       field('Client ID','gClient',g.client,'text','1234-abc.apps.googleusercontent.com')+field('Client secret'+(g.secret?' · saved, leave empty to keep':''),'gSecret','','password')+checks('google',g)+
       '<div class="row"><button class="outline" data-signin="google">'+(g.connected?'Sign in again':'Sign in with Google')+'</button>'+(g.connected?'<button class="outline" data-export="google">Copy server settings</button>':'')+(g.connected||g.client?'<button class="outline" data-forget="google">Disconnect</button>':'')+'</div>',g)+
     card('microsoft','Microsoft 365 · OneDrive, SharePoint and Outlook','<p class="hint">In Microsoft Entra ID, register an app, add the platform Mobile and desktop applications with the redirect URI http://localhost/oauth/callback, and turn on Allow public client flows. Leave the tenant empty to allow work, school and personal accounts, or enter organizations, your domain or the directory ID.</p>'+
       field('Application (client) ID','mClient',m.client,'text','00000000-0000-0000-0000-000000000000')+field('Tenant · optional','mTenant',m.tenant,'text','organizations')+checks('microsoft',m)+
       '<div class="row"><button class="outline" data-signin="microsoft">'+(m.connected?'Sign in again':'Sign in with Microsoft')+'</button>'+(m.connected?'<button class="outline" data-export="microsoft">Copy server settings</button>':'')+(m.connected||m.client?'<button class="outline" data-forget="microsoft">Disconnect</button>':'')+'</div>',m)+
     card('notion','Notion','<p class="hint">Create an internal integration at notion.so/profile/integrations, copy its secret, then share the pages and databases agents may read with the integration (••• → Connections).</p>'+
       field('Integration secret','nToken','','password',n.connected?'Saved':'ntn_…')+
       '<div class="row"><button class="outline" data-token="notion">Save and test</button>'+(n.connected?'<button class="outline" data-forget="notion">Disconnect</button>':'')+'</div>',n)+
     card('atlassian','Jira and Confluence','<p class="hint">Create an API token at id.atlassian.com → Security → API tokens. Agents act as this account and see what it can see.</p>'+
       field('Site','aUrl',t.url,'url','https://your-team.atlassian.net')+field('Account email','aEmail',t.email,'email')+field('API token'+(t.connected?' · saved, leave empty to keep':''),'aToken','','password')+
       '<div class="row"><button class="outline" data-token="atlassian">Save and test</button>'+(t.connected?'<button class="outline" data-forget="atlassian">Disconnect</button>':'')+'</div>',t)+
     card('github','GitHub','<p class="hint">A fine-grained personal access token from github.com/settings/tokens, with read access to issues, pull requests and contents of the repositories agents may use, and write access to issues to let them open issues and comment. Search and coding tools use the same token.</p>'+
       field('Token','hToken','','password',h.connected?'Saved':'github_pat_…')+
       '<div class="row"><button class="outline" data-token="github">Save and test</button>'+(h.connected?'<button class="outline" data-forget="github">Disconnect</button>':'')+'</div>',h)
   opened.forEach(s=>list.querySelector('details.acct[data-service="'+s+'"]')?.setAttribute('open',''))
   list.querySelectorAll('[data-signin]').forEach(b=>b.onclick=()=>signIn(b.dataset.signin))
   list.querySelectorAll('[data-token]').forEach(b=>b.onclick=()=>saveToken(b.dataset.token))
   list.querySelectorAll('[data-forget]').forEach(b=>b.onclick=()=>forget(b.dataset.forget))
   list.querySelectorAll('[data-export]').forEach(b=>b.onclick=()=>exportSettings(b.dataset.export))
 }
 async function load(){
   try{accounts=(await accountCall({action:'list'})).accounts}
   catch(e){list.textContent=e.message;return}
   if(!accounts){list.textContent='Start the latest Studio server and reload.';return}
   render()
 }
 // The sign-in page opens in a new tab; Studio's /oauth/callback finishes it and this list notices.
 async function signIn(service){
   const tab=window.open('','_blank')
   try{
     const body=service==='google'?{client:$('gClient').value,secret:$('gSecret').value}:{client:$('mClient').value,tenant:$('mTenant').value}
     await accountCall({action:'account-client',service,...body})
     const permissions=[...list.querySelectorAll('input[data-perm="'+service+'"]:checked')].map(i=>i.value)
     const {url}=await accountCall({action:'oauth-start',service,permissions})
     if(tab){tab.opener=null;tab.location.href=url}else window.open(url,'_blank','noopener')
     status.textContent='Finish signing in on the page that opened. Studio connects the account when you return.'
     const before=accounts[service].account+'|'+accounts[service].permissions?.join()
     clearInterval(waiting)
     let tries=0
     waiting=setInterval(async()=>{
       if(!document.body.contains(list)||++tries>100)return clearInterval(waiting)
       try{
         const next=(await accountCall({action:'list'})).accounts
         if(next[service].connected&&next[service].account+'|'+next[service].permissions?.join()!==before||next[service].connected&&!accounts[service].connected){
           clearInterval(waiting);accounts=next;render()
           status.textContent=connectorName(service)+' is connected'+(next[service].account?' as '+next[service].account:'')+'. Choose Add account tools to let agents use it.'
         }
       }catch{}
     },3000)
   }catch(e){tab?.close();status.textContent=e.message;await load()}
 }
 async function saveToken(service){
   const body=service==='notion'?{token:$('nToken').value}:service==='github'?{token:$('hToken').value}:{url:$('aUrl').value,email:$('aEmail').value,token:$('aToken').value}
   status.textContent='Checking '+connectorName(service)+'…'
   try{
     accounts=(await accountCall({action:'account-token',service,...body})).accounts
     render()
     status.textContent=connectorName(service)+' is connected. Choose Add account tools to let agents use it.'
     if(service==='github'){savedKeys.add('GitHub');if($('serviceList'))serviceSettings()}
   }catch(e){status.textContent=e.message}
 }
 // The lines a deployed agent's .env needs. They hold the sign-in, so they are copied only when asked.
 function exportSettings(service){
   const name=connectorName(service)
   dialog('Copy '+name+' server settings?','<p>These lines let a deployed agent use your '+esc(name)+' account as you. Paste them only into the .env of a server you control, and keep them as secret as a password. '+(service==='google'?'Disconnecting here ends the sign-in everywhere.':'To end it everywhere, disconnect here and remove the app at myapps.microsoft.com, or in your Microsoft account’s privacy settings.')+'</p>','Copy',async()=>{
     try{await navigator.clipboard.writeText((await accountCall({action:'account-export',service})).lines);status.textContent='Copied the '+name+' settings.'}
     catch(e){status.textContent=e.message}
   })
 }
 function forget(service){
   const name=connectorName(service)
   dialog('Disconnect '+name+'?','<p>Agents can no longer use '+esc(name)+' on this computer. Tools stay in My tools and work again when you connect.</p>'+(connectorOAuth[service]?'<label class="check"><input type="checkbox" id="acctClient"> Also remove the OAuth client settings</label>':''),'Disconnect',async()=>{
     try{accounts=(await accountCall({action:'account-forget',service,client:!!$('acctClient')?.checked})).accounts;if(service==='github'){savedKeys.delete('GitHub');if($('serviceList'))serviceSettings()};await load();status.textContent=name+' is disconnected.'}
     catch(e){status.textContent=e.message}
   })
 }
 await load()
}
const connectorName=service=>connectorServices[service]?.name||service
// Adds tools for a connected account to My tools, and to the selected agent if you like.
async function accountTools(preset){
 dialog('Add account tools','<p>Choose a service and what its agents may do. Tools that create something wait for a person to approve each run.</p>'+
   '<label class="field">Service<select id="acctPick">'+Object.entries(connectorServices).map(([k,s])=>'<option value="'+k+'"'+(k===preset?' selected':'')+'>'+esc(s.name)+'</option>').join('')+'</select></label><div id="acctToolChoice"></div>','Add tools',()=>{
     const service=$('acctPick').value
     const ops=[...document.querySelectorAll('#acctToolChoice input[data-op]:checked')].map(i=>i.dataset.op)
     if(!ops.length){toast('Choose at least one tool');return false}
     const added=installTools(connectorManifests(service,ops))
     const agentId=node(selected)?.type==='agent'?selected:null
     if(agentId&&$('acctAttach')?.checked){added.forEach(m=>{selected=agentId;placeTool(m)});show(agentId)}
     toast('Added '+added.map(m=>m.name).join(', ')+' to My tools'+(agentId&&$('acctAttach')?.checked?' and connected them':''))
   })
 const box=$('acctToolChoice'),select=$('acctPick'),agent=node(selected)?.type==='agent'?node(selected):null
 if(graph.offline){box.textContent='Local-only mode is enabled for this project. Turn it off in Permissions to use accounts.';return}
 let known={}
 try{
   const response=await fetch('/connector',{method:'POST',headers:studioHeaders(),body:'{"list":true}',signal:AbortSignal.timeout(10000)})
   const data=await response.json().catch(()=>({}))
   if(response.ok)known=Object.fromEntries(data.services.map(s=>[s.service,s]))
 }catch{}
 function choices(){
   const service=select.value,s=connectorServices[service],k=known[service],allowed=k?.permissions
   const local=diskSession&&!teamSession
   box.innerHTML=(k&&!k.configured?'<p class="hint">'+esc(s.name)+' is not connected yet. '+(local?'Connect it in Keys & connections, under Accounts.':'Ask the server administrator to set '+s.settings.join(', ')+'.')+' A deployed agent needs '+esc(s.settings.join(', '))+'.</p>'+(local?'<button class="outline" id="acctConnect">Open Keys & connections</button>':''):'')+
     Object.entries(s.operations).map(([op,o])=>{
       const missing=allowed&&o.scope&&!allowed.includes(o.scope)
       return '<label class="check toolPick"><input type="checkbox" data-op="'+op+'"'+(o.effects==='write'||missing?'':' checked')+'><span><b>'+esc(o.name)+'</b><br><small>'+esc(o.description)+(o.effects==='write'?' · can change data, so it waits for the agent\'s Approvals setting':'')+(missing?' · sign in again and allow this first':'')+'</small></span></label>'
     }).join('')+
     (agent?'<label class="check"><input type="checkbox" id="acctAttach" checked> Connect the chosen tools to '+esc(agent.name)+'</label>':'')
   if($('acctConnect'))$('acctConnect').onclick=()=>connections(null,'accounts')
 }
 select.onchange=choices
 choices()
}
