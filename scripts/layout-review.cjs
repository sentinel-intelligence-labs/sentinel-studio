const assert=require('node:assert/strict')
const {chromium}=require('playwright')
async function run(){
 const browser=await chromium.launch({channel:'chrome'})
 const issues=[]
 try{
 for(const [width,height,scale,theme] of [[1440,900,1,'light'],[1092,614,1.25,'dark'],[910,512,1.5,'light'],[768,600,1.25,'dark']]){
  const context=await browser.newContext({viewport:{width,height},deviceScaleFactor:scale,colorScheme:theme})
  const p=await context.newPage()
  p.setDefaultTimeout(7500)
  p.on('pageerror',e=>issues.push([width,e.message]))
  await p.route('**/device',r=>r.fulfill({json:{supported:false,models:[]}}))
  const c=s=>p.click(s)
  async function audit(name,scope,buttons){
   await p.waitForSelector(scope)
   await p.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))))
   const errors=await p.evaluate(({scope,buttons})=>{
     const root=document.querySelector(scope),errors=[]
     if(!root)return ['Missing '+scope]
     if(root.scrollWidth>root.clientWidth+3)errors.push('Horizontal overflow '+scope+' '+(root.scrollWidth-root.clientWidth))
     for(const selector of buttons){
       const el=document.querySelector(selector)
       if(!el){errors.push('Missing '+selector);continue}
       const r=el.getBoundingClientRect()
       if(!r.width||!r.height||!el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)))errors.push('Unreachable '+selector)
     }
     return errors
   },{scope,buttons})
   if(errors.length){issues.push([width,name,...errors]);if(process.env.STUDIO_SHOTS)await p.screenshot({path:'review-'+width+'-'+name+'.png'})}
  }
  await p.goto('http://127.0.0.1:'+process.env.PORT+'/#desktop')
  await p.waitForSelector('#startAgent:visible,.node.agent:visible')
  if(!await p.isVisible('#startAgent')){await c('#menus button:has-text("File")');await c('#popup button:has-text("Blank canvas")')}
  assert.equal(await p.evaluate(()=>document.documentElement.classList.contains('dark')),theme==='dark')
  await audit('start','header',['#startAgent','#startTask','#startTemplate','#run'])
  await c('#startTask')
  await audit('task','#modal',['#modal .close','#goal','#confirm'])
  await c('#modal .close')
  await c('#startTemplate')
  await audit('templates','#modal',['#modal .close','#startNotes'])
  await c('#modal .close')
  await c('#startAgent')
  await audit('agent','#settings',['#setModel','#run','#menus button'])
  await c('#setModel')
  await c('[data-mode="API"]')
  await p.locator('#modal').evaluate(m=>m.scrollTop=m.scrollHeight)
  await audit('model','#modal',['#modal .close','#cancel','#confirm'])
  await c('#modal .close')
  await c('#run')
  await audit('blocked','#panel',['#panel .close','#back'])
  await c('#back:has-text("Set up model")')
  await c('#cancel')
  await c('#panel .close')
  await c('.node.agent')
  await c('#settings [data-create=tool]')
  await c('[data-tool]:has-text("Calculator")')
  await c('#run')
  await audit('chat','#panel',['#panel .close','#query','#send'])
  await c('.panelTabs button:text-is("Test cases")')
  await audit('tests','#panel',['#panel .close','#addHere'])
  await c('.panelTabs button:text-is("Deploy")')
  await audit('deploy','#panel',['#panel .close','#fresh'])
  await context.close()
 }
 assert.deepEqual(issues,[])
 console.log('Nine screens across four viewport, scale and theme combinations passed')
 }finally{await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1})
