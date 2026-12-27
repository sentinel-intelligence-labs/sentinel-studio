# How Sentinel Studio compares

Sentinel Studio next to four well-known visual builders (**Dify**, **Langflow**, **Flowise** and **n8n**) and three desktop agent apps (**AnythingLLM**, **Goose** and **n8n Nod**). The comparison covers features only, with no speed or quality runs. It is written by the Studio team, so we have tried to be strict with ourselves. Where another tool is stronger, we say so.

The builders were checked on 25 December 2026 and the desktop apps on 27 December 2026, against each project's GitHub repository, licence, release notes and documentation:

| | Version checked | Released |
|---|---|---|
| Sentinel Studio | 1.5.0 | December 2026 |
| Dify | 1.21.0 | 11 December 2026 |
| Langflow | 1.14.1 | 15 December 2026 |
| Flowise | 3.1.4 (final) | 29 July 2026 |
| n8n | 3.7.6 | 24 December 2026 |
| AnythingLLM | 1.21.0 | 11 December 2026 |
| Goose | 1.64.0 | 17 December 2026 |
| n8n Nod | 0.11.4, a research preview | 24 December 2026 |

> **Flowise has stopped.** Its team announced a wind-down on 29 July 2026 and archived the repository on 13 August 2026. Core-team support ended on 31 August 2026. The Apache 2.0 code can still be forked. Studio can import Flowise flows (see [Move from Flowise](Studio-guide.md#move-from-flowise-or-openai-agent-builder)).

If you find a mistake, please open an issue with a link to the source.

## Which one to choose

- **Studio:** you want to build an agent, test it and give it to other people from your own computer, with approval where it matters.
- **n8n:** you mostly connect business apps to each other.
- **Dify:** answering from a large set of documents is the main job, or a team builds together.
- **AnythingLLM:** you want a private chat with your documents and models.
- **Goose** or **n8n Nod:** you want an assistant for your own work, not an agent to hand to others.

## Visual builders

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

## Desktop agent apps

These also install like a normal app and work on your own computer. The same signs apply.

| | Studio | AnythingLLM | Goose | n8n Nod |
|---|---|---|---|---|
| **Licence** | Apache 2.0 | MIT | Apache 2.0 | Apache 2.0 |
| **Install** | Download and run (Windows, macOS, Linux) | Desktop app, or Docker | Desktop app or command line | Desktop app; Windows 11 needs WSL 2 |
| **Local models** | ✅ downloads and runs them | ✅ downloads and runs them | ✅ downloads and runs them | ◐ connects to a model server you run |
| **Visual builder** | ✅ | ✅ agent flows | ? | ? |
| **Multi-agent** | ✅ | ? | ✅ subagents | ✅ |
| **Agent runs code** | ✅ Python sandbox, shell | ◐ custom skills | ✅ | ✅ in its own workspace |
| **Agent uses a browser** | ✅ | ✅ | ◐ through extensions | ✅ |
| **Agent uses the desktop (screen, mouse)** | ✅ | ◐ experimental | ◐ through an extension | ✅ off by default |
| **Document search (RAG)** | ◐ built in, no external vector databases | ✅ | ◐ | ◐ |
| **MCP client** | ✅ | ✅ | ✅ 70+ extensions | ✅ |
| **Publish as an MCP server** | ✅ | ? | ? | ? |
| **Approval for each action** | ✅ | ? | ✅ permission modes | ✅ |
| **Tests for your own agents** | ✅ test cases, AI judge, CI command | ? | ? | ? |
| **Chat page for other people** | ✅ | ◐ embedded chat, Docker version | ? | ◐ |
| **API** | ✅ | ✅ | ◐ Agent Client Protocol | ? |
| **Schedules** | ✅ also webhooks, new files and new emails | ✅ | ◐ | ✅ |
| **Chat apps** | ✅ Telegram, Slack, WhatsApp, Teams | ◐ Telegram | ? | ◐ Telegram, WhatsApp |
| **Teams and roles** | ◐ paid add-on | ✅ Docker version | ? | ? |

## Where the others are stronger

- **Integrations.** n8n lists over 1,500 integrations and 9,000 workflow templates. Dify has a plugin marketplace. Studio relies on MCP servers, HTTP and OpenAPI tools and a short list of account connectors, so it often takes more setup to reach a service.
- **Document search.** Dify has the most complete knowledge pipeline: chunking options, indexing choices and retrieval testing. Langflow and Flowise connect to many vector databases. Studio's search is built in and runs locally, but it does not use external vector databases.
- **Teams and hosting.** Dify and n8n offer hosted clouds and team features such as workspaces and roles. AnythingLLM's Docker version has users and roles for free. The open-source Studio is for one person; team features are a paid add-on.
- **Customisation in code.** Langflow lets you edit any component in Python. n8n mixes visual steps with JavaScript, Python and npm packages.
- **Maturity and community.** The four builders, AnythingLLM and Goose have been around longer and have much larger communities, more tutorials and more people who know them. Dify has over 160,000 GitHub stars, AnythingLLM about 70,000 and Goose about 58,000.
- **Interface languages.** Dify's interface comes in 25 languages, and AnythingLLM's in many. Studio has two.

## Where Studio is different

No single point below is unique to Studio, except where we say so. What is unusual is having them together.

- **Build, test and publish in one app.** Draw the workflow, run test cases with an AI judge, then publish it as a chat page, API or MCP server. Langflow and n8n also have evaluations. We found none for your own agents in the three desktop apps.
- **A full builder that needs no server.** One download includes everything: no Docker, Python or database. It updates itself and checks each release's signature first. Langflow and the desktop apps install easily too.
- **Local models included.** Studio picks a model that fits your graphics card, downloads it and runs it. AnythingLLM and Goose also run models themselves; the four builders and Nod connect to a model server you set up.
- **Agents that act on the computer.** Built in: a browser, a Python sandbox with no network access, shell commands, and screen, mouse and keyboard control. None of the four builders controls the desktop; the desktop apps do to different degrees.
- **One approval setting per agent.** **Ask for approval**, **Approve for me** or **Full access** applies the same way in tests, on the chat page and in chat apps. Runs with nobody to ask are refused risky actions.
- **What you test is what you publish.** Tests and deployments use the same settings and tools. Publishing checks for test cases, passing tests, a cap on model calls and any action that sends without review.
- **Open source with no added conditions.** Plain Apache 2.0, with no limits on hosting or branding. Langflow, AnythingLLM, Goose and Nod are as open; Dify and n8n add conditions.

## What we did not compare

- Speed, answer quality and cost. These depend on the model and the task. For task results, see the [template benchmarks](../benchmarks/templates/README.md), which compare Studio's templates with the open-source projects they are modelled on.
- Voice and multimodal features, admin and compliance features, and paid plans.
- Rows marked **?** mean we could not confirm the feature in the sources we read, not that it is missing.

## Sources

- Dify: [repository](https://github.com/langgenius/dify), [licence](https://github.com/langgenius/dify/blob/main/LICENSE), [releases](https://github.com/langgenius/dify/releases)
- Langflow: [repository](https://github.com/langflow-ai/langflow), [releases](https://github.com/langflow-ai/langflow/releases), [docs](https://docs.langflow.org/)
- Flowise: [repository](https://github.com/FlowiseAI/Flowise), [licence](https://github.com/FlowiseAI/Flowise/blob/main/LICENSE.md), [Future of Flowise](https://github.com/FlowiseAI/Flowise/discussions/6727)
- n8n: [repository](https://github.com/n8n-io/n8n), [licence](https://github.com/n8n-io/n8n/blob/master/LICENSE.md), [enterprise licence](https://github.com/n8n-io/n8n/blob/master/LICENSE_EE.md), [AI docs](https://docs.n8n.io/advanced-ai/)
- AnythingLLM: [repository](https://github.com/Mintplex-Labs/anything-llm), [local models](https://docs.anythingllm.com/setup/llm-configuration/local/built-in), [agent flows](https://docs.anythingllm.com/agent-flows/overview), [computer use](https://docs.anythingllm.com/beta-preview/active-features/computer-use), [MCP](https://docs.anythingllm.com/mcp-compatibility/overview), [chat widgets](https://docs.anythingllm.com/features/chat-widgets), [API](https://docs.anythingllm.com/features/api), [scheduled jobs](https://docs.anythingllm.com/scheduled-jobs/overview), [Telegram](https://docs.anythingllm.com/channels/telegram), [security and access](https://docs.anythingllm.com/features/security-and-access)
- Goose: [repository](https://github.com/aaif-goose/goose), [installation](https://goose-docs.ai/docs/getting-started/installation)
- n8n Nod: [repository](https://github.com/n8n-io/nod), [local models](https://nod.n8n.io/docs/connect/local-models/), [approvals](https://nod.n8n.io/docs/trust/approvals/), [schedules](https://nod.n8n.io/docs/use/schedules/), [channels](https://nod.n8n.io/docs/use/channels/)
- Sentinel Studio: [README](../README.md), [user guide](Studio-guide.md)
