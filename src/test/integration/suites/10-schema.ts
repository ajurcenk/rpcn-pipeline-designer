import * as assert from 'assert';
import * as path from 'path';
import * as vscode from 'vscode';
import { REPO_ROOT } from '../../helpers/fakeBinary';
import { GapCompletionProvider } from '../../../adapters/vscode/completion';
import { waitFor, waitForAsync } from '../helpers';
import { api, completionOffers, EXTRA_INPUT, hoverText, openYaml, schemaFrom, setBinaryPath, useSchemaBinary } from '../schemaHarness';

suite('Schema contributor (integration)', function () {
	this.timeout(90_000);
	const h = useSchemaBinary();

	test('DETECTED: in a corpus config, completion under input: offers component names; hover shows the merged description', async () => {
		const corpusFile = path.join(REPO_ROOT, 'test', 'corpus', 'joining_streams.yaml');
		const doc = await vscode.workspace.openTextDocument(corpusFile);
		await vscode.window.showTextDocument(doc);
		assert.strictEqual(doc.languageId, 'yaml');
		assert.ok(doc.lineAt(1).text.startsWith('  broker:') && doc.lineAt(4).text.startsWith('          seed_brokers:'),
			'joining_streams.yaml layout changed');
		assert.strictEqual(api().detection.isDetected(doc.uri), true);
		const schemaUri = api().schemaContributor.requestSchema(doc.uri.toString());
		assert.ok(schemaUri?.startsWith('rpcn-schema://schema/'), String(schemaUri));

		// Completion at the `broker` key under `input:` offers the other input components.
		await completionOffers(doc, new vscode.Position(1, 2), ['generate', 'kafka_franz']);

		// Hover on `input.broker.inputs[0].redpanda.seed_brokers` shows the json-full description.
		let text = '';
		const ok = await waitForAsync(async () => {
			text = await hoverText(doc, new vscode.Position(4, 12));
			return text.includes('A list of broker addresses to connect to');
		}, 30_000);
		assert.ok(ok, `hover on redpanda.seed_brokers: ${text}`);
		assert.ok(!doc.isDirty);
	});

	test('NOT_DETECTED: a YAML file without Redpanda Connect keys gets no schema', async () => {
		const doc = await openYaml('k8s.yaml', 'apiVersion: v1\nkind: Pod\nmetadata:\n  name: web\n\n');
		assert.strictEqual(api().detection.isDetected(doc.uri), false);
		assert.strictEqual(api().schemaContributor.requestSchema(doc.uri.toString()), undefined);
		// VS Code's word-based suggestions (kind Text, words from every open document) are not
		// completions from a schema; Red Hat 1.25.0 lets them through where 1.24.0 did not.
		const list = await vscode.commands.executeCommand<vscode.CompletionList>(
			'vscode.executeCompletionItemProvider', doc.uri, new vscode.Position(4, 0));
		const labels = (list?.items ?? [])
			.filter((i) => i.kind !== vscode.CompletionItemKind.Text)
			.map((i) => (typeof i.label === 'string' ? i.label : i.label.label));
		for (const key of ['input', 'pipeline', 'output', 'cache_resources']) {
			assert.ok(!labels.includes(key), `unexpected Redpanda Connect completion "${key}": ${labels.join(', ')}`);
		}
		assert.strictEqual(await hoverText(doc, new vscode.Position(1, 1)), '');
	});

	test('INCOMPLETE_COMPONENT (2.13): a component missing a required field still offers its fields', async () => {
		await schemaFrom(h.fakeBinary, '4.112.0');
		const doc = await openYaml('incomplete.yaml', 'output:\n  file:\n    codec: lines\n    \n');
		await completionOffers(doc, new vscode.Position(3, 4), ['path']);
	});

	test('VALUE_OPTIONS (2.13): typing a value after codec: offers the documented options', async () => {
		await schemaFrom(h.fakeBinary, '4.112.0');
		// One character typed (as VS Code's quick suggestions do); an empty value inside a component
		// gets nothing from Red Hat 1.24.0 (open question in the E2 notes).
		const doc = await openYaml('options.yaml', 'output:\n  file:\n    path: x\n    codec: l\n');
		await completionOffers(doc, new vscode.Position(3, 12), ['all-bytes', 'append', 'delim:x', 'lines']);
		// The option descriptions reach the completion items.
		const list = await vscode.commands.executeCommand<vscode.CompletionList>('vscode.executeCompletionItemProvider', doc.uri, new vscode.Position(3, 12));
		const allBytes = list.items.find((i) => (typeof i.label === 'string' ? i.label : i.label.label) === 'all-bytes');
		const docText = (d: vscode.CompletionItem['documentation']) => (typeof d === 'string' ? d : d?.value ?? '');
		assert.ok(docText(allBytes?.documentation).startsWith('Only applicable to file based outputs.'), docText(allBytes?.documentation));
	});

	test('VALUE_OPTIONS outside a component: an empty logger.level offers its options', async () => {
		await schemaFrom(h.fakeBinary, '4.112.0');
		const doc = await openYaml('level.yaml', 'input:\n  stdin: {}\nlogger:\n  level: \n');
		await completionOffers(doc, new vscode.Position(3, 9), ['ERROR', 'WARN', 'INFO', 'DEBUG']);
	});

	test('FREE_STRING (2.13): a value outside the options gets no schema diagnostic', async () => {
		await schemaFrom(h.fakeBinary, '4.112.0');
		const doc = await openYaml('free.yaml', 'output:\n  file:\n    path: x\n    codec: delim:foobar\nlogger:\n  level: [1]\n');
		// Positive control: Red Hat validates this file (the wrong type for logger.level is flagged).
		const schemaDiagnostics = () => vscode.languages.getDiagnostics(doc.uri).filter((d) => d.source?.startsWith('yaml-schema'));
		assert.ok(await waitFor(() => schemaDiagnostics().length > 0, 30_000), 'Red Hat did not validate the file');
		assert.deepStrictEqual(schemaDiagnostics().filter((d) => d.range.start.line === 3).map((d) => d.message), []);
	});

	test('HOVER_NETWORK (2.15): hovering a field with options lists them', async () => {
		await schemaFrom(h.fakeBinary, '4.112.0');
		const doc = await openYaml('hover-options.yaml', 'input:\n  socket_server:\n    network: tcp\n    address: x\n');
		let text = '';
		assert.ok(await waitForAsync(async () => {
			text = await hoverText(doc, new vscode.Position(2, 6));
			return text.includes('Options: `unix`, `tcp`, `udp`, `tls`, `unixgram`');
		}, 30_000), text);
	});

	test('bug 66: hovering the top-level input: and output: keys shows their description, not rows of || bars', async () => {
		await schemaFrom(h.fakeBinary, '4.112.0');
		const doc = await openYaml('hover-input-output.yaml', 'input:\n  stdin: {}\noutput:\n  stdout: {}\n');
		let input = '';
		let output = '';
		assert.ok(await waitForAsync(async () => {
			input = await hoverText(doc, new vscode.Position(0, 2));
			output = await hoverText(doc, new vscode.Position(2, 2));
			return input.includes('An input to source messages from.') && output.includes('An output to sink messages to.');
		}, 30_000), `input: ${JSON.stringify(input)} / output: ${JSON.stringify(output)}`);
		assert.ok(!/\|\|/.test(input) && !/\|\|/.test(output), `no || rows: ${JSON.stringify(input)} / ${JSON.stringify(output)}`);
		// Completion under input: is unchanged: component names, each once.
		const names = await completionOffers(doc, new vscode.Position(1, 2), ['stdin', 'generate']);
		// No new schema warning on the valid pipeline (the guard branch never shows).
		const schemaDiagnostics = vscode.languages.getDiagnostics(doc.uri).filter((d) => (d.source ?? '').toLowerCase().includes('yaml'));
		assert.deepStrictEqual(schemaDiagnostics.map((d) => d.message), [], 'no schema diagnostics');
		assert.strictEqual(new Set(names).size, names.length, 'no duplicate completion items');
	});

	test('BECOMES_DETECTED: typing pipeline: into a new YAML file brings completion without reopening', async () => {
		const doc = await openYaml('becomes.yaml', '');
		assert.strictEqual(api().detection.isDetected(doc.uri), false);
		const edit = new vscode.WorkspaceEdit();
		edit.insert(doc.uri, new vscode.Position(0, 0), 'pipeline:\n  processors:\n    - \n');
		assert.ok(await vscode.workspace.applyEdit(edit));
		assert.strictEqual(api().detection.isDetected(doc.uri), true);
		await completionOffers(doc, new vscode.Position(2, 6), ['mapping', 'bloblang']);
	});

	test('BECOMES_DETECTED (2.2): typing input: fires one onDidChangeDetection without reopening', async () => {
		const doc = await openYaml('typed.yaml', '');
		const events: { uri: string; detected: boolean }[] = [];
		const sub = api().detection.onDidChangeDetection((e) => events.push(e));
		try {
			for (const text of ['in', 'put:', '\n  stdin: {}\n']) {
				const edit = new vscode.WorkspaceEdit();
				edit.insert(doc.uri, doc.positionAt(doc.getText().length), text);
				assert.ok(await vscode.workspace.applyEdit(edit));
			}
			assert.strictEqual(api().detection.isDetected(doc.uri), true);
			assert.deepStrictEqual(events, [{ uri: doc.uri.toString(), detected: true }]);
		} finally {
			sub.dispose();
		}
	});

	test('PATTERN (2.2): filePatterns detects a template and a key-less file; clearing it recomputes', async () => {
		const template = await openYaml('t.rpcn.yaml', 'name: t\ntype: input\nmapping: |\n  root = {}\ninput:\n  stdin: {}\n');
		const plain = await openYaml('p.rpcn.yaml', 'foo: 1\n');
		const detection = api().detection;
		assert.strictEqual(detection.isDetected(template.uri), false);
		assert.strictEqual(detection.isDetected(plain.uri), false);
		const config = vscode.workspace.getConfiguration('redpandaConnect');
		const events: { uri: string; detected: boolean }[] = [];
		const sub = detection.onDidChangeDetection((e) => events.push(e));
		const flips = (detected: boolean) => events.filter((e) => e.detected === detected).map((e) => e.uri).sort();
		const both = [template.uri.toString(), plain.uri.toString()].sort();
		try {
			await config.update('filePatterns', ['**/*.rpcn.yaml'], vscode.ConfigurationTarget.Global);
			assert.ok(await waitFor(() => detection.isDetected(template.uri) && detection.isDetected(plain.uri), 5_000));
			assert.deepStrictEqual(flips(true), both);
		} finally {
			await config.update('filePatterns', undefined, vscode.ConfigurationTarget.Global);
		}
		assert.ok(await waitFor(() => !detection.isDetected(template.uri) && !detection.isDetected(plain.uri), 5_000));
		sub.dispose();
		assert.deepStrictEqual(flips(true), both, 'one detected: true per file');
		assert.deepStrictEqual(flips(false), both, 'one detected: false per file');
	});

	test('SCHEMA_CHANGES: a snapshot for another binary version is used by the open file without reopening', async () => {
		const doc = await openYaml('changes.yaml', 'input:\n  \n');
		const before = await schemaFrom(h.fakeBinary, '4.112.0');
		const oldUri = api().schemaContributor.requestSchema(doc.uri.toString());
		const labels = await completionOffers(doc, new vscode.Position(1, 2), ['generate']);
		assert.ok(!labels.includes(EXTRA_INPUT));

		await setBinaryPath(h.changedBinary);
		const after = await schemaFrom(h.changedBinary, '4.113.0');
		assert.notStrictEqual(after, before);
		const newUri = api().schemaContributor.requestSchema(doc.uri.toString());
		assert.ok(newUri && newUri !== oldUri, `${oldUri} -> ${newUri}`);
		await completionOffers(doc, new vscode.Position(1, 2), [EXTRA_INPUT, 'generate']);
	});
});

suite('Schema help in test files (integration, story 9.4)', function () {
	this.timeout(90_000);
	// A positive lint control: the fake lints every line holding `bogus` (a detected config gets it).
	useSchemaBinary({ lintFindings: [['bogus', 'field bogus not recognised']] });

	const schemaDiagnostics = (doc: vscode.TextDocument) => vscode.languages.getDiagnostics(doc.uri)
		.filter((d) => d.source?.startsWith('yaml-schema'));
	const lintOf = (doc: vscode.TextDocument) => vscode.languages.getDiagnostics(doc.uri).filter((d) => d.source === 'Redpanda Connect');
	const testsUri = (doc: vscode.TextDocument) => api().schemaContributor.requestSchema(doc.uri.toString());

	const CASE = [
		'tests:',
		'  - name: one',
		'    target_processors: /pipeline/processors',
		'    input_batch:',
		'      - content: hi',
		'    output_batches:',
		'      -',
		'        - json_equals: {"a": 1}',
		'',
	].join('\n');

	test('COMPLETE: under a case, the case keys; under an output_batches message, the conditions', async () => {
		const doc = await openYaml('complete_benthos_test.yaml', 'tests:\n  - name: one\n    \n');
		assert.strictEqual(api().detection.isTestFile(doc.uri), true);
		assert.ok(testsUri(doc)?.startsWith('rpcn-schema://tests/'), String(testsUri(doc)));
		await completionOffers(doc, new vscode.Position(2, 4), ['target_processors', 'mocks', 'input_batch', 'output_batches', 'environment']);

		const conditions = await openYaml('conditions_benthos_test.yaml',
			'tests:\n  - name: one\n    output_batches:\n      -\n        - json_equals: {}\n          \n');
		await completionOffers(conditions, new vscode.Position(5, 10),
			['bloblang', 'content_equals', 'content_matches', 'metadata_equals', 'json_contains', 'file_equals']);
	});

	test('HOVER: target_processors, output_batches and json_equals show the binary\'s descriptions', async () => {
		const doc = await openYaml('hover_benthos_test.yaml', CASE);
		for (const [position, needle] of [
			[new vscode.Position(2, 6), 'JSON Pointer'],
			[new vscode.Position(5, 6), 'List of output batches'],
			[new vscode.Position(7, 12), 'are structurally equivalent'],
		] as const) {
			let text = '';
			assert.ok(await waitForAsync(async () => {
				text = await hoverText(doc, position);
				return text.includes(needle);
			}, 30_000), `hover at ${position.line}:${position.character}: ${text}`);
		}
	});

	test('UNKNOWN_KEY: a bogus case key and a misspelt condition are flagged by Red Hat', async () => {
		const doc = await openYaml('unknown_benthos_test.yaml',
			'tests:\n  - name: one\n    bogus: 2\n    output_batches:\n      -\n        - json_equal: {}\n');
		assert.ok(await waitFor(() => [2, 5].every((line) => schemaDiagnostics(doc).some((d) => d.range.start.line === line)), 30_000),
			JSON.stringify(schemaDiagnostics(doc).map((d) => [d.range.start.line, d.message])));
	});

	test('NOT_PIPELINE / PATTERN: under filePatterns **/*.yaml a test file stays a test file: no lint, graph, Run, gap completion or snippets', async () => {
		const config = vscode.workspace.getConfiguration('redpandaConnect');
		const detection = api().detection;
		const editAndSave = async (d: vscode.TextDocument) => {
			const edit = new vscode.WorkspaceEdit();
			edit.insert(d.uri, d.positionAt(d.getText().length), '\n');
			assert.ok(await vscode.workspace.applyEdit(edit));
			assert.ok(await d.save());
		};
		let control: vscode.TextDocument | undefined;
		try {
			await config.update('filePatterns', ['**/*.yaml'], vscode.ConfigurationTarget.Global);
			await config.update('autoOpenGraph', true, vscode.ConfigurationTarget.Global);
			const plain = await openYaml('my_test.yaml', 'tests:\n  - name: one\n');
			assert.ok(await waitFor(() => detection.isDetected(plain.uri), 5_000), 'the pattern applies');

			// Opened (and shown, so auto-open would fire) after the pattern and auto-open are set.
			const doc = await openYaml('orders_benthos_test.yaml', `${CASE}    bogus: 2\n\n`);
			assert.strictEqual(vscode.window.activeTextEditor?.document, doc);
			assert.strictEqual(detection.isTestFile(doc.uri), true);
			// No context-key seam: redpandaConnect.activeEditorDetected and detectedPaths are set from
			// isDetected and detectedUris (run.ts), so those are asserted while it is the active editor.
			assert.strictEqual(detection.isDetected(doc.uri), false, 'activeEditorDetected is false: no Run or Show graph');
			assert.ok(!detection.detectedUris().includes(doc.uri.toString()), 'not in redpandaConnect.detectedPaths');
			assert.ok(testsUri(doc)?.startsWith('rpcn-schema://tests/'), String(testsUri(doc)));

			// No gap completion (our provider with the live detection) and no snippet items.
			const gap = new GapCompletionProvider({ schema: () => api().schemaStore.current?.json, isDetected: (uri) => detection.isDetected(uri) });
			const caseKeys = new vscode.Position(1, 4);
			const lastLine = new vscode.Position(doc.lineCount - 1, 0);
			for (const position of [caseKeys, lastLine, new vscode.Position(4, 8)]) {
				assert.deepStrictEqual(gap.provideCompletionItems(doc, position) ?? [], [], `gap completion at ${position.line}:${position.character}`);
				const list = await vscode.commands.executeCommand<vscode.CompletionList>('vscode.executeCompletionItemProvider', doc.uri, position);
				const snippets = (list?.items ?? []).filter((it) => typeof it.label !== 'string' && it.label.description === 'snippet');
				assert.deepStrictEqual(snippets.map((it) => (it.label as vscode.CompletionItemLabel).label), [], `snippets at ${position.line}`);
			}

			// Lint on save: none for the test file.
			await editAndSave(doc);
			await new Promise((r) => setTimeout(r, 1_500));
			assert.deepStrictEqual(lintOf(doc).map((d) => d.message), []);
			assert.deepStrictEqual(api().lintDiagnostics.diagnosticsFor(doc.uri).filter((d) => d.source === 'Redpanda Connect'), []);
			assert.strictEqual(api().graphPanels.panelFor(doc.uri), undefined, 'no graph auto-opened for the test file');

			// Positive control, opened the same way: a config gets its graph and its lint.
			control = await openYaml('control.yaml', 'input:\n  stdin: {}\n  bogus: 1\n');
			assert.ok(await waitFor(() => api().graphPanels.panelFor(control!.uri) !== undefined, 15_000), 'the control config got no graph');
			await editAndSave(control);
			assert.ok(await waitFor(() => lintOf(control!).length > 0, 30_000), 'the control config was not linted');
			assert.strictEqual(api().graphPanels.panelFor(doc.uri), undefined, 'still no graph for the test file');
		} finally {
			if (control) {
				api().graphPanels.panelFor(control.uri)?.panel.dispose();
			}
			await config.update('autoOpenGraph', false, vscode.ConfigurationTarget.Global);
			await config.update('filePatterns', undefined, vscode.ConfigurationTarget.Global);
		}
	});

	test('SHOW_GRAPH: Show graph on a test file is refused; the file is not marked a config', async () => {
		const doc = await openYaml('shown_benthos_test.yaml', CASE);
		const handle = await vscode.commands.executeCommand('redpandaConnect.showGraph', doc.uri);
		assert.strictEqual(handle, undefined);
		assert.strictEqual(api().detection.isDetected(doc.uri), false);
		assert.strictEqual(api().graphPanels.panelFor(doc.uri), undefined);
		assert.ok(api().outputLines().some((l) => l.includes('shown_benthos_test.yaml is a unit test file')), api().outputLines().slice(-5).join('\n'));
	});

	test('INLINE: a config with its own tests: keeps the config schema; its case keys complete', async () => {
		const doc = await openYaml('inline.yaml', 'pipeline:\n  processors: []\ntests:\n  - name: one\n    \n');
		assert.strictEqual(api().detection.isDetected(doc.uri), true);
		assert.strictEqual(api().detection.isTestFile(doc.uri), false);
		assert.ok(testsUri(doc)?.startsWith('rpcn-schema://schema/'), String(testsUri(doc)));
		await completionOffers(doc, new vscode.Position(4, 4), ['target_processors', 'output_batches']);
	});

	test('PLAIN_YAML: my_test.yaml holding only tests: is neither a test file nor a config', async () => {
		const doc = await openYaml('plain_test.yaml', 'tests:\n  - name: one\n');
		assert.strictEqual(api().detection.isTestFile(doc.uri), false);
		assert.strictEqual(api().detection.isDetected(doc.uri), false);
		assert.strictEqual(testsUri(doc), undefined);
	});

	test('RENAME: x.yaml renamed to x_benthos_test.yaml becomes a test file, and back', async () => {
		const doc = await openYaml('x.yaml', 'input:\n  stdin: {}\n');
		assert.strictEqual(api().detection.isDetected(doc.uri), true);
		const testUri = vscode.Uri.file(doc.uri.fsPath.replace(/x\.yaml$/, 'x_benthos_test.yaml'));
		const rename = async (from: vscode.Uri, to: vscode.Uri) => {
			const edit = new vscode.WorkspaceEdit();
			edit.renameFile(from, to, { overwrite: true });
			assert.ok(await vscode.workspace.applyEdit(edit));
		};
		await rename(doc.uri, testUri);
		assert.ok(await waitFor(() => api().detection.isTestFile(testUri) && !api().detection.isDetected(testUri), 10_000),
			`renamed: test file ${api().detection.isTestFile(testUri)}, detected ${api().detection.isDetected(testUri)}`);
		await rename(testUri, doc.uri);
		assert.ok(await waitFor(() => !api().detection.isTestFile(doc.uri) && api().detection.isDetected(doc.uri), 10_000));
	});
});
