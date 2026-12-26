// Light or dark. Studio follows the system unless the person picks one in Settings → Appearance; when the system
// states no preference, Studio is dark. The dark colours are computed from the light stylesheets when Studio loads,
// so every style has a dark version without a second copy: backgrounds and lines turn dark, text turns light,
// accents keep their hue. Shadows, text that sits on a coloured fill and fills that are already dark stay as they are.
// Loaded in <head> after the stylesheets, before the page is drawn, so there is no light flash.
const studioTheme=(()=>{
 const key='studio.theme'
 const dark=matchMedia('(prefers-color-scheme: dark)'),light=matchMedia('(prefers-color-scheme: light)')
 const choice=()=>{try{return localStorage.getItem(key)||''}catch{return ''}}
 const isDark=()=>{const c=choice();return c==='dark'||(c!=='light'&&(dark.matches||!light.matches))}
 // sRGB ↔ OKLab, so lightness can change while hue stays the same.
 const lin=c=>c<=.04045?c/12.92:((c+.055)/1.055)**2.4,gam=c=>c<=.0031308?12.92*c:1.055*c**(1/2.4)-.055
 function toLab(r,g,b){
   ;[r,g,b]=[r,g,b].map(v=>lin(v/255))
   const l=Math.cbrt(.4122214708*r+.5363325363*g+.0514459929*b),m=Math.cbrt(.2119034982*r+.6806995451*g+.1073969566*b),s=Math.cbrt(.0883024619*r+.2817188376*g+.6299787005*b)
   return [.2104542553*l+.793617785*m-.0040720468*s,1.9779984951*l-2.428592205*m+.4505937099*s,.0259040371*l+.7827717662*m-.808675766*s]
 }
 function fromLab(L,A,B){
   const l=(L+.3963377774*A+.2158037573*B)**3,m=(L-.1055613458*A-.0638541728*B)**3,s=(L-.0894841775*A-1.291485548*B)**3
   return [4.0767416621*l-3.3077115913*m+.2309699292*s,-1.2684380046*l+2.6097574011*m-.3413193965*s,-.0041960863*l-.7034186147*m+1.707614701*s]
     .map(v=>Math.round(Math.min(1,Math.max(0,gam(Math.max(0,v))))*255))
 }
 // role: 'text' for colour, 'fill' for backgrounds, 'accent' for colour variables (used for both), 'line' for the rest.
 function darken(r,g,b,role){
   const [L,A,B]=toLab(r,g,b)
   if(role==='text'&&L>.85)return null
   if(role==='fill'&&L<.32)return null
   // Modelled on VS Code's Dark Modern theme: neutral greys (#181818 panels, a #1f1f1f canvas, #3c3c3c lines) and
   // #cccccc text, about 11:1, so the contrast is crisp without the glare of white on black. Near-grey colours lose
   // their tint; real colours keep their hue. Accent fills keep their lightness; accent text and colour variables
   // get lighter so they stay readable.
   const grey=Math.hypot(A,B)<.06
   // One blue: the stylesheets' many shades of the brand blue become the logo's, #3265fa for fills and a lighter
   // #73a0ff of the same hue for text and lines, so links, selected tabs and buttons match.
   const hue=Math.atan2(B,A)*180/Math.PI
   if(L>=.4&&L<.66&&Math.hypot(A,B)>.14&&hue>-102&&hue<-88)return role==='fill'?[50,101,250]:[115,160,255]
   let L2,k
   if(L>=.8){
     if(role==='fill'){L2=Math.min(.205+(1-L)*2.2,.36);k=grey?0:.3}
     else{L2=.24+(1-L)*1.1;k=grey?0:.3}
   }else if(L>=.45){
     if(role==='fill'){L2=L;k=.9}
     else if(role==='accent'){L2=L+(.85-L)*(grey?.5:.3);k=grey?0:.9}
     else{L2=L+(.85-L)*.5;k=grey?0:.85}
   }else{L2=.9-L*.2;k=grey?0:.6}
   return fromLab(L2,A*k,B*k)
 }
 const named={white:[255,255,255],black:[0,0,0]}
 const token=/#[0-9a-f]{3,8}\b|rgba?\([^)]*\)|\b(?:white|black)\b/gi
 function parse(t){
   t=t.toLowerCase()
   if(named[t])return [...named[t],1]
   if(t[0]==='#'){
     let h=t.slice(1);if(h.length<=4)h=[...h].map(c=>c+c).join('')
     return [0,2,4].map(i=>parseInt(h.slice(i,i+2),16)).concat(h.length===8?parseInt(h.slice(6,8),16)/255:1)
   }
   const n=t.replace(/rgba?\(|\)/g,'').split(/[\s,\/]+/).filter(Boolean)
   const a=n[3]===undefined?1:n[3].endsWith('%')?parseFloat(n[3])/100:parseFloat(n[3])
   return [...n.slice(0,3).map(Number),a]
 }
 function value(prop,v){
   if(/shadow|filter/.test(prop))return v
   const role=prop==='color'||prop.endsWith('text-fill-color')?'text':prop.startsWith('background')?'fill':prop.startsWith('--')?'accent':'line'
   return v.replace(token,t=>{
     const [r,g,b,a]=parse(t)
     if([r,g,b].some(Number.isNaN))return t
     const out=darken(r,g,b,role)
     return out?(a<1?'rgba('+out.join(', ')+', '+Math.round(a*1000)/1000+')':'rgb('+out.join(', ')+')'):t
   })
 }
 // Each changed declaration keeps its light values, so switching back restores them exactly.
 const saved=new Map()
 // Parts designed dark in both themes, such as the home banner, keep their colours, and so do rules written for dark
 // mode itself (html.dark ...).
 const fixed=/\.welcome\b|\.miniFlow\b|\.eyebrow\b|^html\.dark\b/
 function rules(list,fn){for(const rule of list){if(rule.style&&!fixed.test(rule.selectorText||''))fn(rule.style);if(rule.cssRules)rules(rule.cssRules,fn)}}
 function convert(sheet){
   let list;try{list=sheet.cssRules}catch{return}
   rules(list,style=>{
     if(saved.has(style))return
     const changes=[]
     for(let i=0;i<style.length;i++){
       const prop=style[i],v=style.getPropertyValue(prop)
       if(!v||!token.test(v)){token.lastIndex=0;continue}
       token.lastIndex=0
       const next=value(prop,v)
       if(next!==v)changes.push([prop,v,next,style.getPropertyPriority(prop)])
     }
     if(!changes.length)return
     saved.set(style,changes)
     for(const [prop,,next,priority] of changes)style.setProperty(prop,next,priority)
   })
 }
 function restore(){for(const [style,changes] of saved)for(const [prop,v,,priority] of changes)style.setProperty(prop,v,priority);saved.clear()}
 function apply(){
   const on=isDark(),root=document.documentElement
   root.classList.toggle('dark',on);root.style.colorScheme=on?'dark':'light'
   if(on)for(const sheet of document.styleSheets)convert(sheet);else restore()
 }
 // Stylesheets added later, such as the code editor's, turn dark when they load.
 document.addEventListener('load',e=>{if(e.target.tagName==='LINK'&&e.target.sheet&&isDark())convert(e.target.sheet)},true)
 dark.addEventListener('change',apply);light.addEventListener('change',apply)
 apply()
 return {choice,isDark,apply,set(v){try{if(v)localStorage.setItem(key,v);else localStorage.removeItem(key)}catch{}apply()}}
})()
