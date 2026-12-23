const test=require('node:test')
const assert=require('node:assert/strict')
const {chartSpec,answerParts,chartSvg}=require('../web/runtime/chart')

const block=spec=>'```chart\n'+JSON.stringify(spec)+'\n```'
const bars={type:'bar',title:'Revenue <by> region',unit:'€ m',labels:['2024','2025'],series:[{name:'North',values:[4.1,5.3]},{name:'South',values:[3,-1]}]}

test('a chart block in an answer becomes a chart between the text parts',()=>{
  const parts=answerParts('Intro\n'+block(bars)+'\nAfter')
  assert.equal(parts.length,3)
  assert.equal(parts[0].text,'Intro\n')
  assert.deepEqual(parts[1].chart.labels,['2024','2025'])
  assert.equal(parts[2].text,'\nAfter')
  assert.deepEqual(answerParts('No charts here'),[{text:'No charts here'}])
})

test('chart blocks that are not valid stay as text',()=>{
  for(const bad of ['{not json',JSON.stringify({type:'pie',labels:['a'],series:[{values:[1]}]}),JSON.stringify({type:'bar',labels:['a','b'],series:[{values:[1]}]}),
    JSON.stringify({type:'bar',labels:['a'],series:[{values:['x']}]}),JSON.stringify({type:'line',labels:['a'],series:[{values:[null]}]})]){
    assert.equal(chartSpec(bad),null,bad)
    const text='```chart\n'+bad+'\n```'
    assert.deepEqual(answerParts(text),[{text}])
  }
  // Too many series are cut to what stays readable for colour-blind readers.
  const series=Array.from({length:6},(_,i)=>({name:'S'+i,values:[i]}))
  assert.equal(chartSpec(JSON.stringify({type:'bar',labels:['a'],series})).series.length,4)
  assert.equal(chartSpec(JSON.stringify({type:'line',labels:['a'],series})).series.length,3)
})

test('charts are drawn as escaped SVG with hover values and a data table',()=>{
  const bar=chartSvg(chartSpec(JSON.stringify(bars)))
  assert.match(bar,/^<figure class="answerChart">/)
  assert.equal((bar.match(/<path class="s\d"/g)||[]).length,4)
  assert.match(bar,/Revenue &#60;by&#62; region/)
  assert.doesNotMatch(bar,/<by>/)
  assert.match(bar,/<title>2025 · South: -1 € m<\/title>/)
  assert.match(bar,/<table><tr><th><\/th><th>North<\/th><th>South<\/th><\/tr>/)
  const line=chartSvg(chartSpec(JSON.stringify({type:'line',labels:['Jan','Feb','Mar'],series:[{name:'Users',values:[1200,null,25000]}]})))
  assert.match(line,/<path class="line s1" d="M[\d.]+ [\d.]+M[\d.]+ [\d.]+"/)
  assert.equal((line.match(/class="dot s1"/g)||[]).length,2)
  assert.match(line,/Users: 25k<\/title>/)
  assert.doesNotMatch(line,/class="s\d" x="0"/,'one series has no legend')
})
