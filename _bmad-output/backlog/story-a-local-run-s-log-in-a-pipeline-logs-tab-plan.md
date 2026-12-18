---
title: "A local run's log in a Pipeline Logs tab"
type: 'feature'
ticket: '75'
created: '2026-12-18'
status: 'built'
baseline_revision: '8ba6165c5c7f0e8f23edfa79448ab848dbd0755f'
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

**Problem:** A local run writes its log only to the run terminal, as raw logfmt or JSON lines. A Cloud pipeline's log opens in the Pipeline Logs tab, with rows, level chips and search.

**Approach:** A separate local panel reuses the logs webview and protocol: one editor tab per file, fed by the run's output as it arrives. Its own store keeps the last 10,000 lines of the file's current run. The Cloud `LogsPanel` is unchanged.

## Decisions

- **The user, 2026-12-17 (story 75's Notes):**
  - a backlog story;
  - a first version with live rows, level chips and search;
  - its own buffer, the last 10,000 lines of a run, kept after stop and reset on the next run;
  - opened from the run status bar menu (beside Show pipeline metrics) and a Show log command on the active file;
  - one tab per file, titled with the file name;
  - the terminal stays the default view.
- **Delegated to the orchestrator's recommendation (the user, 2026-12-18):**
  - **Editor tabs, not a bottom-panel view.** One per file, so a local and a Cloud log can be open together (AC6).
  - **Masking.** The run terminal masks nothing (`run.ts:580` writes the raw chunk), so AC5's "as the terminal masks it" has no rule to copy. The tab masks the run's secret values (`activeSecretValues()?.mask`) and the home folder (as `~`) in every row, in search and in copy. It shapes and masks rows from the stored raw lines, so a secret loaded later is caught too.
  - **A stopped run's log opens through the command.** The status bar menu exists only while a run is running.

## Boundaries & Constraints

**Always:**
- **Rows.** Each line of the run's stdout and stderr becomes one row, newest at the end:
  - **Parsed line** (logfmt `level=`, or JSON with `level`): its time (or the time it arrived), level, component path (`path`, else `label`), message (`msg`/`message`, with `error` added) and its other fields.
  - **Anything else** (a panic's stack, plain output): a raw row with no level, never dropped.
  - The dim `$ …` line, the rebind notice and the exit line the extension writes are not rows.
- **Buffer.**
  - The last 10,000 lines of the file's current run. Older rows drop, and the footer says how many.
  - A partial last line is kept until its newline, or until the run exits.
  - A new run of the file (not story 62's automatic port rebind) starts the buffer over.
  - Lines arrive whether or not a tab is open.
- **Filtering.** The Cloud tab's level chips (with counts) and search work on the masked rows.
- **States.**
  - The file has not run in this window: "<file> has not run in this window" with **Run <file>**, and no rows.
  - A run that has stopped keeps its rows.
- **Header** "Local run · <file>". No Live, range menu, Load older, Export, records-per-hour strip or "Show records around this one" in local mode.

**Never:**
- changing `RunPty.transcript`, `TRANSCRIPT_LIMIT` or `outputOf` (8.18's `log_errors` reads them);
- changing the Cloud `LogsPanel`, its reading, history, export or strip;
- changing how a run starts, stops or restarts;
- opening the tab when a run starts.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected |
|---|---|---|
| LIVE | A run writing logfmt, JSON and plain lines; tab open | Rows in order, plain lines raw; new lines appended live |
| LATE_OPEN | 30 lines written, then Show log | The 30 rows are there |
| CHUNKS | A line split across two chunks; a partial line at exit | One row each |
| FILTER | Level chip off, a search | Only matching rows; per-level counts |
| CAP | 10,050 lines | 10,000 rows, footer "50 oldest dropped" |
| STOPPED | Run stopped | Rows kept |
| RERUN | Run again (not a rebind) | Rows start over; a rebind keeps appending |
| NOT_RUN | Show log on a file never run | The not-run state with Run; Run starts it |
| MASK | A secret value and the home path in a line | Masked in the row, the search and the copy |
| TWO_TABS | A local tab and a Cloud tab open | Both work; the Cloud tab unchanged |
| MENU | The run status bar menu while running | Stop, Show pipeline metrics, Show log |

</frozen-after-approval>

## Code Map

- **`src/adapters/vscode/run.ts`:**
  - `onOutput` (:579-580) writes the raw chunk to the pty. Add an `onDidOutput({uri, chunk})` emitter beside it.
  - The `$` line (:570), the rebind notice (:630) and `exitLine` (:618) go straight to the pty, so they are not rows.
  - Starts and stops: `onDidChangeRun` (:307, `fireChange` :465). A rebind is `rebind: true` (story 62).
  - `phaseOf` (:396) is `undefined` before a file's first run.
  - The menu: `menu()` :357-384, with `[stop, SHOW_METRICS_ACTION]` at :362. Add `SHOW_LOG_ACTION` and `RunOptions.showLog`, like `showMetrics` (:197, wired at `extension.ts:323`). Update the tooltip (:733) and the `runMenu` title in `package.json` (:196).
- **Parser:** `src/core/runLogErrors.ts` has `stripAnsi` (:33), `timeOf`, `str`, `withError` and `runLogErrorOf` (:54), plus `parseLogfmt` (`core/licenseLog.ts:23`). Add `runLogLineOf(raw)` for any level, raw otherwise, and keep `runLogErrorOf`'s behavior (8.18's tests unchanged).
- **New `src/adapters/vscode/runLogsPanel.ts`:**
  - A store per file (raw lines, a line splitter, the cap), created in `extension.ts` right after `run`.
  - Panels from `createWebviewPanel` keyed by URI (precedent `graphPanel/panels.ts:851`), loading `webviewHtml(webview, extUri, 'logs', title, { mode: 'local' })` (`graphPanel/html.ts:33`).
  - Shape a `LogRow` locally (`id = run:lineNo`, `instance` = component path, `raw: true` for unparsed lines). Do not use `toLogRow`, which is Cloud/JSON-shaped.
  - Reuse `compileFilter`, `matches` and `Counter` (`adapters/logs/filter.ts:28,37,143`).
  - Post `show` (with `cap` 10,000) and `append`. Handle `ready`, `filterChanged`, `copyRequested` and a new `runRequested`.
  - Mask with `activeSecretValues()?.mask` and the home-folder mask (as `maskHome`, `assistantView.ts:623`).
- **Protocol** `src/shared/logsProtocol.ts`, additive only: a `{kind:'notRun', file}` panel state with its texts in `panelStateTexts` (:624), `runRequested` in `parseLogsWebviewMessage` (:1010), and the footer's dropped text.
- **Webview** `webview/src/logs/LogsView.tsx`: read `mode` from the root's data. In local mode:
  - hide Live, the range menu, Export (:600-610), Load older (:619), the strip and "Show records around this one" (:392);
  - rename the Instance column to "Component" (:640);
  - give the footer the dropped count (:84) and the empty texts;
  - `stateActions` (:234) offers Run.
- **Commands:** `package.json` gets "Show log" (`redpandaConnect.showRunLog`, like `showPipelineMetrics` :185) with a `commandPalette` `when` on `redpandaConnect.activeEditorDetected`. Wire it in `extension.ts` near `run` (:320) and `logsPanel` (:475), and expose it on the test API (:141-148, :626). With no active file, offer a pick of the files that ran (as `MetricsPanel.show` :648).
- **Tests to change, for the new menu entry:** `98-metrics.ts:620` and `run.test.ts:637` expect exactly two menu entries.
- **Tests:**
  - the parser's units beside `runLogErrors.test.ts`;
  - the store and panel units (style of `metricsPanel.test.ts`);
  - `LogsView.test.tsx` local mode;
  - a new integration suite modelled on `98-metrics.ts`, with `writeFakeBinary` and `connectScript` writing more than 64 KiB of logfmt, JSON and plain lines, a rerun, the menu and the not-run Run;
  - `97-logs.ts` unchanged, as AC6's regression check.
- **Docs:** `EXPERIENCE.md` gets a short "Local run log" part under Pipeline Logs (:210-231). README and CHANGELOG.

## Tasks & Acceptance

**Execution:**
- [x] `runLogErrors.ts` + unit tests: `runLogLineOf`.
- [x] `run.ts`: the output emitter, Show log in the menu, the tooltip.
- [x] `runLogsPanel.ts` + unit tests: the store, the panels, masking, filtering, the not-run state and Run.
- [x] `logsProtocol.ts`, `LogsView.tsx` + tests: local mode.
- [x] `package.json`, `extension.ts`: the command, the wiring, the test API.
- [x] Integration suite: every Matrix row. Update the two menu tests.
- [x] `EXPERIENCE.md`, `README.md`, `CHANGELOG.md`.

**Acceptance Criteria:**
- Given any Matrix scenario, when it runs in the integration suite, then the tab shows what the row expects, and the run terminal's output and transcript are byte-identical to a run with no tab.
- Given the Cloud logs suite (`97-logs.ts`), when it runs, then it passes unchanged.

## Implementation Notes

- Orchestrator, under the user's delegation (2026-12-18): the plan is kept in full at about 2,000 tokens (one goal; the length is the Code Map), and approved with "Approve and continue".
- Dev (2026-12-18), choices the plan left open:
  - The protocol's `append` got an optional `keep` (how many of the newest rows stay): with a filter on, the store's dropped lines are not always the webview's oldest rows, so the host says how many matching lines it still holds. Additive; the Cloud panel never sends it.
  - The tab is titled "Log: <file>" (as the graph's "Graph: <file>"); a row's ▸ shows the line as written with **Copy line** (the Cloud tab keeps Copy JSON).
  - New lines are posted batched (100 ms); a `show` (ready, filter, new run, a secrets change) shapes and masks every kept line again.
  - The integration suite is `98a-run-log.ts`. Its fake puts the original PATH back inside its `run` body: on a machine with `rpk` in `/usr/bin`, the narrowed PATH loses `cat`, `rm` and `sleep`. A rebind is covered by the unit tests only.

## Plan Change Log

## Review Triage Log

Pass 1 (Quick lens): high 0, medium 3, low 6 (2 patched, 4 rejected), false 0. The patches were sent to the implementer through re-engagement.
- **medium: stdout and stderr share one partial-line buffer** (`RunOutput` carries no stream; `RunLogStore` has one `partial`). A stdout half line plus a stderr chunk become one malformed row. `run.test.ts` locks the merge in. Patch: the emitter carries the stream, and the store keeps a partial per stream.
- **medium: removing a secret unmasks it in open tabs.** `onMaskChanged` re-posts with only the secrets active now, against MASK. Patch: the panels mask with every secret value active at any time this window (a set that only grows), and the home folder.
- **medium: Show log is hidden from the palette exactly when its pick is needed.** `when: redpandaConnect.activeEditorDetected` means that with no detected editor, a stopped run's log cannot be opened at all, against the frozen Decision "a stopped run's log opens through the command". The README and EXPERIENCE promise the pick. Patch: no palette `when`, as `showPipelineMetrics`; the Code Map's `when` was wrong.
- **low: the local footer's "lines kept" counts only the matching rows under a filter** (`state.rows.length`). Patch: use the kept total (`counts.total`).
- **low: Cloud's "No records between …" gap rows show in local mode** (`gapsIn`, not gated), with Cloud wording and out-of-order times. Patch: no gap rows in local mode.
- **low, rejected: the rebind half of RERUN is not in the integration suite.** A real port rebind is hard to trigger there; the unit test pins `rebind` (no reset), and story 62's own suite covers the rebind.
- **low, rejected: the byte-identical transcript check is made in two tests only.** Those compare against exactly what the binary wrote (the stronger check). The others add no output path.
- **low, rejected: TWO_TABS does not read a real Cloud log.** `97-logs.ts` runs unchanged as AC 2's check.
- **low, rejected: output during a synchronous spawn would be reset.** `child_process` output is always asynchronous, so the state is not reachable.

## Verification

**Commands:**
- `npm run compile`, `npm run lint` and `npm run test:webview` -- expected: clean, pass.
- `npm run compile-tests`, then `env -u WAYLAND_DISPLAY -u DISPLAY -u XDG_SESSION_TYPE ELECTRON_OZONE_PLATFORM_HINT=x11 xvfb-run -a npx vscode-test --label stable --grep "run log|logs|metrics|run"` -- expected: pass. One integration run at a time; never `--label floor`. The orchestrator runs the full stable suite twice and multiroot once.

## Orchestrator verification (2026-12-18)

- `npm run compile` and lint: clean. `npm run test:webview`: 551 passing.
- Full stable suite twice: 2428 passing, 1 pending, 0 failing each (17 min each). The three `99c-assistant` failures of the implementer's narrowed grep did not occur in the full runs (a grep artifact). `--label multiroot`: 19 passing. No floor run. The test user settings were clean afterwards.
- `vsce package` and `check:vsix`: clean; recompiled afterwards.
- **Manual-check fix (2026-12-18):** the Component column showed the config file for Redpanda Connect's "Running main config from specified file" line (`path=<file>`). `runLogLineOf` now takes `path` as the component only when it is a component path (`root…`), else `label`, as 8.18's Cloud reader does. A config file's `path` stays a field. A unit test pins it, and the parser and log tests pass (42).
- Re-run after the manual-check fix (2026-12-18): full stable 2429 passing, 1 pending, 0 failing; multiroot 19 passing; the test user settings clean.
