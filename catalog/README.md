# Community catalog

Templates, tools and skills that anyone can install from Studio: **File → Community catalog…**, the Tools dialog, or **Explore templates**.

Before installing, Studio shows what an item can do, read from the file itself. Tools still follow each agent's **Approvals** setting.

## Share yours

1. Add your file:
   - a template (`.json`) in [templates/](templates)
   - a tool file or tool pack (`.json`) in [tools/](tools)
   - a skill (`.md`) in [skills/](skills)
2. Add an entry to [index.json](index.json):
   ```json
   {"id":"you.my-tool","kind":"tool","name":"My tool","description":"What it does, in one sentence.","author":"Your name","url":"tools/my-tool.json","sha256":""}
   ```
3. Run `node scripts/catalog.cjs` to fill in the `sha256`, then `npm test`.
4. Open a pull request. Entries we have checked get `"reviewed": true`.

**Rules:**
- No API keys or personal data in any file.
- Tool files describe a tool; they cannot contain code.
- Use LF line endings.

## Your own catalog

Any `https://` address that serves a file like [index.json](index.json) works as a catalog, for example a team's own. Set it under **Catalog address** in the catalog window. Items from other catalogs are always shown as **Community**.

Each entry is pinned to its file's SHA-256 hash. If a file changes after it was listed, Studio refuses to install it.
