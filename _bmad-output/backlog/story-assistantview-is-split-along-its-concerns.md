---
id: 81
type: story
title: "AssistantView is split along its concerns"
parent: none
covers: []
after: []
assignee: ""
refined: false
hitl: false
risk: high
estimate: ""
---

# AssistantView is split along its concerns

## Description

`src/adapters/vscode/assistantView.ts` is one class of about 2,800 lines and 94 methods holding at least 12 concerns: the attachment, access and runtime gating, the stage strip, turn and transcript state, run orchestration, host-event mapping, approvals and session keys, session files, Keep/Undo and diffs, note and report reading, design links and the graph, and masking (epic 8 retrospective A2, AI-8). Each epic 8 story and stories 72 and 79 added a slice to it. When this is done, focused modules under `src/adapters/vscode/assistantView/` each own one concern with its own state; `AssistantView` keeps the `WebviewViewProvider`, the messaging, the wiring and, until story 83, the run core and host events; and no behavior changes.

## Acceptance Criteria

1. **No behavior change**
   **Given** the split
   **When** the full stable suite runs twice and the multiroot suite once
   **Then** every test passes and no test's expected value changes; a test may change only its imports or how it reaches a seam that moved
2. **Focused modules**
   **Given** the split
   **When** a developer opens the assistant's view code
   **Then** the pure helpers and types, gating (access, runtime, skills), the turn render, the stage strip, approvals and session keys, Keep/Undo and diffs, the attachment and the turn actions each live in their own module under `src/adapters/vscode/assistantView/`; `AssistantView` keeps the provider, the webview messaging, the wiring, and (for now) the run core and host-event mapping; no module imports another's private state, and none imports `assistantView.ts`
3. **The public surface stays**
   **Given** `extension.ts` and the test API
   **When** they use `AssistantView`
   **Then** its public methods and test seams keep their names and behavior (or are re-exported), so callers change only their imports
4. **No layering break**
   **Given** the architecture's rules (AD-15, AD-26)
   **When** the import graph is checked
   **Then** no new cycle and no new cross-adapter import appear, and `src/adapters/assistant/*` still imports no `vscode`

## Boundaries

- Must not change: any user-visible text, state, card, step or chip; the host protocol and the webview protocol; the rules (`rules.ts`); the tests' expected values.

## References

- the finding — _bmad-output/initiative-rpcn-vscode-designer/epic-rpcn-ai-assistant/epic-rpcn-ai-assistant-retrospective.md, A2 and AI-8
- the architecture — _bmad-output/initiative-rpcn-vscode-designer/architecture-rpcn-vscode-designer/architecture-rpcn-vscode-designer.md, AD-15 and AD-26
- the same kind of cleanup for metrics — _bmad-output/backlog/story-the-metrics-and-access-code-is-split-and-its-duplicates-merged.md (story 63)

## Notes

- Decision (the user, 2026-12-22): AI-8 is filed as two stories, this one for `AssistantView` and story 82 for its test suite; this one first.
- Decision (the user, 2026-12-22): the run core and host-event mapping (`run`, `runClaimed`, `event`, about 650 lines touching about 20 fields) stay in `AssistantView` for this story; moving them is backlog story 83.
- Decision (the user, 2026-12-22): the modules live in `src/adapters/vscode/assistantView/`, so they are not confused with the vscode-free `src/adapters/assistant/`.
