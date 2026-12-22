import * as assert from 'assert';
import { exportedMessage, exportFailedPrefix, EXPORT_FAILED_PREFIX, localExportLine, localExportText } from '../../../adapters/logs/export';
import { SlotCounter } from '../../../adapters/logs/filter';
import type { LogRow } from '../../../shared/logsProtocol';

// Story 79: a local run's lines in the export (each built from its masked row, a raw one as {time,
// message}), the messages in "lines", and the strip's counts losing a dropped line (`SlotCounter.remove`).
const T = Date.parse('2026-12-21T10:00:01.500Z');
const row = (extra: Partial<LogRow> = {}): LogRow => ({ id: '1:0', time: T, level: 'INFO', message: 'm', instance: '', fields: [], ...extra });

suite('adapters/logs localExportLine (story 79)', () => {
	test('a parsed row: {time, level, message, path, ...fields} from the masked row, in that order', () => {
		const line = localExportLine(row({ level: 'ERROR', message: 'bad •••••', instance: 'root.output', fields: [['label', 'out'], ['file', '~/x.yaml']], json: 'level=error msg=x' }));
		assert.strictEqual(line, JSON.stringify({ time: '2026-12-21T10:00:01.500Z', level: 'ERROR', message: 'bad •••••', path: 'root.output', label: 'out', file: '~/x.yaml' }));
	});

	test('a label in the Component column is written as label, not path', () => {
		assert.deepStrictEqual(JSON.parse(localExportLine(row({ instance: 'my_input' }))), { time: '2026-12-21T10:00:01.500Z', level: 'INFO', message: 'm', label: 'my_input' });
		assert.deepStrictEqual(JSON.parse(localExportLine(row({ instance: 'root[0]' }))).path, 'root[0]');
	});

	test('no component: no path; a field never replaces a column or an earlier field of its name', () => {
		const line = localExportLine(row({ fields: [['time', 'not a time'], ['path', '/cfg.yaml'], ['k', '1'], ['k', '2'], ['message', 'x']] }));
		assert.deepStrictEqual(JSON.parse(line), { time: '2026-12-21T10:00:01.500Z', level: 'INFO', message: 'm', path: '/cfg.yaml', k: '1' });
	});

	test('EXPORT_RAW: a raw row is {time, message}; logfmt, JSON and plain each one JSON object per line', () => {
		assert.strictEqual(localExportLine(row({ level: '', message: 'panic: x', raw: true })), JSON.stringify({ time: '2026-12-21T10:00:01.500Z', message: 'panic: x' }));
		const text = localExportText([row({ json: 'level=info msg=m' }), row({ json: '{"level":"warn","msg":"m"}', level: 'WARN' }), row({ level: '', raw: true })]);
		const lines = text.split('\n');
		assert.strictEqual(lines.pop(), '', 'each line ends in a line break');
		assert.deepStrictEqual(lines.map((l) => (JSON.parse(l) as { level?: string }).level), ['INFO', 'WARN', undefined]);
	});

	test('a time a Date cannot hold is left out', () => {
		assert.deepStrictEqual(JSON.parse(localExportLine(row({ time: 9e15 }))), { level: 'INFO', message: 'm' });
	});

	test('the messages in "lines"; the Cloud ones unchanged', () => {
		assert.strictEqual(exportedMessage(3, 'a-1.jsonl', 0, 0, 10_000, '', 0, 'line'), 'Exported 3 lines to a-1.jsonl.');
		assert.strictEqual(exportedMessage(1, 'a-1.jsonl', 0, 0, 10_000, 'levels Error', 0, 'line'), 'Exported 1 line matching the filter (levels Error) to a-1.jsonl.');
		assert.strictEqual(exportedMessage(3, 'p.jsonl', 0, 0, 5000), 'Exported 3 records to p.jsonl.');
		assert.strictEqual(exportFailedPrefix('line'), 'Could not export the lines: ');
		assert.strictEqual(EXPORT_FAILED_PREFIX, 'Could not export the records: ');
	});
});

suite('adapters/logs SlotCounter.remove (story 79)', () => {
	const MIN = 60_000;
	test('a removed record leaves its minute\'s counts; an emptied minute leaves the bounds', () => {
		const c = new SlotCounter();
		c.add(10 * MIN, 'error', true);
		c.add(10 * MIN + 5, 'info', false);
		c.add(12 * MIN, 'warn', true);
		assert.deepStrictEqual(c.bounds(), { first: 10 * MIN, last: 12 * MIN });
		c.remove(10 * MIN, 'error', true);
		let s = c.strip(10 * MIN, 13 * MIN - 1);
		assert.deepStrictEqual([s.total, s.errors, s.warns, s.matched], [[1, 0, 1], [0, 0, 0], [0, 0, 1], [0, 0, 1]]);
		c.remove(10 * MIN + 5, 'info', false);
		assert.deepStrictEqual(c.bounds(), { first: 12 * MIN, last: 12 * MIN });
		c.remove(12 * MIN, 'warn', true);
		assert.strictEqual(c.bounds(), undefined);
		c.remove(12 * MIN, 'warn', true);
		s = c.strip(12 * MIN, 13 * MIN - 1);
		assert.deepStrictEqual(s.total, [0], 'removing what is not there does nothing');
	});
});
