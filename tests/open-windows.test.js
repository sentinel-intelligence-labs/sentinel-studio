const test=require('node:test')
const assert=require('node:assert/strict')
const http=require('node:http'),net=require('node:net'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),cp=require('node:child_process')
const {openWindows,pageScript}=require('../backend/open-windows')
const wait=ms=>new Promise(r=>setTimeout(r,ms))
// A slow computer gets time: only what must not happen is checked after a fixed wait.
const stops=async s=>{for(const end=Date.now()+10000;!s.stopped&&Date.now()<end;)await wait(20);assert.equal(s.stopped,1)}

async function studio(t,{keep=()=>false,times={closed:150,lost:2000,first:10000}}={}){
  const server=http.createServer((req,res)=>res.end('ok'))
  await new Promise(r=>server.listen(0,'127.0.0.1',r))
  // The windows are closed too: one left open by a failed test would keep the whole run waiting.
  const sockets=new Set();server.on('connection',k=>{sockets.add(k);k.on('close',()=>sockets.delete(k))})
  t.after(()=>{server.close();for(const k of sockets)k.destroy()})
  const port=server.address().port,s={port,stopped:0}
  s.windows=openWindows(server,{port,keep,stop:()=>{s.stopped++},times})
  s.open=async()=>{const w=new WebSocket('ws://127.0.0.1:'+port+'/window',{headers:{Origin:'http://127.0.0.1:'+port}});await new Promise((r,j)=>{w.onopen=r;w.onerror=()=>j(Error('refused'))});return w}
  return s
}

test('Studio stops shortly after its last window closes, not before',async t=>{
  const s=await studio(t),one=await s.open(),two=await s.open()
  assert.equal(s.windows.count(),2)
  one.close();await wait(300)
  assert.equal(s.stopped,0,'another window is open')
  two.close();await stops(s)
})

test('reloading the page does not stop Studio, however slowly it loads',async t=>{
  const s=await studio(t,{times:{closed:1500,lost:10000,first:10000}}),page=await s.open()
  page.close()
  for(let i=0;i<5;i++){await wait(400);await fetch('http://127.0.0.1:'+s.port+'/app.js').then(r=>r.text())}
  const again=await s.open();await wait(1700)
  assert.equal(s.stopped,0)
  again.close();await stops(s)
})

test('a window that disappears without a goodbye gets longer to come back',async t=>{
  const s=await studio(t),raw=net.connect(s.port,'127.0.0.1')
  raw.write('GET /window HTTP/1.1\r\nHost: 127.0.0.1:'+s.port+'\r\nOrigin: http://127.0.0.1:'+s.port+'\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n\r\n')
  const [answer]=await require('node:events').once(raw,'data')
  assert.match(String(answer),/^HTTP\/1\.1 101 [\s\S]*Sec-WebSocket-Accept: s3pPLMBiTxaQ9kYGzzhZRbK\+xOo=/)
  raw.destroy();await wait(500)
  assert.equal(s.stopped,0)
  await stops(s)
})

test('Studio set to keep running stays on, and stops with its window once that is turned off',async t=>{
  let keep=true
  const s=await studio(t,{keep:()=>keep,times:{closed:80,lost:80,first:80}})
  await wait(200)
  const page=await s.open();page.close();await wait(300)
  assert.equal(s.stopped,0)
  const back=await s.open();keep=false;await wait(200)
  assert.equal(s.stopped,0,'its window is still open')
  back.close();await stops(s)
})

test('Studio that never gets a window stops, instead of running unseen',async t=>{
  const s=await studio(t,{times:{closed:50,lost:50,first:150}})
  await stops(s)
})

test('only Studio’s own pages count as windows',async t=>{
  const s=await studio(t)
  const answer=headers=>new Promise(r=>{const q=http.request({port:s.port,host:'127.0.0.1',path:headers.path||'/window',headers:{Connection:'Upgrade',Upgrade:'websocket','Sec-WebSocket-Key':'dGhlIHNhbXBsZSBub25jZQ==',...headers}});q.on('response',x=>{x.resume();r(x.statusCode)});q.on('upgrade',(x,k)=>{k.destroy();r(101)});q.end()})
  const host='127.0.0.1:'+s.port,own='http://'+host
  assert.equal(await answer({Host:host,Origin:'https://example.org'}),403)
  assert.equal(await answer({Host:host}),403)
  assert.equal(await answer({Host:'evil.example:'+s.port,Origin:'http://evil.example:'+s.port}),403)
  assert.equal(await answer({Host:host,Origin:own,path:'/other'}),403)
  assert.equal(s.windows.count(),0)
  assert.ok(pageScript.includes("'/window'"))
})

// The real start script of this system, in a package folder with awkward characters. No browser opens: the address it
// would get is noted instead, and the test opens and closes the window itself.
const scripts={win32:'Start Sentinel Studio.cmd',darwin:'Start Sentinel Studio.command',linux:'start-sentinel-studio.sh'}
test('the start script starts Studio without a terminal and ends; closing Studio stops it',{skip:!scripts[process.platform],timeout:60000},async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'studio-start-')),win=process.platform==='win32'
  const root=path.join(dir,win?'My Apps (x86) & Studio':'My Apps & "Studio"'),repo=path.join(__dirname,'..'),bin=path.join(root,'runtime',win?'node.exe':'node')
  fs.mkdirSync(path.dirname(bin),{recursive:true})
  for(const d of ['web','backend','catalog'])fs.cpSync(path.join(repo,d),path.join(root,d),{recursive:true})
  for(const f of ['server.js','package.json'])fs.copyFileSync(path.join(repo,f),path.join(root,f))
  fs.copyFileSync(process.execPath,bin);fs.chmodSync(bin,0o755)
  fs.writeFileSync(path.join(root,scripts[process.platform]),fs.readFileSync(path.join(repo,'scripts',scripts[process.platform]),'utf8').replace(/\r?\n/g,win?'\r\n':'\n'),{mode:0o755})
  const opened=path.join(dir,'opened'),stub=path.join(dir,'no-browser.cjs')
  fs.writeFileSync(stub,"const cp=require('node:child_process'),real=cp.spawn;cp.spawn=(program,args,o)=>{const url=(args||[]).map(String).find(a=>a.includes('http://127.0.0.1'));if(!url)return real(program,args,o);require('node:fs').appendFileSync("+JSON.stringify(opened)+",url+'\\n');return real(process.execPath,['-e',''],o)}")
  const probe=net.createServer();await new Promise(r=>probe.listen(0,'127.0.0.1',r));const port=probe.address().port;await new Promise(r=>probe.close(r))
  const env={...process.env,PORT:String(port),STUDIO_DATA:path.join(dir,'data'),STUDIO_UPDATES:'off',STUDIO_CATALOG:'local',HOME:dir,APPDATA:path.join(dir,'AppData'),NODE_OPTIONS:'--require "'+stub.replaceAll('\\','/')+'"',DISPLAY:':99'}
  for(const k of ['STUDIO_NO_OPEN','STUDIO_BACKGROUND','STUDIO_RESTARTABLE','TERM_PROGRAM'])delete env[k]
  const at='http://127.0.0.1:'+port,up=()=>fetch(at+'/studio-status').then(r=>r.ok).catch(()=>false)
  const start=()=>new Promise(r=>{
    const file=path.join(root,scripts[process.platform])
    const c=win?cp.spawn('cmd.exe',['/d','/s','/c','""'+file+'""'],{env,windowsHide:true,windowsVerbatimArguments:true,stdio:'ignore'}):cp.spawn('/bin/sh',[file],{env,stdio:'ignore'})
    c.on('exit',r)
  })
  const until=async(want,ms=20000)=>{for(const end=Date.now()+ms;Date.now()<end;await wait(100))if(await up()===want)return true;return false}
  t.after(async()=>{
    if(await up())await fetch(at+'/background',{method:'POST',headers:{Origin:at,'Content-Type':'application/json'},body:'{"action":"quit"}'}).catch(()=>{})
    await until(false);await wait(300)
    fs.rmSync(dir,{recursive:true,force:true,maxRetries:20,retryDelay:200})
  })
  assert.equal(await start(),0)
  assert.equal(await up(),true,'the script has ended and Studio runs')
  const windows=()=>fs.readFileSync(opened,'utf8').trim().split('\n')
  assert.equal(windows().length,1)
  assert.ok(windows()[0].includes(at),'Studio opens at its own address')
  // The page's own script connects, after it has set the page's data.
  const page0={window:{},location:{host:'127.0.0.1:'+port},connected:[],setTimeout:()=>{},WebSocket:function(url){page0.connected.push(url)}}
  require('node:vm').runInNewContext(await fetch(at+'/session.js').then(r=>r.text()),page0)
  assert.ok(page0.window.studioDisk)
  assert.deepEqual(page0.connected,['ws://127.0.0.1:'+port+'/window'])
  const ask=body=>fetch(at+'/background',{method:'POST',headers:{Origin:at,'Content-Type':'application/json'},body:JSON.stringify(body)}).then(r=>r.json())
  const status=await ask({action:'status'})
  assert.deepEqual([status.packaged,status.background,status.keep],[true,true,false])
  const open=async()=>{const w=new WebSocket('ws://127.0.0.1:'+port+'/window',{headers:{Origin:at}});await new Promise((r,j)=>{w.onopen=r;w.onerror=()=>j(Error('refused'))});return w}
  // Restarting into an update starts Studio again without a terminal, with the new Node.js runtime it brought.
  const fresh=bin.replace(/(\.exe)?$/,'.new$1')
  fs.copyFileSync(process.execPath,fresh);fs.chmodSync(fresh,0o755)
  assert.equal((await fetch(at+'/updates',{method:'POST',headers:{Origin:at,'Content-Type':'application/json'},body:'{"action":"restart"}'}).then(r=>r.json())).restarting,true)
  assert.equal(await until(false),true)
  assert.equal(await until(true),true)
  assert.equal(fs.existsSync(fresh),false)
  assert.equal(windows().length,1,'the page that is open reloads by itself')
  const page=await open()
  // Starting it again while it runs opens it again, and nothing more.
  assert.equal(await start(),0)
  assert.equal(await up(),true)
  assert.equal(windows().length,2)
  page.close()
  await wait(6500) // Asking earlier would count as a page that is loading.
  assert.equal(await up(),false,'closing the last window stops Studio')
})
