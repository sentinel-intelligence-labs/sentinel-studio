// Studio's interface language: the one chosen under Settings → Language, else the browser's when Studio has it.
// Its words load before the page is drawn, so nothing shows in English first. The server makes i18n/<code>.js from
// web/i18n/<code>.json, and i18n/languages.js names the languages there (uiLanguages).
var studioLanguage=(function(){
 var choice='';try{choice=localStorage.getItem('studio.language')||''}catch(e){}
 var code=pickLanguage(choice)
 document.documentElement.lang=code
 if(code!=='en')document.write('<script src="i18n/'+code+'.js"><\/script>')
 return {code:code,choice:choice,english:function(t){return String(t)},translate:function(){return null}}
})()
// Each catalog calls this with its strings.
function studioCatalog(code,catalog){
 if(code!==studioLanguage.code)return
 var page=translatePage(catalog,document.documentElement,function(text){return typeof ownWords==='function'&&ownWords(text)})
 studioLanguage.english=page.english;studioLanguage.translate=page.translate
}
