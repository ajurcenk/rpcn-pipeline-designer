import * as assert from 'assert';
import { parse } from 'yaml';
import { caseFromRun, lastCaseNameRange, pointerOf, targetOf } from '../../core/testCaseFromSample';
import { appendTestCase, newTestFileText } from '../../core/testFileWriter';

// Epic 9, story 6: the case Add as test case builds from a sample's successful run, and its target.
const apply = (text: string, at: { offset: number; text: string }) => `${text.slice(0, at.offset)}${at.text}${text.slice(at.offset)}`;

suite('core/testCaseFromSample (story 9.6)', () => {
	test('pointerOf: a dotted path as a JSON pointer, with RFC 6901 escapes', () => {
		assert.strictEqual(pointerOf('pipeline.processors[0]'), '/pipeline/processors/0');
		assert.strictEqual(pointerOf('pipeline.processors[0].branch.processors[1]'), '/pipeline/processors/0/branch/processors/1');
		assert.strictEqual(pointerOf('input.broker.inputs[1].processors[2]'), '/input/broker/inputs/1/processors/2');
		assert.strictEqual(pointerOf('a~b.c/d[3]'), '/a~0b/c~1d/3');
		for (const bad of ['', '.pipeline', 'pipeline..processors', 'pipeline.processors[x]']) {
			assert.strictEqual(pointerOf(bad), undefined, bad);
		}
	});

	test('RESOURCE / targetOf: a processor_resources item by its label, else the pointer; none in a later document', () => {
		assert.strictEqual(targetOf({ path: 'processor_resources[1]', label: 'shape' }), 'shape');
		assert.strictEqual(targetOf({ path: 'processor_resources[1]' }), '/processor_resources/1');
		assert.strictEqual(targetOf({ path: 'pipeline.processors[0]', label: 'shape' }), '/pipeline/processors/0');
		assert.strictEqual(targetOf({ path: 'processor_resources[0].branch.processors[1]', label: 'inner' }), '/processor_resources/0/branch/processors/1');
		assert.strictEqual(targetOf({ path: 'pipeline.processors[0]', label: 'x' }, true), 'x');
		assert.strictEqual(targetOf({ path: 'documents[1].pipeline.processors[0]', label: 'later' }), undefined);
	});

	test('APPEND: JSON output gives json_equals, no metadata when empty', () => {
		assert.deepStrictEqual(caseFromRun({ name: 'big order', target: '/pipeline/processors/0', content: '{"qty":5}', meta: {}, output: '{"total":50,"tags":["a"]}' }), {
			name: 'big order',
			target_processors: '/pipeline/processors/0',
			input_batch: [{ content: '{"qty":5}' }],
			output_batches: [[{ json_equals: { total: 50, tags: ['a'] } }]],
		});
		// Any JSON value counts.
		assert.deepStrictEqual(caseFromRun({ name: 'n', target: 't', content: 'x', meta: {}, output: '5' }).output_batches, [[{ json_equals: 5 }]]);
	});

	test('TEXT: output that is not JSON gives content_equals', () => {
		assert.deepStrictEqual(caseFromRun({ name: 'n', target: 't', content: 'x', meta: {}, output: 'hi' }).output_batches, [[{ content_equals: 'hi' }]]);
		assert.deepStrictEqual(caseFromRun({ name: 'n', target: 't', content: 'x', meta: {}, output: '' }).output_batches, [[{ content_equals: '' }]]);
	});

	test('META: the sample\'s metadata on the input message, written by the case writer', () => {
		const testCase = caseFromRun({ name: 'keyed', target: 'shape', content: '{}', meta: { kafka_key: 'a' }, output: 'hi' });
		assert.deepStrictEqual(testCase.input_batch, [{ content: '{}', metadata: { kafka_key: 'a' } }]);
		const text = newTestFileText(testCase)!;
		assert.deepStrictEqual(parse(text), { tests: [testCase] });
		assert.ok(/^ +kafka_key: a$/m.test(text), text);
	});

	test('lastCaseNameRange: the appended case\'s name value, block and flow', () => {
		const block = 'tests:\n  - name: one\n    input_batch: []\n';
		const at = appendTestCase(block, caseFromRun({ name: 'one', target: 't', content: '{}', meta: {}, output: '{}' }))!;
		const after = apply(block, at);
		const range = lastCaseNameRange(after)!;
		assert.strictEqual(after.slice(range[0], range[1]), 'one 2');
		const flow = 'tests: [{name: a}]\n';
		const flowAfter = apply(flow, appendTestCase(flow, caseFromRun({ name: 'big order', target: 't', content: 'x', meta: {}, output: 'y' }))!);
		const flowRange = lastCaseNameRange(flowAfter)!;
		assert.strictEqual(flowAfter.slice(flowRange[0], flowRange[1]), 'big order');
		assert.strictEqual(lastCaseNameRange('tests: []\n'), undefined);
		assert.strictEqual(lastCaseNameRange('a: 1\n'), undefined);
	});
});
