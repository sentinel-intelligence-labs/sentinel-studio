const test=require('node:test')
const assert=require('node:assert/strict')
const {createComputer,parseKeys}=require('../web/runtime/computer')
const {runAutonomous}=require('../web/runtime/autonomy')
const createWorkflow=require('../web/runtime/engine')

// A pretend screen of 2560 × 1600 pixels that records what is done to it.
function fakeScreen(){
  const done=[],pointer={x:100,y:100}
  return {done,pointer,driver:{
    size:async()=>({w:2560,h:1600}),
    shot:async(w,h)=>{done.push(['shot',w,h]);return Buffer.from('ffd8ffe0','hex')},
    pos:async()=>({...pointer}),
    move:async(x,y)=>{done.push(['move',x,y]);Object.assign(pointer,{x,y})},
    click:async(x,y,b,n)=>{done.push(['click',x,y,b,n]);Object.assign(pointer,{x,y})},
    drag:async(x,y,x2,y2)=>{done.push(['drag',x,y,x2,y2]);Object.assign(pointer,{x:x2,y:y2})},
    scroll:async(x,y,dx,dy)=>{done.push(['scroll',x,y,dx,dy]);Object.assign(pointer,{x,y})},
    type:async t=>done.push(['type',t]),
    keys:async k=>done.push(['keys',k.join('+')]),
    close:()=>done.push(['close'])}}
}

test('the first step asks once; positions are pixels of the screenshot, mapped to the screen',async()=>{
  const s=fakeScreen(),asked=[]
  const c=createComputer({driver:s.driver,settle:0,approve:async r=>{asked.push(r);return true}})
  const shot=await c.screenshot()
  assert.equal(asked.length,1)
  assert.equal(asked[0].shell,'computer')
  assert.match(asked[0].command,/Move the mouse at any time to take over/)
  assert.match(shot.content,/1280 × 800 pixels/)
  assert.deepEqual(shot.images[0].type,'image/jpeg')
  const r=await c.click({x:640,y:400,clicks:2})
  assert.deepEqual(s.done.find(d=>d[0]==='click'),['click',1280,800,'left',2])
  assert.match(r.content,/^Double-clicked at 640, 400\. Here is the screen now/)
  await c.type({text:'Héllo 你好\nnext'});await c.key({keys:'Ctrl + S'});await c.scroll({x:10,y:10,direction:'up',amount:5})
  await c.drag({from_x:0,from_y:0,to_x:100,to_y:50})
  assert.deepEqual(s.done.filter(d=>d[0]!=='shot').slice(1),[['type','Héllo 你好\nnext'],['keys','ctrl+s'],['scroll',20,20,0,-5],['drag',0,0,200,100]])
  assert.equal(asked.length,1)
  await assert.rejects(c.click({x:1280,y:10}),/inside the latest screenshot/)
  c.close();assert.deepEqual(s.done.at(-1),['close'])
})

test('denied, unattended and taken-over runs stop using the computer',async()=>{
  let s=fakeScreen()
  let c=createComputer({driver:s.driver,settle:0,approve:async()=>false})
  assert.match((await c.screenshot()).content,/did not allow/)
  assert.equal((await c.screenshot()).denied,true)
  assert.equal(s.done.length,0)
  c=createComputer({driver:s.driver,settle:0,approve:async()=>'unattended'})
  assert.match((await c.screenshot()).content,/Nobody is chatting/)
  // The person moves the mouse: the next step is refused, and every one after it.
  s=fakeScreen()
  c=createComputer({driver:s.driver,settle:0,approve:async()=>true})
  await c.screenshot();await c.click({x:50,y:50})
  s.pointer.x+=200
  const r=await c.type({text:'more'})
  assert.equal(r.denied,true);assert.match(r.content,/moved the mouse to take over/)
  assert.match((await c.screenshot()).content,/take over/)
  assert.ok(!s.done.some(d=>d[0]==='type'))
  // Positions need a screenshot first; key names are checked.
  c=createComputer({driver:fakeScreen().driver,settle:0,approve:async()=>true})
  await assert.rejects(c.click({x:1,y:1}),/screenshot first/)
  assert.deepEqual(parseKeys('cmd+shift+4'),['meta','shift','4'])
  assert.throws(()=>parseKeys('hyper+x'),/Unknown key hyper/)
  assert.throws(()=>parseKeys(''),/one key or a combination/)
})

test('Approve for me never lets a reviewer allow the computer; Full access does',async()=>{
  const reviewed=[],asked=[]
  const approve=createWorkflow.actionApproval({mode:'Approve for me',review:async r=>{reviewed.push(r);return {allow:true}},ask:async r=>{asked.push(r);return false}})
  assert.equal(await approve({shell:'computer',command:'See this screen'}),false)
  assert.deepEqual([reviewed.length,asked.length],[0,1])
  assert.equal(await approve({shell:'bash',command:'ls'}),true)
  assert.equal(await createWorkflow.actionApproval({mode:'Full access'})({shell:'computer'}),true)
})

test('an agent allowed to use the computer gets the tools only with a model that sees',async()=>{
  const s=fakeScreen()
  const computer=createComputer({driver:s.driver,settle:0,approve:async()=>true})
  const replies=[{text:'',calls:[{id:'1',name:'computer_screenshot',input:{}}]},{text:'',calls:[{id:'2',name:'computer_click',input:{x:20,y:30}}]},{text:'Opened it.',calls:[]}]
  const seen=[],results=[]
  const result=await runAutonomous({task:'Open the report',turn:async r=>{seen.push(r.tools.map(t=>t.name));results.push(r.conversation?.at(-1));return replies.shift()},caps:{computer,vision:true}})
  assert.equal(result.answer,'Opened it.')
  assert.ok(['computer_screenshot','computer_click','computer_type','computer_key','computer_scroll','computer_drag','computer_move'].every(t=>seen[0].includes(t)))
  assert.deepEqual(s.done.find(d=>d[0]==='click'),['click',40,60,'left',1])
  const blind=[];await runAutonomous({task:'x',turn:async r=>{blind.push(r.tools.map(t=>t.name));return {text:'ok',calls:[]}},caps:{computer,vision:false}})
  assert.ok(!blind[0].some(t=>t.startsWith('computer_')))
})
