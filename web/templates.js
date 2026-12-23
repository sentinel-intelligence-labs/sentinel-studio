// Everyday agents: templates for tasks people do every day at work. Each one is data: change the text, tools or
// sample here and the template follows. A template becomes a project with one agent, its tools and notes.
//   tools      built-in tool names, connected to the agent; the model chooses when to use them
//   notes      a knowledge block with sample content the user replaces with their own
//   fields     structured output, one "name (text|list|number|yes/no): description" per line
//   hideEvidence  leave tool results out of the answer, for drafts people send on
//   tests      test cases for Test → Run tests; match is Contains, Excludes, Equals, In order or Valid JSON
const everydayAgents=[
 {area:'Customer service',name:'Customer email reply',icon:'MessageSquareReply',
  description:'Paste a customer’s email and get a ready-to-send reply that follows your policies.',
  instructions:'You answer customer emails for our company. Read the customer’s email, then write the reply we will send.\n- Apply the store policies exactly. Quote time limits and amounts exactly as the policies state them, such as "within 30 days of delivery". Do not work out calendar dates.\n- If the policies do not cover the request, say a colleague will follow up, and do not promise anything.\n- Be warm, clear and brief: greeting, the answer, what the customer should do next, sign-off as "The Customer Care team".\n- Write only the email, without a subject line or notes to us.',
  
  notes:{name:'Store policies',value:'Replace these sample policies with your own.\n\nReturns: Unworn items can be returned within 30 days of delivery for a full refund. Start a return at example.com/returns with the order number.\n\nShoes: Shoes worn outdoors cannot be returned, but they are covered by a 60-day comfort guarantee: we exchange them once for another size or model.\n\nRefunds: Refunds go back to the original payment method within 5 business days after the return reaches our warehouse.\n\nLate deliveries: If a parcel is more than 3 days late, the customer gets a €10 voucher. They contact support with the order number.\n\nDamaged items: Customers send a photo within 7 days of delivery and we send a replacement at no cost.'},
  sample:'Hi, my running shoes arrived on 2 December and I wore them twice outside, but they hurt my feet. Can I return them for a refund? Thanks, Sam',
  tests:[{input:'My jacket arrived torn yesterday. What can you do?',match:'Contains',expected:'photo'}]},

 {area:'Everyone',name:'Meeting notes to actions',hideEvidence:true,icon:'StickyNote',
  description:'Turn rough meeting notes or a transcript into a summary, decisions and an action list with dates.',
  instructions:'Turn the meeting notes into a short record people can act on. Use these headings:\n## Summary\nTwo to four sentences.\n## Decisions\nOne bullet per decision. Write "None recorded" if there are none.\n## Action items\nA table with columns Owner | Action | Due. Use the names in the notes; write "Unassigned" when nobody was named. Turn relative deadlines such as "next Friday" into calendar dates by asking the date tool, for example "date of next Friday", one call per deadline. Write "Not set" when there is no deadline.\n## Open questions\nQuestions raised but not answered.\nOnly record what the notes say. Do not invent owners, dates or decisions.',
  tools:['Date and time'],
  sample:'Weekly launch sync. Priya: landing page copy is done, needs legal review — Tom will send it to legal by Wednesday. Pricing: we agreed to keep the starter plan at €9. Ana asked whether the EU launch can move earlier; no answer yet. Tom to book the photographer for next Friday. Someone needs to update the FAQ before launch.',
  tests:[{input:'Lee will send the budget by Friday. We decided to hire one contractor.',match:'Contains',expected:'Lee'}]},

 {area:'Finance and sales operations',name:'Spreadsheet analyst',icon:'Database',
  description:'Paste a table or CSV and ask for totals, averages, rankings and percentages, computed exactly.',
  instructions:'You analyse the table the user pastes. Every figure in your answer must come from the Table or Calculator tools, never from your own arithmetic. Use the CSV profile tool when the user asks about data quality, missing values or duplicates. Answer in a few sentences or a small table, name the columns you used, and say when the table cannot answer the question.',
  tools:['Table','Calculator','CSV profile'],calls:6,
  sample:'Region,Rep,Q1,Q2\nNorth,Ana,12400,15100\nNorth,Ben,9800,10200\nSouth,Chloé,14100,13900\nEast,Dev,15300,18000\nEast,Eli,11000,12500\n\nWhich region had the highest Q2 total, and what was the overall growth from Q1 to Q2 in percent?',
  tests:[{input:'Item,Cost\nA,10\nB,32\n\nWhat is the total cost?',match:'Contains',expected:'42'}]},

 {area:'Finance and administration',name:'Invoice and receipt extractor',icon:'Files',
  description:'Paste the text of an invoice or receipt and get its fields as structured data for your accounts.',
  instructions:'Extract the fields from the invoice or receipt text. Copy names, numbers and dates exactly as written; write dates as YYYY-MM-DD. Use an empty value, or 0 for amounts, when a field is not in the document. Do not calculate missing amounts.',
  fields:'vendor (text): the company that issued the invoice\ninvoice_number (text): the invoice or receipt number\ninvoice_date (text): the issue date, YYYY-MM-DD\ndue_date (text): the payment due date, YYYY-MM-DD, or empty\ncurrency (text): the three-letter currency code, such as EUR\nsubtotal (number): the amount before tax\ntax (number): the tax amount\ntotal (number): the amount due\nline_items (list): one entry per line, as "description · quantity · amount"\npurchase_order (text): the PO number if one is given',
  sample:'NORTHWIND OFFICE SUPPLIES LTD\nInvoice no. NW-20931   Date: 14 Dec 2026   Payment due: 13 Jan 2027\nBill to: Example GmbH, PO 4500-1182\n2 × Ergonomic chair  @ 189.00 = 378.00\n10 × A4 paper box   @ 24.50  = 245.00\nSubtotal EUR 623.00\nVAT 19% EUR 118.37\nTotal due EUR 741.37',
  tests:[{input:'Receipt 5521 from Cafe Lumen, 3 Jan 2027. Total EUR 12.40 incl. VAT 1.98.',match:'Valid JSON',expected:''}]},

 {area:'Sales and marketing',name:'Market and competitor brief',icon:'Search',
  description:'Name a company, product or market and get a short, sourced brief of recent news and background.',
  instructions:'Write a brief for a busy colleague about the company, product or market in the message. Search recent news, the web and Wikipedia, and read any page the user links. Structure: a two-sentence overview, then "What’s new" with dated items, then "Why it matters" for our team. Name the source of every fact, keep it under 300 words, and say clearly what you could not confirm.',
  tools:['News search','Web research','Read web page','Wikipedia'],calls:6,
  sample:'Brief me on what’s new with Nvidia this week.',
  tests:[{input:'Brief me on Spotify.',match:'Contains',expected:'Spotify'}]},

 {area:'Travel and expenses',name:'Business trip and expense helper',icon:'Send',
  description:'Plan a trip and handle expenses: weather, local time, currency conversion, per diems and VAT.',
  instructions:'You help with business travel and expenses. Use the tools for every figure: the weather tool for forecasts, the date tool for local times and time differences (one call can compare two cities), the currency tool for conversions at the published rate, and the calculator for totals, per diems, tips and VAT. Answer each part of the question under its own short heading, and name the rate and date used for conversions.',
  tools:['Weather','Date and time','Currency','Calculator'],calls:8,
  sample:'I’m in Singapore from Monday to Thursday next week. What weather should I pack for, what is the time difference to London, and how much is a per diem of 95 SGD a day for 4 days in euros?',
  tests:[{input:'How much is 250 USD in EUR?',match:'Contains',expected:'EUR'}]},

 {area:'HR and operations',name:'Policy and handbook Q&A',icon:'BookOpenText',
  description:'Answer staff questions from your handbook and policies, with the passage each answer comes from.',
  instructions:'Answer staff questions using only the attached handbook. Give the answer first in one or two sentences, then the steps to follow. Cite the handbook passage you used. If the handbook does not answer the question, say so and suggest asking HR; never guess.',
  requireEvidence:true,
  notes:{name:'Staff handbook',value:'Replace this sample handbook with your own, or add documents and folders to this knowledge block.\n\nAnnual leave: Full-time staff get 25 days of annual leave a year, plus public holidays. Request leave in the HR portal at least two weeks ahead; your manager approves it.\n\nSick leave: Tell your manager before 10:00 on the first day. From the fourth day, upload a doctor’s note to the HR portal.\n\nExpenses: Submit receipts in the expenses app within 30 days. Meals on business trips are covered up to €40 a day.\n\nRemote work: You can work remotely up to three days a week. Agree the days with your team lead.\n\nIT equipment: Report a lost or stolen laptop to IT immediately on extension 4400.'},
  sample:'I’m sick today. What do I need to do?',
  tests:[{input:'How many days of annual leave do I get?',match:'Contains',expected:'25'}]},

 {area:'Legal and procurement',name:'Contract key terms',hideEvidence:true,icon:'FileText',
  description:'Paste a contract or clause and get its key terms, deadlines and points to check.',
  instructions:'Summarise the key terms of the contract text for a busy colleague. Use these headings: Parties; Term and renewal; Notice deadline; Payment; Liability and indemnity; Termination; Data and confidentiality; Points to check. Under Notice deadline, give the last day to give notice as a calendar date, with the clause. Work out that date with the date tool from the end of the current term and the notice period; never count days yourself. When the text states no notice period, write "Not stated" and do not assume one. Quote clause numbers when they are given. Write "Not stated" for anything the text does not cover, and list unusual or one-sided terms under Points to check. You are not giving legal advice; say so in one line at the end.',
  tools:['Date and time'],
  sample:'MASTER SERVICES AGREEMENT between Acme Analytics Ltd ("Supplier") and Example GmbH ("Customer").\n3.1 Term. This Agreement starts on 1 February 2026 and runs for 12 months. It renews automatically for further 12-month periods unless either party gives at least 90 days’ written notice before the end of the current term.\n5.2 Fees are invoiced annually in advance and payable within 45 days.\n9.1 Supplier’s total liability is limited to the fees paid in the 3 months before the claim.\n11.3 Supplier may terminate on 30 days’ notice for any reason.',
  tests:[{input:'This agreement starts 1 March 2026 for 24 months. Fees are payable within 30 days.',match:'Contains',expected:'Not stated'}]},

 {area:'Everyone',name:'Rewrite and translate',icon:'SquarePen',
  description:'Rewrite a message in a clearer, friendlier or more formal tone, shorten it, or translate it.',
  instructions:'Rewrite or translate the text the user gives, as they ask. Keep every fact, name, number and date. When the user names no tone, make it clear, friendly and concise. When they ask for a translation, translate faithfully and keep the formatting. Reply with the new text only.',
  sample:'Make this more polite and shorter: "We can’t do the delivery on Friday because our driver is off, so you’ll have to wait till Monday or come get it yourself."',
  tests:[{input:'Translate to German: The meeting moves to 3 pm on Tuesday.',match:'Contains',expected:'15'}]}
]

// The model for a new template: the default model when it can run, otherwise the largest model installed on
// this computer, otherwise the small on-device model the test panel offers to install.
async function everydayModel(){
 const preferred=workspace.defaultModel
 if(preferred&&(provider(preferred)==='On device'||hasKey(provider(preferred))))return preferred
 if(!teamSession&&location.protocol!=='file:'){
   try{
     const response=await fetch('/device',{method:'POST',headers:studioHeaders(),body:JSON.stringify({action:'status'}),signal:AbortSignal.timeout(2500)})
     const installed=(await response.json()).models.filter(m=>m.installed)
     const largest=installed.sort((a,b)=>(Number(b.size)||0)-(Number(a.size)||0))[0]
     if(largest)return 'device:'+largest.id
   }catch{}
 }
 return preferred||(teamSession?'gpt-4.1-mini':'device:Qwen/Qwen3.5-2B')
}
function everydayGraph(t,model){
 const input=make('input',0,220,{name:'Message',value:'Paste or type your request'})
 const agent=make('agent',300,200,{name:t.name,role:t.area,model,instructions:t.instructions})
 if(t.requireEvidence)agent.requireEvidence=true
 if(t.fields)Object.assign(agent,{output:'JSON',schema:t.fields})
 if(t.calls)agent.calls=String(t.calls)
 if(t.hideEvidence)agent.hideEvidence=true
 if(t.tools?.length&&provider(model)!=='Local')agent.toolMode='Automatic'
 const output=make('output',600,220,{name:'Reply',value:t.fields?'Fields as JSON':'Agent response'})
 const parts=(t.tools||[]).map((name,i)=>{const n=make('tool',300+i*255,420,{name,value:name});delete n.table;return n})
 if(t.notes)parts.push(make('knowledge',300+parts.length*255,420,{name:t.notes.name,value:t.notes.value}))
 return {name:t.name,sample:t.sample,nodes:[input,agent,output,...parts],edges:[[input.id,agent.id],[agent.id,output.id],...parts.map(p=>[p.id,agent.id])],
   testCases:(t.tests||[]).map(c=>({...c}))}
}
async function openEveryday(i){
 const previous=graph,t=everydayAgents[i],model=await everydayModel()
 if(busy||graph!==previous)return
 $('modal').close()
 const g=everydayGraph(t,model)
 newProject(g);fit();run()
 if($('query'))$('query').value=t.sample
 toast(t.name+' · '+modelLabel(model)+(t.notes?' · Replace the sample '+t.notes.name.toLowerCase()+' with your own':''))
}
function everydayCards(){
 return '<div class="enterpriseGrid">'+everydayAgents.map((t,i)=>'<button class="enterpriseCard" data-everyday="'+i+'"><span>'+icon(t.icon,17)+esc(t.area)+'</span><strong>'+esc(t.name)+'</strong><small>'+esc(t.description)+'</small><b>'+esc((t.tools||[]).concat(t.notes?[t.notes.name]:[]).join(' · ')||(t.fields?'Structured fields':'Writing'))+'</b></button>').join('')+'</div>'
}
