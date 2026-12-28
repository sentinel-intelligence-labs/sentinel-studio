// Run by office-documents.test.js: reads one small file made to hang the reader or fill its memory.
const zlib=require('node:zlib')
const {attachedFileText}=require('../../web/runtime/attachments')
function zip(files){
 const parts=[],dir=[];let at=0
 for(const [name,content] of files){
   const raw=Buffer.from(content),data=zlib.deflateRawSync(raw,{level:9}),n=Buffer.from(name),h=Buffer.alloc(30),c=Buffer.alloc(46)
   h.writeUInt32LE(0x04034b50,0);h.writeUInt16LE(8,8);h.writeUInt32LE(data.length,18);h.writeUInt32LE(raw.length,22);h.writeUInt16LE(n.length,26)
   c.writeUInt32LE(0x02014b50,0);c.writeUInt16LE(8,10);c.writeUInt32LE(data.length,20);c.writeUInt32LE(raw.length,24);c.writeUInt16LE(n.length,28);c.writeUInt32LE(at,42)
   parts.push(h,n,data);dir.push(c,n);at+=30+n.length+data.length
 }
 const d=Buffer.concat(dir),e=Buffer.alloc(22)
 e.writeUInt32LE(0x06054b50,0);e.writeUInt16LE(files.length,8);e.writeUInt16LE(files.length,10);e.writeUInt32LE(d.length,12);e.writeUInt32LE(at,16)
 return Buffer.concat([...parts,d,e])
}
const read=(name,data)=>attachedFileText({name,type:'',data:Buffer.from(data).toString('base64')})
const word=xml=>read('a.docx',zip([['word/document.xml',xml]]))
const sheet=xml=>read('a.xlsx',zip([['xl/workbook.xml','<sheet name="A" r:id="r1"/>'],['xl/_rels/workbook.xml.rels','<Relationship Id="r1" Target="s.xml"/>'],['xl/s.xml',xml]]))
const mail=text=>require('../../web/runtime/imap').parseEmail(Buffer.from(text))
const cases={
 bomb:()=>word(Buffer.alloc(4e8,97)),
 column:()=>sheet('<row><c r="ZZZZZZ1"><v>1</v></c></row>'),
 word:()=>word('<w:p '.repeat(400000)),
 sheet:()=>sheet('<row '.repeat(400000)),
 cells:()=>sheet('<row>'+'<c>'.repeat(500000)+'</row>'),
 html:()=>read('a.html','<svg '.repeat(400000)),
 comment:()=>read('a.html','<!--'.repeat(500000)),
 mail:()=>mail('Content-Type: text/html\r\n\r\n'+'<style '.repeat(400000)),
 mailhead:()=>mail('Content-Type: text/plain; a='+' '.repeat(200000)+'"x"y\r\n\r\nhi'),
 page:()=>require('../../web/runtime/web-tools').pageText('<main '.repeat(200000)+'<a "'.repeat(300000)),
 links:()=>require('../../backend/sources').pageLinks('<a href '.repeat(300000),'https://example.com/')
}
Promise.resolve().then(cases[process.argv[2]]).then(()=>console.log('done'),e=>console.log(/too large once unpacked/.test(e.message)?'refused: too large once unpacked':/no (readable )?text|empty|could not|no rows/i.test(e.message)?'done':'refused: '+e.message))
