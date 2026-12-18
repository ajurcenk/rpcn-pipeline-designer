import * as assert from 'assert';
import * as vscode from 'vscode';
import {
	EXITED_STATUS, NO_RUN_LOG_MESSAGE, RUN_LOG_PICK_TITLE, RunLogPanels, RunLogStore, runLogRow, runLogTitle, RUNNING_STATUS, type StoredLine,
} from '../../../adapters/vscode/runLogsPanel';
import { RUN_COMMAND, type RunChange, type RunOutput, type RunPhase } from '../../../adapters/vscode/run';
import { NO_FILTER, type LogRow, type LogsHostMessage } from '../../../shared/logsProtocol';

// Story 75: a local run's log in a Pipeline Logs tab: the store (lines split across chunks, the partial
// last line at exit, the cap and its dropped count, a new run starting over), the rows (parsed or raw,
// masked), and the tabs against a fake run and webview panel (late open, live appends, the filter and its
// counts, the cap's `keep`, a rerun and a rebind, the not-run state and its Run, copy, masking, the pick).
const URI = vscode.Uri.file('/ws/a.yaml');
const OTHER = vscode.Uri.file('/ws/b.yaml');
const tick = (ms = 5) => new Promise((r) => setTimeout(r, ms));

suite('adapters/vscode RunLogStore (story 75)', () => {
	test('CHUNKS: a line split across chunks is one line; a partial last line is kept until its newline, or the end', () => {
		const store = new RunLogStore(100);
		store.start();
		store.write('level=info msg=a\nlevel=in');
		assert.deepStrictEqual(store.kept().map((l) => l.raw), ['level=info msg=a']);
		store.write('fo msg=b\r\nplain');
		assert.deepStrictEqual(store.kept().map((l) => l.raw), ['level=info msg=a', 'level=info msg=b\r']);
		store.write(' tail');
		store.end();
		assert.deepStrictEqual(store.kept().map((l) => [l.n, l.raw]), [[0, 'level=info msg=a'], [1, 'level=info msg=b\r'], [2, 'plain tail']]);
		store.end();
		assert.strictEqual(store.size, 3, 'nothing more at a second end');
	});

	test('STREAMS: a stdout half line and a stderr chunk are their own lines; both partials are kept at the end, oldest first', () => {
		const store = new RunLogStore(100);
		store.start();
		store.write('half', 'stdout');
		store.write(' line\n', 'stderr');
		store.write(' of stdout\n', 'stdout');
		assert.deepStrictEqual(store.kept().map((l) => l.raw), [' line', 'half of stdout']);
		store.write('out tail', 'stdout');
		store.write('err tail', 'stderr');
		store.end();
		assert.deepStrictEqual(store.kept().map((l) => l.raw), [' line', 'half of stdout', 'out tail', 'err tail']);
	});

	test('CAP: the last N lines; older ones drop, counted; the dropped lines are given to the listener', () => {
		const store = new RunLogStore(10);
		const dropped: number[] = [];
		store.onDidChange((c) => { if (c.kind === 'lines') { dropped.push(...c.dropped.map((l) => l.n)); } });
		store.start();
		for (let i = 0; i < 35; i++) {
			store.write(`line ${i}\n`);
		}
		assert.strictEqual(store.size, 10);
		assert.strictEqual(store.dropped, 25);
		assert.strictEqual(store.firstN, 25);
		assert.deepStrictEqual(store.kept().map((l) => l.raw), Array.from({ length: 10 }, (_v, i) => `line ${i + 25}`));
		assert.deepStrictEqual(dropped, Array.from({ length: 25 }, (_v, i) => i));
		assert.strictEqual(store.line(30)?.raw, 'line 30');
		assert.strictEqual(store.line(3), undefined);
		assert.deepStrictEqual(store.after(32).map((l) => l.n), [33, 34]);
		assert.deepStrictEqual(store.after(1).map((l) => l.n).length, 10);
	});

	test('RERUN: a new run starts over', () => {
		const store = new RunLogStore(5);
		store.start();
		store.write('a\nb\nc\nd\ne\nf\npartial');
		store.start();
		assert.deepStrictEqual([store.size, store.dropped, store.firstN, store.run], [0, 0, 0, 2]);
		store.write('x\n');
		assert.deepStrictEqual(store.kept().map((l) => [l.n, l.raw]), [[0, 'x']]);
	});
});

suite('adapters/vscode runLogRow (story 75)', () => {
	const mask = (t: string) => t.replace(/s3cret/g, '•••••').replace(/\/home\/u/g, '~');
	const line = (raw: string, n = 0): StoredLine => ({ n, raw, at: 1000 });

	test('a parsed line: its time, level, component path, message and fields, masked; the line as written for Copy', () => {
		const row = runLogRow(line('time="2026-12-17T10:00:01Z" level=error msg="bad s3cret" path=root.output file=/home/u/x.yaml'), 3, mask);
		assert.deepStrictEqual(row, {
			id: '3:0', time: Date.parse('2026-12-17T10:00:01Z'), level: 'ERROR', message: 'bad •••••', instance: 'root.output',
			fields: [['file', '~/x.yaml']], json: 'time="2026-12-17T10:00:01Z" level=error msg="bad •••••" path=root.output file=~/x.yaml',
		});
	});

	test('a raw line: no level, the time it arrived, its text masked', () => {
		assert.deepStrictEqual(runLogRow(line('\x1b[31mpanic: s3cret\x1b[0m', 7), 1, mask), {
			id: '1:7', time: 1000, level: '', message: 'panic: •••••', instance: '', fields: [], raw: true,
		});
	});
});

function fakePanel() {
	const received = new vscode.EventEmitter<unknown>();
	const disposed = new vscode.EventEmitter<void>();
	const viewState = new vscode.EventEmitter<void>();
	const messages: LogsHostMessage[] = [];
	const panel = {
		visible: true, reveals: 0, title: '', html: '',
		webview: {
			options: {}, html: '', cspSource: 'test',
			asWebviewUri: (u: vscode.Uri) => u,
			onDidReceiveMessage: received.event,
			postMessage: async (m: LogsHostMessage) => { messages.push(m); return true; },
		},
		onDidChangeViewState: viewState.event,
		onDidDispose: disposed.event,
		reveal: () => { panel.reveals++; },
		dispose: () => disposed.fire(),
	};
	return { panel, messages, dispose: () => disposed.fire() };
}

suite('adapters/vscode RunLogPanels (story 75)', () => {
	let runChanged: vscode.EventEmitter<RunChange>;
	let output: vscode.EventEmitter<RunOutput>;
	let maskChanged: vscode.EventEmitter<void>;
	let phases: Map<string, RunPhase>;
	let panels: ReturnType<typeof fakePanel>[];
	let created: string[];
	let commands: [string, ...unknown[]][];
	let opened: string[];
	let clipboard: string[];
	let infos: string[];
	let logs: string[];
	let active: vscode.Uri | undefined;
	let secrets: string[];
	let logPanels: RunLogPanels;

	const write = (chunk: string, uri = URI, stream: 'stdout' | 'stderr' = 'stdout') => output.fire({ uri: uri.toString(), chunk, stream });
	const start = (uri = URI, rebind = false) => {
		phases.set(uri.toString(), 'running');
		runChanged.fire({ uri: uri.toString(), phase: 'running', port: 1, ...(rebind ? { rebind: true as const } : {}) });
	};
	const exit = (uri = URI) => {
		phases.set(uri.toString(), 'exited');
		runChanged.fire({ uri: uri.toString(), phase: 'exited', port: undefined });
	};
	const last = <T extends LogsHostMessage['type']>(type: T, uri = URI) =>
		[...logPanels.posted(uri)].reverse().find((m) => m.type === type) as Extract<LogsHostMessage, { type: T }> | undefined;
	/** The rows the webview holds after its messages (as `LogsView` applies them). */
	const shownRows = (messages: readonly LogsHostMessage[]): LogRow[] => {
		let rows: LogRow[] = [];
		for (const m of messages) {
			if (m.type === 'show') {
				rows = [...m.rows].slice(-m.cap);
			} else if (m.type === 'append') {
				rows = [...rows, ...m.rows];
				rows = rows.slice(-Math.min(10, m.keep ?? 10));
			}
		}
		return rows;
	};

	setup(() => {
		runChanged = new vscode.EventEmitter();
		output = new vscode.EventEmitter();
		maskChanged = new vscode.EventEmitter();
		phases = new Map();
		panels = [];
		created = [];
		commands = [];
		opened = [];
		clipboard = [];
		infos = [];
		logs = [];
		active = URI;
		secrets = [];
		logPanels = new RunLogPanels({
			extensionUri: vscode.Uri.file('/ext'),
			log: (l) => logs.push(l),
			runs: { onDidChangeRun: runChanged.event, onDidOutput: output.event, phaseOf: (u) => phases.get(u.toString()) },
			mask: (t) => t.replace(/\/home\/u/g, '~'),
			secretValues: () => secrets,
			onMaskChanged: maskChanged.event,
			activeUri: () => active,
			createWebviewPanel: ((_type: string, title: string) => {
				const p = fakePanel();
				panels.push(p);
				created.push(title);
				return p.panel as unknown as vscode.WebviewPanel;
			}) as unknown as typeof vscode.window.createWebviewPanel,
			executeCommand: async (c, ...a) => { commands.push([c, ...a]); },
			openDocument: async (u) => { opened.push(u.toString()); },
			writeClipboard: async (t) => { clipboard.push(t); },
			showInformationMessage: (m) => infos.push(m),
			cap: 10,
			postMs: 1,
		});
	});

	teardown(() => logPanels.dispose());

	test('LATE_OPEN / LIVE: lines arrive with no tab; Show log has them; new lines are appended; "Log: <file>", "Local run · <file>"', async () => {
		start();
		write('level=info msg=one path=root.input\n{"level":"warn","msg":"two"}\nplain three\n');
		await logPanels.show();
		assert.deepStrictEqual(created, [runLogTitle(URI)]);
		assert.strictEqual(runLogTitle(URI), 'Log: a.yaml');
		const show = last('show')!;
		assert.strictEqual(show.title, 'Local run · a.yaml');
		assert.strictEqual(show.status, RUNNING_STATUS);
		assert.deepStrictEqual(show.rows.map((r) => [r.level, r.message, r.instance, r.raw ?? false]), [
			['INFO', 'one', 'root.input', false], ['WARN', 'two', '', false], ['', 'plain three', '', true],
		]);
		assert.deepStrictEqual(show.state.panelState, { kind: 'none' });
		assert.strictEqual(panels[0].messages.length, 0, 'nothing posted before the page is ready');
		await logPanels.receive(URI, { type: 'ready' });
		assert.strictEqual(panels[0].messages.at(-1)?.type, 'show');
		write('level=error msg=four\n');
		await tick();
		const append = last('append')!;
		assert.deepStrictEqual(append.rows.map((r) => r.message), ['four']);
		assert.deepStrictEqual(last('state')!.state.counts.levels, { error: 1, warn: 1, info: 1, debug: 0, other: 1 });
		// A second Show log reveals the same tab.
		await logPanels.show(URI);
		assert.strictEqual(panels.length, 1);
		assert.strictEqual(panels[0].panel.reveals, 1);
	});

	test('FILTER: a level off and a search: only matching rows, per-level counts of every kept line', async () => {
		start();
		write('level=info msg="alpha"\nlevel=error msg="alpha bad"\nlevel=error msg="beta bad"\nraw alpha\n');
		await logPanels.show(URI);
		await logPanels.receive(URI, { type: 'filterChanged', filter: { ...NO_FILTER, levels: ['error', 'warn', 'debug', 'other'], text: 'alpha' } });
		const show = last('show')!;
		assert.deepStrictEqual(show.rows.map((r) => r.message), ['alpha bad', 'raw alpha']);
		assert.deepStrictEqual(show.state.counts, { levels: { error: 2, warn: 0, info: 1, debug: 0, other: 1 }, total: 4, matched: 2 });
		write('level=info msg=alpha2\nlevel=debug msg=alpha3\n');
		await tick();
		assert.deepStrictEqual(last('append')!.rows.map((r) => r.message), ['alpha3']);
		assert.deepStrictEqual(logPanels.rows(URI).map((r) => r.message), ['alpha bad', 'raw alpha', 'alpha3']);
	});

	test('CAP: the last 10 lines; the footer\'s dropped count; `keep` trims the webview to what the store holds, also with a filter', async () => {
		start();
		await logPanels.show(URI);
		await logPanels.receive(URI, { type: 'ready' });
		await logPanels.receive(URI, { type: 'filterChanged', filter: { ...NO_FILTER, text: 'even' } });
		for (let i = 0; i < 25; i++) {
			write(`level=info msg="${i % 2 === 0 ? 'even' : 'odd'} ${i}"\n`);
			if (i % 7 === 0) {
				await tick();
			}
		}
		await tick();
		assert.strictEqual(logPanels.droppedOf(URI), 15);
		assert.strictEqual(last('append')!.dropped, 15);
		const expected = logPanels.rows(URI).map((r) => r.message);
		assert.deepStrictEqual(expected, ['even 16', 'even 18', 'even 20', 'even 22', 'even 24']);
		assert.deepStrictEqual(shownRows(panels[0].messages).map((r) => r.message), expected);
		assert.deepStrictEqual(last('state')!.state.counts, { levels: { error: 0, warn: 0, info: 10, debug: 0, other: 0 }, total: 10, matched: 5 });
	});

	test('CHUNKS / STOPPED: a line split across chunks is one row; a partial line at exit is one; the rows stay after the stop', async () => {
		start();
		await logPanels.show(URI);
		write('level=info ms');
		write('g=split\nno newline');
		exit();
		const show = logPanels.rows(URI);
		assert.deepStrictEqual(show.map((r) => r.message), ['split', 'no newline']);
		await tick();
		assert.strictEqual(last('status')!.status, EXITED_STATUS);
		assert.strictEqual(last('state')!.state.live, false);
	});

	test('RERUN: a new run starts the rows over; a rebind keeps appending', async () => {
		start();
		write('first\n');
		await logPanels.show(URI);
		start(URI, true);
		write('after rebind\n');
		assert.deepStrictEqual(logPanels.rows(URI).map((r) => r.message), ['first', 'after rebind']);
		exit();
		start();
		assert.deepStrictEqual(last('show')!.rows, []);
		write('second run\n');
		assert.deepStrictEqual(logPanels.rows(URI).map((r) => [r.id, r.message]), [['2:0', 'second run']]);
	});

	test('NOT_RUN: Show log on a file that has not run: the not-run state; Run opens the file and runs it; ignored once it ran', async () => {
		await logPanels.show(OTHER);
		assert.deepStrictEqual(last('show', OTHER)!.state.panelState, { kind: 'notRun', file: 'b.yaml' });
		assert.deepStrictEqual(last('show', OTHER)!.rows, []);
		await logPanels.receive(OTHER, { type: 'runRequested' });
		assert.deepStrictEqual(opened, [OTHER.toString()]);
		assert.deepStrictEqual(commands, [[RUN_COMMAND, OTHER]]);
		start(OTHER);
		assert.deepStrictEqual(last('show', OTHER)!.state.panelState, { kind: 'none' });
		await logPanels.receive(OTHER, { type: 'runRequested' });
		assert.strictEqual(commands.length, 1);
	});

	test('MASK: a secret loaded later is masked in the rows, the search and the copy', async () => {
		start();
		write('level=info msg="token abc123xyz" file=/home/u/x\n');
		await logPanels.show(URI);
		assert.strictEqual(last('show')!.rows[0].message, 'token abc123xyz');
		assert.deepStrictEqual(last('show')!.rows[0].fields, [['file', '~/x']]);
		secrets = ['abc123xyz'];
		maskChanged.fire();
		assert.strictEqual(last('show')!.rows[0].message, 'token •••••');
		await logPanels.receive(URI, { type: 'filterChanged', filter: { ...NO_FILTER, text: 'abc123' } });
		assert.deepStrictEqual(last('show')!.rows, [], 'the search does not find the masked value');
		await logPanels.receive(URI, { type: 'filterChanged', filter: NO_FILTER });
		await logPanels.receive(URI, { type: 'copyRequested', id: last('show')!.rows[0].id });
		assert.deepStrictEqual(clipboard, ['level=info msg="token •••••" file=~/x']);
		// Removed: still masked (every value seen in this window stays masked).
		secrets = [];
		maskChanged.fire();
		assert.strictEqual(last('show')!.rows[0].message, 'token •••••');
		await logPanels.receive(URI, { type: 'filterChanged', filter: { ...NO_FILTER, text: 'abc123' } });
		assert.deepStrictEqual(last('show')!.rows, []);
		await logPanels.receive(URI, { type: 'filterChanged', filter: NO_FILTER });
		await logPanels.receive(URI, { type: 'copyRequested', id: last('show')!.rows[0].id });
		assert.strictEqual(clipboard.at(-1), 'level=info msg="token •••••" file=~/x');
	});

	test('NO_EDITOR: a pick of the files that ran; none: the message', async () => {
		active = undefined;
		await logPanels.show();
		assert.deepStrictEqual(infos, [NO_RUN_LOG_MESSAGE]);
		start(OTHER);
		const picks: [string, string[]][] = [];
		logPanels.ui = { pick: async (title, items) => { picks.push([title, items.map((i) => i.label)]); return items[0].uri; } };
		await logPanels.show();
		assert.deepStrictEqual(picks, [[RUN_LOG_PICK_TITLE, ['b.yaml']]]);
		assert.ok(logPanels.isOpen(OTHER));
	});

	test('a closed tab is gone; lines go on into the store; Show log opens a new one with them', async () => {
		start();
		await logPanels.show(URI);
		panels[0].dispose();
		assert.ok(!logPanels.isOpen(URI));
		write('while closed\n');
		await logPanels.show(URI);
		assert.strictEqual(panels.length, 2);
		assert.deepStrictEqual(last('show')!.rows.map((r) => r.message), ['while closed']);
	});
});
