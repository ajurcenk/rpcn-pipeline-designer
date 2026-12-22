import * as assert from 'assert';
import {
	CHANGE_STALE_LINE, diagnosticsOf, fixOffLabel, markOf, pickItemsOf, statusOf, handoffStem, hoverOf, inLineOf, lensesOf, linksDataOf, READY_HOVER_LINE, TEST_CHANGED_DIAGNOSTIC, TEST_CHANGED_LINE, type LinksData,
} from '../../core/designLinks';

// Story 15: `rpcn_check.py links`'s `data` (SCHEMA.md `## links`) as lenses, hovers, diagnostics and the
// in-line verdict, for the integration doc's seven cases.

const DEVIATION = { section: 'Delivery and ordering', what: 'The HTTP output uses `max_in_flight: 8`', why: 'The API needs parallel requests', date: '2026-10-23', resolved: 'no' };
const missing = (file: string) => ({ file, state: 'missing', reasons: [], error: null, check: null });

/** The doc's in-line folder: a ready note with one open deviation, a ready passing report (2 ok, 1 deviation-recorded), a ready proposal. */
function inLine(): Record<string, any> {
	return {
		pipeline: 'orders.yaml',
		name: 'orders',
		design: {
			file: 'orders.design.md', state: 'ready', reasons: [], error: null, check: { artifact: 'design', status: 'ready' },
			deviations: [DEVIATION, { ...DEVIATION, section: 'Input', what: 'old', resolved: 'yes' }], open: 1,
		},
		test_report: {
			file: 'orders.test-report.md', state: 'ready', reasons: [], error: null, check: { artifact: 'test-report' },
			verdict: 'pass', pipeline_current: true,
			design_check: [
				{ section: 'Input', finding: 'Reads orders', result: 'ok' },
				{ section: 'Error handling', finding: 'Retries 3 times, then `fallback` to `orders.dlq`', result: 'ok' },
				{ section: 'Delivery and ordering', finding: '`max_in_flight: 8`', result: 'deviation-recorded' },
			],
			design_check_summary: '2 ok, 1 deviation-recorded, 0 mismatch',
		},
		change: { file: 'orders.change.md', state: 'ready', reasons: [], error: null, check: { artifact: 'change' }, pipeline_current: true },
	};
}

const data = (d: Record<string, any>): LinksData => {
	const out = linksDataOf({ schema: 1, ok: true, command: 'links', binary: null, errors: [], data: d });
	assert.ok(out, 'the data parses');
	return out;
};
const titles = (d: LinksData) => lensesOf(d).map((l) => l.title);

suite('core design links (story 15)', () => {
	test('IN_LINE: three lenses and the summary with the open deviation; no diagnostics', () => {
		const d = data(inLine());
		assert.deepStrictEqual(titles(d), ['Design: ready · 1 open deviation', 'Test: pass · current', 'Change: proposal ready', 'In line with the design · 1 open deviation']);
		assert.deepStrictEqual(lensesOf(d).map((l) => l.file), ['orders.design.md', 'orders.test-report.md', 'orders.change.md', undefined]);
		assert.deepStrictEqual(diagnosticsOf(d), []);
		assert.deepStrictEqual(inLineOf(d), { open: 1, title: 'In line with the design · 1 open deviation' });
		const hovers = hoverOf(d);
		assert.deepStrictEqual(hovers.map((h) => h.kind), ['design', 'test', 'change']);
		assert.deepStrictEqual(hovers[0].lines, [READY_HOVER_LINE, 'Delivery and ordering: The HTTP output uses `max_in_flight: 8` (The API needs parallel requests, 2026-10-23)']);
		assert.deepStrictEqual(hovers[1].lines, [
			'Input: ok — Reads orders',
			'Error handling: ok — Retries 3 times, then `fallback` to `orders.dlq`',
			'Delivery and ordering: deviation-recorded — `max_in_flight: 8`',
		]);
		assert.deepStrictEqual(hovers[2].lines, []);
	});

	test('no open deviations: no count on the lens or the summary; two open: plural', () => {
		const none = inLine();
		none.design.deviations = [];
		none.design.open = 0;
		assert.deepStrictEqual(titles(data(none)), ['Design: ready', 'Test: pass · current', 'Change: proposal ready', 'In line with the design']);
		const two = inLine();
		two.design.deviations = [DEVIATION, DEVIATION];
		two.design.open = 2;
		assert.strictEqual(titles(data(two))[0], 'Design: ready · 2 open deviations');
		assert.strictEqual(titles(data(two))[3], 'In line with the design · 2 open deviations');
	});

	test('STALE: the report is not current: "changed since tested", an Information, no summary', () => {
		const d = inLine();
		d.test_report.state = 'not_ready';
		d.test_report.reasons = ['input changed: orders.yaml'];
		d.test_report.pipeline_current = false;
		const links = data(d);
		assert.strictEqual(titles(links)[1], 'Test: pass · changed since tested');
		assert.strictEqual(inLineOf(links), undefined);
		assert.ok(!titles(links).some((t) => t.startsWith('In line')));
		assert.deepStrictEqual(diagnosticsOf(links), [{ severity: 'information', message: TEST_CHANGED_DIAGNOSTIC }]);
		assert.deepStrictEqual(hoverOf(links)[1].lines.at(-1), TEST_CHANGED_LINE);
		assert.ok(hoverOf(links)[1].lines.includes('input changed: orders.yaml'));
	});

	test('MISMATCH: a Warning with the section and finding; no summary', () => {
		const d = inLine();
		d.test_report.design_check[0] = { section: 'Input', finding: 'Reads from Kafka, not stdin', result: 'mismatch' };
		const links = data(d);
		assert.deepStrictEqual(diagnosticsOf(links), [{ severity: 'warning', message: 'Design check: Input: Reads from Kafka, not stdin' }]);
		assert.strictEqual(inLineOf(links), undefined);
		assert.strictEqual(lensesOf(links).length, 3);
	});

	test('NOT_READY: a note not ready: its lens, and its reasons in the hover; no summary', () => {
		const d = inLine();
		d.design.state = 'not_ready';
		d.design.reasons = ['status is draft, not ready', 'input changed: orders.resources.yaml'];
		const links = data(d);
		assert.strictEqual(titles(links)[0], 'Design: not ready · 1 open deviation');
		assert.deepStrictEqual(hoverOf(links)[0].lines.slice(0, 2), ['status is draft, not ready', 'input changed: orders.resources.yaml']);
		assert.ok(!hoverOf(links)[0].lines.includes(READY_HOVER_LINE));
		assert.strictEqual(inLineOf(links), undefined);
	});

	test('MALFORMED: a report malformed at line 7: its lens opens it at that line; the hover has the message and line', () => {
		const d = inLine();
		d.test_report = { ...missing('orders.test-report.md'), state: 'malformed', error: { message: 'bad header key', line: 7 }, verdict: null, pipeline_current: false, design_check: null, design_check_summary: null };
		const links = data(d);
		const lens = lensesOf(links)[1];
		assert.deepStrictEqual(lens, { kind: 'test', title: 'Test: malformed', file: 'orders.test-report.md', line: 7 });
		assert.deepStrictEqual(hoverOf(links)[1].lines, ['bad header key (line 7)']);
		assert.deepStrictEqual(diagnosticsOf(links), [], 'a report that could not be read gives no "changed since tested"');
		assert.strictEqual(inLineOf(links), undefined);
	});

	test('PROPOSAL: a ready, current proposal; a stale one', () => {
		const d = inLine();
		assert.strictEqual(titles(data(d))[2], 'Change: proposal ready');
		d.change.state = 'not_ready';
		d.change.pipeline_current = false;
		const stale = data(d);
		assert.strictEqual(titles(stale)[2], 'Change: proposal stale');
		assert.deepStrictEqual(hoverOf(stale)[2].lines.at(-1), CHANGE_STALE_LINE);
	});

	test('ALL_MISSING: no lenses, no hovers, no diagnostics', () => {
		const links = data({
			pipeline: 'orders.yaml', name: 'orders',
			design: { ...missing('orders.design.md'), deviations: null, open: null },
			test_report: { ...missing('orders.test-report.md'), verdict: null, pipeline_current: false, design_check: null, design_check_summary: null },
			change: { ...missing('orders.change.md'), pipeline_current: false },
		});
		assert.deepStrictEqual(lensesOf(links), []);
		assert.deepStrictEqual(hoverOf(links), []);
		assert.deepStrictEqual(diagnosticsOf(links), []);
		assert.strictEqual(inLineOf(links), undefined);
	});

	test('a report that failed is not in line; a missing note is not either', () => {
		const fail = inLine();
		fail.test_report.verdict = 'fail';
		assert.strictEqual(inLineOf(data(fail)), undefined);
		assert.strictEqual(titles(data(fail))[1], 'Test: fail · current');
		const noNote = inLine();
		noNote.design = { ...missing('orders.design.md'), deviations: null, open: null };
		assert.strictEqual(inLineOf(data(noNote)), undefined);
		assert.deepStrictEqual(titles(data(noNote)), ['Test: pass · current', 'Change: proposal ready']);
	});

	test('no proposal: the two lenses and the summary', () => {
		const d = inLine();
		d.change = { ...missing('orders.change.md'), pipeline_current: false };
		assert.deepStrictEqual(titles(data(d)), ['Design: ready · 1 open deviation', 'Test: pass · current', 'In line with the design · 1 open deviation']);
	});

	test('another schema than 1 gives no data', () => {
		const envelope = { schema: 1, ok: true, command: 'links', binary: null, errors: [], data: inLine() };
		assert.ok(linksDataOf(envelope));
		assert.strictEqual(linksDataOf({ ...envelope, schema: 2 }), undefined);
		assert.strictEqual(linksDataOf({ ...envelope, schema: undefined }), undefined);
	});

	test('markOf: in line, stale, mismatch, malformed, not ready, a note with no report, all missing', () => {
		assert.strictEqual(markOf(data(inLine())), 'inLine');
		const stale = inLine();
		stale.test_report.state = 'not_ready';
		stale.test_report.pipeline_current = false;
		assert.strictEqual(markOf(data(stale)), 'warn');
		const staleChange = inLine();
		staleChange.change.state = 'not_ready';
		staleChange.change.pipeline_current = false;
		assert.strictEqual(markOf(data(staleChange)), 'warn', 'a stale proposal is yellow, even in line');
		const mismatch = inLine();
		mismatch.test_report.design_check[0].result = 'mismatch';
		assert.strictEqual(markOf(data(mismatch)), 'error');
		const malformed = inLine();
		malformed.change = { ...missing('orders.change.md'), state: 'malformed', error: { message: 'bad', line: 2 }, pipeline_current: false };
		assert.strictEqual(markOf(data(malformed)), 'error');
		const notReady = inLine();
		notReady.design.state = 'not_ready';
		assert.strictEqual(markOf(data(notReady)), 'warn');
		const noReport = inLine();
		noReport.test_report = { ...missing('orders.test-report.md'), verdict: null, pipeline_current: false, design_check: null, design_check_summary: null };
		assert.strictEqual(markOf(data(noReport)), 'warn');
		const all = inLine();
		all.design = { ...missing('orders.design.md'), deviations: null, open: null };
		all.test_report = noReport.test_report;
		all.change = { ...missing('orders.change.md'), pipeline_current: false };
		assert.strictEqual(markOf(data(all)), null);
	});

	test('statusOf: the text per case, and the tooltip lines', () => {
		const st = statusOf(data(inLine()))!;
		assert.strictEqual(st.text, 'Design: in line');
		assert.strictEqual(st.lines[0], 'In line with the design · 1 open deviation');
		assert.ok(st.lines.includes('Design: ready · 1 open deviation'));
		assert.ok(st.lines.includes(`  ${READY_HOVER_LINE}`));
		const stale = inLine();
		stale.test_report.state = 'not_ready';
		stale.test_report.pipeline_current = false;
		assert.strictEqual(statusOf(data(stale))!.text, 'Design: stale');
		const mismatch = inLine();
		mismatch.test_report.design_check[0].result = 'mismatch';
		assert.strictEqual(statusOf(data(mismatch))!.text, 'Design: mismatch');
		const malformed = inLine();
		malformed.design = { ...missing('orders.design.md'), state: 'malformed', error: { message: 'bad', line: 3 }, deviations: null, open: null };
		assert.strictEqual(statusOf(data(malformed))!.text, 'Design: malformed');
		const notReady = inLine();
		notReady.design.state = 'not_ready';
		assert.strictEqual(statusOf(data(notReady))!.text, 'Design: not ready');
		const fail = inLine();
		fail.test_report.verdict = 'fail';
		assert.strictEqual(statusOf(data(fail))!.text, 'Design: test failed');
		const none = inLine();
		none.design = { ...missing('orders.design.md'), deviations: null, open: null };
		none.test_report = { ...missing('orders.test-report.md'), verdict: null, pipeline_current: false, design_check: null, design_check_summary: null };
		none.change = { ...missing('orders.change.md'), pipeline_current: false };
		assert.strictEqual(statusOf(data(none)), undefined);
	});

	test('pickItemsOf: the files there, with their state; a malformed one with its line', () => {
		assert.deepStrictEqual(pickItemsOf(data(inLine())), [
			{ label: 'Design note', description: 'ready', file: 'orders.design.md' },
			{ label: 'Test report', description: 'ready', file: 'orders.test-report.md' },
			{ label: 'Change proposal', description: 'ready', file: 'orders.change.md' },
		]);
		const d = inLine();
		d.change = { ...missing('orders.change.md'), pipeline_current: false };
		d.test_report = { ...missing('orders.test-report.md'), state: 'malformed', error: { message: 'x', line: 7 }, verdict: null, pipeline_current: false, design_check: null, design_check_summary: null };
		assert.deepStrictEqual(pickItemsOf(data(d)).slice(1), [{ label: 'Test report', description: 'malformed', file: 'orders.test-report.md', line: 7 }]);
	});

	test('story 72 LENS_PICK: the fix on: Fix from the report after the Test lens and after the report in the pick; off: no lens, a pick entry with its reason; none: nothing', () => {
		const failed = inLine();
		failed.test_report = { ...failed.test_report, verdict: 'fail' };
		const d = data(failed);
		assert.deepStrictEqual(lensesOf(d, { kind: 'on', items: 2 }).map((l) => [l.kind, l.title, l.file]), [
			['design', 'Design: ready · 1 open deviation', 'orders.design.md'], ['test', 'Test: fail · current', 'orders.test-report.md'],
			['fix', 'Fix from the report', 'orders.yaml'], ['change', 'Change: proposal ready', 'orders.change.md'],
		]);
		assert.deepStrictEqual(pickItemsOf(d, { kind: 'on', items: 2 }).map((p) => [p.label, p.description, p.file, p.fix]), [
			['Design note', 'ready', 'orders.design.md', undefined], ['Test report', 'ready', 'orders.test-report.md', undefined],
			['Fix from the report', '2 proposed changes', 'orders.yaml', true], ['Change proposal', 'ready', 'orders.change.md', undefined],
		]);
		assert.strictEqual(pickItemsOf(d, { kind: 'on', items: 1 })[2].description, '1 proposed change');
		const off = { kind: 'off' as const, hint: 'The report has no proposed changes to apply' };
		assert.strictEqual(lensesOf(d, off).length, 3, 'off: no lens');
		assert.deepStrictEqual(pickItemsOf(d, off)[2], { label: 'Fix from the report — The report has no proposed changes to apply', description: 'off', file: 'orders.yaml', fixOff: off.hint });
		assert.strictEqual(fixOffLabel('x'), 'Fix from the report — x');
		assert.deepStrictEqual([lensesOf(d).length, pickItemsOf(d).length], [3, 3], 'none: nothing new');
	});

	test('anything but a links envelope gives no data', () => {
		assert.strictEqual(linksDataOf(undefined), undefined);
		assert.strictEqual(linksDataOf({ data: {} }), undefined);
		assert.strictEqual(linksDataOf({ data: { ...inLine(), design: { ...inLine().design, state: 'odd' } } }), undefined);
		assert.strictEqual(linksDataOf([]), undefined);
	});

	test('a hand-off file\'s stem', () => {
		assert.strictEqual(handoffStem('/p/orders.design.md'), '/p/orders');
		assert.strictEqual(handoffStem('/p/orders.test-report.md'), '/p/orders');
		assert.strictEqual(handoffStem('/p/orders.change.md'), '/p/orders');
		assert.strictEqual(handoffStem('/p/orders.md'), undefined);
		assert.strictEqual(handoffStem('/p/.design.md'), undefined);
	});
});
