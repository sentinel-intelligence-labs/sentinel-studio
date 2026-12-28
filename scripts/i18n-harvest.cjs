// Lists Studio texts that web/i18n/en.json does not have yet, so they can be added and translated.
//   npm install, then: node scripts/i18n-harvest.cjs        list them
//                      node scripts/i18n-harvest.cjs --unused  also list texts in en.json nothing shows any more
//                      node scripts/i18n-harvest.cjs --add  also add them to en.json, then run node scripts/i18n.cjs update
// It starts Studio with an empty data folder, opens its main screens in Chrome and collects every text, placeholder,
// title and label it draws, and the messages in the code. A sentence with a link, code or bold words in it is listed as
// one text with {} for each of them. Review what --add wrote: replace names and numbers with {} ("Close Sales tab" → "Close {} tab")
// and remove texts that are examples rather than Studio's own words.
const {spawn}=require('node:child_process'),{once}=require('node:events')
const fs=require('node:fs'),os=require('node:os'),path=require('node:path')
const {textTranslator}=require('../web/runtime/i18n'),{missing}=require('./i18n.cjs')
const enFile=path.join(__dirname,'..','web','i18n','en.json')

async function walk(url){
 const {chromium}=require('playwright')
 const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'chrome'})
 const page=await browser.newPage({viewport:{width:1440,height:900},locale:'en-US'})
 page.on('dialog',d=>d.dismiss())
 const found=new Set()
 const grab=async()=>{for(const s of await page.evaluate(()=>{
   const out=[],skip=el=>!el||el.closest('script,style,svg,textarea,[translate="no"],pre,code,iframe')
   // As translatePage reads them: an element that mixes text with these is one sentence.
   const inline='a,b,strong,em,code,kbd',whole=new Set()
   for(const el of new Set([...document.body.querySelectorAll(inline)].map(n=>n.parentElement))){
     const kids=[...el.childNodes].filter(n=>n.nodeType===1&&n.localName!=='br'||n.nodeType===3&&n.nodeValue.trim()),inside=kids.filter(n=>n.nodeType===1)
     if(skip(el)||inside.length===kids.length||!inside.every(n=>n.matches(inline)))continue
     const t=kids.map(n=>n.nodeType===1?'{}':n.nodeValue).join('').replace(/\s+/g,' ').trim()
     if(/[A-Za-z]{2}/.test(t.replaceAll('{}',''))){out.push(t);whole.add(el)}
   }
   const w=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT)
   for(let n;n=w.nextNode();){const t=n.nodeValue.replace(/\s+/g,' ').trim();if(/[A-Za-z]{2}/.test(t)&&!skip(n.parentElement)&&!whole.has(n.parentElement))out.push(t)}
   for(const el of document.querySelectorAll('[placeholder],[title],[aria-label]'))for(const a of ['placeholder','title','aria-label']){const t=el.getAttribute(a)?.trim();if(t&&/[A-Za-z]{2}/.test(t)&&!skip(el))out.push(t)}
   return out}))found.add(s)}
 const step=async(fn,arg)=>{try{await page.evaluate(fn,arg);await page.waitForTimeout(400);await grab()}catch(e){console.error('Skipped a screen: '+e.message.split('\n')[0])}}
 await page.goto(url);await page.waitForTimeout(1500);await grab()
 await step(()=>myProjects());await step(()=>describeBuild());await step(()=>{document.querySelectorAll('dialog[open]').forEach(d=>d.close());templates()})
 await step(()=>{document.querySelectorAll('dialog[open]').forEach(d=>d.close());connections();document.querySelectorAll('#connectionHub details').forEach(d=>d.open=true)})
 await step(()=>{document.querySelectorAll('dialog[open]').forEach(d=>d.close());newProject({name:'All blocks',nodes:Object.keys(types).filter(t=>t!=='note').map((t,i)=>make(t,(i%5)*260,Math.floor(i/5)*200)),edges:[]})})
 for(const id of await page.evaluate(()=>graph.nodes.map(n=>n.id)))await step(i=>show(i,true),id)
 for(const a of await page.evaluate(()=>actions))await step(a=>{const n=graph.nodes.find(n=>n.type==='tool');n.value=a;show(n.id,true)},a)
 await step(()=>{const o=graph.nodes.find(n=>n.type==='output');o.speak='OpenAI';o.returns=['text','files','images'];o.draw='OpenAI';show(o.id,true)})
 await step(()=>{const a=graph.nodes.find(n=>n.type==='agent');a.toolMode='Autonomous';show(a.id,true)})
 await step(()=>{const i=graph.nodes.find(n=>n.type==='input');i.accepts=['images','pdf','files','audio'];show(i.id,true)})
 const menus=await page.evaluate(()=>document.querySelectorAll('#menus button').length)
 for(let i=0;i<menus;i++){await page.evaluate(i=>document.querySelectorAll('#menus button')[i].click(),i);await page.waitForTimeout(250);await grab();await page.keyboard.press('Escape')}
 for(const open of [()=>languageSettings(),()=>designChatPage(),()=>modelLibrary(),()=>security(),()=>openHarness(),()=>tips(),()=>guide()])
   await step(f=>{document.querySelectorAll('dialog[open]').forEach(d=>d.close());(0,eval)('('+f+')')()},open.toString())
 await step(()=>{document.querySelectorAll('dialog[open]').forEach(d=>d.close());document.getElementById('run').click()})
 const tabs=await page.evaluate(()=>document.querySelectorAll('#panel .panelTabs button').length)
 for(let i=0;i<tabs;i++)await step(i=>{document.querySelectorAll('#panel .panelTabs button')[i].click();setTimeout(()=>document.querySelectorAll('#panel details').forEach(d=>d.open=true),200)},i)
 await browser.close()
 return found
}
async function main(){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'studio-i18n-'))
 // An empty releases folder, so Studio does not copy local deployments from an older data folder.
 fs.mkdirSync(path.join(dir,'releases'))
 const server=spawn(process.execPath,['server.js'],{cwd:path.join(__dirname,'..'),env:{...process.env,STUDIO_DATA:dir,STUDIO_URL:'',STUDIO_NO_OPEN:'1',PORT:'0'},windowsHide:true,stdio:['ignore','pipe','inherit']})
 const stopped=once(server,'exit')
 try{
   const [line]=await Promise.race([once(server.stdout,'data'),stopped.then(()=>{throw Error('Studio failed to start')})])
   const found=new Set([...await walk(String(line).trim().split(' ').pop()),...missing().map(m=>m.text)])
   const english=JSON.parse(fs.readFileSync(enFile,'utf8')),known=textTranslator({...english.studio,...english.chat})
   if(process.argv.includes('--unused'))unused(english,found)
   const parts=s=>known.whole(s)!=null?[]:s.includes(' · ')?s.split(' · '):[s]
   const fresh=[...new Set([...found].flatMap(parts))].filter(s=>/[A-Za-z]{2}/.test(s)&&known(s)==null).sort()
   if(!fresh.length)return console.log('en.json has every text Studio showed.')
   console.log(fresh.length+' texts are not in en.json:\n'+fresh.join('\n'))
   if(process.argv.includes('--add')){
     for(const s of fresh)english.studio[s]=s
     fs.writeFileSync(enFile,JSON.stringify(english,null,1)+'\n')
     console.log('Added them to en.json. Review them, then run node scripts/i18n.cjs update.')
   }
 }finally{
   server.kill();await stopped
   fs.rmSync(dir,{recursive:true,force:true,maxRetries:5})
 }
}
// --unused lists Studio texts in en.json that no screen showed and no web file contains, so they can be reviewed and
// removed. Texts with {} are left out: they are filled in at run time.
function unused(english,found){
 const code=[],walkDir=d=>{for(const f of fs.readdirSync(d,{withFileTypes:true})){const p=path.join(d,f.name);if(f.isDirectory()){if(!['i18n','vendor'].includes(f.name))walkDir(p)}else if(/\.(js|html)$/.test(f.name))code.push(fs.readFileSync(p,'utf8'))}}
 walkDir(path.join(__dirname,'..','web'))
 const all=code.join('\n'),shown=[...found].join('\n')
 const list=Object.keys(english.studio).filter(k=>!k.includes('{}')&&!all.includes(k)&&!all.includes(k.replace(/'/g,"\\'"))&&!shown.includes(k)).sort()
 console.log(list.length?list.length+' texts in en.json were not shown and are not in the code:\n'+list.join('\n')+'\n':'Every text in en.json is shown or in the code.\n')
}
main().catch(e=>{console.error(e);process.exitCode=1})
