// Connected accounts on the desktop: Google and Microsoft sign in with OAuth (PKCE, through this computer's browser and
// Studio's /oauth/callback), Notion, Atlassian and GitHub use a token the person creates. Secrets go to the encrypted
// key store (acct:*, and GitHub's existing key); the rest (client ID, tenant, site, account name, permissions) is in
// connections.json. env() gives the same STUDIO_* settings a deployed agent reads (see web/runtime/connectors.js).
const crypto=require('node:crypto')
const {connectorServices,connectorOAuth,connectorScopes,connectorRequest,microsoftTenant}=require('../web/runtime/connectors')

const permissions={google:['drive','gmail','gmail.compose'],microsoft:['files','mail','mail.write']}
function accounts(data,keys,save){
 data.accounts??={}
 const pending=new Map()
 const secret=name=>keys.get('acct:'+name)||''
 function env(out){
   const a=data.accounts
   if(a.google?.client&&secret('GOOGLE_REFRESH')){
     out.STUDIO_GOOGLE_CLIENT_ID=a.google.client;out.STUDIO_GOOGLE_CLIENT_SECRET=secret('GOOGLE_SECRET');out.STUDIO_GOOGLE_REFRESH_TOKEN=secret('GOOGLE_REFRESH')
   }
   if(a.microsoft?.client&&secret('MICROSOFT_REFRESH')){
     out.STUDIO_MICROSOFT_CLIENT_ID=a.microsoft.client;out.STUDIO_MICROSOFT_REFRESH_TOKEN=secret('MICROSOFT_REFRESH')
     if(a.microsoft.tenant)out.STUDIO_MICROSOFT_TENANT=a.microsoft.tenant
   }
   if(secret('NOTION'))out.STUDIO_NOTION_TOKEN=secret('NOTION')
   if(a.atlassian?.url&&secret('ATLASSIAN')){out.STUDIO_ATLASSIAN_URL=a.atlassian.url;out.STUDIO_ATLASSIAN_EMAIL=a.atlassian.email;out.STUDIO_ATLASSIAN_TOKEN=secret('ATLASSIAN')}
   return out
 }
 // What the page may know: who is connected and with which permissions, never a secret.
 function summary(base){
   const a=data.accounts,from=k=>!!base[k]
   return {
     google:{client:a.google?.client||'',secret:!!secret('GOOGLE_SECRET'),connected:!!secret('GOOGLE_REFRESH'),account:a.google?.account||'',permissions:a.google?.permissions||[],server:from('STUDIO_GOOGLE_REFRESH_TOKEN')},
     microsoft:{client:a.microsoft?.client||'',tenant:a.microsoft?.tenant||'',connected:!!secret('MICROSOFT_REFRESH'),account:a.microsoft?.account||'',permissions:a.microsoft?.permissions||[],server:from('STUDIO_MICROSOFT_REFRESH_TOKEN')},
     notion:{connected:!!secret('NOTION'),account:a.notion?.account||'',server:from('STUDIO_NOTION_TOKEN')},
     atlassian:{connected:!!secret('ATLASSIAN'),url:a.atlassian?.url||'',email:a.atlassian?.email||'',server:from('STUDIO_ATLASSIAN_TOKEN')},
     github:{connected:!!keys.get('GitHub'),server:from('GITHUB_TOKEN')}
   }
 }
 const service=s=>{if(!Object.hasOwn(connectorServices,s))throw Error('Choose Google, Microsoft 365, Notion, Jira and Confluence or GitHub.');return s}
 // Tries one read so a wrong token is found now, not in the middle of an agent's run.
 async function test(name,env,signal){
   const probe={google:null,microsoft:null,notion:['notion_search',{query:'a'}],atlassian:['jira_search',{jql:'order by updated DESC'}],github:['github_search',{query:'is:issue is:open author:@me'}]}[name]
   if(!probe)return
   await connectorRequest(env,{service:name,operation:probe[0]},probe[1],signal)
 }
 async function change(body,envNow){
   const action=body.action,name=service(body.service)
   if(action==='account-client'){
     if(!connectorOAuth[name])throw Error('This service connects with a token.')
     const client=String(body.client||'').trim()
     if(!/^[\w.-]{8,200}$/.test(client))throw Error('Paste the OAuth client ID.')
     const entry={...data.accounts[name],client}
     if(name==='microsoft'){
       const tenant=String(body.tenant||'').trim()
       if(tenant&&!/^[\w.-]{1,100}$/.test(tenant))throw Error('Enter the tenant as organizations, common, a domain or a directory ID, or leave it empty.')
       if(tenant)entry.tenant=tenant;else delete entry.tenant
     }
     if(name==='google'){
       const given=typeof body.secret==='string'&&body.secret.trim()
       if(!given&&!secret('GOOGLE_SECRET'))throw Error('Paste the client secret of the Google OAuth client.')
       if(given)await keys.change('save','acct:GOOGLE_SECRET',given)
     }
     // A different client cannot use the old sign-in.
     if(data.accounts[name]?.client&&data.accounts[name].client!==client){await forgetSignIn(name);delete entry.account;delete entry.permissions}
     data.accounts[name]=entry;save();return
   }
   if(action==='account-token'){
     const token=String(body.token||'').trim()
     if(name==='github'){
       if(!token)throw Error('Paste a GitHub token.')
       await test(name,{GITHUB_TOKEN:token},body.signal)
       await keys.change('save','GitHub',token);return
     }
     if(name==='notion'){
       if(!token)throw Error('Paste the Notion integration secret.')
       await test(name,{STUDIO_NOTION_TOKEN:token},body.signal)
       await keys.change('save','acct:NOTION',token);data.accounts.notion={};save();return
     }
     if(name==='atlassian'){
       let url
       try{url=new URL(String(body.url||'').trim())}catch{throw Error('Enter your Atlassian site, such as https://your-team.atlassian.net.')}
       if(url.protocol!=='https:'||url.username||url.password)throw Error('Use the https:// address of your Atlassian site.')
       const email=String(body.email||'').trim()
       if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))throw Error('Enter the email address of the Atlassian account.')
       const use=token||secret('ATLASSIAN')
       if(!use)throw Error('Paste an Atlassian API token.')
       await test(name,{STUDIO_ATLASSIAN_URL:url.origin,STUDIO_ATLASSIAN_EMAIL:email,STUDIO_ATLASSIAN_TOKEN:use},body.signal)
       if(token)await keys.change('save','acct:ATLASSIAN',token)
       data.accounts.atlassian={url:url.origin,email};save();return
     }
     throw Error('This service signs in with OAuth.')
   }
   if(action==='account-forget'){
     if(name==='github'){if(keys.get('GitHub'))await keys.change('forget','GitHub');return}
     await forgetSignIn(name)
     if(name==='google'&&secret('GOOGLE_SECRET')&&body.client===true)await keys.change('forget','acct:GOOGLE_SECRET')
     if(body.client===true||!connectorOAuth[name])delete data.accounts[name]
     else if(data.accounts[name]){delete data.accounts[name].account;delete data.accounts[name].permissions}
     save();return
   }
   if(action==='oauth-start')return start(name,body)
   // The .env lines for a deployed agent, asked for by a person who chose Copy server settings.
   if(action==='account-export'){
     if(!connectorOAuth[name])throw Error('Use the token you created for this service.')
     const lines=Object.entries(env({})).filter(([k])=>k.startsWith(name==='google'?'STUDIO_GOOGLE_':'STUDIO_MICROSOFT_'))
     if(!lines.length)throw Error('Sign in first.')
     return {lines:lines.map(([k,v])=>k+'='+v).join('\n')}
   }
   throw Error('Unknown account action.')
 }
 async function forgetSignIn(name){
   const k={google:'GOOGLE_REFRESH',microsoft:'MICROSOFT_REFRESH',notion:'NOTION',atlassian:'ATLASSIAN'}[name]
   // Google ends the sign-in itself, so a copy in a server's settings stops working too.
   if(name==='google'&&secret(k))await fetch('https://oauth2.googleapis.com/revoke',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({token:secret(k)}),signal:AbortSignal.timeout(10000)}).catch(()=>{})
   if(k&&secret(k))await keys.change('forget','acct:'+k)
 }
 // The address to open in the browser. The provider sends the person back to redirect with a code.
 function start(name,body){
   const o=connectorOAuth[name],a=data.accounts[name]
   if(!o)throw Error('This service connects with a token.')
   if(!a?.client)throw Error('Save the OAuth client ID first.')
   const wanted=(Array.isArray(body.permissions)?body.permissions:[]).filter(p=>permissions[name].includes(p))
   if(!wanted.length)throw Error('Choose what agents may use.')
   if(!/^http:\/\/localhost:\d{2,5}\/oauth\/callback$/.test(body.redirect||''))throw Error('Open Studio on this computer to sign in.')
   for(const [k,p] of pending)if(p.created<Date.now()-600000)pending.delete(k)
   const state=crypto.randomBytes(24).toString('base64url'),verifier=crypto.randomBytes(48).toString('base64url')
   const challenge=crypto.createHash('sha256').update(verifier).digest('base64url'),tenant=microsoftTenant({STUDIO_MICROSOFT_TENANT:a.tenant})
   pending.set(state,{name,verifier,redirect:body.redirect,wanted,created:Date.now()})
   const url=new URL(typeof o.authorize==='function'?o.authorize(tenant):o.authorize)
   url.search=new URLSearchParams({client_id:a.client,response_type:'code',redirect_uri:body.redirect,scope:connectorScopes(name,wanted).join(' '),state,code_challenge:challenge,code_challenge_method:'S256',...o.extra}).toString()
   return {url:url.href}
 }
 // The browser comes back here after signing in. Returns the words for the page it lands on.
 async function finish(params,signal){
   const p=pending.get(params.get('state')||'')
   if(!p)return {ok:false,text:'This sign-in expired or was already used. Start it again in Keys & connections.'}
   pending.delete(params.get('state'))
   const name=p.name,label=connectorServices[name].name
   if(params.get('error'))return {ok:false,text:label+' did not connect: '+(params.get('error_description')||params.get('error')).slice(0,300)}
   const code=params.get('code')
   if(!code)return {ok:false,text:label+' sent no sign-in code. Try again.'}
   const o=connectorOAuth[name],a=data.accounts[name],tenant=microsoftTenant({STUDIO_MICROSOFT_TENANT:a?.tenant})
   const form={client_id:a.client,grant_type:'authorization_code',code,redirect_uri:p.redirect,code_verifier:p.verifier,...(name==='google'?{client_secret:secret('GOOGLE_SECRET')}:{scope:connectorScopes(name,p.wanted).join(' ')})}
   let tokens
   try{
     const res=await fetch(typeof o.token==='function'?o.token(tenant):o.token,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams(form),signal})
     tokens=await res.json().catch(()=>({}))
     if(!res.ok)return {ok:false,text:label+' refused the sign-in: '+String(tokens.error_description||tokens.error||res.status).slice(0,300)}
   }catch(e){return {ok:false,text:label+' could not be reached: '+e.message}}
   if(!tokens.refresh_token)return {ok:false,text:label+' gave no lasting sign-in. '+(name==='google'?'Remove Sentinel Studio from your Google account’s third-party access and connect again.':'Check that the app may use offline_access.')}
   // Who signed in, to show in Keys & connections.
   let account=''
   try{
     if(name==='google'&&tokens.id_token)account=JSON.parse(Buffer.from(tokens.id_token.split('.')[1],'base64url').toString('utf8')).email||''
     if(name==='microsoft'){const me=await (await fetch('https://graph.microsoft.com/v1.0/me?$select=mail,userPrincipalName',{headers:{Authorization:'Bearer '+tokens.access_token},signal})).json();account=me.mail||me.userPrincipalName||''}
   }catch{}
   await keys.change('save','acct:'+(name==='google'?'GOOGLE_REFRESH':'MICROSOFT_REFRESH'),tokens.refresh_token)
   data.accounts[name]={...a,account:String(account).slice(0,200),permissions:p.wanted};save()
   return {ok:true,text:label+' is connected'+(account?' as '+account:'')+'. You can close this tab and return to Studio.'}
 }
 // Keeps a renewed refresh token, so a sign-in lasts as long as the account is used.
 const store={get:()=>'',save:async(name,token)=>{if(name==='microsoft')await keys.change('save','acct:MICROSOFT_REFRESH',token)}}
 return {env,summary,change,finish,store}
}
module.exports={accounts,permissions}
