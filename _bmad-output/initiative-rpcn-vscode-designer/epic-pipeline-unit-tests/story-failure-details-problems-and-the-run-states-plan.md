---
title: 'Failure details, Problems and the run states'
type: 'feature'
ticket: '3'
created: '2026-12-10'
status: 'built'
baseline_revision: 'a67ab9fa6ada428fb98ea0ad021c7710adfca744'
route: 'full'
route_source: 'auto'
review: 'quick'
review_source: 'auto'
lenses_ran: ['quick']
review_loop_iteration: 0
context:
  - '{project-root}/_bmad-output/initiative-rpcn-vscode-designer/epic-pipeline-unit-tests/epic-pipeline-unit-tests.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Story 9.1 marks a failing case with the binary's raw text, shows nothing in Problems, and reports every run error (a broken test file, a missing resource, a stale mock, no binary, a cancel) as the same plain message on every case.

**Approach:** Read each failure's condition into an expected/actual diff where the binary gives both, publish failing cases and run errors as Problems in the files that hold them, and classify run errors so each says what went wrong, where, and what to do.

## Boundaries & Constraints

**Always:** Parsing stays in `src/core` (no `vscode`); one new DiagnosticCollection `redpanda-connect-unit-tests` owned by `PipelineTests`, with its own `source` (`Redpanda Connect tests`, so lint's quick fixes never see it); a pipeline's unit-test Problems are replaced at the start of its next run and removed when its test file or pipeline is deleted. Both pinned binaries print the same text (probed 2026-12-10). The run itself (9.1) is unchanged: one run per pipeline, whole file.

**Never:** No new run profile, no assistant change, no change to lint's or Bloblang's diagnostics, no writing of test files, no colour codes in any shown text.

## Decisions (the user, 2026-12-10)

- **Problems on edit:** kept until that pipeline's tests run again (or a file is deleted), like a test result showing the last run.
- **One plan** (about 2,300 tokens, kept).

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| JSON_DIFF | `json_equals` (or `json_contains`) case, total 11 expected, 12 output | failed with "batch 0 message 0: json_equals: JSON content mismatch" and a diff of the expected and actual JSON (`total` 11 vs 12; keys only in one side shown in that side only) | No error expected |
| TEXT_DIFF | `content_equals` / `metadata_equals` mismatch | failed with the condition line and a diff of `expected:` vs `received:` | No error expected |
| TEXT_ONLY | `bloblang` condition false, a message count mismatch | failed with the text (colour codes stripped), no diff | No error expected |
| PROBLEMS | a run with 1 failing case | one Error Problem on the case's `- name:` line in the file holding it (test file, or the config for inline cases), message = the failure's first line | No error expected |
| CLEARED | the next run of that pipeline passes | its unit-test Problems gone | No error expected |
| EDITED | the test file edited after a failing run, no new run | its Problems stay as they were | No error expected |
| PARSE | test file does not parse (`Failed to obtain test targets: … yaml: line 3: …`) | every case errored "The test file does not parse: <reason>"; a Problem on line 3 of the test file | no line in the text: line 1 |
| STALE_MOCK | `Failed to execute test target '<f>': test case 5 failed: … mock for label 'x' could not be applied …` | case 6 (0-based 5) errored with the reason and "Mock a label the pipeline has, or remove the mock"; the other cases skipped "Not run: case <name> could not start"; a Problem on case 6's line | the index matches no case: every case errored |
| MISSING_RESOURCE | `… failed to parse resources config file './x.yaml': … no such file` or `processor resource 'r' was not found` | every case errored with the reason and "Add the resource, or pass its file (redpandaConnect.resources, or `<name>.resources.yaml`)"; a Problem on the pipeline file's line 1 | No error expected |
| NO_BINARY | no usable binary | every case errored "No usable Redpanda Connect binary: install rpk or redpanda-connect, or set redpandaConnect.binaryPath." and the binary warning (Install guide, Set path) once per run, as 9.1 | No error expected |
| CANCEL | Stop during a run | the pipeline's unfinished cases skipped, and the run's output names "Cancelled: <pipeline> was stopped."; no Problems written for it | No error expected |

</frozen-after-approval>

## Code Map

- `src/core/testOutput.ts` -- `TestFailure` L39-47 (`message` = joined detail lines), `TestOutput` L49-60 (`initErrors`, `obtainErrors`), `pipelineOutcome` L156-193, `describeFailure` L196. Add: the condition diff of a failure (from the detail lines **before** ANSI is stripped: yellow `<actual> => <expected>` a changed value, green a line only in expected, red a line only in actual; `expected:`/`received:` pairs), giving `{expected, actual}` or none; a classifier of an init/obtain error (`parse` with its `yaml: line N`, `staleMock`/`caseStart` with its 0-based `test case N`, `missingResource`, `other`) with its "what to do" text. The parser keeps a raw (coloured) copy of each failure's detail lines; `message` stays stripped.
- `src/adapters/tests/pipelineTests.ts` -- `runGroup` L420-510 (`fail` L422, the outcome branch L490-508), `Marks.set` L521-556 (`message()` L530-534: set `TestMessage.expectedOutput`/`actualOutput` when a diff exists, else the text), `fallbackOf` L584-588, `syncItem` L324-326 (discovery's unparsable message). Add the collection (pattern: `src/adapters/vscode/unsetVariables.ts` L29/L64/L188-217; injectable as `designLinks.ts` L60-78), cleared per pipeline at its run's start, set after; removed on delete (the existing watcher's delete handler).
- `src/adapters/redpandaConnect/unitTests.ts` -- `UnitTestRun` L17-25 (unchanged; `output` is stdout+stderr merged).
- No-binary: `src/adapters/redpandaConnect/notify.ts` (`MISSING_MESSAGE` L17), `binary.ts` `showBinaryWarning()` L357 -- reused as 9.1 does.
- Tests: `src/test/core/testOutput.test.ts` (diff per condition, classifier per error kind, from the probed text below); `src/test/integration/suites/62-unit-tests.ts` -- `fake(pipeline, output, exit)` L79-82, extend FAIL L194, RUN_ERROR L243-278, CANCEL L295, no binary L324-334; real-binary FAIL L339+ gains the diff and the Problem; corpus: a `.test` record of a fixture with a `json_equals`, `content_equals` and `bloblang` failure on both pinned versions (`test/corpus/corpus.test.ts`, `SOURCES.md`).
- Docs: README "Unit tests (Testing view)", CHANGELOG, `EXPERIENCE.md` (the Testing view section: diff, Problems, the states), AD-27 (one line: the unit-test collection and its source).

## Tasks & Acceptance

**Execution:**
- [x] `src/core/testOutput.ts` -- the diff and the error classifier -- JSON_DIFF, TEXT_DIFF, TEXT_ONLY, PARSE, STALE_MOCK, MISSING_RESOURCE
- [x] `src/adapters/tests/pipelineTests.ts` -- the TestMessage diff, the collection, the classified errors, cancel text -- every row
- [x] tests: unit (core), integration (each row; real binaries for JSON_DIFF and PROBLEMS), corpus record
- [x] docs: README, CHANGELOG, EXPERIENCE.md, AD-27

**Acceptance Criteria:**
- Given the `story73` pipeline with a wrong expected total, when it runs, then the case shows a diff naming `total` and a Problem on its line, and the next passing run clears it.

## Design Notes

Probed 2026-12-10 (4.112.0; 4.100.0 the same), detail lines as printed:

```
json nested [line 2]:
batch 0 message 0: json_equals: JSON content mismatch
{
    "a": \e[0;33m1 => 2\e[0m,          ← actual 1, expected 2
    \e[0;32m"extra": true\e[0m,       ← expected only
    \e[0;31m"b": {\e[0m ...           ← actual only (json_contains, a count mismatch)
}
content [line 6]:
batch 0 message 0: content_equals: content mismatch
  expected: nope
  received: {"a":1,...}
Failed to execute test target 'a.yaml': test case 5 failed: failed to initialise processors '/pipeline/processors': mock for label 'gone_label' could not be applied as the label was not found in the test target file, …
Failed to execute test target 'a.yaml': test case 0 failed: … failed to parse resources config file './nope.yaml': open ./nope.yaml: no such file or directory
Failed to execute test target 'r.yaml': test case 0 failed: … processor resource 'missing_res' was not found
```

## Implementation Notes

- Core: `TestFailure.raw` keeps the coloured detail lines; `failureDiff(raw)` gives `{summary, expected, actual}` (summary = the detail lines without the JSON bodies and `expected:`/`received:` values; with several diffable conditions each side lists each condition's line and value). A comma left before a closing bracket is dropped so each side parses as JSON. `classifyRunError` / `runErrorText` classify and word the init/obtain errors; `pipelineOutcome` returns STALE_MOCK/caseStart (index in range) as `cases` with one errored and the rest `skipped` with "Not run: case <name> could not start.", every other run error as `errored` with its `error`.
- Adapter: the TestMessage is `TestMessage.diff(summary, expected, actual)` when there is a diff; `ItemResult` gains `expected`/`actual`. A skipped case's message goes to the run's output at its location (VS Code's `skipped` takes no message). Problem sites: failed/errored case on its line; `parse` on the test file (or the config) at `yaml: line N` (else 1); `missingResource` and an init `other` on the pipeline (an init `yaml: line N` at that line); anything else on the file holding the cases, line 1. No Problems for no binary, not saved, timeout, a spawn failure or a cancel. The collection is injectable through `createDiagnosticCollection`.
- Deviation: the hint names the setting `redpandaConnect.resourceFiles` (the plan wrote `redpandaConnect.resources`, which does not exist) and the pipeline's own file by its real name (`orders.resources.yaml`, `.yml` for a `.yml` pipeline).
- Delete: in a window with no folder (the stable run) neither the watcher nor `onDidDeleteFiles` fires for a `WorkspaceEdit` delete outside a folder, so Problems-on-delete is covered in the multi-root suite (files deleted on disk, the watcher) with a controller of its own and a fake run.
- Corpus: `fixtures/unit_test_failures.yaml` (own `tests:`; one pass and a failure each for json_equals, json_contains, content_equals, metadata_equals, bloblang), recorded for 4.100.0 and 4.112.0 (identical but for the header).

## Plan Change Log

- 2026-12-10 (build): MISSING_RESOURCE's hint names `redpandaConnect.resources`, a setting that does not exist (an orchestrator error in the plan); the hint uses the real `redpandaConnect.resourceFiles` and the pipeline's own `<name>.resources.yaml`/`.yml`. KEEP: everything else.

## Review Triage Log

### Pass 1 (Quick lens, 2026-12-10): medium 1, low 5, false 1, maybe-false 0

| # | Finding | Verdict | Evidence | Route |
|---|---------|---------|----------|-------|
| 1 | `pipelineTests.ts` `targetsOfEntry`/`syncItem`: a test file broken by an edit runs with only the file item as target; its kept cases keep their last marks | medium | `syncItem` L366 keeps an unparsable file's children; `targetsOfEntry` builds targets from `entry.result.cases`, empty when unparsable; PARSE says every case errored | patch: target the kept children |
| 2 | `testOutput.ts` `failureDiff`: an empty `expected:`/`received:` value gives no diff | low | lines are stored `trimEnd()`ed, the match needs a trailing space; a direct correction | patch |
| 3 | `pipelineTests.ts` `runPipeline`: an excluded case still gets a Problem | low | `problems.push` runs for every failed target while `Marks.set` skips excluded ones; a direct filter | patch |
| 4 | `testOutput.ts` `pipelineOutcome`: STALE_MOCK's 0-based index can pick the wrong case when a case has no child item | false | `syncItem` creates a child for every parsed case before a run, so `targetsOfEntry` drops none when the file parses | reject |
| 5 | no test of the "Cancelled: …" and "Not run: …" output lines | low | the API gives tests no access to a run's output; both cases' states are asserted | reject (low) |
| 6 | `runPipeline`: "No pipeline X beside it." writes no Problem | low | R8: states shown on the file; other errors with no place go on line 1; a direct addition | patch |
| 7 | `setProblems`: a delete during its awaits can leave Problems on the deleted file | low | a delete within the same few milliseconds as a run's end; cleared by that pipeline's next run | reject (low, rare) |

## Verification

**Commands:**
- `npm run compile && npm run test:webview && npm run test:corpus` -- expected: pass.
- `npm run compile-tests`, then `env -u WAYLAND_DISPLAY -u DISPLAY -u XDG_SESSION_TYPE ELECTRON_OZONE_PLATFORM_HINT=x11 xvfb-run -a npx vscode-test --label stable --grep "Pipeline test cases|testOutput"` -- expected: pass.
- The full stable suite twice, then `--label multiroot`, one at a time; never `--label floor`. `vsce package` and `check:vsix -- --vsix <file>`.

**Manual checks:**
- Dev host 1.143.1, `flows/story73`: a wrong total shows a diff in the Testing view's peek and a Problem on its line; a passing run clears it; a mock for a missing label errors that case with its reason.

### Orchestrator verification (final, 2026-12-10)

- `npm run compile` and `compile-tests` passed; `npm run test:webview` 539/539; `npm run test:corpus` 194/194.
- After the review patches, the full stable suite twice: 2299 passing, 1 pending, 0 failing each (16 min); `--label multiroot`: 19 passing. No floor run.
- `vsce package` and `check:vsix`: 72 files, 1.7 MB, no Anthropic package.

## Manual Check

- 2026-12-10, the user, VS Code 1.143.1 dev host, `.vscode-test/story-8-12/flows/story73/orders_benthos_test.yaml`: a wrong total failing with the `json_equals` line and an expected/actual diff on `total` in the peek, an Error Problem on the case's line (source "Redpanda Connect tests") kept through an edit and cleared by a passing run, and the stale-mock and broken-file states: tested, no issues.
