---
title: 'The bundled rpcn-skills are re-pinned to a revision with rpcn-explain'
type: 'chore'
ticket: '84'
created: '2026-12-24'
status: 'built'
baseline_revision: '8c89a87626b57712d36b09c6f8478b01f5ea57d1'
route: 'full'
route_source: 'auto'
review: 'quick'
review_source: 'auto'
lenses_ran: ['quick']
review_loop_iteration: 0
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** The bundled skills copy (`assets/rpcn-skills`, PIN `3b66fdba`) lacks rpcn-explain and 62 later rpcn-skills commits. The new copy also adds `rpcn_check.py source`, which fetches Redpanda Connect source from GitHub. Today the assistant's shell rule would allow it with no card in every mode, Explain included.

**Approach:** Refresh the copy to rpcn-skills `ec6aa38` with the repository's sync script. Make `source` denied in Explain and asking elsewhere. Keep rpcn-explain off the model's skills allow-list. Make the package check expect rpcn-explain. Record each change request's outcome.

## Decisions

- The user, 2026-12-24: pin `ec6aa38`.
- The user, 2026-12-24: `rpcn_check.py source` is denied in Explain, and asks with the normal card (Allow once / for this session) in the other modes.
- The user, 2026-12-24: rpcn-explain stays off `RPCN_SKILLS` (the model's allow-list) until the component-questions story. The `path` and `latest` sources are not made to require it.

## Boundaries & Constraints

**Always:**
- The copy changes only through `node scripts/sync-rpcn-skills.mjs <rpcn-skills checkout> ec6aa38`. Never hand-edit `assets/rpcn-skills` or the checkout.
- Every other `rpcn_check.py` subcommand keeps its decision in every mode (`run` keeps `boundedRunArgs`, denied in Explain).
- Explain gains no shell command, write or network access.

**Never:**
- Add rpcn-explain to `RPCN_SKILLS`, or to the `path`/`latest` validation lists.
- Add a `source` in-process tool.
- Route component questions.
- Edit rpcn-skills.
- Change a test's expected value, except one that names the skills copy, or Explain's refusal text where it names what Explain runs.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| SOURCE_EXPLAIN | Explain run, `uv run <skills>/…/rpcn_check.py source caches redpanda` | denied, with Explain's refusal text (it names `source` as not run) | the agent gets the refusal; nothing runs |
| SOURCE_OTHER | design/build/test/change run, the same command | an approval card; Allow runs it, Deny refuses; "for this session" remembers the key `rpcn_check source` | as any asking command |
| OTHER_SUBCOMMANDS | `binary`, `list`, `fields`, `lint`, `blobl`, `test`, `hash`, bounded `run` | the same decision as at the baseline, per mode | unchanged |
| HIDDEN_SKILL | the real SDK run (99h) | the model's skill listing names rpcn-design, rpcn-author, rpcn-test, and not rpcn-explain | No error expected |
| PACKAGE | `vsce package` + `check:vsix` | the VSIX holds the four SKILL.md files, and the check fails when rpcn-explain's is missing | the check names the missing file |

</frozen-after-approval>

## Code Map

- `scripts/sync-rpcn-skills.mjs` -- run it. It copies `skills/` and `.claude-plugin/` and writes PIN. It refuses a dirty checkout; the checkout is clean on `main`.
- `src/adapters/assistant/rules.ts` -- `rpcnCheckSubcommand` 191–232 accepts any `^[a-z][a-z-]*$` subcommand; only `run` is special (`boundedRunArgs` 225; denied in Explain ~610). `decide` 607–615. The session key is `rpcn_check <subcommand>` (1102–1119). `EXPLAIN_NO_SHELL_TEXT` ~340 says "rpcn_check.py checks (never its run)": extend it to name `source` too. Add `source` beside `run`: deny in Explain, ask elsewhere.
- `src/adapters/assistant/host.ts:18` `RPCN_SKILLS` -- leave it. `agentSdkHost.ts:598-599` passes it as `skills`.
- `src/adapters/assistant/skillsDownload.ts:39-45` -- built from `RPCN_SKILLS`; leave it.
- `scripts/check-vsix.mjs:106` -- add `rpcn-explain` to the SKILL.md list.
- `src/adapters/assistant/agentSdkHost.ts:138` `tmpDirRule` -- keep it. Add a comment that the skills now use the temp folder the host names (change request fix-pin-versions…, landed), so the rule names that folder.
- `src/adapters/assistant/agentSdkHost.ts:110` `PREFER_TOOLS_RULE` -- keep it; prefer-host-rpcn-tools has not landed.
- Tests on the real copy:
  - `src/test/adapters/assistant/rpcnTools.test.ts:19-20` and `skillsDownload.test.ts:32` (`copyMinVersion` stays '4.100.0');
  - `src/test/integration/suites/92-design-links.ts:269`;
  - `src/test/integration/suites/99h-assistant-sdk.ts` (the real SDK and plugin against the fake Messages API; assertions 56, 109, 378–409);
  - `99c-assistant.ts:66` and `fakeGitHub.ts`.
- The change requests in `_bmad-output/initiative-rpcn-vscode-designer/epic-rpcn-ai-assistant/rpcn-skills-change-requests/`: fix-pin-versions… landed. prefer-host-rpcn-tools, links-card-fields and rpcn-test-no-processors-unit-tests did not.
- `README.md` and `CHANGELOG.md` -- mention the new pin, and that `source` asks (and is denied in Explain).

## Tasks & Acceptance

**Execution:**
- [x] `assets/rpcn-skills/` -- run the sync script at `ec6aa38`; check that PIN names it -- the re-pin.
- [x] `src/adapters/assistant/rules.ts` -- `source` denied in Explain, asking elsewhere; Explain's refusal text names it -- the Matrix rows SOURCE_EXPLAIN and SOURCE_OTHER.
- [x] `src/test/adapters/assistant/rules.test.ts` -- SOURCE_EXPLAIN, SOURCE_OTHER and OTHER_SUBCOMMANDS per mode.
- [x] `src/test/integration/suites/99h-assistant-sdk.ts` -- HIDDEN_SKILL: the listing the fake Messages API receives has no rpcn-explain.
- [x] `scripts/check-vsix.mjs` and its test in `src/test/scripts/agentRuntimeScripts.test.ts` -- PACKAGE.
- [x] `agentSdkHost.ts` comment, change request status lines, `README.md`, `CHANGELOG.md` -- record the outcome.

**Acceptance Criteria:**
- Given the copy, when compared with `git -C <rpcn-skills> archive ec6aa38 skills .claude-plugin`, then it matches byte for byte and PIN is `ec6aa38`'s full hash.
- Given the full stable suite twice and multiroot once, when run, then all pass, and the only changed expected values are the ones the Boundaries allow.
- Given the four change requests, when read, then each status line says whether it landed in `ec6aa38`.

## Implementation Notes

- Re-pin: `node scripts/sync-rpcn-skills.mjs ../rpcn-skills ec6aa38`; PIN is `ec6aa3875ed5abc28a149e64035248555cc3e808`; `diff -r` against `git archive ec6aa38 skills .claude-plugin` is empty.
- `rules.ts` `decide`: a recognised `rpcn_check source` call is denied in Explain (`EXPLAIN_NO_SHELL_TEXT`, now "(never its run or source)") and asks elsewhere with `shellKey` (`rpcn_check source`). A `source` call with an argument outside the folders is not recognised and falls to the general rule (Explain denies, others ask), as for any subcommand.
- The only changed expected value: rules.test.ts's bug 74 test now looks for "never its run or source" (Explain's refusal text, allowed by the Boundaries).
- HIDDEN_SKILL: the other three skills' descriptions at `ec6aa38` say "component or field questions (use rpcn-explain)", so the request body names rpcn-explain; the 99h assertion is on the listing entry `rpcn-skills:rpcn-explain`, which never appears.
- Verification (2026-12-24): compile, lint, compile-tests clean; test:webview 561 passed; stable 2502 passing (two runs before the 99h assertion was compiled in, one full run with it); multiroot 19 passing; `vsce package` + `check:vsix` pass, with the four SKILL.md files in the VSIX.
- Change requests: fix-pin-versions landed in `ec6aa38` (pins 4.123.0 everywhere, `handoff-header.md` in rpcn-author's `shared.txt`, host-named temp folder); prefer-host-rpcn-tools, links-card-fields and rpcn-test-no-processors-unit-tests did not.

## Plan Change Log

## Review Triage Log

Pass 1 (2026-12-24; lens quick). Counts: high 0, medium 1, low 2, false 2, maybe-false 0.

| # | Finding | Verdict | Route | Evidence / action |
|---|---------|---------|-------|-------------------|
| 1 | only one full stable run has the final 99h code | false | reject | the orchestrator runs the full stable suite twice and multiroot once on the final tree before `built` (the plan's Verification) |
| 2 | the manual checks are not recorded | false | reject | they are the user's check after `built` |
| 3 | README "Allow for this session" list: `rpcn_check` "plain form runs without asking" and "Only read-only programs can be remembered" are now wrong for `source` | medium | patch | `decide` asks for `source` with key `rpcn_check source`; `source` fetches from raw.githubusercontent.com; the bullet and the list's opening corrected |
| 4 | README ~29: "and Explain it denies it; another copy's ask" is garbled | low | patch | rewritten plainly |
| 5 | `rules.ts` header's Bash bullet names `run` as the only exception | low | patch | `source` added there (a direct correction) |

## Verification

**Commands:**
- `npm run compile`, `npm run lint`, `npm run test:webview`, `npm run compile-tests` -- clean, pass.
- The full `env -u WAYLAND_DISPLAY -u DISPLAY -u XDG_SESSION_TYPE ELECTRON_OZONE_PLATFORM_HINT=x11 xvfb-run -a npx vscode-test --label stable` -- pass (2501 at the baseline). One run at a time, no `--grep`, never `--label floor`.
- `npx -y @vscode/vsce package -o <scratch>.vsix` then `npm run -s check:vsix -- --vsix <file>` -- pass, with rpcn-explain's SKILL.md in the list.

**Manual checks:**
- In the 1.143.1 dev host:
  - a `/design` and a `/build` still run;
  - the view's skills line shows the new commit;
  - an Explain question that makes the agent try `source` is refused.

**Results (2026-12-24, orchestrator, after the review patches):** compile, lint, compile-tests clean; test:webview 561 passed; full stable twice: 2502 passing (2501 at the baseline plus the new rules test), 1 pending, 0 failing each; multiroot 19 passing; the test settings file unchanged; the copy matches `git archive ec6aa38 skills .claude-plugin` byte for byte; `vsce package` 89 files, 1.83 MB, and `check:vsix` clean with the four SKILL.md files.
