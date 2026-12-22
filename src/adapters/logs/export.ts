// Export… (ticket 6.8, board 3): the records the Pipeline Logs panel shows, as JSON lines: pure. Each
// line is a shown row's value as shown: the JSON object of `row.json` on one line (already masked,
// `license_org` left out, `pipeline_id` kept; not masked again here), or, for a value that is not a JSON
// object, `{"time":"<ISO time>","message":"<its text>"}` (its text already masked). No Kafka partition or
// offset is added. Bug 51: a JSON object with no `time` field gets its record's Kafka timestamp as `time`
// (first; left out when that timestamp is not a valid time), and the message after the save names the
// filter the rows were kept with. Story 79: a local run's shown lines are exported too (`localExportLine`:
// each built from its masked row, never by parsing the line again), and the messages take a noun ("line").
// No `vscode` import.

import type { LogRow } from '../../shared/logsProtocol';
import { countText, fileStamp } from '../../shared/logsText';

/** `ms` as an ISO time; `undefined` for a time a `Date` cannot hold (never throws). */
function isoTime(ms: number): string | undefined {
	const d = new Date(ms);
	return Number.isFinite(d.getTime()) ? d.toISOString() : undefined;
}

/** One shown row as a line of the export (no line break); `kafkaTime` is its record's timestamp (default: the row's time). */
export function exportLine(row: LogRow, kafkaTime: number = row.time): string {
	if (row.json !== undefined) {
		const value: unknown = JSON.parse(row.json);
		const time = isoTime(kafkaTime);
		if (time !== undefined && value !== null && typeof value === 'object' && !Array.isArray(value) && !Object.prototype.hasOwnProperty.call(value, 'time')) {
			return JSON.stringify({ time, ...value });
		}
		return JSON.stringify(value);
	}
	const time = isoTime(row.time);
	return JSON.stringify(time === undefined ? { message: row.message } : { time, message: row.message });
}

/**
 * Story 79: one shown row of a local run's log as a line of the export: `{time, level, message, path?,
 * ...fields}` from the masked row (`path`: its component path, when it has one; a label in the Component
 * column is `label`; a field never replaces one of
 * those keys, nor an earlier field of the same name); a raw row is `{time, message}`. `time` is left out
 * when it is not a valid time.
 */
export function localExportLine(row: LogRow): string {
	const time = isoTime(row.time);
	const value: Record<string, string> = time === undefined ? {} : { time };
	if (!row.raw) {
		value.level = row.level;
	}
	value.message = row.message;
	if (row.raw) {
		return JSON.stringify(value);
	}
	if (row.instance !== '') {
		// The Component column: a component path (`root.output`) as `path`, else the line's label.
		value[/^root(?:\.|\[|$)/.test(row.instance) ? 'path' : 'label'] = row.instance;
	}
	for (const [k, v] of row.fields) {
		if (!Object.prototype.hasOwnProperty.call(value, k)) {
			value[k] = v;
		}
	}
	return JSON.stringify(value);
}

/** Story 79: the export's text of a local run's shown rows, oldest first, each line ending in a line break. */
export function localExportText(rows: readonly LogRow[]): string {
	return rows.map((r) => `${localExportLine(r)}\n`).join('');
}

/**
 * The export's text: a line per row, in the order given (oldest first), each ending in a line break;
 * `kafkaTimes[i]` is row i's record timestamp.
 */
export function exportText(rows: readonly LogRow[], kafkaTimes?: readonly number[]): string {
	return rows.map((r, i) => `${exportLine(r, kafkaTimes?.[i])}\n`).join('');
}

/**
 * The save dialog's file name: `<pipeline>-<yyyymmdd-hhmm>.jsonl` in local time, the pipeline's name
 * with every character a file name may not hold (and spaces) as `-`.
 */
export function exportFileName(pipeline: string, now: number): string {
	const name = pipeline.replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^[-.]+|-+$/g, '') || 'pipeline';
	return `${name}-${fileStamp(now)}.jsonl`;
}

/**
 * After the save: "Exported N records to <file name>.", with a filter on "Exported N records matching
 * the filter (levels Warn; search "secret") to <file name>." (bug 51: `filter`, the filter's words), and
 * how many were left out for the cap ("1,000 older records were left out for the 5,000-record limit.";
 * bug 51: "records", not "older records", when `inGaps` of them sit between the rows exported).
 */
export function exportedMessage(
	count: number, fileName: string, leftOut: number, newerDropped: number, cap: number, filter = '', inGaps = 0, noun: 'record' | 'line' = 'record',
): string {
	const limit = `${cap.toLocaleString('en-US')}-${noun} limit`;
	const parts = [filter === '' ? `Exported ${countText(count, noun)} to ${fileName}.` : `Exported ${countText(count, noun)} matching the filter (${filter}) to ${fileName}.`];
	if (leftOut > 0) {
		const older = inGaps > 0 ? '' : 'older ';
		parts.push(`${countText(leftOut, `${older}${noun} was`, `${older}${noun}s were`)} left out for the ${limit}.`);
	}
	if (newerDropped > 0) {
		parts.push(`${countText(newerDropped, `newer ${noun} was`, `newer ${noun}s were`)} dropped for the ${limit}.`);
	}
	return parts.join(' ');
}

/** "Could not export the records: " (story 79: "the lines" for a local run). */
export function exportFailedPrefix(noun: 'record' | 'line' = 'record'): string {
	return `Could not export the ${noun}s: `;
}

export const EXPORT_FAILED_PREFIX = exportFailedPrefix();
