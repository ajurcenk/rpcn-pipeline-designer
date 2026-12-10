---
title: 'Write unit tests from the assistant'
type: 'feature'
ticket: '2'
created: '2026-12-09'
status: 'built'
baseline_revision: 'e7d41af0ed57ea667b751121c14202c30a60473b'
route: 'full'
route_source: 'auto'
review: 'quick'
review_source: 'auto'
lenses_ran: ['quick']
review_loop_iteration: 0
context:
  - '{project-root}/_bmad-output/initiative-rpcn-vscode-designer/epic-pipeline-unit-tests/epic-pipeline-unit-tests.md'
  - '{project-root}/assets/rpcn-skills/skills/rpcn-test/references/unit-tests.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** rpcn-test writes and runs a pipeline's `rpk connect test` cases only as part of `/test`, and the assistant never says how they ran or leads to them in the Testing view (story 9.1).

**Approach:** A `/unittests` command and a **Write unit tests** button run rpcn-test on the pipeline as `/test` does (8.9), asking it for the unit tests; the turn shows the report's unit-test result and the test file, with **Show in Testing view**, which opens the Testing view and runs that file there.

## Boundaries & Constraints

**Always:** Same pipeline choice, hint gate, rules and report hand-off as `/test` (story 8.9); rpcn-test runs its full check (no unit-tests-only mode) and writes `<name>_benthos_test.yaml` only when there is none. With a test file already there, every Write unit tests button and `/unittests` say rpcn-test only runs it and never adds cases; the run is still allowed. The unit-test result comes from the report's Summary line (`Unit tests: <p> passed, <f> failed` or `Unit tests: not run`). Show in Testing view goes through 9.1's `PipelineTests` (no second runner).

**Never:** No rpcn-skills change; no new rule for the test file (8.9's stay); no automatic run in the Testing view; no change to `/test`'s own prompt, chips or card beyond the unit-test line and the two actions.

## Decisions (the user, 2026-12-09)

- **Buttons:** **Write unit tests** on a clean build turn (beside Test the pipeline), as a start chip on an attached pipeline (beside Test it and Change it…), and as a chip on an ended `/change` turn (beside `/test`).
- **Report card:** a Test turn's card offers Write unit tests only when its Summary says `Unit tests: not run` and no test file exists.
- **Testing view:** a **Show in Testing view** action, never an automatic run.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| COMMAND | `/unittests` (alone or with text), the active editor's `p.yaml` | a turn running rpcn-test on `p.yaml`, its prompt asking for the unit tests; listed in the composer with a description | no pipeline: the `/test` hint, no run |
| NEW_FILE | no `p_benthos_test.yaml` | rpcn-test writes and runs it; the turn's line "Unit tests: 3 passed, 0 failed · p_benthos_test.yaml" | No error expected |
| EXISTING | `p_benthos_test.yaml` exists | the buttons' hint and the turn say rpcn-test runs it and adds no cases; the file is unchanged | No error expected |
| BUILD_BUTTON | a done build turn, last lint clean | Write unit tests beside Test the pipeline, same enabled state | lint failing: not shown |
| START_CHIP | a pipeline attached, nothing run on it | Write unit tests beside Test it and Change it… | No error expected |
| CHANGE_CHIP | an ended `/change` turn | Write unit tests beside `/test` | No error expected |
| CARD_OFFER | a `/test` report with `Unit tests: not run`, no test file | the card offers Write unit tests | No error expected |
| CARD_NONE | a report with `Unit tests: 3 passed, 0 failed` | the unit-test line, no Write unit tests | No error expected |
| SHOW | Show in Testing view on a turn whose test file exists | the Testing view opens and runs that file; its cases marked | the file gone: the action is not shown |
| NOT_RUN | the report says `Unit tests: not run` | the line "Unit tests: not run" | No error expected |

</frozen-after-approval>

## Code Map

- `src/shared/assistantProtocol.ts` -- `AssistantCommand`/`ASSISTANT_COMMANDS` L164-165, `COMMAND_HINTS` L689, `commandHints` L709, `COMMAND_DESCRIPTIONS` L756, `COMMAND_SKILLS` L763 (`unittests → rpcn-test`), `parseCommand` L769 regex, `isCommand` L891: add `unittests` as `/change` was. `START_CHIP_IDS`/`START_CHIP_LABELS` L149/L479 (a `unittests` chip); turn action ids/labels beside `TEST_PIPELINE_ACTION` ~L653 and `ADD_TEST_SAMPLES_ACTION` (`WRITE_UNIT_TESTS_ACTION`, `SHOW_IN_TESTING_ACTION`); the turn's unit-test line field.
- `src/core/testReport.ts` -- `testReportOf` ~L88: add `unitTests` from the `## Summary` `Unit tests:` line (`{passed, failed}` or `'not run'`, else undefined), with `section()`; unit-test it.
- `src/adapters/vscode/assistantView.ts` -- `run()` L1542 (the `/build`/`/test` no-text rule L1557, the test-hint gate L1581-1593: `/unittests` as `/test`); `runClaimed` L1638-1723 (pipeline as `test`, `turn.testPipeline`, skill, request); `startChips` L848/`startChip` L860; `maskedTurn` L1081-1091 (the design and change turn chips); the build turn's action L1118 and `turnView` L1033-1041 (copy its enable/hint from `testHintOf`); report card L1123-1137 (`reportPreview` for `test` and `unittests` turns; push Write unit tests per the card rule, Show in Testing view when the test file exists); `turnAction` L2490-2515; a `testFileOf(pipeline)` check via `src/core/testCases.ts` `testFileOf` (9.1, same-extension pairing).
- `src/adapters/assistant/agentSdkHost.ts` -- `testPipelineText` L116, `promptFor` L161-177: a unit-tests lead ("Write and run the `rpk connect test` unit tests of the pipeline `x` …") chosen by the request (a mode or flag), keeping `tmpDirRule`; `src/adapters/assistant/host.ts` L21 if a mode.
- `src/adapters/tests/pipelineTests.ts` -- add `runFile(uri)` (the file's items, the existing run profile) beside `run` L152; `src/extension.ts` L323/L523-543: an `AssistantViewOptions` (L477) option `unitTests` (`runFile`), wired. Reveal: `workbench.view.testing.focus`.
- `webview/src/assistant/Turn.tsx` L146-185 (actions; `runRequested` with `turn` for `build`/`test` L178-179: add `unittests`), `Transcript.tsx` L46-56 (start chips), `Composer.tsx` L30/L137, `ReportPreview.tsx` (the unit-test line).
- Rules: `src/adapters/assistant/rules.ts` `TEST_CASES_NAME` L188, `STAGE_ARTIFACTS['rpcn-test']` L203, `RUN_CREATED_NAMES` L233 -- unchanged (a new test file needs no card; editing an existing one asks).
- Tests: `src/test/core/testReport.test.ts`; `webview/src/assistant/Turn.test.tsx`; `src/test/integration/suites/99c-assistant.ts`: the light harness (`FakeAssistantHosts.testScript`/`testReport`, `src/test/helpers/fakeAssistantHost.ts` L165/L178, `hostsFor` ~L1788) for each row, and one fake-model test as L3791-3845 (`FakeMessagesApi`, a `Write` of the test file, `mcp__rpcn__rpcn_test`) for NEW_FILE and SHOW.
- Docs: README "RPCN AI Assistant" L164 (command list L166, the **Test.** paragraph L184), CHANGELOG, `EXPERIENCE.md` L286-296.

## Tasks & Acceptance

**Execution:**
- [x] `src/core/testReport.ts` -- the Summary's unit-test result -- NEW_FILE, NOT_RUN, CARD_*
- [x] `src/shared/assistantProtocol.ts`, `agentSdkHost.ts` -- `/unittests`, its prompt, the ids and labels -- COMMAND
- [x] `src/adapters/vscode/assistantView.ts` -- dispatch, the three buttons, the card rule, the line, the actions -- every row
- [x] `src/adapters/tests/pipelineTests.ts`, `src/extension.ts` -- `runFile` and the option -- SHOW
- [x] webview `Turn.tsx`, `Transcript.tsx`, `Composer.tsx`, `ReportPreview.tsx` -- render -- the button rows
- [x] tests: unit, webview, 99c (light harness each row; fake model for NEW_FILE, SHOW)
- [x] docs: README, CHANGELOG, EXPERIENCE.md

**Acceptance Criteria:**
- Given a built pipeline with no test file, when Write unit tests runs with the fake model, then `p_benthos_test.yaml` is written, the turn says how its cases ran, and Show in Testing view runs it in the Testing view.

## Implementation Notes

- `/unittests` is its own `AssistantCommand` (`COMMAND_SKILLS.unittests = 'rpcn-test'`); the host request carries a flag, `unitTests: true` (not a `mode`: the rules' `mode` checks stay as they are), and `promptFor` leads with `unitTestsPipelineText` in place of the Test line, keeping `tmpDirRule`.
- Test turns are `isTestCommand` (`test`, `unittests`): same pipeline choice, hint gate, report card, Add test samples.
- The "only runs it" words (`existingTestsText`): the build button's and chips' `hint` while on (a tooltip), the state's `unitTestsNote` (composer list line and hint row), and a `/unittests` turn's `testFileNote` (recorded as the turn starts).
- Write unit tests (build turn) and Show in Testing view are recomputed as the turn is posted (`turnView`): the build button's enable/hint follow `testHintOf`; the card's offer goes once a test file is there; Show in Testing view goes once the file is gone.
- Show in Testing view: `workbench.view.testing.focus`, then `PipelineTests.runFile(uri)` (reads the file so it is listed, then `run([item])`).
- 99c: the SHOW tests put a fake `rpk` first on PATH for the extension's own binary (the resolver prefers `rpk` on PATH over `binaryPath`), then restore PATH and refocus the assistant view.

## Plan Change Log

## Review Triage Log

### Pass 1 (Quick lens, 2026-12-09): medium 1, low 4, false 0, maybe-false 0

| # | Finding | Verdict | Evidence | Route |
|---|---------|---------|----------|-------|
| 1 | `pipelineTests.ts` `run()`/`runTests`: a Show in Testing view run (`runFile`) cannot be cancelled: its token is a fresh source nothing cancels, and `run.token` is never watched | medium | `run()` L153 defaults to `new vscode.CancellationTokenSource().token`; `runGroup` L459 listens to that token only; Stop on a `createTestRun` run cancels `run.token`; 9.1's API made it, 9.2 exposes it to the user | patch: watch `run.token` too |
| 2 | `assistantView.ts` `maskedTurn`: the `/change` turn's Write unit tests chip keeps a stale "only runs it" hint when a test file appears later with no run | low | chips are cached in `t.view`; `turnView` recomputes actions, not chips; only a hand-made file in between triggers it | reject (low, a recompute path) |
| 3 | `maskedTurn`: Show in Testing view is never added (and the card's file name stays) when the test file appears or goes after the view was cached with no run | low | the file is checked when `t.view` is built; a run's end rebuilds it; the run itself writes the file before its end | reject (low, rare) |
| 4 | `turnAction`: Write unit tests on a `test` turn runs without re-checking the card rule | low | a stale or forged click still starts a valid `/unittests` with its hint; nothing breaks | reject (low, guard) |
| 5 | `agentSdkHost.ts` `testFileOfPipelineText`: a second pairing regex beside `testCases.ts` `testFileOf` | low | the two agree for workspace-relative `.yaml`/`.yml` today; a direct replacement | patch |

## Verification

**Commands:**
- `npm run compile && npm run test:webview` -- expected: pass.
- `npm run compile-tests`, then `env -u WAYLAND_DISPLAY -u DISPLAY -u XDG_SESSION_TYPE ELECTRON_OZONE_PLATFORM_HINT=x11 xvfb-run -a npx vscode-test --label stable --grep "assistant|testReport|Pipeline test cases"` -- expected: pass.
- The full stable suite twice, then `--label multiroot`, one at a time; never `--label floor`. `vsce package` and `check:vsix -- --vsix <file>`.

**Results (2026-12-09):** `npm run compile` clean; `npm run test:webview` 539 passed; the targeted stable run (`assistant|testReport|Pipeline test cases`) 349 passing; full stable run 1: 2287 passing, 1 pending; run 2: 2286 passing, 1 failing (Cloud view 5.2 `MISSING_COMPONENT nested` timed out at 60 s in a run that took 53 min against 15; it passes when re-run on its own, 137 passing); multiroot 18 passing; `vsce package` and `check:vsix` pass. Manual checks on the dev host: not done.

**Manual checks:**
- Dev host 1.143.1: one real `/unittests` on a pipeline with no test file (the file written, the line, Show in Testing view runs it); the button on a clean build, an attached pipeline and a `/change` turn; on a pipeline with a test file, the hint says it only runs it.

### Orchestrator verification (final, 2026-12-09)

- `npm run compile` and `compile-tests` passed; `npm run test:webview` 539/539; `npm run test:corpus` 190/190.
- After the review patches, the full stable suite twice: 2288 passing, 1 pending, 0 failing each (16 and 15 min); `--label multiroot`: 18 passing. No floor run.
- `vsce package` and `check:vsix`: 72 files, 1.7 MB, no Anthropic package.

## Manual Check

- 2026-12-09, the user, VS Code 1.143.1 dev host, `.vscode-test/story-8-12`: one real `/unittests` on `flows/story92/greet.yaml` (no test file: `greet_benthos_test.yaml` written with no card, the turn's unit-test line), Show in Testing view running it in the Testing view, and on `flows/story73/orders.yaml` (a test file beside it) the Write unit tests chip and `/unittests` saying rpcn-test only runs it: tested, no issues.
