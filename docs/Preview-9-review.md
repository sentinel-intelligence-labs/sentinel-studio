# Studio 1.4.2 Preview 9

**Decision: ready for a supervised pilot.** General release is still open. No external participants, production servers or production databases were used.

The unsigned Windows ZIP is `Sentinel-Studio-Windows-x64-1.4.2-preview-9.zip`. Its SHA-256 is `2e2e651286463ef8679ec595bf4a61aa552e0d3fb654e3b5c33afecc06121bcc`.

## Customer journeys

| Area | Evidence | Limits |
| --- | --- | --- |
| First-time builder | Created a notes assistant, verified a 42-day answer, interrupted Studio after the save and verified the answer in a new browser profile. | The clean packaged run took 1.1 seconds from the first automated click to the answer. Human time and unaided completion remain unmeasured. |
| Technical builder | Added a custom tool from OpenAPI, configured providers, edited tests, tested individual agents and a workflow, inspected execution and restored history. | Mocked credentials for form tests. Live provider calls were tested separately. |
| Interface | Nine screens tested at 1440x900, 1092x614, 910x512 and 768x600. Chrome simulated 100%, 125% and 150% scaling across light and dark modes. | Selected controls were checked for reachability and overflow. Native display scaling, screen readers and exhaustive coverage remain open. |
| Analyst | Tested invoice filtering and Excel export against known inputs. Verified the first worksheet contents independently of chat. | Small synthetic files. Larger files and ambiguous input need a wider benchmark. |
| Everyday templates | Nine local Qwen workflows returned answers, including a public market brief, invoice extraction, translation and spreadsheets. | Execution smoke test. Factual accuracy and citation coverage were not independently graded for all nine. |
| Researcher | The Deep Research template planned, searched and wrote a Rust and Go comparison using DeepSeek Flash in 121 seconds. The report listed 30 sources. A simple check found 29 distinct numbered citations in the body and no out-of-range numbers. | One source lacked a matching individual citation. Source relevance, link availability and support for each claim need independent review. |
| Deployment | Published locally and exercised isolated HTTPS, concurrent requests, restart, version replacement and recovery. | No production infrastructure. |
| Windows package | Extracted to a new path with spaces. Launched the bundled Node runtime and desktop launcher. Reopened data saved by Preview 8 and by Preview 9 after stopping the server. | Archive and launcher checks only. The batch wrapper, signed updater, SmartScreen, OS permissions and in-flight write interruption were not tested. |

## Model comparison

Six identical tasks through Studio's agent endpoint used synthetic inputs, no web tools, a 12-turn limit and temperature zero. The checks cover structured output, an exact fallback for missing information, arithmetic, policy extraction, invoice filtering and workbook delivery.

| Model | Initial passes | Sum of rounded task seconds |
| --- | ---: | ---: |
| Gemma 4 12B | 6/6 | 94 |
| Qwen3.5 9B | 4/6 | 56 |
| GPT-5.4 mini | 6/6 | 38 |
| Claude Haiku 5.5 | 6/6 | 24 |
| Gemini 3.5 Flash | 6/6 | 67 |
| DeepSeek Flash | 6/6 | 41 |

Initial score was 34/36. The tasks are small, some timings include model loading, and the cloud providers were billed separately. Do not rank providers by these single runs.

Qwen added an explanation to an exact fallback. Its Excel file also dropped both region names despite correct chat totals. The review step now repeats formatting constraints and compares the request with saved table previews when available. Python export guidance now explains how to preserve meaningful index values. Qwen then passed 6/6 in a fresh run, including both region names and numeric totals. Gemma passed a second 6/6 after the review change. The final pandas guidance was retested on Qwen only. No scoring thresholds were relaxed.

## Repeat the checks

Use Node 24, Chrome, Playwright and Windows tar. Use a disposable machine or profile for installation testing.

```powershell
$env:STUDIO_TEST_OCR='1'
npm test
npm run check:browser
npm run check:quality -- Qwen/Qwen3.5-9B
node scripts/package.cjs Windows-x64 --preview 1.4.2-preview-9
npm run check:windows -- dist/Sentinel-Studio-Windows-x64-1.4.2-preview-9.zip dist/Sentinel-Studio-Windows-x64-preview-8.zip
```

Only pass trusted Studio packages to the Windows check. It executes both launchers. Omit the second archive for a clean run only. The browser checks use temporary workspaces. Quality checks require installed inference and Python runtimes. Cloud runs are optional and billable. Inject STUDIO_CHECK_PROVIDER, STUDIO_CHECK_KEY and STUDIO_CHECK_PAID=yes into the benchmark process only and pass its model ID in place of the local ID.

This round had 578 unit and integration passes, zero failures and three skips for PostgreSQL, MySQL and SQL Server. All nine browser journeys passed across the final audit and reruns.

## Before general release

- Run [the participant protocol](First-time-customer-session.md) with new users. Measure unaided completion, time to first working agent, recovery and unexpected data loss. Target at least 90% unaided completion and under five minutes excluding model downloads.
- Repeat on a larger set of previously unseen tasks. Score the actual deliverables. Investigate any incorrect file or unsupported factual claim, even when the overall score exceeds 90%.
- Run database checks against disposable configured services. Validate a signed upgrade and rollback on a clean Windows machine. Verify the intended hosting environment before enabling real customer traffic.
