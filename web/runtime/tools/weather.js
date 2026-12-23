// Built-in tool module, loaded by web/runtime/tools/index.js. It receives the helpers shared by the modules before it
// and returns {shared, tools}: helpers for later modules and the engine, and tool definitions by name.
function toolWeather(kit){
// Weather: reads places, days and units from a question and asks Open-Meteo. The engine plans Weather lookups; Date and time,
// Table and Currency reuse its text and place helpers.
// Weather questions become places, days and units. A model may supply them; otherwise they come from the user's words.
const termRe=list=>new RegExp('(?<![\\p{L}\\p{N}])(?:'+list+')(?![\\p{L}\\p{N}])','giu')
const weatherTopic=termRe("weather|wheather|weater|wether|forecast|forcast|temperatures?|temps?|conditions|climate|rain(?:ing|y|fall)?|snow(?:ing|y|fall)?|sunny|sunshine|sun|cloudy|clouds?|windy|wind|storms?|stormy|thunder(?:storms?)?|umbrella|jacket|coat|hot|cold|warm|chilly|freezing|humid(?:ity)?|uv(?: index)?|index|chance|precipitation|outside|wetter|m[ée]t[ée]o|tiempo|clima|tempo")
const weatherTimes=termRe("right now|at the moment|currently|now|today|tonight|later|overnight|at night|day after tomorrow|tomorrow|(?:this |in the |tomorrow )?(?:morning|afternoon|evening|night)|(?:this |next |coming |on |on this |over the )?(?:week ?end|weekend|week|monday|tuesday|wednesday|thursday|friday|saturday|sunday)|(?:for |over )?(?:the )?(?:next|coming|following) (?:few|\\d{1,2}) days|in \\d{1,2} days|yesterday|last (?:night|week)|(?:on )?(?:the )?\\d{1,2}(?:st|nd|rd|th)? (?:of )?(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*|(?:on )?(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]* \\d{1,2}(?:st|nd|rd|th)?|(?:on )?\\d{4}-\\d{2}-\\d{2}|heute|übermorgen|morgen|gestern|wochenende|aujourd['’]hui|après-demain|demain|ce soir|hier|hoy|pasado mañana|mañana|ayer|hoje|amanhã|ontem|oggi|domani|stasera|ieri")
const weatherUnits=termRe("(?:in |using )?(?:fahrenheit|celsius|centigrade|imperial|metric)|°\\s?[fc]")
const weatherFiller=termRe("what['’]s|whats|what|how['’]s|hows|how|is|are|was|it['’]s|its|it|will|would|be|the|a|an|there|do|does|did|i['’]m|i|need|should|shall|wear|bring|pack|take|like|going|gonna|check|tell|show|give|get|find|look|up|me|my|us|we|please|pls|thanks?|thank you|can|could|you|hi|hello|hey|current|good|day|days|for|picnic|any|much|so|very|near|here|location|local|area|if|about|of|on|at|in|to|quel|quelle|fait-il|fait|il|quel temps|wie|ist|das|qué|que|tal|hace|el|la|le|les|der|die|es|wird|va|il fera|fera")
const weatherDays=['sunday','monday','tuesday','wednesday','thursday','friday','saturday']
const weatherMonths=['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec']
function weatherWhen(text){
 const t=String(text).toLowerCase(),has=list=>termRe(list).test(t)
 if(has('yesterday|last night|last week|gestern|hier|ayer|ontem|ieri')||/昨日|昨天|어제/.test(t))return {past:true}
 let m=t.match(/\bin (\d{1,2}) days\b/)
 if(m)return {offsets:[+m[1]]}
 m=t.match(/\b(?:next|coming|following) (\d{1,2}) days\b/)
 if(m)return {offsets:[...Array(+m[1]).keys()]}
 if(has('next few days|coming days'))return {offsets:[0,1,2]}
 if(has('day after tomorrow|übermorgen|après-demain|pasado mañana'))return {offsets:[2]}
 if(has('(?:this|next|coming) week|week ahead|7 days|seven days|nächste woche|semaine prochaine|próxima semana'))return {offsets:[0,1,2,3,4,5,6]}
 if(has('week ?end|wochenende|fin de semana|fim de semana'))return {weekend:true}
 m=t.match(/\b(\d{4})-(\d{2})-(\d{2})\b/)
 if(m)return {date:m[1]+'-'+m[2]+'-'+m[3]}
 m=t.match(/\b(\d{1,2})(?:st|nd|rd|th)? (?:of )?(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*/)||t.match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]* (\d{1,2})(?:st|nd|rd|th)?\b/)
 if(m){const [day,month]=isNaN(m[1])?[m[2],m[1]]:[m[1],m[2]];return {monthDay:[weatherMonths.indexOf(month)+1,+day]}}
 const day=weatherDays.findIndex(d=>has(d))
 if(day>=0)return {weekday:day}
 if(has('tomorrow|morgen|demain|mañana|amanhã|domani')||/明日|明天|내일/.test(t))return {offsets:[1]}
 return {offsets:[0],current:true}
}
// Model replies name a day from a fixed list. Anything else falls back to the user's words.
function weatherWhenFrom(choice,text){
 const c=String(choice||'').toLowerCase().trim()
 if(['now','today','tonight'].includes(c))return {offsets:[0],current:true}
 if(c==='tomorrow')return {offsets:[1]}
 if(c==='day after tomorrow')return {offsets:[2]}
 if(c==='weekend')return {weekend:true}
 if(c==='next 7 days')return {offsets:[0,1,2,3,4,5,6]}
 if(c==='past')return {past:true}
 if(weatherDays.includes(c))return {weekday:weatherDays.indexOf(c)}
 return weatherWhen(text)
}
function weatherPlaces(text){
 let s=String(text).normalize('NFC').replace(/\s+/g,' ').trim()
 const cjk=s.match(/^(.*?)(?:の|的)?\s*(?:天気|天气|気温|气温|날씨)/u)
 if(cjk){
   const place=cjk[1].replace(/明日|明天|今日|今天|내일|오늘|の|的/gu,' ').trim()
   return place?[place]:[]
 }
 // A model's request can carry dates: "Singapore from 2026-12-28 to 2027-01-01". They are not part of the place.
 s=s.replace(/(?:\b(?:from|between|on|until|till|to|and|through)\s+)?\b\d{4}-\d{2}-\d{2}\b/gi,' ')
 s=s.replace(weatherUnits,' ').replace(weatherTimes,' ').replace(/\s+/g,' ')
 // The place usually follows the last preposition, up to the end of that clause.
 let tail=null
 for(const m of s.matchAll(/(?<![\p{L}\p{N}])(?:in|for|at|near|around|to|à|au|en|im|nach|para|em)\s+/giu))tail=s.slice(m.index+m[0].length)
 const clean=v=>v.split(/[;!?]|,\s*(?=(?:what|how|should|do|does|is|are|will|can|could|and|please|thanks?|thank you|isn['’]t|aren['’]t|won['’]t|right|eh)\b)|(?<!\bst)\.\s/i)[0]
   .replace(weatherTopic,' ').replace(weatherFiller,' ').replace(/\s+/g,' ').replace(/^[\s,.:'’-]+|[\s,:'’-]+$/g,'').trim()
 // Without a preposition or a weather word, a long message is not naming a place ("tell me a joke").
 if(tail==null&&!new RegExp(weatherTopic.source,'iu').test(s)&&s.split(' ').length>4)return []
 const place=[tail,s].filter(v=>v!=null).map(clean).find(Boolean)||''
 const parts=place.split(/\s+(?:and|&|vs\.?|versus|or|und|et|y|e)\s+/i).map(p=>p.trim()).filter(Boolean)
 if(!parts.length||parts.length>3||parts.some(p=>p.split(' ').length>4||p.length>60))return []
 return parts
}
const weatherAliases={bangalore:'Bengaluru',nyc:'New York',ny:'New York','new york city':'New York',la:'Los Angeles',sf:'San Francisco',dc:'Washington, District of Columbia','washington dc':'Washington, District of Columbia','washington d.c.':'Washington, District of Columbia',bombay:'Mumbai',calcutta:'Kolkata',madras:'Chennai',peking:'Beijing',saigon:'Ho Chi Minh City',kiev:'Kyiv'}
const regionAliases={uk:'gb','u.k':'gb',britain:'gb','great britain':'gb',england:'england',scotland:'scotland',wales:'wales',usa:'us','u.s':'us','u.s.a':'us',america:'us','united states':'us','united states of america':'us',uae:'ae',holland:'nl',russia:'ru'}
const fold=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/\./g,'').trim()
// "Netherlands" matches "The Netherlands".
const regionKey=s=>fold(s).replace(/^the\s+/,'')
function inRegion(p,region){
 const key=regionAliases[regionKey(region)]||regionKey(region)
 return [p.country,p.country_code,p.admin1,p.admin2,p.admin3].map(regionKey).includes(key)
}
async function weatherPlace(raw,get){
 let text=String(raw).trim()
 text=weatherAliases[fold(text)]||text
 const [name,...regions]=text.split(/\s*,\s*/).filter(Boolean)
 const named=weatherAliases[fold(name)]||name
 const words=named.split(' '),tries=[[named,regions]]
 // "Sydney Australia" has no comma: try trailing words as the region.
 for(let k=words.length-1;k>=1;k--)tries.push([words.slice(0,k).join(' '),[words.slice(k).join(' '),...regions]])
 for(const [n,r] of tries.slice())if(/^st\.?\s/i.test(n))tries.splice(tries.indexOf(tries.find(t=>t[0]===n))+1,0,[n.replace(/^st\.?\s/i,'Saint '),r])
 for(const [n,r] of tries.slice(0,5)){
   const results=(await get('https://geocoding-api.open-meteo.com/v1/search?count=10&name='+encodeURIComponent(n))).results||[]
   const found=results.filter(p=>r.every(region=>inRegion(p,region)))
   if(found.length){
     const place=found[0]
     // Name other large places with the same name when the user gave no region.
     const others=r.length?[]:results.filter(p=>p!==place&&fold(p.name)===fold(place.name)&&(p.population||0)>=100000&&(p.country_code!==place.country_code||p.admin1!==place.admin1)).slice(0,2)
     return {place,others}
   }
 }
 // A landmark or district is not in the place index ("Central Park, New York"). Use the city after the comma
 // when it is a large town of exactly that name. Country names and codes never count ("UK" is also a village in Russia).
 const city=regions.at(-1),wanted=weatherAliases[fold(city)]||city
 if(city&&!regionAliases[fold(city)]&&fold(city).length>3){
   const results=(await get('https://geocoding-api.open-meteo.com/v1/search?count=10&name='+encodeURIComponent(wanted))).results||[]
   const place=results.find(p=>/^PPL/.test(p.feature_code||'')&&(p.population||0)>=50000&&fold(p.name)===fold(wanted.split(',')[0]))
   if(place)return {place,others:[]}
 }
 return null
}
const weatherCodes={0:'clear sky',1:'mainly clear',2:'partly cloudy',3:'overcast',45:'fog',48:'freezing fog',51:'light drizzle',53:'drizzle',55:'heavy drizzle',56:'freezing drizzle',57:'freezing drizzle',61:'light rain',63:'rain',65:'heavy rain',66:'freezing rain',67:'freezing rain',71:'light snow',73:'snow',75:'heavy snow',77:'snow grains',80:'light showers',81:'showers',82:'heavy showers',85:'snow showers',86:'heavy snow showers',95:'thunderstorms',96:'thunderstorms with hail',99:'thunderstorms with hail'}
const placeName=p=>[...new Set([p.name,p.admin1,p.country].filter(Boolean))].join(', ')
function weatherIndices(when,dates){
 const dow=d=>new Date(d+'T12:00:00Z').getUTCDay()
 if(when.offsets)return when.offsets
 if(!dates?.length)return when.weekend?[]:[]
 if(when.weekday!=null){const i=dates.slice(0,7).findIndex(d=>dow(d)===when.weekday);return i<0?[]:[i]}
 if(when.weekend){
   const i=dates.slice(0,7).findIndex(d=>dow(d)===6||dow(d)===0)
   return i<0?[]:dow(dates[i])===0?[i]:[i,i+1]
 }
 if(when.date){const i=dates.indexOf(when.date);return i<0?[]:[i]}
 if(when.monthDay){const i=dates.findIndex(d=>+d.slice(5,7)===when.monthDay[0]&&+d.slice(8,10)===when.monthDay[1]);return i<0?[]:[i]}
 return [0]
}
async function weatherReport(place,others,when,units,get){
 const imperial=units?units==='fahrenheit':['US','LR','MM'].includes(place.country_code)
 const data=await get('https://api.open-meteo.com/v1/forecast?timezone=auto&forecast_days=16'+
   '&current=temperature_2m,apparent_temperature,relative_humidity_2m,precipitation,weather_code,wind_speed_10m'+
   '&daily=weather_code,temperature_2m_min,temperature_2m_max,precipitation_probability_max,precipitation_sum,wind_speed_10m_max,uv_index_max'+
   (imperial?'&temperature_unit=fahrenheit&wind_speed_unit=mph&precipitation_unit=inch':'')+
   '&latitude='+Number(place.latitude)+'&longitude='+Number(place.longitude))
 const deg=imperial?' °F':' °C',speed=imperial?' mph':' km/h',rainUnit=imperial?' in':' mm'
 const d=data.daily||{},dates=d.time
 const indices=weatherIndices(when,dates).filter(i=>i>=0&&i<16)
 const city=placeName(place),lines=[city]
 const c=data.current||{}
 if(when.current&&Number.isFinite(c.temperature_2m)){
   const parts=[c.temperature_2m+deg+(Number.isFinite(c.apparent_temperature)&&Math.abs(c.apparent_temperature-c.temperature_2m)>=2?' (feels like '+c.apparent_temperature+deg+')':'')]
   if(weatherCodes[c.weather_code])parts.push(weatherCodes[c.weather_code])
   if(Number.isFinite(c.relative_humidity_2m))parts.push('humidity '+c.relative_humidity_2m+'%')
   if(Number.isFinite(c.wind_speed_10m))parts.push('wind '+c.wind_speed_10m+speed)
   lines.push('Current'+(c.time?' ('+c.time.replace('T',' ')+' local time)':'')+': '+parts.join(', '))
 }
 for(const i of indices){
   const low=d.temperature_2m_min?.[i],high=d.temperature_2m_max?.[i]
   if(!Number.isFinite(low)||!Number.isFinite(high))continue
   const date=dates?.[i]&&new Date(dates[i]+'T12:00:00Z')
   const day=date&&date.toLocaleDateString('en-GB',{weekday:'short',day:'numeric',month:'short',timeZone:'UTC'}).replace(',','')
   const label=i===0?'Today'+(day?' ('+day+')':''):i===1?'Tomorrow'+(day?' ('+day+')':''):day||'Day '+(i+1)
   const parts=[low+' to '+high+deg]
   if(weatherCodes[d.weather_code?.[i]])parts.push(weatherCodes[d.weather_code[i]])
   if(Number.isFinite(d.precipitation_probability_max?.[i]))parts.push(d.precipitation_probability_max[i]+'% chance of precipitation'+(d.precipitation_sum?.[i]>0?' ('+d.precipitation_sum[i]+rainUnit+')':''))
   if(Number.isFinite(d.wind_speed_10m_max?.[i]))parts.push('wind up to '+d.wind_speed_10m_max[i]+speed)
   if(Number.isFinite(d.uv_index_max?.[i]))parts.push('UV '+Math.round(d.uv_index_max[i]))
   lines.push(label+': '+parts.join(', '))
 }
 if(lines.length===1)throw Error('Open-Meteo returned no weather data for '+city+'. Try again later.')
 if(others.length)lines.push('Other places with this name: '+others.map(placeName).join('; ')+'. Add the state or country to choose one.')
 return {city,temperature:c.temperature_2m,wind:c.wind_speed_10m,answer:lines.join('\n')}
}
// input is the user's words, or {places,when,units,text} from a model.
async function weatherLookup(input,get){
 const text=typeof input==='string'?input:String(input.text||'')
 const clarify=answer=>({weatherClarification:true,answer})
 const places=(typeof input==='string'?weatherPlaces(text):(input.places||[]).map(p=>String(p).trim()).filter(Boolean)).slice(0,3)
 const when=typeof input==='string'?weatherWhen(text):weatherWhenFrom(input.when,text)
 const units=typeof input==='string'?(/fahrenheit|°\s?f\b/i.test(text)?'fahrenheit':/celsius|centigrade|°\s?c\b/i.test(text)?'celsius':''):['fahrenheit','celsius'].includes(input.units)?input.units:''
 if(when.past)return clarify('I can only check current conditions and forecasts up to 16 days ahead. Which city and day would you like?')
 if(when.offsets&&when.offsets.some(i=>i>15))return clarify('Forecasts go up to 16 days ahead. Which city and day would you like?')
 if(!places.length)return clarify('Which city should I check? Try "Bristol, UK" or "New York".')
 const reports=[],missing=[]
 for(const name of places){
   const found=await weatherPlace(name,get)
   if(!found){missing.push(name);continue}
   reports.push(await weatherReport(found.place,found.others,when,units,get))
 }
 if(!reports.length)return clarify('I could not find '+(missing.length===1?'"'+missing[0]+'"':'those places')+'. Please enter the city and country, for example "Bristol, UK".')
 const answer=reports.map(r=>r.answer).join('\n\n')+(missing.length?'\n\nNot found: '+missing.join(', ')+'. Add the country to the city name.':'')+' [Open-Meteo]'
 return {...reports[0],places:reports.map(r=>r.city),answer}
}
return {
 shared:{fold,weatherDays,weatherMonths,weatherPlace,placeName,weatherPlaces,weatherLookup},
 tools:{

 }
}
}
if(typeof module!=='undefined')module.exports=toolWeather
