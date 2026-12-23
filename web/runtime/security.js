// Studio's security rules in one place. They run in the browser, on the Studio server and in deployed agents,
// so this file follows the same rules as the tool modules: global scope, no imports at load time, and
// deploy.js copies the function into each agent's runtime.cjs.
// Change a rule here and every runtime uses it. tests/security.test.js describes what each rule must refuse.
function studioSecurity(){
 const loopbackHosts=['127.0.0.1','localhost','[::1]']
 // Plain http is allowed only to this computer, so tokens and messages never cross a network unencrypted.
 const isLoopback=url=>loopbackHosts.includes(url.hostname)
 // An address Studio may send to: https, or http on this computer, and no user name or password in it.
 function checkAddress(address,message){
   let url
   try{url=address instanceof URL?address:new URL(String(address))}catch{throw Error(message)}
   if(url.username||url.password||!(url.protocol==='https:'||url.protocol==='http:'&&isLoopback(url)))throw Error(message)
   return url
 }
 // Approved API hosts are exact names or *.example.com. They come from server settings, never from a project.
 const hostPattern=/^(\*\.)?[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$|^(localhost|127\.0\.0\.1)$/
 const hostList=text=>String(text||'').split(',').map(h=>h.trim().toLowerCase()).filter(Boolean)
 const hostApproved=(host,hosts)=>{host=String(host).toLowerCase();return hosts.some(h=>h===host||h.startsWith('*.')&&host.endsWith(h.slice(1)))}
 // Addresses on this computer or a private network. The page reader refuses them when it connects, also after
 // redirects, so a web page or a prompt cannot make an agent reach a router or an internal service.
 function privateAddress(ip){
   if(/^\d+\.\d+\.\d+\.\d+$/.test(ip)){
     const [a,b]=ip.split('.').map(Number)
     return a===0||a===10||a===127||a>=224||a===169&&b===254||a===172&&b>=16&&b<=31||a===192&&b===168||a===100&&b>=64&&b<=127||a===192&&b===0||a===198&&(b===18||b===19)
   }
   const v=String(ip).toLowerCase()
   const mapped=v.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/),hex=v.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/)
   if(mapped)return privateAddress(mapped[1])
   if(hex){const a=parseInt(hex[1],16),b=parseInt(hex[2],16);return privateAddress([a>>8,a&255,b>>8,b&255].join('.'))}
   return v==='::'||v==='::1'||/^(?:f[cd]|fe[89ab]|ff)/.test(v)||v.startsWith('64:ff9b:')||v.startsWith('2001:db8')
 }
 const internalName=host=>/^(?:localhost|.*\.local|.*\.internal|.*\.localhost)$/i.test(host)
 // Compares secrets in constant time, so the time an answer takes says nothing about the secret. Node only.
 function sameSecret(given,expected){
   const crypto=require('node:crypto'),digest=s=>crypto.createHash('sha256').update(String(s)).digest()
   return !!expected&&crypto.timingSafeEqual(digest(given||''),digest(expected))
 }
 // Tools that change data run only after a person has seen what they send: a Human approval step before the
 // agent, and fixed tool selection, so a model cannot pick them on its own. Returns the reason, or ''.
 function approvalNeeded(tool){
   if(tool.value==='Plugin'&&tool.plugin?.effects==='write')return 'can change data'
   if(tool.value==='HTTP API'&&tool.method==='POST')return 'uses POST'
   return ''
 }
 // Tools that need fixed selection. Agents with these never switch to Automatic tool use.
 const fixedSelection=tool=>!!approvalNeeded(tool)||tool.value==='Case check'
 return {loopbackHosts,isLoopback,checkAddress,hostPattern,hostList,hostApproved,privateAddress,internalName,sameSecret,approvalNeeded,fixedSelection}
}
// The rules from anywhere: the global function in the browser and in a deployed agent, this file in Node.
function securityRules(){return (typeof studioSecurity==='function'?studioSecurity:require('./security').studioSecurity)()}
if(typeof module!=='undefined')module.exports={studioSecurity,securityRules}
