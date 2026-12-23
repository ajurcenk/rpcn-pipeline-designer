---
title: 'The assistant integration tests are split into suites'
type: 'refactor'
ticket: '82'
created: '2026-12-22'
status: 'built'
baseline_revision: '071af8ef4651c26485bc359a14ad3779a3166a74'
route: 'full'
route_source: 'auto'
review: 'thorough'
review_source: 'pinned'
lenses_ran: ['quick']
review_loop_iteration: 0
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** `src/test/integration/suites/99c-assistant.ts` is 5,702 lines.
- One top-level suite (`RPCN AI assistant (integration, story 8.1)`, lines 76–5702) holds shared helpers and mutable recorders (lines 78–252), the `suiteSetup`/`suiteTeardown`/`setup`/`teardown` hooks (253–330), 26 top-level tests and 12 nested feature suites.
- Its tests share state, which is how 8.18's `SECRET_8_18` leaked into multiroot.

**Approach:** Move the shared helpers, recorders and hooks into one harness module, `src/test/integration/assistantHarness.ts`. It exposes `useAssistantSuite()`, which registers the same hooks in the calling suite and returns one context object with the helpers and the mutable recorders as properties. Split the tests into one file per feature, in the same order, each wrapping its tests in a top-level suite that calls `useAssistantSuite()`:
- `99c-assistant.ts`: the 26 top-level tests, the chat (8.12), access (8.3);
- `99d-assistant-design.ts`: the Design stage (6), the Author stage (8.7);
- `99e-assistant-test.ts`: the Test hand-off (9), write unit tests (epic 9.2), fix from the report (72);
- `99f-assistant-existing.ts`: existing pipelines (13), change an existing pipeline (14);
- `99g-assistant-runtime.ts`: the runtime (8.2), the latest skills (10);
- `99h-assistant-sdk.ts`: through the Agent SDK and the fake Messages API.

Each is imported in `index.test.ts` where `99c-assistant` is today, in the same order.

## Decisions

- **The user, 2026-12-22:** built after story 81 (done).

## Boundaries & Constraints

**Always:**
- **The same tests:**
  - every test keeps its title, body logic and expected values, and the stable count stays at 2484;
  - a test body may change only how it reaches a shared helper or recorder (`h.approveWith = …` for `approveWith = …`, `h.cards` for `cards`);
  - nested suite titles are kept, and each new file's top-level suite title is "RPCN AI assistant (integration, story 8.1) · <feature>".
- **The same order:** the files run in the order the nested suites ran, so any order-dependent state is the same.
- **Hooks per file:** `useAssistantSuite()` registers the existing `suiteSetup`/`suiteTeardown`/`setup`/`teardown` bodies unchanged in each file's top-level suite. A `suiteTeardown` restores everything its `suiteSetup` set:
  - the view's and access's `ui`, the endpoint and the host factory;
  - the Global settings `resetSettings` touches;
  - the workspace, `ws`, created under `root` and removed.

  After each file, and at the run's end, the test user settings are as before (AC 3).
- **The mutable recorders are per suite:** `useAssistantSuite()` makes fresh arrays and values each time it is called. A file never sees another file's recorded cards or approvals.

**Never:**
- changing production code;
- changing other suites;
- deleting or skipping a test;
- weakening an assertion;
- merging tests.

</frozen-after-approval>

## Code Map

- **The file today:**
  - imports and constants: 1–75;
  - the outer suite: 76;
  - shared helpers and recorders: 78–252 (`api`, `assistant`, `view`, `state`, `turn`, `labels`, `assertBeside`; `root`, `ws`, `binary`, the original UIs and endpoint; `accessUi`, `passingEndpoint`, `resetSettings`; the recorders `approvals`, `shown`, `undoAsked`, `undoWith`, `infos`, `warnings`, `externals`, `copied`, `approveWith`, `cards`, `decided`, `approvalWatch`; `startRun`, `answerPicks`, `assertNoLeak`, `setSkillsPath`, `setSkillsSource`, `localSkills`, `resetWorkspace`, `UNIT_CASES`, `UNIT_LINES`, `withTestingBinary`, `assertShownInTesting`);
  - hooks: 253–330.
- **The nested suites:**
  - chat (8.12) 902; Design (6) 1361; Author (8.7) 1613; Test hand-off (9) 1823; write unit tests (9.2) 2031;
  - existing pipelines (13) 2216; change (14) 2463; fix from the report (72) 2654;
  - runtime (8.2) 2827; latest skills (10) 3151;
  - the Agent SDK and fake Messages API 3546, with its own inner setup and fakes;
  - access (8.3) 5273.
- **Shared fixtures** already live in `src/test/helpers/` (`fakeAssistantHost.ts`, `fakeBinary.ts`, `fakeLogs.ts`, …): reuse them, and do not move them.
- **Index:** `src/test/integration/index.test.ts` imports the suites in order. Replace the `99c-assistant` import with the six files, in order.
- **`ws` and `root`:** tests read them after `suiteSetup`, so the harness context exposes them as getters (`h.ws`) or a live object, never a value copied at registration.
- **Checking the split is lossless:**
  - list every `test(` title per file before and after, with a scratch script; the sets must be equal, 26 top-level and the nested ones;
  - the total stable count must be 2484;
  - `git diff -w` of each test body must show only the helper and recorder reference changes.

## Tasks & Acceptance

**Execution:**
- [x] `assistantHarness.ts`: the helpers, recorders and hooks moved, behind `useAssistantSuite()`.
- [x] The six suite files and `index.test.ts`; `99c-assistant.ts` keeps only its part.
- [x] A scratch title-set check: before = after.

**Acceptance Criteria:**
- Given the split, when the full stable suite runs twice and multiroot once, then 2484 stable tests pass each time and 19 multiroot, with the test user settings unchanged after each run.
- Given the title-set check, when it compares every test title before and after, then the sets are equal; and no `assert` line changed other than through a renamed helper or recorder reference.

## Implementation Notes

- The user approved the plan with "Approve and continue" (2026-12-22).

## Plan Change Log

- **2026-12-22, the run order (accepted by the orchestrator).** The plan's file grouping and its "same order" rule conflict. Following the grouping, access (8.3) runs second instead of last, and fix from the report (72) runs before existing pipelines (13) and change (14). Each file has its own setup and teardown, so no state carries between files. Two full stable runs (2484) and multiroot are the check. The plan also said 26 top-level tests; there are 27 (one after the access suite), kept in 99c.

## Review Triage Log

Quick lens: high 0, medium 0, low 2, false 0.
- **low: the run order changed** (access second instead of last; 72 before 13/14), against the "same order" rule. Accepted (Plan Change Log); the full stable runs and multiroot are the check.
- **low: `99c-assistant.ts`'s header still described the whole old file** (the Author and Test matrices, the embedded SDK). Patched by the orchestrator: the header names what 99c keeps and where each feature went.

Checked and clean:
- the hooks, helpers and recorders match the original exactly;
- fresh recorders per call;
- `root`, `ws`, `binary`, `originalEndpoint`, `undoWith` and `approveWith` are live getters; nothing captures `ws` before `suiteSetup`;
- 203 titles before and after, identical; no `.skip`/`.only`;
- the bodies match line for line once `h.` is normalised;
- no production or other suite file touched.

## Verification

**Commands:**
- `npm run compile`, `npm run lint` and `npm run compile-tests` -- expected: clean.
- The full `env -u WAYLAND_DISPLAY -u DISPLAY -u XDG_SESSION_TYPE ELECTRON_OZONE_PLATFORM_HINT=x11 xvfb-run -a npx vscode-test --label stable` (a `--grep` that drops `00-activation` breaks later suites) -- expected: 2484 passing. One integration run at a time; never `--label floor`. The orchestrator runs it twice, plus multiroot once.

## Orchestrator verification (2026-12-22)

- `npm run compile`, lint and `compile-tests`: clean.
- Full stable suite twice: 2484 passing, 1 pending, 0 failing each (the implementer's run and the orchestrator's), the same count as at the baseline. `--label multiroot`: 19 passing. The test user settings were the same before and after.
- The title-set check (`titles.js`): 203 titles before and after, equal. With `h.` normalised, the bodies match line for line.
- Only test files changed, plus the 99c header comment (orchestrator, after the review).
