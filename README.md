<div align="center">

# Sentinel Studio

**Build AI agents that do real work, on a visual canvas, on your own computer.**

Draw a workflow, give an agent a model and tools, test it, and share it with a link. Agents can search the web, run Python, read your spreadsheets, listen to voice messages and make charts, Excel reports and images. They can run on a model on your own graphics card, with no API key and nothing leaving your machine.

[![License: Apache 2.0](https://img.shields.io/badge/license-Apache%202.0-3265fa)](LICENSE)
[![Node.js 24](https://img.shields.io/badge/node-24-3c873a)](https://nodejs.org)
[![No build step](https://img.shields.io/badge/build-none-8a63d2)](#quick-start)
[![GitHub stars](https://img.shields.io/github/stars/sentinel-intelligence-labs/sentinel-studio?style=flat&color=f5b400)](https://github.com/sentinel-intelligence-labs/sentinel-studio/stargazers)

[Quick start](#quick-start) · [Features](#what-you-can-build) · [Templates](#templates) · [Guide](docs/Studio-guide.md) · [Developer guide](docs/Developer-guide.md)

<img src="docs/images/hero.png" alt="Sentinel Studio: a data analyst agent on the canvas answers a question about a sales spreadsheet with a table and a chart it made with Python" width="100%">

<sub>A real run. The Data analyst template reads a sales CSV, writes and runs pandas code in a sandbox, and answers with figures and a chart. It took 48 seconds with Gemma 4 12B on a 12 GB consumer GPU, with no cloud key.</sub>

</div>

## Why Sentinel Studio

- **Local first.** Install an open model such as Gemma 4 or Qwen in one click and run agents on your own GPU. Cloud models (Claude, Gemini, OpenAI, DeepSeek, OpenRouter) are one key away when you want them.
- **Agents that finish the job.** An autonomous agent plans, searches, downloads data, writes and runs Python in a sandbox, fixes its own errors and hands you the files. It can also use a web browser for pages that need clicks and forms, and asks you before it submits or buys anything. It can split a task among specialists that work in parallel.
- **What you test is what you ship.** The Test panel and every deployment use the same settings, the same tools and the same limits. No surprises after you publish.
- **You stay in control.** Choose per agent how actions that change something are approved: **Ask for approval**, **Approve for me** (a reviewer model allows what you clearly asked for) or **Full access**. Add a human approval step before anything is sent. Set call budgets, write test cases and step through a run block by block.
- **Share in seconds.** Publish to your computer and open the agent from your phone with a private link, or download a server package with a chat page, an API and an MCP endpoint.

## What you can build

| | |
|---|---|
| 🧠 **Any model** | Local models through llama.cpp with Vulkan, Claude, Gemini, OpenAI, DeepSeek and OpenRouter, or any OpenAI-compatible server (Ollama, LM Studio, vLLM, Azure OpenAI, Mistral, Groq or your own gateway). |
| 🛠️ **Built-in tools** | Web research, web pages, news, papers, weather, currency, calculator, Python and JavaScript, shell, files, SQL databases (PostgreSQL, MySQL, SQL Server, SQLite), HTTP APIs and MCP servers. |
| 🔑 **Your accounts** | Google Drive and Gmail, OneDrive, SharePoint and Outlook, Notion, Jira and Confluence, and GitHub: sign in once, and agents search and read them. Drafts, issues and comments wait for the agent's Approvals setting. |
| 📎 **Rich input** | Text, images, PDF files (scans read with OCR on your computer), CSV, Excel, Word, PowerPoint and HTML files, and voice messages transcribed by Whisper on your computer or by OpenAI. You choose what each agent accepts. |
| 🌐 **Your language** | Studio and the chat pages it publishes in English or 简体中文, or following the browser. Adding a language is one JSON file. |
| 🖼️ **Rich output** | Answers with tables and charts, downloadable files such as Excel reports, images from Z-Image Turbo on your GPU, OpenAI or Gemini, and answers read aloud with the device's voice or OpenAI speech. |
| 👥 **Teams of agents** | Run agents in parallel, route by topic with decisions, let a lead agent hand work to specialists, and fold a team into one block. |
| 📚 **Knowledge** | Attach documents, folders and websites that stay in sync. Search them by keywords, or by meaning across wording and languages. Answers cite the passages and pages they used. |
| ✅ **Quality** | Test cases with exact or AI-judged checks, call and cost limits, run traces, and human approval steps. |
| 🚀 **Deploy** | This computer (with a link for your network), a server package, schedules, webhooks and MCP. Email, Slack and webhook actions send results on. |

<img src="docs/images/canvas.png" alt="The canvas: a chat input, an assistant agent and a chat output, with a plus on each connection to insert a step, and tools the agent can use" width="100%">

## Quick start

**Packages.** Each package includes the Node.js runtime it needs; `npm run package` builds them all into `dist/`.

| System | Package | Start |
|---|---|---|
| Windows x64 | `Sentinel-Studio-Windows-x64.zip` | Extract it and double-click **Start Sentinel Studio.cmd** |
| macOS (Apple silicon or Intel) | `Sentinel-Studio-macOS-arm64.tar.gz` or `-x64` | Unpack it, right-click **Start Sentinel Studio.command** and choose **Open** (the package is not signed) |
| Linux x64 or arm64 | `Sentinel-Studio-Linux-x64.tar.gz` or `-arm64` | `tar -xzf` it and run `./start-sentinel-studio.sh` |

Local models run on Windows x64 and Linux (Vulkan, or the processor) and on Macs with Apple silicon (Metal). Remembered keys are encrypted with Windows data protection, the macOS Keychain or the Linux keyring.

**Docker.** `docker build -t sentinel-studio .` then `docker run -p 127.0.0.1:4180:4180 -v studio-data:/data sentinel-studio`, and open the link with `?access=…` from the container log. Keep the `127.0.0.1:` prefix: the container is for one person's computer.

**From source.** With [Node.js 24](https://nodejs.org) installed:

```bash
git clone https://github.com/sentinel-intelligence-labs/sentinel-studio.git
cd sentinel-studio
node server.js
```

Then open [http://127.0.0.1:4180](http://127.0.0.1:4180). There is nothing to build and no dependencies to install.

**Your first agent in a minute.** Choose **Explore templates → Data analyst**, set up a local model when Studio offers it, and press **Send**. Or choose **General assistant** and give it any task, such as *“Download last month’s closing prices for Apple and Microsoft, work out their correlation and make an Excel file with a chart.”*

## Templates

<img src="docs/images/templates.png" alt="The template gallery with ready-to-use agents and your own saved templates" width="420" align="right">

Start from an agent that already works:

- **General assistant**, after the design of smolagents
- **Deep research**, after GPT Researcher
- **Wiki article**, after Stanford STORM
- **Data analyst**, after PandasAI
- Everyday agents for email replies, meeting notes, invoices, contracts, travel expenses and more

Save any project as a template, share the file, and import templates from others. Built-in templates are plain JSON files in [web/templates](web/templates). [Add yours](web/templates/README.md) with a pull request.

<br clear="right">

## Bring what you have

- Import workflows from **Flowise** and **OpenAI Agent Builder**.
- Import **SKILL.md** skills, or point agents at a GitHub folder of skills to load what fits the task.
- Connect any **MCP** server or HTTP API, and keep its secrets out of your projects.
- Edit a whole project as **YAML** in the Code view.

## Learn more

[Studio guide](docs/Studio-guide.md) · [Deep research desk](docs/Studio-guide.md#deep-research-desk) · [Business workflows](docs/Studio-guide.md#business-workflows) · [Tool plugins](docs/Studio-guide.md#tool-plugins) · [Local models](docs/Studio-guide.md#run-a-model-on-this-computer) · [Deploy on a server](docs/Studio-guide.md#deploy-on-a-server-you-control) · [Developer guide](docs/Developer-guide.md)

## Contributing

Issues and pull requests are welcome. Templates are the easiest place to start: see [web/templates/README.md](web/templates/README.md). Run `npm test` before you open a pull request.

## License

Sentinel Studio is open source under the [Apache License 2.0](LICENSE). The team edition and the Team and Enterprise safety features are Sentinel Studio Pro, a separate paid add-on under a commercial license. [Editions](docs/Editions.md) explains what is free and what is paid.
