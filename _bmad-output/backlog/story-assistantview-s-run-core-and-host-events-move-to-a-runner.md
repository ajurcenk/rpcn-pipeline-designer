---
id: 83
type: story
title: "AssistantView's run core and host events move to a runner"
parent: none
covers: []
after: [81]
assignee: ""
refined: false
hitl: false
risk: high
estimate: ""
---

# AssistantView's run core and host events move to a runner

## Description

Story 81 split `AssistantView` along its concerns but left its run core and host-event mapping in place (`run`, `runClaimed`, `addTurn`, `endTurn`, `endBuild`, `openBuiltPipeline`, `event`, the session files and `newConversation`; about 500 lines touching about 20 fields; `state` and `receive` stay with the view), the most entangled part. When this is done, they live in a runner module under `src/adapters/vscode/assistantView/` over a shared turn store (turns, current, status, error), `AssistantView` is the provider, the messaging and the wiring (about 450 lines), and no behavior changes.

## Acceptance Criteria

1. **No behavior change**
   **Given** the move
   **When** the full stable suite runs twice and the multiroot suite once
   **Then** every test passes and no test's expected value changes; a test may change only its imports or how it reaches a moved seam
2. **One turn store**
   **Given** the runner and the other modules
   **When** they read or change turns, the current turn, the status or the error
   **Then** they share one store (never a copy), the re-entrancy guards (`claimed`, `going`) keep their order, and `post()` is called exactly as often as before
3. **No layering break**
   **Given** the import graph
   **When** it is checked
   **Then** there is no new cycle and no module imports `assistantView.ts`

## Boundaries

- Must not change: any user-visible behavior, the host and webview protocols, the rules, the tests' expected values.

## References

- story 81 — _bmad-output/backlog/story-assistantview-is-split-along-its-concerns.md, and its plan
- the finding — _bmad-output/initiative-rpcn-vscode-designer/epic-rpcn-ai-assistant/epic-rpcn-ai-assistant-retrospective.md, A2 and AI-8

## Notes

- Decision (the user, 2026-12-22): split off from story 81 as the riskiest part.
