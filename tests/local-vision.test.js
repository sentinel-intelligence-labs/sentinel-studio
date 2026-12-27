const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const os=require('node:os')
const path=require('node:path')

const folder=fs.mkdtempSync(path.join(os.tmpdir(),'studio-vision-'))
process.env.STUDIO_SETUPS_FILE=path.join(folder,'setups.json')
const local=require('../backend/local')
const {pdfText,localAttachments}=require('../backend/pdf-text')
const {attachmentParts}=require('../web/runtime/remote')
test.after(()=>fs.rmSync(folder,{recursive:true,force:true}))

// A one-page PDF with these lines of text.
function pdf(lines){
 const stream='BT /F1 14 Tf 72 720 Td 18 TL '+lines.map(l=>'('+l+') Tj T*').join(' ')+' ET'
 const objs=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R] /Count 1 >>','<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>',
  '<< /Length '+stream.length+' >>\nstream\n'+stream+'\nendstream','<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>']
 let out='%PDF-1.4\n';const at=[]
 objs.forEach((o,i)=>{at.push(out.length);out+=(i+1)+' 0 obj\n'+o+'\nendobj\n'})
 const x=out.length
 out+='xref\n0 '+(objs.length+1)+'\n0000000000 65535 f \n'+at.map(o=>String(o).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<< /Size '+(objs.length+1)+' /Root 1 0 R >>\nstartxref\n'+x+'\n%%EOF\n'
 return Buffer.from(out).toString('base64')
}

test('the text of an attached PDF is read on this computer, page by page and within a limit',async()=>{
 const {text,pages}=await pdfText(pdf(['Invoice 4471','Total due: 1,250 EUR']))
 assert.equal(pages,1)
 assert.match(text,/^\[Page 1\]\nInvoice 4471 Total due: 1,250 EUR$/)
 assert.match((await pdfText(pdf(['A long line of text that will be cut'.repeat(3)]),{limit:30})).text,/left out to fit/)
 // A scan has no text, and a broken file cannot be read: both say what to attach instead.
 await assert.rejects(pdfText(pdf([]),{name:'scan.pdf'}),/scan\.pdf has no text to read.*images of its pages/)
 await assert.rejects(pdfText(Buffer.from('not a pdf').toString('base64'),{name:'x.pdf'}),/x\.pdf could not be read/)
})

test('local models get images as images and PDF files as their text',async()=>{
 const image={name:'chart.png',type:'image/png',data:'iVBORw0KGgo='}
 const list=await localAttachments([image,{name:'invoice.pdf',type:'application/pdf',data:pdf(['Total due: 1,250 EUR'])}],8000)
 assert.deepEqual(list[0],image)
 assert.equal(list[1].type,'application/pdf')
 assert.ok(list[1].data,'the PDF itself stays, for the agent\'s workspace')
 const parts=attachmentParts('On device',list)
 assert.deepEqual(parts[0],{type:'image_url',image_url:{url:'data:image/png;base64,iVBORw0KGgo='}})
 assert.equal(parts[1].type,'text')
 assert.match(parts[1].text,/^Attached file invoice\.pdf \(text from the PDF\):\n\[Page 1\]\nTotal due: 1,250 EUR/)
 // A PDF whose text could not be read is refused with a way forward.
 assert.throws(()=>attachmentParts('On device',[{name:'a.pdf',type:'application/pdf',data:'JVBER'}]),/Attach images of its pages, or choose a Claude or OpenAI model/)
})

test('a model file runs with the vision file beside it, F16 first',()=>{
 const dir=path.join(folder,'models');fs.mkdirSync(dir)
 const model=path.join(dir,'my-model-Q4_K_M.gguf')
 fs.writeFileSync(model,'')
 const m={id:'local/my-model',path:model}
 const arg=(list,flag)=>list.includes(flag)?list[list.indexOf(flag)+1]:null
 assert.equal(arg(local.serverArgs(m,{context:4096,layers:'auto',parallel:1},null),'--mmproj'),null)
 for(const n of ['mmproj-F32.gguf','mmproj-BF16.gguf','mmproj-F16.gguf'])fs.writeFileSync(path.join(dir,n),'')
 assert.equal(arg(local.serverArgs(m,{context:4096,layers:'auto',parallel:1},null),'--mmproj'),path.join(dir,'mmproj-F16.gguf'))
 fs.writeFileSync(path.join(dir,'other-Q4_K_M.gguf'),'')
 fs.writeFileSync(path.join(dir,'other-mmproj-F16.gguf'),'')
 assert.equal(local.visionPath(m),null)
 const matching=path.join(dir,'mmproj-my-model-BF16.gguf')
 fs.writeFileSync(matching,'')
 assert.equal(local.visionPath(m),matching)
})

test('built-in models that can see images list their vision file, pinned like the model',async()=>{
 const {models}=require('../backend/local-models.json')
 for(const m of models.filter(m=>/Qwen3\.5|gemma-4/.test(m.id))){
   assert.ok(m.vision,m.id+' has a vision file')
   assert.match(m.vision.url,/^https:\/\/huggingface\.co\/[\w.-]+\/[\w.-]+\/resolve\/[0-9a-f]{40}\/[\w.-]*mmproj[\w.-]*\.gguf$/)
   assert.match(m.vision.hash,/^[0-9a-f]{64}$/)
   assert.ok(m.vision.size>1e8)
 }
 assert.equal(new Set(models.filter(m=>m.vision).map(m=>m.vision.name)).size,models.filter(m=>m.vision).length,'vision files have their own names')
 // Status says which models see images, and what the download costs before they can.
 const status=await local.command('status')
 const qwen2=status.models.find(m=>m.id==='Qwen/Qwen2.5-3B-Instruct'),gemma=status.models.find(m=>m.id==='google/gemma-4-12B-it')
 assert.equal(qwen2.vision,'none')
 assert.ok(['missing','ready'].includes(gemma.vision))
 assert.equal(gemma.visionBytes,175115328)
})
