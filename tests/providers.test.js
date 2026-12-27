// Studio picks its data folder when loaded; tests never use the real one.
const studioData=require('node:fs').mkdtempSync(require('node:path').join(require('node:os').tmpdir(),'studio-test-'))
process.env.STUDIO_DATA=studioData
process.on('exit',()=>require('node:fs').rmSync(studioData,{recursive:true,force:true}))
const test=require('node:test')
const assert=require('node:assert/strict')
const {Readable}=require('node:stream')
const {chatCompletion,deploymentSpec,generateForServer}=require('../web/runtime/remote')
const createWorkflow=require('../web/runtime/engine')
const handle=require('../server')

const base={instructions:'Be brief',input:'Hello',passages:'Text',history:[['one','two']]}
const claudeReply=(extra={})=>Response.json({content:[{type:'thinking',thinking:''},{type:'text',text:'Hi'},{type:'text',text:' there'}],stop_reason:'end_turn',usage:{input_tokens:5,output_tokens:2},...extra})

test('Claude requests use the Messages API shape without temperature',async t=>{
  const mock=t.mock.method(globalThis,'fetch',async()=>claudeReply())
  const result=await chatCompletion({...base,provider:'Anthropic',model:'claude-opus-5-5',temperature:0.3,limit:500},'secret',AbortSignal.timeout(1000))
  assert.equal(result.answer,'Hi there')
  assert.deepEqual(result.usage,{input_tokens:5,output_tokens:2})
  const [url,options]=mock.mock.calls[0].arguments
  assert.equal(url,'https://api.anthropic.com/v1/messages')
  assert.equal(options.headers['x-api-key'],'secret')
  assert.equal(options.headers['anthropic-version'],'2026-10-21')
  assert.equal(options.headers['anthropic-beta'],'server-side-fallback-2026-07-01')
  assert.equal(options.headers.Authorization,undefined)
  const body=JSON.parse(options.body)
  assert.equal(body.temperature,undefined)
  assert.match(body.system,/Be brief/)
  assert.deepEqual(body.messages.map(m=>m.role),['user','assistant','user'])
  assert.match(body.messages.at(-1).content,/Hello.*Text/s)
  // Thinking headroom on top of the requested visible output, and low effort for short control replies.
  assert.equal(body.max_tokens,4596)
  assert.deepEqual(body.output_config,{effort:'low'})
  assert.equal(body.fallbacks,'default')
})

test('Claude structured output drops schema limits it does not accept',async t=>{
  const mock=t.mock.method(globalThis,'fetch',async()=>claudeReply({content:[{type:'text',text:'{}'}]}))
  const schema={type:'object',properties:{minimum:{type:'integer',minimum:1,maximum:3},list:{type:'array',minItems:2,maxItems:3,items:{type:'string',maxLength:9,enum:['a','b']}}},required:['minimum','list'],additionalProperties:false}
  await chatCompletion({...base,provider:'Anthropic',model:'claude-opus-5-5',json:{name:'x',schema}},'k',AbortSignal.timeout(1000))
  assert.deepEqual(JSON.parse(mock.mock.calls[0].arguments[1].body).output_config.format.schema,
    {type:'object',properties:{minimum:{type:'integer'},list:{type:'array',items:{type:'string',enum:['a','b']}}},required:['minimum','list'],additionalProperties:false})
})

test('older Claude models get no fallback, effort or thinking headroom',async t=>{
  const mock=t.mock.method(globalThis,'fetch',async()=>claudeReply())
  await chatCompletion({...base,provider:'Anthropic',model:'claude-haiku-4-5',limit:300},'k',AbortSignal.timeout(1000))
  const [,options]=mock.mock.calls[0].arguments
  const body=JSON.parse(options.body)
  assert.equal(body.max_tokens,300)
  assert.equal(body.fallbacks,undefined)
  assert.equal(body.output_config,undefined)
  assert.equal(options.headers['anthropic-beta'],undefined)
})

test('Claude refusals and truncated answers produce clear errors',async t=>{
  t.mock.method(globalThis,'fetch',async()=>claudeReply({content:[],stop_reason:'refusal'}))
  await assert.rejects(chatCompletion({...base,provider:'Anthropic',model:'claude-sonnet-5-5'},'k',AbortSignal.timeout(1000)),/declined/)
  t.mock.method(globalThis,'fetch',async()=>claudeReply({content:[{type:'thinking',thinking:''}],stop_reason:'max_tokens'}))
  await assert.rejects(chatCompletion({...base,provider:'Anthropic',model:'claude-sonnet-5-5'},'k',AbortSignal.timeout(1000)),/output limit/)
})

test('Gemini uses its OpenAI-compatible endpoint with room for thinking',async t=>{
  const mock=t.mock.method(globalThis,'fetch',async()=>Response.json({choices:[{message:{content:'Ok'}}]}))
  const result=await chatCompletion({...base,provider:'Gemini',model:'gemini-test'},'g',AbortSignal.timeout(1000))
  assert.equal(result.answer,'Ok')
  const [url,options]=mock.mock.calls[0].arguments
  assert.equal(url,'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions')
  assert.equal(options.headers.Authorization,'Bearer g')
  assert.equal(JSON.parse(options.body).max_tokens,8192)
})

test('DeepSeek uses its OpenAI-compatible endpoint, tool calling and JSON mode',async t=>{
  const mock=t.mock.method(globalThis,'fetch',async()=>Response.json({choices:[{message:{content:'{"pass":true,"reason":"ok"}'}}]}))
  const schema={type:'object',properties:{pass:{type:'boolean'}},required:['pass']}
  await chatCompletion({...base,provider:'DeepSeek',model:'deepseek-flash',json:{name:'verdict',schema}},'d',AbortSignal.timeout(1000))
  const [url,options]=mock.mock.calls[0].arguments,body=JSON.parse(options.body)
  assert.equal(url,'https://api.deepseek.com/chat/completions')
  assert.equal(options.headers.Authorization,'Bearer d')
  assert.deepEqual(body.response_format,{type:'json_object'})
  assert.equal(body.max_tokens,1200+16384,'room to reason before answering')
  assert.match(body.messages[0].content,/JSON object that matches this schema/)
  await chatCompletion({...base,provider:'DeepSeek',model:'deepseek-flash',tools:[{id:1,description:'Search'}]},'d',AbortSignal.timeout(1000))
  assert.equal(JSON.parse(mock.mock.calls[1].arguments[1].body).tools[0].function.name,'tool_1')
  const workflow=createWorkflow({nodes:[],edges:[]})
  assert.equal(workflow.provider('deepseek:deepseek-v4-pro'),'DeepSeek')
  assert.equal(workflow.modelId('deepseek:deepseek-v4-pro'),'deepseek-v4-pro')
  const project={name:'D',nodes:[{id:'i',type:'input',name:'In'},{id:'a',type:'agent',name:'A',model:'deepseek:deepseek-flash'},{id:'o',type:'output',name:'Out'}],edges:[['i','a'],['a','o']]}
  assert.deepEqual(deploymentSpec(project).requirements,['DEEPSEEK_API_KEY'])
})

test('provider errors keep status for safe mapping and hide upstream text',async t=>{
  t.mock.method(globalThis,'fetch',async()=>Response.json({error:{message:'invalid x-api-key private-data'}},{status:401}))
  await assert.rejects(chatCompletion({...base,provider:'Anthropic',model:'claude-opus-5-5'},'k',AbortSignal.timeout(1000)),e=>e.status===401)
  // The standalone runtime reports a generic message only.
  await assert.rejects(generateForServer({ANTHROPIC_API_KEY:'k'},{...base,provider:'Anthropic',model:'claude-opus-5-5'},AbortSignal.timeout(1000)),e=>e.message==='Provider rejected request')
})

test('editor server routes Claude requests and maps authentication failures',async t=>{
  const host='127.0.0.1:'+(process.env.PORT||4180)
  const send=async payload=>{
    const req=Object.assign(Readable.from([JSON.stringify(payload)]),{method:'POST',url:'/generate',headers:{host,origin:'http://'+host,'content-type':'application/json'}})
    const result={}
    await handle(req,{writeHead(status){result.status=status},end(body){result.data=JSON.parse(body)},on(){}})
    return result
  }
  t.mock.method(globalThis,'fetch',async()=>claudeReply())
  assert.deepEqual(await send({...base,provider:'Anthropic',model:'claude-opus-5-5',key:'k'}),{status:200,data:{answer:'Hi there',usage:{input:5,output:2}}})
  t.mock.method(globalThis,'fetch',async()=>Response.json({type:'error',error:{type:'authentication_error',message:'private-data'}},{status:401}))
  const failed=await send({...base,provider:'Anthropic',model:'claude-opus-5-5',key:'k'})
  assert.equal(failed.status,502)
  assert.match(failed.data.error,/Authentication failed/)
  assert.ok(!failed.data.error.includes('private-data'))
  // A retired model: only the replacement's ID from the provider's text is passed on.
  t.mock.method(globalThis,'fetch',async()=>Response.json([{error:{code:404,message:'This model models/gemini-old is no longer available to new users private-data. Please update your code to use models/gemini-4-carbon for the latest features.',status:'NOT_FOUND'}}],{status:404}))
  const retired=await send({...base,provider:'Gemini',model:'gemini-old',key:'k'})
  assert.equal(retired.status,502)
  assert.equal(retired.data.error,'Gemini (404) · gemini-old is unavailable for this request. Gemini suggests gemini-4-carbon. Choose it in Models.')
})

test('new providers map from model prefixes, count as cloud and declare server keys',()=>{
  const nodes=[{id:'i',type:'input',name:'In'},{id:'a',type:'agent',name:'Claude agent',model:'claude:claude-opus-5-5'},{id:'b',type:'agent',name:'Gemini agent',model:'gemini:gemini-test'},{id:'o',type:'output',name:'Out'}]
  const project={name:'Mixed',nodes,edges:[['i','a'],['a','b'],['b','o']]}
  const workflow=createWorkflow(project)
  assert.equal(workflow.provider('claude:claude-opus-5-5'),'Anthropic')
  assert.equal(workflow.modelId('gemini:gemini-test'),'gemini-test')
  assert.deepEqual(deploymentSpec(project).requirements.sort(),['ANTHROPIC_API_KEY','GEMINI_API_KEY'])
  assert.throws(()=>createWorkflow({...project,nodes:nodes.map(n=>n.id==='a'?{...n,noCloud:true}:n)}).plan(),/cannot use cloud models/)
  assert.throws(()=>deploymentSpec({...project,nodes:nodes.map(n=>n.id==='b'?{...n,model:'gemini:AIzaSyExample'}:n)}),/Never use a key/)
})

const sse=frames=>new Response(frames.map(f=>'data: '+(typeof f==='string'?f:JSON.stringify(f))+'\n\n').join(''),{headers:{'content-type':'text/event-stream'}})
test('Claude streams text deltas and rebuilds usage and stop reason',async t=>{
  const mock=t.mock.method(globalThis,'fetch',async()=>sse([
    {type:'message_start',message:{usage:{input_tokens:7}}},
    {type:'content_block_start',index:0,content_block:{type:'thinking',thinking:''}},
    {type:'content_block_delta',index:1,delta:{type:'text_delta',text:'Hel'}},
    {type:'content_block_delta',index:1,delta:{type:'text_delta',text:'lo'}},
    {type:'message_delta',delta:{stop_reason:'end_turn'},usage:{output_tokens:3}},
    {type:'message_stop'}
  ]))
  const parts=[]
  const result=await chatCompletion({...base,provider:'Anthropic',model:'claude-opus-5-5'},'k',AbortSignal.timeout(1000),undefined,t=>parts.push(t))
  assert.deepEqual(parts,['Hel','lo'])
  assert.equal(result.answer,'Hello')
  assert.deepEqual(result.usage,{input_tokens:7,output_tokens:3})
  assert.equal(JSON.parse(mock.mock.calls[0].arguments[1].body).stream,true)
  t.mock.method(globalThis,'fetch',async()=>sse([{type:'content_block_delta',delta:{type:'text_delta',text:'x'}},{type:'message_delta',delta:{stop_reason:'refusal'}}]))
  await assert.rejects(chatCompletion({...base,provider:'Anthropic',model:'claude-opus-5-5'},'k',AbortSignal.timeout(1000),undefined,()=>{}),/declined/)
})
test('OpenAI-compatible providers stream chat deltas until DONE',async t=>{
  t.mock.method(globalThis,'fetch',async()=>sse([{choices:[{delta:{role:'assistant'}}]},{choices:[{delta:{content:'A'}}]},{choices:[{delta:{content:'B'}}]},'[DONE]']))
  const parts=[]
  const result=await chatCompletion({...base,provider:'Gemini',model:'gemini-test'},'g',AbortSignal.timeout(1000),undefined,t=>parts.push(t))
  assert.equal(result.answer,'AB')
  assert.deepEqual(parts,['A','B'])
})
test('editor streams lines after the first text and reports early failures as JSON',async t=>{
  const host='127.0.0.1:'+(process.env.PORT||4180)
  const send=async payload=>{
    const req=Object.assign(Readable.from([JSON.stringify(payload)]),{method:'POST',url:'/generate',headers:{host,origin:'http://'+host,'content-type':'application/json'}})
    const result={text:''}
    await handle(req,{writeHead(status,headers){result.status=status;result.type=headers['Content-Type']},write(s){result.text+=s},end(s=''){result.text+=s},on(){}})
    return result
  }
  t.mock.method(globalThis,'fetch',async()=>sse([{choices:[{delta:{content:'Hi'}}]},{choices:[{delta:{},finish_reason:'stop'}]},'[DONE]']))
  const streamed=await send({...base,provider:'OpenAI',model:'gpt-test',key:'k',stream:true})
  assert.equal(streamed.type,'application/x-ndjson')
  assert.deepEqual(streamed.text.trim().split('\n').map(JSON.parse),[{delta:'Hi'},{answer:'Hi'}])
  // A stream cut off before its finish reason is reported, not returned as a complete answer.
  globalThis.fetch.mock.mockImplementation(async()=>sse([{choices:[{delta:{content:'Hi'}}]}]))
  const cut=await send({...base,provider:'OpenAI',model:'gpt-test',key:'k',stream:true})
  assert.match(cut.text.trim().split('\n').map(JSON.parse).at(-1).error,/part way/)
  t.mock.method(globalThis,'fetch',async()=>Response.json({error:{message:'private-data'}},{status:429}))
  const failed=await send({...base,provider:'OpenAI',model:'gpt-test',key:'k',stream:true})
  assert.equal(failed.status,502)
  assert.match(JSON.parse(failed.text).error,/limit reached/)
})

const toolList=[{id:1,description:'Table lookup · Prices'},{id:2,description:'Wikipedia · Encyclopedia'}]
test('Claude chooses tools through native tool use and returns the engine decision',async t=>{
  const mock=t.mock.method(globalThis,'fetch',async()=>Response.json({content:[{type:'thinking',thinking:''},{type:'tool_use',name:'tool_2',input:{query:'Rijksmuseum'}}],stop_reason:'tool_use'}))
  const result=await chatCompletion({...base,provider:'Anthropic',model:'claude-opus-5-5',tools:toolList},'k',AbortSignal.timeout(1000),undefined,()=>assert.fail('tool choice must not stream'))
  assert.deepEqual(JSON.parse(result.answer),{tool:2,query:'Rijksmuseum'})
  const body=JSON.parse(mock.mock.calls[0].arguments[1].body)
  assert.deepEqual(body.tool_choice,{type:'auto'})
  assert.equal(body.stream,undefined)
  assert.deepEqual(body.tools.map(x=>x.name),['tool_1','tool_2'])
  assert.equal(body.tools[0].strict,true)
  assert.deepEqual(body.tools[0].input_schema.required,['query'])
  t.mock.method(globalThis,'fetch',async()=>Response.json({content:[{type:'text',text:'I have enough information.'}],stop_reason:'end_turn'}))
  assert.deepEqual(JSON.parse((await chatCompletion({...base,provider:'Anthropic',model:'claude-opus-5-5',tools:toolList},'k',AbortSignal.timeout(1000))).answer),{tool:0})
})
test('OpenAI-style tool calls convert to the engine decision; Hugging Face keeps JSON instructions',async t=>{
  const mock=t.mock.method(globalThis,'fetch',async()=>Response.json({choices:[{message:{content:null,tool_calls:[{type:'function',function:{name:'tool_1',arguments:'{"query":"adult"}'}}]}}]}))
  const result=await chatCompletion({...base,provider:'Gemini',model:'gemini-test',tools:toolList},'g',AbortSignal.timeout(1000))
  assert.deepEqual(JSON.parse(result.answer),{tool:1,query:'adult'})
  assert.equal(JSON.parse(mock.mock.calls[0].arguments[1].body).tools[1].function.name,'tool_2')
  const hf=t.mock.method(globalThis,'fetch',async()=>Response.json({choices:[{message:{content:'{"tool":1,"query":"x"}'}}]}))
  assert.equal((await chatCompletion({...base,provider:'Hugging Face',model:'m',tools:toolList},'h',AbortSignal.timeout(1000))).answer,'{"tool":1,"query":"x"}')
  assert.equal(JSON.parse(hf.mock.calls[0].arguments[1].body).tools,undefined)
  // A call without arguments, such as listing every table, is still a call.
  t.mock.method(globalThis,'fetch',async()=>Response.json({choices:[{message:{content:null,tool_calls:[{type:'function',function:{name:'tool_2',arguments:'{}'}}]}}]}))
  assert.deepEqual(JSON.parse((await chatCompletion({...base,provider:'Gemini',model:'gemini-test',tools:toolList},'g',AbortSignal.timeout(1000))).answer),{calls:[{tool:2,query:'',args:{}}]})
})
test('automatic agents send their tool list and run the chosen tool',async()=>{
  const nodes=[{id:'i',type:'input',name:'In'},{id:'a',type:'agent',name:'Agent',model:'claude:claude-opus-5-5',toolMode:'Automatic',calls:'2',instructions:'Answer.'},
    {id:'t',type:'tool',name:'Prices',value:'Table lookup',table:'Adult | 8\nChild | Free'},{id:'o',type:'output',name:'Out'}]
  const requests=[]
  const generate=async r=>{requests.push(r);return r.tools?(requests.length===1?'{"tool":1,"query":"child"}':'{"tool":0}'):'Children are free.'}
  const run=createWorkflow({nodes,edges:[['i','a'],['t','a'],['a','o']]}).execute('What does a child pay?',new Map(),{signal:AbortSignal.timeout(1000),generate})
  const {value}=await run.next()
  assert.match(value.answer,/Children are free/)
  assert.match(value.answer,/Child · Free/)
  assert.deepEqual(requests[0].tools,[{id:1,description:'Table lookup · Prices'}])
  assert.equal(requests.at(-1).tools,undefined)
})

test('token usage is normalized and priced only from prices someone set',()=>{
  const {usageTokens,usageCost}=require('../web/runtime/remote')
  assert.deepEqual(usageTokens({input_tokens:1000,output_tokens:200}),{input:1000,output:200})
  assert.deepEqual(usageTokens({prompt_tokens:10,completion_tokens:3}),{input:10,output:3})
  assert.equal(usageTokens({}),null)
  assert.equal(usageCost('Anthropic','claude-sonnet-5-5',{input:1e6,output:1e6}),null)
  assert.equal(usageCost('Anthropic','claude-sonnet-5-5',{input:1e6,output:0},{'Anthropic/claude-sonnet-5-5':{input:1,output:1}}),1)
  assert.equal(usageCost('On device','Qwen/Qwen3.5-2B',null),0)
  assert.equal(usageCost('OpenAI','gpt-4.1-mini',{input:5,output:5}),null)
})

test('prompt cache reads count as input and are priced at the cached rate',()=>{
  const {usageTokens,usageCost}=require('../web/runtime/remote')
  // DeepSeek and OpenAI count cache hits inside the prompt; Claude reports them, and cache writes, beside it.
  assert.deepEqual(usageTokens({prompt_tokens:1000,completion_tokens:10,prompt_cache_hit_tokens:800,prompt_cache_miss_tokens:200}),{input:1000,output:10,cached:800})
  assert.deepEqual(usageTokens({prompt_tokens:1000,completion_tokens:10,prompt_tokens_details:{cached_tokens:600}}),{input:1000,output:10,cached:600})
  assert.deepEqual(usageTokens({promptTokenCount:1000,candidatesTokenCount:10,cachedContentTokenCount:500}),{input:1000,output:10,cached:500})
  assert.deepEqual(usageTokens({input_tokens:100,output_tokens:10,cache_read_input_tokens:900,cache_creation_input_tokens:0}),{input:1000,output:10,cached:900})
  assert.deepEqual(usageTokens({input_tokens:100,output_tokens:10,cache_creation_input_tokens:900}),{input:1000,output:10,written:900})
  // Cached input costs the cached price when one is set, else the input price; cache writes cost the input price.
  const claude={'Anthropic/claude-sonnet-5-5':{input:2,output:10,cached:0.1}}
  assert.equal(usageCost('Anthropic','claude-sonnet-5-5',{input:1e6,output:0,cached:1e6},claude),0.1)
  assert.equal(usageCost('Anthropic','claude-sonnet-5-5',{input:1e6,output:0,written:1e6},claude),2)
  const prices={'DeepSeek/deepseek-chat':{input:0.5,output:2,cached:0.05}}
  assert.equal(usageCost('DeepSeek','deepseek-chat',{input:1e6,output:0,cached:8e5},prices),0.14)
  assert.equal(usageCost('DeepSeek','deepseek-chat',{input:1e6,output:0,cached:8e5},{'DeepSeek/deepseek-chat':{input:0.5,output:2}}),0.5)
})
test('OpenRouter takes its key as a bearer token and calls tools through its OpenAI-compatible API',async t=>{
  const mock=t.mock.method(globalThis,'fetch',async()=>Response.json({choices:[{message:{content:null,tool_calls:[{type:'function',function:{name:'tool_2',arguments:'{"query":"x"}'}}]}}]}))
  const result=await chatCompletion({...base,provider:'OpenRouter',model:'anthropic/claude-opus-5.6',tools:toolList},'or-key',AbortSignal.timeout(1000))
  assert.deepEqual(JSON.parse(result.answer),{tool:2,query:'x'})
  const [url,options]=mock.mock.calls[0].arguments
  assert.equal(url,'https://openrouter.ai/api/v1/chat/completions')
  assert.equal(options.headers.Authorization,'Bearer or-key')
  assert.equal(JSON.parse(options.body).model,'anthropic/claude-opus-5.6')
})

test('autonomous turns read streams like workflow calls: a cut-off stream fails, [DONE] ends it',async t=>{
  const {agentTurn}=require('../web/runtime/remote')
  const turn={provider:'OpenAI',model:'gpt-test',instructions:'Help.',conversation:[{role:'user',content:'Hi'}],onTokens:()=>{}}
  t.mock.method(globalThis,'fetch',async()=>sse([{choices:[{delta:{content:'Hi'}}]}]))
  await assert.rejects(agentTurn(turn,'k',AbortSignal.timeout(1000)),/part way/)
  globalThis.fetch.mock.mockImplementation(async()=>sse([{choices:[{delta:{content:'Hi'}}]},'[DONE]']))
  const reply=await agentTurn(turn,'k',AbortSignal.timeout(1000))
  assert.equal(reply.text,'Hi')
  assert.equal(reply.stop,'stop')
})

test('tool call inputs that are not strict JSON go back to the model as the JSON they were read as',()=>{
 // llama.cpp can pass Gemma's \d through unescaped, then rejects every later request that holds it.
 const {agentReply}=require('../web/runtime/remote')
 const r=agentReply({role:'assistant',content:'',tool_calls:[{id:'c1',type:'function',function:{name:'run_python',arguments:'{"code":"re.findall(r\\"\\d\\", s)"}'}},{id:'c2',type:'function',function:{name:'list_files',arguments:'{}'}}]})
 assert.equal(r.calls[0].input.code,'re.findall(r"\\d", s)')
 assert.deepEqual(JSON.parse(r.raw.tool_calls[0].function.arguments),r.calls[0].input)
 assert.equal(r.raw.tool_calls[1].function.arguments,'{}')
})

test('continuations only replay null assistant content alongside tool calls',()=>{
 const {agentMessages}=require('../web/runtime/providers')
 const raw={role:'assistant',content:null}
 const history=agentMessages({instructions:'Respond',conversation:[
   {role:'assistant',raw},{role:'user',content:'Continue'},{role:'assistant',text:''},
   {role:'assistant',calls:[{id:'one',name:'read_file',input:{}}]}
 ]})
 assert.equal(history[1].content,'')
 assert.equal(history[3].content,'')
 assert.equal(history[4].tool_calls[0].id,'one')
 assert.equal(raw.content,null)
})
