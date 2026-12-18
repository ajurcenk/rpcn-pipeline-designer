---
title: 'The assistant can run a pipeline against its real input and output with no card'
type: 'bugfix'
ticket: '76'
created: '2026-12-17'
status: 'built'
baseline_revision: '5da9eefdf6abd6453d8ccedd425eb00fe56d8d43'
route: 'full'
route_source: 'auto'
review: 'thorough'
review_source: 'pinned'
lenses_ran: ['blind-hunter', 'edge-case-hunter', 'verification-gap', 'intent-alignment', 'quick']
review_loop_iteration: 1
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** The shell rule allows the skills' own `rpcn_check.py` call with no card, whatever its subcommand. `rpcn_check.py run <pipeline>` without `--bounded` therefore runs the pipeline against its real input and output for any `--timeout`, in every mode, Explain included. That breaks 8.4's "never an unbounded `run`" and 8.13's "Explain runs nothing" (epic 8 retrospective R1, AI-1).

**Approach:** Narrow the `rpcn_check` rule for the `run` subcommand only. A `run` goes without a card only when its options are all known, it has `--bounded`, and every `--timeout` is at most the tool layer's limit. Any other `run` asks, with no session key. An Explain run refuses every `run`.

## Decisions

- **The user, 2026-12-17:** epic 8 is accepted with open items, and this bug is built first.
- **The user, 2026-12-17 (review loop 1):** Explain also refuses the extension's own `mcp__rpcn__rpcn_run` (bounded), so Explain runs nothing. `decide()` denies it in Explain with the Explain refusal; the tool itself is unchanged.

## Boundaries & Constraints

**Always:**
- **Allowed with no card:** a `run`'s tokens after the subcommand are only:
  - the config path;
  - `--bounded`;
  - `--input`, `--resources` and `--env-file`, as `--opt value` or `--opt=value`;
  - `--timeout`, as `--timeout value` or `--timeout=value`.

  `--bounded` must be present, and every `--timeout` value must be a finite number with `0 < t ≤ RUN_MAX_TIMEOUT_S` (300). No `--timeout` is fine: the script's default is 10 s. Path arguments keep today's inside-the-folders rule.
- **Anything else asks:** an unknown, abbreviated (argparse accepts `--time`, `--bound`) or repeated-past-the-limit option, `-h`/`--help`, a `--` separator, a missing `--bounded`, or a bad or over-long timeout. These ask with `sessionKey: null`: never remembered, and the shell key for such a `run` is `null` too.
- **Explain refuses** `rpcn_check.py run` in any form, and `mcp__rpcn__rpcn_run`, with the Explain refusal text. Its other `rpcn_check` subcommands and the other `mcp__rpcn__*` tools are unchanged.
- The other subcommands (`binary`, `lint`, `blobl`, `list`, `fields`, `test`, …) behave exactly as today, and so does their `rpcn_check <sub>` session key.

**Never:**
- changing `assets/rpcn-skills` or the tool layer's `mcp__rpcn__rpcn_run`;
- a shell or argparse emulation beyond `run`'s option list;
- changing the other shell rules, keys or texts.

## I/O & Edge-Case Matrix

| Scenario | Input (`uv run <copy>/…/rpcn_check.py …`) | Expected |
|---|---|---|
| BOUNDED | `run orders.yaml --bounded --input msgs.jsonl` | allow, no card |
| BOUNDED_T | `… --bounded --input m --timeout 30` and `--timeout=300` | allow |
| UNBOUNDED | `run orders.yaml` / `run orders.yaml --timeout 5` | ask, `sessionKey: null` |
| LONG | `… --bounded --input m --timeout 301` / `86400` / `inf` / `0` / `abc` | ask, null key |
| TWICE | `… --bounded --input m --timeout 5 --timeout 900` | ask |
| ABBREV | `… --bound --input m`, `… --bounded --input m --time 900` | ask |
| HELP | `run -h`, `run orders.yaml --bounded --input m -- x` | ask |
| EXPLAIN | any `run` (bounded or not) in mode `explain` | deny, the Explain refusal |
| EXPLAIN_TOOL | `mcp__rpcn__rpcn_run` in mode `explain`; other `mcp__rpcn__*` tools in `explain` | deny, the Explain refusal; the others allow |
| OTHERS | `lint orders.yaml`, `list inputs`, `fields inputs kafka_franz` in any mode | as today (allow) |
| KEY | the shell key of an unbounded `run` | `null`; of `lint …` still `rpcn_check lint` |

</frozen-after-approval>

## Code Map

- `src/adapters/assistant/rules.ts`:
  - `isRpcnCheckCall` (:130-171): its tokens are `words[0..3]` = `uv run <script> <sub>`, args `words.slice(4)`. For `sub === 'run'`, add the option check in a small helper (e.g. `boundedRunArgs(args)`).
  - `decide()` (:487): the Bash branch allows `isRpcnCheckCall` before the Explain deny (:496). Explain must deny a `run` first.
  - `rpcnCheckKey` (:974) gives `rpcn_check <sub>`: give `null` for a `run` that is not bounded.
  - The texts are at :240-250 (`EXPLAIN_NO_SHELL_TEXT`). Reuse it for Explain's refusal.
- **The limit:** `RUN_MAX_TIMEOUT_S = 300` is in `src/adapters/assistant/rpcnTools.ts:49`. `rpcnTools` imports from `rules` (:20), so move the constant into `rules.ts` (or `core`) and re-export it from `rpcnTools`, to avoid an import cycle. `rpcnTools`' own behavior stays the same.
- **The script:** `assets/rpcn-skills/skills/*/scripts/rpcn_check.py` (`run` parser :1753-1766: `--input`, `--resources` (repeatable), `--env-file`, `--bounded`, `--timeout`; default `RUN_TIMEOUT_S = 10.0` :782). Read-only.
- **Tests:** `src/test/adapters/assistant/rules.test.ts` (`isRpcnCheckCall` cases :30-70, `decide`, `shellKey`). Add each Matrix row there.

## Tasks & Acceptance

**Execution:**
- [x] `rules.ts` -- the bounded-`run` check in `isRpcnCheckCall`; Explain's `run` deny in `decide()`; `rpcnCheckKey` null for an unbounded `run`; `RUN_MAX_TIMEOUT_S` moved here.
- [x] `rpcnTools.ts` -- import the limit from `rules.ts` (re-export it).
- [x] `rules.test.ts` -- every Matrix row.
- [x] `CHANGELOG.md` -- one Fixed line.

**Acceptance Criteria:**
- Given the bundled skills' own `run --bounded --input …` calls (rpcn-test's dry run), when an assistant `/test` run makes them, then they still go with no card.
- Given any matrix input, when `decide('Bash', …)` runs, then it returns the matrix's decision, and no test's existing expected value changes.

## Implementation Notes

## Plan Change Log

- **2026-12-17, review loop 1 (intent gap, resolved by the user).** Three lenses found that Explain could still run a bounded dry run through `mcp__rpcn__rpcn_run`. The user widened the intent: Explain refuses `rpcn_run` too (Decisions, Always, Matrix EXPLAIN_TOOL). The known-bad state avoided is a CHANGELOG that says "Explain refuses every `run`" while Explain can run one. **KEEP:** the reviewed implementation (`boundedRunArgs`, `rpcnCheckSubcommand`, the Explain shell-`run` deny, `rpcnCheckKey`'s null key, the moved `RUN_MAX_TIMEOUT_S`) and its matrix tests. Deviation from the workflow, recorded: the code was not reverted and re-derived; the implementer was re-engaged with the widened rule and the review patches on top of the kept code.

## Review Triage Log

Pass 1 (all five lenses: blind-hunter, edge-case-hunter, verification-gap, intent-alignment, quick): high 0, medium 3, low 5, false 1, maybe-false 1, intent gap 1.
- **intent gap: Explain can still run through `mcp__rpcn__rpcn_run`** (intent-alignment, edge-case, quick). `decide()`'s own-tool branch allows it in every mode, and the CHANGELOG says Explain refuses every `run`. The user widened the intent (Plan Change Log, loop 1). Route: amended, then patched.
- **medium: rpcn-test's real dry run is untested through `decide`** (verification-gap, blind, quick). No case has `agentTmpDir` set with an `--input` inside it, which is AC 1's shape (`rpcn-test/SKILL.md:75`, `dry-run.md`). Patch: add the allowed case through `decide` and `shellKey`, with `--resources` and `--env-file` in the temporary folder, plus the same call without `agentTmpDir` asking.
- **medium: a path argument with `=` is checked only after the `=`** (edge-case). The inside check splits every argument at `=` (`rules.ts`, the `inside` loop), so `--input /etc/a=b` checks `b`, and `lint /etc/a=b` too. This predates the bug but is exposed by it: a bounded run would read a file outside the folders with no card. Patch: split at `=` only for an option (`-…=`), as an option's value.
- **medium: the hook and `canUseTool` parity test has no `run` rows** (blind). Patch: add BOUNDED, UNBOUNDED, EXPLAIN and EXPLAIN_TOOL to that test's `calls`.
- **low: the Explain branch's comment says "bounded or not",** but only a recognised (bounded) `run` reaches it; an unbounded one is denied by the story 13 fallback (blind). Patch: say so, and test each path separately.
- **low: `--input -` and other forms Python accepts (`+5`, `1_0`) now ask** (blind). This is deliberate. Patch: add a matrix test that `--input -` asks.
- **low: the CHANGELOG line leaves out the inside-the-folders rule** (blind). Patch: reword it with the widened Explain rule.
- **low: `rpcnCheckKey` repeats `rpcnCheckSubcommand`'s checks** (blind). Rejected: low, and the fix is a refactor of the key builder.
- **maybe-false: the 300 s cap is above the Bash tool's 120 s default** (blind). A killed `uv` could leave `rpk connect run` behind. This predates the bug (the shell path had no cap at all), and it would take a real run with `--timeout 200` to settle. Deferred (`deferred-work.md`).
- **false: the plan is incomplete** (blind). Its status was `in-review` with the triage still to be written, so the sections were empty by design.
- **Accepted, recorded: `--bounded` swaps only the input and output; processors, resources and `--env-file` can still reach real systems** (blind). The approved intent allows a bounded run with no card. Deferred as a design question (`deferred-work.md`).

## Verification

**Commands:**
- `npm run compile` and `npm run lint` -- expected: clean.
- `npm run compile-tests`, then `env -u WAYLAND_DISPLAY -u DISPLAY -u XDG_SESSION_TYPE ELECTRON_OZONE_PLATFORM_HINT=x11 xvfb-run -a npx vscode-test --label stable --grep "rules|RPCN AI assistant|rpcn tools"` -- expected: pass. One integration run at a time; never `--label floor`. The orchestrator runs the full stable suite twice and multiroot once.

## Orchestrator verification (2026-12-17)

- `npm run compile`, lint and `compile-tests`: clean.
- Full stable suite, run 1: 2396 passing, 1 pending, 1 failing. The failure was `LINT_FIX` (8.7, the scripted fake host), a 120 s timeout waiting for the graph panel. The fake host never reaches `decide()`, and the test passed alone 3 times out of 3 (3 s each). Recorded as a flake.
- Full stable suite, run 2: 2397 passing, 1 pending, 0 failing. `--label multiroot`: 19 passing. No floor run. The test user settings were clean afterwards.
- `vsce package` and `check:vsix`: clean; recompiled afterwards.
- The implementer's refusal text for `rpcn_run` in Explain is a sibling constant, `EXPLAIN_NO_RUN_TEXT` ("Explain runs no pipeline: answer from the files."). `EXPLAIN_NO_SHELL_TEXT` ends "use the rpcn tools", which is wrong for a refused tool. The shell `run` keeps `EXPLAIN_NO_SHELL_TEXT`.
