// Interface languages for Studio and the chat page. The interface is written in English. Each language is one file,
// web/i18n/<code>.json, that maps every English text to its translation: "chat" for the chat page people use, "studio"
// for Studio itself. en.json lists every text; copy it to add a language (see Developer-guide.md). An empty or missing
// translation shows the English text. {} in a text stands for a part that changes, such as a name ("Close {} tab").
// A translation uses {} for the parts in the same order, or {1}, {2} to put them in another order.
// The page is translated as it is drawn: text, placeholders, titles and labels for screen readers. Anything inside
// translate="no" keeps its words: answers, messages, names and documents.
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
// A function from English text to its translation, or null when the catalog has none.
function textTranslator(catalog){
 var exact=new Map(),patterns=[],reverse=new Map()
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
  return value.replace(/\{(\d*)\}/g,function(_,i){var part=found[i?Number(i)-1:n++];return part==null?'':(exact.get(part)||part)})
 }
 // A changing part does not reach across " · " unless its text has one too, so "{} free" leaves "GPU · 8 GB free" alone.
 function whole(core,any){
  var hit=exact.get(core)
  if(hit!=null)return hit
  for(var i=0;i<patterns.length;i++){
   var f=core.match(patterns[i].re)
   if(f&&(any||patterns[i].line||!f.slice(1).some(function(p){return p.indexOf(' · ')>=0})))return fill(patterns[i].value,f.slice(1))
  }
  return null
 }
 function translate(text){
  if(text==null)return null
  var s=String(text),m=s.match(/^(\s*)([\s\S]*?)(\s*)$/),core=m[2].replace(/\s+/g,' ')
  if(!core||!/[A-Za-z]/.test(core))return null
  var hit=whole(core)
  // A line made of parts, such as "Best GPU · 8k context", is translated part by part.
  if(hit==null&&core.indexOf(' · ')>0){
   var parts=core.split(' · '),out=parts.map(function(p){var t=whole(p);return t==null?p:t}).join(' · ')
   hit=out!==core?out:whole(core,true)
  }
  return hit==null?null:m[1]+hit+m[3]
 }
 // The translation of a whole text only, without trying its parts.
 translate.whole=function(text){return whole(String(text).trim().replace(/\s+/g,' '))}
 translate.english=function(text){return reverse.get(String(text).trim())||String(text).trim()}
 return translate
}
// Translates root and everything later drawn in it. Returns stop() and english(text), which gives the English text
// back for code that compares what is shown.
function translatePage(catalog,root){
 var translate=textTranslator(catalog),attrs=['placeholder','title','aria-label'],done=new WeakMap()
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
 function visit(node){
  if(node.nodeType===3)return text(node)
  if(node.nodeType!==1)return
  attributes(node)
  if(kept(node))return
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
   languageFiles[name.slice(0,-5)]={language:String(pack.language||name.slice(0,-5)),chat:pack.chat||{},studio:pack.studio||{}}
  }catch(e){console.error('Skipping web/i18n/'+name+': '+e.message)}
 }
 return languageFiles
}
// A language file's name: a language code such as fr, or with a region such as pt-BR.
function languageCode(code){return typeof code==='string'&&/^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})?$/.test(code)}
if(typeof module!=='undefined')module.exports={
 pickLanguage,textTranslator,translatePage,languagePacks,languageCode,
 get uiLanguages(){var out={},packs=languagePacks();for(var k in packs)out[k]=packs[k].language;return out},
 get chatPageText(){var out={},packs=languagePacks();for(var k in packs)if(k!=='en')out[k]=packs[k].chat;return out}
}
