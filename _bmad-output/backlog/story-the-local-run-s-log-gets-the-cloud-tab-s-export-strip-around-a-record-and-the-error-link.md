---
id: 79
type: story
title: "The local run's log gets the Cloud tab's export, strip, around-a-record and the error link"
parent: none
covers: []
after: [75, 78]
assignee: ""
refined: false
hitl: false
risk: medium
estimate: ""
---

# The local run's log gets the Cloud tab's export, strip, around-a-record and the error link

## Description

Story 75's local log tab has the Cloud tab's rows, level chips and search, but not its export, its records-per-hour strip, "Show records around this one", or the way an error opens the log at that record. When this is done, a local run's log offers the same four, fitted to a local run: the strip counts per minute rather than per hour, and the error link comes from the run itself, not from a Cloud pipeline's Error state.

## Acceptance Criteria

1. **Export**
   **Given** a local run's log tab with rows shown (a filter or a search may be on)
   **When** the user picks Export
   **Then** the shown rows are saved in the same formats as the Cloud tab's export, masked as the tab shows them
2. **The strip**
   **Given** a local run's log tab
   **When** rows arrive
   **Then** a strip shows the lines per minute of the run, each bar's count and its ERROR and WARN marks, and a click on a bar shows that minute's rows
3. **Around a record**
   **Given** a row in a local run's log tab
   **When** the user picks "Show records around this one"
   **Then** the rows just before and after it in the buffer are shown, with it marked, whatever the filter, as in the Cloud tab
4. **The error link**
   **Given** a local run that writes an ERROR, FATAL or PANIC line
   **When** the user looks at the run
   **Then** the run's status bar menu offers Show pipeline logs at the newest such line (no notification), and it opens the local tab with that row marked
5. **The Cloud tab is unchanged**
   **Given** a Cloud pipeline's log tab
   **When** this work is done
   **Then** its export, strip, around-a-record and error link behave as before

## Boundaries

- Must not change: the local tab's buffer (the last 10,000 lines) and rows; the run terminal and its transcript; the Cloud tab; story 78's unified entry.

## References

- the local tab — _bmad-output/backlog/story-a-local-run-s-log-in-a-pipeline-logs-tab.md, and its plan
- the Cloud features it matches — _bmad-output/initiative-rpcn-vscode-designer/epic-pipeline-logs/epic-pipeline-logs.md (6.4 filter, 6.5 the error entry point, 6.7 the strip, 6.8 export)
- behavior and states — _bmad-output/initiative-rpcn-vscode-designer/ux-rpcn-vscode-designer/EXPERIENCE.md, Pipeline Logs

## Notes

- Decision (the user, 2026-12-18): parity with the Cloud tab, after story 78.
- Assumption: the strip counts per minute (a local run covers minutes to hours, not days); bars are not clickable for history beyond the buffer.
- Decision (the user, 2026-12-21): the error link is the run status bar menu's entry only, at the newest ERROR, FATAL or PANIC line; no notification (a noisy pipeline can log many errors).
