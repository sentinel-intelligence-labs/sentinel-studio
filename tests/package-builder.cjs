// Loads Studio's package builder (web/deploy.js) in a sandbox with the globals Studio's page gives it, and the
// runtime files it bundles, read from disk as the page would fetch them.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm')
const web=path.join(__dirname,'..','web')
module.exports=function builder(){
  const el=new Proxy(function(){},{get:(f,k)=>k==='then'?undefined:el,set:()=>true,apply:()=>el})
  const context=vm.createContext({createWorkflow:require('../web/runtime/engine'),...require('../web/runtime/remote'),...require('../web/runtime/chart'),...require('../web/runtime/chat-page'),...require('../web/runtime/shell'),...require('../web/runtime/pdf'),...require('../web/runtime/autonomy'),...require('../web/runtime/workspace'),...require('../web/runtime/security'),...require('../web/runtime/automations'),console,$:()=>el,icon:()=>'',document:el,window:el,location:{}})
  vm.runInContext(fs.readFileSync(path.join(web,'deploy.js'),'utf8')+'\nthis.packageFiles=packageFiles;this.runtimeFiles=runtimeFiles',context)
  const runtime=Object.fromEntries(context.runtimeFiles.map(f=>[f,fs.readFileSync(path.join(web,f),'utf8')]))
  return (spec,origin,options={})=>context.packageFiles(spec,origin,{runtime,...options})
}
