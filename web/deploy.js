// Uncompressed ZIP with fixed filenames, also usable when Studio is opened from disk.
function zipFiles(files){
 const encoder=new TextEncoder(),entries=[],index=[]
 let offset=0
 function header(...fields){
   const b=new Uint8Array(fields.flat().length*2),v=new DataView(b.buffer)
   fields.flat().forEach((x,i)=>v.setUint16(2*i,x,true))
   return b
 }
 const dword=x=>[x,x>>>16]
 const table=Array.from({length:256},(_,i)=>{
   for(let k=0;k<8;k++)i=i&1?0xedb88320^(i>>>1):i>>>1
   return i
 })
 for(const [path,source] of Object.entries(files)){
   const name=encoder.encode(path),data=encoder.encode(source)
   let crc=-1
   for(const byte of data)crc=(crc>>>8)^table[(crc^byte)&255]
   const common=[20,0,0,0,33,...dword(~crc),...dword(data.length),...dword(data.length),name.length,0]
   const start=header(dword(0x04034b50),common)
   entries.push(start,name,data)
   index.push(header(dword(0x02014b50),20,common,0,0,0,0,0,dword(offset)),name)
   offset+=start.length+name.length+data.length
 }
 const count=entries.length/3
 const end=header(dword(0x06054b50),0,0,count,count,dword(index.reduce((s,x)=>s+x.length,0)),dword(offset),0)
 return new Blob([...entries,...index,end],{type:'application/zip'})
}

const chatPage=`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Sentinel · Agent chat</title>
<style>
*{box-sizing:border-box}body{background:#f6f8fc;color:#172340;font:16px system-ui;margin:0}
main{margin:5vh auto;max-width:690px;padding:24px}small{color:#3267ef;font-weight:650}
input,textarea,button{font:inherit;padding:12px;border:1px solid #d6deed;border-radius:10px;width:100%;margin:6px 0 14px}
button{background:#3267ef;color:white;cursor:pointer;border:none}button:disabled{opacity:.5}.attach{display:inline-block;cursor:pointer;color:#3267ef;font-weight:600;margin:0 0 8px}.link{background:none;color:#3267ef;width:auto;padding:0 4px;margin:0;text-decoration:underline}#attached{display:block;margin-bottom:8px}
p,div.reply{white-space:pre-wrap;overflow-wrap:anywhere;background:white;border-radius:14px;padding:16px;line-height:1.6}
.user{background:#e6eeff;margin-left:12%}label,aside{font-size:14px;color:#495979}aside{margin-bottom:16px}
.steps{background:white;border-radius:14px;padding:10px 16px;margin:0 0 16px;font-size:14px;color:#495979}.steps summary{cursor:pointer}.steps ol{margin:8px 0 0;padding-left:22px;line-height:1.5}
.rate{display:flex;gap:8px;margin:-8px 0 12px}.rate button{width:auto;margin:0;padding:4px 10px;background:white;border:1px solid #d6deed;color:#172340}
</style><main><small>SENTINEL STUDIO</small><h1>Agent chat</h1>
<aside>Messages may be processed by the server’s configured AI providers and online tools. <span id="access">Ask the server owner for a chat token.</span></aside>
<p id="account" hidden></p>
<form><label id="tokenField">Chat token<input id="token" type="password" autocomplete="off" required></label>
<section aria-live="polite"></section><label><span id="caption">Message</span><textarea id="message" required rows="3" maxlength="8000"></textarea></label>
<label class="attach" title="Attach images or PDF files for the agent to read">Attach<input type="file" id="files" accept="image/png,image/jpeg,image/webp,image/gif,application/pdf" multiple hidden></label><small id="attached"></small><button>Send</button><button type="button" id="decline" hidden>Decline and stop</button><aside id="status" role="status"></aside></form></main>
<script>
${[chartSpec,answerParts,chartNumber,chartSvg].join('\n')}
const token=document.querySelector('#token'),entry=document.querySelector('#message'),button=document.querySelector('button'),info=document.querySelector('#status')
const decline=document.querySelector('#decline'),caption=document.querySelector('#caption')
let session,review,steps
// Images or PDF files sent with the next message, for models that can read them: up to four, 10 MB in all.
let attachments=[]
function showAttached(){
 const box=document.getElementById('attached')
 box.textContent=attachments.length?'Attached: '+attachments.map(a=>a.name).join(', ')+' ':''
 if(attachments.length){const clear=document.createElement('button');clear.type='button';clear.className='link';clear.textContent='Remove';clear.onclick=()=>{attachments=[];showAttached()};box.append(clear)}
}
document.getElementById('files').onchange=async e=>{
 for(const f of e.target.files){
  if(attachments.length>=4){info.textContent='Attach up to four images or PDF files.';break}
  if(attachments.reduce((n,a)=>n+a.size,0)+f.size>10e6){info.textContent=f.name+' is too large: attachments are limited to 10 MB in all.';continue}
  const data=await new Promise((ok,no)=>{const r=new FileReader();r.onload=()=>ok(String(r.result).split(',')[1]||'');r.onerror=no;r.readAsDataURL(f)})
  attachments.push({name:f.name,type:f.type,size:f.size,data})
 }
 e.target.value='';showAttached()
}
const attachedFiles=()=>attachments.length?{attachments:attachments.map(({name,type,data})=>({name,type,data}))}:{}
// The steps of an autonomous agent, listed as they happen.
function addStep(text){
 if(!steps){
  const d=document.createElement('details');d.className='steps';d.open=true
  steps={d,summary:document.createElement('summary'),list:document.createElement('ol'),count:0}
  d.append(steps.summary,steps.list);document.querySelector('section').append(d)
 }
 const li=document.createElement('li');li.textContent=text;steps.list.append(li)
 steps.summary.textContent='Steps ('+(++steps.count)+')'
}
const auth=()=>token.value.trim()?{Authorization:'Bearer '+token.value.trim()}:{}
// With single sign-on the page uses the sign-in session instead of a token.
fetch('/auth/me').then(async r=>{
 const me=await r.json()
 if(!me.sso)return
 const account=document.querySelector('#account')
 document.querySelector('#tokenField').hidden=true;token.required=false;account.hidden=false
 document.querySelector('#access').textContent='Sign in with your work account.'
 if(me.user){account.textContent='Signed in as '+me.user+' · ';const out=document.createElement('a');out.href='/logout';out.textContent='Sign out';account.append(out)}
 else{const a=document.createElement('a');a.href='/login';a.textContent='Sign in to chat';account.append(a);button.disabled=true}
}).catch(()=>{})
function resetReview(){
 review=undefined;decline.hidden=true;entry.maxLength=8000;entry.value='';button.textContent='Send';caption.textContent='Message'
}
token.oninput=()=>{session=undefined;resetReview();document.querySelector('section').replaceChildren()}
decline.onclick=()=>send(false)
function add(text,kind){
 // Charts in a reply show as SVG between its paragraphs.
 const parts=kind==='reply'?answerParts(text):[]
 if(parts.some(x=>x.chart)){
  const box=document.createElement('div');box.className=kind
  for(const x of parts)if(x.chart)box.insertAdjacentHTML('beforeend',chartSvg(x.chart));else if(x.text.trim()){const t=document.createElement('div');t.textContent=x.text.trim();box.append(t)}
  return document.querySelector('section').append(box)
 }
 const p=document.createElement('p');p.className=kind
 // Files an autonomous agent shared arrive as Download lines and become links.
 text.split('\\n').forEach((line,i)=>{
  if(i)p.append('\\n')
  const m=kind==='reply'&&line.match(/^Download · (.+) → (\\/files\\/[a-f0-9]{32}\\/\\S+)$/)
  if(!m)return p.append(line)
  const a=document.createElement('a');a.href=m[2];a.download='';a.textContent='Download · '+m[1];p.append(a)
 })
 document.querySelector('section').append(p)
}
function rate(turn){
 const row=document.createElement('div');row.className='rate'
 for(const [rating,label] of [['up','👍 Helpful'],['down','👎 Not helpful']]){
  const b=document.createElement('button');b.type='button';b.textContent=label
  b.onclick=async()=>{row.querySelectorAll('button').forEach(x=>x.disabled=true);try{await fetch('/feedback',{method:'POST',headers:{...auth(),'Content-Type':'application/json'},body:JSON.stringify({turn,rating})})}catch{}}
  row.append(b)
 }
 document.querySelector('section').append(row)
}
document.querySelector('form').onsubmit=e=>{e.preventDefault();send(true)}
async function send(approved){
 const message=entry.value.trim()
 if((approved&&!message)||button.disabled)return
 decline.disabled=button.disabled=token.disabled=entry.disabled=true;info.textContent='Running…';steps=undefined
 try{
  const res=await fetch('/chat',{method:'POST',headers:{...auth(),'Content-Type':'application/json'},body:JSON.stringify(review?{review,approved,text:message,stream:true}:{message,session,...attachedFiles(),stream:true}),redirect:'error'})
  let data
  if((res.headers.get('content-type')||'').includes('ndjson')){
   // Progress lines arrive while the workflow runs; the last line is the result.
   const reader=res.body.pipeThrough(new TextDecoderStream()).getReader()
   let buffer=''
   for(;;){
    const {done,value}=await reader.read()
    if(done)break
    buffer+=value
    const lines=buffer.split('\\n');buffer=lines.pop()
    for(const line of lines.filter(l=>l.trim())){const part=JSON.parse(line);if(part.step)addStep(part.step);else if(part.progress)info.textContent=part.progress;else data=part}
   }
   if(buffer.trim())data=JSON.parse(buffer)
   if(!data||data.error){info.textContent=data?.error||'The run stopped early. Try again.';if(review)resetReview();return}
  }else data=await res.json()
  if(!res.ok){if(review&&[409,502].includes(res.status))resetReview();info.textContent=data.error;return}
  if(!review){add(message+(attachments.length?'\\n(attached: '+attachments.map(a=>a.name).join(', ')+')':''),'user');attachments=[];showAttached()}
  if(steps){steps.d.open=false;document.querySelector('section').append(steps.d)}
  if(data.review){
    review=data.review;caption.textContent=data.name+' · '+data.prompt;entry.maxLength=250000;entry.value=data.draft
    decline.hidden=false;button.textContent='Approve and continue';info.textContent='Edit the draft if needed. Review expires in 10 minutes.';return
  }
  resetReview();session=data.session;add(data.answer,'reply');if(data.turn)rate(data.turn);info.textContent=''
 }catch{info.textContent='Could not reach the agent.'}
 finally{decline.disabled=button.disabled=token.disabled=entry.disabled=false;entry.focus()}
}
</script></html>`

function packageFiles(spec,origin,{testCases=[],prices={}}={}){
 // Prices saved in Models for the models this agent uses go into MODEL_PRICES, so spending limits work.
 const priced=[...new Set(spec.project.nodes.filter(n=>n.model&&['agent','decision'].includes(n.type)).map(n=>{const w=createWorkflow(spec.project);return w.provider(n.model)+'/'+w.modelId(n.model)}))].filter(k=>prices[k])
 const number=v=>String(Number(Number(v).toFixed(6)))
 const vars=[...spec.requirements.map(k=>k+'='),...(priced.length?['MODEL_PRICES='+priced.map(k=>k+'='+number(prices[k].input)+'/'+number(prices[k].output)).join(',')]:[])].join('\n')
 const runtime='// Sentinel agent runtime, generated by Sentinel Studio. Use it from your own code:\n// const {createAgent}=require(\'./runtime.cjs\'); const agent=createAgent(require(\'./data/workflow.json\'),process.env)\n'+
   [studioSecurity,securityRules,createWorkflow,providerKey,chatCompletion,httpTool,sendAction,smtpSend,deploymentSpec,webResearch,paperSearch,newsSearch,pageText,pagePassages,htmlTables,pageTables,readWebPage,builtinTool,mcpRequest,runConversation,generateForServer,conversationLog,createAgent,usageTokens,usageCost,singleSignOn,traceExporter,checkSchedules,nextRun,startSchedules,webhookMessage,mcpTool,mcpAnswer,checkAttachments,attachmentParts,sizedForCost,createAgentServer,chatWidget,
    // Autonomous agents: the loop, native tool-calling turns, search, workspaces and the code sandbox.
    agentTools,agentMessages,toolInput,textToolCalls,agentReply,agentTurn,searchWeb,runAutonomous,agentTask,agentRunSpace,sandboxPins,sandboxRuntime,installSandbox,agentWorkspaces,pythonVersion,versionMatches,markerMatches,dataEnginePins,unzipEntry,dataEngine,installDataEngine,dataEngineRunner].map(f=>f.toString()).join('\n\n')+
   '\nconst listPrices='+JSON.stringify(listPrices)+
   '\ncreateWorkflow.checkExpectation='+createWorkflow.checkExpectation.toString()+
   ['toolSchema','toolManifest','toolArgs','fromMcp'].map(k=>'\ncreateWorkflow.'+k+'='+createWorkflow[k].toString()).join('')+
   // Built-in tool modules: their functions, the list that loads them, and the engine's link to it.
   createWorkflow.toolModules().map(f=>'\n'+f.toString()).join('')+'\n'+createWorkflow.toolModules.toString()+'\ncreateWorkflow.toolModules='+createWorkflow.toolModules.name+

   '\nmodule.exports={createAgent,createAgentServer,installSandbox}\n'
 const server=`const {createAgentServer}=require('./runtime.cjs')
const port=Number(process.env.PORT||8080)
const agent=createAgentServer(process.env,require('node:path').join(__dirname,'data'))
agent.listen(port,process.env.BIND_ADDRESS||'127.0.0.1',()=>console.log('Sentinel agent listening on port '+port))
for(const signal of ['SIGTERM','SIGINT'])process.once(signal,async()=>{
 console.log('Stopping: finishing running chats')
 agent.close()
 const left=await agent.drain(Number(process.env.SHUTDOWN_SECONDS||30)*1000)
 if(left)console.error(left+' chats were still running at shutdown')
 process.exit(0)
})
`
 const runTests=`// Runs the test cases in tests.json against this agent and exits with 1 if any fail. For CI:
//   node --env-file=.env test.cjs            (or set the model keys as CI secrets)
// AI judge cases need STUDIO_JUDGE_MODEL, for example claude:claude-sonnet-5-5. Actions are not sent during tests.
const fs=require('node:fs'),path=require('node:path')
const {createAgent}=require('./runtime.cjs')
const project=JSON.parse(fs.readFileSync(path.join(__dirname,'data','workflow.json'),'utf8'))
const file=path.join(__dirname,process.argv[2]||'tests.json')
if(!fs.existsSync(file)){console.error('No '+path.basename(file)+'. In Studio, include test cases when you download the package.');process.exit(2)}
const cases=JSON.parse(fs.readFileSync(file,'utf8'))
createAgent(project,process.env).test(cases,{onResult:r=>console.log(r.status.padEnd(9)+(r.ms/1000).toFixed(1).padStart(6)+' s  '+String(r.input).replace(/\\s+/g,' ').slice(0,70)+(r.reason?'  · '+r.reason:''))})
 .then(s=>{console.log(s.passed+' passed, '+s.failed+' failed, '+(s.results.length-s.passed-s.failed)+' without expectations');process.exit(s.failed?1:0)})
 .catch(e=>{console.error(e.message);process.exit(2)})
`
 const init=`const fs=require('node:fs')
const secret=()=>require('node:crypto').randomBytes(32).toString('hex')
const content=['AGENT_TOKEN='+secret(),'DEPLOY_TOKEN='+secret(),${JSON.stringify('STUDIO_ORIGIN='+origin)},${JSON.stringify(vars)}].join('\\n')
fs.writeFileSync('.env',content+'\\n',{flag:'wx',mode:0o600})
console.log('Created .env. Keep both tokens private. Fill any missing model settings before starting.')
`
 const setup=`# Sentinel agent setup

This package contains the workflow, prompts and connected knowledge in data/workflow.json. Keep it private.

1. Extract into a private folder on your server. Use Node.js 22 or newer. In that folder run:

    node setup.cjs${spec.autonomous?`

   This workflow has an autonomous agent. It searches the web (DuckDuckGo, or Tavily when TAVILY_API_KEY is set) and downloads public pages and files from this server, so allow outbound HTTPS.${spec.autonomous.code?' It runs Python in a WebAssembly sandbox without internet access. Install the sandbox (about 150 MB, every file checked against a pinned SHA-256; it includes NumPy, pandas and matplotlib, run by Deno with no network and access to the task folder only):\n\n    node sandbox-install.cjs\n\n   Docker builds do this for you. Set SANDBOX_DIR if you keep the sandbox elsewhere.':''}${spec.autonomous.packages?' The agent may add pure-Python packages to a task: it downloads them from pypi.org and files.pythonhosted.org and checks each against the SHA-256 PyPI publishes.':''}${spec.autonomous.skills?' The agent may read skill files (SKILL.md) from the addresses set in Studio'+(spec.autonomous.github?' and from raw.githubusercontent.com':'')+'. Set GITHUB_TOKEN to raise GitHub\'s limit of 60 requests an hour.':''} Each task works in its own folder under data/runs, removed after a day. Files the agent shares download from /files/<random id>/... without a token: anyone who has a link can download that file until it expires. Autonomous chats may take up to 15 minutes; CHAT_TIMEOUT shortens that. Public website chat is not available for this workflow.`:''}

2. Open the new .env file on the server. AGENT_TOKEN lets a user chat. DEPLOY_TOKEN lets an operator replace the workflow. Never give chat users the deployment token. Remove DEPLOY_TOKEN to disable updates. Keep .env out of source control. STUDIO_ORIGIN must match your Studio browser address exactly, including its port.

Required model settings: ${spec.requirements.join(', ')||'none'}.
For cloud agents, add the provider keys to .env and check spending limits. Each authorized chat can use these keys without a separate prompt. For on-device agents, provision a compatible inference server with the same model IDs on this remote host. Set LOCAL_MODEL_URL to its complete loopback chat completions URL and optionally LOCAL_MODEL_TOKEN. Use the Node launch method for this configuration.

3. Start the server:

    node --env-file=.env agent.cjs

Or, after the same setup, use Docker Compose for hosted models and search:

    docker compose up -d --build

The server listens at http://127.0.0.1:8080 on the host. For remote access, configure your existing HTTPS reverse proxy to forward requests to this loopback port. Keep the data folder writable and persistent. Do not expose the project directory, .env or the Studio editor. Limit access and request volume at your proxy. The included service is intended for a small trusted team.

4. Open the HTTPS address to chat. Enter AGENT_TOKEN. GET /health checks service availability. API clients send POST /chat with Authorization Bearer AGENT_TOKEN, Content-Type application/json and a JSON body such as {"message":"Hello"}. Responses include answer and, when memory is enabled, session. Include the returned session with the next message to continue the conversation.

For a review step the chat user is the reviewer. POST /chat returns review, draft, name and prompt. Within 10 minutes send the review ID back with approved (boolean) and optional edited text. The ID works once. A decline stops execution. Pending drafts stay in process memory until used, expired, restarted or redeployed. This is not separate staff authorization. Online tools send their incoming text to Google News, Wikipedia, Open-Meteo, OpenAlex, Crossref or Tavily. Use a review before the tool to inspect it first.

5. To update, back up data/workflow.json, then enter the HTTPS address and DEPLOY_TOKEN in Studio → Deploy → Existing server. One server hosts one workflow. Updates replace it and clear chat memory. Restart after changing environment variables. To roll back, restore the backup and restart. Stop Node with Ctrl+C or run docker compose down.

## Use the agent from your own code

runtime.cjs runs the same workflow inside any Node.js 22+ program, without the web server. Model keys come from the environment you pass:

    const {createAgent}=require('./runtime.cjs')
    const agent=createAgent(require('./data/workflow.json'),process.env)
    const reply=await agent.chat('Hello')          // {answer, session}
    const next=await agent.chat('And then?',{session:reply.session})

At a review step chat returns {review,draft,name,prompt}. Continue with agent.review(reply.review,true,'optional edited text'). Pass {signal} to stop a run.

## Test in CI

If you included test cases, tests.json holds them. This runs every case, prints a line each and exits with 1 when any fails:

    node --env-file=.env test.cjs

In CI, set the model keys as secrets instead of using .env. AI judge cases also need STUDIO_JUDGE_MODEL, for example claude:claude-sonnet-5-5. Actions such as Slack or email are not sent during tests. Edit tests.json to add cases. Each has input, expected and match (Contains, Equals, Excludes, In order, Valid JSON, Source passage or AI judge).

To keep the agent in git, commit everything except .env. The .gitignore already leaves out .env, chat memory and transcripts. data/workflow.json holds your prompts and knowledge, so use a private repository.

## Conversations, transcripts and feedback

Agents with memory keep up to six turns for up to 30 idle minutes. This memory is saved in data/threads.json, so a restart does not end conversations. Replacing the workflow clears it. Pending review drafts stay in process memory and end on restart.

Each answer is recorded in data/transcripts.jsonl with its message, answer, time and session, and returns a turn ID. Chat users can rate answers. Ratings are recorded in the same file. Records are deleted after TRANSCRIPT_DAYS days (default 30). Set TRANSCRIPT_DAYS=0 to record nothing and turn feedback off. Transcripts contain what users typed, so protect the data folder and tell users. To download them run:

    curl -H "Authorization: Bearer $DEPLOY_TOKEN" https://agent.example.com/admin/transcripts -o transcripts.jsonl

In Studio, open Tests & limits and choose Import chats to turn them into test cases.

## Chat API

- POST /chat with {"message":"...","session":"optional"} returns {"answer","session","turn"}. When the workflow pauses for review it returns {"review","draft","name","prompt"}. Send {"review":"<id>","approved":true,"text":"optional edit"} to continue.
- POST /feedback with {"turn":"<id>","rating":"up" or "down","note":"optional"}.
- GET /health checks availability.
- Add "stream":true to a /chat request to receive JSON lines instead: {"progress":"..."} while the workflow runs, then the result object. Autonomous agents also send {"step":"..."} for every step they take. Long multi-agent runs need this, and the chat page uses it.
- MCP: the agent is also an MCP server at POST /mcp (Streamable HTTP, JSON replies), with the same access keys, spending limits and transcripts as /chat. In an MCP client, add the address https://<your server>/mcp with the header Authorization: Bearer <AGENT_TOKEN or an ACCESS_KEYS key>. It offers one tool, ask_<agent name>, which takes a message and an optional session and returns the answer. Agents with a Human approval step answer that they need the chat page.

Send Authorization: Bearer AGENT_TOKEN and Content-Type: application/json. Errors return {"error"} with a 4xx or 5xx status. 429 means the server is busy or a visitor sent too many messages.

## Put it online with HTTPS

If you do not already run an HTTPS proxy, the package includes one that obtains a certificate automatically.

1. Rent a small Linux server with Docker from any cloud provider. One CPU and 1 GB of memory is enough for hosted models.
2. In your domain's DNS settings, point a name such as agent.example.com at the server's public IP address.
3. Copy this folder to the server, run node setup.cjs (or copy the .env you created), then add two lines to .env:

    DOMAIN=agent.example.com
    TRUST_PROXY=1

4. Open ports 80 and 443 in the server's firewall and start both services:

    docker compose --profile https up -d --build

5. Open https://agent.example.com, enter AGENT_TOKEN and chat. In Studio → Keys & connections → Deployment servers, save https://agent.example.com as a deployment server to publish updates.

## Running in production

- **Several apps.** Set ACCESS_KEYS to name:key pairs separated by commas, for example ACCESS_KEYS=support-site:<random key>,crm:<random key>, with keys of at least 32 characters. Each app sends its own key as a Bearer token. Transcripts and logs record the app name, and removing a pair revokes that app. AGENT_TOKEN keeps working as the "default" client.
- **Schedules and webhooks.** Schedules saved in Studio (Deploy → Schedules) run the workflow with their message in the server's time zone; set TZ, for example TZ=Europe/Amsterdam. Set TRIGGER_KEY to a random key of at least 32 letters, digits, - or _ to accept webhooks at POST /hook/<TRIGGER_KEY>: JSON with a "message" field, any other JSON event, or plain text starts a run and the server answers 202 at once. Both count toward the spending limits and appear in transcripts with the client schedule or webhook. Workflows with a Human approval step can't be scheduled.
- **Long runs.** CHAT_TIMEOUT sets the seconds a chat may run (default 120, up to 1800). Multi-agent research often needs 300 to 900. MAX_CONCURRENT sets how many chats run at once (default 4, up to 64). Extra requests get 429.
- **Logs.** Each request writes one JSON line to standard output with time, route, status, duration and client name, never message content. Set LOG_REQUESTS=0 to turn this off.
- **Health and metrics.** GET /health is a liveness check. GET /ready returns 503 while shutting down or when the data folder is not writable. GET /metrics returns Prometheus counters for requests, chats, failures and time spent. It needs DEPLOY_TOKEN, or METRICS_TOKEN if set.
- **Restarts.** On SIGTERM or SIGINT the server stops taking chats, waits up to SHUTDOWN_SECONDS (default 30) for running ones, saves chat memory and exits. The Docker image includes a health check, and compose.yaml allows 40 seconds to stop.
- **Spending limits.** DAILY_BUDGET_USD caps what the server spends on model providers per UTC day, for example DAILY_BUDGET_USD=20. CLIENT_DAILY_BUDGET_USD caps each app key, each signed-in person and all public visitors together. The server reserves an estimate for each call including the maximum output. Calls that do not fit get 429. Missing usage counts as the reserved estimate. These estimates apply to one server process. Claude list prices are built in. For other models add MODEL_PRICES with dollars per million input and output tokens, for example MODEL_PRICES=Gemini/gemini-3-flash=0.3/2.5. The server refuses to start with a limit but no price for a model it uses. Totals are kept in data/spending.json. Prices exclude taxes and discounts, so also set a limit in your provider account.
- **Fallback model.** Set FALLBACK_MODEL, written like claude:claude-haiku-5-5 or gemini:gemini-3-flash, to answer when the main provider fails, times out or is overloaded. Each failed call is retried once on the fallback. Requests the provider rejects as invalid are not retried. Add the fallback provider's key too.
- **Sign-in (SSO).** People can sign in with your company accounts instead of sharing AGENT_TOKEN. Register a web application with your identity provider (Microsoft Entra ID, Google Workspace, Okta, Auth0, Keycloak or any OpenID Connect provider) with the redirect address https://agent.example.com/auth/callback, then set OIDC_ISSUER (for Entra ID https://login.microsoftonline.com/<tenant-id>/v2.0), OIDC_CLIENT_ID, OIDC_CLIENT_SECRET, PUBLIC_URL=https://agent.example.com and OIDC_ALLOWED_DOMAINS=example.com (or OIDC_ALLOWED_EMAILS). The chat page then shows Sign in, and sessions last OIDC_SESSION_HOURS (default 12). Transcripts, logs and spending record the person's email. Tokens and ACCESS_KEYS keep working for apps.
- **Tracing.** Set OTEL_EXPORTER_OTLP_ENDPOINT to an OpenTelemetry collector, such as http://otel-collector:4318, to send one trace per chat with a span for each model call: model, tokens, cost, fallback and errors, never message text. OTEL_EXPORTER_OTLP_HEADERS adds headers such as an API key (name=value, separated by commas), and OTEL_SERVICE_NAME names the service (default sentinel-agent). A W3C traceparent header on /chat joins the caller's trace. Most observability services, including Grafana, Datadog, Honeycomb and Azure Monitor, accept OTLP.
- **Container hosts.** The Dockerfile works on any container service, such as Azure Container Apps, Google Cloud Run, AWS App Runner, Fly.io or Render. Set the variables from .env as secrets, mount persistent storage at /app/data, copy data/workflow.json into it, and set TRUST_PROXY=1 when the host puts a proxy in front. Keep one instance per data folder, because chat memory and transcripts are plain files. Use the host's HTTPS address in Studio → Deploy → Existing server.

## Public website chat

To offer the agent on your website without a token, set PUBLIC_ORIGINS to the exact website origins, separated by commas, for example PUBLIC_ORIGINS=https://www.example.com. Then add this line to your pages:

    <script src="https://agent.example.com/widget.js" data-title="Ask us" defer></script>

Anyone on those sites can chat, so only expose knowledge and tools that are safe for the public, and watch provider costs. Each visitor may send PUBLIC_RATE messages per minute (default 10). Behind a reverse proxy set TRUST_PROXY=1 so the limit applies to visitors rather than the proxy, and make sure the proxy sets X-Forwarded-For. Workflows with Human approval steps cannot run in public mode. The token-based chat page and API keep working.

The runtime does not record detailed Studio traces. Hosted providers and your infrastructure may have their own logging policies.
`
 const cases=testCases.filter(c=>String(c.input||'').trim()).slice(0,200).map(({input,expected,match})=>({input,expected:expected||'',match:match||'Contains'}))
 const code=!!spec.autonomous?.code
 const install=`// Installs the code sandbox for autonomous agents into ./sandbox: wasmtime, CPython for WebAssembly and openpyxl,
// each checked against its pinned SHA-256. Run it once after extracting, and again after updating Node or moving servers.
const {installSandbox}=require('./runtime.cjs')
installSandbox(require('node:path').join(__dirname,'sandbox')).then(()=>console.log('Code sandbox installed and verified.')).catch(e=>{console.error(e.message);process.exit(1)})
`
 return {...(code?{'sandbox-install.cjs':install}:{}),'agent.cjs':server,'runtime.cjs':runtime,'test.cjs':runTests,...(cases.length?{'tests.json':JSON.stringify(cases,null,2)+'\n'}:{}),'chat.html':chatPage,'setup.cjs':init,'data/workflow.json':JSON.stringify(spec.project),'SETUP.md':setup,
 '.gitignore':'.env\ndata/threads.json\ndata/transcripts.jsonl\n'+(spec.autonomous?'data/runs/\nsandbox/\n':''),'.dockerignore':'*\n!agent.cjs\n!runtime.cjs\n!chat.html\n!Dockerfile\n'+(code?'!sandbox-install.cjs\n':''),
 'Dockerfile':(code?'FROM node:22-bookworm-slim\nRUN apt-get update && apt-get install -y --no-install-recommends xz-utils && rm -rf /var/lib/apt/lists/*\nWORKDIR /app\nCOPY agent.cjs runtime.cjs chat.html sandbox-install.cjs ./\nRUN node sandbox-install.cjs\n':'FROM node:22-alpine\nWORKDIR /app\nCOPY agent.cjs runtime.cjs chat.html ./\n')+'ENV BIND_ADDRESS=0.0.0.0\nEXPOSE 8080\nUSER node\nHEALTHCHECK --interval=30s --timeout=5s --start-period=10s CMD node -e "fetch(\'http://127.0.0.1:\'+(process.env.PORT||8080)+\'/ready\').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"\nCMD ["node","agent.cjs"]\n',
 'compose.yaml':'services:\n  agent:\n    build: .\n    restart: unless-stopped\n    env_file: .env\n    environment:\n      BIND_ADDRESS: "0.0.0.0"\n    ports:\n      - "127.0.0.1:8080:8080"\n    volumes:\n      - ./data:/app/data\n    stop_grace_period: 40s\n  https:\n    image: caddy:2\n    profiles: ["https"]\n    restart: unless-stopped\n    environment:\n      DOMAIN: ${DOMAIN:?Set DOMAIN in .env}\n    depends_on: [agent]\n    ports:\n      - "80:80"\n      - "443:443"\n    volumes:\n      - ./Caddyfile:/etc/caddy/Caddyfile:ro\n      - caddy-data:/data\nvolumes:\n  caddy-data:\n',
 'Caddyfile':'# Serves the agent over HTTPS with an automatic certificate. Set DOMAIN in .env.\n{$DOMAIN} {\n\treverse_proxy agent:8080\n}\n'}
}

const desktopPublishing=()=>!teamSession&&location.protocol==='http:'&&['127.0.0.1','localhost'].includes(location.hostname)
async function releaseRequest(data){
 const response=await fetch('/releases',{method:'POST',headers:studioHeaders(),body:JSON.stringify(data)})
 if(response.status===403||response.status===404)throw Error('Restart the Windows Studio server to enable local deployment.')
 const value=await response.json()
 if(!response.ok)throw Error(value.error||'Cannot reach the deployment service.')
 return value
}
function deploymentManager(selectedId){
 if(busy)return
 dialog('Local deployments','<div id="releaseList">Loading…</div>')
 const list=$('releaseList')
 async function refresh(){
   const {items}=await releaseRequest({action:'list'})
   const net=await fetch('/network').then(r=>r.json()).catch(()=>({addresses:[]}))
   if(!list.isConnected)return
   list.innerHTML='<p>Agents run while Studio is running on this computer. Anyone using this computer can open their local chat links. Share an agent to give people on your network a private link. Updates and pauses clear active conversations.</p>'
   if(!items.length)list.insertAdjacentHTML('beforeend','<p>No local agents yet. Open a project and choose Deploy → This computer.</p>')
   for(const r of items){
     const card=document.createElement('details')
     card.className='releaseCard';card.open=selectedId===r.id||items.length===1
     card.innerHTML='<summary>'+esc(r.name)+' · v'+r.live+' · '+r.status+'</summary><div class="releaseButtons">'+(r.status==='Live'?'<a class="openAgent" target="_blank" rel="noopener" href="/apps/'+r.id+'">Open agent ↗</a><button data-op="copy">Copy link</button>'+(r.share?'<button data-op="unshare">Stop sharing</button>':'<button data-op="share">Share on my network</button>')+(r.mcp?'<button data-op="disconnect">Stop use in other apps</button>':'<button data-op="connect">Use in other apps</button>')+(r.hook?'<button data-op="unhook">Stop webhook</button>':'<button data-op="hook">Start from a webhook</button>')+'<button data-op="pause">Pause</button>':'<button data-op="resume">Resume</button><button class="danger" data-op="delete">Delete deployment</button>')+'</div>'+(r.share&&r.status==='Live'?shareBox(r,net):'')+(r.mcp&&r.status==='Live'?mcpBox(r):'')+(r.hook&&r.status==='Live'?hookBox(r):'')+automationBox(r)+'<h3>Releases</h3>'+
       [...r.versions].reverse().map(v=>'<div class="versionRow"><span><b>v'+v.number+'</b> · '+esc(new Date(v.date).toLocaleString())+'<br>'+esc(v.note)+'</span>'+(r.live===v.number?'<small>Current</small>':'<button class="outline" data-op="restore" data-version="'+v.number+'">Restore</button>')+'</div>').join('')+
       '<details><summary>Activity history</summary>'+[...r.events].reverse().map(e=>'<p>'+esc(new Date(e.date).toLocaleString())+' · '+esc(e.action)+' · v'+e.version+'</p>').join('')+'</details><p role="status"></p>'
     const status=card.querySelector('[role=status]')
     card.querySelectorAll('[data-op]').forEach(button=>button.onclick=async()=>{
       const action=button.dataset.op
       try{
         if(action==='copy'){await navigator.clipboard.writeText(location.origin+'/apps/'+r.id);status.textContent='Link copied.';return}
         if(action==='copyShare'){await navigator.clipboard.writeText(button.dataset.link);status.textContent='Network link copied. Send it only to people who should use this agent.';return}
         if(action==='copyHook'){await navigator.clipboard.writeText(card.querySelector('.hookBox pre').textContent);status.textContent='Address copied. Anyone who has it can start this agent.';return}
         if(action==='copyMcp'){await navigator.clipboard.writeText(card.querySelector('.mcpBox pre').textContent);status.textContent='Settings copied. Paste them into the app\'s MCP settings.';return}
         if(['restore','delete','pause','share','unshare','disconnect','unhook'].includes(action)&&!button.dataset.confirm){
           button.dataset.confirm='true';button.textContent=action==='delete'?'Delete all versions permanently?':action==='restore'?'Confirm restore to v'+button.dataset.version:action==='share'?'Confirm: anyone with the link on your network can chat':action==='unshare'?'Confirm: the current link stops working':action==='disconnect'?'Confirm: other apps lose access':action==='unhook'?'Confirm: the webhook address stops working':'Confirm pause'
           return
         }
         button.disabled=true
         await releaseRequest({id:r.id,revision:r.revision,action,number:Number(button.dataset.version)})
         selectedId=r.id
         await refresh()
       }catch(e){status.textContent=e.message;button.disabled=false}
     })
     list.append(card)
   }
 }
 refresh().catch(e=>list.textContent=e.message)
}
// A secret address that starts a run, for scripts, forms or tools on this computer.
function hookBox(r){
 const url=location.origin+'/apps/'+r.id+'/hook/'+r.hook
 return '<div class="shareBox hookBox"><p><b>Start from a webhook.</b> Apps and scripts on this computer start a run by sending a POST request to this address, with JSON such as {"message": "…"}, any other JSON event, or plain text. The address works as a key: keep it private. Results appear under Recent runs.</p><pre>'+esc(url)+'</pre><button class="outline" data-op="copyHook">Copy address</button></div>'
}
// Schedules of the live version, and the latest runs that schedules and webhooks started.
function automationBox(r){
 if(!r.schedules?.length&&!r.runs?.length)return ''
 return '<div class="shareBox"><p><b>Automatic runs</b>'+(r.schedules||[]).map(s=>'<br>'+esc(s.name)+(s.next?' · next '+esc(new Date(s.next).toLocaleString()):' · paused')).join('')+'</p>'+
   (r.runs?.length?'<details><summary>Recent runs · '+r.runs.length+'</summary>'+r.runs.map(x=>'<div class="runRow"><small>'+esc(new Date(x.date).toLocaleString())+' · '+esc(x.source)+'</small><div class="msg">'+(x.error?esc('Stopped: '+x.error):chatText(x.answer))+'</div></div>').join('')+'</details>':'')+'</div>'
}
// Schedules run the deployed agent with a fixed message, such as a morning briefing. They are saved with the project
// and start when it is published, here or on a server.
function scheduleBox(changed){
 const box=document.createElement('details');box.id='scheduleBox'
 const rows=(graph.schedules||[]).map(s=>({...s}))
 const days=['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday']
 const options=(list,value)=>list.map(([v,l])=>'<option value="'+v+'"'+(String(value)===String(v)?' selected':'')+'>'+l+'</option>').join('')
 function draw(){
   box.innerHTML='<summary>Schedules · '+(graph.schedules?.length||'none')+'</summary><p>Run this agent automatically with a fixed message, for example “Summarise this week’s news about our competitors”. Schedules start when you publish, and use the time zone of this computer or of the server. Results appear under Recent runs in Deployments, or in the server’s transcripts. To email or post them, add an Action step.</p>'+
     rows.map((s,i)=>'<div class="scheduleRow" data-i="'+i+'"><label class="field">Name<input data-k="name" maxlength="60" value="'+esc(s.name||'')+'"></label><label class="field">Runs<select data-k="every">'+options([['day','Every day'],['weekday','Monday to Friday'],['week','Every week'],['hours','Every few hours']],s.every)+'</select></label>'+
       (s.every==='hours'?'<label class="field">Every<select data-k="hours">'+options([1,2,3,4,6,8,12].map(h=>[h,h+(h>1?' hours':' hour')]),s.hours)+'</select></label>':
         (s.every==='week'?'<label class="field">On<select data-k="day">'+options(days.map((d,k)=>[k,d]),s.day)+'</select></label>':'')+'<label class="field">At<input type="time" data-k="at" value="'+esc(s.at||'08:00')+'"></label>')+
       '<label class="field">Message<textarea data-k="message" rows="2" maxlength="4000">'+esc(s.message||'')+'</textarea></label><button class="outline" data-remove="'+i+'">Remove</button></div>').join('')+
     '<div class="releaseButtons">'+(rows.length<10?'<button class="outline" data-add>+ Add schedule</button>':'')+'<button class="outline" data-save>Save schedules</button></div><p class="scheduleStatus" role="status"></p>'
   const status=box.querySelector('.scheduleStatus')
   box.querySelectorAll('[data-k]').forEach(el=>el[el.tagName==='SELECT'?'onchange':'oninput']=()=>{
     const s=rows[el.closest('.scheduleRow').dataset.i]
     s[el.dataset.k]=el.value
     if(el.dataset.k==='every'){s.at??='08:00';s.day??=1;s.hours??=4;draw();box.open=true}
   })
   box.querySelectorAll('[data-remove]').forEach(b=>b.onclick=()=>{rows.splice(Number(b.dataset.remove),1);draw();box.open=true})
   const add=box.querySelector('[data-add]')
   if(add)add.onclick=()=>{rows.push({name:'',every:'weekday',at:'08:00',day:1,hours:4,message:''});draw();box.open=true}
   box.querySelector('[data-save]').onclick=()=>{
     try{
       const clean=rows.length?checkSchedules(rows):undefined
       if(clean&&graph.nodes.some(n=>n.type==='approval'||n.type==='action'&&n.confirm!==false))throw Error('Scheduled runs can\'t stop for a person to approve. Remove the Human approval steps, or turn off confirmation on Action steps.')
       checkpoint()
       if(clean)graph.schedules=clean;else delete graph.schedules
       save();changed?.(clean)
       box.querySelector('summary').textContent='Schedules · '+(clean?.length||'none')
       status.textContent=clean?'Saved. Publish the agent for the schedules to start.':'Schedules removed. Publish the agent to stop them.'
     }catch(e){status.textContent=e.message}
   }
 }
 draw()
 return box
}
// Settings for apps on this computer that use the agent as an MCP tool, such as Cursor, VS Code or Claude Code.
function mcpBox(r){
 const name=String(r.name||'agent').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'')||'agent'
 const settings=JSON.stringify({mcpServers:{[name]:{type:'http',url:location.origin+'/apps/'+r.id+'/mcp',headers:{Authorization:'Bearer '+r.mcp}}}},null,2)
 return '<div class="shareBox mcpBox"><p><b>Use in other apps.</b> Apps on this computer that support MCP, such as Cursor, VS Code or Claude Code, can ask this agent as a tool while Studio is running. Add these settings to the app. The key in them gives access to this agent: keep it private. To replace the key, stop and start Use in other apps again.</p><pre>'+esc(settings)+'</pre><button data-op="copyMcp">Copy settings</button></div>'
}
async function publishPanel({project,requirements,online,body,status,action,active}){
 body.innerHTML='<h3>Publish a chat from this computer</h3><p>The agent runs here while Studio is open. Open it on this computer, or share a private link with people on your network. To reach people anywhere, choose a server instead.</p>'
 action.disabled=true;action.textContent='Publish agent'
 if(requirements.some(k=>/^STUDIO_MCP_/.test(k))){
   status.textContent='MCP tools need a server deployment. Choose a server or remove the MCP tool.'
   return
 }
 try{
   const cloud=requirements.filter(k=>!['LOCAL_MODEL_URL','STUDIO_HTTP_HOSTS'].includes(k)&&!k.startsWith('STUDIO_HTTP_KEY_'))
   if(online.length||cloud.length)body.insertAdjacentHTML('beforeend','<p class="scopeNotice">'+(cloud.length?'Chats use the keys remembered on this computer and are billed to those accounts. ':'')+(online.length?'Online tools send search terms or tool input to their services. ':'')+'Internet access is required.</p>')
   if(!await checkLocalRequirements(project,body,active))return
   const {items}=await releaseRequest({action:'list'})
   if(!active())return
   body.insertAdjacentHTML('beforeend','<label class="field">Destination<select id="releaseTarget"><option value="">Create a new agent</option>'+items.map(r=>'<option value="'+r.id+'">Update '+esc(r.name)+' · v'+r.live+' · '+r.status+'</option>').join('')+'</select></label><label class="field">Agent name<input id="releaseTitle" maxlength="100" value="'+esc(project.name)+'"></label><label class="field">Release note (optional)<input id="releaseNote" maxlength="180" placeholder="What changed?"></label><p>Studio saves the last 10 versions, including connected documents and instructions. Draft edits stay private to the editor until you publish again.</p><button class="outline" id="manageReleases">Manage deployments</button>')
   const target=$('releaseTarget'),title=$('releaseTitle'),note=$('releaseNote')
   $('manageReleases').onclick=()=>deploymentManager()
   action.disabled=false
   target.onchange=()=>{
     const chosen=items.find(r=>r.id===target.value)
     status.textContent=chosen?'Updates the existing link, makes this version live and clears current conversations.':''
     action.textContent=chosen?'Publish update to v'+(chosen.versions.at(-1).number+1):'Publish agent'
   }
   action.onclick=async()=>{
     const existing=items.find(r=>r.id===target.value)
     if(!title.value.trim()){status.textContent='Enter an agent name.';return}
     const name=title.value.trim()
     action.disabled=true;status.textContent='Publishing…'
     try{
       const r=await releaseRequest({action:'publish',id:existing?.id,revision:existing?.revision,project:{...project,name},note:note.value.trim()})
       if(!active())return
       body.innerHTML='<h3>'+esc(r.name)+' is live · v'+r.live+'</h3><p>The link stays the same when you publish an update.</p><label class="field">Local chat link<input readonly value="'+esc(location.origin+'/apps/'+r.id)+'"></label><div class="releaseButtons"><a target="_blank" class="openAgent" rel="noopener" href="/apps/'+r.id+'">Open agent ↗</a><button class="outline" id="manageReleases">Manage deployments</button></div>'
       $('manageReleases').onclick=()=>deploymentManager(r.id)
       setup.querySelector('.readiness')?.remove();action.hidden=true;status.textContent=''
     }catch(e){if(active()){status.textContent=e.message;action.disabled=false}}
   }
 }catch(e){if(active())status.textContent=e.message}
}
function deploy(standalone){
 if(prefillRelease(graph))save()
 let spec
 try{spec=deploymentSpec(withLibrary(graph))}catch(e){
   dialog('Check your workflow','<p>'+esc(e.message)+'</p>',graph.offline?'Review permissions':'Check workflow',()=>{
     $('modal').close();if(graph.offline)security();else checkWorkflow();return false
   })
   return
 }
 const {project,requirements}=spec
 if(teamSession&&standalone!==true)return teamReleases(project)
 const agents=project.nodes.filter(n=>n.type==='agent')
 const notes=project.nodes.filter(n=>n.type==='knowledge')
 const origin=location.protocol==='file:'?'http://127.0.0.1:4180':location.origin
 const settings=requirements.map(k=>({STUDIO_MCP_TOOLS:'Approved read-only MCP tool names',STUDIO_MCP_URL:'MCP server URL',TAVILY_API_KEY:'Tavily web research key',HF_TOKEN:'Hugging Face token',OPENAI_API_KEY:'OpenAI API key',ANTHROPIC_API_KEY:'Claude API key',GEMINI_API_KEY:'Gemini API key',DEEPSEEK_API_KEY:'DeepSeek API key',LOCAL_MODEL_URL:'A local inference server on the remote host'}[k]))
 dialog('Deploy agent',`<div id="deploySetup">
  <div class="deploymentName">${icon('Workflow',20)}<strong>${esc(project.name)}</strong><small>${agents.length} agent${agents.length===1?'':'s'}</small></div>
  <div class="deployTabs">${desktopPublishing()?'<button id="thisComputer">This computer</button>':''}<button id="fresh">New server</button><button id="existing">Existing server</button></div>
  <div id="destination"></div>
  <details id="includes"><summary>What’s included · ${notes.length} knowledge base${notes.length===1?'':'s'}</summary>
    <p>Agent instructions, prompts, model IDs, connected notes, skills and flow connections. Check your text for private information before sharing it.</p>
    <p>API key fields, chat history, traces, sticky notes and model downloads are excluded.</p>
    ${agents.map(n=>'<p>'+esc(n.name)+' · '+esc(modelLabel(modelFor(n)))+'</p>').join('')}
    ${notes.map(n=>'<p>'+esc(n.name)+' · '+n.value.length+' characters</p>').join('')}
  </details>
  <div class="deployFooter">
    <div id="deployStatus" role="status"></div>
    <div class="actions"><button class="primary" id="deployAction"></button></div>
  </div>
 </div>`)
 $('includes').before(readiness(project))
 $('includes').after(scheduleBox(clean=>{if(clean)project.schedules=clean;else delete project.schedules}))
 const status=$('deployStatus'),action=$('deployAction'),body=$('destination'),setup=$('deploySetup')
 const needs=settings.length?'<p><b>Set on the server</b> · '+settings.map(esc).join(', ')+'.</p>':'<p>Runs without provider keys.</p>'
 const cloud=requirements.some(k=>k!=='LOCAL_MODEL_URL')
 const online=project.nodes.filter(n=>n.type==='tool'&&!['Table lookup','Case check','CSV profile','Custom tool'].includes(n.value))
 const warning=(online.length?'<p>Online tools receive their incoming text when run on the server · '+[...new Set(online.map(t=>esc(t.value)))].join(', ')+'.</p>':'')+(cloud?'<p>Each authorized chat may send data to the configured cloud providers and incur charges.</p>':'')
 let generation=0
 function select(existing){
   const current=++generation
   if(existing!=='desktop'&&usesCode(project)){
     action.hidden=true;status.textContent='Python and JavaScript steps require This computer. Standalone server packages do not include desktop interpreters.';body.replaceChildren();return
   }
   action.hidden=false
   $('thisComputer')?.classList.toggle('on',existing==='desktop')
   $('fresh').classList.toggle('on',existing===false)
   $('existing').classList.toggle('on',existing===true)
   status.replaceChildren()
   action.disabled=false
   if(existing==='desktop')return publishPanel({project,requirements,online,body,status,action,active:()=>setup.isConnected&&generation===current})
   if(!existing){
     body.innerHTML=`<h3>1 · Prepare a server</h3>
      <p>The ZIP includes a private chat page, an API and setup instructions. Downloading it keeps the workflow on this computer.</p>
      <ol><li>Extract the ZIP on a server with Node.js 22+.</li><li>Run <code>node setup.cjs</code> to create access tokens.</li><li>Follow <code>SETUP.md</code> to start Node or Docker and connect your HTTPS address.</li></ol>${needs}${warning}
      ${project.testCases?.length?'<label class="check"><input type="checkbox" id="packTests" checked> Include '+project.testCases.length+' test cases as tests.json, so <code>node test.cjs</code> can check the agent in CI</label>':''}
      <p class="hint">Developers can also call the agent from their own Node code through runtime.cjs. SETUP.md explains both.</p>`
     action.innerHTML=icon('Download',16)+'Download server ZIP'
     action.onclick=()=>{
       const a=document.createElement('a')
       a.href=URL.createObjectURL(zipFiles(packageFiles(spec,origin,{testCases:$('packTests')?.checked?project.testCases:[],prices:workspace.prices||{}})))
       a.download=(project.name.replace(/[^a-z0-9_-]+/gi,'-').slice(0,60)||'agent')+'-server.zip'
       a.click();setTimeout(()=>URL.revokeObjectURL(a.href),10000)
       status.textContent='Start the server, then check its address and configuration.'
       action.textContent='Continue to server check'
       action.onclick=()=>select(true)
     }
     return
   }
   body.innerHTML=`<h3>2 · Check your server</h3><p>Use a server created with this package. Check sends only your deployment token to the address you enter.</p>
     <label class="field">Server address<input id="deployUrl" type="url" placeholder="https://agent.example.com" autocomplete="off"></label>
     <label class="field">Deployment token<input type="password" id="deployKey" placeholder="DEPLOY_TOKEN from the server’s .env" autocomplete="off"></label>
     ${needs}${warning}`
   const url=$('deployUrl'),key=$('deployKey')
   url.value=session().serverAddress||''
   const picker=document.createElement('select')
   picker.id='destinationPicker';picker.setAttribute('aria-label','Saved server')
   picker.add(new Option('Enter a server address',''))
   servers().forEach(s=>picker.add(new Option(s.name+' · '+s.origin,s.origin)))
   if(servers().length)url.closest('label').before(picker)
   const save=document.createElement('button')
   save.className='outline';save.textContent='Manage connections'
   key.closest('label').after(save)
   save.onclick=()=>{key.value='';connections(()=>{deploy(true);$('existing')?.click()},'servers')}
   picker.onchange=()=>{url.value=picker.value;key.value='';reset()}

   let target,version,revision=0
   function reset(){
     revision++;version=null;status.replaceChildren()
     action.disabled=false;action.textContent='Check server'
   }
   reset()
   url.oninput=()=>{picker.value='';key.value='';reset()};key.oninput=reset
   action.onclick=async()=>{
     const uploading=!!version,attempt=revision
     try{
       target=new URL(serverOrigin(url.value))
  
     }catch{status.textContent='Enter a full HTTPS server address without a path or credentials.';return}
     if(location.protocol==='file:'){status.textContent='Open Studio through its local server before deploying.';return}
     if(key.value.trim().length<32){status.textContent='Enter the deployment token generated on your server.';return}
     action.disabled=true
     status.textContent=uploading?'Sending the workflow…':'Checking the server…'
     try{
       const headers={Authorization:'Bearer '+key.value.trim()}
       if(uploading){headers['Content-Type']='application/json';headers['If-Match']=version}
       const res=await fetch(target.origin+'/admin/workflow',{method:uploading?'PUT':'GET',headers,
         body:uploading?JSON.stringify(project):undefined,credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(15000)})
       const data=await res.json()
       if(!setup.isConnected||current!==generation||attempt!==revision)return
       if(!res.ok||data.service!=='sentinel-agent-v1'||!Array.isArray(data.configured)||!/^[a-f0-9]{64}$/.test(data.version)){
         status.textContent=({401:'Deployment token rejected.',409:'The server changed. Check again before replacing it.',422:'Check the server’s provider settings.',500:'Check the server data folder permissions.'})[res.status]||'This server did not accept the request.'
         version=null;action.textContent='Check server';return
       }
       session().serverAddress=target.origin
       if(uploading){
         key.value=''
         body.innerHTML='<h3>4 · Deployed successfully</h3><p>'+esc(data.name)+' is running at '+esc(target.origin)+'. Use the server’s chat token to start a conversation.</p>'
         status.replaceChildren()
         action.textContent='Open chat'
         action.onclick=()=>window.open(target.origin,'_blank','noopener,noreferrer')
         return
       }
       if(!((data.workflowVersion||0)>=7)&&project.nodes.some(n=>n.type==='tool'&&n.value==='MCP tool'&&n.params)||!((data.workflowVersion||0)>=6)&&project.nodes.some(n=>n.type==='action')||!((data.workflowVersion||0)>=5)&&project.nodes.some(n=>n.behavior||n.toolMode||n.bindings||n.limit||n.temperature||n.noMemory||n.noOnline||n.noCloud||n.field||['approval','decision','tool'].includes(n.type))){
         status.textContent='This server needs the new workflow runtime. Install a fresh server ZIP first.';return
       }
       const missing=requirements.filter(k=>!data.configured.includes(k))
       if(missing.length){status.textContent='Set '+missing.join(', ')+' on the server and restart it before deploying.';return}
       version=data.version
       status.innerHTML='<b>3 · Replace '+esc(data.name)+' on '+esc(target.host)+'?</b><br>This sends the current workflow and '+notes.length+' connected knowledge base(s), and clears remote conversation memory.'
       action.textContent='Replace remote workflow'
     }catch{
       if(current!==generation||attempt!==revision)return
       version=null;action.textContent='Check server'
       status.textContent=(uploading?'Update unconfirmed. ':'')+'Check the address, HTTPS and STUDIO_ORIGIN setting. It should be '+origin+'.'
     }finally{if(current===generation&&attempt===revision)action.disabled=false}
   }
 }
 if($('thisComputer'))$('thisComputer').onclick=()=>select('desktop')
 $('fresh').onclick=()=>select(false)
 $('existing').onclick=()=>select(true)
 const cleanup=()=>{generation++;const k=setup.querySelector('#deployKey');if(k)k.value=''}
 $('modal').addEventListener('close',cleanup,{once:true})
 select(desktopPublishing()&&online.every(t=>['Paper search','News search','Web research'].includes(t.value))&&requirements.every(k=>k==='LOCAL_MODEL_URL')?'desktop':false)
}
$('deploy').innerHTML=icon('Upload',16)+'<span>Deploy</span>'
$('deploy').onclick=deploy
$('deploy').hidden=false

async function teamReleases(project){
 dialog('Team releases','<div id="releasePanel"><p>Loading releases...</p></div>')
 const root=$('releasePanel')
 const request=async data=>{
   const res=await fetch('/team-releases',{method:'POST',headers:studioHeaders(),body:JSON.stringify(data)})
   const result=await res.json()
   if(!res.ok||result.error)throw Error(result.error||'Request failed')
   return result
 }
 function screen(){
   root.replaceChildren()
   const status=add('p','','danger')
   status.setAttribute('role','alert')
   return status
 }
 function add(tag,text,cls='',parent=root){
   const el=document.createElement(tag)
   el.textContent=text;el.className=cls;parent.append(el)
   return el
 }
 function button(label,fn,parent=root,primary=false){
   const b=add('button',label,primary?'primary':'',parent)
   b.onclick=async()=>{
     const status=root.querySelector('[role=alert]')
     status.textContent=''
     b.disabled=true
     try{await fn()}catch(e){status.textContent=e.message;status.scrollIntoView({block:'nearest'})}
     finally{b.disabled=false}
   }
 }
 function field(label,limit=500){
   const el=add('textarea','')
   el.placeholder=label;el.setAttribute('aria-label',label);el.maxLength=limit
   return el
 }
 function chat(r){
   screen()
   button('Back to releases',()=>list())
   add('h3',r.name+' · v'+r.version)
   add('p','Messages may reach configured models and tools. Use approved data only.')
   const history=add('div','','teamHistory')
   const input=field('Message',16000),actions=add('div','','teamActions')
   let session
   async function turn(data){
     const busy=add('p','Running...', '',history)
     input.disabled=true
     actions.inert=true
     try{
       const result=await request({action:'chat',id:r.id,session,...data})
       if(data.message)add('p','You · '+data.message,'',history)
       actions.replaceChildren()
       input.value=''
       if(result.review){
         add('p',result.prompt||'Review this draft','',history)
         add('pre',result.draft,'',history)
         for(const approved of [true,false])button(approved?'Approve draft':'Decline',()=>turn({review:result.review,approved}),actions)
       }else{
         session=result.session
         add('pre',result.answer,'',history)
         if(result.turn){
           const rate=add('div','','teamActions',history)
           for(const [rating,label] of [['up','👍 Helpful'],['down','👎 Not helpful']])button(label,async()=>{
             await request({action:'feedback',id:r.id,turn:result.turn,rating})
             rate.replaceChildren(add('small','Thanks for the feedback.','',rate))
           },rate)
         }
         send()
       }
     }finally{
       busy.remove();actions.inert=false;input.disabled=false
       history.scrollTop=history.scrollHeight
     }
   }
   function send(){button('Send',()=>turn({message:input.value}),actions,true)}
   send()
 }
 async function monitor(items,days=1,id=''){
   const {counts,recent,policy}=await request({action:'operations',days,id})
   screen()
   button('Back to releases',()=>list())
   add('h3','Operations')
   const controls=add('div','','opsControls')
   const range=add('select','','',controls),version=add('select','','',controls)
   range.setAttribute('aria-label','Reporting period')
   version.setAttribute('aria-label','Release version')
   for(const n of [1,7,30])range.add(new Option(n===1?'Last 24 hours':'Last '+n+' days',n))
   const names=new Map(items.map(r=>[r.id,r.name+' · v'+r.version+' · '+r.author]))
   version.add(new Option('All releases',''))
   for(const [key,name] of names)version.add(new Option(name,key))
   range.value=days;version.value=id
   const refresh=()=>monitor(items,Number(range.value),version.value)
   range.onchange=version.onchange=()=>refresh().catch(e=>root.querySelector('[role=alert]').textContent=e.message)
   button('Refresh',refresh,controls)
   const sum=(key,outcome)=>counts.reduce((n,c)=>n+(!outcome||c.outcome===outcome?c[key]:0),0)
   const total=sum('n'),blocked=sum('n','blocked'),ran=total-blocked
   const incomplete=sum('missingUsage')+sum('unpriced')
   const cost=sum('models')&&incomplete===sum('models')?'Unavailable':'$'+sum('usd').toFixed(6)+(incomplete?' *':'')
   const grid=add('div','','opsGrid')
   for(const [label,value] of [
     ['Chat requests',total],['Failed',sum('n','failed')],['Blocked',blocked],
     ['Mean runtime',ran?Math.round((sum('ms')-sum('ms','blocked'))/ran)+' ms':'—'],
     ['Model calls',sum('models')],['Tool calls',sum('tools')],
     ['Input tokens',sum('input')],['Output tokens',sum('output')],['Est. cost · USD',cost]
   ]){
     const tile=add('div','','',grid)
     add('span',label,'',tile);add('strong',String(value),'',tile)
   }
   if(!total)add('p','No chat requests in this period.')
   if(incomplete)add('p','Partial totals. '+sum('missingUsage')+' calls lack token counts and '+sum('unpriced')+' lack pricing. Cost includes priced calls only.','danger')
   const config=add('details','')
   add('summary','Server limits and prices','',config)
   add('p','Project limits can be stricter. Prices are USD per million tokens. Change team-policy.json on the server and restart to update these settings.','',config)
   add('pre',Object.keys(policy).length?JSON.stringify(policy,null,2):'No additional team limits or prices configured.','',config)
   add('h3','Recent activity')
   add('p','Up to 100 chat requests and release decisions. Chat content is excluded.')
   button('Download report',()=>{
     const a=document.createElement('a')
     a.href=URL.createObjectURL(new Blob([JSON.stringify({generated:new Date(),days,id,counts,recent,policy},null,2)],{type:'application/json'}))
     a.download='team-operations.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000)
   })
   button('Download chats',async()=>{
     const {enabled,entries}=await request({action:'transcripts',days,id})
     if(!entries.length)throw Error(enabled?'No chats in this period.':'Transcripts are turned off. Set transcriptDays in team-policy.json to record them.')
     const a=document.createElement('a')
     a.href=URL.createObjectURL(new Blob([entries.map(e=>JSON.stringify(e)).join('\n')+'\n'],{type:'application/x-ndjson'}))
     a.download='team-transcripts.jsonl';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000)
   })
   add('p','Chats contain what people typed. Protect downloaded files. In Studio, open Tests & limits and choose Import chats to turn them into tests.')
   for(const e of recent){
     const card=add('div','','teamCard')
     add('strong',(e.state||({ok:'Completed',failed:'Failed',blocked:'Blocked'})[e.outcome])+' · '+(names.get(e.release)||e.release),'',card)
     add('p',new Date(e.at).toLocaleString()+' · '+e.user,'',card)
     if(e.type==='team-chat')add('p',e.ms+' ms · '+e.models+' model calls · '+e.tools+' tool calls · '+(e.missingUsage?'Partial usage · ':'')+e.input+' in / '+e.output+' out','',card)
   }
 }
 async function list(data={action:'list'}){
   const {review,items}=await request(data)
   screen()
   if(review)button('Operations',()=>monitor(items))
   add('p',teamSession.name+' · '+(review?'Reviewer':'Builder')+' · A second person must approve each version before the team can use it.')
   if(project){
     add('h3','Submit '+project.name)
     root.append(readiness(project))
     add('p','Reviewers can read the connected workflow, including instructions and notes. Remove secrets before submitting. Approval replaces your live version with the same name.')
     const note=field('What changed and how did you test it?')
     button('Submit for review',async()=>{
       const submitted=project
       project=null
       try{await list({action:'submit',project:submitted,note:note.value})}catch(e){project=submitted;throw e}
     },root,true)
     button('Standalone server options',()=>deploy(true))
   }
   if(!items.length)add('p','No releases yet. Open a project and choose Deploy to submit one.')
   for(const r of items){
     const card=add('div','','teamCard')
     add('strong',r.name+' · v'+r.version,'',card)
     add('p',r.state+' · '+r.author,'',card)
     if(r.events)add('p',r.events[0].note,'',card)
     if(r.requirements.length)add('p','Server services · '+r.requirements.join(', '),'',card)
     if(r.state==='Live')button('Open chat',()=>chat(r),card,true)
     if(r.events)button('Inspect release',async()=>{
       const snapshot=await request({action:'inspect',id:r.id})
       screen()
       button('Back to releases',()=>list())
       add('h3',r.name+' · v'+r.version)
       for(const e of r.events)add('p',e.state+' · '+e.user+' · '+new Date(e.at).toLocaleString()+' '+e.note)
       if(r.missing.length)add('p','Administrator must set '+r.missing.map(k=>'TEAM_AGENT_'+k).join(', '),'danger')
       add('p','Submitted workflow · '+snapshot.project.nodes.length+' blocks')
       for(const n of snapshot.project.nodes)add('div',n.type+' · '+(n.name||n.id))
       add('pre',JSON.stringify(snapshot.project,null,2),'teamHistory')
       const mine=r.author===teamSession.name
       if(!['Pending','Live'].includes(r.state))return
       const reason=field('Decision note (required for rejection)')
       const decide=action=>list({action,id:r.id,note:reason.value})
       if(r.state==='Live')button('Pause release',()=>decide('pause'))
       else if(mine)button('Withdraw submission',()=>decide('withdraw'))
       else if(review){
         button('Approve and publish',()=>decide('approve'),root,true)
         button('Reject',()=>decide('reject'))
       }
     },card)
   }
 }
 try{await list()}catch(e){screen().textContent=e.message}
}

// Deployment checks want a model call cap and test questions. Fill them in once, so Deploy works in one click;
// both stay editable in the run panel's Tests & limits tab and in the full Tests & limits dialog.
const defaultModelCalls=100
function prefillRelease(g){
 let changed=false
 if(g.nodes.some(n=>['agent','decision'].includes(n.type)&&modelFor(n)!==models[0])&&g.budget?.models==null){g.budget={...g.budget,models:defaultModelCalls};changed=true}
 if(!g.testCases?.some(c=>String(c.input||'').trim())){
   const cases=workflowDefaults(g).filter(c=>String(c.input||'').trim())
   if(cases.length){g.testCases=cases;changed=true}
 }
 return changed
}
function releaseSettings(){
 if(prefillRelease(graph))save()
 const box=document.createElement('div')
 box.className='section releaseSettings'
 const cases=(graph.testCases||[]).filter(c=>String(c.input||'').trim())
 box.innerHTML='<p>Used when you test and deploy this workflow.</p><div class="hLimits">'+
   ['models','tools'].map(k=>'<label class="field">'+(k==='models'?'Model calls':'Tool calls')+' per run<input type="number" min="0" max="500" data-cap="'+k+'" value="'+esc(graph.budget?.[k]??'')+'" placeholder="No limit"></label>').join('')+'</div>'+
   '<p>'+cases.length+' test question'+(cases.length===1?'':'s')+(cases.length?' · '+esc(cases[0].input.slice(0,80))+(cases.length>1?' …':''):'')+'</p>'+
   '<button class="outline full" id="editTests">Edit tests &amp; limits</button>'
 for(const input of box.querySelectorAll('[data-cap]'))input.onchange=()=>{
   const v=input.value.trim(),k=input.dataset.cap
   if(v&&!(Number.isInteger(+v)&&+v>=0&&+v<=500)){input.value=graph.budget?.[k]??'';toast('Use a whole number from 0 to 500.');return}
   checkpoint()
   graph.budget={...graph.budget}
   if(v)graph.budget[k]=+v;else delete graph.budget[k]
   save()
 }
 box.querySelector('#editTests').onclick=()=>openHarness()
 return box
}
function limitsPanel(id){
 if(busy)return
 if(!$('codePane').hidden)toggleCode(false)
 const p=$('panel')
 p.hidden=false;p.className='chat'
 p.innerHTML=heading('Tests & limits',icon('CircleCheck',16))+'<div class="scroll"></div>'
 p.querySelector('.scroll').append(releaseSettings())
 p.querySelector('.close').onclick=closeRun
 panelTabs('Tests & limits',id);fit()
}
function readiness(project){
 const box=document.createElement('div')
 box.className='readiness'
 const test=session().lastCheck
 const current=test&&test.signature===JSON.stringify(graph)
 const knowledge=project.nodes.filter(n=>n.type==='knowledge')
 const agents=project.nodes.filter(n=>n.type==='agent')
 const ai=agents.filter(n=>modelFor(n)!==models[0])
 const manual=project.nodes.some(n=>n.type==='approval')
 const tools=[...new Set(project.nodes.filter(n=>n.type==='tool').map(n=>n.value))]
 box.innerHTML='<strong>Before you publish</strong><p>Workflow validated · '+project.nodes.length+' blocks · '+project.edges.length+' connections</p>'+
 (agents.length?'<p>'+ai.length+' AI agent'+(ai.length===1?'':'s')+' · '+(agents.length-ai.length)+' using search, tools or rules</p>':'')+
 (knowledge.length?'<p>'+knowledge.length+' knowledge '+(knowledge.length===1?'source':'sources')+' included</p>':'')+
 (knowledge.some(n=>n.sources?.length)?'<p>Connected folders and websites are included as last synced'+(()=>{const times=knowledge.flatMap(n=>n.sources||[]).map(s=>Date.parse(s.synced)||0);const oldest=Math.min(...times);return oldest?' (oldest '+new Date(oldest).toLocaleString()+')':''})()+'. Sync them first for the latest content, and publish again after later syncs.</p>':'')+
 (tools.length?'<p>Tools · '+tools.map(esc).join(', ')+'</p>':'')+
 (project.nodes.some(n=>n.type==='action')?'<p>Actions · '+project.nodes.filter(n=>n.type==='action').map(n=>esc(n.name)+(n.confirm===false?' (sends automatically)':' (asks first)')).join(', ')+'</p>':'')+
 (manual?'<p>Approval happens in the chat. The person using it reviews the draft.</p>':'')+
 launchChecklist(project,test,current)+
 '<p id="releaseCheck">'+(current?testSummary(test):'No current test results for this version.')+'</p>'+
 '<button class="outline" id="testBeforeDeploy">Run workflow tests</button> <button id="configureTests">Edit tests</button>'+
 gapNotice(graph.generatedGaps,false)
 quickTest(box)
 if(current&&test.failed)box.querySelector('#releaseCheck').className='danger'
 return box
}
async function checkLocalRequirements(project,body,active){
 // Autonomous agents that run code use Studio's code sandbox.
 const coding=project.nodes.find(n=>n.type==='agent'&&n.toolMode==='Autonomous'&&n.code!==false)
 if(coding){
   const res=await fetch('/agent',{method:'POST',headers:studioHeaders(),body:JSON.stringify({action:'status'}),signal:AbortSignal.timeout(6000)})
   const data=await res.json().catch(()=>({}))
   if(!active())return false
   if(!data.code)throw Error(coding.name+' runs code. Install the code sandbox in its settings, or turn off Write and run code, before publishing.')
 }
 const devices=project.nodes.filter(n=>n.model?.startsWith('device:'))
 if(devices.length){
   const res=await fetch('/device',{method:'POST',headers:studioHeaders(),body:JSON.stringify({action:'status'}),signal:AbortSignal.timeout(6000)})
   const data=await res.json()
   if(!active())return false
   if(!res.ok||!Array.isArray(data.models))throw Error('Could not check installed models. Open Models to review this device.')
   const missing=devices.find(n=>!data.models.some(m=>m.id===modelId(n.model)&&m.installed))
   if(missing){
     body.insertAdjacentHTML('beforeend','<p class="danger">'+esc(missing.name)+' needs '+esc(modelId(missing.model))+' on this computer.</p><button id="fixDevice" class="outline">Set up model</button>')
     $('fixDevice').onclick=()=>{$('modal').close();setupModel(node(missing.id))}
     return false
   }
   body.insertAdjacentHTML('beforeend','<p>Required model files are installed.</p>')
 }
 if(usesCode(project)){
   const result=await codeService({action:'status'})
   if(!active())return false
   if(!result.ready)throw Error('Open a script step and install its runtimes before publishing.')
 }
 return true
}
// The share code travels in the link's #fragment, so it is not sent in requests for the page or logged by proxies.
function shareBox(r,net){
 const links=(net.addresses||[]).map(a=>a+'/apps/'+r.id+'#'+r.share)
 if(!links.length)return '<div class="scopeNotice"><p>This computer has no network address. Connect to a network to share.</p></div>'
 return '<div class="scopeNotice shareBox"><p><b>Shared on your network.</b> People on the same Wi-Fi or office network can chat with this link while Studio runs here. '+(net.listening?'':'Restart Studio if the link does not open. ')+'Windows may ask once whether to allow Node.js on private networks: choose Allow. Chats use this computer\'s model keys and count toward your bill.</p>'+
   links.map(l=>'<div class="shareLink"><input readonly value="'+esc(l)+'" aria-label="Network link"><button data-op="copyShare" data-link="'+esc(l)+'">Copy</button></div>').join('')+'</div>'
}
// Plain checks a first-time publisher can act on. Each line says what is fine or what to do next.
function launchChecklist(project,test,current){
 const items=[]
 const add=(ok,text)=>items.push('<li class="'+(ok?'ok':'todo')+'">'+icon(ok?'CircleCheck':'CircleDot',15)+'<span>'+text+'</span></li>')
 const ai=project.nodes.filter(n=>['agent','decision'].includes(n.type)&&modelFor(n)!==models[0])
 const cloudProviders=[...new Set(ai.map(n=>provider(modelFor(n))).filter(p=>!['On device','Local'].includes(p)))]
 if(!teamSession)for(const p of cloudProviders)add(hasKey(p),hasKey(p)?esc(p)+' key ready on this computer':'Add your '+esc(p)+' key in Models, or set it on the server you deploy to')
 const cases=(graph.testCases||[]).filter(c=>c.input?.trim()).length
 add(cases>0,cases>=5?cases+' test cases':cases?cases+' test question'+(cases===1?'':'s')+' · add more realistic ones in Run workflow → Tests & limits for better coverage':'Add test questions in Run workflow → Tests & limits')
 add(current&&!test.failed&&test.passed>0,!current?'Run the tests on this version':test.failed?test.failed+' test'+(test.failed===1?'':'s')+' failing: fix them or adjust the expectations':'All graded tests pass')
 if(ai.length)add(graph.budget?.models!=null,graph.budget?.models!=null?'Model calls capped at '+graph.budget.models+' per chat':'Cap model calls per chat in Tests & limits to control cost')
 if(project.nodes.some(n=>n.type==='agent'&&n.toolMode==='Autonomous'))add(true,'Autonomous agents run on the server you deploy to: it searches and downloads from there'+(project.nodes.some(n=>n.type==='agent'&&n.toolMode==='Autonomous'&&n.code!==false)?' and needs the code sandbox (SETUP.md explains it)':''))
 const automatic=project.nodes.filter(n=>n.type==='action'&&n.confirm===false)
 if(automatic.length)add(false,'Sends without review: '+automatic.map(n=>esc(n.name)).join(', ')+'. Make sure every message is safe to send unread')
 return '<ul class="launchList">'+items.join('')+'</ul>'
}
