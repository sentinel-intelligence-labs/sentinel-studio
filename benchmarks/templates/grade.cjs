// Grades answers against the known results in data_questions.json (or QUESTIONS=general_tasks.json).
//   DEEPSEEK_KEY=... node benchmarks/templates/grade.cjs pai data
// File questions (file:"xlsx"): the answer must be correct and the tool must have produced a workbook with a chart.
// Numeric questions: a strict model grader compares each answer with the expected figures.
// Chart questions: correct when the tool produced an image file (look at the images to judge their content).
const fs=require('fs'),path=require('path'),key=process.env.DEEPSEEK_KEY
const questions=JSON.parse(fs.readFileSync(path.join(__dirname,process.env.QUESTIONS||'data_questions.json'),'utf8'))
// An .xlsx file is a zip archive; a chart is stored as xl/charts/chartN.xml, whose name appears uncompressed.
const workbookWithChart=files=>(files||[]).some(f=>/\.xlsx$/i.test(f)&&fs.existsSync(path.join(__dirname,f))&&fs.readFileSync(path.join(__dirname,f)).includes('xl/charts/chart'))
const tools=process.argv.slice(2)
async function grade(q,expected,answer,tries=3){
 try{return await gradeOnce(q,expected,answer)}catch(e){if(tries<=1)throw e;return grade(q,expected,answer,tries-1)}
}
async function gradeOnce(q,expected,answer){
 const r=await fetch('https://api.deepseek.com/chat/completions',{method:'POST',headers:{authorization:'Bearer '+key,'content-type':'application/json'},body:JSON.stringify({model:'deepseek-v4-pro',max_tokens:8000,response_format:{type:'json_object'},messages:[
  {role:'system',content:'You grade answers to questions against the known correct result. An answer is correct only if every figure and name the question asks for matches the expected result, allowing for rounding to the precision shown and for different formatting (percent vs fraction, thousands separators, month names). Extra detail is fine; a wrong or missing requested value is not. Reply in JSON: {"verdict":"correct"|"incorrect","reason":"short"}'},
  {role:'user',content:'Question: '+q+'\nExpected result: '+expected+'\nAnswer to grade:\n'+String(answer).slice(0,6000)}]})})
 return JSON.parse((await r.json()).choices[0].message.content)
}
;(async()=>{
 const rows=[]
 for(const [i,item] of questions.entries()){
   const row={q:i+1,question:item.question,expected:item.answer}
   for(const tool of tools){
     const file=path.join(__dirname,tool+'-'+(i+1)+'.json')
     if(!fs.existsSync(file)){row[tool]={verdict:'missing'};continue}
     const r=JSON.parse(fs.readFileSync(file,'utf8'))
     row[tool]=item.chart?{verdict:r.chart?'correct':'incorrect',reason:r.chart?'chart produced':'no chart',seconds:r.seconds}:{...await grade(item.question,item.answer,r.report),seconds:r.seconds}
     if(item.file==='xlsx'&&row[tool].verdict==='correct'&&!workbookWithChart(r.files))row[tool]={verdict:'incorrect',reason:'no Excel workbook with a chart',seconds:r.seconds}
   }
   rows.push(row);console.log(JSON.stringify(row))
 }
 for(const tool of tools)console.log(tool,rows.filter(r=>r[tool].verdict==='correct').length+'/'+rows.length,'correct ·',Math.round(rows.reduce((n,r)=>n+(r[tool].seconds||0),0)/rows.length)+' s average')
 fs.writeFileSync(path.join(__dirname,'grades-'+tools.join('-')+'.json'),JSON.stringify(rows,null,1))
})()
