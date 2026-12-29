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
// The text files in a ZIP whose names pass wanted, by name. Also reads ZIPs that another program packed again.
async function unzipFiles(blob,wanted=()=>true,maxBytes=512e6){
 const bytes=new Uint8Array(await blob.arrayBuffer()),v=new DataView(bytes.buffer),files={},damaged='This ZIP file is damaged.'
 let end=bytes.length-22,left=maxBytes
 while(end>=0&&v.getUint32(end,true)!==0x06054b50)end--
 if(end<0)throw Error(damaged)
 try{
   let at=v.getUint32(end+16,true)
   for(let i=0,n=v.getUint16(end+10,true);i<n;i++){
     if(v.getUint32(at,true)!==0x02014b50)throw Error(damaged)
     const method=v.getUint16(at+10,true),size=v.getUint32(at+20,true),length=v.getUint16(at+28,true),local=v.getUint32(at+42,true)
     const name=new TextDecoder().decode(bytes.subarray(at+46,at+46+length))
     at+=46+length+v.getUint16(at+30,true)+v.getUint16(at+32,true)
     if(!wanted(name))continue
     if(method!==0&&method!==8||v.getUint16(local+6,true)&1)throw Error('Studio cannot read this kind of ZIP file. Unpack it and open the projects one by one.')
     const start=local+30+v.getUint16(local+26,true)+v.getUint16(local+28,true),packed=new Blob([bytes.subarray(start,start+size)])
     const reader=(method?packed.stream().pipeThrough(new DecompressionStream('deflate-raw')):packed.stream()).getReader(),decoder=new TextDecoder()
     let text=''
     for(;;){
       const {done,value}=await reader.read()
       if(done)break
       if((left-=value.length)<0){reader.cancel().catch(()=>{});throw Error('This ZIP file is too large.')}
       text+=decoder.decode(value,{stream:true})
     }
     files[name]=text+decoder.decode()
   }
 }catch(e){throw e instanceof RangeError||e instanceof TypeError?Error(damaged):e}
 return files
}


// The files of a deployed agent's runtime.cjs, in the order Studio's page loads them. Each works alone in Node and
// together in one script, as in the page; add a new runtime file here.
const runtimeFiles=['runtime/security.js',...['weather','calculator','date-time','table','read-web-page','currency','index'].map(f=>'runtime/tools/'+f+'.js'),
 'runtime/search.js','runtime/connectors.js','runtime/engine.js',...['attachments','providers','i18n','mcp-auth','web-tools','schedules','imap','triggers','channels','agent-server'].map(f=>'runtime/'+f+'.js'),'runtime/mcp-stdio.js','runtime/database.js','runtime/autonomy.js','runtime/shell.js','runtime/browser.js','runtime/computer.js','runtime/pdf.js','runtime/workspace.js']
async function runtimeSources(){
 return Object.fromEntries(await Promise.all(runtimeFiles.map(async f=>{
   const res=await fetch(f,{cache:'no-store'})
   if(!res.ok)throw Error('Studio could not read '+f+' for the agent runtime. Reload Studio and try again.')
   return [f,await res.text()]
 })))
}
// pdfjs: pdf.js's files from Studio, for packages that read PDF files (autonomous agents and local models).
// runtime: the text of each file in runtimeFiles, from runtimeSources().
// databases: the engine of each database in Keys & connections, so the package installs only the drivers it needs.
// Agents that read PDF files: autonomous ones, local models given attachments, and account tools that read files.
const accountNotes={"STUDIO_GOOGLE_CLIENT_ID":"# Google (Drive, Gmail): the Desktop app OAuth client, and the refresh token from Keys & connections → Accounts → Google → Copy server settings.","STUDIO_MICROSOFT_CLIENT_ID":"# Microsoft 365 (OneDrive, SharePoint, Outlook): the app’s client ID and the refresh token from Keys & connections → Accounts → Microsoft 365 → Copy server settings.","STUDIO_NOTION_TOKEN":"# Notion: the secret of an internal integration the pages are shared with.","STUDIO_ATLASSIAN_URL":"# Jira and Confluence: the site, such as https://your-team.atlassian.net, an account email and its API token.","GITHUB_TOKEN":"# GitHub: a fine-grained personal access token."}
const packageReadsFiles=spec=>spec.autonomous||spec.project.nodes.some(n=>/^device:/.test(String(n.model||'')))||JSON.stringify(spec.project).includes('"kind":"connector"')
function packageFiles(spec,origin,{testCases=[],prices={},pdfjs,runtime:sources={},databases={}}={}){
 const pdf=pdfjs&&packageReadsFiles(spec)?Object.fromEntries(Object.entries(pdfjs).map(([name,text])=>['vendor/'+name,text])):{}
 const pdfFiles=Object.keys(pdf).length>0
 // Prices saved in Models for the models this agent uses go into MODEL_PRICES, so spending limits work.
 const w=createWorkflow(spec.project)
 const priced=[...new Set(spec.project.nodes.filter(n=>n.model&&['agent','decision'].includes(n.type)).map(n=>w.provider(n.model)+'/'+w.modelId(n.model)))].filter(k=>prices[k])
 const number=v=>String(Number(Number(v).toFixed(6)))
 // A custom endpoint's key is optional: its line is there to fill in when the server needs one.
 const vars=[...spec.requirements.flatMap(k=>/^CUSTOM_.+_URL$/.test(k)?[k+'=',k.replace(/_URL$/,'_KEY')+'=']:/^STUDIO_MCP_SERVER_.+_URL$/.test(k)?['# The '+k.slice(18,-4)+' MCP server: its address (and _TOKEN), or the program that runs it with _COMMAND (and _ENV for its variables).',k+'=',k.replace(/_URL$/,'_TOKEN')+'=','# Signed in with OAuth instead: Keys & connections → MCP servers → Copy server settings gives these.','# '+k.replace(/_URL$/,'_REFRESH_TOKEN')+'=','# '+k.replace(/_URL$/,'_CLIENT_ID')+'=','# '+k.replace(/_URL$/,'_COMMAND')+'=npx -y <package>']:
   /^STUDIO_DB_.+_URL$/.test(k)?['# The '+k.slice(10,-4)+' database: postgres://user:password@host:5432/name, mysql://…, sqlserver://… or the path of a SQLite file. Tools only read unless _WRITE=1.',k+'=','# '+k.replace(/_URL$/,'_WRITE')+'=1']:
   k==='STUDIO_MICROSOFT_REFRESH_TOKEN'?[k+'=','# STUDIO_MICROSOFT_TENANT=organizations']:accountNotes[k]?[accountNotes[k],k+'=']:[k+'=']),...(priced.length?['MODEL_PRICES='+priced.map(k=>k+'='+number(prices[k].input)+'/'+number(prices[k].output)+(prices[k].cached!=null?'/'+number(prices[k].cached):'')).join(',')]:[])].join('\n')
 // Every runtime file goes in whole, in the order Studio's page loads them, so a new helper needs no extra step.
 const runtime='// Sentinel agent runtime, generated by Sentinel Studio. Use it from your own code:\n// const {createAgent}=require(\'./runtime.cjs\'); const agent=createAgent(require(\'./data/workflow.json\'),process.env)\n'+
   runtimeFiles.map(f=>{
     if(typeof sources[f]!=='string')throw Error('Studio could not read '+f+' for the agent runtime. Reload Studio and try again.')
     return '\n// ---- '+f+'\n'+sources[f]
   }).join('')+
   // The words of the chat page's language, or of every language when it follows the reader.
   '\nvar chatPageText='+JSON.stringify(typeof chatPageText!=='object'?{}:spec.project.page?.language?{[spec.project.page.language]:chatPageText[spec.project.page.language]||{}}:chatPageText)+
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
 const searches=[spec.project,...Object.values(spec.project.library||{})].some(g=>g.nodes.some(n=>n.type==='agent'&&n.toolMode==='Autonomous'&&n.extensions?.web!==false))
 // Autonomous agents allowed to use a web browser need Chrome or Chromium where the package runs.
 const commands=spec.project.nodes.some(n=>n.type==='agent'&&n.toolMode==='Autonomous'&&n.extensions?.shell===true)
 const browsing=spec.project.nodes.some(n=>n.type==='agent'&&n.toolMode==='Autonomous'&&n.extensions?.browser===true)
 // Agents allowed to use the computer need a desktop session where the package runs.
 const desktop=spec.project.nodes.some(n=>n.type==='agent'&&n.toolMode==='Autonomous'&&n.extensions?.computer===true)
 const setup=`# Sentinel agent setup

This package contains the workflow, prompts and connected knowledge in data/workflow.json. Keep it private.

1. Extract into a private folder on your server. Use Node.js 22 or newer. In that folder run:

    node setup.cjs${spec.autonomous?`

   This workflow has an autonomous agent. ${searches?'Web search and downloads require outbound HTTPS (DuckDuckGo, or Tavily when TAVILY_API_KEY is set).':'Built-in web search and downloads are off.'}${spec.autonomous.code?' It runs Python in a WebAssembly sandbox without internet access. Install the sandbox (about 150 MB, every file checked against a pinned SHA-256; it includes NumPy, pandas and matplotlib, run by Deno with no network and access to the task folder only; SciPy, scikit-learn, statsmodels, polars and seaborn download from cdn.jsdelivr.net and files.pythonhosted.org the first time a program imports them):\n\n    node sandbox-install.cjs\n\n   Docker builds do this for you. Set SANDBOX_DIR if you keep the sandbox elsewhere.':''}${spec.autonomous.packages?' The agent may add pure-Python packages to a task: it downloads them from pypi.org and files.pythonhosted.org and checks each against the SHA-256 PyPI publishes.':''} Each task works in its own folder under data/runs, removed after a day. Files the agent shares download from /files/<random id>/... without a token: anyone who has a link can download that file until it expires. Chats have no time limit; CHAT_TIMEOUT sets one. Public website chat is not available for this workflow.`:''}${spec.scripts&&!spec.autonomous?.code?`

   This workflow has Python or JavaScript steps. They run in a code sandbox without files or network. Install it once (wasmtime, CPython and QuickJS for WebAssembly, each checked against its pinned SHA-256):

    node sandbox-install.cjs

   Docker builds do this for you. Set SANDBOX_DIR if you keep the sandbox elsewhere.`:''}

2. Open the new .env file on the server. AGENT_TOKEN lets a user chat. DEPLOY_TOKEN lets an operator replace the workflow. Never give chat users the deployment token. Remove DEPLOY_TOKEN to disable updates. Keep .env out of source control. STUDIO_ORIGIN must match your Studio browser address exactly, including its port.

Required model settings: ${spec.requirements.join(', ')||'none'}.
For cloud agents, add the provider keys to .env and check spending limits. Each authorized chat can use these keys without a separate prompt. For on-device agents, provision a compatible inference server with the same model IDs on this remote host. Set LOCAL_MODEL_URL to its complete loopback chat completions URL and optionally LOCAL_MODEL_TOKEN. Set LOCAL_MODEL_VISION=1 when that server can see images (llama.cpp started with --mmproj), so autonomous agents can look at images. Use the Node launch method for this configuration.

Agents that accept audio transcribe it before the run. With OpenAI, set OPENAI_API_KEY. With Whisper, run whisper.cpp's server on this host and set LOCAL_TRANSCRIBE_URL to its /inference address, for example: whisper-server -m ggml-small-q8_0.bin --host 127.0.0.1 --port 8090 -l auto, then LOCAL_TRANSCRIBE_URL=http://127.0.0.1:8090/inference (and LOCAL_TRANSCRIBE_TOKEN if a proxy in front of it needs a bearer token). Builds are at https://github.com/ggml-org/whisper.cpp/releases and the models at https://huggingface.co/ggerganov/whisper.cpp. The chat page sends voice messages and audio files as 16 kHz WAV, which whisper-server reads as is; API clients should send WAV too, or start whisper-server with --convert and ffmpeg installed.
${commands?`
An agent in this workflow runs commands on this host, with the rights of the account the server runs under. Commands see system settings and program folders, not the keys in .env. If a command needs another variable, name it in SHELL_VARIABLES, separated by commas. Commands can still read files the account can read, .env among them. Keys they print show as [hidden] to the model and in the chat, but a command can still send them elsewhere, so give the server an account of its own.
`:''}${browsing?`
An agent in this workflow uses a web browser. Install Google Chrome or Chromium on this host, or set BROWSER_PATH to its program file. The Dockerfile installs Chromium. The browser keeps its own profile, with cookies and sign-ins, in data/browser. Pages on this host or its private network are blocked, and steps that submit a form or click a button such as Buy or Send wait for the chat user to allow them.
`:''}${desktop?`
An agent in this workflow uses the screen, mouse and keyboard of the computer it runs on. Run the package in a signed-in desktop session: Windows; macOS, with Accessibility and Screen Recording allowed for the program that runs node; or Linux on X11 with xdotool and ImageMagick installed. A server without a screen, or a container, cannot do this. The first step of each task waits for whoever is chatting to allow it, and runs started by a schedule, a webhook or a chat app without someone to ask are refused it.
`:''}${spec.requirements.some(k=>/^STUDIO_DB_/.test(k))?`
SQL tools in this workflow use ${spec.requirements.filter(k=>/^STUDIO_DB_/.test(k)).map(k=>'the '+k.slice(10,-4)+' database ('+k+')').join(' and ')}. Set each to a connection string: postgres://user:password@host:5432/name (add ?sslmode=require for TLS), mysql://user:password@host:3306/name, sqlserver://user:password@host:1433/name, or the full path of a SQLite file. With Node, run npm install --omit=dev once in this folder to add the database drivers listed in package.json; Docker builds do this for you. Queries run one statement at a time in a read-only transaction (on SQL Server, one that is always rolled back), stop after 30 seconds and return up to 200 rows. Tools that change data run only when STUDIO_DB_<NAME>_WRITE=1 is set, and each run waits for a person to approve it. For the strongest protection give the agent a database user that may only read the tables it needs.
`:''}${spec.requirements.some(k=>accountNotes[k]||/^STUDIO_(GOOGLE|MICROSOFT|NOTION|ATLASSIAN)_/.test(k))?`
Account tools in this workflow use ${[...new Set(spec.project.nodes.filter(n=>n.plugin?.runs?.kind==='connector').map(n=>connectorServices[n.plugin.runs.service]?.name).filter(Boolean))].join(', ')||'connected accounts'}. Fill in their lines in .env. For Google and Microsoft 365, sign in once in Studio on your computer under Keys & connections → Accounts, then choose Copy server settings: the lines hold the OAuth client and a refresh token, so keep them as secret as a password. The agent renews its access with the refresh token; Microsoft’s renewed token is kept in data/connector-tokens.json. Notion needs an integration secret, Jira and Confluence an API token with the site and account email, GitHub a personal access token. Tools that create drafts, issues or comments wait for a person to approve each run, so they work in chats, not in schedules or webhooks.
`:''}
Knowledge searched by meaning needs llama.cpp's server twice on this host, once with each model Studio used to test it: llama-server -m Qwen3-Embedding-0.6B-Q8_0.gguf --embedding --pooling last --host 127.0.0.1 --port 8091 -c 8192 -b 8192 -ub 8192, and llama-server -m qwen3-reranker-0.6b-q8_0.gguf --reranking --host 127.0.0.1 --port 8092 -c 8192 -b 8192 -ub 8192. Then set LOCAL_EMBED_URL=http://127.0.0.1:8091 and LOCAL_RERANK_URL=http://127.0.0.1:8092. The models are at https://huggingface.co/Qwen/Qwen3-Embedding-0.6B-GGUF and https://huggingface.co/ggml-org/Qwen3-Reranker-0.6B-Q8_0-GGUF.

The agent reads its documents with the embedding model when it starts and keeps the passage vectors in memory. To keep them across restarts and share them between copies of the agent, set STUDIO_VECTOR_URL to a PostgreSQL database with the pgvector extension, such as postgres://user:password@host:5432/name; the agent makes a table named studio_passage_vectors. With Node, run npm install --omit=dev once for the pg driver; Docker builds do this for you. Vectors are kept per LOCAL_EMBED_URL, so after changing the model behind the same address, empty the table.
${speechSettings(spec.project)?.engine==='OpenAI'?`
This agent reads answers aloud with OpenAI speech (voice ${speechSettings(spec.project).voice}, ${speechSettings(spec.project).model}). Set OPENAI_API_KEY; the spending limits count it at 15 US dollars per million characters.
`:''}
Agents that create images use the engine named in the Chat output: OPENAI_API_KEY for OpenAI, GEMINI_API_KEY for Gemini, or, for Z-Image Turbo, a stable-diffusion.cpp server on this host with LOCAL_IMAGE_URL set to its base address (and LOCAL_IMAGE_TOKEN if it was started with --api-key). For example, with the files from https://huggingface.co/leejet/Z-Image-Turbo-GGUF, https://huggingface.co/unsloth/Qwen3-4B-Instruct-2507-GGUF and https://huggingface.co/Comfy-Org/Z-Image-Turbo: sd-server --listen-ip 127.0.0.1 --listen-port 8368 --diffusion-model z_image_turbo-Q4_K.gguf --llm Qwen3-4B-Instruct-2507-Q4_K_M.gguf --vae ae.safetensors --offload-to-cpu --steps 8 --cfg-scale 1.0, then LOCAL_IMAGE_URL=http://127.0.0.1:8368. Builds are at https://github.com/leejet/stable-diffusion.cpp/releases.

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

In Studio, open Test settings and choose Import chats to turn them into test cases.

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
- **Schedules and webhooks.** Schedules saved in Studio (Deploy → Automations) run the workflow with their message in the server's time zone; set TZ, for example TZ=Europe/Amsterdam. Set TRIGGER_KEY to a random key of at least 32 letters, digits, - or _ to accept webhooks at POST /hook/<TRIGGER_KEY>: JSON with a "message" field, any other JSON event, or plain text starts a run and the server answers 202 at once. Both count toward the spending limits and appear in transcripts with the client schedule or webhook. Workflows with a Human approval step can't be scheduled.
- **Triggers.** Triggers saved in Studio (Deploy → Automations) start a run by themselves. A folder trigger checks a folder every 10 seconds (WATCH_SECONDS changes this) and runs the workflow with each new file attached once it stops changing: on the server the folder is WATCH_<NAME>_FOLDER, for example WATCH_NEW_INVOICE_FOLDER=/srv/invoices for a trigger named New invoice, or else inbox/new_invoice in the data folder. An email trigger checks the Gmail or Outlook inbox of the connected account every minute and runs the workflow with each new email. For any other mailbox, set WATCH_<NAME>_IMAP, for example WATCH_NEW_ORDER_IMAP=imaps://orders%40example.com:app-password@imap.example.com/INBOX (imap://… uses STARTTLS); mail stays unread, and attached files go to the agent when it accepts them. Files and emails that were there before the trigger started are left alone, and the data folder's triggers.json remembers which were handled. Runs count toward the spending limits and appear in transcripts with the client trigger.
- **Chat apps.** Chat apps saved in Studio (Deploy → Automations) answer people in their own app, with sessions, attachments and approvals as on the chat page, and appear in transcripts as telegram:<id>, slack:<id>, whatsapp:<number> or teams:<id>, so CLIENT_DAILY_BUDGET applies to each person. Telegram (TELEGRAM_BOT_TOKEN) polls and Slack (SLACK_BOT_TOKEN and an xapp- SLACK_APP_TOKEN with Socket Mode) connects out, so neither needs a public address. WhatsApp posts to https://<server>/bot/whatsapp: set WHATSAPP_TOKEN, WHATSAPP_PHONE_ID, WHATSAPP_APP_SECRET (each request's signature is checked) and WHATSAPP_VERIFY_TOKEN, and WHATSAPP_API_VERSION to change the Graph API version (default v23.0). Teams posts to https://<server>/bot/teams: set TEAMS_APP_ID, TEAMS_APP_PASSWORD and TEAMS_TENANT_ID of a single-tenant Azure Bot; each request's Bot Framework token is checked. Files an autonomous agent shares are sent in the chat (Telegram, Slack, WhatsApp) or linked from PUBLIC_URL. A chat app with nobody listed lets anyone who finds the bot chat, so it can't include autonomous agents.
- **Long runs.** Chats have no time limit by default; CHAT_TIMEOUT sets one in seconds. MODEL_TIMEOUT (default 1800) stops a model call that never answers. MAX_CONCURRENT sets how many chats run at once (default 4, up to 64). Extra requests get 429.
- **Logs.** Each request writes one JSON line to standard output with time, route, status, duration and client name, never message content. Set LOG_REQUESTS=0 to turn this off.
- **Health and metrics.** GET /health is a liveness check. GET /ready returns 503 while shutting down or when the data folder is not writable. GET /metrics returns Prometheus counters for requests, chats, failures and time spent. It needs DEPLOY_TOKEN, or METRICS_TOKEN if set.
- **Restarts.** On SIGTERM or SIGINT the server stops taking chats, waits up to SHUTDOWN_SECONDS (default 30) for running ones, saves chat memory and exits. The Docker image includes a health check, and compose.yaml allows 40 seconds to stop.
- **Spending limits.** DAILY_BUDGET_USD caps what the server spends on model providers per UTC day, for example DAILY_BUDGET_USD=20. CLIENT_DAILY_BUDGET_USD caps each app key, each signed-in person and all public visitors together. The server reserves an estimate for each call including the maximum output. Calls that do not fit get 429. Missing usage counts as the reserved estimate. These estimates apply to one server process. Add MODEL_PRICES with dollars per million input and output tokens for each model, and optionally cached input tokens, for example MODEL_PRICES=Gemini/gemini-3-flash=0.3/2.5; a third number is the price of cached input. Agents that speak answers with OpenAI also need SPEECH_PRICE, in dollars per million characters. The server refuses to start with a limit but no price for a model it uses. Totals are kept in data/spending.json. Prices exclude taxes and discounts, so also set a limit in your provider account.
- **Fallback model.** Set FALLBACK_MODEL, written like claude:claude-haiku-5-5 or gemini:gemini-3-flash, to answer when the main provider fails, times out or is overloaded. Each failed call is retried once on the fallback. Requests the provider rejects as invalid are not retried. Add the fallback provider's key too.
- **Sign-in (SSO).** People can sign in with your company accounts instead of sharing AGENT_TOKEN. Register a web application with your identity provider (Microsoft Entra ID, Google Workspace, Okta, Auth0, Keycloak or any OpenID Connect provider) with the redirect address https://agent.example.com/auth/callback, then set OIDC_ISSUER (for Entra ID https://login.microsoftonline.com/<tenant-id>/v2.0), OIDC_CLIENT_ID, OIDC_CLIENT_SECRET, PUBLIC_URL=https://agent.example.com and OIDC_ALLOWED_DOMAINS=example.com (or OIDC_ALLOWED_EMAILS). The chat page then shows Sign in, and sessions last OIDC_SESSION_HOURS (default 12). Transcripts, logs and spending record the person's email. Tokens and ACCESS_KEYS keep working for apps.
- **Tracing.** Set OTEL_EXPORTER_OTLP_ENDPOINT to an OpenTelemetry collector, such as http://otel-collector:4318, to send one trace per chat with a span for each model call: model, tokens, cost, fallback and errors, never message text. OTEL_EXPORTER_OTLP_HEADERS adds headers such as an API key (name=value, separated by commas), and OTEL_SERVICE_NAME names the service (default sentinel-agent). A W3C traceparent header on /chat joins the caller's trace. Most observability services, including Grafana, Datadog, Honeycomb and Azure Monitor, accept OTLP.
- **Container hosts.** The Dockerfile works on any container service, such as Azure Container Apps, Google Cloud Run, AWS App Runner, Fly.io or Render. Set the variables from .env as secrets, mount persistent storage at /app/data, copy data/workflow.json into it, and set TRUST_PROXY=1 when the host puts a proxy in front. Keep one instance per data folder, because chat memory and transcripts are plain files. Use the host's HTTPS address in Studio → Deploy → Existing server.

## Public website chat

To offer the agent on your website without a token, set PUBLIC_ORIGINS to the exact website origins, separated by commas, for example PUBLIC_ORIGINS=https://www.example.com. Then add this line to your pages:

    <script src="https://agent.example.com/widget.js" data-title="Ask us" defer></script>

The widget uses the colour and title of the chat page design. data-title replaces the title.

Anyone on those sites can chat, so only expose knowledge and tools that are safe for the public, and watch provider costs. Each visitor may send PUBLIC_RATE messages per minute (default 10). Behind a reverse proxy set TRUST_PROXY=1 so the limit applies to visitors rather than the proxy, and make sure the proxy sets X-Forwarded-For. Workflows with Human approval steps cannot run in public mode. The token-based chat page and API keep working.

The runtime does not record detailed Studio traces. Hosted providers and your infrastructure may have their own logging policies.
`
 const cases=testCases.filter(c=>String(c.input||'').trim()).slice(0,200).map(({input,expected,match})=>({input,expected:expected||'',match:match||'Contains'}))
 const code=!!spec.autonomous?.code,sandbox=code||!!spec.scripts
 // SQL tools need the driver for each database's engine; SQLite is built into Node. An unknown database gets them all.
 const pins={pg:'8.23.1',mysql2:'3.27.0',tedious:'20.6.0'},driverOf={postgres:'pg',mysql:'mysql2',sqlserver:'tedious',sqlite:null}
 const dbNames=spec.requirements.map(k=>k.match(/^STUDIO_DB_(.+)_URL$/)?.[1]).filter(Boolean)
 // Search by meaning can keep its vectors in PostgreSQL (STUDIO_VECTOR_URL), so the package brings the pg driver too.
 const drivers=[...new Set([...dbNames.flatMap(n=>n in databases&&databases[n] in driverOf?[driverOf[databases[n]]]:Object.values(driverOf)),...spec.requirements.includes('LOCAL_EMBED_URL')?['pg']:[]].filter(Boolean))].sort()
 const packageJson=JSON.stringify({name:'sentinel-agent',private:true,description:'Generated by Sentinel Studio',scripts:{start:'node agent.cjs'},engines:{node:'>=22.16'},dependencies:Object.fromEntries(drivers.map(d=>[d,pins[d]]))},null,2)+'\n'
 const install=`// Installs the code sandbox into ./sandbox: wasmtime, CPython and QuickJS for WebAssembly and openpyxl, each checked
// against its pinned SHA-256. Run it once after extracting, and again after updating Node or moving servers.
const {installSandbox}=require('./runtime.cjs')
installSandbox(require('node:path').join(__dirname,'sandbox')${code?'':',{data:false}'}).then(()=>console.log('Code sandbox installed and verified.')).catch(e=>{console.error(e.message);process.exit(1)})
`
 return {...pdf,...(sandbox?{'sandbox-install.cjs':install}:{}),'agent.cjs':server,'runtime.cjs':runtime,'test.cjs':runTests,...(cases.length?{'tests.json':JSON.stringify(cases,null,2)+'\n'}:{}),'chat.html':chatPage('server',[chartSpec,answerParts,chartNumber,chartSvg].join('\n'),spec.project.name||'Agent',chatStarters(spec.project),acceptedInputs(spec.project),spec.project.page,speechSettings(spec.project),pageChoices(spec.project)),'setup.cjs':init,'package.json':packageJson,'data/workflow.json':JSON.stringify(spec.project),'SETUP.md':setup,
 '.gitignore':'.env\ndata/threads.json\ndata/transcripts.jsonl\n'+(spec.autonomous?'data/runs/\n':'')+(sandbox?'sandbox/\n':''),'.dockerignore':'*\n!agent.cjs\n!runtime.cjs\n!chat.html\n!Dockerfile\n!package.json\n'+(sandbox?'!sandbox-install.cjs\n':'')+(pdfFiles?'!vendor/\n':''),
 'Dockerfile':(sandbox||browsing?'FROM node:22-bookworm-slim\nRUN apt-get update && apt-get install -y --no-install-recommends '+[sandbox?'xz-utils':'',browsing?'chromium fonts-liberation':''].filter(Boolean).join(' ')+' && rm -rf /var/lib/apt/lists/*\n'+(browsing?'# The container isolates Chromium, whose own sandbox cannot start in most container services.\nENV BROWSER_PATH=/usr/bin/chromium BROWSER_NO_SANDBOX=1\n':'')+'WORKDIR /app\nCOPY agent.cjs runtime.cjs chat.html '+(sandbox?'sandbox-install.cjs ':'')+'./\n'+(sandbox?'RUN node sandbox-install.cjs\n':''):'FROM node:22-alpine\nWORKDIR /app\nCOPY agent.cjs runtime.cjs chat.html ./\n')+(drivers.length?'COPY package.json ./\nRUN npm install --omit=dev --ignore-scripts --no-audit --no-fund\n':'')+(pdfFiles?'COPY vendor/ ./vendor/\n':'')+'ENV BIND_ADDRESS=0.0.0.0\nEXPOSE 8080\nUSER node\nHEALTHCHECK --interval=30s --timeout=5s --start-period=10s CMD node -e "fetch(\'http://127.0.0.1:\'+(process.env.PORT||8080)+\'/ready\').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"\nCMD ["node","agent.cjs"]\n',
 'compose.yaml':'services:\n  agent:\n    build: .\n    restart: unless-stopped\n    env_file: .env\n    environment:\n      BIND_ADDRESS: "0.0.0.0"\n    ports:\n      - "127.0.0.1:8080:8080"\n    volumes:\n      - ./data:/app/data\n    stop_grace_period: 40s\n  https:\n    image: caddy:2\n    profiles: ["https"]\n    restart: unless-stopped\n    environment:\n      DOMAIN: ${DOMAIN:?Set DOMAIN in .env}\n    depends_on: [agent]\n    ports:\n      - "80:80"\n      - "443:443"\n    volumes:\n      - ./Caddyfile:/etc/caddy/Caddyfile:ro\n      - caddy-data:/data\nvolumes:\n  caddy-data:\n',
 'Caddyfile':'# Serves the agent over HTTPS with an automatic certificate. Set DOMAIN in .env.\n{$DOMAIN} {\n\treverse_proxy agent:8080\n}\n'}
}

const desktopPublishing=()=>!teamSession&&location.protocol==='http:'&&['127.0.0.1','localhost'].includes(location.hostname)
// The chat page's Tools and skills, with the automations people see there but cannot change.
const pageChoices=project=>{const offered=createWorkflow.adjustable(project),notes=automationNotes(project);return offered&&notes.length?{...offered,automations:notes}:offered}
async function releaseRequest(data){
 const response=await fetch('/releases',{method:'POST',headers:studioHeaders(),body:JSON.stringify(data)})
 if(response.status===403||response.status===404)throw Error('Restart the Studio server to enable local deployment.')
 const value=await response.json()
 if(!response.ok)throw Error(value.error||'Cannot reach the deployment service.')
 return value
}
// Deployments are the third tab of Test & deploy.
function deploymentManager(selectedId){
 if(busy)return
 return deploymentsTab(selectedId)
}
function deploymentsTab(selectedId){
 if(busy)return
 deployPanel('<div id="releaseList" class="deployManager inPanel">Loading…</div>','Deployments')
 manageDeployments($('releaseList'),selectedId)
}
function manageDeployments(list,selectedId){
 const inPanel=list.classList.contains('inPanel')
 // A webhook just added opens to show its address.
 let hookAdded=false
 async function refresh(){
   const {items}=await releaseRequest({action:'list'})
   const net=await fetch('/network').then(r=>r.json()).catch(()=>({addresses:[]}))
   if(!list.isConnected)return
   if(!items.length){
     list.innerHTML='<p class="dmEmpty">No published agents</p>'
     return
   }
   const r=items.find(x=>x.id===selectedId)||items[0]
   selectedId=r.id
   // Agents on the left, the chosen agent on the right; in the narrow panel a menu above. One agent needs no list.
   list.innerHTML=(items.length>1&&inPanel?'<label class="field dmPick">Agent<select>'+items.map(x=>'<option value="'+x.id+'"'+(x.id===r.id?' selected':'')+'>'+esc(x.name)+' · '+esc(x.status)+'</option>').join('')+'</select></label>':
     items.length>1?'<nav class="dmList" aria-label="Agents">'+items.map(x=>'<button data-pick="'+x.id+'"'+(x.id===r.id?' aria-current="true"':'')+'><span class="dmDot '+(x.status==='Live'?'live':'')+'"></span><span><b>'+esc(x.name)+'</b><small>v'+x.live+' · '+esc(x.status)+'</small></span></button>').join('')+'</nav>':'')+
     '<section class="dmDetail">'+releaseDetail(r,net)+'</section>'
   list.classList.toggle('single',items.length<2)
   list.querySelectorAll('[data-pick]').forEach(button=>button.onclick=()=>{selectedId=button.dataset.pick;refresh().catch(e=>list.textContent=e.message)})
   const pick=list.querySelector('.dmPick select')
   if(pick)pick.onchange=()=>{selectedId=pick.value;refresh().catch(e=>list.textContent=e.message)}
   const card=list.querySelector('.dmDetail'),status=card.querySelector('.dmStatusLine')
   card.querySelector('.dmRunWays').append(automationsBox(r.automation,deploymentRuns(r),{local:true,next:name=>r.schedules?.find(s=>s.name===name)?.next,
     webhook:{on:!!r.hook,open:hookAdded,address:location.origin+'/apps/'+r.id+'/hook/'+r.hook,async set(on){await releaseRequest({id:r.id,revision:r.revision,action:on?'hook':'unhook'});hookAdded=on;await refresh()}}}))
   hookAdded=false
   // A message shows beside the button it is about: in its box, at the bottom, or under the top actions.
   const say=(button,text)=>{
     const box=button.closest('.dmFoot,.dmFeature')
     let line=box?.querySelector(':scope>.dmStatusLine')
     if(box&&!line){line=document.createElement('p');line.className='dmStatusLine';line.setAttribute('role','status');box.append(line)}
     ;(line||status).textContent=text
   }
   const keep=card.querySelector('[data-op=keep]')
   if(keep)backgroundCall('status').then(s=>{keep.hidden=!s.background||s.keep}).catch(()=>{})
   card.querySelectorAll('[data-op]').forEach(button=>button.onclick=async()=>{
     const action=button.dataset.op
     try{
       if(action==='keep'){await backgroundCall('keep',{on:true});button.hidden=true;say(button,'Studio keeps running when you close it. Settings → Keep Studio running turns this off.');return}
       if(action==='copy'){await navigator.clipboard.writeText(location.origin+'/apps/'+r.id);say(button,'Link copied.');return}
       if(action==='copyShare'){await navigator.clipboard.writeText(button.dataset.link);say(button,'Network link copied. Send it only to people who should use this agent.');return}
       if(action==='copyMcp'){await navigator.clipboard.writeText(card.querySelector('.mcpSettings').textContent);say(button,'Settings copied. Paste them into the app\'s MCP settings.');return}
       // Changes that end chats or stop a link ask once more on the same button.
       const confirm={delete:r.status==='Live'?'Stop and delete it?':'Delete all versions?',restore:'Restore v'+button.dataset.version+'? Open chats end',pause:'Pause? Open chats end',share:'Share? Anyone with the link can chat',unshare:'Turn off? The link stops working',disconnect:'Turn off? Apps lose access'}[action]
       if(confirm&&!button.dataset.confirm){button.dataset.confirm='true';button.textContent=confirm;button.classList.add('confirming');return}
       button.disabled=true
       await releaseRequest({id:r.id,revision:r.revision,action,number:Number(button.dataset.version)})
       if(action==='delete')selectedId=undefined
       await refresh()
     }catch(e){say(button,e.message);button.disabled=false}
   })
 }
 refresh().catch(e=>list.textContent=e.message)
}
// One deployment: what it is, the ways to reach it, automatic runs, versions and history.
function releaseDetail(r,net){
 const live=r.status==='Live',current=r.versions.find(v=>v.number===r.live)
 const when=d=>esc(new Date(d).toLocaleString([], {dateStyle:'medium',timeStyle:'short'}))
 const head='<header class="dmHead"><h3>'+esc(r.name)+'</h3><p><span class="dmBadge '+(live?'live':'')+'">'+esc(r.status)+'</span> Version '+r.live+(current?' · published '+when(current.date):'')+'</p></header>'+
   '<div class="dmActions">'+(live?'<a class="openAgent" target="_blank" rel="noopener" href="/apps/'+r.id+'">Open agent ↗</a><button class="outline" data-op="copy">Copy link</button>':
     '<button class="primary" data-op="resume">Resume</button>')+'</div><p class="dmStatusLine" role="status"></p>'+
   '<p class="dmNote">'+(live?'Runs while Studio is open on this computer. Anyone using this computer can open the link. <button class="link" data-op="keep" hidden>Keep it running when I close Studio</button>':'Paused: the link and the ways to use it below are off until you resume.')+'</p>'
 // Each way in is a row with a switch-like button; when on, its link or settings show underneath.
 const feature=(title,text,on,opOn,opOff,body)=>'<div class="dmFeature'+(on?' on':'')+'"><div class="dmFeatureRow"><div><b>'+title+'</b><span>'+text+'</span></div><button class="outline" data-op="'+(on?opOff:opOn)+'">'+(on?'Turn off':'Turn on')+'</button></div>'+(on?'<div class="dmFeatureBody">'+body+'</div>':'')+'</div>'
 const links=(net.addresses||[]).map(a=>a+'/apps/'+r.id+'#'+r.share)
 const ways=live?'<h4>Ways to use it</h4>'+
   feature('Share on your network','People on the same Wi-Fi or office network chat through a private link. Chats use this computer\'s model keys.',!!r.share,'share','unshare',
     links.length?links.map(l=>'<div class="dmCopy"><input readonly value="'+esc(l)+'" aria-label="Network link"><button class="outline" data-op="copyShare" data-link="'+esc(l)+'">Copy</button></div>').join('')+'<small>'+(net.listening?'':'Restart Studio if the link does not open. ')+'Windows may ask once whether to allow Node.js on private networks: choose Allow.</small>':'<small>This computer has no network address. Connect to a network to share.</small>')+
   feature('Use in other apps','Cursor, VS Code, Claude Code and other MCP apps on this computer can call this agent as a tool.',!!r.mcp,'connect','disconnect',
     '<pre class="mcpSettings">'+esc(mcpSettings(r))+'</pre><button class="outline" data-op="copyMcp">Copy settings</button><small>Paste them into the app\'s MCP settings. The key in them gives access to this agent: keep it private. Turn off and on again for a new key.</small>'):''
 const runs='<h4>Automations</h4><div class="dmRunWays"></div>'+
   (r.runs?.length?'<details class="dmMore"><summary>Recent runs · '+r.runs.length+'</summary>'+r.runs.map(x=>'<div class="runRow"><small>'+when(x.date)+' · '+esc(x.source)+'</small><div class="msg">'+(x.error?esc('Stopped: '+x.error):chatText(x.answer))+'</div></div>').join('')+'</details>':'')
 const versions='<h4>Versions</h4>'+[...r.versions].reverse().map(v=>'<div class="dmRow"><span><b>v'+v.number+'</b> '+when(v.date)+(v.note?'<small class="dmVersionNote">'+esc(v.note)+'</small>':'')+'</span>'+(r.live===v.number?'<small>Current</small>':'<button class="outline" data-op="restore" data-version="'+v.number+'">Restore</button>')+'</div>').join('')
 const history='<details class="dmMore"><summary>Activity history · '+r.events.length+'</summary>'+[...r.events].reverse().map(e=>'<div class="dmRow"><span>'+esc(e.action)+' · v'+e.version+'</span><small>'+when(e.date)+'</small></div>').join('')+'</details>'
 const foot='<div class="dmFoot">'+(live?'<button class="outline" data-op="pause">Pause</button>':'')+'<button class="outline danger" data-op="delete">Delete</button></div>'
 return head+ways+runs+versions+history+foot
}
function mcpSettings(r){
 const name=String(r.name||'agent').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'')||'agent'
 return JSON.stringify({mcpServers:{[name]:{type:'http',url:location.origin+'/apps/'+r.id+'/mcp',headers:{Authorization:'Bearer '+r.mcp}}}},null,2)
}
// Automations: one list of what starts the agent by itself (runtime/automations.js). A local deployment keeps its own
// in Deployments; a server package carries the project's, set in Deploy. Each type has an editor here.
// store(lists) saves {schedules, triggers, channels} and returns what to tell. local: on this computer.
// webhook: {on, address, set(on)} for a local deployment's webhook. next(name): the next run of a schedule.
const automationDays=['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday']
const automationOptions=(list,value)=>list.map(([v,l])=>'<option value="'+v+'"'+(String(value)===String(v)?' selected':'')+'>'+l+'</option>').join('')
const automationMessage=(a,placeholder='')=>'<label class="field">Message<textarea data-k="message" rows="2" maxlength="4000" placeholder="'+placeholder+'">'+esc(a.message||'')+'</textarea></label>'
const automationEditors={
 schedule:{
   blank:()=>({name:'',every:'weekday',at:'08:00',day:1,hours:4,message:''}),
   detail:a=>a.every==='hours'?'Every '+(Number(a.hours)>1?a.hours+' hours':'hour'):a.every==='week'?'Every '+automationDays[Number(a.day)||0]+' at '+a.at:a.every==='weekday'?'Monday to Friday at '+a.at:'Every day at '+a.at,
   fields:a=>'<label class="field">Name<input data-k="name" maxlength="60" value="'+esc(a.name||'')+'"></label><label class="field">Runs<select data-k="every" data-redraw>'+automationOptions([['day','Every day'],['weekday','Monday to Friday'],['week','Every week'],['hours','Every few hours']],a.every)+'</select></label>'+
     (a.every==='hours'?'<label class="field">Every<select data-k="hours">'+automationOptions([1,2,3,4,6,8,12].map(h=>[h,h+(h>1?' hours':' hour')]),a.hours)+'</select></label>':
       (a.every==='week'?'<label class="field">On<select data-k="day">'+automationOptions(automationDays.map((d,k)=>[k,d]),a.day)+'</select></label>':'')+'<label class="field">At<input type="time" data-k="at" value="'+esc(a.at||'08:00')+'"></label>')+
     automationMessage(a)},
 folder:{
   blank:()=>({name:'',folder:'',message:''}),
   detail:(a,local)=>local?a.folder||'No folder yet':'WATCH_'+triggerSlug({name:a.name||'New file'})+'_FOLDER',
   fields:(a,local)=>'<label class="field">Name<input data-k="name" maxlength="60" value="'+esc(a.name||'')+'"></label>'+
     (local?'<label class="field">Folder on this computer<input data-k="folder" maxlength="500" placeholder="C:\\Users\\you\\Invoices" value="'+esc(a.folder||'')+'"></label>':'<p class="hint"><small>On the server, set WATCH_'+esc(triggerSlug({name:a.name||'New file'}))+'_FOLDER to the folder to watch.</small></p>')+
     automationMessage(a,'A new file arrived. Work on it.')},
 email:{
   blank:()=>({name:'',service:'google',words:'',message:''}),
   detail:a=>({google:'Gmail',microsoft:'Outlook',imap:'Another mailbox'})[a.service]+(a.words?' · '+a.words:''),
   fields:(a,local)=>'<label class="field">Name<input data-k="name" maxlength="60" value="'+esc(a.name||'')+'"></label><label class="field">Inbox<select data-k="service" data-redraw>'+automationOptions([['google','Gmail'],['microsoft','Outlook'],['imap','Another mailbox (IMAP)']],a.service)+'</select><small>'+(a.service==='imap'?'Any provider with IMAP. Mail stays unread, and attached files go to the agent when it accepts them.':'Uses the account connected in Keys &amp; connections → Accounts.')+'</small></label>'+
     (a.service==='imap'?mailboxFields(a,local):'')+'<label class="field">Only emails with these words (optional)<input data-k="words" maxlength="200" value="'+esc(a.words||'')+'"></label>'+automationMessage(a,'A new email arrived. Work on it.')},
 channel:{
   blank:()=>({users:''}),
   detail:a=>{const n=String(a.users||'').split(',').filter(s=>s.trim()).length;return n?n+(n===1?' person':' people'):'Anyone who finds the bot'},
   fields:(a,local)=>{
     const kind=channelKinds[a.type],setup={
       telegram:'Create a bot with @BotFather. '+(local?'Save its token in Keys &amp; connections → Services.':'Set TELEGRAM_BOT_TOKEN on the server.'),
       slack:'Create a Slack app with Socket Mode on, the scopes app_mentions:read, chat:write, im:history, files:read and files:write, and the events app_mention and message.im. '+(local?'Save its bot token (xoxb-…) and app token (xapp-…) in Keys &amp; connections → Services.':'Set SLACK_BOT_TOKEN and SLACK_APP_TOKEN on the server.'),
       whatsapp:'In Meta for Developers, set the webhook to https://&lt;your server&gt;/bot/whatsapp with your WHATSAPP_VERIFY_TOKEN and subscribe to messages. Set WHATSAPP_TOKEN, WHATSAPP_PHONE_ID, WHATSAPP_APP_SECRET and WHATSAPP_VERIFY_TOKEN.',
       teams:'Create an Azure Bot (single tenant) with the messaging endpoint https://&lt;your server&gt;/bot/teams and turn on its Microsoft Teams channel. Set TEAMS_APP_ID, TEAMS_APP_PASSWORD and TEAMS_TENANT_ID.'}[a.type]
     return (setup?'<p class="hint"><small>'+setup+'</small></p>':'')+'<label class="field">Who may chat<textarea data-k="users" rows="2" maxlength="20000" placeholder="Each '+kind.user+', separated by commas">'+esc(a.users||'')+'</textarea><small>Leave empty to let anyone who finds the bot chat. Someone who isn\'t listed is told their '+kind.user+' to send you. Same sessions, attachments and approvals as the chat page; /new starts over.</small></label>'
   }}
}
const automationEditor=type=>automationEditors[type]||(channelKinds[type]?automationEditors.channel:null)
// Where an IMAP trigger's mailbox comes from: saved on this computer, or WATCH_<NAME>_IMAP on a server.
function mailboxFields(t,local){
 const slug=triggerSlug({name:t.name||'New email'}),saved=typeof savedKeys!=='undefined'&&savedKeys.has('imap:'+slug)
 if(!local)return '<p class="hint"><small>On the server, set WATCH_'+esc(slug)+'_IMAP=imaps://user:password@imap.example.com (encode @ in the user name as %40).</small></p>'
 return '<div class="mailboxFields"><label class="field">Mail server<input data-m="server" maxlength="200" placeholder="imap.example.com" autocomplete="off"></label><label class="field">Email address or user name<input data-m="user" maxlength="200" autocomplete="off"></label>'+
   '<label class="field">Password<input data-m="password" type="password" maxlength="200" autocomplete="off"><small>Many providers need an app password for IMAP.</small></label><label class="field">Folder<input data-m="mailbox" maxlength="100" placeholder="INBOX" autocomplete="off"></label>'+
   '<button class="outline" data-mailbox>'+(saved?'Replace mailbox':'Save mailbox on this computer')+'</button><small>'+(saved?'Saved on this computer for '+esc(t.name||'New email')+'.':'Saved in the key store for this trigger name.')+'</small></div>'
}
function automationsBox(lists,store,{local,webhook,next=()=>null}={}){
 const box=document.createElement('div');box.className='automations'
 // Each row: the automation, whether it is saved, and whether it is open for editing.
 const edit=a=>({...a,...(a.users?{users:[].concat(a.users).join(', ')}:{})})
 const saved=a=>({a:edit(a),orig:edit(a),saved:true})
 let rows=automationsOf(lists).map(saved),message=''
 const typeOf=id=>automationTypes.find(t=>t.id===id)
 function draw(){
   const all=[...rows,...(webhook?.on?[{a:{type:'webhook'},saved:true,open:webhook.open}]:[])]
   box.innerHTML=(all.length?'':'<p class="hint">Nothing starts this agent by itself yet.</p>')+all.map((row,i)=>{
     const t=typeOf(row.a.type),e=automationEditor(row.a.type),hook=row.a.type==='webhook'
     const detail=hook?'Started by a POST request':e.detail(row.a,local)+(row.a.type==='schedule'&&next(row.a.name)?' · next '+new Date(next(row.a.name)).toLocaleString([], {dateStyle:'medium',timeStyle:'short'}):'')
     return '<details class="autoRow"'+(row.open||!row.saved?' open':'')+' data-i="'+i+'"><summary>'+icon(t.icon,16)+'<span><b>'+esc(hook?t.title:row.a.name||t.title)+'</b><small>'+esc(row.saved?detail:'Not saved yet')+'</small></span></summary><div class="autoBody">'+
       (hook?'<div class="dmCopy"><input readonly class="hookAddress" value="'+esc(webhook.address)+'" aria-label="Webhook address"><button class="outline" data-copy>Copy</button></div><small>Send JSON such as {"message": "…"}, any other JSON or plain text. Anyone with the address can start the agent.</small>':e.fields(row.a,local))+
       '<div class="releaseButtons"><button class="outline" data-remove>'+(hook?'Turn off':row.saved?'Remove':'Cancel')+'</button>'+(hook?'':'<button class="primary" data-save>Save</button>')+'</div></div></details>'
   }).join('')+'<button class="outline" data-add>'+icon('Plus',15)+'Add automation</button><p class="scheduleStatus" role="status">'+esc(message)+'</p>'
   message=''
   const status=box.querySelector('.scheduleStatus')
   box.querySelectorAll('.autoRow').forEach(el=>{
     const i=Number(el.dataset.i),row=all[i]
     el.ontoggle=()=>{if(row.a.type==='webhook')webhook.open=el.open;else row.open=el.open}
     el.querySelectorAll('[data-k]').forEach(f=>f[f.tagName==='SELECT'?'onchange':'oninput']=()=>{row.a[f.dataset.k]=f.value;if(f.dataset.redraw!==undefined){row.open=true;draw()}})
     // The mailbox address is a secret: kept in this computer's key store, never in the project.
     el.querySelector('[data-mailbox]')?.addEventListener('click',async()=>{
       const get=k=>el.querySelector('[data-m="'+k+'"]').value
       try{await changeSavedKey('save','imap:'+triggerSlug({name:row.a.name||'New email'}),imapUrl(get('server'),get('user'),get('password'),get('mailbox')));row.open=true;draw()}catch(e){status.textContent=e.message}
     })
     el.querySelector('[data-copy]')?.addEventListener('click',async()=>{await navigator.clipboard.writeText(webhook.address);status.textContent='Address copied. Anyone who has it can start this agent.'})
     el.querySelector('[data-save]')?.addEventListener('click',()=>save(rows.map(r=>r===row?r.a:r.saved?r.orig:null).filter(Boolean)))
     const remove=el.querySelector('[data-remove]')
     remove.onclick=async()=>{
       if(row.a.type==='webhook'){
         if(!remove.dataset.confirm){remove.dataset.confirm='1';remove.textContent='Turn off? The address stops working';remove.classList.add('confirming');return}
         try{await webhook.set(false)}catch(e){status.textContent=e.message}
         return
       }
       if(!row.saved){rows=rows.filter(r=>r!==row);draw();return}
       save(rows.filter(r=>r!==row&&r.saved).map(r=>r.orig),'Removed.')
     }
   })
   box.querySelector('[data-add]').onclick=e=>menu(e.currentTarget,automationTypes.filter(t=>local?!t.server&&(t.id!=='webhook'||webhook&&!webhook.on):!t.local).map(t=>[t.icon,t.title,async()=>{
     if(t.id==='webhook'){try{await webhook.set(true)}catch(err){status.textContent=err.message}return}
     rows.push({a:{type:t.id,...automationEditor(t.id).blank()},saved:false});draw()
     box.querySelector('.autoRow:last-of-type input,.autoRow:last-of-type textarea')?.focus()
   }]))
 }
 // Saving checks the whole list, as the runtime will, then stores it.
 async function save(list,done){
   const status=box.querySelector('.scheduleStatus'),buttons=box.querySelectorAll('button')
   try{
     const raw=automationLists(list),clean={}
     for(const [k,check] of [['schedules',checkSchedules],['triggers',checkTriggers],['channels',checkChannels]])if(raw[k]?.length)clean[k]=check(raw[k])
     buttons.forEach(b=>b.disabled=true)
     const text=await store(clean)
     rows=automationsOf(clean).map(saved)
     message=done||text;draw()
   }catch(e){status.textContent=e.message;buttons.forEach(b=>b.disabled=false)}
 }
 draw()
 return box
}
// A server package carries the project's automations. They are checked like a deployment.
function keepRuns(project){
 return async lists=>{
   const next={...graph};automationRuns.forEach(k=>{if(lists[k])next[k]=lists[k];else delete next[k]})
   deploymentSpec(withLibrary(next))
   checkpoint()
   automationRuns.forEach(k=>{if(lists[k]){graph[k]=lists[k];project[k]=lists[k]}else{delete graph[k];delete project[k]}})
   save()
   return 'Saved. They start when you deploy to the server.'
 }
}
// A local deployment keeps its own; changes apply at once.
function deploymentRuns(r){
 return async lists=>{
   Object.assign(r,await releaseRequest({id:r.id,revision:r.revision,action:'automate',automations:Object.fromEntries(automationRuns.map(k=>[k,lists[k]||[]]))}))
   return r.status==='Live'?'Saved. Running now.':'Saved. They start when you resume.'
 }
}
async function publishPanel(options){
 const {requirements,online,body,status,action,active,localDraft}=options
 const project=structuredClone(options.project)
 const python=project.nodes.filter(n=>n.type==='agent'&&n.toolMode==='Autonomous'&&n.code!==false)
 if(localDraft.noPython)for(const n of python)n.code=false
 const retry=()=>{if(active())return publishPanel(options)}
 status.textContent=''
 action.onclick=null;action.hidden=false;action.disabled=true
 $('designPage').hidden=true
 action.parentElement.querySelector('.skipPython')?.remove()
 body.innerHTML='<p>The chat link works while Studio is open.</p><div class="publishChecks" aria-label="Publishing requirements"></div>'
 const checks=body.querySelector('.publishChecks')
 function step(label,value,ready=false){
   const line=document.createElement('div')
   line.className='publishStep'+(ready?' ready':'')
   line.innerHTML=icon(ready?'CircleCheck':'CircleDot',16)+'<div><b>'+esc(label)+'</b><small>'+esc(value)+'</small></div>'
   checks.append(line)
 }
 if(localDraft.noPython&&python.length){
   step('Python disabled for this release','Your project keeps its original settings.')
   const restore=document.createElement('button')
   restore.className='outline';restore.textContent='Include Python'
   restore.onclick=()=>{delete localDraft.noPython;retry()}
   checks.append(restore)
 }
 action.disabled=true;action.textContent='Publish agent'
 if(requirements.some(k=>/^STUDIO_MCP_/.test(k))){
   status.textContent='This agent uses MCP tools that require a server. Choose a server or remove the tool.'
   action.disabled=false;action.textContent='Set up a server';action.onclick=()=>$('fresh').click()
   return
 }
 try{
   const cloud=requirements.filter(k=>![...localServices,'STUDIO_HTTP_HOSTS'].includes(k)&&!k.startsWith('STUDIO_HTTP_KEY_'))
   if(online.length||cloud.length)body.insertAdjacentHTML('beforeend','<p class="scopeNotice">'+(cloud.length?'Chats use the keys remembered on this computer and are billed to those accounts. ':'')+(online.length?'Online tools send search terms or tool input to their services. ':'')+'Internet access is required.</p>')
   status.textContent='Checking this computer...'
   if(!await checkLocalRequirements(project,body,active,{action,status,retry,step,localDraft}))return
   if(!active())return
   status.textContent=''
   const {items}=await releaseRequest({action:'list'})
   if(!active())return
   body.insertAdjacentHTML('beforeend','<label class="field">Publish as<select id="releaseTarget"><option value="">A new agent</option>'+items.map(r=>'<option value="'+r.id+'">Update '+esc(r.name)+' · v'+r.live+' · '+r.status+'</option>').join('')+'</select></label><label class="field">Agent name<input id="releaseTitle" maxlength="100" value="'+esc(project.name)+'"></label><label class="field">Release note (optional)<input id="releaseNote" maxlength="180" placeholder="What changed?"></label><p>Studio keeps the last 10 versions. Published agents are under Deployments.</p>')
   const target=$('releaseTarget'),title=$('releaseTitle'),note=$('releaseNote')
   $('designPage').hidden=false
   if(items.some(r=>r.id===localDraft.target))target.value=localDraft.target
   title.value=localDraft.name??title.value
   note.value=localDraft.note??''
   title.oninput=()=>{localDraft.name=title.value;title.removeAttribute('aria-invalid');if(status.textContent==='Enter an agent name.')status.textContent=''}
   note.oninput=()=>{localDraft.note=note.value}
   action.disabled=false
   target.onchange=()=>{
     localDraft.target=target.value
     const chosen=items.find(r=>r.id===target.value)
     status.textContent=chosen?'Updates the existing link, makes this version live and clears current conversations.':''
     action.textContent=chosen?'Publish update to v'+(chosen.versions.at(-1).number+1):'Publish agent'
   }
   target.closest('label').hidden=!items.length
   target.onchange()
   action.onclick=async()=>{
     const existing=items.find(r=>r.id===target.value)
     if(!title.value.trim()){status.textContent='Enter an agent name.';title.setAttribute('aria-invalid','true');title.focus();return}
     const name=title.value.trim()
     action.disabled=true;status.textContent='Publishing…'
     try{
       const {schedules,triggers,channels,...own}=project
       const r=await releaseRequest({action:'publish',id:existing?.id,revision:existing?.revision,project:{...own,name},note:note.value.trim()})
       if(!active())return
       body.innerHTML='<h3>'+esc(r.name)+' is live · v'+r.live+'</h3><p>The link stays the same when you publish an update.</p><label class="field">Local chat link<input readonly value="'+esc(location.origin+'/apps/'+r.id)+'"></label><div class="releaseButtons"><a target="_blank" class="openAgent" rel="noopener" href="/apps/'+r.id+'">Open agent ↗</a><button class="outline" id="manageReleases">Schedules, sharing and more</button></div>'
       $('designPage').hidden=true
       const link=body.querySelector('input[readonly]')
       link.onclick=()=>link.select()
       const copy=document.createElement('button')
       copy.className='outline';copy.textContent='Copy link'
       copy.onclick=async()=>{
         try{await navigator.clipboard.writeText(link.value);status.textContent='Link copied. This address works on this computer.'}
         catch{link.focus();link.select();status.textContent='Link selected. Use your keyboard to copy it.'}
       }
       body.querySelector('.openAgent').after(copy)
       body.querySelector('p').textContent='Open the chat to try it. This link works here while Studio is open. To share it with others, open sharing settings.'
       $('manageReleases').onclick=()=>deploymentsTab(r.id)
       action.hidden=true;status.textContent=''
     }catch(e){if(active()){status.textContent=e.message;action.disabled=false}}
   }
 }catch(e){
   if(!active())return
   status.textContent=e.message
   action.disabled=false;action.textContent='Check again';action.onclick=retry
 }
}
// Deploy is the run panel's third tab, next to Test and Inspect.
// The chat page people see when they open a deployed agent. Designed here, saved with the project and used by every
// deployment: this computer, the network link and server packages. The preview is the same page.
function designChatPage(after){
 const d={...(graph.page||{})}
 const auto=chatStarters({...graph,page:undefined})
 dialog('Design chat page','<div class="pageDesign"><div class="pageFields">'+
   '<label class="field">Title<input id="pgTitle" maxlength="60" placeholder="'+esc(graph.name)+'"></label>'+
   '<div class="field">Logo<div class="logoRow"><img id="pgLogoImg" alt="" hidden><button type="button" class="outline" id="pgLogoPick">Choose image</button><button type="button" class="outline" id="pgLogoClear" hidden>Remove</button><input type="file" id="pgLogo" accept="image/png,image/jpeg,image/webp" hidden></div></div>'+
   '<label class="field">Greeting<input id="pgGreeting" maxlength="80" placeholder="How can I help?"></label>'+
   '<label class="field">Intro line<input id="pgIntro" maxlength="240" placeholder="Optional"></label>'+
   '<label class="field">Suggested question<input id="pgStarter" maxlength="200" placeholder="'+esc(auto[0]||'Optional')+'"></label>'+
   '<div class="row"><label class="field">Language<select id="pgLanguage"><option value="">Reader’s browser</option>'+Object.entries(uiLanguages).map(([code,name])=>'<option value="'+code+'" translate="no">'+name+'</option>').join('')+'</select></label>'+
   '<label class="field">Appearance<select id="pgTheme"><option value="">Match device</option><option value="light">Light</option><option value="dark">Dark</option></select></label></div>'+
   '</div><iframe id="pgPreview" title="Chat page preview" sandbox></iframe></div>')
 // Changes save as they are made, like every other setting.
 let first=true
 const keep=()=>{
   const page=pageDesign(collect())
   if(JSON.stringify(page)===JSON.stringify(pageDesign(graph.page)))return
   if(first){checkpoint();first=false}
   if(page)graph.page=page;else delete graph.page
   save();after?.()
 }
 $('modal').classList.add('wide')
 $('modal').addEventListener('close',()=>$('modal').classList.remove('wide'),{once:true})
 $('pgTitle').value=d.title||'';$('pgGreeting').value=d.greeting||'';$('pgIntro').value=d.intro||'';$('pgTheme').value=d.theme||'';$('pgLanguage').value=d.language||''
 $('pgStarter').value=d.starters?.[0]||''
 const collect=()=>({title:$('pgTitle').value,greeting:$('pgGreeting').value,intro:$('pgIntro').value,theme:$('pgTheme').value,language:$('pgLanguage').value,logo:d.logo,starters:[$('pgStarter').value]})
 const preview=()=>{
   const page=pageDesign(collect())||{}
   $('pgLogoImg').hidden=$('pgLogoClear').hidden=!d.logo;if(d.logo)$('pgLogoImg').src=d.logo
   $('pgPreview').srcdoc=chatPage('preview','',graph.name,chatStarters({...graph,page}),acceptedInputs(graph),page,speechSettings(graph),pageChoices({...graph,page}))
   keep()
 }
 $('modal').querySelectorAll('.pageFields input:not([type=file]),.pageFields select').forEach(x=>x.oninput=preview)
 $('pgLogoPick').onclick=()=>$('pgLogo').click()
 $('pgLogoClear').onclick=()=>{delete d.logo;preview()}
 // The logo is redrawn at up to 256 pixels as PNG: small enough to keep in the project, and never a script.
 $('pgLogo').onchange=async e=>{
   const file=e.target.files[0];e.target.value=''
   if(!file)return
   try{
     const img=await createImageBitmap(file),scale=Math.min(1,256/Math.max(img.width,img.height))
     const c=document.createElement('canvas');c.width=Math.max(1,Math.round(img.width*scale));c.height=Math.max(1,Math.round(img.height*scale))
     c.getContext('2d').drawImage(img,0,0,c.width,c.height)
     d.logo=c.toDataURL('image/png');preview()
   }catch{toast('Choose a PNG, JPEG or WebP image.')}
 }
 preview()
}
function deployPanel(content,tab='Deploy'){
 if(mobile())$('library').hidden=$('settings').hidden=true
 if(!$('codePane').hidden)toggleCode(false)
 const p=$('panel')
 p.hidden=false;p.className='chat deployPanel'
 p.innerHTML=heading(tab,icon(tab==='Deploy'?'Upload':'CloudCheck',16))+'<div class="scroll section"></div>'
 p.querySelector('.scroll').innerHTML=content
 p.querySelector('.close').onclick=closeRun
 panelTabs(tab,session().testTarget)
 fit()
 return p
}
function deploy(standalone,localDraft={}){
 if(busy)return
 if(prefillRelease(graph))save()
 let spec
 try{spec=deploymentSpec(withLibrary(graph))}catch(e){
   const missing=e.code==='MODEL_REQUIRED'&&node(e.nodeId)
   const label=graph.offline?'Review permissions':missing?'Set up model':'Check workflow'
   deployPanel('<p class="danger">'+esc(e.message)+'</p><button class="primary full" id="fixDeploy">'+label+'</button>')
   $('fixDeploy').onclick=()=>{
     if(graph.offline)return security()
     if(!missing)return checkWorkflow()
     const project=graph
     setupModel(missing,()=>{if(graph===project)deploy(standalone,localDraft)},{publishing:true})
   }
   return
 }
 const {project,requirements}=spec
 if(teamSession&&standalone!==true)return teamReleases(project)
 const notes=project.nodes.filter(n=>n.type==='knowledge')
 const origin=location.protocol==='file:'?'http://127.0.0.1:4180':location.origin
 const settings=requirements.map(k=>({STUDIO_MCP_TOOLS:'Approved read-only MCP tool names',STUDIO_MCP_URL:'MCP server URL',TAVILY_API_KEY:'Tavily web research key',HF_TOKEN:'Hugging Face token',OPENAI_API_KEY:'OpenAI API key',ANTHROPIC_API_KEY:'Claude API key',GEMINI_API_KEY:'Gemini API key',OPENROUTER_API_KEY:'OpenRouter API key',DEEPSEEK_API_KEY:'DeepSeek API key',LOCAL_MODEL_URL:'A local inference server on the remote host',LOCAL_TRANSCRIBE_URL:'A whisper.cpp server for audio (/inference)',LOCAL_EMBED_URL:'A llama.cpp embedding server for search by meaning',LOCAL_RERANK_URL:'A llama.cpp reranking server for search by meaning',LOCAL_IMAGE_URL:'A stable-diffusion.cpp server for images',TELEGRAM_BOT_TOKEN:'Telegram bot token',SLACK_BOT_TOKEN:'Slack bot token',SLACK_APP_TOKEN:'Slack app token',WHATSAPP_TOKEN:'WhatsApp access token',WHATSAPP_PHONE_ID:'WhatsApp phone number ID',WHATSAPP_APP_SECRET:'Meta app secret',WHATSAPP_VERIFY_TOKEN:'WhatsApp webhook verify token',TEAMS_APP_ID:'Teams bot app ID',TEAMS_APP_PASSWORD:'Teams bot client secret',TEAMS_TENANT_ID:'Teams bot tenant ID'}[k]||(/^CUSTOM_(.+)_URL$/.test(k)?'The '+k.slice(7,-4)+' model server: its OpenAI-compatible address, and CUSTOM_'+k.slice(7,-4)+'_KEY if it needs a key':/^STUDIO_MCP_SERVER_(.+)_URL$/.test(k)?'The '+k.slice(18,-4)+' MCP server: its address, or '+k.replace(/_URL$/,'_COMMAND')+' to run it as a program on the server':/^STUDIO_DB_(.+)_URL$/.test(k)?'The '+k.slice(10,-4)+' database connection string; '+k.replace(/_URL$/,'_WRITE')+'=1 lets approved tools change data':{GITHUB_TOKEN:'GitHub token',STUDIO_GOOGLE_CLIENT_ID:'Google OAuth client ID',STUDIO_GOOGLE_CLIENT_SECRET:'Google OAuth client secret',STUDIO_GOOGLE_REFRESH_TOKEN:'Google sign-in (refresh token)',STUDIO_MICROSOFT_CLIENT_ID:'Microsoft app client ID',STUDIO_MICROSOFT_REFRESH_TOKEN:'Microsoft sign-in (refresh token)',STUDIO_NOTION_TOKEN:'Notion integration secret',STUDIO_ATLASSIAN_URL:'Atlassian site address',STUDIO_ATLASSIAN_EMAIL:'Atlassian account email',STUDIO_ATLASSIAN_TOKEN:'Atlassian API token'}[k])))
 deployPanel(`<div id="deploySetup">
  <div class="deployTabs">${desktopPublishing()?'<button id="thisComputer">This computer</button>':''}<button id="fresh">New server</button><button id="existing">Existing server</button></div>
  <div class="publishBody"><div id="destination"></div>
  <div id="runWays"><h3>Automations</h3></div></div>
  <div class="deployFooter">
    <div id="deployStatus" role="status"></div>
    <div class="actions"><button class="outline" id="designPage" title="Design what people see when they open the agent">${icon('Pencil',14)}Customize chat page</button><button class="primary" id="deployAction"></button></div>
  </div>
 </div>`)
 // The deployment prepared when the panel opened takes the new design too.
 $('designPage').onclick=()=>designChatPage(()=>{const page=pageDesign(graph.page);if(page)project.page=page;else delete project.page})
 $('runWays').append(automationsBox(graph,keepRuns(project)))
 const status=$('deployStatus'),action=$('deployAction'),body=$('destination'),setup=$('deploySetup')
 const needs=settings.length?'<p><b>Set on the server</b> · '+settings.map(esc).join(', ')+'.</p>':'<p>Runs without provider keys.</p>'
 const cloud=requirements.some(k=>!localServices.includes(k))
 const online=project.nodes.filter(onlineTool)
 const warning=(online.length?'<p>Online tools receive their incoming text when run on the server · '+[...new Set(online.map(t=>esc(t.value)))].join(', ')+'.</p>':'')+(cloud?'<p>Each authorized chat may send data to the configured cloud providers and incur charges.</p>':'')
 // These drafts live only while the Deploy panel is open.
 let generation=0,destination,serverDraft,includeTests=true
 function select(existing){
   if(destination===existing)return
   if($('deployUrl'))serverDraft={address:$('deployUrl').value,token:$('deployKey').value,picker:$('destinationPicker')?.value}
   if($('packTests'))includeTests=$('packTests').checked
   destination=existing
   const current=++generation
   body.parentElement.scrollTop=0
   action.hidden=false
   $('designPage').hidden=false
   action.parentElement.querySelector('.skipPython')?.remove()
   $('thisComputer')?.classList.toggle('on',existing==='desktop')
   $('fresh').classList.toggle('on',existing===false)
   $('existing').classList.toggle('on',existing===true)
   status.replaceChildren()
   action.disabled=false
   // On this computer they are set per deployment, in Deployments.
   $('runWays').hidden=existing==='desktop'
   if(existing==='desktop')return publishPanel({project,requirements,online,body,status,action,localDraft,active:()=>setup.isConnected&&generation===current})
   if(!existing){
     body.innerHTML=`<h3>1 · Prepare a server</h3>
      <p>A ZIP with a chat page, an API and setup instructions.</p>
      <ol><li>Extract the ZIP on a server with Node.js 22+.</li><li>Run <code>node setup.cjs</code> to create access tokens.</li><li>Follow <code>SETUP.md</code> to start Node or Docker and connect your HTTPS address.</li></ol>${needs}${warning}
      ${project.testCases?.length?'<label class="check"><input type="checkbox" id="packTests" checked> Include '+project.testCases.length+' test cases as tests.json, so <code>node test.cjs</code> can check the agent in CI</label>':''}
      <p class="hint">Developers can also call the agent from their own Node code through runtime.cjs. SETUP.md explains both.</p>`
     const packTests=$('packTests')
     if(packTests)packTests.checked=includeTests
     action.innerHTML=icon('Download',16)+'Download server ZIP'
     action.onclick=async()=>{
       const withTests=packTests?.checked
       // Packages that read PDF files carry pdf.js, the same reader Studio uses.
       const needsPdf=packageReadsFiles(spec)
       let pdfjs
       if(needsPdf)try{pdfjs=Object.fromEntries(await Promise.all(['pdf.min.mjs','pdf.worker.min.mjs','pdfjs-LICENSE'].map(async f=>[f,await (await fetch('vendor/'+f)).text()])))}catch{pdfjs=undefined}
       const a=document.createElement('a')
       let runtime
       try{runtime=await runtimeSources()}catch(e){status.textContent=e.message;return}
       // The engines of databases saved in Keys & connections decide which drivers the package installs.
       let databases={}
       if(spec.requirements.some(k=>/^STUDIO_DB_/.test(k))&&!teamSession)databases=await fetch('/connections',{method:'POST',headers:studioHeaders(),body:'{"action":"list"}'}).then(r=>r.json()).then(d=>Object.fromEntries((d.databases||[]).map(x=>[x.name,x.engine]))).catch(()=>({}))
       if(!setup.isConnected||current!==generation)return
       a.href=URL.createObjectURL(zipFiles(packageFiles(spec,origin,{testCases:withTests?project.testCases:[],prices:workspace.prices||{},pdfjs,runtime,databases})))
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
   url.value=serverDraft?.address??session().serverAddress??''
   key.value=serverDraft?.token??''
   const picker=document.createElement('select')
   picker.id='destinationPicker';picker.setAttribute('aria-label','Saved server')
   picker.add(new Option('Enter a server address',''))
   servers().forEach(s=>picker.add(new Option(s.name+' · '+s.origin,s.origin)))
   if(serverDraft?.picker)picker.value=serverDraft.picker
   serverDraft=null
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
       if(!((data.workflowVersion||0)>=11)&&project.channels?.length||!((data.workflowVersion||0)>=10)&&project.triggers?.length||!((data.workflowVersion||0)>=9)&&project.nodes.some(n=>n.each||n.retries||n.onError)||!((data.workflowVersion||0)>=8)&&project.nodes.some(n=>n.approvals)||!((data.workflowVersion||0)>=7)&&project.nodes.some(n=>n.type==='tool'&&n.value==='MCP tool'&&n.params)||!((data.workflowVersion||0)>=6)&&project.nodes.some(n=>n.type==='action')||!((data.workflowVersion||0)>=5)&&project.nodes.some(n=>n.behavior||n.toolMode||n.bindings||n.limit||n.temperature||n.noMemory||n.noOnline||n.noCloud||n.field||['approval','decision','tool'].includes(n.type))){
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
 select(desktopPublishing()&&!requirements.some(k=>/^STUDIO_MCP_/.test(k))?'desktop':false)
}

async function teamReleases(project){
 dialog('Team releases','<div id="releasePanel"><p>Loading releases…</p></div>')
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
     const busy=add('p','Running…', '',history)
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
   add('p','Chats contain what people typed. Protect downloaded files. In Studio, open Test settings and choose Import chats to turn them into tests.')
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
// both stay editable in Test settings.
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
// The Test tab's Test cases view: run the test questions through the workflow and see each answer. Test settings
// holds the questions, their checks and the limits.
function testCasesPanel(){
 const box=document.createElement('div')
 box.className='section testCases'
 const test=session().lastCheck,current=test&&test.signature===JSON.stringify(graph),cases=workflowDefaults(graph)
 const controls=cases.length
   ? '<p class="hint">'+(cases.length===1?'1 test question':cases.length+' test questions')+' &middot; '+esc(testDisclosure(graph))+'</p>'+
     '<div class="releaseButtons"><button class="outline" id="configureTests">'+icon('Settings2',15)+'Test settings</button><button class="primary" id="runTests">'+icon('Play',15)+'Run tests</button></div>'
   : '<div class="releaseButtons"><button class="primary" id="addHere">'+icon('Plus',15)+'Add case</button><button class="outline" id="suggestHere">'+icon('Sparkles',15)+'Suggest cases</button></div>'
 box.innerHTML=controls+'<p id="testStatus" role="status"'+(current&&test.failed?' class="danger"':'')+'>'+(current?esc(testSummary(test)):'')+'</p><div id="testResults"></div><button hidden id="downloadTests" class="outline">Download results</button>'
 const refresh=()=>{if(box.isConnected)box.replaceWith(testCasesPanel())}
 const status=box.querySelector('#testStatus'),add=box.querySelector('#addHere'),suggest=box.querySelector('#suggestHere')
 if(add)add.onclick=()=>{
   dialog('Add case','<label class="field">Question<textarea id="caseQuestion" rows="3" required></textarea></label><label class="field">Answer contains (optional)<input id="caseExpected"></label>','Save',()=>{
     const question=$('caseQuestion')
     if(!question.value.trim()){question.value='';question.reportValidity();return false}
     checkpoint()
     graph.testCases=[{input:question.value.trim(),match:'Contains',expected:$('caseExpected').value.trim()}]
     save();refresh()
   })
   $('caseQuestion').focus()
 }
 if(suggest)suggest.onclick=async()=>{
   const setup=await box.closest('#testCasesBox')?.setupCheck
   if(!box.isConnected||suggest.disabled)return
   if(setup)return setup()
   if(!testSuggestionModel(graph))return setupModel(null)
   add.disabled=true;suggest.disabled=true;suggest.textContent='Suggesting…';status.className='';status.textContent=''
   try{
     const fresh=await suggestCases(graph)
     if(!box.isConnected)return
     checkpoint();graph.testCases=fresh;save()
     refresh()
   }catch(e){status.className='danger';status.textContent=e.message;add.disabled=false;suggest.disabled=false;suggest.innerHTML=icon('Sparkles',15)+'Suggest cases'}
 }
 if(!cases.length)return box
 const run=box.querySelector('#runTests'),settings=box.querySelector('#configureTests')
 settings.onclick=()=>openHarness(refresh)
 let control
 run.onclick=async()=>{
   if(control)return control.abort()
   const setup=await box.closest('#testCasesBox')?.setupCheck
   if(!box.isConnected||control)return
   if(setup)return setup()
   const stop=control=new AbortController()
   // Leaving the view stops the run.
   const observer=new MutationObserver(()=>{if(!box.isConnected||box.closest('[hidden]'))stop.abort()})
   observer.observe($('panel'),{subtree:true,childList:true})
   run.innerHTML=icon('Square',14)+'Stop';settings.disabled=true;status.className='';status.textContent='Starting…'
   try{
     const result=await runTestBatch({status,results:box.querySelector('#testResults'),downloadButton:box.querySelector('#downloadTests'),signal:stop.signal})
     if(!result){status.textContent='';return}
     status.textContent=testSummary(result);status.classList.toggle('danger',!!result.failed)
   }catch(e){status.textContent=stop.signal.aborted?'Test stopped.':e.message}
   finally{observer.disconnect();control=null;run.innerHTML=icon('Play',15)+'Run tests';settings.disabled=false}
 }
 return box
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
 (agents.length?'<p>'+[ai.length?ai.length+' AI agent'+(ai.length===1?'':'s'):'',agents.filter(n=>n.toolMode==='Autonomous').length?agents.filter(n=>n.toolMode==='Autonomous').length+' working autonomously':'',agents.length-ai.length?agents.length-ai.length+' without AI (rules and tools only)':''].filter(Boolean).join(' · ')+'</p>':'')+
 (knowledge.length?'<p>'+knowledge.length+' knowledge '+(knowledge.length===1?'source':'sources')+' included</p>':'')+
 (knowledge.some(n=>n.sources?.length)?'<p>Connected folders and websites are included as last synced'+(()=>{const times=knowledge.flatMap(n=>n.sources||[]).map(s=>Date.parse(s.synced)||0);const oldest=Math.min(...times);return oldest?' (oldest '+new Date(oldest).toLocaleString()+')':''})()+'. Sync them first for the latest content, and publish again after later syncs.</p>':'')+
 (tools.length?'<p>Tools · '+tools.map(esc).join(', ')+'</p>':'')+
 (project.nodes.some(n=>n.type==='action')?'<p>Actions · '+project.nodes.filter(n=>n.type==='action').map(n=>esc(n.name)+(n.confirm===false?' (sends automatically)':' (asks first)')).join(', ')+'</p>':'')+
 (manual?'<p>Approval happens in the chat. The person using it reviews the draft.</p>':'')+
 launchChecklist(project,test,current)+
 gapNotice(graph.generatedGaps,false)
 return box
}
async function checkLocalRequirements(project,body,active,{action,status,retry,step,localDraft}){
 const reconnect=n=>setupModel(node(n.id),()=>{if(active())deploy(false,localDraft)},{publishing:true})
 const missingKey=project.nodes.find(n=>{
   if(!n.model||!['agent','decision'].includes(n.type))return false
   const p=provider(n.model)
   return providerInfo[p]?.env&&!savedKeys.has(p)&&!envKeys.has(p)
 })
 if(missingKey){
   const p=provider(missingKey.model)
   step('Model setup',missingKey.name+' needs '+providerName(p))
   status.textContent=keys.has(p)?'The '+p+' key is only available in this session. Choose Remember on this computer to publish, or switch to a local model.':'To publish, enter your '+p+' key and choose to remember it on this computer, or switch to a local model.'
   action.textContent='Connect a model'
   action.disabled=false;action.onclick=()=>reconnect(missingKey)
   return false
 }
 const devices=project.nodes.filter(n=>n.model?.startsWith('device:'))
 if(devices.length){
   const res=await fetch('/device',{method:'POST',headers:studioHeaders(),body:JSON.stringify({action:'status'}),signal:AbortSignal.timeout(6000)})
   const data=await res.json()
   if(!active())return false
   if(!res.ok||!Array.isArray(data.models))throw Error('Could not check installed models. Open Models to review this device.')
   const missing=devices.find(n=>!data.models.some(m=>m.id===modelId(n.model)&&m.installed))
   if(missing){
     step(missing.name,modelId(missing.model).split('/').pop()+' is not installed.')
     status.textContent=''
     action.disabled=false;action.textContent='Set up model';action.onclick=()=>reconnect(missing)
     return false
   }
 }
 const modelsUsed=[...new Set(project.nodes.filter(n=>['agent','decision'].includes(n.type)&&n.model).map(n=>modelLabel(n.model)))]
 if(modelsUsed.length)step('Model settings',modelsUsed.join(', '),true)
 // Autonomous agents that run code use Studio's code sandbox.
 const coding=project.nodes.find(n=>n.type==='agent'&&n.toolMode==='Autonomous'&&n.code!==false)
 if(coding){
   const data=await sandboxRequest('status')
   if(!active())return false
   if(!data.code){
     step('Python tools',data.supported===false?'Unavailable on this computer':'Installation needed')
     const choice=document.createElement('div')
     choice.className='skipPython'
     choice.innerHTML='<button class="outline">Continue without Python</button>'
     choice.querySelector('button').onclick=()=>{localDraft.noPython=true;retry()}
     action.before(choice)
     if(data.supported===false){
       status.textContent='This computer cannot run Python tools. Continue without them or use a server.'
       action.disabled=false;action.textContent='Set up a server';action.onclick=()=>$('fresh').click();return false
     }
     status.textContent='Install Python for code and spreadsheets (about 150 MB), or skip it for this release only.'
     action.disabled=false;action.textContent='Install Python tools'
     action.onclick=async()=>{
       choice.querySelector('button').disabled=true
       action.disabled=true;action.textContent='Installing...'
       status.textContent='Downloading and checking the code sandbox. Keep Studio open.'
       try{
         const result=await sandboxRequest('install')
         if(!result.code)throw Error('The sandbox is not ready yet.')
         await retry()
       }catch(e){
         if(!active())return
         choice.querySelector('button').disabled=false
         status.textContent=e.message+' Retry or continue without Python for this release.'
         action.disabled=false;action.textContent='Retry installing'
       }
     }
     return false
   }
   step('Python tools','Installed',true)
 }
 if(usesCode(project)){
   const result=await codeService({action:'status'})
   if(!active())return false
   if(!result.ready){
     status.textContent='This workflow contains a code step. Install its runtimes before publishing.'
     action.disabled=false;action.textContent='Install runtimes from GitHub'
     action.onclick=async()=>{
       action.disabled=true;action.textContent='Installing...'
       try{await codeService({action:'install'});await retry()}
       catch(e){if(active()){status.textContent=e.message;action.disabled=false;action.textContent='Retry installing'}}
     }
     return false
   }
 }
 return true
}
// The share code travels in the link's #fragment, so it is not sent in requests for the page or logged by proxies.
// Plain checks a first-time publisher can act on. Each line says what is fine or what to do next.
function launchChecklist(project,test,current){
 const items=[]
 // An optional step shows as a plain circle: publishing never waits for it.
 const add=(ok,text,optional)=>items.push('<li class="'+(ok?'ok':optional?'optional':'todo')+'">'+icon(ok?'CircleCheck':optional?'Circle':'CircleDot',15)+'<span>'+text+'</span></li>')
 const ai=project.nodes.filter(n=>['agent','decision'].includes(n.type)&&modelFor(n)!==models[0])
 const cloudProviders=[...new Set(ai.map(n=>provider(modelFor(n))).filter(p=>!['On device','Local'].includes(p)))]
 if(!teamSession)for(const p of cloudProviders)add(hasKey(p),hasKey(p)?esc(p)+' key ready on this computer':'Add your '+esc(p)+' key in Models, or set it on the server you deploy to')
 const cases=(graph.testCases||[]).filter(c=>c.input?.trim()).length
 add(cases>0,cases>=5?cases+' test cases':cases?cases+' test question'+(cases===1?'':'s')+' · add more realistic ones under Test cases':'Add test questions under Test cases (optional)',true)
 add(current&&!test.failed&&test.passed>0,!current?'Run the tests on this version (optional)':test.failed?test.failed+' test'+(test.failed===1?'':'s')+' failing: fix them or adjust the expectations':'All graded tests pass',!current)
 if(ai.length)add(graph.budget?.models!=null,graph.budget?.models!=null?'Model calls capped at '+graph.budget.models+' per chat':'Cap model calls per chat under Test cases to control cost')
 const autonomous=project.nodes.filter(n=>n.type==='agent'&&n.toolMode==='Autonomous')
 if(autonomous.length)add(true,(autonomous.some(n=>n.extensions?.web!==false)?'Autonomous agents can search and download from the computer or server they run on':'Built-in web search and downloads are off')+(autonomous.some(n=>n.code!==false)?'; a server package installs their code sandbox as SETUP.md explains':''))
 const shell=project.nodes.filter(n=>n.type==='agent'&&n.toolMode==='Autonomous'&&n.extensions?.shell===true)
 if(shell.length)add(false,'Run commands is on for '+shell.map(n=>esc(n.name)).join(', ')+'. Commands run on the computer or server with its access, and whoever is chatting can allow them. Turn it off in Capabilities, code and limits, or share only with people you trust')
 const automatic=project.nodes.filter(n=>n.type==='action'&&n.confirm===false)
 if(automatic.length)add(false,'Sends without review: '+automatic.map(n=>esc(n.name)).join(', ')+'. Make sure every message is safe to send unread')
 return '<ul class="launchList">'+items.join('')+'</ul>'
}
