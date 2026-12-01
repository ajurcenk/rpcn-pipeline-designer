---
title: 'The Author stage: build the pipeline from a ready note'
type: 'feature'
ticket: '7'
created: '2026-11-30'
status: 'built'
baseline_revision: 'f5f88f4cfa91b7dfd5ab988884919f976a6c430f'
route: 'full'
route_source: 'auto'
review: 'thorough'
review_source: 'pinned'
lenses_ran: ['quick']
review_loop_iteration: 0
context:
  - '{project-root}/_bmad-output/initiative-rpcn-vscode-designer/epic-rpcn-ai-assistant/epic-rpcn-ai-assistant.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** A `ready` design note cannot be built: `/build` is off everywhere, and the run is always `rpcn-design`. The rules don't know `rpcn-author`'s files. Nothing shows lint rounds, deviations or a pipeline that still fails lint, and the graph isn't opened.

**Approach:**
- `/build` (and the design turn's `/build` chip) runs `rpcn-author` on the stage's ready note.
- The rules let the stage write its own files and refuse to write over an existing pipeline.
- The turn shows each lint round, the files written, the note's deviations, and a lint-still-failing state after 3 revisions.
- The graph opens beside the new pipeline.

## Boundaries & Constraints

**Always:**
- **`/build`:**
  - **When it is on:** the stage note is `ready` with no blocking decision.
  - **When it is off:** otherwise, with 8.6's hint. With no note at all, the hint is "Design a pipeline first (/design)".
  - **`run()`:** checks the state's build hint, not only the static table.
  - **`runClaimed`:** passes `COMMAND_SKILLS[command]` (so `rpcn-author` for `/build`), and the log line names the skill.
  - **The prompt:** `promptFor` names the note, for example "Build the pipeline from `<relative path>.design.md`.", followed by the user's text if any.
  - **The design turn's `/build` chip** is enabled under the same rule and sends `/build`.
- **Write rules** (`rules.ts`, `STAGE_ARTIFACTS['rpcn-author']`):
  - **Allowed with no card:**
    - `Write` of a new `<name>.yaml`/`.yml`, `<name>.resources.yaml`/`.yml` or `<name>.<label>.blobl` inside the workspace;
    - `Write` or `Edit` of `.env.example` (an exception to the risky-write rule, for that exact basename only);
    - `Edit` or `MultiEdit` of the stage's `*.design.md` (deviation rows).
  - **Denied:** `Write` to one of those pipeline files when it already exists ("rpcn-author never writes over an existing pipeline; the skill asks for a new name"). That covers `.yaml`, `.yml`, `.resources.*` and `.blobl`. An `Edit` of an existing pipeline file asks.
  - Everything else is unchanged from 8.5.
- **Lint rounds:**
  - **Rows:** each `rpcn_check lint` step (tool or shell) in an author turn is labelled "Lint round N: …", with its result (`0 errors` / `N errors`).
  - **The still-failing state:** when the turn ends and its last lint round failed after 4 rounds (the first plus 3 revisions), it shows "Lint still fails after 3 revisions: <first error>". The actions are **Open pipeline** and **Show problems** (`workbench.actions.view.problems`).
  - **An earlier failure:** a last round that failed with fewer rounds shows only the row's result.
- **Deviations:**
  - **The parser:** `src/core/designNote.ts` gains `deviations(text)`, which reads the note's `## Deviations` table (section, what, why, date and blocking columns).
  - **The note card** lists the rows the turn added (the rows after the turn minus the rows before it, using 8.12's before-copy) under "Deviations from the note", or shows "No deviation from the note."
- **The graph:**
  - **When:** the turn ends with a lint-clean pipeline written.
  - **How:** the view opens the pipeline in the editor (`showTextDocument`), then runs `redpandaConnect.showGraph` with its URI. The graph opens beside it.
  - **When not:** a file the user hid with Hide graph is not opened, and the turn shows **Open graph** instead.
- **Files:** the turn's file rows (8.12) list everything written or edited, with Keep, Undo and diffs. The note card's status stays as is.
- **Masking:** all new text goes through `mask()`.

**Never:**
- overwriting an existing pipeline, resources or `.blobl` file;
- `/build` from a draft or blocked note;
- auto-running `rpcn-test` (that is 8.9);
- writing anything from the view itself.

## I/O & Edge-Case Matrix

| Scenario | Input | Expected | Error handling |
|---|---|---|---|
| BUILD_ON | A ready note, no blocking decision | `/build` is enabled; sending runs `rpcn-author` with the note in the prompt | — |
| BUILD_OFF | A draft note, or no note | `/build` is off with its hint | — |
| HAPPY_AUTHOR | The fake model writes `x.yaml`, `x.shape.blobl`, `.env.example` and lints clean in round 1 | No cards for those writes; rows "Lint round 1: … 0 errors"; the file rows; the graph open beside `x.yaml` | — |
| LINT_FIX | Round 1 fails, round 2 is clean | Two lint rows; no failing state | — |
| LINT_FAILS | 4 rounds, all failing | "Lint still fails after 3 revisions: <err>" with Open pipeline and Show problems; the graph is not auto-opened | — |
| NO_OVERWRITE | `x.yaml` exists; the model Writes `x.yaml` | Denied; the step is marked denied; the file is unchanged | — |
| EDIT_EXISTING | An `Edit` of an existing `x.yaml` | A card | — |
| ENV_EXAMPLE | A `Write` or `Edit` of `.env.example` | No card | — |
| ENV_OTHER | A `Write` of `.env` | A card with no session choice (unchanged) | — |
| DEVIATION | The model Edits the note, adding one Deviations row | The card lists that row; the note's file row has a diff | — |
| NO_DEVIATION | The note is unchanged | "No deviation from the note." | — |
| HIDDEN_GRAPH | The user hid the graph for `x.yaml` earlier | Not opened; **Open graph** is shown | — |
| STAGE | After the build | The strip shows Author ✓ (8.6's rule: `<name>.yaml` exists) | — |

## Decisions (the user, 2026-11-30)

- **`.env.example`:** written by a build with no card, as an exception for that basename only; the other `.env*` files still always ask.
- **The graph:** a file the user hid is not opened; the turn offers Open graph instead.
- **Plan size:** about 2,400 tokens, kept as one story.

</frozen-after-approval>

## Code Map

- **`src/shared/assistantProtocol.ts`:**
  - `COMMAND_HINTS` (l.438): `build` becomes null.
  - `BUILD_BLOCKED_HINT` (l.444) is kept, and a new no-note hint is added.
  - `COMMAND_SKILLS` (l.497) already maps build to rpcn-author.
  - The turn gains `lintRounds` and `lintFailing`, the note card gains `deviations[]`, and a new action is added; their parsers too.
- **`src/adapters/vscode/assistantView.ts`:**
  - **`/build`:** `run()` (l.987-1009) checks the stage hint. `runClaimed` (l.1012, the hard-coded skill at l.1071 and the log at l.1068) passes the skill.
  - **The build hint:** `buildHintOf` (l.763) returns null for a ready, unblocked note, and the no-note hint when there is none.
  - **The chip:** `maskedTurn` (l.709-760).
  - **The prompt:** the note path comes from `stageNote()` (l.784).
  - **After the turn:** the graph-open and the failing state go in `endTurn`. Actions go in `turnAction` (l.1676).
- **`src/adapters/assistant/agentSdkHost.ts`:** `promptFor` (l.105) takes an optional note path.
- **`src/adapters/assistant/rules.ts`:**
  - **`STAGE_ARTIFACTS`** (l.119-122): add the rpcn-author entry.
  - **`decide`** (l.186): the existing-file deny for author Writes (sync `fs.existsSync`), and the `.env.example` exception before `isRiskyWrite` (l.150).
  - **Tests:** `rules.test.ts`.
- **`src/adapters/assistant/events.ts`:** the lint step label (l.47) and the round number come from the view (it counts per turn).
- **`src/core/designNote.ts`:** `deviations()`, with tests in `designNote.test.ts`. The format is in `assets/rpcn-skills/skills/rpcn-author/references/design-note.md` §3-4 and `rpcn-design/references/design-format.md` l.67-82.
- **The graph:** `src/adapters/graphPanel/panels.ts`: `SHOW_GRAPH_COMMAND` (l.50), `show` (l.716), the hidden check (the Hide state per file; expose `isHidden(uri)` if there is none). The view runs the command, so no dependency is added.
- **Webview:** `NotePreview.tsx` (deviations), `Turn.tsx` (the failing notice and actions), `Composer.tsx` (the `/build` hint), CSS.
- **Tests:**
  - **`fakeAssistantHost.ts`:** an `authorScript()` with writes and lint steps.
  - **`fakeBinary.ts`:** `connectScript({lint})` (l.93, l.111-139) for failing rounds.
  - **99c:** every Matrix row. Update the existing assertions at l.845, l.1093-1097, l.1355-1392 and l.330/346/1083/1297. Use `graphHelpers.ts` `api().graphPanels.panelFor`.

## Tasks & Acceptance

**Execution:**
- [ ] `src/adapters/assistant/rules.ts` (+ test) -- the author artifacts, no overwrite, `.env.example` -- the boundaries.
- [ ] `src/core/designNote.ts` (+ test) -- `deviations()` -- one parser.
- [ ] `src/adapters/assistant/agentSdkHost.ts`, `events.ts` -- the prompt names the note; the lint labels -- the agent side.
- [ ] `src/shared/assistantProtocol.ts`, `src/adapters/vscode/assistantView.ts` -- `/build` on, the skill passed, lint rounds, the failing state, deviations, opening the graph -- the host side.
- [ ] `webview/src/assistant/{NotePreview,Turn,Composer}.tsx`, CSS (+ tests) -- the UI.
- [ ] `src/test/helpers/*`, `src/test/integration/suites/99c-assistant.ts` -- every Matrix row, including a fake-model run from a ready note to lint-clean files with the graph open -- proof.
- [ ] `README.md`, `CHANGELOG.md`.

**Acceptance Criteria:**
- Given a ready note, when the user sends `/build`, then a fake-model run writes lint-clean files with no approval card, and the graph is open beside the pipeline.
- Given the full stable suite, when it runs, then every earlier test passes.

## Implementation Notes

## Plan Change Log

## Review Triage Log

**Pass 1 (Quick lens):** 8 findings. By verdict: high 1, medium 2, low 5. By route: 7 patch, 1 rejected.

| # | Finding | Verdict | Route | Evidence / action |
|---|---|---|---|---|
| 1 | A lint revision of the build's own new file is denied (Write) or asks (Edit), so the skill's fix-and-relint loop cannot run | high | patch | `decide` checks existence with `fs.existsSync` at call time, so a file the turn just wrote counts as existing. Patch: pass the turn's created files (snapshots with `before === null`) into the rule context; a Write or Edit of those is allowed with no card. A pipeline that existed before the turn is still protected. Add a fake-model LINT_FIX test that writes between rounds. |
| 2 | The no-overwrite deny covers any existing `.yaml`, `.yml` or `.blobl` in the workspace (CI files, docker-compose), not only the author's pipeline files | medium | patch | `PIPELINE_FILE` is a suffix match. Patch: deny only paths that match the author artifact patterns (`<name>.yaml/.yml`, `.resources.*`, `<name>.<label>.blobl`, outside dot-folders); everything else keeps 8.5's behaviour (ask, key `Write`). Fix the `x.blobl` unit row. |
| 3 | An older design turn's `/build` chip builds the latest note, not its own | medium | patch | The chip posts a bare `/build`, and `runClaimed` uses `stageNote()`. Patch: the chip sends its turn's note, the run builds that note (if it is still ready and unblocked, otherwise `disabled` with the hint), and the composer's `/build` keeps using the stage note. |
| 4 | Multi-root: `/build` shows as on for a note in another folder, then does nothing | low | patch | Patch: the build hint says "The note is outside the folder the assistant works in" when the stage note is outside `workspaceFolder()`. |
| 5 | An `ok: false` envelope with `error_count: 0` counts as a clean lint round, so the graph auto-opens | low | patch | Patch: `lintOutcome` treats `ok: false` as at least 1 error. |
| 6 | NO_OVERWRITE asserts a failed mark, not "denied" | low | rejected | A rule deny shows like the existing "Writes stay inside the workspace folder." deny: a failed step with the reason. That is the established display, and the user decides no card. |
| 7 | No test asserts that the graph is in a column beside the pipeline | low | patch | Patch: assert that the graph panel's view column differs from the pipeline editor's and is beside it. |
| 8 | `.env.example` inside a dot-folder is allowed with no card | low | patch | Patch: apply the dot-folder exclusion to the `.env.example` entry too. |

## Verification

**Commands:**
- `npm run compile && npm run test:webview` -- expected: pass.
- `npm run compile-tests`, then `env -u WAYLAND_DISPLAY -u DISPLAY -u XDG_SESSION_TYPE ELECTRON_OZONE_PLATFORM_HINT=x11 timeout -k 15 900 xvfb-run -a npx vscode-test --label stable --grep "assistant|graph"` -- expected: pass.
- The full stable suite twice, then `--label multiroot` -- expected: all pass. Run one at a time; never `--label floor`.

**Manual checks:**
- One real `/build` from a ready note in the dev host:
  - the files and lint rounds;
  - any deviations;
  - the graph beside the pipeline;
  - Author ✓.

### Orchestrator verification (final, 2026-12-01)

- `npm run compile` passed; `npm run test:webview` 512/512; `npm run compile-tests` passed.
- The full stable suite twice: both runs clean, 2050 passing and 1 pending each (14–16 min). `--label multiroot`: 15 passing. No floor run.

## Manual Check

- 2026-12-01, the user, VS Code 1.143.1 dev host from `.vscode-test`, through their Redpanda ADP endpoint: a real `/build` from a ready note, tested with no issues.
- The user checked:
  - `/build` enabled for a ready note, and the chip;
  - the `rpcn-author` run with "Lint round N" rows;
  - no cards for the build's own files;
  - the file rows and the deviations on the note card;
  - the graph opened beside the pipeline, and Author ✓.
- **Two departures from the plan, kept and recorded:**
  - A new pipeline file in a dot-folder (for example `.github/workflows/ci.yaml`) still asks, so a build cannot write a CI workflow with no card.
  - The Deviations table's fifth column is parsed as `resolved` (`design-format.md`), not "blocking".
