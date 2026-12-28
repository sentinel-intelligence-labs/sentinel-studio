const test=require('node:test')
const assert=require('node:assert/strict')
const path=require('node:path')
const {studioSecurity,markupTools}=require('../web/runtime/security')
const server=require('../backend/security')
const rules=studioSecurity()

test('outgoing addresses must be https, or http on this computer, without credentials in them',()=>{
 for(const ok of ['https://api.example.com/x','http://127.0.0.1:4301/mcp','http://localhost:8080','http://[::1]:9000/'])assert.equal(rules.checkAddress(ok,'no').href,new URL(ok).href)
 for(const bad of ['http://api.example.com','ftp://example.com','https://user:pass@example.com','not a url','http://192.168.1.5/hook'])assert.throws(()=>rules.checkAddress(bad,'Refused'),/Refused/)
 assert.ok(rules.isLoopback(new URL('http://localhost:1')))
 assert.ok(!rules.isLoopback(new URL('http://localhost.example.com')))
})

test('approved hosts match exact names and *.example.com, and host entries are checked',()=>{
 const hosts=rules.hostList(' API.example.com, *.service.io ,,')
 assert.deepEqual(hosts,['api.example.com','*.service.io'])
 assert.ok(rules.hostApproved('api.example.com',hosts))
 assert.ok(rules.hostApproved('eu.service.io',hosts))
 for(const host of ['example.com','evilapi.example.com','service.io.evil.com','service.io'])assert.ok(!rules.hostApproved(host,hosts),host)
 for(const ok of ['api.example.com','*.example.com','localhost'])assert.ok(rules.hostPattern.test(ok),ok)
 for(const bad of ['https://example.com','example','*.*.com','exa mple.com'])assert.ok(!rules.hostPattern.test(bad),bad)
})

test('addresses on this computer or a private network are recognised, also when written as IPv6',()=>{
 for(const ip of ['127.0.0.1','10.1.2.3','172.16.0.1','192.168.1.1','169.254.169.254','100.64.0.1','0.0.0.0','::1','fd00::1','fe80::1','::ffff:127.0.0.1','::ffff:7f00:1','::7f00:1','2002:7f00:1::','2002:c0a8:101::1','2001:0:4136:e378:8000:63bf:3fff:fdd2'])assert.ok(rules.privateAddress(ip),ip)
 for(const ip of ['8.8.8.8','172.32.0.1','2606:4700::1111'])assert.ok(!rules.privateAddress(ip),ip)
 for(const host of ['localhost','printer.local','db.internal','app.localhost'])assert.ok(rules.internalName(host),host)
 assert.ok(!rules.internalName('example.com'))
})

test('markup is read in one pass: tags, comments and blocks, also when they never end',()=>{
 const m=markupTools()
 assert.equal(m.withoutTags(m.withoutComments('<p>a<!-- <b>x</b> -->b</p>'),''),'ab')
 const started=Date.now()
 for(const s of ['<','<!--','<p ','<script ','<a "','</'])for(const f of [t=>m.withoutTags(t,' '),t=>m.withoutComments(t),t=>m.withoutBlocks(t,['script'],' '),t=>[...m.openTags(t,['a'])]])f(s.repeat(200000))
 assert.ok(Date.now()-started<10000,'took '+(Date.now()-started)+' ms')
})

test('secrets compare in constant time and an empty secret never matches',()=>{
 assert.ok(rules.sameSecret('Bearer abc','Bearer abc'))
 assert.ok(!rules.sameSecret('Bearer abd','Bearer abc'))
 assert.ok(!rules.sameSecret('',''))
 assert.ok(!rules.sameSecret(undefined,undefined))
})

test('tools that change data wait for the agent\'s Approvals setting, and Case check keeps fixed tool selection',()=>{
 assert.equal(rules.approvalNeeded({value:'Plugin',plugin:{effects:'write'}}),'can change data')
 assert.equal(rules.approvalNeeded({value:'HTTP API',method:'POST'}),'uses POST')
 for(const t of [{value:'Plugin',plugin:{effects:'read'}},{value:'HTTP API',method:'GET'},{value:'Weather'}])assert.equal(rules.approvalNeeded(t),'')
 assert.ok(rules.fixedSelection({value:'Case check'}))
 assert.ok(!rules.fixedSelection({value:'Calculator'}))
 // A write tool in Automatic mode plans: each call waits for the Approvals setting instead.
 const createWorkflow=require('../web/runtime/engine')
 const plugin={sentinelTool:1,id:'test.refund-order',name:'Refund order',version:'1.0',description:'Refunds an order.',inputs:{type:'object',properties:{order_id:{type:'string'}},required:['order_id']},effects:'write',runs:{kind:'mcp',server:'SHOP',tool:'refund_order'}}
 const graph={nodes:[{id:'i',type:'input',name:'In'},{id:'a',type:'agent',name:'Support',model:'claude:claude-sonnet-5-5',toolMode:'Automatic'},{id:'t',type:'tool',name:'Refund order',value:'Plugin',plugin},{id:'o',type:'output',name:'Out'}],edges:[['i','a'],['t','a'],['a','o']]}
 createWorkflow(graph).plan()
})

test('the Studio server answers only its own page, as JSON, and serves only files in web/',()=>{
 const req=(headers,method='POST')=>({method,headers})
 assert.ok(server.localOnly(req({host:'127.0.0.1:4180'}),4180))
 assert.ok(!server.localOnly(req({host:'evil.example.com:4180'}),4180))
 const json={'content-type':'application/json'}
 assert.ok(server.sameOrigin(req({origin:'http://127.0.0.1:4180',...json}),'http://127.0.0.1:4180'))
 assert.ok(!server.sameOrigin(req({origin:'https://evil.example.com',...json}),'http://127.0.0.1:4180'))
 assert.ok(!server.sameOrigin(req({origin:'http://127.0.0.1:4180','content-type':'text/plain'}),'http://127.0.0.1:4180'))
 assert.ok(!server.sameOrigin(req({origin:'http://127.0.0.1:4180',...json},'GET'),'http://127.0.0.1:4180'))
 const root=path.join(__dirname,'..','web')
 assert.equal(server.webFile(root,'/')[1],'text/html')
 assert.equal(server.webFile(root,'/runtime/security.js')[1],'text/javascript')
 for(const url of ['/../server.js','/%2e%2e/server.js','/runtime/../app.js','/local-chat.html','/vendor/pdfjs-LICENSE','/nope.js','/app.js?x=1'])assert.equal(server.webFile(root,url),null,url)
 // Gallery templates come from the catalog, not from files in web/.
 for(const url of ['/templates/../keys.json','/vendor/x.json','/templates/a/b.json','/templates/customer-email-reply.json','/i18n/en.json'])assert.equal(server.webFile(root,url),null,url)
 assert.match(server.pagePolicy,/frame-ancestors 'none'/)
})
