// Studio in a window of its own: a Chromium browser started with --app shows the page without tabs or an address bar.
// The first browser found, in this order, is used; without one Studio opens in the default browser.
const path=require('node:path'),fs=require('node:fs'),os=require('node:os')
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
module.exports={appBrowser}
