---
title: 'The assistant answers component questions with rpcn-explain'
type: 'feature'
ticket: '86'
created: '2026-12-24'
status: 'built'
baseline_revision: '60b35e9dd145baba77c569b060da28b057ba0d1e'
route: 'full'
route_source: 'auto'
review: 'thorough'
review_source: 'pinned'
lenses_ran: ['blind-hunter', 'edge-case-hunter', 'verification-gap', 'intent-alignment', 'quick']
review_loop_iteration: 0
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** rpcn-explain is bundled (story 84) but hidden from the model, so a component question ("how does the redpanda cache update its topic?") has no skill that answers it.

**Approach:**
- Re-pin the bundled skills to rpcn-skills `196e009`.
- Offer rpcn-explain to the model when the copy has it.
- Add `/ask <question>`, which runs rpcn-explain in a new `ask` mode. It is kept apart from today's Explain on an attached pipeline.
- The `ask` mode writes nothing and never reaches the web. It runs only the skills' `rpcn_check.py` checks, `source` included, with no card.

## Decisions

- The user, 2026-12-24: the route is a new `/ask` command, with no model routing.
- The user, 2026-12-24: `source` runs with no card in an `/ask` run only. Story 84's rule stands elsewhere.
- The user, 2026-12-24: rpcn-explain is offered when the copy has it, and never required. A `path` or `latest` copy without it still works; `/ask` then says "rpcn-explain is not in this skills copy" and runs nothing.
- The user, 2026-12-24: `/ask` sends the question as typed. With a pipeline attached, the prompt does not name it, and the attachment stays.
- The user, 2026-12-24: no GitHub token.
- The user, 2026-12-24: the design note's hand-off is story 87, not this one.
- The user, 2026-12-24 (review): rpcn-explain is offered to the model only in an `/ask` run; every other run's listing keeps the three skills, so no run routes to it on its own.
- The user, 2026-12-24 (review): each `/ask` starts a fresh session and leaves the conversation's session as it was; a follow-up `/ask` does not see the previous one.
- The user, 2026-12-24 (review): in an `/ask` run, a tool its rules do not cover (Task, any unknown tool) is denied with no card.
- Review (2026-12-24, within the intent "runs only the skills' rpcn_check.py checks, never reaches the web"): an `/ask` run allows only the `rpcn_check.py` subcommands `binary`, `list`, `fields`, `lint` and `source`, and of the extension's own tools only `rpcn_binary`, `rpcn_list`, `rpcn_fields`, `rpcn_lint`, `pipeline_model`, `problems` and `env_names`; the rest (`test`, `blobl`, `rpcn_test`, `rpcn_blobl`, `cloud_pipelines`, `metrics`, `log_errors`, …) are denied with no card.

## Boundaries & Constraints

**Always:**
- The copy changes only through `node scripts/sync-rpcn-skills.mjs <rpcn-skills> 196e009`.
- Explain, Describe, Change, design, build, test and unittests keep every rule and behavior. Story 85's Explain web deny and story 84's `source` rule are untouched outside `ask`.
- The `ask` mode denies, each with no card and its own `ASK_*` refusal text:
  - every write (Write, Edit, MultiEdit, NotebookEdit);
  - WebSearch and WebFetch;
  - any shell command but the plain `uv run <the skills copy>/…/rpcn_check.py <subcommand> …`;
  - `run`, both the shell form and `mcp__rpcn__rpcn_run`.
- In `ask`, Read, Glob, Grep and the rpcn tools need no card, as in Explain.

**Never:**
- Make rpcn-explain required for a skills copy: the required-files lists stay the three skills'.
- Route plain messages to rpcn-explain.
- Name the attachment in an `/ask` prompt.
- Add a token.
- Parse the skill's status block: rpcn-explain's block is headless-only, and the reply shows it as written.
- Edit rpcn-skills.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| ASK | `/ask how does the redpanda cache update its topic?`, nothing attached | an rpcn-explain run; the header reads "rpcn · rpcn-explain · model"; the prompt names rpcn-explain and the question | No error expected |
| ASK_ATTACHED | the same with a pipeline attached | the same run; the prompt does not name the pipeline; the attachment chip stays | No error expected |
| ASK_EMPTY | `/ask` with no text | Send stays off, as for `/design` | — |
| LISTING | a real-SDK run (99h) | the skill listing offers rpcn-explain with the other three (story 84's HIDDEN_SKILL flipped) | — |
| NO_EXPLAIN_COPY | a `path` copy without `skills/rpcn-explain/SKILL.md` | the copy is valid; `/ask` says rpcn-explain is not in this skills copy and starts no run; the other commands work | message, no run |
| SOURCE_ASK | in `ask`, `uv run <skills>/…/rpcn_check.py source caches redpanda` | allowed, no card | — |
| CHECKS_ASK | `binary`, `list`, `fields`, `lint` in `ask` | allowed, no card | — |
| DENY_ASK | in `ask`: Write, Edit, WebSearch, WebFetch, `ls`, `rpcn_check run …`, `mcp__rpcn__rpcn_run` | denied, no card, with an `ASK_*` text | the agent gets the refusal |
| OTHER_MODES | `source` in explain / design / change; WebSearch in explain / design | unchanged: denied / asks / asks; denied / asks | — |
| OFFLINE | `source` fails (no network) in an `/ask` run | the run completes with the reply as the skill writes it (`[not known]` claims); never blocked | — |
| LABELS | a reply with `[binary 4.123.0]`, `[source …]`, `[not known]` and a fenced `text` issue block | labels shown verbatim, not as links; the block has Copy | — |

</frozen-after-approval>

## Code Map

- `src/shared/assistantProtocol.ts`:
  - `AssistantCommand` / `ASSISTANT_COMMANDS` :174-175, the `parseCommand` regex :843-846, `COMMAND_HINTS` :759, `COMMAND_DESCRIPTIONS` :827, `COMMAND_SKILLS` :835 (widen its type) -- add `ask`.
  - The webview `AssistantMode` :151-152 -- add `'ask'` if the view needs it.
  - `MAX_REQUEST_CHARS` 8000 :907.
- `webview/src/assistant/Composer.tsx` -- `commandsFor` :30-33 lists from `ASSISTANT_COMMANDS`; `sendable` :36-40 already keeps an empty `/ask` off.
- `src/adapters/assistant/host.ts` -- `RPCN_SKILLS` :18 stays the required three. Add an offered list, with rpcn-explain when `skills/rpcn-explain/SKILL.md` exists in the copy, and pass it as `skills:` at `agentSdkHost.ts:603`. `AssistantMode` :22 gains `'ask'`.
- `src/adapters/assistant/skillsDownload.ts:40-45` and `viewFiles.ts:257` -- the required lists stay built from `RPCN_SKILLS`. Do not add rpcn-explain.
- `src/adapters/vscode/assistantView/runner.ts` -- today `mode !== undefined` means "on the attached pipeline" at :145, :146, :225-230, :240, :310, :312-313, :321 and :368. `/ask` sets mode `ask`, skill `rpcn-explain`, and no pipeline: it must not be refused for a missing attachment or given it. The NO_EXPLAIN_COPY check goes here, before any run.
- `src/adapters/assistant/agentSdkHost.ts` -- `promptFor` :203-217: `ask` names rpcn-explain and the question as typed, with no tmpDir rule. BoundaryContext :271-279 carries `mode: 'ask'` and `skill: 'rpcn-explain'`. `rpcnCheckScript` :571 then uses rpcn-explain's own script.
- `src/adapters/assistant/rules.ts`:
  - `BoundaryContext.mode` :93 gains `'ask'`;
  - `decide` :609-715 gets an `ask` branch beside Explain's (source :622-626, run :617, shell :635, writes :643, `rpcn_run` :698, `WEB_TOOLS` :702), with its own `ASK_*` texts near :341-348;
  - add `ask` to the header comment.
- `webview/src/assistant/Turn.tsx:123` -- the header already shows `turn.skill`. `Markdown.tsx` keeps `[label]` verbatim (INLINE :24), and fenced blocks have Copy (:114).
- Tests:
  - `src/test/adapters/assistant/rules.test.ts` -- the `ask` rows, OTHER_MODES, and story 84 and 85 tests unchanged;
  - `src/test/integration/suites/99h-assistant-sdk.ts:110-116` -- flip HIDDEN_SKILL to LISTING;
  - fake-host suites `99c`–`99f` with `src/test/helpers/fakeAssistantHost.ts` -- ASK, ASK_ATTACHED, NO_EXPLAIN_COPY, OFFLINE;
  - `webview/src/assistant/Composer.test.tsx:65-68, :102` (the command list), `Turn.test.tsx` (LABELS);
  - `agentSdkHost.test.ts` (`promptFor` for `ask`);
  - `skillsDownload.test.ts` stays unchanged.
- Pin: `ec6aa38` → `196e009` changes only rpcn-design (`questions.md`, `patterns.md`, `note-writing.md`).
- Docs: `README.md` (the commands list ~176, the skills copy ~32-38, Explain's paragraph ~202 naming `/ask` as the other one) and `CHANGELOG.md`.

## Tasks & Acceptance

**Execution:**
- [x] `assets/rpcn-skills/` -- sync at `196e009`; PIN names it.
- [x] `src/shared/assistantProtocol.ts`, `webview/src/assistant/Composer.tsx` -- the `/ask` command, its hint and its description.
- [x] `src/adapters/assistant/host.ts`, `agentSdkHost.ts` -- the offered skills list, the `ask` mode, the prompt.
- [x] `src/adapters/vscode/assistantView/runner.ts` -- the `ask` path: no attachment needed or used; the NO_EXPLAIN_COPY message.
- [x] `src/adapters/assistant/rules.ts` -- the `ask` branch and its texts.
- [x] Tests for every Matrix row, at the files in the Code Map.
- [x] `README.md`, `CHANGELOG.md`.

**Acceptance Criteria:**
- Given the full stable suite twice and multiroot once, when run, then all pass. The only changed expected values are HIDDEN_SKILL (flipped), the command lists, and values naming the skills copy.
- Given the copy, when compared with `git archive 196e009 skills .claude-plugin`, then it matches byte for byte.

## Implementation Notes

- `/ask` is an `AssistantCommand` (skill `rpcn-explain` in `COMMAND_SKILLS`). In the runner, `mode` stays "a run on the attachment" (undefined for `/ask`), so no attachment check or pipeline applies; the host request gets `mode: 'ask'` from the command. The turn's `mode` stays undefined (the view needs no `ask` mode: the header shows `turn.skill`).
- `host.ts`: `EXPLAIN_SKILL`, `hasExplainSkill(skillsDir)` (a file `skills/rpcn-explain/SKILL.md`) and `offeredSkills(skillsDir)` (the SDK's `skills:`). `RPCN_SKILLS` stays the required three; `RpcnSkill` widened to include rpcn-explain.
- NO_EXPLAIN_COPY: `runClaimed` checks the copy before any turn or host; it logs, sets the view's error to `NO_EXPLAIN_SKILL_TEXT` ("rpcn-explain is not in this skills copy: …") and returns `disabled`.
- `rules.ts`: an `ask` branch first in Bash (any recognised `rpcn_check` subcommand but `run` allowed, `source` included; anything else `ASK_NO_SHELL_TEXT`), writes (`ASK_NO_WRITE_TEXT`), `rpcn_run` (`ASK_NO_RUN_TEXT`) and WebSearch/WebFetch (`ASK_NO_WEB_TEXT`).
- Added a real-SDK test in 99h (ASK, DENY_ASK) beside the Matrix's fake-host rows: the hook composition with `mode: 'ask'` is only exercised there.

## Plan Change Log

- 2026-12-24, review pass 1: the five lenses found that rpcn-explain was offered in every run (the model could route an Explain question to it), that `/ask` resumed the conversation's session (it could see the attached pipeline), that Task and unknown tools still asked, and that `test`, `rpcn_test` and the Cloud feature tools ran with no card in `ask`. The user settled the first three (the Decisions above); the fourth is a direct reading of the intent. Amended: the Decisions. Avoids: model routing, the attachment leaking into `/ask`, a card or a pipeline run or a Cloud call in `/ask`. KEEP: the re-pin, the `/ask` command, the `ask` mode's write, web, shell and `run` denials, the runner's no-attachment path, NO_EXPLAIN_COPY, the 11 Matrix tests. Applied as patches, not a re-derivation: each is local to `offeredSkills`, the runner's session line and the `ask` branches.

## Review Triage Log

Pass 1 (2026-12-24; lenses blind-hunter, edge-case-hunter, verification-gap, intent-alignment, quick). Verification-gap: no gaps. Grouped by root cause; high 0, medium 5, low 8, false 3, maybe-false 0.

| # | Finding (lenses) | Verdict | Route | Evidence / action |
|---|------------------|---------|-------|-------------------|
| 1 | rpcn-explain offered in every run, so an Explain or design run can route to it (intent, quick) | medium | intent_gap → user | `skills: offeredSkills(...)` for every `query()`; the user chose `/ask` runs only; patched |
| 2 | `/ask` resumes the conversation's session; the attached pipeline is in its history (blind, edge, quick, intent) | medium | intent_gap → user | `sessionId: this.sessionId` for every command; the user chose a fresh session; patched |
| 3 | Task and unknown tools still ask in `/ask` (blind) | low | intent_gap → user | they fall to the final `ask`; the user chose deny with no card; patched |
| 4 | `test`, `blobl`, `rpcn_test`, `rpcn_blobl` and the Cloud feature tools run with no card in `/ask` (edge, quick) | medium | patch | the `ask` Bash branch allows any subcommand but `run`; own tools fall to the `OWN_TOOL_PREFIX` allow; narrowed to rpcn-explain's checks and the local read tools |
| 5 | `pipeline` still reaches the rules in `ask` (blind) | low | patch | `agentSdkHost.ts` drops `pipelineFile` but not `pipeline` |
| 6 | `hasExplainSkill` checks only `SKILL.md`, not `scripts/rpcn_check.py` (blind, quick) | low | patch | the run's tools use rpcn-explain's own script |
| 7 | the NO_EXPLAIN message lands in a previous failed turn, and the question is lost (blind, quick) | medium | patch | `Transcript.tsx:28` gives `state.error` to an errored last turn; the composer clears on send; now a composer hint |
| 8 | a comment now heads the wrong code in `runner.ts` (blind, quick) | low | patch | moved |
| 9 | README's "about 60 requests an hour" is the API's limit, not raw.githubusercontent.com's (blind) | low | patch | dropped |
| 10 | CHANGELOG says "the question" for the prompt, and is one run-on entry (blind) | low | patch | rewritten |
| 11 | `[curated fact …]` missing from README and the tests (blind) | low | patch | added |
| 12 | story 86's criterion 3 still says the status block is read like the others' (blind, quick, intent) | low | patch (ticket) | reworded: the block is shown as written; none is parsed |
| 13 | story 87 leaves masking, the cut, NO_EXPLAIN_COPY and a click during a run undefined (blind) | medium | defer (story 87) | added to story 87's Notes as open questions for its build |
| 14 | `/ask` hides the attachment's start chips (edge) | false | reject | the baseline calls `runStarted()` for every run, `/design` included |
| 15 | the skills copy may change between the runner's check and the host's `offeredSkills` (edge) | false | reject | both run within one run's start, from the copy in use; a change mid-start is not a reachable state |
| 16 | the plan ticks run ahead of the manual checks (blind) | false | reject | the manual check is the user's, after `built` |
| — | Explain also allows the Cloud feature tools, so story 85's "never reaches the network" is incomplete (edge, quick) | medium | defer | pre-existing in Explain, not caused by story 86; filed as backlog bug 88 |

## Verification

**Commands:**
- `npm run compile`, `npm run lint`, `npm run test:webview`, `npm run compile-tests` -- clean, pass.
- The full `env -u WAYLAND_DISPLAY -u DISPLAY -u XDG_SESSION_TYPE ELECTRON_OZONE_PLATFORM_HINT=x11 xvfb-run -a npx vscode-test --label stable` -- pass (2503 at the baseline). One run at a time, no `--grep`, never `--label floor`, and compile-tests before each run.
- `vsce package` + `npm run -s check:vsix -- --vsix <file>` -- pass.

**Results (2026-12-24):** compile, lint, compile-tests clean; test:webview 563 passed; stable 2511 passing twice (a first run caught two of the new 99f tests comparing an untrimmed reply, fixed before both); multiroot 19 passing; vsce package + check:vsix pass; the copy matches `git archive 196e009 skills .claude-plugin` byte for byte. Manual checks not done yet.

**Manual checks:**
- In the 1.143.1 dev host, `/ask how does the redpanda cache update its topic?`:
  - with nothing attached: the labels are shown, and any `source` call runs with no card;
  - with a pipeline attached: the same;
  - Explain and `/design` behave as before.

**Results (2026-12-24, orchestrator, after the review patches):** compile, lint, compile-tests clean; test:webview 564 passed; full stable twice: 2512 passing (2503 at the baseline plus 9 new), 1 pending, 0 failing each; multiroot 19 passing; the test settings file unchanged; the copy matches `git archive 196e009 skills .claude-plugin` byte for byte; `vsce package` 89 files, 1.83 MB, `check:vsix` clean.
