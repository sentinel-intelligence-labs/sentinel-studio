// Desktop-only key store. Keys are encrypted for the signed-in user and never leave the server: with Windows DPAPI,
// or with AES-256-GCM under a key kept in the macOS Keychain or the Linux Secret Service (GNOME Keyring, KWallet).
// Where Linux has no Secret Service (a server without a desktop), that key is a file only the user can read.
const {replaceFile}=require('./replace-file')
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto')
const {execFile}=require('node:child_process')
const names=['OpenAI','Hugging Face','Anthropic','Gemini','DeepSeek','OpenRouter','Tavily','GitHub','Telegram','Slack bot','Slack app']
// Connection secrets for API tools and actions use conn:NAME, for example conn:SLACK_SUPPORT.
const allowed=name=>names.includes(name)||typeof name==='string'&&/^(conn|mcp|mcpenv|mcpauth|model|db|acct|imap):[A-Z0-9_]{1,40}$/.test(name)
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
// Runs a program with text on stdin, so secrets never appear on a command line.
function run(file,args,input){
 return new Promise((resolve,reject)=>{
   const child=execFile(file,args,{windowsHide:true,timeout:8000},(error,stdout)=>error?reject(error):resolve(stdout))
   child.stdin.on('error',()=>{})
   child.stdin.end(input)
 })
}
// The 32-byte key that encrypts keys.json on macOS and Linux, created on first save.
function masterKey(platform,dir){
 const service='Sentinel Studio',account='keys:'+crypto.createHash('sha256').update(path.resolve(dir)).digest('hex').slice(0,16)
 const file=path.join(dir,'keys.key')
 const valid=text=>/^[0-9a-f]{64}$/.test(String(text||'').trim())?Buffer.from(String(text).trim(),'hex'):null
 async function read(){
   if(platform==='darwin')return valid(await run('security',['find-generic-password','-a',account,'-s',service,'-w'],'').catch(()=>''))
   const stored=await run('secret-tool',['lookup','service',service,'account',account],'').catch(()=>'')
   if(valid(stored))return valid(stored)
   try{return valid(fs.readFileSync(file,'utf8'))}catch{return null}
 }
 async function create(){
   const hex=crypto.randomBytes(32).toString('hex')
   if(platform==='darwin'){
     // security -i reads the command from stdin.
     await run('security',['-i'],'add-generic-password -U -a '+account+' -s "'+service+'" -w '+hex+'\n')
   }else{
     const saved=await run('secret-tool',['store','--label='+service+' keys','service',service,'account',account],hex).then(()=>true,()=>false)
     if(!saved){fs.mkdirSync(dir,{recursive:true,mode:0o700});fs.writeFileSync(file,hex,{mode:0o600});fs.chmodSync(file,0o600)}
   }
   const key=await read()
   if(!key||key.toString('hex')!==hex)throw Error('Could not keep the encryption key in the '+(platform==='darwin'?'Keychain':'keyring')+'.')
   return key
 }
 let cached
 return async create_=>cached||(cached=await read())||(create_?(cached=await create()):null)
}
// AES-256-GCM for each value: v1: then the base64 of nonce, tag and ciphertext.
function sealed(platform,dir){
 const key=masterKey(platform,dir)
 return async(mode,values)=>{
   const k=await key(mode==='protect')
   if(!k)throw Error('The encryption key for saved keys is missing.')
   return Object.fromEntries(Object.entries(values).map(([name,value])=>{
     if(mode==='protect'){
       const iv=crypto.randomBytes(12),c=crypto.createCipheriv('aes-256-gcm',k,iv),data=Buffer.concat([c.update(String(value),'utf8'),c.final()])
       return [name,'v1:'+Buffer.concat([iv,c.getAuthTag(),data]).toString('base64')]
     }
     const raw=Buffer.from(String(value).replace(/^v1:/,''),'base64'),d=crypto.createDecipheriv('aes-256-gcm',k,raw.subarray(0,12))
     d.setAuthTag(raw.subarray(12,28))
     return [name,Buffer.concat([d.update(raw.subarray(28)),d.final()]).toString('utf8')]
   }))
 }
}
const protection=(platform,dir)=>platform==='win32'?dpapi:sealed(platform,dir)
function keyStore(dir,platform=process.platform,protect=protection(platform,dir)){
 const file=path.join(dir,'keys.json')
 const keys=new Map()
 let queue=Promise.resolve()
 const ready=(fs.existsSync(file)
   ?protect('unprotect',JSON.parse(fs.readFileSync(file,'utf8'))).then(values=>{for(const [k,v] of Object.entries(values))if(allowed(k))keys.set(k,v)})
   :Promise.resolve()).catch(()=>console.error('Saved provider keys could not be read. Add them again in Models.'))
 async function persist(){
   const encrypted=keys.size?await protect('protect',Object.fromEntries(keys)):{}
   fs.mkdirSync(dir,{recursive:true,mode:0o700})
   fs.writeFileSync(file+'.tmp',JSON.stringify(encrypted),{mode:0o600})
   replaceFile(file+'.tmp',file)
 }
 return {
   ready,
   get:name=>keys.get(name),
   list:()=>[...keys.keys()],
   async change(action,name,key){
     if(!allowed(name))throw Error('Choose a supported provider.')
     if(action==='save'){
       // An MCP server's variables are KEY=value lines; every other secret is a single value without spaces.
       // An MCP sign-in: its tokens and client as one line of JSON.
       if(name.startsWith('mcpauth:')){if(typeof key!=='string'||key.length>16000||/[\r\n]/.test(key)||!(()=>{try{return typeof JSON.parse(key)==='object'}catch{return false}})())throw Error('Sign in to the MCP server again.')}
       else if(name.startsWith('mcpenv:')){if(typeof key!=='string'||!key.trim()||key.length>8000)throw Error('Enter up to 8,000 characters of variables.')}
       // A database connection string, or a SQLite file path, which may contain spaces.
       else if(name.startsWith('db:')){if(typeof key!=='string'||!key.trim()||key.length>4000||/[\r\n]/.test(key))throw Error('Paste the connection string on one line.')}
       else if(typeof key!=='string'||!key.trim()||key.length>(/^(conn|mcp|model|acct):/.test(name)?4000:500)||/\s/.test(key.trim()))throw Error(/^(conn|mcp|model|acct):/.test(name)?'Paste a single secret without spaces.':'Paste a single provider key.')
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
