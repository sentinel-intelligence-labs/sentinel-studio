<div align="center">

# Sentinel Studio

**Build AI agents that do real work, on a visual canvas, on your own computer.**

[![Latest release](https://img.shields.io/github/v/release/sentinel-intelligence-labs/sentinel-studio?color=3265fa)](https://github.com/sentinel-intelligence-labs/sentinel-studio/releases/latest)
[![License: Apache 2.0](https://img.shields.io/badge/license-Apache%202.0-3265fa)](LICENSE)
[![Node.js 24](https://img.shields.io/badge/node-24-3c873a)](https://nodejs.org)
[![GitHub stars](https://img.shields.io/github/stars/sentinel-intelligence-labs/sentinel-studio?style=flat&color=f5b400)](https://github.com/sentinel-intelligence-labs/sentinel-studio/stargazers)

[Download](#get-started) · [Guide](docs/Studio-guide.md) · [Templates](catalog/README.md) · [Developer guide](docs/Developer-guide.md)

<img src="docs/images/hero.png" alt="A data analyst agent on the canvas answers a question about a sales spreadsheet with a table and a chart it made with Python" width="100%">

<sub>A real run: the Data analyst template reads a sales CSV, runs pandas code in a sandbox and answers with a chart. 48 seconds on a 12 GB consumer GPU, no cloud key.</sub>

</div>

## Get started

Download the package for your computer from the [latest release](https://github.com/sentinel-intelligence-labs/sentinel-studio/releases/latest). Nothing else to install.

| System | Download | Start |
|---|---|---|
| Windows | `Sentinel-Studio-Windows-x64.zip` | Extract, double-click **Start Sentinel Studio.cmd** |
| macOS | `Sentinel-Studio-macOS-arm64.tar.gz` (Apple silicon) or `-x64` (Intel) | Unpack, right-click **Start Sentinel Studio.command** → **Open** |
| Linux | `Sentinel-Studio-Linux-x64.tar.gz` or `-arm64` | `tar -xzf`, then `./start-sentinel-studio.sh` |

Then choose **Explore templates → Data analyst** and press **Send**. Studio offers to set up a local model, or add a key for Claude, Gemini, OpenAI, DeepSeek or OpenRouter.

Studio updates itself. Every release is signed, and Studio checks the signature before it installs.

<details>
<summary>Run from source or Docker</summary>

With [Node.js 24](https://nodejs.org): `git clone` this repository, run `node server.js` and open http://127.0.0.1:4180. No build step, no dependencies.

Docker: `docker build -t sentinel-studio .`, then `docker run -p 127.0.0.1:4180:4180 -v studio-data:/data sentinel-studio` and open the `?access=…` link from the log.

</details>

## How it works

<img src="docs/images/walkthrough.gif" alt="Animated walkthrough: pick the Data analyst template, add sales data, a Python tool and an email action, test it and confirm the email, publish it with a dark chat page, then use the live chat page, where the email again waits for approval" width="100%">

<sub>Pick a template, add data and tools, test it, publish it and use it. The email waits for approval in the test and on the live chat page.</sub>

## Features

- **Any model.** Local models on your GPU (Gemma, Qwen and more, one click), Claude, Gemini, OpenAI, DeepSeek, OpenRouter, or any OpenAI-compatible server.
- **Agents that finish the job.** They plan, search the web, write and run Python, use a browser, and can see the screen and use the mouse and keyboard. Big tasks split across specialist agents.
- **Rich input and output.** PDFs, spreadsheets, Word, images, voice and video in. Tables, charts, Excel files, images, video and speech out. Talk to an agent live by voice.
- **Your tools and accounts.** Files, shell, SQL, HTTP APIs, MCP servers, Google, Microsoft 365, Notion, Jira and GitHub.
- **You stay in control.** Per agent: **Ask for approval**, **Approve for me** or **Full access**. Add test cases, budgets and human approval steps. When a step fails, the agent says what was not done.
- **What you test is what you ship.** Tests and deployments use the same settings and tools.
- **Deploy anywhere.** On this computer with a private link for your phone, or as a server package with a chat page, API and MCP endpoint. Studio can run in the background and start when you sign in. Start agents on a schedule, from a webhook, a new file or a new email, or chat with them in Telegram, Slack, WhatsApp or Teams.
- **English and 简体中文, light and dark.** Adding a language is one JSON file. Appearance follows your device.

## Templates

Start from an agent that already works: **General assistant**, **Deep research**, **Wiki article**, **Data analyst**, plus everyday agents for email, meeting notes, invoices and contracts. Each of the first four is modelled on a well-known open-source project and [benchmarked against it](benchmarks/templates/README.md).

Find more in the **Library** (**File → Library…**): templates, tools and skills from the [catalog](catalog/README.md), next to your own. To share a template, tool or skill, add one file there in a pull request: once merged, it appears in every Studio without an update. Studio shows what each item can do before it installs. You can also import from Flowise, OpenAI Agent Builder or SKILL.md files.

## Contributing

Issues and pull requests are welcome. Templates are the easiest place to start. Run `npm test` before you open a pull request.

## License

Open source under the [Apache License 2.0](LICENSE). Team features are a separate paid add-on; see [Editions](docs/Editions.md).
