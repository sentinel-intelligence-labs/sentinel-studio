// Interface languages for Studio and the chat page. The interface is written in English. Each language is one file,
// web/i18n/<code>.json, that maps every English text to its translation: "chat" for the chat page people use, "studio"
// for Studio itself, "answers" for the lines Studio's own blocks write into an answer. en.json lists every text; copy it to add a language (see Developer-guide.md). An empty or missing
// translation shows the English text. {} in a text stands for a part that changes, such as a name ("Close {} tab").
// A translation uses {} for the parts in the same order, or {1}, {2} to put them in another order.
// Sentences are never cut into pieces, because other languages order their words differently: a sentence around a link,
// code or bold words is one text with {} for each of them ("Run {} to create access tokens."), and a text of several
// sentences that has no translation as a whole is translated sentence by sentence.
// The page is translated as it is drawn: text, placeholders, titles and labels for screen readers. Anything inside
// translate="no" keeps its words: answers, messages, names and documents. Names a person typed can look like one of
// Studio's texts ("Museum guide" and "{} guide"), so keep(text) says which texts are theirs; those are left alone.
// The language to show: the chosen one, else the first of the reader's languages that has a file (zh-CN finds zh-CN,
// then zh, then any zh-…), else English. available defaults to the languages Studio has (uiLanguages).
function pickLanguage(choice,preferred,available){
 var have=available||(typeof uiLanguages==='object'?Object.keys(uiLanguages):['en'])
 if(choice&&have.indexOf(choice)>=0)return choice
 var list=preferred||(typeof navigator!=='undefined'?(navigator.languages||[navigator.language]):[])
 var lower=have.map(function(c){return c.toLowerCase()})
 for(var i=0;i<list.length;i++){
  var tag=String(list[i]||'').toLowerCase(),base=tag.split('-')[0]
  if(!base)continue
  var at=lower.indexOf(tag);if(at<0)at=lower.indexOf(base)
  if(at<0)for(var j=0;j<lower.length;j++)if(lower[j].split('-')[0]===base){at=j;break}
  if(at>=0)return have[at]
  if(base==='en')return 'en'
 }
 return 'en'
}
// A function from English text to its translation, or null when the catalog has none or the text is someone's own.
function textTranslator(catalog,keep){
 var exact=new Map(),patterns=[],reverse=new Map(),known=new Map(),sentenceEnd=/([.!?…])\s+(?=[A-Z])/
 Object.keys(catalog||{}).forEach(function(key){
  var value=catalog[key]
  if(typeof value!=='string'||!value)return
  if(key.indexOf('{}')<0){exact.set(key,value);reverse.set(value,key);return}
  var parts=key.split('{}').map(function(p){return p.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')})
  patterns.push({re:new RegExp('^'+parts.join('([\\s\\S]+?)')+'$'),value:value,line:key.indexOf(' · ')>=0,literal:key.replace(/\{\}/g,'').length})
 })
 // Longer fixed text first, so "Settings for {} tools" wins over "Settings for {}".
 patterns.sort(function(a,b){return b.literal-a.literal})
 function fill(value,found){
  var n=0
  return value.replace(/\{(\d*)\}/g,function(_,i){var part=found[i?Number(i)-1:n++];return part==null?'':(exact.get(part)||list(part)||part)})
 }
 // Names in a row, such as "Weather, Calculator and Table", when each is one of Studio's texts. The language file has
 // the separators too: ", ", " and " and " or ".
 function list(text){
  var parts=String(text).split(/(, | and | or )/),out='',i=0
  if(parts.length<3)return null
  while(i<parts.length){
   var j=parts.length-1
   while(j>=i&&!exact.has(parts.slice(i,j+1).join('')))j-=2
   if(j<i)return null
   out+=exact.get(parts.slice(i,j+1).join(''))+(j+1<parts.length?exact.get(parts[j+1])||parts[j+1]:'')
   i=j+2
  }
  return out
 }
 // A changing part does not reach across " · " unless its text has one too, so "{} free" leaves "GPU · 8 GB free" alone,
 // and not into the next sentence.
 function whole(core,any){
  var hit=exact.get(core)
  if(hit!=null)return hit
  for(var i=0;i<patterns.length;i++){
   var f=core.match(patterns[i].re)
   if(f&&(any||patterns[i].line||!f.slice(1).some(function(p){return p.indexOf(' · ')>=0}))&&(any||!f.slice(1).some(function(p){return sentenceEnd.test(p)})))return fill(patterns[i].value,f.slice(1))
  }
  return null
 }
 // Several sentences, when each has a translation. Languages that end a sentence with 。 put no space after it.
 function sentences(core){
  var parts=core.replace(new RegExp(sentenceEnd.source,'g'),'$1\u0000').split('\u0000'),out=''
  if(parts.length<2)return null
  for(var i=0;i<parts.length;i++){
   var said=whole(parts[i])
   if(said==null)return null
   out+=(out&&!/[。！？]$/.test(out)?' ':'')+said
  }
  return out
 }
 function piece(core){var hit=whole(core);if(hit==null)hit=sentences(core);return hit==null?list(core):hit}
 // A typed name that is exactly one of Studio's texts, such as the default "Knowledge base", is still translated.
 function own(core){return !!keep&&!exact.has(core)&&keep(core)}
 function translate(text){
  if(text==null)return null
  var s=String(text),m=s.match(/^(\s*)([\s\S]*?)(\s*)$/),core=m[2].replace(/\s+/g,' ')
  if(!core||!/[A-Za-z]/.test(core))return null
  var hit=known.get(core)
  if(hit===undefined){
   hit=piece(core)
   // A line made of parts, such as "Best GPU · 8k context", is translated part by part.
   if(hit==null&&core.indexOf(' · ')>0){
    var parts=core.split(' · '),out=parts.map(function(p){var t=own(p)?null:piece(p);return t==null?p:t}).join(' · ')
    if(out!==core)hit=out
   }
   if(hit==null)hit=whole(core,true)
   if(known.size>3000)known.clear()
   known.set(core,hit)
  }
  return hit==null||own(core)?null:m[1]+hit+m[3]
 }
 // The translation of a whole text only, without trying its parts.
 translate.whole=function(text){return whole(String(text).trim().replace(/\s+/g,' '))}
 // The translation of a text as it stands in the language file, with its {}.
 translate.entry=function(key){var v=catalog&&Object.prototype.hasOwnProperty.call(catalog,key)?catalog[key]:'';return typeof v==='string'&&v?v:null}
 translate.english=function(text){return reverse.get(String(text).trim())||String(text).trim()}
 // An answer: all of it when it is one of Studio's texts, else the lines Studio's blocks wrote in it.
 var lines=answerTranslator(catalog&&catalog['@answers'])
 translate.answer=function(text){return translate.entry(String(text))||lines(text)}
 return translate
}
// Some blocks write an answer without a model: a report's headings and checks, the weather, a table's total. They write
// English, which the next steps, saved tests and downloads read, and the reader sees each line in their language. Only a
// line that is wholly one of these texts changes, so what a model or a person wrote keeps its words.
// answers is {language, texts}: the "answers" section of a language file.
function answerTranslator(answers){
 var texts=answers&&answers.texts||{},exact=new Map(),patterns=[],end=/([.!?])\s+(?=[A-Z*])/g
 var days=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'],months=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec']
 Object.keys(texts).forEach(function(key){
  var value=texts[key]
  if(typeof value!=='string'||!value)return
  if(key.indexOf('{}')<0){exact.set(key,value);return}
  patterns.push({re:new RegExp('^'+key.split('{}').map(function(p){return p.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')}).join('(.+?)')+'$'),value:value,literal:key.replace(/\{\}/g,'').length,plain:!/[·—(:?…="*]/.test(key)&&key.replace(/\{\}/g,' ').trim().split(/\s+/).length<3})
 })
 patterns.sort(function(a,b){return b.literal-a.literal})
 // "Mon 28 Dec", "Monday, 28 December 2026" or "Mon, 28 Dec 2026, 14:05 GMT+1", the way the language writes a date.
 function date(s){
  var m=s.match(/^((?:Sun|Mon|Tue|Wed|Thu|Fri|Sat)[a-z]*),? (\d{1,2}) ([A-Z][a-z]{2,8})(?: (\d{4}))?(?:,? (?:at )?(\d{2}:\d{2})( [A-Z]\S*)?)?$/)
  if(!m||typeof Intl==='undefined')return null
  var month=months.indexOf(m[3].slice(0,3)),year=Number(m[4])||new Date().getUTCFullYear()-1,long=m[1].length>3
  if(month<0)return null
  var day=function(){return new Date(Date.UTC(year,month,Number(m[2]),12))}
  // Without a year, any year with that weekday on that day does.
  if(!m[4])for(var i=0;i<12&&days[day().getUTCDay()]!==m[1].slice(0,3);i++)year++
  try{return new Intl.DateTimeFormat(answers.language,{timeZone:'UTC',weekday:long?'long':'short',day:'numeric',month:long?'long':'short',year:m[4]?'numeric':undefined}).format(day())+(m[5]?' '+m[5]+(m[6]||''):'')}catch(e){return null}
 }
 // part: s is a changing part of a text. It is often someone's own word, such as a column called "rain", so there only
 // a text of several words is translated. A text of a word or two, such as "{} values", needs a number in its {}.
 function phrase(s,part){
  var hit=!part||s.indexOf(' ')>0?exact.get(s):null
  if(hit==null)hit=date(s)
  for(var i=0;hit==null&&i<patterns.length;i++){
   var f=s.match(patterns[i].re),n=0
   if(f&&(!patterns[i].plain||f.slice(1).every(function(p){return /^-?\d/.test(p)})))hit=patterns[i].value.replace(/\{(\d*)\}/g,function(_,k){var found=f[k?Number(k):++n];return found==null?'':say(found,true)||found})
  }
  return hit==null?null:hit
 }
 // Several sentences, or the parts after a label ("Today: 3 to 8 °C, light rain"), when each has a translation.
 function every(parts,between){
  var out=''
  for(var i=0;i<parts.length;i++){
   var said=/[A-Za-z]{2}/.test(parts[i])?phrase(parts[i]):parts[i]
   if(said==null)return null
   out+=(i?between(out):'')+said
  }
  return out
 }
 function say(s,part){
  var parts=s.replace(end,'$1\u0000').split('\u0000')
  var hit=parts.length>1&&!exact.has(s)?every(parts,function(out){return /[。！？]$/.test(out)?'':' '}):null
  if(hit==null)hit=phrase(s,part)
  if(hit!=null)return hit
  var at=s.indexOf(': '),label=at>0?phrase(s.slice(0,at)):null,when=at>0?date(s.slice(at+2)):null
  if(when!=null)return (label||s.slice(0,at))+(exact.get(': ')||': ')+when
  parts=label==null?null:every(s.slice(at+2).split(', '),function(){return exact.get(', ')||', '})
  return parts==null?null:label+(exact.get(': ')||': ')+parts
 }
 return function(text){
  text=String(text)
  if(!exact.size)return text
  var code=false
  return text.split('\n').map(function(line){
   if(/^\s*\x60\x60\x60/.test(line)){code=!code;return line}
   // A heading or list mark before the words, and a source after them, stay.
   var m=line.match(/^(\s*(?:#{1,6} |[-*] )?)(.*?)((?: \[[^\]]+\])?\s*)$/)
   if(code||!m||!/[A-Za-z]/.test(m[2])||m[2].charAt(0)==='|')return line
   if(/^[a-z]+$/.test(m[2]))return line
   var said=say(m[2]+m[3].trimEnd());if(said!=null)return m[1]+said
   said=say(m[2]);return said==null?line:m[1]+said+m[3]
  }).join('\n')
 }
}
// Translates root and everything later drawn in it. Returns stop() and english(text), which gives the English text
// back for code that compares what is shown. keep(text) is true for a text a person wrote.
function translatePage(catalog,root,keep){
 var translate=textTranslator(catalog,keep),attrs=['placeholder','title','aria-label'],done=new WeakMap()
 root=root||document.documentElement
 // Text inside these keeps its words; a message box or code block still gets its placeholder and title translated.
 var mine='[translate="no"],[contenteditable="true"]',raw='script,style,textarea,pre,code'
 function kept(el){return !el||!!el.closest(mine+','+raw)}
 function labelled(el){return !!el&&!el.closest(mine)}
 function text(node){
  if(done.get(node)===node.nodeValue||kept(node.parentElement))return
  var out=translate(node.nodeValue)
  if(out==null||out===node.nodeValue)return
  // An option without a value uses its text as the value: keep the English one for the code that reads it.
  var parent=node.parentElement
  if(parent&&parent.tagName==='OPTION'&&!parent.hasAttribute('value'))parent.setAttribute('value',parent.textContent)
  node.nodeValue=out;done.set(node,out)
 }
 function attributes(el){
  if(!labelled(el))return
  for(var i=0;i<attrs.length;i++){
   var v=el.getAttribute(attrs[i]);if(!v)continue
   var out=translate(v);if(out!=null&&out!==v)el.setAttribute(attrs[i],out)
  }
 }
 // A sentence with links, code or bold words in it is translated as one text; the elements move to their {}.
 var inline='a,b,strong,em,code,kbd'
 function sentence(el){
  var kids=[].slice.call(el.childNodes).filter(function(n){return n.nodeType===1||n.nodeType===3}),inside=kids.filter(function(n){return n.nodeType===1})
  if(!inside.length||inside.length===kids.length||!inside.every(function(n){return n.matches(inline)}))return
  var value=translate.entry(kids.map(function(n){return n.nodeType===1?'{}':n.nodeValue}).join('').replace(/\s+/g,' ').trim())
  if(value==null)return
  var next=0,box=document.createDocumentFragment()
  value.split(/(\{\d*\})/).forEach(function(part){
   var hole=part.match(/^\{(\d*)\}$/)
   if(hole){var child=inside[hole[1]?Number(hole[1])-1:next++];if(child)box.appendChild(child);return}
   if(part){var words=document.createTextNode(part);done.set(words,part);box.appendChild(words)}
  })
  el.textContent='';el.appendChild(box)
 }
 function visit(node){
  if(node.nodeType===3)return text(node)
  if(node.nodeType!==1)return
  attributes(node)
  if(kept(node))return
  var holders=new Set()
  if(!node.matches(inline))[].forEach.call(node.querySelectorAll(inline),function(n){if(n.parentElement&&!kept(n.parentElement))holders.add(n.parentElement)})
  holders.forEach(sentence)
  var walker=document.createTreeWalker(node,NodeFilter.SHOW_ELEMENT|NodeFilter.SHOW_TEXT,{acceptNode:function(n){
   if(n.nodeType!==1)return NodeFilter.FILTER_ACCEPT
   if(n.matches(mine))return NodeFilter.FILTER_REJECT
   if(n.matches(raw)){attributes(n);return NodeFilter.FILTER_REJECT}
   return NodeFilter.FILTER_ACCEPT
  }})
  for(var n=walker.nextNode();n;n=walker.nextNode()){if(n.nodeType===3)text(n);else attributes(n)}
 }
 visit(root)
 var observer=new MutationObserver(function(records){
  for(var i=0;i<records.length;i++){
   var r=records[i]
   if(r.type==='characterData')text(r.target)
   else if(r.type==='attributes')attributes(r.target)
   else for(var j=0;j<r.addedNodes.length;j++)visit(r.addedNodes[j])
  }
 })
 observer.observe(root,{childList:true,subtree:true,characterData:true,attributes:true,attributeFilter:attrs})
 var title=typeof document!=='undefined'&&translate(document.title);if(title)document.title=title
 return {stop:function(){observer.disconnect()},english:translate.english,translate:translate}
}
// On the server: every language file in web/i18n, read once. A file that is not valid JSON is left out with a warning.
var languageFiles=null
function languagePacks(){
 if(languageFiles)return languageFiles
 var fs=require('node:fs'),path=require('node:path'),dir=path.join(__dirname,'..','i18n')
 languageFiles={}
 for(var name of fs.readdirSync(dir).sort()){
  if(!languageCode(name.replace(/\.json$/,''))||!name.endsWith('.json'))continue
  try{
   var pack=JSON.parse(fs.readFileSync(path.join(dir,name),'utf8'))
   languageFiles[name.slice(0,-5)]={language:String(pack.language||name.slice(0,-5)),chat:Object.assign({},pack.chat,{'@answers':{language:name.slice(0,-5),texts:pack.answers||{}}}),studio:pack.studio||{}}
  }catch(e){console.error('Skipping web/i18n/'+name+': '+e.message)}
 }
 return languageFiles
}
// The languages a browser asks for, from its Accept-Language header, most wanted first.
function acceptedLanguages(header){
 return String(header||'').split(',').map(function(p){var m=p.trim().match(/^([\w-]+)(?:\s*;\s*q=([\d.]+))?/);return m&&{tag:m[1],q:m[2]===undefined?1:Number(m[2])}})
  .filter(Boolean).sort(function(a,b){return b.q-a.q}).map(function(l){return l.tag})
}
// For text a server writes itself, such as a chat app message or a sign-in page: a function from English to the chosen
// language, else the first of the reader's that catalogs {code: texts} has, else English. Its .code is that language.
var languageWords=new WeakMap()
function wordsFor(catalogs,choice,preferred){
 var code=pickLanguage(choice||'',preferred||[],['en'].concat(Object.keys(catalogs).filter(function(c){return c!=='en'}))),catalog=code==='en'?null:catalogs[code]
 if(catalog&&!languageWords.has(catalog))languageWords.set(catalog,textTranslator(catalog))
 var translate=catalog&&languageWords.get(catalog)
 var words=function(text){var out=translate?translate(text):null;return out==null?String(text):out}
 words.code=code
 words.answer=function(text){return translate?translate.answer(text):String(text)}
 return words
}
// Studio's words per language: its own section, and the chat page's, which Studio shows in its test panel and more.
function studioPacks(){
 var packs=languagePacks(),all={}
 for(var code in packs)all[code]=Object.assign({},packs[code].chat,packs[code].studio)
 return all
}
// For a page Studio's own server writes: header is the browser's Accept-Language.
function studioWords(header){return wordsFor(studioPacks(),'',acceptedLanguages(header))}
// A language file's name: a language code such as fr, or with a region such as pt-BR.
function languageCode(code){return typeof code==='string'&&/^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})?$/.test(code)}
if(typeof module!=='undefined')module.exports={
 pickLanguage,textTranslator,answerTranslator,translatePage,languagePacks,languageCode,acceptedLanguages,wordsFor,studioPacks,studioWords,
 get uiLanguages(){var out={},packs=languagePacks();for(var k in packs)out[k]=packs[k].language;return out},
 get chatPageText(){var out={},packs=languagePacks();for(var k in packs)if(k!=='en')out[k]=packs[k].chat;return out}
}
