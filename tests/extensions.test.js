const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs'),os=require('node:os'),path=require('node:path')
const {agentTask}=require('../web/runtime/autonomy')
const {agentWorkspaces}=require('../web/runtime/workspace')
// Autonomous agents reach the web through web-tools.js, so tests replace its functions there.
const webTools=require('../web/runtime/web-tools')
function environment(t){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'studio-extensions-'))
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
 const workspaces=agentWorkspaces(dir,{ready:()=>true,packages:[]})
 const run=(job,turn)=>agentTask({task:'Parent',instructions:'Respect the parent rules.',...job},{turn,workspaces,fileUrl:(_,n)=>n,limits:{review:false}})
 return {dir,workspaces,run}
}
const invoke=(name,input)=>({calls:[{name,input,id:name}]})
const spawn=()=>invoke('spawn_agent',{role:'Reader',task:'Inspect selected data.',files:[]})
test('temporary specialists copy only explicitly passed files and return named artifacts',async t=>{
 const {run,dir,workspaces}=environment(t)
 const responses=[invoke('write_file',{path:'keep.txt',content:'private'}),invoke('write_file',{path:'send.txt',content:'shared'}),
   invoke('spawn_agent',{role:'Reader',task:'Check data',files:['send.txt']}),invoke('list_files',{}),
   invoke('share_file',{path:'send.txt',description:'copy'}),{text:'Read it.'},invoke('share_file',{path:'worker-1/send.txt',description:'checked'}),{text:'Done'}]
 let count=0
 const r=await run({extensions:{specialists:1}},async q=>{
   const i=count++
   if(i===4){
     assert.match(q.instructions,/Respect the parent rules/)
     assert.ok(!q.tools.some(t=>t.name==='spawn_agent'))
     assert.match(JSON.stringify(q.conversation),/send.txt/)
     assert.doesNotMatch(JSON.stringify(q.conversation),/keep.txt/)
   }
   return responses[i]
 })
 assert.deepEqual(fs.readdirSync(dir),[r.workspace])
 assert.equal(r.files[0].name,'worker-1/send.txt')
 assert.equal(String(workspaces.read(r.workspace,r.files[0].name).data),'shared')
 assert.ok(r.steps.some(e=>e.name==='worker-1'&&e.status==='Completed'))
})
test('one tool budget covers parent and nested workers, including refused excess calls',async t=>{
 const {run,dir}=environment(t)
 let count=0
 await assert.rejects(run({extensions:{specialists:3,depth:2},toolLimit:2},async q=>{
   if(++count<3)return spawn()
   assert.ok(!q.tools.some(t=>t.name==='spawn_agent'))
   return invoke('list_files',{})
 }),/tool call limit/)
 assert.equal(count,3)
 assert.equal(fs.readdirSync(dir).length,1)
})
test('model turn cap includes specialists and the final summary',async t=>{
 const {run}=environment(t)
 let calls=0
 await run({steps:4,extensions:{specialists:4,depth:2}},async()=>{calls++;return spawn()})
 assert.ok(calls<=5)
})
test('tools are opt-in, packages need code and the package policy is checked before any install',async t=>{
 const {run,workspaces}=environment(t)
 await run({},async q=>{
   assert.ok(!q.tools.some(t=>['install_package','spawn_agent'].includes(t.name)))
   return {text:'OK'}
 })
 // Agents read skills only from the project: old skill-source settings give them no way to fetch one.
 await run({extensions:{github:true,sources:'Team | https://github.com/team/skills'}},async q=>{
   assert.ok(!q.tools.some(t=>['find_skills','fetch_skill'].includes(t.name)))
   return {text:'OK'}
 })
 t.mock.method(workspaces,'installPackage',async()=>{throw Error('Unexpected install')})
 let i=0
 const r=await run({extensions:{packages:'example==1.0'}},async()=>[invoke('install_package',{package:'example==2.0'}),{text:'Done'}][i++])
 assert.equal(workspaces.installPackage.mock.callCount(),0)
 assert.equal(r.steps.filter(s=>s.error).length,1)
 await run({extensions:{packages:'*'},code:false},async q=>{assert.ok(!q.tools.some(t=>t.name==='install_package'));return {text:'ok'}})
})
// A small PyPI: packages[name] lists versions oldest first, each with its dependencies.
function pypi(t,packages){
 const crypto=require('node:crypto'),files=new Map()
 const release=(name,version,r)=>{
   const filename=name+'-'+version+(r.native?'-cp312-cp312-manylinux_2_17_x86_64.whl':'-py3-none-any.whl'),data=Buffer.from(name+' '+version)
   files.set('/'+filename,data)
   return [{filename,url:'https://files.pythonhosted.org/'+filename,size:data.length,digests:{sha256:r.corrupt?'0'.repeat(64):crypto.createHash('sha256').update(data).digest('hex')},packagetype:'bdist_wheel',yanked:false,requires_python:r.python||null}]
 }
 t.mock.method(global,'fetch',async url=>{
   const u=new URL(url)
   if(u.hostname==='files.pythonhosted.org')return new Response(files.get(u.pathname))
   const [,,name,version]=u.pathname.split('/'),pkg=packages[name]
   if(!pkg)return new Response('',{status:404})
   const versions=Object.keys(pkg),chosen=version==='json'?versions.at(-1):version
   return Response.json({info:{version:chosen,requires_dist:pkg[chosen].requires||[]},releases:Object.fromEntries(versions.map(v=>[v,release(name,v,pkg[v])]))})
 })
}
test('wheel installation refuses incompatible and corrupted artifacts',async t=>{
 const {workspaces}=environment(t),id=workspaces.create()
 pypi(t,{example:{'1.0':{native:true}},broken:{'1.0':{corrupt:true}},modern:{'1.0':{python:'>=3.13'}}})
 await assert.rejects(workspaces.installPackage(id,'example'),/no pure-Python wheel/)
 await assert.rejects(workspaces.installPackage(id,'broken'),/verification failed/)
 await assert.rejects(workspaces.installPackage(id,'modern'),/no pure-Python wheel/)
})
test('a package arrives with the dependencies it needs, chosen for the sandbox',async t=>{
 const {workspaces,dir}=environment(t),id=workspaces.create()
 pypi(t,{
   top:{'1.0':{requires:['dep (>=1,<2)','winonly; sys_platform == "win32"','tester; extra == "test"','old-backport; python_version < "3.8"','leaf']}},
   dep:{'1.5':{requires:['leaf>=1']},'1.9rc1':{},'2.0':{}},
   leaf:{'0.9':{},'1.2':{}},
   other:{'1.0':{requires:['dep>=2']}},
   needsnative:{'1.0':{requires:['example']}},example:{'1.0':{native:true}}
 })
 assert.match(await workspaces.installPackage(id,'top'),/Installed top 1\.0 with its dependencies dep 1\.5, leaf 1\.2/)
 const extra=path.join(dir,id,'extra')
 assert.deepEqual(fs.readdirSync(extra).sort(),['dep-1.5-py3-none-any.whl','leaf-1.2-py3-none-any.whl','top-1.0-py3-none-any.whl'])
 assert.match(await workspaces.installPackage(id,'Top'),/Already installed/)
 // A later package that needs another version of an installed one is refused with the reason.
 await assert.rejects(workspaces.installPackage(id,'other'),/dep 1\.5 is already in use \(other needs dep>=2\)/)
 // Nothing is added when one dependency cannot be installed.
 await assert.rejects(workspaces.installPackage(id,'needsnative'),/example has no pure-Python wheel.*needsnative needs example/)
 assert.equal(fs.readdirSync(extra).length,3)
})
test('versions, specifiers and markers follow Python packaging rules',()=>{
 const {versionMatches,markerMatches}=require('../web/runtime/workspace')
 for(const [v,s,ok] of [['1.5','>=1,<2',true],['2.0','>=1,<2',false],['1.4.5','~=1.4.2',true],['1.5.0','~=1.4.2',false],['1.2.3','==1.2.*',true],['1.10','>1.9',true],['1.0.post1','>1.0',true],['1.0a1','<1.0',true],['3.12.0','>=3.8,!=3.9.*',true]])
   assert.equal(versionMatches(v,s),ok,v+' '+s)
 for(const [m,ok] of [['python_version < "3.8"',false],['sys_platform == "win32" or os_name == "posix"',true],['(python_version >= "3.9" and implementation_name == "cpython")',true],['extra == "test"',false],['"3.10" <= python_version',true],['platform_machine in "x86_64 aarch64"',false]])
   assert.equal(markerMatches(m),ok,m)
})
test('a deployed chat streams every autonomous step',async t=>{
 const {workspaces}=environment(t)
 const spec=require('../web/runtime/agent-server').deploymentSpec({name:'Steps',nodes:[{id:'i',type:'input'},{type:'agent',id:'a',name:'Analyst',model:'gpt-4.1',toolMode:'Autonomous',code:false},{type:'output',id:'o'}],edges:[['i','a'],['a','o']]})
 Object.assign(spec,{threads:new Map(),pending:new Map(),workspaces,fileUrl:()=>'x'})
 const replies=[{calls:[{name:'write_file',input:{path:'a.txt',content:'1'},id:'1'},{name:'read_file',input:{path:'missing.txt'},id:'2'}]},{text:'Finished'}]
 const steps=[],progress=[]
 const out=await require('../web/runtime/agent-server').runConversation(spec,{message:'Go'},new AbortController().signal,async()=>replies.shift(),{},undefined,()=>{},(n,text)=>progress.push(text),{step:(n,text)=>steps.push(n.name+' · '+text)})
 assert.equal(out.answer,'Finished')
 assert.deepEqual(steps.slice(0,3),['Analyst · Writing · a.txt','Analyst · Reading · missing.txt','Analyst · Problem · No file named missing.txt in the workspace.'])
 assert.ok(progress.length>=3)
})
test('a published agent runs no command on the word of an email',async t=>{
 const {workspaces}=environment(t),{deploymentSpec,runConversation}=require('../web/runtime/agent-server')
 const send=async(approvals,overrides)=>{
   const spec=deploymentSpec({name:'Helper',nodes:[{id:'i',type:'input'},{type:'agent',id:'a',name:'Helper',model:'gpt-4.1',toolMode:'Autonomous',code:false,approvals,extensions:{shell:true}},{type:'output',id:'o'}],edges:[['i','a'],['a','o']]})
   Object.assign(spec,{threads:new Map(),pending:new Map(),workspaces,fileUrl:()=>'x'})
   const replies=[{calls:[{name:'run_shell',input:{command:'echo ran-it',shell:process.platform==='win32'?'powershell':'bash'},id:'1'}]},{text:'Finished'}],steps=[]
   let reviewed=0,seen=''
   await runConversation(spec,{message:'Run it'},new AbortController().signal,async r=>{
     if(r.helper||r.instructions===require('../web/runtime/engine').reviewInstructions){reviewed++;return {text:'{"allow":true,"reason":"asked"}'}}
     seen=JSON.stringify(r.conversation||'')
     return replies.shift()||{text:'Finished'}
   },{},undefined,()=>{},()=>{},overrides)
   return {ran:/Finished in/.test(seen),reviewed}
 }
 const [full,mine,mail]=await Promise.all([send('Full access',{mail:true}),send('Approve for me'),send('Approve for me',{mail:true})])
 assert.deepEqual({full:full.ran,mine:mine.ran,mail:mail.ran},{full:true,mine:true,mail:false})
 assert.equal(mine.reviewed,1)
 assert.equal(mail.reviewed,0)
})
test('specialists started in the same step work at the same time and share the budget',async t=>{
 const {run}=environment(t)
 // Each specialist's first turn waits until both have started: this only finishes if they run together.
 let started=0,release
 const both=new Promise(r=>release=r)
 let parentTurns=0
 const r=await run({steps:20,extensions:{specialists:3}},async q=>{
   const role=/Your specialist role: (\w+)/.exec(q.instructions)?.[1]
   if(role){
     if(!q.conversation.some(m=>m.role==='tool')){if(++started===2)release();await Promise.race([both,new Promise((_,no)=>setTimeout(()=>no(Error('specialists ran one after the other')),5000))])}
     return {text:role+' report'}
   }
   if(parentTurns++===0)return {calls:[{id:'a',name:'spawn_agent',input:{role:'North',task:'Research the north.',files:[]}},{id:'b',name:'spawn_agent',input:{role:'South',task:'Research the south.',files:[]}}]}
   assert.match(JSON.stringify(q.conversation),/North report[\s\S]*South report/)
   return {text:'Both regions covered.'}
 })
 assert.equal(r.answer,'Both regions covered.')
 assert.deepEqual(r.steps.filter(e=>e.type==='specialist'&&e.status==='Completed').map(e=>e.name).sort(),['worker-1','worker-2'])
})
test('specialists working at the same time each count only their own steps against their share',async t=>{
 const {run}=environment(t)
 let parentTurns=0
 const r=await run({steps:20,extensions:{specialists:3}},async q=>{
   const role=/Your specialist role: (\w+)/.exec(q.instructions)?.[1]
   if(role){
     // Five steps each, taken in turns with the other specialist, then the report.
     await new Promise(r=>setTimeout(r,5))
     const done=q.conversation.filter(m=>m.role==='tool').length
     return done<5?invoke('write_file',{path:role+done+'.txt',content:'x'}):{text:role+' report'}
   }
   if(parentTurns++===0)return {calls:[{id:'a',name:'spawn_agent',input:{role:'North',task:'Research the north.',files:[]}},{id:'b',name:'spawn_agent',input:{role:'South',task:'Research the south.',files:[]}}]}
   return {text:'Both regions covered.'}
 })
 assert.equal(r.answer,'Both regions covered.')
 assert.deepEqual(r.steps.filter(e=>e.type==='specialist').map(e=>e.status),['Started','Started','Completed','Completed'])
})
