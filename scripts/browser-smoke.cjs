// Optional end-to-end checks for a running desktop Studio. Uses a fresh browser context.
const {chromium}=require('playwright')
const assert=require('node:assert/strict')
async function checkStudio(){
 const browser=await chromium.launch({channel:'chrome'})
 try{
 const p=await browser.newPage({viewport:{width:1440,height:900}})
 p.setDefaultTimeout(6000)
 // Block settings replace the component list, so go back to it before using a component.
 const toLibrary=async selector=>{
   if(await p.evaluate(s=>{let el;try{el=document.querySelector(s)}catch{return false}return !!el?.closest('#library')&&!!document.querySelector('#settings:not([hidden])')},selector))await p.click('#settings .back')
 }
 const c=async selector=>{await toLibrary(selector);return p.click(selector)}
 const f=async(selector,text)=>{await toLibrary(selector);return p.fill(selector,text)}
 const txt=selector=>p.innerText(selector)
 const errors=[]
 p.on('pageerror',e=>errors.push(e.message+' @ '+String(e.stack||'').split('\n').slice(1,3).join(' ').trim()))
 await p.goto('http://127.0.0.1:'+(process.env.PORT||4180))
 const modal=async(id)=>{await c(id);await p.waitForSelector('#modal[open]');await c('#modal .close')}
const menu=async(name,item)=>{await c('#menus button:has-text("'+name+'")');await c('#popup button:has-text("'+item+'")')}
// Runs the tests in Test cases, allowing online services when Studio asks.
const runTests=async()=>{await c('#runTests');await p.waitForSelector('#testStatus:not(:has-text("Starting")), #modal[open]');if(await p.locator('#modal[open]:has-text("Run tests online?")').count())await c('#confirm');await p.waitForFunction(()=>!document.querySelector('#runTests')?.textContent.includes('Stop'))}
const testSettings=async()=>{await c('#menus button:has-text("Settings")');await c('#popup button:has-text("Test settings")')}
if(await p.isVisible('[data-setup="API"]')){
 // The first screen can take a while to settle on a cold machine, so its first click waits longer.
 await p.click('[data-setup="API"]',{timeout:30000})
 assert.ok(await p.isVisible('#apiProvider'))
 assert.ok(await p.getByLabel('API key',{exact:true}).isVisible())
 await c('#modal .close')
}
await p.setViewportSize({width:940,height:500})
await p.evaluate(()=>chooseCapabilities())
await p.waitForSelector('#capabilities')
assert.ok(await p.evaluate(()=>{
 const d=document.querySelector('#modal')
 d.scrollTop=d.scrollHeight
 const close=d.querySelector('.close').getBoundingClientRect(),box=d.getBoundingClientRect()
 return d.scrollTop>0&&close.top>=box.top&&close.bottom<box.bottom&&document.elementFromPoint(close.x+12,close.y+12)?.closest('.close')!==null
}))
await c('#modal .close')
await p.setViewportSize({width:1440,height:900})
await modal('#startTemplate');await modal('#startTask');await c('#startAgent')
// The run panel stays closed until Test & deploy; block settings replace the component list.
if(await p.isVisible('#panel'))throw Error('The run panel should start closed')
if(await p.locator('#library').isVisible()||!await p.locator('#settings').isVisible())throw Error('Agent settings should take the place of the components')
await c('#settings .back')
if(!await p.locator('#library').isVisible()||await p.locator('#settings').isVisible())throw Error('Back should return to the components')
for(const id of ['#models','#security'])await modal(id)
assert.equal(await p.locator('#templates').count(),0)
for(const [name,item] of [['File','Templates'],['Help','Quick start']]){await menu(name,item);await p.waitForSelector('#modal[open]');await c('#modal .close')}
await menu('Settings','Project resources');await c('#modal .close')
await c('#inspect')
// Repeat and failures: the settings change the agent and show their extra fields.
{
 const agentValues=()=>p.evaluate(()=>{const a=graph.nodes.find(n=>n.type==='agent');return [a.each,a.retries,a.onError]})
 await p.evaluate(()=>show(graph.nodes.find(n=>n.type==='agent').id))
 await c('#openAdvanced')
 await p.check('#eachToggle')
 assert.ok(await p.isVisible('#modal [data-repeat=eachLimit]'))
 await p.selectOption('#modal [data-repeat=retries]','2')
 await p.selectOption('#modal [data-repeat=onError]','Continue')
 assert.deepEqual(await agentValues(),[true,2,'Continue'])
 await p.uncheck('#eachToggle')
 await p.selectOption('#modal [data-repeat=retries]','0')
 await p.selectOption('#modal [data-repeat=onError]','Stop')
 assert.deepEqual(await agentValues(),[undefined,undefined,undefined])
 await c('#modal .close')
}
for(const id of ['#browseResources','#setModel'])await modal(id)
// Exercise layout and editing in a disposable tab without running the model.
{
 await p.evaluate(()=>{const a=graph.nodes.find(n=>n.type==='agent');a.model='device:Qwen/Qwen3.5-9B';show(a.id)})
 const width=async selector=>Math.round((await p.locator(selector).boundingBox()).width)
 const dragEdge=async(selector,dx)=>{
   const {x,y,width,height}=await p.locator(selector).boundingBox()
   await p.mouse.move(x+width/2,y+height/2);await p.mouse.down()
   await p.mouse.move(x+width/2+dx,y+height/2,{steps:5});await p.mouse.up()
 }
 await c('#settings .back')
 const left=await width('#side')
 await dragEdge('#leftResize',42)
 assert.equal(await width('#side'),left+42)
 await p.locator('#leftResize').press('Enter')
 assert.equal(await width('#side'),left)
 // Block settings take the components' place at the same width.
 await c('#inspect')
 assert.ok(await p.isVisible('#side #settings'))
 assert.equal(await width('#side'),left)
 const expand='button[aria-label="Expand Instructions"]'
 await c(expand);await f('#expandedText','Use the attached handbook.');await c('#modal .close')
 assert.equal(await p.inputValue('[data-key=instructions]'),'Use the attached handbook.')
 await menu('View','Find a block');await f('#blockSearch','Chat output');await p.keyboard.press('Enter')
 assert.equal(await txt('#scale'),'100%')
 assert.equal(await p.inputValue('#settings [data-key=name]'),'Chat output')
 await c('#run');await f('#query','Full workflow draft')
 // An image pasted into the message, as copied from the Snipping Tool, is attached; the text stays as it was.
 await p.evaluate(()=>{const dt=new DataTransfer();dt.items.add(new File([new Uint8Array([137,80,78,71])],'image.png',{type:'image/png'}));document.getElementById('query').dispatchEvent(new ClipboardEvent('paste',{clipboardData:dt,bubbles:true,cancelable:true}))})
 await p.waitForSelector('#dataFiles .dataChip:has-text("Pasted image")')
 assert.equal(await p.inputValue('#query'),'Full workflow draft')
 await c('#dataFiles [data-drop]');assert.equal(await p.locator('#dataFiles .dataChip').count(),0)
 // Settings stay open on the left while the run panel opens on the right.
 assert.equal(await p.inputValue('#settings [data-key=name]'),'Chat output')
 const original=await width('#panel')
 await dragEdge('#rightResize',-180)
 assert.equal(await width('#panel'),original+180)
 await p.locator('#rightResize').press('ArrowRight')
 assert.equal(await width('#panel'),original+164)
 // Test cases runs the test questions; Test settings holds them and the call caps.
 await c('.panelTabs button:text-is("Test cases")')
 assert.ok(await p.isVisible('#addHere'));assert.ok(await p.isVisible('#suggestHere'))
 assert.equal(await p.locator('#configureTests,#runTests,#panel [data-cap=models]').count(),0)
 assert.equal(await p.isVisible('#query'),false)
 await c('.panelTabs button:text-is("Chat")')
 await c('.panelTabs button:has-text("Deploy")');await p.waitForSelector('#deploySetup')
 await c('.panelTabs button:text-is("Chat")')
 assert.equal(await p.inputValue('#query'),'Full workflow draft')
 await menu('View','Find a block');await f('#blockSearch','9B');await p.keyboard.press('ArrowDown');await p.keyboard.press('Enter')
 assert.equal(await p.inputValue('#query'),'Full workflow draft')
 assert.equal(await width('#panel'),original+164)
 // One agent with only its own resources is the whole workflow here, so the Test panel offers no choice.
 assert.equal(await p.locator('#testScope').count(),0)
 await p.evaluate(()=>run(graph.nodes.find(n=>n.type==='agent')))
 assert.equal(await p.inputValue('#query'),'')
 await f('#query','Agent only');await p.evaluate(()=>run())
 assert.equal(await p.inputValue('#query'),'Full workflow draft')
 await p.setViewportSize({width:840,height:640})
 await p.waitForSelector('#library',{state:'hidden'})
 assert.ok(await width('#canvas')>=350)
 await p.setViewportSize({width:400,height:720})
 await p.waitForSelector('#rightResize',{state:'hidden'})
 assert.ok(await width('#panel')<=400)
 await p.setViewportSize({width:1440,height:900})
 await p.locator('#rightResize').dblclick()
 assert.equal(await width('#panel'),original)
 console.log('Panel resizing, prompt editing and test drafts OK')
}
assert.equal(await p.locator('#tryAgent').count(),0)
await c('#newTab');await c('#startAgent');await c('#tabs .tab:first-child button:last-child');assert.ok(await p.isVisible('.node.selected .nodeDelete'))
await menu('File','Duplicate');await menu('View','Next tab');await menu('View','Close tab');await menu('File','Blank canvas');assert.equal(await p.isVisible('#modal'),false)
await c('#startAgent');await c('#collapse');await c('#openLibrary')
for(const id of ['#plus','#minus','#scale','#layout','#fit','#note','#undo','#redo'])await c(id)
console.log('nav OK')
for(const type of ['tool','skill','function'])await modal('[data-type='+type+']')
for(const type of ['agent','knowledge','memory','input','output','decision','approval']){
 await c('[data-type='+type+']');await c('.node.selected .nodeDelete');await c('#undo');await c('#redo')
}
// Tool plugins: import the example pack, place a tool and try it.
await c('[data-type=tool]');await p.setInputFiles('#toolFile',require('node:path').resolve('examples/Tool-pack-example.json'))
await c('[data-type=tool]');assert.equal(await p.locator('[data-plugin]').count(),2);await c('[data-plugin="0"]')
await c('#pluginSettings summary');await f('[data-try="net"]','15');await c('#tryTool')
await p.waitForFunction(()=>/including/.test(document.querySelector('#tryResult')?.textContent||''))
assert.equal(await txt('#tryResult'),'18.00 including 20% VAT')
console.log('blocks OK')
// File → Rename edits the tab name in place, as a double-click on the tab does; Escape keeps the name.
await menu('File','Rename');await p.waitForSelector('.tab.current input');await p.keyboard.press('Escape');assert.equal(await p.locator('.tab.current input').count(),0)
for(const [name,items] of Object.entries({File:['New agent from SKILL','Templates'],Edit:['Check workflow','Group agents'],Settings:['Connections','Test settings','Models','Permissions','Project resources'],Help:['Quick start','Canvas guide']})){
 for(const item of items){await menu(name,item);await c('#modal .close')}
}
// The chat page design saves as you type: one suggested question, no colour and no Save button.
await p.evaluate(()=>designChatPage())
await p.waitForSelector('#modal[open] #pgStarter')
assert.equal(await p.locator('#modal #confirm,#modal .sw,#modal input[type=color]').count(),0)
await p.fill('#pgTitle','Help desk');await p.fill('#pgStarter','Where is my order?')
assert.deepEqual(await p.evaluate(()=>graph.page),{title:'Help desk',starters:['Where is my order?']})
await p.fill('#pgTitle','');await p.fill('#pgStarter','')
assert.equal(await p.evaluate(()=>graph.page),undefined)
await c('#modal .close')
if(await p.evaluate(()=>$('improveDesign').disabled)){await menu('Edit','Improve with AI');assert.match(await txt('#toast'),/Choose a model/)}else{await menu('Edit','Improve with AI');await c('#modal .close')}
// New local templates respect the workspace preference without rewriting existing agents.
assert.ok(await p.evaluate(()=>{
 const saved=workspace.defaultModel,before=JSON.stringify(workspace.projects)
 try{
   const preferred=workspace.defaultModel='device:Qwen/Qwen3.5-9B'
   const agents=[localAssistant(),deepResearch().graph,wikiArticle().graph].flatMap(g=>g.nodes.filter(n=>n.type==='agent'))
   workspace.defaultModel='gpt-4.1-mini'
   return agents.length>=3&&agents.every(n=>n.model===preferred)&&localAssistant().nodes[0].model.startsWith('device:')&&before===JSON.stringify(workspace.projects)
 }finally{workspace.defaultModel=saved}
}))
// Deep research asks the user to review its plan before searching, and charts in answers are drawn.
assert.ok(await p.evaluate(()=>{
 const g=deepResearch().graph,named=s=>g.nodes.find(n=>n.name===s),review=named('Review the plan')
 const into=n=>g.edges.filter(([,b])=>b===n.id).map(([a])=>a)
 return review.type==='approval'&&into(review).includes(named('Plan research').id)&&into(named('Search')).includes(review.id)&&into(named('Write report')).includes(review.id)
}))
assert.ok(await p.evaluate(()=>{
 const html=chatText('Before\n```chart\n{"type":"bar","labels":["A","B"],"series":[{"name":"X","values":[1,2]}]}\n```\nAfter **bold**')
 return html.includes('<figure class="answerChart">')&&html.includes('<strong>bold</strong>')&&!html.includes('```')
}))
// Agents come over from OpenAI Agent Builder code, with its web search and a note on what to check.
await menu('File','Import from Flowise or Agent Builder…')
await f('#foreignText','oops');await c('#confirm');assert.match(await txt('#foreignError'),/Flowise export/)
await f('#foreignText','from agents import WebSearchTool, Agent, Runner\nsearch = WebSearchTool()\nhelper = Agent(\n  name="Helper",\n  instructions="Answer with sources.",\n  model="gpt-5",\n  tools=[search],\n  handoffs=[]\n)\nasync def run_workflow(w):\n  with trace("Imported helper"):\n    await Runner.run(helper, input=[])\n')
await c('#confirm')
assert.ok(await p.evaluate(()=>graph.name.startsWith('Imported helper')&&graph.nodes.some(n=>n.type==='agent'&&n.name==='Helper'&&n.model==='gpt-5'&&n.toolMode==='Automatic')&&graph.nodes.some(n=>n.type==='tool'&&n.value==='Web research')&&graph.nodes.some(n=>n.type==='note'&&/handoffs/.test(n.value))&&graph.nodes.every(n=>typeof n.x==='number')))
assert.match(await txt('#toast'),/1 item to check/)
await menu('View','Close tab')
// The Code view: editing the YAML updates the canvas, canvas changes update the code, and mistakes show on their line.
await c('#codeView');await p.waitForSelector('#codeHost .CodeMirror')
assert.match(await p.evaluate(()=>codeEditor.getValue()),/\nsteps:\n/)
const renamed=await p.evaluate(()=>{
 const cm=codeEditor,lines=cm.getValue().split('\n'),at=lines.indexOf('    type: agent')
 const key=lines.slice(0,at).reverse().find(l=>/^  [a-z]/.test(l)).trim().slice(0,-1)
 cm.focus()
 if(lines[at+1].startsWith('    name: '))cm.replaceRange('    name: Renamed in code',{line:at+1,ch:0},{line:at+1,ch:lines[at+1].length},'+input')
 else cm.replaceRange('\n    name: Renamed in code',{line:at,ch:lines[at].length},undefined,'+input')
 return [...codeKeysMap].find(([,k])=>k===key)[0]
})
await p.waitForFunction(id=>graph.nodes.find(n=>n.id===id)?.name==='Renamed in code',renamed)
assert.match(await txt('#codeStatus'),/Applied/)
await p.evaluate(()=>{const cm=codeEditor,line=cm.getValue().split('\n').findIndex(l=>l==='    type: agent');cm.replaceRange('    type: agnet',{line,ch:0},{line,ch:15},'+input')})
await p.waitForFunction(()=>/has type “agnet”/.test(document.querySelector('#codeStatus').textContent))
assert.ok(await p.isVisible('#codeHost .codeErrorLine'))
await p.evaluate(()=>{codeEditor.undo();codeEditor.getInputField().blur()})
await p.waitForFunction(()=>!document.querySelector('#codeStatus').classList.contains('error'))
await p.evaluate(id=>{node(id).name='Renamed on canvas';save()},renamed)
await p.waitForFunction(()=>codeEditor.getValue().includes('    name: Renamed on canvas'))
await c('#codeClose');assert.ok(await p.locator('#codePane').isHidden())
// Code in Function steps gets the editor; the textarea still receives every edit, within its length limit.
assert.ok(await p.evaluate(async()=>{
 const area=document.createElement('textarea');area.maxLength=20;area.value='print(1)'
 let seen='';area.oninput=()=>seen=area.value;document.body.append(area)
 codeArea(area,'Python');await new Promise(r=>setTimeout(r,300))
 const box=area.nextSibling,cm=box.CodeMirror
 cm.replaceRange('\nprint(2)',{line:0,ch:8});cm.replaceRange('x'.repeat(50),{line:1,ch:8})
 const ok=box.classList.contains('inlineCode')&&seen==='print(1)\nprint(2)'&&cm.getOption('mode')==='python'
 box.remove();area.remove();return ok
}))
console.log('menus OK')
// The logo and File → My projects open the project list.
await c('main .brand:visible');await p.waitForSelector('#modal[open] #projectList');await c('#modal .close')
await menu('File','My projects');await p.waitForSelector('#modal[open] #projectList');await c('#modal .close')
for(let i=0;i<4;i++){await menu('File','Templates');await c('[data-ready="'+i+'"]');if(i===0)await c('#confirm');await p.waitForSelector('.node.agent')
 // Ready-to-use templates open with the chat and the sample question filled in.
 assert.ok((await p.inputValue('#query')).length>5)
 // The autonomous general assistant and data analyst can take attached files.
 if(i===0||i===3)assert.ok(await p.isVisible('#attachData'))
 if(await p.isVisible('#panel .close'))await c('#panel .close')}
console.log('ready templates OK')
// Studio's built-in examples open from the Library, reached from Templates.
const openBuiltin=async id=>{await menu('File','Templates');await c('#libraryTemplates');await c('[data-entry="'+id+'"]');await c('#libraryMain')}
for(let i=0;i<6;i++){await openBuiltin('builtin:kit:'+i)
 // The research desk (0) opens as a full-screen chat that covers its agents until Edit workflow.
 await p.waitForSelector(i===0?'#query':'.node.agent');// Deploy opens in the run panel; the research desk has its own Deploy button.
 if(i===0)await c('#deskDeploy');else{await c('#run');await c('.panelTabs button:has-text("Deploy")')}
 await p.waitForSelector('#deploySetup');await c('#panel .close')
 if(i===0){await c('#run');await c('#editDesk');await p.waitForSelector('.node.agent')}}
console.log('business OK',errors)
// The catalog's templates open from the Library, reached from Templates.
const openTemplates=async()=>{await menu('File','Templates');await c('#libraryTemplates');await p.waitForSelector('[data-entry^="catalog:"]')}
await openTemplates();const everyday=await p.locator('[data-entry^="catalog:"]').count()
assert.ok(everyday>=9)
for(let i=0;i<everyday;i++){
 if(i)await openTemplates()
 await p.locator('[data-entry^="catalog:"]').nth(i).click()
 await p.waitForSelector('#libraryMain');await c('#libraryMain')
 await p.waitForSelector('.node.agent')
 if(await p.isVisible('#panel .close'))await c('#panel .close')
}
console.log('everyday agents OK',everyday,errors)
// A catalog tool and skill go on the canvas from the Library and connect to the selected agent; they then count as installed.
{
 await p.locator('.node.agent').first().click()
 const before=await p.locator('.node').count()
 await c('#libraryLink');await c('[data-kind="tool"]');await p.waitForSelector('[data-entry^="catalog:"]')
 await p.locator('[data-entry="catalog:studio.text-statistics"]').click()
 await c('#libraryMain')
 await p.waitForFunction(n=>document.querySelectorAll('.node').length>n,before)
 await c('#libraryLink');await c('[data-kind="skill"]');await p.waitForSelector('[data-entry^="catalog:"]')
 assert.ok(await p.isVisible('[data-entry="catalog:studio.text-statistics"]')===false)
 await p.locator('[data-entry="catalog:studio.plain-language"]').click()
 await c('#libraryMain');await p.waitForFunction(n=>document.querySelectorAll('.node').length>n+1,before)
 await c('#libraryLink');await c('[data-kind="tool"]');await p.waitForSelector('[data-entry="catalog:studio.text-statistics"] .catalogState')
 await c('[data-kind="mine"]');await p.waitForSelector('[data-entry^="block:"]')
 // Remove takes both out of My tools and My blocks again.
 for(const [kind,id] of [['tool','text-statistics'],['skill','plain-language']]){
  await c('[data-kind="'+kind+'"]');await p.locator('[data-entry="catalog:studio.'+id+'"]').click();await c('#libraryRemove')
  await p.waitForSelector('#libraryList [data-entry="catalog:studio.'+id+'"]')
 }
 await c('[data-kind="mine"]');await p.waitForSelector('#libraryList :is(p,.enterpriseGrid)')
 assert.equal(await p.locator('#libraryList [data-entry]:has-text("Plain language"), #libraryList [data-entry]:has-text("Text statistics")').count(),0)
 await c('#modal .close')
 // Import SKILL.md in the Skills dialog makes one skill block named from its front matter.
 await p.evaluate(()=>add('skill'));await p.waitForSelector('#browseSkills')
 await p.setInputFiles('#skillFile',{name:'SKILL.md',mimeType:'text/markdown',buffer:Buffer.from('---\nname: Short answers\ndescription: Keep replies brief.\n---\nAnswer in two sentences at most.\n')})
 await p.waitForSelector('.node:has-text("Short answers")')
 console.log('library OK',errors)
}
const starters=await p.evaluate(()=>builtinTemplates().filter(t=>t.id.startsWith('builtin:start:')).map(t=>t.id)),count=starters.length
assert.ok(count>=10)
for(const id of starters){
 await openBuiltin(id)
 if(await p.isVisible('#builder'))await c('#confirm')
 // Create and try sends the sample when the model is ready; stop that run before closing.
 await p.waitForTimeout(50);if(await p.evaluate(()=>busy)){await c('#send');await p.waitForFunction(()=>!busy)}
 await p.waitForSelector('.node.agent')
 if(await p.isVisible('#panel .close'))await c('#panel .close')
}
console.log('starter templates OK',count)
// A new agent starts on a model installed here; with none known, it asks for one.
await menu('File','Blank canvas');await p.evaluate(()=>{deviceAdvice={installed:'acme/tiny',models:['device:acme/tiny']}});await c('#startAgent')
assert.equal(await p.evaluate(()=>graph.nodes.find(n=>n.type==='agent').model),'device:acme/tiny')
await menu('File','Blank canvas');await p.evaluate(()=>{deviceAdvice=null;newestLive.clear();workspace.defaultModel=''});await c('#startAgent')
await c('#run');await c('#back:has-text("Set up model")')
await p.waitForSelector('#applyTo',{state:'attached'})
await c('#cancel');await c('#panel .close');await c('.node.agent')
await f('#detailRole','Customer success');await c('#openAdvanced');await c('#modal .close');await c('#setModel');await c('[data-mode="API"]')
assert.deepEqual(await p.locator('.segments button').allTextContents(),['No AI','Local models','API'])
assert.deepEqual(await p.locator('#apiProvider option').evaluateAll(options=>options.map(o=>o.value)),['Anthropic','Gemini','OpenAI','DeepSeek','OpenRouter','Custom'])
await p.selectOption('#apiProvider','Gemini')
assert.ok(await p.getByLabel('API key',{exact:true}).isVisible())
await p.selectOption('#apiProvider','OpenAI')
// A provider the agent was not on starts from its newest listed model (the live list, or the preset offline).
await p.waitForFunction(()=>!/Loading/.test(document.querySelector('#availability')?.textContent||''),null,{timeout:30000})
const newest=await p.locator('#modelPick option').first().getAttribute('value')
assert.ok(newest);assert.equal(await p.inputValue('#modelName'),newest)
const originalTarget=await p.inputValue('#applyTo')
await f('#key','draft-only')
for(const scope of ['', '*',originalTarget]){
 await p.selectOption('#applyTo',scope)
 assert.equal(await p.getAttribute('[data-mode="API"]','aria-pressed'),'true')
 assert.equal(await p.inputValue('#apiProvider'),'OpenAI')
 assert.equal(await p.inputValue('#key'),'draft-only')
 assert.equal(await p.inputValue('#modelName'),newest)
}
await f('#key','')
assert.equal(await p.inputValue('#modelPick'),newest);await c('#confirm')
await c('#setModel')
assert.equal(await p.inputValue('#apiProvider'),'OpenAI')
await c('[data-mode="Local"]')
assert.equal(await p.isVisible('#apiProvider'),false)
await c('[data-mode="API"]')
assert.equal(await p.inputValue('#apiProvider'),'OpenAI')
await c('#modal .close')
await f('[data-key="instructions"]','Use only verified sources.')
await c('#openAdvanced');await f('#modal [data-key="systemPrompt"]','Be concise.')
await f('#modal [data-key="temperature"]','0.3');assert.ok(await p.isHidden('#modal #namedFields'));await c('#modal #promptPreview')
assert.ok((await txt('#modal #promptText')).includes('Mandatory rules for every reply:\nBe concise.'))
await f('#modal [data-key="systemPrompt"]','Be brief.');await p.waitForSelector('#modal #promptText:has-text("Be brief.")');await c('#modal .close')
await c('[data-create="knowledge"]');await f('[data-key="value"]','Refunds within 30 days.');assert.ok(await p.isVisible('#addFiles'));assert.equal(await p.locator('#ocrLanguage').count(),0);await f('#searchTerms','refunds');await p.press('#searchTerms','Enter');await p.waitForSelector('#searchHits .searchHit',{timeout:30000});assert.equal(await p.locator('#saveBlock').count(),0);await c('.blockNext button:has-text("Back to agent")');await p.keyboard.press('Control+c');await p.keyboard.press('Control+v');assert.equal(await p.locator('.node.knowledge').count(),2)
await c('#undo');assert.equal(await p.locator('.node.knowledge').count(),1)
await f('#filter','Wikipedia');assert.ok(await p.isVisible('[data-type=tool]'));await f('#filter','')
await p.locator('.tab.current button').first().dblclick();await p.fill('.tab.current input','Support');await p.keyboard.press('Enter')
await c('.node.knowledge');await p.keyboard.press('Control+c');await c('#newTab');await c('#startAgent');await p.evaluate(()=>show(graph.nodes.find(n=>n.type==='agent').id));await p.keyboard.press('Control+v');assert.equal(await p.evaluate(()=>graph.edges.some(([a,b])=>graph.nodes.find(n=>n.id===a)?.type==='knowledge'&&graph.nodes.find(n=>n.id===b)?.type==='agent')),true)
await c('#run');await f('#query','Refunds');await c('#send')
await p.waitForFunction(()=>document.querySelector('#chat')?.innerText.includes('30 days'))
assert.ok(await p.isVisible('button[aria-label="Copy response"]'))
// Each run's activity sits in the chat, folded to a summary; steps open to show their details.
assert.match(await txt('.runActivity>summary'),/step/)
await c('.runActivity>summary');await c('.actStep>summary');await p.waitForSelector('.actStep .actBody pre')
console.log('advanced and local run OK')
await c('#panel .close')
await c('#run');await c('.panelTabs button:has-text("Deploy")');await p.waitForSelector('#releaseTitle')
// On this computer, schedules, triggers and chat apps are set in Deployments; Deploy has them for server packages.
assert.equal(await p.isVisible('#runWays'),false);assert.equal(await p.locator('#panel .readiness').count(),0)
await c('#fresh')
// Automations for a server package: add a schedule, an email trigger and Telegram from one menu, saved with the project.
const addAuto=async(where,title)=>{await c(where+' [data-add]');await c('#popup button:text-is("'+title+'")')}
await addAuto('#runWays','Schedule')
await f('#runWays .autoRow [data-k="message"]','Brief me');await p.selectOption('#runWays .autoRow [data-k="every"]','week')
await p.selectOption('#runWays .autoRow [data-k="day"]','5');await c('#runWays .autoRow [data-save]')
assert.match(await txt('#runWays .scheduleStatus'),/Saved/)
assert.deepEqual(await p.evaluate(()=>graph.schedules),[{name:'Schedule 1',every:'week',message:'Brief me',at:'08:00',day:5}])
assert.match(await txt('#runWays .autoRow summary'),/Every Friday at 08:00/)
await addAuto('#runWays','New email')
await p.selectOption('#runWays .autoRow[open] [data-k="service"]','imap')
assert.ok(await p.locator('#runWays').evaluate(b=>/WATCH_NEW_EMAIL_IMAP/.test(b.textContent)))
await p.selectOption('#runWays .autoRow[open] [data-k="service"]','google');await f('#runWays .autoRow[open] [data-k="words"]','invoice')
await c('#runWays .autoRow[open] [data-save]')
assert.match(await txt('#runWays .scheduleStatus'),/Saved|approve/)
if(/Saved/.test(await txt('#runWays .scheduleStatus')))assert.deepEqual(await p.evaluate(()=>graph.triggers.map(t=>[t.name,t.kind,t.service,t.words])),[['New email','email','google','invoice']])
await addAuto('#runWays','Telegram')
await f('#runWays .autoRow[open] [data-k="users"]','123, @alice');await c('#runWays .autoRow[open] [data-save]')
assert.match(await txt('#runWays .scheduleStatus'),/Saved/)
assert.deepEqual(await p.evaluate(()=>graph.channels),[{kind:'telegram',users:['123','@alice']}])
// Remove each again: open it, then Remove.
while(await p.locator('#runWays .autoRow').count()){await c('#runWays .autoRow summary');await c('#runWays .autoRow[open] [data-remove]')}
assert.deepEqual(await p.evaluate(()=>[graph.schedules,graph.triggers,graph.channels]),[undefined,undefined,undefined])
await p.setViewportSize({width:1080,height:640})
assert.ok(await p.locator('#deployAction').evaluate(b=>b.getBoundingClientRect().bottom<innerHeight))
await p.setViewportSize({width:1440,height:900})
assert.equal(await p.locator('#includes').count(),0);assert.match(await txt('#runWays'),/Nothing starts this agent/)
await c('.panelTabs button:text-is("Test cases")');await runTests();await p.waitForSelector('#testResults details')
await c('#configureTests');await f('[aria-label="Test input"]','Refunds');await p.selectOption('[aria-label="Check type"]','Contains');await f('[aria-label="Expected output"]','30 days')
await c('#modal .close');await runTests();assert.match(await txt('#testStatus'),/1 passed/)
await c('.panelTabs button:has-text("Deploy")')
await c('#existing');await f('#deployUrl','http://invalid.example');await c('#deployAction');assert.match(await txt('#deployStatus'),/HTTPS/)
await c('#fresh')
const packageEvent=p.waitForEvent('download');await c('#deployAction');assert.match((await packageEvent).suggestedFilename(),/-server.zip$/)
// Publishing on this computer finishes cleanly: the link shows, the checklist goes and no error is left behind.
await c('#thisComputer');await p.waitForSelector('#releaseTitle');await c('#deployAction')
await p.waitForSelector('#destination h3:has-text("is live")');assert.equal((await txt('#deployStatus')).trim(),'');assert.equal(await p.locator('#panel .readiness').count(),0)
// The published agent's chat page answers, with the run's steps folded above the answer.
{
 const chat=await browser.newPage();chat.on('pageerror',e=>errors.push('chat page: '+e.message))
 await chat.goto(new URL(await p.locator('#panel a[href*="/apps/"]').first().getAttribute('href'),p.url()).href)
 await chat.waitForFunction(()=>document.querySelector('#version:not([hidden])'))
 await chat.fill('#entry','Refunds');await chat.keyboard.press('Enter')
 await chat.waitForSelector('.turn.bot .md',{timeout:30000})
 assert.match(await chat.innerText('.turn.bot .md'),/30 days/)
 // One agent that only answered shows just the answer; the step list is for runs that did something along the way.
 assert.equal(await chat.locator('.acts').count(),0)
 assert.equal(await chat.isVisible('#decline'),false)
 // The chat is kept in this browser: after a reload it is listed in the sidebar and opens again.
 await chat.reload();await chat.click('#recents .open:has-text("Refunds")')
 await chat.waitForSelector('.turn.bot .md');assert.match(await chat.innerText('.turn.user'),/Refunds/)
 await chat.close()
}
// Local deployments: the published agent's details, with sharing turned on and off again.
// They open as the Deployments tab of Test & deploy, where a live agent can also be deleted in one step.
await c('#manageReleases');await p.waitForSelector('#panel .dmDetail')
assert.equal(await p.getAttribute('#panel .panelTabs button:has-text("Deployments")','aria-pressed'),'true')
assert.match(await txt('#panel .dmHead'),/Live/)
assert.ok(await p.isVisible('#panel [data-op="delete"]'))
await c('#panel [data-op="share"]');await c('#panel [data-op="share"]');await p.waitForSelector('#panel [data-op="unshare"]')
assert.equal(await p.locator('#panel .dmFeature.on').count(),1)
await c('#panel [data-op="unshare"]');await c('#panel [data-op="unshare"]');await p.waitForSelector('#panel [data-op="share"]')
// Schedules of a published agent: add one, it runs at once; remove it again. Server-only chat apps are not offered.
await addAuto('#panel .dmRunWays','Schedule');await f('#panel .autoRow [data-k="message"]','Brief me')
await c('#panel .autoRow [data-save]');await p.waitForFunction(()=>/Saved/.test(document.querySelector('#panel .dmRunWays .scheduleStatus').textContent))
assert.match(await txt('#panel .autoRow summary'),/next/)
await c('#panel .autoRow summary');await c('#panel .autoRow[open] [data-remove]');await p.waitForFunction(()=>/Removed/.test(document.querySelector('#panel .dmRunWays .scheduleStatus').textContent))
// The webhook is one of them; WhatsApp and Teams need a server, so they are not offered here.
await c('#panel .dmRunWays [data-add]');assert.deepEqual(await p.locator('#popup button').allTextContents(),['Schedule','New file in a folder','New email','Telegram','Slack','Webhook'])
await c('#popup button:text-is("Webhook")');await p.waitForSelector('#panel .hookAddress')
await c('#panel .autoRow[open] [data-remove]');await c('#panel .autoRow[open] [data-remove]');await p.waitForSelector('#panel .hookAddress',{state:'detached'})
assert.ok(await p.locator('#panel .scroll').evaluate(m=>m.scrollWidth<=m.clientWidth))
await c('#panel .close')
await c('main .brand:visible')
const backup=p.waitForEvent('download');await c('#exportAll');assert.equal((await backup).suggestedFilename(),'Studio-backup.zip')
await c('#modal .close')
// The backup opens again: projects that are still here are left alone, a changed or deleted one comes back.
const backupZip={name:'Studio-backup.zip',mimeType:'application/zip',buffer:require('node:fs').readFileSync(await (await backup).path())}
const projectNames=()=>p.evaluate(()=>[...workspace.projects,...workspace.closed].filter(g=>!g.placeholder).map(g=>g.name))
const beforeRestore=await projectNames()
// Every project Studio saves can be opened again, whatever steps it has.
assert.deepEqual(await p.evaluate(()=>[...workspace.projects,...workspace.closed,{name:'Action',nodes:[make('action',0,0)],edges:[]}].filter(g=>!g.placeholder).flatMap(g=>{try{checkProjectShape(JSON.parse(JSON.stringify(g)));return []}catch(e){return [g.name+': '+e.message]}})),[])
assert.match(await p.evaluate(()=>{try{checkProjectShape({name:'x',nodes:[{...make('action',0,0),confirm:'no'}],edges:[]})}catch(e){return e.message}}),/confirm must be true or false/)
await p.setInputFiles('#importFile',backupZip);await p.waitForSelector('#projectList');await c('#modal .close')
assert.deepEqual(await projectNames(),beforeRestore)
await p.evaluate(()=>{graph.nodes[0].name='Changed after the backup';save()})
await p.setInputFiles('#importFile',backupZip);await p.waitForSelector('#projectList');await c('#modal .close')
assert.equal((await projectNames()).length,beforeRestore.length+1)
assert.equal(await p.evaluate(()=>graph.nodes[0].name),'Changed after the backup')
await p.setInputFiles('#importFile',{name:'other.zip',mimeType:'application/zip',buffer:Buffer.from('not a zip')});await p.waitForSelector('#modal:has-text("This ZIP file is damaged.")');await c('#modal .close')
// Help → Report a problem opens a GitHub issue with the version filled in, and nothing from the project.
await p.evaluate(()=>{window.opened=[];window.open=url=>{window.opened.push(url)}})
await menu('Help','Report a problem');await p.waitForFunction(()=>window.opened.length===1)
const issue=decodeURIComponent(await p.evaluate(()=>window.opened[0]))
assert.match(issue,/issues\/new\?body=\*\*What happened\?/);assert.ok(issue.includes('Studio '+require('../package.json').version+' · '));assert.ok(!issue.includes('Changed after the backup'))
await menu('Help','Studio guide');assert.match(await p.evaluate(()=>window.opened[1]),/docs\/Studio-guide\.md$/)
await p.setInputFiles('#importFile',require('node:path').resolve('examples/Studio-Guide.json'))
await p.waitForSelector('.tab.current:has-text("Studio Guide")')
await menu('File','Blank canvas');await c('[data-type=function]');await f('#recipeName','Normalize');await p.selectOption('.opRow select','Uppercase');await f('#recipeInput','sample');assert.equal(await p.inputValue('#recipeOutput'),'SAMPLE');await c('#confirm')
await c('#run');await f('#query','flow');await c('#send');await p.waitForFunction(()=>document.querySelector('#chat').innerText.includes('FLOW'));await c('#panel .close')
console.log('test settings, deployment checks, imports, exports and functions OK')
if(await p.isVisible('#inspect'))await c('#inspect')
for(const w of [1440,1024,800,390]){
 await p.setViewportSize({width:w,height:800})
 const issues=await p.evaluate(()=>[...document.querySelectorAll('header button,.bar button,#panel button,#settings button')].filter(e=>e.offsetWidth&&(e.getBoundingClientRect().right>innerWidth+1||e.getBoundingClientRect().left<0||(!e.title&&!e.innerText&&!e.ariaLabel))).map(e=>e.id||e.outerHTML.slice(0,35)))
 assert.deepEqual(issues,[],String(w)+' layout '+issues.join(','))
}
await p.setViewportSize({width:1280,height:800})
// These workflow tests simulate generation. Simulate the corresponding installed model too,
// so an empty device inventory does not route Send to the setup dialog (covered by first-run).
await p.route('**/device',route=>{
 const request=route.request()
 if(request.method()!=='POST'||request.postDataJSON()?.action!=='status')return route.fallback()
 return route.fulfill({json:{models:[{id:'Qwen/Qwen3.5-9B',installed:true}]}})
})
await p.evaluate(()=>{workspace.defaultModel='device:Qwen/Qwen3.5-9B';deviceAdvice={installed:'Qwen/Qwen3.5-9B',models:[workspace.defaultModel]}})
await menu('File','Create an agent')
await c('#confirm')
assert.equal(await p.evaluate(()=>document.activeElement.id),'goal')
await f('#goal','Prepare a team announcement')
await p.route('**/generate',route=>route.fulfill({status:503,json:{error:'No connection'}}),{times:1})
await c('#confirm')
await c('#quickFallback')
assert.ok(await p.isVisible('#modal[open]'))
await c('#modal .close')
let designs=0
await p.route('**/generate',route=>{
 const req=route.request().postDataJSON()
 assert.ok(!req.input.includes('Private reference content'))
 const revision=++designs===2
 const step={name:'Reviewer',role:'Editor',instructions:revision?'Check dates.':'Summarize.',resources:revision?[]:['Calculator'],index:1}
 const plan={name:'Design check',mode:'single',agents:[step],approval:false,tests:[{input:'Check the date',expected:'Reports a date'}]}
 return route.fulfill({json:{answer:JSON.stringify(plan)}})
})
await menu('File','Create an agent')
await f('#goal','Review notices')
await p.setInputFiles('#designFile',{name:'Guide.txt',mimeType:'text/plain',buffer:Buffer.from('Private reference content')})
await c('#confirm')
await p.waitForSelector('#designPreview')
await p.locator('label.designTag',{hasText:'Calculator'}).locator('input').uncheck()
await c('#confirm')
const original=await p.evaluate(()=>JSON.stringify(graph))
assert.match(original,/Private reference content/)
assert.doesNotMatch(original,/Calculator/)
await c('#improveDesign')
await f('#goal','Check dates')
await c('#confirm')
await p.waitForSelector('#designPreview')
await c('#confirm')
await p.waitForSelector('#harness')
assert.equal(await p.locator('#compareModel').count(),0)
assert.equal(await p.evaluate(()=>JSON.stringify(workspace.projects.find(p=>p.id===graph.revisedFrom))),original)
assert.equal(designs,2)
await c('#modal .close')
await menu('File','Blank canvas')
await c('[data-type=tool]');await c('#apiWizard')
const specDoc={openapi:'3.1.0',servers:[{url:'https://example.com'}],paths:{'/products/{code}':{get:{summary:'Catalog',parameters:[{name:'code',in:'path',schema:{type:'string'}}]}}}}
specDoc.paths['/categories']={get:{summary:'Categories'}}
await p.setInputFiles('#apiSpec',{name:'catalog.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(specDoc))})
await p.waitForSelector('#apiPreview')
assert.match(await txt('#apiPreview'),/products\/\{\{code\}\}/)
await f('#apiDescription','Look up a product')
await p.selectOption('#apiOp','1')
assert.notEqual(await p.inputValue('#apiDescription'),'Look up a product')
await p.selectOption('#apiOp','0')
assert.equal(await p.inputValue('#apiDescription'),'Look up a product')
await p.uncheck('#placeApi');await c('#confirm')
await menu('File','Templates');await p.locator('[data-ready]',{hasText:'General assistant'}).first().click()
await p.selectOption('#accessPreset','files')
for(const id of ['useShell','useComputer','useBrowser','useWeb','delegateTasks'])assert.equal(await p.isChecked('#'+id),false)
await c('#confirm')
assert.match(await p.inputValue('#query'),/squares/)
assert.deepEqual(await p.evaluate(()=>[servicesFor(graph),graph.nodes.find(n=>n.type==='agent').extensions.web,graph.testCases[0].input===graph.sample]),[[],false,true])
await menu('File','Templates');await p.locator('[data-ready]',{hasText:'General assistant'}).first().click()
await p.selectOption('#accessPreset','files')
await p.check('#useWeb')
assert.equal(await p.inputValue('#accessPreset'),'custom')
await p.selectOption('#accessPreset','standard')
// New autonomous agents start with commands on (each one still asks for approval) and delegation on.
assert.equal(await p.isChecked('#useShell'),true)
assert.ok(await p.isVisible('#specialistLimit'));await p.uncheck('#delegateTasks');assert.ok(await p.isHidden('#specialistLimit'));await p.check('#delegateTasks')
// Working autonomously, the assistant starts without tool blocks and finds tools itself.
assert.ok(await p.locator('#toolChoices').isHidden())
await p.uncheck('#startAutonomous');assert.ok(await p.locator('#toolChoices').isVisible());await p.check('#startAutonomous')
await c('#confirm')
assert.deepEqual(await p.evaluate(()=>graph.nodes.map(n=>n.type).sort()),['agent','input','memory','output'])
console.log('OpenAPI to general assistant OK')

// The general assistant works autonomously by default. A scripted agent stream shows its steps, a download and a skill offer.
assert.equal(await p.evaluate(()=>graph.nodes.find(n=>n.type==='agent').toolMode),'Autonomous')
// Approvals and the autonomous capabilities sit with Work autonomously in the panel.
await p.evaluate(()=>show(graph.nodes.find(n=>n.type==='agent').id))
assert.ok(await p.isVisible('#settings .autonomyBox #approvalMode'))
await c('#editExtensions');await f('#autonomySteps','12');await p.uncheck('#useCode')
await p.selectOption('#wheelMode','list');await f('#allowedWheels','humanize==4.12.3')
// The window saves as you go: no Save button, and an invalid value says why without being saved.
assert.equal(await p.locator('#modal #confirm').count(),0)
await f('#autonomySteps','0');assert.match(await txt('#extensionIssue'),/whole number of steps/);await f('#autonomySteps','12');await c('#modal .close')
assert.deepEqual(await p.evaluate(()=>{const a=graph.nodes.find(n=>n.type==='agent');return [a.autonomySteps,a.code,a.extensions.packages]}),['12',false,'humanize==4.12.3'])
await c('#editExtensions');await f('#autonomySteps','40');await p.check('#useCode');await c('#modal .close')
// Videos: tick them on the Chat output, choose Veo and pin a model, then untick them again.
await p.evaluate(()=>show(graph.nodes.find(n=>n.type==='output').id))
await p.check('#settings [data-return="videos"]');await p.selectOption('#settings [data-film]','Gemini')
await p.fill('#settings [data-film-model]','veo-3.1-generate-preview');await p.press('#settings [data-film-model]','Tab')
assert.deepEqual(await p.evaluate(()=>{const o=graph.nodes.find(n=>n.type==='output');return [o.returns.includes('videos'),o.film,o.filmModel]}),[true,'Gemini','veo-3.1-generate-preview'])
await p.uncheck('#settings [data-return="videos"]')
assert.ok(!(await p.locator('#settings [data-film]').count()))
await p.route('**/agent',async route=>{
 const r=route.request().postDataJSON()
 if(r.action)return route.fulfill({json:{code:true,supported:true}})
 assert.ok(Array.isArray(r.blocks)&&r.blocks.some(b=>b.plugin?.name==='Catalog'),'connected tools travel with the task')
 assert.equal(r.extensions.specialists,3)
 assert.equal(r.extensions.packages,'humanize==4.12.3')
 if(r.task==='Batch check'){
   assert.equal(r.toolLimit,1)
   assert.match(r.instructions,/Follow the test rules/)
 }
 const lines=[{event:{type:'model'}},{event:{type:'plan',steps:[{title:'Make the file',status:'in_progress'}]}},{event:{type:'tool',name:'run_python',input:{code:'import csv\nprint(1)'}}},
   {event:{type:'result',name:'run_python',error:false,text:'Finished'}},
   ...(r.task==='Make a CSV of squares'?[{event:{type:'tool',name:'call_tool',input:{name:'Calculator',input:{expression:'2*3'}}}},{event:{type:'result',name:'call_tool',error:false,text:'6'}}]:[]),
   {event:{type:'file',file:{name:'out/squares.csv',url:'/agent-files/'+'a'.repeat(32)+'/out/squares.csv'}}},
   {done:true,answer:'Made the file.',files:[{name:'out/squares.csv',size:20,description:'Squares',url:'/agent-files/'+'a'.repeat(32)+'/out/squares.csv'}],proposals:[{name:'Squares table',description:'Make a squares CSV',instructions:'# Squares\nUse csv.'}],plan:[],turns:3}]
 if(r.task==='Make a CSV of squares')await new Promise(resolve=>setTimeout(resolve,1500))
 return route.fulfill({contentType:'application/x-ndjson',body:lines.map(l=>JSON.stringify(l)).join('\n')+'\n'})
})
await f('#query','Make a CSV of squares');await c('#send')
// A general assistant can use keyless search without a separate setup interruption.
await p.waitForSelector('#modal[open]')
assert.equal(await p.locator('#serviceAsk').count(),0)
await p.waitForFunction(()=>document.querySelector('#modal[open]')?.textContent.includes('works autonomously'));await c('#confirm')
// While it runs, the canvas stays open for panning and zooming; editing waits.
await p.waitForFunction(()=>document.body.classList.contains('running')&&!document.querySelector('#canvas').inert&&document.querySelector('header').inert)
const before=await p.evaluate(()=>view.z);await p.mouse.move(700,400);await p.mouse.wheel(0,-300)
assert.ok(await p.evaluate(z=>view.z>z,before),'zooming works during a run')
await p.waitForSelector('#chat a.download')
assert.equal(await p.getAttribute('#chat .sharedFile[download]','href'),'/agent-files/'+'a'.repeat(32)+'/out/squares.csv')
// The code it ran appears on the canvas, outside the saved workflow.
assert.match(await txt('#activityNodes .liveNode:has-text("Python code")'),/Python code.*1 run/s)
// What it may use but did not use this run stays on the canvas, faded.
assert.match(await txt('#activityNodes .liveNode.idle'),/Web search.*Available/s)
await p.evaluate(()=>fit());await c('#activityNodes .liveNode:has-text("Python code")');assert.match(await txt('#activityDetail'),/Done.*import csv/s)
await c('#activityDetail .close')
// A Studio tool the assistant used can be kept as a connected block.
await c('#activityNodes .liveNode:has-text("Calculator")');await c('#keepTool')
assert.ok(await p.evaluate(()=>{const a=graph.nodes.find(n=>n.type==='agent');return attached(a.id).some(t=>t.type==='tool'&&t.value==='Calculator')}))
assert.ok(!(await p.evaluate(()=>JSON.stringify(graph))).includes('liveNode'))
assert.match(await txt('#chat a.download'),/out\/squares\.csv/)
assert.equal(await p.getAttribute('#chat a.download','href'),'/agent-files/'+'a'.repeat(32)+'/out/squares.csv')
await c('#taskBoard .proposal button');await p.waitForSelector('#skillGuide')
assert.equal(await p.inputValue('#skillGuide'),'# Squares\nUse csv.')
await c('#confirm')
assert.ok(await p.evaluate(()=>workspace.blocks.some(b=>b.name==='Squares table'&&b.value==='Markdown instructions'&&b.guide.includes('Use csv'))))
await p.evaluate(()=>{
 const a=graph.nodes.find(n=>n.type==='agent')
 a.systemPrompt='Follow the test rules.'
 graph.budget={tools:1}
 graph.testCases=[{input:'Batch check',match:'Contains',expected:'Made the file.'}]
})
await c('#run');await c('.panelTabs button:text-is("Test cases")');await runTests()
assert.match(await txt('#testStatus'),/1 passed/)
assert.match(await txt('#testResults'),/1 model call · 1 tool call/)
assert.equal(await p.locator('#agreeTests').count(),0)
await c('#panel .close')
// Explicit Web research still offers optional setup and remembers the decision.
await p.evaluate(()=>{void askForServices({nodes:[{type:'tool',value:'Web research'}]})})
await p.waitForSelector('#serviceAsk');assert.match(await txt('#modal'),/Tavily.*rate limited/s)
await c('#confirm');assert.match(await txt('#serviceIssue'),/Continue without/)
await c('#cancel')
assert.ok(await p.evaluate(()=>workspace.withoutKeys.includes('Tavily')))
await p.evaluate(()=>connections(null,'services'))
assert.match(await txt('#serviceList'),/Tavily.*you chose to go without/s)
await c('#serviceList .ask');assert.ok(await p.evaluate(()=>!workspace.withoutKeys.includes('Tavily')))
await c('#modal .close')
await p.unroute('**/agent')
console.log('Autonomous assistant: steps, download, skill and service keys OK')

await p.unroute('**/generate')
await p.route('**/generate',route=>{
 const r=route.request().postDataJSON()
 const history=r.history.map(t=>t[1]).join(' ')
 return route.fulfill({json:{answer:r.input.includes('Juniper')||history.includes('Juniper')?'Juniper':'Missing'}})
})
await p.evaluate(()=>{
 const model='device:Qwen/Qwen3.5-9B'
 const i=make('input',0,0),m=make('agent',240,0,{name:'Lead',behavior:'Supervisor',allFirst:true,model,rounds:'1'}),w=make('agent',520,0,{name:'Specialist',instructions:'Use the previous team context when it is relevant. Return the project codename only.',model}),o=make('output',800,0)
 newProject({name:'Team',nodes:[i,m,w,o],edges:[[i.id,m.id],[m.id,w.id],[w.id,o.id]]})
 show(m.id)
})
await c('#openAdvanced');await p.check('#modal [data-block="teamMemory"]');await c('#rememberTeam');await c('#modal .close')
await c('#run')
async function ask(q){
await f('#query',q);await c('#send');await p.waitForFunction(()=>!busy,null,{timeout:50000});console.log(await txt('#chat'))
}
await ask('The project codename is Juniper.')
await p.waitForTimeout(1000)
await p.reload()
await c('#run');await ask('What was the project codename?')
assert.match(await txt('#chat'),/Juniper/i)

await p.evaluate(()=>show(graph.nodes.find(n=>n.behavior==='Supervisor').id))
await c('#openAdvanced');await c('#rememberTeam');await c('#modal .close')
assert.equal(await p.evaluate(()=>localStorage.getItem(teamKey(graph,graph.nodes.find(n=>n.behavior==='Supervisor')))),null)
console.log('Team history saved, restored and forgotten')
// With two agents in a row, the Test panel can run either one alone or the whole workflow.
await p.evaluate(()=>{newProject({name:'Two agents',nodes:[make('input',0,0),make('agent',260,0,{name:'Writer'}),make('agent',520,0,{name:'Editor'}),make('output',780,0)],edges:[]});const [i,a,b,o]=graph.nodes;graph.edges=[[i.id,a.id],[a.id,b.id],[b.id,o.id]];draw();run()})
await p.waitForSelector('#testScope')
assert.deepEqual(await p.locator('#testScope option').allTextContents(),['Whole workflow','Writer only','Editor only'])
await p.selectOption('#testScope',{label:'Editor only'})
assert.match(await txt('#panel .heading'),/Test agent/)
assert.equal(await p.inputValue('#testScope'),await p.evaluate(()=>graph.nodes[2].id))
await p.selectOption('#testScope','');assert.match(await txt('#panel .heading'),/Test workflow/)
console.log('Test one agent or the whole workflow')
// Appearance: Dark recolours Studio, Light restores the original colours, System follows the device (light here).
const surface=()=>p.evaluate(()=>[document.documentElement.classList.contains('dark'),getComputedStyle(document.body).backgroundColor,getComputedStyle(document.querySelector('#side')).backgroundColor])
const light=await surface()
assert.equal(light[0],false)
await p.evaluate(()=>appearanceSettings())
await c('#modal [data-theme="dark"]')
const dark=await surface()
assert.equal(dark[0],true)
assert.notDeepEqual(dark.slice(1),light.slice(1))
const lum=s=>{const [r,g,b]=s.match(/[\d.]+/g).map(Number);return (r+g+b)/3}
assert.ok(lum(dark[2])<90,'dark sidebar: '+dark[2])
await c('#modal [data-theme="light"]')
assert.deepEqual(await surface(),light)
await c('#modal [data-theme=""]')
assert.deepEqual(await surface(),light)
assert.equal(await p.evaluate(()=>localStorage.getItem('studio.theme')),null)
await c('#modal .close')
console.log('Appearance switches between dark and light')
// In another language a sentence with a link in it is translated as one, and names people typed keep their words.
{
 const zh=await browser.newPage({locale:'zh-CN'});zh.on('pageerror',e=>errors.push('zh page: '+e.message))
 await zh.goto(p.url());await zh.waitForFunction(()=>studioLanguage.code==='zh'&&typeof graph==='object')
 const shown=await zh.evaluate(async()=>{
   const box=document.createElement('p');box.innerHTML='Follow <a href="#">SETUP.md</a> to start Node or Docker and connect your HTTPS address.'
   document.body.append(box);newProject({name:'Museum notes',nodes:[{...make('agent',0,0),name:'Museum guide'}],edges:[]})
   await new Promise(r=>setTimeout(r,300))
   const out={text:box.textContent,link:box.querySelector('a')?.textContent,name:document.querySelector('.nodeTop [data-edit=name]').textContent,want:studioLanguage.translate.entry('Follow {} to start Node or Docker and connect your HTTPS address.')};box.remove();return out})
 assert.equal(shown.text,shown.want.replace('{}','SETUP.md'));assert.equal(shown.link,'SETUP.md');assert.equal(shown.name,'Museum guide')
 // A draft reads in Chinese; approved unchanged it goes on as written, and a message to send shows as it goes out.
 const draft=(action,edit)=>zh.evaluate(async([action,edit])=>{
   const done=reviewDraft({prompt:'Check it',draft:'2 for review · 1 matched',...(action?{action}:{})},new AbortController().signal),box=document.getElementById('draft'),shown=box.value
   if(edit)box.value=edit
   document.getElementById('confirm').click()
   return {shown,sent:(await done).text}
 },[action,edit])
 assert.deepEqual(await draft(),{shown:'2 项待审核 · 1 项相符',sent:'2 for review · 1 matched'})
 assert.equal((await draft('','改过的')).sent,'改过的')
 assert.equal((await draft('Email')).shown,'2 for review · 1 matched')
 await zh.close()
 console.log('Whole sentences are translated and typed names are kept')
}
if(errors.length)console.log("PAGE ERRORS",JSON.stringify(errors))
assert.deepEqual(errors,[])
 console.log('All Studio browser checks passed.')
 }finally{await browser.close()}
}
checkStudio().catch(e=>{console.error(e);process.exitCode=1})
