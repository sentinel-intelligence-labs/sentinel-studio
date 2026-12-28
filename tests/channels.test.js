// Chat apps: Telegram, Slack, WhatsApp and Microsoft Teams answer like the chat page.
const test=require('node:test'),assert=require('node:assert/strict')
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto')
const {checkChannels,channelText,channelChunks,chatBot,telegramBot,slackBot,whatsappBot,teamsBot}=require('../web/runtime/channels')
const remote=require('../web/runtime/remote')

const temp=t=>{const dir=fs.mkdtempSync(path.join(os.tmpdir(),'channels-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:5}));return dir}
const until=async(check,ms=8000)=>{const end=Date.now()+ms;while(Date.now()<end){const v=await check();if(v)return v;await new Promise(r=>setTimeout(r,20))}throw Error('Timed out')}
const reply=data=>new Response(JSON.stringify(data),{headers:{'content-type':'application/json'}})
// A pretend chat app that records what the bot sends.
function fakeApp(){
  const sent=[],done=[]
  return {sent,done,adapter:{kind:'telegram',limit:50,send:async(e,text,buttons)=>{sent.push({chat:e.chat,text,buttons})},done:async(e,label,alert)=>{done.push({label,alert:!!alert})}}}
}

test('chat apps are checked, and answers are formatted and split for each app',()=>{
  assert.deepEqual(checkChannels([{kind:'telegram',users:' 123, @Alice\n123 '},{kind:'slack'}]),[{kind:'telegram',users:['123','@Alice']},{kind:'slack'}])
  assert.throws(()=>checkChannels([{kind:'sms'}]),/Choose Telegram/)
  assert.throws(()=>checkChannels([{kind:'slack'},{kind:'slack'}]),/added twice/)
  assert.equal(channelText('# Plan\n**Bold** see [docs](https://x.example/a)','slack'),'*Plan*\n*Bold* see <https://x.example/a|docs>')
  assert.equal(channelText('**Bold** [docs](https://x.example/a)','telegram'),'Bold docs (https://x.example/a)')
  assert.equal(channelText('**Bold**','teams'),'**Bold**')
  const parts=channelChunks('a'.repeat(30)+'\n\n'+'b'.repeat(30),40)
  assert.deepEqual(parts,['a'.repeat(30),'b'.repeat(30)])
})

test('the bot answers listed people, keeps their session, and asks them before a step runs',async()=>{
  const app=fakeApp(),asked=[]
  let approval
  const ask=async(data,overrides,who)=>{
    asked.push({data,who})
    if(data.message==='run it'){approval=overrides.approve({id:'a'},{shell:'PowerShell',command:'Remove-Item x'});return {answer:(await approval)?'ran':'skipped',session:'s1'}}
    return {answer:'**Hi** '+data.message,session:'s1'}
  }
  const bot=chatBot(app.adapter,ask,{users:['@alice','42']})
  await bot.receive({chat:1,user:'7',name:'bob',text:'hello'})
  assert.match(app.sent.at(-1).text,/can't use this agent yet.*: 7/)
  await bot.receive({chat:1,user:'7',name:'Alice',text:'hello'})
  await bot.idle()
  assert.equal(app.sent.at(-1).text,'Hi hello')
  assert.equal(asked[0].who,'telegram:7')
  await bot.receive({chat:1,user:'7',name:'Alice',text:'again'})
  await bot.idle()
  assert.equal(asked[1].data.session,'s1')
  // Allow or Deny, only from the person who sent the message.
  bot.receive({chat:1,user:'7',name:'Alice',text:'run it'})
  const question=await until(()=>app.sent.find(m=>m.buttons))
  assert.match(question.text,/run this PowerShell command:\n\nRemove-Item x/)
  assert.deepEqual(question.buttons.map(b=>b.label),['Allow','Allow for this chat','Deny'])
  await bot.receive({chat:1,user:'42',button:question.buttons[0].id})
  assert.deepEqual(app.done.at(-1),{label:'Only the person who sent the message can answer this.',alert:true})
  await bot.receive({chat:1,user:'7',button:question.buttons[0].id})
  await bot.idle()
  assert.equal(app.sent.at(-1).text,'ran')
  await bot.receive({chat:1,user:'7',button:question.buttons[0].id})
  assert.equal(app.done.at(-1).label,'This is no longer waiting.')
  // /new forgets the session; long answers are split.
  await bot.receive({chat:1,user:'7',name:'Alice',text:'/new'})
  assert.equal(app.sent.at(-1).text,'Started a new conversation.')
})

test('answers and drafts read in the person\'s language, and a message to send shows as it goes out',async()=>{
  const app=fakeApp(),{chatWords}=require('../web/runtime/channels'),words=chatWords('zh',[])
  const text='2 for review · 1 matched'
  const ask=async data=>data.message==='send'?{review:'r1',name:'Email',prompt:'Send this?',draft:text,action:'Email'}:data.message==='check'?{review:'r2',name:'Check',prompt:'Send this?',draft:text}:{answer:data.message==='empty'?'':text,session:'s'}
  const bot=chatBot({...app.adapter,limit:4000,say:(e,t)=>words(t),words:(e,t)=>words.answer(t)},ask)
  const reply=async t=>{await bot.receive({chat:9,user:'1',text:t});await bot.idle();return app.sent.at(-1).text}
  assert.equal(await reply('hello'),'2 项待审核 · 1 项相符')
  assert.match(await reply('check'),/2 项待审核 · 1 项相符/)
  assert.match(await reply('/new'),/[\u4e00-\u9fff]/)
  assert.match(await reply('send'),/2 for review · 1 matched/)
  await reply('/new')
  assert.equal(await reply('empty'),words('The agent gave no answer.'))
})

test('a Human approval step is approved, declined or answered with the person\'s own version',async()=>{
  const app=fakeApp(),asked=[]
  const ask=async data=>{asked.push(data);return data.review?{answer:data.approved?'Sent: '+(data.text||'draft'):'Stopped'}:{review:'r'+asked.length,name:'Check',prompt:'Send this?',draft:'Dear Sam'}}
  const bot=chatBot({...app.adapter,limit:4000},ask)
  await bot.receive({chat:5,user:'1',text:'write'});await bot.idle()
  const card=app.sent.at(-1)
  assert.match(card.text,/Check\nSend this\?\n\nDear Sam\n\nApprove, Decline, or reply/)
  await bot.receive({chat:5,user:'1',button:card.buttons[0].id});await bot.idle()
  assert.deepEqual(asked.at(-1),{review:'r1',approved:true})
  assert.equal(app.sent.at(-1).text,'Sent: draft')
  await bot.receive({chat:5,user:'1',text:'write'});await bot.idle()
  await bot.receive({chat:5,user:'1',text:'Dear Sam, thanks'});await bot.idle()
  assert.deepEqual(asked.at(-1),{review:'r3',approved:true,text:'Dear Sam, thanks'})
  await bot.receive({chat:5,user:'1',text:'write'});await bot.idle()
  await bot.receive({chat:5,user:'1',button:app.sent.at(-1).buttons[1].id});await bot.idle()
  assert.equal(app.sent.at(-1).text,'Stopped')
})

test('Telegram polls for messages, downloads attachments and sends files back',async()=>{
  const calls=[]
  let polls=0
  const fetch=async(url,init={})=>{
    const method=String(url).split('/').pop(),body=typeof init.body==='string'?JSON.parse(init.body):init.body
    calls.push({method,body,url:String(url)})
    if(method==='getMe')return reply({ok:true,result:{username:'helper_bot'}})
    if(method==='getUpdates'){
      if(polls++===0)return reply({ok:true,result:[{update_id:10,message:{message_id:1,chat:{id:99},from:{id:7,username:'alice'},caption:'@helper_bot read this',document:{file_id:'F',file_name:'a.txt',mime_type:'text/plain',file_size:5}}}]})
      await new Promise(r=>setTimeout(r,50));return reply({ok:true,result:[]})
    }
    if(method==='getFile')return reply({ok:true,result:{file_path:'docs/a.txt'}})
    if(String(url).includes('/file/bot'))return new Response('hello')
    return reply({ok:true,result:{}})
  }
  const saved={}
  const tg=telegramBot('T0K3N',{fetch,state:{get:()=>saved,set:p=>Object.assign(saved,p)}})
  const got=[]
  const stop=tg.start(e=>got.push(e))
  await until(()=>got.length)
  stop()
  assert.equal(got[0].text,'read this')
  assert.deepEqual(got[0].attachments,[{name:'a.txt',type:'text/plain',data:Buffer.from('hello').toString('base64')}])
  assert.equal(saved.telegram,11)
  await tg.adapter.send(got[0],'Hi',[{id:'t:y',label:'Allow'}])
  assert.deepEqual(calls.at(-1).body.reply_markup,{inline_keyboard:[[{text:'Allow',callback_data:'t:y'}]]})
  await tg.adapter.sendFile(got[0],{name:'out.csv',data:Buffer.from('a,b')})
  assert.equal(calls.at(-1).method,'sendDocument')
  assert.equal(calls.at(-1).body.get('chat_id'),'99')
})

test('Slack takes direct messages and mentions over Socket Mode and acknowledges each event',async()=>{
  const posts=[],sockets=[]
  class Socket{constructor(url){this.url=url;this.out=[];sockets.push(this)}send(m){this.out.push(JSON.parse(m))}close(){}}
  const fetch=async(url,init={})=>{
    if(String(url).endsWith('apps.connections.open'))return reply({ok:true,url:'wss://socket.example'})
    posts.push({url:String(url),body:JSON.parse(init.body)})
    return reply({ok:true})
  }
  const slack=slackBot('xoxb-1','xapp-1',{fetch,WebSocket:Socket})
  const got=[]
  const stop=slack.start(e=>got.push(e))
  const ws=await until(()=>sockets[0])
  const event=(id,ev)=>ws.onmessage({data:JSON.stringify({envelope_id:id,type:'events_api',payload:{event:ev}})})
  await event('e1',{type:'message',channel_type:'im',channel:'D1',user:'U1',ts:'1.0',text:'hi &amp; bye'})
  await event('e2',{type:'app_mention',channel:'C1',user:'U2',ts:'2.0',text:'<@UBOT> summarise'})
  await event('e3',{type:'message',channel_type:'im',channel:'D1',bot_id:'B',ts:'3.0',text:'own reply'})
  await event('e4',{type:'message',channel_type:'im',channel:'D1',user:'U1',ts:'1.0',text:'hi &amp; bye'})
  stop()
  assert.deepEqual(ws.out.map(m=>m.envelope_id),['e1','e2','e3','e4'])
  assert.deepEqual(got.map(e=>[e.chat,e.thread,e.user,e.text]),[['D1',undefined,'U1','hi & bye'],['C1','2.0','U2','summarise']])
  await slack.adapter.send(got[1],'Done',[{id:'x:y',label:'Approve'}])
  assert.equal(posts.at(-1).body.thread_ts,'2.0')
  assert.equal(posts.at(-1).body.blocks[1].elements[0].value,'x:y')
})

test('WhatsApp checks the verify token and each message signature',async()=>{
  const sent=[]
  const env={WHATSAPP_TOKEN:'w',WHATSAPP_PHONE_ID:'555',WHATSAPP_APP_SECRET:'secret',WHATSAPP_VERIFY_TOKEN:'verify-me'}
  const wa=whatsappBot(env,{fetch:async(url,init)=>{sent.push({url:String(url),body:JSON.parse(init.body)});return reply({messages:[{id:'m'}]})}})
  assert.deepEqual(await wa.webhook({method:'GET',url:'/bot/whatsapp?hub.mode=subscribe&hub.verify_token=verify-me&hub.challenge=42'},'',()=>{}),[200,'42','text/plain'])
  assert.equal((await wa.webhook({method:'GET',url:'/bot/whatsapp?hub.mode=subscribe&hub.verify_token=no&hub.challenge=42'},'',()=>{}))[0],403)
  const body=JSON.stringify({entry:[{changes:[{value:{metadata:{phone_number_id:'555'},contacts:[{wa_id:'31612345678',profile:{name:'Ann'}}],messages:[{id:'wamid.1',from:'31612345678',type:'text',text:{body:'Hello'}}]}}]}]})
  const sign=b=>'sha256='+crypto.createHmac('sha256','secret').update(b).digest('hex')
  const got=[]
  assert.equal((await wa.webhook({method:'POST',url:'/bot/whatsapp',headers:{'x-hub-signature-256':'sha256=00'}},body,e=>got.push(e)))[0],401)
  assert.equal((await wa.webhook({method:'POST',url:'/bot/whatsapp',headers:{'x-hub-signature-256':sign(body)}},body,e=>got.push(e)))[0],200)
  await wa.webhook({method:'POST',url:'/bot/whatsapp',headers:{'x-hub-signature-256':sign(body)}},body,e=>got.push(e))
  await until(()=>got.length)
  assert.deepEqual(got.map(e=>[e.user,e.name,e.text]),[['31612345678','Ann','Hello']])
  await wa.adapter.send(got[0],'Pick',[{id:'k:y',label:'Approve'},{id:'k:n',label:'Decline'}])
  assert.equal(sent.at(-1).url,'https://graph.facebook.com/v23.0/555/messages')
  assert.deepEqual(sent.at(-1).body.interactive.action.buttons.map(b=>b.reply.id),['k:y','k:n'])
})

test('Teams accepts only requests signed by the Bot Framework for this bot',async()=>{
  const {publicKey,privateKey}=crypto.generateKeyPairSync('rsa',{modulusLength:2048})
  const jwk={...publicKey.export({format:'jwk'}),kid:'k1'}
  const token=claims=>{
    const part=o=>Buffer.from(JSON.stringify(o)).toString('base64url')
    const head=part({alg:'RS256',kid:'k1'}),body=part(claims)
    return 'Bearer '+head+'.'+body+'.'+crypto.sign('sha256',Buffer.from(head+'.'+body),privateKey).toString('base64url')
  }
  const posts=[]
  const fetch=async(url,init={})=>{
    url=String(url)
    if(url.endsWith('openidconfiguration'))return reply({jwks_uri:'https://keys.example/jwks'})
    if(url==='https://keys.example/jwks')return reply({keys:[jwk]})
    if(url.includes('login.microsoftonline.com/tenant-1/'))return reply({access_token:'bot-token',expires_in:3600})
    posts.push({url,auth:init.headers.authorization,body:JSON.parse(init.body)})
    return reply({id:'a1'})
  }
  const teams=teamsBot({TEAMS_APP_ID:'app-1',TEAMS_APP_PASSWORD:'p',TEAMS_TENANT_ID:'tenant-1'},{fetch})
  const activity=JSON.stringify({type:'message',text:'<at>Helper</at> hello',serviceUrl:'https://smba.example/emea/',conversation:{id:'c:1'},from:{id:'29:x',aadObjectId:'obj-1',name:'Ann'}})
  const now=Math.floor(Date.now()/1000),good={iss:'https://api.botframework.com',aud:'app-1',exp:now+600,serviceurl:'https://smba.example/emea/'}
  const got=[]
  assert.equal((await teams.webhook({method:'POST',headers:{authorization:token({...good,aud:'other'})}},activity,e=>got.push(e)))[0],401)
  assert.equal((await teams.webhook({method:'POST',headers:{authorization:token({...good,exp:now-1000})}},activity,e=>got.push(e)))[0],401)
  assert.equal((await teams.webhook({method:'POST',headers:{authorization:token({...good,serviceurl:'https://evil.example/'})}},activity,e=>got.push(e)))[0],401)
  assert.equal((await teams.webhook({method:'POST',headers:{authorization:token(good)}},activity,e=>got.push(e)))[0],200)
  await until(()=>got.length)
  assert.deepEqual([got[0].user,got[0].name,got[0].text],['obj-1','Ann','hello'])
  await teams.adapter.send(got[0],'Hi there')
  assert.equal(posts.at(-1).url,'https://smba.example/emea/v3/conversations/c%3A1/activities')
  assert.equal(posts.at(-1).auth,'Bearer bot-token')
  assert.equal(posts.at(-1).body.text,'Hi there')
})

test('a deployed agent answers WhatsApp messages and records them per person',async t=>{
  const dir=temp(t)
  const project={name:'Echo',nodes:[{id:'i',type:'input',name:'In'},{id:'f',type:'function',name:'Echo',steps:[{op:'Template',a:'You said: {{input}}'}]},{id:'o',type:'output',name:'Out'}],edges:[['i','f'],['f','o']],
    channels:[{kind:'whatsapp',users:['+31 6 1234 5678']}]}
  const spec=remote.deploymentSpec(project)
  assert.deepEqual(spec.requirements.filter(k=>k.startsWith('WHATSAPP')),['WHATSAPP_TOKEN','WHATSAPP_PHONE_ID','WHATSAPP_APP_SECRET','WHATSAPP_VERIFY_TOKEN'])
  assert.throws(()=>remote.deploymentSpec({...project,channels:[{kind:'telegram'}],nodes:[...project.nodes,{id:'a',type:'agent',name:'Doer',toolMode:'Autonomous',model:'claude:claude-haiku-5-5'}],edges:[['i','a'],['a','f'],['f','o']]}),/open to everyone cannot include autonomous agents/)
  const data=path.join(dir,'data');fs.mkdirSync(data);fs.writeFileSync(path.join(dir,'chat.html'),'<p>chat</p>')
  fs.writeFileSync(path.join(data,'workflow.json'),JSON.stringify(spec.project))
  const original=globalThis.fetch,sent=[]
  globalThis.fetch=async(url,init)=>String(url).startsWith('https://graph.facebook.com/')?(sent.push(JSON.parse(init.body)),reply({messages:[{id:'m'}]})):original(url,init)
  t.after(()=>{globalThis.fetch=original})
  const server=remote.createAgentServer({AGENT_TOKEN:'k'.repeat(40),LOG_REQUESTS:'0',WHATSAPP_TOKEN:'w',WHATSAPP_PHONE_ID:'555',WHATSAPP_APP_SECRET:'secret',WHATSAPP_VERIFY_TOKEN:'v'},data)
  await new Promise(r=>server.listen(0,'127.0.0.1',r))
  t.after(()=>server.close())
  const base='http://127.0.0.1:'+server.address().port
  const body=JSON.stringify({entry:[{changes:[{value:{metadata:{phone_number_id:'555'},messages:[{id:'wamid.9',from:'31612345678',type:'text',text:{body:'Hello'}}]}}]}]})
  const r=await original(base+'/bot/whatsapp',{method:'POST',headers:{'content-type':'application/json','x-hub-signature-256':'sha256='+crypto.createHmac('sha256','secret').update(body).digest('hex')},body})
  assert.equal(r.status,200)
  const answer=await until(()=>sent.find(m=>m.type==='text'))
  assert.deepEqual([answer.to,answer.text.body],['31612345678','You said: Hello'])
  const turn=JSON.parse(await until(()=>{try{return fs.readFileSync(path.join(data,'transcripts.jsonl'),'utf8').split('\n').find(Boolean)}catch{}}))
  assert.equal(turn.client,'whatsapp:31612345678')
  assert.equal((await original(base+'/bot/teams',{method:'POST',body:'{}'})).status,404)
})

test('the agent\'s question shows its answers as buttons, and a written reply answers it too',async()=>{
  const app=fakeApp()
  app.adapter.limit=500
  const ask=async(data,overrides)=>{
    const answer=await overrides.approve({id:'a'},{shell:'question',command:'Which format?',choices:['Excel','CSV']})
    return {answer:'Made it as '+answer}
  }
  const bot=chatBot(app.adapter,ask)
  bot.receive({chat:1,user:'7',text:'make the report'})
  const q=await until(()=>app.sent.find(m=>m.buttons))
  assert.equal(q.text,'Which format?\n\nChoose an answer, or write your own.')
  assert.deepEqual(q.buttons.map(b=>b.label),['Excel','CSV'])
  await bot.receive({chat:1,user:'7',button:q.buttons[1].id})
  await bot.idle()
  assert.equal(app.sent.at(-1).text,'Made it as CSV')
  // A written reply while it waits is the answer, not a new message.
  bot.receive({chat:1,user:'7',text:'again'})
  await until(()=>app.sent.filter(m=>m.buttons).length===2)
  await bot.receive({chat:1,user:'7',text:'Both, please'})
  await bot.idle()
  assert.equal(app.sent.at(-1).text,'Made it as Both, please')
})

test('Allow for this chat lets the same step run again in that conversation without asking',async()=>{
  const app=fakeApp()
  const ask=async(data,overrides)=>({answer:String(await overrides.approve({id:'a'},{shell:'PowerShell',command:'git status'}))})
  const bot=chatBot(app.adapter,ask)
  bot.receive({chat:1,user:'7',text:'check'})
  const q=await until(()=>app.sent.find(m=>m.buttons))
  assert.deepEqual(q.buttons.map(b=>b.label),['Allow','Allow for this chat','Deny'])
  await bot.receive({chat:1,user:'7',button:q.buttons[1].id})
  await bot.idle()
  assert.equal(app.done.at(-1).label,'Allowed for this chat')
  await bot.receive({chat:1,user:'7',text:'again'})
  await bot.idle()
  assert.equal(app.sent.filter(m=>m.buttons).length,1)
  assert.equal(app.sent.at(-1).text,'true')
  // Another conversation, or /new, asks again.
  bot.receive({chat:2,user:'7',text:'check'})
  await until(()=>app.sent.filter(m=>m.buttons).length===2)
})

test('an allow list trusts the account, not the name people give themselves',async()=>{
  const reach=async(kind,users,message)=>{
    const app=fakeApp();let asked=0
    const bot=chatBot({...app.adapter,kind},async()=>{asked++;return {answer:'x'}},{users})
    await bot.receive({chat:1,text:'hello',...message});await bot.idle()
    return asked>0
  }
  const phone=['+31 6 1234 5678']
  assert.equal(await reach('whatsapp',phone,{user:'31612345678',name:'Ann'}),true)
  assert.equal(await reach('whatsapp',phone,{user:'447000000000',name:'+31 6 1234 5678'}),false)
  assert.equal(await reach('teams',['id-1'],{user:'id-2',name:'id-1'}),false)
  assert.equal(await reach('slack',['U1'],{user:'U2',name:'U1'}),false)
  // A list whose entries match nobody lets nobody in.
  assert.equal(await reach('whatsapp',['Anna'],{user:'447000000000',name:'Anna'}),false)
  // A Telegram @username is unique, so it counts.
  assert.equal(await reach('telegram',['@alice'],{user:'7',name:'Alice'}),true)
})
