---
title: 'Test hand-off'
type: 'feature'
ticket: '9'
created: '2026-12-01'
status: 'built'
baseline_revision: '076d7c22732a7456948f21ae1fe2fd79a2185c62'
route: 'full'
route_source: 'auto'
review: 'thorough'
review_source: 'pinned'
lenses_ran: ['quick']
review_loop_iteration: 0
context:
  - '{project-root}/_bmad-output/initiative-rpcn-vscode-designer/epic-rpcn-ai-assistant/epic-rpcn-ai-assistant.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** After a build, nothing tests the pipeline. `/test` is always off, and the view cannot read `rpcn-test`'s report or show its verdict.

**Approach:** `/test`, and a "Test the pipeline" action on a clean build turn, run `rpcn-test` on the stage's pipeline. The turn then shows a report card: the verdict (pass or fail), the report's status, the number of proposed changes, and a link that opens `<name>.test-report.md`. The proposed diffs are never applied from the view.

## Boundaries & Constraints

**Always:**
- **`/test`:**
  - **When it is on:** the stage has a pipeline (`<name>.yaml`/`.yml` beside its note, or the active editor's pipeline) inside the assistant's folder.
  - **When it is off:**
    - with no pipeline: "Build the pipeline first (/build)";
    - with the pipeline outside the folder: 8.7's outside text.
  - **The action:** a clean build turn (no lint failure) gets a **Test the pipeline** action that runs `/test` on that turn's pipeline (a turn-scoped run, like 8.7's chip).
  - **The prompt:** `promptFor` begins "Test the pipeline `<relative path>`."
  - **The skill:** `runClaimed` passes `rpcn-test` and the pipeline.
- **Write rules** (`STAGE_ARTIFACTS['rpcn-test']`):
  - **Allowed with no card:**
    - `Write` or `Edit` of `<name>.test-report.md`;
    - `Write` of a new `<name>_benthos_test.yaml`;
    - `Write` or `Edit` of files the run created (8.7's created-files rule).
  - **Ask:** an `Edit` of an existing `<name>_benthos_test.yaml`.
  - **Denied:** `Write` or `Edit` of the pipeline, its resources and its `.blobl` files ("rpcn-test never changes the pipeline; its fixes are in the report").
  - **Samples:** a `Write` of a new `<name>.samples.json` gets no card. When the file exists in the test panel's format (`{version, mappings:[...]}`), a `Write` or `Edit` of it is denied ("this file holds the Bloblang test panel's samples"). An existing file in `samples@1` format may be edited with no card.
  - **The agent's temporary folder:** `TMPDIR` is set to `<storage>/assistant/tmp`, emptied when each run starts. Writes inside it are allowed with no card, so the dry run's temp files never go under `/tmp` or the user's home.
- **The report card:**
  - **The parser:** `src/core/testReport.ts` (no `vscode` import) gives `{status, verdict: 'pass'|'fail'|null, proposedChanges: number}`. It reads the header `status`, the `**Verdict:**` line of `## Summary`, and the number of entries under "Proposed changes", following `references/test-report-format.md`.
  - **What it shows:** the report's file name, which opens it; a verdict badge (pass in the pass colour, fail in the error colour, unknown muted); the status; "N proposed changes in the report", or "No changes proposed".
  - **On a fail:** the hint "Apply them with /build", since rpcn-author applies a report's changes.
- **The stage strip:** Test ✓ only when the report's verdict is `pass` (it is the file's existence today).
- **Masking:** all new text goes through `mask()`.

**Never:**
- applying or editing the pipeline from the report;
- a diff-apply button;
- writes outside the workspace except the agent's own temporary folder.

## I/O & Edge-Case Matrix

| Scenario | Input | Expected | Error handling |
|---|---|---|---|
| TEST_OFF | No pipeline | `/test` is off with "Build the pipeline first (/build)" | — |
| TEST_ON | A built `x.yaml` | `/test` is on; the prompt names `x.yaml`; skill `rpcn-test` | — |
| ACTION | A clean build turn ends | A Test the pipeline action; clicking it runs a test turn on that pipeline | — |
| PASS | The fake model writes `x.test-report.md` with Verdict pass | The card shows pass; Open opens the report; Test ✓ | — |
| FAIL | A report with Verdict fail and 2 proposed changes | The card shows fail, "2 proposed changes", "Apply them with /build"; no Test ✓ | — |
| NO_PIPELINE_EDIT | The model Writes or Edits `x.yaml` in a test run | Denied | — |
| TEST_FILE | A Write of a new `x_benthos_test.yaml` | No card | — |
| TEMP | A Write in the agent's tmp folder | No card | — |
| OUTSIDE_TMP | A Write to `/tmp/x` | Denied (unchanged) | — |
| NO_VERDICT | A report with no Verdict line | The card shows "Verdict unknown" | — |
| LEAK | The report text and paths | Masked | — |
| SAMPLES_PANEL | `x.samples.json` exists in the panel's format; the model Writes it | Denied; the file is unchanged | — |
| SAMPLES_NEW | No `x.samples.json`; the model Writes one | No card | — |

## Decisions (the user, 2026-12-01)

- **The samples clash:** the test panel's `<name>.samples.json` is protected from test runs, and a change request asks rpcn-skills to use another file name.
- **Temporary files:** the agent's `TMPDIR` is a folder in the extension's storage, emptied at each run start; writes there need no card.
- **Test ✓:** only when the report's verdict is `pass`.

</frozen-after-approval>

## Code Map

- **`src/shared/assistantProtocol.ts`:**
  - `COMMAND_HINTS.test` (l.483-487) becomes null; `commandHints()` (l.498) also takes a test hint.
  - `COMMAND_SKILLS.test` already exists (l.546).
  - The state gains `testHint`; the turn gains `reportPreview`; there is a new `OPEN_REPORT` action and a test action; the parsers are updated.
- **`src/adapters/vscode/assistantView.ts`:**
  - **Following 8.7's build pattern:** `noteBuildHint` (l.829), `stageCache` (l.508), `computeStage` (l.844), the `run()` build branch (l.1072-1084), the `runClaimed` check (l.1114-1121) and `host.start` (l.1172). The empty-rest check (l.1066) allows `test`.
  - **The build turn's end:** `endBuild` (l.1261) adds the Test action when lint is clean. The actions are built at l.768-779 and handled at l.1858-1864.
  - **The report:** a report reader like `readNote` (l.1626), and `reportPreview` in `maskedTurn` (l.753-765).
- **`src/adapters/assistant/agentSdkHost.ts`:** `promptFor` (l.105-116) gets a test line; `AssistantRequest` gains `pipeline?`.
- **`src/adapters/assistant/rules.ts`:** the `STAGE_ARTIFACTS` entry (l.136), the pipeline deny for rpcn-test, and the agent tmp folder in `BoundaryContext`.
- **`src/adapters/assistant/env.ts`:** `TMPDIR` is set to `agentFolders(storageDir).tmp`, created and emptied per run in `agentSdkHost`.
- **`src/adapters/vscode/assistantStage.ts`:** Test ✓ (l.90) reads the verdict.
- **The format:** `assets/rpcn-skills/skills/rpcn-test/references/test-report-format.md`, `report-writing.md`, `samples.md`.
- **Webview:** a new `ReportPreview.tsx` like `NotePreview.tsx`; `Turn.tsx` gets the action; `Composer.tsx` the hint.
- **Tests:**
  - **`fakeAssistantHost.ts`:** a `testScript(verdict)`.
  - **`fakeBinary.ts`:** a `test` branch in `connectScript`.
  - **99c:** the Matrix rows plus fake-model pass and fail runs. Update the "Arrives with the Test hand-off" assertions (`Composer.test.tsx` l.96-97, l.119; `Turn.test.tsx` l.29; 99c l.840, l.1102).

## Tasks & Acceptance

**Execution:**
- [x] `src/core/testReport.ts` (+ test) -- the parser.
- [x] `src/adapters/assistant/{rules,env,agentSdkHost}.ts` (+ tests) -- the rpcn-test rules, the agent tmp folder, the prompt.
- [x] `src/shared/assistantProtocol.ts`, `src/adapters/vscode/{assistantView,assistantStage}.ts` -- `/test`, the action, the report card, Test ✓ by verdict.
- [x] `webview/src/assistant/{ReportPreview,Turn,Composer}.tsx`, CSS (+ tests).
- [x] `src/test/helpers/*`, `src/test/integration/suites/99c-assistant.ts` -- every Matrix row; fake-model pass and fail runs with the report link.
- [x] `rpcn-skills-change-requests/rename-the-samples-file.md` -- ask rpcn-skills to write `<name>.rpcn-samples.json` (or similar) so it never clashes with the extension's test-panel samples file.
- [x] `README.md`, `CHANGELOG.md`.

**Acceptance Criteria:**
- Given a clean build, when the user clicks Test the pipeline, then a fake-model run writes the report, and the turn's card shows its verdict with a link that opens it.
- Given the full stable suite, when it runs, then every earlier test passes.

## Implementation Notes

- **The outside text:** `/test`'s is `PIPELINE_OUTSIDE_HINT`, "The pipeline is outside the folder the assistant works in.", 8.7's sentence with "pipeline" for "note" (a hand-written pipeline may have no note).
- **Which pipeline:** the active editor's pipeline (a `.yaml`/`.yml` holding a config, not `_benthos_test` or `.resources`) first, then the one beside the stage's note; the stage's note already follows the active editor, so the two agree whenever the editor's file has a note. A turn-scoped run (Test the pipeline, the design turn's `/test` chip) uses that turn's pipeline: the build's linted file, else the one beside its note.
- **Clean build:** Test the pipeline needs the turn done, `lintFailing` null and its last lint round at 0 errors (a build whose last round fails offers none).
- **The temporary folder:** `rpcn-test`'s references fix `/tmp` and forbid looking the temp dir up, so `TMPDIR` alone does not move them. The test prompt names the folder (`tmpDirRule`), and the folder is also accepted by the shell rule's path check (`isRpcnCheckCall`) and the rpcn tools' path check (`RpcnToolContext.tmpDir`), so a fix check on a copy there runs; reads inside it need no card. The change request mentions an optional `$TMPDIR` rule for the skill.
- **Samples:** a Write over an existing `samples@1` file asks (only its Edit has no card); an existing file in neither format asks.
- **"Apply them with /build":** shown on a fail with at least one proposed change.
- **Review fixes:** the temp folder is per window, `tmp/<extension host pid>` (global storage is shared), emptied at that window's run start; a window that starts removes the folders of gone pids (`removeStaleAgentTmps`). rpcn-test's no-card files and the report card are tied to the tested pipeline's name (another pipeline's ask). The stage is looked up again 300 ms after the active editor changes, while the view shows. Items `(applied by rpcn-test)` are not counted as proposed changes. Test the pipeline's state comes from `turnPipeline` as each turn is posted.
- **The card's link:** the file name and an **Open report** button both open the report (as the note card and Open note do).

## Plan Change Log

## Review Triage Log

**Pass 1 (Quick lens):** 6 findings. By verdict: medium 3, low 3. By route: 5 patch, 1 rejected.

| # | Finding | Verdict | Route | Evidence / action |
|---|---|---|---|---|
| 1 | Every window shares `<storage>/assistant/tmp`, and each run start deletes it, so a run in window B removes the files of a test still running in window A | medium | patch | `storageDir` is global storage, shared by all windows (as 8.6's session records assume). Patch: a per-window subfolder (`tmp/<extension host pid>`), emptied at that window's run start; at window start, remove the subfolders of processes that are gone (reuse `processAlive`). |
| 2 | The no-card writes for rpcn-test are not tied to the tested pipeline's `<name>`, so a run can rewrite another pipeline's report, and any `*.test-report.md` it writes becomes the card | medium | patch | The `STAGE_ARTIFACTS['rpcn-test']` and `RUN_CREATED_NAMES` regexes ignore `ctx.pipeline`. Patch: match `<pipeline>.test-report.md`, `<pipeline>_benthos_test.yaml` and `<pipeline>.samples.json` only (other names ask), and take the card only from the tested pipeline's report. |
| 3 | The composer's `/test` state goes stale when the active editor changes, so a hand-written pipeline opened later keeps `/test` off | medium | patch | `testHint` is computed only in `refreshStage`/`run()`. Patch: refresh the stage on an active-editor change, debounced and only while the view is resolved and visible (no work while hidden, as in 8.6); the integration test should rely on that refresh, not a manual call. |
| 4 | Fixes rpcn-test already applied to its own files are counted, so the card says "Apply them with /build" when there is nothing for rpcn-author | low | patch | `test-report-format.md` §7: items ending `(applied by rpcn-test)`. Patch: exclude them from the count (and the hint). |
| 5 | The Test the pipeline action's state comes from `t.pipelineFile`, but the run resolves `turnPipeline`, so they can disagree | low | patch | Patch: both use `turnPipeline`, and the action's state is recomputed when the turn's view is posted. |
| 6 | The prompt does not begin with "Test the pipeline", and the temp-folder rule puts an absolute path into the model request | low | rejected | The layout matches 8.7's build line (skill rule first), the reading the plan inherits. The model already receives absolute workspace paths (`cwd`); masking applies to what is shown and logged, not to the agent's own request. |

## Verification

**Commands:**
- `npm run compile && npm run test:webview` -- expected: pass.
- `npm run compile-tests`, then `env -u WAYLAND_DISPLAY -u DISPLAY -u XDG_SESSION_TYPE ELECTRON_OZONE_PLATFORM_HINT=x11 timeout -k 15 900 xvfb-run -a npx vscode-test --label stable --grep "assistant"` -- expected: pass.
- The full stable suite twice, then `--label multiroot` -- expected: all pass. Run one at a time; never `--label floor`.

**Manual checks:**
- One real test run after a build, in the dev host:
  - the report card with its verdict;
  - Open report;
  - Test ✓ on a pass.

### Orchestrator verification (final, 2026-12-01)

- `npm run compile` passed; `npm run test:webview` 515/515; `npm run compile-tests` passed.
- The full stable suite twice: both runs clean, 2068 passing and 1 pending each (16 min). `--label multiroot`: 15 passing. No floor run.

## Manual Check

- 2026-12-01, the user, VS Code 1.143.1 dev host from `.vscode-test`, through their Redpanda ADP endpoint: a real test run after a build, tested with no issues.
- The user checked:
  - `/test` and Test the pipeline;
  - the `rpcn-test` run, with no cards for its own files and the pipeline unchanged;
  - the report card with its verdict, its proposed changes and Open report;
  - Test ✓ on a pass.
- **Still open:** the change request `rpcn-skills-change-requests/rename-the-samples-file.md`, which also asks rpcn-skills to use `$TMPDIR`. The user is to pass it on. Until it lands, the test prompt points the skill at the agent's temp folder, and a test-panel samples file blocks the skill's sample writes.
