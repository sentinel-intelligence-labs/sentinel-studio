// Optional end-to-end review with a fresh Chrome profile and a running desktop Studio.
const {chromium}=require('playwright')
const assert=require('node:assert/strict')

async function run(p){
 const errors=[]
 p.on('pageerror',e=>errors.push(e.message))
 p.setDefaultTimeout(6000)
 const c=s=>p.click(s),f=(s,t)=>p.fill(s,t),txt=s=>p.innerText(s)
 await p.goto('http://127.0.0.1:'+(process.env.PORT||4180))
const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),https=require('node:https'),cp=require('node:child_process'),{once}=require('node:events')
fs.mkdirSync('.pilot-build',{recursive:true})
const cwd=fs.mkdtempSync(path.resolve('.pilot-build','release-trial-')),file=n=>path.join(cwd,n)
const exec=(program,args)=>cp.execFileSync(program,args,{cwd,windowsHide:true,stdio:'pipe'})
let child,proxy
async function stop(){
 if(child&&child.exitCode===null){const done=once(child,'exit');child.kill()
await done}
 child=null
}
const listener=http.createServer()
await new Promise(r=>listener.listen(0,'127.0.0.1',r))
const port=listener.address().port
await new Promise(r=>listener.close(r))
async function start(){
 child=cp.spawn(process.execPath,['--env-file=.env','agent.cjs'],{cwd,env:{...process.env,PORT:String(port),BIND_ADDRESS:'127.0.0.1'},windowsHide:true})
 child.stderr.pipe(process.stderr)
 await Promise.race([once(child.stdout,'data'),once(child,'exit').then(()=>{throw Error('Failed startup')})])
}
try{
await c('[data-type=function]')
await f('#recipeName','Transform')
await p.selectOption('.opRow select','Uppercase')
await c('#confirm')
await c('#run');await c('.panelTabs button:has-text("Deploy")')
await c('#fresh')
const got=p.waitForEvent('download')
await c('#deployAction')
await (await got).saveAs(file('agent.zip'))
exec('tar.exe',['-xf','agent.zip'])
exec(process.execPath,['setup.cjs'])
const settings=require('node:util').parseEnv(fs.readFileSync(file('.env'),'utf8'))
const initial=fs.readFileSync(file('data/workflow.json'))
await start()
exec('C:/Program Files/Git/usr/bin/openssl.exe',['req','-x509','-newkey','rsa:2048','-nodes','-keyout','key.pem','-out','cert.pem','-days','1','-subj','/CN=localhost','-addext','subjectAltName=IP:127.0.0.1'])
const ca=fs.readFileSync(file('cert.pem'))
proxy=https.createServer({key:fs.readFileSync(file('key.pem')),cert:ca},(req,res)=>{
 const up=http.request({hostname:'127.0.0.1',port,path:req.url,method:req.method,headers:req.headers},r=>{res.writeHead(r.statusCode,r.headers);r.pipe(res)})
 up.on('error',()=>{res.writeHead(502);res.end()})
 req.pipe(up)
})
await new Promise(r=>proxy.listen(0,'127.0.0.1',r))
function chat(message){return new Promise((resolve,reject)=>{
 const req=https.request({hostname:'127.0.0.1',port:proxy.address().port,path:'/chat',method:'POST',ca,headers:{Authorization:'Bearer '+settings.AGENT_TOKEN,'Content-Type':'application/json'}},r=>{
 let data='';r.on('data',d=>data+=d);r.on('end',()=>r.statusCode===200?resolve(JSON.parse(data).answer):reject(Error('HTTP '+r.statusCode)))
 });req.on('error',reject);req.end(JSON.stringify({message}))
})}
async function probe(route,{method='GET',token,version,body}={}){
 return new Promise((resolve,reject)=>{
   const headers={'Content-Type':'application/json'}
   if(token)headers.Authorization='Bearer '+token
   if(version)headers['If-Match']=version
   const req=https.request({hostname:'127.0.0.1',port:proxy.address().port,path:route,method,ca,headers,signal:AbortSignal.timeout(10000)},res=>{
     let text=''
     res.on('data',d=>text+=d)
     res.on('end',()=>resolve({status:res.statusCode,data:JSON.parse(text)}))
   })
   req.on('error',reject);req.end(body)
 })
}
const {checkHosting}=require('./check-hosting.cjs')
const origin='https://127.0.0.1:'+proxy.address().port
await assert.rejects(checkHosting('http://127.0.0.1'),/HTTPS/)
await assert.rejects(checkHosting(origin+'/chat'),/HTTPS/)
await assert.rejects(checkHosting(origin),/self.signed|certificate/i)
await checkHosting(origin,{ca})
const admin='/admin/workflow',token=settings.DEPLOY_TOKEN
const first=await probe(admin,{token})
assert.equal(first.status,200)
const oldVersion=first.data.version
assert.ok(oldVersion)
const invalid=await probe(admin,{method:'PUT',token,version:oldVersion,body:'{}'})
assert.equal(invalid.status,422)
assert.deepEqual(fs.readFileSync(file('data/workflow.json')),initial)
assert.equal(await chat('Hello'),'HELLO')
const times=[]
for(let i=0;i<10;i++){
 await Promise.all(Array.from({length:3},async(_,j)=>{const now=performance.now()
assert.equal(await chat('item '+i+j),'ITEM '+i+j);times.push(performance.now()-now)}))
}
console.log('TLS 30/30, concurrency 3, local p95 ms',Math.ceil(times.sort((a,b)=>a-b)[28]))
await c('#panel .close')
await c('.node.function .nodeTop')
await c('#editRecipe')
await p.selectOption('.opRow select','Lowercase')
await c('#confirm')
await c('#run');await c('.panelTabs button:has-text("Deploy")')
await c('#existing')
await f('#deployUrl','http://127.0.0.1:'+port)
await f('#deployKey',settings.DEPLOY_TOKEN)
await c('#deployAction')
await p.waitForSelector('#deployAction:has-text("Replace remote workflow")')
await c('#deployAction')
await p.waitForSelector('#deployAction:has-text("Open chat")')
const stale=await probe(admin,{method:'PUT',token,version:oldVersion,body:initial})
assert.equal(stale.status,409)
assert.equal(await chat('Hello'),'hello')
console.log('Readiness, invalid update and stale version checks passed')
await stop()
await assert.rejects(checkHosting(origin,{ca}),/HTTP 502/)
await start()
await checkHosting(origin,{ca})
assert.equal(await chat('Hello'),'hello')
await stop();fs.writeFileSync(file('data/workflow.json'),initial)
await start()
assert.equal(await chat('Hello'),'HELLO')
console.log('Version update, restart and backup recovery passed')
}finally{if(proxy)proxy.close()
await stop();fs.rmSync(cwd,{recursive:true,force:true,maxRetries:4})}
 assert.deepEqual(errors,[])
}

async function main(){
 const browser=await chromium.launch({channel:'chrome'})
 try{
   await run(await browser.newPage({viewport:{width:1440,height:900}}))
 }finally{await browser.close()}
}
main().catch(e=>{console.error(e.message.slice(0,400));process.exitCode=1})
