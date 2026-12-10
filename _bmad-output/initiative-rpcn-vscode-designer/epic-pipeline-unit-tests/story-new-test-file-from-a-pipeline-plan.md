---
title: 'New test file from a pipeline'
type: 'feature'
ticket: '5'
created: '2026-12-10'
status: 'built'
baseline_revision: 'd6c905ba8b4b08c45b2b8ae8e6e47b1e6cba6d8d'
route: 'full'
route_source: 'auto'
review: 'quick'
review_source: 'auto'
lenses_ran: ['quick']
review_loop_iteration: 0
context:
  - '{project-root}/_bmad-output/initiative-rpcn-vscode-designer/epic-pipeline-unit-tests/epic-pipeline-unit-tests.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Writing a pipeline's first `rpk connect test` case by hand means knowing the file's name and format; there is no way to start one from the pipeline.

**Approach:** A **New test file** CodeLens and command on a pipeline with no tests write `<name>_benthos_test.yaml` beside it with one placeholder case and open it, through a pure core case writer that story 9.6 will reuse to append cases.

## Boundaries & Constraints

**Always:** The test file is `testFileOf(pipeline)` (`src/core/testCases.ts`, same-extension pairing); never written over an existing file. The writer is pure (`src/core`, no `vscode`): it creates the file's text, or appends a case to an existing file's `tests:` sequence under a name no case has (suffix as `freeSampleName`), leaving every other byte (other cases, comments, line endings) as it was, and checks the result by re-parsing. The new file shows in the Testing view by itself (9.1's watcher) and gets 9.4's schema help.

**Never:** No starter input from running the pipeline or its `generate` input; no lens on test files, `.blobl` files or non-pipelines; no change to 9.1's runs; no Add as test case (story 9.6).

## Decisions (the user, 2026-12-10)

- **Starter case:** a placeholder to fill in, that fails until filled: `name: describe what this checks`, `target_processors: /pipeline/processors`, `input_batch: [{content: '{}'}]`, `output_batches: [[{json_equals: {}}]]`, with comments saying what to replace.
- **Inline tests:** a pipeline with its own top-level `tests:` gets no lens; the command on it says its cases are in the config and a test file beside it would stop them running.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| LENS | `flows/x.yaml`, a pipeline with no test file and no `tests:` | a "New test file" CodeLens on line 1 | No error expected |
| CREATE | click it | `flows/x_benthos_test.yaml` written with the placeholder case, opened; listed in the Testing view with 1 case | write fails: an error message naming the file, nothing opened |
| YML | `flows/x.yml` | writes `flows/x_benthos_test.yml` | No error expected |
| EXISTS | `x_benthos_test.yaml` exists | no lens; the command opens the existing file | No error expected |
| INLINE | the pipeline has its own `tests:` | no lens; the command says the cases are in the config and a test file would stop them running, nothing written | No error expected |
| NOT_PIPELINE | a test file, a `.blobl`, a YAML that is not a pipeline, an untitled file | no lens; the command says it needs a saved pipeline | No error expected |
| GONE | the test file deleted | the lens comes back | No error expected |
| APPEND | the writer on an existing file with cases and comments | one case appended at the end of `tests:`, other text unchanged; a taken name gets a suffix | `tests:` not a sequence or the file unparsable: `undefined`, nothing written |
| PALETTE | the command from the palette with a pipeline active | as the lens | no pipeline active: not offered |

</frozen-after-approval>

## Code Map

- `src/core/testFileWriter.ts` (new) -- `newTestFileText(case)` and `appendTestCase(text, case)` returning `TextInsertion` (`{offset, text}`, as `src/core/labelEdit.ts` `labelInsertion` L68, which matches block vs flow style, the line's indent and CRLF, and re-parses with `parseYaml`, `src/core/yamlPath.ts` L39); quoting with `yamlString` (`yamlPath.ts` L139); a unique name as `freeSampleName` (`src/core/samples.ts` L219); existing cases from `testCasesOf` (`src/core/testCases.ts`). The case value is a plain object (name, target_processors, input_batch, output_batches, optional metadata) so 9.6 can pass a sample's.
- `src/adapters/vscode/testFileLens.ts` (new) -- a CodeLens provider as `bloblBackLens.ts` (`Range(0,0,0,0)`, a `**/*.{yaml,yml}` watcher firing `onDidChangeCodeLenses`, `vscode.Disposable`) gated as `bloblangLens.ts` ~L92 (`file` scheme, `detection.isDetected`, not `isTestFile`) and on no `testFileOf` file on disk and no top-level `tests:` (`testCasesOf` of the config); refresh also on `detection.onDidChangeDetection`.
- The command `redpandaConnect.tests.newTestFile` (`package.json` `contributes.commands` ~L161, category "Redpanda Connect"; `menus.commandPalette` ~L461 with `redpandaConnect.activeEditorDetected && resourceScheme == file`): writes with `vscode.workspace.fs.writeFile` (as `sampleStore.ts` L435), then `showTextDocument` (`preview: false`, the cursor on the placeholder name, as `designLinks.ts` L466); EXISTS opens; INLINE and NOT_PIPELINE `showInformationMessage`.
- `src/extension.ts` -- register beside the Bloblang lenses (L424/L426, `registerCodeLensProvider({ language: 'yaml' }, …)`); expose the provider's `onDidChangeCodeLenses` on the API for tests as `bloblangLens` (L104).
- `src/adapters/tests/pipelineTests.ts` -- unchanged (its `YAML_GLOB` watcher L133 lists the new file).
- Tests: unit `src/test/core/testFileWriter.test.ts` (new text, APPEND with comments, CRLF, flow-style `tests: []`, a taken name, unparsable); integration in `src/test/integration/suites/62-unit-tests.ts` (`vscode.executeCodeLensProvider` as `92-design-links.ts` L27) for each row.
- Docs: README "Unit tests (Testing view)" L98, `EXPERIENCE.md` L294, CHANGELOG.

## Tasks & Acceptance

**Execution:**
- [x] `src/core/testFileWriter.ts` -- new text and append -- CREATE, YML, APPEND
- [x] `src/adapters/vscode/testFileLens.ts`, `package.json`, `src/extension.ts` -- lens, command, palette -- every other row
- [x] tests: unit (writer), integration (each row)
- [x] docs: README, EXPERIENCE.md, CHANGELOG

**Acceptance Criteria:**
- Given a pipeline with no tests, when New test file is clicked, then `<name>_benthos_test.yaml` opens with the placeholder case, the Testing view lists it, and the lens is gone.

## Implementation Notes

- The writer emits its own block YAML (keys and strings through `yamlString`, so `content: "{}"`, not `'{}'`); a flow `tests: [...]` gets the case in flow style and no comments. The block case goes after the last case's last line (before a trailing comment), preceded by a blank line, at the dashes' column. The re-parse check: the earlier cases at the same names and lines, and the new last case deep-equal to the one written.
- The lens's refresh watches only test file creates and deletes (`TEST_FILE_GLOB`), plus a folder watcher for a pipeline outside every workspace folder (the stable integration run has no folder), and fires after the command writes; edits re-ask for lenses by themselves (INLINE).
- The command's messages go through the provider's `ui` (exposed on the API with `onDidChangeCodeLenses`) so the integration test can read them.
- The placeholder passes, not fails, on a pipeline that leaves `{}` as `{}` (e.g. `root = this`): `json_equals: {}` matches. The decision's values are kept as given.

## Plan Change Log

## Review Triage Log

### Pass 1 (Quick lens, 2026-12-10): medium 3, low 5, false 0, maybe-false 0

| # | Finding | Verdict | Evidence | Route |
|---|---------|---------|----------|-------|
| 1 | `testFileWriter.ts` `caseLines`/`mapLines`/`inline`: an `undefined`-valued key is written as `undefined`; append then fails its read-back | medium | `inline()` returns `String(undefined)`; probed with `metadata: undefined`; 9.6 will build cases with an optional `metadata` | patch |
| 2 | `testFileWriter.ts` `newTestFileText`: the new text is never re-parsed | medium | the plan's Always: the writer checks its result; only `appendTestCase` runs `readsBack` | patch |
| 3 | `testFileWriter.ts` ~L353: case names cut to 100 characters | low | `freeSampleName` caps at `MAX_SAMPLE_NAME_LENGTH`; test case names have no limit; a direct correction | patch |
| 4 | `testFileLens.ts` `planFor` L127-130: a pipeline with inline `tests:` and a test file gets the inline message, the file not opened | low | the inline check runs first; EXISTS says the command opens the file | patch: existing file first |
| 5 | `testFileLens.ts` `newTestFile` L199-203: a file appearing between `existsSync` and `writeFile` is overwritten | low | needs another writer within milliseconds; a double click writes the same text | reject (low, rare) |
| 6 | `62-unit-tests.ts` LENS/CREATE/GONE: the lens refresh is never tested | medium | `executeCodeLensProvider` recomputes each call; CREATE's "lens gone" and GONE rely on `onDidChangeCodeLenses` | patch: wait for the event |
| 7 | `testFileLens.ts` `pruneFolders` with the GONE test: outside a folder the watcher depends on the pipeline staying open | low | the test closes all editors before the delete; tied to 6 | patch with 6 (keep it open) |
| 8 | `62-unit-tests.ts` PALETTE: only the `when` string is compared | low | command-palette visibility has no test API; the `when` clause is the behaviour | reject (low) |

## Verification

**Commands:**
- `npm run compile && npm run test:webview && npm run test:corpus` -- expected: pass.
- `npm run compile-tests`, then `env -u WAYLAND_DISPLAY -u DISPLAY -u XDG_SESSION_TYPE ELECTRON_OZONE_PLATFORM_HINT=x11 xvfb-run -a npx vscode-test --label stable --grep "HAPPY_PATH|Pipeline test cases|testFileWriter"` -- expected: pass.
- The full stable suite twice, then `--label multiroot`, one at a time; never `--label floor`. `vsce package` and `check:vsix -- --vsix <file>`, then `npm run compile` again (packaging leaves a production `dist`).

**Manual checks:**
- Dev host 1.143.1: on `flows/story92/…` a pipeline with no test file (e.g. a copy of `greet.yaml`): the lens, the file written and opened, the case in the Testing view, the lens gone; on `flows/story73/orders.yaml` (a test file beside it) no lens.

### Orchestrator verification (final, 2026-12-10)

- `npm run compile` and `compile-tests` passed; `npm run test:webview` 539/539; `npm run test:corpus` 194/194.
- After the review patches, the full stable suite twice: 2336 passing, 1 pending, 0 failing each (16 and 17 min); `--label multiroot`: 19 passing. No floor run.
- `vsce package` and `check:vsix`: 72 files, 1.7 MB, no Anthropic package; the development bundle rebuilt afterwards.
- Known: the placeholder `json_equals: {}` passes on a pipeline whose output stays `{}` (e.g. `root = this`); kept as decided (the user was told, 2026-12-10).

## Manual Check

- 2026-12-10, the user, VS Code 1.143.1 dev host, `.vscode-test/story-8-12`: on `flows/story95/hello.yaml` the New test file lens, `hello_benthos_test.yaml` written and opened with the placeholder case, the lens gone, the case in the Testing view; on `flows/story73/orders.yaml` no lens and the palette command opening its existing test file: tested, no issues.
