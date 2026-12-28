// Databases for tool plugins that run SQL (runs.kind sql): PostgreSQL, MySQL and MariaDB, SQL Server and SQLite.
// Node only: on the Studio server and in deployed agents. A project names a connection, never its address: the server
// reads STUDIO_DB_NAME_URL (a connection string, a secret) and STUDIO_DB_NAME_WRITE=1 if tools may change data.
// Reads run in a read-only transaction (SQL Server: one that is always rolled back; SQLite: a read-only connection),
// one statement at a time, with a 30-second limit and at most 200 rows back.
// SQLite uses Node's built-in node:sqlite. The other drivers are npm packages pinned here: a deployment installs them
// from its package.json, and Studio installs them on first use (see setDatabaseDrivers).
const databaseDriverPins={pg:'8.23.1',mysql2:'3.27.0',tedious:'20.6.0'}
const databaseEngines={postgres:'pg',mysql:'mysql2',sqlserver:'tedious',sqlite:null}
const databaseRowLimit=200
if(typeof withoutSecrets!=='function')var withoutSecrets=require('./security').withoutSecrets
if(typeof hideSecrets!=='function')var hideSecrets=require('./security').hideSecrets
// Studio's own messages, which are passed on as they are rather than as the database's answer.
const studioError=message=>Object.assign(Error(message),{studio:true})
let databaseLoader=null
function setDatabaseDrivers(fn){databaseLoader=fn}
async function databaseDriver(name){
 if(databaseLoader)return databaseLoader(name,databaseDriverPins[name])
 try{return require(name)}catch{throw Error('This server needs the '+name+' package for its database: run npm install '+name+'@'+databaseDriverPins[name]+'.')}
}
// The engine and connection details from a connection string.
function databaseTarget(text){
 const raw=String(text||'').trim()
 if(!raw)throw Error('Set the database connection string.')
 if(/^sqlite:/i.test(raw)||/\.(db|sqlite3?)$/i.test(raw)&&!/^[a-z]+:\/\//i.test(raw)){
   let file=raw.replace(/^sqlite:/i,'')
   if(/^\/\/\/?[A-Za-z]:/.test(file))file=file.replace(/^\/+/,'')
   else if(file.startsWith('//'))file=file.slice(2)
   return {engine:'sqlite',file:decodeURIComponent(file)}
 }
 let url
 try{url=new URL(raw)}catch{throw Error('Write the connection as a URL, such as postgres://user:password@host:5432/sales.')}
 const scheme=url.protocol.slice(0,-1).toLowerCase()
 const engine={postgres:'postgres',postgresql:'postgres',mysql:'mysql',mariadb:'mysql',mssql:'sqlserver',sqlserver:'sqlserver'}[scheme]
 if(!engine)throw Error('Use a postgres://, mysql://, mariadb://, sqlserver:// or sqlite: connection string.')
 return {engine,url,raw:scheme==='mariadb'?raw.replace(/^mariadb:/i,'mysql:'):raw}
}
// The statement without comments and quoted text, to check that it is one statement and what kind it is. Each database
// ends a comment or a quoted text in its own way, so engine decides: text this takes for a quote and the database does
// not would hide a second statement.
function sqlShape(sql,engine){
 const text=String(sql||''),mysql=engine==='mysql',postgres=engine==='postgres',nested=postgres||engine==='sqlserver'
 let out='',params=[]
 for(let i=0;i<text.length;){
   const c=text[i],two=text.slice(i,i+2)
   // MySQL needs a space after --, starts comments with # too, and runs what /*! … */ holds.
   if(two==='--'&&(!mysql||/^--(\s|$)/.test(text.slice(i,i+3)))||mysql&&c==='#'){const end=text.indexOf('\n',i);i=end<0?text.length:end;out+=' ';continue}
   if(two==='/*'){
     if(mysql&&/^\/\*(!|M!)/i.test(text.slice(i,i+4)))throw Error('Remove the /*! comment from the SQL.')
     let depth=1,j=i+2
     while(depth){
       const close=text.indexOf('*/',j),open=nested?text.indexOf('/*',j):-1
       if(close<0)throw Error('Close the comment in the SQL.')
       if(open>=0&&open<close){depth++;j=open+2}else{depth--;j=close+2}
     }
     i=j;out+=' ';continue
   }
   if(c==="'"||c==='"'||c==='`'&&!nested||c==='['&&!mysql&&!postgres){
     const close=c==='['?']':c,doubled=c!=='['||engine==='sqlserver'
     // A backslash hides the next character in MySQL's texts and in PostgreSQL's E'…'.
     const escapes=mysql&&c!=='`'||postgres&&c==="'"&&/(^|[^\w$])e$/i.test(text.slice(Math.max(0,i-2),i))
     let j=i+1
     for(;j<text.length;j++){if(escapes&&text[j]==='\\'){j++;continue}if(text[j]===close){if(text[j+1]===close&&doubled){j++;continue}break}}
     if(j>=text.length)throw Error('Close the quoted text in the SQL.')
     out+=c==="'"?"''":' x ';i=j+1;continue
   }
   // Dollar-quoted text in PostgreSQL: $$...$$ or $tag$...$tag$.
   if(c==='$'&&(postgres||!engine)&&!/[\w$\u0080-\uffff]/.test(text[i-1]||'')){const tag=text.slice(i,i+80).match(/^\$(?:[A-Za-z_\u0080-\uffff][\w\u0080-\uffff]*)?\$/)?.[0];if(tag){const end=text.indexOf(tag,i+tag.length);if(end<0)throw Error('Close the quoted text in the SQL.');out+="''";i=end+tag.length;continue}}
   if(c===':'&&text[i+1]!==':'&&text[i-1]!==':'){const name=text.slice(i+1).match(/^[A-Za-z_]\w{0,63}/)?.[0];if(name){params.push({name,at:out.length});out+=':'+name;i+=1+name.length;continue}}
   out+=c;i++
 }
 const body=out.trim().replace(/;\s*$/,'')
 if(!body)throw Error('Write a SQL statement.')
 if(body.includes(';'))throw Error('Run one SQL statement at a time.')
 const first=(body.match(/^[\s(]*([A-Za-z]+)/)?.[1]||'').toUpperCase()
 return {first,params,body}
}
const readKinds={postgres:['SELECT','WITH','VALUES','TABLE','SHOW','EXPLAIN'],mysql:['SELECT','WITH','VALUES','TABLE','SHOW','EXPLAIN','DESCRIBE','DESC'],sqlserver:['SELECT','WITH'],sqlite:['SELECT','WITH','VALUES','EXPLAIN']}
// SQL Server runs a batch, where statements need no semicolons, so a read must not name any statement that changes data
// or ends the transaction. MySQL reads must not write files on the database server.
const sqlServerWords=/\b(INSERT|UPDATE|DELETE|MERGE|DROP|ALTER|CREATE|TRUNCATE|EXEC|EXECUTE|COMMIT|ROLLBACK|SAVE|BEGIN|END|GRANT|REVOKE|DENY|USE|SET|DBCC|BACKUP|RESTORE|SHUTDOWN|KILL|BULK|OPENROWSET|OPENDATASOURCE|OPENQUERY|WAITFOR|INTO|RECONFIGURE|DECLARE|GO)\b/i
function isReadSql(engine,sql){
 const shape=sqlShape(sql,engine)
 if(!readKinds[engine].includes(shape.first))return false
 if(engine==='sqlserver'&&sqlServerWords.test(shape.body))return false
 if(engine==='mysql'&&[shape.body,String(sql)].some(s=>/\bINTO\s+(OUTFILE|DUMPFILE)\b/i.test(s)))return false
 return true
}
// :name parameters in a fixed query become each driver's own placeholders, bound as values, never pasted into SQL.
function bindParams(engine,sql,args){
 const names=[]
 let text='',quote=null
 const src=String(sql)
 for(let i=0;i<src.length;i++){
   const c=src[i]
   if(quote){text+=c;if(c===quote)quote=null;continue}
   if(c==="'"||c==='"'||c==='`'){quote=c;text+=c;continue}
   if(c==='-'&&src[i+1]==='-'){const end=src.indexOf('\n',i);const stop=end<0?src.length:end;text+=src.slice(i,stop);i=stop-1;continue}
   const name=c===':'&&src[i+1]!==':'&&src[i-1]!==':'?src.slice(i+1).match(/^[A-Za-z_]\w{0,63}/)?.[0]:null
   if(!name){text+=c;continue}
   if(!(name in args))throw Error('The query uses :'+name+', which is not one of the tool’s inputs.')
   names.push(name)
   text+=engine==='postgres'?'$'+names.length:engine==='mysql'?'?':engine==='sqlserver'?'@'+name:':'+name
   i+=name.length
 }
 const value=v=>Array.isArray(v)?JSON.stringify(v):engine==='sqlite'&&typeof v==='boolean'?Number(v):v
 return {text,values:engine==='sqlserver'||engine==='sqlite'?Object.fromEntries(names.map(n=>[n,value(args[n])])):names.map(n=>value(args[n]))}
}
// Rows as text for the model, and as data for later steps.
function databaseResult(columns,rows,truncated,changed){
 if(changed!=null&&!columns.length)return {answer:changed+' row'+(changed===1?'':'s')+' changed.',data:{changed}}
 const cell=v=>v===null||v===undefined?'NULL':v instanceof Date?v.toISOString():Buffer.isBuffer(v)||v instanceof Uint8Array?'<'+v.length+' bytes>':typeof v==='object'?JSON.stringify(v):String(v)
 const short=v=>{const t=cell(v).replace(/\s+/g,' ');return t.length>300?t.slice(0,300)+'…':t}
 let answer=columns.join(' | ')+'\n'
 let shown=0
 for(const r of rows){const line=r.map(short).join(' | ')+'\n';if(answer.length+line.length>15000)break;answer+=line;shown++}
 answer+=rows.length?(shown<rows.length||truncated?'Showing '+shown+' rows; the query returned more. Add filters, aggregation or LIMIT.':rows.length+' row'+(rows.length===1?'':'s')+'.'):'No rows.'
 return {answer,data:{columns,rows:rows.slice(0,shown).map(r=>Object.fromEntries(columns.map((c,i)=>[c,r[i]===undefined?null:typeof r[i]==='bigint'?String(r[i]):r[i]instanceof Date?r[i].toISOString():Buffer.isBuffer(r[i])?'<'+r[i].length+' bytes>':r[i]]))),rowCount:rows.length,truncated:truncated||shown<rows.length}}
}
const sqliteChild=`process.once('message',({file,text,values,write,limit})=>{
const {DatabaseSync}=require('node:sqlite')
const parentPort={postMessage:m=>process.send(m,()=>process.exit(0))}
let db
try{
 db=new DatabaseSync(file,{readOnly:!write,timeout:5000})
 const statement=db.prepare(text)
 if(statement.columns().length===0){const r=statement.run(values);parentPort.postMessage({columns:[],rows:[],changed:Number(r.changes)})}
 else{
   const columns=statement.columns().map(c=>c.name),rows=[],arrays=typeof statement.setReturnArrays==='function'
   if(arrays)statement.setReturnArrays(true)
   let truncated=false
   for(const row of statement.iterate(values)){
     if(rows.length>=limit){truncated=true;break}
     rows.push(arrays?row:columns.map(c=>row[c]))
   }
   parentPort.postMessage({columns,rows,truncated})
 }
}catch(e){parentPort.postMessage({error:String(e&&e.message||e)})}
finally{try{db&&db.close()}catch{}}
})`
const schemaSql={
 postgres:"SELECT table_schema||'.'||table_name, column_name, data_type FROM information_schema.columns WHERE table_schema NOT IN ('pg_catalog','information_schema') ORDER BY table_schema, table_name, ordinal_position LIMIT 4000",
 mysql:"SELECT table_name, column_name, column_type FROM information_schema.columns WHERE table_schema=DATABASE() ORDER BY table_name, ordinal_position LIMIT 4000",
 sqlserver:"SELECT TOP 4000 TABLE_SCHEMA+'.'+TABLE_NAME, COLUMN_NAME, DATA_TYPE FROM INFORMATION_SCHEMA.COLUMNS ORDER BY TABLE_SCHEMA, TABLE_NAME, ORDINAL_POSITION",
 sqlite:"SELECT m.name, p.name, p.type FROM sqlite_master m JOIN pragma_table_info(m.name) p WHERE m.type IN ('table','view') AND m.name NOT LIKE 'sqlite_%' ORDER BY m.name, p.cid"
}
// Runs one statement. limit stops reading after that many rows; write commits instead of rolling back.
async function databaseRun(target,{text,values},{write,limit,signal}){
 const timeout=30000
 if(target.engine==='sqlite'){
   if(!require('node:fs').existsSync(target.file))throw studioError('The SQLite file was not found. Check its path in Keys & connections.')
   // node:sqlite blocks while a query runs and cannot be interrupted, so each query runs in its own Node process,
   // which is ended after the time limit or when the run stops.
   const child=require('node:child_process').spawn(process.execPath,['-e',sqliteChild],{stdio:['ignore','ignore','pipe','ipc'],serialization:'advanced',windowsHide:true,
     env:{...(process.env.SystemRoot?{SystemRoot:process.env.SystemRoot}:{}),NODE_NO_WARNINGS:'1'}})
   return await new Promise((resolve,reject)=>{
     let done=false
     // The error is reported once the process has ended, so the database file is free again.
     const stop=e=>{
       if(done)return
       done=true;clearTimeout(timer);signal?.removeEventListener('abort',abort)
       if(child.exitCode!==null||child.signalCode!==null)return reject(e)
       const late=setTimeout(()=>reject(e),3000)
       child.once('exit',()=>{clearTimeout(late);reject(e)})
       child.kill('SIGKILL')
     }
     const abort=()=>stop(studioError('The database query was stopped.'))
     const timer=setTimeout(()=>stop(studioError('The query took longer than '+timeout/1000+' seconds. Add filters or aggregate.')),timeout)
     signal?.addEventListener('abort',abort,{once:true})
     child.once('message',m=>{if(done)return;done=true;clearTimeout(timer);signal?.removeEventListener('abort',abort);child.disconnect?.();m.error?reject(Error(m.error)):resolve(m)})
     child.once('error',e=>stop(e))
     child.once('exit',()=>stop(Error('The SQLite query stopped.')))
     child.send({file:target.file,text,values:values||{},write:!!write,limit})
   })
 }
 if(target.engine==='postgres'){
   const {Client}=await databaseDriver('pg')
   const client=new Client({connectionString:target.raw,statement_timeout:timeout,query_timeout:timeout+5000,connectionTimeoutMillis:10000,application_name:'Sentinel Studio'})
   const stop=()=>client.end().catch(()=>{})
   signal?.addEventListener('abort',stop,{once:true})
   await client.connect()
   try{
     await client.query(write?'BEGIN':'BEGIN READ ONLY')
     let out
     // An outer LIMIT reads only the rows needed, so a large table is not loaded whole. In the extended protocol the
     // server refuses a second statement, which could end the read-only transaction.
     const queryMode='extended'
     if(['SELECT','WITH','VALUES','TABLE'].includes(sqlShape(text,'postgres').first)&&!write){
       const r=await client.query({queryMode,text:'SELECT * FROM (\n'+text+'\n) AS studio_rows LIMIT '+(limit+1),values,rowMode:'array'})
       out={columns:r.fields.map(f=>f.name),rows:r.rows.slice(0,limit),truncated:r.rows.length>limit}
     }else{
       const r=await client.query({queryMode,text,values,rowMode:'array'})
       out={columns:(r.fields||[]).map(f=>f.name),rows:(r.rows||[]).slice(0,limit),truncated:(r.rows||[]).length>limit,changed:r.rowCount}
     }
     await client.query(write?'COMMIT':'ROLLBACK')
     return out
   }catch(e){await client.query('ROLLBACK').catch(()=>{});throw e}
   finally{signal?.removeEventListener('abort',stop);await stop()}
 }
 if(target.engine==='mysql'){
   const mysql=await databaseDriver('mysql2')
   const connection=mysql.createConnection({uri:target.raw,multipleStatements:false,connectTimeout:10000,dateStrings:true,supportBigNumbers:true,bigNumberStrings:true,rowsAsArray:true})
   const run=(sql,params)=>new Promise((resolve,reject)=>connection.query({sql,timeout},params,(e,r,f)=>e?reject(e):resolve([r,f])))
   const stop=()=>connection.destroy()
   signal?.addEventListener('abort',stop,{once:true})
   try{
     // Authenticate first. An ignored session setting must never swallow the original connection error.
     await new Promise((resolve,reject)=>connection.connect(e=>e?reject(e):resolve()))
     // MySQL limits reads with MAX_EXECUTION_TIME, MariaDB with max_statement_time; each ignores the other.
     await run('SET SESSION MAX_EXECUTION_TIME='+timeout).catch(()=>{})
     await run('SET SESSION max_statement_time='+timeout/1000).catch(()=>{})
     await run(write?'START TRANSACTION':'START TRANSACTION READ ONLY')
     const out=await new Promise((resolve,reject)=>{
       const rows=[];let columns=[],changed
       const q=connection.query({sql:text,timeout,rowsAsArray:true},values)
       q.on('fields',f=>{columns=(f||[]).map(x=>x.name)})
       // Past the limit the connection is closed, which ends the read-only transaction.
       q.on('result',row=>{if(Array.isArray(row)){if(rows.length<limit)rows.push(row);else{connection.pause();resolve({columns,rows,truncated:true,closed:true})}}else if(row&&typeof row==='object')changed=row.affectedRows})
       q.on('error',reject)
       q.on('end',()=>resolve({columns,rows,truncated:false,changed}))
     })
     if(!out.closed)await run(write?'COMMIT':'ROLLBACK')
     return out
   }catch(e){await run('ROLLBACK').catch(()=>{});throw e}
   finally{signal?.removeEventListener('abort',stop);connection.end?.(()=>{});setTimeout(()=>connection.destroy(),1000).unref?.()}
 }
 // SQL Server through tedious. The statement runs in a transaction that is rolled back unless the tool may write.
 const {Connection,Request,TYPES}=await databaseDriver('tedious')
 const u=target.url,q=Object.fromEntries([...u.searchParams].map(([k,v])=>[k.toLowerCase(),v]))
 const yes=v=>/^(1|true|yes)$/i.test(String(v||''))
 const connection=new Connection({server:u.hostname,authentication:{type:'default',options:{userName:decodeURIComponent(u.username),password:decodeURIComponent(u.password)}},
   options:{port:Number(u.port)||1433,database:decodeURIComponent(u.pathname.slice(1))||undefined,encrypt:q.encrypt===undefined?true:yes(q.encrypt),trustServerCertificate:yes(q.trustservercertificate),
     requestTimeout:timeout,connectTimeout:10000,rowCollectionOnRequestCompletion:false,useColumnNames:false,appName:'Sentinel Studio'}})
 await new Promise((resolve,reject)=>{connection.on('connect',e=>e?reject(e):resolve());connection.connect()})
 const stop=()=>connection.close()
 signal?.addEventListener('abort',stop,{once:true})
 try{
   return await new Promise((resolve,reject)=>{
     const rows=[];let columns=[],truncated=false
     const batch='SET XACT_ABORT ON; SET ROWCOUNT '+(write?0:limit+1)+'; BEGIN TRANSACTION; '+text+'; '+(write?'COMMIT':'ROLLBACK')+' TRANSACTION;'
     const request=new Request(batch,(e,count)=>e?reject(e):resolve({columns,rows:rows.slice(0,limit),truncated:truncated||rows.length>limit,changed:count}))
     for(const [name,v] of Object.entries(values||{}))request.addParameter(name,typeof v==='number'?(Number.isInteger(v)?TYPES.BigInt:TYPES.Float):typeof v==='boolean'?TYPES.Bit:TYPES.NVarChar,v)
     request.on('columnMetadata',m=>{columns=(Array.isArray(m)?m:Object.values(m)).map(c=>c.colName)})
     request.on('row',r=>{if(rows.length<=limit)rows.push(r.map(c=>c.value));else truncated=true})
     connection.execSql(request)
   })
 }finally{signal?.removeEventListener('abort',stop);connection.close()}
}
// req: {connection, schema} lists tables and columns; {connection, query} runs a fixed query with the tool's inputs;
// {connection} runs the SQL in args.sql. write must be set for statements that change data.
function databaseRequest(env,req,args,signal){return withoutSecrets(env,()=>databaseCall(env,req,args,signal))}
async function databaseCall(env,req,args,signal){
 const name=String(req?.connection||'').toUpperCase()
 if(!/^[A-Z0-9_]{1,40}$/.test(name))throw Error('Choose a database connection.')
 const url=env['STUDIO_DB_'+name+'_URL']
 if(!url)throw Error('Set STUDIO_DB_'+name+'_URL on the server, or add the '+name+' database in Keys & connections.')
 const target=databaseTarget(url)
 const may=env['STUDIO_DB_'+name+'_WRITE']==='1'
 args=args&&typeof args==='object'&&!Array.isArray(args)?args:{}
 const schema=async(filter,room)=>{
   const r=await databaseRun(target,{text:schemaSql[target.engine],values:target.engine==='sqlserver'||target.engine==='sqlite'?{}:[]},{limit:4000,signal})
   const all=new Map()
   for(const [table,column,type] of r.rows){if(!all.has(table))all.set(table,[]);all.get(table).push(column+' '+type)}
   // A filter that matches nothing shows every table, so the agent sees the real names.
   const matched=[...all].filter(([table])=>!filter||String(table).toLowerCase().includes(filter))
   const tables=new Map(matched.length?matched:all)
   let text=matched.length||!filter?'':'No table matches '+filter+'. '
   text+='Tables and columns:\n'
   for(const [table,cols] of tables){const line=table+': '+cols.join(', ')+'\n';if(text.length+line.length>room){text+='… more tables; ask with part of a table name.\n';break}text+=line}
   if(!all.size)text='The database has no tables.'
   return {text,tables:[...tables.keys()]}
 }
 if(req.schema){
   const s=await schema(String(args.table||'').trim().toLowerCase(),15000)
   const kind=target.engine==='sqlite'?'SQLite':target.engine==='postgres'?'PostgreSQL':target.engine==='mysql'?'MySQL':'SQL Server'
   return {answer:kind+' database '+name+(may?'':' (read-only)')+'. '+s.text,data:{engine:target.engine,tables:s.tables}}
 }
 let sql,bound
 if(req.query){
   sql=String(req.query)
   bound=bindParams(target.engine,sql,args)
 }else{
   sql=String(args.sql||'').trim()
   if(!sql||sql.length>20000)throw Error('Write one SQL statement of up to 20,000 characters.')
   bound={text:sql.replace(/;\s*$/,''),values:target.engine==='sqlserver'||target.engine==='sqlite'?{}:[]}
 }
 const reads=isReadSql(target.engine,sql)
 if(!reads&&!req.write)throw Error('This tool only reads data. Write one SELECT statement, or use a tool that may change data.')
 if(!reads&&!may)throw Error('The '+name+' database is read-only for agents. Set STUDIO_DB_'+name+'_WRITE=1 (Allow changes in Keys & connections) to let approved tools change it.')
 try{
   const r=await databaseRun(target,bound,{write:!reads,limit:databaseRowLimit,signal})
   return databaseResult(r.columns,r.rows,r.truncated,reads?null:r.changed)
 }catch(e){
   if(signal?.aborted)throw Error('The database query was stopped.')
   if(e?.studio)throw e
   // The database's own message helps the agent fix its SQL; connection details stay out of it.
   const message=String(e?.message||e).replace(/\b[a-z]+:\/\/\S+/gi,'<connection>').replace(/\s+/g,' ').slice(0,400)
   // A wrong table or column name gets the real ones, so the agent can write the query again.
   let hint=''
   if(/no such (table|column)|does not exist|unknown (column|table)|invalid (column|object) name|doesn.t exist/i.test(message))hint=await schema('',4000).then(s=>'\n'+s.text,()=>'')
   throw Error('The database refused the query: '+message+hint)
 }
}
// Passage vectors for search by meaning, kept in PostgreSQL with pgvector (STUDIO_VECTOR_URL), so a restart or another
// copy of the agent does not read the documents again. A cache for meaningModels: ready loads the vectors this
// embedding server made (space), and save writes the new ones. If the database cannot be used, the agent says why
// once and keeps vectors in memory.
function vectorDatabase(url,space){
 const map=new Map(),pending=new Map()
 let client=null,writing=Promise.resolve()
 const ready=(async()=>{
   try{
     const {Client}=await databaseDriver('pg')
     client=new Client({connectionString:url,connectionTimeoutMillis:10000,application_name:'Sentinel Studio'})
     await client.connect()
     try{await client.query('CREATE EXTENSION IF NOT EXISTS vector')}
     catch(e){
       const has=await client.query("SELECT 1 FROM pg_extension WHERE extname='vector'").catch(()=>({rows:[]}))
       if(!has.rows.length)throw Error('it needs the pgvector extension. Install pgvector, then run CREATE EXTENSION vector as the database owner')
     }
     await client.query('CREATE TABLE IF NOT EXISTS studio_passage_vectors (space text NOT NULL, hash text NOT NULL, embedding vector NOT NULL, PRIMARY KEY (space, hash))')
     const r=await client.query({text:'SELECT hash, embedding::text AS embedding FROM studio_passage_vectors WHERE space = $1',values:[space]})
     for(const row of r.rows)map.set(row.hash,Float32Array.from(JSON.parse(row.embedding)))
   }catch(e){
     console.error('Could not keep search vectors in the database at STUDIO_VECTOR_URL: '+hideSecrets(e.message,[url])+'. Vectors are kept in memory.')
     client?.end().catch(()=>{})
     client=null
   }
 })()
 return {
   ready,
   get:k=>map.get(k),
   set(k,v){map.set(k,v);if(client)pending.set(k,v)},
   // Writes new vectors in batches; one that is already there is left as it is.
   save(){
     const batch=[...pending];pending.clear()
     if(!client||!batch.length)return writing
     writing=writing.then(async()=>{
       for(let at=0;at<batch.length;at+=100){
         const part=batch.slice(at,at+100),values=[space]
         const rows=part.map(([k,v],i)=>{values.push(k,'['+Array.from(v).join(',')+']');return '($1, $'+(2*i+2)+', $'+(2*i+3)+'::vector)'})
         await client.query({text:'INSERT INTO studio_passage_vectors (space, hash, embedding) VALUES '+rows.join(', ')+' ON CONFLICT (space, hash) DO NOTHING',values})
       }
     }).catch(e=>console.error('Could not save search vectors in the database: '+hideSecrets(e.message,[url])))
     return writing
   },
   async close(){await writing;await client?.end().catch(()=>{})}
 }
}
if(typeof module!=='undefined')module.exports={vectorDatabase,databaseRequest,databaseTarget,sqlShape,isReadSql,bindParams,setDatabaseDrivers,databaseDriverPins,databaseEngines}
