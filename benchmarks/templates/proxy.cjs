// Logging proxy to api.deepseek.com: counts calls and tokens (one JSON line per call in usage.jsonl).
// Non-streaming requests are buffered and retried up to three times if the upstream connection drops.
const http=require('http'),fs=require('fs')
process.on('uncaughtException',e=>console.error('proxy error',e.message))
http.createServer(async(req,res)=>{try{
 let body='';for await(const c of req)body+=c
 let j={};try{j=JSON.parse(body)}catch{}
 if(j.stream)j.stream_options={include_usage:true}
 const call=()=>fetch('https://api.deepseek.com'+req.url.replace(/^\/v1/,''),{method:req.method,headers:{'content-type':'application/json',authorization:req.headers.authorization},body:req.method==='POST'?JSON.stringify(j):undefined})
 let text='',status=502,type='application/json'
 if(!j.stream){
   for(let attempt=1;;attempt++){
     try{const r=await call();status=r.status;type=r.headers.get('content-type')||type;text=(await r.text()).trim();JSON.parse(text);break}
     catch(e){console.error('retry',attempt,e.message);if(attempt>=3)throw e;await new Promise(r=>setTimeout(r,3000))}
   }
   res.writeHead(status,{'content-type':type});res.end(text)
 }else{
   const r=await call();res.writeHead(r.status,{'content-type':r.headers.get('content-type')||type})
   const dec=new TextDecoder();for await(const chunk of r.body){text+=dec.decode(chunk,{stream:true});res.write(chunk)}
   res.end()
 }
 let usage=null
 try{usage=JSON.parse(text).usage}catch{for(const l of text.split('\n'))if(l.startsWith('data: {')){try{const u=JSON.parse(l.slice(6)).usage;if(u)usage=u}catch{}}}
 fs.appendFileSync(__dirname+'/usage.jsonl',JSON.stringify({t:Date.now(),model:j.model,usage})+'\n')
}catch(e){console.error('proxy error',e.message);try{if(!res.headersSent)res.writeHead(502);res.end()}catch{}}}).listen(8765,'127.0.0.1',()=>console.log('proxy ready'))
