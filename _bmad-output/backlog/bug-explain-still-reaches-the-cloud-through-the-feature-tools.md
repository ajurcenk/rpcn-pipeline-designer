---
id: 88
type: bug
title: "Explain still reaches the Cloud through the feature tools"
parent: none
covers: []
after: [85]
assignee: ""
refined: false
hitl: false
risk: low
severity: medium
estimate: ""
---

# Explain still reaches the Cloud through the feature tools

## Description

Story 85 made Explain deny WebSearch and WebFetch, so that "Explain never reaches the network". But Explain still allows every one of the extension's own in-process tools with no card. That includes the Cloud feature tools `cloud_pipelines`, `metrics` and `log_errors` (with a Cloud `pipeline`), which call the Redpanda Cloud API. It also allows `rpcn_test` and `rpcn_check.py test`, which run a pipeline's test cases, so its processors run, and a processor such as `http` can reach the network.

**Reproduction:**
1. Attach a pipeline mapped to a Cloud pipeline, with Cloud access set up.
2. Ask Explain a question that leads the agent to call `cloud_pipelines` or `metrics`.
3. Expected: the call is refused. Actual: it runs with no card.

**Cause hypothesis:** `decide` in the assistant's rules allows every `mcp__rpcn__*` tool through the own-tools branch. Story 85 added only the WebSearch and WebFetch denial for Explain. Bug 76 denied only `rpcn_run`.

## Acceptance Criteria

1. **Explain denies the Cloud feature tools**
   **Given** an Explain run
   **When** the agent calls `cloud_pipelines`, `metrics` or `log_errors`
   **Then** the call is denied with no card, with Explain's network refusal
   **And** `log_errors` on a local run's file is decided by the user's choice (see Notes)
2. **Explain runs no tests**
   **Given** an Explain run
   **When** the agent calls `rpcn_test` or `uv run …/rpcn_check.py test …`
   **Then** it is denied, as `run` is today
3. **The other tools are unchanged**
   **Given** an Explain run
   **When** it calls `rpcn_binary`, `rpcn_list`, `rpcn_fields`, `rpcn_lint`, `pipeline_model`, `problems` or `env_names`
   **Then** they need no card, as today; and the other modes are unchanged

## Boundaries

- Must not change: Explain's other rules (stories 13, 85 and bug 76); story 86's `/ask` rules; every other mode.

## References

- story 85 — _bmad-output/backlog/story-explain-never-reaches-the-network.md
- story 86's review — _bmad-output/backlog/story-the-assistant-answers-component-questions-with-rpcn-explain-plan.md, Review Triage Log (found there; story 86 fixed the same gap for `/ask`)

## Notes

- Decision (2026-12-24): deferred from story 86's review, because it predates story 86.
- Open question: `log_errors` on a local run reads only the run's local output, with no network. Keep it allowed in Explain, or deny the tool whole for simplicity?
- Open question: `rpcn_check.py blobl` runs a mapping on samples, locally only. Keep it allowed in Explain?
