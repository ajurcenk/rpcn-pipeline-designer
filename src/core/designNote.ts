// The design note's handoff header (story 8.1, AD-26 "stage from files"): the `status` of a
// `<name>.design.md` note's frontmatter, read from the text on disk. Ported from spike 65's status
// parse; only the `---` block at the very start counts. Pure.

/** Whether a file name is a design note's. */
export function isDesignNote(fileName: string): boolean {
	return /\.design\.md$/.test(fileName);
}

/** The frontmatter `status` of a note (quotes and a trailing comment dropped); `null` when it has none. */
export function designNoteStatus(text: string): string | null {
	const lines = text.replace(/^﻿/, '').split(/\r?\n/);
	if (lines[0]?.trim() !== '---') {
		return null;
	}
	// Review 19: a frontmatter that never closes is not one.
	const end = lines.findIndex((l, i) => i > 0 && l.trim() === '---');
	if (end < 0) {
		return null;
	}
	for (let i = 1; i < end; i++) {
		const m = /^status:\s*(.*)$/.exec(lines[i]);
		if (m) {
			const raw = m[1].trim();
			// A quoted value keeps a `#` inside its quotes; an unquoted one ends at a ` #` comment.
			const quoted = /^(['"])(.*?)\1(\s+#.*)?$/.exec(raw);
			const value = (quoted ? quoted[2] : raw.replace(/\s+#.*$/, '')).trim();
			return value === '' ? null : value;
		}
	}
	return null;
}

/**
 * Story 6 (the Design stage, complete): one open decision of a note's Open decisions section (section 10),
 * as `design-format.md` and `note-writing.md` write it: `[blocking] <the question>.` or
 * `[non-blocking] <the question>? Picked: <the pick>.` (`pick` `null`: none given).
 */
export interface OpenDecision {
	readonly blocking: boolean;
	readonly text: string;
	readonly pick: string | null;
}

const OPEN_DECISIONS_HEADING = /^##\s+(?:\d+\.\s*)?Open decisions\s*#*\s*$/i;
const DECISION_TAG = /^\[(blocking|non-blocking)\]\s*(.*)$/i;

/** The body of a note without its frontmatter (only a closed `---` block at the very start counts). */
function bodyOf(text: string): string[] {
	const lines = text.replace(/^﻿/, '').split(/\r?\n/);
	if (lines[0]?.trim() === '---') {
		const end = lines.findIndex((l, i) => i > 0 && l.trim() === '---');
		if (end > 0) {
			return lines.slice(end + 1);
		}
	}
	return lines;
}

/**
 * Story 6: the note's open decisions, in the note's order, from the bullets of its `## Open decisions`
 * section (a bullet's indented continuation lines joined to it). A bullet with neither tag, `None.`, or no
 * such section: none. The single parser of the decisions: the view's preview card and its Build rule. Pure.
 */
export function openDecisions(text: string): OpenDecision[] {
	const lines = bodyOf(text);
	const start = lines.findIndex((l) => OPEN_DECISIONS_HEADING.test(l.trim()));
	if (start < 0) {
		return [];
	}
	const bullets: string[] = [];
	let fence = false;
	for (const line of lines.slice(start + 1)) {
		const trimmed = line.trim();
		if (/^(```|~~~)/.test(trimmed)) {
			fence = !fence;
			continue;
		}
		if (fence) {
			continue;
		}
		if (/^#{1,2}\s/.test(trimmed)) {
			break;
		}
		const bullet = /^ ?[-*+]\s+(.*)$/.exec(line);
		if (bullet) {
			bullets.push(bullet[1].trim());
		} else if (trimmed !== '' && bullets.length > 0 && /^\s/.test(line)) {
			bullets[bullets.length - 1] += ` ${trimmed}`;
		}
	}
	const out: OpenDecision[] = [];
	for (const b of bullets) {
		const tag = DECISION_TAG.exec(b);
		if (!tag) {
			continue;
		}
		const blocking = tag[1].toLowerCase() === 'blocking';
		const rest = tag[2].trim();
		const picked = blocking ? null : /^(.*?)\s*Picked:\s*(.*)$/i.exec(rest);
		const question = (picked ? picked[1] : rest).trim();
		const pick = picked ? picked[2].trim().replace(/\.$/, '').trim() : '';
		const textOf = blocking ? question.replace(/\.$/, '').trim() : question;
		if (textOf !== '') {
			out.push({ blocking, text: textOf, pick: pick === '' ? null : pick });
		}
	}
	return out;
}

/** Story 6: whether a note holds a `[blocking]` open decision (Build stays off while it does). */
export function hasBlockingDecision(text: string): boolean {
	return openDecisions(text).some((d) => d.blocking);
}

/**
 * Story 8.7 (the Author stage): one row of a note's Deviations table (section 11), as `design-format.md`
 * names its five columns: the section departed from, what the pipeline does instead, why, the date it was
 * added, and whether Design has absorbed it (`no` when added).
 */
export interface DeviationRow {
	readonly section: string;
	readonly what: string;
	readonly why: string;
	readonly date: string;
	readonly resolved: string;
}

const DEVIATIONS_HEADING = /^##\s+(?:\d+\.\s*)?Deviations\s*#*\s*$/i;
const DEVIATION_COLUMNS = ['section', 'what', 'why', 'date', 'resolved'] as const;

/** A Markdown table line's cells (the outer pipes dropped, each cell trimmed; `\|` kept as a pipe). */
function cellsOf(line: string): string[] {
	const inner = line.trim().replace(/^\|/, '').replace(/(?<!\\)\|$/, '');
	return inner.split(/(?<!\\)\|/).map((c) => c.replace(/\\\|/g, '|').trim());
}

/**
 * Story 8.7: the rows of the note's `## Deviations` table, in the note's order: the first table under the
 * heading (before the next heading), its columns found by the header row's names (`section`, `what`,
 * `why`, `date`, `resolved`; in that order when the header names none of them). The separator row and
 * blank rows are skipped. No section or no table: none. The single parser of the rows (the Author turn's
 * note card). Pure.
 */
export function deviations(text: string): DeviationRow[] {
	const lines = bodyOf(text);
	const start = lines.findIndex((l) => DEVIATIONS_HEADING.test(l.trim()));
	if (start < 0) {
		return [];
	}
	const rows: string[][] = [];
	let header: string[] | undefined;
	let fence = false;
	for (const line of lines.slice(start + 1)) {
		const trimmed = line.trim();
		if (/^(```|~~~)/.test(trimmed)) {
			fence = !fence;
			continue;
		}
		if (fence) {
			continue;
		}
		if (/^#{1,2}\s/.test(trimmed)) {
			break;
		}
		if (!trimmed.startsWith('|')) {
			if (header && trimmed !== '') {
				// The table ended.
				break;
			}
			continue;
		}
		const cells = cellsOf(trimmed);
		if (!header) {
			header = cells.map((c) => c.toLowerCase());
			continue;
		}
		if (cells.every((c) => /^:?-+:?$/.test(c))) {
			continue;
		}
		rows.push(cells);
	}
	if (!header) {
		return [];
	}
	const named = DEVIATION_COLUMNS.map((c) => header.indexOf(c));
	const at = named.every((i) => i < 0) ? DEVIATION_COLUMNS.map((_, i) => i) : named;
	return rows.filter((r) => r.some((c) => c !== '')).map((r) => {
		const cell = (i: number) => (at[i] >= 0 ? r[at[i]] ?? '' : '');
		return { section: cell(0), what: cell(1), why: cell(2), date: cell(3), resolved: cell(4) };
	});
}

/** Story 8.7: the rows of `after` that `before` did not hold (each row counted once per copy), in `after`'s order. */
export function addedDeviations(before: string | null, after: string): DeviationRow[] {
	const key = (r: DeviationRow) => JSON.stringify([r.section, r.what, r.why, r.date, r.resolved]);
	const seen = new Map<string, number>();
	for (const r of before === null ? [] : deviations(before)) {
		seen.set(key(r), (seen.get(key(r)) ?? 0) + 1);
	}
	return deviations(after).filter((r) => {
		const n = seen.get(key(r)) ?? 0;
		if (n > 0) {
			seen.set(key(r), n - 1);
			return false;
		}
		return true;
	});
}
