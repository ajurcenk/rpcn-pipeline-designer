import * as assert from 'assert';
import * as path from 'path';
import * as vscode from 'vscode';
import { workingDirectoryFor } from '../../../adapters/vscode/workingDirectory';

const W = path.resolve('/ws');

suite('adapters/vscode workingDirectoryFor (bug 67)', () => {
	test('a file below its workspace folder (W/flows/p.yaml) runs in the folder root, not its own folder', () => {
		const folder: vscode.WorkspaceFolder = { uri: vscode.Uri.file(W), name: 'ws', index: 0 };
		const file = vscode.Uri.file(path.join(W, 'flows', 'p.yaml'));
		assert.strictEqual(workingDirectoryFor(file, (u) => (u.fsPath.startsWith(W + path.sep) ? folder : undefined)), W);
	});

	test('a file in no workspace folder runs in its own folder', () => {
		const file = vscode.Uri.file(path.resolve('/elsewhere/flows/p.yaml'));
		assert.strictEqual(workingDirectoryFor(file, () => undefined), path.resolve('/elsewhere/flows'));
	});
});
