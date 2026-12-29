// Studio runs without a terminal and stops when its last window closes (open-windows.js). Settings → Keep Studio running
// lets it carry on, so schedules, triggers, chat apps and shared links keep working, and starts it when the person
// signs in. It uses the package's own start script, run hidden (on Windows start-hidden.cjs), so updates and restarts work.
// Only the downloaded package has a start script.
//   Windows  a shortcut in the Startup folder to the package's own node.exe, which starts Studio hidden and exits
//            (earlier versions wrote a VBScript file there; VBScript is being removed from Windows)
//   macOS    a LaunchAgent in ~/Library/LaunchAgents
//   Linux    an autostart entry in ~/.config/autostart (desktop sessions)
// It also adds Studio to the computer's apps, so people start it without looking for its folder: a Start menu shortcut
// on Windows, a small app in ~/Applications on macOS and a menu entry on Linux. Each one opens the start script.
const path=require('node:path')
const launchers={win32:'Start Sentinel Studio.cmd',darwin:'Start Sentinel Studio.command',linux:'start-sentinel-studio.sh'}
const label='com.sentinel-intelligence.studio'

// A Windows shortcut, written by Windows itself. Paths go in variables, so nothing in them is read as a command.
function windowsShortcut({file,target,args,folder,icon='',style=7,about='Starts Sentinel Studio in the background'}){
 const script='$s=(New-Object -ComObject WScript.Shell).CreateShortcut($env:LNK_FILE);$s.TargetPath=$env:LNK_TARGET;$s.Arguments=$env:LNK_ARGS;$s.WorkingDirectory=$env:LNK_FOLDER;$s.WindowStyle=[int]$env:LNK_STYLE;$s.Description=$env:LNK_ABOUT;if($env:LNK_ICON){$s.IconLocation=$env:LNK_ICON};$s.Save()'
 const r=require('node:child_process').spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',script],{env:{...process.env,LNK_FILE:file,LNK_TARGET:target,LNK_ARGS:args,LNK_FOLDER:folder,LNK_ICON:icon,LNK_STYLE:String(style),LNK_ABOUT:about},windowsHide:true,timeout:30000})
 if(r.status!==0||!require('node:fs').existsSync(file))throw Error('Windows did not create the shortcut.')
}
function background({root,platform=process.platform,env=process.env,home=require('node:os').homedir(),fs=require('node:fs'),spawn=require('node:child_process').spawn,exit=code=>process.exit(code),shortcut=windowsShortcut,data}={}){
 const launcher=launchers[platform]&&path.join(root,launchers[platform])
 const packaged=!!launcher&&fs.existsSync(launcher)
 const startup=path.join(env.APPDATA||path.join(home,'AppData','Roaming'),'Microsoft','Windows','Start Menu','Programs','Startup')
 // The shortcut runs Studio's node.exe minimised; start-hidden.cjs starts Studio without a window and exits at once.
 const node=path.join(root,'runtime','node.exe'),starter=path.join(root,'backend','start-hidden.cjs'),legacy=path.join(startup,'Sentinel Studio.vbs')
 const entry=platform==='win32'?path.join(startup,'Sentinel Studio.lnk')
   :platform==='darwin'?path.join(home,'Library','LaunchAgents',label+'.plist')
   :path.join(env.XDG_CONFIG_HOME||path.join(home,'.config'),'autostart','sentinel-studio.desktop')
 // The entry among the computer's apps, and the icon it shows.
 const appEntry=platform==='win32'?path.join(path.dirname(startup),'Sentinel Studio.lnk')
   :platform==='darwin'?path.join(home,'Applications','Sentinel Studio.app')
   :path.join(env.XDG_DATA_HOME||path.join(home,'.local','share'),'applications','sentinel-studio.desktop')
 const appIcon=path.join(root,'web','icons',platform==='win32'?'studio.ico':platform==='darwin'?'studio.icns':'studio.png')
 const hidden={STUDIO_NO_OPEN:'1',STUDIO_BACKGROUND:'1'}
 // Whether Studio keeps running after its last window closes. Never chosen: as long as it starts at sign-in.
 const choice=()=>path.join(data||require('./config').config.dataFolder,'keep-running.json')
 function keeps(){try{return JSON.parse(fs.readFileSync(choice(),'utf8')).keep===true}catch{return fs.existsSync(entry)||platform==='win32'&&fs.existsSync(legacy)}}
 function saveKeep(on){fs.mkdirSync(path.dirname(choice()),{recursive:true});fs.writeFileSync(choice(),JSON.stringify({keep:on}))}
 // Starting at sign-in opens no window, so it needs Studio to keep running; turning that off turns both off.
 function setKeep(on){saveKeep(on);return on||!status().atLogin?status():setAtLogin(false)}
 // Desktop entry Exec: a quoted argument escapes " ` $ and \ with a backslash, and % is written twice.
 const execArgument=s=>'"'+s.replace(/(["`$\\])/g,'\\$1').replace(/%/g,'%%')+'"'
 // The part of the entry that names this package's start script. On Windows, as the older VBScript entry wrote it.
 function target(){
   if(platform==='win32')return ('cmd /d /s /c ""'+launcher+'""').replace(/"/g,'""')
   if(platform==='darwin')return '<string>'+launcher.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')+'</string>'
   return execArgument(launcher)
 }
 function content(){
   const xml=s=>s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')
   if(platform==='darwin')return '<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0"><dict>\n'+
     ' <key>Label</key><string>'+label+'</string>\n <key>ProgramArguments</key><array><string>/bin/sh</string><string>'+xml(launcher)+'</string></array>\n'+
     ' <key>EnvironmentVariables</key><dict>'+Object.entries(hidden).map(([k,v])=>'<key>'+k+'</key><string>'+v+'</string>').join('')+'</dict>\n'+
     ' <key>RunAtLoad</key><true/>\n</dict></plist>\n'
   return '[Desktop Entry]\nType=Application\nName=Sentinel Studio\nComment=Starts Sentinel Studio in the background. Turn it off in Studio: Settings > Keep Studio running.\n'+
     'Exec=env '+Object.entries(hidden).map(([k,v])=>k+'='+v).join(' ')+' /bin/sh '+execArgument(launcher)+'\nTerminal=false\nX-GNOME-Autostart-enabled=true\n'
 }
 // The files of the entry among the computer's apps, by path inside it ('' is the entry itself).
 function appFiles(){
   const xml=s=>s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')
   if(platform==='darwin')return {
     'Contents/Info.plist':'<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0"><dict>\n'+
       Object.entries({CFBundleName:'Sentinel Studio',CFBundleIdentifier:label+'.start',CFBundlePackageType:'APPL',CFBundleVersion:'1',CFBundleShortVersionString:'1.0',CFBundleExecutable:'start',CFBundleIconFile:'studio.icns'}).map(([k,v])=>' <key>'+k+'</key><string>'+xml(v)+'</string>\n').join('')+'</dict></plist>\n',
     // open runs the start script in Terminal, as a double-click on it does.
     'Contents/MacOS/start':"#!/bin/sh\nexec /usr/bin/open '"+launcher.replace(/'/g,"'\\''")+"'\n",
     'Contents/Resources/studio.icns':fs.readFileSync(appIcon)
   }
   // Icon is a plain string value, where only a backslash needs escaping.
   return {'':'[Desktop Entry]\nType=Application\nName=Sentinel Studio\nComment=Build, test and publish AI agents\nExec=/bin/sh '+execArgument(launcher)+'\nIcon='+appIcon.replace(/\\/g,'\\\\')+'\nTerminal=true\nCategories=Development;\n'}
 }
 // Whether the computer's apps have this Studio. An entry for a Studio in another folder does not count.
 function inApps(){
   if(!packaged)return false
   try{
     if(platform==='win32'){const raw=fs.readFileSync(appEntry);return [raw,raw.subarray(1)].some(b=>b.toString('utf16le').toLowerCase().includes(appIcon.toLowerCase()))}
     const [name,text]=Object.entries(appFiles()).find(([k])=>k===''||k.endsWith('/start'))
     return fs.readFileSync(path.join(appEntry,name),'utf8')===text
   }catch{return false}
 }
 function setInApps(on){
   if(on&&!packaged)throw Error('Adding Studio to your apps needs the downloaded Studio package.')
   fs.rmSync(appEntry,{recursive:true,force:true})
   if(on){
     fs.mkdirSync(path.dirname(appEntry),{recursive:true})
     if(platform==='win32')shortcut({file:appEntry,target:launcher,args:'',folder:root,icon:appIcon,style:1,about:'Build, test and publish AI agents'})
     else for(const [name,data] of Object.entries(appFiles())){
       const file=path.join(appEntry,name)
       fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,data)
       if(name.endsWith('/start'))fs.chmodSync(file,0o755)
     }
   }
   return status()
 }
 function status(){
   let atLogin=false,elsewhere=false
   if(platform==='win32'){
     // A shortcut stores its paths as UTF-16 text, which may start at an odd byte, so both alignments are read.
     // The older VBScript file is UTF-16 too.
     try{const raw=fs.readFileSync(entry);atLogin=true;elsewhere=packaged&&![raw,raw.subarray(1)].some(b=>b.toString('utf16le').toLowerCase().includes(starter.toLowerCase()))}
     catch{try{const text=fs.readFileSync(legacy,'utf16le');atLogin=true;elsewhere=packaged&&!text.includes(target())}catch{}}
   }else try{const text=fs.readFileSync(entry,'utf8');atLogin=true;elsewhere=packaged&&!text.includes(target())}catch{}
   return {packaged,atLogin,elsewhere,inApps:inApps(),background:env.STUDIO_BACKGROUND==='1',keep:keeps(),platform}
 }
 function setAtLogin(on){
   if(platform==='win32')fs.rmSync(legacy,{force:true})
   if(!on){fs.rmSync(entry,{force:true});return status()}
   if(!packaged)throw Error('Starting at sign-in needs the downloaded Studio package.')
   fs.mkdirSync(path.dirname(entry),{recursive:true})
   if(platform==='win32')shortcut({file:entry,target:node,args:'"'+starter+'"',folder:root})
   else fs.writeFileSync(entry,content(),'utf8')
   saveKeep(true)
   return status()
 }
 // Starts Studio through its start script without a window, so updates restart it as they do in one.
 function startHidden(){
   if(!packaged)throw Error('Running in the background needs the downloaded Studio package.')
   const vars={...env,...hidden}
   // On Windows a hidden command window opens a visible one for the program it runs, so start-hidden.cjs takes its place.
   const child=platform==='win32'
     ?spawn(node,[starter,'run'],{cwd:root,env:{...vars,STUDIO_RESTARTABLE:'1'},detached:true,windowsHide:true,stdio:'ignore'})
     :spawn('/bin/sh',[launcher],{cwd:root,env:vars,detached:true,stdio:'ignore'})
   child.unref()
   return child
 }
 function quit(){setTimeout(()=>exit(0),300);return {quitting:true}}
 return {status,keeps,setKeep,setAtLogin,setInApps,startHidden,quit,entry,appEntry,content}
}
module.exports={background}
