---
id: 69
type: story
title: "Jump between a mapping that loads a `.blobl` file and the file"
parent: none
covers: []
after: []
assignee: ""
refined: false
hitl: false
risk: low
estimate: ""
---

# Jump between a mapping that loads a `.blobl` file and the file

## Description

A pipeline processor whose mapping is `from "./flows/<name>.<label>.blobl"` and the `.blobl` it loads are edited side by side, but today the user has to find the file in the Explorer to go from one to the other. When this is done, the YAML's `from` path is a link, the processor has an **Open <file>** lens and its graph node an **Open <file>** action, and the `.blobl` has a line-1 lens back to the processor's mapping line in its pipeline. Story 68 made `.blobl` files a Bloblang language with a Test mapping lens and an importer finder; this story reuses that finder and the path rule.

## Acceptance Criteria

1. **The path is a link**
   **Given** a detected pipeline whose processor's mapping is `from "<path>"`, `<path>` resolving (with the shared working-directory rule, bug 67) to an existing file
   **When** the user Ctrl+clicks the path, or runs Go to Definition (F12) on it
   **Then** the `.blobl` opens; a path that resolves to no file is not a link and opens nothing
2. **The mapping's lens**
   **Given** the same processor
   **When** the YAML is shown
   **Then** beside its **Test mapping** lens an **Open <file name>** lens opens the `.blobl`; a processor with an inline mapping, or a missing file, has no such lens
3. **The graph node's action**
   **Given** the graph of that pipeline
   **When** the user uses the processor node's **Open <file name>** action, by mouse or keyboard
   **Then** the `.blobl` opens in the YAML's editor group, not in the graph's; a node with an inline mapping has no such action
4. **Back from the `.blobl`**
   **Given** a `.blobl` that one or more processors load
   **When** the user clicks its line-1 **Open in <pipeline file> › <processor>** lens
   **Then** the pipeline opens with the cursor on that processor's mapping line; with two or more importers the lens says **Open in pipeline…** and a quick pick names each pipeline and processor (Escape opens nothing); with none, there is no lens
5. **Nothing else changes**
   **Given** the existing lens, graph, link and `.blobl` suites
   **When** they run
   **Then** they pass, and new tests cover criteria 1 to 4, each failing before this work

## Boundaries

- Must not change: the graph's read-only rule (AD-1: the action only navigates), Test mapping's lenses and panels, story 68's importer rules, the design links' lenses (8.15) on line 1 of a pipeline.
- Never write a `.yaml` or `.blobl` file.

## References

- parent — none
- related — backlog story 68 (`story-a-blobl-file-gets-the-mapping-fields-editing-features-highlighting-completion-hover-live-errors-and-test-mapping.md` and its plan): the `bloblang` language, the importer finder (`src/core/bloblImporters.ts`, `src/adapters/vscode/bloblImporters.ts`), the `.blobl` lens
- related — backlog bug 67: the working-directory rule (`workingDirectoryFor`)
- experience — `_bmad-output/initiative-rpcn-vscode-designer/ux-rpcn-vscode-designer/EXPERIENCE.md`, Information Architecture (graph panel) and Component Patterns (YAML editor features), "Bloblang file (`.blobl`)" row
- architecture — `_bmad-output/initiative-rpcn-vscode-designer/architecture-rpcn-vscode-designer/architecture-rpcn-vscode-designer.md`, AD-1 (layout, graph read-only), AD-14 (Bloblang)
- skill rule — `assets/rpcn-skills/skills/rpcn-author/references/blobl-files.md`, The path rule

## Notes

- Decision (the user, 2026-12-05): YAML → `.blobl` by a Ctrl+click link on the path, a lens on the mapping, and an action on the graph node; `.blobl` → YAML by a line-1 lens, with a quick pick for several importers.
- Open question: the graph node's action — a small icon button on the node (shown on hover and focus, like the node's error icon) or a double-click; the graph has no context menus today. The default is an icon button with an accessible name.
- Open question: whether the back lens sits beside the `.blobl`'s **Test mapping** lens on line 1, or replaces it with one combined lens. The default is beside it.
