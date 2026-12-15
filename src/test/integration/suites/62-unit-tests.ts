import * as assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { type ExtensionApi } from '../../../extension';
import { PipelineTests, UNIT_TEST_SOURCE } from '../../../adapters/tests/pipelineTests';
import { connectScript, fixtureBodies, makeTempDir, readCounter, readCwdCapture, REPO_ROOT, toolPath, writeFakeBinary } from '../../helpers/fakeBinary';
import { NEEDS_PIPELINE_MESSAGE, NEW_TEST_FILE_COMMAND, NEW_TEST_FILE_TITLE } from '../../../adapters/vscode/testFileLens';
import { inlineTestsMessage, newTestFileText, PLACEHOLDER_CASE, PLACEHOLDER_COMMENTS, writeFailedMessage } from '../../../core/testFileWriter';
import { EXTENSION_ID, waitFor, waitForAsync } from '../helpers';

// Epic 9, story 1: the pipelines' `rpk connect test` cases in the Testing view, and Run. The stable run opens
// no folder, so the files here are listed while they are open (the multi-root run covers the folder search).
// The fake binary's `test` prints `<pipeline>.out` and exits with `<pipeline>.exit` (default 0); with
// `<pipeline>.sleep` it first sleeps that many seconds; it appends `start <pipeline>` / `end <pipeline>` to
// `events` and its argv to `argv`. The real pinned binaries run PASS and FAIL (skipped locally without them).
const ORDERS = [
	'pipeline:',
	'  processors:',
	'    - mapping: root = this',
	'',
].join('\n');
const ORDERS_TESTS = [
	'tests:',
	'  - name: typical order totals its items',
	'    input_batch: []',
	'',
	'  - name: order with no items has zero total',
	'    input_batch: []',
	'',
	'  - name: order with several items sums them',
	'    input_batch: []',
	'',
].join('\n');
const LINES = [2, 5, 8];
const VERSIONS = ['4.100.0', '4.112.0'];
const IN_CI = !!process.env.CI && process.env.CI !== 'false';
const binaryOf = (ver: string) => path.join(REPO_ROOT, '.cache', 'redpanda-connect', ver, 'redpanda-connect');

suite('Pipeline test cases in the Testing view (integration, epic 9 story 1)', function () {
	this.timeout(90_000);
	let dir: string;
	let counter: string;
	let events: string;
	let argvFile: string;
	let cwdFile: string;
	let fakeBin: string;
	const originalPath = process.env.PATH;
	const api = () => vscode.extensions.getExtension<ExtensionApi>(EXTENSION_ID)!.exports;
	const tests = () => api().pipelineTests;
	const config = () => vscode.workspace.getConfiguration('redpandaConnect');
	const testing = () => vscode.workspace.getConfiguration('testing');
	const item = (uri: vscode.Uri) => tests().controller.items.get(uri.toString());
	const caseItems = (uri: vscode.Uri) => {
		const out: vscode.TestItem[] = [];
		item(uri)?.children.forEach((c) => out.push(c));
		return out.sort((a, b) => (a.range?.start.line ?? 0) - (b.range?.start.line ?? 0));
	};
	const states = (uri: vscode.Uri, lines: readonly number[]) => lines.map((l) => tests().resultOf(uri, l)?.state);
	/** The results of `uri`'s cases at `lines`, for a failure's message. */
	const shown = (uri: vscode.Uri, lines: readonly number[]) => JSON.stringify(lines.map((l) => tests().resultOf(uri, l)));
	const testRuns = () => readCounter(counter).filter((l) => l === 'test').length;
	/** Story 9.3: the unit tests' Problems in `uri`, as `[1-based line, severity, message]`. */
	const problems = (uri: vscode.Uri) => vscode.languages.getDiagnostics(uri).filter((d) => d.source === UNIT_TEST_SOURCE)
		.map((d) => [d.range.start.line + 1, d.severity === vscode.DiagnosticSeverity.Error ? 'error' : String(d.severity), d.message] as const);

	/** Writes `name` in a fresh folder of `dir` and opens it (listed while open: no workspace folder). */
	async function open(folder: string, name: string, text: string): Promise<vscode.TextDocument> {
		fs.mkdirSync(path.join(dir, folder), { recursive: true });
		const file = path.join(dir, folder, name);
		fs.writeFileSync(file, text);
		const doc = await vscode.workspace.openTextDocument(file);
		await vscode.window.showTextDocument(doc, { preview: false });
		return doc;
	}
	/** A pipeline and its 3-case test file, both open; the pipeline's fake output and exit. */
	async function orders(folder: string, output = '', exit = 0): Promise<{ pipeline: vscode.TextDocument; testFile: vscode.TextDocument }> {
		const pipeline = await open(folder, 'orders.yaml', ORDERS);
		const testFile = await open(folder, 'orders_benthos_test.yaml', ORDERS_TESTS);
		fake(pipeline.uri.fsPath, output, exit);
		assert.ok(await waitFor(() => caseItems(testFile.uri).length === 3, 10_000), 'the test file is listed with its 3 cases');
		return { pipeline, testFile };
	}
	function fake(pipeline: string, output: string, exit = 0): void {
		fs.writeFileSync(`${pipeline}.out`, output);
		fs.writeFileSync(`${pipeline}.exit`, String(exit));
	}
	const verbose = (pipeline: string, result: 'succeeded' | 'failed') =>
		['  - typical order totals its items', '  - order with no items has zero total', '  - order with several items sums them', `Test '${pipeline}' ${result}`, ''].join('\n');

	suiteSetup(async () => {
		await vscode.extensions.getExtension(EXTENSION_ID)!.activate();
		// A run would open the Test Results panel, and a failure the peek view in the editor, which changes the
		// layout later suites see.
		await testing().update('automaticallyOpenTestResults', 'neverOpen', vscode.ConfigurationTarget.Global);
		await testing().update('automaticallyOpenPeekView', 'never', vscode.ConfigurationTarget.Global);
		const [cat, sleep] = [toolPath('cat'), toolPath('sleep')];
		process.env.PATH = (originalPath ?? '').split(path.delimiter)
			.filter((d) => d && !['rpk', 'redpanda-connect'].some((b) => fs.existsSync(path.join(d, b))))
			.join(path.delimiter);
		dir = makeTempDir('rpcn-unit-tests-');
		counter = path.join(dir, 'counter');
		events = path.join(dir, 'events');
		argvFile = path.join(dir, 'argv');
		cwdFile = path.join(dir, 'cwd');
		const test = [
			`echo "$*" >> '${argvFile}'`,
			`echo "start $last" >> '${events}'`,
			`if [ -f "$last.sleep" ]; then '${sleep}' "$('${cat}' "$last.sleep")"; fi`,
			`if [ -f "$last.out" ]; then '${cat}' "$last.out"; else echo "Test '$last' succeeded"; fi`,
			`echo "end $last" >> '${events}'`,
			`exit "$('${cat}' "$last.exit" 2>/dev/null || echo 0)"`,
		].join('\n');
		fakeBin = writeFakeBinary(dir, 'redpanda-connect', connectScript({ version: '4.112.0', ...fixtureBodies('4.112.0'), test, counterFile: counter, cwdCapture: cwdFile }));
		await config().update('binaryPath', fakeBin, vscode.ConfigurationTarget.Global);
		assert.ok(await waitFor(() => api().redpandaConnect.state.kind === 'ok'
			&& (api().redpandaConnect.state as { path: string }).path === fakeBin, 30_000));
	});

	suiteTeardown(async () => {
		await vscode.commands.executeCommand('workbench.action.closeAllEditors');
		process.env.PATH = originalPath;
		await config().update('binaryPath', undefined, vscode.ConfigurationTarget.Global);
		await testing().update('automaticallyOpenTestResults', undefined, vscode.ConfigurationTarget.Global);
		await testing().update('automaticallyOpenPeekView', undefined, vscode.ConfigurationTarget.Global);
		await vscode.commands.executeCommand('workbench.action.closePanel');
		fs.rmSync(dir, { recursive: true, force: true });
	});

	teardown(async () => {
		await vscode.commands.executeCommand('workbench.action.closeAllEditors');
	});

	test('LIST / INLINE: a test file with its cases at their lines, labelled by its path; a config with its own tests:', async () => {
		const { testFile } = await orders('list');
		const file = item(testFile.uri)!;
		assert.strictEqual(file.label, vscode.workspace.asRelativePath(testFile.uri));
		assert.deepStrictEqual(caseItems(testFile.uri).map((c) => [c.label, c.range!.start.line + 1]), [
			['typical order totals its items', 2], ['order with no items has zero total', 5], ['order with several items sums them', 8],
		]);
		assert.ok(caseItems(testFile.uri).every((c) => c.uri?.toString() === testFile.uri.toString()));
		const inline = await open('inline', 'own.yaml', `${ORDERS}tests:\n  - name: own case\n    input_batch: []\n`);
		assert.ok(await waitFor(() => caseItems(inline.uri).length === 1, 10_000), 'the config with its own tests: is listed');
		assert.strictEqual(caseItems(inline.uri)[0].range!.start.line + 1, 5);
		const plain = await open('inline', 'plain.yaml', ORDERS);
		const other = await open('inline', 'other.yaml', 'name: not a pipeline\ntests:\n  - name: a case of something else\n');
		await new Promise((r) => setTimeout(r, 500));
		assert.strictEqual(item(plain.uri), undefined, 'a config without tests: is not listed');
		assert.strictEqual(item(other.uri), undefined, 'a YAML with tests: that is no Redpanda Connect config is not listed');
	});

	test('FOLLOW: an added and a renamed case, a renamed and a deleted test file', async () => {
		const { testFile } = await orders('follow');
		const ids = caseItems(testFile.uri).map((c) => c.id);
		const edit = new vscode.WorkspaceEdit();
		edit.insert(testFile.uri, new vscode.Position(testFile.lineCount, 0), '  - name: a fourth case\n    input_batch: []\n');
		edit.replace(testFile.uri, new vscode.Range(1, 10, 1, 17), 'TYPICAL');
		assert.ok(await vscode.workspace.applyEdit(edit));
		assert.ok(await waitFor(() => caseItems(testFile.uri).length === 4, 10_000), 'the added case is listed');
		const after = caseItems(testFile.uri);
		assert.strictEqual(after[0].label, 'TYPICAL order totals its items');
		assert.notStrictEqual(after[0].id, ids[0], 'a renamed case is a new item');
		assert.deepStrictEqual(after.slice(1, 3).map((c) => c.id), ids.slice(1), 'the others keep their ids');
		await testFile.save();

		const renamed = vscode.Uri.file(path.join(path.dirname(testFile.uri.fsPath), 'other_benthos_test.yaml'));
		const rename = new vscode.WorkspaceEdit();
		rename.renameFile(testFile.uri, renamed);
		assert.ok(await vscode.workspace.applyEdit(rename));
		assert.ok(await waitFor(() => item(testFile.uri) === undefined && caseItems(renamed).length === 4, 10_000), 'the rename is followed');
		await vscode.commands.executeCommand('workbench.action.closeAllEditors');
		// No trash in the test machine's temp folder.
		const files = vscode.workspace.getConfiguration('files');
		await files.update('enableTrash', false, vscode.ConfigurationTarget.Global);
		try {
			const del = new vscode.WorkspaceEdit();
			del.deleteFile(renamed, { ignoreIfNotExists: true });
			assert.ok(await vscode.workspace.applyEdit(del));
		} finally {
			await files.update('enableTrash', undefined, vscode.ConfigurationTarget.Global);
		}
		assert.ok(await waitFor(() => item(renamed) === undefined, 10_000), 'the deleted file leaves the list');

	});

	test('PASS: Run on the file runs `test --verbose <pipeline>` once, in its folder, and passes each case with the run\'s duration', async () => {
		const { pipeline, testFile } = await orders('pass');
		fake(pipeline.uri.fsPath, verbose(pipeline.uri.fsPath, 'succeeded'));
		const runs = testRuns();
		const cwds = readCwdCapture(cwdFile).length;
		await tests().run([item(testFile.uri)!]);
		assert.strictEqual(testRuns(), runs + 1);
		assert.strictEqual(fs.readFileSync(argvFile, 'utf8').trim().split('\n').pop(), `test --verbose ${pipeline.uri.fsPath}`);
		assert.deepStrictEqual(readCwdCapture(cwdFile).slice(cwds), [['test', fs.realpathSync(path.dirname(pipeline.uri.fsPath))]], 'bug 67: the file\'s own folder');
		assert.deepStrictEqual(states(testFile.uri, LINES), ['passed', 'passed', 'passed'], shown(testFile.uri, LINES));
		assert.ok(LINES.every((l) => typeof tests().resultOf(testFile.uri, l)?.duration === 'number'));
	});

	test('FAIL / JSON_DIFF / PROBLEMS / EDITED / CLEARED: a wrong expected value fails that case with a diff and a Problem on its line, kept on edit, cleared by a passing run', async () => {
		const { pipeline, testFile } = await orders('fail');
		const p = pipeline.uri.fsPath;
		fake(p, `${verbose(p, 'failed')}\nFailures:\n\n--- ${p} ---\n\norder with several items sums them [line 8]:\nbatch 0 message 0: json_equals: JSON content mismatch\n{\n    "total": \x1b[0;33m11 => 12\x1b[0m\n}\n`, 1);
		await tests().run([item(testFile.uri)!]);
		assert.deepStrictEqual(states(testFile.uri, LINES), ['passed', 'passed', 'failed'], shown(testFile.uri, LINES));
		const failed = tests().resultOf(testFile.uri, 8)!;
		assert.deepStrictEqual([failed.message, failed.expected, failed.actual],
			['batch 0 message 0: json_equals: JSON content mismatch', '{\n    "total": 12\n}', '{\n    "total": 11\n}'], JSON.stringify(failed));
		assert.deepStrictEqual(problems(testFile.uri), [[8, 'error', 'batch 0 message 0: json_equals: JSON content mismatch']]);
		assert.deepStrictEqual(problems(pipeline.uri), []);
		const lint = vscode.languages.getDiagnostics(testFile.uri).filter((d) => d.source !== UNIT_TEST_SOURCE);
		assert.deepStrictEqual(lint.map((d) => d.source), [], 'no other source on the test file');

		// EDITED: an edit with no run keeps them.
		const edit = new vscode.WorkspaceEdit();
		edit.insert(testFile.uri, new vscode.Position(testFile.lineCount, 0), '# edited\n');
		assert.ok(await vscode.workspace.applyEdit(edit));
		await new Promise((r) => setTimeout(r, 500));
		assert.deepStrictEqual(problems(testFile.uri).length, 1, 'kept until the next run');

		// TEXT_ONLY: a bloblang condition; TEXT_DIFF: content_equals.
		fake(p, `${verbose(p, 'failed')}\nFailures:\n\n--- ${p} ---\n\ntypical order totals its items [line 2]:\nbatch 0 message 0: bloblang: bloblang expression was false\n\norder with no items has zero total [line 5]:\nbatch 0 message 0: content_equals: content mismatch\n  expected: nope\n  received: {"total":0}\n`, 1);
		await tests().run([item(testFile.uri)!]);
		assert.deepStrictEqual(states(testFile.uri, LINES), ['failed', 'failed', 'passed'], shown(testFile.uri, LINES));
		assert.deepStrictEqual(tests().resultOf(testFile.uri, 2), { state: 'failed', message: 'batch 0 message 0: bloblang: bloblang expression was false', duration: tests().resultOf(testFile.uri, 2)?.duration });
		const text = tests().resultOf(testFile.uri, 5)!;
		assert.deepStrictEqual([text.message, text.expected, text.actual], ['batch 0 message 0: content_equals: content mismatch', 'nope', '{"total":0}']);
		assert.deepStrictEqual(problems(testFile.uri).map((d) => d[0]), [2, 5], 'replaced by the new run\'s');

		// CLEARED
		fake(p, verbose(p, 'succeeded'));
		await tests().run([item(testFile.uri)!]);
		assert.deepStrictEqual(states(testFile.uri, LINES), ['passed', 'passed', 'passed'], shown(testFile.uri, LINES));
		assert.deepStrictEqual(problems(testFile.uri), [], 'a passing run clears them');
	});

	test('ONE_CASE: Run on one case runs its pipeline once and updates every case of it', async () => {
		const { pipeline, testFile } = await orders('one');
		fake(pipeline.uri.fsPath, verbose(pipeline.uri.fsPath, 'succeeded'));
		const runs = testRuns();
		await tests().run([caseItems(testFile.uri)[1]]);
		assert.strictEqual(testRuns(), runs + 1);
		assert.deepStrictEqual(states(testFile.uri, LINES), ['passed', 'passed', 'passed'], shown(testFile.uri, LINES));
	});

	test('RUN_ALL: two pipelines, one run each, one after another (through the Testing view\'s Run all)', async () => {
		const a = await orders('all-a');
		const b = await orders('all-b');
		fake(a.pipeline.uri.fsPath, verbose(a.pipeline.uri.fsPath, 'succeeded'));
		fake(b.pipeline.uri.fsPath, verbose(b.pipeline.uri.fsPath, 'succeeded'));
		fs.writeFileSync(`${a.pipeline.uri.fsPath}.sleep`, '0.5');
		fs.writeFileSync(events, '');
		const finished = new Promise<void>((resolve) => { const d = tests().onDidFinishRun(() => { d.dispose(); resolve(); }); });
		await vscode.commands.executeCommand('testing.runAll');
		await finished;
		const lines = fs.readFileSync(events, 'utf8').split('\n').filter(Boolean);
		const ofA = lines.filter((l) => l.endsWith(a.pipeline.uri.fsPath));
		const ofB = lines.filter((l) => l.endsWith(b.pipeline.uri.fsPath));
		assert.deepStrictEqual(ofA.map((l) => l.split(' ')[0]), ['start', 'end'], lines.join('\n'));
		assert.deepStrictEqual(ofB.map((l) => l.split(' ')[0]), ['start', 'end'], lines.join('\n'));
		const [startA, endA, startB, endB] = [lines.indexOf(ofA[0]), lines.indexOf(ofA[1]), lines.indexOf(ofB[0]), lines.indexOf(ofB[1])];
		assert.ok(endA < startB || endB < startA, `one after another: ${lines.join(' | ')}`);
		assert.deepStrictEqual(states(a.testFile.uri, LINES), ['passed', 'passed', 'passed'], shown(a.testFile.uri, LINES));
		assert.deepStrictEqual(states(b.testFile.uri, LINES), ['passed', 'passed', 'passed'], shown(b.testFile.uri, LINES));
	});

	test('NO_PIPELINE: a test file with no x.yaml beside it is listed; Run errors each case', async () => {
		const doc = await open('nopipe', 'x_benthos_test.yaml', ORDERS_TESTS);
		assert.ok(await waitFor(() => caseItems(doc.uri).length === 3, 10_000));
		const runs = testRuns();
		await tests().run([item(doc.uri)!]);
		assert.strictEqual(testRuns(), runs, 'nothing ran');
		assert.deepStrictEqual(states(doc.uri, LINES), ['errored', 'errored', 'errored'], shown(doc.uri, LINES));
		assert.strictEqual(tests().resultOf(doc.uri, 2)?.message, 'No pipeline x.yaml beside it.');
		assert.deepStrictEqual(problems(doc.uri), [[1, 'error', 'No pipeline x.yaml beside it.']]);
	});

	test('RUN_ERROR: a pipeline that does not load, a test file that does not parse, no result, a timeout: errored with the reason', async () => {
		const { pipeline, testFile } = await orders('error');
		const p = pipeline.uri.fsPath;
		fake(p, `  - typical order totals its items\nFailed to execute test target '${p}': test case 0 failed: processor resource 'missing' was not found\n`, 1);
		await tests().run([item(testFile.uri)!]);
		assert.deepStrictEqual(states(testFile.uri, LINES), ['errored', 'errored', 'errored'], shown(testFile.uri, LINES));
		// MISSING_RESOURCE: the reason and what to do; a Problem on the pipeline's line 1.
		assert.strictEqual(tests().resultOf(testFile.uri, 5)?.message,
			"processor resource 'missing' was not found\nAdd the resource, or pass its file (redpandaConnect.resourceFiles, or `orders.resources.yaml`).");
		assert.deepStrictEqual(problems(pipeline.uri), [[1, 'error', "processor resource 'missing' was not found"]]);
		assert.deepStrictEqual(problems(testFile.uri), []);

		// STALE_MOCK: the case at the 0-based index errored; the others skipped as not run; a Problem on its line.
		const mock = "failed to initialise processors '/pipeline/processors': mock for label 'gone_label' could not be applied as the label was not found in the test target file";
		fake(p, `  - typical order totals its items\n  - order with no items has zero total\nFailed to execute test target '${p}': test case 1 failed: ${mock}\n`, 1);
		await tests().run([item(testFile.uri)!]);
		assert.deepStrictEqual(states(testFile.uri, LINES), ['skipped', 'errored', 'skipped'], shown(testFile.uri, LINES));
		assert.strictEqual(tests().resultOf(testFile.uri, 5)?.message, `${mock}\nMock a label the pipeline has, or remove the mock.`);
		assert.strictEqual(tests().resultOf(testFile.uri, 2)?.message, 'Not run: case order with no items has zero total could not start.');
		assert.deepStrictEqual(problems(testFile.uri), [[5, 'error', mock]]);
		assert.deepStrictEqual(problems(pipeline.uri), [], 'the last run\'s Problems were replaced');

		fake(p, 'panic: something\n', 2);
		await tests().run([item(testFile.uri)!]);
		assert.strictEqual(tests().resultOf(testFile.uri, 2)?.message, 'Redpanda Connect exited with code 2: panic: something');

		const broken = await open('broken', 'b.yaml', ORDERS);
		const brokenTests = await open('broken', 'b_benthos_test.yaml', 'tests:\n  - name: x\n    input_batch: [\n');
		assert.ok(await waitFor(() => item(brokenTests.uri)?.error !== undefined, 10_000), 'the file item shows the parse error');
		fake(broken.uri.fsPath, `Failed to obtain test targets: failed to parse test definition from '${brokenTests.uri.fsPath}': yaml: line 3: did not find expected node content\n`, 1);
		await tests().run([item(brokenTests.uri)!]);
		assert.strictEqual(tests().resultOf(brokenTests.uri)?.state, 'errored');
		// PARSE: what went wrong, and a Problem on the line the binary names.
		assert.strictEqual(tests().resultOf(brokenTests.uri)?.message, 'The test file does not parse: yaml: line 3: did not find expected node content');
		assert.deepStrictEqual(problems(brokenTests.uri), [[3, 'error', 'The test file does not parse: yaml: line 3: did not find expected node content']]);
		fake(broken.uri.fsPath, 'Failed to obtain test targets: failed to parse test definition: no line here\n', 1);
		await tests().run([item(brokenTests.uri)!]);
		assert.deepStrictEqual(problems(brokenTests.uri).map((d) => d[0]), [1], 'no line in the text: line 1');

		// PARSE after a parse: a test file whose cases were listed, broken by an edit, errors each kept case.
		const { pipeline: was, testFile: wasTests } = await orders('broken-later');
		fake(was.uri.fsPath, verbose(was.uri.fsPath, 'succeeded'));
		await tests().run([item(wasTests.uri)!]);
		assert.deepStrictEqual(states(wasTests.uri, LINES), ['passed', 'passed', 'passed'], shown(wasTests.uri, LINES));
		const breakIt = new vscode.WorkspaceEdit();
		breakIt.insert(wasTests.uri, new vscode.Position(wasTests.lineCount, 0), '  - name: [\n');
		assert.ok(await vscode.workspace.applyEdit(breakIt));
		assert.ok(await waitFor(() => item(wasTests.uri)?.error !== undefined, 10_000), 'the edit broke it');
		assert.strictEqual(caseItems(wasTests.uri).length, 3, 'its last cases are kept');
		fake(was.uri.fsPath, `Failed to obtain test targets: failed to parse test definition from '${wasTests.uri.fsPath}': yaml: line 11: did not find expected node content\n`, 1);
		await tests().run([item(wasTests.uri)!]);
		assert.deepStrictEqual(states(wasTests.uri, LINES), ['errored', 'errored', 'errored'], shown(wasTests.uri, LINES));
		assert.strictEqual(tests().resultOf(wasTests.uri, 2)?.message, 'The test file does not parse: yaml: line 11: did not find expected node content');
		assert.deepStrictEqual(problems(wasTests.uri), [[11, 'error', 'The test file does not parse: yaml: line 11: did not find expected node content']]);

		// A timeout, on a controller of its own with a short one.
		const own = new PipelineTests({ binary: api().redpandaConnect, log: () => undefined, timeoutMs: 300, controllerId: 'redpandaConnect.tests.timeout' });
		try {
			fs.writeFileSync(`${p}.sleep`, '20');
			await own.discover();
			assert.ok(await waitFor(() => own.listedFiles().some((u) => u.toString() === testFile.uri.toString()), 10_000));
			const started = Date.now();
			await own.run([own.controller.items.get(testFile.uri.toString())!]);
			assert.ok(Date.now() - started < 10_000, 'the run was stopped');
			assert.strictEqual(own.resultOf(testFile.uri, 2)?.state, 'errored');
			assert.strictEqual(own.resultOf(testFile.uri, 2)?.message, 'No result after 0.3 s; stopped.');
		} finally {
			fs.rmSync(`${p}.sleep`, { force: true });
			own.dispose();
		}
	});

	test('UNSAVED: Run saves the test file and its pipeline first', async () => {
		const { pipeline, testFile } = await orders('unsaved');
		fake(pipeline.uri.fsPath, verbose(pipeline.uri.fsPath, 'succeeded'));
		const edit = new vscode.WorkspaceEdit();
		edit.insert(testFile.uri, new vscode.Position(0, 0), '# edited\n');
		edit.insert(pipeline.uri, new vscode.Position(0, 0), '# edited\n');
		assert.ok(await vscode.workspace.applyEdit(edit));
		assert.ok(testFile.isDirty && pipeline.isDirty);
		await tests().run([item(testFile.uri)!]);
		assert.ok(!testFile.isDirty && !pipeline.isDirty, 'both saved');
		assert.ok(fs.readFileSync(testFile.uri.fsPath, 'utf8').startsWith('# edited\n'));
		assert.ok(fs.readFileSync(pipeline.uri.fsPath, 'utf8').startsWith('# edited\n'));
		assert.deepStrictEqual(states(testFile.uri, LINES.map((l) => l + 1)), ['passed', 'passed', 'passed'], `the cases at their new lines: ${shown(testFile.uri, [...LINES, 3, 6, 9])} ${JSON.stringify(tests().resultOf(testFile.uri))} ${JSON.stringify(caseItems(testFile.uri).map((c) => c.id))}`);
	});

	test('CANCEL: Cancel during a run kills the process; its cases are skipped', async () => {
		const { pipeline, testFile } = await orders('cancel');
		fs.writeFileSync(`${pipeline.uri.fsPath}.sleep`, '30');
		fs.writeFileSync(events, '');
		const source = new vscode.CancellationTokenSource();
		const started = Date.now();
		const done = tests().run([item(testFile.uri)!], source.token);
		assert.ok(await waitFor(() => fs.readFileSync(events, 'utf8').includes('start '), 10_000), 'the binary started');
		source.cancel();
		await done;
		assert.ok(Date.now() - started < 15_000, 'the run ended without waiting for the binary');
		assert.deepStrictEqual(states(testFile.uri, LINES), ['skipped', 'skipped', 'skipped'], shown(testFile.uri, LINES));
		assert.ok(!fs.readFileSync(events, 'utf8').includes('end '), 'the process was killed before it ended');
		assert.deepStrictEqual([...problems(testFile.uri), ...problems(pipeline.uri)], [], 'no Problems for a cancelled run');
	});

	test('epic 9 story 2 CANCEL (runFile): Stop in the Testing view (the run\'s own token) kills the process of a run started through runFile; its cases are skipped', async () => {
		const { pipeline, testFile } = await orders('cancel-run-file');
		fs.writeFileSync(`${pipeline.uri.fsPath}.sleep`, '30');
		fs.writeFileSync(events, '');
		const started = Date.now();
		const done = tests().runFile(testFile.uri);
		assert.ok(await waitFor(() => fs.readFileSync(events, 'utf8').includes('start '), 10_000), 'the binary started');
		await vscode.commands.executeCommand('testing.cancelRun');
		assert.strictEqual(await done, true);
		assert.ok(Date.now() - started < 15_000, 'the run ended without waiting for the binary');
		assert.deepStrictEqual(states(testFile.uri, LINES), ['skipped', 'skipped', 'skipped'], shown(testFile.uri, LINES));
		assert.ok(!fs.readFileSync(events, 'utf8').includes('end '), 'the process was killed before it ended');
	});

	test('RUN_ERROR: no binary errors each case with what to do', async () => {
		const { testFile } = await orders('nobinary');
		await config().update('binaryPath', path.join(dir, 'no-such-binary'), vscode.ConfigurationTarget.Global);
		try {
			assert.ok(await waitFor(() => api().redpandaConnect.state.kind !== 'ok', 30_000));
			await tests().run([item(testFile.uri)!]);
			assert.deepStrictEqual(states(testFile.uri, LINES), ['errored', 'errored', 'errored'], shown(testFile.uri, LINES));
			assert.strictEqual(tests().resultOf(testFile.uri, 2)?.message, 'No usable Redpanda Connect binary: install rpk or redpanda-connect, or set redpandaConnect.binaryPath.');
			assert.deepStrictEqual(problems(testFile.uri), []);
		} finally {
			await config().update('binaryPath', fakeBin, vscode.ConfigurationTarget.Global);
			assert.ok(await waitFor(() => api().redpandaConnect.state.kind === 'ok', 30_000));
		}
	});

	// Story 9.5: New test file, as a lens on line 1 of a pipeline with no tests and as a command.
	suite('New test file (story 9.5)', () => {
		const lensesOf = async (uri: vscode.Uri) => ((await vscode.commands.executeCommand<vscode.CodeLens[]>('vscode.executeCodeLensProvider', uri)) ?? [])
			.filter((l) => l.command?.command === NEW_TEST_FILE_COMMAND);
		const hasLens = async (uri: vscode.Uri) => (await lensesOf(uri)).length > 0;
		const messages: string[] = [];
		let ui: ExtensionApi['testFileLens']['ui'];
		/** Opens a pipeline (detected) in a fresh folder. */
		async function pipelineIn(folder: string, name: string, text = ORDERS): Promise<vscode.TextDocument> {
			const doc = await open(folder, name, text);
			assert.ok(await waitFor(() => api().detection.isDetected(doc.uri), 10_000), `${name} is detected`);
			return doc;
		}
		const newTestFile = (uri?: vscode.Uri) => vscode.commands.executeCommand(NEW_TEST_FILE_COMMAND, ...(uri ? [uri] : []));
		const activePath = () => vscode.window.activeTextEditor?.document.uri.fsPath;

		suiteSetup(() => {
			ui = api().testFileLens.ui;
			api().testFileLens.ui = { info: (m) => messages.push(`info: ${m}`), error: (m) => messages.push(`error: ${m}`) };
		});
		suiteTeardown(() => {
			api().testFileLens.ui = ui;
		});
		setup(() => {
			messages.length = 0;
		});

		test('LENS / CREATE / GONE: the lens writes and opens the placeholder file, listed with 1 case; the lens goes, and comes back when the file is deleted', async () => {
			const pipeline = await pipelineIn('newfile', 'x.yaml');
			assert.ok(await waitForAsync(() => hasLens(pipeline.uri), 10_000), 'the lens on a pipeline with no tests');
			const [lens] = await lensesOf(pipeline.uri);
			let refreshes = 0;
			const counting = api().testFileLens.onDidChangeCodeLenses(() => refreshes++);
			assert.strictEqual(lens.command!.title, NEW_TEST_FILE_TITLE);
			assert.strictEqual(lens.range.start.line, 0);
			try {
			await vscode.commands.executeCommand(lens.command!.command, ...(lens.command!.arguments ?? []));
			const testFile = path.join(dir, 'newfile', 'x_benthos_test.yaml');
			assert.ok(await waitFor(() => refreshes > 0, 10_000), 'the lenses refresh after the create');
			assert.strictEqual(fs.readFileSync(testFile, 'utf8'), newTestFileText(PLACEHOLDER_CASE, PLACEHOLDER_COMMENTS));
			assert.strictEqual(activePath(), testFile, 'the test file is opened');
			const editor = vscode.window.activeTextEditor!;
			assert.strictEqual(editor.document.getText(editor.selection), 'describe what this checks', 'the placeholder name is selected');
			const uri = vscode.Uri.file(testFile);
			assert.ok(await waitFor(() => caseItems(uri).length === 1, 10_000), 'the Testing view lists the file with its 1 case');
			assert.strictEqual(caseItems(uri)[0].label, 'describe what this checks');
			assert.ok(await waitForAsync(async () => !(await hasLens(pipeline.uri)), 10_000), 'the lens is gone');
			assert.deepStrictEqual(messages, []);

			// The pipeline stays open; the test file's editor closes, then the file goes on disk (the watcher's delete).
			await vscode.window.showTextDocument(pipeline, { preview: false });
			await vscode.commands.executeCommand('workbench.action.closeOtherEditors');
			const before = refreshes;
			fs.rmSync(testFile);
			assert.ok(await waitFor(() => refreshes > before, 10_000), 'the lenses refresh after the delete');
			assert.ok(await hasLens(pipeline.uri), 'the lens comes back');
			} finally {
				counting.dispose();
			}
		});

		test('YML: a .yml pipeline gets a .yml test file', async () => {
			const pipeline = await pipelineIn('newyml', 'x.yml');
			await newTestFile(pipeline.uri);
			const testFile = path.join(dir, 'newyml', 'x_benthos_test.yml');
			assert.ok(fs.existsSync(testFile));
			assert.ok(!fs.existsSync(path.join(dir, 'newyml', 'x_benthos_test.yaml')));
			assert.strictEqual(activePath(), testFile);
		});

		test('EXISTS: no lens; the command opens the existing file and writes nothing', async () => {
			fs.mkdirSync(path.join(dir, 'newexists'), { recursive: true });
			const testFile = path.join(dir, 'newexists', 'orders_benthos_test.yaml');
			fs.writeFileSync(testFile, ORDERS_TESTS);
			const pipeline = await pipelineIn('newexists', 'orders.yaml');
			assert.strictEqual(await hasLens(pipeline.uri), false);
			await newTestFile();
			assert.strictEqual(activePath(), testFile);
			assert.strictEqual(fs.readFileSync(testFile, 'utf8'), ORDERS_TESTS);
			assert.deepStrictEqual(messages, []);

			// Its own tests: and a test file beside it: the test file wins (no lens; the command opens it).
			const both = await pipelineIn('newexists', 'both.yaml', `${ORDERS}tests:\n  - name: own case\n    input_batch: []\n`);
			const bothTests = path.join(dir, 'newexists', 'both_benthos_test.yaml');
			fs.writeFileSync(bothTests, ORDERS_TESTS);
			assert.strictEqual(await hasLens(both.uri), false);
			await newTestFile(both.uri);
			assert.strictEqual(activePath(), bothTests);
			assert.strictEqual(fs.readFileSync(bothTests, 'utf8'), ORDERS_TESTS);
			assert.deepStrictEqual(messages, []);
		});

		test('INLINE: a pipeline with its own tests: gets no lens; the command says why and writes nothing', async () => {
			const pipeline = await pipelineIn('newinline', 'own.yaml', `${ORDERS}tests:\n  - name: own case\n    input_batch: []\n`);
			assert.strictEqual(await hasLens(pipeline.uri), false);
			await newTestFile();
			assert.deepStrictEqual(messages, [`info: ${inlineTestsMessage('own.yaml')}`]);
			assert.ok(!fs.existsSync(path.join(dir, 'newinline', 'own_benthos_test.yaml')));
			assert.strictEqual(activePath(), pipeline.uri.fsPath);
		});

		test('NOT_PIPELINE: a test file, a .blobl, a YAML that is not a pipeline and an untitled file get no lens; the command needs a saved pipeline', async () => {
			const testFile = await open('newnot', 'a_benthos_test.yaml', ORDERS_TESTS);
			const blobl = await open('newnot', 'm.blobl', 'root = this\n');
			const other = await open('newnot', 'other.yaml', 'just: data\n');
			const untitled = await vscode.workspace.openTextDocument({ language: 'yaml', content: ORDERS });
			await vscode.window.showTextDocument(untitled);
			for (const doc of [testFile, blobl, other, untitled]) {
				assert.strictEqual(await hasLens(doc.uri), false, doc.uri.toString());
			}
			await newTestFile();
			for (const doc of [testFile, blobl, other]) {
				await newTestFile(doc.uri);
			}
			assert.deepStrictEqual(messages, Array(4).fill(`info: ${NEEDS_PIPELINE_MESSAGE}`));
			assert.deepStrictEqual(fs.readdirSync(path.join(dir, 'newnot')).sort(), ['a_benthos_test.yaml', 'm.blobl', 'other.yaml']);
		});

		test('write fails: an error naming the file, nothing opened', async function () {
			if (process.platform === 'win32' || process.getuid?.() === 0) {
				this.skip();
			}
			const pipeline = await pipelineIn('newfail', 'x.yaml');
			const folder = path.join(dir, 'newfail');
			fs.chmodSync(folder, 0o555);
			try {
				await newTestFile(pipeline.uri);
			} finally {
				fs.chmodSync(folder, 0o755);
			}
			assert.strictEqual(messages.length, 1, JSON.stringify(messages));
			assert.ok(messages[0].startsWith(`error: ${writeFailedMessage('x_benthos_test.yaml', '')}`), messages[0]);
			assert.ok(!fs.existsSync(path.join(folder, 'x_benthos_test.yaml')));
			assert.strictEqual(activePath(), pipeline.uri.fsPath);
		});

		test('PALETTE: offered only with a detected saved file active', () => {
			const pkg = vscode.extensions.getExtension(EXTENSION_ID)!.packageJSON as { contributes: { menus: { commandPalette: { command: string; when: string }[] } } };
			assert.deepStrictEqual(pkg.contributes.menus.commandPalette.filter((m) => m.command === NEW_TEST_FILE_COMMAND).map((m) => m.when),
				['redpandaConnect.activeEditorDetected && resourceScheme == file']);
		});
	});

	for (const ver of VERSIONS) {
		test(`PASS / FAIL with Redpanda Connect ${ver}: each case passed, then a wrong expected value fails that case only`, async function () {
			const bin = binaryOf(ver);
			try {
				fs.accessSync(bin, fs.constants.X_OK);
			} catch {
				const message = `no cached executable Redpanda Connect ${ver} at ${bin}: run scripts/spike/fetch-binaries.sh`;
				if (IN_CI) {
					assert.fail(message);
				}
				console.warn(`skipped: ${message}`);
				this.skip();
			}
			this.timeout(120_000);
			await config().update('binaryPath', bin, vscode.ConfigurationTarget.Global);
			try {
				assert.ok(await waitFor(() => {
					const state = api().redpandaConnect.state;
					return state.kind === 'ok' && state.path === bin && state.version === ver;
				}, 30_000), `the extension resolved ${bin}`);
				const fixtures = path.join(REPO_ROOT, 'test', 'corpus', 'fixtures');
				const failing = fs.readFileSync(path.join(fixtures, 'unit_tests_benthos_test.yaml'), 'utf8');
				const passing = failing.replace('"total": 12', '"total": 11').replace("content_equals: 'not this'", 'content_equals: \'{"order_id":4,"total":0}\'');
				const pipeline = await open(`real-${ver}`, 'unit_tests.yaml', fs.readFileSync(path.join(fixtures, 'unit_tests.yaml'), 'utf8'));
				const testFile = await open(`real-${ver}`, 'unit_tests_benthos_test.yaml', passing);
				assert.ok(await waitFor(() => caseItems(testFile.uri).length === 4 && caseItems(pipeline.uri).length === 1, 10_000));
				const lines = caseItems(testFile.uri).map((c) => c.range!.start.line + 1);
				await tests().run([item(testFile.uri)!]);
				assert.deepStrictEqual(states(testFile.uri, lines), ['passed', 'passed', 'passed', 'passed'], JSON.stringify(lines.map((l) => tests().resultOf(testFile.uri, l))));
				assert.strictEqual(tests().resultOf(pipeline.uri, caseItems(pipeline.uri)[0].range!.start.line + 1)?.state, 'skipped', 'its own tests: are not run beside a test file');

				const edit = new vscode.WorkspaceEdit();
				edit.replace(testFile.uri, new vscode.Range(0, 0, testFile.lineCount, 0), failing);
				assert.ok(await vscode.workspace.applyEdit(edit));
				await tests().run([item(testFile.uri)!]);
				assert.deepStrictEqual(states(testFile.uri, lines), ['passed', 'failed', 'passed', 'failed'], shown(testFile.uri, lines));
				// Story 9.3: the JSON mismatch as a diff naming total, the content mismatch as expected vs received.
				const json = tests().resultOf(testFile.uri, lines[1])!;
				assert.strictEqual(json.message, 'batch 0 message 0: json_equals: JSON content mismatch');
				assert.deepStrictEqual([JSON.parse(json.expected!), JSON.parse(json.actual!)], [{ order_id: 2, total: 12 }, { order_id: 2, total: 11 }], JSON.stringify(json));
				const content = tests().resultOf(testFile.uri, lines[3])!;
				assert.deepStrictEqual([content.expected, content.actual], ['not this', '{"order_id":4,"total":0}']);
				assert.deepStrictEqual(problems(testFile.uri), [
					[lines[1], 'error', 'batch 0 message 0: json_equals: JSON content mismatch'],
					[lines[3], 'error', 'batch 0 message 0: content_equals: content mismatch'],
				]);
				const back = new vscode.WorkspaceEdit();
				back.replace(testFile.uri, new vscode.Range(0, 0, testFile.lineCount, 0), passing);
				assert.ok(await vscode.workspace.applyEdit(back));
				await tests().run([item(testFile.uri)!]);
				assert.deepStrictEqual(states(testFile.uri, lines), ['passed', 'passed', 'passed', 'passed'], shown(testFile.uri, lines));
				assert.deepStrictEqual(problems(testFile.uri), [], 'the passing run cleared them');
			} finally {
				await config().update('binaryPath', fakeBin, vscode.ConfigurationTarget.Global);
				assert.ok(await waitFor(() => api().redpandaConnect.state.kind === 'ok' && (api().redpandaConnect.state as { path: string }).path === fakeBin, 30_000));
			}
		});

		test(`story 9.6 Add as test case with Redpanda Connect ${ver}: the sample's case is appended, listed, and Run passes it`, async function () {
			const bin = binaryOf(ver);
			try {
				fs.accessSync(bin, fs.constants.X_OK);
			} catch {
				const message = `no cached executable Redpanda Connect ${ver} at ${bin}: run scripts/spike/fetch-binaries.sh`;
				if (IN_CI) {
					assert.fail(message);
				}
				console.warn(`skipped: ${message}`);
				this.skip();
			}
			this.timeout(120_000);
			await config().update('binaryPath', bin, vscode.ConfigurationTarget.Global);
			try {
				assert.ok(await waitFor(() => {
					const state = api().redpandaConnect.state;
					return state.kind === 'ok' && state.path === bin && state.version === ver;
				}, 30_000), `the extension resolved ${bin}`);
				const pipeline = await open(`addcase-${ver}`, 'orders.yaml', [
					'input:',
					'  stdin: {}',
					'pipeline:',
					'  processors:',
					'    - label: shape',
					'      mapping: |',
					'        root.order_id = this.id',
					'        root.total = this.items.map_each(i -> i.qty * i.price).sum()',
					'    - mapping: root = content().string().uppercase()',
					'output:',
					'  drop: {}',
					'',
				].join('\n'));
				const testFile = await open(`addcase-${ver}`, 'orders_benthos_test.yaml', [
					'tests:',
					'  - name: typical order',
					'    target_processors: /pipeline/processors/0',
					'    input_batch:',
					'      - content: \'{"id":1,"items":[{"qty":2,"price":3}]}\'',
					'    output_batches:',
					'      - - json_equals: {"order_id": 1, "total": 6}',
					'',
				].join('\n'));
				assert.ok(await waitFor(() => api().detection.isDetected(pipeline.uri) && caseItems(testFile.uri).length === 1, 10_000));
				for (const [processorPath, name, content, expected] of [
					['pipeline.processors[0]', 'big order', '{"id":7,"items":[{"qty":2,"price":3.5},{"qty":1,"price":1}]}', 2],
					['pipeline.processors[1]', 'shout', 'hello', 3],
				] as const) {
					const handle = await api().bloblangPanels.show(pipeline.uri, processorPath);
					assert.ok(handle, processorPath);
					await handle.receive({ type: 'ready' });
					await handle.receive({ type: 'sampleAdded', name });
					await handle.receive({ type: 'inputEdited', content, meta: {} });
					await handle.receive({ type: 'run', content, meta: {} });
					const result = handle.posted.filter((m) => m.type === 'result').at(-1);
					assert.ok(result?.type === 'result' && result.result.kind === 'ok', JSON.stringify(result));
					await handle.receive({ type: 'addAsTestCaseRequested', resultId: result.id });
					assert.strictEqual(vscode.window.activeTextEditor?.document.uri.fsPath, testFile.uri.fsPath, 'the test file is opened');
					const editor = vscode.window.activeTextEditor!;
					assert.strictEqual(editor.document.getText(editor.selection), name, 'at the new case');
					assert.ok(await waitFor(() => caseItems(testFile.uri).length === expected, 10_000), `the Testing view lists ${expected} cases`);
				}
				assert.match(testFile.getText(), /content_equals: HELLO/, 'TEXT: a non-JSON output is content_equals');
				const lines = caseItems(testFile.uri).map((c) => c.range!.start.line + 1);
				// Run saves the test file (appended by an edit of its open document) first.
				await tests().run([item(testFile.uri)!]);
				assert.deepStrictEqual(states(testFile.uri, lines), ['passed', 'passed', 'passed'], shown(testFile.uri, lines));
			} finally {
				await config().update('binaryPath', fakeBin, vscode.ConfigurationTarget.Global);
				assert.ok(await waitFor(() => api().redpandaConnect.state.kind === 'ok' && (api().redpandaConnect.state as { path: string }).path === fakeBin, 30_000));
			}
		});
	}
});
