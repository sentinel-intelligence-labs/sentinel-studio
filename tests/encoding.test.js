const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path')

// UTF-8 text read once as Windows-1252 and written back turns ✓ into "âœ“" and · into "Â·". People see it at once.
const garbled=/â€|âœ|Ã[\u00a0-\u00bf]|Â[·\u00a0]/
function files(dir){
  return fs.readdirSync(dir,{withFileTypes:true}).flatMap(e=>{
    const p=path.join(dir,e.name)
    if(e.isDirectory())return e.name==='vendor'?[]:files(p)
    return /\.(js|cjs|css|html|json)$/.test(e.name)?[p]:[]
  })
}

test('Studio and runtime files have no text garbled by a wrong encoding',()=>{
  const root=path.join(__dirname,'..')
  const found=[...files(path.join(root,'web')),path.join(root,'server.js')].filter(f=>garbled.test(fs.readFileSync(f,'utf8')))
  assert.deepEqual(found.map(f=>path.relative(root,f)),[])
})
