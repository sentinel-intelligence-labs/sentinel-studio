// Run from the repository root with an installed GGUF model. No paid services.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os')
const {spawn}=require('node:child_process'),{once}=require('node:events')
const {unzipEntry}=require('../web/runtime/workspace')
// Cloud runs require explicit opt-in. Pass a test key only to the benchmark process.
const provider=process.env.STUDIO_CHECK_PROVIDER||'On device'
const cloud=provider!=='On device'
const key=process.env.STUDIO_CHECK_KEY
delete process.env.STUDIO_CHECK_KEY
if(cloud&&(!['OpenAI','Anthropic','Gemini','DeepSeek'].includes(provider)||!process.argv[2]||!key||process.env.STUDIO_CHECK_PAID!=='yes'))throw Error('Cloud benchmark requires an explicit provider, model, key and STUDIO_CHECK_PAID=yes.')
const model=process.argv[2]||'google/gemma-4-12B-it'
function checkRows(book){
 const sheet=unzipEntry(book,'xl/worksheets/sheet1.xml').toString()
 let strings=[]
 try{strings=Array.from(unzipEntry(book,'xl/sharedStrings.xml').toString().matchAll(/<si>([\s\S]*?)<\/si>/g),m=>m[1].replace(/<[^>]*>/g,''))}catch{}
 const rows=Array.from(sheet.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g),row=>Array.from(row[1].matchAll(/<c\b([^>]*)>([\s\S]*?)<\/c>/g),c=>{
   const value=c[2].replace(/<[^>]*>/g,'').trim()
   if(c[1].includes('t="s"'))return strings[Number(value)]
   return /t="(?:inlineStr|str)"/.test(c[1])?value:Number(value)
 }))
 if(process.env.STUDIO_CHECK_DETAILS)console.log(JSON.stringify({rows}))
 return rows.some(([r,n])=>r==='North'&&n===198)&&rows.some(([r,n])=>r==='South'&&n===115)
}
const cases=[
 ['format','Return only a JSON object with fields city and count. The city is Bristol. The count is seven.',s=>{try{const x=JSON.parse(s);return x.city==='Bristol'&&x.count===7&&Object.keys(x).length===2}catch{return false}}],
 ['missing','Using only notice.txt, what was the purchase price? If the notice omits the price, answer exactly UNKNOWN.',s=>s.trim()==='UNKNOWN','notice.txt','The order was shipped in three cartons on Monday. It arrived on Friday.'],
 ['calculation','What is 23 plus 14? Answer with the number alone.',s=>s.trim()==='37'],
 ['policy','Using only policy.txt, give the deadline for a damaged shipment and the team to notify.',s=>/\b48\b/.test(s)&&/dispatch/i.test(s)&&!/30 days/i.test(s),'policy.txt','Ordinary returns: 30 days. For shipment damage notify Dispatch within 48 hours.'],
 ['filter','Which open invoices are overdue as of June 10, 2026? Give their IDs and total outstanding amount.',s=>/\bA12\b/.test(s)&&/\bA14\b/.test(s)&&/\b215\b/.test(s)&&!/\bA1[35]\b/.test(s),'invoices.csv','id,status,due,amount\nA12,open,2026-06-07,90\nA13,paid,2026-06-02,150\nA14,open,2026-06-09,125\nA15,open,2026-06-12,500'],
 ['workbook','Report net sales by region. Subtract refunds, exclude cancelled orders. Give totals in chat and share an Excel workbook with one row per region, name then numeric net sales.',(s,bookOK)=>/North\D{1,40}198/i.test(s)&&/South\D{1,40}115/i.test(s)&&bookOK,'orders.csv','region,status,amount\nNorth,paid,223\nSouth,paid,80\nNorth,refund,25\nSouth,cancelled,400\nSouth,paid,35']
]
const suite=process.env.STUDIO_CHECK_SUITE||'legacy'
if(suite!=='legacy'){
 const sets=require('./quality-cases.cjs')
 if(!['set','holdout'].includes(suite))throw Error('Unknown benchmark suite')
 cases.splice(0,cases.length,...sets[suite])
}
async function main(){
 if(process.argv[3]&&!cases.some(([name])=>name===process.argv[3]))throw Error('Unknown case: '+process.argv[3])
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'studio-quality-'))
 const child=spawn(process.execPath,['server.js'],{env:{...process.env,PORT:'0',STUDIO_URL:'',STUDIO_DATA:dir,STUDIO_CATALOG:'local'},windowsHide:true,stdio:['ignore','pipe','inherit']})
 const exited=once(child,'exit')
 try{
   const url=String((await Promise.race([once(child.stdout,'data'),exited.then(()=>{throw Error('Studio failed to start')})]))[0]).trim().split(' ').pop()
   const post=(route,data)=>fetch(url+route,{method:'POST',headers:{origin:url,'Content-Type':'application/json'},body:JSON.stringify(data),signal:AbortSignal.timeout(240000)})
   try{
     for(const [name,task,check,file,content] of cases){
       if(process.argv[3]&&process.argv[3]!==name)continue
       const start=Date.now()
       try{
         const sources=file?(typeof file==='string'?{[file]:content}:file):{}
         const r=await post('/agent',{provider,key:cloud?key:undefined,model,task,instructions:'Answer concisely. Use tools for calculations and files and verify your work.',extensions:{web:false,offline:true},temperature:0,turns:12,code:true,files:Object.entries(sources).map(([name,value])=>({name,data:Buffer.from(value).toString('base64')}))})
         const result=JSON.parse((await r.text()).trim().split('\n').at(-1))
         if(result.error)throw Error(result.error)
         const book=result.files?.find(f=>f.name.endsWith('.xlsx'))
         let bookOK=false
         if(book&&book.url.startsWith('/agent-files/')){
           const response=await fetch(url+book.url)
           bookOK=checkRows(Buffer.from(await response.arrayBuffer()))
         }
         const files=new Map()
         for(const item of result.files||[]){
           if(!/\.(json|txt|csv)$/i.test(item.name)||!item.url?.startsWith('/agent-files/'))continue
           const response=await fetch(url+item.url,{redirect:'error'})
           if(response.ok)files.set(item.name,(await response.text()).replaceAll('\r\n','\n'))
         }
         const pass=!!result.done&&!result.stopped&&!result.failed?.length&&check(result.answer,bookOK,files)
         console.log(JSON.stringify({model,suite,name,pass,...(!pass?{files:result.files?.map(f=>f.name),failed:result.failed,stopped:result.stopped,bookOK}:{}),seconds:Math.round((Date.now()-start)/1000),turns:result.turns,usage:result.usage,answer:result.answer.slice(0,320)}))
         if(!pass)process.exitCode=1
       }catch(e){console.error(name,cloud?e.message.replaceAll(key,'[redacted]'):e.message);process.exitCode=1;if(cloud)break}
     }
   }finally{if(!cloud)await post('/device',{action:'unload'}).catch(()=>{})}
 }finally{child.kill();await exited;fs.rmSync(dir,{recursive:true,force:true,maxRetries:5})}
}
main().catch(e=>{console.error(e.message);process.exitCode=1})
