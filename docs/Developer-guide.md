# Sentinel Studio developer guide

How Studio is put together, and where to change it. Studio needs only Node.js 24: there is no build step and no package to install. `npm install` is needed only for the optional browser checks (Playwright).

```
node server.js          # Studio on http://127.0.0.1:4180
node --test             # unit and integration tests
npm run check:browser   # browser journeys in Chrome, each with a fresh data folder
```

## Settings

Ports, folders and time limits are in [backend/config.js](../backend/config.js). Copy [studio.config.example.json](../studio.config.example.json) to `studio.config.json` beside server.js and keep only what you change. An environment variable overrides the file.

| Setting | Variable | Default |
|---|---|---|
| `port` | `PORT` | 4180 |
| `sharePort` | `SHARE_PORT` | port + 1 |
| `dataFolder` | `STUDIO_DATA` | `%LOCALAPPDATA%\Sentinel Studio` on Windows, `~/Library/Application Support/Sentinel Studio` on macOS, `~/.local/share/sentinel-studio` on Linux; an existing `studio-data` beside server.js is kept |
| `localFolder` | `STUDIO_LOCAL_FOLDER` | `.studio-local` beside server.js |
| `localIdleMinutes` | `STUDIO_LOCAL_IDLE_MINUTES` | 10 |
| `localAnswerSeconds` | `STUDIO_LOCAL_ANSWER_SECONDS` | 600 |
| `cloudAnswerSeconds` | `STUDIO_CLOUD_ANSWER_SECONDS` | 120 |
| `window` | `STUDIO_WINDOW` | `app`: Studio opens in a window of its own (Chrome, Edge, Brave or Chromium, else the default browser); `browser`: a browser tab |
| `shellVariables` | `SHELL_VARIABLES` | empty: agents' commands see system settings and program folders, no keys; or more variable names, separated by commas, such as `GH_TOKEN,DATABASE_URL` |
| `updates` | `STUDIO_UPDATES` | `auto`: download signed updates and ask to restart; `notify`; `off` |
| `updateSource` | `STUDIO_UPDATE_URL` | empty: Sentinel's GitHub releases; or an `https://` folder ending in `/` that serves the same files |

Studio refuses to start with an unknown setting or an out-of-range value, and says which one. Provider keys (`OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `GEMINI_API_KEY`, `DEEPSEEK_API_KEY`, `HF_TOKEN`, `TAVILY_API_KEY`) and deployment settings (`STUDIO_*`, listed in [Settings for agent servers](#settings-for-agent-servers)) stay environment variables, because they are secrets or belong to a server.

## Layout

```
server.js                 Desktop server: serves web/, answers the editor's requests, runs model calls
studio.config.example.json
backend/                  Node only
  config.js               Settings (above)
  security.js             The server's guards: local access, same-origin requests, served files (below)
  local.js                On-device models: download, setups, llama.cpp process, generation
  local-models.json       Built-in on-device models, the pinned llama.cpp runtime, and the helper models (data)
  helpers.js              Shared by the on-device helpers: pinned downloads, runtime unpacking, background installs, servers that start on use
  speech.js, imagegen.js  Whisper speech to text and Z-Image Turbo images on this computer
  search-models.js        Search by meaning on this computer: embedding and reranking servers, passage vectors kept in the data folder
  gguf.js                 Reads GGUF model metadata for memory estimates
  storage.js, keys.js     Projects file and encrypted key store (desktop)
  connections.js          Approved API hosts, headers, MCP servers, model endpoints and databases (desktop)
  accounts.js             Connected accounts: OAuth sign-in with PKCE (Google, Microsoft), service tokens, their settings
  mcp-signin.js           Sign-in to MCP servers at a web address: OAuth discovery, registration, PKCE, saved sign-ins
  drivers.js              Database drivers for SQL tools, installed with npm on first use
  ocr.js                  Text in images and scanned pages with Tesseract, installed with npm on first use
  packages.js             Installs pinned npm packages into the local folder (drivers, OCR)
  launcher.cjs            What the start scripts run: puts an update in place, starts the server, opens Studio
  start-hidden.cjs        Starts Studio without a terminal; background.js keeps it running and starts it at sign-in
  open-windows.js         Stops Studio when its last window closes; each page holds one connection
  releases.js             Local deployments under /apps and network sharing (desktop)
  sources.js              Connected folders and web pages (desktop)
  functions.cjs           Optional Python and JavaScript steps
  sandbox.js              Installs the desktop code sandbox for autonomous agents and opens their workspaces
pro/                      Not in this repository: Sentinel Studio Pro, the commercial team edition (see Paid editions below)
web/                      Browser editor, plain scripts that share one global scope
  index.html              Loads the scripts below, in order
  home.js                 My projects
  app.js                  Canvas, blocks and their settings
  tools.js                Tool plugins: My tools, MCP and tool-file import
  accounts.js             Keys & connections → Accounts, and Add account tools
  workspace.js            Tabs, saving, model and on-device setup dialogs
  templates.js            Saved templates and the Templates window, and makes a project from a template
  library.js              The Library: catalog templates, tools, skills and connectors (read live from GitHub) beside your own
  theme.js                Appearance: System, Light or Dark; recolours the stylesheets for dark (loaded in <head>)
  navigation.js, sources.js, enterprise.js, runner.js (test runs and traces), deploy.js (packages)
  i18n/                   Interface languages, one JSON file each: en.json lists every text (see below)
  i18n-start.js           Loads Studio's language before the page is drawn
  runtime/                Runs in the browser, on the Studio server and inside deployed agents
    security.js           Security rules shared by all three runtimes (below)
    search.js             Document search: passages, keyword ranking (BM25), and search by meaning (embeddings, fusion, reranking)
    engine.js             createWorkflow(graph): checks a project, plans and runs it
    autonomy.js           runAutonomous (the autonomous agent loop and its tools) and agentTask (one task in a workspace)
    workspace.js          Task workspaces and the Python sandbox (wasmtime + WASI CPython), with pinned downloads per platform
    browser.js            The agents' web browser: installed Chrome or Edge over its DevTools pipe, one tab per task, approvals
    providers.js          Model calls: chatCompletion (workflow agents), agentTurn (autonomous agents), streaming, usage, prices
    attachments.js        Accepted inputs, file text, audio transcripts, image parts for providers, images agents create
    connectors.js         Account tools: Google, Microsoft 365, Notion, Jira and Confluence, GitHub (runs.kind 'connector')
    web-tools.js          MCP, HTTP tools, news, papers, web search and page reading, and the Slack/Teams/email/webhook actions
    mcp-auth.js           MCP OAuth (2025-11-25 spec): finding the sign-in endpoints, registering, renewing tokens
    schedules.js          Scheduled runs of a deployed agent
    agent-server.js       The deployed agent: deploymentSpec, the conversation runner, createAgent and createAgentServer
    remote.js             Node entry: everything above under one require, for the Studio server, tests and tools
    tools/                Built-in tools, one module per tool (below)
scripts/                  Browser checks, packaging, the studio-cli for CI
tests/                    node --test suites
```

### Three rules that are easy to miss

1. **Scripts in `web/` share one global scope.** A top-level function in one file is visible to the files loaded after it in [index.html](../web/index.html). Choose distinct names. The server serves any `.html`, `.js`, `.mjs` or `.css` file in `web/`, so a new file only needs its `<script>` tag.
2. **The runtime must run in three places**: the browser, Node (`require`) and a deployed agent. A deployed agent's `runtime.cjs` is built in [deploy.js](../web/deploy.js) `packageFiles` from the whole runtime files listed in `runtimeFiles`, joined in the order Studio's page loads them. Each file must therefore load in Node without the DOM, and reach the other runtime files the same way it does in the page: `typeof fn==='function'?fn:require('./file').fn`. A new function in a listed file needs no extra step; a new runtime file is added to `runtimeFiles`. Tests in [tests/package.test.js](../tests/package.test.js) build and run a bundle.
3. **Never trust the project file.** Projects are shared and imported. URLs, hosts, MCP servers and keys come from the server settings or from Connections, not from a project.

## Security

Studio's security checks are in two files. Change a rule there, and every place that uses it follows. [tests/security.test.js](../tests/security.test.js) lists what each rule must accept and refuse; add a case when you change one.

**[web/runtime/security.js](../web/runtime/security.js)**, `studioSecurity()`, runs in the browser, on the Studio server and in deployed agents (deploy.js bundles it into runtime.cjs):

| Rule | What it does | Used by |
|---|---|---|
| `checkAddress` | Outgoing addresses must be https, or http to this computer, with no user name or password | MCP servers, HTTP tools, Slack, Teams and webhook actions, saving an MCP server |
| `isLoopback` | Is the address on this computer | Plain-http exceptions, the deployed agent's local model |
| `hostList`, `hostApproved`, `hostPattern` | Approved API hosts: exact names or `*.example.com`, from server settings only | HTTP tools, Keys & connections |
| `privateAddress`, `internalName` | Addresses on this computer or a private network, also written as IPv6 | Read web page, checked again after each redirect |
| `markupTools` | Reads tags, comments and blocks in one pass, so a hostile file or page cannot hang the reader; use it instead of regular expressions over whole pages | Web pages, attachments, emails, page sources |
| `sameSecret` | Constant-time comparison of tokens and share codes | Deployed agent access keys, network share links |
| `approvalNeeded`, `fixedSelection` | Tools that change data wait for the agent's Approvals setting (`createWorkflow.actionApproval`: Ask for approval, Approve for me, Full access); Case check keeps fixed tool selection | Each tool call in the engine and in autonomous runs; the switch to Automatic tool use |

**[backend/security.js](../backend/security.js)** holds the Studio server's own guards, and re-exports the shared rules:

| Guard | What it does |
|---|---|
| `localOnly` | The desktop editor answers only requests addressed to 127.0.0.1 or localhost |
| `sameOrigin` | Requests that spend or change something come from Studio's own page, as a JSON POST |
| `webFile` | Only files in `web/` with a page, script or style type are served; `../` and encoded paths are refused |
| `pagePolicy` | The page's Content-Security-Policy |

Three protections stay with the code they protect:
- **Key encryption**, in [backend/keys.js](../backend/keys.js), uses Windows DPAPI, or AES-256-GCM with a key in the macOS Keychain or the Linux Secret Service (a 0600 key file where there is none).
- **Platforms**, in [backend/platform.js](../backend/platform.js): the per-platform pins in local-models.json (`runtimes` keyed like `linux-x64`), unpacking zip and tar archives (a built-in unzip on Linux) and finding programs such as Homebrew's whisper-server.
- **Team sign-in** is in Sentinel Studio Pro, which wraps `server.js` (see [Paid editions](#paid-editions)).
- **The deployed agent's access tokens and single sign-on** are in `createAgentServer` in [agent-server.js](../web/runtime/agent-server.js). Token checks use `sameSecret`.

The "Allow online requests?" prompt, which also covers MCP and API tools, is product behaviour in `runner.js`, not a rule in these files.

Errors in requests: a body that is not a JSON object gets 400 before any route runs. Routes answer their own errors with a short message. Anything they miss is logged in the Studio window and answered with 500 by `safeHandle`, and a rejected promise nobody handled is logged by `keepRunning`. Neither stops Studio, so one failing request never takes deployed agents down. `tests/server.test.js` checks both on every route.

## Paid editions

This repository is Apache 2.0. Team and Enterprise features are Sentinel Studio Pro, a separate private package under a commercial license; the editions are compared on the [website](https://sentinel-intelligence.ai/en/studio/#editions).

- **The pro folder.** Pro installs into a `pro` folder next to `server.js`, which this repository ignores. The team edition starts with `node pro/start-team.cjs`. Without the folder, Studio runs as the desktop edition, with nothing missing and no reminders.
- **Sign-in** comes from Pro wrapping the requests `server.js` handles, so the open code needs no team code.
- **The license check** is in Pro: a signed license file checked on the server, without internet. The open code has no license check.
- **Basic safety** (approvals, allowed tools and websites, the code sandbox, encrypted keys) stays in the open code.

## Add a built-in tool

Built-in tools are modules in [web/runtime/tools](../web/runtime/tools). [calculator.js](../web/runtime/tools/calculator.js) is a small example. A module is one function that receives `kit`, the helpers shared by the modules before it, and returns `{shared, tools}`:

```js
function toolWordCount(kit){
 const count=text=>String(text).trim().split(/\s+/).filter(Boolean).length
 return {
  shared:{},                       // helpers for later modules and the engine
  tools:{
   'Word count':{
     offline:true,                 // runs anywhere without the network; or server:true to run on the Studio/agent server
     fields:['result'],            // outputs later blocks can use
     description:'counting the words in a text',          // what the model reads when choosing tools
     summary:'Counts the words in the text it is given.', // what people read in Studio
     schema:{text:{type:'string'}},                       // the inputs a model fills
     instruction:()=>'text: the text to count, copied exactly.',   // optional: how a model fills the inputs
     rules:text=>({text}),         // inputs read from the message when no model fills them
     label:i=>i.text?.slice(0,40)||'no text',                       // optional: shown in the trace
     run:i=>({answer:count(i.text)+' words',result:count(i.text)})
   }
  }
 }
}
if(typeof module!=='undefined')module.exports=toolWordCount
```

Then list the module in [tools/index.js](../web/runtime/tools/index.js) and add its `<script>` tag before `runtime/engine.js` in index.html. The tool then appears in the tool palette and in `firstPartyTools()` as a plugin manifest. Deployed agents carry it automatically. `instruction`, `label`, `fields` and `fromModel` are optional. Other hooks you can use:
- `fromModel(values, text, recent)` checks the inputs a model wrote against the user's words.
- `run(input, ctx)` receives `ctx.get(url)`, a JSON fetch that names the tool on failure.
- `ctx.server(input)` is available for tools with `server:true`.
- `userFirst:true` reads the inputs from the user's message with `rules` before asking a model. Use it when models tend to drop a value the user wrote.
- `plannerRules:true` with `plannerReady(inputs, request)`: in an Automatic tool loop, the agent's request is read with `rules`, and the result is used as is when `plannerReady` accepts it. Date and time uses this so "90 days before 2027-02-01" is calculated as written. Currency accepts only a request that names an amount, so a total the agent calculated is converted rather than the message's first amount.
- `usage` lists example requests. The tool loop shows them to the model, and repeats them when the tool can't read a request.
- `numbersFromSources:true` (Calculator) refuses an expression with figures that appear in neither the message nor earlier tool results, apart from small integers and common constants. After the answer is written, a figure that comes from neither source makes the writer try once more.

Test the tool with `createWorkflow(graph).tryTool(...)`, as [tests/builtin-tools.test.js](../tests/builtin-tools.test.js) does.

Tools that call other services usually do not need code. A tool plugin file (HTTP or MCP) is described in [The tool file format](#the-tool-file-format).

## Settings for agent servers

A server package (**Test & deploy → Deploy → New server**) runs one workflow on Node.js 22 or newer, or with Docker. SETUP.md in the package explains how to start it and lists what the workflow needs. In short:

- **Spending limits.** DAILY_BUDGET_USD caps the server's model spend per day, and CLIENT_DAILY_BUDGET_USD caps each app, signed-in person or the public chat. Spoken answers need SPEECH_PRICE, in dollars per million characters. They need MODEL_PRICES for each model, as input/output or input/output/cached input; Studio writes the prices you set. Each server process reserves the maximum output and a conservative estimate of input tokens before a call. It counts the reserved amount when usage is missing from a successful response. Actual billing can differ. Set provider limits for a hard ceiling across servers.
- **Schedules and webhooks.** Schedules run in the server's time zone (set TZ). TRIGGER_KEY turns on webhooks at `POST /hook/<TRIGGER_KEY>`.
- **Triggers.** On a server, a folder trigger watches WATCH_<NAME>_FOLDER, such as WATCH_NEW_INVOICE_FOLDER for a trigger named New invoice, or else `inbox/new_invoice` in the data folder. WATCH_SECONDS sets how often folders are checked (10 by default). Email triggers need the account's settings, which Studio lists with the others.
- **Fallback model.** FALLBACK_MODEL, such as claude:claude-haiku-5-5, answers when the main provider is down or overloaded.
- **Single sign-on.** OIDC_ISSUER, OIDC_CLIENT_ID, OIDC_CLIENT_SECRET, PUBLIC_URL and OIDC_ALLOWED_DOMAINS let people sign in with Microsoft Entra ID, Google Workspace, Okta or another OpenID Connect provider instead of sharing a token.
- **Tracing.** OTEL_EXPORTER_OTLP_ENDPOINT sends a trace per chat with model, tokens, cost and errors (no message text) to any OpenTelemetry collector. GET /metrics also reports tokens, cost, today's spend and fallbacks.
- **Commands.** Commands an agent runs see system settings and program folders, not the server's keys. SHELL_VARIABLES names more variables they may see, separated by commas. They still run with the server account's rights and can read its files, such as `.env`; saved keys they print show as `[hidden]` to the model and in the chat, but a command can still send them elsewhere, so review commands and give the server an account of its own.
- **Sandbox.** An agent that runs code needs `sandbox-install.cjs` run once; the Docker image does it during the build. The browser needs Chrome or Chromium, or BROWSER_PATH.
- **Speech, images and search by meaning without a cloud key.** LOCAL_TRANSCRIBE_URL points at a whisper.cpp server, LOCAL_IMAGE_URL at a stable-diffusion.cpp server, and LOCAL_EMBED_URL and LOCAL_RERANK_URL at llama.cpp servers. STUDIO_VECTOR_URL, a PostgreSQL database with pgvector, keeps passage vectors across restarts.
- **Chat apps.** TELEGRAM_BOT_TOKEN, SLACK_BOT_TOKEN and SLACK_APP_TOKEN. WhatsApp and Teams need a public HTTPS address; see SETUP.md.
- **Other apps.** Every agent server is also an MCP server at `/mcp`, with `Authorization: Bearer <key>` using AGENT_TOKEN or a key from ACCESS_KEYS.

### Tools, databases and accounts on a server

Servers read MCP servers from their settings, where NAME is the server name in the tool. A server on the web is STUDIO_MCP_SERVER_NAME_URL (Streamable HTTP) and, optionally, STUDIO_MCP_SERVER_NAME_TOKEN. For a server you signed in to, **Copy server settings** in Keys & connections gives the lines to add: STUDIO_MCP_SERVER_NAME_REFRESH_TOKEN and _CLIENT_ID (and _CLIENT_SECRET when the service gave one), with which the server renews the sign-in itself. Treat the refresh token like a password. A server that runs as a program (stdio) is STUDIO_MCP_SERVER_NAME_COMMAND, such as `npx -y @modelcontextprotocol/server-filesystem /data` or `uvx mcp-server-git`, and, optionally, STUDIO_MCP_SERVER_NAME_ENV with its variables as `KEY=value` lines (or separated by `;`, or a JSON object). The program starts on first use, keeps running for later calls and stops after ten idle minutes. It gets the variables in _ENV and a minimal environment (paths, temp and profile folders, proxy settings), not the server's own keys. `node`, `npm` and `npx` use the Node that runs Studio or the agent; where it has no npm (Studio's desktop app), Studio downloads npm from the npm registry once and checks its checksum. Other programs, such as uvx or docker, must be installed and on the PATH. STUDIO_MCP_SERVER_NAME_TOOLS, a comma-separated list, limits which of its tools are offered. The server set with STUDIO_MCP_URL is available as DEFAULT. On the team server, prefix these settings with TEAM_AGENT_ for published agents. Deploy lists the settings a project's plugins need, and publishing on this computer uses the servers in Keys & connections.

Databases are STUDIO_DB_NAME_URL, the connection string, and STUDIO_DB_NAME_WRITE=1 to let tools that change data run. A server package lists the drivers its databases need in package.json: Docker builds install them, and with Node run `npm install --omit=dev` once in the package folder.

Account tools read these settings: Google is STUDIO_GOOGLE_CLIENT_ID, STUDIO_GOOGLE_CLIENT_SECRET and STUDIO_GOOGLE_REFRESH_TOKEN; Microsoft 365 is STUDIO_MICROSOFT_CLIENT_ID, STUDIO_MICROSOFT_REFRESH_TOKEN and optionally STUDIO_MICROSOFT_TENANT; Notion is STUDIO_NOTION_TOKEN; Jira and Confluence are STUDIO_ATLASSIAN_URL, STUDIO_ATLASSIAN_EMAIL and STUDIO_ATLASSIAN_TOKEN; GitHub is GITHUB_TOKEN. Copy server settings in Keys & connections gives the Google and Microsoft lines after you sign in. A deployed agent keeps the refresh token Microsoft renews in data/connector-tokens.json, until you set a new STUDIO_MICROSOFT_REFRESH_TOKEN.

**HTTP API tools.** STUDIO_HTTP_HOSTS is a comma-separated list of approved host names; `*.example.com` includes subdomains. Addresses must use HTTPS, except loopback. For a credential named CRM, set STUDIO_HTTP_KEY_CRM; Studio sends it as a Bearer token, or in the header named by STUDIO_HTTP_HEADER_CRM. An Action's destination is a credential too, such as STUDIO_HTTP_KEY_SUPPORT_SLACK.

### Use an agent from code and in CI

The ZIP also contains runtime.cjs and test.cjs. Developers can run the same workflow inside their own Node.js program with `require('./runtime.cjs').createAgent(workflow, process.env)` and call `chat(message)`. Tick **Include test cases** before downloading to add tests.json. `node test.cjs` then runs every case, prints a line each and exits with 1 on a failure, so a CI job can block a bad change. SETUP.md in the package has the details.

API clients that send `"stream": true` receive each step as it happens. They can switch off tools and add written skills with `"choices": {"off": ["<tool or skill id>"], "skills": [{"name": "…", "guide": "…"}]}`.

**File → Export…** writes a stable layout: keys in a fixed order, one connection per line and rounded canvas positions, so git diffs show real changes. **File → Compare with file…** lists what changed between a saved file and the open project, for example blocks added, prompts edited or connections removed.

From a checkout, `node scripts/studio-cli.cjs` offers the same for CI:

- `test project.json` runs the project's test cases with the model keys in the environment and exits with 1 on failures. AI judge cases need STUDIO_JUDGE_MODEL, such as claude:claude-sonnet-5-5.
- `diff old.json new.json` prints the change list.
- `format project.json` rewrites a file in the stable layout. Add `--check` to fail a CI job when a file was not exported by Studio.

Actions are never sent during these tests.

## The tool file format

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

[examples/Tool-pack-example.json](../examples/Tool-pack-example.json) has one tool that runs on this computer and one that calls a public API.

## Autonomous agents

An agent with `toolMode:'Autonomous'` does not use the engine's tool loop. The engine passes its task to `hooks.autonomous`. In the editor, [runner.js](../web/runner.js) `requestAutonomous` posts it to `/agent` on the Studio server and streams the events back.

- **The loop** is `runAutonomous` in [autonomy.js](../web/runtime/autonomy.js). Each turn sends the whole conversation with native tool definitions and runs the tools the model calls. The results go back as tool results. The loop stops when the model replies without calling a tool, or at the step or time limit, which ends with one summary turn. A third identical call is refused, and the refusal repeats the earlier result. After three turns of only refused calls, the run stops with the same summary turn (`stopped:'repeats'`). When the conversation passes `limits.context` characters, old tool results and the long code or file contents of old calls are shortened, in `calls` and in the provider's raw copy. It is pure and capability-based: `turn` makes the model call, and `caps` provides search, downloads, files, code, Studio's tools and skills. A tool is offered only when its capability is given. [tests/autonomy.test.js](../tests/autonomy.test.js) drives it with a scripted model.
- **Model calls** go through `agentTurn` in [providers.js](../web/runtime/providers.js), which speaks Anthropic Messages and the OpenAI-compatible format (OpenAI, Gemini, DeepSeek, Hugging Face). On-device models use `local.generate` with `options.tools`. Assistant messages keep the provider's raw form, so Claude's thinking blocks and Gemini's thought signatures go back unchanged. Anthropic requests mark the instructions and the latest message for prompt caching.
- **The sandbox** is `agentWorkspaces` in [workspace.js](../web/runtime/workspace.js). It runs the pinned wasmtime and CPython WASI build with a 120 s time limit, 1 GB of memory and sockets disabled. Each run mounts only the task's `work` folder (as `/work`), `tmp` and a fresh copy of the hash-checked pure-Python wheels in `pkgs`. A short prelude replaces network calls and missing libraries with clear errors. The desktop installs the files through [backend/sandbox.js](../backend/sandbox.js), sharing wasmtime and python.wasm with code steps. Packages use `installSandbox` and `sandboxRuntime`; `sandboxPins` lists every download and its SHA-256 for each platform.
- **The data engine** (`dataEngine`, `installDataEngine`, `dataEngineRunner` in workspace.js) runs Pyodide 314 under Deno 2.9. Pyodide supplies Python 3.14 with NumPy, pandas, matplotlib and their dependencies, as WebAssembly wheels. `dataEnginePins` pins Deno's zip and the binary inside it for each platform, plus each Pyodide file on jsDelivr. The files are identical to the GitHub release. `unzipEntry` extracts Deno without an unzip tool. `runPython` sends a program to `runData` when it imports numpy, pandas, matplotlib, PIL or one of the larger libraries and the engine is ready. Those (SciPy, scikit-learn, statsmodels, polars, seaborn, python-docx, python-pptx, XlsxWriter, reportlab, pypdf and lxml, in `dataEnginePins().extras`; any module listed there routes a program to the data engine) are fetched by `dataExtras` the first time a program imports them, checked against their pins and kept in the Pyodide folder. seaborn and the document libraries are pure-Python wheels from PyPI: they go into the task's `pkgs` folder, the runner unpacks them (python-docx and python-pptx read their blank templates by path), and `tmp/preload.py` tells it to load what they need first, such as NumPy for seaborn and lxml for python-docx. Each task has one Deno process, started with `--allow-read` for the Pyodide folder and the task folder and `--allow-write` for the task's work and tmp folders. It gets no net, env, run, ffi or sys permissions, and `--wasm-max-mem-pages` limits it to 1 GB. The runner copies `work` into Pyodide's file system and copies changes back. Each line on stdin runs `tmp/main.py`, and the result goes to `tmp/result.json`. At most two engines stay running, stopped when idle for 10 minutes, at the time limit, after a fatal Pyodide error, or when the task is removed. Pyodide is treated as escapable. [tests/data-engine.test.js](../tests/data-engine.test.js) tries the known routes out of Pyodide (JavaScript objects, the Function constructor, ctypes into Emscripten) and checks that Deno refuses each one, including network access. Desktop installs go to `install-functions` root `/data`. Packages install with `installSandbox(dir)` into `sandbox/data`; pass `{data:false}` to skip.
- **Downloads** use `readWebPage(url, signal, '', {limit})`, the page reader's private-address checks with raw bytes. Search without a Tavily key reads DuckDuckGo's HTML results (`searchWeb`).
- **Studio's tools** come from `agentToolCatalog(blocks)` and run through `runAgentTool` in the engine. Tools that need approval (`fixedSelection`) are left out.
- **One task** is `agentTask(job, options)` in autonomy.js. It makes the workspace, copies knowledge into it, builds the capabilities and runs the loop. Studio's `/agent` route and deployed agents both use it.
- **Extensions** come from the agent's `extensions` setting: `{specialists, depth, packages, web, shell, browser, computer}`. `agentTask` turns them into capabilities, and the loop offers a tool only when its capability is given. `spawn_agent` (`caps.delegate`) runs `work()` again for a child workspace with a role. The parent copies in only the files it names, and the child's shared files come back under `worker-N/`. The child's workspace is removed afterwards. Specialists run inside the parent's tool call, so they are sequential. `depth` (1 or 2) limits nesting. `install_package` (`caps.install`) checks the allow list (`*` means any) and calls `installPackage` in workspace.js. That reads PyPI's JSON API, picks a `py3-none-any` wheel, refuses redirects, checks size and SHA-256, and keeps the wheel in the task's `extra` folder. `runPython` copies `extra` into `pkgs` on each run. It resolves dependencies greedily, with no backtracking. For each requirement it takes the newest stable release that meets every specifier and has a `py3-none-any` wheel whose `requires_python` allows 3.12. It evaluates `requires_dist` markers for CPython 3.12 on WASI, with no extras. A package already present must match later constraints, otherwise the install is refused. All wheels are checked before any is written. `pythonVersion`, `versionMatches` and `markerMatches` implement just enough of PEP 440 and PEP 508. Skills from a link (Studio's **Skill → From a link…**) are read by [web/runtime/skill-links.js](../web/runtime/skill-links.js) through the `/skill-link` route: a single SKILL.md, a GitHub repository or folder listed through the GitHub API `git/trees` endpoint (a saved GitHub token raises the limit of 60 requests an hour), or a JSON index. Every read uses `noRedirect` and needs front matter with `name`. Agents do not fetch skills while they run. On a deployed server, `runConversation` passes each step to `overrides.step`, which the `/chat` stream writes as `{step}` lines for the chat page. One budget object in `agentTask` covers the parent and every specialist: model turns (`steps + 1`, so the summary always has a turn) and tools (`job.toolLimit`, the workflow's remaining tool calls). Every executed call also calls `options.beforeTool`, which is the engine's `lookupStarted` in deployments. Events from a specialist carry `branch`, and `result.steps` is the trace. [tests/extensions.test.js](../tests/extensions.test.js) covers this.
- **Service keys.** `serviceInfo` in [workspace.js](../web/workspace.js) lists optional keys: name, environment variable, link and what happens without the key. `servicesFor(graph)` names the services a workflow uses. `askForServices` runs before a test-panel run and before Tests & limits, and asks only for services with no key that are not in `workspace.withoutKeys`. Keys entered for the session go to `/agent` as `serviceKeys`. The server prefers them, then keys saved on this computer (the `/keys` store accepts `Tavily` and `GitHub`), then `TAVILY_API_KEY` or `GITHUB_TOKEN`. To add a service, add it to `serviceInfo`, `servicesFor`, `backend/keys.js` and the environment mapping in `backend/connections.js`. The GitHub token reaches only `api.github.com`, through `readWebPage`'s `headers` option, which applies to the first request only.
- **Files** a task shares are served from `/agent-files/<run id>/<path>` in Studio, including local deployments, and from `/files/<run id>/<path>` on a deployed agent server. The run id is 128 random bits. Workspaces older than 24 hours are deleted when a new one is created.
- **Deployed agents.** `deploymentSpec` marks a workflow with autonomous agents (`spec.autonomous`). `agentRunSpace` gives the spec its workspaces (`data/runs`) and sandbox (`SANDBOX_DIR`, by default `sandbox/` next to the package). Both the server and `createAgent` refuse to start when an agent needs code and the sandbox is missing. `runConversation` adds an `autonomous` hook whose model turns go through `generate`. On a server that is `meteredGenerate`, so spending caps, reservations and the fallback model apply to every step. `generateForServer` sends a request with `conversation` to `agentTurn` and returns the whole reply. The package bundle lists these functions in `packageFiles`. Public chat (`PUBLIC_ORIGINS`) refuses autonomous agents.

## Add an everyday agent template

Gallery templates are JSON files in [catalog/templates](../catalog/templates); [catalog/README.md](../catalog/README.md) describes the format. Studio reads them from Studio's own catalog on GitHub (`/catalog` with `quick`, [backend/catalog.js](../backend/catalog.js)), keeps the last copy in the data folder's `catalog-cache`, and falls back to the `catalog/` folder it shipped with, so a new template needs no release. [scripts/catalog.cjs](../scripts/catalog.cjs) builds `catalog/index.json` from the files; the Catalog workflow checks pull requests with `--check` and rebuilds the index after a merge. An `agent` template is a recipe for one agent (instructions, tools, notes, fields, sample, tests); a `project` template is a whole workflow as File → Export saves it. `templateGraph` in [web/templates.js](../web/templates.js) turns either into a project and `openTemplate` opens it in a new tab. Templates people save or import go through the `/user-templates` route to [backend/templates.js](../backend/templates.js), which keeps them in the data folder's `templates` folder. [tests/templates.test.js](../tests/templates.test.js) checks every built-in template. [scripts/browser-smoke.cjs](../scripts/browser-smoke.cjs) opens every template. Run the sample and tests with a real model before adding one: small models often look fine in a quick try but invent figures, dates or policies.

## Add an interface language

Each language is one file in [web/i18n](../web/i18n), named with its language code (`fr.json`, `pt-BR.json`). [en.json](../web/i18n/en.json) lists every English text: `chat` for the chat page people use, `studio` for Studio, and `answers` for the lines Studio's own blocks write into an answer, such as a report's headings, the weather or a table's total. A language file has the same three sections, with the translation as each value, and `language` set to the language's own name:

```json
{"language": "Français",
 "chat": {"New chat": "Nouvelle discussion", "Message {}": "Message à {}"},
 "studio": {"Close {} tab": "Fermer l’onglet {}"},
 "answers": {"{} rows": "{} lignes"}}
```

- `node scripts/i18n.cjs new fr Français` starts `fr.json` from en.json with every translation empty. An empty or missing translation shows the English text, so a file can be finished bit by bit.
- `{}` stands for a part that changes, such as a name or a number, or for a link, code or bold words inside a sentence. Keep each one; write `{1}`, `{2}` to put them in another order.
- To translate the guide too, add `docs/Studio-guide.fr.md` and give the entry `docs/Studio-guide.md` that path; **Help → Studio guide** then opens it. `README.fr.md` and `docs/Studio-guide.fr.md` go into the packages by themselves.
- `node scripts/i18n.cjs` checks every file and says how much is translated; the tests run the same check. Restart Studio to load a new or changed file. It then appears under Settings → Language and in the chat page designer, and Automatic picks it for browsers set to that language.

A language needs no code: everything Studio says is in its file. Three rules keep it that way:

- **Write whole sentences.** Other languages order their words differently, so never build a sentence from translated pieces. `Follow <a>SETUP.md</a> to start.` is one text, `Follow {} to start.`, and the link moves to where the translation puts it. Several sentences in one text are translated one by one when they have no entry together.
- **Answers stay English until they are shown.** Blocks and built-in tools write English, which the next steps and saved tests read; the page and the chat apps translate a line only when all of it is in `answers`, so what a model or a person wrote keeps its words. Dates such as `Mon 28 Dec` follow the language without an entry.
- **Add each new text to en.json.** The tests read the texts of the pages, messages, errors, chat apps and the library out of the code and fail when en.json lacks one, naming the file and line. Put it under `chat` when the chat page or a chat app shows it. What only a model reads, such as instructions, stays English.

The page is translated as it is drawn ([runtime/i18n.js](../web/runtime/i18n.js)): text, placeholders, titles and screen reader labels whose English matches a key. Elements marked `translate="no"` keep their words: answers, messages, project and block names, and anything a person typed. Mark new places that show such content the same way. `ownWords` in [app.js](../web/app.js) also keeps the names, roles and texts of open projects, blocks and tools, so a block named Museum guide is not read as `{} guide`. An option without a `value` keeps its English text as its value, so code that reads `select.value` is unaffected; compare shown text with `studioLanguage.english(text)`.

When Studio's English changes, `node scripts/i18n-harvest.cjs` opens its main screens in Chrome (after `npm install`) and lists texts en.json lacks, on screen or in messages; `--add` adds them, and `--unused` lists en.json texts that neither appeared nor occur in the code. Replace names and numbers in what it added with `{}`, then run `node scripts/i18n.cjs update` to add the new texts to every language file and drop ones Studio no longer uses.

## Add an on-device model

Add an entry to [backend/local-models.json](../backend/local-models.json) with its files' URLs, sizes and SHA-256 hashes. Hugging Face lists them at `https://huggingface.co/api/models/<repo>/tree/<commit>`. Pin the commit, not `main`. `facts` drives the memory estimate before download: layers, trained context and KV cache bytes per token. [backend/gguf.js](../backend/gguf.js) computes them from a model file:

```
node -e "const g=require('./backend/gguf');console.log(g.describe(g.readMeta(process.argv[1])))" model.gguf
```

To move to a newer llama.cpp, change `runtime` in the same file: folder, zip name, URL, size and hash.

## Add a server request

Requests from the editor are `POST` with JSON, same origin. `handle` in [server.js](../server.js) checks the origin, reads the body once and validates the shared fields. It then calls the route function named for the path in the `routes` table.

To add a request:
- Write an `async function myRoute(c)`. The context `c` holds `json(status, object)`, `res`, the parsed body as `data`, its common fields (`provider`, `model`, `action`, `input` and so on) and `secret(name, given, variable)` for keys.
- Add the function to `routes`. Add it to `windowsOnly` if the team edition should refuse it, and to `bodyLimits` if it takes more than 600 KB.
- Use `stopOnClose(res)` as the signal for anything slow.
- Desktop-only features check `desktop&&!teamOrigin`.

The deployed agent's server follows the same pattern. `createAgentServer` in [agent-server.js](../web/runtime/agent-server.js) checks its settings in `serverSettings`, keeps spending in `spendingLedger`, and passes each request to a named route function.

## Tests and checks

- `node --test` runs everything in `tests/`. A test that needs Python is skipped when Python is missing.
- `npm run check:browser` starts its own Studio with a temporary data folder for each journey. Run it from PowerShell on Windows. Never point the browser checks at your own Studio: they create projects.
- `npm run package` builds the Windows, macOS, Linux and Team packages in `dist/` on any system. It copies the `web/` and `backend/` folders whole, so new files are included. CI builds them all, starts the Linux one, and builds and checks the Docker image.

## Releasing

1. Raise `version` in package.json.
2. Build and sign: `node scripts/package.cjs --sign <path to release key> --notes "What changed"`. Add `--no-build` to sign the packages already in dist. A key with a passphrase is asked for it, or reads `SIGNING_PASSPHRASE`. The script refuses a key whose public key Studio does not list. This writes the packages, `dist/release.json` (each package's size and SHA-256) and `dist/release.json.sig` (an Ed25519 signature of release.json).
3. Check them: `node scripts/package.cjs --verify`.
4. Publish a GitHub release whose assets are the packages, release.json and release.json.sig. Studio reads `releases/latest/download/release.json`, so the newest release is the one installed copies get.

The release key is an Ed25519 private key, kept outside the repository and backed up offline: a PuTTY .ppk file (PuTTYgen, version 2 or 3, with or without a passphrase), an OpenSSH private key without a passphrase, or PEM; [backend/updates.js](../backend/updates.js) lists the public keys Studio accepts. To change keys, add the new public key in one release and sign with the new key from the next one. A company mirror serves the same files and sets `updateSource`.

**Forks.** A fork that publishes its own packages needs its own release key: create an Ed25519 key (PuTTYgen, `ssh-keygen -t ed25519`, or Node's `crypto.generateKeyPairSync('ed25519')`), put its public key in `releaseKeys` in its place, and point `defaultSource` in backend/updates.js (or `updateSource` in the settings) at its own releases. Otherwise its packages would only accept updates signed by this project. A fork that does not publish updates can set `updates` to `off` instead. Running from source needs no key at all.
 The packages are not code-signed by Apple or Microsoft: that needs the company's Developer ID and Authenticode certificates, so macOS and Windows still ask once before the first start.

Studio puts an update in place when the launcher starts (backend/launcher.cjs), before its own files load, and keeps the files it replaced in `.update/previous` in the install folder. A new Node.js runtime waits as `runtime/node.new` until the launcher script swaps it. The launcher scripts themselves are not replaced by updates, since they are running; change them only in releases that ask people to download the package again. Copies run from a git checkout are never updated.

## Reviewing Everyday agent answers

Run `node benchmarks/everyday.cjs` with Qwen3.5-2B installed, or pass an installed local model ID as the first argument. This runs synthetic requests from `benchmarks/everyday.json` through the template graphs. The market brief uses public search. Keep these inputs free of private data. Each output line contains the request, activity and answer or error as JSON. Exit status checks execution only. Compare answers against the original requests and sources for accuracy, missing details and unsupported claims. Repeat runs to check consistency.

## Checking cloud models

`node scripts/cloud-check.cjs` runs seven small agents against the newest Claude and Gemini models: a plain answer, JSON fields, a tool call, a cited answer from a knowledge block and declining without evidence, routing by topic, and a longer reply. Set `ANTHROPIC_API_KEY` and/or `GEMINI_API_KEY` in the environment. The calls are paid (about 20 short requests per model), so the script lists the models and stops until you add `--yes`. `--models claude:<id>,gemini:<id>` picks other models, and `--dry` only checks the test projects. Any model Studio runs works: with a llama.cpp server, `LOCAL_MODEL_URL=http://127.0.0.1:8080/v1/chat/completions` and `--models device:<id>` check the script itself for free.
