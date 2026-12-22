---
title: "The hover on a pipeline's input: and output: keys shows rows of || bars instead of their description"
type: 'bugfix'
ticket: '66'
created: '2026-12-22'
status: 'built'
baseline_revision: '1ec9ad63f4827042c205c560744b1af3f80f0c5f'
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

**Problem:** Hovering a pipeline's top-level `input:` or `output:` (and `buffer:`, `metrics:`, `tracer:`) shows rows of `||` instead of the property's description. Red Hat YAML's `getHover` replaces the description with the branches' titles and descriptions joined by `" || "` when it counts as many matching entries on the node as the `anyOf` has branches. The extension's transformed schema gives every category `allOf[0].anyOf` branches with no title, no description and no `required`, so every branch matches.

**Approach:** In `transformSchema` (`src/core/schema.ts`), after `dropRequired` and the doc merge, append one never-matching branch, `{ properties: {}, not: {} }`, to every `definitions[<category>].allOf[0].anyOf`. Its unique `properties` object means Red Hat's count no longer reaches the branch count, so the hover shows the property's own description. Bump `TRANSFORM_VERSION` to 7, because the cached schema changes.

The fix was measured against a real Red Hat YAML 2.0.0 server (harness in the session scratchpad):
- the hover is fixed;
- completion under `input:` (86 items) and `output:` (91), and field completion inside components, are identical, with no duplicates;
- diagnostics are identical on a valid pipeline, an empty `file:`, a partial config, `input: 5` and an unknown component;
- `catalogue.ts`, `schemaFields.ts` and story 2.17's required fields are unchanged.

The other tried fixes failed: `{not: {}}` and `false` still join, and `{type: 'null'}` adds a warning.

</frozen-after-approval>

## Implementation Notes

- **`src/core/schema.ts`:** a new `guardHoverJoin` step after `dropRequired` appends `{ properties: {}, not: {} }` to every non-empty `definitions.<cat>.allOf[0].anyOf`. The header comment explains it, and `TRANSFORM_VERSION` goes from 6 to 7.
- **Tests:**
  - `schema.test.ts` VERSION now expects 7, its intended change.
  - A new HOVER_GUARD unit test: the guard branch is last in every category, and the component names are unchanged.
  - A new `10-schema.ts` integration test: the hover on `input:` and `output:` shows their description with no `||`, and completion under `input:` offers `stdin` and `generate` with no duplicates.
- A narrowed `--grep` run failed 8 suites with "extension not activated", because the filter dropped the activation suite's test. The full runs pass.

## Review Triage Log

Quick lens: high 0, medium 0, low 4 (3 patched, 1 deferred), false 0.
- **low: `dropRequired` lost its doc comment;** `guardHoverJoin` sat between them, in the `required` section. Patch: `guardHoverJoin` moved below `dropRequired`.
- **low: the step ran before the doc merge,** while the Intent says after it (harmless: `mergeDocs` skips the empty `properties`). Patch: `guardHoverJoin(body)` now runs after the doc merge, as the Intent says.
- **low: AC 2's "no new warnings" is not pinned by the new test.** The full stable runs passed the `10-schema`, gap and lint suites twice (2470 passing). Patch: the bug 66 integration test also asserts no schema diagnostic on its valid pipeline.
- **deferred: AD-10 in the architecture does not mention the guard branch.** A fix would edit the architecture, so it goes to `deferred-work.md`.

## Verification

**Commands:**
- `npm run compile` and `npm run lint` -- expected: clean.
- `npm run compile-tests`, then `env -u WAYLAND_DISPLAY -u DISPLAY -u XDG_SESSION_TYPE ELECTRON_OZONE_PLATFORM_HINT=x11 xvfb-run -a npx vscode-test --label stable --grep "schema|completion|lint|hover|gap|required"` -- expected: pass. Then the full stable suite twice and multiroot once; never `--label floor`.

## Orchestrator verification (2026-12-22)

- `npm run compile` and lint: clean. The test runner's stable label is now VS Code 1.151.1. The manual check ran on 1.143.1.
- Full stable suite twice: 2470 passing, 1 pending, 0 failing each. Multiroot: 19 passing.
- After the review patches (the step after the doc merge, the comment moved, the diagnostics assertion): the schema, completion, lint and Bloblang suites with activation passed (130). One more full stable run: 2470 passing, 0 failing. Multiroot: 19 passing. The test user settings were clean.
- `vsce package` and `check:vsix`: clean; recompiled afterwards.
- The user's manual check on 1.143.1 (2026-12-22): no issues.
