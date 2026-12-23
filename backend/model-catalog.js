// The public model catalog at models.dev: each provider's own model IDs, names and release dates, readable without a
// key. Studio lists the latest models from it before a key is added, and uses it to name and order the models a key
// can use. Nothing about the person or their keys is sent; the catalog is fetched with a plain GET and kept for six hours.
const sources={Anthropic:'anthropic',OpenAI:'openai',Gemini:'google',DeepSeek:'deepseek'}
let cache={at:0,data:null}

async function load(fetchImpl=fetch){
 if(cache.data&&Date.now()-cache.at<6*3600e3)return cache.data
 const response=await fetchImpl('https://models.dev/api.json',{redirect:'error',signal:AbortSignal.timeout(15000)})
 if(!response.ok)throw Error('Model catalog unavailable ('+response.status+').')
 cache={at:Date.now(),data:await response.json()}
 return cache.data
}

// Every model the catalog has for a provider, newest release first.
function released(data,provider){
 return Object.values(data?.[sources[provider]]?.models||{})
   .filter(m=>m&&typeof m.id==='string'&&/^[\w./:-]{1,150}$/.test(m.id))
   .sort((a,b)=>String(b.release_date||'').localeCompare(String(a.release_date||'')))
}

// The models an agent can chat with: text in and out, tool calls, not deprecated. Aliases such as -latest, previews,
// experiments and special-purpose variants (healthcare, vision, audio, search) are left out.
function chat(list,provider){
 return list.filter(m=>m.status!=='deprecated'&&m.tool_call!==false&&
   (m.modalities?.input||['text']).includes('text')&&(m.modalities?.output||['text']).includes('text')&&
   !/latest|exp|preview|healthcare|vision|audio|realtime|tts|image|embed|search|transcribe|live/i.test(m.id)&&
   (provider!=='OpenAI'||/^(gpt-|o\d)/.test(m.id))&&(provider!=='Gemini'||/^gemini/.test(m.id)))
}

// A provider's own list keeps its IDs. Those the catalog knows go first, newest release first; the rest follow in
// the provider's order.
function order(ids,list){
 const rank=new Map(list.map((m,i)=>[m.id,i]))
 const at=id=>rank.has(id)?rank.get(id):list.length+ids.indexOf(id)
 return [...ids].sort((a,b)=>at(a)-at(b))
}

// OpenRouter's public list: chat models that can call tools, newest first. Main versions from the main labs lead,
// so the short list stays recognisable; variants (:batch, :free, :tee) follow with the rest.
// ~latest aliases are left out: Studio model IDs do not allow the tilde.
// Prices come per token and are returned per million tokens, for costs in runs and MODEL_PRICES in deployments.
const labs=/^(anthropic|openai|google|deepseek|mistralai|qwen|meta-llama|meta|x-ai|moonshotai|z-ai|minimax)\//
function openRouter(data){
 const list=(Array.isArray(data?.data)?data.data:[])
   .filter(m=>m&&typeof m.id==='string'&&/^[\w./:-]{1,150}$/.test(m.id)&&(m.supported_parameters||[]).includes('tools')&&
     (m.architecture?.output_modalities||['text']).every(x=>x==='text'))
   .sort((a,b)=>(Number(b.created)||0)-(Number(a.created)||0))
 const main=m=>labs.test(m.id)&&!m.id.includes(":")
 const ids=[...list.filter(main),...list.filter(m=>!main(m))].map(m=>m.id)
 const prices={}
 for(const m of list){
   const input=Number(m.pricing?.prompt),output=Number(m.pricing?.completion)
   if(Number.isFinite(input)&&Number.isFinite(output)&&input>=0&&output>=0)prices[m.id]={input:+(input*1e6).toFixed(4),output:+(output*1e6).toFixed(4)}
 }
 return {models:ids,names:names(list),prices}
}

const names=list=>Object.fromEntries(list.filter(m=>typeof m.name==='string'&&m.name).map(m=>[m.id,m.name.slice(0,80)]))

module.exports={load,released,chat,order,names,openRouter,_reset:()=>{cache={at:0,data:null}}}
