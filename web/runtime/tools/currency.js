// Built-in tool module, loaded by web/runtime/tools/index.js. It receives the helpers shared by the modules before it
// and returns {shared, tools}: helpers for later modules and the engine, and tool definitions by name.
function toolCurrency(kit){
const {fold,localZone,isoDay,showDay,parseDay}=kit
// Currency: European Central Bank reference rates through Frankfurter (no key, works in browsers). It covers 30 currencies.
const currencies={AUD:'Australian dollar',BRL:'Brazilian real',CAD:'Canadian dollar',CHF:'Swiss franc',CNY:'Chinese yuan',CZK:'Czech koruna',DKK:'Danish krone',EUR:'euro',GBP:'British pound',HKD:'Hong Kong dollar',HUF:'Hungarian forint',IDR:'Indonesian rupiah',ILS:'Israeli shekel',INR:'Indian rupee',ISK:'Icelandic króna',JPY:'Japanese yen',KRW:'South Korean won',MXN:'Mexican peso',MYR:'Malaysian ringgit',NOK:'Norwegian krone',NZD:'New Zealand dollar',PHP:'Philippine peso',PLN:'Polish złoty',RON:'Romanian leu',SEK:'Swedish krona',SGD:'Singapore dollar',THB:'Thai baht',TRY:'Turkish lira',USD:'US dollar',ZAR:'South African rand'}
// Names, longest first so "australian dollar" wins over "dollar". Plain dollar means US dollar, as most people mean.
const currencyNames=Object.entries({'us dollar':'USD','american dollar':'USD','u s dollar':'USD',dollar:'USD',buck:'USD',greenback:'USD','australian dollar':'AUD','aussie dollar':'AUD','canadian dollar':'CAD','new zealand dollar':'NZD','kiwi dollar':'NZD','singapore dollar':'SGD','hong kong dollar':'HKD',
 euro:'EUR','british pound':'GBP','pound sterling':'GBP',sterling:'GBP',pound:'GBP',quid:'GBP','japanese yen':'JPY',yen:'JPY','chinese yuan':'CNY',yuan:'CNY',renminbi:'CNY',rmb:'CNY','indian rupee':'INR',rupee:'INR','swiss franc':'CHF',franc:'CHF',
 'south korean won':'KRW','korean won':'KRW',won:'KRW','brazilian real':'BRL',real:'BRL',reais:'BRL','mexican peso':'MXN','philippine peso':'PHP',peso:'MXN','swedish krona':'SEK',kronor:'SEK',krona:'SEK','norwegian krone':'NOK','danish krone':'DKK',krone:'NOK',kroner:'NOK','icelandic krona':'ISK',
 'schweizer franken':'CHF',franken:'CHF','us-dollar':'USD','britische pfund':'GBP',pfund:'GBP',kronen:'SEK',dolar:'USD',dolares:'USD',dollaro:'USD',dollari:'USD',euros:'EUR',libra:'GBP',libras:'GBP',zloty:'PLN',forint:'HUF',koruna:'CZK',rand:'ZAR','turkish lira':'TRY',lira:'TRY',baht:'THB',ringgit:'MYR',rupiah:'IDR',shekel:'ILS',sheqel:'ILS',leu:'RON',lei:'RON'}).sort((a,b)=>b[0].length-a[0].length)
const currencySymbols=[['美元','USD'],['欧元','EUR'],['英镑','GBP'],['日元','JPY'],['人民币','CNY'],['港币','HKD'],['韩元','KRW'],['ユーロ','EUR'],['ポンド','GBP'],['ドル','USD'],['円','JPY'],['元','CNY'],['원','KRW'],['달러','USD'],['유로','EUR'],['us$','USD'],['a$','AUD'],['c$','CAD'],['nz$','NZD'],['s$','SGD'],['hk$','HKD'],['r$','BRL'],['$','USD'],['€','EUR'],['£','GBP'],['¥','JPY'],['₹','INR'],['₩','KRW'],['₺','TRY'],['₱','PHP'],['zł','PLN'],['฿','THB'],['₪','ILS']]
// Common currencies the rates do not cover, so the answer can say so instead of guessing.
const otherCurrencies={bitcoin:'BTC',btc:'BTC',ethereum:'ETH',naira:'NGN',ruble:'RUB',rouble:'RUB',dirham:'AED',riyal:'SAR',dinar:'KWD','argentine peso':'ARS','chilean peso':'CLP','colombian peso':'COP','egyptian pound':'EGP',hryvnia:'UAH',dong:'VND',taka:'BDT','pakistani rupee':'PKR','new taiwan dollar':'TWD','taiwan dollar':'TWD',shilling:'KES',cedi:'GHS'}
// Finds a currency in a short phrase: a code, a name, a plural or a symbol.
function currencyCode(text){
 const raw=String(text||'').trim()
 const code=raw.toUpperCase().match(/^[A-Z]{3}$/)?.[0]
 if(code)return currencies[code]?code:{unsupported:code}
 const low=fold(raw).replace(/[’']s\b/g,'').replace(/\s+/g,' ')
 for(const [s,c] of currencySymbols)if(low===s||low.startsWith(s))return c
 const key=low.replace(/(?:es|s)$/,'')
 for(const [n,c] of currencyNames)if(key===n||low===n||key===n.replace(/(?:es|s)$/,''))return c
 for(const [n,c] of Object.entries(otherCurrencies))if(key===n||low===n||key===n+'s')return {unsupported:c}
 return null
}
// Every currency mentioned, in order, with where it was said.
const lower=s=>String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').normalize('NFC').replace(/[’']s\b/g,'  ')
function currencyMentions(text){
 const low=' '+lower(text)+' ',found=[]
 const taken=(at,len)=>found.some(f=>at<f.at+f.len&&f.at<at+len)
 const add=(at,len,code)=>{if(!taken(at,len))found.push({at,len,code})}
 for(const m of low.matchAll(/(?<![a-z])([a-z]{3})(?![a-z])/g)){const code=m[1].toUpperCase();if(currencies[code]&&!['try','php'].includes(m[1]))add(m.index,3,code)}
 for(const [n,c] of [...currencyNames,...Object.entries(otherCurrencies).map(([n,c])=>[n,{unsupported:c}])])for(const m of low.matchAll(new RegExp('(?<![a-z])'+n+'(?:e?s)?(?![a-z])','g')))add(m.index,m[0].length,c)
 for(const [s,c] of currencySymbols){let i=-1;while((i=low.indexOf(s,i+1))>=0)add(i,s.length,c)}
 // Codes written in capitals count even when they look like words: "100 TRY to EUR".
 for(const m of (' '+text+' ').matchAll(/(?<![A-Za-z])([A-Z]{3})(?![A-Za-z])/g))if(currencies[m[1]])add(m.index,3,m[1])
 return found.sort((a,b)=>a.at-b.at)
}
// "convert $250 to euros and yen", "how many yen is 100 dollars", "GBP/USD rate on 3 January 2025".
function currencyFromWords(text){
 let t=String(text).replace(/[?!]+$/,'').trim()
 const today=isoDay(localZone())
 let date=''
 const when=t.match(/\b(?:on|as of|for|at)\s+(\d{4}-\d{1,2}-\d{1,2}|\d{1,2}(?:st|nd|rd|th)? [A-Za-z]+,? \d{4}|[A-Za-z]+ \d{1,2}(?:st|nd|rd|th)?,? \d{4}|yesterday)\b/i)||t.match(/\b(\d{4}-\d{2}-\d{2}|yesterday)\b/i)
 if(when){const d=parseDay(when[1],today);if(d&&!d.ambiguous){date=d;t=t.replace(when[0],' ')}}
 const mentions=currencyMentions(t)
 const low=' '+lower(t)+' '
 const num=low.match(/(\d[\d,]*(?:\.\d+)?|\.\d+)\s*(k|m|bn|thousand|million|billion)?\b/)
 let amount=1,at=-1
 if(num){
   amount=Number(num[1].replace(/,/g,''))*({k:1e3,thousand:1e3,m:1e6,million:1e6,bn:1e9,billion:1e9}[num[2]]||1)
   at=num.index
 }
 if(!mentions.length)return {amount,from:'',to:[],date}
 // The currency next to the amount is the one the user has; "how many yen …" names the one they want.
 const asked=low.match(/^\s*how (?:many|much) /),wanted=asked&&mentions[0].at<=asked[0].length+1&&mentions.length>1?mentions[0]:null
 const others=mentions.filter(m=>m!==wanted)
 const from=num?others.reduce((a,b)=>Math.abs(b.at-at)<Math.abs(a.at-at)?b:a):wanted?others[others.length-1]:others[0]
 const to=mentions.filter(m=>m!==from).map(m=>m.code)
 return {amount,from:from.code,to,date}
}
const money=(v,code)=>(Math.abs(v)>=1||v===0?v.toLocaleString('en-US',{minimumFractionDigits:['JPY','KRW','IDR','HUF','ISK'].includes(code)?0:2,maximumFractionDigits:2}):Number(v.toPrecision(4)).toString())+' '+code
async function exchange(input,get){
 const ask=answer=>({clarification:true,answer})
 const covered='The rates cover 30 currencies from the European Central Bank. Which of these should I use: '+Object.keys(currencies).join(', ')+'?'
 const code=c=>typeof c==='string'?currencyCode(c)||(c.length===3?{unsupported:c.toUpperCase()}:null):c
 const from=code(input.from),to=[...new Set((Array.isArray(input.to)?input.to:[input.to]).filter(Boolean).map(code))].slice(0,8)
 const unknown=[from,...to].find(c=>c?.unsupported)
 if(unknown)return ask(unknown.unsupported+' is not available. '+covered)
 if(!from)return ask('Which currency should I convert from? Try "100 USD to EUR" or "how many yen is 50 euros".')
 const targets=to.filter(c=>c&&c!==from)
 if(!targets.length)return ask('Which currency should I convert '+from+' to? Try "100 '+from+' to '+(from==='EUR'?'USD':'EUR')+'".')
 const amount=Number(input.amount??1)
 if(!Number.isFinite(amount)||amount<0||amount>1e15)return ask('Which amount should I convert?')
 const today=isoDay(localZone())
 const day=input.date&&!/^(?:today|latest|now)$/i.test(input.date)?parseDay(input.date,today):null
 if(day?.ambiguous)return ask('Is that day/month or month/day? Write the date like 2025-03-04.')
 if(input.date&&!/^(?:today|latest|now)$/i.test(input.date)&&!day)return ask('Which date? Write it like 2025-03-04.')
 if(day&&day>today)return ask('Rates are only known up to today. Leave out the date for the latest rate.')
 if(day&&day<'1999-01-04')return ask('Rates go back to 4 January 1999.')
 const url='https://api.frankfurter.dev/v1/'+(day||'latest')+'?base='+from+'&symbols='+targets.join(',')
 // The rate service is sometimes slow on a date nobody asked for recently: one more try.
 const data=await get(url).catch(()=>get(url))
 if(!data?.rates)throw Error('Currency is unavailable. Try again later.')
 const lines=targets.map(c=>money(amount,from)+' = '+money(amount*data.rates[c],c)+'   (1 '+from+' = '+Number(data.rates[c].toPrecision(6))+' '+c+')')
 const note=day&&data.date!==day?' (the closest working day before '+showDay(day)+')':''
 return {result:Number((amount*data.rates[targets[0]]).toFixed(4)),rate:data.rates[targets[0]],date:data.date,
   answer:lines.join('\n')+'\nEuropean Central Bank reference rate for '+showDay(data.date)+note+'. Banks and card providers add their own margin.'}
}
return {
 shared:{},
 tools:{
 Currency:{
   // In Automatic mode models often pass only the currencies, dropping the amount: the user's own words are read first.
   userFirst:true,fields:['result','rate'],
   // A model's request that names the amount and both currencies ("380 SGD to EUR", a total it calculated) is used as written.
   plannerRules:true,
   plannerReady:(i,query)=>!!i?.from&&!!i.to?.length&&/\d/.test(String(query).replace(/\d{4}-\d{2}-\d{2}/g,'')),
   usage:'"380 SGD to EUR", "rate of USD to JPY", "250 USD to EUR on 2026-06-30"; write the amount to convert',
   description:'converting money between currencies at the latest or a past exchange rate',
   summary:'Converts money between 30 major currencies at the European Central Bank reference rate, the latest or on a past date back to 1999. Rates come from Frankfurter; no key is needed.',
   schema:{amount:{type:'number'},from:{type:'string'},to:{type:'array',items:{type:'string'}},date:{type:'string'}},
   instruction:()=>'amount: the amount to convert, 1 when the user asks for the rate. from: the ISO code of the currency the user has, such as USD. to: the ISO codes to convert into. date: YYYY-MM-DD for a past rate, "" for the latest (today is '+isoDay(localZone())+').',
   rules:currencyFromWords,
   fromModel(v,text){
     const ruled=currencyFromWords(text)
     const model={amount:Number(v.amount)>0?Number(v.amount):ruled.amount,from:String(v.from||ruled.from),to:Array.isArray(v.to)&&v.to.length?v.to.map(String):ruled.to,date:/\d|yesterday|last|ago/i.test(text)?String(v.date||ruled.date):''}
     // The rules read the currencies and amount as written; the model's reading (a name in another language) is the next try.
     return ruled.from&&ruled.to.length?{...ruled,date:ruled.date||model.date,alternatives:[model]}:{...model,alternatives:[ruled]}
   },
   label:i=>i.from?(i.amount??1)+' '+i.from+' → '+(i.to||[]).join(', '):'no currency named',
   run:(i,ctx)=>exchange(i,ctx.get)
 }
 }
}
}
if(typeof module!=='undefined')module.exports=toolCurrency
