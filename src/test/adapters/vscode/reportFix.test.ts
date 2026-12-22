import * as assert from 'assert';
import * as crypto from 'crypto';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { pipelineOfReport, REPORT_STALE_HINT, reportFixOf, reportIsCurrent, sha256Of } from '../../../adapters/vscode/reportFix';
import { NO_PROPOSED_CHANGES_HINT, NO_REPORT_INPUTS_HINT, NOT_FAILED_REPORT_HINT } from '../../../shared/assistantProtocol';
import { FAIL_CHANGES, testReport } from '../../helpers/fakeAssistantHost';

// Story 72: whether Fix from the report is on, read from the report on disk.
suite('fix from the report: the gate (story 72)', () => {
	let root: string;
	let dir: string;
	const sha = (text: string) => crypto.createHash('sha256').update(text).digest('hex');
	/** A report whose header `inputs` are `inputs` (file, sha256), with `changes` and `verdict`. */
	const report = (inputs: readonly (readonly [string, string])[], changes: readonly string[] = FAIL_CHANGES, verdict = 'fail', status = 'ready') =>
		testReport(verdict, changes, status, 'p').replace('inputs:\n  - file: p.yaml\n    sha256: 0000', inputs.length === 0 ? 'inputs: []' : `inputs:\n${inputs.map(([f, h]) => `  - file: ${f}\n    sha256: ${h}`).join('\n')}`);
	const write = (name: string, text: string): string => {
		const file = path.join(dir, name);
		fs.mkdirSync(path.dirname(file), { recursive: true });
		fs.writeFileSync(file, text);
		return file;
	};

	setup(() => {
		root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'rpcn-report-fix-')));
		dir = path.join(root, 'flows');
		fs.mkdirSync(dir);
	});
	teardown(() => fs.rmSync(root, { recursive: true, force: true }));

	test('the pipeline: <stem>.yaml beside the report first; else the first input that is no resources or test file; else <stem>.yaml', () => {
		const text = report([['p.resources.yaml', 'a'], ['p_benthos_test.yaml', 'b'], ['../other.yaml', 'c']]);
		assert.strictEqual(pipelineOfReport(path.join(dir, 'p.test-report.md'), text), path.join(root, 'other.yaml'), 'resources and test files skipped');
		write('p.yml', 'x');
		assert.strictEqual(pipelineOfReport(path.join(dir, 'p.test-report.md'), text), path.join(dir, 'p.yml'), 'the stem beside it first');
		fs.rmSync(path.join(dir, 'p.yml'));
		assert.strictEqual(pipelineOfReport(path.join(dir, 'p.test-report.md'), report([['p.resources.yaml', 'a']])), path.join(dir, 'p.yaml'), 'the fallback');
	});

	test('ON: a ready fail with items, every input current (a ../ input, an uppercase sha256): the items and the pipeline', () => {
		const pipe = write('p.yaml', 'input: {}\n');
		write('../shared.resources.yaml', 'resources: []\n');
		const file = write('p.test-report.md', report([['p.yaml', sha('input: {}\n').toUpperCase()], ['../shared.resources.yaml', sha('resources: []\n')]]));
		const fix = reportFixOf(file);
		assert.strictEqual(fix.kind, 'on');
		assert.deepStrictEqual(fix.kind === 'on' ? [fix.pipeline, fix.items.map((i) => i.number)] : [], [pipe, [1, 2]]);
		assert.strictEqual(sha256Of(pipe), sha('input: {}\n'));
		// The ../ input changes: stale, and it says to test again.
		write('../shared.resources.yaml', 'resources: [x]\n');
		assert.deepStrictEqual(reportFixOf(file), { kind: 'off', hint: REPORT_STALE_HINT });
	});

	test('OFF: a missing input, no inputs, no items, a draft; NONE: a pass, no verdict, no report', () => {
		write('p.yaml', 'input: {}\n');
		const missing = write('p.test-report.md', report([['p.yaml', sha('input: {}\n')], ['gone.blobl', sha('x')]]));
		assert.strictEqual(reportIsCurrent(missing, fs.readFileSync(missing, 'utf8')), false);
		assert.deepStrictEqual(reportFixOf(missing), { kind: 'off', hint: REPORT_STALE_HINT }, 'a missing input');
		assert.deepStrictEqual(reportFixOf(write('a.test-report.md', report([]))), { kind: 'off', hint: NO_REPORT_INPUTS_HINT }, 'no inputs');
		assert.deepStrictEqual(reportFixOf(write('b.test-report.md', report([['p.yaml', sha('input: {}\n')]], []))), { kind: 'off', hint: NO_PROPOSED_CHANGES_HINT });
		assert.deepStrictEqual(reportFixOf(write('c.test-report.md', report([['p.yaml', sha('input: {}\n')]], FAIL_CHANGES, 'fail', 'draft'))), { kind: 'off', hint: NOT_FAILED_REPORT_HINT });
		assert.deepStrictEqual(reportFixOf(write('d.test-report.md', report([['p.yaml', sha('input: {}\n')]], [], 'pass'))), { kind: 'none' });
		assert.deepStrictEqual(reportFixOf(path.join(dir, 'none.test-report.md')), { kind: 'none' });
		assert.deepStrictEqual(reportFixOf(write('e.test-report.md', report([['p.yaml', sha('input: {}\n')]], FAIL_CHANGES, 'unknown'))), { kind: 'none' }, 'no verdict');
		assert.deepStrictEqual(reportFixOf(undefined), { kind: 'none' });
	});

	test('the answer is kept until the report or an input changes on disk', () => {
		write('p.yaml', 'input: {}\n');
		const file = write('p.test-report.md', report([['p.yaml', sha('input: {}\n')]]));
		const first = reportFixOf(file);
		assert.strictEqual(reportFixOf(file), first, 'the same answer, not read again');
		write('p.yaml', 'input: { x: 1 }\n');
		assert.deepStrictEqual(reportFixOf(file), { kind: 'off', hint: REPORT_STALE_HINT }, 'an input changed');
		fs.writeFileSync(file, report([['p.yaml', sha('input: { x: 1 }\n')]], ['One fix only.']));
		const again = reportFixOf(file);
		assert.deepStrictEqual(again.kind === 'on' ? again.items : again, [{ number: 1, title: 'One fix only.' }], 'the report changed');
	});
});
