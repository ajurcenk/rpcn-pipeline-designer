import * as assert from 'assert';
import * as vscode from 'vscode';
import { ArgsResult } from '../../../adapters/redpandaConnect/args';
import { BinaryState } from '../../../adapters/redpandaConnect/binary';
import { SpawnOptions, StreamingChild, StreamingExit, StreamingHandlers } from '../../../adapters/redpandaConnect/process';
import {
	ACTIVE_DETECTED_KEY, ACTIVE_RUNNING_KEY, DETECTED_PATHS_KEY, exitLine, NOT_DETECTED_MESSAGE, NOT_ON_DISK_MESSAGE, portTakenMessage, RunChange, RunController, RunHost,
	endedMenuTitle, RUN_MENU_COMMAND, RunOutput, SET_VARIABLES_ACTION, SHOW_LOG_ACTION, SHOW_METRICS_ACTION, SHOW_TERMINAL_ACTION, STOP_GRACE_MS, statusText, stopAction, UNTITLED_MESSAGE, unsetVariablesMessage, unsetVariablesReminder,
} from '../../../adapters/vscode/run';

const BIN = '/bin/redpanda-connect';
const OK: BinaryState = { kind: 'ok', path: BIN, version: '4.112.0', invocation: [BIN] };

class FakeChild implements StreamingChild {
	readonly signals: string[] = [];
	readonly stops: number[] = [];
	private resolveExit!: (e: StreamingExit) => void;
	readonly exited = new Promise<StreamingExit>((r) => { this.resolveExit = r; });
	/** Whether the child exits on SIGINT (else only on SIGKILL, which `stop` sends after the grace, like the real one). */
	constructor(readonly handlers: StreamingHandlers, readonly spawnOptions: SpawnOptions, private readonly honoursInt = true,
		private readonly intDelayMs = 0) {}
	kill(signal: NodeJS.Signals = 'SIGTERM'): void {
		this.signals.push(signal);
		if (signal === 'SIGKILL' || signal === 'SIGTERM') {
			this.end({ kind: 'exited', exitCode: null, signal });
		}
	}
	stop(graceMs: number): Promise<StreamingExit> {
		this.stops.push(graceMs);
		this.signals.push('SIGINT');
		if (this.honoursInt) {
			setTimeout(() => this.end({ kind: 'exited', exitCode: 0, signal: null }), this.intDelayMs);
		} else {
			const timer = setTimeout(() => this.kill('SIGKILL'), graceMs);
			void this.exited.then(() => clearTimeout(timer));
		}
		return this.exited;
	}
	end(exit: StreamingExit): void {
		this.resolveExit(exit);
	}
}

interface FakeTerminal { name: string; pty: vscode.Pseudoterminal; shown: number; disposed: boolean; output: string }

function fakeDoc(name: string, options: { untitled?: boolean; dirty?: boolean; saveOk?: boolean } = {}) {
	const uri = options.untitled ? vscode.Uri.parse(`untitled:${name}`) : vscode.Uri.file(`/ws/${name}`);
	const doc = {
		uri, isUntitled: !!options.untitled, isDirty: !!options.dirty, saves: 0,
		save: async () => { doc.saves++; doc.isDirty = false; return options.saveOk ?? true; },
	};
	return doc;
}
type FakeDoc = ReturnType<typeof fakeDoc>;

const tick = () => new Promise((r) => setTimeout(r, 10));

suite('adapters/vscode RunController', () => {
	let docs: FakeDoc[];
	let active: FakeDoc | undefined;
	let terminals: FakeTerminal[];
	let children: FakeChild[];
	let contexts: Map<string, boolean | string[]>;
	let intDelayMs: number;
	let deferOpen: boolean;
	let refreshes: number;
	let refreshTo: BinaryState;
	let infos: string[];
	let errors: string[];
	let logs: string[];
	let warnings: number;
	let state: BinaryState;
	let detected: Set<string>;
	let honoursInt: boolean;
	let status: { text: string; tooltip?: string; command?: vscode.Command; visible: boolean };
	let built: (s: BinaryState, p: string, port: number | undefined) => ArgsResult;
	/** Ticket 7.2: the ports `freePort` gives, in turn, and the run changes heard. */
	let nextPort: number;
	let portFails: boolean;
	let changes: RunChange[];
	/** Ticket 46: what the unset check returns, the prompts shown, their answer and the variables set. */
	let unset: string[];
	let prompts: [string, string][];
	let promptAnswer: string | undefined;
	/** When set, the refusal stays open until it resolves. */
	let promptGate: Promise<string | undefined> | undefined;
	let setCalls: [string, string][];
	let setAnswer: (name: string) => string | undefined;
	const activeChange = new vscode.EventEmitter<unknown>();
	const detectionChange = new vscode.EventEmitter<{ uri: string; detected: boolean }>();
	let controller: RunController;

	function make(): void {
		const host: RunHost = {
			createTerminal: (options) => {
				const t: FakeTerminal = { name: options.name, pty: options.pty, shown: 0, disposed: false, output: '' };
				options.pty.onDidWrite((text) => { t.output += text; });
				if (deferOpen) {
					setTimeout(() => options.pty.open(undefined), 5); // VS Code opens the pty later
				} else {
					options.pty.open(undefined);
				}
				terminals.push(t);
				return {
					name: options.name,
					show: () => { t.shown++; },
					dispose: () => { t.disposed = true; options.pty.close(); },
				} as unknown as vscode.Terminal;
			},
			createStatusBarItem: () => ({
				get text() { return status.text; }, set text(v: string) { status.text = v; },
				get tooltip() { return status.tooltip; }, set tooltip(v) { status.tooltip = v as string; },
				get command() { return status.command; }, set command(v) { status.command = v as vscode.Command; },
				show: () => { status.visible = true; }, hide: () => { status.visible = false; }, dispose: () => undefined,
			}) as unknown as vscode.StatusBarItem,
			activeDocument: () => active as unknown as vscode.TextDocument,
			onDidChangeActiveTextEditor: activeChange.event,
			findDocument: (uri) => docs.find((d) => d.uri.toString() === uri.toString()) as unknown as vscode.TextDocument,
			showInformationMessage: (m) => { infos.push(m); },
			showErrorMessage: (m) => { errors.push(m); },
			setContext: (k, v) => { contexts.set(k, v); },
			cwdFor: () => '/ws',
			showErrorPrompt: (m, a) => { prompts.push([m, a]); return promptGate ?? Promise.resolve(promptAnswer); },
			// A name set (as answered) is no longer unset; another answer (an edited secret name) leaves it unset.
			setVariable: async (n, u) => {
				setCalls.push([n, u.toString()]);
				const answer = setAnswer(n);
				if (answer === n) {
					unset = unset.filter((x) => x !== n);
				}
				return answer;
			},
		};
		controller = new RunController({
			binary: {
				get state() { return state; },
				refresh: async () => { refreshes++; state = refreshTo; return state; },
				showBinaryWarning: () => { warnings++; return true; },
			},
			detection: {
				isDetected: (u) => detected.has(u.toString()), detectedUris: () => [...detected],
				onDidChangeDetection: detectionChange.event,
			},
			log: (l) => logs.push(l),
			host,
			build: (s, p, port) => built(s, p, port),
			freePort: async () => {
				if (portFails) {
					throw new Error('no port');
				}
				return nextPort++;
			},
			spawn: (invocation, args, handlers, options) => {
				const child = new FakeChild(handlers ?? {}, options ?? {}, honoursInt, intDelayMs);
				children.push(child);
				return child;
			},
			graceMs,
			unsetVariables: (uri) => { unsetChecks.push(uri.toString()); return unset; },
			showMetrics: (uri) => { metricsShown.push(uri.toString()); },
			showLog: (uri) => { logsShown.push(uri.toString()); },
		});
		controller.onDidChangeRun((c) => changes.push(c));
	}
	let unsetChecks: string[];
	let graceMs: number | undefined;
	/** Ticket 9: the status bar menu's Show pipeline metrics, by URI. */
	let metricsShown: string[];
	/** Story 75: the menu's Show log, by URI. */
	let logsShown: string[];

	setup(() => {
		docs = [fakeDoc('a.yaml'), fakeDoc('b.yaml')];
		active = docs[0];
		terminals = [];
		children = [];
		contexts = new Map();
		infos = [];
		errors = [];
		logs = [];
		warnings = 0;
		state = OK;
		detected = new Set(docs.map((d) => d.uri.toString()));
		honoursInt = true;
		intDelayMs = 0;
		deferOpen = false;
		refreshes = 0;
		refreshTo = OK;
		graceMs = 50;
		status = { text: '', visible: false };
		unset = [];
		prompts = [];
		promptAnswer = undefined;
		promptGate = undefined;
		setCalls = [];
		setAnswer = (n) => n;
		unsetChecks = [];
		metricsShown = [];
		logsShown = [];
		nextPort = 41001;
		portFails = false;
		changes = [];
		built = (_s, p, port) => ({
			kind: 'ok', command: BIN,
			args: ['run', ...(port === undefined ? ['--set', 'http.enabled=false'] : ['--set', 'http.enabled=true', '--set', `http.address=127.0.0.1:${port}`]), p],
			env: { NO_COLOR: '1', FOO: 'x' },
		});
		make();
	});

	teardown(() => controller.dispose());

	test('RUN: terminal named after the file, $ line, streamed output, Stop in the status bar, context keys', async () => {
		await controller.run();
		assert.strictEqual(terminals.length, 1);
		assert.strictEqual(terminals[0].name, 'Redpanda Connect: a.yaml');
		assert.deepStrictEqual(children[0].spawnOptions, { env: { NO_COLOR: '1', FOO: 'x' }, cwd: '/ws' });
		children[0].handlers.onStdout?.('tick\n');
		children[0].handlers.onStderr?.('level=info msg=x\n');
		assert.strictEqual(terminals[0].output,
			`\x1b[2m$ ${BIN} run --set http.enabled=true --set http.address=127.0.0.1:41001 /ws/a.yaml\x1b[0m\r\ntick\r\nlevel=info msg=x\r\n`);
		// Ticket 9: while running, the item opens its menu (Stop / Show pipeline metrics).
		assert.deepStrictEqual([status.text, status.visible, status.command?.command], ['$(debug-stop) Stop pipeline', true, RUN_MENU_COMMAND]);
		assert.strictEqual(contexts.get(ACTIVE_DETECTED_KEY), true);
		assert.strictEqual(contexts.get(ACTIVE_RUNNING_KEY), true);
		assert.strictEqual(controller.phaseOf(docs[0].uri), 'running');
	});

	test('DIRTY: saved first; a failed save runs nothing', async () => {
		docs[0].isDirty = true;
		await controller.run();
		assert.strictEqual(docs[0].saves, 1);
		assert.strictEqual(children.length, 1);
		docs[1] = fakeDoc('b.yaml', { dirty: true, saveOk: false });
		await controller.run(docs[1].uri);
		assert.strictEqual(children.length, 1);
		assert.deepStrictEqual(logs, ['Run b.yaml: the file could not be saved; not running.']);
	});

	test('STOP: SIGINT with the grace; exit status and exit line; terminal stays', async () => {
		await controller.run();
		controller.stop();
		await tick();
		assert.deepStrictEqual(children[0].stops, [50]);
		assert.strictEqual(status.text, '$(circle-slash) Pipeline stopped', 'a stop the user asked for, though the exit code is 0');
		assert.strictEqual(status.command?.command, RUN_MENU_COMMAND, 'story 79: the ended run\'s menu');
		assert.ok(terminals[0].output.endsWith('Redpanda Connect stopped (exit code 0).\r\n'));
		assert.strictEqual(terminals[0].disposed, false);
		assert.strictEqual(contexts.get(ACTIVE_RUNNING_KEY), false);
	});

	test('STOP_ESCALATE: a second Stop while stopping kills at once', async () => {
		honoursInt = false;
		await controller.run();
		controller.stop();
		assert.strictEqual(status.text, '$(loading~spin) Stopping…');
		controller.stop();
		await tick();
		assert.deepStrictEqual(children[0].signals, ['SIGINT', 'SIGKILL']);
		assert.strictEqual(status.text, '$(circle-slash) Pipeline stopped');
		assert.ok(terminals[0].output.endsWith('Redpanda Connect stopped by SIGKILL.\r\n'));
	});

	test('RERUN: the terminal is reused after exit', async () => {
		await controller.run();
		children[0].end({ kind: 'exited', exitCode: 1, signal: null });
		await tick();
		assert.strictEqual(status.text, '$(error) Pipeline exited (code 1)');
		assert.ok(terminals[0].output.endsWith('Redpanda Connect exited with code 1.\r\n'));
		controller.stop(); // Stop after the run ended changes nothing
		assert.strictEqual(status.text, '$(error) Pipeline exited (code 1)');
		await controller.run();
		assert.strictEqual(terminals.length, 1);
		assert.strictEqual(children.length, 2);
		assert.strictEqual(status.text, '$(debug-stop) Stop pipeline');
	});

	test('RERUN_RUNNING: Run while running stops, then starts in the same terminal', async () => {
		await controller.run();
		await controller.run();
		assert.deepStrictEqual(children[0].signals, ['SIGINT']);
		assert.strictEqual(children.length, 2);
		assert.strictEqual(terminals.length, 1);
		await tick();
		assert.strictEqual(controller.phaseOf(docs[0].uri), 'running', 'the old exit does not overwrite the new run');
	});

	test('CLOSED_TERMINAL / CLOSE_WHILE_RUNNING: closing kills the run; the next Run opens a new terminal', async () => {
		await controller.run();
		terminals[0].pty.close();
		await tick();
		assert.deepStrictEqual(children[0].signals, ['SIGKILL']);
		await controller.run();
		assert.strictEqual(terminals.length, 2);
		assert.strictEqual(terminals[1].name, 'Redpanda Connect: a.yaml');
	});

	test('CTRL_C: Ctrl+C in the terminal stops; other input is ignored', async () => {
		await controller.run();
		terminals[0].pty.handleInput?.('abc');
		assert.deepStrictEqual(children[0].signals, []);
		terminals[0].pty.handleInput?.('\x03');
		assert.deepStrictEqual(children[0].signals, ['SIGINT']);
	});

	test('UNTITLED / NOT_DETECTED: no run, the message', async () => {
		const untitled = fakeDoc('Untitled-1', { untitled: true });
		docs.push(untitled);
		detected.add(untitled.uri.toString());
		await controller.run(untitled.uri);
		detected.delete(docs[1].uri.toString());
		await controller.run(docs[1].uri);
		const virtual = { ...fakeDoc('v.yaml'), uri: vscode.Uri.parse('vscode-vfs://github/x/v.yaml') };
		docs.push(virtual);
		detected.add(virtual.uri.toString());
		await controller.run(virtual.uri);
		assert.deepStrictEqual(infos, [UNTITLED_MESSAGE, NOT_DETECTED_MESSAGE, NOT_ON_DISK_MESSAGE]);
		assert.strictEqual(children.length, 0);
	});

	test('NO_BINARY: the binary warning again, one log line, no terminal', async () => {
		state = { kind: 'missing' } as BinaryState;
		await controller.run();
		assert.strictEqual(warnings, 1);
		assert.deepStrictEqual(logs, ['Run a.yaml: no usable Redpanda Connect binary.']);
		assert.strictEqual(terminals.length, 0);
	});

	test('BUILDER_FAIL: an error notification and a log line, no terminal', async () => {
		built = () => ({ kind: 'unusableSetting', setting: 'redpandaConnect.resourceFiles', value: 'r.yaml', reason: 'relativePathWithoutWorkspace' });
		await controller.run();
		const message = 'redpandaConnect.resourceFiles "r.yaml" is a relative path, but no workspace folder is open.';
		assert.deepStrictEqual(errors, [`Can't run a.yaml: ${message}`]);
		assert.deepStrictEqual(logs, [`Run a.yaml: ${message}`]);
		assert.strictEqual(terminals.length, 0);
	});

	test('SPAWN_FAIL: the terminal says why; the status shows failed', async () => {
		await controller.run();
		children[0].end({ kind: 'spawnError', message: 'EACCES' });
		await tick();
		assert.ok(terminals[0].output.endsWith('Could not start Redpanda Connect: EACCES\r\n'));
		assert.strictEqual(status.text, '$(error) Pipeline failed to start');
		assert.deepStrictEqual(logs, ['Run a.yaml: Could not start Redpanda Connect: EACCES']);
	});

	test('TWO_FILES: two terminals; the status item follows the active editor', async () => {
		await controller.run(docs[0].uri);
		await controller.run(docs[1].uri);
		assert.deepStrictEqual(terminals.map((t) => t.name), ['Redpanda Connect: a.yaml', 'Redpanda Connect: b.yaml']);
		children[1].end({ kind: 'exited', exitCode: 2, signal: null });
		await tick();
		assert.strictEqual(status.text, '$(debug-stop) Stop pipeline', 'a.yaml is active and still running');
		active = docs[1];
		activeChange.fire(undefined);
		assert.strictEqual(status.text, '$(error) Pipeline exited (code 2)');
		active = fakeDoc('never-run.yaml');
		activeChange.fire(undefined);
		assert.strictEqual(status.visible, false);
	});

	test('DISPOSE: running children are killed and terminals closed', async () => {
		await controller.run(docs[0].uri);
		await controller.run(docs[1].uri);
		controller.dispose();
		assert.deepStrictEqual(children.map((c) => c.signals), [['SIGKILL'], ['SIGKILL']]);
		assert.ok(terminals.every((t) => t.disposed));
	});

	test('a second Run while one is being prepared is ignored', async () => {
		docs[0].isDirty = true;
		await Promise.all([controller.run(), controller.run()]);
		assert.strictEqual(children.length, 1);
	});

	test('status and exit wording', () => {
		assert.strictEqual(statusText('exited', { kind: 'notFound' }), '$(error) Pipeline failed to start');
		assert.strictEqual(exitLine({ kind: 'notFound' }), 'Could not start Redpanda Connect: the binary was not found.');
		assert.strictEqual(exitLine({ kind: 'exited', exitCode: null, signal: 'SIGINT' }), 'Redpanda Connect stopped by SIGINT.');
	});

	test('the production grace is 10 s', async () => {
		controller.dispose();
		graceMs = undefined;
		make();
		await controller.run();
		controller.stop();
		assert.strictEqual(STOP_GRACE_MS, 10_000);
		assert.deepStrictEqual(children[0].stops, [10_000]);
	});

	test('STOP_ESCALATE by the grace alone: Stopping…, then SIGKILL, then Pipeline stopped', async () => {
		honoursInt = false;
		await controller.run();
		controller.stop();
		assert.strictEqual(status.text, '$(loading~spin) Stopping…');
		await new Promise((r) => setTimeout(r, 100));
		assert.deepStrictEqual(children[0].signals, ['SIGINT', 'SIGKILL']);
		assert.strictEqual(status.text, '$(circle-slash) Pipeline stopped');
	});

	test('writes before VS Code opens the terminal are kept, including the $ line', async () => {
		deferOpen = true;
		await controller.run();
		children[0].handlers.onStdout?.('early\n');
		assert.strictEqual(terminals[0].output, '');
		await tick();
		assert.strictEqual(terminals[0].output, `\x1b[2m$ ${BIN} run --set http.enabled=true --set http.address=127.0.0.1:41001 /ws/a.yaml\x1b[0m\r\nearly\r\n`);
	});

	suite('ticket 7.2: the metrics port', () => {
		const argvOf = (child: FakeChild | undefined) => terminals[0]?.output ?? String(child);

		test('PORT: each run gets a free port in its argv; portOf while it lives; onDidChangeRun on start, stop and exit', async () => {
			await controller.run();
			assert.strictEqual(controller.portOf(docs[0].uri), 41001);
			assert.ok(argvOf(children[0]).includes('http.address=127.0.0.1:41001'), argvOf(children[0]));
			assert.deepStrictEqual(changes, [{ uri: docs[0].uri.toString(), phase: 'running', port: 41001 }]);
			controller.stop();
			assert.deepStrictEqual(changes[1], { uri: docs[0].uri.toString(), phase: 'stopping', port: 41001 });
			await tick();
			assert.deepStrictEqual(changes[2], { uri: docs[0].uri.toString(), phase: 'exited', port: undefined });
			assert.strictEqual(controller.portOf(docs[0].uri), undefined);
		});

		test('TWO_RUNS: parallel runs get different ports', async () => {
			await controller.run(docs[0].uri);
			await controller.run(docs[1].uri);
			assert.deepStrictEqual([controller.portOf(docs[0].uri), controller.portOf(docs[1].uri)], [41001, 41002]);
		});

		test('NO_PORT: when no port can be had, the run goes without metrics (http off)', async () => {
			portFails = true;
			await controller.run();
			assert.strictEqual(controller.portOf(docs[0].uri), undefined);
			assert.ok(terminals[0].output.includes('--set http.enabled=false'), terminals[0].output);
			assert.ok(logs.some((l) => l.startsWith('Run a.yaml: no free port for its metrics')), JSON.stringify(logs));
		});

		test('PORT_TAKEN: "address already in use" at the start restarts once with a new port; a second time shows the error', async () => {
			await controller.run();
			children[0].handlers.onStderr?.('level=error msg="HTTP Server error: listen tcp 127.0.0.1:41001: bind: address ');
			children[0].handlers.onStderr?.('already in use"\n');
			await tick();
			assert.deepStrictEqual(children[0].stops, [50], 'the first child is stopped');
			assert.strictEqual(children.length, 2, 'and the file run again');
			assert.strictEqual(controller.portOf(docs[0].uri), 41002);
			assert.strictEqual(controller.phaseOf(docs[0].uri), 'running');
			assert.ok(terminals[0].output.includes('127.0.0.1:41001 was already in use; restarting with another port.'), terminals[0].output);
			assert.ok(terminals[0].output.includes('http.address=127.0.0.1:41002'));
			assert.ok(!terminals[0].output.includes('Redpanda Connect stopped'), 'no exit line for the replaced child');
			assert.strictEqual(terminals.length, 1);
			assert.ok(!changes.some((c) => c.phase === 'exited'), JSON.stringify(changes));
			children[1].handlers.onStderr?.('listen tcp 127.0.0.1:41002: bind: address already in use\n');
			await tick();
			assert.strictEqual(children.length, 2, 'no second restart');
			assert.deepStrictEqual(errors, [portTakenMessage('a.yaml', 41002)]);
			assert.strictEqual(controller.phaseOf(docs[0].uri), 'running', 'the run goes on');
		});

		test('story 62 C12 rebind: the restart on a new port is marked as one (`rebind`); the run the user started is not', async () => {
			await controller.run();
			children[0].handlers.onStderr?.('listen tcp 127.0.0.1:41001: bind: address already in use\n');
			await tick();
			assert.strictEqual(children.length, 2);
			const running = changes.filter((c) => c.phase === 'running');
			assert.deepStrictEqual(running, [
				{ uri: docs[0].uri.toString(), phase: 'running', port: 41001 },
				{ uri: docs[0].uri.toString(), phase: 'running', port: 41002, rebind: true },
			]);
		});

		test('PORT_TAKEN: a Stop during the restart ends the run; no new child', async () => {
			intDelayMs = 30;
			await controller.run();
			children[0].handlers.onStderr?.('listen tcp 127.0.0.1:41001: bind: address already in use\n');
			controller.stop();
			await new Promise((r) => setTimeout(r, 60));
			assert.strictEqual(children.length, 1);
			assert.strictEqual(controller.phaseOf(docs[0].uri), 'exited');
			assert.strictEqual(status.text, '$(circle-slash) Pipeline stopped');
		});

		test('another address\'s bind error (a component\'s own server) restarts nothing', async () => {
			await controller.run();
			children[0].handlers.onStderr?.('level=error msg="Failed to connect: listen tcp 0.0.0.0:4196: bind: address already in use"\n');
			children[0].handlers.onStderr?.('listen tcp 127.0.0.1:410011: bind: address already in use\n');
			children[0].handlers.onStderr?.('address already in use\n');
			await tick();
			assert.strictEqual(children.length, 1);
			assert.deepStrictEqual(children[0].stops, []);
			assert.deepStrictEqual(errors, []);
			assert.strictEqual(controller.portOf(docs[0].uri), 41001);
		});

		test('with no port, the same text restarts nothing', async () => {
			portFails = true;
			await controller.run();
			children[0].handlers.onStderr?.('address already in use\n');
			await tick();
			assert.strictEqual(children.length, 1);
			assert.deepStrictEqual(errors, []);
		});
	});

	test('Stop during a re-run\'s wait cancels the restart', async () => {
		intDelayMs = 30; // the old run takes a moment to exit on SIGINT
		await controller.run();
		const rerun = controller.run();
		await tick();
		controller.stop(); // phase is stopping: SIGKILL, and the restart is cancelled
		await rerun;
		assert.strictEqual(children.length, 1, 'no new run started');
		assert.deepStrictEqual(children[0].signals, ['SIGINT', 'SIGKILL']);
		assert.strictEqual(status.text, '$(circle-slash) Pipeline stopped');
	});

	test('closing the terminal during a re-run\'s wait cancels the restart', async () => {
		intDelayMs = 30;
		await controller.run();
		const rerun = controller.run();
		await tick();
		terminals[0].pty.close();
		await rerun;
		assert.strictEqual(children.length, 1);
		assert.strictEqual(terminals.length, 1, 'no terminal reopened');
	});

	test('a Run while the re-run is waiting is ignored with a log line', async () => {
		intDelayMs = 30;
		await controller.run();
		const rerun = controller.run();
		await controller.run();
		await rerun;
		assert.ok(logs.includes('Run a.yaml: already starting; ignored.'));
		assert.strictEqual(children.length, 2);
	});

	test('Run before the binary has resolved waits for the resolution', async () => {
		state = { kind: 'unresolved' } as BinaryState;
		await controller.run();
		assert.strictEqual(refreshes, 1);
		assert.strictEqual(children.length, 1);
		state = { kind: 'unresolved' } as BinaryState;
		refreshTo = { kind: 'missing' } as BinaryState;
		await controller.run(docs[1].uri);
		assert.strictEqual(warnings, 1);
	});

	test('context keys: detected paths for the editor title; detection changes refresh them', async () => {
		assert.deepStrictEqual(contexts.get(DETECTED_PATHS_KEY), ['/ws/a.yaml', '/ws/b.yaml']);
		detected.delete(docs[0].uri.toString());
		detectionChange.fire({ uri: docs[0].uri.toString(), detected: false });
		assert.strictEqual(contexts.get(ACTIVE_DETECTED_KEY), false);
		assert.deepStrictEqual(contexts.get(DETECTED_PATHS_KEY), ['/ws/b.yaml']);
	});

	// Ticket 46: Run refuses before the binary starts when a variable it would stop on is not set.
	suite('RUN_REFUSED', () => {
		test('no process starts; one message names every unset variable and offers Set…', async () => {
			unset = ['A', 'B'];
			await controller.run();
			await tick();
			assert.strictEqual(children.length, 0);
			assert.strictEqual(terminals.length, 0);
			assert.deepStrictEqual(unsetChecks, [docs[0].uri.toString()]);
			assert.deepStrictEqual(prompts, [["Can't run a.yaml: the environment variables A, B are not set.", SET_VARIABLES_ACTION]]);
			assert.deepStrictEqual(setCalls, [], 'dismissed: nothing is set');
		});

		test('Set… sets each in turn for the config; Escape on one stops; once set, Run starts as today', async () => {
			unset = ['A', 'secrets.S', 'B', 'C'];
			promptAnswer = SET_VARIABLES_ACTION;
			setAnswer = (n) => (n === 'B' ? undefined : n);
			await controller.run();
			await tick();
			assert.strictEqual(children.length, 0);
			assert.deepStrictEqual(setCalls, [['A', docs[0].uri.toString()], ['B', docs[0].uri.toString()]], 'secrets.S has no fix; Escape on B stops');
			unset = [];
			await controller.run();
			assert.strictEqual(children.length, 1);
		});

		test('a secret set under an edited name leaves the variable unset: the chain stops, Run stays refused', async () => {
			unset = ['A', 'B'];
			promptAnswer = SET_VARIABLES_ACTION;
			setAnswer = (n) => (n === 'A' ? 'A_RENAMED' : n);
			await controller.run();
			await tick();
			assert.deepStrictEqual(setCalls.map(([n]) => n), ['A'], 'no prompt for B');
			assert.deepStrictEqual(unset, ['A', 'B']);
			await controller.run();
			await tick();
			assert.strictEqual(children.length, 0);
		});

		test('a further Run while the refusal or its Set… chain is open gets a plain message, never a second chain; once it closes, Run refuses again', async () => {
			unset = ['A', 'B'];
			let close!: (v: string | undefined) => void;
			promptGate = new Promise((r) => { close = r; });
			await controller.run();
			await controller.run();
			await tick();
			assert.strictEqual(prompts.length, 1, 'one refusal with Set…');
			assert.deepStrictEqual(errors, ["Can't run a.yaml: A, B are not set. Use the open message, or set them from the Environment view."]);
			assert.strictEqual(unsetVariablesReminder('a.yaml', ['A']), "Can't run a.yaml: A is not set. Use the open message, or set them from the Environment view.");
			close(undefined);
			await tick();
			promptGate = undefined;
			await controller.run();
			await tick();
			assert.strictEqual(prompts.length, 2);
			assert.strictEqual(children.length, 0);
		});

		test('only ${secrets.X}: the message says only Redpanda Cloud sets it, with no button', async () => {
			unset = ['secrets.S'];
			await controller.run();
			await tick();
			assert.strictEqual(children.length, 0);
			assert.deepStrictEqual(prompts, []);
			assert.deepStrictEqual(errors, ["Can't run a.yaml: the environment variable secrets.S is not set. Only Redpanda Cloud sets secrets.S: a local Run cannot."]);
		});

		test('the check comes before a running pipeline is stopped; a re-run that is refused leaves it running', async () => {
			await controller.run();
			unset = ['A'];
			await controller.run();
			await tick();
			assert.deepStrictEqual(children[0].stops, []);
			assert.strictEqual(controller.phaseOf(docs[0].uri), 'running');
		});

		test('the message has names only', () => {
			assert.strictEqual(unsetVariablesMessage('x.yaml', ['A']), "Can't run x.yaml: the environment variable A is not set.");
			assert.strictEqual(unsetVariablesMessage('x.yaml', ['A', 'secrets.B']),
				"Can't run x.yaml: the environment variables A, secrets.B are not set. Only Redpanda Cloud sets secrets.B: a local Run cannot.");
		});
	});
	suite('ticket 9: the status bar menu, the running files and the output rate', () => {
		test('STATUS_BAR: the running item\'s menu offers Stop <file> and Show pipeline metrics; each does its own', async () => {
			await controller.run();
			const menus: [string, readonly string[]][] = [];
			let answer: string | undefined = SHOW_METRICS_ACTION;
			controller.ui = { menu: async (title, entries) => { menus.push([title, entries]); return answer; } };
			assert.deepStrictEqual(status.command?.arguments?.map(String), [docs[0].uri.toString()]);
			await controller.menu(docs[0].uri);
			assert.deepStrictEqual(menus, [['a.yaml is running', [stopAction('a.yaml'), SHOW_METRICS_ACTION, SHOW_LOG_ACTION]]]);
			assert.strictEqual(status.tooltip, 'Stop a.yaml, or show its pipeline metrics or its pipeline logs');
			assert.deepStrictEqual(metricsShown, [docs[0].uri.toString()]);
			assert.strictEqual(controller.phaseOf(docs[0].uri), 'running', 'Show pipeline metrics stops nothing');
			answer = undefined;
			await controller.menu(docs[0].uri);
			assert.strictEqual(controller.phaseOf(docs[0].uri), 'running', 'a dismissed menu does nothing');
			answer = stopAction('a.yaml');
			await controller.menu(docs[0].uri);
			await tick();
			assert.deepStrictEqual(children[0].stops, [50]);
			assert.strictEqual(status.command?.command, RUN_MENU_COMMAND, 'story 79: after exit, the ended run\'s menu');
			assert.deepStrictEqual(metricsShown, [docs[0].uri.toString()]);
		});

		test('story 79, EXITED: the ended run\'s item opens Show terminal / Show pipeline logs; Show terminal shows the terminal, Show pipeline logs calls showLog', async () => {
			await controller.run();
			controller.stop();
			await tick();
			assert.strictEqual(controller.phaseOf(docs[0].uri), 'exited');
			assert.strictEqual(status.command?.command, RUN_MENU_COMMAND);
			assert.deepStrictEqual(status.command?.arguments?.map(String), [docs[0].uri.toString()]);
			assert.strictEqual(status.tooltip, 'Show the terminal or the pipeline logs of a.yaml');
			const menus: [string, readonly string[]][] = [];
			let answer: string | undefined = SHOW_TERMINAL_ACTION;
			controller.ui = { menu: async (title, entries) => { menus.push([title, entries]); return answer; } };
			const shown = terminals[0].shown;
			await controller.menu(docs[0].uri);
			assert.deepStrictEqual(menus, [[endedMenuTitle('a.yaml'), [SHOW_TERMINAL_ACTION, SHOW_LOG_ACTION]]]);
			assert.strictEqual(terminals[0].shown, shown + 1, 'Show terminal does what the click did before');
			assert.deepStrictEqual(logsShown, []);
			answer = SHOW_LOG_ACTION;
			await controller.menu(docs[0].uri);
			assert.deepStrictEqual(logsShown, [docs[0].uri.toString()]);
			assert.strictEqual(terminals[0].shown, shown + 1);
			answer = undefined;
			await controller.menu(docs[0].uri);
			assert.deepStrictEqual(logsShown, [docs[0].uri.toString()], 'a dismissed menu does nothing');
			assert.strictEqual(controller.phaseOf(docs[0].uri), 'exited', 'nothing runs again');
		});

		test('story 75, MENU: Show pipeline logs (story 78\'s name) calls showLog on the file and stops nothing', async () => {
			assert.strictEqual(SHOW_LOG_ACTION, 'Show pipeline logs');
			await controller.run();
			controller.ui = { menu: async () => SHOW_LOG_ACTION };
			await controller.menu(docs[0].uri);
			assert.deepStrictEqual(logsShown, [docs[0].uri.toString()]);
			assert.deepStrictEqual(metricsShown, []);
			assert.strictEqual(controller.phaseOf(docs[0].uri), 'running');
		});

		test('story 75: onDidOutput gives each stdout and stderr chunk as written, with its stream; the $ line, the exit line are not in it; the terminal is unchanged', async () => {
			const out: RunOutput[] = [];
			controller.onDidOutput((o) => out.push(o));
			await controller.run();
			children[0].handlers.onStdout?.('level=info msg=a\nhalf');
			children[0].handlers.onStderr?.(' line\n');
			children[0].end({ kind: 'exited', exitCode: 0, signal: null });
			await tick();
			assert.deepStrictEqual(out, [
				{ uri: docs[0].uri.toString(), chunk: 'level=info msg=a\nhalf', stream: 'stdout' },
				{ uri: docs[0].uri.toString(), chunk: ' line\n', stream: 'stderr' },
			]);
			const transcript = controller.outputOf(docs[0].uri)!;
			assert.ok(transcript.endsWith('level=info msg=a\nhalf line\nRedpanda Connect exited with code 0.\n'), transcript);
		});

		test('STOPPING: the item kills at once, with no menu', async () => {
			honoursInt = false;
			await controller.run();
			controller.stop();
			assert.strictEqual(status.command?.command, 'redpandaConnect.stop');
			let menus = 0;
			controller.ui = { menu: async () => { menus++; return undefined; } };
			await controller.menu(docs[0].uri);
			await tick();
			assert.strictEqual(menus, 0);
			assert.ok(children[0].signals.includes('SIGKILL'));
		});

		test('runningUris: the files whose run lives', async () => {
			assert.deepStrictEqual(controller.runningUris(), []);
			await controller.run(docs[0].uri);
			await controller.run(docs[1].uri);
			assert.deepStrictEqual(controller.runningUris().map(String), [docs[0].uri.toString(), docs[1].uri.toString()]);
			controller.stop(docs[0].uri);
			await tick();
			assert.deepStrictEqual(controller.runningUris().map(String), [docs[1].uri.toString()]);
		});

		test('the output rate shows on the running item of the run the tab reads only; none, another file\'s or a stop clears it', async () => {
			await controller.run();
			controller.setOutputRate({ uri: docs[0].uri.toString(), rate: 200 });
			assert.strictEqual(status.text, '$(debug-stop) Stop pipeline · 200.0/s');
			controller.setOutputRate({ uri: docs[0].uri.toString(), rate: null });
			assert.strictEqual(status.text, '$(debug-stop) Stop pipeline');
			controller.setOutputRate({ uri: docs[1].uri.toString(), rate: 50 });
			assert.strictEqual(status.text, '$(debug-stop) Stop pipeline');
			controller.setOutputRate({ uri: docs[0].uri.toString(), rate: 12.5 });
			assert.strictEqual(status.text, '$(debug-stop) Stop pipeline · 12.5/s');
			controller.setOutputRate(undefined);
			assert.strictEqual(status.text, '$(debug-stop) Stop pipeline');
			controller.setOutputRate({ uri: docs[0].uri.toString(), rate: 12.5 });
			controller.stop();
			await tick();
			assert.strictEqual(status.text, '$(circle-slash) Pipeline stopped');
		});
	});
});
