// Text from images and scanned pages, with Tesseract (tesseract.js, Apache-2.0) running in this Node process.
// The engine and each language's data are npm packages at pinned versions, installed on first use (see packages.js),
// so nothing is fetched while reading and no page leaves this computer. Studio's page renders scanned PDF pages to
// images with pdf.js and sends them here one page at a time.
const fs=require('node:fs'),path=require('node:path')
const {config}=require('./config')
const {packageFolder}=require('./packages')
const engineVersion='7.0.0',dataVersion='1.0.0'
const ocrLanguages={eng:'English',nld:'Dutch',deu:'German',fra:'French',spa:'Spanish',ita:'Italian',por:'Portuguese',pol:'Polish',tur:'Turkish',ukr:'Ukrainian',rus:'Russian',
 ara:'Arabic',hin:'Hindi',chi_sim:'Chinese (simplified)',chi_tra:'Chinese (traditional)',jpn:'Japanese',kor:'Korean'}
const idleMinutes=5
let current=null
// Language codes from a request: one to three known codes, English when none is given.
function ocrLanguageList(value){
 const list=[...new Set((Array.isArray(value)?value:String(value||'eng').split(/[+,\s]+/)).map(String).filter(Boolean))]
 if(!list.length)return ['eng']
 if(list.length>3||!list.every(code=>Object.hasOwn(ocrLanguages,code)))throw Error('Choose up to three OCR languages from the list.')
 return list
}
// Each language's trained data, gathered in one folder because Tesseract reads all of them from one place.
async function languageFolder(list){
 const folder=path.join(config.localFolder,'ocr','languages')
 fs.mkdirSync(folder,{recursive:true})
 for(const code of list){
   const target=path.join(folder,code+'.traineddata.gz')
   if(fs.existsSync(target))continue
   const pkg='@tesseract.js-data/'+code
   const {dir}=await packageFolder('ocr','lang-'+code+'-'+dataVersion,{[pkg]:dataVersion},ocrLanguages[code]+' OCR data')
   const source=path.join(dir,'node_modules','@tesseract.js-data',code,'4.0.0_best_int',code+'.traineddata.gz')
   if(!fs.existsSync(source))throw Error('The '+ocrLanguages[code]+' OCR data is incomplete. Try again.')
   fs.copyFileSync(source,target+'.tmp')
   fs.renameSync(target+'.tmp',target)
 }
 return folder
}
async function worker(list){
 const key=list.join('+')
 if(current?.key===key){clearTimeout(current.idle);return current}
 if(current)stopOcr()
 const engine=await packageFolder('ocr','tesseract-'+engineVersion,{'tesseract.js':engineVersion},'the OCR engine')
 const langPath=await languageFolder(list)
 const {createWorker}=engine.require('tesseract.js')
 const made={key,ready:createWorker(list,1,{langPath,gzip:true,cacheMethod:'none',errorHandler:()=>{}})}
 current=made
 try{made.worker=await made.ready}catch(e){if(current===made)current=null;throw e}
 return made
}
function stopOcr(){
 const old=current
 current=null
 if(old){clearTimeout(old.idle);old.ready.then(w=>w.terminate()).catch(()=>{})}
}
// image: PNG, JPEG, WebP, BMP or TIFF bytes. Returns the text and Tesseract's mean confidence (0 to 100).
async function readImage(image,languages,signal){
 if(!Buffer.isBuffer(image)||!image.length)throw Error('Send an image to read.')
 if(image.length>20e6)throw Error('Send images under 20 MB.')
 const hex=image.subarray(0,12).toString('hex')
 if(!/^(89504e47|ffd8ff|424d|49492a00|4d4d002a)/.test(hex)&&!(hex.startsWith('52494646')&&hex.endsWith('57454250')))throw Error('Send a PNG, JPEG, WebP, BMP or TIFF image.')
 const list=ocrLanguageList(languages)
 signal?.throwIfAborted()
 const w=await worker(list)
 // Tesseract cannot be interrupted part way through a page; a stopped run gets no answer and the worker is restarted.
 let stopped=false
 const stop=()=>{stopped=true;if(current===w)stopOcr()}
 signal?.addEventListener('abort',stop,{once:true})
 const timer=setTimeout(stop,180000)
 try{
   const {data}=await w.worker.recognize(image)
   if(stopped)throw Error('Reading the page was stopped.')
   return {text:String(data.text||'').replace(/[ \t]+\n/g,'\n').replace(/\n{3,}/g,'\n\n').trim(),confidence:Math.round(data.confidence||0)}
 }catch(e){
   if(stopped)throw Error(signal?.aborted?'Reading the page was stopped.':'Reading the page took longer than three minutes.')
   throw Error('Could not read text in the image: '+String(e?.message||e).slice(0,200))
 }finally{
   clearTimeout(timer);signal?.removeEventListener('abort',stop)
   if(current===w){clearTimeout(w.idle);w.idle=setTimeout(stopOcr,idleMinutes*60000);w.idle.unref?.()}
 }
}
module.exports={readImage,stopOcr,ocrLanguages,ocrLanguageList}
