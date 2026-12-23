# Runs PandasAI 3.0 (default settings) on each data question with DeepSeek V4 Pro through the counting proxy.
import json, os, sys, time, glob, shutil
os.environ['DEEPSEEK_API_KEY'] = os.environ['DEEPSEEK_KEY']
import pandasai as pai
from pandasai_litellm.litellm import LiteLLM
pai.config.set({'llm': LiteLLM(model='deepseek/deepseek-v4-pro', api_base='http://127.0.0.1:8765')})
questions = json.load(open('data_questions.json', encoding='utf8'))
only = [int(x) for x in os.environ.get('ONLY', '').split(',') if x]
for i, item in enumerate(questions, 1):
  if only and i not in only: continue
  dfs = [pai.read_csv('data/' + f) for f in item['files']]
  t = time.time()
  try:
    r = pai.chat(item['question'], *dfs)
    kind = type(r).__name__
    answer = str(r.value) if kind != 'DataFrameResponse' else r.value.to_markdown()
    chart = kind == 'ChartResponse'
    if chart:
      os.makedirs('pai-charts', exist_ok=True); shutil.copy(r.value, f'pai-charts/q{i}.png')
    code = getattr(r, 'last_code_executed', '')
  except Exception as e:
    kind, answer, chart, code = 'error', f'Error: {e}', False, ''
  json.dump({'start': t, 'end': time.time(), 'tool': 'PandasAI 3.0.0', 'question': item['question'], 'seconds': round(time.time() - t, 1),
             'type': kind, 'report': answer, 'chart': chart, 'code': code}, open(f'pai-{i}.json', 'w', encoding='utf8'), ensure_ascii=False, indent=1)
  print(i, kind, round(time.time() - t), answer[:120].replace('\n', ' '), flush=True)
