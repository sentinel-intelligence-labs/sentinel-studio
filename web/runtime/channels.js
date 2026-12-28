// Chat apps: a live agent answers in Telegram, Slack, WhatsApp or Microsoft Teams as it does on its chat page, with
// the same sessions, attachments, approvals and spending limits. Telegram polls and Slack uses Socket Mode, so both work
// from a computer without a public address; WhatsApp and Teams send messages to the server's /bot/whatsapp and
// /bot/teams addresses, which check each request's signature.
var channelKinds={
 telegram:{title:'Telegram',settings:['TELEGRAM_BOT_TOKEN'],user:'Telegram user ID or @username'},
 slack:{title:'Slack',settings:['SLACK_BOT_TOKEN','SLACK_APP_TOKEN'],user:'Slack member ID'},
 whatsapp:{title:'WhatsApp',settings:['WHATSAPP_TOKEN','WHATSAPP_PHONE_ID','WHATSAPP_APP_SECRET','WHATSAPP_VERIFY_TOKEN'],user:'phone number',webhook:true},
 teams:{title:'Microsoft Teams',settings:['TEAMS_APP_ID','TEAMS_APP_PASSWORD','TEAMS_TENANT_ID'],user:'Microsoft Entra object ID',webhook:true}
}
// Who may chat: an empty list means anyone who finds the bot.
function checkChannels(list){
 if(list==null)return undefined
 if(!Array.isArray(list)||list.length>4)throw Error('Add up to four chat apps.')
 const seen=new Set()
 return list.map(c=>{
   if(!c||!channelKinds[c.kind])throw Error('Choose Telegram, Slack, WhatsApp or Microsoft Teams.')
   if(seen.has(c.kind))throw Error(channelKinds[c.kind].title+' is added twice.')
   seen.add(c.kind)
   const users=c.users==null?[]:Array.isArray(c.users)?c.users:String(c.users).split(/[\s,]+/)
   const clean=[...new Set(users.map(u=>String(u).trim()).filter(Boolean))]
   if(clean.length>200||clean.some(u=>u.length>100||/[<>"]/.test(u)))throw Error('List up to 200 people for '+channelKinds[c.kind].title+', each a '+channelKinds[c.kind].user+'.')
   return {kind:c.kind,...(clean.length?{users:clean}:{})}
 })
}
// The settings each chat app needs on a server.
function channelRequirements(list){return (list||[]).flatMap(c=>channelKinds[c.kind]?.settings||[])}

// Markdown from the agent, in each app's own formatting.
function channelText(md,kind){
 let t=String(md||'').replace(/\r/g,'')
 const link=kind==='slack'?(m,a,b)=>'<'+b+'|'+a.replace(/[<>|]/g,'')+'>':(m,a,b)=>a===b?b:a+' ('+b+')'
 t=t.replace(/!?\[([^\]\n]+)\]\((https?:\/\/[^)\s]+)\)/g,link)
 if(kind==='teams')return t
 const bold=kind==='telegram'?'$1':'*$1*'
 return t.replace(/^#{1,6}\s+(.+)$/gm,kind==='telegram'?'$1':'*$1*').replace(/\*\*([^*\n]+)\*\*/g,bold).replace(/__([^_\n]+)__/g,bold)
}
// Splits long answers at paragraph, line or word boundaries.
function channelChunks(text,limit){
 const out=[]
 let rest=String(text||'').trim()
 while(rest.length>limit){
   let cut=rest.lastIndexOf('\n\n',limit)
   if(cut<limit/2)cut=rest.lastIndexOf('\n',limit)
   if(cut<limit/2)cut=rest.lastIndexOf(' ',limit)
   if(cut<limit/2)cut=limit
   out.push(rest.slice(0,cut).trim());rest=rest.slice(cut).trim()
 }
 if(rest)out.push(rest)
 return out.length?out:[]
}

const channelWords=(adapter,e,text)=>adapter.say?adapter.say(e,text):text

// The part every chat app shares. adapter: {kind,limit,send(e,text,buttons),typing?(e),done?(e,label),sendFile?(e,file)}.
// adapter.say(e,text), when set, puts Studio's own words in the reader's language, and adapter.words(e,answer) the lines
// Studio wrote itself in an answer; what a model wrote and names are sent as they are.
// ask(data,overrides,who) runs one chat message the way the chat page does and returns its reply.
// files(url) reads a file an autonomous agent shared; base is PUBLIC_URL, for links to files the app can't receive.
function chatBot(adapter,ask,{users=[],files,base,greeting,report=()=>{}}={}){
 const crypto=require('node:crypto')
 const kind=adapter.kind,title=channelKinds[kind].title,say=(e,text)=>channelWords(adapter,e,text)
 const words=(e,answer)=>adapter.words?adapter.words(e,String(answer||'')):String(answer||'')
 const norm=u=>String(u||'').trim().toLowerCase().replace(/^@/,'').replace(kind==='whatsapp'?/\D/g:/$^/,'')
 const list=new Set(users.map(norm))
 // Only Telegram's @usernames belong to one person. Elsewhere people choose the name shown, so it proves nothing.
 const allowed=e=>!users.length||[e.user,kind==='telegram'?e.name:''].some(u=>norm(u)&&list.has(norm(u)))
 const sessions=new Map(),queues=new Map(),waiting=new Map(),reviews=new Map(),allowedHere=new Map()
 const key=e=>e.chat+(e.thread?'/'+e.thread:'')
 const remember=(map,k,v)=>{map.delete(k);map.set(k,v);if(map.size>1000)map.delete(map.keys().next().value)}
 // One message at a time per conversation; others wait their turn.
 function queued(e,job){
   const k=key(e),next=(queues.get(k)||Promise.resolve()).then(job).catch(err=>report(title,err))
   queues.set(k,next)
   next.finally(()=>{if(queues.get(k)===next)queues.delete(k)})
   return next
 }
 function buttons(e,type,extra){
   const token=crypto.randomBytes(8).toString('hex')
   return new Promise(resolve=>{
     const timer=setTimeout(()=>finish(false),600000)
     timer.unref?.()
     function finish(choice){if(!waiting.has(token))return;clearTimeout(timer);waiting.delete(token);resolve(choice)}
     waiting.set(token,{type,user:e.user,finish,...extra})
     extra.post(token).catch(err=>{report(title,err);finish(false)})
   })
 }
 // The agent's question: its answers as buttons; a message the person writes while it waits answers it too.
 function question(e,request){
   const choices=(Array.isArray(request.choices)?request.choices:[]).slice(0,6).map(String)
   return buttons(e,'question',{choices,chat:key(e),post:token=>adapter.send(e,String(request.command||'').slice(0,1500)+(choices.length>3?'\n\n'+choices.map((c,i)=>(i+1)+'. '+c).join('\n'):'')+(choices.length?'\n\n'+say(e,'Choose an answer, or write your own.'):''),choices.length?choices.map((c,i)=>({id:token+':'+i,label:c.slice(0,60)})):undefined)})
 }
 // An approval in Ask mode: the person who sent the message chooses Allow or Deny.
 function approve(e,request){
   if(request?.shell==='question')return question(e,request)
   if(request?.shell==='plan')return question(e,{...request,command:say(e,'Approve this plan before the agent acts outside its workspace?')+'\n\n'+String(request.command||'')})
   // Like a step allowed for this conversation: allowed at once.
   const rule=(typeof createWorkflow==='function'?createWorkflow:require('./engine')).approvalKey(request)
   if(rule&&allowedHere.get(key(e))?.has(rule))return Promise.resolve(true)
   const what=String(request?.command||'').slice(0,1500)
   const label=request?.shell==='computer'?'The agent wants to use the screen, mouse and keyboard of the computer it runs on:':request?.shell==='browser'||/browser/i.test(request?.shell||'')?'The agent wants to do this in the browser:':request?.shell?'The agent wants to run this '+request.shell+' command:':'The agent wants to do this:'
   return buttons(e,'approve',{rule,chat:key(e),post:token=>adapter.send(e,say(e,label)+'\n\n'+what,[{id:token+':y',label:say(e,'Allow')},...(rule?[{id:token+':c',label:say(e,'Allow for this chat')}]:[]),{id:token+':n',label:say(e,'Deny')}])})
 }
 async function deliver(e,reply){
   if(reply?.error)return adapter.send(e,say(e,reply.error))
   if(reply?.review){
     // A Human approval step: Approve, Decline, or a reply with the person's own version.
     const token=crypto.randomBytes(8).toString('hex')
     remember(reviews,key(e),{id:reply.review,token})
     waiting.set(token,{type:'review',user:e.user,review:reply.review,finish:()=>waiting.delete(token)})
     const head=(reply.name?reply.name+'\n':'')+(reply.prompt?say(e,reply.prompt):say(e,'Review this before it continues.'))
     return adapter.send(e,channelText(head+'\n\n'+(reply.action?String(reply.draft||''):words(e,reply.draft)),kind).slice(0,adapter.limit-200)+'\n\n'+say(e,'Approve, Decline, or reply with your own version to use that instead.'),[{id:token+':y',label:say(e,'Approve')},{id:token+':n',label:say(e,'Decline')}])
   }
   if(reply?.session)remember(sessions,key(e),reply.session)
   let text=words(e,reply?.answer)||say(e,'The agent gave no answer.')
   // Files an autonomous agent shared: sent in the chat when the app can take them, otherwise linked from PUBLIC_URL.
   const shared=[]
   text=text.replace(/(!?)\[([^\]\n]+)\]\((\/(?:files|agent-files)\/[^)\s]+)\)/g,(m,bang,name,url)=>{
     const file=adapter.sendFile&&files?.(url)
     if(file){shared.push(file);return name}
     return base?'['+name+']('+base.replace(/\/$/,'')+url+')':say(e,name+' (open the agent\'s chat page to download it)')
   })
   for(const chunk of channelChunks(channelText(text,kind),adapter.limit))await adapter.send(e,chunk)
   for(const f of shared.slice(0,10))await adapter.sendFile(e,f).catch(err=>adapter.send(e,say(e,'Could not send '+f.name+': '+err.message)))
 }
 async function run(e,data){
   let typing
   if(adapter.typing){
     const tick=()=>adapter.typing(e).catch(()=>{})
     tick();typing=setInterval(tick,adapter.typingEvery||4500)
   }
   try{
     const reply=await ask(data,{approve:(n,request)=>approve(e,request)},kind+':'+e.user)
     await deliver(e,reply)
   }finally{clearInterval(typing)}
 }
 // One incoming message or button press.
 async function receive(e){
   if(e.button){
     const [token,choice]=String(e.button).split(':'),w=waiting.get(token)
     if(!w){await adapter.done?.(e,say(e,'This is no longer waiting.'));return}
     if(w.user!==e.user){await adapter.done?.(e,say(e,'Only the person who sent the message can answer this.'),true);return}
     if(w.type==='question'){const c=w.choices?.[+choice];if(c==null)return;await adapter.done?.(e,c);return w.finish(c)}
     if(choice==='c'&&w.rule){if(!allowedHere.has(w.chat))remember(allowedHere,w.chat,new Set());allowedHere.get(w.chat).add(w.rule);await adapter.done?.(e,say(e,'Allowed for this chat'));return w.finish(true)}
     const yes=choice==='y'
     await adapter.done?.(e,say(e,w.type==='review'?(yes?'Approved':'Declined'):(yes?'Allowed':'Denied')))
     if(w.type!=='review')return w.finish(yes)
     w.finish()
     reviews.delete(key(e))
     return queued(e,()=>run(e,{review:w.review,approved:yes}))
   }
   if(!allowed(e))return adapter.send(e,say(e,'You can\'t use this agent yet. Ask its owner to add your '+channelKinds[kind].user+': '+e.user))
   const text=String(e.text||'').trim()
   if(/^\/start\b/i.test(text)&&!e.attachments?.length)return adapter.send(e,greeting||say(e,'Hi! Send a message to start.'))
   if(/^\/(new|reset)\b/i.test(text)){sessions.delete(key(e));reviews.delete(key(e));allowedHere.delete(key(e));return adapter.send(e,say(e,'Started a new conversation.'))}
   if(!text&&!e.attachments?.length)return
   // A message while the agent waits for this person's answer is that answer, not a new message in the queue.
   const asked=text&&[...waiting.values()].find(w=>w.type==='question'&&w.chat===key(e)&&w.user===e.user)
   if(asked)return asked.finish(/^\d$/.test(text)&&asked.choices[+text-1]||text.slice(0,2000))
   if(text.length>20000)return adapter.send(e,say(e,'That message is too long. Send up to 20,000 characters.'))
   return queued(e,()=>{
     const review=reviews.get(key(e))
     if(review&&text&&!e.attachments?.length){
       reviews.delete(key(e));waiting.delete(review.token)
       return run(e,{review:review.id,approved:true,text})
     }
     return run(e,{message:text,...(sessions.has(key(e))?{session:sessions.get(key(e))}:{}),...(e.attachments?.length?{attachments:e.attachments}:{})})
   })
 }
 return {receive,idle:()=>Promise.all([...queues.values()])}
}

// Answers from the chat app's API. A refused token stops the bot with a clear message.
async function channelCall(title,response){
 const data=await response.json().catch(()=>({}))
 if(!response.ok||data.ok===false){
   const status=response.status,what=data.description||data.error?.message||data.error||'HTTP '+status
   throw Object.assign(Error(title+' refused the request: '+String(typeof what==='string'?what:JSON.stringify(what)).slice(0,200)),{status,fatal:status===401||status===403||data.error==='invalid_auth'||data.error==='not_authed'||data.error==='account_inactive'})
 }
 return data
}
const channelBytes=async(response,most)=>{
 if(!response.ok)throw Error('The file could not be downloaded (HTTP '+response.status+').')
 const data=Buffer.from(await response.arrayBuffer())
 if(data.length>most)throw Error('The file is larger than '+Math.round(most/1e6)+' MB.')
 return data
}

// Telegram: long polling, so no public address is needed. Users are numeric IDs or @usernames.
function telegramBot(token,{fetch=globalThis.fetch,state,report}={}){
 const api=(method,body,signal)=>fetch('https://api.telegram.org/bot'+token+'/'+method,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body),signal}).then(r=>channelCall('Telegram',r)).then(d=>d.result)
 let me
 async function attachment(m){
   const file=m.document||m.audio||m.voice||m.video_note||(m.photo&&m.photo[m.photo.length-1])
   if(!file)return
   if(file.file_size>20e6)throw Error('Telegram lets bots download files up to 20 MB.')
   const info=await api('getFile',{file_id:file.file_id})
   const data=await channelBytes(await fetch('https://api.telegram.org/file/bot'+token+'/'+info.file_path),20e6)
   const name=file.file_name||(m.voice?'voice.ogg':m.photo?'photo.jpg':info.file_path.split('/').pop())
   return {name:name.slice(0,120),type:file.mime_type||(m.photo?'image/jpeg':m.voice?'audio/ogg':'application/octet-stream'),data:data.toString('base64')}
 }
 const adapter={kind:'telegram',limit:4000,
   send:(e,text,buttons)=>api('sendMessage',{chat_id:e.chat,text,...(e.thread?{message_thread_id:e.thread}:{}),...(buttons?{reply_markup:{inline_keyboard:buttons.length>2?buttons.map(b=>[{text:b.label,callback_data:b.id}]):[buttons.map(b=>({text:b.label,callback_data:b.id}))]}}:{})}),
   typing:e=>api('sendChatAction',{chat_id:e.chat,action:'typing',...(e.thread?{message_thread_id:e.thread}:{})}),
   done:async(e,label,alert)=>{
     await api('answerCallbackQuery',{callback_query_id:e.ref.id,text:label,...(alert?{show_alert:true}:{})}).catch(()=>{})
     if(!alert&&e.ref.message)await api('editMessageReplyMarkup',{chat_id:e.chat,message_id:e.ref.message,reply_markup:{inline_keyboard:[[{text:label,callback_data:'-'}]]}}).catch(()=>{})
   },
   sendFile:async(e,f)=>{
     const form=new FormData()
     form.append('chat_id',String(e.chat))
     form.append('document',new Blob([f.data]),f.name)
     return fetch('https://api.telegram.org/bot'+token+'/sendDocument',{method:'POST',body:form}).then(r=>channelCall('Telegram',r))
   }}
 function start(receive){
   const controller=new AbortController()
   let offset=state?.get().telegram,wait=1000
   ;(async()=>{
     while(!controller.signal.aborted){
       try{
         me??=await api('getMe',{},controller.signal)
         const updates=await api('getUpdates',{timeout:25,allowed_updates:['message','callback_query'],...(offset?{offset}:{})},AbortSignal.any([controller.signal,AbortSignal.timeout(40000)]))
         wait=1000
         for(const u of updates){
           offset=u.update_id+1
           state?.set({telegram:offset})
           const q=u.callback_query,m=u.message
           if(q){if(q.data!=='-')receive({chat:q.message?.chat.id,thread:q.message?.message_thread_id,user:String(q.from.id),name:q.from.username,lang:q.from.language_code,button:q.data,ref:{id:q.id,message:q.message?.message_id}});continue}
           if(!m||m.from?.is_bot)continue
           const e={chat:m.chat.id,thread:m.is_topic_message?m.message_thread_id:undefined,user:String(m.from?.id),name:m.from?.username,lang:m.from?.language_code,text:String(m.text||m.caption||'').replace(new RegExp('@'+me.username+'\\b','gi'),'').trim()}
           try{const a=await attachment(m);if(a)e.attachments=[a]}
           catch(err){adapter.send(e,channelWords(adapter,e,'Could not read the attached file: '+err.message)).catch(()=>{});continue}
           receive(e)
         }
       }catch(err){
         if(controller.signal.aborted)return
         report?.('Telegram',err)
         if(err.fatal)return report?.('Telegram',Error('Telegram refused TELEGRAM_BOT_TOKEN. Check the token from BotFather, then publish again.'))
         await new Promise(r=>setTimeout(r,wait).unref?.());wait=Math.min(60000,wait*2)
       }
     }
   })()
   return ()=>controller.abort()
 }
 return {adapter,start}
}

// Slack: Socket Mode with an app-level token (xapp-…), so no public address is needed. Direct messages and
// @mentions reach the agent; replies to a mention stay in its thread. Users are member IDs such as U012AB3CD.
function slackBot(botToken,appToken,{fetch=globalThis.fetch,WebSocket=globalThis.WebSocket,report}={}){
 const api=(method,body)=>fetch('https://slack.com/api/'+method,{method:'POST',headers:{authorization:'Bearer '+botToken,'content-type':'application/json; charset=utf-8'},body:JSON.stringify(body)}).then(r=>channelCall('Slack',r))
 const section=text=>({type:'section',text:{type:'mrkdwn',text:text.slice(0,2900)}})
 const adapter={kind:'slack',limit:3800,
   send:(e,text,buttons)=>api('chat.postMessage',{channel:e.chat,text:text.slice(0,3900),...(e.thread?{thread_ts:e.thread}:{}),
     ...(buttons?{blocks:[section(text),{type:'actions',elements:buttons.map((b,i)=>({type:'button',text:{type:'plain_text',text:b.label},action_id:'sentinel_'+i,value:b.id,...(i===0?{style:'primary'}:{})}))}]}:{})}),
   done:async(e,label,alert)=>{
     if(alert)return api('chat.postEphemeral',{channel:e.chat,user:e.user,text:label,...(e.thread?{thread_ts:e.thread}:{})}).catch(()=>{})
     if(e.ref?.ts)await api('chat.update',{channel:e.chat,ts:e.ref.ts,text:e.ref.text||label,blocks:[section(e.ref.text||label),{type:'context',elements:[{type:'mrkdwn',text:label}]}]}).catch(()=>{})
   },
   sendFile:async(e,f)=>{
     const up=await fetch('https://slack.com/api/files.getUploadURLExternal',{method:'POST',headers:{authorization:'Bearer '+botToken,'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({filename:f.name,length:String(f.data.length)})}).then(r=>channelCall('Slack',r))
     await channelBytes(await fetch(up.upload_url,{method:'POST',body:f.data}),Infinity)
     return api('files.completeUploadExternal',{files:[{id:up.file_id,title:f.name}],channel_id:e.chat,...(e.thread?{thread_ts:e.thread}:{})})
   }}
 async function attachments(files){
   const out=[]
   for(const f of (files||[]).slice(0,10)){
     if(f.size>25e6)throw Error(f.name+' is larger than 25 MB.')
     const url=f.url_private_download||f.url_private
     if(!/^https:\/\/files\.slack\.com\//.test(url||''))continue
     const data=await channelBytes(await fetch(url,{headers:{authorization:'Bearer '+botToken}}),25e6)
     out.push({name:String(f.name||'file').slice(0,120),type:f.mimetype||'application/octet-stream',data:data.toString('base64')})
   }
   return out
 }
 function start(receive){
   let socket,stopped=false,wait=1000,seen=new Set()
   const once=id=>{if(!id||seen.has(id))return false;seen.add(id);if(seen.size>2000)seen=new Set([...seen].slice(-1000));return true}
   async function connect(){
     if(stopped)return
     try{
       const {url}=await fetch('https://slack.com/api/apps.connections.open',{method:'POST',headers:{authorization:'Bearer '+appToken}}).then(r=>channelCall('Slack',r))
       socket=new WebSocket(url)
       socket.onmessage=async m=>{
         let msg;try{msg=JSON.parse(String(m.data))}catch{return}
         if(msg.envelope_id)socket.send(JSON.stringify({envelope_id:msg.envelope_id}))
         if(msg.type==='hello')wait=1000
         if(msg.type==='disconnect')return socket.close()
         const p=msg.payload||{}
         if(msg.type==='interactive'&&p.type==='block_actions'&&p.actions?.[0]?.value){
           return receive({chat:p.channel?.id,thread:p.message?.thread_ts,user:p.user?.id,name:p.user?.username,button:p.actions[0].value,ref:{ts:p.message?.ts,text:p.message?.text}})
         }
         const ev=p.event
         if(msg.type!=='events_api'||!ev||ev.bot_id||ev.subtype&&ev.subtype!=='file_share')return
         const direct=ev.type==='message'&&ev.channel_type==='im',mention=ev.type==='app_mention'
         if(!(direct||mention)||!once(ev.ts+'/'+ev.channel))return
         const e={chat:ev.channel,thread:mention?ev.thread_ts||ev.ts:ev.thread_ts,user:ev.user,text:String(ev.text||'').replace(/<@[A-Z0-9]+>\s*/g,'').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&amp;/g,'&').trim()}
         try{const a=await attachments(ev.files);if(a.length)e.attachments=a}
         catch(err){return adapter.send(e,channelWords(adapter,e,'Could not read the attached file: '+err.message)).catch(()=>{})}
         receive(e)
       }
       socket.onclose=()=>{if(!stopped)setTimeout(connect,wait).unref?.()}
       socket.onerror=()=>{}
     }catch(err){
       report?.('Slack',err)
       if(err.fatal)return report?.('Slack',Error('Slack refused SLACK_APP_TOKEN or SLACK_BOT_TOKEN. Check both tokens and that Socket Mode is on, then publish again.'))
       wait=Math.min(60000,wait*2)
       setTimeout(connect,wait).unref?.()
     }
   }
   connect()
   return ()=>{stopped=true;try{socket?.close()}catch{}}
 }
 return {adapter,start}
}

// WhatsApp Cloud API: Meta sends messages to /bot/whatsapp, signed with the app secret. Users are phone numbers.
function whatsappBot(env,{fetch=globalThis.fetch,report}={}){
 const crypto=require('node:crypto')
 const graph='https://graph.facebook.com/'+(/^v\d+\.\d+$/.test(env.WHATSAPP_API_VERSION||'')?env.WHATSAPP_API_VERSION:'v23.0')+'/'
 const auth={authorization:'Bearer '+env.WHATSAPP_TOKEN}
 const send=body=>fetch(graph+encodeURIComponent(env.WHATSAPP_PHONE_ID)+'/messages',{method:'POST',headers:{...auth,'content-type':'application/json'},body:JSON.stringify({messaging_product:'whatsapp',...body})}).then(r=>channelCall('WhatsApp',r))
 const adapter={kind:'whatsapp',limit:4000,
   send:async(e,text,buttons)=>{
     if(!buttons)return send({to:e.chat,type:'text',text:{body:text}})
     // Buttons carry up to 1,024 characters; longer text goes first on its own.
     if(text.length>1000){await send({to:e.chat,type:'text',text:{body:text.slice(0,4000)}});text=channelWords(adapter,e,'Choose:')}
     return send({to:e.chat,type:'interactive',interactive:{type:'button',body:{text},action:{buttons:buttons.slice(0,3).map(b=>({type:'reply',reply:{id:b.id,title:b.label.slice(0,20)}}))}}})
   },
   typing:e=>e.ref?.id?send({status:'read',message_id:e.ref.id,typing_indicator:{type:'text'}}):Promise.resolve(),typingEvery:20000,
   done:(e,label,alert)=>alert?send({to:e.chat,type:'text',text:{body:label}}):Promise.resolve(),
   sendFile:async(e,f)=>{
     const form=new FormData()
     form.append('messaging_product','whatsapp')
     form.append('file',new Blob([f.data],{type:'application/octet-stream'}),f.name)
     const {id}=await fetch(graph+encodeURIComponent(env.WHATSAPP_PHONE_ID)+'/media',{method:'POST',headers:auth,body:form}).then(r=>channelCall('WhatsApp',r))
     return send({to:e.chat,type:'document',document:{id,filename:f.name}})
   }}
 async function media(item){
   const info=await fetch(graph+encodeURIComponent(item.id),{headers:auth}).then(r=>channelCall('WhatsApp',r))
   if(info.file_size>25e6)throw Error('The file is larger than 25 MB.')
   if(!/^https:\/\//.test(info.url||''))throw Error('WhatsApp gave no download address.')
   return (await channelBytes(await fetch(info.url,{headers:auth}),25e6)).toString('base64')
 }
 const seen=new Set()
 // Returns [status, body, content type]. Meta retries until it gets 200, so replies go out after answering.
 async function webhook(req,body,receive){
   const url=new URL(req.url,'http://x'),q=url.searchParams
   if(req.method==='GET'){
     const ok=q.get('hub.mode')==='subscribe'&&securityEqual(q.get('hub.verify_token')||'',env.WHATSAPP_VERIFY_TOKEN)
     return ok?[200,String(q.get('hub.challenge')||'').slice(0,200),'text/plain']:[403,{error:'Verification failed.'}]
   }
   if(req.method!=='POST')return [405,{error:'Use POST.'}]
   const expected='sha256='+crypto.createHmac('sha256',env.WHATSAPP_APP_SECRET).update(body).digest('hex')
   if(!securityEqual(String(req.headers['x-hub-signature-256']||''),expected))return [401,{error:'Bad signature.'}]
   let data;try{data=JSON.parse(body)}catch{return [400,{error:'Send JSON.'}]}
   for(const change of (data.entry||[]).flatMap(x=>x.changes||[])){
     const v=change.value||{}
     if(v.metadata?.phone_number_id&&String(v.metadata.phone_number_id)!==String(env.WHATSAPP_PHONE_ID))continue
     for(const m of v.messages||[]){
       if(seen.has(m.id))continue
       seen.add(m.id);if(seen.size>2000)seen.delete(seen.values().next().value)
       const name=(v.contacts||[]).find(c=>c.wa_id===m.from)?.profile?.name
       const e={chat:m.from,user:m.from,name,ref:{id:m.id}}
       if(m.type==='interactive'&&m.interactive?.button_reply){receive({...e,button:m.interactive.button_reply.id});continue}
       e.text=m.text?.body||m.image?.caption||m.document?.caption||m.video?.caption||''
       const item=m.image||m.document||m.audio||m.video
       ;(async()=>{
         if(item){
           const ext=String(item.mime_type||'').split(';')[0].split('/')[1]||'bin'
           try{e.attachments=[{name:String(m.document?.filename||(m.audio?'voice.'+(ext==='mpeg'?'mp3':ext):m.type+'.'+ext)).slice(0,120),type:String(item.mime_type||'application/octet-stream').split(';')[0],data:await media(item)}]}
           catch(err){return adapter.send(e,channelWords(adapter,e,'Could not read the attached file: '+err.message)).catch(()=>{})}
         }
         receive(e)
       })().catch(err=>report?.('WhatsApp',err))
     }
   }
   return [200,{ok:true}]
 }
 return {adapter,webhook}
}

// Microsoft Teams through the Bot Framework: Teams sends messages to /bot/teams with a signed token, checked against
// Microsoft's published keys. Replies go to the conversation's service address with the bot's own token.
function teamsBot(env,{fetch=globalThis.fetch,report}={}){
 const crypto=require('node:crypto')
 let keys={at:0,list:[]},token={value:'',until:0}
 async function signingKeys(){
   if(Date.now()-keys.at<86400000&&keys.list.length)return keys.list
   const config=await fetch('https://login.botframework.com/v1/.well-known/openidconfiguration').then(r=>channelCall('Teams',r))
   const set=await fetch(config.jwks_uri).then(r=>channelCall('Teams',r))
   keys={at:Date.now(),list:set.keys||[]}
   return keys.list
 }
 async function verify(header,serviceUrl){
   const [h,p,s]=String(header||'').replace(/^Bearer /,'').split('.')
   if(!s)return false
   const head=JSON.parse(Buffer.from(h,'base64url')),claims=JSON.parse(Buffer.from(p,'base64url'))
   if(head.alg!=='RS256')return false
   let jwk=(await signingKeys()).find(k=>k.kid===head.kid)
   if(!jwk){keys.at=0;jwk=(await signingKeys()).find(k=>k.kid===head.kid)}
   if(!jwk)return false
   const key=crypto.createPublicKey({key:{kty:jwk.kty,n:jwk.n,e:jwk.e},format:'jwk'})
   if(!crypto.verify('sha256',Buffer.from(h+'.'+p),key,Buffer.from(s,'base64url')))return false
   const now=Date.now()/1000,url=claims.serviceurl||claims.serviceUrl
   return claims.iss==='https://api.botframework.com'&&claims.aud===env.TEAMS_APP_ID&&claims.exp>now-300&&!(claims.nbf>now+300)&&url===serviceUrl
 }
 async function botToken(){
   if(token.until>Date.now()+60000)return token.value
   const r=await fetch('https://login.microsoftonline.com/'+encodeURIComponent(env.TEAMS_TENANT_ID)+'/oauth2/v2.0/token',{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},
     body:new URLSearchParams({grant_type:'client_credentials',client_id:env.TEAMS_APP_ID,client_secret:env.TEAMS_APP_PASSWORD,scope:'https://api.botframework.com/.default'})})
   const data=await r.json().catch(()=>({}))
   if(!r.ok||!data.access_token)throw Object.assign(Error('Microsoft refused TEAMS_APP_ID or TEAMS_APP_PASSWORD for tenant TEAMS_TENANT_ID.'),{status:r.status})
   token={value:data.access_token,until:Date.now()+(Number(data.expires_in)||3600)*1000}
   return token.value
 }
 const post=async(e,activity)=>fetch(e.ref.serviceUrl.replace(/\/?$/,'/')+'v3/conversations/'+encodeURIComponent(e.chat)+'/activities',
   {method:'POST',headers:{authorization:'Bearer '+await botToken(),'content-type':'application/json'},body:JSON.stringify(activity)}).then(r=>channelCall('Teams',r))
 const adapter={kind:'teams',limit:20000,
   send:(e,text,buttons)=>post(e,buttons?{type:'message',attachments:[{contentType:'application/vnd.microsoft.card.hero',content:{text,buttons:buttons.map(b=>({type:'messageBack',title:b.label,text:b.label,displayText:b.label,value:{sentinel:b.id}}))}}]}:{type:'message',text,textFormat:'markdown'}),
   typing:e=>post(e,{type:'typing'}),
   done:(e,label,alert)=>alert?post(e,{type:'message',text:label}):Promise.resolve()}
 async function attachments(list,serviceUrl){
   const out=[],host=new URL(serviceUrl).host
   for(const a of (list||[]).slice(0,10)){
     let url,headers={}
     if(a.contentType==='application/vnd.microsoft.teams.file.download.info')url=a.content?.downloadUrl
     else if(/^(image|audio)\//.test(a.contentType||'')&&a.contentUrl){url=a.contentUrl;if(new URL(url).host===host)headers={authorization:'Bearer '+await botToken()}}
     else continue
     if(!/^https:\/\//.test(url||''))continue
     const data=await channelBytes(await fetch(url,{headers}),25e6)
     out.push({name:String(a.name||'file').slice(0,120),type:a.contentType.includes('/')&&!a.contentType.startsWith('application/vnd.microsoft')?a.contentType:fileType(a.name),data:data.toString('base64')})
   }
   return out
 }
 const fileType=name=>({pdf:'application/pdf',csv:'text/csv',txt:'text/plain',json:'application/json',md:'text/markdown',xlsx:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',docx:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',pptx:'application/vnd.openxmlformats-officedocument.presentationml.presentation',png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg'})[String(name).split('.').pop().toLowerCase()]||'application/octet-stream'
 async function webhook(req,body,receive){
   if(req.method!=='POST')return [405,{error:'Use POST.'}]
   let a;try{a=JSON.parse(body)}catch{return [400,{error:'Send JSON.'}]}
   if(!/^https:\/\//.test(a?.serviceUrl||'')||!await verify(req.headers.authorization,a.serviceUrl).catch(()=>false))return [401,{error:'Access denied.'}]
   if(a.type!=='message')return [200,{}]
   const e={chat:a.conversation?.id,user:a.from?.aadObjectId||a.from?.id,name:a.from?.name,ref:{serviceUrl:a.serviceUrl}}
   if(a.value?.sentinel){receive({...e,button:String(a.value.sentinel)});return [200,{}]}
   e.text=String(a.text||'').replace(/<at>[^<]*<\/at>\s*/g,'').trim()
   ;(async()=>{
     try{const list=await attachments(a.attachments,a.serviceUrl);if(list.length)e.attachments=list}
     catch(err){return adapter.send(e,channelWords(adapter,e,'Could not read the attached file: '+err.message)).catch(()=>{})}
     receive(e)
   })().catch(err=>report?.('Teams',err))
   return [200,{}]
 }
 return {adapter,webhook}
}
function securityEqual(a,b){
 const x=Buffer.from(String(a)),y=Buffer.from(String(b||''))
 return !!b&&x.length===y.length&&require('node:crypto').timingSafeEqual(x,y)
}

// Studio's own chat texts in a language: a server package carries them as chatPageText, Studio reads its language files.
function chatWords(language,preferred){
 const i18n=typeof wordsFor==='function'?{wordsFor}:require('./i18n')
 return i18n.wordsFor(typeof chatPageText==='object'?chatPageText:i18n.chatPageText,language,preferred)
}

// Starts the chat apps of a live agent. Returns {stop, webhook(kind,req,body)} for /bot/whatsapp and /bot/teams.
// language is the chat page's; without one, Telegram messages follow the reader's app and the others are in English.
// Errors go to report(title, error); the same error is reported once until another one happens.
function startChannels(list,ask,{env={},state,files,base,greeting,language,report=()=>{},fetch=globalThis.fetch,WebSocket=globalThis.WebSocket,webhooks=true}={}){
 let last=''
 const tell=(title,err)=>{const text=title+': '+(err?.message||err);if(text===last)return;last=text;report(title,Error((typeof hideSecrets==='function'?hideSecrets:require('./security').hideSecrets)(String(err?.message||err))))}
 const stops=[],hooks={}
 for(const c of checkChannels(list)||[]){
   const missing=channelKinds[c.kind].settings.filter(k=>!env[k])
   if(missing.length){tell(channelKinds[c.kind].title,Error('Set '+missing.join(', ')+' for '+channelKinds[c.kind].title+'.'));continue}
   const options={fetch,WebSocket,state,report:tell}
   const bot=c.kind==='telegram'?telegramBot(env.TELEGRAM_BOT_TOKEN,options):c.kind==='slack'?slackBot(env.SLACK_BOT_TOKEN,env.SLACK_APP_TOKEN,options):c.kind==='whatsapp'?whatsappBot(env,options):teamsBot(env,options)
   const words=e=>chatWords(language,e.lang?[e.lang]:[])
   bot.adapter.say=(e,text)=>words(e)(text)
   bot.adapter.words=(e,answer)=>words(e).answer(answer)
   const core=chatBot(bot.adapter,ask,{users:c.users,files,base,greeting,report:tell})
   if(bot.start)stops.push(bot.start(core.receive))
   else if(webhooks)hooks[c.kind]=(req,body)=>bot.webhook(req,body,core.receive)
   else tell(channelKinds[c.kind].title,Error(channelKinds[c.kind].title+' sends messages to a public HTTPS address. Deploy the agent to a server for it.'))
 }
 return {stop:()=>stops.forEach(s=>s()),webhook:(kind,req,body)=>hooks[kind]?hooks[kind](req,body):Promise.resolve([404,{error:'Unknown route.'}])}
}
// The last Telegram update read, so a restart doesn't answer the same message twice.
function channelState(file){
 const fs=require('node:fs')
 let data={}
 try{data=JSON.parse(fs.readFileSync(file,'utf8'))}catch{}
 return {get:()=>data,set(patch){data={...data,...patch};try{fs.writeFileSync(file+'.tmp',JSON.stringify(data),{mode:0o600});fs.renameSync(file+'.tmp',file)}catch{}}}
}
if(typeof module!=='undefined')module.exports={chatWords,channelKinds,checkChannels,channelRequirements,channelText,channelChunks,chatBot,telegramBot,slackBot,whatsappBot,teamsBot,startChannels,channelState}
