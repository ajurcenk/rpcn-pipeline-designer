# Deferred work

- source_plan: `_bmad-output/initiative-rpcn-vscode-designer/epic-pipeline-graph/story-graph-interaction-fixes-across-tickets-plan.md`
  summary: renamedDriving entries leak when a rename is announced (onWillRenameFiles) but never reported (onDidRenameFiles).
  evidence: 3.15 triage row 13; the same family as backlog 14 (pendingRenames). A stale entry can later make an editor in that column the driving one.
  resolution: fixed by 4.13 (2026-10-17): an unreported rename expires after 30 s, and its unreported `renamedDriving` entries are dropped with it.
- source_plan: `_bmad-output/initiative-rpcn-vscode-designer/epic-pipeline-graph/story-graph-interaction-fixes-across-tickets-plan.md`
  summary: Rename collisions keep the overwritten file's panel and dispose the moved one; two renames landing on one key depend on Map iteration order.
  evidence: 3.15 triage row 15; behaviour from 3.10's renamed(); group with E3 retro F9 / AI-2.
  resolution: moved to backlog bug 17 "A rename that overwrites a file keeps the wrong panel" (4.13, user decision 2026-10-17).
- source_plan: `_bmad-output/initiative-rpcn-vscode-designer/epic-pipeline-graph/story-graph-interaction-fixes-across-tickets-plan.md`
  summary: The 3.7 test "CURSOR / CURSOR_SAME / CURSOR_OUTSIDE / FOCUS" failed once in CI on VS Code 1.100.0 ("the YAML editor is active after moves within the node") at f3242f4, and passed on the rerun.
  evidence: CI run for f3242f4, attempt 1 failed and attempt 2 passed. It passed in all 7 earlier CI runs and in every local run. The likely cause is that focus and `activeTextEditor` are unreliable on 1.100 (spike 3.14). If it recurs, make the assertion wait for the focus state, and open a ticket.
  resolution: fixed by bug 15 (2026-10-12). It recurred (4 of 9 CI runs); the cause was the lock sequence giving up after its 1 s wait while the delayed reveal still took focus. The sequence now finishes late; the test's assertions are unchanged. What remains on the 1.100 floor (next entry) is won't-fix (4.13).

- source_plan: `_bmad-output/backlog/bug-yaml-editor-loses-focus-during-cursor-moves-on-vs-code-1-100-plan.md`
  summary: After bug 15's fix the 3.7 CURSOR focus test still fails in CI on VS Code 1.100.0 about 1 run in 3 (run on 376c2cc, attempt 2); 1.141.0 passed 3/3. Bug 15 reduced the 1.100 failure, it did not remove it.
  evidence: User decision (2026-10-13): focus only on VS Code 1.141.0 now; the 1.100.0 flake is not worked on and CI stays as it is (a red 1.100 run is rerun by hand).
  resolution: won't-fix (4.13, user decision 2026-10-17): the 1.100 floor is out of scope and non-blocking in CI.

- source_plan: `_bmad-output/initiative-rpcn-vscode-designer/epic-bloblang-check-and-test/story-errors-and-states-in-the-test-panel-plan.md`
  summary: The test panel's no-binary state (E4 R7): toolbar and columns hidden, "No Redpanda Connect binary" with Install guide, Set path and Retry (posting `installGuideRequested` / `setPathRequested` / `retryRequested` to `BinaryActions` in `notify.ts`, as the graph does), the host sending `binary {status}` on every binary change, and the panel running its input once when the binary becomes `ok`, without reopening.
  evidence: Split from 4.8 at planning (user, 2026-10-14) to keep the plan near the size guideline; it ships independently of the error cards. It goes right after 4.8 and before 4.9. Until then, a missing binary shows 4.8's `error` card ("No Redpanda Connect binary.").
  resolution: ticket 4.15 "No-binary state in the test panel" (user, 2026-10-14), after 4.8 and before 4.9.

- source_plan: `_bmad-output/initiative-rpcn-vscode-designer/epic-bloblang-check-and-test/story-saved-samples-plan.md`
  summary: The "add a label" offer for a mapping with no `label` (writing the label into the YAML and re-linking its samples) and the sample count in the "▷ Test mapping" CodeLens (E4 R9).
  evidence: Split from 4.9 at planning (user, 2026-10-15) to keep the plan near the size guideline; both build on 4.9's samples file and ship on their own.
  resolution: ticket 4.16 "Sample label offer and CodeLens count" (user, 2026-10-15), after 4.9 and before 4.10.

- source_plan: `_bmad-output/initiative-rpcn-vscode-designer/epic-bloblang-check-and-test/story-test-panel-follows-its-processor-plan.md`
  summary: The test panel closing with its file's last tab, following a file rename (with the samples file), and opening in a settled editor group beside the YAML and the graph's locked group (E4 R8).
  evidence: Split from 4.10 at planning (user, 2026-10-15) to keep the plan near the size guideline; it reuses the graph's tab, rename and group helpers and ships on its own.
  resolution: ticket 4.17 "Test panel tabs, rename and placement" (user, 2026-10-15), after 4.10 and before 4.11.

- source_plan: `_bmad-output/initiative-rpcn-vscode-designer/epic-bloblang-check-and-test/story-test-panel-tabs-rename-and-placement-plan.md`
  summary: `pendingRenames` in the graph and Bloblang panel registries is cleared only by a matching `onDidRenameFiles`. A rename that fails after `onWillRenameFiles` leaves the entry for the session, and that file's panels then never close with their last tab (and the Bloblang 4.10 close reset is skipped).
  evidence: Review of 4.17 (finding 5). The pattern is pre-existing in `src/adapters/graphPanel/panels.ts` and was copied into `src/adapters/bloblangPanel/panels.ts`. A fix such as dropping entries after a timeout, or on the next rename event, belongs to both registries (refactor sweep 4.13).
  resolution: fixed by 4.13 (2026-10-17): one `PendingRenames` helper in `graphPanel/tabs.ts` for both registries drops an entry when its rename is reported or 30 s after its announcement; backlog story 14 is done with it.

- source_plan: `_bmad-output/initiative-rpcn-vscode-designer/epic-bloblang-check-and-test/story-bloblang-parity-in-the-corpus-harness-plan.md`
  summary: The graph panel reopens its document with `openTextDocument` on every webview `ready` (it sends `ready` again on each reload, since `retainContextWhenHidden` is false), which keeps a closed document open for minutes. This made suite 90's CLOSE_UNSAVED + WITH_GRAPH flaky in CI.
  evidence: Found after the 4.12 commit (CI 2a73cfa failed it on both labels; run 38851777631 on the 4.11 plan commit failed it on the floor before 4.12). Reproduced locally by sending one extra `ready` 50 ms after the close. 4.12 fixed only the test (wait for the graph's `ready` to settle). A product fix, not reopening a closed document on `ready`, changes graph behaviour; candidate for the refactor sweep (4.13).
  resolution: fixed by 4.13 (2026-10-17): on `ready` the graph uses its document only when it is already open, else its last model and status; suite 90's settle workaround is removed.

- source_plan: `_bmad-output/backlog/bug-a-rename-that-overwrites-a-file-keeps-the-wrong-panel-plan.md`
  summary: After an overwrite rename, the moved test panels read the overwritten config's samples file, and the moved config's own samples file is left under its old name.
  evidence: `moveSamples` returns `exists` when the target's samples file is there, so both are left and the user is told; before ticket 17 the moved panel closed, which hid this. Changing how samples files move was out of the ticket's scope.
  resolution: ticketed as backlog 24 (2026-10-27): `_bmad-output/backlog/bug-moved-test-panels-read-the-overwritten-configs-samples.md`.

- source_plan: `_bmad-output/backlog/bug-a-rename-that-overwrites-a-file-keeps-the-wrong-panel-plan.md`
  summary: The test registry's dirty tracking misses an edit's dirty state; only a panel opened on an already dirty document records it.
  evidence: Found while writing OVERWRITTEN_DIRTY (ticket 17 review): VS Code sets `isDirty` only after the content-change event, and the handler ignores the later change event that has no content changes.
  resolution: ticketed as backlog 25 (2026-10-27): `_bmad-output/backlog/bug-test-panels-miss-unsaved-changes-made-after-the-panel-opened.md`.

- source_plan: `_bmad-output/backlog/bug-a-rename-that-overwrites-a-file-keeps-the-wrong-panel-plan.md`
  summary: A hidden file renamed (with overwrite) onto a file whose graph is open marks the new name hidden while that graph stays open, showing the moved content.
  evidence: Ticket 17 resumed review R4. `GraphPanels.renamed` picks winners among open graphs only, so `follows(this.hidden, …)` moves the hidden flag with no winner check; the same before ticket 17.
  resolution: ticketed as backlog 26 (2026-10-27): `_bmad-output/backlog/bug-a-hidden-file-renamed-over-an-open-graph-marks-the-name-hidden.md`.

- source_plan: `_bmad-output/backlog/bug-typing-rpcn-in-a-blank-file-offers-no-starter-snippet-plan.md`
  summary: In a detected config (also a blank one matched by `redpandaConnect.filePatterns`), accepting a section snippet after typing `rpcn-…` leaves `rpcn-` in front, since VS Code's YAML word stops at `-`; the README tells users to type `rpcn-` for the sections.
  evidence: Ticket 11 review finding 1. `SnippetCompletionProvider` sets `item.range` only for undetected blank files; the YAML language configuration has no `wordPattern`. Ticket 11's boundary kept detected files unchanged.
  resolution: not a bug (checked 2026-10-27 in the 1.143.1 test host with YAML by Red Hat): in a detected config the sections are offered for `r`, `rpcn`, `rpcn-`, `rpcn-in` (with or without a trailing newline), VS Code's range covers the whole typed word including `-`, and a real accept after typing `rpcn-ou` leaves exactly `output:` / `stdout: {}`, no `rpcn-`. The assumed word pattern does not apply (Red Hat's language configuration covers `-`).

- source_plan: `_bmad-output/backlog/story-quick-fix-inside-name-keyed-maps-plan.md`
  summary: Suite 50's Quick Fix tests (QUICK_FIX, OPTION_FIX, FIX_ALL, ticket 7's) sometimes get no action from the provider: `executeCodeActionProvider` lists only Copilot's "Fix" / "Explain".
  evidence: Seen on the baseline (c063d6c, 1 of 6 runs) and with ticket 7 (2 of 6, all Quick Fix tests of the run). Building a longer failure message (schema state, diagnostics) before the assertion made 8 of 8 runs pass, so it looks like the request racing the diagnostics reaching the provider's context. Related to bug 21 (CI timing flakes).
  resolution: ticketed as backlog 27 (2026-10-27): `_bmad-output/backlog/bug-flaky-focus-and-timing-dependent-integration-tests.md`.

- source_plan: `_bmad-output/backlog/story-multi-root-workspace-folder-choice-plan.md`
  summary: No automated test covers a real multi-root workspace: per-folder `resourceFiles` / `envFile` (ticket 4) are tested through an injected folder and the pure `definingFolder`, not through `getConfiguration(…, resource)` and `inspect`.
  evidence: Ticket 4 review finding 2. The test host opens no workspace folder (some suites rely on that); a multi-root case needs a separate `vscode-test` run with its own `.code-workspace` and folder settings.
  resolution: ticketed as backlog 28 (2026-10-27): `_bmad-output/backlog/story-automated-test-run-in-a-multi-root-workspace.md`.

- source_plan: `_bmad-output/backlog/bug-graph-webview-ready-timing-flakes-in-ci-plan.md`
  summary: CI flake in the graph keyboard suite (3.11): `ESC (ticket 11): focusEditorRequested focuses the driving editor with its cursor unchanged; with no editor nothing happens` failed with "focus stays where it was" in the stable run (933 passing, 1 failing); the same job's non-blocking 1.100.0 floor run failed `RETAKE_STEAL (bug 19)`.
  evidence: CI run 40398418336 on d89e711 (story 6, which changed only scripts/spike/*.sh). The next two runs on the same CI setup passed (eb4ddbc, f994870). Same family as bugs 19 and 21: focus-dependent tests under xvfb on the 2-CPU runner; not reproduced locally.
  resolution: ticketed as backlog 27 (2026-10-27): `_bmad-output/backlog/bug-flaky-focus-and-timing-dependent-integration-tests.md`.

- source_plan: `_bmad-output/backlog/bug-flaky-focus-and-timing-dependent-integration-tests-plan.md`
  summary: On the 1.100.0 floor, RETAKE_STEAL sometimes ends with the graph's webview group focused after the focus return to the YAML.
  evidence: CI run 40558514970 attempt 1 (floor, non-blocking): "focus stays in the YAML, in its group: editor none, group 2 (tab Graph: retake-steal.yaml [webview]), visible [retake-steal.yaml@1]"; attempt 2 and the stable runs passed. Only seen on 1.100.0.

- source_plan: `_bmad-output/backlog/story-secret-environment-variables-kept-in-the-secret-storage-plan.md`
  summary: The schema cache in the extension's global storage (`schema-<key>.json`, about 2 MB each) is never pruned, and live-parse temporary files (`bloblang-parse-*.blobl`) can be left behind.
  evidence: found while building ticket 30 (2026-10-28): the test profile's storage held 7001 schema files (14 GB; the tests make a new fake binary per run) and 465 parse files dated from 2026-10-13. For a user, one stale file per binary they have used; nothing removes them.
  resolution: not a user bug (checked 2026-10-28): `SchemaStore` (`src/adapters/redpandaConnect/schema.ts`, since 2026-10-06) touches each schema file on use and, after each successful write, deletes `schema-<16 hex>.json` files unused for more than 30 days; `parseMapping` removes its temporary file on every path, so a parse file is left only when the extension host is killed mid-parse (as test runs can be). The growth is the test profile's: each run makes new fake binaries, so a day of runs writes many schemas, all younger than 30 days. The test profile was cleaned by hand again (166 schemas, 6 parse files, 331 MB).

- source_plan: `_bmad-output/backlog/story-secret-environment-variables-kept-in-the-secret-storage-plan.md`
  summary: Ticket 30's env-file clash warning scans `^NAME=` only, so a line with spaces around `=` (`API_TOKEN = x`), which the binary applies, gets no "the env file wins" warning.
  evidence: re-probed 2026-10-28 on 4.100.0 and 4.112.0: `A = 1` sets A. The secret is still passed and the binary's precedence still applies; only the warning is missed. Ticket 31's `src/core/envFileRead.ts` reads the binary's rules and could be reused.
  resolution: fixed in ticket 31 (review row 7): `envFileNames` reads with `envFileRead`.

- source_plan: `_bmad-output/backlog/story-an-environment-view-shows-each-configs-variables-plan.md`
  summary: Ticket 30's "Set secret variable" declares the name at folder level whenever a `.code-workspace` file is open (`workspaceFile !== undefined`), so a single folder opened through a workspace file gets folder settings, unlike ticket 31's rule (by the number of folders) and the README.
  evidence: found in ticket 31's review (row 6); ticket 31 changed its own level choice only.
  resolution: ticketed as backlog 33 (2026-10-28): `_bmad-output/backlog/bug-set-secret-variable-declares-the-name-in-the-folder-settings-of-a-one-folder-workspace.md`.


- source_plan: `_bmad-output/backlog/bug-set-secret-variable-declares-the-name-in-the-folder-settings-of-a-one-folder-workspace-plan.md`
  summary: Ticket 32's suite 90 tests OTHER_NAME ("the secret is set": OTHER_32's value undefined) and CANCEL (nothing offered, `picked` empty) failed together once in a local stable run, then passed on the next run.
  evidence: `.vscode-test/bug33-stable-run1.log` (2026-10-28, 1038 passing, 2 failing); the next stable run on the same machine had 1040 passing. Bug 33's change does not touch a no-folder config's path. Not reproduced; possibly the secret reload after the previous test's teardown (WRITE_SETTLE_MS) racing the next set.
  resolution: ticketed as backlog 35 (2026-10-28), after a third failure in CI (run 40794701387): `_bmad-output/backlog/bug-the-test-panels-set-name-tests-sometimes-get-their-request-ignored.md`.

- source_plan: `_bmad-output/backlog/bug-the-test-panels-set-name-tests-sometimes-get-their-request-ignored-plan.md`
  summary: A Set NAME… click can be ignored when a hidden test panel's webview is recreated while a run the old webview sent is still in flight, and its result reaches the new webview before the host handles the new `ready` (which clears the offered names).
  evidence: bug 35's review (finding 2): `retainContextWhenHidden: false` recreates the webview on reveal; the host does not tie a result to the webview that sent its run; `ready` sets `offered = []` (`panels.ts`). Needs a hide and reveal within one run; a click then only logs "setVariableRequested ignored", and Run offers the name again. Not reproduced.
  resolution: ticketed as backlog 36 (2026-10-29): `_bmad-output/backlog/bug-set-name-is-ignored-after-the-test-panel-reloads-during-a-run.md`.

- source_plan: `_bmad-output/backlog/bug-the-graph-navigation-tests-are-flaky-on-ci-plan.md`
  summary: Suite 84's `LATE_USER_EDITOR` ("another text editor made active past the wait: the late sequence moves no focus to the YAML") fails about 1 in 4 to 5 runs when both CPUs are kept busy locally ("the YAML group is not locked: 2 !== 1").
  evidence: bug 37's loaded runs (2026-10-29, `taskset -c 0,1` with two busy loops): 3 failures in 13 runs of every graph suite, logs in `.vscode-test/bug37/fix-*.log` on that machine. It uses neither `withGraph` nor bug 37's wait; it has not failed on CI. Not checked on the commit before bug 37 (the user chose to commit first); the same lock-sequence family as bug 19 and the floor's RETAKE_STEAL.
- source_plan: `_bmad-output/initiative-rpcn-vscode-designer/epic-deploy-to-redpanda-cloud/story-translate-the-config-for-the-cloud-plan.md`
  summary: Deploy includes the `redpandaConnect.resourceFiles` resources in the config sent to the Cloud, or refuses with the reason (epic 5 R7, ticket 5.6's second part).
  evidence: The user split ticket 5.6 on 2026-11-03 ("Split: variables first"); 5.6 now translates variables only, so a config that relies on resource files deploys without them.
  resolution: moved to backlog story 42 "Deploy includes the resource files or refuses with the reason" (5.9, user decision 2026-11-09): `_bmad-output/backlog/story-deploy-includes-the-resource-files-or-refuses-with-the-reason.md`.
- source_plan: `_bmad-output/initiative-rpcn-vscode-designer/epic-deploy-to-redpanda-cloud/story-translate-the-config-for-the-cloud-plan.md`
  summary: Deploy reports a config's local-only parts (stdin, stdout, local files and programs, `http_server`) as warnings in the Problems panel (epic 5 R7, ticket 5.6's third part).
  evidence: The user split ticket 5.6 on 2026-11-03 ("Split: variables first"); until this is built, such a config deploys with no warning.
  resolution: moved to backlog story 43 "Deploy warns about a config's local-only parts" (5.9, user decision 2026-11-09): `_bmad-output/backlog/story-deploy-warns-about-a-configs-local-only-parts.md`.
- source_plan: `_bmad-output/initiative-rpcn-vscode-designer/epic-deploy-to-redpanda-cloud/story-translate-the-config-for-the-cloud-plan.md`
  summary: Undo steps in the full stable run fail intermittently: Lint on save FIX_ALL ("one undo step reverts all three") and the Bloblang test panel's DELETED + UNDO, UNDO_RELINK (each with and without WITH_GRAPH) and DIRTY_RECORD.
  evidence: 2026-11-03, VS Code 1.144.1: 6 failures in one full run and 7 (undo / `applyEdit`) in another, on ticket 5.6's code; the next full run passed (1189), and the Bloblang panel suite alone passed twice. The suites run before 96-cloud, and 5.6 touches none of their code. Not reproduced on the commit before 5.6 (not tried); a full run's earlier suites, or machine load, are the likely cause.
  resolution: moved to backlog bug 41 "CI timing flakes in the integration suites (epic 6 findings)" (5.9, user decision 2026-11-09): `_bmad-output/backlog/bug-ci-timing-flakes-in-the-integration-suites-epic-6-findings.md`.
- source_plan: `_bmad-output/initiative-rpcn-vscode-designer/epic-deploy-to-redpanda-cloud/story-check-the-config-against-the-cluster-before-deploying-plan.md`
  summary: The graph-markers test "HELD (story 13): a Red Hat marker stays on its node when a node is inserted above it before Red Hat republishes" fails intermittently.
  evidence: It failed in the 5.5 implementer's full run (passed when its suite was rerun alone) and on CI run 42058471336 for 0357b6d (VS Code 1.145.0, 1230 passing, 1 failing); the re-run of that job passed. Neither change touches the graph markers code.
  resolution: moved to backlog bug 41 "CI timing flakes in the integration suites (epic 6 findings)" (6.9, user decision 2026-11-09): `_bmad-output/backlog/bug-ci-timing-flakes-in-the-integration-suites-epic-6-findings.md`.
- source_plan: `_bmad-output/initiative-rpcn-vscode-designer/epic-pipeline-logs/story-open-the-log-from-the-command-the-row-menu-and-an-error-plan.md`
  summary: Merge `cloudView.ts`'s two palette target paths, `logsTarget()` (6.5) and `actionTarget()` (5.4): the connect check, the active config's `.cloud.json` (mapping, gone, invalid), loading every cluster's pipelines and the pick.
  evidence: 6.5's review found them duplicated and already different (logsTarget falls through to the pick after "gone" and sorts; actionTarget stops and does not sort); for epic 6's refactor sweep (6.9).
  resolution: fixed by 6.9 (refactor sweep, 2026-11-09): `actionTarget()` and `logsTarget()` share `connectedFirst()`, `activeConfig()` and `paletteTarget()`, each caller passing its differences (`PaletteTargetHow`: falling through to the pick after a gone or unreadable mapping, the sorted pick, the descriptions, the texts).
- source_plan: `_bmad-output/initiative-rpcn-vscode-designer/epic-pipeline-logs/story-open-the-log-from-the-command-the-row-menu-and-an-error-plan.md`
  summary: The Environment view test "ticket 39 VALUE_DEFAULT … its record goes too" fails intermittently in a full run.
  evidence: It failed in 6.3's floor run and 6.5's stable run (VS Code 1.145.0, 1319 passing, 1 failing); the suite alone passed 34/34 both times; neither story touches the Environment view.
  resolution: moved to backlog bug 41 "CI timing flakes in the integration suites (epic 6 findings)" (6.9, user decision 2026-11-09): `_bmad-output/backlog/bug-ci-timing-flakes-in-the-integration-suites-epic-6-findings.md`.
- source_plan: `_bmad-output/initiative-rpcn-vscode-designer/epic-pipeline-logs/story-the-log-panel-s-empty-and-error-states-plan.md`
  summary: A full stable run can stall indefinitely in "Live Bloblang diagnostics (integration, 4.5)".
  evidence: 2026-11-06, VS Code 1.145.2 (newly downloaded): 6.6's implementer's stable run ran 44 minutes stuck in that suite, before the logs suite started; it was stopped by PID and left a `binaryPath` in the test settings; the rerun of the same tree passed in 9 minutes. 6.6 does not touch the Bloblang diagnostics. Cap full runs with `timeout` until it is understood.
  resolution: moved to backlog bug 41 "CI timing flakes in the integration suites (epic 6 findings)" (6.9, user decision 2026-11-09): `_bmad-output/backlog/bug-ci-timing-flakes-in-the-integration-suites-epic-6-findings.md`.
- source_plan: `_bmad-output/initiative-rpcn-vscode-designer/epic-pipeline-logs/story-export-the-shown-records-plan.md`
  summary: The Bloblang test panel test "RENAME (4.17): the same panel under the new name, its snapshot names the new files, the samples file moved and still shown" fails intermittently with "the old samples file is gone".
  evidence: CI run 42334757404 (6.8's push, stable, 1356 passing, 2 failing with the known HELD graph-markers flake); the rerun of the failed job passed; the same tree passed locally (stable 1358); 6.8 does not touch the test panel or samples files.
  resolution: moved to backlog bug 41 "CI timing flakes in the integration suites (epic 6 findings)" (6.9, user decision 2026-11-09): `_bmad-output/backlog/bug-ci-timing-flakes-in-the-integration-suites-epic-6-findings.md`.

- source_plan: none
  summary: The deploy-flow cases of the epic 5 retrospective other than the masking (C1, C3–C10, V1–V3, V5, V6).
  evidence: split from bug 44 at the build's scope check (user, 2026-11-09, "commit, split"); tracked as backlog bug 45, _bmad-output/backlog/bug-deploy-flow-edge-cases-epic-5-retrospective.md

- source_plan: `_bmad-output/backlog/bug-ci-timing-flakes-in-the-integration-suites-epic-6-findings-plan.md`
  summary: The 4.5 test "BURST / UNCHANGED" (91-bloblang-diagnostics.ts :326) failed once in a full stable run: `parsed` was `[]` after `quiet()` (unverified medium).
  evidence: bug 41's implementer run 4 (2026-11-09/10), a run that took 15 min against 9.5 and logged "No ptyHost heartbeat after 6 seconds"; the bug 41 change does not touch it. Settled by reading BURST's wait (`quiet()`, 700 ms without a parse) against the debounced update and the binary state, and by whether it fails again in repeated full runs or CI.

- source_plan: none
  summary: Bug 45 group B, names: the pipeline tag names the file without local paths and with its workspace folder, and each file keeps its own mapping (criteria 2 and 6, findings C3 and C7).
  evidence: split from bug 45 at the build's scope check (user, 2026-11-10, "Split, build A first"); it changes the tag format that Compare and Deploy again resolve, so it ships with its own decision on existing tags.
  resolution: ticketed as backlog 47 (2026-11-11): `_bmad-output/backlog/bug-deploy-names-the-tag-carries-no-local-path-and-each-file-keeps-its-own-mapping-epic-5-retrospective.md`.

- source_plan: none
  summary: Bug 45 group C, translation and Compare: `${secrets.NAME}` checked as a missing secret, Compare on the translated text, and the smaller cases (corrupt mapping offers the tagged pipeline, palette Delete names an unreadable mapping, nested `${A:${B}}`, `env(` in a comment) (criteria 4, 5 and 9, findings C5, C6 and C10).
  evidence: split from bug 45 at the build's scope check (user, 2026-11-10); touches the deploy flow after group A.
  resolution: ticketed as backlog 48 (2026-11-11): `_bmad-output/backlog/bug-deploy-translation-and-compare-edge-cases-epic-5-retrospective.md`.

- source_plan: none
  summary: Bug 45 group D, the tests the epic 5 retrospective found missing: V1, V2, V3, V5 and V6 (criterion 10).
  evidence: split from bug 45 at the build's scope check (user, 2026-11-10); cleaner once groups A–C have settled the behavior.
  resolution: ticketed as backlog 49 (2026-11-11): `_bmad-output/backlog/story-integration-tests-for-the-deploy-paths-the-epic-5-retrospective-found-untested.md`.

- source_plan: none
  summary: The Bloblang test panel test "PLACE_WITH_GRAPH + PLACE_SECOND (4.17)" (90-bloblang-panel.ts, compiled :2732) failed once in CI: "focus stays in the YAML, in its group: editor none, group 2 (tab Graph: place-graph.yaml [webview]), visible [place-graph.yaml@1], window focused".
  evidence: CI run 43069449219 attempt 1 on 9a4f70b (2026-11-11), a push of ticket and planning documents only; the same code passed it in runs 43039063934 and 43046046364. A focus-timing test of the family bug 41 fixed (focus left on the graph webview's group); not on bug 41's list. The rerun (attempt 2) passed. Settled by reading its focus wait against bug 41's shared helpers (untilText, graphReady) and by whether it fails again.

- source_plan: `_bmad-output/backlog/bug-pipeline-logs-credentials-and-masking-epic-6-retrospective-plan.md`
  summary: A log access change made in another window while this window is writing to the secret storage (`writing > 0`) is dropped, so the open tab keeps the old access until its next read of the store.
  evidence: bug 52's thorough review, triage row 18 (the store's change handler shares one `writing` counter for every key, `cloudView.ts` ~:581); fix with a per-key set of the keys this window is writing. Rare: needs two windows changing the same cluster's access at once.

- source_plan: none
  summary: Bug 51 group B, time and strip: one time per record across the row, the strip, Show records around and the around-the-error window, and strip bars that match their rows (criterion 5, findings C6 and C7).
  evidence: split from bug 51 at the build's scope check (user, 2026-11-11, "Start A"); it touches how rows carry their time and how the strip counts, so it builds on group A.
  resolution: ticketed as backlog 53 (2026-11-11): `_bmad-output/backlog/bug-pipeline-logs-one-time-per-record-and-a-strip-that-matches-its-rows-epic-6-retrospective.md`.

- source_plan: none
  summary: Bug 51 group C, search: slow patterns such as `.*.*.*x` refused on the host and in the webview's highlight, which never runs on uncapped text (criterion 6, finding C12).
  evidence: split from bug 51 at the build's scope check (user, 2026-11-11, "Start A"); independent of groups A and B.
  resolution: ticketed as backlog 54 (2026-11-11): `_bmad-output/backlog/bug-pipeline-logs-slow-search-patterns-are-refused-everywhere-epic-6-retrospective.md`.

- source_plan: `_bmad-output/backlog/bug-pipeline-logs-reading-and-state-edge-cases-epic-6-retrospective-plan.md`
  summary: While following the live log, a partition without a leader is named only in the output channel; the tab's status still says Following, and no line says when it has a leader again.
  evidence: bug 51 group A's thorough review, triage row 32 (blind hunter); the tail waits on it without limit by design. Settled by a status note while a partition is not followed.

- source_plan: `_bmad-output/backlog/bug-deploy-names-the-tag-carries-no-local-path-and-each-file-keeps-its-own-mapping-epic-5-retrospective-plan.md`
  summary: No test asserts the Show pipeline logs pick's "· in more than one folder" description for a pipeline whose tag matches files in two folders.
  evidence: bug 47's thorough review, triage row 22 (`cloudLogs.ts`, the pick's `describe`); the multi-root Cloud suite checks the row and Compare / Deploy again only. Display only; a multi-root logs case would close it.
- source_plan: none
  summary: Story 50 group B, the graph and the panels: one ancestor walk and id map in the graph model, `errorText` for every error read, and the graph and Bloblang test panel adapters behind named Source interfaces with unit tests (criteria 5 and 6).
  evidence: Split from story 50 (user, 2026-11-12, "Split, build A first"); independently shippable from the Cloud adapter and the log panel parts.
- source_plan: none
  summary: Story 50 group C, the Pipeline Logs panel: the read held as one value per range with an explicit state, one plural, `pad` and local-time helper, and the 6.6 webview messages renamed as past-tense intents (criteria 7 to 9).
  evidence: Split from story 50 (user, 2026-11-12, "Split, build A first"); independently shippable, and it touches the same code as bug 53.
- source_plan: `_bmad-output/backlog/bug-pipeline-logs-slow-search-patterns-are-refused-everywhere-epic-6-retrospective-plan.md`
  summary: The Pipeline Logs slow-pattern check does not weigh alternatives that match the same text under a fixed count after an overlapping repeat, so a contrived pattern such as `a+[^x](a|a){2}é{1,3}Z` is accepted and takes about 1.6 s on a 10,000-character value.
  evidence: Found by the bug 54 implementer's fuzz after review pass 2 (medium, measured); the naive fix (refusing any alternation after an overlapping repeat) would also refuse common searches such as `(error|warn).*`.
- source_plan: `_bmad-output/backlog/story-code-health-for-the-graph-model-and-the-panel-adapters-story-50-group-b-plan.md`
  summary: Epic 4 retrospective G-1, splitting the Bloblang test panel registry (`src/adapters/bloblangPanel/panels.ts`) into its tabs, placement and focus parts, was left out of story 55.
  evidence: Story 55's decision (2026-11-13, the recommended option): deferred as it is large; story 55 only puts the registry behind `BloblangPanelsSource` with unit tests, which a split can build on.
- source_plan: `_bmad-output/backlog/story-code-health-for-the-graph-model-and-the-panel-adapters-story-50-group-b-plan.md`
  summary: Epic 3 retrospective AI-6, shared test filters for the integration suites, was left out of story 55.
  evidence: Story 55's decision (2026-11-13, the recommended option): they would edit the integration suites, which story 55's criterion 2 keeps unchanged (`git diff eb154b8 -- src/test/integration src/test/integration-multiroot src/test/corpus` empty).
- source_plan: `_bmad-output/backlog/story-deploy-warns-about-a-configs-local-only-parts-plan.md`
  summary: The pre-deploy check's Problems entry for a component whose key is quoted (`"stdin": {}`) starts at the quote and cuts off the name's last character (`checkAgainstCluster` in src/core/cloudCheck.ts uses `offset .. offset + name.length`).
  evidence: Found by story 43's edge-case review (its own local-only warnings were fixed); the 5.8 errors' range is outside that ticket.
- source_plan: `_bmad-output/backlog/story-deploy-includes-the-resource-files-or-refuses-with-the-reason-plan.md`
  summary: No integration test runs Deploy with `redpandaConnect.resourceFiles` set at folder level or relative to a workspace folder, so dropping the config's URI from the Deploy wiring (`defaultArgsEnvironment(uri)`) would go unseen.
  evidence: Story 42's verification-gap review; folder resolution itself is unit-tested in src/test/adapters/redpandaConnect/args.test.ts.
- source_plan: `_bmad-output/backlog/story-deploy-includes-the-resource-files-or-refuses-with-the-reason-plan.md`
  summary: Deploy's questions (the pre-deploy check's Deploy anyway, story 42's Include them and deploy) are non-modal notifications; hidden with Escape or by the notification timeout they leave the deploy waiting, and its per-file guard (bug 45) ignores a second Deploy of that file until the message is closed.
  evidence: Story 42's review pass 2 (edge-case and blind-hunter lenses); a modal dialog would change every Deploy prompt's look, so it is left for a decision of its own.
- source_plan: `_bmad-output/initiative-rpcn-vscode-designer/epic-pipeline-metrics/spike-probe-the-cloud-prometheus-endpoint-on-a-real-cluster-plan.md`
  summary: Committed spike 5.1 and 6.1 captures keep the pipeline's `created_by` (the creating service account's id before `@<cluster-host>`) unredacted; the logs and cloud probes do not redact `created_by`.
  evidence: spike 7.1 review row 1; four committed capture files under epic-pipeline-logs/spike-6-1-findings and epic-deploy-to-redpanda-cloud match `"created_by": "<20-char id>@`; already pushed, so removing it from history is the user's decision.
  resolution: redacted to `"<redacted>"` in the four spike 6.1 capture files (`captures{,-run-1}/{04-pipeline-create,31-pipeline-wait-running-final}.json`; no spike 5.1 capture matched), and `created_by`/`updated_by` added to the redaction keys of `scripts/spike/logs-probe.mjs` and `scripts/spike/cloud-probe.mjs`; git history not touched, the user's decision (7.10, 2026-11-21).

- source_plan: `_bmad-output/initiative-rpcn-vscode-designer/epic-pipeline-metrics/story-metrics-of-a-local-run-in-the-pipeline-metrics-tab-plan.md`
  summary: Opening the Pipeline Metrics tab directly (clicking it) before Show Pipeline Metrics shows nothing; it could bind to the active config, or to the only running one (entry 9, entry points). Also whether the tab comes back to the front when its file is run again (Run focuses its terminal).
  evidence: Seen in the story 7.2 manual check, 2026-11-18: the run served /metrics on 127.0.0.1 while the tab, opened by clicking, showed the "Run a Redpanda Connect config, then use Show Pipeline Metrics on it." state.
  resolution: done by 7.9 (`story-entry-points-for-metrics-plan.md`, its Decision): clicking the tab with nothing bound binds as the command does (the active config's run, else its mapping, else the only running file); a re-run does not bring the tab forward (7.10, 2026-11-21).
- source_plan: `_bmad-output/backlog/bug-environment-view-value-default-flake-recurs-after-bug-41-epic-7-retrospective-plan.md`
  summary: The same lost-update race applies to the extension's `workspaceState` writes, for example the graph panel's per-file "Hide graph" record in `panels.ts`. Bug 61 fixed only the recorded secret keys.
  evidence: `workspaceState` is the same `ExtensionMemento` class in VS Code 1.147.0, which replaces its whole value on an echo and flushes `_value` 0 ms later. A lost write there would bring back a hidden graph. It has not been seen to fail.
- source_plan: `_bmad-output/initiative-rpcn-vscode-designer/epic-rpcn-ai-assistant/story-tracer-bullet-from-a-request-to-a-ready-design-note-in-the-a-plan.md`
  summary: Story 8.1's review deferred several items. To 8.5: a skills path with a space makes every rpcn_check call ask, and Stop doesn't close an open approval modal (8.5 moves approvals into the view). To 8.6: multi-root folder choice, a cross-check of the rendered webview fed by the real host, and a per-run cost budget if the SDK offers one. To story 1: Windows environment variables and rpk.exe.
  evidence: The review triage log rows 27 to 32 in the story 8.1 plan.
  resolution: resolved by 8.4, 8.5 and 8.6 (8.11's sweep, 2026-12-17), except Windows (backlog story 1) and the per-run cost budget (its own entry below), which stay open.
- source_plan: `_bmad-output/initiative-rpcn-vscode-designer/epic-rpcn-ai-assistant/story-one-vsix-per-platform-with-the-pinned-skills-and-the-claude-plan.md`
  summary: Updating or removing the assistant runtime in one VS Code window deletes the runtime a run in another window is using (the busy check is per window).
  evidence: `AssistantRuntime.remove()` and `installRuntime`'s removal of other versions check only this window's `running()`, while every window shares `<globalStorage>/agent-runtime`; settled by a cross-window in-use marker (story 8.2 review, P2-22).

- source_plan: `_bmad-output/initiative-rpcn-vscode-designer/epic-rpcn-ai-assistant/story-bump-the-bundled-rpcn-skills-to-3b66fdb-plan.md`
  summary: With rpcn-skills 3b66fdb, `/build` on a note whose pipeline already exists may go into rpcn-author's change mode and Edit the existing pipeline (each Edit asks with session key `Edit`; a Write over it is still denied) — 8.14 must decide how `/build` vs `/change` treat an existing pipeline, and cover it with tests.
  evidence: rpcn-author SKILL.md Step 2 now sends an existing `<dir>/<pipeline>` to `references/change.md`, which counts "bring orders.yaml in line with its design note" as a design change; `noteBuildHint` never checks whether `<name>.yaml` exists.
  resolution: resolved by 8.14 (`story-change-an-existing-pipeline-one-approved-edit-at-a-time-plan.md`; 8.11's sweep, 2026-12-17): `/build` on a note whose pipeline exists does not run and its hint reads "The pipeline exists: change it with /change"; changes go through `/change`.

- source_plan: `_bmad-output/initiative-rpcn-vscode-designer/epic-rpcn-ai-assistant/story-bump-the-bundled-rpcn-skills-to-3b66fdb-plan.md`
  summary: rpcn-author's headless change mode writes `<name>.change.md` (change@1), which `STAGE_ARTIFACTS['rpcn-author']` doesn't cover (it asks with session key `Write`) — 8.14 decides whether the extension's change flow uses it.
  evidence: `assets/rpcn-skills/skills/rpcn-author/references/change.md` §5 and `change-format.md`; the extension's runs are interactive, so it doesn't arise today.
  resolution: resolved by 8.14 (its Never; 8.11's sweep, 2026-12-17): the change flow is interactive, one approved Edit at a time, and `<name>.change.md` is not offered.

- source_plan: `_bmad-output/initiative-rpcn-vscode-designer/epic-rpcn-ai-assistant/story-change-an-existing-pipeline-one-approved-edit-at-a-time-plan.md`
  summary: Three integration tests outside 8.14's surface each timed out once in 8.14's local full stable runs (Live Bloblang diagnostics NO_BINARY at 90 s; Environment view HOVER CURRENT at 180 s; story 8.7 HAPPY_AUTHOR (fake model) at 120 s, in a slow 24-minute run); every earlier flaky-test bug (19, 21, 27, 37, 41, 61) is done.
  evidence: stable runs 1-3 of 8.14's verification (2026-12-07/08), each with one different timeout; each test passed alone (the first two twice, HAPPY_AUTHOR six times), and stable runs 4 and 5 were clean (2229 passing). Settled by a new bug if one recurs in CI.
- source_plan: `_bmad-output/backlog/story-a-test-runs-samples-can-be-added-to-each-mappings-test-mapping-samples-plan.md`
  summary: Two more full-stable flakes outside story 73's code: ticket 39 VALUE_DEFAULT / VALUE_AND_NAME / CANCEL ("its record goes too", 95-environment-view) and GRAPH AT_END (ticket 20, 90 s timeout, Live Bloblang diagnostics).
  evidence: each failed once in one of two full stable runs (2026-12-08; the second run spanned a machine sleep) and passed alone with `--grep`; story 73 changes neither the environment view nor the diagnostics.
- source_plan: none (the CI fix after story 9.1)
  summary: Two more full-stable flakes, each once in two runs on 2026-12-09 and passing alone: rpcn tools HUNG (story 8.4, "it did not wait for the script", in a 46-minute run) and Cloud DISCONNECT (ticket 5.2, the ID and secret still stored right after the disconnect).
  evidence: HUNG is a time-limit check that a slow run breaks; DISCONNECT connects and disconnects within milliseconds, which `96-cloud.ts` L139-144 says VS Code's secret storage can undo (the suite's `settleSecrets` waits elsewhere, not between this test's connect and disconnect); both passed alone, DISCONNECT also twice after the story 9.1 suite.

- source_plan: `_bmad-output/initiative-rpcn-vscode-designer/epic-rpcn-ai-assistant/story-read-only-feature-tools-plan.md`
  summary: The live-data feature tools of story 8.8: metrics figures and the bottleneck for a running file or a Cloud pipeline (holding a short-lived feed), and recent log errors from Cloud (the log reader, needs log access) and from a local run (ERROR lines of its last 64 KiB of terminal output).
  evidence: Split at 8.8's planning (the user, 2026-12-15): all six tools came to about 2,300 tokens. 8.8 keeps the workspace tools (pipeline model, diagnostics, env var names, Cloud pipelines from the cache). Decisions already taken for this part: results are the same `{schema:1, ok, tool, data, errors}` JSON as 8.8's, pipeline data sits under an `untrusted` key with a fixed note, and log errors read both Cloud and the local run. AD-26 and E8 R5 list these tools, so epic 8's Done when is not met until they are built.
  resolution: resolved by 8.17 (`metrics`, `story-live-data-feature-tools-metrics-plan.md`) and 8.18 (`log_errors`, `story-live-data-feature-tools-recent-log-errors-plan.md`) (8.11's sweep, 2026-12-17).

- source_plan: `_bmad-output/initiative-rpcn-vscode-designer/epic-rpcn-ai-assistant/story-live-data-feature-tools-metrics-plan.md`
  summary: The recent log errors tool (`log_errors`, Cloud and the local run), split from 8.17 into its own entry 8.18.
  evidence: The user split 8.17 at planning on 2026-12-16: both tools came to about 2,100 tokens. 8.17's Plan Change Log keeps the first draft's log part.
  resolution: resolved by 8.18 (`story-live-data-feature-tools-recent-log-errors-plan.md`; 8.11's sweep, 2026-12-17).
- source_plan: `_bmad-output/initiative-rpcn-vscode-designer/epic-rpcn-ai-assistant/story-refactor-sweep-plan.md`
  summary: A per-run cost budget for an assistant run, if the Agent SDK offers one: deferred from 8.1 to 8.6 and still not built.
  evidence: The host code sets no budget option today (`src/adapters/assistant/agentSdkHost.ts` passes none to the SDK's query); split out of the 8.1 entry by 8.11's sweep (2026-12-17).

- source_plan: `_bmad-output/backlog/bug-the-assistant-can-run-a-pipeline-against-its-real-input-and-output-with-no-card-plan.md`
  summary: A bounded `rpcn_check.py run` (no card since bug 76) replaces only the config's input and output; its processors, `--resources` and an `--env-file` such as the real `.env` can still reach real systems (HTTP, SQL, caches) and use live credentials.
  evidence: rpcn_check.py:784 ("the config's input and output are replaced by stdin and stdout"); the shell rule allows any `--env-file` inside the workspace. Bug 76's approved intent allows a bounded run with no card, so narrowing it (for example `--env-file` only `.env.example` or the agent's temporary folder) is a design decision for the user.
- source_plan: `_bmad-output/backlog/bug-the-assistant-can-run-a-pipeline-against-its-real-input-and-output-with-no-card-plan.md`
  summary: The shell rule's 300 s `--timeout` cap for a bounded run is above the Bash tool's 120 s default; the tool's kill of `uv` might leave the `rpk connect run` child running (maybe-false, unverified).
  evidence: `rpcn_run` has its own SIGTERM-then-SIGKILL handling (`rpcnTools.ts` `KILL_GRACE_MS`); the shell path relies on the Bash tool's timeout. To settle: a real bounded run with `--timeout 200` through the Bash tool, then check for a leftover `redpanda-connect`/`rpk` process.
- source_plan: `_bmad-output/backlog/bug-allow-for-this-session-lets-a-pipeline-file-be-edited-with-no-card-plan.md`
  summary: Bug 77's "never remember a pipeline edit" detects a pipeline YAML by content only, so a file the user marks as Redpanda Connect through `redpandaConnect.filePatterns` (or a template with no detection key) keeps the rememberable Edit/Write key.
  evidence: `isExistingPipelineFile` (`rules.ts`) uses `isRedpandaConnectConfig`, while `detect()` (`core/detection.ts`) also counts a file-pattern match; the rules have no settings access. Fix by passing the matched patterns in the boundary context.
- source_plan: `_bmad-output/backlog/bug-the-input-and-output-key-hover-shows-rows-of-bars-plan.md`
  summary: Architecture AD-10 (the one versioned schema transform) does not list bug 66's guard branch (`{properties: {}, not: {}}` appended to each category's `anyOf`, `TRANSFORM_VERSION` 7).
  evidence: `architecture-rpcn-vscode-designer.md` AD-10 lists `$schema`, interpolation, the `required` move, the doc merge and the Bloblang catalog; the guard is only in `src/core/schema.ts`'s header. Add an "Amended" note with the next architecture reconciliation (bmad-architecture).
