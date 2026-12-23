// Blind pairwise judging of two research reports per question (both orders), plus a check that cited links open.
const fs=require('fs'),key=process.env.DEEPSEEK_KEY,[A,B]=[process.argv[2]||'gptr',process.argv[3]||'studio']
const wiki=process.env.CRIT==='wiki'
const dims=wiki?['interest','organization','relevance','coverage','verifiability']:['comprehensiveness','depth','instruction_following','readability']
const rubric=wiki?'You are an experienced Wikipedia editor. Compare two encyclopedia articles written on the same topic. Score each from 1 to 10 on: interest (engaging, informative for a general reader), organization (logical structure, coherent flow, good lead section), relevance (stays focused on the topic, no padding), coverage (covers the important aspects of the topic with specific facts), verifiability (claims are supported by citations to sources listed in the article). Ignore length for its own sake. Reply in JSON: {"report_1":{"interest":n,"organization":n,"relevance":n,"coverage":n,"verifiability":n},"report_2":{...},"better":1 or 2,"reason":"one sentence"}':null
async function judge(q,first,second){
 const r=await fetch('https://api.deepseek.com/chat/completions',{method:'POST',headers:{authorization:'Bearer '+key,'content-type':'application/json'},body:JSON.stringify({model:'deepseek-v4-pro',max_tokens:6000,response_format:{type:'json_object'},messages:[
  {role:'system',content:rubric||'You are an expert reviewer of research reports. Compare two reports written for the same question. Score each from 1 to 10 on: comprehensiveness (covers every part of the question with specific facts, figures and dates), depth (analysis, comparison and reasoned conclusions rather than generic statements), instruction_following (answers exactly what was asked, stays on topic), readability (clear structure, concise, well formatted). Ignore length for its own sake. Reply in JSON: {"report_1":{"comprehensiveness":n,"depth":n,"instruction_following":n,"readability":n},"report_2":{...},"better":1 or 2,"reason":"one sentence"}'},
  {role:'user',content:(wiki?'Topic: ':'Question: ')+q+'\n\n=== Report 1 ===\n'+first+'\n\n=== Report 2 ===\n'+second}]})})
 const d=await r.json();return JSON.parse(d.choices[0].message.content)
}
async function alive(url){
 try{const r=await fetch(url,{redirect:'follow',signal:AbortSignal.timeout(15000),headers:{'user-agent':'Mozilla/5.0'}});r.body?.cancel();return r.status<400||r.status===403||r.status===429}catch{return false}
}
;(async()=>{
 const rows=[]
 for(let i=1;fs.existsSync(`${A}-${i}.json`)&&fs.existsSync(`${B}-${i}.json`);i++){
   if(process.env.ONLY&&!process.env.ONLY.split(',').includes(String(i)))continue
   const a=JSON.parse(fs.readFileSync(`${A}-${i}.json`,'utf8')),b=JSON.parse(fs.readFileSync(`${B}-${i}.json`,'utf8'))
   const [x,y]=await Promise.all([judge(a.question,a.report,b.report),judge(a.question,b.report,a.report)])
   const score={[A]:{},[B]:{}}
   for(const d of dims){score[A][d]=(x.report_1[d]+y.report_2[d])/2;score[B][d]=(x.report_2[d]+y.report_1[d])/2}
   const wins={[A]:(x.better==1)+(y.better==2),[B]:(x.better==2)+(y.better==1)}
   const links={}
   for(const [k,v] of [[A,a],[B,b]]){const urls=[...new Set([...v.report.matchAll(/\((https?:\/\/[^)\s]+)\)|(?:^|\s)(https?:\/\/[^\s)\]]+)/gm)].map(m=>(m[1]||m[2]).replace(/[.,;]+$/,'')))];const ok=(await Promise.all(urls.map(alive))).filter(Boolean).length;links[k]={cited:urls.length,open:ok}}
   const words=v=>v.report.split(/\s+/).filter(Boolean).length
   rows.push({q:i,question:a.question,score,wins,reasons:[x.reason,y.reason],links,words:{[A]:words(a),[B]:words(b)},seconds:{[A]:a.seconds,[B]:b.seconds}})
   console.log(JSON.stringify(rows.at(-1)))
 }
 const file=`judge-${A}-${B}.json`,old=fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8')).filter(r=>!rows.some(x=>x.q===r.q)):[]
 fs.writeFileSync(file,JSON.stringify([...old,...rows].sort((a,b)=>a.q-b.q),null,1))
})()
