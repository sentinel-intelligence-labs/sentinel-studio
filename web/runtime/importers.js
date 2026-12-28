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
// The note on the canvas. say puts a line in the language of the person importing.
function importNote(source,notes,say=s=>s){
 return say('Imported from '+source+'. Check these before you run it:')+'\n'+notes.map(s=>'- '+say(s)).join('\n')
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
   if(notes.length)add('note',{name:'Import notes',value:importNote(source,[...new Set(notes)])})
   return {project:{name:String(name||'Imported agent').slice(0,80),nodes,edges},notes:[...new Set(notes)],source}
 }
 return {add,link,notes,finish,nodes,edges}
}
function importParse(v){
 if(typeof v!=='string')return v
 try{return JSON.parse(v)}catch{return v}
}
function importFlowise(flow,name){
 const b=importBuilder(name||'Flowise flow','Flowise')
 const nodes=(flow.nodes||[]).filter(n=>n?.data&&typeof n.id==='string')
 const edges=(flow.edges||[]).filter(e=>e&&typeof e.source==='string'&&typeof e.target==='string')
 const studio=new Map(),decisions=new Map(),later=[]
 const store=s=>String(s?.documentStore||s?.name||s||'').split(':').slice(1).join(':')||String(s?.documentStore||s||'')
 const modelNote=(label,kind,what='this agent')=>b.notes.push(label+': '+(/ollama/i.test(kind)?'Ollama models run in Studio as local models. Choose one for '+what+' under Run a model on this computer.':kind+' is not a provider Studio connects to. Choose a model for '+what+'.'))
 // A knowledge block named after a Flowise document store. Exports carry only the store's name, not its documents.
 const knowledge=(name,agent,label)=>{
   name=String(name||'Documents').trim().slice(0,80)||'Documents'
   b.link(b.add('knowledge',{name,value:''}),agent)
   b.notes.push(label+': add the documents of “'+name+'” to its knowledge block.')
 }
 if(nodes.some(n=>/Agentflow$/.test(n.data.name))){
   // Iteration steps contain the steps they repeat. The first contained step gets Repeat for each item, and the
   // container's lines move to the contained steps.
   const containers=new Map()
   for(const it of nodes.filter(n=>n.data.name==='iterationAgentflow')){
     const children=nodes.filter(m=>m.parentNode===it.id&&!/stickyNote/.test(m.data.name)),ids=new Set(children.map(c=>c.id))
     if(!children.length)continue
     const firsts=children.filter(c=>!edges.some(e=>ids.has(e.source)&&e.target===c.id))
     const lasts=children.filter(c=>!edges.some(e=>e.source===c.id&&ids.has(e.target)))
     const into=edges.filter(e=>e.target===it.id),out=edges.filter(e=>e.source===it.id)
     edges.splice(0,edges.length,...edges.filter(e=>e.target!==it.id&&e.source!==it.id),
       ...into.flatMap(e=>firsts.map(f=>({...e,target:f.id}))),...out.flatMap(e=>lasts.map(l=>({...e,source:l.id,sourceHandle:l.id+'-output-'+l.data.name}))))
     containers.set(it.id,{it,children,firsts})
   }
   // Flow state that a step fills from one of its answer fields, so later steps can read the field instead.
   const state=new Map()
   for(const n of nodes){
     const i=n.data.inputs||{}
     for(const u of [...(importParse(i.llmUpdateState)||[]),...(importParse(i.agentUpdateState)||[])]){
       const m=importedText(u?.value).match(/^\{output(?:\.(\w+))?\}$/)
       if(u?.key&&m)state.set(u.key,{from:n.id,field:m[1]||''})
     }
   }
   const reads=text=>{
     const v=String(text||'').trim(),s=v.match(/^\{\$flow\.state\.(\w+)\}$/),o=v.match(/^\{(\w+)\.output\.(\w+)\}$/)
     return s?state.get(s[1])||null:o?{from:o[1],field:o[2]}:null
   }
   const fieldLine=s=>{
     let description=String(s.description||'').replace(/\s+/g,' ').trim().replace(/\.$/,'')
     if(s.type==='enum'&&s.enumValues)description+=(description?'. ':'')+'One of: '+String(s.enumValues).trim()
     const shape=s.type==='jsonArray'?importParse(s.jsonSchema):null
     if(shape&&typeof shape==='object'&&!Array.isArray(shape))description+=(description?'. ':'')+'Each item is JSON with '+Object.entries(shape).map(([k,v])=>k+(v?.description?' ('+String(v.description).trim()+')':'')).join(', ')
     return s.key+' ('+({stringArray:'list',jsonArray:'list',number:'number',boolean:'yes/no'}[s.type]||'text')+')'+(description?': '+description.slice(0,290):'')
   }
   // Flowise's Requests GET and POST tools become HTTP API tools with the same address and inputs.
   const requestTool=(t,c={})=>{
     const verb={requestsGet:'Get',requestsPost:'Post'}[t],url=verb&&importedText(c['requests'+verb+'Url'])
     if(!url||!/^https?:\/\/\S+$/.test(url))return null
     const schema=importParse(c[verb==='Get'?'requestsGetQueryParamsSchema':'requestsPostBodySchema'])
     const params=schema&&typeof schema==='object'&&!Array.isArray(schema)?Object.entries(schema).filter(([k,v])=>/^[A-Za-z_]\w{0,39}$/.test(k)&&v?.in!=='path').slice(0,8):[]
     const describe=([k,v])=>k+': '+String(v?.description||k).replace(/\s+/g,' ').trim()
     return {name:String(c['requests'+verb+'Name']||t).slice(0,60),value:'HTTP API',method:verb.toUpperCase(),description:String(c['requests'+verb+'Description']||'').slice(0,300),
       url:verb==='Get'&&params.length?url+(url.includes('?')?'&':'?')+params.map(([k])=>k+'={{'+k+'}}').join('&'):url,
       ...(params.length?{params:params.map(describe).join('\n')}:{}),...(verb==='Post'&&params.length?{body:JSON.stringify(Object.fromEntries(params.map(([k])=>[k,'{{'+k+'}}'])))}:{})}
   }
   for(const n of nodes){
     const d=n.data,i=d.inputs||{},label=String(d.label||d.name)
     if(d.name==='startAgentflow'){
       studio.set(n.id,b.add('input',{name:'Question',value:'Message'}))
       const form=importParse(i.formInputTypes)
       if(i.startInputType==='formInput'&&Array.isArray(form)&&form.length)b.notes.push('Flowise started with a form ('+form.map(f=>f.label||f.name).join(', ')+'). Studio starts from a chat message: include these in the message.')
       const stateKeys=(importParse(i.startState)||[]).map(s=>s?.key).filter(k=>k&&!state.has(k))
       if(stateKeys.length)b.notes.push('Flow state ('+stateKeys.join(', ')+') is not carried over: each step receives the previous step’s answer.')
     }else if(d.name==='agentAgentflow'||d.name==='llmAgentflow'){
       const p=d.name==='agentAgentflow'?'agent':'llm',config=importParse(i[p+'ModelConfig'])||{}
       let model=importedModel(i[p+'Model'],config.modelName||config.customModelName)
       if(model===null){modelNote(label,i[p+'Model']);model=undefined}
       const messages=(importParse(i[p+'Messages'])||[]).filter(m=>m?.content)
       const parts=messages.filter(m=>m.role==='system').map(m=>importedText(m.content))
       const examples=messages.filter(m=>m.role!=='system').map(m=>m.role+': '+importedText(m.content))
       if(examples.length)parts.push('Example messages:\n'+examples.join('\n'))
       const user=importedText(i[p+'UserMessage'])
       if(user)parts.push('For each request: '+user)
       const structured=(importParse(i[p+'StructuredOutput'])||[]).filter(s=>s?.key)
       const fields=structured.length&&structured.every(s=>/^[A-Za-z_]\w{0,39}$/.test(s.key))
       if(structured.length&&!fields)parts.push('Reply only with JSON that has these fields: '+structured.map(s=>s.key+' ('+s.type+(s.enumValues?': '+s.enumValues:'')+')'+(s.description?', '+s.description:'')).join('; ')+'.')
       const agent=b.add('agent',{name:label,role:label,instructions:parts.join('\n\n')||'Answer the request.',...(model?{model}:{}),...(fields?{output:'JSON',schema:structured.map(fieldLine).join('\n')}:{})})
       studio.set(n.id,agent)
       let automatic=false
       for(const t of (importParse(i.agentTools)||[]).filter(t=>t?.agentSelectedTool)){
         const name=t.agentSelectedTool,request=requestTool(name,importParse(t.agentSelectedToolConfig)||{}),value=!request&&importedTool(name)
         if(value){b.link(b.add('tool',{name:value,value}),agent);automatic=true}
         else if(request){b.link(b.add('tool',request),agent);automatic=true;b.notes.push(label+': approve the host of '+request.name+' ('+request.url.replace(/^https?:\/\/([^/?#]+).*$/,'$1')+') in Keys & connections. Studio calls HTTPS addresses, and http:// only on this computer.')}
         else b.notes.push(label+': recreate the '+name+' tool, for example as an approved API in Keys & connections, an MCP tool or a tool plugin.')
       }
       if(automatic)agent.toolMode='Automatic'
       for(const s of [...(importParse(i.agentKnowledgeDocumentStores)||[]),...(importParse(i.agentKnowledgeVSEmbeddings)||[])])knowledge(store(s),agent,label)
       if(String(i[p+'EnableMemory'])==='true')b.link(b.add('memory',{name:'Chat memory',value:'4'}),agent)
     }else if(d.name==='conditionAgentAgentflow'){
       const config=importParse(i.conditionAgentModelConfig)||{}
       const model=importedModel(i.conditionAgentModel,config.modelName||config.customModelName)
       if(model===null)modelNote(label,i.conditionAgentModel,'this decision')
       studio.set(n.id,b.add('decision',{name:label,...(model?{model}:{}),rules:[]}))
       decisions.set(n.id,(importParse(i.conditionAgentScenarios)||[]).map(s=>String(s?.scenario||'').trim()))
     }else if(d.name==='conditionAgentflow'){
       const list=importParse(i.conditions)||[],conditions=list.map(c=>[importedText(c.value1),c.operation,importedText(c.value2)].filter(Boolean).join(' '))
       // An equal test on one answer field of the step just before becomes Route by that field.
       const source=list.map(c=>reads(importedText(c.value1))),first=source[0]
       const byField=first?.field&&source.every(s=>s?.from===first.from&&s.field===first.field)&&list.every(c=>c.operation==='equal')&&edges.some(e=>e.source===first.from&&e.target===n.id)
       studio.set(n.id,b.add('decision',{name:label,rules:[],...(byField?{routeField:first.field}:{})}))
       decisions.set(n.id,[...list.map((c,k)=>importedText(c.value2)||conditions[k]),'*'])
       if(!byField)b.notes.push(label+': Flowise compared values here ('+conditions.join('; ')+'). Studio routes when the previous answer contains each value. Check the routes.')
     }else if(d.name==='humanInputAgentflow'){
       studio.set(n.id,b.add('approval',{name:label,value:importedText(i.humanInputDescription)||'Review before continuing.'}))
     }else if(d.name==='directReplyAgentflow'){
       studio.set(n.id,b.add('agent',{name:label,role:'Fixed reply',instructions:'Reply with exactly this message and nothing else:\n'+importedText(i.directReplyMessage)}))
     }else if(d.name==='stickyNoteAgentflow'){
       b.add('note',{name:'Note',value:importedText(i.note)})
     }else if(d.name==='customFunctionAgentflow'){
       const code=String(i.customFunctionJavascriptFunction||'')
       const vars=(importParse(i.customFunctionInputVariables)||[]).map(v=>String(v?.variableName||'')).filter(k=>/^[A-Za-z_]\w*$/.test(k))
       // Flowise runs the code as the body of an async function with $input, $flow, $vars and its input variables.
       const script='const $input = text, $flow = {input: text, state: {}}, $vars = {}\n'+vars.map(k=>'const $'+k+' = text\n').join('')+
         'Promise.resolve((async () => {\n'+code.trim()+'\n})()).then(v => print(typeof v === \'string\' ? v : JSON.stringify(v)), e => { std.err.puts(String(e)); std.exit(1) })'
       if(!code.trim()||/\brequire\s*\(|\bimport\s*\(|\bfetch\s*\(/.test(code)||script.length>4000){
         studio.set(n.id,null)
         b.notes.push(label+': '+(code.trim()?'its JavaScript uses Node.js packages or the network, which code steps cannot. Use a database, HTTP API or MCP tool, or a tool plugin, instead.':'it had no code.'))
       }else{
         studio.set(n.id,b.add('function',{name:label,value:'JavaScript',steps:[{op:'JavaScript',a:script}]}))
         b.notes.push(label+': its JavaScript became a code step. Run preview to check it.'+(/\$flow\.state|\$vars\./.test(code)?' Flow state and variables are empty in Studio.':''))
       }
     }else if(d.name==='httpAgentflow'){
       // The request becomes an HTTP API tool that an agent in the same place calls once.
       const method=String(i.method||'GET').toUpperCase(),url=importedText(i.url)
       const query=(importParse(i.queryParams)||[]).filter(q=>q?.key).map(q=>encodeURIComponent(q.key)+'='+encodeURIComponent(importedText(q.value)))
       const body=['json','raw'].includes(i.bodyType)&&typeof i.body==='string'&&i.body.trim()?importedText(i.body):''
       const tool={name:label,value:'HTTP API',method:method==='POST'?'POST':'GET',url:url&&query.length?url+(url.includes('?')?'&':'?')+query.join('&'):url,...(body&&method==='POST'?{body}:{})}
       const agent=b.add('agent',{name:label,role:'API call',instructions:'Call '+label+' once with the request and reply with its response.',toolMode:'All connected'})
       b.link(b.add('tool',tool),agent)
       studio.set(n.id,agent)
       b.notes.push(label+': '+(url?'approve '+url.replace(/^https?:\/\/([^/?#]+).*$/,'$1')+' in Keys & connections.':'enter the web address of its HTTP API tool.')+
         (['GET','POST'].includes(method)?'':' Studio sends GET and POST, not '+method+'.')+((importParse(i.headers)||[]).some(h=>h?.key)?' Save its headers, such as a key, as the tool’s credential.':''))
     }else if(d.name==='toolAgentflow'){
       const tool=String(i.toolAgentflowSelectedTool||''),args=Object.fromEntries((importParse(i.toolInputArgs)||[]).map(a=>[a?.inputArgName,importedText(a?.inputArgValue)]))
       const value=/gmail|outlook|email|smtp/i.test(tool)?'Email':/slack/i.test(tool)?'Slack message':/teams/i.test(tool)?'Teams message':null
       if(value){
         const to=/^[^\s@{}<>]+@[^\s@{}<>]+\.[^\s@{}<>]+$/.test(args.to||'')?args.to:'',subject=/[{}\n]/.test(args.subject||'')?'':String(args.subject||'').slice(0,200)
         studio.set(n.id,b.add('action',{name:label,value,credential:'',confirm:true,...(value==='Email'?{to,subject}:{})}))
         b.notes.push(label+': choose the connection it sends with.'+(value==='Email'&&!to?' Add the recipient.':'')+(value==='Email'&&!subject?' Add the subject.':'')+' It sends the previous step’s answer and asks before sending.')
       }else{
         studio.set(n.id,null)
         b.notes.push(label+': connect the tool'+(tool?' '+tool:'')+' to an agent instead.')
       }
     }else if(d.name==='retrieverAgentflow'){
       studio.set(n.id,null)
       const stores=(importParse(i.retrieverKnowledgeDocumentStores)||[]).map(store)
       later.push({id:n.id,run:targets=>{
         const agents=targets.filter(t=>t.type==='agent')
         if(!agents.length)return b.notes.push(label+': add the documents it searched to an agent as knowledge.')
         for(const a of agents)for(const s of stores.length?stores:['Documents'])knowledge(s,a,label)
       }})
     }else if(d.name==='iterationAgentflow'&&containers.has(n.id)){
       const {children,firsts}=containers.get(n.id),from=reads(importedText(i.iterationInput))
       later.push({run:()=>{
         for(const f of firsts){
           const step=studio.get(f.id)
           if(!['agent','function'].includes(step?.type)){b.notes.push(label+': set Repeat for each item on the step that should run once per item.');continue}
           step.each=true
           const source=from&&studio.get(from.from)
           if(from?.field&&source&&edges.some(e=>e.source===from.from&&e.target===f.id))(step.bindings??=[]).push({from:source.id,field:from.field})
           else if(!from)b.notes.push(label+': Flowise repeated over a list written in the flow. Studio repeats '+step.name+' over the list it receives, so send the list in the message.')
         }
         if(children.length>firsts.length)b.notes.push(label+': Studio repeats '+firsts.map(f=>studio.get(f.id)?.name).filter(Boolean).join(', ')+' for each item. The steps after it run once on all the results.')
       }})
     }else{
       studio.set(n.id,null)
       b.notes.push(d.name==='loopAgentflow'?label+': Studio runs each step once, so the loop back to '+String(importParse(i.loopBackToNode)||'').replace(/^[^-]*-/,'')+' was left out.':
         d.name==='executeFlowAgentflow'?label+': import that flow too and add it as a Workflow tool.':
         d.name==='iterationAgentflow'?label+': it had no steps to repeat.':label+': this '+(d.type||d.name)+' step has no Studio equivalent and was left out.')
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
 // Agents after a step, also behind decisions, for documents a retriever step searched.
 const flowiseId=new Map([...studio].filter(([,v])=>v).map(([k,v])=>[v.id,k]))
 const agentsAfter=(id,seen=new Set())=>after(id).flatMap(({node})=>seen.has(node.id)?[]:(seen.add(node.id),node.type==='agent'?[node]:node.type==='decision'?agentsAfter(flowiseId.get(node.id),seen):[]))
 for(const step of later)step.run(step.id?agentsAfter(step.id):[])
 // A decision left with one path, after a loop back was left out, is no longer a choice: its neighbours connect directly.
 for(const d of b.nodes.filter(n=>n.type==='decision')){
   const out=b.edges.filter(([a])=>a===d.id)
   if(out.length!==1)continue
   const into=b.edges.filter(([,c])=>c===d.id).map(([a])=>a)
   b.edges.splice(0,b.edges.length,...b.edges.filter(([a,c])=>a!==d.id&&c!==d.id))
   for(const a of into)b.link(b.nodes.find(n=>n.id===a),b.nodes.find(n=>n.id===out[0][1]))
   b.nodes.splice(b.nodes.indexOf(d),1)
   b.notes.push(d.name+': only one path was left, so this decision was removed and the steps around it connect directly.')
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
if(typeof module!=='undefined')module.exports={importWorkflow,importNote,importFlowise,importAgentsCode,importedText,importedString,importedModel}
