// Runs a ready-to-use Studio template through the editor, as a user would, on each benchmark question.
// Starts its own Studio server with a temporary data folder. DeepSeek V4 Pro, keyless web search.
//   DEEPSEEK_KEY=... node benchmarks/templates/studio-run.cjs "Deep research" questions.json studio
//   DEEPSEEK_KEY=... node benchmarks/templates/studio-run.cjs "Wiki article" topics.json wiki
//   DEEPSEEK_KEY=... node benchmarks/templates/studio-run.cjs "Data analyst" data_questions.json data
// Entries are questions, or {question, files} with files attached from the data folder (DATA_DIR, default ./data).
// Writes <prefix>-<n>.json next to this script. ONLY=2,3 runs some questions.
// MODEL=device:google/gemma-4-12B-it runs the template on that model instead (no key needed for on-device models).
const {spawn}=require('node:child_process'),{once}=require('node:events'),fs=require('fs'),path=require('path'),os=require('os')
const repo=path.join(__dirname,'..','..'),[template='Deep research',file='questions.json',prefix='studio']=process.argv.slice(2)
const {chromium}=require(path.join(repo,'node_modules','playwright'))
const questions=JSON.parse(fs.readFileSync(path.join(__dirname,file),'utf8'))
const only=process.env.ONLY?process.env.ONLY.split(',').map(Number):questions.map((_,i)=>i+1)
;(async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'studio-bench-'))
 const server=spawn(process.execPath,['server.js'],{cwd:repo,env:{...process.env,STUDIO_DATA:dir,STUDIO_URL:'',PORT:'0'},windowsHide:true,stdio:['ignore','pipe','inherit']})
 const [line]=await once(server.stdout,'data'),port=new URL(String(line).trim().split(' ').pop()).port
 const browser=await chromium.launch({channel:'chrome'})
 try{
   const p=await browser.newPage({viewport:{width:1440,height:900}})
   p.setDefaultTimeout(10000)
   await p.goto('http://127.0.0.1:'+port+'/')
   if(process.env.MODEL)await p.evaluate(m=>{workspace.defaultModel=m},process.env.MODEL)
   else{
     await p.click('[data-setup=API]');await p.selectOption('#apiProvider','DeepSeek');await p.fill('#key',process.env.DEEPSEEK_KEY)
     if(await p.$('#rememberKey'))await p.uncheck('#rememberKey')
     await p.click('#confirm');await p.waitForTimeout(800)
   }
   for(const i of only){
     const item=questions[i-1],q=typeof item==='string'?item:item.question
     await p.evaluate(()=>templates());await p.locator('[data-ready]',{hasText:template}).first().click()
     // General assistant opens its set-up dialog. Benchmarks keep one agent without specialists, commands or browser, as in
     // the baseline; ALL=1 turns all three on.
     if(template==='General assistant'){await p.waitForSelector('#capabilities');if(!process.env.ALL){await p.uncheck('#delegateTasks');await p.uncheck('#useShell');await p.uncheck('#useBrowser')}else{await p.check('#delegateTasks');await p.check('#useShell');await p.check('#useBrowser')}await p.click('#confirm')}
     await p.waitForSelector('.node.agent')
     if(item.files)await p.setInputFiles('#dataInput',item.files.map(f=>path.join(process.env.DATA_DIR||path.join(__dirname,'data'),f)))
     await p.fill('#query',q);await p.click('#send')
     const t0=Date.now();let totals='';const asked=[];let approvals=0
     for(let k=0;k<900;k++){
       await p.waitForTimeout(2000)
       // Skip the optional Tavily key, allow online requests and approve the Deep research plan unchanged.
       if(await p.$('#modal[open]'))await p.click(await p.$('#serviceAsk')?'#modal[open] #cancel':'#modal[open] #confirm')
       // Nobody watches a benchmark: the agent's questions get "decide yourself", and steps it asks to run are allowed. Both are counted.
       const ask=await p.$('#chat form.askOwn input')
       if(ask){asked.push(await p.evaluate(e=>e.closest('.actQuestion').querySelector('b').textContent,ask));await ask.fill('Nobody can answer now. Decide yourself and continue.');await ask.press('Enter')}
       const allow=await p.$('#chat [data-approve][data-allow]')
       if(allow){approvals++;await allow.click()}
       totals=await p.evaluate(()=>[...document.querySelectorAll('.totals')].at(-1)?.textContent||'').catch(()=>totals)||totals
       if(k>2&&!await p.evaluate(()=>busy))break
     }
     const seconds=Math.round((Date.now()-t0)/1000)
     // The final totals, kept with the folded steps after the run.
     totals=await p.evaluate(()=>[...document.querySelectorAll('#chat .runActivity summary')].at(-1)?.textContent||'').catch(()=>totals)||totals
     // Each step the run showed, to see where the time went.
     const steps=await p.evaluate(()=>[...([...document.querySelectorAll('#chat .runActivity')].at(-1)?.querySelectorAll('.actList > *')||[])].map(r=>r.querySelector('summary,.codeHead,b')?.textContent.trim().replace(/\s+/g,' ').slice(0,120)).filter(Boolean)).catch(()=>[])
     const report=await p.evaluate(()=>messages.filter(m=>m[0]==='msg').at(-1)?.[1]||'')
     // What the run showed besides its answer: a plan checklist and a list of changed files.
     const shown=await p.evaluate(()=>({plan:document.querySelector('#chat .actPlan')?.textContent.slice(0,300)||'',changes:document.querySelectorAll('#chat .changeFile').length}))
     const chart=/^Download · .+ → \S+\.(png|svg|jpe?g)$/m.test(report)
     // Keep the charts: the run's workspace goes with the temporary data folder.
     for(const [n,link] of [...report.matchAll(/^Download · .+ → (\S+\.(?:png|svg|jpe?g))$/gm)].map((m,k)=>[k,m[1]])){
       const r=await p.request.get('http://127.0.0.1:'+port+link);fs.mkdirSync(path.join(__dirname,prefix+'-charts'),{recursive:true})
       fs.writeFileSync(path.join(__dirname,prefix+'-charts','q'+i+(n?'-'+n:'')+path.extname(link)),await r.body())
     }
     // Keep every other file the agent shared, such as an Excel workbook.
     const files=[]
     for(const [,link] of report.matchAll(/^Download · .+ → (\S+)$/gm)){
       if(/\.(png|svg|jpe?g)$/.test(link))continue
       const r=await p.request.get('http://127.0.0.1:'+port+link),to=path.join(__dirname,prefix+'-files','q'+i+'-'+path.basename(decodeURIComponent(link)))
       fs.mkdirSync(path.dirname(to),{recursive:true});fs.writeFileSync(to,await r.body());files.push(path.relative(__dirname,to))
     }
     fs.writeFileSync(path.join(__dirname,prefix+'-'+i+'.json'),JSON.stringify({tool:'Sentinel Studio · '+template+(process.env.MODEL?' · '+process.env.MODEL:''),question:q,seconds,totals,report,chart,files,asked,approvals,...shown,steps},null,1))
     console.log(prefix+' '+i,seconds+'s',report.split(/\s+/).length+' words',totals)
   }
 }finally{await browser.close();server.kill();await once(server,'exit');fs.rmSync(dir,{recursive:true,force:true,maxRetries:5})}
})().catch(e=>{console.error(e);process.exitCode=1})
