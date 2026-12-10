// The tests adapter (epic 9, story 1; AD-27): a VS Code test controller that lists every pipeline's
// `rpk connect test` cases in the Testing view and runs them. Listed: each `<name>_benthos_test.yaml`/`.yml`
// and each YAML file with its own top-level `tests:` in the workspace folders (`findFiles` per folder, at
// most `MAX_SCANNED` YAML files read for `tests:`) and among the open documents (a file outside the folders
// is listed while it is open); each file with its cases under it at their `- name:` lines
// (`src/core/testCases`). A file watcher and the open documents' edits keep the list current; a case is
// identified by its file, line and name, so a renamed case is a new item. Run (one profile, no debug,
// coverage or continuous run) runs `rpk connect test <pipeline>` once per pipeline, one after another,
// through the RedpandaConnect adapter (`runUnitTests`: the shared builder, the pipeline's own resources,
// the env files, `NO_COLOR=1`) in the working directory of bug 67, after saving the test file and the
// pipeline when they have unsaved edits; the binary runs whole files, so every case of the pipeline is
// updated. The output (`src/core/testOutput`) marks each case passed (with the run's duration), failed
// (its failure text) or skipped; a run that is not a case result (no binary, no pipeline beside a test
// file, a pipeline that does not load, a test file that does not parse, a timeout) errors each case
// with its reason; a cancel stops the process and skips the cases not yet done. A config's own `tests:`
// is not run by the binary while a test file is beside it (probed 2026-12-08): its cases are skipped.
// Story 2: `runFile`, the assistant's Show in Testing view (one test file, as Run on its item).
// Story 3: a failure with the binary's expected and actual values shows them as a diff (`failureDiff`); each
// failing or errored case, and each run error, is an Error in Problems (the `UNIT_TEST_COLLECTION`, source
// `UNIT_TEST_SOURCE`) in the file that holds it: the case's `- name:` line, a test file that does not parse at
// its `yaml: line N`, a missing resource on the pipeline's line 1. A pipeline's Problems are replaced at the
// start of its next run (an edit keeps them) and removed when its test file or pipeline is deleted or moved.
// Run errors are classified (`classifyRunError`) with what to do; a cancel names the pipeline in the output.

import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import type { BinaryState } from '../redpandaConnect/binary';
import { runUnitTests, UNIT_TEST_TIMEOUT_MS, type UnitTestDependencies, type UnitTestRun } from '../redpandaConnect/unitTests';
import {
	isTestFile, mayHoldTests, pipelineOfTestFile, TEST_FILE_GLOB, type TestCase, testCasesOf, type TestCasesResult,
} from '../../core/testCases';
import { parseTestOutput, pipelineOutcome, type RunError } from '../../core/testOutput';
import { isRedpandaConnectConfig } from '../../core/detection';
import { workingDirectoryFor } from '../vscode/workingDirectory';

export const TEST_CONTROLLER_ID = 'redpandaConnect.tests';
/** The unit tests' Problems (story 9.3). */
export const UNIT_TEST_COLLECTION = 'redpanda-connect-unit-tests';
/** Their source (not lint's, so lint's quick fixes and the graph's markers leave them alone). */
export const UNIT_TEST_SOURCE = 'Redpanda Connect tests';
/** YAML files read per folder for a top-level `tests:` (as `bloblImporters.ts`). */
export const MAX_SCANNED = 2000;
const YAML_GLOB = '**/*.{yaml,yml}';
const EXCLUDE = '**/node_modules/**';
/** Edits of an open file are read this long after the last one. */
const EDIT_DEBOUNCE_MS = 250;

/** What the controller needs from the binary owner. */
export interface TestsBinary {
	readonly state: BinaryState;
	refresh(): Promise<BinaryState>;
	showBinaryWarning(): boolean;
}

export interface PipelineTestsOptions {
	readonly binary: TestsBinary;
	readonly log: (line: string) => void;
	/** The `rpk connect test` runner (a test seam). */
	readonly run?: (state: BinaryState, pipeline: string, deps: UnitTestDependencies) => Promise<UnitTestRun>;
	/** Per pipeline run; default `UNIT_TEST_TIMEOUT_MS`. */
	readonly timeoutMs?: number;
	/** The controller's id; default `TEST_CONTROLLER_ID` (a second controller in the tests takes another). */
	readonly controllerId?: string;
	/** Creates the Problems collection (a test seam); default `vscode.languages.createDiagnosticCollection`. */
	readonly createDiagnosticCollection?: (name: string) => vscode.DiagnosticCollection;
}

/** The last result of an item, as the Testing view shows it (read by the integration tests). */
export interface ItemResult {
	readonly state: 'enqueued' | 'started' | 'passed' | 'failed' | 'errored' | 'skipped';
	readonly message?: string;
	/** A failure's expected and actual values, shown as a diff (story 9.3). */
	readonly expected?: string;
	readonly actual?: string;
	readonly duration?: number;
}

/** A Problem a run leaves: its file, its 1-based line and its message. */
interface ProblemAt {
	readonly uri: vscode.Uri;
	readonly line: number;
	readonly message: string;
}

/** A listed file: a test file, or a config with its own `tests:`. */
interface FileEntry {
	readonly uri: vscode.Uri;
	readonly kind: 'testFile' | 'config';
	readonly result: TestCasesResult;
}

/** The pipeline one run is for, and the listed files whose cases it runs. */
interface Group {
	readonly key: string;
	/** Absolute path of the pipeline; none when a test file has none beside it. */
	readonly pipeline: string | undefined;
	/** The test file's expected pipeline name (`x.yaml`, `x.yml` for a `.yml`), for the message when there is none. */
	readonly expected: string;
	readonly entries: FileEntry[];
}

export class PipelineTests implements vscode.Disposable {
	readonly controller: vscode.TestController;
	private readonly files = new Map<string, FileEntry>();
	private readonly results = new Map<string, ItemResult>();
	private readonly finished = new vscode.EventEmitter<void>();
	private readonly listChanged = new vscode.EventEmitter<void>();
	private readonly subscriptions: vscode.Disposable[] = [];
	private readonly edits = new Map<string, NodeJS.Timeout>();
	private readonly problems: vscode.DiagnosticCollection;
	/** Per pipeline (its group's key), the files its last run's Problems are in and the files of the group (its pipeline, test file, config). */
	private readonly problemFiles = new Map<string, { readonly files: readonly vscode.Uri[]; readonly members: readonly vscode.Uri[] }>();
	private discovery: Promise<void> | undefined;
	private disposed = false;

	/** Fires after each run ends. */
	readonly onDidFinishRun = this.finished.event;
	/** Fires after the list changed (a file added, changed or removed). */
	readonly onDidChangeList = this.listChanged.event;

	constructor(private readonly options: PipelineTestsOptions) {
		this.controller = vscode.tests.createTestController(options.controllerId ?? TEST_CONTROLLER_ID, 'Redpanda Connect');
		this.problems = (options.createDiagnosticCollection ?? ((name) => vscode.languages.createDiagnosticCollection(name)))(UNIT_TEST_COLLECTION);
		this.controller.resolveHandler = async (item) => {
			if (!item) {
				await this.discover();
			}
		};
		this.controller.refreshHandler = () => this.discover(true);
		this.controller.createRunProfile('Run', vscode.TestRunProfileKind.Run, (request, token) => this.runTests(request, token), true);

		const watcher = vscode.workspace.createFileSystemWatcher(YAML_GLOB);
		this.subscriptions.push(
			this.controller, this.problems, this.finished, this.listChanged, watcher,
			watcher.onDidCreate((uri) => void this.update(uri)),
			watcher.onDidChange((uri) => void this.update(uri)),
			watcher.onDidDelete((uri) => this.deleted(uri)),
			vscode.workspace.onDidOpenTextDocument((doc) => void this.update(doc.uri)),
			vscode.workspace.onDidChangeTextDocument((event) => this.edited(event.document)),
			vscode.workspace.onDidCloseTextDocument((doc) => void this.closed(doc.uri)),
			vscode.workspace.onDidRenameFiles((event) => {
				for (const { oldUri, newUri } of event.files) {
					this.deleted(oldUri);
					void this.renamed(newUri);
				}
			}),
			vscode.workspace.onDidDeleteFiles((event) => event.files.forEach((uri) => this.deleted(uri))),
			vscode.workspace.onDidChangeWorkspaceFolders(() => {
				if (this.discovery) {
					void this.discover(true);
				}
			}),
		);
		for (const doc of vscode.workspace.textDocuments) {
			void this.update(doc.uri);
		}
	}

	/** Lists the workspace folders' test files and configs with `tests:` (once; `again` to search again). */
	discover(again = false): Promise<void> {
		if (!this.discovery || again) {
			this.discovery = this.search();
		}
		return this.discovery;
	}

	/** The listed files' URIs, sorted. */
	listedFiles(): vscode.Uri[] {
		return [...this.files.values()].map((e) => e.uri).sort((a, b) => a.toString().localeCompare(b.toString()));
	}

	/** The last result of the file item of `uri`, or (with `line`) of its case at that 1-based line. */
	resultOf(uri: vscode.Uri, line?: number): ItemResult | undefined {
		return this.results.get(resultKey(uri, line));
	}

	/** Runs `include` (items of this controller; all when absent) as the Run profile does. */
	run(include?: readonly vscode.TestItem[], token: vscode.CancellationToken = new vscode.CancellationTokenSource().token): Promise<void> {
		return this.runTests(new vscode.TestRunRequest(include), token);
	}

	/**
	 * Epic 9, story 2 (the assistant's Show in Testing view): runs the test file at `uri` as Run on its item does (it is
	 * read first, so a file just written is listed); `false`: it is no listed test file (gone, or no test file).
	 */
	async runFile(uri: vscode.Uri): Promise<boolean> {
		await this.update(uri);
		const item = this.controller.items.get(uri.toString());
		if (!item) {
			return false;
		}
		await this.run([item]);
		return true;
	}

	dispose(): void {
		this.disposed = true;
		for (const timer of this.edits.values()) {
			clearTimeout(timer);
		}
		this.edits.clear();
		for (const d of this.subscriptions.splice(0)) {
			d.dispose();
		}
	}

	// --- discovery --------------------------------------------------------------------------

	private async search(): Promise<void> {
		const found = new Map<string, vscode.Uri>();
		for (const folder of vscode.workspace.workspaceFolders ?? []) {
			for (const [glob, limit] of [[TEST_FILE_GLOB, undefined], [YAML_GLOB, MAX_SCANNED]] as const) {
				try {
					for (const uri of await vscode.workspace.findFiles(new vscode.RelativePattern(folder, glob), EXCLUDE, limit)) {
						found.set(uri.toString(), uri);
					}
				} catch {
					// A folder that cannot be searched lists nothing.
				}
			}
		}
		for (const doc of vscode.workspace.textDocuments) {
			found.set(doc.uri.toString(), doc.uri);
		}
		for (const entry of [...this.files.values()]) {
			if (!found.has(entry.uri.toString())) {
				this.remove(entry.uri);
			}
		}
		for (const uri of found.values()) {
			await this.update(uri);
		}
	}

	/** Reads `uri` (its open document, else the file) and lists, updates or drops it. */
	private async update(uri: vscode.Uri): Promise<void> {
		if (this.disposed || uri.scheme !== 'file' || !/\.ya?ml$/.test(uri.path)) {
			return;
		}
		const text = await this.textOf(uri);
		if (this.disposed) {
			return;
		}
		if (text === undefined) {
			this.remove(uri);
			return;
		}
		const key = uri.toString();
		const before = this.files.get(key);
		let entry: FileEntry | undefined;
		if (isTestFile(uri.fsPath)) {
			const result = testCasesOf(text);
			entry = { uri, kind: 'testFile', result: result.kind === 'none' ? { kind: 'cases', cases: [] } : result };
		} else if (mayHoldTests(text) && isRedpandaConnectConfig(text)) {
			const result = testCasesOf(text);
			// A listed config being edited into a broken state stays listed, with its error.
			if (result.kind === 'cases' || (result.kind === 'unparsable' && before)) {
				entry = { uri, kind: 'config', result };
			}
		}
		if (!entry) {
			this.remove(uri);
			return;
		}
		if (before && sameEntry(before, entry)) {
			return;
		}
		this.files.set(key, entry);
		this.syncItem(entry);
		this.listChanged.fire();
	}

	private async textOf(uri: vscode.Uri): Promise<string | undefined> {
		const doc = vscode.workspace.textDocuments.find((d) => d.uri.toString() === uri.toString());
		if (doc) {
			return doc.getText();
		}
		try {
			return new TextDecoder().decode(await vscode.workspace.fs.readFile(uri));
		} catch {
			return undefined;
		}
	}

	private edited(doc: vscode.TextDocument): void {
		const key = doc.uri.toString();
		if (doc.uri.scheme !== 'file' || !/\.ya?ml$/.test(doc.uri.path)) {
			return;
		}
		clearTimeout(this.edits.get(key));
		this.edits.set(key, setTimeout(() => {
			this.edits.delete(key);
			void this.update(doc.uri);
		}, EDIT_DEBOUNCE_MS));
	}

	/** A closed document: a file outside the folders leaves the list; one inside is read from disk. */
	private async closed(uri: vscode.Uri): Promise<void> {
		if (!this.files.has(uri.toString())) {
			return;
		}
		if (!vscode.workspace.getWorkspaceFolder(uri)) {
			this.remove(uri);
			return;
		}
		await this.update(uri);
	}

	/** A rename's new path: a file is read; a folder is searched again. */
	private async renamed(uri: vscode.Uri): Promise<void> {
		let directory = false;
		try {
			directory = (await vscode.workspace.fs.stat(uri)).type === vscode.FileType.Directory;
		} catch {
			return;
		}
		if (directory) {
			await this.discover(true);
		} else {
			await this.update(uri);
		}
	}

	/** A deleted (or moved) file or folder: it leaves the list, and the Problems of a pipeline it is part of go. */
	private deleted(uri: vscode.Uri): void {
		this.remove(uri);
		const under = covers(uri);
		for (const [key, { files, members }] of [...this.problemFiles]) {
			if ([...files, ...members].some(under)) {
				files.forEach((f) => this.problems.delete(f));
				this.problemFiles.delete(key);
			}
		}
	}

	/** Drops `uri` and, for a folder, every listed file under it. */
	private remove(uri: vscode.Uri): void {
		const key = uri.toString();
		const prefix = key.endsWith('/') ? key : `${key}/`;
		let changed = false;
		for (const entry of [...this.files.values()]) {
			const k = entry.uri.toString();
			if (k === key || k.startsWith(prefix)) {
				this.files.delete(k);
				this.controller.items.delete(k);
				changed = true;
			}
		}
		if (changed) {
			this.listChanged.fire();
		}
	}

	private syncItem(entry: FileEntry): void {
		const id = entry.uri.toString();
		let item = this.controller.items.get(id);
		if (!item) {
			item = this.controller.createTestItem(id, vscode.workspace.asRelativePath(entry.uri), entry.uri);
			this.controller.items.add(item);
		}
		item.error = entry.result.kind === 'unparsable'
			? `${entry.kind === 'testFile' ? 'The test file' : 'The file'} does not parse: ${entry.result.message}`
			: undefined;
		if (entry.result.kind !== 'cases') {
			return; // an unparsable file keeps its last cases
		}
		const children: vscode.TestItem[] = [];
		for (const c of entry.result.cases) {
			const child = item.children.get(caseId(c)) ?? this.controller.createTestItem(caseId(c), c.name || '(no name)', entry.uri);
			child.range = new vscode.Range(c.line - 1, 0, c.line - 1, 0);
			children.push(child);
		}
		item.children.replace(children);
	}

	// --- run --------------------------------------------------------------------------------

	private async runTests(request: vscode.TestRunRequest, requestToken: vscode.CancellationToken): Promise<void> {
		await this.discover();
		const run = this.controller.createTestRun(request);
		// Story 2: the run's own token too (Stop in the Testing view on a run started through `run`/`runFile`).
		const cancel = new vscode.CancellationTokenSource();
		const links = [requestToken, run.token].map((t) => t.onCancellationRequested(() => cancel.cancel()));
		if (requestToken.isCancellationRequested || run.token.isCancellationRequested) {
			cancel.cancel();
		}
		const token = cancel.token;
		const excluded = new Set((request.exclude ?? []).map((i) => itemKey(i)));
		const requested = request.include ? [...request.include] : rootItems(this.controller);
		const groups: Group[] = [];
		for (const item of requested) {
			if (excluded.has(itemKey(item))) {
				continue;
			}
			const entry = this.files.get((item.parent ?? item).id);
			if (!entry) {
				continue;
			}
			const group = this.groupOf(entry);
			if (!groups.some((g) => g.key === group.key)) {
				groups.push(group);
			}
		}
		const marks = new Marks(run, this.results, excluded);
		for (const group of groups) {
			for (const target of this.targetsOf(group)) {
				marks.set(target, { state: 'enqueued' });
			}
		}
		let warned = false;
		try {
			for (const group of groups) {
				if (token.isCancellationRequested) {
					this.targetsOf(group).forEach((t) => marks.set(t, { state: 'skipped' }));
					continue;
				}
				warned = await this.runGroup(group, run, marks, token, warned);
			}
		} finally {
			links.forEach((d) => d.dispose());
			cancel.dispose();
			run.end();
			this.finished.fire();
		}
	}

	/** The group of `entry`: its pipeline, with every listed file whose cases that pipeline's run runs. */
	private groupOf(entry: FileEntry): Group {
		const pipeline = entry.kind === 'config' ? entry.uri.fsPath : pipelineOf(entry.uri.fsPath);
		const expected = entry.kind === 'config' ? path.basename(entry.uri.fsPath) : path.basename(pipelineOfTestFile(entry.uri.fsPath) ?? '');
		if (pipeline === undefined) {
			return { key: entry.uri.toString(), pipeline: undefined, expected, entries: [entry] };
		}
		const entries = [...this.files.values()].filter((e) => (e.kind === 'config' ? e.uri.fsPath : pipelineOf(e.uri.fsPath)) === pipeline);
		return { key: vscode.Uri.file(pipeline).toString(), pipeline, expected, entries: entries.length > 0 ? entries : [entry] };
	}

	/** The items a group's run reports on: each case, or the file item of a file with none. */
	private targetsOf(group: Group): Target[] {
		return group.entries.flatMap((entry) => this.targetsOfEntry(entry));
	}

	private targetsOfEntry(entry: FileEntry): Target[] {
		const item = this.controller.items.get(entry.uri.toString());
		if (!item) {
			return [];
		}
		// An unparsable file keeps its last cases (`syncItem`): a run marks those too.
		const cases = entry.result.kind === 'cases' ? entry.result.cases : keptCases(item);
		const targets = cases.flatMap((c) => {
			const child = item.children.get(caseId(c));
			return child ? [{ item: child, uri: entry.uri, testCase: c }] : [];
		});
		return targets.length > 0 ? targets : [{ item, uri: entry.uri, testCase: undefined }];
	}

	/**
	 * Runs one pipeline and marks its cases; returns whether the binary warning has been shown in this run. Its
	 * last run's Problems go at the start; the ones this run leaves are set when it ends.
	 */
	private async runGroup(group: Group, run: vscode.TestRun, marks: Marks, token: vscode.CancellationToken, warned: boolean): Promise<boolean> {
		this.clearProblems(group);
		const problems: ProblemAt[] = [];
		try {
			return await this.runPipeline(group, run, marks, token, warned, problems);
		} finally {
			await this.setProblems(group, problems);
		}
	}

	private clearProblems(group: Group): void {
		[...(this.problemFiles.get(group.key)?.files ?? []), ...membersOf(group)].forEach((f) => this.problems.delete(f));
		this.problemFiles.delete(group.key);
	}

	private async setProblems(group: Group, problems: readonly ProblemAt[]): Promise<void> {
		if (this.disposed || problems.length === 0) {
			return;
		}
		const byFile = new Map<string, { uri: vscode.Uri; diagnostics: vscode.Diagnostic[] }>();
		for (const p of problems) {
			const key = p.uri.toString();
			if (!byFile.has(key)) {
				byFile.set(key, { uri: p.uri, diagnostics: [] });
			}
			const text = await this.textOf(p.uri);
			const diagnostic = new vscode.Diagnostic(lineRange(text, p.line), p.message.split('\n')[0], vscode.DiagnosticSeverity.Error);
			diagnostic.source = UNIT_TEST_SOURCE;
			byFile.get(key)!.diagnostics.push(diagnostic);
		}
		if (this.disposed) {
			return;
		}
		for (const { uri, diagnostics } of byFile.values()) {
			this.problems.set(uri, diagnostics);
		}
		this.problemFiles.set(group.key, { files: [...byFile.values()].map((f) => f.uri), members: membersOf(group) });
	}

	private async runPipeline(
		group: Group, run: vscode.TestRun, marks: Marks, token: vscode.CancellationToken, warned: boolean, problems: ProblemAt[],
	): Promise<boolean> {
		const all = () => this.targetsOf(group);
		const fail = (targets: readonly Target[], message: string) => targets.forEach((t) => marks.set(t, { state: 'errored', message }));
		if (group.pipeline === undefined) {
			const message = `No pipeline ${group.expected} beside it.`;
			fail(all(), message);
			problems.push({ uri: group.entries[0].uri, line: 1, message });
			return warned;
		}
		const pipeline = group.pipeline;
		const name = path.basename(pipeline);
		// Unsaved edits are saved first, as the terminal Run does; a refused save runs nothing.
		for (const uri of [vscode.Uri.file(pipeline), ...group.entries.map((e) => e.uri)]) {
			const doc = vscode.workspace.textDocuments.find((d) => d.uri.toString() === uri.toString());
			if (doc?.isDirty && !(await doc.save())) {
				this.options.log(`Tests ${name}: ${path.basename(uri.fsPath)} could not be saved; not running.`);
				fail(all(), `Not saved: ${path.basename(uri.fsPath)} has unsaved edits that could not be saved.`);
				return warned;
			}
		}
		for (const entry of group.entries) {
			await this.update(entry.uri);
		}
		// The saved files as they are now (their cases may have moved).
		const entries = group.entries.flatMap((e) => this.files.get(e.uri.toString()) ?? []);
		const testFile = entries.find((e) => e.kind === 'testFile');
		const runEntry = testFile ?? entries.find((e) => e.kind === 'config');
		const runTargets = runEntry ? this.targetsOfEntry(runEntry) : [];
		const shadowed = testFile ? entries.filter((e) => e.kind === 'config').flatMap((e) => this.targetsOfEntry(e)) : [];
		runTargets.concat(shadowed).forEach((t) => marks.set(t, { state: 'started' }));

		let state = this.options.binary.state;
		if (state.kind === 'unresolved') {
			state = await this.options.binary.refresh();
		}
		if (state.kind !== 'ok') {
			this.options.log(`Tests ${name}: no usable Redpanda Connect binary.`);
			fail(runTargets.concat(shadowed), 'No usable Redpanda Connect binary: install rpk or redpanda-connect, or set redpandaConnect.binaryPath.');
			if (!warned) {
				this.options.binary.showBinaryWarning();
			}
			return true;
		}
		run.appendOutput(`Redpanda Connect test ${pipeline}\r\n`);
		const started = Date.now();
		const outcome = await (this.options.run ?? runUnitTests)(state, pipeline, {
			cwd: workingDirectoryFor(vscode.Uri.file(pipeline)),
			timeoutMs: this.options.timeoutMs ?? UNIT_TEST_TIMEOUT_MS,
			onOutput: (chunk) => run.appendOutput(chunk.replace(/\r?\n/g, '\r\n')),
			onCancel: (cancel) => {
				const d = token.onCancellationRequested(cancel);
				return () => d.dispose();
			},
		});
		const duration = Date.now() - started;
		for (const t of shadowed) {
			marks.set(t, { state: 'skipped' });
		}
		if (shadowed.length > 0 && testFile) {
			run.appendOutput(`${name}: its own tests: are not run while ${path.basename(testFile.uri.fsPath)} is beside it.\r\n`);
		}
		switch (outcome.kind) {
			case 'failed':
				this.options.log(`Tests ${name}: ${outcome.reason}`);
				fail(runTargets, outcome.reason);
				return warned;
			case 'timeout':
				fail(runTargets, `No result after ${outcome.timeoutMs / 1000} s; stopped.`);
				return warned;
			case 'cancelled':
				runTargets.forEach((t) => marks.set(t, { state: 'skipped' }));
				run.appendOutput(`Cancelled: ${name} was stopped.\r\n`);
				return warned;
			case 'exited': {
				const cases = runTargets.flatMap((t) => (t.testCase ? [t.testCase] : []));
				const read = pipelineOutcome(parseTestOutput(outcome.output), pipeline, cases, fallbackOf(outcome.exitCode, outcome.output));
				const holder = runEntry?.uri ?? vscode.Uri.file(pipeline);
				if (read.kind === 'errored') {
					fail(runTargets, read.message);
					problems.push({ ...problemSite(read.error, holder, vscode.Uri.file(pipeline)), message: read.message });
					return warned;
				}
				if (cases.length === 0) {
					runTargets.forEach((t) => marks.set(t, { state: 'passed', duration }));
					return warned;
				}
				runTargets.forEach((t, i) => {
					const o = read.outcomes[i];
					const result: ItemResult = o.kind === 'passed' ? { state: 'passed', duration }
						: o.kind === 'skipped' ? { state: 'skipped', ...(o.message ? { message: o.message } : {}) }
							: o.kind === 'failed' && o.diff ? { state: 'failed', message: o.diff.summary, expected: o.diff.expected, actual: o.diff.actual, duration }
								: { state: o.kind, message: o.message, duration };
					marks.set(t, result);
					if ((result.state === 'failed' || result.state === 'errored') && t.testCase && !marks.excludes(t)) {
						problems.push({ uri: t.uri, line: t.testCase.line, message: result.message ?? '' });
					}
				});
				return warned;
			}
		}
	}
}

/** An item a run reports on, with where it is. */
interface Target {
	readonly item: vscode.TestItem;
	readonly uri: vscode.Uri;
	readonly testCase: TestCase | undefined;
}

/** Marks items on a run and keeps each item's last result; an item the request excludes is never marked. */
class Marks {
	constructor(private readonly run: vscode.TestRun, private readonly results: Map<string, ItemResult>, private readonly excluded: ReadonlySet<string>) {}

	/** Whether the request excludes `target` (or its file). */
	excludes(target: Target): boolean {
		return this.excluded.has(itemKey(target.item)) || (!!target.item.parent && this.excluded.has(itemKey(target.item.parent)));
	}

	set(target: Target, result: ItemResult): void {
		if (this.excludes(target)) {
			return;
		}
		this.results.set(resultKey(target.uri, target.testCase?.line), result);
		const { item } = target;
		const location = () => new vscode.Location(target.uri, item.range ?? new vscode.Range(0, 0, 0, 0));
		const message = () => {
			const m = result.expected !== undefined && result.actual !== undefined
				? vscode.TestMessage.diff(result.message ?? '', result.expected, result.actual)
				: new vscode.TestMessage(result.message ?? '');
			m.location = location();
			return m;
		};
		switch (result.state) {
			case 'enqueued':
				this.run.enqueued(item);
				return;
			case 'started':
				this.run.started(item);
				return;
			case 'passed':
				this.run.passed(item, result.duration);
				return;
			case 'failed':
				this.run.failed(item, message(), result.duration);
				return;
			case 'errored':
				this.run.errored(item, message(), result.duration);
				return;
			case 'skipped':
				this.run.skipped(item);
				if (result.message) {
					this.run.appendOutput(`${result.message}\r\n`, location(), item);
				}
				return;
		}
	}
}

/** A case item's id (unique among its file's: one case per line); a renamed case is a new item. */
const caseId = (c: TestCase) => `${c.line}:${c.name}`;
const resultKey = (uri: vscode.Uri, line?: number) => (line === undefined ? uri.toString() : `${uri.toString()}#${line}`);
const itemKey = (item: vscode.TestItem) => (item.parent ? `${item.parent.id}\n${item.id}` : item.id);

function rootItems(controller: vscode.TestController): vscode.TestItem[] {
	const items: vscode.TestItem[] = [];
	controller.items.forEach((item) => items.push(item));
	return items;
}

function sameEntry(a: FileEntry, b: FileEntry): boolean {
	return a.kind === b.kind && JSON.stringify(a.result) === JSON.stringify(b.result);
}

/** The pipeline beside a test file, of the same extension (`pipelineOfTestFile`); none when it is not a file. */
function pipelineOf(testFile: string): string | undefined {
	const candidate = pipelineOfTestFile(testFile);
	try {
		return candidate !== undefined && fs.statSync(candidate).isFile() ? candidate : undefined;
	} catch {
		return undefined;
	}
}

/** The message for a run whose output has no result: its exit and its last output line. */
function fallbackOf(exitCode: number | null, output: string): string {
	const last = output.split(/\r?\n/).map((l) => l.trim()).filter((l) => l !== '').pop();
	const how = exitCode === null ? 'was stopped by a signal' : `exited with code ${exitCode}`;
	return `Redpanda Connect ${how}${last ? `: ${last}` : ' with no output.'}`;
}

/** The cases of a file item's children (an unparsable file's last cases), from their ids (`caseId`). */
function keptCases(item: vscode.TestItem): TestCase[] {
	const cases: TestCase[] = [];
	item.children.forEach((child) => {
		const at = child.id.indexOf(':');
		cases.push({ line: Number(child.id.slice(0, at)), name: child.id.slice(at + 1) });
	});
	return cases.sort((a, b) => a.line - b.line);
}

/** A group's files: its listed files and its pipeline. */
function membersOf(group: Group): vscode.Uri[] {
	return [...group.entries.map((e) => e.uri), ...(group.pipeline === undefined ? [] : [vscode.Uri.file(group.pipeline)])];
}

/** Where a run error's Problem goes: a test file that does not parse at its line, a pipeline error on the pipeline. */
function problemSite(error: RunError | undefined, holder: vscode.Uri, pipeline: vscode.Uri): { uri: vscode.Uri; line: number } {
	switch (error?.kind) {
		case 'parse':
			return { uri: holder, line: error.line ?? 1 };
		case 'missingResource':
			return { uri: pipeline, line: 1 };
		case 'other':
			return error.source === 'init' ? { uri: pipeline, line: error.line ?? 1 } : { uri: holder, line: 1 };
		default:
			return { uri: holder, line: 1 };
	}
}

/** The 1-based `line` of `text` from its first non-blank character to its end (line 1 when out of range). */
function lineRange(text: string | undefined, line: number): vscode.Range {
	const lines = (text ?? '').split(/\r?\n/);
	const index = line >= 1 && line <= lines.length ? line - 1 : 0;
	const content = lines[index] ?? '';
	const start = content.length - content.trimStart().length;
	return new vscode.Range(index, start === content.length ? 0 : start, index, content.length);
}

/** Whether a URI is `uri` or under it (a folder). */
function covers(uri: vscode.Uri): (other: vscode.Uri) => boolean {
	const key = uri.toString();
	const prefix = key.endsWith('/') ? key : `${key}/`;
	return (other) => {
		const k = other.toString();
		return k === key || k.startsWith(prefix);
	};
}
