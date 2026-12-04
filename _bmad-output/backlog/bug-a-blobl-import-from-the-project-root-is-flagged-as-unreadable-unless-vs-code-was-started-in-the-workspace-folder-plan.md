---
title: 'A project-root .blobl import resolves in the editor, lint and the pre-deploy check'
type: 'bugfix'
ticket: '67'
created: '2026-12-04'
status: 'built'
baseline_revision: '4f6c924b0c26d0699aab1414491e097114e5a6aa'
route: 'full'
route_source: 'auto'
review: 'thorough'
review_source: 'pinned'
lenses_ran: ['quick']
review_loop_iteration: 1
context:
  - '{project-root}/_bmad-output/backlog/bug-a-blobl-import-from-the-project-root-is-flagged-as-unreadable-unless-vs-code-was-started-in-the-workspace-folder.md'
  - '{project-root}/assets/rpcn-skills/skills/rpcn-author/references/blobl-files.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** The binary opens a `from "<path>"` import relative to its working directory. Run and Test mapping start it in the file's workspace folder, but the live Bloblang parse, lint on save and the cloud pre-deploy lint start it with no working directory, so they inherit the directory VS Code was launched from, and a project-root import such as `from "./flows/x.clean.blobl"` is reported as `failed to read import`.

**Approach:** Those three start the binary in the same working directory Run uses for the file: its workspace folder, or the file's own folder when it has none.

## Boundaries & Constraints

**Always:** One rule for the working directory, shared by parse, lint, pre-deploy lint and Run. A `from` path that really is missing is still reported. Lint's targets stay absolute paths, so findings still map to the file. The rule is per file: in a multi-root workspace each file gets its own folder.

**Never:** No rewriting of `from` paths, no change to rpcn-author's path rule or the skills, no extra lint pass, no change to the assistant's lint rounds (the agent runs `rpcn_check.py` itself, from the workspace folder; not affected).

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| PROJECT_ROOT_IMPORT | `W/flows/p.yaml` with `from "./flows/p.clean.blobl"`, the file present, process cwd elsewhere | parse, lint and pre-deploy lint run in `W`; no import error | No error expected |
| MISSING_IMPORT | the same, `p.clean.blobl` absent | lint reports `failed to read import` on the line, as today | the finding is shown |
| NO_FOLDER | a pipeline opened with no workspace folder | parse and lint run in the pipeline's own folder, as Run | No error expected |
| MULTI_ROOT | two folders, a pipeline in each | each runs in its own folder | No error expected |
| LIVE_IMPORT | the live parse of a mapping with `from "./flows/p.clean.blobl"`, process cwd elsewhere | the temp copy loads `<working dir>/flows/p.clean.blobl`; no error; with the file missing, `failed to read import` names `<working dir>/flows/p.clean.blobl` | the error is shown at the mapping's own position |
| IMPORT_POSITION | a parse error after a rewritten path on the same line | its column is the one in the user's mapping, not the temp copy's | No error expected |
| GONE_FOLDER | the working directory no longer exists | the existing `cwdProblem` message is the lint/parse failure line | logged, no crash |

## Decisions (the user, 2026-12-04)

- **No workspace folder:** the live parse and lint run in the pipeline's own folder, as Run does.
- **The live parse rewrites import paths** (the user, 2026-12-04, after the manual check): `blobl --file <temp file>` resolves a relative `from`/`import` path against the temp file's folder, not the working directory (proved on 4.112.0 and 4.120.0). Keep `--file` (AD-21); in the temporary copy only, each relative `from "<p>"` / `import "<p>"` path becomes an absolute path resolved from the file's working directory (the shared rule). The user's file is never changed; absolute paths stay as they are.
- **The other copies of the rule** (`bloblangPanel/panels.ts`, `environmentView.ts`, `designLinks.ts`) switch to the shared rule too.

</frozen-after-approval>

## Code Map

- `src/adapters/redpandaConnect/lint.ts` -- `LintDependencies` has no `cwd`; `lintFile` spawns with `{ env }` only (L46). Add `cwd`, passed as `parseMapping` does.
- `src/adapters/redpandaConnect/bloblang.ts` -- `parseMapping` already takes `deps.cwd` (L88, L108). Reuse.
- `src/adapters/redpandaConnect/process.ts` -- `SpawnOptions.cwd`; `cwdProblem` reports a missing or non-directory cwd. Reuse, do not change.
- `src/extension.ts` -- the three callers: `parseMapping(…, { resource: uri })` (L291), `lintFile(…, doc.uri.fsPath)` for `LintDiagnostics` (L297) and for `CloudView`'s pre-deploy lint (L453).
- `src/adapters/vscode/run.ts` -- `cwdFor` (L285) is the rule: `getWorkspaceFolder(uri)?.uri.fsPath ?? path.dirname(uri.fsPath)`. The same expression is inline in `bloblangPanel/panels.ts` (L1676), `environmentView.ts` (L1172) and `designLinks.ts` (L384).
- Tests: `src/test/adapters/redpandaConnect/lint.test.ts` (fake `run` records `SpawnOptions`), `src/test/adapters/redpandaConnect/bloblang.test.ts`, integration `50-lint.ts` and `91-bloblang-diagnostics.ts` (fake binary via `helpers/fakeBinary.ts`; the stable run opens no folder), `src/test/integration-multiroot/suites/` (two folders).

## Tasks & Acceptance

**Execution:**
- [x] `src/adapters/vscode/` (new small module) -- the working-directory rule for a file URI, extracted from `run.ts` `cwdFor` -- one rule for every caller
- [x] `src/adapters/redpandaConnect/lint.ts` -- `cwd` in `LintDependencies`, passed to the spawn -- lint can run in a folder
- [x] `src/extension.ts` -- pass the rule's folder to the live parse and both `lintFile` callers -- the fix
- [x] `src/adapters/vscode/run.ts`, `bloblangPanel/panels.ts`, `environmentView.ts`, `designLinks.ts` -- use the shared rule in place of their inline copies -- every binary call on one rule
- [x] `lint.test.ts`, `bloblang.test.ts` -- the spawn gets the given `cwd`; none when unset -- unit cover
- [x] `50-lint.ts`, `91-bloblang-diagnostics.ts`, a multiroot suite -- the fake binary records its `pwd`: lint on save and the live parse run in the file's folder (no-folder run) and in each file's own folder (multiroot); the pre-deploy lint in the same folder -- integration cover for the matrix
- [x] `src/adapters/redpandaConnect/bloblangRunner.ts` (or the pure `src/core/bloblangParse.ts` beside it) -- the temp copy's relative `from`/`import` paths become absolute, resolved from the parse's working directory; a parse error's column after a rewritten path on its line is mapped back -- the live parse resolves as lint does
- [x] `src/test/helpers/fakeBinary.ts` `bloblParseBody` -- resolve a `from` path against the mapping file's own folder, as the real `blobl --file` does -- the tests must fail without the rewrite
- [x] `CHANGELOG.md` -- one Fixed line

**Acceptance Criteria:**
- Given the reproduction with VS Code's process started outside the workspace folder, when the pipeline is opened and saved, then no `failed to read import` squiggle or problem shows, and with the `.blobl` removed, lint reports it.
- Given the same pipeline, when Deploy runs its pre-deploy lint, then it reports no import error.
- Given the test suites, when they run, then a test that fails on the defect and passes on the fix covers lint and the live parse with the process cwd elsewhere, and one covers the multi-root case.

## Implementation Notes

- The rule is `workingDirectoryFor(uri, folderOf?)` in `src/adapters/vscode/workingDirectory.ts`; `folderOf` defaults to `vscode.workspace.getWorkspaceFolder`, and `panels.ts` and `designLinks.ts` pass their injected lookup so their test seams still apply.
- `lintFile` adds `cwd` to the spawn options only when it is given, so the existing exact `{ env }` expectation still holds with no cwd.
- The fake binary has a `cwdCapture` file (`<command> $(pwd -P)` per `lint`, `run` and `blobl`), read with `readCwdCapture`. Its `blobl` body (`bloblParseBody`) and 50-lint's `lint` body open a `from "<path>"` relative to the working directory, as the binary does, and report a missing one as `failed to read import: open <cwd>/<path>…`.
- Pre-deploy lint: covered by 96-cloud `REAL_WIRING 49`, which already runs the extension's own lint, plus a cwd assertion.
- Fails on the defect: with the `extension.ts` wiring reverted, the 50-lint, 91 and 96-cloud bug 67 tests and the multiroot `bug 67 MULTI_ROOT` test fail; with the fix, they pass.
- The multiroot test waits for `quiet()` before each folder's mark: otherwise the previous test's in-flight live parse in folder b lands in folder a's lines.
- `--grep "lint|Bloblang|bug 67"` alone leaves out the activation suite, so several suites see an inactive extension; `"tracer path|lint|Bloblang|bug 67"` was used.
- Review round 1 patches: the live parse's cache is scoped by `workingDirectoryFor` (`cacheScope` in `extension.ts`), so folder-less files in different folders no longer share results. `bloblangDiagnostics.ts` `readsFiles`: a cached outcome for a mapping that imports a file, or that failed to read one, is parsed again on every update and stays shown until the new result. It is still cached, because `publish` shows only cached outcomes, so not caching it would hide the error. New tests: GONE_FOLDER (lint, parse), a `workingDirectoryFor` unit test for a nested file, 91 staleness and per-folder scope, and 50-lint reordered with no fixed sleep.
- Loop 1: `rewriteImports(source, resolve)` (pure, `src/core/bloblangParse.ts`) rewrites a `from`/`import` at a line's start whose quoted path parses as a JSON string; the new path is written with `JSON.stringify`, so a quote or backslash stays valid. `bloblangRunner.ts` `parseMapping` resolves a relative path from `deps.cwd` (falling back to `process.cwd()`, where the binary would run), writes only the temp copy, and maps a `parseError`'s position back with `positionIn`. This also covers the test panel's `classify`, which passes the panel's cwd. The caret excerpt still shows the temp copy's line, with the absolute path. Proved against the real 4.120.0: run from `/`, the rewritten copy loads `<working dir>/flows/m.blobl`, and a missing one names that absolute path. With the rewrite disabled, the 91 LIVE_IMPORT and scope tests and both new parse unit tests fail.

## Plan Change Log

- Loop 1 (intent gap, 2026-12-04): the user's manual check on 1.143.1 still showed the live `failed to read import`. `blobl --file <temp file>` resolves imports against the temp file's folder (4.112.0 and 4.120.0, `rpcn-skills/.cache/rpcn/4.120.0/redpanda-connect`): setting the working directory fixes lint, not the live parse; the fake binary's blobl body resolved against the working directory, so the tests passed where the binary fails. Amended: the frozen decision (rewrite the temp copy's relative import paths), two matrix rows, one task, the fake binary's blobl body. KEEP: everything already built (the shared rule and every caller, lint's `cwd`, `cacheScope`, `readsFiles`, the GONE_FOLDER, nested-file, staleness and per-folder tests); only the live parse's temp copy and the fake changes.

## Review Triage Log

### Pass 1 (quick, 2026-12-04): high 0, medium 3, low 2, false 0, maybe-false 0

| # | Finding | Verdict | Route | Evidence / action |
|---|---------|---------|-------|-------------------|
| 1 | Live-parse cache scope: folder-less files share scope `''` though each now parses in its own folder | medium | patch | `cacheKey` (`bloblangDiagnostics.ts` L362) falls back to `''`; before the change every parse ran in the process cwd, so one scope was right; now `/x/p.yaml` and `/y/q.yaml` with the same `from` text share a result. Fix: `cacheScope: workingDirectoryFor` in `extension.ts`, with a test (two folder-less files, same text, different dirs). Includes the "no test covers the scope" finding. |
| 2 | An import error is cached as deterministic, so a created or removed `.blobl` leaves the live squiggle stale until the text changes | medium | patch | `isDeterministic` (L480) treats every `parseError` as text-only; a `failed to read import` depends on the file system. Fix: don't cache an outcome whose message is `failed to read import`. |
| 3 | GONE_FOLDER matrix row has no test | medium | patch | Matrix audit: a row with no running test counts as missing. `runProcess` → `spawnError` with the `cwdProblem` text; lint and parse need a test each. |
| 4 | 50-lint bug 67 test waits a fixed 500 ms before asserting no finding | low | patch | Can pass before the lint result lands. Fix: assert the missing-import finding first, then create the file, save, and `waitFor` the findings to clear. |
| 5 | (orchestrator) a pipeline below its workspace folder (`W/flows/p.yaml`) is not tested; every new test has the file's folder equal to the cwd chosen | low | patch | Multiroot configs are at each folder's root; the stable tests open no folder. Fix: unit test `workingDirectoryFor`: nested file with a folder → the folder root; none → the file's folder. |

### Pass 2 (quick, loop 1, 2026-12-04): high 0, medium 0, low 0, false 1, maybe-false 0

| # | Finding | Verdict | Route | Evidence / action |
|---|---------|---------|-------|-------------------|
| 1 | `rewriteImports` matches only `""` in `from """…"""` (and `from ""`), rewriting it to the working directory and producing an error the mapping lacks | false | reject | The binary itself reads both as an empty path: from the workspace folder, `blobl 'from """./flows/…"""'` and `blobl 'from ""'` fail `failed to read import: read <workspace folder>: is a directory` at 1:1, and the rewritten copies (`from "<wd>""./flows/…"""`, `from "<wd>"`) run with `--file` give the same message at 1:1 (4.120.0). No error the user's mapping lacks. |

## Verification

**Commands:**
- `npm run compile && npm run test:webview` -- expected: pass.
- `npm run compile-tests`, then `env -u WAYLAND_DISPLAY -u DISPLAY -u XDG_SESSION_TYPE ELECTRON_OZONE_PLATFORM_HINT=x11 xvfb-run -a npx vscode-test --label stable --grep "lint|Bloblang|bug 67"` -- expected: pass.
- The full stable suite twice, then `--label multiroot` -- expected: all pass. One at a time; never `--label floor`.
- `vsce package` and `check-vsix` -- expected: pass.

**Manual checks:**
- Dev host 1.143.1 started from the repo root (not the workspace folder) on `.vscode-test/story-8-12`: `flows/redpanda_to_iceberg.yaml` shows no import squiggle or problem; renaming the `.blobl` brings the error back.

### Orchestrator verification (final, 2026-12-04, after loop 1)

- `npm run compile` and `compile-tests` passed; `npm run test:webview` 523/523.
- The full stable suite twice: both clean, 2166 passing and 1 pending (14–15 min). `--label multiroot`: 16 passing. No floor run.
- `vsce package` and `check-vsix`: 71 files, 1.7 MB, no Anthropic package.
- Before loop 1, run 2 of the earlier verification failed once in `99b-cloud-metrics` setup (`setUpAccess`: `notStarted`, expected `stored`); bug 67 does not touch Cloud sign-in, and the reruns were clean.

## Manual Check

- 2026-12-04, the user, VS Code 1.143.1 dev host started from the repo root (not the workspace folder), Redpanda Connect 4.120.0 first on PATH, `.vscode-test/story-8-12/flows/redpanda_to_iceberg.yaml`:
  - first check (before loop 1): the live `from` squiggle still showed; lint was fixed. Diagnosed as `blobl --file` resolving imports against the temp file's folder (loop 1).
  - recheck after loop 1: fixed, no issues.
