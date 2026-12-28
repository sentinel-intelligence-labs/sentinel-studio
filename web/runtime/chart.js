// Charts in answers. A model adds a chart to its answer as a fenced block, for example
// ```chart
// {"type":"bar","title":"Revenue by region","unit":"€ m","labels":["2024","2025"],"series":[{"name":"North","values":[4.1,5.3]}]}
// ```
// The chat pages draw it as an SVG chart with hover values and a data table. A block that is not valid stays as text.
// Every helper is a named function so deployed chat pages can carry them by name.
function chartSpec(source){
 let s
 try{s=JSON.parse(source)}catch{return null}
 if(!s||typeof s!=='object'||!['bar','line'].includes(s.type))return null
 const labels=Array.isArray(s.labels)?s.labels.map(l=>String(l).slice(0,40)):[]
 if(!labels.length||labels.length>40)return null
 // Up to four series for bars and three for lines: the colour pairs stay apart for colour-blind readers.
 const series=[]
 for(const x of (Array.isArray(s.series)?s.series:[]).slice(0,s.type==='line'?3:4)){
   if(!x||!Array.isArray(x.values)||x.values.length!==labels.length)return null
   const values=x.values.map(v=>v===null||v===''?null:Number(v))
   if(values.some(v=>v!==null&&!Number.isFinite(v)))return null
   series.push({name:String(x.name??'').slice(0,40),values})
 }
 if(!series.length||series.every(x=>x.values.every(v=>v===null)))return null
 return {type:s.type,title:String(s.title||'').slice(0,120),unit:String(s.unit||'').slice(0,16),labels,series}
}
// Splits an answer into text and charts.
function answerParts(text){
 const parts=[],re=/```chart[ \t]*\r?\n([\s\S]*?)\r?\n?```/g
 let at=0,m
 while((m=re.exec(String(text)))){
   const chart=chartSpec(m[1])
   if(!chart)continue
   if(m.index>at)parts.push({text:text.slice(at,m.index)})
   parts.push({chart})
   at=re.lastIndex
 }
 if(at<String(text).length)parts.push({text:String(text).slice(at)})
 return parts
}
function chartNumber(v){
 const a=Math.abs(v),short=(x,s)=>(Math.round(x*10)/10).toLocaleString('en')+s
 if(a>=1e9)return short(v/1e9,'B')
 if(a>=1e6)return short(v/1e6,'M')
 if(a>=1e4)return short(v/1e3,'k')
 return (Math.round(v*100)/100).toLocaleString('en')
}
// say(text), when given, puts the name of a series that has none in the reader's language.
function chartSvg(spec,say){
 const esc=s=>String(s).replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';')
 const W=600,H=320,L=56,R=16,B=48,legend=spec.series.length>1
 const head=spec.title?40:14,T=head+(legend?24:0)+(spec.unit?14:0),pw=W-L-R,ph=H-T-B
 const values=spec.series.flatMap(s=>s.values).filter(v=>v!==null)
 let lo=Math.min(0,...values),hi=Math.max(0,...values)
 if(lo===hi)hi=lo+1
 const raw=(hi-lo)/4,mag=10**Math.floor(Math.log10(raw)),step=[1,2,2.5,5,10].map(k=>k*mag).find(k=>k>=raw)
 lo=Math.floor(lo/step+1e-9)*step;hi=Math.ceil(hi/step-1e-9)*step
 const y=v=>T+ph-(v-lo)/(hi-lo)*ph,zero=y(0),n=spec.labels.length,band=pw/n,unit=spec.unit?' '+spec.unit:''
 const tip=(i,s,v)=>'<title>'+esc(spec.labels[i]+(s.name?' · '+s.name:'')+': '+chartNumber(v)+unit)+'</title>'
 let out=''
 if(spec.title)out+='<text class="title" x="0" y="20">'+esc(spec.title)+'</text>'
 if(legend){
   let x=0
   spec.series.forEach((s,j)=>{
     out+='<rect class="s'+(j+1)+'" x="'+x+'" y="'+(head-6)+'" width="10" height="10" rx="2"/><text class="tick" x="'+(x+15)+'" y="'+(head+3)+'">'+esc(s.name||say&&say('Series '+(j+1))||'Series '+(j+1))+'</text>'
     x+=26+7*(s.name||'Series 0').length
   })
 }
 const ticks=Math.round((hi-lo)/step)
 for(let i=0;i<=ticks;i++){
   const v=lo+i*step,yy=y(v).toFixed(1)
   out+='<line class="grid'+(Math.abs(v)<step/1e6?' zero':'')+'" x1="'+L+'" x2="'+(W-R)+'" y1="'+yy+'" y2="'+yy+'"/><text class="tick" x="'+(L-8)+'" y="'+yy+'" dy="0.32em" text-anchor="end">'+esc(chartNumber(v))+'</text>'
 }
 if(spec.unit)out+='<text class="tick" x="0" y="'+(T-8)+'">'+esc(spec.unit)+'</text>'
 const every=Math.ceil(n/Math.max(1,Math.floor(pw/64)))
 spec.labels.forEach((l,i)=>{
   if(i%every)return
   out+='<text class="tick" x="'+(L+band*(i+.5)).toFixed(1)+'" y="'+(H-B+18)+'" text-anchor="middle">'+esc(l.length>12?l.slice(0,11)+'…':l)+'</text>'
 })
 if(spec.type==='bar'){
   const m=spec.series.length,inner=band*.72,bw=Math.max(1,(inner-(m-1)*2)/m)
   spec.series.forEach((s,j)=>s.values.forEach((v,i)=>{
     if(v===null)return
     const x=L+band*i+(band-inner)/2+j*(bw+2),yv=y(v),r=Math.min(4,bw/2,Math.abs(zero-yv)),d=v>=0?1:-1
     const f=k=>k.toFixed(1)
     out+='<path class="s'+(j+1)+'" d="M'+f(x)+' '+f(zero)+'V'+f(yv+d*r)+'Q'+f(x)+' '+f(yv)+' '+f(x+r)+' '+f(yv)+'H'+f(x+bw-r)+'Q'+f(x+bw)+' '+f(yv)+' '+f(x+bw)+' '+f(yv+d*r)+'V'+f(zero)+'Z">'+tip(i,s,v)+'</path>'
   }))
 }else{
   spec.series.forEach((s,j)=>{
     let d='',pen='M'
     s.values.forEach((v,i)=>{if(v===null){pen='M';return}d+=pen+(L+band*(i+.5)).toFixed(1)+' '+y(v).toFixed(1);pen='L'})
     out+='<path class="line s'+(j+1)+'" d="'+d+'"/>'
     s.values.forEach((v,i)=>{
       if(v===null)return
       const cx=(L+band*(i+.5)).toFixed(1),cy=y(v).toFixed(1)
       out+='<g><circle class="hit" cx="'+cx+'" cy="'+cy+'" r="11"/><circle class="dot s'+(j+1)+'" cx="'+cx+'" cy="'+cy+'" r="4"/>'+tip(i,s,v)+'</g>'
     })
   })
 }
 const columns='<tr><th></th>'+spec.series.map((s,j)=>'<th>'+esc(s.name||say&&say('Series '+(j+1))||'Series '+(j+1))+'</th>').join('')+'</tr>'
 const rows=spec.labels.map((l,i)=>'<tr><th>'+esc(l)+'</th>'+spec.series.map(s=>'<td>'+(s.values[i]===null?'':esc(s.values[i].toLocaleString('en'))+esc(unit))+'</td>').join('')+'</tr>').join('')
 const style='<style>.answerChart{margin:10px 0;white-space:normal;max-width:640px}.answerChart svg{width:100%;height:auto;display:block;color:inherit;font:12px system-ui,sans-serif}'+
   '.answerChart text{fill:currentColor}.answerChart .title{font-size:14px;font-weight:650}.answerChart .tick{opacity:.72;font-size:11px}'+
   '.answerChart .grid{stroke:currentColor;opacity:.14}.answerChart .grid.zero{opacity:.45}.answerChart .line{fill:none;stroke-width:2}.answerChart .hit{fill:transparent}'+
   '.answerChart .dot{stroke:#fff;stroke-width:2}.answerChart path:not(.line):hover,.answerChart g:hover .dot{opacity:.8}'+
   '.answerChart .s1{fill:#257de0;stroke:#257de0}.answerChart .s2{fill:#f47230;stroke:#f47230}.answerChart .s3{fill:#00b894;stroke:#00b894}.answerChart .s4{fill:#f2a600;stroke:#f2a600}'+
   '.answerChart path.s1:not(.line),.answerChart path.s2:not(.line),.answerChart path.s3:not(.line),.answerChart path.s4:not(.line){stroke:none}.answerChart .line{fill:none}.answerChart circle.dot{stroke:#fff}'+
   '.answerChart details{font-size:13px}.answerChart table{border-collapse:collapse;margin-top:6px}.answerChart th,.answerChart td{border:1px solid #d6deed;padding:3px 8px;text-align:right}.answerChart th:first-child{text-align:left}</style>'
 return '<figure class="answerChart">'+style+'<svg viewBox="0 0 '+W+' '+H+'" role="img" aria-label="'+esc(spec.title||'Chart')+'">'+out+'</svg><details><summary>Data</summary><table>'+columns+rows+'</table></details></figure>'
}
if(typeof module!=='undefined')module.exports={chartSpec,answerParts,chartNumber,chartSvg}
