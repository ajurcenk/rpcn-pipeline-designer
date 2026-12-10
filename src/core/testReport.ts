// Story 9 (the Test hand-off): what the assistant view reads of an `rpcn-test` report, `<name>.test-report.md`
// (`test-report@1`/`@2`, the skill's `references/test-report-format.md`): its header `status`, the verdict
// (the `**Verdict:** pass` or `fail` line of `## Summary`), and how many items its `## Proposed changes`
// section numbers (each item a title line `1. …`, its `Cause:` line and a `diff` block; `None.`: none).
// Epic 9, story 2: the Summary's unit-test result (its `Unit tests: <p> passed, <f> failed` or `Unit tests: not run` line).
// Fenced blocks are skipped (a diff's lines never count as items or headings). The one parser of the report
// (the turn's report card, the stage strip's Test ✓). Pure, no `vscode`.

import { designNoteStatus } from './designNote';

export type TestVerdict = 'pass' | 'fail';

/** Epic 9, story 2: the Summary's unit-test result: how many cases passed and failed, or `not run`. */
export type UnitTestsResult = { readonly passed: number; readonly failed: number } | 'not run';

export interface TestReportSummary {
	/** The header's `status` (`null`: none). */
	readonly status: string | null;
	/** The Summary's verdict (`null`: no `**Verdict:**` line of `pass` or `fail`). */
	readonly verdict: TestVerdict | null;
	/** The numbered items under Proposed changes that rpcn-author would apply (0: `None.`, no such section, or only `(applied by rpcn-test)` items). */
	readonly proposedChanges: number;
	/** Epic 9, story 2: the Summary's `Unit tests:` line (absent: no such line, or one of another shape). */
	readonly unitTests?: UnitTestsResult;
}

/** Whether a file name is a test report's (`orders.test-report.md`). */
export function isTestReport(fileName: string): boolean {
	return /^.+\.test-report\.md$/.test(fileName);
}

/** The body of a report without its frontmatter (only a closed `---` block at the very start counts). */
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

/** The lines of the `## <heading>` section (an optional `N.` before its name), fenced blocks left out; `undefined`: no such section. */
function section(lines: readonly string[], heading: RegExp): string[] | undefined {
	let out: string[] | undefined;
	let fence = false;
	for (const line of lines) {
		const trimmed = line.trim();
		if (/^(```|~~~)/.test(trimmed)) {
			fence = !fence;
			continue;
		}
		if (fence) {
			continue;
		}
		if (/^#{1,2}\s/.test(trimmed)) {
			if (out) {
				break;
			}
			const m = /^##\s+(?:\d+\.\s*)?(.*?)\s*#*\s*$/.exec(trimmed);
			if (m && heading.test(m[1])) {
				out = [];
			}
			continue;
		}
		out?.push(line);
	}
	return out;
}

/** How an item rpcn-test already applied to its own file ends its title (`test-report-format.md` §7): nothing left for rpcn-author. */
const APPLIED = /\(applied by rpcn-test\)[.:]?\s*$/i;

/** Each numbered item's title: its `N.` line and the lines after it, up to a blank line, its `Cause:` line or the next item. */
function itemTitles(lines: readonly string[]): string[] {
	const out: string[] = [];
	let open = false;
	for (const line of lines) {
		const item = /^\d+\.\s+(\S.*)$/.exec(line);
		if (item) {
			out.push(item[1].trim());
			open = true;
		} else if (open && line.trim() !== '' && !/^cause:/i.test(line.trim())) {
			out[out.length - 1] += ` ${line.trim()}`;
		} else {
			open = false;
		}
	}
	return out;
}

/** The report's status, verdict and number of proposed changes (story 9: not those rpcn-test already applied to its own files). */
export function testReportOf(text: string): TestReportSummary {
	const body = bodyOf(text);
	const summary = section(body, /^summary$/i) ?? [];
	let verdict: TestVerdict | null = null;
	for (const line of summary) {
		const m = /^\s*\*\*Verdict:\*\*\s*`?(pass|fail)`?\s*\.?\s*$/i.exec(line);
		if (m) {
			verdict = m[1].toLowerCase() as TestVerdict;
			break;
		}
	}
	const proposedChanges = itemTitles(section(body, /^proposed changes$/i) ?? []).filter((t) => !APPLIED.test(t)).length;
	const unitTests = unitTestsOf(summary);
	return { status: designNoteStatus(text), verdict, proposedChanges, ...(unitTests !== undefined ? { unitTests } : {}) };
}

/** Epic 9, story 2: the first `Unit tests:` line of the Summary (a `- ` bullet or not, its value maybe in backticks). */
function unitTestsOf(summary: readonly string[]): UnitTestsResult | undefined {
	for (const line of summary) {
		const m = /^\s*(?:[-*]\s+)?unit tests:\s*`?(.*?)`?\s*\.?\s*$/i.exec(line);
		if (!m) {
			continue;
		}
		if (/^not run$/i.test(m[1])) {
			return 'not run';
		}
		const counts = /^(\d+) passed, (\d+) failed$/i.exec(m[1]);
		return counts ? { passed: Number(counts[1]), failed: Number(counts[2]) } : undefined;
	}
	return undefined;
}
