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
//
// Story 81: the view is split along its concerns, in `assistantView/`, each module reaching the view only through
// one `ViewContext` of arrow-function accessors built in the constructor: `viewTypes.ts` (the types, constants and
// `ViewContext`), `viewFiles.ts` (the pure helpers), `turns.ts` (one turn's steps, reply, note and report),
// `gating.ts` (access, runtime, binary, workspace and skills), `turnView.ts` (a turn as posted), `stageStrip.ts`
// (the stage strip), `approvals.ts` (open questions and approvals, the session memory), `review.ts` (Keep / Undo
// and the diffs), `attachment.ts` (the attached pipeline and its chips) and `turnActions.ts` (a turn's buttons and
// a reply's links). The view keeps the webview provider, `receive`, `post` and `mask`, the wiring, the public
// methods and test seams (one-line delegates where they moved), and for now the run core (`run`, `runClaimed`),
// the host events (`event`) and the session files: story 83 moves them. This file re-exports every name it
// exported before the split.

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as vscode from 'vscode';
import {
	COMMAND_HINTS, COMMAND_SKILLS, existingTestsText, formatDuration, lintRoundLabel, MAX_LINT_REVISIONS, MAX_REQUEST_CHARS, MAX_TURNS, orderOptions, parseAssistantWebviewMessage, parseCommand,
	ASK_ASSISTANT_COMMAND, FIX_FROM_REPORT_LABEL, type AssistantApprovalDecision, type AssistantCommand, type AssistantMode, type AssistantOutcome, type AssistantQuestionsView, type AssistantStartChipId,
	type AssistantStateMessage, type AssistantStatus, type AssistantHostMessage, type AssistantAccess as AccessState,
} from '../../shared/assistantProtocol';
import { errorText } from '../../shared/errorText';
import { addedDeviations, isDesignNote } from '../../core/designNote';
import { testFileOf } from '../../core/testCases';
import { noteOfFile } from './assistantStage';
import { deleteSession, recordSession, removeStaleAgentTmps, staleSessions } from '../assistant/env';
import type { AssistantEvent, AssistantHost, AssistantHostFactory } from '../assistant/host';
import type { RuntimeView } from './assistantRuntime';
import type { BinaryState } from '../redpandaConnect/binary';
import { INSTALL_RUNTIME_COMMAND, UPDATE_RUNTIME_COMMAND } from './assistantRuntime';
import { TRY_LATEST_SKILLS_COMMAND } from './assistantSkills';
import { isInside, relativePosix } from '../assistant/rules';
import { webviewHtml } from '../graphPanel/html';
import { hostOf, SET_UP_ASSISTANT_ACCESS_COMMAND, TEST_CONNECTION_COMMAND } from './assistantAccess';
import { Approvals } from './assistantView/approvals';
import { Attachment } from './assistantView/attachment';
import { canStart, Gating } from './assistantView/gating';
import { Review } from './assistantView/review';
import { StageStrip } from './assistantView/stageStrip';
import { showGraphOf, TurnActions } from './assistantView/turnActions';
import { addReply, addStep, foundNote, readNote, readReport, recordDecision, stepApproval, stepDuration, turnNote, turnPipeline } from './assistantView/turns';
import { times, TurnView } from './assistantView/turnView';
import { existingTestFile, firstMissingFolder, isTestCommand, maskHome, readBytes, readText, reportOfPipeline, turnFiles } from './assistantView/viewFiles';
import {
	ASSISTANT_VIEW_ID, BEFORE_SCHEME, FIX_FROM_REPORT_COMMAND, MAX_KEPT_COPY_BYTES, PENDING_SCHEME, RUN_ASSISTANT_COMMAND,
	type AssistantAskOutcome, type AssistantRunOutcome, type AssistantRunStart, type AssistantTestAccess, type AssistantUndoOutcome, type AssistantViewOptions, type AssistantViewUi,
	type FixOutcome, type FixPickItem, type FixTarget, type LinkTarget, type SkillsChoice, type Turn, type ViewContext,
} from './assistantView/viewTypes';

export {
	ASSISTANT_VIEW_ID, BEFORE_SCHEME, FIX_FROM_REPORT_COMMAND, MAX_KEPT_COPY_BYTES, PENDING_SCHEME, RUN_ASSISTANT_COMMAND, SHOW_PROBLEMS_COMMAND, STAGE_REFRESH_MS,
	type AssistantAskOutcome, type AssistantRunOutcome, type AssistantRunStart, type AssistantTestAccess, type AssistantUndoOutcome, type AssistantViewOptions, type AssistantViewUi,
	type FixOutcome, type FixPickItem, type LinkTarget, type SkillsChoice, type SkillsCopy, type SkillsSource, type TurnFile, type TurnSnapshot,
} from './assistantView/viewTypes';
export {
	bundledSkillsDir, existingTestFile, existingTestsHint, firstMissingFolder, hasTestSamples, isPipelineFileName, linkTarget, maskHome, pipelineExistsForBuild, pipelineOfNote,
	removeEmptyFolders, reportOfPipeline, SKILLS_CHECKOUT_FILES, skillsCopy, skillsSourceOf, testSamplesOfPipeline, turnFiles,
} from './assistantView/viewFiles';

/** How many of the posted messages `posted` keeps (test seam). */
const MAX_POSTED = 200;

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
	/** Story 6 (manual check), test seam: the cap of the copies kept for viewing. */
	keptCopyBytes = MAX_KEPT_COPY_BYTES;
	/** Story 72: Fix from the report's pick (a test may replace it): the entry chosen, `undefined` on Escape. */
	pickFixItem: (items: FixPickItem[]) => Thenable<FixPickItem | undefined> = (items) =>
		vscode.window.showQuickPick(items, { title: FIX_FROM_REPORT_LABEL, placeHolder: 'Apply all of the report\'s proposed changes, or one' });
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
	private factory: AssistantHostFactory;
	private host: AssistantHost | undefined;
	private status: AssistantStatus = 'idle';
	/** Story 8.12: the conversation, oldest first. */
	private turns: Turn[] = [];
	private turnSeq = 0;
	private stepSeq = 0;
	/** The turn of the run going now. */
	private current: Turn | undefined;
	private error: string | null = null;
	/** Story 6: the conversation's agent session (the host's `session` event), resumed by each later Send. */
	private sessionId: string | undefined;
	/** Story 6: earlier sessions of this conversation a resume replaced (deleted once the run ends). */
	private readonly retiredSessions = new Set<string>();
	/** Story 81: what the modules see of the view. */
	private readonly ctx: ViewContext;
	private readonly gating: Gating;
	private readonly stage: StageStrip;
	private readonly turnViews: TurnView;
	private readonly approvals: Approvals;
	private readonly review: Review;
	private readonly attachments: Attachment;
	private readonly actions: TurnActions;

	constructor(private readonly options: AssistantViewOptions) {
		this.factory = options.hostFactory;
		// The modules are assigned after `ctx` (its closures read them when called): no module constructor may call
		// a `ctx` member while it is being constructed.
		this.ctx = {
			options,
			ui: () => this.ui,
			post: () => this.post(),
			mask: (text) => this.mask(text),
			now: () => this.now(),
			workspaceFolder: () => this.gating.workspaceFolder(),
			workspaceFolders: () => this.gating.workspaceFolders(),
			turns: () => this.turns,
			turn: (id) => this.turn(id),
			current: () => this.current,
			attachment: () => this.attachments.file,
			claimed: () => this.claimed,
			resolved: () => this.view !== undefined,
			visible: () => this.view?.visible === true,
			host: () => this.host,
			setStatus: (status) => {
				this.status = status;
			},
			state: () => this.state(),
			refreshStage: () => this.refreshStage(),
			run: (request, command, fromTurn, start) => this.run(request, command, fromTurn, start),
			nextStepId: () => `p${++this.stepSeq}`,
			testHintOf: (pipeline) => this.stage.testHintOf(pipeline),
			computeStage: () => this.stage.computeStage(),
			approvalsOf: (turn) => this.approvals.approvalsOf(turn),
			approval: (id) => this.approvals.approval(id),
			dropPendingContent: (id) => this.review.dropPending(id),
			askAbout: (target) => this.askAbout(target),
			keptCopyBytes: () => this.keptCopyBytes,
			pickFixItem: (items) => this.pickFixItem(items),
		};
		this.gating = new Gating(this.ctx);
		this.stage = new StageStrip(this.ctx);
		this.turnViews = new TurnView(this.ctx);
		this.approvals = new Approvals(this.ctx);
		this.review = new Review(this.ctx);
		this.attachments = new Attachment(this.ctx);
		this.actions = new TurnActions(this.ctx);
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
			this.review.beforeChanged,
			options.access.onDidChange(() => {
				// The mask may have changed: every turn is masked again.
				this.turns.forEach((t) => (t.view = undefined));
				this.post();
			}),
			// Any lookup of the runtime (an install or removal ending among them) replaces what a run's host found.
			options.runtime.onDidChange(() => {
				this.gating.clearRuntimeGone();
				this.post();
			}),
			options.onBinaryChange(() => this.post()),
			// Story 10: a downloaded copy swapped in (or its record changed).
			...(options.skills ? [options.skills.onDidChange(() => this.post())] : []),
			vscode.workspace.onDidChangeWorkspaceFolders(() => this.post()),
			// Story 9: the active editor's pipeline is `/test`'s: the stage is looked up again (debounced, only while the view shows).
			vscode.window.onDidChangeActiveTextEditor(() => this.stage.schedule()),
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
				onDidChange: this.review.beforeChanged.event,
				provideTextDocumentContent: (uri) => this.review.beforeContent(uri),
			}),
			// Story 14: the right side of a diff card's Open diff (the file with its hunk applied).
			vscode.workspace.registerTextDocumentContentProvider(PENDING_SCHEME, {
				onDidChange: this.review.beforeChanged.event,
				provideTextDocumentContent: (uri) => this.pendingContent(uri.path.split('/')[1] ?? '') ?? this.review.pendingFileText(uri),
			}),
		];
	}

	dispose(): void {
		this.stage.dispose();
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
	setAccessForTest(next: AssistantTestAccess): Promise<void> {
		return this.gating.setAccessForTest(next);
	}

	/** Story 13: Ask RPCN Assistant (`attachment.ts`). */
	askAbout(target?: unknown): Promise<AssistantAskOutcome> {
		return this.attachments.askAbout(target);
	}

	/** Story 13: the attachment chip's ×; nothing while a run goes. */
	detach(): boolean {
		return this.attachments.detach();
	}

	/** Story 13, test seam: the attached pipeline (absolute; `undefined`: none). */
	get attached(): string | undefined {
		return this.attachments.file;
	}

	/** Story 13: a start chip (`attachment.ts`). */
	startChip(chip: AssistantStartChipId): Promise<AssistantRunOutcome> {
		return this.attachments.startChip(chip);
	}

	get visible(): boolean {
		return this.view?.visible === true;
	}

	/** Whether a run is going. */
	get running(): boolean {
		return this.host !== undefined;
	}

	/** Story 8.2: the runtime, as last looked up (or as a run's host found it). */
	runtime(): RuntimeView {
		return this.gating.runtime();
	}

	/** Story 8.2, story 10: the skills copy a run uses, or why `skillsPath` gives none (`gating.ts`). */
	skills(): SkillsChoice {
		return this.gating.skills();
	}

	/** Story 10: the binary state a request sees (the test seam's too). */
	currentBinary(): BinaryState {
		return this.gating.binary();
	}

	/** Whether a request can start now, and if not, why. */
	accessState(): AccessState {
		return this.gating.access().state;
	}

	/** `text` as the view shows and logs it: credentials and the home folder masked. */
	mask(text: string): string {
		return maskHome(this.options.access.mask(text), [os.homedir(), process.env.HOME ?? '']);
	}

	/** Story 8.5, test seam: the keys allowed for this session, in the order allowed. */
	sessionKeys(): readonly string[] {
		return this.approvals.sessionKeys();
	}

	/** Story 8.5, test seam: the session memory emptied (as a reload empties it). */
	forgetSessionForTest(): void {
		this.approvals.forgetSessionForTest();
	}

	/** Story 6: the stage looked up again from the files, then posted (`stageStrip.ts`; a test's seam too). */
	refreshStage(): Promise<void> {
		return this.stage.refresh();
	}

	/** The state as posted (masked). */
	state(): AssistantStateMessage {
		const q = this.approvals.firstQuestion();
		const questions: AssistantQuestionsView | null = q ? {
			id: q.id,
			questions: q.asked.map((x) => ({
				question: this.mask(x.question),
				header: this.mask(x.header),
				multiSelect: x.multiSelect,
				options: orderOptions(x.options.map((o) => ({ label: this.mask(o.label), description: this.mask(o.description) }))),
			})),
		} : null;
		const access = this.gating.access();
		const folder = this.gating.workspaceFolder();
		// Story 6: the stage from the latest note (this conversation's, else the workspace's), its folder the strip's (as last looked up).
		const { stage, buildHint, testHint, unitTestsNote } = this.stage.cache;
		const strip = this.stage.cache.folder ?? folder;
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
				pinned: this.gating.pinned(),
				installed: access.runtime.kind === 'outdated' ? access.runtime.installed : null,
				error: access.runtime.kind === 'failed' ? this.mask(access.runtime.error) : null,
			},
			skills: access.skills.kind === 'bad' ? null : access.skills.kind,
			skillsProblem: access.skills.kind === 'bad' ? access.skills.problem : null,
			skillsLatest: access.skills.kind === 'latest' ? { sha: access.skills.sha.slice(0, 7), date: access.skills.date } : null,
			status: this.status,
			turns: this.turns.map((t) => this.turnViews.turnView(t)),
			folder: strip ? this.mask(path.basename(strip)) : null,
			stage,
			buildHint: buildHint === null ? null : this.mask(buildHint),
			testHint: testHint === null ? null : this.mask(testHint),
			changeHint: ((h) => (h === null ? null : this.mask(h)))(this.attachments.changeHint()),
			unitTestsNote: unitTestsNote === null ? null : this.mask(unitTestsNote),
			questions,
			error: this.error === null ? null : this.mask(this.error),
			model: this.mask(settings.model),
			modelNotAllowed: access.state === 'modelNotAllowed' && failure?.model ? this.mask(failure.model) : null,
			host,
			accessMessage: access.state === 'keyRefused' && failure?.message ? this.mask(failure.message) : null,
			accessOrigin: failure && failure.kind === access.state ? failure.origin : null,
			attachment: this.attachments.view(),
			startChips: this.attachments.startChips(),
		};
	}

	resolveWebviewView(view: vscode.WebviewView): void {
		this.viewSubscriptions.forEach((s) => s.dispose());
		this.view = view;
		this.ready = false;
		this.gating.lookUp();
		view.webview.options = { enableScripts: true, localResourceRoots: [vscode.Uri.joinPath(this.options.extensionUri, 'dist')] };
		view.webview.html = webviewHtml(view.webview, this.options.extensionUri, 'assistant', 'RPCN AI Assistant');
		this.viewSubscriptions = [
			view.webview.onDidReceiveMessage((raw: unknown) => this.receive(raw)),
			view.onDidChangeVisibility(() => {
				if (!view.visible) {
					// Not retained while hidden: the page loads again (and posts `ready`) when shown.
					this.ready = false;
				} else {
					this.gating.lookUp();
					// Story 10: a downloaded copy deleted meanwhile.
					this.recheckSkills();
					// Story 9: an editor change while hidden is looked up once it shows again.
					this.stage.schedule();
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
				this.approvals.answered(m.id, m.answers);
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
		if (fix && this.stage.testHintOf(fix.pipeline) !== null) {
			this.options.log(`Assistant: Fix from the report has no pipeline in the workspace folder (${this.stage.testHintOf(fix.pipeline)})`);
			this.post();
			return Promise.resolve('disabled');
		}
		// Story 14: `/change` needs an attached pipeline in the folder (NO_PIPELINE: the hint, no run).
		if (cmd === 'change' && !fix && this.attachments.changeHint() !== null) {
			this.options.log(`Assistant: /change has no attached pipeline in the workspace folder (${this.attachments.changeHint()})`);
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
		const describing = this.attachments.file !== undefined && parsed.command === 'design' && this.turns.some((t) => t.mode === 'describe' && t.describedPipeline === this.attachments.file);
		const mode = start?.mode ?? (this.attachments.file && parsed.command === null && cmd === 'design' && fromTurn === undefined ? 'explain' : describing ? 'describe' : undefined);
		if (mode !== undefined && this.attachments.attachHint() !== null) {
			this.options.log(`Assistant: ${mode} has no attached pipeline in the workspace folder (${this.attachments.attachHint()})`);
			this.post();
			return Promise.resolve('disabled');
		}
		// Story 8.7: the state's build hint, from the stage's note as it is on disk now (a chip: its own turn's note).
		if (cmd === 'build') {
			let hint: string | null;
			if (fromTurn !== undefined) {
				hint = this.stage.noteBuildHint(turnNote(this.turn(fromTurn)));
			} else {
				this.stage.computeStage();
				hint = this.stage.cache.buildHint;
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
				hint = this.stage.testHintOf(turnPipeline(this.turn(fromTurn)));
			} else {
				this.stage.computeStage();
				hint = this.stage.cache.testHint;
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
			this.attachments.attachPending();
		});
		this.going = going;
		return going;
	}

	private async runClaimed(text: string, command: AssistantCommand, prompt: string, fromTurn?: string, mode?: AssistantMode, fix?: FixTarget): Promise<AssistantRunOutcome> {
		await this.options.access.ready;
		const apiKey = await this.options.access.apiKey();
		// Review 1, 3: looked up again, and the skills path checked against the workspace, at each run's start.
		const runtime = this.gating.lookUp();
		// Story 10: the copy checked again (a deleted download is posted at once).
		this.recheckSkills();
		const { state: access, skills } = this.gating.access();
		const binary = this.gating.binary();
		const workspace = this.gating.workspaceFolder();
		if (!canStart(access) || binary.kind !== 'ok' || !workspace || !apiKey || skills.kind === 'bad' || runtime.kind !== 'installed' || this.options.runtime.busy) {
			this.post();
			return this.options.runtime.busy ? 'runtimeInstalling' : access === 'ready' || access === 'unreachable' ? 'noAccess' : access;
		}
		// Story 8.7: a build runs from the stage's note (in the workspace folder the agent writes in).
		const note = command === 'build' ? (fromTurn !== undefined ? turnNote(this.turn(fromTurn)) : this.stage.stageNote()) : undefined;
		if (command === 'build' && (!note || !isInside(workspace, note) || this.stage.noteBuildHint(note) !== null)) {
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
		const pipeline = testing ? (fromTurn !== undefined ? turnPipeline(this.turn(fromTurn)) : this.stage.stagePipeline()) : fix ? fix.pipeline : mode !== undefined || changing ? this.attachments.file : undefined;
		if ((testing || mode !== undefined || changing) && (!pipeline || !isInside(workspace, pipeline) || this.stage.testHintOf(pipeline) !== null)) {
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
		this.attachments.runStarted();
		// Story 8.3: an unreachable endpoint is not sticky: a new run tries again.
		this.options.access.runStarting();
		this.approvals.closeOpen();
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
				isRemembered: (key) => this.approvals.isRemembered(key),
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
				this.review.settleReview(t, 'kept');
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
		this.approvals.closeOpen();
		this.review.clearPending();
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
		if (this.gating.runtimeGone()) {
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
			...s, mark: outcome === 'done' ? 'ok' : 'failed', result: outcome === 'stopped' ? 'stopped' : s.result, ...stepDuration(turn, s.id, now),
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
		readReport(turn);
		turn.review = turn.files.some((f) => !f.tooLarge) ? 'pending' : 'none';
		turn.copiesKept = turn.review === 'pending';
		if (turn.review === 'none') {
			turn.snapshots.clear();
			turn.createdFolders.clear();
		}
		readNote(turn);
		this.review.capCopies();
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
		await showGraphOf(uri, this.ctx);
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
				addStep(turn, { id: `p${++this.stepSeq}`, label: event.text, mark: 'info', result: '' });
				break;
			case 'step': {
				// Story 8.7: a build runs from its own note: a Read of another note does not replace it (story 9: nor a test's Read).
				// Story 13: an explain turn reads; its note card is none.
				if (turn.command === 'design' && turn.mode !== 'explain') {
					foundNote(turn, event.readPath);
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
				addStep(turn, {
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
					turn.steps[i] = { ...turn.steps[i], mark: event.ok ? 'ok' : 'failed', result, ...stepApproval(decision), ...stepDuration(turn, event.id, this.now()) };
				}
				// Story 8.7: a lint round's outcome (none from the host: by the step's own mark).
				const round = turn.lintRounds.find((r) => r.stepId === event.id);
				if (round && round.outcome === undefined) {
					round.outcome = event.lint ?? { errors: event.ok ? 0 : 1, first: event.ok ? null : event.result || null };
				}
				break;
			}
			case 'reply':
				addReply(turn, event.text);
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
				this.approvals.openQuestion(event.id, event.questions);
				this.status = this.approvals.openStatus();
				break;
			case 'approval': {
				// Story 14: a change turn's Edit of an existing file is a diff card (its hunk, its number; never for the session).
				const file = event.detail !== undefined ? path.resolve(turn.workspace, event.detail) : undefined;
				const edit = turn.command === 'change' && event.tool === 'Edit' && event.edit && event.sessionKey === null && file && isInside(turn.workspace, file) && fs.existsSync(file)
					? { hunk: event.edit, file, index: ++turn.editCards } : undefined;
				// Story 8.5: a card in the turn, until decided (`approvalDecided`) or withdrawn.
				this.approvals.openApproval(event.id, {
					turn, summary: event.summary, detail: event.detail, sessionKey: event.sessionKey ?? null, stepId: event.stepId, tool: event.tool, ...(edit ? { edit } : {}),
				});
				this.status = this.approvals.openStatus();
				// Manual check 2: the approval folds into its tool's step row; with no such row, one row of its own.
				if (!(event.stepId && turn.steps.some((s) => s.id === event.stepId && s.mark === 'running'))) {
					addStep(turn, { id: event.id, label: `Asks to ${event.summary}`, mark: 'running', result: '' });
				}
				break;
			}
			case 'remembered':
				// Story 8.5: allowed without a card; its step row says so.
				if (event.stepId) {
					recordDecision(turn, event.stepId, { approval: 'remembered', detail: undefined });
				}
				this.options.log(`Assistant: allowed for this session: ${this.mask(event.sessionKey)}.`);
				break;
			case 'withdrawn':
				// Review 5: the agent no longer waits for it (its request was aborted).
				this.approvals.withdraw(event.id);
				this.status = this.approvals.openStatus();
				break;
			case 'fileWritten':
				turn.written.add(event.path);
				if (isDesignNote(path.basename(event.path)) && isInside(turn.workspace, event.path) && turn.mode !== 'explain') {
					turn.noteFile = event.path;
					readNote(turn);
				}
				// Story 9: the tested pipeline's report a test turn wrote: its card (another pipeline's report: none).
				if (isTestCommand(turn.command) && turn.testPipeline && path.resolve(event.path) === reportOfPipeline(turn.testPipeline) && isInside(turn.workspace, event.path)) {
					turn.reportFile = event.path;
					readReport(turn);
				}
				break;
			case 'result':
				this.approvals.closeOpen();
				this.status = event.stopped ? 'stopped' : 'done';
				if (!event.stopped && turn.reply === '' && event.text) {
					addReply(turn, event.text);
				}
				{
					// Manual check 4: how long it took, and how much of that waited on the user.
					const { elapsedMs, waitingMs } = times(turn, () => this.now());
					const waited = waitingMs >= 1000 ? `, ${formatDuration(waitingMs)} waiting on you` : '';
					this.options.log(`Assistant: the run ${event.stopped ? 'was stopped' : 'ended'} after ${formatDuration(elapsedMs)}${waited}.`);
				}
				break;
			case 'error':
				this.approvals.closeOpen();
				if (event.runtimeMissing) {
					// Story 8.2, review 3: the runtime went after the view's check: its state shows (until the next
					// lookup), not an error line, and the request is not left as if it ran: its turn goes.
					this.gating.markRuntimeGone();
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

	/** Story 8.5: an approval card's decision (`approvals.ts`). */
	decideApproval(id: string, decision: AssistantApprovalDecision): boolean {
		return this.approvals.decideApproval(id, decision);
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

	/** Story 8.12: Keep (`review.ts`). */
	keep(turnId: string): boolean {
		return this.review.keep(turnId);
	}

	/** Story 8.12: Undo (`review.ts`). */
	undo(turnId: string): Promise<AssistantUndoOutcome> {
		return this.review.undo(turnId);
	}

	/** Story 8.12: a file row's diff (`review.ts`). */
	openFileDiff(turnId: string, shown: string): Promise<boolean> {
		return this.review.openFileDiff(turnId, shown);
	}

	/** Story 14: a pending diff card's Open diff (`review.ts`). */
	openEditDiff(id: string): Promise<boolean> {
		return this.review.openEditDiff(id);
	}

	/** Story 14, test seam: Open diff's right side of an open diff card (`undefined`: none shown). */
	pendingContent(id: string): string | undefined {
		return this.review.pendingContent(id);
	}

	/** Story 6 (manual check): the turn's note from its previous version ↔ the note now (`review.ts`). */
	compareNotePrevious(turnId: string): Promise<boolean> {
		return this.review.compareNotePrevious(turnId);
	}

	/** Story 8.12: a next-step button (`turnActions.ts`). */
	turnAction(turnId: string, action: string): Promise<void> {
		return this.actions.turnAction(turnId, action);
	}

	/** Story 72: Fix from the report on `report` (absolute; `turnActions.ts`). */
	fixFromReport(report: string, turnId?: string): Promise<FixOutcome> {
		return this.actions.fixFromReport(report, turnId);
	}

	/** Story 72: the editor's Fix from the report on a pipeline (`turnActions.ts`). */
	fixFromReportOf(target?: unknown): Promise<FixOutcome | AssistantAskOutcome> {
		return this.actions.fixFromReportOf(target);
	}

	/** Story 8.12: a reply's link (`turnActions.ts`). */
	openLink(href: string): Promise<LinkTarget> {
		return this.actions.openLink(href);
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
		this.approvals.closeOpen();
		this.error = null;
		this.status = 'idle';
		// Story 13: the attachment goes with the conversation.
		this.attachments.clear();
		// Story 6: never resumed across a new conversation: its session's files go.
		this.forgetSession();
		this.options.log('Assistant: a new conversation.');
		this.post();
		await this.refreshStage();
	}

	/** Story 10: posts the state when the skills copy's check gives another result than the last one posted. */
	recheckSkills(): void {
		this.gating.recheckSkills();
	}

	private post(): void {
		// Story 6: the stage from the files, on the view's first state after activation (once the view is resolved).
		if (!this.stage.lookedUp && this.view) {
			void this.refreshStage();
		}
		this.approvals.trackWaiting();
		const message = this.state();
		this.gating.recordPosted(message);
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
