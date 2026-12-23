# Runs GPT Researcher's standard research report on one question with DeepSeek and DuckDuckGo.
import asyncio, json, os, sys, time
os.environ['DEEPSEEK_API_KEY'] = os.environ['DEEPSEEK_KEY']
os.environ.update({
  'RETRIEVER': 'duckduckgo',
  'EMBEDDING': 'huggingface:sentence-transformers/all-MiniLM-L6-v2',
  'FAST_LLM': 'deepseek:deepseek-v4-pro', 'SMART_LLM': 'deepseek:deepseek-v4-pro', 'STRATEGIC_LLM': 'deepseek:deepseek-v4-pro',
  'FAST_TOKEN_LIMIT': '6000', 'SMART_TOKEN_LIMIT': '12000', 'STRATEGIC_TOKEN_LIMIT': '8000',
})
import langchain_openai
_Chat = langchain_openai.ChatOpenAI
class _Proxied(_Chat):
  # Route GPT Researcher's DeepSeek calls through the local usage-counting proxy.
  def __init__(self, **kw):
    if 'deepseek' in str(kw.get('openai_api_base', '')): kw['openai_api_base'] = 'http://127.0.0.1:8765'
    super().__init__(**kw)
langchain_openai.ChatOpenAI = _Proxied
from gpt_researcher import GPTResearcher
# ddgs 9 rejects GPT Researcher's 'wt-wt' region (it tries wt.wikipedia.org and returns nothing). Same search, valid region.
from gpt_researcher.retrievers.duckduckgo import duckduckgo as _ddg
def _search(self, max_results=5):
  # GPT Researcher takes a snippet over 100 characters as the page's full text and skips scraping it.
  # Dropping the snippet makes it scrape every result, as it does with its default Tavily retriever.
  try: return [{'title': r.get('title'), 'href': r.get('href')} for r in self.ddg.text(self.query, region='us-en', max_results=max_results)]
  except Exception as e: print('Search error:', e); return []
_ddg.Duckduckgo.search = _search
async def main(q, out):
  t = time.time()
  r = GPTResearcher(query=q, report_type='research_report')
  await r.conduct_research()
  report = await r.write_report()
  json.dump({'start': t, 'end': time.time(), 'tool': 'GPT Researcher 0.15.1', 'question': q, 'seconds': round(time.time()-t), 'report': report,
             'visited': list(r.get_source_urls()), 'costs': r.get_costs()}, open(out, 'w', encoding='utf8'), ensure_ascii=False, indent=1)
asyncio.run(main(sys.argv[1], sys.argv[2]))
