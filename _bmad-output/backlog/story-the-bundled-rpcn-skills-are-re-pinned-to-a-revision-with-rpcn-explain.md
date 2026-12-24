---
id: 84
type: story
title: "The bundled rpcn-skills are re-pinned to a revision with rpcn-explain"
parent: none
covers: []
after: []
assignee: ""
refined: false
hitl: false
risk: medium
estimate: ""
---

# The bundled rpcn-skills are re-pinned to a revision with rpcn-explain

## Description

The extension's bundled copy of rpcn-skills is pinned at `3b66fdba`. That copy has rpcn-design, rpcn-author and rpcn-test, but not the new rpcn-explain, and none of the 62 later commits. When this story is done:
- the bundled copy is a newer rpcn-skills commit that the user names, and it includes rpcn-explain and the open change requests that have landed by then;
- the extension's rules and tools still hold for that copy;
- each change request records whether it landed in the pin.

The assistant does not yet send component questions to rpcn-explain; that wiring is a later story.

## Acceptance Criteria

1. **The copy is the named commit**
   **Given** the rpcn-skills commit the user names for the pin
   **When** the bundled copy is refreshed with the repository's sync script
   **Then** the copy's `skills/` and `.claude-plugin/` are byte for byte that commit's, and its PIN names that commit
   **And** neither the copy nor the rpcn-skills checkout is edited by hand
2. **The package carries the new skill**
   **Given** the re-pinned copy
   **When** the extension is packaged and the package check runs
   **Then** the package holds rpcn-explain's skill file as well as the three skills it holds today, and the check passes
3. **The assistant's rules hold for the new copy**
   **Given** the new copy's skills
   **When** a run uses a command or a check that is new since `3b66fdba` (for example a new `rpcn_check.py` subcommand, or a run against an outside system)
   **Then** the assistant's rules allow, ask about or refuse it as they do today for that kind of action, and no mode (Explain especially) gains a shell command, a write or network access it lacked
   **And** any rule or tool that has to change for this is listed in the plan and covered by a test
4. **No regression**
   **Given** the re-pinned copy
   **When** the full stable suite runs twice and the multiroot suite once
   **Then** every test passes, and any expected value that changes is one that names the skills copy (its commit, version or minimum Redpanda Connect version)
5. **The change requests record the outcome**
   **Given** the four open change requests (`prefer-host-rpcn-tools`, `fix-pin-versions-and-the-author-header-doc`, `links-card-fields`, `rpcn-test-no-processors-unit-tests`)
   **When** the pin is chosen
   **Then** each one's status line says whether it landed in that commit; for any that did, the prompt hint or workaround in the extension it replaces is removed, or kept with a note saying why

## Boundaries

- Must not change: the assistant's behavior for design, build, test, change, describe and explain requests, except where the new skills text itself changes what the agent does. The `latest` and `path` skills sources. The `bundled` default.
- Out of scope: routing component questions to rpcn-explain, a component-question mode, and any edit to the rpcn-skills project.

## References

- the bundling — story 8.1 (the sync script and PIN) and AD-26, in _bmad-output/initiative-rpcn-vscode-designer/epic-rpcn-ai-assistant/
- the change requests — _bmad-output/initiative-rpcn-vscode-designer/epic-rpcn-ai-assistant/rpcn-skills-change-requests/
- the rpcn-skills project — /home/aleksejjurcenko/projects/clients/personal/rpcn-skills

## Notes

- Decision (the user, 2026-12-23): re-pin first, so the bundled copy has rpcn-explain; wiring component questions into the assistant is a later story.
- Decision (the user, 2026-12-24): pin rpcn-skills `ec6aa38` (its `skills/` are those of `96ff29f`, with rpcn-explain). Of the four change requests, `fix-pin-versions-and-the-author-header-doc` landed in it (all three items); the other three did not (rpcn-skills filed the rpcn-test one as its backlog bug 22) and stay open for a later re-pin.
- Decision (the user, 2026-12-24): the new `rpcn_check.py source` (it fetches Redpanda Connect source from GitHub) is denied in Explain and asks with a card in the other modes.
- Decision (the user, 2026-12-24): rpcn-explain stays off the assistant's skills allow-list (bundled, not usable) until the component-questions story; the `path` and `latest` sources are not made to require it.
- Since `3b66fdba`, rpcn-skills added `rpcn_check source` and a per-pin source index (story 9.2) and rpcn-explain reading source at a tag (9.4); its offers of runs against outside systems (9.5) are text only, never run.
- Since `3b66fdba`, 62 commits; the ones under `skills/` include rpcn-explain (stories 9.1 to 9.7), rpcn-author fixes (backlog stories 8 and 11), a rpcn-test fix and a pin roll to Redpanda Connect 4.123.0. The bundled copy's minimum version may move with them.
