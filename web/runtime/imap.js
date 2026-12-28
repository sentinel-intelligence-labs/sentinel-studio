// Email triggers for any mailbox: a small IMAP client and email reader. It opens the mailbox read-only (EXAMINE) and
// fetches with BODY.PEEK, so mail stays unread and where it is. The mailbox is an address such as
// imaps://user%40example.com:app-password@imap.example.com/INBOX (TLS, port 993) or imap://… (STARTTLS, port 143;
// plain only to this computer, for local bridges).
if(typeof markupTools!=='function')var markupTools=require('./security').markupTools
function imapAddress(text){
 let u
 try{u=new URL(String(text||''))}catch{throw Error('Give the mailbox as imaps://user:password@imap.example.com.')}
 if(!['imaps:','imap:'].includes(u.protocol)||!u.hostname||!u.username)throw Error('Give the mailbox as imaps://user:password@imap.example.com.')
 const local=['localhost','127.0.0.1','[::1]'].includes(u.hostname)
 return {secure:u.protocol==='imaps:',local,host:u.hostname.replace(/^\[|\]$/g,''),port:Number(u.port)||(u.protocol==='imaps:'?993:143),
   user:decodeURIComponent(u.username),password:decodeURIComponent(u.password),mailbox:decodeURIComponent(u.pathname.replace(/^\//,''))||'INBOX'}
}
// Builds the address from the trigger editor's fields.
function imapUrl(server,user,password,mailbox){
 const [host,port]=String(server||'').trim().replace(/^imaps?:\/\//,'').split(/:(?=\d+$)/)
 if(!/^[a-z0-9.-]+$/i.test(host||''))throw Error('Give the mail server, such as imap.example.com.')
 if(!String(user||'').trim()||!password)throw Error('Give the email address or user name and the password.')
 return 'imaps://'+encodeURIComponent(String(user).trim())+':'+encodeURIComponent(password)+'@'+host.toLowerCase()+(port&&port!=='993'?':'+port:'')+'/'+encodeURIComponent(String(mailbox||'INBOX').trim()||'INBOX')
}
const imapQuote=s=>{
 if(/[\r\n]/.test(s)||/[^\x20-\x7e]/.test(s))throw Error('The user name, password and mailbox name must use plain letters, digits and symbols.')
 return '"'+s.replace(/(["\\])/g,'\\$1')+'"'
}
// One connection: command(text) resolves with the untagged responses, each {text, literals: [Buffer]}.
function imapSession(address,{timeout=30000}={}){
 const net=require('node:net'),tls=require('node:tls')
 return new Promise((resolve,reject)=>{
   let socket,buf=Buffer.alloc(0),current={text:'',literals:[]},collected=[],pending=null,greeted=false,count=0,failed=null
   const fail=e=>{failed??=e;if(pending){pending.reject(e);pending=null}else if(!greeted)reject(e)}
   function parse(){
     for(;;){
       const end=buf.indexOf('\r\n')
       if(end<0)return
       const line=buf.subarray(0,end).toString('utf8'),literal=line.match(/\{(\d+)\}$/)
       if(literal){
         const n=Number(literal[1])
         if(buf.length<end+2+n)return
         current.text+=line;current.literals.push(Buffer.from(buf.subarray(end+2,end+2+n)));buf=buf.subarray(end+2+n)
         continue
       }
       current.text+=line;buf=buf.subarray(end+2)
       const r=current;current={text:'',literals:[]}
       if(!greeted){
         greeted=true
         if(!/^\* (OK|PREAUTH)/i.test(r.text))return fail(Error('The mail server refused the connection.'))
         resolve(session)
         continue
       }
       const tagged=pending&&r.text.startsWith(pending.tag+' ')
       if(!tagged){collected.push(r);continue}
       const p=pending,status=r.text.slice(p.tag.length+1)
       pending=null
       const list=collected;collected=[]
       if(/^OK/i.test(status))p.resolve(list)
       else p.reject(Object.assign(Error('The mail server answered: '+status.replace(/^(NO|BAD)\s*/i,'').slice(0,200)),{refused:/AUTHENTICATIONFAILED|LOGIN|credentials|password|auth/i.test(status)}))
     }
   }
   const listen=s=>{
     s.setTimeout(timeout,()=>{fail(Error('The mail server did not answer in time.'));s.destroy()})
     s.on('data',d=>{buf=Buffer.concat([buf,d]);if(buf.length>60e6){fail(Error('The email is too large.'));s.destroy();return}parse()})
     s.on('error',e=>fail(Error('Could not reach the mail server '+address.host+': '+(e.code||e.message))))
     s.on('close',()=>fail(Error('The mail server closed the connection.')))
   }
   const command=text=>new Promise((ok,no)=>{
     if(failed)return no(failed)
     const tag='A'+(++count)
     pending={tag,resolve:ok,reject:no}
     socket.write(tag+' '+text+'\r\n')
   })
   const session={
     command,
     // After STARTTLS the same socket carries TLS.
     async upgrade(){
       await command('STARTTLS')
       socket.removeAllListeners('data');socket.removeAllListeners('close');socket.removeAllListeners('error');socket.setTimeout(0)
       socket=tls.connect({socket,servername:address.host})
       listen(socket)
       await new Promise((ok,no)=>{socket.once('secureConnect',ok);socket.once('error',no)})
     },
     close(){try{socket.write('A'+(++count)+' LOGOUT\r\n')}catch{}setTimeout(()=>socket.destroy(),200).unref?.()}
   }
   socket=address.secure?tls.connect({host:address.host,port:address.port,servername:address.host}):net.connect({host:address.host,port:address.port})
   listen(socket)
 })
}
// New mail since a remembered UID: {validity, next, messages: [{uid, size, raw}]}, oldest first, at most ten.
// With after unknown (first check) or a changed UIDVALIDITY, only the position is returned.
async function imapNewMail(text,after,{most=10,largest=25e6}={}){
 const address=imapAddress(text)
 const s=await imapSession(address)
 try{
   // imap:// upgrades with STARTTLS, except to a bridge on this computer.
   if(!address.secure&&!address.local)await s.upgrade()
   await s.command('LOGIN '+imapQuote(address.user)+' '+imapQuote(address.password)).catch(e=>{throw e.refused?Error('The mail server refused the user name or password. Many providers need an app password for IMAP.'):e})
   const box=await s.command('EXAMINE '+imapQuote(address.mailbox))
   const code=name=>Number(box.map(r=>r.text.match(new RegExp('\\['+name+' (\\d+)\\]','i'))?.[1]).find(Boolean))||0
   const validity=code('UIDVALIDITY'),next=code('UIDNEXT')
   if(after?.uid==null||after.validity!==validity){
     // No UIDNEXT: the newest message's UID marks the position.
     let start=next?next-1:0
     if(!next){const found=(await s.command('UID SEARCH ALL')).flatMap(r=>(r.text.match(/^\* SEARCH(.*)/i)?.[1]||'').trim().split(/\s+/).filter(Boolean).map(Number));start=found.length?Math.max(...found):0}
     return {validity,uid:start,messages:[]}
   }
   const uids=(await s.command('UID SEARCH UID '+(after.uid+1)+':*')).flatMap(r=>(r.text.match(/^\* SEARCH(.*)/i)?.[1]||'').trim().split(/\s+/).filter(Boolean).map(Number)).filter(u=>u>after.uid).sort((a,b)=>a-b).slice(0,most)
   const messages=[]
   for(const uid of uids){
     const size=Number((await s.command('UID FETCH '+uid+' (RFC822.SIZE)')).map(r=>r.text.match(/RFC822\.SIZE (\d+)/i)?.[1]).find(Boolean))||0
     if(size>largest){messages.push({uid,size});continue}
     const raw=(await s.command('UID FETCH '+uid+' (BODY.PEEK[])')).find(r=>/BODY\[\]/i.test(r.text)&&r.literals.length)?.literals[0]
     messages.push({uid,size,raw})
   }
   return {validity,uid:uids.length?uids.at(-1):after.uid,messages}
 }finally{s.close()}
}

// Reads an email: headers, the text (or HTML as text), and attachments.
function parseEmail(raw){
 const source=Buffer.isBuffer(raw)?raw.toString('latin1'):String(raw)
 const decodeBytes=(bin,charset)=>{
   const bytes=Buffer.from(bin,'latin1')
   try{return new TextDecoder(String(charset||'utf-8').toLowerCase().replace(/^(us-ascii|ascii)$/,'utf-8')).decode(bytes)}catch{return bytes.toString('utf8')}
 }
 // =?charset?B|Q?text?= in headers.
 const words=v=>String(v||'').replace(/\?=\s+=\?/g,'?==?').replace(/=\?([^?]+)\?([BQ])\?([^?]*)\?=/gi,(m,cs,enc,t)=>decodeBytes(enc.toUpperCase()==='B'?Buffer.from(t,'base64').toString('latin1'):t.replace(/_/g,' ').replace(/=([0-9A-F]{2})/gi,(x,h)=>String.fromCharCode(parseInt(h,16))),cs))
 function split(text){
   const at=text.search(/\r?\n\r?\n/)
   const head=at<0?text:text.slice(0,at),body=at<0?'':text.slice(at).replace(/^\r?\n\r?\n/,'')
   const headers={}
   for(const line of head.replace(/\r?\n[ \t]+/g,' ').split(/\r?\n/)){
     const i=line.indexOf(':')
     if(i>0){const k=line.slice(0,i).trim().toLowerCase();headers[k]??=line.slice(i+1).trim()}
   }
   return {headers,body}
 }
 // Content-Type and Content-Disposition values with their parameters, including name*=utf-8''… forms.
 function params(v){
   const [value,...rest]=String(v||'').split(';'),out={value:value.trim().toLowerCase()}
   for(const p of rest){
     const m=p.trim().match(/^([\w*-]+)\s*=([\s\S]*)$/)
     if(!m)continue
     let [,k,val]=m
     k=k.toLowerCase();val=val.trim().replace(/^"|"$/g,'')
     if(k.endsWith('*')){
       k=k.slice(0,-1)
       const x=val.match(/^([^']*)'[^']*'(.*)$/)
       if(x){out[k]=decodeBytes(x[2].replace(/%([0-9A-F]{2})/gi,(y,h)=>String.fromCharCode(parseInt(h,16))),x[1]);continue}
     }
     out[k]=words(val)
   }
   return out
 }
 const decode=(body,encoding)=>{
   const e=String(encoding||'').toLowerCase()
   if(e==='base64')return Buffer.from(body.replace(/[^A-Za-z0-9+/=]/g,''),'base64').toString('latin1')
   if(e==='quoted-printable')return body.replace(/=\r?\n/g,'').replace(/=([0-9A-F]{2})/gi,(m,h)=>String.fromCharCode(parseInt(h,16)))
   return body
 }
 const {withoutBlocks,withoutTags}=markupTools()
 const html=t=>withoutTags(withoutBlocks(t,['script','style']).replace(/<br\s*\/?>|<\/(p|div|tr|li|h\d)>/gi,'\n')).replace(/&nbsp;/g,' ').replace(/&amp;/g,'&').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&#39;/g,"'").replace(/\n{3,}/g,'\n\n').trim()
 const found={plain:'',html:'',attachments:[]}
 function walk(text,depth){
   const {headers,body}=split(text)
   const type=params(headers['content-type']||'text/plain'),disposition=params(headers['content-disposition'])
   if(type.value.startsWith('multipart/')&&type.boundary&&depth<8){
     const marker='--'+type.boundary
     const parts=body.split(new RegExp('\\r?\\n?'+marker.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'(?:--)?[ \\t]*\\r?\\n?'))
     for(const p of parts.slice(1))if(p.trim())walk(p,depth+1)
     return
   }
   if(type.value==='message/rfc822'&&depth<8)return walk(decode(body,headers['content-transfer-encoding']),depth+1)
   const data=decode(body,headers['content-transfer-encoding'])
   const name=disposition.filename||type.name
   if(disposition.value==='attachment'||name&&!type.value.startsWith('text/')){
     if(found.attachments.length<10)found.attachments.push({name:String(name||'attachment').replace(/[\\/]/g,'_').slice(0,120),type:type.value||'application/octet-stream',data:Buffer.from(data,'latin1')})
     return
   }
   if(type.value==='text/plain'&&!found.plain)found.plain=decodeBytes(data,type.charset)
   else if(type.value==='text/html'&&!found.html)found.html=html(decodeBytes(data,type.charset))
 }
 walk(source,0)
 const {headers}=split(source)
 const at=Date.parse(headers.date||'')
 return {from:words(headers.from),to:words(headers.to),date:headers.date||'',at:Number.isFinite(at)?at:Date.now(),subject:words(headers.subject),
   text:(found.plain||found.html).replace(/\r\n/g,'\n').trim(),attachments:found.attachments,id:headers['message-id']||''}
}
if(typeof module!=='undefined')module.exports={imapAddress,imapUrl,imapNewMail,parseEmail}
