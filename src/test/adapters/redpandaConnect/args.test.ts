import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as vscode from 'vscode';
import {
	ArgsEnvironment, ArgsResult, buildLintCommand, buildRunCommand, buildTestCommand, commandSettings, defaultArgsEnvironment, definingFolder, describeArgsFailure,
	ownResourceEntry, ownResourceFileOf, pipelineArgsEnvironment, resolveResourceFiles,
} from '../../../adapters/redpandaConnect/args';
import { buildBloblCommandLine } from '../../../adapters/redpandaConnect/commandLine';
import { BinaryState } from '../../../adapters/redpandaConnect/binary';
import { EnvSettingFiles } from '../../../adapters/redpandaConnect/envSetting';
import { FORBIDDEN_ARGS } from '../../../core/args';

// Rows of the plan's I/O & edge-case matrix. Pure: no binaries are spawned and no files need to exist.
const HOME = path.resolve('/home/tester');
const WS = path.resolve('/work/space');
const BIN = path.resolve('/opt/rc/redpanda-connect');
const RPK = path.resolve('/usr/bin/rpk');
const A = path.join(WS, 'a.yaml');
const B = path.join(WS, 'b.yaml');

const standalone: BinaryState = { kind: 'ok', path: BIN, version: '4.112.0', invocation: [BIN] };
const rpk: BinaryState = { kind: 'ok', path: RPK, version: '4.112.0', invocation: [RPK, 'connect'] };

/** The live parse's command line (built in `commandLine.ts`) from `env`'s settings. */
const buildBloblCommand = (state: BinaryState, file: string, env: ArgsEnvironment) => buildBloblCommandLine(state, file, commandSettings(() => env));

function environment(overrides: Partial<ArgsEnvironment> = {}): ArgsEnvironment {
	return {
		resourceFilesSetting: [],
		envFileSetting: '',
		homeDir: HOME,
		workspaceFolder: WS,
		processEnv: { PATH: '/usr/bin', FOO: 'bar' },
		...overrides,
	};
}

function ok(result: ArgsResult) {
	assert.strictEqual(result.kind, 'ok', JSON.stringify(result));
	if (result.kind !== 'ok') {
		throw new Error('unreachable');
	}
	return result;
}

suite('adapters/redpandaConnect args', () => {
	test('LINT_PLAIN', () => {
		const result = ok(buildLintCommand(standalone, { targets: [A] }, environment()));
		assert.strictEqual(result.command, BIN);
		assert.deepStrictEqual(result.args, ['lint', '--deprecated', '--skip-env-var-check', A]);
		assert.deepStrictEqual(result.env, { PATH: '/usr/bin', FOO: 'bar', NO_COLOR: '1' });
	});

	test('NO_COLOR overrides an inherited value', () => {
		const result = ok(buildLintCommand(standalone, { targets: [A] }, environment({ processEnv: { NO_COLOR: '0' } })));
		assert.deepStrictEqual(result.env, { NO_COLOR: '1' });
	});

	test('LINT_RPK', () => {
		const result = ok(buildLintCommand(rpk, { targets: [A] }, environment()));
		assert.strictEqual(result.command, RPK);
		assert.deepStrictEqual(result.args, ['connect', 'lint', '--deprecated', '--skip-env-var-check', A]);
	});

	test('LINT_MULTI: targets in order after all flags', () => {
		const result = ok(buildLintCommand(standalone, { targets: [B, A] },
			environment({ resourceFilesSetting: ['r.yaml'], envFileSetting: '.env' })));
		assert.deepStrictEqual(result.args, ['lint', '--deprecated', '--skip-env-var-check',
			'--resources', path.join(WS, 'r.yaml'), '--env-file', path.join(WS, '.env'), B, A]);
	});

	test('epic 9: the test command line: the setting\'s resources, then the pipeline\'s own, the env file, NO_COLOR; no --verbose through rpk', () => {
		const own = path.join(WS, 'a.resources.yaml');
		const env = environment({ resourceFilesSetting: ['r.yaml'], envFileSetting: '.env', ownResourceFile: own });
		const result = ok(buildTestCommand(standalone, { targets: [A] }, env));
		assert.strictEqual(result.command, BIN);
		assert.deepStrictEqual(result.args, ['test', '--verbose', '--resources', path.join(WS, 'r.yaml'), '--resources', own,
			'--env-file', path.join(WS, '.env'), A]);
		assert.strictEqual(result.env.NO_COLOR, '1');
		assert.deepStrictEqual(ok(buildTestCommand(rpk, { targets: [A] }, environment())).args, ['connect', 'test', A]);
		assert.deepStrictEqual(buildTestCommand({ kind: 'missing' } as BinaryState, { targets: [A] }, environment()), { kind: 'binaryUnavailable', state: 'missing' });
	});

	test('RUN_PLAIN', () => {
		const result = ok(buildRunCommand(standalone, { targets: [A] }, environment()));
		assert.strictEqual(result.command, BIN);
		assert.deepStrictEqual(result.args, ['run', '--set', 'http.enabled=false', A]);
		assert.strictEqual(result.env.NO_COLOR, '1');
	});

	test('ticket 7.2 RUN_PORT: httpPort turns the HTTP server on at 127.0.0.1:<port>', () => {
		const result = ok(buildRunCommand(rpk, { targets: [A], httpPort: 41873 }, environment()));
		assert.deepStrictEqual([result.command, ...result.args],
			[RPK, 'connect', 'run', '--set', 'http.enabled=true', '--set', 'http.address=127.0.0.1:41873', A]);
	});

	test('RUN_PLAIN under rpk', () => {
		const result = ok(buildRunCommand(rpk, { targets: [A] }, environment()));
		assert.deepStrictEqual([result.command, ...result.args], [RPK, 'connect', 'run', '--set', 'http.enabled=false', A]);
	});

	test('RESOURCES: setting entries in order, deduped, identical for lint and run', () => {
		const env = environment({ resourceFilesSetting: ['r1.yaml', 'r2.yaml', `${WS}/r1.yaml`] });
		const request = { targets: [A] };
		const expected = ['--resources', path.join(WS, 'r1.yaml'), '--resources', path.join(WS, 'r2.yaml')];
		const lint = ok(buildLintCommand(standalone, request, env));
		const run = ok(buildRunCommand(standalone, request, env));
		assert.deepStrictEqual(lint.args, ['lint', '--deprecated', '--skip-env-var-check', ...expected, A]);
		assert.deepStrictEqual(run.args, ['run', '--set', 'http.enabled=false', ...expected, A]);
	});

	test('RESOURCES: an absolute setting entry is kept; blank and non-string entries are ignored', () => {
		const abs = path.resolve('/etc/rc/r.yaml');
		const result = ok(buildLintCommand(standalone, { targets: [A] },
			environment({ resourceFilesSetting: [abs, '  ', 42, ''] })));
		assert.deepStrictEqual(result.args, ['lint', '--deprecated', '--skip-env-var-check', '--resources', abs, A]);
	});

	test('RESOURCES: a malformed setting value is ignored, not thrown', () => {
		const result = ok(buildLintCommand(standalone, { targets: [A] },
			environment({ resourceFilesSetting: 'r.yaml', envFileSetting: 7 })));
		assert.deepStrictEqual(result.args, ['lint', '--deprecated', '--skip-env-var-check', A]);
	});

	test('TILDE_PATHS', () => {
		const env = environment({ envFileSetting: '~/rc.env', resourceFilesSetting: ['~/r.yaml'], workspaceFolder: undefined });
		const lint = ok(buildLintCommand(standalone, { targets: [A] }, env));
		assert.deepStrictEqual(lint.args, ['lint', '--deprecated', '--skip-env-var-check',
			'--resources', path.join(HOME, 'r.yaml'), '--env-file', path.join(HOME, 'rc.env'), A]);
		const run = ok(buildRunCommand(standalone, { targets: [A] }, env));
		assert.deepStrictEqual(run.args, ['run', '--set', 'http.enabled=false',
			'--resources', path.join(HOME, 'r.yaml'), '--env-file', path.join(HOME, 'rc.env'), A]);
	});

	test('RESOURCES: an unnormalized absolute setting entry dedupes with a relative one', () => {
		const result = ok(buildLintCommand(standalone, { targets: [A] },
			environment({ resourceFilesSetting: ['r1.yaml', `${WS}/./r1.yaml`] })));
		assert.deepStrictEqual(result.args, ['lint', '--deprecated', '--skip-env-var-check', '--resources', path.join(WS, 'r1.yaml'), A]);
	});

	test('an ok state with an empty invocation is reported as emptyInvocation', () => {
		const broken: BinaryState = { kind: 'ok', path: BIN, version: '4.112.0', invocation: [] };
		for (const build of [buildLintCommand, buildRunCommand]) {
			const result = build(broken, { targets: [A] }, environment());
			assert.deepStrictEqual(result, { kind: 'emptyInvocation' });
			assert.strictEqual(describeArgsFailure({ kind: 'emptyInvocation' }), 'Internal error: the Redpanda Connect binary state has an empty invocation.');
		}
	});

	test('ENV_FILE: identical --env-file for lint and run', () => {
		const env = environment({ envFileSetting: '.env' });
		const lint = ok(buildLintCommand(standalone, { targets: [A] }, env));
		const run = ok(buildRunCommand(standalone, { targets: [A] }, env));
		assert.deepStrictEqual(lint.args, ['lint', '--deprecated', '--skip-env-var-check', '--env-file', path.join(WS, '.env'), A]);
		assert.deepStrictEqual(run.args, ['run', '--set', 'http.enabled=false', '--env-file', path.join(WS, '.env'), A]);
	});

	test('ENV_FILE: a nested relative path resolves against the workspace', () => {
		const result = ok(buildRunCommand(standalone, { targets: [A] }, environment({ envFileSetting: 'conf/dev.env' })));
		assert.deepStrictEqual(result.args, ['run', '--set', 'http.enabled=false', '--env-file', path.join(WS, 'conf', 'dev.env'), A]);
	});

	test('NO_TARGET: lint with zero files', () => {
		const result = buildLintCommand(standalone, { targets: [] }, environment());
		assert.deepStrictEqual(result, { kind: 'targetCount', expected: 'atLeastOne', actual: 0 });
		assert.strictEqual(describeArgsFailure(result), 'Lint needs at least one file.');
	});

	test('NO_TARGET: run with zero or two files', () => {
		assert.deepStrictEqual(buildRunCommand(standalone, { targets: [] }, environment()),
			{ kind: 'targetCount', expected: 'exactlyOne', actual: 0 });
		const two = buildRunCommand(standalone, { targets: [A, B] }, environment());
		assert.deepStrictEqual(two, { kind: 'targetCount', expected: 'exactlyOne', actual: 2 });
		assert.strictEqual(describeArgsFailure(two), 'Run needs exactly one file, got 2.');
	});

	test('NOT_OK: every non-ok state is reported, not built', () => {
		const states: BinaryState[] = [
			{ kind: 'unresolved' },
			{ kind: 'missing' },
			{ kind: 'invalid', path: BIN, reason: 'belowMinimum', version: '4.63.0' },
		];
		for (const state of states) {
			for (const build of [buildLintCommand, buildRunCommand]) {
				const result = build(state, { targets: [A] }, environment());
				assert.deepStrictEqual(result, { kind: 'binaryUnavailable', state: state.kind });
				assert.strictEqual(describeArgsFailure(result), `Redpanda Connect binary is unavailable (${state.kind}).`);
			}
		}
	});

	test('BAD_SETTING_PATH: relative envFile with no workspace folder', () => {
		for (const value of ['.env', 'conf/dev.env']) {
			for (const build of [buildLintCommand, buildRunCommand]) {
				const result = build(standalone, { targets: [A] }, environment({ envFileSetting: value, workspaceFolder: undefined }));
				assert.deepStrictEqual(result, {
					kind: 'unusableSetting', setting: 'redpandaConnect.envFile', value, reason: 'relativePathWithoutWorkspace',
				});
				assert.strictEqual(describeArgsFailure(result),
					`redpandaConnect.envFile "${value}" is a relative path, but no workspace folder is open.`);
			}
		}
	});

	test('BAD_SETTING_PATH: relative resourceFiles entry with no workspace folder', () => {
		const result = buildLintCommand(standalone, { targets: [A] },
			environment({ resourceFilesSetting: ['~/ok.yaml', 'r.yaml'], workspaceFolder: undefined }));
		assert.deepStrictEqual(result, {
			kind: 'unusableSetting', setting: 'redpandaConnect.resourceFiles', value: 'r.yaml', reason: 'relativePathWithoutWorkspace',
		});
	});

	test('story 2: ~user in resourceFiles and envFile; with no such user, a relative path as before', () => {
		const homeOf = (user: string) => (user === 'alice' ? '/home/alice' : undefined);
		const result = ok(buildLintCommand(standalone, { targets: [A] },
			environment({ homeOf, resourceFilesSetting: ['~alice/r.yaml', '~draft.yaml'], envFileSetting: '~alice/.env' })));
		assert.deepStrictEqual(result.args, ['lint', '--deprecated', '--skip-env-var-check',
			'--resources', path.normalize('/home/alice/r.yaml'), '--resources', path.join(WS, '~draft.yaml'),
			'--env-file', path.join('/home/alice', '.env'), A]);
	});

	test('ticket 4: a folder-scoped value resolves against its folder; a workspace or user value against the first one', () => {
		const folderB = path.resolve('/wsB');
		const result = ok(buildLintCommand(standalone, { targets: [A] }, environment({
			resourceFilesSetting: ['r.yaml'], envFileSetting: '.env', settingFolders: { envFile: folderB },
		})));
		assert.deepStrictEqual(result.args, ['lint', '--deprecated', '--skip-env-var-check',
			'--resources', path.join(WS, 'r.yaml'), '--env-file', path.join(folderB, '.env'), A]);
		// The folder's settings define it: that folder. A workspace or user value, or no folder: the first one (undefined).
		const inspected = (values: Record<string, unknown>): { workspaceFolderValue?: unknown } => values;
		assert.strictEqual(definingFolder(inspected({ workspaceFolderValue: '.env' }), folderB), folderB);
		assert.strictEqual(definingFolder(inspected({ workspaceFolderValue: '.env', workspaceValue: 'x' }), folderB), folderB);
		assert.strictEqual(definingFolder(inspected({ workspaceValue: '.env' }), folderB), undefined);
		assert.strictEqual(definingFolder(inspected({ globalValue: '.env' }), folderB), undefined);
		assert.strictEqual(definingFolder({ workspaceFolderValue: '.env' }, undefined), undefined);
		assert.strictEqual(definingFolder(undefined, folderB), undefined);
	});

	test('relative target paths are reported, not passed', () => {
		assert.deepStrictEqual(buildLintCommand(standalone, { targets: ['a.yaml'] }, environment()),
			{ kind: 'relativePath', role: 'target', path: 'a.yaml' });
		assert.deepStrictEqual(buildRunCommand(standalone, { targets: ['a.yaml'] }, environment()),
			{ kind: 'relativePath', role: 'target', path: 'a.yaml' });
	});

	test('acceptance: lint and run for the same file carry identical --resources and --env-file', () => {
		const env = environment({ resourceFilesSetting: ['r1.yaml', '~/shared.yaml', 'r3.yaml'], envFileSetting: '~/rc.env' });
		const request = { targets: [A] };
		const fileFlags = (args: readonly string[]) => args.filter((_, i) =>
			['--resources', '--env-file'].includes(args[i]) || ['--resources', '--env-file'].includes(args[i - 1]));
		const lint = ok(buildLintCommand(standalone, request, env));
		const run = ok(buildRunCommand(standalone, request, env));
		assert.deepStrictEqual(fileFlags(lint.args), fileFlags(run.args));
		assert.strictEqual(fileFlags(lint.args).length, 8);
	});

	test('acceptance: no built argv contains --verbose, -v, - or --chilled', () => {
		const env = environment({ resourceFilesSetting: ['r1.yaml'], envFileSetting: '.env' });
		for (const state of [standalone, rpk]) {
			for (const build of [buildLintCommand, buildRunCommand]) {
				const result = ok(build(state, { targets: [A] }, env));
				for (const forbidden of FORBIDDEN_ARGS) {
					assert.ok(![result.command, ...result.args].includes(forbidden), forbidden);
				}
			}
		}
	});

	test('BLOBL (4.5): blobl --file <mapping>, NO_COLOR, under standalone and rpk', () => {
		const file = path.join(WS, 'm.blobl');
		const result = ok(buildBloblCommand(standalone, file, environment()));
		assert.deepStrictEqual([result.command, ...result.args], [BIN, 'blobl', '--file', file]);
		assert.deepStrictEqual(result.env, { PATH: '/usr/bin', FOO: 'bar', NO_COLOR: '1' });
		const viaRpk = ok(buildBloblCommand(rpk, file, environment()));
		assert.deepStrictEqual([viaRpk.command, ...viaRpk.args], [RPK, 'connect', 'blobl', '--file', file]);
	});

	test('BLOBL (4.5): the env file as for lint and run; no --resources', () => {
		const file = path.join(WS, 'm.blobl');
		const env = environment({ resourceFilesSetting: ['r.yaml'], envFileSetting: '.env' });
		const result = ok(buildBloblCommand(standalone, file, env));
		assert.deepStrictEqual(result.args, ['blobl', '--env-file', path.join(WS, '.env'), '--file', file]);
		assert.ok(ok(buildRunCommand(standalone, { targets: [A] }, env)).args.join(' ').includes(`--env-file ${path.join(WS, '.env')}`));
	});

	test('BLOBL (4.5): failures as for lint and run; never a forbidden argument', () => {
		assert.deepStrictEqual(buildBloblCommand({ kind: 'missing' }, path.join(WS, 'm.blobl'), environment()), { kind: 'binaryUnavailable', state: 'missing' });
		assert.deepStrictEqual(buildBloblCommand(standalone, 'm.blobl', environment()), { kind: 'relativePath', role: 'target', path: 'm.blobl' });
		assert.deepStrictEqual(buildBloblCommand(standalone, path.join(WS, 'm.blobl'), environment({ envFileSetting: '.env', workspaceFolder: undefined })),
			{ kind: 'unusableSetting', setting: 'redpandaConnect.envFile', value: '.env', reason: 'relativePathWithoutWorkspace' });
		for (const state of [standalone, rpk]) {
			const result = ok(buildBloblCommand(state, path.join(WS, 'm.blobl'), environment({ envFileSetting: '.env' })));
			for (const forbidden of FORBIDDEN_ARGS) {
				assert.ok(![result.command, ...result.args].includes(forbidden), forbidden);
			}
		}
	});
});

// Ticket 29: `redpandaConnect.env` as the last `--env-file`. These write real files in a temp folder.
suite('adapters/redpandaConnect args: the env setting (ticket 29)', () => {
	let storage: string;
	setup(() => {
		storage = fs.mkdtempSync(path.join(os.tmpdir(), 'rpcn-args-env-'));
	});
	teardown(() => {
		fs.chmodSync(storage, 0o700);
		fs.rmSync(storage, { recursive: true, force: true });
	});
	const mapping = path.join(WS, 'm.blobl');
	/** Every command's argv for `env`. */
	const all = (env: ArgsEnvironment) => ({
		lint: ok(buildLintCommand(standalone, { targets: [A] }, env)).args,
		run: ok(buildRunCommand(standalone, { targets: [A] }, env)).args,
		blobl: ok(buildBloblCommand(standalone, mapping, env)).args,
	});
	const lastEnvFile = (args: readonly string[]) => args[args.lastIndexOf('--env-file') + 1];

	test('EVERY_COMMAND: lint, run and blobl get the generated file as the last --env-file, after envFile\'s', () => {
		const files = EnvSettingFiles.in(storage);
		const env = environment({ envFileSetting: '.env', envSetting: { API_TOKEN: 't' }, envSettingFiles: files });
		const got = all(env);
		const generated = lastEnvFile(got.lint);
		assert.strictEqual(path.dirname(generated), files.dir);
		assert.strictEqual(fs.readFileSync(generated, 'utf8'), 'API_TOKEN="t"\n');
		const flags = ['--env-file', path.join(WS, '.env'), '--env-file', generated];
		assert.deepStrictEqual(got.lint, ['lint', '--deprecated', '--skip-env-var-check', ...flags, A]);
		assert.deepStrictEqual(got.run, ['run', '--set', 'http.enabled=false', ...flags, A]);
		assert.deepStrictEqual(got.blobl, ['blobl', ...flags, '--file', mapping]);
		// Without envFile: the generated file alone; the process env is passed as before.
		const alone = ok(buildRunCommand(standalone, { targets: [A] }, environment({ envSetting: { API_TOKEN: 't' }, envSettingFiles: files })));
		assert.deepStrictEqual(alone.args, ['run', '--set', 'http.enabled=false', '--env-file', generated, A]);
		assert.deepStrictEqual(alone.env, { PATH: '/usr/bin', FOO: 'bar', NO_COLOR: '1' });
	});

	test('EMPTY: unset, {} or only invalid entries: argv and env exactly as without the setting; no file', () => {
		const files = EnvSettingFiles.in(storage, () => undefined);
		const base = environment({ envFileSetting: '.env', resourceFilesSetting: ['r.yaml'] });
		for (const envSetting of [undefined, {}, { '1X': 'v' }, 'A=1']) {
			const env = { ...base, envSetting, envSettingFiles: files };
			assert.deepStrictEqual(all(env), all(base), JSON.stringify(envSetting));
			assert.deepStrictEqual(ok(buildRunCommand(standalone, { targets: [A] }, env)).env, ok(buildRunCommand(standalone, { targets: [A] }, base)).env);
		}
		assert.ok(!fs.existsSync(files.dir), 'nothing was written');
	});

	test('CHANGED: a new value gives a new file; the same value the same file', () => {
		const files = EnvSettingFiles.in(storage);
		const runWith = (envSetting: unknown) => lastEnvFile(ok(buildRunCommand(standalone, { targets: [A] }, environment({ envSetting, envSettingFiles: files }))).args);
		const first = runWith({ A: '1' });
		assert.strictEqual(runWith({ A: '1' }), first);
		const second = runWith({ A: '2' });
		assert.notStrictEqual(second, first);
		assert.strictEqual(fs.readFileSync(second, 'utf8'), 'A="2"\n');
		assert.ok(fs.existsSync(first), 'old files stay until activation');
	});

	test('INVALID: only the valid variables are written; one log line naming the others', () => {
		const lines: string[] = [];
		const files = EnvSettingFiles.in(storage, (l) => lines.push(l));
		const env = environment({ envSetting: { '1X': 'v', OK: 5, GOOD: 'g' }, envSettingFiles: files });
		const got = all(env);
		assert.strictEqual(fs.readFileSync(lastEnvFile(got.run), 'utf8'), 'GOOD="g"\n');
		assert.strictEqual(lines.length, 1, JSON.stringify(lines));
		assert.match(lines[0], /"1X", "OK"/);
	});

	test('WRITE_FAILS: the command is not built; the failure names the setting and the reason, never a value', function () {
		if (process.platform === 'win32' || process.getuid?.() === 0) {
			this.skip();
		}
		fs.chmodSync(storage, 0o500);
		const env = environment({ envSetting: { SECRET: 'hunter2' }, envSettingFiles: EnvSettingFiles.in(storage) });
		for (const result of [
			buildLintCommand(standalone, { targets: [A] }, env),
			buildRunCommand(standalone, { targets: [A] }, env),
			buildBloblCommand(standalone, mapping, env),
		]) {
			assert.strictEqual(result.kind, 'envSettingUnwritable', JSON.stringify(result));
			const message = describeArgsFailure(result as Exclude<ArgsResult, { kind: 'ok' }>);
			assert.match(message, /^redpandaConnect\.env: the variables could not be written to .*env-setting.*: .*(EACCES|permission)/i);
			assert.ok(!message.includes('hunter2'), message);
		}
		// No storage folder at all (outside the extension): also a failure, not a silent drop.
		const none = buildRunCommand(standalone, { targets: [A] }, environment({ envSetting: { SECRET: 'hunter2' } }));
		assert.deepStrictEqual(none, { kind: 'envSettingUnwritable', path: undefined, reason: 'the extension has no storage folder.' });
	});

	test('a bad envFile is still the failure reported first, before the env setting is written', () => {
		const files = EnvSettingFiles.in(storage);
		const result = buildRunCommand(standalone, { targets: [A] },
			environment({ envFileSetting: '.env', workspaceFolder: undefined, envSetting: { A: '1' }, envSettingFiles: files }));
		assert.strictEqual(result.kind, 'unusableSetting');
		assert.ok(!fs.existsSync(files.dir));
	});
});

// Story 71: a pipeline's own `<name>.resources.yaml` beside it, after the setting's files, each once.
suite('adapters/redpandaConnect args: the pipeline\'s own resources file (story 71)', () => {
	let dir: string;
	let flows: string;
	let pipeline: string;
	let own: string;
	const LINT = ['lint', '--deprecated', '--skip-env-var-check'];
	const RUN = ['run', '--set', 'http.enabled=false'];
	const resources = (...files: string[]) => files.flatMap((f) => ['--resources', f]);

	setup(() => {
		dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'own-resources-')));
		flows = path.join(dir, 'flows');
		fs.mkdirSync(flows);
		pipeline = path.join(flows, 'p.yaml');
		own = path.join(flows, 'p.resources.yaml');
		fs.writeFileSync(pipeline, 'input:\n  stdin: {}\n');
		fs.writeFileSync(own, 'cache_resources:\n  - label: c\n    memory: {}\n');
	});

	teardown(() => fs.rmSync(dir, { recursive: true, force: true }));

	test('OWN_FILE: lint and run get --resources <abs>/flows/p.resources.yaml', () => {
		const env = environment({ workspaceFolder: dir, ownResourceFile: ownResourceFileOf(pipeline) });
		assert.strictEqual(ownResourceFileOf(pipeline), own);
		assert.deepStrictEqual(ok(buildLintCommand(standalone, { targets: [pipeline] }, env)).args, [...LINT, ...resources(own), pipeline]);
		assert.deepStrictEqual(ok(buildRunCommand(standalone, { targets: [pipeline] }, env)).args, [...RUN, ...resources(own), pipeline]);
	});

	test('YML: a .yml pipeline\'s sibling is .resources.yml (never .resources.yaml)', () => {
		const yml = path.join(flows, 'q.yml');
		fs.writeFileSync(path.join(flows, 'q.resources.yaml'), '');
		assert.strictEqual(ownResourceFileOf(yml), undefined, 'only .resources.yml for a .yml');
		fs.writeFileSync(path.join(flows, 'q.resources.yml'), '');
		assert.strictEqual(ownResourceFileOf(yml), path.join(flows, 'q.resources.yml'));
		assert.strictEqual(ownResourceFileOf(pipeline.replace(/\.yaml$/, '.yml')), undefined, 'p.yml has no p.resources.yml');
	});

	test('WITH_SETTING: the setting\'s file, its glob\'s matches, then the own file', () => {
		fs.mkdirSync(path.join(dir, 'shared'));
		fs.writeFileSync(path.join(dir, 'shared', 'x.yaml'), '');
		const glob = path.join(dir, 'shared', '*.yaml');
		const env = environment({ workspaceFolder: dir, resourceFilesSetting: ['a.yaml', glob], ownResourceFile: own });
		assert.deepStrictEqual(ok(buildRunCommand(standalone, { targets: [pipeline] }, env)).args,
			[...RUN, ...resources(path.join(dir, 'a.yaml'), glob, own), pipeline]);
		// The setting's errors as today: a relative entry without a workspace folder fails, own file or not.
		const bad = buildLintCommand(standalone, { targets: [pipeline] }, environment({ workspaceFolder: undefined, resourceFilesSetting: ['a.yaml'], ownResourceFile: own }));
		assert.deepStrictEqual(bad, { kind: 'unusableSetting', setting: 'redpandaConnect.resourceFiles', value: 'a.yaml', reason: 'relativePathWithoutWorkspace' });
	});

	test('DUPLICATE: a setting entry or a glob that already names it: passed once, in the setting\'s place', () => {
		const literal = environment({ workspaceFolder: dir, resourceFilesSetting: ['flows/p.resources.yaml', 'b.yaml'], ownResourceFile: own });
		assert.deepStrictEqual(ok(buildLintCommand(standalone, { targets: [pipeline] }, literal)).args,
			[...LINT, ...resources(own, path.join(dir, 'b.yaml')), pipeline]);
		const glob = path.join(flows, '*.resources.yaml');
		const globbed = environment({ workspaceFolder: dir, resourceFilesSetting: [glob], ownResourceFile: own });
		assert.deepStrictEqual(ok(buildRunCommand(standalone, { targets: [pipeline] }, globbed)).args, [...RUN, ...resources(glob), pipeline]);
		assert.deepStrictEqual(resolveResourceFiles(globbed), { kind: 'ok', files: [glob] });
	});

	test('NONE: no sibling file: the arguments exactly as today', () => {
		fs.rmSync(own);
		assert.strictEqual(ownResourceFileOf(pipeline), undefined);
		const base = environment({ workspaceFolder: dir, resourceFilesSetting: ['r.yaml'] });
		const env = { ...base, ownResourceFile: ownResourceFileOf(pipeline) };
		assert.deepStrictEqual(ok(buildLintCommand(standalone, { targets: [pipeline] }, env)).args, ok(buildLintCommand(standalone, { targets: [pipeline] }, base)).args);
		assert.deepStrictEqual(ok(buildRunCommand(standalone, { targets: [pipeline] }, env)).args, [...RUN, ...resources(path.join(dir, 'r.yaml')), pipeline]);
		assert.deepStrictEqual(pipelineArgsEnvironment(vscode.Uri.file(pipeline)).ownResourceFile, undefined);
	});

	test('SELF: a *.resources.yaml / .yml file never adds a file for itself; other extensions none', () => {
		fs.writeFileSync(path.join(flows, 'p.resources.resources.yaml'), '');
		assert.strictEqual(ownResourceFileOf(own), undefined);
		assert.strictEqual(ownResourceFileOf(path.join(flows, 'q.resources.yml')), undefined);
		for (const other of ['p.json', 'p.blobl', 'p', '.yaml']) {
			assert.strictEqual(ownResourceFileOf(path.join(flows, other), () => true), undefined, other);
		}
		assert.strictEqual(pipelineArgsEnvironment(vscode.Uri.file(own)).ownResourceFile, undefined);
	});

	test('UNTITLED: an untitled or non-file: document, or a relative path, adds nothing', () => {
		assert.strictEqual(ownResourceFileOf('flows/p.yaml', () => true), undefined);
		for (const uri of [vscode.Uri.parse('untitled:Untitled-1'), vscode.Uri.parse('untitled:p.yaml'), vscode.Uri.from({ scheme: 'vscode-test-web', path: pipeline })]) {
			assert.strictEqual(pipelineArgsEnvironment(uri).ownResourceFile, undefined, uri.toString());
		}
		assert.strictEqual(pipelineArgsEnvironment(undefined).ownResourceFile, undefined);
	});

	test('pipelineArgsEnvironment: a file: pipeline gets its own file; defaultArgsEnvironment (Bloblang test run, license check) never does', () => {
		assert.strictEqual(pipelineArgsEnvironment(vscode.Uri.file(pipeline)).ownResourceFile, own);
		assert.strictEqual(defaultArgsEnvironment(vscode.Uri.file(pipeline)).ownResourceFile, undefined);
	});

	test('the own file is escaped as a glob on POSIX when its path holds a metacharacter', function () {
		if (process.platform === 'win32') {
			this.skip();
		}
		const odd = path.join(dir, '[client]');
		fs.mkdirSync(odd);
		fs.writeFileSync(path.join(odd, 'p.resources.yaml'), '');
		const ownOdd = ownResourceFileOf(path.join(odd, 'p.yaml'));
		assert.strictEqual(ownOdd, path.join(odd, 'p.resources.yaml'));
		assert.deepStrictEqual(resolveResourceFiles(environment({ ownResourceFile: ownOdd })),
			{ kind: 'ok', files: [path.join(dir, '\\[client]', 'p.resources.yaml')] });
	});
	test('DUPLICATE on Windows: a setting entry naming the own file with another drive-letter case: passed once', () => {
		const own = 'c:\\ws\\flows\\p.resources.yaml';
		assert.strictEqual(ownResourceEntry(own, ['C:\\ws\\flows\\p.resources.yaml'], 'win32'), undefined);
		assert.strictEqual(ownResourceEntry(own, ['C:\\ws\\flows\\other.yaml'], 'win32'), own);
		assert.strictEqual(ownResourceEntry('/ws/P.resources.yaml', ['/ws/p.resources.yaml'], 'linux'), '/ws/P.resources.yaml', 'case-sensitive off Windows');
	});

	test('a backslash in the own path is escaped off Windows, as the binary\'s glob reads it', () => {
		assert.strictEqual(ownResourceEntry('/ws/a\\b/p.resources.yaml', [], 'linux'), '/ws/a\\\\b/p.resources.yaml');
		assert.strictEqual(ownResourceEntry('/ws/plain/p.resources.yaml', [], 'linux'), '/ws/plain/p.resources.yaml');
		assert.strictEqual(ownResourceEntry('c:\\ws\\p.resources.yaml', [], 'win32'), 'c:\\ws\\p.resources.yaml', 'the separator on Windows');
	});

	test('a directory named p.resources.yaml is not the own file', () => {
		const other = path.join(flows, 'd.yaml');
		fs.mkdirSync(path.join(flows, 'd.resources.yaml'));
		assert.strictEqual(ownResourceFileOf(other), undefined);
	});
});
