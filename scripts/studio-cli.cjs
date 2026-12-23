#!/usr/bin/env node
// Command line tools for Studio project files, for git and CI.
//   node scripts/studio-cli.cjs test project.json [cases.json]   run the project's test cases; exit 1 on failures
//   node scripts/studio-cli.cjs diff old.json new.json            list what changed
//   node scripts/studio-cli.cjs format project.json [--check]     rewrite in the stable, diff-friendly layout
// Model keys come from the environment (ANTHROPIC_API_KEY, GEMINI_API_KEY, ...). AI judge cases need STUDIO_JUDGE_MODEL.
const fs=require('node:fs'),path=require('node:path')
const createWorkflow=require('../web/runtime/engine')
const {createAgent}=require('../web/runtime/remote')
const [command,...args]=process.argv.slice(2)
const read=file=>{
  const project=JSON.parse(fs.readFileSync(path.resolve(file),'utf8'))
  if(!Array.isArray(project.nodes)||!Array.isArray(project.edges))throw Error(file+' is not a Studio project.')
  return project
}
async function main(){
  if(command==='diff'&&args.length===2){
    const changes=createWorkflow.diff(read(args[0]),read(args[1]))
    console.log(changes.length?changes.map(c=>'- '+c).join('\n'):'No changes (canvas positions are ignored).')
    return 0
  }
  if(command==='format'&&args[0]){
    const text=createWorkflow.canonical(read(args[0]))
    if(args.includes('--check')){
      const same=fs.readFileSync(args[0],'utf8').replace(/\r\n/g,'\n')===text
      if(!same)console.error(args[0]+' is not formatted. Run: node scripts/studio-cli.cjs format '+args[0])
      return same?0:1
    }
    fs.writeFileSync(args[0],text)
    return 0
  }
  if(command==='test'&&args[0]){
    const project=read(args[0])
    const cases=args[1]?JSON.parse(fs.readFileSync(args[1],'utf8')):project.testCases||[]
    if(!cases.length){console.error('No test cases. Add them in Studio → Tests & limits, or pass a cases file.');return 2}
    const s=await createAgent(project,process.env).test(cases,{onResult:r=>console.log(r.status.padEnd(9)+(r.ms/1000).toFixed(1).padStart(6)+' s  '+String(r.input).replace(/\s+/g,' ').slice(0,70)+(r.reason?'  · '+r.reason:''))})
    console.log(s.passed+' passed, '+s.failed+' failed, '+(s.results.length-s.passed-s.failed)+' without expectations')
    return s.failed?1:0
  }
  console.error(fs.readFileSync(__filename,'utf8').split('\n').slice(1,6).map(l=>l.replace(/^\/\/ ?/,'')).join('\n'))
  return 2
}
main().then(code=>process.exitCode=code,e=>{console.error(e.message);process.exitCode=2})
