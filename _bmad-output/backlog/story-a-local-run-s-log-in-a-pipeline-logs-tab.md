---
id: 75
type: story
title: "A local run's log in a Pipeline Logs tab"
parent: none
covers: []
after: []
assignee: ""
refined: false
hitl: false
risk: medium
estimate: ""
---

# A local run's log in a Pipeline Logs tab

## Description

A pipeline run locally writes its log only to the run terminal, as raw logfmt or JSON lines, while a Cloud pipeline's log opens in the Pipeline Logs tab (epic 6) with rows, level chips and search. When this is done, a running or stopped local run opens in the same kind of tab. The tab shows the run's log lines as rows (time, level, component path, message) as they are written, with the Cloud tab's level chips and search. It keeps its own buffer of the run's lines from the start of the run, larger than the terminal's 64 KiB transcript, until the next run of the file starts.

## Acceptance Criteria

1. **The run's lines as rows, live**
   **Given** a pipeline file running locally
   **When** the user opens its log
   **Then** the tab shows each log line the run wrote since it started as a row with its time, level, component path and message, newest at the end, and adds each new line as the run writes it
   **And** a line that is neither logfmt nor JSON (a panic's stack, plain output) is shown as a raw row, never dropped
2. **The Cloud tab's level chips and search**
   **Given** the tab with rows of several levels
   **When** the user turns a level chip off or types a search
   **Then** only the rows of the levels on that match the search are shown, with the counts per level, as in the Cloud Pipeline Logs tab
3. **Its own buffer, kept until the next run**
   **Given** a run that has written more than 64 KiB of log
   **When** the user opens or scrolls its log
   **Then** the lines from the start of the run are there, up to the tab's own limit; beyond the limit the oldest rows are dropped and the tab says how many
   **And** when the run stops, the rows stay; when the file is run again, the tab starts over with the new run's lines
4. **A file not run this session**
   **Given** a pipeline file that has not run in this window
   **When** the user opens its log
   **Then** the tab says it has not run and offers Run, and shows no rows
5. **Masked as the terminal is**
   **Given** a run whose lines hold a secret value set for it, or the user's home folder
   **When** they are shown in the tab, searched, or copied
   **Then** the secret is masked everywhere it appears, as the run terminal masks it
6. **The Cloud tab is unchanged**
   **Given** a Cloud pipeline's Pipeline Logs tab
   **When** this work is done
   **Then** its reading, history, export and error states behave as before, and a local and a Cloud tab can be open at the same time

## Boundaries

- Must not change: the run terminal's own output and its 64 KiB transcript (the assistant's `log_errors`, story 8.18, reads it); the Cloud tab's log access, history, export and records-per-hour strip; the run itself (starting, stopping, restarting).

## References

- the Cloud tab it matches — _bmad-output/initiative-rpcn-vscode-designer/epic-pipeline-logs/epic-pipeline-logs.md
- its behavior and states — _bmad-output/initiative-rpcn-vscode-designer/ux-rpcn-vscode-designer/EXPERIENCE.md, Pipeline Logs
- how a run's lines are read (levels, logfmt and JSON) — _bmad-output/initiative-rpcn-vscode-designer/epic-rpcn-ai-assistant/story-live-data-feature-tools-recent-log-errors-plan.md

## Notes

- Decision (the user, 2026-12-17): a standalone backlog story, not a reopening of epic 6.
- Decision (the user, 2026-12-17): the first version is live rows with level chips and search; export, the records-per-hour strip and the Error notification's way into the log are later work.
- Decision (the user, 2026-12-17): the tab keeps its own buffer of the run's lines, from the start of the run, larger than the 64 KiB transcript, until the next run starts.
- Decision (the user, 2026-12-17): the tab keeps the last 10,000 lines of a run; older lines drop out and the tab says how many.
- Decision (the user, 2026-12-17): the log opens from the run status bar menu (beside Show pipeline metrics) and from a Show log command on the active file; one tab per file, titled with the file name.
- Decision (the user, 2026-12-17): the run terminal stays the default view; a run opens its terminal as today, and the Logs tab opens only on demand.
