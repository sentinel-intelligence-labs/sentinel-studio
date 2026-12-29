// Closing Studio stops it. Each Studio window and local chat page holds one connection, a WebSocket that carries no
// messages, and Studio stops a few seconds after the last one closes, unless it is set to keep running.
// A page that closes or reloads says goodbye. One that disappears without it (the browser crashed, or put an unused
// tab to sleep) gets longer to come back.
const crypto=require('node:crypto')
const {localOnly}=require('./security')
const path='/window'
// Added to the pages. After Studio restarts, the page connects again.
const pageScript=";(function open(){var s=new WebSocket('ws://'+location.host+'"+path+"');s.onclose=function(){setTimeout(open,2000)}})()"
// times: ms to wait after a goodbye, after a lost connection, and for the first window to open.
function openWindows(server,{port,keep,stop,times={closed:5000,lost:600000,first:120000}}){
 const open=new Set()
 let timer=null,until=0
 function check(){
   timer=null
   if(open.size||keep())return
   if(Date.now()<until)return wait(until-Date.now())
   stop()
 }
 function wait(ms){clearTimeout(timer);until=Date.now()+ms;timer=setTimeout(check,ms);timer.unref?.()}
 server.on('upgrade',(req,socket)=>{
   const key=req.headers['sec-websocket-key']
   socket.on('error',()=>{})
   if(req.url!==path||!key||!localOnly(req,port)||req.headers.origin!=='http://'+req.headers.host)return socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: 0\r\n\r\n')
   socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: '+crypto.createHash('sha1').update(key+'258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64')+'\r\n\r\n')
   let goodbye=false
   open.add(socket)
   // The only frame a page sends is the one that closes the connection (opcode 8).
   socket.on('data',data=>{if((data[0]&15)===8){goodbye=true;socket.end(Buffer.from([0x88,0]))}})
   socket.on('end',()=>socket.end())
   socket.on('close',()=>{open.delete(socket);if(!open.size)wait(goodbye?times.closed:times.lost)})
 })
 // A page that is loading has not connected yet, so any request gives it time.
 server.on('request',()=>{if(timer)until=Math.max(until,Date.now()+times.closed)})
 wait(times.first)
 return {count:()=>open.size}
}
module.exports={openWindows,pageScript}
