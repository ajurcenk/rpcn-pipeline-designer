---
title: 'The Design stage, complete'
type: 'feature'
ticket: '6'
created: '2026-11-27'
status: 'built'
baseline_revision: '492b95dd97ee6c2b52e2dc32e25bea0d4f5878e3'
route: 'full'
route_source: 'auto'
review: 'thorough'
review_source: 'pinned'
lenses_ran: ['quick']
review_loop_iteration: 0
context:
  - '{project-root}/_bmad-output/initiative-rpcn-vscode-designer/epic-rpcn-ai-assistant/epic-rpcn-ai-assistant.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:**
- **No follow-ups:** every Send starts a fresh agent with no memory, so a follow-up such as "make the window 1 hour" loses the design.
- **The note is barely shown:** the chat shows only a file row, so its open decisions are invisible, and nothing stops Build while a blocking one is open.
- **No stage after a reload:** the strip forgets the stage when VS Code reloads.
- **Bundled skills:** Claude Code's own skills are still offered to the agent.

**Approach:**
- Keep one agent session per conversation, so a follow-up resumes it.
- Show the note as a preview card in the turn: its status, its open decisions, and an Answer action on each blocking one.
- Turn Build off while a blocking decision is open.
- Work out the stage from the workspace's files when the view opens.
- Disable Claude Code's bundled skills for the agent.

## Boundaries & Constraints

**Always:**
- **Follow-ups:**
  - **Resuming:** the first Send of a conversation starts a session. Each later Send in the same conversation resumes it with `resume: <sessionId>`, using `persistSession: true`.
  - **Where the transcript lives:** under the agent's `CLAUDE_CONFIG_DIR` (in the extension's storage, never under the user's home).
  - **When it is deleted:** New conversation and window start delete that conversation's session files.
  - **The skill:** a follow-up keeps the turn's skill (`/design` or none means `rpcn-design`).
  - **Stop:** cancels the current Send only. The next Send still resumes the session.
  - **The port:** `AssistantRequest` gains an optional `sessionId`. The host reports the session id from the SDK's init message as a new event `session{id}`.
- **Note preview card** (in the turn that wrote or found the note, under the reply):
  - the file name (which opens the note), and the status badge (`ready`, `draft` or `superseded`);
  - "Open decisions", parsed from the note's section 10 bullets: `[blocking] <q>.` and `[non-blocking] <q>? Picked: <pick>.`;
  - blocking items first, marked, each with **Answer…**, which fills the composer with `/design <question> — ` for the user to complete;
  - non-blocking items listed with their pick;
  - `None.`, or no section, shows "No open decisions."
- **The parser:** `src/core/designNote.ts` gains `openDecisions(text)`, with no `vscode` import. It is the single parser for the card and for the Build rule.
- **Build:**
  - **When it is off:** the `/build` chip and command are off with the hint "A blocking decision is open: answer it first" whenever the latest note has a `[blocking]` item, or its status is not `ready`.
  - **When it is on:** after a re-run that clears them, the hint returns to 8.12's "Arrives with the Author stage". Build stays off until 8.7 either way, but the reason shown is the right one.
- **Question rounds:**
  - **Rounds:** round 1 and round 2 work in one run (already true). A fake-model test proves two `AskUserQuestion` rounds.
  - **The existing-note question:** rpcn-design asks it with two options, update it or leave it. It renders as two buttons, **Update it** and **Leave it**, with no Other and no "(My pick)".
  - **How the view recognises it:** a single question with exactly those two option meanings, matched by the skill's labels. When there is no match, it renders as a normal card.
- **The stage after a reload:**
  - **When it is computed:** on the view's first state after activation, and after each turn ends.
  - **What it reads:** the workspace's `**/*.design.md` (excluding `node_modules`, `.git` and dot-folders, at most 200 files) through `vscode.workspace.findFiles`.
  - **Which note sets the stage:** the most recently modified note, or the active editor's pipeline or note when it belongs to one, which takes precedence.
  - **The strip:** Design ✓ when its status is `ready`; Author ✓ when its `<name>.yaml` exists; Test ✓ when its `<name>.test-report.md` exists. The strip's folder label is the note's folder.
  - **The conversation** still starts fresh.
  - **Multi-root:** the first folder that holds a note is used; with none, the first folder.
- **Bundled skills:** the agent's env sets `CLAUDE_CODE_DISABLE_BUNDLED_SKILLS=1`. The built-in plugins stay as they are, with no supported off switch; they are recorded in the epic Notes.
- **Waiting state:** after 30 s with no event, the live activity line adds "Still waiting for the model." with a **Stop** link. The header clock and the line's own timer keep going.
- **Masking:** all new text goes through the view's `mask()`.

**Never:**
- a transcript or session file outside the extension's storage;
- resuming across New conversation or a window reload;
- writing to the note from the view;
- a second parser of the note's status;
- enabling Build before 8.7.

## I/O & Edge-Case Matrix

| Scenario | Input | Expected | Error handling |
|---|---|---|---|
| FOLLOW_UP | Send 1, then "make the window 1 hour" | The second run resumes the first session; the fake model sees the earlier turns | — |
| FOLLOW_STOP | Stop during Send 2, then Send 3 | Send 3 resumes the same session | — |
| NEW_CONV | New conversation after 2 turns | The session files are deleted; the next Send starts a new session | — |
| RESUME_FAIL | The resume errors (missing session) | It falls back to a fresh session, with a progress line "Started a new session" | — |
| PREVIEW_READY | A ready note, no open decisions | The card: ready badge, "No open decisions." | — |
| PREVIEW_BLOCK | A draft note with 1 blocking and 2 non-blocking items | The blocking item first, with Answer…; non-blocking with picks; Build off with the blocking hint | — |
| ANSWER | Answer… on the blocking item | The composer holds `/design <question> — ` | — |
| RERUN_CLEARS | A follow-up re-run writes a ready note | The card is ready; the Build hint is back to "Arrives with the Author stage" | — |
| EXISTING_NOTE | The skill asks update or leave | Two buttons; Leave it ends the run with nothing written | — |
| ROUND_2 | The fake model asks two AskUserQuestion rounds | Both cards in turn order; both answered rounds in the history | — |
| RELOAD | A ready note and its `.yaml` on disk, then the view reopens | Design ✓ and Author ✓; the folder is the note's; an empty transcript | — |
| RELOAD_ACTIVE | Two notes; the active editor is note B's pipeline | The strip follows B | — |
| NO_NOTE | No `*.design.md` | Nothing ticked; the folder is the workspace folder | — |
| BUNDLED | Any run | The env holds `CLAUDE_CODE_DISABLE_BUNDLED_SKILLS=1` | — |
| SLOW_MODEL | No event for 30 s | "Still waiting for the model." with Stop | — |
| LEAK | Session files, the card and the hints | No key in them; the home folder masked in the view | — |

## Decisions (the user, 2026-11-27)

- **Follow-ups:** a saved session is resumed, with its transcript in the extension's storage. It is deleted on New conversation and when the window starts.
- **The stage from disk:** the active editor's pipeline or note wins; otherwise the most recently changed `*.design.md`.
- **Bundled skills:** off, with `CLAUDE_CODE_DISABLE_BUNDLED_SKILLS=1`. The built-in plugins stay and are noted in the epic.
- **Plan size:** about 2,700 tokens, kept as one story.

</frozen-after-approval>

## Code Map

- **`src/adapters/assistant/agentSdkHost.ts`:**
  - **`start`** (l.116-205) and **`options()`** (l.360-383): set `persistSession: true` and pass `resume` when `request.sessionId` is set. Emit `session{id}` from the init message.
  - **A failed resume:** catch it ("No conversation found" or a similar error) and retry once without `resume`.
  - **`cancel`** (l.215): unchanged.
- **`src/adapters/assistant/host.ts`:**
  - `AssistantRequest` gains `sessionId?`.
  - `AssistantEvent` gains `session`.
  - `questionsOf` (l.143) is kept.
- **`src/adapters/assistant/env.ts`:**
  - **`buildAgentEnv`** (l.78-79): add `CLAUDE_CODE_DISABLE_BUNDLED_SKILLS=1`.
  - **Clean-up:** a `sessionFiles(storageDir, sessionId)` helper finds the transcript under `<CLAUDE_CONFIG_DIR>/projects/*/<sessionId>*`, for deletion.
- **`src/adapters/vscode/assistantView.ts`:**
  - **The session:** the conversation's `sessionId`, set from the `session` event, passed on each Send by `runClaimed` (l.922, l.959), and cleared, with its files deleted, by `newConversation` (l.1417) and at activation.
  - **The note:** `readNote` (l.1281) also runs `openDecisions`.
  - **The turn:** gains `notePreview`.
  - **`designReady`** (l.707) is replaced by the stage from disk plus this conversation's note.
  - **The Build hint:** computed in `maskedTurn` (l.673-675) and passed to the Composer.
- **`src/core/designNote.ts`:** add `openDecisions`, reusing `designNoteStatus` (l.11). The format is in the skills copy, `assets/rpcn-skills/skills/rpcn-design/references/design-format.md` l.62-64 and `note-writing.md` l.110-128.
- **Stage from disk:** a new `src/adapters/vscode/assistantStage.ts` (findFiles, the active editor, the multi-root rule).
- **Protocol (`assistantProtocol.ts`):**
  - the turn gains `notePreview{file, status, decisions[{blocking, text, pick}]}`;
  - the state gains `stage{design, author, test}`, replacing `designReady`, and `buildHint`;
  - `COMMAND_HINTS` (l.387) gains a blocking hint;
  - the parsers are updated.
- **Webview:**
  - a new `NotePreview.tsx` under the reply in `Turn.tsx`;
  - `QuestionCards` (`AssistantView.tsx` l.122-186) gains the two-button form for the existing-note question;
  - the stage strip (l.267) reads `stage`;
  - the `Activity.tsx` line adds the 30 s message and a Stop link.
- **Tests:**
  - **`fakeAssistantHost.ts`:** `readyNote` (l.51) gains an optional Open decisions section.
  - **`fakeMessagesApi.ts`:** two `AskUserQuestion` turns, and a check that a resumed request carries the earlier messages.
  - **99c:** a test for every Matrix row.
  - **Unit:** `openDecisions` and the stage rule.
  - **Webview:** the card, the buttons, the strip and the slow line.

## Tasks & Acceptance

**Execution:**
- [x] `src/core/designNote.ts` (+ test) -- `openDecisions` -- one parser.
- [x] `src/adapters/assistant/host.ts`, `agentSdkHost.ts`, `env.ts` (+ tests) -- `sessionId`/`resume`, the session event, the resume fallback, bundled skills off -- follow-ups.
- [x] `src/adapters/vscode/assistantStage.ts`, `assistantView.ts`, protocol -- the session lifecycle, the preview, the Build hint, the stage from disk, the slow wait -- the host side.
- [x] `webview/src/assistant/{NotePreview,Turn,AssistantView,Composer,Activity}.tsx`, CSS (+ tests) -- the card, the two-button question, the strip, the slow line -- the UI.
- [x] `src/test/helpers/{fakeAssistantHost,fakeMessagesApi}.ts`, `src/test/integration/suites/99c-assistant.ts` -- every Matrix row -- proof.
- [x] `README.md`, `CHANGELOG.md`, the epic Notes (the built-in plugins left on) -- docs.

**Acceptance Criteria:**
- Given a draft note with a blocking decision, when the user answers it with a follow-up that resumes the session, then the re-run's ready note clears the block, in the same conversation.
- Given the full stable suite, when it runs, then every earlier assistant test passes with sessions persisted.

## Implementation Notes

- **Session records:** "window start deletes the session files" is done per window: each session is recorded as `<globalStorage>/assistant/sessions/<id>.pid` with its extension host's process id, and a starting window deletes only the sessions whose process no longer runs (another open window shares the global storage, so deleting every transcript would break its follow-ups). The window's own session also goes on dispose.
- **Resume fallback:** Claude Code reports a gone session as "No conversation found with session ID: …" on stderr and exits; the adapter retries once without `resume` when the resume fails before any step or reply (checked with a probe against the fake Messages API). A resume keeps the same session id.
- **"Found" note:** a turn finds a note when a step reads a `*.design.md` in the workspace ("Reading <path>.design.md"); a written note wins.
- **Build hint:** each turn's `/build` chip uses that turn's note; the composer uses the state's `buildHint` (the stage note's). The webview never lets a state hint turn `/build` on (`commandHints`).
- **Slow line:** shown only while waiting on the model (no tool step running), webview-side, from the turn's event signature.
- **Stage lookup:** `findFiles` with a `RelativePattern` per folder works for the test seam's folder outside the workspace too (checked in the stable run).
- **Silent clean-up:** the window-start deletion of stale sessions writes nothing to the output channel (it broke `00-activation`'s HAPPY_PATH, which expects the binary's line first, whenever an earlier run left a session behind); only a deletion that fails is logged, masked.
- **Change… (manual check):** each non-blocking decision on the card has **Change…**, which fills the composer with `/design <question> — ` as Answer… does, so the user can override a pick the skill made (a vague answer can become a non-blocking pick).
- **"asked you" pill (manual check):** the badge was a flex child of the row's label column (a column flex), so it stretched into a wide empty box under the label on grouped rows. It is now a small inline pill in the row's end, after the result and the time, on single rows, group rows and group members.
- **View-only diffs (manual check):** Keep and the next Send still settle a turn (no Undo after that), but its files' copies from before it stay in memory for viewing, so every turn's rows keep opening their diff (before that turn ↔ now) until New conversation, dispose or a reload; an undone turn's rows are text. Cap: `MAX_KEPT_COPY_BYTES` = 20 MB of copies per conversation (a test seam, `keptCopyBytes`); past it the oldest settled turns' copies go and their rows are text again (a turn waiting for Keep or Undo keeps its own). Files over 1 MB stay "too large". The protocol gains `viewable` per file row.
- **Compare with conversation start (manual check):** the note card's link opens one diff of the note from the conversation's earliest kept copy of it (empty for a note the conversation created) to now, titled `<note> (conversation start) ↔ now`; hidden (`canCompareStart` false) when no kept copy exists. A new webview message, `compareNoteStart{turn}`.
- **Own-change diffs and the previous version (manual check, replaces the two notes above where they differ):** a kept turn keeps both copies (before and after it) and its rows diff its own change, `<file> (before turn N) ↔ (after turn N)`, the after copy served read-only from `rpcn-assistant-before:/after/<turn>/<path>`; the turn waiting for Keep or Undo still diffs before ↔ now. The note card's **Compare with previous version** (`compareNotePrevious`, `canComparePrevious`) replaces Compare with conversation start: the copy before the latest turn that changed the note (empty when it created it) ↔ now, titled `<note> (previous version) ↔ now`. Both copies count toward the 20 MB cap.
- **No work while the view is closed (graph-test investigation):** the view has no editor, file or document listeners; its stage lookup (`findFiles`, the note's reads) runs only from `refreshStage`, and `refreshStage` now does nothing until the view is resolved (an assistant never opened costs no file search). The window-start clean-up is a readdir of `assistant/sessions` and is silent. The graph and logs failures in the coordinator's full runs 2 and 3 (1 h and 2 h instead of ~15 min) came with other VS Code test runs going on the machine at the same time; run 4 at the same code passed in 14 min, and `--grep "Pipeline graph|GRAPH|graph"` ×3 and `--grep "Pipeline logs"` ×1 pass with this story's code.
- **HAPPY_MODEL test:** its "no home path in the agent's files" check now leaves out the session transcripts (`claude-config/projects/`), which record the run's commands and paths; they are checked for the key instead.

## Plan Change Log

## Review Triage Log

**Pass 1 (Quick lens):** 8 findings. By verdict: high 1, medium 3, low 4. All 8 are patched.

| # | Finding | Verdict | Route | Evidence / action |
|---|---|---|---|---|
| 1 | A resumed run that fails with an ordinary error (refused key, 403, 5xx, unreachable) is retried as a hidden second run | high | patch | Checked: the `catch` in `attempt` (agentSdkHost.ts l.241) returns `resumeFailed` for any throw before a step, without `isNoConversation`. The SDK throws after an error result, so the fallback runs a second `query()` whose events `ended` drops. Patch: fall back only when the error, or stderr, matches `isNoConversation`. An error event already sent ends the run. |
| 2 | `dispose` deletes the session's files and its `.pid` record while the agent may still write the transcript | medium | patch | `cancel()` only starts the abort. Patch: on dispose, keep the record (delete the files only), so the next window start's `staleSessions` cleans up whatever is written later. |
| 3 | A reused process id keeps a stale session forever | low | patch | `processAlive` treats any live pid as the owner. Patch: a record older than 24 h counts as stale too. |
| 4 | `foundNote` rebuilds the path from the display label, which is only a basename outside the workspace, so the wrong note can be picked | medium | patch | `displayPath` (events.ts) returns the basename for outside paths, and `path.resolve(workspace, basename)` points at a different file. Patch: take the found note from the Read tool's input `file_path`, not the label. |
| 5 | The slow line can show as soon as a question or approval card closes | low | patch | `lastEvent` is not reset while the line is hidden for cards. Patch: reset it when the cards close. |
| 6 | `hasBlockingDecision` is exported but unused, a second way to read the decisions | low | patch | Patch: `buildHintOf` uses it (or it is removed), so there is one path. |
| 7 | README and CHANGELOG say only the rpcn skills are offered; the built-in plugins stay on | low | patch | A doc fix: say that the bundled skills are off and Claude Code's built-in plugins stay. |
| 8 | `state()` reads the note from disk synchronously on every post (every streamed event) | medium | patch | `stageNote()` runs `existsSync` and `readText` per state. Patch: compute the stage note when a turn ends, on the first state and after Undo or New conversation, cache it, and post the cache. |

## Verification

**Commands:**
- `npm run compile && npm run test:webview` -- expected: pass.
- `npm run compile-tests`, then `env -u WAYLAND_DISPLAY -u DISPLAY -u XDG_SESSION_TYPE ELECTRON_OZONE_PLATFORM_HINT=x11 timeout -k 15 900 xvfb-run -a npx vscode-test --label stable --grep "assistant"` -- expected: pass.
- The full stable suite twice, then `--label multiroot` -- expected: all pass. Run one at a time; never `--label floor`.

**Manual checks:**
- One real design run with a follow-up, in the user's dev host:
  - a draft note's card;
  - Answer…;
  - the re-run clearing the block;
  - then a window reload keeping Design ✓.

### Orchestrator verification (final, 2026-11-28)

- **Build and webview tests:** `npm run compile` passed, `npm run test:webview` 509/509, and `npm run compile-tests` passed.
- **Full stable suite, twice:** 2008 passing and 1 pending each time, 14 min each. `--label multiroot` 15 passing. No floor run.
- **Earlier failures on this story's code:** these runs took 1 to 2 h instead of 14 min, with the dev host and other test runs going:
  - logs 6.2 `SHOW and ONLY_THIS`;
  - graph 3.9 `NOTHING`;
  - `GRAPH FROZEN`;
  - a renamed-file editor test.

  The implementer's three graph runs (203 passing each) and one logs run were clean on a quiet machine, and the view does no work while hidden. The activation `HAPPY_PATH` failure was real, and was fixed by making the window-start clean-up silent.

## Manual Check

- 2026-11-28, the user, VS Code 1.143.1 dev host from `.vscode-test`, through their Redpanda ADP endpoint. The whole flow passed with no issues:
  - the design run, with the question rounds and their answers in the history;
  - the note card with Open decisions;
  - Change…, and a follow-up that kept the context;
  - Stop, then resume;
  - the existing-note Update it / Leave it;
  - the reload keeping Design ✓, and the strip following the active editor.
- **Changes the user asked for during the check:**
  - **Change…** on non-blocking decisions. The skill turned a vague answer into a pick, so it is the user's way to override one.
  - **The "asked you" badge** as an inline pill.
  - **Per-turn diffs** that stay viewable for the conversation, each turn showing its own change.
  - **Compare with previous version**, which replaces the conversation-start compare.
- **Not seen in a real run:** **Answer…**. The skill left no blocking decision, so it is covered by the fake-host and webview tests.
