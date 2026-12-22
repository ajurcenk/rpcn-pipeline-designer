---
title: "The local run's log gets the Cloud tab's export, strip, around-a-record and the error link"
type: 'feature'
ticket: '79'
created: '2026-12-21'
status: 'built'
baseline_revision: '55ea34e9f8b42426ea51680e396f649785e9b97f'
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

**Problem:** Story 75's local log tab has the Cloud tab's rows, chips and search, but not its export, its strip, "Show records around this one", or a way to open the log at an error.

**Approach:** Add the four to the local tab over its buffer, the last 10,000 lines. Export reuses the Cloud dialog and messages with a local line builder. The strip reuses the Cloud `SlotCounter` and `Strip`, and a bar narrows the tab to that time window. "Around" narrows it to the lines around a row, which is marked. A **Show the whole run** button returns. The run status bar menu's **Show pipeline logs** opens the tab at the run's newest ERROR, FATAL or PANIC line, marked; a stopped run gets that menu too. The Cloud tab is unchanged.

## Decisions

- **The user, 2026-12-21:**
  - the error link is the run status bar menu only, at the newest such line, with no notification;
  - a stopped run's status bar item opens a menu too: **Show terminal** and **Show pipeline logs** (at the newest error when there was one);
  - the strip uses the shared layout (`stripLayout`, at most 60 bars: per minute up to an hour, then 5, 15 or 30 minutes per bar);
  - a narrowed tab (a bar, or around a line) says what it shows and has a **Show the whole run** button. A filter change also returns to the whole run.

## Boundaries & Constraints

**Always:**
- **Export.**
  - The shown rows: the filter, the search and any narrowing are applied. They are masked as shown, oldest first.
  - The same dialog, the `.jsonl` format and the Open action as the Cloud tab.
  - Each line is `{time, level, message, path?, ...fields}` (raw rows `{time, message}`), built from the masked row, not by parsing the raw line.
  - The texts say "lines". The default file name masks the file stem.
- **Strip.**
  - Bars over the kept lines (oldest to newest, or to now while running), in the shared layout, with each bar's count and ERROR/WARN marks.
  - A line counts at its row time (its own time, else when it arrived). Dropped lines leave their bars.
  - A click narrows the tab to that bar's window, and new lines outside the window are not appended.
- **Around.**
  - "Show records around this one" on a row shows the 100 kept lines before and after it, whatever the filter, with the row marked and scrolled to.
- **Narrowed view.**
  - The header names it ("Lines of 10:01–10:02", "Around line <n>") with **Show the whole run**.
  - It survives a secrets re-post and is cleared by a filter change, a new run or the button.
  - The chips keep counting the whole buffer.
- **Error link.**
  - The store keeps the newest ERROR, FATAL or PANIC line of the current run (`runLogErrorOf`'s levels, not CRITICAL). It is cleared on a new run and gone when that line drops.
  - The run menu's Show pipeline logs opens the tab around it, marked. With no error, it opens the tab as today.
  - The palette's and the graph's Show pipeline logs (story 78) stay a plain open.
- **Stopped run's status bar item:** a menu with **Show terminal** and **Show pipeline logs**. Show terminal does what the click did before.

**Never:**
- changing the Cloud `LogsPanel` or its export, strip and around;
- the local buffer's cap or rows, or the terminal and its transcript;
- a notification for an error;
- story 78's resolver, other than passing nothing new.

## I/O & Edge-Case Matrix

| Scenario | State | Expected |
|---|---|---|
| EXPORT | A filter on, 3 of 40 lines shown, a secret in one | 3 lines in the `.jsonl`, masked, oldest first; "Exported 3 lines to …" with Open |
| EXPORT_RAW | Logfmt, JSON and plain lines shown | Each a JSON object; no parse error |
| EXPORT_FAIL | The write fails | "Could not export the lines: …" |
| STRIP | Lines over 3 minutes, one ERROR | 3 bars with counts, the ERROR bar marked |
| STRIP_LONG | Lines over 2 hours | At most 60 bars (the shared layout) |
| BAR | Click a bar | Only that window's rows; header "Lines of …" with Show the whole run; a new line outside is not appended |
| AROUND | "Show records around this one" on line 500, a filter on | Lines 400–600, line 500 marked; the filter cleared |
| BACK | Show the whole run / a filter change / a new run | The whole buffer again |
| ERROR_LINK | Running, errors on lines 12 and 30; run menu Show pipeline logs | The tab around line 30, marked |
| NO_ERROR | No error line | The tab as today |
| EXITED | A run ended after a PANIC; click its status bar item | A menu: Show terminal / Show pipeline logs; the latter opens around the PANIC line |
| CLOUD | The Cloud tab | Export, strip and around as before |

</frozen-after-approval>

## Code Map

- **Cloud, read only, for reuse:**
  - `src/adapters/vscode/logsPanel.ts`: `exportShown` :851, `chooseSlot` :774, `around` :818, `showSearched` :1540, `LogsExportUi` :169, `OPEN_EXPORT_ACTION` :166.
  - `src/adapters/logs/export.ts`: `exportText` :36, `exportLine` :21 (parses `row.json`, which is logfmt locally), `exportFileName`, `exportedMessage`, `EXPORT_FAILED_PREFIX`.
    - Add a pure `localExportLine(row)`.
    - Give the messages a noun, with "record" the default so Cloud's texts and `export.test.ts` are unchanged.
  - `src/adapters/logs/filter.ts:82` `SlotCounter`: add `remove(time, level, matched)`, additive.
  - `src/shared/logsProtocol.ts`:
    - the strip: `LogsViewState.strip` 795/848, `stripLayout`/`SLOT_SIZES_MS` 692-696, `slotLabel` 773, `slotChosen` 1062;
    - `aroundRequested` 900;
    - add a "show the whole run" message and a `window` (kind, label) on the local view state;
    - give the local strip and slot texts a noun ("lines").
- **Local panel** `src/adapters/vscode/runLogsPanel.ts`:
  - `RunLogStore.add()` :144 keeps `newestError` (from `runLogErrorOf`, `core/runLogErrors.ts:57`), reset in `start()`.
  - `count()` :401 feeds a `SlotCounter` per tab. `storeChanged` :334 removes the dropped lines.
  - `viewState` :451-461 sets `strip` and `window`. `postShow`/`flush` apply `tab.window`.
  - `receive` :556-597 handles `exportRequested`, `slotChosen`, `aroundRequested` and the new whole-run message. `copyRequested` :578-586 shows how to parse `run:n`.
  - `show(uri, {atError?})` :478 and `open` :516.
  - A `ui` seam for save and messages, as `LogsExportUi`.
  - Test seams: `receive` 556, `posted` 609, `rows` 614, `viewStateOf` 625.
- **Webview** `webview/src/logs/LogsView.tsx`:
  - Ungate around (:406 `local ? null`), Export (:634, keeping Live and range hidden in local mode) and the strip (:651, when non-null).
  - The header's window label and its **Show the whole run** button.
  - Local strip texts (316-320). The focus and mark logic (579-597, 682-689) already works in both modes.
- **Run** `src/adapters/vscode/run.ts`:
  - `menu()` :377-405 calls `options.showLog?.(target)`. Wire it at `extension.ts:331` to `runLog.show(uri, {atError: true})`.
  - The exited item (:767, today `REVEAL_RUN_COMMAND`, "Show terminal") becomes the menu (`RUN_MENU_COMMAND`) with **Show terminal** and **Show pipeline logs** for a session that is not running. `menu()` handles the non-running phases (:384-390).
- **Tests whose expected values change, on purpose:**
  - `webview/src/logs/LogsView.test.tsx:905-920`: local mode now shows `.rpcn-logs-export` and `.rpcn-logs-strip` when posted. `.rpcn-logs-live` stays null.
  - `LogsView.test.tsx:924-930`: `.rpcn-logs-around` now shows in local mode.
  - `src/test/adapters/vscode/runLogsPanel.test.ts`: the `viewStateOf` deep-equals that pin `strip: null` (FILTER :222, CAP :236, NOT_RUN :283) now carry the strip and `window`.
  - `src/test/adapters/vscode/run.test.ts:659`: after exit the item opens the menu, not `revealRun`.
- **Unchanged:** `export.test.ts`, the Cloud `97-logs.ts` export, strip and around tests, and `pipelineLogs.ts`.
- **New tests:**
  - units for `localExportLine`, `SlotCounter.remove`, the store's newest error, and the panel's export, strip, bar, around, back and atError;
  - webview tests for local Export, strip, around and the whole-run button;
  - integration tests in `98a-run-log.ts` for EXPORT (to a temp file), BAR, AROUND, ERROR_LINK and EXITED, modelled on `97-logs.ts` 2077/2115/2194 (export), 1720/1761/1937 (strip) and 1046/1323 (around).
- **Docs:** `EXPERIENCE.md` (:242 rewritten, :239 the newest-error behavior, the local wording of :215/:217/:220/:221), the header comments of `runLogsPanel.ts:20` and `LogsView.tsx`, `README.md` and `CHANGELOG.md`.

## Tasks & Acceptance

**Execution:**
- [x] `export.ts`, `filter.ts`, `logsProtocol.ts` + units: `localExportLine`, `SlotCounter.remove`, the nouns, the window and the whole-run message.
- [x] `runLogsPanel.ts` + units: the newest error, export, strip, bar, around, back, `show(uri, {atError})`.
- [x] `LogsView.tsx` + tests: ungate; the window header and button; local texts.
- [x] `run.ts`, `extension.ts` + `run.test.ts`: the exited menu; `atError` wiring.
- [x] `98a-run-log.ts`: the integration rows.
- [x] Docs.

**Acceptance Criteria:**
- Given any Matrix scenario, when it runs in the tests, then the tab or menu shows what the row expects, and the Cloud logs suite passes unchanged.
- Given a local run, when the user exports, then the file holds exactly the rows the tab shows, masked, and opens with Open.

## Implementation Notes

- The user approved the plan with "Approve and continue" (2026-12-21), kept as one story at about 2,200 tokens.

## Plan Change Log

## Review Triage Log

Pass 1 (Quick lens): high 0, medium 2, low 3, false 0. All were patched, sent to the implementer through re-engagement.
- **medium: opening the same error, or around the same row, again does not scroll to it.** `around()` and `show(uri, {atError})` set `tab.focusId` straight to the id. The webview scrolls only when `focusId` changes (`LogsView.tsx:586-603`), and resets only on a `null`. The Cloud panel clears the focus first (`logsPanel.ts:973`). Patch: the same reset, so a repeat scrolls.
- **medium: every line is fully parsed on arrival, with no tab open,** to find the newest error (`add()` → `isErrorLine` → `parsedOf`). That keeps 10,000 full parses in memory and costs CPU on a busy run. Patch: a cheap level check for the error index; the full parse stays lazy, as before.
- **low: "Around line n" goes stale when line n drops for the cap,** and nothing is marked. Patch: when the around line drops, the tab returns to the whole run.
- **low: `role="status"` wraps the Show the whole run button,** so screen readers announce it with every change. Patch: the role on the label only, as `.rpcn-logs-status`.
- **low: the export writes a label (or a config file's path) as `path`.** Patch: `path` only for a component path (`root…`), else `label`.

## Verification

**Commands:**
- `npm run compile`, `npm run lint` and `npm run test:webview` -- expected: clean, pass.
- `npm run compile-tests`, then `env -u WAYLAND_DISPLAY -u DISPLAY -u XDG_SESSION_TYPE ELECTRON_OZONE_PLATFORM_HINT=x11 xvfb-run -a npx vscode-test --label stable --grep "Local run log|RunLog|runLog|logs|RunController|export"` -- expected: pass. One integration run at a time; never `--label floor`. The orchestrator runs the full stable suite twice and multiroot once.

## Orchestrator verification (2026-12-21)

- `npm run compile`, lint and `compile-tests`: clean. `npm run test:webview`: 555 passing.
- Full stable suite twice: 2468 passing, 1 pending, 0 failing each (16–17 min). `--label multiroot`: 19 passing. No floor run. The test user settings were clean afterwards. The Cloud `97-logs.ts` and `export.test.ts` are unchanged and pass.
- `vsce package` and `check:vsix`: clean; recompiled afterwards.
