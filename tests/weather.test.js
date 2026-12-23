const test=require('node:test')
const assert=require('node:assert/strict')
const createWorkflow=require('../web/runtime/engine')
function weather(){
 const nodes=['input','agent','output','tool'].map((type,i)=>({id:String(i),name:type,type}))
 nodes[1].model='device:Qwen/Qwen3.5-2B'
 nodes[3].value='Weather'
 const flow=createWorkflow({nodes,edges:[['0','1'],['1','2'],['3','1']]})
 return async(q,generate=async r=>r.passages)=>(await flow.execute(q,new Map(),{signal:new AbortController().signal,generate}).next()).value.answer
}
test('weather resolves conversational cities before calling the forecast service',async t=>{
 const ask=weather(),cities=[]
 t.mock.method(global,'fetch',async url=>{
   const u=new URL(url)
   if(u.hostname==='geocoding-api.open-meteo.com'){
     const name=u.searchParams.get('name')
     cities.push(name)
     return Response.json({results:[{name,country:'United States',country_code:'US',latitude:4,longitude:5},{name,country:'United Kingdom',country_code:'GB',latitude:51,longitude:-2}]})
   }
   return Response.json({current:{temperature_2m:8,wind_speed_10m:13,weather_code:3},daily:{temperature_2m_min:[2,3],temperature_2m_max:[9,12],precipitation_probability_max:[0,60]}})
 })
 // The first match is in the United States, so the reply uses Fahrenheit and mph.
 assert.match(await ask('how is the weather is bristol today?'),/8 °F.*overcast.*13 mph\nToday: 2 to 9 °F.*0%/)
 assert.match(await ask("What's the weather like in Bristol, UK tomorrow?"),/United Kingdom\nTomorrow: 3 to 12 °C.*60%/)
 await ask('New York')
 await ask('Weather today in S\u00e3o Paulo?')
 await ask('Will it rain in Cape Town tomorrow?')
 assert.deepEqual(cities,['bristol','Bristol','New York','S\u00e3o Paulo','Cape Town'])
})
test('weather prompts directly when the city is missing or unknown',async t=>{
 // The model may prepare the tool input (here it finds no place), but must not explain a failed lookup.
 const ask=weather(),generate=async r=>r.json?.name==='tool_inputs'?'{"tool1":{"places":[],"when":"today","units":"default"}}':assert.fail('Do not ask a model to explain a failed lookup')
 const fetch=t.mock.method(global,'fetch',async()=>Response.json({}))
 assert.match(await ask('What can you help me with?',generate),/Bristol/)
 assert.match(await ask('How is the weather today?',generate),/Which city/)
 assert.match(await ask('Weather near me?',generate),/Which city/)
 assert.equal(fetch.mock.callCount(),0)
 assert.match(await ask('Weather in Nowhereville?',generate),/city and country/)
 assert.equal(fetch.mock.callCount(),1)
})
