# Sentinel Studio user guide

**Windows:** Extract the full Windows ZIP and double-click **Start Sentinel Studio.cmd**. **macOS:** Unpack the macOS package (Apple silicon or Intel), double-click **Start Sentinel Studio.command**. The package is not signed by Apple, so macOS blocks it the first time: open **System Settings → Privacy & Security**, scroll down and choose **Open Anyway** (the button is there for about an hour after you tried to open the file). **Linux:** Unpack the Linux package (x64 or arm64) with `tar -xzf` and run `./start-sentinel-studio.sh`. Keep the launcher open while using the app, or choose **Settings → Keep Studio running** (see [Keep Studio running](#keep-studio-running)). No separate Node.js installation is needed. Studio opens in a window of its own when Chrome, Edge, Brave or Chromium is installed, and otherwise in your default browser; set `window` to `browser` in studio.config.json for a browser tab.

**Docker:** Build the image from the repository (`docker build -t sentinel-studio .`) and run it with `docker run -p 127.0.0.1:4180:4180 -v studio-data:/data sentinel-studio`. Open the link with `?access=…` that the container prints; it sets a cookie, so later visits need no link. Set STUDIO_ACCESS_TOKEN (at least 24 characters) to choose the token. Keep the `127.0.0.1:` prefix and the same port on both sides: this is Studio for one person, with that person's keys and shell, not a team server. Local models run on the processor unless you pass a graphics card to the container.

**Hosted teams:** The team edition is part of Sentinel Studio Pro, a paid add-on (see [Editions](https://sentinel-intelligence.ai/en/studio/#editions)). Follow pro/TEAM.md in the team server package. Projects are personal to each sign-in. The team edition uses browser search and hosted AI models. This edition does not use the customer's GPU.

**Self-hosted agents:** Use **Test & deploy → Deploy → New server** for a single workflow. The server archive has its own SETUP.md.

Studio opens on your projects' tabs; an empty canvas offers **Describe a task**, **Templates** and **Build manually**. **My projects** (top left, or **File → My projects…**) lists every project, including tabs you closed, which open again from there; search or rename them there, or start a **Blank canvas**. For a first try, choose **Templates → Run example**, or **Use my notes** to ask about your own document. To build step by step, choose **Describe a task → My documents → Preview workflow**, paste notes or select a document, enter a sample question and choose **Create and try**. Press Send for matching passages. Choose **Add agent** in the preview for a written answer. New document writers require a matching citation by default. If no passage matches, the agent skips generation. If a citation is missing or invalid, it shows the retrieved text. A citation does not establish the accuracy of a claim. Use **Export projects** in My projects to download a ZIP of project JSON files.

## General assistant

Choose **Templates → General assistant**. With **Work autonomously** on (the default), you get the autonomous assistant described under Autonomous agents. Turn it off to build an assistant from tools you choose. Review the suggested tools and select **Create assistant**. The model can answer directly, select one tool, or use earlier results to choose another. Each tool is an editable connection on the canvas. The starter remembers four turns and allows up to six tool calls per message. In a local Studio test with the suggested tools, you decide whether to allow online access when the assistant first requests it for that message. Deployed workflows use their configured service permissions.

## Autonomous agents

An autonomous agent works through a task by itself, the way a coding agent does. Give it a request such as “Download a year of daily prices for five companies, calculate the correlations of their returns and make an Excel report with charts.” It plans the steps, searches the web for a data source, downloads the data, writes and runs Python, reads errors and fixes its code, and shares the finished file. You don't set up any of these steps beforehand.

**When a step fails.** Studio keeps track of the steps that failed and never worked later in the task, such as a form that was not sent or a file that was not written. Before the agent finishes, it is told about them and either does them another way or says plainly in its answer what was not done and why. The chat also shows a **Not done** line for each one, from what Studio saw, whatever the answer says.

**Turn it on.** **General assistant** starts with **Work autonomously** selected. For any agent with an AI model, select **Work autonomously** under Resources. **Capabilities, code and limits** below it sets whether the agent may run code, what else it may use, and, if you want one, a limit on steps per task. By default there is no limit on steps or time: the agent works until the task is done, and a run that only repeats itself is stopped. A workflow budget, if you set one, still applies. A general assistant that works autonomously starts with only chat input, the assistant, memory and chat output. It finds the tools it needs while it works, so you don't pick tools in advance.

**Watch it work.** Below an autonomous agent, the canvas shows a dashed card for each kind of thing it may use, from its settings: Web search, Web pages, Python code, Commands, Python packages, Skills, Specialists and Files. Cards it hasn't used are faded; click one to change what the agent may use. While the agent works, the card in use pulses, a number shows how often it was used, and each Studio tool it calls gets a card too. Click a card to see each step: the code it ran, the addresses it opened or the searches it made, with results and problems. The cards aren't blocks: they aren't saved, deployed or undone, and the next run replaces them. When the agent used one of Studio's tools or your read-only My tools, its card offers **Keep as a tool block**, which connects that tool to the agent. In the test panel the run's steps stay under **Steps** until your next message. During a run you can pan, zoom and open these cards. Editing waits until the run ends or you choose Stop.

**What it can use:**
- **Web search and pages.** It uses Tavily when a key is set in Settings → Keys & connections, otherwise DuckDuckGo, which gives fewer results and is rate limited. It opens public pages and downloads files such as CSV, JSON or Excel, up to 20 MB each. Addresses on this computer or a private network are refused, as with Read web page.
- **A private workspace.** Each task gets its own folder. Knowledge blocks connected to the agent are copied into it as files. The agent can list, read, search, write and edit files there. It edits a file by replacing one exact passage, as coding agents do, so it fixes a script without writing it out again. When code prints more than fits in the agent's view, the whole output is saved in the workspace under `outputs/` and the agent can search it. Workspaces are deleted after 24 hours.
- **A code sandbox** (Studio on Windows x64, macOS and Linux). Python runs in WebAssembly with the standard library, NumPy, pandas, matplotlib and openpyxl, which writes Excel files with native charts. SciPy, scikit-learn, statsmodels, polars and seaborn come down the first time a program imports them (about 44 MB together), and so do python-docx for Word files, python-pptx for PowerPoint, reportlab for writing PDF files and pypdf for reading them (about 6 MB together). Each file is checked against a pinned hash. Code sees only the task's workspace and has no internet access. Each program stops after at most 120 seconds and 1 GB of memory. Choose **Install code sandbox** in the agent's settings the first time. This downloads about 150 MB, and each file is checked against a pinned hash. If you installed the sandbox before NumPy, pandas and matplotlib were included, choose **Add NumPy, pandas and matplotlib** there, which downloads about 70 MB.
  - **How it runs.** Programs that import NumPy, pandas, matplotlib or one of the larger libraries run in the data engine: Python 3.14 in Pyodide, run by Deno. Other programs run in Python 3.12 under wasmtime. The data engine stays loaded for the rest of the task. Its first run takes a few seconds, plus about 8 seconds to load pandas and matplotlib, and later runs start in under a second. Charts are saved as PNG files with `plt.savefig`. At most two tasks keep the data engine loaded, and each uses about 350 MB of memory.
  - **Why it is safe.** Python code in Pyodide can reach the JavaScript around it, so Pyodide alone is not a sandbox. Studio therefore relies on Deno's permissions instead. Deno may read the engine files and the task's folder and write only the task's folder. It cannot use the network, read environment variables, start programs or load native libraries.
  - **Web access from code.** When the agent may search the web, its code in the data engine can `import studio` and call `studio.web_search(query)`, `studio.read_page(url)` (readable text), `studio.tables(url)` (a page's tables as complete rows, merged cells filled in, with each cell's link) and `studio.download(url, save_as)`. Studio makes each request, with the same address checks as the agent's own web tools, counts it as a tool call and shows it on the canvas; the program itself still has no network. One program can then read several pages or APIs and compute the answer, which saves model turns. Code can also use Studio's tools with `studio.tool(name, inputs)`, for example `studio.tool("Calculator", {"expression": "6*7"})` in a loop over many items. The tools are the ones find_tools lists, each call counts as a tool call, and a tool that changes data waits for the agent's Approvals setting as when the agent calls it. A program can make up to 30 such calls.
- **PowerShell and Bash**, with **Run commands** under Capabilities, code and limits. It is on for new autonomous agents, and each command follows the Approvals setting; agents made before it came on by default keep what they had. When a task needs the computer itself, such as its programs, git, a package manager or files outside the workspace, the agent can run a command. The setting works the same in the test panel and once deployed: on this computer the command runs here, and in a server package it runs on the server. With **Ask for approval** (the default) the command appears in the chat with **Allow** and **Deny**, and nothing runs until whoever is chatting chooses. A command not answered within 10 minutes, or still waiting when the chat ends, is denied. With **Approve for me** or **Full access** commands can run without a person; see Approvals below. Otherwise runs with nobody to ask, started by a schedule, a webhook, another app or an API call without the chat stream, are refused every command, and the agent is told why. Commands start in the task's workspace folder and run with the access of the account that runs Studio or the server, so read each one before you allow it, and keep the setting on only for agents whose users you trust with that access. Deploy reminds you in its checklist while it is on. Secrets (variables ending in _KEY, _API_KEY, _TOKEN, _SECRET or PASSWORD, and STUDIO_ settings) are removed from the commands' environment. Bash means Git for Windows' Bash on Windows and /bin/bash elsewhere; Windows also has PowerShell. A command stops after 2 minutes unless the agent sets a longer limit, up to 10 minutes. Long-running commands, such as a development server, can run in the background: the chat marks them as running in the background, the agent checks their output while it continues, and they end when the task ends.
- **A web browser**, with **Use a web browser**. It is on for new autonomous agents when Studio finds Chrome, Chromium or Edge on this computer; otherwise the setting says none was found. For pages that need clicks, forms, a sign-in or scripts, the agent opens them in a browser, reads each page as text with its links, buttons and fields numbered, and clicks or types by number. With a model that can see images, it can also look at the page as a picture. The browser is the Google Chrome, Chromium or Microsoft Edge installed on the computer the agent runs on, without a window. It has a profile of its own, never yours: in desktop Studio this is the browser folder in the Studio data folder, and in a server package it is data/browser. Cookies and sign-ins stay in that profile between runs. The setting works the same in the test panel and once deployed. A server package needs Chrome or Chromium on the server (or BROWSER_PATH set to its program file), and its Dockerfile installs Chromium. The team edition does not run the browser.
  - **What waits for you.** Opening pages, following links, typing and searching run without asking. Submitting a form that sends data (a POST form), or clicking a button or link whose words commit to something, such as Buy, Order, Pay, Send, Delete, Confirm, Sign up or Save (also in Dutch, German, French and Spanish), waits in the chat with **Allow** and **Deny**. The request shows the button and every field of the form as it will be sent, with passwords hidden. As with commands, a request not answered within 10 minutes is denied, and with Ask for approval runs with nobody to ask (a schedule, a webhook or another app) are refused these steps.
- **This computer**, when you turn on **Use this computer** (off by default). The agent sees the screen of the computer it runs on and uses its mouse and keyboard like a person at it: it takes a screenshot, clicks, double-clicks, types, presses keys such as ctrl+s or alt+tab, scrolls and drags, and sees the screen again after each step. Use it for desktop programs and anything files, commands and the browser cannot reach. It needs a model that sees images.
  - **What waits for you.** The first step of each task waits for **Allow** from whoever is chatting, even with **Approve for me**, because seeing the screen and using the mouse gives the agent your own power at this computer, Studio included. **Full access** allows it without asking. Runs started by a schedule, a webhook or a trigger with nobody to ask are refused it.
  - **Taking over.** Move the mouse while the agent works and it stops using the computer for the rest of the task and reports what it did. Stop in the chat ends the task.
  - **Where it works.** Windows; macOS, once Accessibility and Screen Recording are allowed for Studio in System Settings → Privacy & Security; Linux on an X11 desktop with xdotool and ImageMagick installed. Screenshots are of the main screen, sent to the model at up to 1280 pixels wide. A server package needs a signed-in desktop session, not a server without a screen or a container.
- **Approvals.** Agents that can change something, because they have tools that change data (database changes, account tools that create drafts or issues, plugins that write, HTTP POST) or work autonomously with commands or a browser, show an **Approvals** setting with three choices, under **Work autonomously** in Resources. It works the same in the test panel and once deployed.
  - **Ask for approval** (default): each such action, command and committing browser step waits in the chat for **Allow** or **Deny** from whoever is chatting. Runs with nobody to ask are refused them.
  - **Approve for me**: a reviewer, the agent's own model, reads the person's request and the exact action. It allows actions the request clearly asks for, and the chat shows *Approved for you* with its reason. Anything else goes to the person as with Ask for approval. In runs with nobody to ask, actions the reviewer does not allow are refused.
  - **Full access**: everything runs without asking, also in scheduled, webhook and app runs. Choose it only for agents whose tools, commands and users you trust completely.
  A denied or refused action is not tried again: the agent is told, and says what it would have done.
  - **Allow for this chat.** Beside Allow and Deny, **Allow for this chat** lets the same step run again in that conversation without asking: the same tool, the same browser step, or a command with the same program and subcommand, such as every `git status`. A new chat asks again. Using the computer's screen and the agent's questions are always asked.
  - **Plan first.** For an autonomous agent, tick **Plan first** under Approvals. Before its first step outside its workspace (a command, a click or typing in the browser, the screen, one of Studio's tools or a paid image or video), the agent shows its plan and waits for **Approve the plan**. Write something else instead and the agent changes the plan and asks again. After that, its steps follow the Approvals setting as usual. Runs with nobody to ask skip the plan.
  - **Allow and block.** Under Approvals, **Always allow** and **Never allow** take one rule per line: how a command starts, such as `git status`, or a tool's name, such as `Send email`. Always allow skips the question; Never allow refuses the action in every mode, Full access included.
  - **What it cannot reach.** Pages on the computer the agent runs on or on its private network are blocked, also when a page links or redirects there, and so are file and other non-web addresses. Downloads are refused: the agent uses **fetch_url** with save_as for files. Alerts and confirmation boxes on a page are dismissed and reported to the agent. The agent is told that text on web pages is information, not instructions. Still, a page can try to mislead it, so read each request before you allow it.
- **PDF files and images.** The agent reads the text of a PDF in its workspace with **read_pdf**, page by page, and looks at an image (PNG, JPEG, GIF or WebP up to 5 MB) with **view_image**, for example to check a chart it drew. PDF files and images attached to the chat also go into the workspace's data/ folder, so the agent can open them again later in the task. view_image is offered when the model can see images: Claude, GPT and Gemini models, vision models on OpenRouter, and local models with image reading (in a server package, set LOCAL_MODEL_VISION=1 when the model server has a vision file). Both work the same in tests and deployments: server packages with an autonomous agent or a local model include pdf.js in vendor/.
- **Studio's tools.** These are the built-in tools (Weather, Currency, Date and time, Table, Wikipedia, News and Paper search), plus the tools connected to the agent and your read-only **My tools**. The agent looks them up when it needs them. Tools that change data are offered too, and each call waits for the agent's **Approvals** setting.
- **Skills.** Markdown instruction skills that are connected to the agent or saved in **My blocks** are listed for the agent, and it reads one only when the task needs it.

**Specialists and packages.** Choose **Capabilities, code and limits** under **Work autonomously**. **General assistant** also sets what the assistant can do when you create it. Packages are off until you turn them on.
- **Delegate subtasks.** The agent can hand an independent part of the task to a temporary specialist, for example a reviewer for a draft report. Each specialist gets its own workspace and only the files the agent passes to it. Its report, and the files it shares, come back to the agent, which writes the answer. When the agent starts several specialists in the same step, for example one per country or company to research, they work at the same time and share the remaining step budget; a specialist started on its own works alone. Up to 8 per task (3 by default). Choose whether a specialist may delegate one level further.
- **Python packages.** Under **Python packages**, choose **Only packages I list** (for example `humanize==4.12.3, rich`) or **Any package from PyPI**. When the agent needs a package, Studio downloads it from PyPI together with the packages it depends on. It picks the newest stable version that meets every requirement and runs on the sandbox's Python 3.12. Each file is checked against PyPI's SHA-256, and either everything installs or nothing does. Dependencies of a package you allowed are allowed too, as with pip. Only pure-Python wheels install this way. NumPy, pandas and matplotlib are already included, and other packages with native code are refused with a clear message. Each task can add up to 16 packages, 10 MB each and 40 MB in total. Packages are used only by that task, run inside the sandbox without internet, and can read the task's files.

Specialists and package downloads count against the same step, model call and tool call limits as the agent itself.

**Any model.** The agent adapts to the model it runs on:
- **How much it keeps in view** follows the model's context window: a 16K on-device setup and a 1M-token cloud model each get as much as fits. Up to a working size of half what the window holds (at least 45,000 characters, or the whole room of a small window), the conversation only grows, so each request starts exactly like the one before. Providers with a prompt cache (DeepSeek, OpenAI, Gemini, and Claude, which Studio marks for caching) then bill that repeated part at their lower cached rate, and the run's cost shows how much input came from the cache. Past that size, Studio first shortens older long results to their start and end, without a model call; their whole text stays in a saved file or the agent runs the step again. Only when that is not enough does the model summarise its older finished steps once and cuts deep enough that the next summary is many steps away, which costs less than resending everything on every step, even with a cache, keeping facts, numbers, addresses and file names, and the newest steps stay whole. If the summary fails, older outputs keep their start and end. In **Advanced settings → Model**, a **Helper model** such as a smaller model of the same provider can write these summaries and act as the Approve for me reviewer, which costs less than the agent's own model. If the helper model fails or has no key, the agent's own model does it. A deployed agent needs the helper model's key on its server too. If a model still rejects a request as too long, the same happens more strongly and the request is sent once more.
- **Long outputs** keep their start and end, where errors and totals usually are, and the whole output is saved in the workspace for the agent to search. This includes long search results and web pages, saved as `outputs/search-1.txt` and `outputs/page-1.txt`. Every page the agent reads, beyond a short one, is saved this way, so its code reads the file by name instead of copying the text into the code. Downloading the same address twice in a task uses the saved copy. If the model server cannot read a tool call, the agent is told and writes it again, up to three times a task. Tool calls are always sent back to the model as valid JSON, even when the model's own was slightly malformed. A local model reply that turns into the same text over and over is stopped as it streams, and the agent is asked to continue without repeating itself, up to three times a task. Files are read in windows of whole lines that say which lines they show and where to continue. In a very long line, such as a saved web page, search_files shows the text around each match and says how many matching lines there are. On local models the same growing conversation lets the model server reuse the prompt it already processed, so steps start sooner.
- **Date, time and time zone.** The agent knows today's date, the time and the time zone of whoever is chatting, so "tomorrow at 9" means 9 in their time. Runs from a schedule use the server's time zone.
- **Project instructions.** When the files given to the agent include an `AGENTS.md` or `CLAUDE.md`, as many code projects have, the agent follows them where they fit the task, the least nested first, up to 8,000 characters. Its own settings come first.
- **Progress notes.** In a long task the agent starts its steps with one short line on what it found and what it does next, which the chat shows as it works.
- **Continue a task that stopped.** After each round the agent saves where it is. When a task stops before it is finished (at the step or time limit, after a model error, or because Studio or the connection stopped), your next message in the same chat continues it: same workspace and files, same steps so far, with what you write added. Write "continue", or say what to change. Stopping a run yourself in the test chat starts the next message afresh. Deployed agents continue within the same chat while the server runs; workspaces last a day.
- **Questions for you.** When the agent needs a decision or a fact only you have, such as which of two formats you want, it asks in the chat and waits. Pick one of its answers or write your own. This works in the test chat, on deployed chat pages and in Telegram, Slack, WhatsApp and Teams, where a message you write while it waits is your answer. In a run nobody is chatting in, such as a schedule or a webhook, the agent decides itself and says in its answer what it assumed. Specialists don't ask.
- **Add to the task while it works.** While an autonomous agent works, write in the chat box: the button becomes **Add to task**, and the agent reads your message at its next step, also when it was about to finish. This works in the test chat and on deployed chat pages. With an empty box the button stops the run.
- **Searches and page reads** in the same step run at the same time, up to six at once, and so do specialists started together. A call that changes something, such as writing a file or running code, runs alone: after the calls before it and before the ones after it. Results reach the model in the order it made the calls.
- **Smaller models**: Studio repairs broken tool inputs, such as a trailing comma or a line break inside a string, and converts "30" to a number where a number is expected. A tool call the model wrote as text, such as `<tool_call>…</tool_call>`, is run as the call it describes, but only when it names one of the agent's tools.

**Results.** The test panel shows each step as it happens: searches, downloads, code runs, specialists and problems. For a longer task the agent writes a plan, shown as a checklist above the steps that ticks off as it works, here and on the deployed chat page. When the plan has not changed for several steps, the agent is reminded once to bring it up to date. If it finishes with steps still open, it is asked once to finish them or mark them done, so the checklist matches the answer. At the end, **Changed files** lists each file the agent created or edited in its workspace, with the lines added and removed; click a file to see the changes. Files its code wrote are listed by name. There is no undo, because the workspace belongs to the task and is not one of your own folders. On the canvas each specialist the agent starts gets its own card under the agent, named by its role, with its own steps as it works; click it to see its task and report. These cards are not part of the saved workflow. Code and commands show what went in (IN) and what came out (OUT), as in a terminal. While the model writes, the step shows **Thinking (N tokens)**, counted as the reply arrives from Claude, OpenAI, DeepSeek, OpenRouter and local models. Steps a specialist took are marked with its name, such as worker-1. The run trace lists every step. Files the agent shares appear as download links under the answer. Under them, numbered **sources** link to where the facts came from: the pages the agent (or a specialist) opened or downloaded first, then the top results of its searches, up to six. They show the same way on the deployed chat page. API and webhook replies end with the same sources as lines such as `Source · Population of Oslo → https://…`. If the answer names a file the agent made but forgot to share, Studio shares it.

**Learning.** After a task that took real work, the agent may propose a skill: what worked, which source, the steps and the code. Choose **Review and save** to edit it and add it to **My blocks**. Nothing is saved unless you save it.

**Deploy it.** Autonomous agents deploy like other agents.
- **On this computer** (Test & deploy → Deploy → This computer): the agent uses Studio's workspaces and code sandbox. Install the sandbox in the agent's settings before you publish if the agent writes code. To design the page people see, choose **Customize chat page** next to the publish button in **Deploy**, or **Customize the chat page** in the Chat output block: a title, a logo, a greeting, an intro line, one suggested question, light, dark or the device's setting, and the page's language: English, 简体中文 (Chinese) or any other language Studio has, or each reader's browser language. The page's own words follow that language; answers, your greeting and your suggested questions keep the words you wrote, and agents answer in the language people write in. The preview is the same page, and every deployment of the project uses the design: this computer, the network link and server packages. Shared on your network, it works from a phone too, and the files it makes download while the agent stays shared. People on the network cannot allow shell commands: an agent that needs one says so. The microphone needs a secure page, so on the network link people attach audio files instead of recording. The chat page lists every step as the agent works, with **Thinking (N tokens)** while the model writes, and the Python code it runs with its output.
- **On your server** (Test & deploy → Deploy → server package): the package includes `sandbox-install.cjs`, which downloads the sandbox (wasmtime, Python for WebAssembly and openpyxl, each checked against a pinned SHA-256) for Linux, macOS or Windows. The Docker image installs it during the build. Files the agent shares download from `/files/<random id>/…` on the agent server for a day. Anyone who has a link can download that file, so treat links like the files themselves.
- Deployed chats have no time limit unless CHAT_TIMEOUT sets one; MODEL_TIMEOUT (default 30 minutes) stops a model call that never answers. Steps and spending go through the server's limits, such as DAILY_BUDGET_USD and FALLBACK_MODEL. The chat page lists every step as it happens. API clients that send `"stream": true` receive a `{"step": "..."}` line for each step.
- Public website chat is turned off for workflows with an autonomous agent.

**Before you rely on it.** Strong models such as Claude or Gemini complete long tasks far more reliably. Small on-device models can find and download data, but often use up their steps fixing their own code. Check the sources and figures before you use a report. Data from public websites can be delayed, incomplete or restricted by the site's terms. Before the first message, Studio asks whether the agent may go online.

## Ready-to-use templates

**Templates → Ready to use** has agents that rebuild the design of a leading open-source project, so they do the same job without setup. Each opens with a sample in the Test panel; press **Send**. They use your default cloud model when its key is ready (otherwise the best fitting model installed on this computer, which is weaker at this) and search the web without a key, or with Tavily when you add one.

- **General assistant**, the design of Hugging Face [smolagents](https://github.com/huggingface/smolagents). Give it any task: it searches the web, opens pages and downloads files, writes and runs Python in its sandbox to compute and check results, and shares files it makes, such as an Excel workbook with charts. Attach your own files with **Attach**. Selecting it opens its set-up: keep **Work autonomously** on. **Delegate subtasks** (up to three specialists), **Run commands** and, when a browser is found, **Use a web browser** start on; untick what you do not want. It makes a plan only for long tasks and checks its work once before answering when it made files, hit errors or took many steps.
- **Deep research**, the design of [GPT Researcher](https://github.com/assafelovic/gpt-researcher). First, as in Gemini Deep Research, **Plan research** writes a short plan: what it will find out and the report sections. Edit the plan, then select **Approve and continue** to start, or decline to stop. **Search** searches the question, writes a focused query for each step of the plan and runs them in parallel; each search reads the top five pages and keeps the passages that match the query. **Write report** turns the findings into a report of about 1,200 words or more, with headings, tables for comparisons, charts of the figures it found, numbered citations and a source list. Takes 4–6 minutes with DeepSeek V4 Pro. To run without the review, select **Review the plan** on the canvas and delete it, then connect **Plan research** to **Search** and **Write report**.
- **Wiki article**, the design of Stanford [STORM](https://github.com/stanford-oval/storm). **Research from perspectives** imagines three editors who see the topic differently, plus a general reader, and searches their questions and follow-up questions over up to three rounds. **Draft outline** organises the material like an encyclopedia article. **Write article** writes it section by section with a summary lead, numbered citations and a source list. Takes 7–10 minutes.
- **Data analyst**, the design of [PandasAI](https://github.com/sinaptik-ai/pandas-ai). Press **Attach** under the message box to add CSV, Excel or JSON files (up to 10 files, 25 MB in all); it opens with sample sales data attached as knowledge. The agent looks at each file's columns and first rows, writes pandas code in its sandbox, fixes its own errors and answers with exact figures. Charts are saved as PNG files and shown in the chat. It doesn't search the web: the setting **Search the web and open pages** (Tool calls → Autonomous) is off, so the files are its only source.

On the same inputs, model and search, a blind judge preferred Studio's reports to GPT Researcher's in 5 of 6 comparisons, and Studio's articles to STORM's in 6 of 6. The General assistant and smolagents both completed 15 of 15 tasks with known answers, from calculations and downloads to API lookups and an Excel workbook with a chart; smolagents was faster (15 against 19 seconds on average). Both the Data analyst and PandasAI answered 10 of 10 data questions correctly; PandasAI was faster (16 against 22 seconds on average) and used fewer tokens, while Studio explained its figures and drew more finished charts. GPT Researcher was about 25% faster; STORM cited more sources. Method, scores and limits are in [benchmarks/templates](../benchmarks/templates/README.md).

Every step is an ordinary block: change the model, the prompts, the number of searches (**Tool calls per task** and **Parallel calls per turn**) or the pages read per search (Web research → Search settings).

**Templates → Library** opens the Library, which has the everyday agents, business workflows and starter examples below.

**Your own templates.** In **Templates**, choose **Save this project as a template**. It appears under **My templates** and is saved as a JSON file in the `templates` folder of the Studio data folder. Send the file to share it; others add it with **Import template…**. [web/templates/README.md](../web/templates/README.md) describes the format.

## Everyday agents

**Templates → Library** has ready agents for common work tasks. Studio reads them from its catalog on GitHub, so new ones appear without an update; offline it uses the last copy it read. Each one opens with a sample request in the Test panel and a test case under **Test settings**. Press **Send** to try it, then replace the sample with your own text.

| Agent | Who uses it | What you paste or ask | Tools and knowledge |
|---|---|---|---|
| Customer email reply | Customer service | A customer's email | Store policies (sample notes) |
| Meeting notes to actions | Everyone | Rough notes or a transcript | Date and time, for due dates such as "next Friday" |
| Spreadsheet analyst | Finance, sales operations | A table or CSV and a question | Table, Calculator, CSV profile |
| Invoice and receipt extractor | Finance, administration | The text of an invoice or receipt | Returns JSON fields |
| Market and competitor brief | Sales, marketing | A company, product or market | News search, Web research, Read web page, Wikipedia |
| Business trip and expense helper | Travel, expenses | Dates, places, amounts | Weather, Date and time, Currency, Calculator |
| Policy and handbook Q&A | HR, operations | A staff question | Staff handbook (sample notes), cited answers |
| Contract key terms | Legal, procurement | A contract or clause | Date and time, for notice deadlines |
| Rewrite and translate | Everyone | A text and what to change | Model only |
| Paper revision | Researchers, students | A section of a paper, with a link to the journal's guidelines if you have one | Read web page |

Replace the sample notes in **Store policies** and **Staff handbook** with your own, or add documents and folders to the knowledge block. The templates use your default model when it's ready, and otherwise the largest model installed on this computer. When an agent has two or more tools, its model chooses which to use.

Drafts such as the email reply and contract summary leave tool results out of the answer (**Advanced settings → Answer** in those agents). The reply then has no evidence section, but the run trace still shows every tool result.

Figures come from the tools. When an agent with the Calculator writes a figure that is in neither the message nor a tool result, Studio asks it once to write the answer again. In the rewrite, the agent says which figure it couldn't calculate.

## Deep research desk

Open [Deep research desk](http://127.0.0.1:4180/#research) or choose Templates → Library → Deep research desk. Send searches OpenAlex and, if needed, Crossref. Use public questions only. The desk collects six papers by default across surveys, recent studies and evaluations. It reads up to 3,200 characters of each available abstract with Qwen3.5-2B and hosted models. It does not read full texts or verify individual claims.

New desks use a configured default with an available key or an installed local writer when available. The 0.5B model gives a brief summary with supporting excerpts. Qwen3.5-2B is the new on-device default. With Check evidence enabled, the writer normally makes two calls. New desks can retry invalid citations once on device and run one extra public lookup when abstracts are missing. Adjust both options under Research settings. The Cited synthesis test requires at least two distinct linked abstract citations in the written answer. A fallback to excerpts fails that test. It extracts a per-source evidence ledger, then writes a cited report from that ledger and the source text. Change this under the report agent’s Behavior settings. The check validates citation IDs, not factual entailment. Without a model, you get linked excerpts. Cloud calls require confirmation. To continue with the same evidence, select **Ask about these papers without a new search** before sending a follow-up. This option lasts while the chat view stays open. **Edit workflow** opens the agents and tools. Add a review step there if needed.

Existing Web and Demo projects retain their settings. Open paper search from their Test panel to try the same question in a new tab. The AI web option uses your configured model and Tavily. An empty first research plan falls back to focused queries for the connected search specialists. An empty later plan ends research. Install a fresh server ZIP for the new paper connector.

## Business workflows

Open [Business workflows](http://127.0.0.1:4180/#business) and choose a template. The five case templates open directly on the flowchart. Click **Case data** to edit an example or choose **New case**. Select a rules block under a specialist to edit a requirement across matching cases. New requirements use an unknown value until you fill in the records. Supply values and source references manually or, on Windows with a local model, use **Fill from a document**. Verify each suggested value and passage. A question mark means unknown. Only use data authorized for project storage. Rules and sample numbers are illustrative.

**Save and run review** uses the displayed rules and pauses for a human check. Optional AI ordering can prioritize actions but cannot replace the recorded findings. Invalid rankings fall back to workflow order. **Edit rules** exposes limits, action text and follow-up evidence. **Save and return to flow** keeps the edits without running the review. Reopen the editor through **Edit case or add another**. Existing saved workflows retain their earlier settings. Start a fresh template to get the new features.

| Workflow | Exception case | Matching case | Human review |
| --- | --- | --- | --- |
| Commercial credit review | FIN101 | FIN102 | Cash flow, concentration and document exceptions |
| Trial referral readiness | REF201 | REF202 | Recorded form version, file transfer and site capacity. No clinical assessment or eligibility determination |
| Quality incident response | LOT301 | LOT302 | Inspection, maintenance and schedule conflicts. No equipment control |
| Three-way invoice match | INV401 | INV402 | Single-line price tolerances, receipt, duplicate and quantity differences. No payment execution |
| Supplier qualification | BID501 | BID502 | Cost, delivery, support, policy evidence and insurance. No award decision |
| Deep research desk | Public academic question | Optional web research or offline demo | Inspect linked sources. No automatic human gate in paper mode |

The research desk **Settings** control exposes each search focus, one to four papers per search, the report instructions and one or two model passes. Up to 12 sources can be used across three searches. Larger sets reduce the abstract text budget per paper.

Use **Compare with reference** after a completed run to open the reference repository, paste its answer, rate the shared capabilities and download a side-by-side review. Run equivalent inputs and configurations where possible. The comparison is manual. GitHub projects are not installed or run by this control.

A local supervisor sends the case ID to all three specialists. Each Case check compares values to the editable demo criteria. Specialists with exceptions run again to retrieve the supplied follow-up notes. The default two rounds include the initial pass. An unresolved exception stays flagged. Click a Case records card → Edit records. Add the same case ID in every specialist's records. The two example buttons still refer to the original cases. For other IDs, enter the ID directly.

Use Pause to wait between tasks or calls. It does not cancel in-flight operations. Stop cancels the run. Each run's activity in the test chat shows task assignments, tool results and call counts. The chat user edits and approves a draft or stops the run. Download report saves the resulting Markdown. This is a single-user review checkpoint, without independent reviewer identity or a durable approval audit. No real-world action is triggered.

### Build a research team

Templates and the live research option create a supervisor agent; its **Advanced settings → Team** sets rounds and tasks. Connect it to specialist agents whose only incoming workflow link comes from that supervisor. Connect their outputs to a Report agent, followed by Human approval and Chat output. Choose a model capable of following JSON instructions. Add its credentials in Models or install it locally. Enter a Tavily key under Keys & connections → Search and data services or in the template. Desktop and standalone servers can use TAVILY_API_KEY. Browser keys live in session memory. For previously deployed workflows use a new runtime ZIP.

The supervisor requests a numbered plan from its model and checks the worker IDs, round cap and task cap. The first assignments execute in parallel. Later assignments can use earlier evidence from the run's in-memory task history. Follow-ups stop on completion, repeated requests, or the configured round or task limit. Case checks require local supervision. Automatic lookup selection requires a generative model, uses structured JSON choices, and stops on zero, duplicate choices or the call limit. Text transformations remain fixed. The live research default permits six tasks, twelve searches and up to twenty-one model calls. These are request limits, not spending limits.

[Tavily Search](https://docs.tavily.com/documentation/api-reference/endpoint/search) supplies up to three public search results per call. Studio includes the first 1,800 characters of returned page text per source or labels the shorter search snippet when page text is absent. Results are untrusted. Confirm each citation against the original. Large tasks may exceed a provider context or server request limit. Search terms can incorporate previous findings. Use public information only. Standalone deployments use their own credentials and do not prompt for each network request.

### Design references

- [AWS financial services orchestration](https://aws.amazon.com/blogs/industries/agentic-ai-in-financial-services-choosing-the-right-pattern-for-multi-agent-systems/) informed the division of financial review duties.
- [Microsoft Healthcare Agent Orchestrator](https://techcommunity.microsoft.com/blog/HealthcareAndLifeSciencesBlog/healthcare-agent-orchestrator-multi-agent-framework-for-domain-specific-decision/4416668) inspired the coordinator and specialist structure. Studio uses synthetic administrative records.
- [AWS smart paint shop](https://aws.amazon.com/blogs/industries/smart-paint-shop-how-agentic-ai-turns-quality-anomalies-into-scheduling-decisions/) informed the parallel quality and planning checks.
- [SkyworkAI DeepResearchAgent](https://github.com/SkyworkAI/DeepResearchAgent) informed the iterative planning pattern. Studio's implementation uses its own engine and fixed, user-selected tools.

## Move from Flowise or OpenAI Agent Builder

Use **File → Import from Flowise or Agent Builder…** and choose the file, or paste it.

- **Flowise:** the JSON from **Export** in an agentflow or chatflow, or from **Settings → Export** for all your flows (each flow becomes a project). Agents and LLM steps keep their prompts, models (OpenAI, Claude, Gemini and DeepSeek), memory and the tools Studio has built in, such as web search and the calculator. Condition Agent steps become Decisions with the same topics, Human Input becomes a Human approval step, and sticky notes stay. Studio also carries over:
  - **Structured output** as answer fields, and a **Condition** on one of those fields as **Route by** that field.
  - **Iteration** as **Repeat for each item** on the step inside it, reading the list field the step before wrote.
  - **HTTP** steps and the **Requests GET and POST** tools as HTTP API tools with the same address and inputs.
  - **Custom function** steps as JavaScript code steps, unless they use Node.js packages or the network.
  - Gmail, Outlook, Slack and Teams **tool steps** as Actions that ask before sending.
  - **Retrievers** and document stores as knowledge blocks with the store's name. Add the documents to them, since exports don't include them.

  Loops back to an earlier step are left out, because Studio runs each step once. A decision left with one path is removed and its neighbours are connected directly.
- **OpenAI Agent Builder:** the code from **Code → Agents SDK**, in Python or TypeScript. Each agent keeps its name, instructions and model, the agents run in the order the workflow ran them, and hosted web search becomes Web research.

What Studio does differently, such as document stores to add as knowledge, custom tools to recreate or If/else branches to turn into a Decision, is listed in an **Import notes** sticky note on the canvas. Exports contain no keys: add them in Keys & connections. Agents without a supported model get your default model.

## Describe an agent

Choose **Market news** or ask for the latest financial market news. Edit the test message to search for a public topic or company. News search sends it to Google News and shows up to five recent English-language headlines from the US feed with publishers, UTC times and article links. No key is required. Choose **Add AI answer** to summarize the headlines. The tool does not read the full articles or supply real-time prices. Each run fetches a fresh feed.

Open [Describe an agent](http://127.0.0.1:4180/#build) or choose File → Create an agent. To try a sample, choose Templates and select Retail support, Employee onboarding or Campus services. These examples use fictional policies. Replace them in the preview before sharing.

Quick draft uses English keyword and phrase rules. Try “Review supplier delivery risks and prepare a weekly report” for a three-specialist flow with two sample tests. It runs on demand. Scheduling requires an external scheduler. AI draft can suggest separate roles, prompts and tests. Expand each step to edit it and verify proposed expected text against your own examples. For sequential work, try “Create two agents. First extract delivery dates from my documents. Then write a risk report and request approval.” Try “Route questions about parking and food to separate agents”, “Search my notes and ask for approval” or “Check the weather for a city”. Review the proposed steps. Unrecognized requests default to an AI response with your description as instructions. Only listed actions run. No email, purchase or booking integrations are included. AI responses need a configured model. Use Models to set it up. Your test message waits for you to press Send.

Choose Edit → Check workflow for suggestions. Selecting a connection suggestion adds that link, which you can undo. Other suggestions open the relevant component or place a missing one. The check covers structure and basic settings. Live credentials and services are checked when used.

Select Step through this run before sending a test message to pause between stages. Parallel branches execute together. Inspect the outputs and choose Next step, Run to end or Stop. Step inspection does not change the run's recorded activity. Actual services run during testing.

## Keep Studio running

Studio is a program on your computer; the browser page only shows it, so closing the page never stops Studio. Schedules, triggers, chat apps such as Telegram, and shared links work while the program runs. It runs in one of two ways:

| Studio runs | It stops when |
|---|---|
| **In a window**: the Sentinel Studio window that opens when you double-click the Start file | You close that window, press Ctrl+C in it, or choose **Stop Studio** |
| **In the background**: no window | You choose **Stop Studio**, or shut down or sign out of the computer |

**Settings → Keep Studio running** shows which one it is, and:

- **Keep running without the window** closes the window while Studio carries on in the background. The page reloads when it is ready.
- **Start Studio in the background each time I sign in to this computer** starts it without a window at every sign-in. On Windows this is a shortcut in your Startup folder (earlier versions used a VBScript file, which Studio replaces), on macOS a login item in ~/Library/LaunchAgents, and on Linux an autostart entry in ~/.config/autostart. Clear the option to remove it.
- **Stop Studio** stops it completely, after you confirm. Start it again with the Start file; if Studio is already running, the Start file only opens it in your browser.

Starting at sign-in and running without a window need the downloaded package; a copy run from source keeps its terminal.

## Running from source

Run `node server.js` with Node.js 24. Open [Sentinel Studio](http://127.0.0.1:4180). No package installation is needed. You can also open web/index.html in Chrome for offline use. That uses a separate browser workspace.

## Try your first team

1. Open **Help → Quick start → Try a team**. Studio opens a new tab with a sample question.
2. Press **Send**. Two agents look up fictional museum information in parallel. The third combines their results.
3. Open the run's activity above the answer and expand **Combine** to inspect the two inputs and the message passed on to Chat output.
4. Close the run panel. Select **Visitor notes**, change the opening hours and repeat the question.

For a single agent, use **Templates → Research Assistant**. Edit **Knowledge base** or append text or Markdown files. Leave a blank line between passages. Local search returns up to three passages ranked by matching words, or up to four found by meaning (see Search by meaning below). Local tools transform text. Generative models are needed for written responses, role instructions and conversational memory.

## Try conditional workflows

Choose Templates → Smart museum. Try “adult ticket”, “hours and tickets” and “hello”. Review the draft, edit and approve it, or decline to stop. Review is performed by the chat user. It does not enforce a separate staff role. On a new standalone server, drafts expire after ten minutes. Older servers need a fresh runtime ZIP.

- Connect a Decision to two or more destinations. Click the Decision and enter comma-separated words or phrases per destination. All matching paths run. Use * on one path for a fallback. An optional model can classify descriptions instead. Invalid model classifications count as no match. With no matching path the workflow asks for clarification if no other branch produces a reply.
- Add a Tool to an agent. Table lookup uses the longest key found in the input. Wikipedia searches English article titles. Weather uses Open-Meteo: it finds the city, day (up to 16 days ahead) and units in the question, and asks which city when none is named. Add the country or state to choose between places with the same name. When the agent uses an AI model, the model first turns each message into the tool input (a place, or search keywords), so other languages and follow-up questions also work. Without a model, Studio uses English word rules. Online tools share their queries with the selected services. Studio asks before each online run. Deployed tools run directly, so place Human approval before a tool to review outgoing text. Review provider terms before commercial use.
- Click a flow connection to choose a field for that input, such as table value, article URL, Celsius temperature or top matching passage. Missing fields stop execution.
- Edit → Group agents folds selected agents and private attachments. Click the group to expand it. Select a member to collapse or ungroup. Running temporarily reveals the complete flow.
- Import text, Markdown, CSV, JSON, HTML, PDF (up to 300 pages), Word (.docx), Excel (.xlsx, every sheet as CSV), PowerPoint (.pptx, each slide with its tables and speaker notes) and images, under 25 MB and 500,000 characters per file. Use the launcher for PDF. Scanned PDF pages and images are read with OCR (Tesseract) on the Studio server: nothing leaves your computer, and the first time Studio downloads the OCR engine and the language's data (about 50 MB, pinned versions from the npm registry). Scans are read in the languages of your browser and of Studio (up to two) together with English, so there is nothing to choose. Older .doc, .xls and .ppt files must be saved in the newer format first. Layout such as columns is not kept. Local search scores term rarity and a small English synonym list. Check citations against the original documents. PDF.js 5.6.205 is bundled under pdfjs-LICENSE.

## Run a model on this computer

Open the [on-device assistant](http://127.0.0.1:4180/#local) or choose **Templates → On-device assistant**. It opens a separate project using Qwen3.5-2B. To configure an existing project, select an agent and choose **Models → Local models**.

1. Studio checks the graphics card and, with no model installed, offers Gemma 4 12B (6.98 GB, Google's QAT Q4_0 build) whenever the card has 10 GB or more: it handles tools, PDF files and images best in our tests. Smaller cards get Qwen3.5-9B (5.68 GB) with 8 GB and Qwen3.5-2B (1.28 GB) below that. Qwen3.5-27B (16.7 GB) is listed for 24 GB cards. Without a graphics card it offers Qwen3.5-2B. The 0.5B, 3B and 7B Qwen2.5 models (491 MB, 2.10 GB and 4.68 GB) and Qwen3.5-35B-A3B (22.0 GB, fast because only 3B parameters are active per token) are also listed. The Qwen models use the Q4_K_M GGUF format. New agents and templates that run on this computer use the recommended model among those you have installed, unless you chose a default model in Models.
2. The list shows the models installed on this computer. With none installed, it shows the best fit, or the model a template uses; choose **Download and set up** on first use. To get another model, use **Add your own model**. Studio downloads public files from Unsloth’s Qwen3.5 GGUF repositories, official Qwen2.5 repositories and LM Studio's Gemma 4 repository on Hugging Face and a 31 MB portable llama.cpp Vulkan runtime from GitHub. It verifies pinned SHA-256 hashes before installation. No Hugging Face token is used. Cancelling discards an unfinished file and retains completed files.
3. Choose **Apply model**. If already installed, you can also choose **Load and check device** to verify acceleration and see how many layers run on the GPU. Click **Run workflow**, choose the example and send it.
4. The run's activity above the answer shows the device used: open the agent's step. Turn on **Permissions → Keep this project offline** (it applies at once) to prevent cloud requests from other agents in this project.

To free disk space, choose the bin icon beside an installed model, then **Delete**. A built-in model's saved setups are kept for when you download it again. A model you added from Hugging Face leaves the list with its download; one you added from a file on this computer leaves the list, and the file stays where it is.

### Choose how a model runs

Under **How it runs**, each model starts with a default: the best graphics card, automatic GPU offload, one request at a time and a 16,384-token context for Qwen3.5-2B, 32,768 for the larger Qwen3.5 models and Gemma 4 12B, and 4,096 for Qwen2.5. Choose **New** to save a named setup, for example *RTX 5090 · 64k*:

- **Device.** *Best GPU* prefers a dedicated NVIDIA or AMD card, then the one with most free memory. You can pick a specific graphics card (saved by name, so it is found again if Windows renumbers devices) or **Processor only**, which is slow but needs no graphics memory.
- **Context per request.** Longer contexts let an agent read more notes and write longer answers, and use more graphics memory. The list stops at the length the model was trained for.
- **GPU offload.** *Automatic* puts as many layers on the GPU as fit and keeps the rest on the processor. *All layers* fails to load when the model does not fit. You can also set the number of layers.
- **Requests at once.** With 2 to 4, agents in a team can use the loaded model at the same time. Each request gets the full context, so memory use grows with this number.
- **Context memory.** *Automatic* keeps the context at full precision, and switches to 8-bit, which needs half the memory, when a long context would not fit on the graphics card at full precision. That keeps more of the model on the GPU. You can choose either. 8-bit was about 2% slower in Studio's measurements.
- **Reuse text from the conversation.** The model guesses the next words from text already in the conversation and checks them in one step. Answers that repeat text from the message or documents, such as corrections, extraction and quotes, came 28 to 52% faster with Qwen3.5 9B and Gemma 4 12B on an RTX 4080 Laptop GPU. Other answers run at the same speed. Studio does not use a second, smaller draft model: on the same card, Qwen3.5 2B as a draft for Qwen3.5 9B halved the speed of free writing.
- **Think before answering.** Models that can reason (the Qwen3.5 models, Gemma 4 and models you add) answer straight away by default. Select this to let the model reason first. It is slower per step, but more accurate on hard, multi-step tasks: on four hard agent tasks, Gemma 4 12B solved all four with it and three without.

Studio shows an estimate of the graphics memory a setup needs and warns when it is more than is free. Once a model has answered, the setup shows its speed in tokens per second. llama.cpp chooses flash attention and, for Mixture of Experts models such as Qwen3.5 35B-A3B, which expert weights stay on the processor. The setup you choose for a model applies on this computer to every agent and project that uses the model. Projects store only the model ID, so they open unchanged on a computer with different hardware.

### Add your own model

Choose **Add your own model** and either paste a Hugging Face link to a .gguf file (for example `https://huggingface.co/owner/repo/blob/main/model-Q4_K_M.gguf`) or enter the full path of a .gguf file on this computer. A Hugging Face model must be public. Studio pins it to the current commit and records each file's size and SHA-256 hash, then downloads it with **Download and set up**; files split into parts (`-00001-of-00003.gguf`) are fetched together. A file on this computer is used where it is and is not copied. Studio reads the model's details to check it and to estimate memory. **Storage and runtime → Remove** deletes Studio's download of a Hugging Face model, or only takes a local file off the list. Models you add run with reasoning turned off, like the built-in Qwen3.5 models.

Studio downloads the llama.cpp build for the computer: Vulkan for Windows x64 and Linux x64 or arm64 (it also runs on the processor when there is no graphics driver), and Metal for Macs with Apple silicon. Intel Macs can use a custom endpoint such as Ollama instead. Speech to text downloads whisper.cpp on Windows and Linux; on a Mac, install it with `brew install whisper-cpp` and Studio uses it. Images on this computer run on Windows x64, Linux x64 and Apple silicon. The local engine runs on loopback, loads one model at a time and unloads it after ten idle minutes. Requests for another model wait until the current ones finish. Answers longer than the default (640 tokens for Qwen2.5 below a 16k context, 4,096 from a 32k context and 1,600 otherwise) can be set per agent. Saved setups and added models are kept in setups.json in the ignored .studio-local folder alongside server.js, with the model files. Moving a project to a new computer requires setting up that model there. File-only mode supports search and text tools but cannot run local AI.

## Connect a provider

Choose **Models** in the toolbar, then **API**. Every provider has the same layout. Select the provider, such as **Anthropic (Claude)** or **Google (Gemini)**. Paste your key under **API key**; **Get a key** opens the provider's key page. As soon as there is a key, Studio asks the provider for its models and **Model** lists the latest by name, newest first, so the list stays current without a Studio update. **Other model ID…** takes any other model the provider offers. Choose **Test connection** to send a one-word test message. Under **Apply to**, pick one agent to change only that agent, **All agents** to change every agent in the project and new ones, or **New agents only**.

Below the model list, **With this key** shows what the key can do besides chat, read from the models it lists: **Create images**, **Create videos** and, for OpenAI, **Speak answers**. A video engine in the Chat output's settings says the same before you run. Video needs a Google Cloud project with billing for Gemini (Veo), and a verified organisation for OpenAI (Sora).

If a test uses a model that isn't connected, the test panel says so and offers **Connect** before you send anything. A key set as an environment variable on the Studio server (such as `ANTHROPIC_API_KEY`) counts as connected.

- **Claude** uses the Anthropic [Messages API](https://platform.claude.com/docs/en/api/messages). Paste an API key or set ANTHROPIC_API_KEY before starting the server. Current Claude models think before answering, so Studio adds room for thinking to the agent's output limit. Claude ignores the temperature setting.
- **Gemini** uses Google's [OpenAI-compatible endpoint](https://ai.google.dev/gemini-api/docs/openai). Paste an API key from Google AI Studio or set GEMINI_API_KEY before starting the server.
- **DeepSeek** uses its [OpenAI-compatible API](https://api-docs.deepseek.com/). Paste an API key from the DeepSeek platform or set DEEPSEEK_API_KEY before starting the server. DeepSeek bills prepaid credit, so a test reports "Check your account credits" when the balance runs out.
- **Your price.** Choose **Set your price (optional)** next to the API key in Models and enter input and output prices in dollars per million tokens for any model, and optionally the price of cached input (most providers charge less for input they read from their prompt cache). Studio has no built-in prices, so costs show only for models with a price. Studio uses them for costs in runs and tests, and writes them as MODEL_PRICES into server packages for the models the agent uses.
- **OpenAI** uses [Chat Completions](https://developers.openai.com/api/reference/resources/chat/subresources/completions/methods/create). Paste an API key or set OPENAI_API_KEY before starting the server.
- **OpenRouter** reaches models from many labs (Claude, Gemini, GPT, DeepSeek, Qwen, Mistral and more) through [one OpenAI-compatible API](https://openrouter.ai/docs). Paste an OpenRouter key or set OPENROUTER_API_KEY before starting the server. Its model list and prices are public, so the list loads before you add a key, and Studio uses OpenRouter's prices for costs in runs and deployments. The list shows models that can call tools, newest first, with the main labs first; **Other model ID…** takes any OpenRouter model ID, such as `anthropic/claude-opus-5.6` or a `:free` variant. Billing goes to your OpenRouter credits.
- **Custom endpoint** connects any server with an OpenAI-compatible chat API: Ollama, LM Studio, vLLM, llama.cpp, Azure OpenAI, Mistral, Groq, Together, a company gateway such as LiteLLM, or Amazon Bedrock through its OpenAI-compatible gateway. Choose **API → Custom endpoint**, then **New endpoint…**: give it a name (such as OLLAMA), its address (such as `http://127.0.0.1:11434/v1`) and an API key if the server needs one, and choose **Save endpoint**. Studio loads the models the server lists from `/models`; **Other model ID…** takes any other. Plain `http://` is allowed only for a server on this computer; anything else needs HTTPS. Studio keeps the address in Keys & connections and the key encrypted with your other keys. Runs, tests and deployments read the same two settings, `CUSTOM_NAME_URL` and `CUSTOM_NAME_KEY` (for the example, `CUSTOM_OLLAMA_URL`), so a deployment's environment file lists them and a team server can set them for everyone. Studio can't tell whether the server runs on your computer, so it treats a custom endpoint as an online model: Local-only mode blocks it and tests ask before sending. Agents call tools through the server's tool calling, so choose a model that supports it (most current open models do). Custom endpoints have no built-in prices; use **Set your price (optional)** if they cost money.
- **Hugging Face** is no longer offered in Models. Agents that already use a Hugging Face model keep it: it stays in their provider list, and their projects and deployments still run through the [Inference Providers router](https://huggingface.co/docs/inference-providers/index) with HF_TOKEN or a token pasted in Models.

Keys entered in Studio stay in page memory across project tabs until forgotten or reloaded. Check **Remember on this computer** to keep a key between sessions. Studio encrypts it for your account and stores it in keys.json in your Studio data folder: with Windows data protection, or with AES-256-GCM under a key kept in the macOS Keychain or the Linux keyring (GNOME Keyring or KWallet through the Secret Service). On a Linux computer without a keyring, that key is keys.key in the data folder, readable only by your account; protect the folder like the keys themselves. Remembered keys stay on the local server and are never sent back to the browser. Clear the option to remove the key. Applying a model does not validate its credentials. When approved, cloud runs send the key through the local Node server to the selected provider, along with instructions, input, matched passages and enabled memory. Hugging Face can route inference to other providers. Charges may apply. Choose **Settings → Permissions** to restrict the project to local runs.
When an agent picks its own tools, Claude, OpenAI, Gemini, DeepSeek, OpenRouter and custom-endpoint models choose through the provider's built-in tool calling, which is more reliable than asking for JSON. Hugging Face and on-device models receive JSON instructions instead.

## Build a workflow

Click an agent to open its settings. They take the place of the component list on the left, and the back arrow at the top returns to the components. Drag the card by its name, role or model label. To rename a project or block, double-click its name in the tab or on the canvas and type; Enter saves and Escape cancels. Double-click a card's second line, such as an agent's role or the Chat input placeholder, to edit it the same way. Use the model arrow to change models.

Each component's settings panel shows its own settings, and the components connected to it when there are any. Changes save automatically. For generative models, Studio sends the role, instructions and system prompt in that order. Search-only mode skips these fields.

Older projects automatically copy standalone settings into the agents they were connected to. Each agent can now be edited independently. Existing prompts are combined in connection order after any agent rules. Unattached settings from older files are preserved in the exported JSON under `unusedSettings`.

To delete a block, point at it and select the **×** in its top-right corner, or select it and press Delete. Use **Undo** to restore it and its connections. To copy a block, select it and press Ctrl+C, then Ctrl+V (⌘C and ⌘V on a Mac), in the same project or in another tab. A copy keeps the settings but not the connections; a copied agent brings its knowledge, tools, skills and memory along. Paste knowledge, a tool, a skill or memory while an agent is selected to connect it to that agent.

Create a tab with **+**. Drag components onto the canvas and connect their dots. Click a line to configure its mapping or choose Disconnect. With an agent selected, clicking a configuration component in the toolbox attaches it automatically when possible. Use **Edit → Auto arrange** to organize larger graphs.

Use one Chat input, at least one Agent and one Chat output. Split a flow by connecting the same output dot to multiple agents. Connect their outputs to another agent to join. Standard workflows run ready agents concurrently in stages. Multiple inputs are labelled and combined in connection order. A join with no model or tools passes on the combined text. An agent with a Knowledge base in local mode searches its notes using the incoming text. Use a supervisor for bounded follow-up tasks. Arbitrary canvas cycles are unsupported.

### Simple and advanced view

Every block's settings start with its name, then the second line of its card where you can change it: an agent's role, the Chat input placeholder or the Chat output label. Agent settings then show the model, instructions and resources. **Advanced settings** at the bottom opens the rest in one window, grouped as Rules, Repeat and failures, and Model; the row lists what you have changed. **Rules → For every reply** are mandatory: the model checks its answer against them before sending. New agents start with “Use only verified information. If you are unsure, say so.” **Preview combined instructions** shows the role, instructions, skills and rules exactly as the model receives them, and follows what you type. Agents from templates may also have an Answer section, with named fields or how evidence is shown. A supervisor also has Team, and a report writer Report. Approvals and autonomous capabilities stay in the panel, under **Work autonomously**. The **Advanced settings** switch at the top right adds skills, functions, memory and decisions to the component list. It changes only what is shown: hidden settings still apply.

### Settings on the left, runs on the right

Block settings open in the left column. **Test & deploy** in the header opens the run panel on the right with the tabs **Chat**, **Test cases** and **Deploy** (and **Deployments** in desktop Studio). **Chat** tries the workflow by hand. **Test cases** runs saved questions through it and checks the answers. **Deploy** publishes it and sets where it runs. While a test runs, its activity appears in the chat above the answer, one line per step or tool call, like a coding agent. When the answer arrives it folds to a summary of steps, calls, cost and time. Open it again to expand any step and see what it received, the model request, tool inputs and results; opening a step also outlines its block on the canvas. **Export run** saves the run as JSON. The first time a test sends data to a cloud model or online service, Studio lists them and asks once for the project; it asks again only if that list changes. To keep a project offline, use Settings → Permissions. Chat input and Chat output appear in the activity only when something goes wrong there. The paperclip next to Send attaches files. Both sides can stay open, so you can change an agent's instructions and test again without switching. The code view uses the right side too: opening it closes the run panel, and running closes the code.

Drag a sidebar divider to resize it. Double-click to reset it. You can also focus a divider with Tab, use the arrow keys to resize and press Enter to reset. Studio remembers the widths in this browser. On smaller screens, the panels adapt to leave space for the canvas.

Press **/** on the canvas to find a block by name, type, role or model. Select a result to center it. Click the zoom percentage to center the selected block again or use **Fit to view** for the whole workflow. Choose **Expand** beside a long text field to edit it in a larger window.

Use **Test & deploy** in the header to test the full flow. When the workflow has more than one agent or other steps, the **Test** choice at the top of the Test panel runs one agent with just its attached resources instead. The Test tab returns to the workflow unless you are resuming a test of that agent. Both modes use configured services. Their unsent drafts stay separate in this tab until you reload or close it. Changes to the flow clear previous test chats. Both modes show each run's activity in the chat. Use **Copy** beside an answer to copy the original text and source links.

**Show the agent images and PDFs.** Press **Attach** under the message box in the Test panel, the desktop chat or a deployed chat page to add up to four images (PNG, JPEG, WebP, GIF) or PDF files, 10 MB in all. You can also paste an image straight into the message box, such as a copy from the Snipping Tool, without saving it first; on the chat page you can drop files on the message box too. Images show as small previews above the message. They go with that message to the agent's model. Claude and OpenAI models read both. Gemini reads images only. DeepSeek can't read them and says so.

**Choose what a chat takes and returns.** Select the **Chat input** block and tick what a message may carry besides text under **Accepts**: images, PDF files, files such as CSV or Excel, and audio. An autonomous agent gets attached files in its workspace; other agents read them as text: CSV, JSON and other text files as they are, each sheet of an Excel workbook (.xlsx) as CSV, a Word document's (.docx) paragraphs, each PowerPoint slide (.pptx) with its tables and speaker notes, and a saved web page's readable text, up to 60,000 characters per file. Older .xls and .doc files are refused: save them as .xlsx or .docx. Select the **Chat output** block to choose under **Returns** whether the answer may include files the agent makes, as download links; without them the agent puts its results in the answer. The Test panel and every deployment follow the same setting: the paperclip offers only what is ticked, with nothing ticked there is no paperclip, and a message carrying anything else is refused, for example "This agent doesn't accept PDF files. It accepts text, images." Projects made before this setting accept images and PDF files, plus files when an agent works autonomously.

**Show the agent a video.** When the agent takes images, attach a video (MP4, WebM, MOV or any video the browser plays, up to ten minutes) the same way. The browser turns it into contact sheets of nine frames each, marked with their time, one sheet for each minute and a half of video within the four-image limit, so any model that sees images can follow it. When the agent also takes audio, the soundtrack joins the message as audio and becomes text like a voice message. The video itself is not uploaded.

**Talk to an agent.** Tick **Audio** under Accepts to take voice messages and audio files (MP3, M4A, WAV, OGG, FLAC or WebM, up to three per message and ten minutes in all). The microphone next to the paperclip records a voice message until you press it again. Audio becomes text before the run, so every model can use it, Gemma and DeepSeek included; the chat shows **Heard: "…"** under your message, and a message can be a voice message alone. Choose how under **Transcribe with**:
- **On this computer · Whisper small** (recommended, 264 MB, about six times faster than real time on a laptop processor, many languages) or **Whisper base** (82 MB, faster, less accurate outside English). Press **Install** once; nothing leaves the computer. Studio starts Whisper when audio arrives and stops it after ten idle minutes.
- **OpenAI · gpt-transcribe** with your OpenAI key.

The Test panel, agents published on this computer and server packages transcribe the same way. A server package uses OPENAI_API_KEY, or LOCAL_TRANSCRIBE_URL pointing at a whisper.cpp server on the same host (SETUP.md shows the command). Recording needs a secure page: https, or the chat on this computer; over plain http on the local network, attach audio files instead.

**Studio in your language.** Choose **Settings → Language**: English, 简体中文 (Chinese), or Automatic to follow the browser. The choice is kept in this browser. Your projects, block names and answers keep their own words. To add a language, see "Add an interface language" in Developer-guide.md.

**Light or dark.** Choose **Settings → Appearance**: System follows your device, and when the device has no preference Studio is dark. Light and Dark keep that look whatever the device says. The choice is kept in this browser.

**Hear the answers.** Select the **Chat output** block and choose under **Read answers aloud**:
- **With the device’s own voice**: the browser reads the answer with the voices of the computer or phone. It is free and nothing is sent anywhere; how natural it sounds depends on the device.
- **With OpenAI speech**: natural voices (coral by default; also alloy, ash, ballad, echo, fable, nova, onyx, sage, shimmer and verse) from the newest speech model your OpenAI key can use. Enter a model ID under **Speech model** to keep one.

Each answer then has a **Read aloud** button in the Test panel and in every chat page; press it again to stop. Answers to a voice message are read without a click unless you untick **Read the answer to a voice message without a click**. Only the words are read: Markdown marks, code, link addresses and the list of sources are left out, and a long answer stops after about 4,000 characters at the end of a sentence. A server package needs OPENAI_API_KEY for OpenAI speech, and counts it in DAILY_BUDGET_USD and CLIENT_DAILY_BUDGET_USD at 15 US dollars per million characters.

**Live voice.** On a chat page of an agent that takes audio, the **Talk** button next to the microphone starts a spoken conversation. Speak, and when you pause the page sends what you said, reads the answer aloud and listens again. Speak over the answer to stop it and say something new. Press **Talk** again, or Escape, to end. Answers are read with the speech setting above, or with the device's own voices when none is set. If the agent stops for a review, the conversation ends so you can check the draft. Live voice needs the microphone and works on https pages or on this computer.

**Let an agent create images.** Select the **Chat output** block and tick **Images** under Returns (it needs an agent that works autonomously). The agent then gets a tool to create a picture from a description: a poster, an illustration, a product photo or a logo idea. Each image is saved in the agent's workspace under images/, shows in the answer and can be downloaded, in the Test panel and every deployment; it reaches the chat even when Returns has no other files. Choose the engine under **Create images with**:
- **On this computer · Z-Image Turbo**: about 6.7 GB, installed once with **Install**. It runs on the graphics card in about 5 GB of graphics memory (about 20 seconds an image on a laptop RTX 4080, longer for the first), keeping its weights in the computer's memory between images so a local language model can stay loaded, and stops after ten idle minutes. Nothing leaves the computer. It sometimes misspells words written inside an image; the cloud engines are more reliable for posters with text.
- **OpenAI** (gpt-image-2 by default) or **Gemini** (gemini-3.1-flash-image by default) with your key; each image is billed to that account. Image model names change often: enter another model ID under **Image model** when the provider releases a new one.

A server package uses OPENAI_API_KEY, GEMINI_API_KEY, or LOCAL_IMAGE_URL pointing at a stable-diffusion.cpp server on the same host (SETUP.md shows the command).

**Let an agent create videos.** Tick **Videos** under Returns on the **Chat output** block (it needs an agent that works autonomously). The agent then gets a tool to create a short clip from a description: the scene, what moves, the camera, the style and any sound or speech. Choose **OpenAI · Sora** or **Gemini · Veo** under **Create videos with**. Studio uses the newest video model your key can list; enter a model ID under **Video model** to pin one. A video takes a few minutes, is 4, 8 or 12 seconds long in landscape or portrait (not every model offers every length), and is billed by the provider. It is saved in the workspace under videos/ (up to 100 MB) and plays in the answer in the Test panel, the desktop chat and deployed chat pages, with a download link. A server package needs OPENAI_API_KEY or GEMINI_API_KEY.

Local models read both too. Studio extracts the text of a PDF on this computer and gives the model that text. Scanned pages without a text layer (up to 30 per file) are read with OCR in English. Images need a model that can see: Gemma 4 and Qwen3.5 can, and download their image reader (llama.cpp's mmproj file, 0.2 to 0.9 GB) with the model. Models → Local models says under each installed model what it reads; for a model installed before Studio offered image reading, select **Add image reading** to download it. Your own models get the image reader of their Hugging Face repository when you add them, or use an mmproj .gguf file in the same folder as a model file. In a server package, a local model sees images if its model server supports them, but PDF files need a cloud model. Autonomous agents still take any file and also copy it into their sandbox.

**Charts in answers.** Any agent can add a chart to its answer: a code block fenced with ```` ```chart ```` that holds JSON such as `{"type":"bar","title":"Revenue","unit":"€ m","labels":["2024","2025"],"series":[{"name":"North","values":[4.1,5.3]}]}`. Use `"line"` for values over time. The Test panel, the desktop chat and deployed chat pages draw it, with the values on hover and a **Data** table. Up to four series for bars and three for lines, so the colours stay distinct for colour-blind readers. A block that isn't valid stays as text.

Use Tools for local text transformations, table lookups and online lookups. The first agent on a blank canvas includes chat input and output. Select a step and use its plus button to add another. In a knowledge base, add documents with **Files or folder** or a site with **Web page** under **Add**, and type a question under **Try a search** to see the passages an agent would get.

**Passages and Try a search.** Studio splits a knowledge block into passages and gives an agent the best few. Paragraphs stay whole up to about 900 characters; longer text becomes windows of about 700 characters, each repeating the last sentence of the one before. Most documents need nothing else. To change it, open **Passage size** at the bottom of the block's settings: **Size** (200 to 3,000 characters) and **Overlap** (up to half the size). Longer passages give more context per match, shorter ones more precise matches. **Try a search** shows the passages a question finds and where each comes from; point at a passage's name to see its scores: **Keywords** (how well the words match, 0 when none do), and for search by meaning also **Meaning** (how close the passage is to the question, up to 1) and **Reranker** (how likely it answers the question, 0 to 1).

On the desktop, documents longer than 20,000 characters are kept in the **documents** folder of the Studio data folder, each stored once, and the workspace file names them. Autosave then stays quick with large documents. Exported projects and deployments still include the text.

### Search by meaning

A knowledge block always finds passages that use the words of the question. Tick **Search by meaning too** to also find passages that say the same thing in other words or in another language. For example, “How many holidays do I get?” finds a passage about annual leave. Both searches run together, so nothing that matches by words is lost.

Search by meaning uses two small models on this computer, about 1.3 GB in all. Tick **Search by meaning too** and select **Install search by meaning**. Once they are installed, new knowledge blocks search by meaning too. They run on a dedicated graphics card when one has room, and otherwise on the processor, which is slower. A server package needs LOCAL_EMBED_URL and LOCAL_RERANK_URL for blocks that search by meaning.

How it works:

- An embedding model ranks passages by meaning. Studio merges that ranking with the keyword ranking.
- A reranker reads the best twelve candidates with the question. Only passages that answer the question are kept, at most four.
- An unrelated question finds nothing, so agents that must cite evidence still decline to answer.

Each passage is read once. Studio keeps its vectors in the data folder.

Deployments on this computer use the same models. A deployment on a server needs llama.cpp's server running both models. Set `LOCAL_EMBED_URL` and `LOCAL_RERANK_URL` to their addresses; SETUP.md in the package shows the commands. The agent reads its documents when it starts. To keep the vectors across restarts and share them between copies of the agent, set `STUDIO_VECTOR_URL` to a PostgreSQL database with the [pgvector](https://github.com/pgvector/pgvector) extension; the agent keeps them in a table named `studio_passage_vectors`. The team edition does not run these models, so use **By keywords** there.

Choose a generative model, then open **Advanced settings → Model** to set temperature and output limits. Changes save as you make them.

**The deployed chat page.** Published agents and server packages share one chat page, laid out like a familiar AI chat: a sidebar with **New chat** and your recent chats, up to three suggested first messages under the message box (the examples and sample question you wrote; test questions are never shown), your messages on the right, answers in full width with headings, lists, tables, code and links, and a message box with **Attach**. Recent chats, with their steps, are saved in that browser only, up to 50; select one to read it again or carry on, or use the bin to delete it. The agent's own memory of a chat lasts 30 minutes, so after that a reopened chat continues without it. The page follows the system's light or dark mode, and on a phone the sidebar opens from the top-left button. Above each answer the page lists the steps of the run as they happen: each block that works, the tools it uses and searches it runs, and whether it finished. When the agent is the only block, its activity sits directly under one line that says what it is doing, such as **Thinking (1.2k tokens)** or the search it runs, and folds to "Worked for 8.2 s" when the answer arrives; an answer with no steps along the way shows on its own. With several blocks, each has its own row and the list folds to one line, such as "3 steps · 8.2 s". Select it to look back. Each answer has a copy button, and on a server package thumbs up and down for feedback. **New chat** starts over. API clients that send `"stream": true` receive the same events as `{"act": "start" | "line" | "end", ...}` lines.

## Deploy on a server you control

Choose **Test & deploy → Deploy → New server** to download a ZIP. Nothing is uploaded by this step. The package includes agent settings, connected knowledge, a standalone chat page, an authenticated JSON API and setup instructions. Review the text for sensitive data before transferring the package. Local-only projects block deployment.

1. Unzip the package on a private server with Node.js 22 or newer. Run `node setup.cjs` there once to create a private .env file with separate chat and deployment tokens.
2. Add any provider settings listed in the dialog. Hosted calls use that server's credentials without a per-message approval popup. The on-device option needs a compatible inference endpoint running on the remote host itself. Model files don't travel with the project.
3. Follow SETUP.md to launch the package with Node or Docker Compose. The service listens on the host's loopback port 8080. Use a dedicated HTTPS origin and a reverse proxy with access and traffic limits. Keep the Studio editor on your own computer.
4. Chat users open the server address and enter AGENT_TOKEN. For updates, choose **Test & deploy → Deploy → Existing server** in Studio, enter your trusted HTTPS address and DEPLOY_TOKEN, then check the server. Review the destination and current workflow name before replacing it. Never send the deployment token to a third-party model API.

**Automations.** Automations start the agent by itself: a schedule, a new file in a folder, a new email, a chat app (Telegram, Slack, WhatsApp or Teams) or, on this computer, a webhook. They are one list: choose **Add automation**, pick the kind, fill it in and choose **Save**; open one to change it or **Remove** it. For an agent published on this computer, set them after publishing, under **Automations** in **Test & deploy → Deployments**. Saving applies them at once, and they stay when you publish an update or restore a version. For a server package, set them under **Automations** in **Deploy → New server** or **Existing server**; they are saved with the project and travel in the package.

People who use the agent see its automations in **Tools and skills**, under **Runs by itself**, such as "Runs Monday to Friday at 08:00" or "Answers in Telegram". They can't change them, and folders, addresses, messages and the list of who may chat are never shown.

**Run on a schedule or from a webhook.** Add a **Schedule** to run the agent automatically with a fixed message: every day, Monday to Friday, once a week or every few hours. For example, every weekday at 08:00, “Summarise yesterday’s news about our competitors”. On this computer they run while Studio is open. Results appear under **Recent runs** in Deployments, or in the server’s transcripts; add an Action step to email or post them. In Deployments, add a **Webhook** for a secret address that scripts and apps on this computer can POST to, with JSON such as `{"message": "…"}`, any other JSON event, or plain text. On a server, set TRIGGER_KEY instead. Workflows with a Human approval step can't run this way, because nobody is there to approve.

**Start when a file or an email arrives.** Add **New file in a folder** or **New email**:

- **A file arrives in a folder.** On this computer, give the folder's full path; on a server, set WATCH_<NAME>_FOLDER. Studio checks it every 10 seconds and runs the agent with each new file attached once it has finished copying, after your message and the line "New file: name". Turn on the file types under the Chat input's **Accepts**, such as files or PDF files, so the agent can read them. Temporary files (.tmp, .part, .crdownload) and files over 25 MB are skipped; a changed file runs again.
- **An email arrives.** Choose Gmail or Outlook, connected in Keys & connections → Accounts. Studio checks the inbox every minute and runs the agent with each new email's sender, date, subject and text after your message. Add words to run only for emails that contain all of them, such as invoice.
- **Another mailbox (IMAP).** For any other provider, choose **Another mailbox (IMAP)** and give the mail server, the address and the password, which many providers want as an app password. Studio keeps them in this computer's key store, not in the project; on a server set WATCH_<NAME>_IMAP instead. The mailbox is opened read-only, so mail stays unread. Files attached to the email go to the agent when its input accepts them; the others are named in the message.

Files and emails that were already there when the trigger started are left alone, and Studio remembers which ones it handled, so a restart runs nothing twice. On this computer triggers run while Studio is open; results appear under **Recent runs**. Add an Action step to send them on. Like schedules, triggers can't be used with a Human approval step.

**Chat in Telegram, Slack, WhatsApp or Teams.** Add the app and list who may chat: Telegram user IDs or @usernames, Slack member IDs, phone numbers for WhatsApp, or Microsoft Entra object IDs or names for Teams. Leave the list empty to let anyone who finds the bot chat; this isn't allowed for an agent with autonomous agents, since anyone could make it run code. Someone who isn't listed is told the ID to send you. People get the same sessions, attachments and approvals as on the chat page: a Human approval step shows **Approve** and **Decline**, or they reply with their own version, and in Ask mode the agent asks them with **Allow** and **Deny** before a command runs. Files the agent shares arrive in the chat. **/new** starts a new conversation.

- **Telegram** works on this computer and on servers. Create a bot with @BotFather and save its token in Keys & connections → Services (on a server, TELEGRAM_BOT_TOKEN).
- **Slack** works on this computer and on servers through Socket Mode. Create a Slack app, turn on Socket Mode, add the scopes app_mentions:read, chat:write, im:history, files:read and files:write and the events app_mention and message.im, then save the bot token (xoxb-…) and the app token (xapp-…) in Keys & connections → Services (on a server, SLACK_BOT_TOKEN and SLACK_APP_TOKEN). People message the app directly or @mention it in a channel, where it answers in the thread.
- **WhatsApp** and **Microsoft Teams** send messages to a public HTTPS address, so they run on a deployed server: see the Chat apps setting in the server's README.

**Use the agent from other apps.** Every agent server is also an [MCP](https://modelcontextprotocol.io) server at `/mcp`, so Claude, ChatGPT, Cursor, VS Code or n8n can use the agent as a tool. Give the app the address `https://<your server>/mcp` and the header `Authorization: Bearer <key>`, using AGENT_TOKEN or a key from ACCESS_KEYS. The tool takes a message, and a session to continue a conversation. It counts toward the same spending limits and transcripts as the chat page. Agents with a Human approval step can't answer this way, because nobody is there to approve.

Agents deployed on this computer can be used the same way by apps on this computer while Studio runs: in **Local deployments**, turn on **Use in other apps** and copy the settings into the app. They contain the agent's address and its own access key. **Turn off** removes the key.

Each server runs one workflow. A replacement clears in-memory sessions. Back up data/workflow.json before updating. Remote chat keeps memory only for agents with a memory component and doesn't save detailed Studio traces. The server URL is remembered only for the current Studio tab session. This is a self-hosted option for small trusted teams. It does not provision hosting or configure DNS or TLS.

### Production settings for the agent server

SETUP.md in the ZIP explains each setting. In short:

- **Spending limits.** DAILY_BUDGET_USD caps the server's model spend per day, and CLIENT_DAILY_BUDGET_USD caps each app, signed-in person or the public chat. Spoken answers need SPEECH_PRICE, in dollars per million characters. They need MODEL_PRICES for each model, as input/output or input/output/cached input; Studio writes the prices you set. Each server process reserves the maximum output and a conservative estimate of input tokens before a call. It counts the reserved amount when usage is missing from a successful response. Actual billing can differ. Set provider limits for a hard ceiling across servers.
- **Schedules and webhooks.** Schedules run in the server's time zone (set TZ). TRIGGER_KEY turns on webhooks at `POST /hook/<TRIGGER_KEY>`.
- **Triggers.** On a server, a folder trigger watches WATCH_<NAME>_FOLDER, such as WATCH_NEW_INVOICE_FOLDER for a trigger named New invoice, or else `inbox/new_invoice` in the data folder. WATCH_SECONDS sets how often folders are checked (10 by default). Email triggers need the account's settings, which Studio lists with the others.
- **Fallback model.** FALLBACK_MODEL, such as claude:claude-haiku-5-5, answers when the main provider is down or overloaded.
- **Single sign-on.** OIDC_ISSUER, OIDC_CLIENT_ID, OIDC_CLIENT_SECRET, PUBLIC_URL and OIDC_ALLOWED_DOMAINS let people sign in with Microsoft Entra ID, Google Workspace, Okta or another OpenID Connect provider instead of sharing a token.
- **Tracing.** OTEL_EXPORTER_OTLP_ENDPOINT sends a trace per chat with model, tokens, cost and errors (no message text) to any OpenTelemetry collector. GET /metrics also reports tokens, cost, today's spend and fallbacks.

### MCP tools with several inputs

Approved MCP tools can take up to 8 text, number or yes/no inputs. When you choose such a tool, Studio lists its inputs, and an agent with Automatic tool use fills each one. Numbers and yes/no values are checked before the call.

### Use the agent from code and test it in CI

The ZIP also contains runtime.cjs and test.cjs. Developers can run the same workflow inside their own Node.js program with `require('./runtime.cjs').createAgent(workflow, process.env)` and call `chat(message)`. Tick **Include test cases** before downloading to add tests.json. `node test.cjs` then runs every case, prints a line each and exits with 1 on a failure, so a CI job can block a bad change. SETUP.md in the package has the details.

### Keep projects in git

**File → Export project** writes a stable layout: keys in a fixed order, one connection per line and rounded canvas positions, so git diffs show real changes. **File → Compare with file…** lists what changed between a saved file and the open project, for example blocks added, prompts edited or connections removed.

From a checkout, `node scripts/studio-cli.cjs` offers the same for CI:

- `test project.json` runs the project's test cases with the model keys in the environment and exits with 1 on failures. AI judge cases need STUDIO_JUDGE_MODEL, such as claude:claude-sonnet-5-5.
- `diff old.json new.json` prints the change list.
- `format project.json` rewrites a file in the stable layout. Add `--check` to fail a CI job when a file was not exported by Studio.

Actions are never sent during these tests.

### Edit the workflow as code

Click **Code** in the top bar to open the workflow as YAML beside the canvas. Each step is listed under a short key, with `from:` for its inputs and `uses:` for the models, knowledge and tools it uses. Settings left at their default are not written out.

Changes go both ways. Edit the YAML and the canvas updates as you type. Edit the canvas and the YAML follows. If a line has a mistake, Studio marks it and keeps the last working version until you fix it, and **Undo** reverts a change made in code. **Copy** puts the YAML on the clipboard, and **Download** saves it as a .studio.yaml file. **File → Open file…** accepts .yaml files as well as .json, and places the steps on the canvas for you.

Code steps that run Python or JavaScript have a code editor with syntax highlighting.

### Connected folders and websites

In the desktop edition a knowledge base can stay in sync with a folder or a website. Select the knowledge block and, under **Add**, choose **Files or folder → Folder…** (your system's folder picker opens; if it can't, type the path) or **Web page**:

- **A folder on this computer.** Studio reads text, Markdown, CSV, JSON, HTML, PDF, Word, Excel and PowerPoint files and images (read with OCR) in it and its subfolders (up to 300 files and 40 MB), skipping hidden folders. Folders that OneDrive, SharePoint, Google Drive or Dropbox sync to this computer work the same way, so a team's shared documents can feed an agent without an extra login.
- **A web page.** Studio reads the page's main text. Choose up to 10 or 25 pages to also follow links that sit under the same address, such as all pages of a help centre section.

**Sync** reads the source again and replaces only the passages that came from it. Notes you typed and documents you uploaded stay. An incomplete refresh keeps the last successful snapshot. Check the error and retry. A full refresh removes passages for deleted files. For a completely empty source, explicitly remove the connection to clear its notes. Set **Sync** to daily or hourly to sync while Studio is open. Each passage starts with its file or page, which answers cite. Deployed agents keep the notes from the time you published, so publish again after a sync. Folder paths stay in the project file. They are not sent to deployed servers. In the web edition, **Folder…** reads the documents in a folder once (up to 300); it does not stay in sync.

## Files and privacy

The desktop edition saves projects in workspace.json in your Studio data folder: %LOCALAPPDATA%\Sentinel Studio on Windows, ~/Library/Application Support/Sentinel Studio on macOS, ~/.local/share/sentinel-studio on Linux (or under XDG_DATA_HOME), a studio-data folder next to server.js if one is already there, or the folder named by STUDIO_DATA. **File → My projects** shows the exact path. The folder stays in place when you install a new version. The previous save is kept as workspace.previous.json. On first start, projects saved in the browser by earlier versions are copied there automatically. Back up the data folder like any other documents folder. Hosted projects are saved on the team server. **File → Export…** lets you choose a file where supported. Other browsers download a JSON snapshot. **File → Open file…** imports a snapshot in a new tab. Closing a tab moves it to My projects. Use the trash icon there for permanent deletion. Project JSON includes notes and instructions but excludes the API key fields, chat and traces.

Studio always records how information flows through a run. The last 10 runs per tab stay in memory until reload or tab closure. Each run's activity in the test chat lets you view and export it. Chat and connected memory are kept separately. A trace captures workflow inputs, outputs, skill results, matched notes, model request data and step status. It does not expose provider internals. Exported files may contain sensitive data.

The desktop edition uses loopback only. Workspace files and exported files are unencrypted at the application layer. The permission dialog is a user interface control. The prototype has no enterprise policy service or Sentinel Verify, Live or Guard integration. Use sample data.

Run `node --test` for adapter and deployment tests. Icons are from Lucide. See lucide-LICENSE.

## Reusable skills and tools

Use **File → New agent from SKILL.md** to create an agent from reviewed Markdown instructions. To extend an existing agent, choose **Skill → Import SKILL.md…**, **Skill → From a link…** or add a skill from the Library. **From a link…** takes a link to a SKILL.md file (GitHub file links work), a GitHub repository or folder such as `https://github.com/anthropics/skills`, or a JSON list of skills (entries with `name`, `description` and `url`). For a folder or a list, pick the skill you want. Studio reads the file without following redirects. A GitHub token in **Keys & connections** raises GitHub's limit of 60 requests an hour. Studio removes YAML front matter and retains the text in the project and deployment. The agent receives this text as model instructions. Review it carefully and remove secrets. Select text references and a built-in action explicitly. Custom scripts require separate implementation.

**How agents read skills.** An agent reads only the skills a message needs, the way Agent Skills work in other agent tools. When an agent's skills add up to more than 6,000 characters, the model first sees each skill's name and description (or its first line). It reads up to two skills in full before it answers, and the Test panel shows which ones. Shorter skills go to the model whole, since the extra step would cost more than it saves. An agent that works autonomously sees the same summaries and reads a skill with **load_skill** whenever it needs one. A clear description helps the model pick the right skill.

### Let people change tools and skills

The chat page's sidebar has **Tools and skills** under **New chat**. It opens a window that lists only the tools and skills of the project's agents that use an AI model, and for an agent that works autonomously, what you let it do: **Write and run code**, **Search the web**, **Delegate subtasks**, **Run commands**, **Use a web browser** and **Use this computer**. Each person can untick the ones they don't want, for example web search, so the agent answers from its documents only. People can only switch off what you turned on: nothing you left off can be turned on or added, so nobody gets more from your keys than you allowed.

People can also add skills of their own: write a name and instructions, or upload a SKILL.md. Their own skills are instructions only, so they can't run code, call services or reach anything the agent can't already reach, and the agent's Approvals setting still applies. Each person's choices are kept in their browser and sent with each message, up to 8 skills of up to 24,000 characters each. The project and other people's chats stay as you built them. The Test panel has the same menu next to the paperclip, so you can try it before you publish.

API clients send the same choices as `"choices": {"off": ["<tool or skill id>"], "skills": [{"name": "…", "guide": "…"}]}`, and `createAgent(...).chat(message, {choices})` takes them in code.

## Tool plugins

Every tool an agent can use is a plugin: a short JSON description of what the tool does, the inputs it takes, whether it can change data, and how it runs. Studio's own tools use the same format. You can add tools other people have already built instead of writing your own.

**Add tools from an MCP server.** Thousands of services offer their tools over the Model Context Protocol (MCP), for example issue trackers, databases, file stores and CRMs.

1. Open **Keys & connections → MCP servers → Add an MCP server**. Give it a name such as GITHUB, then choose how it connects:
   - **A web address (Streamable HTTP):** the server's address and, if it needs one, a token. Use HTTPS, or http:// for a server on this computer. Leave the token empty for a server that signs in with OAuth, such as Linear, Notion or Stripe: when the server asks, its sign-in page opens in your browser, and Studio registers itself there, signs in with PKCE and renews the sign-in as needed. **Sign in**, **Sign out** and **Copy server settings** are next to each server. A service that does not let apps register themselves, such as GitHub, asks for the client ID (and secret) of an app you create at that service, with `…/oauth/callback` on your Studio address as its redirect address.
   - **A program on this computer (stdio):** the command that starts it, such as `npx -y @modelcontextprotocol/server-filesystem C:/Shared`, `uvx mcp-server-git --repository C:/code/app` or `docker run -i --rm mcp/fetch`, and any variables it needs as `KEY=value` lines, such as `GITHUB_PERSONAL_ACCESS_TOKEN=…`. Studio starts the program when an agent first uses it, keeps it running for later calls and stops it after ten idle minutes or when Studio closes. The program runs with your account's access, so add only servers you trust. It sees only the variables you give it, not your Studio keys. npx works without installing Node: the first time, Studio downloads npm from the npm registry and checks its checksum. Python servers need [uv](https://docs.astral.sh/uv/) for uvx.

   The token or variables are encrypted like your other keys.
   Or open the **Library → Connectors**: each one is a remote MCP server that signs in in the browser or needs no sign-in. **Connect** adds it here under its name, such as LINEAR, signs in and lists its tools.
2. Choose **Import tools**, or **Tools → From an MCP server** on the canvas. Pick the server, tick the tools your agents may use and choose **Add selected tools**. With an agent selected, Studio also connects them to it.

The tools go to **My tools** in the Tools dialog, ready for any project. Each import shows whether a tool reads data or can change it. Tools with nested inputs are listed but not supported yet.

**Add database tools.** Agents can look up data in PostgreSQL, MySQL or MariaDB, SQL Server and SQLite.

1. Open **Keys & connections → Databases → Add a database**. Give it a name such as SALES and its connection string: `postgres://user:password@host:5432/sales` (add `?sslmode=require` for TLS), `mysql://user:password@host:3306/sales`, `sqlserver://user:password@host:1433/sales` (add `?trustServerCertificate=true` for a server with a self-signed certificate), or the full path of a SQLite file. Choose **Save and test**: Studio lists the tables to prove the connection. The first time, Studio downloads the driver from the npm registry (pg, mysql2 or tedious, at pinned versions, without running install scripts). SQLite is built in.
2. Choose **Add database tools**, or **Tools → From a database** on the canvas, and pick the database. **SALES tables** lists tables and columns; **SALES query** runs one SQL statement that the agent writes. With an agent selected, Studio also connects them to it.

Queries only read. Each one is a single statement in a read-only transaction (SQLite opens the file read-only; SQL Server runs it in a transaction that is always rolled back and refuses statements that change data). A query stops after 30 seconds and returns up to 200 rows, so agents should filter and aggregate. To let agents change data, turn on **Allow changes** for the database: Add database tools then offers **SALES change**, which runs INSERT, UPDATE or DELETE and, like other tools that change data, waits for the agent's **Approvals** setting. The connection string is encrypted with your keys and never saved in projects. For the strongest protection, give agents a database user that may only read the tables they need.

A tool file can also hold a fixed query whose inputs are bound as values, never pasted into the SQL:

```json
{ "sentinelTool": 1, "id": "acme.customer-orders", "name": "Customer orders",
  "description": "Lists a customer's orders since a date.",
  "inputs": { "type": "object", "properties": { "customer": { "type": "string" }, "since": { "type": "string", "description": "YYYY-MM-DD" } }, "required": ["customer", "since"] },
  "runs": { "kind": "sql", "connection": "SALES", "query": "SELECT id, total, placed FROM orders WHERE customer = :customer AND placed >= :since ORDER BY placed" } }
```

**Add account tools.** Agents can work with the accounts your team already uses: Google Drive and Gmail, OneDrive, SharePoint and Outlook (Microsoft 365), Notion, Jira and Confluence, and GitHub.

1. Open **Keys & connections → Accounts** and open the service.
   - **Google:** in Google Cloud Console, enable the Google Drive API and the Gmail API, then create an OAuth client ID of type *Desktop app* (APIs & Services → Credentials). Paste its client ID and secret, tick what agents may use (Drive, Gmail, Gmail drafts) and choose **Sign in with Google**. Publish the OAuth consent screen: while it is in testing, Google ends the sign-in after seven days.
   - **Microsoft 365:** in Microsoft Entra ID, register an app, add the platform *Mobile and desktop applications* with the redirect URI `http://localhost/oauth/callback`, and turn on *Allow public client flows*. Paste the application (client) ID, optionally a tenant (`organizations`, your domain or the directory ID; empty allows work, school and personal accounts), tick what agents may use and choose **Sign in with Microsoft**. Personal accounts search their own OneDrive; work accounts search OneDrive and SharePoint.
   - **Notion:** create an internal integration, paste its secret and share the pages and databases agents may read with it (••• → Connections in Notion).
   - **Jira and Confluence:** your site (https://your-team.atlassian.net), the account email and an API token from id.atlassian.com.
   - **GitHub:** a fine-grained personal access token. Search and coding tools use the same token.

   Sign-in opens in your browser and returns to Studio, which keeps the sign-in encrypted with your keys. Tokens are checked with one read before they are saved.
2. Choose **Add account tools**, or **Tools → From an account** on the canvas, pick the service and the tools. Reading tools are ticked; tools that create something (Gmail and Outlook drafts, Jira issues and comments, GitHub issues and comments) are not, and each of their calls waits for the agent's **Approvals** setting, like other tools that change data. Drafts are never sent: the person sends them from Gmail or Outlook.

File tools read Google Docs, Sheets and Slides, PDF, Word, Excel, PowerPoint, HTML, text and CSV files up to 25 MB. Each answer is cut to 15,000 characters. **Disconnect** removes the sign-in from this computer; for Google it also ends it at Google. To run the same tools on a server, choose **Copy server settings** for Google or Microsoft 365 and paste the lines into the server's .env (see below).

**Import a tool file.** In the Tools dialog, choose **Import a file** and select a .json file with one tool or a tool pack. Importing a tool with the same id replaces the older version in My tools; tools already placed on a canvas keep their own copy. To share a tool, open it on the canvas and choose **Export tool file**. [examples/Tool-pack-example.json](../examples/Tool-pack-example.json) has one tool that runs on this device and one that calls a public API. Use it as a template for your own.

**Try a tool.** Select a placed tool and open **Try this tool**. Enter its inputs and choose **Run** to check it works before an agent uses it.

**How agents use plugins.** An agent with an AI model fills each input from the conversation. Claude, OpenAI, Gemini and DeepSeek models receive the tool's full input description. In a tool loop the agent decides when to call it; with fixed selection it calls the tool on every message. An agent without a model can use a tool with one required input: the message becomes that input. Results can be several thousand characters; set **Characters kept per result** in the tool loop to trim them. Fields a tool declares, such as a count, are available to later steps when the tool returns them as JSON.

**Safety.**
- Tool files are descriptions only. They cannot contain scripts, and Python or JavaScript steps are refused.
- A project names an MCP server, never its address or token. A shared project only works where an MCP server with that name is set up, and it cannot point Studio at a new server.
- A tool can change data unless the MCP server marks it read-only, or the HTTP request is a GET. Each call of such a tool waits for the agent's **Approvals** setting. Before each call Studio checks the server's current marking, so a tool file cannot turn a write into a read.
- Local-only mode and agent permissions block tools that use the network.

### The tool file format

    {
      "sentinelTool": 1,
      "id": "acme.order-lookup",
      "name": "Order lookup",
      "version": "1.2",
      "description": "Finds a customer's orders by customer ID. Use it when the user asks about an order.",
      "inputs": {
        "type": "object",
        "properties": {
          "customer": { "type": "string", "description": "Customer ID such as C-7" },
          "limit": { "type": "integer", "description": "Most orders to return" }
        },
        "required": ["customer"]
      },
      "fields": ["count"],
      "effects": "read",
      "runs": { "kind": "mcp", "server": "SHOP", "tool": "find_orders" }
    }

- **id** is unique and lower case, such as yourcompany.tool-name. Ids starting with sentinel. are reserved.
- **description** is what agents read to decide when to use the tool. Say what it does and when to use it.
- **inputs** is a JSON Schema object with up to 16 inputs. Each is text, a number, a whole number, yes/no or a list of these, optionally with a list of allowed values (enum).
- **effects** is read or write. POST requests are always write.
- **runs** is one of:
  - `{"kind":"mcp","server":"SHOP","tool":"find_orders"}` runs a tool on a named MCP server.
  - `{"kind":"http","method":"GET","url":"https://api.example.com/orders?c={{customer}}","credential":"CRM","pick":"data.status"}` calls an approved API host. Use {{input}} names in the address, or in a JSON body for POST. The credential is a secret saved in Keys & connections.
  - `{"kind":"steps","steps":[{"op":"Multiply","a":"1.2"}]}` runs Studio code steps on this device.
  - `{"kind":"code","language":"Python","source":"import json\nargs = json.loads(text)\nprint(args['city'].upper())"}` runs your own Python or JavaScript, up to 4,000 characters, in Studio's sandbox on this computer: no internet, no files, 64 MB of memory and a few seconds. The inputs arrive as a JSON object in `text`; what the code prints is the answer, and a printed JSON object fills the tool's **fields**. Code tools only read, work in Local-only mode, and need the function runtimes (**Install runtimes** in a code step's editor). A team server has no sandbox.
  - `{"kind":"connector","service":"github","operation":"github_search"}` uses a connected account. Add account tools writes these files; the operation, not the file, decides whether the tool changes data.
  - `{"kind":"sql","connection":"SALES","query":"SELECT … WHERE id = :id"}` runs a fixed query on a database in Keys & connections, with `:name` for each input. Without `query` the tool takes the SQL itself in an input named `sql`; `"schema": true` lists tables and columns instead. A query that is not a read (INSERT, UPDATE, DELETE and so on) makes the tool one that changes data.

A tool pack is `{"sentinelToolPack": 1, "tools": [ ... ]}` with up to 100 tools, and optionally a `name`, `description` and `author` for the catalog.

### Plugins on servers and deployments

Servers read MCP servers from their settings, where NAME is the server name in the tool. A server on the web is STUDIO_MCP_SERVER_NAME_URL (Streamable HTTP) and, optionally, STUDIO_MCP_SERVER_NAME_TOKEN. For a server you signed in to, **Copy server settings** in Keys & connections gives the lines to add: STUDIO_MCP_SERVER_NAME_REFRESH_TOKEN and _CLIENT_ID (and _CLIENT_SECRET when the service gave one), with which the server renews the sign-in itself. Treat the refresh token like a password. A server that runs as a program (stdio) is STUDIO_MCP_SERVER_NAME_COMMAND, such as `npx -y @modelcontextprotocol/server-filesystem /data` or `uvx mcp-server-git`, and, optionally, STUDIO_MCP_SERVER_NAME_ENV with its variables as `KEY=value` lines (or separated by `;`, or a JSON object). The program starts on first use, keeps running for later calls and stops after ten idle minutes. It gets the variables in _ENV and a minimal environment (paths, temp and profile folders, proxy settings), not the server's own keys. `node`, `npm` and `npx` use the Node that runs Studio or the agent; where it has no npm (Studio's desktop app), Studio downloads npm from the npm registry once and checks its checksum. Other programs, such as uvx or docker, must be installed and on the PATH. STUDIO_MCP_SERVER_NAME_TOOLS, a comma-separated list, limits which of its tools are offered. The server set with STUDIO_MCP_URL is available as DEFAULT. On the team server, prefix these settings with TEAM_AGENT_ for published agents. Deploy lists the settings a project's plugins need, and publishing on this computer uses the servers in Keys & connections.

Databases are STUDIO_DB_NAME_URL, the connection string, and STUDIO_DB_NAME_WRITE=1 to let tools that change data run. A server package lists the drivers its databases need in package.json: Docker builds install them, and with Node run `npm install --omit=dev` once in the package folder.

Account tools read these settings: Google is STUDIO_GOOGLE_CLIENT_ID, STUDIO_GOOGLE_CLIENT_SECRET and STUDIO_GOOGLE_REFRESH_TOKEN; Microsoft 365 is STUDIO_MICROSOFT_CLIENT_ID, STUDIO_MICROSOFT_REFRESH_TOKEN and optionally STUDIO_MICROSOFT_TENANT; Notion is STUDIO_NOTION_TOKEN; Jira and Confluence are STUDIO_ATLASSIAN_URL, STUDIO_ATLASSIAN_EMAIL and STUDIO_ATLASSIAN_TOKEN; GitHub is GITHUB_TOKEN. Copy server settings in Keys & connections gives the Google and Microsoft lines after you sign in. A deployed agent keeps the refresh token Microsoft renews in data/connector-tokens.json, until you set a new STUDIO_MICROSOFT_REFRESH_TOKEN.

## Library

The Library lists everything you can add to a project: templates, tools, skills and connectors (remote MCP servers) from Studio's catalog, and your own saved templates, My tools and My blocks. Open it with **File → Library…**, **Library…** in the left panel, **Tools in the library** or **Skills in the library**, or **Library** in **Templates**. **Open as new project** and **Add to canvas** install an item first when it isn't installed yet.

- Choose an item to see what it can do before you install it: which websites it sends data to, whether it can change data, and which of your keys, databases or accounts it uses. Studio reads this from the file itself, not from the description.
- Tools go to **My tools**, skills to **My blocks** and templates to **My templates**. Tools that change data wait for the agent's **Approvals** setting, and tools that call a website need that website approved in **Keys & connections**.
- **Reviewed** items were checked by the Studio team. Everything else is labelled **Community**.
- Every item is pinned to its file's SHA-256 hash, so Studio refuses an item whose file changed after it was listed.
- **Search** finds items by name, description or author. Cards show **Installed**, or **Update available** when the item's file changed since you installed it. Open an installed item to update it, install it again or **Remove** it.
- To use another catalog, such as your team's, enter its https:// address under **Catalog address**.

To share your own, add one file to the catalog folder in a pull request; see [catalog/README.md](../catalog/README.md). Once merged it appears in every Studio, without an update.

## Connected workflows

- For academic research, **Plan searches locally** adds a model call that proposes focused phrases for each specialist. It is optional and available with an installed local writer and a rules-based research lead. Search indexes receive those phrases. A failed index search gets one retry. An empty planned search also retries once with the original question. Reusing the last paper set skips planning and public lookup.
- In **File → New agent from SKILL.md**, select up to ten supporting Markdown, text or CSV files totaling 400 KB. Studio creates an editable knowledge node for the notes. You can also choose a built-in preprocessing action. Only explicitly selected files are loaded. Arbitrary scripts, links, shell commands and package installation are unsupported. Check the saved project for sensitive content before sharing it.
- Attach **Memory** to an agent to include the conversation in its model requests. It keeps the whole conversation, with no fixed number of turns. When the conversation nears the model's context window (about 4,000 tokens for on-device models, 128,000 to 1 million for hosted ones, and at most about 100,000 tokens of history), Studio asks the same model to summarise the older turns into one note and keeps the recent turns word for word. The summary then stands in for the older turns, and the run trace says when this happened. If the summary can't be made, the oldest turns are dropped instead.
- On an agent with Memory, choose **Remember on this device** to keep the latest 50 turns across browser restarts for local models. This is off by default. Up to 4,000 characters of each message are stored in browser local storage, outside project exports and flow traces. Anyone with access to the same browser profile can read them. Use **Forget saved turns and disable** before sharing the device. The hosted editor and deployed agents do not receive this stored history.
- Check **Remember facts the person shares, across chats** on a Memory block to let its agents keep a short list about each person: their name, role, language, or how they like answers, and anything they ask the agent to remember. After a message about the person, the agent asks its own model what to add or drop, so each such message costs one small extra request. Questions that are not about the person change nothing. The list holds at most 30 short sentences, and the agent reads it as facts, not instructions. It needs an AI model; **Local search** does not remember facts.
  - **Where it is kept.** The list stays with the person, not on the server: the chat page stores it in that browser, sends it with each message, and shows it in the sidebar under **What the agent remembers**, where the person can correct a fact, remove one, or choose **Forget everything**. Studio keeps the list from your test chats in this browser and shows it on the Memory block. Neither is included in project exports, deployments or transcripts, apart from what the conversation itself says.

### HTTP API tools

Connect an agent to your own systems, such as an order lookup or a CRM search. Add **Tools → HTTP API** and connect it to an agent. Enter the address with {{input}} where the incoming text belongs, for example https://api.example.com/orders?q={{input}}. Optionally name a response field such as data.status to pass on only that value, and write a short description that tells the agent what the API does.

In Studio on your computer, open **Keys & connections → Slack, Teams, email and APIs**, list the approved hosts and save the key as a secret named, for example, CRM. Secrets are encrypted like your other keys and take effect immediately. On a server, the administrator approves each host with STUDIO_HTTP_HOSTS, a comma-separated list of host names. Use *.example.com to include subdomains. Addresses must use HTTPS, except loopback. For an API that needs a key, enter a credential name such as CRM in the tool and set STUDIO_HTTP_KEY_CRM on the server. Studio sends it as a Bearer token, or in the header named by STUDIO_HTTP_HEADER_CRM. Keys never enter the project. Restart Studio after changing these settings. Deployed agents need the same settings, prefixed with TEAM_AGENT_ on the team server.

GET is the default. POST sends a JSON body in which {{input}} is replaced by the incoming text. Because POST can change data, each call waits for the agent's **Approvals** setting, which shows exactly what is sent. Responses are limited to 200,000 characters, and the agent receives up to 8,000. Upstream error details are not shown. Treat returned text as untrusted. Local-only mode and agent permissions block HTTP API tools.

### Actions: send a message, email or webhook

An **Action** step sends the text that reaches it to a fixed destination: a Slack channel, a Microsoft Teams channel, email recipients, or a webhook. Webhooks cover automation services such as Zapier, Make, n8n and Power Automate, which can then create a ticket, add a spreadsheet row or update a CRM. Add it with + after the agent that writes the message, or from Workflow → Action.

1. Create the destination and copy its secret address:
   - **Slack:** an incoming webhook for the channel (https://hooks.slack.com/…).
   - **Teams:** in the channel, the Workflows template “Post to a channel when a webhook request is received”.
   - **Email:** an SMTP address such as smtps://you%40example.com:app-password@smtp.example.com:465. Encode @ in the user name as %40. Add ?from=name@example.com when the user name is not an email address. Port 587 with smtp:// requires STARTTLS.
   - **Webhook:** the catch-hook URL from your automation service.
2. Save it in **Connections → API connections → Add a secret** under a name such as SUPPORT_SLACK. On a server, set STUDIO_HTTP_KEY_SUPPORT_SLACK instead.
3. In the Action, choose what it sends and enter the connection name. For email, enter the recipients and subject. The model cannot change recipients.

**Ask before sending** is on by default: the chat user sees the message, can edit it and must choose Send. Declining sends nothing and stops the run. Turn it off only for messages you are happy to send unreviewed. Webhooks receive JSON with message, step and sentAt; when the incoming text is a JSON object, such as an agent's structured reply, its fields are also included as data so automation services can map them. Test runs never send. Workflows used as tools cannot contain actions that ask first.

### MCP tools

To use tools from MCP servers, import them as [tool plugins](#tool-plugins). That supports several servers, tools with up to 16 typed inputs, and tools that change data, as the agent's **Approvals** setting allows.

The older **Tools → MCP tool** block still works for existing projects. It uses the one server set with STUDIO_MCP_URL (HTTPS or loopback HTTP), STUDIO_MCP_TOOLS (comma-separated names of approved read-only tools) and the optional STUDIO_MCP_TOKEN, and supports read-only tools with up to 8 text, number or yes/no inputs. Treat returned text as untrusted. Use a read-only service account and enforce permissions on the MCP server.

### Local comparison

From the development checkout on Windows, install smolagents[openai]==1.26.1 in an isolated Python 3.12 environment. Install Qwen3.5-2B through Studio and unload the interactive model before running **python benchmarks/benchmark.py**. It starts its own loopback model process and sends the public research topic to paper indexes. The reference agent can only call a tool returning the same abstract packet used by Studio. Results are saved to .pilot-build/comparison.md. This measures one workflow with controlled evidence. Search quality, full-text analysis and claim accuracy require separate evaluation.

## Advanced agent designs

Studio's blocks combine into designs like multi-agent deep research, supervisor and worker teams, and clarify-then-act assistants. Four building blocks make this possible. The ready-to-use templates (see [Ready-to-use templates](#ready-to-use-templates)) are complete examples you can open and edit.

### Structured output

Templates can give an agent named fields to return, such as the Invoice and receipt extractor in the library. Such an agent lists them in **Advanced settings → Answer**, one field per line as name (type): description, for example:

    need_clarification (yes/no): true if the request is ambiguous
    brief (text): the research brief
    topics (list): subtopics to research

Types are text, list, number and yes/no. Studio asks the model for exactly these fields and checks the reply. If a reply doesn't match, Studio asks once more before stopping with an error. Claude, OpenAI, Gemini and on-device models receive the fields as a JSON schema, so even the 2B local model replies in the right shape. DeepSeek gets the fields as instructions in JSON mode, and Hugging Face models as instructions. Later steps can use any field: click a connection and choose the field it passes on.

### Route on a value

A **Decision** after an agent with fields can route on a field instead of the message topic. In the Decision's settings, set **Route by** to the field, then enter the value for each path, such as yes or no. Separate several values with commas and use * for a fallback. Several paths can match the same value, so one answer can start two branches.

### Repeat for each item

An agent or function step can run once for each item of its input. Open **Repeat and failures** in its settings (for an agent, in **Advanced settings**) and turn on **Repeat for each item**. The items are the elements of a JSON list, such as the list a structured-output agent writes, or otherwise the lines of the input. **Most items** stops the run with a clear message when more arrive (50 by default, up to 500), and **At the same time** sets how many run together (3 by default, up to 10; autonomous agents take one at a time). The answers come back in item order under a heading for each item, or as a JSON list for agents with structured output. Later steps can also take the **items** field, a JSON list of the answers. Each item counts toward the run's model and tool limits.

### When a step fails

In the same section, **If it fails, try again** runs a failed agent or function step up to three more times, waiting a little longer each time. **If it still fails** chooses what happens next. **Stop the run** is the default. **Continue with the error** makes the step answer with the error and set two fields: **failed** (yes or no) and **error**. Put a Decision after the step that routes on failed to send failures down their own path, for example to a person or a message. With Repeat for each item, a failed item gets the error as its answer and the other items still run. Stops, limits and actions the person did not allow are never tried again.

### Workflows as tools

Any project can be a tool for another. Add **Tools → Workflow**, choose the project and describe when to use it. The agent sends the workflow one task and gets back its final answer. The called workflow keeps its own models, tools, notes and limits. Its model and tool calls also count toward the calling run's limits. Workflows nest up to three levels. A workflow used as a tool can't contain a human approval step or call itself. Deploying a project includes every workflow it calls.

### Tool loops

When an agent has two or more tools, it chooses tools in a loop until it has enough information. Templates can tune the loop in the project file:

- **Tool calls per task** can set an upper limit for the loop. By default there is none: the loop ends when the model needs no more lookups, and repeated calls are skipped.
- **Parallel calls per turn** lets the agent run up to 10 independent calls at once, for example researching three subtopics side by side.
- **Add a Think tool** gives the agent a step to plan and reflect between searches without an external call.
- **Characters kept per result** trims long results before the next step sees them.
- **After the tools → Return findings** passes the collected results to the next step without another model call. This is how a lead researcher hands its notes to a report writer.

A failed lookup becomes a note the agent can react to. A stop, or a reached harness limit, still ends the run.

To keep the loop on track, Studio:

- lists the separate questions in a message once, so the agent covers each of them and not only the first;
- shows the agent the passages of its attached documents that match the message, so it doesn't call tools to find what the notes already say;
- doesn't repeat a lookup whose inputs match an earlier one, and points the agent to the earlier result instead;
- doesn't run a tool when the agent hasn't given its required inputs (a tracking number, say), and asks it to find the value with another tool first.

Calls Studio skips this way show in the run trace but not in the answer's evidence. Agents that chain lookups, such as a customer's orders, then one order, then its shipment, need several calls in a row; with no limit set, they get them.

When an agent with a model has two or more tools and you haven't chosen a tool mode, Studio switches it to **Automatic** as you connect them. It keeps **All connected** for Case check, which needs fixed selection. Tools that change data and POST requests can be chosen automatically: each call waits for the agent's **Approvals** setting.

There is no limit on how many tools an agent can have. With more than 40, the model sees up to 8 that best match the message, plus **Find tools**, which searches the others by keyword and makes the matches available on the next turn. The full list doesn't fill the model's context, and requests stay under provider limits such as 128 tools.

### Search and API settings

**Web research** defaults to **Automatic**. Without a key, it searches DuckDuckGo, reads the top pages in parallel and keeps the passages of each page that match the query (Results per search and Characters kept per page set how many and how much). Requests for news get up to five Google News headlines from the last seven days, and time-sensitive questions ("today", "latest") get the pages plus three recent headlines. When DuckDuckGo refuses automated searches, Wikipedia introductions stand in. Try “How do solar panels work?” or “Latest news about financial markets”. **Public sources** keeps this behavior even with a saved key. Keyless searches are rate limited; for steady results, connect Tavily under Keys & connections → Search and data services. **Tavily** mode requires a key on each deployment. Automatic mode uses the key available where the agent runs. **Wikipedia** returns the introductions of the top three articles, so it works as a free source without a key. **HTTP API** tools can declare named parameters, one name: description per line, and use them as {{name}} in the address or body. The agent then fills each parameter when it calls the tool.

## Build your own blocks

- **Build → Tools → Custom tool** creates an action attached to an agent. Select an agent first to connect automatically, or drag a line from the tool to the agent. Give it a name, preview the steps and describe when an agent using automatic tool selection should call it. For tools that already exist elsewhere, choose **Add tools from an MCP server** or **Import a tool file** instead (see [Tool plugins](#tool-plugins)).
- **Build → Skills** opens skills in the Library, lets you write a skill, import a SKILL.md file or add one from a link, or add a text step. Use **File → New agent from SKILL.md** for an entire workflow with supporting notes. An instruction skill needs a model. Review all imported instructions.
- **Build → Code step** adds an independent step that runs every time its path is active. A blank canvas gets an input and output automatically. Each step receives the previous result. For example, give the function JSON input like {"invoice":{"amount":15}}, select JSON field with path invoice.amount, multiply by 1.2, round to 2 places and use the template USD {{input}}. The result is USD 18.00. Use {{original}} to include the unmodified input. This is a text and number utility with standard JavaScript numeric precision.
- **My blocks** contains saved skills, tools and code steps for this workspace. Skills land there from the Library or with **Save to My blocks** in a skill's settings, and new tools and code steps are saved there when you create them. Click or drag a copy into a different workflow. Renaming or removing a library entry leaves placed copies unchanged. To move other blocks between projects, copy and paste them. Placed blocks travel in project exports. The full library stays in the workspace. Steps are limited to 16 operations and 250,000 characters per result. Optional script operations are described below.

### Share team findings

Select a supervisor and enable **Share recent findings between specialists across turns**. The coordinator and participating specialists can use up to three earlier requests and their shared findings. Follow-up rounds can see the current team's work. Agents with memory disabled do not contribute to the saved findings or receive the shared history.

On desktop, choose **Remember team across sessions** to keep this record in the browser profile. Select **Forget saved team history** to clear it. Other people using the profile may see this data. Shared findings are separate from project exports and traces.

In a desktop deployment, select **Remember team findings on this computer** to keep the record in the local releases folder across restarts. The browser keeps a session identifier. **New chat** clears this saved record. Release changes clear saved records and each release retains at most 32. Shared network links and hosted team sessions do not use this on-disk feature.

### Improve a skill with tests

Open **Test settings**. Add representative cases with clear pass criteria, select a connected Markdown instruction skill under **Automatically improve a skill after failed tests**, then choose **Run tests** in **Test & deploy → Test cases**. The first connected AI model sees the guide and up to five failures. Studio tries one new version, runs the suite again and creates a separate tab only for a strict improvement with no lost passes. Original projects, saved library blocks and deployments stay unchanged. Drafts and errors cannot qualify. Use fresh examples to check whether the change generalizes. Extra model and tool calls can incur charges.

### Generate a tool from an API

In **Tools**, choose **From OpenAPI**. Select an OpenAPI 3 JSON file and a GET or POST operation. Review the server, inputs, and request preview. Approved API hosts and credentials are managed in Connections. Enter a credential name only. Optional parameters become required inputs if selected. A response field such as `data.name` extracts part of a JSON reply.

This importer supports scalar URL parameters, flat text fields in JSON bodies and direct local schema references. External references, multipart uploads, nested objects and arbitrary headers need other integrations. **Add to My tools** saves a reusable tool. **Try this tool** sends a real request. Read tools are available to General assistant and AI design. POST tools require fixed selection and upstream human approval in workflows.

### Harness

The quickest place is **Test & deploy → Test cases**: **Run tests** runs the test questions and shows each answer with its model and tool calls, time and estimated cost, and **Test settings** holds the questions, their checks, a comparison and the limits. Test settings save as you change them. The first time a run would send data to cloud models or online services, Studio lists them and asks once for the project; it asks again only if that list changes. Studio fills in a cap of 100 model calls per run for workflows with an AI model, and uses the workflow's sample questions as tests, so **Deploy** works without extra setup. Change both before publishing if you need tighter control. Test settings is also under **Settings → Test settings**. The harness uses the same engine as normal runs. Set a model call and tool call budget per run. Zero disables the corresponding calls. Blank keeps the existing workflow controls. A call budget counts invocations, not network requests, tokens or spending. Each autonomous tool invocation counts, including planning, file listings, and failed executions. When a budget is set, autonomous agents at the same stage run one at a time so they share the remaining allowance. Standalone local functions do not consume tool calls. Budgets apply to test runs, chats and future deployments.

Ready templates come with about five AI judge cases, and **Create an agent** drafts five. Use up to 200 test inputs. Type them, choose **Suggest cases** (the AI judge model drafts five from the instructions, tools and knowledge; check each before you rely on it), **Import / export → Import chats**, or **Import CSV** with the columns input, expected and check (the check names a type below; Contains if blank). **Export CSV** saves them for editing in a spreadsheet. Cloud models run four cases at a time; on-device models run one at a time. Results show tokens and estimated cost per case, and the summary shows average time and cost per chat.

**AI judge** asks a model whether the answer does what you describe in the expected text, such as “says returns take 30 days and asks for the receipt”. Choose the judge in Test settings from the models you use: those of this project first, then your default model, models installed on this computer, presets and other projects, each if it can run now. Small models misjudge. Judge calls count toward the cost shown.

A revised workflow, such as one made with Improve, is tested beside its original: Studio runs every case on both and shows pass rate, average time and cost side by side. To compare models, make a copy of the project with another model and run its tests.

Before publishing, Deploy shows a checklist: model keys, at least five test cases, passing tests on the current version, a cap on model calls, agents that can run commands, and any action that sends without review.

The In order check looks for one phrase per line in sequence, ignoring case. Other text checks are case-sensitive. Empty expectations are marked for inspection except for Valid JSON and Source passage. A single Local search agent with attached notes and no tools or functions defaults to checking for a passage citation. Set Contains or Equals to check the answer itself. Each test starts with fresh memory. Approval steps return a draft without granting approval. External calls require confirmation. Model calls can incur charges. Tests can use production tools, so choose appropriate data and services. Saved tests are part of project files and can contain sensitive material. Deployment excludes test cases. Results can be downloaded separately.

### Run controls and saved versions

In Test settings → Limits, limit context characters per model request and allow up to two extra attempts for temporary provider failures. Each attempt consumes the model call budget. Use a target duration and enter an estimated price per model call to compare runs. These estimates do not measure actual token billing. Run your checks again after editing. Deploy shows the latest checks for the matching workflow in the current session.

To test with real questions, choose **Import / export → Import chats** and pick a transcripts.jsonl file downloaded from a standalone agent (/admin/transcripts) or from Operations on the Team server. Studio adds up to 20 distinct questions, answers rated not helpful first, and skips questions already in your tests. Hover over an imported question to see its rating and earlier answer. Add the text each answer should contain. Cases without expected text are marked Inspect. Chats can include personal details: review them before saving the project.

Save a block again under the same name and type to version it. In My blocks, inspect requirements and place a copy of a previous version. Keep supporting files and connections available separately. Up to ten versions are retained.

### Publish on this computer

1. Import Studio-Guide.json from the extracted folder or build a project. Install the requested on-device model before running the guide. Review the instructions and notes.
2. Open **Test & deploy → Test cases** and choose **Run tests**. Try asking “Where can I find Skills?” in chat.
3. Choose Test & deploy → Deploy → This computer. Publish and open the chat link. Keep Studio running. Use the same folder when restarting.
4. Edit the draft and publish an update to the same deployment to preserve its link. The **Deployments** tab of Test & deploy lists the agents published on this computer (from My projects, **Local deployments** opens the same list). For the chosen agent it shows the link, the ways to use it, automatic runs, versions and activity. Restore an earlier version there, or resume a paused agent; **Pause** and **Delete** are at the bottom. **Delete** also stops a live agent, so you don't need to pause it first. Buttons that end open chats or stop a link ask once more before they act. Reload old chat tabs after changing the version.
5. To let colleagues on the same network use the agent, turn on **Share on your network** in Local deployments and send them the link. The link carries a private code after the # sign; anyone with the full link can chat while Studio runs on this computer. Windows and macOS may ask once whether Node.js may accept connections: choose Allow. **Turn off** stops the link; sharing again creates a new link.

This mode is for a trusted computer. Other users on the computer can access the local editor and chat. Local agents can use on-device models, model-free workflows and cloud models whose keys you remembered on this computer; every chat, including from shared links, is billed to those keys. HTTP tools work after you approve their hosts and save their secrets in Keys & connections → Slack, Teams, email and APIs. MCP tools require a server. Deep research desk (Papers) sends search terms to OpenAlex and, when needed, Crossref. Published snapshots include workflow content and notes. Keep secrets out of these fields. Deployments are stored in the releases folder inside the Studio data folder; protect and back it up. Each deployment keeps up to ten versions and 100 activity events. Activity is local history, not an independent audit service.

### Optional script steps

Add a code step or custom tool. Select Python or JavaScript and use the install button on first use. Installation downloads pinned Wasmtime, Python and QuickJS runtime files and verifies their hashes. Scripts receive a string named text. Use print(text.upper()) in Python or print(text.toUpperCase()) in JavaScript. Click Run preview to execute your sample, then test the connected flow in **Test & deploy → Test cases**.

Review scripts in imported projects before testing, running or publishing. Scripts execute in separate WebAssembly processes without host directory mounts or network permissions. Limits include 4,000 source characters, 50,000 input characters, 64 MiB guest memory, a three-second execution timeout and two concurrent processes. These are constrained runtimes with limited library support. Server packages for projects with code steps include `sandbox-install.cjs`, which downloads the same pinned runtimes; the Docker build runs it, and SETUP.md says how to run it without Docker.

### Build, test and publish

Choose Create an agent and describe the task. Review the proposed steps before creating the project. The planner uses keyword rules. It flags some common external services and actions outside its generated plan. Review every requirement, including any that did not trigger a warning. Search notes returns matching passages. Add AI answer to generate a written reply and check the writing model and instructions.

Click an agent to add knowledge, tools, skills or memory. **All resources** connects existing project resources by reference. Editing a shared resource affects all connected agents. Copy and paste a resource (Ctrl+C, Ctrl+V) to take a separate copy into another project. Saved notes consume workspace storage and can contain sensitive information. Disconnect leaves the resource in the project. Switch Full flow to Compact to hide linked resources while editing. Click the linked count to manage them.

**Test & deploy → Test cases** runs the saved cases. A new blank agent has none until you add or suggest some. The Papers template checks for a source list with a numbered link. Use **Test settings** to customize questions, checks and limits. Approval pauses in the current chat. It does not notify a separate manager. Before sharing, send a test message through the deployed chat and verify each service. A successful workflow check alone does not establish that a remote server or model is available.

### AI plans and reusable connections

In **Create an agent**, choose an AI model under **Draft the steps with**. **Automatic** selects one agent, a sequence, parallel specialists or a supervisor that delegates work. You can also choose a strategy yourself. Quick draft remains a separate keyword-based option.

Review suggested connections, missing services and generated skills before creating the flow. Uncheck unwanted resources and edit instructions directly in the preview. An optional reference file is parsed locally. Only its name goes to the designer. Connected agents can use its contents when run. The designer also sees resource names and descriptions. Save a generated instruction skill to My blocks to reuse it.

Choose the magic-wand button **Improve with AI** in the canvas toolbar or **Edit → Improve with AI** for a workflow with an AI agent. The button appears once an agent has an AI model. Describe what should change. Optionally include the latest run's step names, statuses and tool names or allow additional resources. The model sees agent roles, instructions and connection names. Studio validates the proposed edits and opens a separate copy. **Test settings** compares it with the original open tab using the same cases. Review the judge, expected results and online access before running tests. Keep the version you prefer. Deployments are unchanged until you explicitly update them.

Open **Keys & connections** from Settings. It shows which model providers are connected, with sections for Slack, Teams, email and APIs, for MCP tools and for deployment servers.

**Search and data services** holds optional keys for services agents use: Tavily for web search and a GitHub token for finding skills. Without a key, each service still works, with lower limits. Search uses DuckDuckGo and public sources, and GitHub allows 60 requests an hour. The first time you run a workflow that uses one of these services, Studio asks for its key. Paste it and choose **Save and continue**, or choose **Continue without**. Studio remembers that choice for this workspace. Each service shows whether its key is set for this session, saved on this computer or set in the server environment. You can save or forget a key there, or choose **Ask me again**. Saved keys are encrypted for your Windows account, and the team edition keeps keys for the session only. On a server, set TAVILY_API_KEY and GITHUB_TOKEN.

Under MCP tools, discover approved tools on the configured MCP server. Save a single-text tool and select it from the workflow step list or attach it through **All resources** in an agent's settings or **Settings → Resource library**. The tool receives the preceding step’s text. Studio saves a reference to the approved name. The destination server needs its own MCP configuration and allowlist. Saving a tool does not authenticate a third-party account.

Save a named server origin in Keys & connections → Deployment servers to reuse it across projects. Use Test & deploy → Deploy → New server for the standalone package. After installing the package and starting the service, continue to the server check. For an existing installation, choose Existing server, verify the selected address and supply its deployment token. Studio checks the service and required settings before offering replacement. Check the current workflow name and back up the server data before confirming. The destination stores one active workflow. Replacement clears chat memory. Saved addresses do not include tokens.

## Developer checkout

Use Node.js 24 from the repository root. Run `node server.js` for the desktop editor. With Sentinel Studio Pro in the pro folder, run `node pro/start-team.cjs` for a hosted workspace and `node pro/team.js` for account administration. No dependency installation is required for the product.

| Directory | Contents |
| --- | --- |
| web/ | Editor, canvas, navigation, templates, chat and deployment UI |
| web/runtime/ | Workflow and deployment code shared by the browser and Node.js |
| web/vendor/ | Icons, PDF reader and license files |
| backend/ | Desktop inference, script runners, local releases and Team services |
| docs/ and examples/ | Operator guides and importable sample projects |
| tests/ and benchmarks/ | Node regression tests and reference comparisons |
| scripts/ | Launchers for Windows, macOS and Linux, the package builder and optional browser smoke checks |
| dist/ | Generated ZIPs, excluded from Git |

Run `node --test` for the regression suite. On Windows with Chrome and Git for Windows, install Playwright with `npm install` and run `npm run check:browser`. Each suite starts an isolated Studio server and a temporary browser profile. For simulated customer journeys and isolated server updates, see docs/Customer-review.md or Customer-review.md in the ZIP. See docs/Product-review.md in the checkout or Product-review.md in the extracted ZIP for coverage.

Run `npm run package` (or `node scripts/package.cjs`, optionally with names such as `linux-x64`) on any system to build the Windows, macOS, Linux and Team packages in dist/. Each bundles the Node.js runtime for its system, pinned by SHA-256. The launchers sit at the root of each package. The working directories studio-data and .studio-local remain at the repository root and are excluded from the archives.

**Updates.** The Windows, macOS and Linux packages check for a new version once a day. Each release is signed with Sentinel's release key, and Studio checks that signature and the package's SHA-256 before it uses anything. By default Studio downloads a new version in the background and says when it is ready; **Help → Updates** shows the version, checks now, restarts into the new version, and goes back to the version before. Projects, keys and local agents are kept in your data folder and stay as they are. Set `updates` to `notify` to only hear about new versions, or to `off` for no checks, and `updateSource` to a company mirror; see the Developer guide. A copy run from a git checkout is updated with git pull.
