<div align="center">

<h1><img src="web/icons/studio.png" alt="" width="56" align="absmiddle"> Sentinel Studio</h1>

**Build an AI agent, prove it works, then let other people use it. All on your own computer.**

Draw the workflow, run test cases against it, choose what needs your approval, and publish exactly what you tested.

[![Latest release](https://img.shields.io/github/v/release/sentinel-intelligence-labs/sentinel-studio?color=3265fa)](https://github.com/sentinel-intelligence-labs/sentinel-studio/releases/latest)
[![License: Apache 2.0](https://img.shields.io/badge/license-Apache%202.0-3265fa)](LICENSE)
[![Node.js 24](https://img.shields.io/badge/node-24-3c873a)](https://nodejs.org)
[![GitHub stars](https://img.shields.io/github/stars/sentinel-intelligence-labs/sentinel-studio?style=flat&color=f5b400)](https://github.com/sentinel-intelligence-labs/sentinel-studio/stargazers)

English · [简体中文](README.zh-CN.md)

[Download](#get-started) · [Guide](docs/Studio-guide.md) · [Better results](docs/Studio-guide.md#get-better-results) · [Templates and tools](catalog/README.md)

<img src="docs/images/walkthrough.gif" alt="Animated walkthrough: pick the Data analyst template, add an email action, test it and confirm the email, publish it with a dark chat page, then use the live chat page, where the email again waits for approval" width="100%">

<sub>Pick a template, add a step, test it, publish it and use it. The email waits for approval in the test and on the live chat page.</sub>

</div>

## Get started

Download the package for your computer from the [latest release](https://github.com/sentinel-intelligence-labs/sentinel-studio/releases/latest). Nothing else to install.

| System | Download | Start |
|---|---|---|
| Windows | `Sentinel-Studio-Windows-x64.zip` | Extract, double-click **Start Sentinel Studio.cmd** |
| macOS | `Sentinel-Studio-macOS-arm64.tar.gz` (Apple silicon) or `-x64` (Intel) | Unpack, double-click **Start Sentinel Studio.command**, then [allow it once](#first-start-on-a-mac) |
| Linux | `Sentinel-Studio-Linux-x64.tar.gz` or `-arm64` | `tar -xzf`, then `./start-sentinel-studio.sh` |

<a id="first-start-on-a-mac"></a>**First start on a Mac:** the package is not signed by Apple yet, so macOS blocks it the first time. In its message choose **Done**, not **Move to Trash**. Then open **System Settings → Privacy & Security**, scroll down and choose **Open Anyway** ([Apple's steps](https://support.apple.com/guide/mac-help/mh40616)). The button is there for about an hour after you tried to open the file.

<details>
<summary>Run from source or Docker</summary>

With [Node.js 24](https://nodejs.org): `git clone` this repository, run `node server.js` and open http://127.0.0.1:4180. No build step, no dependencies.

Docker: `docker build -t sentinel-studio .`, then `docker run -p 127.0.0.1:4180:4180 -v studio-data:/data sentinel-studio` and open the link from `docker logs`. It works once, for one browser; to use several, set your own `STUDIO_ACCESS_TOKEN` (24 characters or more).

</details>

## Use it

1. Choose **Templates → Data analyst** and press **Send**. Studio offers to set up a local model, or to add a key for Claude, Gemini, OpenAI, DeepSeek or OpenRouter.
2. Make it yours: change the instructions, and add your documents and tools.
3. Open **Test & deploy → Test cases** and run the tests.
4. Choose **Deploy** to publish a chat page: on this computer, or on your own server.

Or choose **Describe a task** and let Studio propose the steps. The [guide](docs/Studio-guide.md) covers each step, and how to [get better results](docs/Studio-guide.md#get-better-results).

## What you can do

- **Use any model:** local ones on your graphics card, or a cloud model with your own key.
- **Let agents finish the job:** they search the web, write and run code, use a browser, and make Excel files, charts and reports.
- **Connect your work:** documents, databases, Google, Microsoft 365, Notion, Jira, GitHub and MCP servers.
- **Stay in control:** choose what an agent may do, and what it must ask you first.
- **Let it start by itself:** on a schedule, or when a file or email arrives.
- **Chat anywhere:** a chat page, your phone, Telegram, Slack, WhatsApp, Teams, or an API.
- **English and 简体中文.**

## Contributing

Issues and pull requests are welcome. The easiest start is [a template, tool or skill](catalog/README.md): one file, and it appears in every Studio once merged. To change Studio itself, see the [developer guide](docs/Developer-guide.md).

## License

Open source under the [Apache License 2.0](LICENSE).
