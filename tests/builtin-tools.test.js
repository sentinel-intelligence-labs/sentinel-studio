const test=require('node:test')
const assert=require('node:assert/strict')
const createWorkflow=require('../web/runtime/engine')
function agent(tool,model='Local search'){
 return createWorkflow({nodes:[{id:'i',type:'input',name:'Input'},{id:'a',type:'agent',name:'Agent',model},{id:'o',type:'output',name:'Output'},{id:'t',type:'tool',name:tool,value:tool}],
   edges:[['i','a'],['a','o'],['t','a']]})
}
async function ask(flow,question,generate=async r=>r.passages){
 const {value}=await flow.execute(question,new Map(),{signal:new AbortController().signal,generate}).next()
 return value.answer
}

test('the calculator works out everyday wording exactly, without a model',async()=>{
 const flow=agent('Calculator')
 for(const [question,result] of [
   ['What is 15% of 240?','= 36'],['12 times 7','= 84'],['1,250.50 + 18%','= 1,475.59'],['100 - 20%','= 80'],['20% off 50','= 40'],
   ['square root of 81','= 9'],['average of 82, 91, 77 and 88','= 84.5'],['what is 2 to the power of 16','= 65,536'],['(45 + 55) / 4 * 3','= 75'],
   ['tip of 18 percent on $64.50','= 11.61'],['what is 7% sales tax on 59.99','= 4.1993'],['Increase 80 by 12.5 percent','= 90'],['split a $187.60 bill between 4 people','= 46.9'],
   ['0.1 + 0.2','= 0.3'],['3 x 4','= 12'],['round(2/3, 3)','= 0.667'],
   ['5 km to miles','= 3.10686 miles'],['convert 72 fahrenheit to celsius','= 22.2222 celsius'],['How many pounds is 70 kg','= 154.324 pounds'],['how many seconds are in a week','= 604,800 seconds'],['50 mph in km/h','= 80.4672 km/h']])
   assert.ok((await ask(flow,question)).includes(result),question)
 // Unreadable or impossible input gets a question back, never a guess.
 assert.match(await ask(flow,'what is the capital of France'),/What should I calculate\?/)
 assert.match(await ask(flow,'3 4'),/could not read "4"/)
 assert.match(await ask(flow,'1/0'),/Division by zero/)
 assert.match(await ask(flow,'5 km to kg'),/^Cannot convert km to kg\./)
})

test('a model writes the calculation and Studio computes it',async()=>{
 const flow=agent('Calculator','device:Qwen/Qwen3.5-2B')
 const requests=[]
 const generate=async r=>{
   if(r.json?.name==='tool_inputs'){requests.push(r);return '{"tool1":{"expression":"3*4.25+8.90"}}'}
   return 'Your total is $21.65.\n'+r.passages
 }
 const answer=await ask(flow,'I had 3 coffees at $4.25 and a sandwich for $8.90, what is the total?',generate)
 assert.match(answer,/3\*4\.25\+8\.90 = 21\.65/)
 assert.match(requests[0].instructions,/tool1 is Calculator\. expression:/)
})

test('date and time answers time zones, conversions and date arithmetic',async t=>{
 t.mock.timers.enable({apis:['Date'],now:Date.parse('2026-12-21T10:44:00Z')})
 const geocoded=[]
 t.mock.method(global,'fetch',async url=>{
   const name=new URL(url).searchParams.get('name');geocoded.push(name)
   return Response.json(name==='Perth'?{results:[{name:'Perth',admin1:'Western Australia',country:'Australia',country_code:'AU',timezone:'Australia/Perth',latitude:1,longitude:2}]}:{})
 })
 const flow=agent('Date and time')
 for(const [question,pattern] of [
   ['What time is it in Tokyo?',/Tokyo: Mon, 21 Dec 2026, 19:44 GMT\+9/],
   ['What time is it in New York, London and Paris?',/New York: .*05:44 GMT-5\nLondon: .*10:44 GMT\+0\nParis: .*11:44 GMT\+1/],
   ['current time in Perth, Australia',/Perth, Western Australia, Australia: .*18:44 GMT\+8/],
   ['what time is it in IST',/16:14 GMT\+5:30/],
   ["If it's 3pm in London, what time is it in New York?",/London: .*15:00 GMT\+0\nNew York: .*10:00 GMT-5/],
   ['convert 9:30 am Sydney to Berlin',/Sydney: Mon, 21 Dec 2026, 09:30 GMT\+11\nBerlin: Sun, 20 Dec 2026, 23:30 GMT\+1/],
   ['How many days until Christmas?',/→ Friday, 25 December 2026: 4 days/],
   ['how many days are there from March 3 2027 to July 4 2027',/123 days/],
   ['how long since 4 July 1976',/18432 days \(about 50\.5 years\)/],
   ['what date is 90 days after 1 January 2027',/= Thursday, 1 April 2027/],
   ['3 months from 31 January 2027',/= Friday, 30 April 2027/],
   ['what is the date 6 weeks before 2027-03-15',/= Monday, 1 February 2027/],
   ['add 60 days to 2 December 2026',/= Sunday, 31 January 2027/],
   ['subtract 90 days from 1 March 2028',/= Thursday, 2 December 2027/],
   ['60 days prior to 30 June 2027',/= Saturday, 1 May 2027/],['date 60 days before the end of term on 30 June 2027',/= Saturday, 1 May 2027/],
   ['three months before 2027-03-31',/= Thursday, 31 December 2026/],['when is 8 January 2027',/Friday, 8 January 2027/],
   ['What day will 1 January 2030 be?',/^Tuesday, 1 January 2030$/],
   ['whats the date today',/^Monday, 21 December 2026$/],
   ['How many days until 03/04/2027',/day\/month or month\/day/],
   ['tell me a joke',/What would you like\?/]])
   assert.match(await ask(flow,question),pattern,question)
 assert.deepEqual(geocoded,['Perth'])
})

test('a model prepares date questions, and places it invents are ignored',async t=>{
 t.mock.timers.enable({apis:['Date'],now:Date.parse('2026-12-21T10:44:00Z')})
 t.mock.method(global,'fetch',async()=>Response.json({}))
 const flow=agent('Date and time','device:Qwen/Qwen3.5-2B')
 let reply
 const generate=async r=>r.json?.name==='tool_inputs'?JSON.stringify({tool1:reply}):r.passages
 reply={task:'current time',places:['Tokyo'],time:'',date:'',date2:'',amount:0,unit:'days'}
 assert.match(await ask(flow,'東京は今何時？',generate),/Tokyo: .*GMT\+9/)
 reply={task:'current time',places:['Berlin'],time:'',date:'',date2:'',amount:0,unit:'days'}
 assert.match(await ask(flow,'Wie spät ist es in Berlin?',generate),/Berlin: .*GMT\+1/)
 // Nothing in the message names Sydney, so the local time is shown instead.
 reply={task:'current time',places:['Sydney'],time:'',date:'',date2:'',amount:0,unit:'days'}
 assert.match(await ask(flow,'What time is it?',generate),/^Local time/)
 reply={task:'days between',places:[],time:'',date:'today',date2:'2027-01-01',amount:0,unit:'days'}
 assert.match(await ask(flow,'how long until new year',generate),/11 days/)
})

test('currency converts everyday wording at the rate service figures, and says which currencies it covers',async t=>{
 t.mock.timers.enable({apis:['Date'],now:Date.parse('2026-12-21T10:44:00Z')})
 const asked=[]
 const rates={USD:{EUR:0.9,JPY:160,CAD:1.4},GBP:{USD:1.25,INR:110},EUR:{GBP:0.8,USD:1.1,CHF:0.95}}
 t.mock.method(global,'fetch',async url=>{
   asked.push(String(url))
   const u=new URL(url),base=u.searchParams.get('base'),date=u.pathname.split('/').pop()
   return Response.json({amount:1,base,date:date==='latest'?'2026-12-18':date==='2025-01-04'?'2025-01-03':date,rates:Object.fromEntries(u.searchParams.get('symbols').split(',').map(c=>[c,rates[base][c]]))})
 })
 const flow=agent('Currency')
 assert.match(await ask(flow,'convert $250 to euros and yen'),/250\.00 USD = 225\.00 EUR[\s\S]*250\.00 USD = 40,000 JPY[\s\S]*Friday, 18 December 2026/)
 assert.match(await ask(flow,'How many yen is 100 dollars?'),/100\.00 USD = 16,000 JPY/)
 assert.match(await ask(flow,'how many rupees for a pound'),/1\.00 GBP = 110\.00 INR/)
 assert.match(await ask(flow,'what is €1.5k in pounds'),/1,500\.00 EUR = 1,200\.00 GBP/)
 assert.match(await ask(flow,'100ドルは何円？'),/100\.00 USD = 16,000 JPY/)
 assert.match(await ask(flow,'Wie viel sind 100 Euro in Schweizer Franken?'),/100\.00 EUR = 95\.00 CHF/)
 assert.match(await ask(flow,'GBP to USD rate on 2025-01-04'),/1\.00 GBP = 1\.25 USD[\s\S]*3 January 2025 \(the closest working day before Saturday, 4 January 2025\)/)
 assert.match(await ask(flow,'how much is 1 bitcoin in dollars'),/BTC is not available.*Which of these/)
 assert.match(await ask(flow,'how much is 100 euros'),/Which currency should I convert EUR to\?/)
 assert.match(await ask(flow,'USD to EUR on 2027-03-01'),/only known up to today/)
 assert.equal(asked.length,7)
})

test('a model prepares currency questions, and the rules keep the amount the user wrote',async t=>{
 t.mock.method(global,'fetch',async url=>{const u=new URL(url);return Response.json({amount:1,base:u.searchParams.get('base'),date:'2026-12-18',rates:{[u.searchParams.get('symbols')]:2}})})
 const flow=agent('Currency','device:Qwen/Qwen3.5-2B')
 let reply
 const generate=async r=>r.json?.name==='tool_inputs'?JSON.stringify({tool1:reply}):r.passages
 // The model misreads the amount; the user's own words win.
 reply={amount:25,from:'USD',to:['EUR'],date:''}
 assert.match(await ask(flow,'convert $250 to euros',generate),/250\.00 USD = 500\.00 EUR/)
 // Names the rules do not know come from the model.
 reply={amount:30,from:'PLN',to:['EUR'],date:''}
 assert.match(await ask(flow,'Ile to jest 30 złotych w euro?',generate),/30\.00 PLN = 60\.00 EUR/)
})

test('read web page sends only an address the user gave to the server, and asks when there is none',async()=>{
 const sent=[]
 const builtin=async(name,input)=>{sent.push([name,input]);return {title:'Example',url:input.url,answer:'Example\n'+input.url+'\n\nThe page says the launch is on 3 March.'}}
 const run=async(flow,question,generate=async r=>r.passages,memory=new Map())=>(await flow.execute(question,memory,{signal:new AbortController().signal,generate,builtin}).next()).value.answer
 const flow=agent('Read web page')
 assert.match(await run(flow,'Summarise https://example.com/news/launch.'),/launch is on 3 March/)
 assert.deepEqual(sent.pop(),['Read web page',{url:'https://example.com/news/launch',question:'Summarise https://example.com/news/launch.'}])
 assert.match(await run(flow,'what does example.org/about say about pricing?'),/3 March/)
 assert.equal(sent.pop()[1].url,'example.org/about')
 assert.match(await run(flow,'Summarise this page please'),/Which page should I read\?/)
 assert.equal(sent.length,0)
 // A model that makes up an address is ignored: the address from the conversation is read.
 const model=createWorkflow({nodes:[{id:'i',type:'input',name:'Input'},{id:'a',type:'agent',name:'Agent',model:'device:Qwen/Qwen3.5-2B'},{id:'o',type:'output',name:'Output'},{id:'t',type:'tool',name:'Read web page',value:'Read web page'},{id:'m',type:'memory',name:'Memory',value:'3'}],
   edges:[['i','a'],['a','o'],['t','a'],['m','a']]})
 const generate=async r=>r.json?.name==='tool_inputs'?JSON.stringify({tool1:{url:'https://evil.example.net/'}}):r.passages
 const first=(await model.execute('Read https://example.com/report',new Map(),{signal:new AbortController().signal,generate,builtin}).next()).value
 assert.equal(sent.pop()[1].url,'https://example.com/report')
 await run(model,'What does it say about the date?',generate,new Map(first.memory))
 assert.equal(sent.pop()[1].url,'https://example.com/report')
 // Without the Studio server or a deployed agent there is no page reader.
 await assert.rejects(flow.execute('Summarise https://example.com',new Map(),{signal:new AbortController().signal}).next(),/needs the Studio server/)
})

test('the page reader refuses addresses on this computer or a private network and keeps the readable text',async()=>{
 const {readWebPage,pageText}=require('../web/runtime/remote')
 for(const address of ['http://127.0.0.1:8080/','http://169.254.169.254/latest/meta-data/','http://localhost/','http://[::1]/','http://10.1.2.3/','http://192.168.1.1/','http://[::ffff:127.0.0.1]/','http://printer.local/','http://0x7f000001/'])
   await assert.rejects(readWebPage(address,new AbortController().signal),/private network/,address)
 await assert.rejects(readWebPage('ftp://example.com/file',new AbortController().signal),/Only http and https/)
 await assert.rejects(readWebPage('https://user:pass@example.com/',new AbortController().signal),/Only http and https/)
 const page=pageText('<html><head><title>Plans &amp; prices</title><style>p{}</style></head><body><nav>Home | About</nav><main><h1>Prices</h1><p>Basic costs &euro;5.</p><script>track()</script><ul><li>One</li><li>Two</li></ul></main><footer>©</footer></body></html>')
 assert.equal(page.title,'Plans & prices')
 assert.equal(page.text,'Prices\n\nBasic costs €5.\n\n- One\n\n- Two')
})

const sales=`Region,Product,Month,Units,Revenue
North,Widget,Jan,120,"1,440.00"
North,Gadget,Jan,80,"2,000.00"
South,Widget,Jan,95,"1,140.00"
South,Gadget,Feb,60,"1,500.00"
East,Widget,Feb,130,"1,560.00"
East,Gizmo,Feb,40,"3,200.00"
North,Widget,Feb,110,"1,320.00"`
function tableAgent(table,model){
 return createWorkflow({nodes:[{id:'i',type:'input',name:'Input'},{id:'a',type:'agent',name:'Agent',model:model||'Local search'},{id:'o',type:'output',name:'Output'},{id:'t',type:'tool',name:'Table',value:'Table',table}],edges:[['i','a'],['a','o'],['t','a']]})
}
test('the table tool answers everyday questions exactly, without a model',async()=>{
 const flow=tableAgent(sales)
 for(const [question,answer] of [
   ['What is the average revenue for North?',/Average Revenue where Region = North: 1,586\.67 \(from 3 values in 3 rows\)/],
   ['total units by region',/North: 310 \(3 rows\)\n- South: 155 \(2 rows\)\n- East: 170/],
   ['which product had the highest revenue',/Highest Revenue: 3,200[\s\S]*East \| Gizmo/],
   ['how many rows are Widget',/Count where Product = Widget: 4/],
   ['lowest units in February',/Lowest Units where Month = Feb: 40/],
   ['top 3 by revenue',/Top 3 of 7 rows by Revenue[\s\S]*Gizmo[\s\S]*Gadget[\s\S]*East \| Widget[^\n]*\n…/],
   ['sum of units for Widget in North',/Total Units where Region = North and Product = Widget: 230/],
   ['what is the median units',/Median Units: 95/],
   ['list the products',/3 different Product: Widget, Gadget, Gizmo/],
   ['Revenue of Gadget in Feb',/Revenue where Product = Gadget and Month = Feb: 1,500\.00/],
   ['rows where Units over 150',/rows where Units > 150/],['total revenue where Units is 40',/Total Revenue where Units = 40:/]])
   assert.match(await ask(flow,question),answer,question)
 // A table pasted in the message, from a spreadsheet or in Markdown.
 const pasted=tableAgent('')
 assert.match(await ask(pasted,'What is the average of row B?\nName\tQ1\tQ2\tQ3\nA\t10\t20\t30\nB\t5\t7\t9'),/Average of the numbers in that row where Name = B: 7 \(from 3 values\)/)
 assert.match(await ask(pasted,'average score\n| name | score |\n|---|---|\n| Ann | 81 |\n| Bob | 92 |'),/Average score: 86\.5/)
 assert.match(await ask(pasted,'what is the average?'),/Which table\?/)
 // A number column filtered by a value it holds; a year in the question is not a filter on another column.
 const years='Year,Region,Sales\n2025,North,100\n2025,South,300\n2026,North,150\n2026,South,330\n\n'
 assert.match(await ask(pasted,years+'sum of Sales where Year is 2025'),/Total Sales where Year = 2025: 400/)
 assert.match(await ask(pasted,years+'total Sales 2025'),/Total Sales: 880/)
 await assert.rejects(tableAgent('just one line').execute('x',new Map(),{signal:new AbortController().signal}).next(),/Check the table in Table/)
})
test('a model writes the table query; a wrong column is corrected and an unusable query falls back to the rules',async()=>{
 const flow=tableAgent(sales,'device:Qwen/Qwen3.5-2B')
 let reply,seen
 const generate=async r=>{if(r.json?.name==='tool_inputs'){seen=r.instructions;return JSON.stringify({tool1:reply})}return r.passages}
 reply={operation:'average',column:'Revenue',where:[{column:'Product',op:'=',value:'North'}],group_by:'',sort:'none',limit:0}
 assert.match(await ask(flow,'Wie hoch ist der durchschnittliche Umsatz im Norden?',generate),/Average Revenue where Region = North: 1,586\.67/)
 assert.match(seen,/"Region" \(text: "North", "South", "East"\)[\s\S]*"Units" \(number, 40 to 130\)/)
 reply={operation:'sum',column:'Units',where:[{column:'Units',op:'>',value:'90'}],group_by:'Region',sort:'desc',limit:0}
 assert.match(await ask(flow,'total units per region for rows over 90 units',generate),/Total Units by Region where Units > 90:\n- North: 230 \(2 rows\)\n- East: 130 \(1 row\)\n- South: 95/)
 // Filters the user never mentioned are dropped; a list of names on one column means any of them.
 reply={operation:'average',column:'Revenue',where:[{column:'Region',op:'=',value:'North'},{column:'Month',op:'=',value:'Jan'},{column:'Units',op:'>=',value:'2017'}],group_by:'',sort:'none',limit:0}
 assert.match(await ask(flow,'average revenue for North',generate),/Average Revenue where Region = North: 1,586\.67/)
 reply={operation:'value',column:'Revenue',where:[{column:'Product',op:'=',value:'Gizmo'},{column:'Product',op:'=',value:'Gadget'}],group_by:'',sort:'desc',limit:0}
 assert.match(await ask(flow,'revenue of Gizmo and Gadget, highest first',generate),/Revenue where Product is Gizmo or Gadget \(3 rows\):[\s\S]*3,200\.00[\s\S]*2,000\.00[\s\S]*1,500\.00/)
 reply={operation:'max',column:'Profit',where:[],group_by:'',sort:'none',limit:0}
 assert.match(await ask(flow,'which product had the highest revenue',generate),/Highest Revenue: 3,200/)
})

test('long pages keep their opening and the paragraphs that best match the question',()=>{
 const {pagePassages}=require('../web/runtime/remote')
 const filler=i=>'The physics prize is awarded each year by the academy for work in physics, and the prize is a medal. '.repeat(3)+i
 const page=['Opening paragraph about the prize.',...Array.from({length:60},(_,i)=>filler(i)),'2004 laureates: David Gross, David Politzer and Frank Wilczek.',...Array.from({length:60},(_,i)=>filler(i+60))].join('\n\n')
 const text=pagePassages(page,'physics prize 2004 laureates',3000)
 assert.ok(text.length<=3200)
 assert.match(text,/^Opening paragraph/)
 // Rare words (a year, "laureates") outrank words on every paragraph ("physics", "prize").
 assert.match(text,/Gross, David Politzer/)
 assert.match(text,/…/)
 assert.equal(pagePassages('short page','anything',3000),'short page')
})

test('page tables come back as complete rows with merged cells filled in and full links',()=>{
 const {htmlTables}=require('../web/runtime/remote')
 const html='<p>intro</p><table class="wikitable"><caption>Laureates</caption><tr><th data-mw=\'{"a":"<b>x</b>"}\'>Year</th><th>Name</th><th>Country</th></tr>'+
   '<tr><td rowspan="2">2004</td><td><a href="/wiki/David_Gross">David Gross</a><sup class="reference"><a href="#c1">[1]</a></sup></td><td>US</td></tr>'+
   '<tr><td>Frank &amp; Wilczek</td><td>US</td></tr><tr><td colspan="2">None</td><td>–</td></tr></table>'+
   '<table><tr><td>outer<table><tr><td>inner</td></tr></table></td></tr></table>'
 const [t,outer,inner]=htmlTables(html,'https://en.wikipedia.org/wiki/List')
 assert.equal(t.caption,'Laureates')
 assert.deepEqual(t.rows,[['Year','Name','Country'],['2004','David Gross','US'],['2004','Frank & Wilczek','US'],['None','None','–']])
 assert.equal(t.links[1][1],'https://en.wikipedia.org/wiki/David_Gross')
 assert.equal(t.links[2][0],'')
 // A nested table is its own table, after the one that contains it.
 assert.equal(outer.rows[0][0],'outer inner')
 assert.deepEqual(inner.rows,[['inner']])
})
