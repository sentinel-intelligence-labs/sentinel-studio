// Checks Studio's agents against the newest Claude and Gemini models with real keys: plain answers, JSON fields,
// tool use, cited answers from a knowledge block (and declining without evidence), routing and a longer reply.
// It makes paid API calls (about 20 short requests per provider), so it asks for --yes before it sends any.
//   ANTHROPIC_API_KEY=… GEMINI_API_KEY=… node scripts/cloud-check.cjs --yes
//   node scripts/cloud-check.cjs --models claude:claude-sonnet-5-5,gemini:gemini-3-pro --yes   (choose the models)
//   node scripts/cloud-check.cjs --dry   (check the test projects without calling any model)
// Keys come from the environment only. The newest model is the first one the provider lists, as Models in Studio picks it.
const {createAgent,deploymentSpec}=require('../web/runtime/agent-server')
const args=process.argv.slice(2),flag=name=>args.includes(name)
const chosen=(args[args.indexOf('--models')+1]||'').split(',').filter(x=>args.includes('--models')&&x)

// Newest models from the providers' own lists, filtered as Studio's model list filters them.
async function newest(provider){
 if(provider==='Anthropic'){
   const r=await fetch('https://api.anthropic.com/v1/models?limit=100',{headers:{'x-api-key':process.env.ANTHROPIC_API_KEY,'anthropic-version':'2026-10-21'}})
   if(!r.ok)throw Error('Claude model list: HTTP '+r.status)
   return 'claude:'+(await r.json()).data[0].id
 }
 const r=await fetch('https://generativelanguage.googleapis.com/v1beta/openai/models',{headers:{Authorization:'Bearer '+process.env.GEMINI_API_KEY}})
 if(!r.ok)throw Error('Gemini model list: HTTP '+r.status)
 const version=id=>Number(id.match(/(\d+(?:\.\d+)?)/)?.[1]||0)
 const ids=(await r.json()).data.map(m=>String(m.id).replace(/^models\//,'')).filter(id=>/^gemini/.test(id)&&!/embedding|image|tts|audio|live/.test(id))
 // Release dates from the public model catalog come first, as in Studio's model list; names carry the version otherwise.
 const catalog=require('../backend/model-catalog')
 let known=[]
 try{known=catalog.released(await catalog.load(),'Gemini')}catch{}
 return 'gemini:'+catalog.order([...new Set(ids.sort((a,b)=>version(b)-version(a)))],known)[0]
}

const input={id:'in',type:'input',name:'Question',value:'Message'},output={id:'out',type:'output',name:'Answer',value:'Answer'}
const agent=(model,extra={})=>({id:'a',type:'agent',name:'Assistant',role:'Helpful assistant',instructions:'Answer briefly.',model,...extra})
const line=(...ids)=>ids.slice(1).map((id,i)=>[ids[i],id])
const handbook='# Leave\n\nEmployees receive 25 days of paid annual leave.\n\n# Parking\n\nThe garage costs 5 euros per day.'
// Each case: a project, the message, and what the answer must show.
const cases=model=>[
 ['answers plainly',{nodes:[input,agent(model),output],edges:line('in','a','out')},'Reply with the number only: what is 17 times 23?',a=>/\b391\b/.test(a)],
 ['returns JSON fields',{nodes:[input,agent(model,{output:'JSON',schema:'city (text): the capital city\npopulation (number): its population in millions, roughly'}),output],edges:line('in','a','out')},'What is the capital of France?',
   a=>{try{const j=JSON.parse(a);return /paris/i.test(j.city)&&typeof j.population==='number'}catch{return false}}],
 ['uses a tool',{nodes:[input,agent(model,{instructions:'Use the calculator for arithmetic.'}),{id:'t',type:'tool',name:'Calculator',value:'Calculator'},output],edges:[...line('in','a','out'),['t','a']]},
   'What is 123456 times 789? Give the exact number.',a=>/97,?406,?784/.test(a)],
 ['cites its knowledge',{nodes:[input,agent(model,{requireEvidence:true}),{id:'k',type:'knowledge',name:'Handbook',value:handbook},output],edges:[...line('in','a','out'),['k','a']]},
   'How many days of paid leave do I get?',a=>/\b25\b/.test(a)],
 ['declines without evidence',{nodes:[input,agent(model,{requireEvidence:true}),{id:'k',type:'knowledge',name:'Handbook',value:handbook},output],edges:[...line('in','a','out'),['k','a']]},
   'Who won the football World Cup in 1998?',a=>!/france/i.test(a)],
 ['routes by topic',{nodes:[input,{id:'d',type:'decision',name:'Route',model,rules:[{target:'b',topic:'billing, invoices and payments'},{target:'s',topic:'technical problems and errors'}]},
   agent(model,{id:'b',name:'Billing',instructions:'Start your reply with BILLING.'}),agent(model,{id:'s',name:'Support',instructions:'Start your reply with SUPPORT.'}),output],
   edges:[['in','d'],['d','b'],['d','s'],['b','out'],['s','out']]},'My last invoice was charged twice.',a=>/^\W*BILLING/i.test(a)],
 ['writes a longer reply',{nodes:[input,agent(model,{instructions:'Follow the request exactly.'}),output],edges:line('in','a','out')},'Count from 1 to 60, separated by spaces.',a=>/^\D*1 2 3\b/.test(a)&&/\b59 60\b/.test(a)]
]

async function main(){
 let models=chosen
 if(!models.length&&!flag('--dry')){
   if(process.env.ANTHROPIC_API_KEY)models.push(await newest('Anthropic'))
   if(process.env.GEMINI_API_KEY)models.push(await newest('Gemini'))
 }
 if(flag('--dry')){
   for(const [name,project] of cases('claude:dry-run'))deploymentSpec({name,...project})
   return console.log(cases('x').length+' test projects are valid. With keys and --yes, each model gets '+cases('x').length+' chats (a few short requests each).')
 }
 if(!models.length)throw Error('Set ANTHROPIC_API_KEY or GEMINI_API_KEY, or name models with --models.')
 console.log('Models: '+models.join(', ')+'. Each gets '+cases('x').length+' chats, about 20 short requests in all.')
 if(!flag('--yes'))return console.log('These are paid API calls. Run again with --yes to send them.')
 let failed=0
 for(const model of models){
   for(const [name,project,message,ok] of cases(model)){
     const started=Date.now()
     try{
       const reply=await createAgent({name,...project},process.env).chat(message,{signal:AbortSignal.timeout(180000)})
       const answer=String(reply.answer||'')
       const pass=ok(answer)
       if(!pass)failed++
       console.log((pass?'✔':'✖')+' '+model+' · '+name+' · '+((Date.now()-started)/1000).toFixed(1)+' s'+(pass?'':' · '+JSON.stringify(answer.slice(0,200))))
     }catch(e){failed++;console.log('✖ '+model+' · '+name+' · '+e.message+(e.status?' (HTTP '+e.status+')':''))}
   }
 }
 console.log(failed?failed+' checks failed.':'All checks passed.')
 process.exitCode=failed?1:0
}
main().catch(e=>{console.error(e.message);process.exitCode=1})
