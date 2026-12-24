// MCP servers that run as a program on the server (the stdio transport), such as
// `npx -y @modelcontextprotocol/server-filesystem /data` or `uvx mcp-server-git`. Node only.
// The program comes from server settings (STUDIO_MCP_SERVER_NAME_COMMAND), never from a project or a model. It
// starts on first use and keeps running for later calls; it stops after ten idle minutes or when Studio exits.
// It gets a minimal environment, the variables in STUDIO_MCP_SERVER_NAME_ENV, and not Studio's own keys.
const mcpProcesses=new Map()
let mcpExitHook=false,mcpPrepare=null
// The host can get a program ready before it starts, such as Studio downloading npm for npx (see backend/npm.js).
function setMcpPrepare(fn){mcpPrepare=fn}
// A command line split into the program and its arguments. Quotes group words; nothing runs through a shell.
function mcpCommandLine(text){
 const args=[]
 let current='',quote='',started=false
 for(const ch of String(text||'').trim()){
   if(quote){if(ch===quote)quote='';else current+=ch}
   else if(ch==='"'||ch==="'"){quote=ch;started=true}
   else if(/\s/.test(ch)){if(started||current){args.push(current);current='';started=false}}
   else current+=ch
 }
 if(quote)throw Error('Close the quote in the MCP server command.')
 if(current||started)args.push(current)
 if(!args.length||args.length>60||args.some(a=>a.length>2000))throw Error('Enter the program and its arguments, such as npx -y @modelcontextprotocol/server-filesystem /data.')
 return args
}
// Variables for the program, as KEY=value lines (or separated by ;), or as a JSON object.
function mcpEnvironment(text){
 const raw=String(text||'').trim()
 if(!raw)return {}
 let entries
 if(raw.startsWith('{')){
   let value
   try{value=JSON.parse(raw)}catch{throw Error('Write the MCP server variables as KEY=value lines or as a JSON object.')}
   entries=Object.entries(value||{}).map(([k,v])=>[k,String(v)])
 }else entries=raw.split(/\r?\n|;(?=\s*[A-Za-z_][A-Za-z0-9_]*=)/).map(s=>s.trim()).filter(Boolean).map(s=>{const i=s.indexOf('=');return i>0?[s.slice(0,i).trim(),s.slice(i+1)]:[s,null]})
 const out={}
 for(const [k,v] of entries){
   if(!/^[A-Za-z_][A-Za-z0-9_]{0,99}$/.test(k)||v===null)throw Error('Write the MCP server variables as KEY=value, one per line.')
   if(/^(PATH|NODE_OPTIONS)$/i.test(k))throw Error(k+' is set by Studio for MCP servers.')
   out[k]=v
 }
 if(Object.keys(out).length>50)throw Error('An MCP server can have up to 50 variables.')
 return out
}
// The program to start. node, npm and npx use the Node that runs Studio, so they work where Node is not installed.
function mcpLaunch(args){
 const fs=require('node:fs'),path=require('node:path')
 const node=process.execPath,dir=path.dirname(node)
 const [program,...rest]=args
 if(/^node(\.exe)?$/i.test(program))return {file:node,args:rest}
 const tool=program.toLowerCase().replace(/\.(cmd|exe)$/,'')
 if(tool==='npx'||tool==='npm'){
   for(const base of [path.join(dir,'node_modules','npm','bin'),path.join(dir,'..','lib','node_modules','npm','bin'),process.env.STUDIO_NPM_DIR].filter(Boolean)){
     const cli=path.join(base,tool+'-cli.js')
     if(fs.existsSync(cli))return {file:node,args:[cli,...rest]}
   }
 }
 // Anything else is looked up on the PATH, with Windows' program extensions.
 if(path.isAbsolute(program)||/[\\/]/.test(program))return {file:program,args:rest,shell:/\.(cmd|bat)$/i.test(program)}
 const exts=process.platform==='win32'?(process.env.PATHEXT||'.COM;.EXE;.BAT;.CMD').split(';').filter(Boolean):['']
 for(const folder of (process.env.PATH||'').split(path.delimiter).filter(Boolean)){
   for(const ext of /\.[a-z0-9]+$/i.test(program)&&process.platform==='win32'?['']:exts){
     const file=path.join(folder,program+ext)
     try{if(fs.statSync(file).isFile())return {file,args:rest,shell:/\.(cmd|bat)$/i.test(file)}}catch{}
   }
 }
 throw Error('The MCP server program '+program+' was not found. Install it, or write its full path in the command.')
}
// The environment the program sees: what programs need to run (paths, the temp and profile folders, locale), not
// the keys and settings Studio was started with.
function mcpBaseEnvironment(){
 const path=require('node:path')
 const keep=/^(SYSTEMROOT|WINDIR|COMSPEC|PATHEXT|TEMP|TMP|TMPDIR|HOME|USERPROFILE|USERNAME|USER|LOGNAME|SHELL|APPDATA|LOCALAPPDATA|PROGRAMDATA|PROGRAMFILES|PROGRAMFILES\(X86\)|COMMONPROGRAMFILES|SYSTEMDRIVE|HOMEDRIVE|HOMEPATH|LANG|LC_ALL|LC_CTYPE|TZ|XDG_[A-Z_]+|NUMBER_OF_PROCESSORS|PROCESSOR_ARCHITECTURE|OS|HTTPS?_PROXY|NO_PROXY|NPM_CONFIG_CACHE|NPM_CONFIG_REGISTRY|UV_CACHE_DIR|SSL_CERT_FILE|NODE_EXTRA_CA_CERTS)$/i
 const out={}
 for(const [k,v] of Object.entries(process.env))if(keep.test(k))out[k]=v
 // Studio's Node goes first on the PATH, so programs that start node themselves find it.
 out.PATH=[path.dirname(process.execPath),process.env.PATH||process.env.Path||''].filter(Boolean).join(path.delimiter)
 return out
}
// Stops a program and anything it started. On Windows a .cmd program runs inside cmd.exe, so the whole tree goes.
function mcpStop(child){
 if(!child||child.exitCode!==null||child.killed&&child.signalCode)return
 if(process.platform==='win32'&&child.pid){
   try{require('node:child_process').spawnSync('taskkill',['/pid',String(child.pid),'/T','/F'],{stdio:'ignore',windowsHide:true,timeout:5000})}catch{}
 }
 try{child.kill()}catch{}
}
function mcpStopAll(){for(const c of mcpProcesses.values())c.stop();mcpProcesses.clear()}
// One running server. request() sends a JSON-RPC request over stdin and waits for the reply with the same id.
function mcpStdioConnection(key,command,variables){
 const {spawn}=require('node:child_process')
 const launch=mcpLaunch(mcpCommandLine(command))
 const quote=a=>/^[\w./:=@\\-]+$/.test(a)?a:'"'+String(a).replace(/"/g,'""')+'"'
 const child=launch.shell
   ?spawn([launch.file,...launch.args].map(quote).join(' '),{shell:true,stdio:['pipe','pipe','pipe'],env:{...mcpBaseEnvironment(),...variables},windowsHide:true})
   :spawn(launch.file,launch.args,{stdio:['pipe','pipe','pipe'],env:{...mcpBaseEnvironment(),...variables},windowsHide:true})
 const pending=new Map()
 let id=0,buffer='',stderr='',closed=null,idle
 const fail=error=>{for(const p of pending.values())p.reject(error);pending.clear()}
 child.on('error',e=>{closed=Error('The MCP server program could not start: '+e.message);fail(closed);mcpProcesses.delete(key)})
 child.on('exit',code=>{
   const detail=stderr.trim().split(/\r?\n/).slice(-3).join(' ').slice(0,400)
   closed=closed||Error('The MCP server program stopped'+(code!==null?' (exit code '+code+')':'')+(detail?': '+detail:'.'))
   fail(closed);mcpProcesses.delete(key);clearTimeout(idle)
 })
 child.stderr.setEncoding('utf8')
 child.stderr.on('data',d=>{stderr=(stderr+d).slice(-4000)})
 child.stdout.setEncoding('utf8')
 child.stdout.on('data',chunk=>{
   buffer+=chunk
   if(buffer.length>4e6){closed=Error('MCP response too large.');fail(closed);connection.stop();return}
   let i
   while((i=buffer.indexOf('\n'))>=0){
     const line=buffer.slice(0,i).trim();buffer=buffer.slice(i+1)
     if(!line)continue
     let message
     try{message=JSON.parse(line)}catch{continue}
     // Requests from the server (such as ping or roots/list) get an empty answer; Studio offers no client features.
     if(message.method&&message.id!==undefined){write({jsonrpc:'2.0',id:message.id,...(message.method==='ping'?{result:{}}:{error:{code:-32601,message:'Not supported'}})});continue}
     const waiting=pending.get(message.id)
     if(waiting){pending.delete(message.id);waiting.resolve(message)}
   }
 })
 child.stdin.on('error',()=>{})
 function write(message){child.stdin.write(JSON.stringify(message)+'\n')}
 function keepAlive(){clearTimeout(idle);idle=setTimeout(()=>connection.stop(),10*60*1000);idle.unref?.()}
 function request(method,params,signal,notify=false){
   if(closed)return Promise.reject(closed)
   keepAlive()
   if(notify){write({jsonrpc:'2.0',method,params});return Promise.resolve()}
   const n=++id
   return new Promise((resolve,reject)=>{
     const done=()=>{pending.delete(n);signal?.removeEventListener('abort',abort)}
     const abort=()=>{done();write({jsonrpc:'2.0',method:'notifications/cancelled',params:{requestId:n,reason:'Stopped'}});reject(signal.reason?.name==='TimeoutError'?Error('The MCP server did not answer '+method+' in time.'):Error('The MCP request was stopped.'))}
     if(signal?.aborted)return abort()
     signal?.addEventListener('abort',abort,{once:true})
     pending.set(n,{resolve:v=>{done();resolve(v)},reject:e=>{done();reject(e)}})
     write({jsonrpc:'2.0',id:n,method,params})
   })
 }
 const connection={child,request,stop(){clearTimeout(idle);mcpProcesses.delete(key);mcpStop(child)},
   // The first start of an npx or uvx package can download it, so starting allows two minutes.
   ready:(async()=>{
     const reply=await request('initialize',{protocolVersion:'2025-11-25',capabilities:{},clientInfo:{name:'Sentinel Studio',version:'1.0'}},AbortSignal.timeout(120000))
     const init=reply.result
     if(!init||!['2025-11-25','2025-06-18','2025-03-26','2024-11-05'].includes(init.protocolVersion)||!init.capabilities?.tools)throw Error('MCP server must support tools.')
     await request('notifications/initialized',{},null,true)
     return init
   })()}
 connection.ready.catch(()=>connection.stop())
 return connection
}
// The running server for these settings, started if needed. A changed command or variables start a new one.
async function mcpStdio(name,command,variablesText){
 const variables=mcpEnvironment(variablesText)
 const key=name+'\n'+command+'\n'+JSON.stringify(variables)
 for(const [k,c] of mcpProcesses)if(k.startsWith(name+'\n')&&k!==key)c.stop()
 let c=mcpProcesses.get(key)
 if(!c){
   if(mcpPrepare)await mcpPrepare(mcpCommandLine(command))
   c=mcpProcesses.get(key)
 }
 if(!c){
   if(!mcpExitHook){mcpExitHook=true;process.once('exit',mcpStopAll)}
   c=mcpStdioConnection(key,command,variables);mcpProcesses.set(key,c)
 }
 await c.ready
 return c
}
if(typeof module!=='undefined')module.exports={mcpStdio,mcpStopAll,mcpCommandLine,mcpEnvironment,mcpLaunch,setMcpPrepare}
