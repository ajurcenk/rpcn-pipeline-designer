---
title: 'A .blobl file gets the mapping field''s editing features'
type: 'feature'
ticket: '68'
created: '2026-12-04'
status: 'built'
baseline_revision: '5d5600aedb9f4087df43e4812202008fa1a26a24'
route: 'full'
route_source: 'auto'
review: 'thorough'
review_source: 'pinned'
lenses_ran: ['quick']
review_loop_iteration: 0
context:
  - '{project-root}/_bmad-output/backlog/story-a-blobl-file-gets-the-mapping-fields-editing-features-highlighting-completion-hover-live-errors-and-test-mapping.md'
  - '{project-root}/assets/rpcn-skills/skills/rpcn-author/references/blobl-files.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** A pipeline can keep a mapping in `<name>.<label>.blobl`, loaded with `from "<path>"`, but VS Code opens that file as plain text: the Bloblang grammar is only injected into YAML, and completion, hover, live errors and Test mapping work only inside a YAML `mapping` field.

**Approach:** Register a `bloblang` language for `.blobl` and treat the whole document as one mapping: the existing completion, hover and live parse run on it unchanged, and its Test mapping lens opens the test panel of the processor that loads it, with that processor's samples.

## Boundaries & Constraints

**Always:** Everything in YAML mapping fields behaves as today (regions, processors, the panel key, the samples file and its format, lint's de-duplication). A `.blobl`'s positions are its own line and column. Import paths resolve with the shared working-directory rule (`workingDirectoryFor`, bug 67), from the importing pipeline's working directory for Test mapping. The extension never writes a `.blobl`.

**Never:** No Bloblang language server, no new samples format, no edit of the importing YAML, no change to `.blobl` handling in the assistant's rules.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| OPEN | a `.blobl` opened, no YAML open | the extension activates; language Bloblang; highlighted | No error expected |
| COMPLETE | `this.`/`root.`/`$`/`@`/a function or method in a `.blobl` | the mapping field's items and hovers, names from the file above the cursor | no binary: as in YAML |
| LIVE_ERROR | a syntax error in a `.blobl` | underlined at its own line and column after ~300 ms; cleared when it parses | untitled or no binary: nothing |
| ONE_IMPORTER | one detected pipeline processor has `from "<path>"` resolving to the file | **Test mapping** opens that processor's panel and samples | the YAML is opened in the background if needed |
| MANY_IMPORTERS | two or more processors load it | a quick pick names pipeline and processor; the chosen panel opens | Escape opens nothing |
| NO_IMPORTER | none loads it | a standalone panel on the file, empty input, no samples | No error expected |
| BLOBL_EDIT | the `.blobl` is edited while its processor's panel is open, Run on change on | the panel reruns | only the latest result shows |

## Decisions (the user, 2026-12-04)

- **One plan** for all four features (about 1,900 tokens, kept).
- **Unsaved `.blobl` edits:** Test mapping inlines the open `.blobl` text in place of the processor's `from` line, so unsaved edits are tested; a run's error positions and Go to line point into the `.blobl`.
- **Standalone panel:** no samples saved; the input lives while the panel is open (as a `generate` panel).
- **Every `.blobl`** gets completion, hover and live errors, whether or not a pipeline loads it.
- **Every importer's panel follows an open `.blobl`** (the user, 2026-12-04, at review): a panel of a processor whose mapping is `from` an open `.blobl` tests its open text and reruns on its edits however the panel was opened, the YAML lens included.
- **Importers:** open and detected YAMLs, plus a workspace scan of `*.yaml`/`*.yml` when the lens is clicked.

</frozen-after-approval>

## Code Map

- `package.json` -- no `contributes.languages`; `grammars` `source.bloblang` (L911) has no `language`; `activationEvents` only `onLanguage:yaml` (L29); `redpandaConnect.testMapping` `when: editorLangId == yaml` (L486). Keep the YAML-only menus (L650, L657).
- `src/core/bloblang.ts` -- `regions(parsed, text)` (L117) feeds `bloblangContext` (L233), `bloblangHoverAt` (L296); `src/core/bloblangNames.ts` `knownNames` (L62-70). Offsets are 1:1 with the document; seam: accept a region list, a `.blobl` passing `[{start: 0, end: text.length}]`.
- `src/adapters/vscode/bloblang.ts` -- `BloblangProvider` gates on `isDetected` (L26, L87) and calls `parsedDocument`; registered in `src/extension.ts` L218-228 for `{language: 'yaml'}`.
- `src/adapters/vscode/bloblangDiagnostics.ts` -- `eligible` (L211), `update` (L251) fills `state.current` from `bloblangProcessors(parsed)`; `publish` (L386) uses `current.offsetAt` and records `LiveBloblangError` for lint (`diagnostics.ts` L157-164); the `MAX_SAFE_INTEGER` call (L417); `cacheScope` and `readsFiles` (bug 67). Seam: a `.blobl` document is one entry (path `''`, `source` its text, `offsetAt` plain line/char), skipping the YAML parse.
- `src/adapters/redpandaConnect/bloblangRunner.ts` `parseMapping` and `src/core/bloblangParse.ts` `rewriteImports` -- reuse as is.
- `src/adapters/bloblangPanel/panels.ts` -- panel key `uri.toString()` + processor path; `testMapping`/`show`/`open` (L1482-1560) need the YAML open and detected; `runTest` (L1668-1681) passes `processor.source` and `locate` into `testConfig` (`src/core/bloblangRun.ts` L39), which inlines it; `documentChanged` (L559) driven by the panel's own YAML (L1128). The `generate` kind already turns samples off (notes L85-92): reuse that for the standalone panel.
- `src/adapters/vscode/bloblangLens.ts` (L67-80) -- YAML only, registered `extension.ts` L409.
- `src/adapters/vscode/detection.ts` -- tracks `languageId === 'yaml'` only (L33, L150); leave it.
- New: an importer finder (no existing code): detected and workspace YAMLs (`findFiles` `**/*.{yaml,yml}`), `bloblangProcessors(parsed)` whose source is `^\s*from\s+"(.+)"\s*$`, resolved with `workingDirectoryFor(yamlUri)`.
- Tests: unit `src/test/core/bloblang.test.ts`, `bloblangNames.test.ts`, `src/test/adapters/vscode/bloblangDiagnostics.test.ts`, `src/test/adapters/bloblangPanel/panels.test.ts`; integration `30-bloblang.ts`, `90-bloblang-panel.ts`, `91-bloblang-diagnostics.ts`; fakes `bloblParseBody`, `mappingTestRunBody` (`src/test/helpers/fakeBinary.ts`; the run fake does not follow `from`; assert on the captured `config.yaml`).

## Tasks & Acceptance

**Execution:**
- [x] `package.json`, new `language-configuration.bloblang.json` -- the `bloblang` language (`.blobl`, `#` comments, brackets, quotes), `language` on the grammar, `onLanguage:bloblang`, the Test mapping `when` -- OPEN
- [x] `src/core/bloblang.ts`, `src/core/bloblangNames.ts`, `src/adapters/vscode/bloblang.ts`, `src/extension.ts` -- the region seam and the provider on `{language: 'bloblang'}` -- COMPLETE
- [x] `src/adapters/vscode/bloblangDiagnostics.ts`, `src/extension.ts` -- the whole-document entry for Bloblang documents -- LIVE_ERROR
- [x] new importer finder (`src/core` pure matcher + an adapter scan) -- ONE/MANY/NO_IMPORTER
- [x] `src/adapters/vscode/bloblangLens.ts`, `src/adapters/bloblangPanel/panels.ts` -- the `.blobl` lens; open the importer's panel (opening its YAML first), the quick pick, the standalone panel (samples off as for `generate`); a `.blobl` edit sends the importers' panels a snapshot -- the Test mapping rows
- [x] unit and integration tests for every matrix row; architecture AD-14, AD-21, AD-22 and EXPERIENCE.md amended in one line each -- record the change
- [x] `CHANGELOG.md` -- one Added line

**Acceptance Criteria:**
- Given the existing Bloblang suites, when they run, then they pass unchanged.
- Given a `.blobl` with an import, when it is parsed live or tested, then the import resolves from the working directory as for bug 67.

## Implementation Notes

- Region seam: `BloblangSource = ParsedYaml | readonly Region[]` in `src/core/bloblang.ts`; `wholeDocument(text)` is a `.blobl`'s one region. `bloblangContext`, `bloblangHoverAt`, `bloblangRegions` and `knownNames` take either; YAML callers are unchanged.
- Positions: `plainPositions(text)` (`src/core/bloblangPositions.ts`) maps the binary's 1-based line and code-point char to the file's own offsets; used by the live parse and by inlined test runs.
- Live parse: a `bloblang` document is one entry (path `''`) with no YAML parse and no detection; `BloblangDiagnosticsSource.onDidOpenTextDocument` (optional) schedules a `.blobl` opened after activation.
- Importers: pure `src/core/bloblImporters.ts` (`fromPathOf`, `loadsFile`, `importersOf`: the whole mapping is one `from "<path>"`, resolved from the pipeline's `workingDirectoryFor`); the scan is `src/adapters/vscode/bloblImporters.ts` (open detected YAMLs, then `findFiles('**/*.{yaml,yml}')` read from disk and kept when `detect(text, false)`). Generate inputs' mappings count as importers too.
- Panels: `BloblangPanels.testBlobl` (from the lens `[uri]`, or the command in a `bloblang` editor). A processor panel opened from a `.blobl` is linked (`blobl`); while its processor is still only that `from` and the `.blobl` is open, runs, the snapshot's `source` and `fileName`, Go to line and the hint use the `.blobl`. A panel opened earlier from the YAML lens becomes linked when the `.blobl` lens reveals it. A standalone panel (`<blobl>#`, `Bloblang: <file>`) is a `mapping` with no samples (`sampleless` = generate or standalone). Seams: `findImporters`, `pickImporter`.
- The webview needed no change: a snapshot with no `samplesFile` already hides the sample controls.

## Plan Change Log

## Review Triage Log

### Pass 1 (quick, 2026-12-04): high 0, medium 5, low 4, false 0, maybe-false 0

| # | Finding | Verdict | Route | Evidence / action |
|---|---------|---------|-------|-------------------|
| 1 | The real importer finder (workspace scan, `detect`, background open) has no test; every test replaces it | medium | patch | Matrix ONE_IMPORTER "opened in the background" has no running test; grouped with 2 and 3 (one root cause: the importer source is off the story 55 seam). |
| 2 | `workspaceImporterSource` is unused and duplicated inline in `panels.ts` `importersOf`, with the 2000 limit repeated | low | patch | `grep` finds no caller; group 1. |
| 3 | `importersOf` and `pickImporter` call `vscode.workspace.findFiles`/`fs.readFile`/`asRelativePath` and `vscode.window.showQuickPick` directly, bypassing `BloblangPanelsSource` | medium | patch | `panels.ts` L1747-1763; group 1. Fix: through `this.source`, one finder, `MAX_SCANNED`, and a test driving the real finder with a fake source. |
| 4 | A linked panel is not refreshed when its `.blobl` is closed or reopened | medium | patch | Only content edits call `documentChanged` on linked panels (L1280); close/open handlers (L1322, L1333) match the config only. A closed unsaved `.blobl` silently switches the run to disk. |
| 5 | A panel opened from a `.blobl` falls back to the `from` line and `pipe.yaml` when VS Code closes the background-opened config | medium | patch | `current()` → `processor: undefined` → `shown()` fallback; `run` reopens it but `documentChanged`/`postSnapshot` do not. |
| 6 | Escape (and `returnFocus` on open) goes to the config's editor, which a background-opened config does not have; nothing happens | low | patch | `focusEditorRequested` uses `this.uri`; `goToLine` was moved to `resultFile`, this was not. Direct correction. |
| 7 | The end-of-line hint in a linked `.blobl` is dropped when a line is inserted above it, instead of moving | low | reject | Rare in a test session and benign (the next run places it again); the fix adds edit-tracking for `.blobl` documents. |
| 8 | BLOBL_EDIT is not checked end to end: the integration test posts the snapshot, then calls `run` itself | medium | patch | Matrix audit: the row's "the panel reruns" needs a test that waits for the webview's own run (fake binary run count) with no manual `run`. |
| 9 | A stray blank line after the final `});` in `30-bloblang.ts` and `90-bloblang-panel.ts` | low | patch | Deletion. |
| 10 | (orchestrator) only panels opened from the `.blobl` lens follow its edits | medium | patch | The user decided (frozen, 2026-12-04): every importer's panel follows an open `.blobl`, the YAML lens included. |

## Verification

**Commands:**
- `npm run compile && npm run test:webview` -- expected: pass.
- `npm run compile-tests`, then `env -u WAYLAND_DISPLAY -u DISPLAY -u XDG_SESSION_TYPE ELECTRON_OZONE_PLATFORM_HINT=x11 xvfb-run -a npx vscode-test --label stable --grep "tracer path|Bloblang|bloblang|story 68"` -- expected: pass.
- The full stable suite twice, then `--label multiroot` -- all pass; one at a time; never `--label floor`.
- `vsce package` and `check-vsix` -- expected: pass.

**Results (2026-12-04):** `npm run compile` and `test:webview` (523) pass; the targeted `--grep` run 279 passing; the full stable suite twice, 2184 passing and 1 pending each; `--label multiroot` 16 passing; `check:vsix` passes (`vsce package` through it). The manual dev-host check has not been done.

**Manual checks:**
- Dev host 1.143.1 on `.vscode-test/story-8-12`: open `flows/redpanda_to_iceberg.clean.blobl` alone: highlighting, completion and hover, a typed syntax error underlined; Test mapping opens the `clean` processor's panel with its samples and reruns on an edit.


### Orchestrator verification (final, 2026-12-05)

- `npm run compile` and `compile-tests` passed; `npm run test:webview` 523/523.
- The full stable suite twice: both clean, 2188 passing and 1 pending (14–15 min). `--label multiroot`: 16 passing. No floor run.
- `vsce package` and `check-vsix`: 72 files (the new `language-configuration.bloblang.json`), 1.7 MB, no Anthropic package.

## Manual Check

- 2026-12-05, the user, VS Code 1.143.1 dev host started from the repo root, Redpanda Connect 4.120.0 first on PATH, `.vscode-test/story-8-12/flows/redpanda_to_iceberg.clean.blobl`: highlighting and comments, completion and hover, a live error at its own line, Test mapping on the `clean` processor's panel with its samples and a rerun on an unsaved edit, the YAML lens's panel following the `.blobl`, and the standalone panel: tested, no issues.
