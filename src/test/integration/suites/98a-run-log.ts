// Story 75: a local run's log in a Pipeline Logs tab, end to end in the stable run with a fake binary (as
// 98-metrics.ts). The fake's `run` writes `<config>.log` at its start, then each `<config>.more` (stdout)
// and `<config>.err` (stderr) the test drops, until it is stopped. The tab is read through its test seam
// (`runLog`: its posted messages, its rows, `receive` as the webview posts). The matrix rows: LIVE,
// LATE_OPEN, CHUNKS, STOPPED, CAP (more than 64 KiB, 10,050 lines), FILTER, RERUN, NOT_RUN, MASK, TWO_TABS
// and MENU. Story 78 (the one Show pipeline logs): BOTH, NEITHER, GRAPH and PALETTE. Story 79: EXPORT
// (to a temp file, with Open), BAR, AROUND, ERROR_LINK and EXITED. Story 80: Show pipeline logs for a local
// run (the run menu, the resolver) opens the Run Log view in the bottom panel (read through `runLog`'s view
// seams), beside the Cloud Pipeline Logs view (BESIDE), following the active pipeline file. In each, the run terminal's transcript is what the binary wrote, byte for byte, between the
// extension's own `$ …` and exit lines (as a run with no tab writes it). A rebind is covered by the unit tests.
import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as vscode from 'vscode';
import { LOGS_VIEW_ID, OPEN_EXPORT_ACTION, type LogsExportUi } from '../../../adapters/vscode/logsPanel';
import { endedMenuTitle, RUN_MENU_COMMAND, SHOW_LOG_ACTION, SHOW_METRICS_ACTION, SHOW_TERMINAL_ACTION, stopAction } from '../../../adapters/vscode/run';
import { AROUND_LINES, EXITED_STATUS, RUN_LOG_CAP, RUN_LOG_VIEW_ID, SHOW_RUN_LOG_COMMAND } from '../../../adapters/vscode/runLogsPanel';
import { SHOW_LOGS_COMMAND } from '../../../adapters/vscode/cloudView';
import {
	A_CLOUD_PIPELINE, ANOTHER_CLOUD_PIPELINE, localRunLabel, mappedCloudLabel, PIPELINE_LOGS_PICK_TITLE, runAndShowLabel, type PipelineLogsPickItem, type PipelineLogsUi,
} from '../../../adapters/vscode/pipelineLogs';
import { serializeMapping } from '../../../adapters/cloud/sidecar';
import { nodeSupported } from '../../../adapters/logs/runtime';
import { NO_FILTER, slotBounds, slotWindowText, type LogsHostMessage } from '../../../shared/logsProtocol';
import { type ExtensionApi } from '../../../extension';
import { connectScript, fixtureBodies, makeTempDir, writeFakeBinary } from '../../helpers/fakeBinary';
import { EXTENSION_ID, waitFor } from '../helpers';

const CONFIG = 'input:\n  generate:\n    mapping: root = "tick"\noutput:\n  drop: {}\n';
const STOPPED_LINE = 'Redpanda Connect stopped (exit code 0).\n';
const TRANSCRIPT_LIMIT = 65_536;

suite('Local run log (integration, story 75)', function () {
	this.timeout(120_000);
	let dir: string;
	const originalPath = process.env.PATH;
	const api = () => vscode.extensions.getExtension<ExtensionApi>(EXTENSION_ID)!.exports;
	const runLog = () => api().runLog!;
	const config = () => vscode.workspace.getConfiguration('redpandaConnect');

	async function open(name: string, log = ''): Promise<vscode.TextDocument> {
		const file = path.join(dir, name);
		fs.writeFileSync(file, CONFIG);
		fs.writeFileSync(`${file}.log`, log);
		const doc = await vscode.workspace.openTextDocument(file);
		await vscode.window.showTextDocument(doc);
		assert.ok(await waitFor(() => api().detection.isDetected(doc.uri), 5_000));
		return doc;
	}

	async function runAndWait(doc: vscode.TextDocument): Promise<void> {
		await vscode.commands.executeCommand('redpandaConnect.run', doc.uri);
		assert.ok(await waitFor(() => api().run.phaseOf(doc.uri) === 'running', 15_000));
	}

	async function stop(doc: vscode.TextDocument): Promise<void> {
		await vscode.commands.executeCommand('redpandaConnect.stop', doc.uri);
		assert.ok(await waitFor(() => api().run.phaseOf(doc.uri) === 'exited', 15_000));
	}

	/** Has the running fake write `text` to stdout (`.more`) or stderr (`.err`), and waits until it did. */
	async function emit(doc: vscode.TextDocument, text: string, stream: 'more' | 'err' = 'more'): Promise<void> {
		const target = `${doc.uri.fsPath}.${stream}`;
		assert.ok(await waitFor(() => !fs.existsSync(target), 10_000), 'the previous write was taken');
		fs.writeFileSync(`${target}.tmp`, text);
		fs.renameSync(`${target}.tmp`, target);
		assert.ok(await waitFor(() => !fs.existsSync(target), 10_000), `the fake wrote ${JSON.stringify(text)}`);
	}

	/** The run terminal's transcript after the `$ …` line. */
	const written = (doc: vscode.TextDocument) => {
		const t = api().run.outputOf(doc.uri) ?? '';
		return t.slice(t.indexOf('\n') + 1);
	};
	const messages = (doc: vscode.TextDocument) => runLog().rows(doc.uri).map((r) => r.message);
	const lastOf = <T extends LogsHostMessage['type']>(doc: vscode.TextDocument, type: T) =>
		[...runLog().posted(doc.uri)].reverse().find((m) => m.type === type) as Extract<LogsHostMessage, { type: T }> | undefined;
	const close = (doc: vscode.TextDocument) => runLog().panelOf(doc.uri)?.dispose();
	/** Whether a row with `message` was posted to the tab (live in an `append`, or in a `show` when the page's `ready` came first). */
	const postedRow = (doc: vscode.TextDocument, message: string) =>
		runLog().posted(doc.uri).some((m) => (m.type === 'append' || m.type === 'show') && m.rows.some((r) => r.message === message));
	/** Story 80: whether the Run Log view shows `doc`. */
	const inView = (doc: vscode.TextDocument) => runLog().viewFile()?.toString() === doc.uri.toString();
	/** Story 80: whether a row with `message` was posted to the Run Log view. */
	const viewPostedRow = (message: string) =>
		runLog().viewPosted().some((m) => (m.type === 'append' || m.type === 'show') && m.rows.some((r) => r.message === message));

	suiteSetup(async () => {
		await vscode.extensions.getExtension<ExtensionApi>(EXTENSION_ID)!.activate();
		const fixtures = fixtureBodies('4.112.0');
		process.env.PATH = (originalPath ?? '').split(path.delimiter)
			.filter((d) => d && !['rpk', 'redpanda-connect'].some((b) => fs.existsSync(path.join(d, b))))
			.join(path.delimiter);
		dir = makeTempDir('rpcn-run-log-');
		const run = [
			// The tools it uses (`cat`, `rm`, `sleep`) may sit beside an `rpk` the narrowed PATH leaves out.
			`PATH='${(originalPath ?? '').replace(/'/g, `'\\''`)}'`,
			`trap 'exit 0' INT`,
			'if [ -f "$last.log" ]; then cat "$last.log"; fi',
			'while :; do',
			'  if [ -f "$last.more" ]; then cat "$last.more"; rm -f "$last.more"; fi',
			'  if [ -f "$last.err" ]; then cat "$last.err" >&2; rm -f "$last.err"; fi',
			'  sleep 0.05',
			'done',
		].join('\n');
		const bin = writeFakeBinary(dir, 'redpanda-connect', connectScript({ version: '4.112.0', ...fixtures, run }));
		await config().update('binaryPath', bin, vscode.ConfigurationTarget.Global);
		assert.ok(await waitFor(() => api().redpandaConnect.state.kind === 'ok'
			&& (api().redpandaConnect.state as { path: string }).path === bin, 30_000));
		assert.ok(api().runLog, 'the test seam is there in test mode');
	});

	suiteTeardown(async () => {
		await vscode.commands.executeCommand('workbench.action.closePanel');
		await vscode.commands.executeCommand('workbench.action.closeAllEditors');
		vscode.window.terminals.filter((t) => t.name.startsWith('Redpanda Connect: ')).forEach((t) => t.dispose());
		process.env.PATH = originalPath;
		await config().update('binaryPath', undefined, vscode.ConfigurationTarget.Global);
		fs.rmSync(dir, { recursive: true, force: true });
	});

	test('LATE_OPEN / LIVE / CHUNKS / STOPPED: 30 lines before Show log are there; new ones appended live, plain ones raw; a split line and a partial one at exit are one row each; a stop keeps the rows', async () => {
		const lines = Array.from({ length: 30 }, (_v, i) => (i % 3 === 0
			? `time="2026-12-18T10:00:${String(i).padStart(2, '0')}Z" level=info msg="logfmt ${i}" path=root.input`
			: i % 3 === 1 ? JSON.stringify({ level: 'warn', msg: `json ${i}`, label: 'j' }) : `plain ${i}`));
		const log = `${lines.join('\n')}\n`;
		const doc = await open('live.yaml', log);
		await runAndWait(doc);
		assert.ok(await waitFor(() => runLog().rows(doc.uri).length === 30, 10_000), `30 lines: ${runLog().rows(doc.uri).length}`);
		assert.ok(!runLog().isOpen(doc.uri), 'a run does not open the tab');
		await vscode.commands.executeCommand(SHOW_RUN_LOG_COMMAND);
		assert.ok(runLog().isOpen(doc.uri));
		const show = lastOf(doc, 'show')!;
		assert.strictEqual(show.title, 'Local run · live.yaml');
		assert.deepStrictEqual(show.rows.map((r) => r.message), lines.map((l, i) => (i % 3 === 0 ? `logfmt ${i}` : i % 3 === 1 ? `json ${i}` : l)));
		assert.deepStrictEqual(show.rows.slice(0, 3).map((r) => [r.level, r.instance, r.raw ?? false]), [['INFO', 'root.input', false], ['WARN', 'j', false], ['', '', true]]);
		assert.strictEqual(show.rows[0].time, Date.parse('2026-12-18T10:00:00Z'));
		assert.deepStrictEqual(show.state.counts.levels, { error: 0, warn: 10, info: 10, debug: 0, other: 10 });
		// LIVE: a new line, from stderr too.
		await emit(doc, 'level=error msg="fresh" path=root.output\n');
		await emit(doc, 'on stderr\n', 'err');
		assert.ok(await waitFor(() => messages(doc).slice(-2).join('|') === 'fresh|on stderr', 5_000), messages(doc).slice(-3).join('|'));
		assert.ok(await waitFor(() => postedRow(doc, 'on stderr'), 5_000), 'posted live');
		// CHUNKS: one line in two writes.
		await emit(doc, 'level=debug msg="spl');
		await emit(doc, 'it line"\n');
		await emit(doc, 'no newline at exit');
		assert.ok(await waitFor(() => messages(doc).at(-1) === 'split line', 5_000), messages(doc).slice(-2).join('|'));
		await stop(doc);
		assert.ok(await waitFor(() => messages(doc).at(-1) === 'no newline at exit', 5_000), messages(doc).slice(-2).join('|'));
		assert.strictEqual(messages(doc).length, 34, 'the rows stay after the stop');
		assert.ok(await waitFor(() => lastOf(doc, 'status')?.status === EXITED_STATUS, 5_000));
		// The terminal got exactly what the binary wrote.
		assert.strictEqual(written(doc), `${log}level=error msg="fresh" path=root.output\non stderr\nlevel=debug msg="split line"\nno newline at exit${STOPPED_LINE}`);

		// RERUN: the rows start over.
		fs.writeFileSync(`${doc.uri.fsPath}.log`, 'level=info msg="second run"\n');
		await runAndWait(doc);
		assert.ok(await waitFor(() => messages(doc).join('|') === 'second run', 10_000), messages(doc).slice(0, 3).join('|'));
		assert.deepStrictEqual(lastOf(doc, 'show')!.rows.map((r) => r.message).filter((m) => m !== 'second run'), [], 'the new run\'s show holds none of the old rows');
		await stop(doc);
		close(doc);
	});

	test('CAP / FILTER: more than 64 KiB, 10,050 lines: the last 10,000 rows, 50 dropped; a level and a search keep only matching rows with per-level counts; the transcript as written', async () => {
		const lines = Array.from({ length: RUN_LOG_CAP + 50 }, (_v, i) => (i % 3 === 0
			? `level=info msg="logfmt line ${i}" path=root.pipeline.processors.0`
			: i % 3 === 1 ? JSON.stringify({ level: 'warn', msg: `json line ${i}` }) : `plain line ${i}`));
		const log = `${lines.join('\n')}\n`;
		assert.ok(log.length > TRANSCRIPT_LIMIT);
		const doc = await open('cap.yaml', log);
		await runAndWait(doc);
		assert.ok(await waitFor(() => runLog().droppedOf(doc.uri) === 50, 20_000), `dropped: ${runLog().droppedOf(doc.uri)}`);
		await vscode.commands.executeCommand(SHOW_RUN_LOG_COMMAND, doc.uri);
		const show = lastOf(doc, 'show')!;
		assert.strictEqual(show.rows.length, RUN_LOG_CAP);
		assert.strictEqual(show.dropped, 50);
		const messageOf = (l: string) => (l.startsWith('{') ? (JSON.parse(l) as { msg: string }).msg : l.startsWith('level=') ? /msg="([^"]*)"/.exec(l)![1] : l);
		assert.deepStrictEqual(show.rows.map((r) => r.message), lines.slice(50).map(messageOf), 'the newest 10,000, in order');
		assert.strictEqual(show.state.counts.total, RUN_LOG_CAP);
		// FILTER: warn only, searching "line 99".
		await runLog().receive(doc.uri, { type: 'filterChanged', filter: { ...NO_FILTER, levels: ['warn'], text: 'line 99' } });
		const filtered = lastOf(doc, 'show')!;
		const expected = lines.slice(50).filter((l) => l.startsWith('{') && l.includes('line 99')).map(messageOf);
		assert.ok(expected.length > 0);
		assert.deepStrictEqual(filtered.rows.map((r) => r.message), expected);
		const kept = lines.slice(50);
		assert.deepStrictEqual(filtered.state.counts, {
			levels: { error: 0, warn: kept.filter((l) => l.startsWith('{')).length, info: kept.filter((l) => l.startsWith('level=')).length, debug: 0, other: kept.filter((l) => l.startsWith('plain')).length },
			total: RUN_LOG_CAP, matched: expected.length,
		});
		await runLog().receive(doc.uri, { type: 'filterChanged', filter: NO_FILTER });
		await stop(doc);
		assert.strictEqual(api().run.outputOf(doc.uri), `${log}${STOPPED_LINE}`.slice(-TRANSCRIPT_LIMIT), 'the transcript is the last 64 KiB written');
		close(doc);
	});

	test('NOT_RUN: Show log on a file that has not run: the not-run state with Run; Run starts it and its lines come', async () => {
		const doc = await open('never.yaml', 'level=info msg="now it runs"\n');
		await vscode.commands.executeCommand(SHOW_RUN_LOG_COMMAND);
		assert.deepStrictEqual(lastOf(doc, 'show')!.state.panelState, { kind: 'notRun', file: 'never.yaml' });
		assert.deepStrictEqual(lastOf(doc, 'show')!.rows, []);
		await runLog().receive(doc.uri, { type: 'runRequested' });
		assert.ok(await waitFor(() => api().run.phaseOf(doc.uri) === 'running', 15_000), 'Run started it');
		assert.ok(await waitFor(() => messages(doc).join('|') === 'now it runs', 10_000));
		assert.deepStrictEqual(lastOf(doc, 'show')!.state.panelState, { kind: 'none' });
		await stop(doc);
		close(doc);
	});

	test('MASK: a secret value and the home folder are masked in the row, the search and the copy (a secret loaded later too)', async () => {
		const secret = 'tok-75-run-log-secret';
		const home = os.homedir();
		const doc = await open('mask.yaml', `level=info msg="using ${secret}" file=${home}/project/x.yaml\n`);
		const secrets = api().secrets!;
		try {
			await runAndWait(doc);
			await vscode.commands.executeCommand(SHOW_RUN_LOG_COMMAND, doc.uri);
			assert.ok(await waitFor(() => messages(doc).length === 1, 10_000));
			assert.deepStrictEqual(runLog().rows(doc.uri)[0].fields, [['file', '~/project/x.yaml']]);
			assert.ok(await secrets.set(undefined, 'RUN_LOG_75', secret));
			assert.ok(await waitFor(() => lastOf(doc, 'show')?.rows[0]?.message === 'using •••••', 10_000), JSON.stringify(lastOf(doc, 'show')?.rows[0]));
			await runLog().receive(doc.uri, { type: 'filterChanged', filter: { ...NO_FILTER, text: 'tok-75' } });
			assert.deepStrictEqual(lastOf(doc, 'show')!.rows, [], 'the search does not find the masked value');
			await runLog().receive(doc.uri, { type: 'filterChanged', filter: NO_FILTER });
			await runLog().receive(doc.uri, { type: 'copyRequested', id: lastOf(doc, 'show')!.rows[0].id });
			const copied = await vscode.env.clipboard.readText();
			assert.strictEqual(copied, 'level=info msg="using •••••" file=~/project/x.yaml');
			assert.ok(!written(doc).includes('•••••'), 'the terminal is not masked');
			// Removed: the value stays masked in the row, the search and the copy.
			const shows = runLog().posted(doc.uri).filter((m) => m.type === 'show').length;
			assert.ok(await secrets.remove(undefined, 'RUN_LOG_75'));
			assert.ok(await waitFor(() => runLog().posted(doc.uri).filter((m) => m.type === 'show').length > shows, 10_000), 'posted again after the removal');
			assert.strictEqual(lastOf(doc, 'show')!.rows[0].message, 'using •••••');
			await runLog().receive(doc.uri, { type: 'filterChanged', filter: { ...NO_FILTER, text: 'tok-75' } });
			assert.deepStrictEqual(lastOf(doc, 'show')!.rows, [], 'the search still does not find it');
			await runLog().receive(doc.uri, { type: 'filterChanged', filter: NO_FILTER });
			await vscode.env.clipboard.writeText('');
			await runLog().receive(doc.uri, { type: 'copyRequested', id: lastOf(doc, 'show')!.rows[0].id });
			assert.strictEqual(await vscode.env.clipboard.readText(), 'level=info msg="using •••••" file=~/project/x.yaml');
			await stop(doc);
		} finally {
			await secrets.remove(undefined, 'RUN_LOG_75');
			close(doc);
		}
	});

	test('TWO_TABS / MENU / BESIDE: the run status bar menu offers Stop, Show pipeline metrics and Show pipeline logs (story 78); story 80: it opens the Run Log view; the Cloud Pipeline Logs view shows beside it and both work', async () => {
		const doc = await open('menu.yaml', 'level=info msg="first"\n');
		await runAndWait(doc);
		const original = api().run.ui;
		const menus: (readonly string[])[] = [];
		api().run.ui = { menu: async (_title, entries) => { menus.push(entries); return SHOW_LOG_ACTION; } };
		try {
			await vscode.commands.executeCommand(RUN_MENU_COMMAND, doc.uri);
		} finally {
			api().run.ui = original;
		}
		assert.deepStrictEqual(menus, [[stopAction('menu.yaml'), SHOW_METRICS_ACTION, SHOW_LOG_ACTION]]);
		assert.strictEqual(SHOW_LOG_ACTION, 'Show pipeline logs');
		assert.ok(inView(doc), 'Show pipeline logs showed the file in the Run Log view');
		assert.ok(!runLog().isOpen(doc.uri), 'not the editor tab');
		assert.ok(await waitFor(() => runLog().viewVisible(), 10_000), 'the view is focused');
		assert.strictEqual(runLog().viewDescription(), 'menu.yaml');
		assert.ok(await waitFor(() => viewPostedRow('first'), 10_000));
		// BESIDE: the Cloud view, with no pipeline: it shows as before, and the Run Log view goes on.
		const cloudTitle = api().logs!.title;
		await vscode.commands.executeCommand(`${LOGS_VIEW_ID}.focus`);
		assert.ok(await waitFor(() => api().logs!.visible, 10_000), 'the Cloud view is visible');
		assert.strictEqual(api().logs!.title, cloudTitle, 'the Cloud view shows what it showed');
		assert.ok(runLog().viewVisible(), 'both open together');
		await emit(doc, 'level=info msg="with both open"\n');
		assert.ok(await waitFor(() => viewPostedRow('with both open'), 5_000), JSON.stringify(runLog().viewPosted().map((m) => m.type)));
		assert.ok(inView(doc));
		await stop(doc);
		await vscode.commands.executeCommand('workbench.action.closePanel');
		close(doc);
		const pkg = vscode.extensions.getExtension(EXTENSION_ID)!.packageJSON as { contributes: { menus: { commandPalette: { command: string; when?: string }[] } } };
		// Story 78: hidden from the palette (the one Show pipeline logs is there); the menu and the tests still use it.
		assert.deepStrictEqual(pkg.contributes.menus.commandPalette.filter((m) => m.command === SHOW_RUN_LOG_COMMAND).map((m) => m.when), ['false']);
	});

	// --- story 78: the one Show pipeline logs ---

	/** Runs `body` with the resolver's pick answering `answer` (a label; `undefined`: Escape), the picks recorded. */
	async function withPick<T>(answer: string | undefined, body: (picks: (readonly PipelineLogsPickItem[])[]) => Promise<T>): Promise<T> {
		const resolver = api().pipelineLogs!;
		const original: PipelineLogsUi = resolver.ui;
		const picks: (readonly PipelineLogsPickItem[])[] = [];
		resolver.ui = {
			pick: async (title, items) => {
				assert.strictEqual(title, PIPELINE_LOGS_PICK_TITLE);
				picks.push(items);
				return items.find((i) => i.label === answer);
			},
		};
		try {
			return await body(picks);
		} finally {
			resolver.ui = original;
		}
	}

	test('story 78, BOTH: a file that ran and has a .cloud.json: a pick of its local run, its Cloud pipeline and Another Cloud pipeline…; Local opens the Run Log view (story 80), Cloud goes to the Cloud flow for it; Escape opens nothing', async () => {
		const doc = await open('both.yaml', 'level=info msg="both ran"\n');
		fs.writeFileSync(`${doc.uri.fsPath}.cloud.json`, serializeMapping({ clusterId: 'cboth', pipelineId: 'pboth', clusterName: 'rpc-vilnius', pipelineName: 'both-pipe' }));
		const cloud = api().cloud!;
		const originalUi = cloud.ui;
		const infos: string[] = [];
		try {
			await runAndWait(doc);
			assert.ok(runLog().ran(doc.uri));
			await withPick(localRunLabel('both.yaml'), async (picks) => {
				assert.deepStrictEqual(await vscode.commands.executeCommand(SHOW_LOGS_COMMAND), { kind: 'local', uri: doc.uri });
				assert.deepStrictEqual(picks.map((p) => p.map((i) => i.label)), [[localRunLabel('both.yaml'), mappedCloudLabel('both-pipe', 'rpc-vilnius'), ANOTHER_CLOUD_PIPELINE]]);
			});
			assert.ok(inView(doc), 'the Run Log view');
			assert.ok(!runLog().isOpen(doc.uri), 'not the editor tab');
			assert.ok(await waitFor(() => runLog().viewVisible(), 10_000), 'the view is focused');
			assert.ok(await waitFor(() => messages(doc).includes('both ran'), 10_000));
			/** The titles of the view's shows (its page's own `ready`, after it is shown again, posts one too). */
			const viewShowTitles = () => runLog().viewPosted().flatMap((m) => (m.type === 'show' ? [m.title] : []));
			// The palette's file: the active editor (shown again after the tab).
			await vscode.window.showTextDocument(doc);
			const before = viewShowTitles().length;
			await withPick(undefined, async () => {
				assert.deepStrictEqual(await vscode.commands.executeCommand(SHOW_LOGS_COMMAND), { kind: 'notStarted' });
			});
			assert.ok(!runLog().isOpen(doc.uri), 'CANCEL: nothing opened');
			assert.ok(inView(doc), 'CANCEL: the view\'s file is unchanged');
			assert.deepStrictEqual(viewShowTitles().slice(before).filter((t) => t !== 'Local run · both.yaml'), [], 'CANCEL: no other file shown');
			// The Cloud entry: the Cloud flow for this file (no account here: Connect is offered; declined, nothing).
			await vscode.window.showTextDocument(doc);
			cloud.ui = { ...originalUi, info: async (m) => { infos.push(m); return undefined; }, error: async (m) => { infos.push(m); return undefined; } };
			const result = await withPick(mappedCloudLabel('both-pipe', 'rpc-vilnius'), async () => vscode.commands.executeCommand<{ kind: string }>(SHOW_LOGS_COMMAND));
			if (nodeSupported()) {
				assert.deepStrictEqual(result, { kind: 'notStarted' });
				assert.deepStrictEqual(infos, ['No Redpanda Cloud service account is connected.']);
			} else {
				assert.strictEqual(result?.kind, 'notSupported');
			}
			assert.ok(!runLog().isOpen(doc.uri));
			assert.ok(inView(doc), 'the Cloud entry leaves the view\'s file');
			await stop(doc);
		} finally {
			cloud.ui = originalUi;
			fs.rmSync(`${doc.uri.fsPath}.cloud.json`, { force: true });
			close(doc);
		}
	});

	test('story 78, NEITHER: a file that has not run and has no .cloud.json: Run <file> and show its log runs it and shows it in the Run Log view (story 80)', async () => {
		const doc = await open('neither-78.yaml', 'level=info msg="run from the pick"\n');
		assert.ok(!runLog().ran(doc.uri));
		await withPick(runAndShowLabel('neither-78.yaml'), async (picks) => {
			assert.deepStrictEqual(await vscode.commands.executeCommand(SHOW_LOGS_COMMAND), { kind: 'local', uri: doc.uri });
			assert.deepStrictEqual(picks.map((p) => p.map((i) => i.label)), [[runAndShowLabel('neither-78.yaml'), A_CLOUD_PIPELINE]]);
		});
		assert.ok(await waitFor(() => api().run.phaseOf(doc.uri) === 'running', 15_000), 'it runs');
		assert.ok(inView(doc), 'the Run Log view');
		assert.ok(!runLog().isOpen(doc.uri), 'not the editor tab');
		assert.ok(await waitFor(() => runLog().viewVisible(), 10_000), 'the view is focused');
		assert.ok(await waitFor(() => viewPostedRow('run from the pick'), 10_000));
		await stop(doc);
		close(doc);
	});

	test('story 78, GRAPH: Open Pipeline Logs in a graph goes by the graph\'s file (not the active editor): story 80: the Run Log view on it, as the palette for that file', async () => {
		const doc = await open('graph-logs.yaml', 'level=info msg="from the graph"\n');
		await runAndWait(doc);
		await vscode.commands.executeCommand('redpandaConnect.showGraph', doc.uri);
		const handle = api().graphPanels.panelFor(doc.uri)!;
		assert.ok(handle, 'a graph panel');
		const other = await open('graph-other.yaml');
		try {
			await withPick(undefined, async (picks) => {
				await handle.receive({ type: 'logsRequested' });
				assert.deepStrictEqual(picks, [], 'ran, not mapped: no pick');
			});
			assert.ok(await waitFor(() => inView(doc), 10_000), 'the view on the graph\'s file');
			assert.ok(!runLog().isOpen(doc.uri) && !runLog().isOpen(other.uri), 'no editor tab');
			assert.ok(await waitFor(() => viewPostedRow('from the graph'), 10_000));
		} finally {
			await stop(doc);
			handle.panel.dispose();
			close(doc);
		}
	});

	test('story 78, PALETTE: one Show pipeline logs (and the log-access commands), no Show log', () => {
		const pkg = vscode.extensions.getExtension(EXTENSION_ID)!.packageJSON as {
			contributes: { commands: { command: string; title: string }[]; menus: { commandPalette: { command: string; when?: string }[] } };
		};
		const hidden = new Set(pkg.contributes.menus.commandPalette.filter((m) => m.when === 'false').map((m) => m.command));
		const titles = pkg.contributes.commands.filter((c) => !hidden.has(c.command) && /log/i.test(c.title)).map((c) => c.title);
		assert.deepStrictEqual(titles.filter((t) => !/log access/i.test(t)), ['Show pipeline logs']);
		assert.ok(!titles.includes('Show log'));
	});

	// --- story 80: the Run Log view ---

	test('story 80, VIEW / FOLLOW / NOT_PIPELINE / OPEN_IN_EDITOR: the Run Log view beside Pipeline Logs; focused, it follows the active pipeline file, keeps it with a note for another file; Open in editor opens the tab', async () => {
		const pkg = vscode.extensions.getExtension(EXTENSION_ID)!.packageJSON as { contributes: { views: Record<string, { id: string; name: string; type?: string }[]> } };
		assert.deepStrictEqual(pkg.contributes.views.redpandaConnectLogs.map((v) => [v.id, v.name, v.type]), [[LOGS_VIEW_ID, 'Pipeline Logs', 'webview'], [RUN_LOG_VIEW_ID, 'Run Log', 'webview']]);
		const first = await open('follow-a-80.yaml', 'level=info msg="from a"\n');
		const second = await open('follow-b-80.yaml');
		const notes = path.join(dir, 'notes-80.md');
		fs.writeFileSync(notes, '# notes\n');
		try {
			await runAndWait(first);
			await vscode.window.showTextDocument(first);
			await vscode.commands.executeCommand(`${RUN_LOG_VIEW_ID}.focus`);
			assert.ok(await waitFor(() => runLog().viewVisible(), 10_000), 'the view is shown');
			assert.ok(await waitFor(() => inView(first), 5_000), 'on the active pipeline file');
			assert.ok(await waitFor(() => viewPostedRow('from a'), 10_000), 'its lines');
			// FOLLOW: another pipeline file (not run): the not-run state.
			await vscode.window.showTextDocument(second);
			assert.ok(await waitFor(() => inView(second), 5_000));
			assert.deepStrictEqual(runLog().viewStateOfView()!.panelState, { kind: 'notRun', file: 'follow-b-80.yaml' });
			assert.ok(await waitFor(() => runLog().viewDescription() === 'follow-b-80.yaml', 5_000));
			// NOT_PIPELINE: a Markdown file keeps it, with the note.
			await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(notes));
			assert.ok(await waitFor(() => runLog().viewStateOfView()?.followNote === 'Showing the last pipeline file: follow-b-80.yaml', 5_000));
			assert.ok(inView(second));
			// OPEN_IN_EDITOR.
			await vscode.window.showTextDocument(first);
			assert.ok(await waitFor(() => inView(first), 5_000));
			assert.strictEqual(runLog().viewStateOfView()!.followNote, null);
			await runLog().receiveView({ type: 'openInEditorRequested' });
			assert.ok(runLog().isOpen(first.uri), 'the editor tab');
			// WEBVIEW_FOCUS: the Log: tab is active, the view keeps its file.
			assert.ok(inView(first));
			// CLOSE: closing the editor tab never touches the view.
			close(first);
			assert.ok(inView(first) && runLog().viewRows().some((r) => r.message === 'from a'));
			await stop(first);
		} finally {
			close(first);
			fs.rmSync(notes, { force: true });
			await vscode.commands.executeCommand('workbench.action.closeAllEditors');
		}
	});

	// --- story 79: Export…, the strip, around a line, the error link, the ended run's menu ---

	/** Runs `body` with the run status bar menu answering `answer`, the menus shown recorded. */
	async function withRunMenu(answer: string | undefined, body: (menus: [string, readonly string[]][]) => Promise<void>): Promise<void> {
		const original = api().run.ui;
		const menus: [string, readonly string[]][] = [];
		api().run.ui = { menu: async (title, entries) => { menus.push([title, entries]); return answer; } };
		try {
			await body(menus);
		} finally {
			api().run.ui = original;
		}
	}

	test('story 79, EXPORT: a filter on, 3 of 40 lines shown, a secret in one: the .jsonl holds those 3, masked, oldest first; "Exported 3 lines …" with Open, which opens it', async () => {
		const secret = 'tok-79-export-secret';
		const lines = Array.from({ length: 40 }, (_v, i) => ([7, 21, 33].includes(i)
			? `level=error msg="failed ${i}${i === 21 ? ` with ${secret}` : ''}" path=root.output`
			: i % 2 === 0 ? `level=info msg="ok ${i}"` : `plain ${i}`));
		const doc = await open('export-79.yaml', `${lines.join('\n')}\n`);
		const secrets = api().secrets!;
		const exportDir = makeTempDir('rpcn-run-log-export-');
		const original = runLog().exportUi;
		try {
			assert.ok(await secrets.set(undefined, 'RUN_LOG_79', secret));
			await runAndWait(doc);
			assert.ok(await waitFor(() => runLog().rows(doc.uri).length === 40, 10_000));
			await vscode.commands.executeCommand(SHOW_RUN_LOG_COMMAND, doc.uri);
			await runLog().receive(doc.uri, { type: 'filterChanged', filter: { ...NO_FILTER, levels: ['error'] } });
			assert.deepStrictEqual(messages(doc), ['failed 7', 'failed 21 with •••••', 'failed 33']);
			const file = vscode.Uri.file(path.join(exportDir, 'export-79.jsonl'));
			const seen: { saves: vscode.SaveDialogOptions[]; infos: string[]; errors: string[] } = { saves: [], infos: [], errors: [] };
			const ui: LogsExportUi = {
				save: async (o) => { seen.saves.push(o); return file; },
				info: async (m) => { seen.infos.push(m); return OPEN_EXPORT_ACTION; },
				error: async (m) => { seen.errors.push(m); return undefined; },
			};
			runLog().exportUi = ui;
			await runLog().receive(doc.uri, { type: 'exportRequested' });
			const text = fs.readFileSync(file.fsPath, 'utf8');
			assert.ok(!text.includes(secret), 'the secret is masked');
			const written79 = text.trimEnd().split('\n').map((l) => JSON.parse(l) as { level: string; message: string; path: string; time: string });
			assert.deepStrictEqual(written79.map((l) => [l.level, l.message, l.path]), [['ERROR', 'failed 7', 'root.output'], ['ERROR', 'failed 21 with •••••', 'root.output'], ['ERROR', 'failed 33', 'root.output']]);
			assert.ok(written79.every((l) => Number.isFinite(Date.parse(l.time))));
			assert.match(path.basename(seen.saves[0].defaultUri!.path), /^export-79-\d{8}-\d{4}\.jsonl$/);
			assert.deepStrictEqual(seen.infos, ['Exported 3 lines matching the filter (levels Error) to export-79.jsonl.']);
			assert.strictEqual(seen.errors.length, 0, seen.errors.join('|'));
			assert.ok(await waitFor(() => vscode.window.activeTextEditor?.document.uri.fsPath === file.fsPath, 10_000), 'Open opened the file');
			// EXPORT_RAW: the whole run, logfmt and plain lines, each a JSON object.
			await runLog().receive(doc.uri, { type: 'filterChanged', filter: NO_FILTER });
			await runLog().receive(doc.uri, { type: 'exportRequested' });
			const all = fs.readFileSync(file.fsPath, 'utf8').trimEnd().split('\n').map((l) => JSON.parse(l) as { message: string });
			assert.strictEqual(all.length, 40);
			assert.strictEqual(all[1].message, 'plain 1');
			// EXPORT_FAIL.
			runLog().exportUi = { ...ui, save: async () => vscode.Uri.file(path.join(exportDir, 'missing-dir', 'x.jsonl')).with({ scheme: 'nope-79' }) };
			await runLog().receive(doc.uri, { type: 'exportRequested' });
			assert.strictEqual(seen.errors.length, 1);
			assert.ok(seen.errors[0].startsWith('Could not export the lines: '), seen.errors[0]);
			await stop(doc);
		} finally {
			runLog().exportUi = original;
			await secrets.remove(undefined, 'RUN_LOG_79');
			await vscode.commands.executeCommand('workbench.action.closeAllEditors');
			close(doc);
			fs.rmSync(exportDir, { recursive: true, force: true });
		}
	});

	test('story 79, BAR: the strip counts the lines per minute; a bar shows only its window, named, and a new line outside it is not appended; Show the whole run returns', async () => {
		const base = Math.floor(Date.now() / 60_000) * 60_000 - 3 * 60_000;
		const iso = (offset: number) => new Date(base + offset).toISOString();
		const lines = [
			`time="${iso(10_000)}" level=info msg="m0"`, `time="${iso(70_000)}" level=info msg="m1"`,
			`time="${iso(100_000)}" level=error msg="m1 error"`, `time="${iso(130_000)}" level=info msg="m2"`,
		];
		const doc = await open('bar-79.yaml', `${lines.join('\n')}\n`);
		try {
			await runAndWait(doc);
			await vscode.commands.executeCommand(SHOW_RUN_LOG_COMMAND, doc.uri);
			// Counted once the tab has posted them (the strip is the tab's).
			assert.ok(await waitFor(() => runLog().viewStateOf(doc.uri)?.counts.total === 4, 10_000));
			const strip = runLog().viewStateOf(doc.uri)!.strip!;
			assert.ok(strip && strip.size === 60_000, `per minute: ${JSON.stringify(strip)}`);
			assert.strictEqual(strip.start, base);
			assert.deepStrictEqual(strip.total.slice(0, 3), [1, 2, 1]);
			assert.deepStrictEqual(strip.errors.slice(0, 3), [0, 1, 0], 'the ERROR bar is marked');
			const bar = slotBounds(strip, strip.total.length, 1);
			await runLog().receive(doc.uri, { type: 'slotChosen', from: bar.from, to: bar.to });
			assert.deepStrictEqual(messages(doc), ['m1', 'm1 error']);
			assert.deepStrictEqual(lastOf(doc, 'show')!.state.window, { kind: 'slot', label: slotWindowText(bar.from, bar.to + 1) });
			await emit(doc, `time="${iso(140_000)}" level=info msg="outside"\ntime="${iso(80_000)}" level=info msg="inside"\n`);
			assert.ok(await waitFor(() => postedRow(doc, 'inside'), 5_000));
			assert.ok(!postedRow(doc, 'outside'), 'not appended');
			assert.deepStrictEqual(messages(doc), ['m1', 'm1 error', 'inside']);
			await runLog().receive(doc.uri, { type: 'wholeRunRequested' });
			assert.deepStrictEqual(messages(doc), ['m0', 'm1', 'm1 error', 'm2', 'outside', 'inside']);
			assert.strictEqual(lastOf(doc, 'show')!.state.window, null);
			await stop(doc);
		} finally {
			close(doc);
		}
	});

	test('story 79, AROUND: Show records around this one on line 500, a filter on: lines 400–600, line 500 marked, the filter cleared', async () => {
		const lines = Array.from({ length: 700 }, (_v, i) => `level=${i % 2 === 0 ? 'info' : 'debug'} msg="line ${i}"`);
		const doc = await open('around-79.yaml', `${lines.join('\n')}\n`);
		try {
			await runAndWait(doc);
			await vscode.commands.executeCommand(SHOW_RUN_LOG_COMMAND, doc.uri);
			assert.ok(await waitFor(() => messages(doc).length === 700, 10_000));
			await runLog().receive(doc.uri, { type: 'filterChanged', filter: { ...NO_FILTER, levels: ['info'] } });
			const id = runLog().rows(doc.uri).find((r) => r.message === 'line 500')!.id;
			await runLog().receive(doc.uri, { type: 'aroundRequested', id });
			const show = lastOf(doc, 'show')!;
			assert.strictEqual(show.rows.length, 2 * AROUND_LINES + 1);
			assert.deepStrictEqual([show.rows[0].message, show.rows.at(-1)!.message], ['line 400', 'line 600']);
			assert.strictEqual(show.state.focusId, id);
			assert.deepStrictEqual(show.state.filter, NO_FILTER);
			assert.deepStrictEqual(show.state.window, { kind: 'around', label: 'Around line 501' });
			// BACK: a filter change returns to the whole run.
			await runLog().receive(doc.uri, { type: 'filterChanged', filter: { ...NO_FILTER, levels: ['debug'] } });
			assert.strictEqual(messages(doc).length, 350);
			assert.strictEqual(lastOf(doc, 'show')!.state.window, null);
			await stop(doc);
		} finally {
			close(doc);
		}
	});

	test('story 79, ERROR_LINK / NO_ERROR: running, errors on lines 12 and 30: the run menu\'s Show pipeline logs opens the Run Log view (story 80) around line 30, marked; with no error line, as today', async () => {
		const quiet = await open('quiet-79.yaml', 'level=info msg="all fine"\n');
		try {
			await runAndWait(quiet);
			assert.ok(await waitFor(() => runLog().rows(quiet.uri).length === 1, 10_000));
			await withRunMenu(SHOW_LOG_ACTION, async () => vscode.commands.executeCommand(RUN_MENU_COMMAND, quiet.uri));
			assert.ok(inView(quiet));
			assert.strictEqual(runLog().viewStateOfView()!.window, null, 'NO_ERROR: the view as today');
			assert.strictEqual(runLog().viewStateOfView()!.focusId, null);
			await stop(quiet);
		} finally {
			close(quiet);
		}
		const lines = Array.from({ length: 40 }, (_v, i) => (i === 12 || i === 30 ? `level=error msg="bad ${i}"` : `level=info msg="ok ${i}"`));
		const doc = await open('error-79.yaml', `${lines.join('\n')}\n`);
		try {
			await runAndWait(doc);
			assert.ok(await waitFor(() => runLog().rows(doc.uri).length === 40, 10_000));
			await withRunMenu(SHOW_LOG_ACTION, async () => vscode.commands.executeCommand(RUN_MENU_COMMAND, doc.uri));
			assert.ok(inView(doc));
			const state = runLog().viewStateOfView()!;
			const marked = runLog().viewRows().find((r) => r.id === state.focusId);
			assert.strictEqual(marked?.message, 'bad 30');
			assert.deepStrictEqual(state.window, { kind: 'around', label: 'Around line 31' });
			assert.ok(await waitFor(() => runLog().viewVisible(), 10_000), 'HIDDEN: the view is shown');
			// The palette's Show pipeline logs (story 78) stays a plain open: no new narrowing.
			await runLog().receive(doc.uri, { type: 'wholeRunRequested' });
			await vscode.commands.executeCommand(SHOW_RUN_LOG_COMMAND, doc.uri);
			assert.strictEqual(runLog().viewStateOf(doc.uri)!.window, null);
			await stop(doc);
		} finally {
			close(doc);
		}
	});

	test('story 79, EXITED: a run ended after a PANIC: its status bar item opens Show terminal / Show pipeline logs; the latter opens the Run Log view (story 80) around the PANIC line', async () => {
		const doc = await open('exited-79.yaml', 'level=info msg="starting"\n');
		try {
			await runAndWait(doc);
			await emit(doc, '{"level":"panic","msg":"boom"}\n', 'err');
			await emit(doc, 'level=info msg="after"\n');
			assert.ok(await waitFor(() => runLog().rows(doc.uri).length === 3, 10_000));
			await stop(doc);
			await withRunMenu(SHOW_TERMINAL_ACTION, async (menus) => {
				await vscode.commands.executeCommand(RUN_MENU_COMMAND, doc.uri);
				assert.deepStrictEqual(menus, [[endedMenuTitle('exited-79.yaml'), [SHOW_TERMINAL_ACTION, SHOW_LOG_ACTION]]]);
			});
			assert.ok(!runLog().isOpen(doc.uri), 'Show terminal opens no tab');
			await withRunMenu(SHOW_LOG_ACTION, async () => vscode.commands.executeCommand(RUN_MENU_COMMAND, doc.uri));
			assert.ok(inView(doc));
			assert.ok(!runLog().isOpen(doc.uri), 'not the editor tab');
			const state = runLog().viewStateOfView()!;
			assert.strictEqual(runLog().viewRows().find((r) => r.id === state.focusId)?.message, 'boom');
			assert.strictEqual(api().run.phaseOf(doc.uri), 'exited', 'nothing ran again');
		} finally {
			close(doc);
		}
	});
});
