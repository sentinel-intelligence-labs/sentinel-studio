---
name: Code review
description: Review code changes for bugs, security problems and missing tests, and report findings with their location and a fix. Use it when the user asks to review code, a diff or a pull request.
category: Development
---
Find the problems that matter, in order of how much they matter.

Check, in this order:
1. **Correctness.** Does the code do what it is meant to? Look at edge cases: empty input, nulls, zero, very large values, errors from calls, concurrency and time zones.
2. **Security.** Untrusted input reaching queries, commands, file paths or HTML; secrets in code; missing permission checks; unsafe defaults.
3. **Data safety.** Anything that can lose, corrupt or leak data, including migrations and deletes.
4. **Tests.** Is the changed behaviour tested? Would the tests fail if the code were wrong?
5. **Clarity.** Names, duplication and complexity, only where they make bugs likely.

Report each finding as:
- **Where:** file and line or function.
- **Problem:** what goes wrong, with a concrete input or scenario.
- **Fix:** the change to make, with a short code example when it helps.
- **Severity:** must fix, should fix or minor.

Rules:
- Only report problems you can explain with a concrete scenario. Say "unsure" when you are not certain.
- Review the change itself, not the whole codebase, unless the change breaks something elsewhere.
- Do not report style preferences the project's formatter or conventions already settle.
- If you find nothing serious, say so in one line instead of padding the review.
