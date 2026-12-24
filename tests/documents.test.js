// PDF files and images in an autonomous agent's workspace: read_pdf and view_image, the same in tests and deployments.
const test=require('node:test'),assert=require('node:assert/strict')
const fs=require('node:fs'),os=require('node:os'),path=require('node:path')
const {runAutonomous}=require('../web/runtime/autonomy')
const {agentMessages}=require('../web/runtime/remote')
const {readPdfText}=require('../web/runtime/pdf')

// A one-page PDF with these lines of text.
function pdf(lines){
 const stream='BT /F1 14 Tf 72 720 Td 18 TL '+lines.map(l=>'('+l+') Tj T*').join(' ')+' ET'
 const objs=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R] /Count 1 >>','<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>',
  '<< /Length '+stream.length+' >>\nstream\n'+stream+'\nendstream','<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>']
 let out='%PDF-1.4\n';const at=[]
 objs.forEach((o,i)=>{at.push(out.length);out+=(i+1)+' 0 obj\n'+o+'\nendobj\n'})
 const x=out.length
 out+='xref\n0 '+(objs.length+1)+'\n0000000000 65535 f \n'+at.map(o=>String(o).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<< /Size '+(objs.length+1)+' /Root 1 0 R >>\nstartxref\n'+x+'\n%%EOF\n'
 return Buffer.from(out)
}
// A 1x1 PNG.
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==','base64')
function memoryFiles(entries){
 const store=new Map(Object.entries(entries))
 return {list:()=>[...store].map(([name,data])=>({name,size:data.length})),
   read:name=>{if(!store.has(name))throw Error('No file named '+name+' in the workspace.');return {name,data:store.get(name)}},
   write:(name,data)=>{store.set(name,Buffer.from(data));return {name,size:data.length}}}
}
const call=(name,input,id=name)=>({id,name,input})

test('an agent reads a PDF in its workspace, and is pointed to read_pdf when it opens one as text',async()=>{
 const seen=[]
 const replies=[{text:'',calls:[call('read_file',{path:'invoice.pdf'})]},{text:'',calls:[call('read_pdf',{path:'invoice.pdf'})]},{text:'Total 1,250 EUR.',calls:[]}]
 const turn=async r=>{seen.push(structuredClone(r.conversation));return replies.shift()}
 const caps={files:memoryFiles({'invoice.pdf':pdf(['Invoice 4471','Total due: 1,250 EUR'])}),readPdf:(b64,name)=>readPdfText(b64,{name})}
 const result=await runAutonomous({task:'What is due?',turn,caps,limits:{review:false}})
 assert.equal(result.answer,'Total 1,250 EUR.')
 const results=seen.at(-1).filter(m=>m.role==='tool').map(m=>m.results[0].content)
 assert.match(results[0],/is a PDF file.*Read its text with read_pdf/)
 assert.match(results[1],/^invoice\.pdf · 1 page\n\n\[Page 1\]\nInvoice 4471 Total due: 1,250 EUR/)
})

test('an agent whose model sees images looks at one; the image goes to the model and later drops out',async()=>{
 const seen=[],tools=[]
 const replies=[{text:'',calls:[call('view_image',{path:'chart.png'})]},{text:'',calls:[call('list_files',{},'l1')]},{text:'',calls:[call('list_files',{x:1},'l2')]},{text:'',calls:[call('list_files',{x:2},'l3')]},{text:'The chart is fine.',calls:[]}]
 const turn=async r=>{seen.push(structuredClone(r.conversation));tools.push(r.tools.map(t=>t.name));return replies.shift()}
 await runAutonomous({task:'Check the chart',turn,caps:{files:memoryFiles({'chart.png':png,'notes.txt':Buffer.from('hi')}),vision:true},limits:{review:false}})
 assert.ok(tools[0].includes('view_image'))
 const opened=seen[1].find(m=>m.role==='tool').results[0]
 assert.deepEqual(opened.images.map(i=>[i.name,i.type]),[['chart.png','image/png']])
 // OpenAI-style providers and local models get the image in a user message after the tool results.
 const messages=agentMessages({provider:'OpenAI',instructions:'x',conversation:seen[1]})
 assert.equal(messages.at(-1).role,'user')
 assert.match(messages.at(-1).content[1].image_url.url,/^data:image\/png;base64,/)
 // Two rounds later the image is no longer sent, and the agent is told how to see it again.
 const later=seen.at(-1).find(m=>m.role==='tool').results[0]
 assert.equal(later.images,undefined)
 assert.match(later.content,/use view_image again/)
})

test('a model that cannot see images is not offered view_image',async()=>{
 const tools=[]
 await runAutonomous({task:'x',turn:async r=>{tools.push(r.tools.map(t=>t.name));return {text:'Done.',calls:[]}},caps:{files:memoryFiles({})},limits:{review:false}})
 assert.ok(!tools[0].includes('view_image'))
 assert.ok(!tools[0].includes('read_pdf'))
})
