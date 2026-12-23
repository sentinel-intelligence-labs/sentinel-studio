# Runs Stanford STORM (knowledge-storm 1.1.1, default settings) on one topic with DeepSeek V4 Pro and DuckDuckGo.
# Usage: python storm_run.py "<topic>" <result.json> <work folder>   (DEEPSEEK_KEY in the environment, proxy.cjs running)
import json, os, sys, time, glob
from knowledge_storm import STORMWikiRunnerArguments, STORMWikiRunner, STORMWikiLMConfigs
from knowledge_storm.lm import DeepSeekModel
from knowledge_storm.rm import DuckDuckGoSearchRM
topic, out, work = sys.argv[1], sys.argv[2], sys.argv[3]
key = os.environ['DEEPSEEK_KEY']
# STORM's example limits, plus 4096 tokens because V4 Pro reasons before it answers. Calls go through proxy.cjs.
def lm(n): return DeepSeekModel(model='deepseek-v4-pro', api_key=key, api_base='http://127.0.0.1:8765', max_tokens=n + 4096, temperature=1.0, top_p=0.9)
cfg = STORMWikiLMConfigs()
cfg.set_conv_simulator_lm(lm(500)); cfg.set_question_asker_lm(lm(500)); cfg.set_outline_gen_lm(lm(400))
cfg.set_article_gen_lm(lm(700)); cfg.set_article_polish_lm(lm(4000))
args = STORMWikiRunnerArguments(output_dir=work)
runner = STORMWikiRunner(args, cfg, DuckDuckGoSearchRM(k=args.search_top_k, safe_search='On', region='us-en'))
t = time.time()
runner.run(topic=topic, do_research=True, do_generate_outline=True, do_generate_article=True, do_polish_article=True)
runner.post_run()
seconds = round(time.time() - t)
def read(p):
  # On Windows STORM writes its files in the system code page.
  b = open(p, 'rb').read()
  try: return b.decode('utf8')
  except UnicodeDecodeError: return b.decode('cp1252')
folder = max(glob.glob(os.path.join(work, '*')), key=os.path.getmtime)
article = read(os.path.join(folder, 'storm_gen_article_polished.txt'))
urls = json.loads(read(os.path.join(folder, 'url_to_info.json'))).get('url_to_unified_index', {})
article += '\n\n## References\n' + '\n'.join(f'[{n}] {u}' for u, n in sorted(urls.items(), key=lambda x: x[1]))
json.dump({'tool': 'STORM 1.1.1', 'question': topic, 'seconds': seconds, 'report': article, 'visited': list(urls)},
          open(out, 'w', encoding='utf8'), ensure_ascii=False, indent=1)
