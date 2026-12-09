import * as assert from 'assert';
import { buildBloblArgs, buildLintArgs, buildRunArgs, buildTestArgs, escapeGlob, FORBIDDEN_ARGS, isRpkInvocation } from '../../core/args';

const BIN = '/opt/rc/redpanda-connect';

suite('core/args', () => {
	test('epic 9: test --verbose, resources and env files, then the one target, glob-escaped on POSIX', () => {
		assert.deepStrictEqual(buildTestArgs({
			invocation: [BIN], targets: ['/w/[a]/p.yaml'], resourceFiles: ['/w/r1.yaml', '/w/r1.yaml', '/w/p.resources.yaml'], envFiles: ['/w/.env', undefined, '/s/env-1.env'],
		}), {
			kind: 'ok',
			argv: [BIN, 'test', '--verbose', '--resources', '/w/r1.yaml', '--resources', '/w/p.resources.yaml',
				'--env-file', '/w/.env', '--env-file', '/s/env-1.env', '/w/\\[a]/p.yaml'],
		});
		assert.deepStrictEqual(buildTestArgs({ invocation: [BIN], targets: ['C:\\w\\[a].yaml'], resourceFiles: [], platform: 'win32' }),
			{ kind: 'ok', argv: [BIN, 'test', '--verbose', 'C:\\w\\[a].yaml'] });
	});

	test('epic 9: through rpk, test has no --verbose (rpk consumes it); exactly one target; no --templates', () => {
		assert.strictEqual(isRpkInvocation(['/usr/bin/rpk', 'connect']), true);
		assert.strictEqual(isRpkInvocation([BIN]), false);
		assert.deepStrictEqual(buildTestArgs({ invocation: ['/usr/bin/rpk', 'connect'], targets: ['/w/p.yaml'], resourceFiles: [] }),
			{ kind: 'ok', argv: ['/usr/bin/rpk', 'connect', 'test', '/w/p.yaml'] });
		assert.deepStrictEqual(buildTestArgs({ invocation: [BIN], targets: [], resourceFiles: [] }), { kind: 'targetCount', expected: 'exactlyOne', actual: 0 });
		assert.deepStrictEqual(buildTestArgs({ invocation: [BIN], targets: ['/a.yaml', '/b.yaml'], resourceFiles: [] }), { kind: 'targetCount', expected: 'exactlyOne', actual: 2 });
		assert.deepStrictEqual(buildTestArgs({ invocation: [], targets: ['/a.yaml'], resourceFiles: [] }), { kind: 'emptyInvocation' });
		const built = buildTestArgs({ invocation: [BIN], targets: ['/a.yaml'], resourceFiles: [] });
		assert.ok(built.kind === 'ok' && !built.argv.includes('--templates'));
	});

	test('lint: invocation, subcommand, flags, resources, env file, targets', () => {
		assert.deepStrictEqual(buildLintArgs({
			invocation: [BIN], targets: ['/w/a.yaml', '/w/b.yaml'], resourceFiles: ['/w/r1.yaml'], envFiles: ['/w/.env'],
		}), {
			kind: 'ok',
			argv: [BIN, 'lint', '--deprecated', '--skip-env-var-check', '--resources', '/w/r1.yaml',
				'--env-file', '/w/.env', '/w/a.yaml', '/w/b.yaml'],
		});
	});

	test('run: --set http.enabled=false before file flags and the single target', () => {
		assert.deepStrictEqual(buildRunArgs({
			invocation: ['/usr/bin/rpk', 'connect'], targets: ['/w/a.yaml'], resourceFiles: ['/w/r1.yaml'], envFiles: ['/w/.env'],
		}), {
			kind: 'ok',
			argv: ['/usr/bin/rpk', 'connect', 'run', '--set', 'http.enabled=false', '--resources', '/w/r1.yaml',
				'--env-file', '/w/.env', '/w/a.yaml'],
		});
	});

	test('ticket 7.2 (AD-25): run with httpPort serves metrics on 127.0.0.1:<port> in place of http.enabled=false', () => {
		assert.deepStrictEqual(buildRunArgs({
			invocation: [BIN], targets: ['/w/a.yaml'], resourceFiles: ['/w/r1.yaml'], httpPort: 41873,
		}), {
			kind: 'ok',
			argv: [BIN, 'run', '--set', 'http.enabled=true', '--set', 'http.address=127.0.0.1:41873', '--resources', '/w/r1.yaml', '/w/a.yaml'],
		});
		// Lint ignores it.
		assert.deepStrictEqual(buildLintArgs({ invocation: [BIN], targets: ['/w/a.yaml'], resourceFiles: [], httpPort: 41873 }),
			{ kind: 'ok', argv: [BIN, 'lint', '--deprecated', '--skip-env-var-check', '/w/a.yaml'] });
	});

	test('ticket 29 EVERY_COMMAND: several env files are passed in order, the generated one last; empty ones are skipped', () => {
		const envFiles = ['/w/.env', '/s/env-setting/env-1.env'];
		const flags = ['--env-file', '/w/.env', '--env-file', '/s/env-setting/env-1.env'];
		assert.deepStrictEqual(buildLintArgs({ invocation: [BIN], targets: ['/w/a.yaml'], resourceFiles: ['/w/r.yaml'], envFiles }),
			{ kind: 'ok', argv: [BIN, 'lint', '--deprecated', '--skip-env-var-check', '--resources', '/w/r.yaml', ...flags, '/w/a.yaml'] });
		assert.deepStrictEqual(buildRunArgs({ invocation: [BIN], targets: ['/w/a.yaml'], resourceFiles: [], envFiles }),
			{ kind: 'ok', argv: [BIN, 'run', '--set', 'http.enabled=false', ...flags, '/w/a.yaml'] });
		assert.deepStrictEqual(buildBloblArgs({ invocation: [BIN], mappingFile: '/t/m.blobl', envFiles }),
			{ kind: 'ok', argv: [BIN, 'blobl', ...flags, '--file', '/t/m.blobl'] });
		assert.deepStrictEqual(buildBloblArgs({ invocation: [BIN], mappingFile: '/t/m.blobl', envFiles: [undefined, '/s/e.env'] }),
			{ kind: 'ok', argv: [BIN, 'blobl', '--env-file', '/s/e.env', '--file', '/t/m.blobl'] });
		assert.deepStrictEqual(buildBloblArgs({ invocation: [BIN], mappingFile: '/t/m.blobl', envFiles: [undefined, undefined] }),
			{ kind: 'ok', argv: [BIN, 'blobl', '--file', '/t/m.blobl'] });
	});

	test('resource files are deduplicated, first occurrence wins', () => {
		const result = buildLintArgs({ invocation: [BIN], targets: ['/w/a.yaml'], resourceFiles: ['/w/r1.yaml', '/w/r2.yaml', '/w/r1.yaml'] });
		assert.deepStrictEqual(result, {
			kind: 'ok',
			argv: [BIN, 'lint', '--deprecated', '--skip-env-var-check', '--resources', '/w/r1.yaml', '--resources', '/w/r2.yaml', '/w/a.yaml'],
		});
	});

	test('target counts', () => {
		assert.deepStrictEqual(buildLintArgs({ invocation: [BIN], targets: [], resourceFiles: [] }),
			{ kind: 'targetCount', expected: 'atLeastOne', actual: 0 });
		assert.deepStrictEqual(buildRunArgs({ invocation: [BIN], targets: [], resourceFiles: [] }),
			{ kind: 'targetCount', expected: 'exactlyOne', actual: 0 });
		assert.deepStrictEqual(buildRunArgs({ invocation: [BIN], targets: ['/a', '/b'], resourceFiles: [] }),
			{ kind: 'targetCount', expected: 'exactlyOne', actual: 2 });
	});

	test('an empty invocation is not built', () => {
		assert.deepStrictEqual(buildLintArgs({ invocation: [], targets: ['/a'], resourceFiles: [] }), { kind: 'emptyInvocation' });
	});

	test('no forbidden argument appears', () => {
		for (const build of [buildLintArgs, buildRunArgs]) {
			const result = build({ invocation: [BIN], targets: ['/w/a.yaml'], resourceFiles: ['/w/r.yaml'], envFiles: ['/w/.env'] });
			assert.strictEqual(result.kind, 'ok');
			if (result.kind === 'ok') {
				for (const forbidden of FORBIDDEN_ARGS) {
					assert.ok(!result.argv.includes(forbidden), forbidden);
				}
			}
		}
	});
});

suite('core/args lint target escaping (2.4 review)', () => {
	test('lint targets are glob-escaped on POSIX; run targets and resources are not', () => {
		const input = { invocation: ['/b'], targets: ['/w/[client]/a*?.yaml'], resourceFiles: ['/w/res/*.yaml'] };
		const lint = buildLintArgs(input);
		assert.ok(lint.kind === 'ok');
		assert.deepStrictEqual(lint.argv.slice(-3), ['--resources', '/w/res/*.yaml', '/w/\\[client]/a\\*\\?.yaml']);
		const run = buildRunArgs(input);
		assert.ok(run.kind === 'ok');
		assert.strictEqual(run.argv[run.argv.length - 1], '/w/[client]/a*?.yaml');
	});

	test('a backslash in a POSIX file name is escaped too; win32 targets are left alone', () => {
		assert.strictEqual(escapeGlob('/w/a\\b.yaml'), '/w/a\\\\b.yaml');
		const win = buildLintArgs({ invocation: ['C:\\b.exe'], targets: ['C:\\w\\[x].yaml'], resourceFiles: [], platform: 'win32' });
		assert.ok(win.kind === 'ok');
		assert.strictEqual(win.argv[win.argv.length - 1], 'C:\\w\\[x].yaml');
	});
});
