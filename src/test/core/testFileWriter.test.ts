import * as assert from 'assert';
import { parse } from 'yaml';
import { testCasesOf } from '../../core/testCases';
import { appendTestCase, newTestFileText, PLACEHOLDER_CASE, PLACEHOLDER_COMMENTS, type TestCaseValue } from '../../core/testFileWriter';

// Epic 9, story 5: the case writer. A new file's text, and one case appended to an existing `tests:`.
const apply = (text: string, at: { offset: number; text: string }) => `${text.slice(0, at.offset)}${at.text}${text.slice(at.offset)}`;
const SAMPLE: TestCaseValue = {
	name: 'adds a total',
	target_processors: 'totals',
	input_batch: [{ content: '{"items":[1,2]}', metadata: { kafka_key: 'k1' } }],
	output_batches: [[{ json_equals: { total: 3, tags: ['a', 'no'] } }]],
};
const EXISTING = [
	'# orders tests',
	'tests:',
	'  - name: adds a total',
	'    target_processors: /pipeline/processors',
	'    input_batch: []   # none yet',
	'',
	'  # the second one',
	'  - name: adds a total 2',
	'    input_batch:',
	'      - content: |',
	'          hello',
	'# trailing',
	'',
].join('\n');

suite('core/testFileWriter', () => {
	test('CREATE: the placeholder file holds one case that reads back as the placeholder, with comments', () => {
		const text = newTestFileText(PLACEHOLDER_CASE, PLACEHOLDER_COMMENTS)!;
		assert.deepStrictEqual(parse(text), { tests: [PLACEHOLDER_CASE] });
		assert.deepStrictEqual(testCasesOf(text), { kind: 'cases', cases: [{ name: 'describe what this checks', line: 5 }] });
		assert.deepStrictEqual(text.split('\n').slice(2), [
			'tests:',
			'  # Replace the name with what this case checks.',
			'  - name: describe what this checks',
			`    # ${PLACEHOLDER_COMMENTS.fields!.target_processors![0]}`,
			'    target_processors: /pipeline/processors',
			`    # ${PLACEHOLDER_COMMENTS.fields!.input_batch![0]}`,
			'    input_batch:',
			'      - content: "{}"',
			`    # ${PLACEHOLDER_COMMENTS.fields!.output_batches![0]}`,
			'    output_batches:',
			'      - - json_equals: {}',
			'',
		]);
		assert.ok(text.startsWith('# Unit tests for the pipeline beside this file'));
	});

	test('CREATE: values that YAML would read otherwise are quoted', () => {
		const text = newTestFileText(SAMPLE)!;
		assert.deepStrictEqual(parse(text), { tests: [SAMPLE] });
		assert.ok(text.includes('- "no"'), text);
	});

	test('CREATE / APPEND: a key set to undefined is not written', () => {
		const unset: TestCaseValue = { ...PLACEHOLDER_CASE, input_batch: [{ content: 'x', metadata: undefined }] };
		const text = newTestFileText(unset)!;
		assert.ok(text && !text.includes('undefined') && !text.includes('metadata'), text);
		assert.deepStrictEqual(parse(text).tests[0].input_batch, [{ content: 'x' }]);
		for (const existing of [EXISTING, 'tests: []\n']) {
			const at = appendTestCase(existing, unset)!;
			assert.ok(at && !at.text.includes('undefined') && !at.text.includes('metadata'), JSON.stringify(at?.text));
			const tests = parse(apply(existing, at)).tests;
			assert.deepStrictEqual(tests[tests.length - 1].input_batch, [{ content: 'x' }]);
		}
	});

	test('APPEND: a long name is never cut, a taken one only suffixed', () => {
		const long = 'n'.repeat(120);
		const existing = `tests:\n  - name: ${long}\n    input_batch: []\n`;
		const at = appendTestCase(existing, { ...PLACEHOLDER_CASE, name: long })!;
		assert.ok(at);
		assert.strictEqual(parse(apply(existing, at)).tests[1].name, `${long} 2`);
		assert.strictEqual(parse(newTestFileText({ ...PLACEHOLDER_CASE, name: long })!).tests[0].name, long);
	});

	test('APPEND: one case at the end of tests:, with comments and other text unchanged; a taken name gets a suffix', () => {
		const at = appendTestCase(EXISTING, SAMPLE)!;
		assert.ok(at);
		const after = apply(EXISTING, at);
		assert.strictEqual(after.slice(0, at.offset), EXISTING.slice(0, at.offset));
		assert.strictEqual(after.slice(at.offset + at.text.length), EXISTING.slice(at.offset));
		assert.ok(EXISTING.slice(0, at.offset).endsWith('          hello\n'), 'after the last case, before the trailing comment');
		const cases = testCasesOf(after);
		assert.deepStrictEqual(cases.kind === 'cases' && cases.cases.map((c) => c.name), ['adds a total', 'adds a total 2', 'adds a total 3']);
		assert.deepStrictEqual(parse(after).tests[2], { ...SAMPLE, name: 'adds a total 3' });
		assert.ok(at.text.startsWith('\n  - name: adds a total 3\n'), JSON.stringify(at.text));
	});

	test('APPEND: CRLF line endings are kept, and a file with no final line break gets one before the case', () => {
		const crlf = 'tests:\r\n  - name: a\r\n    input_batch: []\r\n';
		const at = appendTestCase(crlf, PLACEHOLDER_CASE)!;
		assert.ok(at && !/[^\r]\n/.test(at.text), JSON.stringify(at?.text));
		assert.strictEqual(parse(apply(crlf, at)).tests.length, 2);
		const bare = 'tests:\n- name: a\n  input_batch: []';
		const end = appendTestCase(bare, PLACEHOLDER_CASE)!;
		assert.strictEqual(end.offset, bare.length);
		assert.ok(apply(bare, end).startsWith(`${bare}\n\n- name: describe what this checks\n`));
		assert.deepStrictEqual(parse(apply(bare, end)).tests[1], PLACEHOLDER_CASE);
	});

	test('APPEND: a flow sequence gets the case in flow style, empty or not', () => {
		const empty = 'tests: []\n';
		const one = appendTestCase(empty, PLACEHOLDER_CASE, PLACEHOLDER_COMMENTS)!;
		assert.strictEqual(apply(empty, one), 'tests: [{name: describe what this checks, target_processors: /pipeline/processors, input_batch: [{content: "{}"}], output_batches: [[{json_equals: {}}]]}]\n');
		const full = 'tests: [ {name: describe what this checks} ]  # x\n';
		const two = appendTestCase(full, SAMPLE)!;
		const after = parse(apply(full, two));
		assert.deepStrictEqual(after.tests.map((t: { name: string }) => t.name), ['describe what this checks', 'adds a total']);
		assert.deepStrictEqual(after.tests[1], SAMPLE);
		assert.ok(apply(full, two).endsWith(' ]  # x\n'));
	});

	test('APPEND: no tests: sequence, or a text that does not parse: undefined', () => {
		assert.strictEqual(appendTestCase('tests:\n', PLACEHOLDER_CASE), undefined);
		assert.strictEqual(appendTestCase('tests: {a: 1}\n', PLACEHOLDER_CASE), undefined);
		assert.strictEqual(appendTestCase('input:\n  generate: {}\n', PLACEHOLDER_CASE), undefined);
		assert.strictEqual(appendTestCase('tests:\n  - name: a\n   bad: [\n', PLACEHOLDER_CASE), undefined);
		assert.strictEqual(appendTestCase('', PLACEHOLDER_CASE), undefined);
	});
});
