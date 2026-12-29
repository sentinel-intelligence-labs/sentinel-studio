// Starts a macOS package the way a person does and watches the real desktop: opening the start file must show Studio's
// window and close the Terminal window it ran in, and closing Studio must stop it.
//   node tests/mac-start.cjs <unpacked package folder> [folder for screenshots]
// It uses the account's own Studio data and port, so it is meant for a clean Mac, such as GitHub's.
const {execFileSync,spawnSync}=require('node:child_process'),fs=require('node:fs'),path=require('node:path'),net=require('node:net')
const root=path.resolve(process.argv[2]),shots=path.resolve(process.argv[3]||'mac-start'),start=path.join(root,'Start Sentinel Studio.command'),port=4180
if(process.platform!=='darwin')throw Error('This check runs on macOS.')
if(!fs.existsSync(start))throw Error('No start file in '+root)
fs.mkdirSync(shots,{recursive:true})
const sleep=ms=>new Promise(r=>setTimeout(r,ms)),began=Date.now()
const say=(...a)=>console.log(((Date.now()-began)/1000).toFixed(1).padStart(6)+' s',...a)
const jxa=s=>{const r=spawnSync('/usr/bin/osascript',['-l','JavaScript','-e',s],{encoding:'utf8',timeout:20000});if(r.status!==0)throw Error('osascript: '+(r.stderr||r.error));return r.stdout.trim()}
// Every ordinary window on the screen, by the app that owns it. Needs no permission.
const windows=()=>JSON.parse(jxa(`ObjC.import('CoreGraphics');JSON.stringify(ObjC.deepUnwrap(ObjC.castRefToObject($.CGWindowListCopyWindowInfo($.kCGWindowListOptionOnScreenOnly,0))).filter(w=>w.kCGWindowLayer<=30&&w.kCGWindowOwnerName!=='Dock'&&w.kCGWindowOwnerName!=='Window Server').map(w=>({id:w.kCGWindowNumber,app:w.kCGWindowOwnerName,layer:w.kCGWindowLayer,w:w.kCGWindowBounds.Width,h:w.kCGWindowBounds.Height})))`))
const terminals=()=>windows().filter(w=>w.app==='Terminal'&&w.layer===0&&w.h>60)
const shot=name=>{spawnSync('/usr/sbin/screencapture',['-x',path.join(shots,name+'.png')],{timeout:20000})}
const on=()=>fetch('http://127.0.0.1:'+port+'/studio-status',{signal:AbortSignal.timeout(1500)}).then(r=>r.json()).then(s=>s.studio==='pilot-1').catch(()=>false)
const left=()=>spawnSync('/usr/bin/pgrep',['-fl',root+'|backend/launcher.cjs|backend/start-hidden.cjs'],{encoding:'utf8'}).stdout.trim().split('\n').filter(l=>l&&!l.includes('mac-start.cjs'))
async function until(what,check,seconds){
 const end=Date.now()+seconds*1000
 for(;;){const v=await check();if(v){say('ok   '+what);return v}if(Date.now()>end)break;await sleep(300)}
 say('FAIL '+what,JSON.stringify(windows()));shot('fail-'+what.replace(/\W+/g,'-'));failed.push(what)
}
const failed=[]
;(async()=>{
 if(await on())throw Error('Studio is already running on this Mac.')
 // Chrome opened for the first time greets the person before it shows anything; this Mac's has been used before.
 const chrome=path.join(require('node:os').homedir(),'Library','Application Support','Google','Chrome');fs.mkdirSync(chrome,{recursive:true});fs.writeFileSync(path.join(chrome,'First Run'),'')
 say('windows before',JSON.stringify(windows()))
 // 1. Another Terminal window is open, which must stay.
 execFileSync('/usr/bin/open',['-a','Terminal']);await until('a Terminal window of the person’s own',()=>terminals().length===1,20)
 const own=terminals().map(w=>w.id)
 execFileSync('/usr/bin/open',[start]);say('start file opened')
 await until('the start file runs in Terminal',()=>terminals().length===2,20);shot('1-starting')
 await until('Studio answers',on,60)
 await until('Studio has a window of its own',()=>windows().some(w=>/Chrome|Edge|Brave|Chromium/.test(w.app)&&w.layer===0&&w.h>300),40)
 await until('its Terminal window closes and the other one stays',()=>{const t=terminals();return t.length===1&&t[0].id===own[0]},25)
 await sleep(3000);shot('2-open');say('windows',JSON.stringify(windows()))
 // 2. Closing Studio's window stops it.
 const browser=windows().find(w=>/Chrome|Edge|Brave|Chromium/.test(w.app)&&w.layer===0&&w.h>300)
 if(browser){
   const r=spawnSync('/usr/bin/osascript',['-e','tell application "System Events" to tell process "'+browser.app+'" to click (first button of window 1 whose subrole is "AXCloseButton")'],{encoding:'utf8',timeout:20000});if(r.status!==0)say('closing:',r.stderr.trim())
   // Asking Studio whether it still runs would keep it on, so its programs are watched instead.
   await until('Studio stops after its window closes, with nothing left running',()=>!left().length,25);if(left().length)say(left().join('\n'))
 }
 shot('3-closed')
 // 3. When Studio cannot start, the Terminal window stays with the reason.
 const taken=net.createServer(s=>s.on('error',()=>{}).destroy());await new Promise((ok,no)=>taken.on('error',no).listen(port,'127.0.0.1',ok))
 execFileSync('/usr/bin/open',[start]);await until('the start file runs in Terminal again',()=>terminals().length===2,20)
 await sleep(12000);await until('the Terminal window stays when Studio cannot start',()=>terminals().length===2,1)
 shot('4-port-taken');taken.close()
 spawnSync('/usr/bin/pkill',['-f',root])
 console.log(failed.length?'\nFAILED: '+failed.join('; '):'\nAll as it should be.');process.exit(failed.length?1:0)
})().catch(e=>{console.error(e);shot('error');process.exit(1)})
