---
id: 86
type: story
title: "The assistant answers component questions with rpcn-explain"
parent: none
covers: []
after: [84, 85]
assignee: ""
refined: false
hitl: false
risk: high
estimate: ""
---

# The assistant answers component questions with rpcn-explain

## Description

Story 84 bundled rpcn-explain but kept it off the model's skills list. So today:
- a plain component question ("how does the redpanda cache update its topic?") has no skill that answers it;
- when rpcn-design writes a `[blocking] … (ask rpcn-explain)` decision, the note stays `draft`, and `/build` is blocked until the user answers the question themselves.

When this story is done:
- a component question runs rpcn-explain in a mode of its own, kept apart in the UI and the code from today's Explain, which explains an attached pipeline;
- its reply shows each claim's label;
- a design note's "(ask rpcn-explain)" decision offers a way to ask it, and the answer goes back to rpcn-design as the user's answer, so the note can become `ready`.

## Acceptance Criteria

1. **rpcn-explain is one of the assistant's skills**
   **Given** the bundled skills copy
   **When** a run starts
   **Then** the model's skill listing offers rpcn-explain beside rpcn-design, rpcn-author and rpcn-test
   **And** the bundled pin is a rpcn-skills commit with rpcn-explain and its `generated/source-index.json`, and a "Try the latest skills…" download keeps both
2. **A component question runs rpcn-explain**
   **Given** no pipeline attached, or a pipeline attached
   **When** the user sends `/ask <question>`
   **Then** rpcn-explain runs, and the turn header names rpcn-explain, not today's Explain
   **And** today's Explain on an attached pipeline behaves as it does now
3. **A design note's component question can be asked and answered**
   **Given** a design note with a `[blocking] … (ask rpcn-explain)` decision
   **When** the user takes the decision's ask-rpcn-explain action
   **Then** rpcn-explain answers that exact question
   **And** its answer goes back to rpcn-design as the user's answer to that decision, so the note can become `ready` and `/build` is no longer blocked by it
4. **The reply shows where each claim comes from**
   **Given** an rpcn-explain reply
   **When** it is shown
   **Then** each claim keeps its label (`[binary …]`, `[curated fact …]`, `[source …]`, `[not known]`)
   **And** a `not known` claim's offered issue text is shown as a copyable block
   **And** its status block is read as the other skills' blocks are
5. **An rpcn-explain run writes nothing and reaches only what it needs**
   **Given** an rpcn-explain run
   **When** the agent calls Write, Edit, MultiEdit or NotebookEdit; WebFetch or WebSearch; or a shell command that is not `uv run <the skills copy>/…/rpcn_check.py <subcommand> …`
   **Then** the call is denied with no card, with a refusal saying why
   **And** `rpcn_check.py binary`, `list`, `fields` and `source` run with no card; tests cover an allowed `source` call and a refused write
6. **Offline still answers**
   **Given** no network
   **When** rpcn-explain answers a question that needs source
   **Then** the run completes with an answer, the claims that needed source are `[not known]`, and the run is never blocked waiting for the network

## Boundaries

- Must not change:
  - today's Explain, Describe and Change on an attached pipeline, and story 85's rule that Explain never reaches the network;
  - design, build and test, apart from the hand-off in criterion 3;
  - rpcn-explain itself (the skill's files are rpcn-skills'; any change there is a change request).

## References

- the rpcn-skills notes (2026-12-24) — pasted in this session. The skill: `skills/rpcn-explain/SKILL.md` in the rpcn-skills project.
- story 84 — _bmad-output/backlog/story-the-bundled-rpcn-skills-are-re-pinned-to-a-revision-with-rpcn-explain.md
- story 85 — _bmad-output/backlog/story-explain-never-reaches-the-network.md
- Explain, Describe and Change on an attached pipeline — story 13, _bmad-output/backlog/

## Notes

- Decision (the user, 2026-12-24): filed from the rpcn-skills notes after stories 84 and 85.
- Decision (the user, 2026-12-24): a component question reaches rpcn-explain through a new `/ask` slash command (`/ask <question>`), with or without a pipeline attached; no model routing. The name keeps it apart from today's Explain on an attached pipeline.
- Decision (the user, 2026-12-24): the design note's ask-rpcn-explain action runs on its own: one click starts the rpcn-explain run with the decision's exact question, its answer shown as a turn in the chat. The answer goes back to rpcn-design only when the user confirms it: the turn offers "Use as the answer", which fills the composer with `/design <the question> — <the answer>` for the user to edit and send; nothing changes in the note until then.
- Decision (the user, 2026-12-24): in an `/ask` (rpcn-explain) run, a `rpcn_check.py source` call in its plain form (a path inside the skills copy) runs with no card, so the run is never blocked for it; outside `/ask` it keeps story 84's rule (asks; denied in Explain).
- Open question: whether a `GITHUB_TOKEN` setting is exposed for `source`'s rate limit. Today no token reaches the agent, on purpose (story 84's review).
- Open question: whether `path` and `latest` skills copies must now include rpcn-explain (the notes' criterion 1). Requiring it stops an older local checkout without rpcn-explain from working. Story 84 chose not to.
- The pin: story 84 pinned `ec6aa38`. Moving to `196e009` or later also brings rpcn-design's story 16 fix, which asks fewer component questions.
- Assumption: one story. If the hand-off in criterion 3 proves large, split it into its own story after criteria 1, 2 and 4–6.
