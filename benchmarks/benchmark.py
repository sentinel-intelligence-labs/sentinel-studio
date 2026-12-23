"""Local comparison with smolagents 1.26.1. Only public topics may be used."""
import os, secrets, socket, time, subprocess, json, sys, re, urllib.request
from pathlib import Path
from smolagents import OpenAIModel, ToolCallingAgent, tool

root=Path(__file__).resolve().parent.parent
os.chdir(root)
runtime=root/'.studio-local'
model='Qwen/Qwen3.5-2B'
question=sys.argv[1] if len(sys.argv)>1 else 'What is the state of the art in LLM safety?'
with socket.socket() as s:
    s.bind(('127.0.0.1',0))
    port=str(s.getsockname()[1])
key=secrets.token_hex(32)
url='http://127.0.0.1:'+port
server=subprocess.Popen([runtime/'b13525/llama-server.exe','--host','127.0.0.1','--port',port,'--offline','--no-webui','-m',runtime/'Qwen3.5-2B-Q4_K_M.gguf','--alias',model,'-c','16384','-ngl','99','-np','1','--reasoning','off'],env={**os.environ,'LLAMA_API_KEY':key},stderr=subprocess.DEVNULL,stdout=subprocess.DEVNULL)
try:
    for _ in range(120):
        try:
            with urllib.request.urlopen(url+'/health',timeout=1) as res:
                if res.status==200: break
        except OSError:
            time.sleep(.5)
    else: raise RuntimeError('Local model did not start.')
    data=json.loads(subprocess.check_output(['node','benchmarks/benchmark.cjs',question],env={**os.environ,'BENCH_PORT':port,'BENCH_KEY':key},timeout=330))
    reads=[]
    @tool
    def read_papers(topic: str) -> str:
        """Retrieve the entire frozen set of indexed abstracts once for this research question.
        Args:
            topic: Topic of the research question.
        """
        reads.append(topic)
        return data['evidence']
    llm=OpenAIModel(model_id=model,api_base=url+'/v1',api_key=key,temperature=.1,max_tokens=1600)
    agent=ToolCallingAgent(tools=[read_papers],model=llm,max_steps=3,verbosity_level=0)
    response=str(agent.run(question+'\nUse read_papers once. Answer directly, compare evidence and limitations, and cite individual source IDs like [1]. Use only supplied evidence.'))
    if not reads: raise RuntimeError('Reference agent skipped evidence retrieval.')
    studio,sources=data['answer'].rsplit('## Sources',1)
    def metrics(text):
        return str(len(text.split()))+' words, cited IDs '+str(sorted(set(re.findall(r'(?:\[|\(ID\s+)(\d+)[\]\)]',text))))
    out=Path('.pilot-build/comparison.md')
    out.parent.mkdir(exist_ok=True)
    out.write_text('# Studio and Hugging Face smolagents\n\n'+question+'\n\nBoth used Qwen3.5-2B Q4_K_M and the same indexed abstracts. Studio used '+str(data['calls'])+' model calls. ToolCallingAgent 1.26.1 issued '+str(len(reads))+' request(s) for evidence. Citation counts measure coverage only. Outputs are unverified.\n\n## Studio\n\n'+metrics(studio)+'\n\n'+studio+'\n\n## smolagents\n\n'+metrics(response)+'\n\n'+response+'\n\n## Sources'+sources,encoding='utf8')
    print(metrics(studio),metrics(response),len(reads))
finally:
    server.terminate()
    server.wait(timeout=15)
