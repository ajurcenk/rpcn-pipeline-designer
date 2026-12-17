---
id: 76
type: bug
title: "The assistant can run a pipeline against its real input and output with no card"
parent: none
covers: []
after: []
assignee: ""
refined: false
hitl: false
risk: high
severity: P1
estimate: ""
---

# The assistant can run a pipeline against its real input and output with no card

## Description

The assistant's shell rule allows the skills' own `rpcn_check.py` call with no approval card. It accepts any subcommand, so `rpcn_check.py run <pipeline>` without `--bounded` runs the pipeline against its real input and output (brokers, databases, HTTP), for as long as `--timeout` says, and nobody is asked. This happens in every mode, Explain included, although Explain runs nothing (story 8.13) and the tool layer never runs an unbounded `run` (story 8.4, "Run stays the user's"). It was found by the epic 8 retrospective (R1, AI-1). When this is fixed, only a bounded `run` within the tool layer's timeout goes without a card, and Explain runs no `run` at all.

## Reproduction

1. In an assistant run in any mode, the model calls Bash with `uv run <skills copy>/skills/rpcn-test/scripts/rpcn_check.py run <workspace>/orders.yaml --timeout 86400` (no `--bounded`).
2. Actual: `decide()` allows it as "the skills' own rpcn_check call", with no card, before Explain's shell refusal. The pipeline runs with its real input and output for up to 24 hours.
3. Expected: the call asks (a card), and in Explain it is refused.

The skills themselves always pass `--bounded` (`rpcn-test/SKILL.md`, `references/dry-run.md`), so only a model that leaves the skill's instructions does this. The rule does not enforce it.

## Cause Hypothesis

- `isRpcnCheckCall` (`src/adapters/assistant/rules.ts`) checks only that the subcommand is one lower-case word and that path arguments stay inside the workspace, the skills copy or the agent's temporary folder. It never looks at which subcommand runs, or at its options.
- `decide()` returns allow for any such call before its Explain branch.
- `rules.test.ts` exercises only `lint` and `list`, so nothing pins `run`.

## Acceptance Criteria

1. **Only a bounded run goes without a card**
   **Given** an assistant run that is not Explain
   **When** the model calls `rpcn_check.py run` with `--bounded`, an `--input` inside the allowed folders, and a `--timeout` of at most the tool layer's limit (300 s), or none
   **Then** it runs with no card, as today
2. **Any other run asks**
   **Given** an assistant run that is not Explain
   **When** the model calls `rpcn_check.py run` without `--bounded`, or with a `--timeout` over the limit
   **Then** an approval card is shown, and the call runs only if the user allows it; it is never remembered for the session
3. **Explain never runs a pipeline**
   **Given** an Explain run
   **When** the model calls `rpcn_check.py run` in any form
   **Then** the call is refused with the Explain refusal, and nothing runs
4. **The other subcommands are unchanged**
   **Given** any mode
   **When** the model calls `rpcn_check.py lint`, `list`, `links` or the other read-only subcommands as today
   **Then** they behave as before, with no card
5. **Tests pin it**
   **Given** the rules' unit tests
   **When** they run
   **Then** they cover a bounded run, a run without `--bounded`, an over-long timeout, and Explain's run

## Boundaries

- Must not change: the in-process `mcp__rpcn__rpcn_run` tool (already bounded); the user's own Run of a pipeline; the other shell rules and session keys.

## References

- the retrospective — _bmad-output/initiative-rpcn-vscode-designer/epic-rpcn-ai-assistant/epic-rpcn-ai-assistant-retrospective.md, finding R1 and action item AI-1
- the tool layer's rule — _bmad-output/initiative-rpcn-vscode-designer/epic-rpcn-ai-assistant/story-the-rpcn-tool-layer-in-process-plan.md, Never
- the approval boundary — _bmad-output/initiative-rpcn-vscode-designer/epic-rpcn-ai-assistant/story-boundaries-and-approvals-plan.md

## Notes

- Decision (the user, 2026-12-17): epic 8 is accepted with open items, and this bug is the first one to build.
- Assumption: the limit is the tool layer's `RUN_MAX_TIMEOUT_S` (300 s), and a run with no `--timeout` uses the script's default, which is under it.
