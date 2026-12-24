// Keep Studio running: Studio keeps running without a window, so schedules, triggers, chat apps and shared links
// keep working, and it can start when the person signs in. It uses the package's own start script, run hidden,
// so updates and restarts work as they do in a window. Only the downloaded package has a start script.
//   Windows  a shortcut in the Startup folder to the package's own node.exe, which starts Studio hidden and exits
//            (earlier versions wrote a VBScript file there; VBScript is being removed from Windows)
//   macOS    a LaunchAgent in ~/Library/LaunchAgents
//   Linux    an autostart entry in ~/.config/autostart (desktop sessions)
const path=require('node:path')
const launchers={win32:'Start Sentinel Studio.cmd',darwin:'Start Sentinel Studio.command',linux:'start-sentinel-studio.sh'}
const label='com.sentinel-intelligence.studio'

// A Windows shortcut, written by Windows itself. Paths go in variables, so nothing in them is read as a command.
function windowsShortcut({file,target,args,folder}){
 const script='$s=(New-Object -ComObject WScript.Shell).CreateShortcut($env:LNK_FILE);$s.TargetPath=$env:LNK_TARGET;$s.Arguments=$env:LNK_ARGS;$s.WorkingDirectory=$env:LNK_FOLDER;$s.WindowStyle=7;$s.Description="Starts Sentinel Studio in the background";$s.Save()'
 const r=require('node:child_process').spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',script],{env:{...process.env,LNK_FILE:file,LNK_TARGET:target,LNK_ARGS:args,LNK_FOLDER:folder},windowsHide:true,timeout:30000})
 if(r.status!==0||!require('node:fs').existsSync(file))throw Error('Windows did not create the sign-in shortcut.')
}
function background({root,platform=process.platform,env=process.env,home=require('node:os').homedir(),fs=require('node:fs'),spawn=require('node:child_process').spawn,exit=code=>process.exit(code),shortcut=windowsShortcut}={}){
 const launcher=launchers[platform]&&path.join(root,launchers[platform])
 const packaged=!!launcher&&fs.existsSync(launcher)
 const startup=path.join(env.APPDATA||path.join(home,'AppData','Roaming'),'Microsoft','Windows','Start Menu','Programs','Startup')
 // The shortcut runs Studio's node.exe minimised; start-hidden.cjs starts Studio without a window and exits at once.
 const node=path.join(root,'runtime','node.exe'),starter=path.join(root,'backend','start-hidden.cjs'),legacy=path.join(startup,'Sentinel Studio.vbs')
 const entry=platform==='win32'?path.join(startup,'Sentinel Studio.lnk')
   :platform==='darwin'?path.join(home,'Library','LaunchAgents',label+'.plist')
   :path.join(env.XDG_CONFIG_HOME||path.join(home,'.config'),'autostart','sentinel-studio.desktop')
 const hidden={STUDIO_NO_OPEN:'1',STUDIO_BACKGROUND:'1'}
 // The part of the entry that names this package's start script. On Windows, as the older VBScript entry wrote it.
 function target(){
   if(platform==='win32')return ('cmd /d /s /c ""'+launcher+'""').replace(/"/g,'""')
   if(platform==='darwin')return '<string>'+launcher.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')+'</string>'
   return '"'+launcher.replace(/(["`$\\])/g,'\\$1')+'"'
 }
 function content(){
   const xml=s=>s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')
   if(platform==='darwin')return '<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0"><dict>\n'+
     ' <key>Label</key><string>'+label+'</string>\n <key>ProgramArguments</key><array><string>/bin/sh</string><string>'+xml(launcher)+'</string></array>\n'+
     ' <key>EnvironmentVariables</key><dict>'+Object.entries(hidden).map(([k,v])=>'<key>'+k+'</key><string>'+v+'</string>').join('')+'</dict>\n'+
     ' <key>RunAtLoad</key><true/>\n</dict></plist>\n'
   // Desktop entry Exec: a quoted argument escapes " ` $ and \ with a backslash.
   return '[Desktop Entry]\nType=Application\nName=Sentinel Studio\nComment=Starts Sentinel Studio in the background. Turn it off in Studio: Settings > Keep Studio running.\n'+
     'Exec=env '+Object.entries(hidden).map(([k,v])=>k+'='+v).join(' ')+' /bin/sh "'+launcher.replace(/(["`$\\])/g,'\\$1')+'"\nTerminal=false\nX-GNOME-Autostart-enabled=true\n'
 }
 function status(){
   let atLogin=false,elsewhere=false
   if(platform==='win32'){
     // A shortcut stores its paths as UTF-16 text, which may start at an odd byte, so both alignments are read.
     // The older VBScript file is UTF-16 too.
     try{const raw=fs.readFileSync(entry);atLogin=true;elsewhere=packaged&&![raw,raw.subarray(1)].some(b=>b.toString('utf16le').toLowerCase().includes(starter.toLowerCase()))}
     catch{try{const text=fs.readFileSync(legacy,'utf16le');atLogin=true;elsewhere=packaged&&!text.includes(target())}catch{}}
   }else try{const text=fs.readFileSync(entry,'utf8');atLogin=true;elsewhere=packaged&&!text.includes(target())}catch{}
   return {packaged,atLogin,elsewhere,background:env.STUDIO_BACKGROUND==='1',platform}
 }
 function setAtLogin(on){
   if(platform==='win32')fs.rmSync(legacy,{force:true})
   if(!on){fs.rmSync(entry,{force:true});return status()}
   if(!packaged)throw Error('Starting at sign-in needs the downloaded Studio package.')
   fs.mkdirSync(path.dirname(entry),{recursive:true})
   if(platform==='win32')shortcut({file:entry,target:node,args:'"'+starter+'"',folder:root})
   else fs.writeFileSync(entry,content(),'utf8')
   return status()
 }
 // Starts Studio through its start script without a window, so updates restart it as they do in one.
 function startHidden(extra={}){
   if(!packaged)throw Error('Running in the background needs the downloaded Studio package.')
   const vars={...env,...hidden,...extra}
   const child=platform==='win32'
     ?spawn('cmd.exe',['/d','/s','/c','""'+launcher+'""'],{cwd:root,env:vars,detached:true,windowsHide:true,windowsVerbatimArguments:true,stdio:'ignore'})
     :spawn('/bin/sh',[launcher],{cwd:root,env:vars,detached:true,stdio:'ignore'})
   child.unref()
 }
 // Starts a hidden copy, which waits for this one to let go of the port, then this one stops.
 function moveNow(){
   if(!packaged)throw Error('Running in the background needs the downloaded Studio package.')
   if(env.STUDIO_BACKGROUND==='1')throw Error('Studio is already running in the background.')
   startHidden({STUDIO_TAKE_OVER:'1'})
   setTimeout(()=>exit(0),400)
   return {moving:true}
 }
 function quit(){setTimeout(()=>exit(0),300);return {quitting:true}}
 return {status,setAtLogin,startHidden,moveNow,quit,entry,content}
}
module.exports={background}
