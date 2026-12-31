// Studio's settings, in one place. Each value comes from the first of: its environment variable,
// studio.config.json beside server.js (see studio.config.example.json), or the default below.
// Paths in studio.config.json may be relative to the folder that holds it.
const fs=require('node:fs')
const path=require('node:path')
const home=path.join(__dirname,'..')
const os=require('node:os')
// The per-user folder for Studio's data on each system. A studio-data folder beside an existing install keeps being used.
function userData(){
 if(process.platform==='win32'&&process.env.LOCALAPPDATA)return path.join(process.env.LOCALAPPDATA,'Sentinel Studio')
 const legacy=path.join(home,'studio-data')
 if(fs.existsSync(legacy))return legacy
 if(process.platform==='darwin')return path.join(os.homedir(),'Library','Application Support','Sentinel Studio')
 if(process.platform==='linux')return path.join(process.env.XDG_DATA_HOME||path.join(os.homedir(),'.local','share'),'sentinel-studio')
 return legacy
}
// Downloaded models and runtimes stay with Studio's data, so a new copy of Studio in another folder finds them.
// A .studio-local folder beside an existing install keeps being used.
function localDefault(s,at=home){
 const beside=path.join(at,'.studio-local')
 return fs.existsSync(beside)?beside:path.join(s.dataFolder,'local')
}
const settings={
 port:{env:'PORT',type:'port',default:4180,about:'Port of the Studio editor on 127.0.0.1.'},
 sharePort:{env:'SHARE_PORT',type:'port',default:s=>s.port+1,about:'Port that shares local agents with your network, when you turn sharing on.'},
 dataFolder:{env:'STUDIO_DATA',type:'path',about:'Projects, remembered keys and local deployments.',
   default:userData},
 localFolder:{env:'STUDIO_LOCAL_FOLDER',type:'path',default:localDefault,about:'On-device models, their runtime and saved setups.'},
 localIdleMinutes:{env:'STUDIO_LOCAL_IDLE_MINUTES',type:'number',min:1,max:1440,default:10,about:'Minutes before an unused on-device model leaves memory.'},
 localAnswerSeconds:{env:'STUDIO_LOCAL_ANSWER_SECONDS',type:'number',min:10,max:7200,default:600,about:'Longest time for one on-device answer.'},
 cloudAnswerSeconds:{env:'STUDIO_CLOUD_ANSWER_SECONDS',type:'number',min:10,max:3600,default:120,about:'Longest time for one answer from a model provider.'},
 window:{env:'STUDIO_WINDOW',type:'choice',choices:['app','browser'],default:'app',about:'app opens Studio in a window of its own (Chrome, Edge, Brave or Chromium); browser opens a tab in the default browser.'},
 shellVariables:{env:'SHELL_VARIABLES',type:'names',default:'',about:'Extra environment variables that agents\' commands may see, separated by commas. Keys and other secrets stay out unless named here.'},
 updates:{env:'STUDIO_UPDATES',type:'choice',choices:['auto','notify','off'],default:'auto',about:'auto downloads signed updates and asks to restart; notify only says a new version is out; off never checks.'},
 updateSource:{env:'STUDIO_UPDATE_URL',type:'url',default:'',about:'Folder that serves release.json and the packages, for a company mirror. Empty means Sentinel\'s GitHub releases.'}
}
function load(file=process.env.STUDIO_CONFIG||path.join(home,'studio.config.json')){
 let saved={}
 if(fs.existsSync(file)){
   try{saved=JSON.parse(fs.readFileSync(file,'utf8'))}
   catch(e){throw Error('Fix '+file+': '+e.message)}
   const unknown=Object.keys(saved).filter(k=>!k.startsWith('$')&&!settings[k])
   if(unknown.length)throw Error('Unknown setting in '+file+': '+unknown.join(', ')+'. Known: '+Object.keys(settings).join(', ')+'.')
 }
 const out={}
 for(const [key,s] of Object.entries(settings)){
   const fromEnv=process.env[s.env]
   let value=fromEnv!==undefined&&fromEnv!==''?fromEnv:saved[key]
   const where=fromEnv?s.env:'"'+key+'" in '+file
   if(value===undefined||value===''){out[key]=typeof s.default==='function'?s.default(out):s.default;continue}
   if(s.type==='choice'){
     if(!s.choices.includes(value))throw Error(where+' must be one of '+s.choices.join(', ')+'.')
   }else if(s.type==='url'){
     if(typeof value!=='string'||!/^https:\/\/[^\s]+\/$/.test(value))throw Error(where+' must be an https:// address ending in /.')
   }else if(s.type==='names'){
     if(typeof value!=='string'||!/^\s*\w+(\s*,\s*\w+)*\s*$/.test(value))throw Error(where+' must be variable names separated by commas.')
   }else if(s.type==='path'){
     if(typeof value!=='string')throw Error(where+' must be a folder path.')
     value=path.resolve(fromEnv?process.cwd():path.dirname(file),value)
   }else{
     value=Number(value)
     const [min,max]=s.type==='port'?[0,65535]:[s.min,s.max]
     if(!Number.isInteger(value)||value<min||value>max)throw Error(where+' must be a whole number from '+min+' to '+max+'.')
   }
   out[key]=value
 }
 return out
}
module.exports={localDefault,load,settings,config:load()}
