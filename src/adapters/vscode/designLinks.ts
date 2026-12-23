// Design links in the editor (story 15): a pipeline's design note, test report and change proposal, from
// the active skills copy's `rpcn_check.py links <pipeline>` (never parsed here; `core/designLinks.ts` maps
// its `data`), as rpcn-skills' `docs/integrations/vscode-links-visualization.md` (3b66fdb) specifies:
//   - the service (`DesignLinks`): for each open, detected pipeline YAML (a `file:` document, not a
//     `_benthos_test` or `.resources` file), and only those, runs
//     `uv run <script> links <pipeline>` (`runRpcnCheck`, 15 s, aborted by a newer run) in the pipeline's
//     workspace folder (else its folder) with a minimal environment (`PATH`, `HOME`, `LANG`, `NO_COLOR=1`,
//     the agent's `UV_CACHE_DIR`). Debounced 300 ms per pipeline, on opening, on a save or a watcher event
//     (create, change, delete) of the pipeline or its three siblings, on a detection change, and when the
//     skills copy or the settings change. The last `data` per pipeline is kept, so lenses do not flicker.
//     Exit 0: the data. Exit 2: nothing. Anything else (another exit, no JSON, no uv, no script, a timeout):
//     nothing, and one masked output-channel line per cause per session;
//   - the script: `redpandaConnect.designLinks.scriptPath` (absolute or `~/`), else the active skills copy's
//     first `skills/<skill>/scripts/rpcn_check.py` of rpcn-author, rpcn-design, rpcn-test;
//   - diagnostics in their own collection (`redpanda-connect-links`, not the graph's node status): a Warning
//     per Design check `mismatch` row, an Information when the report is not current; only on an open
//     pipeline, cleared when it closes or the data says otherwise;
//   - the providers: the line-1 lenses and (8.15) an icon-only gutter mark on the YAML, and a status bar item
//     with the detail as its tooltip and a pick of the hand-off files, and the reverse lens on each hand-off file,
//     from the naming rule alone (its sibling `<name>.yaml`/`.yml` exists): no run for the sibling;
//   - `redpandaConnect.designLinks.enabled: false`: no runs, no lenses, no diagnostics.
// Story 72: a failed, current, ready report with Proposed changes items left for rpcn-author also gets a "Fix from the
// report" lens after the Test lens and an entry in the status pick, each running `redpandaConnect.assistant.fixFromReport`
// on the pipeline (the assistant's pick, then its change run). Whether it is on is the assistant card's own answer
// (`reportFixOf`, from the report on disk); off, the lens is hidden and the pick has "Fix from the report — <reason>",
// which shows the reason when chosen.
// Nothing here writes a hand-off file, or annotates the YAML.

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as vscode from 'vscode';
import { diagnosticsOf, handoffStem, lensesOf, linksDataOf, markOf, pickItemsOf, statusOf, type LinkFix, type LinkMark, type LinkPick, type LinksData } from '../../core/designLinks';
import { rpcnCheckScript, runRpcnCheck } from '../assistant/rpcnTools';
import { findOnPath } from '../redpandaConnect/process';
import { isPipelineFileName } from './assistantView/viewFiles';
import { FIX_FROM_REPORT_COMMAND } from './assistantView/viewTypes';
import { fixOffText } from '../../shared/assistantProtocol';
import { reportFixOf } from './reportFix';
import { workingDirectoryFor } from './workingDirectory';

export const DESIGN_LINKS_COLLECTION = 'redpanda-connect-links';
export const DESIGN_LINKS_SOURCE = 'Design links';
export const DESIGN_LINKS_DEBOUNCE_MS = 300;
export const DESIGN_LINKS_TIMEOUT_MS = 15_000;
export const OPEN_LINK_COMMAND = 'redpandaConnect.designLinks.open';
/** The skills whose `rpcn_check.py` is used, the first present (they carry the same copy). */
export const LINK_SKILLS = ['rpcn-author', 'rpcn-design', 'rpcn-test'] as const;
const WATCH_GLOB = '*.{yaml,yml,design.md,test-report.md,change.md}';
const SETTINGS = ['redpandaConnect.designLinks', 'redpandaConnect.assistant.skillsSource', 'redpandaConnect.assistant.skillsPath'];

export const NO_UV_LINE = 'Design links: uv is not on PATH, so a pipeline\'s design links are not shown.';
export const NO_SKILLS_LINE = 'Design links: the assistant\'s skills copy is not usable, so a pipeline\'s design links are not shown.';

/** The two settings. */
export interface DesignLinksSettings {
	readonly enabled: boolean;
	readonly scriptPath: string;
}

export function readDesignLinksSettings(): DesignLinksSettings {
	const config = vscode.workspace.getConfiguration('redpandaConnect.designLinks');
	const scriptPath = config.get<unknown>('scriptPath', '');
	return { enabled: config.get<unknown>('enabled', true) !== false, scriptPath: typeof scriptPath === 'string' ? scriptPath : '' };
}

/** What the service needs from VS Code (tests pass fakes). */
export interface DesignLinksSource {
	readonly textDocuments: readonly vscode.TextDocument[];
	readonly onDidOpenTextDocument: vscode.Event<vscode.TextDocument>;
	readonly onDidCloseTextDocument: vscode.Event<vscode.TextDocument>;
	readonly onDidSaveTextDocument: vscode.Event<vscode.TextDocument>;
	readonly onDidChangeConfiguration: vscode.Event<vscode.ConfigurationChangeEvent>;
	createDiagnosticCollection(name: string): vscode.DiagnosticCollection;
	createFileSystemWatcher(pattern: vscode.GlobPattern): vscode.FileSystemWatcher;
	getWorkspaceFolder(uri: vscode.Uri): vscode.WorkspaceFolder | undefined;
}

const vscodeSource: DesignLinksSource = {
	get textDocuments() { return vscode.workspace.textDocuments; },
	onDidOpenTextDocument: vscode.workspace.onDidOpenTextDocument,
	onDidCloseTextDocument: vscode.workspace.onDidCloseTextDocument,
	onDidSaveTextDocument: vscode.workspace.onDidSaveTextDocument,
	onDidChangeConfiguration: vscode.workspace.onDidChangeConfiguration,
	createDiagnosticCollection: (name) => vscode.languages.createDiagnosticCollection(name),
	createFileSystemWatcher: (pattern) => vscode.workspace.createFileSystemWatcher(pattern),
	getWorkspaceFolder: (uri) => vscode.workspace.getWorkspaceFolder(uri),
};

export interface DesignLinksOptions {
	readonly detection: { isDetected(uri: string | vscode.Uri): boolean; readonly onDidChangeDetection: vscode.Event<{ readonly uri: string; readonly detected: boolean }> };
	/** The active skills copy's folder (`undefined`: none usable). */
	readonly skillsDir: () => string | undefined;
	/** Fires when the active skills copy may have changed (`AssistantSkills.onDidChange`). */
	readonly skillsChanged?: vscode.Event<unknown>;
	/** The agent's `UV_CACHE_DIR`. */
	readonly uvCacheDir: string;
	readonly log: (line: string) => void;
	/** Masks a logged text (the home folder). */
	readonly mask: (text: string) => string;
	/** The environment the minimal one is taken from (default: the extension host's, read at each run). */
	readonly baseEnv?: () => Readonly<Record<string, string | undefined>>;
	/** A test's seam: what runs the script. */
	readonly run?: typeof runRpcnCheck;
	readonly debounceMs?: number;
	readonly timeoutMs?: number;
	readonly settings?: () => DesignLinksSettings;
	readonly source?: DesignLinksSource;
}

interface PipelineState {
	timer?: ReturnType<typeof setTimeout>;
	controller?: AbortController;
	data?: LinksData;
}

type Resolved = { readonly kind: 'ok'; readonly script: string } | { readonly kind: 'none'; readonly cause: string; readonly line: string };

const key = (fsPath: string) => path.normalize(fsPath);
const isYamlPath = (p: string) => /\.ya?ml$/i.test(p);

function isFile(p: string): boolean {
	try {
		return fs.statSync(p).isFile();
	} catch {
		return false;
	}
}

/** `~` or `~/…` expanded to the home folder. */
function expandHome(p: string): string {
	return p === '~' ? os.homedir() : p.startsWith('~/') ? path.join(os.homedir(), p.slice(2)) : p;
}

/** The last non-empty line of a text, at most 200 characters. */
function lastLine(text: string): string {
	const line = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).at(-1) ?? '';
	return line.length > 200 ? `${line.slice(0, 199)}…` : line;
}

export class DesignLinks implements vscode.Disposable {
	private readonly states = new Map<string, PipelineState>();
	private readonly logged = new Set<string>();
	private readonly collection: vscode.DiagnosticCollection;
	private readonly subscriptions: vscode.Disposable[] = [];
	/** Per folder outside every workspace folder that holds an open pipeline or hand-off file: its watcher. */
	private readonly folders = new Map<string, vscode.Disposable>();
	private readonly updated = new vscode.EventEmitter<string>();
	private readonly source: DesignLinksSource;
	private disposed = false;
	/** Fires with a pipeline's path when its data (or its absence) changed. */
	readonly onDidUpdate = this.updated.event;
	/** Runs started (test seam). */
	runCount = 0;
	/** Runs going (test seam). */
	inFlight = 0;

	constructor(private readonly options: DesignLinksOptions) {
		this.source = options.source ?? vscodeSource;
		this.collection = this.source.createDiagnosticCollection(DESIGN_LINKS_COLLECTION);
		const watcher = this.source.createFileSystemWatcher(`**/${WATCH_GLOB}`);
		const onFile = (uri: vscode.Uri) => this.changedPath(uri.fsPath);
		this.subscriptions.push(
			this.collection,
			this.updated,
			watcher,
			watcher.onDidCreate(onFile),
			watcher.onDidChange(onFile),
			watcher.onDidDelete(onFile),
			this.source.onDidOpenTextDocument((doc) => {
				this.watchFolderOf(doc.uri);
				this.changedPath(doc.uri.fsPath);
			}),
			this.source.onDidSaveTextDocument((doc) => this.changedPath(doc.uri.fsPath)),
			this.source.onDidCloseTextDocument(() => this.prune()),
			options.detection.onDidChangeDetection((change) => {
				const uri = vscode.Uri.parse(change.uri);
				if (change.detected) {
					this.changedPath(uri.fsPath);
				} else {
					this.prune();
				}
			}),
			this.source.onDidChangeConfiguration((e) => {
				if (SETTINGS.some((s) => e.affectsConfiguration(s))) {
					this.refreshAll();
				}
			}),
		);
		if (options.skillsChanged) {
			this.subscriptions.push(options.skillsChanged(() => this.refreshAll()));
		}
		this.refreshAll();
	}

	dispose(): void {
		this.disposed = true;
		for (const state of this.states.values()) {
			clearTimeout(state.timer);
			state.controller?.abort();
		}
		this.states.clear();
		this.folders.forEach((w) => w.dispose());
		this.folders.clear();
		this.subscriptions.forEach((s) => s.dispose());
	}

	private settings(): DesignLinksSettings {
		return (this.options.settings ?? readDesignLinksSettings)();
	}

	/** Whether `redpandaConnect.designLinks.enabled` is on. */
	get enabled(): boolean {
		return this.settings().enabled;
	}

	/** The last `data` of a pipeline (by its file path); `undefined`: none, or the feature is off. */
	dataFor(pipeline: string | vscode.Uri): LinksData | undefined {
		return this.settings().enabled ? this.states.get(key(typeof pipeline === 'string' ? pipeline : pipeline.fsPath))?.data : undefined;
	}

	/** The pipeline of an open YAML document, when it is one the links are for. */
	pipelineOf(doc: vscode.TextDocument): string | undefined {
		return doc.uri.scheme === 'file' && isYamlPath(doc.uri.fsPath) && isPipelineFileName(path.basename(doc.uri.fsPath)) && this.options.detection.isDetected(doc.uri)
			? key(doc.uri.fsPath) : undefined;
	}

	/** A hand-off file's pipeline: its sibling `<name>.yaml` (else `.yml`) on disk; `undefined`: none. */
	handoffPipelineOf(uri: vscode.Uri): string | undefined {
		if (uri.scheme !== 'file') {
			return undefined;
		}
		const stem = handoffStem(uri.fsPath);
		if (!stem || !isPipelineFileName(`${path.basename(stem)}.yaml`)) {
			return undefined;
		}
		return [`${stem}.yaml`, `${stem}.yml`].map(key).find(isFile);
	}

	/** Schedules a pipeline's first run, when it has none yet (a provider asking before any trigger). */
	ensure(pipeline: string): void {
		if (!this.states.has(pipeline) && this.wanted().has(pipeline)) {
			this.schedule(pipeline);
		}
	}

	/** The pipelines the links are for: each open detected pipeline. */
	private wanted(): Set<string> {
		const out = new Set<string>();
		for (const doc of this.source.textDocuments) {
			const own = this.pipelineOf(doc);
			if (own) {
				out.add(own);
			}
		}
		return out;
	}

	/** A file was opened, saved, created, changed or deleted: the pipelines it belongs to run again. */
	private changedPath(fsPath: string): void {
		if (this.disposed || !this.settings().enabled) {
			return;
		}
		const stem = handoffStem(fsPath);
		const candidates = isYamlPath(fsPath) ? [key(fsPath)] : stem ? [`${stem}.yaml`, `${stem}.yml`].map(key) : [];
		if (candidates.length === 0) {
			return;
		}
		const wanted = this.wanted();
		for (const c of candidates) {
			if (wanted.has(c)) {
				this.schedule(c);
			} else {
				// A sibling pipeline created or deleted: the reverse lenses ask again.
				this.updated.fire(c);
			}
		}
		// A deleted pipeline (or one that is no pipeline now): its data goes.
		this.prune(wanted);
	}

	private refreshAll(): void {
		if (this.disposed) {
			return;
		}
		if (!this.settings().enabled) {
			for (const [k, state] of this.states) {
				clearTimeout(state.timer);
				state.controller?.abort();
				this.states.delete(k);
				this.collection.delete(vscode.Uri.file(k));
				this.updated.fire(k);
			}
			return;
		}
		for (const doc of this.source.textDocuments) {
			this.watchFolderOf(doc.uri);
		}
		const wanted = this.wanted();
		for (const k of wanted) {
			this.schedule(k);
		}
		this.prune(wanted);
	}

	/** Drops the pipelines no open document wants, and the diagnostics of a pipeline no longer open. */
	private prune(wanted: Set<string> = this.wanted()): void {
		for (const [k, state] of this.states) {
			if (!wanted.has(k)) {
				clearTimeout(state.timer);
				state.controller?.abort();
				this.states.delete(k);
				this.collection.delete(vscode.Uri.file(k));
				this.updated.fire(k);
			}
		}
		const open = new Set(this.source.textDocuments.map((d) => path.dirname(d.uri.fsPath)));
		for (const [dir, watcher] of this.folders) {
			if (!open.has(dir)) {
				watcher.dispose();
				this.folders.delete(dir);
			}
		}
	}

	private schedule(pipeline: string): void {
		let state = this.states.get(pipeline);
		if (!state) {
			state = {};
			this.states.set(pipeline, state);
		}
		const s = state;
		clearTimeout(s.timer);
		s.timer = setTimeout(() => {
			s.timer = undefined;
			void this.runLinks(pipeline, s);
		}, this.options.debounceMs ?? DESIGN_LINKS_DEBOUNCE_MS);
	}

	/** The script to run, or why there is none. */
	private resolveScript(): Resolved {
		const setting = this.settings().scriptPath.trim();
		if (setting) {
			const abs = expandHome(setting);
			if (!path.isAbsolute(abs)) {
				return { kind: 'none', cause: `scriptPath:${setting}`, line: `Design links: redpandaConnect.designLinks.scriptPath must be an absolute path (or start with ~/): ${setting}` };
			}
			return isFile(abs) ? { kind: 'ok', script: abs } : { kind: 'none', cause: `scriptPath:${abs}`, line: `Design links: redpandaConnect.designLinks.scriptPath is not a file: ${abs}` };
		}
		const dir = this.options.skillsDir();
		if (!dir) {
			return { kind: 'none', cause: 'no-skills', line: NO_SKILLS_LINE };
		}
		const script = LINK_SKILLS.map((skill) => rpcnCheckScript(dir, skill)).find(isFile);
		return script ? { kind: 'ok', script } : { kind: 'none', cause: `no-script:${dir}`, line: `Design links: no rpcn_check.py in the skills copy ${dir}, so a pipeline's design links are not shown.` };
	}

	private logOnce(cause: string, line: string): void {
		if (!this.logged.has(cause)) {
			this.logged.add(cause);
			this.options.log(this.options.mask(line));
		}
	}

	private async runLinks(pipeline: string, state: PipelineState): Promise<void> {
		if (this.disposed || this.states.get(pipeline) !== state || !this.settings().enabled) {
			return;
		}
		// A newer run aborts the older one.
		state.controller?.abort();
		const controller = new AbortController();
		state.controller = controller;
		const current = () => !this.disposed && this.states.get(pipeline) === state && state.controller === controller;
		const resolved = this.resolveScript();
		const base = (this.options.baseEnv ?? (() => process.env))();
		const env: Record<string, string> = {
			PATH: base.PATH ?? '',
			HOME: base.HOME ?? os.homedir(),
			LANG: base.LANG || 'C.UTF-8',
			NO_COLOR: '1',
			UV_CACHE_DIR: this.options.uvCacheDir,
		};
		if (resolved.kind === 'none') {
			this.logOnce(resolved.cause, resolved.line);
			this.settle(pipeline, state, undefined);
			return;
		}
		if (!findOnPath('uv', env.PATH)) {
			this.logOnce('no-uv', NO_UV_LINE);
			this.settle(pipeline, state, undefined);
			return;
		}
		const cwd = workingDirectoryFor(vscode.Uri.file(pipeline), (u) => this.source.getWorkspaceFolder(u));
		this.runCount++;
		this.inFlight++;
		let outcome;
		try {
			outcome = await (this.options.run ?? runRpcnCheck)(resolved.script, ['links', pipeline], env, cwd, this.options.timeoutMs ?? DESIGN_LINKS_TIMEOUT_MS, controller.signal);
		} finally {
			this.inFlight--;
		}
		if (!current() || outcome.aborted) {
			return;
		}
		state.controller = undefined;
		if (outcome.spawnError !== undefined) {
			this.logOnce('spawn', `Design links: uv could not start: ${outcome.spawnError}`);
		} else if (outcome.timedOut) {
			this.logOnce('timeout', `Design links: rpcn_check.py links timed out after ${Math.round((this.options.timeoutMs ?? DESIGN_LINKS_TIMEOUT_MS) / 1000)} s.`);
		} else if (outcome.code === 0) {
			let data: LinksData | undefined;
			try {
				data = linksDataOf(JSON.parse(outcome.stdout));
			} catch {
				data = undefined;
			}
			if (!data) {
				this.logOnce('json', 'Design links: rpcn_check.py links printed no links JSON, so a pipeline\'s design links are not shown.');
			}
			this.settle(pipeline, state, data);
			return;
		} else if (outcome.code !== 2) {
			const detail = lastLine(outcome.stderr);
			this.logOnce(`exit:${outcome.code}`, `Design links: rpcn_check.py links exited ${outcome.code ?? 'abnormally'}${detail ? `: ${detail}` : '.'}`);
		}
		this.settle(pipeline, state, undefined);
	}

	/** Keeps a run's data (or none), and shows its diagnostics on the pipeline while it is open. */
	private settle(pipeline: string, state: PipelineState, data: LinksData | undefined): void {
		if (this.disposed || this.states.get(pipeline) !== state) {
			return;
		}
		state.data = data;
		const uri = vscode.Uri.file(pipeline);
		const doc = this.source.textDocuments.find((d) => this.pipelineOf(d) === pipeline);
		if (!data || !doc) {
			this.collection.delete(uri);
		} else {
			const range = doc.lineAt(0).range;
			this.collection.set(uri, diagnosticsOf(data).map((d) => {
				const diagnostic = new vscode.Diagnostic(range, d.message, d.severity === 'warning' ? vscode.DiagnosticSeverity.Warning : vscode.DiagnosticSeverity.Information);
				diagnostic.source = DESIGN_LINKS_SOURCE;
				return diagnostic;
			}));
		}
		this.updated.fire(pipeline);
	}

	/** A pipeline or hand-off file outside every workspace folder: a watcher on its folder (the workspace glob misses it). */
	private watchFolderOf(uri: vscode.Uri): void {
		if (this.disposed || uri.scheme !== 'file' || !(isYamlPath(uri.fsPath) || handoffStem(uri.fsPath)) || this.source.getWorkspaceFolder(uri)) {
			return;
		}
		const dir = path.dirname(uri.fsPath);
		if (this.folders.has(dir)) {
			return;
		}
		const watcher = this.source.createFileSystemWatcher(new vscode.RelativePattern(vscode.Uri.file(dir), WATCH_GLOB));
		const onFile = (u: vscode.Uri) => this.changedPath(u.fsPath);
		const subscriptions = [watcher.onDidCreate(onFile), watcher.onDidChange(onFile), watcher.onDidDelete(onFile)];
		this.folders.set(dir, new vscode.Disposable(() => {
			watcher.dispose();
			subscriptions.forEach((s) => s.dispose());
		}));
	}
}

const FIRST_LINE = new vscode.Range(0, 0, 0, 0);

/** Story 72: Fix from the report on `data`'s report, as the assistant's card decides it (`reportFixOf`); none: no report, or a pass. */
export function fixOfLinks(pipeline: string, data: LinksData): LinkFix | undefined {
	if (data.test_report.state === 'missing') {
		return undefined;
	}
	const file = data.test_report.file;
	const fix = reportFixOf(path.isAbsolute(file) ? file : path.resolve(path.dirname(pipeline), file));
	return fix.kind === 'on' ? { kind: 'on', items: fix.items.length } : fix.kind === 'off' ? { kind: 'off', hint: fix.hint } : undefined;
}

/** The command a lens runs: opens `file` (at a 1-based `line`). */
export async function openLink(file: string, line?: number): Promise<void> {
	const at = typeof line === 'number' && line >= 1 ? new vscode.Position(line - 1, 0) : undefined;
	await vscode.window.showTextDocument(vscode.Uri.file(file), at ? { selection: new vscode.Range(at, at) } : {});
}

/** The line-1 lenses on a pipeline: Design, Test, Change, and "In line with the design". */
export class DesignLinksLensProvider implements vscode.CodeLensProvider {
	readonly onDidChangeCodeLenses: vscode.Event<void>;

	constructor(private readonly links: DesignLinks) {
		this.onDidChangeCodeLenses = (listener, thisArg, disposables) => links.onDidUpdate(() => listener.call(thisArg, undefined), undefined, disposables);
	}

	provideCodeLenses(doc: vscode.TextDocument): vscode.CodeLens[] {
		const pipeline = this.links.pipelineOf(doc);
		if (!pipeline) {
			return [];
		}
		const data = this.links.dataFor(pipeline);
		if (!data) {
			this.links.ensure(pipeline);
			return [];
		}
		return lensesOf(data, fixOfLinks(pipeline, data)).map((lens) => new vscode.CodeLens(FIRST_LINE, lens.kind === 'fix'
			? { title: lens.title, command: FIX_FROM_REPORT_COMMAND, arguments: [vscode.Uri.file(pipeline)] }
			: lens.file === undefined
				? { title: `$(check) ${lens.title}`, command: '' }
				: { title: lens.title, command: OPEN_LINK_COMMAND, arguments: lens.line !== undefined ? [lens.file, lens.line] : [lens.file] }));
	}
}

const MARK_ICONS: Readonly<Record<LinkMark, string>> = { inLine: 'in-line.svg', warn: 'warn.svg', error: 'error.svg' };

/**
 * 8.15's manual check: a gutter mark on line 1 of a pipeline with any hand-off file (`markOf`: green, yellow,
 * red), on its visible editors, refreshed with the data. Icon only: the detail is in the status bar item
 * (VS Code gives an extension's decoration no hover on its gutter icon). No mark with the feature off or no data.
 */
export class DesignLinksMarks implements vscode.Disposable {
	private readonly types: Readonly<Record<LinkMark, vscode.TextEditorDecorationType>>;
	private readonly subscriptions: vscode.Disposable[] = [];
	/** The mark applied per visible pipeline (`uri.toString()`), the test seam. */
	private readonly applied = new Map<string, LinkMark>();

	constructor(private readonly links: DesignLinks, mediaDir: vscode.Uri) {
		const type = (mark: LinkMark) => vscode.window.createTextEditorDecorationType({
			gutterIconPath: vscode.Uri.joinPath(mediaDir, 'design-links', MARK_ICONS[mark]),
			gutterIconSize: '80%',
		});
		this.types = { inLine: type('inLine'), warn: type('warn'), error: type('error') };
		this.subscriptions.push(
			...Object.values(this.types),
			links.onDidUpdate(() => this.apply()),
			vscode.window.onDidChangeVisibleTextEditors(() => this.apply()),
		);
		this.apply();
	}

	/** The mark on a pipeline's visible editor (`undefined`: none, or not visible). */
	markFor(uri: vscode.Uri): LinkMark | undefined {
		return this.applied.get(uri.toString());
	}

	private apply(): void {
		this.applied.clear();
		for (const editor of vscode.window.visibleTextEditors) {
			const pipeline = this.links.pipelineOf(editor.document);
			const data = pipeline ? this.links.dataFor(pipeline) : undefined;
			const mark = data ? markOf(data) : null;
			for (const m of Object.keys(this.types) as LinkMark[]) {
				editor.setDecorations(this.types[m], m === mark ? [FIRST_LINE] : []);
			}
			if (mark) {
				this.applied.set(editor.document.uri.toString(), mark);
			}
		}
	}

	dispose(): void {
		this.subscriptions.forEach((d) => d.dispose());
	}
}

export const PICK_LINK_COMMAND = 'redpandaConnect.designLinks.pick';

/** Markdown with every syntax character backslash-escaped, and nothing else changed (no `&nbsp;`, no icons). */
function escapeMarkdown(text: string): string {
	return text.replace(/[\\`*_{}[\]()#+\-.!|<>~$]/g, '\\$&');
}

/** The status item's tooltip: each heading in bold, its lines as a list. Plain text, no theme icons, no HTML. */
export function statusTooltip(lines: readonly string[]): vscode.MarkdownString {
	const md = lines.map((l) => (l.startsWith('  ') ? `- ${escapeMarkdown(l.trim())}` : `\n**${escapeMarkdown(l)}**\n`)).join('\n');
	const out = new vscode.MarkdownString(md.trim());
	out.supportThemeIcons = false;
	out.supportHtml = false;
	return out;
}

/** What the status item shows (the test seam): its text, its tooltip as plain text, whether it is shown. */
export interface DesignLinksStatusView {
	readonly text: string;
	readonly tooltip: string;
	readonly visible: boolean;
}

/**
 * 8.15's manual check: a status bar item while the active editor is a detected pipeline whose links have a
 * mark: `$(link) Design: in line`, `stale`, `mismatch`, `malformed`, … (`statusOf`); its tooltip has the
 * detail; a click picks one of the hand-off files there and opens it (a malformed one at its line; story 72: or
 * Fix from the report, which runs the assistant's fix on the pipeline). Hidden
 * for anything else, with no data, or with the feature off.
 */
export class DesignLinksStatus implements vscode.Disposable {
	private readonly item = vscode.window.createStatusBarItem('redpandaConnect.designLinks', vscode.StatusBarAlignment.Left, 49);
	private readonly subscriptions: vscode.Disposable[] = [];
	private view: DesignLinksStatusView = { text: '', tooltip: '', visible: false };
	/** The quick pick (a test may replace it). */
	pick: (items: (vscode.QuickPickItem & LinkPick)[]) => Thenable<(vscode.QuickPickItem & LinkPick) | undefined> = (items) =>
		vscode.window.showQuickPick(items, { title: 'Design links', placeHolder: 'Open a hand-off file' });
	/** Story 72: an information message (a test may replace it): why Fix from the report is off. */
	info: (message: string) => Thenable<unknown> = (message) => vscode.window.showInformationMessage(message);

	constructor(private readonly links: DesignLinks) {
		this.item.name = 'Redpanda Connect design links';
		this.item.command = PICK_LINK_COMMAND;
		this.subscriptions.push(
			this.item,
			vscode.commands.registerCommand(PICK_LINK_COMMAND, () => this.choose()),
			links.onDidUpdate(() => this.update()),
			vscode.window.onDidChangeActiveTextEditor(() => this.update()),
		);
		this.update();
	}

	private activeData(): LinksData | undefined {
		return this.active()?.data;
	}

	/** The active editor's pipeline and its data. */
	private active(): { readonly pipeline: string; readonly data: LinksData } | undefined {
		const doc = vscode.window.activeTextEditor?.document;
		const pipeline = doc ? this.links.pipelineOf(doc) : undefined;
		const data = pipeline ? this.links.dataFor(pipeline) : undefined;
		return pipeline && data ? { pipeline, data } : undefined;
	}

	/** The test seam: what the item shows now. */
	statusFor(): DesignLinksStatusView {
		return this.view;
	}

	/** The test seam: the quick pick's entries for the active pipeline. */
	pickItems(): LinkPick[] {
		const active = this.active();
		// Story 72: the pick's Fix from the report runs on the active pipeline itself.
		return active ? pickItemsOf(active.data, fixOfLinks(active.pipeline, active.data)).map((p) => (p.fix || p.fixOff !== undefined ? { ...p, file: active.pipeline } : p)) : [];
	}

	private update(): void {
		const data = this.activeData();
		const status = data ? statusOf(data) : undefined;
		if (!status) {
			this.item.hide();
			this.view = { text: '', tooltip: '', visible: false };
			return;
		}
		this.item.text = `$(link) ${status.text}`;
		this.item.tooltip = statusTooltip(status.lines);
		this.item.show();
		this.view = { text: this.item.text, tooltip: status.lines.map((l) => l.trim()).join('\n'), visible: true };
	}

	private async choose(): Promise<void> {
		const items = this.pickItems().map((p) => ({ ...p, detail: p.fix || p.fixOff !== undefined ? undefined : path.basename(p.file) }));
		if (items.length === 0) {
			return;
		}
		const chosen = await this.pick(items);
		if (chosen?.fixOff !== undefined) {
			// Story 72: the fix is off: why, in a message.
			await this.info(fixOffText(chosen.fixOff));
		} else if (chosen?.fix) {
			// Story 72: the assistant's Fix from the report on the pipeline.
			await vscode.commands.executeCommand(FIX_FROM_REPORT_COMMAND, vscode.Uri.file(chosen.file));
		} else if (chosen) {
			await vscode.commands.executeCommand(OPEN_LINK_COMMAND, chosen.file, ...(chosen.line !== undefined ? [chosen.line] : []));
		}
	}

	dispose(): void {
		this.subscriptions.forEach((d) => d.dispose());
	}
}

/** The reverse lens on a hand-off file: "Pipeline: <name>.yaml", which opens its sibling pipeline (by the naming rule; nothing runs). */
export class HandoffLensProvider implements vscode.CodeLensProvider {
	static readonly selector: vscode.DocumentSelector = [
		{ scheme: 'file', pattern: '**/*.design.md' },
		{ scheme: 'file', pattern: '**/*.test-report.md' },
		{ scheme: 'file', pattern: '**/*.change.md' },
	];
	readonly onDidChangeCodeLenses: vscode.Event<void>;

	constructor(private readonly links: DesignLinks) {
		this.onDidChangeCodeLenses = (listener, thisArg, disposables) => links.onDidUpdate(() => listener.call(thisArg, undefined), undefined, disposables);
	}

	provideCodeLenses(doc: vscode.TextDocument): vscode.CodeLens[] {
		const pipeline = this.links.enabled ? this.links.handoffPipelineOf(doc.uri) : undefined;
		return pipeline ? [new vscode.CodeLens(FIRST_LINE, { title: `Pipeline: ${path.basename(pipeline)}`, command: OPEN_LINK_COMMAND, arguments: [pipeline] })] : [];
	}
}
