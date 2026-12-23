const test=require('node:test')
const assert=require('node:assert/strict')
const {projectToCode,codeToProject}=require('../web/runtime/project-code')

// A small part of Studio's defaults: settings each new step starts with, as text.
const defaults=t=>({input:{name:'Chat input',value:''},output:{name:'Chat output',value:''},agent:{name:'Agent',role:'',instructions:'',limit:'',calls:'3'},tool:{name:'Tool',value:''},decision:{name:'Decision',value:''},memory:{name:'Memory',value:'4'}})[t]||{}
let counter=0
const newId=()=>'00000000-0000-4000-8000-'+String(++counter).padStart(12,'0')
function sample(){
  const n=(id,type,data)=>({id,type,x:id.length*10,y:5,...defaults(type),...data})
  const nodes=[n('a1','input',{name:'Question',value:'Ask me'}),n('b22','tool',{name:'Web research',value:'Web research',results:'5'}),
    n('c333','agent',{name:'Researcher',instructions:'Find facts.\nCite them.',limit:'12000',bindings:[{from:'a1',field:'answer',label:'Question'}],foldId:'f1',foldName:'Team',expanded:false}),
    n('d4444','decision',{name:'Route',rules:[{target:'e55555',topic:'Short'},{target:'f666666',topic:'*'}]}),
    n('e55555','agent',{name:'Brief'}),n('f666666','agent',{name:'Long'}),n('g7777777','output',{name:'Answer'})]
  return {id:'p1',name:'Desk',sample:'Hello',budget:{retries:1},nodes,
    edges:[['a1','c333'],['b22','c333'],['c333','d4444'],['d4444','e55555'],['d4444','f666666'],['e55555','g7777777'],['f666666','g7777777']]}
}

test('a project reads as YAML with step names, inputs, tools and only the settings that differ from the defaults',()=>{
  const {text}=projectToCode(sample(),{defaults})
  assert.match(text,/^# Sentinel Studio workflow\./)
  assert.match(text,/\nname: Desk\nsample: Hello\nbudget:\n  retries: 1\nsteps:\n  question:\n    type: input\n    name: Question\n    value: Ask me\n/)
  assert.match(text,/\n  researcher:\n    type: agent\n    name: Researcher\n    instructions: \|-\n      Find facts\.\n      Cite them\.\n    limit: 12000\n    bindings:\n      - from: question\n        field: answer\n        label: Question\n    uses: \[web-research\]\n    from: \[question\]\n/)
  assert.match(text,/\n    rules:\n      - target: brief\n        topic: Short\n      - target: long\n        topic: "\*"\n/)
  assert.match(text,/\n  answer:\n    type: output\n    name: Answer\n    from: \[brief, long\]\n/)
  for(const hidden of [/calls:/,/role:/,/\bx:/,/foldId/,/expanded/,/c333/,/"p1"|id: p1/])assert.doesNotMatch(text,hidden)
})

test('reading the code back gives the same project, with its ids and canvas layout',()=>{
  const project=sample(),{text,keys}=projectToCode(project,{defaults})
  const back=codeToProject(text,project,{defaults,keys,newId}).project
  const sorted=p=>JSON.stringify({...p,nodes:p.nodes.map(n=>Object.fromEntries(Object.entries(n).sort())),edges:[...p.edges].sort()})
  assert.equal(sorted(back),sorted(project))
})

test('renaming, adding and removing steps in the code keeps ids where it can',()=>{
  const project=sample(),{text,keys}=projectToCode(project,{defaults})
  const edited=text.replace('name: Researcher','name: Lead researcher').replace('    limit: 12000\n','    limit: 9000\n    calls: 6\n')
    .replace(/\n  long:\n[\s\S]*?(?=\n  answer:)/,'\n  long:\n    type: agent\n    name: Long\n    from: [route]\n  editor:\n    type: agent\n    name: Editor\n    instructions: Polish it.\n    from: [long]')
    .replace('from: [brief, long]','from: [brief, editor]')
  const result=codeToProject(edited,project,{defaults,keys,newId})
  const back=result.project,find=name=>back.nodes.find(n=>n.name===name)
  assert.equal(find('Lead researcher').id,'c333')
  assert.equal(find('Lead researcher').limit,'9000')
  assert.equal(find('Lead researcher').calls,'6')
  assert.equal(find('Lead researcher').foldName,'Team')
  const editor=find('Editor')
  assert.match(editor.id,/^00000000-/)
  assert.equal(editor.x,undefined)
  assert.deepEqual([editor.calls,editor.role],['3',''])
  assert.ok(back.edges.some(([a,b])=>a==='f666666'&&b===editor.id))
  assert.ok(back.edges.some(([a,b])=>a===editor.id&&b==='g7777777'))
  assert.ok(!back.edges.some(([a,b])=>a==='f666666'&&b==='g7777777'))
  // The renamed step keeps its key, so the next render does not move the text under the cursor.
  assert.equal(result.keys.get('c333'),'researcher')
  assert.match(projectToCode(back,{defaults,keys:result.keys}).text,/\n  researcher:\n    type: agent\n    name: Lead researcher\n/)
  const removed=codeToProject(text.replace(/\n  brief:\n[\s\S]*?(?=\n  long:)/,'').replace('from: [brief, long]','from: [long]').replace(/      - target: brief\n        topic: Short\n/,''),project,{defaults,keys,newId}).project
  assert.equal(removed.nodes.length,6)
  assert.ok(!removed.edges.flat().includes('e55555'))
})

test('mistakes in the code are reported with their line',()=>{
  const project=sample(),{text,keys}=projectToCode(project,{defaults})
  const line=(code,pattern)=>code.split('\n').findIndex(l=>pattern.test(l))+1
  const check=(code,message,pattern)=>{
    try{codeToProject(code,project,{defaults,keys,newId});assert.fail('accepted')}
    catch(e){assert.match(e.message,message);if(pattern)assert.equal(e.line,line(code,pattern))}
  }
  check(text.replace('from: [brief, long]','from: [brief, lang]'),/answer takes input from “lang”, which is not a step/,/^  answer:/)
  check(text.replace('    type: output','    type: outptu'),/answer has type “outptu”\. Use one of/,/^  answer:/)
  check(text.replace('      - target: brief','      - target: briefs'),/route routes to “briefs”/,/^  route:/)
  check(text.replace('  question:\n','  question:\n   bad: [\n'),/^Line \d+: /)
  check(text.replace(/\n  long:/,'\n  2long:'),/starting with a letter/)
  check(text.replace('name: Desk\n',''),/Give the workflow a name/)
  check('just text',/Write the workflow as name: and steps:/)
  check('name: X\n',/Add steps:/)
  check(text.replace('    from: [question]\n','    from: [researcher, question]\n'),/cannot take input from itself/)
})

test('numbers and switches written plainly are stored as Studio stores them',()=>{
  const code='name: Plain\nsteps:\n  ask:\n    type: input\n  helper:\n    type: agent\n    calls: 7\n    limit: 1500\n    strict: true\n    from: ask\n'
  const {project}=codeToProject(code,null,{defaults,newId})
  const helper=project.nodes.find(n=>n.type==='agent')
  assert.deepEqual([helper.calls,helper.limit,helper.strict,helper.name],['7','1500',true,'Agent'])
  assert.equal(project.edges.length,1)
  assert.equal(project.id,undefined)
})
