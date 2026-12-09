// Epic 9, story 1, in a real multi-root workspace: the Testing view lists the folders' test files and configs
// with their own `tests:` (a `findFiles` search per folder) and follows them on disk (the file watcher), with
// no editor open. The suite writes its files into folder A and B and removes them after, so the fixture on
// disk stays as committed (they are git-ignored should a run be aborted).
import * as assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { type ExtensionApi } from '../../../extension';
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
});
