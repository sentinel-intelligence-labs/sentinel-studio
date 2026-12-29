const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs'),os=require('node:os'),path=require('node:path')
const {background}=require('../backend/background')
const temp=t=>{const dir=fs.mkdtempSync(path.join(os.tmpdir(),'studio-bg-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));return dir}
// A package folder with awkward characters, and the start script each system uses.
function setup(t,platform,file,extra={}){
  const dir=temp(t),root=path.join(dir,'My Apps (x86) & $Studio'+(process.platform==='win32'?'':' "q" `b`')),home=path.join(dir,'home')
  fs.mkdirSync(root,{recursive:true});fs.mkdirSync(home)
  fs.writeFileSync(path.join(root,file),'')
  const spawned=[],exits=[]
  const b=background({root,platform,home,env:{APPDATA:path.join(home,'AppData','Roaming')},spawn:(cmd,args,options)=>{spawned.push({cmd,args,options});return {unref(){}}},exit:code=>exits.push(code),data:path.join(home,'data'),...extra})
  return {b,root,home,spawned,exits}
}

test('Windows: a Startup-folder shortcut runs Studio’s node.exe, which starts Studio hidden, and turns off again',t=>{
  const made=[]
  const {b,root,home}=setup(t,'win32','Start Sentinel Studio.cmd',{shortcut:s=>{made.push(s);fs.writeFileSync(s.file,Buffer.concat([Buffer.from('L'),Buffer.from(s.target+' '+s.args,'utf16le')]))}})
  assert.deepEqual(b.status(),{packaged:true,atLogin:false,elsewhere:false,inApps:false,background:false,keep:false,platform:'win32'})
  b.setAtLogin(true)
  const startup=path.join(home,'AppData','Roaming','Microsoft','Windows','Start Menu','Programs','Startup')
  assert.equal(b.entry,path.join(startup,'Sentinel Studio.lnk'))
  assert.deepEqual(made,[{file:b.entry,target:path.join(root,'runtime','node.exe'),args:'"'+path.join(root,'backend','start-hidden.cjs')+'"',folder:root}])
  assert.deepEqual([b.status().atLogin,b.status().elsewhere],[true,false])
  b.setAtLogin(false)
  assert.equal(fs.existsSync(b.entry),false)
})

test('Windows: the VBScript entry of earlier versions still counts, and turning on replaces it with a shortcut',t=>{
  const {b,root,home}=setup(t,'win32','Start Sentinel Studio.cmd',{shortcut:s=>fs.writeFileSync(s.file,Buffer.from(s.args,'utf16le'))})
  const legacy=path.join(home,'AppData','Roaming','Microsoft','Windows','Start Menu','Programs','Startup','Sentinel Studio.vbs')
  fs.mkdirSync(path.dirname(legacy),{recursive:true})
  fs.writeFileSync(legacy,'\uFEFFshell.Run "'+('cmd /d /s /c ""'+path.join(root,'Start Sentinel Studio.cmd')+'""').replace(/"/g,'""')+'", 0, False\r\n','utf16le')
  assert.deepEqual([b.status().atLogin,b.status().elsewhere],[true,false])
  fs.writeFileSync(legacy,'\uFEFFshell.Run "cmd /d /s /c """"C:\\Old\\Start Sentinel Studio.cmd""""", 0, False\r\n','utf16le')
  assert.deepEqual([b.status().atLogin,b.status().elsewhere],[true,true])
  b.setAtLogin(true)
  assert.equal(fs.existsSync(legacy),false)
  assert.deepEqual([b.status().atLogin,b.status().elsewhere],[true,false])
  fs.writeFileSync(legacy,'x','utf16le')
  b.setAtLogin(false)
  assert.deepEqual([fs.existsSync(legacy),fs.existsSync(b.entry)],[false,false])
})

test('Windows: Studio starts hidden with its own node.exe, which runs it again after an update',t=>{
  const {b,root,spawned,exits}=setup(t,'win32','Start Sentinel Studio.cmd')
  b.startHidden()
  assert.equal(spawned.length,1)
  assert.equal(spawned[0].cmd,path.join(root,'runtime','node.exe'))
  assert.deepEqual(spawned[0].args,[path.join(root,'backend','start-hidden.cjs'),'run'])
  assert.deepEqual([spawned[0].options.windowsHide,spawned[0].options.detached,...['STUDIO_BACKGROUND','STUDIO_NO_OPEN','STUDIO_RESTARTABLE'].map(k=>spawned[0].options.env[k])],[true,true,'1','1','1'])
  assert.deepEqual(exits,[])
})

test('macOS: a LaunchAgent runs the start script at sign-in, with the path escaped',t=>{
  const {b,root,home}=setup(t,'darwin','Start Sentinel Studio.command')
  b.setAtLogin(true)
  assert.equal(b.entry,path.join(home,'Library','LaunchAgents','com.sentinel-intelligence.studio.plist'))
  const text=fs.readFileSync(b.entry,'utf8')
  assert.ok(text.includes('<string>/bin/sh</string><string>'+path.join(root,'Start Sentinel Studio.command').replace(/&/g,'&amp;')+'</string>'))
  assert.match(text,/<key>STUDIO_BACKGROUND<\/key><string>1<\/string>/)
  assert.match(text,/<key>RunAtLoad<\/key><true\/>/)
})

test('Linux: an autostart entry runs the start script, quoting the path as desktop entries do',t=>{
  const {b,root,home}=setup(t,'linux','start-sentinel-studio.sh')
  b.setAtLogin(true)
  assert.equal(b.entry,path.join(home,'.config','autostart','sentinel-studio.desktop'))
  const exec=fs.readFileSync(b.entry,'utf8').match(/^Exec=(.*)$/m)[1]
  assert.equal(exec,'env STUDIO_NO_OPEN=1 STUDIO_BACKGROUND=1 /bin/sh "'+path.join(root,'start-sentinel-studio.sh').replace(/(["`$\\])/g,'\\$1')+'"')
})

test('a sign-in entry for another folder is reported, and a copy from source cannot add one',t=>{
  const {b}=setup(t,'linux','start-sentinel-studio.sh')
  fs.mkdirSync(path.dirname(b.entry),{recursive:true})
  fs.writeFileSync(b.entry,'[Desktop Entry]\nExec=/bin/sh /old/place/start-sentinel-studio.sh\n')
  assert.deepEqual([b.status().atLogin,b.status().elsewhere],[true,true])
  const source=background({root:temp(t),platform:'linux',home:temp(t),env:{}})
  assert.equal(source.status().packaged,false)
  assert.throws(()=>source.setAtLogin(true),/downloaded Studio package/)
  assert.throws(()=>source.startHidden(),/downloaded Studio package/)
})

test('Studio keeps running after it is closed only when asked to, and starting at sign-in asks for it',t=>{
  const {b,home}=setup(t,'linux','start-sentinel-studio.sh')
  assert.equal(b.status().keep,false)
  assert.equal(b.setKeep(true).keep,true)
  assert.equal(b.setKeep(false).keep,false)
  assert.deepEqual([b.setAtLogin(true).atLogin,b.keeps()],[true,true])
  assert.deepEqual([b.setAtLogin(false).atLogin,b.keeps()],[false,true],'no longer starting at sign-in leaves it running')
  b.setAtLogin(true)
  const off=b.setKeep(false)
  assert.deepEqual([off.keep,off.atLogin],[false,false],'it would start at sign-in with no window to keep it')
  // Someone who already starts Studio at sign-in, from before this setting, keeps it running.
  b.setAtLogin(true);fs.rmSync(path.join(home,'data','keep-running.json'))
  assert.equal(b.keeps(),true)
})

test('quit stops Studio',async t=>{
  const {b,exits}=setup(t,'darwin','Start Sentinel Studio.command')
  assert.deepEqual(b.quit(),{quitting:true})
  await new Promise(r=>setTimeout(r,400))
  assert.deepEqual(exits,[0])
})

// Add to Start menu, Applications or the applications menu: opens the start script, and removes again.
const withIcons=root=>{const dir=path.join(root,'web','icons');fs.mkdirSync(dir,{recursive:true});for(const f of ['studio.ico','studio.icns','studio.png'])fs.copyFileSync(path.join(__dirname,'..','web','icons',f),path.join(dir,f))}
test('Windows: Studio is added to the Start menu with its icon, and removed again',t=>{
  const made=[]
  const {b,root,home}=setup(t,'win32','Start Sentinel Studio.cmd',{shortcut:s=>{made.push(s);fs.writeFileSync(s.file,Buffer.from('L'+s.icon,'utf16le'))}})
  assert.equal(b.appEntry,path.join(home,'AppData','Roaming','Microsoft','Windows','Start Menu','Programs','Sentinel Studio.lnk'))
  assert.equal(b.setInApps(true).inApps,true)
  assert.deepEqual([made[0].target,made[0].icon,made[0].folder,made[0].style],[path.join(root,'Start Sentinel Studio.cmd'),path.join(root,'web','icons','studio.ico'),root,1])
  assert.equal(b.status().atLogin,false)
  fs.writeFileSync(b.appEntry,Buffer.from('LC:\\Old\\web\\icons\\studio.ico','utf16le'))
  assert.equal(b.status().inApps,false,'an entry for another folder does not count')
  assert.equal(b.setInApps(false).inApps,false)
  assert.equal(fs.existsSync(b.appEntry),false)
})

test('Windows itself writes the Start menu shortcut, also for a folder with awkward characters',{skip:process.platform!=='win32'},t=>{
  const {b,root}=setup(t,'win32','Start Sentinel Studio.cmd')
  withIcons(root)
  assert.equal(b.setInApps(true).inApps,true)
  const read=require('node:child_process').spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-Command','$s=(New-Object -ComObject WScript.Shell).CreateShortcut($env:LNK);[Console]::OutputEncoding=[Text.Encoding]::UTF8;$s.TargetPath;$s.WorkingDirectory;$s.IconLocation;$s.WindowStyle'],{env:{...process.env,LNK:b.appEntry},encoding:'utf8'})
  const real=p=>fs.realpathSync.native(p).toLowerCase(),lines=read.stdout.trim().split(/\r?\n/)
  assert.equal(real(lines[0]),real(path.join(root,'Start Sentinel Studio.cmd')))
  assert.equal(real(lines[1]),real(root))
  assert.equal(real(lines[2].replace(/,0$/,'')),real(path.join(root,'web','icons','studio.ico')))
  assert.equal(lines[3],'1')
})

test('macOS: a small app in Applications opens the start script',t=>{
  const {b,root,home}=setup(t,'darwin','Start Sentinel Studio.command')
  withIcons(root)
  assert.equal(b.setInApps(true).inApps,true)
  const app=path.join(home,'Applications','Sentinel Studio.app'),start=path.join(app,'Contents','MacOS','start'),plist=path.join(app,'Contents','Info.plist')
  assert.ok(fs.readFileSync(start,'utf8').includes("/usr/bin/open '"+path.join(root,'Start Sentinel Studio.command')+"'"))
  assert.equal(fs.readFileSync(path.join(app,'Contents','Resources','studio.icns')).toString('latin1',0,4),'icns')
  if(process.platform!=='win32')assert.ok(fs.statSync(start).mode&0o100)
  if(process.platform==='darwin')assert.equal(require('node:child_process').spawnSync('/usr/bin/plutil',['-lint',plist]).status,0)
  assert.equal(b.setInApps(false).inApps,false)
  assert.equal(fs.existsSync(app),false)
})

test('Linux: a menu entry opens the start script, with the path quoted as desktop entries do',t=>{
  const {b,root,home}=setup(t,'linux','start-sentinel-studio.sh')
  withIcons(root)
  assert.equal(b.setInApps(true).inApps,true)
  assert.equal(b.appEntry,path.join(home,'.local','share','applications','sentinel-studio.desktop'))
  const text=fs.readFileSync(b.appEntry,'utf8')
  assert.equal(text.match(/^Exec=(.*)$/m)[1],'/bin/sh "'+path.join(root,'start-sentinel-studio.sh').replace(/(["`$\\])/g,'\\$1')+'"')
  assert.match(text,/^Terminal=true$/m)
  assert.equal(b.setInApps(false).inApps,false)
  const source=background({root:temp(t),platform:'linux',home:temp(t),env:{}})
  assert.throws(()=>source.setInApps(true),/downloaded Studio package/)
})
