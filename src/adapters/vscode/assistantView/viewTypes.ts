// Story 81: the RPCN AI Assistant view's types and constants (split out of `assistantView.ts`, which re-exports
// every name it exported before): the turn as the view keeps it, its open approvals, the options and test seams,
// the view's ids, commands and schemes, and `ViewContext`, the one way the view's modules reach the view.

import type * as vscode from 'vscode';
import type {
	AssistantAccess as AccessState, AssistantApprovalView, AssistantCommand, AssistantFileView, AssistantMode, AssistantNoteView, AssistantOutcome, AssistantReview, AssistantStateMessage, AssistantStatus,
	AssistantStepApproval, AssistantStepView, AssistantTurnView, SkillsPathProblem,
} from '../../../shared/assistantProtocol';
import type { DeviationRow, OpenDecision } from '../../../core/designNote';
import type { ProposedChangeItem, TestReportSummary } from '../../../core/testReport';
import type { FeatureData } from '../../assistant/featureTools';
import type { AssistantEdit, AssistantHost, AssistantHostFactory, LintOutcome } from '../../assistant/host';
import type { AssistantSkills } from '../assistantSkills';
import type { AssistantRuntime } from '../assistantRuntime';
import type { BinaryState } from '../../redpandaConnect/binary';
import type { AssistantAccess, AssistantAccessOverrides } from '../assistantAccess';

export const ASSISTANT_VIEW_ID = 'redpandaConnect.assistant';
export const RUN_ASSISTANT_COMMAND = 'redpandaConnect.assistant.run';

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
export const AFTER_SEGMENT = 'after';

/** Story 9: how long after the last active-editor change the stage is looked up again. */
export const STAGE_REFRESH_MS = 300;

/** Story 8.7: Show problems' command (the Problems view). */
export const SHOW_PROBLEMS_COMMAND = 'workbench.actions.view.problems';

/** Story 8.7: one lint round of an Author turn: its step, the file it lints (absolute; `''`: none named), and its outcome once it ended. */
export interface LintRound {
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

/** Story 72: one entry of Fix from the report's pick: every item (`item` absent), or one. */
export interface FixPickItem extends vscode.QuickPickItem {
	readonly item?: ProposedChangeItem;
}

/** Story 72: Fix from the report's target: the report and its pipeline (absolute), and the item picked (absent: all). */
export interface FixTarget {
	readonly report: string;
	readonly pipeline: string;
	readonly item?: ProposedChangeItem;
}

/** Story 72: how Fix from the report ended: the run's outcome, the pick cancelled, or off (nothing to fix). */
export type FixOutcome = AssistantRunOutcome | 'cancelled';

/** Story 72: the command the editor's Fix from the report lens and status pick item run (a pipeline's URI). */
export const FIX_FROM_REPORT_COMMAND = 'redpandaConnect.assistant.fixFromReport';

/** Manual check (8.3): the id of a turn's "N earlier steps not shown" line. */
export const DROPPED_STEP_ID = 'dropped';

/** Story 8.5: the tools whose approval card's detail is a path. */
export const WRITE_TOOL_NAMES: ReadonlySet<string> = new Set(['Write', 'Edit', 'MultiEdit', 'NotebookEdit']);

/** Manual check (8.3): an approval's outcome on its step, and what the card asked about (unmasked; none: no card). */
export interface StepDecision {
	readonly approval: AssistantStepApproval;
	readonly detail: string | undefined;
}

/** Story 8.5: an open approval, as the view keeps it until it is decided or withdrawn (its texts unmasked). */
export interface OpenApproval {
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
export interface Turn {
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

/** Story 10: `redpandaConnect.assistant.skillsSource`. */
export type SkillsSource = 'bundled' | 'latest' | 'path';

/**
 * Story 81: what the view's modules see of the view, built once in its constructor as arrow functions (no bare
 * method reference). Every accessor reads the view's own state as it is now (story 83: the turn store's turns array
 * and objects, the runner's claim and host; the test seams `ui`, `keptCopyBytes` and `pickFixItem` as last set),
 * never a copy. Each module takes only the members it needs (`Pick<ViewContext, …>`).
 */
export interface ViewContext {
	readonly options: AssistantViewOptions;
	ui(): AssistantViewUi;
	post(): void;
	mask(text: string): string;
	now(): number;
	workspaceFolder(): string | undefined;
	workspaceFolders(): string[];
	/** The conversation, oldest first (the turn store's array as it is now; story 83). */
	turns(): Turn[];
	turn(id: string): Turn | undefined;
	/** The turn of the run going now. */
	current(): Turn | undefined;
	/** The attached pipeline (absolute; `undefined`: none). */
	attachment(): string | undefined;
	/** A run is claimed (read-only here: only the runner claims and releases it). Story 83: the runner is built after the modules: never read while a module is constructed. */
	claimed(): boolean;
	/** The webview view is resolved. */
	resolved(): boolean;
	/** The webview view is resolved and visible. */
	visible(): boolean;
	/** The host of the run going now. Story 83: the runner's, built after the modules: never read while a module is constructed. */
	host(): AssistantHost | undefined;
	setStatus(status: AssistantStatus): void;
	/** The state as posted (masked). */
	state(): AssistantStateMessage;
	refreshStage(): Promise<void>;
	run(request: string, command?: AssistantCommand, fromTurn?: string, start?: AssistantRunStart): Promise<AssistantRunOutcome>;
	/** A new progress step's id (`p<N>`). */
	nextStepId(): string;
	/** `/test`'s hint for a pipeline (the stage strip's). */
	testHintOf(pipeline: string | undefined): string | null;
	/** The stage computed again from the files (no post). */
	computeStage(): void;
	/** Story 8.5: the turn's open approvals, masked. */
	approvalsOf(turn: Turn): AssistantApprovalView[];
	/** Story 8.5: an open approval (`undefined`: none open by that id). */
	approval(id: string): OpenApproval | undefined;
	/** Story 14: an approval closed: its Open diff's right side goes. */
	dropPendingContent(id: string): void;
	/** Story 13: Ask RPCN Assistant. */
	askAbout(target?: unknown): Promise<AssistantAskOutcome>;
	/** Story 6 (manual check), test seam: the cap of the copies kept for viewing. */
	keptCopyBytes(): number;
	/** Story 72: Fix from the report's pick (test seam). */
	pickFixItem(items: FixPickItem[]): Thenable<FixPickItem | undefined>;
}
