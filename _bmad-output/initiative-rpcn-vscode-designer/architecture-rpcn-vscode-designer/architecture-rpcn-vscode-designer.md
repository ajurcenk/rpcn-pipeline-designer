---
name: 'Redpanda Connect Designer for VS Code'
type: architecture-spine
purpose: build-substrate
altitude: initiative
paradigm: 'unidirectional data flow (host→webview) + ports-and-adapters in the extension host'
scope: 'VS Code extension: read-only pipeline graph + Redpanda Connect-aware YAML editor + local run (POC / first release)'
status: final
created: '2026-10-05'
updated: '2026-12-18'
binds: []
sources:
  - ../brief-rpcn-vscode-designer/brief-rpcn-vscode-designer.md
  - ../brief-rpcn-vscode-designer/addendum.md
  - ../ux-rpcn-vscode-designer/EXPERIENCE.md
  - ../ux-rpcn-vscode-designer/DESIGN.md
companions: []
---

# Architecture Spine — Redpanda Connect Designer for VS Code

## Design Paradigm

**Unidirectional data flow (host→webview) + ports-and-adapters in the extension host.** The `TextDocument` is the single source of truth. The host parses it into a `PipelineModel` and pushes it to a renderer that holds no domain state. The webview sends back only user-intent messages, and the host decides every effect.

| Layer | Directory | Role |
| --- | --- | --- |
| Core (pure) | `src/core/` | YAML→`PipelineModel`, `nodeAt`, lint-output parser, detection predicate, schema transform. No `vscode` import, no process spawning. |
| Adapters | `src/adapters/` | `vscode` (providers, diagnostics, Quick Fixes, commands, DetectionRegistry), `redpandaConnect` (binary, schema, lint, run), `redhatYaml` (schema contributor), `graphPanel` (WebviewPanel, messaging, NodeStatusService). |
| Shared contract | `src/shared/protocol.ts` | `PipelineModel` + every host↔webview message. |
| Composition root | `src/extension.ts` | Wires core and adapters at activation. |
| Renderer | `webview/` | React + @xyflow/react + ELK layout. Imports only `src/shared/`. |

## Invariants & Rules

### AD-1 — Native text editor + graph WebviewPanel beside it (Markdown-preview pattern) [ADOPTED]

- **Binds:** `src/adapters/graphPanel`, `src/adapters/vscode`, `src/adapters/redpandaConnect` (terminals), all YAML editing
- **Prevents:** a second editor implementation (Monaco in the webview); loss of native editor features; adapters keying per-file state differently; locking the wrong editor group
- **Rule:**
  - The native `TextEditor` owns all text. The graph is a `WebviewPanel` in `ViewColumn.Beside`. One graph panel per document, reused on re-open. No single-tab sash layout and no Split/Graph/YAML switcher.
  - Every per-file registry (graph panel, terminal, detection) is keyed by `uri.toString()` and re-keyed on rename / Save As.
  - Save As (amended 2026-10-26, ticket 12): VS Code reports no Save As event, so the graph registry recognises one (`isSaveAsCandidate` / `confirmsSaveAs` in `graphPanel/tabs.ts`) from a Save As to a new file as VS Code reports it: a text tab opens for a URI that was created (`onDidCreateFiles`) and saved (`onDidSaveTextDocument`) within the last 2 s, and the next tab in its group is a text tab of another URI (the source; VS Code opens the new tab at the old one's place); the Save As is confirmed when that source's tab closes within 1 s after, while the new tab is still open, and applied in that close's tab event, before TAB_CLOSE. No text is compared (VS Code reverts an edited source first). Then the old file's graph panel moves to the new URI (key, title, driving column; the webview, with its pan, zoom and collapsed groups, stays) and the new URI is marked detected; the Hide and the session memory are copied to the new URI, not moved (the old file still exists). A queued auto-open of a just created-and-saved URI waits until its candidate is settled, and a confirmed Save As target never auto-opens. Anything else is no Save As. Only the graph follows: Bloblang test panels close with the old tab, and samples files stay.
  - The **driving editor** is the last-focused text editor for that URI. It is the cursor-highlight source and the `revealRange` target.
  - The panel closes when `window.tabGroups` holds no tab for that URI's YAML.
  - Pending renames (amended 2026-10-17, ticket 4.13): a rename announced by `onWillRenameFiles` is pending until `onDidRenameFiles` reports it, or for 30 s after its announcement, whichever comes first (one helper, `PendingRenames` in `graphPanel/tabs.ts`, for the graph and test-panel registries). While pending, its files' tab closes are no close and its new name does not auto-open; once it expired unreported, tab close, auto-open and the test panels' close reset behave as if it had never been announced, and the graph drops the driving-editor columns it kept for that rename's new names.
  - Group lock (best-effort): on first open, reveal the panel with focus, run `workbench.action.lockEditorGroup`, then refocus the text editor. When the panel's group is not active within the 1 s wait, opening resolves and the sequence finishes late (amended 2026-10-12, bug 15): for up to 5 s more it watches the panel, and once it is active in its group it locks the group and refocuses the text editor, unless the user made another text editor active since; a disposed panel ends it.
  - The host sends a full `snapshot` when the webview posts `ready`. Amended 2026-10-17 (ticket 4.13): from the document only when it is already open; `ready` never reopens a closed one (`openTextDocument` would keep it open for minutes). With it closed, the snapshot carries the panel's last valid model, with whatever node status the panel still holds (normally none: the file's diagnostics clear when it closes), and its last selection (no parse error), or nothing is sent when the panel has no model yet; the catalogue the webview's model counts as built with is unchanged.
  - `retainContextWhenHidden: false` (set in `graphPanel/panels.ts`, and in `bloblangPanel/panels.ts` for the test panel): a hidden webview is recreated and gets a fresh `snapshot`; the graph webview restores its view state (collapsed groups, viewport, focused node) via `setState` (AD-3).
  - Auto-open beside a detected file (AD-18) unless the setting disables it. A Show graph / Hide graph command and editor-title button toggle the panel; no default keybinding. An explicit Hide is persisted per URI in `workspaceState` (survives reload) and suppresses auto-open until Show graph.
  - A second panel kind (amended 2026-10-13, ticket 4.2): the Bloblang test panel, one `WebviewPanel` per `mapping` / `mutation` processor, keyed `uri.toString()` plus the processor path, opened `ViewColumn.Beside` with `preserveFocus` (never into the graph's locked group; entry 4.10 settles its group), with its own bundle (`dist/bloblang.js`) under the graph's CSP (`html.ts` takes the bundle name). Amended 2026-10-15 (ticket 4.10): the key follows the processor (`src/core/processorTracking.ts`). On each change of the document, each panel's processor range is mapped through the event's `contentChanges`, all in pre-change coordinates (the start stays left: a change containing it moves it to the change's start; the end stays right: a change containing it moves it to the change's new end). While the document has YAML errors nothing is matched again: panels keep their processor, title and state (as the graph, AD-17), runs use the last processor found, and ranges keep mapping. On a change that parses, all panels of the document are matched together, one panel per processor: (1) each takes the processor of its kind whose range overlaps its mapped range most, the best overlaps first; (2) one with no overlap takes the unclaimed processor with its label; (3) a removed panel takes the unclaimed processor with its last label, else an unclaimed one with the same kind and Bloblang nearest its last path; (4) otherwise the panel is removed. Found, the panel's path, label, range, key (`uri#path`) and title (`Bloblang: <label ?? path>`) follow, and a snapshot goes out when the title, kind, source or removed state changes; not found, it is in the removed state with its last path, label, kind and Bloblang. When the document closes, each panel resets to its samples link (AD-22: the saved label or path) and is matched by it when the document opens again. Test mapping, the hint and the runs find the panel under its current key; a removed panel is never found by key. Amended 2026-10-15 (ticket 4.17, settling the group): **Placement:** a *test group* is a group holding a test panel and no text editors or graph. A new test panel opens (1) in the test group when there is one (all test panels share it); else (2) with the file's graph open, in a new group below the graph's group (`workbench.action.newGroupBelow` with the graph's group active; likewise when the group beside the YAML holds a graph), never in the graph's group; else (3) `ViewColumn.Beside` the YAML. Focus returns to the YAML editor (`preserveFocus`, and a `showTextDocument` after a new group took it). Amended 2026-10-17 (ticket 4.13): that return is confirmed as the graph's lock sequence does (bug 15): the registry waits up to 0.5 s for `activeTextEditor` to be the YAML in its group, then 100 ms more and checks again (a late activation of the new group can take focus after the return); if focus is not there it returns it once more and confirms again (about 1 s in all); a miss after that is logged, not thrown. A graph opened later whose column (beside the YAML) holds only test panels goes into a new group above it (`workbench.action.newGroupAbove`); the lock rules are unchanged. **Tab close:** as the graph's (`graphPanel/tabs.ts`), a test panel closes once its file had a text tab and has none left, except while a rename of the file, of a folder holding it, or onto it is pending; closing clears its hint and its samples watch. **Rename** (`onWillRenameFiles` / `onDidRenameFiles`, a batch applied as a whole through `renamedThrough`, folders included): each panel of a renamed config moves to the new URI (key, hint, samples watch, dirty-set entry and tracking; not reset, not reopened), the close of the old document the rename causes resets nothing, a panel landing on the key of a panel not renamed closes (the incoming one), and the moved panels get a snapshot with the new `fileName` / `samplesFile` (AD-5); the samples file follows (AD-22).

### AD-2 — TextDocument is the single source of truth; only the host parses YAML [ADOPTED]

- **Binds:** `src/core`, `webview/`, all features reading config structure
- **Prevents:** two YAML parsers disagreeing; the graph showing something diagnostics don't
- **Rule:** Only `src/core` parses YAML, with `yaml` (eemeli) and a `LineCounter`. No other module, including `webview/`, parses YAML or keeps its own copy of the config text. All state comes from the current `TextDocument`.

### AD-3 — Webview renders and emits intents; it holds view state only [ADOPTED]

- **Binds:** `webview/`, `src/adapters/graphPanel`
- **Prevents:** effect logic split across host and webview; the webview mutating documents or the editor; collapse/viewport state split between host and webview or lost on hide
- **Rule:** The webview renders the latest model it was sent and posts only user-intent messages (AD-5). It never edits text, moves the cursor, spawns work, calls VS Code APIs or re-derives the model. It may hold view-only ephemeral state keyed by node ID (group collapse, viewport/pan-zoom, focus), persisted with `vscode.getState/setState`, and never domain state. The host decides and performs every effect, such as `revealRange`.

### AD-4 — Layout computed in the webview; the model has no coordinates [ADOPTED]

- **Binds:** `src/shared/protocol.ts`, `src/core`, `webview/`
- **Prevents:** presentation details leaking into the core model; divergent ELK worker loading
- **Rule:** `PipelineModel` holds nodes, edges, groups and text ranges, with no positions or sizes. The webview runs ELK (`elk.bundled.js`, on the main thread, no worker, `INCLUDE_CHILDREN` compound layout) on every model it receives.

### AD-5 — One shared protocol module as a discriminated union [ADOPTED]

- **Binds:** `src/shared/protocol.ts`, `src/adapters/graphPanel`, `webview/`
- **Prevents:** host and webview drifting on message or model shapes or names
- **Rule:** `src/shared/protocol.ts` defines `PipelineModel` and every host↔webview message as a discriminated union on `type`. Both sides import it, and no message type is defined anywhere else. Minimum union:

| Direction | Messages |
| --- | --- |
| host→webview | `snapshot` / `model` {PipelineModel}, `parseError` {message, range}, `nodeStatus` {byId}, `nodeFigures` {byId} (ticket 7.3, AD-17), `selection` {nodeId \| null}, `hostStatus` {binary, schema} |
| webview→host | `ready`, `nodeActivated` {nodeId, via: 'click' \| 'keyboard'}, `bannerClicked`, `installGuideRequested`, `setPathRequested`, `retryRequested` (the no-binary empty state's Retry), `focusEditorRequested` (Esc on the graph container, ticket 3.11: the host focuses the driving editor, cursor unchanged) |

The Bloblang test panel (amended 2026-10-13, tickets 4.2 and 4.4) has its own union in `src/shared/bloblangProtocol.ts`, with hand-written validators as in `protocol.ts` (host messages checked and returned unchanged, webview messages copied with only their own fields, malformed input `undefined`, never a throw): host→webview `snapshot` {title, kind, source, binary, samples, selected}, `result` {result, durationMs, binary}, `samples` {samples, selected}, `binary` {status}, where `binary`/`status` is the graph's `BinaryStatus` and a sample is {name (1–100 chars), content, meta: key→string}; `result` is ok {content, meta: key→JSON, changes {fields: {added, changed, removed} \| null, meta: {added, changed, removed}}} \| failed {message, mappingLine?, fileLine?} \| parseError {message, excerpt, mappingLine, mappingChar, fileLine, fileChar} \| invalidInput {message} \| deleted \| error {message}, lines and chars 1-based, file positions the YAML document's; webview→host `ready`, `run` {content, meta}, `inputEdited` {content, meta}, `sampleAdded` {name}, `sampleRenamed` {from, to}, `sampleDeleted` {name}, `sampleSwitched` {name}, `goToLine` {line}, `installGuideRequested`, `setPathRequested`, `retryRequested`. Amended 2026-10-15 (ticket 4.9): `snapshot` and `samples` carry an optional `samplesError` {string}, the reason the samples file (AD-22) can't be read, with `samples: []` and `selected: null`. Fixtures for every result kind and the `samples` (an unreadable file's too), `binary` and `snapshot` messages are in `src/test/fixtures/bloblang/`. Amended 2026-10-15 (ticket 4.16): `snapshot` carries an optional `unlabelledPath` {non-empty string}, present while the panel's processor has no label and its samples are linked by that path (AD-22's offer), and webview→host gains `addLabelRequested` (no fields); a fixture of the unlabelled snapshot is with the others. Amended 2026-10-15 (ticket 4.10): `snapshot` carries an optional `removed` {`true`}, present while the panel's processor can't be found (AD-1); title, kind and source are then the last ones the panel had; a fixture (`snapshot-removed.json`) is with the others. Amended 2026-10-15 (ticket 4.17): `snapshot` carries optional `fileName` and `samplesFile` {non-empty strings}, the config's and its samples file's names now; the host always sends them for a saved config (`samplesFile` absent for an untitled one), so a rename (AD-1) reaches the webview, which prefers them over the page's `data-file` / `data-samples` (those stay for the first paint); a fixture (`snapshot-renamed.json`) is with the others. Amended 2026-10-16 (ticket 4.11): webview→host gains `focusEditorRequested` (no fields, the graph's name), posted on Esc in the panel; the host shows the YAML in its editor group and focuses it with the cursor unchanged. Amended 2026-10-17 (ticket 4.18): `snapshot` carries an optional `previousStep` {non-empty string}, the title (label, else path) of the `mapping` / `mutation` just before the panel's processor in its own list, present only when there is one (AD-22's From previous step); webview→host gains `sampleFromPreviousRequested` (no fields); a fixture (`snapshot-previous.json`) is with the others.

### AD-6 — Send the complete model on every change; a parse error keeps the last valid model [ADOPTED]

- **Binds:** `src/adapters/graphPanel`, `src/core`, `webview/`
- **Prevents:** diff and patch drift between host and webview state; a blank graph while the user is mid-edit
- **Rule:** On every `TextDocument` change the host re-parses and sends the complete `PipelineModel`, never a diff. If parsing fails, the host sends only `parseError`. The webview then keeps the last valid model, shows a banner, and reconciles by node ID when the next model arrives.

### AD-7 — Node IDs: kind-prefixed, label first, else YAML path [ADOPTED]

- **Binds:** `src/core`, `webview/` reconciliation, view state (AD-3), node status (AD-17)
- **Prevents:** unstable or colliding node identities across re-parses; resource and component labels clashing
- **Rule:** The core assigns IDs and no other module invents them. Forms: `label:<label>` for a labelled component, `res:<kind>:<label>` for a resource, `path:<yamlPath>` otherwise (for example `path:output.switch.cases[0].output`). On a duplicate label the first occurrence keeps the label ID; later ones get their path ID and `duplicateLabel: true`.

### AD-8 — Selection is derived from the cursor and text ranges, never from a stored ID [ADOPTED]

- **Binds:** `src/adapters/graphPanel`, `src/adapters/vscode`, `webview/`
- **Prevents:** the selection jumping to the wrong node when inserted nodes shift indices
- **Rule:** After every document change or driving-editor cursor move (AD-1), the host computes `nodeAt(model, cursorOffset)` (AD-16) and sends `selection`. Neither side stores a selected node ID across changes. `nodeActivated` → host → `revealRange` on that node's range in the driving editor.

### AD-9 — A single RedpandaConnect adapter owns all process spawning [ADOPTED]

- **Binds:** `src/adapters/redpandaConnect`, schema, lint and run features, status surfaces
- **Prevents:** divergent binary lookup, version and error handling; lint passing while run fails; duplicate notifications
- **Rule:**
  - Only `src/adapters/redpandaConnect` spawns processes or resolves the binary. Resolution order: `rpk` on PATH (`rpk connect …`), then `redpanda-connect` on PATH, then the binary path setting as a fallback used only when PATH yields no usable binary; a setting naming `rpk` runs as `rpk connect`.
  - It exposes an observable `binaryState`: `unresolved | ok{path, version} | missing | invalid`, with `onDidChange`. A binary older than Redpanda Connect v4.100.0 is `invalid`. A notification fires once per transition into `missing` or `invalid`. The graph gets it as `hostStatus`.
  - One shared argument builder serves lint and run: `--resources` from the `redpandaConnect.resourceFiles` setting, then the pipeline's own `<name>.resources.yaml` (`.resources.yml` for a `.yml`) beside it when that exists, each once (story 71; no other automatic resource-file detection), `--env-file` from `redpandaConnect.envFile` (the long flags, as built in 1.5). Lint adds `--deprecated` and `--skip-env-var-check`. `[ASSUMPTION]` Every child gets env `NO_COLOR=1`.

### AD-10 — Schema: generated per binary, transformed once, cache-busted by version [ADOPTED]

- **Binds:** `src/adapters/redpandaConnect`, `src/adapters/redhatYaml`, `src/core` schema transform
- **Prevents:** stale schemas in Red Hat; concurrent regenerations; two sources of hover examples
- **Rule:**
  - The schema comes from `list --format jsonschema`, cached in `globalStorage` keyed by binary path + version.
  - The version is re-read on activation, on settings change and on a `Refresh schema` command. Generation is single-flight.
  - The schema URI embeds `hash(path + version + transform version)`, so Red Hat refetches when the binary or the transform changes.
  - Before caching, one versioned transform runs (`src/core/schema.ts`, `TRANSFORM_VERSION`): add `$schema` draft-07; allow `${...}` interpolation patterns on non-string fields; drop every `required` (Red Hat drops a component's branch while one is missing, and lint is the validation, AD-12), keeping the list under the private key `x-rpcn-required` for the required-fields completion item (AD-11); and merge docs from `list --format json-full`: field `description` + `examples` → `markdownDescription`, `default`, component `summary`, field `options` / `annotated_options` → non-strict value suggestions (`anyOf` of a string `enum` and any string) plus an `Options: …` line in the hover text, and the Bloblang function and method catalog under the private key `x-rpcn-bloblang` (AD-14). Field hover docs come only from this transform; the extension's only own `HoverProvider` is for Bloblang (AD-14). Snippets are not part of the schema (CAP-5).

### AD-11 — Red Hat YAML is a hard dependency; we supply schema via registerContributor and run no YAML LSP of our own [ADOPTED]

- **Binds:** `package.json` `extensionDependencies`, `src/adapters/redhatYaml`, `src/adapters/vscode` (gap completion)
- **Prevents:** duplicate completion and diagnostics from two YAML language servers
- **Rule:** `redhat.vscode-yaml` is listed in `extensionDependencies`. Our extension supplies the generated schema through its `registerContributor` API as content: `requestSchema` answers only for files the DetectionRegistry (AD-18) accepts, with a URI in our own scheme embedding the schema hash (AD-10), and `requestSchemaContent` serves the JSON from the in-memory schema store, never from the cache file. Amended 2026-12-10 (epic 9, story 4): a unit test file (AD-18's test-file kind) gets a second URI under the same hash, `rpcn-schema://tests/<hash>.json`, whose content is `{$schema, properties: {tests}, additionalProperties: false}` built from the same transformed schema's `tests` part (its hover text from json-full's `config` → `tests`, as for every config field); a config's own inline `tests:` keeps the config schema. We never start our own YAML language server and never register our own schema validation. Completion is Red Hat's, with one exception (amended 2026-10-07, ticket 2.16): for detected files the extension adds completion items only where Red Hat 1.24.0 returns none, which is an empty component block (`socket:` with nothing under it), an empty value inside a component (`network: `), or an empty list item inside a component (`switch` case `processors:` then `- `; added 2026-10-08, ticket 2.18). In a new, empty component block the first item inserts the component's required fields in one snippet (ticket 2.17, from `x-rpcn-required`). The items come from the same served schema, and in every other position our provider returns nothing, so the two never duplicate.

### AD-12 — Diagnostics ownership and dedupe [ADOPTED]

- **Binds:** `src/adapters/vscode` (diagnostics, Quick Fixes, gap completion, Bloblang completion and hover, snippets), `src/core` lint parser
- **Prevents:** duplicate or conflicting squiggles; inconsistent lint parsing
- **Rule:** `rpk connect lint` on save is the authoritative Redpanda Connect validation; it runs on save only, through the AD-9 argument builder. Red Hat YAML provides completion, hover and YAML syntax errors while typing; the binary's schema does not constrain component-level fields (E1 manual check), so schema validation is not relied on for Redpanda Connect errors. The `src/core` parser reads its stderr lines in the form `<path>(<line>,<col>) <message>` (exit 1 means lints were found). A lint diagnostic on the same line as a schema diagnostic is suppressed. Our own providers add lint diagnostics, Quick Fixes (AD-19), gap completion where Red Hat returns none (AD-11), Bloblang completion and hover (AD-14) and snippets; field hover examples come from the schema (AD-10). A lint finding hides only while Red Hat flags the same line, and lint's own YAML syntax findings are hidden while Red Hat reports any syntax error (Red Hat owns syntax errors; ticket 2.4). Amended 2026-10-13 (ticket 4.5): the live Bloblang parse (AD-14, AD-21) is not lint: it has its own collection, which lint's handling of edits (clear-on-first-edit; since 2026-10-24, ticket 10, drop on touched lines and shift the rest, AD-17) does not touch, and it wins over lint's duplicate: on save, a lint finding on a line of a `mapping` / `mutation` processor (since ticket 22, or of a `generate` input's `mapping`) that currently has a live Bloblang error is hidden (lint's Bloblang positions are config-relative and unreliable, spike 4.1), and lint is re-filtered whenever the Bloblang diagnostics change.

### AD-13 — Run: one Pseudoterminal per file over an adapter-spawned child; Stop signals that child [ADOPTED]

- **Binds:** run commands, `src/adapters/redpandaConnect`, status bar
- **Prevents:** terminal sprawl; running stale on-disk content; Stop with no mechanism or acting on the wrong process; a shell spawning outside AD-9
- **Rule:** Run is disabled for untitled documents. If the file is dirty, Run saves it without prompting, then runs the saved file. Each file has one terminal named `Redpanda Connect: <file name>`, tracked by URI (AD-1) and reused on re-run. The terminal is a `Pseudoterminal` whose child process the RedpandaConnect adapter spawns with the AD-9 arguments; nothing is typed into a shell. Stop (status bar, command, or Ctrl+C in that terminal) calls `child.kill('SIGINT')` on that file's child and escalates to `SIGKILL` if it has not exited after a 10 s grace period; a second Stop kills at once. The exit status goes to the status bar ("Pipeline stopped" for a run the user stopped). The child is a long-lived, streaming handle from the spawn site (AD-9), not the buffered, timeout-killed one-shot runner.

### AD-14 — Bloblang support: TextMate injection, plus completion and hover for functions and methods [ADOPTED]

- **Binds:** `syntaxes/`, `package.json` grammars, `src/core` (`bloblang.ts` regions and context, `bloblangCatalog.ts`, `bloblangNames.ts`), `src/adapters/vscode/bloblang.ts`
- **Prevents:** a half-built Bloblang language service competing with a later LSP
- **Rule:** Bloblang gets our own TextMate grammar, injected into `source.yaml` and the versioned YAML scopes, for highlighting. Amended 2026-10-08 (user, ticket 2.19): inside Bloblang (the values of the grammar's Bloblang fields and `${! }` interpolations), the extension also offers completion and hover for Bloblang functions and methods, from the binary's own `list --format json-full` docs (the served schema carries them under a private key), so they match the user's version. Also (tickets 2.20, 2.21): after `this.` / `root.`, `$` and `@`, the field, variable and metadata names the config already writes or reads above the cursor; and after a dot on a statically known type (a literal, or a field assigned one above), only the methods for that type. All of this reads the config text, never message data. Amended 2026-10-13 (ticket 4.5): Bloblang diagnostics exist for `mapping` / `mutation` processors only, live, from the binary: each processor whose decoded Bloblang changed is parsed with AD-21's one-shot `blobl --file` (stdin closed, the env file passed) 300 ms after the last edit, and its `failed to parse mapping: line L char C` errors are published at the 4.3 position map's offset in their own collection (`redpanda-connect-bloblang`, source `Bloblang`). Other Bloblang fields and `${! }` interpolations get none. Still no Bloblang language server. Amended 2026-10-22 (ticket 22): the live parse also covers a `generate` input's `mapping` (at `input`, or at a `broker`'s `inputs[i]` below it), found by the same finder as a third kind, `generate`, whose node is the input's; it gets the same diagnostics and graph marker (AD-17), and no test lens or panel (the processor-only features filter it out). Amended 2026-10-22 (ticket 16): it gets the test lens and an output-only panel too (AD-21's generate run), still no samples.
- **`.blobl` files** (amended 2026-12-04, story 68): `package.json` registers the `bloblang` language for `.blobl` (the grammar `source.bloblang` gets `language`, activation `onLanguage:bloblang`); completion and hover run on a `.blobl` as one region, the whole text (`wholeDocument`), with no detection; still no Bloblang language server.

### AD-15 — Dependency direction [ADOPTED]

- **Binds:** all
- **Prevents:** `vscode` leaking into the testable core; the webview coupling to host code
- **Rule:** `src/core` imports nothing from `src/adapters` or `vscode`. `webview/` imports only `src/shared/`. `src/shared/` imports nothing internal, except type-only imports between `src/shared/` modules (amended 2026-10-13, ticket 4.4: `bloblangProtocol.ts` imports the `BinaryStatus` type from `protocol.ts`); nothing outside `src/shared/`. Only `src/extension.ts` wires the adapters together.

```mermaid
graph LR
  ext[src/extension.ts] --> adapters[src/adapters]
  ext --> core[src/core]
  adapters --> core
  adapters --> shared[src/shared/protocol.ts]
  core --> shared
  webview[webview/] --> shared
  adapters --> vscode[(vscode API)]
  adapters --> rh[(redhat.vscode-yaml)]
  adapters --> bin[(rpk / redpanda-connect)]
```

### AD-16 — Text ranges and one `nodeAt` [ADOPTED]

- **Binds:** `src/core`, `src/shared/protocol.ts`, `src/adapters/vscode`, `src/adapters/graphPanel`
- **Prevents:** selection and node markers resolving to different nodes; off-by-one line/column conversions
- **Rule:** A node's range runs from the start of its map key (or its `- ` sequence item) to its `valueEnd`, as UTF-16 document offsets `[start, end)`. One core function, `nodeAt(model, offset)`, returns the innermost node containing the offset; selection (AD-8) and node status (AD-17) both use it. Lint `(line, col)` is 1-based and is converted to an offset/`Range` in one adapter function.

### AD-17 — Node status: host maps diagnostics to nodes [ADOPTED]

- **Binds:** `src/adapters/graphPanel` (NodeStatusService), `src/adapters/vscode` diagnostics, `webview/`
- **Prevents:** graph and diagnostics units each picking their own source, mapping or transport for node markers
- **Rule:**
  - The host `NodeStatusService` reads the deduped diagnostics for the URI (Red Hat + lint, AD-12, + the live `Bloblang` collection, ticket 6) and ignores churn it caused itself.
  - It maps each diagnostic to a node with `nodeAt` (AD-16). Error beats warning, and severity rolls up to ancestor group headers.
  - It sends `nodeStatus` as its own message, separate from the model. The status is frozen while `parseError` shows. The webview never maps ranges.
  - Warning markers come only from Red Hat warning-severity diagnostics and from `lint --deprecated` findings. Every other lint finding is Error (lint lines carry no severity).
  - Node figures (amended 2026-11-18, ticket 7.3, AD-25): beside `nodeStatus`, the host sends `nodeFigures` {byId: node id → {kind: 'component', inRate, outRate, errorRate, p50, p99} \| {kind: 'input', outRate}}, and the snapshot carries the current figures (`nodeFigures`, absent when none). Each panel holds its file's metrics feed (one reader per file, shared with the Pipeline Metrics tab, reading while either is visible) and maps each reading of a live local run onto its current model with the tab's mapping (`nodeFiguresOf`: component nodes only, no route or group); `{}` when the run is not live, frozen while `parseError` shows, deduplicated as `nodeStatus` is. The webview renders one figures line per component node and never announces it; its component boxes are taller only while figures show (laid out again when they start or stop, never per reading). Amended 2026-11-20 (ticket 7.7, AD-25 Bottleneck): the `component` kind also carries `share` (number \| null) and, when set, `slowest: true` and `hasErrors: true`; the slowest box shows the band "SLOWEST · N% of the time" under its figures, a box with errors an ERRORS mark, in the band row the layout reserves once on every component box while figures show (so a moving mark never lays out again).
  - Lint diagnostics for the URI are recomputed on each save. Amended 2026-10-24 (ticket 10): between saves an edit drops only the findings on the lines it touched (a character changed, the line joined to another or deleted) and moves the others by the whole lines it added or removed above them (all of an event's changes in pre-change coordinates); a change without a range clears them all, so a finding never shows on a line it did not come from. The node markers follow the moved findings. The edit fires no diagnostics event of its own: the graph rebuilds on the same edit and reads the moved findings, so a status never precedes its model. Before, every lint diagnostic of the URI cleared on the first edit after save.

### AD-18 — Detection registry [ADOPTED]

- **Binds:** `src/adapters/vscode` (DetectionRegistry), `src/core` predicate, auto-open (AD-1), schema `requestSchema` (AD-11), lint (AD-12), Run (AD-13)
- **Prevents:** features disagreeing on which files are Redpanda Connect configs
- **Rule:** One per-URI `DetectionRegistry` is the only answer to "is this a Redpanda Connect file". Predicate: matches `redpandaConnect.filePatterns`, OR the content has top-level `input` / `pipeline` / `output` / `buffer` or resource keys, OR the user ran Show graph for the URI this session. It recomputes on open, change and setting change, and fires `onDidChangeDetection`. Auto-open happens only on the first open per session. Resource files are not detected automatically: lint and run get the `redpandaConnect.resourceFiles` setting and the pipeline's own `<name>.resources.yaml` by name (AD-9, story 71); a `*.resources.yaml` is still detected and linted as a config. Amended 2026-12-10 (epic 9, story 4): a unit test file, `<name>_benthos_test.yaml`/`.yml` by name only, is its own kind (`isTestFile`) and never detected, whatever `filePatterns` or a Show graph mark says (Show graph refuses it); every feature keyed on detection leaves it alone, and the schema contributor serves it the `tests` schema (AD-11). A rename is a close and an open, so the kind follows the name.

### AD-19 — Quick Fix and all extension edits are minimal-range [ADOPTED]

- **Binds:** `src/adapters/vscode`, `src/core` (edit-range computation)
- **Prevents:** losing comments, `${ENV}` references or formatting through a document round-trip
- **Rule:** Every edit the extension makes is a `WorkspaceEdit` replacing only the minimal range, applied only by `src/adapters/vscode`. The core may compute edit ranges. Re-serializing the document (for example `Document.toString()`) is never allowed.

### AD-20 — Component structure comes from the binary's schema [ADOPTED]

- **Binds:** `src/core` (YAML → PipelineModel), `src/adapters/redpandaConnect` (schema, AD-10), `src/adapters/graphPanel`, `webview/` empty state
- **Prevents:** the parser and the schema disagreeing on which fields hold child components; a hand-maintained table drifting from the user's runtime, plugins or edition
- **Rule:** The core builds the PipelineModel from the YAML plus a `ComponentCatalog` passed in as a pure input. The catalog is derived from the cached, transformed schema (AD-10) and says, per component, which fields hold child components or component lists (for example `switch.cases[].output`, `branch.processors`). There is no built-in structural table. Amended 2026-10-08 (user, ticket 3.3): a small core table of display hints (a `switch` case's caption, a broker's outputs route, `workflow` order edges) may say how that structure is shown, never which fields hold children. With no binary or schema (`binaryState` ≠ `ok`), the host sends no model and the webview shows the binary-missing empty state (AD-9).

### AD-21 — Bloblang execution: one-shot `blobl` for the parse, one-shot `run` for test runs [ADOPTED]

- **Binds:** `src/adapters/redpandaConnect` (Bloblang execution module, AD-9 spawn site), the live parse service (CAP-15, entries 4.2 and 4.5), the test panel (CAP-16, entry 4.7)
- **Prevents:** a test run that drops the sample's metadata or cannot tell a deleted message from an empty one; a long-lived, EXPERIMENTAL HTTP server on a local port that can read env vars and files; positions that point at the temporary config instead of the mapping
- **Rule:** (evidence: `epic-bloblang-check-and-test/spike-4-1-findings/findings.md`; adopted by the user 2026-10-12, ticket 4.1)
  - **Live parse:** `blobl -f <temp mapping file>` through the existing buffered one-shot runner with stdin closed (`stdio` `'ignore'`), so no message is mapped. Exit 0 means the mapping parses. On a non-zero exit, the stderr message decides what failed: only `failed to parse mapping: line L char C: <message>` (with its caret excerpt) is a parse error; any other message (for example `failed to replace env vars: required environment variables were not set: [...]` for an unset `${VAR}`) is its own error, shown verbatim, with no position. Never a bare `-` or `-v` (rpk swallows them). Debounced and single-flight per mapping (CAP-15).
  - **Test run:** `run <temp config>` through the same one-shot runner, with a timeout. The config is built by the adapter: `http.enabled: false`, a `generate` input (`count: 1`) that sets the sample's content and metadata, the code under test as the only user processor, keeping the original processor's kind (`mapping` or `mutation`; a `mutation` keeps the input's fields), and a last `mapping` step that writes one JSON line, `{content, meta}` or `{error}`, to `stdout`. No output line and exit 0 means the message was deleted. Exit 1 with `Config lint error` is classified by its message: a Bloblang parse error means the mapping does not parse, and the panel then shows the live parse's (`blobl`) error, never the run's; any other lint message (for example `required environment variables were not set: [...]`) is shown verbatim.
  - **Generate mappings** (amended 2026-10-22, ticket 16; user decision): a `generate` input's `mapping` is never run as the input it is, since a failing `generate` input logs `Failed to read message: failed assignment (line 1) …` and retries every second until the timeout (spike on 4.112.0), so a run error would never come back as a result. Its test run uses the same config with a `generate` input (`count: 1`, `interval: ""`) whose mapping is `root = ""`, so the one message is empty with no metadata, as the message a real `generate` input's mapping starts from (amended 2026-10-22 by the user: empty, not `null`), and the mapping under test as a `mapping` processor; the panel's input is not used. Its results are then read exactly as a processor's (`failed assignment (line N)` with Go to line, deleted, parse errors through `blobl`), and its `${VAR}`s are substituted as a processor's. `count`, `interval` and the input's other fields are ignored; one message per run. Checked against a real `input.generate` on 4.100.0 and 4.112.0: the output content and metadata match, and a mapping that reads `this` fails with the same message (`unable to reference message as structured … message is empty`), which the real input logs and retries while the panel shows it. One difference stays: `root = deleted()` makes a real `generate` input produce nothing and never end, while the panel reports the message as deleted.
  - **Env file:** both the parse and the test run pass the AD-9 env file setting (`redpandaConnect.envFile`, `blobl -e <file>` / `run --env-file <file>`), so they see the same variables as lint and Run.
  - **Process lifetime:** one child per parse or run, killed on timeout; no long-lived child, no port, no `blobl server`. Temporary files live in the extension's storage and are removed after the child exits.
  - **Positions:** parse errors use `blobl`'s mapping-relative `line L char C` (1-based); mapping errors use `failed assignment (line N)`, also mapping-relative. The core position map (E4 R1; `BloblangProcessor.positions`, `src/core/bloblangPositions.ts`) translates both to UTF-16 document offsets: `char` counts Unicode code points; a `char` past its line's end clamps to that line's end and a `line` past the last to the mapping's end (the binary reports both at line ends); a decoded character the YAML decoding produced (a fold's space, an escape's result) maps to the start of its source sequence. Positions in the run's lint message (config-relative, column unreliable) are never used.
  - **`.blobl` files** (amended 2026-12-04, story 68): a `bloblang` document is parsed live as one mapping (its whole text, no YAML parse, no detection), at its own line and column (`plainPositions`), from its own working directory (`workingDirectoryFor`); a processor panel opened from the `.blobl` it loads runs the open `.blobl` text in place of its `from` line (unsaved edits tested) from the pipeline's working directory, its positions, Go to line and hint in the `.blobl`.

### AD-22 — Saved samples: one JSON file beside each config, written by the host [ADOPTED]

- **Binds:** `src/core/samples.ts` (the file model), `src/core/labelEdit.ts` (Add label's rule and edit, 4.16), `src/adapters/bloblangPanel` (`sampleStore.ts`, `panels.ts`), `src/adapters/vscode/bloblangLens.ts` (the count, 4.16), `webview/src/bloblang` (the sample controls and the label note), the `samplesError`, `unlabelledPath` and `previousStep` fields, `addLabelRequested` and `sampleFromPreviousRequested` of AD-5's Bloblang union, the save relink (4.10), the rename (4.17), From previous step (4.18)
- **Prevents:** samples that can't be committed with the pipeline or found again from a new panel; samples that follow a processor's position instead of its name; a hand-edited file silently overwritten; two writers racing on one file
- **Rule:** (adopted by the user 2026-10-15, ticket 4.9; E4 R9, CAP-17)
  - **Location:** `<config without .yaml/.yml>.mapping-samples.json` in the config's folder (`orders.yaml` → `orders.mapping-samples.json`; amended 2026-12-08, story 73: `<name>.samples.json` is rpcn-test's `samples@1` file, and a panel-format file there moves once to the new name on the first read that finds no new one; a `samples@1` file is never moved or read), never `workspaceState` or `.rpcn/`. Untitled configs have no samples file and no sample controls. (The prototype's `.rpcn/samples/<config>/<label>.json` is not used.)
  - **Format:** `{"version": 1, "mappings": [{"label"?: string, "path"?: string, "selected": string | null, "samples": [{"name", "content", "meta": {key: string}}]}]}`, written with 2-space indentation and a trailing newline. Names follow the protocol's (1–100 characters, distinct in an entry); `selected` is `null` or one of them.
  - **Linking:** a labelled processor links to the entry with its `label`, wherever it moves; an unlabelled one to the (unlabelled) entry with its YAML path. New entries are written with `label` when there is one, else `path`. A panel links by the processor's label when it opens. Amended 2026-10-15 (ticket 4.10): on each save of the config, all its panels are relinked in one step (`relinkAll`, one read-modify-write): each live panel whose processor's link (its label, else its path; AD-1 follows it) differs from its samples link moves its entry to the new link, samples and `selected` kept (label → label, label → path, path → label, path → path). The moves are applied together, so one move freeing a link lets another take it (a chain or a swap). No entry: nothing is written and the link follows. A link still taken, by an entry no move frees or by another live panel, doesn't move (never merged): the panel keeps its old link and `Couldn't move the samples to <link>: samples already use it.` is shown. Two live panels never share a samples link: a removed panel whose link another panel took, or a panel coming back to a link a live panel has, is left with no link (no samples) until its next save. After a relink every panel of the config gets the file's `samples`. The file is never rewritten while typing: until the save a panel shows its samples under the old link, and the "no label" note names that link's path. A removed panel relinks nothing. Add label (4.16) keeps its own immediate relink.
  - **Rename** (amended 2026-10-15, ticket 4.17): when a single file is renamed (`onDidRenameFiles`; a folder's rename moves its samples files with it), its samples file is renamed to the new config's name in the new config's folder (`workspace.fs.rename`, no overwrite), only when the old one exists and the new one doesn't. When the new one exists, both are left and `Samples weren't moved: <new name> already exists.` is shown; the panels then show the new name's file. The store's caches (the last text seen, the queue) follow the new names, so the move is not an outside edit, and a moved panel's reads wait for it.
  - **Writer:** the host only (`SampleStore`, through `vscode.workspace.fs`), after every sample change, one read-modify-write at a time per file. The file is created with the first sample; an entry left with no samples is removed, and a file left with no entries is deleted.
  - **Unreadable:** invalid JSON or the wrong shape is never overwritten; panels get `samplesError` and the sample controls are disabled until it reads again.
  - **Outside edits:** while a config has an open panel, a file watcher on its samples file and VS Code's saves reload it; its panels get `samples` when the bytes differ from the last the store read or wrote (the host's own writes are not outside edits). When the selected sample's content or metadata changed, the webview's input becomes the new version and runs (Run on change rules).
  - **The label offer and relink** (amended 2026-10-15, ticket 4.16): a panel whose processor has no label (and whose samples are linked by its path) in a saved config sends `unlabelledPath`, and the webview shows "No label: samples are linked to this processor's position (`<path>`) and are lost if it moves." with **Add label**. Its `addLabelRequested` shows an input box prefilled with `<kind>_<N>` (the first N from 1 free among the document's labels), checked with the binary's rule (`^[a-z0-9_-]+$`, not starting with `_`), against the document's labels and against the file's label entries. On accept one `WorkspaceEdit` inserts `label: <name>` as the processor's first key at its key column (the document is not saved); then the store relinks the path's entry to the label in one read-modify-write (samples and `selected` kept; no entry: no write, no file). Only then do the panel's link, title and snapshot follow. A processor that changed meanwhile, or an edit that did not apply, relinks nothing and shows the error. A relink that can't happen (an entry already has the label, so nothing is merged; the file can't be read; the write fails) removes the inserted `label:` text again (when it is still there), keeps the path link and the offer, and shows `Couldn't add the label: <reason>`. Following labels the user types, and renaming a label, are 4.10's (Linking).
  - **From previous step** (amended 2026-10-17, ticket 4.18; E4 R14): for a processor at `<list>[n]`, its previous steps are `<list>[n-1]`, `<list>[n-2]`, … in the same list while each is a `mapping` or `mutation` (`previousSteps` in `src/core/bloblangProcessors.ts`); an item of another kind or the start of the list ends them, a list boundary (a `try:`, `catch:`, `for_each:` or `switch` case list) is never crossed, and a `processor_resources` item has none. The one exception (amended 2026-10-22, ticket 23): when a YAML document's input is a top-level `input.generate` with a mapping (not a `broker`, not another input kind) and no input-level `processors` (of any kind; the input map's `broker` and `processors` keys are read from the parsed YAML), that generate entry is the last previous step of the same document's `pipeline.processors[0]`, and so the end of the chain for the processors after it (`previousSteps` takes the unfiltered list, `generate` entries included). It needs no sample: it starts the chain with its own run (ticket 16's empty-message run, `testConfig('generate', …)`, never the input itself), and a processor before it with a selected sample still starts the chain there; its title is the input's `label`, else `input.generate`. While there is one, the snapshot names it (`previousStep`) and the sample controls end with **From previous step** (named "New sample from <previousStep>"). Its `sampleFromPreviousRequested` reads the samples file, finds the nearest previous step whose entry (by its label, else its path) has a selected sample, and runs every step from there up to `n-1` in order with the binary, each through the AD-21 runner on the last one's output (content and metadata); the pipeline's input (except a generate step's mapping, as above) and processors of other kinds never run, and nothing is inferred from the Bloblang. An `ok` last output becomes a new sample of the panel's processor, `from <previousStep>` (made unique as `… 2`, `… 3`, cut to 100 characters), its metadata with non-string values as JSON text, selected and saved through the store (an `add` change), and the panel gets `samples`, so the webview runs it (switching rules). A step that deletes the message saves nothing and shows `"<step>" deleted the message; no sample was saved.`; any other result `"<step>" failed: <message>`; no sample in the chain `"<previousStep>" has no sample to run.` While the config has unsaved changes nothing runs and `Save <file> first: samples are linked to the saved file.` is shown (entries follow saved links, per Linking); an edit during the runs saves nothing (`The file changed while the previous steps ran; try again.`); an unreadable file shows `The samples file can't be read: <reason>`; a name taken between the read and the write is made unique again once, else `Couldn't save the samples: another sample took its name.` One request per panel at a time; another meanwhile is ignored. The panel's own runs still apply only its processor, and no other entry of the file changes.
  - **The lens's count** (amended 2026-10-15, ticket 4.16): "▷ Test mapping" reads the samples file through the same store and shows `· N samples` (`· 1 sample`; none, a missing or unreadable file, or an untitled config: no count), by the panel's linking rule. Lenses refresh after the store's own writes (`onDidWrite`), its outside-edit reloads, a VS Code save of a `*.mapping-samples.json`, and any create, change or delete of one: one workspace watcher on `**/*.mapping-samples.json`, plus, for a config outside every workspace folder (which the glob does not see), a watcher on its folder's `*.mapping-samples.json` while a document of that folder is open. No open panel is needed.
  - **`.blobl` files** (amended 2026-12-04, story 68): a `.blobl` file's Test mapping opens the panel of the processor that loads it (`from "<path>"` from its pipeline's working directory, found among the open configs and the workspace's YAML files; a quick pick when several do), with that processor's samples, unchanged in format and linking; a `.blobl` no processor loads gets a standalone panel (key `<file>#`) with no samples file, its input kept only while the panel is open.

### AD-23 — Redpanda Cloud API contract [ADOPTED]

- **Binds:** the new `src/adapters/cloud` (token cache, Control Plane and Data Plane clients), the deploy, lifecycle, secrets and pre-deploy check of epic 5 (E5 R1–R11), and the integration tests' fake of both APIs.
- **Prevents:** stories each guessing the API from thin docs; an update that clears a pipeline's description and tags; an array of tags; an unquoted secret reference the create rejects; an error state shown blank; token requests that use up the organization's daily quota.
- **Rule:** (adopted by the user 2026-11-02, after the review, from spike 5.1 run 3, `epic-deploy-to-redpanda-cloud/spike-5-1-findings/findings.md`; one Dedicated cluster, Connect 4.115.0)
  - **Token:** `POST https://auth.prd.cloud.redpanda.com/oauth/token`, form `grant_type=client_credentials`, `client_id`, `client_secret`, `audience=cloudv2-production.redpanda.cloud`; cached in memory for `expires_in` (86400 s) less a margin, one request per window and service account, because the organization has 100 tokens a day. A 401 there (`{error, error_description}`) means the credentials are wrong. The token is never logged or written.
  - **Clusters:** `GET https://api.redpanda.com/v1/clusters?page_size=100`, following `next_page_token`; then `GET /v1/clusters/{id}` for `dataplane_api.url` and `redpanda_connect.version` (the list does not carry the Data Plane address). Dedicated (`TYPE_DEDICATED`) offers the pipeline API (probed, and the only type exercised in epic 5's manual checks); BYOC (`TYPE_BYOC`) is listed and deployed to by the same code, expected to work, unverified until a BYOC cluster is available (epic 5 retrospective AI-3). A cluster with no `dataplane_api.url` is shown as "no pipeline API"; a cluster whose details can't be read is shown as "could not read its details"; a cluster whose pipeline list fails shows the error row "Could not list the pipelines: {message}" under it when expanded (amended 2026-11-11, epic 5 retrospective AI-2). Serverless is out of scope. The Control Plane allows 200 requests a minute per account and 2,000 per organization.
  - **Pipelines** (`{dp}/v1/redpanda-connect/pipelines`): list (`pipelines`, `next_page_token`, `filter.name_contains`); create `POST` `{display_name, description, config_yaml, resources: {cpu_shares, memory_shares}, tags: {string: string}}` → 200 `{pipeline}` in `STATE_STARTING` (the extension's create sends no `description`: epic 5 R3, amended 2026-11-11); get `GET /{id}` → `{pipeline}`; update `PUT /{id}` **replaces** the pipeline, so it always sends every field (a missing `config_yaml` is rejected, a missing description or tags is cleared); `PUT /{id}/start`, `PUT /{id}/stop`; `DELETE /{id}`, then 404. An update of a running pipeline restarts it. States: `STATE_STARTING`, `STATE_RUNNING`, `STATE_STOPPED`, `STATE_ERROR` observed; `STATE_STOPPING` and `STATE_COMPLETED` per the documentation. Transitions are polled (5 s); `STATE_ERROR` can come with no reason, shown as such.
  - **Validation:** the create lints the config; a 400 carries `details[].details[]` entries of `type.googleapis.com/redpanda.api.common.v1.LintHint` `{line, column, hint}` (with an `ErrorInfo` `REASON_CONNECT_INVALID_PIPELINE_CONFIGURATION`), shown as diagnostics at that line; a missing secret is the hint `required secrets were not set: [secrets.NAME]`. The lint sees `${secrets.NAME}` as empty, so a reference inside Bloblang is quoted; the value itself reaches the pipeline. Lint on update is assumed, unverified. No separate lint endpoint is used (the guessed paths answered PERMISSION_DENIED to this service account).
  - **Components:** `GET {dp}/v1/redpanda-connect/components` → `{components: {version, inputs, outputs, processors, …}}`, each `{name, type, status, …}`: what the cluster runs, for the pre-deploy check. `GET {dp}/v1/redpanda-connect/config-schema` is its schema.
  - **Secrets** (`{dp}/v1/secrets`): list (`secrets`, `filter.name_contains`; 1–3 s per call); create `POST` `{id, scopes: ["SCOPE_REDPANDA_CONNECT"], secret_data: base64}` → 201, an existing id → 409; `DELETE /{id}` → 204. Ids follow the documentation's `^[A-Z][A-Z0-9_]*$`. Values are never read back.
  - **Errors:** API bodies are `{code, message, details}` (`INVALID_ARGUMENT`, `PERMISSION_DENIED`, `UNKNOWN`, …); 400 validation, 401 a bad token on the Data Plane (the Control Plane answers a malformed token with 500), 403 permission, 404, 409. Messages are shown with secret values masked.

### AD-24 — Reading pipeline logs from the logs topic [ADOPTED]

- **Binds:** the new `src/adapters/logs` (the Kafka client and the record reader), the log access, live log, history, filters, states, strip and export of epic 6 (E6 R1–R7), and the integration tests' in-memory fake of the reader.
- **Prevents:** stories each guessing the address, the auth and the read pattern; a consumer group that needs another ACL and leaves committed offsets behind; a client that cannot decode the topic's Snappy records or that ships a native module; history that seeks below the log's start.
- **Rule:** (adopted by the user 2026-11-05, when they marked spike 6.1 done, from spike 6.1 run 2, `epic-pipeline-logs/spike-6-1-findings/findings.md`; one Dedicated cluster, a one-partition topic)
  - **Address:** the Control Plane cluster's `kafka_api.seed_brokers` (AD-23's `GET /v1/clusters/{id}`); TLS always, the system CAs; never asked of the user.
  - **Auth:** SASL SCRAM-SHA-256 or SCRAM-SHA-512, the user's choice per cluster; username and password in VS Code's secret storage per cluster (`context.secrets`), passed to the client in memory only; never in a setting, a file, argv, a message or a log line.
  - **Reading:** `__redpanda.connect.logs`, no consumer group and no commit: partitions from metadata; a pipeline's records are those whose key is its pipeline id, on its murmur2 partition when the topic has several partitions (unproven: read every partition until a story proves the placement); the value is JSON (`time`, `level`, `message`, `instance_id`, `path`, `pipeline_id`, further fields).
  - **Time:** ListOffsets by timestamp gives the first offset at or after a time; reads go forward from it; never below the log's first offset (ListOffsets earliest); records older than the brokers' local retention come from tiered storage, through the same fetch.
  - **Live:** fetch from the end with a 2 s maximum wait, repeated while the panel follows.
  - **Client:** `@platformatic/kafka` (decodes Snappy, groupless reads through its public API), bundled by esbuild with `import.meta.url` defined from `__filename` and its `native.wasm` beside the bundle; its optional native `@node-rs/crc32` is not shipped. The reader is an interface (`LogReader`) so tests use an in-memory fake and the client can be replaced.
  - **Shown:** `license_org` is never shown (ticket 38's rule for the license); messages are masked like every Cloud message.
  - **Errors:** a refused sign-in is `SASL_AUTHENTICATION_FAILED` (Kafka 58), nested in the client's aggregate error; a refused read is an authorization error; anything else is a connection error, retried.
  - **Amended 2026-11-11, epic 6 retrospective AI-3** (the rules the build fixed, from the code and the 6.2–6.7 plans):
    - **Cap:** at most 5,000 records are kept (`MAX_LOG_ROWS`, `src/shared/logsProtocol.ts`), by the host and the webview alike. A read forward drops the oldest (shown as left out; Load older reads them back); Load older at the cap drops the newest and pauses Live.
    - **Filtering on the host** (6.4): the levels, the search and the field chips are applied by the panel adapter as records are read, so only matching records are kept and the cap counts matches; every record of the pipeline read is counted once per level (by its offset) for the level chips and "N of M records match"; a filter change reads the range again. A regular expression that is invalid or could backtrack for a very long time is refused (`slowPattern`), and at most 10,000 characters of each value are searched.
    - **Node floor** (6.2): `@platformatic/kafka` needs Node 22.22 or later (`Promise.withResolvers`) while `engines.vscode` stays `^1.100.0`. On an older Node, Set up log access and Show logs say "Pipeline logs need a newer VS Code (Node 22.22 or later; this one has <version>)" and send nothing (`src/adapters/logs/runtime.ts`; the integration test NEEDS_NEWER, run on the floor).
    - **Two retry layers:** the reader (`platformaticReader.ts`) answers a moved leader (Kafka 5 or 6) or a connection error within one fetch by reading the topic's leaders again and fetching again, up to 3 times with a backoff of n × 500 ms; a position below the log's start goes on from its first offset. What still fails reaches the panel (`logsPanel.ts`): a refused sign-in or read is shown and not retried by itself; anything else is Connection lost, tried again after 5, 10, 20, 30 and 60 s and every 60 s after that (`RETRY_DELAYS_MS`), only while the tab is visible, Retry now at once; a tail goes on from its positions.
    - **Known gap (retrospective C1, backlog bug 51):** a retry after Connection lost resumes every partition from the newest timestamp seen on any partition, so on a topic with several partitions the records of a partition that was behind are skipped. Harmless on the one-partition topic seen so far; open until bug 51 is fixed.
    - **Still open** (spike 6.1's "not proven", `spike-6-1-findings/findings.md`): a logs topic with several partitions (the reader reads every partition; key placement by murmur2 unproven; the integration fake has one partition); a BYOC cluster; a user with a narrower grant than the spike's (DescribeConfigs succeeded, so Read alone is unproven); high log volume (the spike saw 54 records in 24 hours, cluster-wide); the client on Windows and macOS.

### AD-25 — Reading pipeline metrics [ADOPTED]

- **Binds:** the new `src/adapters/metrics` (the local and Cloud sources), the pure `src/core` metrics model (Prometheus text parser, figures, series-to-node mapping), the Pipeline Metrics tab and the graph figures of epic 7 (E7 R1–R9), the run arguments of AD-13 (amending `RUN_FLAGS`, `src/core/args.ts`), and the integration tests' in-memory fake of the source.
- **Prevents:** stories each guessing the address, the auth, the label that picks a pipeline, the path form and the read interval; a local run that listens on every interface or collides with another run; reading a 1.5 MB cluster-wide body every second; a negative rate after a restart; the input's end-to-end latency marked as the bottleneck.
- **Rule:** (adopted by the user 2026-11-18, when they marked spike 7.1 done, from spike 7.1, `epic-pipeline-metrics/spike-7-1-findings/findings.md`; one Dedicated cluster, Connect 4.118.0, one pod per pipeline)
  - **One source interface:** `MetricsSource` gives `read(): Promise<MetricsReading>`, a reading being a time (the read's own; samples carry no timestamps) and the Prometheus text's samples already filtered to one pipeline. It reports failures as `refused`, `unreachable` or `notServed`. The panel and the graph see only this interface. The integration tests use an in-memory fake (`src/test/helpers/fakeMetrics.ts`, as AD-24's `LogReader`). No `vscode` import in the sources.
  - **Local source:** each Run (AD-13) gets a free port picked by the extension on 127.0.0.1 (listen on port 0, read the port, close, pass it): `--set http.enabled=true --set http.address=127.0.0.1:<port>` replaces `http.enabled=false`. A run that fails to bind (address in use: the port was taken between the check and the child's bind) is restarted once with a new free port; if that fails too, the error is shown. It reads `http://127.0.0.1:<port>/metrics` while the run lives (every 2 s, entry 2 confirms). The whole body is the run's own pipeline. A config whose own `metrics` or `http` section turns metrics off or moves them is entry 2's open question (override, or the `notServed` state).
  - **Cloud source:** the address is the Control Plane cluster's `prometheus.url` (AD-23's `GET /v1/clusters/{id}`; spike 7.1 found it equal to the Cloud UI's address), never asked of the user. HTTPS GET with basic auth: the user is a stored value per cluster, defaulting to `prometheus` (the only user seen, on this cluster only; unproven elsewhere), and the per-cluster password is kept in `context.secrets`; never in a setting, a file, argv, a message or a log line. `Accept-Encoding: gzip` always (1.5 MB → 84 KB on the probed cluster). The body is the whole cluster's (about 9,400 series); a pipeline's series are those whose **`pipeline_id`** label equals its Data Plane id, and other sample lines are dropped before parsing; `#` lines (`# TYPE`, `# HELP`) are kept, or the type is taken from the family name (`*_latency_ns` summaries, the rest counters). The test read for Set up metrics access is one GET: 200 accepted, 401 (empty body, the same for a missing and a wrong password) refused and not retried.
  - **Interval:** the Cloud is read every **10 s** while the tab (or a graph showing figures) is visible. One read is in flight at a time, with a 15 s timeout (a read takes about 0.4 s, once 3.4 s). Never more often than every 5 s: the endpoint caches its answer for about a second, and each read is the whole cluster. Bursts 1 s apart were not limited. Unreachable is retried as AD-24's panel retries (5, 10, 20, 30, 60 s, then every 60 s, only while visible).
  - **Series:** Connect's own names, the same locally and in the Cloud: counters `input_received`, `processor_received` / `_sent` / `_error`, `processor_batch_received` / `_sent`, `output_sent` / `_batch_sent` / `_error` / `_rejected`, connection counters; summaries `input_latency_ns`, `processor_latency_ns`, `output_latency_ns` with `quantile` 0.5, 0.9, 0.99, `_sum`, `_count`, in ns. Each component series carries `path` (`root.input`, `root.pipeline.processors.N`, `root.output`) and `label` (`""` when none). The Cloud adds `pipeline_id`, `instance` and `pod`, which are never shown. Series without `path` are ignored.
  - **Figures:** rates are the difference of two readings over the time between them. A counter that goes back, or a new `pod` (a restart), starts a new count, never a negative rate. Several pods of one pipeline (unproven): counters and `_sum` / `_count` are summed across pods per `path` + `label`; quantiles are kept per pod and the highest is shown. The error share is `processor_error / processor_received`. The mean latency is `_sum / _count` over the window.
  - **Bottleneck:** (amended 2026-11-20, ticket 7.7, user decisions) a component's share is the time it spent over the window (its Δ`_latency_ns_sum`) divided by the total of the top-level processors, the output's top-level series and every resource (a processor or output not nested, by Connect's path, in another of its kind; a `resource:` processor reports no series of its own, so the resource's `root.processor_resources` series carries its time; probed on 4.100.0, which also reports a resource's children under `root.processor_resources.…` with no label and an output `broker`'s children at `root.output.broker.outputs.N` with no `root.output` series); the slowest is the largest share, among the leaves only (no component of its kind nested in it: a `sleep` inside a `branch` is marked, not the branch; a resource is a leaf when its config node has no child components, and with no config every resource is), the first in config order on a tie, none while no share is known (no rates yet). Every component except the input shows its share of the same total. `input_latency_ns` is end-to-end (read to ack) and is never compared with them: the input has no share. Components with errors over the window are marked too. A gap is named, from `root.output`'s own series only (none under a `broker`: the input's rate alone, no gap), when the output's rate differs from the input's by more than 5% ("Input 200.0/s → Output 150.0/s · gap 50.0/s (25%)", else "no gap"), neutral text. All of it is computed in `src/core/metrics.ts` (`figures`, `bottleneck`, `metricsSummary`) over the figures' window; the host sends the marks (the tab's rows and summary, the graph's `nodeFigures`) and the webviews only render them, with theme colours, never AD-17's lint marker classes.
  - **Mapping to nodes (AD-7, AD-17):** the host maps each series to a node id; the webview never maps. A non-empty `label` that is unique in the config gives `label:<label>` (`res:<kind>:<label>` for a resource), as the model has it. Otherwise (no label, or a label used more than once, which AD-7 and `src/core/componentId.ts` give the path id after its first use) the series maps by its `path`: `path:` plus Connect's path converted to AD-7's form: `root.` dropped and `.N` written `[N]` (`root.pipeline.processors.0` → `path:pipeline.processors[0]`). A series with no matching node is shown in the tab but not on the graph.
  - **Still open** (spike 7.1's "not proven"): resources' and nested processors' paths in the Cloud; several instances of one pipeline; a restart's new `pod`; larger clusters' body size; BYOC.

### AD-26 — The RPCN AI Assistant: an embedded Agent SDK behind a host port, through a configurable Anthropic endpoint [ADOPTED]

- **Binds:** the planned RPCN AI Assistant (design and author stages first: the `rpcn-design`, `rpcn-author` and `rpcn-test` skills of the `rpcn-skills` project), its assistant view, the new `src/adapters/assistant` (the agent host adapter, the tool server and the access), the tools that expose existing features to it, and the integration tests' in-memory fake of the host.
- **Prevents:**
  - the view coupled to one agent library;
  - a second copy of `rpcn_check` behaviour that disagrees with the extension's lint;
  - a model, endpoint or key the extension cannot set (the Redpanda ADP proxy);
  - an API key in settings, files, argv or logs;
  - an agent that runs, deploys or writes outside the workspace without the user;
  - the stage held only in chat state, so a reload loses it.
- **Rule:** (adopted by the user 2026-11-24, when they accepted spike 65's findings, `_bmad-output/backlog/spike-can-the-extension-host-the-agent-sdk-through-the-adp-proxy-findings/findings.md`; Linux x64, `@anthropic-ai/claude-agent-sdk` 0.3.329 / Claude Code 2.1.329, `claude-opus-5-5` through the Redpanda ADP proxy)
  - **One host port.** `AssistantHost` gives `start`, `answer`, `approve` and `cancel`, and emits `progress`, `question`, `approval`, `fileWritten`, `result` and `error`. It has no `vscode` or SDK import. The assistant view and its controller see only this port, and the integration tests use an in-memory fake of it.
  - **First adapter: the Claude Agent SDK, embedded in the extension host.**
    - `query()` runs with: `model`; `env` holding `ANTHROPIC_BASE_URL` and the key (`ANTHROPIC_API_KEY` or `ANTHROPIC_AUTH_TOKEN`, per the proxy's auth); `plugins: [{ type: "local", path }]` naming a version-pinned copy of `rpcn-skills` bundled in the extension; `skills` limited to the RPCN skills; and `cwd` set to the workspace folder.
    - Each `AskUserQuestion` reaching `canUseTool` becomes a `question` event, and every other call that needs approval becomes an `approval` event.
    - The message stream becomes `progress`, and a file-write hook becomes `fileWritten`.
    - Claude models only, through Anthropic, Bedrock, Vertex, Foundry or a proxy that serves the Anthropic Messages API.
    - The SDK is `@anthropic-ai/claude-agent-sdk`, version pinned. It is ESM only and is loaded with a dynamic `import()`.
    - The adapter builds the agent's whole environment, because the SDK's `env` replaces it:
      - `PATH`, `HOME` and `LANG`;
      - `ANTHROPIC_BASE_URL` and the key, as `ANTHROPIC_AUTH_TOKEN` (Bearer, the default) or `ANTHROPIC_API_KEY` (`x-api-key`), chosen by a setting;
      - `ANTHROPIC_DEFAULT_HAIKU_MODEL`, `ANTHROPIC_DEFAULT_SONNET_MODEL`, `ANTHROPIC_DEFAULT_OPUS_MODEL` and `ANTHROPIC_SMALL_FAST_MODEL`, all set to the chosen model;
      - `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC` and `DISABLE_AUTOUPDATER`;
      - `RPCN_BINARY`, set to the binary AD-9 resolved;
      - `CLAUDE_CONFIG_DIR` and the `uv` and XDG data and cache folders, pointed into the extension's storage, so the agent writes nothing under the user's home.
    - **Runtime, installed by the user** (amended 2026-11-25): the extension never ships Anthropic's SDK or Claude Code binary. There is one VSIX for every platform.
      - The assistant needs a runtime: the pinned SDK and this platform's binary package. The user installs it with Install assistant runtime…, after explicitly agreeing to Anthropic's terms (remembered per version).
      - The extension downloads the two package tarballs straight from the npm registry over HTTPS, honouring proxy and CA settings, with no npm needed.
      - It checks each tarball against the sha512 integrity pinned in the extension (`assets/agent-runtime.json`, generated from `package-lock.json` at build), and unpacks them into the extension's global storage.
      - The SDK and binary are loaded only from there, at the pinned version. Missing or of another version gives the "install" state, not an error.
      - Update assistant runtime follows a new pin, and Remove assistant runtime deletes it.
  - **One tool layer, written once.**
    - `RpcnTools` give the `rpcn_check` operations (binary, list, fields, lint, Bloblang check, dry run, test, handoff check) on the extension's own binary resolution (AD-9) and lint arguments (AD-12). Each returns `rpcn_check`'s `SCHEMA.md` envelope.
    - Feature tools add read-only views of existing features: metrics figures and the bottleneck (AD-25), recent log errors (AD-24), Cloud pipelines and their state (AD-23), the pipeline model, diagnostics, and environment variable names (never values).
    - The tools are served to the SDK as an in-process MCP server (`createSdkMcpServer`) with `alwaysLoad: true`. Without it, Claude Code hides them behind its tool search. The same functions may later be registered as VS Code Language Model Tools, or as a standalone MCP server.
    - The agent may use the `rpcn_*` tools or the skills' own `rpcn_check` script. Both return the same envelope, and the spike saw both. Making it prefer the tools needs a change to `rpcn-skills`, through a change request to that project.
    - Results are compact summaries, masked. Pipeline data (log messages, records) is marked as untrusted data in results.
  - **Access.**
    - `redpandaConnect.assistant.model`, `redpandaConnect.assistant.baseUrl` and `redpandaConnect.assistant.auth` (`bearer`, the default, or `x-api-key`) are settings.
    - The key is in secret storage only. It's set by Set up assistant access…, which ends with a test call, and passed to the agent process only in its environment.
    - The model setting offers what the endpoint's `/v1/models` lists.
    - Errors from the endpoint's own format (ADP: a 401 with `details`, a 403 `model_not_allowed`) and from Anthropic's are both mapped to the view's messages.
    - The view shows a waiting state while the first token takes several seconds.
  - **Boundaries.**
    - Shell is limited to the skills' own `rpcn_check` calls. Any other shell command or tool call needs approval.
    - Writes stay inside the workspace, and an existing pipeline is never overwritten.
    - A stage writes its own artifact without asking: the design note, the pipeline and its `.blobl` and `.env.example` files, and the test report, at the path the stage names inside the workspace. Every other write asks.
    - Reads inside the bundled skills are allowed without asking. Shell commands are allowed without asking only for `uv run` of an `rpcn_check.py` that resolves inside the bundled skills, with no shell metacharacters.
    - Run, Deploy and other actions with effects outside the editor are approval-only tools or user buttons, never automatic.
    - The user's own Claude configuration is not loaded (`settingSources: []`).
    - The skills allowlist limits what the model may invoke, but Claude Code's bundled skills and built-in plugins still load. Whether to hide them further is the epic's decision.
  - **Stage from files.** The stage comes from the artifacts on disk (the design note's `status` via the handoff check, the pipeline and the test report), not from the conversation.
  - **Other models are a later adapter behind the same port** (the VS Code Language Model API, or an OpenAI-compatible endpoint). That adapter owns its agent loop, and is added only when a requirement asks for it.

### AD-27 — Pipeline unit tests: a tests adapter on the RedpandaConnect adapter, a pure output parser [ADOPTED]

- **Binds:** epic 9 (`epic-pipeline-unit-tests`): the new `src/adapters/tests` (the VS Code test controller), the pure `src/core/testCases.ts` (a file's cases and their lines) and `src/core/testOutput.ts` (the `rpk connect test` text parser and each case's outcome), the `test` argument list (`buildTestArgs` in `src/core/args.ts`, `buildTestCommand` in the adapter) and the runner `src/adapters/redpandaConnect/unitTests.ts`; entries 2 to 6 extend them.
- **Prevents:** a second spawn site, a second argument builder, a parser per story, and results mapped by name when names repeat.
- **Rule:** (story 9.1, user 2026-12-08)
  - Only `src/adapters/redpandaConnect` spawns (AD-9): `rpk connect test <pipeline>` runs on the streaming spawn site (a cancel stops it), with lint's and Run's `--resources` (the pipeline's own `<name>.resources.yaml`, story 71) and `--env-file`s, `NO_COLOR=1`, the working directory of bug 67, a 120 s timeout. `--verbose` names each case; rpk consumes it, so through rpk it is not passed and a target's result stands for the cases it did not fail. The target is glob-escaped on POSIX, as lint's. No `--templates`.
  - One run per pipeline, one after another: the binary finds `<name>_benthos_test.yaml` beside it, else the config's own `tests:` (a config's own `tests:` is not run while a test file is beside it, probed on 4.100.0 and 4.112.0). Run on a case runs its pipeline and updates every case of it.
  - A case is its file and line (the line its mapping starts on, as the binary's `[line N]`) and its name; names may repeat. Results are read from the text output only: `Test '<f>' succeeded|failed`, the `Failures:` block, `Failed to execute test target`, `Failed to obtain test targets`, `No tests were found`, ANSI codes stripped (they survive `NO_COLOR=1`). A run that is not a case result errors every case with its reason, never throws.
  - The Testing view is the stable `vscode.tests` API: one Run profile, no debug, coverage or continuous run. The corpus records both pinned binaries' output (`test/corpus/fixtures/*.test/`).
  - (story 9.3) The unit tests' Problems are one DiagnosticCollection, `redpanda-connect-unit-tests`, owned by the tests adapter, source `Redpanda Connect tests` (never lint's, so lint's quick fixes and the graph leave them alone); the diff and the run-error classes are read in `src/core/testOutput.ts`.

## Consistency Conventions

| Concern | Convention |
| --- | --- |
| Command and setting IDs | One namespace, `redpandaConnect.*`, for commands (for example `redpandaConnect.showGraph`, `redpandaConnect.hideGraph`, `redpandaConnect.run`, `redpandaConnect.stop`, `redpandaConnect.refreshSchema`) and settings (for example `redpandaConnect.binaryPath`, `redpandaConnect.autoOpenGraph`, `redpandaConnect.filePatterns`, `redpandaConnect.resourceFiles`, `redpandaConnect.envFile`). `[ASSUMPTION]` |
| Message types | camelCase `type` literals in `protocol.ts` (AD-5). Host→webview: nouns or states (`model`, `parseError`, `selection`). Webview→host: past-tense intents (`nodeActivated`, `installGuideRequested`), plus `ready`. |
| Text ranges | AD-16. Adapters convert offsets with `TextDocument.positionAt` / `offsetAt`. |
| File detection | AD-18. The predicate is a pure function in `src/core`; only the registry calls it. |
| Errors | Binary state and its notifications are owned by the RedpandaConnect adapter (AD-9). Other modules get a typed result and never notify on their own. Parse errors go to the webview banner (AD-6), not notifications. |
| Logging | One `OutputChannel` named "Redpanda Connect", created in `src/extension.ts` and passed to the adapters. The core does not log. `[ASSUMPTION]` |
| Config | Settings are read only in adapters and passed to the core as plain values. Settings changes re-resolve the binary and re-read the version (AD-9, AD-10). |
| Tests | Core unit tests, adapter tests and integration tests run under mocha through `@vscode/test-cli` (`npm test`, on VS Code stable and the 1.100.0 floor). The corpus harness runs under vitest against `test/corpus/` configs and real binaries (`npm run test:corpus`). |

## Stack

| Name | Version |
| --- | --- |
| VS Code engine (`engines.vscode`) | ^1.100.0 |
| @types/vscode | 1.100.0 (matches engine; vsce rejects types newer than the engine; generator-code writes latest, so edit after scaffold) |
| VS Code stable (target) | 1.140.0 |
| Node.js (dev / CI) | 24.x LTS (CI `node-version: '24'`, latest 24.x; not pinned to a patch) |
| @types/node | 20.19.43 (20.x, the engine floor's Node) |
| TypeScript | ~6.0.3 (not 7.x) |
| generator-code (scaffold) | 1.12.0 |
| esbuild (two bundles: node extension, browser webview) | 0.28.2 |
| react / react-dom | 19.3.0 / 19.3.0 |
| @types/react / @types/react-dom | 19.3.0 / 19.3.0 |
| @xyflow/react | 12.12.0 |
| elkjs (`elk.bundled.js`) | 0.12.0 |
| yaml (eemeli) | 2.9.1 |
| @vscode-elements/elements | 2.5.1 |
| @vscode/codicons | 0.0.46-24 |
| redhat.vscode-yaml (extensionDependency) | >=1.24.0 stable |
| vitest | 5.0.3 |
| @vscode/test-cli / @vscode/test-electron | 0.0.15 / 3.1.0 |
| @vscode/vsce | 4.0.0 |
| ovsx | 1.2.0 |

## Structural Seed

```text
/
  package.json          # single package; extensionDependencies: redhat.vscode-yaml
  src/
    extension.ts        # activation, composition root, OutputChannel
    core/               # pure: YAML→PipelineModel, nodeAt, lint parser, detection predicate, schema transform
    adapters/
      vscode/           # diagnostics, Quick Fixes, snippets, commands, status bar, DetectionRegistry
      redpandaConnect/  # binaryState, arg builder, schema gen + cache, lint, Pseudoterminal run
      redhatYaml/       # registerContributor schema supply
      graphPanel/       # WebviewPanel lifecycle (beside, locked, 1 per URI), messaging, NodeStatusService
    shared/
      protocol.ts       # PipelineModel + host↔webview discriminated union
  webview/              # React + @xyflow/react + elkjs; imports only src/shared
  syntaxes/             # Bloblang TextMate injection grammar
  test/
    corpus/             # sample Redpanda Connect configs for core tests
```

Edit and navigation flow:

```mermaid
sequenceDiagram
  participant U as User
  participant TE as TextEditor / TextDocument
  participant H as Host (graphPanel adapter)
  participant C as core (parse, nodeAt)
  participant W as Webview
  W->>H: ready
  H->>W: snapshot (model, nodeStatus, selection, hostStatus)
  U->>TE: keystroke
  TE->>H: onDidChangeTextDocument
  H->>C: parse(text)
  alt valid
    C-->>H: PipelineModel
    H->>W: model (complete)
    W->>W: ELK layout + render, reconcile by node ID
  else parse failure
    C-->>H: error
    H->>W: parseError (webview keeps last model + banner)
  end
  H->>C: nodeAt(model, cursorOffset)
  H->>W: selection
  H->>W: nodeStatus (on diagnostics change)
  U->>W: click node
  W->>H: nodeActivated {nodeId, via}
  H->>TE: revealRange(node range) + set selection
```

Operational envelope:

| Concern | Decision |
| --- | --- |
| Distribution | POC: GitHub Actions packages a `.vsix` with `vsce package` on every push, installed by hand. Publishing to the VS Code Marketplace (`vsce publish`) and Open VSX (`ovsx`) is parked. |
| Versioning | SemVer 0.x for the POC. `[ASSUMPTION]` |
| Publisher | `ajurcenk` on both VS Code Marketplace and Open VSX; display name "Pipeline Designer for Redpanda Connect"; extension name `rpcn-pipeline-designer` `[ASSUMPTION]`. |
| Environments | Local dev through the Extension Development Host (F5). CI on GitHub Actions, Node 24.x: `@vscode/test-cli` (mocha) + the vitest corpus harness. No server-side infrastructure. |
| CI binary | CI runs parity and corpus tests against Redpanda Connect v4.100.0 (minimum supported) and pinned v4.112.0. |
| Secrets | None for the POC; `VSCE_PAT` and `OVSX_PAT` only once publishing is unparked. |
| Runtime dependencies | The user's local `rpk` or `redpanda-connect` binary (AD-9), plus `redhat.vscode-yaml` (AD-11). Minimum supported Redpanda Connect version is v4.100.0. |
| Compatibility | `engines.vscode ^1.100.0`. Only stable APIs, so no proposed `editorInsets`. |
| Licensing | Extension: Apache-2.0. elkjs (EPL-2.0) bundled unmodified, with its license notice. |

## Deferred

| Item | Why it can wait |
| --- | --- |
| Lint while typing (temp file) | Live schema validation covers typing. Revisit if save-only lint feels slow. |
| ~~Lint via stdin~~ Closed | Spike 1.1: `lint` does not read stdin (`-` is opened as a file and fails), so lint always gets a file path. |
| Panel restore after reload (`WebviewPanelSerializer`) | POC reopens via auto-open or Show graph (AD-1). |
| ELK in a web worker | Main-thread `elk.bundled.js` is enough for POC-sized configs (AD-4). |
| Bloblang LSP (teyfix/bloblang-lsp) | Young project. Highlighting is enough for the first release. |
| Graph editing + YAML write-back (yaml Document API / minimal edits) | The first release is read-only. AD-2/AD-3/AD-19 already route any later edits through host intents and minimal ranges. |
| Large configs (thousands of lines) | Out of scope. Complete-model resend (AD-6) is sized for typical configs. |
| Streams mode (multiple pipelines) | Out of scope in the brief. |
| ~~BYOC deploy~~ Closed | Built in epic 5 (AD-23) for BYOC and Dedicated clusters, in its own `src/adapters/cloud` adapter; Dedicated is the verified type. |
| ~~Metrics~~ Closed | Built in epic 7 (AD-25, `epic-pipeline-metrics`, done 2026-11-21) for a local run and a Cloud pipeline, in its own `src/adapters/metrics` adapter. |
| Testing (`rpk connect test`), debugging | Unit tests are epic 9 (AD-27, from 2026-12-08), on the RedpandaConnect adapter (AD-9). Debugging is a later phase in the brief. |
| ~~AI assist~~ Closed | Built in epic 8 (AD-26, `epic-rpcn-ai-assistant`, done 2026-12-17): design, author, test, describe, explain and change, in one VSIX for every platform (AD-26, amended 2026-11-25). Tune, scale and deploy stages wait for their skills. |
| elkjs license | Accepted for the POC. Revisit before 1.0 (alternative: @dagrejs/dagre 3.1.1, MIT). |
| Bundled schema fallback | Parked in the brief. The schema always comes from the user's binary for now. |
| Telemetry | Not needed for a POC. Not decided. |
| i18n | English only for the POC. Not decided. |

## Open Questions

- Standalone `redpanda-connect` vs `rpk connect` subcommand parity: verify in the first spike.
- Lint output format and `list --format jsonschema` output: verify against the real binary in the first spike.
