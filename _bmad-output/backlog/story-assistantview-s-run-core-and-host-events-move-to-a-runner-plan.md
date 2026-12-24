---
title: "AssistantView's run core and host events move to a runner"
type: 'refactor'
ticket: '83'
created: '2026-12-23'
status: 'built'
baseline_revision: 'a88e66e248d88a73c3ac3d956542121eca3c2565'
route: 'full'
route_source: 'auto'
review: 'thorough'
review_source: 'pinned'
lenses_ran: ['blind-hunter', 'edge-case-hunter', 'verification-gap', 'intent-alignment', 'quick']
review_loop_iteration: 0
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Story 81 left `AssistantView`'s run core and host-event mapping in `src/adapters/vscode/assistantView.ts` (1,258 lines): `run`, `runClaimed`, `addTurn`, `endTurn`, `endBuild`, `openBuiltPipeline`, `event`, the session files and `newConversation`, about 500 lines over about 20 fields. It is the most entangled part, and every assistant story touches it.

**Approach:** Pure refactor. Move them into a runner module under `src/adapters/vscode/assistantView/` over one shared turn store (turns, current, status, error). `AssistantView` keeps the provider, `state`, `receive`, the messaging and the wiring.

## Decisions

- The user, 2026-12-23: move only what the ticket names, plus `stop` and `turn(id)` (they read the moved host and turns); `AssistantView` lands near 750 lines, not the ticket's 450; any further split is a later story.
- The user, 2026-12-23: the runner gets `gating`, `stage`, `approvals`, `review` and `attachments` as constructor arguments; `ViewContext` does not grow module members.
- The user, 2026-12-23: keep the plan whole (about 2,100 tokens) rather than split the store from the runner.

## Boundaries & Constraints

**Always:**
- One turn store object owns `turns`, `current`, `status`, `error`, `turnSeq` and `stepSeq`. The view's `state()`, `ctx` (`turns`, `turn`, `current`, `setStatus`, `nextStepId`) and the runner read and write it live; nobody keeps a copy or a local snapshot across an await. Reassigning `turns` (`filter` in `event`, `= []` in `newConversation`) goes through the store.
- The runner reads `factory`, `idleTimeoutMs` and `now` live, through accessors; a test that sets `idleTimeoutMs` or calls `setHostFactory` after construction still takes effect.
- The re-entrancy order is unchanged: `claimed = true` before the first await, `going` assigned right after `runClaimed` is invoked, the `.finally` order (clear `claimed`, clear `going` only if it is the same promise, then `attachPending`), `host` set just before `host.start` and cleared after, the listener acting only while the runner's `host === host`.
- `post()` is called at the same 14 places and as often as before; `endTurn`, `addTurn` and `endBuild` never post; the `session` event returns before the post.
- Disposal order stays: `stage.dispose`, `host.cancel`, `forgetSession(true)`. The runner exists before the constructor's `deleteStaleSessions()`.
- Every public name of `AssistantView` keeps working with the same behavior (`run`, `newConversation`, `stop`, `running`, `runsStarted`, `conversationSession`, `deleteStaleSessions`, `idleTimeoutMs`, `setHostFactory`, `receive`, `posted`, `state`).
- Story 81's rules hold: arrow-function accessors, no bare method references, modules take `Pick<ViewContext, …>`, no module imports `assistantView.ts` (the lint rule).

**Never:** any user-visible or protocol change; a changed test expected value (tests change only imports or how they reach a moved seam); new behavior, renames of public names, or fixes of bugs found on the way (note them in Implementation Notes instead); a second store or a mirrored field.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| RUN | a prompt runs to the end | same turns, steps, posts and session file as before | No error expected |
| DOUBLE_RUN | `run` called twice before the first await | the second is refused as before (`claimed`) | As before |
| NEW_DURING_RUN | `newConversation` while a run is claimed but has no host yet | waits for `going` as before, then clears | As before |
| APPROVAL_STATUS | Approvals sets the status during a run | the runner's `ended()` sees it (one store) | As before |
| RUNTIME_GONE | the runtime-missing event | turns filtered in the store; `state()` shows it | As before |
| STALE_LISTENER | an event from a cancelled host | ignored (`host === host` guard) | As before |
| DISPOSE | dispose during a run | cancel, then the session is forgotten | As before |

</frozen-after-approval>

## Code Map

Line numbers are `assistantView.ts` at the baseline.
- `src/adapters/vscode/assistantView.ts` -- move out: `stop` 600–606, `run` 608–692, `runClaimed` 694–860, `addTurn` 862–875, `endTurn` 877–911, `endBuild` 913–933, `openBuiltPipeline` 935–955, `event` 957–1109, `deleteSessionFiles` 1116–1126, `forgetSession` 1128–1138, `deleteStaleSessions` 1140–1153, `conversationSession` 1155–1158, `turn(id)` 1160–1162, `newConversation` 1214–1234. Keep thin public delegates for each public name. Fields that move: `turns`, `current`, `status`, `error`, `turnSeq`, `stepSeq` (the store); `claimed`, `going`, `host`, `sessionId`, `retiredSessions`, `runsStarted` (the runner). `factory`, `idleTimeoutMs`, `now` stay on the view and the runner gets accessors. Construction order: `ctx` first, then the modules (comment at 239–240), then the runner, then `deleteStaleSessions()` (281). The mask-change handler clears `t.view` on the store's turns; `dispose` calls the runner's cancel and `forgetSession(true)`.
- `src/adapters/vscode/assistantView/viewTypes.ts` -- `ViewContext` 262–308; `ctx` members `turns`, `turn`, `current`, `claimed`, `host`, `setStatus`, `nextStepId` re-point to the store and the runner.
- `src/adapters/vscode/assistantView/turns.ts` -- stateless helpers on one turn; reuse, do not turn into the store.
- New `src/adapters/vscode/assistantView/turnStore.ts` (the store) and `src/adapters/vscode/assistantView/runner.ts` (the run core). The runner takes `Pick<ViewContext, …>` plus the modules it calls (`gating`, `stage`, `approvals`, `review`, `attachments`) as constructor arguments; `ViewContext` does not grow module members.
- `eslint.config.mjs` 146–154 -- the `../assistantView` import ban; the new files fall under it.
- Tests: no private access anywhere. `src/test/integration/assistantHarness.ts` (sets `idleTimeoutMs` at 265, `setHostFactory`), suites `99c`–`99h`, `src/test/adapters/vscode/assistantView.test.ts` (helpers only). Nothing there should need a change.

## Tasks & Acceptance

**Execution** (compile and run the covering unit tests after each):
- [x] `src/adapters/vscode/assistantView/turnStore.ts` -- the store; the view's fields and `ctx` read it -- one store before anything moves.
- [x] `src/adapters/vscode/assistantView/runner.ts` -- move the run core, session files and `newConversation`; the view delegates -- the main move.
- [x] `src/adapters/vscode/assistantView.ts`, `viewTypes.ts` -- wire the runner, re-point `ctx`, drop moved fields -- the view is the provider, messaging and wiring.
- [x] `src/test/adapters/vscode/` -- a unit test for the store (one reference after `turns` is reassigned; `setStatus` and the runner see each other's writes) -- the Matrix's APPROVAL_STATUS and RUNTIME_GONE.

**Acceptance Criteria:**
- Given the import graph, when it is checked (an import scan, as story 81 did; the repo has no cycle tool), then no new cycle, no import of `assistantView.ts` from `assistantView/`, and `assistantView.ts` is about 750 lines or fewer.
- Given the full stable suite twice and multiroot once, when they run, then every test passes with no expected value changed.
- Given `post` counted at the baseline and after, when compared, then the same 14 call sites in the moved code.

## Implementation Notes

- `turnStore.ts`: `TurnStore` (`turns`, `current`, `status`, `error`, `turnSeq`, `stepSeq`) plus `newTurnStore`, `findTurn`, `nextStepId`, `dropTurn` (the runtime-missing filter). The view holds it as `store`; `ctx.turns`/`turn`/`current`/`setStatus`/`nextStepId` and `state()` read it live.
- `runner.ts`: `Runner(ctx: Pick<ViewContext, 'options' | 'post' | 'mask' | 'now' | 'refreshStage'>, store, modules: RunnerModules, seams: RunnerSeams)`. `RunnerModules` carries `gating`, `stage`, `approvals`, `review`, `attachments`; `RunnerSeams` the live `factory()` and `idleTimeoutMs()` (the clock goes through `ctx.now`). It owns `claim`, `going`, `host`, `sessionId`, `retiredSessions` and the run count, exposed read-only as `claimed`, `currentHost`, `runsStarted`, `conversationSession`. `cancel()` (no log) is the dispose path; `stop()` logs as before.
- The moved bodies are copied unchanged except for the receivers (`this.store.*`, `this.ctx.*`, `this.seams.*`); `this.recheckSkills()` became `this.gating.recheckSkills()` (the view's method was a one-line delegate to it). 14 `post()` call sites in the moved code at the baseline and after.
- `AssistantView`: 698 lines (from 1,258); `runsStarted` is now a getter over the runner (nothing writes it; `extension.ts`'s `Pick` still holds). Public names kept as delegates.
- Import scan: no `../assistantView` import from `assistantView/`; `turnStore.ts` imports only types; nothing imports `runner.ts` but the view and the new test, so no new cycle.
- New test `src/test/adapters/vscode/assistantRunner.test.ts` (a real `Runner` with stub modules and a fake host: RUNTIME_GONE (store and runner), the shared step counter, APPROVAL_STATUS through `ended()`, STALE_LISTENER, DISPOSE), and one integration test in `99c` (the status is `running` again after a card is decided while the run goes on). No existing test changed.
- No bug found on the way.

## Plan Change Log

## Review Triage Log

Pass 1 (2026-12-23; lenses blind-hunter, edge-case-hunter, verification-gap, intent-alignment, quick). Counts: high 0, medium 1, low 10, false 5, maybe-false 0. Quick compared `runner.ts` with the baseline line by line: no code defect.

| # | Lens | Finding | Verdict | Route | Evidence / action |
|---|------|---------|---------|-------|-------------------|
| 1 | verification-gap, edge-case, blind, quick, intent | APPROVAL_STATUS test never runs a run; no check through the view that status returns to `running` after a decision | medium | patch | the test sets `approval` then `newConversation` writes `idle`, so it can't tell one store from two; a run-based unit test plus a 99c view-level assertion requested |
| 2 | blind, quick | RUNTIME_GONE tested only on `dropTurn` | low | patch | no runner `error` event with `runtimeMissing`; a runner-driven case requested (test only) |
| 3 | blind | the shared step counter test bumps `stepSeq` by hand | low | patch | grouped with 2: an interleave of a runner progress event and `nextStepId` requested |
| 4 | blind, quick, intent | DISPOSE test calls the runner itself, not the view's `dispose()` | low | reject | the order is three literal lines in `dispose()` (`assistantView.ts:324-329`), read and matched to the baseline by Quick; a view-level dispose test needs a full view outside the integration host: more than a direct correction |
| 5 | blind | DOUBLE_RUN and NEW_DURING_RUN have no named coverage | false | reject | covered by `99c-assistant.ts:222` ("two requests at once: the second is busy") and `99c-assistant.ts:940` (NEW_CONV busy: the run stops first), both in the full stable runs |
| 6 | blind, intent | the test file is named for the store but mostly tests the runner | low | patch | renamed to `assistantRunner.test.ts` |
| 7 | blind | test stubs cast past the type checker | low | reject | a stub gap fails loudly as a TypeError in the test; typed stubs add complexity |
| 8 | blind | `until()` may be flaky at about 1 s | false | reject | it waits only on fake-host microtasks, not on VS Code; passed in two full runs |
| 9 | blind | the Design Notes sample's types differ from `turnStore.ts` | low | reject | the fix edits this build's plan |
| 10 | blind, intent | the plan records no verification and its status is stale | false | reject | status is `in-review`; the orchestrator records verification below before `built` |
| 11 | blind | `ctx.turn` and `Runner.turn` are two lookups | low | reject | both call one `findTurn` over one store; no divergence possible |
| 12 | blind | `idleTimeoutMs` seam read twice per run | false | reject | the baseline read `this.idleTimeoutMs` twice at the same place (old line 781); the move is exact |
| 13 | blind | `ctx.claimed` and `ctx.host` reach the runner, built after the modules | low | patch | no module reads them during construction today; a one-line doc note requested in `viewTypes.ts` and the constructor comment |
| 14 | blind | no size bound for `runner.ts` (685 lines) | false | reject | not a defect of this change; the user set the scope (move only, about 750 for the view) |
| 15 | quick | `runsStarted` is now a read-only getter, not a writable field | low | reject | nothing in `src` or the tests writes it and `extension.ts:171`'s `Pick` type-checks; reads behave the same |
| 16 | quick | the Implementation Notes say 698 lines, `wc -l` gives 699 | low | reject | the fix edits this build's plan; 699 is within the about-750 bound |

## Design Notes

The store is a plain object with fields, not getters over the view: the runner, `ctx` and `state()` all hold the same object, so a reassigned `turns` is seen everywhere. Example:

```ts
export interface TurnStore { turns: Turn[]; current?: string; status: Status; error?: string; turnSeq: number; stepSeq: number }
// view: this.store = newTurnStore(); ctx.turns = () => this.store.turns
// runner: this.store.turns = this.store.turns.filter(...)
```

## Verification

**Commands:**
- `npm run compile`, `npm run lint`, `npm run test:webview`, `npm run compile-tests` -- expected: clean, pass.
- The full `env -u WAYLAND_DISPLAY -u DISPLAY -u XDG_SESSION_TYPE ELECTRON_OZONE_PLATFORM_HINT=x11 xvfb-run -a npx vscode-test --label stable` -- expected: pass (2494 passing at the baseline). One integration run at a time; never `--label floor`; no `--grep` (it drops `00-activation`). The orchestrator runs it twice, plus multiroot once.
- `git diff <baseline> -- src/test` -- expected: only imports or seam access, no expected value.

**Manual checks:**
- In the 1.143.1 dev host: an assistant run with an approval card, a build that opens the graph, New conversation during a run, reopening VS Code restores the session.

**Results (2026-12-23, after the review patches):** compile, lint, compile-tests clean; test:webview 561 passed; full stable twice: 2501 passing (2494 at the baseline plus 7 new), 1 pending, 0 failing each; multiroot 19 passing; the test settings file unchanged; `git diff <baseline> -- src/test` removes no line; `assistantView.ts` 700 lines. `vsce package` from a copy without the untracked `_bmad-ui/` folder (which `.vscodeignore` does not exclude): 72 files, 1.75 MB; `check:vsix` clean.
