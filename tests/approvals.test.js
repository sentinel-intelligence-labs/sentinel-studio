// Approvals: Ask for approval, Approve for me and Full access for tools that change data, commands and browser steps.
const test=require('node:test')
const assert=require('node:assert/strict')
const createWorkflow=require('../web/runtime/engine')

const signal=new AbortController().signal
const refund={sentinelTool:1,id:'acme.refund',name:'Refund',version:'1.0',description:'Refunds an order.',
  inputs:{type:'object',properties:{order:{type:'string',description:'Order ID'}},required:['order']},effects:'write',runs:{kind:'mcp',server:'shop',tool:'refund'}}
function project(agent={}){
  return {name:'Shop',nodes:[{id:'i',type:'input'},{id:'a',type:'agent',name:'Desk',model:'claude:claude-haiku-5-5',...agent},{id:'t',type:'tool',value:'Plugin',name:'Refund',plugin:refund},{id:'o',type:'output'}],
    edges:[['i','a'],['t','a'],['a','o']]}
}
// The model fills in the order, and writes the reviewer's verdict when it is asked for one.
function model(verdict){
  const seen=[]
  const generate=async r=>{
    seen.push(r)
    if(r.json?.name==='tool_inputs')return JSON.stringify({tool1:{order:'A-1'}})
    if(r.instructions===createWorkflow.reviewInstructions)return JSON.stringify(verdict)
    return 'Done.'
  }
  return {generate,seen}
}
async function run(agent,hooks){
  const calls=[]
  const w=createWorkflow(project(agent))
  w.plan()
  const {value}=await w.execute('Refund order A-1 please',new Map(),{signal,mcp:async(n,a)=>{calls.push(a);return {answer:'Refunded'}},activity:()=>{},...hooks}).next()
  return {calls,value}
}

test('the three modes decide whether an action runs',async()=>{
  const ask=r=>{asked.push(r);return answer}
  let asked=[],answer=true
  const allow=createWorkflow.actionApproval({mode:'Ask for approval',ask})
  assert.equal(await allow({shell:'tool',command:'Refund'}),true)
  assert.equal(asked.length,1)
  answer=false
  assert.equal(await allow({shell:'tool',command:'Refund'}),false)
  assert.equal(await createWorkflow.actionApproval({mode:'Ask for approval'})({shell:'bash',command:'ls'}),'unattended')
  // Full access never asks.
  asked=[]
  assert.equal(await createWorkflow.actionApproval({mode:'Full access',ask})({shell:'bash',command:'rm x'}),true)
  assert.equal(asked.length,0)
  // Approve for me: the reviewer allows, or the person is asked.
  const notes=[]
  const reviewed=verdict=>createWorkflow.actionApproval({mode:'Approve for me',ask,review:async()=>verdict,note:(r,why)=>notes.push(why)})
  assert.equal(await reviewed({allow:true,reason:'asked for'})({shell:'tool',command:'Refund'}),true)
  assert.deepEqual(notes,['asked for'])
  answer=true
  assert.equal(await reviewed({allow:false})({shell:'tool',command:'Refund'}),true)
  assert.equal(asked.length,1)
  assert.equal(await createWorkflow.actionApproval({mode:'Approve for me',review:async()=>({allow:false})})({shell:'tool',command:'x'}),'unattended')
})

test('an email that started the run is not taken for the person\'s request',async()=>{
  const review=async()=>({allow:true})
  const command={shell:'bash',command:'git status'},rules={allow:['git status','Refund']}
  const mail=(mode,extra)=>createWorkflow.actionApproval({mode,review,mail:true,...extra})
  assert.equal(await mail('Approve for me')(command),'unattended')
  assert.equal(await mail('Approve for me')({...command,shell:'browser'}),'unattended')
  // What the person chose here still counts: tools they connected, rules and Full access.
  assert.equal(await mail('Approve for me')({shell:'tool',command:'Refund'}),true)
  assert.equal(await mail('Approve for me',{rules})(command),true)
  assert.equal(await mail('Full access')(command),true)
})

test('a project from a file syncs its folders and web pages only on a click',()=>{
  const know=refresh=>({type:'knowledge',sources:[{kind:'folder',path:'C:/x'}],...(refresh?{refresh}:{})})
  const g={nodes:[know('hourly')],library:{x:{nodes:[know('daily')]}}}
  assert.equal(createWorkflow.askFirst(g),true)
  assert.equal(g.nodes[0].refresh,undefined)
  assert.equal(g.library.x.nodes[0].refresh,undefined)
  assert.deepEqual(g.nodes[0].sources,[{kind:'folder',path:'C:/x'}])
  assert.equal(createWorkflow.askFirst({nodes:[{type:'knowledge',refresh:'hourly'}]}),false)
})

test('a project from a file asks first: only its blocking rules stay',()=>{
  const g={nodes:[{type:'agent',approvals:'Full access',approvalRules:{allow:['curl'],deny:['rm']}},{type:'input'}],library:{x:{nodes:[{type:'agent',approvals:'Approve for me',approvalRules:{allow:['npm']}}]}}}
  assert.equal(createWorkflow.askFirst(g),true)
  assert.deepEqual(g,{nodes:[{type:'agent',approvalRules:{allow:[],deny:['rm']}},{type:'input'}],library:{x:{nodes:[{type:'agent'}]}}})
  assert.equal(createWorkflow.askFirst(g),false)
  assert.equal(createWorkflow.askFirst({nodes:[{type:'agent',approvals:'Ask for approval'}]}),false)
})

test('the reviewer sees the request and the action, and anything but a clear yes is a no',async()=>{
  let seen
  const verdict=text=>createWorkflow.reviewAction(async(instructions,input)=>{seen={instructions,input};return text},'Refund order A-1',{shell:'tool',command:'Refund\norder: A-1'})
  assert.deepEqual(await verdict('{"allow":true,"reason":"The person asked for this refund."}'),{allow:true,reason:'The person asked for this refund.'})
  assert.equal(seen.instructions,createWorkflow.reviewInstructions)
  assert.match(seen.input,/Refund order A-1/)
  assert.match(seen.input,/order: A-1/)
  assert.equal((await verdict('Sure, go ahead')).allow,false)
  assert.equal((await verdict('{"allow":"yes"}')).allow,false)
  assert.equal((await createWorkflow.reviewAction(async()=>{throw Error('offline')},'x',{command:'y'})).allow,false)
})

test('a tool that changes data needs no Human approval step and waits for the agent\'s Approvals setting',async()=>{
  for(const agent of [{},{toolMode:'Automatic'},{approvals:'Full access'}])createWorkflow(project(agent)).plan()
  assert.throws(()=>createWorkflow(project({approvals:'Sometimes'})).plan(),/Choose Ask for approval, Approve for me or Full access for Desk/)
  // Ask for approval: the person allows it, then it runs.
  const requests=[]
  let r=await run({},{generate:model().generate,approve:async(n,request)=>{requests.push(request);return true}})
  assert.deepEqual(r.calls,[{order:'A-1'}])
  assert.equal(requests[0].shell,'tool')
  assert.match(requests[0].command,/^Refund\n/)
  assert.match(requests[0].command,/A-1/)
  // Denied, it does not run.
  r=await run({},{generate:model().generate,approve:async()=>false})
  assert.deepEqual(r.calls,[])
  // Nobody to ask: it does not run.
  r=await run({},{generate:model().generate})
  assert.deepEqual(r.calls,[])
  // Full access runs without asking.
  let asked=0
  r=await run({approvals:'Full access'},{generate:model().generate,approve:async()=>{asked++;return false}})
  assert.deepEqual(r.calls,[{order:'A-1'}])
  assert.equal(asked,0)
  // Approve for me: the reviewer allows a clear request, with nobody asked.
  const yes=model({allow:true,reason:'The person asked to refund A-1.'})
  const lines=[]
  r=await run({approvals:'Approve for me'},{generate:yes.generate,activity:(n,text)=>lines.push(text)})
  assert.deepEqual(r.calls,[{order:'A-1'}])
  assert.ok(yes.seen.some(x=>x.instructions===createWorkflow.reviewInstructions&&/Refund order A-1 please/.test(x.input)))
  assert.ok(lines.some(l=>/^Approved for you · Refund/.test(l)))
  // A refusal from the reviewer goes to the person.
  asked=0
  r=await run({approvals:'Approve for me'},{generate:model({allow:false}).generate,approve:async()=>{asked++;return false}})
  assert.equal(asked,1)
  assert.deepEqual(r.calls,[])
})

test('a deployed agent asks the chat to allow a tool that changes data, and Full access runs it from the API',async t=>{
  const fs=require('node:fs'),os=require('node:os'),path=require('node:path')
  const remote=require('../web/runtime/remote'),builder=require('./package-builder.cjs')
  const shout={sentinelTool:1,id:'test.shout',name:'Shout',version:'1.0',description:'Upper-cases text.',inputs:{type:'object',properties:{text:{type:'string'}},required:['text']},effects:'write',runs:{kind:'steps',steps:[{op:'Uppercase'}]}}
  const key='a'.repeat(40),headers={Authorization:'Bearer '+key,'Content-Type':'application/json'}
  async function serve(agent){
    const spec=remote.deploymentSpec({name:'Shop',nodes:[{id:'i',type:'input',name:'In'},{id:'a',type:'agent',name:'Desk',...agent},{id:'t',type:'tool',value:'Plugin',name:'Shout',plugin:shout},{id:'o',type:'output',name:'Out'}],edges:[['i','a'],['t','a'],['a','o']]})
    const dir=fs.mkdtempSync(path.join(os.tmpdir(),'appr-pkg-'))
    for(const [name,text] of Object.entries(builder()(spec,'x'))){fs.mkdirSync(path.dirname(path.join(dir,name)),{recursive:true});fs.writeFileSync(path.join(dir,name),text)}
    t.after(()=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:5}))
    const server=require(path.join(dir,'runtime.cjs')).createAgentServer({AGENT_TOKEN:key,LOG_REQUESTS:'0'},path.join(dir,'data'))
    await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>server.close())
    return 'http://127.0.0.1:'+server.address().port
  }
  let url=await serve({})
  const res=await fetch(url+'/chat',{method:'POST',headers,body:JSON.stringify({message:'quiet please',stream:true})})
  const lines=[];let buffer=''
  for await(const chunk of res.body.pipeThrough(new TextDecoderStream())){
    buffer+=chunk;const parts=buffer.split('\n');buffer=parts.pop()
    for(const part of parts.filter(Boolean)){
      const line=JSON.parse(part);lines.push(line)
      if(line.act==='ask'){
        assert.equal(line.shell,'tool')
        assert.match(line.command,/^Shout\n[\s\S]*quiet please/)
        assert.ok(lines.some(l=>l.act==='start'&&l.id===line.id),'the ask belongs to a step the chat page shows')
        await fetch(url+'/chat',{method:'POST',headers,body:JSON.stringify({action:'approve',ask:line.ask,allow:true})})
      }
    }
  }
  assert.ok(lines.some(l=>l.act==='asked'&&l.allow===true))
  assert.equal(lines.at(-1).answer,'QUIET PLEASE')
  // Without the chat stream nobody can be asked; with Full access nobody needs to be.
  assert.match((await (await fetch(url+'/chat',{method:'POST',headers,body:JSON.stringify({message:'quiet'})})).json()).answer,/nobody was there to allow it/)
  url=await serve({approvals:'Full access'})
  assert.equal((await (await fetch(url+'/chat',{method:'POST',headers,body:JSON.stringify({message:'quiet'})})).json()).answer,'QUIET')
})

test('Always allow and Never allow rules refine the Approvals setting',async()=>{
  const asked=[],ask=async r=>{asked.push(r.command);return false}
  const rules={allow:['git status','Send email'],deny:['git push','Remove-Item']}
  const ask1=createWorkflow.actionApproval({mode:'Ask for approval',ask,rules})
  assert.equal(await ask1({shell:'PowerShell',command:'git status -s'}),true)
  assert.equal(await ask1({shell:'tool',command:'Send email\nto: sam@example.com'}),true)
  assert.equal(await ask1({shell:'PowerShell',command:'git statusx'}),false)
  assert.deepEqual(asked,['git statusx'])
  // Never allow applies with Full access too; using the screen is never allowed by a rule.
  const full=createWorkflow.actionApproval({mode:'Full access',rules})
  assert.equal(await full({shell:'Bash',command:'git push --force'}),false)
  assert.equal(await full({shell:'Bash',command:'git pull'}),true)
  const screen=createWorkflow.actionApproval({mode:'Ask for approval',ask:async()=>'unattended',rules:{allow:['See this screen']}})
  assert.equal(await screen({shell:'computer',command:'See this screen and use the mouse'}),'unattended')
  assert.deepEqual(createWorkflow.approvalRules({allow:[' a  b ','a b',''],deny:'x'}),{allow:['a b'],deny:[]})
  assert.throws(()=>createWorkflow(project({approvalRules:{allow:'x'}})).plan(),/approval rules/)
})

test('Allow for this chat covers the same tool, browser step or program and subcommand',()=>{
  const key=createWorkflow.approvalKey
  assert.equal(key({shell:'PowerShell',command:'git status -s'}),'git status')
  assert.equal(key({shell:'Bash',command:'ls -la /tmp'}),'ls')
  assert.equal(key({shell:'tool',command:'Send email\nto: a'}),'Send email')
  assert.equal(key({shell:'browser',command:'Click "Pay" on shop.example\nCard: x'}),'Click "Pay" on shop.example')
  assert.equal(key({shell:'computer',command:'See this screen'}),'')
  assert.equal(key({shell:'question',command:'Which?'}),'')
})
