// Studio picks its data folder when loaded; tests never use the real one.
const studioData=require('node:fs').mkdtempSync(require('node:path').join(require('node:os').tmpdir(),'studio-test-'))
process.env.STUDIO_DATA=studioData
process.on('exit',()=>require('node:fs').rmSync(studioData,{recursive:true,force:true}))
const test=require('node:test')
const assert=require('node:assert/strict')
const http=require('node:http')
const {Readable}=require('node:stream')
const {documentPassages,knowledgeSearch,meaningModels,searchesByMeaning}=require('../web/runtime/search')
const createWorkflow=require('../web/runtime/engine')
const {deploymentSpec,createAgent}=require('../web/runtime/remote')

const handbook={type:'knowledge',name:'Handbook',value:'# Leave\n\nEmployees receive 25 days of paid annual leave.\n\n# Remote work\n\nYou may work from home up to three days a week.\n\n# Parking\n\nThe garage costs 5 euros per day.'}
const passages=documentPassages(handbook)
// Stand-in models: each passage's vector points along its topic, and the question's along the topic it means.
const topics={holiday:0,leave:0,home:1,thuiswerken:1,garage:2,parking:2}
const axis=text=>{const v=new Float32Array(3);for(const [word,i] of Object.entries(topics))if(text.toLowerCase().includes(word))v[i]=1;return v}
const fake=(scores={})=>({calls:[],
  async embed(texts){this.calls.push(['embed',texts.length]);return texts.map(axis)},
  async query(q){return axis(q)},
  async rerank(q,texts){this.calls.push(['rerank',texts.length]);return texts.map(t=>scores[t.split(' ')[0]]??(axis(q).some((x,i)=>x&&axis(t)[i])?0.9:0.00001))}})

test('search by meaning finds a passage that shares no words with the question',async()=>{
  const [hit,...rest]=await knowledgeSearch(passages,'Mag ik thuiswerken?',fake())
  assert.match(hit.text,/work from home/)
  assert.match(hit.source,/^Handbook · Remote work · \d+$/)
  assert.deepEqual(rest,[])
})

test('search by meaning keeps answers that score low but near the best, and returns nothing for unrelated questions',async()=>{
  // A real answer can score 0.02; passages far below the best one are dropped.
  const low=await knowledgeSearch(passages,'How many holiday days?',fake({Employees:0.02,You:0.001,The:0.0001}))
  assert.deepEqual(low.map(p=>p.text.split(' ')[0]),['Employees'])
  assert.deepEqual(await knowledgeSearch(passages,'Who won the football match?',fake()),[])
  assert.deepEqual(await knowledgeSearch([],'anything',fake()),[])
})

test('the reranker reads at most twelve candidates from the keyword and meaning rankings',async()=>{
  const many=documentPassages({type:'knowledge',name:'Notes',value:Array.from({length:40},(_,i)=>'Note '+i+' about the garage.').join('\n\n')})
  const models=fake()
  await knowledgeSearch(many,'parking garage',models)
  assert.deepEqual(models.calls.find(c=>c[0]==='rerank'),['rerank',12])
})

test('a knowledge block sets its passage size and overlap; without them passages stay as they were',async()=>{
  const sentence=i=>'Rule '+i+' says the team keeps the office tidy and calm.'
  const text=Array.from({length:60},(_,i)=>sentence(i)).join(' ')
  const plain=documentPassages({type:'knowledge',name:'Rules',value:text})
  assert.ok(plain.every(p=>p.text.length<=760))
  // The default repeats the last sentence of the window before.
  assert.equal(plain[1].text.split('. ')[0]+'.',plain[0].text.split('. ').pop())
  const big=documentPassages({type:'knowledge',name:'Rules',value:text,chunkSize:'1500',chunkOverlap:'0'})
  assert.ok(big.length<plain.length)
  assert.ok(big.every(p=>p.text.length<=1500))
  assert.ok(!big[1].text.startsWith(big[0].text.split('. ').pop().replace(/\.$/,'')))
  // Overlap repeats as many whole sentences as fit.
  const overlapping=documentPassages({type:'knowledge',name:'Rules',value:text,chunkSize:600,chunkOverlap:130})
  const tail=overlapping[0].text.split(/(?<=\.) /).slice(-2).join(' ')
  assert.ok(overlapping[1].text.startsWith(tail))
  // Out-of-range settings are kept within limits: 200 to 3,000 characters, overlap at most half.
  assert.ok(documentPassages({type:'knowledge',name:'Rules',value:text,chunkSize:10}).every(p=>p.text.length<=300))
  // Try a search asks for each passage's scores.
  const [hit]=await knowledgeSearch(passages,'Where can I park? garage',fake(),{details:true})
  assert.deepEqual(Object.keys(hit.scores),['keywords','meaning','reranker'])
  assert.ok(hit.scores.keywords>0&&hit.scores.meaning===1&&hit.scores.reranker===0.9)
  assert.equal((await knowledgeSearch(passages,'garage',fake()))[0].scores,undefined)
})

test('search vectors can live in PostgreSQL with pgvector, so a restart does not read documents again',async t=>{
  const {setDatabaseDrivers,vectorDatabase}=require('../web/runtime/database')
  t.after(()=>setDatabaseDrivers(null))
  // A stand-in for the pg driver that keeps one table in memory.
  const table=new Map(),statements=[]
  class Client{
    constructor(options){this.options=options}
    async connect(){if(/refuse/.test(this.options.connectionString))throw Error('connection refused to '+this.options.connectionString)}
    async end(){}
    async query(q){
      const text=typeof q==='string'?q:q.text,values=q.values||[]
      statements.push(text.split(' ').slice(0,3).join(' '))
      if(/^SELECT hash/.test(text))return {rows:[...table].filter(([k])=>k.startsWith(values[0]+'|')).map(([k,e])=>({hash:k.split('|')[1],embedding:e}))}
      if(/^INSERT/.test(text)){for(let i=1;i<values.length;i+=2){const k=values[0]+'|'+values[i];if(!table.has(k))table.set(k,values[i+1])}}
      return {rows:[]}
    }
  }
  setDatabaseDrivers(async name=>{assert.equal(name,'pg');return {Client}})
  let embedded=0
  const server=http.createServer((req,res)=>{let body='';req.on('data',c=>body+=c);req.on('end',()=>{const {input}=JSON.parse(body);embedded+=input.length;res.end(JSON.stringify({data:input.map((_,index)=>({index,embedding:[0.5,0.25,index]}))}))})})
  await new Promise(r=>server.listen(0,'127.0.0.1',r))
  t.after(()=>server.close())
  const env={LOCAL_EMBED_URL:'http://127.0.0.1:'+server.address().port}
  const first=vectorDatabase('postgres://db/one',env.LOCAL_EMBED_URL)
  await meaningModels(env,first).embed(['alpha','beta'])
  await first.save()
  assert.equal(embedded,2)
  assert.ok(statements.includes('CREATE EXTENSION IF')&&statements.includes('CREATE TABLE IF'))
  assert.equal(table.size,2)
  assert.match([...table.values()][0],/^\[0.5,0.25,0\]$/)
  // After a restart the vectors come from the database; only the new passage is read.
  const second=vectorDatabase('postgres://db/one',env.LOCAL_EMBED_URL)
  const [alpha]=await meaningModels(env,second).embed(['alpha','gamma'])
  assert.deepEqual(Array.from(alpha),[0.5,0.25,0])
  assert.equal(embedded,3)
  await second.close()
  // Another embedding server keeps its own vectors.
  await meaningModels(env,vectorDatabase('postgres://db/one','http://other:8091')).embed(['alpha'])
  assert.equal(embedded,4)
  // A database that cannot be used leaves vectors in memory, with one message that hides the address.
  const errors=[],log=console.error
  console.error=m=>errors.push(m)
  try{
    const memory=vectorDatabase('postgres://user:secret@refuse/db',env.LOCAL_EMBED_URL)
    await meaningModels(env,memory).embed(['delta'])
    await memory.save()
  }finally{console.error=log}
  assert.equal(errors.length,1)
  assert.match(errors[0],/STUDIO_VECTOR_URL.*kept in memory/)
  assert.doesNotMatch(errors[0],/secret/)
})

test('meaning models batch and cache passage vectors and tell the embedding model what a question is for',async t=>{
  const seen=[]
  const server=http.createServer(async(req,res)=>{
    let body='';for await(const c of req)body+=c
    const data=JSON.parse(body);seen.push([req.url,data])
    res.setHeader('Content-Type','application/json')
    if(req.url==='/v1/embeddings')return res.end(JSON.stringify({data:data.input.map((t,index)=>({index,embedding:[t.length,1,0]})).reverse()}))
    res.end(JSON.stringify({results:data.documents.map((d,index)=>({index,relevance_score:d.length/100})).reverse()}))
  })
  await new Promise(r=>server.listen(0,'127.0.0.1',r))
  t.after(()=>server.close())
  const url='http://127.0.0.1:'+server.address().port,cache=new Map()
  const models=meaningModels({LOCAL_EMBED_URL:url,LOCAL_RERANK_URL:url+'/'},cache)
  const texts=Array.from({length:40},(_,i)=>'passage '+i)
  const vectors=await models.embed(texts)
  assert.equal(vectors.length,40)
  assert.deepEqual([...vectors[12]],['passage 12'.length,1,0])
  assert.deepEqual(seen.map(([u,d])=>[u,d.input.length]),[['/v1/embeddings',32],['/v1/embeddings',8]])
  await models.embed(texts.slice(0,5))
  assert.equal(seen.length,2,'cached vectors are not asked for again')
  await models.query('Where do I park?')
  assert.match(seen.at(-1)[1].input[0],/^Instruct: .+\nQuery: Where do I park\?$/)
  assert.deepEqual(await models.rerank('q',['ab','abcd']),[0.02,0.04])
  await assert.rejects(meaningModels({}).query('x'),/Set LOCAL_EMBED_URL/)
})

test('an agent whose knowledge is searched by meaning uses the matches found for it',async()=>{
  const long={...handbook,value:handbook.value+'\n\n'+Array.from({length:80},(_,i)=>'Background '+i+' about the company history.').join('\n\n'),search:'meaning'}
  const project={nodes:[{id:'1',type:'input',name:'Chat input'},{id:'2',type:'agent',name:'Helper',model:'Local search'},{id:'3',type:'output',name:'Chat output'},{id:'4',...long}],edges:[['1','2'],['2','3'],['4','2']]}
  const asked=[]
  const searchDocuments=async(list,q)=>{asked.push([list.length,q]);return [{text:'You may work from home up to three days a week.',source:'Handbook · Remote work · 2',score:0.9}]}
  const run=createWorkflow(project).execute('Mag ik thuiswerken?',new Map(),{signal:AbortSignal.timeout(5000),searchDocuments})
  const {value}=await run.next()
  assert.match(value.answer,/work from home.*\[Handbook · Remote work · 2\]/)
  assert.deepEqual(asked,[[documentPassages(long).length,'Mag ik thuiswerken?']])
  // Without a place to run the models, the run says so rather than falling back to keywords.
  await assert.rejects(createWorkflow(project).execute('Mag ik thuiswerken?',new Map(),{signal:AbortSignal.timeout(5000)}).next(),/Search by meaning is not available here/)
})

test('a deployment keeps the search setting and asks for the embedding and reranking servers',async()=>{
  const project={nodes:[{id:'1',type:'input',name:'Chat input'},{id:'2',type:'agent',name:'Helper',model:'Local search'},{id:'3',type:'output',name:'Chat output'},{id:'4',...handbook,search:'meaning'}],edges:[['1','2'],['2','3'],['4','2']]}
  const spec=deploymentSpec(project)
  assert.ok(searchesByMeaning(spec.project.nodes))
  assert.deepEqual(spec.requirements,['LOCAL_EMBED_URL','LOCAL_RERANK_URL'])
  assert.deepEqual(deploymentSpec({...project,nodes:project.nodes.map(n=>({...n,search:undefined}))}).requirements,[])
  // Desktop Studio passes its own search for deployments on this computer.
  const agent=createAgent(project,{LOCAL_EMBED_URL:'x',LOCAL_RERANK_URL:'x',searchDocuments:async()=>[{text:'The garage costs 5 euros per day.',source:'Handbook · Parking · 3',score:1}]})
  assert.match((await agent.chat('Where can I leave my car?')).answer,/garage costs 5 euros/)
})

test('the editor server checks search requests and the team edition refuses them',async()=>{
  const handle=require('../server')
  const host='127.0.0.1:'+(process.env.PORT||4180)
  const send=async(payload,team)=>{
    const req=Object.assign(Readable.from([JSON.stringify(payload)]),{method:'POST',url:'/search',headers:{host,origin:team||'http://'+host,'content-type':'application/json'},socket:{remoteAddress:'127.0.0.1'}})
    const result={}
    await handle(req,{writeHead(status){result.status=status},end(body){result.data=JSON.parse(body)},on(){}},team)
    return result
  }
  assert.deepEqual(await send({passages:'notes',query:'q'}),{status:400,data:{error:'Check the passages and the question.'}})
  assert.deepEqual(await send({passages:[{text:'a',source:'b'}],query:7}),{status:400,data:{error:'Check the passages and the question.'}})
  assert.equal((await send({passages:[],query:'q'},'https://team.example')).data.error,'Use Studio on your computer to search documents by meaning.')
})
