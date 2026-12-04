---
title: 'Start from an existing pipeline, and describe it'
type: 'feature'
ticket: '13'
created: '2026-12-02'
status: 'built'
baseline_revision: '5ec279f43d5ed01bb2e39fbc1de41d8159d4a4b3'
route: 'full'
route_source: 'auto'
review: 'thorough'
review_source: 'pinned'
lenses_ran: ['quick']
review_loop_iteration: 0
context:
  - '{project-root}/_bmad-output/initiative-rpcn-vscode-designer/epic-rpcn-ai-assistant/epic-rpcn-ai-assistant.md'
  - '{project-root}/assets/rpcn-skills/skills/rpcn-design/references/describe.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** The assistant only starts from a plain request. A hand-written pipeline with no note can't enter the note-driven flow: the stage strip is note-centric (no note, no stage), and nothing asks rpcn-design's describe mode (bundled since 8.16) to write a note for it.

**Approach:** A new command, Ask RPCN Assistant, on a pipeline (editor title, Explorer context menu, the graph's toolbar) focuses the view with that pipeline attached. The stage strip is computed from the attached pipeline's files. Start chips offer Describe this pipeline, Explain it and Test it. Describe runs rpcn-design with a describe prompt. Only `<name>.design.md` may be written, and the pipeline's files are denied. Explain is a run that writes nothing.

## Decisions (the user, 2026-12-02)

- **The "Change it…" chip** is hidden until 8.14, which adds it with `/change`. 8.13's start chips are Describe this pipeline, Explain it and Test it.
- **Explain runs with no skill, read-only.** `AssistantRequest.skill` becomes optional for `mode: 'explain'`. The lead text says to answer about the attached pipeline from its files and the rpcn tools, and to write nothing. The plugin's skills stay installed, but no skill is named.
- **With a pipeline attached, a typed message with no slash command runs Explain.** `/design` and `/test` work as today. With no attachment, plain text still starts a design run.
- **The full plan is kept** at about 2,100 tokens.
- **EXPERIENCE.md's assistant section is left to 8.11** (the user, 2026-12-04). 8.13 does not touch EXPERIENCE.md; 8.11 covers the start-from-existing entry points, Describe and Explain with the rest of the assistant.

## Boundaries & Constraints

**Always:**
- **Stage from files:** the stage of an attached pipeline is computed from its files.
  - Author ticks (shown "Author ✓ (existing)") when the pipeline exists.
  - Design ticks when `<name>.design.md` is `ready`.
  - Test ticks when the report's verdict is `pass`.
- **Describe** only writes `<dir>/<name>.design.md`. Edits or writes to the pipeline, its `.resources.yaml`, `.blobl` or `.env.example` are denied, not asked. The turn's file list shows the note, and the pipeline as "unchanged".
- **Describe on an existing note** leaves the skill's own update-or-leave question to rpcn-design (existing card).
- **Explain** denies every Write, Edit, MultiEdit and NotebookEdit, and every shell command other than the allowed `rpcn_check.py` one.
- **The attachment** shows as a chip in the composer with a remove ×. New conversation clears it. The attached pipeline is masked like any other text.
- **The command** checks host-side that the file is a pipeline (`isPipelineFileName` and `isRedpandaConnectConfig`), and shows a warning message otherwise.

**Never:**
- No change mode: "Change it…" and `/change` belong to 8.14.
- No parsing of the note beyond the existing `designNoteStatus` and `testReportOf` (8.11 moves them to `links`).
- No skills edits.
- No new skill in `RPCN_SKILLS`.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|---|---|---|---|
| HAND_WRITTEN | Ask on `flows/a.yaml`, no note | Attached chip `a.yaml`; strip Author ✓ (existing), Design and Test open; chips Describe, Explain, Test | — |
| DESCRIBE | Describe chip | rpcn-design run; prompt names the pipeline's workspace-relative path and asks for describe mode; note written; pipeline byte-identical | Edit of `a.yaml` is denied with a text that the pipeline is never changed in describe |
| NOTE_EXISTS | Ask on a pipeline whose note is `ready` | Strip Design ✓ and Author ✓; Describe still offered | The skill asks update or leave |
| EXPLAIN | Explain chip, or typed text with the attachment | Run with no skill named; a lead "Explain … answer from the files, write nothing" | Any write is denied |
| NO_ATTACHMENT | Typed text, no attachment | A design run, as today | — |
| NOT_PIPELINE | Explorer on a non-pipeline YAML | No attachment | Warning: "… is not a Redpanda Connect pipeline." |
| BUSY | Ask while a run is in flight | The attachment changes only after the run | Existing busy rule |

</frozen-after-approval>

## Code Map

- `src/adapters/vscode/assistantView.ts`:
  - `AssistantView` (L512), `register` (L608), `RUN_ASSISTANT_COMMAND` (L118);
  - `receive` (L1171), `run` (L1259), `runClaimed` (L1312–1400);
  - stage: `computeStage` (L1010), `stageNote` (L1023), `refreshStage` (L1041), `stagePipeline` (L984);
  - chips `maskedTurn` (L860);
  - the host seam `setHostFactory` (L637).
- `src/adapters/vscode/assistantStage.ts`: `stageOfNote` (L82), `noteOfFile` (L52), `testPassed` (L97). Add `stageOfPipeline` next to `stageOfNote`, reusing `noteOfFile` and `testPassed`.
- `src/shared/assistantProtocol.ts`:
  - `AssistantCommand` (L131), `COMMAND_SKILLS` (L624), `parseCommand` (L630);
  - `AssistantChipView` (L239), `AssistantStateMessage` (L308), `AssistantWebviewMessage` (L362).
  - Add an attachment field to the state, a `detach` message, and start-chip ids `describe`/`explain`. Commands stay `design|build|test`. Describe is a design run with its own prompt; Explain is a run kind, not a slash command.
- `src/adapters/assistant/host.ts` `AssistantRequest` (~L110): add `mode?: 'describe' | 'explain'` and `pipeline` used with it.
- `src/adapters/assistant/agentSdkHost.ts`:
  - `promptFor` (L126): today `request.pipeline` means "test the pipeline" (`testPipelineText` L112), so branch on `mode` first;
  - rules ctx L175–179.
- `src/adapters/assistant/rules.ts`:
  - `BoundaryContext` (L37); `STAGE_ARTIFACTS` (L170): rpcn-design is any `.design.md`; narrow it in describe to the pipeline's note via the function-form `ArtifactName`;
  - `decide` (L317): add a describe deny of own pipeline files (`isOwnPipelineFile` L199), and an explain deny of all writes, both before the workspace rule (L333).
- `webview/src/assistant/AssistantView.tsx` (strip L305, `stageTicks` L150, the empty state), `Composer.tsx` (attachment chip).
- `package.json`:
  - `editor/title` (L612–638, `when` like `showGraph`'s with `redpandaConnect.detectedPaths`);
  - add `explorer/context` (`resourceExtname =~ /\.ya?ml$/`);
  - hide the new command in `commandPalette` unless a pipeline is active.
- Graph:
  - `src/shared/protocol.ts` `WebviewMessage` (L161) and `parseWebviewMessage` (L311);
  - `src/adapters/graphPanel/graphPanel.ts` L240–256 (copy `metricsRequested` → `executeCommand(…, this.uri)`);
  - `webview/src/Graph.tsx` (`OPEN_METRICS` L75) and `webview/src/main.tsx` L150.
- Tests:
  - `src/test/helpers/fakeAssistantHost.ts` (`happyScript` L88, `readyNote` L59): add `describeScript`;
  - `src/test/helpers/fakeMessagesApi.ts` for the fake-model run (99c ~L2635 shows the pattern);
  - `src/test/integration/suites/99c-assistant.ts`;
  - `src/test/adapters/assistant/rules.test.ts`, `agentSdkHost.test.ts`, `src/test/adapters/vscode/assistantStage.test.ts`;
  - `webview/src/assistant/*.test.tsx`.

## Tasks & Acceptance

**Execution:**
- [x] `assistantStage.ts` -- `stageOfPipeline(pipeline, read, exists)` -- the strip for an attached pipeline.
- [x] `host.ts`, `agentSdkHost.ts` -- `mode`, an optional `skill` for explain (no "Use the … skill" line), and the describe/explain lead texts -- the describe prompt must hit describe.md's trigger ("Describe the pipeline `<rel>`: write its design note …").
- [x] `rules.ts` -- the describe and explain denies, and the narrowed describe artifact -- the pipeline stays byte-identical.
- [x] `assistantProtocol.ts`, `assistantView.ts` -- the attachment, the `redpandaConnect.assistant.askAbout` command, start chips, detach, the stage from the attachment, the "unchanged" row -- the view side.
- [x] `package.json`, the graph protocol, `graphPanel.ts`, `Graph.tsx`, `main.tsx` -- the three entry points.
- [x] webview `AssistantView.tsx`, `Composer.tsx` -- the strip label, the start chips, the attachment chip.
- [x] Tests -- the I/O matrix's unit rows; 99c rows for each entry point (command with a URI, the graph message, the editor-title and explorer `when` clauses checked from `package.json`); a fake-host describe turn ending with the note and the pipeline byte-identical; a fake-model describe run (`FakeMessagesApi`) whose Edit of the YAML is denied and whose Write of the note passes; explain denies a Write.
- [x] README, CHANGELOG -- Ask RPCN Assistant.

**Acceptance Criteria:**
- Given a hand-written pipeline, when the user asks from any of the three entry points, then the view shows it attached, with Author ✓ (existing) and the three start chips.
- Given Describe on that pipeline, when the run ends, then `<name>.design.md` exists, the YAML's bytes are unchanged, and the turn lists the note as new and the pipeline as unchanged.
- Given Explain, when the model tries any write, then it is denied and nothing on disk changes.

## Implementation Notes

- The command is `redpandaConnect.assistant.askAbout` (`ASK_ASSISTANT_COMMAND` in `assistantProtocol.ts`, so the graph panel imports no view code). It returns `attached`, `queued` (a run is claimed: attached when the run ends), `notPipeline` (warned through the new `AssistantViewUi.warn`) or `none`.
- The start chips show while the attachment is fresh (no run started since it was attached) and no run goes; `startChipClicked` runs Describe and Explain with an empty prompt (the lead alone) and Test as `/test`. Describe and Explain are off with the pipeline-outside hint when the attachment is outside the folder the assistant works in.
- With an attachment, `stageNote()` is the attachment's note and `stagePipeline()` the attachment, so `/build` and `/test` follow it.
- Describe's deny covers the attached file by path, `<name>.yaml/.yml`, `<name>.resources.yaml/.yml`, every `.blobl` and every `.env.example`; other writes still ask. The note rule is the function-form name plus the pipeline's folder (`pipelineFile` in `BoundaryContext`).
- Explain denies writes before the TMPDIR allow (so even its own temp folder), and every Bash call that is not the plain `rpcn_check` call.
- The "unchanged" row is a view-only file row (`unchanged: true`) added when the pipeline's bytes at the turn's end equal its bytes at the start.

## Plan Change Log

## Review Triage Log

**Pass 1 (Quick lens):** 5 findings: medium 2, low 2, false 1. 4 patched, 1 rejected.

| # | Finding | Verdict | Route | Evidence / action |
|---|---|---|---|---|
| 1 | Typed text with a gone or outside attachment is dropped silently; the gone hint reads "Build the pipeline first" | medium | patch | `run()` posted and returned `'disabled'` with no log, after the composer had cleared the text; `attachHint` reused `testHintOf`. Patched: `ATTACHMENT_GONE_HINT`/`ATTACHMENT_OUTSIDE_HINT` on the attachment view, a log line, and the composer keeps plain text and shows the hint. 99c covers outside and gone; a Composer test covers the kept text. |
| 2 | The graph's Ask button on an untitled pipeline says it "is not a Redpanda Connect pipeline" | low | patch | Show Graph is allowed on untitled configs (suite 86), and `askAbout` rejected non-`file` schemes with the not-a-pipeline text. Patched: `SAVE_FIRST_TEXT` for `untitled`, plus a 99c UNTITLED row. |
| 3 | A `/design` follow-up after a describe turn (Answer…/Change…) runs without `mode`, so pipeline edits ask instead of being denied | medium | patch | `answerText` gives `/design …`, and `run()` set no mode. Patched: a `/design` in a conversation with a describe turn on the same attachment carries `mode: 'describe'`; `promptFor` puts the describe lead only on a request with no `sessionId`. 99c DESCRIBE_FOLLOW_UP and a unit row added. |
| 4 | AC 1 checked the stage and chips only on the URI path | low | patch | The active-editor and graph cases asserted only the attachment. Patched: a shared `assertHandWritten()` in both. |
| 5 | The strip renders "✓ Author (existing)", not "Author ✓ (existing)" | false | rejected | Every stage in the strip renders its tick before its name (8.6's `stageTicks`). The frozen text names the label's content (the tick and the "(existing)" suffix), not a new order for one stage. |

## Verification

**Commands:**
- `npm run compile && npm run test:webview` -- expected: pass.
- `env -u WAYLAND_DISPLAY -u DISPLAY -u XDG_SESSION_TYPE ELECTRON_OZONE_PLATFORM_HINT=x11 xvfb-run -a npm test -- --grep "assistant"` -- expected: pass. Then the full stable suite (no `--label floor`), one run at a time.
- `vsce package` and `check-vsix` -- expected: pass.

**Manual checks:**
- In the 1.143.1 dev host: Ask on a hand-written pipeline from the editor title, run Describe once with the real endpoint, confirm the note and the unchanged YAML; Explain once.

### Orchestrator verification (final, 2026-12-04)

- `npm run compile` passed; `npm run test:webview` 523/523.
- The full stable suite: run 1 clean, 2151 passing and 1 pending (16 min). Run 2: 2150 passing, 1 failing — ticket 39 VALUE_DEFAULT / VALUE_AND_NAME / CANCEL in `95-environment-view` ("its record goes too", the memento lag of bug 41, with the dev host open beside it); 8.13 does not touch the Environment view. Run 3 clean, 2151 passing and 1 pending (16 min). `--label multiroot`: 15 passing. No floor run.
- `vsce package` and `check-vsix`: 71 files, 1.7 MB, no Anthropic package.

## Manual Check

- 2026-12-04, the user, VS Code 1.143.1 dev host, on `.vscode-test/story-8-12/flows/order_relay.yaml` (hand-written, no note), tested with no issues:
  - Ask RPCN Assistant from the editor title, the Explorer and the graph toolbar; the attachment chip, the strip and the start chips;
  - Describe once with the real endpoint: `order_relay.design.md` written `ready` with `inputs: []`, and the YAML byte-identical (sha256 `5c5927c6…3a605` before and after);
  - Explain once: an answer and no file changes.
- **Found during the check, not caused by 8.13:** a project-root `from "./flows/….blobl"` import is flagged by the live parse and lint when VS Code is started outside the workspace folder. It is filed as backlog bug 67.
