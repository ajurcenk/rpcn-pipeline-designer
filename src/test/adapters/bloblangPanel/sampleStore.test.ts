// The samples file's rename (ticket 4.17): the case-only predicate, and the caches after a move that
// did not happen.
import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as vscode from 'vscode';
import { caseOnlyRename, isPanelSamplesText, SampleStore } from '../../../adapters/bloblangPanel/sampleStore';

suite('adapters/bloblangPanel sampleStore: rename (4.17)', () => {
	test('caseOnlyRename: only a change of case is one', () => {
		const u = (p: string) => vscode.Uri.file(p);
		assert.strictEqual(caseOnlyRename(u('/d/orders.mapping-samples.json'), u('/d/Orders.mapping-samples.json')), true);
		assert.strictEqual(caseOnlyRename(u('/d/orders.mapping-samples.json'), u('/D/ORDERS.MAPPING-SAMPLES.JSON')), true);
		assert.strictEqual(caseOnlyRename(u('/d/orders.mapping-samples.json'), u('/d/orders.mapping-samples.json')), false, 'the same path');
		assert.strictEqual(caseOnlyRename(u('/d/orders.mapping-samples.json'), u('/d/orders2.mapping-samples.json')), false);
	});

	test('EXISTS: the target samples file is left, and reading it is no outside edit', async () => {
		const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rpcn-samples-'));
		const store = new SampleStore(() => undefined);
		try {
			const file = (name: string, label: string) => fs.writeFileSync(path.join(dir, name),
				JSON.stringify({ version: 1, mappings: [{ label, selected: null, samples: [{ name: 's', content: '', meta: {} }] }] }));
			file('a.mapping-samples.json', 'mine');
			file('b.mapping-samples.json', 'theirs');
			fs.writeFileSync(path.join(dir, 'b.yaml'), 'input: {}\n');
			const a = vscode.Uri.file(path.join(dir, 'a.yaml'));
			const b = vscode.Uri.file(path.join(dir, 'b.yaml'));
			assert.strictEqual((await store.read(a)).kind, 'ok');
			const changed: string[] = [];
			store.onDidChange((config) => changed.push(config.toString()));
			store.rekey(a, b);
			assert.strictEqual(await store.moveFile(a, b), 'exists');
			const state = await store.read(b);
			assert.ok(state.kind === 'ok' && state.file?.mappings[0].label === 'theirs');
			assert.deepStrictEqual(changed, [], 'not an outside edit');
			assert.ok(fs.existsSync(path.join(dir, 'a.mapping-samples.json')), 'the old one is left');
		} finally {
			store.dispose();
			fs.rmSync(dir, { recursive: true, force: true });
		}
	});
});

suite('adapters/bloblangPanel sampleStore: the new name (story 73)', () => {
	const entry = (label: string, ...names: string[]) => ({ label, selected: names[0] ?? null, samples: names.map((name) => ({ name, content: '', meta: {} })) });

	test('isPanelSamplesText: the panel\'s format, not samples@1 or anything else', () => {
		assert.strictEqual(isPanelSamplesText(JSON.stringify({ version: 1, mappings: [] })), true);
		assert.strictEqual(isPanelSamplesText(JSON.stringify({ version: 2 })), true, 'a panel file it can\'t read is still the panel\'s');
		assert.strictEqual(isPanelSamplesText(JSON.stringify({ format: 'samples@1', pipeline: 'p', mappings: {} })), false);
		assert.strictEqual(isPanelSamplesText('['), false);
		assert.strictEqual(isPanelSamplesText('[]'), false);
	});

	test('MIGRATE + SAMPLES_AT1: an old panel file moves once on the first read, with no outside edit; a samples@1 one stays', async () => {
		const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rpcn-samples-'));
		const lines: string[] = [];
		const store = new SampleStore((line) => lines.push(line));
		try {
			const old = JSON.stringify({ version: 1, mappings: [entry('shape', 'a')] });
			fs.writeFileSync(path.join(dir, 'p.samples.json'), old);
			const p = vscode.Uri.file(path.join(dir, 'p.yaml'));
			const changed: string[] = [];
			store.onDidChange((config) => changed.push(config.toString()));
			const state = await store.read(p);
			assert.ok(state.kind === 'ok' && state.file?.mappings[0].label === 'shape', JSON.stringify(state));
			assert.strictEqual(fs.readFileSync(path.join(dir, 'p.mapping-samples.json'), 'utf8'), old, 'moved as it was');
			assert.ok(!fs.existsSync(path.join(dir, 'p.samples.json')));
			assert.deepStrictEqual(lines, ['Samples: moved p.samples.json to p.mapping-samples.json.']);
			await store.read(p);
			assert.deepStrictEqual(changed, [], 'the move is no outside edit');

			const at1 = JSON.stringify({ format: 'samples@1', pipeline: 'q', mappings: {} });
			fs.writeFileSync(path.join(dir, 'q.samples.json'), at1);
			assert.deepStrictEqual(await store.read(vscode.Uri.file(path.join(dir, 'q.yaml'))), { kind: 'ok', file: undefined });
			assert.strictEqual(fs.readFileSync(path.join(dir, 'q.samples.json'), 'utf8'), at1);
			assert.ok(!fs.existsSync(path.join(dir, 'q.mapping-samples.json')));
		} finally {
			store.dispose();
			fs.rmSync(dir, { recursive: true, force: true });
		}
	});

	test('story 73 RENAME (review): a config renamed before its old panel file was read: the samples follow to the new name', async () => {
		const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rpcn-samples-'));
		const store = new SampleStore(() => undefined);
		try {
			const old = JSON.stringify({ version: 1, mappings: [entry('shape', 'a')] });
			fs.writeFileSync(path.join(dir, 'p.samples.json'), old);
			fs.writeFileSync(path.join(dir, 'q.yaml'), '');
			const p = vscode.Uri.file(path.join(dir, 'p.yaml'));
			const q = vscode.Uri.file(path.join(dir, 'q.yaml'));
			assert.strictEqual(await store.moveFile(p, q), 'moved');
			assert.strictEqual(fs.readFileSync(path.join(dir, 'q.mapping-samples.json'), 'utf8'), old);
			assert.ok(!fs.existsSync(path.join(dir, 'p.samples.json')) && !fs.existsSync(path.join(dir, 'p.mapping-samples.json')));
		} finally {
			store.dispose();
			fs.rmSync(dir, { recursive: true, force: true });
		}
	});

	test('append: several entries in one write; names suffixed; selected kept; an unreadable file is never written', async () => {
		const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rpcn-samples-'));
		const store = new SampleStore(() => undefined);
		try {
			const file = path.join(dir, 'p.mapping-samples.json');
			fs.writeFileSync(file, JSON.stringify({ version: 1, mappings: [entry('shape', 'a')] }));
			const p = vscode.Uri.file(path.join(dir, 'p.yaml'));
			const writes: string[] = [];
			store.onDidWrite((config) => writes.push(config.toString()));
			const outcome = await store.append(p, [
				{ ref: { label: 'shape', path: 'pipeline.processors[0]' }, samples: [{ name: 'a', content: '1' }, { name: 'b', content: '2' }] },
				{ ref: { path: 'pipeline.processors[1]' }, samples: [{ name: 'a', content: '3' }] },
			]);
			assert.deepStrictEqual(outcome, { kind: 'written', added: [['a 2', 'b'], ['a']] });
			assert.deepStrictEqual(writes, [p.toString()], 'one write');
			assert.deepStrictEqual(JSON.parse(fs.readFileSync(file, 'utf8')).mappings, [
				{ label: 'shape', selected: 'a', samples: [{ name: 'a', content: '', meta: {} }, { name: 'a 2', content: '1', meta: {} }, { name: 'b', content: '2', meta: {} }] },
				{ path: 'pipeline.processors[1]', selected: null, samples: [{ name: 'a', content: '3', meta: {} }] },
			]);
			fs.writeFileSync(file, '{');
			const refused = await store.append(p, [{ ref: { label: 'shape', path: '' }, samples: [{ name: 'x', content: '' }] }]);
			assert.strictEqual(refused.kind, 'unreadable');
			assert.strictEqual(fs.readFileSync(file, 'utf8'), '{');
		} finally {
			store.dispose();
			fs.rmSync(dir, { recursive: true, force: true });
		}
	});
});
