---
title: 'Refactor sweep (epic 9)'
type: 'refactor'
ticket: '7'
created: '2026-12-15'
status: 'built'
baseline_revision: '6ac0af8382ae378445311438e256758d7ce32b4a'
route: 'oneshot'
route_source: 'auto'
review: 'thorough'
review_source: 'pinned'
lenses_ran: ['quick']
review_loop_iteration: 0
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Stories 9.1–9.6 left small duplications in the epic's new code:
- the Test mapping panel imports a message helper from the New test file lens (one adapter reaching into another);
- the "could not be written as YAML" text is written twice;
- the lens has its own name-range helper that repeats core's `lastCaseNameRange`;
- the lens's folder watcher hardcodes the test-file glob.

None of the six plans routed a review finding to "defer" or "sweep". The only `deferred-work.md` entry tied to the epic (L252) is a flaky test and is not a cleanup.

**Approach:** Cleanup only, with no behaviour change. The items taken:
- **R1.** Move `inlineTestsMessage` and `writeFailedMessage` from `src/adapters/vscode/testFileLens.ts` to `src/core/testFileWriter.ts`. The lens, the panel and the tests import them from core.
- **R2.** One exported constant for "the test case could not be written as YAML" in `testFileWriter.ts`, used by the lens (`testFileLens.ts:124`) and the panel (`panels.ts:1853`).
- **R3.** Delete the lens's `placeholderNameRange`. The lens opens the written document and selects `lastCaseNameRange` through `positionAt`, as the panel does. A new file has one case, so the first case is the last one.
- **R4.** The folder watcher's pattern comes from `TEST_FILE_GLOB` (drop its `**/`), not a second literal.

Items considered and not taken, each because it changes behaviour at an edge:
- **R5.** `assistantView.isPipelineFileName` using `isTestFile`: a bare `_benthos_test.yaml` would become a "pipeline".
- **R6.** `rules.ts` `TEST_CASES_NAME` built from `testFileOf`: it would accept only the pipeline's own extension.
- **Inline `tests:`.** The lens (`mayHoldTests && kind === 'cases'`) and Add as test case (`mayHoldTests`) disagree on a malformed inline `tests:`. Making them agree is a bug fix, not cleanup; it is reported to the user.

</frozen-after-approval>

## Implementation Notes

Oneshot: about 30 lines across `testFileWriter.ts`, `testFileLens.ts`, `panels.ts` and two test imports, all mechanical. The candidates come from a read of the six epic 9 plans, `deferred-work.md` and the code at the baseline.

## Verification

**Commands:**
- `npm run compile` -- expected: clean
- the stable integration suite (under xvfb) and the multiroot suite -- expected: 0 failing
- `npx vsce package` and `npm run check:vsix` -- expected: clean

Files changed: `src/core/testFileWriter.ts` (`CASE_NOT_YAML`, `inlineTestsMessage`, `writeFailedMessage` moved in; header comment updated), `src/core/testCases.ts`, `src/adapters/vscode/testFileLens.ts`, `src/adapters/bloblangPanel/panels.ts`, and the imports in `src/test/adapters/bloblangPanel/panels.test.ts` and `src/test/integration/suites/62-unit-tests.ts`.

R4 was done the other way round from the Approach's wording. `src/core/testCases.ts` exports `TEST_FILE_NAME_GLOB` (`*_benthos_test.{yaml,yml}`), and `TEST_FILE_GLOB` is built from it as `**/${TEST_FILE_NAME_GLOB}`. The folder watcher uses `TEST_FILE_NAME_GLOB`. This avoids stripping `**/` at run time. It keeps one literal, and `TEST_FILE_GLOB`'s value is unchanged.

R3: the lens renames its local to `written` so it doesn't shadow the command's `doc`.

## Review Triage Log

Pass 1, Quick lens: 0 high, 0 medium, 2 low, 0 false.
- low, accepted: R4 adds `TEST_FILE_NAME_GLOB` instead of stripping `TEST_FILE_GLOB`'s `**/`. It's the same single literal, with no behaviour change. The deviation is recorded in Implementation Notes; the frozen Approach is unchanged.
- low, patch: the `testFileWriter.ts` header didn't name the shared messages moved in. Fixed with one comment line.

## Orchestrator verification (2026-12-15)

- `npm run compile` and lint: clean.
- Targeted run (`--grep "Bloblang panel|Pipeline test cases|testCaseFromSample|New test file|Add as test case"`): 42 passing.
- Full stable suite: 2358 passing, 1 pending, 0 failing (16 min). It ran before the one-line header-comment patch, which is a comment only.
- `--label multiroot`: 19 passing. No floor run.
- `vsce package` and `check:vsix`: 72 files, 1.73 MB, clean; recompiled afterwards.
