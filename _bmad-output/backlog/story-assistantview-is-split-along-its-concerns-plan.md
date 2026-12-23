---
title: 'AssistantView is split along its concerns'
type: 'refactor'
ticket: '81'
created: '2026-12-22'
status: 'built'
baseline_revision: '58f9520e209924a829e2454132a8a5c8afcab184'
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

**Problem:** `src/adapters/vscode/assistantView.ts` is 2,845 lines. Lines 161–663 hold 54 helpers, types and constants, and the class runs from 665 to 2845 with 100 members, 43 fields and at least 11 concerns. Every assistant story adds to it.

**Approach:** Pure refactor. Move the helpers, types and constants and six cohesive clusters into modules under `src/adapters/vscode/assistantView/`, each reaching the view only through one `ViewContext` of arrow-function accessors. `AssistantView` keeps:
- the provider, `receive`/`post`/`mask`, the wiring;
- the public methods and test seams, as one-line delegates where they moved;
- for now, the run core, the host events and the session files (story 83).

`assistantView.ts` re-exports every name it exports today.

## Decisions

- **The user, 2026-12-22 (after the manual check):** `assistantView.ts` at 1,258 lines is accepted in place of "about 1,100 or fewer". The surplus is the run core and events kept for story 83.
- **The user, 2026-12-22:**
  - the run core and host-event mapping stay in the view; moving them is story 83;
  - the modules live in `src/adapters/vscode/assistantView/`.

## Boundaries & Constraints

**Always:**
- **No behavior change:**
  - every user-visible text, state, card, step, chip, posted state and message is the same;
  - `post()` is called exactly where and as often as today, and a delegate never adds a post;
  - no test's expected value changes. A test may change only its imports.
- **The public surface stays:** every name `assistantView.ts` exports today is still exported from it. Every member `extension.ts` and the tests use keeps its name and behavior on `AssistantView`:
  - state, posted, receive, run, stop, running, runsStarted, visible, onDidChange, ui, accessState, idleTimeoutMs, keep, undo, openFileDiff, openLink;
  - newConversation, sessionKeys, forgetSessionForTest, conversationSession, deleteStaleSessions, refreshStage, compareNotePrevious, keptCopyBytes, turnAction;
  - askAbout, detach, attached, startChip, openEditDiff, pendingContent, pickFixItem, fixFromReport;
  - setHostFactory, setAccessForTest, skills, currentBinary, register, dispose.
- **Live seams:** `ui`, `idleTimeoutMs`, `keptCopyBytes` and `pickFixItem` stay instance fields on the view, which the tests reassign. Modules read them through the context on every use, never copied.
- **One state:** `turns`, `current`, `status`, `error` and `claimed` stay on the view. Modules see the same array and objects through accessors, never a snapshot. `claimed` is read-only outside the view.
- **`this` binding:** the context is arrow functions built in the constructor. No bare method reference is handed to the host or VS Code.
- **The turn render cache:** `t.view` is still cleared on a mask change and in `endTurn`.
- **Layering:**
  - no new module imports `assistantView.ts`;
  - `designLinks.ts` imports from the new module instead, which drops its edge to the view;
  - no new import cycle;
  - `src/adapters/assistant/*` still imports no `vscode`.

**Never:**
- changing logic, texts, the order of side effects, the host or webview protocol, or `rules.ts`;
- moving the run core, `event()` or the session files (story 83).

</frozen-after-approval>

## Code Map

Line numbers are those of `assistantView.ts` at the baseline. The AST map is `/tmp/claude-1000/s/021036763172/scratchpad/s81/out.json`, from `ast.js` in the same folder. Extract in this order; each step must compile and pass the covering tests:

1. **`assistantView/viewTypes.ts` and `assistantView/viewFiles.ts`** (lines 161–663, about 450 lines):
   - the types `Turn`, `OpenApproval`, `StepDecision`, `TurnSnapshot`, `FixPickItem`, `AssistantRunOutcome` and the options and UI interfaces;
   - the constants (`ASSISTANT_VIEW_ID`, `BEFORE_SCHEME`, `PENDING_SCHEME`, `FIX_FROM_REPORT_COMMAND`, `RUN_ASSISTANT_COMMAND`, `DROPPED_STEP_ID`, `WRITE_TOOL_NAMES`, `SKILLS_CHECKOUT_FILES`, …);
   - the pure helpers: `turnFiles`, `readText`/`readBytes`, `firstMissingFolder`, `removeEmptyFolders`, the pipeline predicates (`isPipelineFileName`, `isTestCommand`, `existingTestFile`, `existingTestsHint`, `reportOfPipeline`, `hasTestSamples`, `pipelineExistsForBuild`, `pipelineOfNote`), `skillsSourceOf`/`skillsCopy`/`bundledSkillsDir`, `maskHome`, `linkTarget`.

   `assistantView.ts` re-exports them. `designLinks.ts` imports `FIX_FROM_REPORT_COMMAND` and `isPipelineFileName` from the new module.
2. **`assistantView/gating.ts`**: access, runtime, binary, workspace and skills (958–1070, 811–829, 2817–2826; fields `testBinary`, `testWorkspace`, `testUv`, `hostRuntimeGone`, `postedSkills`). One-line delegates stay on the view.
3. **`assistantView/turnView.ts`**: `turnView`, `maskedTurn`, `times`, `fixOf` (1088–1297 and 2692), over a Turn plus the context. `state()` stays on the view and calls it.
4. **`assistantView/stageStrip.ts`** (1300–1481, without `turnNote`/`turnPipeline`; fields `stageCache`, `stageSeq`, `stageLookup`, `stageLookedUp`, `diskNote`, `stageTimer`): `computeStage`, `refresh`, `schedule`, `testHintOf`, `noteBuildHint`, `dispose`. `refreshStage` delegates.
5. **`assistantView/approvals.ts`**: `approvalsOf`, `trackWaiting` and the approvals methods (2258–2365, 1078–1085). It owns `openQuestions`, `openApprovals` and `sessionApprovals`. `event()` opens questions and approvals through its methods, not the maps. `sessionKeys` and `forgetSessionForTest` delegate.
6. **`assistantView/review.ts`**: Keep/Undo and diffs (2456–2644). It owns `beforeChanged` and `pendingContents`. `register()` keeps the content providers, which call it.
7. **`assistantView/attachment.ts`** (836–931, 938–947, 1330; fields `attachment`, `attachmentFresh`, `pendingAttachment`) and **`assistantView/turnActions.ts`** (2650–2783). Actions call `ctx.run(...)` and read `pickFixItem` live.

The shared context, built once in the constructor:
```ts
interface ViewContext {
  readonly options: AssistantViewOptions; ui(): AssistantViewUi; post(): void; mask(t: string): string; now(): number;
  workspaceFolder(): string | undefined; workspaceFolders(): readonly string[];
  turns(): Turn[]; turn(id: string): Turn | undefined; current(): Turn | undefined;
  attachment(): string | undefined; claimed(): boolean; visible(): boolean;
  host(): AssistantHost | undefined; setStatus(s: AssistantStatus): void; refreshStage(): Promise<void>;
  run(...a: Parameters<AssistantView['run']>): Promise<AssistantRunOutcome>;
}
```
Each module takes only the members it needs.

The post order inside `post()` (the stage on the first post, `trackWaiting`, state, the skills key, `posted`, the message, `changed.fire`) is unchanged.

**What imports from the view, and must keep importing:**
- the unit test: `firstMissingFolder`, `linkTarget`, `maskHome`, `removeEmptyFolders`, `SKILLS_CHECKOUT_FILES`, `skillsCopy`, `turnFiles`, `TurnSnapshot`;
- 99c: `ASSISTANT_VIEW_ID`, `BEFORE_SCHEME`, `PENDING_SCHEME`, `FIX_FROM_REPORT_COMMAND`, `RUN_ASSISTANT_COMMAND`, `bundledSkillsDir`, `FixPickItem`, `AssistantRunOutcome`, `AssistantViewUi`;
- `skillsDownload.test`: `skillsSourceOf`.

No test casts into private fields.

## Tasks & Acceptance

**Execution** (one step per task; compile and run the covering tests after each):
- [x] Step 1: types and helpers; re-exports; `designLinks.ts`'s import.
- [x] Steps 2–7: gating, turn view, stage strip, approvals, review, attachment and turn actions, each through `ViewContext`.
- [x] The header comments: what each module owns, and that the run core and events are story 83's.

**Acceptance Criteria:**
- Given the split, when the full stable suite runs twice and multiroot once, then every test passes, with the same count as before (2484 stable, 19 multiroot), and `git diff` shows no test file changed beyond imports.
- Given the import graph, when it is checked (the scratchpad's `ast.js` or an import scan), then there is no new cycle, no module imports `assistantView.ts`, and `assistantView.ts` is about 1,100 lines or fewer.

## Implementation Notes

- The user approved the plan with "approve and continue" (2026-12-22).

## Plan Change Log

- 2026-12-22 (implementation): `assistantView/turns.ts` added beside the listed modules: the operations on one turn that the view's
  host events and the modules share (`addStep`, `addReply`, `recordDecision`, `stepApproval`, `stepDuration`, `readNote`, `readReport`,
  `foundNote`, `previousCopy`, `turnNote`, `turnPipeline`), as functions of the turn. Without it `approvals.ts` (answered's step row)
  and `review.ts` (Undo reads the note and report again) would need the view. `buildHintOf` went to `viewFiles.ts`, `canStart` and
  `skillsKey` to `gating.ts`, `times` and `fixOf` are functions in `turnView.ts`, `showGraphOf` one in `turnActions.ts`.
- `ViewContext` gained the members the modules need beyond the sketch: `resolved`, `state`, `nextStepId`, `testHintOf`, `computeStage`,
  `approvalsOf`, `approval`, `dropPendingContent`, `askAbout`, `keptCopyBytes`, `pickFixItem` (all arrows reading the view live).
- `assistantView.ts` is 1,257 lines, not about 1,100: what stays by decision (the 130-line header, the run core, `event`, the turn's
  start and end, the session files, `state`, `receive`) is about 900 of them; story 83's move takes the run core and events (~500).

## Review Triage Log

Pass 1 (five lenses): no behavior change found. Quick and Verification Gap compared every moved body with the baseline. high 0, medium 1, low 12 (6 patched, 6 deferred), false 2, plus 1 criterion awaiting the user.
- **medium: the layering rule is checked only by a scratchpad script** (verification-gap). Patch: an `eslint.config.mjs` `no-restricted-imports` block for `src/adapters/vscode/assistantView/**/*.ts` rejecting `../assistantView`, like the AD-26 block.
- **low: `Gating`'s `hostRuntimeGone` and `postedSkills` are public fields the view writes** (blind, quick). Patch: methods.
- **low: `Approvals.withdraw` does not drop its card's pending diff content;** the view pairs the two calls. Patch: `withdraw` drops it itself, in the same order.
- **low: the constructor's `ctx` closures depend on setup order.** Patch: a comment.
- **low: the `viewFiles.ts` header says "pure … No state", but it reads files and removes folders.** Patch: the header.
- **low: cosmetic** (a double blank line, the `fs` import order). Patch.
- **low: ticket text.** Story 81's Description says "thin"; story 83 lists `addStep`/`addReply`, which already moved. Patch: both tickets.
- **deferred to story 83:**
  - the status is written two ways;
  - `ViewContext` is broad, and `recheckSkills` builds `state()`;
  - `fixOf` sits in the render module;
  - the two content providers are wired differently.

  Each is a carried-over shape, with no behavior effect.
- **deferred to story 82:** unit tests for the new modules.
- **false: the stage timer bypasses `refreshStage`.** `refreshStage` is a one-line delegate to `stage.refresh`, so the behavior is identical.
- **false: `designLinks.ts` imports the modules directly.** That is deliberate: it drops `designLinks.ts`'s edge to the view, which the plan asks for.
- **awaiting the user: the line count.** 1,257 against "about 1,100 or fewer". The surplus is the run core and events kept by the user's decision (story 83).

## Verification

**Commands:**
- `npm run compile`, `npm run lint` and `npm run test:webview` -- expected: clean, pass.
- `npm run compile-tests`, then the full `env -u WAYLAND_DISPLAY -u DISPLAY -u XDG_SESSION_TYPE ELECTRON_OZONE_PLATFORM_HINT=x11 xvfb-run -a npx vscode-test --label stable` (a `--grep` that drops `00-activation` fails later suites' setup) -- expected: 2484 passing. One integration run at a time; never `--label floor`. The orchestrator runs the full stable suite twice and multiroot once.
- `git diff --stat -- src/test webview/src` -- expected: imports only.

## Orchestrator verification (2026-12-22)

- The implementer's first full stable run had 1 failure, in `95-environment-view` ticket 39, which the split does not touch. Its suite passed alone 3 times out of 3 (43 passing each), so it was a flake.
- After the review patches: `npm run compile` and lint clean (the new `assistantView/` layering rule is active), `npm run test:webview` 557 passing.
- Full stable suite twice: 2484 passing, 1 pending, 0 failing each, the same count as at the baseline. `--label multiroot`: 19 passing. The test user settings were clean.
- `git diff --stat 58f9520 -- src/test webview/src` is empty: no test file changed.
- `assistantView.ts` is 1,258 lines (from 2,845), accepted by the user (Decisions).
- The user's manual check on 1.143.1 (2026-12-22): no issues.
- `vsce package` and `check:vsix`: clean; recompiled afterwards.
