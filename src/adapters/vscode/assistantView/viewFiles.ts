// Story 81: the RPCN AI Assistant view's file and path helpers (split out of `assistantView.ts`, which re-exports the
// exported ones; no view state; some read or remove files): a turn's file rows, reading files, the pipeline predicates
// (a pipeline's test file, report, samples and note), the skills copy and source, the home-folder mask and a reply
// link's target.

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import type * as vscode from 'vscode';
import { BUILD_BLOCKED_HINT, existingTestsText, type AssistantCommand } from '../../../shared/assistantProtocol';
import { lineDiff } from '../../../shared/lineDiff';
import { testFileOf } from '../../../core/testCases';
import { legacySamplesFileName, parseTestSamples } from '../../../core/samples';
import { noteName } from '../assistantStage';
import { SKILLS_CHECKOUT_FILES } from '../../assistant/skillsDownload';
import { SNAPSHOT_MAX_BYTES } from '../../assistant/host';
import { isInside, relativePosix } from '../../assistant/rules';
import type { LinkTarget, SkillsChoice, SkillsSource, TurnFile, TurnSnapshot } from './viewTypes';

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

export function readText(file: string): string | null {
	try {
		return fs.readFileSync(file, 'utf8');
	} catch {
		return null;
	}
}

/** Story 13: a file's bytes (`null`: unreadable). */
export function readBytes(file: string): Buffer | null {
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
export function isTestCommand(command: AssistantCommand): boolean {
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

/** Story 9: the pipeline beside a note (`<name>.yaml`, else `<name>.yml`), when one exists. */
export function pipelineOfNote(note: string): string | undefined {
	const base = path.join(path.dirname(note), noteName(note));
	return [`${base}.yaml`, `${base}.yml`].find((f) => fs.existsSync(f));
}

/** The files a `skillsPath` folder must hold to count as an `rpcn-skills` checkout (review 7; story 10: `skillsDownload.ts`'s). */
export { SKILLS_CHECKOUT_FILES };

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

/** Story 6: `/build`'s hint for a note: the blocking hint while it has a blocking decision or is not `ready`; story 8.7: else none (it runs). */
export function buildHintOf(status: string | null, blocking: boolean): string | null {
	return status !== 'ready' || blocking ? BUILD_BLOCKED_HINT : null;
}
