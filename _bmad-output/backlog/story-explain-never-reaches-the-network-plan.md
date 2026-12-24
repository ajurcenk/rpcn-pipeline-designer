---
title: 'Explain never reaches the network'
type: 'feature'
ticket: '85'
created: '2026-12-24'
status: 'built'
baseline_revision: '1c4cc56d022177fcd0551f42775611617e2ffee8'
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

**Problem:** Explain refuses writes, shell commands, `run` and `source`. A WebSearch or WebFetch call still asks with a card, as in every mode, so one Allow takes an Explain run onto the network (seen in the story 84 manual check).

**Approach:**
- In `decide`, an Explain run's WebSearch or WebFetch is denied with no card.
- The denial uses a new refusal text in the style of Explain's others, naming what Explain reads instead.
- The other modes keep asking with no session key.
- The README's Explain section lists the denial, and the CHANGELOG notes it.

</frozen-after-approval>

## Implementation Notes

Oneshot: about 40 lines.
- `src/adapters/assistant/rules.ts`: a new exported `EXPLAIN_NO_WEB_TEXT`, a branch before the final `ask` in `decide`, and the header comment.
- `src/test/adapters/assistant/rules.test.ts`: Explain denies both tools through `decide` and `preToolUseDecision`; the other modes still ask.
- `README.md` line 202 and `CHANGELOG.md`.

## Review Triage Log

Quick lens (2026-12-24). Counts: high 0, medium 0, low 2, false 0.
- low, patch: README and CHANGELOG quoted only the first sentence of the refusal; both now quote `EXPLAIN_NO_WEB_TEXT` in full.
- low, patch: the refusal led with "Not searched:" for a WebFetch too; it now reads "Not run: Explain never reaches the network (no web search or fetch); …", in the style of Explain's "Not run:" shell refusal.

## Verification

Results (2026-12-24, after the review patches): compile, lint, compile-tests clean; test:webview 561 passed; full stable twice: 2503 passing (2502 at the baseline plus the new rules test), 1 pending, 0 failing each; multiroot 19 passing; the test settings file unchanged.
