# Agent templates

Each template is one JSON file in this folder, listed in [index.json](index.json). Studio shows them under **Explore templates → More examples**.

## Add a template

1. Build and test the agent in Studio.
2. In **Explore templates**, choose **Save this project as a template**. It shows under **My templates**.
3. To share it, send the file; others use **Import template…**.
4. To ship it with Studio, copy the file here, add it to `index.json`, run `npm test` and open a pull request.

## Format

```json
{
  "studioTemplate": 1,
  "name": "Customer email reply",
  "category": "Customer service",
  "icon": "MessageSquareReply",
  "description": "Paste a customer’s email and get a reply that follows your policies.",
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

Optional: `category`, `description`, `icon` (a name from `web/vendor/icons.js`), `author`, and the agent settings `hideEvidence`, `requireEvidence`, `calls`. Templates never contain API keys.
