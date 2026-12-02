// Story 10: the latest `rpcn-skills` from GitHub, with no `vscode` import (`src/adapters/vscode/assistantSkills.ts`
// is its VS Code side). It never runs anything from the download, and never downloads on its own:
//   - the resolve: the newest commit of the repository's default branch (`GET /repos/<repo>/commits/HEAD`);
//   - the changes since the copy in use (`GET /repos/<repo>/compare/<from>...<sha>`: the commit titles);
//   - the download of that commit's tarball (codeload), through `runtime.ts`'s proxy-aware `download`, and its
//     unpacking with `extractTarball` (links, absolute paths and `..` refused), keeping only `skills/` and
//     `.claude-plugin/`, into a staging folder `<root>/.tmp-*`;
//   - the checks: `SKILLS_CHECKOUT_FILES`, `rpcn_check.py` in each skill, and the copy's minimum binary
//     (`MIN_VERSION_STR` in its `rpcn_check.py`) against the resolved binary;
//   - the swap into `<root>/<sha>/` (rename, as the runtime's install does). Older copies stay: another window's
//     run may use one. Each window records the copy its runs use (`<root>/<sha>.<pid>`, as story 6's session
//     records); a window that starts removes the copies neither the latest record nor a live window names.
// No GitHub credentials are ever sent.

import * as crypto from 'crypto';
import * as fs from 'fs';
import type * as http from 'http';
import * as path from 'path';
import { compareVersions, parseVersion } from '../../core/version';
import { processAlive } from './env';
import { RPCN_SKILLS } from './host';
import { download, extractTarball, fetchJson, RuntimeCancelled, sweepStale, UnsafeArchive, type JsonAnswer } from './runtime';

/** The folder in the extension's global storage the downloaded copies live in. */
export const SKILLS_DOWNLOAD_FOLDER = 'rpcn-skills';
/** The skills repository, `owner/name`, unless `redpandaConnect.assistant.skillsRepository` says otherwise. */
export const DEFAULT_SKILLS_REPOSITORY = 'ajurcenk/rpcn-skills';
/** Every request names the extension (GitHub's API asks for a User-Agent). */
export const GITHUB_HEADERS: Readonly<Record<string, string>> = { accept: 'application/vnd.github+json', 'user-agent': 'rpcn-pipeline-designer' };
/** GitHub's API and its tarball host (a test's fake replaces both). */
export interface GitHubEndpoints {
	readonly api: string;
	readonly codeload: string;
}
export const GITHUB: GitHubEndpoints = { api: 'https://api.github.com', codeload: 'https://codeload.github.com' };
/** The most commit titles the confirm lists. */
export const MAX_CHANGES = 20;

/** The files a folder must hold to count as an `rpcn-skills` checkout (story 8.2, review 7). */
export const SKILLS_CHECKOUT_FILES: readonly string[] = [
	path.join('.claude-plugin', 'plugin.json'),
	...RPCN_SKILLS.map((skill) => path.join('skills', skill, 'SKILL.md')),
];
/** Story 10: and a downloaded copy each skill's checks. */
export const SKILLS_SCRIPT_FILES: readonly string[] = RPCN_SKILLS.map((skill) => path.join('skills', skill, 'scripts', 'rpcn_check.py'));
/** What a download keeps: `skills/` and `.claude-plugin/`. */
const KEPT = ['skills', '.claude-plugin'];

/** Why a try failed; the current copy is kept in every case. */
export type SkillsDownloadProblem = 'network' | 'http' | 'rateLimit' | 'badArchive' | 'notCopy' | 'oldBinary' | 'same';

export class SkillsDownloadError extends Error {
	constructor(readonly problem: SkillsDownloadProblem, message: string) {
		super(message);
		this.name = 'SkillsDownloadError';
	}
}

export const SAME_SKILLS_TEXT = 'You already use the latest skills.';
export function notCopyText(missing: string): string {
	return `The download is not a skills copy: it has no ${missing.split(path.sep).join('/')}.`;
}
export function oldBinaryText(needs: string, yours: string): string {
	return `These skills need Redpanda Connect ≥ ${needs}; yours is ${yours}.`;
}

/** Whether `repo` is `owner/name` (GitHub's characters only). */
export function validRepository(repo: unknown): repo is string {
	return typeof repo === 'string' && /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})\/[A-Za-z0-9._-]{1,100}$/.test(repo) && !repo.endsWith('/.') && !repo.endsWith('/..');
}

const SHA = /^[0-9a-f]{40}$/;
export const isSha = (v: unknown): v is string => typeof v === 'string' && SHA.test(v);

/** The record of the downloaded copy in use (`<root>/latest.json`). */
export interface LatestSkillsRecord {
	readonly sha: string;
	/** The commit's date (ISO 8601). */
	readonly date: string;
	/** `plugin.json`'s version (`''`: none). */
	readonly version: string;
}

/** A record from its parsed JSON, or `undefined` when malformed. */
export function parseRecord(v: unknown): LatestSkillsRecord | undefined {
	if (typeof v !== 'object' || v === null) {
		return undefined;
	}
	const r = v as Record<string, unknown>;
	return isSha(r.sha) && typeof r.date === 'string' && typeof r.version === 'string' ? { sha: r.sha, date: r.date, version: r.version } : undefined;
}

/**
 * The file in `root` that records the downloaded copy in use. A file, not `globalState`: VS Code's memento can
 * hand back a value older than one just written (an echo of an earlier write that lands late), and the folder
 * is shared by every window as the record must be.
 */
export const LATEST_RECORD_FILE = 'latest.json';

/** The record in `root` (`undefined`: none, or unreadable). */
export function readRecord(root: string): LatestSkillsRecord | undefined {
	try {
		return parseRecord(JSON.parse(fs.readFileSync(path.join(root, LATEST_RECORD_FILE), 'utf8')));
	} catch {
		return undefined;
	}
}

/** Writes the record into `root` (written beside it, then renamed into place); `undefined` removes it. */
export function writeRecord(root: string, record: LatestSkillsRecord | undefined): void {
	const file = path.join(root, LATEST_RECORD_FILE);
	if (record === undefined) {
		fs.rmSync(file, { force: true });
		return;
	}
	fs.mkdirSync(root, { recursive: true });
	const tmp = path.join(root, `.tmp-latest-${crypto.randomBytes(6).toString('hex')}`);
	fs.writeFileSync(tmp, `${JSON.stringify({ sha: record.sha, date: record.date, version: record.version })}\n`);
	fs.renameSync(tmp, file);
}

/** The first file of `files` that `dir` lacks (`undefined`: it holds them all). */
export function missingFile(dir: string, files: readonly string[] = [...SKILLS_CHECKOUT_FILES, ...SKILLS_SCRIPT_FILES]): string | undefined {
	return files.find((f) => {
		try {
			return !fs.statSync(path.join(dir, f)).isFile();
		} catch {
			return true;
		}
	});
}

/** The downloaded copy a record names, when it is still on disk and complete (`undefined`: none). */
export function downloadedCopy(root: string, record: LatestSkillsRecord | undefined): string | undefined {
	if (!record) {
		return undefined;
	}
	const dir = path.join(root, record.sha);
	return missingFile(dir) === undefined ? dir : undefined;
}

/** `MIN_VERSION_STR = "4.100.0"` in an `rpcn_check.py` (`undefined`: none). */
export function minVersionOf(script: string): string | undefined {
	const m = /^MIN_VERSION_STR\s*(?::\s*str\s*)?=\s*["']([^"'\s]+)["']/m.exec(script);
	return m && parseVersion(m[1]) ? m[1] : undefined;
}

/** The highest minimum binary of a copy's `rpcn_check.py` scripts (`undefined`: none says). */
export function copyMinVersion(dir: string): string | undefined {
	let best: string | undefined;
	for (const f of SKILLS_SCRIPT_FILES) {
		let text = '';
		try {
			text = fs.readFileSync(path.join(dir, f), 'utf8');
		} catch {
			continue;
		}
		const v = minVersionOf(text);
		if (v && (!best || compareVersions(parseVersion(v)!, parseVersion(best)!) > 0)) {
			best = v;
		}
	}
	return best;
}

/** Whether `binary` is older than `needs` (an unparsable one is not judged). */
export function binaryTooOld(needs: string | undefined, binary: string | undefined): boolean {
	const a = needs ? parseVersion(needs) : undefined;
	const b = binary ? parseVersion(binary) : undefined;
	return a !== undefined && b !== undefined && compareVersions(b, a) < 0;
}

/** A copy's `plugin.json` version (`''`: none). */
export function pluginVersion(dir: string): string {
	try {
		const v = (JSON.parse(fs.readFileSync(path.join(dir, '.claude-plugin', 'plugin.json'), 'utf8')) as { version?: unknown }).version;
		return typeof v === 'string' ? v.slice(0, 40) : '';
	} catch {
		return '';
	}
}

/** Whether a tarball entry (relative to the copy, `/`-separated) is kept. */
export function keptEntry(rel: string): boolean {
	const first = rel.split('/')[0];
	return KEPT.includes(first);
}

export interface GitHubOptions {
	readonly signal: AbortSignal;
	readonly agentFor: (url: URL) => http.Agent | undefined;
	readonly endpoints?: GitHubEndpoints;
	readonly idleTimeoutMs?: number;
}

/** The error of a GitHub API answer that is not 200: a rate limit, a missing repository, or the status. */
export function githubStatusError(answer: JsonAnswer, repo: string): SkillsDownloadError {
	const message = typeof (answer.body as { message?: unknown } | undefined)?.message === 'string' ? (answer.body as { message: string }).message : '';
	const remaining = answer.headers['x-ratelimit-remaining'];
	if ((answer.status === 403 || answer.status === 429) && (remaining === '0' || /rate limit/i.test(message))) {
		const reset = Number(answer.headers['x-ratelimit-reset']);
		const at = Number.isFinite(reset) && reset > 0 ? ` after ${new Date(reset * 1000).toISOString().slice(11, 16)} UTC` : ' later';
		return new SkillsDownloadError('rateLimit', `GitHub's rate limit was reached; try again${at}.`);
	}
	if (answer.status === 404) {
		return new SkillsDownloadError('http', `GitHub has no repository ${repo} (404).`);
	}
	return new SkillsDownloadError('http', `GitHub answered ${answer.status}.`);
}

function networkError(err: unknown): Error {
	if (err instanceof RuntimeCancelled || err instanceof SkillsDownloadError) {
		return err;
	}
	return new SkillsDownloadError('network', `Couldn't reach GitHub: ${err instanceof Error ? err.message : String(err)}.`);
}

async function getJson(url: string, repo: string, options: GitHubOptions): Promise<unknown> {
	let answer: JsonAnswer;
	try {
		answer = await fetchJson(url, { ...options, headers: GITHUB_HEADERS, server: 'GitHub' });
	} catch (err) {
		throw networkError(err);
	}
	if (answer.status !== 200) {
		throw githubStatusError(answer, repo);
	}
	return answer.body;
}

/** The newest commit of the repository's default branch: its sha and date. */
export async function latestCommit(repo: string, options: GitHubOptions): Promise<{ readonly sha: string; readonly date: string }> {
	const api = (options.endpoints ?? GITHUB).api.replace(/\/+$/, '');
	const body = await getJson(`${api}/repos/${repo}/commits/HEAD`, repo, options) as { sha?: unknown; commit?: { committer?: { date?: unknown }; author?: { date?: unknown } } } | undefined;
	if (!isSha(body?.sha)) {
		throw new SkillsDownloadError('http', 'GitHub\'s answer named no commit.');
	}
	const date = body?.commit?.committer?.date ?? body?.commit?.author?.date;
	return { sha: body.sha, date: typeof date === 'string' && !Number.isNaN(Date.parse(date)) ? date : '' };
}

/** The changes between two commits: the newest titles first (at most `MAX_CHANGES`), and how many in all. */
export interface SkillsChanges {
	readonly titles: readonly string[];
	readonly total: number;
}

/** The commit titles between `from` and `to` (`undefined`: GitHub could not compare them). Never throws but a cancel. */
export async function commitTitles(repo: string, from: string, to: string, options: GitHubOptions): Promise<SkillsChanges | undefined> {
	const api = (options.endpoints ?? GITHUB).api.replace(/\/+$/, '');
	let body: unknown;
	try {
		body = await getJson(`${api}/repos/${repo}/compare/${from}...${to}`, repo, options);
	} catch (err) {
		if (err instanceof RuntimeCancelled) {
			throw err;
		}
		return undefined;
	}
	const b = body as { commits?: unknown; total_commits?: unknown } | undefined;
	if (!b || !Array.isArray(b.commits)) {
		return undefined;
	}
	const titles = b.commits
		.map((c: { commit?: { message?: unknown } }) => (typeof c?.commit?.message === 'string' ? c.commit.message.split(/\r?\n/)[0].trim().slice(0, 200) : ''))
		.filter((t) => t !== '')
		.reverse();
	const total = typeof b.total_commits === 'number' && b.total_commits >= titles.length ? b.total_commits : titles.length;
	return { titles: titles.slice(0, MAX_CHANGES), total };
}

/** A downloaded, checked copy waiting for the user's confirm, in its staging folder. */
export interface StagedSkills {
	readonly sha: string;
	readonly date: string;
	/** `plugin.json`'s version (`''`: none). */
	readonly version: string;
	/** The copy's minimum binary (`undefined`: none said). */
	readonly minVersion: string | undefined;
	/** `<root>/.tmp-*`: removed by `installSkills` or `discardStaging`. */
	readonly staging: string;
	/** `<staging>/copy`: the copy itself. */
	readonly dir: string;
}

export interface DownloadSkillsOptions extends GitHubOptions {
	readonly root: string;
	readonly repo: string;
	readonly sha: string;
	readonly date: string;
	/** The resolved binary's version (`undefined`: none to compare with). */
	readonly binaryVersion: string | undefined;
}

/**
 * Downloads the commit's tarball into a staging folder in `root`, unpacks `skills/` and `.claude-plugin/`
 * only, and checks the copy. A failure removes the staging folder and throws a `SkillsDownloadError` (or
 * `RuntimeCancelled`).
 */
export async function downloadSkills(options: DownloadSkillsOptions): Promise<StagedSkills> {
	const { root, repo, sha, signal } = options;
	fs.mkdirSync(root, { recursive: true });
	sweepStale(root);
	const staging = fs.mkdtempSync(path.join(root, '.tmp-'));
	try {
		const tarball = path.join(staging, 'download.tgz');
		const codeload = (options.endpoints ?? GITHUB).codeload.replace(/\/+$/, '');
		try {
			await download(`${codeload}/${repo}/tar.gz/${sha}`, tarball, { ...options, headers: GITHUB_HEADERS, server: 'GitHub' });
		} catch (err) {
			const http = err instanceof Error ? /^GitHub answered (\d+)/.exec(err.message) : null;
			throw http ? new SkillsDownloadError('http', `GitHub answered ${http[1]} for the skills' archive.`) : networkError(err);
		}
		const dir = path.join(staging, 'copy');
		try {
			await extractTarball(tarball, dir, signal, keptEntry);
		} catch (err) {
			if (signal.aborted || err instanceof RuntimeCancelled) {
				throw new RuntimeCancelled();
			}
			const why = err instanceof Error ? err.message : String(err);
			throw new SkillsDownloadError('badArchive', err instanceof UnsafeArchive ? `The download was refused: ${why}.` : `The download is not a valid archive: ${why}.`);
		}
		fs.rmSync(tarball, { force: true });
		const missing = missingFile(dir);
		if (missing !== undefined) {
			throw new SkillsDownloadError('notCopy', notCopyText(missing));
		}
		const minVersion = copyMinVersion(dir);
		if (binaryTooOld(minVersion, options.binaryVersion)) {
			throw new SkillsDownloadError('oldBinary', oldBinaryText(minVersion!, options.binaryVersion!));
		}
		if (signal.aborted) {
			throw new RuntimeCancelled();
		}
		return { sha, date: options.date, version: pluginVersion(dir), minVersion, staging, dir };
	} catch (err) {
		fs.rmSync(staging, { recursive: true, force: true });
		throw signal.aborted ? new RuntimeCancelled() : err;
	}
}

/** Removes a staged copy (Cancel). */
export function discardStaging(staged: StagedSkills): void {
	fs.rmSync(staged.staging, { recursive: true, force: true });
}

/** The downloaded copies in `root` (their sha folders). */
export function downloadedShas(root: string): string[] {
	try {
		return fs.readdirSync(root).filter(isSha);
	} catch {
		return [];
	}
}

/**
 * Swaps a staged copy into `<root>/<sha>/` (a copy already there is replaced only once the new one is in
 * place) and removes the staging folder. Other downloaded copies stay (`removeUnusedCopies`). Resolves with
 * the copy's folder.
 */
export function installSkills(root: string, staged: StagedSkills): string {
	const final = path.join(root, staged.sha);
	let backup: string | undefined;
	try {
		if (fs.existsSync(final)) {
			backup = path.join(root, `.old-${crypto.randomBytes(6).toString('hex')}`);
			fs.renameSync(final, backup);
		}
		try {
			fs.renameSync(staged.dir, final);
		} catch (err) {
			if (backup) {
				fs.renameSync(backup, final);
				backup = undefined;
			}
			throw err;
		}
	} finally {
		fs.rmSync(staged.staging, { recursive: true, force: true });
	}
	if (backup) {
		fs.rmSync(backup, { recursive: true, force: true });
	}
	return final;
}

const USE_RECORD = /^([0-9a-f]{40})\.(\d+)$/;

/** The copy-use records in `root`: each `<sha>.<pid>` file, as its sha and process id. */
export function copyUses(root: string): { readonly sha: string; readonly pid: number; readonly file: string }[] {
	let names: string[] = [];
	try {
		names = fs.readdirSync(root);
	} catch {
		return [];
	}
	return names.flatMap((n) => {
		const m = USE_RECORD.exec(n);
		return m ? [{ sha: m[1], pid: Number(m[2]), file: path.join(root, n) }] : [];
	});
}

/** Records that the window of `pid` runs with the copy `sha` (its records of other copies removed). */
export function recordCopyUse(root: string, sha: string, pid: number): void {
	if (!isSha(sha) || !Number.isInteger(pid) || pid <= 0) {
		return;
	}
	for (const use of copyUses(root).filter((u) => u.pid === pid && u.sha !== sha)) {
		fs.rmSync(use.file, { force: true });
	}
	fs.mkdirSync(root, { recursive: true });
	fs.writeFileSync(path.join(root, `${sha}.${pid}`), '');
}

/**
 * At a window's start: removes the records of windows that have gone, then every downloaded copy that is
 * neither `latest` nor recorded by a live window. Resolves with the shas removed.
 */
export function removeUnusedCopies(root: string, latest: string | undefined, alive: (pid: number) => boolean = processAlive): string[] {
	const live = new Set<string>();
	for (const use of copyUses(root)) {
		if (alive(use.pid)) {
			live.add(use.sha);
		} else {
			fs.rmSync(use.file, { force: true });
		}
	}
	const removed: string[] = [];
	for (const sha of downloadedShas(root)) {
		if (sha !== latest && !live.has(sha)) {
			fs.rmSync(path.join(root, sha), { recursive: true, force: true });
			removed.push(sha);
		}
	}
	return removed;
}
