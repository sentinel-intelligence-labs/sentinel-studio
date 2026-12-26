const test=require('node:test')
const assert=require('node:assert/strict')
const {importWorkflow,importedText,importedString}=require('../web/runtime/importers')
const {deploymentSpec}=require('../web/runtime/remote')

const node=(id,name,label,inputs={},extra={})=>({id,type:'agentFlow',position:{x:0,y:0},data:{id,name,label,inputs,...extra}})
const edge=(source,target,sourceHandle=source+'-output-x')=>({source,target,sourceHandle,targetHandle:target,id:source+'-'+target})
const mention=(id,label)=>'<span class="variable" data-type="mention" data-id="'+id+'" data-label="'+label+'">{{ '+label+' }}</span>'
const named=(project,name)=>project.nodes.find(n=>n.name===name)
const edges=project=>project.edges.map(([a,b])=>project.nodes.find(n=>n.id===a).name+' > '+project.nodes.find(n=>n.id===b).name).sort()
// Studio gives agents without a model the workspace default; the tests use a fixed one.
const valid=project=>{for(const n of project.nodes)if(['agent','decision'].includes(n.type)&&!n.model&&n.type==='agent')n.model='gpt-4.1-mini';return deploymentSpec(project)}

test('Flowise editor text becomes plain text with its variables kept',()=>{
  assert.equal(importedText('<p>Answer '+mention('question','question')+' briefly.</p><p>Use &lt;b&gt; &amp; lists:</p><ul><li>one</li></ul>'),'Answer {question} briefly.\nUse <b> & lists:\n- one')
})

test('a Flowise agentflow becomes agents, a decision and notes, with skipped steps bridged',()=>{
  const flow={nodes:[
    node('startAgentflow_0','startAgentflow','Start',{startInputType:'chatInput',startState:[{key:'query',value:''}]}),
    node('conditionAgentAgentflow_0','conditionAgentAgentflow','Is it AI?',{conditionAgentModel:'chatOpenAI',conditionAgentModelConfig:{modelName:'gpt-4o-mini'},conditionAgentScenarios:[{scenario:'AI related'},{scenario:'General'}]}),
    node('retrieverAgentflow_0','retrieverAgentflow','Search papers',{retrieverKnowledgeDocumentStores:[{documentStore:'570d:ai paper'}]}),
    node('agentAgentflow_0','agentAgentflow','Researcher',{agentModel:'chatAnthropic',agentModelConfig:{modelName:'claude-sonnet-5-5'},
      agentMessages:[{role:'system',content:'<p>You answer '+mention('question','question')+' from papers.</p>'}],agentTools:[{agentSelectedTool:'tavilyAPI'},{agentSelectedTool:'jiraTool'}],
      agentKnowledgeDocumentStores:[{documentStore:'99ab:handbook'}],agentEnableMemory:true}),
    node('llmAgentflow_0','llmAgentflow','Small talk',{llmModel:'chatOllama',llmModelConfig:{modelName:'llama3'},llmMessages:[],llmUserMessage:'<p>Reply kindly.</p>',
      llmStructuredOutput:[{key:'reply',type:'string',description:'the answer'}]}),
    node('humanInputAgentflow_0','humanInputAgentflow','Check',{humanInputDescription:'<p>Is this right?</p>'}),
    node('loopAgentflow_0','loopAgentflow','Again',{loopBackToNode:'conditionAgentAgentflow_0-Is it AI?',maxLoopCount:3}),
    {id:'stickyNoteAgentflow_0',type:'stickyNote',data:{name:'stickyNoteAgentflow',label:'Sticky Note',inputs:{note:'Ask about papers.'}}}],
  edges:[edge('startAgentflow_0','conditionAgentAgentflow_0'),edge('conditionAgentAgentflow_0','retrieverAgentflow_0','conditionAgentAgentflow_0-output-0'),
    edge('conditionAgentAgentflow_0','llmAgentflow_0','conditionAgentAgentflow_0-output-1'),edge('retrieverAgentflow_0','agentAgentflow_0'),
    edge('agentAgentflow_0','humanInputAgentflow_0'),edge('humanInputAgentflow_0','loopAgentflow_0')]}
  const [{project,notes}]=importWorkflow(JSON.stringify(flow),'Paper desk')
  assert.equal(project.name,'Paper desk')
  assert.deepEqual(edges(project),['Chat memory > Researcher','Check > Answer','Is it AI? > Researcher','Is it AI? > Small talk','Question > Is it AI?','Researcher > Check','Small talk > Answer','Web research > Researcher','ai paper > Researcher','handbook > Researcher'])
  const decision=named(project,'Is it AI?')
  assert.equal(decision.model,'gpt-4o-mini')
  assert.deepEqual(decision.rules.map(r=>[project.nodes.find(n=>n.id===r.target).name,r.topic]),[['Researcher','AI related'],['Small talk','General']])
  const researcher=named(project,'Researcher')
  assert.equal(researcher.model,'claude:claude-sonnet-5-5')
  assert.equal(researcher.instructions,'You answer {question} from papers.')
  assert.equal(researcher.toolMode,'Automatic')
  const talk=named(project,'Small talk')
  assert.equal(talk.model,undefined)
  assert.equal(talk.instructions,'For each request: Reply kindly.')
  assert.equal(talk.output,'JSON')
  assert.equal(talk.schema,'reply (text): the answer')
  assert.equal(named(project,'ai paper').type,'knowledge')
  assert.equal(named(project,'Check').type,'approval')
  assert.equal(named(project,'Check').value,'Is this right?')
  assert.equal(named(project,'Note').value,'Ask about papers.')
  for(const pattern of [/Flow state \(query\)/,/Search papers: add the documents/,/recreate the jiraTool tool/,/“handbook”/,/Ollama models run in Studio as local models/,/loop back to Is it AI\?/])
    assert.ok(notes.some(n=>pattern.test(n)),String(pattern))
  assert.match(named(project,'Import notes').value,/^Imported from Flowise\. Check these before you run it:\n- /)
  valid(project)
})

test('rule conditions route on the value they compared, and the else branch is the fallback',()=>{
  const flow={nodes:[node('startAgentflow_0','startAgentflow','Start'),node('llmAgentflow_0','llmAgentflow','Supervisor',{llmModel:'chatOpenAI',llmModelConfig:{modelName:'gpt-4.1'},llmMessages:[{role:'system',content:'Pick SOFTWARE or FINISH.'}]}),
    node('conditionAgentflow_0','conditionAgentflow','Next?',{conditions:[{type:'string',value1:'<p>'+mention('$flow.state.next','$flow.state.next')+'</p>',operation:'equal',value2:'<p>SOFTWARE</p>'}]}),
    node('agentAgentflow_0','agentAgentflow','Engineer',{agentModel:'chatOpenAI',agentModelConfig:{modelName:'gpt-4.1'}}),node('agentAgentflow_1','agentAgentflow','Final',{agentModel:'chatOpenAI',agentModelConfig:{modelName:'gpt-4.1'}})],
  edges:[edge('startAgentflow_0','llmAgentflow_0'),edge('llmAgentflow_0','conditionAgentflow_0'),edge('conditionAgentflow_0','agentAgentflow_0','conditionAgentflow_0-output-0'),edge('conditionAgentflow_0','agentAgentflow_1','conditionAgentflow_0-output-1')]}
  const [{project,notes}]=importWorkflow(JSON.stringify(flow))
  assert.equal(project.name,'Flowise flow')
  assert.deepEqual(named(project,'Next?').rules.map(r=>r.topic),['SOFTWARE','*'])
  assert.ok(notes.some(n=>/\{\$flow\.state\.next\} equal SOFTWARE/.test(n)))
  valid(project)
})

test('a Flowise chatflow becomes an agent with its model, prompt, tools and memory, also from an Export all file',()=>{
  const c=(id,name,label,category,inputs={})=>({id,type:'customNode',position:{x:id.endsWith('1')?400:0,y:0},data:{id,name,label,category,inputs}})
  const flow={nodes:[c('chatAnthropic_0','chatAnthropic','ChatAnthropic','Chat Models',{modelName:'claude-haiku-5-5'}),c('calculator_0','calculator','Calculator','Tools'),
    c('customTool_0','customTool','Custom Tool','Tools'),c('bufferMemory_0','bufferMemory','Buffer Memory','Memory'),c('pinecone_0','pinecone','Pinecone','Vector Stores'),
    c('toolAgent_0','toolAgent','Tool Agent','Agents',{model:'{{chatAnthropic_0.data.instance}}',tools:['{{calculator_0.data.instance}}','{{customTool_0.data.instance}}'],memory:'{{bufferMemory_0.data.instance}}',systemMessage:'You are a helpful AI assistant.'}),
    c('conversationalRetrievalQAChain_1','conversationalRetrievalQAChain','Docs QA','Chains',{model:'{{chatAnthropic_0.data.instance}}',vectorStoreRetriever:'{{pinecone_0.data.instance}}',responsePrompt:'Answer from the context.'})],
  edges:[]}
  const all={ChatFlow:[{name:'Helpdesk',flowData:JSON.stringify(flow)}],AgentFlow:[],Tool:[{name:'ignored'}]}
  const results=importWorkflow(JSON.stringify(all))
  assert.equal(results.length,1)
  const {project,notes}=results[0]
  assert.equal(project.name,'Helpdesk')
  assert.deepEqual(edges(project),['Calculator > Tool Agent','Chat memory > Tool Agent','Docs QA > Answer','Question > Tool Agent','Tool Agent > Docs QA'])
  assert.equal(named(project,'Tool Agent').model,'claude:claude-haiku-5-5')
  assert.equal(named(project,'Tool Agent').instructions,'You are a helpful AI assistant.')
  assert.equal(named(project,'Docs QA').instructions,'Answer from the context.')
  for(const pattern of [/one after another/,/recreate the Custom Tool tool/,/documents of Pinecone/])assert.ok(notes.some(n=>pattern.test(n)),String(pattern))
  valid(project)
})

test('other files are refused with a hint',()=>{
  assert.throws(()=>importWorkflow('{"nodes":[{"id":"a","type":"agent"}],"edges":[]}'),/Studio project/)
  assert.throws(()=>importWorkflow('{"hello":1}'),/No Flowise flow/)
  assert.throws(()=>importWorkflow('{oops'),/not valid JSON/)
  assert.throws(()=>importWorkflow('print("hi")'),/Flowise export/)
  assert.throws(()=>importWorkflow('from agents import Agent\nprint(1)'),/No agents found/)
})

test('string literals in exported code are read as Python and TypeScript do',()=>{
  assert.equal(importedString('x="""Line one\nLine "two"."""',2),'Line one\nLine "two".')
  assert.equal(importedString('x="Tab\\there\\n\\u00e9"',2),'Tab\there\né')
  assert.equal(importedString('x=r"C:\\new"',2),'C:\\new')
  assert.equal(importedString('x=("Hello, "\n  "world")',2),'Hello, world')
  assert.equal(importedString('x: `Multi\nline ${y}`',3),'Multi\nline ${y}')
  assert.equal(importedString('x=build()',2),null)
})

const python=`from agents import WebSearchTool, Agent, ModelSettings, TResponseInputItem, Runner, RunConfig, trace
from pydantic import BaseModel

# Tool definitions
web_search_preview = WebSearchTool(
  search_context_size="medium",
  user_location={
    "type": "approximate"
  }
)
classifier = Agent(
  name="Classifier",
  instructions="""Classify the request as billing or technical.
Reply with one word (billing, technical).""",
  model="gpt-5-nano",
  model_settings=ModelSettings(
    store=True
  )
)

researcher = Agent(
  name="Researcher",
  instructions="You research the question on the web.\\nCite sources.",
  model="gpt-5",
  tools=[
    web_search_preview
  ],
  model_settings=ModelSettings(store=True)
)

class WorkflowInput(BaseModel):
  input_as_text: str

# Main code entrypoint
async def run_workflow(workflow_input: WorkflowInput):
  with trace("Support desk"):
    workflow = workflow_input.model_dump()
    conversation_history: list[TResponseInputItem] = [
      {"role": "user", "content": [{"type": "input_text", "text": workflow["input_as_text"]}]}
    ]
    classifier_result_temp = await Runner.run(
      classifier,
      input=[*conversation_history],
      run_config=RunConfig(trace_metadata={"__trace_source__": "agent-builder"})
    )
    researcher_result_temp = await Runner.run(
      researcher,
      input=[*conversation_history]
    )
    return researcher_result_temp.final_output_as(str)
`

test('Agent Builder Python code becomes agents in the order the workflow runs them',()=>{
  const [{project,notes}]=importWorkflow(python)
  assert.equal(project.name,'Support desk')
  assert.deepEqual(edges(project),['Classifier > Researcher','Question > Classifier','Researcher > Answer','Web research > Researcher'])
  assert.equal(named(project,'Classifier').instructions,'Classify the request as billing or technical.\nReply with one word (billing, technical).')
  assert.equal(named(project,'Classifier').model,'gpt-5-nano')
  assert.equal(named(project,'Researcher').instructions,'You research the question on the web.\nCite sources.')
  assert.equal(named(project,'Researcher').toolMode,'Automatic')
  assert.deepEqual(notes,[])
  valid(project)
})

test('Agent Builder TypeScript code keeps its tools and notes what needs rebuilding',()=>{
  const ts=`import { webSearchTool, fileSearchTool, hostedMcpTool, tool, Agent, AgentInputItem, Runner, withTrace } from "@openai/agents";
import { z } from "zod";

// Tool definitions
const lookupOrder = tool({
  name: "lookupOrder",
  description: "Find an order",
  parameters: z.object({ id: z.string() }),
  execute: async (input: {id: string}) => { return "shipped"; },
});
const webSearchPreview = webSearchTool({
  searchContextSize: "medium"
})
const fileSearch = fileSearchTool([
  "vs_68d"
])
const mcp = hostedMcpTool({ serverLabel: "crm", serverUrl: "https://crm.example.com/mcp" })
const triage = new Agent({
  name: "Triage",
  instructions: \`Decide if the customer wants a refund.
Answer yes or no.\`,
  model: "gpt-4.1-mini",
  outputType: TriageSchema,
  modelSettings: { temperature: 1, store: true }
});

const supportAgent = new Agent({
  name: "Support agent",
  instructions: "Help the customer with their order.",
  model: "gpt-4.1",
  tools: [
    lookupOrder,
    webSearchPreview,
    fileSearch,
    mcp
  ],
  modelSettings: { store: true }
});

type WorkflowInput = { input_as_text: string };

export const runWorkflow = async (workflow: WorkflowInput) => {
  return await withTrace("Order help", async () => {
    const conversationHistory: AgentInputItem[] = [{ role: "user", content: [{ type: "input_text", text: workflow.input_as_text }] }];
    const runner = new Runner({ traceMetadata: { __trace_source__: "agent-builder" } });
    const triageResultTemp = await runner.run(triage, [...conversationHistory]);
    if (triageResultTemp.finalOutput.refund == "yes") {
      const supportAgentResultTemp = await runner.run(supportAgent, [...conversationHistory]);
      return supportAgentResultTemp.finalOutput;
    }
  });
}
`
  const [{project,notes}]=importWorkflow(ts)
  assert.equal(project.name,'Order help')
  assert.deepEqual(edges(project),['Question > Triage','Support agent > Answer','Triage > Support agent','Web research > Support agent'])
  assert.equal(named(project,'Triage').instructions,'Decide if the customer wants a refund.\nAnswer yes or no.')
  for(const pattern of [/Triage: it returned structured output/,/recreate the lookupOrder tool/,/vector stores/,/MCP server/,/If\/else branches/])assert.ok(notes.some(n=>pattern.test(n)),String(pattern))
  assert.equal(notes.length,5)
  valid(project)
})

// Flowise's own Agentflow V2 templates (tests/fixtures/flowise, Apache 2.0).
const fixtures=require('node:path').join(__dirname,'fixtures','flowise')
const template=name=>importWorkflow(require('node:fs').readFileSync(require('node:path').join(fixtures,name+'.json'),'utf8'),name)[0]

test('every Flowise template imports into a valid project once its connections and addresses are filled in',()=>{
  for(const file of require('node:fs').readdirSync(fixtures).filter(f=>f.endsWith('.json'))){
    const {project,notes}=template(file.replace(/\.json$/,''))
    for(const n of project.nodes){
      if(n.type==='action')Object.assign(n,{credential:'TEAM',...(n.value==='Email'?{to:'ops@example.com',subject:'Reply'}:{})})
      if(n.type==='tool'&&n.value==='HTTP API'&&!n.url)n.url='https://api.example.com/run'
    }
    assert.doesNotThrow(()=>valid(project),file)
    for(const n of project.nodes.filter(n=>n.type==='knowledge'))assert.ok(notes.some(s=>s.includes('“'+n.name+'”')),file)
  }
})

test('Flowise iterations repeat their step over the list field the planner writes',()=>{
  const {project}=template('deep-research-with-subagents')
  const planner=named(project,'Planner'),sub=named(project,'SubAgent')
  assert.equal(planner.output,'JSON')
  assert.match(planner.schema,/^subagents \(list\): A list of subagents to perform research task\. Each item is JSON with task \(The research task for subagent\)$/)
  assert.equal(sub.each,true)
  assert.deepEqual(sub.bindings,[{from:planner.id,field:'subagents'}])
  assert.ok(!project.nodes.some(n=>n.type==='decision'))
  assert.ok(edges(project).includes('SubAgent > Writer Agent'))
})

test('a Flowise condition on a structured field routes by that field',()=>{
  const {project,notes}=template('supervisor-worker')
  const supervisor=named(project,'Supervisor'),check=project.nodes.find(n=>n.type==='decision')
  assert.match(supervisor.schema,/^next \(text\): next worker to act\. One of: FINISH, SOFTWARE, REVIEWER$/m)
  assert.equal(check.routeField,'next')
  assert.deepEqual(check.rules.map(r=>r.topic).sort(),['*','REVIEWER','SOFTWARE'])
  assert.ok(!notes.some(n=>/Flowise compared values/.test(n)))
})

test('Flowise tools, requests, custom functions and retrievers become Studio steps',()=>{
  const hitl=template('human-in-the-loop').project
  const email=hitl.nodes.find(n=>n.type==='action')
  assert.deepEqual([email.name,email.value,email.confirm,email.to],['Send Email','Email',true,''])
  assert.deepEqual(template('workplace-chat').project.nodes.filter(n=>n.type==='action').map(n=>n.value),['Slack message','Teams message'])
  const api=template('interacting-with-api').project
  const get=named(api,'get_events'),post=named(api,'create_event')
  assert.deepEqual([get.value,get.method,get.url,get.params],['HTTP API','GET','http://localhost:5566/events?limit={{limit}}','limit: Limit the number of items to get. ?limit=10'])
  assert.equal(post.body,'{"name":"{{name}}","date":"{{date}}","location":"{{location}}"}')
  assert.equal(named(api,'Send HTTP Request').toolMode,'All connected')
  const sql=template('sql-agent')
  assert.ok(sql.notes.some(n=>/Get DB Schema: its JavaScript uses Node\.js packages/.test(n)))
  const rag=template('agentic-rag').project
  assert.deepEqual(edges(rag).filter(e=>e.startsWith('ai paper')).sort(),['ai paper > Generate Response','ai paper > Regenerate Question'])
})

test('a Flowise custom function without packages becomes a JavaScript code step',()=>{
  const flow={nodes:[node('startAgentflow_0','startAgentflow','Start'),node('customFunctionAgentflow_0','customFunctionAgentflow','Shout',{customFunctionInputVariables:[{variableName:'name',variableValue:'x'}],customFunctionJavascriptFunction:'return $name.toUpperCase()'}),
    node('llmAgentflow_0','llmAgentflow','Reply',{llmModel:'chatOpenAI',llmModelConfig:{modelName:'gpt-4.1'}})],edges:[edge('startAgentflow_0','customFunctionAgentflow_0'),edge('customFunctionAgentflow_0','llmAgentflow_0')]}
  const [{project}]=importWorkflow(JSON.stringify(flow))
  const step=named(project,'Shout')
  assert.equal(step.type,'function')
  assert.equal(step.steps[0].op,'JavaScript')
  assert.match(step.steps[0].a,/const \$name = text\n[\s\S]*return \$name\.toUpperCase\(\)/)
  valid(project)
})
