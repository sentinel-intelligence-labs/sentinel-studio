<div align="center">

<h1><img src="web/icons/studio.png" alt="" width="56" align="absmiddle"> Sentinel Studio</h1>

**搭建一个 AI 智能体，证明它有效，再让其他人使用。全部在您自己的电脑上完成。**

画出工作流，用测试用例检验它，决定哪些操作需要您批准，然后原样发布您测试过的版本。

[![Latest release](https://img.shields.io/github/v/release/sentinel-intelligence-labs/sentinel-studio?color=3265fa)](https://github.com/sentinel-intelligence-labs/sentinel-studio/releases/latest)
[![License: Apache 2.0](https://img.shields.io/badge/license-Apache%202.0-3265fa)](LICENSE)
[![Node.js 24](https://img.shields.io/badge/node-24-3c873a)](https://nodejs.org)
[![GitHub stars](https://img.shields.io/github/stars/sentinel-intelligence-labs/sentinel-studio?style=flat&color=f5b400)](https://github.com/sentinel-intelligence-labs/sentinel-studio/stargazers)

[English](README.md) · 简体中文

[下载](#开始使用) · [指南](docs/Studio-guide.zh-CN.md) · [获得更好的结果](docs/Studio-guide.zh-CN.md#获得更好的结果) · [模板和工具](catalog/README.md)

<img src="docs/images/walkthrough.gif" alt="动画演示：选择数据分析师模板，添加邮件动作，测试并确认邮件，发布深色对话页面，然后在对话页面中使用，邮件再次等待批准" width="100%">

<sub>选择模板，添加步骤，测试，发布，然后使用。邮件在测试和正式对话页面中都会等待批准。</sub>

</div>

## 开始使用

从[最新版本](https://github.com/sentinel-intelligence-labs/sentinel-studio/releases/latest)下载适合您电脑的安装包。无需安装其他任何东西。

| 系统 | 下载 | 启动 |
|---|---|---|
| Windows | `Sentinel-Studio-Windows-x64.zip` | 解压，双击 **Start Sentinel Studio.cmd** |
| macOS | `Sentinel-Studio-macOS-arm64.tar.gz`（Apple 芯片）或 `-x64`（Intel） | 解压，双击 **Start Sentinel Studio.command**，然后[允许一次](#mac-first-start) |
| Linux | `Sentinel-Studio-Linux-x64.tar.gz` 或 `-arm64` | `tar -xzf`，然后运行 `./start-sentinel-studio.sh` |

<a id="mac-first-start"></a>**在 Mac 上首次启动：** 安装包尚未经过 Apple 签名，所以 macOS 第一次会阻止它。请在提示中选择**完成**，不要选择**移到废纸篓**，然后打开**系统设置 → 隐私与安全性**，向下滚动并选择**仍要打开**（[Apple 的步骤](https://support.apple.com/zh-cn/guide/mac-help/mh40616)）。这个按钮在您尝试打开文件后约一小时内有效。

<details>
<summary>从源代码或 Docker 运行</summary>

使用 [Node.js 24](https://nodejs.org)：用 `git clone` 克隆本仓库，运行 `node server.js`，然后打开 http://127.0.0.1:4180。无需构建，没有依赖项。

Docker：先运行 `docker build -t sentinel-studio .`，再运行 `docker run -p 127.0.0.1:4180:4180 -v studio-data:/data sentinel-studio`，然后打开 `docker logs` 中的链接。该链接只能使用一次，仅限一个浏览器；要在多个浏览器中使用，请自行设置 `STUDIO_ACCESS_TOKEN`（至少 24 个字符）。

</details>

## 使用

1. 选择**模板 → 数据分析师**，点击**发送**。Studio 会帮您设置本地模型，或添加 Claude、Gemini、OpenAI、DeepSeek 或 OpenRouter 的密钥。
2. 改成您自己的：修改说明，添加您的文档和工具。
3. 打开**测试和部署 → 测试用例**，运行测试。
4. 选择**部署**，在这台电脑或您自己的服务器上发布对话页面。

也可以选择**描述任务**，让 Studio 建议步骤。[指南](docs/Studio-guide.zh-CN.md)讲解每一步，以及如何[获得更好的结果](docs/Studio-guide.zh-CN.md#获得更好的结果)。

## 您可以做什么

- **使用任何模型：** 在自己的显卡上运行本地模型，或用自己的密钥连接云端模型。
- **让智能体把事情做完：** 它们会搜索网页、编写并运行代码、使用浏览器，并生成 Excel 文件、图表和报告。
- **连接您的工作：** 文档、数据库、Google、Microsoft 365、Notion、Jira、GitHub 和 MCP 服务器。
- **保持掌控：** 决定智能体可以做什么，以及哪些事必须先问您。
- **让它自动启动：** 按时间表，或在文件、邮件到达时。
- **随处对话：** 对话页面、手机、Telegram、Slack、WhatsApp、Teams 或 API。
- **支持 English 和简体中文。**

## 参与贡献

欢迎提交问题和拉取请求。最简单的方式是[贡献一个模板、工具或技能](catalog/README.md)：只需一个文件，合并后就会出现在每个 Studio 中。要修改 Studio 本身，请参阅[开发者指南](docs/Developer-guide.md)（英文）。

## 许可证

以 [Apache License 2.0](LICENSE) 开源。
