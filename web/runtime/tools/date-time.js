// Built-in tool module, loaded by web/runtime/tools/index.js. It receives the helpers shared by the modules before it
// and returns {shared, tools}: helpers for later modules and the engine, and tool definitions by name.
function toolDateTime(kit){
const {weatherDays,weatherMonths,fold,weatherPlace,placeName,groundedPlaces}=kit
// Date and time: the current time anywhere, converting a time between places, days between dates, adding to a date and weekdays.
// It uses the time zone data built into the browser or Node. Cities without their own zone name are found with the weather geocoder.
const zoneAbbreviations={utc:'UTC',gmt:'UTC',z:'UTC',est:'America/New_York',edt:'America/New_York',et:'America/New_York',eastern:'America/New_York',cst:'America/Chicago',cdt:'America/Chicago',ct:'America/Chicago',central:'America/Chicago',
 mst:'America/Denver',mdt:'America/Denver',mt:'America/Denver',mountain:'America/Denver',pst:'America/Los_Angeles',pdt:'America/Los_Angeles',pt:'America/Los_Angeles',pacific:'America/Los_Angeles',bst:'Europe/London',
 cet:'Europe/Paris',cest:'Europe/Paris',eet:'Europe/Athens',eest:'Europe/Athens',ist:'Asia/Kolkata',jst:'Asia/Tokyo',kst:'Asia/Seoul',aest:'Australia/Sydney',aedt:'Australia/Sydney',sgt:'Asia/Singapore',hkt:'Asia/Hong_Kong',nzst:'Pacific/Auckland',nzdt:'Pacific/Auckland'}
const localZone=()=>Intl.DateTimeFormat().resolvedOptions().timeZone||'UTC'
function zoneNamed(key){
 const zones=typeof Intl.supportedValuesOf==='function'?Intl.supportedValuesOf('timeZone'):[]
 return zones.find(z=>fold(z)===key||fold(z.split('/').pop().replace(/_/g,' '))===key)
}
async function timeZoneOf(place,get){
 const raw=String(place||'').trim().replace(/\s+time$/i,'')
 const key=fold(raw)
 if(!key||/^(?:here|local|my time|my time zone|me|now)$/.test(key))return {zone:localZone(),name:'Local time ('+localZone().replace(/_/g,' ')+')'}
 if(zoneAbbreviations[key])return {zone:zoneAbbreviations[key],name:raw.toUpperCase()}
 const zone=zoneNamed(key)
 if(zone)return {zone,name:zone.split('/').pop().replace(/_/g,' ')}
 const found=await weatherPlace(raw,get)
 if(!found?.place?.timezone)return null
 return {zone:found.place.timezone,name:placeName(found.place)}
}
function zoneOffset(zone,ms){
 const p=Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:zone,hourCycle:'h23',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit'}).formatToParts(ms).map(x=>[x.type,x.value]))
 return Date.UTC(+p.year,p.month-1,+p.day,+p.hour,+p.minute,+p.second)-Math.floor(ms/1000)*1000
}
// The instant when a wall clock in zone shows this date and time.
function wallClock(zone,date,hour,minute){
 const [y,m,d]=date.split('-').map(Number),guess=Date.UTC(y,m-1,d,hour,minute)
 let ms=guess-zoneOffset(zone,guess)
 ms=guess-zoneOffset(zone,ms)
 return ms
}
const showTime=(zone,ms)=>new Intl.DateTimeFormat('en-GB',{timeZone:zone,weekday:'short',day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit',timeZoneName:'shortOffset'}).format(ms)
const isoDay=(zone,ms=Date.now())=>new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'}).format(ms)
const showDay=iso=>new Date(iso+'T12:00:00Z').toLocaleDateString('en-GB',{weekday:'long',day:'numeric',month:'long',year:'numeric',timeZone:'UTC'})
const dayNumber=iso=>Math.round(Date.parse(iso+'T00:00:00Z')/86400000)
const holidays={christmas:[12,25],'christmas day':[12,25],'christmas eve':[12,24],'new year':[1,1],"new year's day":[1,1],'new years day':[1,1],"new year's eve":[12,31],halloween:[10,31],"valentine's day":[2,14],'valentines day':[2,14],'independence day':[7,4]}
// Reads one date: 2026-12-25, 25 December 2026, December 25, 25/12/2026, today, tomorrow, next Friday, Christmas. Future dates without a year are the next one.
function parseDay(text,today){
 const t=fold(text).replace(/(\d)(?:st|nd|rd|th)\b/g,'$1').replace(/,/g,' ').replace(/\s+/g,' ').trim()
 if(!t)return null
 if(/^(?:today|now)$/.test(t))return today
 const shift=(iso,days)=>new Date(Date.parse(iso+'T12:00:00Z')+days*86400000).toISOString().slice(0,10)
 if(t==='tomorrow')return shift(today,1)
 if(t==='yesterday')return shift(today,-1)
 let m=t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/)
 if(m)return check(+m[1],+m[2],+m[3])
 m=t.match(/^(\d{1,2})[/.](\d{1,2})[/.](\d{2,4})$/)
 if(m){
   const [a,b,y]=[+m[1],+m[2],+m[3]<100?2000+ +m[3]:+m[3]]
   if(a<=12&&b<=12&&a!==b)return {ambiguous:true}
   return a>12?check(y,b,a):check(y,a,b)
 }
 const month=s=>weatherMonths.indexOf(s.slice(0,3))+1
 m=t.match(/^(?:on )?(\d{1,2}) (?:of )?([a-z]{3,9})(?: (\d{4}))?$/)||t.match(/^(?:on )?([a-z]{3,9}) (\d{1,2})(?: (\d{4}))?$/)
 if(m){
   const [day,name]=isNaN(m[1])?[+m[2],m[1]]:[+m[1],m[2]]
   if(month(name)>0)return withYear(month(name),day,m[3])
 }
 m=t.match(/^(?:on |this |next |coming )?(monday|tuesday|wednesday|thursday|friday|saturday|sunday)$/)
 if(m){
   const now=new Date(today+'T12:00:00Z').getUTCDay(),target=weatherDays.indexOf(m[1])
   return shift(today,((target-now+7)%7)||7)
 }
 const holiday=holidays[t.replace(/^(?:next |this )/,'')]
 if(holiday)return withYear(holiday[0],holiday[1])
 return null
 function check(y,mo,d){
   const iso=y+'-'+String(mo).padStart(2,'0')+'-'+String(d).padStart(2,'0')
   return new Date(iso+'T00:00:00Z').toISOString().slice(0,10)===iso?iso:null
 }
 function withYear(mo,d,year){
   if(year)return check(+year,mo,d)
   const y=+today.slice(0,4),iso=check(y,mo,d)
   return iso&&iso<today?check(y+1,mo,d):iso
 }
}
function parseClock(text){
 const m=String(text||'').toLowerCase().match(/^(\d{1,2})(?:[:.h](\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)?$/)
 if(!m)return /^noon$/.test(text)?[12,0]:/^midnight$/.test(text)?[0,0]:null
 let h=+m[1];const min=+(m[2]||0)
 if(m[3]){if(h>12)return null;h=h%12+(m[3][0]==='p'?12:0)}
 return h<24&&min<60?[h,min]:null
}
const dateWords=/\b(?:time|times|date|dates|day|days|week|weeks|month|months|year|years|hours?|minutes?|clock|o'clock|\d\s*(?:am|pm)|noon|midnight|today|tonight|tomorrow|yesterday|now|ago|until|till|since|zone|monday|tuesday|wednesday|thursday|friday|saturday|sunday|weekend|jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?|christmas|easter|new year)\b/i
const dateTasks=['current time','convert time','days between','add to date','day of week']
const dateUnits=['days','weeks','months','years','hours','minutes']
async function dateTime(input,get){
 const ask=answer=>({clarification:true,answer})
 const task=dateTasks.includes(input.task)?input.task:''
 const places=(input.places||[]).map(p=>String(p).trim()).filter(Boolean).slice(0,4)
 const home=localZone(),today=isoDay(home)
 if(task==='current time'){
   const zones=places.length?places:['here']
   const lines=[]
   for(const p of zones){
     // "New York, London" lists two cities; "Perth, Australia" is one city with its country.
     const parts=p.split(/\s*,\s*/)
     const list=parts.length>1&&parts.slice(1).every(q=>zoneNamed(fold(q))||zoneAbbreviations[fold(q)])
     const each=list?await Promise.all(parts.map(q=>timeZoneOf(q,get))):[await timeZoneOf(p,get)]
     for(const z of each)lines.push(z?z.name+': '+showTime(z.zone,Date.now()):'Not found: '+p+'. Add the country, for example "Perth, Australia".')
   }
   return {answer:lines.join('\n'),...lines.some(l=>l.startsWith('Not found'))&&{missing:true}}
 }
 if(task==='convert time'){
   const clock=parseClock(input.time)
   if(!clock)return ask('Which time should I convert? Try "3 pm in London to New York".')
   if(places.length<2)return ask('Which two places? Try "3 pm in London to New York".')
   const [from,...to]=await Promise.all(places.map(p=>timeZoneOf(p,get)))
   if(!from||to.some(z=>!z))return ask('I could not find one of those places. Add the country, for example "Perth, Australia".')
   const day=input.date&&parseDay(input.date,isoDay(from.zone))
   if(day?.ambiguous)return ask('Is that day/month or month/day? Write the date like 2026-03-04.')
   const ms=wallClock(from.zone,day||isoDay(from.zone),clock[0],clock[1])
   return {answer:[from.name+': '+showTime(from.zone,ms),...to.map(z=>z.name+': '+showTime(z.zone,ms))].join('\n')}
 }
 if(task==='days between'){
   const a=parseDay(input.date||'today',today),b=parseDay(input.date2||'today',today)
   if(a?.ambiguous||b?.ambiguous)return ask('Is that day/month or month/day? Write the date like 2026-03-04.')
   if(!a||!b)return ask('Which dates? Try "How many days until 25 December?" or "days between 2026-01-01 and 2026-03-01".')
   const days=dayNumber(b)-dayNumber(a),n=Math.abs(days)
   const span=n>=730?' (about '+(n/365.2425).toFixed(1).replace(/\.0$/,'')+' years)':n>=14?' ('+(n/7).toFixed(1).replace(/\.0$/,'')+' weeks)':''
   return {answer:showDay(a)+' → '+showDay(b)+': '+n+(n===1?' day':' days')+span+(days<0?', counting backwards':'')}
 }
 if(task==='add to date'){
   const start=parseDay(input.date||'today',today),amount=Number(input.amount),unit=dateUnits.includes(input.unit)?input.unit:'days'
   if(start?.ambiguous)return ask('Is that day/month or month/day? Write the date like 2026-03-04.')
   if(!start||!Number.isFinite(amount)||Math.abs(amount)>100000)return ask('What should I add? Try "90 days from today" or "6 weeks after 2026-03-01".')
   if(['hours','minutes'].includes(unit)){
     const ms=Date.now()+amount*(unit==='hours'?3600000:60000)
     return {answer:'Now '+(amount<0?'minus ':'plus ')+Math.abs(amount)+' '+unit+': '+showTime(home,ms)}
   }
   const d=new Date(start+'T12:00:00Z')
   if(unit==='days'||unit==='weeks')d.setUTCDate(d.getUTCDate()+amount*(unit==='weeks'?7:1))
   else{
     // Months and years keep the day, or use the month's last day (31 January + 1 month = 28 or 29 February).
     const day=d.getUTCDate();d.setUTCDate(1);d.setUTCMonth(d.getUTCMonth()+amount*(unit==='years'?12:1))
     d.setUTCDate(Math.min(day,new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,0)).getUTCDate()))
   }
   const end=d.toISOString().slice(0,10)
   return {answer:showDay(start)+(amount<0?' minus ':' plus ')+Math.abs(amount)+' '+unit+' = '+showDay(end)}
 }
 if(task==='day of week'){
   const day=parseDay(input.date||'today',today)
   if(day?.ambiguous)return ask('Is that day/month or month/day? Write the date like 2026-03-04.')
   if(!day)return ask('Which date? Try "What day is 25 December 2026?"')
   return {answer:showDay(day)}
 }
 return ask('I can tell the time in any city, convert a time between places, count days between dates, add days, weeks or months to a date, and give the day of the week. What would you like?')
}
// Without a model: the common phrasings.
// A planner can reverse a relative offset even while copying the correct
// magnitude and anchor. Reconcile only a single unambiguous source operation.
function alignOffset(query,source){
 const planned=dateFromWords(query)
 if(planned.task!=='add to date'||!planned.amount)return query
 const offsets=source.match(/\b\d+\s*(?:days?|weeks?|months?|years?)\s+(?:before|prior to|after)\b/gi)||[]
 if(offsets.length!==1)return query
 const stated=dateFromWords(offsets[0])
 if(stated.unit!==planned.unit||stated.amount!==-planned.amount)return query
 const today=isoDay(localZone()),anchor=parseDay(planned.date,today)
 const dates=source.match(/\b(?:\d{4}-\d{1,2}-\d{1,2}|\d{1,2}(?:st|nd|rd|th)? [a-z]{3,9},? \d{4}|[a-z]{3,9} \d{1,2}(?:st|nd|rd|th)?,? \d{4})\b/gi)||[]
 if(dates.length!==1||typeof anchor!=='string'||parseDay(dates[0],today)!==anchor)return query
 return offsets[0]+' '+anchor
}
function dateFromWords(text){
 const t=String(text).replace(/[?!.]+$/,'').trim()
 // Number words become digits ("in two weeks", "a fortnight"), so the patterns below read them.
 const numbers={a:1,an:1,one:1,two:2,three:3,four:4,five:5,six:6,seven:7,eight:8,nine:9,ten:10,eleven:11,twelve:12,fifteen:15,twenty:20,thirty:30}
 const low=t.toLowerCase().replace(/\b(?:a |one )?fortnight\b/g,'2 weeks').replace(/\b(an?|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|thirty)\s+(days?|weeks?|months?|years?|hours?|minutes?)\b/g,(w,n,u)=>numbers[n]+' '+u)
 // "add 60 days to 2 December", "subtract 90 days from 1 February 2027": before "until" and "from", which these also contain.
 const arithmetic=low.match(/\b(add|plus|subtract|minus|take)\s+(\d+)\s*(days?|weeks?|months?|years?|hours?|minutes?)\s+(?:to|onto|from|off(?: of)?)\s+(.+)$/)
 if(arithmetic)return {task:'add to date',amount:(/^(?:subtract|minus|take)$/.test(arithmetic[1])?-1:1)*+arithmetic[2],unit:arithmetic[3].replace(/s?$/,'s'),date:arithmetic[4].replace(/^(?:now|today)$/,'')||'today'}
 const between=low.match(/\b(?:days?|weeks?) (?:are there |is it |have passed )?(?:between|from) (.+?) (?:and|to|until|till) (.+)$/)
 if(between)return {task:'days between',date:between[1],date2:between[2]}
 const until=low.match(/\bhow (?:many|long)(?: days?| weeks?)? (?:is it )?(?:until|till|to|before) (.+)$/)||low.match(/\bdays? (?:left )?(?:until|till|to) (.+)$/)
 if(until)return {task:'days between',date:'today',date2:until[1]}
 const since=low.match(/\bhow (?:many|long)(?: days?| weeks?)? (?:has it been )?since (.+)$/)
 if(since)return {task:'days between',date:since[1],date2:'today'}
 const add=low.match(/\b(\d+)\s*(days?|weeks?|months?|years?|hours?|minutes?) (from|after|before|prior to|ago)\b ?(.*)$/)
 if(add){
   const unit=add[2].replace(/s?$/,'s'),sign=/before|prior|ago/.test(add[3])?-1:1
   // "the end of the term on 30 June 2027": the written date in a longer phrase.
   const written=add[4].match(/\d{4}-\d{1,2}-\d{1,2}|\d{1,2}(?:st|nd|rd|th)? [a-z]{3,9},? \d{4}|[a-z]{3,9} \d{1,2}(?:st|nd|rd|th)?,? \d{4}/)?.[0]
   return {task:'add to date',amount:sign*+add[1],unit,date:add[3]==='ago'?'today':(written||add[4].replace(/^(?:now|today)$/,'')||'today')}
 }
 // "in 2 weeks", "2 weeks from now": from today.
 const ahead=low.match(/^(?:(?:the )?date |due )?(?:in|within) (\d+)\s*(days?|weeks?|months?|years?)(?: time)?$/)
 if(ahead)return {task:'add to date',amount:+ahead[1],unit:ahead[2].replace(/s?$/,'s'),date:'today'}
 // "date of next Friday", "when is Wednesday", "by 8 January": the calendar date of a named day.
 const named=low.match(/^(?:(?:what(?:'s| is) )?(?:the )?(?:calendar )?date (?:of|for|on)|when is|by|due(?: by| on)?|on) (.+)$/)
 if(named&&!/\b(?:time|days?|weeks?|months?|years?)\b/.test(named[1]))return {task:'day of week',date:named[1].replace(/^(?:the )/,'')}
 const weekday=low.match(/\bwhat day (?:of the week )?(?:is|was|will be|will|falls on|does)\s+(.+?)(?:\s+(?:fall on|be|on))?$/)
 if(weekday)return {task:'day of week',date:weekday[1].replace(/^it\s*/,'')||'today'}
 const iff=t.match(/\bit'?s\s+(\d{1,2}(?:[:.]\d{2})?\s*(?:am|pm)?|noon|midnight)\s+in\s+(.+?),?\s+what(?:'s| is)? (?:the )?time (?:is it )?in\s+(.+)$/i)
 if(iff&&parseClock(iff[1].trim().toLowerCase()))return {task:'convert time',time:iff[1].trim(),places:[iff[2],...iff[3].split(/\s+and\s+/)]}
 const convert=t.match(/(\d{1,2}(?:[:.]\d{2})?\s*(?:am|pm)?|noon|midnight)\s+(?:in|at)?\s*(.+?)(?:\s+time)?\s+(?:in|to|for)\s+(.+?)(?:\s+time)?$/i)
 if(convert&&parseClock(convert[1].trim().toLowerCase()))return {task:'convert time',time:convert[1].trim(),places:[convert[2],...convert[3].split(/\s*(?:,|and)\s*/)]}
 const now=t.match(/\b(?:what(?:'?s| is)? (?:the )?(?:current |local )?time|time is it|current time|local time|time now|time zone)\b(?:\s+(?:is it\s+)?(?:right now\s+)?(?:in|at|for)\s+(.+))?$/i)||t.match(/^(?:the )?(?:current |local )?time (?:now )?(?:in|at|for) (.+)$/i)
 if(now)return {task:'current time',places:now[1]?now[1].replace(/\s+(?:right )?now$/i,'').split(/\s+and\s+/):[]}
 if(/\bwhat(?:'?s| is) (?:the )?date\b|\btoday'?s date\b|\bwhat day is (?:it|today)\b/.test(low))return {task:'day of week',date:'today'}
 return {task:''}
}
return {
 shared:{localZone,isoDay,showDay,parseDay},
 tools:{
 'Date and time':{
   fields:[],
   description:'the current time in a city, converting a time between places, days between dates, adding to or subtracting from a date and the day of the week',
   summary:'Tells the time in any city, converts a time between places, counts days between dates, adds days, weeks or months to a date and gives the day of the week. Uses this device’s time zone data. City names are looked up with Open-Meteo.',
   schema:{task:{type:'string',enum:dateTasks},places:{type:'array',items:{type:'string'}},time:{type:'string'},date:{type:'string'},date2:{type:'string'},amount:{type:'number'},unit:{type:'string',enum:dateUnits}},
   instruction:()=>'task: one of '+dateTasks.join(', ')+'. places: cities or time zones in English, with the country when the user gave one; for convert time list the starting place first. time: the clock time to convert, such as 15:00. date and date2: YYYY-MM-DD, or today (today is '+isoDay(localZone())+'); for days between, date is the start and date2 the end. amount and unit: what to add, negative to subtract.',
   rules:dateFromWords,alignQuery:alignOffset,
   // The rules read a short request such as "60 days after 2 December 2026" exactly, so a model's tool call is used as written.
   plannerRules:true,
   plannerReady:i=>!!i?.task&&!i.clarification,
   // Shown to a model choosing tools, so its requests come in forms the rules read.
   usage:'"60 days after 2026-12-02", "90 days before 2027-02-01", "12 months after 2026-02-01", "days between 2026-12-02 and 2027-01-15", "what day is 2027-01-15", "date of next Friday", "in 2 weeks", "current time in Tokyo"; one date question per call',
   fromModel(v,text,recent){
     const ruled=dateFromWords(text)
     const places=groundedPlaces(Array.isArray(v.places)?v.places:[],text,recent,[])
     // A message with no number, no place it names and no word about time is not a date question ("tell me a joke"), whatever task the model picked.
     if(!dateTasks.includes(v.task)||!ruled.task&&!places.length&&!/\d|[^\p{Script=Latin}\p{P}\s]/u.test(text)&&!dateWords.test(text))return ruled
     const model={...v,places:places.length?places:ruled.places||[]}
     // When the wording is a phrasing the rules know, they choose the task, which small models often get wrong; the model's places (東京 → Tokyo) are the next try.
     return ruled.task?{...ruled,alternatives:[...(places.length?[{...ruled,places}]:[]),model]}:model
   },
   label:i=>[i.task||'not a date question',...(i.places||[])].join(' · '),
   run:(i,ctx)=>dateTime(i,ctx.get)
 }
 }
}
}
if(typeof module!=='undefined')module.exports=toolDateTime
