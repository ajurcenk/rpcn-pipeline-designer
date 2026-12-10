// Story 68: the pipeline processors that load a `.blobl` file (`from "<path>"`, resolved from each
// pipeline's working directory, bug 67's `workingDirectoryFor`), for its Test mapping lens. The
// candidates are the open detected configs (their text as it is in the editor) and, read from disk,
// the workspace's other `*.yaml` / `*.yml` files that the detection rule takes for a config. The
// matching is pure (`src/core/bloblImporters.ts`). Never throws: a file that can't be read is skipped.

import * as vscode from 'vscode';
import { importersOf } from '../../core/bloblImporters';
import { bloblangProcessors, stepTitle } from '../../core/bloblangProcessors';
import { detect } from '../../core/detection';
import { parseYaml } from '../../core/yamlPath';
import { parsedDocument } from './parseCache';
import { workingDirectoryFor } from './workingDirectory';

/** One processor that loads the file. */
export interface BloblImporter {
	/** The pipeline. */
	readonly uri: vscode.Uri;
	/** The processor's path in it (its panel's key). */
	readonly path: string;
	/** Its label, else its path (as its panel's title names it). */
	readonly title: string;
}

/** What the finder reads (tests pass a fake). */
export interface ImporterSource {
	readonly textDocuments: readonly vscode.TextDocument[];
	isDetected(uri: vscode.Uri): boolean;
	/** The workspace's YAML files (none with no workspace folder). */
	findYamlFiles(): Promise<readonly vscode.Uri[]>;
	readFile(uri: vscode.Uri): Promise<string>;
	workingDirectory(uri: vscode.Uri): string;
}

/** The YAML files a workspace scan reads at most. */
const MAX_SCANNED = 2000;

/**
 * The finder's source on a workspace slice (the real `vscode.workspace`, or the test panel registry's
 * Source, story 55): `isDetected` the detection registry's, `workingDirectory` bug 67's rule.
 */
export function importerSource(
	workspace: Pick<typeof vscode.workspace, 'textDocuments' | 'findFiles'> & { readonly fs: Pick<vscode.FileSystem, 'readFile'> },
	isDetected: (uri: vscode.Uri) => boolean,
	workingDirectory: (uri: vscode.Uri) => string = (uri) => workingDirectoryFor(uri),
): ImporterSource {
	return {
		get textDocuments() { return workspace.textDocuments; },
		isDetected,
		findYamlFiles: () => Promise.resolve(workspace.findFiles('**/*.{yaml,yml}', '**/node_modules/**', MAX_SCANNED)),
		readFile: async (uri) => new TextDecoder().decode(await workspace.fs.readFile(uri)),
		workingDirectory,
	};
}

/** The processors that load `blobl`, by pipeline (open ones first) and then in document order. */
export async function findImporters(blobl: vscode.Uri, source: ImporterSource): Promise<BloblImporter[]> {
	const out: BloblImporter[] = [];
	const seen = new Set<string>();
	const add = (uri: vscode.Uri, processors: ReturnType<typeof bloblangProcessors>) => {
		for (const p of importersOf(processors, source.workingDirectory(uri), blobl.fsPath)) {
			out.push({ uri, path: p.path, title: stepTitle(p) });
		}
	};
	for (const doc of source.textDocuments) {
		if (doc.uri.scheme !== 'file' || doc.languageId !== 'yaml') {
			continue;
		}
		// An open YAML is read as the editor has it, detected or not (an open one that is not a config is no importer).
		seen.add(doc.uri.toString());
		if (source.isDetected(doc.uri)) {
			add(doc.uri, bloblangProcessors(parsedDocument(doc).parsed));
		}
	}
	let files: readonly vscode.Uri[] = [];
	try {
		files = await source.findYamlFiles();
	} catch {
		files = [];
	}
	for (const uri of [...files].sort((a, b) => (a.toString() < b.toString() ? -1 : 1))) {
		if (seen.has(uri.toString()) || uri.scheme !== 'file') {
			continue;
		}
		seen.add(uri.toString());
		let text: string;
		try {
			text = await source.readFile(uri);
		} catch {
			continue;
		}
		if (text.includes('from') && detect(text, false, uri.path)) {
			add(uri, bloblangProcessors(parseYaml(text)));
		}
	}
	return out;
}
