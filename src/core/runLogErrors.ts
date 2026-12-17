// Pure: the error lines of a local run's output (story 8.18, the assistant's `log_errors` on a file). The
// run's terminal transcript (`RunController.outputOf`, its last 64 KiB, raw stdout and stderr) is read line
// by line, ANSI escapes stripped; a line counts when its level is `error`, `fatal` or `panic`, case
// ignored: logfmt's `level=` (Redpanda Connect's default format) or a JSON line's `"level"`. Each is read as
// its time (`time`, when it parses), its level, its component path (`path`, else `label`) and its message
// (`msg`, else `message`; an `error` field the message does not hold is added). Newest first (the last line
// written first), at most `max`. No masking here: the caller masks every text.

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
