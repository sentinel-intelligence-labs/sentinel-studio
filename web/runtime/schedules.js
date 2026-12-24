// Scheduled runs of a deployed agent: checking schedules and timing the next run.
// In the browser and in a deployed agent the runtime files share one scope; in Node each loads what it uses.
// Scheduled runs: a deployed agent can run a fixed message on a schedule, in the computer's or server's time zone
// (set TZ on a server). Each schedule is {name, every: 'day'|'weekday'|'week'|'hours', at: 'HH:MM', day: 0–6 (Sunday
// is 0) for 'week', hours: 1–12 for 'hours', message}. Results go to the transcripts; Action steps can send them on.
function checkSchedules(list){
 if(list==null)return undefined
 if(!Array.isArray(list)||list.length>10)throw Error('Add up to ten schedules.')
 return list.map((s,i)=>{
   if(!s||typeof s!=='object'||!['day','weekday','week','hours'].includes(s.every))throw Error('Choose how often schedule '+(i+1)+' runs.')
   const message=typeof s.message==='string'?s.message.trim():''
   if(!message||message.length>4000)throw Error('Write the message for schedule '+(i+1)+', up to 4,000 characters.')
   const out={name:String(s.name||'').trim().slice(0,60)||'Schedule '+(i+1),every:s.every,message}
   if(s.every==='hours'){
     if(![1,2,3,4,6,8,12].includes(Number(s.hours)))throw Error('Run schedule '+(i+1)+' every 1, 2, 3, 4, 6, 8 or 12 hours.')
     out.hours=Number(s.hours)
   }else{
     if(typeof s.at!=='string'||!/^([01]\d|2[0-3]):[0-5]\d$/.test(s.at))throw Error('Set the time of schedule '+(i+1)+' as HH:MM.')
     out.at=s.at
     if(s.every==='week'){
       if(!Number.isInteger(Number(s.day))||Number(s.day)<0||Number(s.day)>6)throw Error('Choose the weekday of schedule '+(i+1)+'.')
       out.day=Number(s.day)
     }
   }
   return out
 })
}
// The next time a schedule runs after `now`, in milliseconds, in local time.
function nextRun(s,now=Date.now()){
 const at=new Date(now)
 if(s.every==='hours'){
   at.setMinutes(0,0,0)
   do at.setHours(at.getHours()+1);while(at.getHours()%s.hours||at.getTime()<=now)
   return at.getTime()
 }
 const [h,m]=s.at.split(':').map(Number)
 at.setHours(h,m,0,0)
 for(let k=0;k<8;k++){
   const day=at.getDay()
   if(at.getTime()>now&&(s.every==='day'||s.every==='weekday'&&day>0&&day<6||s.every==='week'&&day===s.day))return at.getTime()
   at.setDate(at.getDate()+1);at.setHours(h,m,0,0)
 }
 return at.getTime()
}
// Starts the schedules; run(schedule) does the work. Timers wake at least every six hours, so clock changes and
// daylight saving are picked up. Returns a function that stops them.
function startSchedules(list,run,clock={now:Date.now,setTimeout,clearTimeout}){
 const timers=new Set()
 let stopped=false
 for(const s of list||[]){
   const arm=due=>{
     if(stopped)return
     const t=clock.setTimeout(async()=>{
       timers.delete(t)
       if(clock.now()>=due-1000){
         try{await run(s)}catch(e){console.error('Scheduled run "'+s.name+'" failed: '+(e?.message||e))}
         arm(nextRun(s,Math.max(clock.now(),due)))
       }else arm(due)
     },Math.min(Math.max(due-clock.now(),0),21600000))
     t?.unref?.()
     timers.add(t)
   }
   arm(nextRun(s,clock.now()))
 }
 return ()=>{stopped=true;for(const t of timers)clock.clearTimeout(t);timers.clear()}
}
if(typeof module!=='undefined')module.exports={checkSchedules,nextRun,startSchedules}
