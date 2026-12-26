// Sign-in to MCP servers, as the MCP authorization specification (2025-11-25) describes: OAuth 2.1 with PKCE and the
// resource indicator. The server's 401 points to its protected resource metadata (RFC 9728), which names the
// authorization server; its metadata (RFC 8414 or OpenID) gives the endpoints. Studio registers itself there
// (dynamic client registration, RFC 7591) unless a client ID was given. The flow follows the MCP TypeScript SDK's.
// Desktop Studio signs in with these functions; deployed agents use mcpAccessToken to renew an access token.
if(typeof securityRules!=='function')var securityRules=require('./security').securityRules

// The resource_metadata address and scope a 401's WWW-Authenticate header names.
function mcpAuthChallenge(header){
 const text=String(header||''),param=k=>text.match(new RegExp(k+'="([^"]*)"'))?.[1]||text.match(new RegExp(k+'=([^\\s,]+)'))?.[1]||''
 return {resourceMetadata:param('resource_metadata'),scope:param('scope')}
}
// Reads JSON from an HTTPS address (or one on this computer). null when there is none.
async function mcpAuthJson(address,signal,init={}){
 const url=securityRules().checkAddress(address,'Sign-in addresses must use HTTPS.')
 const response=await fetch(url,{redirect:'error',...init,headers:{Accept:'application/json',...init.headers},signal:AbortSignal.any([signal,AbortSignal.timeout(20000)].filter(Boolean))})
 const text=await response.text()
 if(text.length>200000)throw Error('Sign-in response too large.')
 let data=null
 try{data=JSON.parse(text)}catch{}
 return {ok:response.ok,status:response.status,data}
}
// Finds how to sign in to the MCP server at serverUrl: the resource, the authorization server's endpoints and the
// scopes to ask for. challenge: from mcpAuthChallenge, when the server's 401 gave one.
async function mcpAuthDiscover(serverUrl,challenge={},signal){
 const server=new URL(serverUrl)
 const path=server.pathname.replace(/\/$/,'')
 const candidates=challenge.resourceMetadata?[challenge.resourceMetadata]:[server.origin+'/.well-known/oauth-protected-resource'+path,...(path?[server.origin+'/.well-known/oauth-protected-resource']:[])]
 let prm=null
 for(const address of candidates){const r=await mcpAuthJson(address,signal);if(r.ok&&r.data?.authorization_servers?.length){prm=r.data;break}}
 if(!prm)throw Error(server.host+' does not say how to sign in. Add a token for it instead.')
 // The metadata must be about this server, not another one.
 const resource=String(prm.resource||server.href)
 if(new URL(resource).origin!==server.origin)throw Error(server.host+' gave sign-in details for another server.')
 const issuer=new URL(String(prm.authorization_servers[0]))
 securityRules().checkAddress(issuer,'Sign-in addresses must use HTTPS.')
 const ipath=issuer.pathname.replace(/\/$/,'')
 const wellKnown=ipath?[issuer.origin+'/.well-known/oauth-authorization-server'+ipath,issuer.origin+'/.well-known/openid-configuration'+ipath,issuer.origin+ipath+'/.well-known/openid-configuration']
   :[issuer.origin+'/.well-known/oauth-authorization-server',issuer.origin+'/.well-known/openid-configuration']
 let meta=null
 for(const address of wellKnown){const r=await mcpAuthJson(address,signal);if(r.ok&&r.data?.authorization_endpoint&&r.data?.token_endpoint){meta=r.data;break}}
 if(!meta)throw Error(issuer.host+' does not publish its sign-in endpoints. Add a token for '+server.host+' instead.')
 // PKCE with S256 is required; a server that does not list it does not support it.
 if(!(meta.code_challenge_methods_supported||[]).includes('S256'))throw Error(issuer.host+' does not support secure sign-in (PKCE). Add a token for '+server.host+' instead.')
 for(const k of ['authorization_endpoint','token_endpoint','registration_endpoint'])if(meta[k])securityRules().checkAddress(meta[k],'Sign-in addresses must use HTTPS.')
 const scopes=challenge.scope||(Array.isArray(prm.scopes_supported)?prm.scopes_supported.join(' '):'')
 return {resource,issuer:issuer.href,authorization:meta.authorization_endpoint,token:meta.token_endpoint,registration:meta.registration_endpoint||'',scope:scopes.slice(0,1000),
   auth:Array.isArray(meta.token_endpoint_auth_methods_supported)?meta.token_endpoint_auth_methods_supported:[]}
}
// Registers Studio with the authorization server for one redirect address. Returns {id, secret, method}.
async function mcpRegisterClient(auth,redirect,signal){
 if(!auth.registration)throw Error(new URL(auth.issuer).host+' does not let apps register themselves. Enter a client ID from that service, or add a token instead.')
 const r=await mcpAuthJson(auth.registration,signal,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({client_name:'Sentinel Studio',redirect_uris:[redirect],
   grant_types:['authorization_code','refresh_token'],response_types:['code'],token_endpoint_auth_method:'none'})})
 if(!r.ok||typeof r.data?.client_id!=='string')throw Error(new URL(auth.issuer).host+' refused to register Sentinel Studio'+(r.data?.error_description?': '+String(r.data.error_description).slice(0,200):' ('+r.status+')')+'.')
 return {id:r.data.client_id,secret:typeof r.data.client_secret==='string'?r.data.client_secret:'',method:String(r.data.token_endpoint_auth_method||(r.data.client_secret?'client_secret_basic':'none'))}
}
// The address that opens the sign-in page.
function mcpAuthorizeUrl(auth,client,{redirect,state,challenge}){
 const url=new URL(auth.authorization)
 for(const [k,v] of Object.entries({response_type:'code',client_id:client.id,redirect_uri:redirect,code_challenge:challenge,code_challenge_method:'S256',state,resource:auth.resource,...(auth.scope?{scope:auth.scope}:{})}))url.searchParams.set(k,v)
 return url.href
}
// A token request: the authorization code after sign-in, or a refresh token later. Returns the token response.
async function mcpTokenRequest(auth,client,params,signal){
 const form=new URLSearchParams({...params,resource:auth.resource})
 const headers={'Content-Type':'application/x-www-form-urlencoded'}
 if(client.secret&&client.method==='client_secret_basic')headers.Authorization='Basic '+Buffer.from(encodeURIComponent(client.id)+':'+encodeURIComponent(client.secret)).toString('base64')
 else{form.set('client_id',client.id);if(client.secret)form.set('client_secret',client.secret)}
 const r=await mcpAuthJson(auth.token,signal,{method:'POST',headers,body:form.toString()})
 if(!r.ok||typeof r.data?.access_token!=='string')throw Error('Sign-in to '+new URL(auth.resource).host+' did not finish'+(r.data?.error?': '+String(r.data.error_description||r.data.error).slice(0,200):' ('+r.status+')')+'.')
 return r.data
}
// An access token for a named MCP server signed in with OAuth. The settings give the refresh token and client
// (STUDIO_MCP_SERVER_NAME_REFRESH_TOKEN, _CLIENT_ID and, if any, _CLIENT_SECRET), and may give a current _TOKEN with
// _TOKEN_EXPIRES (milliseconds). Tokens are kept in memory and renewed a minute before they expire, or when the server
// refuses one (renew). Desktop Studio saves renewed tokens through setMcpTokenSink, as some services issue a new
// refresh token each time.
const mcpTokens=new Map()
let mcpTokenSink=null
function setMcpTokenSink(fn){mcpTokenSink=fn}
function mcpForgetToken(server){mcpTokens.delete(server)}
async function mcpAccessToken(env,server,signal,renew=false){
 const k='STUDIO_MCP_SERVER_'+server+'_',refresh=env[k+'REFRESH_TOKEN']
 if(!refresh||!env[k+'CLIENT_ID'])return env[k+'TOKEN']||''
 const held=mcpTokens.get(server)
 if(!renew&&held&&held.expires>Date.now()+60000)return held.token
 if(!renew&&!held&&env[k+'TOKEN']&&Number(env[k+'TOKEN_EXPIRES'])>Date.now()+60000)return env[k+'TOKEN']
 const auth=held?.auth||await mcpAuthDiscover(env[k+'URL'],{},signal)
 const client={id:env[k+'CLIENT_ID'],secret:env[k+'CLIENT_SECRET']||'',method:env[k+'CLIENT_METHOD']||(env[k+'CLIENT_SECRET']?'client_secret_basic':'none')}
 const data=await mcpTokenRequest(auth,client,{grant_type:'refresh_token',refresh_token:held?.refresh||refresh},signal)
 const next={auth,token:data.access_token,refresh:data.refresh_token||held?.refresh||refresh,expires:Date.now()+(Number(data.expires_in)>0?Number(data.expires_in)*1000:3600000)}
 mcpTokens.set(server,next)
 try{await mcpTokenSink?.(server,{access:next.token,refresh:next.refresh,expires:next.expires})}catch{}
 return next.token
}
if(typeof module!=='undefined')module.exports={mcpAuthChallenge,mcpAuthDiscover,mcpRegisterClient,mcpAuthorizeUrl,mcpTokenRequest,mcpAccessToken,mcpAuthJson,setMcpTokenSink,mcpForgetToken}
