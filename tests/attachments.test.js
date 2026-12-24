// Images and PDF files attached to a chat message reach models that can read them, in each provider's format.
const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs'),os=require('node:os'),path=require('node:path')
const {checkAttachments,acceptedInputs,chatCompletion,agentTurn,deploymentSpec,createAgentServer}=require('../web/runtime/remote')

const png={name:'chart.png',type:'image/png',data:'iVBORw0KGgo='}
const pdf={name:'report.pdf',type:'application/pdf',data:'JVBERi0xLjQ='}

function capture(t,reply){
  const sent=[],real=global.fetch
  global.fetch=async(url,init)=>{sent.push({url:String(url),body:JSON.parse(init.body)});return new Response(JSON.stringify(reply(String(url))),{status:200,headers:{'Content-Type':'application/json'}})}
  t.after(()=>{global.fetch=real})
  return sent
}
const claudeReply={content:[{type:'text',text:'A bar chart'}],stop_reason:'end_turn',usage:{input_tokens:5,output_tokens:3}}
const openaiReply={choices:[{message:{role:'assistant',content:'A bar chart'},finish_reason:'stop'}],usage:{prompt_tokens:5,completion_tokens:3}}

test('attachments are checked: images and PDF files only, up to four and 10 MB in all',()=>{
  assert.deepEqual(checkAttachments([{...png,extra:1}]),[png])
  assert.equal(checkAttachments([]),undefined)
  assert.equal(checkAttachments(undefined),undefined)
  assert.throws(()=>checkAttachments([png,png,png,png,png]),/up to four/)
  assert.throws(()=>checkAttachments([{...png,type:'text/html'}]),/doesn't accept files such as CSV or Excel\. It accepts text, images and PDF files/)
  assert.throws(()=>checkAttachments([{...png,data:'not base64!'}]),/Check the attached files/)
  assert.throws(()=>checkAttachments([{...png,data:'A'.repeat(15e6)}]),/10 MB/)
})

test('each provider gets the files in its own format, and models that cannot read them say so',async t=>{
  const sent=capture(t,url=>url.includes('anthropic')?claudeReply:openaiReply)
  const base={instructions:'Describe it.',input:'What does this show?',passages:'',limit:200,images:[png,pdf]}
  let reserved
  assert.equal((await chatCompletion({...base,provider:'Anthropic',model:'claude-sonnet-5-5'},'k',undefined,undefined,undefined,text=>reserved=text)).answer,'A bar chart')
  const claude=sent.at(-1).body.messages.at(-1).content
  assert.deepEqual(claude.map(p=>p.type),['image','document','text'])
  assert.equal(claude[0].source.media_type,'image/png')
  assert.ok(reserved.length<20000,'an attachment counts as a fixed amount toward spending limits')
  await chatCompletion({...base,provider:'OpenAI',model:'gpt-5'},'k')
  const openai=sent.at(-1).body.messages.at(-1).content
  assert.deepEqual(openai.map(p=>p.type),['text','image_url','file'])
  assert.match(openai[1].image_url.url,/^data:image\/png;base64,/)
  assert.equal(openai[2].file.filename,'report.pdf')
  await chatCompletion({...base,images:[png],provider:'Gemini',model:'gemini-3-flash'},'k')
  assert.deepEqual(sent.at(-1).body.messages.at(-1).content.map(p=>p.type),['text','image_url'])
  await assert.rejects(chatCompletion({...base,provider:'Gemini',model:'gemini-3-flash'},'k'),/Gemini can't read PDF/)
  await assert.rejects(chatCompletion({...base,provider:'DeepSeek',model:'deepseek-v4'},'k'),/DeepSeek models can't read/)
  const count=sent.length
  await chatCompletion({...base,images:undefined,provider:'OpenAI',model:'gpt-5'},'k')
  assert.equal(typeof sent.at(-1).body.messages.at(-1).content,'string')
  assert.equal(sent.length,count+1)
})

test('an autonomous agent gets the files with its task message only',async t=>{
  const sent=capture(t,url=>url.includes('anthropic')?claudeReply:openaiReply)
  const conversation=[{role:'user',content:'Earlier question'},{role:'assistant',text:'Earlier answer'},{role:'user',attach:true,content:'Read the chart'},{role:'user',content:'Continue'}]
  await agentTurn({provider:'OpenAI',model:'gpt-5',instructions:'Help.',conversation,images:[png]},'k')
  const users=sent.at(-1).body.messages.filter(m=>m.role==='user')
  assert.deepEqual(users.map(m=>typeof m.content),['string','object','string'])
  assert.equal(users[1].content[1].type,'image_url')
  await agentTurn({provider:'Anthropic',model:'claude-sonnet-5-5',instructions:'Help.',conversation,images:[png]},'k')
  const parts=sent.at(-1).body.messages.filter(m=>m.role==='user').map(m=>m.content.map(p=>p.type).join('+'))
  assert.deepEqual(parts,['text','image+text','text'])
})

test('the workflow sends the files with calls about the question, not with unrelated calls',async()=>{
  const project={name:'Look',nodes:[{id:'i',type:'input'},{id:'a',type:'agent',name:'Viewer',model:'openai:gpt-5'},{id:'o',type:'output'}],edges:[['i','a'],['a','o']]}
  const seen=[]
  const it=deploymentSpec(project).workflow.execute('What does this chart show?',new Map(),{signal:new AbortController().signal,images:[png],
    generate:async r=>{seen.push(r.images);return 'A bar chart'}})
  assert.equal((await it.next()).value.answer,'A bar chart')
  assert.deepEqual(seen,[[png]])
})

test('the agent server takes attachments with a chat message and refuses bad ones',async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'agent-'))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  fs.mkdirSync(path.join(dir,'data'))
  fs.writeFileSync(path.join(dir,'chat.html'),'<p>chat</p>')
  fs.writeFileSync(path.join(dir,'data','workflow.json'),JSON.stringify({name:'Look',nodes:[{id:'i',type:'input'},{id:'a',type:'agent',name:'Viewer',model:'claude:claude-sonnet-5-5'},{id:'o',type:'output'}],edges:[['i','a'],['a','o']]}))
  const key='a'.repeat(40)
  const server=createAgentServer({AGENT_TOKEN:key,ANTHROPIC_API_KEY:'k'},path.join(dir,'data'))
  await new Promise(r=>server.listen(0,'127.0.0.1',r))
  t.after(()=>server.close())
  const url='http://127.0.0.1:'+server.address().port+'/chat'
  const real=global.fetch,sent=[]
  global.fetch=async(target,init)=>{
    if(String(target).startsWith('http://127.0.0.1'))return real(target,init)
    sent.push(JSON.parse(init.body));return new Response(JSON.stringify(claudeReply),{status:200,headers:{'Content-Type':'application/json'}})
  }
  t.after(()=>{global.fetch=real})
  const post=body=>real(url,{method:'POST',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify(body)})
  const ok=await post({message:'What does this show?',attachments:[png]})
  assert.equal((await ok.json()).answer,'A bar chart')
  assert.equal(sent.at(-1).messages.at(-1).content[0].type,'image')
  const bad=await post({message:'And this?',attachments:[{...png,type:'text/html'}]})
  assert.equal(bad.status,400)
  assert.match((await bad.json()).error,/doesn't accept files such as CSV/)
})

test('the Chat input decides what a message may carry, the same in Studio and every deployment',()=>{
  const csv={name:'sales.csv',type:'text/csv',data:Buffer.from('a,b\n1,2').toString('base64')}
  const flow=(accepts,mode)=>({nodes:[{id:'i',type:'input',...(accepts?{accepts}:{})},{id:'a',type:'agent',...(mode?{toolMode:mode}:{})},{id:'o',type:'output'}],edges:[['i','a'],['a','o']]})
  // Before the setting: images and PDF files, plus files for autonomous agents.
  assert.deepEqual(acceptedInputs(flow()),['images','pdf'])
  assert.deepEqual(acceptedInputs(flow(undefined,'Autonomous')),['images','pdf','files'])
  // Once ticked, files reach every agent: autonomous ones in their workspace, others as text.
  assert.deepEqual(acceptedInputs(flow(['images','files'])),['images','files'])
  assert.deepEqual(checkAttachments([png,csv],flow(['images','files'],'Autonomous')).map(a=>a.name),[png.name,'sales.csv'])
  assert.throws(()=>checkAttachments([pdf],flow(['images'],'Autonomous')),/doesn't accept PDF files\. It accepts text, images\./)
  assert.throws(()=>checkAttachments([png],flow([])),/accepts text only/)
  assert.throws(()=>checkAttachments(Array(11).fill(csv),flow(undefined,'Autonomous')),/up to ten files, 25 MB/)
})

test('attached CSV, Excel and Word files reach agents that don\'t work autonomously as text',async()=>{
  const {attachedFileText,withFileText}=require('../web/runtime/remote')
  const zlib=require('node:zlib')
  // A minimal zip, as Excel and Word write them: deflated entries and a central directory.
  const zip=entries=>{
    const locals=[],central=[];let at=0
    for(const [name,text] of Object.entries(entries)){
      const raw=Buffer.from(text),data=zlib.deflateRawSync(raw),n=Buffer.from(name)
      const local=Buffer.alloc(30);local.writeUInt32LE(0x04034b50,0);local.writeUInt16LE(8,8);local.writeUInt32LE(data.length,18);local.writeUInt32LE(raw.length,22);local.writeUInt16LE(n.length,26)
      const dir=Buffer.alloc(46);dir.writeUInt32LE(0x02014b50,0);dir.writeUInt16LE(8,10);dir.writeUInt32LE(data.length,20);dir.writeUInt32LE(raw.length,24);dir.writeUInt16LE(n.length,28);dir.writeUInt32LE(at,42)
      locals.push(local,n,data);central.push(dir,n);at+=30+n.length+data.length
    }
    const size=central.reduce((s,b)=>s+b.length,0),end=Buffer.alloc(22)
    end.writeUInt32LE(0x06054b50,0);end.writeUInt16LE(central.length/2,8);end.writeUInt16LE(central.length/2,10);end.writeUInt32LE(size,12);end.writeUInt32LE(at,16)
    return Buffer.concat([...locals,...central,end]).toString('base64')
  }
  const xlsx=zip({
    'xl/workbook.xml':'<workbook><sheets><sheet name="Sales" sheetId="1" r:id="rId1"/><sheet name="Notes &amp; more" sheetId="2" r:id="rId2"/></sheets></workbook>',
    'xl/_rels/workbook.xml.rels':'<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Target="/xl/worksheets/sheet2.xml"/></Relationships>',
    'xl/sharedStrings.xml':'<sst><si><t>Region</t></si><si><t>Total</t></si><si><r><t>North,</t></r><r><t> east</t></r></si></sst>',
    'xl/worksheets/sheet1.xml':'<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row><row r="2"><c r="A2" t="s"><v>2</v></c><c r="C2"><v>12.5</v></c></row></sheetData></worksheet>',
    'xl/worksheets/sheet2.xml':'<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Checked</t></is></c><c r="B1" t="b"><v>1</v></c></row></sheetData></worksheet>'})
  assert.equal(await attachedFileText({name:'q3.xlsx',data:xlsx}),'Sheet Sales:\nRegion,Total\n"North, east",,12.5\n\nSheet Notes & more:\nChecked,TRUE')
  const docx=zip({'word/document.xml':'<w:document><w:body><w:p><w:r><w:t>Dear team,</w:t></w:r></w:p><w:p><w:r><w:t>Q3 &amp; Q4</w:t></w:r></w:p></w:body></w:document>'})
  assert.equal(await attachedFileText({name:'Letter.DOCX',data:docx}),'Dear team,\nQ3 & Q4')
  assert.equal(await attachedFileText({name:'sales.csv',data:Buffer.from('a,b\n1,2').toString('base64')}),'a,b\n1,2')
  await assert.rejects(attachedFileText({name:'old.xls',data:'AAAA'}),/can't be read as text/)
  await assert.rejects(attachedFileText({name:'blob.dat',data:Buffer.from([1,0,2]).toString('base64')}),/can't be read as text/)
  assert.match(await attachedFileText({name:'big.txt',data:Buffer.from('x'.repeat(70000)).toString('base64')}),/x{60000}\n\[cut at 60,000 characters\]$/)
  assert.equal(withFileText('Sum it',[{name:'sales.csv',text:'a,b'}]),'Sum it\n\nAttached file sales.csv:\na,b')
})

test('a deployed agent that accepts files reads an attached CSV as text, and refuses files it can\'t read',async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'agent-'))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  fs.mkdirSync(path.join(dir,'data'))
  fs.writeFileSync(path.join(dir,'chat.html'),'<p>chat</p>')
  fs.writeFileSync(path.join(dir,'data','workflow.json'),JSON.stringify({name:'Sums',nodes:[{id:'i',type:'input',accepts:['files']},{id:'a',type:'agent',name:'Analyst',model:'claude:claude-sonnet-5-5'},{id:'o',type:'output'}],edges:[['i','a'],['a','o']]}))
  const key='a'.repeat(40)
  const server=createAgentServer({AGENT_TOKEN:key,ANTHROPIC_API_KEY:'k'},path.join(dir,'data'))
  await new Promise(r=>server.listen(0,'127.0.0.1',r))
  t.after(()=>server.close())
  const url='http://127.0.0.1:'+server.address().port+'/chat'
  const real=global.fetch,sent=[]
  global.fetch=async(target,init)=>{
    if(String(target).startsWith('http://127.0.0.1'))return real(target,init)
    sent.push(JSON.parse(init.body));return new Response(JSON.stringify(claudeReply),{status:200,headers:{'Content-Type':'application/json'}})
  }
  t.after(()=>{global.fetch=real})
  const post=body=>real(url,{method:'POST',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify(body)})
  const ok=await post({message:'Total the sales',attachments:[{name:'sales.csv',type:'text/csv',data:Buffer.from('region,total\nNorth,12').toString('base64')}]})
  assert.equal(ok.status,200)
  assert.match(JSON.stringify(sent.at(-1).messages),/Attached file sales\.csv:\\nregion,total\\nNorth,12/)
  const bad=await post({message:'And this?',attachments:[{name:'old.xls',type:'application/vnd.ms-excel',data:'AAAA'}]})
  assert.equal(bad.status,400)
  assert.match((await bad.json()).error,/old\.xls can't be read as text/)
})
