// The ZIP that Export projects writes, and reading it back.
const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path'),zlib=require('node:zlib')
const source=fs.readFileSync(path.join(__dirname,'..','web','deploy.js'),'utf8').replace(/\r\n/g,'\n')
const take=start=>{const a=source.indexOf(start);assert.ok(a>=0,start);return source.slice(a,source.indexOf('\n}\n',a)+2)}
const {zipFiles,unzipFiles}=new Function(take('function zipFiles(')+'\n'+take('async function unzipFiles(')+'\nreturn {zipFiles,unzipFiles}')()

test('a backup reads back exactly, and only the wanted files',async()=>{
  const files={'project-1-A.json':'{"name":"Größe 数据"}','project-2-B.json':'{}','notes.txt':'x'}
  assert.deepEqual({...await unzipFiles(zipFiles(files))},files)
  assert.deepEqual(Object.keys(await unzipFiles(zipFiles(files),n=>n.endsWith('.json'))),['project-1-A.json','project-2-B.json'])
})
// A ZIP as other programs write it: compressed, inside a folder.
function packed(name,text,{method=8,flags=0}={}){
  const n=Buffer.from(name),data=method===8?zlib.deflateRawSync(text):Buffer.from(text),local=Buffer.alloc(30),index=Buffer.alloc(46),end=Buffer.alloc(22)
  local.writeUInt32LE(0x04034b50,0);local.writeUInt16LE(flags,6);local.writeUInt16LE(method,8);local.writeUInt32LE(data.length,18);local.writeUInt32LE(text.length,22);local.writeUInt16LE(n.length,26)
  index.writeUInt32LE(0x02014b50,0);index.writeUInt16LE(flags,8);index.writeUInt16LE(method,10);index.writeUInt32LE(data.length,20);index.writeUInt32LE(text.length,24);index.writeUInt16LE(n.length,28)
  end.writeUInt32LE(0x06054b50,0);end.writeUInt16LE(1,8);end.writeUInt16LE(1,10);end.writeUInt32LE(index.length+n.length,12);end.writeUInt32LE(local.length+n.length+data.length,16)
  return Buffer.concat([local,n,data,index,n,end])
}
test('a backup packed again by another program opens too',async()=>{
  assert.deepEqual({...await unzipFiles(new Blob([packed('Backup/a.json','{"a":1}'.repeat(500))]))},{'Backup/a.json':'{"a":1}'.repeat(500)})
})
test('damaged, encrypted, unknown and oversized ZIP files give a clear error',async()=>{
  await assert.rejects(unzipFiles(new Blob(['not a zip'])),/damaged/)
  const cut=packed('a.json','{}');cut.writeUInt32LE(0xffffff,cut.length-6)
  await assert.rejects(unzipFiles(new Blob([cut])),/damaged/)
  const broken=packed('a.json','{"a":1}'.repeat(50));broken.fill(255,36,50)
  await assert.rejects(unzipFiles(new Blob([broken])),/damaged/)
  await assert.rejects(unzipFiles(new Blob([packed('a.json','{}',{method:0,flags:1})])),/cannot read this kind/)
  await assert.rejects(unzipFiles(new Blob([packed('a.json','{}',{method:12})])),/cannot read this kind/)
  await assert.rejects(unzipFiles(new Blob([packed('a.json',' '.repeat(1e6))]),()=>true,1000),/too large/)
})
