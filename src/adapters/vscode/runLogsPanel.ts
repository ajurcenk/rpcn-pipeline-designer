// Story 75: a local run's log in a Pipeline Logs tab. The run terminal stays the default view; this is a
// second one, opened from the run status bar menu (Show log) or the Show log command on the active file.
//
// The store (`RunLogStore`, one per file, created beside the RunController) is fed by the run's output as
// it arrives (`RunController.onDidOutput`), whether or not a tab is open: each line of stdout and stderr,
// split at `\n` (a partial last line is kept until its newline, or until the run exits), at most the last
// 10,000 lines of the file's current run (older ones drop, counted). A new run of the file starts it over;
// story 62's automatic restart with another port (`rebind`) does not. The `$ …` line, the rebind notice
// and the exit line are the extension's own writes to the terminal: they never reach the store.
//
// The tabs (`RunLogPanels`): one editor tab per file, "Log: <file>", the logs webview in local mode
// (`data-mode="local"`, the same protocol as the Cloud `LogsPanel`, which this does not touch). Each line
// is shaped into a row from its stored raw text when it is posted (`runLogLineOf`: a logfmt or JSON line
// with a level is parsed, anything else is a raw row), and every text is masked then (the run's loaded
// secret values and the home folder as `~`), so a secret loaded later is masked too (a secrets change
// posts every open tab again). The level chips (with counts of the kept lines) and the search work on the
// masked rows (`compileFilter`, `matches`). The tab posts `show` on `ready` (it is not retained while
// hidden), on a filter change, a new run and a secrets change; new lines go out as `append` (with `keep`,
// the matching lines the store still holds) and `state` (the counts), batched. A file that has not run in
// this window shows the not-run state, whose Run <file> runs it. No Live, range or Load older.
//
// Story 79: the Cloud tab's Export…, strip and Show records around this one, over the kept lines. Export…
// saves the rows shown (the filter, the search and any narrowing applied; masked as shown; oldest first)
// as JSON lines through the Cloud tab's dialog and messages, in "lines" (`localExportLine`). The strip
// counts each kept line at its row time (its own, else when it arrived; a dropped line leaves its bar) in
// the shared layout, from the oldest kept line to the newest (to now while running); a bar narrows the tab
// to its window (new lines outside it are not appended). Show records around this one narrows it to the
// 100 kept lines before and after the row, the filter cleared, the row marked. A narrowed tab names what it
// shows beside Show the whole run; a filter change, a new run or that button return to the whole run (a
// secrets change keeps it). The store keeps the newest ERROR, FATAL or PANIC line of the run (`newestError`):
// the run status bar menu's Show pipeline logs opens the tab around it, marked (`show(uri, {atError})`).
//
// Story 80: the **Run Log** view (`RUN_LOG_VIEW_ID`, a `WebviewView` in the bottom panel's Pipeline Logs
// container beside the Cloud view) is one more `RunLogTab` (`viewTab`), on the same stores, with its own
// filter, search and narrowing, and Open in editor (the file's editor tab). Its host (the view's webview) is
// attached once VS Code resolves the view and detached when it is closed: its state stays on the tab and is
// posted on `ready`. Show pipeline logs for a local run (the run menu, story 78's resolver) opens it
// (`showInView`). It follows the active pipeline file: a detected config in a text editor switches it (the
// narrowing and the mark reset, the filter stays); another text editor keeps the last file with the note
// "Showing the last pipeline file: <name>"; no text editor (a webview, a Log: tab) changes nothing. An
// explicit open of another file shows it until the next pipeline editor change. Its description is the file.

import * as path from 'path';
import * as vscode from 'vscode';
import * as os from 'os';
import { runLogLineOf, stripAnsi, type RunLogLine } from '../../core/runLogErrors';
import {
	aroundWindowText, filterActive, filterText, followNoteText, levelOfText, MINUTE_MS, NO_FILTER, NO_PANEL_STATE, parseLogsWebviewMessage, slotWindowText, type LogCounts, type LogFilter,
	type LogLevel, type LogRow, type LogsHostMessage, type LogsPanelState, type LogStrip, type LogsViewState,
} from '../../shared/logsProtocol';
import { localSourceLabel } from '../../shared/metricsProtocol';
import type { DetectionChange } from './detection';
import { errorText } from '../../shared/errorText';
import { countText } from '../../shared/logsText';
import { exportedMessage, exportFailedPrefix, exportFileName, localExportText } from '../logs/export';
import { compileFilter, matches, SlotCounter, type CompiledFilter } from '../logs/filter';
import { OPEN_EXPORT_ACTION, type LogsExportResult, type LogsExportUi } from './logsPanel';
import { webviewHtml } from '../graphPanel/html';
import { maskSecrets } from '../redpandaConnect/secretEnv';
import { RUN_COMMAND, type RunChange, type RunOutput, type RunPhase } from './run';

export const SHOW_RUN_LOG_COMMAND = 'redpandaConnect.showRunLog';
export const RUN_LOG_VIEW_TYPE = 'redpandaConnect.runLog';
/** Story 80: the Run Log view in the bottom panel (not `RUN_LOG_VIEW_TYPE`, the editor tab's viewType). */
export const RUN_LOG_VIEW_ID = 'redpandaConnect.runLogView';
export const RUN_LOG_VIEW_NAME = 'Run Log';
/** At most this many lines of a run are kept. */
export const RUN_LOG_CAP = 10_000;
/** New lines are posted to an open tab at most this often. */
export const RUN_LOG_POST_MS = 100;
export const RUN_LOG_PICK_TITLE = 'Show the log of';
export const NO_RUN_LOG_MESSAGE = 'Open a Redpanda Connect config, or run one, to see the log of its run.';
export const RUNNING_STATUS = 'Running: new lines are added as they come.';
export const STOPPING_STATUS = 'Stopping…';
export const EXITED_STATUS = 'The run has ended. Its lines stay until the next run.';
/** How many of the posted messages `posted` keeps (test seam). */
const MAX_POSTED = 200;
/** Story 79: Show records around this one shows this many kept lines before the row and after it. */
export const AROUND_LINES = 100;

/** The tab's title: "Log: <file>". */
export function runLogTitle(uri: vscode.Uri): string {
	return `Log: ${path.posix.basename(uri.path)}`;
}

/** One stored line of a run: its number in the run, its raw text, when it arrived; parsed once when needed. */
export interface StoredLine {
	readonly n: number;
	readonly raw: string;
	readonly at: number;
	parsed?: RunLogLine;
}

/** The parse of `line` (kept on it). */
export function parsedOf(line: StoredLine): RunLogLine {
	return (line.parsed ??= runLogLineOf(line.raw));
}

/** The level chip `line` counts under. */
export function levelOfLine(line: StoredLine): LogLevel {
	return levelOfText(parsedOf(line).level ?? '');
}

/** Story 79: the time `line`'s row shows (its own time, else when it arrived): where the strip counts it. */
export function rowTimeOf(line: StoredLine): number {
	const p = parsedOf(line);
	return p.raw ? line.at : p.time ?? line.at;
}

const LOGFMT_ERROR = /(?:^|\s)level="?\s*(?:error|fatal|panic)\s*"?(?:\s|$)/i;
const JSON_ERROR = /"level"\s*:\s*"\s*(?:error|fatal|panic)\s*"/i;

/**
 * Story 79: whether a raw line is an ERROR, FATAL or PANIC line (`runLogErrorOf`'s levels): a cheap probe
 * of its `level=` (logfmt) or `"level"` (a JSON object), so the store never parses a line on arrival.
 */
export function isErrorRaw(raw: string): boolean {
	if (!/error|fatal|panic/i.test(raw)) {
		return false;
	}
	const line = stripAnsi(raw).trim();
	return line.startsWith('{') ? JSON_ERROR.test(line) : LOGFMT_ERROR.test(line);
}

/** What a store's change was: a new run (`reset`), or lines added (and the oldest dropped for the cap). */
export type StoreChange = { readonly kind: 'reset' } | { readonly kind: 'lines'; readonly dropped: readonly StoredLine[] };

/** The lines of one file's current run (see the header). Pure but for its event. */
export class RunLogStore implements vscode.Disposable {
	private lines: StoredLine[] = [];
	/** Index of the oldest kept line in `lines` (the array is compacted now and then). */
	private head = 0;
	/** Each stream's partial last line and when its first part came. */
	private readonly partials = new Map<'stdout' | 'stderr', { text: string; at: number }>();
	private next = 0;
	/** How many runs started (0: the file has not run in this window). */
	run = 0;
	/** How many of the run's oldest lines were dropped for the cap. */
	dropped = 0;
	/** When the current run started (ms since the epoch). */
	startedAt = 0;
	/** Story 79: the number of the run's newest ERROR, FATAL or PANIC line (it may have dropped since). */
	private newestErrorN: number | undefined;
	private readonly changed = new vscode.EventEmitter<StoreChange>();
	readonly onDidChange = this.changed.event;

	constructor(readonly cap = RUN_LOG_CAP, private readonly now: () => number = Date.now) {}

	/** A new run: the lines start over. */
	start(): void {
		this.lines = [];
		this.head = 0;
		this.partials.clear();
		this.next = 0;
		this.dropped = 0;
		this.newestErrorN = undefined;
		this.run++;
		this.startedAt = this.now();
		this.changed.fire({ kind: 'reset' });
	}

	/** A chunk of the run's output (of `stream`): its whole lines are kept; the rest waits for its newline. */
	write(chunk: string, stream: 'stdout' | 'stderr' = 'stdout'): void {
		if (chunk === '') {
			return;
		}
		const at = this.now();
		const parts = chunk.split('\n');
		const last = parts.pop()!;
		const whole: [string, number][] = [];
		const partial = this.partials.get(stream);
		if (parts.length > 0) {
			// A line completed now arrived when its first part did.
			whole.push([(partial?.text ?? '') + parts[0], partial?.at ?? at], ...parts.slice(1).map((p): [string, number] => [p, at]));
			this.partials.delete(stream);
		}
		if (last !== '') {
			const kept = this.partials.get(stream);
			if (kept) {
				kept.text += last;
			} else {
				this.partials.set(stream, { text: last, at });
			}
		}
		if (whole.length > 0) {
			this.add(whole);
		}
	}

	/** The run ended (or its child was replaced): each stream's partial last line is kept as it is, oldest first. */
	end(): void {
		const left = [...this.partials.values()].sort((a, b) => a.at - b.at).map((p): [string, number] => [p.text, p.at]);
		this.partials.clear();
		if (left.length > 0) {
			this.add(left);
		}
	}

	private add(texts: readonly (readonly [string, number])[]): void {
		for (const [raw, at] of texts) {
			const line: StoredLine = { n: this.next++, raw, at };
			this.lines.push(line);
			if (isErrorRaw(raw)) {
				this.newestErrorN = line.n;
			}
		}
		const over = this.lines.length - this.head - this.cap;
		const dropped = over > 0 ? this.lines.slice(this.head, this.head + over) : [];
		if (over > 0) {
			this.head += over;
			this.dropped += over;
			if (this.head > this.cap) {
				this.lines = this.lines.slice(this.head);
				this.head = 0;
			}
		}
		this.changed.fire({ kind: 'lines', dropped });
	}

	/** The kept lines, oldest first. */
	kept(): readonly StoredLine[] {
		return this.lines.slice(this.head);
	}

	/** The kept lines numbered after `n`, oldest first. */
	after(n: number): readonly StoredLine[] {
		const first = this.firstN;
		return this.lines.slice(this.head + Math.max(0, n + 1 - first));
	}

	/** The number of the oldest kept line (the next one's when none is kept). */
	get firstN(): number {
		return this.lines.length > this.head ? this.lines[this.head].n : this.next;
	}

	/** How many lines are kept. */
	get size(): number {
		return this.lines.length - this.head;
	}

	/** Story 79: the run's newest ERROR, FATAL or PANIC line while it is kept; else `undefined`. */
	newestError(): StoredLine | undefined {
		return this.newestErrorN === undefined ? undefined : this.line(this.newestErrorN);
	}

	/** The kept line numbered `n`. */
	line(n: number): StoredLine | undefined {
		const i = this.head + n - this.firstN;
		return i >= this.head && i < this.lines.length ? this.lines[i] : undefined;
	}

	dispose(): void {
		this.changed.dispose();
	}
}

/** `line` as a row of run `run`, every text masked. A raw line has no level and its text as the message. */
export function runLogRow(line: StoredLine, run: number, mask: (text: string) => string): LogRow {
	const p = parsedOf(line);
	const id = `${run}:${line.n}`;
	if (p.raw) {
		return { id, time: line.at, level: '', message: mask(p.message), instance: '', fields: [], raw: true };
	}
	return {
		id, time: p.time ?? line.at, level: mask(p.level ?? ''), message: mask(p.message), instance: mask(p.path ?? ''),
		fields: p.fields.map(([k, v]) => [mask(k), mask(v)] as const),
		// The detail and Copy line: the line as written (ANSI escapes stripped).
		json: mask(stripAnsi(line.raw).replace(/\r$/, '').trim()),
	};
}

/** What the tabs need from the RunController. */
export interface RunLogRuns {
	readonly onDidChangeRun: vscode.Event<RunChange>;
	readonly onDidOutput: vscode.Event<RunOutput>;
	phaseOf(uri: vscode.Uri): RunPhase | undefined;
}

/** The pick's seam (`RunLogPanels.ui`). */
export interface RunLogPanelsUi {
	pick(title: string, items: readonly { readonly label: string; readonly description: string; readonly uri: vscode.Uri }[]): Thenable<vscode.Uri | undefined>;
}

const defaultUi: RunLogPanelsUi = {
	pick: async (title, items) => (await vscode.window.showQuickPick(items.map((i) => ({ label: i.label, description: i.description, uri: i.uri })), { title, placeHolder: 'A file that ran in this window' }))?.uri,
};

export interface RunLogPanelsOptions {
	readonly extensionUri: vscode.Uri;
	readonly log: (line: string) => void;
	readonly runs: RunLogRuns;
	/** Masks a text beyond the secret values (the home folder, as `~`). */
	readonly mask: (text: string) => string;
	/** The secret values loaded now; every value seen in this window stays masked, also once it is removed. */
	readonly secretValues?: () => readonly string[];
	/** Fires when the secrets may have changed: the values are read again and every open tab is posted again. */
	readonly onMaskChanged?: vscode.Event<unknown>;
	/** The active editor's document URI (default: VS Code's). */
	readonly activeUri?: () => vscode.Uri | undefined;
	/** Whether `uri` is a Redpanda Connect config (default: any). */
	readonly isConfig?: (uri: vscode.Uri) => boolean;
	readonly createWebviewPanel?: typeof vscode.window.createWebviewPanel;
	readonly executeCommand?: (command: string, ...args: unknown[]) => Thenable<unknown>;
	readonly writeClipboard?: (text: string) => Thenable<void>;
	/** Opens `uri`'s document before Run (Run needs it open; default: VS Code's). */
	readonly openDocument?: (uri: vscode.Uri) => Thenable<unknown>;
	readonly showInformationMessage?: (message: string) => void;
	/** Story 79: Export…'s Open (default: VS Code's `vscode.open`). */
	readonly openExported?: (uri: vscode.Uri) => Thenable<unknown>;
	readonly cap?: number;
	readonly postMs?: number;
	readonly now?: () => number;
	/** Story 80: the active text editor's document URI when it changes (`undefined`: no text editor; default: VS Code's). */
	readonly onDidChangeActiveEditor?: vscode.Event<vscode.Uri | undefined>;
	/** Story 80: a file became (or stopped being) a detected config. */
	readonly onDidChangeDetection?: vscode.Event<DetectionChange>;
}

/** Story 80: where a tab's messages go: an editor tab's panel, or the Run Log view's webview. */
interface RunLogHost {
	readonly webview: vscode.Webview;
	reveal?(): void;
}

const activeEditorChanges: vscode.Event<vscode.Uri | undefined> = (listener, thisArg, disposables) =>
	vscode.window.onDidChangeActiveTextEditor((editor) => listener.call(thisArg, editor?.document.uri), undefined, disposables);

/** One open tab of a file's log (story 80: or the Run Log view's state). */
class RunLogTab {
	ready = false;
	/** Story 80: the Run Log view's "Showing the last pipeline file: <name>" (`null`: none). */
	followNote: string | null = null;
	filter: LogFilter = NO_FILTER;
	compiled: CompiledFilter = compileFilter(NO_FILTER)!;
	/** The run whose lines were posted last (another one: posted again whole). */
	run = -1;
	/** The number of the last line counted and posted. */
	through = -1;
	levels: Record<LogLevel, number> = { error: 0, warn: 0, info: 0, debug: 0, other: 0 };
	total = 0;
	/** The numbers of the kept lines that match, oldest first. */
	matched: number[] = [];
	/** Story 79: the numbers of the kept lines shown (matching, and inside the window), oldest first. */
	shown: number[] = [];
	/** Story 79: the strip's counts of the kept lines. */
	slots = new SlotCounter();
	/** Story 79: the part of the run shown (a bar's times, inclusive, or the lines around one); none: the whole run. */
	window: { readonly kind: 'slot'; readonly from: number; readonly to: number } | { readonly kind: 'around'; readonly n: number } | undefined;
	/** Story 79: the row marked and scrolled to (Show records around this one, the error link). */
	focusId: string | null = null;
	timer: ReturnType<typeof setTimeout> | undefined;
	readonly posted: LogsHostMessage[] = [];
	readonly subscriptions: vscode.Disposable[] = [];

	/**
	 * `host`: where messages go (`undefined`: the view is not resolved, or was closed); `panel`: an editor
	 * tab's; `inView`: the Run Log view's state (its `uri` follows the active pipeline file).
	 */
	constructor(public uri: vscode.Uri, public host: RunLogHost | undefined, readonly panel?: vscode.WebviewPanel, readonly inView = false) {}
}

export class RunLogPanels implements vscode.Disposable, vscode.WebviewViewProvider {
	private readonly stores = new Map<string, RunLogStore>();
	private readonly tabs = new Map<string, RunLogTab>();
	/** Story 80: the Run Log view's state (`undefined` until it first has a file). */
	private viewTab: RunLogTab | undefined;
	/** Story 80: the resolved Run Log view, and whether its page posted `ready` since it was last shown. */
	private view: vscode.WebviewView | undefined;
	private viewReady = false;
	private viewSubscriptions: vscode.Disposable[] = [];
	/** Story 80: what the view was posted while it had no file (test seam, `viewPosted`). */
	private readonly noFilePosted: LogsHostMessage[] = [];
	private readonly subscriptions: vscode.Disposable[] = [];
	/** Story 80: the lines of a file that has not run (never written to). */
	private readonly noRun: RunLogStore;
	/** The pick shown with no active config (a test seam). */
	ui: RunLogPanelsUi = defaultUi;
	/** Story 79: Export…'s save dialog and messages, as the Cloud tab's (test seam). */
	exportUi: LogsExportUi = {
		save: (options) => vscode.window.showSaveDialog(options),
		info: (message, ...actions) => vscode.window.showInformationMessage(message, ...actions),
		error: (message) => vscode.window.showErrorMessage(message),
	};
	private readonly changed = new vscode.EventEmitter<string>();
	/** Fires with a file's URI string when its tab posted (test seam). */
	readonly onDidChange = this.changed.event;
	/** Every secret value loaded at any time in this window (a set that only grows). */
	private readonly secretsSeen = new Set<string>();
	/** Masks a text: every secret value seen, then the home folder. */
	private readonly mask = (text: string) => this.options.mask(maskSecrets(text, this.secretsSeen));

	constructor(private readonly options: RunLogPanelsOptions) {
		this.noRun = new RunLogStore(options.cap ?? RUN_LOG_CAP, options.now);
		this.learnSecrets();
		this.subscriptions.push(
			this.changed,
			this.noRun,
			options.runs.onDidOutput(({ uri, chunk, stream }) => this.storeOf(uri).write(chunk, stream)),
			options.runs.onDidChangeRun((change) => this.runChanged(change)),
			...(options.onMaskChanged ? [options.onMaskChanged(() => {
				this.learnSecrets();
				this.tabs.forEach((tab) => this.postShow(tab));
				if (this.viewTab && this.view) {
					this.postShow(this.viewTab);
				}
			})] : []),
			(options.onDidChangeActiveEditor ?? activeEditorChanges)((uri) => this.follow(uri)),
			...(options.onDidChangeDetection ? [options.onDidChangeDetection((change) => {
				// A file found (or no longer) a config while it is active: followed again.
				const active = this.activeUri();
				if (active?.toString() === change.uri) {
					this.follow(active);
				}
			})] : []),
		);
	}

	/** Story 80: the editor tab of `key` and the view when it shows `key`. */
	private tabsFor(key: string): RunLogTab[] {
		const tabs: RunLogTab[] = [];
		const tab = this.tabs.get(key);
		if (tab) {
			tabs.push(tab);
		}
		// Story 80: the view's state is only kept up to date while the view is resolved; it is shown whole on `ready`.
		if (this.view && this.viewTab?.uri.toString() === key) {
			tabs.push(this.viewTab);
		}
		return tabs;
	}

	/** Story 80: whether `tab` is still open (an editor tab) or still the view's state. */
	private isLive(tab: RunLogTab): boolean {
		return tab.inView ? this.viewTab === tab && this.view !== undefined : this.tabs.get(tab.uri.toString()) === tab;
	}

	private learnSecrets(): void {
		for (const value of this.options.secretValues?.() ?? []) {
			this.secretsSeen.add(value);
		}
	}

	register(): vscode.Disposable[] {
		return [
			vscode.commands.registerCommand(SHOW_RUN_LOG_COMMAND, (uri?: unknown) => this.show(uri instanceof vscode.Uri ? uri : undefined)),
			vscode.window.registerWebviewViewProvider(RUN_LOG_VIEW_ID, this),
		];
	}

	private runChanged(change: RunChange): void {
		const store = this.storeOf(change.uri);
		if (change.phase === 'running') {
			// The previous child's partial line, if any (a rebind replaces it without an exit).
			store.end();
			if (!change.rebind) {
				store.start();
			}
		} else if (change.phase === 'exited') {
			store.end();
		}
		// The status (and Live's dot) follow the phase.
		this.tabsFor(change.uri).forEach((tab) => this.schedule(tab, true));
	}

	private storeOf(key: string): RunLogStore {
		let store = this.stores.get(key);
		if (!store) {
			store = new RunLogStore(this.options.cap ?? RUN_LOG_CAP, this.options.now);
			this.stores.set(key, store);
			this.subscriptions.push(store, store.onDidChange((c) => this.storeChanged(key, c)));
		}
		return store;
	}

	/**
	 * The file's store, or (story 80) an empty one for a file that has not run: reading a file's lines never
	 * creates its store (the Run Log view follows files that may never run).
	 */
	private peek(key: string): RunLogStore {
		return this.stores.get(key) ?? this.noRun;
	}

	private storeChanged(key: string, change: StoreChange): void {
		this.tabsFor(key).forEach((tab) => this.storeChangedTab(tab, change));
	}

	private storeChangedTab(tab: RunLogTab, change: StoreChange): void {
		const key = tab.uri.toString();
		if (change.kind === 'reset') {
			this.postShow(tab);
			return;
		}
		// The dropped lines leave the counts and the strip at once (their parses are on them); the new ones go out batched.
		const first = this.peek(key).firstN;
		const k = countBelow(tab.matched, first);
		const droppedMatched = new Set(tab.matched.slice(0, k));
		for (const line of change.dropped) {
			if (line.n <= tab.through) {
				const level = levelOfLine(line);
				tab.levels[level]--;
				tab.total--;
				tab.slots.remove(rowTimeOf(line), level, droppedMatched.has(line.n));
			}
		}
		tab.matched.splice(0, k);
		tab.shown.splice(0, countBelow(tab.shown, first));
		if (tab.window?.kind === 'around' && tab.window.n < first) {
			// The line it was around dropped for the cap: the whole run again.
			tab.window = undefined;
			tab.focusId = null;
			this.postShow(tab);
			return;
		}
		this.schedule(tab);
	}

	/** Posts `tab`'s new lines (and its state) soon; `now`: at once. */
	private schedule(tab: RunLogTab, now = false): void {
		if (now) {
			clearTimeout(tab.timer);
			tab.timer = undefined;
			this.flush(tab);
			return;
		}
		tab.timer ??= setTimeout(() => {
			tab.timer = undefined;
			this.flush(tab);
		}, this.options.postMs ?? RUN_LOG_POST_MS);
	}

	/** The lines after the last posted, as `append`, and the state. */
	private flush(tab: RunLogTab): void {
		if (!this.isLive(tab)) {
			return;
		}
		const store = this.peek(tab.uri.toString());
		if (tab.run !== store.run) {
			this.postShow(tab);
			return;
		}
		const rows: LogRow[] = [];
		for (const line of store.after(tab.through)) {
			const row = this.count(tab, line, store.run);
			if (row) {
				rows.push(row);
			}
		}
		if (rows.length > 0 || store.dropped > 0) {
			this.post(tab, { type: 'append', rows, dropped: store.dropped, keep: Math.min(tab.shown.length, store.cap) });
		}
		this.post(tab, { type: 'state', state: this.viewState(tab) });
		this.post(tab, { type: 'status', status: this.statusOf(tab.uri) });
		this.changed.fire(tab.uri.toString());
	}

	/** Counts `line` in `tab`; its masked row when it is shown (it matches the filter and lies inside the window). */
	private count(tab: RunLogTab, line: StoredLine, run: number): LogRow | undefined {
		tab.through = line.n;
		const row = runLogRow(line, run, this.mask);
		const level = levelOfLine(line);
		tab.levels[level]++;
		tab.total++;
		const matching = matches(row, tab.compiled);
		tab.slots.add(row.time, level, matching);
		if (!matching) {
			return undefined;
		}
		tab.matched.push(line.n);
		if (!inWindow(tab, line.n, row.time)) {
			return undefined;
		}
		tab.shown.push(line.n);
		return row;
	}

	/** The whole state: every kept line shaped, masked and counted again. */
	private postShow(tab: RunLogTab): void {
		this.learnSecrets();
		clearTimeout(tab.timer);
		tab.timer = undefined;
		const store = this.peek(tab.uri.toString());
		if (tab.run !== store.run) {
			// A new run: the whole of it.
			tab.window = undefined;
			tab.focusId = null;
		}
		tab.run = store.run;
		tab.through = store.firstN - 1;
		tab.levels = { error: 0, warn: 0, info: 0, debug: 0, other: 0 };
		tab.total = 0;
		tab.matched = [];
		tab.shown = [];
		tab.slots = new SlotCounter();
		const rows: LogRow[] = [];
		for (const line of store.kept()) {
			const row = this.count(tab, line, store.run);
			if (row) {
				rows.push(row);
			}
		}
		this.post(tab, {
			type: 'show', title: localSourceLabel(path.posix.basename(tab.uri.path)), rows, dropped: store.dropped, cap: store.cap,
			status: this.statusOf(tab.uri), state: this.viewState(tab),
		});
		this.changed.fire(tab.uri.toString());
	}

	private statusOf(uri: vscode.Uri): string {
		switch (this.options.runs.phaseOf(uri)) {
			case 'running':
				return RUNNING_STATUS;
			case 'stopping':
				return STOPPING_STATUS;
			case 'exited':
				return EXITED_STATUS;
			default:
				return '';
		}
	}

	private viewState(tab: RunLogTab): LogsViewState {
		const store = this.peek(tab.uri.toString());
		const panelState: LogsPanelState = store.run === 0 ? { kind: 'notRun', file: path.posix.basename(tab.uri.path) } : NO_PANEL_STATE;
		const counts: LogCounts = { levels: { ...tab.levels }, total: tab.total, matched: tab.matched.length };
		const running = this.options.runs.phaseOf(tab.uri) === 'running';
		const from = store.run === 0 ? 0 : store.startedAt;
		return {
			range: { kind: 'live', from, to: null }, live: running, done: !running, older: 'none', olderError: null, olderNote: null, newerDropped: 0,
			retention: null, deployedAt: null, olderBefore: from, filter: tab.filter, counts, highlightErrors: false, focusId: tab.focusId, note: null,
			panelState, stoppedShort: false, settingUp: false, strip: this.stripOf(tab, running), window: this.windowOf(tab),
			...(tab.inView ? { followNote: tab.followNote } : {}),
		};
	}

	/** Story 79: the strip over the counted lines, from the oldest one's minute to the newest one's (to now while running). */
	private stripOf(tab: RunLogTab, running: boolean): LogStrip | null {
		const bounds = tab.slots.bounds();
		if (!bounds) {
			return null;
		}
		const last = bounds.last + MINUTE_MS - 1;
		const end = running ? Math.max(last, (this.options.now ?? Date.now)()) : last;
		return tab.slots.strip(bounds.first, end);
	}

	/** Story 79: the header's name of the part of the run shown. */
	private windowOf(tab: RunLogTab): LogsViewState['window'] {
		const w = tab.window;
		if (!w) {
			return null;
		}
		return w.kind === 'slot' ? { kind: 'slot', label: slotWindowText(w.from, w.to + 1) } : { kind: 'around', label: aroundWindowText(w.n + 1) };
	}

	private post(tab: RunLogTab, message: LogsHostMessage): void {
		tab.posted.push(message);
		if (tab.posted.length > MAX_POSTED) {
			tab.posted.splice(0, tab.posted.length - MAX_POSTED);
		}
		if (tab.ready && tab.host) {
			void tab.host.webview.postMessage(message);
		}
	}

	/**
	 * Show log: `uri` (default: the active config on disk) in its tab, opened or revealed. With no active
	 * config, a pick of the files that ran in this window (none: `NO_RUN_LOG_MESSAGE`). Story 79: `atError`
	 * (the run status bar menu's Show pipeline logs): around the run's newest ERROR, FATAL or PANIC line,
	 * marked, when one is kept; else as without it.
	 */
	async show(uri?: vscode.Uri, options: { readonly atError?: boolean } = {}): Promise<void> {
		try {
			const target = uri ? (uri.scheme === 'file' ? uri : undefined) : this.activeConfig();
			if (target) {
				this.open(target);
				const error = options.atError ? this.peek(target.toString()).newestError() : undefined;
				const tab = this.tabs.get(target.toString());
				if (error && tab) {
					this.around(tab, error.n);
				}
				return;
			}
			const ran = this.ranUris();
			if (ran.length === 0) {
				(this.options.showInformationMessage ?? ((m: string) => { void vscode.window.showInformationMessage(m); }))(NO_RUN_LOG_MESSAGE);
				return;
			}
			const picked = await this.ui.pick(RUN_LOG_PICK_TITLE, ran.map((u) => ({
				label: path.posix.basename(u.path), description: vscode.workspace.asRelativePath(vscode.Uri.joinPath(u, '..')), uri: u,
			})));
			if (picked) {
				this.open(picked);
			}
		} catch (err) {
			this.options.log(`Show log failed: ${this.mask(errorText(err))}`);
		}
	}

	/** Story 78: whether `uri` ran in this window (its store has a run). */
	ran(uri: vscode.Uri): boolean {
		return (this.stores.get(uri.toString())?.run ?? 0) > 0;
	}

	/** Story 78: the files that ran in this window, in the order they first ran. */
	ranUris(): vscode.Uri[] {
		return [...this.stores.entries()].filter(([, s]) => s.run > 0).map(([key]) => vscode.Uri.parse(key));
	}

	private activeUri(): vscode.Uri | undefined {
		return (this.options.activeUri ?? (() => vscode.window.activeTextEditor?.document.uri))();
	}

	private isPipelineFile(uri: vscode.Uri): boolean {
		return uri.scheme === 'file' && (this.options.isConfig ?? (() => true))(uri);
	}

	private activeConfig(): vscode.Uri | undefined {
		const active = this.activeUri();
		return active && this.isPipelineFile(active) ? active : undefined;
	}

	private open(uri: vscode.Uri): void {
		const key = uri.toString();
		const open = this.tabs.get(key);
		if (open) {
			open.host?.reveal?.();
			return;
		}
		const panel = (this.options.createWebviewPanel ?? vscode.window.createWebviewPanel)(
			RUN_LOG_VIEW_TYPE,
			runLogTitle(uri),
			{ viewColumn: vscode.ViewColumn.Active, preserveFocus: false },
			{ enableScripts: true, retainContextWhenHidden: false, localResourceRoots: [vscode.Uri.joinPath(this.options.extensionUri, 'dist')] },
		);
		const tab = new RunLogTab(uri, { webview: panel.webview, reveal: () => panel.reveal(undefined, false) }, panel);
		this.tabs.set(key, tab);
		this.storeOf(key);
		tab.subscriptions.push(
			panel.webview.onDidReceiveMessage((raw: unknown) => this.receive(uri, raw)),
			panel.onDidChangeViewState(() => {
				if (!panel.visible) {
					// Not retained while hidden: the page loads again (and posts `ready`) when shown.
					tab.ready = false;
				}
			}),
			panel.onDidDispose(() => {
				clearTimeout(tab.timer);
				tab.subscriptions.forEach((s) => s.dispose());
				if (this.tabs.get(key) === tab) {
					this.tabs.delete(key);
				}
				this.changed.fire(key);
			}),
		);
		panel.webview.html = webviewHtml(panel.webview, this.options.extensionUri, 'logs', runLogTitle(uri), { mode: 'local' });
		this.options.log(`Run log: showing ${path.posix.basename(uri.path)}.`);
		// The rows are posted once the page is ready; the seam has them now.
		this.postShow(tab);
	}

	/** A message from `uri`'s editor tab (a test seam too: the integration tests cannot click in it). */
	async receive(uri: vscode.Uri, raw: unknown): Promise<void> {
		const tab = this.tabs.get(uri.toString());
		if (tab) {
			await this.receiveTab(tab, raw);
		}
	}

	/** Story 80: a message from the Run Log view (a test seam too). `ready` comes also before the view has a file. */
	async receiveView(raw: unknown): Promise<void> {
		const m = parseLogsWebviewMessage(raw);
		if (m?.type === 'ready') {
			this.viewReady = true;
			if (!this.viewTab) {
				// No pipeline file yet: the view says how to get one (not the Cloud view's "No pipeline").
				this.postNoFile();
				return;
			}
		}
		if (this.viewTab) {
			await this.receiveTab(this.viewTab, raw);
		}
	}

	/** Story 80: the Run Log view with no file: "Run Log" and `NO_RUN_LOG_MESSAGE`, no rows, no toolbar. */
	private postNoFile(): void {
		const message: LogsHostMessage = {
			type: 'show', title: RUN_LOG_VIEW_NAME, rows: [], dropped: 0, cap: this.options.cap ?? RUN_LOG_CAP, status: '',
			state: {
				range: { kind: 'live', from: 0, to: null }, live: false, done: true, older: 'none', olderError: null, olderNote: null, newerDropped: 0,
				retention: null, deployedAt: null, olderBefore: 0, filter: NO_FILTER, counts: { levels: { error: 0, warn: 0, info: 0, debug: 0, other: 0 }, total: 0, matched: 0 },
				highlightErrors: false, focusId: null, note: NO_RUN_LOG_MESSAGE, panelState: NO_PANEL_STATE, stoppedShort: false, settingUp: false, strip: null,
				window: null, followNote: null, noFile: true,
			},
		};
		this.noFilePosted.push(message);
		if (this.viewReady && this.view) {
			void this.view.webview.postMessage(message);
		}
	}

	private async receiveTab(tab: RunLogTab, raw: unknown): Promise<void> {
		const m = parseLogsWebviewMessage(raw);
		if (!m) {
			return;
		}
		const uri = tab.uri;
		try {
			switch (m.type) {
				case 'ready':
					tab.ready = true;
					this.postShow(tab);
					break;
				case 'filterChanged': {
					const compiled = compileFilter(m.filter);
					if (compiled) {
						tab.filter = m.filter;
						tab.compiled = compiled;
						// Story 79: a filter change shows the whole run again.
						tab.window = undefined;
						tab.focusId = null;
						this.postShow(tab);
					}
					break;
				}
				case 'slotChosen':
					this.chooseSlot(tab, m.from, m.to);
					break;
				case 'aroundRequested': {
					const line = this.lineOf(tab, m.id);
					if (line) {
						this.around(tab, line.n);
					}
					break;
				}
				case 'wholeRunRequested':
					tab.window = undefined;
					tab.focusId = null;
					this.postShow(tab);
					break;
				case 'exportRequested':
					await this.exportTab(tab);
					break;
				case 'openInEditorRequested':
					// Story 80: the view's Open in editor: the file's editor tab.
					if (tab.inView) {
						this.open(uri);
					}
					break;
				case 'copyRequested': {
					const store = this.peek(uri.toString());
					const line = this.lineOf(tab, m.id);
					if (line) {
						const row = runLogRow(line, store.run, this.mask);
						await (this.options.writeClipboard ?? ((t: string) => vscode.env.clipboard.writeText(t)))(row.json ?? row.message);
					}
					break;
				}
				case 'runRequested':
					if (this.peek(uri.toString()).run !== 0) {
						this.options.log(`Run log: ignored Run of ${path.posix.basename(uri.path)}: it has run in this window.`);
						break;
					}
					await (this.options.openDocument ?? ((u: vscode.Uri) => vscode.workspace.openTextDocument(u)))(uri);
					await (this.options.executeCommand ?? ((c: string, ...a: unknown[]) => vscode.commands.executeCommand(c, ...a)))(RUN_COMMAND, uri);
					break;
				default:
					// Live, the range, Load older and the others are not in local mode.
					break;
			}
		} catch (err) {
			this.options.log(`Run log: ${m.type} failed: ${this.mask(errorText(err))}`);
		}
	}

	/** The kept line of the current run a row id (`<run>:<n>`) names. */
	private lineOf(tab: RunLogTab, id: string): StoredLine | undefined {
		const store = this.peek(tab.uri.toString());
		const [run, n] = id.split(':').map(Number);
		return run === store.run && Number.isInteger(n) ? store.line(n) : undefined;
	}

	/** Story 79: a strip bar: the tab narrowed to its times (inclusive), the filter kept. `false` for times not in order. */
	private chooseSlot(tab: RunLogTab, from: number, to: number): boolean {
		if (!Number.isFinite(from) || !Number.isFinite(to) || from >= to) {
			return false;
		}
		tab.window = { kind: 'slot', from, to };
		tab.focusId = null;
		this.postShow(tab);
		return true;
	}

	/** Story 79: the tab narrowed to the kept lines around line `n`, the filter cleared, the line marked and scrolled to. */
	private around(tab: RunLogTab, n: number): void {
		const store = this.peek(tab.uri.toString());
		tab.filter = NO_FILTER;
		tab.compiled = compileFilter(NO_FILTER)!;
		tab.window = { kind: 'around', n };
		if (tab.inView && !this.view) {
			// Story 80: the view is not resolved: recorded only, shown whole on `ready` (this run's, so it is kept).
			tab.focusId = `${store.run}:${n}`;
			tab.run = store.run;
			return;
		}
		// As the Cloud tab: no mark first, so the webview scrolls to the row again when it is the same one.
		tab.focusId = null;
		this.post(tab, { type: 'state', state: this.viewState(tab) });
		tab.focusId = `${store.run}:${n}`;
		this.postShow(tab);
	}

	/**
	 * Story 79: Export…: the rows the tab shows now (a snapshot), masked as shown, oldest first, saved as JSON
	 * lines where the save dialog says, then the message with Open. Ignored when no row is shown; Escape in the
	 * dialog writes nothing.
	 */
	async exportShown(uri: vscode.Uri): Promise<LogsExportResult> {
		const tab = this.tabs.get(uri.toString());
		return tab ? this.exportTab(tab) : { kind: 'nothing' };
	}

	private async exportTab(tab: RunLogTab): Promise<LogsExportResult> {
		const uri = tab.uri;
		const rows = this.shownRows(tab);
		if (rows.length === 0) {
			return { kind: 'nothing' };
		}
		const fileName = path.posix.basename(uri.path);
		const failed = (err: unknown): LogsExportResult => {
			const reason = this.mask(errorText(err));
			const message = `${exportFailedPrefix('line')}${reason}`;
			this.options.log(`Run log: exporting the lines of ${fileName} failed: ${reason}`);
			void this.exportUi.error(message);
			return { kind: 'failed', message };
		};
		let target: vscode.Uri | undefined;
		let message: string;
		const count = rows.length;
		try {
			const text = localExportText(rows);
			const filter = filterActive(tab.filter) ? this.mask(filterText(tab.filter)) : '';
			const name = exportFileName(this.mask(path.posix.parse(fileName).name), Date.now());
			const folder = vscode.workspace.getWorkspaceFolder(uri)?.uri ?? vscode.workspace.workspaceFolders?.[0]?.uri;
			const defaultUri = folder ? vscode.Uri.joinPath(folder, name) : vscode.Uri.file(path.join(os.homedir(), name));
			target = await this.exportUi.save({ defaultUri, filters: { 'JSON lines': ['jsonl'] }, saveLabel: 'Export', title: 'Export the shown lines' });
			if (!target) {
				return { kind: 'cancelled' };
			}
			await vscode.workspace.fs.writeFile(target, new TextEncoder().encode(text));
			this.options.log(this.mask(`Run log: exported ${countText(count, 'line')} of ${fileName} to ${target.scheme === 'file' ? target.fsPath : target.toString()}.`));
			message = exportedMessage(count, this.mask(path.posix.basename(target.path)), 0, 0, this.peek(uri.toString()).cap, filter, 0, 'line');
		} catch (err) {
			return failed(err);
		}
		try {
			const action = await this.exportUi.info(message, OPEN_EXPORT_ACTION);
			if (action === OPEN_EXPORT_ACTION) {
				await (this.options.openExported ?? ((u: vscode.Uri) => vscode.commands.executeCommand('vscode.open', u)))(target);
			}
		} catch (err) {
			// The file is written: the failure to open it is said, the export stands.
			failed(err);
		}
		return { kind: 'exported', uri: target, count, message };
	}

	/** The rows `tab` shows: the kept lines that match its filter and lie inside its window, shaped and masked, oldest first. */
	private shownRows(tab: RunLogTab): LogRow[] {
		const store = this.peek(tab.uri.toString());
		const rows: LogRow[] = [];
		for (const line of store.kept()) {
			const row = runLogRow(line, store.run, this.mask);
			if (matches(row, tab.compiled) && inWindow(tab, line.n, row.time)) {
				rows.push(row);
			}
		}
		return rows;
	}

	/** Test seams: the file's tab is open; its posted messages; the rows a `show` would post now. */
	isOpen(uri: vscode.Uri): boolean {
		return this.tabs.has(uri.toString());
	}

	posted(uri: vscode.Uri): readonly LogsHostMessage[] {
		return this.tabs.get(uri.toString())?.posted ?? [];
	}

	/** The rows the tab shows: the kept lines that match its filter (story 79: inside its window), shaped and masked, oldest first. */
	rows(uri: vscode.Uri): readonly LogRow[] {
		const tab = this.tabs.get(uri.toString());
		const store = this.stores.get(uri.toString());
		if (!store) {
			return [];
		}
		if (tab) {
			return this.shownRows(tab);
		}
		const compiled = compileFilter(NO_FILTER)!;
		return store.kept().map((line) => runLogRow(line, store.run, this.mask)).filter((row) => matches(row, compiled));
	}

	/** The tab's state as it posts it (`undefined`: no tab open). */
	viewStateOf(uri: vscode.Uri): LogsViewState | undefined {
		const tab = this.tabs.get(uri.toString());
		return tab ? this.viewState(tab) : undefined;
	}

	/** How many of the file's current run's oldest lines were dropped for the cap. */
	droppedOf(uri: vscode.Uri): number {
		return this.stores.get(uri.toString())?.dropped ?? 0;
	}

	/**
	 * Story 80: the Run Log view, resolved by VS Code (`<id>.focus` resolves it). Its page posts `ready`
	 * once loaded; it is not retained while hidden (it loads again when shown). Closing it detaches the
	 * host: the state stays on `viewTab`.
	 */
	resolveWebviewView(view: vscode.WebviewView): void {
		this.viewSubscriptions.forEach((s) => s.dispose());
		this.view = view;
		this.viewReady = false;
		view.webview.options = { enableScripts: true, localResourceRoots: [vscode.Uri.joinPath(this.options.extensionUri, 'dist')] };
		view.webview.html = webviewHtml(view.webview, this.options.extensionUri, 'logs', RUN_LOG_VIEW_NAME, { mode: 'local', host: 'view' });
		this.viewSubscriptions = [
			view.webview.onDidReceiveMessage((raw: unknown) => this.receiveView(raw)),
			view.onDidChangeVisibility(() => {
				if (!view.visible) {
					// Not retained while hidden: the page loads again (and posts `ready`) when shown.
					this.viewReady = false;
					if (this.viewTab) {
						this.viewTab.ready = false;
					}
				}
			}),
			view.onDidDispose(() => {
				if (this.view === view) {
					this.view = undefined;
					this.viewReady = false;
					this.viewSubscriptions.forEach((s) => s.dispose());
					this.viewSubscriptions = [];
					if (this.viewTab) {
						// Closed: the state stays for the next open (shown whole on its `ready`).
						clearTimeout(this.viewTab.timer);
						this.viewTab.timer = undefined;
						this.viewTab.host = undefined;
						this.viewTab.ready = false;
					}
				}
			}),
		];
		const tab = this.viewTab ?? (this.activeConfig() ? this.viewOn(this.activeConfig()!) : undefined);
		if (tab) {
			tab.host = { webview: view.webview };
			tab.ready = false;
			// Not kept up to date while unresolved or closed: shaped whole now (sent on `ready`).
			this.postShow(tab);
		}
		this.updateViewDescription();
	}

	/**
	 * Story 80: Show pipeline logs for a local run: `uri` (default: the active config, else the view's file)
	 * in the Run Log view, focused; `atError` (the run menu): around the run's newest ERROR, FATAL or PANIC
	 * line, marked, when one is kept. Works with the view hidden or not yet resolved (posted on `ready`).
	 */
	async showInView(uri?: vscode.Uri, options: { readonly atError?: boolean } = {}): Promise<void> {
		try {
			const target = uri ? (uri.scheme === 'file' ? uri : undefined) : this.activeConfig() ?? this.viewTab?.uri;
			if (!target) {
				(this.options.showInformationMessage ?? ((m: string) => { void vscode.window.showInformationMessage(m); }))(NO_RUN_LOG_MESSAGE);
				return;
			}
			const tab = this.viewOn(target);
			const error = options.atError ? this.peek(target.toString()).newestError() : undefined;
			if (error) {
				this.around(tab, error.n);
			}
			this.options.log(`Run log: showing ${path.posix.basename(target.path)} in the ${RUN_LOG_VIEW_NAME} view.`);
			await (this.options.executeCommand ?? ((c: string, ...a: unknown[]) => vscode.commands.executeCommand(c, ...a)))(`${RUN_LOG_VIEW_ID}.focus`);
		} catch (err) {
			this.options.log(`Show log failed: ${this.mask(errorText(err))}`);
		}
	}

	/**
	 * Story 80: the view on `uri`: another file resets the narrowing and the mark (the filter stays) and is
	 * posted whole; the follow note is cleared.
	 */
	private viewOn(uri: vscode.Uri): RunLogTab {
		const key = uri.toString();
		let tab = this.viewTab;
		if (!tab) {
			tab = new RunLogTab(uri, this.view ? { webview: this.view.webview } : undefined, undefined, true);
			tab.ready = this.viewReady;
			this.viewTab = tab;
		} else if (tab.uri.toString() !== key) {
			clearTimeout(tab.timer);
			tab.timer = undefined;
			tab.uri = uri;
			tab.window = undefined;
			tab.focusId = null;
			// Posted whole below (another file's lines).
			tab.run = -1;
		} else {
			if (tab.followNote !== null) {
				tab.followNote = null;
				this.postViewState(tab);
			}
			return tab;
		}
		tab.followNote = null;
		this.updateViewDescription();
		if (this.view) {
			this.postShow(tab);
		}
		return tab;
	}

	/** Story 80: the view's state again (a note changed); nothing while the view is not resolved (posted on `ready`). */
	private postViewState(tab: RunLogTab): void {
		if (this.view) {
			this.post(tab, { type: 'state', state: this.viewState(tab) });
		}
		this.changed.fire(tab.uri.toString());
	}

	/**
	 * Story 80: the active text editor changed: a pipeline file switches the view; another text editor keeps
	 * the last file, with the note; no text editor (`undefined`: a webview, a Log: tab) changes nothing.
	 */
	private follow(uri: vscode.Uri | undefined): void {
		if (!uri) {
			return;
		}
		if (this.isPipelineFile(uri)) {
			this.viewOn(uri);
			return;
		}
		const tab = this.viewTab;
		// The shown file itself no longer detected (while active): no note, it is not "the last" file.
		if (!tab || tab.uri.toString() === uri.toString()) {
			return;
		}
		const note = followNoteText(path.posix.basename(tab.uri.path));
		if (tab.followNote !== note) {
			tab.followNote = note;
			this.postViewState(tab);
		}
	}

	private updateViewDescription(): void {
		if (this.view) {
			this.view.description = this.viewTab ? path.posix.basename(this.viewTab.uri.path) : undefined;
		}
	}

	/** Story 80 test seams: the view's file, its posted messages, the rows it shows, its state, whether it is visible. */
	viewFile(): vscode.Uri | undefined {
		return this.viewTab?.uri;
	}

	viewPosted(): readonly LogsHostMessage[] {
		return this.viewTab?.posted ?? this.noFilePosted;
	}

	viewRows(): readonly LogRow[] {
		return this.viewTab ? this.shownRows(this.viewTab) : [];
	}

	viewStateOfView(): LogsViewState | undefined {
		return this.viewTab ? this.viewState(this.viewTab) : undefined;
	}

	viewVisible(): boolean {
		return this.view?.visible ?? false;
	}

	/** The view's description (the file name; `undefined`: unresolved or no file). */
	viewDescription(): string | undefined {
		return this.view?.description;
	}

	/** The tab's panel (closing it, in tests). */
	panelOf(uri: vscode.Uri): vscode.WebviewPanel | undefined {
		return this.tabs.get(uri.toString())?.panel;
	}

	dispose(): void {
		for (const tab of this.tabs.values()) {
			clearTimeout(tab.timer);
			tab.subscriptions.forEach((s) => s.dispose());
			tab.panel?.dispose();
		}
		this.tabs.clear();
		if (this.viewTab) {
			clearTimeout(this.viewTab.timer);
			this.viewTab = undefined;
		}
		this.viewSubscriptions.splice(0).forEach((s) => s.dispose());
		this.view = undefined;
		this.subscriptions.splice(0).forEach((s) => s.dispose());
		this.stores.clear();
	}
}

/** How many of the sorted `numbers` are below `first`. */
function countBelow(numbers: readonly number[], first: number): number {
	let k = 0;
	while (k < numbers.length && numbers[k] < first) {
		k++;
	}
	return k;
}

/** Story 79: whether line `n` (its row at `time`) lies inside `tab`'s window (none: the whole run). */
function inWindow(tab: RunLogTab, n: number, time: number): boolean {
	const w = tab.window;
	if (!w) {
		return true;
	}
	return w.kind === 'slot' ? time >= w.from && time <= w.to : n >= w.n - AROUND_LINES && n <= w.n + AROUND_LINES;
}
