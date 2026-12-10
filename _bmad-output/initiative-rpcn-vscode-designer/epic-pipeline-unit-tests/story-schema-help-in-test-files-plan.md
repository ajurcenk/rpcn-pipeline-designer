---
title: 'Schema help in test files'
type: 'feature'
ticket: '4'
created: '2026-12-10'
status: 'built'
baseline_revision: 'd5af7f9ee823925c9744afb505f729810f6e4ea2'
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

**Problem:** A standalone `<name>_benthos_test.yaml` holds only `tests:`, so detection (AD-18) does not see it and it gets no completion, hover or validation; and a broad `redpandaConnect.filePatterns` (or Show graph) can make it a pipeline, with lint, graph and Run that do not apply.

**Approach:** Detection gains a test-file kind, by name only, that is never a pipeline; the Red Hat contributor (AD-11) serves test files a schema of the binary's own `tests` part, so completion, hover and validation work in them.

## Boundaries & Constraints

**Always:** A test file is `<name>_benthos_test.yaml`/`.yml` (`src/core/testCases.ts` `isTestFile`, 9.1); the name wins over `filePatterns` and Show graph's mark. `isDetected` stays "a pipeline/config" so every consumer that keys off it (lint, gap completion, snippets, Bloblang features, graph, Run and its context keys, unset variables, env hover, environment view, Cloud, metrics) leaves test files alone without its own change. The test-file schema is `{$schema, properties: {tests: <the transformed tests part>}, additionalProperties: false}` from AD-10's cached, transformed schema (same hash, a second URI in the `rpcn-schema` scheme); hover text comes from the binary's docs (`list --format json-full`, `config` → `tests` and its children), as `mergeDocs` does for config fields. A config's own inline `tests:` keeps the config schema, as today.

**Never:** No hand-written descriptions; no content-only test-file detection; no change to 9.1's discovery or runs; no Bloblang features inside a test file's `bloblang:` conditions (later work).

## Decisions (the user, 2026-12-10)

- **Test files by name only** (`<name>_benthos_test.yaml`/`.yml`), the name `rpk connect test` and the Testing view use; it wins over `filePatterns` and Show graph.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| COMPLETE | in `orders_benthos_test.yaml`, under a case | completion offers `name`, `target_processors`, `mocks`, `input_batch`, `output_batches`, …; under an `output_batches` message, the 9 conditions (`json_equals`, `bloblang`, …) | No error expected |
| HOVER | hover on `target_processors`, `output_batches`, `json_equals` | the binary's description of that key | a key the docs do not describe: no text |
| UNKNOWN_KEY | a case with `bogus: 2`, a condition `json_equal:` | a Red Hat schema diagnostic on that key | No error expected |
| NOT_PIPELINE | the test file open | no lint diagnostics, no graph auto-open, no Run or Show graph button, no gap completion or snippets, not in `redpandaConnect.detectedPaths` | No error expected |
| PATTERN | `redpandaConnect.filePatterns: ["**/*.yaml"]` | the test file is still a test file (test schema, NOT_PIPELINE) | No error expected |
| SHOW_GRAPH | Show graph run on a test file | it is not marked a config (refused or no effect) | No error expected |
| INLINE | a config with its own `tests:` | the config schema, as today (its `tests` keys complete) | No error expected |
| PLAIN_YAML | `my_test.yaml` holding only `tests:` | not a test file, not a config: no schema | No error expected |
| RENAME | `x.yaml` renamed to `x_benthos_test.yaml` (or back) | its kind follows the new name | No error expected |
| NO_BINARY | no schema snapshot | no schema for test files either, as for configs | No error expected |

</frozen-after-approval>

## Code Map

- `src/core/detection.ts` -- `DETECTION_KEYS` L16-26, `detect` L73 (`matchedByPattern || isRedpandaConnectConfig`): a test-file name is never a config (pure; take `isTestFile` from `src/core/testCases.ts` L25, `TEST_FILE_NAME` L19).
- `src/adapters/vscode/detection.ts` -- `DetectionRegistry`: `entries` (open YAML docs), `marked`/`markDetected` (Show graph: `src/adapters/graphPanel/panels.ts` L545, L734), `patternMatches`, `isDetected`, `detectedUris`, `has`, `onDidChangeDetection` (fires on a flip). Add `isTestFile(uri)` (an open YAML doc whose name is a test file) and keep `isDetected` false for it, whatever the pattern or mark; a rename re-evaluates (the doc reopens under the new URI).
- `src/adapters/redhatYaml/contributor.ts` -- scheme L19, `schemaUriFor` L45 (`rpcn-schema://schema/<hash>.json`), `requestSchema` L57 (snapshot + `isDetected`), `requestSchemaContent` L68 (ignores the URI, one cached string): add a test-file URI (`rpcn-schema://tests/<hash>.json`) for `isTestFile`, and branch on the URI path with a second cached string.
- `src/core/schema.ts` -- `TRANSFORM_VERSION` L33 (bump: the transform output changes if `mergeDocs` is extended), `transformSchema` L117, `mergeDocs` L201 (root fields L202-204): make sure the `tests` subtree gets its children's `markdownDescription` from json-full's `config` → `tests` (`children`, nested `input_batch`/`output_batches` children); add a pure `testFileSchema(transformed)` builder (`{$schema, properties: {tests}, additionalProperties: false}`; the tests part has no `$ref`, probed 4.100.0 and 4.112.0; its items already have `additionalProperties: false`).
- `src/adapters/redpandaConnect/schema.ts` -- `SchemaStore` (the cached file; transform at L266): unchanged unless the builder needs it.
- Consumers keyed on `isDetected` (no change needed, verify in tests): lint `src/adapters/vscode/diagnostics.ts` L142-348, gap completion `completion.ts:21`, snippets `snippets.ts:19-20`, Bloblang `bloblang.ts:40`, `bloblangDiagnostics.ts` L159/L227, lenses, graph auto-open `graphPanel/panels.ts:406`, Run `run.ts` L317/L422/L720/L723 (`package.json` L627-652 `detectedPaths`), `unsetVariables.ts`, `envHover.ts:93`, `environmentView.ts`, Cloud, metrics `extension.ts:373`.
- Tests: unit `src/test/core/detection.test.ts`, `src/test/adapters/redhatYaml/contributor.test.ts`, `src/test/core/schema.test.ts` (the tests subtree's descriptions; the builder), fakes `src/test/helpers/fakeRegistry.ts`, `schemas.ts`; integration `src/test/integration/schemaHarness.ts` (`openYaml` L41, `completionLabels` L50, `hoverText` L56, `useSchemaBinary` L89) in a new block of `10-schema.ts` (its NOT_DETECTED pattern L36-45, Red Hat diagnostics wait L82-83, detection flips L137-142).
- Docs: architecture AD-11 (L121/L125: a test-file clause) and AD-18 (L183-187: the test-file kind, wins over patterns and marks), README "Schema" L56, "Which files are Redpanda Connect configs" L62, "Unit tests" L98, `package.json` `filePatterns` description L50-56, `EXPERIENCE.md` L29/L39/L82, CHANGELOG.

## Tasks & Acceptance

**Execution:**
- [x] `src/core/detection.ts`, `src/core/schema.ts` -- a test-file name is never a config; the tests subtree's docs; `testFileSchema` -- NOT_PIPELINE, PATTERN, HOVER, UNKNOWN_KEY
- [x] `src/adapters/vscode/detection.ts` -- `isTestFile`, patterns and marks never make a test file a config -- PATTERN, SHOW_GRAPH, RENAME, PLAIN_YAML
- [x] `src/adapters/redhatYaml/contributor.ts` -- the second URI and content -- COMPLETE, HOVER, UNKNOWN_KEY, NO_BINARY, INLINE
- [x] tests: unit (detection, schema, contributor), integration (each row)
- [x] docs: AD-11, AD-18, README, `package.json` description, EXPERIENCE.md, CHANGELOG

**Acceptance Criteria:**
- Given `orders_benthos_test.yaml` open, when the user types and hovers, then completion offers the case keys and conditions, hover shows their descriptions, an unknown key is flagged, and no lint, graph or Run appears for the file.

## Implementation Notes

- `mergeDocs` needed no change: the root-field pass already applies json-full's `config` → `tests` docs down the `tests` subtree (case keys, `input_batch(es)` messages, all 9 `output_batches` conditions), checked on 4.100.0 and 4.112.0 in `schema.test.ts`. So the transform output is unchanged and `TRANSFORM_VERSION` stays 6 (the plan bumps it only if `mergeDocs` is extended).
- `detect(text, matchedByPattern, filePath?)`: a test-file name returns false first. The registry passes `doc.uri.path`; `bloblImporters.ts` passes `uri.path` too for consistency.
- `DetectionRegistry.isTestFile(uri)` is a set of open YAML test-file URIs (dropped on close or a language change away from YAML). `markDetected` ignores a test-file URI, open or not, so a mark never makes one a config.
- SHOW_GRAPH: `GraphPanels.show` refuses a test file (logs `Show graph: <file> is a unit test file, not a pipeline.`, returns undefined) rather than opening a graph for an undetected file.
- The test-file schema is served under `rpcn-schema://tests/<hash>.json`; `requestSchemaContent` branches on the URI authority, with its own per-snapshot cached string.
- Verification: the plan's `--grep` alone skips the activating `HAPPY_PATH` test, so every schema suite fails with "Extension ... not activated"; run it as `--grep "HAPPY_PATH|schema|detection|contributor|Pipeline test cases|Schema help"`. The registry's unit suite is titled `DetectionRegistry` (not matched by `detection`), run with `--grep "HAPPY_PATH|DetectionRegistry|Graph|graph"`.
- NO_BINARY is covered by the contributor unit test (no snapshot: no URI for a test file, `{}` content), not by an integration test.

## Plan Change Log

## Review Triage Log

### Pass 1 (Quick lens, 2026-12-10): medium 2, low 3, false 0, maybe-false 0

| # | Finding | Verdict | Evidence | Route |
|---|---------|---------|----------|-------|
| 1 | `graphPanel/panels.ts` ~L537-548: a config with an open graph renamed or saved as `x_benthos_test.yaml` keeps its graph on the test file, with no Hide graph button | medium | the move sets `graph.uri = to` and calls `markDetected(to)`, which now ignores test files; the guard covers `show()` only; breaks NOT_PIPELINE and RENAME | patch: close the graph on a rename onto a test-file name |
| 2 | `10-schema.ts` NOT_PIPELINE/PATTERN: the no-graph check cannot fail | medium | `index.test.ts:36` sets `autoOpenGraph` false for the run, and the file opens before the pattern is set; a matrix row untested | patch: auto-open on, a config as positive control |
| 3 | `10-schema.ts`: no gap completion, snippets or Run/Show graph context asserted for a test file | low | NOT_PIPELINE lists them; only lint, `detectedUris` and the graph are checked | patch: assert them |
| 4 | `10-schema.ts` HOVER: the `json_equals` needle `JSON` matches any JSON-ish text | low | the other two needles are specific; a direct correction | patch |
| 5 | `README.md` "Pipeline graph": "renaming the file keeps its graph" contradicts a rename onto a test-file name | low | tied to 1; one sentence | patch |

## Verification

**Commands:**
- `npm run compile && npm run test:webview && npm run test:corpus` -- expected: pass.
- `npm run compile-tests`, then `env -u WAYLAND_DISPLAY -u DISPLAY -u XDG_SESSION_TYPE ELECTRON_OZONE_PLATFORM_HINT=x11 xvfb-run -a npx vscode-test --label stable --grep "schema|detection|contributor|Pipeline test cases"` -- expected: pass.
- The full stable suite twice, then `--label multiroot`, one at a time; never `--label floor`. `vsce package` and `check:vsix -- --vsix <file>`.

**Manual checks:**
- Dev host 1.143.1, `flows/story73/orders_benthos_test.yaml`: completion of case keys and conditions, hover descriptions, a misspelt key flagged, no Run/Show graph button and no lint for it.

### Orchestrator verification (final, 2026-12-10)

- `npm run compile` and `compile-tests` passed; `npm run test:webview` 539/539; `npm run test:corpus` 194/194.
- After the review patches, the full stable suite twice: 2321 passing, 1 pending, 0 failing each (16 min); `--label multiroot`: 19 passing. No floor run.
- `vsce package` and `check:vsix`: 72 files, 1.7 MB, no Anthropic package; the development bundle rebuilt afterwards for the dev host.
- The Verification grep needs `HAPPY_PATH|` in front (the activation test), as the Implementation Notes say.

## Manual Check

- 2026-12-10, the user, VS Code 1.143.1 dev host, `.vscode-test/story-8-12/flows/story73/orders_benthos_test.yaml`: completion of the case keys and the conditions, hover descriptions from the binary, an unknown key flagged, no Run, Show graph, graph or lint for the test file, and `orders.yaml` unchanged as a pipeline: tested, no issues.
