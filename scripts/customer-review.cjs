// Optional end-to-end review with a fresh Chrome profile and a running desktop Studio.
const {chromium}=require('playwright')
const assert=require('node:assert/strict')

async function run(p){
 const errors=[]
 p.on('pageerror',e=>errors.push(e.message))
 p.setDefaultTimeout(6000)
 const c=s=>p.click(s),f=(s,t)=>p.fill(s,t),txt=s=>p.innerText(s)
 // Runs the tests in Test cases, allowing online services when Studio asks.
 const runTests=async()=>{await c('#runTests');await p.waitForSelector('#testStatus:not(:has-text("Starting")), #modal[open]');if(await p.locator('#modal[open]:has-text("Run tests online?")').count())await c('#confirm');await p.waitForFunction(()=>!document.querySelector('#runTests')?.textContent.includes('Stop'))}
 // Create and try sends the sample when the model is ready; these checks stop that run and go on.
 const stopAutoRun=async()=>{await p.waitForTimeout(100);if(await p.evaluate(()=>busy)){await c('#send');await p.waitForFunction(()=>!busy)}}
 const testSettings=async()=>{await c('#menus button:has-text("Settings")');await c('#popup button:has-text("Test settings")')}
 await p.goto('http://127.0.0.1:'+(process.env.PORT||4180))
await c('#startTask')
await c('[data-kit="1"]')
await c('#confirm')
await p.setInputFiles('#sourceFile',{name:'Returns.txt',mimeType:'text/plain',buffer:Buffer.from('Unopened products can be returned for 30 days with the receipt.\n\nShipping usually takes 3 days.')})
await f('#firstTest','How long do I have to return an item?')
await c('#confirm')
// Create and try sends the test message by itself: the notes search needs no model.
await p.waitForFunction(()=>!busy&&document.querySelector('#chat .msg:not(.user)'))
for(const q of ['Is a receipt required for refunds?','Do you offer a warranty?']){await f('#query',q)
await c('#send')
await p.waitForFunction(()=>document.querySelector('#send').textContent.includes('Send'))}

const answers=await txt('#chat')
assert.equal(answers.match(/30 days with the receipt/g)?.length,2)
assert.match(answers,/No matching passages/)
await c('#run');await c('.panelTabs button:text-is("Test cases")')
await runTests()
assert.match(await txt('#testStatus'),/1 passed .* 0 failed/)
await c('#panel .close')
await p.waitForSelector('#saved:has-text("Saved on this computer")').catch(async()=>{throw Error('Not saved: '+await txt('#saved')+' · '+await p.textContent('#saveWarning'))})
await p.reload()
await p.waitForSelector('#tabs:has-text("Knowledge guide")')
await testSettings()
assert.equal(await p.locator('.hCase select').first().inputValue(),'Source passage')
await p.locator('.hCase textarea').first().fill('Do you offer a warranty?')
await c('#modal .close')
await c('#run');await c('.panelTabs button:text-is("Test cases")');await runTests()
assert.match(await txt('#testStatus'),/1 failed/)
await c('#panel .close')
console.log('Document answers, abstention, reload and passage tests passed')
await c('#menus button:has-text("File")');await c('#popup button:has-text("Templates")')
await c('#libraryTemplates')
await c('[data-entry="builtin:start:Retail support"]');await c('#libraryMain')
await c('#confirm')
await stopAutoRun()
await testSettings()
const testCases=[['Can I get a refund?','30 days'],['When will my order ship?','3\u20135'],['Do you have parking?','Returns guide']]
for(const [i,[q,a]] of testCases.entries()){
 if(i)await c('#moreTests')
 const row=p.locator('.hCase').nth(i)
 await row.locator('textarea').first().fill(q)
await row.locator('textarea').last().fill(a)
}
await c('[data-pane=limits]')
await f('#capmodels','0')
await f('#captools','0')
await c('.hAdvanced summary')
await f('#capcontext','99')
await p.waitForSelector('#settingsStatus:has-text("context")')
await f('#capcontext','5000')
await p.selectOption('#capretries','1')
await f('#timeGoal','15')
await f('#callPrice','0.05')
await c('#modal .close')
await c('#run');await c('.panelTabs button:text-is("Test cases")');await runTests()
assert.match(await txt('#testStatus'),/3 passed/)
await c('#panel .close')
await testSettings()
await p.locator('.hCase textarea').last().fill('another expectation');
await c('#modal .close')
await c('#run');await c('.panelTabs button:text-is("Test cases")')
assert.equal(await p.locator('#testStatus').textContent(),'')
await runTests()
assert.match(await txt('#testStatus'),/2 passed .* 1 failed/)
await c('#panel .close')
await testSettings()
for(const [key,value] of Object.entries({capmodels:'0',captools:'0',capcontext:'5000',capretries:'1',timeGoal:'15',callPrice:'0.05'})){
 assert.equal(await p.inputValue('#'+key),value)
}
console.log('Limits, routing, review gates and test invalidation passed')

await c('#modal .close')
for(const goal of ['Commercial credit review','Trial referral readiness','Quality incident response','Three-way match','Monitor supplier delivery risks and prepare a weekly report']){
 await c('#menus button:has-text("File")');await c('#popup button:has-text("Create an agent")')
 await f('#goal',goal)
 // The ready-made kits are part of the Quick draft; a model on this computer would draft its own steps.
 await p.evaluate(()=>{const s=document.querySelector('#planWith');s.value='';s.onchange()})
 await c('#confirm')
 assert.equal(await p.locator('[data-specialist]').count(),3,goal)
 if(goal.includes('weekly'))assert.match(await txt('#builder'),/Scheduled runs/)
 await c('#confirm')
 await stopAutoRun()
 await c('#run');await c('.panelTabs button:text-is("Test cases")');await runTests()
 assert.match(await txt('#testStatus'),/2 passed/,goal)
 await c('#panel .close')
}
console.log('Business prompts and both sample cases passed across five workflows')
 assert.deepEqual(errors,[])
}

async function main(){
 const browser=await chromium.launch({channel:'chrome'})
 try{
   await run(await browser.newPage({viewport:{width:1440,height:900}}))
 }finally{await browser.close()}
}
main().catch(e=>{console.error(e.message.slice(0,400));process.exitCode=1})
