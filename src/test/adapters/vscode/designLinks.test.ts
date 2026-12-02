import * as assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import type { RpcnCheckOutcome, runRpcnCheck } from '../../../adapters/assistant/rpcnTools';
import { DesignLinks, DESIGN_LINKS_SOURCE, statusTooltip, NO_SKILLS_LINE, NO_UV_LINE, type DesignLinksSettings, type DesignLinksSource } from '../../../adapters/vscode/designLinks';
import { makeTempDir, writeFakeBinary } from '../../helpers/fakeBinary';

// Story 15: the design links service: which files run, the process handling (exit 0, exit 2, no JSON, a
// spawn error, no uv), the debounce and abort, the setting, the script override, and the diagnostics.

class FakeWatcher implements vscode.FileSystemWatcher {
	readonly create = new vscode.EventEmitter<vscode.Uri>();
	readonly change = new vscode.EventEmitter<vscode.Uri>();
	readonly remove = new vscode.EventEmitter<vscode.Uri>();
	readonly ignoreCreateEvents = false;
	readonly ignoreChangeEvents = false;
	readonly ignoreDeleteEvents = false;
	readonly onDidCreate = this.create.event;
	readonly onDidChange = this.change.event;
	readonly onDidDelete = this.remove.event;
	dispose(): void {
		this.create.dispose();
		this.change.dispose();
		this.remove.dispose();
	}
}

class FakeSource implements DesignLinksSource {
	readonly open = new vscode.EventEmitter<vscode.TextDocument>();
	readonly close = new vscode.EventEmitter<vscode.TextDocument>();
	readonly save = new vscode.EventEmitter<vscode.TextDocument>();
	readonly configuration = new vscode.EventEmitter<vscode.ConfigurationChangeEvent>();
	readonly onDidOpenTextDocument = this.open.event;
	readonly onDidCloseTextDocument = this.close.event;
	readonly onDidSaveTextDocument = this.save.event;
	readonly onDidChangeConfiguration = this.configuration.event;
	docs: vscode.TextDocument[] = [];
	collection: vscode.DiagnosticCollection | undefined;
	readonly watchers: FakeWatcher[] = [];
	get textDocuments() { return this.docs; }
	createDiagnosticCollection(): vscode.DiagnosticCollection {
		this.collection = vscode.languages.createDiagnosticCollection(`rpcn-links-test-${Math.random()}`);
		return this.collection;
	}
	createFileSystemWatcher(): vscode.FileSystemWatcher {
		const w = new FakeWatcher();
		this.watchers.push(w);
		return w;
	}
	getWorkspaceFolder(): vscode.WorkspaceFolder | undefined {
		return undefined;
	}
	setting(name: string): void {
		this.configuration.fire({ affectsConfiguration: (s: string) => name.startsWith(s) || s.startsWith(name) });
	}
	dispose(): void {
		this.open.dispose();
		this.close.dispose();
		this.save.dispose();
		this.configuration.dispose();
		this.collection?.dispose();
	}
}

interface Call {
	readonly script: string;
	readonly argv: readonly string[];
	readonly env: Readonly<Record<string, string>>;
	readonly cwd: string;
	readonly signal?: AbortSignal;
	finish(outcome: Partial<RpcnCheckOutcome>): void;
}

/** A `run` the test finishes. */
class ControlledRun {
	readonly calls: Call[] = [];
	readonly run: typeof runRpcnCheck = (script, argv, env, cwd, _timeoutMs, signal) => new Promise((resolve) => {
		const call: Call = { script, argv, env, cwd, signal, finish: (o) => resolve({ code: 0, stdout: '', stderr: '', timedOut: false, ...o }) };
		signal?.addEventListener('abort', () => resolve({ code: null, stdout: '', stderr: '', timedOut: false, aborted: true }));
		this.calls.push(call);
	});
}

const tick = (ms = 20) => new Promise((r) => setTimeout(r, ms));
async function until(predicate: () => boolean, what = 'the condition'): Promise<void> {
	for (let i = 0; i < 300 && !predicate(); i++) {
		await tick(10);
	}
	assert.ok(predicate(), what);
}

const PIPELINE = 'input:\n  stdin: {}\noutput:\n  stdout: {}\n';

function envelope(pipeline: string, extra: Record<string, unknown> = {}): string {
	const stem = pipeline.replace(/\.ya?ml$/, '');
	const missing = (s: string) => ({ file: stem + s, state: 'missing', reasons: [], error: null, check: null });
	return JSON.stringify({
		schema: 1, ok: true, command: 'links', binary: null, errors: [],
		data: {
			pipeline, name: path.basename(stem),
			design: { ...missing('.design.md'), deviations: null, open: null },
			test_report: {
				file: `${stem}.test-report.md`, state: 'ready', reasons: [], error: null, check: {}, verdict: 'pass', pipeline_current: true,
				design_check: [{ section: 'Input', finding: 'Reads Kafka', result: 'mismatch' }], design_check_summary: null,
			},
			change: { ...missing('.change.md'), pipeline_current: false },
			...extra,
		},
	});
}

suite('adapters/vscode design links service (story 15)', () => {
	let dir: string;
	let skills: string;
	let binDir: string;
	let source: FakeSource;
	let run: ControlledRun;
	let service: DesignLinks | undefined;
	let settings: DesignLinksSettings;
	let detected: (uri: vscode.Uri) => boolean;
	const detectionChanged = new vscode.EventEmitter<{ uri: string; detected: boolean }>();
	const logs: string[] = [];

	setup(() => {
		dir = makeTempDir('rpcn-links-unit-');
		skills = path.join(dir, 'skills-copy');
		// Only rpcn-design and rpcn-test carry the script here: the first present is used.
		for (const skill of ['rpcn-design', 'rpcn-test']) {
			fs.mkdirSync(path.join(skills, 'skills', skill, 'scripts'), { recursive: true });
			fs.writeFileSync(path.join(skills, 'skills', skill, 'scripts', 'rpcn_check.py'), '# fake\n');
		}
		binDir = path.join(dir, 'bin');
		fs.mkdirSync(binDir);
		writeFakeBinary(binDir, 'uv', 'exit 0');
		source = new FakeSource();
		run = new ControlledRun();
		settings = { enabled: true, scriptPath: '' };
		detected = () => true;
		logs.length = 0;
	});
	teardown(() => {
		service?.dispose();
		service = undefined;
		source.dispose();
		fs.rmSync(dir, { recursive: true, force: true });
	});

	function start(overrides: Partial<ConstructorParameters<typeof DesignLinks>[0]> = {}): DesignLinks {
		service = new DesignLinks({
			detection: { isDetected: (uri) => detected(typeof uri === 'string' ? vscode.Uri.parse(uri) : uri), onDidChangeDetection: detectionChanged.event },
			skillsDir: () => skills,
			uvCacheDir: path.join(dir, 'uv-cache'),
			log: (l) => logs.push(l),
			mask: (t) => t.split(dir).join('<dir>'),
			baseEnv: () => ({ PATH: binDir, HOME: '/home/someone', LANG: 'en_US.UTF-8', SECRET: 'x' }),
			run: run.run,
			debounceMs: 30,
			settings: () => settings,
			source,
			...overrides,
		});
		return service;
	}

	async function openDoc(name: string, text = PIPELINE): Promise<vscode.TextDocument> {
		const file = path.join(dir, name);
		fs.writeFileSync(file, text);
		const doc = await vscode.workspace.openTextDocument(file);
		source.docs.push(doc);
		source.open.fire(doc);
		return doc;
	}

	test('exit 0: `uv run <script> links <pipeline>` with the minimal environment, from the pipeline\'s folder; the data and a Warning', async () => {
		const s = start();
		const doc = await openDoc('orders.yaml');
		await until(() => run.calls.length === 1, 'one run');
		const call = run.calls[0];
		assert.strictEqual(call.script, path.join(skills, 'skills', 'rpcn-design', 'scripts', 'rpcn_check.py'), 'the first skill that has the script');
		assert.deepStrictEqual(call.argv, ['links', doc.uri.fsPath]);
		assert.strictEqual(call.cwd, dir);
		assert.deepStrictEqual(call.env, { PATH: binDir, HOME: '/home/someone', LANG: 'en_US.UTF-8', NO_COLOR: '1', UV_CACHE_DIR: path.join(dir, 'uv-cache') });
		call.finish({ code: 0, stdout: envelope(doc.uri.fsPath) });
		await until(() => s.dataFor(doc.uri) !== undefined, 'the data');
		const diags = source.collection!.get(doc.uri) ?? [];
		assert.deepStrictEqual(diags.map((d) => [d.range.start.line, d.message, d.severity, d.source]),
			[[0, 'Design check: Input: Reads Kafka', vscode.DiagnosticSeverity.Warning, DESIGN_LINKS_SOURCE]]);
		assert.deepStrictEqual(logs, []);
		// Closed: the data and the diagnostics go.
		source.docs = [];
		source.close.fire(doc);
		assert.strictEqual(s.dataFor(doc.uri), undefined);
		assert.deepStrictEqual(source.collection!.get(doc.uri) ?? [], []);
	});

	test('EXIT_2: nothing shown, no log line', async () => {
		const s = start();
		const doc = await openDoc('gone.yaml');
		await until(() => run.calls.length === 1);
		run.calls[0].finish({ code: 2, stdout: '{"ok": false}' });
		await tick(50);
		assert.strictEqual(s.dataFor(doc.uri), undefined);
		assert.deepStrictEqual(logs, []);
	});

	test('NON_JSON and another exit: nothing shown, one log line per cause, once', async () => {
		const s = start();
		const doc = await openDoc('a.yaml');
		await until(() => run.calls.length === 1);
		run.calls[0].finish({ code: 0, stdout: 'not json' });
		await until(() => logs.length === 1);
		source.save.fire(doc);
		await until(() => run.calls.length === 2);
		run.calls[1].finish({ code: 0, stdout: '{"ok": true, "data": {}}' });
		await tick(80);
		assert.strictEqual(logs.length, 1, 'the same cause once');
		assert.match(logs[0], /printed no links JSON/);
		source.save.fire(doc);
		await until(() => run.calls.length === 3);
		run.calls[2].finish({ code: 1, stdout: '', stderr: `Traceback\nboom in ${dir}/x.py` });
		await until(() => logs.length === 2);
		assert.strictEqual(logs[1], 'Design links: rpcn_check.py links exited 1: boom in <dir>/x.py', 'masked');
		assert.strictEqual(s.dataFor(doc.uri), undefined);
	});

	test('a spawn error: nothing shown, one log line', async () => {
		const s = start();
		const doc = await openDoc('b.yaml');
		await until(() => run.calls.length === 1);
		run.calls[0].finish({ code: null, spawnError: 'spawn uv EACCES' });
		await until(() => logs.length === 1);
		assert.strictEqual(logs[0], 'Design links: uv could not start: spawn uv EACCES');
		assert.strictEqual(s.dataFor(doc.uri), undefined);
	});

	test('NO_UV: uv not on PATH: no run, one log line, once', async () => {
		fs.rmSync(path.join(binDir, 'uv'));
		start();
		await openDoc('c.yaml');
		await openDoc('d.yaml');
		await tick(150);
		assert.strictEqual(run.calls.length, 0);
		assert.deepStrictEqual(logs, [NO_UV_LINE]);
	});

	test('a fake uv through the real runRpcnCheck: its JSON is the data; the minimal environment reaches it', async () => {
		const capture = path.join(dir, 'env-seen');
		const doc0 = path.join(dir, 'e.yaml');
		fs.writeFileSync(path.join(dir, 'out.json'), envelope(doc0));
		writeFakeBinary(binDir, 'uv', `env > '${capture}'\n[ "$1 $3" = "run links" ] || exit 9\ncat '${path.join(dir, 'out.json')}'`);
		const s = start({ run: undefined, baseEnv: () => ({ PATH: `${binDir}:/usr/bin:/bin`, HOME: dir }) });
		const doc = await openDoc('e.yaml');
		await until(() => s.dataFor(doc.uri) !== undefined, 'the data');
		const seen = fs.readFileSync(capture, 'utf8');
		assert.match(seen, /^NO_COLOR=1$/m);
		assert.match(seen, new RegExp(`^UV_CACHE_DIR=${path.join(dir, 'uv-cache').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'm'));
		assert.doesNotMatch(seen, /^SECRET=/m);
		// exit 2 from the same fake: nothing.
		writeFakeBinary(binDir, 'uv', 'echo \'{"ok": false}\'; exit 2');
		source.save.fire(doc);
		await until(() => s.dataFor(doc.uri) === undefined, 'nothing after exit 2');
		assert.deepStrictEqual(logs, []);
	});

	test('CANCEL: two changes within the debounce give one run; a third during the run aborts it', async () => {
		start({ debounceMs: 60 });
		const doc = await openDoc('f.yaml');
		source.save.fire(doc);
		await tick(10);
		source.save.fire(doc);
		await until(() => run.calls.length === 1);
		await tick(100);
		assert.strictEqual(run.calls.length, 1, 'one run per burst');
		source.save.fire(doc);
		await until(() => run.calls.length === 2);
		assert.ok(run.calls[0].signal?.aborted, 'the older run is aborted');
		assert.ok(!run.calls[1].signal?.aborted);
	});

	test('the last data stays while a newer run goes', async () => {
		const s = start();
		const doc = await openDoc('g.yaml');
		await until(() => run.calls.length === 1);
		run.calls[0].finish({ code: 0, stdout: envelope(doc.uri.fsPath) });
		await until(() => s.dataFor(doc.uri) !== undefined);
		source.save.fire(doc);
		await until(() => run.calls.length === 2);
		assert.ok(s.dataFor(doc.uri), 'kept while the run goes');
	});

	test('a watcher event on a sibling hand-off file runs its pipeline again; one on another file does not', async () => {
		start();
		const doc = await openDoc('h.yaml');
		await until(() => run.calls.length === 1);
		run.calls[0].finish({ code: 0, stdout: envelope(doc.uri.fsPath) });
		source.watchers[0].create.fire(vscode.Uri.file(path.join(dir, 'h.test-report.md')));
		await until(() => run.calls.length === 2, 'the sibling report');
		run.calls[1].finish({ code: 0, stdout: envelope(doc.uri.fsPath) });
		source.watchers[0].change.fire(vscode.Uri.file(path.join(dir, 'other.design.md')));
		source.watchers[0].change.fire(vscode.Uri.file(path.join(dir, 'h.md')));
		await tick(100);
		assert.strictEqual(run.calls.length, 2);
	});

	test('OFF: no runs, no data; on again, the open pipelines run', async () => {
		settings = { enabled: false, scriptPath: '' };
		const s = start();
		const doc = await openDoc('i.yaml');
		await tick(100);
		assert.strictEqual(run.calls.length, 0);
		assert.strictEqual(s.dataFor(doc.uri), undefined);
		settings = { enabled: true, scriptPath: '' };
		source.setting('redpandaConnect.designLinks.enabled');
		await until(() => run.calls.length === 1);
		run.calls[0].finish({ code: 0, stdout: envelope(doc.uri.fsPath) });
		await until(() => s.dataFor(doc.uri) !== undefined);
		settings = { enabled: false, scriptPath: '' };
		source.setting('redpandaConnect.designLinks.enabled');
		assert.strictEqual(s.dataFor(doc.uri), undefined);
		assert.deepStrictEqual(source.collection!.get(doc.uri) ?? [], []);
	});

	test('NOT_PIPELINE: an undetected YAML, a test cases file and a resources file do not run', async () => {
		detected = (uri) => !uri.fsPath.endsWith('plain.yaml');
		start();
		await openDoc('plain.yaml', 'a: 1\n');
		await openDoc('j_benthos_test.yaml');
		await openDoc('j.resources.yaml');
		await tick(120);
		assert.strictEqual(run.calls.length, 0);
	});

	test('OVERRIDE: designLinks.scriptPath runs that script; a missing one logs once and shows nothing', async () => {
		const other = path.join(dir, 'other_check.py');
		fs.writeFileSync(other, '# other\n');
		settings = { enabled: true, scriptPath: other };
		start();
		const doc = await openDoc('k.yaml');
		await until(() => run.calls.length === 1);
		assert.strictEqual(run.calls[0].script, other);
		run.calls[0].finish({ code: 0, stdout: envelope(doc.uri.fsPath) });
		settings = { enabled: true, scriptPath: path.join(dir, 'nope.py') };
		source.setting('redpandaConnect.designLinks.scriptPath');
		await until(() => logs.length === 1);
		assert.strictEqual(logs[0], 'Design links: redpandaConnect.designLinks.scriptPath is not a file: <dir>/nope.py');
		assert.strictEqual(service!.dataFor(doc.uri), undefined);
		assert.strictEqual(run.calls.length, 1);
	});

	test('no usable skills copy, or none with the script: one log line, nothing runs', async () => {
		start({ skillsDir: () => undefined });
		await openDoc('l.yaml');
		await until(() => logs.length === 1);
		assert.deepStrictEqual(logs, [NO_SKILLS_LINE]);
		service!.dispose();
		logs.length = 0;
		start({ skillsDir: () => path.join(dir, 'empty') });
		await openDoc('m.yaml');
		await until(() => logs.length === 1);
		assert.match(logs[0], /no rpcn_check\.py in the skills copy <dir>\/empty/);
		assert.strictEqual(run.calls.length, 0);
	});

	test('REVERSE: an open hand-off file names its sibling pipeline by the naming rule, and runs nothing; with no sibling, none', async () => {
		fs.writeFileSync(path.join(dir, 'n.yaml'), PIPELINE);
		const s = start();
		const note = await openDoc('n.design.md', '---\n---\n');
		assert.strictEqual(s.handoffPipelineOf(note.uri), path.join(dir, 'n.yaml'));
		const lone = await openDoc('lone.change.md', '---\n---\n');
		assert.strictEqual(s.handoffPipelineOf(lone.uri), undefined);
		fs.writeFileSync(path.join(dir, 'x_benthos_test.yaml'), PIPELINE);
		assert.strictEqual(s.handoffPipelineOf(vscode.Uri.file(path.join(dir, 'x_benthos_test.design.md'))), undefined, 'no test cases file as a pipeline');
		await tick(150);
		assert.strictEqual(run.calls.length, 0, 'no run for the unopened sibling');
	});

	test('8.15: the status tooltip is plain escaped Markdown: no &nbsp;, no theme icons, no HTML', () => {
		const md = statusTooltip(['Design: ready · 1 open deviation', '  Delivery: `max_in_flight: 8` (why, 2026-12-01) — $(x) <b>']);
		assert.strictEqual(md.supportThemeIcons, false);
		assert.ok(!md.supportHtml);
		assert.ok(!md.value.includes('&nbsp;'), md.value);
		assert.strictEqual(md.value, '**Design: ready · 1 open deviation**\n\n- Delivery: \\`max\\_in\\_flight: 8\\` \\(why, 2026\\-12\\-01\\) — \\$\\(x\\) \\<b\\>');
	});
});
