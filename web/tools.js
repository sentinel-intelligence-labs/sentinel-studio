// Tool plugins in the editor: My tools, importing tools from MCP servers and tool files, and each tool's settings.
// The engine checks every manifest (createWorkflow.toolManifest). This file shows, stores and places them.
function myTools(){
 if(!Array.isArray(workspace.tools))workspace.tools=[]
 return workspace.tools
}
// Adds checked manifests to My tools. A tool with the same id is replaced, so importing a new version updates it.
function installTools(list){
 const added=list.map(raw=>createWorkflow.toolManifest(raw))
 for(const m of added){
   const i=myTools().findIndex(t=>t.id===m.id)
   if(i>=0)myTools()[i]=m;else myTools().push(m)
 }
 persistProjects()
 return added
}
// Places a copy on the canvas. It connects to the selected agent, like other tools.
function placeTool(m){add('tool',null,null,null,{value:'Plugin',name:m.name,plugin:structuredClone(m)})}
function toolWhere(m){
 if(m.runs.kind==='mcp')return 'MCP server '+m.runs.server
 if(m.runs.kind==='sql')return 'Database '+m.runs.connection
 if(m.runs.kind==='connector')return connectorServices[m.runs.service]?.name||'Account'
 if(m.runs.kind==='http'){try{return 'API · '+new URL(m.runs.url.replace(/\{\{\w+\}\}/g,'x')).host}catch{return 'API'}}
 if(m.runs.kind==='code')return 'Runs in a sandbox on this device'
 if(m.runs.kind==='steps'||m.runs.where==='device')return 'Runs on this device'
 return m.runs.where==='server'?'Runs on the Studio server':'Online service'
}
function toolInputsText(m){
 const names=Object.keys(m.inputs.properties)
 return names.length?names.map(k=>k+(m.inputs.required.includes(k)?'':' (optional)')).join(', '):'No inputs'
}
// The Tools dialog: Studio's tools, My tools and the two ways to bring in existing tools.
function toolSources(){
 return '<div class="toolSources"><button id="apiWizard" class="outline full">Create a tool from OpenAPI</button><button id="importMcp" class="outline full">'+icon('Cable',16)+'Add tools from an MCP server</button>'+
   '<button id="addDatabaseTools" class="outline full">'+icon('Database',16)+'Add database tools</button><button id="addAccountTools" class="outline full">'+icon('UserRound',16)+'Add account tools</button><button id="browseTools" class="outline full">'+icon('Download',16)+'Community tools</button><button id="importToolFile" class="outline full">'+icon('Upload',16)+'Import a tool file</button><input type="file" id="toolFile" accept=".json,application/json" hidden></div>'+
   (myTools().length?'<h3 class="toolHeading">My tools</h3>'+myTools().map((m,i)=>'<button class="choice" data-plugin="'+i+'">'+icon(m.runs.kind==='mcp'?'Cable':m.runs.kind==='sql'?'Database':m.runs.kind==='connector'?'UserRound':'Wrench')+'<span>'+esc(m.name)+'<small>'+esc(toolWhere(m))+(m.effects==='write'?' · can change data':'')+'</small></span></button>').join(''):'')+
   '<h3 class="toolHeading">Studio tools</h3>'
}
function bindToolSources(){
 $('apiWizard').onclick=apiWizard
 $('importMcp').onclick=()=>importMcpTools()
 $('addDatabaseTools').onclick=()=>databaseTools()
 $('addAccountTools').onclick=()=>accountTools()
 $('importToolFile').onclick=()=>$('toolFile').click()
 $('browseTools').onclick=()=>openCatalog('tool')
 $('toolFile').onchange=async e=>{
   const file=e.target.files[0]
   if(!file)return
   try{
     if(file.size>1000000)throw Error('Choose a tool file under 1 MB.')
     let data
     try{data=JSON.parse(await file.text())}catch{throw Error('The file is not valid JSON.')}
     const list=data?.sentinelToolPack===1?data.tools:Array.isArray(data)?data:[data]
     if(!Array.isArray(list)||!list.length||list.length>100)throw Error('A tool file holds 1 to 100 tools.')
     const added=installTools(list)
     $('modal').close()
     toast('Added '+added.map(m=>m.name).join(', ')+' to My tools')
     if(added.length===1)placeTool(added[0])
   }catch(err){toast(err.message)}
 }
 $('modal').querySelectorAll('[data-plugin]').forEach(b=>b.onclick=()=>{$('modal').close();placeTool(myTools()[+b.dataset.plugin])})
}
// The tool factory for MCP: lists a server's tools, turns the chosen ones into manifests and adds them to My tools.
async function importMcpTools(){
 dialog('Add tools from an MCP server','<p>Choose a server, then the tools agents may use. Tools that can change data ask for approval.</p>'+
   '<label class="field">Server<select id="mcpServer" disabled><option>Loading…</option></select></label><div id="mcpToolList" role="status"></div>','Add selected tools',()=>{
   const chosen=[...$('mcpToolList').querySelectorAll('input[data-i]:checked')].map(b=>found[+b.dataset.i].manifest)
   if(!chosen.length){toast('Choose at least one tool');return false}
   const added=installTools(chosen)
   const agent=node(selected)?.type==='agent'
   // Placing a tool selects it, so the agent is selected again before each one is placed and connected.
   const agentId=selected
   if(agent&&$('mcpAttach')?.checked){added.forEach(m=>{selected=agentId;placeTool(m)});show(agentId)}
   toast('Added '+added.length+' tool'+(added.length===1?'':'s')+' to My tools'+(agent&&$('mcpAttach')?.checked?' and connected them':''))
 })
 let found=[]
 const box=$('mcpToolList'),select=$('mcpServer')
 if(graph.offline){box.textContent='Local-only mode is enabled for this project. Turn it off in Permissions to use MCP servers.';select.innerHTML='';return}
 try{
   const {servers}=await requestMcp({servers:true},null,AbortSignal.timeout(10000))
   if(!servers.length){
     select.innerHTML='<option>No MCP servers yet</option>'
     box.innerHTML='<p>'+(diskSession&&!teamSession?'Add an MCP server in Keys & connections first.':'Ask the server administrator to set STUDIO_MCP_SERVER_NAME_URL or _COMMAND for each server.')+'</p>'+(diskSession&&!teamSession?'<button class="outline" id="mcpConnect">Open Keys & connections</button>':'')
     if($('mcpConnect'))$('mcpConnect').onclick=()=>connections(null,'mcp')
     return
   }
   select.innerHTML=servers.map(s=>'<option>'+esc(s)+'</option>').join('')
   select.disabled=false
 }catch(e){box.textContent=e.message;return}
 async function load(){
   const server=select.value
   box.textContent='Asking '+server+' for its tools… A program’s first start can take a minute while it downloads.'
   try{
     const listed=await requestMcp({server,list:true},null,AbortSignal.timeout(150000))
     if(select.value!==server)return
     found=listed.tools.map(t=>{try{return {t,manifest:createWorkflow.fromMcp(listed.server,t)}}catch(e){return {t,error:e.message.replace(/^.*? · /,'')}}})
     const have=new Set(myTools().map(m=>m.id))
     const agent=node(selected)?.type==='agent'?node(selected):null
     box.innerHTML='<p>'+esc(listed.host)+' · '+found.length+' tool'+(found.length===1?'':'s')+'</p>'+(found.length?found.map((f,i)=>f.manifest?
       '<label class="check toolPick"><input type="checkbox" data-i="'+i+'"><span><b>'+esc(f.manifest.name)+'</b>'+(have.has(f.manifest.id)?' · in My tools':'')+'<br><small>'+esc(f.manifest.description.slice(0,200))+'</small><br><small>'+(f.manifest.effects==='write'?'Can change data':'Reads data')+' · '+esc(toolInputsText(f.manifest))+'</small></span></label>':
       '<p class="toolPick muted"><b>'+esc(f.t.name)+'</b><br><small>Not supported · '+esc(f.error)+'</small></p>').join(''):'<p>This server lists no tools.</p>')+
       (agent?'<label class="check"><input type="checkbox" id="mcpAttach" checked> Connect the chosen tools to '+esc(agent.name)+'</label>':'')
   }catch(e){if(select.value===server)box.textContent=e.message}
 }
 select.onchange=load
 load()
}
// Tools for a database in Keys & connections: Tables lists tables and columns, Query runs one read-only statement, and
// Change data runs statements that change rows, each run approved by a person. Agents write the SQL themselves.
function databaseManifests(name,engine,{tables=true,query=true,change=false}={}){
 const id=name.toLowerCase().replace(/_/g,'-'),label=name.replace(/_/g,' ')
 const dialect={postgres:'PostgreSQL',mysql:'MySQL or MariaDB',sqlserver:'SQL Server (T-SQL)',sqlite:'SQLite'}[engine]
 const sql={type:'string',description:'One SQL statement'+(dialect?' in '+dialect+' syntax':'')}
 return [
   tables&&{sentinelTool:1,id:'db.'+id+'.tables',name:label+' tables',description:'Lists the tables and columns of the '+label+' database'+(dialect?' ('+dialect+')':'')+'. Use it before writing SQL for '+label+' query.',
     inputs:{type:'object',properties:{table:{type:'string',description:'Optional. Part of a table name, to show only matching tables. Leave empty to list every table.'}}},effects:'read',runs:{kind:'sql',connection:name,schema:true}},
   query&&{sentinelTool:1,id:'db.'+id+'.query',name:label+' query',description:'Runs one read-only SQL query on the '+label+' database'+(dialect?' ('+dialect+')':'')+' and returns up to 200 rows. Check the columns with '+label+' tables first. Prefer aggregates and filters to reading whole tables.',
     inputs:{type:'object',properties:{sql},required:['sql']},effects:'read',runs:{kind:'sql',connection:name}},
   change&&{sentinelTool:1,id:'db.'+id+'.change',name:label+' change',description:'Runs one SQL statement that changes data in the '+label+' database'+(dialect?' ('+dialect+')':'')+', such as INSERT, UPDATE or DELETE. Each statement waits for the agent\'s Approvals setting before it runs.',
     inputs:{type:'object',properties:{sql},required:['sql']},effects:'write',runs:{kind:'sql',connection:name}}
 ].filter(Boolean)
}
async function databaseTools(){
 dialog('Add database tools','<p>Agents look up the tables, then write their own SQL. Queries only read, in a read-only transaction, and return up to 200 rows.</p>'+
   '<label class="field">Database<select id="dbPick" disabled><option>Loading…</option></select></label><div id="dbToolChoice"></div>','Add tools',()=>{
     const d=found.find(x=>x.name===$('dbPick').value)
     if(!d)return false
     const chosen=databaseManifests(d.name,d.engine,{tables:$('dbTables').checked,query:$('dbQuery').checked,change:!!$('dbChange')?.checked})
     if(!chosen.length){toast('Choose at least one tool');return false}
     const added=installTools(chosen)
     const agentId=node(selected)?.type==='agent'?selected:null
     if(agentId&&$('dbAttach')?.checked){added.forEach(m=>{selected=agentId;placeTool(m)});show(agentId)}
     toast('Added '+added.map(m=>m.name).join(', ')+' to My tools'+(agentId&&$('dbAttach')?.checked?' and connected them':''))
   })
 let found=[]
 const box=$('dbToolChoice'),select=$('dbPick')
 if(graph.offline){box.textContent='Local-only mode is enabled for this project. Turn it off in Permissions to use databases.';select.innerHTML='';return}
 try{
   const response=await fetch('/database',{method:'POST',headers:studioHeaders(),body:'{"list":true}',signal:AbortSignal.timeout(10000)})
   const data=await response.json().catch(()=>({error:'Start the latest Studio server and reload.'}))
   if(!response.ok)throw Error(data.error)
   found=data.databases
 }catch(e){box.textContent=e.message;return}
 if(!found.length){
   select.innerHTML='<option>No databases yet</option>'
   box.innerHTML='<p>'+(diskSession&&!teamSession?'Add a database in Keys & connections first.':'Ask the server administrator to set STUDIO_DB_NAME_URL for each database.')+'</p>'+(diskSession&&!teamSession?'<button class="outline" id="dbConnect">Open Keys & connections</button>':'')
   if($('dbConnect'))$('dbConnect').onclick=()=>connections(null,'databases')
   return
 }
 select.innerHTML=found.map(d=>'<option>'+esc(d.name)+'</option>').join('')
 select.disabled=false
 const agent=node(selected)?.type==='agent'?node(selected):null
 function choices(){
   const d=found.find(x=>x.name===select.value)
   const label=d.name.replace(/_/g,' ')
   box.innerHTML='<label class="check toolPick"><input type="checkbox" id="dbTables" checked><span><b>'+esc(label)+' tables</b><br><small>Lists tables and columns · reads data</small></span></label>'+
     '<label class="check toolPick"><input type="checkbox" id="dbQuery" checked><span><b>'+esc(label)+' query</b><br><small>Runs one read-only SQL query · reads data</small></span></label>'+
     (d.write?'<label class="check toolPick"><input type="checkbox" id="dbChange"><span><b>'+esc(label)+' change</b><br><small>Runs INSERT, UPDATE or DELETE · can change data, so it waits for the agent\'s Approvals setting</small></span></label>':'<p class="hint">'+esc(label)+' is read-only for agents. Allow changes in Keys & connections to add a tool that changes data.</p>')+
     (agent?'<label class="check"><input type="checkbox" id="dbAttach" checked> Connect the chosen tools to '+esc(agent.name)+'</label>':'')
 }
 select.onchange=choices
 choices()
}
// Databases in Keys & connections (desktop). The connection string is kept with the encrypted keys; the page sees names.
async function databaseConnections(){
 const status=$('dbStatus')
 const engines={postgres:'PostgreSQL',mysql:'MySQL or MariaDB',sqlserver:'SQL Server',sqlite:'SQLite'}
 async function call(body){
   const response=await fetch('/connections',{method:'POST',headers:studioHeaders(),body:JSON.stringify(body)})
   const data=await response.json().catch(()=>({error:'Start the latest Studio server and reload.'}))
   if(!response.ok)throw Error(data.error)
   return data
 }
 // Lists the tables, which proves the address, the password and the driver.
 async function test(name){
   status.textContent='Connecting to '+name+'… The first connection can take a minute while Studio downloads the driver.'
   try{
     const r=await requestDatabase({connection:name,schema:true},{},AbortSignal.timeout(150000))
     status.textContent='Connected to '+name+' · '+r.data.tables.length+' table'+(r.data.tables.length===1?'':'s')+'. Choose Add database tools to let agents use it.'
   }catch(e){status.textContent=e.name==='TimeoutError'?name+' did not answer in time.':e.message}
 }
 function render(data){
   if(!$('dbList'))return
   $('dbList').replaceChildren(...(data.databases||[]).map(d=>{
     const row=document.createElement('div')
     row.className='resourceLine'
     row.innerHTML='<b>'+esc(d.name)+'<br><small>'+esc(engines[d.engine]||d.engine)+' · '+(d.write?'changes allowed with approval':'read-only')+'</small></b><button class="outline" data-do="test">Test</button><button class="outline" data-do="write">'+(d.write?'Read-only':'Allow changes')+'</button><button class="outline" data-do="remove">Remove</button>'
     row.querySelector('[data-do=test]').onclick=()=>test(d.name)
     row.querySelector('[data-do=write]').onclick=()=>call({action:'db-save',name:d.name,write:!d.write}).then(x=>{render(x);status.textContent=d.name+(d.write?' is read-only for agents.':' allows changes; each one waits for approval.')},e=>status.textContent=e.message)
     row.querySelector('[data-do=remove]').onclick=()=>call({action:'db-forget',name:d.name}).then(x=>{render(x);status.textContent='Removed '+d.name+'.'},e=>status.textContent=e.message)
     return row
   }))
   if(data.serverDatabases?.length)status.textContent='Also set by the server environment: '+data.serverDatabases.join(', ')
 }
 try{render(await call({action:'list'}))}catch(e){status.textContent=e.message;return}
 if(!$('saveDb'))return
 $('saveDb').onclick=async()=>{
   const name=$('dbName').value.trim().toUpperCase()
   try{
     status.textContent='Saving…'
     render(await call({action:'db-save',name,url:$('dbUrl').value.trim(),write:$('dbWrite').checked}))
     $('dbName').value=$('dbUrl').value='';$('dbWrite').checked=false
     await test(name)
   }catch(e){status.textContent=e.message}
 }
}
// MCP servers in Keys & connections (desktop). Addresses are kept with the other connections, tokens with the keys.
async function mcpConnections(){
 const status=$('mcpStatus')
 async function call(body){
   const response=await fetch('/connections',{method:'POST',headers:studioHeaders(),body:JSON.stringify(body)})
   const data=await response.json().catch(()=>({error:'Start the latest Studio server and reload.'}))
   if(!response.ok)throw Error(data.error)
   return data
 }
 function render(data){
   if(!$('mcpList'))return
   $('mcpList').replaceChildren(...(data.mcp||[]).map(s=>{
     const row=document.createElement('div')
     row.className='resourceLine'
     row.innerHTML='<b>'+esc(s.name)+'<br><small>'+(s.command?'Program: '+esc(s.command)+(s.env?' · variables saved':''):esc(s.url)+(s.token?' · token saved':''))+'</small></b><button class="outline">Remove</button>'
     row.querySelector('button').onclick=()=>call({action:'mcp-forget',name:s.name}).then(d=>{render(d);status.textContent='Removed '+s.name+'.'},e=>status.textContent=e.message)
     return row
   }))
   if(data.serverMcp?.length)status.textContent='Also set by the server environment: '+data.serverMcp.join(', ')
 }
 try{render(await call({action:'list'}))}catch(e){status.textContent=e.message;return}
 // The list arrives after a moment; by then the person may have left this view.
 if(!$('saveMcp'))return
 $('mcpKind').onchange=()=>{const program=$('mcpKind').value==='command';$('mcpUrlFields').hidden=program;$('mcpCommandFields').hidden=!program}
 $('saveMcp').onclick=async()=>{
   const program=$('mcpKind').value==='command'
   try{
     status.textContent='Saving…'
     render(await call(program?{action:'mcp-save',name:$('mcpName').value.trim(),command:$('mcpCommand').value.trim(),env:$('mcpEnv').value}:{action:'mcp-save',name:$('mcpName').value.trim(),url:$('mcpUrl').value.trim(),token:$('mcpToken').value.trim()}))
     status.textContent='Saved '+$('mcpName').value.trim().toUpperCase()+'. Choose Import tools to pick its tools.'
     $('mcpName').value=$('mcpUrl').value=$('mcpToken').value=$('mcpCommand').value=$('mcpEnv').value=''
   }catch(e){status.textContent=e.message}
 }
}
// Settings for a placed tool plugin: what it does, where it runs, Try and Export.
function pluginFields(n){
 let m
 try{m=createWorkflow.toolManifest(n.plugin)}catch(e){return '<p class="danger">'+esc(e.message)+'</p><p>Import the tool again or remove this block.</p>'}
 const props=Object.entries(m.inputs.properties)
 return '<div id="pluginSettings"><p><b>'+esc(m.name)+'</b> · version '+esc(m.version)+'<br><small>'+esc(toolWhere(m))+' · '+(m.effects==='write'?'can change data, so it waits for the agent\'s Approvals setting':'reads data')+'</small></p>'+
   '<p>'+esc(m.summary||m.description)+'</p>'+
   (m.summary?'<p class="hint">Agents see: '+esc(m.description)+'</p>':'')+
   '<details><summary>Try this tool</summary><p class="hint">Runs the tool once with these inputs. '+(['steps','code'].includes(m.runs.kind)?'Nothing leaves this computer.':'The inputs are sent to '+esc(toolWhere(m))+'.')+'</p>'+
   (props.length?props.map(([k,p])=>'<label class="field">'+esc(k)+(m.inputs.required.includes(k)?'':' · optional')+(p.description?' · '+esc(p.description):'')+
     (p.enum?'<select data-try="'+esc(k)+'"><option value=""></option>'+p.enum.map(v=>'<option>'+esc(v)+'</option>').join('')+'</select>':'<input data-try="'+esc(k)+'" placeholder="'+esc(p.type==='array'?'Values separated by commas':p.type==='boolean'?'yes or no':p.type)+'">')+'</label>').join(''):'<p>This tool takes no inputs.</p>')+
   '<button class="outline" id="tryTool">Run</button><pre id="tryResult" class="tryResult" role="status"></pre></details>'+
   '<button class="outline full" id="exportTool">Export tool file</button>'+
   (myTools().some(t=>t.id===m.id)?'':'<button class="outline full" id="keepTool">Add to My tools</button>')+'</div>'
}
function pluginSettings(n){
 const m=n.plugin
 $('exportTool').onclick=()=>download(m.id+'.sentinel-tool.json',JSON.stringify(m,null,2))
 if($('keepTool'))$('keepTool').onclick=()=>{try{installTools([m]);toast('Added '+m.name+' to My tools');show(n.id)}catch(e){toast(e.message)}}
 $('tryTool').onclick=async()=>{
   const out=$('tryResult'),button=$('tryTool')
   const values=Object.fromEntries([...$('pluginSettings').querySelectorAll('[data-try]')].map(el=>[el.dataset.try,el.value]))
   button.disabled=true;out.textContent='Running…'
   try{
     const result=await createWorkflow(graph).tryTool(n,{args:values},{signal:AbortSignal.timeout(m.runs.kind==='sql'?150000:35000),mcp:requestMcp,http:requestHttp,database:requestDatabase,connector:requestConnector,script:runScript})
     out.textContent=result.answer||'(no text)'
   }catch(e){out.textContent=e.name==='TimeoutError'?'The tool did not answer in time.':e.message}
   finally{button.disabled=false}
 }
}
// A placed tool's subtitle on the canvas.
function pluginLabel(n){
 try{const m=createWorkflow.toolManifest(n.plugin);return toolWhere(m)+(m.effects==='write'?' · can change data':'')}
 catch{return 'Check this tool'}
}

// A general assistant is an ordinary editable workflow. Only the selected
// capabilities become connected nodes. Use the engine's catalog for labels.
function assistantCapabilities(){
 return createWorkflow({nodes:[],edges:[]}).firstPartyTools().filter(m=>!['Case check','Table lookup'].includes(m.name))
}
const autonomousInstructions='Complete the user\'s request. Answer directly when that is enough. For tasks that need data, calculations or files, work step by step with your tools, check the results, and share the files you create. Ask for missing information instead of guessing.'
const autonomousSample='Download the daily closing prices of Apple and Microsoft for the last month, calculate their correlation and make an Excel file with a chart.'
function assistantFlow(model,names){
 const agent=make('agent',280,200,{
   name:'Assistant',role:'General assistant',model,toolMode:'Automatic',allowDirect:true,calls:'6',
   instructions:'Help with the user request. Answer directly when no tool is necessary. Use relevant tools for calculations, lookups and current information. For tasks with multiple parts, use previous results as needed. Ask for missing information instead of guessing. Answer concisely, preserve the user constraints and cite sources for external facts. If a tool fails, explain what could not be verified.'
 })
 const input=make('input',0,220,{name:'Chat input',value:'Ask anything'})
 const output=make('output',570,220,{name:'Chat output',value:'Assistant response'})
 const memory=make('memory',280,35,{name:'Conversation memory',value:'Whole conversation'})
 const g={name:'General assistant',nodes:[input,agent,output,memory],edges:[[input.id,agent.id],[agent.id,output.id],[memory.id,agent.id]],sample:'What is 18% of 250?'}
 attachCapabilities(g,agent,names)
 return g
}
function attachCapabilities(g,agent,names){
 let i=0
 for(const name of names){
   const t=make('tool',0,0,typeof name==='string'?{value:name,name}:{name:name.name,plugin:structuredClone(name),value:'Plugin'})
   delete t.table
   do{
     t.x=agent.x+((i%3)-1)*256
     t.y=agent.y+220+Math.floor(i++/3)*155
   }while(g.nodes.some(n=>Math.abs(n.x-t.x)<240&&Math.abs(n.y-t.y)<148))
   g.nodes.push(t);g.edges.push([t.id,agent.id])
 }
}
async function chooseCapabilities(agent){
 const existing=agent?attached(agent.id).filter(m=>m.type==='tool'):[]
 const preferred=agent?modelFor(agent):await everydayModel()
 if(busy)return
 const model=preferred===models[0]?(teamSession?'gpt-4.1-mini':preferredDeviceModel()):preferred
 const recommended=['Calculator','Date and time','Weather','Currency','Web research','Table','Read web page']
 const allowed=assistantCapabilities().filter(m=>!existing.some(t=>t.value===m.name))
 const restricted=agent&&(graph.offline||agent.noOnline)
 const list=online=>allowed.filter(m=>(m.runs.where!=='device')===online).map(m=>
   '<label><input type="checkbox" name="capability" value="'+esc(m.name)+'" '+(recommended.includes(m.name)?'checked':'')+'><span>'+esc(m.name)+'<small>'+esc(m.description)+'</small></span></label>').join('')
 const local=list(false),online=restricted?'':list(true)
 const installed=myTools().filter(m=>m.effects==='read'&&(!restricted||['steps','code'].includes(m.runs.kind))&&!existing.some(t=>t.plugin?.id===m.id))
 const choice='<div id="capabilities"><p>'+esc(modelLabel(model))+' &middot; The model can answer directly, choose a tool or combine several results.</p>'+
   (!agent?'<label class="check autonomy"><input type="checkbox" id="startAutonomous" checked><span><b>Work autonomously</b><small>The assistant plans, searches the web, downloads data, writes and runs code in a sandbox and creates files such as Excel reports. It finds Studio\'s tools by itself when it needs them, and each step appears on the canvas as it works. Works best with Claude, Gemini or another strong model.</small></span></label>':'')+
   (!agent?extensionFields({specialists:3}):'')+
   '<div id="toolChoices">'+(agent?'<p>Keep the current connections and add selected tools. This sets tool selection to Automatic.</p>':'<p>Start with the suggested tools or adjust them below. The assistant remembers four turns in this chat.</p>')+
   (local?'<h3>Offline tools</h3>'+local:'')+
   (online?'<h3>Tools that can use the internet</h3><p>Online tools may share inputs with external services. Studio asks before online use.</p>'+online:'')+
   (installed.length?'<h3>My tools</h3>'+installed.map((m,i)=>'<label><input type="checkbox" data-installed="'+i+'"><span>'+esc(m.name)+'<small>'+esc(toolWhere(m))+' &middot; '+esc(m.description)+'</small></span></label>').join(''):'')+
   '<p role="alert" class="danger" id="capError"></p>'+
   (restricted?'<p>Online tools are blocked by your current permissions.</p>':'')+
   '<p>Change connections on the canvas. Add your own tools from the Tools menu.</p></div></div>'
 dialog(agent?'Automatic tool selection':'General assistant',choice,agent?'Apply':'Create assistant',()=>{
   const autonomous=!!$('startAutonomous')?.checked
   const names=autonomous?[]:Array.from($('capabilities').querySelectorAll('input[name=capability]:checked,input[data-installed]:checked'),b=>b.hasAttribute('data-installed')?installed[+b.dataset.installed]:b.value)
   if(names.length+existing.length>16){$('capError').textContent='Choose at most 16 tools including existing connections.';return false}
   if(agent){
     checkpoint()
     attachCapabilities(graph,agent,names)
     agent.toolMode='Automatic';agent.allowDirect=true
     show(agent.id);fit()
   }else{
     const g=assistantFlow(model,names)
     if(!names.includes('Calculator'))g.sample='What can you help me with?'
     if(autonomous){
       const a=g.nodes.find(n=>n.type==='agent')
       const ext=readExtensions()
       if(!ext)return false
       Object.assign(a,{extensions:ext,toolMode:'Autonomous',instructions:autonomousInstructions})
       g.sample=autonomousSample
     }
     newProject(g)
     run()
     if($('query'))$('query').value=g.sample
   }
 })
 if(!agent)bindExtensions()
}

// Shared by the starter and the settings for existing autonomous agents.
function extensionFields(ext={}){
 const packages=ext.packages||''
 return '<section class="extensions" id="extensions">'+
   '<label class="check"><input id="delegateTasks" type="checkbox" '+(+ext.specialists?'checked':'')+'><span><b>Delegate subtasks</b><small>For tasks with separate parts, such as several companies to research: temporary specialists work on them at the same time, sharing the model and call limits, each with its own files.</small></span></label>'+
   '<label class="check"><input id="useWeb" type="checkbox" '+(ext.web===false?'':'checked')+'><span><b>Search the web and open pages</b><small>Turn off for agents that work only on the files and documents they are given.</small></span></label>'+
   '<label class="check"><input id="useShell" type="checkbox" '+(ext.shell===true?'checked':'')+'><span><b>Run PowerShell and Bash commands</b><small>On the computer or server the agent runs on, with its access, in the task\'s folder. Each command waits for the agent\'s Approvals setting, in tests and once deployed: whoever is chatting allows it, a reviewer model allows clear requests, or it runs with Full access. Runs started by a schedule, a webhook or another app run commands only with Approve for me or Full access.</small></span></label>'+
   '<label class="check"><input id="useBrowser" type="checkbox" '+(ext.browser===true?'checked':'')+'><span><b>Use a web browser</b><small>Chrome or Edge on the computer or server the agent runs on, with a profile of its own, never yours. It opens pages, clicks and fills in forms. Each step that submits a form or buys, sends or deletes something waits for the agent\'s Approvals setting, in tests and once deployed. Pages on that computer or its network are blocked.</small></span></label>'+
   '<label class="check"><input id="useComputer" type="checkbox" '+(ext.computer===true?'checked':'')+'><span><b>Use this computer</b><small>The screen, mouse and keyboard of the computer the agent runs on, for desktop programs other tools cannot reach. Needs a model that sees images and a desktop session. The first step of each task waits for whoever is chatting to allow it, even with Approve for me; moving the mouse takes over.</small></span></label>'+
   '<details><summary>Specialist limits, Python packages and skills</summary>'+
   '<label class="field">Maximum specialists per task<input id="specialistLimit" type="number" min="1" max="8" value="'+esc(String(ext.specialists||3))+'"></label>'+
   '<label class="check"><input type="checkbox" id="nestedTasks" '+(+ext.depth===2?'checked':'')+'>Allow specialists to delegate one level further</label>'+
   '<label class="field">Temporary Python packages<select id="wheelMode"><option value="">Built-in only</option><option value="list" '+(packages&&packages!=='*'?'selected':'')+'>Only packages I list</option><option value="any" '+(packages==='*'?'selected':'')+'>Any compatible PyPI wheel</option></select></label>'+
   '<label class="field" id="packageNames">Allowed packages<textarea id="allowedWheels" rows="2" maxlength="1500" placeholder="humanize==4.12.3, tabulate">'+esc(packages==='*'?'':packages)+'</textarea></label>'+
   '<p>Pure Python packages from PyPI, installed in the sandbox.</p>'+
   '<label class="field">Trusted skills and registries (optional)<textarea id="skillUrls" rows="3" maxlength="5000" placeholder="Name | https://example.org/SKILL.md&#10;Team skills | https://github.com/org/skills">'+esc(ext.sources||'')+'</textarea></label>'+
   '<p>One HTTPS address per line: a SKILL.md file, a GitHub folder of skills or a JSON index.</p>'+
   '<label class="check"><input type="checkbox" id="fetchGithub" '+(ext.github?'checked':'')+'>Also allow public SKILL.md files found on GitHub</label>'+
   '<p>External instructions may be unreliable. Linked scripts are not installed. Review skills before saving them.</p></details>'+
   '<p role="alert" id="extensionIssue" class="danger"></p></section>'
}
function bindExtensions(){
 const update=()=>{
   $('extensions').hidden=!!$('startAutonomous')&&!$('startAutonomous').checked
   if($('toolChoices'))$('toolChoices').hidden=!!$('startAutonomous')?.checked
   $('packageNames').hidden=$('wheelMode').value!=='list'
   $('specialistLimit').disabled=$('nestedTasks').disabled=!$('delegateTasks').checked
 }
 for(const key of ['delegateTasks','wheelMode','startAutonomous'])if($(key))$(key).onchange=update
 update()
}
function readExtensions(){
 const fail=message=>{$('extensionIssue').textContent=message;$('extensions').querySelector('details').open=true;return null}
 const specialists=$('delegateTasks').checked?Number($('specialistLimit').value):0
 if($('delegateTasks').checked&&(!Number.isInteger(specialists)||specialists<1||specialists>8))return fail('Select 1 to 8 specialists.')
 const mode=$('wheelMode').value
 const packages=mode==='list'?$('allowedWheels').value.trim():mode==='any'?'*':''
 if(mode==='list'){
   const entries=packages.split(/[\s,]+/).filter(Boolean)
   if(!entries.length||entries.length>32||entries.some(p=>!/^[a-z0-9][a-z0-9_.-]{0,69}(?:==[a-z0-9][a-z0-9.+_-]{0,49})?$/i.test(p)))return fail('List up to 32 package names, optionally with ==version.')
 }
 const sources=$('skillUrls').value.trim()
 const lines=sources.split(/\r?\n/).filter(v=>v.trim())
 if(lines.length>20)return fail('Use up to 20 skill files.')
 for(const line of lines){
   try{
     const url=new URL(line.split('|').at(-1).trim())
     if(url.protocol!=='https:'||url.username||url.password||url.search||url.hash)throw Error()
   }catch{return fail('Use a direct public HTTPS link without credentials, parameters or fragments.')}
 }
 return {specialists,depth:$('nestedTasks').checked?2:1,packages,sources,github:$('fetchGithub').checked,...($('useWeb').checked?{}:{web:false}),...($('useShell').checked?{shell:true}:{}),...($('useBrowser').checked?{browser:true}:{}),...($('useComputer').checked?{computer:true}:{})}
}
function extensionDialog(n){
 dialog('Autonomous capabilities',extensionFields(n.extensions),'Save capabilities',()=>{
   const ext=readExtensions()
   if(!ext)return false
   checkpoint();n.extensions=ext;show(n.id)
 })
 bindExtensions()
}
