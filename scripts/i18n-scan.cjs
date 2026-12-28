// Reads the texts Studio shows out of its code, so the tests can tell when web/i18n/en.json lacks one. No packages needed.
// A text built from parts is one text with {} for each part that is filled in: 'Could not open '+name+'.' is
// "Could not open {}.". Choices (n===1?' file':' files') give one text each. HTML is read as the page shows it: the text
// of each element, its title, placeholder and label, and a sentence with links, code or bold words in it as one text.
const VALUE='\u0001',ELEMENT='\u0002',BREAK='\u0003'
const inline=new Set(['a','b','strong','em','code','kbd']),silent=new Set(['script','style','svg','pre','code','kbd','textarea'])
const entities={amp:'&',lt:'<',gt:'>',quot:'"',nbsp:' ',middot:'·',rarr:'→',hellip:'…',times:'×',mdash:'—',ndash:'–'}

// ---- the code's structure ----
const regexAt=(code,i)=>code[i]==='/'&&/(^|[(,=:[!&|?{};+\n]|\breturn|\btypeof)\s*$/.test(code.slice(Math.max(0,i-12),i))
const quoted=(code,i)=>code[i]==="'"||code[i]==='"'||code[i]==='`'||regexAt(code,i)
function skipQuoted(code,i){
 const q=code[i];let set=false
 for(i++;i<code.length;i++){
   if(code[i]==='\\')i++
   else if(q==='`'&&code[i]==='$'&&code[i+1]==='{')i=closing(code,i+1)
   else if(q==='/'&&code[i]==='[')set=true
   else if(q==='/'&&code[i]===']')set=false
   else if(code[i]===q&&!set)return i
 }
 return i
}
function closing(code,i){
 let depth=0
 for(;i<code.length;i++){
   if(quoted(code,i))i=skipQuoted(code,i)
   else if('([{'.includes(code[i]))depth++
   else if(')]}'.includes(code[i])&&!--depth)return i
 }
 return i
}
// Comments become spaces; lines keep their numbers.
function withoutComments(code){
 const templates=[]
 let out='',i=0
 while(i<code.length){
   const two=code.slice(i,i+2)
   if(two==='//'){while(i<code.length&&code[i]!=='\n')i++}
   else if(two==='/*'){const end=code.indexOf('*/',i+2)+2;out+=code.slice(i,end).replace(/[^\n]/g,' ');i=end}
   else if(code[i]==='`'||templates.length&&templates.at(-1)===0&&code[i]==='}'){
     if(code[i]==='}')templates.pop()
     out+=code[i++]
     while(i<code.length&&code[i]!=='`'){
       if(code[i]==='\\')out+=code[i++]
       else if(code[i]==='$'&&code[i+1]==='{'){templates.push(0);out+=code[i++];break}
       out+=code[i++]
     }
     out+=code[i++]
   }
   else if(quoted(code,i)){const end=skipQuoted(code,i)+1;out+=code.slice(i,end);i=end}
   else{if(templates.length){if(code[i]==='{')templates[templates.length-1]++;if(code[i]==='}')templates[templates.length-1]--}out+=code[i++]}
 }
 return out
}
// Splits at operators outside brackets and strings: [text, operator, text, …] with where each text starts.
function split(code,operator){
 const parts=[];let from=0
 for(let i=0;i<code.length;i++){
   if(quoted(code,i))i=skipQuoted(code,i)
   else if('([{'.includes(code[i]))i=closing(code,i)
   else{const op=operator(code,i);if(op){parts.push({text:code.slice(from,i),at:from,op});i+=op.length-1;from=i+1}}
 }
 parts.push({text:code.slice(from),at:from,op:''})
 return parts
}
const question=(c,i)=>c[i]==='?'&&c[i+1]!=='.'&&c[i+1]!=='?'&&c[i-1]!=='?'||c[i]===':'?c[i]:''
const plus=(c,i)=>c[i]==='+'&&c[i+1]!=='+'&&c[i-1]!=='+'&&c[i+1]!=='='?'+':''
const pair=(...ops)=>(c,i)=>ops.includes(c.slice(i,i+2))?c.slice(i,i+2):''
// Ends of an expression: , ; = => and a new line that starts something new.
function boundary(c,i){
 if(c[i]===','||c[i]===';')return c[i]
 if(c.startsWith('=>',i))return '=>'
 if(c.startsWith('+=',i)||c.startsWith('??=',i)||c.startsWith('||=',i))return c.startsWith('+=',i)?'+=':c.slice(i,i+3)
 if(c[i]==='='&&!'=<>!'.includes(c[i-1])&&c[i+1]!=='=')return '='
 if(c[i]==='\n'&&!/[+?:,&|=.<>*-]\s*$/.test(c.slice(Math.max(0,i-60),i))&&!/^\s*([+?:.,&|=<>*)\]}]|$)/.test(c.slice(i,i+60)))return '\n'
 return ''
}

// ---- an expression as a tree of literals, values and choices ----
// nested(code, at, context) is called for code inside a value: a call's arguments, a function's body, a template's ${}.
function tree(code,at,nested,context){
 for(;;){
   const lead=code.match(/^\s*(?:(?:return|throw|await|else|do|yield)\b\s*|(?:case\b[^:\n]*|default):\s*)*/)[0].length
   at+=lead;code=code.slice(lead)
   // if(…)return 'text': the condition is read on its own.
   const test=code.match(/^(?:if|for|while)\s*\(/)
   if(!test)break
   const end=closing(code,test[0].length-1)
   nested(code.slice(test[0].length,end),at+test[0].length,'test')
   at+=end+1;code=code.slice(end+1)
 }
 code=code.trimEnd()
 const choice=split(code,question)
 if(choice.length>2&&choice[0].op==='?'){
   nested(choice[0].text,at,'test')
   let depth=0,middle=1
   for(let i=0;i<choice.length-1;i++){depth+=choice[i].op==='?'?1:-1;if(!depth){middle=i+1;break}}
   const second=choice[1].at,third=choice[middle].at
   return {any:[tree(code.slice(second,third-1),at+second,nested,context),tree(code.slice(third),at+third,nested,context)]}
 }
 const either=split(code,pair('||','??'))
 if(either.length>1)return {any:either.map(p=>tree(p.text,at+p.at,nested,context))}
 const both=split(code,pair('&&'))
 if(both.length>1){both.slice(0,-1).forEach(p=>nested(p.text,at+p.at,'test'));return tree(both.at(-1).text,at+both.at(-1).at,nested,context)}
 const sum=split(code,plus)
 if(sum.length>1)return {all:sum.map(p=>tree(p.text,at+p.at,nested,context))}
 if(code[0]==='('&&closing(code,0)===code.length-1&&split(code.slice(1,-1),(c,i)=>c[i]===','?',':'').length===1)return tree(code.slice(1,-1),at+1,nested,context)
 if(/^['"`]/.test(code)&&skipQuoted(code,0)===code.length-1)return literal(code,at,nested,context)
 const call=code.match(/^(?:[\w$]+\.)*([\w$]+)\(/),whole=call&&closing(code,call[0].length-1)===code.length-1
 if(whole&&['icon','badge'].includes(call[1]))return {text:BREAK}
 if(whole&&['esc','String'].includes(call[1]))return tree(code.slice(call[0].length,-1),at+call[0].length,nested,context)
 groups(code,at,nested,context)
 return {text:VALUE}
}
function literal(code,at,nested,context){
 const all=[];let s=''
 for(let i=1;i<code.length-1;i++){
   if(code[0]==='`'&&code[i]==='$'&&code[i+1]==='{'){
     const end=closing(code,i+1);all.push({text:s});s=''
     all.push(tree(code.slice(i+2,end),at+i+2,nested,context));i=end
   }else if(code[i]==='\\'){
     const u=code.slice(i).match(/^\\u([0-9a-fA-F]{4})/)
     if(u){s+=String.fromCharCode(parseInt(u[1],16));i+=5}else s+={n:'\n',t:'\t'}[code[++i]]??code[i]
   }else s+=code[i]
 }
 all.push({text:s})
 return {all}
}
// The brackets in an expression that is not itself a text.
function groups(code,at,nested,context){
 for(let i=0;i<code.length;i++){
   if(code[i]==='`'){const end=skipQuoted(code,i);literal(code.slice(i,end+1),at+i,nested,context);i=end}
   else if(quoted(code,i))i=skipQuoted(code,i)
   else if('([{'.includes(code[i])){
     const end=closing(code,i),call=code[i]==='('&&code.slice(0,i).match(/([\w$]+)(?:\?\.)?$/)
     nested(code.slice(i+1,end),at+i+1,call?call[1]+'(':context);i=end
   }
 }
}

// ---- a tree as the texts it shows ----
const plainText=t=>t.replace(/&(?:#(\d+)|(\w+));/g,(all,code,name)=>code?String.fromCharCode(+code):entities[name]??all)
function shown(node,emit,html){
 const start={text:'',tag:null,outer:[],quiet:''}
 const flush=s=>{let t=s.text;for(const o of s.outer.toReversed())t=o.text+ELEMENT+t;if(!s.quiet)emit(t);return {...s,text:'',outer:[]}}
 const attributes=(s,tag)=>{if(!/translate="no"/.test(tag))for(const m of tag.matchAll(/(?:title|placeholder|aria-label)="([^"]*)"/g))emit(plainText(m[1]))}
 const literalInto=(s,text)=>{
   for(let i=0;i<text.length;i++){
     const c=text[i]
     if(s.tag!=null){
       const open=(s.tag.match(/"/g)||[]).length%2
       if(c==='>'&&!open){
         const name=(s.tag.match(/^\/?\s*([\w-]+)/)||[])[1]?.toLowerCase()||'',end=s.tag[0]==='/'
         attributes(s,s.tag)
         const own=/translate="no"/.test(s.tag);s={...s,tag:null}
         if(s.quiet){if(end&&name===s.quiet)s={...s,quiet:''}}
         else if(inline.has(name)){
           if(!end)s={...s,outer:[...s.outer,{text:s.text,own:own||silent.has(name)}],text:''}
           else if(s.outer.length){const o=s.outer.at(-1);if(!o.own)emit(s.text);s={...s,outer:s.outer.slice(0,-1),text:o.text+ELEMENT}}
         }else{
           s=flush(s)
           if(!end&&(own||silent.has(name))&&!['input','img','br','hr'].includes(name))s={...s,quiet:name}
         }
       }else s={...s,tag:s.tag+c}
     }else if(html&&c==='<'&&/[a-z/!]/i.test(text[i+1]||''))s={...s,tag:''}
     else if(c===BREAK)s=flush(s)
     else if(html&&c==='&'){const m=text.slice(i).match(/^&(?:#\d+|\w+);/);s={...s,text:s.text+(m?plainText(m[0]):c)};if(m)i+=m[0].length-1}
     else s={...s,text:s.text+c}
   }
   return s
 }
 const unique=list=>[...new Map(list.map(s=>[JSON.stringify(s),s])).values()].slice(0,200)
 const walk=(node,states)=>node.text!=null?unique(states.map(s=>literalInto(s,node.text))):
   node.all?node.all.reduce((st,n)=>walk(n,st),states):unique(node.any.flatMap(n=>walk(n,states)))
 for(const s of walk(node,[start]))if(s.tag==null)flush(s)
}
const clean=t=>t.replace(/\s+/g,' ').trim().replaceAll(VALUE,'{}').replaceAll(BREAK,'').replace(/(\{\}\s?)+(?=\{\})/g,'').trim()
// Tags, not a <model> in a message.
const tags=/<\/?(?:a|abbr|b|br|button|code|details|dialog|div|em|fieldset|form|h[1-6]|header|hr|i|img|input|kbd|label|legend|li|nav|ol|option|optgroup|output|p|pre|progress|section|select|small|span|strong|style|sub|summary|sup|svg|table|tbody|td|textarea|th|thead|tr|ul|video)\b/i
const hasHtml=node=>node.text!=null?tags.test(node.text):(node.all||node.any).some(hasHtml)

// Every text in a file: [{text, line, context, html}]. context is the name before it: a call 'toast(', a key 'label:' or
// a property '.title='.
function scan(source){
 const code=withoutComments(source),found=[]
 const lines=[0];for(let i=0;i<code.length;i++)if(code[i]==='\n')lines.push(i+1)
 const line=at=>{let a=0,b=lines.length;while(b-a>1){const m=(a+b)>>1;lines[m]<=at?a=m:b=m}return a+1}
 const visit=(part,at,context)=>{
   let named=''
   for(const p of split(part,boundary)){
     let text=p.text,start=at+p.at,ctx=named||context
     const key=text.match(/^\s*(?:([\w$]+)|'([^'\n]*)'|"([^"\n]*)")\s*:(?!:)/)
     if(key){start+=key[0].length;text=text.slice(key[0].length);ctx=(key[1]||key[2]||key[3])+':'}
     named=p.op==='='||p.op==='+='?'.'+(text.match(/([\w$]+)\s*$/)||[,''])[1]+'=':''
     if(!/['"`]/.test(text))continue
     const node=tree(text,start,visit,ctx),html=hasHtml(node)
     shown(node,t=>found.push({text:clean(html?t:plainText(t)),line:line(start+text.search(/\S/)),context:ctx,html}),html)
   }
 }
 visit(code,0,'')
 return found
}
// The texts of an HTML file.
function scanHtml(source){const found=[];shown({text:source},t=>found.push({text:clean(t),line:0,context:'',html:true}),true);return found}
module.exports={scan,scanHtml,ELEMENT}
