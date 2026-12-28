// Triggers: a new file in a folder or a new email starts a run of a live agent.
const test=require('node:test'),assert=require('node:assert/strict')
const fs=require('node:fs'),os=require('node:os'),path=require('node:path')
const {checkTriggers,startTriggers,triggerState}=require('../web/runtime/triggers')
const remote=require('../web/runtime/remote')

const temp=t=>{const dir=fs.mkdtempSync(path.join(os.tmpdir(),'triggers-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:5}));return dir}
const until=async(check,ms=8000)=>{const end=Date.now()+ms;while(Date.now()<end){const v=await check();if(v)return v;await new Promise(r=>setTimeout(r,25))}throw Error('Timed out')}
const memory=()=>{const data={};return {data,get:k=>data[k],set:(k,v)=>{data[k]=JSON.parse(JSON.stringify(v))}}}

test('triggers are checked and get clear names and messages',()=>{
  assert.deepEqual(checkTriggers([{kind:'folder',folder:'C:\\Invoices'},{kind:'email',service:'google',words:' invoice '}]),[
    {name:'New file',kind:'folder',message:'A new file arrived. Work on it.',folder:'C:\\Invoices'},
    {name:'New email 2',kind:'email',message:'A new email arrived. Work on it.',service:'google',words:'invoice'}])
  assert.throws(()=>checkTriggers([{kind:'sms'}]),/what starts trigger 1/)
  assert.throws(()=>checkTriggers([{kind:'folder',folder:'invoices'}]),/full path of the folder/)
  assert.throws(()=>checkTriggers([{kind:'email',service:'yahoo'}]),/Gmail, Outlook or another mailbox/)
  assert.throws(()=>checkTriggers([{name:'A',kind:'folder'},{name:'a',kind:'folder'}]),/its own name/)
  assert.throws(()=>checkTriggers(Array(11).fill({kind:'folder'})),/up to ten/)
})

test('a folder trigger runs once for each new file, after it stops changing, and remembers it',async t=>{
  const dir=temp(t),runs=[],state=memory()
  fs.writeFileSync(path.join(dir,'old.csv'),'a,b\n1,2\n')
  const start=()=>startTriggers([{name:'Inbox',kind:'folder',folder:dir,message:'Total it.'}],r=>{runs.push(r)},{state,seconds:{folder:0.05}})
  let stop=start()
  await until(()=>state.get('folder:Inbox'))
  fs.writeFileSync(path.join(dir,'new.csv'),'a,b\n3,4\n')
  fs.writeFileSync(path.join(dir,'draft.tmp'),'x')
  fs.writeFileSync(path.join(dir,'photo.raw'),'x')
  await until(()=>runs.length===2)
  await new Promise(r=>setTimeout(r,200))
  stop()
  const file=runs.find(r=>r.attachments)
  assert.equal(file.message,'Total it.\n\nNew file: new.csv')
  assert.deepEqual(file.attachments,[{name:'new.csv',type:'text/csv',data:Buffer.from('a,b\n3,4\n').toString('base64')}])
  assert.equal(file.source,'Inbox · new.csv')
  assert.match(runs.find(r=>r.error).error,/photo\.raw is not a file type the agent can read/)
  assert.equal(runs.length,2,'old files, temporary files and handled files are not run')
  // After a restart, handled files stay handled; a changed file runs again.
  stop=start()
  fs.writeFileSync(path.join(dir,'new.csv'),'a,b\n5,6\n')
  await until(()=>runs.length===3)
  stop()
  assert.match(runs[2].attachments[0].data,new RegExp(Buffer.from('a,b\n5,6\n').toString('base64').slice(0,8)))
})

test('progress is saved to a file and read back',t=>{
  const file=path.join(temp(t),'sub','triggers.json')
  triggerState(file).set('folder:A',{seen:{'a.txt':'1:2'}})
  assert.deepEqual(triggerState(file).get('folder:A'),{seen:{'a.txt':'1:2'}})
})

test('an email trigger runs for each new Gmail or Outlook email with its words',async t=>{
  const original=global.fetch,asked=[]
  t.after(()=>{global.fetch=original})
  const gmail=(id,at,subject,body)=>({id,internalDate:String(at),snippet:'',payload:{headers:[{name:'From',value:'Anna <anna@example.com>'},{name:'To',value:'desk@example.com'},{name:'Subject',value:subject}],mimeType:'text/plain',body:{data:Buffer.from(body).toString('base64url')}}})
  global.fetch=async(url)=>{
    url=String(url);asked.push(url)
    if(url.includes('oauth2')||url.includes('/token'))return Response.json({access_token:'a',expires_in:3600})
    if(url.includes('/gmail/v1/users/me/messages?'))return Response.json({messages:[{id:'m2'},{id:'m1'}]})
    if(url.includes('/messages/m1'))return Response.json(gmail('m1',2000,'Invoice 7','Please pay invoice 7.'))
    if(url.includes('/messages/m2'))return Response.json(gmail('m2',3000,'Lunch','See you at noon.'))
    if(url.includes('graph.microsoft.com'))return Response.json({value:[{id:'o1',subject:'Invoice 9',from:{emailAddress:{name:'Bo',address:'bo@example.com'}},toRecipients:[],receivedDateTime:'2026-12-24T10:00:00Z',body:{content:'Invoice 9 is due.'}}]})
    throw Error('unexpected '+url)
  }
  const env={STUDIO_GOOGLE_CLIENT_ID:'c',STUDIO_GOOGLE_CLIENT_SECRET:'s',STUDIO_GOOGLE_REFRESH_TOKEN:'r',STUDIO_MICROSOFT_CLIENT_ID:'m',STUDIO_MICROSOFT_REFRESH_TOKEN:'r'}
  const state=memory(),runs=[]
  state.set('email:Mail',{since:1000,ids:[]});state.set('email:Work',{since:Date.parse('2026-12-24T09:00:00Z'),ids:[]})
  const stop=startTriggers(checkTriggers([{name:'Mail',kind:'email',service:'google',words:'invoice',message:'File it.'},{name:'Work',kind:'email',service:'microsoft'}]),r=>{runs.push(r)},{state,env,seconds:{email:0.05}})
  await until(()=>runs.length===2&&state.get('email:Mail').ids.length===2)
  await new Promise(r=>setTimeout(r,200))
  stop()
  const mail=runs.find(r=>r.source.startsWith('Mail'))
  assert.equal(mail.source,'Mail · Invoice 7')
  assert.match(mail.message,/^File it\.\n\nFrom: Anna <anna@example\.com>\nTo: desk@example\.com\nDate: .+\nSubject: Invoice 7\n\nPlease pay invoice 7\.$/)
  assert.match(runs.find(r=>r.source.startsWith('Work')).message,/^A new email arrived\. Work on it\.\n\nFrom: Bo <bo@example\.com>[\s\S]*Invoice 9 is due\.$/)
  assert.equal(runs.length,2,'the lunch email lacks the word, and nothing runs twice')
  assert.ok(runs.every(r=>r.mail===true),'the run knows that a sender wrote part of the message')
  assert.equal(state.get('email:Mail').since,3000)
  assert.ok(asked.some(u=>u.includes('after%3A1')&&u.includes('in%3Ainbox')))
})

test('a deployed agent runs its folder trigger and records the run',async t=>{
  const dir=temp(t),inbox=path.join(dir,'drop')
  const project={name:'Notes',nodes:[{id:'i',type:'input',name:'In',accepts:['files']},{id:'f',type:'function',name:'Echo',steps:[{op:'Template',a:'Got: {{input}}'}]},{id:'o',type:'output',name:'Out'}],edges:[['i','f'],['f','o']],
    triggers:[{name:'New note',kind:'folder',folder:'C:\\Notes',message:'Read the note.'}]}
  const spec=remote.deploymentSpec(project)
  assert.equal(spec.project.triggers[0].name,'New note')
  assert.throws(()=>remote.deploymentSpec({...project,nodes:[...project.nodes,{id:'h',type:'approval',name:'Check',value:'OK?'}],edges:[['i','h'],['h','f'],['f','o']]}),/trigger can't stop for a person/)
  const data=path.join(dir,'data');fs.mkdirSync(data);fs.writeFileSync(path.join(dir,'chat.html'),'<p>chat</p>')
  fs.writeFileSync(path.join(data,'workflow.json'),JSON.stringify(spec.project))
  const server=remote.createAgentServer({AGENT_TOKEN:'k'.repeat(40),LOG_REQUESTS:'0',WATCH_NEW_NOTE_FOLDER:inbox,WATCH_SECONDS:'1'},data)
  t.after(()=>server.close())
  await until(()=>fs.existsSync(path.join(data,'triggers.json')))
  fs.writeFileSync(path.join(inbox,'note.txt'),'Buy milk')
  const line=await until(()=>{try{return fs.readFileSync(path.join(data,'transcripts.jsonl'),'utf8').split('\n').find(l=>l.includes('Got: Read the note.'))}catch{}},20000)
  const turn=JSON.parse(line)
  assert.equal(turn.client,'trigger')
  assert.match(turn.answer,/New file: note\.txt/)
})
