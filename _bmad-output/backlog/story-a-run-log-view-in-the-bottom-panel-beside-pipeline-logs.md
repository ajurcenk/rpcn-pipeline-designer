---
id: 80
type: story
title: "A Run Log view in the bottom panel, beside Pipeline Logs"
parent: none
covers: []
after: [79]
assignee: ""
refined: false
hitl: false
risk: medium
estimate: ""
---

# A Run Log view in the bottom panel, beside Pipeline Logs

## Description

A local run's log opens only as an editor tab (story 75), while a Cloud pipeline's log opens in the bottom panel's Pipeline Logs view. When this is done, the bottom panel also has a **Run Log** view next to Pipeline Logs and Pipeline Metrics. It shows the log of the active pipeline file's local run, the same rows, chips, search, strip, around and export as the editor tab, and follows the active file. The editor tabs stay, for keeping several runs' logs open at once.

## Acceptance Criteria

1. **The view follows the active file**
   **Given** the Run Log view is open in the bottom panel
   **When** the user makes a pipeline file active
   **Then** the view shows that file's local run log (its rows, chips, search, strip, around and export, as the editor tab); a file that has not run shows the not-run state with Run; a file that is not a pipeline leaves the view on the last pipeline file shown, saying so
2. **The same log as the tab**
   **Given** a file's log in both the Run Log view and its editor tab
   **When** lines arrive, a filter is set in one, or the run ends
   **Then** both show the run's lines as they come; each keeps its own filter, search and narrowed view
3. **Where it opens**
   **Given** a running or stopped file
   **When** the user picks Show pipeline logs in the run status bar menu
   **Then** the local log opens in the Run Log view (always, no remembered choice), and the view has an **Open in editor** button that opens the same log as an editor tab; the palette's and the graph's Show pipeline logs (story 78) do the same for a local run
4. **Cloud and metrics unchanged**
   **Given** the Pipeline Logs and Pipeline Metrics views
   **When** this work is done
   **Then** they behave as before, and the Run Log view and the Pipeline Logs view can be open at the same time

## Boundaries

- Must not change: the editor tab and its behavior (story 75, 79); the local buffer; the Cloud Pipeline Logs view; the terminal and its transcript.

## References

- the local log — _bmad-output/backlog/story-a-local-run-s-log-in-a-pipeline-logs-tab.md and story 79's file, and their plans
- the unified entry — _bmad-output/backlog/story-one-show-pipeline-logs-entry-for-a-local-run-and-a-cloud-pipeline.md
- the bottom-panel precedent — the Pipeline Metrics view (epic 7), which follows the active file
- behavior and states — _bmad-output/initiative-rpcn-vscode-designer/ux-rpcn-vscode-designer/EXPERIENCE.md, Pipeline Logs

## Notes

- Decision (the user, 2026-12-22): a bottom-panel view for the local run's log, as a backlog story after 79; the editor tabs stay.
- Assumption: the view is named "Run Log" and sits in the same panel container as Pipeline Logs and Pipeline Metrics.
- Decision (the user, 2026-12-22, the orchestrator's recommendation): Show pipeline logs always opens a local log in the Run Log view, which has an Open in editor button for the editor tab; no remembered choice. Built after story 82, before story 83.
