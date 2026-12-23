// Reads the text of attached PDF files on this computer, for local models: llama.cpp takes text and images but not
// PDF files. The reader itself is shared with autonomous agents and server packages (web/runtime/pdf.js).
const {readPdfText}=require('../web/runtime/pdf')

const pdfText=(base64,options)=>readPdfText(base64,options)

// Attachments a local model can take: images as they are, each PDF with its text added (the model gets the text; the
// file itself stays, so an autonomous agent can open it again). The PDFs share limit characters.
async function localAttachments(list,limit){
 if(!list?.length)return list
 const pdfs=list.filter(a=>a.type==='application/pdf').length
 return Promise.all(list.map(async a=>a.type!=='application/pdf'?a:
   {...a,text:typeof a.text==='string'?a.text:(await pdfText(a.data,{name:a.name,limit:Math.floor(limit/pdfs)})).text}))
}
module.exports={pdfText,localAttachments}
