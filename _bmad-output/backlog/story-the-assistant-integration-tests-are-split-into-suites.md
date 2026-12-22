---
id: 82
type: story
title: "The assistant integration tests are split into suites"
parent: none
covers: []
after: [81]
assignee: ""
refined: false
hitl: false
risk: medium
estimate: ""
---

# The assistant integration tests are split into suites

## Description

`src/test/integration/suites/99c-assistant.ts` is one top-level suite of about 5,700 lines and 200 tests (epic 8 retrospective A3, AI-8). Its tests share state, which is how 8.18's `SECRET_8_18` setting leaked into the multiroot run. When this is done, the assistant's integration tests are split by feature into several suite files with shared helpers, each suite cleaning up what it sets, and every test still runs and passes with the same expected values.

## Acceptance Criteria

1. **The same tests, split**
   **Given** the split
   **When** the full stable suite runs twice and the multiroot suite once
   **Then** the same tests run (the count is unchanged) and pass, and no test's expected value changes
2. **By feature, with shared helpers**
   **Given** the split
   **When** a developer looks for a feature's tests
   **Then** they are in a suite named for it (for example access and runtime, design, author, test hand-off, describe and explain, change, feature tools, fix from the report), with the shared setup and helpers in one helper module
3. **Each suite cleans up**
   **Given** a suite that sets a Global setting, a secret or a file
   **When** it ends, passing or failing
   **Then** it restores what it set, and the test user settings are unchanged after the run

## Boundaries

- Must not change: any test's expected value or what it checks; the production code; the other suites.

## References

- the finding — _bmad-output/initiative-rpcn-vscode-designer/epic-rpcn-ai-assistant/epic-rpcn-ai-assistant-retrospective.md, A3, AI-8 and AI-9

## Notes

- Decision (the user, 2026-12-22): built after story 81.
