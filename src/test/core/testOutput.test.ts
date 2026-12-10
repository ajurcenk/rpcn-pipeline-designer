import * as assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';
import { testCasesOf } from '../../core/testCases';
import { classifyRunError, failureDiff, parseTestOutput, pipelineOutcome, runErrorText, stripAnsi } from '../../core/testOutput';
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
				diff: { summary: 'batch 0 message 0: json_equals: JSON content mismatch', expected: '{\n    "total": 12\n}', actual: '{\n    "total": 11\n}' },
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
		assert.deepStrictEqual(pipelineOutcome(init, P, CASES, 'x'), {
			kind: 'errored',
			message: "processor resource 'missing' was not found\nAdd the resource, or pass its file (redpandaConnect.resourceFiles, or `orders.resources.yaml`).",
			error: { kind: 'missingResource', source: 'init', reason: "processor resource 'missing' was not found", caseIndex: 0 },
		});
		const obtain = parseTestOutput(text(`Failed to obtain test targets: failed to parse test definition from '/w/flows/orders_benthos_test.yaml': yaml: line 3: did not find expected node content`));
		assert.deepStrictEqual(obtain.obtainErrors.length, 1);
		assert.deepStrictEqual(pipelineOutcome(obtain, P, CASES, 'x'), {
			kind: 'errored',
			message: 'The test file does not parse: yaml: line 3: did not find expected node content',
			error: { kind: 'parse', source: 'obtain', reason: 'yaml: line 3: did not find expected node content', line: 3 },
		});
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

	// Story 9.3: the condition diff, from the coloured detail lines as printed (probed 2026-12-10, 4.100.0 = 4.112.0).
	const failureOf = (...detail: string[]) => {
		const out = parseTestOutput(text(`Test '${P}' failed`, '', 'Failures:', '', `--- ${P} ---`, '', 'a [line 2]:', ...detail, ''));
		return out.failures[0];
	};

	test('JSON_DIFF: json_equals: a changed value (yellow actual => expected), a key only in expected (green); the raw lines kept', () => {
		const f = failureOf('batch 0 message 0: json_equals: JSON content mismatch', '{', '    "a": \x1b[0;33m1 => 2\x1b[0m,', '    "b": {',
			'        "d": [', '            1,', '            \x1b[0;33m2 => 3\x1b[0m', '        ]', '    },', '    \x1b[0;32m"extra": true\x1b[0m,', '    "total": \x1b[0;33m11 => 12\x1b[0m', '}');
		assert.ok(f.raw.includes('\x1b[0;33m'), 'the raw copy keeps the colour codes');
		assert.ok(!f.message.includes('\x1b'), 'the message has none');
		const diff = failureDiff(f.raw)!;
		assert.strictEqual(diff.summary, 'batch 0 message 0: json_equals: JSON content mismatch');
		assert.deepStrictEqual(JSON.parse(diff.expected), { a: 2, b: { d: [1, 3] }, extra: true, total: 12 });
		assert.deepStrictEqual(JSON.parse(diff.actual), { a: 1, b: { d: [1, 2] }, total: 11 });
		assert.deepStrictEqual(kinds(pipelineOutcome(parseTestOutput(text(`Test '${P}' failed`, '', 'Failures:', '', `--- ${P} ---`, '', 'a [line 2]:', ...f.raw.split('\n'))), P, CASES, 'x')), ['failed', 'passed', 'passed']);
	});

	test('JSON_DIFF: json_contains: a key only in actual (red) is on the actual side only; a comma left before a bracket goes', () => {
		const f = failureOf('batch 0 message 0: json_contains: JSON superset mismatch', '{', '    "a": \x1b[0;33m1 => 2\x1b[0m,', '    \x1b[0;31m"b": {\x1b[0m',
			'        \x1b[0;31m"c": 1\x1b[0m', '    \x1b[0;31m}\x1b[0m,', '    \x1b[0;31m"total": 12\x1b[0m,', '    \x1b[0;32m"zzz": 1\x1b[0m', '}');
		const diff = failureDiff(f.raw)!;
		assert.deepStrictEqual(JSON.parse(diff.expected), { a: 2, zzz: 1 });
		assert.deepStrictEqual(JSON.parse(diff.actual), { a: 1, b: { c: 1 }, total: 12 });
	});

	test('JSON_DIFF: a string holding " => " is not split; a changed type', () => {
		const f = failureOf('batch 0 message 0: json_equals: JSON content mismatch', '{', '    "a": \x1b[0;33m"x => y" => {}\x1b[0m,', '    "s": "p => q"', '}');
		const diff = failureDiff(f.raw)!;
		assert.deepStrictEqual(JSON.parse(diff.expected), { a: {}, s: 'p => q' });
		assert.deepStrictEqual(JSON.parse(diff.actual), { a: 'x => y', s: 'p => q' });
	});

	test('TEXT_DIFF: content_equals and metadata_equals give expected: vs received: (a value may run on)', () => {
		assert.deepStrictEqual(failureDiff(failureOf('batch 0 message 0: content_equals: content mismatch', '  expected: nope', '  received: {"a":1}').raw), {
			summary: 'batch 0 message 0: content_equals: content mismatch', expected: 'nope', actual: '{"a":1}',
		});
		assert.deepStrictEqual(failureDiff(failureOf("batch 0 message 0: metadata_equals: metadata key 'foo' mismatch", '  expected: baz', '  received: bar').raw), {
			summary: "batch 0 message 0: metadata_equals: metadata key 'foo' mismatch", expected: 'baz', actual: 'bar',
		});
		assert.deepStrictEqual(failureDiff(failureOf('mismatch of output batch 0 message counts, expected 3, got 2', 'batch 0 message 0: content_equals: content mismatch',
			'  expected: a', 'b', '  received: line1', 'line2', 'batch 0 message 1: json_equals: JSON content mismatch', 'first argument is invalid json').raw), {
			summary: 'mismatch of output batch 0 message counts, expected 3, got 2\nbatch 0 message 0: content_equals: content mismatch\nbatch 0 message 1: json_equals: JSON content mismatch\nfirst argument is invalid json',
			expected: 'a\nb', actual: 'line1\nline2',
		});
	});

	test('TEXT_DIFF: an empty value (stored trimmed, `  expected:`) is an empty side', () => {
		assert.deepStrictEqual(failureDiff(failureOf('batch 0 message 0: content_equals: content mismatch', '  expected: ', '  received: abc').raw), {
			summary: 'batch 0 message 0: content_equals: content mismatch', expected: '', actual: 'abc',
		});
		assert.deepStrictEqual(failureDiff(failureOf('batch 0 message 0: content_equals: content mismatch', '  expected: abc', '  received:').raw), {
			summary: 'batch 0 message 0: content_equals: content mismatch', expected: 'abc', actual: '',
		});
	});

	test('several conditions: each side has each condition\'s line and value', () => {
		const diff = failureDiff(failureOf('wrong batch count, expected 2, got 1', 'batch 0 message 0: json_equals: JSON content mismatch', '{', '    "a": \x1b[0;33m1 => 5\x1b[0m', '}',
			'batch 0 message 1: content_equals: content mismatch', '  expected: zzz', '  received: {"a":2}').raw)!;
		assert.strictEqual(diff.summary, 'wrong batch count, expected 2, got 1\nbatch 0 message 0: json_equals: JSON content mismatch\nbatch 0 message 1: content_equals: content mismatch');
		assert.strictEqual(diff.expected, 'batch 0 message 0: json_equals: JSON content mismatch\n{\n    "a": 5\n}\n\nbatch 0 message 1: content_equals: content mismatch\nzzz');
		assert.strictEqual(diff.actual, 'batch 0 message 0: json_equals: JSON content mismatch\n{\n    "a": 1\n}\n\nbatch 0 message 1: content_equals: content mismatch\n{"a":2}');
	});

	test('TEXT_ONLY: a bloblang condition, a count mismatch, JSON that does not parse: no diff, the text without colour codes', () => {
		assert.strictEqual(failureDiff(failureOf('batch 0 message 0: bloblang: bloblang expression was false').raw), undefined);
		assert.strictEqual(failureDiff(failureOf('wrong batch count, expected 2, got 1').raw), undefined);
		assert.strictEqual(failureDiff(failureOf('batch 0 message 0: json_equals: JSON content mismatch', 'first argument is invalid json').raw), undefined);
		const out = parseTestOutput(text(`Test '${P}' failed`, '', 'Failures:', '', `--- ${P} ---`, '', 'a [line 2]:', '\x1b[0;31mbatch 0 message 0: bloblang: bloblang expression was false\x1b[0m'));
		assert.deepStrictEqual(pipelineOutcome(out, P, CASES, 'x'), {
			kind: 'cases', outcomes: [{ kind: 'failed', message: 'batch 0 message 0: bloblang: bloblang expression was false' }, { kind: 'passed' }, { kind: 'passed' }],
		});
	});

	test('PARSE / STALE_MOCK / MISSING_RESOURCE / other: each run error classified, with what to do', () => {
		assert.deepStrictEqual(classifyRunError("failed to parse test definition from 'a_benthos_test.yaml': yaml: line 3: did not find expected node content", 'obtain'),
			{ kind: 'parse', source: 'obtain', reason: 'yaml: line 3: did not find expected node content', line: 3 });
		assert.deepStrictEqual(classifyRunError('something else entirely', 'obtain'), { kind: 'other', source: 'obtain', reason: 'something else entirely' });
		const mock = "test case 5 failed: failed to initialise processors '/pipeline/processors': mock for label 'gone_label' could not be applied as the label was not found in the test target file, it is not currently possible to mock resources imported separate to the test file";
		const stale = classifyRunError(mock, 'init');
		assert.strictEqual(stale.kind, 'staleMock');
		assert.strictEqual(stale.caseIndex, 5);
		assert.strictEqual(runErrorText(stale, P), `${mock.slice('test case 5 failed: '.length)}\nMock a label the pipeline has, or remove the mock.`);
		for (const reason of ["failed to initialise processors '/pipeline/processors': failed to parse resources config file './nope.yaml': open ./nope.yaml: no such file or directory",
			"failed to initialise processors '/pipeline/processors': failed to initialise processor index '0': failed to init processor <no label>: processor resource 'missing_res' was not found"]) {
			const e = classifyRunError(`test case 0 failed: ${reason}`, 'init');
			assert.deepStrictEqual(e, { kind: 'missingResource', source: 'init', reason, caseIndex: 0 });
			assert.strictEqual(runErrorText(e, '/w/r.yml'), `${reason}\nAdd the resource, or pass its file (redpandaConnect.resourceFiles, or \`r.resources.yml\`).`);
		}
		assert.deepStrictEqual(classifyRunError('test case 1 failed: boom', 'init'), { kind: 'caseStart', source: 'init', reason: 'boom', caseIndex: 1 });
		assert.deepStrictEqual(classifyRunError('yaml: line 4: did not find expected node content', 'init'),
			{ kind: 'other', source: 'init', reason: 'yaml: line 4: did not find expected node content', line: 4 });
	});

	test('STALE_MOCK: the case at the 0-based index errored with the reason; the others skipped as not run; no such case: every case errored', () => {
		const reason = "failed to initialise processors '/pipeline/processors': mock for label 'x' could not be applied as the label was not found in the test target file";
		const out = parseTestOutput(text(...verbose('a', 'b', 'c'), `Failed to execute test target '${P}': test case 1 failed: ${reason}`));
		const o = pipelineOutcome(out, P, CASES, 'x');
		assert.ok(o.kind === 'cases' && o.error?.kind === 'staleMock', JSON.stringify(o));
		assert.deepStrictEqual(o.outcomes, [
			{ kind: 'skipped', message: 'Not run: case b could not start.' },
			{ kind: 'errored', message: `${reason}\nMock a label the pipeline has, or remove the mock.` },
			{ kind: 'skipped', message: 'Not run: case b could not start.' },
		]);
		const beyond = pipelineOutcome(parseTestOutput(text(`Failed to execute test target '${P}': test case 7 failed: ${reason}`)), P, CASES, 'x');
		assert.deepStrictEqual(beyond, { kind: 'errored', message: `${reason}\nMock a label the pipeline has, or remove the mock.`, error: { kind: 'staleMock', source: 'init', reason, caseIndex: 7 } });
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
		unit_test_failures: { casesFrom: 'unit_test_failures.yaml', kinds: ['passed', 'failed', 'failed', 'failed', 'failed', 'failed'] },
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
				if (name === 'unit_test_failures' && outcome.kind === 'cases') {
					// Story 9.3: each condition's diff from the real binary's colours (the fixture's own expectations).
					const diffs = outcome.outcomes.map((o) => (o.kind === 'failed' ? o.diff : undefined));
					assert.deepStrictEqual(JSON.parse(diffs[1]!.expected), { order_id: 1, total: 11, lines: [1, 3], extra: true });
					assert.deepStrictEqual(JSON.parse(diffs[1]!.actual), { order_id: 1, total: 12, lines: [1, 2] });
					assert.deepStrictEqual(JSON.parse(diffs[2]!.expected), { total: 11, missing: 'x' });
					assert.deepStrictEqual(JSON.parse(diffs[2]!.actual), { order_id: 1, total: 12, lines: [1, 2] });
					assert.deepStrictEqual([diffs[3]!.expected, diffs[3]!.actual], ['not this', '{"lines":[1,2],"order_id":1,"total":12}']);
					assert.deepStrictEqual([diffs[4]!.expected, diffs[4]!.actual], ['other', 'orders']);
					assert.strictEqual(diffs[5], undefined, 'a bloblang condition has no diff');
					assert.match(outcome.outcomes[5].kind === 'failed' ? outcome.outcomes[5].message : '', /^batch 0 message 0: bloblang: /);
				}
			});
		}
	}
});
