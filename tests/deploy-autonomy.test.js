// A deployed autonomous agent: the real server package, a scripted OpenAI-compatible model on this computer,
// the code sandbox, and a shared file downloaded from the agent server.
const test=require('node:test'),assert=require('node:assert/strict')
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),vm=require('node:vm'),http=require('node:http')
const createWorkflow=require('../web/runtime/engine')
const remote=require('../web/runtime/remote')
const {sandboxRuntime}=require('../web/runtime/workspace')
const desktopSandbox=path.join(__dirname,'..','.studio-local','functions')
const sandboxReady=sandboxRuntime(desktopSandbox).ready()
const key='a'.repeat(40)

function builder(){
  const el=new Proxy(function(){},{get:(f,k)=>k==='then'?undefined:el,set:()=>true,apply:()=>el})
  const context=vm.createContext({createWorkflow,...remote,...require('../web/runtime/chart'),...require('../web/runtime/autonomy'),...require('../web/runtime/workspace'),...require('../web/runtime/security'),console,$:()=>el,icon:()=>'',document:el,window:el,location:{}})
  vm.runInContext(fs.readFileSync(path.join(__dirname,'..','web','deploy.js'),'utf8')+'\nthis.packageFiles=packageFiles',context)
  return context.packageFiles
}
const project=(agent={})=>({name:'Analyst',nodes:[{id:'i',type:'input',name:'In'},{id:'a',type:'agent',name:'Analyst',model:'device:test-model',toolMode:'Autonomous',autonomySteps:'8',...agent},{id:'o',type:'output',name:'Out'}],edges:[['i','a'],['a','o']]})
function write(files){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'auto-pkg-'))
  for(const [name,text] of Object.entries(files)){fs.mkdirSync(path.dirname(path.join(dir,name)),{recursive:true});fs.writeFileSync(path.join(dir,name),text)}
  return dir
}
// An OpenAI-compatible model that runs code, shares the file, then answers. It records the tools it was offered.
function scriptedModel(t){
  const offered=[]
  const server=http.createServer((req,res)=>{
    let body='';req.on('data',c=>body+=c);req.on('end',()=>{
      const r=JSON.parse(body),done=r.messages.filter(m=>m.role==='tool').length
      offered.push(r.tools.map(x=>x.function.name))
      const call=(name,args)=>({role:'assistant',content:null,tool_calls:[{id:'c'+done,type:'function',function:{name,arguments:JSON.stringify(args)}}]})
      const message=done===0?call('run_python',{code:"import csv\nwith open('squares.csv','w',newline='') as f:\n    w=csv.writer(f)\n    w.writerow(['n','square'])\n    for i in range(1,4): w.writerow([i,i*i])\nprint('written')"}):
        done===1?call('share_file',{path:'squares.csv',description:'Squares'}):{role:'assistant',content:'Made the table of squares.'}
      res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({choices:[{message,finish_reason:'stop'}],usage:{prompt_tokens:10,completion_tokens:5}}))
    })
  })
  t.after(()=>server.close())
  return new Promise(r=>server.listen(0,'127.0.0.1',()=>r({url:'http://127.0.0.1:'+server.address().port+'/v1/chat/completions',offered})))
}

test('a package with an autonomous agent ships the sandbox installer and a glibc image',()=>{
  const spec=remote.deploymentSpec(project())
  assert.deepEqual(spec.autonomous,{code:true})
  const extended=project();extended.nodes.find(n=>n.id==='a').extensions={specialists:2,depth:1,packages:'humanize',sources:'',github:true}
  const wide=remote.deploymentSpec(extended)
  assert.deepEqual(wide.autonomous,{code:true,packages:true,skills:true,github:true})
  assert.match(builder()(wide,'http://127.0.0.1:4180')['SETUP.md'],/pypi\.org and files\.pythonhosted\.org.*raw\.githubusercontent\.com/s)
  assert.equal(spec.project.nodes.find(n=>n.id==='a').autonomySteps,'8')
  const files=builder()(spec,'http://127.0.0.1:4180')
  assert.match(files.Dockerfile,/^FROM node:22-bookworm-slim/)
  assert.match(files.Dockerfile,/RUN node sandbox-install\.cjs/)
  assert.match(files['.dockerignore'],/!sandbox-install\.cjs/)
  assert.match(files['.gitignore'],/data\/runs\//)
  assert.match(files['SETUP.md'],/node sandbox-install\.cjs/)
  assert.match(files['runtime.cjs'],/function installSandbox/)
  // Without code, no sandbox and the small image.
  const plain=builder()(remote.deploymentSpec(project({code:false})),'x')
  assert.ok(!('sandbox-install.cjs' in plain))
  assert.match(plain.Dockerfile,/^FROM node:22-alpine/)
  assert.equal(remote.deploymentSpec(project({code:false})).project.nodes.find(n=>n.id==='a').code,false)
})

test('the deployed server refuses public chat and a missing sandbox for autonomous agents',t=>{
  const dir=write(builder()(remote.deploymentSpec(project()),'x'))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  const {createAgentServer}=require(path.join(dir,'runtime.cjs'))
  const env={AGENT_TOKEN:key,LOCAL_MODEL_URL:'http://127.0.0.1:9/v1/chat/completions',SANDBOX_DIR:path.join(dir,'none')}
  assert.throws(()=>createAgentServer(env,path.join(dir,'data')),/runs code\. Install the code sandbox/)
  assert.throws(()=>createAgentServer({...env,SANDBOX_DIR:desktopSandbox,PUBLIC_ORIGINS:'https://www.example.com'},path.join(dir,'data')),/Public chat cannot include autonomous agents/)
})

test('a deployed autonomous agent runs code in the sandbox and shares a file for download',{skip:!sandboxReady&&'code sandbox not installed'},async t=>{
  const dir=write(builder()(remote.deploymentSpec(project()),'x'))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:5}))
  const model=await scriptedModel(t)
  const {createAgentServer}=require(path.join(dir,'runtime.cjs'))
  const server=createAgentServer({AGENT_TOKEN:key,LOCAL_MODEL_URL:model.url,SANDBOX_DIR:desktopSandbox,LOG_REQUESTS:'0'},path.join(dir,'data'))
  await new Promise(r=>server.listen(0,'127.0.0.1',r))
  t.after(()=>server.close())
  const url='http://127.0.0.1:'+server.address().port
  const res=await fetch(url+'/chat',{method:'POST',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify({message:'Make a table of squares as a CSV file',stream:true})})
  const lines=(await res.text()).trim().split('\n').map(l=>JSON.parse(l))
  assert.ok(lines.some(l=>/Analyst · Running code/.test(l.progress||'')),'progress names the step: '+JSON.stringify(lines.slice(0,-1)))
  assert.deepEqual(lines.filter(l=>l.step).map(l=>l.step),["Analyst · Running code · with open('squares.csv','w',newline='') as f:",'Analyst · Sharing · squares.csv','Analyst · Shared · squares.csv'])
  const reply=lines.at(-1)
  assert.match(reply.answer,/Made the table of squares\./)
  const link=reply.answer.match(/Download · squares\.csv · Squares → (\/files\/[a-f0-9]{32}\/squares\.csv)/)
  assert.ok(link,reply.answer)
  assert.ok(model.offered[0].includes('run_python')&&model.offered[0].includes('fetch_url'))
  // The link works without a token; other addresses do not.
  const file=await fetch(url+link[1])
  assert.equal(file.status,200)
  assert.match(file.headers.get('content-disposition'),/attachment; filename="squares\.csv"/)
  assert.equal((await file.text()).replace(/\r/g,''),'n,square\n1,1\n2,4\n3,9\n')
  assert.equal((await fetch(url+'/files/'+'0'.repeat(32)+'/squares.csv')).status,404)
  assert.equal((await fetch(url+link[1].replace('squares.csv','../data/workflow.json'))).status,404)
})
