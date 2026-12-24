# Agent templates

Each template is one JSON file in this folder. Studio lists the files named in [index.json](index.json) under **Templates → More examples**.

Templates you save or import in Studio go in the `templates` folder of your Studio data folder. They show under **My templates**.

## Add a template

1. Build and test the workflow in Studio.
2. Open **Templates → Save this project as a template**. Studio writes the JSON file to your data folder.
3. To share the template, send the file. Others add it with **Templates → Import template…**.
4. To add it to Studio itself, copy the file here, add its name to `index.json`, run `npm test` and open a pull request.

## Format

```json
{
  "studioTemplate": 1,
  "name": "Customer email reply",
  "category": "Customer service",
  "icon": "MessageSquareReply",
  "description": "Paste a customer’s email and get a reply that follows your policies.",
  "author": "Your name",
  "agent": { "instructions": "…" }
}
```

| Field | Required | Meaning |
|---|---|---|
| `studioTemplate` | yes | Always `1`. |
| `name` | yes | Up to 80 characters. |
| `category`, `description` | no | Shown on the card. |
| `icon` | no | The name of an icon in `web/vendor/icons.js`. |
| `author` | no | Who made it. |
| `agent` | one of these two | A single agent, described in the next table. |
| `project` | one of these two | A whole workflow, as **File → Export…** saves it. |

An `agent` template becomes one agent with a chat input and output:

| Field | Meaning |
|---|---|
| `instructions` | What the agent does. Required. |
| `tools` | Built-in tool names, such as `["Web research", "Calculator"]`. The model chooses when to use them. |
| `notes` | `{ "name": "…", "value": "…" }`: sample notes the user replaces with their own. |
| `fields` | Structured output, one `name (text|list|number|yes/no): description` per line. |
| `sample` | The example message filled into the Test panel. |
| `tests` | Test cases: `{ "input": "…", "match": "Contains", "expected": "…" }`. `match` is `Contains`, `Excludes`, `Equals`, `In order` or `Valid JSON`. |
| `hideEvidence`, `requireEvidence`, `calls` | Optional agent settings. |

A template never contains API keys. Exported projects leave them out.
