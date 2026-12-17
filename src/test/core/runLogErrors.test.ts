import * as assert from 'assert';
import { runLogErrorOf, runLogErrors, stripAnsi } from '../../core/runLogErrors';

// Story 8.18: the error lines of a local run's output (logfmt and JSON), newest first, ANSI stripped.
suite('core/runLogErrors (story 8.18)', () => {
	const INFO = 'time="2026-12-17T10:00:00Z" level=info msg="Input type generate is now active" @service=redpanda-connect label="" path=root.input';
	const E1 = 'time="2026-12-17T10:00:01Z" level=error msg="Failed to send message to drop" @service=redpanda-connect label=out path=root.output error="boom"';
	const E2 = '\x1b[31mtime="2026-12-17T10:00:02.123456789Z" level=ERROR msg="Processor failed: bad mapping" path=root.pipeline.processors.0\x1b[0m';
	const J = '{"time":"2026-12-17T10:00:03Z","level":"ERROR","msg":"json failure","label":"j"}';

	test('LOCAL: 2 logfmt error lines and 1 JSON one among INFO lines: 3 items newest first, with time, level, path and message', () => {
		const out = [INFO, E1, INFO, E2, 'plain text level of nothing', J, '{"level":"info","msg":"x"}', ''].join('\r\n');
		const r = runLogErrors(out, 20);
		assert.strictEqual(r.total, 3);
		assert.deepStrictEqual(r.items, [
			{ time: Date.parse('2026-12-17T10:00:03Z'), level: 'ERROR', path: 'j', message: 'json failure' },
			{ time: Date.parse('2026-12-17T10:00:02.123Z'), level: 'ERROR', path: 'root.pipeline.processors.0', message: 'Processor failed: bad mapping' },
			{ time: Date.parse('2026-12-17T10:00:01Z'), level: 'ERROR', path: 'root.output', message: 'Failed to send message to drop: boom' },
		]);
	});

	test('levels: error, fatal and panic, any case; warn, info and none are not', () => {
		assert.strictEqual(runLogErrorOf('level=fatal msg=x')?.level, 'FATAL');
		assert.strictEqual(runLogErrorOf('level=Panic msg=x')?.level, 'PANIC');
		assert.strictEqual(runLogErrorOf('{"level":"fatal","message":"m"}')?.message, 'm');
		for (const line of ['level=warn msg=x', 'level=info msg=error', 'msg="level=error"', '{"level":3}', '{"msg":"level=error"}', '']) {
			assert.strictEqual(runLogErrorOf(line), undefined, line);
		}
		// A line that starts with `{` but is no JSON: read as logfmt.
		assert.strictEqual(runLogErrorOf('{oops level=error msg=x')?.message, 'x');
		// No time: none given.
		assert.deepStrictEqual(runLogErrorOf('level=error msg=x'), { level: 'ERROR', message: 'x' });
	});

	test('the cap: the newest max; the total said', () => {
		const out = Array.from({ length: 25 }, (_, i) => `level=error msg=e${i}`).join('\n');
		const r = runLogErrors(out, 20);
		assert.deepStrictEqual([r.total, r.items.length, r.items[0].message, r.items[19].message], [25, 20, 'e24', 'e5']);
	});

	test('stripAnsi: CSI and OSC sequences', () => {
		assert.strictEqual(stripAnsi('\x1b[1;31mred\x1b[0m \x1b]0;title\x07x'), 'red x');
	});
});
