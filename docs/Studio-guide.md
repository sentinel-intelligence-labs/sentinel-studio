# Sentinel Studio guide

English · [简体中文](Studio-guide.zh-CN.md)

**Use it:** [Start](#start) · [Your first agent](#your-first-agent) · [Models](#choose-a-model) · [Build](#build) · [Knowledge](#give-it-knowledge) · [Tools](#give-it-tools) · [Work autonomously](#let-it-work-on-its-own) · [Files, voice and images](#files-voice-images-and-video) · [Test](#test) · [Publish](#publish)

**Use it better:** [Better results](#get-better-results) · [Keep it running](#keep-studio-running) · [Your data](#your-data-and-keys) · [If something goes wrong](#if-something-goes-wrong)

## Start

Download the package for your computer from the [latest release](https://github.com/sentinel-intelligence-labs/sentinel-studio/releases/latest) and unpack the whole folder.

- **Windows:** double-click `Start Sentinel Studio.cmd`.
- **macOS:** double-click `Start Sentinel Studio.command`. The package is not signed by Apple yet, so macOS blocks it the first time. In its message choose **Done**, not **Move to Trash**. Then open **System Settings → Privacy & Security**, scroll down and choose **Open Anyway**. The button is there for about an hour after you tried to open the file.
- **Linux:** run `./start-sentinel-studio.sh`.

Studio opens in its own window, or in your browser at http://127.0.0.1:4180. A terminal window may show for a moment first. Closing Studio stops it; to let it carry on, see [Keep Studio running](#keep-studio-running).

To start it faster next time, choose **Settings → Add to Start menu** (**Applications** on a Mac, the applications menu on Linux).

## Your first agent

1. Choose **Templates → Data analyst**. It opens with sample sales data and a question.
2. Press **Send**. If no model is ready, Studio offers to set one up.
3. Ask your own question, or press the paperclip to add your own spreadsheet.
4. Choose **Test & deploy → Deploy → This computer** and publish. You get a chat page with its own link.

An empty canvas offers three ways to begin:

- **Describe a task:** say what you want, check the steps Studio proposes, and create the agent.
- **Templates:** start from an agent that already works.
- **Build manually:** place the blocks yourself.

| Template | Use it to |
|---|---|
| **General assistant** | Give it any task: it searches the web, writes and runs code, and makes files |
| **Deep research** | Get a report with sources. You check the plan first |
| **Wiki article** | Get a long article with sources, written from several points of view |
| **Data analyst** | Ask questions about spreadsheets and get exact figures and charts |

The **Library** (**File → Library…**) has more: email replies, meeting notes, invoices, contracts, translation and others, plus tools, skills and connectors. It shows what each item can do before you add it.

## Choose a model

Choose **Models** at the top.

- **On this computer.** Studio picks a model that fits your graphics card, downloads it and runs it. It is free and works offline. A card with 10 GB or more of memory works best. If the download stops, start it again and it continues where it was.
- **With a key.** Paste a key for Claude, Gemini, OpenAI, DeepSeek or OpenRouter. Studio lists the models your key can use, newest first. Tick **Remember on this computer** to keep the key for next time.
- **Your own server.** Choose **API → Custom endpoint** for Ollama, LM Studio, vLLM or any other server with an OpenAI-compatible address.

**Apply to** decides who gets the model: one agent, all agents, or new agents only.

To see costs, enter your provider's prices under **Set your price (optional)**.

For local models, **How it runs** sets the graphics card, how much text the model can read at once, and **Think before answering**, which is slower but more accurate on hard tasks. **Add your own model** takes a Hugging Face link or a .gguf file.

## Build

A workflow runs from **Chat input**, through one or more agents, to **Chat output**.

- **Add a block:** drag it from the left, or click it while an agent is selected to connect it.
- **Connect:** drag from one dot to another. Click a line to choose what it passes on, or to disconnect.
- **Change a block:** click it. Its settings open on the left and save by themselves.
- **Rename:** double-click the name.
- **Copy, delete, undo:** Ctrl+C and Ctrl+V, Delete, Ctrl+Z (⌘ on a Mac). Copies also work between projects.
- **Find a block:** press **/**.

An agent's **Instructions** say what it does and how. Under **Advanced settings**, **For every reply** holds the rules it must always follow.

**More than one agent.** Connect one output to several agents and they work at the same time. Connect them to one agent to combine their results. A supervisor hands out work to its team and can ask for more.

**Blocks that steer the workflow**

| Block | What it does |
|---|---|
| **Decision** | Sends the message down different paths, by topic or by a value |
| **Human approval** | Waits until a person approves, edits or declines |
| **Action** | Sends an email, a Slack or Teams message, or a webhook. It asks before sending unless you turn that off. Choose **Add a mailbox** once to save the address it sends from. Trying a workflow in Studio never sends anything; the published agent does |
| **Code step** | Runs a fixed calculation, Python or JavaScript |
| **Memory** | Remembers the conversation and, if you want, facts about the person |

An agent can also run once for each item of a list, and try again when it fails: **Advanced settings → Repeat and failures**.

**Edit → Improve with AI…** changes a workflow from your description. It opens a copy, so your original stays as it was. **View → Project as code** shows the workflow as text you can edit.

**Moving from another tool?** **File → Import from Flowise or Agent Builder…** brings in your flows. A note on the canvas lists what to check.

## Give it knowledge

Add a **Knowledge base** to an agent, then add documents with **Files or folder**, or a site with **Web page**. It reads PDF, Word, Excel, PowerPoint, text, web pages and scans.

- **Try a search** shows which passages the agent would get for a question. Use it first when an answer is wrong.
- **Search by meaning too** also finds passages that use other words or another language. It needs a one-time download of about 1.3 GB.
- **Sync** keeps a folder or website up to date. Published agents keep the version from the day you published, so publish again after big changes.

## Give it tools

Drag **Tools** next to an agent. Built in are web search, reading web pages, a calculator, tables, weather, currency, dates, news, Wikipedia and paper search. To add more:

| You want | Where |
|---|---|
| Google, Microsoft 365, Notion, Jira, Confluence or GitHub | **Settings → Keys & connections → Accounts** |
| PostgreSQL, MySQL, SQL Server or SQLite | **Keys & connections → Databases** |
| A service with an MCP server | **Library → Connectors**, or **Keys & connections → MCP servers** |
| Your own web service | **Tools → HTTP API**, or **From OpenAPI** to read its description file |
| Another of your projects | **Tools → Workflow** |

Then add the tools you need to the agent. Database queries only read, unless you allow changes. Email tools only write drafts.

**Try this tool** runs a tool once, so you know it works before an agent uses it.

**Skills** are written instructions the agent reads when a task needs them, such as a house style or a checklist. Write one, import a SKILL.md file, or pick one from the Library.

## Let it work on its own

Turn on **Work autonomously** and the agent plans, searches, writes and runs code, checks its work and carries on until the task is done. The chat shows every step. There is no limit on steps or time unless you set one.

**Capabilities, code and limits** decides what it may use:

- **Python**, in a sandbox without internet access.
- **Run commands** on the computer it runs on.
- **Use a web browser**, with a profile of its own, never yours.
- **Use this computer:** the screen, mouse and keyboard. Off until you turn it on, and it asks before each task unless you chose **Full access**. Move the mouse to take over.
- **Delegate subtasks** to specialists that work at the same time.

**Approvals** decides when it asks you:

| Setting | What happens |
|---|---|
| **Ask for approval** | It asks before every command and every change outside its own work folder. This is the default |
| **Approve for me** | A second check allows what you clearly asked for. Anything else comes to you |
| **Full access** | It never asks. Use it only when you trust the tools and everyone who can chat |

With **Ask for approval**, runs that nobody is watching, such as a schedule, are refused these steps. With **Approve for me**, they get only what the check allows. The check never allows commands or browser steps for emails or for people using your network link.

- **Plan first** shows you the plan before it starts.
- **Always allow** and **Never allow** take one rule per line, such as `git status`.
- **Allow for this chat** saves you from answering the same question twice.

While it works, you can write in the chat to add to the task. If a task stops early, write "continue". Steps that failed are listed as **Not done**, whatever the answer says.

## Files, voice, images and video

Select **Chat input** to choose what people may send under **Accepts**: images, PDF files, other files and audio. Select **Chat output** to choose what the agent may give back under **Returns**: files, images and videos.

- **Voice:** with audio on, people can record a message or press **Talk** for a live conversation.
- **Read answers aloud** uses the device's own voice, or OpenAI's.
- **Images** are made on this computer (about 6.7 GB to download), or with OpenAI or Gemini.
- **Videos** need an OpenAI or Gemini key.
- **Charts and tables** appear in answers by themselves.

## Test

Open **Test & deploy**.

- **Chat:** try the workflow by hand. Open the steps above an answer to see what each block received and did.
- **Test cases:** save questions with what a good answer must do, then choose **Run tests**. **Suggest cases** writes some for you.

A check can look for exact words, or **AI judge** can decide whether the answer does what you describe. Run the tests again after every change: they show at once if something that worked is now broken.

**Test settings** also sets limits on model and tool calls, if you want them.

## Publish

Choose **Test & deploy → Deploy**. A checklist shows what is missing. **Customize chat page** sets the title, logo, greeting, language, and light or dark look.

- **This computer:** a chat page that works while Studio runs. Turn on **Share on your network** to use it from a phone or send the link to colleagues on the same network. Everyone with the link uses your keys. A cloud model needs its key remembered on this computer.
- **New server:** a package for a server of your own, with a chat page, an API and an MCP address. `SETUP.md` in the package explains every step.
- **Existing server:** update a server you set up before.

**Deployments** lists what you published. There you can go back to an earlier version, pause an agent, or connect it to other apps with **Use in other apps**.

**Let it start by itself.** Under **Automations**, choose **Add automation**:

- a schedule, such as every weekday at 08:00
- a new file in a folder, or a new email
- a webhook from another app
- a chat in Telegram or Slack, and on a server also WhatsApp and Teams

An agent with a **Human approval** block can't run on a schedule, from a webhook or from a trigger, because nobody is there to approve.

**People stay in control of their own chat.** Under **Tools and skills**, anyone using the chat page can switch off tools you allowed, or add written skills of their own. They can't turn on anything you left off.

## Get better results

1. **Say what a good answer looks like.** "Three bullet points, each with a figure and its source" works better than "summarise this".
2. **Use a stronger model for long tasks.** Small local models are good at short questions, extraction and rewriting. For many steps in a row, use a large one.
3. **Give one agent one job.** If the instructions keep growing, split them over two agents.
4. **Write tests early.** Five good cases tell you more than an hour of trying things by hand.
5. **Add the document instead of explaining it.** Then use **Try a search** to check that the right passage is found.
6. **Turn off what it doesn't need.** An agent that should only use your documents works better without web search.
7. **Ask for the plan first** on big tasks. Correcting a plan is quicker than correcting a report.
8. **Add a Tavily key for steady web search.** Search works without one, but free search is limited and sometimes refused.
9. **Keep what worked.** After a hard task the agent may offer a skill. Save it, and the next run starts with what it learned.
10. **Check figures and sources** before you rely on them. A source shows where a claim came from, not that it is true.

## Keep Studio running

Closing Studio's last window stops it a few seconds later. Schedules, chat apps and shared links work only while Studio runs, so if you use them, open **Settings → Keep Studio running**. There you can:

- keep it running when you close it; start Studio as usual to see it again
- start it in the background each time you sign in to the computer
- stop it completely

On a Linux computer without a screen, Studio runs in the terminal that started it.

**Updates.** Studio downloads new versions by itself, checks their signature and tells you when one is ready. **Help → Updates** restarts into it, or goes back to the version before. Your projects and keys stay.

## Your data and keys

Projects are saved on your computer. **File → My projects…** shows the folder. Downloaded models are kept there too, in `local`, so a new copy of Studio finds them.

- **Back up:** **Export projects** saves them all in one ZIP. To restore them, choose **Open file or backup…** in the same place and pick that ZIP. It never overwrites newer work.
- **Keys** you choose to remember are encrypted. They are never saved in a project or a backup.
- **Cloud models** receive the message, the instructions and the passages they need. Studio lists where data goes and asks the first time.
- **Work offline:** **Settings → Permissions → Keep this project offline** blocks every online model and service.
- **Before you share a project,** check it: it contains your instructions, documents and test cases.

## If something goes wrong

| What you see | What to do |
|---|---|
| macOS won't open Studio | Allow it once, as in [Start](#start) |
| The page stopped working | The window that started Studio was closed. Start it again |
| A local model is slow | It may not fit on the graphics card. Choose a smaller one, or lower **Context per request** |
| The agent ignores a document | Use **Try a search**. If the passage is missing, turn on **Search by meaning too** |
| It searched but found little | Free web search may be limited. Add a Tavily key under **Keys & connections** |
| A scheduled run did nothing | Studio must be running. If the agent asks for approval, it is refused when nobody is there |
| Answers changed after an edit | Run the test cases, or use **Undo** |
| An online step is blocked | Check **Settings → Permissions** |

Still stuck? Choose **Help → Report a problem**. It opens a GitHub issue with your version and system filled in; nothing is sent until you submit it. Leave out keys and personal data.

Building your own tools, running agent servers or changing Studio itself: see the [developer guide](https://github.com/sentinel-intelligence-labs/sentinel-studio/blob/main/docs/Developer-guide.md).
