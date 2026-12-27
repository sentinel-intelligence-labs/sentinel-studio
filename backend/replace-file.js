// Windows can lock a file for a moment, for example while a virus scanner reads it. Saving waits for that, up to
// about a second, instead of failing. The last good file stays in place until the new one replaces it.
const fs=require('node:fs')
function whenUnlocked(work){
 for(let attempt=0;;attempt++){
   try{return work()}
   catch(error){
     if(attempt>=8||!['EPERM','EBUSY','EACCES'].includes(error.code))throw error
     Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,4*2**attempt)
   }
 }
}
const replaceFile=(from,to)=>whenUnlocked(()=>fs.renameSync(from,to))
module.exports={whenUnlocked,replaceFile}
