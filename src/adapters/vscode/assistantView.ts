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
// a reply's links). Story 83: `turnStore.ts` (the one turn store: the turns, the current turn, the status, the error
// and the counters, held by the view, its `ViewContext` and the runner alike) and `runner.ts` (the run core, the host
// events, Stop, the session files and New conversation; it takes the modules it calls as constructor arguments). The
// view keeps the webview provider, `state`, `receive`, `post` and `mask`, the wiring, and the public methods and test
// seams (one-line delegates where they moved). This file re-exports every name it exported before the split.

import * as os from 'os';
import * as path from 'path';
import * as vscode from 'vscode';
import {
	MAX_REQUEST_CHARS, NO_EXPLAIN_SKILL_TEXT, orderOptions, parseAssistantWebviewMessage,
	ASK_ASSISTANT_COMMAND, FIX_FROM_REPORT_LABEL, type AssistantApprovalDecision, type AssistantCommand, type AssistantQuestionsView, type AssistantStartChipId,
	type AssistantStateMessage, type AssistantHostMessage, type AssistantAccess as AccessState,
} from '../../shared/assistantProtocol';
import { errorText } from '../../shared/errorText';
import { removeStaleAgentTmps } from '../assistant/env';
import { hasExplainSkill, type AssistantHostFactory } from '../assistant/host';
import type { RuntimeView } from './assistantRuntime';
import type { BinaryState } from '../redpandaConnect/binary';
import { INSTALL_RUNTIME_COMMAND, UPDATE_RUNTIME_COMMAND } from './assistantRuntime';
import { TRY_LATEST_SKILLS_COMMAND } from './assistantSkills';
import { webviewHtml } from '../graphPanel/html';
import { SET_UP_ASSISTANT_ACCESS_COMMAND, TEST_CONNECTION_COMMAND } from './assistantAccess';
import { Approvals } from './assistantView/approvals';
import { Attachment } from './assistantView/attachment';
import { Gating } from './assistantView/gating';
import { Review } from './assistantView/review';
import { Runner } from './assistantView/runner';
import { StageStrip } from './assistantView/stageStrip';
import { TurnActions } from './assistantView/turnActions';
import { TurnView } from './assistantView/turnView';
import { findTurn, newTurnStore, nextStepId, type TurnStore } from './assistantView/turnStore';
import { maskHome } from './assistantView/viewFiles';
import {
	ASSISTANT_VIEW_ID, BEFORE_SCHEME, FIX_FROM_REPORT_COMMAND, MAX_KEPT_COPY_BYTES, PENDING_SCHEME, RUN_ASSISTANT_COMMAND,
	type AssistantAskOutcome, type AssistantRunOutcome, type AssistantRunStart, type AssistantTestAccess, type AssistantUndoOutcome, type AssistantViewOptions, type AssistantViewUi,
	type FixOutcome, type FixPickItem, type LinkTarget, type SkillsChoice, type ViewContext,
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
	/** Review 8, test seam: the idle timeout handed to each run's host (`undefined`: the host's 5 minutes). */
	idleTimeoutMs: number | undefined;
	/** Manual check 4: the monotonic clock turns and steps are timed with (a test's seam). */
	now: () => number = () => performance.now();
	/** Story 6 (manual check), test seam: the cap of the copies kept for viewing. */
	keptCopyBytes = MAX_KEPT_COPY_BYTES;
	/** Story 72: Fix from the report's pick (a test may replace it): the entry chosen, `undefined` on Escape. */
	pickFixItem: (items: FixPickItem[]) => Thenable<FixPickItem | undefined> = (items) =>
		vscode.window.showQuickPick(items, { title: FIX_FROM_REPORT_LABEL, placeHolder: 'Apply all of the report\'s proposed changes, or one' });
	private view: vscode.WebviewView | undefined;
	private ready = false;
	private viewSubscriptions: vscode.Disposable[] = [];
	private readonly subscriptions: vscode.Disposable[] = [];
	private readonly changed = new vscode.EventEmitter<void>();
	readonly onDidChange = this.changed.event;
	private factory: AssistantHostFactory;
	/** Story 83: the conversation (its turns, the current turn, the status and the error), the one store. */
	private readonly store: TurnStore = newTurnStore();
	/** Story 81: what the modules see of the view. */
	private readonly ctx: ViewContext;
	private readonly gating: Gating;
	private readonly stage: StageStrip;
	private readonly turnViews: TurnView;
	private readonly approvals: Approvals;
	private readonly review: Review;
	private readonly attachments: Attachment;
	private readonly actions: TurnActions;
	/** Story 83: the run core, the host events and the session files (`runner.ts`). */
	private readonly runner: Runner;

	constructor(private readonly options: AssistantViewOptions) {
		this.factory = options.hostFactory;
		// The modules are assigned after `ctx` (its closures read them when called): no module constructor may call
		// a `ctx` member while it is being constructed. Story 83: `claimed` and `host` reach the runner, built after the
		// modules: a module must not read them while it is being constructed.
		this.ctx = {
			options,
			ui: () => this.ui,
			post: () => this.post(),
			mask: (text) => this.mask(text),
			now: () => this.now(),
			workspaceFolder: () => this.gating.workspaceFolder(),
			workspaceFolders: () => this.gating.workspaceFolders(),
			turns: () => this.store.turns,
			turn: (id) => findTurn(this.store, id),
			current: () => this.store.current,
			attachment: () => this.attachments.file,
			claimed: () => this.runner.claimed,
			resolved: () => this.view !== undefined,
			visible: () => this.view?.visible === true,
			host: () => this.runner.currentHost,
			setStatus: (status) => {
				this.store.status = status;
			},
			state: () => this.state(),
			refreshStage: () => this.refreshStage(),
			run: (request, command, fromTurn, start) => this.run(request, command, fromTurn, start),
			nextStepId: () => nextStepId(this.store),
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
		// Story 83: the runner after the modules it calls, before the stale sessions go.
		this.runner = new Runner(this.ctx, this.store, {
			gating: this.gating, stage: this.stage, approvals: this.approvals, review: this.review, attachments: this.attachments,
		}, {
			factory: () => this.factory,
			idleTimeoutMs: () => this.idleTimeoutMs,
		});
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
				this.store.turns.forEach((t) => (t.view = undefined));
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
		this.runner.cancel();
		// Story 6: the window goes: its conversation's session goes with it. The record stays: the cancelled
		// agent may still write the transcript, and the next window start deletes what it wrote.
		this.runner.forgetSession(true);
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

	/** How many runs started (test seam: "nothing starts"). */
	get runsStarted(): number {
		return this.runner.runsStarted;
	}

	/** Whether a run is going. */
	get running(): boolean {
		return this.runner.currentHost !== undefined;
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
			status: this.store.status,
			turns: this.store.turns.map((t) => this.turnViews.turnView(t)),
			folder: strip ? this.mask(path.basename(strip)) : null,
			stage,
			buildHint: buildHint === null ? null : this.mask(buildHint),
			testHint: testHint === null ? null : this.mask(testHint),
			changeHint: ((h) => (h === null ? null : this.mask(h)))(this.attachments.changeHint()),
			// Story 86: `/ask` is off while the copy in use has no rpcn-explain.
			askHint: access.skills.kind !== 'bad' && !hasExplainSkill(access.skills.dir) ? NO_EXPLAIN_SKILL_TEXT : null,
			unitTestsNote: unitTestsNote === null ? null : this.mask(unitTestsNote),
			questions,
			error: this.store.error === null ? null : this.mask(this.store.error),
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

	/** Stops the run (nothing when none runs; `runner.ts`). */
	stop(): void {
		this.runner.stop();
	}

	/**
	 * Runs one message (`runner.ts`: its slash command, else `command`; story 13: `start`, a start chip's run on the
	 * attached pipeline); settles when the run ends (or did not start). Never throws.
	 */
	run(request: string, command: AssistantCommand = 'design', fromTurn?: string, start?: AssistantRunStart): Promise<AssistantRunOutcome> {
		return this.runner.run(request, command, fromTurn, start);
	}

	/** Story 8.5: an approval card's decision (`approvals.ts`). */
	decideApproval(id: string, decision: AssistantApprovalDecision): boolean {
		return this.approvals.decideApproval(id, decision);
	}

	/** Story 6: the sessions of the windows that have gone, deleted (as the window starts; a test's seam too; `runner.ts`). */
	deleteStaleSessions(): number {
		return this.runner.deleteStaleSessions();
	}

	/** Story 6, test seam: the conversation's session id (`undefined`: none yet). */
	get conversationSession(): string | undefined {
		return this.runner.conversationSession;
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

	/** Story 8.12: New conversation: a run going is stopped first; then the turns and their snapshots go (`runner.ts`). */
	newConversation(): Promise<void> {
		return this.runner.newConversation();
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
