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
