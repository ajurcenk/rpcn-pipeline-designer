import * as assert from 'assert';
import { runLogErrorOf, runLogErrors, runLogLineOf, stripAnsi } from '../../core/runLogErrors';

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

// Story 75: any line of a local run's log as a row: parsed (any level) or raw.
suite('core/runLogErrors runLogLineOf (story 75)', () => {
	test('path: the component only when it is one; a config file\'s path stays a field, and the label is the component', () => {
		const conf = runLogLineOf('time="2026-12-18T18:13:00-05:00" level=info msg="Running main config from specified file" @service=redpanda-connect benthos_version=4.112.0 path=/home/u/demo/x.yaml');
		assert.ok(!conf.raw && conf.level === 'INFO', JSON.stringify(conf));
		assert.strictEqual(conf.path, undefined, 'no component');
		assert.ok(conf.fields.some(([k, v]) => k === 'path' && v === '/home/u/demo/x.yaml'), JSON.stringify(conf.fields));
		const labelled = runLogLineOf('level=info msg="Input type generate is now active" label=in path=/home/u/x.yaml');
		assert.ok(!labelled.raw && labelled.path === 'in', JSON.stringify(labelled));
		const component = runLogLineOf('level=info msg="Output type stdout is now active" label=out path=root.output');
		assert.ok(!component.raw && component.path === 'root.output', JSON.stringify(component));
	});

	test('logfmt: time, level, path, message with the error added, the other fields in order', () => {
		assert.deepStrictEqual(runLogLineOf('time="2026-12-17T10:00:01Z" level=warn msg="Failed to send" @service=redpanda-connect label=out path=root.output error="boom"'), {
			time: Date.parse('2026-12-17T10:00:01Z'), level: 'WARN', path: 'root.output', message: 'Failed to send: boom',
			fields: [['@service', 'redpanda-connect'], ['label', 'out']],
		});
	});

	test('logfmt: the label is the path when there is none; an empty label is not; no time, no message', () => {
		assert.deepStrictEqual(runLogLineOf('level=debug label=j x=1'), { level: 'DEBUG', path: 'j', message: '', fields: [['x', '1']] });
		assert.deepStrictEqual(runLogLineOf('level=info label="" msg=hi'), { level: 'INFO', message: 'hi', fields: [['label', '']] });
	});

	test('a time that does not parse stays a field', () => {
		assert.deepStrictEqual(runLogLineOf('time=soon level=info msg=x'), { level: 'INFO', message: 'x', fields: [['time', 'soon']] });
	});

	test('JSON: any level; other values as text; ANSI stripped', () => {
		assert.deepStrictEqual(runLogLineOf('\x1b[32m{"ts":"2026-12-17T10:00:03Z","level":"info","message":"json","label":"j","n":3,"o":{"a":1}}\x1b[0m'), {
			time: Date.parse('2026-12-17T10:00:03Z'), level: 'INFO', path: 'j', message: 'json', fields: [['n', '3'], ['o', '{"a":1}']],
		});
	});

	test('raw: plain text, a panic\'s stack, JSON without a string level, an empty line; never dropped', () => {
		for (const line of ['panic: runtime error', '\tgoroutine 1 [running]:', '{"msg":"no level"}', '{"level":3}', '[1,2]', '']) {
			assert.deepStrictEqual(runLogLineOf(line), { message: line, fields: [], raw: true }, line);
		}
		assert.deepStrictEqual(runLogLineOf('\x1b[1mbold\x1b[0m\r'), { message: 'bold', fields: [], raw: true });
		// A line that starts with `{` but is no JSON: read as logfmt (as `runLogErrorOf`).
		assert.strictEqual(runLogLineOf('{oops level=error msg=x').message, 'x');
	});

	test('runLogErrorOf is unchanged by it', () => {
		assert.strictEqual(runLogErrorOf('level=info msg=x'), undefined);
		assert.strictEqual(runLogErrorOf('level=error msg=x')?.message, 'x');
	});
});
