// SQL tools: connection strings, the read-only rules, parameters, SQLite end to end (built into Node), Studio's
// connections, deployment settings and a deployed agent that queries a database through a model's tool call.
const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),http=require('node:http')
const {DatabaseSync}=require('node:sqlite')
const {databaseRequest,databaseTarget,sqlShape,isReadSql,bindParams}=require('../web/runtime/database')
const createWorkflow=require('../web/runtime/engine')
const {createAgent,deploymentSpec}=require('../web/runtime/remote')
const {keyStore}=require('../backend/keys')
const {connections}=require('../backend/connections')
const builder=require('./package-builder.cjs')

function shop(t){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'studio-db-'))
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:20,retryDelay:100}))
 const file=path.join(dir,'shop.db')
 const db=new DatabaseSync(file)
 db.exec('CREATE TABLE orders(id INTEGER PRIMARY KEY, customer TEXT, total REAL)')
 const add=db.prepare('INSERT INTO orders(customer,total) VALUES(?,?)')
 for(let i=1;i<=500;i++)add.run('c'+(i%5),i)
 db.close()
 return {dir,file}
}

test('connection strings name the engine; SQLite takes a file path',()=>{
 assert.equal(databaseTarget('postgres://u:p@db:5432/sales').engine,'postgres')
 assert.equal(databaseTarget('postgresql://u@db/sales?sslmode=require').engine,'postgres')
 assert.equal(databaseTarget('mariadb://u:p@db/sales').raw,'mysql://u:p@db/sales')
 assert.equal(databaseTarget('sqlserver://sa:x@db:1433/sales').engine,'sqlserver')
 assert.equal(databaseTarget('sqlite:///C:/Data/shop.db').file,'C:/Data/shop.db')
 assert.equal(databaseTarget('/var/data/shop.sqlite').file,'/var/data/shop.sqlite')
 assert.throws(()=>databaseTarget('mongodb://db/x'),/postgres:\/\//)
 assert.throws(()=>databaseTarget(''),/connection string/)
})

test('reads are single statements of a read kind; SQL Server reads name no statement that changes data',()=>{
 assert.equal(sqlShape("SELECT ';' AS a -- ; \n").first,'SELECT')
 assert.throws(()=>sqlShape('SELECT 1; DROP TABLE x'),/one SQL statement/)
 assert.throws(()=>sqlShape("SELECT 'open"),/quoted text/)
 assert.equal(sqlShape('SELECT $$a;b$$').first,'SELECT')
 assert.ok(isReadSql('postgres','WITH a AS (SELECT 1) SELECT * FROM a'))
 assert.ok(!isReadSql('postgres','DELETE FROM orders'))
 assert.ok(!isReadSql('sqlserver','SELECT 1 COMMIT DROP TABLE orders'))
 assert.ok(!isReadSql('sqlserver','SELECT * INTO copy FROM orders'))
 assert.ok(isReadSql('sqlserver','SELECT [update], update_date, \'DROP\' FROM t'))
 assert.ok(!isReadSql('mysql','SELECT * FROM t INTO OUTFILE \'/tmp/x\''))
 assert.ok(!isReadSql('sqlite','PRAGMA writable_schema=1'))
})

test('a read cannot hide a change behind the quotes and comments of its engine',()=>{
 for(const [engine,sql] of [
   ['postgres',"SELECT E'\\'') AS a; COMMIT; DELETE FROM t; SELECT * FROM (SELECT 1 --'"],
   ['postgres',"SELECT $$'$$; DELETE FROM t --'"],
   ['sqlserver',"SELECT 1 AS [a'] COMMIT DELETE FROM t --'"],
   ['sqlserver',"SELECT 1 /* /* */ ' */ COMMIT DELETE FROM t --'"],
   ['mysql',"SELECT '\\'' INTO OUTFILE '/tmp/x' -- '"],
   ['mysql',"SELECT 1 /*!50000 INTO OUTFILE '/tmp/x' */"],
   ['mysql',"SELECT 1 /*M! INTO OUTFILE '/tmp/x' */"],
   ['mysql',"SELECT 1 # '\n INTO OUTFILE '/tmp/x' -- '"]
 ]){
   let read=false
   try{read=isReadSql(engine,sql)}catch{}
   assert.ok(!read,engine+': '+sql)
 }
 for(const [engine,sql] of [
   ['postgres',"SELECT E'it\\'s', $$a;b$$, \"Order; Id\" FROM t /* a /* b */ c */ WHERE a='x;y' -- end"],
   ['sqlserver',"SELECT [Order Id], 'it''s' FROM [dbo].[Orders] /* note */ WHERE a='x' -- end"],
   ['mysql',"SELECT `a`, 'it''s' FROM t WHERE b='O\\'Neil' # note"],
   ['sqlite',"SELECT 'c:\\', \"a\" FROM t"]
 ])assert.ok(isReadSql(engine,sql),engine+': '+sql)
})
test('fixed queries bind :name inputs as values in each driver’s placeholder style',()=>{
 assert.deepEqual(bindParams('postgres',"SELECT * FROM t WHERE a=:a AND b::text=:b AND c=':a'",{a:1,b:'x'}),{text:"SELECT * FROM t WHERE a=$1 AND b::text=$2 AND c=':a'",values:[1,'x']})
 assert.deepEqual(bindParams('mysql','SELECT * FROM t WHERE a=:a OR a=:a',{a:2}),{text:'SELECT * FROM t WHERE a=? OR a=?',values:[2,2]})
 assert.deepEqual(bindParams('sqlserver','SELECT * FROM t WHERE a=:a',{a:1}),{text:'SELECT * FROM t WHERE a=@a',values:{a:1}})
 assert.deepEqual(bindParams('sqlite','SELECT :on',{on:true}).values,{on:1})
 assert.throws(()=>bindParams('postgres','SELECT :missing',{}),/not one of the tool’s inputs/)
})

test('SQLite: schema, rows with a limit, fixed queries, and changes only when allowed and declared',async t=>{
 const {file}=shop(t)
 const env={STUDIO_DB_SHOP_URL:file}
 const schema=await databaseRequest(env,{connection:'shop',schema:true},{})
 assert.match(schema.answer,/orders: id INTEGER, customer TEXT, total REAL/)
 assert.deepEqual(schema.data.tables,['orders'])
 const all=await databaseRequest(env,{connection:'SHOP'},{sql:'SELECT * FROM orders'})
 assert.equal(all.data.rows.length,200)
 assert.ok(all.data.truncated)
 assert.match(all.answer,/Showing 200 rows/)
 const sum=await databaseRequest(env,{connection:'SHOP'},{sql:'SELECT customer, count(*) AS n FROM orders GROUP BY customer ORDER BY customer'})
 assert.deepEqual(sum.data.rows[0],{customer:'c0',n:100})
 const fixed=await databaseRequest(env,{connection:'SHOP',query:'SELECT id FROM orders WHERE customer=:who AND total<:max ORDER BY id'},{who:'c1',max:20})
 assert.deepEqual(fixed.data.rows.map(r=>r.id),[1,6,11,16])
 await assert.rejects(databaseRequest(env,{connection:'SHOP'},{sql:'DELETE FROM orders'}),/only reads data/)
 await assert.rejects(databaseRequest(env,{connection:'SHOP',write:true},{sql:'DELETE FROM orders'}),/STUDIO_DB_SHOP_WRITE=1/)
 // A read that changes data anyway is refused by the read-only connection.
 await assert.rejects(databaseRequest(env,{connection:'SHOP'},{sql:'WITH x AS (SELECT 1) DELETE FROM orders'}),/readonly/)
 const changed=await databaseRequest({...env,STUDIO_DB_SHOP_WRITE:'1'},{connection:'SHOP',write:true},{sql:"UPDATE orders SET customer='vip' WHERE id<=3"})
 assert.equal(changed.data.changed,3)
 await assert.rejects(databaseRequest({},{connection:'OTHER'},{sql:'SELECT 1'}),/STUDIO_DB_OTHER_URL/)
 // A wrong name gets the real tables and columns; a filter that matches nothing lists every table.
 await assert.rejects(databaseRequest(env,{connection:'SHOP'},{sql:'SELECT nope FROM orders'}),/The database refused the query: .*nope[\s\S]*orders: id INTEGER, customer TEXT/)
 await assert.rejects(databaseRequest(env,{connection:'SHOP'},{sql:'SELECT * FROM customers'}),/no such table: customers[\s\S]*orders: id INTEGER/)
 assert.match((await databaseRequest(env,{connection:'SHOP',schema:true},{table:'customers'})).answer,/No table matches customers\. Tables and columns:\norders: id/)
})

test('a query that runs too long is stopped with the run',async t=>{
 const {file}=shop(t)
 const started=Date.now()
 await assert.rejects(databaseRequest({STUDIO_DB_SHOP_URL:file},{connection:'SHOP'},{sql:'WITH RECURSIVE r(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM r) SELECT count(*) FROM r'},AbortSignal.timeout(1500)),/stopped/)
 assert.ok(Date.now()-started<10000)
})

test('tool files: sql tools name a connection, check their parameters, and fixed changes count as writes',()=>{
 const base={sentinelTool:1,id:'acme.orders',name:'Orders',description:'Looks up orders.'}
 const read=createWorkflow.toolManifest({...base,inputs:{type:'object',properties:{who:{type:'string'}},required:['who']},runs:{kind:'sql',connection:'shop',query:'SELECT * FROM orders WHERE customer=:who'}})
 assert.deepEqual(read.runs,{kind:'sql',connection:'SHOP',query:'SELECT * FROM orders WHERE customer=:who'})
 assert.equal(read.effects,'read')
 const update=createWorkflow.toolManifest({...base,inputs:{type:'object',properties:{id:{type:'number'}},required:['id']},runs:{kind:'sql',connection:'SHOP',query:'UPDATE orders SET total=0 WHERE id=:id'}})
 assert.equal(update.effects,'write')
 assert.throws(()=>createWorkflow.toolManifest({...base,inputs:{type:'object',properties:{}},runs:{kind:'sql',connection:'SHOP',query:'SELECT * FROM t WHERE a=:a'}}),/:a in the query/)
 assert.throws(()=>createWorkflow.toolManifest({...base,inputs:{type:'object',properties:{}},runs:{kind:'sql',connection:'SHOP'}}),/input named sql/)
 assert.throws(()=>createWorkflow.toolManifest({...base,inputs:{type:'object',properties:{}},runs:{kind:'sql',connection:'no spaces'}}),/Name the database/)
 assert.equal(createWorkflow.toolManifest({...base,inputs:{type:'object',properties:{table:{type:'string'}}},runs:{kind:'sql',connection:'SHOP',schema:true}}).runs.schema,true)
})

test('Keys & connections keep the connection string encrypted and give runs STUDIO_DB_NAME_URL',async t=>{
 const {dir,file}=shop(t)
 const keys=keyStore(dir,'win32',async(mode,values)=>values)
 const store=connections(dir,keys,{})
 await assert.rejects(store.change({action:'db-save',name:'shop',url:'shop.db'}),/full path/)
 let list=await store.change({action:'db-save',name:'shop',url:file})
 assert.deepEqual(list.databases,[{name:'SHOP',engine:'sqlite',write:false,saved:true}])
 assert.ok(!fs.readFileSync(path.join(dir,'connections.json'),'utf8').includes(file))
 assert.equal(store.env().STUDIO_DB_SHOP_URL,file)
 assert.equal(store.env().STUDIO_DB_SHOP_WRITE,undefined)
 list=await store.change({action:'db-save',name:'SHOP',write:true})
 assert.equal(store.env().STUDIO_DB_SHOP_WRITE,'1')
 await store.change({action:'db-save',name:'SALES',url:'postgres://reader:pa ss@db.example.com:5432/sales'})
 assert.equal(store.summary().databases.find(d=>d.name==='SALES').engine,'postgres')
 await store.change({action:'db-forget',name:'SHOP'})
 assert.equal(store.env().STUDIO_DB_SHOP_URL,undefined)
 assert.ok(!keys.get('db:SHOP'))
})

// A deployed agent whose model asks for the query tool, then answers with what it returned.
const tools=[
 {sentinelTool:1,id:'db.shop.tables',name:'SHOP tables',description:'Lists the tables.',inputs:{type:'object',properties:{table:{type:'string'}}},runs:{kind:'sql',connection:'SHOP',schema:true}},
 {sentinelTool:1,id:'db.shop.query',name:'SHOP query',description:'Runs one read-only SQL query.',inputs:{type:'object',properties:{sql:{type:'string'}},required:['sql']},runs:{kind:'sql',connection:'SHOP'}}]
const project={name:'Shop',nodes:[{id:'i',type:'input',name:'In'},{id:'a',type:'agent',name:'Analyst',role:'Analyst',systemPrompt:'Answer from the database.',model:'custom:FAKE:m',toolMode:'Automatic'},
 ...tools.map((m,k)=>({id:'t'+k,type:'tool',name:m.name,value:'Plugin',plugin:createWorkflow.toolManifest(m)})),{id:'o',type:'output',name:'Out'}],edges:[['i','a'],['t0','a'],['t1','a'],['a','o']]}

test('a deployed agent queries the database through its tool and the package declares the driver',async t=>{
 const {file}=shop(t)
 const offered=[]
 const server=http.createServer((req,res)=>{
   let body='';req.on('data',c=>body+=c);req.on('end',()=>{
     // Studio first splits the message into parts, then offers the tools, then asks for the answer.
     const r=JSON.parse(body),text=JSON.stringify(r.messages),seen=/orders\\n500/.test(text)
     if(r.tools)offered.push(r.tools.map(x=>x.function.description))
     const query=r.tools?.find(x=>/SHOP query/.test(x.function.description))
     const message=r.response_format?.json_schema?.name==='message_parts'?{role:'assistant',content:'{"parts":["How many orders are there?"]}'}:
       query&&!seen?{role:'assistant',content:null,tool_calls:[{id:'c1',type:'function',function:{name:query.function.name,arguments:JSON.stringify({sql:'SELECT count(*) AS orders FROM orders'})}}]}:
       r.tools?{role:'assistant',content:'{"missing":"","calls":[]}'}:{role:'assistant',content:seen?'There are 500 orders.':'I do not know.'}
     res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({choices:[{message,finish_reason:'stop'}],usage:{prompt_tokens:5,completion_tokens:3}}))
   })
 })
 await new Promise(r=>server.listen(0,'127.0.0.1',r))
 t.after(()=>server.close())
 const spec=deploymentSpec(project)
 assert.ok(spec.requirements.includes('STUDIO_DB_SHOP_URL'))
 const reply=await createAgent(project,{CUSTOM_FAKE_URL:'http://127.0.0.1:'+server.address().port+'/v1',STUDIO_DB_SHOP_URL:file}).chat('How many orders are there?')
 assert.match(reply.answer,/^There are 500 orders\.[\s\S]*orders\n500/)
 assert.equal(offered[0].length,2)
 // The package installs only the driver for the engine saved in Keys & connections; SQLite needs none.
 const pack=builder()
 const sales={...project,nodes:project.nodes.map(n=>n.type==='tool'?{...n,plugin:{...n.plugin,runs:{...n.plugin.runs,connection:'SALES'}}}:n)}
 const pg=pack(deploymentSpec(sales),'http://127.0.0.1:4173',{databases:{SALES:'postgres'}})
 assert.deepEqual(JSON.parse(pg['package.json']).dependencies,{pg:'8.23.1'})
 assert.match(pg.Dockerfile,/COPY package\.json \.\/\nRUN npm install --omit=dev --ignore-scripts/)
 assert.match(pg['.env.example']||pg['setup.cjs'],/STUDIO_DB_SALES_URL/)
 assert.match(pg['SETUP.md'],/SALES database \(STUDIO_DB_SALES_URL\)/)
 const lite=pack(spec,'http://127.0.0.1:4173',{databases:{SHOP:'sqlite'}})
 assert.deepEqual(JSON.parse(lite['package.json']).dependencies,{})
 assert.doesNotMatch(lite.Dockerfile,/npm install/)
 assert.deepEqual(Object.keys(JSON.parse(pack(spec,'http://127.0.0.1:4173')['package.json']).dependencies),['mysql2','pg','tedious'])
})
