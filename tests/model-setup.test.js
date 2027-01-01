const test=require('node:test'),assert=require('node:assert/strict')
const vm=require('node:vm'),fs=require('node:fs')
// The setup and test notices of web/workspace.js, taken by name so the rest of the page is not needed.
const source=fs.readFileSync(require.resolve('../web/workspace.js'),'utf8').replace(/\r\n/g,'\n')
const take=start=>{const at=source.indexOf(start);assert.ok(at>=0,start);return source.slice(at,source.indexOf('\n}',at)+2)}
const page=vm.createContext({models:['none'],provider:m=>m.startsWith('device:')?'On device':'OpenAI',modelFor:n=>n.model,cloudModel:m=>!m.startsWith('device:'),onlineTool:n=>n.type==='tool',hasKey:()=>false})
vm.runInContext('let setupPace=null\n'+take('function setupProgress')+'\n'+take('function autonomousServices')+'\n'+take('function testDisclosure'),page)

test('a download shows how far it is and, once its speed is known, the time left',()=>{
 const at=(done,now,phase='Downloading model.gguf')=>page.setupProgress({id:'a/model',phase,done,total:1000},now)
 assert.equal(at(100,0),'Downloading model.gguf · 10%')
 assert.equal(at(110,1000),'Downloading model.gguf · 11%')
 assert.equal(at(200,10000),'Downloading model.gguf · 20% · about 2 minutes left')
 assert.equal(at(990,89000),'Downloading model.gguf · 99% · about a minute left')
 // What an earlier download left counts as done at once, which says nothing about the speed.
 assert.equal(at(100,0,'Downloading runtime.zip'),'Downloading runtime.zip · 10%')
 assert.equal(at(600,10000),'Downloading model.gguf · 60%')
 assert.equal(at(610,20000),'Downloading model.gguf · 61% · about 7 minutes left')
 assert.equal(at(1000,90000,'Loading model'),'Loading model · 100%')
 assert.equal(page.setupProgress({phase:'Starting'}),'Starting')
})
test('test cases name only the services an agent uses, and charges only where there can be any',()=>{
 const agent=(extensions,model='device:x')=>({nodes:[{type:'agent',toolMode:'Autonomous',model,extensions}]})
 assert.equal(page.testDisclosure(agent({web:false,shell:true})),'Runs locally with fresh memory.')
 assert.match(page.testDisclosure(agent({web:true})),/web search.*Check inputs before running\.$/)
 assert.match(page.testDisclosure(agent({web:false,browser:true})),/websites the agent opens/)
 assert.match(page.testDisclosure(agent({web:false},'gpt')),/OpenAI.*Charges may apply/)
})
