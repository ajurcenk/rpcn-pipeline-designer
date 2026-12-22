import * as assert from 'assert';
import { isTestReport, proposedChangeItems, reportInputs, testReportOf } from '../../core/testReport';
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
	test('story 72: the Proposed changes items, numbered and titled (wrapped titles joined), without those applied by rpcn-test', () => {
		const text = report('fail', ['Fix the total in x.shape.blobl (Bloblang samples).', 'Fix the samples (applied by rpcn-test).', 'Key DLQ messages\n   by customer_id (Design check).']);
		assert.deepStrictEqual(proposedChangeItems(text), [
			{ number: 1, title: 'Fix the total in x.shape.blobl (Bloblang samples).' },
			{ number: 3, title: 'Key DLQ messages by customer_id (Design check).' },
		]);
		assert.deepStrictEqual(proposedChangeItems(report('fail')), [], 'None.');
		assert.deepStrictEqual(proposedChangeItems(''), []);
		assert.deepStrictEqual(proposedChangeItems('## Proposed changes\n\n1. One\n\n```diff\n2. not an item\n```\n\n## Next\n\n3. Not this\n'), [{ number: 1, title: 'One' }]);
	});

	test('story 72: the header\'s inputs: each file and sha256, quoted or not, relative paths kept as written', () => {
		const a = 'a'.repeat(64);
		const b = 'b'.repeat(64);
		const text = `---\nartifact: test-report\npipeline: x\ninputs:\n  - file: x.yaml\n    sha256: ${a}\n  - file: "../shared.resources.yaml"\n    sha256: '${b}'\nupdated: 2026-12-01\n---\n\n## Summary\n\n  - file: not.yaml\n    sha256: ${a}\n`;
		assert.deepStrictEqual(reportInputs(text), [{ file: 'x.yaml', sha256: a }, { file: '../shared.resources.yaml', sha256: b }]);
		assert.deepStrictEqual(reportInputs('---\ninputs: []\n---\n'), []);
		assert.deepStrictEqual(reportInputs('no frontmatter\n'), []);
		assert.deepStrictEqual(reportInputs('---\ninputs:\n  - file: x.yaml\n---\n'), [], 'no sha256 line');
		assert.deepStrictEqual(reportInputs(report('fail')), [{ file: 'x.yaml', sha256: '0000' }]);
		// Any indentation, either key order; an item without its sha256 left out.
		assert.deepStrictEqual(reportInputs(`---\ninputs:\n- file: x.yaml\n  sha256: ${a}\n    -   sha256: ${b}\n        file: y.blobl\n  - file: lone.yaml\nupdated: x\n---\n`),
			[{ file: 'x.yaml', sha256: a }, { file: 'y.blobl', sha256: b }]);
		// The header as the bundled skill's test-report-format.md documents it.
		const documented = '---\nartifact: test-report\nformat: test-report@2\npipeline: orders\nstatus: ready\nproduced_by: rpcn-test@0.1.0\nrpcn_version: 4.115.0\ninputs:\n'
			+ '  - file: orders.yaml\n    sha256: 77c752d3d897336753043dd647d081da3caae2669b3c6bc7169fa80b44729e56\n'
			+ '  - file: orders.design.md\n    sha256: 7be7ffdd17c1b56532c029f0298782c1ff43eb3be2ea32b5d9348d7279a1fa3b\nupdated: 2026-10-23\n---\n\n# orders: test report\n';
		assert.deepStrictEqual(reportInputs(documented), [
			{ file: 'orders.yaml', sha256: '77c752d3d897336753043dd647d081da3caae2669b3c6bc7169fa80b44729e56' },
			{ file: 'orders.design.md', sha256: '7be7ffdd17c1b56532c029f0298782c1ff43eb3be2ea32b5d9348d7279a1fa3b' },
		]);
	});
});
