// Keep Studio running: Studio keeps running without a window, so schedules, triggers, chat apps and shared links
// keep working, and it can start when the person signs in. It uses the package's own start script, run hidden,
// so updates and restarts work as they do in a window. Only the downloaded package has a start script.
//   Windows  a script in the Startup folder that runs the start script without a window
//   macOS    a LaunchAgent in ~/Library/LaunchAgents
//   Linux    an autostart entry in ~/.config/autostart (desktop sessions)
const path=require('node:path')
const launchers={win32:'Start Sentinel Studio.cmd',darwin:'Start Sentinel Studio.command',linux:'start-sentinel-studio.sh'}
const label='com.sentinel-intelligence.studio'

function background({root,platform=process.platform,env=process.env,home=require('node:os').homedir(),fs=require('node:fs'),spawn=require('node:child_process').spawn,exit=code=>process.exit(code)}={}){
 const launcher=launchers[platform]&&path.join(root,launchers[platform])
 const packaged=!!launcher&&fs.existsSync(launcher)
 const entry=platform==='win32'?path.join(env.APPDATA||path.join(home,'AppData','Roaming'),'Microsoft','Windows','Start Menu','Programs','Startup','Sentinel Studio.vbs')
   :platform==='darwin'?path.join(home,'Library','LaunchAgents',label+'.plist')
   :path.join(env.XDG_CONFIG_HOME||path.join(home,'.config'),'autostart','sentinel-studio.desktop')
 const hidden={STUDIO_NO_OPEN:'1',STUDIO_BACKGROUND:'1'}
 // The part of the entry that names this package's start script.
 function target(){
   if(platform==='win32')return ('cmd /d /s /c ""'+launcher+'""').replace(/"/g,'""')
   if(platform==='darwin')return '<string>'+launcher.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')+'</string>'
   return '"'+launcher.replace(/(["`$\\])/g,'\\$1')+'"'
 }
 function content(){
   if(platform==='win32'){
     // cmd /c ""path"" keeps a path with spaces or brackets whole; VBScript doubles the quotes in a string.
     const command='cmd /d /s /c ""'+launcher+'""'
     return '\uFEFF\' Starts Sentinel Studio in the background when you sign in.\r\n\' Turn it off in Studio: Settings > Keep Studio running.\r\n'+
       'Set shell = CreateObject("WScript.Shell")\r\nSet vars = shell.Environment("Process")\r\n'+
       Object.entries(hidden).map(([k,v])=>'vars("'+k+'") = "'+v+'"\r\n').join('')+
       'shell.Run "'+command.replace(/"/g,'""')+'", 0, False\r\n'
   }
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
   try{const text=fs.readFileSync(entry,platform==='win32'?'utf16le':'utf8');atLogin=true;elsewhere=packaged&&!text.includes(target())}catch{}
   return {packaged,atLogin,elsewhere,background:env.STUDIO_BACKGROUND==='1',platform}
 }
 function setAtLogin(on){
   if(!on){fs.rmSync(entry,{force:true});return status()}
   if(!packaged)throw Error('Starting at sign-in needs the downloaded Studio package.')
   fs.mkdirSync(path.dirname(entry),{recursive:true})
   fs.writeFileSync(entry,content(),platform==='win32'?'utf16le':'utf8')
   return status()
 }
 // Starts a hidden copy, which waits for this one to let go of the port, then this one stops.
 function moveNow(){
   if(!packaged)throw Error('Running in the background needs the downloaded Studio package.')
   if(env.STUDIO_BACKGROUND==='1')throw Error('Studio is already running in the background.')
   const vars={...env,...hidden,STUDIO_TAKE_OVER:'1'}
   const child=platform==='win32'
     ?spawn('cmd.exe',['/d','/s','/c','""'+launcher+'""'],{cwd:root,env:vars,detached:true,windowsHide:true,windowsVerbatimArguments:true,stdio:'ignore'})
     :spawn('/bin/sh',[launcher],{cwd:root,env:vars,detached:true,stdio:'ignore'})
   child.unref()
   setTimeout(()=>exit(0),400)
   return {moving:true}
 }
 function quit(){setTimeout(()=>exit(0),300);return {quitting:true}}
 return {status,setAtLogin,moveNow,quit,entry,content}
}
module.exports={background}
