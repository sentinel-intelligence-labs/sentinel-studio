// Signing a browser in to Studio when it runs in a container.
const test=require('node:test'),assert=require('node:assert/strict')
const {containerAccess}=require('../backend/container-access')
function visit(access,url,cookie='',method='GET'){
 const r={status:null,headers:{},body:''}
 const res={writeHead:(status,headers)=>{r.status=status;Object.assign(r.headers,headers)},setHeader:(k,v)=>{r.headers[k]=v},end:body=>{r.body=body||''}}
 r.in=access.allowed({url,method,headers:{cookie}},res)
 r.cookie=(r.headers['Set-Cookie']||'').split(';')[0]
 return r
}
test('the printed link signs in one browser, once',()=>{
 const access=containerAccess(),link=access.link('http://127.0.0.1:4180').split(' ')[0].slice('http://127.0.0.1:4180'.length)
 assert.equal(visit(access,'/').status,401)
 assert.equal(visit(access,'/?access=').status,401)
 assert.equal(visit(access,link,'','POST').in,false)
 const first=visit(access,link)
 assert.equal(first.status,200);assert.equal(first.in,false)
 assert.ok(!first.headers['Set-Cookie'].includes(link.split('=')[1]),'the cookie is not the link')
 assert.equal(visit(access,'/studio-status',first.cookie).in,true)
 assert.equal(visit(access,'/',first.cookie).cookie,first.cookie,'a visit renews the cookie')
 const again=visit(access,link)
 assert.equal(again.status,401);assert.match(again.body,/works once/);assert.equal(again.cookie,'')
 // An empty code is not a way in once the link is used, and the signed-in browser may open its old link.
 assert.equal(visit(access,'/?access=').status,401)
 assert.equal(visit(access,link,first.cookie).status,200)
 assert.equal(visit(containerAccess(),'/',first.cookie).status,401,'another start needs its own link')
})
test('a chosen token signs in every browser, also after a restart, and is never printed',()=>{
 const own='my-own-access-token-0123456789',access=containerAccess(own)
 assert.ok(!access.link('http://127.0.0.1:4180').includes(own))
 const one=visit(access,'/?access='+own),two=visit(access,'/?access='+own)
 assert.equal(one.status,200);assert.equal(two.status,200)
 assert.ok(!one.headers['Set-Cookie'].includes(own))
 assert.equal(visit(containerAccess(own),'/',one.cookie).in,true)
 assert.equal(visit(containerAccess('another-access-token-0123456789'),'/',one.cookie).status,401)
 assert.equal(visit(access,'/','studio_access='+own).status,401)
 const wrong=visit(access,'/?access=wrong');assert.equal(wrong.status,401);assert.ok(!wrong.body.includes(own))
 assert.throws(()=>containerAccess('short'),/24 characters/)
})
