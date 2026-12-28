// A web browser for autonomous agents whose settings allow it, in Studio's test panel and in every deployment: the
// Chrome, Chromium or Edge installed on the computer or server the agent runs on, without a window, with its own
// profile folder (never the person's own browser profile). Studio drives it over a private pipe, not a network port.
// The agent opens pages, reads them as text with numbered elements, clicks and types. Pages on this computer or a
// private network are blocked, and downloads are refused. Submitting a form that changes something, or clicking a
// button such as Buy, Send or Delete, waits for whoever is chatting to allow it (approve); a run with nobody to ask
// is refused those steps. Only function declarations here: the server package copies them into its runtime.

// The browser program: BROWSER_PATH, else Chrome, Chromium or Edge in their usual places.
function findBrowser(){
 const fs=require('node:fs'),path=require('node:path')
 if(process.env.BROWSER_PATH)return fs.existsSync(process.env.BROWSER_PATH)?process.env.BROWSER_PATH:null
 const env=process.env
 const list=process.platform==='win32'?[[env.ProgramFiles,'Google/Chrome/Application/chrome.exe'],[env['ProgramFiles(x86)'],'Google/Chrome/Application/chrome.exe'],[env.LOCALAPPDATA,'Google/Chrome/Application/chrome.exe'],
   [env['ProgramFiles(x86)'],'Microsoft/Edge/Application/msedge.exe'],[env.ProgramFiles,'Microsoft/Edge/Application/msedge.exe']].filter(([root])=>root).map(([root,file])=>path.join(root,file))
   :process.platform==='darwin'?['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome','/Applications/Chromium.app/Contents/MacOS/Chromium','/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge']
   :['/usr/bin/google-chrome','/usr/bin/google-chrome-stable','/usr/bin/chromium','/usr/bin/chromium-browser','/snap/bin/chromium','/usr/bin/microsoft-edge']
 const found=list.find(file=>fs.existsSync(file))
 if(found||process.platform==='win32')return found||null
 // Elsewhere on the PATH, as package managers and Flatpak or Snap wrappers install it.
 for(const dir of (env.PATH||'').split(path.delimiter).filter(Boolean))for(const name of ['google-chrome','google-chrome-stable','chromium','chromium-browser','microsoft-edge']){
   const file=path.join(dir,name)
   if(fs.existsSync(file))return file
 }
 return null
}

// One browser process per profile folder, shared by the tasks that run at the same time (each has its own tab), so
// sign-ins saved in the profile work for all of them. It closes with its last tab, and when Studio stops: Chrome
// exits when its pipe closes.
function browserProcess(profile){
 const all=globalThis.studioBrowsers??=new Map()
 const running=all.get(profile)
 if(running&&!running.closed)return running
 const fs=require('node:fs'),{spawn}=require('node:child_process')
 const program=findBrowser()
 if(!program)throw Error('No Chrome, Chromium or Edge was found on the computer this agent runs on. Install one, or set BROWSER_PATH to its program file.')
 fs.mkdirSync(profile,{recursive:true,mode:0o700})
 const args=['--headless=new','--remote-debugging-pipe','--user-data-dir='+profile,'--no-first-run','--no-default-browser-check','--disable-extensions','--disable-sync',
   '--disable-background-networking','--disable-component-update','--disable-default-apps','--disable-features=Translate,MediaRouter',
   // Chrome's own check of the address a connection really reaches, web sockets included, besides guard below.
   '--enable-features=LocalNetworkAccessChecks,LocalNetworkAccessChecksWebSockets,LocalNetworkAccessChecksWebRTC','--force-webrtc-ip-handling-policy=disable_non_proxied_udp','--mute-audio','--window-size=1280,900',
   // Chrome refuses to start as root (a container's default user) unless its own sandbox is off.
   // In a container, the container isolates it (BROWSER_NO_SANDBOX=1, set by the package's Dockerfile).
   ...(process.getuid?.()===0||process.env.BROWSER_NO_SANDBOX==='1'?['--no-sandbox']:[]),'about:blank']
 const child=spawn(program,args,{env:(typeof shellEnv==='function'?shellEnv:require('./shell').shellEnv)(),stdio:['ignore','ignore','ignore','pipe','pipe'],windowsHide:true})
 const b={child,closed:false,next:0,calls:new Map(),listeners:new Map(),tabs:0}
 const fail=error=>{
   if(b.closed)return
   b.closed=true;all.delete(profile)
   for(const {reject} of b.calls.values())reject(error)
   b.calls.clear()
   for(const fns of b.listeners.values())for(const fn of fns)fn('closed')
 }
 child.on('error',e=>fail(Error('The browser could not start: '+e.message)))
 child.on('exit',()=>fail(Error('The browser closed.')))
 let buffer=''
 child.stdio[4].on('data',chunk=>{
   buffer+=chunk.toString('utf8')
   let end
   while((end=buffer.indexOf('\0'))>=0){
     const text=buffer.slice(0,end);buffer=buffer.slice(end+1)
     let message
     try{message=JSON.parse(text)}catch{continue}
     if(message.id!==undefined){
       const call=b.calls.get(message.id)
       if(!call)continue
       b.calls.delete(message.id)
       message.error?call.reject(Object.assign(Error(message.error.message||'Browser error'),{browser:true})):call.resolve(message.result||{})
     }else for(const fn of b.listeners.get(message.sessionId||'')||[])fn(message.method,message.params||{})
   }
 })
 child.stdio[3].on('error',e=>fail(Error('The browser closed: '+e.message)))
 b.send=(method,params={},sessionId)=>new Promise((resolve,reject)=>{
   if(b.closed)return reject(Error('The browser closed.'))
   const id=++b.next
   b.calls.set(id,{resolve,reject})
   child.stdio[3].write(JSON.stringify({id,method,params,...(sessionId?{sessionId}:{})})+'\0')
 })
 b.listen=(sessionId,fn)=>{
   if(!b.listeners.has(sessionId))b.listeners.set(sessionId,new Set())
   b.listeners.get(sessionId).add(fn)
   return ()=>b.listeners.get(sessionId)?.delete(fn)
 }
 b.close=()=>{
   if(b.closed)return
   b.send('Browser.close').catch(()=>{})
   setTimeout(()=>{if(child.exitCode===null)child.kill()},3000).unref?.()
   fail(Error('The browser closed.'))
 }
 // Every request is checked: pages, frames, new tabs, workers and calls to this computer or a private network are
 // refused, also after redirects and clicks. Each of these is a target of its own in Chrome, which waits until its
 // requests are watched (guard), so none starts unwatched.
 b.hosts=new Map()
 const guard=sessionId=>{
   const send=(method,params)=>b.send(method,params,sessionId).catch(()=>{})
   b.listen(sessionId,async(method,params)=>{
     if(method==='Target.attachedToTarget')return guard(params.sessionId)
     if(method==='Target.detachedFromTarget')return b.listeners.delete(params.sessionId)
     if(method!=='Fetch.requestPaused')return
     let blocked=true
     try{const url=new URL(params.request.url);blocked=!['http:','https:','data:','blob:'].includes(url.protocol)||(url.protocol.startsWith('http')&&await privateHost(url.hostname,b.hosts))}catch{}
     send(blocked?'Fetch.failRequest':'Fetch.continueRequest',blocked?{requestId:params.requestId,errorReason:'BlockedByClient'}:{requestId:params.requestId})
   })
   send('Fetch.enable',{patterns:[{urlPattern:'*'}]})
   send('Target.setAutoAttach',{autoAttach:true,waitForDebuggerOnStart:true,flatten:true})
   send('Runtime.runIfWaitingForDebugger')
 }
 b.listen('',(method,params)=>{
   if(method==='Target.attachedToTarget'&&params.waitingForDebugger)guard(params.sessionId)
   if(method==='Target.detachedFromTarget')b.listeners.delete(params.sessionId)
 })
 b.ready=b.send('Browser.getVersion').then(()=>b.send('Target.setAutoAttach',{autoAttach:true,waitForDebuggerOnStart:true,flatten:true})).then(()=>b.send('Browser.setDownloadBehavior',{behavior:'deny'})).catch(e=>{b.close();throw Error(/closed/.test(e.message)?'The browser could not start. Check that no other program uses its profile folder.':e.message)})
 all.set(profile,b)
 process.once('exit',()=>{if(child.exitCode===null)child.kill()})
 return b
}

// Whether a host is on this computer or a private network: by name, by address, or by what its name resolves to.
async function privateHost(host,cache){
 const net=require('node:net'),dns=require('node:dns').promises
 const {privateAddress,internalName}=(typeof securityRules==='function'?securityRules():require('./security').studioSecurity())
 host=String(host).replace(/^\[|\]$/g,'').toLowerCase()
 if(cache.has(host))return cache.get(host)
 let blocked=internalName(host)||(net.isIP(host)?privateAddress(host):false)
 if(!blocked&&!net.isIP(host)){
   try{blocked=(await dns.lookup(host,{all:true})).some(a=>privateAddress(a.address))}catch{blocked=false}
 }
 cache.set(host,blocked)
 return blocked
}

// Words on buttons and links that commit to something. Clicking one waits for the person, as does submitting a form
// that sends data (POST). Searches and other GET forms do not.
function committingLabel(label){
 return /\b(buy|pay|purchase|order|checkout|check out|book|reserve|submit|send|post|publish|delete|remove|cancel (my|the|subscription|order|account)|confirm|sign ?up|register|subscribe|unsubscribe|apply|transfer|donate|place|accept|agree|save|upload|share|invite|close account|bestellen|betalen|kopen|afrekenen|verzenden|versturen|verwijderen|bevestigen|aanmelden|inschrijven|kaufen|bezahlen|bestellen|senden|absenden|löschen|bestätigen|registrieren|acheter|payer|commander|envoyer|supprimer|confirmer|comprar|pagar|enviar|eliminar|confirmar)\b/i.test(String(label||''))
}

// The script that reads the page: title, address, visible text and the elements an agent can use, each numbered.
function pageScript(){
 return `(()=>{
 const shown=el=>{const r=el.getBoundingClientRect(),s=getComputedStyle(el);return r.width>1&&r.height>1&&s.visibility!=='hidden'&&s.display!=='none'&&Number(s.opacity)!==0}
 const clean=t=>String(t||'').replace(/\\s+/g,' ').trim()
 const label=el=>clean(el.getAttribute('aria-label')||(el.labels&&el.labels[0]&&el.labels[0].innerText)||el.getAttribute('placeholder')||el.title||(['INPUT','SELECT','TEXTAREA'].includes(el.tagName)?el.name:el.innerText)||el.getAttribute('alt')||(el.querySelector&&el.querySelector('img[alt]')&&el.querySelector('img[alt]').alt)||el.value||'').slice(0,80)
 document.querySelectorAll('[data-agent-id]').forEach(e=>e.removeAttribute('data-agent-id'))
 const found=[...document.querySelectorAll('a[href],button,input:not([type=hidden]),textarea,select,summary,[role=button],[role=link],[role=checkbox],[role=radio],[role=tab],[role=menuitem],[role=option],[role=switch],[contenteditable=""],[contenteditable=true]')].filter(shown).slice(0,250)
 const elements=found.map((el,i)=>{
   el.setAttribute('data-agent-id',String(i+1))
   const tag=el.tagName,type=(el.getAttribute('type')||'').toLowerCase(),name=label(el),role=el.getAttribute('role')
   let kind,value=''
   if(tag==='A'||role==='link'){kind='link';try{const u=new URL(el.href,location.href);value=u.host===location.host?u.pathname+u.search:u.host+u.pathname}catch{}}
   else if(tag==='SELECT'){kind='select';value=clean(el.selectedOptions[0]&&el.selectedOptions[0].text)+' · options: '+[...el.options].slice(0,15).map(o=>clean(o.text)).join(' | ')+(el.options.length>15?' | …':'')}
   else if(tag==='TEXTAREA'||el.isContentEditable){kind='text area';value=clean(el.value||el.innerText).slice(0,80)}
   else if(tag==='INPUT'&&['checkbox','radio'].includes(type)){kind=type+(el.checked?' (checked)':'')}
   else if(tag==='INPUT'&&['submit','button','reset','image'].includes(type)||tag==='BUTTON'||tag==='SUMMARY'||role){kind=role&&role!=='button'?role:'button'}
   else if(tag==='INPUT'){kind=(type&&type!=='text'?type+' ':'')+'field';value=type==='password'?(el.value?'••••':''):clean(el.value).slice(0,80)}
   else kind='element'
   return '['+(i+1)+'] '+kind+(name?' "'+name+'"':'')+(value?' = '+value:'')
 })
 return {title:document.title,url:location.href,text:document.body?document.body.innerText:'',elements}
})()`
}

// What an element does when clicked or submitted, read in the page: where it is, its label, and whether it submits a
// form, with that form's fields as the person would see them.
function elementScript(id){
 return `(()=>{
 const el=document.querySelector('[data-agent-id="${Number(id)}"]')
 if(!el)return null
 el.scrollIntoView({block:'center',inline:'center'})
 const r=el.getBoundingClientRect(),clean=t=>String(t||'').replace(/\\s+/g,' ').trim()
 const type=(el.getAttribute('type')||'').toLowerCase(),form=el.form||el.closest('form')
 const label=clean(el.getAttribute('aria-label')||el.innerText||el.value||el.title||el.getAttribute('alt')||(el.labels&&el.labels[0]&&el.labels[0].innerText)||el.getAttribute('placeholder')||el.name).slice(0,80)
 const submits=!!form&&(el.tagName==='BUTTON'&&(!type||type==='submit')||el.tagName==='INPUT'&&['submit','image'].includes(type))
 // Radio buttons and checkboxes are grouped, by their fieldset's legend or their name, into the options chosen.
 const nameOf=f=>clean((f.labels&&f.labels[0]&&f.labels[0].innerText)||f.getAttribute('aria-label')||f.getAttribute('placeholder')||f.name||f.id).replace(/\\s*:$/,'').slice(0,60)
 const rows=[],groups=new Map()
 if(form)for(const f of form.elements){
   const kind=(f.type||'').toLowerCase()
   if(!(f.name||f.id)||['hidden','submit','button','reset','image','fieldset'].includes(kind))continue
   if(kind==='radio'||kind==='checkbox'){
     const legend=f.closest('fieldset')&&f.closest('fieldset').querySelector('legend'),key=clean(legend?legend.innerText:f.name||nameOf(f)).replace(/\\s*:$/,'').slice(0,60)
     if(!groups.has(key)){const row={name:key,chosen:[]};groups.set(key,row);rows.push(row)}
     if(f.checked)groups.get(key).chosen.push(nameOf(f))
     continue
   }
   rows.push({name:nameOf(f),value:f.type==='password'?(f.value?'••••':''):f.tagName==='SELECT'?clean(f.selectedOptions[0]&&f.selectedOptions[0].text):clean(f.value)})
 }
 const fields=rows.slice(0,20).map(r=>r.name+': '+(r.chosen?r.chosen.join(', ')||'none':r.value).slice(0,100))
 const top=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2)
 return {x:r.left+r.width/2,y:r.top+r.height/2,hit:!!top&&(top===el||el.contains(top)),label,tag:el.tagName,type,submits,form:!!form,method:form?(form.getAttribute('method')||'get').toLowerCase():'',
   field:['INPUT','TEXTAREA','SELECT'].includes(el.tagName)&&!['checkbox','radio','submit','button','reset','image'].includes(type)||el.isContentEditable,
   link:el.closest('a[href]')?el.closest('a[href]').href:'',fields,host:location.host}
})()`
}

// One agent task's browser tab. profile: the profile folder; approve(request) resolves true, false, or 'unattended'
// when nobody can be asked; note(text) shows what waits for approval before asking. close() ends the tab.
// localPages is for Studio's own tests only: no setting turns it on.
function createBrowser({profile,approve,note=()=>{},signal,localPages=false}){
 let tab=null,closed=false
 const hosts=new Map(),wait=ms=>new Promise(ok=>setTimeout(ok,ms))
 if(localPages)hosts.set('127.0.0.1',false)
 async function open(){
   if(closed)throw Error('The browser for this task has closed.')
   if(tab&&!tab.browser.closed)return tab
   let browser=browserProcess(profile)
   // A browser that is still closing (the last run, or a Studio that just stopped) holds the profile for a moment.
   try{await browser.ready}catch{await wait(2500);browser=browserProcess(profile);await browser.ready}
   browser.tabs++
   if(localPages)browser.hosts.set('127.0.0.1',false)
   const {targetId}=await browser.send('Target.createTarget',{url:'about:blank'})
   const {sessionId}=await browser.send('Target.attachToTarget',{targetId,flatten:true})
   const send=(method,params)=>browser.send(method,params,sessionId)
   tab={browser,targetId,sessionId,send,dialog:null}
   tab.stop=browser.listen(sessionId,async(method,params)=>{
     if(method==='closed'){tab=null;return}
     // Alerts and confirmations would stop the page: they are dismissed and reported with the next view.
     if(method==='Page.javascriptDialogOpening'){tab.dialog=String(params.message||'').slice(0,300);send('Page.handleJavaScriptDialog',{accept:params.type==='alert'}).catch(()=>{})}
   })
   await Promise.all([send('Page.enable'),send('Runtime.enable'),send('Emulation.setDeviceMetricsOverride',{width:1280,height:900,deviceScaleFactor:1,mobile:false})])
   return tab
 }
 async function evaluate(expression){
   const t=await open()
   for(let attempt=0;;attempt++){
     try{
       const r=await t.send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true})
       if(r.exceptionDetails)throw Error('The page script failed.')
       return r.result?.value
     }catch(e){
       // A page that is navigating has no context for a moment.
       if(attempt<3&&/context|navigat|Cannot find/i.test(e.message)){await wait(400);continue}
       throw e
     }
   }
 }
 // Waits until the page has loaded after an action, at most ten seconds.
 async function settle(){
   await wait(350)
   const until=Date.now()+10000
   while(Date.now()<until&&!signal?.aborted){
     try{if(await evaluate('document.readyState')==='complete')break}catch{}
     await wait(250)
   }
   await wait(250)
 }
 // The page as the agent reads it: a long page's text is shortened to the parts that match look_for.
 async function view(lookFor='',most=6000){
   const p=await evaluate(pageScript())
   if(!p)throw Error('The page could not be read.')
   const lines=String(p.text||'').split(/\n+/).map(l=>l.replace(/\s+/g,' ').trim()).filter(Boolean)
   let text=lines.join('\n')
   if(text.length>most){
     const words=String(lookFor||'').toLowerCase().split(/\W+/).filter(w=>w.length>2)
     if(words.length){
       const keep=new Set()
       lines.forEach((l,i)=>{if(words.some(w=>l.toLowerCase().includes(w)))for(let j=Math.max(0,i-1);j<=Math.min(lines.length-1,i+2);j++)keep.add(j)})
       const picked=[...keep].sort((a,b)=>a-b).map(i=>lines[i]).join('\n')
       text=(picked||text).slice(0,most)+(picked.length>most||picked?'\n… (only the parts that match "'+String(lookFor).slice(0,60)+'" are shown)':'')
     }else text=text.slice(0,most)+'\n… ('+(text.length-most)+' more characters: use browser_view with look_for to find a part)'
   }
   const dialog=tab?.dialog;if(tab)tab.dialog=null
   return 'Page: '+(p.title||'(no title)')+'\nAddress: '+p.url+(dialog?'\nThe page showed a message: '+dialog:'')+'\n\nText:\n'+(text||'(no text)')+'\n\nElements (use these numbers):\n'+(p.elements.join('\n')||'(none)')
 }
 const refused=answer=>answer==='unattended'?{content:'Nobody is chatting in this run (it was started by a schedule, a webhook or another app), so this step cannot be approved and did not happen. Finish the task without it.',error:true,denied:true}
   :{content:'The person denied this, so it did not happen. Do not try it again. Ask them, or find another way.',error:true,denied:true}
 // Clicking or pressing Enter commits when it submits a form that sends data, or its label says so.
 async function allowed(info,action){
   const committing=info.submits&&info.method==='post'||committingLabel(info.label)
   if(!committing)return true
   const text=action+' on '+info.host+(info.fields.length?'\n'+info.fields.join('\n'):'')
   note(text)
   return approve({shell:'browser',command:text})
 }
 async function element(id){
   if(!Number.isInteger(Number(id))||Number(id)<1)throw Error('Give the number of an element from the latest view.')
   const info=await evaluate(elementScript(id))
   if(!info)throw Error('Element '+id+' is not on the page. The page may have changed: look at the latest view.')
   return info
 }
 async function goTo(address){
   const text=String(address||'').trim()
   let url
   try{url=new URL(/^[a-z][a-z0-9+.-]*:/i.test(text)?text:'https://'+text)}catch{throw Error('That is not a web address. Give one like https://example.com/page.')}
   if(!['http:','https:'].includes(url.protocol)||url.username||url.password)throw Error('Only http and https addresses can be opened.')
   if(await privateHost(url.hostname,hosts))throw Error('Addresses on this computer or a private network cannot be opened.')
   const t=await open()
   const r=await t.send('Page.navigate',{url:url.href})
   if(r.errorText)throw Error(r.errorText==='net::ERR_BLOCKED_BY_CLIENT'?'Addresses on this computer or a private network cannot be opened.':'Could not open '+url.host+' ('+r.errorText.replace(/^net::/,'')+').')
   await settle()
 }
 return {
   async open({url,look_for}){await goTo(url);return view(look_for)},
   async view({look_for}){return view(look_for)},
   async click({element:id}){
     const info=await element(id),answer=await allowed(info,'Click "'+(info.label||'element '+id)+'"'+(info.submits?' to submit the form':''))
     if(answer!==true)return refused(answer)
     signal?.throwIfAborted()
     const t=await open()
     if(info.hit){
       for(const type of ['mouseMoved','mousePressed','mouseReleased'])await t.send('Input.dispatchMouseEvent',{type,x:info.x,y:info.y,button:'left',clickCount:type==='mouseMoved'?0:1})
     }else await evaluate('document.querySelector(\'[data-agent-id="'+Number(id)+'"]\')?.click()')
     await settle()
     return view()
   },
   async type({element:id,text,submit}){
     const info=await element(id)
     const value=String(text??'')
     if(value.length>5000)throw Error('Type at most 5,000 characters at a time.')
     // Date, time, colour and range fields take their value directly: typed keys do not fill them.
     if(info.tag==='INPUT'&&['date','time','datetime-local','month','week','color','range'].includes(info.type)){
       await evaluate(`(()=>{const el=document.querySelector('[data-agent-id="${Number(id)}"]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,${JSON.stringify(value)});el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}))})()`)
     }else if(info.tag==='SELECT'){
       const ok=await evaluate(`(()=>{const el=document.querySelector('[data-agent-id="${Number(id)}"]'),want=${JSON.stringify(value.toLowerCase())};const o=[...el.options].find(o=>o.text.trim().toLowerCase()===want||o.value.toLowerCase()===want)||[...el.options].find(o=>o.text.toLowerCase().includes(want));if(!o)return false;el.value=o.value;el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));return true})()`)
       if(!ok)throw Error('Element '+id+' has no option "'+value.slice(0,60)+'". Choose one of the options in the view.')
     }else{
       if(!info.field)throw Error('Element '+id+' is not a text field. Use browser_click for buttons, links and checkboxes.')
       await evaluate(`(()=>{const el=document.querySelector('[data-agent-id="${Number(id)}"]');el.focus();if(el.select)el.select();else{const r=document.createRange();r.selectNodeContents(el);const s=getSelection();s.removeAllRanges();s.addRange(r)}})()`)
       const t=await open()
       if(value)await t.send('Input.insertText',{text:value})
       else await t.send('Input.dispatchKeyEvent',{type:'keyDown',key:'Delete',code:'Delete',windowsVirtualKeyCode:46}).then(()=>t.send('Input.dispatchKeyEvent',{type:'keyUp',key:'Delete',code:'Delete',windowsVirtualKeyCode:46}))
     }
     if(submit){
       const answer=await allowed({...(await element(id)),submits:info.form,label:''},'Submit the form')
       if(answer!==true)return refused(answer)
       signal?.throwIfAborted()
       const t=await open()
       await t.send('Input.dispatchKeyEvent',{type:'keyDown',key:'Enter',code:'Enter',windowsVirtualKeyCode:13,text:'\r'})
       await t.send('Input.dispatchKeyEvent',{type:'keyUp',key:'Enter',code:'Enter',windowsVirtualKeyCode:13})
       await settle()
     }
     return view()
   },
   async back(){
     const t=await open(),h=await t.send('Page.getNavigationHistory')
     if(h.currentIndex<1)throw Error('There is no earlier page in this tab.')
     await t.send('Page.navigateToHistoryEntry',{entryId:h.entries[h.currentIndex-1].id})
     await settle()
     return view()
   },
   async screenshot(){
     const t=await open(),r=await t.send('Page.captureScreenshot',{format:'jpeg',quality:70})
     return {type:'image/jpeg',data:r.data}
   },
   close(){
     closed=true
     const t=tab;tab=null
     if(!t||t.browser.closed)return
     t.stop?.()
     t.browser.send('Target.closeTarget',{targetId:t.targetId}).catch(()=>{})
     if(--t.browser.tabs<=0)t.browser.close()
   }
 }
}
if(typeof module!=='undefined')module.exports={findBrowser,browserProcess,createBrowser,committingLabel,privateHost}
