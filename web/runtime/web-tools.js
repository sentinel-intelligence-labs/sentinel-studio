// Tools that reach other services: MCP servers, HTTP tools, news, papers, web search and reading web pages, and the
// Slack, Teams, email and webhook actions.
// In the browser and in a deployed agent the runtime files share one scope; in Node each loads what it uses.
if(typeof securityRules!=='function')var securityRules=require('./security').securityRules
if(typeof markupTools!=='function')var markupTools=require('./security').markupTools
if(typeof withoutSecrets!=='function')var withoutSecrets=require('./security').withoutSecrets
if(typeof rememberSecrets!=='function')var rememberSecrets=require('./security').rememberSecrets
// Signed-in MCP servers (mcp-auth.js): loaded only on the server, where a named server may need a renewed token.
const mcpTokenSource=()=>typeof mcpAccessToken==='function'?mcpAccessToken:require('./mcp-auth').mcpAccessToken
// Server-side only. MCP servers and their tokens come from server settings, never from the project.
// name is an approved tool on the STUDIO_MCP_URL server (MCP tool blocks), or a request for a named server
// (tool plugins): {servers:true}, {server,list:true} or {server,tool,write}.
// A named server is a web address (STUDIO_MCP_SERVER_NAME_URL, Streamable HTTP) or a program on this server
// (STUDIO_MCP_SERVER_NAME_COMMAND, stdio; see mcp-stdio.js).
// Every tool a server lists, up to ten pages. send(method,params,notify,tolerant) is the transport's request.
async function mcpTools(send){
 const listed=[]
 let cursor
 for(let page=0;page<10;page++){
   const data=await send('tools/list',cursor?{cursor}:{})
   listed.push(...(Array.isArray(data.tools)?data.tools:[]))
   cursor=data.nextCursor
   if(!cursor)break
 }
 return listed
}
// A named server's tool list, or a call to one of its tools, over either transport.
async function mcpNamed(name,input,allowed,send,host){
 const visible=(await mcpTools(send)).filter(t=>typeof t?.name==='string'&&(!allowed||allowed.has(t.name)))
 if(name.list)return {server:String(name.server).toUpperCase(),host,tools:visible.slice(0,200).map(t=>({name:t.name,title:typeof t.title==='string'?t.title.slice(0,100):undefined,
   description:String(t.description||'').slice(0,1000),inputSchema:t.inputSchema&&typeof t.inputSchema==='object'?t.inputSchema:{type:'object'},annotations:t.annotations&&typeof t.annotations==='object'?t.annotations:{}}))}
 const tool=visible.find(t=>t.name===name.tool)
 if(!tool)throw Error('MCP tool '+String(name.tool).slice(0,128)+' is not available on '+String(name.server).toUpperCase()+'.')
 // The server's current annotations decide: a tool it does not mark read-only runs only as a write, after a person approves.
 if(!name.write&&tool.annotations?.readOnlyHint!==true)throw Error('MCP tool '+tool.name+' can change data. Import it again so Studio asks a person to approve each run.')
 if(!input||typeof input!=='object'||Array.isArray(input)||JSON.stringify(input).length>20000)throw Error('Provide the inputs for '+tool.name+'.')
 const data=await send('tools/call',{name:tool.name,arguments:input},false,true)
 const answer=(data.content||[]).filter(c=>c.type==='text').map(c=>c.text).join('\n')||(data.structuredContent?JSON.stringify(data.structuredContent):'')
 if(data.isError)throw Error(tool.name+' reported an error: '+(answer||'no details').replace(/\s+/g,' ').slice(0,500))
 if(!answer)throw Error('MCP returned no text.')
 const structured=data.structuredContent&&typeof data.structuredContent==='object'&&!Array.isArray(data.structuredContent)?data.structuredContent:undefined
 return {answer:answer.slice(0,16000),...(structured?{data:structured}:{})}
}
// A named server that runs as a program: the same requests over its running stdio connection.
async function mcpSession(name,input,allowed,connection,signal){
 const send=async(method,params,notify=false,tolerant=false)=>{
   const reply=await connection.request(method,params,signal,notify)
   if(notify)return
   if(reply.jsonrpc!=='2.0'||!reply.result||reply.result.isError&&!tolerant)throw Error(reply.error?.message?'MCP server error: '+String(reply.error.message).slice(0,300):'MCP server did not return a successful result.')
   return reply.result
 }
 return mcpNamed(name,input,allowed,send,'program on this server')
}
function mcpRequest(env,name,input,signal){return withoutSecrets(env,()=>mcpCall(env,name,input,signal))}
async function mcpCall(env,name,input,signal){
 const named=name&&typeof name==='object'
 let address,token,allowed,command
 if(named){
   if(name.servers){
     const names=new Set(Object.keys(env).map(k=>k.match(/^STUDIO_MCP_SERVER_([A-Z0-9_]{1,40})_(URL|COMMAND)$/)?.[1]).filter(Boolean))
     if(env.STUDIO_MCP_URL)names.add('DEFAULT')
     return {servers:[...names].sort()}
   }
   const server=String(name.server||'').toUpperCase()
   if(!/^[A-Z0-9_]{1,40}$/.test(server))throw Error('Choose an MCP server.')
   address=env['STUDIO_MCP_SERVER_'+server+'_URL']||(server==='DEFAULT'?env.STUDIO_MCP_URL:'')
   token=env['STUDIO_MCP_SERVER_'+server+'_TOKEN']||(server==='DEFAULT'?env.STUDIO_MCP_TOKEN:'')
   command=!address&&env['STUDIO_MCP_SERVER_'+server+'_COMMAND']
   if(!address&&!command)throw Error('Set STUDIO_MCP_SERVER_'+server+'_URL or _COMMAND on the server, or add the '+server+' MCP server in Connections.')
   const list=env['STUDIO_MCP_SERVER_'+server+'_TOOLS']
   if(list)allowed=new Set(list.split(',').map(v=>v.trim()).filter(Boolean))
 }else{
   allowed=new Set((env.STUDIO_MCP_TOOLS||'').split(',').map(v=>v.trim()).filter(Boolean))
   if(!env.STUDIO_MCP_URL||!allowed.size)throw Error('Set STUDIO_MCP_URL and STUDIO_MCP_TOOLS on the Studio server, then restart it.')
   address=env.STUDIO_MCP_URL;token=env.STUDIO_MCP_TOKEN
 }
 // A program starts once (allowing for a first download) and then has a minute for each request.
 if(command){
   const connection=await (typeof mcpStdio==='function'?mcpStdio:require('./mcp-stdio').mcpStdio)(String(name.server).toUpperCase(),command,env['STUDIO_MCP_SERVER_'+String(name.server).toUpperCase()+'_ENV'])
   signal?.throwIfAborted()
   return mcpSession(name,input,allowed,connection,AbortSignal.any([signal,AbortSignal.timeout(60000)].filter(Boolean)))
 }
 const timeout=AbortSignal.any([signal,AbortSignal.timeout(named?30000:20000)].filter(Boolean))
 const url=securityRules().checkAddress(address,'Use HTTPS or a loopback MCP server.')
 const headers={'Content-Type':'application/json',Accept:'application/json, text/event-stream'}
 // A server signed in with OAuth renews its access token from the refresh token in the settings, once per 401.
 const server=named?String(name.server).toUpperCase():'',renewable=named&&!!env['STUDIO_MCP_SERVER_'+server+'_REFRESH_TOKEN']
 const renewedToken=async again=>{const access=await mcpTokenSource()(env,server,timeout,again);rememberSecrets({ACCESS_TOKEN:access});return access}
 if(renewable)token=await renewedToken()
 if(token)headers.Authorization='Bearer '+token
 let id=0,renewed=false
 async function send(method,params,notify=false,tolerant=false){
   const request={jsonrpc:'2.0',method,params}
   if(!notify)request.id=++id
   const res=await fetch(url,{headers,method:'POST',redirect:'error',signal:timeout,body:JSON.stringify(request)})
   if(res.status===401&&renewable&&!renewed){
     await res.body?.cancel();renewed=true
     headers.Authorization='Bearer '+await renewedToken(true)
     return send(method,params,notify,tolerant)
   }
   if(res.status===401)throw Error((named?server:'The MCP server')+' asks to sign in. '+(named?'Sign in to '+server+' in Keys & connections → MCP servers, or set its token.':'Check STUDIO_MCP_TOKEN.'))
   if(!res.ok)throw Error('MCP request failed ('+res.status+').')
   if(method==='initialize'&&res.headers.has('mcp-session-id'))headers['Mcp-Session-Id']=res.headers.get('mcp-session-id')
   if(notify){await res.body?.cancel();return}
   const stream=res.headers.get('content-type')?.includes('text/event-stream')
   let buf='',size=0
   for await(const chunk of res.body.pipeThrough(new TextDecoderStream())){
     size+=chunk.length
     if(size>500000)throw Error('MCP response too large.')
     buf+=chunk
     if(stream){
       const frames=buf.split(/\r?\n\r?\n/);buf=frames.pop()
       for(const frame of frames){
         const data=frame.split(/\r?\n/).filter(l=>l.startsWith('data:')).map(l=>l.slice(5)).join('\n')
         if(!data)continue
         const value=JSON.parse(data)
         if(value.id===id)return result(value,tolerant)
       }
     }
   }
   return result(JSON.parse(buf),tolerant)
 }
 // A tool's own error (isError) is passed back for tool plugins, so the agent can read it and adjust.
 function result(value,tolerant){
   if(value.jsonrpc!=='2.0'||value.id!==id||!value.result||value.result.isError&&!tolerant)throw Error('MCP server did not return a successful result.')
   return value.result
 }
 try{
   const init=await send('initialize',{protocolVersion:'2025-11-25',capabilities:{},clientInfo:{name:'Sentinel Studio',version:'1.0'}})
   if(!['2025-11-25','2025-06-18','2025-03-26'].includes(init.protocolVersion)||!init.capabilities?.tools)throw Error('MCP server must support tools over Streamable HTTP.')
   headers['MCP-Protocol-Version']=init.protocolVersion
   await send('notifications/initialized',{},true)
   if(named)return await mcpNamed(name,input,allowed,send,url.host)
   const listed=await mcpTools(send)
   const tools=[]
   for(const t of listed){
     if(!allowed.has(t.name)||t.annotations?.readOnlyHint===false||t.inputSchema?.type!=='object')continue
     // Tools whose inputs are all plain values (text, numbers, yes/no), up to 8 of them.
     const props=Object.entries(t.inputSchema.properties||{})
     if(!props.length||props.length>8||!props.every(([k,p])=>/^[A-Za-z_]\w{0,39}$/.test(k)&&['string','number','integer','boolean'].includes(p?.type)))continue
     const required=new Set(Array.isArray(t.inputSchema.required)?t.inputSchema.required:[])
     tools.push({name:t.name,arg:props[0][0],description:String(t.description||'').slice(0,300),
       params:props.map(([k,p])=>({name:k,type:p.type,required:required.has(k)||props.length===1,description:String(p.description||k).replace(/\s+/g,' ').slice(0,300)}))})
   }
   if(!name)return {tools,host:url.host}
   const tool=tools.find(t=>t.name===name)
   if(!tool)throw Error('Select an approved MCP tool.')
   // Plain text fills the first input. Named inputs arrive as an object and are converted to the tool's types.
   let args
   if(typeof input==='string'){
     if(!input.trim()||input.length>12000)throw Error('Provide up to 12,000 characters for the MCP tool.')
     const missing=tool.params.filter(p=>p.required&&p.name!==tool.arg)
     if(missing.length)throw Error(name+' needs '+missing.map(p=>p.name).join(', ')+'. Use a tool loop so the model fills each input.')
     args={[tool.arg]:tool.params[0].type==='string'?input:input.trim()}
   }else if(input&&typeof input==='object'&&!Array.isArray(input))args=input
   else throw Error('Provide the MCP tool input.')
   const out={}
   for(const p of tool.params){
     const v=args[p.name]
     if(v===undefined||v===null||v===''){if(p.required)throw Error(name+' needs '+p.name+'.');continue}
     const text=typeof v==='string'?v:JSON.stringify(v)
     if(text.length>12000)throw Error(p.name+' is too long.')
     if(p.type==='string')out[p.name]=text
     else if(p.type==='boolean'){if(!/^(true|false|yes|no)$/i.test(text.trim()))throw Error(p.name+' must be true or false.');out[p.name]=/^(true|yes)$/i.test(text.trim())}
     else{const num=Number(text);if(!Number.isFinite(num)||p.type==='integer'&&!Number.isInteger(num))throw Error(p.name+' must be a '+(p.type==='integer'?'whole number':'number')+'.');out[p.name]=num}
   }
   const data=await send('tools/call',{name,arguments:out})
   const answer=data.content?.filter(c=>c.type==='text').map(c=>c.text).join('\n')||JSON.stringify(data.structuredContent)
   if(!answer)throw Error('MCP returned no text.')
   return {answer:answer.slice(0,16000)}
 }finally{
   if(headers['Mcp-Session-Id'])await fetch(url,{method:'DELETE',headers,redirect:'error',signal:AbortSignal.timeout(1500)}).then(r=>r.body?.cancel()).catch(()=>{})
 }
}
// Calls an administrator-approved HTTP endpoint. Approved hosts and credentials come only from server settings,
// never from the project. Upstream error text is not passed on.
function httpTool(env,tool,input,signal){return withoutSecrets(env,()=>httpCall(env,tool,input,signal))}
async function httpCall(env,tool,input,signal){
 const name=String(tool?.name||'HTTP API')
 const rules=securityRules(),hosts=rules.hostList(env.STUDIO_HTTP_HOSTS)
 if(!hosts.length)throw Error('Set STUDIO_HTTP_HOSTS on the Studio server to approve API hosts, then restart it.')
 // Named parameters arrive as an object; plain text fills {{input}}.
 const values=typeof input==='string'?{input}:input&&typeof input==='object'&&!Array.isArray(input)?Object.fromEntries(Object.entries(input).map(([k,v])=>[k,typeof v==='string'?v:JSON.stringify(v??'')])):null
 const needsInput=/\{\{\w+\}\}/.test((tool.url||'')+(tool.method==='POST'?tool.body||'{{input}}':''))
 if(!values||(needsInput&&!Object.values(values).some(v=>v.trim()))||JSON.stringify(values).length>8000)throw Error('Send 1 to 8,000 characters to '+name+'.')
 values.input??=values.query??Object.values(values)[0]
 const fill=(text,encode)=>text.replace(/\{\{(\w+)\}\}/g,(_,k)=>{
   if(!Object.hasOwn(values,k))throw Error(name+' needs a value for {{'+k+'}}.')
   return encode(values[k].trim())
 })
 const method=tool.method==='POST'?'POST':'GET'
 const address=fill(String(tool.url||''),encodeURIComponent)
 let url
 try{url=new URL(address)}catch{throw Error('Check the address of '+name+'.')}
 rules.checkAddress(url,'Use an HTTPS address for '+name+'.')
 const host=url.hostname.toLowerCase()
 if(!rules.hostApproved(host,hosts))throw Error(host+' is not an approved API host. Add it to STUDIO_HTTP_HOSTS on the server.')
 const headers={Accept:'application/json, text/plain;q=0.9'}
 if(tool.credential){
   const key=String(tool.credential).toUpperCase()
   if(!/^[A-Z0-9_]{1,40}$/.test(key))throw Error('Use letters, numbers or _ for the credential name of '+name+'.')
   const secret=env['STUDIO_HTTP_KEY_'+key],header=env['STUDIO_HTTP_HEADER_'+key]
   if(!secret)throw Error('Set STUDIO_HTTP_KEY_'+key+' on the Studio server, then restart it.')
   if(header&&!/^[A-Za-z0-9-]{1,60}$/.test(header))throw Error('Check STUDIO_HTTP_HEADER_'+key+' on the server.')
   headers[header||'Authorization']=header?secret:'Bearer '+secret
 }
 let body
 if(method==='POST'){
   body=fill(String(tool.body||'{"input":"{{input}}"}'),v=>JSON.stringify(v).slice(1,-1))
   try{JSON.parse(body)}catch{throw Error('The request body of '+name+' must be valid JSON.')}
   headers['Content-Type']='application/json'
 }
 let response
 try{response=await fetch(url,{method,headers,body,redirect:'error',signal:AbortSignal.any([signal,AbortSignal.timeout(15000)])})}
 catch{signal.throwIfAborted();throw Error(name+' could not be reached. Check the address and network.')}
 let text='',size=0
 if(response.body)for await(const chunk of response.body.pipeThrough(new TextDecoderStream())){
   size+=chunk.length
   if(size>200000)throw Error(name+' returned more than 200,000 characters.')
   text+=chunk
 }
 if(!response.ok)throw Error(name+' returned HTTP '+response.status+'.')
 let value=text.trim()
 const path=String(tool.field||'').trim()
 if(path){
   let data
   try{data=JSON.parse(text)}catch{throw Error(name+' did not return JSON.')}
   for(const key of path.split('.')){
     if(data==null||typeof data!=='object'||!Object.hasOwn(data,key))throw Error(name+' returned no field "'+path+'".')
     data=data[key]
   }
   value=typeof data==='string'?data:JSON.stringify(data)
 }
 if(!value)throw Error(name+' returned an empty response.')
 value=value.slice(0,8000)
 return {answer:value,value,status:String(response.status)}
}
// Public headlines only. Do not infer article content from the feed.
async function newsSearch(input,signal,retry=true){
 const topic=String(input||'').replace(/\s+/g,' ').trim()
 if(!topic||topic.length>300)throw Error('Enter a short news topic, up to 300 characters.')
 const url=new URL('https://news.google.com/rss/search')
 url.search=new URLSearchParams({q:topic+' when:7d',hl:'en-US',gl:'US',ceid:'US:en'})
 const abort=AbortSignal.any([signal,AbortSignal.timeout(15000)])
 let xml
 // Google News sometimes refuses a burst of requests. Try once more after a short pause.
 for(let attempt=1;!xml;attempt++){
   try{
     const response=await fetch(url.href,{signal:abort,headers:{Accept:'application/rss+xml, application/xml'}})
     if(!response.ok)throw Error()
     const text=await response.text()
     if(!/<channel\b/i.test(text))throw Error()
     xml=text
   }catch{
     signal.throwIfAborted()
     if(attempt>=2||abort.aborted)throw Error('Google News is unavailable. Check your connection and try again.')
     await new Promise(r=>setTimeout(r,1500))
   }
 }
 function decode(s){
   const entities={amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",nbsp:' '}
   return s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g,'$1').replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi,(m,x)=>{
     if(x[0]!=='#')return entities[x]??m
     const code=Number(x.slice(1).replace(/^x/i,'0x'))
     return code>0&&code<=0x10ffff?String.fromCodePoint(code):m
   }).replace(/\s+/g,' ').trim()
 }
 const items=[],now=Date.now()
 for(const [,item] of xml.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/gi)){
   const field=name=>decode(item.match(new RegExp('<'+name+'\\b[^>]*>([\\s\\S]*?)</'+name+'>','i'))?.[1]||'')
   const url=field('link'),publisher=field('source'),date=Date.parse(field('pubDate'))
   let title=field('title')
   if(publisher&&title.endsWith(' - '+publisher))title=title.slice(0,-publisher.length-3)
   if(!title||!publisher||!/^https:\/\/news\.google\.com\/(?:rss\/)?articles\/[^\s]+$/.test(url))continue
   if(!Number.isFinite(date)||date>now||now-date>7*86400000)continue
   items.push({title,publisher,url,date:new Date(date).toISOString()})
 }
 const seen=new Set(),sources=[]
 for(const item of items.sort((a,b)=>b.date.localeCompare(a.date))){
   const id=item.title.toLowerCase().replace(/[^\p{L}\p{N}]/gu,'')
   if(!id||seen.has(id)||seen.has(item.url))continue
   seen.add(id);seen.add(item.url);sources.push(item)
   if(sources.length===5)break
 }
 // A long question finds nothing; its names often do ("Was gibt es Neues bei Siemens?" → Siemens).
 const names=topic.split(' ').slice(1).map(w=>w.replace(/[?!.,;:]+$/,'')).filter(w=>/^\p{Lu}[\p{L}\d&.-]+$/u.test(w)).join(' ')
 if(!sources.length&&retry&&names&&names!==topic)return newsSearch(names,signal,false)
 if(!sources.length)return {sources,answer:'No headlines found for the past seven days. Try a shorter topic or a company name.'}
 const answer=sources.map((s,i)=>(i+1)+'. '+s.title+'\n'+s.publisher+' | '+s.date.slice(0,16).replace('T',' ')+' UTC\n'+s.url).join('\n\n')
 return {title:sources[0].title,url:sources[0].url,sources,answer}
}

async function paperSearch(input,focus,signal){
 if(typeof input!=='string'||!input.trim()||input.length>2000)throw Error('Enter a research topic up to 2,000 characters.')
 const topic=input.replace(/^\s*(?:what (?:is|are)|how (?:does|do)|tell me about|explain|summarize|compare)\s+/i,'').replace(/^\s*(?:please\s+)?(?:(?:do|conduct|perform|give me|write)\s+)?(?:a\s+)?(?:research|report|survey|literature review|find papers)\s+(?:on|about|into)\s+/i,'').replace(/\b(?:the\s+)?(?:sota|state[- ]of[- ]the[- ]art|latest|recent|current)\s+(?:(?:research|papers|work|studies|findings)\s+)?(?:(?:on|in|about|of)\s+)?/ig,'').replace(/[?.!]+$/,'').trim().slice(0,240)||input.trim().slice(0,240)
 const suffix=focus==='Surveys'?' survey':focus==='Evaluations'?' benchmark':focus==='Replication studies'?' replication reproducibility':''
 const query=topic+suffix
 const now=new Date(),date=now.toISOString().slice(0,10)
 const from=(now.getUTCFullYear()-1)+'-01-01'
 const recent=focus==='Recent research'
 async function get(url){
   const res=await fetch(url,{redirect:'error',signal:AbortSignal.any([signal,AbortSignal.timeout(10000)])})
   if(!res.ok)throw Error('Index unavailable')
   return res.json()
 }
 function highlight(abstract){
   const text=abstract.replace(/<[^>]*>/g,' ').replace(/\s+/g,' ').trim()
   const sentences=text.split(/(?<=[.!?])\s+(?=[A-Z])/).filter(t=>t.length>45&&t.length<460&&!/https?:\/\//i.test(t))
   const score=s=>Number(/\b(?:find|show|demonstrate|reveal|observed|found|shows|outperform|achieve|results indicate|improve[ds]|reduce[ds])\b/i.test(s))*5+
     Number(/\b(?:evaluate|investigate|propose|introduce|identify|challenges|categorize|compare|present|analyze|examine|taxonomy|systematically)\b/i.test(s))*3+
     Number(/\d\s*%/.test(s))*2-Number(/\b(?:we believe|we hope|future research|promising pathway)\b/i.test(s))*6
   const best=sentences.slice().sort((a,b)=>score(b)-score(a))[0]
   const second=sentences.filter(s=>s!==best&&score(s)>=3).sort((a,b)=>score(b)-score(a))[0]
   return sentences.filter(s=>s===best||s===second).join(' … ').replace(/\\%/g,'%')
 }
 let works=[],index='OpenAlex',failed=false
 try{
   const filter=(recent?'from_publication_date:'+from+',':'')+'to_publication_date:'+date+',is_retracted:false'
   const data=await get('https://api.openalex.org/works?search='+encodeURIComponent(query)+'&filter='+filter+'&per_page=12&select=title,publication_date,doi,id,abstract_inverted_index')
   works=data.results.map(w=>{
     const tokens=[]
     for(const [word,positions] of Object.entries(w.abstract_inverted_index||{}))for(const i of positions)if(i<3000)tokens[i]=word
     const abstract=tokens.join(' ').trim().slice(0,3200)
     return {title:w.title,date:w.publication_date,url:w.doi||w.id,abstract,excerpt:highlight(abstract)}
   })
 }catch{signal.throwIfAborted();failed=true}
 if(!works.length){
   index='Crossref'
   try{
     const data=await get('https://api.crossref.org/works?query.title='+encodeURIComponent(query)+'&rows=12&filter='+(recent?'from-pub-date:'+from+',':'')+'until-pub-date:'+date)
     works=data.message.items.map(w=>({title:w.title?.[0],date:w.published?.['date-parts']?.[0]?.join('-'),url:'https://doi.org/'+w.DOI,abstract:String(w.abstract||'').replace(/<[^>]*>/g,' ').slice(0,3200),excerpt:highlight(w.abstract||'')}))
     failed=false
   }catch{signal.throwIfAborted();failed=true}
 }
 const terms=topic.toLowerCase().match(/[\p{L}\p{N}]+/gu)||[]
 const ranked=works.filter(w=>w.title&&/^https:\/\//i.test(w.url)&&w.date).map((w,i)=>{
   const title=w.title.toLowerCase().replace(/large language models?/g,'llm')
   const score=terms.filter(t=>title.includes(t)).length*3+(w.excerpt?2:0)+(recent?Number(w.date.slice(0,4))-now.getUTCFullYear():0)-i/20
   return {...w,index,score}
 }).sort((a,b)=>b.score-a.score)
 const sources=ranked.slice(0,5)
 const answer=sources.slice(0,3).map(s=>s.title+' ('+s.date+')\n'+s.url+(s.excerpt?'\nAbstract excerpt · '+s.excerpt:'')).join('\n\n')
 return {sources,query,topic,focus,failed,title:sources[0]?.title,url:sources[0]?.url,answer:answer||(failed?'Public indexes unavailable.':'No matching papers.')}
}
async function webResearch(query,key,signal,options={}){
 if(typeof query!=='string'||query.length>400||!query.trim())throw Error('Enter a search phrase up to 400 characters.')
 const count=Math.min(10,Math.max(1,Number(options.results)||3))
 const excerpt=Math.min(20000,Math.max(200,Number(options.excerpt)||1800))
 if(!key||options.searchProvider==='Public sources'){
   if(options.searchProvider==='Tavily')throw Error('This tool is set to Tavily. Choose Automatic in the Web research block or add a key in Keys & connections.')
   // A request for news gets dated headlines. A question that is only time-sensitive ("today", "latest") gets web pages
   // plus a few recent headlines, so research is not reduced to headlines. Never substitute encyclopedia text for live coverage.
   const headlines=async()=>{
     const topic=query.replace(/^(?:please\s+)?(?:what(?:'s| is| are)|show me|find|get|give me)\s+/i,'')
       .replace(/^(?:the\s+)?(?:latest\s+|recent\s+|today's\s+)?(?:news|headlines?)\s+(?:on|about|for|in)\s+/i,'')
       .replace(/[?!]+$/,'').trim()||query
     return newsSearch(topic.slice(0,300),signal)
   }
   const listed=result=>result.sources.map(s=>s.title+'\n'+s.url+'\nHeadline only · '+s.publisher+' · '+s.date).join('\n\n')
   if(/\b(?:news|headlines?|breaking|current events|market updates?)\b/i.test(query)){
     const result=await headlines(),sources=result.sources.slice(0,count)
     return {...result,sources,answer:sources.length?listed({sources}):result.answer}
   }
   const recent=options.recent||/\b(?:today|yesterday|latest|this week)\b/i.test(query)
   const news=recent?headlines().catch(e=>{signal.throwIfAborted();return null}):null
   // The open web: search results, then the top pages read in parallel, each cut to the passages that match the query.
   // Wikipedia stands in when the search engine refuses automated requests.
   try{
     const found=(await duckResults(query,signal)).slice(0,count)
     const read=await Promise.all(found.map(async r=>{
       // One slow site must not hold up the search: each page gets 25 seconds in all.
       try{const p=await readWebPage(r.url,AbortSignal.any([signal,AbortSignal.timeout(25000)]),query,null,{most:excerpt});return {title:(r.title||p.title).slice(0,170),url:p.url,excerpt:p.excerpt,kind:'Page excerpt'}}
       catch(e){if(signal.aborted)throw e;return r.excerpt?{title:r.title.slice(0,170),url:r.url,excerpt:r.excerpt,kind:'Search snippet'}:null}
     }))
     const sources=read.filter(Boolean),recentNews=(await news)?.sources.slice(0,3)||[]
     if(sources.length)return {sources:[...sources,...recentNews],title:sources[0].title,url:sources[0].url,
       answer:sources.map(s=>s.title+'\n'+s.url+'\n'+s.kind+' · '+s.excerpt).join('\n\n')+(recentNews.length?'\n\nRecent headlines\n\n'+listed({sources:recentNews}):'')}
   }catch(e){signal.throwIfAborted()}
   if(news){
     const result=await news
     if(result?.sources.length){const sources=result.sources.slice(0,count);return {...result,sources,answer:listed({sources})}}
   }
   const params=new URLSearchParams({action:'query',format:'json',formatversion:'2',generator:'search',gsrlimit:String(count),
     prop:'extracts|info',inprop:'url',exintro:'1',explaintext:'1',exlimit:String(count),gsrsearch:query})
   let pages
   // Wikipedia sometimes refuses a burst of requests. Try once more after a short pause.
   for(let attempt=1;!pages;attempt++){
     try{
       const r=await fetch('https://en.wikipedia.org/w/api.php?'+params,{signal:AbortSignal.any([signal,AbortSignal.timeout(15000)]),
         headers:{'User-Agent':'SentinelStudio/1.0 (https://sentinel-intelligence.ai/)'}})
       if(!r.ok)throw Error()
       const data=await r.json()
       if(data.error)throw Error()
       pages=data.query?.pages||[]
     }catch{
       signal.throwIfAborted()
       if(attempt>=2)throw Error('Wikipedia is unavailable. Check your connection or try again later.')
       await new Promise(r=>setTimeout(r,1500))
     }
   }
   const sources=pages.filter(p=>p.title&&p.extract?.trim()&&/^https:\/\/en\.wikipedia\.org\//.test(p.fullurl))
     .sort((a,b)=>a.index-b.index).slice(0,count)
     .map(p=>({title:p.title,url:p.fullurl,excerpt:p.extract.trim().slice(0,excerpt),kind:'Wikipedia excerpt'}))
   return {sources,title:sources[0]?.title,url:sources[0]?.url,answer:sources.map(s=>s.title+'\n'+s.url+'\n'+s.kind+' · '+s.excerpt).join('\n\n')}
 }
 const response=await fetch('https://api.tavily.com/search',{method:'POST',redirect:'error',signal:AbortSignal.any([signal,AbortSignal.timeout(20000)]),
   headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},
   body:JSON.stringify({query,max_results:count,include_raw_content:true,search_depth:options.depth==='advanced'?'advanced':'basic',...(options.recent?{topic:'news'}:{})})})
 if(!response.ok)throw Error('Web search failed. Check Tavily access and credits.')
 const sources=(await response.json()).results.filter(r=>/^https?:\/\//.test(r.url)).slice(0,10).map(r=>({
   title:String(r.title||'Untitled').slice(0,170),url:r.url,
   excerpt:String(r.raw_content||r.content||'').slice(0,excerpt),kind:r.raw_content?'Page excerpt':'Search snippet'
 }))
 if(!sources.length)return {answer:'No public sources found.',sources}
 return {title:sources[0].title,url:sources[0].url,sources,answer:sources.map(s=>s.title+'\n'+s.url+'\n'+s.kind+' · '+s.excerpt).join('\n\n')}
}
// Sends an action's text to its saved destination. The secret is a webhook URL, or an SMTP URL for email,
// stored as STUDIO_HTTP_KEY_<NAME> (Connections on the desktop, environment variables on a server).
// The address an action posts to, when it fits that kind of action.
function webhookAddress(kind,secret,name='webhook'){
 let url
 try{url=new URL(secret)}catch{throw Error('The '+name+' connection must be a webhook URL.')}
 const rules=securityRules(),loopback=rules.isLoopback(url),host=url.hostname.toLowerCase()
 rules.checkAddress(url,'The '+name+' connection must be an HTTPS webhook URL.')
 if(kind==='Slack message'&&host!=='hooks.slack.com'&&!loopback)throw Error('Use a Slack incoming webhook URL that starts with https://hooks.slack.com/.')
 if(kind==='Teams message'&&!/\.(logic\.azure\.com|powerplatform\.com|powerautomate\.com|webhook\.office\.com)$/.test(host)&&!loopback)throw Error('Use a Teams Workflows webhook URL (Post to a channel when a webhook request is received).')
 return url
}
function sendAction(env,n,text,signal){return withoutSecrets(env,()=>actionCall(env,n,text,signal))}
async function actionCall(env,n,text,signal){
 const name=String(n.credential||'').toUpperCase()
 if(!/^[A-Z0-9_]{1,40}$/.test(name))throw Error('Choose the connection '+n.name+' uses.')
 const secret=env['STUDIO_HTTP_KEY_'+name]
 if(!secret)throw Error('Save the '+name+' connection in Connections, or set STUDIO_HTTP_KEY_'+name+' on the server.')
 const message=String(text||'').trim()
 if(!message)throw Error(n.name+' has nothing to send.')
 if(n.value==='Email'){
   await smtpSend(secret,{to:String(n.to||'').split(',').map(s=>s.trim()).filter(Boolean),subject:String(n.subject||''),text:message.slice(0,100000)},signal)
   return {answer:'Email sent to '+n.to+'.'}
 }
 const url=webhookAddress(n.value,secret,name),host=url.hostname.toLowerCase()
 let body
 if(n.value==='Slack message')body={text:message.slice(0,39000)}
 else if(n.value==='Teams message'){
   body=host.endsWith('.webhook.office.com')?{text:message.slice(0,25000)}:{type:'message',attachments:[{contentType:'application/vnd.microsoft.card.adaptive',content:{type:'AdaptiveCard',$schema:'http://adaptivecards.io/schemas/adaptive-card.json',version:'1.4',body:[{type:'TextBlock',text:message.slice(0,25000),wrap:true}]}}]}
 }else if(n.value==='Webhook'){
   // Structured agent replies arrive as fields, so automation tools can map them.
   let data
   try{const parsed=JSON.parse(message);if(parsed&&typeof parsed==='object'&&!Array.isArray(parsed))data=parsed}catch{}
   body={message:message.slice(0,100000),...(data?{data}:{}),step:n.name,sentAt:new Date().toISOString()}
 }else throw Error('Choose what '+n.name+' sends.')
 let response
 try{response=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),redirect:'error',signal:AbortSignal.any([signal||new AbortController().signal,AbortSignal.timeout(15000)])})}
 catch{signal?.throwIfAborted();throw Error(n.name+' could not reach '+host+'. Check the connection and network.')}
 if(!response.ok)throw Error(n.name+' was refused by '+host+' (HTTP '+response.status+'). Check the saved webhook URL.')
 return {answer:{'Slack message':'Posted to Slack.','Teams message':'Posted to Teams.',Webhook:'Sent to '+host+'.'}[n.value]}
}
// Minimal SMTP client: smtps://user:password@host:465 (TLS) or smtp://user:password@host:587 (STARTTLS required).
// Plain smtp without TLS is allowed only to this computer, for testing.
// Without a message it only signs in, to check a mailbox that is being saved.
async function smtpSend(secret,mail,signal){
 const {to=[],subject='',text=''}=mail||{}
 let u
 try{u=new URL(secret)}catch{throw Error('The email connection must look like smtps://user:password@smtp.example.com:465.')}
 if(!['smtp:','smtps:'].includes(u.protocol)||!u.hostname)throw Error('The email connection must look like smtps://user:password@smtp.example.com:465.')
 const net=require('node:net'),tls=require('node:tls')
 const host=u.hostname,port=Number(u.port)||(u.protocol==='smtps:'?465:587),loopback=['127.0.0.1','localhost'].includes(host)
 const user=decodeURIComponent(u.username),pass=decodeURIComponent(u.password)
 const from=decodeURIComponent(u.searchParams.get('from')||'')||user
 const address=/^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$|^[^\s@<>,;"]+@localhost$/
 if(!address.test(from))throw Error('Add ?from=you@example.com to the email connection, or use your email address as the user name.')
 if(mail&&(!to.length||!to.every(a=>address.test(a))||/[\r\n]/.test(subject)))throw Error('Check the email recipients and subject.')
 let socket=u.protocol==='smtps:'?tls.connect({host,port,servername:host}):net.connect({host,port})
 const stop=AbortSignal.any([signal||new AbortController().signal,AbortSignal.timeout(30000)])
 let buffer='',waiter=null,failed=null
 const attach=s=>{
   s.setEncoding('utf8')
   s.on('data',d=>{buffer+=d;waiter?.()})
   s.on('error',e=>{failed=e;waiter?.()})
   s.on('close',()=>{failed??=Error('closed');waiter?.()})
 }
 attach(socket)
 const abort=()=>socket.destroy(Error('aborted'))
 stop.addEventListener('abort',abort,{once:true})
 async function reply(expect){
   for(;;){
     const lines=buffer.split('\r\n')
     const end=lines.findIndex(l=>/^\d{3} /.test(l))
     if(end>=0){
       buffer=lines.slice(end+1).join('\r\n')
       const code=Number(lines[end].slice(0,3))
       if(!expect.includes(code))throw Object.assign(Error('The mail server refused the message ('+lines[end].slice(0,120)+').'),{refused:lines[end].slice(0,120)})
       return lines.slice(0,end+1).join('\n')
     }
     if(failed)throw Error(stop.aborted?'The mail server did not answer in time.':'Could not reach the mail server '+host+'.')
     await new Promise(r=>{waiter=()=>{waiter=null;r()}})
   }
 }
 const send=(line,expect)=>{socket.write(line+'\r\n');return reply(expect)}
 try{
   await reply([220])
   let features=await send('EHLO sentinel-studio',[250])
   if(u.protocol==='smtp:'&&!loopback){
     if(!/STARTTLS/i.test(features))throw Error('The mail server does not offer encryption. Use smtps:// or port 587 with STARTTLS.')
     await send('STARTTLS',[220])
     // Anything that arrived before encryption could come from someone on the network, so it is dropped.
     buffer=''
     socket.removeAllListeners('data');socket.removeAllListeners('error');socket.removeAllListeners('close')
     socket=tls.connect({socket,servername:host})
     attach(socket)
     await new Promise((resolve,reject)=>{socket.once('secureConnect',resolve);socket.once('error',reject)})
     features=await send('EHLO sentinel-studio',[250])
   }
   if(user)try{
     const b64=s=>Buffer.from(s,'utf8').toString('base64'),ways=(features.match(/^250[ -]AUTH[ =](.+)$/im)?.[1]||'PLAIN').toUpperCase()
     if(/\bLOGIN\b/.test(ways)&&!/\bPLAIN\b/.test(ways)){
       await send('AUTH LOGIN',[334]);await send(b64(user),[334]);await send(b64(pass),[235])
     }else await send('AUTH PLAIN '+b64('\0'+user+'\0'+pass),[235])
   }catch(e){
     if(!e.refused)throw e
     throw Object.assign(Error('The mail server did not accept this email address and password. Many providers need an app password, made in your account’s security settings. It said: '+e.refused),{refused:e.refused})
   }
   if(!mail){socket.write('QUIT\r\n');return}
   await send('MAIL FROM:<'+from+'>',[250])
   for(const a of to)await send('RCPT TO:<'+a+'>',[250,251])
   await send('DATA',[354])
   const b64=s=>Buffer.from(s,'utf8').toString('base64')
   const body=b64(text).replace(/.{1,76}/g,'$&\r\n')
   const headers=['From: <'+from+'>','To: '+to.map(a=>'<'+a+'>').join(', '),'Subject: =?UTF-8?B?'+b64(subject)+'?=','Date: '+new Date().toUTCString(),
     'Message-ID: <'+crypto.randomUUID()+'@'+(from.split('@')[1]||'localhost')+'>','MIME-Version: 1.0','Content-Type: text/plain; charset=utf-8','Content-Transfer-Encoding: base64']
   await send(headers.join('\r\n')+'\r\n\r\n'+body+'.',[250])
   socket.write('QUIT\r\n')
 }finally{
   stop.removeEventListener('abort',abort)
   socket.end()
 }
}
// Readable text from an HTML page: main content when marked, block elements as paragraphs, no scripts or menus.
function pageText(html){
 const named={amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",nbsp:' ',ndash:'–',mdash:'—',hellip:'…',rsquo:'’',lsquo:'‘',rdquo:'”',ldquo:'“',copy:'©',euro:'€',pound:'£',yen:'¥',reg:'®',trade:'™',deg:'°',times:'×',middot:'·',bull:'•'}
 const decode=t=>t.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi,(m,e)=>{
   if(e[0]==='#'){const code=e[1].toLowerCase()==='x'?parseInt(e.slice(2),16):Number(e.slice(1));return code>0&&code<0x110000?String.fromCodePoint(code):m}
   return named[e.toLowerCase()]??m
 })
 const {withoutComments,firstBlock,inside,withoutBlocks,replaceTags,withoutTags}=markupTools()
 let s=withoutComments(String(html))
 const title=decode(inside(firstBlock(s,'title')).replace(/\s+/g,' ').trim())
 s=withoutBlocks(s,['script','style','noscript','svg','template','iframe','head'])
 s=firstBlock(s,'main')||firstBlock(s,'article')||s
 s=withoutBlocks(s,['nav','footer','aside','form'])
 s=replaceTags(replaceTags(s.replace(/<br\s*\/?>/gi,'\n'),['li'],'\n\n- '),['h[1-6]'],'\n\n').replace(/<\/(p|div|section|article|h[1-6]|ul|ol|table|tr|blockquote|pre|dl|dd|dt|header|main)>/gi,'\n\n').replace(/<\/t[dh]>/gi,' | ').replace(/<\/(a|button|label)>/gi,'$& ')
 // Attribute values may hold ">" (Wikipedia keeps JSON in data-mw), so quoted values are skipped whole.
 s=decode(withoutTags(s,'',true))
 s=s.split('\n').map(l=>l.replace(/[ \t\u00a0]+/g,' ').trim()).join('\n').replace(/\n{3,}/g,'\n\n').trim()
 return {title,text:s}
}
// Reads one public web page for an agent. Addresses on this computer or a private network are refused at
// connection time, also after redirects, so a page or a prompt cannot reach internal services.
// With raw, it returns the bytes of any file type (a CSV or JSON download) instead of page text.
async function readWebPage(address,signal,question='',download=null,options={}){
 const http=require('node:http'),https=require('node:https'),dns=require('node:dns'),net=require('node:net'),zlib=require('node:zlib')
 const {privateAddress:blocked,internalName}=securityRules()
 const lookup=(host,options,done)=>dns.lookup(host,{...options,all:true},(error,list)=>{
   if(error)return done(error)
   const bad=list.find(a=>blocked(a.address))
   if(bad)return done(Object.assign(Error('private'),{code:'PRIVATE'}))
   options.all?done(null,list):done(null,list[0].address,list[0].family)
 })
 let url
 const text=String(address||'').trim()
 try{url=new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(text)?text:'https://'+text)}catch{throw Error('That is not a web address. Give one like https://example.com/page.')}
 const limit=download?.limit||3e6
 for(let hop=0;;hop++){
   if(!['http:','https:'].includes(url.protocol)||url.username||url.password)throw Error('Only http and https addresses can be read.')
   const host=url.hostname.replace(/^\[|\]$/g,'')
   if(internalName(host)||net.isIP(host)&&blocked(host))throw Error('Addresses on this computer or a private network cannot be read.')
   const response=await new Promise((resolve,reject)=>{
     const request=(url.protocol==='https:'?https:http).get(url,{lookup,signal:AbortSignal.any([signal,AbortSignal.timeout(15000)]),headers:{'User-Agent':'Mozilla/5.0 (compatible; SentinelStudio/1; page reader)',Accept:download?'*/*':'text/html,application/xhtml+xml,text/plain,text/markdown,application/json;q=0.9,*/*;q=0.1','Accept-Encoding':'gzip, deflate, br','Accept-Language':'en;q=0.9,*;q=0.5',...(hop===0&&download?.headers||{})}},resolve)
     request.on('error',e=>reject(e.code==='PRIVATE'?Error('Addresses on this computer or a private network cannot be read.'):signal.aborted?e:e.name==='TimeoutError'||e.name==='AbortError'?Error(url.host+' took too long to answer.'):Error('Could not reach '+url.host+'.')))
   })
   if([301,302,303,307,308].includes(response.statusCode)&&response.headers.location){
     response.resume()
     if(download?.noRedirect)throw Error('Use a direct skill file URL without redirects.')
     if(hop>=5)throw Error(url.host+' redirected too many times.')
     url=new URL(response.headers.location,url)
     continue
   }
   if(response.statusCode>=400){response.resume();throw Error(url.host+' answered '+response.statusCode+(response.statusCode===403||response.statusCode===401?': the page needs a sign-in or blocks automated readers.':'.'))}
   const type=String(response.headers['content-type']||'').toLowerCase()
   if(download){
     const encoding=String(response.headers['content-encoding']||'').toLowerCase()
     const stream=encoding==='gzip'?response.pipe(zlib.createGunzip()):encoding==='br'?response.pipe(zlib.createBrotliDecompress()):encoding==='deflate'?response.pipe(zlib.createInflate()):response
   // pipe() does not pass on a closed connection, so a page cut off mid-download (on the timeout) would leave the
   // decompressor waiting forever. Close it too.
   if(stream!==response)response.on('close',()=>{if(!response.complete)stream.destroy(Error('Could not read '+url.host+'.'))})
     const chunks=[];let size=0,truncated=false
     try{for await(const chunk of stream){size+=chunk.length;if(size>limit){truncated=true;response.destroy();break}chunks.push(chunk)}}
     catch(e){if(signal.aborted)throw e;if(!chunks.length)throw Error('Could not read '+url.host+'.')}
     return {url:url.href,type:type.split(';')[0],data:Buffer.concat(chunks),truncated}
   }
   if(/pdf/.test(type)){response.resume();throw Error('That address is a PDF. Add it to the agent’s knowledge to use it.')}
   if(type&&!/html|xml|text\/|json/.test(type)){response.resume();throw Error('That address is not a web page ('+type.split(';')[0]+').')}
   const encoding=String(response.headers['content-encoding']||'').toLowerCase()
   const stream=encoding==='gzip'?response.pipe(zlib.createGunzip()):encoding==='br'?response.pipe(zlib.createBrotliDecompress()):encoding==='deflate'?response.pipe(zlib.createInflate()):response
   // pipe() does not pass on a closed connection, so a page cut off mid-download (on the timeout) would leave the
   // decompressor waiting forever. Close it too.
   if(stream!==response)response.on('close',()=>{if(!response.complete)stream.destroy(Error('Could not read '+url.host+'.'))})
   const chunks=[];let size=0
   try{for await(const chunk of stream){size+=chunk.length;if(size>limit){response.destroy();break}chunks.push(chunk)}}
   catch(e){if(signal.aborted)throw e;if(!chunks.length)throw Error('Could not read '+url.host+'.')}
   const raw=Buffer.concat(chunks).toString(/charset=(?:iso-8859-1|latin1|windows-1252)/.test(type)?'latin1':'utf8')
   const page=/html|xml/.test(type)||/^\s*</.test(raw)?pageText(raw):{title:'',text:raw.trim()}
   if(!page.text)throw Error('No readable text at '+url.host+'. The page may need JavaScript or a sign-in.')
   const most=options.most||12000
   const body=pagePassages(page.text,question,most,{lead:!options.most||options.plain})
   const title=page.title||url.host
   return {title,url:url.href,answer:title+'\n'+url.href+(size>limit?' (only the first 3 MB was read)':'')+'\n\n'+body,excerpt:body.slice(0,most),sources:[{title,url:url.href}],shortened:body!==page.text}
 }
}
// A long page shortened to about `most` characters: its opening, then the paragraphs that best match the question
// (BM25, so rare words such as names and years count more than common ones), in page order.
// lead:false makes the opening skip menus and link lists: it starts at the first paragraphs of real prose.
function pagePassages(text,question,most=12000,{lead=true}={}){
 if(text.length<=most)return text
 const parts=text.split(/\n{2,}/)
 const stop=new Set('the and for with what which from that this have has how many much does are was were into about your their there when where who whose will would could should than then them they also only more most some such each other page'.split(' '))
 const stem=w=>w.length>4?w.replace(/(?:ing|ed|es|s)$/,''):w
 const tokens=t=>(String(t).toLowerCase().match(/[\p{L}\p{N}]+/gu)||[]).map(stem)
 const terms=[...new Set(tokens(question).filter(w=>w.length>2&&!stop.has(w)))].slice(0,40)
 const docs=parts.map(p=>{const counts=new Map(),ts=tokens(p);for(const t of ts)counts.set(t,(counts.get(t)||0)+1);return {counts,length:ts.length||1}})
 const average=docs.reduce((n,d)=>n+d.length,0)/(docs.length||1)
 const idf=terms.map(t=>{const n=docs.filter(d=>d.counts.has(t)).length;return Math.log(1+(docs.length-n+0.5)/(n+0.5))})
 const score=docs.map(d=>terms.reduce((s,t,k)=>{const f=d.counts.get(t)||0;return s+(f?idf[k]*f*2.2/(f+1.2*(0.25+0.75*d.length/average)):0)},0))
 const keep=new Set();let used=0
 const opening=i=>lead||parts[i].length>=120&&!/^[-|]/.test(parts[i])
 for(let i=0;i<parts.length&&used<Math.min(2500,most/4);i++)if(opening(i)){keep.add(i);used+=parts[i].length}
 for(const i of parts.map((p,i)=>i).filter(i=>!keep.has(i)&&score[i]>0).sort((a,b)=>score[b]-score[a])){if(used+parts[i].length>most)continue;keep.add(i);used+=parts[i].length}
 return [...keep].sort((a,b)=>a-b).map((i,j,all)=>(j&&all[j-1]!==i-1?'…\n\n':'')+parts[i]).join('\n\n')
}
// The tables of an HTML page as rows of cell text, with merged cells (rowspan, colspan) repeated in every row and
// column they cover, so each row is complete. links holds each cell's first link as a full address, or ''.
function htmlTables(html,base='',limits={tables:40,rows:2000,columns:60}){
 const named={amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",nbsp:' ',ndash:'–',mdash:'—',minus:'−',hellip:'…',rsquo:'’',lsquo:'‘',rdquo:'”',ldquo:'“',times:'×',deg:'°'}
 const decode=t=>t.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi,(m,e)=>{
   if(e[0]==='#'){const code=e[1].toLowerCase()==='x'?parseInt(e.slice(2),16):Number(e.slice(1));return code>0&&code<0x110000?String.fromCodePoint(code):m}
   return named[e.toLowerCase()]??m
 })
 const {withoutBlocks,openTags,anyTags,withoutTags}=markupTools()
 const text=part=>decode(withoutTags(withoutBlocks(withoutBlocks(part,['script','style'],' '),['sup'],'',tag=>/class="[^"]*reference/i.test(tag)).replace(/<br\s*\/?>/gi,' '),' ',true)).replace(/\s+/g,' ').trim().slice(0,500)
 const link=part=>{
   let m
   for(const tag of openTags(part,['a'],true))if((m=tag.text.match(/\bhref\s*=\s*("([^"]*)"|'([^']*)')/i)))break
   if(!m)return ''
   try{return new URL(decode(m[2]??m[3]),base||undefined).href}catch{return ''}
 }
 const span=(tag,name)=>{const m=tag.match(new RegExp('\\b'+name+'\\s*=\\s*["\']?(\\d+)','i'));return Math.max(1,Math.min(1000,Number(m?.[1])||1))}
 const done=[],stack=[]
 const closeCell=t=>{if(t?.cell){t.cell.html=html.slice(t.cell.start,t.cell.end??t.at);t.row.push(t.cell);t.cell=null}}
 const closeRow=t=>{closeCell(t);if(t?.row){if(t.row.length)t.rows.push(t.row);t.row=null}}
 // Attributes are matched whole: Wikipedia puts ">" inside quoted attribute values.
 for(const found of anyTags(html,['table','tr','td','th','caption'],true)){
   const m=Object.assign([found.text],{index:found.at}),[,slash,name]=found.text.match(/^<(\/?)(\w+)/)
   const closing=!!slash,tag=name.toLowerCase(),t=stack.at(-1)
   if(t)t.at=m.index
   if(tag==='table'){
     if(!closing){stack.push({rows:[],row:null,cell:null,caption:'',at:m.index});continue}
     if(!t)continue
     closeRow(t);stack.pop();done.push(t);continue
   }
   if(!t)continue
   if(tag==='caption'){if(!closing)t.captionStart=m.index+m[0].length;else if(t.captionStart!=null){t.caption=text(html.slice(t.captionStart,m.index));t.captionStart=null}continue}
   if(tag==='tr'){closeRow(t);if(!closing)t.row=[];continue}
   if(closing){if(t.cell)t.cell.end=m.index;closeCell(t);continue}
   closeCell(t);t.row??=[]
   t.cell={start:m.index+m[0].length,rowspan:span(m[0],'rowspan'),colspan:span(m[0],'colspan'),header:tag==='th'}
 }
 // Tables are listed in page order (nested tables close first, so sort by where they start).
 const tables=[]
 for(const t of done.filter(t=>t.rows.length).sort((a,b)=>a.rows[0][0].start-b.rows[0][0].start).slice(0,limits.tables)){
   const rows=[],links=[],carry=[]
   for(const raw of t.rows.slice(0,limits.rows)){
     const row=[],rowLinks=[];let col=0
     const fill=()=>{while(carry[col]?.left>0&&col<limits.columns){row[col]=carry[col].text;rowLinks[col]=carry[col].link;carry[col].left--;col++}}
     for(const cell of raw){
       fill()
       const value=text(cell.html),href=link(cell.html)
       for(let k=0;k<cell.colspan&&col<limits.columns;k++,col++){
         row[col]=value;rowLinks[col]=href
         if(cell.rowspan>1)carry[col]={text:value,link:href,left:cell.rowspan-1}
       }
     }
     fill()
     rows.push(Array.from(row,v=>v??''));links.push(Array.from(rowLinks,v=>v??''))
   }
   tables.push({caption:t.caption,rows,links})
 }
 return tables
}
async function pageTables(address,signal){
 const r=await readWebPage(address,signal,'',{limit:5e6})
 return htmlTables(r.data.toString('utf8'),r.url||address)
}
// General web search for autonomous agents: Tavily with a key, otherwise DuckDuckGo's keyless HTML results.
// Returns titles, addresses and excerpts; the agent opens pages itself.
async function searchWeb(query,key,signal){
 query=String(query||'').trim().slice(0,300)
 if(!query)throw Error('Give a search phrase.')
 if(key){
   const r=await webResearch(query,key,signal,{results:6,excerpt:600,searchProvider:'Tavily'})
   return {answer:r.answer,sources:r.sources}
 }
 const results=await duckResults(query,signal)
 return {answer:results.map((r,i)=>'['+(i+1)+'] '+r.title+'\n'+r.url+(r.excerpt?'\n'+r.excerpt:'')).join('\n\n'),sources:results.map(({title,url,excerpt})=>({title,url,excerpt}))}
}
// DuckDuckGo's keyless HTML results: up to eight titles, addresses and snippets.
async function duckResults(query,signal){
 const page=await readWebPage('https://html.duckduckgo.com/html/?q='+encodeURIComponent(query),signal,'',{limit:1e6})
 const html=page.data.toString('utf8'),plain=s=>pageText('<p>'+s+'</p>').text.replace(/\s+/g,' ').trim()
 const results=[]
 for(const m of html.matchAll(/<a[^>]+class="result__a"[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>[\s\S]*?(?:class="result__snippet"[^>]*>([\s\S]*?)<\/a>|(?=<a[^>]+class="result__a"))/g)){
   let url=m[1].replace(/&amp;/g,'&')
   const target=url.match(/[?&]uddg=([^&]+)/)
   if(target)url=decodeURIComponent(target[1])
   if(!/^https?:\/\//.test(url)||/duckduckgo\.com\/y\.js|[?&]ad_domain=/.test(url))continue
   results.push({title:plain(m[2]),url,excerpt:plain(m[3]||'')})
   if(results.length>=8)break
 }
 // Without a key, DuckDuckGo may throttle automated searches and return an empty page.
 if(!results.length)throw Error('The search returned no results. Try other words. Searches without a Tavily key are rate limited: if this keeps happening, add a Tavily key in Settings → Keys & connections (TAVILY_API_KEY on a server).')
 return results
}
// Built-in tools that run on a server: the Studio server or a deployed agent.
async function builtinTool(name,input,signal){
 if(name==='Read web page')return readWebPage(input?.url,signal,input?.question)
 throw Error('Unknown built-in tool: '+name)
}
if(typeof module!=='undefined')module.exports={mcpRequest,httpTool,newsSearch,paperSearch,webResearch,sendAction,smtpSend,webhookAddress,pageText,readWebPage,pagePassages,htmlTables,pageTables,searchWeb,duckResults,builtinTool}
