---
title: 'Fix a pipeline from its failed test report, one approved edit at a time'
type: 'feature'
ticket: '72'
created: '2026-12-22'
status: 'built'
baseline_revision: '1ac4fccae62169510aff2b1cac272519db5ad0b5'
route: 'full'
route_source: 'auto'
review: 'thorough'
review_source: 'pinned'
lenses_ran: ['blind-hunter', 'edge-case-hunter', 'verification-gap', 'intent-alignment', 'quick']
review_loop_iteration: 1
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** A failed rpcn-test report holds proposed diffs that rpcn-test never applies. Today they can be applied only by `/build` in rpcn-author's build mode (8.14's REPORT_APPLY exception), with no diff cards, no item pick and no Test again, and with a whole-file write over the pipeline allowed.

**Approach:** **Fix from the report** runs rpcn-author's change mode (8.14) on a failed, current report. It asks whether to fix all the Proposed changes items or one picked by title. The run is a `change` turn with a lead prompt that names the report (Step 7, `apply-report.md`), so each hunk is an Apply/Skip diff card, lint runs, the files list Keep/Undo, and a **Test again** chip reruns rpcn-test only on click. It is offered on the report card after a Test turn, and as a new "Fix from the report" lens and status bar pick item in the editor. `/build` loses its REPORT_APPLY exception.

## Decisions

- **The user, 2026-12-05 (the story):**
  - the fix asks for all items or one by title, and each item's edits are still approved card by card;
  - Test again runs only on the user's click.
- **The user, 2026-12-22:**
  - REPORT_APPLY is dropped: `/build` on an existing pipeline always points to `/change`;
  - criterion 4 (Deviations) is kept and tested on the fake host. The bundled skill adds no Deviations row when it applies a test report, so a real run won't show one;
  - the editor gets an extra **Fix from the report** lens next to the test lens, and a pick item in the status bar quick pick. The test lens still opens the report.
- **The user, 2026-12-22 (review loop 1):**
  - fixing item by item is fix, Test again, fix the next. After a partial fix the report is stale, and its off reason says to test again;
  - in the editor, when the fix is off, the status bar quick pick shows an entry "Fix from the report — <reason>" that shows the reason in a message when chosen. The lens stays hidden when off.

## Boundaries & Constraints

**Always:**
- **Offered only when** the pipeline's `<name>.test-report.md`:
  - is `status: ready` with verdict `fail`;
  - has at least one Proposed changes item not marked `(applied by rpcn-test)`;
  - is current: the sha256 of every `inputs` file in its header, path relative to the report's folder, matches.

  Otherwise it is shown off, with the reason: no proposed changes, the pipeline changed since it was tested, or not a failed report.
- **The pick** (host side): "All N items", then each item as "<number>. <title>". Escape cancels with nothing run.
- **The run:**
  - It is `command: 'change'` on the report's pipeline (not the attachment's), with the request carrying the report and the picked item.
  - The lead prompt says to apply the test report `<report>` (Step 7), interactively: one hunk per Edit, the user applies or skips each, never edit the report, write no `.change.md`. With one item: apply only item N "<title>" and leave every other item untouched.
  - 8.14's diff cards, skip text, lint rounds, files with Keep/Undo and Deviations rows all apply unchanged.
- **Test again:** on a change turn that carries a report, the `/test` chip reads **Test again**. It runs rpcn-test only on click, and its new report updates the Test stage and the design-links marks.
- **The report file is never written** by the run: a Write or Edit of `<name>.test-report.md` in a change run is denied.

**Never:**
- running the fix or Test again by itself;
- an item pick enforced by the rules (it would also block lint revisions);
- changing rpcn-test (it never edits the pipeline), 8.14's change mode for other requests, or the passing-report card.

## I/O & Edge-Case Matrix

| Scenario | State | Expected |
|---|---|---|
| OFFER | A Test turn ends `fail`, 2 items, current | The report card offers Fix from the report |
| NONE | `fail`, no items (or all applied by rpcn-test) | Fix off, with "no proposed changes" |
| STALE | The pipeline changed after the test | Fix off, with "The pipeline changed since it was tested" |
| PASS | `pass` | Nothing new |
| PICK_ALL | Fix → All 2 items | A change run naming the report, no item; one hunk applied, one skipped: the file changes only at the applied hunk; the skip is reported |
| PICK_ONE | Fix → item 2 | The lead names only item 2; only its cards |
| CANCEL | Escape on the pick | Nothing runs |
| NOT_APPLIED | rpcn-author reports an item not applied | Listed with its reason |
| LINT_KEEP_UNDO | After the cards | Lint on the changed files; files +N/−N, Keep/Undo; Undo restores |
| TEST_AGAIN | Click Test again | rpcn-test runs; a `pass` report updates the Test stage and the lens |
| DEVIATION | The fake run adds a Deviations row | Shown, as in 8.14 |
| REPORT_SAFE | The run Edits the report | Denied |
| BUILD | `/build` on that note's existing pipeline | Off, with `PIPELINE_EXISTS_BUILD_HINT` (REPORT_APPLY gone) |
| LENS_PICK | Editor, a failed current report | A "Fix from the report" lens and status bar pick item, which open the assistant with the pick |

</frozen-after-approval>

## Code Map

- **`src/core/testReport.ts`:**
  - `testReportOf` returns `{status, verdict, proposedChanges, unitTests}`; `itemTitles` (:76) is private.
  - Export `proposedChangeItems(text)` → `{number, title}[]`, without the `(applied by rpcn-test)` items, and `reportInputs(text)` (the header's `inputs`: `- file:` / `sha256:`, quoted values, relative paths like `../x.resources.yaml`).
  - The current check (sha256 of the raw bytes, as `rpcn_check.py` `sha256_file`) goes in the adapter, which reads files.
- **`src/adapters/vscode/assistantView.ts`:**
  - REPORT_APPLY is `pipelineExistsForBuild` (:397-409): make it true whenever the pipeline exists.
  - The report card's actions are at :1188-1215; add `FIX_FROM_REPORT_ACTION`, off with its reason as hint.
  - The change run takes its pipeline from `changing ? this.attachment` (:1737); a fix takes the report's pipeline.
  - The chips after a change turn are at :1145-1154 (`/test` is labelled Test again when the turn carries a report).
  - Diff cards :2089, lint :2042, Deviations :1936/:1164/:1237.
  - The pick is a host quick pick behind a test seam (as `DesignLinksStatus.pick`).
- **`src/shared/assistantProtocol.ts`:**
  - `APPLY_WITH_BUILD_TEXT` (:706) is replaced by the action;
  - `proposedChangesText`;
  - the request gains `report?` and `reportItem?: {number, title}`;
  - the action and texts; `TEST_CHANGED_LINE` is reused for stale.
- **`src/adapters/assistant/agentSdkHost.ts`:** `changePipelineText` :160 and `promptFor` :184-196. Add `fixFromReportText(pipeline, report, item?)`.
- **`src/adapters/assistant/rules.ts`:** `decideChange` :461 and `TEST_REPORT_NAME` :253. Deny a Write or Edit of the pipeline's test report in a change run.
- **Design links:**
  - `src/core/designLinks.ts`: lens titles :182, `statusOf` :346, `pickItemsOf` :373.
  - `src/adapters/vscode/designLinks.ts`: `DesignLinksStatus.choose` :620.
  - Add the lens and pick item when the report is `ready`/`fail`/`pipeline_current` with items > 0. The adapter reads the report; core stays file-free.
  - A new command `redpandaConnect.assistant.fixFromReport(pipelineUri)` (`package.json`) runs Ask about the pipeline, then the pick, then the run.
- **Webview:** `ReportPreview.tsx`: the Fix action in place of the apply text; Test again's label.
- **Skills (read only):** `assets/rpcn-skills/skills/rpcn-author/SKILL.md:33`, `references/change.md:26` and `references/apply-report.md` (one Edit per hunk, report order; a refused Edit means not or partly applied; never writes `.change.md` or the report). The latest pin 894e271 has the same `apply-report.md`.
- **Tests whose expected values change, on purpose:**
  - `99c-assistant.ts:2609` REPORT_APPLY: `/build` is now off with `PIPELINE_EXISTS_BUILD_HINT`.
  - `99c-assistant.ts:1915` ACTION/FAIL: no `APPLY_WITH_BUILD_TEXT`; the actions gain `fixFromReport`.
  - `webview/src/assistant/Turn.test.tsx:260-264`: the apply text becomes the action.
  - `src/test/core/designLinks.test.ts:222` `pickItemsOf`, and the lens counts in `92-design-links.ts:85/118` if a fail fixture has items.
- **New tests:**
  - `testReport.test.ts`: the items and the inputs.
  - The assistant fake host and fake model (`changeScript`, `CHANGE_HUNKS` in `fakeAssistantHost.ts:243-257`; `testReport` and `FAIL_CHANGES` :166-172, which has two items), covering each Matrix row.
  - Rules: REPORT_SAFE.
  - Design links: the lens and the pick item.
  - Webview: the action and Test again.

## Tasks & Acceptance

**Execution:**
- [x] `testReport.ts` + tests: items, inputs.
- [x] `assistantView.ts`, `assistantProtocol.ts`, `agentSdkHost.ts`: the gate, the action and pick, the run, Test again; REPORT_APPLY dropped.
- [x] `rules.ts` + tests: REPORT_SAFE.
- [x] Design links + `package.json` + `extension.ts`: the lens, the pick item, the command.
- [x] Webview + tests.
- [x] `99c-assistant.ts`: the Matrix rows; update the listed tests.
- [x] Docs: `EXPERIENCE.md` (the Test hand-off and the design links), `README.md`, `CHANGELOG.md`.

**Acceptance Criteria:**
- Given any Matrix scenario, when it runs on the fake host or fake model, then the view shows what the row expects, and only the listed tests' expected values change.
- Given a real failed report, in the user's manual check, when Fix from the report → one item runs, then only that item's hunks come as cards, and Test again reruns rpcn-test.

## Implementation Notes

- The user approved the plan with "Approve and continue" (2026-12-22), kept whole at about 2,100 tokens.
- One test outside the listed ones changed its expected value: `99c-assistant.ts` epic 9 story 2 CARD_OFFER's CARD_NONE step (a `/test` turn whose fake report is a `fail` with items) now lists `fixFromReport` (off: stale) between `openReport` and `showInTesting`. It follows from Fix being on every failed Test report card.
- Fix from the report is offered on `/test` turns only (not `/unittests` turns, which also write a report), as the Approach says "after a Test turn".
- The gate lives in `src/adapters/vscode/reportFix.ts` (the sha256 of each header input, as `rpcn_check.py`'s `sha256_file`); the view's pick seam is `AssistantView.pickFixItem`.

## Plan Change Log

- **2026-12-22, review loop 1 (two intent gaps, resolved by the user; see Decisions).** The reviewed implementation is kept, and the patches below are sent to the implementer; it was not reverted. Known-bad states avoided: a click on an off fix that does nothing visible, and a partial fix with no word on why the other items went off. **KEEP:** the gate (`reportFix.ts`), the change-turn reuse, the prompt, the REPORT_SAFE rule, the lens and pick wiring, and the tests.
- **Expected value outside the Code Map's list:** epic 9 story 2 CARD_OFFER/CARD_NONE now lists `fixFromReport` on a failed `/test` report card. It is a direct result of the card action, accepted.

## Review Triage Log

Pass 1 (five lenses): high 0, medium 7, low 9, rejected 2, intent gaps 2 (resolved). The patches were sent through re-engagement.
- **medium: `pipelineOfReport` takes the first YAML input** (it could be a resources or test file). Patch: prefer `<report stem>.yaml`/`.yml` beside the report; else the first input that is not a `.resources.ya?ml` or a test file.
- **medium: no gate check between the pick and the run.** Patch: `fixOf(report)` again after the pick; if off, nothing runs and the reason shows.
- **medium: an off or busy fix is silent** (the card click, the lens, the palette). The card's cached view keeps Fix on after a stale edit. Patch: off and busy show a message with the reason; a card click that finds it off refreshes that turn's view so the card turns off with its hint.
- **medium: two definitions of "current".** The lens and pick use `rpcn_check`'s `pipeline_current`; the card uses the sha256 gate. Patch: the editor's lens and pick count come from `reportFixOf` as well.
- **medium: the editor shows no reason when off** (story AC 1). Patch: a status bar pick entry "Fix from the report — <reason>" (user decision).
- **medium: TEST_AGAIN does not check the editor marks.** Patch: assert the design-links data or lens refreshes after the pass report.
- **medium: the status pick's fix entry is never chosen in tests.** Patch: expose the pick seam, choose the fix entry, assert that the fix command ran.
- **low: `reportInputs` needs exact indents and key order.** Patch: tolerant parsing (any indent, either order), with a test against a report written by the bundled skill's format.
- **low: no inputs reads "the pipeline changed".** Patch: its own hint.
- **low: the report guard keys on the pipeline's name.** Patch: pass the fix's report path in the boundary context and deny writes of that exact file, with a shell command that names it denied too.
- **low: sync hashing on every view build.** Patch: cache by the report's and inputs' mtimes.
- **low: the item title goes into the prompt unescaped.** Patch: quote it with `JSON.stringify` and name the item by number.
- **low: the palette entry shows for every detected file.** Patch: hidden from the palette (`when: false`); the card, lens and pick are the ways in.
- **low: a click while a run goes (`askAbout` queued) never runs the fix.** Patch: a busy message.
- **low: `reportFix.ts` has no unit tests.** Patch: units for the pipeline choice, `../` inputs, a missing input, no inputs and uppercase sha.
- **low: the command title opens a pick but has no "…".** Patch.
- **rejected (low): `AssistantRunStart.mode` optional for every caller.** It is a typing nicety; a union adds churn for no reachable bug.
- **rejected (low): plan bookkeeping.** The orchestrator owns it.

## Verification

**Commands:**
- `npm run compile`, `npm run lint` and `npm run test:webview` -- expected: clean, pass.
- `npm run compile-tests`, then the full `env -u WAYLAND_DISPLAY -u DISPLAY -u XDG_SESSION_TYPE ELECTRON_OZONE_PLATFORM_HINT=x11 xvfb-run -a npx vscode-test --label stable` (a `--grep` that drops `00-activation` fails every later suite's setup) -- expected: pass. One integration run at a time; never `--label floor`. The orchestrator runs the full stable suite twice and multiroot once.

## Orchestrator verification (2026-12-22)

- After the review-loop-1 patches: `npm run compile`, lint and `compile-tests` clean. `npm run test:webview`: 557 passing.
- Full stable suite twice (VS Code 1.151.1): 2484 passing, 1 pending, 0 failing each. `--label multiroot`: 19 passing. No floor run. The test user settings were clean.
- `vsce package` and `check:vsix`: clean; recompiled afterwards.
- Accepted from the implementer:
  - a fix run's shell deny exempts the skills' own `rpcn_check` call, which Step 7's `hash --check <report>` needs;
  - the verdict is read only from the Summary, as `test-report-format.md:58` says (the design-links fixture copy that had it above the Summary was off-spec and was corrected in that test).
