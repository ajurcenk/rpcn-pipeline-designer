import * as assert from 'assert';
import * as path from 'path';
import {
	isTestFile, mayHoldTests, pipelineOfTestFile, testCasesOf, testFileOf,
} from '../../core/testCases';

// Epic 9, story 1: the cases of a test file and of a config's own `tests:`, at the lines the binary reports.
const STORY73 = [
	'tests:',
	'  - name: typical order totals its items',
	'    target_processors: /pipeline/processors',
	'    input_batch:',
	`      - content: '{"id":7}'`,
	'    output_batches:',
	'      - - json_equals: {"order_id": 7}',
	'',
	'  - name: order with no items has zero total',
	'    target_processors: /pipeline/processors',
	'    input_batch: []',
	'',
	'  - name: order with several items sums them',
	'    input_batch: []',
	'',
].join('\n');

suite('core/testCases', () => {
	test('LIST: a test file\'s cases, each at its `- name:` line (1-based)', () => {
		assert.deepStrictEqual(testCasesOf(STORY73), {
			kind: 'cases',
			cases: [
				{ name: 'typical order totals its items', line: 2 },
				{ name: 'order with no items has zero total', line: 9 },
				{ name: 'order with several items sums them', line: 13 },
			],
		});
	});

	test('INLINE: a config\'s own top-level tests:, at their lines in the config', () => {
		const config = 'input:\n  generate:\n    mapping: root = 1\n\ntests:\n  - name: a\n    input_batch: []\n  - name: b\n';
		assert.deepStrictEqual(testCasesOf(config), { kind: 'cases', cases: [{ name: 'a', line: 6 }, { name: 'b', line: 8 }] });
	});

	test('names may repeat; a case is at the line its mapping starts on (its dash\'s, or the next line\'s for a bare dash)', () => {
		const text = 'tests:\n  - input_batch: []\n    name: same\n  -\n    name: same\n  - name: 42\n  - {}\n';
		assert.deepStrictEqual(testCasesOf(text), {
			kind: 'cases',
			cases: [{ name: 'same', line: 2 }, { name: 'same', line: 5 }, { name: '42', line: 6 }, { name: '', line: 7 }],
		});
	});

	test('unparsable → no cases, with the parser\'s message; no tests: → none', () => {
		const broken = testCasesOf('tests:\n  - name: x\n    input_batch: [\n');
		assert.strictEqual(broken.kind, 'unparsable');
		assert.ok(broken.kind === 'unparsable' && broken.message.length > 0);
		assert.deepStrictEqual(testCasesOf('input:\n  stdin: {}\n'), { kind: 'none' });
		assert.deepStrictEqual(testCasesOf('tests: 3\n'), { kind: 'none' });
		assert.deepStrictEqual(testCasesOf('- a\n'), { kind: 'none' });
		assert.deepStrictEqual(testCasesOf(''), { kind: 'none' });
		assert.deepStrictEqual(testCasesOf('tests: []\n'), { kind: 'cases', cases: [] });
	});

	test('the text check: only a top-level tests: key', () => {
		assert.strictEqual(mayHoldTests('a: 1\ntests:\n  - name: x\n'), true);
		assert.strictEqual(mayHoldTests('tests :\n'), true);
		assert.strictEqual(mayHoldTests('a:\n  tests:\n'), false);
		assert.strictEqual(mayHoldTests('# tests:\n'), false);
	});

	test('a test file and its pipeline: the same extension only (the binary pairs no .yaml with a .yml)', () => {
		const dir = path.join(path.sep, 'w', 'flows');
		assert.strictEqual(isTestFile(path.join(dir, 'orders_benthos_test.yaml')), true);
		assert.strictEqual(isTestFile(path.join(dir, 'orders_benthos_test.yml')), true);
		assert.strictEqual(isTestFile(path.join(dir, '_benthos_test.yaml')), false);
		assert.strictEqual(isTestFile(path.join(dir, 'orders.yaml')), false);
		assert.strictEqual(pipelineOfTestFile(path.join(dir, 'orders_benthos_test.yaml')), path.join(dir, 'orders.yaml'));
		assert.strictEqual(pipelineOfTestFile(path.join(dir, 'orders_benthos_test.yml')), path.join(dir, 'orders.yml'));
		assert.strictEqual(pipelineOfTestFile(path.join(dir, 'orders.yaml')), undefined);
		assert.strictEqual(testFileOf(path.join(dir, 'orders.yaml')), path.join(dir, 'orders_benthos_test.yaml'));
		assert.strictEqual(testFileOf(path.join(dir, 'orders.yml')), path.join(dir, 'orders_benthos_test.yml'));
		// The mismatched pairs: a .yaml pipeline never reads a .yml test file, nor the other way round.
		assert.notStrictEqual(testFileOf(path.join(dir, 'a.yaml')), path.join(dir, 'a_benthos_test.yml'));
		assert.notStrictEqual(pipelineOfTestFile(path.join(dir, 'b_benthos_test.yaml')), path.join(dir, 'b.yml'));
		assert.strictEqual(testFileOf(path.join(dir, 'orders_benthos_test.yaml')), undefined);
		assert.strictEqual(testFileOf(path.join(dir, 'orders.json')), undefined);
	});
});
