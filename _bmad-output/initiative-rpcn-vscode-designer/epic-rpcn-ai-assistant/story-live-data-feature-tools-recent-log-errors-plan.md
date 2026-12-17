---
title: 'Live-data feature tools: recent log errors'
type: 'feature'
ticket: '18'
created: '2026-12-17'
status: 'built'
baseline_revision: '8804362b304510d303d43ca2978bc575596decce'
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

**Problem:** The assistant can read a pipeline's figures (8.17) but not why it fails. The user has to copy errors from the Pipeline Logs tab or the run terminal.

**Approach:** Add one read-only tool, `mcp__rpcn__log_errors`, beside 8.8's and 8.17's tools on the in-process `rpcn` server. It reuses the `FeatureData` port, the envelope, mask-then-clip and the step rows. It takes either `file` (the local run's terminal output) or `pipeline` (a Cloud pipeline id from the Cloud view's cache), plus an optional `minutes`.

## Decisions

- **The user, 2026-12-15:** 8.8's `{schema:1, ok, tool, data, errors:[]}` JSON; pipeline data under `data.untrusted` with 8.8's note; errors from both Cloud and the local run.
- **The user, 2026-12-17:** the Explain refusal fix is not in 8.18; it is backlog bug 74 (`backlog/bug-explain-tells-of-a-refused-shell-command-as-running.md`).

## Boundaries & Constraints

**Always:**
- **Arguments.** Exactly one of `file` (8.8's workspace-only check) or `pipeline` (an id in the Cloud view's cache); a blank one counts as not given. Both, or neither, gets the usage envelope and nothing is read. `minutes`: Cloud only, an integer 1–1440, default 60; anything else is a usage envelope.
- **Read-only, no UI.** No run, connect, log access set-up, prompt, tab or picker. A missing state gives `ok:true` with `data.note` naming what to do:
  - local, not run this session: "run it, then ask again";
  - not connected;
  - not in the cache: "expand its cluster in the Cloud view";
  - no log access, or the cluster has no seed brokers: "Set up log access… in the Cloud view".
- **Local.** From `RunController.outputOf(uri)` (the last 64 KiB): ANSI stripped, the lines whose level is `error`, `fatal` or `panic` (logfmt `level=`, or a JSON line's `"level"`), case ignored. At most 20, newest first. Works for a stopped run too; `data.running` says whether it runs now. Masked with the run's secret values, then the host mask.
- **Cloud.** A non-UI reader from the held log access only (no secret-storage read, no set-up). Read windows newest first over the last `minutes`, keep the pipeline's records (`isPipelineRecord`) shaped by `toLogRow` with the Cloud mask, the orgs and the exact passwords, and keep `levelOf(row) === 'error'`. Stop at 20 records or 20 s. The reader's signal is aborted in a `finally`, so its client always closes.
- **Result.** Each item: time (ISO), level, component path when the record names one, and message, every text masked then clipped, all under `data.untrusted.items`. Outside it: counts, `minutes`, `readAt`, and `truncated` when there were more than 20. A sign-in refusal or read error is a masked text under `data.untrusted`, never a thrown error.
- **Step row.** "Reading recent log errors · N errors", or the note's first clause.

**Never:** opening the Logs tab or a terminal; a prompt or a set-up; reading secret storage; leaving a reader open; returning a record of another pipeline; editing `assets/rpcn-skills`.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected |
|---|---|---|
| OFFERED | First request | `mcp__rpcn__log_errors` beside the five others |
| ARGS | `{file, pipeline}`, `{}`, `{pipeline:" "}`, `{pipeline, minutes:0}` | Usage envelope; isError; nothing read |
| L_LOCAL | A run whose output has 2 `level=error` lines, 1 JSON `"level":"ERROR"` and INFO lines | 3 items, newest first; no card |
| L_IDLE | `{file}` never run | note "run it, then ask again" |
| L_CLOUD | 3 ERROR and 5 INFO records of the pipeline, 2 ERROR of another | 3 items newest first; the reader closed |
| L_CAP | 25 ERROR records | 20 items, `truncated:true` |
| L_NO_ACCESS | `{pipeline}` with no log access held | note naming Set up log access…; no prompt, no reader made |
| NOT_IN_CACHE | `{pipeline:"nope"}` | note "not in the Cloud view's list" |
| L_REFUSED | The reader rejects with a sign-in `LogReadError` | ok:true, masked error text under untrusted; the reader closed |
| LEAK | The log password, the key or a run secret in a message | Masked |

</frozen-after-approval>

## Code Map

- **Tool layer.** `src/adapters/assistant/featureTools.ts`: add the spec to `FEATURE_TOOLS` (:193, after `metrics`), `logErrors(target, minutes)` to `FeatureData` (:132), the argument check beside 8.17's `file`-or-`pipeline` one, the shaping (`clip`, `featureEnvelope`) and the `featureSummary` row. Registration (`agentSdkHost.ts`) and the step rows (`events.ts`) follow from the table, as for 8.17.
- **Port.** `src/adapters/vscode/assistantFeatures.ts` (`AssistantFeaturesOptions` :32): add `run: Pick<RunController, 'outputOf' | 'phaseOf'>` and widen `cloud` with `cloudLogReaderOf(pipelineId)`. Wire in `src/extension.ts` `assistantFeatures({...})` (:556; `run` is :320).
- **Local.** `outputOf` (`run.ts:386`, a 64 KiB transcript with raw stdout/stderr); `parseLogfmt` (`core/licenseLog.ts:23`); `activeSecretValues()?.mask` (`redpandaConnect/secretEnv`, as `run.ts:283`).
- **Cloud.** `CloudLogs` (`cloudLogs.ts:54`): a new public `readerFor(cluster)` from `logAccesses` (held only) and `cluster.seedBrokers`, returning `{reader: ctx.logReader(target), mask, exact: passwords()}` or `undefined`. It is built like `logSource` (:363). `CloudView` (`logAccess` :593) exposes `cloudLogReaderOf(pipelineId)`, as `cloudMetricsSourceOf` (:1410): `notConnected`, `notInCache`, `noAccess`, `ok`.
- **Read loop.** `LogReader.range(pipelineId, from, to, onRecords, signal)` (`logs/logReader.ts:124`). Walk windows newest first, as `logsPanel.ts` `findError` (:1454), with `abort.abort()` in the `finally`. `isPipelineRecord`, `toLogRow` (`logs/records.ts:26,78`), `levelOf` (`logs/filter.ts:23`).
- **Tests.**
  - **Unit:** `src/test/adapters/assistant/featureTools.test.ts`, with a fake port. Covers ARGS, the shaping, the cap, each note, LEAK and the row. Add a unit for the local line parser.
  - **Integration:** `src/test/integration/suites/99c-assistant.ts`. Local: `withTestingBinary` with a `run` script printing the lines. Cloud: `FakeLogs` (`test/helpers/fakeLogs.ts:66`) set as `cloud().logReader = topic.factory` with `rec(...)` (as `97-logs.ts:152,253`), stored log access as `99-metrics-access.ts`, and 8.17's Cloud test for the connect.

## Tasks & Acceptance

**Execution:**
- [x] `featureTools.ts` + unit tests -- the spec, the port method, the argument check, the shaping, the row.
- [x] `cloudLogs.ts`, `cloudView.ts` -- the non-UI reader builder.
- [x] `assistantFeatures.ts`, `extension.ts` -- the port method: the local parse; the Cloud window loop, closed in a `finally`.
- [x] `99c-assistant.ts` -- OFFERED and each Matrix row through the fake model.
- [x] `README.md`, `CHANGELOG.md`, `EXPERIENCE.md` -- the tool.

**Acceptance Criteria:**
- Given a fake-model run on a pipeline with fake log records, when the model calls `mcp__rpcn__log_errors`, then no card appears, the row reads "Reading recent log errors · 3 errors", and the reader's signal is aborted.
- Given any call, when it ends (result, error or timeout), then no reader it made is left open, and no secret value is in the result.

## Implementation Notes

- The local line parser is `src/core/runLogErrors.ts` (pure; unit `src/test/core/runLogErrors.test.ts`). It reads `msg`, else `message`, and adds an `error` field that the message does not already contain.
- A Cloud item's `path` is the record's `path` when it is a component path (`root…`), else its `label`. Cloud records also carry `path` as the config file's path (`/config/connect.yaml`), and that is not a component.
- `minutes` given with `file` is a usage envelope ("minutes is for a Cloud pipeline only"). The zod shape takes any number, so the tool's own check returns the envelope for 0, 1441, 2.5 and so on (the SDK does not reject them first).
- A Node too old for the Kafka client is a `notSupported` note. The plan does not name it; it is the same check Set up log access makes, and nothing is shown.
- No seed brokers is the same `noAccess` note as no access held, as the plan says.
- A Cloud read walks 60-minute windows newest first. It stops once more than 20 errors are found, at the log's start, or at 20 s. When it times out with some errors found, they are returned with `timedOut: true` and a note.
- The step row reads "N errors", "20+ errors" when truncated, "no errors", or the note's first clause.
- Review fixes:
  - Partitions the reader gave up on (stalled or leaderless) go in `partitionsNotRead`, with a note outside `untrusted`. The step row still shows the count.
  - Error records are kept as records and shaped once at the end, so a `license_org` first seen in a later record is masked in all of them.
  - A run whose terminal was closed gives its own note: "Terminal closed… run it again, then ask".
  - The timeout note no longer suggests fewer minutes.
  - A timeout with 0 errors shows the note's first clause instead of "no errors".
  - A port-level integration test covers the timeout, a read error, given-up partitions, a later `license_org` and a closed terminal.
- `FakeLogs` records each `logStart` signal (`logStartSignals`), so the test can check that the reader was closed after a refused sign-in.

## Plan Change Log

## Review Triage Log

Pass 1 (Quick lens): high 0, medium 3, low 3, false 0. Every finding was confirmed in the code, and all were routed to patch, sent to the implementer through re-engagement.
- **medium: given-up partitions dropped silently.** `cloudLogErrors` ignores `LogRangeEnd.stalled`/`leaderless`, unlike `findError` (`addGivenUp`, `partitionsNotReadText`), so a skipped partition can read as "no errors". Patch: collect them and say so in the result (a note plus the partition numbers).
- **medium: the timeout and read-error paths are untested,** although the AC names timeout. `logErrorsWaitMs` is set nowhere, and `cloudLogErrors` is only reached through the integration test's result and sign-in paths. Patch: a test drives `cloudLogErrors` with a reader that hangs (a short `logErrorsWaitMs`) and with a non-sign-in read error, and asserts the signal is aborted each time.
- **medium: an org seen later is not masked in rows already shaped.** `toLogRow` runs as records arrive, and `ctx.mask` does not cover `license_org` (the Logs tab uses `remask`). Patch: keep the error records and shape them at the end with every org seen.
- **low: a closed run terminal reads as "Not run this session".** `run.ts:691` sets `session.pty = undefined` on close, while `phaseOf` still answers. Patch: when `phaseOf` is defined but the output is gone, give a note that the terminal was closed and to run it again.
- **low: the timeout note points the wrong way.** A smaller `minutes` reads a newer span, never the missed older errors. Patch: reword it (only the newest part was read; ask again for the rest).
- **low: a timeout with no errors reads "no errors".** `featureSummary` skips the note when `data.errors` is a number. Patch: on `timedOut` with 0 errors, the row is the note's first clause.

## Verification

**Commands:**
- `npm run compile` -- expected: clean.
- `npm run compile-tests`, then `env -u WAYLAND_DISPLAY -u DISPLAY -u XDG_SESSION_TYPE ELECTRON_OZONE_PLATFORM_HINT=x11 xvfb-run -a npx vscode-test --label stable --grep "RPCN AI assistant|assistant event|rpcn tools|feature tools"` -- expected: pass. One integration run at a time; never `--label floor`. The orchestrator runs the full stable and multiroot suites.


## Orchestrator verification (2026-12-17)

- `npm run compile` and lint: clean.
- First chain after the review patches: targeted 259 passing; full stable 2395 passing, 1 pending, 0 failing; `--label multiroot` 4 failing. Cause: the 8.18 local integration test's `secrets.set` declared `SECRET_8_18` in the Global `redpandaConnect.secretEnv`, and its `finally` removed only the value, so the shared test user settings carried the name into the multiroot run. Fix: the `finally` also clears `secretEnv` (as `50-lint.ts`); the leftover was removed from `.vscode-test/user-data`.
- Second chain: targeted 259 passing; multiroot 19 passing; full stable 2395 passing, 1 pending, 0 failing; `secretEnv` absent after each. No floor run.
- `vsce package` and `check:vsix`: 72 files, 1.74 MB, clean; recompiled afterwards.
