# Preview 10 verification

The Windows package is a local pilot build. It has no production signature. No remote changes were made. GitHub Actions did not run.

## What changed

- The agent checks actual download names as well as a sample of saved table data. It can ask for a correction before a task finishes.
- A local, direct response containing numbers or multiple lines can receive a second pass. This uses the existing review and turn budgets. When Python is available the verifier can recompute a result. A second pass can add latency and does not guarantee a correct answer.
- OpenAI-compatible requests preserve native tool calls but serialize empty replies without tool calls as empty strings. This fixed two provider rejections after file generation.
- MySQL authentication errors now surface before session setup. A later closed-connection error previously hid the cause.

## Harness references

Studio keeps its existing execution loop. [Codex Stop hooks](https://developers.openai.com/codex/hooks/) and [Claude Code Stop hooks](https://code.claude.com/docs/en/hooks#stop) informed the bounded continuation. [DeepSeek's hook protocol](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/experimental/hook-protocol/README.md) informed the separation between feedback and execution.

Trusted Node hosts can supply `beforeStop` to `runAutonomous` or to the host options of `agentTask`. It receives a candidate answer, file metadata, an abort signal and `stop_hook_active`. Return `{decision:'block',reason:'...'}` to request a correction. With sufficient budget, Studio allows one correction. A second rejection or insufficient budget produces a failed output check. The callback is a code-level integration, unavailable to arbitrary imported workflow text. This does not install plugins from those upstream systems.

## Benchmark results

Six legacy cases, 18 development cases and eight initially held-out cases cover multi-file comparison, evidence, arithmetic, structured output and file delivery. All inputs are synthetic. Download checks inspect bytes and content independently of the answer. CSV checks use simple unquoted data without embedded delimiters.

| Run | Qwen3.5 9B | GPT-5.4 mini |
| --- | ---: | ---: |
| First development pass | 14/18 | Not run |
| First held-out pass | 6/8 | 5/8 |
| Held-out rerun after changes | 7/8 | 8/8 |
| Final development rerun | 18/18 | Not run |
| Final legacy rerun | 6/6 | Not run |

The final Qwen run passed 31/32 including previously seen cases. The eight held-out cases became regression tests once inspected. The reruns cannot establish an unseen-task success rate. Qwen corrected the UTC conversion but still gave 13 for a six-item median where the correct answer is 12. The generated Python sorted the data and selected the upper middle item. The interpreter correctly executed the wrong formula. This illustrates why a successful tool call alone cannot certify correctness. No case-specific correction was added.

## Local release checks

- 585 tests passed in the full suite. PostgreSQL 17 and MySQL 8.4 also passed separately with disposable loopback servers. The SQL Server test remains open. This machine lacks a configured SQL Server, Docker and WSL.
- All nine isolated browser journeys passed.
- The HTTPS trial used a packaged agent behind a loopback proxy. It verified readiness, concurrent requests, rejection of stale and invalid updates, restart and backup recovery. The throughput test used a deterministic transformation and does not measure model capacity.
- A clean install, signed update and rollback used two extracted Windows packages, a temporary Ed25519 key and a loopback update feed. Studio rejected a corrupted archive. A saved project answered correctly after both update and rollback. The fixture changed only the older copy's version metadata because both preview packages use version 1.4.2.
- The production signing identity, external hosting, real traffic, native Windows launch wrapper and OS trust prompts remain unverified.

Windows ZIP SHA-256 `dce0fbd6ca42a278f1743fa2bff5738d26252473a6c71bd38a08acf9bf632eba`.

## Repeat

Run from the checkout with Node 24, Chrome, Playwright and an installed local model. The hosting command performs only GET requests to the public health and readiness endpoints over trusted HTTPS. Use a staging origin that you control.

```powershell
$env:STUDIO_CHECK_SUITE='set'
node scripts/check-quality.cjs Qwen/Qwen3.5-9B
$env:STUDIO_CHECK_SUITE='holdout'
node scripts/check-quality.cjs Qwen/Qwen3.5-9B
$env:STUDIO_CHECK_SUITE='legacy'
node scripts/check-quality.cjs Qwen/Qwen3.5-9B
node scripts/check-browser.cjs
node scripts/check-hosting.cjs https://agent.example.org
node scripts/windows-review.cjs dist/Sentinel-Studio-Windows-x64-1.4.2-preview-10.zip dist/Sentinel-Studio-Windows-x64-1.4.2-preview-9.zip
```

Only use trusted archives. The Windows test launches executable code. Run database integration checks only in dedicated disposable databases because the fixture replaces its test table.

## Final run details

Times are rounded to the nearest second, include startup and may include other load on the test PC. The two models ran the same eight held-out prompts, with fixes assessed afterward.

| Suite | Task | Qwen3.5 9B | GPT-5.4 mini |
| --- | --- | ---: | ---: |
| holdout | yield | Pass (29s) | Pass (7s) |
| holdout | preceding | Pass (27s) | Pass (4s) |
| holdout | clock | Pass (6s) | Pass (1s) |
| holdout | inventory-file | Pass (12s) | Pass (7s) |
| holdout | evidence | Pass (2s) | Pass (2s) |
| holdout | pair | Pass (11s) | Pass (5s) |
| holdout | median | Fail (4s) | Pass (1s) |
| holdout | manifest | Pass (5s) | Pass (11s) |
| development | queue | Pass (26s) | - |
| development | durations | Pass (5s) | - |
| development | conflict | Pass (3s) | - |
| development | ledger | Pass (9s) | - |
| development | precedence | Pass (3s) | - |
| development | report-file | Pass (6s) | - |
| development | routing | Pass (6s) | - |
| development | margin | Pass (4s) | - |
| development | unique | Pass (10s) | - |
| development | redact | Pass (1s) | - |
| development | warehouse | Pass (14s) | - |
| development | delayed | Pass (14s) | - |
| development | empty | Pass (12s) | - |
| development | artifact-json | Pass (8s) | - |
| development | artifact-csv | Pass (6s) | - |
| development | adjust | Pass (7s) | - |
| development | units | Pass (2s) | - |
| development | missing-owner | Pass (2s) | - |
| legacy | format | Pass (14s) | - |
| legacy | missing | Pass (2s) | - |
| legacy | calculation | Pass (2s) | - |
| legacy | policy | Pass (2s) | - |
| legacy | filter | Pass (11s) | - |
| legacy | workbook | Pass (23s) | - |
