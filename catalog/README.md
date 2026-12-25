# Catalog

Templates, tools and skills for Sentinel Studio. Studio reads this folder from GitHub, so anything merged here shows up in every Studio without a new release:

- Everything appears in the **Library** (**File → Library…**). Templates also appear under **Explore templates → More templates**, tools and skills in the Tools and Skills dialogs.

Before installing a tool or skill, Studio shows what it can do, read from the file itself. Studio keeps the last copy it read, and the download includes a copy too, so the Library also works offline.

## Add yours

Add **one file** and open a pull request. Nothing else to edit.

| Kind | Folder | File |
|---|---|---|
| Template | [templates/](templates) | `my-template.json` |
| Tool or tool pack | [tools/](tools) | `my-tools.json` |
| Skill | [skills/](skills) | `my-skill.md` |

No git needed: open the folder on GitHub, choose **Add file → Create new file** (or **Upload files**), and choose **Propose changes**. GitHub opens the pull request for you.

A check runs on the pull request: the file must open in Studio, use LF line endings, and contain no API keys or personal data. Once merged, `index.json` is rebuilt automatically and the item is live.

File names use lower-case letters, numbers and `-`.

## Template format

Build and test the agent in Studio, then use **Explore templates → Save this project as a template**; the saved file in the Studio data folder's `templates` folder is ready to share. Or write one:

```json
{
  "studioTemplate": 1,
  "name": "Customer email reply",
  "category": "Customer service",
  "icon": "MessageSquareReply",
  "description": "Paste a customer’s email and get a reply that follows your policies.",
  "author": "Your name",
  "translations": { "zh": { "name": "客户邮件回复", "description": "粘贴客户邮件，得到符合你政策的回复。", "category": "客户服务" } },
  "agent": { "instructions": "…", "tools": ["Web research"], "sample": "…" }
}
```

`studioTemplate` (always `1`) and `name` are required. Give either `agent` (one agent with a chat input and output) or `project` (a whole workflow, as **File → Export…** saves it).

| `agent` field | Meaning |
|---|---|
| `instructions` | What the agent does. Required. |
| `tools` | Built-in tool names, such as `["Web research", "Calculator"]`. |
| `notes` | `{ "name": "…", "value": "…" }`: sample notes the user replaces. |
| `fields` | Structured output, one `name (text|list|number|yes/no): description` per line. |
| `sample` | The example message in the Test panel. |
| `tests` | `{ "input": "…", "match": "Contains", "expected": "…" }`. `match`: `Contains`, `Excludes`, `Equals`, `In order` or `Valid JSON`. |

Optional: `category`, `description`, `icon` (a name from `web/vendor/icons.js`), `author`, `translations` (name, description and category per language code, shown in that language), and the agent settings `hideEvidence`, `requireEvidence`, `calls`.

## Tools and skills

- **Tool files** follow the tool file format in the [Studio guide](../docs/Studio-guide.md#the-tool-file-format). A pack is `{"sentinelToolPack": 1, "name": "…", "description": "…", "author": "…", "tools": [ … ]}`. Code tools run in Studio's sandbox, without internet or access to files.
- **Skills** are SKILL.md files: front matter with `name` and `description`, then the instructions.

## Your own catalog

Any `https://` address that serves a file like [index.json](index.json) works as a catalog, for example a team's own. Set it under **Catalog address** in the catalog window; build its index with `node scripts/catalog.cjs`. Items from other catalogs are shown as **Community**.

Each entry is pinned to its file's SHA-256 hash. If a file changes after it was listed, Studio refuses to install it.
