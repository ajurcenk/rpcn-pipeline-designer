# Corpus sources

Every `*.yaml` in this folder is an unmodified copy of a file from the public
[`redpanda-data/connect`](https://github.com/redpanda-data/connect) repository, `config/` directory,
at tag `v4.112.0`, commit `8148f4af833a44e7d208dc1185bafaba6a6256f8`.

**License:** Apache-2.0. The repository's [`licenses/README.md`](https://github.com/redpanda-data/connect/blob/8148f4af833a44e7d208dc1185bafaba6a6256f8/licenses/README.md)
says Apache-2.0 covers the majority of the repository and the Redpanda Community License (RCL) covers
enterprise features, marked by an RCL header in the Go sources. None of these YAML files carries an
RCL header. Full text: [`licenses/Apache-2.0.txt`](https://github.com/redpanda-data/connect/blob/8148f4af833a44e7d208dc1185bafaba6a6256f8/licenses/Apache-2.0.txt).
Copyright Redpanda Data, Inc. The private docs cookbooks (`redpanda-data/rp-connect-docs`, no license)
are not used.

The `Blob` column is the git blob SHA-1. `git hash-object <file>` on the local copy reproduces it, which
proves the copy is byte-identical to upstream.

`<name>.lint/<ver>.txt` holds the recorded lint output of `<name>.yaml` for each pinned standalone version.
The corpus harness (`corpus.test.ts`, vitest, plain Node) owns these files. It builds the argv with the
extension's own builder (`buildLintArgs` in `src/core/args.ts`: `lint --deprecated --skip-env-var-check`,
absolute paths) and spawns it through the adapter's spawn site with `NO_COLOR=1`. Format:

```
# redpanda-connect <ver> (NO_COLOR=1)
# argv: redpanda-connect lint --deprecated --skip-env-var-check <CORPUS>/<name>.yaml
# exit: <code>
<stderr lines, corpus dir written as <CORPUS>/, sorted>
```

Lint checks files concurrently, so stderr lines are compared as a sorted set. Resource files are passed
with `--resources` only where this file marks a dependency: `set_grab_cache.yaml` is linted with
`--resources <CORPUS>/resources.yaml` (the harness's `RESOURCE_DEPS` map).

- `scripts/spike/fetch-binaries.sh` downloads and verifies the binaries into `.cache/redpanda-connect/<ver>/`.
- `npm run test:corpus` compares only. It fails on a differing record (naming file, version and lines), a
  `.yaml` without a record, or a record without its `.yaml` (or for an unpinned version). A missing binary
  skips that version locally and fails it in CI (`CI=true`).
- `npm run test:corpus:record` rewrites every lint and graph record and deletes orphaned ones; it needs both binaries.
- Diagnostics parity (no binary needed): every record's lines are also run through the extension's own lint pipeline (`src/core/lint.ts`). Each recorded line must become exactly one diagnostic with the same line, message and severity (`field <name> is deprecated` is a Warning, everything else an Error; a `(1,1) yaml: line N: …` syntax error belongs on line N). Lint not checking resource references is expected (no run-time check).
- Graph accuracy (no binary needed): `<name>.graph/<ver>.json` holds the extension's `PipelineModel` of
  `<name>.yaml`, built with the catalogue of that version's pinned schema recording
  (`test/fixtures/schema/`), as `JSON.stringify(model, null, 2)` plus a newline. `npm run test:corpus`
  compares it (a difference names the file and version, with a diff); record mode writes it. Before
  either, the model must be non-empty for a file the extension detects and empty for one it does not
  (the three templates record the empty model), be well formed (unique ids, parents in the model,
  children's ranges within their parents', edge ends in the model), and round-trip through `nodeAt`
  (a node's start offset gives the node, its last offset the node or a descendant). Both pinned
  versions currently record identical graphs, since their catalogue slots match. `test:corpus:record`
  needs both binaries even for a graph-only change; to re-record only the graphs, run
  `npx vitest run --config vitest.config.mts --mode record -t "graph accuracy"` (this skips the layout checks, so it does not delete orphaned graph records; the full `npm run test:corpus:record` does).
- Bloblang parity (ticket 4.12, R11, AD-21): every `mapping` / `mutation` processor that the extension's
  `bloblangProcessors` finds has at least one sample in `<name>.mapping-samples.json` beside its config, in the
  panel's own samples format (AD-22: `{"version": 1, "mappings": [{label | path, selected, samples: [{name,
  content, meta}]}]}`, linked by label, else by path). A sample carries the metadata its mapping reads
  (`@operation` in `cdc_replication`), and together the samples give an output, a `deleted()`
  (`cdc_replication` "begin", `json_contains_predicate` "woof"), and mapping errors on a bad input (`eval`
  "not json", `stateful_polling` "text id"). These samples files are written for this repository; the
  YAML stays unmodified. `<name>.bloblang/<ver>.json` holds, per pinned version, the raw output of the
  harness's own copy of the AD-21 one-message pipeline (`bloblangReference.ts`, written from AD-21, not
  the extension's `testConfig`) on every sample (`exit` and `stdout`, and with a `Config lint error` the lint findings' messages as
  `lint`, without the log's timestamp or the config path and position), and of `blobl -f` with stdin closed (`exit` and `stderr`) on each processor's source and
  on its broken variant (the source with ` +` on a new last line, since every corpus mapping parses), in
  processor order, then sample order; the temporary directory is written `<TMP>`. Record mode writes it.
  `npm run test:corpus` runs the extension's own run and parse code
  (`src/adapters/redpandaConnect/bloblangRunner.ts`) with the live binary and checks it against the record:
  output content and metadata, deleted, the mapping error's message (and line), and for the parses no
  diagnostic on exit 0, else one with `blobl`'s message (without its `failed to parse mapping: line L char
  C: ` prefix) at L and C through the processor's position map. A reference run that exited non-zero must
  give the expected message: `blobl`'s parse error (message and position, from the processor's original
  parse) for a `Config lint error` that `blobl` reports as a parse error, else an error whose message has
  the recorded lint findings (read from it the same way);
  a `blobl` failure that is not a parse error must give `blobl`'s message. Any difference fails, and the
  record's entries must be exactly the corpus's processors, samples and variants; per version, a real
  record altered in memory (content, deleted, error text, parse message, parse char) must be reported, at
  that entry only, by the same comparison. A processor with no sample, a samples entry with no processor,
  a missing record or an orphaned one fails the layout checks. The run is never compared with `blobl`
  (they differ on deleted, bad input and multi-line input, spike 4.1). Processors directly in `try`,
  `catch` and `for_each` lists (`track_benthos_downloads`' branches, `stateful_polling`'s `catch`) are
  found since 4.12 and have samples (`track_benthos_downloads` "not json" and "no assets" are further
  mapping errors); the `batch_index() != 0 { deleted() }` mapping can't delete in a one-message run. The
  deprecated `bloblang:` processor is not checked. Beside the corpus, the harness fixture
  `fixtures/bloblang_env.yaml` (written for this repository; its mapping reads the never-set
  `${RPCN_CORPUS_UNSET_4_12}`), with `fixtures/bloblang_env.mapping-samples.json` and records in
  `fixtures/bloblang_env.bloblang/<ver>.json`, makes the lint-stop and non-parse `blobl` checks run on
  both real binaries.
- The YAML and the records are checked out with LF line endings (`.gitattributes`): recorded ranges are
  offsets into the YAML as committed.

| File | Upstream path (permalink) | Kind | Constructs | Blob | Lint 4.100.0 / 4.112.0 |
|---|---|---|---|---|---|
| `joining_streams.yaml` | [config/examples/joining_streams.yaml](https://github.com/redpanda-data/connect/blob/8148f4af833a44e7d208dc1185bafaba6a6256f8/config/examples/joining_streams.yaml) | config | input `broker`, `try`, `branch`, `catch`, `cache` resource, `tests` | `6d6010141f91640a523c7f5da27bab6188306089` | exit 0 / 0 |
| `track_benthos_downloads.yaml` | [config/examples/track_benthos_downloads.yaml](https://github.com/redpanda-data/connect/blob/8148f4af833a44e7d208dc1185bafaba6a6256f8/config/examples/track_benthos_downloads.yaml) | config | `workflow`, `branch` as processor resources, `try`, `resource` processor, `metrics` | `454fdfae1fe5175e3f1ba61b8eaf4471541e5197` | exit 0 / 0 |
| `discord_bot.yaml` | [config/examples/discord_bot.yaml](https://github.com/redpanda-data/connect/blob/8148f4af833a44e7d208dc1185bafaba6a6256f8/config/examples/discord_bot.yaml) | config | `switch` processor, `try`, `catch`, cache resources | `189da8061c2a472187a6d8d0d019a3a607565726` | exit 0 / 0 |
| `stateful_polling.yaml` | [config/examples/stateful_polling.yaml](https://github.com/redpanda-data/connect/blob/8148f4af833a44e7d208dc1185bafaba6a6256f8/config/examples/stateful_polling.yaml) | config | output `broker` (`fan_out_sequential`), `catch`, multilevel cache resources | `1f357116ccd94edc4ec946387ae2bf2c0fdd8573` | exit 0 / 0 |
| `cdc_replication.yaml` | [config/examples/cdc_replication.yaml](https://github.com/redpanda-data/connect/blob/8148f4af833a44e7d208dc1185bafaba6a6256f8/config/examples/cdc_replication.yaml) | config | `switch` output with `cases[].output`, input batching processors | `1efdee4b3e9c92298b639fb4128074d33629295a` | exit 0 / 0 |
| `jira_input.yaml` | [config/examples/jira_input.yaml](https://github.com/redpanda-data/connect/blob/8148f4af833a44e7d208dc1185bafaba6a6256f8/config/examples/jira_input.yaml) | config | `${VAR:default}` interpolation, cache resource | `4cd1d8519f6f41309e383b47653d4643426473a0` | exit 0 / 0 |
| `resources.yaml` | [config/examples/resources/resources.yaml](https://github.com/redpanda-data/connect/blob/8148f4af833a44e7d208dc1185bafaba6a6256f8/config/examples/resources/resources.yaml) | resource file | `cache_resources` only (`foocache`) | `f1e8438c75d4fa5d300266d2df06e75a1de4e2d7` | exit 0 / 0 |
| `set_grab_cache.yaml` | [config/examples/resources/set_grab_cache.yaml](https://github.com/redpanda-data/connect/blob/8148f4af833a44e7d208dc1185bafaba6a6256f8/config/examples/resources/set_grab_cache.yaml) | config | references `foocache` defined only in `resources.yaml`, `tests` | `079eeb3f192084be2186346f3ae726884477f449` | exit 0 / 0 |
| `awk.yaml` | [config/test/awk.yaml](https://github.com/redpanda-data/connect/blob/8148f4af833a44e7d208dc1185bafaba6a6256f8/config/test/awk.yaml) | config | pipeline-only, `output_resources` | `8aad15c85ab7b3d4a7dbcd7687b1eefdd95746ab` | exit 0 / 0 |
| `json_contains_predicate.yaml` | [config/test/json_contains_predicate.yaml](https://github.com/redpanda-data/connect/blob/8148f4af833a44e7d208dc1185bafaba6a6256f8/config/test/json_contains_predicate.yaml) | config | `processor_resources` only, `tests` | `dc757c97a2e23b83a1a51b27ec7b09d566fe50cc` | exit 0 / 0 |
| `deduplicate.yaml` | [config/test/deduplicate.yaml](https://github.com/redpanda-data/connect/blob/8148f4af833a44e7d208dc1185bafaba6a6256f8/config/test/deduplicate.yaml) | config | `dedupe` with cache resource, `tests` | `5cd86f566d40cf6d46a56978d8552d3af0c9afbe` | exit 0 / 0 |
| `eval.yaml` | [config/rag/eval.yaml](https://github.com/redpanda-data/connect/blob/8148f4af833a44e7d208dc1185bafaba6a6256f8/config/rag/eval.yaml) | config | `workflow`, nested `branch`, `while`, `${VAR}` without default | `b565b9c961ff091997982d6c56897c7e8b50f127` | exit 1 / 1 (`field location is required`) |
| `processor_hydration.yaml` | [config/template_examples/processor_hydration.yaml](https://github.com/redpanda-data/connect/blob/8148f4af833a44e7d208dc1185bafaba6a6256f8/config/template_examples/processor_hydration.yaml) | template | template whose `tests` expand to `try` / `branch` / cache `resource` | `fc78937eb2b37bad75657e110d365799142c6597` | exit 1 / 1 (not a config) |
| `processor_log_and_drop.yaml` | [config/template_examples/processor_log_and_drop.yaml](https://github.com/redpanda-data/connect/blob/8148f4af833a44e7d208dc1185bafaba6a6256f8/config/template_examples/processor_log_and_drop.yaml) | template | template expanding to `catch` | `849eaed4791f7a19f7c3c4eb782964c8e7e15718` | exit 1 / 1 (not a config) |
| `input_sqs_example.yaml` | [config/template_examples/input_sqs_example.yaml](https://github.com/redpanda-data/connect/blob/8148f4af833a44e7d208dc1185bafaba6a6256f8/config/template_examples/input_sqs_example.yaml) | template | template expanding to input `broker` | `d86db8bc37a93995b55aafd80050f4a86a6b153d` | exit 1 / 1 (not a config) |

Construct coverage: `switch` (processor: discord_bot; output: cdc_replication), `branch` (joining_streams,
track_benthos_downloads, eval), `workflow` (track_benthos_downloads, eval), `try`/`catch` (joining_streams,
discord_bot, stateful_polling), brokers (input: joining_streams; output: stateful_polling), resources
(cache, processor and output resources in nine files, plus the separate resource file `resources.yaml`).

The three `template` files are Redpanda Connect templates, not configs. `lint` rejects them and
`template lint` accepts them (see the spike 1.1 findings). They stay in the corpus as negative inputs for
file detection.

## Hand-written fixtures

`fixtures/` holds inputs written for the spike 1.1 CLI matrix (invalid field, nested invalid field,
missing required field, YAML syntax error, env var with and without default plus a dotenv file,
deprecated field, resource reference plus its resource file, and a long-running `generate` config for
Run + Stop). They are original to this repository (Apache-2.0) and are not copied from anywhere.

- Unit test output (epic 9, story 1, AD-27): the harness fixtures `fixtures/unit_tests.yaml` (with
  `fixtures/unit_tests_benthos_test.yaml` beside it and its own `tests:`, which the binary does not run while the
  test file is there) and `fixtures/unit_tests_inline.yaml` (its own `tests:` only), written for this repository,
  each with a passing and a failing case, are run with `test --verbose` (the extension's `buildTestArgs`, the
  corpus as working directory). `fixtures/<name>.test/<ver>.txt` holds the lint record's three header lines, then
  the output verbatim (stdout, then stderr; ANSI codes kept, not sorted). Compare mode runs them again and compares
  the text exactly; without a binary each record is read by the extension's `src/core/testOutput.ts` with the
  cases of `src/core/testCases.ts` and must give each case's recorded outcome (the harness's `UNIT_TEST_FIXTURES`).
  Both pinned versions print the same text. Story 9.3 adds `fixtures/unit_test_failures.yaml` (written for this
  repository; its own `tests:`: one passing case and one failing per condition kind, `json_equals`, `json_contains`,
  `content_equals`, `metadata_equals` and `bloblang`), recorded the same way in `fixtures/unit_test_failures.test/`;
  its record is read for the failure diff (the colours of a changed value, a key only in expected and one only in
  actual). Both pinned versions print the same text (probed 2026-12-10).
