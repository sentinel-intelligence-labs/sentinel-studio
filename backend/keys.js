// Desktop-only key store. Keys are encrypted with Windows DPAPI for the signed-in user and never leave the server.
const fs=require('node:fs'),path=require('node:path')
const {execFile}=require('node:child_process')
const names=['OpenAI','Hugging Face','Anthropic','Gemini','DeepSeek','OpenRouter','Tavily','GitHub']
// Connection secrets for API tools and actions use conn:NAME, for example conn:SLACK_SUPPORT.
const allowed=name=>names.includes(name)||typeof name==='string'&&/^(conn|mcp|mcpenv|model):[A-Z0-9_]{1,40}$/.test(name)
// DPAPI through PowerShell. Values travel over stdin, never on the command line.
function dpapi(mode,values){
 const script='$ErrorActionPreference="Stop";Add-Type -AssemblyName System.Security;'+
   '$e=[Text.Encoding]::UTF8.GetBytes("Sentinel Studio");$in=[Console]::In.ReadToEnd()|ConvertFrom-Json;$out=@{};'+
   'foreach($p in $in.PSObject.Properties){'+(mode==='protect'
     ?'$out[$p.Name]=[Convert]::ToBase64String([Security.Cryptography.ProtectedData]::Protect([Text.Encoding]::UTF8.GetBytes($p.Value),$e,"CurrentUser"))'
     :'$out[$p.Name]=[Text.Encoding]::UTF8.GetString([Security.Cryptography.ProtectedData]::Unprotect([Convert]::FromBase64String($p.Value),$e,"CurrentUser"))')+
   '};$out|ConvertTo-Json -Compress'
 return new Promise((resolve,reject)=>{
   const child=execFile('powershell.exe',['-NoProfile','-NonInteractive','-Command',script],{windowsHide:true,timeout:20000},(error,stdout)=>{
     if(error)return reject(Error('Windows could not protect the key.'))
     try{resolve(JSON.parse(stdout.trim()||'{}'))}catch{reject(Error('Windows could not protect the key.'))}
   })
   child.stdin.end(JSON.stringify(values))
 })
}
function keyStore(dir,platform=process.platform,protect=dpapi){
 const file=path.join(dir,'keys.json')
 const keys=new Map()
 let queue=Promise.resolve()
 const ready=(fs.existsSync(file)&&platform==='win32'
   ?protect('unprotect',JSON.parse(fs.readFileSync(file,'utf8'))).then(values=>{for(const [k,v] of Object.entries(values))if(allowed(k))keys.set(k,v)})
   :Promise.resolve()).catch(()=>console.error('Saved provider keys could not be read. Add them again in Models.'))
 async function persist(){
   const encrypted=keys.size?await protect('protect',Object.fromEntries(keys)):{}
   fs.mkdirSync(dir,{recursive:true,mode:0o700})
   fs.writeFileSync(file+'.tmp',JSON.stringify(encrypted),{mode:0o600})
   fs.renameSync(file+'.tmp',file)
 }
 return {
   ready,
   get:name=>keys.get(name),
   list:()=>[...keys.keys()],
   async change(action,name,key){
     if(!allowed(name))throw Error('Choose a supported provider.')
     if(action==='save'){
       if(platform!=='win32')throw Error('Saving keys needs Windows. Set the provider key as an environment variable instead.')
       // An MCP server's variables are KEY=value lines; every other secret is a single value without spaces.
       if(name.startsWith('mcpenv:')){if(typeof key!=='string'||!key.trim()||key.length>8000)throw Error('Enter up to 8,000 characters of variables.')}
       else if(typeof key!=='string'||!key.trim()||key.length>(/^(conn|mcp|model):/.test(name)?4000:500)||/\s/.test(key.trim()))throw Error(/^(conn|mcp|model):/.test(name)?'Paste a single secret without spaces.':'Paste a single provider key.')
     }else if(action!=='forget')throw Error('Unknown key action.')
     await ready
     const run=queue.then(async()=>{
       const previous=keys.get(name)
       if(action==='save')keys.set(name,key.trim());else keys.delete(name)
       try{await persist()}catch(e){if(previous)keys.set(name,previous);else keys.delete(name);throw e}
     })
     queue=run.catch(()=>{})
     await run
     return {saved:[...keys.keys()]}
   }
 }
}
module.exports={keyStore,names,allowed}
