// Templates people save or import: one JSON file each in the templates folder of the Studio data folder.
// The gallery's templates are in catalog/templates. Both use the format described in catalog/README.md.
const fs=require('node:fs'),path=require('node:path')

function check(t){
 if(!t||typeof t!=='object'||Array.isArray(t)||t.studioTemplate!==1||typeof t.name!=='string'||!t.name.trim()||t.name.length>80)throw Error('This is not a Studio template.')
 for(const k of ['category','icon','description','author'])if(t[k]!==undefined&&(typeof t[k]!=='string'||t[k].length>300))throw Error(t.name+': '+k+' must be short text.')
 const agent=t.agent&&typeof t.agent==='object'&&!Array.isArray(t.agent)&&typeof t.agent.instructions==='string'
 const project=t.project&&typeof t.project==='object'&&Array.isArray(t.project.nodes)&&Array.isArray(t.project.edges)
 if(!agent&&!project)throw Error(t.name+': a template needs an agent with instructions or a project.')
 if(JSON.stringify(t).length>2e6)throw Error('Templates are limited to 2 MB.')
}

function userTemplates(dataFolder){
 const dir=path.join(dataFolder,'templates')
 const fileName=name=>(String(name).toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'').slice(0,60)||'template')+'.json'
 return {
   folder:dir,
   list(){
     let files=[]
     try{files=fs.readdirSync(dir).filter(f=>/^[a-z0-9-]{1,60}\.json$/.test(f))}catch{}
     return files.map(file=>{try{const t=JSON.parse(fs.readFileSync(path.join(dir,file),'utf8'));check(t);return {...t,file}}catch{return null}}).filter(Boolean).sort((a,b)=>a.name.localeCompare(b.name))
   },
   // A template with the name of one already saved replaces it.
   save(template){
     const {file:_,...t}=template||{}
     check(t)
     fs.mkdirSync(dir,{recursive:true})
     const file=fileName(t.name)
     fs.writeFileSync(path.join(dir,file),JSON.stringify(t,null,1)+'\n')
     return file
   },
   remove(file){
     if(typeof file!=='string'||!/^[a-z0-9-]{1,60}\.json$/.test(file))throw Error('Unknown template.')
     fs.rmSync(path.join(dir,file),{force:true})
   }
 }
}

module.exports={userTemplates,checkTemplate:check}
