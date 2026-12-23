const test=require('node:test')
const assert=require('node:assert/strict')
const catalog=require('../backend/model-catalog')

const text={input:['text','image'],output:['text']}
const data={
 openai:{models:{
   'gpt-6.3-astra':{id:'gpt-6.3-astra',name:'GPT-6.3 Astra',release_date:'2026-12-11',tool_call:true,modalities:text},
   'gpt-6.3-astra-healthcare':{id:'gpt-6.3-astra-healthcare',name:'GPT-6.3 Astra Healthcare',release_date:'2026-12-11',tool_call:true,modalities:text},
   'gpt-6.2-sol':{id:'gpt-6.2-sol',name:'GPT-6.2 Sol',release_date:'2026-11-17',tool_call:true,modalities:text},
   'gpt-5-old':{id:'gpt-5-old',name:'GPT-5 Old',release_date:'2025-08-07',tool_call:true,modalities:text,status:'deprecated'},
   'gpt-image-2':{id:'gpt-image-2',name:'GPT Image 2',release_date:'2026-12-20',tool_call:false,modalities:{input:['text'],output:['image']}},
   'text-embedding-4':{id:'text-embedding-4',name:'Embedding',release_date:'2026-12-01',modalities:{input:['text'],output:['text']}}}},
 google:{models:{
   'gemini-flash-latest':{id:'gemini-flash-latest',name:'Gemini Flash Latest',release_date:'2026-09-02',tool_call:true,modalities:text},
   'gemini-4-neon':{id:'gemini-4-neon',name:'Gemini 4 Neon',release_date:'2026-11-18',tool_call:true,modalities:text}}}
}

test('without a key, the catalog lists each provider\'s latest chat models, newest first',()=>{
 const openai=catalog.chat(catalog.released(data,'OpenAI'),'OpenAI')
 assert.deepEqual(openai.map(m=>m.id),['gpt-6.3-astra','gpt-6.2-sol'])
 assert.equal(catalog.names(openai)['gpt-6.3-astra'],'GPT-6.3 Astra')
 assert.deepEqual(catalog.chat(catalog.released(data,'Gemini'),'Gemini').map(m=>m.id),['gemini-4-neon'])
 assert.deepEqual(catalog.released(data,'DeepSeek'),[])
})

test('a key\'s own model list keeps its IDs, ordered by release date where the catalog knows them',()=>{
 const known=catalog.released(data,'OpenAI')
 assert.deepEqual(catalog.order(['gpt-4.1-mini','gpt-6.2-sol','my-fine-tune','gpt-6.3-astra'],known),['gpt-6.3-astra','gpt-6.2-sol','gpt-4.1-mini','my-fine-tune'])
})

test('the catalog is fetched once and kept',async()=>{
 catalog._reset()
 let calls=0
 const fetchImpl=async()=>{calls++;return Response.json(data)}
 await catalog.load(fetchImpl);await catalog.load(fetchImpl)
 assert.equal(calls,1)
 catalog._reset()
 await assert.rejects(catalog.load(async()=>new Response('',{status:503})),/unavailable/)
})

test('OpenRouter lists tool-calling chat models, main labs first, with prices per million tokens',()=>{
 const m=(id,created,extra={})=>({id,name:id,created,supported_parameters:['tools'],architecture:{output_modalities:['text']},pricing:{prompt:'0.000004',completion:'0.00002'},...extra})
 const out=catalog.openRouter({data:[
   m('anthropic/claude-opus-5.6',300),m('anthropic/claude-opus-5.6:batch',300),m('tiny/lab-model',400),m('~google/gemini-latest',350),
   m('google/nano-banana',320,{architecture:{output_modalities:['image','text']}}),m('openai/no-tools',310,{supported_parameters:[]}),m('openai/gpt-6.3',200)]})
 assert.deepEqual(out.models,['anthropic/claude-opus-5.6','openai/gpt-6.3','tiny/lab-model','anthropic/claude-opus-5.6:batch'])
 assert.deepEqual(out.prices['openai/gpt-6.3'],{input:4,output:20})
})
