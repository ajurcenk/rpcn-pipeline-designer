---
id: 78
type: story
title: "One Show pipeline logs entry for a local run and a Cloud pipeline"
parent: none
covers: []
after: [75]
assignee: ""
refined: false
hitl: false
risk: medium
estimate: ""
---

# One Show pipeline logs entry for a local run and a Cloud pipeline

## Description

A pipeline's log has two entries today: **Show pipeline logs** opens a Cloud pipeline's log (epic 6), and **Show log** opens a local run's log (story 75). The user has to know which one applies. When this is done, one **Show pipeline logs** entry opens the right log for the active pipeline file, whether it ran locally, is deployed to Redpanda Cloud, or both. The same entry appears in every place a log is opened.

## Acceptance Criteria

1. **One choice opens at once**
   **Given** the active pipeline file has only a local run (running or stopped), or only a Cloud pipeline its `.cloud.json` maps to
   **When** the user runs Show pipeline logs
   **Then** that log opens with no pick: the local run's tab, or the Cloud pipeline's log
2. **Both: a pick**
   **Given** the active file ran locally and is mapped to a Cloud pipeline
   **When** the user runs Show pipeline logs
   **Then** a pick offers "Local run · <file>", "Redpanda Cloud · <pipeline> · <cluster>" and "Another Cloud pipeline…", and the chosen log opens
3. **Neither: the ways to get one**
   **Given** the active file has not run and is not mapped to a Cloud pipeline
   **When** the user runs Show pipeline logs
   **Then** a pick offers "Run <file> and show its log" and "A Cloud pipeline…"; the first runs the file and opens its local log, the second is today's Cloud pick
4. **No pipeline file active**
   **Given** no detected pipeline file is active
   **When** the user runs Show pipeline logs
   **Then** a pick lists the files that ran in this window and the Cloud pipelines, and the chosen log opens
5. **The same entry everywhere**
   **Given** the extension is active
   **When** the user looks for a pipeline's log
   **Then** it is one "Show pipeline logs" in the Command Palette (the separate "Show log" is gone). The run status bar menu's entry opens the local log, a Cloud pipeline's row in the Cloud view opens that pipeline's log as today, and the graph toolbar has an "Open Pipeline Logs" button beside "Open Pipeline Metrics" that acts as the palette entry does for the graph's file
6. **Nothing else changes**
   **Given** the Cloud log tab and the local log tab
   **When** this work is done
   **Then** both behave as before: the Cloud tab's log access, history, export, strip and "Show logs around the error", and the local tab's rows, filters and buffer

## Boundaries

- Must not change: either tab's content or behavior; Set up log access… and Forget log access; Show logs around the error; how a run starts or stops; the Cloud view's own rows and menus apart from the shared entry.

## References

- the local tab — _bmad-output/backlog/story-a-local-run-s-log-in-a-pipeline-logs-tab.md, and its plan
- the Cloud log and its entry points — _bmad-output/initiative-rpcn-vscode-designer/epic-pipeline-logs/epic-pipeline-logs.md (story 6.5, "Open the log from the command, the row menu and an Error")
- behavior and states — _bmad-output/initiative-rpcn-vscode-designer/ux-rpcn-vscode-designer/EXPERIENCE.md, Pipeline Logs

## Notes

- Decision (the user, 2026-12-18): one unified entry for a local run's and a Cloud pipeline's log, built before story 79.
- Assumption: the unified command keeps the id `redpandaConnect.cloud.showLogs` for the Cloud row's menu and keybindings, and `redpandaConnect.showRunLog` stays registered (hidden from the palette) for the run status bar menu and the tests.
- Assumption: a file "ran" means it ran in this window (the local tab's buffer); a mapping is the file's `.cloud.json`, read when the command runs.
