const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),http=require('node:http')
const {checkSchedules,nextRun,startSchedules,webhookMessage,deploymentSpec,createAgentServer}=require('../web/runtime/remote')
const releases=require('../backend/releases')

const local=(...parts)=>new Date(...parts).getTime()

test('schedules are checked and cleaned',()=>{
  assert.equal(checkSchedules(undefined),undefined)
  assert.deepEqual(checkSchedules([{every:'weekday',at:'08:00',message:' Brief me ',hours:3,day:2}]),[{name:'Schedule 1',every:'weekday',message:'Brief me',at:'08:00'}])
  assert.deepEqual(checkSchedules([{name:'Digest',every:'week',at:'17:30',day:'5',message:'Weekly digest'},{every:'hours',hours:'6',message:'Check'}]),
    [{name:'Digest',every:'week',message:'Weekly digest',at:'17:30',day:5},{name:'Schedule 2',every:'hours',message:'Check',hours:6}])
  for(const [bad,why] of [[[{every:'month',at:'08:00',message:'x'}],/how often/],[[{every:'day',at:'8am',message:'x'}],/HH:MM/],[[{every:'day',at:'08:00',message:' '}],/message/],
    [[{every:'hours',hours:5,message:'x'}],/every 1, 2/],[[{every:'week',at:'08:00',day:7,message:'x'}],/weekday/],[Array(11).fill({every:'day',at:'08:00',message:'x'}),/ten/]])
    assert.throws(()=>checkSchedules(bad),why)
})

test('the next run follows the schedule in local time',()=>{
  const friday=local(2026,11,25,9,30)   // Friday 25 December 2026, 09:30
  assert.equal(nextRun({every:'day',at:'08:00'},friday),local(2026,11,26,8,0))
  assert.equal(nextRun({every:'day',at:'10:15'},friday),local(2026,11,25,10,15))
  assert.equal(nextRun({every:'weekday',at:'08:00'},friday),local(2026,11,28,8,0))
  assert.equal(nextRun({every:'week',at:'10:00',day:3},friday),local(2026,11,30,10,0))
  assert.equal(nextRun({every:'week',at:'10:00',day:5},friday),local(2026,11,25,10,0))
  assert.equal(nextRun({every:'hours',hours:6},friday),local(2026,11,25,12,0))
  assert.equal(nextRun({every:'hours',hours:1},friday),local(2026,11,25,10,0))
  assert.equal(nextRun({every:'hours',hours:12},local(2026,11,25,23,0)),local(2026,11,26,0,0))
})

test('schedules run when due, then wait for the next time, until stopped',async()=>{
  let now=local(2026,11,25,7,59,59)
  const timers=[],ran=[]
  const clock={now:()=>now,setTimeout:(f,ms)=>{const t={f,at:now+ms};timers.push(t);return t},clearTimeout:t=>{const i=timers.indexOf(t);if(i>=0)timers.splice(i,1)}}
  const stop=startSchedules([{name:'Brief',every:'day',at:'08:00',message:'Brief me'}],s=>{ran.push([s.message,new Date(now).getHours()])},clock)
  assert.equal(timers.length,1)
  assert.equal(timers[0].at,local(2026,11,25,8,0))
  const fire=async()=>{const t=timers.shift();now=t.at;await t.f()}
  await fire()
  assert.deepEqual(ran,[['Brief me',8]])
  // A day away is more than the six-hour wake-up, so it wakes, checks and waits again without running.
  assert.equal(timers[0].at,local(2026,11,25,14,0))
  await fire();await fire();await fire()
  assert.equal(ran.length,1)
  await fire()
  assert.deepEqual(ran.map(r=>r[1]),[8,8])
  stop()
  assert.equal(timers.length,0)
})

test('webhooks start a run with their message, their event or their text',()=>{
  assert.equal(webhookMessage('{"message":"  Summarise the new lead  "}','application/json'),'Summarise the new lead')
  assert.match(webhookMessage('{"lead":{"name":"Ada"}}','application/json'),/^A webhook sent this event:\n\{\n "lead"/)
  assert.equal(webhookMessage('Disk almost full','text/plain'),'A webhook sent this message:\nDisk almost full')
  assert.throws(()=>webhookMessage('{oops','application/json'),/Send JSON/)
  assert.throws(()=>webhookMessage('  ','text/plain'),/Send a message/)
})

const echo=()=>({name:'Echo',nodes:[{id:'i',type:'input',name:'In'},{id:'f',type:'function',name:'Upper',steps:[{op:'Uppercase'}]},{id:'o',type:'output',name:'Out'}],edges:[['i','f'],['f','o']]})

test('schedules deploy with the project, but not with a human approval step',()=>{
  const project={...echo(),schedules:[{every:'day',at:'07:00',message:'hello'}]}
  assert.deepEqual(deploymentSpec(project).project.schedules,[{name:'Schedule 1',every:'day',message:'hello',at:'07:00'}])
  assert.equal(deploymentSpec(echo()).project.schedules,undefined)
  const review={...project,nodes:[...project.nodes.slice(0,2),{id:'r',type:'approval',name:'Review'},project.nodes[2]],edges:[['i','f'],['f','r'],['r','o']]}
  assert.throws(()=>deploymentSpec(review),/approve/)
})

test('an agent server starts runs from its secret webhook and records them as webhook runs',async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'agent-hook-'))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  fs.mkdirSync(path.join(dir,'data'))
  fs.writeFileSync(path.join(dir,'chat.html'),'<p>chat</p>')
  fs.writeFileSync(path.join(dir,'data','workflow.json'),JSON.stringify(echo()))
  const key='a'.repeat(40),admin='b'.repeat(40),hook='h'.repeat(40)
  assert.throws(()=>createAgentServer({AGENT_TOKEN:key,DEPLOY_TOKEN:admin,TRIGGER_KEY:'short'},path.join(dir,'data')),/TRIGGER_KEY/)
  assert.throws(()=>createAgentServer({AGENT_TOKEN:key,DEPLOY_TOKEN:admin,TRIGGER_KEY:key},path.join(dir,'data')),/TRIGGER_KEY/)
  const server=createAgentServer({AGENT_TOKEN:key,DEPLOY_TOKEN:admin,TRIGGER_KEY:hook},path.join(dir,'data'))
  await new Promise(r=>server.listen(0,'127.0.0.1',r))
  t.after(()=>server.close())
  const url='http://127.0.0.1:'+server.address().port
  const send=(route,body,type='application/json')=>fetch(url+route,{method:'POST',headers:{'Content-Type':type},body})
  assert.equal((await send('/hook/'+'x'.repeat(40),'{"message":"hi"}')).status,404)
  assert.equal((await fetch(url+'/hook/'+hook)).status,405)
  assert.equal((await send('/hook/'+hook,'{bad')).status,400)
  const accepted=await send('/hook/'+hook,'{"message":"new order 42"}')
  assert.equal(accepted.status,202)
  assert.deepEqual(await accepted.json(),{accepted:true})
  let lines=[]
  for(let i=0;i<50&&!lines.length;i++){
    await new Promise(r=>setTimeout(r,50))
    lines=(await (await fetch(url+'/admin/transcripts',{headers:{Authorization:'Bearer '+admin}})).text()).trim().split('\n').filter(Boolean).map(JSON.parse)
  }
  assert.equal(lines.length,1)
  assert.deepEqual([lines[0].client,lines[0].message,lines[0].answer],['webhook','new order 42','NEW ORDER 42'])
})

test('a local deployment starts from its webhook and lists the run with its schedules',async t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'studio-hooks-'))
  const handler=releases({status:()=>({models:[]})},root)
  const server=http.createServer((req,res)=>handler(req,res))
  await new Promise(r=>server.listen(0,'127.0.0.1',r))
  t.after(()=>{server.close();fs.rmSync(root,{recursive:true,force:true})})
  const origin='http://127.0.0.1:'+server.address().port
  const post=async body=>(await fetch(origin+'/releases',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify(body)})).json()
  const made=await post({action:'publish',project:{...echo(),schedules:[{name:'Morning',every:'day',at:'07:00',message:'good morning'}]}})
  assert.equal(made.schedules[0].name,'Morning')
  assert.ok(Date.parse(made.schedules[0].next)>Date.now())
  const route=key=>origin+'/apps/'+made.id+'/hook/'+key
  assert.equal((await fetch(route('x'.repeat(32)),{method:'POST',body:'hi'})).status,404)
  const on=await post({action:'hook',id:made.id,revision:made.revision})
  assert.match(on.hook,/^[\w-]{32}$/)
  assert.equal((await fetch(route(on.hook),{method:'POST',headers:{Origin:'https://example.com'},body:'hi'})).status,403)
  assert.equal((await fetch(route(on.hook),{method:'POST',headers:{'Content-Type':'text/plain'},body:'ship it'})).status,202)
  let runs=[]
  for(let i=0;i<50&&!runs.length;i++){
    await new Promise(r=>setTimeout(r,50))
    runs=(await post({action:'list'})).items[0].runs
  }
  assert.equal(runs[0].source,'Webhook')
  assert.equal(runs[0].answer,'A WEBHOOK SENT THIS MESSAGE:\nSHIP IT')
  const paused=await post({action:'pause',id:made.id,revision:on.revision})
  assert.equal(paused.schedules[0].next,null)
  assert.equal((await fetch(route(on.hook),{method:'POST',body:'again'})).status,409)
  const off=await post({action:'unhook',id:made.id,revision:paused.revision})
  assert.equal(off.hook,undefined)
})
