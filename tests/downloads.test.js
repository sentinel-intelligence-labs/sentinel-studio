const test=require('node:test'),assert=require('node:assert/strict')
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),http=require('node:http'),crypto=require('node:crypto')
const folder=fs.mkdtempSync(path.join(os.tmpdir(),'studio-downloads-'))
process.env.STUDIO_LOCAL_FOLDER=folder
const {root,filePath,partPath,present,downloaded,remaining,remove,download}=require('../backend/downloads')
const data=crypto.randomBytes(400000),hash=crypto.createHash('sha256').update(data).digest('hex')
// What the server does with each request in turn: send everything, or drop the connection after some bytes.
let plan=[],asked=[],ranges=true
const server=http.createServer((req,res)=>{
 const step=plan.shift()||{},from=Number(/bytes=(\d+)-/.exec(req.headers.range||'')?.[1]||0)
 asked.push(from)
 if(step.status){res.writeHead(step.status);res.end();return}
 const at=ranges?from:0
 res.writeHead(at?206:200,{'Content-Length':data.length-at,...(at?{'Content-Range':'bytes '+at+'-'+(data.length-1)+'/'+data.length}:{})})
 if(step.drop)res.write(data.subarray(at,at+step.drop),()=>setTimeout(()=>res.destroy(),50))
 else if(step.hold)res.write(data.subarray(at,at+step.hold))
 else res.end(data.subarray(at))
})
let made=0,url
const file=()=>({name:'model-'+(++made)+'.gguf',size:data.length,hash,url})
const state=()=>({done:0}),never=new AbortController().signal
const begin=(steps=[],o={})=>{plan=steps;asked=[];ranges=o.ranges!==false}
test.before(()=>new Promise(done=>server.listen(0,'127.0.0.1',()=>{url='http://127.0.0.1:'+server.address().port+'/model';done()})))
test.after(()=>{server.closeAllConnections();server.close();fs.rmSync(folder,{recursive:true,force:true})})
const complete=f=>{assert.deepEqual(fs.readFileSync(filePath(f)),data);assert.equal(fs.existsSync(partPath(f)),false)}

test('the tests use their own folder',()=>assert.equal(path.resolve(root),path.resolve(folder)))
test('a lost connection continues by itself where it stopped',async()=>{
 const f=file(),s=state()
 begin([{drop:150000},{status:503}])
 await download(f,s,never)
 complete(f)
 assert.equal(s.done,data.length)
 assert.equal(asked[0],0)
 assert.ok(asked[1]>0&&asked[2]===asked[1],String(asked))
})
test('a cancelled download is kept, counted and continued',async()=>{
 const f=file(),stop=new AbortController(),s=state()
 begin([{hold:150000}])
 const run=download(f,s,stop.signal)
 while(!s.done)await new Promise(r=>setTimeout(r,10))
 stop.abort()
 await assert.rejects(run)
 const kept=downloaded(f)
 assert.ok(kept>0&&kept<data.length)
 assert.equal(remaining([f]),data.length-kept)
 assert.equal(present(f),false)
 begin()
 const next=state()
 await download(f,next,never)
 complete(f)
 assert.deepEqual(asked,[kept])
 assert.equal(next.done,data.length)
 assert.equal(remaining([f]),0)
})
test('a server that cannot continue sends the file again',async()=>{
 const f=file(),s=state()
 fs.writeFileSync(partPath(f),data.subarray(0,1000))
 begin([],{ranges:false})
 await download(f,s,never)
 complete(f);assert.equal(s.done,data.length)
})
test('a damaged part is not used: the download starts again',async()=>{
 const f=file(),s=state()
 fs.writeFileSync(partPath(f),Buffer.alloc(1000,7))
 begin()
 await download(f,s,never)
 complete(f)
 assert.deepEqual(asked,[1000,0]);assert.equal(s.done,data.length)
 // One that is longer than the file is not continued at all.
 const g=file()
 fs.writeFileSync(partPath(g),Buffer.alloc(data.length+5));begin()
 await download(g,state(),never)
 complete(g);assert.deepEqual(asked,[0])
})
test('a complete part needs no download, and a damaged file is downloaded again',async()=>{
 const f=file()
 fs.writeFileSync(partPath(f),data);begin()
 await download(f,state(),never)
 complete(f);assert.deepEqual(asked,[])
 fs.writeFileSync(filePath(f),Buffer.alloc(data.length))
 const s=state()
 await download(f,s,never)
 complete(f);assert.deepEqual(asked,[0]);assert.equal(s.done,data.length)
})
test('a file that is not the pinned one is refused and not kept',async()=>{
 const f={...file(),hash:'0'.repeat(64)}
 begin()
 await assert.rejects(download(f,state(),never),/File verification failed/)
 assert.deepEqual([present(f),downloaded(f)],[false,0])
 begin()
 await assert.rejects(download({...file(),size:1000},state(),never),/Unexpected file size/)
})
test('without a connection the person hears it at once',async()=>{
 const f={...file(),url:'http://127.0.0.1:1/model'}
 await assert.rejects(download(f,state(),never),/^Error: Download failed\. Check the network/)
 fs.writeFileSync(partPath(f),data.subarray(0,1000))
 await assert.rejects(download(f,state(),never),/The download stopped/)
 assert.equal(downloaded(f),1000)
 begin([{status:404}])
 await assert.rejects(download(file(),state(),never),/HTTP 404/)
})
test('two installs that need the same file download it once, and deleting removes what a stopped download left',async()=>{
 const f=file()
 begin()
 await Promise.all([download(f,state(),never),download(f,state(),never)])
 complete(f);assert.deepEqual(asked,[0])
 fs.writeFileSync(partPath(f),'left')
 remove(f)
 assert.deepEqual([fs.existsSync(filePath(f)),fs.existsSync(partPath(f))],[false,false])
})
