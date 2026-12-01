---
title: 'The rpcn tool layer, in process'
type: 'feature'
ticket: '4'
created: '2026-11-30'
status: 'built'
baseline_revision: '64dca608a46b36fc832f805027b18a776d4247e2'
route: 'full'
route_source: 'auto'
review: 'thorough'
review_source: 'pinned'
lenses_ran: ['quick']
review_loop_iteration: 0
context:
  - '{project-root}/_bmad-output/initiative-rpcn-vscode-designer/epic-rpcn-ai-assistant/epic-rpcn-ai-assistant.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** The agent calls the skills' checker only through the shell (`uv run …/rpcn_check.py …`). Every variation the agent improvises (`2>&1 | head`, `cd … &&`) becomes an approval card, a "Ran a shell command" row and a chance of using another binary. The in-process tool server exists, but it serves no tools.

**Approach:**
- **The tools:** the extension serves eight `rpcn_*` tools from its in-process MCP server (`alwaysLoad`).
- **What each one does:** runs the active skills copy's `rpcn_check.py` itself, with the extension's own binary, and returns the script's JSON envelope unchanged.
- **Getting the agent to use them:** the prompt tells the agent to prefer the tools. A change request asks rpcn-skills to say the same.

## Boundaries & Constraints

**Always:**
- **The tools** (`mcp__rpcn__<name>`), with zod input shapes mirroring the script's arguments:

  | Tool | Arguments |
  |---|---|
  | `rpcn_binary` | none |
  | `rpcn_list` | `category`, `status?` |
  | `rpcn_fields` | `category`, `component` |
  | `rpcn_lint` | `files[]`, `resources?[]`, `envFile?` |
  | `rpcn_blobl` | `mapping`, plus one of `input?` or `samples?`, and `envFile?` |
  | `rpcn_run` | `config`, `input`, `resources?[]`, `envFile?`, `timeout?` |
  | `rpcn_test` | `target`, `resources?[]`, `envFile?` |
  | `rpcn_hash` | `files?[]` or `check?` |

  **`rpcn_run`** always runs with `--bounded` and needs `input`. A real input or output never runs through a tool; Run stays the user's button (R6).
- **Running the script:**
  - **Command:** each call spawns `uv run <active skills copy>/skills/<the run's skill>/scripts/rpcn_check.py <subcommand> <args>` through `execFile`. No shell is used, and arguments are passed as an array.
  - **Environment:** the agent's own environment (`buildAgentEnv`, so `RPCN_BINARY` is the extension's resolved binary).
  - **Folder:** the workspace.
  - **Time limit:** the script's own timeout plus 15 s, then a kill.
- **Paths:** each path argument resolves against the workspace and must stay inside the workspace or the skills copy. Otherwise the tool returns, without running anything, a usage envelope in the script's shape: `{schema:1, ok:false, command, binary:null, errors:[{file, line:0, column:0, message:"<path> is outside the workspace"}], data:{}}`.
- **The result:**
  - **Text:** the script's stdout as text, masked by the host's masking (key, home folder). It is the envelope unchanged, apart from masking.
  - **Errors:** `isError` when `ok` is false or the exit code is not 0.
  - **When the script fails before printing JSON** (uv missing, a crash): a usage envelope with the masked stderr, and `isError`.
- **The prompt:** `promptFor` adds one short rule: the host offers `mcp__rpcn__rpcn_*` tools that run the same checks on the user's binary, and the agent should prefer them over running `rpcn_check.py` through the shell.
- **The change request:** a new `rpcn-skills-change-requests/prefer-host-rpcn-tools.md` asks the three skills to say "when the host offers `rpcn_*` tools, call them instead of `uv run …rpcn_check.py`". It follows the existing "ask through the host question tool" rule (`questions.md` l.68). This repo never edits rpcn-skills.
- **Step rows:** a tool call's label is "Checking with rpcn_check <subcommand>", the same as the shell form. Its short result comes from the envelope, for example `0 errors`, `3 errors`, `ready`, `not ready`, `4 components`, `12 fields`, `2/2 samples` or `tests passed`.
- **Approvals:** own tools are allowed with no card (8.5's rule, unchanged).

**Never:**
- a TypeScript port of `rpcn_check` logic;
- changing the script's envelope;
- an unbounded `run`;
- a tool that writes files;
- editing `assets/rpcn-skills` or the sibling checkout.

## I/O & Edge-Case Matrix

| Scenario | Input | Expected | Error handling |
|---|---|---|---|
| OFFERED | The first main request of a run | Its `tools` include all eight `mcp__rpcn__rpcn_*` names | — |
| LINT_OK | `rpcn_lint {files:["a.yaml"]}` on a clean file | Equal to `rpcn_check.py lint a.yaml`'s JSON; not isError; row "0 errors" | — |
| LINT_ERR | A file with an error | The same JSON as the script; isError; row "N errors" | — |
| FIELDS_UNKNOWN | `rpcn_fields {category:"inputs", component:"nope"}` | Equal to the script's (exit 1, close matches); isError | — |
| LIST | `rpcn_list {category:"outputs"}` | Equal to the script's | — |
| BLOBL_SAMPLES | `rpcn_blobl {mapping, samples}` | Equal to the script's | — |
| RUN_BOUNDED | `rpcn_run {config, input}` | Equal to `run --bounded --input …` | — |
| RUN_NO_INPUT | `rpcn_run {config}` | Rejected by the input schema, nothing spawned | — |
| TEST | `rpcn_test {target}` | Equal to the script's | — |
| HASH_CHECK | `rpcn_hash {check:"x.design.md"}` | Equal to the script's | — |
| BINARY | `rpcn_binary` | Equal to the script's, with the extension's binary in `binary.path` | — |
| OUTSIDE | `rpcn_lint {files:["/etc/passwd"]}` | A usage envelope, isError; nothing spawned | — |
| NO_UV | uv missing | A usage envelope with the masked error; isError | — |
| HUNG | The script hangs past its timeout + 15 s | Killed; a usage envelope "timed out" | — |
| LEAK | Output holding the key or the home folder | Masked in the tool result and the step row | — |

## Decisions (the user, 2026-11-30)

- The tools wrap `rpcn_check.py` and do not port it.
- A prompt hint now, plus a change request to rpcn-skills.
- One story.

</frozen-after-approval>

## Code Map

- **`src/adapters/assistant/agentSdkHost.ts`:**
  - The SDK loads at l.59; `TOOL_SERVER` is at l.92.
  - **l.425:** `createSdkMcpServer({…, tools: []})` gets the eight `sdk.tool(name, desc, shape, handler, {alwaysLoad: true})`. Follow the spike's `scripts/spike/assistant-host/src/tools.ts` l.150-186 (`componentFields` l.73: uv, `RPCN_BINARY`, masked stdout, isError).
  - **The zod shapes:** must be built with the zod the SDK accepts. The SDK takes v3 or v4 raw shapes (`sdk.d.ts` l.10667). Check that the bundled zod 4.6.7 shape works against the runtime's SDK, or use the SDK's own re-export if there is one.
  - **`promptFor`** (l.88): add the rule.
- **New `src/adapters/assistant/rpcnTools.ts`** (no `vscode` import):
  - the tool table (name, description, shape, the argv builder);
  - `runRpcnCheck(scriptPath, argv, env, cwd, timeoutMs)`;
  - the path check, reusing `isInside` from `rules.ts`;
  - the usage envelope;
  - the short-result summariser.

  The script's subcommands and arguments are in `assets/rpcn-skills/skills/rpcn-design/scripts/rpcn_check.py` (the argparse at l.1557-1628, the envelope `_envelope` at l.94; the bundled copies are identical).
- **`src/adapters/assistant/events.ts`:** step labels and short results for `mcp__rpcn__rpcn_*` (today they fall to the default at l.75). Reuse 8.12's summariser slot.
- **`src/adapters/assistant/env.ts`** (l.88, `RPCN_BINARY`) and **`host.ts`:** the host already has `skillsDir`, `rpcnBinary` and the env inputs. No new config, unless the run's skill must reach the tools (it does: `request.skill`).
- **The change request:** `_bmad-output/initiative-rpcn-vscode-designer/epic-rpcn-ai-assistant/rpcn-skills-change-requests/prefer-host-rpcn-tools.md`, in the style of its two siblings.
- **Tests:**
  - **New `src/test/adapters/assistant/rpcnTools.test.ts`:** parity per Matrix row. It runs the tool handler and the script CLI with the same arguments against the corpus binary (`.cache/redpanda-connect`, 4.112.0), uses uv, which is in CI (`ci.yml` l.43), and deep-compares the parsed JSON. It also covers the path check, the schema refusal, the hang (a fake script with a short timeout seam) and the masking.
  - **99c fake-model test:** `src/test/helpers/fakeMessagesApi.ts` records `body`. Assert that the first main request's `tools` names include the eight. Script one `mcp__rpcn__rpcn_lint` turn and check that the result returned to the model is the envelope, and that the row reads "Checking with rpcn_check lint · 0 errors".

## Tasks & Acceptance

**Execution:**
- [x] `src/adapters/assistant/rpcnTools.ts` (+ `rpcnTools.test.ts`) -- the table, the runner, the path check, the envelopes, the summaries -- one place.
- [x] `src/adapters/assistant/agentSdkHost.ts` -- register the tools on the server; the prompt rule -- offered from the first request.
- [x] `src/adapters/assistant/events.ts` (+ test) -- labels and short results -- readable rows.
- [x] `src/test/integration/suites/99c-assistant.ts` -- OFFERED and a scripted tool turn through the real SDK -- proof.
- [x] `rpcn-skills-change-requests/prefer-host-rpcn-tools.md` -- the change request -- the skills side.
- [x] `README.md`, `CHANGELOG.md` -- the tools.

**Acceptance Criteria:**
- Given a fake-model run, when the model calls `mcp__rpcn__rpcn_lint` on a workspace file, then no approval card appears, and the step row shows the lint result.
- Given the full stable suite, when it runs, then every earlier assistant test passes.

## Implementation Notes

- **zod:** the shapes use the extension's bundled zod 4.6.7 (`import { z } from 'zod'`). Checked against the SDK 0.3.329: its MCP server lists them as JSON Schema and refuses an input that does not match (`rpcn_run` without `input`) before the handler runs. The SDK has no zod re-export.
- **Killing a hung call:** `execFile` does not pass `detached` on to `spawn`, so the process group cannot be killed. The call sends SIGTERM to `uv`, which passes it on to the script (checked: the script's process goes), then SIGKILL after 2 s. The tool returns the "timed out" envelope at once.
- **Time limit:** the script's own worst case plus 15 s: its binary probe (10 s) plus the command's timeout (60 s; `run`: its `--timeout`, default 10 s; `binary`: 10 s; `hash`: 60 s).
- **Extra refusals, beyond the plan's:** a path argument starting with `-` is refused ("<path> is not a file path"), so it can't become an option of the script. Category and component names must match `^[A-Za-z0-9_][A-Za-z0-9_.-]*$`, and `rpcn_run`'s `timeout` must be above 0 and at most 300 s. These are schema refusals.
- **One of (review):** `rpcn_blobl` with both `input` and `samples`, and `rpcn_hash` with both or neither of `files` and `check`, are refused by the handler before anything runs (a usage envelope).
- **Step results (review):** the rpcn summaries are in 8.12's `STEP_SUMMARISERS` slot, which now takes `ok` and may give no result. Output that is not an envelope (the SDK's own refusal of an input) shows the default failed-step text.
- **Masking:** `AssistantHostConfig.mask` is new. The view passes its own masking (the key, credential-looking values, the home folder). Without it, the adapter masks the key and `HOME`.
- **Stop:** a tool call also stops with the run's abort, not only with its own request's signal.
- **Fake SDKs:** the fake `sdk.mjs` files in the tests now also export `tool`, which the host calls.

## Plan Change Log

## Review Triage Log

**Pass 1 (Quick lens):** 5 findings. By verdict: medium 1, low 4. All are patched; findings 1 and 3 share a root cause.

| # | Finding | Verdict | Route | Evidence / action |
|---|---|---|---|---|
| 1 | An rpcn step refused by the SDK before the handler runs shows raw error text (the tool_use_error tag, or `MCP error -32602 …`) in its row | medium | patch | The rpcn branch in `stepResult` comes before the default branch's tag stripping and ignores `ok`. Patch: register the rpcn summariser in `STEP_SUMMARISERS` (finding 3); when the output is not an envelope, fall back to the default failed-step text (tag stripped, first line). Add a test. |
| 2 | `rpcn_blobl` allows `input` and `samples` together, and `rpcn_hash` allows `files` and `check` together, or neither, so `uv` is spawned and only the script refuses | low | patch | The plan says "one of". Patch: refine the zod shapes, or check in the handler before spawning, and return a usage envelope with no spawn. Add tests. |
| 3 | The rpcn summaries are a special case at the top of `stepResult`, not in the 8.12 summariser slot | low | patch | Same root cause as finding 1. Moved into `STEP_SUMMARISERS`. |
| 4 | HUNG only checks the kill if the script's pid file exists, so a slow `uv` start skips the check | low | patch | Patch: wait for the pid file before the timeout seam fires (or give it a longer seam), and assert the kill unconditionally. |
| 5 | HASH_CHECK takes its expected `isError` from the CLI's own exit code, so the outcome is never pinned | low | patch | Patch: fix the fixture's expected outcome (ready or not) and assert it, alongside the deep-equal. |

## Verification

**Commands:**
- `npm run compile && npm run test:webview` -- expected: pass.
- `npm run compile-tests`, then `env -u WAYLAND_DISPLAY -u DISPLAY -u XDG_SESSION_TYPE ELECTRON_OZONE_PLATFORM_HINT=x11 timeout -k 15 900 xvfb-run -a npx vscode-test --label stable --grep "assistant|rpcn tools"` -- expected: pass.
- The full stable suite twice, then `--label multiroot` -- expected: all pass. Run one at a time; never `--label floor`.

**Manual checks:**
- One real design run in the dev host. The agent uses `mcp__rpcn__rpcn_*` tools for its checks: the rows read "Checking with rpcn_check …" with results, and there are fewer shell cards.

### Orchestrator verification (final, 2026-11-30)

- `npm run compile` passed; `npm run test:webview` 509/509; `npm run compile-tests` passed.
- **Full stable suite:** two clean runs, 2031 passing and 1 pending, 14 min and 15 min. A third run, which took 23 min while the dev host was in use, failed one test: the metrics test `GRAPH FIGURES (7.3) BROKEN / EDIT`, the same intermittent timeout seen during 8.2 and 8.5.
- `--label multiroot`: 15 passing. No floor run.
- `vsce package` and `check-vsix`: 65 files, 1.7 MB, no Anthropic package.

## Manual Check

- 2026-11-30, the user, VS Code 1.143.1 dev host from `.vscode-test`, through their Redpanda ADP endpoint: one real design run, tested with no issues. The agent's checks ran as the extension's `rpcn_*` tools (`Checking with rpcn_check …` rows with results, no approval card).
- **Still open:** the change request `rpcn-skills-change-requests/prefer-host-rpcn-tools.md`, which the user is to pass to the rpcn-skills project. Until it lands, the skills' text still names `uv run rpcn_check.py`, and only the prompt hint steers the agent to the tools.
