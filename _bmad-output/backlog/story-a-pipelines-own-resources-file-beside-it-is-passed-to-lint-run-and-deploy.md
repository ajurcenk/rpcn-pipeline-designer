---
id: 71
type: story
title: "A pipeline's own resources file beside it is passed to lint, Run and Deploy"
parent: none
covers: []
after: []
assignee: ""
refined: false
hitl: false
risk: medium
estimate: ""
---

# A pipeline's own resources file beside it is passed to lint, Run and Deploy

## Description

rpcn-author keeps a pipeline's resources (a cache, a rate limit, a processor or an output it names) in `<dir>/<name>.resources.yaml` beside the pipeline (`.resources.yml` for a `.yml` pipeline). The extension passes resource files only from the `redpandaConnect.resourceFiles` setting, so a pipeline such as `flows/redpanda_to_iceberg.yaml`, whose `dedupe` names the cache `dedupe_keys` defined in `flows/redpanda_to_iceberg.resources.yaml`, lints clean (lint does not check that resources exist) but fails when it is run, and is deployed without the cache. When this is done, that file is passed with `--resources` wherever the setting's files are, after them and without duplicates, with no setup.

## Acceptance Criteria

1. **Run and lint pass it**
   **Given** a pipeline `<dir>/<name>.yaml` (or `.yml`) with `<dir>/<name>.resources.yaml` (or `.resources.yml`) beside it, and no `redpandaConnect.resourceFiles`
   **When** the pipeline is saved (lint) or started with Start Pipeline (Run)
   **Then** the binary gets `--resources <that file>`, and Run starts the pipeline with the resources it defines
2. **The setting still applies, without duplicates**
   **Given** the same pipeline with `redpandaConnect.resourceFiles` set (globs included)
   **When** lint or Run starts
   **Then** the setting's files come first, then the pipeline's own file, each once, even when the setting already names it
3. **Deploy and the pre-deploy check include it**
   **Given** the same pipeline
   **When** **Deploy to Redpanda Cloud** checks and sends it
   **Then** the pre-deploy lint passes the file, and the deployed config includes its resources, as for a file from the setting
4. **Only the pipeline's own file**
   **Given** a resources file that is itself open, an untitled pipeline, a pipeline with no such file, or a file named for another pipeline
   **When** lint or Run starts
   **Then** a resources file is never linted or run as a pipeline because of this rule, and no other file is added; with none, the arguments are exactly as today
5. **Tests cover it**
   **Given** the args, lint, Run and cloud suites
   **When** they run
   **Then** they pass, and new tests cover criteria 1 to 4, each failing before this work

## Boundaries

- Must not change: the `redpandaConnect.resourceFiles` setting's meaning, order, globs and errors; the env file; `.blobl` imports and the working-directory rule (bug 67); detection of which files are pipelines.

## References

- parent — none
- architecture — `_bmad-output/initiative-rpcn-vscode-designer/architecture-rpcn-vscode-designer/architecture-rpcn-vscode-designer.md`, AD-9 (lint and run take resource files from the setting only; amended by this story)
- skill rule — `assets/rpcn-skills/skills/rpcn-author/references/pipeline-files.md`, the resources file beside a pipeline
- related — backlog story 42 (the resource files lint and Run pass, and their merge into a deployed config) and ticket 46 (resource globs)

## Notes

- Decision (the user, 2026-12-05): filed as a backlog story and built next, after the user found that Run does not load `flows/redpanda_to_iceberg.resources.yaml`.
- The setting's files are resolved by `resolveResourceFiles` (`src/adapters/redpandaConnect/args.ts`), deduplicated in `src/core/args.ts`, and used by lint, Run, the unset-variable checks and the cloud view (`src/extension.ts` L441, L474; `src/core/cloudResources.ts`).
- Open question: whether a shared `<dir>/resources.yaml` (the skills also mention `../resources.yaml`) is picked up too; the default is the pipeline's own `<name>.resources.yaml` only.
- Open question: whether the editor shows which resources file a pipeline uses (for example in the design-links status bar item); the default is no new UI.
