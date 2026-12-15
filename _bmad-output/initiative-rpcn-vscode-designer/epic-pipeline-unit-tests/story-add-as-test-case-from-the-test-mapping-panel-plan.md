---
title: 'Add as test case from the Test mapping panel'
type: 'feature'
ticket: '6'
created: '2026-12-14'
status: 'built'
baseline_revision: 'c33a1d210d5b94b2b1e55aa926f3789a323cb1a8'
route: 'full'
route_source: 'auto'
review: 'thorough'
review_source: 'pinned'
lenses_ran: ['quick']
review_loop_iteration: 0
context:
  - '{project-root}/_bmad-output/initiative-rpcn-vscode-designer/epic-pipeline-unit-tests/epic-pipeline-unit-tests.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** A sample checked in the Test mapping panel is lost as a regression check; turning it into an `rpk connect test` case means copying input and output into the test file by hand.

**Approach:** An **Add as test case** button in the panel's sample row takes the selected sample's input and metadata and the latest successful run's output, and appends a case for the panel's processor to the pipeline's `<name>_benthos_test.yaml` (created when missing) through story 9.5's writer, then opens the file at the new case.

## Boundaries & Constraints

**Always:** The case is `name` = the sample's name (a taken name gets the writer's suffix), `target_processors` = the panel's processor (a `processor_resources` item: its label; else its path as a JSON pointer, `pipeline.processors[0].branch.processors[1]` → `/pipeline/processors/0/branch/processors/1`), `input_batch: [{content, metadata?}]` from the run's input (metadata omitted when empty), `output_batches: [[{json_equals: <parsed>}]]` when the output parses as JSON, else `[[{content_equals: <output>}]]`. The input and output are the ones of the run the webview shows (by result id), not the editor's current text. Appends only through `appendTestCase`/`newTestFileText` (every other byte kept, never replaces or reorders a case). The case-building and pointer conversion are pure `src/core`. A `.blobl` panel opened from an importing pipeline targets that panel's processor (story 73).

**Never:** No action on a `generate` panel, a standalone `.blobl` panel (no importing pipeline), a processor in a later YAML document (`documents[i].…`), or while there is no successful run for the shown input (none yet, an error, or the input edited since). No output-metadata conditions; no change to 9.1's runs or 9.5's lens.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| APPEND | `story73` `shape` panel, sample `big order` run ok, test file with 3 cases | case `big order` appended last, file opened with the cursor on its name; Testing view shows 4 cases; Run passes it | No error expected |
| AGAIN | same sample added twice | second case `big order 2` | No error expected |
| CREATE | pipeline with no test file, no `tests:` | `<name>_benthos_test.yaml` written with only that case (no placeholder) | write fails: error naming the file |
| TEXT | output not JSON (`root = "hi"` → `hi`) | `content_equals: hi` | No error expected |
| META | sample meta `{kafka_key: "a"}` | `metadata: {kafka_key: a}` on the input message | No error expected |
| RESOURCE | processor in `processor_resources` with label `shape` | `target_processors: shape` | No error expected |
| NO_RUN | run failed, not run yet, or input edited after the run | button disabled | host re-checks the result id: a message, nothing written |
| NOT_OFFERED | generate panel, standalone `.blobl`, later document | no button | message refused as `SAMPLE_INTENTS` are |
| UNWRITABLE | test file's `tests:` not a sequence, or file unparsable | error: the test file could not be extended, nothing written | as left |
| INLINE | pipeline with its own top-level `tests:` and no test file | case appended to the pipeline's own `tests:` (same writer), the pipeline opened at it | as UNWRITABLE |

## Decisions (the user, 2026-12-14)

- **Inline tests:** a pipeline with its own top-level `tests:` and no test file gets the case appended to that `tests:`; no test file is written beside it.
- **Plan size:** kept whole (about 2,200 tokens).

</frozen-after-approval>

## Code Map

- `src/core/testCaseFromSample.ts` (new) -- `targetOf(processor: {path,label?}, inResources)`: JSON pointer from the dotted path (`[n]`→`/n`, `.k`→`/k`), label for a `processor_resources` item, `undefined` for a `documents[i].` path; `caseFromRun({name, target, content, meta, output})` → `TestCaseValue` (`src/core/testFileWriter.ts` types: `TestCaseValue`, `TestCaseMessage`, `CaseValue`). JSON check: `JSON.parse` succeeds (any JSON value) → `json_equals`.
- `src/core/testFileWriter.ts` -- reuse `newTestFileText(case)` (no comments) and `appendTestCase(text, case)` (`TextInsertion`, suffixes taken names); no change expected.
- Where the case goes: the test file when it exists (even beside inline `tests:`, as 9.5's EXISTS); else the pipeline's own top-level `tests:` when `testCasesOf(pipeline text)` finds one (INLINE, applied as a `WorkspaceEdit` on the open document so undo works); else a new test file. `appendTestCase` already takes any text with a top-level `tests:` sequence.
- `src/core/testCases.ts` -- `testFileOf(fsPath)`, `testCasesOf(text)` (find the new case's line to reveal it).
- `src/shared/bloblangProtocol.ts` -- new `BloblangWebviewMessage` `{type:'addAsTestCaseRequested', resultId: number}` + `parseBloblangWebviewMessage`; unit test `src/test/shared/bloblangProtocol.test.ts`.
- `src/adapters/bloblangPanel/panels.ts` -- `BloblangPanel.receive` (~L500): new branch; add the type to `SAMPLE_INTENTS` (L201) so generate/standalone refuse it; keep the last ok run `{id, content, meta, output, sample name}` from the run loop (~L1080-1115; the `run` message carries `content`/`meta`, L137 protocol) as `setVariable` (L1051) uses a result id; message constants beside L162-224. Processor: `path` (L426), `label` (L428), `uri` (pipeline). Write via an injected seam (as `MappingTestRunner`/`DeleteFile`) defaulting to `vscode.workspace.fs`, then `showTextDocument(testFile, {preview:false, viewColumn: the pipeline editor's or One, selection: the case name})`.
- `webview/src/bloblang/SamplePicker.tsx` -- an `onAddAsTestCase` prop and a `rpcn-bl-btn` button (label constant beside `FROM_PREVIOUS_LABEL` L16), disabled unless given; `webview/src/bloblang/TestPanel.tsx` -- pass it when `okResult` (L750) is for the current input, posting `{resultId}` after `flushSave()`, hidden for generate/standalone.
- `src/adapters/vscode/testFileLens.ts` -- unchanged; its `TEST_FILE_GLOB` watcher refreshes its lens on create.
- Tests: unit `src/test/core/testCaseFromSample.test.ts`; `src/test/adapters/bloblangPanel/panels.test.ts` (APPEND, AGAIN, CREATE, NO_RUN, NOT_OFFERED, UNWRITABLE); `webview/src/bloblang/TestPanel.test.tsx` (button state); integration `src/test/integration/suites/90-bloblang-panel.ts` via `api().bloblangPanels.panelFor(uri, path)` + `handle.receive`, with a real-binary case in `62-unit-tests.ts` that runs the appended case and sees it pass.
- Docs: README "Unit tests (Testing view)", `EXPERIENCE.md` (Test mapping panel + unit tests sections), CHANGELOG.

## Tasks & Acceptance

**Execution:**
- [x] `src/core/testCaseFromSample.ts` + unit test -- target and case -- APPEND, TEXT, META, RESOURCE
- [x] `src/shared/bloblangProtocol.ts`, `src/adapters/bloblangPanel/panels.ts` -- message, last-ok-run, write/append, reveal -- every row
- [x] `webview/src/bloblang/SamplePicker.tsx`, `TestPanel.tsx` -- button and its state -- NO_RUN, NOT_OFFERED
- [x] tests: protocol, panels, webview, integration (90, 62)
- [x] docs: README, EXPERIENCE.md, CHANGELOG

**Acceptance Criteria:**
- Given the `story73` `shape` panel with a sample run ok, when Add as test case is clicked, then the test file opens at a new case named after the sample, the Testing view lists it, and Run marks it passed.

## Implementation Notes

- NOT_OFFERED for a later YAML document needs the webview to know: the snapshot gains an optional `noTestCase: true` (only sent for such a processor, so existing snapshot assertions are unchanged). Generate and standalone panels have no sample controls, so no button.
- The sample name is read from the samples store when the request arrives (the selected sample), not kept per run: a sample switch posts a new `run`, so the result id already pins it.
- The host drops its last ok run on a `run` or `inputEdited` with another input, and when the webview drops its result (no binary, removed), as ticket 32's `offered`.
- An open test file (or the pipeline, INLINE) is extended by a `WorkspaceEdit` (unsaved; the Testing view's Run saves first); a closed one is read and written through the `testFiles` seam (`vscode.workspace.fs`).
- The webview enables the button only while the shown result's run input (the last `run` it posted) equals the input shown and a sample is selected; it posts a pending sample edit first.
- Review pass 1 patches (2026-12-14): the host keeps its last ok run and compares it with the panel's current input (each `run` and `inputEdited`) when the request arrives, replacing the drop-on-another-input note above; INLINE whenever the pipeline's text has a top-level `tests:` (a bad one: `testFileNotExtended`, no file beside it); one request at a time (`addingTestCase`); a non-file pipeline gets `TEST_CASE_NEEDS_SAVED_PIPELINE`; a closed pipeline is read through the store and opened only for INLINE.

## Plan Change Log

## Review Triage Log

### Pass 1 (Quick lens, 2026-12-14): medium 3, low 3, false 0, maybe-false 0

Before the lens: the orchestrator found that a pipeline with inline `tests:` that is not open (a panel from a `.blobl`) got a new test file beside it; patched (the pipeline's text read when not open) with the unit test "INLINE, pipeline not open".

| # | Finding | Verdict | Evidence | Route |
|---|---------|---------|----------|-------|
| 1 | `panels.ts` `receive` / `TestPanel.tsx` `canAddTestCase`: edit the input, type it back: the button is enabled, the host refuses (NO_TEST_CASE_RUN) | medium | the host clears `lastOk` on any `inputEdited` with another input and never restores it; the webview re-enables on a matching `resultInput` | patch: keep `lastOk`, compare with the current input at request time |
| 2 | `panels.ts` `addTestCase` INLINE: a top-level `tests:` that is not a list or does not parse gets a test file written beside the pipeline | medium | the branch needs `testCasesOf(...).kind === 'cases'`; `'none'`/`'unparsable'` fall to `newTestFileText`; the matrix says as UNWRITABLE | patch: INLINE whenever `mayHoldTests` |
| 3 | `panels.ts` `addAsTestCase`: a double click reads the same text twice (case lost, or two same-named cases) | medium | `receive` is not serialized; no in-flight guard; the button stays enabled | patch: single-flight as `sampleFromPrevious` |
| 4 | `panels.ts` `addAsTestCase`: a non-`file` pipeline only logs; the enabled button does nothing visible | low | `testCaseTarget()` looks at the path only, so no `noTestCase`; a direct correction | patch: tell the user |
| 5 | `panels.ts` `addTestCase`: opens the pipeline as a document in the plain CREATE case | low | the orchestrator's INLINE fix opens it to read `tests:`; a side effect | patch: read through the store, open only for INLINE |
| 6 | tests: RESOURCE has no adapter test | low | `targetOf` is unit-tested only; a small test | patch: a panels test on a labelled `processor_resources[0]` |

## Design Notes

- The output is the run's, so a mapping using `now()`, `uuid_v4()` or env vars gives a case that fails later; kept (the user edits the case). No starter comments in the appended case.

## Verification

**Commands:**
- `npm run compile && npm run test:webview && npm run test:corpus` -- expected: pass.
- `npm run compile-tests`, then `env -u WAYLAND_DISPLAY -u DISPLAY -u XDG_SESSION_TYPE ELECTRON_OZONE_PLATFORM_HINT=x11 xvfb-run -a npx vscode-test --label stable --grep "Bloblang panel|Pipeline test cases|testCaseFromSample"` -- expected: pass.
- The full stable suite twice, then `--label multiroot`, one at a time; never `--label floor`. `vsce package` and `check:vsix -- --vsix <file>`, then `npm run compile` again.

**Manual checks:**
- Dev host 1.143.1, `.vscode-test/story-8-12`: in `flows/story73/orders.yaml`'s `shape` panel, Add as test case on a sample: the case appended and opened, shown in the Testing view, Run passes it; a second add gets a new name; a failing sample has the button disabled.

### Orchestrator verification (final, 2026-12-15)

- After the review patches: `npm run compile` and `compile-tests` passed; `npm run test:webview` 542/542; `npm run test:corpus` 194/194; the targeted run (story 9.6, both pinned binaries) 22 passing.
- The full stable suite twice: 2358 passing, 1 pending, 0 failing each (17 and 16 min); `--label multiroot`: 19 passing. No floor run.
- `vsce package` and `check:vsix`: 72 files, 1.7 MB, no Anthropic package; the development bundle rebuilt afterwards.
- The implementer's earlier runs had one Environment view timeout each (ticket 31, untouched code); neither final run repeated it.
