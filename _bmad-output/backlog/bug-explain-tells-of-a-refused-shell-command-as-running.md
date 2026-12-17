---
id: 74
type: bug
title: "Explain tells of a refused shell command as running in the background"
parent: none
covers: []
after: []
assignee: ""
refined: false
hitl: false
risk: low
severity: P3
estimate: ""
---

# Explain tells of a refused shell command as running in the background

## Description

In an Explain run, the model tried to list the pipeline's folder with a shell command. The boundary refused it, as story 8.13 intends (`decide`, `src/adapters/assistant/rules.ts:490`), and the Agent SDK showed the refusal as `PreToolUse:Bash hook error: Explain runs no shell command but the skills' rpcn_check.py; use the rpcn tools.` The answer then said "I kicked off a background check of the directory … I'll follow up", although nothing was running and no follow-up came. It was found during 8.17's manual check on 2026-12-17 (a screenshot is in that session).

The refusal text (`EXPLAIN_NO_SHELL_TEXT`, `rules.ts:244`) says what is not allowed but not what is: it does not name Read, Glob and Grep, which list and read the workspace's files with no card. When this bug is fixed, the refusal names those tools and says the command did not run, so the model uses them instead and does not tell of a check in progress.

## Reproduction

1. Open a workspace with a pipeline, attach it to the assistant, and ask it to explain the pipeline and the files beside it.
2. Actual: when the model tries `ls` (or another shell command), the row shows the hook error, and the answer may say a background check is running.
3. Expected: the model lists the files with Glob or Read and does not tell of a check that never ran.

## Acceptance Criteria

1. **The refusal names the tools.** Given an Explain run, when the model calls Bash with any command but the skills' `rpcn_check.py`, then the deny message says the command did not run and names Read, Glob and Grep. A unit test in the rules tests checks the text.
2. **Nothing else changes.** The `rpcn_check.py` call is still allowed, and the other modes' shell rules are unchanged.
