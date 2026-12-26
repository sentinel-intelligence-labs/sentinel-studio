// Skills from a link, for Skills → From a link in Studio. A link is one skill file (SKILL.md; GitHub file links work),
// or a list of skills: a GitHub repository or folder (every SKILL.md in it) or a JSON index ([{name, description, url}]
// or {skills:[...]}). A file comes back as a skill to add; a list comes back for the builder to pick from.
// Skills are instructions only: nothing here runs what a skill links to.
const limit=24000

function skillUrl(address){
 let url
 try{url=new URL(String(address||'').trim())}catch{throw Error('Paste a link to a SKILL.md file, a GitHub folder or a JSON list of skills.')}
 if(url.protocol!=='https:'||url.username||url.password||url.search||url.hash)throw Error('Use a public HTTPS link without credentials, parameters or fragments.')
 if(url.hostname==='github.com'&&/^\/[^/]+\/[^/]+\/blob\//.test(url.pathname)){
   url.hostname='raw.githubusercontent.com';url.pathname=url.pathname.replace('/blob/','/')
 }
 return url
}
const isList=url=>url.hostname==='github.com'&&/^\/[^/]+\/[^/]+(?:\.git)?(?:\/tree\/.+)?\/?$/.test(url.pathname)||/\.json$/i.test(url.pathname)

// o: {signal, github (token for api.github.com only), read (web page reader, for tests)}
function skillLinks(o={}){
 const read=o.read||((url,options)=>require('./web-tools').readWebPage(url,o.signal,'',options))
 // One skill file: Markdown with a name in its front matter and written instructions.
 async function readSkill(url){
   const r=await read(url.href,{limit:96000,noRedirect:true})
   const text=r.data.toString('utf8').replace(/^\uFEFF/,'').trim()
   if(r.truncated||text.length>limit+4000||text.includes('\0')||/^\s*</.test(text))throw Error('Expected a Markdown skill of up to 24,000 characters.')
   const meta=/^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]+)/.exec(text)
   const field=key=>{
     const m=new RegExp('^'+key+':[ \\t]*(.*)$','m').exec(meta?.[1]||'')
     if(!m)return ''
     // Folded or literal blocks continue on the indented lines that follow.
     if(/^[>|][+-]?$/.test(m[1].trim()))return (meta[1].slice(m.index+m[0].length).match(/^(?:\r?\n[ \t]+.*)+/)?.[0]||'').replace(/\s+/g,' ').trim()
     return m[1].trim().replace(/^['"]|['"]$/g,'')
   }
   const name=field('name'),guide=meta?.[2].trim()||''
   if(!name||!guide)throw Error('Expected SKILL.md with a name in its front matter and written instructions.')
   if(guide.length>limit)throw Error('A skill holds up to 24,000 characters.')
   return {name:name.slice(0,80),description:field('description').slice(0,300),guide,url:url.href}
 }
 async function list(url){
   if(url.hostname==='github.com'){
     const m=/^\/([\w.-]+)\/([\w.-]+?)(?:\.git)?(?:\/tree\/([^/]+)((?:\/[^/]+)*))?\/?$/.exec(url.pathname)
     if(!m)throw Error('Use a GitHub repository or folder address.')
     const [,owner,repo]=m
     // A GitHub token raises the API limit from 60 to 5,000 requests an hour. It goes only to api.github.com.
     const api=async p=>{
       try{return JSON.parse((await read('https://api.github.com/repos/'+owner+'/'+repo+p,{limit:8000000,noRedirect:true,headers:o.github?{Authorization:'Bearer '+o.github}:{}})).data.toString('utf8'))}
       catch(e){
         if(/answered (403|429)/.test(e.message))throw Error(o.github?'GitHub refused the request. Check that the GitHub token is valid.':'GitHub\'s limit of 60 requests an hour without a token is reached. Add a GitHub token in Settings → Keys & connections, or try again later.')
         throw e
       }
     }
     const branch=m[3]||(await api('')).default_branch
     const folder=decodeURIComponent((m[4]||'').replace(/^\//,''))
     const tree=await api('/git/trees/'+encodeURIComponent(branch)+'?recursive=1')
     const skills=(tree.tree||[]).filter(e=>e.type==='blob'&&/(^|\/)SKILL\.md$/i.test(e.path)&&(!folder||e.path.startsWith(folder+'/'))).slice(0,40)
       .map(e=>({url:'https://raw.githubusercontent.com/'+owner+'/'+repo+'/'+encodeURIComponent(branch)+'/'+e.path.split('/').map(encodeURIComponent).join('/'),name:e.path.split('/').at(-2)||repo,description:''}))
     // Names and descriptions come from each file's front matter; files that fail the checks are left out.
     for(let i=0;i<skills.length;i+=8)await Promise.all(skills.slice(i,i+8).map(async s=>{try{const r=await readSkill(new URL(s.url));s.name=r.name;s.description=r.description}catch{s.invalid=true}}))
     return skills.filter(s=>!s.invalid)
   }
   const r=await read(url.href,{limit:2000000,noRedirect:true})
   let data
   try{data=JSON.parse(r.data.toString('utf8'))}catch{throw Error('Expected a JSON list of skills.')}
   const items=Array.isArray(data)?data:Array.isArray(data?.skills)?data.skills:null
   if(!items)throw Error('Expected a JSON list of skills.')
   return items.slice(0,200).flatMap(i=>{
     try{
       const u=skillUrl(new URL(String(i?.url||i?.path||''),url).href)
       return [{name:String(i.name||u.pathname.split('/').at(-2)||'skill').slice(0,80),description:String(i.description||'').slice(0,300),url:u.href}]
     }catch{return []}
   })
 }
 // {skill} for a skill file, {skills} for a list of them.
 return async function open(address){
   const url=skillUrl(address)
   if(!isList(url))return {skill:await readSkill(url)}
   const skills=await list(url)
   if(!skills.length)throw Error('No skills found at this link.')
   return {skills}
 }
}

module.exports={skillLinks,skillUrl}
