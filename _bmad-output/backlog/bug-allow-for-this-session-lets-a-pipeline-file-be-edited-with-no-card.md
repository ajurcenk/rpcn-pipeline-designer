---
id: 77
type: bug
title: "Allow for this session lets a pipeline file be edited with no card"
parent: none
covers: []
after: []
assignee: ""
refined: false
hitl: false
risk: medium
severity: P2
estimate: ""
---

# Allow for this session lets a pipeline file be edited with no card

## Description

When the user picks "Allow Edit for this session" (or Write) on any approval card, the choice lasts for the window and holds in every mode (story 8.5). After that, an Edit of an existing pipeline file outside change mode lands with no card and no diff: in a `/design` turn, through 8.14's "Update the design note" chip, or in rpcn-author's Edits. Change mode's one card per hunk (story 8.14) exists to stop exactly that. It was found by the epic 8 retrospective (R2, AI-2). When this is fixed, a Write or Edit of an existing pipeline file, its resources file or a `.blobl` always asks or shows its diff card, whatever was allowed for the session.

## Reproduction

1. In the assistant, on an approval card for an Edit of any file that is not a stage artifact, pick Allow for this session.
2. Attach an existing `orders.yaml` and send `/design …` (no earlier describe turn on it), or use the "Update the design note" chip after a `/change` turn.
3. Actual: when the model Edits `orders.yaml`, the edit lands with no card and no diff (`decide()` returns `sessionKey: 'Edit'`, which the view's session memory allows).
4. Expected: an approval card, or a diff card, for that edit.

## Cause Hypothesis

- `decide()` (`src/adapters/assistant/rules.ts`) asks with the rememberable key `tool` for every write that is not a stage artifact, pipeline files included.
- The view's session memory (`sessionApprovals`, `src/adapters/vscode/assistantView.ts`) allows any key it holds, for the window's life, whatever the mode.
- Only change mode turns a pipeline Edit into a per-hunk diff card.

## Acceptance Criteria

1. **A pipeline edit is never remembered**
   **Given** the user allowed Edit and Write for this session
   **When** the model writes or edits an existing pipeline file, its `<name>.resources.yaml` or a `.blobl`, in any mode
   **Then** an approval card (or, in change mode, the hunk's diff card) is shown, and the card offers no Allow for this session
2. **Other remembered keys still work**
   **Given** the user allowed Edit for this session
   **When** the model edits any other file the rules ask about
   **Then** it goes through with no card, as today
3. **Change mode is unchanged**
   **Given** a `/change` turn
   **When** the model edits the pipeline hunk by hunk
   **Then** each hunk shows its diff card as today
4. **Tests pin it**
   **Given** the rules' unit tests and the assistant integration tests
   **When** they run
   **Then** a remembered Edit key combined with a pipeline edit outside change mode still gives a card

## Boundaries

- Must not change: the stage artifacts that go with no card (the design note, a new pipeline's files in rpcn-author, rpcn-test's own files); the shell session keys; change mode's diff cards.

## References

- the retrospective — _bmad-output/initiative-rpcn-vscode-designer/epic-rpcn-ai-assistant/epic-rpcn-ai-assistant-retrospective.md, finding R2 and action item AI-2
- the approval boundary — _bmad-output/initiative-rpcn-vscode-designer/epic-rpcn-ai-assistant/story-boundaries-and-approvals-plan.md
- the change flow — _bmad-output/initiative-rpcn-vscode-designer/epic-rpcn-ai-assistant/story-change-an-existing-pipeline-one-approved-edit-at-a-time-plan.md

## Notes

- Decision (the user, 2026-12-17): the rule is "never remember a pipeline edit", not keys scoped to a mode.
