---
title: 'A Run Log view in the bottom panel, beside Pipeline Logs'
type: 'feature'
ticket: '80'
created: '2026-12-23'
status: 'built'
baseline_revision: 'b7673fe0248b2db31de4cb35da0318171d440cf6'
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

**Problem:** A local run's log opens only as an editor tab (story 75). A Cloud pipeline's log opens in the bottom panel's Pipeline Logs view.

**Approach:** A **Run Log** `WebviewView` joins Pipeline Logs in its panel container. It shows the active pipeline file's local run log with everything the editor tab has, follows the active pipeline file, and has **Open in editor**. Story 75's per-tab state (`RunLogTab`) gets a pluggable host, so one view state and the editor tabs share the store, each with its own filter, search and narrowing. **Show pipeline logs** for a local run always opens the view:
- the run status bar menu, with story 79's newest-error mark;
- story 78's resolver (the palette and the graph).

## Decisions

- **The user, 2026-12-22:**
  - the view always opens, with no remembered choice;
  - **Open in editor** opens the editor tab;
  - built after story 82, before story 83.
- **The orchestrator's recommendations (the user delegated story 80's choices, 2026-12-22):**
  - one tab-state class with a pluggable host, not a second panel class;
  - Run Log goes in the `redpandaConnectLogs` panel container beside Pipeline Logs, so both can be open together (AC 4);
  - **follow:**
    - a detected pipeline file in a text editor switches the view;
    - another text editor keeps the last file, with the note "Showing the last pipeline file: <name>";
    - no text editor (a webview, a Log: tab) changes nothing;
  - on a file switch, the narrowing and the mark reset, and the level chips and the search stay;
  - an explicit open of a non-active file (the graph's) shows that file until the next pipeline editor change.

## Boundaries & Constraints

**Always:**
- **The view:**
  - it has the editor tab's rows, chips, search, strip, around, export and not-run state with Run (stories 75 and 79), in local mode;
  - its own filter, search and narrowing; lines come from the same store;
  - **Open in editor**;
  - the follow note when it applies;
  - `view.description` is the file name.
- **Opening it** focuses the view (`<id>.focus`) on the file, around the newest error when asked (the run menu). It works when the view is hidden or not yet resolved: the state lives on the tab and is posted on `ready`.
- **The editor tabs keep** story 75's and 79's behavior. The hidden `redpandaConnect.showRunLog` still opens the editor tab.
- **Closing:**
  - closing the view keeps its state;
  - closing an editor tab never touches the view;
  - `dispose` clears both.

**Never:**
- changing the Cloud Pipeline Logs view or Pipeline Metrics;
- changing the local buffer, the terminal or its transcript;
- a remembered choice of the view or the tab.

## I/O & Edge-Case Matrix

| Scenario | State | Expected |
|---|---|---|
| MENU | A running file, run menu → Show pipeline logs | The Run Log view focuses on it, around the newest error if any |
| PALETTE | Show pipeline logs on a file that ran (story 78) | The view, not the editor tab |
| GRAPH | Open Pipeline Logs in a graph | The view, on the graph's file |
| FOLLOW | Make another detected pipeline file active | The view switches; the narrowing and mark reset; the chips and search stay |
| NOT_PIPELINE | Make a `.md` file active | The view keeps the last file, with "Showing the last pipeline file: <name>" |
| WEBVIEW_FOCUS | Focus a Log: tab or another webview | No change |
| NOT_RUN | The followed file has not run | The not-run state with Run |
| OWN_FILTER | The view and the editor tab for one file, a chip off in one | Each keeps its own; both get new lines |
| OPEN_IN_EDITOR | Click Open in editor | The editor tab for that file opens |
| HIDDEN | Open with an error while the view is hidden or not yet resolved | The view, once shown, is around the error, marked |
| BESIDE | Run Log and Pipeline Logs | Both open together; Pipeline Logs unchanged |
| CLOSE | Close the view, then reopen | Its state is kept |

</frozen-after-approval>

## Code Map

- **`src/adapters/vscode/runLogsPanel.ts`:**
  - `RunLogTab` (:302-327) gets `host?: {webview; reveal?()}` and a mutable `uri`. `post()` (:576) sends only with a host and `ready`.
  - A `viewTab` beside `tabs`, with `tabsFor(key)` used at the mask change (:357), `runChanged` (:383), `storeChanged` (:401, the dropped-line bookkeeping per tab) and the `flush` guard (:449).
  - `receive` (:669) splits into `receiveTab(tab, raw)`. `lineOf` (:738) and `exportShown` (:773) take the tab.
  - `RunLogPanels` becomes a `WebviewViewProvider`, with `resolveWebviewView` following `logsPanel.ts:615-692` and `metricsPanel.ts:310-347` (options, `webviewHtml(…, 'logs', 'Run Log', {mode: 'local', host: 'view'})`, visibility sets `ready`, dispose detaches the host).
  - New `showInView(uri, {atError})`. Follow on `onDidChangeActiveTextEditor` plus an injected `onDidChangeDetection` (precedent `environmentView.ts:351-358`).
  - `dispose` (:870) clears `viewTab.timer`.
- **Protocol** (`src/shared/logsProtocol.ts`): `openInEditorRequested` in the union (:948-950) and the parse (:1089-1091), and `LogsViewState.followNote?: string | null` (:857).
- **Webview:** `webview/src/logs/main.tsx:13` reads `data-host === 'view'` into an `inView` prop. `LogsView.tsx` (:475) shows **Open in editor** in local mode when `inView`, and the follow note in the header.
- **Entries:** `extension.ts:332` (`showLog` → `runLog.showInView(uri, {atError: true})`) and `extension.ts:534` (`showLocal` → `runLog.showInView(uri)`). The graph follows through story 78's resolver. Test API (`extension.ts:154`): view seams (`viewFile`, `viewPosted`, `viewRows`, `viewStateOfView`, `receiveView`, `viewVisible`).
- **`package.json`:** add `{type: 'webview', id: 'redpandaConnect.runLogView', name: 'Run Log', contextualTitle: 'Run Log'}` to `views.redpandaConnectLogs` (not `redpandaConnect.runLog`, the editor panel's viewType).
- **Tests whose expected values change, on purpose** (the entries now open the view):
  - `src/test/integration/suites/98a-run-log.ts`:
    - TWO_TABS/MENU (:242, :255-264);
    - story 78 BOTH (:294, :307; and CANCEL :315/:326 also assert the view's file is unchanged);
    - NEITHER (:335, :343);
    - GRAPH (:349, :361-363);
    - story 79 ERROR_LINK (:511, :517-519, :530-533; the `SHOW_RUN_LOG_COMMAND` tail :535-537 stays on the tab);
    - EXITED (:545, :557 onwards).
  - `97-logs.ts:332` pins the Logs container's views to `[Pipeline Logs]`; it becomes `[Pipeline Logs, Run Log]`.
- **Unchanged:** `pipelineLogs.test.ts`, `runLogsPanel.test.ts` (it drives `show()`, the editor tab), `run.test.ts`, `98-metrics.ts`, `92-design-links.ts`, `99e-assistant-test.ts`.
- **New tests:**
  - units: follow, NOT_PIPELINE, WEBVIEW_FOCUS, OWN_FILTER, HIDDEN (atError before resolve), OPEN_IN_EDITOR, CLOSE;
  - integration: the package.json view, focus, BESIDE.
- **Docs:** `EXPERIENCE.md` Pipeline Logs (:214-215), the local run log (:239 and the state table :248-251, plus a "Not a pipeline file" row), Pipeline Metrics (:255); `README.md`; `CHANGELOG.md`.

## Tasks & Acceptance

**Execution:**
- [x] `runLogsPanel.ts` + units: the host refactor, `viewTab`, the provider, follow, `showInView`, Open in editor.
- [x] `logsProtocol.ts`, `main.tsx`, `LogsView.tsx` + webview tests.
- [x] `extension.ts`, `package.json`: the entries and the view.
- [x] `98a-run-log.ts`, `97-logs.ts`: update the listed tests; add the integration rows.
- [x] Docs.

**Acceptance Criteria:**
- Given any Matrix scenario, when it runs in the tests, then the view (or tab) shows what the row expects, and only the listed tests' expected values change.
- Given the Cloud logs and metrics suites, when they run, then they pass with only `97-logs.ts:332`'s view list changed.

## Implementation Notes

- Orchestrator, under the user's delegation (2026-12-22): the plan is kept whole at about 1,800 tokens (one feature; the length is the Code Map and the changed tests), and approved with "Approve and continue".

## Plan Change Log

## Review Triage Log

Quick lens (2026-12-23):
- patch: a first open with no active pipeline file showed the Cloud "No pipeline" title; it now shows a local empty Run Log.
- patch: the view's state was rebuilt on each editor switch while the view was never opened; it now only records the file until the view resolves, and a followed file that never ran gets no store.
- patch: the follow note named the active file when that file stopped being detected; the note now appears only when the active file differs from the shown one.
- accepted: Open in editor opens the editor tab with its own state, not the view's narrowing or mark (the Decision); EXPERIENCE.md says so.

## Verification

**Commands:**
- `npm run compile`, `npm run lint` and `npm run test:webview` -- expected: clean, pass.
- `npm run compile-tests`, then the full `env -u WAYLAND_DISPLAY -u DISPLAY -u XDG_SESSION_TYPE ELECTRON_OZONE_PLATFORM_HINT=x11 xvfb-run -a npx vscode-test --label stable` (a `--grep` that drops `00-activation` breaks later suites) -- expected: pass. One integration run at a time; never `--label floor`. The orchestrator runs the full stable suite twice and multiroot once.

**Results (2026-12-23, after the review patches):** compile, lint, compile-tests clean; test:webview 561 passed; full stable twice: 2494 passing, 1 pending, 0 failing each; multiroot 19 passing; the test settings file unchanged; `vsce package` (72 files, 1.75 MB) and `check:vsix` clean.
