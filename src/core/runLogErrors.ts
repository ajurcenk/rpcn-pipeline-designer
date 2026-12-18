// Pure: the error lines of a local run's output (story 8.18, the assistant's `log_errors` on a file). The
// run's terminal transcript (`RunController.outputOf`, its last 64 KiB, raw stdout and stderr) is read line
// by line, ANSI escapes stripped; a line counts when its level is `error`, `fatal` or `panic`, case
// ignored: logfmt's `level=` (Redpanda Connect's default format) or a JSON line's `"level"`. Each is read as
// its time (`time`, when it parses), its level, its component path (`path`, else `label`) and its message
// (`msg`, else `message`; an `error` field the message does not hold is added). Newest first (the last line
// written first), at most `max`. No masking here: the caller masks every text.
// Story 75: `runLogLineOf` reads one line of any level the same way (a local run's log in a Pipeline Logs
// tab): a logfmt line with `level=` or a JSON object with a string `level` is parsed, with its other
// fields; anything else is a raw line (its text, ANSI escapes stripped).

import { parseLogfmt } from './licenseLog';

export interface RunLogError {
	/** Milliseconds since the epoch, when the line has a time that parses. */
	readonly time?: number;
	/** As written, upper-cased (`ERROR`, `FATAL`, `PANIC`). */
	readonly level: string;
	/** The component path (`root.pipeline.processors.0`) or label the line names. */
	readonly path?: string;
	readonly message: string;
}

export interface RunLogErrors {
	/** Newest first, at most `max`. */
	readonly items: readonly RunLogError[];
	/** How many error lines the output holds. */
	readonly total: number;
}

const ERROR_LEVELS = new Set(['error', 'fatal', 'panic']);

/** CSI and OSC escape sequences, and any other lone escape. */
const ANSI = /\x1b\[[0-?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b[@-_]/g;

/** `text` without ANSI escapes. */
export function stripAnsi(text: string): string {
	return text.replace(ANSI, '');
}

const timeOf = (v: unknown): number | undefined => {
	if (typeof v !== 'string' || v === '') {
		return undefined;
	}
	// `Date.parse` takes at most milliseconds: cut the fraction to three digits.
	const ms = Date.parse(v.replace(/(\.\d{3})\d+/, '$1'));
	return Number.isFinite(ms) ? ms : undefined;
};

const str = (v: unknown): string | undefined => (typeof v === 'string' && v !== '' ? v : v === undefined || v === null || v === '' ? undefined : JSON.stringify(v));

function withError(message: string, error: string | undefined): string {
	return error !== undefined && !message.includes(error) ? (message ? `${message}: ${error}` : error) : message;
}

/** One line as an error, or `undefined` when its level is not one of the three (or it has none). */
export function runLogErrorOf(raw: string): RunLogError | undefined {
	const line = stripAnsi(raw).trim();
	if (line === '') {
		return undefined;
	}
	if (line.startsWith('{')) {
		let v: unknown;
		try {
			v = JSON.parse(line);
		} catch {
			v = undefined;
		}
		if (v !== null && typeof v === 'object' && !Array.isArray(v)) {
			const o = v as Record<string, unknown>;
			if (typeof o.level !== 'string' || !ERROR_LEVELS.has(o.level.trim().toLowerCase())) {
				return undefined;
			}
			const time = timeOf(o.time ?? o.ts);
			const path = str(o.path) ?? str(o.label);
			return {
				...(time !== undefined ? { time } : {}), level: o.level.trim().toUpperCase(), ...(path !== undefined ? { path } : {}),
				message: withError(str(o.msg) ?? str(o.message) ?? '', str(o.error)),
			};
		}
	}
	if (!/(^|\s)level=/.test(line)) {
		return undefined;
	}
	const fields = parseLogfmt(line);
	const level = fields.get('level') ?? '';
	if (!ERROR_LEVELS.has(level.trim().toLowerCase())) {
		return undefined;
	}
	const time = timeOf(fields.get('time') ?? fields.get('ts'));
	const path = (fields.get('path') || undefined) ?? (fields.get('label') || undefined);
	return {
		...(time !== undefined ? { time } : {}), level: level.trim().toUpperCase(), ...(path !== undefined ? { path } : {}),
		message: withError(fields.get('msg') ?? fields.get('message') ?? '', fields.get('error') || undefined),
	};
}

/** Story 75: one line of a local run's log, parsed (any level) or raw. */
export interface RunLogLine {
	/** Milliseconds since the epoch, when the line has a time that parses. */
	readonly time?: number;
	/** As written, trimmed and upper-cased (`INFO`, `ERROR`, …); absent for a raw line. */
	readonly level?: string;
	/** The component path (`root.pipeline.processors.0`) or label the line names. */
	readonly path?: string;
	/** `msg`, else `message` (an `error` it does not hold added); a raw line's text. */
	readonly message: string;
	/** The line's other fields, in its order, each value as text. */
	readonly fields: readonly (readonly [string, string])[];
	/** Not a logfmt or JSON line with a level: `message` is its text. */
	readonly raw?: true;
}

/** The keys a parsed line's columns take: the first present of each group is left out of `fields`. */
const TIME_KEYS = ['time', 'ts'];
/** A component path as Redpanda Connect logs it (`root.pipeline.processors.0`), not a config file's. */
const COMPONENT_PATH = /^root(?:\.|\[|$)/;
const isComponentPath = (v: string | undefined): boolean => v !== undefined && COMPONENT_PATH.test(v);
const MESSAGE_KEYS = ['msg', 'message'];

/** The first of `keys` that `has` a non-empty value. */
const firstKey = (keys: readonly string[], value: (k: string) => string | undefined) => keys.find((k) => value(k) !== undefined);

/** Story 75: one line as a row: parsed when it is logfmt with `level=` or a JSON object with a string `level`, raw otherwise. */
export function runLogLineOf(raw: string): RunLogLine {
	const text = stripAnsi(raw).replace(/\r$/, '');
	const line = text.trim();
	const entries = (() => {
		if (line.startsWith('{')) {
			let v: unknown;
			try {
				v = JSON.parse(line);
			} catch {
				v = undefined;
			}
			if (v !== null && typeof v === 'object' && !Array.isArray(v)) {
				// A JSON object is never read as logfmt (as `runLogErrorOf`): without a string level it is raw.
				return typeof (v as Record<string, unknown>).level === 'string'
					? Object.entries(v as Record<string, unknown>).map(([k, val]) => [k, str(val)] as const) : undefined;
			}
		}
		if (!/(^|\s)level=/.test(line)) {
			return undefined;
		}
		return [...parseLogfmt(line)].map(([k, val]) => [k, val === '' ? undefined : val] as const);
	})();
	if (!entries) {
		return { message: text, fields: [], raw: true };
	}
	const values = new Map<string, string | undefined>();
	for (const [k, v] of entries) {
		if (!values.has(k)) {
			values.set(k, v);
		}
	}
	const value = (k: string) => values.get(k);
	const timeKey = firstKey(TIME_KEYS, value);
	// Story 75 (manual check): `path` is the component only when it is one (`root.input`); Redpanda Connect's
	// "Running main config from specified file" line has `path=<the config file>`, which stays a field.
	const pathKey = isComponentPath(value('path')) ? 'path' : value('label') !== undefined && value('label') !== '' ? 'label' : undefined;
	const messageKey = firstKey(MESSAGE_KEYS, value);
	const time = timeKey ? timeOf(value(timeKey)) : undefined;
	const path = pathKey ? value(pathKey) : undefined;
	const error = value('error');
	// The time stays a field when it does not parse (the row then shows when it arrived).
	const taken = new Set(['level', 'error', ...(time !== undefined && timeKey ? [timeKey] : []), ...(pathKey ? [pathKey] : []), ...(messageKey ? [messageKey] : [])]);
	const fields: (readonly [string, string])[] = [];
	const seen = new Set<string>();
	for (const [k, v] of entries) {
		if (taken.has(k) || seen.has(k)) {
			continue;
		}
		seen.add(k);
		fields.push([k, v ?? '']);
	}
	return {
		...(time !== undefined ? { time } : {}),
		level: (value('level') ?? '').trim().toUpperCase(),
		...(path !== undefined ? { path } : {}),
		message: withError(messageKey ? value(messageKey) ?? '' : '', error),
		fields,
	};
}

/** The error lines of `output`, newest first, at most `max` (see the header). */
export function runLogErrors(output: string, max: number): RunLogErrors {
	const found: RunLogError[] = [];
	for (const line of output.split(/\r?\n|\r/)) {
		const e = runLogErrorOf(line);
		if (e) {
			found.push(e);
		}
	}
	return { items: [...found].reverse().slice(0, Math.max(max, 0)), total: found.length };
}
