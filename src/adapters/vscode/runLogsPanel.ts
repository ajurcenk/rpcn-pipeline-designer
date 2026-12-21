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
// this window shows the not-run state, whose Run <file> runs it. No Live, range, Load older, Export or strip.

import * as path from 'path';
import * as vscode from 'vscode';
import { runLogLineOf, stripAnsi, type RunLogLine } from '../../core/runLogErrors';
import {
	levelOfText, NO_FILTER, NO_PANEL_STATE, parseLogsWebviewMessage, type LogCounts, type LogFilter, type LogLevel, type LogRow, type LogsHostMessage,
	type LogsPanelState, type LogsViewState,
} from '../../shared/logsProtocol';
import { localSourceLabel } from '../../shared/metricsProtocol';
import { errorText } from '../../shared/errorText';
import { compileFilter, matches, type CompiledFilter } from '../logs/filter';
import { webviewHtml } from '../graphPanel/html';
import { maskSecrets } from '../redpandaConnect/secretEnv';
import { RUN_COMMAND, type RunChange, type RunOutput, type RunPhase } from './run';

export const SHOW_RUN_LOG_COMMAND = 'redpandaConnect.showRunLog';
export const RUN_LOG_VIEW_TYPE = 'redpandaConnect.runLog';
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
			this.lines.push({ n: this.next++, raw, at });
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
	readonly cap?: number;
	readonly postMs?: number;
	readonly now?: () => number;
}

/** One open tab of a file's log. */
class RunLogTab {
	ready = false;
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
	timer: ReturnType<typeof setTimeout> | undefined;
	readonly posted: LogsHostMessage[] = [];
	readonly subscriptions: vscode.Disposable[] = [];

	constructor(readonly uri: vscode.Uri, readonly panel: vscode.WebviewPanel) {}
}

export class RunLogPanels implements vscode.Disposable {
	private readonly stores = new Map<string, RunLogStore>();
	private readonly tabs = new Map<string, RunLogTab>();
	private readonly subscriptions: vscode.Disposable[] = [];
	/** The pick shown with no active config (a test seam). */
	ui: RunLogPanelsUi = defaultUi;
	private readonly changed = new vscode.EventEmitter<string>();
	/** Fires with a file's URI string when its tab posted (test seam). */
	readonly onDidChange = this.changed.event;
	/** Every secret value loaded at any time in this window (a set that only grows). */
	private readonly secretsSeen = new Set<string>();
	/** Masks a text: every secret value seen, then the home folder. */
	private readonly mask = (text: string) => this.options.mask(maskSecrets(text, this.secretsSeen));

	constructor(private readonly options: RunLogPanelsOptions) {
		this.learnSecrets();
		this.subscriptions.push(
			this.changed,
			options.runs.onDidOutput(({ uri, chunk, stream }) => this.storeOf(uri).write(chunk, stream)),
			options.runs.onDidChangeRun((change) => this.runChanged(change)),
			...(options.onMaskChanged ? [options.onMaskChanged(() => {
				this.learnSecrets();
				this.tabs.forEach((tab) => this.postShow(tab));
			})] : []),
		);
	}

	private learnSecrets(): void {
		for (const value of this.options.secretValues?.() ?? []) {
			this.secretsSeen.add(value);
		}
	}

	register(): vscode.Disposable[] {
		return [vscode.commands.registerCommand(SHOW_RUN_LOG_COMMAND, (uri?: unknown) => this.show(uri instanceof vscode.Uri ? uri : undefined))];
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
		const tab = this.tabs.get(change.uri);
		if (tab) {
			// The status (and Live's dot) follow the phase.
			this.schedule(tab, true);
		}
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

	private storeChanged(key: string, change: StoreChange): void {
		const tab = this.tabs.get(key);
		if (!tab) {
			return;
		}
		if (change.kind === 'reset') {
			this.postShow(tab);
			return;
		}
		// The dropped lines leave the counts at once (their parses are on them); the new ones go out batched.
		for (const line of change.dropped) {
			if (line.n <= tab.through) {
				tab.levels[levelOfLine(line)]--;
				tab.total--;
			}
		}
		const first = this.storeOf(key).firstN;
		let k = 0;
		while (k < tab.matched.length && tab.matched[k] < first) {
			k++;
		}
		if (k > 0) {
			tab.matched.splice(0, k);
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
		if (!this.tabs.has(tab.uri.toString())) {
			return;
		}
		const store = this.storeOf(tab.uri.toString());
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
			this.post(tab, { type: 'append', rows, dropped: store.dropped, keep: Math.min(tab.matched.length, store.cap) });
		}
		this.post(tab, { type: 'state', state: this.viewState(tab) });
		this.post(tab, { type: 'status', status: this.statusOf(tab.uri) });
		this.changed.fire(tab.uri.toString());
	}

	/** Counts `line` in `tab`; its masked row when it matches the filter. */
	private count(tab: RunLogTab, line: StoredLine, run: number): LogRow | undefined {
		tab.through = line.n;
		const row = runLogRow(line, run, this.mask);
		tab.levels[levelOfLine(line)]++;
		tab.total++;
		if (matches(row, tab.compiled)) {
			tab.matched.push(line.n);
			return row;
		}
		return undefined;
	}

	/** The whole state: every kept line shaped, masked and counted again. */
	private postShow(tab: RunLogTab): void {
		this.learnSecrets();
		clearTimeout(tab.timer);
		tab.timer = undefined;
		const store = this.storeOf(tab.uri.toString());
		tab.run = store.run;
		tab.through = store.firstN - 1;
		tab.levels = { error: 0, warn: 0, info: 0, debug: 0, other: 0 };
		tab.total = 0;
		tab.matched = [];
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
		const store = this.storeOf(tab.uri.toString());
		const panelState: LogsPanelState = store.run === 0 ? { kind: 'notRun', file: path.posix.basename(tab.uri.path) } : NO_PANEL_STATE;
		const counts: LogCounts = { levels: { ...tab.levels }, total: tab.total, matched: tab.matched.length };
		const running = this.options.runs.phaseOf(tab.uri) === 'running';
		const from = store.run === 0 ? 0 : store.startedAt;
		return {
			range: { kind: 'live', from, to: null }, live: running, done: !running, older: 'none', olderError: null, olderNote: null, newerDropped: 0,
			retention: null, deployedAt: null, olderBefore: from, filter: tab.filter, counts, highlightErrors: false, focusId: null, note: null,
			panelState, stoppedShort: false, settingUp: false, strip: null,
		};
	}

	private post(tab: RunLogTab, message: LogsHostMessage): void {
		tab.posted.push(message);
		if (tab.posted.length > MAX_POSTED) {
			tab.posted.splice(0, tab.posted.length - MAX_POSTED);
		}
		if (tab.ready) {
			void tab.panel.webview.postMessage(message);
		}
	}

	/**
	 * Show log: `uri` (default: the active config on disk) in its tab, opened or revealed. With no active
	 * config, a pick of the files that ran in this window (none: `NO_RUN_LOG_MESSAGE`).
	 */
	async show(uri?: vscode.Uri): Promise<void> {
		try {
			const target = uri ? (uri.scheme === 'file' ? uri : undefined) : this.activeConfig();
			if (target) {
				this.open(target);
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

	private activeConfig(): vscode.Uri | undefined {
		const active = (this.options.activeUri ?? (() => vscode.window.activeTextEditor?.document.uri))();
		return active?.scheme === 'file' && (this.options.isConfig ?? (() => true))(active) ? active : undefined;
	}

	private open(uri: vscode.Uri): void {
		const key = uri.toString();
		const open = this.tabs.get(key);
		if (open) {
			open.panel.reveal(undefined, false);
			return;
		}
		const panel = (this.options.createWebviewPanel ?? vscode.window.createWebviewPanel)(
			RUN_LOG_VIEW_TYPE,
			runLogTitle(uri),
			{ viewColumn: vscode.ViewColumn.Active, preserveFocus: false },
			{ enableScripts: true, retainContextWhenHidden: false, localResourceRoots: [vscode.Uri.joinPath(this.options.extensionUri, 'dist')] },
		);
		const tab = new RunLogTab(uri, panel);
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

	/** A message from `uri`'s tab (a test seam too: the integration tests cannot click in it). */
	async receive(uri: vscode.Uri, raw: unknown): Promise<void> {
		const tab = this.tabs.get(uri.toString());
		const m = parseLogsWebviewMessage(raw);
		if (!tab || !m) {
			return;
		}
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
						this.postShow(tab);
					}
					break;
				}
				case 'copyRequested': {
					const store = this.storeOf(uri.toString());
					const [run, n] = m.id.split(':').map(Number);
					const line = run === store.run ? store.line(n) : undefined;
					if (line) {
						const row = runLogRow(line, store.run, this.mask);
						await (this.options.writeClipboard ?? ((t: string) => vscode.env.clipboard.writeText(t)))(row.json ?? row.message);
					}
					break;
				}
				case 'runRequested':
					if (this.storeOf(uri.toString()).run !== 0) {
						this.options.log(`Run log: ignored Run of ${path.posix.basename(uri.path)}: it has run in this window.`);
						break;
					}
					await (this.options.openDocument ?? ((u: vscode.Uri) => vscode.workspace.openTextDocument(u)))(uri);
					await (this.options.executeCommand ?? ((c: string, ...a: unknown[]) => vscode.commands.executeCommand(c, ...a)))(RUN_COMMAND, uri);
					break;
				default:
					// Live, the range, Load older, Export… and the others are not in local mode.
					break;
			}
		} catch (err) {
			this.options.log(`Run log: ${m.type} failed: ${this.mask(errorText(err))}`);
		}
	}

	/** Test seams: the file's tab is open; its posted messages; the rows a `show` would post now. */
	isOpen(uri: vscode.Uri): boolean {
		return this.tabs.has(uri.toString());
	}

	posted(uri: vscode.Uri): readonly LogsHostMessage[] {
		return this.tabs.get(uri.toString())?.posted ?? [];
	}

	/** The rows the tab shows: the kept lines that match its filter, shaped and masked, oldest first. */
	rows(uri: vscode.Uri): readonly LogRow[] {
		const tab = this.tabs.get(uri.toString());
		const store = this.stores.get(uri.toString());
		if (!store) {
			return [];
		}
		const compiled = tab?.compiled ?? compileFilter(NO_FILTER)!;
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

	/** The tab's panel (closing it, in tests). */
	panelOf(uri: vscode.Uri): vscode.WebviewPanel | undefined {
		return this.tabs.get(uri.toString())?.panel;
	}

	dispose(): void {
		for (const tab of this.tabs.values()) {
			clearTimeout(tab.timer);
			tab.subscriptions.forEach((s) => s.dispose());
			tab.panel.dispose();
		}
		this.tabs.clear();
		this.subscriptions.splice(0).forEach((s) => s.dispose());
		this.stores.clear();
	}
}
