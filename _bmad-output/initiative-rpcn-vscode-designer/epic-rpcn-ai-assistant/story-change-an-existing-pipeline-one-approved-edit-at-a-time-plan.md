---
title: 'Change an existing pipeline, one approved edit at a time'
type: 'feature'
ticket: '14'
created: '2026-12-05'
status: 'built'
baseline_revision: '79cdd862a58bfe893e630c278bd7a0cff2bf92cb'
route: 'full'
route_source: 'auto'
review: 'thorough'
review_source: 'pinned'
lenses_ran: ['blind-hunter', 'edge-case-hunter', 'verification-gap', 'intent-alignment', 'quick']
review_loop_iteration: 1
context:
  - '{project-root}/_bmad-output/initiative-rpcn-vscode-designer/epic-rpcn-ai-assistant/epic-rpcn-ai-assistant.md'
  - '{project-root}/assets/rpcn-skills/skills/rpcn-author/references/change.md'
  - '{project-root}/_bmad-output/initiative-rpcn-vscode-designer/epic-rpcn-ai-assistant/story-start-from-an-existing-pipeline-and-describe-it-plan.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** With a pipeline attached (8.13) the assistant can describe and explain it, but not change it: there is no `/change`, an Edit of the pipeline asks with the generic card (the path only, and **Allow for this session** keyed `Edit` would let every later hunk through), and lint, Deviations and the graph after a turn are `/build`-only.

**Approach:** `/change <request>` (and a **Change it…** start chip) runs rpcn-author's change mode (`references/change.md`) on the attached pipeline. Each Edit of an existing file asks with a **diff card** (Edit N · file · Open diff · the hunk · Apply / Skip), never remembered. The turn then shows lint, the files changed with +N/−N, any Deviations row added, Keep / Undo / Open graph, and the chips **Update the design note** (rpcn-design's re-run) and **/test**.

## Boundaries & Constraints

**Always:** Every Edit of an existing file in a change run asks with its own card and has no session key (except the note's own change edits, NOTE_EDIT). Apply lets the Edit run as sent; Skip denies it with a message saying the user skipped it (the skill reports it and does not retry, `change.md` §6) and the file stays byte-identical. A Write over an existing pipeline file (pipeline, resources, `.blobl`, `.env.example`), an Edit whose `old_string` is the whole file, and MultiEdit or NotebookEdit on them are denied in change mode. Open diff shows the pending hunk applied to the current file (before it runs) in VS Code's diff. Keep / Undo and the files list reuse 8.12's turn files.

**Never:** No headless change (`<name>.change.md` is not offered). No change to describe, explain, design, `/build` on a new pipeline, or test rules; no edit of the bundled skills (a gap goes to `rpcn-skills-change-requests/`). The design note is never rewritten by the change run itself.

## Decisions (the user, 2026-12-05)

- **`/build` on an existing pipeline offers `/change`:** no run, a hint (BUILD_EXISTING).
- **The note's own change edits need no card:** an Edit of the attached pipeline's note that only adds Deviations rows or only changes `updated:` is allowed, listed as "N deviation(s) added", and undone with Undo (NOTE_EDIT).
- **Update the design note** appears only when the turn added a Deviations row (NO_DEVIATION).
- **One plan** (about 2,300 tokens, kept).
- **`/build` still applies a failing test report** (the user, 2026-12-07, review pass 1): when the pipeline's `<name>.test-report.md` is `fail` with Proposed changes, `/build` stays runnable and applies them as today (story 9's "Apply them with /build"); otherwise `/build` on an existing pipeline offers `/change` (REPORT_APPLY). Resolved by a patch in place, not a revert (the user's choice).

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| APPLY | `/change drop test orders` on `flows/p.yaml`; one Edit | a diff card; Apply → only those lines change; lint step; `p.yaml +1 −0`; Keep / Undo | No error expected |
| SKIP | two Edits, the second skipped | second card shows Skipped; that file region byte-identical; the turn reports 1 skipped | the model gets "The user skipped this edit." |
| WHOLE_FILE | Write over `p.yaml`, or Edit with `old_string` = whole file, or MultiEdit | denied with the no-overwrite text, no card | as `NO_OVERWRITE_TEXT` |
| NO_SESSION | a diff card | no **Allow for this session**; a second Edit asks again | No error expected |
| NEW_FILE | the change adds `p.filter.blobl` (absent) | Write asks with the normal card (created file); listed `+N` | No error expected |
| OPEN_DIFF | Open diff on a pending card | VS Code diff: current file ↔ file with the hunk | hunk not found: a message, card stays |
| DEVIATION | the change departs from the note | the note row in the files list says "1 deviation added" | No error expected |
| UNDO | Undo after Apply | files restored byte-identical (8.12) | as 8.12 |
| NO_PIPELINE | `/change` with no attachment | the hint to attach a pipeline, no run | No error expected |
| LINT_FAIL | lint still failing after 3 revisions | the lint-failing state as for `/build` | as 8.7 |
| BUILD_EXISTING | `/build` on `p.design.md` while `p.yaml` exists | no run; a hint that the pipeline exists, offering `/change` | No error expected |
| NOTE_EDIT | a change run's Edit of the attached pipeline's `<name>.design.md` that only adds Deviations table rows or only changes `updated:` | allowed with no card; the note row says "1 deviation added"; **Update the design note** chip shown | any other note Edit: a diff card |
| REPORT_APPLY | `/build` on `p.design.md` while `p.yaml` exists and `p.test-report.md` is `fail` with Proposed changes | `/build` runs (rpcn-author applies the report) | No error expected |
| NO_DEVIATION | a change turn that added no Deviations row | no **Update the design note** chip; **/test** chip shown | No error expected |

</frozen-after-approval>

## Code Map

- `src/shared/assistantProtocol.ts` -- `AssistantCommand` L159 (`design|build|test`), `COMMAND_SKILLS` L690, `parseCommand` L696-699, `COMMAND_HINTS` L619, `COMMAND_DESCRIPTIONS` L684, `AssistantStartChipId` L147 ("8.14 adds Change it…"), `START_CHIP_LABELS` L444, `AssistantApprovalView` L281 (add an optional edit diff: file, old/new text, index).
- `src/adapters/assistant/rules.ts` -- `decide` L359-432; `BoundaryContext.mode` L74 (`describe|explain`: add `change`); `NO_OVERWRITE_TEXT` L228 and the author Write rule L410 (`isOwnPipelineFile` L212); generic ask `sessionKey: tool` L420s (change: `null`); `approvalSummary` L998 / `approvalDetail` L988.
- `src/adapters/assistant/agentSdkHost.ts` -- `promptFor` L150-163 (a change lead naming the attached pipeline, hitting `change.md`'s trigger), ctx L209-215 (`pipeline` from the attachment, `mode: 'change'`), `ask()` L410-424 and `canUseTool` L464-486 (pass Edit `old_string`/`new_string`; deny text for Skip), PreToolUse snapshots L435-448.
- `src/adapters/vscode/assistantView.ts` -- `run()` L1443-1507, `startChip` L802-806, `runClaimed` L1509+ (attachment L1532); `openApprovals` L1858, `decideApproval` L1974, `settleApproval` L2001; `turnFiles` L228-253; `endBuild` L1707-1720 and the `command === 'build'` gates at L1023, L1040, L1642, L1686, L1814 (extend to `change`); `openFileDiff` L2255-2284 and `BEFORE_SCHEME` L169 (a pending-hunk scheme beside it); `keep` L2179, `undo` L2195-2240.
- `webview/src/assistant/` -- `ApprovalCard.tsx` (a diff variant: header, hunk lines, Apply / Skip, Open diff), `Composer.tsx` L29 (`/change`), `Turn.tsx` L146-147, `NotePreview.tsx` L59-68 (deviations, build-only), next-step chips.
- `src/core/designNote.ts` L195 `addedDeviations`; `src/shared/lineDiff.ts`.
- Tests: `src/test/helpers/fakeAssistantHost.ts` (`waitApproval` hard-codes `tool: 'Bash'` L285; `write` is unconditional L259-274: add an approval-gated Edit step); `src/test/helpers/fakeMessagesApi.ts`; `src/test/integration/suites/99c-assistant.ts` (patterns: NO_OVERWRITE/EDIT_EXISTING ~L3503, HAPPY_AUTHOR ~L3443, DESCRIBE ~L3651, UNDO_EDIT ~L905, KEEP ~L994); `src/test/adapters/assistant/rules.test.ts`; `webview/src/assistant/AssistantView.test.tsx`, `Turn.test.tsx`, `NotePreview.test.tsx`.
- Skills (read only): `assets/rpcn-skills/skills/rpcn-author/references/change.md` §6 (one Edit per hunk, a refused Edit not retried, lint up to 3, a departure = two note Edits); `rpcn-design/references/rerun.md` (a whole-note Write).
- Deferred to 8.14 (`deferred-work.md` L238-244): `/build` on a note whose pipeline exists may enter change mode; headless `<name>.change.md` (out: Never).

## Tasks & Acceptance

**Execution:**
- [x] `src/shared/assistantProtocol.ts` -- `change` command, chip, hint, description; the approval view's optional `edit` -- APPLY, NO_PIPELINE
- [x] `src/adapters/assistant/rules.ts` -- `mode: 'change'`: whole-file denial, no session key on Edits of existing files, the note-edit allow (Deviations rows or `updated:` only) -- WHOLE_FILE, NO_SESSION, NOTE_EDIT
- [x] `src/adapters/assistant/agentSdkHost.ts` -- the change prompt lead and ctx; Edit text into the approval; the Skip deny message -- APPLY, SKIP
- [x] `src/adapters/vscode/assistantView.ts` -- `/change` and **Change it…** runs; Apply / Skip; Open diff of a pending hunk; the `build` gates extended to `change`; skipped count; the chips (Update the design note only on a deviation); `/build` on an existing pipeline offers `/change` (`noteBuildHint`) -- every row
- [x] `webview/src/assistant/*` -- the diff card, `/change` in the composer, the chips -- APPLY, SKIP, OPEN_DIFF
- [x] tests: rules table, fake host (gated Edit step), fake-model (Apply, Skip, whole-file Write, lint, Undo, deviation), webview card tests -- every row
- [x] `README.md`, `CHANGELOG.md`, `EXPERIENCE.md` (the change flow) -- docs

**Acceptance Criteria:**
- Given the existing assistant, rules and webview suites, when they run, then they pass unchanged.

## Design Notes

The diff card is an approval with an `edit` payload, so it rides the existing approval round-trip (`canUseTool` blocks until Apply / Skip); no new waiting mechanism.

## Implementation Notes

- Protocol: `AssistantCommand` gains `change` (listed last, so `/design`, `/build`, `/test` keep their places); start chip `change` ("Change it…") puts `/change ` in the composer (the host's `startChip('change')` returns `empty`); the state's optional `changeHint` (`NO_ATTACHMENT_CHANGE_HINT`, or the attachment's own hint); an approval's optional `edit` (index, file, old/new text); a file row's `deviations`; a turn's `skippedEdits`; a chip's optional `request` (Update the design note sends `updateNoteRequest(note)` as a `/design` run); `openEditDiff`; step approvals `applied` / `skipped` ("Applied", "Skipped").
- Rules (`decideChange`, after the TMPDIR and run-created allows): the WHOLE_FILE denies use `NO_CHANGE_OVERWRITE_TEXT`, which starts with NO_OVERWRITE_TEXT's own words ("rpcn-author never writes over an existing pipeline") but drops "the skill asks for a new name", which would mislead change mode. A Write over the pipeline's note is denied (`NO_NOTE_REWRITE_TEXT`). Every other write of an existing file asks with no key; a new file asks with the tool's key (risky names: none).
- `createdFiles` is now filled when a new file's first write lands (PostToolUse), not as it is snapshotted (PreToolUse): otherwise a change run's new `.blobl` Write was allowed by canUseTool before its card. Author and test runs behave as before (their new files are allowed by their stage rule anyway).
- BUILD_EXISTING: a note whose own hint is none (ready, no blocking decision) but whose `<name>.yaml`/`.yml` exists gets `PIPELINE_EXISTS_BUILD_HINT`; a draft or blocked note keeps its own hint.
- Existing tests changed because the frozen intent changes their behaviour: the start chips (8.13 HAND_WRITTEN, NOTE_EXISTS, BUSY, outside) now include `change`; NOTE_EXISTS and RELOAD expect `PIPELINE_EXISTS_BUILD_HINT` for a ready note with its pipeline; 8.7's fake-model NO_OVERWRITE uses `x.resources.yaml` (a `/build` no longer runs with `x.yaml` present); the webview parsers accept the `change` chip; the composer's list has four commands.
- Claude Code no longer has a MultiEdit tool: the fake-model test accepts its "No such tool" error; the rule is covered in `rules.test.ts`.

## Plan Change Log

- Review pass 1 (2026-12-07), intent gap (triage #1): the user added the REPORT_APPLY decision and matrix row to the frozen block (`/build` still applies a failing test report); resolved as a patch in place, by the user's choice, instead of a revert. KEEP: everything else the implementation does.

## Review Triage Log

### Pass 1 (thorough: blind-hunter, edge-case-hunter, verification-gap, intent-alignment, quick; 2026-12-07): high 0, medium 7, low 15, false 6, maybe-false 0

| # | Finding | Verdict | Route | Evidence / action |
|---|---------|---------|-------|-------------------|
| 1 | A failed report card says "Apply them with /build", but `/build` is now off whenever the pipeline exists, which a tested pipeline always does (edge, quick) | medium | intent_gap | `ReportPreview.tsx` L32, `noteBuildHint`. The user answered (REPORT_APPLY) and chose a patch in place over a revert; `review_loop_iteration` 1. |
| 2 | A change turn counts lints of its TMPDIR copies (`change.md` §4) as lint rounds, so a clean or fully skipped change can show "lint still fails after 3 revisions" (intent, edge, quick) | medium | patch | `event.lint` pushed for every lint in a change turn; only lints of workspace files count. |
| 3 | `replace_all` is dropped from the card, so Apply may change every occurrence while the card shows one hunk (blind, edge, quick) | medium | patch | `AssistantEditView` has no `replaceAll`; carry it and say so on the card. |
| 4 | Any falsy `ask()` for a change-mode Edit (Stop, withdrawn card, a generic card's Deny) sends "The user skipped this edit." (blind, edge, quick) | medium | patch | `agentSdkHost.ts` ~L505; use it only for an explicit Skip of a card that carried an edit. |
| 5 | The card's hunk prints every old line as removed and every new line as added, so shared context lines show twice (blind) | medium | patch | `hunkLines`; trim the common leading and trailing lines as context. |
| 6 | An open Open-diff tab reloads with an empty right side once the card is decided or the run ends (blind, edge) | medium | patch | `pendingContents` deleted on settle and cleared at run end; the provider returns `''`. Fall back to the file's current text. |
| 7 | A row inserted above the Deviations table's `|---|` line, or above its header, passes `onlyAddsDeviationRows` with no card (edge) | medium | patch | Only the lines are checked, not where they go; require insertion after the separator. |
| 8 | A MultiEdit of the note gets the generic card (edge, quick) | low | patch | Deny MultiEdit and NotebookEdit of the note in change mode, as for the pipeline files. |
| 9 | An Edit of a file that does not exist in change mode offers "Allow Edit for this session" (edge) | low | patch | The fallthrough keeps `sessionKey: tool`; `null` for Edit. |
| 10 | `changeHint()` ignores `testHintOf`, so the composer allows `/change` and the run then returns disabled with no hint (edge) | low | patch | Return the same hint the run checks. |
| 11 | `deviationsAddedText` imported in `assistantView.ts` and unused (blind) | low | patch | Delete. |
| 12 | README and CHANGELOG list different denied tools (MultiEdit vs MultiEdit or NotebookEdit) (blind) | low | patch | Make them match, after #8. |
| 13 | The diff card has no accessible description ("The assistant asks to …") and no Copy path (blind) | low | patch | Direct correction. |
| 14 | No test reads the Open diff's right document through the provider (verification-gap) | low | patch | Assert the pending document's text. |
| 15 | No test checks the design turn's `/build` chip when the pipeline exists (verification-gap) | low | patch | Add the chip assertion. |
| 16 | No test checks the "asked you" badge on applied and skipped rows (verification-gap) | low | patch | Add a StepRows case. |
| 17 | `openEditDiff` says "no longer in the file" when the hunk occurs twice (blind) | low | reject | Claude Code's Edit itself refuses a non-unique `old_string`; rare and harmless. |
| 18 | A Write or whole-file Edit over an existing non-pipeline file only asks (blind, intent) | low | reject | It still asks with a card; the frozen Always names the pipeline files. |
| 19 | The whole-file check misses an `old_string` covering all but one line (blind) | low | reject | Every such Edit still asks with its own diff card. |
| 20 | No-card Deviations rows do not check that the note is `ready` or limit their count (blind) | low | reject | `addedDeviations` counts them on the turn and Undo reverts them; #7 limits where they go. |
| 21 | The 8.7 NO_OVERWRITE integration test moved to `x.resources.yaml` (blind) | low | reject | A build cannot reach an existing `x.yaml` now; the rules table covers the Write rule. |
| 22 | The AC "existing suites pass unchanged" is not met: assertions were edited (edge, quick) | false | reject | Each edited assertion follows a frozen decision (BUILD_EXISTING, the new chip and command); recorded in Implementation Notes. |
| 23 | `/build` cannot re-run after a failed partial build (blind) | false | reject | The user's decision (BUILD_EXISTING); `/change` works on the partial file. |
| 24 | The `createdFiles` move to PostToolUse gives a build's new file a card (edge) | false | reject | A build's new files are `STAGE_ARTIFACTS` (`newOnly` Write), allowed before `createdFiles` is read. |
| 25 | The note's own Edits skip the card (intent D1) | false | reject | The user's decision (NOTE_EDIT). |
| 26 | Update the design note is conditional (intent D5) | false | reject | The user's decision (NO_DEVIATION). |
| 27 | No test reaches the real skill or a real diff editor (intent) | false | reject | The manual check runs one real `/change`; #14 adds the provider check. |

## Verification

**Commands:**
- `npm run compile && npm run test:webview` -- expected: pass.
- `npm run compile-tests`, then `env -u WAYLAND_DISPLAY -u DISPLAY -u XDG_SESSION_TYPE ELECTRON_OZONE_PLATFORM_HINT=x11 xvfb-run -a npx vscode-test --label stable --grep "tracer path|rules|assistant|story 8.14"` -- expected: pass.
- The full stable suite twice, then `--label multiroot` -- all pass; one at a time; never `--label floor`.
- `vsce package` and `check:vsix -- --vsix <file>` -- expected: pass.

**Manual checks:**
- Dev host 1.143.1 on `.vscode-test/story-8-12`, `flows/redpanda_to_iceberg.yaml` attached, one real `/change`: diff cards, Apply and Skip, Open diff, lint, the files list, Undo.


### Orchestrator verification (final, 2026-12-08)

- `npm run compile` and `compile-tests` passed; `npm run test:webview` 532/532.
- The full stable suite after the review patches, five runs: runs 1-3 each had one timeout in a different test outside this story (Live Bloblang diagnostics NO_BINARY; Environment view HOVER CURRENT; 8.7 HAPPY_AUTHOR fake model), each passing alone (twice, twice, six times); runs 4 and 5 clean, 2229 passing and 1 pending (16 and 15 min). Recorded in `deferred-work.md`. `--label multiroot`: 16 passing. No floor run.
- `vsce package` and `check:vsix`: 72 files, 1.7 MB, no Anthropic package.

## Manual Check

- 2026-12-08, the user, VS Code 1.143.1 dev host, Redpanda Connect 4.120.0, `.vscode-test/story-8-12/flows/kafka_to_iceberg` (built with `/build`, then attached): the Change it… chip, `/build`'s pipeline-exists hint, one real `/change` with diff cards, Open diff, Apply and Skip, lint, the files list, the chips and Undo: tested, no issues.
