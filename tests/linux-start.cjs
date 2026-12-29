// Starts a Linux package the way a person does and watches the real desktop: from a terminal and from the applications
// menu, Studio's window must show and leave the terminal free, closing Studio must stop it, and an error must stay readable.
//   xvfb-run node tests/linux-start.cjs <unpacked package folder> [folder for screenshots]
// It needs openbox, xterm, wmctrl, xdotool, imagemagick, gio and a Chromium browser. It uses the account's own Studio
// data, applications menu and port, so it is meant for a clean computer, such as GitHub's.
const {spawn,spawnSync}=require('node:child_process'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),net=require('node:net')
const root=path.resolve(process.argv[2]),shots=path.resolve(process.argv[3]||'linux-start'),port=4180
if(process.platform!=='linux'||!process.env.DISPLAY)throw Error('This check runs on a Linux desktop.')
if(!fs.existsSync(path.join(root,'start-sentinel-studio.sh')))throw Error('No start script in '+root)
fs.mkdirSync(shots,{recursive:true})
const sleep=ms=>new Promise(r=>setTimeout(r,ms)),began=Date.now(),failed=[]
const say=(...a)=>console.log(((Date.now()-began)/1000).toFixed(1).padStart(6)+' s',...a)
const run=(program,...args)=>{const r=spawnSync(program,args,{encoding:'utf8',timeout:20000});if(r.error)throw r.error;return r}
const open=(program,...args)=>{const c=spawn(program,args,{stdio:'ignore',detached:true});c.on('error',e=>say(program,e.message));c.unref()}
// Every window the window manager shows: its number, size, kind and title.
const windows=()=>run('wmctrl','-l','-G','-x').stdout.trim().split('\n').filter(Boolean).map(l=>{const [id,,,,w,h,kind,,...title]=l.trim().split(/\s+/);return {id,w:+w,h:+h,kind,title:title.join(' ')}})
const terminals=()=>windows().filter(w=>/xterm/i.test(w.kind)),studio=()=>windows().find(w=>/chrom|edge|brave/i.test(w.kind)&&w.h>300)
const shot=name=>{run('import','-window','root',path.join(shots,name+'.png'))}
const on=()=>fetch('http://127.0.0.1:'+port+'/studio-status',{signal:AbortSignal.timeout(1500)}).then(r=>r.json()).then(s=>s.studio==='pilot-1').catch(()=>false)
// The programs of this Studio, which work in its folder.
const left=()=>run('pgrep','-fa','backend/launcher.cjs|backend/start-hidden.cjs|start-sentinel-studio.sh').stdout.trim().split('\n')
 .filter(l=>{try{return fs.readlinkSync('/proc/'+l.split(' ')[0]+'/cwd')===fs.realpathSync(root)}catch{return false}}).join('\n')
const type=(window,text)=>{run('wmctrl','-i','-a',window.id);run('xdotool','type','--delay','15',text);run('xdotool','key','Return')}
async function until(what,check,seconds){
 const end=Date.now()+seconds*1000
 for(;;){const v=await check();if(v){say('ok   '+what);return v}if(Date.now()>end)break;await sleep(300)}
 say('FAIL '+what,JSON.stringify(windows()));if(left())say(left());shot('fail-'+what.replace(/\W+/g,'-'));failed.push(what)
}
async function closeStudio(){
 const window=studio();if(!window)return
 run('wmctrl','-i','-c',window.id)
 // Asking Studio whether it still runs would keep it on, so its programs are watched instead.
 await until('Studio stops after its window closes, with nothing left running',()=>!left(),25)
}
;(async()=>{
 if(await on())throw Error('Studio is already running on this computer.')
 // Chrome opened for the first time greets the person before it shows anything; this one has been used before.
 const chrome=path.join(os.homedir(),'.config','google-chrome');fs.mkdirSync(chrome,{recursive:true});fs.writeFileSync(path.join(chrome,'First Run'),'')
 open('openbox');await until('a desktop',()=>run('wmctrl','-m').status===0,20)

 // 1. Typed in a terminal, which gets its prompt back and can be closed.
 open('xterm','-e','sh');await until('a terminal of the person’s own',()=>terminals().length===1,20);await sleep(1000)
 type(terminals()[0],"'"+path.join(root,'start-sentinel-studio.sh')+"'")
 await until('Studio has a window of its own',studio,60);await sleep(3000);shot('1-from-a-terminal')
 await until('Studio answers',on,5)
 if(terminals()[0])type(terminals()[0],'exit')
 await until('the terminal takes commands again and closes',()=>!terminals().length,15)
 await sleep(3000);await until('Studio stays open without it',async()=>studio()&&await on(),1)
 await closeStudio()

 // 2. From the applications menu, whose terminal closes by itself.
 const entry=run(path.join(root,'runtime','node'),'-e','const b=require(process.argv[1]).background({root:process.argv[2]});b.setInApps(true);console.log(b.appEntry)',path.join(root,'backend','background.js'),root).stdout.trim()
 if(!fs.existsSync(entry))throw Error('No entry in the applications menu.')
 const menu=()=>open('gio','launch',entry)
 menu()
 await until('from the menu, Studio has a window of its own',studio,60)
 await until('from the menu, no terminal stays',()=>!terminals().length,15)
 await sleep(3000);shot('2-from-the-menu');say('windows',JSON.stringify(windows()))
 await until('from the menu, Studio answers',on,5)
 await closeStudio()

 // 3. When Studio cannot start, the menu's terminal stays with the reason until Enter is pressed.
 const taken=net.createServer(s=>s.on('error',()=>{}).destroy());await new Promise((ok,no)=>taken.on('error',no).listen(port,'127.0.0.1',ok))
 menu();await until('the menu opens a terminal',()=>terminals().length===1,20)
 await sleep(12000);await until('the terminal stays when Studio cannot start',()=>terminals().length===1,1);shot('3-port-taken')
 if(terminals()[0])type(terminals()[0],'')
 await until('Enter closes it, with nothing left running',()=>!terminals().length&&!left(),15)

 // 4. Typed in a terminal, the same error leaves the prompt.
 open('xterm','-e','sh');await until('a terminal again',()=>terminals().length===1,20);await sleep(1000)
 if(terminals()[0])type(terminals()[0],"'"+path.join(root,'start-sentinel-studio.sh')+"'")
 await sleep(8000);await until('in a terminal, the script ends after an error',()=>!left(),10);shot('4-port-taken-in-a-terminal')
 taken.close()
 console.log(failed.length?'\nFAILED: '+failed.join('; '):'\nAll as it should be.');process.exit(failed.length?1:0)
})().catch(e=>{console.error(e);try{shot('error')}catch{}process.exit(1)})
