---
title: 'Test files and their cases in the Testing view, and Run'
type: 'feature'
ticket: '1'
created: '2026-12-08'
status: 'built'
baseline_revision: 'cdc6fe83bb7fd7db54846e799a5b7068d5bee2e7'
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

**Problem:** A pipeline's `rpk connect test` cases (`<name>_benthos_test.yaml` beside it, or its own top-level `tests:`) cannot be seen or run from VS Code; their results show only inside an rpcn-test report.

**Approach:** The tracer of epic 9: a pure core model of a file's cases and their lines and a parser of `rpk connect test --verbose` text, and a VS Code test controller that lists every pipeline's cases in the Testing view and runs them through the RedpandaConnect adapter, marking each case passed or failed.

## Boundaries & Constraints

**Always:** Only `src/adapters/redpandaConnect` spawns (AD-9), with the shared argument builder: the pipeline's own `<name>.resources.yaml` (story 71), the `redpandaConnect.resources` and env-file settings, `NO_COLOR=1`; cwd from `workingDirectoryFor` (bug 67). `src/core` parses YAML and the output and imports no `vscode` (AD-2, AD-15). One `rpk connect test <pipeline>` per pipeline (its cases, from the test file and its inline `tests:`); Run on a case runs its pipeline and updates every case of it. A case is identified by its file and line (names may repeat). Stable APIs only (`vscode.tests`, `^1.100.0`).

**Never:** No diff, Problems, or full state messages (entry 3), no schema or detection change (entry 4), no writing of test files (entries 5, 6), no assistant change (entry 2); no `--templates`, coverage, debug or continuous run profile.

## Decisions (the user, 2026-12-08)

- **Unsaved edits:** Run saves a dirty test file and its pipeline first, as the terminal Run does (`run.ts` L510); a refused save errors that pipeline's cases.
- **One plan** (about 2,200 tokens, kept).

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| LIST | workspace with `flows/story73/orders.yaml` and `orders_benthos_test.yaml` (3 cases) | Testing view: the test file (label its workspace-relative path) with 3 cases at their `- name:` lines | No error expected |
| INLINE | a config with its own top-level `tests:` | the config listed with its cases at their lines in the config | No error expected |
| FOLLOW | a test file created, edited (case added/renamed), renamed, deleted | the view follows; a renamed case is a new item | No error expected |
| PASS | Run on the file | each case passed, with duration of the run | No error expected |
| FAIL | one expected value wrong | that case failed with its failure text (ANSI stripped), others passed | No error expected |
| ONE_CASE | Run on one case | its pipeline runs once; every case of it updated | No error expected |
| RUN_ALL | Run all, two pipelines | one run per pipeline, one after another | No error expected |
| NO_PIPELINE | `x_benthos_test.yaml`, no `x.yaml`/`x.yml` | listed; Run errors each case with "No pipeline x.yaml beside it" | as described |
| RUN_ERROR | no binary, a test file that does not parse, a timeout, `Failed to execute test target` | each case of that pipeline errored with the reason text (entry 3 refines the states) | errored, never thrown |
| UNSAVED | the test file or its pipeline has unsaved edits | both saved, then run | a refused save: its cases errored "Not saved" |
| CANCEL | Cancel during a run | the process is killed; unfinished cases skipped | No error expected |

</frozen-after-approval>

## Code Map

- `src/core/testCases.ts` (new) -- the cases of a test file and of a config's top-level `tests:` (`yaml` + `LineCounter`, `src/core/yamlPath.ts` `parseYaml` L39, `src/core/textLines.ts` `lineOf` L5); each `{name, line}` (1-based, the `- name:` item line as the binary reports it); unparsable → none.
- `src/core/testOutput.ts` (new) -- port of `parse_test_output` (`assets/rpcn-skills/skills/rpcn-test/scripts/rpcn_check.py` L1570-1630, its regexes above it) plus `strip_ansi`: targets `succeeded|failed`, `Failed to execute test target '<f>': …`, `Failed to obtain test targets: …`, `No tests were found`, the `Failures:` block (`--- <f> ---`, `<case> [line N]:` + detail lines); `--verbose` lists `  - <case>` before each `Test '<f>'` line. Probed 2026-12-08: 4.100.0 and 4.112.0 print the same; the colour codes survive `NO_COLOR=1`.
- `src/core/args.ts` -- add `buildTestArgs` beside `buildLintArgs` L60 over `build` L124 and `fileFlags` L112 (`test --verbose [--resources …] [--env-file …] <target>`, `escapeGlob` L69).
- `src/adapters/redpandaConnect/args.ts` -- `buildTestCommand` beside `buildLintCommand` L78 with `pipelineArgsEnvironment` L164 and `buildCommandLine` (`commandLine.ts` L99, `describeArgsFailure` L39).
- `src/adapters/redpandaConnect/process.ts` -- reuse `runStreaming` L206 (kill for cancel), outcome kinds L20-27; never `child_process` elsewhere. Pattern: `lint.ts` `lintFile` L33/L48.
- `src/adapters/tests/` (new) -- the controller (`vscode.tests.createTestController`), discovery (`findFiles` per folder as `assistantStage.ts` L140, watcher as `bloblangLens.ts` L57/L132; inline `tests:` by a text check of `**/*.{yaml,yml}` as `bloblImporters.ts` L50 with its limit), the run profile, the pipeline of a test file (`<name>_benthos_test.yaml` → `<name>.yaml`, else `.yml`).
- `src/extension.ts` -- construct beside `RunController` L313 with `binary: redpandaConnect`, `log`; dispose.
- Tests: unit `src/test/core/testCases.test.ts`, `testOutput.test.ts`, `args.test.ts`; integration `src/test/integration/suites/` new suite (import it in `index.test.ts`) with the fake binary (`src/test/helpers/fakeBinary.ts` `connectScript` `test?` option ~L99, `cwdCapture`, `envCapture`) and real binaries as `61-run-real.ts` (`.cache/redpanda-connect/<ver>/`); corpus: add a `.test` record kind (`test/corpus/corpus.test.ts` `recordOf` L128, kinds ~L249, `VERSIONS` L106; `SOURCES.md`) with a fixture pipeline and test file, recorded on both pinned versions.
- Docs: README (a Testing section), CHANGELOG, an AD-27 line in the architecture doc (the tests adapter and the output parser), `EXPERIENCE.md` (the Testing view).

## Tasks & Acceptance

**Execution:**
- [x] `src/core/testCases.ts`, `src/core/testOutput.ts`, `src/core/args.ts` -- the model, the parser, `buildTestArgs` -- LIST, INLINE, PASS, FAIL
- [x] `src/adapters/redpandaConnect/args.ts` -- `buildTestCommand` -- the shared builder
- [x] `src/adapters/tests/` + `src/extension.ts` -- controller, discovery, watcher, run profile, cancel -- every row
- [x] tests: unit (model, parser on both versions' records, args), corpus `.test` records, an integration suite (fake binary for each row; real binaries for PASS and FAIL)
- [x] docs: README, CHANGELOG, AD-27, EXPERIENCE.md

**Acceptance Criteria:**
- Given the epic's `story73` pipeline, when the Testing view opens and Run runs, then its 3 cases show at their lines and pass, and a changed expected value fails that case only.

## Implementation Notes

- Probed 2026-12-08 (4.100.0, 4.112.0, rpk 26.2.2): all output is on stdout; **rpk consumes `--verbose`** (as spike 1.1 found for lint), so `buildTestArgs` passes it only to the standalone binary, and without case names a succeeded target passes every case and a failed one every case but its failures. The target is glob-expanded by the binary, so it is escaped on POSIX as lint's. A failure's `[line N]` is the line the case's mapping starts on (`-\n    name:` reports the `name:` line). With a test file beside a config, the config's own `tests:` is not run: those cases are marked skipped (the ticket's unknown). `Failed to execute test target` prints after the verbose names, so it errors every case.
- The runner is `src/adapters/redpandaConnect/unitTests.ts` (`runStreaming`, a 120 s timeout, SIGINT then SIGKILL after 1 s on cancel or timeout); the controller is `src/adapters/tests/pipelineTests.ts`. Files outside the workspace folders are listed while open, which is how the stable integration run (no folder) sees them; the multiroot run covers `findFiles` and the watcher. An activation event `workspaceContains:**/*_benthos_test.{yaml,yml}` lists them before any YAML is opened.
- Corpus: `test/corpus/fixtures/unit_tests{,_inline}.yaml` (+ `unit_tests_benthos_test.yaml`), records `fixtures/<name>.test/<ver>.txt`.
- Review fixes: a test file pairs only with its same-extension pipeline (`x_benthos_test.yml` ↔ `x.yml`; the binary pairs no other); a failed target whose failures match no case errors every case; a YAML with `tests:` is listed only when it is a Redpanda Connect config (`isRedpandaConnectConfig`); an excluded case is never marked.
- Not covered by an automated test: a refused save (UNSAVED's error row); the manual dev-host check.

## Plan Change Log

- 2026-12-08 (review pass 1): the Code Map's pairing rule ("`<name>_benthos_test.yaml` → `<name>.yaml`, else `.yml`") was wrong: the binary pairs a pipeline and its test file only with the same extension (4.112.0: `a.yaml` beside only `a_benthos_test.yml` prints `No tests were found`). Corrected in code as a patch (same extension only, so a pipeline has at most one test file); the matrix's `x.yaml` stands for the same-extension pipeline. KEEP: everything else.

## Review Triage Log

### Pass 1 (Quick lens, 2026-12-08): medium 3, low 5, false 0, maybe-false 0

| # | Finding | Verdict | Evidence | Route |
|---|---------|---------|----------|-------|
| 1 | `testCases.ts` `pipelineCandidatesOf`/`testFileCandidatesOf`: pairing falls back across `.yaml`/`.yml`, but the binary pairs same extension only: the wrong pipeline runs ("No tests were found" on every case), NO_PIPELINE names `x.yaml` for a `.yml` file, and an inline `tests:` is wrongly shadowed | medium | probed on 4.112.0 (`a.yaml` + `a_benthos_test.yml`, `b.yml` + `b_benthos_test.yaml`: `No tests were found`, exit 1); the Code Map stated the same wrong rule | patch (Plan Change Log) |
| 2 | `pipelineTests.ts` `runGroup`: two test files for one pipeline: only the first is run and read, the other's cases stay enqueued | medium | same root cause as 1: with same-extension pairing a pipeline has at most one test file | patch (fixed by 1) |
| 3 | `testOutput.ts` `pipelineOutcome`: a failed target whose failures match no listed case marks the cases passed (or skipped), dropping the failures | medium | the guard checks `failures.length`, not a match; through rpk (no verbose names) every unmatched case falls to `passed` | patch: error the unmatched cases with the failure text |
| 4 | `pipelineTests.ts` `update`: any YAML with a top-level `tests:` list is listed and run as a pipeline | low | no detection check on the inline branch; R1 says "each config"; the fix is one `isRedpandaConnectConfig` call | patch |
| 5 | `testOutput.ts` `VERBOSE` after `trimEnd()`: a case name with trailing spaces is marked skipped | low | real only for a quoted name ending in spaces; a fix adds raw-line handling | reject (low, unlikely) |
| 6 | `pipelineTests.ts` `results`: entries keyed by old lines stay `enqueued` after a save moves cases | low | only the test seam `resultOf` reads them; the Testing view's items are replaced | reject (low) |
| 7 | `pipelineTests.ts` `runTests`: an excluded case item still gets results | low | only file-level `exclude` is read; the fix is a filter on the marks | patch |
| 8 | the refused-save row has no automated test, and the manual check is not recorded | low | a refused save needs a save that fails, hard to drive in a test; the manual check is the orchestrator's next step | reject (low) |

## Design Notes

A pipeline's results map to items by `(file, line)`: `--- <f> ---` names the pipeline (its path as given), and a failing case's `[line N]` is its line in the file that holds it (the test file, or the config for inline cases). Verbose names not in the failures passed; a case with no verbose name and no failure is skipped.

## Verification

**Commands:**
- `npm run compile && npm run test:webview && npm run test:corpus` -- expected: pass.
- `npm run compile-tests`, then `env -u WAYLAND_DISPLAY -u DISPLAY -u XDG_SESSION_TYPE ELECTRON_OZONE_PLATFORM_HINT=x11 xvfb-run -a npx vscode-test --label stable --grep "unit tests|args|testCases|testOutput"` -- expected: pass.
- The full stable suite twice, then `--label multiroot`, one at a time; never `--label floor`. `vsce package` and `check:vsix -- --vsix <file>`.

**Manual checks:**
- Dev host 1.143.1, `.vscode-test/story-8-12`: the Testing view lists `orders_benthos_test.yaml` with 3 cases; Run passes them; a changed total fails one; the gutter icons on the case lines.

### Orchestrator verification (final, 2026-12-08)

- `npm run compile` and `compile-tests` passed; `npm run test:webview` 533/533; `npm run test:corpus` 190/190.
- After the review patches, the full stable suite twice: 2277 passing, 1 pending, 0 failing each (15 min); `--label multiroot`: 18 passing. No floor run.
- `vsce package` and `check:vsix`: 72 files, 1.7 MB, no Anthropic package.
- Probed: rpk 26.2.2 drops `--verbose` (no case names), so through `rpk connect` a case is passed unless the binary lists it as failing; the standalone binary names every case.

## Manual Check

- 2026-12-08, the user, VS Code 1.143.1 dev host, `.vscode-test/story-8-12` (`flows/story73/orders_benthos_test.yaml`, 3 cases): the Testing view lists the file and its cases, gutter run icons on the case lines, Run passes all three, a changed total fails that case only with its mismatch (the edit saved first, the whole file run), and passes again when restored: tested, no issues.
