# Templates vs the projects they are modelled on

Four Studio templates rebuild the design of well-known open-source projects with Studio blocks and our own prompts. Each pair ran on the same inputs, with the same model (DeepSeek V4 Pro) and the same keyless DuckDuckGo search.

## Results (22 December 2026)

| Studio template | Original | Result |
|---|---|---|
| Deep research | [GPT Researcher](https://github.com/assafelovic/gpt-researcher) 0.15.1 | Studio preferred in 5 of 6 blind comparisons |
| Wiki article | [STORM](https://github.com/stanford-oval/storm) 1.1.1 | Studio preferred in 6 of 6 |
| General assistant | [smolagents](https://github.com/huggingface/smolagents) 1.26.1 | Both 15/15 correct |
| Data analyst | [PandasAI](https://github.com/sinaptik-ai/pandas-ai) 3.0.0 | Both 10/10 correct |

**Where the originals win:** they are faster and use fewer tokens. GPT Researcher is about 25% faster. smolagents averages 15 s per task vs Studio's 19 s. PandasAI averages 16 s vs 22 s, with one model call per question. STORM gathers more sources. Studio's agents check their work in more steps; with DeepSeek either costs a few cents per report and under a cent per data question.

**On a local model (23 December 2026):** the General assistant with Gemma 4 12B on a laptop RTX 4080 got 14 of 15 tasks right, at 57 s per task on average.

Three inputs per research template and one judge model is a small sample. Judge scores vary by about a point between runs, so the win counts are the steadier signal. Per-input scores are in [results.json](results.json).

## How it was scored

- **Research and wiki:** a blind pairwise comparison by DeepSeek V4 Pro, run twice per input with the order swapped ([judge.cjs](judge.cjs)). Criteria are from DeepResearch Bench and the STORM paper. Every cited link was opened to check it exists.
- **Assistant and data analyst:** graded against exact answers ([grade.cjs](grade.cjs)). The 15 assistant tasks ([general_tasks.json](general_tasks.json)) include five that need live data a model can't know. The data questions use the Titanic list and a messy orders dataset ([make_data.py](make_data.py)).
- **Fair runs:** Studio runs in a browser as a user would ([studio-run.cjs](studio-run.cjs)). The originals use their default settings, with model calls through [proxy.cjs](proxy.cjs), which retries dropped connections. One fix was needed so GPT Researcher's DuckDuckGo search returned results at all.
- **Since then:** Deep research now shows an editable plan first and can add charts. Its scores above predate that.

<details>
<summary>Run it yourself</summary>

    DEEPSEEK_KEY=... node benchmarks/templates/studio-run.cjs "Deep research" questions.json studio
    DEEPSEEK_KEY=... node benchmarks/templates/studio-run.cjs "Wiki article" topics.json wiki
    DATA_DIR=data DEEPSEEK_KEY=... node benchmarks/templates/studio-run.cjs "Data analyst" data_questions.json data
    DEEPSEEK_KEY=... node benchmarks/templates/studio-run.cjs "General assistant" general_tasks.json general
    MODEL=device:google/gemma-4-12B-it node benchmarks/templates/studio-run.cjs "General assistant" general_tasks.json gemma
    node benchmarks/templates/proxy.cjs            # in another terminal, for the originals
    DEEPSEEK_KEY=... python benchmarks/templates/gptr_run.py "<question>" gptr-1.json
    DEEPSEEK_KEY=... python benchmarks/templates/storm_run.py "<topic>" storm-1.json storm-work
    DEEPSEEK_KEY=... python benchmarks/templates/smol_run.py
    DEEPSEEK_KEY=... python benchmarks/templates/pai_run.py
    DEEPSEEK_KEY=... node benchmarks/templates/judge.cjs gptr studio
    CRIT=wiki DEEPSEEK_KEY=... node benchmarks/templates/judge.cjs storm wiki
    QUESTIONS=general_tasks.json DEEPSEEK_KEY=... node benchmarks/templates/grade.cjs smol general
    DEEPSEEK_KEY=... node benchmarks/templates/grade.cjs pai data
    python benchmarks/templates/make_data.py      # run from benchmarks/templates

The originals, in a Python 3.11 virtual environment:

    pip install gpt-researcher==0.15.1 ddgs langchain-huggingface sentence-transformers
    pip install knowledge-storm==1.1.1 "huggingface_hub==0.25.2" "tokenizers<0.21" "transformers<4.46"
    pip install pandasai==3.0.0 pandasai-litellm tabulate
    pip install "smolagents[litellm,toolkit]==1.26.1" pandas numpy matplotlib openpyxl xlsxwriter requests beautifulsoup4 pip-system-certs

</details>
