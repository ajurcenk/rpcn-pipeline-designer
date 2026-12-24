# Change request: `rpcn_check.py links` carries what the assistant's cards show

> **Status (2026-12-24): not landed in rpcn-skills `ec6aa38`** (bundled since story 84): `links`' `data` has no `open_decisions`, `proposed_changes` or `unit_tests`. Open, not yet sent (written by 8.11, 2026-12-17). To send to the rpcn-skills project; the extension's card move waits for it.

## Context

The Redpanda Connect VS Code extension's RPCN AI Assistant (AD-26, epic 8) shows three cards built from the hand-off files beside a pipeline:

- the **note card** of a design turn: the note's file, its status and its open decisions, each with its tag and pick;
- the **Build hint**: `/build` is off, with the reason, while the latest note is not `ready` or holds a `[blocking]` open decision;
- the **report card** of a test turn: the report's file, status and verdict, how many changes it proposes, and the unit-test result ("Unit tests: 3 passed, 0 failed", or "not run").

The editor's design links (story 15) already read `rpcn_check.py links <pipeline>`, so they need no parser of their own. The plan was to move the three cards to `links` data too, so that the skills own the hand-off format in one place. At the pinned copy that data is not enough, so the cards keep the extension's own parsers for now (story 8.11, the user, 2026-12-17).

## The problem today

At the current pinned copy (`3b66fdb`), `links` gives each hand-off file its `state`, `reasons`, `error` and `check`, plus:
- `design.deviations[]` and `design.open`;
- `test_report.verdict`, `pipeline_current`, `design_check[]` and `design_check_summary`;
- `change.pipeline_current` (the `change` entry, `<name>.change.md`).

What the cards need and `links` does not give:

1. **The open decisions.** The note card lists them, and the Build hint turns `/build` off on a `[blocking]` one. Today the extension reads the note's `## Open decisions` bullets itself (`openDecisions` and `hasBlockingDecision` in `src/core/designNote.ts`): `[blocking] <question>.` or `[non-blocking] <question>? Picked: <pick>.`, continuation lines joined.
2. **The proposed changes.** The report card shows how many there are, and on a `fail` with any it says "Apply them with /build" and keeps `/build` on for a pipeline that exists. Today the extension counts the numbered items under `## Proposed changes`, leaving out those whose title ends `(applied by rpcn-test)` (`testReportOf` in `src/core/testReport.ts`).
3. **The unit-test result.** The report card shows the Summary's `Unit tests:` line, and offers Write unit tests on "not run". Today the extension reads that line itself (`unitTestsOf` in `src/core/testReport.ts`).
4. **`design.open` reads as open decisions.** It counts the Deviations rows whose `resolved` is `no`, not open decisions. A reader of SCHEMA.md can take one for the other.
5. **A note before its pipeline exists.** The note card and the Build hint are shown while the note is written, before any `<name>.yaml` exists. `links` refuses that: "pipeline not found", exit 2. So it cannot feed the Design card at all.

## Requested change

Add these fields to `links`' `data`. Each is `null` when its file is missing, malformed or its body cannot be read, as `deviations` is today.

1. **`design.open_decisions[]`**: one object per bullet of the note's Open decisions section, in the note's order. Each has `blocking` (boolean), `text` (the question, without the tag and the `Picked:` part) and `pick` (the pick's text, or `null` when there is none). `None.` or no section gives `[]`. A bullet with neither tag is left out.
   - Cards: the note card (the list) and the Build hint (any `blocking: true` turns `/build` off).
2. **`test_report.proposed_changes[]`**: one object per numbered item under Proposed changes that rpcn-author would apply, with at least its `title`. Items rpcn-test already applied to its own files (`(applied by rpcn-test)`) are left out, or carry `applied: true`. `None.` or no section gives `[]`.
   - Cards: the report card (the count, and "Apply them with /build" on a `fail` with any) and the `/build` rule for a pipeline that exists.
3. **`test_report.unit_tests`**: `{ "passed": <n>, "failed": <n> }`, or the string `"not run"`, from the Summary's `Unit tests:` line; `null` when the report has no such line.
   - Cards: the report card's unit-test line and its Write unit tests offer.
4. **`design.open`**: rename it (for example `open_deviations`), or, if renaming breaks readers, add a SCHEMA.md note that it counts open Deviations rows, not open decisions.
   - Cards: the editor's design lens title ("N open deviations"). Today `src/core/designLinks.ts` (`linksDataOf`, line 112) reads `design.open` and, when it is not a number, counts the open rows of `design.deviations` itself; so a rename must keep `open` beside the new name, or be announced so the extension reads the new one.
5. **A note with no pipeline yet**: a way to read the design entry when `<name>.yaml` does not exist yet. Either `links` accepts a missing pipeline and reports the hand-off files beside the path it was given (the pipeline's own fields marked missing), or it takes a note path (`links --note <name>.design.md`).
   - Cards: the note card and the Build hint during the Design stage. Today the extension reads the note itself through `src/core/designNote.ts` (`designNoteStatus` for its status, `openDecisions` and `hasBlockingDecision` for its decisions), with or without a pipeline.

## What must not change

- Every field `links` gives today keeps its name, shape and meaning, unless item 4 renames `design.open` (then say so in SCHEMA.md and the changelog).
- `links` stays read-only, and still reads hand-off files only beside the pipeline, by naming convention.
- The exit codes for a bad pipeline name stay as they are.

## How to check it

1. **A note with one `[blocking]` and one `[non-blocking] …? Picked: …` decision**: `open_decisions` has both in order, with `blocking` true and false and the second's `pick`. With `None.`: `[]`.
2. **A failing report with two proposed changes, one `(applied by rpcn-test)`**: `proposed_changes` lists one (or two, one with `applied: true`). With `None.`: `[]`.
3. **A report whose Summary says `Unit tests: 3 passed, 1 failed`**: `unit_tests` is `{passed: 3, failed: 1}`. `Unit tests: not run`: `"not run"`. No such line: `null`.
4. **A note with one unresolved Deviations row and two open decisions**: the deviations count is 1, and its name or SCHEMA.md says it counts deviations.
5. **A note with no `<name>.yaml` beside it**: the design entry is read, with its `state` and `open_decisions`, and exit 0.

## Reference

- Extension: story 8.11 (`rpcn-vscode-byoc-plugin`, `_bmad-output/initiative-rpcn-vscode-designer/epic-rpcn-ai-assistant/story-refactor-sweep-plan.md`). The parsers it would replace: `src/core/designNote.ts` (`openDecisions`, `hasBlockingDecision`) and `src/core/testReport.ts` (`testReportOf`, `unitTestsOf`). The `links` reader: `src/core/designLinks.ts`.
- Skills: `scripts/rpcn_check.py` (`cmd_links`), SCHEMA.md `## links`, `docs/integrations/vscode-links-visualization.md`, `rpcn-design/references/design-format.md` (Open decisions, Deviations), `rpcn-test/references/test-report-format.md` (Summary, Proposed changes).
- Once a copy with these fields is pinned, the extension moves the three cards to `links` data. The approval rule and the stage strip keep their own reads of the files.
