const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs'),os=require('node:os'),path=require('node:path')
const {mcpRequest}=require('../web/runtime/web-tools')
const {mcpStopAll,mcpCommandLine,mcpEnvironment}=require('../web/runtime/mcp-stdio')
const {keyStore}=require('../backend/keys')
const {connections}=require('../backend/connections')
const {createAgent,deploymentSpec}=require('../web/runtime/remote')

// A small MCP server that speaks JSON-RPC over stdin and stdout: echo, whoami (its process id and whether it sees
// a variable), and save, which changes data because it is not marked read-only.
const server=`
let buffer=''
const send=m=>process.stdout.write(JSON.stringify(m)+'\\n')
process.stdin.setEncoding('utf8')
process.stdin.on('data',chunk=>{
 buffer+=chunk
 let i
 while((i=buffer.indexOf('\\n'))>=0){
   const line=buffer.slice(0,i);buffer=buffer.slice(i+1)
   if(!line.trim())continue
   const m=JSON.parse(line)
   if(m.method==='initialize')send({jsonrpc:'2.0',id:m.id,result:{protocolVersion:'2025-06-18',capabilities:{tools:{}},serverInfo:{name:'fixture',version:'1'}}})
   else if(m.method==='tools/list')send({jsonrpc:'2.0',id:m.id,result:{tools:[
     {name:'echo',description:'Echo text',inputSchema:{type:'object',properties:{text:{type:'string'}},required:['text']},annotations:{readOnlyHint:true}},
     {name:'whoami',description:'Process details',inputSchema:{type:'object',properties:{name:{type:'string'}}},annotations:{readOnlyHint:true}},
     {name:'save',description:'Saves text',inputSchema:{type:'object',properties:{text:{type:'string'}}}}]}})
   else if(m.method==='tools/call'){
     const a=m.params.arguments||{}
     if(m.params.name==='echo')send({jsonrpc:'2.0',id:m.id,result:{content:[{type:'text',text:'echo: '+a.text}]}})
     else if(m.params.name==='whoami')send({jsonrpc:'2.0',id:m.id,result:{content:[{type:'text',text:'pid'}],structuredContent:{pid:process.pid,seen:a.name?process.env[a.name]??null:null}}})
     else if(m.params.name==='save')send({jsonrpc:'2.0',id:m.id,result:{content:[{type:'text',text:'saved '+a.text}]}})
   }
 }
})
process.stdin.on('end',()=>process.exit(0))
`
function fixture(t){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'studio-mcp-'))
 const file=path.join(dir,'server.js')
 fs.writeFileSync(file,server)
 t.after(()=>{mcpStopAll();fs.rmSync(dir,{recursive:true,force:true})})
 return 'node "'+file+'"'
}

test('MCP program commands split like a command line, without a shell',()=>{
 assert.deepEqual(mcpCommandLine('npx -y @modelcontextprotocol/server-filesystem "C:/My Files" /data'),['npx','-y','@modelcontextprotocol/server-filesystem','C:/My Files','/data'])
 assert.deepEqual(mcpCommandLine(`uvx mcp-server-git --repository 'a b' ""`),['uvx','mcp-server-git','--repository','a b',''])
 assert.deepEqual(mcpCommandLine('echo hi && del x'),['echo','hi','&&','del','x'])
 assert.throws(()=>mcpCommandLine('npx "open'),/quote/)
 assert.throws(()=>mcpCommandLine('   '),/program/)
})

test('MCP program variables are KEY=value lines, ;-separated or JSON, and cannot replace PATH',()=>{
 assert.deepEqual(mcpEnvironment('A=1\nB=x=y'),{A:'1',B:'x=y'})
 assert.deepEqual(mcpEnvironment('A=1;B=two;words'),{A:'1',B:'two;words'})
 assert.deepEqual(mcpEnvironment('{"TOKEN":"t","N":3}'),{TOKEN:'t',N:'3'})
 assert.deepEqual(mcpEnvironment(''),{})
 assert.throws(()=>mcpEnvironment('PATH=/tmp'),/set by Studio/)
 assert.throws(()=>mcpEnvironment('not a pair'),/KEY=value/)
})

test('a program MCP server lists and runs tools, keeps running between calls and asks before writes',async t=>{
 const command=fixture(t)
 const env={STUDIO_MCP_SERVER_LOCAL_COMMAND:command,STUDIO_MCP_SERVER_LOCAL_ENV:'GREETING=hello',OPENAI_API_KEY:'sk-should-not-leak'}
 assert.deepEqual((await mcpRequest(env,{servers:true})).servers,['LOCAL'])
 const listed=await mcpRequest(env,{server:'local',list:true})
 assert.deepEqual(listed.tools.map(x=>x.name),['echo','whoami','save'])
 assert.equal(listed.host,'program on this server')
 assert.deepEqual(await mcpRequest(env,{server:'LOCAL',tool:'echo'},{text:'hi'}),{answer:'echo: hi'})
 // The same process answers again, and it sees its own variables but not the keys Studio was started with.
 const first=(await mcpRequest(env,{server:'LOCAL',tool:'whoami'},{name:'GREETING'})).data
 const second=(await mcpRequest(env,{server:'LOCAL',tool:'whoami'},{name:'OPENAI_API_KEY'})).data
 assert.equal(first.seen,'hello')
 assert.equal(second.seen,null)
 assert.equal(first.pid,second.pid)
 await assert.rejects(mcpRequest(env,{server:'LOCAL',tool:'save'},{text:'x'}),/can change data/)
 assert.equal((await mcpRequest(env,{server:'LOCAL',tool:'save',write:true},{text:'x'})).answer,'saved x')
 // New variables start a new process.
 const changed=(await mcpRequest({...env,STUDIO_MCP_SERVER_LOCAL_ENV:'GREETING=bye'},{server:'LOCAL',tool:'whoami'},{name:'GREETING'})).data
 assert.equal(changed.seen,'bye')
 assert.notEqual(changed.pid,first.pid)
 // A URL wins over a command, so an address in the environment is not replaced by a program.
 await assert.rejects(mcpRequest({...env,STUDIO_MCP_SERVER_LOCAL_URL:'http://10.0.0.1/mcp'},{server:'LOCAL',list:true}),/HTTPS|loopback/)
})

test('a program that is missing or exits early gives a clear error',async t=>{
 t.after(mcpStopAll)
 await assert.rejects(mcpRequest({STUDIO_MCP_SERVER_X_COMMAND:'no-such-mcp-program-xyz --stdio'},{server:'X',list:true}),/was not found/)
 await assert.rejects(mcpRequest({STUDIO_MCP_SERVER_X_COMMAND:'node -e "console.error(\'bad config\');process.exit(3)"'},{server:'X',list:true}),/stopped \(exit code 3\): bad config/)
})

test('Keys & connections saves program MCP servers with encrypted variables, and agents accept them',async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'studio-mcpconn-'))
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
 const keys=keyStore(dir,'win32',async(mode,values)=>values)
 const c=connections(dir,keys,{STUDIO_MCP_SERVER_SHARED_COMMAND:'uvx mcp-server-time'})
 await c.change({action:'mcp-save',name:'files',command:'npx -y @modelcontextprotocol/server-filesystem "C:/Shared files"',env:'TOKEN=abc def\nOTHER=1'})
 await assert.rejects(c.change({action:'mcp-save',name:'bad',command:'npx "open'}),/quote/)
 await assert.rejects(c.change({action:'mcp-save',name:'bad',command:'npx x',env:'PATH=/x'}),/set by Studio/)
 let env=c.env()
 assert.equal(env.STUDIO_MCP_SERVER_FILES_COMMAND,'npx -y @modelcontextprotocol/server-filesystem "C:/Shared files"')
 assert.equal(env.STUDIO_MCP_SERVER_FILES_ENV,'TOKEN=abc def\nOTHER=1')
 assert.equal(env.STUDIO_MCP_SERVER_FILES_URL,undefined)
 const summary=c.summary()
 assert.deepEqual(summary.mcp,[{name:'FILES',command:'npx -y @modelcontextprotocol/server-filesystem "C:/Shared files"',env:true}])
 assert.deepEqual(summary.serverMcp,['SHARED'])
 assert.ok(!JSON.stringify(summary).includes('abc def'))
 // Switching the server to a web address drops its program variables.
 await c.change({action:'mcp-save',name:'FILES',url:'https://mcp.example.com/mcp',token:'tok'})
 env=c.env()
 assert.equal(env.STUDIO_MCP_SERVER_FILES_URL,'https://mcp.example.com/mcp')
 assert.equal(env.STUDIO_MCP_SERVER_FILES_ENV,undefined)
 assert.equal(env.STUDIO_MCP_SERVER_FILES_COMMAND,undefined)
 await c.change({action:'mcp-forget',name:'FILES'})
 assert.deepEqual(keys.list(),[])
 // A deployed agent whose plugin uses the server needs either its address or its program.
 const project={name:'P',nodes:[{id:'1',type:'input',name:'Chat input',x:0,y:0},{id:'2',type:'agent',name:'A',role:'A',model:'Local search',x:200,y:0},{id:'3',type:'output',name:'Chat output',x:400,y:0},
   {id:'4',type:'tool',name:'Echo',value:'Plugin',plugin:{sentinelTool:1,id:'mcp.local.echo',name:'Echo',version:'1',description:'Echo text',inputs:{type:'object',properties:{text:{type:'string'}},required:['text']},effects:'read',runs:{kind:'mcp',server:'LOCAL',tool:'echo'}},x:200,y:150}],edges:[['1','2'],['2','3'],['4','2']]}
 assert.ok(deploymentSpec(project).requirements.includes('STUDIO_MCP_SERVER_LOCAL_URL'))
 assert.throws(()=>createAgent(project,{}),/STUDIO_MCP_SERVER_LOCAL_URL/)
 assert.doesNotThrow(()=>createAgent(project,{STUDIO_MCP_SERVER_LOCAL_COMMAND:'node server.js'}))
})
