---
id: 72
type: story
title: "Fix a pipeline from its failed test report, one approved edit at a time"
parent: none
covers: []
after: []
assignee: ""
refined: false
hitl: false
risk: high
estimate: ""
---

# Fix a pipeline from its failed test report, one approved edit at a time

## Description

When rpcn-test fails a pipeline, its `<name>.test-report.md` holds a **Proposed changes** section: a unified `diff` per failed check, checked on a copy, never applied (rpcn-test never edits the pipeline). Today the assistant shows the fail verdict with a link to the report (8.9) and the editor marks it **test failed** (8.15), but applying the proposed diffs from the view is outside epic 8. When this is done, a failed report can be fixed from the assistant: **Fix from the report** runs rpcn-author's change mode on that report (its Step 7, `apply-report.md`), each proposed diff comes as an Apply / Skip card as in 8.14, lint runs on the changed files, and **Test again** reruns rpcn-test, so the report's verdict and the strip follow.

## Acceptance Criteria

1. **The way in**
   **Given** a pipeline whose `<name>.test-report.md` has verdict `fail` and at least one Proposed changes item
   **When** a Test turn ends with that verdict, or the user clicks the pipeline's **test failed** design-links lens or its status bar quick pick
   **Then** a **Fix from the report** action is offered, which asks whether to fix all the Proposed changes items or one the user picks; with no Proposed changes item, or a report that is stale (the pipeline changed since it was tested), it is not offered and the reason is shown
2. **One approved edit at a time**
   **Given** **Fix from the report** was chosen
   **When** rpcn-author's change mode applies the report
   **Then** each proposed edit shows as an Apply / Skip diff card (8.14's), an applied one changes only its lines, a skipped one leaves the file byte-identical and is reported, and an item rpcn-author could not apply is listed as not applied with its reason
3. **Lint, then test again**
   **Given** the edits were applied or skipped
   **When** the turn ends
   **Then** lint runs on the changed files (8.14), the turn lists the files changed with +N/−N and Keep / Undo, and a **Test again** chip reruns rpcn-test when the user clicks it (never by itself); the new report's verdict updates the Test stage and the design-links marks
4. **The design note**
   **Given** an applied edit that makes the pipeline differ from its design note
   **When** the turn ends
   **Then** the Deviations row rpcn-author adds is shown, as in 8.14
5. **Tests cover it**
   **Given** the fake host and fake-model suites
   **When** they run
   **Then** they cover a fail report with two proposed items (fix all: one applied, one skipped; fix one: only the picked item's cards), a report with none, a stale report, Undo, and Test again to a pass, each failing before this work; one real run is in the user's manual check

## Boundaries

- Must not change: rpcn-test never edits the pipeline; whole-file writes over an existing pipeline are refused (8.14); a passing report offers nothing new; the report file itself is never edited by the extension.

## References

- parent — none
- related — epic 8 story 8.14, Change an existing pipeline, one approved edit at a time (`_bmad-output/initiative-rpcn-vscode-designer/epic-rpcn-ai-assistant/tickets.toml`, entry 14), the prerequisite: its diff cards, lint and Undo
- related — epic 8 story 8.9, Test hand-off (`_bmad-output/initiative-rpcn-vscode-designer/epic-rpcn-ai-assistant/story-test-hand-off-plan.md`): the fail verdict and report link
- related — epic 8 story 8.15, design links (`_bmad-output/initiative-rpcn-vscode-designer/epic-rpcn-ai-assistant/story-design-links-in-the-editor-plan.md`): the **test failed** lens and status bar item
- epic scope — `_bmad-output/initiative-rpcn-vscode-designer/epic-rpcn-ai-assistant/epic-rpcn-ai-assistant.md`, "Not in this epic: applying `rpcn-test`'s proposed diffs from the view"
- skill rules — `assets/rpcn-skills/skills/rpcn-author/references/change.md` (Step 7: a named `<name>.test-report.md` to apply) and `apply-report.md`; `assets/rpcn-skills/skills/rpcn-test/references/test-report-format.md` (§7 Proposed changes)
- prototype — https://claude.ai/artifact/AMTmvbHVtSS3wKBZudoWtq, artboard ExistingChange (the diff cards)

## Notes

- Decision (the user, 2026-12-05): filed as a backlog story, outside epic 8's scope.
- Prerequisite: epic 8 story 8.14 must be done first (its diff cards, lint and Undo). A backlog ticket cannot name an epic's entry in `after`, so it is recorded here; do not start this before 8.14 is done.
- The bundled rpcn-skills (`3b66fdb`) already let rpcn-author's change mode apply a named test report; no change request to rpcn-skills is expected. Confirm against the pin when this starts.
- Decision (the user, 2026-12-05): **Fix from the report** asks which items to fix: **all** of the report's Proposed changes items, or **one** the user picks from the list (by its title). Each chosen item's edits are still approved or skipped on their own cards.
- Decision (the user, 2026-12-05): **Test again** runs only on the user's action (a chip after the last card), never by itself.
