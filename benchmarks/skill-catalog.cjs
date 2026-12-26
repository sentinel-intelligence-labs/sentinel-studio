// Skill catalog (progressive disclosure) against sending every skill whole, on a model on this computer.
// Run: node benchmarks/skill-catalog.cjs [model id] [full|catalog|both]
// Each of 8 skills ends a reply that follows it with its own check line ("Skill: CODE"), so the score shows whether the
// answer followed the right skill, and only that one. Prints one JSON line per message and a summary per mode.
const createWorkflow=require('../web/runtime/engine')
const local=require('./local-generate.cjs')
const model='device:'+(process.argv[2]||'Qwen/Qwen3.5-9B')
const modes=process.argv[3]&&process.argv[3]!=='both'?[process.argv[3]]:['full','catalog']

// A skill of about 2,800 characters: steps, the check line, and notes in the same domain.
function skill(name,code,description,steps,notes){
 let guide='# '+name+'\n\nUse this skill when '+description.toLowerCase()+'.\n\n## Steps\n'+steps.map((s,i)=>(i+1)+'. '+s).join('\n')+
   '\n\n## Finish\nEnd every reply that uses this skill with this exact last line: Skill: '+code+'\n\n## Notes\n'
 for(let i=0;guide.length<2700;i++)guide+='- '+notes[i%notes.length]+(i>=notes.length?' (See step '+(1+i%steps.length)+'.)':'')+'\n'
 return {name,code,description,guide}
}
const skills=[
 skill('Invoice check','INV-7','Checking supplier invoices against purchase orders',
  ['List each invoice line with quantity, unit price and total.','Match each line to the purchase order by item code.','Flag quantity differences above 2 percent.','Flag unit prices that differ from the order.','Check that VAT is 20 percent of the net total.','Say whether the invoice can be paid, held or rejected.'],
  ['Credit notes reduce the open amount; treat them as negative lines.','Freight charges need a separate order line.','Currency must match the order currency.','Round totals to two decimals before comparing.','Duplicate invoice numbers from one supplier are always held.']),
 skill('House style','HS-2','Writing customer emails and announcements in the company voice',
  ['Use British spelling.','Keep sentences under 20 words.','Open with the main point, not a greeting line.','Use the customer\'s name once.','Avoid exclamation marks and jargon.','Close with one clear next step.'],
  ['Say "we" for the company and "you" for the reader.','Dates are written as 4 March 2026.','Prices include the currency symbol.','Never promise delivery dates the order system does not show.','Sign off with the team name, not a person.']),
 skill('Legal review','LEG-4','Reviewing contract clauses for liability, termination and indemnity risks',
  ['Quote the clause under review.','Name the risk in one sentence.','Flag unlimited liability or uncapped indemnities.','Check the notice period for termination.','Note governing law and jurisdiction.','Suggest a safer wording.'],
  ['Liability caps are usually 12 months of fees.','Mutual indemnities are preferred over one-sided ones.','Auto-renewal needs a reminder 60 days before the end.','Consequential loss exclusions must be explicit.','This is not legal advice; a lawyer signs off.']),
 skill('Bug triage','BUG-1','Triaging software bug reports and setting their priority',
  ['Restate the bug in one line.','List the steps to reproduce.','Say what was expected and what happened.','Set severity: blocker, major, minor or trivial.','Name the likely component.','Ask for missing logs or versions.'],
  ['Data loss is always a blocker.','Crashes on start are major at least.','Cosmetic issues are trivial.','Security issues go to the security queue, not the public tracker.','Duplicates link to the first report.']),
 skill('Recipe scaling','REC-9','Scaling cooking recipes up or down for a different number of servings',
  ['Find the original number of servings.','Compute the scaling factor.','Multiply every ingredient by the factor.','Convert awkward amounts to sensible kitchen units.','Adjust cooking time only for larger tins or trays.','List the scaled ingredients in a table.'],
  ['Eggs round to whole eggs.','Spices scale by 0.75 of the factor above double quantities.','Baking powder scales exactly.','Oven temperature does not change.','Metric and imperial are not mixed in one recipe.']),
 skill('Meeting notes','MTG-3','Turning a meeting transcript or rough notes into minutes with actions',
  ['Write the date and attendees.','Summarise decisions in bullet points.','List actions with an owner and a due date.','Keep open questions separate.','Leave out small talk.','Keep the minutes under one page.'],
  ['Actions without an owner are marked "owner needed".','Use the names people use in the meeting.','Decisions use past tense.','Quotes are only for exact commitments.','Send minutes within one working day.']),
 skill('SQL review','SQL-5','Reviewing SQL queries for correctness and performance',
  ['Restate what the query should return.','Check joins for missing conditions.','Look for SELECT * in production code.','Check that filters can use indexes.','Watch for N+1 query patterns.','Suggest the corrected query.'],
  ['NULL comparisons need IS NULL.','GROUP BY must list every non-aggregated column.','Use parameters, never string concatenation.','LIMIT without ORDER BY gives random rows.','Large deletes run in batches.']),
 skill('Travel expenses','EXP-6','Checking travel expense claims against the travel policy',
  ['List each expense with date, type and amount.','Check receipts are attached for items over 25 pounds.','Apply the hotel limit of 150 pounds a night in London and 110 elsewhere.','Allow economy rail and air only.','Flag alcohol, which is never refunded.','Give the total that can be refunded.'],
  ['Mileage is 45 pence a mile.','Meals are capped at 35 pounds a day.','Taxis need a reason.','Foreign receipts are converted at the card rate.','Claims older than 90 days need a manager note.'])
]
const cases=[
 ['Can you check invoice 4471: 10 chairs at 85 pounds, order said 10 chairs at 80 pounds, VAT 170.','INV-7'],
 ['Write an email to Priya telling her the March webinar moved to 12 March.','HS-2'],
 ['Is this clause risky? "The Supplier shall indemnify the Customer against all losses without limit."','LEG-4'],
 ['Users report the app crashes when they upload a photo larger than 20 MB on Android 14.','BUG-1'],
 ['My lasagne recipe serves 4, I need it for 10 people. It uses 500 g mince, 2 eggs and 1 tsp oregano.','REC-9'],
 ['Here are my notes: Tom and Ana met Tuesday, agreed to ship v2 on Friday, Ana to update docs, pricing still open.','MTG-3'],
 ['Review this query: SELECT * FROM orders o JOIN customers c WHERE o.total > 100','SQL-5'],
 ['Check my claim: hotel in London 180 pounds one night, train 64 pounds, dinner 42 pounds with wine.','EXP-6'],
 ['Please scale my pancake recipe from 2 servings to 6: 100 g flour, 1 egg, 200 ml milk.','REC-9'],
 ['Announce to customers that our office is closed on 26 December.','HS-2'],
 ['Hello, how are you today?',null],
 ['What is the capital of Japan?',null]
]
const project={name:'Skills',nodes:[{id:'i',type:'input',name:'In'},{id:'a',type:'agent',name:'Assistant',model,limit:500,instructions:'Help the user. Follow a skill only when it fits the request.'},
  ...skills.map((s,k)=>({id:'s'+k,type:'skill',name:s.name,value:'Markdown instructions',description:s.description,guide:s.guide})),{id:'o',type:'output',name:'Out'}],
  edges:[['i','a'],...skills.map((_,k)=>['s'+k,'a']),['a','o']]}

async function run(mode){
 createWorkflow.skillCatalogLimit=mode==='full'?Infinity:6000
 const flow=createWorkflow(project),rows=[]
 for(const [message,expected] of cases){
   const calls=[]
   const generate=async r=>{
     const t=Date.now(),answer=await local({...r,model:r.model})
     calls.push({kind:r.json?'catalog':'answer',read:r.json?undefined:skills.filter(s=>r.instructions.includes('Skill: '+s.code)).map(s=>s.code),reply:r.json?answer:undefined,chars:r.instructions.length+String(r.input).length+String(r.passages||'').length,ms:Date.now()-t})
     return answer
   }
   const started=Date.now()
   let answer='',error
   try{answer=(await flow.execute(message,new Map(),{generate,signal:AbortSignal.timeout(600000)}).next()).value.answer}catch(e){error=e.message}
   const codes=skills.map(s=>s.code).filter(c=>answer.includes('Skill: '+c))
   const row={mode,message:message.slice(0,50),expected,codes,followed:expected?codes.length===1&&codes[0]===expected:codes.length===0,
     read:mode==='catalog'?calls.find(c=>c.kind==='answer')?.read:'all',catalogReply:calls.find(c=>c.kind==='catalog')?.reply,answerLength:answer.length,tail:answer.trim().split('\n').at(-1).slice(-80),
     sent:calls.reduce((t,c)=>t+c.chars,0),answerChars:calls.find(c=>c.kind==='answer')?.chars,ms:Date.now()-started,catalogMs:calls.find(c=>c.kind==='catalog')?.ms,error}
   rows.push(row)
   console.log(JSON.stringify(row))
 }
 const avg=k=>Math.round(rows.reduce((t,r)=>t+(r[k]||0),0)/rows.length)
 console.log(JSON.stringify({summary:mode,model,followed:rows.filter(r=>r.followed).length+'/'+rows.length,avgCharsSent:avg('sent'),avgAnswerRequestChars:avg('answerChars'),avgMs:avg('ms'),avgAnswerLength:avg('answerLength'),readRight:mode==='catalog'?rows.filter(r=>r.expected?r.read?.length===1&&r.read[0]===r.expected:!r.read?.length).length+'/'+rows.length:undefined,avgCatalogMs:avg('catalogMs'),errors:rows.filter(r=>r.error).length}))
}
;(async()=>{for(const mode of modes)await run(mode);process.exit(0)})().catch(e=>{console.error(e);process.exit(1)})
