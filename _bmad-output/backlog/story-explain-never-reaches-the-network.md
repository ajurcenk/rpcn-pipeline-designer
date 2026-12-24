---
id: 85
type: story
title: "Explain never reaches the network"
parent: none
covers: []
after: [84]
assignee: ""
refined: false
hitl: false
risk: low
estimate: ""
---

# Explain never reaches the network

## Description

The assistant's Explain mode refuses every write and every shell command but the skills' own checks, and since story 84 it also refuses `rpcn_check.py source`. A WebSearch or WebFetch call still asks with a card, as in every mode, so one Allow takes an Explain run onto the network. When this is done, Explain denies WebSearch and WebFetch with a refusal that says why, and the agent answers from the workspace's files and the rpcn tools. The other modes keep asking as today.

## Acceptance Criteria

1. **Explain denies a web search**
   **Given** an Explain run
   **When** the agent calls WebSearch
   **Then** the call is denied with no card, with a refusal text saying Explain reads only the workspace and the rpcn tools, and nothing is searched
2. **Explain denies a web fetch**
   **Given** an Explain run
   **When** the agent calls WebFetch with any URL
   **Then** the call is denied with no card, with the same refusal text
3. **The other modes are unchanged**
   **Given** a describe, design, build, test or change run
   **When** the agent calls WebSearch or WebFetch
   **Then** it asks with a card that has no "for this session" choice, as today
4. **The refusal reads like Explain's others**
   **Given** Explain's existing refusals (no write, no shell, never `run` or `source`)
   **When** a web call is refused
   **Then** its text names what Explain reads instead, in the same style, and the README's Explain section lists it

## Boundaries

- Must not change: Explain's other rules (Read, Glob, Grep and the rpcn tools with no card; the skills' `rpcn_check` checks; the denials of writes, shell commands, `run` and `source`). The other modes' web rules. Task and unknown tools, which keep asking.

## References

- Explain mode — story 13 (describe and explain on an attached pipeline), _bmad-output/backlog/
- the rules for web tools — story 8.5 (boundaries and approvals), epic 8, _bmad-output/initiative-rpcn-vscode-designer/epic-rpcn-ai-assistant/
- story 84 — _bmad-output/backlog/story-the-bundled-rpcn-skills-are-re-pinned-to-a-revision-with-rpcn-explain.md (Explain's `source` denial)

## Notes

- Decision (the user, 2026-12-24): filed after the story 84 manual check. An Explain question ("show me what its Go source code does") made the agent ask for WebSearch.
- Open question: the component-questions story may want rpcn-explain to read source over the network. That story decides whether its own mode gets network access; this one is about Explain as it is today.
