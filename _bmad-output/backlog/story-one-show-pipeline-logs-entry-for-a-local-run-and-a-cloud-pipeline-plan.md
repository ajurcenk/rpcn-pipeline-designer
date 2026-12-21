---
title: 'One Show pipeline logs entry for a local run and a Cloud pipeline'
type: 'feature'
ticket: '78'
created: '2026-12-18'
status: 'built'
baseline_revision: '6d11b65fae939769d47c1b3e7d819e919443aeb5'
route: 'full'
route_source: 'auto'
review: 'thorough'
review_source: 'pinned'
lenses_ran: ['quick']
review_loop_iteration: 0
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** A pipeline's log has two entries: **Show pipeline logs** for a Cloud pipeline (epic 6) and **Show log** for a local run (story 75). The user has to know which one applies.

**Approach:** `redpandaConnect.cloud.showLogs` becomes the one **Show pipeline logs** entry. With a Cloud view row as its argument it does what it does today. With a file (`Uri`), or with nothing, a resolver picks the right log for that file: the local run's tab, the Cloud pipeline its `.cloud.json` maps to, or a pick when both or neither apply. The run status bar menu, the Cloud row, the palette and a new graph-toolbar button all use that name.

## Decisions

- **The user, 2026-12-18:**
  - one unified entry, built before story 79;
  - the run status bar menu's item is renamed **Show pipeline logs** (it still opens the local run's log);
  - with no pipeline file active and no file run in this window, the command goes straight to today's Cloud flow.
- **Settled from the story's assumptions:**
  - the unified command keeps the id `redpandaConnect.cloud.showLogs`;
  - `redpandaConnect.showRunLog` stays registered, hidden from the palette (`when: false`), for the run menu and the tests;
  - "ran" means ran in this window (the local log store);
  - "mapped" means the file has a `.cloud.json` beside it, read when the command runs.

## Boundaries & Constraints

**Always:**
- **The file:** the `Uri` argument (the graph button's file), else the active detected pipeline file on disk.
- **Ran only:** the local tab opens, with no pick.
- **Mapped only:** today's Cloud flow for that file: Connect offered, then the mapped pipeline, or the gone message and the pick. A present but unusable `.cloud.json` (bad, or an old shared one) counts as mapped, so its messages still show.
- **Both:** a pick of "Local run · <file>", "Redpanda Cloud · <pipeline> · <cluster>" (the names from `.cloud.json`, the ids as fallback) and "Another Cloud pipeline…" (today's pick, for no file).
- **Neither:** a pick of "Run <file> and show its log" (runs it, then opens the local tab) and "A Cloud pipeline…".
- **No file active:**
  - nothing ran: today's Cloud flow;
  - else: a pick of the files that ran, the Cloud pipelines already loaded in the Cloud view, and "A Cloud pipeline…".
- **Cancel** any pick: nothing opens.
- **An old VS Code** (Cloud logs `notSupported`) affects only the Cloud choices; local logs still open.
- **Results** for tests: Cloud's `ShowLogsResult` as today, plus `{kind:'local', uri}`.

**Never:**
- changing either tab's content or behavior, log access, "Show logs around the error", or how a run starts or stops;
- a second palette entry for logs.

## I/O & Edge-Case Matrix

| Scenario | State | Expected |
|---|---|---|
| RAN_ONLY | Active file ran, no `.cloud.json` | Local tab, no pick |
| MAPPED_ONLY | Active file mapped, not run | Today's Cloud flow for it |
| BOTH | Ran and mapped | Pick: Local / Redpanda Cloud · p · c / Another…; each opens its log |
| NEITHER | Not run, not mapped | Pick: Run and show its log / A Cloud pipeline…; Run runs it and opens its tab |
| BAD_MAP | A bad `.cloud.json`, not run | Counts as mapped: today's message |
| NO_FILE_NONE | No active file, nothing ran | Today's Cloud flow |
| NO_FILE_RAN | No active file, two files ran | Pick of both files, loaded Cloud pipelines, A Cloud pipeline… |
| CANCEL | Escape on any pick | Nothing opens |
| ROW | Cloud view row menu | That pipeline's log, as today |
| GRAPH | Open Pipeline Logs in a graph | As the palette, for the graph's file |
| MENU | The run status bar menu | Stop, Show pipeline metrics, Show pipeline logs (the local log) |
| PALETTE | The command list | One "Show pipeline logs"; no "Show log" |

</frozen-after-approval>

## Code Map

- **Cloud command:**
  - `src/adapters/vscode/cloudView.ts`: registered at :734 (`SHOW_LOGS_COMMAND` :182), wrapper at :1600, `loadedPipelines()` at :1356, `ShowLogsResult` at :521.
  - `src/adapters/vscode/cloudLogs.ts`: `showLogs` at :330, `logsTarget()` at :467 (`connectedFirst()`, then `paletteTarget(() => this.ctx.activeConfig(), …)` :472).
  - `cloudActions.ts`: Connect at :119, active config at :131, `paletteTarget` at :143.
  - Add a `configOf` parameter to `logsTarget`/`showLogs`. The graph's file is not the active editor, and "Another Cloud pipeline…" needs `() => undefined`.
- **Resolver:** a new module, e.g. `src/adapters/vscode/pipelineLogs.ts`.
  - Inject it into CloudView as an option, or register the command in `extension.ts` and delegate to `cloud.showLogs(node)` for a node argument.
  - The mapping comes from `findMapping`/`MappingAt` (`cloudShared.ts:112`), so a bad file is seen too. `extension.ts:354` `mappingOf` has the names.
  - The pick follows `metricsPanel.ts:559 showFor` / `:619 pick`.
- **Local:** `src/adapters/vscode/runLogsPanel.ts` (command :36, register :303, `show(uri?)` :478, the ran filter :485, private). Add a public `ran(uri)` and `ranUris()`. The pick seam is `ui.pick` (:216).
- **Run menu:** `run.ts` `SHOW_LOG_ACTION` (:46), relabelled "Show pipeline logs"; `menu()` :377/:394-400; `RunOptions.showLog` :205. `extension.ts:328` stays wired to `showRunLog`.
- **package.json:**
  - `showRunLog` (:191) gets a `commandPalette` entry with `when: "false"` (:472);
  - `cloud.showLogs` (:401) keeps its palette entry (:620) and row menus (:902, :907);
  - the `runMenu` title (:196), if it names "log".
- **Graph button:**
  - `webview/src/graph/Graph.tsx`: `OPEN_METRICS` :78, prop :114, toolbar :454, button :456-461. Add `OPEN_LOGS = 'Open Pipeline Logs'` (`codicon-output`).
  - `main.tsx:155` posts the message.
  - `src/shared/protocol.ts` :181 type, :344 parse: add `logsRequested`.
  - The host is `src/adapters/graphPanel/graphPanel.ts:264`: mirror it with `SHOW_LOGS_COMMAND` and `this.uri`.
- **Tests whose expected values change, on purpose:**
  - `98a-run-log.ts:261`: `showRunLog`'s palette entry is now `when === 'false'`.
  - `97-logs.ts:1189` PALETTE_PICK and the next PALETTE_NO_ACCESS (`palette()` calls :1196-1233): earlier suites leave files that ran, so they now pick "A Cloud pipeline…" first (or clear the run stores).
  - The menu label: titles only in `run.test.ts:648,665`, `98-metrics.ts:620` and `98a-run-log.ts:235,246`, which use the constant.
  - Stays as it is: `97-logs.ts:1100` PALETTE_MAPPED's bad part, because a bad mapping counts as mapped. `97-logs.ts:2907` PALETTE_GONE and `:306/:323` (title, no `when`) also stay.
- **New tests:**
  - the resolver's units, each Matrix row through fake `ran`/`mapping`/pick seams;
  - `protocol.test.ts:79` (`logsRequested`);
  - a graph button test in `keyboard.test.tsx` (pattern :545/:576);
  - integration tests: BOTH, NEITHER and GRAPH (pattern `98-metrics.ts:640` GRAPH_BUTTON).
- **Docs:** `EXPERIENCE.md` :215, :239 and :259, `README.md` :90 and :92, and `CHANGELOG.md`.

## Tasks & Acceptance

**Execution:**
- [x] `cloudLogs.ts`/`cloudView.ts`: `configOf`; the unified command's dispatch.
- [x] The resolver module + unit tests: each Matrix row.
- [x] `runLogsPanel.ts`: `ran`/`ranUris`. `run.ts`: the relabel.
- [x] `protocol.ts`, `Graph.tsx`, `main.tsx`, `graphPanel.ts` + tests: Open Pipeline Logs.
- [x] `package.json`, `extension.ts`: hide `showRunLog`, the wiring.
- [x] Integration tests; update the listed tests.
- [x] Docs.

**Acceptance Criteria:**
- Given any Matrix scenario, when it runs in the tests, then the log the row names opens (or nothing on Cancel), and the Cloud logs suite passes with only the listed expectation changes.
- Given the Command Palette, when the user types "log", then there is one "Show pipeline logs" (and the log-access commands), no "Show log".

## Implementation Notes

- The user approved the plan with "Approve and continue" (2026-12-18), kept whole at about 1,800 tokens.
- The resolver is `src/adapters/vscode/pipelineLogs.ts` (`PipelineLogs`), built in `extension.ts` and injected into CloudView as `resolveLogs`; the command handler sends a `Uri` or no argument there and anything else (a row's node) to `showLogs(node)` as before. Without `resolveLogs` (no resolver), the old Cloud flow runs, on the `Uri` when one is given.
- "Mapped" is `logsMappingOf` (`findMapping` without workspace folders or `tagOf`): `own` with `ok` or `bad`, or `shared`, counts as mapped. A legacy shared file that the Cloud flow's `tagOf` would give to another config therefore still counts as mapped here; the Cloud flow then goes to its pick.
- BOTH with a mapping with no names (bad or shared): the Cloud entry is "Redpanda Cloud · <mapping file>".
- "Run <file> and show its log" opens the document, runs `redpandaConnect.run`, then opens the local tab even if the run was refused (the tab's not-run state then shows).
- 97-logs: a suite-wide resolver pick seam answers "A Cloud pipeline…" (earlier suites leave files that ran), instead of clearing the run stores.
- Test API: `pipelineLogs` (`show`, `ui`), and `runLog` also exposes `ran`/`ranUris`.

## Plan Change Log

## Review Triage Log

Pass 1 (Quick lens): high 0, medium 1, low 4 (3 patched, 1 rejected), false 0. The patches were sent to the implementer through re-engagement.
- **medium: the Cloud side of BOTH and the `configOf` path are not shown in integration.** The BOTH test's Cloud choice stops at Connect (no account), and nothing runs `cloudLogs.showLogs(configOf)` → `paletteTarget` for a file other than the active editor, which is the GRAPH case on a mapped file. Patch: an integration test with a connected `FakeCloud` and a mapped file, whose graph button (or the Cloud choice in BOTH, the graph's file not active) opens that mapped pipeline's Cloud log.
- **low: PALETTE_PICK's new `every` assertion is vacuous** when no earlier suite left a file that ran. Patch: when `ranUris()` is not empty, assert the resolver's pick was offered and answered "A Cloud pipeline…".
- **low: `README.md:94` still says "Show log"** for the run menu's item. Patch.
- **low: the status bar item's tooltip and title (`run.ts:621-622`) still say "log".** Patch: "…or its pipeline logs" and "Stop, show metrics or show logs".
- **low, rejected: NO_FILE_RAN has no integration test.** That is within the plan, and the unit test covers each choice through the seams.

## Verification

**Commands:**
- `npm run compile`, `npm run lint` and `npm run test:webview` -- expected: clean, pass.
- `npm run compile-tests`, then `env -u WAYLAND_DISPLAY -u DISPLAY -u XDG_SESSION_TYPE ELECTRON_OZONE_PLATFORM_HINT=x11 xvfb-run -a npx vscode-test --label stable --grep "logs|Local run log|metrics|graph|run"` -- expected: pass. One integration run at a time; never `--label floor`. The orchestrator runs the full stable suite twice and multiroot once.

## Orchestrator verification (2026-12-21)

- The first verification run was cut off when the session ended (its output was lost); it was run again in full.
- `npm run compile`, lint and `compile-tests`: clean. `npm run test:webview`: 552 passing.
- Full stable suite twice: 2446 passing, 1 pending, 0 failing each (16–17 min). `--label multiroot`: 19 passing. No floor run. The test user settings were clean afterwards.
- `vsce package` and `check:vsix`: clean; recompiled afterwards.
