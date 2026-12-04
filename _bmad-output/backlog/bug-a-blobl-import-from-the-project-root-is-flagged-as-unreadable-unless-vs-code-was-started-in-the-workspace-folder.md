---
id: 67
type: bug
title: "A `.blobl` import from the project root is flagged as unreadable unless VS Code was started in the workspace folder"
parent: none
covers: []
after: []
assignee: ""
refined: false
hitl: false
risk: medium
severity: P2
estimate: ""
---

# A `.blobl` import from the project root is flagged as unreadable unless VS Code was started in the workspace folder

## Description

A pipeline that loads its mapping with `mapping: 'from "./flows/<name>.<label>.blobl"'` shows a red squiggle under `from` and a lint error, `failed to read import … no such file or directory`, although the file is there. rpcn-author writes these paths from the project root on purpose: the binary opens a `from` path relative to its working directory. Run and Test mapping start the binary in the workspace folder, so they find the file. The live Bloblang parse and lint start it wherever VS Code was launched. It was found on 2026-12-04 in the 1.143.1 dev host (launched from the repo root, not the workspace folder) on `flows/redpanda_to_iceberg.yaml`, an assistant-authored pipeline. It is older than epic 8. When this bug is fixed, the editor, lint on save and the pre-deploy check resolve a `from` path the same way Run does.

## Reproduction

1. A workspace folder `W` with `flows/redpanda_to_iceberg.yaml`, whose processor is `mapping: 'from "./flows/redpanda_to_iceberg.clean.blobl"'`, and `flows/redpanda_to_iceberg.clean.blobl` beside it.
2. Start VS Code from a different directory, for example `cd <repo root> && code --new-window W`, and open the pipeline.
3. Actual: a red squiggle under `from` on line 10, and the Problems view shows lint's `(10,17) failed to read import: open <launch dir>/flows/redpanda_to_iceberg.clean.blobl: no such file or directory: from`.
4. Expected: no import error, as when the binary runs from `W`.

The binary alone shows the same thing (rpk 4.112.0):

- From `W`: `rpk connect lint flows/redpanda_to_iceberg.yaml` reports only the unset environment variables.
- From the repo root: `rpk connect lint .vscode-test/story-8-12/flows/redpanda_to_iceberg.yaml` also reports `(10,17) failed to read import: open …/rpcn-vscode-byoc-plugin/flows/redpanda_to_iceberg.clean.blobl: no such file or directory: from`.

## Cause Hypothesis

The three callers that spawn the binary without a working directory inherit the extension host's, which is the directory VS Code was launched from:

- the live Bloblang parse (`parseMapping`, wired in `extension.ts`);
- lint on save (`lintFile`, wired in `extension.ts`);
- the cloud pre-deploy check's lint (`lintFile`, passed to `CloudView` in `extension.ts`).

Run (`run.ts`, `cwdFor`) and Test mapping (`bloblangPanel/panels.ts`) use the file's workspace folder, or the file's folder when it has none. The lint and parse adapters already accept a working directory; it is not passed.

## Acceptance Criteria

1. **The import resolves in the editor and in lint**
   **Given** the pipeline and `.blobl` from the reproduction, with VS Code's process started outside the workspace folder
   **When** the pipeline is opened and saved
   **Then** there is no `failed to read import` squiggle or problem, and a `from` path that really is missing is still reported
2. **The pre-deploy check agrees**
   **Given** the same pipeline
   **When** the cloud pre-deploy check runs its lint
   **Then** it reports no import error, as lint on save does
3. **The same folder as Run**
   **Given** a pipeline in a workspace folder, and one opened with no workspace folder
   **When** parse, lint and Run start the binary
   **Then** all three use the same working directory: the file's workspace folder, or the file's own folder when it has none; in a multi-root workspace, each file's own folder
4. **Tests cover the condition found and fixed**
   **Given** the test suites
   **When** they run
   **Then** a test that fails on the defect and passes on the fix lints and parses a project-root `from` import with the process cwd elsewhere, and one covers the multi-root case
5. **Or: no change is needed, with proof**
   **Given** the reproduction
   **When** it is run on the current code
   **Then** the import already resolves, or the report was mistaken, with the evidence recorded in Notes — this supersedes 1 to 4

## References

- parent — none
- skill rule — `assets/rpcn-skills/skills/rpcn-author/references/blobl-files.md`, The path rule
- screenshot — the 2026-12-04 session (story 8.13 manual check), `flows/redpanda_to_iceberg.yaml` line 10

## Notes

- Open question: whether a pipeline opened with no workspace folder should use its own folder (as Run does today) even though rpcn-author's paths assume the project root; matching Run is the default.
- Open question: whether the assistant's lint-after-author step goes through the extension's `lintFile` or only `rpcn_check.py` from the workspace folder; if the former, it hits this bug too.
