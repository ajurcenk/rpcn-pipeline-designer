// Epic 9, story 1, in a real multi-root workspace: the Testing view lists the folders' test files and configs
// with their own `tests:` (a `findFiles` search per folder) and follows them on disk (the file watcher), with
// no editor open. The suite writes its files into folder A and B and removes them after, so the fixture on
// disk stays as committed (they are git-ignored should a run be aborted).
import * as assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { type ExtensionApi } from '../../../extension';
import { PipelineTests, UNIT_TEST_SOURCE } from '../../../adapters/tests/pipelineTests';
import type { UnitTestRun } from '../../../adapters/redpandaConnect/unitTests';
import { REPO_ROOT } from '../../helpers/fakeBinary';
import { EXTENSION_ID, waitFor } from '../../integration/helpers';

const FIXTURE = path.join(REPO_ROOT, 'test', 'multiroot');
const TESTS = 'tests:\n  - name: one\n    input_batch: []\n  - name: two\n    input_batch: []\n';

suite('Pipeline test cases in the folders (integration, epic 9 story 1)', function () {
	this.timeout(60_000);
	const api = () => vscode.extensions.getExtension<ExtensionApi>(EXTENSION_ID)!.exports;
	const tests = () => api().pipelineTests;
	const written: string[] = [];
	const write = (folder: 'a' | 'b', name: string, text: string) => {
		const file = path.join(FIXTURE, folder, name);
		fs.writeFileSync(file, text);
		written.push(file);
		return vscode.Uri.file(file);
	};
	const childCount = (uri: vscode.Uri) => tests().controller.items.get(uri.toString())?.children.size;

	suiteSetup(async () => {
		await vscode.extensions.getExtension(EXTENSION_ID)!.activate();
	});

	suiteTeardown(() => {
		for (const file of written) {
			fs.rmSync(file, { force: true });
		}
	});

	test('LIST / INLINE: the folders\' test files and configs with tests:, labelled with their folder, found with no editor open', async () => {
		const testFile = write('a', 'unit9_benthos_test.yaml', TESTS);
		const inline = write('b', 'unit9_inline.yaml', `pipeline:\n  processors: []\n${TESTS}`);
		await tests().discover(true);
		assert.strictEqual(childCount(testFile), 2);
		assert.strictEqual(childCount(inline), 2);
		assert.strictEqual(tests().controller.items.get(testFile.toString())!.label, 'a/unit9_benthos_test.yaml');
		assert.ok(!tests().listedFiles().some((u) => u.fsPath === path.join(FIXTURE, 'a', 'pipe.yaml')), 'a config without tests: is not listed');
	});

	test('FOLLOW: a test file created, changed and deleted on disk', async () => {
		const file = write('b', 'unit9_follow_benthos_test.yml', TESTS);
		assert.ok(await waitFor(() => childCount(file) === 2, 15_000), 'created');
		fs.writeFileSync(file.fsPath, `${TESTS}  - name: three\n    input_batch: []\n`);
		assert.ok(await waitFor(() => childCount(file) === 3, 15_000), 'changed');
		fs.rmSync(file.fsPath);
		assert.ok(await waitFor(() => childCount(file) === undefined, 15_000), 'deleted');
	});

	test('epic 9 story 3 PROBLEMS on delete: a pipeline\'s unit-test Problems go when its test file or its pipeline is deleted on disk', async () => {
		const problems = (uri: vscode.Uri) => vscode.languages.getDiagnostics(uri).filter((d) => d.source === UNIT_TEST_SOURCE).length;
		// A controller of its own with a fake run (no binary in this run): the output names what each round needs.
		let output = '';
		const run = async (): Promise<UnitTestRun> => ({ kind: 'exited', exitCode: 1, output });
		const state = { kind: 'ok', path: 'fake', version: '4.112.0', invocation: ['fake'] } as const;
		const own = new PipelineTests({
			binary: { state, refresh: async () => state, showBinaryWarning: () => false },
			log: () => undefined, run, controllerId: 'redpandaConnect.tests.multiroot',
		});
		try {
			for (const gone of ['pipeline', 'testFile'] as const) {
				const pipeline = write('a', `unit9del_${gone}.yaml`, 'pipeline:\n  processors:\n    - mapping: root = this\n');
				const testFile = write('a', `unit9del_${gone}_benthos_test.yaml`, TESTS);
				output = gone === 'pipeline'
					? `Test '${pipeline.fsPath}' failed\n\nFailures:\n\n--- ${pipeline.fsPath} ---\n\none [line 2]:\nbatch 0 message 0: bloblang: bloblang expression was false\n`
					: `Failed to execute test target '${pipeline.fsPath}': test case 0 failed: processor resource 'missing' was not found\n`;
				await own.discover(true);
				assert.ok(await waitFor(() => own.controller.items.get(testFile.toString())?.children.size === 2, 15_000));
				await own.run([own.controller.items.get(testFile.toString())!]);
				const holder = gone === 'pipeline' ? testFile : pipeline;
				assert.strictEqual(problems(holder), 1, `a Problem in ${path.basename(holder.fsPath)}`);
				fs.rmSync((gone === 'pipeline' ? pipeline : testFile).fsPath);
				assert.ok(await waitFor(() => problems(holder) === 0, 15_000), `gone with the ${gone}`);
			}
		} finally {
			own.dispose();
		}
	});
});
