import * as assert from 'assert';
import * as path from 'path';
import { chooseStageNote, noteName, noteOfFile, stageOfNote, stageOfPipeline } from '../../../adapters/vscode/assistantStage';
import { readyNote, testReport } from '../../helpers/fakeAssistantHost';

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

	test('story 13: an attached pipeline\'s ticks come from its own files: Author when it exists, Design for a ready note beside it, Test for a pass', () => {
		const pipeline = path.join(A, 'flows', 'a.yaml');
		const note = path.join(A, 'flows', 'a.design.md');
		const report = path.join(A, 'flows', 'a.test-report.md');
		const texts = new Map<string, string>();
		const read = (f: string) => texts.get(f) ?? null;
		// HAND_WRITTEN: the pipeline alone.
		files.add(pipeline);
		assert.deepStrictEqual(stageOfPipeline(pipeline, read, exists), { design: false, author: true, test: false });
		// A draft note: no Design tick; a ready one: Design ✓ (NOTE_EXISTS).
		files.add(note);
		texts.set(note, readyNote('a', 'draft'));
		assert.deepStrictEqual(stageOfPipeline(pipeline, read, exists), { design: false, author: true, test: false });
		texts.set(note, readyNote('a'));
		assert.deepStrictEqual(stageOfPipeline(pipeline, read, exists), { design: true, author: true, test: false });
		// The report's verdict: fail no tick, pass Test ✓.
		texts.set(report, testReport('fail', [], 'ready', 'a'));
		assert.strictEqual(stageOfPipeline(pipeline, read, exists).test, false);
		texts.set(report, testReport('pass', [], 'ready', 'a'));
		assert.deepStrictEqual(stageOfPipeline(pipeline, read, exists), { design: true, author: true, test: true });
		// A .yml pipeline's note and report, by the same name; a pipeline gone: no Author.
		const yml = path.join(A, 'b.yml');
		assert.deepStrictEqual(stageOfPipeline(yml, read, exists), { design: false, author: false, test: false });
		files.add(yml);
		files.add(path.join(A, 'b.design.md'));
		texts.set(path.join(A, 'b.design.md'), readyNote('b'));
		texts.set(path.join(A, 'b.test-report.md'), testReport('pass', [], 'ready', 'b'));
		assert.deepStrictEqual(stageOfPipeline(yml, read, exists), { design: true, author: true, test: true });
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
