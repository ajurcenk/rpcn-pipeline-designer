---
title: 'Allow for this session lets a pipeline file be edited with no card'
type: 'bugfix'
ticket: '77'
created: '2026-12-18'
status: 'built'
baseline_revision: '5972cfab94698f181ed24cd61ce970d074acbeda'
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

**Problem:** A write that is not a stage artifact asks with the rememberable key `tool`, so once the user picks "Allow Edit for this session" (or Write), every later Edit of an existing pipeline file outside change mode lands with no card and no diff: in a `/design` turn, through 8.14's "Update the design note" chip, or in rpcn-author (epic 8 retrospective R2, AI-2).

**Approach:** In `decide()`, a Write, Edit, MultiEdit or NotebookEdit of an existing pipeline file asks with `sessionKey: null` in every mode, so it is never remembered and its card offers no Allow for this session. A pipeline file is the run's own pipeline files by name (`isOwnPipelineFile`), any existing `.blobl`, any existing `<name>.resources.yaml`/`.yml`, and any existing `.yaml`/`.yml` that is a Redpanda Connect config by content (`core/detection`), all outside dot-folders. Change mode's diff cards, the stage artifacts that go with no card, and every other remembered key are unchanged.

**Decision (the user, 2026-12-17):** never remember a pipeline edit, rather than scoping keys to a mode.

</frozen-after-approval>

## Implementation Notes

Oneshot: about 90 lines in `src/adapters/assistant/rules.ts` and the tests.

- **`rules.ts`:**
  - New exported `isExistingPipelineFile(workspace, p, pipeline)`. It is true for an existing file outside dot-folders that is the run's own pipeline file by name, any `.blobl`, any `*.resources.yaml`/`.yml`, or a `.yaml`/`.yml` that `isRedpandaConnectConfig` accepts by content.
  - In `decide()`'s write branch, after the run-created allow, an `ask` helper turns the session key into `null` for such a file, in the describe and stage-artifact asks. Denies and allows are unchanged.
  - Change mode is left as it was: `decideChange` already asks with no key for every existing file (review).
  - Extensions are matched case-insensitively (`Orders.YAML`, `x.BLOBL`; review).
- **Expected values changed on purpose.** Each one was the bug's own behavior, where an edit of an existing pipeline file got a rememberable key:
  - `rules.test.ts`, 8.7: a design-turn Write of the run's own `x.yaml` ('only a build'), an Edit of `x.yaml`, and a Write of an existing `x.blobl`;
  - `rules.test.ts`, 14: rpcn-author's Edit of `p.yaml` outside change mode;
  - `99c-assistant.ts`, 8.7 EDIT_EXISTING: the Edit of `x.resources.yaml`.

  Non-pipeline YAML (`docker-compose.yml`, `other.yaml` with no pipeline keys, CI) keeps its key.
- **New test:** "bug 77" in `rules.test.ts` covers the helper, the design, author, describe and change modes, `canUseToolDecision`, and the files that keep their key.
- **Integration test (review):** "bug 77 (fake model)" in `99c-assistant.ts`. After Allow Edit for this session on a Markdown file, an Edit of an existing pipeline still shows its card with no session key. That card is denied and the pipeline is unchanged. The next Markdown Edit is remembered.
- `CHANGELOG.md`: one Fixed line.
- Targeted run (`rules|RPCN AI assistant`): 234 passing, 0 failing.

## Review Triage Log

Quick lens: high 0, medium 1, low 2, false 1, rejected 1, deferred 1.
- **medium: AC 4 is not tested through the view** (no test fills the session memory first). Patch: the "bug 77 (fake model)" integration test.
- **low: the change-mode wrap changed nothing,** and the note claiming it did was wrong: `decideChange` already gave every existing file a null key. Patch: the wrap is removed and the note corrected. The new unit assertion on another pipeline in change mode stays as a pin.
- **low: case-sensitive extensions** (`Orders.YAML` on macOS). Patch: `/i`.
- **rejected (low): NotebookEdit is untested.** A NotebookEdit of a YAML file is not a real call, and `pathOf` covers `notebook_path` already.
- **deferred: a pipeline matched only by the user's `redpandaConnect.filePatterns`**, or a template, is not detected by content. The approved intent detects by content (`core/detection`), and the rules have no settings (`deferred-work.md`).
- **false: verification incomplete.** The orchestrator's full runs follow the review.

## Verification

**Commands:**
- `npm run compile` and `npm run lint` -- expected: clean.
- `npm run compile-tests`, then `env -u WAYLAND_DISPLAY -u DISPLAY -u XDG_SESSION_TYPE ELECTRON_OZONE_PLATFORM_HINT=x11 xvfb-run -a npx vscode-test --label stable --grep "rules|RPCN AI assistant"` -- expected: pass. Then the full stable suite twice and multiroot once; never `--label floor`.

## Orchestrator verification (2026-12-18)

- `npm run compile` and lint: clean.
- Targeted run after the review patches (`rules|RPCN AI assistant`): 235 passing.
- Full stable suite twice: 2399 passing, 1 pending, 0 failing each (18 min each). `--label multiroot`: 19 passing. No floor run. The test user settings were clean afterwards.
- `vsce package` and `check:vsix`: clean; recompiled afterwards.
