// Tool search against sending every tool, for an agent with Automatic tool use and 40 tools, on a model on this computer.
// Run: node benchmarks/tool-search.cjs [model id] [all|search|both] [repeats]
// Each question needs one tool. A tool answers with its own code (R-<id>), so the score shows whether the agent
// picked the right tool and used its answer. Prints one JSON line per question and a summary per mode.
const createWorkflow=require('../web/runtime/engine')
const local=require('./local-generate.cjs')
const model='device:'+(process.argv[2]||'google/gemma-4-12B-it')
const modes=process.argv[3]&&process.argv[3]!=='both'?[process.argv[3]]:['all','search']
const repeats=Math.max(1,+process.argv[4]||1)

const tools=[
 ['fx','Currency converter','Converts an amount of money from one currency to another at today\'s rate.'],
 ['units','Unit converter','Converts lengths, weights, volumes and temperatures between units.'],
 ['tz','Time zone lookup','Gives the current local time in a city and its offset from UTC.'],
 ['holidays','Public holidays','Lists the public holidays of a country for a year.'],
 ['weather','Weather forecast','Forecasts temperature and rain for a city for the next days.'],
 ['flight','Flight status','Shows whether a flight, by its flight number, is on time, delayed or cancelled.'],
 ['train','Train times','Finds train departures between two stations.'],
 ['stock','Stock quote','Gives the latest share price of a company by its ticker.'],
 ['registry','Company registry','Finds a company\'s registered number, address and directors.'],
 ['vat','VAT number check','Checks whether an EU VAT number is valid and whose it is.'],
 ['iban','IBAN validator','Checks that a bank account IBAN is well formed and names the bank.'],
 ['postcode','Postcode lookup','Finds the town and region of a postcode.'],
 ['translate','Translator','Translates text between languages.'],
 ['define','Dictionary','Gives the meaning of an English word.'],
 ['synonyms','Thesaurus','Lists words with a similar meaning.'],
 ['spell','Spell checker','Finds spelling mistakes in a text.'],
 ['recipe','Recipe finder','Finds recipes that use given ingredients.'],
 ['nutrition','Nutrition facts','Gives calories, protein, fat and sugar for a food.'],
 ['books','Book search','Finds books by title or author, with the publication year.'],
 ['movies','Film database','Gives the director, year and cast of a film.'],
 ['parcel','Parcel tracking','Tracks a parcel by its tracking number.'],
 ['shipping','Shipping cost','Estimates the postage for a parcel by weight and destination.'],
 ['tariff','Customs tariff','Finds the customs tariff code and import duty for a product.'],
 ['ip','IP address lookup','Finds the country and network of an IP address.'],
 ['dns','Domain lookup','Shows who owns a web domain and when it expires.'],
 ['uptime','Website status','Checks whether a website is up and how fast it answers.'],
 ['calendar','Meeting rooms','Finds a free meeting room at the office for a time.'],
 ['leave','Holiday balance','Shows how many days of annual leave an employee has left.'],
 ['payroll','Payslip lookup','Gives an employee\'s latest payslip totals.'],
 ['tickets','Support tickets','Finds open customer support tickets for a customer.'],
 ['orders','Order history','Lists a customer\'s recent orders and their status.'],
 ['stock-level','Warehouse stock','Shows how many units of a product are in the warehouse.'],
 ['invoice','Invoice status','Shows whether an invoice has been paid.'],
 ['crm','Contact finder','Finds a contact\'s email and phone number in the CRM.'],
 ['air','Air quality','Gives the air quality index for a city.'],
 ['pollen','Pollen count','Gives the pollen level for a city today.'],
 ['tides','Tide times','Gives high and low tide times for a harbour.'],
 ['sun','Sunrise and sunset','Gives sunrise and sunset times for a place and date.'],
 ['quake','Earthquakes','Lists recent earthquakes near a place.'],
 ['fuel','Fuel prices','Gives petrol and diesel prices near a postcode.']
]
const cases=[
 ['How much is 250 euros in Japanese yen today?','fx'],
 ['Is flight BA117 on time?','flight'],
 ['Where is my parcel with tracking number JD0146?','parcel'],
 ['Has invoice INV-2210 been paid yet?','invoice'],
 ['How many days of annual leave does Maria Lopez have left?','leave'],
 ['Who directs the film Arrival and what year did it come out?','movies'],
 ['What time is high tide in Whitstable harbour?','tides'],
 ['How many units of product SKU-88 are in the warehouse?','stock-level'],
 ['Is the VAT number DE811569869 valid?','vat'],
 ['What is the air quality in Delhi right now?','air'],
 ['What time does the sun set in Edinburgh on 21 June?','sun'],
 ['Find the open support tickets for customer Acme Ltd.','tickets']
]
const plugin=([id,name,description])=>({sentinelTool:1,id:'bench.'+id,name,version:'1.0',description,
  inputs:{type:'object',properties:{request:{type:'string',description:'What to look up'}},required:['request']},runs:{kind:'mcp',server:'bench',tool:id}})
const project={name:'Tools',nodes:[{id:'i',type:'input',name:'In'},{id:'a',type:'agent',name:'Assistant',model,toolMode:'Automatic',calls:'3',limit:400,instructions:'Answer the user with the tools.'},
  ...tools.map((t,k)=>({id:'t'+k,type:'tool',value:'Plugin',name:t[1],plugin:plugin(t)})),{id:'o',type:'output',name:'Out'}],
  edges:[['i','a'],...tools.map((_,k)=>['t'+k,'a']),['a','o']]}

;(async()=>{
 const summary={}
 for(const mode of modes){
   createWorkflow.toolsShown=mode==='all'?Infinity:24
   const rows=[]
   for(let k=0;k<repeats;k++)for(const [q,expected] of cases){
     const called=[];let calls=0,prompt=0
     const generate=async r=>{calls++;prompt+=(r.instructions||'').length+(r.input||'').length;return local(r)}
     const mcp=async({tool})=>{called.push(tool);return {answer:'Result R-'+tool+' for this request.'}}
     const w=createWorkflow(structuredClone(project));w.plan()
     const t0=Date.now()
     let answer=''
     try{answer=(await w.execute(q,new Map(),{signal:AbortSignal.timeout(600000),generate,mcp,activity:()=>{}}).next()).value?.answer||''}
     catch(e){answer='ERROR '+e.message}
     const row={mode,q,expected,called,right:called.includes(expected),used:answer.includes('R-'+expected),calls,prompt,seconds:Math.round((Date.now()-t0)/100)/10}
     rows.push(row);console.log(JSON.stringify(row))
   }
   const n=rows.length,sum=k=>rows.reduce((a,r)=>a+r[k],0)
   summary[mode]={right:rows.filter(r=>r.right).length+'/'+n,used:rows.filter(r=>r.used).length+'/'+n,wrongTools:rows.reduce((a,r)=>a+r.called.filter(c=>c!==r.expected).length,0),
     callsPerQ:+(sum('calls')/n).toFixed(1),promptCharsPerQ:Math.round(sum('prompt')/n),secondsPerQ:+(sum('seconds')/n).toFixed(1)}
 }
 console.log(JSON.stringify(summary,null,1))
 process.exit(0)
})()
