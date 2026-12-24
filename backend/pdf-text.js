// Reads the text of attached PDF files on this computer, for local models: llama.cpp takes text and images but not
// PDF files. The reader itself is shared with autonomous agents and server packages (web/runtime/pdf.js). Pages
// without a text layer (scans) are read with OCR (backend/ocr.js), up to scanPages pages per file.
const zlib=require('node:zlib')
const {readPdfText}=require('../web/runtime/pdf')
const scanPages=30

// A PNG of a page image as pdf.js decodes it: kind 1 is 1 bit grey (1 is white), 2 is RGB, 3 is RGBA.
function pagePng({width,height,kind,data:pixels}){
 const data=Buffer.from(pixels.buffer,pixels.byteOffset,pixels.byteLength)
 const channels=kind===1?1:kind===3?4:3,row=width*channels,raw=Buffer.alloc((row+1)*height)
 const packed=Math.ceil(width/8)
 for(let y=0;y<height;y++){
   const at=y*(row+1)+1
   if(kind===1)for(let x=0;x<width;x++)raw[at+x]=data[y*packed+(x>>3)]&(128>>(x&7))?255:0
   else data.copy(raw,at,y*row,(y+1)*row)
 }
 const chunk=(type,body)=>{
   const head=Buffer.alloc(8);head.writeUInt32BE(body.length,0);head.write(type,4,'latin1')
   const crc=Buffer.alloc(4);crc.writeUInt32BE(zlib.crc32(Buffer.concat([head.subarray(4),body])),0)
   return Buffer.concat([head,body,crc])
 }
 const ihdr=Buffer.alloc(13)
 ihdr.writeUInt32BE(width,0);ihdr.writeUInt32BE(height,4);ihdr[8]=8;ihdr[9]=kind===1?0:kind===3?6:2
 return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',ihdr),chunk('IDAT',zlib.deflateSync(raw)),chunk('IEND',Buffer.alloc(0))])
}

// The text of a PDF, with scanned pages read by OCR. read and ocr can be replaced in tests.
async function pdfText(base64,options={},{read=readPdfText,ocr=(png,signal)=>require('./ocr').readImage(png,['eng'],signal)}={}){
 const r=await read(base64,{...options,scans:scanPages})
 if(!r.scans?.length)return r
 const name=options.name||'The PDF',limit=options.limit||200000
 // Pages with text as pdf.js read them, then each scanned page in its place.
 const pages=new Map([...r.text.matchAll(/\[Page (\d+)\]\n([\s\S]*?)(?=\n\n\[Page \d+\]\n|$)/g)].map(m=>[+m[1],m[2].trim()]))
 for(const s of r.scans){
   let found=''
   try{found=String((await ocr(pagePng(s),options.signal))?.text||'').trim()}
   catch(e){if(!pages.size)throw Error(name+' is a scan, and OCR could not read it: '+e.message)}
   if(found.replace(/\s/g,'').length>s.words.replace(/\s/g,'').length)pages.set(s.page,found)
   else if(s.words)pages.set(s.page,s.words)
 }
 let text=[...pages].sort((a,b)=>a[0]-b[0]).filter(([,t])=>t).map(([n,t])=>'[Page '+n+']\n'+t).join('\n\n')
 if(!text.trim())throw Error(name+' has no text to read, even with OCR. Attach images of its pages instead.')
 const cut=text.length>limit
 if(cut)text=text.slice(0,limit)
 return {text:text+(cut?'\n\n[The rest of the PDF was left out to fit the model\'s context.]':''),pages:r.pages,ocr:r.scans.length}
}

// Attachments a local model can take: images as they are, each PDF with its text added (the model gets the text; the
// file itself stays, so an autonomous agent can open it again). The PDFs share limit characters.
async function localAttachments(list,limit){
 if(!list?.length)return list
 const pdfs=list.filter(a=>a.type==='application/pdf').length
 return Promise.all(list.map(async a=>a.type!=='application/pdf'?a:
   {...a,text:typeof a.text==='string'?a.text:(await pdfText(a.data,{name:a.name,limit:Math.floor(limit/pdfs)})).text}))
}
module.exports={pdfText,localAttachments,pagePng}
