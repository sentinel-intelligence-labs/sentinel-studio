// Documents for knowledge and attachments: PowerPoint slides with tables and notes, saved web pages, and OCR of an
// image. OCR downloads the engine and English data (about 50 MB) on first use, so it runs when STUDIO_TEST_OCR=1.
const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs'),os=require('node:os'),path=require('node:path')
const {attachedFileText,htmlDocumentText,readableFile}=require('../web/runtime/attachments')
const {writeZip}=require('../scripts/package.cjs')
const {execFile}=require('node:child_process')

function pptx(t){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'studio-pptx-'))
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
 const file=path.join(dir,'deck.pptx'),x=s=>Buffer.from(s)
 const rel=(id,target)=>'<Relationship Id="'+id+'" Type="x" Target="'+target+'"/>'
 const para=t=>'<a:p><a:r><a:t>'+t+'</a:t></a:r></a:p>'
 writeZip(file,[
   {name:'ppt/presentation.xml',mode:0o644,data:x('<p:presentation><p:sldIdLst><p:sldId id="257" r:id="rId3"/><p:sldId id="256" r:id="rId2"/></p:sldIdLst></p:presentation>')},
   {name:'ppt/_rels/presentation.xml.rels',mode:0o644,data:x('<Relationships>'+rel('rId2','slides/slide1.xml')+rel('rId3','slides/slide2.xml')+'</Relationships>')},
   {name:'ppt/slides/slide1.xml',mode:0o644,data:x('<p:sld>'+para('Second in order')+'<a:tbl><a:tr><a:tc><a:txBody>'+para('Region')+'</a:txBody></a:tc><a:tc><a:txBody>'+para('Revenue')+'</a:txBody></a:tc></a:tr><a:tr><a:tc><a:txBody>'+para('North')+'</a:txBody></a:tc><a:tc><a:txBody>'+para('2.5M &amp; up')+'</a:txBody></a:tc></a:tr></a:tbl></p:sld>')},
   {name:'ppt/slides/slide2.xml',mode:0o644,data:x('<p:sld>'+para('Q4 results')+para('Revenue grew 12%')+'</p:sld>')},
   {name:'ppt/slides/_rels/slide2.xml.rels',mode:0o644,data:x('<Relationships>'+rel('rId1','../notesSlides/notesSlide1.xml')+'</Relationships>')},
   {name:'ppt/notesSlides/notesSlide1.xml',mode:0o644,data:x('<p:notes>'+para('Mention Rotterdam.')+para('2')+'</p:notes>')}])
 return {name:'deck.pptx',data:fs.readFileSync(file).toString('base64')}
}

test('PowerPoint slides come in presentation order, with tables as rows and speaker notes',async t=>{
 const deck=pptx(t)
 assert.ok(readableFile(deck))
 assert.equal(await attachedFileText(deck),'Slide 1\nQ4 results\nRevenue grew 12%\nSpeaker notes: Mention Rotterdam.\n\nSlide 2\nSecond in order\nRegion | Revenue\nNorth | 2.5M & up')
 assert.match(await attachedFileText(deck,{limit:20}),/\[cut at 20 characters\]$/)
})

test('saved web pages give their main text without scripts, menus or footers',async()=>{
 const html='<html><head><title>Shipping FAQ</title><script>var secret=1</script></head><body><nav>Home</nav><main><h1>Shipping FAQ</h1><p>Orders ship in <b>2 days</b>&nbsp;&mdash; free.</p><table><tr><th>Zone</th><th>Days</th></tr><tr><td>EU</td><td>3</td></tr></table></main><footer>Legal</footer></body></html>'
 assert.equal(htmlDocumentText(html),'Shipping FAQ\n\nOrders ship in 2 days — free.\n\nZone | Days |\nEU | 3 |')
 assert.equal(await attachedFileText({name:'faq.HTML',data:Buffer.from(html).toString('base64')}),htmlDocumentText(html))
})

// Files that once kept the reader busy for good, or used up the memory. Each runs in its own process, which is ended
// after a while: a reader that hangs cannot be stopped from inside.
test('small files made to hang or fill the memory are read or refused quickly',async()=>{
 const cases=['bomb','column','word','sheet','cells','html','comment','mail','mailhead','page','links']
 const run=name=>new Promise(done=>execFile(process.execPath,['--max-old-space-size=700',path.join(__dirname,'fixtures','hostile-files.cjs'),name],{timeout:60000,windowsHide:true},(e,out)=>done(name+': '+(e?(e.killed?'stuck':'crashed'):out.trim()))))
 const results=[]
 for(let i=0;i<cases.length;i+=4)results.push(...await Promise.all(cases.slice(i,i+4).map(run)))
 assert.deepEqual(results,cases.map(name=>name+': '+(name==='bomb'?'refused: too large once unpacked':'done')))
})

test('OCR reads the text in an image on this computer',{skip:process.env.STUDIO_TEST_OCR!=='1'&&'set STUDIO_TEST_OCR=1 to download the OCR engine'},async()=>{
 process.env.STUDIO_LOCAL_FOLDER??=fs.mkdtempSync(path.join(os.tmpdir(),'studio-ocr-'))
 const {readImage,stopOcr,ocrLanguageList}=require('../backend/ocr')
 try{
   const r=await readImage(fs.readFileSync(path.join(__dirname,'fixtures','ocr-sample.png')),['eng'])
   assert.match(r.text,/Refund policy 2026/)
   assert.match(r.text,/return unused items within 30 days/)
   assert.ok(r.confidence>80)
   await assert.rejects(readImage(Buffer.from('plain text'),['eng']),/PNG, JPEG/)
   assert.throws(()=>ocrLanguageList(['eng','klingon']),/OCR languages/)
   assert.deepEqual(ocrLanguageList(''),['eng'])
 }finally{stopOcr()}
})
