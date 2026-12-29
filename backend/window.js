// Studio in a window of its own: a Chromium browser started with --app shows the page without tabs or an address bar.
// The first browser found, in this order, is used; without one Studio opens in the default browser.
const path=require('node:path'),fs=require('node:fs'),os=require('node:os'),{spawn,spawnSync}=require('node:child_process')
const isFile=f=>{try{return fs.statSync(f).isFile()}catch{return false}}
function appBrowser(platform=process.platform,env=process.env,exists=isFile){
 let candidates=[]
 if(platform==='win32'){
   const bases=[env.PROGRAMFILES,env['PROGRAMFILES(X86)'],env.LOCALAPPDATA].filter(Boolean)
   candidates=['Google\\Chrome\\Application\\chrome.exe','Microsoft\\Edge\\Application\\msedge.exe','BraveSoftware\\Brave-Browser\\Application\\brave.exe','Chromium\\Application\\chrome.exe']
     .flatMap(p=>bases.map(base=>path.win32.join(base,p)))
 }else if(platform==='darwin'){
   const folders=['/Applications',path.posix.join(env.HOME||os.homedir(),'Applications')]
   candidates=['Google Chrome','Microsoft Edge','Brave Browser','Chromium'].flatMap(n=>folders.map(d=>path.posix.join(d,n+'.app','Contents','MacOS',n)))
 }else{
   const folders=String(env.PATH||'').split(':').filter(Boolean)
   candidates=['google-chrome','google-chrome-stable','microsoft-edge','brave-browser','chromium','chromium-browser'].flatMap(n=>folders.map(d=>path.posix.join(d,n)))
 }
 return candidates.find(f=>exists(f))||null
}
// Opens Studio in its own window, or in a tab of the default browser. Resolves once the browser has started.
// Detached, so closing Studio's terminal never closes a browser it started.
function openStudio(url){
 const run=(program,args)=>new Promise((resolve,reject)=>{
   const child=spawn(program,args,{windowsHide:true,stdio:'ignore',detached:true})
   child.on('error',reject);child.on('spawn',()=>{child.unref();resolve()})
 })
 // The system's way to open a link: Explorer on Windows, open on macOS, xdg-open on Linux desktops.
 const tab=()=>run(process.platform==='win32'?'explorer.exe':process.platform==='darwin'?'open':'xdg-open',[url])
   .catch(()=>console.log('Open '+url+' in your browser.'))
 const app=require('./config').config.window==='app'&&appBrowser()
 return app?run(app,['--app='+url+'/#desktop']).catch(tab):tab()
}
// On a Mac the Terminal window that a double-click opened stays after its script has ended. This closes it, and only it:
// a window whose shell still runs, such as one the person typed in, stays open.
function closeTerminal(platform=process.platform,env=process.env){
 if(platform!=='darwin'||env.TERM_PROGRAM!=='Apple_Terminal')return
 const tty=String(spawnSync('/usr/bin/tty',{stdio:['inherit','pipe','ignore']}).stdout||'').trim()
 if(!/^\/dev\/ttys\d+$/.test(tty))return
 const script='delay 1\ntell application "Terminal"\nrepeat with w in (every window)\ntry\nif (count of tabs of w) is 1 and tty of tab 1 of w is "'+tty+'" and (count of processes of tab 1 of w) is 0 then close w\nend try\nend repeat\nend tell'
 const child=spawn('/usr/bin/osascript',['-e',script],{detached:true,stdio:'ignore'})
 child.on('error',()=>{});child.unref()
}
module.exports={appBrowser,openStudio,closeTerminal}
