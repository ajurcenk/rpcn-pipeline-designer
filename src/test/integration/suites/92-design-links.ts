// Design links, end to end (story 15): the real bundled `rpcn_check.py links` (through `uv`) on a copy of
// `test/fixtures/design-links` (a pipeline, a ready note with one open deviation, a ready passing report
// whose Design check is "2 ok, 1 deviation-recorded, 0 mismatch", and a ready proposal): the line-1 lenses,
// the gutter mark and its hover (8.15) and the diagnostics, through VS Code's own providers; the lenses open their files (a malformed
// one at its line); an edited and saved pipeline turns the report "changed since tested"; the reverse lens
// on the note; the setting, the script override, no uv, and a YAML that is no pipeline.
import * as assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { DESIGN_LINKS_SOURCE, NO_UV_LINE } from '../../../adapters/vscode/designLinks';
import { FIX_FROM_REPORT_COMMAND } from '../../../adapters/vscode/assistantView';
import { REPORT_STALE_HINT } from '../../../adapters/vscode/reportFix';
import { type ExtensionApi } from '../../../extension';
import { makeTempDir, REPO_ROOT } from '../../helpers/fakeBinary';
import { EXTENSION_ID, waitFor, waitForAsync } from '../helpers';

const FIXTURE = path.join(REPO_ROOT, 'test', 'fixtures', 'design-links');
const IN_LINE_TITLES = ['Design: ready · 1 open deviation', 'Test: pass · current', 'Change: proposal ready', '$(check) In line with the design · 1 open deviation'];

suite('Editor design links (integration, story 15)', function () {
	this.timeout(120_000);
	let dir: string;
	let pipeline: string;
	const api = () => vscode.extensions.getExtension<ExtensionApi>(EXTENSION_ID)!.exports;
	const config = () => vscode.workspace.getConfiguration('redpandaConnect.designLinks');
	const originalPath = process.env.PATH;

	const lenses = async (uri: vscode.Uri) => (await vscode.commands.executeCommand<vscode.CodeLens[]>('vscode.executeCodeLensProvider', uri)) ?? [];
	/** Our lenses (the ones on line 1 that our commands, or the summary, carry). */
	const ourLenses = async (uri: vscode.Uri) => (await lenses(uri)).filter((l) => l.command
		&& (l.command.command === 'redpandaConnect.designLinks.open' || l.command.title.startsWith('$(check)')));
	const titles = async (uri: vscode.Uri) => (await ourLenses(uri)).map((l) => l.command!.title);
	const linkDiagnostics = (uri: vscode.Uri) => vscode.languages.getDiagnostics(uri).filter((d) => d.source === DESIGN_LINKS_SOURCE)
		.map((d) => [d.range.start.line, d.severity, d.message]);
	const untilTitles = (uri: vscode.Uri, expected: readonly string[]) =>
		waitForAsync(async () => JSON.stringify(await titles(uri)) === JSON.stringify(expected), 30_000);

	async function open(file: string): Promise<vscode.TextDocument> {
		const doc = await vscode.workspace.openTextDocument(file);
		await vscode.window.showTextDocument(doc);
		return doc;
	}

	async function runLens(lens: vscode.CodeLens): Promise<void> {
		await vscode.commands.executeCommand(lens.command!.command, ...(lens.command!.arguments ?? []));
	}

	/** Waits until no run started for 800 ms (longer than the debounce) and none goes. */
	async function quiet(): Promise<void> {
		let count = api().designLinks.runCount;
		let since = Date.now();
		const deadline = Date.now() + 30_000;
		while (Date.now() < deadline) {
			await new Promise((r) => setTimeout(r, 50));
			const now = api().designLinks.runCount;
			if (now !== count) {
				count = now;
				since = Date.now();
			} else if (Date.now() - since > 800 && api().designLinks.inFlight === 0) {
				return;
			}
		}
		assert.fail('the runs never settled');
	}

	suiteSetup(async () => {
		await vscode.extensions.getExtension<ExtensionApi>(EXTENSION_ID)!.activate();
	});

	setup(async () => {
		await vscode.commands.executeCommand('workbench.action.closeAllEditors');
		dir = makeTempDir('rpcn-design-links-');
		for (const f of fs.readdirSync(FIXTURE)) {
			fs.copyFileSync(path.join(FIXTURE, f), path.join(dir, f));
		}
		pipeline = path.join(dir, 'orders.yaml');
	});
	teardown(async () => {
		process.env.PATH = originalPath;
		await vscode.commands.executeCommand('workbench.action.closeAllEditors');
		await config().update('enabled', undefined, vscode.ConfigurationTarget.Global);
		await config().update('scriptPath', undefined, vscode.ConfigurationTarget.Global);
		fs.rmSync(dir, { recursive: true, force: true });
	});

	test('IN_LINE: the three lenses and "In line with the design · 1 open deviation", the hover, no diagnostics; each lens opens its file', async () => {
		const doc = await open(pipeline);
		assert.ok(await waitFor(() => api().detection.isDetected(doc.uri), 5_000));
		assert.ok(await untilTitles(doc.uri, IN_LINE_TITLES), `lenses: ${JSON.stringify(await titles(doc.uri))}; output: ${api().outputLines().filter((l) => l.startsWith('Design links')).join(' | ')}`);
		assert.ok((await ourLenses(doc.uri)).every((l) => l.range.start.line === 0));
		assert.deepStrictEqual(linkDiagnostics(doc.uri), []);

		// 8.15: the green gutter mark, and the status bar item with the detail and the pick of the files.
		assert.ok(await waitFor(() => api().designLinks.markFor(doc.uri) === 'inLine', 10_000), `mark: ${api().designLinks.markFor(doc.uri)}`);
		assert.ok(await waitFor(() => api().designLinks.statusFor().visible, 10_000), 'the status item shows');
		const status = api().designLinks.statusFor();
		assert.strictEqual(status.text, '$(link) Design: in line');
		const text = status.tooltip;
		assert.ok(text.includes('In line with the design · 1 open deviation'), text);
		assert.ok(text.includes('Ready by its header; open decisions are the skills\' call.'), text);
		assert.ok(text.includes('Delivery and ordering: The HTTP output uses `max_in_flight: 8` (The API needs parallel requests, 2026-12-01)'), text);
		assert.ok(text.includes('Error handling: ok — Retries, then drops'), text);
		assert.ok(text.includes('Delivery and ordering: deviation-recorded — `max_in_flight: 8`, as the Deviations row records'), text);
		assert.deepStrictEqual(api().designLinks.pickItems().map((p) => [p.label, p.description, path.basename(p.file)]), [
			['Design note', 'ready', 'orders.design.md'], ['Test report', 'ready', 'orders.test-report.md'], ['Change proposal', 'ready', 'orders.change.md'],
		]);
		const unescape = (t: string) => t.replace(/&nbsp;/g, ' ').replace(/\\(.)/g, '$1');
		const hovers = (await vscode.commands.executeCommand<vscode.Hover[]>('vscode.executeHoverProvider', doc.uri, new vscode.Position(0, 1))) ?? [];
		const lineHover = unescape(hovers.flatMap((h) => h.contents.map((c) => (typeof c === 'string' ? c : 'value' in c ? c.value : ''))).join('\n'));
		assert.ok(!lineHover.includes('Ready by its header'), 'no links text in the line-1 hover');

		const [design, report] = await ourLenses(doc.uri);
		await runLens(design);
		assert.ok(await waitFor(() => vscode.window.activeTextEditor?.document.uri.fsPath === path.join(dir, 'orders.design.md'), 5_000), 'the note opens');
		await runLens(report);
		assert.ok(await waitFor(() => vscode.window.activeTextEditor?.document.uri.fsPath === path.join(dir, 'orders.test-report.md'), 5_000), 'the report opens');
	});

	test('REFRESH and STALE: the pipeline edited and saved: "changed since tested", an Information, the proposal stale, no summary', async () => {
		const doc = await open(pipeline);
		assert.ok(await untilTitles(doc.uri, IN_LINE_TITLES));
		const editor = vscode.window.activeTextEditor!;
		assert.ok(await editor.edit((e) => e.insert(new vscode.Position(doc.lineCount - 1, 0), '    timeout: 10s\n')));
		assert.ok(await doc.save());
		assert.ok(await untilTitles(doc.uri, ['Design: ready · 1 open deviation', 'Test: pass · changed since tested', 'Change: proposal stale']),
			`lenses: ${JSON.stringify(await titles(doc.uri))}`);
		assert.ok(await waitFor(() => linkDiagnostics(doc.uri).length === 1, 5_000));
		assert.deepStrictEqual(linkDiagnostics(doc.uri), [[0, vscode.DiagnosticSeverity.Information, 'The pipeline changed since it was tested.']]);
		assert.ok(await waitFor(() => api().designLinks.markFor(doc.uri) === 'warn', 10_000), `8.15: the yellow mark, not ${api().designLinks.markFor(doc.uri)}`);
		assert.ok(await waitFor(() => api().designLinks.statusFor().text === '$(link) Design: stale', 10_000), `status: ${JSON.stringify(api().designLinks.statusFor())}`);
		assert.ok(api().designLinks.statusFor().tooltip.includes('The pipeline changed since it was tested'));
		// A YAML that is no pipeline: the item hides.
		fs.writeFileSync(path.join(dir, 'plain.yaml'), 'name: x\n');
		await open(path.join(dir, 'plain.yaml'));
		assert.ok(await waitFor(() => !api().designLinks.statusFor().visible, 5_000), 'hidden for a non-pipeline');
	});

	test('MISMATCH and MALFORMED: a mismatch row is a Warning; a malformed report\'s lens opens it at its line', async () => {
		const report = path.join(dir, 'orders.test-report.md');
		const text = fs.readFileSync(report, 'utf8').replace('| Input | Reads orders from stdin | ok |', '| Input | Reads from Kafka | mismatch |');
		fs.writeFileSync(report, text);
		const doc = await open(pipeline);
		assert.ok(await untilTitles(doc.uri, ['Design: ready · 1 open deviation', 'Test: pass · current', 'Change: proposal ready']), `lenses: ${JSON.stringify(await titles(doc.uri))}`);
		assert.deepStrictEqual(linkDiagnostics(doc.uri), [[0, vscode.DiagnosticSeverity.Warning, 'Design check: Input: Reads from Kafka']]);

		// The report, rewritten on disk (the watcher), with an unknown header key on line 7.
		fs.writeFileSync(report, '---\nartifact: test-report\nformat: test-report@2\npipeline: orders\nstatus: ready\nproduced_by: rpcn-test@0.1.0\nbogus: 1\n---\n');
		assert.ok(await untilTitles(doc.uri, ['Design: ready · 1 open deviation', 'Test: malformed', 'Change: proposal ready']), `lenses: ${JSON.stringify(await titles(doc.uri))}`);
		assert.ok(await waitFor(() => linkDiagnostics(doc.uri).length === 0, 5_000));
		const malformed = (await ourLenses(doc.uri))[1];
		await runLens(malformed);
		assert.ok(await waitFor(() => vscode.window.activeTextEditor?.document.uri.fsPath === report, 5_000), 'the report opens');
		assert.strictEqual(vscode.window.activeTextEditor!.selection.active.line, 6, 'at line 7');
	});

	test('story 72 LENS_PICK: a failed, current report with a proposed change: a "Fix from the report" lens next to the test lens and a status pick entry, each running the assistant\'s fix on the pipeline; the test lens still opens the report', async () => {
		const report = path.join(dir, 'orders.test-report.md');
		fs.writeFileSync(report, `${fs.readFileSync(report, 'utf8').replace('**Verdict:** pass\n\n## Summary\n', '## Summary\n\n**Verdict:** fail\n')}\n## Proposed changes\n\n1. Retry the API on a 503\n   Cause: the dry run failed.\n\n\`\`\`diff\n--- a/orders.yaml\n+++ b/orders.yaml\n@@ -8,1 +8,2 @@\n     max_in_flight: 8\n+    retries: 3\n\`\`\`\n`);
		const doc = await open(pipeline);
		assert.ok(await untilTitles(doc.uri, ['Design: ready · 1 open deviation', 'Test: fail · current', 'Change: proposal ready']), `lenses: ${JSON.stringify(await titles(doc.uri))}`);
		const fix = async () => (await lenses(doc.uri)).find((l) => l.command?.command === FIX_FROM_REPORT_COMMAND);
		assert.ok(await waitForAsync(async () => (await fix()) !== undefined, 10_000), 'the fix lens');
		const lens = (await fix())!;
		assert.strictEqual(lens.command!.title, 'Fix from the report');
		assert.strictEqual(lens.range.start.line, 0);
		assert.deepStrictEqual((lens.command!.arguments ?? []).map((a: { fsPath?: string; path?: string }) => a.fsPath ?? a.path), [pipeline]);
		// Next to the test lens: after it, in VS Code's order of the provider's lenses.
		const order = (await lenses(doc.uri)).map((l) => l.command?.title ?? '');
		assert.strictEqual(order.indexOf('Fix from the report'), order.indexOf('Test: fail · current') + 1, JSON.stringify(order));
		assert.ok(await waitFor(() => api().designLinks.statusFor().text === '$(link) Design: test failed', 10_000), JSON.stringify(api().designLinks.statusFor()));
		assert.deepStrictEqual(api().designLinks.pickItems().map((p) => [p.label, p.description, path.basename(p.file), p.fix]), [
			['Design note', 'ready', 'orders.design.md', undefined], ['Test report', 'ready', 'orders.test-report.md', undefined],
			['Fix from the report', '1 proposed change', 'orders.yaml', true], ['Change proposal', 'ready', 'orders.change.md', undefined],
		]);
		// Choosing the pick's entry runs the assistant's Fix from the report on the pipeline: its own pick shows.
		const status = api().designLinks.status;
		const assistantView = api().assistant!.view;
		const originals = { pick: status.pick, info: status.info, fixPick: assistantView.pickFixItem };
		const fixPicks: string[][] = [];
		const messages: string[] = [];
		let choose = 'Fix from the report';
		status.pick = async (items) => items.find((i) => i.label.startsWith(choose));
		status.info = async (m) => messages.push(m);
		assistantView.pickFixItem = async (items) => {
			fixPicks.push(items.map((i) => i.label));
			return undefined;
		};
		await api().assistant!.setAccessForTest({ workspace: dir });
		try {
			await vscode.commands.executeCommand('redpandaConnect.designLinks.pick');
			assert.ok(await waitFor(() => fixPicks.length === 1, 10_000), 'the fix command ran');
			assert.deepStrictEqual(fixPicks, [['All 1 item', '1. Retry the API on a 503']]);
			assert.strictEqual(assistantView.attached, pipeline, 'on the pipeline');
			assert.ok(assistantView.detach());
			const [, testLens] = await ourLenses(doc.uri);
			await runLens(testLens);
			assert.ok(await waitFor(() => vscode.window.activeTextEditor?.document.uri.fsPath === report, 5_000), 'the test lens opens the report');
			// The pipeline changed: no fix lens; the pick's entry says why, in a message when chosen.
			await open(pipeline);
			fs.appendFileSync(pipeline, '# edited\n');
			assert.ok(await untilTitles(doc.uri, ['Design: ready · 1 open deviation', 'Test: fail · changed since tested', 'Change: proposal stale']), `lenses: ${JSON.stringify(await titles(doc.uri))}`);
			assert.strictEqual(await fix(), undefined);
			assert.ok(!api().designLinks.pickItems().some((p) => p.fix));
			const offEntry = api().designLinks.pickItems().find((p) => p.fixOff !== undefined);
			assert.strictEqual(offEntry?.label, `Fix from the report — ${REPORT_STALE_HINT}`);
			choose = 'Fix from the report —';
			await vscode.commands.executeCommand('redpandaConnect.designLinks.pick');
			assert.deepStrictEqual(messages, [`Fix from the report is off: ${REPORT_STALE_HINT}.`]);
			assert.strictEqual(fixPicks.length, 1, 'nothing ran');
		} finally {
			Object.assign(status, { pick: originals.pick, info: originals.info });
			assistantView.pickFixItem = originals.fixPick;
			assistantView.detach();
			await api().assistant!.setAccessForTest({ workspace: null });
		}
	});

	test('IN_LINE with no proposal: the two lenses and the summary', async () => {
		fs.rmSync(path.join(dir, 'orders.change.md'));
		const doc = await open(pipeline);
		assert.ok(await untilTitles(doc.uri, ['Design: ready · 1 open deviation', 'Test: pass · current', '$(check) In line with the design · 1 open deviation']),
			`lenses: ${JSON.stringify(await titles(doc.uri))}`);
	});

	test('REVERSE: the note has a lens "Pipeline: orders.yaml" that opens the pipeline', async () => {
		const note = await open(path.join(dir, 'orders.design.md'));
		assert.ok(await untilTitles(note.uri, ['Pipeline: orders.yaml']), `lenses: ${JSON.stringify(await titles(note.uri))}`);
		await runLens((await ourLenses(note.uri))[0]);
		assert.ok(await waitFor(() => vscode.window.activeTextEditor?.document.uri.fsPath === pipeline, 5_000), 'the pipeline opens');
		// A hand-off file with no sibling pipeline: no lens.
		fs.writeFileSync(path.join(dir, 'lone.change.md'), '---\n---\n');
		const lone = await open(path.join(dir, 'lone.change.md'));
		await new Promise((r) => setTimeout(r, 800));
		assert.deepStrictEqual(await titles(lone.uri), []);
	});

	test('OFF: no runs, no lenses; on again, they come back', async () => {
		const doc = await open(pipeline);
		assert.ok(await untilTitles(doc.uri, IN_LINE_TITLES));
		await config().update('enabled', false, vscode.ConfigurationTarget.Global);
		assert.ok(await untilTitles(doc.uri, []));
		await quiet();
		const runs = api().designLinks.runCount;
		await vscode.window.activeTextEditor!.edit((e) => e.insert(new vscode.Position(doc.lineCount - 1, 0), '# x\n'));
		await doc.save();
		await new Promise((r) => setTimeout(r, 800));
		assert.strictEqual(api().designLinks.runCount, runs, 'no run');
		assert.deepStrictEqual(linkDiagnostics(doc.uri), []);
		await config().update('enabled', true, vscode.ConfigurationTarget.Global);
		assert.ok(await waitForAsync(async () => (await titles(doc.uri)).length === 3, 30_000), 'back on');
	});

	test('NOT_PIPELINE: a YAML that is no Redpanda Connect config does not run', async () => {
		const file = path.join(dir, 'settings.yaml');
		fs.writeFileSync(file, 'name: x\nitems: [1, 2]\n');
		await quiet();
		const runs = api().designLinks.runCount;
		const doc = await open(file);
		await new Promise((r) => setTimeout(r, 800));
		assert.ok(!api().detection.isDetected(doc.uri));
		assert.strictEqual(api().designLinks.runCount, runs);
		assert.deepStrictEqual(await titles(doc.uri), []);
	});

	test('OVERRIDE: designLinks.scriptPath runs that script; a missing file logs one line and shows nothing', async () => {
		const copy = path.join(dir, 'tools', 'rpcn_check.py');
		fs.mkdirSync(path.dirname(copy));
		fs.copyFileSync(path.join(REPO_ROOT, 'assets', 'rpcn-skills', 'skills', 'rpcn-test', 'scripts', 'rpcn_check.py'), copy);
		await config().update('scriptPath', copy, vscode.ConfigurationTarget.Global);
		const doc = await open(pipeline);
		assert.ok(await untilTitles(doc.uri, IN_LINE_TITLES));
		const missing = path.join(dir, 'tools', 'missing.py');
		await config().update('scriptPath', missing, vscode.ConfigurationTarget.Global);
		assert.ok(await untilTitles(doc.uri, []));
		const lines = api().outputLines().filter((l) => l.startsWith('Design links: redpandaConnect.designLinks.scriptPath is not a file:'));
		assert.strictEqual(lines.length, 1, lines.join('\n'));
		assert.ok(lines[0].endsWith('missing.py'));
	});

	test('NO_UV: with uv not on PATH, no run and nothing shows', async () => {
		const doc = await open(pipeline);
		assert.ok(await untilTitles(doc.uri, IN_LINE_TITLES));
		await quiet();
		const runs = api().designLinks.runCount;
		const empty = makeTempDir('rpcn-design-links-path-');
		process.env.PATH = empty;
		try {
			await vscode.window.activeTextEditor!.edit((e) => e.insert(new vscode.Position(doc.lineCount - 1, 0), '# x\n'));
			await doc.save();
			assert.ok(await untilTitles(doc.uri, []), `lenses: ${JSON.stringify(await titles(doc.uri))}`);
			await quiet();
			assert.strictEqual(api().designLinks.runCount, runs, 'no run without uv');
			assert.ok(api().outputLines().includes(NO_UV_LINE), 'the line (logged once per session)');
		} finally {
			process.env.PATH = originalPath;
			fs.rmSync(empty, { recursive: true, force: true });
		}
	});
});
