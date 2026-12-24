const test=require('node:test')
const assert=require('node:assert/strict')
const vm=require('node:vm')
const {chatPage}=require('../web/runtime/chat-page')
const {chatStream}=require('../web/runtime/remote')

// The markdown part of the page's script, run on its own.
function renderer(mode){
 const page=chatPage(mode,'')
 const code=page.slice(page.indexOf('function esc('),page.indexOf('// ---- Conversation'))
 const context=vm.createContext({filePrefix:mode==='local'?'/agent-files/':'/files/'})
 vm.runInContext(code,context)
 return context
}

test('the chat page fills in its mode and name, escaped, and parses',()=>{
 const page=chatPage('server','function chartSvg(){}','<b>Help & co</b>')
 assert.match(page,/data-mode="server"/)
 assert.match(page,/<title>&lt;b&gt;Help &amp; co&lt;\/b&gt;<\/title>/)
 assert.ok(page.includes('function chartSvg(){}'))
 new vm.Script(page.slice(page.indexOf('<script>')+8,page.lastIndexOf('</script>')))
 assert.match(chatPage('anything'),/data-mode="local"/)
})

test('answers render as markdown without letting the model add HTML or script links',()=>{
 const {markdown}=renderer('server')
 const html=markdown('## Title\n**bold** and `<i>code</i>`\n\n- one\n- two\n\n| A | B |\n|---|---|\n| 1 | 2 |\n\n```\n<script>x</script>\n```\n<img src=x onerror=alert(1)> [click](javascript:alert(1)) see https://example.com/a?b=1.')
 assert.match(html,/<h2>Title<\/h2>/)
 assert.match(html,/<strong>bold<\/strong>/)
 assert.match(html,/<code>&lt;i&gt;code&lt;\/i&gt;<\/code>/)
 assert.match(html,/<ul><li>one<\/li><li>two<\/li><\/ul>/)
 assert.match(html,/<th>A<\/th><th>B<\/th>.*<td>1<\/td><td>2<\/td>/)
 assert.match(html,/<pre><code>&lt;script&gt;x&lt;\/script&gt;<\/code><\/pre>/)
 assert.ok(!/<img|<script|href="javascript/i.test(html),html)
 assert.match(html,/<a href="https:\/\/example.com\/a\?b=1" target="_blank" rel="noopener noreferrer">https:\/\/example.com\/a\?b=1<\/a>\./)
})

test('shared files become download links on the page that serves them',()=>{
 const line='Download · squares.csv · Squares → /files/'+'a'.repeat(32)+'/squares.csv'
 assert.match(renderer('server').markdown(line),/<a href="\/files\/a{32}\/squares.csv" download>Download · squares.csv · Squares<\/a>/)
 assert.match(renderer('local').markdown(line.replace('/files/','/agent-files/')),/href="\/agent-files\/a{32}\/squares.csv" download/)
})

test('a chat stream reports each step starting, what it does and how it ended',()=>{
 const out=[],{progress,overrides}=chatStream({write:s=>out.push(JSON.parse(s))})
 const agent={id:'a',name:'Search',type:'agent'},input={id:'i',name:'Message',type:'input'}
 overrides.begin(input,null,true)
 overrides.begin(agent,null,true)
 progress(agent,'Web research · batteries')
 overrides.step(agent,'Running code')
 overrides.finish(agent,'Done')
 overrides.begin({id:'b',name:'Skipped one',type:'agent'},null,false)
 overrides.finish({id:'b',name:'Skipped one',type:'agent'},'Skipped')
 assert.deepEqual(out,[
  {act:'start',id:'a',name:'Search',kind:'agent'},
  {act:'line',id:'a',text:'Web research · batteries'},
  {progress:'Search · Web research · batteries'},
  {step:'Search · Running code'},
  {act:'end',id:'a',status:'Done'}])
})

test('pasted images become attachments with a readable name, and other pastes are left alone',()=>{
 const {pastedImages}=require('../web/runtime/chat-page')
 const File=class{constructor(parts,name,o){this.name=name;this.type=o.type}}
 const context=vm.createContext({File,Date})
 vm.runInContext(pastedImages.toString()+';this.pastedImages=pastedImages',context)
 const item=(kind,type)=>({kind,type,getAsFile:()=>({type})})
 const list=context.pastedImages({items:[item('file','image/png'),item('string','text/plain'),item('file','image/jpeg'),item('file','application/zip')]})
 assert.deepEqual([...list].map(f=>f.type),['image/png','image/jpeg'])
 assert.match(list[0].name,/^Pasted image \d{6}\.png$/)
 assert.match(list[1].name,/^Pasted image \d{6}-2\.jpg$/)
 assert.equal(context.pastedImages(null).length,0)
 // The page itself carries the helper and listens for pastes and drops on the message box.
 const page=chatPage('server','')
 assert.ok(page.includes('function pastedImages('))
 assert.match(page,/entry\.addEventListener\('paste'/)
 assert.match(page,/addEventListener\('drop'/)
})

test('a new chat suggests the examples the builder wrote, never test questions',()=>{
 const {chatStarters}=require('../web/runtime/chat-page')
 const {deploymentSpec}=require('../web/runtime/remote')
 const project={name:'Helper',sample:'Plan a 3-day trip to Oslo',examples:['Compare two laptops','Plan a 3-day trip to Oslo'],testCases:[{input:'Summarise case 4471 for client X'}],
   nodes:[{id:'i',type:'input',name:'In'},{id:'a',type:'agent',name:'A',model:'device:m'},{id:'o',type:'output',name:'Out'}],edges:[['i','a'],['a','o']]}
 assert.deepEqual(chatStarters(project),['Compare two laptops','Plan a 3-day trip to Oslo'])
 assert.deepEqual(chatStarters({sample:'Hello!'}),[])
 const spec=deploymentSpec(project)
 assert.deepEqual(chatStarters(spec.project),['Compare two laptops','Plan a 3-day trip to Oslo'])
 assert.ok(!JSON.stringify(spec.project).includes('case 4471'))
 const page=chatPage('server','','Helper',chatStarters(spec.project))
 assert.ok(page.includes('data-list="[&quot;Compare two laptops&quot;'))
})

test('the chat page offers only what the Chat input accepts',()=>{
 const {chatPage}=require('../web/runtime/chat-page')
 assert.match(chatPage('server','','A',[],['images']),/data-accepts="\[&quot;images&quot;\]"/)
 assert.match(chatPage('server','','A',[],[]),/data-accepts="\[\]"/)
 // Before the agent's details arrive, a local page offers images and PDF files.
 assert.match(chatPage('local'),/data-accepts="\[&quot;images&quot;,&quot;pdf&quot;\]"/)
})

test('the builder\'s chat page design is checked and drawn the same for every deployment',()=>{
  const {pageDesign,deploymentSpec}=require('../web/runtime/remote')
  const {chatStarters}=require('../web/runtime/chat-page')
  const logo='data:image/png;base64,iVBORw0KGgo='
  const design=pageDesign({title:'  Helpdesk  ',greeting:'Hi <there>',intro:'Ask about orders.',color:'#0F9D74',logo,theme:'dark',starters:['Where is my order?','',' Refunds '],extra:'x'})
  assert.deepEqual(design,{title:'Helpdesk',greeting:'Hi <there>',intro:'Ask about orders.',color:'#0f9d74',logo,theme:'dark',starters:['Where is my order?','Refunds']})
  assert.equal(pageDesign({color:'red',logo:'data:image/svg+xml;base64,PHN2Zz4=',theme:'neon',starters:[]}),null)
  assert.equal(pageDesign('x'),null)
  // Deployments keep the design, and its suggested questions replace the automatic ones.
  const project={name:'Shop',sample:'Hello there friend',page:{title:'Helpdesk',starters:['Refunds'],color:'#0f9d74'},nodes:[{id:'i',type:'input'},{id:'a',type:'agent',name:'A',model:'claude:claude-haiku-5-5',instructions:'Help.'},{id:'o',type:'output'}],edges:[['i','a'],['a','o']]}
  const spec=deploymentSpec(project)
  assert.deepEqual(spec.project.page,{title:'Helpdesk',color:'#0f9d74',starters:['Refunds']})
  assert.deepEqual(chatStarters(spec.project),['Refunds'])
  const page=chatPage('server','','Shop',['Refunds'],['images'],design)
  assert.match(page,/<title>Helpdesk<\/title>/)
  assert.match(page,/<h1 id="greeting" data-custom translate="no">Hi &lt;there&gt;<\/h1>/)
  assert.match(page,/<p id="intro" translate="no">Ask about orders\.<\/p>/)
  assert.match(page,/<img class="logo" src="data:image\/png;base64,iVBORw0KGgo="/)
  assert.match(page,/--send:#0f9d74;--sendInk:#fff/)
  assert.match(page,/@media all\{:root\{--bg:#212121/)
  assert.match(page,/<button type="button" title="Refunds">Refunds<\/button>/)
  assert.match(page,/Built with Sentinel Studio/)
  // A light colour gets dark text; no design keeps the defaults; a bad logo or colour never reaches the page.
  assert.match(chatPage('local','','A',[],[],{color:'#f5d90a'}),/--sendInk:#1f2328/)
  const plain=chatPage('local','','Agent')
  assert.match(plain,/<h1 id="greeting">How can I help\?<\/h1>/)
  assert.match(plain,/@media\(prefers-color-scheme:dark\)/)
  assert.doesNotMatch(plain,/:root\{--accent:/)
  const bad=chatPage('local','','A',[],[],{logo:'javascript:alert(1)',color:'red;}body{display:none'})
  assert.doesNotMatch(bad,/javascript:|red;\}body/)
  assert.match(chatPage('preview','','A'),/data-mode="preview"/)
  assert.doesNotMatch(chatPage('preview','','A'),/<script>/)
})

test('the chat page folds a run\'s steps and code, and stays on the newest message',()=>{
  const page=chatPage('local','','Agent')
  assert.doesNotMatch(page,/acts\.open=true;acts\.innerHTML/)
  assert.match(page,/createElement\('details'\);box\.className='io'/)
  assert.match(page,/<button id="latest" type="button"[^>]*hidden>/)
  assert.match(page,/new ResizeObserver\(function\(\)\{follow\(\)\}\)\.observe\(log\)/)
})
