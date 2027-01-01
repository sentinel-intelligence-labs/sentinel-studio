const test=require('node:test')
const assert=require('node:assert/strict')
const net=require('node:net')
const createWorkflow=require('../web/runtime/engine')
const {deploymentSpec,sendAction,runConversation}=require('../web/runtime/remote')

const signal=()=>new AbortController().signal
function project(action){
 return {id:'p',name:'Notify',nodes:[{id:'i',type:'input'},{id:'a',type:'agent',name:'Writer',model:'claude:claude-haiku-5-5',instructions:'Write'},
   {id:'s',type:'action',name:'Post update',value:'Slack message',credential:'TEAM_SLACK',...action},{id:'o',type:'output'}],edges:[['i','a'],['a','s'],['s','o']]}
}

test('actions ask before sending, send the edited text, and stop when declined',async()=>{
 const sent=[]
 const hooks={signal:signal(),generate:async()=>'Draft update',action:async(n,text)=>{sent.push([n.value,text]);return {answer:'Posted to Slack.'}}}
 let it=createWorkflow(project()).execute('go',new Map(),hooks)
 let r=await it.next()
 assert.equal(r.done,false)
 assert.equal(r.value.draft,'Draft update')
 assert.equal(r.value.action,'Slack message')
 assert.match(r.value.prompt,/Send this Slack message\?/)
 assert.deepEqual(sent,[])
 r=await it.next({approved:true,text:'Edited update'})
 assert.equal(r.done,true)
 assert.deepEqual(sent,[['Slack message','Edited update']])
 assert.match(r.value.answer,/Edited update\n\nPosted to Slack\./)
 it=createWorkflow(project()).execute('go',new Map(),hooks)
 await it.next()
 r=await it.next({approved:false})
 assert.match(r.value.answer,/Declined/)
 assert.equal(sent.length,1)
 const auto=await createWorkflow(project({confirm:false})).execute('go',new Map(),hooks).next()
 assert.equal(auto.done,true)
 assert.deepEqual(sent[1],['Slack message','Draft update'])
})

test('a message that is sent leaves out source marks, stays readable when sending fails, and needs no destination in a test',async()=>{
 const p=project({confirm:false,credential:'',value:'Email'})
 p.nodes.splice(1,0,{id:'k',type:'knowledge',name:'Notes',value:'The launch is on Friday.'})
 p.edges.push(['k',p.nodes.find(n=>n.type==='agent').id])
 const generate=async()=>'Launch on Friday [Notes · 1]. Regards, [Your Name]'
 assert.throws(()=>createWorkflow(p).plan(),/mailbox/)
 assert.ok(createWorkflow(p).plan({draft:true}))
 let sent
 const tried=await createWorkflow(p).execute('go',new Map(),{signal:signal(),generate,draft:true,action:async(n,text)=>{sent=text;return {answer:createWorkflow.notSent}}}).next()
 assert.equal(sent,'Launch on Friday. Regards, [Your Name]')
 assert.match(tried.value.answer,/Launch on Friday[^]*not sent\.$/)
 // A note about a missing source is for the writer, not for the person who gets the message.
 const noted=structuredClone(p);noted.nodes.find(n=>n.type==='agent').requireEvidence=true
 await createWorkflow(noted).execute('go',new Map(),{signal:signal(),generate:async()=>'Launch on Friday.',draft:true,action:async(n,text)=>{sent=text;return {answer:'Sent'}}}).next()
 assert.equal(sent,'Launch on Friday.')
 const failing=createWorkflow(p).execute('go',new Map(),{signal:signal(),generate,draft:true,action:async()=>{throw Error('Could not reach the mail server.')}}).next()
 await assert.rejects(failing,e=>e.message==='Could not reach the mail server.'&&e.unsent.startsWith('Launch on Friday.'))
 // A published agent shows the message with the reason.
 const spec={...deploymentSpec({...p,nodes:p.nodes.map(n=>n.type==='action'?{...n,credential:'MAIL',to:'a@example.com',subject:'Hi'}:n)}),threads:new Map(),pending:new Map()}
 const reply=await runConversation(spec,{message:'go'},signal(),generate,{STUDIO_HTTP_KEY_MAIL:'smtp://bot%40example.com:secret-password@127.0.0.1:9'})
 assert.match(reply.answer,/^Launch on Friday\. Regards, \[Your Name\]\n\n\*\*Not sent\.\*\* Could not reach the mail server 127\.0\.0\.1\.$/)
 assert.equal(reply.unsent,'Could not reach the mail server 127.0.0.1.')
})

test('actions are validated and deploy with their connection requirement',()=>{
 for(const [change,msg] of [[{value:'Fax'},/Choose what/],[{credential:'bad name'},/connection/],[{value:'Email',credential:''},/mailbox/],[{value:'Email',to:'nobody',subject:'Hi'},/recipient/],[{value:'Email',to:'a@b.co',subject:''},/subject/]]){
   assert.throws(()=>createWorkflow(project(change)).plan(),msg)
 }
 const spec=deploymentSpec(project({value:'Email',to:'ops@example.com',subject:'Daily update',confirm:false}))
 const action=spec.project.nodes.find(n=>n.type==='action')
 assert.deepEqual({value:action.value,credential:action.credential,to:action.to,subject:action.subject,confirm:action.confirm},{value:'Email',credential:'TEAM_SLACK',to:'ops@example.com',subject:'Daily update',confirm:false})
 assert.ok(spec.requirements.includes('STUDIO_HTTP_KEY_TEAM_SLACK'))
 const sub={id:'sub',name:'Sub',nodes:project().nodes,edges:project().edges}
 const lead={id:'m',name:'Main',library:{sub},nodes:[{id:'i',type:'input'},{id:'l',type:'agent',name:'Lead',model:'claude:claude-haiku-5-5',instructions:'x',toolMode:'Automatic'},{id:'t',type:'tool',name:'Run sub',value:'Workflow',flow:'sub'},{id:'o',type:'output'}],edges:[['i','l'],['t','l'],['l','o']]}
 assert.throws(()=>createWorkflow(lead).plan(),/approval/)
})

test('Slack, Teams and webhook actions post to their saved URLs only',async t=>{
 const calls=[]
 t.mock.method(globalThis,'fetch',async(url,options)=>{calls.push([String(url),JSON.parse(options.body)]);return new Response('ok')})
 const env={STUDIO_HTTP_KEY_S:'https://hooks.slack.com/services/T/B/X',STUDIO_HTTP_KEY_T:'https://prod-1.westus.logic.azure.com/workflows/abc',STUDIO_HTTP_KEY_W:'https://hooks.zapier.com/hooks/catch/1/x',STUDIO_HTTP_KEY_BAD:'https://evil.example.com/hook'}
 assert.equal((await sendAction(env,{name:'S',value:'Slack message',credential:'s'},'Hello',signal())).answer,'Posted to Slack.')
 assert.deepEqual(calls[0],['https://hooks.slack.com/services/T/B/X',{text:'Hello'}])
 await sendAction(env,{name:'T',value:'Teams message',credential:'T'},'Hi team',signal())
 assert.equal(calls[1][1].attachments[0].content.body[0].text,'Hi team')
 await sendAction(env,{name:'W',value:'Webhook',credential:'W'},'{"priority":"high","title":"Refund"}',signal())
 assert.deepEqual(calls[2][1].data,{priority:'high',title:'Refund'})
 await assert.rejects(sendAction(env,{name:'S',value:'Slack message',credential:'BAD'},'x',signal()),/hooks\.slack\.com/)
 await assert.rejects(sendAction(env,{name:'S',value:'Slack message',credential:'MISSING'},'x',signal()),/Save the MISSING connection/)
 t.mock.method(globalThis,'fetch',async()=>new Response('no',{status:404}))
 await assert.rejects(sendAction(env,{name:'S',value:'Slack message',credential:'S'},'x',signal()),/HTTP 404/)
 assert.equal(calls.length,3)
})

test('a mailbox is saved only after its mail server accepts it, and channels are saved by address',async t=>{
 const lines=[]
 let ways='LOGIN XOAUTH2',accept=true
 const server=net.createServer(socket=>{
   socket.on('error',()=>{})
   let step=0
   socket.write('220 test ESMTP\r\n')
   socket.on('data',chunk=>{
     for(const line of String(chunk).split('\r\n').filter(Boolean)){
       lines.push(line)
       if(line.startsWith('EHLO'))socket.write('250-test\r\n250 AUTH '+ways+'\r\n')
       else if(line==='AUTH LOGIN'){step=1;socket.write('334 VXNlcm5hbWU6\r\n')}
       else if(step===1){step=2;socket.write('334 UGFzc3dvcmQ6\r\n')}
       else if(step===2||line.startsWith('AUTH PLAIN')){step=0;socket.write(accept?'235 ok\r\n':'535 5.7.8 Bad credentials\r\n')}
       else if(line==='QUIT')socket.end('221 bye\r\n')
       else socket.write('250 ok\r\n')
     }
   })
 })
 await new Promise(r=>server.listen(0,'127.0.0.1',r))
 t.after(()=>server.close())
 const dir=require('node:fs').mkdtempSync(require('node:path').join(require('node:os').tmpdir(),'mailbox-'))
 t.after(()=>require('node:fs').rmSync(dir,{recursive:true,force:true}))
 const values=new Map(),keys={get:k=>values.get(k),list:()=>[...values.keys()],change:async(action,k,v)=>{action==='save'?values.set(k,v):values.delete(k)}}
 const store=require('../backend/connections').connections(dir,keys,{})
 const mail={action:'mail-save',address:'bot@example.com',password:'abcd efgh ijkl mnop',server:'127.0.0.1:'+server.address().port}
 const saved=await store.change(mail)
 assert.equal(saved.saved,'EXAMPLE')
 assert.deepEqual(saved.credentials,[{name:'EXAMPLE',header:'',kind:'email',account:'bot@example.com'}])
 assert.ok(!JSON.stringify(saved).includes('abcd'))
 assert.ok(lines.includes(Buffer.from('abcdefghijklmnop').toString('base64')))
 assert.ok(!lines.some(l=>/^(MAIL|RCPT|DATA)/.test(l)),'nothing is sent')
 // The saved mailbox is what an action sends from.
 ways='PLAIN'
 const sent=await sendAction(store.env(),{name:'E',value:'Email',credential:'EXAMPLE',to:'a@example.com',subject:'Hi'},'x',signal()).catch(e=>e.message)
 assert.ok(lines.includes('MAIL FROM:<bot@example.com>'),sent)
 accept=false
 await assert.rejects(store.change({...mail,address:'other@example.com'}),/app password[^]*535/)
 assert.equal(values.size,1)
 accept=true
 // The same address is replaced; another one gets its own name.
 assert.equal((await store.change(mail)).saved,'EXAMPLE')
 assert.equal((await store.change({...mail,address:'other@example.com'})).saved,'EXAMPLE_2')
 await assert.rejects(store.change({...mail,address:'nobody'}),/email address/)
 await assert.rejects(store.change({...mail,server:'smtp://x'}),/mail server/)
 const hook=await store.change({action:'webhook-save',kind:'Slack message',url:'https://hooks.slack.com/services/T/B/secret',name:'Support channel'})
 assert.equal(hook.saved,'SUPPORT_CHANNEL')
 assert.deepEqual(hook.credentials.at(-1),{name:'SUPPORT_CHANNEL',header:'',kind:'slack',host:'hooks.slack.com'})
 await assert.rejects(store.change({action:'webhook-save',kind:'Slack message',url:'https://example.com/x'}),/hooks\.slack\.com/)
})

test('email actions speak SMTP with fixed recipients and a deployed agent sends after review',async t=>{
 const sessions=[]
 const server=net.createServer(socket=>{
   socket.on('error',()=>{}) // The reader may hang up first.
   const log=[];sessions.push(log)
   let data=false,buffer=''
   socket.write('220 test ESMTP\r\n')
   socket.on('data',chunk=>{
     buffer+=chunk
     let i
     while((i=buffer.indexOf('\r\n'))>=0){
       const line=buffer.slice(0,i);buffer=buffer.slice(i+2)
       log.push(line)
       if(data){if(line==='.'){data=false;socket.write('250 queued\r\n')}continue}
       if(line.startsWith('EHLO'))socket.write('250-test\r\n250 AUTH PLAIN\r\n')
       else if(line.startsWith('AUTH'))socket.write('235 ok\r\n')
       else if(line==='DATA'){data=true;socket.write('354 go\r\n')}
       else if(line==='QUIT'){socket.write('221 bye\r\n');socket.end()}
       else socket.write('250 ok\r\n')
     }
   })
 })
 await new Promise(r=>server.listen(0,'127.0.0.1',r))
 t.after(()=>server.close())
 const env={STUDIO_HTTP_KEY_MAIL:'smtp://bot%40example.com:p%40ss@127.0.0.1:'+server.address().port}
 const node={name:'Email ops',value:'Email',credential:'MAIL',to:'ops@example.com, lead@example.com',subject:'Café update'}
 assert.equal((await sendAction(env,node,'Résumé line\nSecond line',signal())).answer,'Email sent to ops@example.com, lead@example.com.')
 const log=sessions[0]
 assert.equal(log.find(l=>l.startsWith('AUTH')),'AUTH PLAIN '+Buffer.from('\0bot@example.com\0p@ss').toString('base64'))
 assert.ok(log.includes('MAIL FROM:<bot@example.com>'))
 assert.ok(log.includes('RCPT TO:<ops@example.com>')&&log.includes('RCPT TO:<lead@example.com>'))
 assert.ok(log.includes('Subject: =?UTF-8?B?'+Buffer.from('Café update').toString('base64')+'?='))
 const bodyStart=log.indexOf('')+1
 assert.equal(Buffer.from(log.slice(bodyStart,log.indexOf('.')).join(''),'base64').toString(),'Résumé line\nSecond line')
 await assert.rejects(sendAction({STUDIO_HTTP_KEY_MAIL:'smtp://u:p@mail.example.com:25'},{...node,to:'x'},'hi',signal()),/from=/)
 await assert.rejects(sendAction({STUDIO_HTTP_KEY_MAIL:'smtp://u:p@mail.example.com:25?from=a@example.com'},{...node,to:'x'},'hi',signal()),/recipients/)
 await assert.rejects(sendAction({STUDIO_HTTP_KEY_MAIL:'https://mail.example.com'},node,'hi',signal()),/smtps:\/\//)
 // The same action through a deployed agent pauses for review, then sends.
 const spec={...deploymentSpec({name:'Mailer',nodes:[{id:'i',type:'input'},{id:'f',type:'function',name:'Prepare',steps:[{op:'Trim'}]},{id:'e',type:'action',...node},{id:'o',type:'output'}],edges:[['i','f'],['f','e'],['e','o']]}),threads:new Map(),pending:new Map()}
 const paused=await runConversation(spec,{message:'  Status: all good  '},signal(),async()=>'unused',env)
 assert.equal(paused.draft,'Status: all good')
 assert.equal(sessions.length,1)
 const done=await runConversation(spec,{review:paused.review,approved:true,text:'Status: all good!'},signal(),async()=>'unused',env)
 assert.match(done.answer,/Email sent/)
 assert.equal(sessions.length,2)
})
