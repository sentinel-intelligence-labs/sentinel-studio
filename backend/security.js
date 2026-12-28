// The Studio server's own guards: who may talk to it and which files it serves. The rules shared with the
// browser and deployed agents (addresses, approved hosts, private networks, approvals) are in
// web/runtime/security.js, exported here too so server code has one place to require.
const fs=require('node:fs'),path=require('node:path')
const shared=require('../web/runtime/security').studioSecurity()

// The desktop editor answers only requests addressed to this computer. A web page on another site cannot
// reach it through DNS tricks that point a public name at 127.0.0.1.
const localOnly=(req,port)=>['localhost:'+port,'127.0.0.1:'+port].includes(req.headers.host)

// Requests that change or spend something come from Studio's own page, as JSON. A form or script on another
// website cannot send those, so it cannot use your keys, workspace or tools.
const sameOrigin=(req,origin)=>req.method==='POST'&&req.headers.origin===origin&&req.headers['content-type']==='application/json'

// Requests for a script, picture or data that a page on another website makes. /session.js carries the person's projects,
// and any website may load a script from this computer, so these are refused; following a link to Studio still works.
// sameOriginOnly says the same to browsers that do not send Sec-Fetch-Site.
const fromAnotherSite=req=>['cross-site','same-site'].includes(req.headers['sec-fetch-site'])&&req.headers['sec-fetch-mode']!=='navigate'
const sameOriginOnly=['Cross-Origin-Resource-Policy','same-origin']

// Studio's pages, scripts and styles: any file in web/ with one of these types, so a new module needs no
// change here. Names are checked before the file system sees them, so ../ and encoded paths cannot leave web/.
const webTypes={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.json':'application/json'}
function webFile(root,url){
 const name=url==='/'?'index.html':url.slice(1)
 // Studio's pages and scripts, and the built-in templates.
 if(!/^(?:[\w-]+\/)*[\w-]+(?:\.[\w-]+)*\.(?:html|m?js|css)$/.test(name))return null
 const file=path.join(root,name)
 return fs.statSync(file,{throwIfNoEntry:false})?.isFile()?[file,webTypes[path.extname(name)]]:null
}

// Headers for Studio's own files. The page may call model services over https and servers on this computer,
// and no other site may frame it.
const pagePolicy="default-src 'self'; connect-src 'self' https: http://127.0.0.1:* http://localhost:*; style-src 'self' 'unsafe-inline'; img-src 'self' data:; media-src 'self' blob:; frame-ancestors 'none'; object-src 'none'"

module.exports={...shared,localOnly,sameOrigin,fromAnotherSite,sameOriginOnly,webFile,webTypes,pagePolicy}
