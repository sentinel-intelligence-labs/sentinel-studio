// MCP sign-in (OAuth 2.1 with PKCE, as the MCP authorization specification describes), against a local MCP server
// that requires it: discovery, client registration, the authorization request, tokens, renewal and refusals.
const test=require('node:test')
const assert=require('node:assert/strict')
const http=require('node:http'),crypto=require('node:crypto')
const {mcpAuthDiscover,mcpAccessToken,mcpForgetToken}=require('../web/runtime/mcp-auth')
const {mcpRequest}=require('../web/runtime/web-tools')
const {mcpSignIn}=require('../backend/mcp-signin')

// A service with an MCP endpoint at /mcp and its authorization server at /auth.
function service({s256=true,registration=true,resource}={}){
 const state={valid:new Set(),codes:new Map(),refresh:new Map(),registered:[],tokenRequests:[]}
 const server=http.createServer(async(req,res)=>{
   const base='http://127.0.0.1:'+server.address().port
   let body='';for await(const c of req)body+=c
   const json=(code,data,headers={})=>{res.writeHead(code,{'Content-Type':'application/json',...headers});res.end(JSON.stringify(data))}
   const url=new URL(req.url,base)
   if(url.pathname==='/.well-known/oauth-protected-resource/mcp')return json(200,{resource:resource||base+'/mcp',authorization_servers:[base+'/auth'],scopes_supported:['read','write']})
   if(url.pathname==='/.well-known/oauth-authorization-server/auth')return json(200,{issuer:base+'/auth',authorization_endpoint:base+'/auth/authorize',token_endpoint:base+'/auth/token',
     ...(registration?{registration_endpoint:base+'/auth/register'}:{}),...(s256?{code_challenge_methods_supported:['S256']}:{})})
   if(url.pathname==='/auth/register'){const r=JSON.parse(body);state.registered.push(r);return json(201,{client_id:'client-'+state.registered.length,redirect_uris:r.redirect_uris})}
   if(url.pathname==='/auth/token'){
     const f=new URLSearchParams(body);state.tokenRequests.push(Object.fromEntries(f))
     if(f.get('resource')!==base+'/mcp')return json(400,{error:'invalid_target'})
     let n
     if(f.get('grant_type')==='authorization_code'){
       const c=state.codes.get(f.get('code'))
       if(!c||crypto.createHash('sha256').update(f.get('code_verifier')).digest('base64url')!==c.challenge||c.redirect!==f.get('redirect_uri'))return json(400,{error:'invalid_grant'})
       n=1
     }else if(f.get('grant_type')==='refresh_token'){
       n=state.refresh.get(f.get('refresh_token'))
       if(!n)return json(400,{error:'invalid_grant',error_description:'refresh token used up'})
       state.refresh.delete(f.get('refresh_token'));n++
     }else return json(400,{error:'unsupported_grant_type'})
     state.valid.add('access-'+n);state.refresh.set('refresh-'+n,n)
     return json(200,{access_token:'access-'+n,token_type:'Bearer',refresh_token:'refresh-'+n,expires_in:3600})
   }
   if(url.pathname==='/mcp'){
     const token=String(req.headers.authorization||'').replace(/^Bearer /,'')
     if(!state.valid.has(token))return json(401,{error:'unauthorized'},{'WWW-Authenticate':'Bearer resource_metadata="'+base+'/.well-known/oauth-protected-resource/mcp", scope="read"'})
     const m=JSON.parse(body)
     if(!('id' in m)){res.writeHead(202);return res.end()}
     const result=m.method==='initialize'?{protocolVersion:'2025-11-25',capabilities:{tools:{}},serverInfo:{name:'fake',version:'1'}}
       :m.method==='tools/list'?{tools:[{name:'whoami',description:'Who is signed in',inputSchema:{type:'object'},annotations:{readOnlyHint:true}}]}
       :{content:[{type:'text',text:'signed in with number '+token.replace(/\D/g,'')+' ('+token+')'}]}
     return json(200,{jsonrpc:'2.0',id:m.id,result})
   }
   json(404,{})
 })
 return new Promise(r=>server.listen(0,'127.0.0.1',()=>r({server,state,base:'http://127.0.0.1:'+server.address().port,close:()=>new Promise(c=>server.close(c))})))
}
// The key store's interface, in memory.
function memoryKeys(){const m=new Map();return {get:k=>m.get(k),list:()=>[...m.keys()],change:async(a,k,v)=>{if(a==='save')m.set(k,v);else m.delete(k)},m}}
// Plays the browser: opens the sign-in page address, "approves" and returns to Studio's callback.
function approve(s,open){
 const u=new URL(open),code='code-'+crypto.randomBytes(4).toString('hex')
 s.state.codes.set(code,{challenge:u.searchParams.get('code_challenge'),redirect:u.searchParams.get('redirect_uri')})
 return new URLSearchParams({code,state:u.searchParams.get('state')})
}

test('signing in registers Studio, uses PKCE and the resource, and the MCP server then answers with the token',async()=>{
 const s=await service(),keys=memoryKeys(),signin=mcpSignIn(keys),redirect='http://localhost:4180/oauth/callback'
 try{
   const {open}=await signin.start('FAKE',s.base+'/mcp',redirect)
   const u=new URL(open)
   assert.equal(u.origin+u.pathname,s.base+'/auth/authorize')
   assert.deepEqual([u.searchParams.get('client_id'),u.searchParams.get('code_challenge_method'),u.searchParams.get('resource'),u.searchParams.get('scope'),u.searchParams.get('redirect_uri')],['client-1','S256',s.base+'/mcp','read',redirect])
   assert.deepEqual(s.state.registered[0].redirect_uris,[redirect])
   assert.equal(s.state.registered[0].token_endpoint_auth_method,'none')
   const done=await signin.finish(approve(s,open),AbortSignal.timeout(5000))
   assert.equal(done.ok,true,done.text)
   assert.equal(signin.signedIn('FAKE'),true)
   const env={STUDIO_MCP_SERVER_FAKE_URL:s.base+'/mcp',...signin.env('FAKE')}
   assert.equal(env.STUDIO_MCP_SERVER_FAKE_TOKEN,'access-1')
   const listed=await mcpRequest(env,{server:'FAKE',list:true},null,AbortSignal.timeout(5000))
   assert.deepEqual(listed.tools.map(t=>t.name),['whoami'])
   assert.equal((await mcpRequest(env,{server:'FAKE',tool:'whoami'},{},AbortSignal.timeout(5000))).answer,'signed in with number 1 ([hidden])')
   // A second sign-in on the same port reuses the registration.
   await signin.start('FAKE',s.base+'/mcp',redirect)
   assert.equal(s.state.registered.length,1)
   // An unknown state is not an MCP sign-in, so accounts can handle it.
   assert.equal(await signin.finish(new URLSearchParams({code:'x',state:'other'})),null)
 }finally{await s.close()}
})

test('a refused token is renewed once from the refresh token, and the new tokens are saved',async()=>{
 const s=await service(),keys=memoryKeys(),signin=mcpSignIn(keys)
 try{
   const {open}=await signin.start('RENEW',s.base+'/mcp','http://localhost:4180/oauth/callback')
   await signin.finish(approve(s,open))
   const env={STUDIO_MCP_SERVER_RENEW_URL:s.base+'/mcp',...signin.env('RENEW')}
   s.state.valid.clear()
   assert.equal((await mcpRequest(env,{server:'RENEW',tool:'whoami'},{},AbortSignal.timeout(5000))).answer,'signed in with number 2 ([hidden])')
   const saved=JSON.parse(keys.get('mcpauth:RENEW'))
   assert.deepEqual([saved.access,saved.refresh],['access-2','refresh-2'])
   // The service issued a new refresh token; the old one is used up, and the next renewal uses the new one.
   s.state.valid.clear()
   assert.equal((await mcpRequest(env,{server:'RENEW',tool:'whoami'},{},AbortSignal.timeout(5000))).answer,'signed in with number 3 ([hidden])')
   await signin.forget('RENEW')
   assert.equal(keys.get('mcpauth:RENEW'),undefined)
 }finally{mcpForgetToken('RENEW');await s.close()}
})

test('a server package renews its access token from the refresh token in its settings',async()=>{
 const s=await service()
 try{
   s.state.refresh.set('refresh-7',7)
   const env={STUDIO_MCP_SERVER_PKG_URL:s.base+'/mcp',STUDIO_MCP_SERVER_PKG_REFRESH_TOKEN:'refresh-7',STUDIO_MCP_SERVER_PKG_CLIENT_ID:'client-9'}
   assert.equal(await mcpAccessToken(env,'PKG',AbortSignal.timeout(5000)),'access-8')
   assert.equal(await mcpAccessToken(env,'PKG',AbortSignal.timeout(5000)),'access-8','kept until it nears expiry')
   assert.equal(s.state.tokenRequests.at(-1).client_id,'client-9')
   assert.equal((await mcpRequest(env,{server:'PKG',tool:'whoami'},{},AbortSignal.timeout(5000))).answer,'signed in with number 8 ([hidden])')
 }finally{mcpForgetToken('PKG');await s.close()}
})

test('sign-in refuses servers without PKCE, metadata for another server, and services that do not register apps',async()=>{
 for(const [options,pattern] of [[{s256:false},/does not support secure sign-in \(PKCE\)/],[{resource:'https://elsewhere.example/mcp'},/sign-in details for another server/],[{registration:false},/does not let apps register themselves/]]){
   const s=await service(options)
   try{await assert.rejects(mcpSignIn(memoryKeys()).start('X',s.base+'/mcp','http://localhost:4180/oauth/callback'),pattern)}
   finally{await s.close()}
 }
 // A client ID from the service works where registration does not.
 const s=await service({registration:false})
 try{
   const {open}=await mcpSignIn(memoryKeys()).start('X',s.base+'/mcp','http://localhost:4180/oauth/callback',{clientId:'my-app'})
   assert.equal(new URL(open).searchParams.get('client_id'),'my-app')
 }finally{await s.close()}
 await assert.rejects(mcpSignIn(memoryKeys()).start('X','https://example.com/mcp','http://evil.example/cb'),/Open Studio on this computer/)
 await assert.rejects(mcpAuthDiscover('http://127.0.0.1:9/mcp',{},AbortSignal.timeout(3000)))
})

test('without a sign-in, a 401 says how to sign in',async()=>{
 const s=await service()
 try{await assert.rejects(mcpRequest({STUDIO_MCP_SERVER_NONE_URL:s.base+'/mcp'},{server:'NONE',list:true},null,AbortSignal.timeout(5000)),/NONE asks to sign in\. Sign in to NONE in Keys & connections/)}
 finally{await s.close()}
})
