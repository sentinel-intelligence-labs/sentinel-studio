// Signing in to MCP servers from desktop Studio (see web/runtime/mcp-auth.js for the protocol). The browser opens the
// service's sign-in page and comes back to Studio's /oauth/callback. Tokens and the client Studio registered are kept
// in the encrypted key store as mcpauth:NAME; runs read them as the server settings a deployed agent would use.
const crypto=require('node:crypto')
const {mcpAuthChallenge,mcpAuthDiscover,mcpRegisterClient,mcpAuthorizeUrl,mcpTokenRequest,setMcpTokenSink,mcpForgetToken}=require('../web/runtime/mcp-auth')
const {securityRules}=require('../web/runtime/security')
function mcpSignIn(keys){
 const pending=new Map()
 const read=name=>{try{return JSON.parse(keys.get('mcpauth:'+name)||'null')}catch{return null}}
 const write=(name,value)=>keys.change('save','mcpauth:'+name,JSON.stringify(value))
 // Tokens the runtime renews are saved, so the next start uses the newest refresh token.
 setMcpTokenSink(async(server,t)=>{const saved=read(server);if(saved)await write(server,{...saved,access:t.access,refresh:t.refresh,expires:t.expires})})
 // Asks the server whether it needs a sign-in: a 401 with its challenge, or null when it answers without one.
 async function challenge(url,signal){
   const response=await fetch(securityRules().checkAddress(url,'Use an HTTPS address, or http:// on this computer.'),{method:'POST',redirect:'error',signal,headers:{'Content-Type':'application/json',Accept:'application/json, text/event-stream'},
     body:JSON.stringify({jsonrpc:'2.0',id:1,method:'initialize',params:{protocolVersion:'2025-11-25',capabilities:{},clientInfo:{name:'Sentinel Studio',version:'1.0'}}})})
   await response.body?.cancel()
   if(response.status===401)return mcpAuthChallenge(response.headers.get('www-authenticate'))
   if(!response.ok)throw Error(new URL(url).host+' answered '+response.status+'. Check the address.')
   return null
 }
 // Starts a sign-in. Returns {open} with the sign-in page, or {ready:true} when the server needs none.
 async function start(name,url,redirect,given={},signal=AbortSignal.timeout(30000)){
   if(!/^http:\/\/localhost:\d{2,5}\/oauth\/callback$/.test(redirect||''))throw Error('Open Studio on this computer to sign in.')
   const asked=await challenge(url,signal)
   if(!asked)return {ready:true}
   const auth=await mcpAuthDiscover(url,asked,signal)
   // A saved registration is reused while the redirect address (Studio's port) stays the same.
   const saved=read(name)
   const id=String(given.clientId||'').trim()
   const client=id?{id,secret:String(given.clientSecret||'').trim(),method:given.clientSecret?'client_secret_post':'none'}
     :saved?.client&&saved.redirect===redirect&&saved.issuer===auth.issuer?saved.client:await mcpRegisterClient(auth,redirect,signal)
   const state=crypto.randomBytes(24).toString('base64url'),verifier=crypto.randomBytes(48).toString('base64url')
   for(const [k,p] of pending)if(Date.now()-p.created>600000)pending.delete(k)
   pending.set(state,{name,url,auth,client,verifier,redirect,created:Date.now()})
   return {open:mcpAuthorizeUrl(auth,client,{redirect,state,challenge:crypto.createHash('sha256').update(verifier).digest('base64url')})}
 }
 // The browser came back with ?code&state. null: not an MCP sign-in.
 async function finish(params,signal){
   const p=pending.get(params.get('state')||'')
   if(!p)return null
   pending.delete(params.get('state'))
   if(params.get('error'))return {ok:false,text:'The sign-in to '+p.name+' was cancelled or refused'+(params.get('error_description')?': '+String(params.get('error_description')).slice(0,200):'')+'.'}
   try{
     const t=await mcpTokenRequest(p.auth,p.client,{grant_type:'authorization_code',code:String(params.get('code')||''),redirect_uri:p.redirect,code_verifier:p.verifier},signal)
     mcpForgetToken(p.name)
     await write(p.name,{url:p.url,issuer:p.auth.issuer,redirect:p.redirect,client:p.client,access:t.access_token,refresh:t.refresh_token||'',
       expires:Date.now()+(Number(t.expires_in)>0?Number(t.expires_in)*1000:3600000),scope:String(t.scope||p.auth.scope||'').slice(0,1000)})
     return {ok:true,text:'Signed in to '+p.name+'. You can close this page and go back to Sentinel Studio.'}
   }catch(e){return {ok:false,text:e.message}}
 }
 // The settings a run reads for a signed-in server.
 function env(name){
   const s=read(name)
   if(!s?.access)return {}
   const k='STUDIO_MCP_SERVER_'+name+'_'
   return {[k+'TOKEN']:s.access,[k+'TOKEN_EXPIRES']:String(s.expires||0),...(s.refresh?{[k+'REFRESH_TOKEN']:s.refresh,[k+'CLIENT_ID']:s.client.id,[k+'CLIENT_METHOD']:s.client.method||'none',...(s.client.secret?{[k+'CLIENT_SECRET']:s.client.secret}:{})}:{})}
 }
 // For a server package: the address and the sign-in, as .env lines.
 function serverSettings(name){
   const s=read(name)
   if(!s?.refresh)throw Error(name+' has no lasting sign-in to copy. Sign in again, or use a token on the server.')
   const k='STUDIO_MCP_SERVER_'+name+'_'
   return [k+'URL='+s.url,k+'REFRESH_TOKEN='+s.refresh,k+'CLIENT_ID='+s.client.id,...(s.client.secret?[k+'CLIENT_SECRET='+s.client.secret,k+'CLIENT_METHOD='+(s.client.method||'client_secret_basic')]:[])].join('\n')
 }
 async function forget(name){mcpForgetToken(name);if(keys.get('mcpauth:'+name))await keys.change('forget','mcpauth:'+name)}
 return {start,finish,env,serverSettings,forget,signedIn:name=>!!read(name)?.access}
}
module.exports={mcpSignIn}
