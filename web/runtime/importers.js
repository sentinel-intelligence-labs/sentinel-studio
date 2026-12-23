// Imports agents built elsewhere into Studio projects:
// - Flowise: Agentflow V2 and chatflow exports (JSON), including "Export all" files;
// - OpenAI Agent Builder: the Agents SDK code it exported (Python or TypeScript).
// Each import returns {project, notes}. Notes list what could not be carried over; they also go on the canvas.

// Flowise text fields are HTML from its editor, with variables as mention spans.
function importedText(html){
 return String(html??'')
   .replace(/<span[^>]*data-label="([^"]*)"[^>]*>[\s\S]*?<\/span>/gi,(s,label)=>'{'+label+'}')
   .replace(/<br\s*\/?>/gi,'\n').replace(/<\/(p|div|li|h\d|pre)>/gi,'\n').replace(/<li[^>]*>/gi,'- ').replace(/<[^>]+>/g,'')
   .replace(/&nbsp;/g,' ').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&#0?39;/g,"'").replace(/&amp;/g,'&')
   .replace(/[ \t]+\n/g,'\n').replace(/\n{3,}/g,'\n\n').trim()
}
// Studio model ids from another tool's provider and model name. null: a provider Studio does not connect to.
function importedModel(kind,name){
 name=String(name||'').trim()
 if(!name)return undefined
 const k=String(kind||'').toLowerCase()
 if(/anthropic|claude/.test(k))return 'claude:'+name
 if(/google|gemini|vertex/.test(k))return 'gemini:'+name
 if(/deepseek/.test(k))return 'deepseek:'+name
 if(/openrouter/.test(k))return 'openrouter:'+name
 if(!k||/openai|azure/.test(k))return name
 return null
}
// Studio's built-in tool for a Flowise tool, or undefined.
function importedTool(name){
 return {calculator:'Calculator',currentDateTime:'Date and time',serpAPI:'Web research',googleCustomSearch:'Web research',braveSearchAPI:'Web research',
   tavilyAPI:'Web research',searchAPI:'Web research',serper:'Web research',duckduckgo:'Web research',exaSearch:'Web research',searXNG:'Web research',
   webBrowser:'Read web page',webScraperTool:'Read web page',requestsGet:'Read web page',arxiv:'Paper search'}[name]
}
function importBuilder(name,source){
 const nodes=[],edges=[],notes=[]
 const add=(type,data)=>{const n={id:crypto.randomUUID(),type,x:0,y:0,...data};nodes.push(n);return n}
 const link=(a,b)=>{if(a&&b&&a!==b&&!edges.some(([x,y])=>x===a.id&&y===b.id))edges.push([a.id,b.id])}
 // Joins the open ends to one output and puts the notes on the canvas.
 function finish(){
   const flow=['agent','decision','approval','function','action']
   if(!nodes.some(n=>flow.includes(n.type)))throw Error('No agents found in this '+source+' file.')
   let input=nodes.find(n=>n.type==='input')
   if(!input){input=add('input',{name:'Question',value:'Message'});const first=nodes.find(n=>flow.includes(n.type));link(input,first)}
   const output=add('output',{name:'Answer',value:'Answer'})
   for(const n of nodes)if(flow.includes(n.type)&&!edges.some(([a,b])=>a===n.id&&flow.concat('output').includes(nodes.find(m=>m.id===b)?.type)))link(n,output)
   if(notes.length)add('note',{name:'Import notes',value:'Imported from '+source+'. Check these before you run it:\n'+[...new Set(notes)].map(s=>'- '+s).join('\n')})
   return {project:{name:String(name||'Imported agent').slice(0,80),nodes,edges},notes:[...new Set(notes)]}
 }
 return {add,link,notes,finish}
}
function importParse(v){
 if(typeof v!=='string')return v
 try{return JSON.parse(v)}catch{return v}
}
function importFlowise(flow,name){
 const b=importBuilder(name||'Flowise flow','Flowise')
 const nodes=(flow.nodes||[]).filter(n=>n?.data&&typeof n.id==='string')
 const edges=(flow.edges||[]).filter(e=>e&&typeof e.source==='string'&&typeof e.target==='string')
 const studio=new Map(),decisions=new Map()
 const store=s=>String(s?.documentStore||s?.name||s||'').split(':').slice(1).join(':')||String(s?.documentStore||s||'')
 if(nodes.some(n=>/Agentflow$/.test(n.data.name))){
   for(const n of nodes){
     const d=n.data,i=d.inputs||{},label=String(d.label||d.name)
     if(d.name==='startAgentflow'){
       studio.set(n.id,b.add('input',{name:'Question',value:'Message'}))
       const state=importParse(i.startState)
       if(Array.isArray(state)&&state.length)b.notes.push('Flow state ('+state.map(s=>s.key).join(', ')+') is not carried over: each step receives the previous step’s answer.')
     }else if(d.name==='agentAgentflow'||d.name==='llmAgentflow'){
       const p=d.name==='agentAgentflow'?'agent':'llm',config=importParse(i[p+'ModelConfig'])||{}
       let model=importedModel(i[p+'Model'],config.modelName||config.customModelName)
       if(model===null){b.notes.push(label+': '+i[p+'Model']+' is not a provider Studio connects to. Choose a model for this agent.');model=undefined}
       const messages=(importParse(i[p+'Messages'])||[]).filter(m=>m?.content)
       const parts=messages.filter(m=>m.role==='system').map(m=>importedText(m.content))
       const examples=messages.filter(m=>m.role!=='system').map(m=>m.role+': '+importedText(m.content))
       if(examples.length)parts.push('Example messages:\n'+examples.join('\n'))
       const user=importedText(i[p+'UserMessage'])
       if(user)parts.push('For each request: '+user)
       const structured=importParse(i[p+'StructuredOutput'])
       if(Array.isArray(structured)&&structured.length)parts.push('Reply only with JSON that has these fields: '+structured.map(s=>s.key+' ('+s.type+(s.enumValues?': '+s.enumValues:'')+')'+(s.description?', '+s.description:'')).join('; ')+'.')
       const agent=b.add('agent',{name:label,role:label,instructions:parts.join('\n\n')||'Answer the request.',...(model?{model}:{})})
       studio.set(n.id,agent)
       const tools=(importParse(i.agentTools)||[]).map(t=>t?.agentSelectedTool).filter(Boolean)
       for(const t of tools){
         const value=importedTool(t)
         if(value)b.link(b.add('tool',{name:value,value}),agent)
         else b.notes.push(label+': recreate the '+t+' tool, for example as an approved API in Keys & connections or a tool plugin.')
       }
       if(tools.some(importedTool))agent.toolMode='Automatic'
       for(const s of [...(importParse(i.agentKnowledgeDocumentStores)||[]),...(importParse(i.agentKnowledgeVSEmbeddings)||[])])b.notes.push(label+': add the documents of “'+store(s)+'” to this agent as knowledge.')
       if(String(i[p+'EnableMemory'])==='true')b.link(b.add('memory',{name:'Chat memory',value:'4'}),agent)
     }else if(d.name==='conditionAgentAgentflow'){
       const config=importParse(i.conditionAgentModelConfig)||{}
       const model=importedModel(i.conditionAgentModel,config.modelName||config.customModelName)
       if(model===null)b.notes.push(label+': choose a model for this decision.')
       studio.set(n.id,b.add('decision',{name:label,...(model?{model}:{}),rules:[]}))
       decisions.set(n.id,(importParse(i.conditionAgentScenarios)||[]).map(s=>String(s?.scenario||'').trim()))
     }else if(d.name==='conditionAgentflow'){
       const list=importParse(i.conditions)||[],conditions=list.map(c=>[importedText(c.value1),c.operation,importedText(c.value2)].filter(Boolean).join(' '))
       studio.set(n.id,b.add('decision',{name:label,rules:[]}))
       // Routes on the value compared against, such as SOFTWARE, which the previous answer then has to contain.
       decisions.set(n.id,[...list.map((c,k)=>importedText(c.value2)||conditions[k]),'*'])
       b.notes.push(label+': Flowise compared values here ('+conditions.join('; ')+'). Studio routes when the previous answer contains each value. Check the routes.')
     }else if(d.name==='humanInputAgentflow'){
       studio.set(n.id,b.add('approval',{name:label,value:importedText(i.humanInputDescription)||'Review before continuing.'}))
     }else if(d.name==='directReplyAgentflow'){
       studio.set(n.id,b.add('agent',{name:label,role:'Fixed reply',instructions:'Reply with exactly this message and nothing else:\n'+importedText(i.directReplyMessage)}))
     }else if(d.name==='stickyNoteAgentflow'){
       b.add('note',{name:'Note',value:importedText(i.note)})
     }else{
       studio.set(n.id,null)
       b.notes.push(label+': '+({loopAgentflow:'Studio runs each step once, so the loop back to '+String(importParse(i.loopBackToNode)||'').replace(/^[^-]*-/,'')+' was left out.',
         retrieverAgentflow:'add the documents it searched to the next agent as knowledge.',httpAgentflow:'call the API with an approved API tool or an Action webhook.',
         customFunctionAgentflow:'rewrite the custom function as a code step or a tool plugin.',executeFlowAgentflow:'import that flow too and add it as a Workflow tool.',
         iterationAgentflow:'Studio has no iteration step; an autonomous agent can process lists.',toolAgentflow:'connect the tool to an agent instead.'}[d.name]||'this '+(d.type||d.name)+' step has no Studio equivalent and was left out.'))
     }
   }
 }else{
   // Chatflows: the agents and chains are the steps; models, prompts, tools and memory plug into them.
   const byId=new Map(nodes.map(n=>[n.id,n]))
   const refs=v=>[].concat(importParse(v)||[]).flatMap(x=>[...String(x).matchAll(/\{\{([\w-]+)\.data\.instance\}\}/g)].map(m=>byId.get(m[1])).filter(Boolean))
   const steps=nodes.filter(n=>['Agents','Chains','Multi Agents','Sequential Agents'].includes(n.data.category)).sort((a,c)=>(a.position?.x||0)-(c.position?.x||0))
   if(steps.length>1)b.notes.push('The '+steps.length+' agents and chains were connected one after another, left to right. Check the order.')
   const input=b.add('input',{name:'Question',value:'Message'})
   let last=input
   for(const n of steps){
     const i=n.data.inputs||{},label=String(n.data.label||n.data.name)
     const llm=refs(i.model||i.llm)[0]
     let model=llm?importedModel(llm.data.name,llm.data.inputs?.modelName||llm.data.inputs?.model):undefined
     if(model===null){b.notes.push(label+': '+llm.data.label+' is not a provider Studio connects to. Choose a model for this agent.');model=undefined}
     const prompt=refs(i.prompt)[0]?.data.inputs||{}
     const parts=[i.systemMessage,i.systemMessagePrompt,prompt.systemMessagePrompt,prompt.template,i.responsePrompt].map(importedText).filter(Boolean)
     const agent=b.add('agent',{name:label,role:label,instructions:parts.join('\n\n')||'Answer the request.',...(model?{model}:{})})
     b.link(last,agent);last=agent
     const tools=refs(i.tools)
     for(const t of tools){
       const value=importedTool(t.data.name)
       if(value)b.link(b.add('tool',{name:value,value}),agent)
       else b.notes.push(label+': recreate the '+(t.data.label||t.data.name)+' tool, for example as an approved API in Keys & connections or a tool plugin.')
     }
     if(tools.some(t=>importedTool(t.data.name)))agent.toolMode='Automatic'
     if(refs(i.memory).length)b.link(b.add('memory',{name:'Chat memory',value:'4'}),agent)
     for(const v of refs(i.vectorStoreRetriever||i.vectorStore||i.retriever))b.notes.push(label+': add the documents of '+(v.data.label||v.data.name)+' to this agent as knowledge.')
   }
   for(const n of nodes)if(n.data.name==='stickyNote')b.add('note',{name:'Note',value:importedText(n.data.inputs?.note)})
   return b.finish()
 }
 // Connections; skipped steps are bridged, so their neighbours stay connected.
 const after=(id,seen=new Set())=>{
   if(seen.has(id))return []
   seen.add(id)
   return edges.filter(e=>e.source===id).flatMap(e=>studio.get(e.target)?[{node:studio.get(e.target),handle:e.sourceHandle}]:studio.get(e.target)===null?after(e.target,seen).map(x=>({...x,handle:e.sourceHandle})):[])
 }
 for(const [id,node] of studio){
   if(!node)continue
   for(const {node:target,handle} of after(id)){
     b.link(node,target)
     if(decisions.has(id)){
       const k=Number(String(handle||'').match(/-output-(\d+)$/)?.[1]),topics=decisions.get(id)
       if(!node.rules.some(r=>r.target===target.id))node.rules.push({target:target.id,topic:topics[k]||'*'})
     }
   }
 }
 return b.finish()
}
// Reads a string literal at `at` in Python or TypeScript code: '…', "…", triple-quoted, `…` or adjacent pieces in ( ).
function importedString(code,at){
 let i=at
 const space=()=>{while(/\s/.test(code[i]||''))i++}
 space()
 const grouped=code[i]==='('
 if(grouped){i++;space()}
 let out='',found=false
 for(;;){
   const prefix=code.slice(i).match(/^[rRfFbBuU]{0,2}(?=["'`])/)?.[0]||''
   i+=prefix.length
   const q=code.startsWith('"""',i)?'"""':code.startsWith("'''",i)?"'''":['"',"'",'`'].includes(code[i])?code[i]:''
   if(!q)break
   const end=q.length===3?code.indexOf(q,i+3):(()=>{for(let k=i+1;k<code.length;k++){if(code[k]==='\\'){k++;continue}if(code[k]===q||code[k]==='\n'&&q!=='`')return k}return -1})()
   if(end<0)break
   let text=code.slice(i+q.length,end)
   if(!/r/i.test(prefix))text=text.replace(/\\(u[0-9a-fA-F]{4}|.)/g,(s,c)=>c[0]==='u'?String.fromCharCode(parseInt(c.slice(1),16)):({n:'\n',t:'\t',r:''}[c]??c))
   out+=text;found=true;i=end+q.length
   if(!grouped)break
   space()
 }
 return found?out:null
}
// The text between a bracket at `open` and its match, skipping strings.
function importedBlock(code,open){
 const pairs={'(':')','[':']','{':'}'},stack=[]
 for(let k=open;k<code.length;k++){
   const c=code[k]
   if(c==='"'||c==="'"||c==='`'){
     const q=code.startsWith(c.repeat(3),k)?c.repeat(3):c
     k=q.length===3?code.indexOf(q,k+3)+2:(()=>{let j=k+1;while(j<code.length&&code[j]!==c){if(code[j]==='\\')j++;j++}return j})()
     if(k<1)return code.slice(open+1)
     continue
   }
   if(c==='#'&&!stack.some(s=>s==='}')){const nl=code.indexOf('\n',k);k=nl<0?code.length:nl;continue}
   if(pairs[c])stack.push(pairs[c])
   else if(c===stack.at(-1)){stack.pop();if(!stack.length)return code.slice(open+1,k)}
 }
 return code.slice(open+1)
}
function importAgentsCode(code){
 const ts=/@openai\/agents|new\s+Agent\s*\(/.test(code)
 const title=code.match(/(?:withTrace|trace)\(\s*["'`]([^"'`]{1,80})["'`]/)?.[1]
 const b=importBuilder(title||'Agent Builder workflow','OpenAI Agent Builder')
 const agents=new Map()
 const field=(body,key)=>{
   const m=new RegExp('(?:^|[,{(\\s])'+key+'\\s*[:=]\\s*','m').exec(body)
   return m?{at:m.index+m[0].length,value:importedString(body,m.index+m[0].length)}:null
 }
 const kind=(code,expr)=>{
   const call=expr.match(/^(\w+)\s*\(/)?.[1]
   if(call)return call
   const def=new RegExp('(?:const\\s+|let\\s+)?\\b'+expr.replace(/\W/g,'')+'\\s*=\\s*(?:new\\s+)?(\\w+)\\s*\\(').exec(code)
   if(def)return def[1]
   return new RegExp('(?:def\\s+|function\\s+)'+expr.replace(/\W/g,'')+'\\b').test(code)||/@function_tool[\s\S]{0,40}def\s+/.test(code)?'function':expr
 }
 const re=ts?/(?:const|let|var)\s+(\w+)\s*=\s*new\s+Agent\s*(?:<[^>]*>)?\s*\(/g:/^\s*(\w+)\s*=\s*Agent\s*(?:\[[^\]]*\])?\s*\(/gm
 for(let m;(m=re.exec(code));){
   const body=importedBlock(code,re.lastIndex-1)
   const name=field(body,'name')?.value||m[1]
   const instructions=field(body,'instructions')
   const model=field(body,'model')?.value
   const parts=[]
   if(instructions?.value)parts.push(instructions.value)
   else if(instructions)b.notes.push(name+': its instructions are built by code. Copy them into the agent.')
   const agent=b.add('agent',{name,role:name,instructions:parts.join('\n\n')||'Answer the request.',...(model?{model:importedModel('openai',model)}:{})})
   agents.set(m[1],agent)
   const list=/(?:^|[,{(\s])tools\s*[:=]\s*\[/m.exec(body)
   if(list){
     const items=importedBlock(body,list.index+list[0].length-1).split(/,(?![^(]*\))/).map(s=>s.trim()).filter(Boolean)
     for(const item of items){
       const k=kind(code,item)
       if(/websearch/i.test(k)){b.link(b.add('tool',{name:'Web research',value:'Web research'}),agent);agent.toolMode='Automatic'}
       else if(/filesearch/i.test(k))b.notes.push(name+': file search used OpenAI vector stores. Add those documents to this agent as knowledge.')
       else if(/codeinterpreter/i.test(k))b.notes.push(name+': it ran code. Set this agent to work autonomously to run Python in Studio’s sandbox.')
       else if(/mcp/i.test(k))b.notes.push(name+': connect its MCP server in Keys & connections and add the tools.')
       else b.notes.push(name+': recreate the '+item.replace(/\(.*$/s,'')+' tool, for example as an approved API in Keys & connections or a tool plugin.')
     }
   }
   if(/(?:^|[,{(\s])handoffs\s*[:=]/m.test(body))b.notes.push(name+': handoffs became a fixed order. Add a Decision step to choose between agents.')
   if(/(?:^|[,{(\s])(?:output_type|outputType)\s*[:=]/m.test(body))b.notes.push(name+': it returned structured output. Describe the fields in its instructions or set its output to JSON.')
 }
 if(!agents.size)throw Error('No agents found. Paste the whole Agents SDK export from Agent Builder.')
 // The order the workflow runs the agents in.
 const order=[]
 for(const m of code.matchAll(/\b[Rr]unner\.run(?:_streamed|_sync|Streamed)?\s*\(\s*(\w+)|\brun\s*\(\s*(\w+)\s*,/g)){
   const a=agents.get(m[1]||m[2])
   if(a&&order.at(-1)!==a)order.push(a)
 }
 const sequence=order.length?order:[...agents.values()]
 const input=b.add('input',{name:'Question',value:'Message'})
 sequence.reduce((prev,a)=>(b.link(prev,a),a),input)
 const workflow=code.slice(Math.max(0,code.search(/def\s+run_workflow|runWorkflow\s*=|function\s+runWorkflow/)))
 if(/\bif\b[\s\S]*?\.run\s*\(/.test(workflow))b.notes.push('If/else branches were connected one after another. Add a Decision step to route between agents.')
 if(/guardrail/i.test(code))b.notes.push('Guardrails were left out. Review Security for prompt-injection and data rules.')
 if(/approval/i.test(code))b.notes.push('Approval steps were left out. Add a Human approval step where a person should check.')
 if(order.some((a,i)=>order.indexOf(a)!==i))b.notes.push('An agent ran more than once in a loop; it now runs once.')
 return b.finish()
}
// Reads a Flowise export or Agent Builder code. Returns one {project, notes} per flow.
function importWorkflow(text,fallbackName){
 const t=String(text||'').replace(/^\uFEFF/,'').trim()
 if(/^[{[]/.test(t)){
   let data
   try{data=JSON.parse(t)}catch{throw Error('This file is not valid JSON.')}
   const flows=[]
   const visit=(item,name)=>{
     if(!item||typeof item!=='object')return
     if(typeof item.flowData==='string'){try{visit(JSON.parse(item.flowData),item.name||name)}catch{};return}
     if(Array.isArray(item.nodes)&&Array.isArray(item.edges)&&item.nodes.some(n=>n?.data?.name))return flows.push([item,item.name||name])
     for(const v of Array.isArray(item)?item:Object.values(item))if(v&&typeof v==='object')visit(v,name)
   }
   visit(data,fallbackName)
   if(!flows.length){
     if(Array.isArray(data.nodes)&&data.nodes.some(n=>n?.type==='agent'))throw Error('This is a Studio project. Open it with File → Open JSON.')
     throw Error('No Flowise flow found. In Flowise, open the flow and choose Export, or use Settings → Export.')
   }
   return flows.slice(0,20).map(([flow,name])=>importFlowise(flow,name))
 }
 if(/from\s+agents\s+import|@openai\/agents|\bAgent\s*\(/.test(t))return [importAgentsCode(t)]
 throw Error('Choose a Flowise export (.json), or the Agents SDK code Agent Builder exported (.py or .ts).')
}
if(typeof module!=='undefined')module.exports={importWorkflow,importFlowise,importAgentsCode,importedText,importedString,importedModel}
