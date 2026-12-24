// Interface languages in web/i18n. en.json lists every English text; each other file translates them.
//   node scripts/i18n.cjs                 check every language file (also run by the tests)
//   node scripts/i18n.cjs new fr Français start a language from en.json, with every translation empty
//   node scripts/i18n.cjs update          add new English texts to every language and drop ones Studio no longer shows
// An empty translation shows the English text. Keep each {} part: "Close {} tab" → "Fermer l’onglet {}".
// Use {1}, {2} to put the parts in another order.
const fs=require('node:fs'),path=require('node:path')
const dir=path.join(__dirname,'..','web','i18n'),sections=['chat','studio']
const read=name=>JSON.parse(fs.readFileSync(path.join(dir,name),'utf8'))
const write=(name,data)=>fs.writeFileSync(path.join(dir,name),JSON.stringify(data,null,1)+'\n')
const holes=s=>(String(s).match(/\{\d*\}/g)||[]).length

function check(){
 const english=read('en.json'),problems=[],report=[]
 for(const name of fs.readdirSync(dir).filter(f=>f.endsWith('.json')&&f!=='en.json').sort()){
   if(!/^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})?\.json$/.test(name)){problems.push(name+': name the file with a language code, such as fr.json or pt-BR.json');continue}
   let pack
   try{pack=read(name)}catch(e){problems.push(name+': '+e.message);continue}
   if(typeof pack.language!=='string'||!pack.language.trim())problems.push(name+': set "language" to the language’s own name, such as "Français"')
   let done=0,total=0,stale=0
   for(const s of sections){
     const want=english[s]||{},have=pack[s]||{}
     for(const key of Object.keys(want)){
       total++
       const value=have[key]
       if(value!=null&&typeof value!=='string'){problems.push(name+' '+s+': "'+key+'" must be text');continue}
       if(!value)continue
       done++
       if(holes(value)!==holes(key))problems.push(name+' '+s+': "'+key+'" has '+holes(key)+' {} parts but "'+value+'" has '+holes(value))
     }
     stale+=Object.keys(have).filter(k=>!Object.hasOwn(want,k)).length
   }
   report.push(name+' ('+pack.language+'): '+done+' of '+total+' translated'+(stale?', '+stale+' no longer used (run update)':''))
 }
 return {problems,report}
}
function create(code,language){
 if(!/^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})?$/.test(code||''))throw Error('Give a language code, such as fr or pt-BR.')
 if(!language)throw Error('Give the language’s own name, such as Français.')
 if(fs.existsSync(path.join(dir,code+'.json')))throw Error(code+'.json already exists.')
 const english=read('en.json'),pack={language}
 for(const s of sections)pack[s]=Object.fromEntries(Object.keys(english[s]||{}).map(k=>[k,'']))
 write(code+'.json',pack)
 return code+'.json'
}
function update(){
 const english=read('en.json'),changed=[]
 for(const name of fs.readdirSync(dir).filter(f=>f.endsWith('.json')&&f!=='en.json')){
   const pack=read(name),next={language:pack.language}
   for(const s of sections)next[s]=Object.fromEntries(Object.keys(english[s]||{}).map(k=>[k,typeof pack[s]?.[k]==='string'?pack[s][k]:'']))
   if(JSON.stringify(next)!==JSON.stringify(pack)){write(name,next);changed.push(name)}
 }
 return changed
}
if(require.main===module){
 const [command,...rest]=process.argv.slice(2)
 try{
   if(command==='new')console.log('Created web/i18n/'+create(rest[0],rest.slice(1).join(' '))+'. Translate each empty text, then run node scripts/i18n.cjs.')
   else if(command==='update'){const changed=update();console.log(changed.length?'Updated '+changed.join(', ')+'.':'Every language file matches en.json.')}
   else if(!command||command==='check'){
     const {problems,report}=check()
     report.forEach(l=>console.log(l))
     problems.forEach(p=>console.error('Problem: '+p))
     if(problems.length)process.exitCode=1
   }else throw Error('Use check, new <code> <name> or update.')
 }catch(e){console.error(e.message);process.exitCode=1}
}
module.exports={check,create,update}
