---
id: 73
type: story
title: "A test run's samples can be added to each mapping's Test mapping samples"
parent: none
covers: []
after: []
assignee: ""
refined: false
hitl: false
risk: medium
estimate: ""
---

# A test run's samples can be added to each mapping's Test mapping samples

## Description

When rpcn-test tests a pipeline, it writes `<name>.samples.json` (`samples@1`): for each `.blobl` mapping the pipeline loads, named sample inputs and the output each should give. The mapping's **Test mapping** panel keeps its own samples in a file of the same name and another format (AD-22, `{"version": 1, …}`), so after a test run the panel cannot read its samples, and rpcn-test can overwrite samples the user saved. When this is done, the panel's samples file has its own name, and the test turn's report card offers **Add test samples to Test mapping**, which adds each test sample's input to its mapping's Test mapping samples, so the user can run the mapping on the test data by hand.

## Acceptance Criteria

1. **The panel's samples file has its own name**
   **Given** a config `flows/p.yaml` with Test mapping samples
   **When** the panel saves or reads them
   **Then** they live in `flows/p.<new name>.json` (named in the plan), never `p.samples.json`; an existing `p.samples.json` in the panel's format (`"version": 1`) is moved to the new name once, and one in `samples@1` format is left as it is and never read as the panel's
2. **The action after a test**
   **Given** a Test turn ended and `<name>.samples.json` beside the pipeline is valid `samples@1`
   **When** the report card shows
   **Then** it offers **Add test samples to Test mapping**; with no samples file, or one that is not valid `samples@1`, it is not offered
3. **Adding never replaces**
   **Given** the action is clicked
   **When** the samples are added
   **Then** for each `samples@1` mapping key, the samples of the processor (in the pipeline) whose `.blobl` file it is gain one sample per test sample (its `name` and `input` as content, no meta); a name that already exists gets a suffix, existing samples and the selected one are unchanged; a mapping the pipeline no longer loads is skipped and reported; the result says how many samples were added to which mappings, and open panels show them
4. **Inline mappings**
   **Given** a `mapping:` processor with inline Bloblang
   **When** the action runs
   **Then** it gets nothing (`samples@1` covers `.blobl` files only)
5. **Tests cover it**
   **Given** the samples, Bloblang panel and assistant suites
   **When** they run
   **Then** they pass, and new tests cover criteria 1 to 4, each failing before this work

## Boundaries

- Must not change: rpcn-test's `<name>.samples.json` (`samples@1`) is never written by the extension; the panel's samples format, linking, relink and rename rules (AD-22) except the file name; the test hand-off (8.9); the skills (no change request).

## References

- parent — none
- architecture — `_bmad-output/initiative-rpcn-vscode-designer/architecture-rpcn-vscode-designer/architecture-rpcn-vscode-designer.md`, AD-22 (the samples file's location; amended by this story)
- skill format — `assets/rpcn-skills/skills/rpcn-test/references/samples-format.md` (`samples@1`)
- related — epic 8 story 8.9, Test hand-off (the report card); `src/core/samples.ts` (`samplesFileName`), `src/adapters/bloblangPanel/sampleStore.ts`, `src/adapters/vscode/bloblangLens.ts` (the sample count)

## Notes

- Decision (the user, 2026-12-08): the source is rpcn-test's `samples@1` file only (not the test cases' inputs); an action on the test turn's report card, never automatic; the panel's file is renamed (rpcn-test keeps `<name>.samples.json`); filed as a backlog story and built after 8.14 is done, before 8.8.
- Found while filing: both writers use `<name>.samples.json` today, in two formats.
