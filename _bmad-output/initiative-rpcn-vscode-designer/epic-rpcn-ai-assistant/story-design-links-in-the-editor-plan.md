---
title: 'Design links in the editor'
type: 'feature'
ticket: '15'
created: '2026-12-02'
status: 'built'
baseline_revision: 'dc27491685767f028d47e2478402f4f4559eb98e'
route: 'full'
route_source: 'auto'
review: 'thorough'
review_source: 'pinned'
lenses_ran: ['quick']
review_loop_iteration: 0
context:
  - '{project-root}/../rpcn-skills/docs/integrations/vscode-links-visualization.md'
  - '{project-root}/../rpcn-skills/tools/shared/rpcn_check/SCHEMA.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** A pipeline YAML gives no sign of its design note, test report or change proposal, or of whether it is still in line with its design. The user has to find and open the hand-off files by name.

**Approach:**
- For each detected pipeline, the extension runs the active skills copy's `rpcn_check.py links` and drives everything from its `data`.
- It shows line-1 CodeLenses, hovers, Problems diagnostics, reverse lenses on the hand-off files, and an "In line with the design" summary, as rpcn-skills' integration doc specifies (pinned to `3b66fdb`; frontmatter `context`).
- It never parses or writes a hand-off file itself.

## Boundaries & Constraints

**Always:**
- **The command:** `uv run <script> links <pipeline>`, from the pipeline's workspace folder (or the pipeline's folder, if it is outside a workspace), using 8.4's `runRpcnCheck` with an `AbortSignal` and a 15 s timeout.
  - **Environment:** minimal: `PATH`, `HOME`, `LANG`, `NO_COLOR=1`, and the agent's `UV_CACHE_DIR`.
  - **Exit 0:** use `data`.
  - **Exit 2:** show nothing for that file.
  - **Anything else, a non-JSON stdout, no uv, or no script:** show nothing; one masked line in the Redpanda Connect output channel, once per cause per session.
- **The script:** see Decisions. All three bundled skills carry the same `rpcn_check.py`; the first present is used, in the order `rpcn-author`, `rpcn-design`, `rpcn-test`.
- **Which files:** only YAML the `DetectionRegistry` says is a Redpanda Connect pipeline (`isDetected`), not `_benthos_test`, `.resources.*` or untitled documents.
- **A pure mapping** (`src/core/designLinks.ts`, no `vscode` import) turns `data` into lens labels, hover lines, diagnostics and the in-line verdict, exactly per the doc's tables:
  - **The lens:** `Design: <state>[ · N open deviation(s)]`, `Test: <verdict> · current|changed since tested`, `Change: proposal ready|stale`.
  - **Labels:** missing gives no lens, then `ready` (see Decisions), `not ready` and `malformed`.
  - **The hovers:**
    - Design: the open Deviations rows, as `section: what (why, date)`.
    - Test: the Design check rows (`section: result — finding`), plus "The pipeline changed since it was tested" when not current.
    - Change: "The proposal is stale: the pipeline changed since it was written" when not current.
    - `not_ready`: its reasons. `malformed`: its message and line.
  - **The summary lens:** "In line with the design[ · N open deviations]", only when the design is ready, and the report is ready, current and `pass`, with no `mismatch` row.
- **Lenses and hovers:**
  - **YAML:** a CodeLens provider on line 1. Each lens opens its file; a `malformed` file opens at `error.line`. A hover provider on line 1 gives the hovers.
  - **Reverse lenses:** a CodeLens provider for `*.design.md`, `*.test-report.md` and `*.change.md` opens `data.pipeline`. Its pipeline is the sibling `<name>.yaml`/`.yml`, by the naming rule; with no sibling there is no lens.
- **Diagnostics:** an own collection, `redpanda-connect-links`, kept out of the graph's node status.
  - **A Warning** at line 1 per `mismatch` row: `Design check: <section>: <finding>`.
  - **An Information** at line 1 when the report exists and is not current: "The pipeline changed since it was tested."
  - **Cleared** when the file closes or the data says otherwise.
- **Refresh:**
  - **When:** on opening a detected pipeline, and on create, change, rename or delete of the pipeline or its three siblings (a watcher on `**/*.{yaml,yml,design.md,test-report.md,change.md}`, mapped to the pipeline by name), and on a change of the active skills copy (`AssistantSkills.onDidChange` and the skills settings).
  - **How:** debounced by 300 ms per pipeline. A newer run aborts the older one. The last `data` per pipeline is cached, so lenses do not flicker.
  - **Which files:** only open documents (visible or recently opened), never the whole workspace.
- **The setting** `redpandaConnect.designLinks.enabled` (default `true`) turns everything off: no runs, no lenses, no diagnostics.
- **Masking:** home folder paths are masked in log lines.

**Never:**
- parsing or writing a hand-off file (including the existing `designNote.ts`/`testReport.ts` parsers, which stay with the assistant until 8.11);
- annotating the user's YAML;
- running on unopened files;
- an error popup.

## I/O & Edge-Case Matrix

| Scenario | `links` data / process | Expected | Error handling |
|---|---|---|---|
| IN_LINE | Design ready with 1 open deviation, report ready, current and pass, check 2 ok, 1 deviation-recorded | 3 lenses plus "In line with the design · 1 open deviation"; no diagnostics | — |
| STALE | Report `pipeline_current: false` | Test lens "changed since tested"; an Information diagnostic; no in-line lens | — |
| MISMATCH | One `mismatch` row | A Warning with section and finding; no in-line lens | — |
| NOT_READY | Note `not_ready` with reasons | Lens "not ready"; the hover lists the reasons | — |
| MALFORMED | Report `malformed`, line 7 | Lens "malformed"; clicking opens the report at line 7 | — |
| PROPOSAL | Change `ready`, current | Lens "Change: proposal ready" | — |
| ALL_MISSING | All three missing | No lenses, no diagnostics | — |
| EXIT_2 | The script exits 2 | Nothing shown; no log line | — |
| NON_JSON | stdout not JSON | Nothing shown; one log line | — |
| NO_UV | uv not on PATH | Nothing shown; one log line, once | — |
| REFRESH | The pipeline is edited and saved after the report | The Test lens turns "changed since tested" without a reload | — |
| REVERSE | Open `x.design.md` beside `x.yaml` | A lens "Pipeline: x.yaml" opens it | — |
| CANCEL | Two changes within 300 ms, then a third during a run | One run per burst; the older run is aborted | — |
| OFF | `designLinks.enabled: false` | No runs, no lenses | — |
| NOT_PIPELINE | A non-pipeline YAML | No run | — |
| OVERRIDE | `designLinks.scriptPath` points at another `rpcn_check.py` | That script runs | A missing file: one log line, nothing shown |

## Decisions (the user, 2026-12-02)

- **The script:** the assistant's active skills copy (8.10's bundled, latest or path), so links follow Try the latest skills and Use the bundled skills. A new setting, `redpandaConnect.designLinks.scriptPath` (empty by default; absolute or `~/`), overrides it with any other `rpcn_check.py`, such as a workspace's `.claude/skills` copy.
- **The ready label:** "Design: ready" on the lens. Its hover adds "Ready by its header; open decisions are the skills' call." Notes are not parsed.
- **Missing files:** no lens and no action lens for now. 8.13 may add "Describe this pipeline" with its command.

</frozen-after-approval>

## Code Map

- **New `src/core/designLinks.ts`** (pure): the `links` data types (SCHEMA.md `## links`), `lensesOf`, `hoverOf`, `diagnosticsOf` and `inLineOf`. Tests in `src/test/core/designLinks.test.ts`, with the doc's 7 fixtures.
- **New `src/adapters/vscode/designLinks.ts`:**
  - **The service:** per-pipeline debounce, `AbortController` and cache. It follows `bloblangDiagnostics.ts` l.29 and l.247 (300 ms) and `unsetVariables.ts` l.169 (the `debounceMs` seam).
  - **The providers:** the YAML lens and hover providers, the markdown reverse-lens provider, the `redpanda-connect-links` collection (with the `createDiagnosticCollection` seam, as in `diagnostics.ts` l.47), and the watcher.
- **Reuse:**
  - `runRpcnCheck` and `rpcnCheckScript` (`src/adapters/assistant/rpcnTools.ts` l.212, l.188), with a `run` seam as `RpcnToolContext` (l.273);
  - `findOnPath` (`src/adapters/redpandaConnect/process.ts` l.38);
  - `DetectionRegistry.isDetected`/`onDidChangeDetection` (`src/adapters/vscode/detection.ts`);
  - the active copy through `() => assistantView.skills()` (`assistantView.ts` l.703), refreshed on `AssistantSkills.onDidChange` (`assistantSkills.ts` l.111);
  - `maskHome` (`assistantView.ts` l.497);
  - the lens pattern of `BloblangLensProvider` (`src/adapters/vscode/bloblangLens.ts` l.33, l.49, l.109).
- **`src/extension.ts`:** register near the Bloblang lens (l.397-401) and the hover providers (l.221, l.430); the `ExtensionApi` test seam (`designLinks`: the last data, the run count, an update event), like `bloblangLens` (l.96).
- **`package.json`:** the setting.
- **Tests:**
  - **Unit:** the mapping.
  - **The service:** with a fake `run` (exit 0, exit 2, non-JSON, a spawn error) and a fake uv via `writeFakeBinary` (`src/test/helpers/fakeBinary.ts` l.6, l.11).
  - **A new integration suite** `src/test/integration/suites/92-design-links.ts`, using `vscode.executeCodeLensProvider`, `executeHoverProvider` and `languages.getDiagnostics`, with the real bundled `rpcn_check.py links` on a fixture folder (a note, a report, a proposal) for IN_LINE, REFRESH and REVERSE.

## Tasks & Acceptance

**Execution:**
- [ ] `src/core/designLinks.ts` (+ test) -- the mapping.
- [ ] `src/adapters/vscode/designLinks.ts` (+ tests) -- the service and the providers.
- [ ] `src/extension.ts`, `package.json` -- the wiring, the setting, the seam.
- [ ] `src/test/integration/suites/92-design-links.ts` -- every Matrix row, end to end where it needs VS Code.
- [ ] `README.md`, `CHANGELOG.md`.

**Acceptance Criteria:**
- Given a pipeline with a ready note (1 open deviation) and a ready, current, passing report whose Design check is "2 ok, 1 deviation-recorded, 0 mismatch", when it opens, then it shows the three lenses (two, with no proposal) and "In line with the design · 1 open deviation".
- Given the full stable suite, when it runs, then every earlier test passes.

## Implementation Notes

- Manual check: gutter mark. 8.15's manual check: the line-1 hover was mixed with the field docs, and the lenses alone were easy to miss. A gutter mark on line 1 (`markOf`: green in line; yellow stale, not ready, a note with no report, open deviations short of in line, a failed report, a stale proposal; red a mismatch or a malformed file; none with no hand-off file, no data or the feature off) replaces the line-1 hover provider; the decoration's `hoverMessage` carries `hoverOf`'s lines. VS Code gives an extension's decoration no gutter-only hover, so the hover is on the empty range at the start of line 1. `ExtensionApi.designLinks.markFor` is the test seam.
- Manual check: status bar item. The decoration's hover on the empty start of line 1 rendered in the dev host as a box of white bars over lines 2–6, and was hard to reach. The decoration is now icon-only, and a status bar item (left, priority 49, beside Run's) shows `$(link) Design: <in line|stale|not ready|not tested|test failed|not in line|mismatch|malformed>` (`statusOf`) while the active editor is a detected pipeline with a mark; its tooltip lists `hoverOf`'s lines; a click picks a hand-off file there (`pickItemsOf`) and opens it through `redpandaConnect.designLinks.open`. The cause of the bars was not confirmed. The suspects are the old hover's `MarkdownString.appendText`, which turns every space into `&nbsp;` and escapes each syntax character, attached to an empty range. The tooltip now escapes syntax characters with a backslash only, with theme icons and HTML off; a unit test pins its Markdown. Seams: `ExtensionApi.designLinks.statusFor()` and `pickItems()`.

## Plan Change Log

## Review Triage Log

**Pass 1 (Quick lens):** 5 findings. By verdict: medium 1, low 4. By route: 4 patch, 1 rejected.

| # | Finding | Verdict | Route | Evidence / action |
|---|---|---|---|---|
| 1 | An open hand-off file runs `links` on its sibling YAML, which is not open and not checked by `DetectionRegistry` | medium | patch | `wanted()` and `handoffPipelineOf()` schedule the sibling, against the plan's "only `isDetected`" and "never on unopened files". Patch: build the reverse lens from the naming rule alone (the sibling exists, and is a pipeline file name), with no run; drop the REVERSE run assertion. |
| 2 | `linksDataOf` never checks the envelope's `schema` | low | patch | The doc says the `schema` field signals a contract change. Patch: `schema !== 1` is treated as unexpected (nothing shown, one log line); add a unit row. |
| 3 | The NO_UV integration test can pass on an earlier suite's log line | low | patch | `logOnce` is per session. Patch: assert that the run count stays flat after the PATH change and that the lenses are empty. |
| 4 | The acceptance case "two lenses plus the summary when there is no proposal" has no test | low | patch | Patch: a core test, and a suite-92 case with the proposal removed. |
| 5 | NOT_READY, PROPOSAL, ALL_MISSING and CANCEL are unit-only, not in suite 92 | low | rejected | The task says "end to end where it needs VS Code". These rows are mapping and service logic, covered by the core and service tests; suite 92 covers the provider path (IN_LINE, MALFORMED, REVERSE, REFRESH). |

## Verification

**Commands:**
- `npm run compile && npm run test:webview` -- expected: pass.
- `npm run compile-tests`, then `env -u WAYLAND_DISPLAY -u DISPLAY -u XDG_SESSION_TYPE ELECTRON_OZONE_PLATFORM_HINT=x11 timeout -k 15 900 xvfb-run -a npx vscode-test --label stable --grep "design links"` -- expected: pass.
- The full stable suite twice, then `--label multiroot` -- expected: all pass. Run one at a time; never `--label floor`.

**Manual checks:**
- In the dev host, on a pipeline built and tested in 8.7 and 8.9:
  - the lenses, hovers and in-line tick;
  - edit the pipeline, and the report turns "changed since tested";
  - the reverse lens on its note.

### Orchestrator verification (final, 2026-12-02)

- `npm run compile` passed; `npm run test:webview` 517/517; `npm run compile-tests` passed.
- The full stable suite twice: both runs clean, 2133 passing and 1 pending each (15–16 min). `--label multiroot`: 15 passing. No floor run.
- `vsce package` and `check-vsix`: 71 files, 1.7 MB, no Anthropic package, and the three gutter-mark SVGs are packaged.

## Manual Check

- 2026-12-02, the user, VS Code 1.143.1 dev host, on `links-demo/` (a copy of `test/fixtures/design-links`), tested with no issues:
  - the line-1 lenses, opening their files;
  - the reverse lenses;
  - the stale turn after an edit and save, with no reload.
- **Changes the user asked for during the check:**
  - a **gutter icon** on line 1 (green, yellow or red, by `markOf`);
  - a **status bar item** (`$(link) Design: …`) carrying the detail as its tooltip and a quick pick of the hand-off files.

  The line-1 links hover was removed: a hover on the gutter icon isn't possible in VS Code, and the start-of-line hover rendered badly.
- **Found during the check, not caused by 8.15:** the `input:`/`output:` key hover from Red Hat YAML shows rows of `||`. It is filed as backlog bug 66, with its diagnosis.
