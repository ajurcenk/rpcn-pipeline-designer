---
type: epic
title: "Pipeline unit tests"
parent: initiative-rpcn-vscode-designer
covers: []
after: []
assignee: ""
risk: medium
---

# Pipeline unit tests

## Description

A developer writes, runs and reads a pipeline's `rpk connect test` unit tests without leaving VS Code, by hand or with the RPCN AI Assistant. A pipeline `<dir>/<name>.yaml` keeps its cases in `<dir>/<name>_benthos_test.yaml` beside it (or in its own top-level `tests:`); each case names its `target_processors`, an `input_batch` and the `output_batches` conditions it expects (`json_equals`, `content_equals`, `bloblang`, …), as in `.vscode-test/story-8-12/flows/story73/orders_benthos_test.yaml`. rpcn-test already writes 2 to 4 cases during a `/test` when there is no test file, and runs them (`assets/rpcn-skills/skills/rpcn-test/references/unit-tests.md`); the extension today only lets it create the file (story 8.9's rules) and skips such files in its pipeline lists. There is no way to run them, no editor help in a standalone test file (it holds only `tests:`, so detection, AD-18, does not see a config), and their results show only inside a test report. The spec lists unit tests as a non-goal and the brief names them as the later Test phase; the user brought them into scope on 2026-12-08 (Notes), so this epic's requirements are its own lines below.

## Outcome

A developer checks a pipeline against its expected output from the Testing view, writes and extends its cases with editor help, from a Test mapping sample or with the assistant, and sees exactly which case fails and why.

## Requirements

Source: the user's request and decisions of 2026-12-08 in this conversation, and the probe of the same day (Notes); no parent capability (covers is empty, as for epics 5 to 8).

- E9 (R1) Discovery: the VS Code Testing view lists each `<name>_benthos_test.yaml`/`.yml` in the workspace folders and each config with its own top-level `tests:`, with each case under its file at its line; the list follows file creates, edits, renames and deletes.
- E9 (R2) Run: Run on all tests, on a file or on a case runs `rpk connect test` on the case's pipeline through the RedpandaConnect adapter (the binary of AD-9, the argument builder, the pipeline's own `<name>.resources.yaml` as story 71 passes it, the working directory of bug 67); `rpk connect test` runs whole files only, so Run on a case runs its file and updates every case in it.
- E9 (R3) Results: each case passed or failed, from the binary's text output (`Test '<path>' succeeded|failed`, then per failing case `<name> [line N]:` and its failure lines, ANSI colour codes stripped; `--verbose` names every case); a failure shows its message and, for a JSON mismatch, the expected and actual values as a diff; failing cases are also Problems on their line, cleared by the next run.
- E9 (R4) Schema help: a test file is recognised as a test file, not a pipeline (no lint as a config, no graph, no Run): completion, hover and validation of its keys from the binary's own `tests` schema (`redpanda-connect list --format jsonschema`, `properties.tests`), and the same under a config's inline `tests:`; an unknown key is flagged (the binary itself ignores it).
- E9 (R5) New test file: a command and a CodeLens on a pipeline with no test file write `<name>_benthos_test.yaml` beside it with one starter case (`target_processors: /pipeline/processors`, one `input_batch` message, one `output_batches` condition to fill in) and open it; never over an existing file.
- E9 (R6) Sample to test case: **Add as test case** in the Test mapping panel turns the selected sample's input and the mapping's current output into a case for that processor (its path as `target_processors`, `json_equals` for JSON output, else `content_equals`, the sample's metadata as the message's `metadata`), appended to the pipeline's test file (created when missing) under a unique name; never replaces or reorders a case.
- E9 (R7) Assistant: a **Write unit tests** chip and report-card action, and `/unittests`, run rpcn-test on the pipeline as `/test` does (story 8.9; it writes cases only when no test file exists, and runs them); the turn names the test file and its result, and the Testing view shows the cases. With a test file already there, the action says rpcn-test only runs it. No rpcn-skills change.
- E9 (R8) States: no binary, a test file that does not parse, a run error that is not a case failure (a missing resource, a mock for a label that is gone), and a cancelled run each show what went wrong and what to do, on the file and in the Testing view.

## Done when

1. The `story73` pipeline's `orders_benthos_test.yaml` shows in the Testing view with its 3 cases at their lines, and Run marks each passed; Run on one case runs its file.
2. A wrong expected value fails its case with the expected and actual values, and a Problem on its line that the next passing run clears.
3. In a test file, completion and hover work on its keys, and an unknown key is flagged; the file gets no config lint, graph or Run.
4. New test file, Add as test case and Write unit tests each leave a test file whose cases run and pass.
5. No binary, a broken test file and a missing resource each show their state; integration tests pass in CI on the pinned 4.100.0 and 4.112.0 binaries, and a manual check on the dev host passes.

## Boundaries

A new pure `src/core` model (the test file's cases and their lines, the text-output parser, the case writer), a `tests` adapter (the VS Code test controller and the `rpk connect test` run through the RedpandaConnect adapter), and entry points on the pipeline, the Test mapping panel and the assistant. Not this epic: generating cases without rpcn-test, editing rpcn-test's skill, `--templates`, coverage, a watch mode, Cloud runs, debugging a case.

- Touch point: detection and the YAML editing features (epic 2, AD-18, AD-11, `src/core/detection.ts`, `src/adapters/redhatYaml`) — a test-file kind beside configs, served the schema's `tests` part; owner: this epic.
- Touch point: the RedpandaConnect adapter and argument builder (epic 1, AD-9) — a `test` argument list; owner: this epic.
- Touch point: the Test mapping panel and its samples (epic 4, AD-22, story 73) — the Add as test case action; owner: this epic.
- Touch point: the assistant's Test hand-off (8.9, `assistantView.ts`, `rules.ts`) — the chip, the action and `/unittests`; owner: this epic.

## References

- parent — _bmad-output/initiative-rpcn-vscode-designer/initiative-rpcn-vscode-designer.md
- architecture — _bmad-output/initiative-rpcn-vscode-designer/architecture-rpcn-vscode-designer/architecture-rpcn-vscode-designer.md, AD-9, AD-10 and AD-11 (the generated schema, served to Red Hat YAML only for files the DetectionRegistry accepts), AD-12, AD-13, AD-18, AD-22, AD-26, and Deferred ("Testing (`rpk connect test`), debugging … will build on the RedpandaConnect adapter")
- constraint — _bmad-output/initiative-rpcn-vscode-designer/spec-rpcn-vscode-designer/spec-rpcn-vscode-designer.md, section Constraints (theme only, stable APIs, `^1.100.0`), and Non-goals (unit tests; Source conflict below)
- brief — _bmad-output/initiative-rpcn-vscode-designer/brief-rpcn-vscode-designer/brief-rpcn-vscode-designer.md (the Test phase: "then run `rpk connect test`")
- skill — assets/rpcn-skills/skills/rpcn-test/references/unit-tests.md (when rpcn-test writes, runs and edits a test file), assets/rpcn-skills/skills/rpcn-test/SKILL.md (Step 3)
- example — .vscode-test/story-8-12/flows/story73/orders_benthos_test.yaml (written by rpcn-test on 2026-12-08; not committed)
- research — https://docs.redpanda.com/redpanda-connect/configuration/unit_testing (the test definition format)

## Notes

- Source conflict: spec Non-goals — "Writing or running `rpk connect test` unit tests" (and the architecture's Deferred list) vs the user's 2026-12-08 request. Settled by the Decision below; the spec is not amended now (user, 2026-12-08: noted in the epic only).
- Decision (user, 2026-12-08): a new epic for writing and running `rpk connect test` unit tests, with the assistant generating test files; built before 8.8.
- Decision (user, 2026-12-08): results in the VS Code Testing view (each test file and case, pass or fail, run buttons and gutter icons); failures show the diff and in Problems.
- Decision (user, 2026-12-08): writing by hand gets schema help in test files, a New test file command and CodeLens on a pipeline, and Add as test case from the Test mapping panel.
- Decision (user, 2026-12-08): the assistant's Write unit tests action and `/unittests` run the full rpcn-test check (it has no unit-tests-only mode), writing cases only when no test file exists; no rpcn-skills change request.
- Decision (user, 2026-12-08): Run on one case runs its whole file and updates every case in it (`rpk connect test` runs files, not cases).
- Decision: probe on the user's 4.112.0 binary (2026-12-08): `rpk connect test <pipeline>` finds `<name>_benthos_test.yaml` beside it; a pass prints `Test '<path>' succeeded` (exit 0); a failure prints `Test '<path>' failed`, then `Failures:`, `--- <path> ---`, and per case `<name> [line N]:` with its failure (`batch 0 message 0: json_equals: JSON content mismatch` and the JSON with ANSI-coloured `old => new`), exit 1; `./...` runs every file; an unknown key in a case is ignored, not an error. The pinned 4.100.0 output is recorded by entry 1.
- Decision (user, 2026-12-08): the breakdown: 1 the tracer (Testing view, Run, pass or fail per case); 2 the assistant action, the least certain after the tracer; 3 failure details and states; 4 schema help, its own lane (detection and YAML editing), beside 2 and 3; 5 New test file and the core case writer; 6 Add as test case, after 5's writer; 7 the refactor sweep.
- Decision (user, 2026-12-08): epic 9 is built before the remaining epic 8 stories (8.8, then 8.11).
- Waits on epics 1, 2, 4 and 8 because: the RedpandaConnect adapter and argument builder (1), detection and the YAML editing features (2), the Test mapping panel and its samples (4), and the assistant's Test hand-off (8.9), all done.
- Unknown: whether 4.100.0 prints the same text as 4.112.0, and how a config with its own `tests:` and a test file beside it is reported; entry 1 records both.
