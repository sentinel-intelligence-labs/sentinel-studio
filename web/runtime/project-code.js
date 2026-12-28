// The project as YAML code, for the Code view and for git. Steps are keyed by readable names; their inputs are listed
// under `from` and their tools, knowledge, memory and skills under `uses`. Settings that equal Studio's defaults and the
// canvas layout are left out, so the text shows only what matters. Editing the text updates the project, and the other
// way round. Needs js-yaml (web/vendor/js-yaml.min.js) as `jsyaml`.
function codeYaml(){
 if(typeof jsyaml!=='undefined')return jsyaml
 if(typeof require==='function')return require('../vendor/js-yaml.min.js')
 throw Error('The YAML reader is missing. Reload Studio.')
}
// Canvas-only fields: kept from the canvas, never written as code.
function codeLayoutFields(){return ['x','y','expanded','foldId','foldName']}
function codeStepTypes(){return ['input','output','agent','skill','memory','knowledge','note','decision','approval','function','tool','action']}
// Readable, unique keys for the steps; a step keeps its key while the session lasts, even when renamed.
function codeKeys(project,keys=new Map()){
 const used=new Set(),out=new Map()
 const slug=s=>String(s||'').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'').slice(0,40)
 for(const n of project.nodes){
   const kept=keys.get(n.id)
   if(kept&&!used.has(kept)){out.set(n.id,kept);used.add(kept)}
 }
 for(const n of project.nodes){
   if(out.has(n.id))continue
   const root=(s=>/^[a-z]/.test(s)?s:'step-'+s)(slug(n.name)||n.type)
   let key=root
   for(let k=2;used.has(key);k++)key=root+'-'+k
   out.set(n.id,key);used.add(key)
 }
 return out
}
function codeSame(a,b){return JSON.stringify(a)===JSON.stringify(b)}
// defaults(type) returns the settings a new step of that type starts with, including its default name.
function projectToCode(project,{defaults=()=>({}),keys}={}){
 const ids=codeKeys(project,keys),resource=['tool','knowledge','memory','skill']
 const byId=new Map(project.nodes.map(n=>[n.id,n]))
 const steps={}
 for(const n of project.nodes){
   const base=defaults(n.type)||{},step={type:n.type}
   if(n.name!==undefined&&n.name!==base.name)step.name=n.name
   for(const [k,v] of Object.entries(n)){
     if(['id','type','name',...codeLayoutFields()].includes(k)||v===undefined||codeSame(v,base[k]))continue
     if(k==='bindings'&&Array.isArray(v))step[k]=v.map(b=>({...b,from:ids.get(b.from)??b.from}))
     else if(k==='rules'&&Array.isArray(v))step[k]=v.map(r=>({...r,target:ids.get(r.target)??r.target}))
     // Settings Studio keeps as text but that hold a number, such as limit: 12000, are written without quotes.
     else step[k]=typeof base[k]==='string'&&typeof v==='string'&&/^-?\d{1,15}(\.\d+)?$/.test(v)&&String(Number(v))===v?Number(v):v
   }
   const into=project.edges.filter(([,b])=>b===n.id).map(([a])=>byId.get(a)).filter(Boolean)
   const uses=into.filter(m=>resource.includes(m.type)).map(m=>ids.get(m.id))
   const from=into.filter(m=>!resource.includes(m.type)).map(m=>ids.get(m.id))
   if(uses.length)step.uses=uses
   if(from.length)step.from=from
   steps[ids.get(n.id)]=step
 }
 const top={}
 for(const [k,v] of Object.entries(project))if(!['id','nodes','edges'].includes(k)&&v!==undefined)top[k]=v
 // Short lists of steps read best on one line: from: [question, plan].
 const yaml=codeYaml().dump({...top,steps},{lineWidth:-1,noRefs:true,quotingType:'"'})
   .replace(/^( +)(from|uses):\n((?:\1  - [a-z][\w-]*\n)+)/gm,(s,pad,k,items)=>pad+k+': ['+items.trim().split('\n').map(l=>l.trim().slice(2)).join(', ')+']\n')
 const text='# Sentinel Studio workflow. Edit the steps here or on the canvas: each updates the other.\n'+
   '# A step lists its inputs under from, and its tools, knowledge, memory and skills under uses.\n'+
   yaml
 return {text,keys:ids}
}
// The line of the first match of a pattern, for error messages.
function codeLine(text,pattern){
 const i=String(text).split('\n').findIndex(l=>pattern.test(l))
 return i<0?undefined:i+1
}
function codeError(message,line){
 const e=Error((line?'Line '+line+': ':'')+message)
 e.line=line
 return e
}
// Reads the code back into a project. previous is the open project, whose ids and canvas layout are kept.
function codeToProject(text,previous,{defaults=()=>({}),keys=new Map(),newId=()=>crypto.randomUUID()}={}){
 let doc
 try{doc=codeYaml().load(text)}catch(e){throw codeError(String(e.reason||e.message).replace(/^./,c=>c.toUpperCase())+'.',e.mark?e.mark.line+1:undefined)}
 if(!doc||typeof doc!=='object'||Array.isArray(doc))throw codeError('Write the workflow as name: and steps:.')
 const {steps,...top}=doc
 if(!steps||typeof steps!=='object'||Array.isArray(steps))throw codeError('Add steps: with at least one step.',codeLine(text,/^steps\s*:/))
 const where=key=>codeLine(text,new RegExp('^\\s+'+key.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'\\s*:'))
 const before=new Map((previous?.nodes||[]).map(n=>[n.id,n]))
 const byKey=new Map([...keys].map(([id,key])=>[key,id]))
 const ids=new Map()
 for(const key of Object.keys(steps)){
   if(!/^[a-z][a-z0-9-]{0,59}$/i.test(key))throw codeError('Name steps with letters, digits and dashes, starting with a letter, such as write-report.',where(key))
   const known=byKey.get(key)
   ids.set(key,known&&before.has(known)?known:newId())
 }
 const ref=(key,owner,told)=>{
   const list=key==null?[]:Array.isArray(key)?key:[key]
   return list.map(k=>{
     if(!ids.has(String(k)))throw codeError(told(k),where(owner))
     return ids.get(String(k))
   })
 }
 const nodes=[],edges=[]
 for(const [key,step] of Object.entries(steps)){
   if(!step||typeof step!=='object'||Array.isArray(step))throw codeError(key+' needs settings, starting with type:.',where(key))
   const {type,from,uses,...fields}=step
   if(!codeStepTypes().includes(type))throw codeError(key+' has type “'+(type??'')+'”. Use one of: '+codeStepTypes().join(', ')+'.',where(key))
   const id=ids.get(key),old=before.get(id)
   const base=defaults(type)||{},node={id,type,...structuredClone(base),...fields}
   for(const k of Object.keys(fields))if(typeof base[k]==='string'&&['number','boolean'].includes(typeof node[k]))node[k]=String(node[k])
   for(const k of codeLayoutFields())if(old&&old.type===type&&old[k]!==undefined)node[k]=old[k]
   if(Array.isArray(node.bindings))node.bindings=node.bindings.map(b=>({...b,from:ref(b?.from,key,k=>key+' reads from “'+k+'”, which is not a step.')[0]}))
   if(Array.isArray(node.rules))node.rules=node.rules.map(r=>({...r,target:r?.target==null?r?.target:ref(r.target,key,k=>key+' routes to “'+k+'”, which is not a step.')[0]}))
   nodes.push(node)
   for(const [list,told] of [[uses,k=>key+' uses “'+k+'”, which is not a step.'],[from,k=>key+' takes input from “'+k+'”, which is not a step.']])for(const source of ref(list,key,told)){
     if(source===id)throw codeError(key+' cannot take input from itself.',where(key))
     if(!edges.some(([a,b])=>a===source&&b===id))edges.push([source,id])
   }
 }
 const project={...(previous?.id?{id:previous.id}:{}),...top,nodes,edges}
 if(typeof project.name!=='string'||!project.name.trim())throw codeError('Give the workflow a name: line.',1)
 return {project,keys:new Map([...ids].map(([key,id])=>[id,key]))}
}
if(typeof module!=='undefined')module.exports={projectToCode,codeToProject,codeKeys}
