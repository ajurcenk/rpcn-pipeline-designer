---
title: 'Refactor sweep'
type: 'refactor'
ticket: '11'
created: '2026-12-17'
status: 'built'
baseline_revision: 'b02b50833e635175cbc05f54bdf6862bebed352a'
route: 'full'
route_source: 'auto'
review: 'thorough'
review_source: 'pinned'
lenses_ran: ['quick']
review_loop_iteration: 0
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Epic 8's eighteen stories left duplicated helpers, a path expression written out fifteen times, a copied install routine and dead exports. They also left an EXPERIENCE.md promise (8.13), five deferred items that later stories resolved without saying so, and the 2026-12-01 plan to feed three cards from `rpcn_check.py links`, which that data cannot carry yet.

**Approach:** Cleanup only. Deduplicate and delete with no change in behavior. Bring EXPERIENCE.md and `deferred-work.md` up to date. Write one rpcn-skills change request for the `links` fields the cards need. No test's expected values change.

## Decisions

- **The user, 2026-12-17: the `links` move becomes change requests only.** The note card, the Build hint and the report card keep the extension's own parsers (`designNote.ts`, `testReport.ts`). The approval rule and the stage strip need those parsers anyway. One change request asks `links` for the missing fields. The move is later work, done once the skills ship them.
- **The user, 2026-12-17:** the "Story N" comments are left as they are.
- **The user, 2026-12-17:** the skills download and the runtime install share one swap-in helper, as long as every existing test passes unchanged. If one would need a changed expectation, the two copies stay.

## Boundaries & Constraints

**Always:**
- No behavior change: every unit, integration and webview test passes with its expected values unchanged. A test may change only its imports.
- Each deduplicated helper keeps the exact output of every copy it replaces. A copy that differs, even in an edge case, stays as it is.
- The swap-in helper keeps each caller's error paths, cleanup and messages exactly. Its callers' tests are the proof.
- `deferred-work.md`: add only `resolution:` lines in the file's existing style, never edit or delete an entry.

**Never:** editing `assets/rpcn-skills` or `../rpcn-skills`; changing the cards' parsers or their data; renaming the comments' story numbers; a new feature; behavior work from the deferred items (8.1's cost budget, 8.2's other-window runtime removal, 8.14's flaky timeouts).

</frozen-after-approval>

## Code Map

- **Duplicated `countOf`:** `src/adapters/assistant/events.ts:126`, `featureTools.ts:629`, `rpcnTools.ts:418`; `src/core/designLinks.ts:156` (`plural`). Keep one exported copy where the others can import it without a cycle (`core` must not import from `adapters`). Check that the signatures and outputs are the same first.
- **`clip` in `events.ts`:** `events.ts:23-26`, with one caller at :222. It does the same as `oneLine(text, PROGRESS_CHARS)` (:149-152). Replace it only if the outputs are identical.
- **Workspace-relative POSIX path:** `path.relative(ws, x).split(path.sep).join('/')` appears 12 times in `src/adapters/vscode/assistantView.ts` (e.g. :262, :885, :1114, :1192, :1197, :1241), twice in `events.ts` and once in `featureTools.ts`. Add one small helper.
- **Swap-in with backup:** `src/adapters/vscode/skillsDownload.ts:362-386` (`installSkills`) and `runtime.ts:1016-1033` (`installRuntime`). Extract one `swapIn(root, from, final)`-style helper in a place both can import. Their unit tests (the skills-download and runtime tests) must pass unchanged.
- **Dead exports:** `ASSISTANT_TITLE` (`src/shared/assistantProtocol.ts:494`) and `USE_BUNDLED_SKILLS_LABEL` (:620). Delete them after one more grep of `src/` and `webview/src/`.
- **Small assistant-only duplicates:**
  - `isObject` in `src/adapters/assistant/endpoint.ts:172` and `runtime.ts:55` (the one in `assistantProtocol.ts:892` may be the shared home);
  - the zod `file()` description in `featureTools.ts:240` and `rpcnTools.ts:60`;
  - the abortable `sleep` in `assistantFeatures.ts:88`, which matches `logs/platformaticReader.ts:139`; share it only if one module can import the other cleanly.

  The copies outside epic 8 stay.
- **EXPERIENCE.md:** `_bmad-output/initiative-rpcn-vscode-designer/ux-rpcn-vscode-designer/EXPERIENCE.md`, assistant section. Add the start-from-existing entry points, Describe and Explain (the 8.13 plan, line 33; behavior in `story-start-from-an-existing-pipeline-and-describe-it-plan.md`), in the section's style. Check the section also names 8.14's change flow and the 8.8, 8.17 and 8.18 feature tools; add what is missing.
- **deferred-work.md:** `_bmad-output/initiative-rpcn-vscode-designer/deferred-work.md`. Add `resolution:` lines:
  - 8.1's bundle: resolved by 8.4, 8.5 and 8.6, except the per-run cost budget and Windows (backlog story 1), which stay open;
  - 3b66fdb `/build` on an existing pipeline: resolved by 8.14;
  - 3b66fdb `.change.md`: resolved by 8.14;
  - the 8.8 live-data split: resolved by 8.17 and 8.18;
  - the 8.17 log-errors split: resolved by 8.18.

  8.2's runtime removal and 8.14's flaky timeouts stay open.
- **Change request:** a new `epic-rpcn-ai-assistant/rpcn-skills-change-requests/links-card-fields.md`, in the existing files' shape (Context, The problem today, the request, acceptance). Ask `links` for:
  - `design.open_decisions[]` (`blocking`, `text`, `pick`);
  - `test_report.proposed_changes` (the items, excluding those applied by rpcn-test);
  - `test_report.unit_tests` (passed and failed counts, or not run);
  - a rename or doc note for `design.open`, which counts open Deviations rows, not decisions;
  - a way to read a design note before its pipeline exists (today `links` exits 2).

  Name the extension's cards that would use each field.

## Tasks & Acceptance

**Execution:**
- [x] `events.ts`, `featureTools.ts`, `rpcnTools.ts`, `core/designLinks.ts` -- one `countOf`; `clip` replaced by `oneLine`.
- [x] `assistantView.ts`, `events.ts`, `featureTools.ts` -- the workspace-relative path helper.
- [x] `skillsDownload.ts`, `runtime.ts` -- the shared swap-in helper, or both copies kept if a test would change.
- [x] `assistantProtocol.ts`, `endpoint.ts`, `runtime.ts`, `featureTools.ts`, `rpcnTools.ts`, `assistantFeatures.ts` -- the dead exports and the small duplicates.
- [x] `EXPERIENCE.md`, `deferred-work.md`, the new change request -- the docs and records.

**Acceptance Criteria:**
- Given the swept tree, when the full stable suite runs twice and the multiroot suite once, then every test passes and `git diff` shows no change to any test's expected value.
- Given the change request, when a skills maintainer reads it, then each requested field names its shape, the card that uses it and how the extension reads it today.

## Implementation Notes

- **`countOf`:** the four copies were identical; the one copy is `countOf` in `src/core/textLines.ts` (core, so `designLinks.ts` can import it; the adapters import core). `designLinks.ts`'s `plural` is gone.
- **`clip`:** identical to `oneLine(text, PROGRESS_CHARS)`; removed.
- **Workspace-relative path:** `relativePosix(from, to)` in `src/adapters/assistant/rules.ts` (beside `isInside`; `events.ts`, `featureTools.ts` and `assistantView.ts` already import `rules.ts`). 12 uses in `assistantView.ts`, 2 in `events.ts`, 1 in `featureTools.ts` (its outside-the-workspace check unchanged).
- **Swap-in:** `swapIn(root, from, final)` exported from `runtime.ts` (`skillsDownload.ts` already imports it). `installSkills` keeps its `finally` that removes the staging folder; `installRuntime` keeps its outer catch that removes `tmp` and the removal of other versions after the swap. The only order change: in `installSkills` the old copy is now removed just before the staging folder, not just after. Both suites pass unchanged.
- **Small duplicates:** `isObject` is exported from `src/shared/assistantProtocol.ts` and imported by `endpoint.ts` and `runtime.ts`. rpcnTools' `file(what)` is exported and featureTools uses `file('The file')` (the same description). The two `sleep`s differ (`assistantFeatures.ts` resolves at once for `ms <= 0`; `platformaticReader.ts` waits a timer tick), so both stay.
- **Dead exports:** `ASSISTANT_TITLE` and `USE_BUNDLED_SKILLS_LABEL` had no use in `src/`, `webview/src/` or `package.json`; deleted.
- **EXPERIENCE.md:** a new "RPCN AI Assistant: starting from an existing pipeline" section (8.13) before the change flow; the change flow's "8.11's to write" line now points to it. The 8.14 change flow and the 8.8/8.17/8.18 feature tools were already there.
- **Records:** five `resolution:` lines in `deferred-work.md`; the change request is `rpcn-skills-change-requests/links-card-fields.md`.

## Plan Change Log

## Review Triage Log

Pass 1 (Quick lens): high 0, medium 0, low 4, false 0. No code finding. Every finding was confirmed, and all were routed to patch, sent to the implementer through re-engagement.
- **low: the cost budget loses its open record.** The 8.1 entry's `resolution:` line marks it resolved while saying the per-run cost budget stays open. Windows is tracked by backlog story 1, but the budget is tracked nowhere else. Patch: append one new `deferred-work.md` entry for the per-run cost budget (`source_plan` this plan), and point the resolution line at it.
- **low: the change request's list of what `links` gives today leaves out the `change` entry and its `pipeline_current`** (`rpcn_check.py:772-773`), although "What must not change" relies on that list. Patch: add it.
- **low: change-request items 4 and 5 don't say how the extension reads the data today, which the AC asks for.** Item 4: `designLinks.ts:112` reads `design.open` and falls back to counting deviations, so a rename breaks that read. Item 5: today the note is read locally through `designNote.ts` (`designNoteStatus`, `openDecisions`). Patch: say both.
- **low: EXPERIENCE.md's new step 6 under-describes the disabled chips.** Change it… is turned off with the same hint as Describe and Explain (`assistantView.ts:897`), while Test it and Write unit tests take the test hint (`PIPELINE_OUTSIDE_HINT`, checked at `99c-assistant.ts:2440`). Patch: name all five.

## Verification

**Commands:**
- `npm run compile` and `npm run lint` -- expected: clean.
- `npm run compile-tests`, then `npm run test:webview` and `env -u WAYLAND_DISPLAY -u DISPLAY -u XDG_SESSION_TYPE ELECTRON_OZONE_PLATFORM_HINT=x11 xvfb-run -a npx vscode-test --label stable --grep "RPCN AI assistant|assistant event|rpcn tools|feature tools|skills|runtime"` -- expected: pass. One integration run at a time; never `--label floor`. The orchestrator runs the full stable suite twice and multiroot once.
- `git diff --stat -- src/test webview/src/**/*.test.tsx` -- expected: imports only.

## Orchestrator verification (2026-12-17)

- `npm run compile` and lint: clean. `npm run test:webview`: 542 passing.
- Full stable suite twice: 2395 passing, 1 pending, 0 failing each (16 min each), the same count as before the sweep.
- `--label multiroot`: 19 passing. No floor run.
- `git diff --stat b02b508 -- src/test webview/src`: empty, so no test changed. The test user settings were clean afterwards.
- `vsce package` and `check:vsix`: clean; recompiled afterwards.
