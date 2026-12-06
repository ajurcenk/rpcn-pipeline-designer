---
title: 'A shell command that writes only into the assistant''s temporary folder can be allowed for the session'
type: 'feature'
ticket: '70'
created: '2026-12-05'
status: 'built'
baseline_revision: '9a69d98b51cddc2206ead70a3e7c8478da69984f'
route: 'full'
route_source: 'auto'
review: 'thorough'
review_source: 'pinned'
lenses_ran: ['blind-hunter', 'edge-case-hunter', 'verification-gap', 'intent-alignment', 'quick']
review_loop_iteration: 0
context:
  - '{project-root}/_bmad-output/backlog/story-a-shell-command-that-writes-only-into-the-assistants-temporary-folder-can-be-allowed-for-the-session.md'
  - '{project-root}/_bmad-output/initiative-rpcn-vscode-designer/epic-rpcn-ai-assistant/story-boundaries-and-approvals-plan.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** The assistant writes test fixtures into its own temporary folder with shell redirects (`printf … > $TMPDIR/x.jsonl`, often followed by `echo done` on a new line), and every such call asks with no **Allow for this session**: `shellKey` refuses any redirect but `/dev/null`, and `tokenize` refuses any chain.

**Approach:** `shellKey` learns the run's temporary folder: a redirect whose target resolves inside it becomes part of the key as `> TMPDIR`, and a chain joined by a newline, `;` or `&&` gets the parts' keys joined with ` ; ` when every part has one. Everything else keeps asking exactly as today.

## Boundaries & Constraints

**Always:** The key is the command's shape, never its text. "Inside the temporary folder" uses the existing `isInside` (realpath of the nearest existing parent, `..` normalised), as the Write/Edit TMPDIR rule does. A run with no temporary folder (`agentTmpDir` unset) behaves as today. A chain qualifies only when each part would get a key alone.

**Never:** No call runs without a card that asks today (no new `allow`). No change to the deny rules (describe, explain), the Write/Edit TMPDIR rule, the read-only program list, `isRpcnCheckCall`, the session memory (an opaque set in the view), or the card.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| TMP_REDIRECT | `printf '%s\n' 'x' > <tmp>/a.jsonl` (absolute, `~/…` or `$TMPDIR/…`, `>` or `>>`) | key `printf > TMPDIR` | No error expected |
| USER_COMMAND | the user's command: the redirect above, a newline, `echo done` | key `printf > TMPDIR ; echo` | No error expected |
| OUTSIDE | a redirect to the workspace, `.git/`, `.vscode/`, the home folder, `/tmp` | `null` (always asks) | as today |
| ESCAPE | `<tmp>/../x`, or a symlink in the folder pointing out | `null` | as today |
| NO_TMP | `agentTmpDir` unset (or `shellKey` called without it) | today's result for every command | No error expected |
| CHAIN_OK | `ls && echo x`, `ls; wc -l f` | `ls ; echo`, `ls ; wc` | No error expected |
| CHAIN_BAD | `ls \|\| rm x`, `ls & rm x`, `ls; rm x`, `ls; $(x)`, a part off the list | `null` | as today |
| TMP_ARG | `cat $TMPDIR/a.jsonl`, `wc -l "$TMPDIR/a"` | `cat`, `wc` (inside the folder) | another `$VAR` still `null` |
| QUOTED | `;`, `&&` or a newline inside quotes | not a chain: one command, as today | No error expected |
| EXPLAIN | any shell command in an explain run | denied, as today | No error expected |

## Decisions (the user, 2026-12-05)

- **One plan** (about 1,900 tokens, kept).
- **A `$TMPDIR` argument counts as inside the folder** (as a workspace path does), so `cat $TMPDIR/a.jsonl` can be remembered; any other `$…` expansion still always asks.
- **`>` and `>>` share one key**, `> TMPDIR`.
- **Redirects only:** programs that write files themselves (`tee`, `cp`, `mv`) are out of scope.

</frozen-after-approval>

## Code Map

- `src/adapters/assistant/rules.ts` -- `tokenize` (L483-606) returns `null` on a newline/`\r`/`;` (L557-558), `||` (L561-562), `&&` or lone `&` (L571-573), backticks/`$(` (L497-498, L530-531), `<`/`<(`/heredoc (L577-579), `>(` (L581-582). Redirect tokens (L569-596) keep only `target.text`, dropping `raw`/`expands`, so `~` and `$TMPDIR` in a target are indistinguishable from quoted text; give the token `raw`/`expands`. `expandHome` (L354) handles `~`, `~/`; nothing expands `$TMPDIR`.
- `shellKey` (L798-830): the redirect check (L808-811), stages split on `pipe`, `programWords` (L625-679), `argStaysInside` (L686-700; workspace or skills only), `rpcnCheckKey` (L773-785), `stageKey` (L725-765), join ` | `. `ShellKeyContext` (L612-616) has no tmp dir. `decide` (L370) calls `shellKey(input.command, ctx.workspace, ctx.skillsDir)`: pass `ctx.agentTmpDir` too.
- `isInside` (L103-110) and `realish` (L86-100); `inAgentTmp` (L349-351): reuse for redirect targets. `BoundaryContext.agentTmpDir` (L64-67), set in `src/adapters/assistant/agentSdkHost.ts` L212; the shell's `TMPDIR` is the same folder (`src/adapters/assistant/env.ts` L66, L133).
- Session memory (no change): `sessionApprovals` in `src/adapters/vscode/assistantView.ts` (L597, L1573, L1982, L1990); key masking L991, L1872; step labels `src/shared/assistantProtocol.ts` L221-223.
- Tests: `src/test/adapters/assistant/rules.test.ts` -- the `shellKey` table (L393-516, asserted L512), the rpcn_check table (L518-545), the story 9 TMPDIR fixture (L251-322, `agentTmpDir: tmp`, `..` escape L317), explain (L358); rows that stay `null` (L483-486, L493, `&>`, `2>`, L398). `src/test/integration/suites/99c-assistant.ts` L2996-3008 (real `decide`; L3008 calls `shellKey(c, ws)` with no tmp dir).
- Docs: `CHANGELOG.md` L18 and `README.md` L195-212 state what can be remembered; EXPERIENCE.md and AD-26 need no change.

## Tasks & Acceptance

**Execution:**
- [x] `src/adapters/assistant/rules.ts` -- redirect tokens keep `raw`/`expands`; a quote-aware split on a newline, `;` and `&&` before the per-part check; `shellKey` takes the tmp dir (an options object or a trailing parameter), accepts a redirect target inside it as `> TMPDIR` (`>>` too), joins parts with ` ; `; `decide` passes `ctx.agentTmpDir` -- every matrix row
- [x] `src/test/adapters/assistant/rules.test.ts` -- a table for every matrix row, the user's exact command included; the existing rows unchanged -- proof
- [x] `src/test/integration/suites/99c-assistant.ts` -- one real-`decide` case: a TMPDIR redirect gets a session key, and after Allow for this session the same shape runs with "allowed (this session)" -- end to end
- [x] `CHANGELOG.md`, `README.md` -- the remembered-command rule names the TMPDIR redirect and chains

**Acceptance Criteria:**
- Given the existing rules, rpcn_check and assistant suites, when they run, then every existing row passes unchanged.
- Given a command that asks today, when it is checked, then it still asks (no new `allow`); only its session key may change from `null` to a key.

## Implementation Notes

- **The split** (`splitChain`) runs only when `shellKey` has a tmp dir, so NO_TMP is literally today's result (a chain and a TMPDIR redirect stay `null` without it). It splits on a newline, `;` and `&&` outside quotes (a backslash escapes the next character, so a line continuation is no newline), drops whitespace-only parts, and leaves `||`, `&` and the rest in their part for `tokenize` to refuse.
- **Comments:** with a tmp dir, a `#` starting a word outside quotes means no key. Without it, `ls # '<newline>rm -rf x<newline>'` would split as one quoted part and get `ls` (a newline hidden in a quote that the shell never sees, because the comment eats the quote). The same hole exists in today's `tokenize` without a tmp dir (it does not know comments); it is left as is there (NO_TMP), but `decide` always passes the run's folder.
- **`$TMPDIR`:** a word is read as the folder when its only expansion is a leading `$TMPDIR` or `${TMPDIR}` (unquoted or in double quotes) followed by nothing or `/` (`tmpRest`); `${TMPDIR:-…}`, `$TMPDIRX`, `'$TMPDIR'` and a second `$` are not. A target or argument with a glob or brace character (`*?[{`) is never inside. Only `>` and `>>` count (`2>`, `&>` into the folder still mean no key).
- **Where `> TMPDIR` goes:** on the key of the stage the redirect is in (`cat | jq > TMPDIR`); for a keyed `rpcn_check` first stage, after its key (`rpcn_check lint > TMPDIR`), so the plain `rpcn_check lint` key never covers a write.
- **Beyond the plan (stricter only):** with a tmp dir, a program given by a path inside the folder means no key (the agent writes there with no card, so `<tmp>/rpk connect list` is not `rpk`). Before, such a path got the key of its basename.
- **Integration:** the fake-model test proves the shell's `$TMPDIR` is the run's `agentTmpDir` (the fixture lands in `tmp/<pid>`).

## Plan Change Log

## Review Triage Log

### Pass 1 (thorough: blind-hunter, edge-case-hunter, verification-gap, intent-alignment, quick; 2026-12-05): high 3, medium 2, low 6, false 5, maybe-false 0

| # | Finding | Verdict | Route | Evidence / action |
|---|---------|---------|-------|-------------------|
| 1 | A backslash-newline in a redirect target or path argument (`> $TMPDIR/..\<newline>/x`) keeps the newline in the word's text; `isInside` reads `..\n` as a folder name, bash deletes it as a line continuation, so the write lands outside with the key `printf > TMPDIR` (edge, quick) | high | patch | Probed on `out/`: `printf > TMPDIR`; the reviewer confirmed the bash write outside. The same hole lets `cat <ws>/..\<newline>/../etc/passwd` keep `cat` today (pre-existing, same root cause). Fix in `readWord`: drop `\`+newline (unquoted and in double quotes), as bash does. |
| 2 | `$'TMPDIR'/a`, `$"TMPDIR"/a` and `"$"TMPDIR/a` give `text` `$TMPDIR/a` and `tmpRest`, but bash expands nothing: the write goes to a relative `TMPDIR/…` in the cwd (the workspace) with the key `printf > TMPDIR` (edge) | high | patch | Probed: all three keyed `printf > TMPDIR`. Fix: set `tmpRest` only when the raw word itself starts with `$TMPDIR`, `${TMPDIR}`, `"$TMPDIR` or `"${TMPDIR}`. |
| 3 | `printf -v TMPDIR '\x2fetc'` as an earlier chain part moves `TMPDIR`; a later `> $TMPDIR/a` writes to `/etc/a`, and the chain is keyed `printf ; printf > TMPDIR` (edge) | high | patch | Probed: keyed. Alone `printf -v` sets only a variable; in a chain (new here) it changes later parts. Fix: `printf` with `-v` gets no key. No other read-only program changes shell state. |
| 4 | A dangling symlink in the folder pointing out: `realish` keeps the path (target missing), so `> <tmp>/link` is keyed while `>` creates the target outside (edge) | medium | patch | Probed: keyed. Making the link needs an approved `ln`; the fix is direct: a final component that is a symlink (`lstat`) whose target does not exist is not inside. |
| 5 | Unquoted `$TMPDIR` is read as one path, but bash splits it on whitespace and globs it; macOS's folder holds `Application Support`, so `cat $TMPDIR/a` gets `cat` while reading split paths (blind) | medium | patch | `agentTmpDir` is under the storage folder (`env.ts`), which has a space on macOS. Fix: an unquoted `$TMPDIR` counts only when the folder has no whitespace or glob character; the double-quoted form always. |
| 6 | README's "always asks" list still says any `$…` argument and does not name a program inside the temporary folder (blind) | low | patch | Direct correction. |
| 7 | CHANGELOG wording "the target after `~` and `$TMPDIR` inside it" does not parse (blind) | low | patch | Direct correction. |
| 8 | `99c-assistant.ts` L3008 compares cards to `shellKey(c, ws)` labelled "the rules' key, as the cards got it"; cards now come with the tmp dir (verification-gap) | low | patch | Values still match; label correction only. |
| 9 | With the folder, a `#` comment and a program inside the folder lose a key they have today (`grep x f # note`); the plan's AC says a key may only change from null to a key (intent) | low | reject | Both still ask (no new allow). The `#` rule closes a real hole (`ls # '<nl>rm -rf x<nl>'` keyed `ls` today, bash runs `rm`); recorded in Implementation Notes as stricter than the plan. Kept. |
| 10 | The NO_TMP loop only checks that a key holds no `TMPDIR` or ` ; `, not that it equals today's (verification-gap, quick) | low | reject | `shellKey` without `tmpDir` returns `commandKey`, which differs from before only through `inTmpDir`, false with no folder; the explicit null rows and the story 8.5 tables pin the values. A recorded-baseline table is more than a direct correction. |
| 11 | `1>`/`1>>` into the folder are not read as `>`/`>>` (blind, intent) | low | reject | It still asks (safe); unlikely in the model's commands. |
| 12 | `~/…` rows are only tested with an injected home, never through `decide` (intent) | low | reject | `decide` passes `undefined`, `expandHome` falls back to `os.homedir()` as for every existing `~` row (story 8.5); the manual check uses the user's `~/…` command. |
| 13 | `splitChain` does not model `$'…'`, heredocs or `\r` (blind) | false | reject | Each such part reaches `tokenize`, which refuses an expanding word, `<<` and `\r`: no key. |
| 14 | Chain keys are exact in order and length, limiting savings (blind, intent) | false | reject | The frozen Approach: "the parts' keys joined with ` ; `". |
| 15 | Shell redirects into the folder ask once while Write/Edit there do not (blind) | false | reject | The frozen Never: "No call runs without a card that asks today (no new `allow`)". |
| 16 | The card does not explain what `TMPDIR` means (blind) | false | reject | The frozen Never: no change to the card. |
| 17 | `$TMPDIR` arguments go from null to a key, outside "redirect and chain" (intent) | false | reject | The user's decision in the frozen block: "A `$TMPDIR` argument counts as inside the folder". |

Patches 1-8 applied by the implementer (rules unit tests 20/20; targeted stable 43 passing); the probes for rows 1-5 now give `null`, and the user's command still gives `printf > TMPDIR ; echo`. Re-verified: webview 527/527, stable twice 2218 passing and 1 pending, multiroot 16, `vsce package` and `check:vsix` pass.

## Verification

**Commands:**
- `npm run compile && npm run test:webview` -- expected: pass.
- `npm run compile-tests`, then `env -u WAYLAND_DISPLAY -u DISPLAY -u XDG_SESSION_TYPE ELECTRON_OZONE_PLATFORM_HINT=x11 xvfb-run -a npx vscode-test --label stable --grep "tracer path|rules|assistant|story 70"` -- expected: pass.
- The full stable suite twice, then `--label multiroot` -- all pass; one at a time; never `--label floor`.
- `vsce package` and `check-vsix` -- expected: pass.

**Manual checks:**
- Dev host 1.143.1, one real test run that writes a fixture into its TMPDIR: the card offers **Allow for this session**; after it, the next such call shows "allowed (this session)"; a write into the workspace still asks.


### Orchestrator verification (final, 2026-12-05)

- `npm run compile` and `compile-tests` passed; `npm run test:webview` 527/527.
- The full stable suite twice, after the review patches: both clean, 2218 passing and 1 pending (14 min each). `--label multiroot`: 16 passing. No floor run.
- `vsce package` and `check:vsix`: 72 files, 1.7 MB, no Anthropic package.

## Manual Check

- 2026-12-05, the user, VS Code 1.143.1 dev host, Redpanda Connect 4.120.0, `.vscode-test/story-8-12`, one real test run: a fixture write into the assistant's TMPDIR offers **Allow for this session**, the next write of the same shape runs "allowed (this session)", a write elsewhere still asks: tested, no issues.
