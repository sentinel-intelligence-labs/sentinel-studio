// Who may open Studio when it runs in a container, where it listens on every interface. A browser signs in once with
// a link and then keeps a cookie. Without STUDIO_ACCESS_TOKEN the link is printed at start and works once, so a log
// read later opens nothing. A token the person chose works every time and is never printed.
const crypto=require('node:crypto')
function containerAccess(own=''){
 if(own&&own.length<24)throw Error('STUDIO_ACCESS_TOKEN must be at least 24 characters.')
 let code=own||crypto.randomBytes(24).toString('base64url')
 // The cookie is not the token. With a chosen token it stays valid after a restart.
 const session=crypto.createHmac('sha256',own||crypto.randomBytes(32)).update('studio browser session').digest('base64url')
 const same=(a,b)=>{const x=Buffer.from(String(a||'')),y=Buffer.from(b);return y.length>0&&x.length===y.length&&crypto.timingSafeEqual(x,y)}
 // 30 days, counted again from each visit to the start page.
 const cookie='studio_access='+session+'; HttpOnly; SameSite=Strict; Path=/; Max-Age=2592000'
 const start=res=>{
   res.writeHead(200,{'Set-Cookie':cookie,'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Referrer-Policy':'no-referrer'})
   res.end('<!doctype html><meta http-equiv="refresh" content="0;url=/"><title>Sentinel Studio</title>')
 }
 return {
   // The address to print at start.
   link:base=>own?base+' (open '+base+'/?access= followed by your STUDIO_ACCESS_TOKEN)':base+'/?access='+code+' (this link works once)',
   allowed(req,res){
     const url=new URL(req.url,'http://x'),given=req.method==='GET'&&url.pathname==='/'?url.searchParams.get('access'):null
     const known=(req.headers.cookie||'').split(';').map(s=>s.trim()).some(s=>s.startsWith('studio_access=')&&same(s.slice(14),session))
     if(given!==null&&(known||same(given,code))){
       if(!own&&same(given,code))code=''
       start(res);return false
     }
     if(known){if(req.method==='GET'&&url.pathname==='/')res.setHeader('Set-Cookie',cookie);return true}
     res.writeHead(401,{'Content-Type':'text/plain; charset=utf-8'})
     const words=require('../web/runtime/i18n').studioWords(req.headers['accept-language']),say=text=>res.end(words(text))
     say(own?'Open this address with /?access= followed by your STUDIO_ACCESS_TOKEN.':'Open the link in the Studio container log. It works once: restart the container for a new one.')
     return false
   }
 }
}
module.exports={containerAccess}
