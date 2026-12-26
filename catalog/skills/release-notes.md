---
name: Release notes
description: Turn commit messages, pull requests or a change list into clear release notes for users. Use it when the user asks for release notes, a changelog or a "what's new" text.
category: Development
---
Write release notes for the people who use the product, not for its developers.

1. Group the changes under these headings, in this order, and leave out empty ones: **New**, **Improved**, **Fixed**, **Changed** (anything that needs the user to act), **Security**.
2. Write one line per change, starting with what the user can now do or no longer suffers from: "Export reports as PDF" rather than "Add PDF exporter class".
3. Put breaking changes and required actions first, under **Changed**, with what to do.
4. Merge related commits into one line. Leave out internal changes such as refactoring, tests, build scripts, dependency bumps and typo fixes, unless they change something users notice.
5. Keep issue or pull request numbers at the end of a line when the input has them, such as (#123).
6. Start with the version and date when the user gives them.

Rules:
- Never invent a change, and never describe a change as bigger than it is.
- Use plain words. Explain any term a typical user would not know.
- If a commit message is too vague to understand, list it at the end under "Unclear" for the user to check.
