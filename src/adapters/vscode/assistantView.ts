// The RPCN AI Assistant view (AD-26, story 8.1): a webview view in its own activity-bar container. It
// is the vscode side of the host port (`src/adapters/assistant/host.ts`): it sees only `AssistantHost`,
// made per run by the host factory (the Agent SDK adapter; a suite's fake in tests).
//
// A request (the view's box, or the hidden `redpandaConnect.assistant.run` command) runs `rpcn-design`
// when it can start: assistant access is set up (a key in the secret storage, a usable base URL), the
// binary AD-9 resolved is `ok`, and a folder is open; otherwise the view says why and nothing starts.
// While it runs: each `progress` event is a line; a `question` shows as cards (the skill's pick first)
// and the answers go back with `answer`; an `approval` is a card in the current turn (story 8.5) and
// the card's choice goes back with `approve`; a `fileWritten` design note is read from disk, and the view
// shows it with its frontmatter `status` (stage from files: never from the conversation). Stop cancels the run. The run's `result`
// ends it (done or stopped), an `error` ends it with a masked error line; a new request works after both.
//
// Story 8.2: nothing starts, either, without the assistant runtime (the Agent SDK and this platform's
// Claude Code binary, which the extension never ships; the user installs them: `assistantRuntime.ts`):
// `runtimeMissing` (Install assistant runtime…), `runtimeInstalling`, `runtimeOutdated` (another version
// installed: Update assistant runtime…), `runtimeFailed` (the reason, with Retry), `unavailable` (no binary
// package exists for this platform); or when `redpandaConnect.assistant.skillsPath` is no usable checkout
// (`badSkillsPath`, with why). A valid `skillsPath` is the skills copy a run uses (its plugin, and the
// shell and read rules' copy) instead of the bundled one; the view says "Skills: local copy". A runtime
// that passed the view's check but that the host cannot load ends the run as `runtimeMissing`: the
// request cleared, no "run started" line, no error line.
//
// Story 8.12: the view is a chat (the prototype's option A). Each request is a turn: the message as typed
// (a leading `/design`; `/build` and `/test` are listed but do not run yet), its step rows (`step` and
// `stepDone`, plus the run's own lines), the reply (`reply`, joined, at most 20,000 characters), and once
// it ends the files it changed. Before a run's first write to a path the host sends the file's content
// (`fileChanging`), kept in memory only; at the end each snapshotted file whose content differs is a file
// row with its +N/−N, a click opening `vscode.diff` against an `rpcn-assistant-before:` copy. Keep drops
// the snapshots; Undo restores every file (deleting those the turn created), asking first when a file
// changed after the turn. A new Send keeps the previous turn's changes. New conversation stops a run
// first, then clears the turns and their snapshots. At most 50 turns, 200 steps each.
//
// Story 8.5: approvals are cards in the current turn (no modal): Allow once, Allow for this session (only
// for a call with a session key, the rules': a shell key, or a write tool's name) and Deny. The session
// memory is a set of keys on the view, in memory only, for the window's life: New conversation keeps it,
// a reload empties it, nothing stores it. A call whose key it holds is allowed without a card. Manual
// check (8.3): each step posts its approval outcome (`once`, `session`, `deny`, or `remembered` with no
// card) and what the card asked about; the row's words come from the webview.
//
// Story 8.3: the access states `keyRefused` and `modelNotAllowed` (sticky, held by the access: a run's
// error is classified through `classifyEndpointError` and recorded there; the turn still shows its masked
// error line) come after `baseUrlChanged`; `unreachable` too, but a request may start in it. The state
// posts the model setting (the composer's chip) and the refused model; `chooseModelRequested` runs the
// chip's pick, `testConnectionRequested` Test connection.
//
// Story 6 (the Design stage, complete): a conversation keeps one agent session: its first Send starts it
// (the host's `session` event names it), each later Send resumes it (`sessionId`), Stop cancels only that
// Send. New conversation deletes the session's files (its transcript under the agent's `CLAUDE_CONFIG_DIR`,
// in the extension's storage), and so does a window that starts, for every session of a window that has
// gone. The note a turn wrote (or read) is its preview card: its status and open decisions
// (`openDecisions`, the one parser), and `/build` says why it is off while the latest note has a blocking
// decision or is not `ready`. The stage strip comes from this conversation's latest note, else from the
// workspace's files (`assistantStage.ts`), looked up on the view's first state and after each turn ends.
//
// Story 8.7 (the Author stage): `/build` (and a design turn's `/build` chip) runs `rpcn-author` on the stage's
// note while it is `ready` with no blocking decision (otherwise it is off, with the state's hint; with no
// note at all, "Design a pipeline first (/design)"); the prompt names the note. In an Author turn each
// `rpcn_check lint` step (shell or tool) is "Lint round N: <file>" with its result; a turn whose last round
// still fails after the first round and 3 revisions shows "Lint still fails after 3 revisions: <error>"
// with Open pipeline and Show problems. The note card lists the Deviations rows the turn added (the note's
// rows after the turn minus its before-the-turn copy's). A turn that ends with a lint-clean pipeline it
// wrote opens it in the editor, then its graph beside it (`redpandaConnect.showGraph`), unless the user hid
// that file's graph: then Open graph. The view itself never writes a file.
//
// Story 9 (the Test hand-off): `/test` (and a clean build turn's Test the pipeline, which tests that turn's
// pipeline) runs `rpcn-test` on the stage's pipeline: the active editor's pipeline, else the `<name>.yaml`/
// `.yml` beside the stage's note, inside the folder the assistant works in (otherwise it is off, with the
// state's `testHint`); the prompt names it. A test turn that wrote `<name>.test-report.md` shows its report
// card (`testReportOf`, the one parser): the file (a click opens it), the verdict, the status, how many
// changes it proposes (not those it already applied to its own files). The proposed diffs are never
// applied from the view (story 72: Fix from the report hands them to rpcn-author's change mode, below). The stage strip's Test ✓ is the report's verdict `pass`. The stage is looked up again
// 300 ms after the active editor changes, while the view shows.
//
// Story 10: `redpandaConnect.assistant.skillsSource` picks the copy: `bundled` (the default), `latest` (the copy
// Try the latest skills… downloaded and the user confirmed, `assistantSkills.ts`; without a valid one,
// `badSkillsPath` with `noDownload` and its Try button) or `path` (`skillsPath`, checked as above; an old setup
// with only `skillsPath` set is `path`). The view says "Skills: latest (<sha>, <day>)" or "Skills: local copy",
// and the start log names the copy. The source never changes while a run goes (the commands refuse).
//
// Story 13 (existing pipelines): Ask RPCN Assistant (`redpandaConnect.assistant.askAbout`: the editor title, the
// Explorer, the graph's toolbar) checks the file is a pipeline (`isPipelineFileName`, `isRedpandaConnectConfig`;
// otherwise a warning "… is not a Redpanda Connect pipeline."), focuses the view and attaches it (a run going:
// once it ends). The stage strip then comes from the pipeline's own files (`stageOfPipeline`), `/build` and
// `/test` use its note and the pipeline, and its start chips offer Describe this pipeline (rpcn-design's
// describe mode: only its `<name>.design.md` is written; the turn's files list the pipeline as "unchanged" when
// its bytes are), Explain it (a run with no skill that writes nothing) and Test it. A message with no slash
// command explains it. The attachment chip's × detaches it; New conversation clears it.
//
// Story 14 (change an existing pipeline): `/change <request>` (the Change it… start chip puts `/change ` in the
// composer) runs rpcn-author's change mode on the attached pipeline (none: `NO_ATTACHMENT_CHANGE_HINT`, no run).
// Each Edit of an existing file asks with a diff card (Edit N · file · the hunk · Apply / Skip, never for the
// session); Open diff shows the file now ↔ the file with the hunk (an `rpcn-assistant-pending:` copy), before
// it runs. Skip denies it ("The user skipped this edit."); the turn counts the skipped cards. The turn then shows
// its lint rounds, the files with +N/−N (the note's row: "N deviations added"), Keep / Undo, Open graph, and
// the chips Update the design note (only when the turn added a Deviations row) and /test. `/build` on a note
// whose pipeline exists does not run: `PIPELINE_EXISTS_BUILD_HINT`.
//
// Epic 9, story 2 (write unit tests): `/unittests` runs rpcn-test on the pipeline as `/test` does (the same pipeline,
// hint, rules and report card; the request's `unitTests` asks for the `rpk connect test` unit tests). Write unit tests
// is a clean build turn's button (beside Test the pipeline, as it is on or off), a start chip, a `/change` turn's chip,
// and a Test turn's report card action while its Summary says `Unit tests: not run` and the pipeline has no test file.
// With a test file there (`testFileOf`), each says rpcn-test only runs it and adds no cases (`existingTestsText`), and
// so does the `/unittests` turn; the run still goes. The report card shows the Summary's unit-test line; a Test or
// `/unittests` turn whose test file is there offers Show in Testing view (the Testing view, running that file through
// the tests adapter's `runFile`; never by itself).
//
// Story 72 (fix from the report): a Test turn's report card offers Fix from the report while its report is `ready`,
// `fail`, has Proposed changes items rpcn-author would apply and is current (every header input's sha256 matches:
// `reportFix.ts`); otherwise off with why, and nothing on a pass. A click (or the editor's design-links lens and status
// pick, `redpandaConnect.assistant.fixFromReport`, which first attaches the pipeline) asks with a quick pick: "All N
// items", then each "<number>. <title>" (Escape: nothing runs). The run is a `change` turn on the report's pipeline
// whose request names the report and the item: each hunk is its diff card, then its lint rounds, files, Keep / Undo and
// Deviations rows as in story 14; its `/test` chip reads Test again (rpcn-test, only on its click). `/build` never
// applies a report: on a note whose pipeline exists it always says `/change` (story 9's REPORT_APPLY is gone).
//
// Every text posted or logged is masked: the key (and any credential-looking value) and the home folder.
// As the metrics tab: the webview posts `ready` each time it loads and gets the whole state; `receive`
// is the integration tests' seam; `posted` keeps the last messages (capped).

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as vscode from 'vscode';
import {
	hunkNotFoundText, NO_ATTACHMENT_CHANGE_HINT, PIPELINE_EXISTS_BUILD_HINT, UPDATE_NOTE_LABEL, updateNoteRequest, type AssistantEditView,
	ASK_ASSISTANT_COMMAND, ATTACHMENT_GONE_HINT, ATTACHMENT_OUTSIDE_HINT, notPipelineText, SAVE_FIRST_TEXT, START_CHIP_IDS, START_CHIP_LABELS, type AssistantAttachmentView, type AssistantMode, type AssistantStartChipId, type AssistantStartChipView,
	askedText, BUILD_BLOCKED_HINT, capDetail, capQa, droppedStepsText, MAX_DECISIONS, SHELL_LABEL, COMMAND_HINTS, MAX_QA, formatDuration, COMMAND_SKILLS, isPick, MAX_REPLY_CHARS, MAX_REQUEST_CHARS, MAX_STEPS, MAX_TURNS, OPEN_NOTE_ACTION, OPEN_NOTE_LABEL, orderOptions, parseAssistantWebviewMessage, parseCommand,
	undoLaterEditsText, lintRoundLabel, MAX_DEVIATIONS, MAX_LINT_REVISIONS, NO_NOTE_BUILD_HINT, NOTE_OUTSIDE_HINT, OPEN_GRAPH_ACTION, OPEN_GRAPH_LABEL, OPEN_PIPELINE_ACTION, OPEN_PIPELINE_LABEL, SHOW_PROBLEMS_ACTION, SHOW_PROBLEMS_LABEL,
	existingTestsText, SHOW_IN_TESTING_ACTION, SHOW_IN_TESTING_LABEL, unitTestsText, WRITE_UNIT_TESTS_ACTION, WRITE_UNIT_TESTS_LABEL,
	NO_PIPELINE_TEST_HINT, OPEN_REPORT_ACTION, OPEN_REPORT_LABEL, ADD_TEST_SAMPLES_ACTION, ADD_TEST_SAMPLES_LABEL, PIPELINE_OUTSIDE_HINT, TEST_PIPELINE_ACTION, TEST_PIPELINE_LABEL,
	type AssistantActionView, type AssistantReportPreviewView,
	FIX_BUSY_TEXT, fixOffText, NO_FIX_REPORT_HINT, FIX_FROM_REPORT_ACTION, FIX_FROM_REPORT_LABEL, fixAllItemsLabel, fixItemLabel, fixTurnText, TEST_AGAIN_LABEL,
	type AssistantAccess as AccessState, type AssistantApprovalDecision, type AssistantApprovalView, type AssistantChipView, type AssistantCommand, type AssistantFileView, type AssistantOutcome, type AssistantReview, type AssistantStepView, type AssistantStepApproval,
	type AssistantTurnView, type SkillsPathProblem, type AssistantHostMessage, type AssistantNoteView, type AssistantNotePreviewView, type AssistantStageView, type AssistantQuestionsView, type AssistantStateMessage, type AssistantStatus,
} from '../../shared/assistantProtocol';
import { lineDiff } from '../../shared/lineDiff';
import { errorText } from '../../shared/errorText';
import { addedDeviations, designNoteStatus, hasBlockingDecision, isDesignNote, openDecisions, type DeviationRow, type OpenDecision } from '../../core/designNote';
import { isRedpandaConnectConfig } from '../../core/detection';
import { testReportOf, type ProposedChangeItem, type TestReportSummary } from '../../core/testReport';
import { reportFixOf } from './reportFix';
import { testFileOf } from '../../core/testCases';
import { legacySamplesFileName, parseTestSamples } from '../../core/samples';
import { deleteSession, recordSession, removeStaleAgentTmps, staleSessions } from '../assistant/env';
import { findStageNote, noteName, noteOfFile, NO_STAGE, stageOfNote, stageOfPipeline } from './assistantStage';
import { SKILLS_CHECKOUT_FILES } from '../assistant/skillsDownload';
import type { FeatureData } from '../assistant/featureTools';
import type { AssistantSkills } from './assistantSkills';
import { SNAPSHOT_MAX_BYTES, type AssistantEdit, type AssistantEvent, type AssistantHost, type AssistantHostFactory, type AssistantQuestion, type LintOutcome } from '../assistant/host';
import { SHOW_GRAPH_COMMAND } from '../graphPanel/panels';
import type { RuntimeView } from './assistantRuntime';
import { INSTALL_RUNTIME_COMMAND, UPDATE_RUNTIME_COMMAND, type AssistantRuntime } from './assistantRuntime';
import { TRY_LATEST_SKILLS_COMMAND } from './assistantSkills';
import { applyEdit, isInside, relativePosix } from '../assistant/rules';
import type { BinaryState } from '../redpandaConnect/binary';
import { findOnPath } from '../redpandaConnect/process';
import { webviewHtml } from '../graphPanel/html';
import { hostOf, SET_UP_ASSISTANT_ACCESS_COMMAND, TEST_CONNECTION_COMMAND, usableBaseUrl, type AssistantAccess, type AssistantAccessOverrides } from './assistantAccess';

export const ASSISTANT_VIEW_ID = 'redpandaConnect.assistant';
export const RUN_ASSISTANT_COMMAND = 'redpandaConnect.assistant.run';
/** How many of the posted messages `posted` keeps (test seam). */
const MAX_POSTED = 200;

/** How a run request ended: it ran (done, stopped or failed), or why it did not start (story 8.12: `disabled`, a command not offered yet). */
export type AssistantRunOutcome = 'done' | 'stopped' | 'error' | 'busy' | 'empty' | 'disabled' | Exclude<AccessState, 'ready'>;

/** Story 13: how Ask RPCN Assistant ended: attached, queued until the run going ends, no pipeline (warned), or no file at all. */
export type AssistantAskOutcome = 'attached' | 'queued' | 'notPipeline' | 'unsaved' | 'none';

/** Story 13: a run's kind on the attached pipeline, and the prompt the host gets (`''`: the lead alone, a start chip). */
export interface AssistantRunStart {
	readonly mode?: AssistantMode;
	readonly prompt?: string;
	/** Story 72: a change run that applies this report (Fix from the report), on its pipeline rather than the attachment's. */
	readonly fix?: FixTarget;
}

/** Story 8.12: how an Undo ended. */
export type AssistantUndoOutcome = 'undone' | 'cancelled' | 'none';

/**
 * Story 6 (manual check): the most bytes of before-the-turn copies a conversation keeps for viewing (after
 * Keep); past it the oldest settled turns' copies go, and their rows are text again.
 */
export const MAX_KEPT_COPY_BYTES = 20 * 1024 * 1024;
/** Story 6 (manual check): the `rpcn-assistant-before:` path segment of a kept turn's copy from after it. */
const AFTER_SEGMENT = 'after';

/** Story 9: how long after the last active-editor change the stage is looked up again. */
export const STAGE_REFRESH_MS = 300;

/** Story 8.7: Show problems' command (the Problems view). */
export const SHOW_PROBLEMS_COMMAND = 'workbench.actions.view.problems';

/** Story 8.7: one lint round of an Author turn: its step, the file it lints (absolute; `''`: none named), and its outcome once it ended. */
interface LintRound {
	readonly stepId: string;
	readonly file: string;
	outcome: LintOutcome | undefined;
}

/** Story 8.12: the scheme of a file's copy from before a turn (the left side of its diff, read-only). */
export const BEFORE_SCHEME = 'rpcn-assistant-before';
/** Story 14: the scheme of a file with a pending diff card's hunk applied (the right side of Open diff, read-only). */
export const PENDING_SCHEME = 'rpcn-assistant-pending';

/** What a test may replace (story 8.12): Undo's question, an info message, opening a link, the clipboard. */
export interface AssistantViewUi {
	/** Undo over later edits: `true` to go on. */
	confirmUndo(message: string): Thenable<boolean>;
	info(message: string): Thenable<unknown>;
	/** Story 13: Ask RPCN Assistant on a file that is no pipeline. */
	warn(message: string): Thenable<unknown>;
	openExternal(uri: vscode.Uri): Thenable<boolean>;
	/** Manual check 3: puts text on the clipboard (the webview's own clipboard does not work in the view). */
	writeClipboard(text: string): Thenable<void>;
}

/** Story 8.12: what a reply's link opens: an http(s) page, a file in the workspace, or nothing. */
export type LinkTarget = { readonly kind: 'external'; readonly url: string } | { readonly kind: 'file'; readonly path: string } | undefined;

/** Story 8.12: a reply link's target. Only `http(s)` URLs and paths inside the workspace (relative or absolute, a `#…` dropped); anything else none. */
export function linkTarget(href: string, workspace: string | undefined): LinkTarget {
	const h = href.trim();
	if (/^https?:\/\//i.test(h)) {
		try {
			const url = new URL(h);
			return url.protocol === 'http:' || url.protocol === 'https:' ? { kind: 'external', url: url.toString() } : undefined;
		} catch {
			return undefined;
		}
	}
	if (!workspace || h === '' || /^[a-z][a-z0-9+.-]*:/i.test(h) || h.startsWith('//')) {
		return undefined;
	}
	let file = h.replace(/[#?].*$/, '');
	try {
		file = decodeURIComponent(file);
	} catch {
		return undefined;
	}
	if (file === '') {
		return undefined;
	}
	const abs = path.resolve(workspace, file);
	return isInside(workspace, abs) && abs !== path.resolve(workspace) ? { kind: 'file', path: abs } : undefined;
}

/** Story 8.12: a snapshot from before a turn's first write to a file (`before` `null`: it did not exist). */
export interface TurnSnapshot {
	readonly before: string | null;
	readonly tooLarge: boolean;
}

/** Story 8.12: a file a turn changed, as its row shows it, with what Undo needs. */
export interface TurnFile extends Omit<AssistantFileView, 'viewable'> {
	readonly abs: string;
	readonly before: string | null;
	/** Its content when the turn ended (`null`: gone). */
	readonly after: string | null;
}

/**
 * Story 8.12: a turn's file rows: each snapshotted file whose content now differs (a file over 1 MB: when
 * the turn wrote it), in the order first written. `read` gives a file's content now (`null`: none).
 */
export function turnFiles(
	snapshots: ReadonlyMap<string, TurnSnapshot>, written: ReadonlySet<string>, workspace: string, read: (abs: string) => string | null,
	sizeOf: (abs: string) => number | null = fileSize,
): TurnFile[] {
	const files: TurnFile[] = [];
	for (const [abs, snap] of snapshots) {
		const rel = relativePosix(workspace, abs);
		if (snap.tooLarge) {
			if (written.has(abs)) {
				files.push({ abs, path: rel, before: null, after: null, added: 0, removed: 0, created: false, tooLarge: true });
			}
			continue;
		}
		// Over 1 MB after the turn (created or grown that big): no content kept, so no diff and no undo.
		const size = sizeOf(abs);
		if (size !== null && size > SNAPSHOT_MAX_BYTES) {
			files.push({ abs, path: rel, before: null, after: null, added: 0, removed: 0, created: snap.before === null, tooLarge: true });
			continue;
		}
		const after = read(abs);
		if (after !== snap.before) {
			const { added, removed } = lineDiff(snap.before, after);
			files.push({ abs, path: rel, before: snap.before, after, added, removed, created: snap.before === null, tooLarge: false });
		}
	}
	return files;
}

/** A file's size (`null`: no file). */
function fileSize(file: string): number | null {
	try {
		return fs.statSync(file).size;
	} catch {
		return null;
	}
}

/**
 * Story 8.12: the topmost folder of `file`'s path below `workspace` that does not exist yet (the folder
 * a write of `file` would create), or `undefined` when its folder exists.
 */
export function firstMissingFolder(workspace: string, file: string): string | undefined {
	const parts = path.relative(workspace, path.dirname(file)).split(path.sep).filter((p) => p !== '' && p !== '.');
	let dir = workspace;
	for (const part of parts) {
		dir = path.join(dir, part);
		if (!fs.existsSync(dir)) {
			return dir;
		}
	}
	return undefined;
}

/** Story 8.12: removes `dir` and the folders in it, bottom-up, only where they hold no file; whether `dir` went. */
export function removeEmptyFolders(dir: string): boolean {
	let entries: fs.Dirent[];
	try {
		entries = fs.readdirSync(dir, { withFileTypes: true });
	} catch {
		return false;
	}
	let empty = true;
	for (const e of entries) {
		if (!(e.isDirectory() && !e.isSymbolicLink() && removeEmptyFolders(path.join(dir, e.name)))) {
			empty = false;
		}
	}
	if (!empty) {
		return false;
	}
	try {
		fs.rmdirSync(dir);
		return true;
	} catch {
		return false;
	}
}

function readText(file: string): string | null {
	try {
		return fs.readFileSync(file, 'utf8');
	} catch {
		return null;
	}
}

/** Story 13: a file's bytes (`null`: unreadable). */
function readBytes(file: string): Buffer | null {
	try {
		return fs.readFileSync(file);
	} catch {
		return null;
	}
}

/** Story 9: a pipeline's file name: `.yaml`/`.yml`, not a test cases (`_benthos_test`) or resources file. */
export function isPipelineFileName(name: string): boolean {
	return /^[^.].*\.ya?ml$/.test(name) && !/_benthos_test\.ya?ml$/.test(name) && !/\.resources\.ya?ml$/.test(name);
}

/** Epic 9, story 2: whether a turn runs rpcn-test on a pipeline (`/test`, `/unittests`). */
function isTestCommand(command: AssistantCommand): boolean {
	return command === 'test' || command === 'unittests';
}

/** Epic 9, story 2: the pipeline's test file, when it is on disk (`<dir>/<name>_benthos_test.<its extension>`). */
export function existingTestFile(pipeline: string | undefined): string | undefined {
	const file = pipeline ? testFileOf(pipeline) : undefined;
	try {
		return file && fs.statSync(file).isFile() ? file : undefined;
	} catch {
		return undefined;
	}
}

/** Epic 9, story 2: Write unit tests' and `/unittests`' words for a pipeline whose test file is there; `null`: none there. */
export function existingTestsHint(pipeline: string | undefined): string | null {
	const file = existingTestFile(pipeline);
	return file ? existingTestsText(path.basename(file)) : null;
}

/** Story 9: a pipeline's test report (`<dir>/<name>.test-report.md` for `<dir>/<name>.yaml`/`.yml`). */
export function reportOfPipeline(pipeline: string): string {
	return path.join(path.dirname(path.resolve(pipeline)), `${path.basename(pipeline).replace(/\.ya?ml$/, '')}.test-report.md`);
}

/** Story 73: rpcn-test's `samples@1` file beside a pipeline (`<dir>/<name>.samples.json`). */
export function testSamplesOfPipeline(pipeline: string): string {
	return path.join(path.dirname(path.resolve(pipeline)), legacySamplesFileName(path.basename(pipeline)));
}

/** Story 73: whether the pipeline's `samples@1` file is there, valid and has a mapping (the report card's Add test samples to Test mapping). */
export function hasTestSamples(pipeline: string | undefined): boolean {
	if (!pipeline) {
		return false;
	}
	const text = readText(testSamplesOfPipeline(pipeline));
	const parsed = text === null ? undefined : parseTestSamples(text);
	return parsed !== undefined && parsed.mappings.size > 0;
}

/**
 * Story 14 (BUILD_EXISTING): whether `/build` on a note whose pipeline is `pipeline` is turned away for `/change`: the
 * pipeline exists. Story 72: always, whatever its test report says (a failed report is fixed with Fix from the
 * report, never by `/build`: story 9's REPORT_APPLY is gone).
 */
export function pipelineExistsForBuild(pipeline: string | undefined): boolean {
	return pipeline !== undefined && fs.existsSync(pipeline);
}

/** Story 72: one entry of Fix from the report's pick: every item (`item` absent), or one. */
export interface FixPickItem extends vscode.QuickPickItem {
	readonly item?: ProposedChangeItem;
}

/** Story 72: Fix from the report's target: the report and its pipeline (absolute), and the item picked (absent: all). */
interface FixTarget {
	readonly report: string;
	readonly pipeline: string;
	readonly item?: ProposedChangeItem;
}

/** Story 72: how Fix from the report ended: the run's outcome, the pick cancelled, or off (nothing to fix). */
export type FixOutcome = AssistantRunOutcome | 'cancelled';

/** Story 72: the command the editor's Fix from the report lens and status pick item run (a pipeline's URI). */
export const FIX_FROM_REPORT_COMMAND = 'redpandaConnect.assistant.fixFromReport';

/** Story 9: the pipeline beside a note (`<name>.yaml`, else `<name>.yml`), when one exists. */
export function pipelineOfNote(note: string): string | undefined {
	const base = path.join(path.dirname(note), noteName(note));
	return [`${base}.yaml`, `${base}.yml`].find((f) => fs.existsSync(f));
}

/** Manual check (8.3): the id of a turn's "N earlier steps not shown" line. */
const DROPPED_STEP_ID = 'dropped';

/** Story 8.5: the tools whose approval card's detail is a path. */
const WRITE_TOOL_NAMES: ReadonlySet<string> = new Set(['Write', 'Edit', 'MultiEdit', 'NotebookEdit']);

/** Manual check (8.3): an approval's outcome on its step, and what the card asked about (unmasked; none: no card). */
interface StepDecision {
	readonly approval: AssistantStepApproval;
	readonly detail: string | undefined;
}

/** Story 8.5: an open approval, as the view keeps it until it is decided or withdrawn (its texts unmasked). */
interface OpenApproval {
	readonly turn: Turn;
	readonly summary: string;
	readonly detail: string | undefined;
	readonly sessionKey: string | null;
	readonly stepId: string | undefined;
	readonly tool: string;
	/** Story 14: a change turn's Edit of an existing file: its hunk, its file (absolute) and its card's number. */
	readonly edit?: { readonly hunk: AssistantEdit; readonly file: string; readonly index: number };
}

/** Story 8.12: one turn, as the view keeps it. */
interface Turn {
	readonly id: string;
	readonly command: AssistantCommand;
	readonly text: string;
	readonly skill: string;
	/** Manual check (8.3): the model setting when the run started (what the host was given); never changed after. */
	readonly model: string;
	readonly workspace: string;
	steps: AssistantStepView[];
	reply: string;
	readonly snapshots: Map<string, TurnSnapshot>;
	readonly written: Set<string>;
	/** The folders the turn's writes created (the topmost new one of each), for Undo to remove when empty. */
	readonly createdFolders: Set<string>;
	/** Story 6 (manual check): the files' copies from before the turn are kept, for viewing their diffs (not after Undo or the cap). */
	copiesKept: boolean;
	/** Manual check 2: the approvals decided, by the step (tool call) they were for (story 8.5: or allowed by the session memory). */
	readonly decisions: Map<string, StepDecision>;
	/** Manual check (8.3): how many step rows the cap dropped. */
	droppedSteps: number;
	/** Manual check 4: when the run began and ended (`now()`), the time waited on the user, and since when it waits. */
	startedAt: number;
	endedAt: number | undefined;
	waitedMs: number;
	waitingSince: number | undefined;
	/** When each running step began. */
	readonly stepStarts: Map<string, number>;
	files: TurnFile[];
	review: AssistantReview;
	noteFile: string | undefined;
	note: AssistantNoteView | null;
	/** Story 6: the note's open decisions, read with it (unmasked). */
	noteDecisions: readonly OpenDecision[];
	/** Story 6: whether the note holds a blocking decision (`hasBlockingDecision`). */
	noteBlocking: boolean;
	/** Story 8.7: an Author turn's lint rounds, in order. */
	readonly lintRounds: LintRound[];
	/** Story 8.7: the Deviations rows an Author turn added to its note (unmasked; `null`: none read yet, or not an Author turn). */
	deviations: readonly DeviationRow[] | null;
	/** Story 8.7: the pipeline an Author turn linted last (absolute), for Open pipeline and Open graph. */
	pipelineFile: string | undefined;
	/** Story 8.7: the last lint round's first error when the turn ended still failing after 3 revisions; else `null`. */
	lintFailing: string | null;
	/** Story 8.7: the pipeline's graph was not opened because the user hid it (the turn offers Open graph). */
	graphHidden: boolean;
	/** Story 9: an Author turn's last lint round was clean (with `lintFailing` `null`: Test the pipeline). */
	lintClean: boolean;
	/** Story 9: the pipeline a test turn tests (absolute). */
	testPipeline: string | undefined;
	/** Epic 9, story 2: a `/unittests` turn's pipeline had its test file as the turn started (rpcn-test only runs it). */
	testFileExisted: boolean;
	/** Story 13: a describe or explain turn on the attached pipeline (`undefined`: neither). */
	readonly mode: AssistantMode | undefined;
	/** Story 13: a describe turn's pipeline (absolute) and its bytes as the turn started (`null`: unreadable). */
	describedPipeline: string | undefined;
	describedBefore: Buffer | null;
	/** Story 13: the described pipeline is byte-identical after the turn (its "unchanged" row). */
	pipelineUnchanged: boolean;
	/** Story 14: a change turn's diff cards so far, and how many the user skipped. */
	editCards: number;
	skippedEdits: number;
	/** Story 9: the test report a test turn wrote (absolute), and what it says, read from disk (`null`: none, or gone). */
	reportFile: string | undefined;
	report: TestReportSummary | null;
	/** Story 72: a change turn that applied this test report (absolute; Fix from the report): its `/test` chip is Test again. */
	fixReport: string | undefined;
	outcome: AssistantOutcome;
	notice: string | null;
	/** The masked view (without its times), until the turn changes. */
	view: Omit<AssistantTurnView, 'elapsedMs' | 'waitingMs' | 'approvals'> | undefined;
}

export interface AssistantViewOptions {
	readonly extensionUri: vscode.Uri;
	readonly storageDir: string;
	readonly log: (line: string) => void;
	readonly access: AssistantAccess;
	readonly binaryState: () => BinaryState;
	/** Fires when the binary state may have changed. */
	readonly onBinaryChange: vscode.Event<unknown>;
	readonly hostFactory: AssistantHostFactory;
	/** Review 7: whether `uv` is on the PATH (default: looked up on `PATH` at each check). */
	readonly uvAvailable?: () => boolean;
	/**
	 * Story 8.2: the assistant runtime. Review 4: looked up when the view loads or becomes visible, a run
	 * starts, an install or removal ends, or a test's access changes.
	 */
	readonly runtime: AssistantRuntime;
	/** Story 8.7: whether the user hid a file's graph (Hide graph); absent: none hidden. */
	readonly graphHidden?: (uri: vscode.Uri) => boolean;
	/** Story 10: the downloaded skills (`skillsSource: latest`'s copy); absent: none is ever there. */
	readonly skills?: Pick<AssistantSkills, 'latestCopy' | 'onDidChange' | 'recordUse'>;
	/** Story 73: adds the `samples@1` inputs beside a pipeline to its mappings' Test mapping samples; absent: no such action. */
	readonly addTestSamples?: (pipeline: vscode.Uri) => Promise<unknown>;
	/** Epic 9, story 2: runs a test file in the Testing view (the tests adapter's `runFile`); absent: no Show in Testing view. */
	readonly unitTests?: { readonly runFile: (testFile: vscode.Uri) => Promise<unknown> };
	/** Story 8.8: the read-only feature tools' data (`assistantFeatures`); absent: those tools are not offered. */
	readonly features?: FeatureData;
}

/** Test seam: the access, plus the binary state and the workspace folder a request sees (`null`: back to the real one). */
export interface AssistantTestAccess extends AssistantAccessOverrides {
	readonly binary?: BinaryState | null;
	readonly workspace?: string | null;
	/** Review 7: whether `uv` is found. */
	readonly uv?: boolean | null;
}

/** Story 8.2: the skills copy a run uses. Story 10: or the latest copy downloaded from GitHub, with its commit. */
export type SkillsCopy =
	| { readonly kind: 'bundled' | 'local'; readonly dir: string }
	| { readonly kind: 'latest'; readonly dir: string; readonly sha: string; readonly date: string };

/** Story 8.2: what a `skillsPath` value gives: a copy, or why it is no checkout to use (`badSkillsPath`). */
export type SkillsChoice = SkillsCopy | { readonly kind: 'bad'; readonly problem: SkillsPathProblem };

/** The files a `skillsPath` folder must hold to count as an `rpcn-skills` checkout (review 7; story 10: `skillsDownload.ts`'s). */
export { SKILLS_CHECKOUT_FILES };

/** Story 10: `redpandaConnect.assistant.skillsSource`. */
export type SkillsSource = 'bundled' | 'latest' | 'path';

/**
 * Story 10: the skills source from the setting's user value (its `inspect`; an application setting: a workspace
 * value is never read) and `skillsPath`: a value set wins (an unknown one is `bundled`); unset, a non-empty
 * `skillsPath` is `path` (an old setup), else `bundled`.
 */
export function skillsSourceOf(inspected: { readonly globalValue?: unknown } | undefined, skillsPath: unknown): SkillsSource {
	const set = inspected?.globalValue;
	if (set === undefined) {
		return typeof skillsPath === 'string' && skillsPath.trim() !== '' ? 'path' : 'bundled';
	}
	return set === 'latest' || set === 'path' ? set : 'bundled';
}

function isFile(file: string): boolean {
	try {
		return fs.statSync(file).isFile();
	} catch {
		return false;
	}
}

/**
 * Story 8.2: the skills copy for a `skillsPath` value. Anything but a non-empty string (review 8): the
 * bundled copy. Otherwise `~` or a leading `~/` expands to the home folder (nothing else does); the path
 * must be absolute, an existing folder, hold `SKILLS_CHECKOUT_FILES`, and (review 1) be neither the
 * workspace folder, nor inside it, nor contain it: the agent may write in the workspace, and the copy's
 * scripts run without asking.
 */
export function skillsCopy(setting: unknown, bundled: string, workspaces: string | undefined | readonly string[], home: string = os.homedir()): Exclude<SkillsChoice, { kind: 'latest' }> {
	const value = typeof setting === 'string' ? setting.trim() : '';
	if (!value) {
		return { kind: 'bundled', dir: bundled };
	}
	const expanded = value === '~' ? home : /^~[\\/]/.test(value) ? path.join(home, value.slice(2)) : value;
	if (!path.isAbsolute(expanded)) {
		return { kind: 'bad', problem: 'notAbsolute' };
	}
	const dir = path.resolve(expanded);
	let folder = false;
	try {
		folder = fs.statSync(dir).isDirectory();
	} catch {
		folder = false;
	}
	if (!folder) {
		return { kind: 'bad', problem: 'notFound' };
	}
	if (!SKILLS_CHECKOUT_FILES.every((f) => isFile(path.join(dir, f)))) {
		return { kind: 'bad', problem: 'notCheckout' };
	}
	const folders = typeof workspaces === 'string' ? [workspaces] : workspaces ?? [];
	if (folders.some((workspace) => isInside(workspace, dir) || isInside(dir, workspace))) {
		return { kind: 'bad', problem: 'inWorkspace' };
	}
	return { kind: 'local', dir };
}

/**
 * Review 14: `text` with the home folder replaced by `~` only where it is a whole path prefix: followed by a
 * path separator, or at the end of the text or a word (`/home/u2` is not `/home/u`'s).
 */
export function maskHome(text: string, homes: readonly string[]): string {
	let out = text;
	for (const home of [...new Set(homes)].filter((h) => h.length > 1).sort((a, b) => b.length - a.length)) {
		const escaped = home.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
		out = out.replace(new RegExp(`${escaped}(?=[\\\\/]|$|[\\s"'\`,;:)\\]}])`, 'g'), '~');
	}
	return out;
}

/** The bundled skills copy (`assets/rpcn-skills`, story 8.1). */
export function bundledSkillsDir(extensionUri: vscode.Uri): string {
	return path.join(extensionUri.fsPath, 'assets', 'rpcn-skills');
}

export class AssistantView implements vscode.WebviewViewProvider, vscode.Disposable {
	ui: AssistantViewUi = {
		confirmUndo: async (message) => (await vscode.window.showWarningMessage(message, { modal: true }, 'Undo')) === 'Undo',
		info: (message) => vscode.window.showInformationMessage(message),
		warn: (message) => vscode.window.showWarningMessage(message),
		openExternal: (uri) => vscode.env.openExternal(uri),
		writeClipboard: (text) => vscode.env.clipboard.writeText(text),
	};
	/** The last messages posted to the webview, in order (test seam). */
	readonly posted: AssistantHostMessage[] = [];
	/** How many runs started (test seam: "nothing starts"). */
	runsStarted = 0;
	/** Review 8, test seam: the idle timeout handed to each run's host (`undefined`: the host's 5 minutes). */
	idleTimeoutMs: number | undefined;
	/** Manual check 4: the monotonic clock turns and steps are timed with (a test's seam). */
	now: () => number = () => performance.now();
	/** Review 2: a run is claimed (from the first line of `run`, before any await) until it ends. */
	private claimed = false;
	/** Story 8.12: the claimed run, until it ends (New conversation waits for it). */
	private going: Promise<AssistantRunOutcome> | undefined;
	private view: vscode.WebviewView | undefined;
	private ready = false;
	private viewSubscriptions: vscode.Disposable[] = [];
	private readonly subscriptions: vscode.Disposable[] = [];
	private readonly changed = new vscode.EventEmitter<void>();
	readonly onDidChange = this.changed.event;
	private readonly beforeChanged = new vscode.EventEmitter<vscode.Uri>();
	private factory: AssistantHostFactory;
	private host: AssistantHost | undefined;
	private testBinary: BinaryState | undefined;
	private testWorkspace: string | undefined;
	private testUv: boolean | undefined;
	/** Review 3: a run's host found the runtime gone after the view's check passed (until the next lookup). */
	private hostRuntimeGone = false;
	private status: AssistantStatus = 'idle';
	/** Story 8.12: the conversation, oldest first. */
	private turns: Turn[] = [];
	private turnSeq = 0;
	private stepSeq = 0;
	/** The turn of the run going now. */
	private current: Turn | undefined;
	/** Review 5: the open questions and approvals by id, oldest first (the oldest question's cards are shown). */
	private readonly openQuestions = new Map<string, readonly AssistantQuestion[]>();
	private readonly openApprovals = new Map<string, OpenApproval>();
	/**
	 * Story 8.5: the session memory: the keys (shell keys, write tool names) the user allowed for this
	 * session. In memory only, for the window's life: New conversation keeps it; a reload empties it.
	 */
	private readonly sessionApprovals = new Set<string>();
	private error: string | null = null;
	/** Story 6: the conversation's agent session (the host's `session` event), resumed by each later Send. */
	private sessionId: string | undefined;
	/** Story 6: earlier sessions of this conversation a resume replaced (deleted once the run ends). */
	private readonly retiredSessions = new Set<string>();
	/** Story 6: the note the workspace's files give the stage (`findStageNote`), as last looked up. */
	private diskNote: string | undefined;
	private stageLookedUp = false;
	/** Story 6: the stage as last computed (`computeStage`). */
	private stageCache: {
		readonly stage: AssistantStageView; readonly buildHint: string | null; readonly testHint: string | null; readonly unitTestsNote: string | null; readonly folder: string | undefined;
	} = {
		stage: NO_STAGE, buildHint: NO_NOTE_BUILD_HINT, testHint: NO_PIPELINE_TEST_HINT, unitTestsNote: null, folder: undefined,
	};
	private stageSeq = 0;
	/** The latest stage lookup (`refreshStage`); an overtaken one waits for it. */
	private stageLookup: Promise<void> = Promise.resolve();
	/** Story 10: `skillsKey` of the last state posted. */
	private postedSkills: string | undefined;
	/** Story 13: the attached pipeline (absolute), its start chips' turn (no run on it yet), and one asked for while a run went. */
	private attachment: string | undefined;
	private attachmentFresh = false;
	private pendingAttachment: string | undefined;
	/** Story 14: Open diff's right sides, by approval id (dropped as the run ends). */
	private readonly pendingContents = new Map<string, string>();

	constructor(private readonly options: AssistantViewOptions) {
		this.factory = options.hostFactory;
		// Story 6: a window that starts deletes the sessions of the windows that have gone (never resumed).
		this.deleteStaleSessions();
		// Story 9: and their agent temporary folders (`tmp/<pid>`).
		try {
			removeStaleAgentTmps(options.storageDir);
		} catch (err) {
			options.log(`Assistant: could not remove old temporary folders: ${this.mask(errorText(err))}`);
		}
		this.subscriptions.push(
			this.changed,
			this.beforeChanged,
			options.access.onDidChange(() => {
				// The mask may have changed: every turn is masked again.
				this.turns.forEach((t) => (t.view = undefined));
				this.post();
			}),
			// Any lookup of the runtime (an install or removal ending among them) replaces what a run's host found.
			options.runtime.onDidChange(() => {
				this.hostRuntimeGone = false;
				this.post();
			}),
			options.onBinaryChange(() => this.post()),
			// Story 10: a downloaded copy swapped in (or its record changed).
			...(options.skills ? [options.skills.onDidChange(() => this.post())] : []),
			vscode.workspace.onDidChangeWorkspaceFolders(() => this.post()),
			// Story 9: the active editor's pipeline is `/test`'s: the stage is looked up again (debounced, only while the view shows).
			vscode.window.onDidChangeActiveTextEditor(() => this.scheduleStageRefresh()),
		);
	}

	register(): vscode.Disposable[] {
		return [
			vscode.window.registerWebviewViewProvider(ASSISTANT_VIEW_ID, this),
			vscode.commands.registerCommand(RUN_ASSISTANT_COMMAND, async (request?: unknown) => {
				await vscode.commands.executeCommand(`${ASSISTANT_VIEW_ID}.focus`);
				// Review 23: the webview's limit too.
				return typeof request === 'string' && request.length <= MAX_REQUEST_CHARS ? this.run(request) : 'empty';
			}),
			// Story 13: Ask RPCN Assistant (the editor title and the Explorer pass the file; the graph its own).
			vscode.commands.registerCommand(ASK_ASSISTANT_COMMAND, (target?: unknown) => this.askAbout(target)),
			// Story 72: the editor's Fix from the report (design links' lens and status pick item pass the pipeline).
			vscode.commands.registerCommand(FIX_FROM_REPORT_COMMAND, (pipeline?: unknown) => this.fixFromReportOf(pipeline)),
			// Story 8.12: the left side of a file row's diff (the copy from before the turn; empty for a new file).
			vscode.workspace.registerTextDocumentContentProvider(BEFORE_SCHEME, {
				onDidChange: this.beforeChanged.event,
				provideTextDocumentContent: (uri) => this.beforeContent(uri),
			}),
			// Story 14: the right side of a diff card's Open diff (the file with its hunk applied).
			vscode.workspace.registerTextDocumentContentProvider(PENDING_SCHEME, {
				onDidChange: this.beforeChanged.event,
				provideTextDocumentContent: (uri) => this.pendingContent(uri.path.split('/')[1] ?? '') ?? this.pendingFileText(uri),
			}),
		];
	}

	dispose(): void {
		if (this.stageTimer) {
			clearTimeout(this.stageTimer);
			this.stageTimer = undefined;
		}
		this.host?.cancel();
		// Story 6: the window goes: its conversation's session goes with it. The record stays: the cancelled
		// agent may still write the transcript, and the next window start deletes what it wrote.
		this.forgetSession(true);
		this.viewSubscriptions.forEach((s) => s.dispose());
		this.subscriptions.forEach((s) => s.dispose());
	}

	/** Test seam: the factory each run's host is made with (`undefined`: the Agent SDK's). */
	setHostFactory(factory: AssistantHostFactory | undefined): void {
		this.factory = factory ?? this.options.hostFactory;
	}

	/** Test seam: see `AssistantTestAccess`. */
	async setAccessForTest(next: AssistantTestAccess): Promise<void> {
		if (next.binary !== undefined) {
			this.testBinary = next.binary ?? undefined;
		}
		if (next.workspace !== undefined) {
			this.testWorkspace = next.workspace ?? undefined;
		}
		if (next.uv !== undefined) {
			this.testUv = next.uv ?? undefined;
		}
		this.lookUp();
		await this.options.access.setAccessForTest(next);
		this.post();
	}

	/**
	 * Story 13: Ask RPCN Assistant on `target` (a file URI; absent: the active editor's file): a pipeline (its
	 * name and its text, `isPipelineFileName` and `isRedpandaConnectConfig`) is attached and the view focused;
	 * while a run goes it is attached once the run ends. Anything else: a warning, and no attachment.
	 */
	async askAbout(target?: unknown): Promise<AssistantAskOutcome> {
		const uri = target instanceof vscode.Uri ? target : vscode.window.activeTextEditor?.document.uri;
		if (!uri) {
			return 'none';
		}
		const name = path.posix.basename(uri.path);
		// An untitled editor has no file to describe: save it first (it may well be a pipeline).
		if (uri.scheme === 'untitled') {
			this.options.log(`Assistant: ${this.mask(name)} is not saved; nothing attached.`);
			void this.ui.warn(SAVE_FIRST_TEXT);
			return 'unsaved';
		}
		const open = vscode.workspace.textDocuments.find((d) => d.uri.toString() === uri.toString());
		const text = uri.scheme === 'file' ? (open ? open.getText() : readText(uri.fsPath)) : null;
		if (uri.scheme !== 'file' || text === null || !isPipelineFileName(name) || !isRedpandaConnectConfig(text)) {
			this.options.log(`Assistant: ${this.mask(name)} is not a pipeline; nothing attached.`);
			void this.ui.warn(this.mask(notPipelineText(name)));
			return 'notPipeline';
		}
		await vscode.commands.executeCommand(`${ASSISTANT_VIEW_ID}.focus`);
		if (this.claimed) {
			// The existing busy rule: the attachment changes only after the run.
			this.pendingAttachment = uri.fsPath;
			this.options.log(`Assistant: ${this.mask(name)} is attached once the run ends.`);
			return 'queued';
		}
		this.attach(uri.fsPath);
		return 'attached';
	}

	/** Story 13: `file` attached: its start chips, and the stage from its files. */
	private attach(file: string): void {
		this.attachment = file;
		this.attachmentFresh = true;
		this.pendingAttachment = undefined;
		this.options.log(`Assistant: ${this.mask(path.basename(file))} attached.`);
		this.computeStage();
		this.post();
	}

	/** Story 13: the attachment chip's ×; nothing while a run goes. */
	detach(): boolean {
		if (this.claimed || this.attachment === undefined) {
			return false;
		}
		this.attachment = undefined;
		this.attachmentFresh = false;
		this.options.log('Assistant: the pipeline was detached.');
		this.computeStage();
		this.post();
		void this.refreshStage();
		return true;
	}

	/** Story 13, test seam: the attached pipeline (absolute; `undefined`: none). */
	get attached(): string | undefined {
		return this.attachment;
	}

	/** Story 13: why a describe or explain run on the attachment cannot start (none on disk, outside the folder); `null`: it can. */
	private attachHint(): string | null {
		const file = this.attachment;
		if (!file) {
			return null;
		}
		if (!fs.existsSync(file)) {
			return ATTACHMENT_GONE_HINT;
		}
		const workspace = this.workspaceFolder();
		return workspace && isInside(workspace, file) ? null : ATTACHMENT_OUTSIDE_HINT;
	}

	/** Story 13: the attachment as posted (masked): workspace-relative inside the folder, else its path. */
	private attachmentView(): AssistantAttachmentView | null {
		const file = this.attachment;
		if (!file) {
			return null;
		}
		const workspace = this.workspaceFolder();
		const shown = workspace && isInside(workspace, file) ? relativePosix(workspace, file) : file;
		const hint = this.attachHint();
		return { file: this.mask(shown), name: this.mask(path.basename(file)), hint: hint === null ? null : this.mask(hint) };
	}

	/** Story 13: the start chips while no run went on the attachment (none while a run goes). */
	private startChips(): AssistantStartChipView[] {
		if (!this.attachment || !this.attachmentFresh || this.claimed) {
			return [];
		}
		const hint = this.attachHint();
		const testHint = this.testHintOf(this.attachment);
		const hints: Readonly<Record<AssistantStartChipId, string | null>> = { describe: hint, explain: hint, change: hint, test: testHint, unittests: testHint };
		// Epic 9, story 2: Write unit tests on a pipeline with its test file stays on, and says rpcn-test only runs it.
		const words = (id: AssistantStartChipId) => hints[id] ?? (id === 'unittests' ? existingTestsHint(this.attachment) : null);
		return START_CHIP_IDS.map((id) => ({ id, label: START_CHIP_LABELS[id], enabled: hints[id] === null, hint: ((w) => (w === null ? null : this.mask(w)))(words(id)) }));
	}

	/**
	 * Story 13: a start chip: Describe (a describe run), Explain (an explain run), Test (`/test` on the attachment;
	 * epic 9 story 2: Write unit tests, `/unittests` on it).
	 * Story 14: Change it… needs the request typed (the webview puts `/change ` in the composer): nothing runs.
	 */
	async startChip(chip: AssistantStartChipId): Promise<AssistantRunOutcome> {
		if (!this.attachment) {
			return 'disabled';
		}
		if (chip === 'change') {
			return 'empty';
		}
		return chip === 'test' ? this.run('/test', 'test') : chip === 'unittests' ? this.run('/unittests', 'unittests')
			: this.run(START_CHIP_LABELS[chip], 'design', undefined, { mode: chip, prompt: '' });
	}

	get visible(): boolean {
		return this.view?.visible === true;
	}

	/** Whether a run is going. */
	get running(): boolean {
		return this.host !== undefined;
	}

	private uvFound(): boolean {
		return this.testUv ?? (this.options.uvAvailable ? this.options.uvAvailable() : findOnPath('uv', process.env.PATH) !== undefined);
	}

	private binary(): BinaryState {
		return this.testBinary ?? this.options.binaryState();
	}

	/** Every workspace folder on disk (the test seam's folder too): `skillsPath` may be in or around none of them. */
	private workspaceFolders(): string[] {
		const folders = (vscode.workspace.workspaceFolders ?? []).filter((f) => f.uri.scheme === 'file').map((f) => f.uri.fsPath);
		return this.testWorkspace ? [this.testWorkspace, ...folders] : folders;
	}

	private workspaceFolder(): string | undefined {
		return this.testWorkspace ?? vscode.workspace.workspaceFolders?.find((f) => f.uri.scheme === 'file')?.uri.fsPath;
	}

	/** Story 8.2, review 4: looks the runtime up again (clears a host's `runtimeMissing`). */
	private lookUp(): RuntimeView {
		this.hostRuntimeGone = false;
		this.options.runtime.refresh();
		return this.runtime();
	}

	/** Story 8.2: the runtime, as last looked up (or as a run's host found it). */
	runtime(): RuntimeView {
		const view = this.options.runtime.view();
		return this.hostRuntimeGone && view.kind === 'installed' ? { kind: 'missing', platform: view.platform } : view;
	}

	/**
	 * Story 8.2: the skills copy a run uses, or why `skillsPath` gives none. Story 10: from `skillsSource`: the
	 * bundled copy, the downloaded one (`noDownload` without a valid one), or `skillsPath`'s (empty: `notFound`).
	 */
	skills(): SkillsChoice {
		const config = vscode.workspace.getConfiguration('redpandaConnect.assistant');
		const skillsPath = config.get<unknown>('skillsPath');
		const bundled = bundledSkillsDir(this.options.extensionUri);
		switch (skillsSourceOf(config.inspect('skillsSource'), skillsPath)) {
			case 'latest': {
				const copy = this.options.skills?.latestCopy();
				return copy ? { kind: 'latest', dir: copy.dir, sha: copy.sha, date: copy.date } : { kind: 'bad', problem: 'noDownload' };
			}
			case 'path':
				return typeof skillsPath === 'string' && skillsPath.trim() !== '' ? skillsCopy(skillsPath, bundled, this.workspaceFolders()) : { kind: 'bad', problem: 'notFound' };
			default:
				return { kind: 'bundled', dir: bundled };
		}
	}

	/** Story 10: the binary state a request sees (the test seam's too). */
	currentBinary(): BinaryState {
		return this.binary();
	}

	/** Whether a request can start now, and if not, why. */
	accessState(): AccessState {
		return this.access().state;
	}

	private access(): { readonly state: AccessState; readonly runtime: RuntimeView; readonly skills: SkillsChoice } {
		const runtime = this.runtime();
		const skills = this.skills();
		const state: AccessState = runtime.kind === 'unavailable' ? 'unavailable'
			: runtime.kind === 'installing' ? 'runtimeInstalling'
				: runtime.kind === 'failed' ? 'runtimeFailed'
					: runtime.kind === 'outdated' ? 'runtimeOutdated'
						: runtime.kind === 'missing' ? 'runtimeMissing'
							: skills.kind === 'bad' ? 'badSkillsPath' : this.accessRest();
		return { state, runtime, skills };
	}

	private accessRest(): AccessState {
		const settings = this.options.access.settings();
		if (!this.options.access.hasKey) {
			return 'noAccess';
		}
		if (!usableBaseUrl(settings.baseUrl)) {
			return 'badBaseUrl';
		}
		if (!this.options.access.keyMatchesBaseUrl) {
			return 'baseUrlChanged';
		}
		// Story 8.3: the failure held (key refused and model not allowed block; unreachable does not).
		const failure = this.options.access.failure;
		if (failure?.kind === 'keyRefused' || failure?.kind === 'modelNotAllowed') {
			return failure.kind;
		}
		if (this.binary().kind !== 'ok') {
			return 'noBinary';
		}
		if (!this.uvFound()) {
			return 'noUv';
		}
		if (!this.workspaceFolder()) {
			return 'noWorkspace';
		}
		return failure?.kind === 'unreachable' ? 'unreachable' : 'ready';
	}

	/** Story 8.3: whether a request can start in `state` (`unreachable` does not block). */
	private static canStart(state: AccessState): boolean {
		return state === 'ready' || state === 'unreachable';
	}

	private pinned(): string {
		try {
			return this.options.runtime.manifest().sdkVersion;
		} catch {
			return '';
		}
	}

	/** `text` as the view shows and logs it: credentials and the home folder masked. */
	mask(text: string): string {
		return maskHome(this.options.access.mask(text), [os.homedir(), process.env.HOME ?? '']);
	}

	/** Story 8.5, test seam: the keys allowed for this session, in the order allowed. */
	sessionKeys(): readonly string[] {
		return [...this.sessionApprovals];
	}

	/** Story 8.5, test seam: the session memory emptied (as a reload empties it). */
	forgetSessionForTest(): void {
		this.sessionApprovals.clear();
	}

	/** Manual check 4: the turn's wall time and its time waiting on the user, as of now. */
	private times(t: Turn): { readonly elapsedMs: number; readonly waitingMs: number } {
		const now = t.endedAt ?? this.now();
		const waiting = t.waitedMs + (t.waitingSince !== undefined ? now - t.waitingSince : 0);
		return { elapsedMs: Math.max(0, Math.round(now - t.startedAt)), waitingMs: Math.max(0, Math.round(waiting)) };
	}

	/** Manual check 4: starts or stops the current turn's waiting time as questions and approvals open and close. */
	private trackWaiting(): void {
		const t = this.current;
		if (!t || t.endedAt !== undefined) {
			return;
		}
		const waiting = this.openQuestions.size + this.openApprovals.size > 0;
		if (waiting && t.waitingSince === undefined) {
			t.waitingSince = this.now();
		} else if (!waiting && t.waitingSince !== undefined) {
			t.waitedMs += this.now() - t.waitingSince;
			t.waitingSince = undefined;
		}
	}

	/** Story 8.12: a turn as posted (masked; kept until the turn changes; its times and story 8.5's open approvals always as of now). */
	private turnView(t: Turn): AssistantTurnView {
		const view = this.maskedTurn(t);
		// Story 9: Test the pipeline's state as of now, from the pipeline the run would test (`turnPipeline`).
		// Epic 9, story 2: Write unit tests' too (with a test file there, it says rpcn-test only runs it; a report card's
		// offer goes once the file is there), and Show in Testing view only while the test file is there.
		const live = (id: string) => id === TEST_PIPELINE_ACTION || id === WRITE_UNIT_TESTS_ACTION || id === SHOW_IN_TESTING_ACTION;
		const actions = view.actions.some((a) => live(a.id)) ? view.actions.flatMap((a) => {
			if (!live(a.id)) {
				return [a];
			}
			if (a.id === SHOW_IN_TESTING_ACTION) {
				return existingTestFile(t.testPipeline) ? [a] : [];
			}
			const pipeline = this.turnPipeline(t.id);
			const existing = a.id === WRITE_UNIT_TESTS_ACTION ? existingTestsHint(pipeline) : null;
			if (existing !== null && t.command !== 'build') {
				return [];
			}
			const hint = this.testHintOf(pipeline);
			const words = hint ?? existing;
			return [{ ...a, enabled: hint === null, hint: words === null ? null : this.mask(words) }];
		}) : view.actions;
		return { ...view, actions, ...this.times(t), approvals: this.approvalsOf(t) };
	}

	/** Story 8.5: the turn's open approvals, oldest first, masked. */
	private approvalsOf(t: Turn): AssistantApprovalView[] {
		const out: AssistantApprovalView[] = [];
		for (const [id, a] of this.openApprovals) {
			if (a.turn === t) {
				// Under its tool's step row, else under its own row ("Asks to …"), else after the steps.
				const stepId = a.stepId && t.steps.some((s) => s.id === a.stepId) ? a.stepId : t.steps.some((s) => s.id === id) ? id : null;
				// Story 14: a diff card's hunk.
				const edit: AssistantEditView | undefined = a.edit ? {
					index: a.edit.index, file: this.mask(relativePosix(t.workspace, a.edit.file)),
					oldText: capDetail(this.mask(a.edit.hunk.oldString)), newText: capDetail(this.mask(a.edit.hunk.newString)),
					...(a.edit.hunk.replaceAll === true ? { replaceAll: true } : {}),
				} : undefined;
				out.push({
					id, summary: this.mask(a.summary), detail: a.detail === undefined ? null : capDetail(this.mask(a.detail)), sessionKey: a.sessionKey === null ? null : this.mask(a.sessionKey),
					stepId, write: WRITE_TOOL_NAMES.has(a.tool), ...(edit ? { edit } : {}),
				});
			}
		}
		return out;
	}

	private maskedTurn(t: Turn): Omit<AssistantTurnView, 'elapsedMs' | 'waitingMs' | 'approvals'> {
		if (t.view) {
			return t.view;
		}
		const ended = t.outcome !== 'running';
		const note = t.note && t.review !== 'undone' ? t.note : null;
		// Story 6: `/build` says why it is off while this turn's note has a blocking decision or is not ready (story 8.7: on for a ready one).
		// Story 9: `/test` tests this turn's note's pipeline.
		// Story 14: a note whose pipeline exists is changed, not built.
		const built = note && t.noteFile ? pipelineOfNote(t.noteFile) : undefined;
		const hints = {
			...COMMAND_HINTS, build: note ? (AssistantView.buildHintOf(note.status, t.noteBlocking) ?? (pipelineExistsForBuild(built) ? PIPELINE_EXISTS_BUILD_HINT : null)) : NO_NOTE_BUILD_HINT,
			test: ended && t.command === 'design' && note ? this.testHintOf(built) : COMMAND_HINTS.test,
		};
		const chips: AssistantChipView[] = ended && t.command === 'design' && note
			? (['build', 'test'] as const).map((command) => ({ label: `/${command}`, command, enabled: hints[command] === null, hint: hints[command] }))
			: [];
		// Story 14: a change turn: Update the design note (only when it added a Deviations row), then /test on its pipeline.
		if (ended && t.command === 'change' && t.review !== 'undone') {
			if (note && (t.deviations ?? []).length > 0) {
				chips.push({ label: UPDATE_NOTE_LABEL, command: 'design', enabled: true, hint: null, request: this.mask(updateNoteRequest(note.file)) });
			}
			const testHint = this.testHintOf(t.pipelineFile);
			// Story 72: after Fix from the report, Test again (rpcn-test on the pipeline, only on its click).
			chips.push({ label: t.fixReport ? TEST_AGAIN_LABEL : '/test', command: 'test', enabled: testHint === null, hint: testHint === null ? null : this.mask(testHint) });
			// Epic 9, story 2: Write unit tests beside /test (with a test file there: on, and saying rpcn-test only runs it).
			const words = testHint ?? existingTestsHint(t.pipelineFile);
			chips.push({ label: WRITE_UNIT_TESTS_LABEL, command: 'unittests', enabled: testHint === null, hint: words === null ? null : this.mask(words) });
		}
		const notePreview: AssistantNotePreviewView | null = note ? {
			file: this.mask(note.file),
			status: note.status === null ? null : this.mask(note.status),
			// The blocking ones first, then the others, each in the note's order.
			decisions: [...t.noteDecisions.filter((d) => d.blocking), ...t.noteDecisions.filter((d) => !d.blocking)].slice(0, MAX_DECISIONS).map((d) => ({
				blocking: d.blocking, text: capQa(this.mask(d.text)), pick: d.pick === null ? null : capQa(this.mask(d.pick)),
			})),
			canComparePrevious: t.noteFile !== undefined && this.previousCopy(t.noteFile) !== undefined,
			// Story 8.7: an ended Author turn lists the rows it added (story 14: a change turn too).
			deviations: (t.command === 'build' || t.command === 'change') && ended ? (t.deviations ?? []).slice(0, MAX_DEVIATIONS).map((d) => ({
				section: capQa(this.mask(d.section)), what: capQa(this.mask(d.what)), why: capQa(this.mask(d.why)), date: capQa(this.mask(d.date)),
			})) : null,
		} : null;
		const actions: AssistantActionView[] = [];
		if (ended && note) {
			actions.push({ id: OPEN_NOTE_ACTION, label: OPEN_NOTE_LABEL, enabled: true, hint: null });
		}
		// Story 8.7: lint still failing: the pipeline and the Problems view; a hidden graph: Open graph.
		if (ended && t.review !== 'undone' && t.pipelineFile) {
			if (t.lintFailing !== null) {
				actions.push({ id: OPEN_PIPELINE_ACTION, label: OPEN_PIPELINE_LABEL, enabled: true, hint: null }, { id: SHOW_PROBLEMS_ACTION, label: SHOW_PROBLEMS_LABEL, enabled: true, hint: null });
			} else if (t.graphHidden || t.command === 'change') {
				// Story 14: a change turn offers its pipeline's graph (it never opens it by itself).
				actions.push({ id: OPEN_GRAPH_ACTION, label: OPEN_GRAPH_LABEL, enabled: true, hint: null });
			}
			// Story 9: a clean build: Test the pipeline (a test turn on this turn's pipeline).
			// Its enabled state and hint are set as the turn is posted (`turnView`).
			// Epic 9, story 2: and Write unit tests beside it (both set as the turn is posted).
			if (t.command === 'build' && t.outcome === 'done' && t.lintFailing === null && t.lintClean) {
				actions.push({ id: TEST_PIPELINE_ACTION, label: TEST_PIPELINE_LABEL, enabled: true, hint: null }, { id: WRITE_UNIT_TESTS_ACTION, label: WRITE_UNIT_TESTS_LABEL, enabled: true, hint: null });
			}
		}
		// Story 9: a test turn's report card, and Open report (epic 9 story 2: a `/unittests` turn's too).
		const report = isTestCommand(t.command) && t.review !== 'undone' && t.reportFile && t.report ? t.report : null;
		// Epic 9, story 2: the pipeline's test file, when it is there (the unit-test line names it; Show in Testing view).
		const testFile = isTestCommand(t.command) && t.review !== 'undone' ? existingTestFile(t.testPipeline) : undefined;
		const reportPreview: AssistantReportPreviewView | null = report && t.reportFile ? {
			file: this.mask(relativePosix(t.workspace, t.reportFile)),
			verdict: report.verdict,
			status: report.status === null ? null : capQa(this.mask(report.status)),
			proposedChanges: report.proposedChanges,
			...(report.unitTests !== undefined ? {
				unitTests: this.mask(unitTestsText(report.unitTests, testFile ? relativePosix(t.workspace, testFile) : undefined)),
			} : {}),
		} : null;
		if (ended && reportPreview) {
			actions.push({ id: OPEN_REPORT_ACTION, label: OPEN_REPORT_LABEL, enabled: true, hint: null });
			// Story 72: a failed, current report with Proposed changes: Fix from the report (off, it says why; a pass: none).
			const fix = t.command === 'test' ? this.fixOf(t.reportFile) : { kind: 'none' as const };
			if (fix.kind !== 'none') {
				actions.push({ id: FIX_FROM_REPORT_ACTION, label: FIX_FROM_REPORT_LABEL, enabled: fix.kind === 'on', hint: fix.kind === 'on' ? null : this.mask(fix.hint) });
			}
			// Epic 9, story 2: a Test turn whose unit tests did not run, on a pipeline with no test file: Write unit tests.
			if (t.command === 'test' && report?.unitTests === 'not run' && !testFile) {
				actions.push({ id: WRITE_UNIT_TESTS_ACTION, label: WRITE_UNIT_TESTS_LABEL, enabled: true, hint: null });
			}
		}
		// Epic 9, story 2: the test file in the Testing view (never run by itself).
		if (ended && testFile && this.options.unitTests) {
			actions.push({ id: SHOW_IN_TESTING_ACTION, label: SHOW_IN_TESTING_LABEL, enabled: true, hint: null });
		}
		// Story 73: rpcn-test's samples into each mapping's Test mapping samples, when its file is valid `samples@1`.
		if (ended && reportPreview && this.options.addTestSamples && hasTestSamples(t.testPipeline)) {
			actions.push({ id: ADD_TEST_SAMPLES_ACTION, label: ADD_TEST_SAMPLES_LABEL, enabled: true, hint: null });
		}
		const view = {
			id: t.id,
			command: t.command,
			text: this.mask(t.text),
			skill: t.skill,
			model: this.mask(t.model),
			steps: t.steps.map((s) => ({
				id: s.id, label: this.mask(s.label), mark: s.mark, result: this.mask(s.result), ...(s.detail ? { detail: this.mask(s.detail) } : {}),
				...(s.fullDetail ? { fullDetail: capDetail(this.mask(s.fullDetail)) } : {}),
				...(s.qa ? {
					qa: s.qa.map((x) => ({
						header: capQa(this.mask(x.header)), question: capQa(this.mask(x.question)), pick: x.pick === null ? null : capQa(this.mask(x.pick)), answer: capQa(this.mask(x.answer)), kept: x.kept,
					})),
				} : {}),
				...(s.approval ? { approval: s.approval } : {}), ...(s.approvalDetail ? { approvalDetail: capDetail(this.mask(s.approvalDetail)) } : {}),
				...(s.durationMs !== undefined ? { durationMs: s.durationMs } : {}),
			})),
			reply: this.mask(t.reply),
			files: [
				...t.files.map((f) => ({
					path: this.mask(f.path), added: f.added, removed: f.removed, created: f.created, tooLarge: f.tooLarge, viewable: !f.tooLarge && t.copiesKept && t.review !== 'undone',
					// Story 14: a change turn's note row: the Deviations rows it added.
					...(t.command === 'change' && f.abs === t.noteFile && (t.deviations ?? []).length > 0 ? { deviations: t.deviations!.length } : {}),
				})),
				// Story 13: the described pipeline, byte-identical: "unchanged".
				...(ended && t.pipelineUnchanged && t.describedPipeline ? [{
					path: this.mask(relativePosix(t.workspace, t.describedPipeline)), added: 0, removed: 0, created: false, tooLarge: false, viewable: false, unchanged: true,
				}] : []),
			],
			review: t.review,
			note: note ? { file: this.mask(note.file), status: note.status === null ? null : this.mask(note.status) } : null,
			notePreview,
			actions,
			chips,
			outcome: t.outcome,
			notice: t.notice === null ? null : this.mask(t.notice),
			lintRounds: t.lintRounds.length,
			lintFailing: t.lintFailing === null ? null : capQa(this.mask(t.lintFailing)),
			reportPreview,
			...(t.mode ? { mode: t.mode } : {}),
			...(t.skippedEdits > 0 ? { skippedEdits: t.skippedEdits } : {}),
			// Epic 9, story 2: a `/unittests` turn on a pipeline whose test file was there: rpcn-test only ran it.
			...(t.command === 'unittests' && t.testFileExisted && t.testPipeline ? { testFileNote: this.mask(existingTestsText(path.basename(testFileOf(t.testPipeline) ?? ''))) } : {}),
		};
		t.view = view;
		return view;
	}

	/** Story 6: `/build`'s hint for a note: the blocking hint while it has a blocking decision or is not `ready`; story 8.7: else none (it runs). */
	private static buildHintOf(status: string | null, blocking: boolean): string | null {
		return status !== 'ready' || blocking ? BUILD_BLOCKED_HINT : null;
	}

	/** Story 8.7: a turn's note, while it is on disk and the turn not undone (a chip builds its own turn's note). */
	private turnNote(turnId: string): string | undefined {
		const t = this.turn(turnId);
		return t && t.review !== 'undone' && t.noteFile && fs.existsSync(t.noteFile) ? t.noteFile : undefined;
	}

	/**
	 * Story 8.7: `/build`'s hint for a note on disk: none (no such note), outside the folder the assistant
	 * works in, else the note's own (blocked, or none: it runs).
	 */
	private noteBuildHint(note: string | undefined): string | null {
		const text = note ? readText(note) : null;
		if (!note || text === null) {
			return NO_NOTE_BUILD_HINT;
		}
		const workspace = this.workspaceFolder();
		if (!workspace || !isInside(workspace, note)) {
			return NOTE_OUTSIDE_HINT;
		}
		// Story 14: a buildable note whose pipeline exists: `/change` it, never `/build` it again (rpcn-author would go
		// into change mode). A note that is not buildable keeps its own hint.
		const own = AssistantView.buildHintOf(designNoteStatus(text), hasBlockingDecision(text));
		return own === null && pipelineExistsForBuild(pipelineOfNote(note)) ? PIPELINE_EXISTS_BUILD_HINT : own;
	}

	/** Story 14: `/change`'s hint: none attached, else the attachment's own (gone, outside the folder); `null`: it runs. */
	private changeHint(): string | null {
		// The same checks the run makes (the attachment's own hint, then `/test`'s on the pipeline: outside the folder).
		return this.attachment ? this.attachHint() ?? this.testHintOf(this.attachment) : NO_ATTACHMENT_CHANGE_HINT;
	}

	/**
	 * Story 9: `/test`'s hint for a pipeline on disk: none to test ("Build the pipeline first (/build)"),
	 * outside the folder the assistant works in, else none (it runs).
	 */
	private testHintOf(pipeline: string | undefined): string | null {
		if (!pipeline || !fs.existsSync(pipeline)) {
			return NO_PIPELINE_TEST_HINT;
		}
		const workspace = this.workspaceFolder();
		return workspace && isInside(workspace, pipeline) ? null : PIPELINE_OUTSIDE_HINT;
	}

	/**
	 * Story 9: the pipeline `/test` tests: the active editor's pipeline (a `.yaml`/`.yml` file holding a
	 * Redpanda Connect config, not a test cases or resources file), else the `<name>.yaml`/`.yml` beside the
	 * stage's note.
	 */
	private stagePipeline(): string | undefined {
		// Story 13: the attached pipeline.
		if (this.attachment) {
			return this.attachment;
		}
		const doc = vscode.window.activeTextEditor?.document;
		if (doc && doc.uri.scheme === 'file' && isPipelineFileName(path.basename(doc.uri.fsPath)) && isRedpandaConnectConfig(doc.getText())) {
			return doc.uri.fsPath;
		}
		const note = this.stageNote();
		return note ? pipelineOfNote(note) : undefined;
	}

	/**
	 * Story 9: a turn's pipeline, while the turn is not undone: a build's (the one it linted), a test's (the
	 * one it tested), else the one beside its note.
	 */
	private turnPipeline(turnId: string): string | undefined {
		const t = this.turn(turnId);
		if (!t || t.review === 'undone') {
			return undefined;
		}
		const file = t.pipelineFile ?? t.testPipeline ?? (t.noteFile ? pipelineOfNote(t.noteFile) : undefined);
		return file && fs.existsSync(file) ? file : undefined;
	}

	/**
	 * Story 6: the stage strip's note, ticks, folder and `/build` hint (story 9: and `/test`'s), read from disk
	 * (the note, its pipeline's files) only when it is looked up again (`refreshStage`), never on each post.
	 */
	private computeStage(): void {
		// Story 13: an attached pipeline's own files set the stage (its note, if any, for `/build`).
		const attached = this.attachment;
		if (attached) {
			const testHint = this.testHintOf(attached);
			this.stageCache = {
				stage: stageOfPipeline(attached, readText), buildHint: this.noteBuildHint(noteOfFile(attached)), testHint,
				unitTestsNote: testHint === null ? existingTestsHint(attached) : null, folder: path.dirname(attached),
			};
			return;
		}
		const note = this.stageNote();
		const text = note ? readText(note) : null;
		const pipeline = this.stagePipeline();
		const testHint = this.testHintOf(pipeline);
		// Epic 9, story 2: `/unittests` on a pipeline whose test file is there says rpcn-test only runs it.
		const unitTestsNote = testHint === null ? existingTestsHint(pipeline) : null;
		this.stageCache = note && text !== null ? {
			stage: stageOfNote(note, (file) => (file === note ? text : readText(file))),
			buildHint: this.noteBuildHint(note),
			testHint,
			unitTestsNote,
			folder: path.dirname(note),
		} : { stage: NO_STAGE, buildHint: NO_NOTE_BUILD_HINT, testHint, unitTestsNote, folder: undefined };
	}

	/** Story 6: the note that sets the stage: this conversation's latest (not undone, still on disk), else the workspace's. */
	private stageNote(): string | undefined {
		// Story 13: the attached pipeline's note (none: no note to build from).
		if (this.attachment) {
			return noteOfFile(this.attachment);
		}
		for (let i = this.turns.length - 1; i >= 0; i--) {
			const t = this.turns[i];
			if (t.note && t.review !== 'undone' && t.noteFile && fs.existsSync(t.noteFile)) {
				return t.noteFile;
			}
		}
		return this.diskNote && fs.existsSync(this.diskNote) ? this.diskNote : undefined;
	}

	/**
	 * Story 6: looks the workspace's note up again (its files, the active editor), then posts. Called on the
	 * view's first state, after each turn ends, after Undo and New conversation (a test's seam too: the
	 * view reopening). A lookup overtaken by a newer one changes nothing; it resolves once the newest has (so
	 * the stage is then read from the files as they were at the call, or later: the debounced refresh of an
	 * active-editor change cannot leave it stale). Until the view is resolved it does
	 * nothing (no `findFiles`, no reads); there is no tracking of files or documents (story 9: the active editor, debounced, while the view shows).
	 */
	async refreshStage(): Promise<void> {
		// Nothing before the view is resolved: an assistant never opened costs no file search (the first post after it is, looks up).
		if (!this.view) {
			this.stageLookedUp = false;
			return;
		}
		this.stageLookedUp = true;
		this.stageLookup = this.lookUpStage(++this.stageSeq);
		let lookup: Promise<void>;
		do {
			lookup = this.stageLookup;
			await lookup;
		} while (lookup !== this.stageLookup);
	}

	/** `refreshStage`'s lookup number `seq`: applied only while no newer one has started. */
	private async lookUpStage(seq: number): Promise<void> {
		const active = vscode.window.activeTextEditor?.document.uri;
		let note: string | undefined;
		try {
			note = await findStageNote(this.workspaceFolders(), active?.scheme === 'file' ? active.fsPath : undefined);
		} catch (err) {
			this.options.log(`Assistant: the stage could not be read from the files: ${this.mask(errorText(err))}`);
		}
		if (seq === this.stageSeq) {
			this.diskNote = note;
			this.computeStage();
			this.post();
		}
	}

	private stageTimer: ReturnType<typeof setTimeout> | undefined;

	/**
	 * Story 9: the stage looked up again `STAGE_REFRESH_MS` after the last active-editor change, only while the
	 * view is resolved and visible (no work while hidden; it shows again: once).
	 */
	private scheduleStageRefresh(): void {
		if (!this.view?.visible) {
			return;
		}
		if (this.stageTimer) {
			clearTimeout(this.stageTimer);
		}
		this.stageTimer = setTimeout(() => {
			this.stageTimer = undefined;
			if (this.view?.visible) {
				void this.refreshStage();
			}
		}, STAGE_REFRESH_MS);
	}

	/** The state as posted (masked). */
	state(): AssistantStateMessage {
		const first = [...this.openQuestions][0];
		const q = first ? { id: first[0], asked: first[1] } : undefined;
		const questions: AssistantQuestionsView | null = q ? {
			id: q.id,
			questions: q.asked.map((x) => ({
				question: this.mask(x.question),
				header: this.mask(x.header),
				multiSelect: x.multiSelect,
				options: orderOptions(x.options.map((o) => ({ label: this.mask(o.label), description: this.mask(o.description) }))),
			})),
		} : null;
		const access = this.access();
		const folder = this.workspaceFolder();
		// Story 6: the stage from the latest note (this conversation's, else the workspace's), its folder the strip's (as last looked up).
		const { stage, buildHint, testHint, unitTestsNote } = this.stageCache;
		const strip = this.stageCache.folder ?? folder;
		const settings = this.options.access.settings();
		const failure = this.options.access.failure;
		let host: string | null = null;
		try {
			host = this.mask(new URL(settings.baseUrl).host);
		} catch {
			host = null;
		}
		return {
			type: 'state',
			access: access.state,
			platform: access.runtime.kind === 'unavailable' ? access.runtime.platform : null,
			runtime: {
				pinned: this.pinned(),
				installed: access.runtime.kind === 'outdated' ? access.runtime.installed : null,
				error: access.runtime.kind === 'failed' ? this.mask(access.runtime.error) : null,
			},
			skills: access.skills.kind === 'bad' ? null : access.skills.kind,
			skillsProblem: access.skills.kind === 'bad' ? access.skills.problem : null,
			skillsLatest: access.skills.kind === 'latest' ? { sha: access.skills.sha.slice(0, 7), date: access.skills.date } : null,
			status: this.status,
			turns: this.turns.map((t) => this.turnView(t)),
			folder: strip ? this.mask(path.basename(strip)) : null,
			stage,
			buildHint: buildHint === null ? null : this.mask(buildHint),
			testHint: testHint === null ? null : this.mask(testHint),
			changeHint: ((h) => (h === null ? null : this.mask(h)))(this.changeHint()),
			unitTestsNote: unitTestsNote === null ? null : this.mask(unitTestsNote),
			questions,
			error: this.error === null ? null : this.mask(this.error),
			model: this.mask(settings.model),
			modelNotAllowed: access.state === 'modelNotAllowed' && failure?.model ? this.mask(failure.model) : null,
			host,
			accessMessage: access.state === 'keyRefused' && failure?.message ? this.mask(failure.message) : null,
			accessOrigin: failure && failure.kind === access.state ? failure.origin : null,
			attachment: this.attachmentView(),
			startChips: this.startChips(),
		};
	}

	resolveWebviewView(view: vscode.WebviewView): void {
		this.viewSubscriptions.forEach((s) => s.dispose());
		this.view = view;
		this.ready = false;
		this.lookUp();
		view.webview.options = { enableScripts: true, localResourceRoots: [vscode.Uri.joinPath(this.options.extensionUri, 'dist')] };
		view.webview.html = webviewHtml(view.webview, this.options.extensionUri, 'assistant', 'RPCN AI Assistant');
		this.viewSubscriptions = [
			view.webview.onDidReceiveMessage((raw: unknown) => this.receive(raw)),
			view.onDidChangeVisibility(() => {
				if (!view.visible) {
					// Not retained while hidden: the page loads again (and posts `ready`) when shown.
					this.ready = false;
				} else {
					this.lookUp();
					// Story 10: a downloaded copy deleted meanwhile.
					this.recheckSkills();
					// Story 9: an editor change while hidden is looked up once it shows again.
					this.scheduleStageRefresh();
				}
				this.changed.fire();
			}),
			view.onDidDispose(() => {
				if (this.view === view) {
					this.view = undefined;
					this.ready = false;
					this.viewSubscriptions.forEach((s) => s.dispose());
					this.viewSubscriptions = [];
					this.changed.fire();
				}
			}),
		];
	}

	/** A message from the webview (a test seam too: the integration tests cannot click in it). */
	async receive(raw: unknown): Promise<void> {
		const m = parseAssistantWebviewMessage(raw);
		if (!m) {
			return;
		}
		switch (m.type) {
			case 'ready':
				this.ready = true;
				this.post();
				break;
			case 'runRequested':
				await this.run(m.request, m.command, m.turn);
				break;
			case 'answered':
				this.answered(m.id, m.answers);
				break;
			case 'approvalDecided':
				this.decideApproval(m.id, m.decision);
				break;
			case 'stopRequested':
				this.stop();
				break;
			case 'setUpAccessRequested':
				await vscode.commands.executeCommand(SET_UP_ASSISTANT_ACCESS_COMMAND);
				break;
			case 'chooseModelRequested':
				await this.options.access.chooseModel();
				break;
			case 'testConnectionRequested':
				await vscode.commands.executeCommand(TEST_CONNECTION_COMMAND);
				break;
			case 'openSettingsRequested':
				await vscode.commands.executeCommand('workbench.action.openSettings', 'redpandaConnect.assistant');
				break;
			case 'installRuntimeRequested':
				await vscode.commands.executeCommand(INSTALL_RUNTIME_COMMAND);
				break;
			case 'updateRuntimeRequested':
				await vscode.commands.executeCommand(UPDATE_RUNTIME_COMMAND);
				break;
			case 'tryLatestSkillsRequested':
				await vscode.commands.executeCommand(TRY_LATEST_SKILLS_COMMAND);
				break;
			case 'openFileDiff':
				await this.openFileDiff(m.turn, m.path);
				break;
			case 'compareNotePrevious':
				await this.compareNotePrevious(m.turn);
				break;
			case 'keepTurn':
				this.keep(m.turn);
				break;
			case 'undoTurn':
				await this.undo(m.turn);
				break;
			case 'turnAction':
				await this.turnAction(m.turn, m.action);
				break;
			case 'openLink':
				await this.openLink(m.href);
				break;
			case 'newConversation':
				await this.newConversation();
				break;
			case 'detach':
				this.detach();
				break;
			case 'startChipClicked':
				await this.startChip(m.chip);
				break;
			case 'openEditDiff':
				await this.openEditDiff(m.id);
				break;
			case 'copyText':
				// Masked again: the text came from the view, which shows only masked text.
				try {
					await this.ui.writeClipboard(this.mask(m.text));
				} catch (err) {
					this.options.log(`Assistant: could not copy to the clipboard: ${this.mask(errorText(err))}`);
				}
				break;
		}
	}

	/** Stops the run (nothing when none runs). */
	stop(): void {
		if (this.host) {
			this.options.log('Assistant: Stop.');
			this.host.cancel();
		}
	}

	/**
	 * Runs one message (its slash command, else `command`; story 8.12: `design` runs `rpcn-design`; story
	 * 8.7: `build` runs `rpcn-author` on the stage's note, with or without text after it, while the stage's
	 * build hint is none); settles when the run ends (or did not start). Never throws. Story 13: `start`, a
	 * describe or explain run on the attached pipeline (a start chip); with a pipeline attached, a message with
	 * no slash command is an explain run.
	 */
	run(request: string, command: AssistantCommand = 'design', fromTurn?: string, start?: AssistantRunStart): Promise<AssistantRunOutcome> {
		const text = request.trim();
		const parsed = parseCommand(text);
		const cmd = parsed.command ?? command;
		const fix = cmd === 'change' ? start?.fix : undefined;
		// Story 72: a fix runs on its report's pipeline, which must be in the folder.
		if (fix && this.testHintOf(fix.pipeline) !== null) {
			this.options.log(`Assistant: Fix from the report has no pipeline in the workspace folder (${this.testHintOf(fix.pipeline)})`);
			this.post();
			return Promise.resolve('disabled');
		}
		// Story 14: `/change` needs an attached pipeline in the folder (NO_PIPELINE: the hint, no run).
		if (cmd === 'change' && !fix && this.changeHint() !== null) {
			this.options.log(`Assistant: /change has no attached pipeline in the workspace folder (${this.changeHint()})`);
			this.post();
			return Promise.resolve('disabled');
		}
		if (!parsed.rest && cmd !== 'build' && !isTestCommand(cmd)) {
			return Promise.resolve('empty');
		}
		if (COMMAND_HINTS[cmd] !== null) {
			return Promise.resolve('disabled');
		}
		// Story 13: with a pipeline attached, a message with no slash command explains it.
		// A `/design` follow-up after a describe turn on the attachment stays in describe (its rules and its note).
		const describing = this.attachment !== undefined && parsed.command === 'design' && this.turns.some((t) => t.mode === 'describe' && t.describedPipeline === this.attachment);
		const mode = start?.mode ?? (this.attachment && parsed.command === null && cmd === 'design' && fromTurn === undefined ? 'explain' : describing ? 'describe' : undefined);
		if (mode !== undefined && this.attachHint() !== null) {
			this.options.log(`Assistant: ${mode} has no attached pipeline in the workspace folder (${this.attachHint()})`);
			this.post();
			return Promise.resolve('disabled');
		}
		// Story 8.7: the state's build hint, from the stage's note as it is on disk now (a chip: its own turn's note).
		if (cmd === 'build') {
			let hint: string | null;
			if (fromTurn !== undefined) {
				hint = this.noteBuildHint(this.turnNote(fromTurn));
			} else {
				this.computeStage();
				hint = this.stageCache.buildHint;
			}
			if (hint !== null) {
				this.post();
				return Promise.resolve('disabled');
			}
		}
		// Story 9: the state's test hint, from the stage's pipeline as it is on disk now (a turn's: its own pipeline).
		// Epic 9, story 2: `/unittests` as `/test`.
		if (isTestCommand(cmd)) {
			let hint: string | null;
			if (fromTurn !== undefined) {
				hint = this.testHintOf(this.turnPipeline(fromTurn));
			} else {
				this.computeStage();
				hint = this.stageCache.testHint;
			}
			if (hint !== null) {
				this.post();
				return Promise.resolve('disabled');
			}
		}
		// Review 2: claimed before the first await, released on every exit.
		if (this.claimed) {
			return Promise.resolve('busy');
		}
		this.claimed = true;
		const prompt = fix ? '' : mode !== undefined && start?.prompt !== undefined ? start.prompt : parsed.rest;
		const going = this.runClaimed(text, cmd, prompt, fromTurn, mode, fix).finally(() => {
			this.claimed = false;
			if (this.going === going) {
				this.going = undefined;
			}
			// Story 13: an Ask RPCN Assistant made while the run went.
			if (this.pendingAttachment !== undefined) {
				this.attach(this.pendingAttachment);
			}
		});
		this.going = going;
		return going;
	}

	private async runClaimed(text: string, command: AssistantCommand, prompt: string, fromTurn?: string, mode?: AssistantMode, fix?: FixTarget): Promise<AssistantRunOutcome> {
		await this.options.access.ready;
		const apiKey = await this.options.access.apiKey();
		// Review 1, 3: looked up again, and the skills path checked against the workspace, at each run's start.
		const runtime = this.lookUp();
		// Story 10: the copy checked again (a deleted download is posted at once).
		this.recheckSkills();
		const { state: access, skills } = this.access();
		const binary = this.binary();
		const workspace = this.workspaceFolder();
		if (!AssistantView.canStart(access) || binary.kind !== 'ok' || !workspace || !apiKey || skills.kind === 'bad' || runtime.kind !== 'installed' || this.options.runtime.busy) {
			this.post();
			return this.options.runtime.busy ? 'runtimeInstalling' : access === 'ready' || access === 'unreachable' ? 'noAccess' : access;
		}
		// Story 8.7: a build runs from the stage's note (in the workspace folder the agent writes in).
		const note = command === 'build' ? (fromTurn !== undefined ? this.turnNote(fromTurn) : this.stageNote()) : undefined;
		if (command === 'build' && (!note || !isInside(workspace, note) || this.noteBuildHint(note) !== null)) {
			this.options.log('Assistant: /build has no ready note in the workspace folder to build from.');
			this.post();
			return 'disabled';
		}
		// Story 9: a test runs on the stage's pipeline (a turn's: its own), in the workspace folder the agent writes in.
		// Story 13: a describe or explain run, on the attached pipeline (story 14: and a change run).
		// Epic 9, story 2: `/unittests` takes its pipeline as `/test` does.
		const changing = command === 'change';
		const testing = isTestCommand(command);
		// Story 72: a fix changes its report's pipeline (not the attachment's).
		const pipeline = testing ? (fromTurn !== undefined ? this.turnPipeline(fromTurn) : this.stagePipeline()) : fix ? fix.pipeline : mode !== undefined || changing ? this.attachment : undefined;
		if ((testing || mode !== undefined || changing) && (!pipeline || !isInside(workspace, pipeline) || this.testHintOf(pipeline) !== null)) {
			this.options.log(mode !== undefined || changing ? `Assistant: ${mode ?? 'change'} has no attached pipeline in the workspace folder.` : `Assistant: /${command} has no pipeline in the workspace folder to test.`);
			this.post();
			return 'disabled';
		}
		// Story 10: this window's runs use this downloaded copy (no other window's start removes it).
		if (skills.kind === 'latest') {
			this.options.skills?.recordUse(skills.sha);
		}
		const settings = this.options.access.settings();
		const turn = this.addTurn(command, text, workspace, settings.model, mode);
		if (note) {
			turn.noteFile = note;
		}
		if (mode === undefined && !changing) {
			turn.testPipeline = pipeline;
		}
		// Epic 9, story 2: a `/unittests` turn on a pipeline whose test file is there (rpcn-test only runs it).
		if (command === 'unittests') {
			turn.testFileExisted = existingTestFile(pipeline) !== undefined;
			if (turn.testFileExisted && pipeline) {
				this.options.log(`Assistant: ${this.mask(existingTestsText(path.basename(testFileOf(pipeline) ?? '')))}.`);
			}
		}
		// Story 14: a change turn's pipeline and its note (the Deviations rows it adds, its Open graph and /test).
		if (changing && pipeline) {
			turn.pipelineFile = pipeline;
			turn.fixReport = fix?.report;
			const own = noteOfFile(pipeline);
			if (own && isInside(workspace, own)) {
				turn.noteFile = own;
			}
		}
		// Story 13: a describe turn's pipeline, and its bytes now (its "unchanged" row compares them at the end).
		if (mode === 'describe' && pipeline) {
			turn.describedPipeline = pipeline;
			turn.describedBefore = readBytes(pipeline);
		}
		// Story 13: the start chips go once a run starts on the attachment.
		this.attachmentFresh = false;
		// Story 8.3: an unreachable endpoint is not sticky: a new run tries again.
		this.options.access.runStarting();
		this.closeOpen();
		this.error = null;
		let host: AssistantHost;
		try {
			host = this.factory({
				...settings,
				apiKey,
				workspace,
				skillsDir: skills.dir,
				rpcnBinary: binary.path,
				runtime: runtime.files,
				storageDir: this.options.storageDir,
				baseEnv: process.env,
				log: (line) => this.options.log(this.mask(line)),
				isRemembered: (key) => this.sessionApprovals.has(key),
				mask: (text) => this.mask(text),
				...(this.options.features ? { features: this.options.features } : {}),
				...(this.idleTimeoutMs !== undefined ? { idleTimeoutMs: this.idleTimeoutMs } : {}),
			});
		} catch (err) {
			this.error = errorText(err);
			this.status = 'error';
			this.endTurn(turn, 'error');
			this.post();
			return 'error';
		}
		// Story 8.12: a new Send keeps the previous turn's changes (only once its host is made: a failed one keeps their Undo).
		for (const t of this.turns) {
			if (t !== turn && t.review === 'pending') {
				this.settleReview(t, 'kept');
			}
		}
		this.host = host;
		this.current = turn;
		this.runsStarted++;
		// Manual check 4: the turn's clock starts as the host takes the run.
		turn.startedAt = this.now();
		this.status = 'running';
		this.post();
		// Review 3: "started" only once the host takes the run (its first event that is not `unavailable`).
		let accepted = false;
		// Story 13: an explain run names no skill.
		const skill = mode === 'explain' ? undefined : COMMAND_SKILLS[command];
		const copyName = skills.kind === 'local' ? 'the local skills copy' : skills.kind === 'latest' ? `the latest skills ${skills.sha.slice(0, 7)}` : 'the bundled skills';
		const kind = mode ?? command;
		const started = `Assistant: ${kind === 'explain' ? 'an' : 'a'} ${kind} run started (${skill ?? 'no skill'}, ${settings.model}, ${copyName}).`;
		const noteRel = note ? relativePosix(workspace, note) : undefined;
		const pipelineRel = pipeline ? relativePosix(workspace, pipeline) : undefined;
		// Story 72: a fix's change run names the report, and the item picked (none: every item).
		const fixRequest = fix ? { report: relativePosix(workspace, fix.report), ...(fix.item ? { reportItem: { number: fix.item.number, title: fix.item.title } } : {}) } : {};
		try {
			// Story 6: a follow-up resumes the conversation's session. Story 8.7: the command's skill; a build names its note (story 9: a test its pipeline).
			await host.start({
				prompt, ...(skill !== undefined ? { skill } : {}), ...(mode !== undefined ? { mode } : changing ? { mode: 'change' as const } : {}), ...(noteRel !== undefined ? { note: noteRel } : {}), ...(pipelineRel !== undefined ? { pipeline: pipelineRel } : {}), ...(this.sessionId ? { sessionId: this.sessionId } : {}),
				...(command === 'unittests' ? { unitTests: true } : {}), ...fixRequest,
			}, (event) => {
				if (this.host === host) {
					if (!accepted && !(event.type === 'error' && event.runtimeMissing)) {
						accepted = true;
						this.options.log(started);
					}
					this.event(host, turn, event);
				}
			});
		} catch (err) {
			// The port never rejects; an adapter that does is an error of the run.
			this.event(host, turn, { type: 'error', message: errorText(err) });
		}
		// The listener changed the status meanwhile (TypeScript cannot tell).
		const ended = (): AssistantStatus => this.status;
		if (ended() === 'running' || ended() === 'question' || ended() === 'approval') {
			this.event(host, turn, { type: 'error', message: 'The assistant ended without a result.' });
		}
		this.host = undefined;
		this.current = undefined;
		this.closeOpen();
		this.pendingContents.clear();
		if (this.turns.includes(turn)) {
			this.endTurn(turn, ended() === 'done' ? 'done' : ended() === 'stopped' ? 'stopped' : 'error');
		}
		// Story 6: the sessions a resume replaced go; the stage is looked up again from the files.
		for (const id of this.retiredSessions) {
			this.deleteSessionFiles(id);
		}
		this.retiredSessions.clear();
		this.post();
		// Story 8.7: a lint-clean pipeline the build wrote: the editor, then its graph beside it.
		if (this.turns.includes(turn)) {
			await this.openBuiltPipeline(turn);
		}
		await this.refreshStage();
		const status = ended();
		if (this.hostRuntimeGone) {
			return 'runtimeMissing';
		}
		return status === 'done' ? 'done' : status === 'stopped' ? 'stopped' : 'error';
	}

	private addTurn(command: AssistantCommand, text: string, workspace: string, model: string, mode?: AssistantMode): Turn {
		const turn: Turn = {
			id: `t${++this.turnSeq}`, command, text, skill: mode === 'explain' ? '' : COMMAND_SKILLS[command], model, mode, describedPipeline: undefined, describedBefore: null, pipelineUnchanged: false, workspace, steps: [], reply: '', snapshots: new Map(), written: new Set(), createdFolders: new Set(), decisions: new Map(),
			droppedSteps: 0, startedAt: this.now(), endedAt: undefined, waitedMs: 0, waitingSince: undefined, stepStarts: new Map(),
			files: [], review: 'none', noteFile: undefined, note: null, noteDecisions: [], noteBlocking: false, copiesKept: false, outcome: 'running', notice: null, view: undefined,
			lintRounds: [], deviations: null, pipelineFile: undefined, lintFailing: null, graphHidden: false, lintClean: false, testPipeline: undefined, testFileExisted: false, reportFile: undefined, report: null,
			editCards: 0, skippedEdits: 0, fixReport: undefined,
		};
		this.turns.push(turn);
		if (this.turns.length > MAX_TURNS) {
			this.turns.splice(0, this.turns.length - MAX_TURNS);
		}
		return turn;
	}

	/** Story 8.12: the turn's run ended: its open steps closed, its file rows from the snapshots, its note read. */
	private endTurn(turn: Turn, outcome: Exclude<AssistantOutcome, 'running'>): void {
		turn.outcome = outcome;
		// Manual check 4: the clock stops (a wait still open ends with it).
		const now = this.now();
		if (turn.waitingSince !== undefined) {
			turn.waitedMs += now - turn.waitingSince;
			turn.waitingSince = undefined;
		}
		turn.endedAt = now;
		turn.steps = turn.steps.map((s) => (s.mark === 'running' ? {
			...s, mark: outcome === 'done' ? 'ok' : 'failed', result: outcome === 'stopped' ? 'stopped' : s.result, ...this.stepDuration(turn, s.id, now),
		} : s));
		turn.files = turnFiles(turn.snapshots, turn.written, turn.workspace, readText);
		// Story 13: a describe turn's pipeline, byte for byte as it started.
		if (turn.describedPipeline) {
			const now = readBytes(turn.describedPipeline);
			turn.pipelineUnchanged = turn.describedBefore !== null && now !== null && now.equals(turn.describedBefore) && !turn.files.some((f) => f.abs === turn.describedPipeline);
			turn.describedBefore = null;
		}
		if (turn.command === 'build' || turn.command === 'change') {
			this.endBuild(turn, outcome);
		}
		this.readReport(turn);
		turn.review = turn.files.some((f) => !f.tooLarge) ? 'pending' : 'none';
		turn.copiesKept = turn.review === 'pending';
		if (turn.review === 'none') {
			turn.snapshots.clear();
			turn.createdFolders.clear();
		}
		this.readNote(turn);
		this.capCopies();
		// Story 6 (manual check): an earlier turn's card may now have a copy to compare with.
		this.turns.forEach((t) => (t.view = undefined));
	}

	/**
	 * Story 8.7: an Author turn's end: the Deviations rows it added (the note now against its copy from
	 * before the turn's first write to it; never written: none), the pipeline it linted last, and whether
	 * its last lint round still fails after the first round and `MAX_LINT_REVISIONS` revisions.
	 */
	private endBuild(turn: Turn, outcome: Exclude<AssistantOutcome, 'running'>): void {
		const note = turn.noteFile;
		const after = note ? readText(note) : null;
		const snap = note ? turn.snapshots.get(note) : undefined;
		turn.deviations = after === null ? [] : snap && !snap.tooLarge ? addedDeviations(snap.before, after) : [];
		const last = turn.lintRounds.at(-1);
		// Story 14: a change turn's pipeline is the attached one (its lint rounds may lint copies in its TMPDIR).
		turn.pipelineFile = turn.command === 'change' ? (turn.pipelineFile && fs.existsSync(turn.pipelineFile) ? turn.pipelineFile : undefined)
			: last && last.file !== '' && isInside(turn.workspace, last.file) && fs.existsSync(last.file) ? last.file : undefined;
		const failed = last !== undefined && (last.outcome === undefined || last.outcome.errors > 0);
		turn.lintClean = last !== undefined && last.outcome?.errors === 0;
		turn.lintFailing = failed && outcome === 'done' && turn.lintRounds.length > MAX_LINT_REVISIONS ? (last.outcome?.first ?? '') : null;
		if (turn.lintFailing !== null) {
			this.options.log(`Assistant: lint still fails after ${MAX_LINT_REVISIONS} revisions: ${this.mask(turn.lintFailing)}`);
		}
	}

	/**
	 * Story 8.7: after an Author turn that ended done with its last lint round clean on a pipeline it wrote:
	 * the pipeline opens in the editor, then its graph beside it (`redpandaConnect.showGraph`); a file whose
	 * graph the user hid is not opened (the turn offers Open graph).
	 */
	private async openBuiltPipeline(turn: Turn): Promise<void> {
		const last = turn.lintRounds.at(-1);
		const file = turn.pipelineFile;
		if (turn.command !== 'build' || turn.outcome !== 'done' || !file || !last || last.outcome?.errors !== 0 || !turn.written.has(file) || turn.lintFailing !== null) {
			return;
		}
		const uri = vscode.Uri.file(file);
		if (this.options.graphHidden?.(uri) === true) {
			turn.graphHidden = true;
			turn.view = undefined;
			this.options.log(`Assistant: the graph of ${this.mask(path.basename(file))} is hidden; not opened.`);
			this.post();
			return;
		}
		await this.showGraphOf(uri);
	}

	/** Story 8.7: the pipeline in the editor, then its graph beside it. */
	private async showGraphOf(uri: vscode.Uri): Promise<void> {
		try {
			await vscode.window.showTextDocument(uri, { preview: false });
			await vscode.commands.executeCommand(SHOW_GRAPH_COMMAND, uri);
		} catch (err) {
			this.options.log(`Assistant: could not open the graph of ${this.mask(path.basename(uri.fsPath))}: ${this.mask(errorText(err))}`);
		}
	}

	/** Story 6 (manual check), test seam: the cap of the copies kept for viewing. */
	keptCopyBytes = MAX_KEPT_COPY_BYTES;

	/**
	 * Story 6 (manual check): past `keptCopyBytes` of kept copies, the oldest settled turns' go (a turn
	 * waiting for Keep or Undo keeps its own, Undo needs them).
	 */
	private capCopies(): void {
		const size = (t: Turn) => (t.copiesKept ? t.files.reduce((n, f) => n + (f.before === null ? 0 : Buffer.byteLength(f.before)) + (f.after === null ? 0 : Buffer.byteLength(f.after)), 0) : 0);
		let total = this.turns.reduce((n, t) => n + size(t), 0);
		let dropped = false;
		for (const t of this.turns) {
			if (total <= this.keptCopyBytes) {
				break;
			}
			if (t.copiesKept && t.review !== 'pending') {
				total -= size(t);
				t.copiesKept = false;
				t.files = t.files.map((f) => ({ ...f, before: null, after: null }));
				dropped = true;
			}
		}
		if (dropped) {
			this.turns.forEach((t) => (t.view = undefined));
		}
	}

	/** Story 6 (manual check): the latest turn that changed `abs` and keeps its copy from before (the previous version), or none. */
	private previousCopy(abs: string): Turn | undefined {
		return [...this.turns].reverse().find((t) => t.copiesKept && t.review !== 'undone' && t.files.some((f) => f.abs === abs && !f.tooLarge));
	}

	private event(host: AssistantHost, turn: Turn, event: AssistantEvent): void {
		switch (event.type) {
			case 'session':
				// Story 6: the conversation's session; a new one (a resume that could not be) replaces the old.
				if (event.id !== this.sessionId) {
					if (this.sessionId) {
						this.retiredSessions.add(this.sessionId);
					}
					this.sessionId = event.id;
					try {
						recordSession(this.options.storageDir, event.id, process.pid);
					} catch (err) {
						this.options.log(`Assistant: could not record the session: ${this.mask(errorText(err))}`);
					}
				}
				return;
			case 'progress':
				this.addStep(turn, { id: `p${++this.stepSeq}`, label: event.text, mark: 'info', result: '' });
				break;
			case 'step': {
				// Story 8.7: a build runs from its own note: a Read of another note does not replace it (story 9: nor a test's Read).
				// Story 13: an explain turn reads; its note card is none.
				if (turn.command === 'design' && turn.mode !== 'explain') {
					this.foundNote(turn, event.readPath);
				}
				turn.stepStarts.set(event.id, this.now());
				let label = event.label;
				// Story 8.7: an Author turn's lint call is its next lint round (story 14: a change turn's too).
				// Story 14: a change turn counts only lints of files in the workspace (not its TMPDIR copies, change.md §4).
				if (event.lint !== undefined && (turn.command === 'build' || (turn.command === 'change' && event.lint !== '' && isInside(turn.workspace, event.lint)))) {
					turn.lintRounds.push({ stepId: event.id, file: event.lint, outcome: undefined });
					const shown = event.lint === '' ? '' : isInside(turn.workspace, event.lint)
						? relativePosix(turn.workspace, event.lint) : path.basename(event.lint);
					label = lintRoundLabel(turn.lintRounds.length, shown);
				}
				this.addStep(turn, {
					id: event.id, label, mark: 'running', result: '', ...(event.detail ? { detail: event.detail } : {}), ...(event.fullDetail ? { fullDetail: event.fullDetail } : {}),
				});
				break;
			}
			case 'stepDone': {
				const i = turn.steps.findIndex((s) => s.id === event.id && s.mark === 'running');
				if (i >= 0) {
					// Manual check (8.3): the approval is its own field; a denied step's result is the denial itself, so none.
					const decision = turn.decisions.get(event.id);
					const result = decision?.approval === 'deny' ? '' : event.result.slice(0, 60);
					turn.steps[i] = { ...turn.steps[i], mark: event.ok ? 'ok' : 'failed', result, ...this.stepApproval(decision), ...this.stepDuration(turn, event.id, this.now()) };
				}
				// Story 8.7: a lint round's outcome (none from the host: by the step's own mark).
				const round = turn.lintRounds.find((r) => r.stepId === event.id);
				if (round && round.outcome === undefined) {
					round.outcome = event.lint ?? { errors: event.ok ? 0 : 1, first: event.ok ? null : event.result || null };
				}
				break;
			}
			case 'reply':
				this.addReply(turn, event.text);
				break;
			case 'fileChanging':
				// The first snapshot of a path in the turn wins; only files in its workspace folder.
				if (isInside(turn.workspace, event.path) && !turn.snapshots.has(event.path)) {
					turn.snapshots.set(event.path, { before: event.tooLarge ? null : event.before, tooLarge: event.tooLarge === true });
					// A new file: the folder its write will create (looked up now, before the write), for Undo.
					const folder = event.before === null && !event.tooLarge ? firstMissingFolder(turn.workspace, event.path) : undefined;
					if (folder) {
						turn.createdFolders.add(folder);
					}
				}
				break;
			case 'question':
				this.openQuestions.set(event.id, event.questions);
				this.status = this.openStatus();
				break;
			case 'approval': {
				// Story 14: a change turn's Edit of an existing file is a diff card (its hunk, its number; never for the session).
				const file = event.detail !== undefined ? path.resolve(turn.workspace, event.detail) : undefined;
				const edit = turn.command === 'change' && event.tool === 'Edit' && event.edit && event.sessionKey === null && file && isInside(turn.workspace, file) && fs.existsSync(file)
					? { hunk: event.edit, file, index: ++turn.editCards } : undefined;
				// Story 8.5: a card in the turn, until decided (`approvalDecided`) or withdrawn.
				this.openApprovals.set(event.id, {
					turn, summary: event.summary, detail: event.detail, sessionKey: event.sessionKey ?? null, stepId: event.stepId, tool: event.tool, ...(edit ? { edit } : {}),
				});
				this.status = this.openStatus();
				// Manual check 2: the approval folds into its tool's step row; with no such row, one row of its own.
				if (!(event.stepId && turn.steps.some((s) => s.id === event.stepId && s.mark === 'running'))) {
					this.addStep(turn, { id: event.id, label: `Asks to ${event.summary}`, mark: 'running', result: '' });
				}
				break;
			}
			case 'remembered':
				// Story 8.5: allowed without a card; its step row says so.
				if (event.stepId) {
					this.recordDecision(turn, event.stepId, { approval: 'remembered', detail: undefined });
				}
				this.options.log(`Assistant: allowed for this session: ${this.mask(event.sessionKey)}.`);
				break;
			case 'withdrawn':
				// Review 5: the agent no longer waits for it (its request was aborted).
				this.openQuestions.delete(event.id);
				this.openApprovals.delete(event.id);
				this.pendingContents.delete(event.id);
				this.status = this.openStatus();
				break;
			case 'fileWritten':
				turn.written.add(event.path);
				if (isDesignNote(path.basename(event.path)) && isInside(turn.workspace, event.path) && turn.mode !== 'explain') {
					turn.noteFile = event.path;
					this.readNote(turn);
				}
				// Story 9: the tested pipeline's report a test turn wrote: its card (another pipeline's report: none).
				if (isTestCommand(turn.command) && turn.testPipeline && path.resolve(event.path) === reportOfPipeline(turn.testPipeline) && isInside(turn.workspace, event.path)) {
					turn.reportFile = event.path;
					this.readReport(turn);
				}
				break;
			case 'result':
				this.closeOpen();
				this.status = event.stopped ? 'stopped' : 'done';
				if (!event.stopped && turn.reply === '' && event.text) {
					this.addReply(turn, event.text);
				}
				{
					// Manual check 4: how long it took, and how much of that waited on the user.
					const { elapsedMs, waitingMs } = this.times(turn);
					const waited = waitingMs >= 1000 ? `, ${formatDuration(waitingMs)} waiting on you` : '';
					this.options.log(`Assistant: the run ${event.stopped ? 'was stopped' : 'ended'} after ${formatDuration(elapsedMs)}${waited}.`);
				}
				break;
			case 'error':
				this.closeOpen();
				if (event.runtimeMissing) {
					// Story 8.2, review 3: the runtime went after the view's check: its state shows (until the next
					// lookup), not an error line, and the request is not left as if it ran: its turn goes.
					this.hostRuntimeGone = true;
					this.status = 'idle';
					this.error = null;
					this.turns = this.turns.filter((t) => t !== turn);
					this.options.log('Assistant: the assistant runtime is not installed; nothing ran.');
					break;
				}
				this.status = 'error';
				this.error = event.message;
				this.options.log(`Assistant: the run failed: ${this.mask(event.message)}`);
				{
					// Story 8.3: the error as an access state (key refused, model not allowed: sticky; unreachable).
					const failure = this.options.access.recordRunError(event.message);
					if (failure.kind !== 'other') {
						this.options.log(`Assistant: the run's error is an access failure (${failure.kind === 'forbidden' ? 'keyRefused' : failure.kind}${failure.model ? `: ${this.mask(failure.model)}` : ''}) at ${this.mask(hostOf(this.options.access.settings().baseUrl))}.`);
					}
				}
				break;
		}
		turn.view = undefined;
		this.post();
	}

	/**
	 * Story 8.12: a step row (at most `MAX_STEPS`). Manual check (8.3): over the cap, the oldest row that is
	 * no shell command, approval or question round goes first (all of those kinds: the oldest), counted in an
	 * "N earlier steps not shown" line at the top.
	 */
	private addStep(turn: Turn, step: AssistantStepView): void {
		turn.steps.push(step);
		while (turn.steps.length > MAX_STEPS) {
			const hasLine = turn.steps[0]?.id === DROPPED_STEP_ID;
			const from = hasLine ? 1 : 0;
			const kept = (s: AssistantStepView) => s.label === SHELL_LABEL || s.approval !== undefined || s.qa !== undefined || s.label.startsWith('Asks to ');
			let at = turn.steps.findIndex((s, i) => i >= from && !kept(s));
			if (at < 0) {
				at = from;
			}
			turn.steps.splice(at, 1);
			turn.droppedSteps++;
			const line: AssistantStepView = { id: DROPPED_STEP_ID, label: droppedStepsText(turn.droppedSteps), mark: 'info', result: '' };
			if (hasLine) {
				turn.steps[0] = line;
			} else {
				turn.steps.unshift(line);
			}
		}
		turn.view = undefined;
	}

	private addReply(turn: Turn, text: string): void {
		if (turn.reply.length >= MAX_REPLY_CHARS || text.trim() === '') {
			return;
		}
		const joined = turn.reply === '' ? text.trim() : `${turn.reply}\n\n${text.trim()}`;
		turn.reply = joined.length > MAX_REPLY_CHARS ? `${joined.slice(0, MAX_REPLY_CHARS - 1)}…` : joined;
		turn.view = undefined;
	}

	/**
	 * Story 8.5: an approval card's decision: `once` and `session` allow the call (`session` remembers its
	 * key first, when it has one), `deny` denies it. Its step row records the outcome. Ignored for an
	 * approval no longer open (decided, withdrawn, or its run ended).
	 */
	decideApproval(id: string, decision: AssistantApprovalDecision): boolean {
		const open = this.openApprovals.get(id);
		const host = this.host;
		if (!open || !host || open.turn !== this.current) {
			return false;
		}
		const remember = decision === 'session' && open.sessionKey !== null;
		if (remember) {
			this.sessionApprovals.add(open.sessionKey!);
			this.options.log(`Assistant: ${this.mask(open.sessionKey!)} allowed for this session.`);
		}
		// `session` without a key cannot be remembered: it is Allow once.
		this.settleApproval(host, id, open, decision === 'session' && !remember ? 'once' : decision);
		if (remember) {
			// The other open cards with the same key are allowed by it now.
			for (const [other, a] of [...this.openApprovals]) {
				if (a.sessionKey === open.sessionKey) {
					this.settleApproval(host, other, a, 'session');
				}
			}
		}
		this.status = this.openStatus();
		this.post();
		return true;
	}

	/** Story 8.5: one open approval decided: closed, its step row's outcome recorded, the host told. */
	private settleApproval(host: AssistantHost, id: string, open: OpenApproval, decision: AssistantApprovalDecision): void {
		this.openApprovals.delete(id);
		this.pendingContents.delete(id);
		// Story 14: a diff card is applied or skipped (and the turn counts the skipped ones).
		if (open.edit && decision === 'deny') {
			open.turn.skippedEdits++;
		}
		const approval: AssistantStepApproval = open.edit ? (decision === 'deny' ? 'skipped' : 'applied') : decision;
		const outcome: StepDecision = { approval, detail: open.detail ?? open.summary };
		const own = open.turn.steps.findIndex((s) => s.id === id);
		if (own >= 0) {
			open.turn.steps[own] = { ...open.turn.steps[own], mark: decision === 'deny' ? 'failed' : 'ok', result: '', ...this.stepApproval(outcome) };
			open.turn.view = undefined;
		} else if (open.stepId) {
			this.recordDecision(open.turn, open.stepId, outcome);
		}
		host.approve(id, decision);
	}

	/** Manual check 2, (8.3): an approval's outcome on its tool's step row. */
	private recordDecision(turn: Turn, stepId: string, outcome: StepDecision): void {
		turn.decisions.set(stepId, outcome);
		const at = turn.steps.findIndex((s) => s.id === stepId);
		if (at >= 0) {
			turn.steps[at] = { ...turn.steps[at], ...this.stepApproval(outcome) };
		}
		turn.view = undefined;
	}

	/** Manual check (8.3): a step's approval fields (unmasked; masked when posted). */
	private stepApproval(decision: StepDecision | undefined): Pick<AssistantStepView, 'approval' | 'approvalDetail'> {
		return decision ? { approval: decision.approval, ...(decision.detail ? { approvalDetail: decision.detail } : {}) } : {};
	}

	/** Review 5: while a run goes, `approval` while any approval is open, else `question` while any question is, else `running`. */
	private openStatus(): AssistantStatus {
		return this.openApprovals.size > 0 ? 'approval' : this.openQuestions.size > 0 ? 'question' : 'running';
	}

	private closeOpen(): void {
		this.openQuestions.clear();
		this.openApprovals.clear();
	}

	private answered(id: string, answers: readonly string[]): void {
		const asked = this.openQuestions.get(id);
		const host = this.host;
		const turn = this.current;
		if (!asked || !host || !turn || answers.length !== asked.length || answers.some((a) => a.trim() === '')) {
			return;
		}
		// Review 20: the answers come by card index, and go back under each question's own (unmasked) text.
		const back: Record<string, string> = {};
		asked.forEach((q, i) => {
			back[q.question] = answers[i];
		});
		this.openQuestions.delete(id);
		this.status = this.openStatus();
		// Manual check 1: the question's own step row says what came of it (no second "Answered" row).
		const kept = asked.filter((q, i) => q.options.some((o) => isPick(o.label) && o.label === answers[i])).length;
		const label = askedText(asked.length, kept);
		// Manual check (8.3): the round kept on its step, so the history shows what was asked and answered.
		const qa = asked.slice(0, MAX_QA).map((q, i) => {
			const pick = q.options.find((o) => isPick(o.label))?.label ?? null;
			return { header: q.header, question: q.question, pick, answer: answers[i], kept: pick !== null && pick === answers[i] };
		});
		let at = -1;
		for (let i = turn.steps.length - 1; i >= 0 && at < 0; i--) {
			if (turn.steps[i].mark === 'running' && turn.steps[i].label.startsWith('Asking ')) {
				at = i;
			}
		}
		if (at >= 0) {
			turn.steps[at] = { ...turn.steps[at], label, qa };
			turn.view = undefined;
		} else {
			this.addStep(turn, { id: `p${++this.stepSeq}`, label, mark: 'info', result: '', qa });
		}
		host.answer(id, back);
		this.post();
	}

	/** The note the turn wrote, read from disk: its file and its frontmatter `status` (gone: none). */
	private readNote(turn: Turn): void {
		const file = turn.noteFile;
		if (!file) {
			return;
		}
		const text = readText(file);
		turn.note = text === null ? null : { file: relativePosix(turn.workspace, file), status: designNoteStatus(text) };
		// Story 6: its open decisions, for the preview card and the Build rule.
		turn.noteDecisions = text === null ? [] : openDecisions(text);
		turn.noteBlocking = text !== null && hasBlockingDecision(text);
		turn.view = undefined;
	}

	/** Story 9: the report a test turn wrote, read from disk (gone: none). */
	private readReport(turn: Turn): void {
		if (!turn.reportFile) {
			return;
		}
		const text = readText(turn.reportFile);
		turn.report = text === null ? null : testReportOf(text);
		turn.view = undefined;
	}

	/**
	 * Story 6: a Read of a design note in the workspace (the tool's own `file_path`, never the step's label)
	 * is the note the turn found, unless it wrote one (the existing-note question's run): its card shows it.
	 */
	private foundNote(turn: Turn, file: string | undefined): void {
		if (!file || !isDesignNote(path.basename(file)) || (turn.noteFile !== undefined && turn.written.has(turn.noteFile))) {
			return;
		}
		if (isInside(turn.workspace, file) && fs.existsSync(file)) {
			turn.noteFile = file;
		}
	}

	/** Story 6: deletes a session's files (logged when some could not be); `keepRecord`: its record stays. */
	private deleteSessionFiles(id: string, keepRecord = false): void {
		try {
			const failed = deleteSession(this.options.storageDir, id, keepRecord);
			if (failed.length > 0) {
				this.options.log(`Assistant: could not delete ${failed.length} file${failed.length === 1 ? '' : 's'} of a session.`);
			}
		} catch (err) {
			this.options.log(`Assistant: could not delete a session: ${this.mask(errorText(err))}`);
		}
	}

	/**
	 * Story 6: the conversation's session (and any it replaced) deleted; the next Send starts a new one.
	 * `keepRecords`: their records stay (dispose).
	 */
	private forgetSession(keepRecords = false): void {
		for (const id of [...this.retiredSessions, ...(this.sessionId ? [this.sessionId] : [])]) {
			this.deleteSessionFiles(id, keepRecords);
		}
		this.retiredSessions.clear();
		this.sessionId = undefined;
	}

	/** Story 6: the sessions of the windows that have gone, deleted (as the window starts; a test's seam too). */
	deleteStaleSessions(): number {
		let ids: string[] = [];
		try {
			ids = staleSessions(this.options.storageDir).filter((id) => id !== this.sessionId);
		} catch (err) {
			this.options.log(`Assistant: could not look for old sessions: ${this.mask(errorText(err))}`);
		}
		// Housekeeping, silent: only a deletion that fails is logged (by `deleteSessionFiles`).
		for (const id of ids) {
			this.deleteSessionFiles(id);
		}
		return ids.length;
	}

	/** Story 6, test seam: the conversation's session id (`undefined`: none yet). */
	get conversationSession(): string | undefined {
		return this.sessionId;
	}

	private turn(id: string): Turn | undefined {
		return this.turns.find((t) => t.id === id);
	}

	/**
	 * Story 8.12: the turn's changes are settled (kept or undone): its snapshots go, and Undo with them.
	 * Story 6 (manual check): a kept turn keeps its files' copies from before it, for viewing their diffs.
	 */
	private settleReview(turn: Turn, review: 'kept' | 'undone'): void {
		turn.review = review;
		turn.snapshots.clear();
		turn.createdFolders.clear();
		// Story 6 (manual check): a kept turn keeps both copies: its rows show its own change (before ↔ after it).
		turn.files = turn.files.map((f) => (review === 'kept' && turn.copiesKept ? f : { ...f, before: null, after: null }));
		if (review === 'undone') {
			turn.copiesKept = false;
		}
		this.turns.forEach((t) => (t.view = undefined));
	}

	/** Story 8.12: Keep: the turn's snapshots dropped, its buttons gone (the rows stay, as text). */
	keep(turnId: string): boolean {
		const turn = this.turn(turnId);
		if (!turn || turn.review !== 'pending') {
			return false;
		}
		this.settleReview(turn, 'kept');
		this.options.log('Assistant: the turn\'s changes kept.');
		this.post();
		return true;
	}

	/**
	 * Story 8.12: Undo: every file restored to its copy from before the turn (a file it created deleted;
	 * one over 1 MB left alone). A file changed since the turn ended asks first. A file that cannot be
	 * restored is an error line in the turn; the others are still restored.
	 */
	async undo(turnId: string): Promise<AssistantUndoOutcome> {
		const turn = this.turn(turnId);
		if (!turn || turn.review !== 'pending') {
			return 'none';
		}
		const files = turn.files.filter((f) => !f.tooLarge);
		const edited = files.filter((f) => readText(f.abs) !== f.after);
		if (edited.length > 0) {
			let go = false;
			try {
				go = await this.ui.confirmUndo(this.mask(undoLaterEditsText(edited.map((f) => f.path))));
			} catch (err) {
				this.options.log(`Assistant: the undo prompt failed: ${this.mask(errorText(err))}`);
			}
			if (!go || turn.review !== 'pending') {
				return 'cancelled';
			}
		}
		const failed: string[] = [];
		for (const f of files) {
			const uri = vscode.Uri.file(f.abs);
			try {
				if (f.before === null) {
					if (fs.existsSync(f.abs)) {
						await vscode.workspace.fs.delete(uri, { useTrash: false });
					}
				} else {
					await vscode.workspace.fs.writeFile(uri, Buffer.from(f.before, 'utf8'));
				}
			} catch (err) {
				failed.push(`${f.path} (${errorText(err)})`);
			}
		}
		// The folders the turn created for its new files go too, where they hold no file now (never a file).
		for (const folder of turn.createdFolders) {
			removeEmptyFolders(folder);
		}
		turn.notice = failed.length > 0 ? `Could not undo ${failed.join('; ')}.` : null;
		this.settleReview(turn, 'undone');
		this.readNote(turn);
		this.readReport(turn);
		this.options.log(failed.length > 0 ? `Assistant: the turn was undone, except: ${this.mask(failed.join('; '))}` : 'Assistant: the turn was undone.');
		this.post();
		await this.refreshStage();
		return 'undone';
	}

	/**
	 * Story 8.12: the left side of a file row's diff: `/<turn>/<path>` → its copy from before the turn. Story
	 * 6 (manual check): `/after/<turn>/<path>` → the file as a kept turn left it (read-only, like the other).
	 */
	private beforeContent(uri: vscode.Uri): string {
		const parts = uri.path.split('/').slice(1);
		const after = parts[0] === AFTER_SEGMENT;
		const [turnId, ...rest] = after ? parts.slice(1) : parts;
		const file = this.turn(turnId ?? '')?.files.find((f) => f.path === rest.join('/'));
		return (after ? file?.after : file?.before) ?? '';
	}

	/** Story 8.12: a file row's diff: its copy from before the turn (empty for a new file) ↔ the file now. */
	async openFileDiff(turnId: string, shown: string): Promise<boolean> {
		const turn = this.turn(turnId);
		// Story 6 (manual check): every turn whose copies are kept (pending or kept), not an undone one.
		const file = turn && turn.copiesKept && turn.review !== 'undone' ? turn.files.find((f) => !f.tooLarge && this.mask(f.path) === shown) : undefined;
		if (!turn || !file) {
			return false;
		}
		const left = vscode.Uri.from({ scheme: BEFORE_SCHEME, path: `/${turn.id}/${file.path}` });
		this.beforeChanged.fire(left);
		// Story 6 (manual check): a kept turn shows its own change (before it ↔ as it left the file); the turn
		// waiting for Keep or Undo, before it ↔ now (what Undo would put back).
		let right = vscode.Uri.file(file.abs);
		let title = `${path.basename(file.abs)} (before the turn) ↔ now`;
		if (turn.review === 'kept') {
			right = vscode.Uri.from({ scheme: BEFORE_SCHEME, path: `/${AFTER_SEGMENT}/${turn.id}/${file.path}` });
			this.beforeChanged.fire(right);
			const n = this.turns.indexOf(turn) + 1;
			title = `${path.basename(file.abs)} (before turn ${n}) ↔ (after turn ${n})`;
		} else if (!fs.existsSync(file.abs)) {
			await this.ui.info(this.mask(`${file.path} no longer exists, so there is no diff to show.`));
			return false;
		}
		try {
			await vscode.commands.executeCommand('vscode.diff', left, right, title, { preview: true });
			return true;
		} catch (err) {
			this.options.log(`Assistant: could not open the diff of ${this.mask(file.path)}: ${this.mask(errorText(err))}`);
			return false;
		}
	}

	/**
	 * Story 14: a pending diff card's Open diff: the file now ↔ the file with the card's hunk applied (before it
	 * runs). The hunk no longer in the file (or in it more than once): an info message; the card stays.
	 */
	async openEditDiff(id: string): Promise<boolean> {
		const open = this.openApprovals.get(id);
		const edit = open?.edit;
		if (!open || !edit) {
			return false;
		}
		const rel = relativePosix(open.turn.workspace, edit.file);
		const now = readText(edit.file);
		const applied = now === null ? undefined : applyEdit(now, edit.hunk.oldString, edit.hunk.newString, edit.hunk.replaceAll === true);
		if (applied === undefined) {
			this.options.log(`Assistant: the hunk of edit ${edit.index} is not in ${this.mask(rel)}; no diff.`);
			await this.ui.info(this.mask(hunkNotFoundText(rel)));
			return false;
		}
		this.pendingContents.set(id, applied);
		const right = vscode.Uri.from({ scheme: PENDING_SCHEME, path: `/${id}/${rel}` });
		this.beforeChanged.fire(right);
		try {
			await vscode.commands.executeCommand('vscode.diff', vscode.Uri.file(edit.file), right, `${path.basename(edit.file)} ↔ with edit ${edit.index}`, { preview: true });
			return true;
		} catch (err) {
			this.options.log(`Assistant: could not open the diff of ${this.mask(rel)}: ${this.mask(errorText(err))}`);
			return false;
		}
	}

	/** Story 14: a reopened Open diff whose card is decided (or whose run ended): the file's text now (`''`: none). */
	private pendingFileText(uri: vscode.Uri): string {
		const workspace = this.workspaceFolder();
		const rel = uri.path.split('/').slice(2).join('/');
		const file = workspace && rel ? path.resolve(workspace, rel) : undefined;
		return file && isInside(workspace!, file) ? readText(file) ?? '' : '';
	}

	/** Story 14, test seam: Open diff's right side of an open diff card (`undefined`: none shown). */
	pendingContent(id: string): string | undefined {
		return this.pendingContents.get(id);
	}

	/**
	 * Story 6 (manual check): the turn's note from its previous version (the copy before the latest turn that
	 * changed it; empty when that turn created it) ↔ the note now.
	 */
	async compareNotePrevious(turnId: string): Promise<boolean> {
		const turn = this.turn(turnId);
		const abs = turn && turn.review !== 'undone' ? turn.noteFile : undefined;
		const start = abs ? this.previousCopy(abs) : undefined;
		const file = start?.files.find((f) => f.abs === abs);
		if (!abs || !start || !file) {
			return false;
		}
		if (!fs.existsSync(abs)) {
			await this.ui.info(this.mask(`${file.path} no longer exists, so there is no diff to show.`));
			return false;
		}
		const left = vscode.Uri.from({ scheme: BEFORE_SCHEME, path: `/${start.id}/${file.path}` });
		this.beforeChanged.fire(left);
		try {
			await vscode.commands.executeCommand('vscode.diff', left, vscode.Uri.file(abs), `${path.basename(abs)} (previous version) ↔ now`, { preview: true });
			return true;
		} catch (err) {
			this.options.log(`Assistant: could not open the diff of ${this.mask(file.path)}: ${this.mask(errorText(err))}`);
			return false;
		}
	}

	/**
	 * Story 8.12: a next-step button (Open note; story 8.7: Open pipeline, Show problems, Open graph; story 9: Test the pipeline, Open report;
	 * story 73: Add test samples to Test mapping; epic 9 story 2: Write unit tests, Show in Testing view).
	 */
	async turnAction(turnId: string, action: string): Promise<void> {
		const turn = this.turn(turnId);
		if (!turn || turn.review === 'undone') {
			return;
		}
		if (action === OPEN_NOTE_ACTION && turn.noteFile && fs.existsSync(turn.noteFile)) {
			await vscode.window.showTextDocument(vscode.Uri.file(turn.noteFile), { preview: false });
		} else if (action === OPEN_PIPELINE_ACTION && turn.pipelineFile && fs.existsSync(turn.pipelineFile)) {
			await vscode.window.showTextDocument(vscode.Uri.file(turn.pipelineFile), { preview: false });
		} else if (action === SHOW_PROBLEMS_ACTION && turn.pipelineFile) {
			await vscode.commands.executeCommand(SHOW_PROBLEMS_COMMAND);
		} else if (action === OPEN_GRAPH_ACTION && turn.pipelineFile && fs.existsSync(turn.pipelineFile)) {
			await this.showGraphOf(vscode.Uri.file(turn.pipelineFile));
			turn.graphHidden = this.options.graphHidden?.(vscode.Uri.file(turn.pipelineFile)) === true;
			turn.view = undefined;
			this.post();
		} else if (action === TEST_PIPELINE_ACTION && turn.command === 'build') {
			// Story 9: a test turn on this build turn's pipeline.
			await this.run('/test', 'test', turn.id);
		} else if (action === OPEN_REPORT_ACTION && turn.reportFile && fs.existsSync(turn.reportFile)) {
			await vscode.window.showTextDocument(vscode.Uri.file(turn.reportFile), { preview: false });
		} else if (action === WRITE_UNIT_TESTS_ACTION && (turn.command === 'build' || turn.command === 'test')) {
			// Epic 9, story 2: a `/unittests` turn on this turn's pipeline.
			await this.run('/unittests', 'unittests', turn.id);
		} else if (action === SHOW_IN_TESTING_ACTION && isTestCommand(turn.command) && this.options.unitTests) {
			// Epic 9, story 2: the Testing view, running the turn's test file (only while it is there).
			const file = existingTestFile(turn.testPipeline);
			if (file) {
				this.options.log(`Assistant: Show in Testing view: running ${this.mask(relativePosix(turn.workspace, file))}.`);
				await vscode.commands.executeCommand('workbench.view.testing.focus');
				await this.options.unitTests.runFile(vscode.Uri.file(file));
			}
		} else if (action === FIX_FROM_REPORT_ACTION && turn.command === 'test' && turn.reportFile) {
			// Story 72: the pick, then the change run on the report's pipeline (never by itself).
			await this.fixFromReport(turn.reportFile, turn.id);
		} else if (action === ADD_TEST_SAMPLES_ACTION && isTestCommand(turn.command) && turn.testPipeline && this.options.addTestSamples) {
			// Story 73: never automatic; the samples' own messages say what was added.
			await this.options.addTestSamples(vscode.Uri.file(turn.testPipeline));
		}
	}

	/** Story 72: Fix from the report on `report` (absolute): `reportFixOf`, and off when its pipeline is not in the folder. */
	private fixOf(report: string | undefined): ReturnType<typeof reportFixOf> {
		const fix = reportFixOf(report);
		if (fix.kind !== 'on') {
			return fix;
		}
		const hint = this.testHintOf(fix.pipeline);
		return hint === null ? fix : { kind: 'off', hint };
	}

	/**
	 * Story 72: Fix from the report on `report` (absolute): while it is on, the pick ("All N items", then each item as
	 * "<number>. <title>"; Escape: nothing runs), then a change run on the report's pipeline that applies the report
	 * (the picked item only, or every one), each hunk its diff card. Off (checked again after the pick) or busy: a
	 * message says why, nothing runs; `turnId`, the card it was clicked on, is shown again (off, with its hint).
	 */
	async fixFromReport(report: string, turnId?: string): Promise<FixOutcome> {
		const off = (fix: ReturnType<typeof reportFixOf>): FixOutcome => {
			const hint = fix.kind === 'off' ? fix.hint : NO_FIX_REPORT_HINT;
			this.options.log(`Assistant: Fix from the report is off (${this.mask(hint)}).`);
			void this.ui.info(this.mask(fixOffText(hint)));
			const t = turnId !== undefined ? this.turn(turnId) : undefined;
			if (t) {
				t.view = undefined;
			}
			this.post();
			return 'disabled';
		};
		const busy = (): FixOutcome => {
			void this.ui.info(FIX_BUSY_TEXT);
			return 'busy';
		};
		const fix = this.fixOf(report);
		if (fix.kind !== 'on') {
			return off(fix);
		}
		if (this.claimed) {
			return busy();
		}
		const picks: FixPickItem[] = [
			{ label: fixAllItemsLabel(fix.items.length) },
			...fix.items.map((item) => ({ label: this.mask(fixItemLabel(item)), item })),
		];
		const chosen = await this.pickFixItem(picks);
		if (!chosen) {
			this.options.log('Assistant: Fix from the report cancelled.');
			return 'cancelled';
		}
		// The report or the pipeline may have changed while the pick was open.
		const again = this.fixOf(report);
		if (again.kind !== 'on') {
			return off(again);
		}
		if (this.claimed) {
			return busy();
		}
		const workspace = this.workspaceFolder();
		const shown = workspace && isInside(workspace, report) ? relativePosix(workspace, report) : path.basename(report);
		return this.run(fixTurnText(shown, chosen.item), 'change', undefined, { fix: { report, pipeline: again.pipeline, ...(chosen.item ? { item: chosen.item } : {}) } });
	}

	/**
	 * Story 72: the editor's Fix from the report on a pipeline (its URI; absent: the active editor's): Ask RPCN Assistant
	 * on it (attached, the view focused), then the pick and the run on its `<name>.test-report.md`.
	 */
	async fixFromReportOf(target?: unknown): Promise<FixOutcome | AssistantAskOutcome> {
		const uri = target instanceof vscode.Uri ? target : vscode.window.activeTextEditor?.document.uri;
		const asked = await this.askAbout(uri);
		if (asked === 'queued') {
			void this.ui.info(FIX_BUSY_TEXT);
		}
		if (asked !== 'attached' || !uri) {
			return asked;
		}
		return this.fixFromReport(reportOfPipeline(uri.fsPath));
	}

	/** Story 72: Fix from the report's pick (a test may replace it): the entry chosen, `undefined` on Escape. */
	pickFixItem: (items: FixPickItem[]) => Thenable<FixPickItem | undefined> = (items) =>
		vscode.window.showQuickPick(items, { title: FIX_FROM_REPORT_LABEL, placeHolder: 'Apply all of the report\'s proposed changes, or one' });

	/** Story 8.12: a reply's link: an http(s) page in the browser, a workspace file in the editor; anything else nothing. */
	async openLink(href: string): Promise<LinkTarget> {
		const target = linkTarget(href, this.workspaceFolder());
		if (target?.kind === 'external') {
			await this.ui.openExternal(vscode.Uri.parse(target.url, true));
		} else if (target?.kind === 'file' && fs.existsSync(target.path) && fs.statSync(target.path).isFile()) {
			await vscode.window.showTextDocument(vscode.Uri.file(target.path), { preview: true });
		} else {
			return undefined;
		}
		return target;
	}

	/** Story 8.12: New conversation: a run going is stopped first; then the turns and their snapshots go. */
	async newConversation(): Promise<void> {
		// A run claimed but not yet started has no host to stop: tried again until no run is going.
		while (this.going) {
			const going = this.going;
			this.stop();
			await Promise.race([going, new Promise((r) => setTimeout(r, 100))]);
		}
		this.turns = [];
		this.current = undefined;
		this.closeOpen();
		this.error = null;
		this.status = 'idle';
		// Story 13: the attachment goes with the conversation.
		this.attachment = undefined;
		this.attachmentFresh = false;
		this.pendingAttachment = undefined;
		// Story 6: never resumed across a new conversation: its session's files go.
		this.forgetSession();
		this.options.log('Assistant: a new conversation.');
		this.post();
		await this.refreshStage();
	}

	/** Manual check 4: a step's duration from its start to `now` (none when its start is unknown). */
	private stepDuration(turn: Turn, id: string, now: number): { durationMs?: number } {
		const start = turn.stepStarts.get(id);
		turn.stepStarts.delete(id);
		return start === undefined ? {} : { durationMs: Math.max(0, Math.round(now - start)) };
	}

	/** Story 10: the skills fields of a state (what `recheckSkills` compares). */
	private static skillsKey(m: AssistantStateMessage): string {
		return JSON.stringify([m.access, m.skills, m.skillsProblem, m.skillsLatest]);
	}

	/** Story 10: posts the state when the skills copy's check gives another result than the last one posted. */
	recheckSkills(): void {
		if (AssistantView.skillsKey(this.state()) !== this.postedSkills) {
			this.post();
		}
	}

	private post(): void {
		// Story 6: the stage from the files, on the view's first state after activation (once the view is resolved).
		if (!this.stageLookedUp && this.view) {
			void this.refreshStage();
		}
		this.trackWaiting();
		const message = this.state();
		this.postedSkills = AssistantView.skillsKey(message);
		this.posted.push(message);
		if (this.posted.length > MAX_POSTED) {
			this.posted.splice(0, this.posted.length - MAX_POSTED);
		}
		if (this.view && this.ready) {
			void this.view.webview.postMessage(message);
		}
		this.changed.fire();
	}
}
