---
id: 68
type: story
title: "A `.blobl` file gets the mapping field's editing features: highlighting, completion, hover, live errors and Test mapping"
parent: none
covers: []
after: []
assignee: ""
refined: false
hitl: false
risk: medium
estimate: ""
---

# A `.blobl` file gets the mapping field's editing features: highlighting, completion, hover, live errors and Test mapping

## Description

A pipeline can keep a mapping in its own file, `<name>.<label>.blobl`, loaded with `mapping: 'from "./<dir>/<name>.<label>.blobl"'`. rpcn-author writes them this way. Opened in VS Code, that file today is plain text: the extension only injects its Bloblang grammar into YAML and offers Bloblang completion, hover, live errors and Test mapping only inside a `mapping` field. When this is done, a `.blobl` file is edited the way a mapping field is: highlighted, with the same completion and hover, live parse errors, and a Test mapping lens that opens the panel of the processor that loads it, with that processor's saved samples.

## Acceptance Criteria

1. **Highlighting**
   **Given** a file ending `.blobl`
   **When** it is opened
   **Then** its language is Bloblang and it is highlighted with the existing Bloblang grammar, as a mapping field is
2. **Completion and hover**
   **Given** a `.blobl` file and a usable binary
   **When** the user types after `this.`, `root.`, `$` or `@`, or a function or method name, or hovers one
   **Then** completion and hover offer what a mapping field offers: the binary's functions and methods with their docs, and the field, variable and metadata names already written above the cursor in that file
3. **Live parse errors**
   **Given** a `.blobl` file with a Bloblang syntax error
   **When** typing stops for about 300 ms
   **Then** the error is underlined at the binary's line and column with its message (source `Bloblang`) and clears once the file parses; a relative `from`/`import` inside it resolves from the working directory, as in bug 67; with no usable binary, or in an untitled file, nothing shows
4. **Test mapping from an importing processor**
   **Given** a `.blobl` file that one pipeline processor in the workspace loads with `from "<path>"` (resolved from that pipeline's working directory)
   **When** the user clicks **Test mapping** on the `.blobl`
   **Then** that processor's test panel opens with its saved samples, and an edit to the `.blobl` reruns it with Run on change on, as an edit to an inline mapping does
5. **Several importers or none**
   **Given** a `.blobl` that two or more processors load, or that none loads
   **When** the user clicks **Test mapping**
   **Then** with two or more, a quick pick names each pipeline and processor and the chosen one's panel opens; with none, a standalone panel opens on the file with an empty input
6. **Mapping fields are unchanged**
   **Given** the existing Bloblang suites (completion, hover, live diagnostics, test panel, samples)
   **When** they run
   **Then** they pass unchanged, and new tests cover criteria 1 to 5, each failing before this work

## Boundaries

- Must not change: Bloblang in YAML mapping fields (highlighting, completion, hover, live errors, the test panel and its samples file); lint and Run of pipelines; the samples file format (AD-22).
- Never write a `.blobl` file except through the user's own edits.

## References

- parent — none
- architecture — `_bmad-output/initiative-rpcn-vscode-designer/architecture-rpcn-vscode-designer/architecture-rpcn-vscode-designer.md`, AD-14 (Bloblang support), AD-21 (one-shot `blobl` parse and `run` test runs), AD-22 (saved samples)
- experience — `_bmad-output/initiative-rpcn-vscode-designer/ux-rpcn-vscode-designer/EXPERIENCE.md`, Component Patterns (YAML editor features) and State Patterns (Bloblang syntax error while typing; Bloblang test panel rows)
- design — `_bmad-output/initiative-rpcn-vscode-designer/brief-rpcn-vscode-designer/bloblang-test-panel-prototype.html`, the test panel (reused as is)
- skill rule — `assets/rpcn-skills/skills/rpcn-author/references/blobl-files.md`, The path rule
- related — backlog bug 67 (`bug-a-blobl-import-from-the-project-root-is-flagged-as-unreadable-unless-vs-code-was-started-in-the-workspace-folder.md`): the working-directory rule and the import rewrite

## Notes

- Decision (the user, 2026-12-04): all four features (highlighting, completion and hover, live parse errors, Test mapping); Test mapping uses the importing processor's panel and samples, and a `.blobl` no pipeline imports gets a standalone panel.
- AD-14, AD-21 and AD-22 describe Bloblang only inside YAML mapping fields; the build amends them for `.blobl` files.
- Open question: an unsaved edit to the `.blobl` — the processor's test run loads the file from disk through `from`, so whether the panel runs the unsaved text (a temporary copy) or saves first, as Run does.
- Open question: whether the standalone panel (no importer) saves samples, and where; the default is no saving, the input kept only while the panel is open.
- Open question: completion and hover inside a `.blobl` are not YAML-detected; whether they apply to every `.blobl` file or only to ones a detected pipeline loads. The default is every `.blobl`.
