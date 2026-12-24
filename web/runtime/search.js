// Document search for knowledge blocks. Keyword search (BM25) runs everywhere, in the browser too. Search by meaning
// adds an embedding model, which finds passages that say the same thing in other words or another language, and a
// reranker, which reads each candidate with the question and orders them. Both are llama.cpp servers: on this
// computer in desktop Studio, or the ones a deployment names in LOCAL_EMBED_URL and LOCAL_RERANK_URL.

function searchWords(s){return s.toLowerCase().normalize('NFKC').match(/[\p{L}\d]+/gu)||[]}
const conceptSets=['ticket tickets admission entry pricing price prices cost fee fees fare fares charge charges','opening hours open opens close closing schedule times time when','children child kids kid','wheelchair accessible accessibility','refund refunds refunded reimbursement return returns returned returning','delivery deliver shipping shipment','buy purchase order','car automobile vehicle','support help assistance']
const conceptsByWord=new Map(conceptSets.flatMap(set=>set.split(' ').flatMap(word=>[[word,set],[stemWord(word),set]])))
// Light English suffix folding so "returned", "returns" and "returning" match "return".
function stemWord(w){
 if(w.length<5||!/^[a-z]+$/.test(w))return w
 return w.replace(/ies$/,'y').replace(/(?<=(?:s|x|z|ch|sh))es$/,'').replace(/(?:ing|ed|ly)$/,'').replace(/([^s])s$/,'$1')
}
function relatedWord(w){return conceptsByWord.get(w)||w}
// Splits a knowledge block into passages of a few sentences. Long paragraphs and PDF pages become overlapping windows
// so one match cannot flood the model context. Labels keep the page and heading for citations: "Handbook · p. 12 · Leave".
function documentPassages(c){
 const pieces=[]
 let page='',heading=''
 for(const block of String(c.value||'').split(/\n\s*\n/)){
   let text=block.trim()
   if(!text)continue
   const marker=text.match(/^.{1,200} · (p\. \d+)\n/)
   if(marker){page=marker[1];text=text.slice(marker[0].length).trim()}
   const title=text.match(/^#{1,6}\s+(.+)/)
   if(title)heading=title[1].trim().slice(0,80)
   if(title&&!text.includes('\n'))continue
   const where=[page,heading].filter(Boolean).join(' · ')
   if(text.length<=900){pieces.push({text,where});continue}
   const sentences=text.split(/(?<=[.!?])\s+/).flatMap(s=>s.length>800?s.match(/[^]{1,800}(?:\s|$)|[^]{1,800}/g):[s])
   let current=[]
   for(const s of sentences){
     if(current.length&&current.join(' ').length+s.length>700){
       pieces.push({text:current.join(' '),where})
       current=current.slice(-1).filter(last=>last.length<300)
     }
     current.push(s.trim())
   }
   if(current.length)pieces.push({text:current.join(' '),where})
 }
 return pieces.filter(p=>p.text).map((p,i)=>({text:p.text,source:c.name+' · '+(p.where?p.where+' · ':'')+(i+1)}))
}
// The passages of every knowledge block in a list of attached blocks.
function knowledgePassages(list){return list.filter(c=>c.type==='knowledge').flatMap(documentPassages)}
// Whether an agent's knowledge is searched by meaning: any of its knowledge blocks set to it.
function searchesByMeaning(list){return list.some(c=>c.type==='knowledge'&&c.search==='meaning')}

// BM25 ranking of passages: exact word forms score fully; related words from the concept groups add a smaller boost.
// Returns the passages that match at all, best first, with their scores and their place in the list.
function keywordRanking(passages,q){
 const stop=new Set(searchWords('a an the how much i is do does to for me of what in it can are you and my on at about have has had be was were would could should will please there we your'))
 const terms=[...new Set(searchWords(q).filter(w=>!stop.has(w)).map(stemWord))].slice(0,80)
 const scored=passages.map((p,index)=>{
   const tokens=searchWords(p.text).map(stemWord),counts=new Map()
   for(const t of tokens)counts.set(t,(counts.get(t)||0)+1)
   const concepts=new Set(tokens.map(relatedWord))
   return {passage:p,index,length:tokens.length||1,weights:terms.map(w=>counts.get(w)||(concepts.has(relatedWord(w))?0.65:0))}
 })
 const average=scored.reduce((n,p)=>n+p.length,0)/(scored.length||1)
 const idf=terms.map((_,i)=>{const n=scored.filter(p=>p.weights[i]).length;return Math.log(1+(scored.length-n+0.5)/(n+0.5))})
 for(const p of scored)p.score=p.weights.reduce((total,f,i)=>total+idf[i]*f*2.2/(f+1.2*(0.25+0.75*p.length/average)),0)
 return scored.filter(s=>s.score>0).sort((a,b)=>b.score-a.score).map(({passage,index,score})=>({...passage,score,index}))
}
// The three best keyword matches.
function keywordSearch(passages,q){return keywordRanking(passages,q).slice(0,3).map(({text,source,score})=>({text,source,score}))}

// How many passages search by meaning returns, and which count as answers. The reranker gives a probability that a
// passage answers the question. It orders passages well, but a real answer phrased differently can score 0.02 while
// unrelated passages score near 0.00001, so a passage counts when it scores at least a tenth of the best one and
// above a small floor.
const meaningLimit=4,meaningFloor=0.003
// The reranker reads this many candidates, the same in Studio and every deployment so both find the same passages.
const rerankCount=12
// Hybrid search: the keyword ranking and the embedding ranking are merged by reciprocal rank fusion, so a passage near
// the top of either becomes a candidate, and the reranker orders the best few. models is meaningModels(env).
async function knowledgeSearch(passages,q,models,{signal}={}){
 if(!passages.length||!String(q).trim())return []
 const [question,vectors]=await Promise.all([models.query(q,signal),models.embed(passages.map(p=>p.text),signal)])
 const keyword=keywordRanking(passages,q).map(p=>p.index)
 const closeness=vectors.map(v=>v.reduce((sum,x,i)=>sum+x*question[i],0))
 const semantic=passages.map((_,i)=>i).sort((a,b)=>closeness[b]-closeness[a])
 const fused=new Map()
 for(const ranking of [keyword,semantic])ranking.slice(0,50).forEach((i,rank)=>fused.set(i,(fused.get(i)||0)+1/(60+rank)))
 const candidates=[...fused].sort((a,b)=>b[1]-a[1]).slice(0,rerankCount).map(([i])=>i)
 const scores=await models.rerank(q,candidates.map(i=>passages[i].text),signal)
 return candidates.map((i,k)=>({text:passages[i].text,source:passages[i].source,score:scores[k]}))
   .sort((a,b)=>b.score-a.score).filter((p,i,all)=>p.score>=Math.max(meaningFloor,all[0].score/10)).slice(0,meaningLimit)
}

// The embedding and reranking servers. Desktop Studio passes env.searchUrls, which starts its own; a deployment sets
// LOCAL_EMBED_URL and LOCAL_RERANK_URL to llama.cpp servers. cache keeps passage vectors by a hash of their text, so a
// document is read once: a Map, or Studio's store in the data folder (get, set and an optional save).
function meaningModels(env,cache=new Map()){
 async function post(kind,path,body,signal){
   const urls=typeof env.searchUrls==='function'?await env.searchUrls(signal):{embed:env.LOCAL_EMBED_URL,rerank:env.LOCAL_RERANK_URL}
   if(!urls[kind])throw Error('Set '+(kind==='embed'?'LOCAL_EMBED_URL':'LOCAL_RERANK_URL')+' to a llama.cpp server to search documents by meaning.')
   const response=await fetch(String(urls[kind]).replace(/\/+$/,'')+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),redirect:'error',
     signal:AbortSignal.any([...(signal?[signal]:[]),AbortSignal.timeout(300000)])})
   if(!response.ok)throw Error('The '+(kind==='embed'?'embedding':'reranking')+' server did not answer (HTTP '+response.status+').')
   return response.json()
 }
 const vectorsOf=data=>(data?.data||[]).sort((a,b)=>a.index-b.index).map(d=>Float32Array.from(d.embedding))
 const hash=text=>require('node:crypto').createHash('sha256').update(text).digest('hex')
 return {
   // Vectors for passages, from the cache or the server in batches.
   async embed(texts,signal){
     const keys=texts.map(hash),missing=[...new Set(keys)].filter(k=>!cache.get(k))
     const byKey=new Map(keys.map((k,i)=>[k,texts[i]]))
     for(let at=0;at<missing.length;at+=32){
       const batch=missing.slice(at,at+32)
       vectorsOf(await post('embed','/v1/embeddings',{input:batch.map(k=>byKey.get(k))},signal)).forEach((v,i)=>cache.set(batch[i],v))
     }
     if(missing.length)cache.save?.()
     return keys.map(k=>cache.get(k))
   },
   // The question's vector. The embedding model is told what the search is for; passages go in as they are.
   async query(text,signal){
     return vectorsOf(await post('embed','/v1/embeddings',{input:['Instruct: Given a question, retrieve passages that answer it\nQuery: '+String(text).slice(0,4000)]},signal))[0]
   },
   // How well each passage answers the question, from 0 to 1, in the order given.
   async rerank(query,texts,signal){
     if(!texts.length)return []
     const data=await post('rerank','/v1/rerank',{query:String(query).slice(0,4000),documents:texts},signal)
     const scores=new Array(texts.length).fill(0)
     for(const r of data?.results||[])scores[r.index]=Number(r.relevance_score)||0
     return scores
   }
 }
}
if(typeof module!=='undefined')module.exports={searchWords,stemWord,documentPassages,knowledgePassages,searchesByMeaning,keywordRanking,keywordSearch,knowledgeSearch,meaningModels}
