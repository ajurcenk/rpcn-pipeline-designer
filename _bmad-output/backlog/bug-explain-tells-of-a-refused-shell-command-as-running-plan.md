---
title: 'Explain tells of a refused shell command as running in the background'
type: 'bugfix'
ticket: '74'
created: '2026-12-18'
status: 'built'
baseline_revision: '9bb797d5cbd76281b05a2d758a11d473a3481f0e'
route: 'oneshot'
route_source: 'auto'
review: 'thorough'
review_source: 'pinned'
lenses_ran: ['quick']
review_loop_iteration: 0
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Explain refuses a shell command with "Explain runs no shell command but the skills' rpcn_check.py; use the rpcn tools." The text says what is refused, but not that the command did not run, nor which tools list and read the workspace's files. During the 8.17 manual check, the model then claimed a "background check" was running when nothing ran.

**Approach:** Reword `EXPLAIN_NO_SHELL_TEXT` (`src/adapters/assistant/rules.ts`). It says the command did not run, keeps the skills' `rpcn_check.py` exception, and names Read, Glob and Grep (and the rpcn tools) as the way to list and read files. Add a unit test that pins those words. The allowed `rpcn_check` call and the other modes' shell rules are unchanged, and so are `EXPLAIN_NO_RUN_TEXT` and `EXPLAIN_NO_WRITE_TEXT`.

</frozen-after-approval>

## Implementation Notes

Oneshot: one constant (`EXPLAIN_NO_SHELL_TEXT`), one unit test ("bug 74") and one CHANGELOG line. The decision code is unchanged; the existing tests compare the constant by reference.

## Review Triage Log

Quick lens: high 0, medium 0, low 1, false 0.
- **low: the text also refuses a call it names as allowed.** In Explain, a refused `rpcn_check.py run` (bounded, `rules.ts:587`, or unbounded, the story 13 fallback) gets this same text, which named `rpcn_check.py` as the one allowed command. The model could try the `run` again. Patch: the text says "rpcn_check.py checks (never its run)", and the test pins it.

## Verification

**Commands:**
- `npm run compile` and `npm run lint` -- expected: clean.
- `npm run compile-tests`, then `env -u WAYLAND_DISPLAY -u DISPLAY -u XDG_SESSION_TYPE ELECTRON_OZONE_PLATFORM_HINT=x11 xvfb-run -a npx vscode-test --label stable --grep "rules|RPCN AI assistant"` -- expected: pass. Then the full stable suite twice and multiroot once; never `--label floor`.

## Orchestrator verification (2026-12-18)

- `npm run compile` and lint: clean. Targeted run (`rules|RPCN AI assistant`) after the review patch: 236 passing.
- Full stable suite twice: 2400 passing, 1 pending, 0 failing each. `--label multiroot`: 19 passing. No floor run. The test user settings were clean afterwards.
- `vsce package` and `check:vsix`: clean; recompiled afterwards.
