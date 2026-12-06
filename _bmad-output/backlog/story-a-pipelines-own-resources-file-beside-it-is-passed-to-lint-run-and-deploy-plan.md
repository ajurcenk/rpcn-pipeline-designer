---
title: 'A pipeline''s own resources file beside it is passed to lint, Run and Deploy'
type: 'feature'
ticket: '71'
created: '2026-12-05'
status: 'built'
baseline_revision: 'b59ccaa237a0938adad42c2d44ab1c52028bd9d5'
route: 'full'
route_source: 'auto'
review: 'thorough'
review_source: 'pinned'
lenses_ran: ['quick']
review_loop_iteration: 0
context:
  - '{project-root}/_bmad-output/backlog/story-a-pipelines-own-resources-file-beside-it-is-passed-to-lint-run-and-deploy.md'
  - '{project-root}/assets/rpcn-skills/skills/rpcn-author/references/pipeline-files.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** rpcn-author keeps a pipeline's resources in `<dir>/<name>.resources.yaml` beside it, but lint, Run and Deploy pass only the `redpandaConnect.resourceFiles` setting's files, so such a pipeline lints clean, fails when run, and deploys without its resources.

**Approach:** Where the resource list is built for a pipeline, append its own sibling `<name>.resources.yaml` (`.resources.yml` for a `.yml` pipeline) when that file exists, after the setting's files and deduplicated; every consumer (lint, Run, the unset-variable checks, the pre-deploy lint, the Deploy merge) gets it from there.

## Boundaries & Constraints

**Always:** The setting's files keep their order, globs and errors and come first. A file is passed once, even when the setting (or a glob in it) already names it. Only the pipeline's own file is added, and only when it exists on disk. A file whose name ends `.resources.yaml`/`.yml` never adds a file for itself. No pipeline, untitled document or non-`file:` URI: the list is exactly today's.

**Never:** No change to detection (a `*.resources.yaml` is still detected and linted as a config), the env file, `.blobl` imports and the working-directory rule (bug 67), the Bloblang test runs (which pass no `--resources`), or any new UI.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| OWN_FILE | `flows/p.yaml` with `flows/p.resources.yaml`, no setting | lint and Run get `--resources <abs>/flows/p.resources.yaml` | No error expected |
| YML | `flows/p.yml` with `flows/p.resources.yml` | the `.yml` sibling is passed | No error expected |
| WITH_SETTING | the setting names `a.yaml` and a glob | `a.yaml`, the glob's files, then the own file | the setting's errors as today |
| DUPLICATE | the setting (or a glob in it) already names the own file | passed once, in the setting's place | No error expected |
| NONE | no sibling file | arguments exactly as today | No error expected |
| SELF | the open file is `p.resources.yaml` | nothing added for it | No error expected |
| UNTITLED | an untitled or non-`file:` document | nothing added | No error expected |
| DEPLOY | Deploy of `flows/p.yaml` | the pre-deploy lint passes the file, and the sent config merges its resources | as for a setting's file |
| UNSET_VARS | the own file uses `${VAR}` unset | the unset-variable checks before Run name it, as for a setting's file | as today |

## Decisions (the user, 2026-12-05)

- **One plan** (about 1,800 tokens, kept).
- **Own file only:** only `<name>.resources.yaml` (`.resources.yml`) beside the pipeline; a shared `resources.yaml` still goes in `redpandaConnect.resourceFiles`.
- **No new UI:** the Output channel's lint and Run command lines show the `--resources` file.

</frozen-after-approval>

## Code Map

- `src/adapters/redpandaConnect/args.ts` -- `ArgsEnvironment` (L34-58) has no pipeline path; `defaultArgsEnvironment(resource?)` (L123-146) gets the pipeline's URI (used only for settings and folders); `buildLintCommand`/`buildRunCommand` (L68-77, `targetUri` L80); `commandSettings` (L89) → `resolveArgsFiles` (L178) → `resolveResourceFiles` (L192-202). Hook: an optional own-file field set by `defaultArgsEnvironment` (a `file:` `.yaml`/`.yml` not ending `.resources`, its sibling existing) and appended by `resolveResourceFiles`; the module header (L4-5, L8: "never checks whether files exist") is amended.
- `src/core/args.ts` -- `fileFlags` (L112-125) dedupes, first occurrence wins, order kept; the `resourceFiles` field (~L32). A glob that also matches the own file is not caught there; dedupe after expansion (`src/adapters/redpandaConnect/resourceGlob.ts`).
- Consumers (all through the hook): lint on save (`extension.ts` L302-304 → `lint.ts` L33-40), Run (`run.ts` L482), unset variables (`extension.ts` L441-444, `unsetVariables.ts` L114-117), the pre-deploy lint (`extension.ts` L470), the Deploy merge (`extension.ts` L474-483, already a `Set` that drops the config itself → `cloudView.ts`, `cloudShared.ts` L463-500, `src/core/cloudResources.ts`). Not affected: Bloblang test runs (`bloblang.ts` L118), the license check, graph, env view, assistant, design links. `assistantStage.ts` L47 is the naming reference.
- Detection: `src/core/detection.ts` L15-26 (`*_resources` keys detect a resources file as a config); comments at `core/detection.ts` L9 and `adapters/vscode/detection.ts` L6-7.
- Tests: unit `src/test/adapters/redpandaConnect/args.test.ts` (suite L46), `src/test/core/args.test.ts`, `resourceGlob.test.ts`, `lint.test.ts`, `src/test/core/cloudResources.test.ts`; integration `60-run.ts` L635-660 (`--resources` in `eventLines()`), `96-cloud.ts` L2113-2200 (`withResourceFiles`), `50-lint.ts` (no `--resources` assertion yet); fake binary `src/test/helpers/fakeBinary.ts`.
- Docs: architecture AD-9 (L109: "`--resources` from the `redpandaConnect.resourceFiles` setting only (no automatic resource-file detection)") and AD-18 (L187: "Resource files are not detected automatically"); README L64, L82, L86, L124, the settings table L238; `package.json` `redpandaConnect.resourceFiles` description (L57-63); the code comments above, `extension.ts` L473, `cloudShared.ts` L463.

## Tasks & Acceptance

**Execution:**
- [ ] `src/adapters/redpandaConnect/args.ts` (and `resourceGlob.ts` if needed) -- the own-file field, set from the pipeline's URI, appended after the setting's files, deduplicated after glob expansion -- OWN_FILE, YML, WITH_SETTING, DUPLICATE, NONE, SELF, UNTITLED
- [ ] unit tests in `args.test.ts`, `resourceGlob.test.ts`, `lint.test.ts`, `cloudResources.test.ts` -- every matrix row
- [ ] integration: `50-lint.ts` (lint passes it), `60-run.ts` (Run passes it, the unset-variable check names its `${VAR}`), `96-cloud.ts` (the pre-deploy lint and the merged sent config, no setting) -- OWN_FILE, UNSET_VARS, DEPLOY
- [ ] docs: AD-9 and AD-18 amended in one line each, README (L64, L82, L86, L124, L238), the setting's `package.json` description, the code comments, `CHANGELOG.md` (one Added line)

**Acceptance Criteria:**
- Given the existing args, lint, Run, cloud and multiroot suites, when they run, then they pass unchanged.

## Implementation Notes

- The own file is set by `pipelineArgsEnvironment(resource)` (`defaultArgsEnvironment` plus `ownResourceFile`), not inside `defaultArgsEnvironment` itself: the Bloblang test run (`bloblang.ts` L118) and the license check (`environmentView.ts` L1174) build their `run` from `defaultArgsEnvironment` and do pass the setting's `--resources` today, so setting the field there would have changed them (a Never). Lint and Run (the builders' default), the unset-variable checks and the Deploy merge (`extension.ts`) use `pipelineArgsEnvironment`.
- `ownResourceFileOf(fsPath, exists)` derives and checks the sibling; `resolveResourceFiles` appends it unless a setting entry, expanded with `expandResourceEntry`, already names it (so a glob is caught; `resourceGlob.ts` unchanged).
- The binary reads every `--resources` entry as a glob, so an own path holding `*`, `?` or `[` is passed escaped on POSIX (`escapeGlob`); on Windows (no escape) such a path is not added.
- Lint with several targets takes the first target's own file (lint on save and the pre-deploy lint pass one).

## Plan Change Log

## Review Triage Log

### Pass 1 (quick, 2026-12-05): high 0, medium 0, low 3, false 0, maybe-false 0

| # | Finding | Verdict | Route | Evidence / action |
|---|---------|---------|-------|-------------------|
| 1 | `ownEntry`'s duplicate check compares paths case-sensitively; on Windows `Uri.fsPath`'s lowercased drive letter misses an absolute or `~/` setting entry naming the same file, so it is passed twice and the Deploy merge refuses a label defined twice | low | patch | Windows is not supported yet (backlog story 1), so users do not meet it today; the fix is one comparison (case-insensitive on `win32`). |
| 2 | `ownEntry` escapes only when the path holds `*?[`, but `escapeGlob` (and Go's `filepath.Glob` on POSIX) also treat `\` as a metacharacter; a POSIX path with a backslash is passed unescaped | low | patch | `src/core/args.ts` L69-71; direct correction (include `\` off Windows). |
| 3 | `ownResourceFileOf` uses `fs.existsSync`, which accepts a directory named `p.resources.yaml` | low | patch | Plan: "only when it exists on disk" as a file; direct correction (`isFile()`), with a test. |

## Verification

**Commands:**
- `npm run compile && npm run test:webview` -- expected: pass.
- `npm run compile-tests`, then `env -u WAYLAND_DISPLAY -u DISPLAY -u XDG_SESSION_TYPE ELECTRON_OZONE_PLATFORM_HINT=x11 xvfb-run -a npx vscode-test --label stable --grep "tracer path|args|lint|Run|Cloud|story 71"` -- expected: pass.
- The full stable suite twice, then `--label multiroot` -- all pass; one at a time; never `--label floor`.
- `vsce package` and `check-vsix` -- expected: pass.

**Manual checks:**
- Dev host 1.143.1 on `.vscode-test/story-8-12`, `flows/redpanda_to_iceberg.yaml` with no `redpandaConnect.resourceFiles`: the Output channel's lint and Run command lines show `--resources …/flows/redpanda_to_iceberg.resources.yaml`.

### Orchestrator verification (final, 2026-12-05)

- `npm run compile` and `compile-tests` passed; `npm run test:webview` 527/527.
- The full stable suite twice: both clean, 2216 passing and 1 pending. `--label multiroot`: 16 passing. No floor run.
- `vsce package` and `check-vsix`: 72 files, 1.71 MB, no Anthropic package.

## Manual Check

- 2026-12-05, the user, VS Code 1.143.1 dev host, Redpanda Connect 4.120.0, `.vscode-test/story-8-12/flows/redpanda_to_iceberg.yaml` with no `redpandaConnect.resourceFiles`: Start Pipeline passes `--resources …/flows/redpanda_to_iceberg.resources.yaml` once, lint on save, and the resources file itself: tested, no issues.
