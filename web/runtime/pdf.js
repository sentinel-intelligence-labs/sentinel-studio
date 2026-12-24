// Reads the text of PDF files with pdf.js, the same way in Studio and in server packages (which ship pdf.js in
// vendor/ when they include an autonomous agent). Each PDF is read in a worker thread: an error pdf.js raises
// outside its promises ends that worker, not the server. Only function declarations: packages copy them.

// Where pdf.js is: a server package's vendor/ folder, or Studio's web/vendor.
function pdfVendorDir(){
 const fs=require('node:fs'),path=require('node:path')
 return [path.join(__dirname,'vendor'),path.join(__dirname,'..','vendor'),path.join(__dirname,'..','web','vendor')].find(d=>fs.existsSync(path.join(d,'pdf.min.mjs')))||null
}
// Runs in the worker: pdf.js is written for browsers, so the few browser features it touches while loading are
// stubbed, and JavaScript features newer than Node 22 and 24 are added. Reading text needs none of the browser parts.
function pdfWorkerMain(){
 const {parentPort,workerData}=require('node:worker_threads'),path=require('node:path'),{pathToFileURL}=require('node:url')
 const {base64,vendor,limit=200000,name='The PDF',scans=0}=workerData
 const add=(target,key,value)=>{if(!target[key])Object.defineProperty(target,key,{value,configurable:true,writable:true})}
 globalThis.DOMMatrix??=class DOMMatrix{constructor(){Object.assign(this,{a:1,b:0,c:0,d:1,e:0,f:0})}}
 globalThis.Path2D??=class Path2D{}
 globalThis.ImageData??=class ImageData{}
 add(Uint8Array.prototype,'toHex',function(){return Buffer.from(this.buffer,this.byteOffset,this.byteLength).toString('hex')})
 add(Uint8Array.prototype,'toBase64',function(){return Buffer.from(this.buffer,this.byteOffset,this.byteLength).toString('base64')})
 for(const type of [Map,WeakMap]){
   add(type.prototype,'getOrInsert',function(key,value){if(!this.has(key))this.set(key,value);return this.get(key)})
   add(type.prototype,'getOrInsertComputed',function(key,make){if(!this.has(key))this.set(key,make(key));return this.get(key)})
 }
 add(Math,'sumPrecise',values=>{let sum=0;for(const v of values)sum+=v;return sum})
 add(Promise,'try',(fn,...args)=>new Promise(resolve=>resolve(fn(...args))))
 ;(async()=>{
   // pdf.js prints a note about its Node build when it loads; it is not useful here.
   const warn=console.warn,log=console.log
   console.warn=console.log=()=>{}
   let pdf
   try{pdf=await import(pathToFileURL(path.join(vendor,'pdf.min.mjs')).href)}finally{console.warn=warn;console.log=log}
   pdf.GlobalWorkerOptions.workerSrc=pathToFileURL(path.join(vendor,'pdf.worker.min.mjs')).href
   const task=pdf.getDocument({data:new Uint8Array(Buffer.from(base64,'base64')),isEvalSupported:false,useWasm:false,disableFontFace:true,verbosity:0})
   let text='',pages=0,cut=false
   const scanned=[]
   try{
     const doc=await task.promise
     pages=doc.numPages
     for(let i=1;i<=pages;i++){
       const page=await doc.getPage(i)
       const words=(await page.getTextContent()).items.map(v=>v.str).join(' ').replace(/[ \t]+/g,' ').trim()
       // With scans, a page without a text layer gives its largest image, for OCR on the Studio server.
       if(scans&&scanned.length<scans&&words.replace(/\s/g,'').length<20){
         const ops=await page.getOperatorList()
         let best=null
         for(let k=0;k<ops.fnArray.length;k++){
           const fn=ops.fnArray[k]
           if(fn!==pdf.OPS.paintImageXObject&&fn!==pdf.OPS.paintInlineImageXObject)continue
           const arg=ops.argsArray[k][0]
           const img=typeof arg==='string'?await new Promise(r=>(arg.startsWith('g_')?page.commonObjs:page.objs).get(arg,r)):arg
           if(img?.data&&img.width*img.height>(best?best.width*best.height:0))best=img
         }
         if(best&&best.width*best.height>=40000)scanned.push({page:i,words,width:best.width,height:best.height,kind:best.kind,data:Buffer.from(best.data.buffer,best.data.byteOffset,best.data.byteLength)})
       }
       page.cleanup()
       if(words)text+='[Page '+i+']\n'+words+'\n\n'
       if(text.length>limit){text=text.slice(0,limit);cut=true;break}
     }
   }catch(e){
     throw Error(/password/i.test(e?.name+' '+e?.message)?name+' is password protected. Remove the password and attach it again.':name+' could not be read. Attach an unlocked PDF, or images of its pages.')
   }finally{await task.destroy().catch(()=>{})}
   if(scanned.length)return {text:text.trim(),pages,scans:scanned}
   if(!text.trim())throw Error(name+' has no text to read, such as a scan. Attach images of its pages instead.')
   return {text:text.trim()+(cut?'\n\n[The rest of the PDF was left out to fit the model\'s context.]':''),pages}
 })().then(result=>parentPort.postMessage({result}),e=>parentPort.postMessage({error:e.message}))
}
// The text of a PDF given as base64, page by page, up to limit characters. Throws a message a person can act on.
function readPdfText(base64,options={}){
 const {Worker}=require('node:worker_threads'),name=options.name||'The PDF'
 const vendor=options.vendor||pdfVendorDir()
 if(!vendor)return Promise.reject(Error('Reading PDF files needs pdf.js, which this installation does not include.'))
 return new Promise((resolve,reject)=>{
   const worker=new Worker('('+pdfWorkerMain.toString()+')()',{eval:true,workerData:{base64,vendor,limit:options.limit,name,scans:options.scans||0}})
   let settled=false
   const end=(fn,value)=>{if(settled)return;settled=true;clearTimeout(timer);worker.terminate();fn(value)}
   const unreadable=()=>end(reject,Error(name+' could not be read. Attach an unlocked PDF, or images of its pages.'))
   const timer=setTimeout(()=>end(reject,Error(name+' took too long to read. Use a smaller PDF, or images of its pages.')),45000)
   worker.once('message',m=>m.error?end(reject,Error(m.error)):end(resolve,m.result))
   worker.once('error',unreadable)
   worker.once('exit',unreadable)
 })
}
if(typeof module!=="undefined")module.exports={readPdfText,pdfVendorDir,pdfWorkerMain}
