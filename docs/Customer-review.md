# Studio customer and deployment review

**Decision - supervised pilot.** A builder can create a document assistant, test it, and see when the answer has no supporting passage. An administrator can check routes, set limits, and update an isolated deployment. General release still needs observed customer sessions and validation in the intended hosting environment.

One operator simulated both roles using fresh Chrome profiles and synthetic inputs. These checks measure observable application behavior. They cannot establish how readily an unfamiliar customer will discover a control.

## Local assistant review on v1.4.2

In a fresh profile, open **Templates > General assistant** and choose **Files and calculations only**. Select an on-device model and enable **Settings > Permissions > Keep this project offline** for a local-only run. The preset controls tools. A cloud model still receives data if selected outside local-only mode.

Attach a CSV with columns **region, status, amount**. Ask for net sales by region in chat and in an Excel workbook, subtracting refunds and ignoring cancellations. Keep flow tracing on and try downloading the workbook from the activity list before the final answer.

| Simulated role | Orders | Verified result |
| --- | --- | --- |
| First-time builder, Gemma 4 12B | North paid 120 and refunded 25. South paid 80 and 10 and cancelled 400. | Chat reported 95 and 90 in 39 seconds. The workbook downloaded during the run. |
| Advanced builder, Qwen3.5 9B, ten-step limit | Change North's payment to 223 and South's second payment to 35. | Chat and downloaded worksheet both showed 198 and 115. The agent recovered from a Python error and finished in 96 seconds. |

Both runs used synthetic inputs and avoided search-key and online permission prompts. Earlier attempts under GPU contention exceeded the test timeouts. These timings describe individual runs. Before recommending unattended use, test response times under expected customer load and check recovery when a run is interrupted.

## Three rounds

| Role | Initial task and problem | After fixes | Regression and recovery |
| --- | --- | --- | --- |
| First-time builder | Imported a short return policy. Asking how long an item could be returned missed the word "returned" when the question used "return". The quick test completed without an expectation. | Both a return question and a receipt question found the 30-day policy. An unrelated warranty question produced no match. | Reloaded the project. The default test passed with a citation and failed when switched to the unsupported warranty question. |
| Technical administrator | Ran three Retail support cases with tool and model limits of zero. Changing an expectation left the old three passes visible in Tests & limits. | Changing a case cleared the results and the download option. Deploy showed that the changed version needed testing. | Deliberately set a wrong expectation. Two cases passed, one failed and two routed drafts stopped for review. A context limit of 99 was rejected. Reopening settings preserved both call limits, a 5,000-character context, one retry, a 15-second target and a $0.05 cost estimate. |

Local search now groups common return and refund word forms. For a single Local search agent with attached notes and no tools or functions, the suggested Source passage check looks for a citation marker. A citation alone cannot confirm that the passage answers the question. Add a Contains or Equals case for critical facts. For an intended refusal, test the refusal text explicitly.

## Live public integrations

- Open-Meteo returned London geocoding and forecast data. Wikipedia returned three search results.
- Deep Research Desk ran its sample on LLM safety with local Qwen3.5-2B and returned six papers from OpenAlex. Its source-format check passed.
- With OpenAlex deliberately unavailable in a separate runtime check, Crossref returned a paper title and DOI link.

These checks confirm connectivity and response handling for the sample requests. Research quality, citation accuracy, private tools and authenticated model providers still need separate evaluation.

## Exported server rehearsal

Exported a text transformation through New server, ran its setup with temporary credentials and served it on loopback behind a local HTTPS proxy. The test client trusted the temporary certificate for these requests. Both runs returned the expected uppercase output for 30 of 30 requests in groups of three. Existing server replaced the workflow over loopback HTTP. HTTPS chat then returned lowercase output, including after restarting the agent. Stopping the agent, restoring the original workflow file and restarting recovered uppercase behavior.

This exercises a small deterministic function. It provides no capacity estimate for inference, public networking or concurrent customer traffic. Recovery used a manual file backup.

## Repeating the checks from the source checkout

Run `node --test`. Start desktop Studio at `http://127.0.0.1:4180` and make Chrome and Playwright available to Node. Run each script from the repository root.

- `node scripts/browser-smoke.cjs` covers navigation, templates, blocks, imports, exports and tests.
- `node scripts/customer-review.cjs` repeats the two simulated journeys and intentional failures.
- `node scripts/deployment-smoke.cjs` exercises the exported server. It uses Windows tar, Git for Windows OpenSSL and Node 24. It creates and removes its own temporary deployment.

## Remaining release checks

Observe first-time users building from their own notes without coaching. Record where they ask for help, whether they recognize unsupported answers and whether they can identify the active version. Ask administrators to configure an approved provider, recover from an invalid setting and restore a prior release. Validate the intended host with its real certificate, identity provider, backups, monitoring and representative traffic before opening access.

## Checking a customer task from source

Run `node scripts/check-quality.cjs` with Gemma 4 12B installed, or pass an installed model ID such as `node scripts/check-quality.cjs Qwen/Qwen3.5-9B`. Install the local Python sandbox first. This launches an isolated server, uses synthetic inputs and unloads the model at the end. Use an idle machine. Run `node scripts/check-browser.cjs` separately to exercise the interface.

The six tasks check raw JSON, an exact answer when information is missing, arithmetic, document lookup, invoice filtering and an Excel report. The report must include the right values in chat and in the downloaded workbook, paired with the right regions. A failed check exits nonzero. Record model, run time, step count and token usage across repetitions before comparing providers. A pass covers these fixtures only.

Automatic review can use an extra model call on attachments and complex tasks. Select Every answer or Skip extra review in advanced agent settings to change the tradeoff. Review still depends on the available step budget. File checks can catch some broken formats. They cannot establish factual accuracy.

For an interrupted local single-agent chat, reopen the same project in the same browser profile and origin with the same model within 24 hours. Choose Resume task, check any actions already taken, then press Send. The last saved step may precede an external action. Check for duplicate effects before continuing. This feature excludes team projects and workflows with multiple agents, actions, functions, approvals or decisions.
