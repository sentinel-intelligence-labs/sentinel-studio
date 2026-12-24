// Connected accounts: tool files, each service's requests (with fetch replaced), the desktop sign-in and the
// settings a deployment needs. No request leaves this computer.
const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs'),os=require('node:os'),path=require('node:path')
const {connectorServices,connectorManifests,connectorRequest,connectorTokenStore,connectorScopes,adfText,adf}=require('../web/runtime/connectors')
const createWorkflow=require('../web/runtime/engine')
const {deploymentSpec}=require('../web/runtime/agent-server')
const {keyStore}=require('../backend/keys')
const {connections}=require('../backend/connections')

// Replaces fetch for one test. routes: [[pattern, (url, init) => response body or Response]].
function mockFetch(t,routes){
 const calls=[],real=globalThis.fetch
 globalThis.fetch=async(url,init={})=>{
   url=String(url)
   calls.push({url,init,body:typeof init.body==='string'?init.body:init.body instanceof URLSearchParams?init.body.toString():undefined})
   const route=routes.find(([p])=>typeof p==='string'?url.includes(p):p.test(url))
   if(!route)return new Response('{"error":"unexpected"}',{status:500})
   const out=await route[1](url,init)
   return out instanceof Response?out:new Response(JSON.stringify(out),{status:200,headers:{'Content-Type':'application/json'}})
 }
 t.after(()=>{globalThis.fetch=real})
 return calls
}
const token=(access='at-1',extra={})=>({access_token:access,expires_in:3600,...extra})

test('account tools are tool files: the engine checks them and writes need approval',()=>{
 const tools=connectorManifests('github',Object.keys(connectorServices.github.operations))
 const checked=tools.map(m=>createWorkflow.toolManifest(m))
 assert.deepEqual(checked.map(m=>m.id),['connector.github.github-search','connector.github.github-issue','connector.github.github-file','connector.github.github-code-search','connector.github.github-create-issue','connector.github.github-comment'])
 assert.deepEqual(checked.filter(m=>m.effects==='write').map(m=>m.runs.operation),['github_create_issue','github_comment'])
 // A file cannot claim a write operation only reads.
 const draft=createWorkflow.toolManifest({...connectorManifests('google',['gmail_draft'])[0],effects:'read'})
 assert.equal(draft.effects,'write')
 assert.throws(()=>createWorkflow.toolManifest({...tools[0],runs:{kind:'connector',service:'github',operation:'delete_repo'}}),/connected account operation/)
 assert.throws(()=>createWorkflow.toolManifest({...tools[0],runs:{kind:'connector',service:'dropbox',operation:'x'}}),/connected account operation/)
 assert.throws(()=>connectorManifests('dropbox',['x']),/Unknown/)
})

test('a workflow runs an account tool through the connector hook',async()=>{
 const tool=connectorManifests('notion',['notion_search'])[0]
 const seen=[]
 const n={id:2,type:'tool',value:'Plugin',name:tool.name,plugin:createWorkflow.toolManifest(tool)}
 const w=createWorkflow({nodes:[{id:1,type:'input',name:'Question'},n,{id:3,type:'output',name:'Answer'}],edges:[[1,2],[2,3]]})
 const result=await w.tryTool(n,{args:{query:'roadmap'}},{connector:async(request,args)=>{seen.push([request,args]);return {answer:'1. Roadmap · page'}}})
 assert.deepEqual(seen,[[{service:'notion',operation:'notion_search'},{query:'roadmap'}]])
 assert.match(JSON.stringify(result),/Roadmap/)
})

test('GitHub: searches, reads files and opens issues with the token',async t=>{
 const calls=mockFetch(t,[
   ['/search/issues',()=>({items:[{number:7,title:'Crash on start',state:'open',user:{login:'ana'},updated_at:'2026-12-01T00:00:00Z',repository_url:'https://api.github.com/repos/acme/app',html_url:'https://github.com/acme/app/issues/7'}]})],
   ['/contents/README.md',()=>({name:'README.md',encoding:'base64',content:Buffer.from('# App\nHello').toString('base64'),html_url:'https://github.com/acme/app/blob/main/README.md'})],
   ['/repos/acme/app/issues',(url,init)=>init.method==='POST'?{number:8,html_url:'https://github.com/acme/app/issues/8'}:{}]
 ])
 const env={GITHUB_TOKEN:'ghp_test'}
 const found=await connectorRequest(env,{service:'github',operation:'github_search'},{query:'repo:acme/app crash'})
 assert.match(found.answer,/Issue acme\/app#7 · Crash on start · open/)
 assert.equal(calls[0].init.headers.Authorization,'Bearer ghp_test')
 const file=await connectorRequest(env,{service:'github',operation:'github_file'},{repo:'https://github.com/acme/app',path:'README.md'})
 assert.match(file.answer,/# App\nHello/)
 const opened=await connectorRequest(env,{service:'github',operation:'github_create_issue'},{repo:'acme/app',title:'Docs'})
 assert.match(opened.answer,/Opened acme\/app#8/)
 assert.deepEqual(JSON.parse(calls.at(-1).body),{title:'Docs',body:''})
 await assert.rejects(connectorRequest(env,{service:'github',operation:'github_file'},{repo:'acme/app',path:'../x'}),/path/)
 await assert.rejects(connectorRequest({},{service:'github',operation:'github_search'},{query:'x'}),/GitHub is not connected/)
})

test('errors say who refused and what to do',async t=>{
 mockFetch(t,[['api.github.com',()=>new Response('{"message":"Bad credentials"}',{status:401})],['api.notion.com',()=>new Response('{"message":"slow"}',{status:429})]])
 await assert.rejects(connectorRequest({GITHUB_TOKEN:'x'},{service:'github',operation:'github_search'},{query:'x'}),/GitHub refused the sign-in \(401: Bad credentials\)\. Connect the account again/)
 await assert.rejects(connectorRequest({STUDIO_NOTION_TOKEN:'x'},{service:'notion',operation:'notion_search'},{query:'x'}),/Notion asks to slow down/)
})

test('Google: renews access with the refresh token, searches Drive, reads a Doc and saves a Gmail draft',async t=>{
 let renewals=0
 const calls=mockFetch(t,[
   ['oauth2.googleapis.com/token',()=>{renewals++;return token('g-access')}],
   [/\/drive\/v3\/files\?/,()=>({files:[{id:'1AbCdEfGhIjK',name:'Plan',mimeType:'application/vnd.google-apps.document',modifiedTime:'2026-11-02T10:00:00Z',webViewLink:'https://docs.google.com/document/d/1AbCdEfGhIjK'}]})],
   ['/export?',()=>new Response('Quarterly plan text',{status:200,headers:{'Content-Type':'text/plain'}})],
   [/\/drive\/v3\/files\/1AbCdEfGhIjK\?/,()=>({id:'1AbCdEfGhIjK',name:'Plan',mimeType:'application/vnd.google-apps.document',webViewLink:'https://docs.google.com/document/d/1AbCdEfGhIjK'})],
   ['/gmail/v1/users/me/drafts',()=>({id:'d1'})]
 ])
 const env={STUDIO_GOOGLE_CLIENT_ID:'cid',STUDIO_GOOGLE_CLIENT_SECRET:'cs',STUDIO_GOOGLE_REFRESH_TOKEN:'g-refresh-1'}
 const found=await connectorRequest(env,{service:'google',operation:'drive_search'},{query:"Tom's plan"})
 assert.match(found.answer,/1\. Plan · Google document · changed 2026-11-02/)
 assert.match(decodeURIComponent(calls[1].url.replace(/\+/g,' ')),/fullText contains 'Tom\\'s plan'/)
 assert.equal(calls[1].init.headers.Authorization,'Bearer g-access')
 assert.match(calls[0].body,/client_secret=cs/)
 assert.match(calls[0].body,/grant_type=refresh_token/)
 const doc=await connectorRequest(env,{service:'google',operation:'drive_read'},{file:'https://docs.google.com/document/d/1AbCdEfGhIjK/edit'})
 assert.match(doc.answer,/Quarterly plan text/)
 const draft=await connectorRequest(env,{service:'google',operation:'gmail_draft'},{to:'ana@example.com',subject:'Résumé',body:'Hi'})
 assert.match(draft.answer,/has not been sent/)
 const raw=Buffer.from(JSON.parse(calls.at(-1).body).message.raw.replace(/-/g,'+').replace(/_/g,'/'),'base64').toString('utf8')
 assert.match(raw,/To: ana@example\.com/)
 assert.match(raw,/Subject: =\?UTF-8\?B\?/)
 assert.equal(renewals,1,'the access token is reused while it is valid')
 await assert.rejects(connectorRequest(env,{service:'google',operation:'gmail_draft'},{to:'not an address',subject:'x',body:'y'}),/email addresses/)
})

test('Microsoft: a renewed refresh token goes to the store, and personal accounts search their OneDrive',async t=>{
 const calls=mockFetch(t,[
   ['login.microsoftonline.com/organizations/oauth2/v2.0/token',()=>token('m-access',{refresh_token:'m-refresh-2'})],
   ['/search/query',()=>new Response('{"error":{"message":"not supported for MSA"}}',{status:400})],
   ['/me/drive/root/search',()=>({value:[{id:'item1',name:'Budget.xlsx',webUrl:'https://onedrive.live.com/x',lastModifiedDateTime:'2026-10-01T00:00:00Z',parentReference:{driveId:'drive1'}}]})],
   ['/me/messages?',()=>({value:[{id:'AAMkAD-msg-1',subject:'Invoice',from:{emailAddress:{name:'Ana',address:'ana@example.com'}},receivedDateTime:'2026-12-01T09:30:00Z',bodyPreview:'Please pay'}]})]
 ])
 const saved=[]
 const store={get:()=>'',save:async(service,value)=>saved.push([service,value])}
 const env={STUDIO_MICROSOFT_CLIENT_ID:'mid',STUDIO_MICROSOFT_REFRESH_TOKEN:'m-refresh-1',STUDIO_MICROSOFT_TENANT:'organizations'}
 const files=await connectorRequest(env,{service:'microsoft',operation:'files_search'},{query:'budget'},undefined,store)
 assert.match(files.answer,/Budget\.xlsx · changed 2026-10-01\n   ID drive1\/item1/)
 assert.deepEqual(saved,[['microsoft','m-refresh-2']])
 assert.doesNotMatch(calls[0].body,/client_secret/)
 assert.match(decodeURIComponent(calls[0].body.replace(/\+/g,' ')),/scope=https:\/\/graph\.microsoft\.com\/\.default offline_access/)
 const mail=await connectorRequest(env,{service:'microsoft',operation:'mail_search'},{query:'invoice'},undefined,store)
 assert.match(mail.answer,/Invoice\n   From Ana <ana@example\.com> · 2026-12-01 09:30/)
})

test('Notion and Jira: pages as text, JQL search and comments in Atlassian document format',async t=>{
 const calls=mockFetch(t,[
   ['/v1/pages/',()=>({object:'page',url:'https://notion.so/p',properties:{Name:{type:'title',title:[{plain_text:'Onboarding'}]},Owner:{type:'people',people:[{name:'Ana'}]}}})],
   ['/children',()=>({results:[{type:'heading_2',heading_2:{rich_text:[{plain_text:'Week one'}]}},{type:'to_do',to_do:{checked:true,rich_text:[{plain_text:'Laptop'}]}}],has_more:false})],
   ['/rest/api/3/search/jql',()=>({issues:[{key:'SUP-1',fields:{summary:'Login fails',status:{name:'Open'},assignee:null,updated:'2026-12-20T00:00:00Z'}}]})],
   ['/comment',()=>({id:'1'})]
 ])
 const page=await connectorRequest({STUDIO_NOTION_TOKEN:'ntn'},{service:'notion',operation:'notion_read'},{page:'https://www.notion.so/Onboarding-0123456789abcdef0123456789abcdef'})
 assert.match(page.answer,/^Onboarding \(https:\/\/notion\.so\/p\)\nOwner: Ana\n\n## Week one\n\[x\] Laptop$/)
 assert.match(calls[0].url,/\/pages\/0123456789abcdef0123456789abcdef$/)
 const jira={STUDIO_ATLASSIAN_URL:'https://acme.atlassian.net',STUDIO_ATLASSIAN_EMAIL:'bot@acme.test',STUDIO_ATLASSIAN_TOKEN:'tok'}
 const issues=await connectorRequest(jira,{service:'atlassian',operation:'jira_search'},{jql:'project = SUP'})
 assert.match(issues.answer,/SUP-1 · Login fails · Open · unassigned · updated 2026-12-20\n   https:\/\/acme\.atlassian\.net\/browse\/SUP-1/)
 assert.equal(calls[2].init.headers.Authorization,'Basic '+Buffer.from('bot@acme.test:tok').toString('base64'))
 await connectorRequest(jira,{service:'atlassian',operation:'jira_comment'},{key:'sup-1',comment:'Line one\nLine two\n\nNext'})
 const body=JSON.parse(calls.at(-1).body).body
 assert.equal(adfText(body),'Line one\nLine two\nNext\n')
 assert.deepEqual(adf('a'),{type:'doc',version:1,content:[{type:'paragraph',content:[{type:'text',text:'a'}]}]})
 await assert.rejects(connectorRequest({...jira,STUDIO_ATLASSIAN_URL:'http://acme.atlassian.net'},{service:'atlassian',operation:'jira_search'},{jql:'x'}),/https:\/\//)
})

test('a deployed agent keeps Microsoft’s renewed sign-in until the administrator sets a new one',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'studio-tokens-'))
 try{
   const env={STUDIO_MICROSOFT_REFRESH_TOKEN:'first'}
   const store=connectorTokenStore(dir,env)
   assert.equal(store.get('microsoft'),'')
   await store.save('microsoft','renewed')
   assert.equal(connectorTokenStore(dir,env).get('microsoft'),'renewed')
   assert.equal(connectorTokenStore(dir,{STUDIO_MICROSOFT_REFRESH_TOKEN:'new from admin'}).get('microsoft'),'')
 }finally{fs.rmSync(dir,{recursive:true,force:true})}
})

test('the desktop signs in with PKCE, keeps the refresh token encrypted and gives runs the settings',async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'studio-acct-'))
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
 const keys=keyStore(dir,'win32',async(mode,values)=>values)
 const c=connections(dir,keys,{})
 await assert.rejects(c.change({action:'oauth-start',service:'google',permissions:['drive'],redirect:'http://localhost:4180/oauth/callback'}),/client ID first/)
 await assert.rejects(c.change({action:'account-client',service:'google',client:'1234-abc.apps.googleusercontent.com'}),/client secret/)
 await c.change({action:'account-client',service:'google',client:'1234-abc.apps.googleusercontent.com',secret:'GOCSPX-secret'})
 await assert.rejects(c.change({action:'oauth-start',service:'google',permissions:['drive'],redirect:'https://evil.example/cb'}),/this computer/)
 const {url}=await c.change({action:'oauth-start',service:'google',permissions:['drive','gmail','admin'],redirect:'http://localhost:4180/oauth/callback'})
 const u=new URL(url),q=u.searchParams
 assert.equal(u.origin+u.pathname,'https://accounts.google.com/o/oauth2/v2/auth')
 assert.equal(q.get('code_challenge_method'),'S256')
 assert.equal(q.get('access_type'),'offline')
 assert.deepEqual(q.get('scope').split(' '),connectorScopes('google',['drive','gmail']))
 const calls=mockFetch(t,[['oauth2.googleapis.com/token',()=>({access_token:'a',refresh_token:'g-refresh',id_token:'x.'+Buffer.from(JSON.stringify({email:'me@example.com'})).toString('base64url')+'.y'})]])
 const wrong=await c.finishSignIn(new URLSearchParams({state:'nope',code:'c'}))
 assert.equal(wrong.ok,false)
 const done=await c.finishSignIn(new URLSearchParams({state:q.get('state'),code:'the-code'}))
 assert.deepEqual(done,{ok:true,text:'Google is connected as me@example.com. You can close this tab and return to Studio.'})
 const sent=new URLSearchParams(calls[0].body)
 assert.equal(sent.get('code'),'the-code')
 assert.equal(sent.get('client_secret'),'GOCSPX-secret')
 assert.ok(sent.get('code_verifier').length>=43)
 const again=await c.finishSignIn(new URLSearchParams({state:q.get('state'),code:'the-code'}))
 assert.equal(again.ok,false,'a sign-in link works once')
 const env=c.env()
 assert.equal(env.STUDIO_GOOGLE_REFRESH_TOKEN,'g-refresh')
 assert.equal(env.STUDIO_GOOGLE_CLIENT_SECRET,'GOCSPX-secret')
 const summary=c.summary().accounts
 assert.deepEqual(summary.google,{client:'1234-abc.apps.googleusercontent.com',secret:true,connected:true,account:'me@example.com',permissions:['drive','gmail'],server:false})
 assert.ok(!JSON.stringify(c.summary()).includes('g-refresh'))
 assert.ok(!fs.readFileSync(path.join(dir,'connections.json'),'utf8').includes('g-refresh'))
 assert.match((await c.change({action:'account-export',service:'google'})).lines,/^STUDIO_GOOGLE_CLIENT_ID=1234-abc\.apps\.googleusercontent\.com\nSTUDIO_GOOGLE_CLIENT_SECRET=GOCSPX-secret\nSTUDIO_GOOGLE_REFRESH_TOKEN=g-refresh$/)
 // Disconnecting ends the sign-in at Google and here.
 const revoke=mockFetch(t,[['oauth2.googleapis.com/revoke',()=>({})]])
 await c.change({action:'account-forget',service:'google'})
 assert.equal(revoke.length,1)
 assert.equal(c.env().STUDIO_GOOGLE_REFRESH_TOKEN,undefined)
 assert.equal(c.summary().accounts.google.client,'1234-abc.apps.googleusercontent.com')
})

test('Microsoft signs in as a public client; token services are checked before they are saved',async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'studio-acct-'))
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
 const keys=keyStore(dir,'win32',async(mode,values)=>values)
 const c=connections(dir,keys,{})
 await c.change({action:'account-client',service:'microsoft',client:'00000000-1111-2222-3333-444444444444',tenant:'organizations'})
 const {url}=await c.change({action:'oauth-start',service:'microsoft',permissions:['files','mail.write'],redirect:'http://localhost:4180/oauth/callback'})
 assert.match(url,/^https:\/\/login\.microsoftonline\.com\/organizations\/oauth2\/v2\.0\/authorize\?/)
 const state=new URL(url).searchParams.get('state')
 const calls=mockFetch(t,[['/oauth2/v2.0/token',()=>({access_token:'a',refresh_token:'m-refresh'})],['/v1.0/me',()=>({userPrincipalName:'me@contoso.test'})],
   ['api.notion.com',(u,init)=>init.headers.Authorization==='Bearer good'?{results:[]}:new Response('{}',{status:401})]])
 const denied=await c.finishSignIn(new URLSearchParams({state,error:'access_denied',error_description:'The user cancelled.'}))
 assert.deepEqual(denied,{ok:false,text:'Microsoft 365 did not connect: The user cancelled.'})
 const again=(await c.change({action:'oauth-start',service:'microsoft',permissions:['files'],redirect:'http://localhost:4180/oauth/callback'})).url
 const done=await c.finishSignIn(new URLSearchParams({state:new URL(again).searchParams.get('state'),code:'c'}))
 assert.equal(done.ok,true)
 assert.doesNotMatch(calls[0].body,/client_secret/)
 const env=c.env()
 assert.equal(env.STUDIO_MICROSOFT_REFRESH_TOKEN,'m-refresh')
 assert.equal(env.STUDIO_MICROSOFT_TENANT,'organizations')
 assert.equal(c.summary().accounts.microsoft.account,'me@contoso.test')
 // A renewed refresh token replaces the saved one.
 await c.accountStore.save('microsoft','m-refresh-2')
 assert.equal(c.env().STUDIO_MICROSOFT_REFRESH_TOKEN,'m-refresh-2')
 await assert.rejects(c.change({action:'account-token',service:'notion',token:'bad'}),/Notion refused the sign-in/)
 assert.equal(c.env().STUDIO_NOTION_TOKEN,undefined)
 await c.change({action:'account-token',service:'notion',token:'good'})
 assert.equal(c.env().STUDIO_NOTION_TOKEN,'good')
 await assert.rejects(c.change({action:'account-token',service:'atlassian',url:'http://acme.atlassian.net',email:'a@b.co',token:'t'}),/https:\/\//)
 await assert.rejects(c.change({action:'account-forget',service:'dropbox'}),/Choose Google/)
})

test('a deployment lists the settings its account tools need',()=>{
 const tools=[...connectorManifests('google',['drive_search']),...connectorManifests('atlassian',['jira_search'])].map(m=>createWorkflow.toolManifest(m))
 const spec=deploymentSpec({name:'Helper',nodes:[{id:'i',type:'input',name:'Question'},{id:'a',type:'agent',name:'Agent',role:'Helper',systemPrompt:'Help.',model:'custom:FAKE:m',toolMode:'Automatic'},...tools.map((plugin,k)=>({id:'t'+k,type:'tool',value:'Plugin',name:plugin.name,plugin})),{id:'o',type:'output',name:'Answer'}],edges:[['i','a'],['t0','a'],['t1','a'],['a','o']]})
 for(const k of ['STUDIO_GOOGLE_CLIENT_ID','STUDIO_GOOGLE_CLIENT_SECRET','STUDIO_GOOGLE_REFRESH_TOKEN','STUDIO_ATLASSIAN_URL','STUDIO_ATLASSIAN_EMAIL','STUDIO_ATLASSIAN_TOKEN'])assert.ok(spec.requirements.includes(k),k)
})
