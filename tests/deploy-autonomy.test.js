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

const builder=require('./package-builder.cjs')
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
  const extended=project();extended.nodes.find(n=>n.id==='a').extensions={specialists:2,depth:1,packages:'humanize',sources:'Team | https://github.com/team/skills',github:true}
  const wide=remote.deploymentSpec(extended)
  assert.deepEqual(wide.autonomous,{code:true,packages:true})
  // Agents no longer fetch skills while they run, so old skill-source settings stay out of the package.
  assert.equal(wide.project.nodes.find(n=>n.id==='a').extensions.sources,undefined)
  assert.match(builder()(wide,'http://127.0.0.1:4180')['SETUP.md'],/pypi\.org and files\.pythonhosted\.org/)
  assert.doesNotMatch(builder()(wide,'http://127.0.0.1:4180')['SETUP.md'],/raw\.githubusercontent\.com/)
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
  assert.ok(lines.some(l=>/Analyst · Running Python/.test(l.progress||'')),'progress names the step: '+JSON.stringify(lines.slice(0,-1)))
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

// The shell setting works the same once deployed: the person chatting allows each command; an API call or schedule,
// with nobody to ask, is refused and the agent is told why.
test('a deployed agent runs a shell command the chat allows, and is refused one when nobody can be asked',{skip:!require('../web/runtime/shell').shellKinds().length&&'no shell'},async t=>{
  const kind=require('../web/runtime/shell').shellKinds()[0]
  const spec=remote.deploymentSpec(project({code:false,extensions:{shell:true}}))
  assert.equal(spec.project.nodes.find(n=>n.id==='a').extensions.shell,true)
  const dir=write(builder()(spec,'x'))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:5}))
  const offered=[]
  const model=http.createServer((req,res)=>{
    let body='';req.on('data',c=>body+=c);req.on('end',()=>{
      const r=JSON.parse(body),results=r.messages.filter(m=>m.role==='tool')
      offered.push(r.tools.map(x=>x.function.name))
      const message=results.length?{role:'assistant',content:'Result: '+results[0].content}:
        {role:'assistant',content:null,tool_calls:[{id:'c0',type:'function',function:{name:'run_shell',arguments:JSON.stringify({command:'echo shell-ok',shell:kind})}}]}
      res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({choices:[{message,finish_reason:'stop'}],usage:{prompt_tokens:10,completion_tokens:5}}))
    })
  })
  await new Promise(r=>model.listen(0,'127.0.0.1',r));t.after(()=>model.close())
  const {createAgentServer}=require(path.join(dir,'runtime.cjs'))
  const server=createAgentServer({AGENT_TOKEN:key,LOCAL_MODEL_URL:'http://127.0.0.1:'+model.address().port+'/v1/chat/completions',LOG_REQUESTS:'0'},path.join(dir,'data'))
  await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>server.close())
  const url='http://127.0.0.1:'+server.address().port,headers={Authorization:'Bearer '+key,'Content-Type':'application/json'}
  // The chat page: the command waits for Allow, then runs.
  const res=await fetch(url+'/chat',{method:'POST',headers,body:JSON.stringify({message:'Check the shell',stream:true})})
  const lines=[];let buffer=''
  for await(const chunk of res.body.pipeThrough(new TextDecoderStream())){
    buffer+=chunk;const parts=buffer.split('\n');buffer=parts.pop()
    for(const part of parts.filter(Boolean)){
      const line=JSON.parse(part);lines.push(line)
      if(line.act==='ask'){
        assert.equal(line.command,'echo shell-ok')
        // Someone else's answer is refused; the chat's own is taken.
        assert.equal((await fetch(url+'/chat',{method:'POST',headers,body:JSON.stringify({action:'approve',ask:'0'.repeat(32),allow:true})})).status,404)
        assert.equal((await fetch(url+'/chat',{method:'POST',headers,body:JSON.stringify({action:'approve',ask:line.ask,allow:true})})).status,200)
      }
    }
  }
  assert.ok(lines.some(l=>l.act==='code'&&/echo shell-ok/.test(l.text)))
  assert.ok(lines.some(l=>l.act==='asked'&&l.allow===true))
  assert.ok(lines.some(l=>l.act==='out'&&/shell-ok/.test(l.text)))
  assert.match(lines.at(-1).answer,/Result: Finished[\s\S]*shell-ok/)
  assert.ok(offered[0].includes('run_shell'))
  // An API call without the chat stream has nobody to ask.
  const api=await (await fetch(url+'/chat',{method:'POST',headers,body:JSON.stringify({message:'Check the shell'})})).json()
  assert.match(api.answer,/Result: Nobody is chatting in this run/)
})

test('the shell setting reaches a deployment only when it is on',()=>{
  const spec=remote.deploymentSpec(project({code:false,extensions:{specialists:0}}))
  assert.equal(spec.project.nodes.find(n=>n.id==='a').extensions.shell,undefined)
})

// Server packages carry pdf.js, so a deployed agent reads PDF files as it does in Studio.
test('a deployed agent reads an attached PDF with read_pdf from the package',async t=>{
  const vendor=path.join(__dirname,'..','web','vendor')
  const pdfjs=Object.fromEntries(['pdf.min.mjs','pdf.worker.min.mjs','pdfjs-LICENSE'].map(f=>[f,fs.readFileSync(path.join(vendor,f),'utf8')]))
  const files=builder()(remote.deploymentSpec(project({code:false})),'x',{pdfjs})
  assert.ok(files['vendor/pdf.min.mjs']&&files['vendor/pdf.worker.min.mjs'])
  assert.match(files.Dockerfile,/COPY vendor\/ \.\/vendor\//)
  assert.match(files['.dockerignore'],/!vendor\//)
  const dir=write(files)
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:5}))
  const model=http.createServer((req,res)=>{
    let body='';req.on('data',c=>body+=c);req.on('end',()=>{
      const r=JSON.parse(body),results=r.messages.filter(m=>m.role==='tool')
      const message=results.length?{role:'assistant',content:'Read: '+results[0].content}:
        {role:'assistant',content:null,tool_calls:[{id:'c0',type:'function',function:{name:'read_pdf',arguments:JSON.stringify({path:'data/invoice.pdf'})}}]}
      res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({choices:[{message,finish_reason:'stop'}],usage:{prompt_tokens:10,completion_tokens:5}}))
    })
  })
  await new Promise(r=>model.listen(0,'127.0.0.1',r));t.after(()=>model.close())
  const {createAgentServer}=require(path.join(dir,'runtime.cjs'))
  const server=createAgentServer({AGENT_TOKEN:key,LOCAL_MODEL_URL:'http://127.0.0.1:'+model.address().port+'/v1/chat/completions',LOG_REQUESTS:'0'},path.join(dir,'data'))
  await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>server.close())
  const stream='BT /F1 14 Tf 72 720 Td (Invoice 4471 total 1250 EUR) Tj ET'
  const objs=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R] /Count 1 >>','<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>','<< /Length '+stream.length+' >>\nstream\n'+stream+'\nendstream','<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>']
  let pdf='%PDF-1.4\n';const at=[];objs.forEach((o,i)=>{at.push(pdf.length);pdf+=(i+1)+' 0 obj\n'+o+'\nendobj\n'})
  const x=pdf.length;pdf+='xref\n0 6\n0000000000 65535 f \n'+at.map(o=>String(o).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n'+x+'\n%%EOF\n'
  const reply=await (await fetch('http://127.0.0.1:'+server.address().port+'/chat',{method:'POST',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},
    body:JSON.stringify({message:'What is the total?',attachments:[{name:'invoice.pdf',type:'application/pdf',data:Buffer.from(pdf).toString('base64')}]})})).json()
  assert.match(reply.answer,/Read: data\/invoice\.pdf · 1 page[\s\S]*Invoice 4471 total 1250 EUR/)
})
test('a deployed agent hands parts to specialists that work at the same time, as in the test panel',async t=>{
  const files=builder()(remote.deploymentSpec(project({code:false,extensions:{specialists:2,depth:1}})),'x',{})
  const dir=write(files)
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:5}))
  // Each specialist's first request waits until both have asked: the run only finishes if they work together.
  let waiting=0,release;const both=new Promise(r=>release=r)
  const model=http.createServer((req,res)=>{
    let body='';req.on('data',c=>body+=c);req.on('end',async()=>{
      const r=JSON.parse(body),role=/Your specialist role: (\w+)/.exec(r.messages[0].content)?.[1],results=r.messages.filter(m=>m.role==='tool')
      const call=(id,args)=>({id,type:'function',function:{name:'spawn_agent',arguments:JSON.stringify(args)}})
      let message
      if(role){if(++waiting===2)release();await Promise.race([both,new Promise(ok=>setTimeout(ok,5000))]);message={role:'assistant',content:role+' report'}}
      else message=results.length?{role:'assistant',content:'Combined: '+results.map(m=>/(North|South) report/.exec(m.content)?.[0]).join(', ')}:
        {role:'assistant',content:null,tool_calls:[call('a',{role:'North',task:'Research the north.',files:[]}),call('b',{role:'South',task:'Research the south.',files:[]})]}
      res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({choices:[{message,finish_reason:'stop'}],usage:{prompt_tokens:10,completion_tokens:5}}))
    })
  })
  await new Promise(r=>model.listen(0,'127.0.0.1',r));t.after(()=>model.close())
  const {createAgentServer}=require(path.join(dir,'runtime.cjs'))
  const server=createAgentServer({AGENT_TOKEN:key,LOCAL_MODEL_URL:'http://127.0.0.1:'+model.address().port+'/v1/chat/completions',LOG_REQUESTS:'0'},path.join(dir,'data'))
  await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>server.close())
  const reply=await (await fetch('http://127.0.0.1:'+server.address().port+'/chat',{method:'POST',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify({message:'Compare the regions.'})})).json()
  assert.equal(waiting,2)
  assert.equal(reply.answer,'Combined: North report, South report')
})

test('a deployed autonomous agent reads a message the chat adds while it works',async t=>{
  const spec=remote.deploymentSpec(project({code:false}))
  const dir=write(builder()(spec,'x'))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:5}))
  const model=http.createServer((req,res)=>{
    let body='';req.on('data',c=>body+=c);req.on('end',async()=>{
      const r=JSON.parse(body),results=r.messages.filter(m=>m.role==='tool')
      // The first step takes a moment, so the chat's message arrives before the second.
      if(!results.length)await new Promise(r=>setTimeout(r,400))
      const added=JSON.stringify(r.messages).includes('Use metres')
      const message=results.length?{role:'assistant',content:added?'Heights in metres.':'Heights in feet.'}:
        {role:'assistant',content:null,tool_calls:[{id:'c0',type:'function',function:{name:'list_files',arguments:'{}'}}]}
      res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({choices:[{message,finish_reason:'stop'}],usage:{prompt_tokens:10,completion_tokens:5}}))
    })
  })
  await new Promise(r=>model.listen(0,'127.0.0.1',r));t.after(()=>model.close())
  const {createAgentServer}=require(path.join(dir,'runtime.cjs'))
  const server=createAgentServer({AGENT_TOKEN:key,LOCAL_MODEL_URL:'http://127.0.0.1:'+model.address().port+'/v1/chat/completions',LOG_REQUESTS:'0'},path.join(dir,'data'))
  await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>server.close())
  const url='http://127.0.0.1:'+server.address().port,headers={Authorization:'Bearer '+key,'Content-Type':'application/json'}
  const res=await fetch(url+'/chat',{method:'POST',headers,body:JSON.stringify({message:'List the heights',stream:true})})
  const lines=[];let buffer=''
  for await(const chunk of res.body.pipeThrough(new TextDecoderStream())){
    buffer+=chunk;const parts=buffer.split('\n');buffer=parts.pop()
    for(const part of parts.filter(Boolean)){
      const line=JSON.parse(part);lines.push(line)
      if(line.act==='run'){
        // Another chat cannot add to this task; this one can.
        assert.equal((await fetch(url+'/chat',{method:'POST',headers,body:JSON.stringify({action:'steer',run:'0'.repeat(24),text:'x'})})).status,404)
        assert.equal((await fetch(url+'/chat',{method:'POST',headers,body:JSON.stringify({action:'steer',run:line.run,text:'Use metres'})})).status,200)
      }
    }
  }
  assert.ok(lines.some(l=>l.act==='run'))
  assert.equal(lines.at(-1).answer,'Heights in metres.')
})
test('a deployed agent says why the model provider refused, without its error text',async t=>{
  const dir=write(builder()(remote.deploymentSpec(project({code:false})),'x',{}))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:5}))
  let status=402
  const model=http.createServer((req,res)=>{req.resume();req.on('end',()=>{res.writeHead(status,{'Content-Type':'application/json'});res.end(JSON.stringify({error:{message:'Credits depleted for private@example.com'}}))})})
  await new Promise(r=>model.listen(0,'127.0.0.1',r));t.after(()=>model.close())
  const {createAgentServer}=require(path.join(dir,'runtime.cjs'))
  const server=createAgentServer({AGENT_TOKEN:key,LOCAL_MODEL_URL:'http://127.0.0.1:'+model.address().port+'/v1/chat/completions',LOG_REQUESTS:'0'},path.join(dir,'data'))
  await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>server.close())
  const ask=async()=>{const r=await fetch('http://127.0.0.1:'+server.address().port+'/chat',{method:'POST',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify({message:'Hello'})});return [r.status,(await r.json()).error]}
  let [code,error]=await ask()
  assert.equal(code,502)
  assert.match(error,/out of credits/)
  assert.doesNotMatch(error,/private@example\.com/)
  status=429;[code,error]=await ask()
  assert.match(error,/request limit or quota/)
})

test('a deployed chat has no time limit by default, and a model call that never answers is stopped by MODEL_TIMEOUT',{timeout:120000},async t=>{
  const spec=remote.deploymentSpec(project({code:false}))
  const dir=write(builder()(spec,'x'))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:5}))
  const held=[]
  const model=http.createServer((req,res)=>{held.push(res)})
  await new Promise(r=>model.listen(0,'127.0.0.1',r));t.after(()=>{held.forEach(r=>r.destroy());model.close()})
  const {createAgentServer}=require(path.join(dir,'runtime.cjs'))
  const server=createAgentServer({AGENT_TOKEN:key,LOCAL_MODEL_URL:'http://127.0.0.1:'+model.address().port+'/v1/chat/completions',MODEL_TIMEOUT:'10',LOG_REQUESTS:'0'},path.join(dir,'data'))
  await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>server.close())
  const started=Date.now()
  const res=await fetch('http://127.0.0.1:'+server.address().port+'/chat',{method:'POST',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify({message:'hi'})})
  assert.equal(res.status,502)
  assert.match((await res.json()).error,/MODEL_TIMEOUT/)
  assert.ok(Date.now()-started>=9000)
  assert.throws(()=>createAgentServer({AGENT_TOKEN:key,MODEL_TIMEOUT:'5'},path.join(dir,'data')),/MODEL_TIMEOUT/)
})
