---
epic: epic-rpcn-ai-assistant
date: 2026-12-17
verdict: accepted-with-open-items
criteria: declared
headless: false
---

# Retrospective: epic 8, RPCN AI Assistant

## Epic summary

- **Epic:** `epic-rpcn-ai-assistant` (id 8).
- **Tickets:** 18, all `done`. None is still at `built`, and none is unfinished (`pending_tickets` empty).
- **Build order:** 8.1, 8.2, 8.12, 8.5, 8.3, 8.4, 8.6, 8.7, 8.8, 8.9, 8.10, 8.13, 8.14, 8.16, 8.15, 8.17, 8.18, 8.11.
- **Going-in concerns:** none given; the user asked for the default review (2026-12-17).

### Ranges (from each plan's `baseline_revision`, ordered by history)

| Ticket | Range | Commits | Note |
|---|---|---|---|
| 8.1 | `f13b512..60bdf77` | 3 | |
| 8.2 | `60bdf77..3934442` | 4 | |
| 8.12 | `3934442..099e538` | 10 | 2 ticket-edit commits for 8.5 |
| 8.5 | `099e538..eb25eaf` | 5 | 3 ticket-edit commits for 8.3 |
| 8.3 | `eb25eaf..492b95d` | 2 | |
| 8.6 | `492b95d..64dca60` | 2 | |
| 8.4 | `64dca60..f5f88f4` | 2 | |
| 8.7 | `f5f88f4..076d7c2` | 2 | |
| 8.9 | `076d7c2..13956d9` | 2 | |
| 8.10 | `13956d9..2d93f2d` | 3 | |
| 8.16 | `2d93f2d..dc27491` | 3 | holds 8.10's follow-up fix `109e5eb` |
| 8.15 | `dc27491..5ec279f` | 3 | holds backlog bug 66's ticket |
| 8.13 | `5ec279f..79cdd86` | 17 | holds backlog stories 68–73 and bug 67 |
| 8.14 | `79cdd86..d8f9a2a` | 22 | holds epic 9 (9.1–9.7) |
| 8.8 | `d8f9a2a..2f92f46` | 3 | |
| 8.17 | `2f92f46..8804362` | 2 | |
| 8.18 | `8804362..b02b508` | 3 | holds backlog story 75's ticket |
| 8.11 | `b02b508..6cd98f3` | 2 | the range's end is the 8.11 done mark (cut: later work none) |

The epic was built with epic 9 and backlog stories 66–75 in between, so the 8.13 and 8.14 ranges hold other work. Attribution is by commit: 42 commits whose subjects name an 8.N ticket, 23 of them code commits.

### Evidence inventory

- **Available:**
  - the epic file and the initiative's Requirements;
  - all 18 entries and 18 plans, all with a baseline;
  - the 42 epic 8 commits;
  - the code diff `f13b512..6cd98f3` over the 154 non-ticket files epic 8 touched (92 under `src/` and `webview/`, +29,981/−48);
  - epic 7's retrospective (`epic-pipeline-metrics/epic-pipeline-metrics-retrospective.md`).
- **Story files:** none; no ticket was refined into a file.
- **Session logs:** two session transcripts under the project's Claude Code folder. This session covers 8.8, 8.17, 8.18 and 8.11; earlier sessions are partly kept.
- **Narrowings:**
  - The code diff over epic 8's files also carries epic 9's and the backlog's changes to the files they share.
  - Findings are attributed by commit, not by range.

## Findings

### Aggregate views

**Scope:** an import scan over `src/` and `webview/src/` using the TypeScript API, with Tarjan for cycles, plus AST sizes. Growth is numstat over epic 8's 22 code commits. madge was not available. Not checked: dynamic `import()` other than the SDK's, and duplication inside the webview `.tsx` files. I re-checked the size, `errorText`, test-hook and `isFile` claims in the code.

- **A1. Architecture delta: clean.**
  - The layering rules hold:
    - no `vscode` import in `src/adapters/assistant/*`, `src/core/*` or `src/shared/*`;
    - the SDK is imported only in `agentSdkHost.ts:43,56`, and that file only from `extension.ts:55`;
    - `webview/src/assistant/*` imports only `src/shared/assistantProtocol`.
  - No import cycle involves an epic 8 module. The 5 cycles that exist predate the epic: cloud*/logsPanel, diagnostics, secrets, notify and schema.
  - The cross-adapter imports (`assistantView.ts:140,145-147`, `designLinks.ts:29,31`, `assistantFeatures.ts:30-36`) follow the codebase's existing practice.
- **A2. `AssistantView` is a god class.**
  - `src/adapters/vscode/assistantView.ts:637-2713` is one class of 2,077 lines, with about 90 methods and 43 properties. Epic 8 code commits added a net +2,569 lines to the file.
  - I count at least 12 concerns:
    - the attachment;
    - access and runtime gating;
    - stage computation;
    - turn and transcript state;
    - run orchestration;
    - host-event mapping;
    - approvals and session keys;
    - session files;
    - keep, undo and diffs;
    - note and report reading;
    - links and the graph;
    - masking.
  - The longest methods are `runClaimed` (163 lines, :1712), `event` (155, :2013) and `maskedTurn` (135, :1127).
  - Each of the 18 stories added a slice, and none could see the whole.
- **A3. `99c-assistant.ts` is one 5,458-line suite.**
  - It is one top-level suite (L74-5458) with 11 nested suites and 198 tests, the largest in the repo (next: 90-bloblang-panel at 3,958 lines).
  - It also carries epic 9's "write unit tests" tests (:2028).
  - This file is where 8.18's `secretEnv` leak into multiroot came from, because state is shared across 198 tests.
- **A4. Duplicates the 8.11 sweep did not reach (low).**
  - `err instanceof Error ? err.message : String(err)` written inline at `endpoint.ts:110,131`, `skillsDownload.ts:215,321` and `featureTools.ts:624`, although `shared/errorText.ts` `errorText()` exists and epic 8's own `assistantAccess`, `assistantRuntime` and `assistantSkills` use it.
  - Private `isFile` at `assistantView.ts:575` and `designLinks.ts:114`, beside the exported ones at `cloudShared.ts:73` and `bloblLinks.ts:35`.
  - `versionAt` (`runtime.ts:155`) plus an inline copy (`runtime.ts:1015`).
  - `oneLine` (`events.ts:143`) and `clipText` (`featureTools.ts:314`) differ only in collapsing whitespace.
- **A5. Pattern divergence (low).**
  - **Text constants:** `assistantProtocol.ts` holds 69 text, title and label constants, against 0 to 5 in the other protocols. Epic 8 also puts texts in adapters (`rules.ts`, `featureTools.ts`, `assistantAccess`, `assistantSkills`).
  - **Test hooks:** `*ForTest` methods exist only in epic 8's classes (`assistantView.ts:786,1053`, `assistantAccess`, `assistantRuntime`, `assistantSkills`, `platform.ts`). The rest of the codebase reaches its test seams through `extension.ts`'s test API.
  - **Suite labels:** they mix "story 8.N" with bare "story 6/9/10/13/14". The comments were left that way by the user's decision in 8.11.

### Diff-scope review (the boundaries between stories)

**Scope:** the adversarial, edge-case and verification-gap lenses, applied by a subagent without the `bmad-review` skill (a narrowing). It read epic 8's modules today and their diff from `f13b512`, weighting five boundaries:
- the approval rules against each later mode;
- the run state across stages;
- masking;
- the skills copies;
- the install and temp folders.

I re-checked R1 and R2 in the code. R3–R7 are as the reviewer filed them.

- **R1. high, confirmed: the shell rule allows an unbounded real pipeline run with no card, in every mode, Explain included.**
  - `isRpcnCheckCall` (`rules.ts:130-171`) checks only that the subcommand is a word (`:147`) and that path arguments stay inside. `decide()` allows the call (`:492`) before Explain's shell refusal.
  - So `uv run <skills>/…/rpcn_check.py run <pipeline>`, without `--bounded` and with any `--timeout`, runs the config against its real input and output (`rpcn_check.py:1503`, `:1753-1766`).
  - That breaks 8.4's Never ("an unbounded `run`", 8.4 plan L64; `rpcnTools.ts:140-142`, "Run stays the user's") and 8.13's "Explain runs nothing".
  - The skills themselves always pass `--bounded` (`rpcn-test/SKILL.md:75`, `dry-run.md:4`), so only a model that leaves the skill would do this. The rule does not enforce it.
  - `rules.test.ts` exercises only `lint` and `list`.
  - Stories: 8.1/8.5 (the shell rule) × 8.4 (the tool layer) × 8.13 (Explain).
- **R2. medium, confirmed: an "Allow Edit/Write for this session" is not tied to a mode, so it gets past 8.14's one card per hunk.**
  - A write that is not a stage artifact asks with `sessionKey: tool` (`rules.ts:550-552`).
  - The memory (`assistantView.ts:685`) lasts for the window's life and survives New conversation, as 8.5 intended.
  - The per-hunk diff card exists only in change mode (`rules.ts:535`).
  - Once the user allowed Edit for the session, an Edit of an existing pipeline file in a `/design` turn, or through 8.14's "Update the design note" chip, lands with no card.
  - 8.7's rpcn-author denies only a Write over an existing pipeline (`rules.ts:542`).
  - No test combines a remembered key with an edit of the pipeline outside change mode.
  - Stories: 8.5 × 8.14 and 8.7.
- **R3. low–medium, plausible: resuming a session after a skills switch.**
  - The transcript keeps the old copy's absolute `rpcn_check.py` path, while `ctx.skillsDir` follows the new copy (`agentSdkHost.ts:252,580`). Every shell check then asks (`rules.ts:158,982`).
  - `recordCopyUse` (`skillsDownload.ts:393`) can also let another window remove the old copy.
  - Stories: 8.10/8.16 × 8.5 × session resume.
- **R4. low, plausible:** installing the sha another window runs swaps its live folder out (`assistantSkills.ts:262`, `skillsDownload.ts:362`, `runtime.ts:61`). Stories: 8.10 × 8.2.
- **R5. low, plausible:** a staged download whose confirm dialog stays open more than 60 min can be swept by another window (`assistantSkills.ts:277`, `runtime.ts:951-966`). Stories: 8.10 × 8.2.
- **R6. low, plausible:** `featureTools.ts:147` masks the final JSON text. A field that skips `clip` (for example the node `label` and `component` at `:330`) is masked only in escaped form, so a secret with `"` or `\` (a Windows path) can be missed. Stories: 8.1 × 8.8.
- **R7. low, plausible:** `resetAgentTmp` empties `TMPDIR` on every run, follow-ups included (`agentSdkHost.ts:269`). A resumed `/change` or `/test` follow-up loses the temp copies its transcript names. Stories: 9 × 70 × session resume.
- **Checked and clean:**
  - `/unittests` reuses rpcn-test's rules;
  - describe and change agree on the note beside the pipeline;
  - the host's `skippable` agrees with the view's diff-card condition;
  - approval and diff-card texts are masked (`assistantView.ts:1113-1119`);
  - the temp folders are per process.

### Spec-to-implementation reconciliation

**Scope:** the epic file's Done when and its R1–R11, the initiative spec, AD-26, and the tests and commits. I re-checked Done when 3, spec L115, architecture L463 and SLOW_MODEL in the files.

| Done when | Status | Evidence |
|---|---|---|
| 1. Request → question cards → ready note → Build → lint-clean files and the graph, on a fake host and a fake model | met | `99c` HAPPY_HOST `:413`, HAPPY_DESIGN `:926`, HAPPY_MODEL `:3397`, BUILD_ON `:1654`, the 8.7 fake-model HAPPY_AUTHOR `:4643` |
| 2. Each R7 state, with its text and action, has an integration test | partly | every state has one, except "waiting for the first token": a webview unit test only (`NotePreview.test.tsx:215` SLOW_MODEL) |
| 3. The one VSIX installs on a clean VS Code on Linux and macOS, plus a real request | partly | Linux 2026-11-25 (`3a79d55`); macOS postponed by the user; CI packs and checks the VSIX (`ci.yml:80-97`) |
| 4. No key, header or home path anywhere after a full Design and Author run | partly | key and headers after both runs (`assertNoLeak` `99c:169`, `:3431`, `:4668`, `:3427`, `:3724`); the home path after a Design run only (`:3449`, `:3609`); `assertNoLeak` does not check argv |
| 5. `skillsSource` switch; the view names the copy; the shell rule allows only that copy | met | `99c:3043`, `:3195`, `:3237`, `:877`; `rules.test.ts:67` |
| 6. Describe leaves the YAML byte-identical; Change lands as approved edits only, lint clean | met | `99c:4899`, `:4961`, `:5023`; the 8.13 manual check (sha256) and 8.14's |

- **R1–R11:** R2–R6 and R8–R11 are met in tests (R9 on Linux only). R1 is partly met: Tune and Scale don't exist yet, the strip has Design, Author and Test (`AssistantView.test.tsx:96`), and "starts fresh" was amended by the session-resume decision of 2026-11-27. R7 is partly met, as Done when 2.
- **S1. Stale spec and architecture text (spec reconciliation).**
  - The initiative spec's Non-goals (`spec-rpcn-vscode-designer.md:115`) still list "AI assistance", although epic 8 built it.
  - The architecture's Deferred row (`architecture-…md:463`) still says "Packaging per platform is the epic's decision", although AD-26 (amended 2026-11-25) and the code settle on one VSIX.
  - The epic file still says (Note, 2026-12-01) that 8.11 moves the cards to `links` data. 8.11's decision (2026-12-17) made that a change request.
  - The epic file does not record 8.8's split into 8.17 and 8.18, or the postponed macOS check.
- **S2. Six rpcn-skills change requests are open, and none records a status:** `prefer-host-rpcn-tools`, `rename-the-samples-file` (superseded by story 73), `links-card-fields`, `describe-an-existing-pipeline`, `change-an-existing-pipeline`, and `fix-pin-versions-and-the-author-header-doc`. Until `prefer-host-rpcn-tools` lands, only a prompt hint steers the agent to the in-process tools.
- **S3. Behavior that no requirement asked for.** All of it was added by recorded user decisions, so this is accepted, recorded so later retrospectives stop flagging it:
  - the model chip's cost marks (8.3);
  - per-turn timing and copy buttons (8.12);
  - Allow for this session (8.5);
  - design links in the editor (8.15);
  - session resume;
  - Compare with previous version (8.6);
  - assistant features built under other tickets in the range: `/unittests` (epic 9, 9.2), story 70 and story 73.
- **S4. Intent reinterpreted by decisions (accepted, recorded):**
  - `HOME` stays the real home, and R6 becomes "nothing new written there" (8.5);
  - `.env.example` is written without asking (8.7);
  - a typed message with an attachment runs Explain (8.13);
  - `/build` on an existing pipeline offers `/change` (8.14).
- **S5. Delivery.**
  - The assistant is documented: `README.md` L22-36 and L170-250, plus `CHANGELOG.md` under `[Unreleased]`.
  - `package.json` is still `0.0.1`, and there is no release workflow, only CI artifacts.
  - The epic's Done when names no production delivery step, so nothing in it is unmet. The release is an initiative-level step.

## Behavior verification

- **Not exercised end to end by this retrospective.** The assistant's flows need a real model (the user's key through the ADP proxy), and real model calls are kept to the user's own manual checks. So this run did not drive the assistant. What it relies on:
  - **The user's manual checks on VS Code 1.143.1, story by story.**
    - Recorded in the plans or commits for 8.1 (`487eb82`), 8.2 (Linux only, macOS postponed: `3a79d55`), 8.12 (`6576e57`, with the follow-up fix `4efc6bb`), and in the plans of 8.3, 8.5, 8.6, 8.13, 8.14 and 8.15.
    - Done in this session but not written into the plans: 8.8, where a screenshot showed the four tools working; 8.17 (metrics, the not-running note, with Explain's shell refusal seen, now bug 74); 8.18 (log errors on `mssql_cdc_cleanup_errors.yaml`); 8.11. The user said "tested, no issues" for each.
  - **The suites at the epic's end (8.11, 2026-12-17):** the full stable suite twice, 2395 passing, 1 pending, 0 failing; multiroot 19 passing; the webview tests 542 passing. They drive the assistant through the scripted fake host and fake model (`99c-assistant.ts`), not a real model.
- **Not checked at all:**
  - macOS and Windows (8.2's per-platform VSIX was checked on Linux only);
  - the `--label floor` run on VS Code 1.100 (excluded by the user);
  - a Cloud cluster for 8.17's and 8.18's Cloud paths, which were tested only against `FakeCloud` and `FakeLogs`.

## Previous-retro follow-through

Epic 7's retrospective (`epic-pipeline-metrics/epic-pipeline-metrics-retrospective.md`), action items AI-1 to AI-9:

- **AI-1** (the Show metrics Cloud step), the user: **landed**, bug 58 (`ea16264`).
- **AI-2** (the feed state after an access change), the user: **landed**, bug 59 (`b54fac0`).
- **AI-3** (Forget during Set up; the window's double post), the user: **landed**, bug 60 (`035353e`).
- **AI-4** (the VALUE_DEFAULT flake, and a note on secret storage settling), the user: the flake fix **landed** (bug 61, `8edade8`). For the settle note, **no evidence found**: there is no AGENTS.md, and the xvfb test memory has no such note.
- **AI-5** (full-ref ticket tags in AGENTS.md; rewrite "Ticket 8/9"), the user: **no evidence found**. In 8.11 (2026-12-17) the user decided to leave the "Story N" comments as they are, and epic 8 repeated the bare form (A5).
- **AI-6** (reconcile the architecture, UX and spec for metrics; close the epic), the user: **landed** (`a1ce877`, `f84a97d`).
- **AI-7** (a real-binary slowest-mark test and a socket check in `61-run-real.ts`), the next metrics ticket: **no evidence found**. `61-run-real.ts` has no "slowest" and no socket check. Epic 8's metrics tool (8.17) did not add one either.
- **AI-8** (backlog for the split and merges, C9–C12), the user: filed as 62 and 63 (`e193882`). 62 **landed** (`ee34d03`). For 63, **no evidence** of a build: no plan, no commit.
- **AI-9** (thorough lenses for high-risk tickets), the user: **landed** (`_bmad/custom/bmad-build.toml:7`). Epic 8's four high-risk plans (8.1, 8.2, 8.5, 8.14) ran all five lenses; the others ran Quick.

## Action items

Proposed, not applied: each becomes a ticket or an edit only when the user decides. Dispositions for the findings above: fix now = AI-1 to AI-4; defer = R3–R7, A2–A5 (folded into AI-8 and AI-11); accept = S3, S4, A1.

- **AI-1 (fix now, R1), the user → `bmad-ticket` bug, then `bmad-build`:**
  - The shell rule allows `rpcn_check.py run` only with `--bounded` and a `--timeout` at most the tool layer's `RUN_MAX_TIMEOUT_S`; any other `run` asks.
  - An Explain run refuses `run` altogether.
  - Unit tests in `rules.test.ts` cover `run` with and without `--bounded`, an over-long timeout, and Explain.
  - *Lesson:* a story's Never ("an unbounded `run`", 8.4) bound only its own tool, not the shell rule that 8.1/8.5 owned. When a story adds a capability, its plan checks every other path to the same action.
- **AI-2 (fix now, R2), `bmad-ticket` bug:**
  - The rule (the user, 2026-12-17): a Write or Edit of an existing pipeline file, its resources or a `.blobl` is never remembered for the session. It always asks, or shows its diff card.
  - Plus a test that combines a remembered key with an edit of the pipeline outside change mode.
- **AI-3 (Done when 4), `bmad-ticket` story:** check the home path after the Author run too, and the arguments passed to the runtime, in `assertNoLeak`'s fake-model runs.
- **AI-4 (Done when 2): closed.** The user decided on 2026-12-17 that the SLOW_MODEL webview unit test is enough. It is an accepted deviation.
- **AI-5 (Done when 3), `bmad-ticket` `hitl` backlog story (the user, 2026-12-17):** the postponed macOS manual check: the one VSIX on a clean VS Code, Install assistant runtime…, and one real request.
- **AI-6 (spec reconciliation, S1), the user → `bmad-spec`, `bmad-architecture`, `bmad-ticket`:**
  - lift "AI assistance" from the spec's Non-goals (`spec-rpcn-vscode-designer.md:115`), pointing at epic 8, AD-26 and R1–R11;
  - fix the architecture's Deferred row (`architecture-…md:463`): one VSIX, AD-26;
  - add to the epic file's Notes: the 8.8 → 8.17/8.18 split, the 8.11 change-request decision that replaces the `links` move, and the postponed macOS check.
- **AI-7 (S2), the user:** give each change request in `rpcn-skills-change-requests/` a status line (open, sent, superseded), and send the open ones to the rpcn-skills project. `prefer-host-rpcn-tools` comes first, since only a prompt hint steers the agent to the in-process tools until it lands.
- **AI-8 (A2, A3), `bmad-ticket` backlog story:** split `AssistantView` along its concerns (the run orchestration, the host-event mapping, the approvals, keep/undo, the stage) and `99c-assistant.ts` into suites, with no test's expected values changed. Epic 7's AI-8 refactor (story 63) is still unbuilt, so the two can be planned together.
- **AI-9 (process, from 8.18's multiroot failure and A3):** a suite that sets a Global setting resets it in its `finally` (the `secretEnv` leak). A shared helper, or a check at the end of each run that the test user settings are unchanged, would catch the next one.
- **AI-10 (process, behavior record):** a manual check the user did is written into the plan with what was checked. 8.8, 8.17, 8.18 and 8.11 have none.
- **AI-11 (defer, R3–R7, A4, A5), the user:** one backlog bug for R3 (resume after a skills switch). R4–R7 and A4/A5 stay recorded here unless they recur.
- **Carried from epic 7:**
  - AI-5's ticket tags were dropped by the user's 8.11 decision;
  - AI-7's real-binary slowest-mark test still has no evidence;
  - AI-8's story 63 is unbuilt (see AI-8 above).

## Acceptance verdict

**Verdict: accepted-with-open-items (the user's decision, 2026-12-17).** It overrides the machine verdict below.

**Machine verdict: rejected (not accepted).** The criteria were declared (the epic file's Done when 1–6).
- **Met:** Done when 1, 5 and 6.
- **Partly met:**
  - 2: "waiting for the first token" has a unit test only;
  - 3: macOS was not checked;
  - 4: the home path is checked after a Design run only, and the arguments are not checked.
- **Open high finding:** R1 lets an unbounded real run go with no card. It is a boundary the epic's R6 owns.
- **Every ticket is finished** (`pending_tickets` empty), so nothing here comes from unfinished work.

**The user's decision (2026-12-17):**
- accepted with open items: R1 and R2 are the next bugs (AI-1, AI-2);
- Done when 3: macOS is postponed, as a `hitl` backlog story (AI-5);
- Done when 2: the SLOW_MODEL webview unit test is enough (an accepted deviation, AI-4 closed);
- Done when 4: tracked as AI-3.

## Open questions

- None open. The four questions were answered by the user on 2026-12-17 (see Acceptance verdict).
