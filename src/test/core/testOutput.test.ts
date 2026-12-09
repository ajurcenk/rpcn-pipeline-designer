import * as assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';
import { testCasesOf } from '../../core/testCases';
import { parseTestOutput, pipelineOutcome, stripAnsi } from '../../core/testOutput';
import { REPO_ROOT } from '../helpers/fakeBinary';

// Epic 9, story 1: `rpk connect test --verbose` output → each case's outcome. The texts are the binaries'
// (probed 2026-12-08 on 4.100.0 and 4.112.0); the corpus records (test/corpus/fixtures/*.test/) are read too.
const P = '/w/flows/orders.yaml';
const CASES = [{ name: 'a', line: 2 }, { name: 'b', line: 9 }, { name: 'c', line: 16 }];
const verbose = (...names: string[]) => names.map((n) => `  - ${n}`);
const text = (...lines: string[]) => lines.join('\n') + '\n';
const kinds = (o: ReturnType<typeof pipelineOutcome>) => (o.kind === 'cases' ? o.outcomes.map((c) => c.kind) : o);

suite('core/testOutput', () => {
	test('PASS: a target that succeeded passed every case it named', () => {
		const out = parseTestOutput(text(...verbose('a', 'b', 'c'), `Test '${P}' succeeded`));
		assert.deepStrictEqual(out.targets.get(P), true);
		assert.deepStrictEqual(out.verbose.get(P), ['a', 'b', 'c']);
		assert.deepStrictEqual(kinds(pipelineOutcome(out, P, CASES, 'x')), ['passed', 'passed', 'passed']);
	});

	test('FAIL: the failing case by its [line N], with its detail lines, ANSI stripped; the others passed', () => {
		const out = parseTestOutput(text(...verbose('a', 'b', 'c'), `Test '${P}' failed`, '', 'Failures:', '', `--- ${P} ---`, '',
			'c [line 16]:', 'batch 0 message 0: json_equals: JSON content mismatch', '{', '    "total": \x1b[0;33m11 => 12\x1b[0m', '}', ''));
		assert.deepStrictEqual(pipelineOutcome(out, P, CASES, 'x'), {
			kind: 'cases',
			outcomes: [{ kind: 'passed' }, { kind: 'passed' }, {
				kind: 'failed', message: 'batch 0 message 0: json_equals: JSON content mismatch\n{\n    "total": 11 => 12\n}',
			}],
		});
	});

	test('repeated names: a failure is its line\'s case only', () => {
		const cases = [{ name: 'same', line: 2 }, { name: 'same', line: 9 }];
		const out = parseTestOutput(text(...verbose('same', 'same'), `Test '${P}' failed`, '', 'Failures:', '', `--- ${P} ---`, '',
			'same [line 9]:', 'boom', '', 'same [line 2]:', 'bang'));
		assert.deepStrictEqual(pipelineOutcome(out, P, cases, 'x'), {
			kind: 'cases', outcomes: [{ kind: 'failed', message: 'bang' }, { kind: 'failed', message: 'boom' }],
		});
		const one = parseTestOutput(text(...verbose('same', 'same'), `Test '${P}' failed`, '', 'Failures:', '', `--- ${P} ---`, '', 'same [line 9]:', 'boom'));
		assert.deepStrictEqual(kinds(pipelineOutcome(one, P, cases, 'x')), ['passed', 'failed']);
	});

	test('a case a verbose run did not name was skipped; through rpk (no names) every non-failing case passed', () => {
		assert.deepStrictEqual(kinds(pipelineOutcome(parseTestOutput(text(...verbose('a'), `Test '${P}' succeeded`)), P, CASES, 'x')),
			['passed', 'skipped', 'skipped']);
		assert.deepStrictEqual(kinds(pipelineOutcome(parseTestOutput(text(`Test '${P}' succeeded`)), P, CASES, 'x')), ['passed', 'passed', 'passed']);
		const failed = parseTestOutput(text(`Test '${P}' failed`, '', 'Failures:', '', `--- ${P} ---`, '', 'b [line 9]:', 'nope'));
		assert.deepStrictEqual(kinds(pipelineOutcome(failed, P, CASES, 'x')), ['passed', 'failed', 'passed']);
	});

	test('the target is matched by its path, else the only one printed (a glob-escaped path is printed unescaped)', () => {
		const other = parseTestOutput(text(`Test '/elsewhere/x.yaml' succeeded`));
		assert.deepStrictEqual(kinds(pipelineOutcome(other, P, CASES, 'x')), ['passed', 'passed', 'passed']);
		const two = parseTestOutput(text(`Test '/a.yaml' succeeded`, `Test '/b.yaml' succeeded`));
		assert.deepStrictEqual(pipelineOutcome(two, P, CASES, 'no result'), { kind: 'errored', message: 'no result' });
	});

	test('RUN_ERROR: Failed to execute test target (after the verbose names), Failed to obtain test targets, No tests were found', () => {
		const init = parseTestOutput(text(...verbose('a'), `Failed to execute test target '${P}': test case 0 failed: processor resource 'missing' was not found`));
		assert.deepStrictEqual(pipelineOutcome(init, P, CASES, 'x'),
			{ kind: 'errored', message: "test case 0 failed: processor resource 'missing' was not found" });
		const obtain = parseTestOutput(text(`Failed to obtain test targets: failed to parse test definition from '/w/flows/orders_benthos_test.yaml': yaml: line 3: did not find expected node content`));
		assert.deepStrictEqual(obtain.obtainErrors.length, 1);
		assert.deepStrictEqual(pipelineOutcome(obtain, P, CASES, 'x'), { kind: 'errored', message: obtain.obtainErrors[0] });
		const none = parseTestOutput(text('No tests were found'));
		assert.strictEqual(none.noTests, true);
		assert.deepStrictEqual(pipelineOutcome(none, P, CASES, 'x'), { kind: 'errored', message: 'No tests were found.' });
		assert.deepStrictEqual(pipelineOutcome(parseTestOutput(''), P, CASES, 'exited 2'), { kind: 'errored', message: 'exited 2' });
		// A failed target with no failure printed is no case result.
		assert.deepStrictEqual(pipelineOutcome(parseTestOutput(text(`Test '${P}' failed`)), P, CASES, 'fallback'), { kind: 'errored', message: 'fallback' });
	});

	test('a failed target whose failures match no listed case errors every case with their text, never passed', () => {
		const out = parseTestOutput(text(...verbose('a', 'b', 'c'), `Test '${P}' failed`, '', 'Failures:', '', `--- ${P} ---`, '', 'gone [line 40]:', 'boom'));
		assert.deepStrictEqual(pipelineOutcome(out, P, CASES, 'x'), { kind: 'errored', message: 'gone [line 40]:\nboom' });
		const rpk = parseTestOutput(text(`Test '${P}' failed`, '', 'Failures:', '', `--- ${P} ---`, '', 'gone [line 40]:', 'boom'));
		assert.deepStrictEqual(pipelineOutcome(rpk, P, CASES, 'x'), { kind: 'errored', message: 'gone [line 40]:\nboom' });
	});

	test('stripAnsi; CRLF output', () => {
		assert.strictEqual(stripAnsi('\x1b[0;33m11 => 12\x1b[0m'), '11 => 12');
		const out = parseTestOutput(`  - a\r\nTest '${P}' succeeded\r\n`);
		assert.deepStrictEqual(out.verbose.get(P), ['a']);
		assert.strictEqual(out.targets.get(P), true);
	});

	// The corpus records of both pinned binaries (test/corpus/fixtures/<name>.test/<ver>.txt).
	const FIXTURES = path.join(REPO_ROOT, 'test', 'corpus', 'fixtures');
	const EXPECTED: Record<string, { readonly casesFrom: string; readonly kinds: readonly string[] }> = {
		unit_tests: { casesFrom: 'unit_tests_benthos_test.yaml', kinds: ['passed', 'failed', 'passed', 'failed'] },
		unit_tests_inline: { casesFrom: 'unit_tests_inline.yaml', kinds: ['passed', 'failed'] },
	};
	for (const ver of ['4.100.0', '4.112.0']) {
		for (const [name, expected] of Object.entries(EXPECTED)) {
			test(`the ${ver} record of ${name}: each case's outcome, the JSON mismatch's old => new without colour`, () => {
				const record = fs.readFileSync(path.join(FIXTURES, `${name}.test`, `${ver}.txt`), 'utf8');
				const target = path.join(FIXTURES, `${name}.yaml`);
				const output = record.split('\n').slice(3).join('\n').split('<CORPUS>/fixtures/').join(FIXTURES + path.sep);
				const result = testCasesOf(fs.readFileSync(path.join(FIXTURES, expected.casesFrom), 'utf8'));
				assert.ok(result.kind === 'cases');
				const outcome = pipelineOutcome(parseTestOutput(output), target, result.cases, 'no result');
				assert.deepStrictEqual(kinds(outcome), expected.kinds);
				if (name === 'unit_tests' && outcome.kind === 'cases') {
					const failed = outcome.outcomes[1];
					assert.ok(failed.kind === 'failed' && failed.message.includes('"total": 11 => 12'), JSON.stringify(failed));
				}
			});
		}
	}
});
