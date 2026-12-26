const test=require('node:test')
const assert=require('node:assert/strict')
const {automationTypes,automationsOf,automationLists,automationNotes}=require('../web/runtime/automations')
const {chatPage}=require('../web/runtime/chat-page')

test('automations are one list over the schedules, triggers and chat apps the runtime starts',()=>{
 assert.ok(['schedule','folder','email','telegram','slack','whatsapp','teams','webhook'].every(id=>automationTypes.some(t=>t.id===id)))
 assert.ok(automationTypes.find(t=>t.id==='whatsapp').server)
 const project={schedules:[{name:'Morning',every:'weekday',at:'08:00',message:'brief'}],triggers:[{name:'Invoices',kind:'folder',folder:'C:\\in',message:'go'},{name:'Mail',kind:'email',service:'google',message:'go'}],channels:[{kind:'telegram',users:['1']}]}
 const flat=automationsOf(project)
 assert.deepEqual(flat.map(a=>a.type),['schedule','folder','email','telegram'])
 assert.deepEqual(automationLists(flat),project)
 assert.deepEqual(automationLists([]),{})
})

test('people on the chat page see what starts the agent, never folders, messages or who may chat',()=>{
 const project={schedules:[{name:'Morning',every:'weekday',at:'08:00',message:'secret brief'}],triggers:[{name:'Invoices',kind:'folder',folder:'C:\\private',message:'go'}],channels:[{kind:'telegram',users:['@alice']}]}
 const notes=automationNotes(project,{webhook:true})
 assert.deepEqual(notes,['Runs Monday to Friday at 08:00','Starts when a file arrives in a folder','Answers in Telegram','Starts from a webhook'])
 assert.doesNotMatch(JSON.stringify(notes),/private|secret|alice/)
 const html=chatPage('local','','Agent',[],['images'],{},null,{tools:[],skills:[],automations:notes})
 assert.match(html,/Runs Monday to Friday at 08:00/)
 assert.match(html,/Runs by itself/)
})
