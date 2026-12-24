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
  const b=background({root,platform,home,env:{APPDATA:path.join(home,'AppData','Roaming')},spawn:(cmd,args,options)=>{spawned.push({cmd,args,options});return {unref(){}}},exit:code=>exits.push(code),...extra})
  return {b,root,home,spawned,exits}
}

test('Windows: a Startup-folder shortcut runs Studio’s node.exe, which starts Studio hidden, and turns off again',t=>{
  const made=[]
  const {b,root,home}=setup(t,'win32','Start Sentinel Studio.cmd',{shortcut:s=>{made.push(s);fs.writeFileSync(s.file,Buffer.concat([Buffer.from('L'),Buffer.from(s.target+' '+s.args,'utf16le')]))}})
  assert.deepEqual(b.status(),{packaged:true,atLogin:false,elsewhere:false,background:false,platform:'win32'})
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

test('the Windows starter starts Studio hidden through its start script',t=>{
  const {b,root,spawned,exits}=setup(t,'win32','Start Sentinel Studio.cmd')
  b.startHidden()
  assert.equal(spawned.length,1)
  assert.deepEqual(spawned[0].args,['/d','/s','/c','""'+path.join(root,'Start Sentinel Studio.cmd')+'""'])
  assert.deepEqual([spawned[0].options.windowsHide,spawned[0].options.env.STUDIO_BACKGROUND,spawned[0].options.env.STUDIO_TAKE_OVER],[true,'1',undefined])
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
  assert.throws(()=>source.moveNow(),/downloaded Studio package/)
})

test('moving to the background starts a hidden copy that takes over the port, then this one stops',async t=>{
  const {b,root,spawned,exits}=setup(t,'win32','Start Sentinel Studio.cmd')
  b.moveNow()
  assert.equal(spawned.length,1)
  const {cmd,args,options}=spawned[0]
  assert.equal(cmd,'cmd.exe')
  assert.deepEqual(args,['/d','/s','/c','""'+path.join(root,'Start Sentinel Studio.cmd')+'""'])
  assert.deepEqual([options.detached,options.windowsHide,options.windowsVerbatimArguments,options.stdio],[true,true,true,'ignore'])
  assert.deepEqual([options.env.STUDIO_BACKGROUND,options.env.STUDIO_NO_OPEN,options.env.STUDIO_TAKE_OVER],['1','1','1'])
  await new Promise(r=>setTimeout(r,500))
  assert.deepEqual(exits,[0])
  const running=background({root,platform:'win32',home:temp(t),env:{STUDIO_BACKGROUND:'1'}})
  assert.equal(running.status().background,true)
  assert.throws(()=>running.moveNow(),/already running in the background/)
})

test('quit stops Studio',async t=>{
  const {b,exits}=setup(t,'darwin','Start Sentinel Studio.command')
  assert.deepEqual(b.quit(),{quitting:true})
  await new Promise(r=>setTimeout(r,400))
  assert.deepEqual(exits,[0])
})
