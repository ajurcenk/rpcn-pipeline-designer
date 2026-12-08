// The saved samples' storage (ticket 4.9, AD-22): each config's samples file beside it, read and
// written through `vscode.workspace.fs` (the model is `src/core/samples.ts`). The host is the only
// writer: each change reads the file, applies the change and writes it, or deletes it once it has no
// entry left; a file that can't be read is never overwritten. Reads and writes of one config run one
// at a time, in the order they were asked for. While a config has an open panel (`watch`), a watcher
// on its samples file and the saves of VS Code reload it; `onDidChange` fires for the config when the
// file's bytes differ from the last ones the store read or wrote, so its own writes are not outside
// edits. Untitled configs have no samples file. Ticket 4.16: `relink` moves an unlabelled entry to a
// new label, and `onDidWrite` fires after each of the store's own writes (the CodeLens's count).
// Ticket 4.10: `relink` moves an entry between any two links (label or path), and `relinkAll` applies
// a save's moves of all of a config's panels in one write.
// Ticket 4.17: a config's rename re-keys the store's caches (`rekey`), and a single file's rename
// renames its samples file to the new config's (`moveFile`), never over an existing one.
// Bug 24: a rename that overwrote a config (`moveFile`'s `overwrite`) first moves that config's
// samples file to the OS trash, and a config whose content a later rename of its batch overwrote has
// its samples file moved to the trash (`discard`); a failed trash leaves the files and is logged.
// Story 73: the file is `<name>.mapping-samples.json`; a read that finds none moves a panel-format
// `<name>.samples.json` (the old name, now rpcn-test's `samples@1` file's) to it once, in the read's
// queue (a failed move reads the old file and is logged; a `samples@1` file is never moved or read).
// `append` adds a test run's samples to several entries in one write.

import * as path from 'path';
import * as vscode from 'vscode';
import {
	appendSamples, applySampleChange, legacySamplesFileName, parseSamplesFile, relinkAll, relinkSamples, samplesFileName, serializeSamplesFile,
	type RelinkMove, type SampleChange, type SampleRef, type SamplesFile,
} from '../../core/samples';
import { errorText } from '../../shared/errorText';

/** A config's samples file as read: its value (`undefined`: no file), or why it can't be read. */
export type SamplesState =
	| { readonly kind: 'ok'; readonly file: SamplesFile | undefined }
	| { readonly kind: 'unreadable'; readonly reason: string };

/**
 * What an update did: wrote (or deleted) the file, changed nothing, found it unreadable, or failed to
 * write (or delete) it, and why.
 */
export type SamplesUpdate = 'written' | 'unchanged' | 'unreadable' | { readonly failed: string };

/**
 * What a save's relink did (4.10): which moves applied, whether the file was written, and why
 * nothing applied when the file can't be read or written.
 */
export interface RelinkAllOutcome {
	readonly applied: readonly boolean[];
	/** Per move: whether its samples link had an entry to move. */
	readonly hadEntry: readonly boolean[];
	readonly written?: true;
	readonly error?: string;
}

/**
 * What a relink did (4.16, 4.10): wrote the file, found no entry to relink, found the target link already used,
 * failed to write (and why), or found the file unreadable (and why).
 */
export type RelinkOutcome = 'written' | 'unchanged' | 'taken' | { readonly failed: string } | { readonly unreadable: string };

/** What a rename did to the samples file (4.17): moved it, found none to move (or a folder), or found the new one there already. */
export type SamplesMove = 'moved' | 'none' | 'exists' | { readonly failed: string };

/** What a batch's loser's samples file became (bug 24): trashed, none to trash, or not trashed (why). */
export type SamplesDiscard = 'trashed' | 'none' | { readonly failed: string };

/** Deletes a file (bug 24's seam): `vscode.workspace.fs.delete` in production. */
export type DeleteFile = (uri: vscode.Uri, options: { readonly useTrash: boolean }) => Thenable<void>;

/** The samples file of `config`; `undefined` for an untitled config. */
export function samplesUri(config: vscode.Uri): vscode.Uri | undefined {
	if (config.scheme === 'untitled') {
		return undefined;
	}
	return config.with({ path: path.posix.join(path.posix.dirname(config.path), samplesFileName(path.posix.basename(config.path))) });
}

/** Story 73: the file `config`'s samples were kept in before (`<name>.samples.json`); `undefined` for an untitled config. */
export function legacySamplesUri(config: vscode.Uri): vscode.Uri | undefined {
	if (config.scheme === 'untitled') {
		return undefined;
	}
	return config.with({ path: path.posix.join(path.posix.dirname(config.path), legacySamplesFileName(path.posix.basename(config.path))) });
}

/**
 * Story 73: whether `text` is the panel's samples file (a JSON object with a `version` and no
 * `format`, as the rules' `samplesFileKind`), not rpcn-test's `samples@1` one.
 */
export function isPanelSamplesText(text: string): boolean {
	try {
		const v: unknown = JSON.parse(text.replace(/^\uFEFF/, ''));
		return typeof v === 'object' && v !== null && !Array.isArray(v) && 'version' in v && !('format' in v);
	} catch {
		return false;
	}
}

/** Story 73: one entry's samples to append (`append`). */
export interface SamplesAppend {
	readonly ref: SampleRef;
	readonly samples: readonly { readonly name: string; readonly content: string }[];
}

/** Story 73: what `append` did: the names added per append (in order), or why nothing was. */
export type SamplesAppendOutcome =
	| { readonly kind: 'written'; readonly added: readonly (readonly string[])[] }
	| { readonly kind: 'unreadable'; readonly reason: string }
	| { readonly kind: 'failed'; readonly reason: string };

/** The file's text, or `null` when there is no file. Throws on any other failure. */
async function readText(uri: vscode.Uri): Promise<string | null> {
	try {
		return new TextDecoder().decode(await vscode.workspace.fs.readFile(uri));
	} catch (e) {
		if (e instanceof vscode.FileSystemError && e.code === 'FileNotFound') {
			return null;
		}
		throw e;
	}
}

/** Whether `from` → `to` changes only the case of the path (4.17: the same file on a case-insensitive file system). */
export function caseOnlyRename(from: vscode.Uri, to: vscode.Uri): boolean {
	const a = from.toString();
	const b = to.toString();
	return a !== b && a.toLowerCase() === b.toLowerCase();
}

/** Whether `uri` exists (and, with `type`, is of that type). */
async function exists(uri: vscode.Uri, type?: vscode.FileType): Promise<boolean> {
	try {
		const stat = await vscode.workspace.fs.stat(uri);
		return type === undefined || (stat.type & type) !== 0;
	} catch {
		return false;
	}
}

interface Watched {
	count: number;
	readonly watcher: vscode.FileSystemWatcher;
	readonly subscriptions: vscode.Disposable[];
}

export class SampleStore implements vscode.Disposable {
	private readonly changed = new vscode.EventEmitter<vscode.Uri>();
	/** Fires with the config whose samples file changed outside the store. */
	readonly onDidChange = this.changed.event;
	private readonly wrote = new vscode.EventEmitter<vscode.Uri>();
	/** Fires with the config whose samples file the store wrote or deleted (4.16). */
	readonly onDidWrite = this.wrote.event;
	/** Per samples file: the text last read or written (`null`: no file). */
	private readonly seen = new Map<string, string | null>();
	/** Per samples file: the tail of its queue of reads and writes. */
	private readonly queues = new Map<string, Promise<unknown>>();
	/** Samples files whose cache `rekey` copied from the old name (4.17), until `moveFile` settles it. */
	private readonly rekeyed = new Set<string>();
	/** Per config: its watcher and how many panels hold it. */
	private readonly watched = new Map<string, Watched>();
	private readonly saves: vscode.Disposable;
	/** Story 73: old-name files whose move failed and was logged (logged once). */
	private readonly unmoved = new Set<string>();

	constructor(
		private readonly log: (line: string) => void,
		/** Test seam (bug 24): deletes the samples files a rename moves to the trash; `undefined`: `vscode.workspace.fs.delete`. */
		private readonly deleteFile: DeleteFile = (uri, options) => vscode.workspace.fs.delete(uri, options),
	) {
		// A save in VS Code (also seen by the watcher, but not always outside a workspace folder).
		this.saves = vscode.workspace.onDidSaveTextDocument((doc) => {
			for (const key of this.watched.keys()) {
				const config = vscode.Uri.parse(key);
				if (samplesUri(config)?.toString() === doc.uri.toString()) {
					void this.reload(config);
				}
			}
		});
	}

	/** Reads `config`'s samples. Never throws: a failure is an unreadable file. */
	read(config: vscode.Uri): Promise<SamplesState> {
		const uri = samplesUri(config);
		if (!uri) {
			return Promise.resolve({ kind: 'ok', file: undefined });
		}
		return this.queued(uri, () => this.load(config, uri));
	}

	/**
	 * Applies `change` to `ref`'s samples of `config` and writes the file. The change is queued
	 * at once, so updates asked for in turn are applied in turn. Never throws: a failed write is
	 * logged and is `{failed}`.
	 */
	update(config: vscode.Uri, ref: SampleRef, change: SampleChange): Promise<SamplesUpdate> {
		const uri = samplesUri(config);
		if (!uri) {
			return Promise.resolve('unchanged');
		}
		return this.queued(uri, async (): Promise<SamplesUpdate> => {
			const state = await this.load(config, uri);
			if (state.kind === 'unreadable') {
				return 'unreadable';
			}
			const next = applySampleChange(state.file, ref, change);
			return next ? this.write(config, uri, next.file) : 'unchanged';
		});
	}

	/**
	 * Story 73: appends each of `appends` to its entry of `config`'s samples (`appendSamples`), in one
	 * write; existing samples and `selected` are kept. Never throws, as `update`.
	 */
	append(config: vscode.Uri, appends: readonly SamplesAppend[]): Promise<SamplesAppendOutcome> {
		const uri = samplesUri(config);
		if (!uri) {
			return Promise.resolve({ kind: 'written', added: appends.map(() => []) });
		}
		return this.queued(uri, async (): Promise<SamplesAppendOutcome> => {
			const state = await this.load(config, uri);
			if (state.kind === 'unreadable') {
				return { kind: 'unreadable', reason: state.reason };
			}
			let file = state.file;
			const added: (readonly string[])[] = [];
			for (const a of appends) {
				const next = appendSamples(file, a.ref, a.samples);
				file = next.file;
				added.push(next.added);
			}
			if (added.every((names) => names.length === 0)) {
				return { kind: 'written', added };
			}
			const written = await this.write(config, uri, file);
			return written === 'written' ? { kind: 'written', added } : { kind: 'failed', reason: written.failed };
		});
	}

	/**
	 * Relinks the entry of `from` in `config`'s samples to `to` (4.16, 4.10), keeping its samples and
	 * `selected`. `'unchanged'`: `from` has no entry (no file is created); `'taken'`: `to` already has
	 * an entry (nothing is merged). Never throws, as `update`.
	 */
	relink(config: vscode.Uri, from: SampleRef, to: SampleRef): Promise<RelinkOutcome> {
		const uri = samplesUri(config);
		if (!uri) {
			return Promise.resolve('unchanged');
		}
		return this.queued(uri, async (): Promise<RelinkOutcome> => {
			const state = await this.load(config, uri);
			if (state.kind === 'unreadable') {
				return { unreadable: state.reason };
			}
			const next = relinkSamples(state.file, from, to);
			return next === 'none' ? 'unchanged' : next === 'taken' ? 'taken' : this.write(config, uri, next.file);
		});
	}

	/**
	 * A save's relink of `config`'s panels (4.10, `relinkAll`): the moves that apply, and the file
	 * written once when an entry moved. Never throws, as `update`: an unreadable file or a failed
	 * write applies no move and says why.
	 */
	relinkAll(config: vscode.Uri, moves: readonly RelinkMove[], held: readonly SampleRef[]): Promise<RelinkAllOutcome> {
		const uri = samplesUri(config);
		if (!uri) {
			return Promise.resolve({ applied: moves.map(() => false), hadEntry: moves.map(() => false) });
		}
		return this.queued(uri, async (): Promise<RelinkAllOutcome> => {
			const none = moves.map(() => false);
			const state = await this.load(config, uri);
			if (state.kind === 'unreadable') {
				return { applied: none, hadEntry: none, error: state.reason };
			}
			const plan = relinkAll(state.file, moves, held);
			if (!plan.file) {
				return { applied: plan.applied, hadEntry: plan.hadEntry };
			}
			const written = await this.write(config, uri, plan.file);
			return written === 'written'
				? { applied: plan.applied, hadEntry: plan.hadEntry, written: true }
				: { applied: none, hadEntry: plan.hadEntry, error: written.failed };
		});
	}

	/**
	 * `config` was renamed to `renamed` (4.17): the cache of its samples file's text and its queue
	 * follow the new name, so that what the store read or wrote is not seen as an outside edit, and
	 * the new name's reads and writes wait for the old one's. A cache the new name has is kept.
	 */
	rekey(config: vscode.Uri, renamed: vscode.Uri): void {
		const from = samplesUri(config)?.toString();
		const to = samplesUri(renamed)?.toString();
		if (from === undefined || to === undefined || from === to) {
			return;
		}
		if (this.seen.has(from) && !this.seen.has(to)) {
			this.seen.set(to, this.seen.get(from)!);
			this.rekeyed.add(to);
		}
		this.seen.delete(from);
		const tail = this.queues.get(from);
		if (tail) {
			const after = this.queues.get(to);
			this.queues.set(to, after ? Promise.all([tail, after]) : tail);
		}
	}

	/**
	 * A single file's rename (4.17): when `renamed` is a file, `config`'s samples file is renamed to
	 * the new one's in its folder, only when the old one exists and the new one doesn't (no
	 * overwrite): `'exists'` leaves both. With `overwrite` (bug 24: the rename overwrote the config
	 * there), the new one is moved to the OS trash first; when that fails both are left (`'exists'`)
	 * and the reason is logged. A folder's rename (its files' samples moved with it) and a missing
	 * samples file are `'none'`. Queued on the new samples file. Never throws: a failure is logged and
	 * is `{failed}`.
	 */
	moveFile(config: vscode.Uri, renamed: vscode.Uri, overwrite = false): Promise<SamplesMove> {
		const from = samplesUri(config);
		const to = samplesUri(renamed);
		if (!from || !to || from.toString() === to.toString()) {
			return Promise.resolve('none');
		}
		return this.queued(to, async (): Promise<SamplesMove> => {
			const outcome = await this.moveSamplesFile(config, renamed, from, to, overwrite);
			// A cache `rekey` copied to the new name holds the old file's text: it stays only when that
			// file is now there (moved, or a folder's rename moved it), else the next read would see an
			// outside edit.
			if (this.rekeyed.delete(to.toString()) && outcome !== 'moved' && outcome !== 'folder') {
				this.seen.delete(to.toString());
			}
			return outcome === 'folder' ? 'none' : outcome;
		});
	}

	private async moveSamplesFile(
		config: vscode.Uri, renamed: vscode.Uri, from: vscode.Uri, to: vscode.Uri, overwrite: boolean,
	): Promise<SamplesMove | 'folder'> {
		try {
			if (!(await exists(renamed, vscode.FileType.File))) {
				return 'folder';
			}
			// Story 73: an old-name panel file not read yet moves to the new name first, so it follows the
			// rename (and an overwritten config's is trashed) as a migrated one does.
			if (!(await exists(to))) {
				await this.migrate(renamed, to);
			}
			if (!(await exists(from))) {
				await this.migrate(config, from);
			}
			// A case-only rename (`orders.yaml` → `Orders.yaml`): on a case-insensitive file system the
			// new name "exists" as the same file, so the file service decides (it allows that move and
			// refuses a real overwrite with `FileExists`).
			const caseOnly = caseOnlyRename(from, to);
			// The new one first: a samples file moved meanwhile (by another rename) is then no move, not `'exists'`.
			if (!caseOnly && await exists(to)) {
				if (!(await exists(from))) {
					return 'none';
				}
				if (!overwrite || await this.trash(to) !== undefined) {
					return 'exists';
				}
				// The trashed file's text is no cache of the new name's, unless `rekey` copied the old one's.
				if (!this.rekeyed.has(to.toString())) {
					this.seen.delete(to.toString());
				}
			}
			if (!(await exists(from))) {
				return 'none';
			}
			await vscode.workspace.fs.rename(from, to, { overwrite: false });
			const text = this.seen.get(from.toString());
			this.seen.delete(from.toString());
			if (text !== undefined) {
				this.seen.set(to.toString(), text);
			}
			this.wrote.fire(renamed);
			return 'moved';
		} catch (e) {
			if (e instanceof vscode.FileSystemError && e.code === 'FileExists') {
				return 'exists';
			}
			if (!(await exists(from))) {
				// Moved meanwhile: nothing to move any more.
				return 'none';
			}
			const reason = errorText(e);
			this.log(`Samples: ${path.posix.basename(from.path)}: ${reason}`);
			return { failed: reason };
		}
	}

	/**
	 * A config whose content a later rename of its batch overwrote (bug 24, the batch's loser): its
	 * samples file belongs to nothing any more and is moved to the OS trash. `'none'`: there
	 * is none. Queued on it. Never throws: a failed trash leaves it, is logged and is `{failed}`.
	 */
	discard(config: vscode.Uri): Promise<SamplesDiscard> {
		const uri = samplesUri(config);
		if (!uri) {
			return Promise.resolve('none');
		}
		return this.queued(uri, async (): Promise<SamplesDiscard> => {
			// Story 73: an old-name panel file not read yet is moved to the new name, then trashed.
			if (!(await exists(uri))) {
				await this.migrate(config, uri);
			}
			if (!(await exists(uri, vscode.FileType.File))) {
				return 'none';
			}
			const failed = await this.trash(uri);
			if (failed !== undefined) {
				return { failed };
			}
			this.seen.delete(uri.toString());
			return 'trashed';
		});
	}

	/** Moves `uri` to the OS trash (bug 24), never deleting it for good; `undefined`, else why not (logged). */
	private async trash(uri: vscode.Uri): Promise<string | undefined> {
		try {
			await this.deleteFile(uri, { useTrash: true });
			return undefined;
		} catch (e) {
			const reason = errorText(e);
			this.log(`Samples: ${path.posix.basename(uri.path)}: not moved to the trash: ${reason}`);
			return reason;
		}
	}

	/** Writes `file` (`undefined`: deletes the file); `onDidWrite` fires once it is written. */
	private async write(config: vscode.Uri, uri: vscode.Uri, file: SamplesFile | undefined): Promise<'written' | { readonly failed: string }> {
		try {
			if (file) {
				const text = serializeSamplesFile(file);
				await vscode.workspace.fs.writeFile(uri, new TextEncoder().encode(text));
				this.seen.set(uri.toString(), text);
			} else {
				await vscode.workspace.fs.delete(uri, { useTrash: false });
				this.seen.set(uri.toString(), null);
			}
			this.wrote.fire(config);
			return 'written';
		} catch (e) {
			const reason = errorText(e);
			this.log(`Samples: ${path.posix.basename(uri.path)}: ${reason}`);
			// What is on disk now is unknown: the next read says.
			this.seen.delete(uri.toString());
			return { failed: reason };
		}
	}

	/** Watches `config`'s samples file until the returned disposable (one per panel) is disposed. */
	watch(config: vscode.Uri): vscode.Disposable {
		const uri = samplesUri(config);
		if (!uri) {
			return new vscode.Disposable(() => undefined);
		}
		const key = config.toString();
		let entry = this.watched.get(key);
		if (!entry) {
			const dir = uri.with({ path: path.posix.dirname(uri.path) });
			const watcher = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(dir, path.posix.basename(uri.path)));
			const reload = () => void this.reload(config);
			entry = { count: 0, watcher, subscriptions: [watcher.onDidCreate(reload), watcher.onDidChange(reload), watcher.onDidDelete(reload)] };
			this.watched.set(key, entry);
		}
		entry.count++;
		const held = entry;
		let released = false;
		return new vscode.Disposable(() => {
			if (released) {
				return;
			}
			released = true;
			if (--held.count === 0 && this.watched.get(key) === held) {
				this.watched.delete(key);
				this.seen.delete(uri.toString());
				held.watcher.dispose();
				held.subscriptions.forEach((s) => s.dispose());
			}
		});
	}

	/** Reads `config`'s file again: `onDidChange` fires when it changed. */
	private async reload(config: vscode.Uri): Promise<void> {
		await this.read(config);
	}

	/** Reads and parses the file; fires `onDidChange` when its text differs from the last one seen. */
	private async load(config: vscode.Uri, uri: vscode.Uri): Promise<SamplesState> {
		const key = uri.toString();
		let text: string | null;
		try {
			text = await readText(uri);
			if (text === null) {
				text = await this.migrate(config, uri);
			}
		} catch (e) {
			const reason = errorText(e);
			return { kind: 'unreadable', reason };
		}
		const known = this.seen.has(key);
		const before = this.seen.get(key);
		this.seen.set(key, text);
		if (known && before !== text) {
			this.changed.fire(config);
		}
		if (text === null) {
			return { kind: 'ok', file: undefined };
		}
		const parsed = parseSamplesFile(text);
		return parsed.ok ? { kind: 'ok', file: parsed.file } : { kind: 'unreadable', reason: parsed.reason };
	}

	/**
	 * Story 73: `config` has no samples file at `uri`: a panel-format one at the old name is moved
	 * there, and its text is the file's (`null`: none, or a `samples@1` one, which is left as it is).
	 * A failed move leaves it, is logged, and its text is read as the file's.
	 */
	private async migrate(config: vscode.Uri, uri: vscode.Uri): Promise<string | null> {
		const legacy = legacySamplesUri(config);
		if (!legacy) {
			return null;
		}
		let text: string | null;
		try {
			text = await readText(legacy);
		} catch {
			return null;
		}
		if (text === null || !isPanelSamplesText(text)) {
			return null;
		}
		try {
			await vscode.workspace.fs.rename(legacy, uri, { overwrite: false });
			this.log(`Samples: moved ${path.posix.basename(legacy.path)} to ${path.posix.basename(uri.path)}.`);
			this.seen.delete(legacy.toString());
		} catch (e) {
			// Written meanwhile (the new one is used), else the old file is read where it is.
			const now = await readText(uri).catch(() => null);
			if (now !== null) {
				return now;
			}
			if (this.unmoved.has(legacy.toString())) {
				return text;
			}
			this.unmoved.add(legacy.toString());
			this.log(`Samples: ${path.posix.basename(legacy.path)} was not moved to ${path.posix.basename(uri.path)}: ${errorText(e)}; reading it where it is.`);
		}
		return text;
	}

	/** Runs `task` after every earlier task of `uri`. */
	private queued<T>(uri: vscode.Uri, task: () => Promise<T>): Promise<T> {
		const key = uri.toString();
		const run = (this.queues.get(key) ?? Promise.resolve()).then(task, task);
		const tail = run.catch(() => undefined);
		this.queues.set(key, tail);
		void tail.then(() => {
			if (this.queues.get(key) === tail) {
				this.queues.delete(key);
			}
		});
		return run;
	}

	dispose(): void {
		for (const entry of this.watched.values()) {
			entry.watcher.dispose();
			entry.subscriptions.forEach((s) => s.dispose());
		}
		this.watched.clear();
		this.saves.dispose();
		this.changed.dispose();
		this.wrote.dispose();
	}
}
