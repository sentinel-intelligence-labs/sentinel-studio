// PowerShell and Bash for autonomous agents whose settings allow it, in Studio's test panel and in every deployment:
// on this computer, and on the server a package runs on. Commands run with that computer's access, so every command
// waits for whoever is chatting to allow or deny it (approve). A run with nobody to ask (a schedule, a webhook or
// another app) is refused each command. Commands start in the task's workspace folder; long ones can run in the
// background. Only function declarations here: the server package copies them into its runtime.

// Git for Windows' Bash, else a Bash on PATH outside Windows. Windows' own bash.exe starts WSL, which is left out.
function findBash(){
 const fs=require('node:fs'),path=require('node:path')
 if(process.platform!=='win32')return fs.existsSync('/bin/bash')?'/bin/bash':null
 const roots=[process.env.ProgramFiles,process.env['ProgramFiles(x86)'],process.env.LOCALAPPDATA&&path.join(process.env.LOCALAPPDATA,'Programs')].filter(Boolean)
 return roots.map(r=>path.join(r,'Git','bin','bash.exe')).find(p=>fs.existsSync(p))||null
}
function shellKinds(){return [...(process.platform==='win32'?['powershell']:[]),...(findBash()?['bash']:[])]}
// The environment of a command, whose output goes back to the model: what programs need to run, folders (names that
// end in _HOME, _ROOT, _PATH or _DIR) and the names in SHELL_VARIABLES. Everything else, such as keys, stays out.
// Values of saved keys that a command prints anyway, such as from .env, are hidden in its output (hideSecrets).
// This is no sandbox: a command has the rights of the account Studio or the server runs under, and can read its files.
function shellEnv(){
 const extra=new Set(String(process.env.SHELL_VARIABLES||'').split(',').map(s=>s.trim().toUpperCase()).filter(Boolean))
 const keep=/^(PATH|PATHEXT|SYSTEMROOT|WINDIR|COMSPEC|SYSTEMDRIVE|HOMEDRIVE|HOMEPATH|TEMP|TMP|TMPDIR|HOME|USERPROFILE|USERNAME|USERDOMAIN|USER|LOGNAME|SHELL|COMPUTERNAME|HOSTNAME|PUBLIC|APPDATA|LOCALAPPDATA|PROGRAMDATA|ALLUSERSPROFILE|(COMMON)?PROGRAM(FILES(\(X86\))?|W6432)|PSMODULEPATH|OS|NUMBER_OF_PROCESSORS|PROCESSOR_[A-Z0-9_]+|LANG|LANGUAGE|LC_[A-Z]+|TZ|TERM|COLORTERM|NO_COLOR|DISPLAY|WAYLAND_DISPLAY|DBUS_SESSION_BUS_ADDRESS|XDG_[A-Z_]+|SSH_AUTH_SOCK|HTTPS?_PROXY|ALL_PROXY|NO_PROXY|SSL_CERT_FILE|NODE_EXTRA_CA_CERTS|REQUESTS_CA_BUNDLE|CURL_CA_BUNDLE|NPM_CONFIG_(CACHE|REGISTRY|PREFIX)|NODE_ENV|GOPATH|GOROOT|GOBIN|PYENV|PYTHON(PATH|HOME|UTF8|IOENCODING)|VIRTUAL_ENV|CONDA_(PREFIX|DEFAULT_ENV|EXE)|(CUDA|HIP)_VISIBLE_DEVICES|VK_(ICD_FILENAMES|DRIVER_FILES)|DOCKER_HOST|KUBECONFIG|[A-Z0-9_]+_(HOME|ROOT|PATH|DIR))$/i
 return Object.fromEntries(Object.entries(process.env).filter(([k])=>extra.has(k.toUpperCase())||keep.test(k)&&!/^STUDIO_/i.test(k)))
}
function shellCommand(kind,text){
 if(kind==='bash')return [findBash(),['-c',text]]
 // UTF-8 output and no progress bars; the command goes in encoded, so quotes and new lines arrive as written.
 const script='$ProgressPreference="SilentlyContinue";[Console]::OutputEncoding=[Text.Encoding]::UTF8;$OutputEncoding=[Text.Encoding]::UTF8\n'+text
 return ['powershell.exe',['-NoLogo','-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-EncodedCommand',Buffer.from(script,'utf16le').toString('base64')]]
}
// Ends a command and everything it started.
function killTree(child){
 if(child.exitCode!==null)return
 if(process.platform==='win32')require('node:child_process').execFile('taskkill',['/PID',String(child.pid),'/T','/F'],{windowsHide:true},()=>{})
 else try{process.kill(-child.pid,'SIGKILL')}catch{child.kill('SIGKILL')}
}

// One agent task's shell: cwd is its workspace folder; approve(request) resolves true, false, or 'unattended' when
// nobody can be asked; emit reports background jobs as they finish. stopAll ends what is still running.
function createShell({cwd,approve,emit=()=>{},signal}){
 const fs=require('node:fs'),{spawn}=require('node:child_process')
 fs.mkdirSync(cwd,{recursive:true})
 const kinds=shellKinds(),jobs=new Map()
 let next=0
 function start(kind,text){
   const [file,args]=shellCommand(kind,text)
   const child=spawn(file,args,{cwd,env:shellEnv(),windowsHide:true,detached:process.platform!=='win32',stdio:['ignore','pipe','pipe']})
   const job={child,output:'',read:0,exit:null,started:Date.now()}
   const take=buf=>{if(job.output.length<1e6)job.output+=buf.toString('utf8')}
   child.stdout.on('data',take);child.stderr.on('data',take)
   job.done=new Promise(resolve=>{
     child.on('error',e=>{job.output+='\n'+e.message;job.exit=-1;resolve()})
     child.on('close',code=>{job.exit=code??-1;resolve()})
   })
   return job
 }
 const seconds=job=>((Date.now()-job.started)/1000).toFixed(1)
 async function run({command:text,shell:kind,background,timeout_seconds}){
   kind=kind==='bash'?'bash':'powershell'
   if(!kinds.includes(kind))throw Error((kind==='bash'?'Bash':'PowerShell')+' is not available on this computer. Use '+(kinds[0]||'run_python')+'.')
   text=String(text||'').trim()
   if(!text)throw Error('Give the command to run.')
   // The person approving sees the whole command, so it stays short enough to read.
   if(text.length>4000)throw Error('Keep the command under 4,000 characters, or save a script with write_file and run it.')
   const answer=await approve({shell:kind,command:text,background:!!background})
   if(answer==='unattended')return {content:'Nobody is chatting in this run (it was started by a schedule, a webhook or another app), so commands cannot be approved and this one did not run. Finish the task without run_shell.',error:true,denied:true}
   if(answer!==true)return {content:'The person denied this command, so it did not run. Do not run it again. Ask them, or find another way.',error:true,denied:true}
   signal?.throwIfAborted()
   const job=start(kind,text)
   if(background){
     const id=++next
     jobs.set(id,job)
     job.done.then(()=>emit({type:'background',job:id,status:'done',exit:job.exit,text:(typeof hideSecrets==='function'?hideSecrets:require('./security').hideSecrets)(job.output).slice(-4000)}))
     emit({type:'background',job:id,status:'running'})
     return {content:'Started in the background as job '+id+'. Check it with shell_output (job '+id+'); stop it with shell_stop.',background:id}
   }
   const limit=Math.max(5,Math.min(600,Number(timeout_seconds)||120))
   const timer=setTimeout(()=>{job.timedOut=true;killTree(job.child)},limit*1000)
   const stop=()=>killTree(job.child)
   signal?.addEventListener('abort',stop,{once:true})
   await job.done
   clearTimeout(timer);signal?.removeEventListener('abort',stop)
   signal?.throwIfAborted()
   const head=job.timedOut?'Stopped after the '+limit+' s time limit. For long commands, run them in the background.':(job.exit===0?'Finished':'Failed')+' in '+seconds(job)+' s (exit code '+job.exit+').'
   return {content:head+(job.output.trim()?'\n\nOutput:\n'+job.output.trimEnd():'\n\nNo output.'),error:job.timedOut||job.exit!==0,output:(typeof hideSecrets==='function'?hideSecrets:require('./security').hideSecrets)(job.output)}
 }
 async function output({job:id,wait_seconds}){
   const job=jobs.get(Number(id))
   if(!job)throw Error('There is no background job '+id+'.')
   // Waits for the command to finish or print something new, so checking right after starting it is useful.
   const until=Date.now()+Math.max(0,Math.min(60,wait_seconds??10))*1000
   while(job.exit===null&&job.output.length===job.read&&Date.now()<until&&!signal?.aborted)await Promise.race([job.done,new Promise(ok=>setTimeout(ok,200))])
   const fresh=job.output.slice(job.read);job.read=job.output.length
   return (job.exit===null?'Still running after '+seconds(job)+' s.':'Finished with exit code '+job.exit+'.')+(fresh.trim()?'\n\nNew output:\n'+fresh.trimEnd():'\n\nNo new output.')
 }
 function stop({job:id}){
   const job=jobs.get(Number(id))
   if(!job)throw Error('There is no background job '+id+'.')
   if(job.exit!==null)return 'Job '+id+' had already finished (exit code '+job.exit+').'
   killTree(job.child)
   return 'Stopped job '+id+'.'
 }
 const stopAll=()=>{for(const job of jobs.values())if(job.exit===null)killTree(job.child)}
 signal?.addEventListener('abort',stopAll,{once:true})
 return {shells:kinds,run,output,stop,stopAll}
}

// Commands waiting for Allow or Deny in a chat, by a random id. owner is who may answer: the chat's client.
function shellApprovals(){return globalThis.studioShellApprovals??=new Map()}
// Asks in the chat stream (write) and waits for the answer: 10 minutes, or until the chat ends, mean Deny.
function askInChat(write,closed,owner,request,id){
 return new Promise(resolve=>{
   const ask=require('node:crypto').randomBytes(16).toString('hex'),waiting=shellApprovals()
   const done=allow=>{if(!waiting.has(ask))return;clearTimeout(timer);waiting.delete(ask);write({act:'asked',id,ask,allow:!!allow,...(typeof allow==='string'?{answer:allow}:{})});resolve(allow)}
   const timer=setTimeout(()=>done(false),600000)
   waiting.set(ask,{done,owner})
   closed(()=>done(false))
   write({act:'ask',id,ask,shell:request.shell,command:String(request.command).slice(0,4000),background:!!request.background,rule:(typeof createWorkflow==='function'?createWorkflow:require('./engine')).approvalKey(request),...(Array.isArray(request.choices)?{choices:request.choices.slice(0,6).map(c=>String(c).slice(0,100))}:{})})
 })
}
// The chat page's Allow or Deny, or the answer to the agent's question. Returns [status, reply].
function answerApproval(data,owner){
 const entry=typeof data?.ask==='string'&&shellApprovals().get(data.ask)
 if(!entry||entry.owner!==owner)return [404,{error:'This command is no longer waiting.'}]
 entry.done(typeof data.answer==='string'?data.answer.slice(0,2000):data.allow===true)
 return [200,{ok:true}]
}
if(typeof module!=='undefined')module.exports={createShell,shellKinds,shellEnv,shellCommand,killTree,findBash,askInChat,answerApproval,shellApprovals}
