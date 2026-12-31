const test=require('node:test')
const assert=require('node:assert/strict')
const vm=require('node:vm'),fs=require('node:fs')
const builder={window:{addEventListener(){}},structuredClone,URL,esc:String}
vm.runInNewContext(fs.readFileSync(require.resolve('../web/home.js'),'utf8'),builder)
const goal='Answer from our refund policy and send uncertain cases to Slack for approval'
test('Quick draft preserves requested retrieval and review and identifies missing services',()=>{
 const d=builder.proposeBuild(goal)
 assert.ok(d.steps.includes('Search notes'))
 assert.equal(d.review,true)
 assert.ok(builder.setupGaps(goal).includes('Slack connection'))
})
test('deployment profiles require an HTTPS or loopback origin without credentials, paths or query strings',()=>{
 for(const url of ['https://agent.example.org:4190','http://127.0.0.1:8080'])assert.equal(builder.serverOrigin(url+'/'),url)
 for(const url of ['http://agent.example.org','https://user@example.org','https://example.org/private','https://example.org/?x=1','https://example.org/#frag'])assert.throws(()=>builder.serverOrigin(url))
})

test('a generated team keeps step-specific roles, prompts, review and suggested tests',()=>{
 const context={...builder,make:(type,x,y,data)=>({type,x,y,id:crypto.randomUUID(),...data}),createWorkflow:require('../web/runtime/engine')}
 vm.runInNewContext(fs.readFileSync(require.resolve('../web/home.js'),'utf8'),context)
 const plan={...context.proposeBuild(goal),steps:['Search notes','AI response','AI response'],profiles:[null,
   {name:'Reader',role:'Analyst',instructions:'Extract dates.'},
   {name:'Editor',role:'Reviewer',instructions:'Summarize risks.'}
 ],tests:[{input:'Check delivery',expected:'Risks'}]}
 const g=context.buildGraph({...plan,model:'device:test'})
 const agents=g.nodes.filter(n=>n.type==='agent')
 assert.equal(agents[0].role,'Analyst')
 assert.equal(agents[0].requireEvidence,true)
 assert.match(agents[1].instructions,/Summarize risks/)
 assert.equal(g.testCases.length,1)
 assert.equal(g.testCases[0].input,'Check delivery')
 assert.ok(g.nodes.some(n=>n.type==='approval'))
})

test('specific business requests select the matching case template',()=>{
 const examples=['Commercial credit review','Trial referral readiness','Quality incident response','Three-way match','Monitor our suppliers for delivery risks and prepare a weekly report']
 examples.forEach((goal,i)=>assert.equal(builder.businessTemplate(goal),i+1))
 assert.equal(builder.businessTemplate('Write an email to a vendor'),0)
 assert.match(builder.setupGaps(examples[4]).join(' '),/Scheduled runs/)
})

test('Quick draft preserves a sequential two-agent request',()=>{
 const goal='Create a two agent workflow. First extract delivery dates from supplier documents. Then write a risk report with a Risks heading and request approval.'
 const d=builder.sequentialPlan(builder.proposeBuild(goal))
 assert.equal(d.steps.join('/'),'Search notes/AI response/AI response')
 assert.match(d.profiles[1].instructions,/extract delivery dates/)
 assert.match(d.profiles[2].instructions,/risk report/)
 assert.equal(d.review,true)
})

test('the Quick draft market news workflow performs a real lookup',async t=>{
 const goal="I want to have a agent to search on the finiacial market and provide me the news"
 const d=builder.proposeBuild(goal)
 assert.equal(d.sample,'financial markets')
 assert.deepEqual(Array.from(d.steps),['News search'])
 assert.equal(builder.proposeBuild('Get the latest financial market news').sample,d.sample)
 assert.equal(builder.proposeBuild('Summarize news about semiconductors').steps.join('/'),'News search/AI response')
 const context={window:{addEventListener(){}},structuredClone,URL,make:(type,x,y,data)=>({type,x,y,id:crypto.randomUUID(),...data}),createWorkflow:require('../web/runtime/engine')}
 vm.runInNewContext(fs.readFileSync(require.resolve('../web/home.js'),'utf8'),context)
 const g=context.buildGraph(d)
 const {createAgent,deploymentSpec}=require('../web/runtime/remote')
 assert.deepEqual(deploymentSpec(g).requirements,[])
 const item=(title,days,id)=>'<item><title>'+title+' - Daily</title><source>Daily</source><pubDate>'+new Date(Date.now()-86400000*days).toUTCString()+'</pubDate><link>https://news.google.com/rss/articles/'+id+'</link></item>'
 t.mock.method(global,'fetch',async url=>{
   assert.equal(new URL(url).searchParams.get('q'),'financial markets when:7d')
   return new Response('<rss><channel>'+item('Earlier',2,1)+item('Earlier',1,2)+item('Stale',8,3)+item('Stocks &amp; bonds',0,4)+'</channel></rss>')
 })
 const {answer}=await createAgent(g,{}).chat(d.sample)
 assert.match(answer,/^1\. Stocks & bonds/)
 assert.match(answer,/Daily .* UTC/)
 assert.equal(answer.match(/Earlier/g).length,1)
 assert.doesNotMatch(answer,/Stale/)
 assert.equal(context.createWorkflow.checkExpectation(d.tests[0],answer),'Pass')
})
test('empty news feeds and offline services never produce invented headlines',async t=>{
 const {newsSearch}=require('../web/runtime/remote')
 const signal=new AbortController().signal
 const mock=t.mock.method(global,'fetch',async()=>new Response('<rss><channel></channel></rss>'))
 assert.match((await newsSearch('Markets',signal)).answer,/No headlines found/)
 mock.mock.mockImplementation(async()=>new Response('',{status:503}))
 await assert.rejects(newsSearch('Markets',signal),/unavailable/)
})

test('a request that needs several lookup tools gets one agent with all of them',()=>{
 const context={...builder,make:(type,x,y,data)=>({type,x,y,id:crypto.randomUUID(),...(type==='tool'?{table:'Adult | £8\nChild | Free'}:{}),...data}),provider:()=>'On device',createWorkflow:require('../web/runtime/engine')}
 vm.runInNewContext(fs.readFileSync(require.resolve('../web/home.js'),'utf8'),context)
 const d=context.proposeBuild('A travel helper that answers questions about trips')
 assert.equal([...d.steps].filter(k=>k!=='AI response').sort().join('/'),'Currency/Date and time/Weather')
 const g=context.buildGraph({...d,model:'device:test'})
 const agents=g.nodes.filter(n=>n.type==='agent')
 assert.equal(agents.length,1)
 assert.equal(agents[0].toolMode,'Automatic')
 const tools=g.nodes.filter(n=>n.type==='tool')
 assert.equal(tools.map(t=>t.value).sort().join('/'),'Currency/Date and time/Weather')
 assert.ok(tools.every(t=>g.edges.some(e=>e[0]===t.id&&e[1]===agents[0].id)&&t.table===undefined))
 // A single lookup still becomes its own step before the writer.
 assert.equal(context.proposeBuild('Tell me the weather and summarize it').steps.join('/'),'Weather/AI response')
})
test('a request to write an email is not delivery; sending, notifying or posting to someone is',()=>{
 const delivers=g=>builder.setupGaps(g).includes('Automatic delivery to another person')
 for(const g of ['Answer refund questions and draft a polite reply email','Write a marketing email for our launch','Translate the email into French','Reply to the email the customer sent','Write a blog post on the topic'])assert.equal(delivers(g),false,g)
 for(const g of ['Summarise each ticket and email it to the support lead','Email the weekly report to my manager','Send a daily digest to the team','Notify me when a contract is uploaded','Post the summary to Teams','Forward urgent messages to my manager'])assert.equal(delivers(g),true,g)
})
test('everyday ways to ask for a check add an approval step, and what the draft cannot do is named',()=>{
 const goal='Read my customer emails, write a polite reply to each one and let me check it before it is sent.'
 assert.equal(builder.proposeBuild(goal).review,true)
 const gaps=builder.setupGaps(goal)
 assert.ok(gaps.includes('Reading your mailbox')&&gaps.includes('Automatic delivery to another person'),gaps.join())
 for(const g of ['Write a reply, but ask me first','Draft posts and wait for me to approve','I want to read each answer before it is sent'])assert.equal(builder.proposeBuild(g).review,true,g)
 for(const g of ['Tell me what to check before the trip','Let me know which day is best','Summarise articles so I can read them quickly','Write a marketing email for our launch','Translate this without review'])assert.equal(builder.proposeBuild(g).review,false,g)
 for(const g of ['Write a marketing email for our launch','Translate the email into French','Connect to Gmail and summarise my inbox'])assert.ok(!builder.setupGaps(g).includes('Reading your mailbox'),g)
 assert.match(builder.gapNotice(['Gmail connection'],false),/Keys & connections → Accounts/)
})
test('the draft names the project and a lone agent from the request, not a generic Writer',()=>{
 const context={...builder,make:(type,x,y,data)=>({type,x,y,id:crypto.randomUUID(),...data}),createWorkflow:require('../web/runtime/engine')}
 vm.runInNewContext(fs.readFileSync(require.resolve('../web/home.js'),'utf8'),context)
 assert.equal(context.goalTitle('I want an agent that writes LinkedIn posts from my notes. Keep them short.'),'Writes LinkedIn posts from my notes')
 assert.equal(context.goalTitle('Summarise long customer emails into three bullet points for the team'),'Summarise long customer emails')
 assert.equal(context.goalTitle('Create a bot to translate menus, then check prices'),'Translate menus')
 assert.equal(context.goalTitle(''),'')
 assert.equal(context.goalTitle('Help my small bakery answer customer emails about orders and allergens'),'Help my small bakery answer customer emails')
 assert.equal(context.goalTitle('Help me write cover letters'),'Write cover letters')
 const d=context.proposeBuild('Rewrite product descriptions in a friendly tone')
 assert.equal(d.name,'Rewrite product descriptions')
 const agents=context.buildGraph({...d,model:'device:test'}).nodes.filter(n=>n.type==='agent')
 assert.equal(agents.length,1)
 assert.equal(agents[0].name,d.name)
 // Writing from notes gets a writer that uses them, named for the request.
 const notes=context.proposeBuild('I want an agent that writes LinkedIn posts from my notes')
 assert.equal(notes.steps.join('/'),'Search notes/AI response')
 assert.equal(notes.name,'Writes LinkedIn posts from my notes')
})
