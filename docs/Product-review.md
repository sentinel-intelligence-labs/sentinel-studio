# Studio usability review

This review follows a new builder from the project library to a tested workflow and a deployment decision. The automated checks run against a temporary Chrome profile. They are functional checks, not a usability study with first-time customers.

## Decisions and coverage

| Surface | Change or current behavior | Verification |
| --- | --- | --- |
| My projects | The dialog opens from the logo and the File menu and keeps the current tab. Export projects is disabled on an empty workspace. | Opened creation and connection dialogs, downloaded the backup, imported the Studio Guide. |
| Tabs | The plus button opens a blank tab. Templates have their own menu command. Closing an inactive tab preserves the editor. Duplicate remaps node IDs, edges, bindings and decision targets to keep device memory separate. | Created, renamed, duplicated, switched and closed tabs. |
| Blank canvas | Users can start with one connected agent, a text description or a template. The canvas still accepts individual components. Empty workflows have Run and Deploy disabled. | Used the agent shortcut and opened both alternate entry points. |
| Toolbox | Search matches common terms such as model, PDF, Python and Wikipedia. Saved resources can be attached to another agent. | Checked search and reuse, opened tool, skill and function pickers, added and removed the other block types. |
| Canvas | Full and compact views are remembered per tab for the session. Blocks can be focused with the keyboard. Undo restores removed blocks and mappings. | Switched tools, zoom, layout, compact mode, sticky notes, undo and redo. |
| Agent settings | Role stays editable without a model. Model-specific instructions and advanced controls appear for AI models. Duplicating an agent copies attached resources. | Changed role, model, instructions, system prompt and temperature. Opened the combined prompt. Verified duplicate and undo. |
| Templates | Business cases open in the flow. The research desk has a dedicated full-screen chat. Edit workflow exposes its canvas. | Opened all six business workflows and ten desktop starter examples, including guided examples. |
| Run and inspect | Invalid block settings link back to the responsible block when the engine identifies it. Run history explains recording. | Opened an invalid agent, fixed its configuration, ran local retrieval and text conversion, inspected a run and changed recording. |
| Tests and limits | Deploy runs the default checks directly. Edit tests gives access to cases, expectations, time, cost and model and tool budgets. | Ran default and custom checks, returned to Deploy and verified the pass count. |
| Deployment | Local release management, new server packages and saved destinations remain separate. | Opened local publishing, rejected an invalid server origin and downloaded a standalone server ZIP. Backend tests cover publication, replacement, pause and restore. |
| Keyboard and layout | Escape dismisses menus, arrow keys navigate them and icon controls have labels. | Checked selected toolbar and panel control bounds and accessible text at 390, 800, 1024 and 1440 pixels. This does not cover all dialogs or touch devices. |

## Repeatable checks

Run `node --test` from the checkout. With Chrome, Playwright and a running desktop editor, run `node scripts/browser-smoke.cjs`. These checks use examples, temporary browser storage and a local server. They do not modify a real customer's workflows or push an update to a remote deployment.

## Remaining validation

1. Observe first-time builders creating a workflow from their own documents, explaining a failed test, and choosing the right deployment target. Measure completion time and where they seek help.
2. Exercise each provider and integration against a dedicated test account, including expired credentials, quota errors, and recovery. Test a production-like HTTPS update and rollback in staging.
3. Check the full keyboard path with a screen reader, touch interaction, browser zoom and narrow-screen dialogs. Repeat on the target customer browsers.
4. Test migration and recovery using representative large workspaces. Project backups contain JSON definitions, not chat histories, device memory, provider keys or a full copy of server state.
