# Ready-to-use templates against the projects they are modelled on

Each ready-to-use template rebuilds the design of a leading open-source project with Studio blocks and our own
prompts. This benchmark runs the original and the template on the same inputs, with the same model and the same
kind of search, and compares the results.

| Template | Original | What the original does |
| --- | --- | --- |
| General assistant | [smolagents](https://github.com/huggingface/smolagents) 1.26.1, Hugging Face (about 31k stars) | A code agent: at each step the model writes Python that can call web search and page reading as functions, the code runs in a restricted local interpreter, and the output feeds the next step until the code calls final_answer (up to 20 steps) |
| Deep research | [GPT Researcher](https://github.com/assafelovic/gpt-researcher) 0.15.1 (about 31k stars) | Searches the question, plans three sub-queries from the results, searches and scrapes all four in parallel, keeps the passages closest to each query, writes a report of at least 1,200 words with linked sources |
| Wiki article | [STORM](https://github.com/stanford-oval/storm) 1.1.1, Stanford (about 32k stars) | Finds perspectives on the topic, simulates conversations between writers with those perspectives and a search-grounded expert, drafts and refines an outline, writes each section with numbered citations, then polishes the article with a lead section |
| Data analyst | [PandasAI](https://github.com/sinaptik-ai/pandas-ai) 3.0.0 (about 24k stars) | Shows the model each table's columns and first rows, has it write Python that queries the data, runs the code, retries up to three times on errors and returns a number, text, table or chart |

## Set-up

- Model: DeepSeek V4 Pro for every step of both tools. Studio gets the key through its model dialog.
- Search: DuckDuckGo without a key for both (Tavily is the originals' default, but needs a paid key).
- Studio runs through the editor in a browser, as a user would ([studio-run.cjs](studio-run.cjs)), with a fresh data folder.
- The originals run with their default settings ([gptr_run.py](gptr_run.py), [storm_run.py](storm_run.py)) in a Python 3.11
  virtual environment, with their model calls going through [proxy.cjs](proxy.cjs), which counts tokens and retries
  dropped connections so network trouble does not count against either tool.
- Two changes to the originals, both to make them work as designed: GPT Researcher's DuckDuckGo retriever asks for
  region `wt-wt`, which the current `ddgs` library rejects (every search came back empty), so the runner uses `us-en`;
  and it treats a search snippet longer than 100 characters as the page's full text and never scrapes it, so the
  runner passes only titles and links and GPT Researcher scrapes every result, as it does with Tavily.
- Since December 2026, Deep research first shows a research plan for the user to edit and can add charts to its report.
  The runner approves the plan unchanged. The Deep research scores below were measured before these two changes.
- Scoring ([judge.cjs](judge.cjs)): a blind pairwise comparison by DeepSeek V4 Pro, run twice per input with the order
  swapped. Deep research uses the criteria of DeepResearch Bench (comprehensiveness, depth, instruction following,
  readability); wiki articles use those of the STORM paper (interest, organization, relevance, coverage,
  verifiability). Every cited link is also opened to check that it exists.

Inputs are in [questions.json](questions.json) and [topics.json](topics.json); per-input scores in [results.json](results.json).

The general assistant and the data analyst have exact answers, so it is graded against them instead ([grade.cjs](grade.cjs), DeepSeek V4 Pro told to
accept rounding only). [make_data.py](make_data.py) downloads the Titanic passenger list and generates a messy orders and
customers dataset (day-first dates, missing discounts, a join between two files), and writes the ten questions and
their answers to [data_questions.json](data_questions.json). PandasAI runs with its defaults ([pai_run.py](pai_run.py));
Studio gets the same files through the **Attach** button. Chart questions count when a chart is produced, and every
chart was also looked at. The general assistant has 15 tasks in [general_tasks.json](general_tasks.json): ten everyday ones
(calculations, a CSV to download, a book to count words in, facts to look up, PEP 8, an Excel loan schedule with a
chart) and five harder ones that need a 14 MB dataset, the GitHub or World Bank API, or parsing a whole novel, with
answers a model cannot know from memory. smolagents runs as a `CodeAgent` with its base tools (DuckDuckGo search and
visit_webpage) and pandas, NumPy, matplotlib, openpyxl and requests allowed ([smol_run.py](smol_run.py)); its Python
uses the Windows certificate store (`pip-system-certs`), as Studio does, because a certificate on this network
blocked Python's own. The Excel task also needs a workbook that contains a chart.

## Results (22 December 2026)

**Deep research vs GPT Researcher:** Studio was preferred in 5 of 6 comparisons (one each on the energy-storage question).

| Question | Preferred | Average score (1–10) | Words | Seconds | Links cited / opening |
| --- | --- | --- | --- | --- | --- |
| Rust and Go origins | Studio 2 · 0 | 9.4 vs 7.8 | 2,414 vs 1,608 | 249 vs 202 | 13/11 vs 3/3 |
| Grid-scale energy storage | Studio 1 · 1 | 9.0 vs 8.6 | 2,159 vs 2,477 | 302 vs 236 | 21/19 vs 9/9 |
| EU AI Act and general-purpose AI | Studio 2 · 0 | 9.0 vs 8.4 | 2,494 vs 3,272 | 323 vs 228 | 14/14 vs 8/8 |

**Wiki article vs STORM:** Studio was preferred in 6 of 6 comparisons.

| Topic | Preferred | Average score (1–10) | Words | Seconds | Links cited / opening |
| --- | --- | --- | --- | --- | --- |
| Solid-state battery | Studio 2 · 0 | 8.4 vs 7.5 | 2,755 vs 3,353 | 493 vs 1,082 | 27/27 vs 57/57 |
| CRISPR gene editing in agriculture | Studio 2 · 0 | 8.7 vs 5.6 | 2,772 vs 4,240 | 592 vs 604 | 28/28 vs 64/64 |
| 2024 CrowdStrike outage | Studio 2 · 0 | 8.4 vs 6.6 | 1,460 vs 2,017 | 397 vs 583 | 12/12 vs 37/33 |

What the numbers say, and what they don't:

- GPT Researcher is about 25% faster and makes only three model calls; Studio's planner reads the page excerpts
  between search rounds, so it uses more tokens. With DeepSeek V4 Pro either costs a few cents per report.
- STORM collects more sources (37 to 64) and writes longer articles; the judge preferred Studio's articles for
  organization and for citations that support their sentences. STORM's time is dominated by its many searches,
  which DuckDuckGo throttles.
**General assistant vs smolagents:** both completed 15 of 15 tasks correctly, including the Excel workbook with a chart.

| | Correct | Average seconds | Model calls per task | Tokens per task |
| --- | --- | --- | --- | --- |
| Studio General assistant | 15/15 | 19 (8–46) | 4.3 (1–11) | 24,900 |
| smolagents CodeAgent | 15/15 | 15 (2–50) | 2.9 (1–9) | 12,700 |

- smolagents is faster because one step can run several searches and calculations in a single piece of code;
  Studio calls one tool per turn (or several in parallel). Two page-heavy tasks (counting Nobel laureates from
  Wikipedia, finding the longest Moby-Dick chapter) account for half of Studio's tokens.
- The first run took Studio 25 seconds on average. Two changes to the autonomous agent brought it to 19: it plans only
  for long tasks and never in a turn of its own, and it reviews its draft only when it made files, a tool failed or
  the task took six or more tool calls. Accuracy did not change.
- Token counts vary a lot between runs of the same task, because the agent picks a different route (one run of the
  Nobel task found the Nobel Prize API and used 16k tokens, another read Wikipedia pages and used 131k). Compare tools
  on several runs per task, not one. Since these runs, web pages come back as a focused extract of about 6,000
  characters, and older pages are cut once the conversation is long; that change has not been benchmarked in full.

**Data analyst vs PandasAI:** both answered 10 of 10 correctly.

| | Correct | Average seconds | Model calls per question | Tokens per question |
| --- | --- | --- | --- | --- |
| Studio Data analyst | 10/10 | 22 (12–64) | 4.3 (2–14) | 19,000 |
| PandasAI 3.0.0 | 10/10 | 16 (6–24) | 1 | 2,300 |

- PandasAI writes the code in one model call and only calls the model again on an error. Studio's agent runs a loop:
  it often looks at the data first, runs its script, and checks the output before answering, so the simple questions
  take two or three calls and the ones with a chart take seven or more (one chart run took 14 calls and half of
  Studio's tokens). That costs more tokens; with DeepSeek V4 Pro both are well under a cent per question.
- Studio's answers explain how the figure was found and its charts are more finished (value labels, units, grid).
  In the first round one Studio chart labelled shares of 0.97 as "1.0%"; the template now says to convert shares to
  percent before labelling, and three reruns of that question were all correct.
- Turning off web search for this template (PandasAI has none) cut the average from 36 to 22 seconds.
- Three inputs per template and one judge model is a small sample. Judge scores for the same article vary by about
  one point between runs; the win counts are the steadier signal.

**General assistant on a local model (23 December 2026).** The same 15 tasks, with the model on this computer
instead of DeepSeek: Gemma 4 12B (QAT Q4_0) on an RTX 4080 Laptop GPU with a 32K context, keyless web search and the
answers graded by DeepSeek as above. One run per task.

| | Correct | Average seconds |
| --- | --- | --- |
| Studio General assistant · Gemma 4 12B on device, first run | 13/15 | 58 |
| Studio General assistant · Gemma 4 12B on device, harness changes below | 11/15, then 14/15 after the retry and HTML fixes | 57 |
| Studio General assistant · DeepSeek V4 Pro | 15/15 | 19 |

The middle run showed two failures the harness caused or failed to catch: an intermittent local engine error (500)
ended two tasks, and a timeout ended a third, each losing the work done. A failed request is now retried once and a
model that keeps failing ends the task with what it found. The last full run had no errors; its only miss was task
13 (longest Moby-Dick chapter): its program printed every chapter, the output was cut to fit, and the model gave
up instead of printing only the longest. The note on cut output now says to print only what is needed.

- Task 10 (loan schedule in Excel): the workbook and its chart were right, but the model never shared the file and
  wrote a made-up `sandbox:/` link. Studio now shares a workspace file the answer names and removes such links; the
  rerun passed.
- Task 12 (Flask releases in 2023): the first run ended in a local engine error after 36 tool calls. On the rerun
  the agent ran into search rate limits, never tried the GitHub API, and said honestly that it could not finish.
  DeepSeek used the API.
- **Thinking before answering.** Studio turns reasoning off on device for speed. With it on (a setup with Think
  before answering), Gemma solved all four of the hardest tasks (5, 10, 12, 13) in one run, against three of four with
  it off, in 13 minutes against 10. Some tasks took longer per step, others were faster because the model picked a
  better route.
- Most tasks took 8 to 40 seconds. The longest runs were the ones with many steps (Excel, web lists).

## Running it

    DEEPSEEK_KEY=... node benchmarks/templates/studio-run.cjs "Deep research" questions.json studio
    DEEPSEEK_KEY=... node benchmarks/templates/studio-run.cjs "Wiki article" topics.json wiki
    DATA_DIR=data DEEPSEEK_KEY=... node benchmarks/templates/studio-run.cjs "Data analyst" data_questions.json data
    node benchmarks/templates/proxy.cjs            # in another terminal, for the originals
    DEEPSEEK_KEY=... python benchmarks/templates/gptr_run.py "<question>" gptr-1.json
    DEEPSEEK_KEY=... python benchmarks/templates/storm_run.py "<topic>" storm-1.json storm-work
    DEEPSEEK_KEY=... node benchmarks/templates/judge.cjs gptr studio
    CRIT=wiki DEEPSEEK_KEY=... node benchmarks/templates/judge.cjs storm wiki
    DEEPSEEK_KEY=... node benchmarks/templates/studio-run.cjs "General assistant" general_tasks.json general
    MODEL=device:google/gemma-4-12B-it node benchmarks/templates/studio-run.cjs "General assistant" general_tasks.json gemma
    DEEPSEEK_KEY=... python benchmarks/templates/smol_run.py
    QUESTIONS=general_tasks.json DEEPSEEK_KEY=... node benchmarks/templates/grade.cjs smol general
    python benchmarks/templates/make_data.py      # run from benchmarks/templates; writes data/ and data_questions.json
    DEEPSEEK_KEY=... python benchmarks/templates/pai_run.py
    DEEPSEEK_KEY=... node benchmarks/templates/grade.cjs pai data

Install the originals with `pip install gpt-researcher==0.15.1 ddgs langchain-huggingface sentence-transformers` and
`pip install knowledge-storm==1.1.1 "huggingface_hub==0.25.2" "tokenizers<0.21" "transformers<4.46"` (STORM 1.1.1
needs these older Hugging Face libraries). GPT Researcher uses local `all-MiniLM-L6-v2` embeddings, since DeepSeek
has no embedding API. PandasAI: `pip install pandasai==3.0.0 pandasai-litellm tabulate`. smolagents:
`pip install "smolagents[litellm,toolkit]==1.26.1" pandas numpy matplotlib openpyxl xlsxwriter requests beautifulsoup4 pip-system-certs`.
