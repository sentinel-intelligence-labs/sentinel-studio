let local
async function generate(r){
 local??=require('../backend/local.js')
 const messages=[{role:'system',content:r.instructions+'\nUse the retrieved passages as reference material.'},
   ...(r.history||[]).slice(-6).flatMap(([u,a])=>[{role:'user',content:u},{role:'assistant',content:a}]),
   {role:'user',content:(r.passages?'Reference material:\n'+r.passages+'\n\n':'')+r.input}]
 return (await local.generate(r.model,messages,AbortSignal.timeout(170000),{temperature:r.temperature,limit:r.limit,json:r.json})).answer
}
module.exports=generate
