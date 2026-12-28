// SQL tools against real database servers, with the pinned drivers. Each engine runs when its address is set:
// STUDIO_TEST_POSTGRES_URL, STUDIO_TEST_MYSQL_URL and STUDIO_TEST_SQLSERVER_URL (CI starts the three servers).
// The drivers come from node_modules: npm install --no-save pg@8.23.1 mysql2@3.27.0 tedious@20.6.0
const test=require('node:test')
const assert=require('node:assert/strict')
const {databaseRequest}=require('../web/runtime/database')

const engines={postgres:process.env.STUDIO_TEST_POSTGRES_URL,mysql:process.env.STUDIO_TEST_MYSQL_URL,sqlserver:process.env.STUDIO_TEST_SQLSERVER_URL}
const setup={
 postgres:['DROP TABLE IF EXISTS studio_orders','CREATE TABLE studio_orders(id INTEGER PRIMARY KEY, customer TEXT, total NUMERIC(10,2), placed TIMESTAMP)',
   "INSERT INTO studio_orders SELECT g, 'c'||(g%5), g, TIMESTAMP '2026-12-01' + g * INTERVAL '1 hour' FROM generate_series(1,500) g"],
 mysql:['DROP TABLE IF EXISTS studio_orders','CREATE TABLE studio_orders(id INT PRIMARY KEY, customer VARCHAR(20), total DECIMAL(10,2), placed DATETIME)',
   "INSERT INTO studio_orders SELECT n, CONCAT('c',n%5), n, TIMESTAMP('2026-12-01') + INTERVAL n HOUR FROM (WITH RECURSIVE g(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM g WHERE n<500) SELECT n FROM g) x"],
 sqlserver:["IF OBJECT_ID('studio_orders') IS NOT NULL DROP TABLE studio_orders",'CREATE TABLE studio_orders(id INT PRIMARY KEY, customer NVARCHAR(20), total DECIMAL(10,2), placed DATETIME2)',
   "WITH g(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM g WHERE n<500) INSERT INTO studio_orders SELECT n, CONCAT('c',n%5), n, DATEADD(hour,n,'2026-12-01') FROM g OPTION (MAXRECURSION 500)"]
}
const slow={postgres:'SELECT pg_sleep(20)',mysql:'SELECT SLEEP(20)',sqlserver:"WAITFOR DELAY '00:00:20'"}

for(const [engine,url] of Object.entries(engines)){
 test(engine+': schema, limited reads, bound inputs, read-only transactions and approved changes',{skip:!url&&'set STUDIO_TEST_'+engine.toUpperCase()+'_URL'},async()=>{
   const env={STUDIO_DB_TEST_URL:url,STUDIO_DB_TEST_WRITE:'1'},db=(sql,write)=>databaseRequest(env,{connection:'TEST',write},{sql})
   for(const sql of setup[engine])await db(sql,true)
   const schema=await databaseRequest(env,{connection:'TEST',schema:true},{table:'studio_orders'})
   assert.match(schema.answer,/studio_orders: id \S+, customer \S+/i)
   const all=await db('SELECT * FROM studio_orders ORDER BY id')
   assert.equal(all.data.rows.length,200)
   assert.ok(all.data.truncated)
   assert.equal(String(all.data.rows[0].customer),'c1')
   const counts=await db('SELECT customer, COUNT(*) AS n FROM studio_orders GROUP BY customer ORDER BY customer')
   assert.deepEqual(counts.data.rows.map(r=>[r.customer,Number(r.n)]),[['c0',100],['c1',100],['c2',100],['c3',100],['c4',100]])
   const fixed=await databaseRequest(env,{connection:'TEST',query:'SELECT id FROM studio_orders WHERE customer=:who AND total<:max ORDER BY id'},{who:'c1',max:20})
   assert.deepEqual(fixed.data.rows.map(r=>Number(r.id)),[1,6,11,16])
   // An input is a value, never SQL.
   const injected=await databaseRequest(env,{connection:'TEST',query:'SELECT COUNT(*) AS n FROM studio_orders WHERE customer=:who'},{who:"x' OR '1'='1"})
   assert.equal(Number(injected.data.rows[0].n),0)
   await assert.rejects(db('DELETE FROM studio_orders'),/only reads data/)
   // Writes hidden in a read are stopped by the database (PostgreSQL, MySQL) or by the read rules (SQL Server).
   if(engine==='postgres')await assert.rejects(db('WITH gone AS (DELETE FROM studio_orders RETURNING id) SELECT COUNT(*) FROM gone'),/read-only transaction|top level/)
   if(engine==='sqlserver')await assert.rejects(db('SELECT 1 AS a DELETE FROM studio_orders'),/only reads data/)
   const hidden={postgres:["SELECT E'\\'') AS a; COMMIT; DELETE FROM studio_orders; SELECT * FROM (SELECT 1 --'"],
     mysql:["SELECT '\\'' INTO OUTFILE '/tmp/studio-x' -- '","SELECT 1 /*!50000 INTO OUTFILE '/tmp/studio-x' */"],
     sqlserver:["SELECT 1 AS [a'] COMMIT DELETE FROM studio_orders --'","SELECT 1 /* /* */ ' */ COMMIT DELETE FROM studio_orders --'"]}
   for(const sql of hidden[engine])await assert.rejects(db(sql),undefined,sql)
   assert.equal(Number((await db('SELECT COUNT(*) AS n FROM studio_orders')).data.rows[0].n),500)
   const changed=await db("UPDATE studio_orders SET customer='vip' WHERE id<=3",true)
   assert.equal(changed.data.changed,3)
   await assert.rejects(databaseRequest({STUDIO_DB_TEST_URL:url},{connection:'TEST',write:true},{sql:'DELETE FROM studio_orders'}),/read-only for agents/)
   await assert.rejects(db('SELECT no_such_column FROM studio_orders'),/The database refused the query: .*no_such_column/i)
   const started=Date.now()
   await assert.rejects(databaseRequest(env,{connection:'TEST',write:engine==='sqlserver'},{sql:slow[engine]},AbortSignal.timeout(2000)),/stopped|took longer/)
   assert.ok(Date.now()-started<15000)
   await db(setup[engine][0],true)
 })
}
