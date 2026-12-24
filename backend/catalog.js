// The community catalog: a JSON index of templates, tool files and skills that people share.
// Each entry is pinned to the SHA-256 of its file, so an author cannot change a listed file without a new
// listing. Only entries in Studio's own catalog can be marked reviewed; any other index is "Community".
//   {"studioCatalog":1,"items":[{"id":"acme.order-lookup","kind":"tool","name":"…","description":"…",
//     "author":"…","url":"tools/order-lookup.json","sha256":"…","reviewed":true}]}
// A relative url is read next to the index. Files are read over https from public addresses only.
const crypto=require('node:crypto')
const defaultSource='https://raw.githubusercontent.com/sentinel-intelligence-labs/sentinel-studio/main/catalog/index.json'
const kinds=['template','tool','skill']
const text=(v,most)=>typeof v==='string'?v.trim().slice(0,most):''

function checkSource(source){
 const value=String(source||'').trim()||defaultSource
 let url
 try{url=new URL(value)}catch{throw Error('Enter the catalog address, starting with https://.')}
 if(url.protocol!=='https:'||url.username||url.password||value.length>500)throw Error('Enter the catalog address, starting with https://.')
 return url.href
}
function checkIndex(data,source){
 if(!data||data.studioCatalog!==1||!Array.isArray(data.items))throw Error('This address is not a Studio catalog.')
 if(data.items.length>1000)throw Error('A catalog lists up to 1,000 items.')
 const official=source===defaultSource,seen=new Set()
 return data.items.flatMap(i=>{
   if(!i||typeof i!=='object'||!kinds.includes(i.kind))return []
   const id=text(i.id,80),name=text(i.name,80)
   if(!/^[a-z0-9][a-z0-9._-]*$/i.test(id)||!name||seen.has(id)||!/^[a-f0-9]{64}$/i.test(String(i.sha256||'')))return []
   let url
   try{url=new URL(String(i.url||''),source)}catch{return []}
   if(url.protocol!=='https:'||url.username||url.password)return []
   seen.add(id)
   return [{id,kind:i.kind,name,description:text(i.description,300),author:text(i.author,80),url:url.href,sha256:i.sha256.toLowerCase(),reviewed:official&&i.reviewed===true}]
 })
}
function catalog({read=(url,limit,signal)=>require('../web/runtime/web-tools').readWebPage(url,signal,'',{limit})}={}){
 async function fetchFile(url,limit,signal,what){
   const r=await read(url,limit,signal)
   if(r.truncated)throw Error(what+' is larger than '+(limit/1e6)+' MB.')
   return r.data
 }
 async function list(source,signal){
   const address=checkSource(source)
   const data=await fetchFile(address,2e6,signal,'The catalog')
   let index
   try{index=JSON.parse(data.toString('utf8'))}catch{throw Error('This address is not a Studio catalog.')}
   return {source:address,official:address===defaultSource,items:checkIndex(index,address)}
 }
 // One item's file, checked against the hash in the index read now, never one the browser sends.
 async function get(source,id,signal){
   const {items}=await list(source,signal)
   const item=items.find(i=>i.id===id)
   if(!item)throw Error('This item is no longer in the catalog.')
   const data=await fetchFile(item.url,1e6,signal,item.name)
   if(crypto.createHash('sha256').update(data).digest('hex')!==item.sha256)throw Error(item.name+' changed after it was listed in the catalog, so Studio did not install it.')
   const body=data.toString('utf8')
   if(item.kind==='skill')return {item,content:body.replace(/^\uFEFF/,'')}
   try{return {item,content:JSON.parse(body)}}catch{throw Error(item.name+' is not a valid '+item.kind+' file.')}
 }
 return {list,get}
}
module.exports={catalog,checkIndex,checkSource,defaultSource}
