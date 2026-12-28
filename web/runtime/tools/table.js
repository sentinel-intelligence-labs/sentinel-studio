// Built-in tool module, loaded by web/runtime/tools/index.js. It receives the helpers shared by the modules before it
// and returns {shared, tools}: helpers for later modules and the engine, and tool definitions by name.
function toolTable(kit){
const {weatherMonths,fold,formatNumber}=kit
// Table: answers questions about a table pasted in the tool settings or in the message, such as "average Sales for North"
// or "which product had the highest margin". A model writes a small query; without one, the rules read the common phrasings.
// The query runs here, exactly, so the model never adds up numbers itself.
function readTable(text){
 const lines=String(text||'').replace(/^\uFEFF/,'').split(/\r?\n/).filter(l=>l.trim())
 if(lines.length<2)return null
 const head=lines[0]
 const delimiter=['\t','|',';',','].map(d=>[d,head.split(d).length]).sort((a,b)=>b[1]-a[1])[0]
 if(delimiter[1]<2)return null
 const d=delimiter[0],rows=[]
 // Quoted cells may hold the delimiter, quotes ("") and line breaks.
 const body=lines.join('\n')
 let cell='',row=[],quoted=false
 for(let i=0;i<=body.length;i++){
   const c=body[i]??'\n'
   if(quoted){if(c==='"'&&body[i+1]==='"'){cell+='"';i++}else if(c==='"')quoted=false;else cell+=c;continue}
   if(c==='"'&&!cell.trim())quoted=true
   else if(c===d){row.push(cell.trim());cell=''}
   else if(c==='\n'){row.push(cell.trim());cell='';if(d==='|'){if(row[0]==='')row.shift();if(row[row.length-1]==='')row.pop()}if(!row.every(v=>/^:?-{2,}:?$/.test(v)))rows.push(row);row=[];if(rows.length>20001)break}
   else cell+=c
 }
 const columns=rows[0].map((h,i)=>h||'Column '+(i+1))
 const data=rows.slice(1).filter(r=>r.some(Boolean)).map(r=>columns.map((c,i)=>r[i]??''))
 if(!data.length)return null
 const numeric=columns.map((c,i)=>{const values=data.map(r=>r[i]).filter(v=>v!=='');return values.length>0&&values.filter(v=>tableNumber(v)!==null).length>=values.length*0.8})
 return {columns,rows:data,numeric,truncated:rows.length>20001}
}
// "1,234.5", "€ 5", "12%", "(300)" and "-4" are numbers; "2026-01-03" and "N/A" are not.
function tableNumber(v){
 const s=String(v).trim().replace(/^[$€£¥₹]\s*|\s*(?:[$€£¥₹%]|eur|usd|gbp)$/gi,'').replace(/^\((.+)\)$/,'-$1')
 if(!/^[-+]?(?:\d{1,3}(?:,\d{3})+|\d+)?(?:\.\d+)?$/.test(s)||!/\d/.test(s))return null
 return Number(s.replace(/,/g,''))
}
// A table in the message: the block of lines that share a delimiter. The rest is the question.
function tableInMessage(text){
 const lines=String(text||'').split(/\r?\n/)
 for(const d of ['\t','|',';',',']){
   const marked=lines.map(l=>l.split(d).length>=2)
   let best=null
   for(let i=0;i<lines.length;i++){
     if(!marked[i])continue
     let j=i;while(j+1<lines.length&&marked[j+1]&&lines[j+1].split(d).length===lines[i].split(d).length)j++
     if(j>i&&(!best||j-i>best[1]-best[0]))best=[i,j]
     i=j
   }
   if(best){
     const table=readTable(lines.slice(best[0],best[1]+1).join('\n'))
     if(table&&table.rows.length>=1)return {table,question:[...lines.slice(0,best[0]),...lines.slice(best[1]+1)].join(' ').trim()}
   }
 }
 return null
}
const tableOperations=['value','average','sum','min','max','count','median','rows','distinct']
const findColumn=(table,name)=>{
 const key=fold(name).replace(/[^\p{L}\p{N}]+/gu,' ').trim()
 if(!key||key==='*')return -1
 const keys=table.columns.map(c=>fold(c).replace(/[^\p{L}\p{N}]+/gu,' ').trim())
 const i=keys.indexOf(key)
 return i>=0?i:keys.findIndex(k=>k.replace(/s$/,'')===key.replace(/s$/,''))
}
// Runs a query: {operation, column, where:[{column, op, value}], group_by, sort, limit}.
function queryTable(table,query){
 const ask=answer=>({clarification:true,answer})
 const op=tableOperations.includes(query.operation)?query.operation:'rows'
 const filters=[]
 for(const f of (Array.isArray(query.where)?query.where:[]).slice(0,6)){
   if(f?.value===undefined||f.value===null||String(f.value).trim()==='')continue
   let col=findColumn(table,f.column||'')
   const raw=String(f.value).trim()
   // Some models wrap scalar inputs in braces. Respect literal text cells.
   const value=table.numeric[col]?raw.replace(/^\{\s*(-?\d+(?:\.\d+)?)\s*\}$/,'$1'):raw
   const key=fold(value)
   // A filter on a column that does not hold that value moves to the column that does: models often guess the column.
   const holds=c=>table.rows.some(r=>fold(r[c])===key)
   if(!['>','<','>=','<='].includes(f.op)&&(col<0||!holds(col))){
     const other=table.columns.findIndex((c,i)=>holds(i))
     if(other>=0)col=other
     else if(f.op!=='contains'&&col<0)return ask('No column holds "'+value+'". The columns are: '+table.columns.join(', ')+'.')
   }
   if(col<0)return ask('Which column is "'+(f.column||value)+'"? The columns are: '+table.columns.join(', ')+'.')
   const op=['=','!=','>','<','>=','<=','contains'].includes(f.op)?f.op:'='
   if(!filters.some(other=>other.col===col&&other.op===op&&other.key===key))filters.push({col,op,value,key,number:tableNumber(value)})
 }
 const match=(r,f)=>{
   const cell=r[f.col],n=tableNumber(cell)
   switch(f.op){
     case '!=':return fold(cell)!==f.key
     case 'contains':return fold(cell).includes(f.key)
     case '>':return n!==null&&f.number!==null&&n>f.number
     case '<':return n!==null&&f.number!==null&&n<f.number
     case '>=':return n!==null&&f.number!==null&&n>=f.number
     case '<=':return n!==null&&f.number!==null&&n<=f.number
     default:return fold(cell)===f.key||n!==null&&f.number!==null&&n===f.number
   }
 }
 // Several "=" filters on one column mean any of those values: "Ana, Ben or Chen".
 const anyOf=new Map()
 for(const f of filters)if(f.op==='=')anyOf.set(f.col,[...(anyOf.get(f.col)||[]),f])
 const rows=table.rows.filter(r=>filters.every(f=>f.op==='='?anyOf.get(f.col).some(g=>match(r,g)):match(r,f)))
 const condition=[...new Set(filters.map(f=>f.op==='='&&anyOf.get(f.col).length>1?table.columns[f.col]+' is '+anyOf.get(f.col).map(g=>g.value).join(' or '):table.columns[f.col]+' '+f.op+' '+f.value))].join(' and '),where=condition?' where '+condition:''
 if(!rows.length)return {answer:'No rows'+where+'.',result:null,missing:true}
 let col=findColumn(table,query.column||'')
 // A word shared by several number columns names them together: "hours" for Hours Jan, Hours Feb and Hours Mar.
 const words=t=>fold(t).split(/[^\p{L}\p{N}]+/u).filter(Boolean)
 const family=col<0&&query.column?table.columns.map((c,i)=>i).filter(i=>table.numeric[i]&&words(query.column).every(w=>words(table.columns[i]).some(x=>x===w||x===w.replace(/s$/,'')))):[]
 if(query.column&&col<0&&!family.length&&!['count','rows'].includes(op))return ask('Which column? The columns are: '+table.columns.join(', ')+'.')
 const numberColumns=()=>table.columns.filter((c,i)=>table.numeric[i]).join(', ')
 if(col>=0&&!table.numeric[col]&&['average','sum','min','max','median'].includes(op))return ask(table.columns[col]+' does not hold numbers. Which column do you mean: '+numberColumns()+'?')
 const show=(list,limit=20)=>{
   const head='| '+table.columns.join(' | ')+' |\n|'+table.columns.map(()=>'---').join('|')+'|\n'
   return head+list.slice(0,limit).map(r=>'| '+r.map(v=>v.replace(/\|/g,'/')).join(' | ')+' |').join('\n')+(list.length>limit?'\n… and '+(list.length-limit)+(list.length-limit===1?' more row':' more rows'):'')
 }
 const sorted=list=>{
   if(col<0||!['asc','desc'].includes(query.sort))return list
   const n=r=>tableNumber(r[col])
   return [...list].sort((a,b)=>table.numeric[col]?(query.sort==='asc'?1:-1)*((n(a)??-Infinity)-(n(b)??-Infinity)):(query.sort==='asc'?1:-1)*String(a[col]).localeCompare(String(b[col])))
 }
 const limit=Math.max(1,Math.min(100,Number(query.limit)||20))
 if(op==='rows'&&col<0&&['asc','desc'].includes(query.sort)&&Number(query.limit)>0)return ask('Which column should I rank by: '+numberColumns()+'?')
 if(op==='rows'||op==='value'&&col<0){
   const ranked=col>=0&&['asc','desc'].includes(query.sort)&&limit<rows.length
   return {answer:(ranked?(query.sort==='desc'?'Top ':'Bottom ')+limit+' of '+rows.length+' rows by '+table.columns[col]:rows.length+(rows.length===1?' row':' rows'))+where+':\n\n'+show(sorted(rows),limit),result:rows.length}
 }
 if(op==='distinct'){
   if(col<0)return ask('Which column? The columns are: '+table.columns.join(', ')+'.')
   const values=[...new Set(rows.map(r=>r[col]).filter(Boolean))]
   return {answer:values.length+' different '+table.columns[col]+where+': '+values.slice(0,100).join(', ')+(values.length>100?' …':''),result:values.length}
 }
 if(op==='count'&&!query.group_by)return {answer:'Count'+where+': '+rows.length+(rows.length<=20?'\n\n'+show(rows):''),result:rows.length}
 if(op==='value'){
   if(rows.length===1)return {answer:table.columns[col]+where+': '+rows[0][col]+'\n\n'+show(rows),result:tableNumber(rows[0][col])??rows[0][col]}
   return {answer:table.columns[col]+where+' ('+rows.length+' rows):\n\n'+show(sorted(rows),limit),result:rows.length}
 }
 // With no column, a row filter and an average or sum mean across that row's numeric cells: "average of row Widgets".
 // Across a row's numbers only for one row ("average of row B") or a named family of columns; otherwise ask.
 const across=col<0&&(family.length>0||!query.group_by&&rows.length===1)
 if(col<0&&!across&&op!=='count')return ask('Which column should I use: '+numberColumns()+'?')
 const spread=family.length?family:table.columns.map((c,i)=>i).filter(i=>table.numeric[i]&&!filters.some(f=>f.col===i))
 const numbers=list=>across?list.flatMap(r=>spread.map(i=>tableNumber(r[i])).filter(v=>v!==null)):list.map(r=>tableNumber(r[col])).filter(v=>v!==null)
 if(col<0&&!across&&op!=='count')return ask('Which column? The columns are: '+table.columns.join(', ')+'.')
 const reduce=values=>{
   if(!values.length)return null
   if(op==='sum')return values.reduce((a,b)=>a+b,0)
   if(op==='average')return values.reduce((a,b)=>a+b,0)/values.length
   if(op==='min')return Math.min(...values)
   if(op==='max')return Math.max(...values)
   if(op==='count')return values.length
   const s=[...values].sort((a,b)=>a-b),m=s.length>>1
   return s.length%2?s[m]:(s[m-1]+s[m])/2
 }
 const name={average:'Average',sum:'Total',min:'Lowest',max:'Highest',count:'Count',median:'Median'}[op]
 const tidy=v=>v===null?'no numbers':formatNumber(Number(v.toFixed(Math.abs(v)>=100?2:4)))
 const group=findColumn(table,query.group_by||'')
 if(query.group_by&&group<0)return ask('Which column should I group by? The columns are: '+table.columns.join(', ')+'.')
 if(group>=0){
   const groups=new Map()
   for(const r of rows)groups.set(r[group],[...(groups.get(r[group])||[]),r])
   let out=[...groups].map(([k,list])=>[k,op==='count'?list.length:reduce(numbers(list)),list.length])
   if(query.sort==='asc'||query.sort==='desc')out.sort((a,b)=>(query.sort==='asc'?1:-1)*((a[1]??-Infinity)-(b[1]??-Infinity)))
   out=out.slice(0,limit)
   return {answer:name+(col>=0?' '+table.columns[col]:'')+' by '+table.columns[group]+where+':\n'+out.map(([k,v,n])=>'- '+(k||'(blank)')+': '+tidy(v)+' ('+n+(n===1?' row)':' rows)')).join('\n'),result:out[0]?.[1]??null}
 }
 const values=numbers(rows),value=reduce(values)
 if(value===null)return ask('There are no numbers in '+(across?'those rows':table.columns[col])+(condition?' where '+condition:'')+'.')
 // Which rows hold the lowest or highest value, since people usually ask "which product …".
 const holders=(op==='min'||op==='max')&&!across?rows.filter(r=>tableNumber(r[col])===value):[]
 const label=across?(family.length?'of '+family.map(i=>table.columns[i]).join(', '):'of the numbers in '+(rows.length===1?'that row':'those rows')):table.columns[col]
 return {result:Number(value.toPrecision(12)),answer:name+' '+label+where+': '+tidy(value)+' (from '+values.length+(values.length===1?' value':' values')+(across?'':' in '+rows.length+(rows.length===1?' row':' rows'))+')'+
   (holders.length?'\n\n'+show(holders,5):rows.length<=12?'\n\nRows used:\n'+show(rows):'')}
}
// "Year is 2025", "Units over 100": a number column named next to a value. Text values are found by tableFromWords itself.
function numberFilters(table,text){
 const low=fold(text).replace(/,(?=\d{3}\b)/g,'')
 const ops=[['>=',/at least|>=|or more/],['<=',/at most|<=|or less/],['>',/above|over|greater than|more than|>/],['<',/below|under|less than|fewer than|</]]
 const out=[]
 table.columns.forEach((c,i)=>{
   if(!table.numeric[i])return
   const name=fold(c).replace(/[.*+?^${}()|[\]\\]/g,'\\// Without a model: the operation from its words')
   const m=low.match(new RegExp('(?<![\\p{L}\\p{N}])'+name+'s?\\s*(is|=|==|equals|of|at least|at most|above|over|greater than|more than|below|under|less than|fewer than|>=|<=|>|<)?\\s*(-?\\d+(?:\\.\\d+)?)(?![\\p{L}\\p{N}])','u'))
   if(!m)return
   const op=(ops.find(([,re])=>m[1]&&re.test(m[1]))||['='])[0]
   // "=" needs a value the column holds, so "Sales 2025" in a question about years is not a filter on Sales.
   if(op==='='&&!table.rows.some(r=>tableNumber(r[i])===Number(m[2])))return
   out.push({column:c,op,value:m[2]})
 })
 return out
}
// Without a model: the operation from its words, the column named in the question, and filters for cell values it names.
function tableFromWords(table,text){
 let low=' '+fold(text).replace(/[^\p{L}\p{N}.%-]+/gu,' ')+' '
 // "February" also finds "Feb" in the table, and the other way round.
 for(const [i,m] of weatherMonths.entries()){const full=['january','february','march','april','may','june','july','august','september','october','november','december'][i];if(low.includes(' '+full+' ')||low.includes(' '+m+' '))low+=m+' '+full+' '}
 const has=s=>new RegExp('(?<![\\p{L}\\p{N}])'+s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'(?![\\p{L}\\p{N}])','u').test(low)
 const operation=/\b(?:average|averaged|averages|mean|avg)\b|durchschnitt|moyenne|promedio/.test(low)?'average':/\b(?:sum|total|altogether|combined|summe|gesamt)\b/.test(low)?'sum':/\bmedian\b/.test(low)?'median':
   /\b(?:lowest|minimum|min|smallest|least|cheapest|fewest)\b/.test(low)?'min':/\b(?:highest|maximum|max|largest|biggest|most|top|best)\b/.test(low)?'max':
   /\bhow many\b|\bcount\b|\bnumber of\b/.test(low)?'count':/\b(?:list|show|which|all)\b/.test(low)?'rows':'value'
 // Columns named in the question, longest name first so "Unit price" wins over "Price".
 const said=w=>has(w)||has(w+'s')||has(w+'es')||w.endsWith('s')&&has(w.slice(0,-1))
 const named=table.columns.map((c,i)=>[fold(c).replace(/[^\p{L}\p{N}.%-]+/gu,' ').trim(),i]).filter(([c])=>c&&(said(c)||c.split(' ').length>1&&c.split(' ').every(said))).sort((a,b)=>b[0].length-a[0].length)
 // A word shared by several number columns ("hours" for Hours Jan, Hours Feb …) names them together.
 const shared=fold(text).split(/[^\p{L}\p{N}]+/u).filter(w=>w.length>=4).find(w=>table.columns.filter((c,i)=>table.numeric[i]&&fold(c).split(/[^\p{L}\p{N}]+/u).some(x=>x===w||x===w.replace(/s$/,''))).length>1)
 const where=[]
 table.columns.forEach((c,i)=>{
   if(table.numeric[i])return
   const values=[...new Set(table.rows.map(r=>r[i]).filter(v=>v&&v.length<=60))].sort((a,b)=>b.length-a.length)
   for(const v of values)if(has(fold(v))&&!where.some(w=>fold(w.value).includes(fold(v)))){where.push({column:c,op:'=',value:v});if(where.length>=3)break}
 })
 for(const w of numberFilters(table,text))if(where.length<4)where.push(w)
 const filtered=new Set(where.map(w=>findColumn(table,w.column)))
 const numericNamed=named.find(([,i])=>table.numeric[i]&&!filtered.has(i))
 const sort=/\b(?:top|highest|most|largest|biggest|best)\b/.test(low)?'desc':/\b(?:lowest|least|smallest|cheapest|bottom)\b/.test(low)?'asc':''
 let column=(numericNamed||named.find(([,i])=>!filtered.has(i))||[])[1]
 const top=low.match(/\b(?:top|bottom|first|best|worst|highest|lowest)\s+(\d+)\b|\b(\d+)\s+(?:best|top|highest|lowest|largest|biggest|most|worst|cheapest|smallest)\b/)
 if(top)return {operation:'rows',column:numericNamed?table.columns[numericNamed[1]]:'',where,sort:sort||(/worst|bottom|lowest|cheapest|smallest/.test(top[0])?'asc':'desc'),limit:+(top[1]||top[2])}
 if(!numericNamed&&shared)return {operation:['average','sum','min','max','median','count'].includes(operation)?operation:'average',column:shared,where}
 // "Which department has the most people?": count the rows per value, largest first.
 if(['max','min'].includes(operation)&&column!==undefined&&!table.numeric[column]&&!numericNamed)return {operation:'count',column:'',where,group_by:table.columns[column],sort:operation==='max'?'desc':'asc'}
 const by=low.match(/\b(?:by|per|for each|each)\s+([\p{L}\p{N} ]+?)\s*$/u)?.[1]
 const group=by?table.columns.find(c=>fold(c).startsWith(fold(by).split(' ')[0].replace(/s$/,''))):''
 // "list the products": the different values of a text column.
 if(operation==='rows'&&column!==undefined&&!table.numeric[column]&&!where.length)return {operation:'distinct',column:table.columns[column],where}
 return {operation,column:column!==undefined?table.columns[column]:'',where,group_by:group&&group!==table.columns[column]?group:'',sort}
}
// What the model sees: the columns, their kind and some values.
function tableOutline(table){
 return table.columns.map((c,i)=>{
   if(table.numeric[i]){const n=table.rows.map(r=>tableNumber(r[i])).filter(v=>v!==null);return '"'+c+'" (number, '+formatNumber(Math.min(...n))+' to '+formatNumber(Math.max(...n))+')'}
   const values=[...new Set(table.rows.map(r=>r[i]).filter(Boolean))]
   return '"'+c+'" (text'+(values.length<=12?': '+values.map(v=>'"'+v.slice(0,40)+'"').join(', '):', '+values.length+' values such as '+values.slice(0,4).map(v=>'"'+v.slice(0,40)+'"').join(', '))+')'
 }).join('; ')+'. '+table.rows.length+' rows.'
}
async function tableAnswer(tool,input){
 const stored=readTable(tool.table||'')
 const found=stored?null:tableInMessage(input.text||'')
 const table=stored||found?.table
 if(!table)return {clarification:true,answer:'Which table? Paste it in the Table tool settings, or in your message with the column names on the first line.'}
 const question=found?found.question:input.text||''
 let query=input.query||tableFromWords(table,question)
 // A model's query sometimes leaves out a filter the request states plainly ("where Year is 2025").
 if(input.query){
   const where=Array.isArray(query.where)?query.where:[]
   const added=numberFilters(table,question).filter(w=>!where.some(x=>findColumn(table,x.column)===findColumn(table,w.column))&&findColumn(table,w.column)!==findColumn(table,query.column||''))
   if(added.length)query={...query,where:[...where,...added]}
 }
 const result=queryTable(table,query)
 return table.truncated?{...result,answer:result.answer+'\n\nOnly the first 20,000 rows were read.'}:result
}
return {
 shared:{readTable},
 tools:{
 Table:{
   offline:true,fields:['result'],
   description:'questions about a table: averages, totals, lowest and highest, counts, groups and finding rows',
   summary:'Answers questions about a table, such as "average Sales for North", "which product has the highest margin" or "total hours per person". Paste the table below, or users paste one in their message. The tool does the arithmetic exactly and shows the rows it used. Runs on this device.',
   schema:{operation:{type:'string',enum:tableOperations},column:{type:'string'},where:{type:'array',items:{type:'object',properties:{column:{type:'string'},op:{type:'string',enum:['=','!=','>','<','>=','<=','contains']},value:{type:'string'}},required:['column','op','value'],additionalProperties:false}},group_by:{type:'string'},sort:{type:'string',enum:['none','asc','desc']},limit:{type:'number'}},
   instruction(t,text){
     const table=readTable(t.table||'')||tableInMessage(text)?.table
     if(!table)return 'There is no table yet: use operation "rows" and leave the other fields empty.'
     return ('Write a query on this table. Columns: '+tableOutline(table)).slice(0,3000)+' operation: value (one cell), average, sum, min, max, count, median, rows (list the matching rows) or distinct. column: the column to calculate or show, or "" to use every number in the matching rows ("average of row X"). where: filters, each value copied exactly from the table. group_by: a column for "per" or "by each" questions, else "". sort: desc for highest or top, asc for lowest, else none. limit: rows to show, 0 for all.'
   },
   rules:text=>({text}),
   // The model's query runs first; when it names columns or values the table does not have, the rules read the question.
   // Filters must come from the message: a small model adds ones nobody asked for (Office = Berlin). Numbers must be said in full;
   // for words the first three letters are enough, so translations such as Norden → North still count.
   fromModel(v,text,recent=''){
     const said=fold(text+' '+recent)
     const grounded=w=>(fold(w?.value).match(/[\p{L}\p{N}]+/gu)||[]).some(x=>/^\d/.test(x)?said.includes(x):x.length>=3&&said.includes(x.slice(0,3)))
     return {text,query:{...v,where:Array.isArray(v.where)?v.where.filter(grounded):[]},alternatives:[{text}]}
   },
   label:i=>i.query?[i.query.operation,i.query.column,...(Array.isArray(i.query.where)?Array.from(new Set(i.query.where.map(w=>w.column+' '+w.op+' '+w.value))):[]),i.query.group_by&&'by '+i.query.group_by].filter(Boolean).join(' · '):'read from the question',
   run:(i,ctx)=>tableAnswer(ctx.tool,i)
 }
 }
}
}
if(typeof module!=='undefined')module.exports=toolTable
