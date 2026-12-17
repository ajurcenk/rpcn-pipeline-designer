---
title: 'Live-data feature tools: metrics'
type: 'feature'
ticket: '17'
created: '2026-12-16'
status: 'built'
baseline_revision: '2f92f4667d57e740d22ea24dd06d353388c808b8'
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

**Problem:** 8.8 gave the assistant the pipeline model, problems, env names and the Cloud cache, but not what a pipeline is doing. It cannot see a running pipeline's figures or its slowest component, so the user has to copy them from the Pipeline Metrics tab.

**Approach:** Add one read-only tool, `mcp__rpcn__metrics`, beside 8.8's four on the in-process `rpcn` server. It reuses 8.8's port (`FeatureData`), envelope, mask-then-clip, and summaries. It takes either `file` (a local run) or `pipeline` (a Cloud pipeline id from the Cloud view's cache).

## Decisions

- **The user, 2026-12-15:** the result is 8.8's `{schema:1, ok, tool, data, errors:[]}` JSON.
- **The user, 2026-12-16:** 8.17 is metrics only. Recent log errors are 8.18.

## Boundaries & Constraints

**Always:**
- **Arguments.** Exactly one of:
  - `file`: 8.8's workspace-only check;
  - `pipeline`: an id the Cloud view's cache holds.

  Both, or neither, gets a usage envelope, and nothing is read.
- **Read-only, no UI.** No run, deploy, connect, access set-up, prompt, tab or picker. A missing state gives `ok:true` with `data.note` naming what to do:
  - not running: "run it, then ask again";
  - not served: the config's `metrics` is not `prometheus`;
  - not connected;
  - not in the cache: "expand its cluster in the Cloud view";
  - no metrics access: "Set up metrics access… in the Cloud view".
- **Local.**
  - Subscribe to the file's `MetricsFeeds` feed as a visible subscriber, until it has a `metricsSummary`. That is at once when a tab already shows it, otherwise at the second reading, about 2 s.
  - Also stop at a terminal state (`notRunning`, `notServed`, `unreachable`), or after 6 s.
  - Dispose the subscription in a `finally`. Never `bindCloud` a file's feed.
- **Cloud.**
  - Never touch a file's feed, so an open tab keeps what it reads.
  - Build the pipeline's own source from the held metrics access; with no access, return the note.
  - Read it twice, 5 s apart (the Cloud floor). Compute `figures`, `metricRows` and `metricsSummary` on the model built from the pipeline's deployed `configYaml`.
  - Stop within 15 s.
- **Result.**
  - **Rows:** for each component, its YAML path, label, in/s, out/s, errors/s, p50 and p99 (ms), and share. At most 50 rows, slowest first.
  - **Summary:** the slowest component (name, path, share, p50), the input and output rates, the gap, and the errors.
  - **Times:** `readAt`, plus `intervalMs` for local.
  - **Figures** are numbers and not marked untrusted. Every text is masked.
- **Step row.** "Reading metrics · slowest: <name>", or the note's first clause.

**Never:** opening the Metrics tab; a prompt; changing an open tab's feed or binding; leaving a subscription or a Cloud source open; editing `assets/rpcn-skills`.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected |
|---|---|---|
| OFFERED | First request | `mcp__rpcn__metrics` beside 8.8's four |
| ARGS | `{file, pipeline}` or `{}` | Usage envelope; isError; nothing read |
| LOCAL | `{file}` running, fake metrics served | Rows and the slowest; the subscription disposed afterwards |
| IDLE | `{file}` not running | note "not running"; no feed left subscribed |
| NOT_SERVED | `{file}` running, `metrics` not prometheus | note naming the `metrics` setting |
| TAB_KEEPS | A Cloud pipeline's Metrics tab open on a file, then `metrics {file}` | The tab's binding and readings are unchanged |
| CLOUD | `{pipeline}` with metrics access, fake Cloud metrics | Rows and the slowest from two reads |
| NO_ACCESS | `{pipeline}` without metrics access | note naming Set up metrics access…; no prompt |
| NOT_IN_CACHE | `{pipeline:"nope"}` | note "not in the Cloud view's list" |
| LEAK | The key or the metrics password in an error text | Masked |

</frozen-after-approval>

## Code Map

- **Tool layer.** `src/adapters/assistant/featureTools.ts` (8.8):
  - add the spec to `FEATURE_TOOLS`, and `metrics(target)` to `FeatureData`;
  - shape it with `clip` (masks, then cuts), `featureEnvelope` and `featureSummary`;
  - `callFeatureTool` takes the `file`-or-`pipeline` argument.
  - Registration (`agentSdkHost.ts`) and the step rows (`events.ts`, `featureToolOf`, `STEP_SUMMARISERS`) follow from the table.
- **Port.** `src/adapters/vscode/assistantFeatures.ts` gets a `metrics` option (`MetricsFeeds`) and the Cloud builder below. It is wired in `extension.ts` `assistantFeatures({...})`.
  - **Feed:** `MetricsFeeds.subscribe(uri, l, true)` (`metricsFeed.ts:990`); `feed.update` (:288) is current at once; `configOf(uri)` (:1012) gives `{model, paths, metricsType}`.
  - **Timing:** reads every 2 s (`METRICS_INTERVAL_MS` :56). The first reading has `null` rates (`core/metrics.ts:235`, `seconds = 0`). The terminal states are at :544-582.
  - **Rows:** `metricRows`, `metricsSummary` (`core/metrics.ts:401`) and `yamlPathOf` (:422), as `metricsPanel.ts:739`.
- **Cloud source.**
  - A new public, non-UI `CloudMetricsAccess.sourceFor(cluster, pipeline)` returns `undefined` with no held access (`accessOf` :163, `readAccess` :143). Otherwise it is `cloudMetricsSource(url, user, password, pipelineId, {timeoutMs})`, as the private `binding` (`cloudMetrics.ts:390`).
  - CloudView exposes it as `cloudMetricsSourceOf(pipelineId)` over `pipelineById` (:1421), `clusterById` (:1031) and `prometheusUrlOf` (:1024).
  - The model is `buildPipelineModel(parseYaml(configYaml), …)` plus `componentPaths` (`graph.ts:126`).
  - The rates take two readings: use the source's own reads with a `delayMs` seam for tests.
- **Tests.**
  - **Unit:** `src/test/adapters/assistant/featureTools.test.ts`, with a fake port. Covers ARGS, the shaping, the caps (50 rows, slowest first), each note, LEAK and the summary.
  - **Integration:** `src/test/integration/suites/99c-assistant.ts`.
    - **Local:** `writeFakeBinary` + `connectScript`, `api().metrics.setSourceFactory(FakeMetrics.factory)` and `serve(port, connectText(...))`, as `98-metrics.ts:97-110`. Assert that the feed has no subscriber after the call.
    - **Cloud:** `FakeCloud({clusters:[{prometheus:true,…}]})` with `metricsBody` (`fakeCloud.ts:618`), `storeAsAnotherWindow(metricsAccessKey(id), …)` (`99-metrics-access.ts:340`), and 8.8's connect test (:3994-4066).
    - **TAB_KEEPS:** `99b-cloud-metrics.ts:162-217`.

## Tasks & Acceptance

**Execution:**
- [x] `featureTools.ts` + unit tests -- the spec, the port method, the argument check, the shaping, the summary.
- [x] `cloudMetrics.ts`, `cloudView.ts` -- the non-UI Cloud source builder.
- [x] `assistantFeatures.ts`, `extension.ts` -- the port method: feed subscribe and dispose; two Cloud reads.
- [x] `99c-assistant.ts` -- OFFERED and each Matrix row through the fake model.
- [x] `README.md`, `CHANGELOG.md`, `EXPERIENCE.md` -- the tool.

**Acceptance Criteria:**
- Given a fake-model run on a running file with fake metrics, when the model calls `mcp__rpcn__metrics`, then no card appears, the row reads "Reading metrics · slowest: <name>", and the feed has no subscriber left.
- Given any call, when it ends (result, error or timeout), then no subscription or Cloud source it made is left open.

## Implementation Notes

- **A file whose feed is bound to a Cloud pipeline** (TAB_KEEPS) is not subscribed at all: the tool returns a note naming that pipeline's id ("Bound to the Cloud: … ask with pipeline <id>"). Subscribing would have brought a Cloud read forward on a hidden tab and returned Cloud figures as the file's local run. The binding and readings stay as they were.
- **The Cloud floor is shared** with the tabs' feeds: each of the tool's two reads waits for `MetricsFeeds.lastCloudReadOf(cluster) + gap` and marks `cloudReadStarted`. The gap is `cloudGapMs` (default: the feeds' `cloudTiming.minGapMs`, 5 s), which is the test seam (the suite shortens `cloudTiming`).
- **`sourceFor`** builds a fresh `cloudMetricsSource` each call (never a tab's), from the access held now only (`accessOf`); no `readAccess`, so no secret-storage read. A read still in flight when the 15 s deadline aborts ends at its own timeout.
- **Extra states** beyond the plan's: `stopped` counts as not running; one reading only returns its rows with a note ("One reading only…"); no reading within 6 s, a refused Cloud read, no Prometheus endpoint and a timeout each have their own note. Error texts sit under `data.untrusted`, as 8.8's.
- **Rows** are sorted by share (largest first, the slowest mark on a tie), the rest in config order; ms rounded to 3 decimals, rates to 3, shares to 4. Cloud results carry `pipelineId` and `pipeline: {name, cluster}`, local ones `file` and `intervalMs`.
- `withTestingBinary` (99c) takes an optional `run` script for the local run.

## Plan Change Log

- **2026-12-16, split at planning (the user).** The first draft covered `metrics` and `log_errors`, about 2,100 tokens; `log_errors` moved to 8.18. 8.18's planning should start from this record of the draft's log part:
  - **Cloud:** a non-UI `CloudLogs.readerFor(cluster)` (`undefined` without held access, `readLogAccess`), built like `logSource` (`cloudLogs.ts:363`). It loops `LogReader.range(pipelineId, from, to, onRecords, signal)` (`logReader.ts:126`) newest window first, like `logsPanel.ts` `findError` :1454 and :1563, and always aborts the signal so the client closes.
    - Filter with `isPipelineRecord` (`records.ts:26`), shape with `toLogRow(record, mask, orgs, exact)` (:78), and keep a record when `levelOf(row) === 'error'` (`logs/filter.ts:23`).
    - The window is the last `minutes` (default 60, at most 1440). Keep at most 20 records, with time, level, component path and message. Stop within 20 s.
  - **Local:** the ERROR, FATAL and PANIC lines in `RunController.outputOf(file)` (`run.ts:386`; raw stdout/stderr plus an ANSI `$` line). Read logfmt `level=` with `parseLogfmt` (`core/licenseLog.ts:23`), or a JSON line's `"level"`.
    - Keep at most 20, newest first, clipped. Mask with `activeSecretValues()?.mask` (`run.ts:283`), then the host mask.
  - **Results:** every message and record field goes under `data.untrusted.items`. The row reads "Reading recent log errors · N errors".
  - **Matrix:** L_CLOUD (3 ERROR and 5 INFO records: 3 newest first, reader closed), L_NO_ACCESS (note naming Set up log access…), L_LOCAL (2 `level=error` lines), NOT_IN_CACHE, LEAK.
  - **Fakes:** `cloud().logReader = new FakeLogs(...).factory`, and `rec(id, text, ago, {level:'ERROR'})` (`97-logs.ts:152,253`).

## Review Triage Log

Pass 1 (Quick lens): high 0, medium 1, low 7, false 0. Every finding was confirmed in the code, and all were patched by the implementer through re-engagement.
- **medium: the second Cloud read could lose the figures.** In `cloudMetrics`, after `sleep(gap)`, `readOnce` waited on the cluster's floor again. A tab reading the same cluster in between could push the call past the 15 s deadline and lose the figures. Patch: the explicit sleep is deleted. The floor wait spaces the reads at least `gap` after this call's own first read, and the exactly-two-reads integration assertion still passes.
- **low: the step row ignored the note.** `featureSummary` gave "N components" with one reading, or with no slowest. Patch: when there is no slowest name, the row is the note's first clause ("One reading only"). Tests are added in `featureTools` and `events`.
- **low: the Cloud-bound note skipped the binding's mask.** In `localMetrics`, the Cloud-bound branch returned the pipeline and cluster names without `binding.mask`. Patch: `boundNow()` masks them through the binding.
- **low: a Cloud bind during the call gave the wrong note.** `noAccess` or `refused` during the call settled `noReading`. Patch: it settles `boundNow()`.
- **low: Cloud rows skipped the Cloud mask.** Row names and paths from the deployed config and the Prometheus labels had only the host mask. Patch: each row's name and path go through `target.mask` before `metricsSummary`.
- **low: the id was not clipped.** `ask with pipeline ${m.id}` didn't use `clip`. Patch: it does now.
- **low: a blank `pipeline` was accepted.** Patch: a blank-after-trim string counts as not given, so it gets the ARGS envelope. A unit case is added.
- **low: Cloud answer text sat in a note.** A Cloud `notServed` reason, which holds the endpoint's Content-Type, sat in a note. Patch: a new `cloudNotServed` variant has a generic note and puts the text under `data.untrusted`. The local `notServed` is unchanged, and a LEAK unit case is added.

## Verification

**Commands:**
- `npm run compile` -- expected: clean.
- `npm run compile-tests`, then `env -u WAYLAND_DISPLAY -u DISPLAY -u XDG_SESSION_TYPE ELECTRON_OZONE_PLATFORM_HINT=x11 xvfb-run -a npx vscode-test --label stable --grep "RPCN AI assistant|assistant event|rpcn tools|feature tools"` -- expected: pass. Run one integration run at a time, and never `--label floor`. The orchestrator runs the full stable and multiroot suites; the implementer runs only the targeted ones.

## Orchestrator verification (2026-12-16)

- `npm run compile` and lint: clean.
- Targeted run after the review patches (`RPCN AI assistant|assistant event|rpcn tools|feature tools`): 249 passing.
- Full stable suite twice: 2381 passing, 1 pending, 0 failing each (16 min each).
- `--label multiroot`: 19 passing. No floor run.
- `vsce package` and `check:vsix`: 72 files, 1.74 MB, clean; recompiled afterwards.
