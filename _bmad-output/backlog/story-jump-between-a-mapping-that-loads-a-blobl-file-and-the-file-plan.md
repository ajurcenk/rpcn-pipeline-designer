---
title: 'Jump between a mapping that loads a .blobl file and the file'
type: 'feature'
ticket: '69'
created: '2026-12-05'
status: 'built'
baseline_revision: 'b7278b2d97958aa9a9158c8aeec17f722c5b07b5'
route: 'full'
route_source: 'auto'
review: 'thorough'
review_source: 'pinned'
lenses_ran: ['quick']
review_loop_iteration: 0
context:
  - '{project-root}/_bmad-output/backlog/story-jump-between-a-mapping-that-loads-a-blobl-file-and-the-file.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** A processor whose mapping is `from "<path>"` and the `.blobl` it loads have no way to reach each other except the Explorer.

**Approach:** On the YAML side the `from` path becomes a document link and a definition, the processor gets an **Open <file>** lens and its graph node an **Open <file>** action; on the `.blobl` side a line-1 lens opens the importing processor's mapping line. All of it reuses story 68's `fromPathOf`, importer finder and quick pick, and bug 67's `workingDirectoryFor`.

## Boundaries & Constraints

**Always:** Only navigation: no file is written, the graph stays read-only (AD-1). A target that does not exist on disk gives no link, lens or action. A `.blobl` opens in the YAML's (driving) editor group, never the graph's. The graph action is reachable by mouse and keyboard and is part of the node's announcement (Accessibility Floor).

**Never:** No change to Test mapping's lenses or panels, story 68's importer rules, the design-links lenses (8.15), or the graph's existing keys (arrows, Enter, Space, Esc).

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| LINK | `from "./flows/x.blobl"`, the file exists | Ctrl+click and F12 on the path open it | No error expected |
| NO_FILE | the path resolves to no file | no link, no definition, no lens, no node action | nothing opens |
| INLINE | a processor with an inline mapping | no Open lens, no node action | No error expected |
| LENS | the same processor in the editor | **Open x.blobl** beside **Test mapping**; opens the file | No error expected |
| NODE_ACTION | the processor's graph node | its action (mouse, and a key on the focused node) opens the file in the YAML's group; the announcement names the file | No error expected |
| BACK_ONE | a `.blobl` one processor loads | line-1 **Open in <pipeline file> › <processor>** opens the pipeline, cursor on the mapping line | No error expected |
| BACK_MANY | two or more load it | **Open in pipeline…** and a quick pick; Escape opens nothing | No error expected |
| BACK_NONE | none loads it | no back lens | No error expected |

## Decisions (the user, 2026-12-05)

- **One plan** (about 1,850 tokens, kept).
- **The graph node's action:** a small `go-to-file` codicon button in the node's bottom-right corner (the status icon stays top-right), shown on nodes whose processor loads an existing file; the key `O` on the focused node does the same; the node's announcement adds ", loads <file name>".
- **The back lens is resolved when drawn:** it names the pipeline and processor and is hidden when nothing loads the file; the workspace scan is cached and refreshed when a `*.yaml`/`*.yml` changes.
- **The back lens sits beside** the `.blobl`'s Test mapping lens on line 1.

</frozen-after-approval>

## Code Map

- `src/core/bloblImporters.ts` -- `fromPathOf(source)` (L14), `loadsFile`, `importersOf` (L31-37): reuse; no existence check today.
- `src/core/bloblangProcessors.ts` -- `bloblangProcessors(parsed, model?)` (L74): `path`, `label`, `id` (the node id, with a model), `keyRange`, `source`, `positions`; `bloblangProcessorByPath` (L108). `src/core/bloblangPositions.ts` `offsetAt`/`lineStart` (L18-29) map the path's quotes in `source` to document offsets for the link range.
- `src/adapters/vscode/workingDirectory.ts` -- `workingDirectoryFor`: resolve the path.
- `src/extension.ts` -- only CodeLens providers today (L412, L560-561); no DocumentLink or Definition provider. Register both for `{language: 'yaml'}` beside them.
- `src/adapters/vscode/bloblangLens.ts` (L70-92) -- one Test mapping lens per processor at `doc.positionAt(p.keyRange[0])`; the `.blobl` line-1 lens at `Range(0,0,0,0)` (L72-76). Add the Open lens after each Test lens and the back lens on line 1; needs a refresh when a `.blobl` is created or deleted.
- `src/adapters/vscode/bloblImporters.ts` -- `findImporters(blobl, source)` (L60-97, open docs then a workspace scan of up to `MAX_SCANNED` files), `importerSource` (L45). `src/adapters/bloblangPanel/panels.ts` private `pickImporter` (L1777-1788, placeholder `PICK_IMPORTER_PLACEHOLDER` L199, worded for testing) and `goToLine` (L2009-2017): extract the pick for a navigation placeholder; reuse `goToLine`-style reveal.
- Graph: `webview/src/nodes.tsx` `ComponentView` (L72-96), `MarkerIcon` (L33-45, always visible top-right), the group chevron button pattern (L98-128, `nopan`, `tabIndex={-1}`, `stopPropagation`, `ActivateContext`); `webview/src/Graph.tsx` keyboard (L330-372, header L13-19), `nodeAnnouncement` (`layout.ts`, used L251); `graph.css` `.rpcn-group-toggle` (L89-105). `PipelineNode` (`src/shared/protocol.ts` L23-44) has no file; add a host message like `nodeFigures` (L111-113): a per-node-id map to the file name. `WebviewMessage` (L161-174) and `parseWebviewMessage` (L313-341) get the new intent; host dispatch `graphPanel.ts` L233-263; open with the driving editor's column as `select()` (L629-637).
- Tests: `src/test/core/bloblFile.test.ts`, `src/test/adapters/bloblangPanel/panels.test.ts`, `src/test/shared/protocol.test.ts`, `src/test/adapters/graphPanel/panels.test.ts`, webview `keyboard.test.tsx` and `layout.test.ts`; integration `90-bloblang-panel.ts` (`executeCodeLensProvider`), `92-design-links.ts`, `85-graph-keyboard.ts`, `86-graph-interactions.ts`; helpers `graphHelpers.ts`, `fakePanelSource.ts`.
- Docs: `EXPERIENCE.md` rows L73 (pipeline node), L129-130 (interaction primitives), L137-140 (announcement), L124 (`.blobl` row).

## Tasks & Acceptance

**Execution:**
- [x] `src/core/bloblImporters.ts` (or a sibling) -- the path's range in a processor's mapping and its resolved target -- LINK, NO_FILE
- [x] new `src/adapters/vscode/bloblLinks.ts`, `src/extension.ts` -- DocumentLink and Definition providers for detected YAML, existing targets only -- LINK, NO_FILE, INLINE
- [x] `src/adapters/vscode/bloblangLens.ts` -- the Open lens after each Test lens; the `.blobl` back lens; refresh on `.blobl` create/delete -- LENS, BACK_*
- [x] `src/adapters/bloblangPanel/panels.ts` (or a shared module) -- the importer quick pick shared with a navigation placeholder; the back command opening the mapping line -- BACK_ONE, BACK_MANY
- [x] `src/shared/protocol.ts`, `src/adapters/graphPanel/graphPanel.ts`, `webview/src/nodes.tsx`, `webview/src/Graph.tsx`, `webview/src/layout.ts`, `webview/src/graph.css` -- the per-node file map message, the node's action (button and key), the announcement, the open intent -- NODE_ACTION
- [x] tests for every matrix row; `EXPERIENCE.md` rows and `CHANGELOG.md` (one Added line)

**Acceptance Criteria:**
- Given the existing lens, graph, keyboard and `.blobl` suites, when they run, then they pass unchanged.

## Implementation Notes

- `fromTargetOf` (core) gives the resolved file and the path's range between its quotes through the entry's position map (all four YAML styles); `bloblTargetOf` (`src/adapters/vscode/bloblLinks.ts`) adds the existence check and is the one rule for the link, definition, Open lens and graph node files.
- Commands (not contributed to the palette, like the design links'): `redpandaConnect.openBloblFile` (`[blobl, pipeline]`, the pipeline's visible editor's group) and `redpandaConnect.openBloblImporter` (`[blobl, importer?]`, `BloblangPanels.openImporter`). The `pickImporter` seam now gets the placeholder too (`PICK_PIPELINE_PLACEHOLDER` for navigation).
- Graph: host message `nodeFiles` (and `snapshot.nodeFiles`), intent `openFileRequested {nodeId}`; the host finds the file again from the current document (the webview never sends a path). A `**/*.blobl` watcher re-sends node files on create/delete (it only sees workspace folders).
- The back lens is its own provider (`src/adapters/vscode/bloblBackLens.ts`), so Test mapping never waits for the importer scan: a `.blobl` whose importers are not known yet gets no back lens, the scan starts, and the lens refreshes when it ends (still hidden with none). The result is kept per `.blobl` and dropped on `*.yaml`/`*.yml` watcher events, YAML open/close, an open YAML's edit (500 ms debounce) and detection changes.
- The `.blobl` always opens as a non-preview tab (`preview: false`), so it never replaces a YAML preview tab, which would close the YAML's graph (TAB_CLOSE). The graph's `.blobl` watcher goes through the Source (`createFileSystemWatcher` on `GraphPanelsSource.workspace`).

## Plan Change Log

## Review Triage Log

### Pass 1 (quick, 2026-12-05): high 1, medium 4, low 2, false 0, maybe-false 0

| # | Finding | Verdict | Route | Evidence / action |
|---|---------|---------|-------|-------------------|
| 1 | The `.blobl` opens as a preview tab in the YAML's group; when the YAML is itself a preview tab it is replaced, and the TAB_CLOSE rule closes its graph and test panels | high | patch | `graphPanel.ts` L595 and `bloblLinks.ts` L74 pass no `preview`; other adapters pass `preview: false`; the tests pin the YAML so cannot see it. Fix: `preview: false`, and a test with the YAML as a preview tab. |
| 2 | The `.blobl`'s Test mapping lens now waits for the importer scan (open docs, `findFiles`, up to 2000 reads), and shows nothing until it ends | medium | patch | `bloblangLens.ts` L134 `await this.importersOf` before returning; conflicts with "no change to Test mapping's lenses". Fix: return the Test lens at once; resolve the back lens separately (its own provider or `resolveCodeLens`). |
| 3 | `onOpenFile` is a new function each `App` render, so `fileOf` and `named` rebuild every node on any host message | low | patch | `main.tsx` passes an inline arrow; `Graph.tsx` L256 depends on it; undoes 7.3's identity keeping. Fix: a stable callback. |
| 4 | The 18×18 button at bottom-right covers the right end of the figures line or band during a live run | medium | patch | Only `.rpcn-node-name` gets `padding-right: 16px`. Fix: the same room on the figures and band lines of a node with a file. |
| 5 | DESIGN.md's `pipeline-node` has nothing on the new button | low | patch | EXPERIENCE.md defers visuals to DESIGN.md Components. Fix: one entry (codicon, size, corner, hover, focus, high contrast). |
| 6 | The graph's `**/*.blobl` watcher bypasses `this.source.workspace`, and creating or deleting a `.blobl` updating the node action has no test | medium | patch | `graphPanel/panels.ts` L325 uses the global `vscode.workspace`. Fix: through the source seam, with a unit test for create and delete. |
| 7 | A stale cached importer whose processor moved opens the pipeline at line 1 | low | reject | The cache drops on every YAML edit (500 ms) and save; the window is short and the pipeline still opens; the fix adds a re-resolve branch. |

## Verification

**Commands:**
- `npm run compile && npm run test:webview` -- expected: pass.
- `npm run compile-tests`, then `env -u WAYLAND_DISPLAY -u DISPLAY -u XDG_SESSION_TYPE ELECTRON_OZONE_PLATFORM_HINT=x11 xvfb-run -a npx vscode-test --label stable --grep "tracer path|Bloblang|bloblang|graph|story 69"` -- expected: pass.
- The full stable suite twice, then `--label multiroot` -- all pass; one at a time; never `--label floor`.
- `vsce package` and `check-vsix` -- expected: pass.

**Manual checks:**
- Dev host 1.143.1 on `.vscode-test/story-8-12`, `flows/redpanda_to_iceberg.yaml` and `flows/redpanda_to_iceberg.clean.blobl`: Ctrl+click and F12 on the path, the Open lens, the graph node's action by mouse and keyboard, and the back lens to the mapping line.


### Orchestrator verification (final, 2026-12-05)

- `npm run compile` and `compile-tests` passed; `npm run test:webview` 527/527.
- The full stable suite twice: both clean, 2198 passing and 1 pending (14 min each). `--label multiroot`: 16 passing. No floor run.
- `vsce package` and `check-vsix`: 72 files, 1.7 MB, no Anthropic package.

## Manual Check

- 2026-12-05, the user, VS Code 1.143.1 dev host, Redpanda Connect 4.120.0, `.vscode-test/story-8-12/flows/redpanda_to_iceberg.yaml` and `redpanda_to_iceberg.clean.blobl`: Ctrl+click and F12 on the path, the Open lens, the graph node's button and `O`, the back lens to the mapping line, the preview-tab case and the no-file cases: tested, no issues.
