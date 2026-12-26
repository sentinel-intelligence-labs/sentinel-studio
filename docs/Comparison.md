# How Sentinel Studio compares

Sentinel Studio next to four well-known visual builders: **Dify**, **Langflow**, **Flowise** and **n8n**. The comparison covers features only, with no speed or quality runs. It is written by the Studio team, so we have tried to be strict with ourselves. Where another tool is stronger, we say so.

Checked on 25 December 2026 against each project's GitHub repository, licence and release notes:

| | Version checked | Released |
|---|---|---|
| Sentinel Studio | 1.3.0 | December 2026 |
| Dify | 1.21.0 | 11 December 2026 |
| Langflow | 1.14.1 | 15 December 2026 |
| Flowise | 3.1.4 (final) | 29 July 2026 |
| n8n | 3.7.6 | 24 December 2026 |

> **Flowise has stopped.** Its team announced a wind-down on 29 July 2026 and archived the repository on 13 August 2026. Core-team support ended on 31 August 2026. The Apache 2.0 code can still be forked. Studio can import Flowise flows (see [Move from Flowise](Studio-guide.md#move-from-flowise-or-openai-agent-builder)).

If you find a mistake, please open an issue with a link to the source.

## At a glance

✅ built in · ◐ partly, or through an add-on · — not built in · ? not confirmed in the sources we read

| | Studio | Dify | Langflow | Flowise | n8n |
|---|---|---|---|---|---|
| **Licence** | Apache 2.0 | Apache 2.0 with extra conditions¹ | MIT | Apache 2.0, plus a commercial enterprise folder | Sustainable Use License² |
| **Install** | Download and run, nothing else needed | Docker Compose, at least 2 CPUs and 4 GB RAM | Desktop app (Windows, macOS), or Python with uv, or Docker | npm or Docker | Docker or npm |
| **Hosted cloud** | — | ✅ | ? | ? | ✅ |
| **Visual builder** | ✅ | ✅ | ✅ | ✅ | ✅ |
| **Cloud model providers** | ✅ | ✅ | ✅ | ✅ | ✅ |
| **Local models** | ✅ downloads and runs them on your GPU | ◐ connects to a model server you run | ◐ connects to a model server you run | ◐ connects to a model server you run | ◐ connects to a model server you run |
| **Multi-agent** | ✅ | ✅ | ✅ | ✅ | ✅ |
| **Agent runs code** | ✅ Python sandbox, no network | ✅ sandbox | ✅ custom Python components | ◐ | ✅ JavaScript, Python |
| **Agent uses a browser** | ✅ | ? | ◐ via MCP or components | ? | ◐ via MCP or community nodes |
| **Agent uses the desktop (screen, mouse)** | ✅ | — | — | — | — |
| **Document search (RAG)** | ◐ built in, keyword and meaning search, reranker, synced folders and sites | ✅ full pipeline, chunking, retrieval testing | ✅ many vector stores | ✅ many vector stores | ✅ vector store nodes |
| **MCP client** | ✅ | ✅ | ✅ | ✅ | ✅ |
| **Publish as an MCP server** | ✅ | ✅ | ✅ | ✅ | ✅ |
| **Ready-made integrations** | ◐ Google, Microsoft 365, Notion, Jira, Confluence, GitHub, SQL, HTTP and OpenAPI | ✅ plugin marketplace | ✅ large component library | ✅ | ✅ 1,500+ |
| **Human approval** | ✅ per-agent approval mode, approval steps, confirm before sending | ✅ also by Slack, Teams, email and more | ? | ✅ Human Input node | ✅ |
| **Tests and evaluations** | ✅ test cases, AI judge, CI command, pre-publish checklist | ? | ✅ datasets and flow evaluations | ? | ✅ evaluations |
| **Tracing** | ✅ run trace, OpenTelemetry, metrics | ✅ run logs, Langfuse, Opik, Phoenix, OpenTelemetry | ✅ LangSmith, Langfuse and others | ✅ | ✅ execution history |
| **Chat page or embed** | ✅ chat page, private phone link | ✅ web app, embed | ◐ | ✅ embed widget | ✅ |
| **API** | ✅ | ✅ | ✅ | ✅ | ✅ |
| **Schedules and webhooks** | ✅ also new-file and new-email triggers | ✅ | ◐ | ? | ✅ |
| **Chat apps** | ✅ Telegram, Slack, WhatsApp, Teams | ? | ? | ? | ✅ as integrations |
| **Teams, roles, SSO** | ◐ paid add-on; the open-source edition is for one person | ◐ workspaces; SSO and roles in Enterprise | ◐ users and scoped API keys | ◐ SSO in Enterprise | ◐ roles; SSO in Enterprise |
| **Interface languages** | English, 简体中文 | 25 | ? | ? | ? |

¹ Dify: no multi-tenant service without written permission, and you may not remove or change the Dify logo or copyright in the console.
² n8n: fair-code. Free for internal business, personal and non-commercial use. Files marked `.ee` need an n8n Enterprise licence. Not an OSI open-source licence.

## Where the others are stronger

- **Integrations.** n8n lists over 1,500 integrations and 9,000 workflow templates. Dify has a plugin marketplace. Studio relies on MCP servers, HTTP and OpenAPI tools and a short list of account connectors, so it often takes more setup to reach a service.
- **Document search.** Dify has the most complete knowledge pipeline: chunking options, indexing choices and retrieval testing. Langflow and Flowise connect to many vector databases. Studio's search is built in and runs locally, but it does not use external vector databases.
- **Teams and hosting.** Dify and n8n offer hosted clouds and team features such as workspaces and roles. The open-source Studio is for one person; team features are a paid add-on.
- **Customisation in code.** Langflow lets you edit any component in Python. n8n mixes visual steps with JavaScript, Python and npm packages.
- **Maturity and community.** All four have been around longer and have much larger communities, more tutorials and more people who know them. Dify alone has over 160,000 GitHub stars.
- **Interface languages.** Dify's interface comes in 25 languages. Studio has two.

## Where Studio is different

- **Nothing to install.** One download includes everything: no Docker, Python or database. It updates itself and checks each release's signature first.
- **Local models included.** Studio picks a model that fits your graphics card, downloads it and runs it. The others connect to a model server you set up yourself.
- **Agents that act on the computer.** Built in: a browser, a Python sandbox with no network access, shell commands, and screen, mouse and keyboard control. Each is off or asks first until you allow it.
- **One approval setting per agent.** **Ask for approval**, **Approve for me** or **Full access** applies the same way in tests, on the chat page and in chat apps. Runs with nobody to ask are refused risky actions.
- **What you test is what you ship.** Tests and deployments use the same settings and tools. Publishing checks for test cases, passing tests, a cap on model calls and any action that sends without review.
- **Open source with no conditions.** Plain Apache 2.0, with no limits on hosting or branding.

## What we did not compare

- Speed, answer quality and cost. These depend on the model and the task. For task results, see the [template benchmarks](../benchmarks/templates/README.md), which compare Studio's templates with the open-source projects they are modelled on.
- Voice and multimodal features, admin and compliance features, and paid plans.
- Rows marked **?** mean we could not confirm the feature in the sources we read, not that it is missing.

## Sources

- Dify: [repository](https://github.com/langgenius/dify), [licence](https://github.com/langgenius/dify/blob/main/LICENSE), [releases](https://github.com/langgenius/dify/releases)
- Langflow: [repository](https://github.com/langflow-ai/langflow), [releases](https://github.com/langflow-ai/langflow/releases), [docs](https://docs.langflow.org/)
- Flowise: [repository](https://github.com/FlowiseAI/Flowise), [licence](https://github.com/FlowiseAI/Flowise/blob/main/LICENSE.md), [Future of Flowise](https://github.com/FlowiseAI/Flowise/discussions/6727)
- n8n: [repository](https://github.com/n8n-io/n8n), [licence](https://github.com/n8n-io/n8n/blob/master/LICENSE.md), [enterprise licence](https://github.com/n8n-io/n8n/blob/master/LICENSE_EE.md), [AI docs](https://docs.n8n.io/advanced-ai/)
- Sentinel Studio: [README](../README.md), [user guide](Studio-guide.md)
