import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as vscode from 'vscode';
import { parse } from 'yaml';
import {
	BloblangPanels, LABEL_EDIT_FAILED, NO_MAPPING_AT_CURSOR, NO_TEST_CASE_RUN, PICK_IMPORTER_PLACEHOLDER, PICK_PIPELINE_PLACEHOLDER, testFileNotExtended, type MappingTestRunner,
} from '../../../adapters/bloblangPanel/panels';
import { testCasesOf } from '../../../core/testCases';
import { writeFailedMessage } from '../../../adapters/vscode/testFileLens';
import type { BloblImporter } from '../../../adapters/vscode/bloblImporters';
import type { BloblangHostMessage } from '../../../shared/bloblangProtocol';
import { FakePanelSource, fakeDocument, fakeEditor } from '../../helpers/fakePanelSource';

// Story 55 (story 50 group B): the Bloblang test panel registry driven through a fake
// `BloblangPanelsSource`, with no real panel, editor or tab: Test mapping with no mapping at the
// cursor, a second open that reveals, and a panel following its file's tab close and rename.

const CONFIG = [
	'input:',
	'  stdin: {}',
	'pipeline:',
	'  processors:',
	'    - mapping: root = this',
	'output:',
	'  drop: {}',
	'',
].join('\n');
const PROCESSOR = 'pipeline.processors[0]';

suite('adapters/bloblangPanel BloblangPanels through a fake Source (story 55)', () => {
	let fake: FakePanelSource;
	let panels: BloblangPanels;
	let shown: { readonly message: string; readonly kind: string | undefined }[];
	let dir: string;

	setup(() => {
		fake = new FakePanelSource();
		shown = [];
		// Only the samples store touches the disk (its files sit beside the config): a scratch folder.
		dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rpcn-bloblang-panels-'));
		panels = new BloblangPanels({
			extensionUri: vscode.Uri.file('/fake/extension'),
			log: () => undefined,
			binary: { state: { kind: 'missing' }, onDidChange: () => ({ dispose: () => undefined }) },
			actions: undefined,
			storageDir: dir,
			detection: { isDetected: () => true },
			showMessage: (message, kind) => shown.push({ message, kind }),
			source: fake.bloblang,
		});
	});

	teardown(() => {
		panels.dispose();
		fake.dispose();
		fs.rmSync(dir, { recursive: true, force: true });
	});

	/** An open config `name` in the fake's documents, with a text tab in column One. */
	const config = (name: string) => {
		const uri = vscode.Uri.file(path.join(dir, name));
		fake.textDocuments.push(fakeDocument(uri, CONFIG));
		const tab = fake.tabGroups.all[0].addText(uri);
		return { uri, tab };
	};

	test('Test mapping with no editor shows NO_MAPPING_AT_CURSOR and opens nothing', async () => {
		assert.strictEqual(await panels.testMapping(), undefined);
		assert.deepStrictEqual(shown, [{ message: NO_MAPPING_AT_CURSOR, kind: 'info' }]);
		assert.strictEqual(fake.created.length, 0);
	});

	test('a second open of the same processor reveals its panel', async () => {
		const { uri } = config('a.yaml');
		const first = await panels.show(uri, PROCESSOR);
		assert.ok(first);
		assert.strictEqual(fake.created.length, 1);
		assert.strictEqual(first.panel, fake.created[0]);
		assert.strictEqual(panels.panelFor(uri, PROCESSOR), first);
		const second = await panels.testMapping(uri, PROCESSOR);
		assert.strictEqual(second, first);
		assert.strictEqual(fake.created.length, 1, 'no second panel');
		assert.deepStrictEqual(fake.created[0].reveals.at(-1), { column: undefined, preserveFocus: true });
	});

	test('closing the file\'s last text tab closes its panel', async () => {
		const { uri, tab } = config('a.yaml');
		await panels.show(uri, PROCESSOR);
		fake.tabGroups.all[0].remove(tab);
		fake.tabsClosed([tab]);
		assert.strictEqual(fake.created[0].disposed, true);
		assert.strictEqual(panels.panelFor(uri, PROCESSOR), undefined);
		assert.strictEqual(panels.size, 0);
	});

	test('a will/did rename moves the panel to the new file', async () => {
		const { uri, tab } = config('a.yaml');
		const handle = await panels.show(uri, PROCESSOR);
		const to = vscode.Uri.file(path.join(dir, 'b.yaml'));
		fake.files.add(uri.toString());
		// The tab moves with the file, as VS Code's does.
		fake.tabGroups.all[0].remove(tab);
		fake.tabGroups.all[0].addText(to);
		await fake.rename(uri, to);
		assert.strictEqual(handle?.uri.toString(), to.toString());
		assert.strictEqual(panels.panelFor(to, PROCESSOR), handle);
		assert.strictEqual(panels.panelFor(uri, PROCESSOR), undefined);
		assert.strictEqual(fake.created[0].disposed, false);
		assert.strictEqual(fake.created[0].title, 'Bloblang: pipeline.processors[0]');
	});
});

// Story 68: Test mapping on a `.blobl` file, through the fake Source with the importer finder, the
// quick pick and the test run replaced by seams.
suite('adapters/bloblangPanel BloblangPanels on a .blobl file (story 68)', () => {
	const BLOBL = 'root.a = this.a\nroot.b = 1\n';
	const IMPORTING = CONFIG.replace('    - mapping: root = this', '    - label: clean\n      mapping: \'from "./m.blobl"\'');
	let fake: FakePanelSource;
	let panels: BloblangPanels;
	let dir: string;
	let logs: string[];
	let importers: BloblImporter[];
	let picks: (readonly BloblImporter[])[];
	let placeholders: string[];
	let pick: (list: readonly BloblImporter[]) => BloblImporter | undefined;
	let runs: { kind: string; source: string; content: string; cwd: string | undefined; located: unknown }[];
	let blobl: { uri: vscode.Uri; text: string; doc: vscode.TextDocument };

	setup(() => {
		fake = new FakePanelSource();
		logs = [];
		importers = [];
		picks = [];
		placeholders = [];
		pick = () => undefined;
		runs = [];
		dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rpcn-bloblang-blobl-'));
		const run: MappingTestRunner = (_state, kind, source, content, _meta, _storage, deps) => {
			runs.push({ kind, source, content, cwd: deps.cwd, located: deps.locate?.(2, 3) });
			return Promise.resolve({ result: { kind: 'ok', content, meta: {}, changes: { fields: [], meta: [] } } as never, durationMs: 1, binary: 'fake' });
		};
		panels = new BloblangPanels({
			extensionUri: vscode.Uri.file('/fake/extension'),
			log: (line) => logs.push(line),
			binary: { state: { kind: 'ok', path: '/bin/rc', version: '4.112.0', invocation: ['/bin/rc'] }, onDidChange: () => ({ dispose: () => undefined }) },
			actions: undefined,
			storageDir: dir,
			detection: { isDetected: (uri) => !uri.toString().endsWith('.blobl') },
			showMessage: () => undefined,
			source: fake.bloblang,
			run,
			findImporters: () => Promise.resolve(importers),
			pickImporter: (list, placeHolder) => {
				picks.push(list);
				placeholders.push(placeHolder);
				return Promise.resolve(pick(list));
			},
		});
		// The .blobl, open with a text tab; its text can change.
		const uri = vscode.Uri.file(path.join(dir, 'm.blobl'));
		blobl = { uri, text: BLOBL, doc: undefined as unknown as vscode.TextDocument };
		const holder = blobl;
		blobl.doc = { uri, version: 1, isDirty: false, isUntitled: false, languageId: 'bloblang', getText: () => holder.text } as unknown as vscode.TextDocument;
		fake.textDocuments.push(blobl.doc);
		fake.tabGroups.all[0].addText(uri);
	});

	teardown(() => {
		panels.dispose();
		fake.dispose();
		fs.rmSync(dir, { recursive: true, force: true });
	});

	/** A config `name` on disk only: the fake's `openTextDocument` opens it (in the background, no tab). */
	const closedConfig = (name: string, text = IMPORTING) => {
		const uri = vscode.Uri.file(path.join(dir, name));
		const workspace = fake.workspace as { openTextDocument: (u?: unknown) => Promise<vscode.TextDocument> };
		const open = workspace.openTextDocument;
		workspace.openTextDocument = (u?: unknown) => {
			if (u instanceof vscode.Uri && u.toString() === uri.toString() && !fake.textDocuments.some((d) => d.uri.toString() === uri.toString())) {
				const doc = fakeDocument(uri, text);
				fake.textDocuments.push(doc);
				return Promise.resolve(doc);
			}
			return open(u);
		};
		return uri;
	};
	const importer = (uri: vscode.Uri, processorPath = PROCESSOR, title = 'clean'): BloblImporter => ({ uri, path: processorPath, title });
	const snapshots = (posted: readonly BloblangHostMessage[]) => posted.filter((m): m is Extract<BloblangHostMessage, { type: 'snapshot' }> => m.type === 'snapshot');
	const edit = () => fake.changeText.fire({ document: blobl.doc, contentChanges: [{} as vscode.TextDocumentContentChangeEvent], reason: undefined });

	test('NO_IMPORTER: a standalone panel on the file: its whole text, an input, no samples; a second click reveals it', async () => {
		const handle = await panels.testMapping(blobl.uri);
		assert.ok(handle);
		assert.strictEqual(handle.uri.toString(), blobl.uri.toString());
		assert.strictEqual(handle.path, '');
		assert.strictEqual(handle.panel.title, 'Bloblang: m.blobl');
		assert.ok(!handle.panel.webview.html.includes('data-samples'), 'no samples file on the page');
		await handle.receive({ type: 'ready' });
		assert.deepStrictEqual(snapshots(handle.posted).at(-1), {
			type: 'snapshot', title: 'Bloblang: m.blobl', kind: 'mapping', source: BLOBL, binary: 'ok', samples: [], selected: null, fileName: 'm.blobl',
		});
		await handle.receive({ type: 'run', content: '{"a":1}', meta: {} });
		assert.deepStrictEqual(runs.map((r) => [r.kind, r.source, r.content, r.cwd, r.located]), [['mapping', BLOBL, '{"a":1}', dir, { line: 2, char: 3 }]]);
		// The input lives in the panel only: an input edit is expected, a sample intent is refused and logged.
		await handle.receive({ type: 'inputEdited', content: 'x', meta: {} });
		assert.deepStrictEqual(logs.filter((l) => l.includes('ignored')), []);
		await handle.receive({ type: 'sampleAdded', name: 's' });
		assert.strictEqual(logs.filter((l) => l.includes('sampleAdded ignored')).length, 1);
		assert.ok(!fs.existsSync(path.join(dir, 'm.mapping-samples.json')) && fs.readdirSync(dir).length === 0, 'nothing written');
		// An edit of the file: a snapshot with its new text.
		blobl.text = 'root = 2\n';
		edit();
		await new Promise((r) => setTimeout(r, 20));
		assert.strictEqual(snapshots(handle.posted).at(-1)?.source, 'root = 2\n');
		assert.strictEqual(await panels.testMapping(blobl.uri), handle);
		assert.strictEqual(fake.created.length, 1);
		assert.deepStrictEqual(picks, [], 'no pick with no importer');
	});

	test('ONE_IMPORTER / BLOBL_EDIT: the processor\'s panel, its config opened in the background; runs inline the open .blobl; an edit sends a snapshot', async () => {
		const config = closedConfig('p.yaml');
		importers = [importer(config)];
		const handle = await panels.testMapping(blobl.uri);
		assert.ok(handle);
		assert.deepStrictEqual([handle.uri.toString(), handle.path, handle.panel.title], [config.toString(), PROCESSOR, 'Bloblang: clean']);
		assert.ok(fake.textDocuments.some((d) => d.uri.toString() === config.toString()), 'the config was opened');
		assert.deepStrictEqual(picks, []);
		await handle.receive({ type: 'ready' });
		// The .blobl's text and name; the processor's samples file.
		assert.deepStrictEqual(snapshots(handle.posted).at(-1), {
			type: 'snapshot', title: 'Bloblang: clean', kind: 'mapping', source: BLOBL, binary: 'ok', samples: [], selected: null,
			fileName: 'm.blobl', samplesFile: 'p.mapping-samples.json',
		});
		await handle.receive({ type: 'run', content: 'in', meta: {} });
		// The .blobl's text in place of `from`, at its own positions, from the pipeline's working directory.
		assert.deepStrictEqual(runs.map((r) => [r.kind, r.source, r.cwd, r.located]), [['mapping', BLOBL, dir, { line: 2, char: 3 }]]);
		blobl.text = 'root.a = this.a\nroot.b = 2\n';
		const before = snapshots(handle.posted).length;
		edit();
		await new Promise((r) => setTimeout(r, 20));
		assert.strictEqual(snapshots(handle.posted).length, before + 1);
		assert.strictEqual(snapshots(handle.posted).at(-1)?.source, blobl.text);
		await handle.receive({ type: 'run', content: 'in', meta: {} });
		assert.strictEqual(runs.at(-1)?.source, blobl.text, 'unsaved edits are tested');
	});

	test('a .blobl that is not open runs as the processor\'s own `from`, in the config', async () => {
		const config = closedConfig('p.yaml');
		importers = [importer(config)];
		const handle = await panels.testMapping(blobl.uri);
		assert.ok(handle);
		fake.textDocuments.splice(fake.textDocuments.indexOf(blobl.doc), 1);
		await handle.receive({ type: 'run', content: 'in', meta: {} });
		assert.strictEqual(runs.at(-1)?.source, 'from "./m.blobl"');
	});

	test('MANY_IMPORTERS: a pick names each processor and pipeline; Escape opens nothing, the chosen one\'s panel opens', async () => {
		const a = closedConfig('a.yaml');
		const b = closedConfig('b.yaml', IMPORTING.replace('label: clean', 'label: tidy'));
		importers = [importer(a), importer(b, PROCESSOR, 'tidy')];
		assert.strictEqual(await panels.testMapping(blobl.uri), undefined);
		assert.strictEqual(fake.created.length, 0, 'Escape opens nothing');
		assert.deepStrictEqual(picks.map((list) => list.map((i) => [path.basename(i.uri.fsPath), i.title])), [[['a.yaml', 'clean'], ['b.yaml', 'tidy']]]);
		pick = (list) => list[1];
		const handle = await panels.testMapping(blobl.uri);
		assert.ok(handle);
		assert.deepStrictEqual([handle.uri.toString(), handle.panel.title], [b.toString(), 'Bloblang: tidy']);
		assert.ok(!fake.textDocuments.some((d) => d.uri.toString() === a.toString()), 'only the chosen config is opened');
	});

	test('story 69: the Test mapping pick keeps its own placeholder', async () => {
		importers = [importer(closedConfig('a.yaml')), importer(closedConfig('b.yaml'))];
		await panels.testMapping(blobl.uri);
		assert.deepStrictEqual(placeholders, [PICK_IMPORTER_PLACEHOLDER]);
	});

	test('BACK_ONE (story 69): the back command opens the importing pipeline, the cursor at the start of the mapping line; nothing is written', async () => {
		const config = closedConfig('p.yaml');
		const one = importer(config);
		// The lens names its one importer.
		await panels.openImporter(blobl.uri, one);
		const mappingLine = IMPORTING.split('\n').findIndex((l) => l.includes('mapping:'));
		assert.deepStrictEqual(fake.shownDocuments.map((s) => [s.uri.toString(), s.options?.selection?.start.line, s.options?.selection?.start.character, s.options?.preserveFocus]),
			[[config.toString(), mappingLine, 0, false]]);
		assert.deepStrictEqual(picks, [], 'no pick for a named importer');
		// With no importer named, the finder's one.
		importers = [one];
		await panels.openImporter(blobl.uri);
		assert.strictEqual(fake.shownDocuments.length, 2);
		assert.strictEqual(fake.shownDocuments[1].options?.selection?.start.line, mappingLine);
		assert.strictEqual(fake.created.length, 0, 'no panel opens');
		assert.deepStrictEqual(fs.readdirSync(dir), [], 'nothing written');
	});

	test('BACK_MANY / BACK_NONE (story 69): a pick with the navigation placeholder, Escape opens nothing; with none nothing opens', async () => {
		const a = closedConfig('a.yaml');
		const b = closedConfig('b.yaml', IMPORTING.replace('label: clean', 'label: tidy'));
		importers = [importer(a), importer(b, PROCESSOR, 'tidy')];
		await panels.openImporter(blobl.uri);
		assert.deepStrictEqual(placeholders, [PICK_PIPELINE_PLACEHOLDER]);
		assert.strictEqual(fake.shownDocuments.length, 0, 'Escape opens nothing');
		pick = (list) => list[1];
		await panels.openImporter(blobl.uri);
		assert.deepStrictEqual(fake.shownDocuments.map((s) => s.uri.toString()), [b.toString()]);
		importers = [];
		await panels.openImporter(blobl.uri);
		assert.strictEqual(fake.shownDocuments.length, 1, 'none: nothing opens');
		// Not a URI: nothing, and nothing throws.
		await panels.openImporter('x');
		assert.strictEqual(fake.shownDocuments.length, 1);
	});

	test('the command in a .blobl editor tests that file', async () => {
		fake.activeTextEditor = fakeEditor(blobl.doc);
		const handle = await panels.testMapping();
		assert.strictEqual(handle?.panel.title, 'Bloblang: m.blobl');
	});

	const settle = () => new Promise((r) => setTimeout(r, 20));

	test('ONE_IMPORTER through the real finder: a closed pipeline on disk that loads the .blobl is found, opened in the background, and its panel opens', async () => {
		const config = vscode.Uri.file(path.join(dir, 'disk.yaml'));
		fake.disk.set(config.toString(), IMPORTING);
		// A YAML on disk that is no pipeline, and one that loads another file: neither is an importer.
		fake.disk.set(vscode.Uri.file(path.join(dir, 'other.yaml')).toString(), 'name: x\nmapping: \'from "./m.blobl"\'\n');
		fake.disk.set(vscode.Uri.file(path.join(dir, 'else.yaml')).toString(), IMPORTING.replace('./m.blobl', './n.blobl'));
		const real = new BloblangPanels({
			extensionUri: vscode.Uri.file('/fake/extension'),
			log: (line) => logs.push(line),
			binary: { state: { kind: 'ok', path: '/bin/rc', version: '4.112.0', invocation: ['/bin/rc'] }, onDidChange: () => ({ dispose: () => undefined }) },
			actions: undefined,
			storageDir: dir,
			detection: { isDetected: (uri) => !uri.toString().endsWith('.blobl') },
			showMessage: () => undefined,
			source: fake.bloblang,
		});
		try {
			const handle = await real.testMapping(blobl.uri);
			assert.ok(handle, logs.join('\n'));
			assert.deepStrictEqual([handle.uri.toString(), handle.path, handle.panel.title], [config.toString(), PROCESSOR, 'Bloblang: clean']);
			assert.deepStrictEqual(fake.textDocuments.map((d) => path.basename(d.uri.fsPath)), ['m.blobl', 'disk.yaml'], 'only the importer was opened, in the background');
			assert.strictEqual(fake.tabGroups.all[0].tabs.length, 1, 'no tab for it');
		} finally {
			real.dispose();
		}
	});

	test('a panel opened from the YAML lens is linked too: it shows and runs the open .blobl, and reruns on its edits', async () => {
		const config = vscode.Uri.file(path.join(dir, 'p.yaml'));
		fake.textDocuments.push(fakeDocument(config, IMPORTING));
		fake.tabGroups.all[0].addText(config);
		const handle = await panels.show(config, PROCESSOR);
		assert.ok(handle);
		await handle.receive({ type: 'ready' });
		assert.deepStrictEqual([snapshots(handle.posted).at(-1)?.source, snapshots(handle.posted).at(-1)?.fileName], [BLOBL, 'm.blobl']);
		await handle.receive({ type: 'run', content: 'in', meta: {} });
		assert.strictEqual(runs.at(-1)?.source, BLOBL);
		blobl.text = 'root = "edited"\n';
		edit();
		await settle();
		assert.strictEqual(snapshots(handle.posted).at(-1)?.source, blobl.text);
	});

	test('the .blobl closed, then opened again: the linked panel shows the processor\'s `from`, then the .blobl\'s text', async () => {
		const config = vscode.Uri.file(path.join(dir, 'p.yaml'));
		fake.textDocuments.push(fakeDocument(config, IMPORTING));
		fake.tabGroups.all[0].addText(config);
		const handle = await panels.show(config, PROCESSOR);
		assert.ok(handle);
		await handle.receive({ type: 'ready' });
		fake.textDocuments.splice(fake.textDocuments.indexOf(blobl.doc), 1);
		fake.closeText.fire(blobl.doc);
		await settle();
		assert.deepStrictEqual([snapshots(handle.posted).at(-1)?.source, snapshots(handle.posted).at(-1)?.fileName], ['from "./m.blobl"', 'p.yaml']);
		fake.textDocuments.push(blobl.doc);
		fake.openText.fire(blobl.doc);
		await settle();
		assert.deepStrictEqual([snapshots(handle.posted).at(-1)?.source, snapshots(handle.posted).at(-1)?.fileName], [BLOBL, 'm.blobl']);
	});

	test('the background config closed by VS Code: the snapshot stays on the open .blobl, and a run reopens the config', async () => {
		const config = closedConfig('p.yaml');
		importers = [importer(config)];
		const handle = await panels.testMapping(blobl.uri);
		assert.ok(handle);
		await handle.receive({ type: 'ready' });
		const doc = fake.textDocuments.find((d) => d.uri.toString() === config.toString())!;
		fake.textDocuments.splice(fake.textDocuments.indexOf(doc), 1);
		fake.closeText.fire(doc);
		blobl.text = 'root = "after close"\n';
		edit();
		await settle();
		assert.deepStrictEqual([snapshots(handle.posted).at(-1)?.source, snapshots(handle.posted).at(-1)?.fileName], [blobl.text, 'm.blobl']);
		await handle.receive({ type: 'run', content: 'in', meta: {} });
		assert.strictEqual(runs.at(-1)?.source, blobl.text);
		assert.ok(fake.textDocuments.some((d) => d.uri.toString() === config.toString()), 'the run reopened the config');
	});
});

// Story 9.6: Add as test case through the fake Source, with the run and the test files replaced by seams (the
// samples store writes its file in a scratch folder).
suite('adapters/bloblangPanel Add as test case (story 9.6)', () => {
	const PIPELINE = [
		'input:',
		'  stdin: {}',
		'pipeline:',
		'  processors:',
		'    - label: shape',
		'      mapping: root = this',
		'output:',
		'  drop: {}',
		'---',
		'pipeline:',
		'  processors:',
		'    - mapping: root = "later"',
		'',
	].join('\n');
	const EXISTING = 'tests:\n  - name: first\n    target_processors: /pipeline/processors\n    input_batch: []\n';
	let fake: FakePanelSource;
	let panels: BloblangPanels;
	let dir: string;
	let logs: string[];
	let shown: { readonly message: string; readonly kind: string | undefined }[];
	let output: string;
	let fail: boolean;
	let disk: Map<string, string>;
	let writes: string[];
	let uri: vscode.Uri;
	let testFile: vscode.Uri;

	setup(() => {
		fake = new FakePanelSource();
		logs = [];
		shown = [];
		output = '{"total":50}';
		fail = false;
		writes = [];
		dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rpcn-bloblang-testcase-'));
		disk = fake.disk;
		const run: MappingTestRunner = () => Promise.resolve(fail
			? { result: { kind: 'failed', message: 'boom' }, durationMs: 1, binary: 'fake' }
			: { result: { kind: 'ok', content: output, meta: {}, changes: { fields: null, meta: { added: [], changed: [], removed: [] } } }, durationMs: 1, binary: 'fake' });
		panels = new BloblangPanels({
			extensionUri: vscode.Uri.file('/fake/extension'),
			log: (line) => logs.push(line),
			binary: { state: { kind: 'ok', path: '/bin/rc', version: '4.112.0', invocation: ['/bin/rc'] }, onDidChange: () => ({ dispose: () => undefined }) },
			actions: undefined,
			storageDir: dir,
			detection: { isDetected: () => true },
			showMessage: (message, kind) => shown.push({ message, kind }),
			source: fake.bloblang,
			run,
			testFiles: {
				read: (u) => Promise.resolve(disk.get(u.toString())),
				write: (u, text) => {
					if (path.basename(u.fsPath).startsWith('readonly')) {
						return Promise.reject(new Error('EACCES'));
					}
					writes.push(u.toString());
					disk.set(u.toString(), text);
					return Promise.resolve();
				},
			},
		});
		uri = vscode.Uri.file(path.join(dir, 'orders.yaml'));
		testFile = vscode.Uri.file(path.join(dir, 'orders_benthos_test.yaml'));
		fake.textDocuments.push(fakeDocument(uri, PIPELINE));
		fake.tabGroups.all[0].addText(uri);
	});

	teardown(() => {
		panels.dispose();
		fake.dispose();
		fs.rmSync(dir, { recursive: true, force: true });
	});

	/** The `shape` panel with the sample `big order` selected and run once; resolves with the result's id. */
	const ranPanel = async (processorPath = 'pipeline.processors[0]', meta: Record<string, string> = {}) => {
		const handle = (await panels.show(uri, processorPath))!;
		assert.ok(handle);
		await handle.receive({ type: 'ready' });
		await handle.receive({ type: 'sampleAdded', name: 'big order' });
		await handle.receive({ type: 'inputEdited', content: '{"qty":5}', meta });
		await handle.receive({ type: 'run', content: '{"qty":5}', meta });
		const result = handle.posted.filter((m) => m.type === 'result').at(-1);
		assert.ok(result && result.type === 'result');
		return { handle, id: result.id };
	};
	const casesIn = (text: string | undefined) => (testCasesOf(text ?? '') as unknown as { cases: { name: string }[] }).cases.map((c) => c.name);

	test('APPEND / AGAIN: appended last to the test file on disk, opened at its name; a second add gets a new name', async () => {
		disk.set(testFile.toString(), EXISTING);
		const { handle, id } = await ranPanel();
		await handle.receive({ type: 'addAsTestCaseRequested', resultId: id });
		const text = disk.get(testFile.toString())!;
		assert.ok(text.startsWith(EXISTING), 'every other byte kept');
		assert.deepStrictEqual(parse(text).tests.at(-1), {
			name: 'big order', target_processors: '/pipeline/processors/0', input_batch: [{ content: '{"qty":5}' }],
			output_batches: [[{ json_equals: { total: 50 } }]],
		});
		const opened = fake.shownDocuments.at(-1)!;
		assert.strictEqual(opened.uri.toString(), testFile.toString());
		assert.strictEqual(opened.options?.preview, false);
		assert.strictEqual(opened.options?.viewColumn, vscode.ViewColumn.One);
		const selection = opened.options?.selection as vscode.Range;
		assert.strictEqual(text.split('\n')[selection.start.line].slice(selection.start.character, selection.end.character), 'big order');
		assert.deepStrictEqual(shown, []);
		// AGAIN: the file is open now; the fake applies no edit, so from a closed file again.
		fake.textDocuments.splice(fake.textDocuments.findIndex((d) => d.uri.toString() === testFile.toString()), 1);
		await handle.receive({ type: 'addAsTestCaseRequested', resultId: id });
		assert.deepStrictEqual(casesIn(disk.get(testFile.toString())), ['first', 'big order', 'big order 2']);
	});

	test('CREATE / TEXT / META: no test file and no tests: a new file with only that case', async () => {
		output = 'hi';
		const { handle, id } = await ranPanel('pipeline.processors[0]', { kafka_key: 'a' });
		await handle.receive({ type: 'addAsTestCaseRequested', resultId: id });
		assert.deepStrictEqual(parse(disk.get(testFile.toString())!), {
			tests: [{
				name: 'big order', target_processors: '/pipeline/processors/0', input_batch: [{ content: '{"qty":5}', metadata: { kafka_key: 'a' } }],
				output_batches: [[{ content_equals: 'hi' }]],
			}],
		});
		assert.strictEqual(fake.shownDocuments.at(-1)?.uri.toString(), testFile.toString());
	});

	test('CREATE fails: the error names the file, nothing shown', async () => {
		fake.textDocuments.length = 0;
		uri = vscode.Uri.file(path.join(dir, 'readonly.yaml'));
		fake.textDocuments.push(fakeDocument(uri, PIPELINE));
		fake.tabGroups.all[0].addText(uri);
		const { handle, id } = await ranPanel();
		await handle.receive({ type: 'addAsTestCaseRequested', resultId: id });
		assert.deepStrictEqual(shown, [{ message: 'Could not write readonly_benthos_test.yaml: EACCES', kind: 'error' }]);
		assert.deepStrictEqual(fake.shownDocuments, []);
	});

	test('INLINE, pipeline not open: its own tests: on disk get the case (an edit of the opened document), no test file', async () => {
		const own = `${PIPELINE.split('---')[0]}tests:\n  - name: own case\n    input_batch: []\n`;
		fake.textDocuments.length = 0;
		fake.textDocuments.push(fakeDocument(uri, own));
		const { handle, id } = await ranPanel();
		// The pipeline's editor is closed (a panel opened from a .blobl): only its file on disk.
		fake.textDocuments.length = 0;
		disk.set(uri.toString(), own);
		await handle.receive({ type: 'addAsTestCaseRequested', resultId: id });
		assert.deepStrictEqual(writes, [], 'no test file beside a pipeline with its own tests:');
		assert.ok(fake.textDocuments.some((d) => d.uri.toString() === uri.toString()), 'the pipeline was opened to edit it');
		// The fake applies no edit: the INLINE branch reports that, naming the pipeline.
		assert.deepStrictEqual(shown.map((s) => s.message), [writeFailedMessage('orders.yaml', LABEL_EDIT_FAILED)]);
	});

	test('INLINE unwritable: a pipeline whose own tests: is not a list: the error, no test file beside it', async () => {
		const own = `${PIPELINE.split('---')[0]}tests:\n  name: x\n`;
		fake.textDocuments.length = 0;
		fake.textDocuments.push(fakeDocument(uri, own));
		const { handle, id } = await ranPanel();
		await handle.receive({ type: 'addAsTestCaseRequested', resultId: id });
		assert.deepStrictEqual(shown, [{ message: testFileNotExtended('orders.yaml'), kind: 'error' }]);
		assert.deepStrictEqual(writes, []);
	});

	test('EDIT_BACK: the input edited to another one and back to the one that ran: the case is written', async () => {
		disk.set(testFile.toString(), EXISTING);
		const { handle, id } = await ranPanel();
		await handle.receive({ type: 'inputEdited', content: '{"qty":6}', meta: {} });
		await handle.receive({ type: 'inputEdited', content: '{"qty":5}', meta: {} });
		await handle.receive({ type: 'addAsTestCaseRequested', resultId: id });
		assert.deepStrictEqual(shown, []);
		assert.deepStrictEqual(casesIn(disk.get(testFile.toString())), ['first', 'big order']);
	});

	test('SINGLE_FLIGHT: a second request while one writes is ignored, logged; one case is added', async () => {
		disk.set(testFile.toString(), EXISTING);
		const { handle, id } = await ranPanel();
		await Promise.all([
			handle.receive({ type: 'addAsTestCaseRequested', resultId: id }),
			handle.receive({ type: 'addAsTestCaseRequested', resultId: id }),
		]);
		assert.deepStrictEqual(casesIn(disk.get(testFile.toString())), ['first', 'big order']);
		assert.deepStrictEqual(writes, [testFile.toString()]);
		assert.ok(logs.some((l) => l.includes('addAsTestCaseRequested ignored: one is in progress')), logs.join('\n'));
	});

	test('RESOURCE: a labelled processor_resources mapping is targeted by its label', async () => {
		fake.textDocuments.length = 0;
		fake.textDocuments.push(fakeDocument(uri, [
			'input:',
			'  stdin: {}',
			'pipeline:',
			'  processors:',
			'    - resource: shape',
			'processor_resources:',
			'  - label: shape',
			'    mapping: root = this',
			'output:',
			'  drop: {}',
			'',
		].join('\n')));
		const { handle, id } = await ranPanel('processor_resources[0]');
		await handle.receive({ type: 'addAsTestCaseRequested', resultId: id });
		assert.strictEqual(parse(disk.get(testFile.toString())!).tests[0].target_processors, 'shape');
	});

	test('NO_RUN: a failed run, an old result id, or the input edited since: a message, nothing written', async () => {
		disk.set(testFile.toString(), EXISTING);
		const { handle, id } = await ranPanel();
		await handle.receive({ type: 'addAsTestCaseRequested', resultId: id + 1 });
		await handle.receive({ type: 'inputEdited', content: '{"qty":6}', meta: {} });
		await handle.receive({ type: 'addAsTestCaseRequested', resultId: id });
		fail = true;
		await handle.receive({ type: 'run', content: '{"qty":6}', meta: {} });
		const failed = handle.posted.filter((m) => m.type === 'result').at(-1) as { id: number };
		await handle.receive({ type: 'addAsTestCaseRequested', resultId: failed.id });
		assert.deepStrictEqual(shown.map((s) => s.message), [NO_TEST_CASE_RUN, NO_TEST_CASE_RUN, NO_TEST_CASE_RUN]);
		assert.deepStrictEqual(writes, []);
		assert.strictEqual(disk.get(testFile.toString()), EXISTING);
	});

	test('NOT_OFFERED: a later document\'s processor (snapshot noTestCase) and a generate mapping refuse it, logged', async () => {
		const later = (await panels.show(uri, 'documents[1].pipeline.processors[0]'))!;
		await later.receive({ type: 'ready' });
		assert.strictEqual((later.posted.find((m) => m.type === 'snapshot') as { noTestCase?: true }).noTestCase, true);
		await later.receive({ type: 'run', content: '{}', meta: {} });
		await later.receive({ type: 'addAsTestCaseRequested', resultId: 0 });
		assert.ok(logs.some((l) => l.includes('addAsTestCaseRequested ignored')), logs.join('\n'));
		const first = (await panels.show(uri, 'pipeline.processors[0]'))!;
		await first.receive({ type: 'ready' });
		assert.strictEqual((first.posted.find((m) => m.type === 'snapshot') as { noTestCase?: true }).noTestCase, undefined);
		assert.deepStrictEqual(writes, []);
		assert.deepStrictEqual(shown, []);
	});

	test('UNWRITABLE: a tests: that is not a list, or a file that does not parse: the error, nothing written', async () => {
		const { handle, id } = await ranPanel();
		for (const bad of ['tests:\n  name: x\n', 'tests: [\n']) {
			shown.length = 0;
			disk.set(testFile.toString(), bad);
			await handle.receive({ type: 'addAsTestCaseRequested', resultId: id });
			assert.deepStrictEqual(shown, [{ message: testFileNotExtended('orders_benthos_test.yaml'), kind: 'error' }]);
			assert.strictEqual(disk.get(testFile.toString()), bad);
		}
		assert.deepStrictEqual(writes, []);
	});
});
