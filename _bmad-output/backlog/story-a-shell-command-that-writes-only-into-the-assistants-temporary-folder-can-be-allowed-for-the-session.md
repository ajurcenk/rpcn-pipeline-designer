---
id: 70
type: story
title: "A shell command that writes only into the assistant's temporary folder can be allowed for the session"
parent: none
covers: []
after: []
assignee: ""
refined: false
hitl: false
risk: high
estimate: ""
---

# A shell command that writes only into the assistant's temporary folder can be allowed for the session

## Description

While the RPCN AI Assistant tests a pipeline, it writes fixtures into its own temporary folder with commands like `printf '%s\n' 'not a json payload' > <TMPDIR>/nonjson.jsonl` followed by `echo done` on the next line. Each one shows an approval card with no **Allow for this session**, because a redirect to a file and a chain of commands always ask (8.5). The temporary folder is the extension's own, outside the workspace and emptied each turn, and the Write and Edit tools already write there with no card (story 9). When this is done, such a command, and a chain made only of commands that qualify one by one, can be allowed for the session, remembered by its shape and never its text; a write anywhere else still asks every time.

## Acceptance Criteria

1. **A TMPDIR redirect is rememberable**
   **Given** a design, author or test run and a command whose every `>` or `>>` target resolves (after `~` and `$TMPDIR`) inside the run's temporary folder, with programs on the read-only list
   **When** the approval card shows
   **Then** it offers **Allow for this session**, keyed by the programs and `> TMPDIR` (for example `printf > TMPDIR`), never the command text; after Allow for this session, a later command with the same key runs without a card and its step says "allowed (this session)"
2. **A write anywhere else still always asks**
   **Given** a redirect to a file outside the temporary folder (the workspace, `.git/`, `.vscode/`, the home folder), or a path that escapes it (`..`, a symlink out of it)
   **When** the card shows
   **Then** it has no **Allow for this session**, as today
3. **A chain is rememberable when each part is**
   **Given** commands joined by a newline, `;` or `&&`, each of which would get a session key on its own
   **When** the card shows
   **Then** it offers **Allow for this session**, keyed by the parts' keys joined with ` ; `; a chain with `||`, `&`, backticks, `$(`, `<(` or `>(`, or with any part that would always ask, still always asks
4. **Explain and the other rules are unchanged**
   **Given** an explain run, `rpk connect run`, `blobl server`, a program off the read-only list, or an argument expanding `$…` other than `$TMPDIR`
   **When** the command is checked
   **Then** it is denied or asks exactly as today
5. **Tests cover it**
   **Given** the rules and assistant suites
   **When** they run
   **Then** they pass, and new tests cover criteria 1 to 4, each failing before this work, including the command from the description

## Boundaries

- Must not change: the deny rules (describe's protected files, explain's no-write and no-shell rules), the Write and Edit TMPDIR rule, the read-only program list, the session memory's lifetime (until the window reloads, never saved), and the approval card's layout.

## References

- parent — none
- related — epic 8 story 8.5, Boundaries and approvals: `_bmad-output/initiative-rpcn-vscode-designer/epic-rpcn-ai-assistant/story-boundaries-and-approvals-plan.md`
- related — epic 8 story 8.9, the test hand-off (its TMPDIR rule): `_bmad-output/initiative-rpcn-vscode-designer/epic-rpcn-ai-assistant/story-test-hand-off-plan.md`
- architecture — `_bmad-output/initiative-rpcn-vscode-designer/architecture-rpcn-vscode-designer/architecture-rpcn-vscode-designer.md`, AD-26
- changelog — `CHANGELOG.md`, the "asks for approval in the chat" entry (what can be remembered)

## Notes

- Decision (the user, 2026-12-05): a redirect into the assistant's temporary folder is rememberable for the session (not allowed with no card); a chain joined by a newline, `;` or `&&` is rememberable when each part is; filed as a backlog story, then built with the full review.
- The rule lives in `shellKey` and `tokenize` in `src/adapters/assistant/rules.ts`; the run's temporary folder is `BoundaryContext.agentTmpDir`.
- Open question: whether a program that writes a file itself, such as `tee <TMPDIR>/x` (not on the read-only list today), counts; the default is redirects only.
