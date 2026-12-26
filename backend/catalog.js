// The community catalog: a JSON index of templates, tool files and skills that people share.
// Each entry is pinned to the SHA-256 of its file, so an author cannot change a listed file without a new
// listing. Only entries in Studio's own catalog can be marked reviewed; any other index is "Community".
//   {"studioCatalog":1,"items":[{"id":"acme.order-lookup","kind":"tool","name":"…","description":"…",
//     "author":"…","url":"tools/order-lookup.json","sha256":"…","reviewed":true}]}
// A relative url is read next to the index. Files are read over https from public addresses only.
// Studio's own catalog is also the template gallery, so new templates need no new Studio. It is read live; the last
// good copy is kept in the data folder, and the copy in the Studio download (catalog/) is used when neither is there.
const crypto=require('node:crypto'),path=require('node:path')
const defaultSource='https://raw.githubusercontent.com/sentinel-intelligence-labs/sentinel-studio/main/catalog/index.json'
const kinds=['template','tool','skill','connector']
const text=(v,most)=>typeof v==='string'?v.trim().slice(0,most):''
const repoBase=defaultSource.replace(/catalog\/index\.json$/,'')
// A template's name, description and category in other languages: {"zh":{"name":"…","description":"…"}}.
function translations(v){
 if(!v||typeof v!=='object'||Array.isArray(v))return undefined
 const out={}
 for(const [lang,t] of Object.entries(v).slice(0,40)){
   if(!/^[a-z]{2,3}(-[A-Za-z]{2,4})?$/.test(lang)||!t||typeof t!=='object')continue
   const one={name:text(t.name,80),description:text(t.description,300),category:text(t.category,40)}
   for(const k of Object.keys(one))if(!one[k])delete one[k]
   if(Object.keys(one).length)out[lang]=one
 }
 return Object.keys(out).length?out:undefined
}

function checkSource(source){
 const value=String(source||'').trim()||defaultSource
 let url
 try{url=new URL(value)}catch{throw Error('Enter the catalog address, starting with https://.')}
 if(url.protocol!=='https:'||url.username||url.password||value.length>500)throw Error('Enter the catalog address, starting with https://.')
 return url.href
}
// A connector: an MCP server entry in the MCP Registry's server.json format, with one https streamable-http remote.
// Returns what Studio uses from it: {name, title, description, url, website, category}.
function checkConnector(c){
 if(!c||typeof c!=='object'||Array.isArray(c))throw Error('is not a connector file.')
 const title=text(c.title,80),description=text(c.description,300)
 if(!/^[a-z0-9.-]+\/[a-z0-9._-]+$/i.test(String(c.name||''))||String(c.name).length>200)throw Error('needs a name such as com.example/server.')
 if(!title)throw Error('needs a title.')
 if(!description)throw Error('needs a description.')
 const remote=Array.isArray(c.remotes)?c.remotes.find(r=>r&&r.type==='streamable-http'):null
 let url
 try{url=new URL(String(remote?.url||''))}catch{}
 if(!url||url.protocol!=='https:'||url.username||url.password||/[{}]/.test(remote.url)||remote.url.length>500)throw Error('needs a streamable-http remote with an https address.')
 let website=''
 try{const w=new URL(String(c.websiteUrl||''));if(w.protocol==='https:')website=w.href}catch{}
 const meta=c._meta?.['ai.sentinel-intelligence/studio']||{}
 return {name:c.name,title,description,url:url.href,website,category:text(meta.category,40)}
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
   const more={}
   if(text(i.category,40))more.category=text(i.category,40)
   if(i.kind==='template'){
     if(/^[A-Za-z0-9]{1,40}$/.test(String(i.icon||'')))more.icon=i.icon
     const tr=translations(i.translations)
     if(tr)more.translations=tr
   }
   return [{id,kind:i.kind,name,description:text(i.description,300),author:text(i.author,80),url:url.href,sha256:i.sha256.toLowerCase(),reviewed:official&&i.reviewed===true,...more}]
 })
}
// root: the Studio folder, whose catalog/ is the copy that came with this version. cache: a folder in the data folder.
// local: use only that copy for Studio's own catalog (STUDIO_CATALOG=local), as tests and offline sites do.
function catalog({read=(url,limit,signal)=>require('../web/runtime/web-tools').readWebPage(url,signal,'',{limit}),root,cache,local=false,fs=require('node:fs'),now=Date.now}={}){
 async function fetchFile(url,limit,signal,what){
   const r=await read(url,limit,signal)
   if(r.truncated)throw Error(what+' is larger than '+(limit/1e6)+' MB.')
   return r.data
 }
 const cached=name=>{try{return cache&&fs.readFileSync(path.join(cache,name))}catch{return null}}
 const keep=(name,data)=>{try{if(cache){fs.mkdirSync(path.join(cache,'files'),{recursive:true});fs.writeFileSync(path.join(cache,name),data)}}catch{}}
 // The file in this Studio's own folder for an address in Studio's repository, if there is one.
 const shipped=url=>{
   if(!root||!url.startsWith(repoBase))return null
   const file=path.resolve(root,decodeURIComponent(url.slice(repoBase.length)))
   if(!file.startsWith(path.resolve(root)+path.sep))return null
   try{return fs.readFileSync(file)}catch{return null}
 }
 const parse=(data,address)=>{
   let index
   try{index=JSON.parse(data.toString('utf8'))}catch{throw Error('This address is not a Studio catalog.')}
   return checkIndex(index,address)
 }
 // quick: the gallery asks often, so a copy read in the last 15 minutes is used without asking GitHub again.
 async function list(source,signal,{quick=false}={}){
   const address=checkSource(source),official=address===defaultSource
   if(official&&local){
     const copy=shipped(address)
     if(!copy)throw Error('This Studio has no copy of its catalog.')
     return {source:address,official,offline:true,items:parse(copy,address)}
   }
   if(official&&quick){
     try{const age=now()-Number(cached('index.time'));if(age>=0&&age<15*60000)return {source:address,official,items:parse(cached('index.json'),address)}}catch{}
   }
   try{
     const data=await fetchFile(address,2e6,signal,'The catalog')
     const items=parse(data,address)
     if(official){keep('index.json',data);keep('index.time',String(now()))}
     return {source:address,official,items}
   }catch(e){
     // Offline, or GitHub did not answer: the last copy read, else the one that came with this Studio.
     const copy=official&&(cached('index.json')||shipped(address))
     if(!copy)throw e
     return {source:address,official,offline:true,items:parse(copy,address)}
   }
 }
 // One item's file, checked against the hash in the index read now, never one the browser sends.
 async function get(source,id,signal){
   // The list may be up to 15 minutes old. When a file was updated since, the list is read again once, so an
   // updated template opens at once rather than failing its hash check.
   let item,data,named,official
   for(const quick of [true,false]){
     let items
     ;({items,official}=await list(source,signal,{quick}))
     item=items.find(i=>i.id===id)
     if(!item)throw Error('This item is no longer in the catalog.')
     named='files/'+item.sha256
     const matches=d=>d&&crypto.createHash('sha256').update(d).digest('hex')===item.sha256
     data=cached(named)
     if(matches(data))break
     const copy=official?shipped(item.url):null
     if(matches(copy)){data=copy;break}
     if(official&&local)throw Error(item.name+' is not in this Studio’s copy of the catalog.')
     data=await fetchFile(item.url,1e6,signal,item.name)
     if(matches(data))break
     if(!quick)throw Error(item.name+' changed after it was listed in the catalog, so Studio did not install it.')
   }
   keep(named,data)
   const body=data.toString('utf8')
   if(item.kind==='skill')return {item,content:body.replace(/^\uFEFF/,'')}
   let content
   try{content=JSON.parse(body)}catch{throw Error(item.name+' is not a valid '+item.kind+' file.')}
   if(item.kind==='connector')try{checkConnector(content)}catch(e){throw Error(item.name+' '+e.message)}
   return {item,content}
 }
 return {list,get}
}
module.exports={catalog,checkConnector,checkIndex,checkSource,defaultSource}
