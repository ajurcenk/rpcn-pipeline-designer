import * as assert from 'assert';
import { execFile } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { z } from 'zod';
import {
	basicMask, callRpcnTool, KILL_GRACE_MS, rpcnCheckScript, rpcnSubcommandOf, rpcnSummary, RPCN_TOOL_NAMES, RPCN_TOOLS, runRpcnCheck, usageEnvelope,
	type RpcnToolContext, type RpcnToolResult, type RpcnToolSpec,
} from '../../../adapters/assistant/rpcnTools';
import { makeTempDir, REPO_ROOT } from '../../helpers/fakeBinary';

// Story 8.4 (AD-26, R5): the rpcn tools wrap the skills' own rpcn_check.py. Parity per matrix row: the tool
// handler and the script's CLI, with the same arguments, against the corpus binary (4.112.0), give the same
// JSON (both masked alike). Without the cached binary or uv, the parity tests are skipped locally and fail
// in CI (`CI` set), as the real-binary run suite does.
const IN_CI = !!process.env.CI && process.env.CI !== 'false';
const BINARY = path.join(REPO_ROOT, '.cache', 'redpanda-connect', '4.112.0', 'redpanda-connect');
const SKILLS = path.join(REPO_ROOT, 'assets', 'rpcn-skills');
const SCRIPT = rpcnCheckScript(SKILLS, 'rpcn-design');

function executable(p: string): boolean {
	try {
		fs.accessSync(p, fs.constants.X_OK);
		return true;
	} catch {
		return false;
	}
}

function hasUv(): boolean {
	return (process.env.PATH ?? '').split(path.delimiter).some((d) => d && executable(path.join(d, 'uv')));
}

const spec = (name: string): RpcnToolSpec => {
	const s = RPCN_TOOLS.find((t) => t.name === name);
	assert.ok(s, name);
	return s;
};
const text = (r: RpcnToolResult) => r.content[0].text;
const parsed = (r: RpcnToolResult) => JSON.parse(text(r)) as Record<string, unknown>;

suite('rpcn tools (story 8.4)', function () {
	this.timeout(120_000);
	let ws: string;
	const KEY = 'Zr8kQw2mXv5nLp7tYb3c';
	const home = os.homedir();
	const env = (): Record<string, string> => ({
		PATH: process.env.PATH ?? '', HOME: process.env.HOME ?? '', LANG: 'C.UTF-8', NO_COLOR: '1', RPCN_BINARY: BINARY, ...(process.env.UV_CACHE_DIR ? { UV_CACHE_DIR: process.env.UV_CACHE_DIR } : {}),
	});
	const mask = basicMask(KEY, home);
	const ctx = (over: Partial<RpcnToolContext> = {}): RpcnToolContext => ({ workspace: ws, skillsDir: SKILLS, script: SCRIPT, env: env(), mask, ...over });

	/** The script's CLI as the skills run it, in the workspace: its stdout parsed, masked as the tool masks. */
	const cli = (argv: readonly string[]): Promise<{ readonly json: Record<string, unknown>; readonly code: number }> => new Promise((resolve, reject) => {
		execFile('uv', ['run', SCRIPT, ...argv], { cwd: ws, env: env(), encoding: 'utf8' }, (err, stdout) => {
			try {
				resolve({ json: JSON.parse(mask(stdout)) as Record<string, unknown>, code: err ? Number((err as { code?: unknown }).code) : 0 });
			} catch (e) {
				reject(e instanceof Error ? e : new Error(String(e)));
			}
		});
	});
	/** Calls the tool's handler and the CLI with the same arguments: equal JSON; the tool's isError as expected. */
	const parity = async (tool: string, input: Record<string, unknown>, argv: readonly string[], isError: boolean) => {
		const r = await callRpcnTool(spec(tool), input, ctx());
		const c = await cli(argv);
		assert.deepStrictEqual(parsed(r), c.json, text(r));
		assert.strictEqual(r.isError === true, isError, text(r));
		assert.strictEqual(c.code !== 0 || c.json.ok !== true, isError);
		return r;
	};

	suiteSetup(() => {
		ws = makeTempDir('rpcn-tools-ws-');
		fs.writeFileSync(path.join(ws, 'a.yaml'), [
			'input:', '  stdin: {}', 'pipeline:', '  threads: 1', '  processors:', '    - mapping: \'root.b = this.a * 2\'', 'output:', '  stdout: {}',
			'tests:', '  - name: doubles', '    input_batch:', '      - content: \'{"a":2}\'', '    output_batches:', '      - - json_equals: {"b": 4}', '',
		].join('\n'));
		fs.writeFileSync(path.join(ws, 'bad.yaml'), 'input:\n  stdin: {}\n  nope: 1\noutput:\n  stdout: {}\n');
		fs.writeFileSync(path.join(ws, 'in.jsonl'), '{"a":1}\n{"a":2}\n');
		fs.writeFileSync(path.join(ws, 'm.blobl'), 'root.b = this.a * 2\n');
		fs.writeFileSync(path.join(ws, 'a.samples.json'), JSON.stringify({
			format: 'samples@1', pipeline: 'a.yaml', mappings: { 'm.blobl': [{ name: 'one', input: { a: 1 }, output: { b: 2 } }, { name: 'two', input: { a: 2 }, output: { b: 4 } }] },
		}, null, 2));
		fs.writeFileSync(path.join(ws, 'x.design.md'), '---\nartifact: design\nformat: design@1\npipeline: a.yaml\nstatus: ready\nproduced_by: rpcn-design@0.1.0\nrpcn_version: 4.112.0\ninputs: []\nupdated: 2026-11-30\n---\n\n# a\n');
	});
	suiteTeardown(() => {
		fs.rmSync(ws, { recursive: true, force: true });
	});

	test('the eight tools: names, the server\'s full names, the subcommands', () => {
		assert.deepStrictEqual(RPCN_TOOLS.map((t) => t.name), ['rpcn_binary', 'rpcn_list', 'rpcn_fields', 'rpcn_lint', 'rpcn_blobl', 'rpcn_run', 'rpcn_test', 'rpcn_hash']);
		assert.deepStrictEqual(RPCN_TOOL_NAMES, RPCN_TOOLS.map((t) => `mcp__rpcn__${t.name}`));
		assert.strictEqual(rpcnSubcommandOf('mcp__rpcn__rpcn_lint'), 'lint');
		assert.strictEqual(rpcnSubcommandOf('rpcn_lint'), undefined);
		assert.strictEqual(rpcnSubcommandOf('mcp__other__rpcn_lint'), undefined);
	});

	test('the argument builders: run always --bounded with --input; options after the positionals', () => {
		assert.deepStrictEqual(spec('rpcn_run').argv({ config: 'a.yaml', input: 'in.jsonl', resources: ['r.yaml'], envFile: '.env', timeout: 5 }),
			[{ path: 'a.yaml' }, '--bounded', '--input', { path: 'in.jsonl' }, '--resources', { path: 'r.yaml' }, '--env-file', { path: '.env' }, '--timeout', '5']);
		assert.deepStrictEqual(spec('rpcn_lint').argv({ files: ['a.yaml', 'b.yaml'] }), [{ path: 'a.yaml' }, { path: 'b.yaml' }]);
		assert.deepStrictEqual(spec('rpcn_list').argv({ category: 'outputs', status: 'stable' }), ['outputs', '--status', 'stable']);
		assert.deepStrictEqual(spec('rpcn_hash').argv({ check: 'x.design.md' }), ['--check', { path: 'x.design.md' }]);
		assert.deepStrictEqual(spec('rpcn_blobl').argv({ mapping: 'm.blobl', samples: 's.json' }), [{ path: 'm.blobl' }, '--samples', { path: 's.json' }]);
		// The script's own timeout plus the grace: run's own --timeout (and the binary probe) counts.
		assert.strictEqual(spec('rpcn_run').scriptTimeoutMs({ config: 'a', input: 'b', timeout: 30 }), 40_000);
		assert.strictEqual(KILL_GRACE_MS, 15_000);
	});

	test('RUN_NO_INPUT and the shapes: rpcn_run without input is refused by its input schema; names are never options', () => {
		const shape = (name: string) => z.object(spec(name).shape);
		assert.ok(!shape('rpcn_run').safeParse({ config: 'a.yaml' }).success);
		assert.ok(shape('rpcn_run').safeParse({ config: 'a.yaml', input: 'in.jsonl' }).success);
		assert.ok(!shape('rpcn_run').safeParse({ config: 'a.yaml', input: 'in.jsonl', timeout: 0 }).success);
		assert.ok(!shape('rpcn_lint').safeParse({ files: [] }).success);
		assert.ok(!shape('rpcn_fields').safeParse({ category: 'inputs', component: '--help' }).success);
		assert.ok(!shape('rpcn_list').safeParse({ category: 'outputs', status: 'deprecated' }).success);
		assert.ok(shape('rpcn_binary').safeParse({}).success);
	});

	test('OUTSIDE: a path outside the workspace and the skills copy: a usage envelope, isError, nothing spawned', async () => {
		let spawned = 0;
		const run: RpcnToolContext['run'] = async () => {
			spawned++;
			return { code: 0, stdout: JSON.stringify(usageEnvelope('lint', 'x')).replace('"ok":false', '"ok":true'), stderr: '', timedOut: false };
		};
		for (const [tool, input, bad] of [
			['rpcn_lint', { files: ['/etc/passwd'] }, '/etc/passwd'],
			['rpcn_lint', { files: ['a.yaml'], resources: ['../r.yaml'] }, '../r.yaml'],
			['rpcn_run', { config: 'a.yaml', input: '/etc/hosts' }, '/etc/hosts'],
			['rpcn_hash', { check: path.join(home, 'x.design.md') }, path.join(home, 'x.design.md')],
		] as const) {
			const r = await callRpcnTool(spec(tool), input, ctx({ run }));
			assert.strictEqual(r.isError, true);
			assert.deepStrictEqual(parsed(r), JSON.parse(mask(JSON.stringify(usageEnvelope(spec(tool).subcommand, `${bad} is outside the workspace`, bad)))));
		}
		const option = await callRpcnTool(spec('rpcn_lint'), { files: ['--env-file=/etc/passwd'] }, ctx({ run }));
		assert.strictEqual(option.isError, true);
		assert.match(text(option), /is not a file path/);
		assert.strictEqual(spawned, 0, 'nothing spawned');
		// A file of the skills copy is allowed (relative to the workspace or absolute).
		const r = await callRpcnTool(spec('rpcn_lint'), { files: [path.join(SKILLS, 'x.yaml')] }, ctx({ run }));
		assert.notStrictEqual(r.isError, true, text(r));
		assert.strictEqual(spawned, 1);
	});

	test('ONE_OF: rpcn_blobl with input and samples, rpcn_hash with both or neither of files and check: a usage envelope, isError, nothing spawned', async () => {
		let spawned = 0;
		const run: RpcnToolContext['run'] = async () => {
			spawned++;
			return { code: 0, stdout: '', stderr: '', timedOut: false };
		};
		for (const [tool, input, message] of [
			['rpcn_blobl', { mapping: 'm.blobl', input: 'in.jsonl', samples: 'a.samples.json' }, 'give input or samples, not both'],
			['rpcn_hash', { files: ['a.yaml'], check: 'x.design.md' }, 'give files or check, not both'],
			['rpcn_hash', {}, 'give files to hash, or check'],
			['rpcn_hash', { files: [] }, 'give files to hash, or check'],
		] as const) {
			const r = await callRpcnTool(spec(tool), input, ctx({ run }));
			assert.strictEqual(r.isError, true);
			assert.deepStrictEqual(parsed(r), usageEnvelope(spec(tool).subcommand, message));
		}
		assert.strictEqual(spawned, 0, 'nothing spawned');
	});

	test('the usage envelope is the script\'s shape', () => {
		assert.deepStrictEqual(usageEnvelope('lint', '/etc/passwd is outside the workspace', '/etc/passwd'),
			{ schema: 1, ok: false, command: 'lint', binary: null, errors: [{ file: '/etc/passwd', line: 0, column: 0, message: '/etc/passwd is outside the workspace' }], data: {} });
	});

	test('LEAK: the key and the home folder in the output are masked in the tool result and its step summary', async () => {
		const envelope = { schema: 1, ok: false, command: 'fields', binary: { path: path.join(home, 'bin', 'rpk'), version: '4.112.0' }, errors: [{ file: null, line: null, column: null, message: `key ${KEY} at ${home}/x` }], data: {} };
		const run: RpcnToolContext['run'] = async () => ({ code: 1, stdout: JSON.stringify(envelope, null, 2), stderr: '', timedOut: false });
		const r = await callRpcnTool(spec('rpcn_fields'), { category: 'inputs', component: 'x' }, ctx({ run }));
		assert.ok(!text(r).includes(KEY) && !text(r).includes(home + path.sep), text(r));
		assert.ok(text(r).includes('~/bin/rpk'));
		assert.strictEqual(r.isError, true);
		assert.ok(!(rpcnSummary('fields', text(r)) ?? '').includes(KEY));
		// A script that printed no JSON: its stderr in the usage envelope, masked too.
		const crash: RpcnToolContext['run'] = async () => ({ code: 1, stdout: '', stderr: `Traceback: ${home}/x ${KEY}`, timedOut: false });
		const c = await callRpcnTool(spec('rpcn_binary'), {}, ctx({ run: crash }));
		assert.strictEqual(c.isError, true);
		assert.ok(!text(c).includes(KEY) && !text(c).includes(home + path.sep), text(c));
		assert.match((parsed(c).errors as { message: string }[])[0].message, /^rpcn_check\.py binary printed no JSON \(exit 1\): Traceback: ~\/x/);
	});

	test('NO_UV: uv missing from the PATH: a usage envelope with the error, isError', async () => {
		const empty = makeTempDir('rpcn-no-uv-');
		try {
			const r = await callRpcnTool(spec('rpcn_binary'), {}, ctx({ env: { ...env(), PATH: empty } }));
			assert.strictEqual(r.isError, true, text(r));
			const e = parsed(r);
			assert.deepStrictEqual([e.schema, e.ok, e.command, e.binary, e.data], [1, false, 'binary', null, {}]);
			assert.match((e.errors as { message: string }[])[0].message, /^uv could not be started: .*ENOENT/);
		} finally {
			fs.rmSync(empty, { recursive: true, force: true });
		}
	});

	test('HUNG: a script that hangs past the time limit is killed (uv passes the stop on to the script), with a "timed out" envelope', async function () {
		if (!hasUv()) {
			if (IN_CI) {
				assert.fail('uv is not on the PATH');
			}
			this.skip();
		}
		const dir = makeTempDir('rpcn-hung-');
		try {
			const pidFile = path.join(dir, 'pid');
			const hung = path.join(dir, 'rpcn_check.py');
			fs.writeFileSync(hung, `import os, sys, time\nif sys.argv[1:] == ["warm"]:\n    sys.exit(0)\nopen(${JSON.stringify(pidFile)}, "w").write(str(os.getpid()))\ntime.sleep(120)\n`);
			// uv warmed first (its Python found), so the script starts well before the time limit fires.
			const warm = await runRpcnCheck(hung, ['warm'], env(), ws, 60_000);
			assert.strictEqual(warm.code, 0, JSON.stringify(warm));
			const t0 = Date.now();
			const r = await callRpcnTool(spec('rpcn_binary'), {}, ctx({ script: hung, timeoutMs: 8_000 }));
			assert.ok(Date.now() - t0 < 15_000, 'it did not wait for the script');
			assert.strictEqual(r.isError, true);
			assert.match((parsed(r).errors as { message: string }[])[0].message, /timed out/);
			// The script under uv went with it (uv passed the SIGTERM on).
			assert.ok(fs.existsSync(pidFile), 'the script started before the time limit');
			const pid = Number(fs.readFileSync(pidFile, 'utf8'));
			let alive = true;
			for (let i = 0; i < 30 && alive; i++) {
				try {
					process.kill(pid, 0);
					await new Promise((res) => setTimeout(res, 100));
				} catch {
					alive = false;
				}
			}
			assert.ok(!alive, 'the script was killed');
		} finally {
			fs.rmSync(dir, { recursive: true, force: true });
		}
	});

	test('runRpcnCheck: an abort stops the call at once', async () => {
		const abort = new AbortController();
		abort.abort();
		const r = await runRpcnCheck(SCRIPT, ['binary'], env(), os.tmpdir(), 10_000, abort.signal);
		assert.strictEqual(r.aborted, true);
	});

	test('the step summaries from the envelope', () => {
		const env1 = (command: string, ok: boolean, data: Record<string, unknown>, errors: unknown[] = [], binary: unknown = null) => JSON.stringify({ schema: 1, ok, command, binary, errors, data });
		assert.strictEqual(rpcnSummary('lint', env1('lint', true, { files: ['a'], error_count: 0 })), '0 errors');
		assert.strictEqual(rpcnSummary('lint', env1('lint', false, { files: ['a'], error_count: 3 }, [{}, {}, {}])), '3 errors');
		assert.strictEqual(rpcnSummary('lint', env1('lint', false, { files: ['a'], error_count: 0 }, [{ message: 'file not found: a' }])), 'file not found: a');
		assert.strictEqual(rpcnSummary('hash', env1('hash', true, { ready: true })), 'ready');
		assert.strictEqual(rpcnSummary('hash', env1('hash', false, { ready: false }, [{ message: 'x' }])), 'not ready');
		assert.strictEqual(rpcnSummary('hash', env1('hash', true, { hashes: [{}, {}] })), '2 hashes');
		assert.strictEqual(rpcnSummary('list', env1('list', true, { components: ['a', 'b', 'c', 'd'] })), '4 components');
		assert.strictEqual(rpcnSummary('fields', env1('fields', true, { fields: new Array(12).fill({}) })), '12 fields');
		assert.strictEqual(rpcnSummary('blobl', env1('blobl', true, { samples: [{}, {}], passed: 2, failed: 0 })), '2/2 samples');
		assert.strictEqual(rpcnSummary('test', env1('test', true, { passed: 1, failed: 0 })), 'tests passed');
		assert.strictEqual(rpcnSummary('test', env1('test', false, { passed: 0, failed: 2 }, [{}, {}])), '2 failed');
		assert.strictEqual(rpcnSummary('run', env1('run', true, { outputs: ['a', 'b'], exit: 0 })), '2 outputs');
		assert.strictEqual(rpcnSummary('binary', env1('binary', true, {}, [], { path: '/x', version: '4.112.0' })), '4.112.0');
		// Not an envelope (the SDK's own refusal): no summary of its own.
		assert.strictEqual(rpcnSummary('binary', 'not json\nmore'), undefined);
	});

	suite('parity with the script, on the corpus binary (4.112.0)', () => {
		suiteSetup(function () {
			if (!executable(BINARY) || !hasUv()) {
				if (IN_CI) {
					assert.fail(`the parity tests need ${BINARY} and uv`);
				}
				this.skip();
			}
		});

		test('BINARY: equal to the script\'s, with the extension\'s binary in binary.path', async () => {
			const r = await parity('rpcn_binary', {}, ['binary'], false);
			assert.strictEqual((parsed(r).binary as { path: string }).path, mask(BINARY));
			assert.strictEqual(rpcnSummary('binary', text(r)), '4.112.0');
		});

		test('LINT_OK: a clean file: equal, not isError, "0 errors"', async () => {
			const r = await parity('rpcn_lint', { files: ['a.yaml'] }, ['lint', 'a.yaml'], false);
			assert.strictEqual(rpcnSummary('lint', text(r)), '0 errors');
		});

		test('LINT_ERR: a file with an error: equal, isError, "1 error"', async () => {
			const r = await parity('rpcn_lint', { files: ['bad.yaml'] }, ['lint', 'bad.yaml'], true);
			assert.strictEqual(rpcnSummary('lint', text(r)), '1 error');
		});

		test('FIELDS_UNKNOWN: an unknown component: equal (exit 1, close matches), isError', async () => {
			await parity('rpcn_fields', { category: 'inputs', component: 'nope' }, ['fields', 'inputs', 'nope'], true);
		});

		test('FIELDS: a known component', async () => {
			const r = await parity('rpcn_fields', { category: 'inputs', component: 'generate' }, ['fields', 'inputs', 'generate'], false);
			assert.match(rpcnSummary('fields', text(r)) ?? '', /^\d+ fields$/);
		});

		test('LIST: equal', async () => {
			const r = await parity('rpcn_list', { category: 'outputs' }, ['list', 'outputs'], false);
			assert.match(rpcnSummary('list', text(r)) ?? '', /^\d+ components$/);
			await parity('rpcn_list', { category: 'outputs', status: 'beta' }, ['list', 'outputs', '--status', 'beta'], false);
		});

		test('BLOBL_SAMPLES: equal, "2/2 samples"; BLOBL with input: equal', async () => {
			const r = await parity('rpcn_blobl', { mapping: 'm.blobl', samples: 'a.samples.json' }, ['blobl', 'm.blobl', '--samples', 'a.samples.json'], false);
			assert.strictEqual(rpcnSummary('blobl', text(r)), '2/2 samples');
			await parity('rpcn_blobl', { mapping: 'm.blobl', input: 'in.jsonl' }, ['blobl', 'm.blobl', '--input', 'in.jsonl'], false);
		});

		test('RUN_BOUNDED: equal to run --bounded --input', async () => {
			const r = await parity('rpcn_run', { config: 'a.yaml', input: 'in.jsonl' }, ['run', 'a.yaml', '--bounded', '--input', 'in.jsonl'], false);
			assert.strictEqual(rpcnSummary('run', text(r)), '2 outputs');
		});

		test('TEST: equal, "tests passed"', async () => {
			const r = await parity('rpcn_test', { target: 'a.yaml' }, ['test', 'a.yaml'], false);
			assert.strictEqual(rpcnSummary('test', text(r)), 'tests passed');
		});

		test('HASH_CHECK: equal; HASH of files: equal', async () => {
			// The fixture's note is a well-formed ready design@1 header with no inputs: ready, ok, no error.
			const r = await parity('rpcn_hash', { check: 'x.design.md' }, ['hash', '--check', 'x.design.md'], false);
			assert.strictEqual(parsed(r).ok, true);
			assert.strictEqual((parsed(r).data as { ready?: unknown }).ready, true);
			assert.notStrictEqual(r.isError, true);
			assert.strictEqual(rpcnSummary('hash', text(r)), 'ready');
			await parity('rpcn_hash', { files: ['a.yaml', 'm.blobl'] }, ['hash', 'a.yaml', 'm.blobl'], false);
		});
	});
});
