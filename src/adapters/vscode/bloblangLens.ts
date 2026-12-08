// "▷ Test mapping" CodeLens (ticket 4.2): one lens on the key line of every `mapping` / `mutation`
// processor of a detected config (AD-18), from the shared parse (`parseCache`). It runs Test mapping
// on that processor; untitled files get none (they never run). Lenses refresh when detection changes.
// Ticket 16: a `generate` input's mapping gets one too, on its `mapping:` key line, always plain
// `▷ Test mapping` (its panel has no samples, so no count, and no samples file is read for it).
// Ticket 4.16 (AD-22): each lens shows its processor's sample count, `▷ Test mapping · N samples`
// (`· 1 sample`; none, or a samples file that is missing or can't be read: no count), read through
// the panels' `SampleStore` with the panel's linking rule (the label, else the unlabelled path
// entry). Lenses also refresh after the store writes a samples file, on any create, change or delete
// of a `*.mapping-samples.json` (story 73's name; one workspace watcher, plus a folder watcher for a
// config outside every workspace folder while it is open), and on a VS Code save of one.
// Story 68: a `.blobl` file (language `bloblang`, saved: untitled gets none) has one plain lens on its
// first line; it runs Test mapping on the file (the panel of the processor that loads it).
// Story 69: after each Test mapping lens of a processor whose mapping is only `from "<path>"` of an
// existing file, an **Open <file>** lens opens that file in the YAML's editor group; the lenses refresh
// when a `*.blobl` is created or deleted (an Open lens comes or goes). The `.blobl`'s back lens is
// `BloblBackLensProvider`'s (bloblBackLens.ts), so its workspace scan never holds this one up.

import * as path from 'path';
import * as vscode from 'vscode';
import { bloblangProcessors } from '../../core/bloblangProcessors';
import { sampleCount, SAMPLES_FILE_SUFFIX, type SamplesFile } from '../../core/samples';
import { TEST_MAPPING_COMMAND } from '../bloblangPanel/panels';
import type { SampleStore } from '../bloblangPanel/sampleStore';
import { BLOBLANG_LANGUAGE_ID } from './bloblang';
import { bloblTargetOf, OPEN_BLOBL_COMMAND, openBloblTitle } from './bloblLinks';
import type { DetectionRegistry } from './detection';
import { parsedDocument } from './parseCache';

export const TEST_MAPPING_LENS_TITLE = '▷ Test mapping';

/** The lens's title for a processor with `count` samples (4.16). */
export function testMappingLensTitle(count: number): string {
	return count <= 0 ? TEST_MAPPING_LENS_TITLE : `${TEST_MAPPING_LENS_TITLE} · ${count} ${count === 1 ? 'sample' : 'samples'}`;
}

const SAMPLES_GLOB = `**/*${SAMPLES_FILE_SUFFIX}`;

export class BloblangLensProvider implements vscode.CodeLensProvider, vscode.Disposable {
	private readonly changed = new vscode.EventEmitter<void>();
	readonly onDidChangeCodeLenses = this.changed.event;
	private readonly subscriptions: vscode.Disposable[] = [];
	/** Per folder outside every workspace folder that holds a lensed config: its `*.mapping-samples.json` watcher. */
	private readonly folders = new Map<string, vscode.Disposable>();

	constructor(
		private readonly detection: Pick<DetectionRegistry, 'isDetected'> & Partial<Pick<DetectionRegistry, 'onDidChangeDetection'>>,
		/** The panels' samples files (4.16); `undefined`: no counts. */
		private readonly samples?: Pick<SampleStore, 'read' | 'onDidWrite' | 'onDidChange'>,
	) {
		const refresh = () => this.changed.fire();
		const detectionChanged = detection.onDidChangeDetection?.(refresh);
		if (detectionChanged) {
			this.subscriptions.push(detectionChanged);
		}
		// Story 69: an Open lens comes or goes with its file.
		const blobls = vscode.workspace.createFileSystemWatcher('**/*.blobl', false, true, false);
		this.subscriptions.push(blobls, blobls.onDidCreate(refresh), blobls.onDidDelete(refresh));
		if (samples) {
			const watcher = vscode.workspace.createFileSystemWatcher(SAMPLES_GLOB);
			this.subscriptions.push(
				samples.onDidWrite(refresh),
				samples.onDidChange(refresh),
				watcher,
				watcher.onDidCreate(refresh),
				watcher.onDidChange(refresh),
				watcher.onDidDelete(refresh),
				vscode.workspace.onDidSaveTextDocument((doc) => {
					if (doc.uri.path.endsWith(SAMPLES_FILE_SUFFIX)) {
						refresh();
					}
				}),
				vscode.workspace.onDidCloseTextDocument(() => this.pruneFolders()),
			);
		}
	}

	async provideCodeLenses(doc: vscode.TextDocument): Promise<vscode.CodeLens[]> {
		if (doc.languageId === BLOBLANG_LANGUAGE_ID) {
			// Story 68: which processor loads it is found when the lens is clicked.
			return doc.uri.scheme === 'file'
				? [new vscode.CodeLens(new vscode.Range(0, 0, 0, 0), { title: TEST_MAPPING_LENS_TITLE, command: TEST_MAPPING_COMMAND, arguments: [doc.uri] })]
				: [];
		}
		if (doc.uri.scheme === 'untitled' || doc.uri.scheme === 'redpanda-cloud' || !this.detection.isDetected(doc.uri)) {
			return [];
		}
		const processors = bloblangProcessors(parsedDocument(doc).parsed);
		const file = processors.some((p) => p.kind !== 'generate') ? await this.samplesOf(doc.uri) : undefined;
		return processors.flatMap((p) => {
			const start = doc.positionAt(p.keyRange[0]);
			const range = new vscode.Range(start, start);
			// A generate mapping has no samples (ticket 16): no count.
			const count = p.kind === 'generate' ? 0 : sampleCount(file, p.label !== undefined ? { label: p.label, path: p.path } : { path: p.path });
			const test = new vscode.CodeLens(range, {
				title: testMappingLensTitle(count),
				command: TEST_MAPPING_COMMAND,
				arguments: [doc.uri, p.path],
			});
			// Story 69: the file its `from "<path>"` loads, when it exists.
			const target = bloblTargetOf(doc.uri, p);
			return target
				? [test, new vscode.CodeLens(range, { title: openBloblTitle(target.name), command: OPEN_BLOBL_COMMAND, arguments: [target.uri, doc.uri] })]
				: [test];
		});
	}

	/** `config`'s samples file; `undefined` with none, or when it can't be read. Never throws. */
	private async samplesOf(config: vscode.Uri): Promise<SamplesFile | undefined> {
		if (!this.samples) {
			return undefined;
		}
		this.watchFolder(config);
		try {
			const state = await this.samples.read(config);
			return state.kind === 'ok' ? state.file : undefined;
		} catch {
			return undefined;
		}
	}

	/** A config outside every workspace folder: a watcher on its folder's samples files (the glob misses it). */
	private watchFolder(config: vscode.Uri): void {
		if (config.scheme !== 'file' || vscode.workspace.getWorkspaceFolder(config)) {
			return;
		}
		const dir = config.with({ path: path.posix.dirname(config.path) });
		const key = dir.toString();
		if (this.folders.has(key)) {
			return;
		}
		const watcher = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(dir, `*${SAMPLES_FILE_SUFFIX}`));
		const refresh = () => this.changed.fire();
		const subscriptions = [watcher.onDidCreate(refresh), watcher.onDidChange(refresh), watcher.onDidDelete(refresh)];
		this.folders.set(key, new vscode.Disposable(() => {
			watcher.dispose();
			subscriptions.forEach((s) => s.dispose());
		}));
	}

	/** Drops the folder watchers with no open document left in their folder. */
	private pruneFolders(): void {
		const open = new Set(vscode.workspace.textDocuments.map((d) => d.uri.with({ path: path.posix.dirname(d.uri.path) }).toString()));
		for (const [key, watcher] of this.folders) {
			if (!open.has(key)) {
				watcher.dispose();
				this.folders.delete(key);
			}
		}
	}

	dispose(): void {
		this.subscriptions.forEach((s) => s.dispose());
		this.folders.forEach((w) => w.dispose());
		this.folders.clear();
		this.changed.dispose();
	}
}
