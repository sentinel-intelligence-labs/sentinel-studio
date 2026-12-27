# Preview 12 research checks

The local Windows x64 pilot is unsigned. SHA-256 `240d6232c79d931004e62837b733cdd54440380a69acf03fca0e8336c0192f9f`.

## What to expect

In numbered reports with source evidence, a separate call to the configured model sees cited text and the relevant excerpts, without tools or conversation history. It must return a verdict per claim and a quotation from each cited source. Studio checks the quotations against the excerpts. When a claim fails, the workflow can rewrite the report once and check it again. Unresolved claims are flagged. The paper writer can fall back to original abstract excerpts, which do not count as a successful synthesis.

The reviewer shares the model budget and may add time and API charges. Each review pass allows up to three batches of eight claims, each batch limited to 12,000 input characters of claim and excerpt data. Each source contributes up to 3,200 characters. Missing evidence, incomplete verdicts and over-budget claims are flagged. Autonomous agents respect the review-off setting.

## Limits

This checks support in available excerpts. A valid quotation may still be misinterpreted by the reviewer. The reviewer can share the writer's biases. This does not verify the truth of a source, independently retrieve complete articles, detect every uncited statement, or cover every citation style. The compact paper-summary path without inline references is outside this check.

## Experiments

- Controlled excerpts with the local Qwen3.5-9B model. Two supported claims passed. A changed count, a reversed finding and a claim about an unmeasured outcome were rejected. Swapped citations received no usable verdict and were flagged.
- In the workflow test, a seeded draft claimed 420 participants. The local model rejected the draft, rewrote it to report 240, then returned matching quotes for both revised claims. Search results were fixtures.
- 595 tests passed and three database integrations were skipped without configured services. Windows clean startup, upgrade from Preview 11, recovery, temporary signing, corrupt package rejection and rollback passed with disposable profiles and scripted first answers.
