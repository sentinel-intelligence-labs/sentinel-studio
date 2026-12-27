// Checks only the public status endpoints. No tokens, chat calls or writes.
const https=require('node:https')
async function checkHosting(address,{ca,timeout=10000}={}){
 const base=new URL(address)
 if(base.protocol!=='https:'||base.username||base.password||base.pathname!=='/'||base.search||base.hash)
   throw Error('Provide an HTTPS origin without a path, credentials or query string.')
 const probe=(route,field)=>new Promise((resolve,reject)=>{
   const start=performance.now()
   const req=https.get(new URL(route,base),{ca,signal:AbortSignal.timeout(timeout),headers:{Accept:'application/json','Cache-Control':'no-cache'}},res=>{
     res.on('error',reject)
     if(res.statusCode!==200){
       res.resume()
       reject(Error(route+' returned HTTP '+res.statusCode))
       return
     }
     let size=0,body=''
     res.setEncoding('utf8')
     res.on('data',part=>{
       size+=Buffer.byteLength(part)
       if(size>16384){res.destroy(Error(route+' status response too large'));return}
       body+=part
     })
     res.on('end',()=>{
       let data
       try{data=JSON.parse(body)}catch{return reject(Error(route+' did not return JSON'))}
       if(data?.[field]!==true)return reject(Error(route+' did not report '+field))
       resolve(Math.round(performance.now()-start))
     })
   })
   req.on('error',reject)
 })
 return {healthMs:await probe('/health','ok'),readyMs:await probe('/ready','ready')}
}
module.exports={checkHosting}
if(require.main===module){
 const target=process.argv[2]||process.env.STUDIO_CHECK_ORIGIN
 if(!target){console.error('Usage: node scripts/check-hosting.cjs https://agent.example.org');process.exitCode=1}
 else checkHosting(target).then(result=>console.log(JSON.stringify(result))).catch(error=>{
   console.error(error.code==='ERR_INVALID_URL'?'Invalid hosting address.':error.message)
   process.exitCode=1
 })
}
