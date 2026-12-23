// Built-in tool module, loaded by web/runtime/tools/index.js. It receives the helpers shared by the modules before it
// and returns {shared, tools}: helpers for later modules and the engine, and tool definitions by name.
function toolReadWebPage(kit){
// Web addresses in a message: full ones, and bare ones such as example.com/page.
function webAddresses(text){
 const found=String(text||'').match(/\bhttps?:\/\/[^\s<>"'`]+|\b(?:www\.)?(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+(?:com|org|net|edu|gov|io|ai|dev|app|co|uk|de|nl|fr|eu|info|news|blog|ca|au|jp|in|us|me|tv|wiki)(?:\/[^\s<>"'`]*)?/gi)||[]
 return [...new Set(found.map(u=>u.replace(/[.,;:!?)\]}'"]+$/,'')))]
}
// Built-in tools. Each names its model input, its rules for agents without a model, and how it runs.
return {
 shared:{},
 tools:{
 'Read web page':{
   server:true,fields:['title','url'],
   description:'reading the text of a web page the user gives the address of',
   summary:'Reads the text of a public web page whose address is in the message, or was in the conversation, so the agent can summarise it or answer from it. Pages on this computer or a private network, sign-in pages and PDFs are not read. Runs on the Studio server or the deployed agent.',
   schema:{url:{type:'string'}},
   instruction:()=>'url: the web address the user wants read, copied exactly from the message or the conversation. Use "" when there is none.',
   rules:text=>({url:webAddresses(text)[0]||'',question:String(text).slice(0,500)}),
   fromModel(v,text,recent){
     // Only an address the user wrote: never one the model made up.
     const said=webAddresses(text+' '+recent),url=String(v.url||'').trim()
     const chosen=said.find(u=>u===url||url.includes(u.replace(/^https?:\/\//,'')))||webAddresses(text)[0]||said[said.length-1]||''
     return {url:chosen,question:String(text).slice(0,500)}
   },
   label:i=>i.url||'no web address',
   run:(i,ctx)=>i.url?ctx.server({url:i.url,question:i.question}):{clarification:true,answer:'Which page should I read? Paste its address, such as https://example.com/page.'}
 }
 }
}
}
if(typeof module!=='undefined')module.exports=toolReadWebPage
