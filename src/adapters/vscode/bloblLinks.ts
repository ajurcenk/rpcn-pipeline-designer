// Story 69: from a pipeline processor whose mapping is only `from "<path>"` to the `.blobl` it loads.
// The path resolves from the pipeline's working directory (bug 67's `workingDirectoryFor`); a path
// that names no file on disk gives nothing. `bloblTargetOf` is the one rule the YAML side's link and
// definition (here), the Open lens (`bloblangLens.ts`) and the graph node's action (`graphPanel.ts`)
// use. Only navigation: nothing is written.

import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { fromTargetOf } from '../../core/bloblImporters';
import { errorText } from '../../shared/errorText';
import { bloblangProcessors, type BloblangProcessor } from '../../core/bloblangProcessors';
import type { DetectionRegistry } from './detection';
import { parsedDocument } from './parseCache';
import { workingDirectoryFor, type FolderLookup } from './workingDirectory';

/** The command the Open lens runs: `[blobl, pipeline]`, the `.blobl` in the pipeline's editor group. */
export const OPEN_BLOBL_COMMAND = 'redpandaConnect.openBloblFile';

/** The Open lens's title for the file `name`. */
export function openBloblTitle(name: string): string {
	return `Open ${name}`;
}

/** The existing file a processor loads. */
export interface BloblTarget {
	readonly uri: vscode.Uri;
	/** Its file name. */
	readonly name: string;
	/** UTF-16 document offsets of the path between its quotes, when the position map places it. */
	readonly range?: readonly [number, number];
}

/** Whether `fsPath` is a file on disk. Never throws. */
export function isFile(fsPath: string): boolean {
	try {
		return fs.statSync(fsPath).isFile();
	} catch {
		return false;
	}
}

/**
 * The file `processor` (of the pipeline `uri`) loads, when its mapping is only `from "<path>"` and
 * that path, from the pipeline's working directory, is a file on disk; else `undefined`.
 */
export function bloblTargetOf(
	uri: vscode.Uri,
	processor: Pick<BloblangProcessor, 'source' | 'positions'>,
	folderOf?: FolderLookup,
	exists: (fsPath: string) => boolean = isFile,
): BloblTarget | undefined {
	if (uri.scheme !== 'file') {
		return undefined;
	}
	const target = fromTargetOf(processor, workingDirectoryFor(uri, folderOf));
	if (!target || !exists(target.file)) {
		return undefined;
	}
	return { uri: vscode.Uri.file(target.file), name: path.basename(target.file), ...(target.range ? { range: target.range } : {}) };
}

/**
 * Shows `blobl` in the editor group of `pipeline`'s visible editor (the YAML's), else the active
 * group, and focuses it. Never throws: a failure is logged.
 */
export async function openBlobl(blobl: unknown, pipeline?: unknown, log?: (line: string) => void): Promise<void> {
	if (!(blobl instanceof vscode.Uri)) {
		return;
	}
	try {
		const key = pipeline instanceof vscode.Uri ? pipeline.toString() : undefined;
		const column = key === undefined ? undefined : vscode.window.visibleTextEditors.find((e) => e.document.uri.toString() === key)?.viewColumn;
		// Not a preview: it would replace a preview tab of the YAML, and its panels would close with it (TAB_CLOSE).
		await vscode.window.showTextDocument(blobl, { preserveFocus: false, preview: false, ...(column !== undefined ? { viewColumn: column } : {}) });
	} catch (e) {
		log?.(`Open ${path.posix.basename(blobl.path)}: ${errorText(e)}`);
	}
}

/**
 * The `from "<path>"` path of a detected pipeline as a document link (Ctrl+click) and a definition
 * (F12), to the file it loads; a path that names no file is neither.
 */
export class BloblLinkProvider implements vscode.DocumentLinkProvider, vscode.DefinitionProvider {
	constructor(private readonly detection: Pick<DetectionRegistry, 'isDetected'>) {}

	/** The pipeline's processors that load an existing file, with the path's range. */
	private targets(doc: vscode.TextDocument): { readonly target: BloblTarget; readonly range: vscode.Range }[] {
		if (doc.uri.scheme !== 'file' || !this.detection.isDetected(doc.uri)) {
			return [];
		}
		const out: { readonly target: BloblTarget; readonly range: vscode.Range }[] = [];
		for (const p of bloblangProcessors(parsedDocument(doc).parsed)) {
			const target = bloblTargetOf(doc.uri, p);
			if (target?.range) {
				out.push({ target, range: new vscode.Range(doc.positionAt(target.range[0]), doc.positionAt(target.range[1])) });
			}
		}
		return out;
	}

	provideDocumentLinks(doc: vscode.TextDocument): vscode.DocumentLink[] {
		return this.targets(doc).map(({ target, range }) => {
			const link = new vscode.DocumentLink(range, target.uri);
			link.tooltip = openBloblTitle(target.name);
			return link;
		});
	}

	provideDefinition(doc: vscode.TextDocument, position: vscode.Position): vscode.LocationLink[] {
		const hit = this.targets(doc).find(({ range }) => range.contains(position));
		if (!hit) {
			return [];
		}
		const start = new vscode.Range(0, 0, 0, 0);
		return [{ originSelectionRange: hit.range, targetUri: hit.target.uri, targetRange: start, targetSelectionRange: start }];
	}
}
