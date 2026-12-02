// Story 10: the latest `rpcn-skills` from GitHub, the VS Code side (`skillsDownload.ts` does the work):
//   - Try the latest skills… (`redpandaConnect.assistant.tryLatestSkills`): resolves the newest commit of the
//     repository's default branch (`redpandaConnect.assistant.skillsRepository`), downloads it into a staging
//     folder in `<globalStorage>/rpcn-skills`, checks it, and shows a modal: the commit and its date,
//     `plugin.json`'s version, the commit titles since the copy in use, and that the skills run code. Only
//     Use these skills swaps it into `<globalStorage>/rpcn-skills/<sha>/`, records `{sha, date, version}` in
//     `globalState` and sets `skillsSource: latest` (user settings). Older copies stay (another window's
//     run may use one): a window's runs record the copy they use, and a window that starts removes the copies
//     neither the latest record nor a live window uses. Cancel (or Escape)
//     changes nothing and removes the staging folder. Nothing is ever downloaded on its own;
//   - Use the bundled skills (`…useBundledSkills`): `skillsSource: bundled`; the downloaded copy stays on disk.
// A failure keeps the copy in use, with a message naming why. Neither command switches while a run goes or a
// try is in progress; an invalid `skillsRepository` is refused before anything is downloaded. The
// download honours the same proxy settings as the runtime's install (`proxyConfigFor`).

import * as fs from 'fs';
import type * as http from 'http';
import * as path from 'path';
import * as vscode from 'vscode';
import { errorText } from '../../shared/errorText';
import { shortDate, TRY_LATEST_SKILLS_LABEL } from '../../shared/assistantProtocol';
import { registryAgent, RuntimeCancelled, type ProxyConfig } from '../assistant/runtime';
import {
	commitTitles, DEFAULT_SKILLS_REPOSITORY, discardStaging, downloadedCopy, downloadSkills, GITHUB, installSkills, isSha, latestCommit, parseRecord, recordCopyUse, removeUnusedCopies, SAME_SKILLS_TEXT,
	SKILLS_DOWNLOAD_FOLDER, SkillsDownloadError, validRepository, type GitHubEndpoints, type LatestSkillsRecord, type SkillsChanges, type StagedSkills,
} from '../assistant/skillsDownload';
import { proxyConfigFor } from './assistantRuntime';

export const TRY_LATEST_SKILLS_COMMAND = 'redpandaConnect.assistant.tryLatestSkills';
export const USE_BUNDLED_SKILLS_COMMAND = 'redpandaConnect.assistant.useBundledSkills';
/** `globalState`: the downloaded copy in use (`LatestSkillsRecord`). */
export const LATEST_SKILLS_KEY = 'redpandaConnect.assistant.latestSkills';
export const USE_THESE_SKILLS = 'Use these skills';
export const SKILLS_BUSY_TEXT = 'Wait for the current request to finish.';
export const SKILLS_TRYING_TEXT = 'A download of the skills is in progress.';
export const BAD_REPOSITORY_TEXT = '`redpandaConnect.assistant.skillsRepository` must be owner/name.';
export const RUNS_CODE_TEXT = 'These skills run code on your machine (their checks run without asking).';
export const BUNDLED_SKILLS_TEXT = 'The assistant uses the bundled skills.';

export type TrySkillsOutcome = 'switched' | 'cancelled' | 'same' | 'failed' | 'busy';
export type UseBundledOutcome = 'bundled' | 'busy';

/** What a test may replace: the confirm modal, the progress notification and the messages. */
export interface AssistantSkillsUi {
	/** The modal confirm: `USE_THESE_SKILLS`, or `undefined` (Cancel, Escape). */
	confirm(message: string, detail: string): Thenable<string | undefined>;
	/** Runs `task` under a cancellable progress notification; `cancel` is called when the user cancels. */
	progress<T>(title: string, task: (report: (message: string) => void) => Promise<T>, cancel: () => void): Thenable<T>;
	showInfo(message: string): Thenable<unknown>;
	showError(message: string): Thenable<unknown>;
}

export interface AssistantSkillsOptions {
	readonly extensionUri: vscode.Uri;
	readonly storageDir: string;
	readonly globalState: vscode.Memento;
	readonly log: (line: string) => void;
	/** Masks a text shown or logged (credentials, the home folder). */
	readonly mask: (text: string) => string;
	/** Whether an assistant run is going (the source never changes meanwhile). */
	readonly running: () => boolean;
	/** The resolved binary's version (`undefined`: none). */
	readonly binaryVersion: () => string | undefined;
	/** The copy in use: its kind, and with `latest` its sha. */
	readonly inUse: () => { readonly kind: string; readonly sha?: string };
}

/** Test seam: GitHub's endpoints, the folder and the proxy (`null`: back to the real one). */
export interface AssistantSkillsTestOverrides {
	readonly endpoints?: GitHubEndpoints | null;
	readonly root?: string | null;
	readonly proxy?: ProxyConfig | null;
	/** The agent for each request (`null`: `registryAgent` with the proxy settings). */
	readonly agentFor?: ((url: URL) => http.Agent | undefined) | null;
	/** No data this long ends a request (`null`: the default 60 s). */
	readonly idleTimeoutMs?: number | null;
	/** `null`: forget the record. */
	readonly record?: null;
}

/** The confirm's detail: the version, the commit, the changes since the copy in use, and the warning. */
export function confirmDetail(repo: string, staged: Pick<StagedSkills, 'sha' | 'date' | 'version' | 'minVersion'>, changes: SkillsChanges | undefined, since: string): string {
	const day = shortDate(staged.date, true);
	const lines = [
		`Version ${staged.version || 'not given'} (plugin.json): commit ${staged.sha.slice(0, 7)}${day ? ` of ${day}` : ''}, the newest on ${repo}'s default branch. It is not a reviewed release.`,
		...(staged.minVersion ? [`It needs Redpanda Connect ${staged.minVersion} or newer.`] : []),
		'',
	];
	if (!changes) {
		lines.push(`The changes since ${since} could not be listed.`);
	} else if (changes.titles.length === 0) {
		lines.push(`No changes since ${since} are listed.`);
	} else {
		lines.push(`Changes since ${since}:`, ...changes.titles.map((t) => `  • ${t}`));
		if (changes.total > changes.titles.length) {
			lines.push(`  …and ${changes.total - changes.titles.length} more`);
		}
	}
	lines.push('', RUNS_CODE_TEXT);
	return lines.join('\n');
}

export class AssistantSkills implements vscode.Disposable {
	ui: AssistantSkillsUi = {
		confirm: (message, detail) => vscode.window.showWarningMessage(message, { modal: true, detail }, USE_THESE_SKILLS),
		progress: (title, task, cancel) => vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title, cancellable: true }, (progress, token) => {
			token.onCancellationRequested(cancel);
			return task((message) => progress.report({ message }));
		}),
		showInfo: (m) => vscode.window.showInformationMessage(m),
		showError: (m) => vscode.window.showErrorMessage(m),
	};
	private readonly changed = new vscode.EventEmitter<void>();
	readonly onDidChange = this.changed.event;
	private trying: AbortController | undefined;
	private testEndpoints: GitHubEndpoints | undefined;
	private testRoot: string | undefined;
	private testProxy: ProxyConfig | undefined;
	private testIdleMs: number | undefined;
	private testAgentFor: ((url: URL) => http.Agent | undefined) | undefined;

	constructor(private readonly options: AssistantSkillsOptions) {
		// A window that starts: the copies no window uses go.
		this.removeUnused();
	}

	register(): vscode.Disposable[] {
		return [
			vscode.commands.registerCommand(TRY_LATEST_SKILLS_COMMAND, () => this.tryLatest()),
			vscode.commands.registerCommand(USE_BUNDLED_SKILLS_COMMAND, () => this.useBundled()),
		];
	}

	dispose(): void {
		this.trying?.abort();
		this.changed.dispose();
	}

	/** Test seam: see `AssistantSkillsTestOverrides`. */
	async setForTest(next: AssistantSkillsTestOverrides): Promise<void> {
		if (next.endpoints !== undefined) {
			this.testEndpoints = next.endpoints ?? undefined;
		}
		if (next.root !== undefined) {
			this.testRoot = next.root ?? undefined;
		}
		if (next.proxy !== undefined) {
			this.testProxy = next.proxy ?? undefined;
		}
		if (next.agentFor !== undefined) {
			this.testAgentFor = next.agentFor ?? undefined;
		}
		if (next.idleTimeoutMs !== undefined) {
			this.testIdleMs = next.idleTimeoutMs ?? undefined;
		}
		if (next.record === null) {
			await this.options.globalState.update(LATEST_SKILLS_KEY, undefined);
		}
		this.changed.fire();
	}

	/** `<globalStorage>/rpcn-skills`: the only place downloaded copies are kept and used from. */
	root(): string {
		return this.testRoot ?? path.join(this.options.storageDir, SKILLS_DOWNLOAD_FOLDER);
	}

	/** Whether a try is going. */
	get busy(): boolean {
		return this.trying !== undefined;
	}

	/** The record of the downloaded copy in use. */
	record(): LatestSkillsRecord | undefined {
		return parseRecord(this.options.globalState.get<unknown>(LATEST_SKILLS_KEY));
	}

	/** The downloaded copy, when its record names one still on disk and complete (`undefined`: none). */
	latestCopy(): (LatestSkillsRecord & { readonly dir: string }) | undefined {
		const record = this.record();
		const dir = downloadedCopy(this.root(), record);
		return record && dir ? { ...record, dir } : undefined;
	}

	/** The repository setting (unset: the default); `undefined` when it is not `owner/name`. */
	repository(): string | undefined {
		const v = vscode.workspace.getConfiguration('redpandaConnect.assistant').get<unknown>('skillsRepository', DEFAULT_SKILLS_REPOSITORY);
		const repo = typeof v === 'string' ? v.trim() : v;
		return validRepository(repo) ? repo : undefined;
	}

	/** Records that this window's runs use the downloaded copy `sha` (a window's start keeps it while this window lives). */
	recordUse(sha: string): void {
		try {
			recordCopyUse(this.root(), sha, process.pid);
		} catch (err) {
			this.options.log(`Assistant: could not record the skills copy in use: ${this.options.mask(errorText(err))}`);
		}
	}

	/** At a window's start: removes the downloaded copies neither the latest record nor a live window uses. */
	removeUnused(): void {
		try {
			removeUnusedCopies(this.root(), this.record()?.sha);
		} catch (err) {
			this.options.log(`Assistant: could not remove old skills copies: ${this.options.mask(errorText(err))}`);
		}
	}

	/** The bundled copy's commit (`assets/rpcn-skills/PIN`; `undefined`: unreadable). */
	bundledSha(): string | undefined {
		try {
			const sha = fs.readFileSync(path.join(this.options.extensionUri.fsPath, 'assets', 'rpcn-skills', 'PIN'), 'utf8').trim();
			return isSha(sha) ? sha : undefined;
		} catch {
			return undefined;
		}
	}

	/** Refuses (with its text) while a run goes or a try is in progress. */
	private refuseBusy(orTrying = true): boolean {
		if (orTrying && this.trying) {
			this.options.log(`Assistant: ${SKILLS_TRYING_TEXT}`);
			void this.ui.showError(SKILLS_TRYING_TEXT);
			return true;
		}
		if (this.options.running()) {
			this.options.log(`Assistant: ${SKILLS_BUSY_TEXT}`);
			void this.ui.showError(SKILLS_BUSY_TEXT);
			return true;
		}
		return false;
	}

	/** Try the latest skills…: never throws. */
	async tryLatest(): Promise<TrySkillsOutcome> {
		if (this.refuseBusy()) {
			return 'busy';
		}
		const repo = this.repository();
		if (repo === undefined) {
			this.options.log(`Assistant: ${BAD_REPOSITORY_TEXT}`);
			void this.ui.showError(BAD_REPOSITORY_TEXT);
			return 'failed';
		}
		const abort = new AbortController();
		this.trying = abort;
		const root = this.root();
		const proxy = this.testProxy;
		const github = {
			signal: abort.signal,
			agentFor: this.testAgentFor ?? ((url: URL) => registryAgent(url, proxy ?? proxyConfigFor(url, vscode.workspace.getConfiguration('http')))),
			endpoints: this.testEndpoints ?? GITHUB,
			...(this.testIdleMs !== undefined ? { idleTimeoutMs: this.testIdleMs } : {}),
		};
		const inUse = this.options.inUse();
		// The copy in use's commit: the downloaded one's, or the bundled one's (a local copy has none known).
		const usedSha = inUse.kind === 'latest' ? inUse.sha : inUse.kind === 'bundled' ? this.bundledSha() : undefined;
		const fromSha = usedSha ?? this.bundledSha();
		const since = inUse.kind === 'latest' ? 'the copy in use' : 'the bundled copy';
		let staged: StagedSkills | undefined;
		this.options.log(`Assistant: trying the latest skills from ${repo}.`);
		try {
			const found = await this.ui.progress(TRY_LATEST_SKILLS_LABEL.replace('…', ''), async (report) => {
				report('Looking up the newest commit');
				const head = await latestCommit(repo, github);
				if (usedSha === head.sha) {
					return { head, same: true as const };
				}
				report(`Downloading ${head.sha.slice(0, 7)}`);
				const copy = await downloadSkills({ ...github, root, repo, sha: head.sha, date: head.date, binaryVersion: this.options.binaryVersion() });
				staged = copy;
				report('Listing the changes');
				const changes = fromSha ? await commitTitles(repo, fromSha, head.sha, github) : undefined;
				return { head, same: false as const, copy, changes };
			}, () => abort.abort());
			if (found.same) {
				this.options.log(`Assistant: the latest skills (${found.head.sha.slice(0, 7)}) are the copy in use; nothing was downloaded.`);
				void this.ui.showInfo(SAME_SKILLS_TEXT);
				return 'same';
			}
			const { copy, changes } = found;
			const day = shortDate(copy.date, true);
			const pick = await this.ui.confirm(`Use the latest rpcn-skills (${copy.sha.slice(0, 7)}${day ? `, ${day}` : ''})?`, confirmDetail(repo, copy, changes, since));
			if (pick !== USE_THESE_SKILLS) {
				discardStaging(copy);
				staged = undefined;
				this.options.log('Assistant: the latest skills were not used; nothing changed.');
				return 'cancelled';
			}
			// Review: a run may have started while the modal was up.
			if (this.refuseBusy(false)) {
				discardStaging(copy);
				staged = undefined;
				return 'busy';
			}
			installSkills(root, copy);
			staged = undefined;
			const record: LatestSkillsRecord = { sha: copy.sha, date: copy.date, version: copy.version };
			await this.options.globalState.update(LATEST_SKILLS_KEY, record);
			await vscode.workspace.getConfiguration('redpandaConnect.assistant').update('skillsSource', 'latest', vscode.ConfigurationTarget.Global);
			this.changed.fire();
			this.options.log(`Assistant: the assistant uses the latest skills ${copy.sha.slice(0, 7)}${copy.version ? ` (version ${copy.version})` : ''}.`);
			void this.ui.showInfo(`The assistant uses the latest skills (${copy.sha.slice(0, 7)}).`);
			return 'switched';
		} catch (err) {
			if (staged) {
				discardStaging(staged);
			}
			if (err instanceof RuntimeCancelled || abort.signal.aborted) {
				this.options.log('Assistant: trying the latest skills was cancelled; nothing changed.');
				return 'cancelled';
			}
			const why = this.options.mask(err instanceof SkillsDownloadError ? err.message : `The latest skills couldn't be tried: ${errorText(err)}`);
			this.options.log(`Assistant: the latest skills were not used: ${why}`);
			void this.ui.showError(`${why} The skills in use are kept.`);
			return 'failed';
		} finally {
			if (this.trying === abort) {
				this.trying = undefined;
			}
		}
	}

	/** Test seam (and the progress notification's Cancel): stops the try going. */
	cancel(): void {
		this.trying?.abort();
	}

	/** Use the bundled skills: never throws. */
	async useBundled(): Promise<UseBundledOutcome> {
		if (this.refuseBusy()) {
			return 'busy';
		}
		await vscode.workspace.getConfiguration('redpandaConnect.assistant').update('skillsSource', 'bundled', vscode.ConfigurationTarget.Global);
		this.changed.fire();
		this.options.log(`Assistant: ${BUNDLED_SKILLS_TEXT}`);
		void this.ui.showInfo(BUNDLED_SKILLS_TEXT);
		return 'bundled';
	}
}

