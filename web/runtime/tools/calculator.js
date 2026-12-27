// Built-in tool module, loaded by web/runtime/tools/index.js. It receives the helpers shared by the modules before it
// and returns {shared, tools}: helpers for later modules and the engine, and tool definitions by name.
function toolCalculator(kit){
// Calculator: exact arithmetic and unit conversion without eval. Models are unreliable at arithmetic, so they write the expression and Studio computes it.
const units=(()=>{
 const u={},add=(dim,factor,...names)=>names.forEach(n=>u[n]={dim,factor})
 add('length',1,'m','meter','meters','metre','metres');add('length',1000,'km','kilometer','kilometers','kilometre','kilometres');add('length',0.01,'cm','centimeter','centimeters','centimetre','centimetres');add('length',0.001,'mm','millimeter','millimeters','millimetre','millimetres')
 add('length',1609.344,'mi','mile','miles');add('length',0.9144,'yd','yard','yards');add('length',0.3048,'ft','foot','feet');add('length',0.0254,'in','inch','inches');add('length',1852,'nmi','nautical mile','nautical miles')
 add('mass',1,'kg','kilogram','kilograms','kilo','kilos');add('mass',0.001,'g','gram','grams');add('mass',1e-6,'mg','milligram','milligrams');add('mass',1000,'t','tonne','tonnes','metric ton','metric tons')
 add('mass',0.45359237,'lb','lbs','pound','pounds');add('mass',0.028349523125,'oz','ounce','ounces');add('mass',6.35029318,'st','stone','stones')
 add('volume',1,'l','liter','liters','litre','litres');add('volume',0.001,'ml','milliliter','milliliters','millilitre','millilitres');add('volume',3.785411784,'gal','gallon','gallons','us gallon','us gallons');add('volume',4.54609,'imperial gallon','imperial gallons','uk gallon','uk gallons')
 add('volume',0.946352946,'qt','quart','quarts');add('volume',0.473176473,'pt','pint','pints','us pint','us pints');add('volume',0.2365882365,'cup','cups');add('volume',0.0295735295625,'fl oz','fluid ounce','fluid ounces');add('volume',0.01478676478125,'tbsp','tablespoon','tablespoons');add('volume',0.00492892159375,'tsp','teaspoon','teaspoons');add('volume',1000,'m3','cubic meter','cubic meters','cubic metre','cubic metres')
 add('area',1,'m2','sq m','square meter','square meters','square metre','square metres');add('area',1e6,'km2','sq km','square kilometer','square kilometers','square kilometre','square kilometres');add('area',0.09290304,'ft2','sq ft','square foot','square feet');add('area',2589988.110336,'mi2','sq mi','square mile','square miles');add('area',4046.8564224,'acre','acres');add('area',10000,'ha','hectare','hectares')
 add('speed',1,'m/s','meters per second','metres per second');add('speed',1/3.6,'km/h','kph','kmh','kilometers per hour','kilometres per hour');add('speed',0.44704,'mph','miles per hour');add('speed',0.514444,'kn','knot','knots')
 add('time',1,'s','sec','secs','second','seconds');add('time',60,'min','mins','minute','minutes');add('time',3600,'h','hr','hrs','hour','hours');add('time',86400,'day','days');add('time',604800,'week','weeks');add('time',31557600,'year','years')
 add('data',1,'b','byte','bytes');add('data',1e3,'kb','kilobyte','kilobytes');add('data',1e6,'mb','megabyte','megabytes');add('data',1e9,'gb','gigabyte','gigabytes');add('data',1e12,'tb','terabyte','terabytes');add('data',1024,'kib');add('data',1048576,'mib');add('data',1073741824,'gib')
 add('energy',1,'j','joule','joules');add('energy',4184,'kcal','calorie','calories','kilocalorie','kilocalories');add('energy',3.6e6,'kwh','kilowatt hour','kilowatt hours');add('energy',1055.05585,'btu')
 add('pressure',1,'pa','pascal','pascals');add('pressure',1000,'kpa');add('pressure',100000,'bar');add('pressure',6894.757293,'psi');add('pressure',101325,'atm')
 for(const n of ['c','°c','celsius','degc','degrees celsius'])u[n]={dim:'temperature',to:v=>v,from:v=>v}
 for(const n of ['f','°f','fahrenheit','degf','degrees fahrenheit'])u[n]={dim:'temperature',to:v=>(v-32)*5/9,from:v=>v*9/5+32}
 for(const n of ['k','kelvin'])u[n]={dim:'temperature',to:v=>v-273.15,from:v=>v+273.15}
 return u
})()
function formatNumber(v){
 if(!Number.isFinite(v))throw Error('The result is not a finite number.')
 const r=Number(v.toPrecision(12))
 return Math.abs(r)>=1e15||Math.abs(r)>0&&Math.abs(r)<1e-6?r.toExponential(6).replace(/\.?0+e/,'e'):r.toLocaleString('en-US',{maximumFractionDigits:10})
}
// A comma groups thousands or separates the values of a function. Outside functions, and in functions of one value, it
// groups. In a list such as max(1,200, 3,400), spaces after the separators tell the two apart; without spaces the commas
// separate, unless every value could also be a grouped number: then Studio asks.
function plainNumbers(source){
 const text=String(source),frames=[],calls=[]
 const top={list:false,commas:[],runs:[]}
 const runs=new Map(Array.from(text.matchAll(/(?<![\d.])[1-9]\d{0,2}(?:,\d{3})+(?!\d)/g),m=>[m.index,m[0]]))
 let frame=top
 calls.push(top)
 for(let i=0;i<text.length;i++){
   const run=runs.get(i)
   if(run){frame.runs.push([i,run]);i+=run.length-1}
   else if(text[i]==='('){
     const name=/([a-z_]\w*)\s*$/i.exec(text.slice(0,i))?.[1].toLowerCase()
     frames.push(frame)
     frame={list:['min','max','sum','avg','mean','median'].includes(name),commas:[],runs:[],start:i+1}
     calls.push(frame)
   }else if(text[i]===')'){frame.end=i;frame=frames.pop()||top}
   else if(text[i]===',')frame.commas.push(i)
 }
 const grouped=[]
 for(const f of calls){
   if(!f.runs.length)continue
   if(f.list){
     if(!f.commas.length)continue
     if(!f.commas.every(i=>/\s/.test(text[i-1]+(text[i+1]||'')))){
       if(f.runs.length===f.commas.length+1)throw Error('The commas in "'+text.slice(f.start,f.end)+'" could separate values or group thousands. Write thousands without commas.')
       continue
     }
   }
   grouped.push(...f.runs)
 }
 let out=text
 for(const [i,run] of grouped.sort((a,b)=>b[0]-a[0]))out=out.slice(0,i)+run.replace(/,/g,'')+out.slice(i+run.length)
 return out
}
function evaluate(source){
 const text=plainNumbers(source).replace(/(?<=[\d)\s])[×x](?=\s*[\d(.])/g,'*').replace(/÷/g,'/').replace(/−/g,'-').replace(/\*\*/g,'^')
 const tokens=text.match(/\d+(?:\.\d*)?(?:e[+-]?\d+)?|\.\d+(?:e[+-]?\d+)?|[a-z_]+|[-+*/^%(),]|\S/gi)||[]
 let i=0
 const peek=()=>tokens[i],next=()=>tokens[i++],expect=t=>{if(next()!==t)throw Error('Check the brackets in the calculation.')}
 const fns={sqrt:Math.sqrt,cbrt:Math.cbrt,abs:Math.abs,floor:Math.floor,ceil:Math.ceil,ln:Math.log,log:Math.log10,log10:Math.log10,log2:Math.log2,exp:Math.exp,
   sin:x=>Math.sin(x*Math.PI/180),cos:x=>Math.cos(x*Math.PI/180),tan:x=>Math.tan(x*Math.PI/180),
   round:(x,d=0)=>Math.round(x*10**d)/10**d,min:Math.min,max:Math.max,sum:(...a)=>a.reduce((s,v)=>s+v,0),avg:(...a)=>a.reduce((s,v)=>s+v,0)/a.length,mean:(...a)=>a.reduce((s,v)=>s+v,0)/a.length,
   median:(...a)=>{const s=a.slice().sort((x,y)=>x-y),m=s.length>>1;return s.length%2?s[m]:(s[m-1]+s[m])/2}}
 const consts={pi:Math.PI,e:Math.E}
 function primary(){
   const t=next()
   if(t===undefined)throw Error('The calculation is incomplete.')
   if(/^[\d.]/.test(t))return Number(t)
   if(t==='(' ){const v=sum();expect(')');return v}
   if(t==='-')return -power()
   if(t==='+')return power()
   const name=t.toLowerCase()
   if(name in consts)return consts[name]
   if(name in fns){
     expect('(')
     const args=[sum()]
     while(peek()===','){next();args.push(sum())}
     expect(')')
     return fns[name](...args)
   }
   throw Error('Studio cannot calculate "'+t+'". Use numbers, + - * / ^ %, brackets and functions such as sqrt, round or avg.')
 }
 function postfix(){let v=primary();while(peek()==='%'&&!/^[\d.(]/.test(tokens[i+1]||'')){next();v/=100}return v}
 function power(){const b=postfix();if(peek()==='^'){next();return b**unary()}return b}
 function unary(){if(peek()==='-'){next();return -unary()}if(peek()==='+'){next();return unary()}return power()}
 function product(){
   let v=unary()
   for(;;){
     const t=peek()
     if(t==='*'){next();v*=unary()}
     else if(t==='/'){next();const d=unary();if(d===0)throw Error('Division by zero.');v/=d}
     else if(t==='%'){next();v%=unary()}
     // 2(3+4) and 2pi multiply; two bare numbers side by side are an error, not a product.
     else if(t==='('||t&&(t.toLowerCase() in fns||t.toLowerCase() in consts))v*=unary()
     else return v
   }
 }
 function sum(){
   let v=product()
   for(;;){
     const t=peek()
     if(t!=='+'&&t!=='-')return v
     next()
     // 80 + 15% adds 15 percent of 80, as on a calculator.
     const start=i,r=product()
     const percent=tokens[i-1]==='%'&&i-start>=2&&tokens.slice(start,i-1).every(s=>/^[\d.]/.test(s))
     const term=percent?v*r:r
     v=t==='+'?v+term:v-term
   }
 }
 const value=sum()
 if(i<tokens.length)throw Error('Studio could not read "'+tokens.slice(i).join(' ')+'" in the calculation.')
 return value
}
function convertUnits(text){
 const m=String(text).toLowerCase().replace(/,(?=\d{3}\b)/g,'').match(/^\s*(-?\d+(?:\.\d+)?|\.\d+)\s*([a-z°/ 23]+?)\s+(?:to|in|into|as)\s+([a-z°/ 23]+?)\s*$/)
 if(!m)return null
 const [,amount,fromName,toName]=m,from=units[fromName.trim()],to=units[toName.trim()]
 if(!from||!to)return null
 if(from.dim!==to.dim)throw Error('Cannot convert '+fromName.trim()+' to '+toName.trim()+'.')
 const v=Number(amount)
 const result=from.dim==='temperature'?to.from(from.to(v)):v*from.factor/to.factor
 return {expression:formatNumber(v)+' '+fromName.trim()+' in '+toName.trim(),value:Number(result.toPrecision(6)),unit:toName.trim()}
}
function calculate(expression){
 const text=String(expression||'').trim().slice(0,500)
 if(!/\d|\bpi\b/i.test(text))return {clarification:true,answer:'What should I calculate? Try "15% of 240" or "5 km to miles".'}
 let value
 try{
   const converted=convertUnits(text)
   if(converted)return {result:converted.value,answer:converted.expression+' = '+formatNumber(converted.value)+' '+converted.unit}
   value=evaluate(text)
 }
 catch(e){return {clarification:true,answer:e.message+' Write the calculation with numbers, for example "3 * 4.25 + 8.90".'}}
 return {result:value,answer:text+' = '+formatNumber(value)}
}
// Turns everyday wording into a calculation: "what is 15 percent of 240?" → "15% * 240".
function mathFromWords(text){
 let s=' '+String(text).toLowerCase().replace(/[?!]+$/,'').replace(/\$|€|£|¥/g,'')+' '
 s=s.replace(/^\s*(?:hey|hi|hello)[,!]?\s+/,' ').replace(/\b(?:please|can you|could you|would you|tell me|work out|calculate|compute|what(?:'s| is| are)|how much is|how much are|how many is|evaluate|solve|equals?|=)\b/g,' ')
 // "percent change from 46,600 to 54,700", "growth from 80 to 92", "what percent is 30 of 120"
 const num='(-?\\d[\\d,]*(?:\\.\\d+)?)'
 const change=s.match(new RegExp('\\b(?:percent(?:age)?|%)?\\s*(?:change|growth|increase|decrease|difference)\\s+(?:from|between)\\s+'+num+'\\s+(?:to|and)\\s+'+num))
 if(change){const [a,b]=[change[1],change[2]].map(v=>v.replace(/,/g,''));return '('+b+' - '+a+') / '+a+' * 100'}
 const share=s.match(new RegExp('\\b(?:percent|percentage|%)\\s+(?:is|of)?\\s*'+num+'\\s+(?:is\\s+)?of\\s+'+num))
 if(share)return share[1].replace(/,/g,'')+' / '+share[2].replace(/,/g,'')+' * 100'
 const per=s.match(/how many ([a-z°/ 23]+?) (?:are )?in (?:a|an|one) ([a-z°/ 23]+?)\s*$/)
 if(per&&units[per[1].trim()]&&units[per[2].trim()])return '1 '+per[2].trim()+' to '+per[1].trim()
 const many=s.match(/how many ([a-z°/ 23]+?) (?:is|are|in|make up|equals?) (-?[\d,.]+)\s*([a-z°/ 23]+?)\s*$/)
 if(many&&units[many[1].trim()]&&units[many[3].trim()])return many[2]+' '+many[3].trim()+' to '+many[1].trim()
 const conv=s.match(/(-?\d[\d,]*(?:\.\d+)?|\.\d+)\s*([a-z°/ 23]+?)\s+(?:to|in|into|as)\s+([a-z°/ 23]+?)\s*$/)
 if(conv&&units[conv[2].trim()]&&units[conv[3].trim()])return conv[1]+' '+conv[2].trim()+' to '+conv[3].trim()
 const words={plus:'+','added to':'+',add:'+',and:'+',minus:'-','subtract':'-','take away':'-','less':'-',times:'*','multiplied by':'*','divided by':'/',over:'/','to the power of':'^','raised to':'^'}
 s=s.replace(/\b(\d[\d,.]*)\s*(?:percent|per cent|pct)\b/g,'$1%')
   .replace(/\b(increase|raise|decrease|reduce|lower)\s+(\d[\d,.]*)\s+by\s+(\d[\d,.]*%)/g,(m,v,a,p)=>a+(/^(?:increase|raise)$/.test(v)?' + ':' - ')+p)
   .replace(/\bsplit\s+(?:an?\s+)?(\d[\d,.]*)\s+(?:[a-z]+\s+)?(?:between|among|by|into|across)\s+(\d+)/g,'$1 / $2')
   .replace(/(\d[\d,.]*%)\s+(?:[a-z]+\s+){1,3}(?:on|of|for)\s+(\d)/g,'$1 of $2').replace(/(\d[\d,.]*)%\s*off\s+(?:of\s+)?(\d[\d,.]*)/g,'$2 - $1%').replace(/%\s*(?:on|of|for)\b/g,'% of').replace(/(\d)\s*[x×]\s*(?=\d)/g,'$1 * ').replace(/%\s*of\b/g,'% *').replace(/\bsquare root of\b/g,'sqrt').replace(/\bcube root of\b/g,'cbrt')
 s=s.replace(/\b(?:the )?(?:average|mean) of\b/g,'avg').replace(/\b(?:the )?sum of\b/g,'sum').replace(/\b(?:the )?median of\b/g,'median')
 s=s.replace(/\b(\d[\d,.]*)\s+squared\b/g,'($1)^2').replace(/\b(\d[\d,.]*)\s+cubed\b/g,'($1)^3')
 for(const [w,o] of Object.entries(words))s=s.replace(new RegExp('\\b'+w+'\\b','g'),' '+o+' ')
 // avg 3, 5 + 10 → avg(3,5,10)
 s=s.replace(/\b(avg|sum|median|sqrt|cbrt)\s+((?:-?[\d.,]+\s*[,+]?\s*)+)/g,(m,f,list)=>f+'('+list.split(/[\s+]+/).map(v=>v.replace(/^,+|,+$/g,'')).filter(Boolean).join(', ')+')')
 s=s.replace(/[^0-9a-z.,+\-*/^%() ]/g,' ').replace(/\b(?!sqrt|cbrt|avg|sum|median|round|min|max|pi|abs|log|ln|exp|sin|cos|tan)[a-z]+\b/g,' ').replace(/(^|\s)[.,]+(?=\s|$)/g,' ').replace(/\s+/g,' ').trim()
 return s
}
// Only certify a complete, single calculation. Never extract a subset of a word problem.
function verifyNumber(request,answer){
 if(request.length>450||!/^[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(answer.trim()))return
 const text=request.trim().toLowerCase().replace(/[.?!]?\s+(?:return|give|output|reply with) (?:only |just )?(?:the )?(?:number|result|answer)(?: only)?[.!]?$/,'')
   .replace(/^(?:please )?(?:find|compute|calculate|evaluate|what is|what's)\s+/,'').replace(/[.?!]$/,'').trim()
 const list=text.match(/^(?:the )?(sum|mean|average|median|min|max|minimum|maximum) of (.+)$/)
 let expr=text
 if(list){
   if(/\d,\d{3}\b/.test(list[2]))return // ambiguous thousands in prose
   const values=list[2].split(/\s*,\s*(?:and\s+)?|\s+and\s+/)
   if(values.length<2||values.some(v=>!/^[-+]?\d+(?:\.\d+)?$/.test(v)))return
   expr=({average:'avg',minimum:'min',maximum:'max'}[list[1]]||list[1])+'('+values.join(', ')+')'
 }else if(!/^-?\d+(?:\.\d+)?%\s+of\s+-?\d+(?:\.\d+)?$/.test(text)){
   if(!/^[\d.+*/() -]+$/.test(text)||!/\d\s*[-+*/]/.test(text)||/\*\*|\/\/|[\d)]\s*\(/.test(text))return
 }else expr=text.replace(/\s+of\s+/,' * ')
 if((expr.match(/\d+/g)||[]).some(n=>n.length>14))return
 const value=calculate(expr).result
 if(!Number.isFinite(value)||Math.abs(value)>Number.MAX_SAFE_INTEGER)return
 // Preserve formatting for correct results. Avoid claiming exactness for repeating decimals.
 const rounded=Number(value.toPrecision(14))
 if(Math.abs(value-rounded)>Number.EPSILON*Math.abs(value)*4)return
 return Number(answer)===rounded?answer:String(rounded)
}
return {
 shared:{formatNumber,verifyNumber},
 tools:{
 Calculator:{
   offline:true,fields:['result'],
   // In a tool loop, every number must come from the message or an earlier tool result, so a model cannot add up
   // figures itself and hand the Calculator its own totals. Small constants such as 100 or 365 are allowed.
   numbersFromSources:true,
   description:'exact arithmetic, percentages, averages and unit conversions',
   summary:'Calculates exactly, so the model never does arithmetic itself: + − × ÷, powers, brackets, percentages, sqrt, round, avg, sum, min and max, and unit conversions such as 5 km to miles or 72 °F to °C. Runs on this device.',
   schema:{expression:{type:'string'}},
   instruction:()=>'expression: the calculation the user asks for, using numbers, + - * / ^ ( ), % and sqrt, round, avg, sum, min or max, or a unit conversion such as "5 km to mi" or "72 f to c". Copy the numbers exactly. Use "" when nothing needs calculating.',
   rules:text=>({expression:mathFromWords(text)}),
   // Small models sometimes leave words in the expression ("17.5% of 2340", "3/8 as a decimal"): those are cleaned, then the user's own wording is tried.
   fromModel(v,text){
     const written=String(v.expression||'').trim().slice(0,500)
     return {expression:written||mathFromWords(text),alternatives:written?[{expression:mathFromWords(written)},{expression:mathFromWords(text)}]:[]}
   },
   label:i=>i.expression||'nothing to calculate',
   run:i=>calculate(i.expression)
 }
 }
}
}
if(typeof module!=='undefined')module.exports=toolCalculator
