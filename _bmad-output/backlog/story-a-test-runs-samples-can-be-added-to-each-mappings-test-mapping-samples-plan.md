---
title: 'A test run''s samples can be added to each mapping''s Test mapping samples'
type: 'feature'
ticket: '73'
created: '2026-12-08'
status: 'built'
baseline_revision: '53100c9714ed22cc019fc543e62533493f2f3e3a'
route: 'full'
route_source: 'auto'
review: 'quick'
review_source: 'auto'
lenses_ran: ['quick']
review_loop_iteration: 0
context:
  - '{project-root}/_bmad-output/backlog/story-a-test-runs-samples-can-be-added-to-each-mappings-test-mapping-samples.md'
  - '{project-root}/assets/rpcn-skills/skills/rpcn-test/references/samples-format.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** rpcn-test writes its `samples@1` samples to `<name>.samples.json`, the file the Test mapping panel keeps its own samples in (AD-22, `"version": 1`). After a test run the panel can't read its samples ("version must be 1"), and with panel samples present rpcn-test's sample writes are denied (story 9), so its Bloblang sample checks fail. The user also has no way to try a test's inputs in the panel by hand.

**Approach:** The panel's samples move to their own file name (an old panel-format `<name>.samples.json` moves once), and a Test turn's report card gets **Add test samples to Test mapping**, which appends each `samples@1` sample's input to the samples of the processors that load that `.blobl` file.

## Boundaries & Constraints

**Always:** Only the file name changes in AD-22 (format, linking, relink, rename-follows, the lens count unchanged, all on the new name). The extension never writes or moves a `samples@1` file. Adding never removes or renames an existing sample and never changes `selected`; a taken name gets `freeSampleName`'s suffix. Open panels and lenses show the result.

**Never:** No change to rpcn-test or the skills; no samples for inline Bloblang, `generate` or `bloblang` inputs; no automatic add; no change to the report card's other content.

## Decisions (the user, 2026-12-08)

- **The new name** is `<name>.mapping-samples.json` (`flows/p.yaml` → `flows/p.mapping-samples.json`).
- **Content:** a `samples@1` `input` that is a JSON string becomes its raw text; any other value becomes JSON with 2-space indentation; no meta.
- **A shared `.blobl`:** every processor that loads it gets the samples.
- **One plan** (about 1,900 tokens, kept).

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| NEW_NAME | save a sample for `flows/p.yaml` | written to `flows/p.mapping-samples.json`; no `p.samples.json` | No error expected |
| MIGRATE | panel-format `p.samples.json`, no new file | moved once to the new name on first read; panel shows its samples | move fails: the old file is read, a message |
| BOTH | panel-format `p.samples.json` and the new file | the new file is used; the old one is left | No error expected |
| SAMPLES_AT1 | `p.samples.json` is `samples@1`, no new file | never moved or read as the panel's; panel shows no samples, no error | No error expected |
| ACTION | Test turn ended, valid `samples@1` beside `p.yaml` | report card offers **Add test samples to Test mapping** | none or invalid file: no action |
| ADD | the action; `p.shape.blobl` has 2 samples; processor `shape` loads it | `shape`'s samples +2, names kept (suffix if taken), `selected` unchanged; message "Added 2 samples to shape" | No error expected |
| MISSING | a `samples@1` key no processor loads | skipped, named in the message | No error expected |
| INLINE | inline `mapping:` processor | nothing added | No error expected |
| OPEN_PANEL | the action with `shape`'s panel open | the panel shows the new samples | No error expected |
| RENAME | the config renamed after migration | the new-name file follows (AD-22 rename) | as today |

</frozen-after-approval>

## Code Map

- `src/core/samples.ts` -- `samplesFileName` L57-60 (the name), header L1-11; `parseSamplesFile` L136, `serializeSamplesFile` L169, `freeSampleName` L205, `applySampleChange` L277 (`'add'` selects the new sample: add a bulk append that does not).
- `src/adapters/bloblangPanel/sampleStore.ts` -- `samplesUri` L69 (the only caller), `load`/`readText` L408/L72, `queued` L431, `write` L349, `watch` L371, `rekey` L221, `moveFile`/`moveSamplesFile` L248-311, `discard`/`trash` L318-346. Migration goes in the queued read of a URI, before `load`, so it cannot race `moveFile`/`rekey`/the watcher.
- `src/adapters/bloblangPanel/panels.ts` -- `samplesUri` import L151, snapshot `samplesFile` L716-724, page `data-samples` L1955-1961, unreadable state L764-974, `postSamples` L1298-1301 (the store's own writes do not fire `onDidChange`: post explicitly), rename L1461-1511, `importersOf` L1778.
- `src/adapters/vscode/bloblangLens.ts` -- `SAMPLES_GLOB` L37, saved-doc match L69, folder watcher L132, comments L10/L43.
- `src/core/bloblImporters.ts` -- `fromTargetOf` L59 (path from the working directory, bug 67), `bloblangProcessors`; `src/adapters/vscode/workingDirectory`'s `workingDirectoryFor`. A `samples@1` key is a bare name beside the samples file: compare `dirname(pipeline)/key` with each processor's resolved `from` file (absolute).
- Assistant: `src/shared/assistantProtocol.ts` `OPEN_REPORT_ACTION` L656-657 (add the new action id and label beside it); `src/adapters/vscode/assistantView.ts` report card L1106-1115 (actions only when ended), `turnView` L1014, `turnAction` L2470-2489, `reportOfPipeline` L344, `turn.testPipeline` L1632; `AssistantViewOptions` L461-480 + `extension.ts` L392, L523-534 (a new option to add samples through `BloblangPanels`); `webview/src/assistant/Turn.tsx` L155-162 renders actions.
- Rules: `src/adapters/assistant/rules.ts` `TEST_SAMPLES_NAME` L189, `PANEL_SAMPLES_TEXT` L384, `samplesFileKind` L391, L519-533 -- keep the panel-format deny (an unmigrated file can exist).
- Tests with the name (about 45): `90-bloblang-panel.ts` (helper `samplesFile` L1327), `sampleStore.test.ts`, `panels.test.ts`, `bloblangProtocol.test.ts`, fixtures `snapshot-renamed.json`, `snapshot-previous.json`, `webview/src/bloblang/TestPanel.test.tsx`; corpus `test/corpus/*.samples.json` (6 panel-format files: `git mv`), `.gitattributes` L6/L8, `test/corpus/SOURCES.md`, `corpus.test.ts`. Not affected: `rpcnTools.test.ts` (`samples@1`).
- Docs: AD-22 Location L219 and lens L228 (architecture doc), `EXPERIENCE.md` L118-125, `CHANGELOG.md`, README; the change request `rpcn-skills-change-requests/rename-the-samples-file.md` (mark it superseded by this story).

## Tasks & Acceptance

**Execution:**
- [x] `src/core/samples.ts` -- the new name; a bulk append that keeps `selected`; `samples@1` → panel samples (pure, unit-tested) -- NEW_NAME, ADD
- [x] `src/adapters/bloblangPanel/sampleStore.ts`, `panels.ts` -- the new name everywhere; the one-time migration in the queued read; an add-samples entry point that posts to open panels -- MIGRATE, BOTH, SAMPLES_AT1, OPEN_PANEL, RENAME
- [x] `src/adapters/vscode/bloblangLens.ts` -- the new glob and matches -- NEW_NAME
- [x] `src/shared/assistantProtocol.ts`, `assistantView.ts`, `extension.ts` -- the action on an ended Test turn with a valid `samples@1` file; the processors that load each key; the result message -- ACTION, ADD, MISSING, INLINE
- [x] tests: unit (samples, store, lens), `90-bloblang-panel.ts`, `99c-assistant.ts`, webview; the renamed corpus and fixtures -- every row
- [x] docs: AD-22 (one line), `EXPERIENCE.md`, `CHANGELOG.md`, README; the change request marked superseded

**Acceptance Criteria:**
- Given the Bloblang panel, samples, lens, corpus and assistant suites, when they run, then they pass with only the file name changed in their expectations.

## Plan Change Log

- 2026-12-08 (build): `addTestSamples` parses the saved pipeline from disk, not its open document: samples link to the saved file (AD-22), and an open document outside every workspace folder can lag behind the disk (found by the 99c test). The action shows only when the `samples@1` file has at least one mapping. A failed one-time move is logged once per old file (the store has only the log); the panel then reads the old file, and its next write goes to the new name.

## Review Triage Log

### Pass 1 (Quick lens, 2026-12-08)

| # | Finding | Verdict | Evidence | Route |
|---|---------|---------|----------|-------|
| 1 | `panels.ts` `addTestSamples`: the open panel is matched by `entry.path === p.path`, but `p` is parsed from the saved file and `entry.path` follows unsaved edits, so a panel shifted onto `shape`'s saved path takes its samples | medium | `path` "the processor the panel follows" (mapped through each change); `saved` is the saved-file place (L463); with a processor inserted unsaved above `shape`, the new processor's panel has `shape`'s saved path and its own `ref` wins | patch: match by `linkOf(entry.savedRef) === linkOf(linkOfProcessor(p))` |
| 2 | `addTestSamples` reads panel `ref`s before `hold()`, so an in-flight Add label or save relink can change them after they were read | medium | `relinkOnSave` takes the holds first and only then reads refs (L1643); here `appends` was built before the holds | patch: take the holds before building `appends` |
| 3 | `sampleStore.ts` `moveFile`/`discard`: a config renamed (or overwritten, bug 24) before its old panel-format `<name>.samples.json` was ever read: the samples do not follow, or the overwritten config's old samples later migrate into its replacement | medium | migration ran only in `load`; `moveSamplesFile` and `discard` checked only `samplesUri`; before this change both followed `<name>.samples.json` | patch: `moveSamplesFile` migrates the destination's and the source's old file first; `discard` migrates before it trashes |
| 4 | after a failed one-time move, deleting the last sample deletes a missing new-name file (`{failed}`), and the old file's samples come back on the next read | low | real, but only when a rename in that folder failed, where the panel's writes fail too; the fix adds a write path for the old file | reject (low, guard) |
| 5 | `parseTestSamples` accepts a repeated key (`JSON.parse` keeps the last) and never checks `pipeline` against the pipeline beside it | low | rpcn-test writes the file and checks it with `rpcn_check.py` (the readiness list); a hand-made invalid file only gets samples added from what it holds; the fix is a duplicate-key scanner and a new parameter | reject (low, guard) |
| 6 | `assistantView.ts` `testSamplesOfPipeline` strips `.ya?ml` case-sensitively, `legacySamplesFileName` case-insensitively: for `P.YAML` the card checks one file and the add reads another | low | `/\.ya?ml$/` vs `/\.ya?ml$/i` | patch: `testSamplesOfPipeline` uses `legacySamplesFileName` |
| 7 | each click on the action appends the whole set again | low | real, but each click is the user's and its message says what was added; the intent asks for no guard, and adding never replaces | reject (low, guard) |
| 8 | `rules.ts`: the panel-format deny matches only `*.samples.json`, so the panel's file at its new name has no deny | low | rpcn-test writes only `<name>.samples.json` (the clash the deny guarded is gone); a write to `.mapping-samples.json` still goes through the ask rules; the plan keeps the deny for unmigrated files | reject (low) |

## Verification

**Commands:**
- `npm run compile && npm run test:webview` -- expected: pass.
- `npm run compile-tests`, then `env -u WAYLAND_DISPLAY -u DISPLAY -u XDG_SESSION_TYPE ELECTRON_OZONE_PLATFORM_HINT=x11 xvfb-run -a npx vscode-test --label stable --grep "tracer path|Bloblang|samples|assistant|story 73"` -- expected: pass.
- The full stable suite twice, then `--label multiroot` -- all pass; one at a time; never `--label floor`.
- `vsce package` and `check:vsix -- --vsix <file>` -- expected: pass.

**Manual checks:**
- Dev host 1.143.1, a pipeline with a `.blobl` mapping, one real `/test`: the report card's **Add test samples to Test mapping**, the samples in the mapping's Test mapping panel, an old `p.samples.json` moved.

### Orchestrator verification (final, 2026-12-08)

- `npm run compile` and `compile-tests` passed; `npm run test:webview` 533/533.
- Targeted stable (`--grep "tracer path|Bloblang|samples|assistant|story 73"`) after the review patches: 558 passing, with the new RENAME (review) unit test.
- The full stable suite, two runs: 2242 passing, 1 pending, and one failure each in a different test outside this story (Environment view ticket 39 VALUE_DEFAULT; Live Bloblang diagnostics GRAPH AT_END, a timeout in a run that spanned a machine sleep), each passing alone. Recorded in `deferred-work.md`. `--label multiroot`: 16 passing. No floor run.
- `vsce package` and `check:vsix`: 72 files, 1.7 MB, no Anthropic package.

## Manual Check

- 2026-12-08, the user, VS Code 1.143.1 dev host, `.vscode-test/story-8-12/flows/story73` (`orders.yaml`, processor `shape` from `orders.shape.blobl`, an old panel-format `orders.samples.json`): the one-time move to `orders.mapping-samples.json`, one real `/test`, the report card's **Add test samples to Test mapping**, the samples in `shape`'s panel with the saved sample kept and selected: tested, no issues.
