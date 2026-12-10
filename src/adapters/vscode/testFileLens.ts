// New test file (epic 9, story 5): a **New test file** CodeLens on line 1 of a saved, detected pipeline (AD-18)
// with no test file beside it (`testFileOf`, the binary's same-extension pairing) and no top-level `tests:` of
// its own, and the `redpandaConnect.tests.newTestFile` command it runs (also in the palette). The command writes
// `<name>_benthos_test.<ext>` with the placeholder case (`src/core/testFileWriter.ts`) and opens it with the
// placeholder name selected; it never writes over a file: with one there it opens it. On a pipeline with its own
// `tests:` it writes nothing and says why (a test file beside it would stop those cases running); on anything
// else it says it needs a saved pipeline. The Testing view lists the new file by itself (`PipelineTests`'
// watcher and open documents) and story 9.4 gives it schema help. Lenses refresh when a test file is created or
// deleted (a workspace watcher, plus a folder watcher for a pipeline outside every workspace folder while it is
// open), when the command writes one, and when detection changes.

import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { isTestFile, mayHoldTests, TEST_FILE_GLOB, testCasesOf, testFileOf } from '../../core/testCases';
import { newTestFileText, PLACEHOLDER_CASE, PLACEHOLDER_COMMENTS } from '../../core/testFileWriter';
import { errorText } from '../../shared/errorText';
import type { DetectionRegistry } from './detection';

export const NEW_TEST_FILE_COMMAND = 'redpandaConnect.tests.newTestFile';
export const NEW_TEST_FILE_TITLE = 'New test file';

/** The command on anything but a saved pipeline. */
export const NEEDS_PIPELINE_MESSAGE = 'New test file needs a saved Redpanda Connect pipeline: open one and run it again.';

/** The command on a pipeline with its own top-level `tests:`. */
export function inlineTestsMessage(pipeline: string): string {
	return `${pipeline} has its test cases in the config (its own tests:). No test file was written: with one beside it, rpk connect test runs only the test file's cases and those would stop running.`;
}

/** The command when the write fails. */
export function writeFailedMessage(testFile: string, reason: string): string {
	return `Could not write ${testFile}: ${reason}`;
}

type Detection = Pick<DetectionRegistry, 'isDetected' | 'isTestFile'> & Partial<Pick<DetectionRegistry, 'onDidChangeDetection'>>;

/** What New test file does for a document. */
type Plan =
	| { readonly kind: 'not-pipeline' }
	| { readonly kind: 'inline' }
	| { readonly kind: 'exists'; readonly testFile: string }
	| { readonly kind: 'write'; readonly testFile: string };

function planFor(doc: vscode.TextDocument, detection: Detection): Plan {
	const testFile = doc.uri.scheme === 'file' && !doc.isUntitled && detection.isDetected(doc.uri)
		&& !detection.isTestFile(doc.uri) && !isTestFile(doc.uri.fsPath) ? testFileOf(doc.uri.fsPath) : undefined;
	if (!testFile) {
		return { kind: 'not-pipeline' };
	}
	if (fs.existsSync(testFile)) {
		return { kind: 'exists', testFile };
	}
	const text = doc.getText();
	return mayHoldTests(text) && testCasesOf(text).kind === 'cases' ? { kind: 'inline' } : { kind: 'write', testFile };
}

export class TestFileLensProvider implements vscode.CodeLensProvider, vscode.Disposable {
	private readonly changed = new vscode.EventEmitter<void>();
	readonly onDidChangeCodeLenses = this.changed.event;
	private readonly subscriptions: vscode.Disposable[] = [];
	/** Per folder outside every workspace folder that holds a lensed pipeline: its test files' watcher. */
	private readonly folders = new Map<string, vscode.Disposable>();
	/** The command's messages; tests replace it. */
	ui: { info(message: string): void; error(message: string): void } = {
		info: (message) => void vscode.window.showInformationMessage(message),
		error: (message) => void vscode.window.showErrorMessage(message),
	};

	constructor(private readonly detection: Detection) {
		const refresh = () => this.refresh();
		const detectionChanged = detection.onDidChangeDetection?.(refresh);
		const testFiles = vscode.workspace.createFileSystemWatcher(TEST_FILE_GLOB, false, true, false);
		this.subscriptions.push(
			...(detectionChanged ? [detectionChanged] : []),
			testFiles,
			testFiles.onDidCreate(refresh),
			testFiles.onDidDelete(refresh),
			vscode.workspace.onDidCloseTextDocument(() => this.pruneFolders()),
		);
	}

	provideCodeLenses(doc: vscode.TextDocument): vscode.CodeLens[] {
		const plan = planFor(doc, this.detection);
		if (plan.kind === 'not-pipeline' || plan.kind === 'inline') {
			return [];
		}
		this.watchFolder(doc.uri);
		return plan.kind === 'write'
			? [new vscode.CodeLens(new vscode.Range(0, 0, 0, 0), { title: NEW_TEST_FILE_TITLE, command: NEW_TEST_FILE_COMMAND, arguments: [doc.uri] })]
			: [];
	}

	/** The lenses ask again (a test file came or went). */
	refresh(): void {
		this.changed.fire();
	}

	/** The command: writes the pipeline's test file with the placeholder case and opens it (see the header). */
	async newTestFile(arg?: unknown): Promise<void> {
		const uri = arg instanceof vscode.Uri ? arg : vscode.window.activeTextEditor?.document.uri;
		let doc: vscode.TextDocument | undefined;
		try {
			doc = uri && uri.scheme === 'file' ? await vscode.workspace.openTextDocument(uri) : undefined;
		} catch {
			doc = undefined;
		}
		const plan: Plan = doc ? planFor(doc, this.detection) : { kind: 'not-pipeline' };
		switch (plan.kind) {
			case 'not-pipeline':
				this.ui.info(NEEDS_PIPELINE_MESSAGE);
				return;
			case 'inline':
				this.ui.info(inlineTestsMessage(path.basename(doc!.uri.fsPath)));
				return;
			case 'exists':
				await vscode.window.showTextDocument(vscode.Uri.file(plan.testFile), { preview: false });
				return;
		}
		const target = vscode.Uri.file(plan.testFile);
		const text = newTestFileText(PLACEHOLDER_CASE, PLACEHOLDER_COMMENTS);
		try {
			if (text === undefined) {
				throw new Error('the test case could not be written as YAML');
			}
			// Checked again just before the write: never over a file.
			if (fs.existsSync(plan.testFile)) {
				await vscode.window.showTextDocument(target, { preview: false });
				return;
			}
			await vscode.workspace.fs.writeFile(target, new TextEncoder().encode(text));
		} catch (e) {
			this.ui.error(writeFailedMessage(path.basename(plan.testFile), errorText(e)));
			return;
		}
		this.refresh();
		await vscode.window.showTextDocument(target, { preview: false, selection: placeholderNameRange(text!) });
	}

	/** A pipeline outside every workspace folder: a watcher on its folder's test files (the glob misses it). */
	private watchFolder(pipeline: vscode.Uri): void {
		if (vscode.workspace.getWorkspaceFolder(pipeline)) {
			return;
		}
		const dir = path.dirname(pipeline.fsPath);
		if (this.folders.has(dir)) {
			return;
		}
		const watcher = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(vscode.Uri.file(dir), '*_benthos_test.{yaml,yml}'), false, true, false);
		const refresh = () => this.refresh();
		const subscriptions = [watcher.onDidCreate(refresh), watcher.onDidDelete(refresh)];
		this.folders.set(dir, new vscode.Disposable(() => {
			watcher.dispose();
			subscriptions.forEach((s) => s.dispose());
		}));
	}

	/** Drops the folder watchers no open document needs. */
	private pruneFolders(): void {
		const needed = new Set(vscode.workspace.textDocuments.filter((d) => d.uri.scheme === 'file').map((d) => path.dirname(d.uri.fsPath)));
		for (const [dir, watcher] of this.folders) {
			if (!needed.has(dir)) {
				watcher.dispose();
				this.folders.delete(dir);
			}
		}
	}

	dispose(): void {
		this.folders.forEach((w) => w.dispose());
		this.folders.clear();
		this.subscriptions.forEach((s) => s.dispose());
		this.changed.dispose();
	}
}

/** The first case's name value in `text` (a new file's), to select. */
function placeholderNameRange(text: string): vscode.Range | undefined {
	const result = testCasesOf(text);
	if (result.kind !== 'cases' || result.cases.length === 0) {
		return undefined;
	}
	const line = result.cases[0].line - 1;
	const lineText = text.split('\n')[line] ?? '';
	const at = lineText.indexOf('name: ');
	return at < 0 ? undefined : new vscode.Range(line, at + 'name: '.length, line, lineText.length);
}
