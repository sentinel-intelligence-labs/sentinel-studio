// Studio's security rules in one place. They run in the browser, on the Studio server and in deployed agents,
// so this file follows the same rules as the tool modules: global scope, no imports at load time, and
// deploy.js copies the function into each agent's runtime.cjs.
// Change a rule here and every runtime uses it. tests/security.test.js describes what each rule must refuse.
function studioSecurity(){
 const loopbackHosts=['127.0.0.1','localhost','[::1]']
 // Plain http is allowed only to this computer, so tokens and messages never cross a network unencrypted.
 const isLoopback=url=>loopbackHosts.includes(url.hostname)
 // An address Studio may send to: https, or http on this computer, and no user name or password in it.
 function checkAddress(address,message){
   let url
   try{url=address instanceof URL?address:new URL(String(address))}catch{throw Error(message)}
   if(url.username||url.password||!(url.protocol==='https:'||url.protocol==='http:'&&isLoopback(url)))throw Error(message)
   return url
 }
 // Approved API hosts are exact names or *.example.com. They come from server settings, never from a project.
 const hostPattern=/^(\*\.)?[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$|^(localhost|127\.0\.0\.1)$/
 const hostList=text=>String(text||'').split(',').map(h=>h.trim().toLowerCase()).filter(Boolean)
 const hostApproved=(host,hosts)=>{host=String(host).toLowerCase();return hosts.some(h=>h===host||h.startsWith('*.')&&host.endsWith(h.slice(1)))}
 // Addresses on this computer or a private network. The page reader refuses them when it connects, also after
 // redirects, so a web page or a prompt cannot make an agent reach a router or an internal service.
 function privateAddress(ip){
   if(/^\d+\.\d+\.\d+\.\d+$/.test(ip)){
     const [a,b]=ip.split('.').map(Number)
     return a===0||a===10||a===127||a>=224||a===169&&b===254||a===172&&b>=16&&b<=31||a===192&&b===168||a===100&&b>=64&&b<=127||a===192&&b===0||a===198&&(b===18||b===19)
   }
   const v=String(ip).toLowerCase()
   const mapped=v.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/),hex=v.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/)
   if(mapped)return privateAddress(mapped[1])
   if(hex){const a=parseInt(hex[1],16),b=parseInt(hex[2],16);return privateAddress([a>>8,a&255,b>>8,b&255].join('.'))}
   // Older forms that carry an IPv4 address inside (6to4, Teredo, ::a.b.c.d) are not used by public sites.
   return /^(?:::|2002:|2001:0{0,4}:)/.test(v)||/^(?:f[cd]|fe[89ab]|ff)/.test(v)||v.startsWith('64:ff9b:')||v.startsWith('2001:db8')
 }
 const internalName=host=>/^(?:localhost|.*\.local|.*\.internal|.*\.localhost)$/i.test(host)
 // Compares secrets in constant time, so the time an answer takes says nothing about the secret. Node only.
 function sameSecret(given,expected){
   const crypto=require('node:crypto'),digest=s=>crypto.createHash('sha256').update(String(s)).digest()
   return !!expected&&crypto.timingSafeEqual(digest(given||''),digest(expected))
 }
 // Tools that change data: each call waits for the agent's Approvals setting (Ask for approval, Approve for me or
 // Full access, see createWorkflow.actionApproval). Returns the reason, or ''.
 function approvalNeeded(tool){
   if(tool.value==='Plugin'&&tool.plugin?.effects==='write')return 'can change data'
   if(tool.value==='HTTP API'&&tool.method==='POST')return 'uses POST'
   return ''
 }
 // Tools that need fixed selection. Agents with these never switch to Automatic tool use.
 const fixedSelection=tool=>tool.value==='Case check'
 return {loopbackHosts,isLoopback,checkAddress,hostPattern,hostList,hostApproved,privateAddress,internalName,sameSecret,approvalNeeded,fixedSelection}
}
// Saved keys, tokens and passwords stay out of what a model, a chat or a log gets, also when a program prints them, a
// service repeats them or an error quotes them. rememberSecrets collects the values from settings with a secret's name
// and the passwords in addresses; hideSecrets replaces them in text, and in the text of a tool's result. Node only.
function secretValues(env){
 const out=new Set()
 const add=(value,least=8)=>{
   const v=String(value||'').trim()
   // Plain words and short numbers are too common in ordinary text to hide.
   if(v.length<least||/^([a-z]+|\d+)$/i.test(v)&&v.length<16)return
   // Also as it appears inside JSON and in an address.
   for(const form of [v,JSON.stringify(v).slice(1,-1),encodeURIComponent(v)])out.add(form)
 }
 const secretName=/(^|_)(API_?KEY|KEYS?|TOKENS?|SECRETS?|PASS|PASSWORD|PASSWD|PWD|PAT|CREDENTIALS?|IMAP|SMTP|HEADERS|COOKIE)(_|$)/i
 const read=(name,text)=>{
   const value=String(text||'').trim()
   if(!value||/_(FILE|PATH|DIR|SOCK)$/i.test(name))return
   // Settings that hold several names with a value each: the values are the secrets.
   if(/^ACCESS_KEYS$|_HEADERS$/i.test(name)){for(const pair of value.split(','))add(pair.slice(pair.search(/[:=]/)+1).replace(/^\s*(Bearer|Basic)(\s|%20)+/i,''));return}
   if(/^STUDIO_MCP_SERVER_.+_ENV$/i.test(name)){
     let list=[]
     try{list=value.startsWith('{')?Object.entries(JSON.parse(value)):value.split(/\r?\n|;(?=\s*\w+=)/).map(s=>[s.slice(0,s.indexOf('=')).trim(),s.slice(s.indexOf('=')+1)])}catch{}
     for(const [k,v] of list)read(k,v)
     return
   }
   let url
   if(/^[a-z][a-z0-9+.-]*:\/\//i.test(value))try{url=new URL(value)}catch{}
   if(url?.password){
     add(value);add(url.password)
     try{add(decodeURIComponent(url.password))}catch{}
   }
   for(const [k,v] of url?.searchParams||[])if(secretName.test(k)||/^(sig|signature|code)$/i.test(k))add(v)
   if(secretName.test(name)&&!/^STUDIO_HTTP_HEADER_/i.test(name)&&!/^([a-z]:)?[\\/][\w .-]+[\\/]/i.test(value))add(value)
 }
 for(const [name,value] of Object.entries(env||{}))if(typeof value==='string')read(name,value)
 return out
}
function rememberSecrets(env){
 const known=globalThis.studioSecrets??=new Set()
 for(const v of secretValues(env)){known.delete(v);known.add(v)}
 // Access tokens are renewed every hour; the oldest are forgotten.
 for(const v of known){if(known.size<=1000)break;known.delete(v)}
}
function hideSecrets(value,extra=[]){
 // Longest first, so a secret that is part of another does not leave the rest of it behind.
 const list=[...new Set([...(globalThis.studioSecrets||[]),...(typeof process==='object'?secretValues(process.env):[]),...extra.filter(v=>typeof v==='string'&&v.trim().length>=8).map(v=>v.trim())])].sort((a,b)=>b.length-a.length)
 const clean=v=>{
   if(typeof v==='string'){for(const s of list)if(v.includes(s))v=v.split(s).join('[hidden]');return v}
   if(Array.isArray(v))return v.map(clean)
   if(v&&typeof v==='object'&&[Object.prototype,null].includes(Object.getPrototypeOf(v)))return Object.fromEntries(Object.entries(v).map(([k,x])=>[k,clean(x)]))
   return v
 }
 return list.length?clean(value):value
}
// Runs one call to a service with this server's settings, and hides their secrets in its result or error.
async function withoutSecrets(env,run){
 rememberSecrets(env)
 try{return hideSecrets(await run())}
 catch(e){
   if(e instanceof Error){const text=hideSecrets(e.message);if(text!==e.message)try{e.message=text;e.stack=hideSecrets(String(e.stack))}catch{throw Error(text)}}
   throw e
 }
}
// Web pages, emails and documents come from strangers. A pattern such as /<svg[\s\S]*?<\/svg>/g reads the rest of the
// text again from every opening tag, so a small file with many openings and no ending keeps the program busy for hours.
// These read markup in one pass instead. names are tag names written in the code, never text from a file.
function markupTools(){
 const opening=names=>new RegExp('<('+names.join('|')+')\\b','gi'),ending=name=>new RegExp('</'+name+'\\s*>','gi')
 // Where the tag that starts at from ends. quoted: a ">" inside a quoted attribute value does not end it. -1: it never ends.
 function tagEnd(text,from,quoted){
   if(!quoted)return text.indexOf('>',from)+1||-1
   const mark=/["'>]/g
   mark.lastIndex=from
   for(let m;(m=mark.exec(text));){
     if(m[0]==='>')return m.index+1
     const close=text.indexOf(m[0],m.index+1)
     if(close<0)return -1
     mark.lastIndex=close+1
   }
   return -1
 }
 // Every tag start matches, as {at, end, text}. Broken quotes are followed a few times, then ignored.
 function tags(text,start,quoted=false){
   const out=[]
   let broken=0
   for(let m;(m=start.exec(text));){
     let end=tagEnd(text,m.index,quoted&&broken<20)
     if(end<0&&quoted&&broken<20){broken++;end=tagEnd(text,m.index,false)}
     if(end<0)break
     out.push({at:m.index,end,text:text.slice(m.index,end)})
     start.lastIndex=end
   }
   return out
 }
 function cut(text,parts,put){
   let out='',at=0
   for(const p of parts){out+=text.slice(at,p.at)+put;at=p.end}
   return out+text.slice(at)
 }
 // Every <name …>…</name>, as {at, end, text}, up to the first ending after each opening.
 function parts(text,names,most=Infinity){
   const out=[],start=opening(names),endings=new Map(names.map(n=>[n.toLowerCase(),ending(n)]))
   for(let m;out.length<most&&(m=start.exec(text));){
     const end=endings.get(m[1].toLowerCase())
     if(!end)continue
     end.lastIndex=start.lastIndex
     if(!end.exec(text)){endings.delete(m[1].toLowerCase());if(!endings.size)break;continue}
     out.push({at:m.index,end:end.lastIndex,text:text.slice(m.index,end.lastIndex)})
     start.lastIndex=end.lastIndex
   }
   return out
 }
 function withoutComments(text){
   const found=[]
   for(let at=0;(at=text.indexOf('<!--',at))>=0;){const end=text.indexOf('-->',at+4);if(end<0)break;found.push({at,end:end+3});at=end+3}
   return cut(text,found,'')
 }
 return {
   withoutComments,
   blocks:(text,name)=>parts(text,[name]).map(p=>p.text),
   firstBlock:(text,name)=>parts(text,[name],1)[0]?.text||'',
   // What a block holds between its own tags.
   inside:block=>block.slice(block.indexOf('>')+1,Math.max(0,block.lastIndexOf('</'))),
   // when: only the blocks whose opening tag passes.
   withoutBlocks:(text,names,put='',when)=>cut(text,parts(text,names).filter(p=>!when||when(p.text.slice(0,p.text.indexOf('>')+1))),put),
   openTags:(text,names,quoted)=>tags(text,opening(names),quoted),
   anyTags:(text,names,quoted)=>tags(text,new RegExp('</?(?:'+names.join('|')+')\\b','gi'),quoted),
   replaceTags:(text,names,put)=>cut(text,tags(text,opening(names)),put),
   // The text alone. quoted first drops tags with ">" inside attribute values, which Wikipedia has.
   withoutTags(text,put='',quoted=false){
     if(quoted)text=cut(text,tags(text,/<\/?[a-z]/gi,true),put)
     return cut(text,tags(text,/<(?!>)/g),put)
   }
 }
}
// The rules from anywhere: the global function in the browser and in a deployed agent, this file in Node.
function securityRules(){return (typeof studioSecurity==='function'?studioSecurity:require('./security').studioSecurity)()}
if(typeof module!=='undefined')module.exports={studioSecurity,securityRules,markupTools,secretValues,rememberSecrets,hideSecrets,withoutSecrets}
