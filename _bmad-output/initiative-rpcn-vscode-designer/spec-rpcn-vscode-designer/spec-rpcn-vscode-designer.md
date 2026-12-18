---
id: SPEC-rpcn-vscode-designer
companions:
  - ../ux-rpcn-vscode-designer/DESIGN.md
  - ../ux-rpcn-vscode-designer/EXPERIENCE.md
  - ../architecture-rpcn-vscode-designer/architecture-rpcn-vscode-designer.md
  - research-and-cli-reference.md
sources:
  - ../brief-rpcn-vscode-designer/brief-rpcn-vscode-designer.md
  - ../brief-rpcn-vscode-designer/addendum.md
---

> **Canonical contract.** This SPEC and the files in `companions:` are the complete, preservation-validated contract for what to build, test, and validate. Source documents listed in frontmatter are for traceability — consult them only if you need narrative rationale or prose color this contract intentionally omits.

# Redpanda Connect Designer for VS Code (POC)

## Why

Vision plus pain. Developers write Redpanda Connect pipeline YAML by hand, bounce to the docs for component fields, find mistakes only at `lint` or run time, and struggle to see the structure of long configs with brokers, `switch` and `branch`. Bloblang mappings are checked only by `lint` on save or a full run; to see what a mapping does to a message, developers copy it into the docs-site playground, which runs its own Bloblang build, not their binary. No VS Code extension understands the config schema or shows a pipeline visually; the only visual editor (Redpanda Cloud's Visual tab, preview since August 2026) is browser- and Cloud-bound, and Benthos Studio is gone. This open-source POC improves the developer experience of building pipelines locally: a smarter, not just faster, YAML editor driven by the developer's own binary, a read-only graph beside it, and a local run loop. A second release adds checking and testing Bloblang mappings against sample messages on that binary (CAP-15–17). Primary user: Connect developers who build locally and later deploy to Redpanda Cloud BYOC. It is the foundation for later testing, AI assistance, BYOC deploy, metrics and debugging (see `research-and-cli-reference.md`).

## Capabilities

- **CAP-1 — Binary detection & onboarding**
  - **intent:** The extension finds the developer's `rpk connect` or `redpanda-connect` binary on PATH (or, as a fallback, a configured path) and guides them to install or point to one when it is missing, invalid or older than v4.100.0.
  - **success:** Resolution follows AD-9 order; with no valid binary a notification and the graph empty state both offer Install guide / Set path (EXPERIENCE Voice and Tone strings); after Set path, schema, graph and diagnostics appear without reopening the file (EXPERIENCE Flow 2).

- **CAP-2 — Schema-aware YAML editing**
  - **intent:** Developers get completion and hover docs that match the components their own binary can run, in VS Code's native editor; Redpanda Connect validation comes from lint on save (CAP-3).
  - **success:** Schema is generated from the binary and cached per path + version, refreshed on version change or Refresh schema (AD-10); completion offers the keys valid at the cursor and each field's documented option values (as suggestions; any string stays valid), including where Red Hat YAML offers nothing (empty component blocks, empty values and list items inside a component, a new component's required fields; AD-11); hover shows field docs plus an example and the field's options (AD-10); YAML syntax errors appear live while typing, and the binary's schema does not constrain component fields, so Redpanda Connect errors come from lint (AD-12).

- **CAP-3 — Lint diagnostics on save + Quick Fixes**
  - **intent:** Developers see `rpk connect lint` findings inline and can apply fixes for common errors without leaving the editor.
  - **success:** On save, lint findings appear as diagnostics, a lint finding on the same line as a schema diagnostic is not shown twice, and until the next save an edit clears the lint diagnostics on the lines it changes while the others move with their lines (AD-12, AD-17; amended 2026-10-24, ticket 10: before, they all cleared on the first edit after save); a misspelled field offers a Quick Fix to the nearest valid field ("Change to `topic`"), an invalid option value offers the nearest valid options ("Change to `tcp`"), and when two or more findings have a clear fix one action fixes them all as one edit; every fix touches only its token's range (AD-19).

- **CAP-4 — Bloblang highlighting, completion and hover**
  - **intent:** Bloblang in mapping fields (`mapping`, `check`, `mutation`, the `*_mapping` / `*_map` fields, …) and `${! }` interpolations reads as Bloblang inside YAML, and its functions and methods are discoverable.
  - **success:** Those regions are highlighted with Bloblang scopes in YAML files; inside them, completion offers the binary's own Bloblang functions and methods (narrowed by a statically known type) and the field, variable and metadata names already written above the cursor, and hover shows a function's or method's docs; there are no Bloblang diagnostics (lint on save checks mappings) and no Bloblang language server (AD-14).

- **CAP-5 — Snippets**
  - **intent:** Developers can scaffold pipeline sections and common components without recalling exact structure.
  - **success:** A newcomer can insert input/pipeline/output and component snippets from completion and reach a valid skeleton (EXPERIENCE Flow 3 steps 2–5).

- **CAP-6 — File detection & graph auto-open**
  - **intent:** Redpanda Connect configs are recognized without a naming convention, and their graph opens beside them by default.
  - **success:** A file is detected by top-level `input` / `pipeline` / `output` / `buffer` / resource keys, by `filePatterns`, or by running Show graph (AD-18); on first open per session the graph panel opens beside it and focus returns to the YAML; a setting disables auto-open; non-config YAML gets no schema, lint or graph.

- **CAP-7 — Read-only pipeline graph**
  - **intent:** Developers see a pipeline's structure — input → processors → output, nested routing and resources — at a glance.
  - **success:** The graph draws every component; `switch`, `branch`, `workflow`, `try`/`catch` and brokers render as collapsible groups that start expanded; resources render as standalone nodes; structure derives from the binary's schema (AD-20); no node can be dragged or edited; nodes and groups are keyboard- and screen-reader-operable (EXPERIENCE Accessibility Floor); visuals follow DESIGN.md tokens.

- **CAP-8 — Graph ↔ YAML two-way navigation**
  - **intent:** Developers move between a node and its YAML in either direction.
  - **success:** Clicking (or Enter on) a node reveals, centers and selects its YAML range in the driving editor; moving the YAML cursor highlights the innermost node containing it without moving focus; navigation never edits text (AD-8, AD-16).

- **CAP-9 — Live graph with last-valid state**
  - **intent:** The graph tracks the YAML as the developer types and never blanks while the YAML is mid-edit.
  - **success:** The graph re-renders on every keystroke with unchanged nodes keeping position; while YAML is unparseable the last valid graph stays with the banner "YAML has errors — showing last valid graph." and node markers frozen; the banner clears on the next successful parse (AD-6, EXPERIENCE Graph ↔ YAML Sync).

- **CAP-10 — Node error and warning markers**
  - **intent:** Developers see which nodes have problems directly on the graph.
  - **success:** A node whose range holds an error shows error border + icon, a warning shows warning border + distinct icon, error wins, severity rolls up to collapsed group headers, hover shows the message verbatim; warnings come only from Red Hat warning diagnostics and `lint --deprecated`, all other lint findings are errors (AD-17).

- **CAP-11 — Local Run with logs and Stop**
  - **intent:** Developers run the current pipeline with their local binary and stop it from the editor.
  - **success:** Run auto-saves a dirty file then runs it; logs stream in one reused terminal per file named "Redpanda Connect: {filename}"; Stop interrupts that file's process and the exit status shows in the status bar; Run is disabled for untitled files with "Save the file to run it." (AD-13).

- **CAP-12 — Show / Hide graph with persisted hide**
  - **intent:** Developers control whether a file's graph is shown, and an explicit choice to hide it sticks.
  - **success:** An editor-title toggle and Command Palette commands Show graph / Hide graph work for detected files with no default keybinding; an explicit Hide persists per file across window reloads and suppresses auto-open until Show graph; closing the YAML tab closes its graph (AD-1).

- **CAP-13 — Packaging and distribution**
  - **intent:** Developers can install a packaged build of the extension in VS Code.
  - **success:** CI on every push builds one `.vsix` (`ajurcenk.rpcn-pipeline-designer`, Apache-2.0) that installs in VS Code and pulls in `redhat.vscode-yaml` as a dependency (architecture Operational envelope).

- **CAP-14 — Reference corpus and parity verification**
  - **intent:** Graph accuracy and diagnostics parity are measured, not asserted, against real configs.
  - **success:** A corpus of real configs (Apache-2.0 configs from the public `redpanda-data/connect` repository, with source and license recorded per file) exists early; automated tests against the minimum supported binary (v4.100.0) and a pinned current one (v4.112.0) in CI check every corpus config for graph accuracy and for editor diagnostics matching `rpk connect lint` output.

- **CAP-15 — Live Bloblang syntax diagnostics** *(second release)*
  - **intent:** Developers see Bloblang syntax errors in `mapping` and `mutation` processors, and in `generate` inputs' `mapping`, while they type, as their binary reports them.
  - **success:** The `mapping` / `mutation` field of every `mapping` and `mutation` processor, nested ones included, and the `mapping` of a `generate` input (`input.generate`, or a `broker`'s `inputs[i].generate`), is parsed by the developer's binary as the YAML changes; each parse error appears as an editor diagnostic at the matching YAML line and column with the binary's message; the diagnostic clears once the mapping parses; other Bloblang fields get none.

- **CAP-16 — Bloblang test panel** *(second release)*
  - **intent:** Developers run one `mapping` or `mutation` against a sample message beside the editor and see what it produces or why it fails; and run a `generate` input's `mapping` to see the message it generates.
  - **success:** Opened from the processor (CodeLens, graph node), the panel shows the sample's input content and metadata, the output content and metadata with added or changed fields marked, and on failure the binary's parse error or mapping error with the mapping line translated to the file line and a Go to line action; a deleted message is reported as deleted, and with no binary the panel offers Install guide / Set path / Retry; output follows edits to the mapping or the input. States and layout per `../brief-rpcn-vscode-designer/bloblang-test-panel-prototype.html`. A `generate` input's `mapping` (`input.generate`, or a `broker`'s `inputs[i].generate`; ticket 16) gets the same CodeLens and an output-only panel: no input pane and no samples; each run shows one generated message (content and metadata; `count` and `interval` are ignored, a re-run gives a fresh message) or the binary's error as for processors, and it re-runs when the mapping changes.

- **CAP-17 — Saved sample inputs** *(second release)*
  - **intent:** A mapping's sample messages persist with the pipeline, so tests can be repeated and reviewed.
  - **success:** Each mapping has named samples (content and metadata) stored as a workspace file next to the config, which can be committed and reopens with the panel; adding, editing and switching samples works from the panel, and switching re-runs the mapping.
  - Note (2026-10-17, epic E4 R14): a sample can also be seeded from the previous step, by running the previous `mapping` / `mutation` processor on its own selected sample with the binary. The panel's runs still apply only the processor under test.

## Constraints

- The user's local binary is required: schema, lint, graph structure and Run all come from it; no bundled schema and no built-in structural table (AD-9, AD-20).
- `redhat.vscode-yaml` is a hard dependency; no YAML language server of our own (AD-11).
- The graph is read-only; the extension never rewrites the file except developer-chosen, minimal-range Quick Fixes, and never re-serializes it, so comments, `${ENV}` and formatting survive (AD-19).
- VS Code's native text editor owns all text; the graph is a panel beside it; no Monaco or editor inside the webview (AD-1).
- Visuals inherit the active VS Code theme only (light, dark, high-contrast); no brand accent, per-type colors or Redpanda branding (DESIGN.md).
- `engines.vscode ^1.100.0`, stable APIs only.
- Open source under Apache-2.0, published as `ajurcenk.rpcn-pipeline-designer` with display name "Pipeline Designer for Redpanda Connect"; name and publisher must not imply official Redpanda branding.
- Minimum supported Redpanda Connect version is v4.100.0.
- Bloblang checks and test runs execute only on the developer's binary; no bundled Bloblang engine (the docs playground's Wasm build is not used).
- A test runs the mapping alone on the sample: the sample is the message as it reaches that processor; earlier processors are not applied.
- CAP-15–17 cover `mapping` and `mutation` processors only; CAP-15 and CAP-16 also cover `generate` inputs' `mapping` (tickets 22 and 16), which have no saved samples (CAP-17).
- Delivered as a CI-built `.vsix` installed by hand; nothing is published to a registry in the POC.
- Scope unit is single-file configs plus resource files.
- POC stakes: sized for typical configs, SemVer 0.x.

## Non-goals

- ~~BYOC or Cloud deployment.~~ In scope since 2026-11-11 (user, epic 5 retrospective AI-2): deploying to Redpanda Cloud BYOC and Dedicated clusters (epic 5) and reading a deployed pipeline's logs (epic 6). No capability covers them yet; their epics hold their requirements.
- Any editing from the graph: add, remove, reorder, configure, schema-generated property forms; visual editing of nested structures.
- Streams mode (multiple pipelines).
- Bundled schema for use without a binary.
- Writing or running `rpk connect test` unit tests, debugging and profiling (including groundwork such as per-processor run output), data-flow visualization, log-error node highlighting.
- ~~AI assistance.~~ In scope since 2026-11-23 (user, epic 8): the RPCN AI Assistant in its own view, designing, building, testing, describing, explaining and changing pipelines with the rpcn skills on the user's own model endpoint (epic 8, done 2026-12-17). No capability covers it yet; the epic holds its requirements (E8 R1–R11), and architecture AD-26 its host and boundaries.
- ~~Metrics.~~ In scope since 2026-11-18 (user, epic 7): a local run's and a Cloud pipeline's metrics in the Pipeline Metrics tab and on the graph (epic 7, done 2026-11-21). No capability covers them yet; the epic holds their requirements (E7 R1–R9), and architecture AD-25 their reading rules.
- Large configs (thousands of lines).
- Lint while typing.
- A Bloblang language server, and Bloblang diagnostics outside CAP-15 (completion and hover are in CAP-4).
- Bloblang checks or tests for anything but `mapping` / `mutation` processors and (live syntax errors and the output-only test panel) `generate` inputs' `mapping`: `check`, `request_map` / `result_map`, other `*_map` / `*_mapping` fields, `${! }` interpolations, `.blobl` files.
- Capturing test messages from a run, or running a mapping after the pipeline's earlier processors.
- A bundled Bloblang engine for use without a binary.
- A default keybinding for Show / Hide graph.
- Publishing to the VS Code Marketplace or Open VSX (publisher accounts, tokens, release workflow) — parked for the POC.
- Restoring the graph panel after a window reload.
- Telemetry and i18n.

## Success signal

- For 100% of the reference corpus, the graph shows every component, every route (`switch` cases, brokers) and every nested group correctly, and clicking any node lands on the right YAML.
- For every corpus config, errors shown in the editor match `rpk connect lint` output.
- A newcomer with the binary installed goes from an empty file to a running pipeline in under 10 minutes (EXPERIENCE Flow 3).
- Second release: for every `mapping` and `mutation` in the corpus with a sample input, the test panel's output, error or deletion equals the binary's own run of that mapping on that input (AD-21's one-message pipeline), and every Bloblang parse error the editor underlines is one the binary's `blobl` reports for that mapping.

## Assumptions

- Newcomers and reviewers/maintainers are secondary users.
- Lint always passes `--skip-env-var-check`; env vars resolve only at run.
- Resource references from processors are not drawn as edges.
- Graph keyboard model follows EXPERIENCE Interaction Primitives.
- SemVer 0.x in `package.json`; `redpandaConnect.*` IDs are provisional until a name is chosen.
- Extension name `rpcn-pipeline-designer` (ID `ajurcenk.rpcn-pipeline-designer`) is provisional; display name is decided.

## Open Questions

- ~~**Sample storage and linking (CAP-17).** The folder and file format for samples, and how a sample stays attached to its mapping: by the processor's `label`, by its position, or by offering to add a label.~~ Answered 2026-10-15 (ticket 4.9, AD-22): one `<config>.samples.json` beside the config, linked by `label`, with the processor's path as the fallback; the offer to add a label is ticket 4.16.

First-draft questions, answered by the 1.1 spike (`epic-foundation/spike-1-1-findings/findings.md`):

- ~~Does the standalone `redpanda-connect` binary match `rpk connect` subcommands and flags?~~ Yes, for everything the extension uses (Q1).
- ~~Do the real `lint` stderr format and `list --format jsonschema` output match the recorded facts?~~ Recorded in Q2 and Q4. Two facts differ: lint always reports column 1, and the jsonschema carries no docs (they are merged from `list --format json-full`).
