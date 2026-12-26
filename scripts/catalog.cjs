// Builds catalog/index.json from the files in catalog/templates, catalog/tools, catalog/skills and catalog/connectors, so a contributor
// only adds a file. Each entry gets the file's name, description and SHA-256; entries for files outside those folders
// (such as ../examples/…) are kept and their hashes refreshed. Every file is checked as Studio checks it.
//   node scripts/catalog.cjs           rebuild index.json
//   node scripts/catalog.cjs --check   check only; exit 1 if a file is wrong or index.json is out of date
// A GitHub Action runs it on pull requests (--check) and after each merge (rebuild and commit).
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto')
const root=path.join(__dirname,'..'),dir=path.join(root,'catalog'),indexFile=path.join(dir,'index.json')
const createWorkflow=require('../web/runtime/engine')
const {checkTemplate}=require('../backend/templates')
const {checkConnector}=require('../backend/catalog')
const check=process.argv.includes('--check')
const old=fs.existsSync(indexFile)?JSON.parse(fs.readFileSync(indexFile,'utf8')):{studioCatalog:1,items:[]}
const byUrl=new Map(old.items.map(i=>[i.url,i]))
const problems=[],items=[],seen=new Set()
// Secrets and personal data a shared file must never carry.
const secrets=[[/sk-[A-Za-z0-9_-]{20,}/,'an API key'],[/AKIA[0-9A-Z]{16}/,'an AWS key'],[/gh[pousr]_[A-Za-z0-9]{30,}/,'a GitHub token'],[/xox[abprs]-[A-Za-z0-9-]{10,}/,'a Slack token'],
 [/AIza[0-9A-Za-z_-]{35}/,'a Google key'],[/-----BEGIN [A-Z ]*PRIVATE KEY-----/,'a private key'],[/\b\d{8,10}:[A-Za-z0-9_-]{35}\b/,'a Telegram bot token']]
const short=(v,most)=>typeof v==='string'?v.trim().replace(/\s+/g,' ').slice(0,most):''
function frontMatter(text){
 const m=/^---\r?\n([\s\S]*?)\r?\n---/.exec(text)
 return m?Object.fromEntries(m[1].split(/\r?\n/).map(l=>/^(\w+):\s*(.*)$/.exec(l)).filter(Boolean).map(x=>[x[1],x[2].replace(/^["']|["']$/g,'')])):{}
}
// What an entry says about one file, read from the file itself.
function describe(kind,file,data){
 const text=data.toString('utf8'),url=path.relative(dir,file).split(path.sep).join('/'),base=path.basename(file).replace(/\.\w+$/,'')
 if(data.includes(13))throw Error('has Windows line endings. Save it with LF line endings.')
 if(data.length>1e6)throw Error('is larger than 1 MB.')
 for(const [re,what] of secrets)if(re.test(text))throw Error('contains what looks like '+what+'. Remove it.')
 if(!/^[a-z0-9][a-z0-9-]{0,60}\.(json|md)$/.test(path.basename(file)))throw Error('needs a name of lower-case letters, numbers and -, such as my-template.json.')
 const was=byUrl.get(url)||{}
 const entry={id:was.id||'studio.'+base,kind,name:'',description:'',author:'',url}
 if(kind==='template'){
   const t=JSON.parse(text)
   checkTemplate(t)
   Object.assign(entry,{name:short(t.name,80),description:short(t.description,300),author:short(t.author,80)||'Sentinel Studio'})
   if(t.category)entry.category=short(t.category,40)
   if(t.icon)entry.icon=short(t.icon,40)
   if(t.translations)entry.translations=t.translations
 }else if(kind==='tool'){
   const c=JSON.parse(text),list=c.sentinelToolPack===1?c.tools:[c]
   if(!Array.isArray(list)||!list.length||list.length>100)throw Error('holds 1 to 100 tools.')
   const tools=list.map(t=>createWorkflow.toolManifest(t))
   Object.assign(entry,{name:short(c.name,80)||tools.map(t=>t.name).join(' and ').slice(0,80),description:short(c.description,300)||short(tools[0].summary||tools[0].description,300),author:short(c.author,80)||'Sentinel Studio'})
   if(c.category)entry.category=short(c.category,40)
 }else if(kind==='connector'){
   const c=checkConnector(JSON.parse(text))
   Object.assign(entry,{name:c.title,description:c.description,author:short(c.author,80)||'Sentinel Studio'})
   if(c.category)entry.category=c.category
 }else{
   const fm=frontMatter(text)
   if(!fm.name||!fm.description)throw Error('needs front matter with name and description, as SKILL.md files have.')
   if(text.replace(/^---[\s\S]*?\n---\r?\n?/,'').trim().length>24000)throw Error('holds more than 24,000 characters of instructions.')
   Object.assign(entry,{name:short(fm.name,80),description:short(fm.description,300),author:short(fm.author,80)||'Sentinel Studio'})
   if(fm.category)entry.category=short(fm.category,40)
 }
 if(!entry.name)throw Error('needs a name.')
 if(!entry.description)throw Error('needs a description.')
 return entry
}
for(const [kind,folder,ext] of [['template','templates','.json'],['tool','tools','.json'],['skill','skills','.md'],['connector','connectors','.json']]){
 const where=path.join(dir,folder)
 for(const name of fs.existsSync(where)?fs.readdirSync(where).filter(f=>!f.startsWith('.')).sort():[]){
   const file=path.join(where,name)
   if(!name.endsWith(ext)){problems.push('catalog/'+folder+'/'+name+': '+folder+' are '+ext+' files.');continue}
   try{
     const data=fs.readFileSync(file),entry=describe(kind,file,data)
     if(seen.has(entry.id))throw Error('has the same id as another item, '+entry.id+'.')
     seen.add(entry.id)
     items.push({...entry,sha256:crypto.createHash('sha256').update(data).digest('hex'),reviewed:true})
   }catch(e){problems.push('catalog/'+folder+'/'+name+': '+(e instanceof SyntaxError?'is not valid JSON.':e.message))}
 }
}
// Entries that point outside the catalog folders keep their text; only the hash follows the file.
for(const i of old.items.filter(i=>i.url.startsWith('../'))){
 try{
   const data=fs.readFileSync(path.join(dir,i.url))
   if(data.includes(13))throw Error('has Windows line endings.')
   items.push({...i,sha256:crypto.createHash('sha256').update(data).digest('hex')})
 }catch(e){problems.push(i.url+': '+e.message)}
}
const order=new Map(old.items.map((i,n)=>[i.id,n]))
items.sort((a,b)=>(order.get(a.id)??1e9)-(order.get(b.id)??1e9)||a.id.localeCompare(b.id))
const text=JSON.stringify({studioCatalog:1,items},null,1)+'\n'
for(const p of problems)console.log('✖ '+p)
if(problems.length)process.exit(1)
for(const i of items)console.log('✔ '+i.kind+'  '+i.name+'  ('+i.url+')')
if(check){
 if(fs.readFileSync(indexFile,'utf8')!==text){console.log('index.json is not up to date. It is rebuilt when the change is merged; locally, run node scripts/catalog.cjs.');}
 console.log(items.length+' items checked.')
}else{
 fs.writeFileSync(indexFile,text)
 console.log(items.length+' items in catalog/index.json.')
}
