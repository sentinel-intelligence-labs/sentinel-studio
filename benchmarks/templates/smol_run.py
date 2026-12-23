# Runs a smolagents CodeAgent (default loop, base tools: DuckDuckGo search and visit_webpage) on each task in
# general_tasks.json with DeepSeek V4 Pro through the counting proxy. Each task gets its own working folder,
# and the files the agent writes there are kept for grading.
import json, os, sys, time
os.environ['DEEPSEEK_API_KEY'] = os.environ['DEEPSEEK_KEY']
from smolagents import CodeAgent, LiteLLMModel
here = os.path.dirname(os.path.abspath(__file__))
tasks = json.load(open(os.path.join(here, 'general_tasks.json'), encoding='utf8'))
only = [int(x) for x in os.environ.get('ONLY', '').split(',') if x]
imports = ['pandas', 'pandas.*', 'numpy', 'numpy.*', 'matplotlib', 'matplotlib.*', 'openpyxl', 'openpyxl.*', 'xlsxwriter',
           'requests', 'bs4', 'json', 'csv', 'urllib.*']
for i, item in enumerate(tasks, 1):
  if only and i not in only: continue
  work = os.path.join(here, 'smol-files', f'q{i}'); os.makedirs(work, exist_ok=True); os.chdir(work)
  model = LiteLLMModel(model_id='deepseek/deepseek-v4-pro', api_base='http://127.0.0.1:8765')
  agent = CodeAgent(tools=[], model=model, add_base_tools=True, additional_authorized_imports=imports)
  t = time.time()
  try: answer = str(agent.run(item['question']))
  except Exception as e: answer = f'Error: {e}'
  tokens = agent.monitor.get_total_token_counts()
  steps = sum(1 for s in agent.memory.steps if type(s).__name__ == 'ActionStep')
  files = [os.path.relpath(os.path.join(work, f), here) for f in os.listdir(work)]
  json.dump({'start': t, 'end': time.time(), 'tool': 'smolagents CodeAgent', 'question': item['question'],
             'seconds': round(time.time() - t, 1), 'steps': steps, 'tokens': tokens.input_tokens + tokens.output_tokens,
             'report': answer, 'files': files}, open(os.path.join(here, f'smol-{i}.json'), 'w', encoding='utf8'), ensure_ascii=False, indent=1)
  print(i, round(time.time() - t), 's', steps, 'steps', tokens.input_tokens + tokens.output_tokens, 'tokens', answer[:100].replace('\n', ' '), flush=True)
