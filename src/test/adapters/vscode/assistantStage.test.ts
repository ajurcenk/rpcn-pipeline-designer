import * as assert from 'assert';
import * as path from 'path';
import { chooseStageNote, noteName, noteOfFile, stageOfNote } from '../../../adapters/vscode/assistantStage';
import { testReport } from '../../helpers/fakeAssistantHost';

// Story 6 (the Design stage, complete): the stage from the files: which note sets it, and its ticks.
suite('assistant stage from the files (story 6)', () => {
	const A = path.join('/w', 'a');
	const B = path.join('/w', 'b');
	const files = new Set<string>();
	const exists = (f: string) => files.has(f);

	setup(() => files.clear());

	test('the most recently modified note; equal times: the first by path', () => {
		const notes = [{ file: path.join(A, 'x.design.md'), mtimeMs: 1 }, { file: path.join(A, 'y.design.md'), mtimeMs: 5 }, { file: path.join(A, 'z.design.md'), mtimeMs: 5 }];
		assert.strictEqual(chooseStageNote([{ folder: A, notes }], undefined), path.join(A, 'y.design.md'));
		assert.strictEqual(chooseStageNote([{ folder: A, notes: [] }], undefined), undefined);
	});

	test('multi-root: the first folder that holds a note, even when a later one\'s is newer; the active editor\'s note wins in any folder', () => {
		const folders = [
			{ folder: A, notes: [] },
			{ folder: B, notes: [{ file: path.join(B, 'old.design.md'), mtimeMs: 1 }] },
			{ folder: path.join('/w', 'c'), notes: [{ file: path.join('/w', 'c', 'new.design.md'), mtimeMs: 9 }] },
		];
		assert.strictEqual(chooseStageNote(folders, undefined), path.join(B, 'old.design.md'));
		assert.strictEqual(chooseStageNote(folders, path.join('/w', 'c', 'new.design.md')), path.join('/w', 'c', 'new.design.md'));
		assert.strictEqual(chooseStageNote(folders, path.join('/elsewhere', 'n.design.md')), path.join(B, 'old.design.md'), 'an active note outside every folder does not count');
	});

	test('the note a file belongs to: itself; a pipeline\'s file: its <name>.design.md beside it, when it exists', () => {
		const note = path.join(A, 'orders.design.md');
		assert.strictEqual(noteOfFile(note, exists), undefined, 'gone');
		files.add(note);
		assert.strictEqual(noteOfFile(note, exists), note);
		for (const f of ['orders.yaml', 'orders.yml', 'orders.test-report.md', 'orders.resources.yaml', 'orders.env.example', 'orders.blobl']) {
			assert.strictEqual(noteOfFile(path.join(A, f), exists), note, f);
		}
		assert.strictEqual(noteOfFile(path.join(A, 'other.yaml'), exists), undefined);
		assert.strictEqual(noteOfFile(path.join(A, 'orders.json'), exists), undefined);
		assert.strictEqual(noteOfFile(path.join(B, 'orders.yaml'), exists), undefined, 'not beside it');
		assert.strictEqual(noteName(note), 'orders');
	});

	test('the ticks: Design when ready, Author when its .yaml exists, Test (story 9) when its test report\'s verdict is pass', () => {
		const note = path.join(A, 'orders.design.md');
		const report = path.join(A, 'orders.test-report.md');
		const ready = '---\nstatus: ready\n---\n';
		const draft = '---\nstatus: draft\n---\n';
		const read = (verdict: string | null) => (file: string) => (file === note ? draft : file === report && verdict !== null ? testReport(verdict, [], 'ready', 'orders') : null);
		assert.deepStrictEqual(stageOfNote(note, () => ready, exists), { design: true, author: false, test: false });
		files.add(path.join(A, 'orders.yaml'));
		files.add(report);
		assert.deepStrictEqual(stageOfNote(note, read('pass'), exists), { design: false, author: true, test: true });
		assert.deepStrictEqual(stageOfNote(note, read('fail'), exists), { design: false, author: true, test: false }, 'a failing report: no Test ✓');
		assert.deepStrictEqual(stageOfNote(note, (file) => (file === note ? draft : '# no verdict\n'), exists), { design: false, author: true, test: false }, 'no verdict');
		assert.deepStrictEqual(stageOfNote(note, read(null), exists).test, false, 'no report');
		assert.deepStrictEqual(stageOfNote(note, () => null, exists), { design: false, author: false, test: false }, 'no note: nothing');
	});
});
