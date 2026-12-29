// Email triggers for any mailbox over IMAP, and the email reader they use.
const test=require('node:test'),assert=require('node:assert/strict')
const net=require('node:net')
const {imapAddress,imapUrl,imapNewMail,parseEmail}=require('../web/runtime/imap')
const {startTriggers,checkTriggers}=require('../web/runtime/triggers')
const remote=require('../web/runtime/remote')

const until=async(check,ms=8000)=>{const end=Date.now()+ms;while(Date.now()<end){const v=await check();if(v)return v;await new Promise(r=>setTimeout(r,20))}throw Error('Timed out')}
const pdf=Buffer.from('%PDF-1.4 tiny')
const email=(subject,body)=>['From: =?UTF-8?B?'+Buffer.from('Zoë Shop').toString('base64')+'?= <shop@example.com>','To: orders@example.com','Date: Tue, 22 Dec 2026 10:00:00 +0000','Subject: '+subject,
  'MIME-Version: 1.0','Content-Type: multipart/mixed; boundary="b1"','','--b1','Content-Type: text/plain; charset=utf-8','Content-Transfer-Encoding: quoted-printable','',body,'--b1',
  'Content-Type: application/pdf; name="invoice.pdf"','Content-Disposition: attachment; filename="invoice.pdf"','Content-Transfer-Encoding: base64','',pdf.toString('base64'),'--b1--',''].join('\r\n')

// A pretend IMAP server: read-only, with the commands the trigger uses.
function fakeServer(mail,{password='pw'}={}){
  const seen=[]
  const server=net.createServer(socket=>{
    socket.on('error',()=>{}) // The reader may hang up first.
    socket.write('* OK ready\r\n')
    let buf=''
    socket.on('data',d=>{
      buf+=d
      let end
      while((end=buf.indexOf('\r\n'))>=0){
        const line=buf.slice(0,end);buf=buf.slice(end+2)
        const [tag,...rest]=line.split(' '),cmd=rest.join(' ')
        seen.push(cmd)
        const ok=()=>socket.write(tag+' OK done\r\n')
        if(/^LOGIN/.test(cmd)){if(cmd.endsWith('"'+password+'"'))ok();else socket.write(tag+' NO [AUTHENTICATIONFAILED] Invalid credentials\r\n')}
        else if(/^EXAMINE/.test(cmd)){socket.write('* OK [UIDVALIDITY 7] ok\r\n* OK [UIDNEXT '+((mail.at(-1)?.uid||0)+1)+'] ok\r\n');ok()}
        else if(/^UID SEARCH UID (\d+):\*/.test(cmd)){const from=Number(cmd.match(/UID (\d+)/)[1]);socket.write('* SEARCH '+(mail.filter(m=>m.uid>=from).map(m=>m.uid).join(' ')||String(mail.at(-1)?.uid||''))+'\r\n');ok()}
        else if(/^UID FETCH (\d+) \(RFC822\.SIZE\)/.test(cmd)){const m=mail.find(x=>x.uid===Number(cmd.split(' ')[2]));socket.write('* 1 FETCH (UID '+m.uid+' RFC822.SIZE '+Buffer.byteLength(m.raw)+')\r\n');ok()}
        else if(/^UID FETCH (\d+) \(BODY\.PEEK\[\]\)/.test(cmd)){const m=mail.find(x=>x.uid===Number(cmd.split(' ')[2]));socket.write('* 1 FETCH (UID '+m.uid+' BODY[] {'+Buffer.byteLength(m.raw)+'}\r\n'+m.raw+')\r\n');ok()}
        else if(/^LOGOUT/.test(cmd)){socket.write('* BYE\r\n');ok();socket.end()}
        else socket.write(tag+' BAD unknown\r\n')
      }
    })
  })
  return new Promise(r=>server.listen(0,'127.0.0.1',()=>r({server,seen,url:(pw=password)=>'imap://orders%40example.com:'+pw+'@127.0.0.1:'+server.address().port+'/INBOX'})))
}

test('mailbox addresses are read and built from the editor fields',()=>{
  assert.deepEqual(imapAddress('imaps://a%40b.com:p%40ss@imap.example.com/Orders'),{secure:true,local:false,host:'imap.example.com',port:993,user:'a@b.com',password:'p@ss',mailbox:'Orders'})
  assert.equal(imapAddress('imap://u:p@127.0.0.1:1143').local,true)
  assert.equal(imapUrl('imap.example.com','a@b.com','p w',''),'imaps://a%40b.com:p%20w@imap.example.com/INBOX')
  assert.equal(imapUrl('imap.example.com:1993','a','b','Orders'),'imaps://a:b@imap.example.com:1993/Orders')
  assert.throws(()=>imapAddress('https://x'),/imaps:\/\/user:password/)
  assert.throws(()=>imapUrl('','a','b'),/mail server/)
  assert.deepEqual(checkTriggers([{kind:'email',service:'imap'}])[0].service,'imap')
})

test('emails are read with their text, encoded headers and attachments',()=>{
  const mail=parseEmail(Buffer.from(email('=?ISO-8859-1?Q?Bestelling_caf=E9?=','Total: 12 =E2=82=AC=\r\n please pay')))
  assert.equal(mail.from,'Zoë Shop <shop@example.com>')
  assert.equal(mail.subject,'Bestelling café')
  assert.equal(mail.text,'Total: 12 € please pay')
  assert.deepEqual(mail.attachments.map(a=>[a.name,a.type,a.data.toString()]),[['invoice.pdf','application/pdf','%PDF-1.4 tiny']])
  const html=parseEmail('Subject: Hi\r\nContent-Type: text/html; charset=utf-8\r\n\r\n<p>Hello <b>there</b></p><script>x()</script><p>Bye &amp; thanks</p>')
  assert.equal(html.text,'Hello there\nBye & thanks')
})

test('new mail is read after the remembered UID, read-only, and a wrong password is explained',async t=>{
  const mail=[{uid:3,raw:email('Old','old')}]
  const {server,seen,url}=await fakeServer(mail)
  t.after(()=>server.close())
  const first=await imapNewMail(url())
  assert.deepEqual(first,{validity:7,uid:3,messages:[]})
  mail.push({uid:4,raw:email('New order','order 1')})
  const next=await imapNewMail(url(),first)
  assert.deepEqual(next.messages.map(m=>m.uid),[4])
  assert.equal(parseEmail(next.messages[0].raw).subject,'New order')
  assert.deepEqual((await imapNewMail(url(),next)).messages,[])
  assert.ok(seen.some(c=>c.startsWith('EXAMINE'))&&!seen.some(c=>/SELECT|STORE|EXPUNGE/.test(c)))
  await assert.rejects(imapNewMail(url('bad'),next),/refused the user name or password.*app password/)
})

test('an IMAP trigger runs once for each new email with the files the agent takes',async t=>{
  const mail=[{uid:1,raw:email('Before','already here')}]
  const {server,url}=await fakeServer(mail)
  t.after(()=>server.close())
  const data={},state={get:k=>data[k],set:(k,v)=>{data[k]=JSON.parse(JSON.stringify(v))}}
  const runs=[]
  const [trigger]=checkTriggers([{name:'New order',kind:'email',service:'imap',words:'please'}])
  const stop=startTriggers([trigger],async r=>{runs.push(r)},{state,env:{WATCH_NEW_ORDER_IMAP:url()},seconds:{email:0.05},accepts:['pdf']})
  t.after(stop)
  await until(()=>data['email:New order'])
  mail.push({uid:2,raw:email('Question','no match here')},{uid:3,raw:email('Order 77','new order please')})
  const run=await until(()=>runs[0])
  assert.match(run.message,/^A new email arrived\. Work on it\.\n\nFrom: Zoë Shop <shop@example\.com>\nTo: orders@example\.com\nDate: .+\nSubject: Order 77\n\nnew order please$/)
  assert.deepEqual(run.attachments,[{name:'invoice.pdf',type:'application/pdf',data:pdf.toString('base64')}])
  assert.equal(run.source,'New order · Order 77')
  await until(()=>data['email:New order'].imap.uid===3)
  assert.equal(runs.length,1)
  // An agent that takes only text gets the file's name instead.
  const other=[],[plain]=checkTriggers([{name:'All mail',kind:'email',service:'imap'}])
  const stop2=startTriggers([plain],async r=>{other.push(r)},{state,env:{WATCH_ALL_MAIL_IMAP:url()},seconds:{email:0.05}})
  t.after(stop2)
  await until(()=>data['email:All mail'])
  mail.push({uid:4,raw:email('Order 78','second order')})
  const r2=await until(()=>other[0])
  assert.match(r2.message,/Also attached, not sent to the agent: invoice\.pdf$/)
  assert.equal(r2.attachments,undefined)
  const spec=remote.deploymentSpec({name:'Orders',nodes:[{id:'i',type:'input',name:'In'},{id:'f',type:'function',name:'Echo',steps:[{op:'Template',a:'{{input}}'}]},{id:'o',type:'output',name:'Out'}],edges:[['i','f'],['f','o']],triggers:[trigger]})
  assert.ok(spec.requirements.includes('WATCH_NEW_ORDER_IMAP'))
})
