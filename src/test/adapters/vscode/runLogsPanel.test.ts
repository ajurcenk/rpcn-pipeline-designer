import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as vscode from 'vscode';
import {
	AROUND_LINES, EXITED_STATUS, NO_RUN_LOG_MESSAGE, RUN_LOG_PICK_TITLE, RUN_LOG_VIEW_ID, RunLogPanels, RunLogStore, runLogRow, runLogTitle, RUNNING_STATUS, type StoredLine,
} from '../../../adapters/vscode/runLogsPanel';
import { OPEN_EXPORT_ACTION } from '../../../adapters/vscode/logsPanel';
import { RUN_COMMAND, type RunChange, type RunOutput, type RunPhase } from '../../../adapters/vscode/run';
import { aroundWindowText, NO_FILTER, slotBounds, slotWindowText, type LogRow, type LogsHostMessage } from '../../../shared/logsProtocol';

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

	test('story 79, NEWEST_ERROR: the newest ERROR, FATAL or PANIC line (not CRITICAL, not WARN); cleared by a new run; gone once it drops', () => {
		const store = new RunLogStore(5);
		store.start();
		store.write('level=error msg=a\nlevel=info msg=b\n{"level":"panic","msg":"c"}\nlevel=critical msg=d\nlevel=warn msg=e\n');
		assert.strictEqual(store.newestError()?.n, 2);
		store.write('level=FATAL msg=f\n');
		assert.strictEqual(store.newestError()?.n, 5);
		store.write('1\n2\n3\n4\n5\n');
		assert.strictEqual(store.newestError(), undefined, 'dropped for the cap');
		store.write('level=error msg=g\n');
		assert.strictEqual(store.newestError()?.raw, 'level=error msg=g');
		store.start();
		assert.strictEqual(store.newestError(), undefined, 'a new run');
		store.write('\x1b[31mlevel="Panic" msg=x\x1b[0m\nmsg="an error" level=info\n{"level":"info","msg":"fatal"}\n');
		assert.strictEqual(store.newestError()?.n, 0, 'ANSI and quotes; error words elsewhere do not count');
		assert.strictEqual(store.kept().every((l) => l.parsed === undefined), true, 'no line parsed on arrival');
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
		logPanels = make(10);
	});

	/** The panels over the fakes, keeping `cap` lines. */
	const make = (cap: number, now?: () => number) => new RunLogPanels({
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
			openExported: async (u) => { commands.push(['vscode.open', u.toString()]); },
			cap,
			postMs: 1,
			...(now ? { now } : {}),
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

	// --- story 79: Export…, the strip, around a line, the whole run, the error link ---

	const at = (minute: number, second = 0) => `2026-12-21T10:${String(minute).padStart(2, '0')}:${String(second).padStart(2, '0')}Z`;
	const timed = (minute: number, second: number, level: string, msg: string) => `time="${at(minute, second)}" level=${level} msg="${msg}"\n`;
	const view = () => logPanels.viewStateOf(URI)!;

	test('story 79, STRIP: lines over 3 minutes, one ERROR: 3 bars with counts, the ERROR bar marked; a stopped run ends at its newest line', async () => {
		start();
		write(timed(0, 10, 'info', 'a') + timed(0, 50, 'info', 'b') + timed(1, 20, 'warn', 'c') + timed(2, 30, 'error', 'd'));
		exit();
		await logPanels.show(URI);
		const strip = last('show')!.state.strip!;
		assert.deepStrictEqual([strip.total, strip.errors, strip.warns], [[2, 1, 1], [0, 0, 1], [0, 1, 0]]);
		assert.strictEqual(strip.start, Date.parse(at(0)));
		assert.strictEqual(view().window, null);
	});

	test('story 79, STRIP_LONG / DROPPED: lines over 2 hours: at most 60 bars; dropped lines leave their bars', async () => {
		logPanels.dispose();
		logPanels = make(10);
		start();
		for (let i = 0; i <= 12; i++) {
			write(`time="${new Date(Date.parse(at(0)) + i * 10 * 60_000).toISOString()}" level=info msg="m${i}"\n`);
		}
		exit();
		await logPanels.show(URI);
		const strip = view().strip!;
		assert.ok(strip.total.length <= 60, `${strip.total.length} bars`);
		assert.strictEqual(strip.total.reduce((a, b) => a + b, 0), 10, 'the 3 dropped lines are in no bar');
		assert.strictEqual(strip.start, Date.parse(at(30)), 'the strip starts at the oldest kept line');
		// While the tab is open, a dropped line leaves its bar at once.
		start();
		write(timed(0, 0, 'info', 'x0'));
		await tick();
		assert.strictEqual(view().strip!.start, Date.parse(at(0)));
		for (let i = 1; i <= 10; i++) {
			write(timed(i, 0, 'info', `x${i}`));
		}
		exit();
		await tick();
		const after = view().strip!;
		assert.strictEqual(after.total.reduce((a, b) => a + b, 0), 10);
		assert.strictEqual(after.start, Date.parse(at(1)));
	});

	test('story 79, RUNNING: the strip ends now while the run goes on', async () => {
		const now = Date.parse(at(5));
		logPanels.dispose();
		logPanels = make(10, () => now);
		start();
		write(timed(0, 10, 'info', 'a'));
		await logPanels.show(URI);
		assert.strictEqual(view().strip!.total.length, 5, '10:00 to now, 10:05');
	});

	test('story 79, BAR / BACK: a bar shows only its window\'s rows, named in the header; new lines outside it are not appended; Show the whole run, a filter change and a new run return', async () => {
		logPanels.dispose();
		logPanels = make(10, () => Date.parse(at(3)));
		start();
		write(timed(0, 10, 'info', 'a') + timed(1, 20, 'info', 'b') + timed(1, 40, 'error', 'c') + timed(2, 30, 'info', 'd'));
		await logPanels.show(URI);
		await logPanels.receive(URI, { type: 'ready' });
		const strip = view().strip!;
		const bar = slotBounds(strip, strip.total.length, 1);
		await logPanels.receive(URI, { type: 'slotChosen', from: bar.from, to: bar.to });
		assert.deepStrictEqual(last('show')!.rows.map((r) => r.message), ['b', 'c']);
		assert.deepStrictEqual(last('show')!.state.window, { kind: 'slot', label: slotWindowText(bar.from, bar.to + 1) });
		assert.ok(slotWindowText(bar.from, bar.to + 1).startsWith('Lines of '));
		assert.deepStrictEqual(last('show')!.state.counts.levels, { error: 1, warn: 0, info: 3, debug: 0, other: 0 }, 'the chips count the whole buffer');
		write(timed(3, 0, 'info', 'outside') + timed(1, 50, 'info', 'inside'));
		await tick();
		assert.deepStrictEqual(last('append')!.rows.map((r) => r.message), ['inside']);
		assert.deepStrictEqual(logPanels.rows(URI).map((r) => r.message), ['b', 'c', 'inside']);
		// A secrets change keeps the window.
		maskChanged.fire();
		assert.deepStrictEqual(last('show')!.rows.map((r) => r.message), ['b', 'c', 'inside']);
		await logPanels.receive(URI, { type: 'wholeRunRequested' });
		assert.deepStrictEqual(last('show')!.rows.map((r) => r.message), ['a', 'b', 'c', 'd', 'outside', 'inside']);
		assert.strictEqual(last('show')!.state.window, null);
		// A filter change returns too, keeping the filter.
		await logPanels.receive(URI, { type: 'slotChosen', from: bar.from, to: bar.to });
		await logPanels.receive(URI, { type: 'filterChanged', filter: { ...NO_FILTER, levels: ['info'] } });
		assert.deepStrictEqual(last('show')!.rows.map((r) => r.message), ['a', 'b', 'd', 'outside', 'inside']);
		assert.strictEqual(last('show')!.state.window, null);
		// A new run.
		await logPanels.receive(URI, { type: 'slotChosen', from: bar.from, to: bar.to });
		assert.notStrictEqual(view().window, null);
		exit();
		start();
		assert.strictEqual(last('show')!.state.window, null);
		await logPanels.receive(URI, { type: 'slotChosen', from: 5, to: 5 });
		assert.strictEqual(view().window, null, 'times not in order are ignored');
	});

	test('story 79, AROUND: the 100 kept lines before and after the row, the filter cleared, the row marked; Show the whole run returns', async () => {
		logPanels.dispose();
		logPanels = make(1000);
		start();
		write(Array.from({ length: 700 }, (_v, i) => `level=${i % 2 === 0 ? 'info' : 'debug'} msg="line ${i}"\n`).join(''));
		await logPanels.show(URI);
		await logPanels.receive(URI, { type: 'filterChanged', filter: { ...NO_FILTER, levels: ['info'] } });
		const id = last('show')!.rows.find((r) => r.message === 'line 500')!.id;
		await logPanels.receive(URI, { type: 'aroundRequested', id });
		const show = last('show')!;
		assert.strictEqual(show.rows.length, 2 * AROUND_LINES + 1);
		assert.deepStrictEqual([show.rows[0].message, show.rows.at(-1)!.message], ['line 400', 'line 600']);
		assert.strictEqual(show.state.focusId, id);
		assert.deepStrictEqual(show.state.filter, NO_FILTER);
		assert.deepStrictEqual(show.state.window, { kind: 'around', label: aroundWindowText(501) });
		assert.strictEqual(aroundWindowText(501), 'Around line 501');
		write('level=info msg="after"\n');
		await tick();
		assert.strictEqual(logPanels.rows(URI).length, 2 * AROUND_LINES + 1, 'a new line past the window is not shown');
		await logPanels.receive(URI, { type: 'wholeRunRequested' });
		assert.strictEqual(last('show')!.rows.length, 701);
		assert.strictEqual(last('show')!.state.focusId, null);
		await logPanels.receive(URI, { type: 'aroundRequested', id: '99:1' });
		assert.strictEqual(view().window, null, 'a row of another run is ignored');
		// REPEAT: around the same row again: a state with no mark first, so the webview scrolls again.
		await logPanels.receive(URI, { type: 'aroundRequested', id });
		const before = logPanels.posted(URI).length;
		await logPanels.receive(URI, { type: 'aroundRequested', id });
		const repeat = logPanels.posted(URI).slice(before);
		assert.deepStrictEqual(repeat.map((m) => [m.type, m.type === 'state' || m.type === 'show' ? m.state.focusId : undefined]), [['state', null], ['show', id]]);
	});

	test('story 79, AROUND_DROPPED: when the line it is around drops for the cap, the tab shows the whole run again', async () => {
		start();
		write(Array.from({ length: 10 }, (_v, i) => `level=info msg="l${i}"\n`).join(''));
		await logPanels.show(URI);
		await logPanels.receive(URI, { type: 'aroundRequested', id: '1:2' });
		assert.deepStrictEqual(view().window, { kind: 'around', label: 'Around line 3' });
		write('level=info msg="l10"\nlevel=info msg="l11"\n');
		assert.notStrictEqual(view().window, null, 'line 2 is still kept');
		write('level=info msg="l12"\n');
		assert.strictEqual(view().window, null);
		assert.strictEqual(view().focusId, null);
		assert.strictEqual(last('show')!.state.window, null);
	});

	test('story 79, ERROR_LINK / NO_ERROR: show(uri, {atError}) opens around the newest ERROR, FATAL or PANIC line, marked; with none, as today', async () => {
		start();
		await logPanels.show(URI, { atError: true });
		assert.strictEqual(view().window, null, 'no error line: the tab as today');
		assert.strictEqual(view().focusId, null);
		write(Array.from({ length: 10 }, (_v, i) => (i === 2 || i === 6 ? `level=error msg="bad ${i}"\n` : `level=info msg="ok ${i}"\n`)).join(''));
		panels[0].dispose();
		await logPanels.show(URI, { atError: true });
		assert.strictEqual(view().focusId, '1:6');
		assert.strictEqual(last('show')!.state.focusId, '1:6');
		assert.deepStrictEqual(view().window, { kind: 'around', label: 'Around line 7' });
		// The plain Show log (the palette's, the graph's) stays a plain open.
		await logPanels.receive(URI, { type: 'wholeRunRequested' });
		await logPanels.show(URI);
		assert.strictEqual(view().window, null);
		// EXITED: after a PANIC ends the run.
		write('{"level":"panic","msg":"boom"}\n');
		exit();
		await logPanels.show(URI, { atError: true });
		assert.strictEqual(view().focusId, '1:10');
	});

	test('story 79, EXPORT / EXPORT_FAIL: the shown rows, masked, oldest first, in the Cloud dialog; "Exported N lines …" with Open; a failed write is said', async () => {
		const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rpcn-run-log-export-'));
		try {
			start();
			write(`level=info msg="one"\nlevel=error msg="two abc123xyz" path=root.output\nplain three\n${Array.from({ length: 5 }, (_v, i) => `level=debug msg="d${i}"\n`).join('')}`);
			secrets = ['abc123xyz'];
			maskChanged.fire();
			await logPanels.show(URI);
			await logPanels.receive(URI, { type: 'filterChanged', filter: { ...NO_FILTER, levels: ['error', 'info', 'other'] } });
			const saves: vscode.SaveDialogOptions[] = [];
			const said: string[] = [];
			const target = vscode.Uri.file(path.join(dir, 'out.jsonl'));
			logPanels.exportUi = {
				save: async (o) => { saves.push(o); return target; },
				info: async (m, ...actions) => { said.push(m); return actions[0]; },
				error: async (m) => { said.push(`error: ${m}`); },
			};
			await logPanels.receive(URI, { type: 'exportRequested' });
			assert.strictEqual(saves.length, 1);
			assert.match(path.basename(saves[0].defaultUri!.path), /^a-\d{8}-\d{4}\.jsonl$/);
			assert.strictEqual(saves[0].title, 'Export the shown lines');
			const lines = fs.readFileSync(target.fsPath, 'utf8').trimEnd().split('\n').map((l) => JSON.parse(l) as Record<string, string>);
			assert.deepStrictEqual(lines.map((l) => [l.level, l.message, l.path]), [['INFO', 'one', undefined], ['ERROR', 'two •••••', 'root.output'], [undefined, 'plain three', undefined]]);
			assert.deepStrictEqual(said, ['Exported 3 lines matching the filter (levels Error, Info, Other) to out.jsonl.']);
			assert.deepStrictEqual(commands.at(-1), ['vscode.open', target.toString()]);
			// Narrowed: only the rows shown.
			await logPanels.receive(URI, { type: 'aroundRequested', id: '1:0' });
			await logPanels.receive(URI, { type: 'exportRequested' });
			assert.strictEqual(fs.readFileSync(target.fsPath, 'utf8').trimEnd().split('\n').length, 8);
			// EXPORT_FAIL.
			logPanels.exportUi = { ...logPanels.exportUi, save: async () => vscode.Uri.parse('nope-79:/x.jsonl') };
			said.length = 0;
			await logPanels.receive(URI, { type: 'exportRequested' });
			assert.strictEqual(said.length, 1);
			assert.ok(said[0].startsWith('error: Could not export the lines: '), said[0]);
			// Cancelled, and nothing shown: nothing written.
			logPanels.exportUi = { ...logPanels.exportUi, save: async () => undefined };
			assert.deepStrictEqual(await logPanels.exportShown(URI), { kind: 'cancelled' });
			await logPanels.receive(URI, { type: 'filterChanged', filter: { ...NO_FILTER, text: 'nothing matches this' } });
			assert.deepStrictEqual(await logPanels.exportShown(URI), { kind: 'nothing' });
		} finally {
			fs.rmSync(dir, { recursive: true, force: true });
		}
	});
});

function fakeView() {
	const received = new vscode.EventEmitter<unknown>();
	const disposed = new vscode.EventEmitter<void>();
	const visibility = new vscode.EventEmitter<void>();
	const messages: LogsHostMessage[] = [];
	const view = {
		visible: true, description: undefined as string | undefined,
		webview: {
			options: {}, html: '', cspSource: 'test',
			asWebviewUri: (u: vscode.Uri) => u,
			onDidReceiveMessage: received.event,
			postMessage: async (m: LogsHostMessage) => { messages.push(m); return true; },
		},
		onDidChangeVisibility: visibility.event,
		onDidDispose: disposed.event,
	};
	return {
		view, messages,
		send: (m: unknown) => received.fire(m),
		hide: () => { view.visible = false; visibility.fire(); },
		show: () => { view.visible = true; visibility.fire(); },
		dispose: () => disposed.fire(),
	};
}

// Story 80: the Run Log view: one more tab state on the same stores, with its own filter, search and
// narrowing; it follows the active pipeline file, keeps its state while hidden, unresolved or closed, and
// Open in editor opens the file's editor tab.
suite('adapters/vscode RunLogPanels, the Run Log view (story 80)', () => {
	let runChanged: vscode.EventEmitter<RunChange>;
	let output: vscode.EventEmitter<RunOutput>;
	let editor: vscode.EventEmitter<vscode.Uri | undefined>;
	let detection: vscode.EventEmitter<{ uri: string; detected: boolean }>;
	let phases: Map<string, RunPhase>;
	let panels: ReturnType<typeof fakePanel>[];
	let commands: [string, ...unknown[]][];
	let active: vscode.Uri | undefined;
	let configs: Set<string>;
	let logPanels: RunLogPanels;
	const MD = vscode.Uri.file('/ws/notes.md');

	const write = (chunk: string, uri = URI) => output.fire({ uri: uri.toString(), chunk, stream: 'stdout' });
	const start = (uri = URI) => {
		phases.set(uri.toString(), 'running');
		runChanged.fire({ uri: uri.toString(), phase: 'running', port: 1 });
	};
	const focus = (uri: vscode.Uri | undefined) => {
		active = uri;
		editor.fire(uri);
	};
	const lastOf = <T extends LogsHostMessage['type']>(messages: readonly LogsHostMessage[], type: T) =>
		[...messages].reverse().find((m) => m.type === type) as Extract<LogsHostMessage, { type: T }> | undefined;

	setup(() => {
		runChanged = new vscode.EventEmitter();
		output = new vscode.EventEmitter();
		editor = new vscode.EventEmitter();
		detection = new vscode.EventEmitter();
		phases = new Map();
		panels = [];
		commands = [];
		active = undefined;
		configs = new Set([URI.toString(), OTHER.toString()]);
		logPanels = new RunLogPanels({
			extensionUri: vscode.Uri.file('/ext'),
			log: () => undefined,
			runs: { onDidChangeRun: runChanged.event, onDidOutput: output.event, phaseOf: (u) => phases.get(u.toString()) },
			mask: (t) => t,
			activeUri: () => active,
			isConfig: (u) => configs.has(u.toString()),
			createWebviewPanel: (() => {
				const p = fakePanel();
				panels.push(p);
				return p.panel as unknown as vscode.WebviewPanel;
			}) as unknown as typeof vscode.window.createWebviewPanel,
			executeCommand: async (c, ...a) => { commands.push([c, ...a]); },
			openDocument: async () => undefined,
			onDidChangeActiveEditor: editor.event,
			onDidChangeDetection: detection.event,
			postMs: 1,
		});
	});

	teardown(() => logPanels.dispose());

	const ranUris = () => logPanels.ranUris();
	const storeKeys = () => [...(logPanels as unknown as { stores: Map<string, unknown> }).stores.keys()];
	const resolve = async () => {
		const v = fakeView();
		logPanels.resolveWebviewView(v.view as unknown as vscode.WebviewView);
		await logPanels.receiveView({ type: 'ready' });
		return v;
	};

	test('MENU / HIDDEN: showInView with atError before the view resolves: focuses the view; once ready, around the error, marked', async () => {
		start();
		write('level=info msg=a\nlevel=error msg=b\nlevel=info msg=c\n');
		await logPanels.showInView(URI, { atError: true });
		assert.deepStrictEqual(commands, [[`${RUN_LOG_VIEW_ID}.focus`]]);
		assert.strictEqual(logPanels.isOpen(URI), false, 'not the editor tab');
		assert.strictEqual(logPanels.viewFile()?.toString(), URI.toString());
		const v = await resolve();
		const show = lastOf(v.messages, 'show')!;
		assert.strictEqual(show.state.focusId, '1:1');
		assert.deepStrictEqual(show.state.window, { kind: 'around', label: 'Around line 2' });
		assert.strictEqual(v.view.description, 'a.yaml');
		assert.ok(v.view.webview.html.includes('data-host="view"') && v.view.webview.html.includes('data-mode="local"'));
		// Hidden: nothing posted; shown again, the page's ready posts the whole state, still around the error.
		v.hide();
		const count = v.messages.length;
		write('level=info msg=d\n');
		await tick();
		assert.strictEqual(v.messages.length, count);
		v.show();
		await logPanels.receiveView({ type: 'ready' });
		assert.strictEqual(lastOf(v.messages, 'show')!.state.focusId, '1:1');
	});

	test('FOLLOW / NOT_PIPELINE / WEBVIEW_FOCUS: a pipeline file switches the view (narrowing and mark reset, the filter kept); another text editor keeps it with the note; no text editor changes nothing', async () => {
		start();
		write('level=info msg=a1\nlevel=error msg=a2\n');
		start(OTHER);
		write('level=info msg=b1\n', OTHER);
		focus(URI);
		const v = await resolve();
		assert.deepStrictEqual(logPanels.viewRows().map((r) => r.message), ['a1', 'a2']);
		await logPanels.receiveView({ type: 'filterChanged', filter: { ...NO_FILTER, levels: ['error', 'info'], text: '1' } });
		await logPanels.receiveView({ type: 'aroundRequested', id: '1:1' });
		await logPanels.receiveView({ type: 'filterChanged', filter: { ...NO_FILTER, levels: ['error', 'info'], text: '1' } });
		await logPanels.receiveView({ type: 'slotChosen', from: 0, to: Date.now() + 60_000 });
		assert.notStrictEqual(logPanels.viewStateOfView()!.window, null);
		focus(OTHER);
		assert.strictEqual(logPanels.viewFile()?.toString(), OTHER.toString());
		const state = logPanels.viewStateOfView()!;
		assert.strictEqual(state.window, null);
		assert.strictEqual(state.focusId, null);
		assert.deepStrictEqual(state.filter, { ...NO_FILTER, levels: ['error', 'info'], text: '1' });
		assert.deepStrictEqual(lastOf(v.messages, 'show')!.rows.map((r) => r.message), ['b1']);
		assert.strictEqual(v.view.description, 'b.yaml');
		// NOT_PIPELINE.
		focus(MD);
		assert.strictEqual(logPanels.viewFile()?.toString(), OTHER.toString());
		assert.strictEqual(logPanels.viewStateOfView()!.followNote, 'Showing the last pipeline file: b.yaml');
		assert.strictEqual(lastOf(v.messages, 'state')!.state.followNote, 'Showing the last pipeline file: b.yaml');
		// WEBVIEW_FOCUS: no text editor.
		const count = v.messages.length;
		focus(undefined);
		assert.strictEqual(v.messages.length, count);
		assert.strictEqual(logPanels.viewFile()?.toString(), OTHER.toString());
		// The same pipeline file again clears the note.
		focus(OTHER);
		assert.strictEqual(logPanels.viewStateOfView()!.followNote, null);
		// A file found a config later, while active, is followed then.
		focus(MD);
		configs.add(MD.toString());
		detection.fire({ uri: MD.toString(), detected: true });
		assert.strictEqual(logPanels.viewFile()?.toString(), MD.toString());
	});

	test('NOT_RUN: the followed file has not run: the not-run state; its Run runs it', async () => {
		focus(OTHER);
		await resolve();
		assert.deepStrictEqual(logPanels.viewStateOfView()!.panelState, { kind: 'notRun', file: 'b.yaml' });
		await logPanels.receiveView({ type: 'runRequested' });
		assert.deepStrictEqual(commands.at(-1), [RUN_COMMAND, OTHER]);
	});

	test('OWN_FILTER / OPEN_IN_EDITOR: the view and the editor tab of one file each keep their filter; both get new lines; Open in editor opens the tab', async () => {
		start();
		write('level=info msg=a\nlevel=error msg=b\n');
		await logPanels.showInView(URI);
		const v = await resolve();
		await logPanels.receiveView({ type: 'openInEditorRequested' });
		assert.strictEqual(logPanels.isOpen(URI), true);
		assert.strictEqual(panels.length, 1);
		await logPanels.receive(URI, { type: 'ready' });
		await logPanels.receive(URI, { type: 'filterChanged', filter: { ...NO_FILTER, levels: ['error'] } });
		assert.deepStrictEqual(logPanels.rows(URI).map((r) => r.message), ['b']);
		assert.deepStrictEqual(logPanels.viewRows().map((r) => r.message), ['a', 'b']);
		write('level=info msg=c\nlevel=error msg=d\n');
		await tick();
		assert.deepStrictEqual(lastOf(panels[0].messages, 'append')!.rows.map((r) => r.message), ['d']);
		assert.deepStrictEqual(lastOf(v.messages, 'append')!.rows.map((r) => r.message), ['c', 'd']);
		// Closing the editor tab never touches the view.
		panels[0].dispose();
		write('level=info msg=e\n');
		await tick();
		assert.deepStrictEqual(logPanels.viewRows().map((r) => r.message), ['a', 'b', 'c', 'd', 'e']);
		assert.deepStrictEqual(lastOf(v.messages, 'append')!.rows.map((r) => r.message), ['e']);
		// The editor tab's own Open in editor message is ignored.
		await logPanels.show(URI);
		await logPanels.receive(URI, { type: 'openInEditorRequested' });
		assert.strictEqual(panels.length, 2);
	});

	test('CLOSE: closing the view keeps its state; reopened, it shows it again', async () => {
		start();
		write('level=info msg=a\nlevel=error msg=b\n');
		await logPanels.showInView(URI);
		const v = await resolve();
		await logPanels.receiveView({ type: 'filterChanged', filter: { ...NO_FILTER, levels: ['error'] } });
		v.dispose();
		assert.strictEqual(logPanels.viewVisible(), false);
		write('level=error msg=c\n');
		await tick();
		const again = await resolve();
		const show = lastOf(again.messages, 'show')!;
		assert.deepStrictEqual(show.rows.map((r) => r.message), ['b', 'c']);
		assert.deepStrictEqual(show.state.filter.levels, ['error']);
	});

	test('NO_FILE: a first resolve with no active config: "Run Log" and the message, no file; a pipeline file then shows it', async () => {
		focus(MD);
		const v = await resolve();
		assert.strictEqual(logPanels.viewFile(), undefined);
		const show = lastOf(v.messages, 'show')!;
		assert.strictEqual(show.title, 'Run Log');
		assert.strictEqual(show.state.note, NO_RUN_LOG_MESSAGE);
		assert.strictEqual(show.state.noFile, true);
		assert.deepStrictEqual(show.rows, []);
		assert.strictEqual(ranUris().length, 0, 'not seeded from the files that ran');
		focus(URI);
		const after = lastOf(v.messages, 'show')!;
		assert.strictEqual(after.title, 'Local run · a.yaml');
		assert.strictEqual(after.state.noFile, undefined);
	});

	test('UNRESOLVED: switching editors with no resolved view posts nothing and makes no store for a file that never ran; resolve then shows the current file', async () => {
		start();
		write('level=info msg=a\n');
		focus(URI);
		focus(OTHER);
		focus(MD);
		write('level=info msg=b\n');
		await tick();
		assert.deepStrictEqual(logPanels.viewPosted(), [], 'nothing posted');
		assert.strictEqual(storeKeys().includes(OTHER.toString()), false, 'no store for b.yaml');
		focus(URI);
		assert.deepStrictEqual(logPanels.viewPosted(), []);
		const v = await resolve();
		const show = lastOf(v.messages, 'show')!;
		assert.strictEqual(show.title, 'Local run · a.yaml');
		assert.deepStrictEqual(show.rows.map((r) => r.message), ['a', 'b']);
		// Resolved, a file that never ran shows the not-run state, still with no store.
		focus(OTHER);
		assert.deepStrictEqual(lastOf(v.messages, 'show')!.state.panelState, { kind: 'notRun', file: 'b.yaml' });
		assert.strictEqual(storeKeys().includes(OTHER.toString()), false);
		// Closed: the view's lines are not posted; reopened, it is shown whole.
		focus(URI);
		v.dispose();
		const count = logPanels.viewPosted().length;
		write('level=info msg=c\n');
		await tick();
		assert.strictEqual(logPanels.viewPosted().length, count);
		const again = await resolve();
		assert.deepStrictEqual(lastOf(again.messages, 'show')!.rows.map((r) => r.message), ['a', 'b', 'c']);
	});

	test('UNDETECTED: the shown file, still active, stops being a config: no note', async () => {
		focus(URI);
		await resolve();
		configs.delete(URI.toString());
		detection.fire({ uri: URI.toString(), detected: false });
		assert.strictEqual(logPanels.viewFile()?.toString(), URI.toString());
		assert.strictEqual(logPanels.viewStateOfView()!.followNote, null);
		focus(MD);
		assert.strictEqual(logPanels.viewStateOfView()!.followNote, 'Showing the last pipeline file: a.yaml');
	});

	test('GRAPH: an explicit open of a non-active file shows it until the next pipeline editor change', async () => {
		focus(URI);
		await resolve();
		await logPanels.showInView(OTHER);
		assert.strictEqual(logPanels.viewFile()?.toString(), OTHER.toString());
		focus(MD);
		assert.strictEqual(logPanels.viewFile()?.toString(), OTHER.toString());
		focus(URI);
		assert.strictEqual(logPanels.viewFile()?.toString(), URI.toString());
	});
});
