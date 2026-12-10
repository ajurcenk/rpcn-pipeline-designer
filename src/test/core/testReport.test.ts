import * as assert from 'assert';
import { isTestReport, testReportOf } from '../../core/testReport';
import { testReport as report } from '../helpers/fakeAssistantHost';

// Story 9 (the Test hand-off): the report card's and Test ✓'s one parser of `<name>.test-report.md`.
suite('assistant test report (story 9)', () => {
	test('PASS: the status, the verdict and no proposed change', () => {
		assert.deepStrictEqual(testReportOf(report('pass')), { status: 'ready', verdict: 'pass', proposedChanges: 0 });
	});

	test('FAIL: two numbered items under Proposed changes (their diffs\' lines never count)', () => {
		assert.deepStrictEqual(testReportOf(report('fail', ['Fix the mapping (Bloblang samples).', 'Key the DLQ (Design check).'])), { status: 'ready', verdict: 'fail', proposedChanges: 2 });
	});

	test('NO_VERDICT: no Verdict line, or one of another value, or one outside Summary: null', () => {
		assert.strictEqual(testReportOf(report(null)).verdict, null);
		assert.strictEqual(testReportOf(report('maybe')).verdict, null);
		assert.strictEqual(testReportOf('---\nstatus: draft\n---\n\n## Lint\n\n**Verdict:** pass\n').verdict, null);
		assert.deepStrictEqual(testReportOf(''), { status: null, verdict: null, proposedChanges: 0 });
	});

	test('a draft report; a numbered heading; a Verdict in a fenced block does not count', () => {
		assert.strictEqual(testReportOf(report('fail', [], 'draft')).status, 'draft');
		assert.strictEqual(testReportOf('## 1. Summary\n\n**Verdict:** FAIL\n').verdict, 'fail');
		assert.strictEqual(testReportOf('## Summary\n\n```\n**Verdict:** pass\n```\n').verdict, null);
		assert.strictEqual(testReportOf('## Proposed changes\n\n1. One\n2. Two\n3. Three\n\n## Next\n\n4. Not this\n').proposedChanges, 3);
	});

	test('an item rpcn-test already applied to its own file (its title ends "(applied by rpcn-test)", on one line or wrapped) is not counted', () => {
		const text = report('fail', ['Fix the total in x.shape.blobl (Bloblang samples).', 'Fix the samples file shape (Bloblang samples) (applied by rpcn-test).', 'Fix a case in\n   x_benthos_test.yaml (Unit tests) (applied by rpcn-test)']);
		assert.strictEqual(testReportOf(text).proposedChanges, 1);
		assert.strictEqual(testReportOf(report('fail', ['Fix the samples (applied by rpcn-test)'])).proposedChanges, 0);
		assert.strictEqual(testReportOf('## Proposed changes\n\n1. Key the DLQ.\n   Cause: (applied by rpcn-test)\n').proposedChanges, 1, 'only the title counts');
	});

	test('epic 9 story 2 NEW_FILE, NOT_RUN: the Summary\'s unit-test result: counts, not run, or none', () => {
		assert.deepStrictEqual(testReportOf(report('pass', [], 'ready', 'p', '3 passed, 0 failed')).unitTests, { passed: 3, failed: 0 });
		assert.deepStrictEqual(testReportOf(report('fail', [], 'ready', 'p', '1 passed, 2 failed')).unitTests, { passed: 1, failed: 2 });
		assert.strictEqual(testReportOf(report('pass', [], 'ready', 'p', 'not run')).unitTests, 'not run');
		assert.ok(!('unitTests' in testReportOf(report('pass'))), 'no Unit tests line: none');
		assert.strictEqual(testReportOf(report('pass', [], 'ready', 'p', 'maybe')).unitTests, undefined, 'another shape: none');
		// Without its bullet, in backticks, with a full stop; a line outside Summary or in a fenced block does not count.
		assert.deepStrictEqual(testReportOf('## Summary\n\nUnit tests: `0 passed, 1 failed`.\n').unitTests, { passed: 0, failed: 1 });
		assert.strictEqual(testReportOf('## Summary\n\n- unit tests: Not run\n').unitTests, 'not run');
		assert.strictEqual(testReportOf('## Summary\n\n```\n- Unit tests: not run\n```\n').unitTests, undefined);
		assert.strictEqual(testReportOf('## Summary\n\n**Verdict:** pass\n\n## Unit tests\n\n- Unit tests: not run\n').unitTests, undefined);
	});

	test('a test report is a *.test-report.md file', () => {
		assert.ok(isTestReport('orders.test-report.md'));
		assert.ok(!isTestReport('.test-report.md'));
		assert.ok(!isTestReport('orders.design.md'));
	});
});
