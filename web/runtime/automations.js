// Automations start a deployed agent by itself: a schedule, a new file or email, or a chat app. Each type is one entry
// here; a new type adds an entry, an editor in Studio (deploy.js) and the runtime that starts it. The deployment keeps
// them in the lists the runtime starts: schedules (schedules.js), triggers (triggers.js) and channels (channels.js).
// A local deployment adds its webhook, which has a secret address of its own.
if(typeof channelKinds!=='object'&&typeof require==='function')var {channelKinds}=require('./channels')
const automationTypes=[
 {id:'schedule',list:'schedules',icon:'Clock',title:'Schedule',what:'Runs at set times with a fixed message.'},
 {id:'folder',list:'triggers',match:{kind:'folder'},icon:'FolderOpen',title:'New file in a folder',what:'Starts when a file arrives in a folder.'},
 {id:'email',list:'triggers',match:{kind:'email'},icon:'Mail',title:'New email',what:'Starts when an email arrives.'},
 ...Object.entries(channelKinds).map(([kind,c])=>({id:kind,list:'channels',match:{kind},icon:'MessageSquare',title:c.title,what:'People chat with it in '+c.title+'.',server:!!c.webhook})),
 {id:'webhook',icon:'Zap',title:'Webhook',what:'Scripts and tools on this computer start a run with a POST request.',local:true}
]
const automationRuns=['schedules','triggers','channels']
function automationType(list,item){return automationTypes.find(t=>t.list===list&&Object.entries(t.match||{}).every(([k,v])=>item?.[k]===v))}
// One flat list, [{type, ...item}], from a project or a deployment's lists.
function automationsOf(source){
 return automationRuns.flatMap(list=>(source?.[list]||[]).map(item=>({type:automationType(list,item)?.id,...item})).filter(a=>a.type))
}
// The lists the runtime starts, from a flat list. A list left empty is dropped.
function automationLists(flat){
 const out={}
 for(const a of flat||[]){
   const t=automationTypes.find(x=>x.id===a.type)
   if(!t?.list)continue
   const {type,...item}=a
   ;(out[t.list]||=[]).push({...item,...t.match})
 }
 return out
}
// What people on the chat page see: what starts the agent, never folders, addresses, messages or who may chat.
function automationNotes(project,{webhook}={}){
 const days=['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday']
 const when=s=>s.every==='hours'?'Runs every '+(Number(s.hours)>1?s.hours+' hours':'hour'):s.every==='week'?'Runs every '+days[Number(s.day)||0]+' at '+s.at:s.every==='weekday'?'Runs Monday to Friday at '+s.at:'Runs every day at '+s.at
 const notes=automationsOf(project).map(a=>a.type==='schedule'?when(a):a.type==='folder'?'Starts when a file arrives in a folder':a.type==='email'?'Starts when an email arrives':'Answers in '+automationTypes.find(t=>t.id===a.type).title)
 if(webhook)notes.push('Starts from a webhook')
 return [...new Set(notes)].slice(0,20)
}
if(typeof module!=='undefined')module.exports={automationTypes,automationType,automationsOf,automationLists,automationNotes}
