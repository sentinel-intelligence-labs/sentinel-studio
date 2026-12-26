const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),http=require('node:http')
const {readFolder,readPages,htmlText}=require('../backend/sources')

test('a folder yields text files and documents, skipping hidden and unsupported files',async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'src-'))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  fs.mkdirSync(path.join(dir,'sub'));fs.mkdirSync(path.join(dir,'.git'));fs.mkdirSync(path.join(dir,'node_modules'))
  fs.writeFileSync(path.join(dir,'returns.md'),'# Returns\n\nWithin 30 days.')
  fs.writeFileSync(path.join(dir,'sub','page.html'),'<html><head><title>T</title><script>x()</script></head><body><nav>Menu</nav><p>Shipping is free.</p></body></html>')
  fs.writeFileSync(path.join(dir,'sub','manual.pdf'),'%PDF-1.4')
  fs.writeFileSync(path.join(dir,'image.png'),'png')
  fs.writeFileSync(path.join(dir,'tool.exe'),'MZ')
  fs.writeFileSync(path.join(dir,'.git','secret.md'),'no')
  fs.writeFileSync(path.join(dir,'node_modules','x.md'),'no')
  fs.writeFileSync(path.join(dir,'~$lock.docx'),'no')
  const {files}=await readFolder(dir)
  // Images come back for OCR in the page, like PDF files.
  assert.deepEqual(files.map(f=>f.name),['image.png','returns.md','sub/manual.pdf','sub/page.html'])
  assert.equal(Buffer.from(files[0].data,'base64').toString(),'png')
  assert.equal(files[1].text,'# Returns\n\nWithin 30 days.')
  assert.equal(Buffer.from(files[2].data,'base64').toString(),'%PDF-1.4')
  assert.equal(files[3].text,'Shipping is free.')
  await assert.rejects(readFolder('relative/path'),/full folder path/)
  await assert.rejects(readFolder(path.join(dir,'missing')),/not found/)
  await assert.rejects(readFolder(path.join(dir,'returns.md')),/not a file/)
})

test('page text keeps the main content as paragraphs and drops menus and scripts',()=>{
  const {title,text}=htmlText('<title>Help &amp; FAQ</title><header>Top</header><nav>Home | About</nav><main><h1>Returns</h1><p>Items can be returned within <b>30&nbsp;days</b>.</p><ul><li>Unused</li><li>With receipt</li></ul><table><tr><td>A</td><td>B</td></tr></table></main><footer>©</footer>')
  assert.equal(title,'Help & FAQ')
  assert.equal(text,'Returns\n\nItems can be returned within 30 days.\n\n- Unused\n\n- With receipt\n\nA | B |')
})

test('a website crawl follows links under the starting address only',async t=>{
  const pages={'/docs/':'<main><p>Start</p><a href="a">A</a><a href="/docs/b#x">B</a><a href="/blog/">Blog</a><a href="https://other.example/">X</a><a href="logo.png">L</a></main>','/docs/a':'<p>Page A</p><a href="/docs/">back</a>','/docs/b':'<p>Page B</p>','/blog/':'<p>Blog</p>'}
  const server=http.createServer((req,res)=>{
    const body=pages[req.url]
    if(!body){res.writeHead(404);return res.end()}
    res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});res.end(body)
  })
  await new Promise(r=>server.listen(0,'127.0.0.1',r))
  t.after(()=>server.close())
  const base='http://127.0.0.1:'+server.address().port
  const one=await readPages(base+'/docs/',1)
  assert.deepEqual(one.files.map(f=>f.text),['Start\n\nA B Blog X L'])
  const all=await readPages(base+'/docs/',10)
  assert.deepEqual(all.files.map(f=>f.text.split('\n')[0]),['Start','Page A','Page B'])
  assert.match(all.files[1].name,/^127\.0\.0\.1:\d+\/docs\/a$/)
  await assert.rejects(readPages(base+'/missing'),/answered 404/)
  await assert.rejects(readPages('file:///c:/x'),/https:/)
  await assert.rejects(readPages('https://user:pw@example.com/'),/https:/)
})

test('a partial sync keeps the snapshot, a complete sync honors deletions and preserves manual notes',async()=>{
  const source={kind:'folder',path:'C:/Policies',files:['Policies/a.txt','Policies/b.txt']}
  const block={value:'[Policies/a.txt] Old policy.\n\n[Policies/b.txt] Shipping.\n\nManual notes.'}
  let data={files:[{name:'a.txt',text:'Updated policy.'}],skipped:['b.txt']}
  const context={studioHeaders:()=>({}),setTimeout(){},setInterval(){},fetch:async()=>({ok:true,json:async()=>data})}
  require('node:vm').runInNewContext(fs.readFileSync(require.resolve('../web/sources.js'),'utf8'),context)
  await assert.rejects(context.syncSource(block,source),/Kept the previous snapshot/)
  data.skipped=[]
  const result=await context.syncSource(block,source)
  assert.equal(result.value,'Manual notes.\n\n[Policies/a.txt] Updated policy.')
  data.files=[]
  await assert.rejects(context.syncSource(block,source),/No readable passages/)
})

test('the folder picker returns the chosen folder, nothing when cancelled, and asks for a typed path without a picker',async()=>{
  const {pickFolder}=require('../backend/sources')
  const node=process.execPath
  assert.equal(await pickFolder(undefined,[['no-such-picker-program',[]],[node,['-e','process.stdout.write("C:\\\\Docs\\\\Policies\\n")']]]),'C:\\Docs\\Policies')
  assert.equal(await pickFolder(undefined,[[node,['-e','']]]),null)
  await assert.rejects(pickFolder(undefined,[['no-such-picker-program',[]]]),/Type the folder path/)
})
