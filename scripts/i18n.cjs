// Interface languages in web/i18n. en.json lists every English text; each other file translates them.
//   node scripts/i18n.cjs                 check every language file (also run by the tests)
//   node scripts/i18n.cjs new fr Français start a language from en.json, with every translation empty
//   node scripts/i18n.cjs update          add new English texts to every language and drop ones Studio no longer shows
// An empty translation shows the English text. Keep each {} part: "Close {} tab" → "Fermer l’onglet {}".
// Use {1}, {2} to put the parts in another order.
const fs=require('node:fs'),path=require('node:path')
const dir=path.join(__dirname,'..','web','i18n'),sections=['chat','studio','answers'],pages=['chat','studio']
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
// ---- texts in the code that en.json lacks ----
const root=path.join(__dirname,'..')
// Read in a terminal or a server's log rather than on a page.
const unseen=new Set(['web/runtime/i18n.js','backend/config.js','backend/open-windows.js'])
const terminal=/^Before you finish, check your work|\(open \{\}|this link works once|OpenSSH|\.ppk|passphrase|Release keys|key file (holds|is damaged)|^POSIX path/
// Errors in these files go back to the agent, which acts on them. Add one to en.json only when a person can do something
// about it, such as installing a browser.
const forAgent=/^web\/runtime\/(autonomy|browser|computer|shell|workspace)\.js$/
// Example content rather than Studio's own words, by the name before it: a template's instructions, sample or answer.
const example=/^(instructions|sample|input|expected|value|topics|workers|cases|table|query|writer|afterTools|role|name|label|report|Dockerfile|Wikipedia|Search notes|description|Authorization|User-Agent|about|win32|darwin|content|documents|Content-Type|response_type)[:(]$|^\.(instructions|sample|autonomousInstructions|autonomousSample|writer|writerInstructions|value|name|table|schema|setup|answer|services|reviewScope|reviewGuides|specs|download|style|code|backgroundSize|backgroundPosition|about|user)=$|^(setData|File|uniqueProjectName|open|fetch|stringify|download|includes|log|join|update|act|fetchFile|packageFolder|hideSecrets|sameSecret|error)\($/
// Names, addresses, file names and code are the same in every language.
const names=/^(Google Drive|SQL Server( \(T-SQL\))?|Flowise|OpenAI Agent Builder|Hugging Face|Sentinel Studio|YAML|Bash|Python|Slack|Microsoft Teams|Anthropic|Gemini|Google|Notion|GitHub|Crossref|\{\} OCR data|OpenAI · Sora|Gemini · Veo|HF · \{\}|OpenAlex \/ Crossref|Wikipedia \/ Google News|Whisper (small|base)|Z-Image Turbo|gpt-image-2|X-API-Key|Google Chrome|Microsoft Edge|Brave Browser|Start Sentinel Studio\.\w+|LOCAL_EMBED_URL and LOCAL_RERANK_URL|git (status|push)|USD \{\}|\{\} (GB|MB|ms))$/
const code=t=>names.test(t)||/=>|\bvar \w+=|<\/\w+>|[\w)*]\{[a-z-]+:|^[\w.]+==\d|^\S+\.\S+ \S+\.\S+$/.test(t)||!/[a-z]{2}/.test(t)||/^\S*[\/\\_=@{:.][^\s.?…]+\S*$/.test(t)||/^(npx|SELECT|INSERT|postgres:) ?/.test(t)
// Outside the interface's own files, what these say reaches a page.
const spoken=/^(toast|Error|oops|studioError|codeError|checkAddress|importParse|feature|activity|progress)\($|^(error|what|stopped|failed|phase|summary|notice)[:]$|^\.(phase|notice|limits|error|layers|review|clarification)=$/
// The same for one file: the answers and steps Studio writes itself, import notes and the lines of a comparison.
const also={
 'web/runtime/engine.js':/^(change|fail|every)\($|^(answer|result|method|people):$|^\.(answer|operations|stats|fallback|takeaway|noPassages)=$/,
 'web/runtime/web-tools.js':/^(answer|kind|[A-Z][a-z]+ message):$/,
 'web/runtime/autonomy.js':/^text:$|^\.answer=$/,
 'web/runtime/database.js':/^answer:$|^\.answer=$/,
 'web/runtime/connectors.js':/^(name|description):$|^(str|test|every|need)\($/,
 'web/runtime/providers.js':/^\.repeatMessage=$/,
 'web/runtime/triggers.js':/^\.name=$/,
 'web/runtime/project-code.js':/^(ref\(|test)$/,
 'web/runtime/importers.js':/^(push|say)\($/,
 'web/runtime/agent-server.js':/^(say|fail|words)\($|^(text|[a-z]+_[a-z_]+):$|^\.(text|reason|said)=$|^$/,
 'web/runtime/channels.js':/^(say|channelWords)\($|^(title|user):$|^\.label=$/,
 'web/tools.js':/^description:$/,
 'backend/container-access.js':/^say\($/,
 'backend/releases.js':/^\.status=$/
}
// The chat page and chat apps carry only the chat section: their own words, and what a run reports to them.
const chatFiles=/^web\/runtime\/(chat-page|channels|agent-server|engine|web-tools|providers|triggers|attachments|autonomy|browser|computer|shell|workspace)\.js$/
const reported=/^(error:|activity\(|progress\(|\.(notice|limits|clarification|review)=)$/
// Names and roles of the blocks in Studio's ready-made projects, and their labels.
const ready=/^(name|role|label|report):$/,readyFiles=/^web\/(workspace|enterprise|home)\.js$/
// A built-in tool's own question. The other lines of its results are in the "answers" section, which the tests check
// with real answers.
const asks=/^(ask|clarify)\($|^answer:$/
// Example questions stay in English: the tools and notes they are written for read English.
const examples=/^(What is the weather in Bristol today|How do solar panels work|How do I build an agent)\?$/
function sources(){
 return ['web','web/runtime','web/runtime/tools','backend'].flatMap(d=>fs.readdirSync(path.join(root,d)).filter(f=>f.endsWith('.js')).map(f=>d+'/'+f)).concat('server.js','web/index.html','catalog').filter(f=>!unseen.has(f))
}
function catalogTexts(){
 const folder=path.join(root,'catalog'),json=f=>JSON.parse(fs.readFileSync(path.join(folder,f),'utf8')),texts=new Map()
 const add=(where,...list)=>{for(const t of list)if(typeof t==='string'&&/[a-z]{2}/.test(t)&&!texts.has(t))texts.set(t,'catalog/'+where)}
 for(const i of json('index.json').items){
   add(i.url||'index.json',i.description,i.category,i.kind==='connector'?'':i.name) // A connector is named after its service.
   if(i.kind==='tool')for(const t of json(i.url).tools||[])add(i.url,t.name,t.description,t.summary,...Object.values(t.inputs?.properties||{}).map(p=>p.description))
 }
 return texts
}
// [{text, where, section}] for each text that is not in en.json, whole or sentence by sentence.
function missing(files=sources()){
 const {scan,scanHtml,ELEMENT}=require('./i18n-scan.cjs'),english=read('en.json')
 // says(text): a key has these words. A key's {} stands for a changing part, never for more words of the text, so
 // "Attach {}" does not cover "Attach {}, 25 MB in all".
 const marked=list=>{
   const keys=new Set(list.flatMap(s=>Object.keys(english[s])).map(k=>k.replace(/\{\d+\}/g,'{}')))
   const patterns=[...keys].filter(k=>k.includes('{}')).map(k=>new RegExp('^'+k.split('{}').map(p=>p.replace(/[.*+?^$()|[\]\\{}]/g,'\\$&')).join('(.+?)')+'$','s'))
   const says=t=>keys.has(t)||patterns.some(p=>{const m=t.match(p);return m&&m.slice(1).every(x=>keys.has(x)||!/[A-Za-z]{2}/.test(x.replaceAll('{}','')))})
   return {says,entry:t=>keys.has(t)||null}
 }
 const studio=marked(pages),chat=marked(['chat']),answers=marked(['chat','answers']),found=new Map()
 for(const file of files.filter(f=>f!=='catalog')){
   const page=/^web\/[^/]+$|chat-page|^backend|^server/.test(file)
   let known=studio
   const covered=t=>known.says(t)||t.split(' · ').every(p=>!/[A-Za-z]{2}/.test(p.replaceAll('{}',''))||code(p)||known.says(p)||p.split(/(?<=[.!?…])\s+(?=[A-Z])/).every(s=>known.says(s)||!/[A-Za-z]{2}/.test(s)))
   const source=fs.readFileSync(path.join(root,file),'utf8')
   for(const x of (file.endsWith('.html')?scanHtml:scan)(source)){
     const whole=x.text.replaceAll(ELEMENT,'{}').replace(/^\{\}(?=[A-Z])/,'').replace(/^· /,'')
     const asked=file.startsWith('web/runtime/tools/')&&/^(ask|clarify)\($/.test(x.context)&&whole.includes('{}'),tool=file.startsWith('web/runtime/tools/')&&asks.test(x.context)&&!whole.includes('{}'),own=asked||tool||also[file]?.test(x.context)||readyFiles.test(file)&&ready.test(x.context)&&/^[A-Z][a-z]/.test(whole)
     known=asked||tool?answers:/chat-page/.test(file)||chatFiles.test(file)&&(reported.test(x.context)||own&&!/^(change|fail)\($/.test(x.context))?chat:studio
     if(forAgent.test(file)&&x.context==='Error('||terminal.test(whole)||examples.test(whole)||/## |^Tool error|^(Agent|Knowledge) \{?.*: \{\}|^These tools are now|^No other tool/.test(whole)||example.test(x.context)&&!x.html&&!own||!x.html&&!page&&!spoken.test(x.context)&&!own||code(whole))continue
     // Words, not code: a sentence, a label with a capital, or anything a page's HTML says.
     if(!x.html&&!/^[A-Z{“·].*[ …?.]/.test(whole)&&!(/^[A-Z][a-z]+$/.test(whole)&&/^(phase:|status:|result:|\.(phase|status|review)=)$/.test(x.context)||own&&/^[A-Z]/.test(whole)&&(/_[a-z]+:$/.test(x.context)||readyFiles.test(file))))continue
     if(known.entry(whole)!=null||known.entry(whole.replace(/^\{\} /,''))!=null||x.text.split(ELEMENT).every(t=>covered(t.trim())))continue
     for(const t of x.text.includes(ELEMENT)?[whole]:whole.split(/(?<=[.!?…])\s+(?=[A-Z])/).flatMap(s=>s.split(' · ')))if((x.text.includes(ELEMENT)||!covered(t))&&!found.has(t))found.set(t,{where:file+':'+x.line+' '+x.context,section:known===answers?'answers':known===chat?'chat':'studio'})
   }
 }
 // The library: each item's name, description and category, and what a tool file says about its tools and inputs.
 if(files.includes('catalog'))for(const [text,at] of catalogTexts())if(marked(pages).entry(text)==null)found.set(text,{where:at,section:'studio'})
 return [...found].map(([text,at])=>({text,...at}))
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
module.exports={check,create,update,missing}
