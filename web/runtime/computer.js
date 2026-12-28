// Computer use for autonomous agents whose settings allow it, in Studio's test panel and in every deployment: the agent
// sees the screen of the computer it runs on and uses its mouse and keyboard, like a person sitting at it. It needs a
// model that sees images and a desktop session (Windows, macOS with Accessibility and Screen Recording allowed for
// Studio, or Linux on X11 with xdotool and ImageMagick).
// The first step of each task waits for the agent's Approvals setting (approve), since seeing the screen and using the
// mouse gives the agent the person's own power at this computer. If the person moves the mouse while the agent is in
// control, the agent stops using the computer for the rest of the task: moving the mouse takes over.
// Coordinates the agent gives are in pixels of the latest screenshot, which is at most 1280 pixels wide or high.
// Only function declarations here: the server package copies them into its runtime.

// Key names the agent may press, alone or joined with +, such as ctrl+c, alt+tab or enter.
function computerKeyNames(){
 const keys={ctrl:'ctrl',control:'ctrl',shift:'shift',alt:'alt',option:'alt',win:'meta',windows:'meta',cmd:'meta',command:'meta',super:'meta',meta:'meta',
   enter:'enter',return:'enter',tab:'tab',esc:'escape',escape:'escape',backspace:'backspace',delete:'delete',del:'delete',space:'space',
   up:'up',down:'down',left:'left',right:'right',home:'home',end:'end',pageup:'pageup',pagedown:'pagedown',insert:'insert'}
 for(let i=1;i<=12;i++)keys['f'+i]='f'+i
 for(const c of 'abcdefghijklmnopqrstuvwxyz0123456789')keys[c]=c
 return keys
}
function parseKeys(text){
 const names=computerKeyNames()
 const list=String(text||'').toLowerCase().replace(/\s+/g,'').split('+').filter(Boolean)
 if(!list.length||list.length>4)throw Error('Give one key or a combination such as ctrl+c, alt+tab or enter.')
 return list.map(k=>{if(!names[k])throw Error('Unknown key '+k+'. Use names such as ctrl, shift, alt, win, enter, tab, esc, backspace, delete, up, pagedown, f5 or a letter.');return names[k]})
}

// Windows: one PowerShell process per task, which reads one command a line and answers with one JSON line.
function windowsComputer(){
 const {spawn}=require('node:child_process'),path=require('node:path'),os=require('node:os'),fs=require('node:fs')
 const code=`
Add-Type -AssemblyName System.Drawing
Add-Type -TypeDefinition @"
using System;using System.Runtime.InteropServices;
public static class SC{
 [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
 [DllImport("user32.dll")] public static extern bool SetCursorPos(int x,int y);
 [StructLayout(LayoutKind.Sequential)] public struct P{public int X;public int Y;}
 [DllImport("user32.dll")] public static extern bool GetCursorPos(out P p);
 [DllImport("user32.dll")] public static extern void mouse_event(uint f,int dx,int dy,int d,UIntPtr e);
 [DllImport("user32.dll")] public static extern void keybd_event(byte vk,byte scan,uint f,UIntPtr e);
 [DllImport("user32.dll")] public static extern int GetSystemMetrics(int i);
 [StructLayout(LayoutKind.Sequential)] public struct KI{public ushort vk;public ushort scan;public uint flags;public uint time;public IntPtr extra;}
 [StructLayout(LayoutKind.Explicit,Size=40)] public struct IN{[FieldOffset(0)] public uint type;[FieldOffset(8)] public KI ki;}
 [DllImport("user32.dll")] static extern uint SendInput(uint n,IN[] i,int size);
 static void Unit(ushort c,uint f){IN[] i=new IN[1];i[0].type=1;i[0].ki.scan=c;i[0].ki.flags=f;SendInput(1,i,Marshal.SizeOf(typeof(IN)));}
 public static void Type(string s){foreach(char c in s){if(c=='\\n'){keybd_event(13,0,0,UIntPtr.Zero);keybd_event(13,0,2,UIntPtr.Zero);}else if(c=='\\r'){}else{Unit(c,4);Unit(c,6);}System.Threading.Thread.Sleep(8);}}
}
"@
[SC]::SetProcessDPIAware() | Out-Null
$jpeg=[System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object { $_.MimeType -eq 'image/jpeg' }
function Out-Line($o){[Console]::Out.WriteLine(($o | ConvertTo-Json -Compress));[Console]::Out.Flush()}
while($null -ne ($line=[Console]::In.ReadLine())){
 try{
  $c=$line | ConvertFrom-Json
  $sw=[SC]::GetSystemMetrics(0);$sh=[SC]::GetSystemMetrics(1)
  switch($c.op){
   'shot'{
    $w=[int]$c.w;$h=[int]$c.h
    $full=New-Object System.Drawing.Bitmap $sw,$sh;$g=[System.Drawing.Graphics]::FromImage($full);$g.CopyFromScreen(0,0,0,0,$full.Size);$g.Dispose()
    $small=New-Object System.Drawing.Bitmap $w,$h;$g=[System.Drawing.Graphics]::FromImage($small);$g.InterpolationMode='HighQualityBicubic';$g.DrawImage($full,0,0,$w,$h);$g.Dispose();$full.Dispose()
    $q=New-Object System.Drawing.Imaging.EncoderParameters 1;$q.Param[0]=New-Object System.Drawing.Imaging.EncoderParameter([System.Drawing.Imaging.Encoder]::Quality,[long]80)
    $small.Save($c.path,$jpeg,$q);$small.Dispose()
    Out-Line @{ok=$true}
   }
   'size'{Out-Line @{w=$sw;h=$sh}}
   'pos'{$p=New-Object SC+P;[SC]::GetCursorPos([ref]$p) | Out-Null;Out-Line @{x=$p.X;y=$p.Y}}
   'move'{[SC]::SetCursorPos($c.x,$c.y) | Out-Null;Out-Line @{ok=$true}}
   'mouse'{[SC]::SetCursorPos($c.x,$c.y) | Out-Null;foreach($f in $c.flags){[SC]::mouse_event([uint32]$f,0,0,[int]$c.data,[UIntPtr]::Zero);Start-Sleep -Milliseconds 40};Out-Line @{ok=$true}}
   'drag'{[SC]::SetCursorPos($c.x,$c.y) | Out-Null;[SC]::mouse_event(2,0,0,0,[UIntPtr]::Zero);for($i=1;$i -le 12;$i++){[SC]::SetCursorPos([int]($c.x+($c.x2-$c.x)*$i/12),[int]($c.y+($c.y2-$c.y)*$i/12)) | Out-Null;Start-Sleep -Milliseconds 25};[SC]::mouse_event(4,0,0,0,[UIntPtr]::Zero);Out-Line @{ok=$true}}
   'type'{[SC]::Type([string]$c.text);Out-Line @{ok=$true}}
   'keys'{$ks=@($c.keys);foreach($k in $ks){[SC]::keybd_event([byte]$k.vk,0,[uint32]$k.ext,[UIntPtr]::Zero)};[array]::Reverse($ks);foreach($k in $ks){[SC]::keybd_event([byte]$k.vk,0,[uint32]($k.ext+2),[UIntPtr]::Zero)};Out-Line @{ok=$true}}
   default{Out-Line @{error='unknown'}}
  }
 }catch{Out-Line @{error=$_.Exception.Message}}
}`
 const exe=path.join(process.env.SystemRoot||'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe')
 // One helper process at a time, each with its own answers, so a closed one never touches the next.
 let helper=null
 function start(){
   const proc=spawn(exe,['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-EncodedCommand',Buffer.from(code,'utf16le').toString('base64')],{env:(typeof shellEnv==='function'?shellEnv:require('./shell').shellEnv)(),windowsHide:true,stdio:['pipe','pipe','pipe']})
   const me={proc,buffer:'',waiting:[]}
   proc.stdout.setEncoding('utf8')
   proc.stdout.on('data',d=>{me.buffer+=d;let at;while((at=me.buffer.indexOf('\n'))>=0){const line=me.buffer.slice(0,at).trim();me.buffer=me.buffer.slice(at+1);if(line.startsWith('{'))me.waiting.shift()?.(line)}})
   proc.on('exit',()=>{if(helper===me)helper=null;for(const w of me.waiting.splice(0))w(JSON.stringify({error:'The screen helper stopped.'}))})
   proc.stdin.on('error',()=>{})
   return me
 }
 function call(command){
   helper??=start()
   const me=helper
   return new Promise((resolve,reject)=>{
     const timer=setTimeout(()=>reject(Error('The screen helper did not answer.')),30000)
     me.waiting.push(line=>{clearTimeout(timer);const r=JSON.parse(line);r.error?reject(Error(r.error)):resolve(r)})
     // Plain ASCII on the pipe: PowerShell reads it in the console's code page, and JSON's \u escapes survive any.
     me.proc.stdin.write(JSON.stringify(command).replace(/[\u007f-\uffff]/g,c=>'\\u'+c.charCodeAt(0).toString(16).padStart(4,'0'))+'\n')
   })
 }
 const vk={ctrl:0x11,shift:0x10,alt:0x12,meta:0x5b,enter:0x0d,tab:0x09,escape:0x1b,backspace:0x08,delete:0x2e,space:0x20,up:0x26,down:0x28,left:0x25,right:0x27,home:0x24,end:0x23,pageup:0x21,pagedown:0x22,insert:0x2d}
 const extended=new Set(['meta','delete','up','down','left','right','home','end','pageup','pagedown','insert'])
 const code1=k=>vk[k]??(/^f\d+$/.test(k)?0x6f+Number(k.slice(1)):k.toUpperCase().charCodeAt(0))
 const buttons={left:[2,4],right:[8,16],middle:[32,64]}
 return {
   async size(){const r=await call({op:'size'});return {w:r.w,h:r.h}},
   async shot(w,h){
     const file=path.join(os.tmpdir(),'studio-screen-'+process.pid+'-'+Date.now()+'.jpg')
     try{await call({op:'shot',path:file,w,h});return fs.readFileSync(file)}finally{fs.rmSync(file,{force:true})}
   },
   pos:()=>call({op:'pos'}),
   move:(x,y)=>call({op:'move',x,y}),
   click:(x,y,button,count)=>call({op:'mouse',x,y,data:0,flags:Array.from({length:count},()=>buttons[button]).flat()}),
   drag:(x,y,x2,y2)=>call({op:'drag',x,y,x2,y2}),
   scroll:(x,y,dx,dy)=>call({op:'mouse',x,y,flags:dy?[0x800]:[0x1000],data:dy?-dy*120:dx*120}),
   type:text=>call({op:'type',text}),
   keys:list=>call({op:'keys',keys:list.map(k=>({vk:code1(k),ext:extended.has(k)?1:0}))}),
   close(){const me=helper;helper=null;if(me){me.proc.stdin.end();me.proc.kill()}}
 }
}

// macOS: screencapture and sips for the picture, CoreGraphics through osascript for the mouse, System Events for keys.
function macComputer(){
 const {execFile}=require('node:child_process'),path=require('node:path'),os=require('node:os'),fs=require('node:fs')
 const run=(file,args)=>new Promise((resolve,reject)=>execFile(file,args,{timeout:30000},(e,out,err)=>e?reject(Error(String(err||e.message).trim().slice(0,300)||'The command failed.')):resolve(String(out).trim())))
 const jxa=source=>run('/usr/bin/osascript',['-l','JavaScript','-e',"ObjC.import('CoreGraphics');ObjC.import('AppKit');"+source])
 const mouse=(steps)=>jxa(steps.map(([type,x,y,button,clicks])=>`var e=$.CGEventCreateMouseEvent($(),${type},$.CGPointMake(${x},${y}),${button||0});${clicks?`$.CGEventSetIntegerValueField(e,1,${clicks});`:''}$.CGEventPost(0,e);delay(0.03);`).join(''))
 const keyCodes={enter:36,tab:48,space:49,backspace:51,escape:53,delete:117,left:123,right:124,down:125,up:126,home:115,end:119,pageup:116,pagedown:121,f1:122,f2:120,f3:99,f4:118,f5:96,f6:97,f7:98,f8:100,f9:101,f10:109,f11:103,f12:111}
 const modifiers={ctrl:'control down',shift:'shift down',alt:'option down',meta:'command down'}
 const quote=s=>'"'+String(s).replace(/\\/g,'\\\\').replace(/"/g,'\\"')+'"'
 const types={left:[1,2],right:[3,4],middle:[25,26]}
 return {
   async size(){const out=await jxa('var f=$.NSScreen.mainScreen.frame;JSON.stringify({w:f.size.width,h:f.size.height})');return JSON.parse(out)},
   async shot(w,h){
     const file=path.join(os.tmpdir(),'studio-screen-'+process.pid+'-'+Date.now()+'.jpg')
     try{
       await run('/usr/sbin/screencapture',['-x','-m','-t','jpg',file])
       await run('/usr/bin/sips',['-z',String(h),String(w),'-s','formatOptions','80',file])
       return fs.readFileSync(file)
     }catch(e){throw Error('The screen could not be captured. Allow Screen Recording for Studio in System Settings → Privacy & Security. ('+e.message+')')}
     finally{fs.rmSync(file,{force:true})}
   },
   async pos(){return JSON.parse(await jxa('var p=$.CGEventGetLocation($.CGEventCreate($()));JSON.stringify({x:Math.round(p.x),y:Math.round(p.y)})'))},
   move:(x,y)=>mouse([[5,x,y]]),
   click:(x,y,button,count)=>{const [down,up]=types[button],b=button==='right'?1:button==='middle'?2:0,steps=[[5,x,y]];for(let i=1;i<=count;i++)steps.push([down,x,y,b,i],[up,x,y,b,i]);return mouse(steps)},
   drag:(x,y,x2,y2)=>mouse([[5,x,y],[1,x,y],...Array.from({length:12},(_,i)=>[6,Math.round(x+(x2-x)*(i+1)/12),Math.round(y+(y2-y)*(i+1)/12)]),[2,x2,y2]]),
   scroll:(x,y,dx,dy)=>mouse([[5,x,y]]).then(()=>jxa(`$.CGEventPost(0,$.CGEventCreateScrollWheelEvent2($(),1,2,${-dy},${-dx},0));`)),
   type:text=>run('/usr/bin/osascript',['-e','tell application "System Events" to keystroke '+quote(text)]),
   keys(list){
     const held=list.filter(k=>modifiers[k]).map(k=>modifiers[k]),key=list.filter(k=>!modifiers[k]).at(-1)
     if(!key)throw Error('Add the key to press with '+list.join('+')+'.')
     const using=held.length?' using {'+held.join(', ')+'}':''
     return run('/usr/bin/osascript',['-e','tell application "System Events" to '+(keyCodes[key]!==undefined?'key code '+keyCodes[key]:'keystroke '+quote(key))+using])
   },
   close(){}
 }
}

// Linux on X11: xdotool for the mouse and keys, ImageMagick's import for the picture.
function linuxComputer(){
 const {execFile}=require('node:child_process'),path=require('node:path'),os=require('node:os'),fs=require('node:fs')
 if(process.env.XDG_SESSION_TYPE==='wayland')throw Error('Computer use needs an X11 desktop session; this one uses Wayland. Choose an X11 (Xorg) session at sign-in.')
 if(!process.env.DISPLAY)throw Error('Computer use needs a desktop session: no display was found (DISPLAY is not set).')
 const run=(file,args)=>new Promise((resolve,reject)=>execFile(file,args,{timeout:30000},(e,out,err)=>e?reject(Error(e.code==='ENOENT'?'Install '+(file==='import'?'ImageMagick':file)+' to let agents use this computer, for example: sudo apt install xdotool imagemagick':String(err||e.message).trim().slice(0,300))):resolve(String(out).trim())))
 const names={ctrl:'ctrl',shift:'shift',alt:'alt',meta:'super',enter:'Return',tab:'Tab',escape:'Escape',backspace:'BackSpace',delete:'Delete',space:'space',up:'Up',down:'Down',left:'Left',right:'Right',home:'Home',end:'End',pageup:'Prior',pagedown:'Next',insert:'Insert'}
 const buttons={left:'1',middle:'2',right:'3'}
 return {
   async size(){const [w,h]=(await run('xdotool',['getdisplaygeometry'])).split(/\s+/).map(Number);return {w,h}},
   async shot(w,h){
     const file=path.join(os.tmpdir(),'studio-screen-'+process.pid+'-'+Date.now()+'.jpg')
     try{await run('import',['-window','root','-resize',w+'x'+h+'!','-quality','80',file]);return fs.readFileSync(file)}finally{fs.rmSync(file,{force:true})}
   },
   async pos(){const out=await run('xdotool',['getmouselocation','--shell']);return {x:Number(/X=(\d+)/.exec(out)?.[1]),y:Number(/Y=(\d+)/.exec(out)?.[1])}},
   move:(x,y)=>run('xdotool',['mousemove',String(x),String(y)]),
   click:(x,y,button,count)=>run('xdotool',['mousemove',String(x),String(y),'click','--repeat',String(count),buttons[button]]),
   drag:(x,y,x2,y2)=>run('xdotool',['mousemove',String(x),String(y),'mousedown','1','mousemove','--sync',String(x2),String(y2),'mouseup','1']),
   scroll:(x,y,dx,dy)=>run('xdotool',['mousemove',String(x),String(y),'click','--repeat',String(Math.abs(dy||dx)),dy?(dy>0?'5':'4'):(dx>0?'7':'6')]),
   type:text=>run('xdotool',['type','--delay','12','--',text]),
   keys:list=>run('xdotool',['key','--',list.map(k=>names[k]||k).join('+')]),
   close(){}
 }
}
function computerDriver(platform){
 if(platform==='win32')return windowsComputer()
 if(platform==='darwin')return macComputer()
 if(platform==='linux')return linuxComputer()
 throw Error('Computer use is not available on this operating system.')
}

// One agent task's use of the computer. approve(request) resolves true, false or 'unattended'. driver is for tests.
function createComputer({approve,signal,platform=process.platform,driver,settle=700}){
 let device=null,allowed=null,screen=null,left=null,stopped=''
 const refuse=content=>({content,error:true,denied:true})
 async function permit(){
   if(stopped)return refuse(stopped)
   if(allowed===null){
     allowed=await approve({shell:'computer',command:'See this screen and use the mouse and keyboard for this task.\nThis gives the agent your own power at this computer, including on Studio itself. Move the mouse at any time to take over.'})
     if(allowed!==true)stopped=allowed==='unattended'
       ?'Nobody is chatting in this run (it was started by a schedule, a webhook or another app), so using the computer cannot be approved and did not happen. Finish the task without it.'
       :'The person did not allow using the computer, so it did not happen. Do not try again. Ask them, or find another way.'
     if(stopped)return refuse(stopped)
   }
   try{device??=driver||computerDriver(platform)}catch(e){stopped=e.message;return refuse(e.message)}
   return null
 }
 // The person moving the mouse while the agent works takes over.
 async function present(){
   if(!left)return null
   const now=await device.pos()
   if(Math.abs(now.x-left.x)>6||Math.abs(now.y-left.y)>6){
     stopped='The person moved the mouse to take over, so you no longer use the computer in this task. Tell them what you did and what is left.'
     return refuse(stopped)
   }
   return null
 }
 async function look(note){
   const size=await device.size(),scale=Math.min(1,1280/Math.max(size.w,size.h))
   screen={sw:size.w,sh:size.h,w:Math.max(1,Math.round(size.w*scale)),h:Math.max(1,Math.round(size.h*scale))}
   const data=await device.shot(screen.w,screen.h)
   return {content:(note?note+' ':'')+'Here is the screen now, '+screen.w+' × '+screen.h+' pixels; give positions in these pixels.',images:[{name:'screen.jpg',type:'image/jpeg',data:data.toString('base64')}]}
 }
 function point(x,y){
   if(!screen)throw Error('Take a screenshot first, then give positions on it.')
   x=Number(x);y=Number(y)
   if(!Number.isFinite(x)||!Number.isFinite(y)||x<0||y<0||x>=screen.w||y>=screen.h)throw Error('Give a position inside the latest screenshot: x from 0 to '+(screen.w-1)+', y from 0 to '+(screen.h-1)+'.')
   return {x:Math.round(x*screen.sw/screen.w),y:Math.round(y*screen.sh/screen.h)}
 }
 async function act(work,note){
   const no=await permit()||await present()
   if(no)return no
   if(signal?.aborted)throw signal.reason||Error('Stopped')
   await work()
   await new Promise(r=>setTimeout(r,settle))
   left=await device.pos()
   return look(note)
 }
 return {
   async screenshot(){const no=await permit();if(no)return no;const r=await look();left??=await device.pos();return r},
   async click({x,y,button='left',clicks=1}){
     const p=point(x,y),b=['left','right','middle'].includes(button)?button:'left',n=Math.min(3,Math.max(1,Math.round(Number(clicks)||1)))
     return act(()=>device.click(p.x,p.y,b,n),(n===2?'Double-clicked':n===3?'Triple-clicked':b==='right'?'Right-clicked':'Clicked')+' at '+x+', '+y+'.')
   },
   async move({x,y}){const p=point(x,y);return act(()=>device.move(p.x,p.y),'Moved the pointer to '+x+', '+y+'.')},
   async drag({from_x,from_y,to_x,to_y}){const a=point(from_x,from_y),b=point(to_x,to_y);return act(()=>device.drag(a.x,a.y,b.x,b.y),'Dragged from '+from_x+', '+from_y+' to '+to_x+', '+to_y+'.')},
   async scroll({x,y,direction='down',amount=3}){
     const p=point(x,y),n=Math.min(20,Math.max(1,Math.round(Number(amount)||3))),d={down:[0,n],up:[0,-n],right:[n,0],left:[-n,0]}[direction]||[0,n]
     return act(()=>device.scroll(p.x,p.y,d[0],d[1]),'Scrolled '+(direction||'down')+'.')
   },
   async type({text}){
     text=String(text??'')
     if(!text)throw Error('Give the text to type.')
     if(text.length>4000)throw Error('Type at most 4,000 characters at a time.')
     return act(()=>device.type(text),'Typed '+text.length+' characters.')
   },
   async key({keys}){const list=parseKeys(keys);return act(()=>device.keys(list),'Pressed '+list.join('+')+'.')},
   close(){device?.close?.()}
 }
}
if(typeof module!=='undefined')module.exports={createComputer,computerDriver,parseKeys,computerKeyNames}
