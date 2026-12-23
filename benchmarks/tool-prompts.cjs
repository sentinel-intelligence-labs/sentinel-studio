// Live check: runs real agents over everyday phrasings against Open-Meteo, Wikipedia and Google News.
// It needs internet access. The on-device runs also need the Qwen 3.5 2B model installed in Studio.
// usage: node benchmarks/tool-prompts.cjs [suites=weather,web,news,calc,date,currency,table] [modes=none,device,device-auto] [results.jsonl]
//   none: no AI model (word rules)   device: Qwen on this computer   device-auto: Qwen choosing tools itself
const path=require('node:path'),fs=require('node:fs')
const [suiteArg='weather,web,news,calc,date,currency,table',modeArg='none',out]=process.argv.slice(2)
const createWorkflow=require('../web/runtime/engine.js')
const remote=require('../web/runtime/remote.js')
const prompts=require('./tool-prompts.json')
const model='device:Qwen/Qwen3.5-2B'
const realFetch=global.fetch
let trace
global.fetch=async(url,init)=>{
 const u=new URL(String(url)),r=await realFetch(url,init)
 if(u.hostname==='geocoding-api.open-meteo.com'){
   const body=await r.clone().json().catch(()=>({}))
   trace.geo.push({name:u.searchParams.get('name'),results:(body.results||[]).map(p=>({cc:p.country_code,lat:p.latitude,lon:p.longitude,name:p.name,admin1:p.admin1}))})
 }
 if(u.hostname==='api.open-meteo.com')trace.forecast.push({lat:+u.searchParams.get('latitude'),lon:+u.searchParams.get('longitude')})
 return r
}
const generate=require('./local-generate.cjs')
function graph(suite,mode){
 const tool={weather:'Weather',web:'Web research',news:'News search',calc:'Calculator',date:'Date and time',currency:'Currency',table:'Table'}[suite]
 const agent={id:'a',type:'agent',name:'Agent',instructions:'Answer the user using the connected tool.',model:mode==='none'?'Local search':model}
 if(mode==='device-auto')Object.assign(agent,{toolMode:'Automatic',calls:'2'})
 return {nodes:[{id:'i',type:'input',name:'Input'},agent,{id:'o',type:'output',name:'Output'},{id:'t',type:'tool',name:tool,value:tool,...(suite==='table'&&{table:prompts.tableData})}],edges:[['i','a'],['a','o'],['t','a']]}
}
// Weather passes when the forecast is for the expected country, or when it asks instead of guessing.
// Searches pass when a returned title matches the expected words. "clarify" expects no lookup; "any" expects no error.
function passed(suite,item){
 if(trace.error)return false
 if(suite==='weather'){
   const expected=item.cc.split('|')
   if(!trace.forecast.length)return expected.includes('clarify')
   const chosen=trace.forecast.map(f=>trace.geo.flatMap(g=>g.results).find(p=>Math.abs(p.lat-f.lat)<1e-3&&Math.abs(p.lon-f.lon)<1e-3))
   trace.chosen=chosen.map(p=>p&&[p.name,p.admin1,p.cc].filter(Boolean).join(', '))
   return chosen.some(p=>expected.includes(p?.cc))
 }
 // Calculator and date answers must contain the exact result; clarify expects a question back and no result.
 if(item.a==='any')return true
 if(item.a)return item.a==='clarify'?/\?/.test(trace.answer)&&!/=\s*-?\d|GMT[+-]/.test(trace.answer):new RegExp(item.a).test(trace.answer)
 if(item.k==='any')return true
 if(item.k==='clarify')return !trace.searches.length
 return trace.sources.some(s=>new RegExp(item.k,'i').test(s.title||''))
}
;(async()=>{
 const totals={}
 for(const suite of suiteArg.split(','))for(const mode of modeArg.split(','))for(const item of prompts[suite]){
   trace={geo:[],forecast:[],searches:[],sources:[]}
   const hooks={signal:AbortSignal.timeout(400000),generate,lookupStarted(){},
     search:async(q,signal,focus,options)=>{
       trace.searches.push(q)
       const r=focus==='News search'?await remote.newsSearch(q,signal):await remote.webResearch(q,undefined,signal,options)
       trace.sources.push(...(r.sources||[]));return r
     }}
   const started=Date.now()
   try{trace.answer=String((await createWorkflow(graph(suite,mode)).execute(item.q,new Map(),hooks).next()).value?.answer??'')}
   catch(e){trace.error=e.message}
   const row={suite,mode,q:item.q,pass:passed(suite,item),expect:item.cc||item.k||item.a,geo:trace.geo.map(g=>g.name),chosen:trace.chosen,searches:trace.searches,
     top:trace.sources.slice(0,3).map(s=>s.title),error:trace.error,answer:(trace.answer||'').slice(0,400),ms:Date.now()-started}
   if(out)fs.appendFileSync(out,JSON.stringify(row)+'\n')
   ;(totals[suite+' · '+mode]??=[0,0])[row.pass?0:1]++
   if(!row.pass)console.log('MISS',suite,mode,JSON.stringify(item.q),row.error||'',JSON.stringify(row.chosen||row.searches))
   await new Promise(r=>setTimeout(r,250))
 }
 for(const [k,[pass,miss]] of Object.entries(totals))console.log(k+': '+pass+'/'+(pass+miss))
 process.exit(0)
})().catch(e=>{console.error(e);process.exit(1)})
