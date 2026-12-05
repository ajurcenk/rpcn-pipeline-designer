// Story 69: a saved `.blobl`'s back lens, on line 1 beside its Test mapping lens (bloblangLens.ts):
// **Open in <pipeline file> › <processor>** with one processor loading it, **Open in pipeline…** (a
// pick) with several, none with none. Its own provider, so the importer scan (open configs, then up
// to 2000 workspace YAML files) never holds up Test mapping: a `.blobl` whose importers are not known
// yet gets no back lens and the scan starts; when it ends the lens refreshes with the result. The
// result is kept per `.blobl` and dropped (the lens refreshes) when a `*.yaml` / `*.yml` is created,
// changed or deleted, an open YAML is opened, closed or edited (after a pause), or detection changes.

import * as path from 'path';
import * as vscode from 'vscode';
import { OPEN_IMPORTER_COMMAND } from '../bloblangPanel/panels';
import type { BloblImporter } from './bloblImporters';
import type { DetectionRegistry } from './detection';

/** The back lens's title with several importers. */
export const OPEN_IN_PIPELINE_TITLE = 'Open in pipeline…';

/** The back lens's title for the one importer `importer`. */
export function openInPipelineTitle(importer: Pick<BloblImporter, 'uri' | 'title'>): string {
	return `Open in ${path.posix.basename(importer.uri.path)} › ${importer.title}`;
}

/** How long after the last edit of an open YAML the importers are dropped. */
const YAML_EDIT_DELAY_MS = 500;

/** One `.blobl`'s importers: being found, or found. */
interface Entry {
	found?: readonly BloblImporter[];
}

export class BloblBackLensProvider implements vscode.CodeLensProvider, vscode.Disposable {
	private readonly changed = new vscode.EventEmitter<void>();
	readonly onDidChangeCodeLenses = this.changed.event;
	private readonly subscriptions: vscode.Disposable[] = [];
	private readonly entries = new Map<string, Entry>();
	private yamlEditTimer: ReturnType<typeof setTimeout> | undefined;

	constructor(
		/** The processors that load a `.blobl` (`BloblangPanels.importersOf`). */
		private readonly importers: (blobl: vscode.Uri) => Promise<readonly BloblImporter[]>,
		detection?: Partial<Pick<DetectionRegistry, 'onDidChangeDetection'>>,
	) {
		const dropped = () => this.drop();
		const isYaml = (doc: vscode.TextDocument) => doc.languageId === 'yaml' && doc.uri.scheme === 'file';
		const droppedFor = (doc: vscode.TextDocument) => {
			if (isYaml(doc)) {
				dropped();
			}
		};
		const yamls = vscode.workspace.createFileSystemWatcher('**/*.{yaml,yml}');
		const detectionChanged = detection?.onDidChangeDetection?.(dropped);
		this.subscriptions.push(
			...(detectionChanged ? [detectionChanged] : []),
			yamls,
			yamls.onDidCreate(dropped),
			yamls.onDidChange(dropped),
			yamls.onDidDelete(dropped),
			vscode.workspace.onDidOpenTextDocument(droppedFor),
			vscode.workspace.onDidCloseTextDocument(droppedFor),
			vscode.workspace.onDidChangeTextDocument((e) => {
				if (isYaml(e.document) && e.contentChanges.length > 0 && this.entries.size > 0) {
					clearTimeout(this.yamlEditTimer);
					this.yamlEditTimer = setTimeout(dropped, YAML_EDIT_DELAY_MS);
				}
			}),
		);
	}

	provideCodeLenses(doc: vscode.TextDocument): vscode.CodeLens[] {
		if (doc.uri.scheme !== 'file') {
			return [];
		}
		const found = this.importersOf(doc.uri);
		const first = new vscode.Range(0, 0, 0, 0);
		if (found === undefined || found.length === 0) {
			return [];
		}
		return found.length === 1
			? [new vscode.CodeLens(first, { title: openInPipelineTitle(found[0]), command: OPEN_IMPORTER_COMMAND, arguments: [doc.uri, found[0]] })]
			: [new vscode.CodeLens(first, { title: OPEN_IN_PIPELINE_TITLE, command: OPEN_IMPORTER_COMMAND, arguments: [doc.uri] })];
	}

	/** `blobl`'s importers when known; else `undefined`, and the scan starts (the lens refreshes when it ends). */
	private importersOf(blobl: vscode.Uri): readonly BloblImporter[] | undefined {
		const key = blobl.toString();
		const known = this.entries.get(key);
		if (known) {
			return known.found;
		}
		const entry: Entry = {};
		this.entries.set(key, entry);
		const settle = (found: readonly BloblImporter[]) => {
			// A drop meanwhile: this result is stale, and the next lens request scans again.
			if (this.entries.get(key) === entry) {
				entry.found = found;
				this.changed.fire();
			}
		};
		void this.importers(blobl).then(settle, () => settle([]));
		return undefined;
	}

	/** A YAML changed: the known importers go, and the lenses that showed them refresh. */
	private drop(): void {
		clearTimeout(this.yamlEditTimer);
		if (this.entries.size === 0) {
			return;
		}
		this.entries.clear();
		this.changed.fire();
	}

	dispose(): void {
		clearTimeout(this.yamlEditTimer);
		this.entries.clear();
		this.subscriptions.forEach((s) => s.dispose());
		this.changed.dispose();
	}
}
