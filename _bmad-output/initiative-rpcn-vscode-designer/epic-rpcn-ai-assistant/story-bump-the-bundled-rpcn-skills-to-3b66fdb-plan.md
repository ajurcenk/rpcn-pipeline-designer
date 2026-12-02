---
title: 'Bump the bundled rpcn-skills to 3b66fdb'
type: 'chore'
ticket: '16'
created: '2026-12-01'
status: 'built'
baseline_revision: '2d93f2d2255b999b283d3bbafb8d7bb30bbb8825'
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

**Problem:** The bundled skills copy is pinned at rpcn-skills `3afb844`. It has no `rpcn_check.py links` command (which 8.15 needs), no rpcn-design describe mode and no rpcn-author change mode (which 8.13 and 8.14 need).

**Approach:** Re-sync `assets/rpcn-skills` from the sibling checkout at `3b66fdbaa5d4f0bc933b1b7f76145efbdba54afa`, the commit the links integration doc pins, with the existing `scripts/sync-rpcn-skills.mjs`. Then fix whatever the newer skills break in `check-vsix` or the tests. The skills project itself is never edited.

</frozen-after-approval>

## Implementation Notes

- Oneshot: the change is a scripted asset re-sync plus test or expectation updates. The user chose the pin (3b66fdb) on 2026-12-01.

## Review Triage Log

**Pass 1 (Quick lens):** 6 findings. By verdict: medium 2, low 4. 1 patched, 2 deferred to 8.14, 2 sent upstream as a change request, 1 rejected.

| # | Finding | Verdict | Route | Evidence / action |
|---|---|---|---|---|
| 1 | rpcn-author's new change mode writes temp copies under `/tmp`, which are denied, and only rpcn-test runs get the temp-folder prompt rule | medium | patch | `change.md` §4 is new in 3b66fdb, and `promptFor` gave `tmpDirRule` to rpcn-test only. Patched: rpcn-author runs get the rule too, and it now names the change copies. A unit row was added. The agent's tmp folder is already allowed for every skill (`rules.ts` l.309). |
| 2 | `/build` on a note whose pipeline exists may now go into change mode and Edit the pipeline | medium | defer | The boundary holds: Edits of an existing pipeline ask, and a Write over it is denied. How `/build` and `/change` treat an existing pipeline is 8.14's scope (deferred-work.md). |
| 3 | Headless change mode writes `<name>.change.md`, which the write rules don't cover | low | defer | The extension's runs are interactive, so it doesn't arise now. 8.14 decides (deferred-work.md). |
| 4 | The skills disagree on the tested pins (4.117.0 vs 4.120.0) | low | change request | It is upstream text: `rpcn-skills-change-requests/fix-pin-versions-and-the-author-header-doc.md` §1. |
| 5 | rpcn-author's `change-format.md` relies on `handoff-header.md`, which its `shared.txt` doesn't map | low | change request | The same change request, §2, plus §3 (use `$TMPDIR`). |
| 6 | The plan records no verification yet | false | rejected | It is recorded at Finalize, after the suite. |

## Verification

**Commands:**
- `node scripts/sync-rpcn-skills.mjs ../rpcn-skills 3b66fdbaa5d4f0bc933b1b7f76145efbdba54afa` -- expected: `PIN` is the new sha.
- `npm run compile && npm run test:webview`, `vsce package` and `check-vsix` -- expected: pass.
- The full stable suite twice, then `--label multiroot` -- expected: all pass.

**Manual checks:**
- One real design run on the bundled copy in the user's dev host.

### Verification (2026-12-02)

- `node scripts/sync-rpcn-skills.mjs ../rpcn-skills 3b66fdbaa5d4f0bc933b1b7f76145efbdba54afa`: `PIN` is the new sha. The copy is exact against `git archive` of that commit; the reviewer checked it.
- `npm run compile`; `npm run test:webview` 517/517; `--grep "assistant|rpcn tools"` 315 passing.
- `vsce package` and `check-vsix`: 68 files, 1.7 MB, no Anthropic package.
- **The full stable suite, together with the 8.10 CI fix:**
  - **Two clean runs:** 2093 passing and 1 pending each, 15 min each.
  - **Two earlier runs, not counted:** they took 2 h and 11 h while the machine slept or the dev host was in use, and each failed timing tests outside this change.
- `--label multiroot`: 15 passing.

## Manual Check

- 2026-12-02, the user, VS Code 1.143.1 dev host: a real design run on the bundled copy (3b66fdb), tested with no issues.
