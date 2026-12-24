// Scanned PDF files for local models: pages without a text layer give their image, which OCR reads on this computer.
// The PDF here wraps tests/fixtures/ocr-sample.png as the only content of its page. Real OCR runs when STUDIO_TEST_OCR=1.
const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),zlib=require('node:zlib')
const {readPdfText}=require('../web/runtime/pdf')
const {pdfText,pagePng}=require('../backend/pdf-text')

// An 8-bit RGB PNG's compressed rows go into the PDF as they are, with the PNG predictor.
function scannedPdf(png,{caption=''}={}){
 const width=png.readUInt32BE(16),height=png.readUInt32BE(20),idat=[]
 for(let at=8;at<png.length;){const len=png.readUInt32BE(at),type=png.toString('latin1',at+4,at+8);if(type==='IDAT')idat.push(png.subarray(at+8,at+8+len));at+=12+len}
 const image=Buffer.concat(idat)
 const content=Buffer.from('q 612 0 0 340 0 400 cm /Im1 Do Q'+(caption?' BT /F1 12 Tf 40 40 Td ('+caption+') Tj ET':''))
 const objects=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
   '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /XObject << /Im1 4 0 R >> /Font << /F1 6 0 R >> >> /Contents 5 0 R >>',
   ['<< /Type /XObject /Subtype /Image /Width '+width+' /Height '+height+' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode /DecodeParms << /Predictor 15 /Colors 3 /BitsPerComponent 8 /Columns '+width+' >> /Length '+image.length+' >>',image],
   ['<< /Length '+content.length+' >>',content],'<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>']
 const parts=[Buffer.from('%PDF-1.4\n')],offsets=[]
 const size=()=>parts.reduce((n,p)=>n+p.length,0)
 objects.forEach((o,i)=>{offsets.push(size());parts.push(Buffer.from((i+1)+' 0 obj\n'+(Array.isArray(o)?o[0]+'\nstream\n':o+'\n')));if(Array.isArray(o))parts.push(o[1],Buffer.from('\nendstream\n'));parts.push(Buffer.from('endobj\n'))})
 const xref=size()
 parts.push(Buffer.from('xref\n0 '+(objects.length+1)+'\n0000000000 65535 f \n'+offsets.map(o=>String(o).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<< /Size '+(objects.length+1)+' /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF\n'))
 return Buffer.concat(parts)
}
const sample=fs.readFileSync(path.join(__dirname,'fixtures','ocr-sample.png'))

test('a scanned page gives its image, and the server turns it into a PNG for OCR',async()=>{
 const pdf=scannedPdf(sample).toString('base64')
 await assert.rejects(readPdfText(pdf,{name:'scan.pdf'}),/scan\.pdf has no text to read/)
 const r=await readPdfText(pdf,{name:'scan.pdf',scans:5})
 assert.equal(r.scans.length,1)
 const s=r.scans[0]
 assert.deepEqual([s.page,s.width,s.height,s.kind],[1,900,500,2])
 const png=pagePng(s)
 assert.equal(png.readUInt32BE(16),900)
 // The pixels survive the trip: the PNG's rows are the sample's rows.
 const rows=buf=>{const parts=[];for(let at=8;at<buf.length;){const len=buf.readUInt32BE(at);if(buf.toString('latin1',at+4,at+8)==='IDAT')parts.push(buf.subarray(at+8,at+8+len));at+=12+len}return zlib.inflateSync(Buffer.concat(parts))}
 const unfilter=raw=>{const out=Buffer.alloc(900*3*500),bpp=3,w=900*3;for(let y=0;y<500;y++){const f=raw[y*(w+1)],src=raw.subarray(y*(w+1)+1,(y+1)*(w+1)),at=y*w;for(let x=0;x<w;x++){const a=x>=bpp?out[at+x-bpp]:0,b=y?out[at-w+x]:0,c=x>=bpp&&y?out[at-w+x-bpp]:0,p=a+b-c,pa=Math.abs(p-a),pb=Math.abs(p-b),pc=Math.abs(p-c);out[at+x]=(src[x]+[0,a,b,(a+b)>>1,pa<=pb&&pa<=pc?a:pb<=pc?b:c][f])&255}}return out}
 assert.ok(unfilter(rows(png)).equals(unfilter(rows(sample))))
 const gray=pagePng({width:9,height:1,kind:1,data:Buffer.from([0b10100000,0b10000000])})
 assert.deepEqual([...zlib.inflateSync(gray.subarray(41,gray.length-16))],[0,255,0,255,0,0,0,0,0,255])
})

test('OCR text takes the place of a scanned page; errors say what to do',async()=>{
 const pdf=scannedPdf(sample).toString('base64')
 const seen=[]
 const r=await pdfText(pdf,{name:'scan.pdf'},{ocr:async png=>{seen.push(png.length);return {text:'Invoice 42\nTotal 18.50'}}})
 assert.equal(seen.length,1)
 assert.deepEqual([r.text,r.ocr],['[Page 1]\nInvoice 42\nTotal 18.50',1])
 await assert.rejects(pdfText(pdf,{name:'scan.pdf'},{ocr:async()=>{throw Error('offline')}}),/scan\.pdf is a scan, and OCR could not read it: offline/)
 await assert.rejects(pdfText(pdf,{name:'scan.pdf'},{ocr:async()=>({text:' '})}),/even with OCR/)
 // A short caption is not enough text: the page is still read with OCR, and the longer reading wins.
 const captioned=await pdfText(scannedPdf(sample,{caption:'Scan 1'}).toString('base64'),{},{ocr:async()=>({text:'The whole scanned page'})})
 assert.equal(captioned.text,'[Page 1]\nThe whole scanned page')
})

test('OCR reads a scanned PDF on this computer',{skip:process.env.STUDIO_TEST_OCR!=='1'&&'set STUDIO_TEST_OCR=1 to download the OCR engine'},async()=>{
 process.env.STUDIO_LOCAL_FOLDER??=fs.mkdtempSync(path.join(os.tmpdir(),'studio-ocr-'))
 const {stopOcr}=require('../backend/ocr')
 try{
   const r=await pdfText(scannedPdf(sample).toString('base64'),{name:'scan.pdf'})
   assert.ok(r.text.replace(/\s/g,'').length>20,r.text)
 }finally{stopOcr()}
})
