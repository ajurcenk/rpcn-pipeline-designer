// Design links (story 15): what `rpcn_check.py links <pipeline>` says about a pipeline's hand-off files
// (its design note, test report and change proposal), turned into the editor's lenses, hovers,
// diagnostics and the "In line with the design" verdict, exactly as rpcn-skills' integration doc
// (`docs/integrations/vscode-links-visualization.md`, pinned to 3b66fdb) maps them. The data shape is
// SCHEMA.md's `## links`. Nothing here reads or parses a hand-off file: everything comes from `data` (story 72: and
// Fix from the report's state, on with its items' count or off with why, which the adapter reads from the report).
// No `vscode` import.

import { countOf } from './textLines';
import { FIX_FROM_REPORT_LABEL } from '../shared/assistantProtocol';

export type LinkState = 'missing' | 'ready' | 'not_ready' | 'malformed';

export interface LinkError {
	readonly message: string;
	readonly line: number | null;
}

/** The fields every hand-off entry has. */
export interface LinkEntry {
	readonly file: string;
	readonly state: LinkState;
	readonly reasons: readonly string[];
	readonly error: LinkError | null;
	readonly check: unknown;
}

export interface Deviation {
	readonly section: string;
	readonly what: string;
	readonly why: string;
	readonly date: string;
	readonly resolved: string;
}

export interface DesignCheckRow {
	readonly section: string;
	readonly finding: string;
	readonly result: string;
}

export interface DesignEntry extends LinkEntry {
	readonly deviations: readonly Deviation[] | null;
	readonly open: number | null;
}

export interface TestReportEntry extends LinkEntry {
	readonly verdict: string | null;
	readonly pipeline_current: boolean;
	readonly design_check: readonly DesignCheckRow[] | null;
	readonly design_check_summary: string | null;
}

export interface ChangeEntry extends LinkEntry {
	readonly pipeline_current: boolean;
}

/** `links`'s `data` (exit 0). */
export interface LinksData {
	readonly pipeline: string;
	readonly name: string;
	readonly design: DesignEntry;
	readonly test_report: TestReportEntry;
	readonly change: ChangeEntry;
}

const STATES: readonly string[] = ['missing', 'ready', 'not_ready', 'malformed'];

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const strOrNull = (v: unknown): string | null => (typeof v === 'string' ? v : null);

function entryOf(v: unknown): LinkEntry | undefined {
	if (!isObject(v) || typeof v.file !== 'string' || typeof v.state !== 'string' || !STATES.includes(v.state)) {
		return undefined;
	}
	const error = isObject(v.error) && typeof v.error.message === 'string'
		? { message: v.error.message, line: typeof v.error.line === 'number' && Number.isInteger(v.error.line) ? v.error.line : null }
		: null;
	return {
		file: v.file,
		state: v.state as LinkState,
		reasons: Array.isArray(v.reasons) ? v.reasons.filter((r): r is string => typeof r === 'string') : [],
		error,
		check: v.check ?? null,
	};
}

function rows<T>(v: unknown, row: (r: Record<string, unknown>) => T): T[] | null {
	return Array.isArray(v) ? v.filter(isObject).map(row) : null;
}

/** The `data` of a `links` envelope (`schema` 1), checked against SCHEMA.md's shape; `undefined` when it is not that shape or schema. */
export function linksDataOf(envelope: unknown): LinksData | undefined {
	// Another `schema` is a contract this mapping does not know.
	if (!isObject(envelope) || envelope.schema !== 1 || !isObject(envelope.data)) {
		return undefined;
	}
	const d = envelope.data;
	const design = entryOf(d.design);
	const report = entryOf(d.test_report);
	const change = entryOf(d.change);
	if (typeof d.pipeline !== 'string' || typeof d.name !== 'string' || !design || !report || !change || !isObject(d.test_report) || !isObject(d.change) || !isObject(d.design)) {
		return undefined;
	}
	const deviations = rows(d.design.deviations, (r) => ({ section: str(r.section), what: str(r.what), why: str(r.why), date: str(r.date), resolved: str(r.resolved) }));
	const designCheck = rows(d.test_report.design_check, (r) => ({ section: str(r.section), finding: str(r.finding), result: str(r.result) }));
	return {
		pipeline: d.pipeline,
		name: d.name,
		design: {
			...design,
			deviations,
			open: typeof d.design.open === 'number' ? d.design.open : deviations === null ? null : deviations.filter(isOpen).length,
		},
		test_report: {
			...report,
			verdict: strOrNull(d.test_report.verdict),
			pipeline_current: d.test_report.pipeline_current === true,
			design_check: designCheck,
			design_check_summary: strOrNull(d.test_report.design_check_summary),
		},
		change: { ...change, pipeline_current: d.change.pipeline_current === true },
	};
}

/** A Deviations row the design still has open (`resolved: no`). */
const isOpen = (d: Deviation): boolean => d.resolved.trim().toLowerCase() === 'no';

export type LinkKind = 'design' | 'test' | 'change';

/** One line-1 lens: its title, and the file it opens (at a 1-based line, for a malformed file). Story 72: `fix`, Fix from the report on the pipeline (`file`). */
export interface LinkLens {
	readonly kind: LinkKind | 'inLine' | 'fix';
	readonly title: string;
	/** The hand-off file it opens (`undefined`: the summary lens, which opens nothing). */
	readonly file?: string;
	/** A malformed file's `error.line`. */
	readonly line?: number;
}

export interface LinkHover {
	readonly kind: LinkKind;
	/** The lens's title, as the hover's heading. */
	readonly title: string;
	readonly lines: readonly string[];
}

export interface LinkDiagnostic {
	readonly severity: 'warning' | 'information';
	readonly message: string;
}

export const READY_HOVER_LINE = 'Ready by its header; open decisions are the skills\' call.';
export const TEST_CHANGED_LINE = 'The pipeline changed since it was tested';
export const CHANGE_STALE_LINE = 'The proposal is stale: the pipeline changed since it was written';
export const TEST_CHANGED_DIAGNOSTIC = 'The pipeline changed since it was tested.';
export const IN_LINE_TITLE = 'In line with the design';

const openText = (n: number) => countOf(n, 'open deviation', 'open deviations');

const stateLabel = (state: LinkState): string => (state === 'not_ready' ? 'not ready' : state);

/** The design lens's title: `Design: <state>[ · N open deviation(s)]`; `undefined` for a missing note. */
function designTitle(e: DesignEntry): string | undefined {
	if (e.state === 'missing') {
		return undefined;
	}
	const open = e.open ?? 0;
	return `Design: ${stateLabel(e.state)}${e.state !== 'malformed' && open > 0 ? ` · ${openText(open)}` : ''}`;
}

/**
 * The test lens's title: `Test: <verdict> · current|changed since tested`. A report not ready for another
 * reason than the pipeline's change (its status, an input) is `Test: not ready`.
 */
function testTitle(e: TestReportEntry): string | undefined {
	switch (e.state) {
		case 'missing':
			return undefined;
		case 'malformed':
			return 'Test: malformed';
		case 'ready':
			return `Test: ${e.verdict ?? 'ready'} · ${e.pipeline_current ? 'current' : 'changed since tested'}`;
		default:
			return e.pipeline_current ? 'Test: not ready' : `Test: ${e.verdict ?? 'not ready'} · changed since tested`;
	}
}

/** The change lens's title: `Change: proposal ready|stale`. */
function changeTitle(e: ChangeEntry): string | undefined {
	switch (e.state) {
		case 'missing':
			return undefined;
		case 'malformed':
			return 'Change: malformed';
		case 'ready':
			return `Change: proposal ${e.pipeline_current ? 'ready' : 'stale'}`;
		default:
			return e.pipeline_current ? 'Change: not ready' : 'Change: proposal stale';
	}
}

const lensOf = (kind: LinkKind, e: LinkEntry, title: string | undefined): LinkLens[] => (title === undefined ? [] : [{
	kind,
	title,
	file: e.file,
	...(e.state === 'malformed' && typeof e.error?.line === 'number' ? { line: e.error.line } : {}),
}]);

/**
 * Story 72: Fix from the report on the pipeline's report, as the adapter decides it from the report on disk (the one
 * definition the assistant's card uses too; this module reads no file): on with its items' count, or off with why.
 */
export type LinkFix = { readonly kind: 'on'; readonly items: number } | { readonly kind: 'off'; readonly hint: string };

/** Story 72: the status pick's entry while the fix is off: "Fix from the report — <reason>". */
export function fixOffLabel(hint: string): string {
	return `${FIX_FROM_REPORT_LABEL} — ${hint}`;
}

/**
 * The line-1 lenses, in the order Design, Test, Change, then the summary (when in line). Story 72: with the fix on,
 * Fix from the report right after the Test lens (off: no lens).
 */
export function lensesOf(data: LinksData, fix?: LinkFix): LinkLens[] {
	const inLine = inLineOf(data);
	return [
		...lensOf('design', data.design, designTitle(data.design)),
		...lensOf('test', data.test_report, testTitle(data.test_report)),
		...(fix?.kind === 'on' ? [{ kind: 'fix' as const, title: FIX_FROM_REPORT_LABEL, file: data.pipeline }] : []),
		...lensOf('change', data.change, changeTitle(data.change)),
		...(inLine ? [{ kind: 'inLine' as const, title: inLine.title }] : []),
	];
}

/** A not-ready file's reasons; a malformed file's message and line. */
function stateLines(e: LinkEntry): string[] {
	if (e.state === 'not_ready') {
		return [...e.reasons];
	}
	if (e.state === 'malformed' && e.error) {
		return [typeof e.error.line === 'number' ? `${e.error.message} (line ${e.error.line})` : e.error.message];
	}
	return [];
}

/** The hovers, one per lens (the summary has none), in the lenses' order. */
export function hoverOf(data: LinksData): LinkHover[] {
	const out: LinkHover[] = [];
	const design = designTitle(data.design);
	if (design !== undefined) {
		const e = data.design;
		out.push({
			kind: 'design',
			title: design,
			lines: [
				...(e.state === 'ready' ? [READY_HOVER_LINE] : []),
				...stateLines(e),
				...(e.deviations ?? []).filter(isOpen).map((d) => `${d.section}: ${d.what} (${d.why}, ${d.date})`),
			],
		});
	}
	const test = testTitle(data.test_report);
	if (test !== undefined) {
		const e = data.test_report;
		out.push({
			kind: 'test',
			title: test,
			lines: [
				...stateLines(e),
				...(e.design_check ?? []).map((r) => `${r.section}: ${r.result} — ${r.finding}`),
				...(e.state !== 'malformed' && !e.pipeline_current ? [TEST_CHANGED_LINE] : []),
			],
		});
	}
	const change = changeTitle(data.change);
	if (change !== undefined) {
		const e = data.change;
		out.push({
			kind: 'change',
			title: change,
			lines: [...stateLines(e), ...(e.state !== 'malformed' && !e.pipeline_current ? [CHANGE_STALE_LINE] : [])],
		});
	}
	return out;
}

/**
 * The pipeline file's diagnostics (all at line 1): a Warning per Design check `mismatch` row, and an
 * Information when a report that was read (not missing, not malformed) is not current.
 */
export function diagnosticsOf(data: LinksData): LinkDiagnostic[] {
	const e = data.test_report;
	return [
		...(e.design_check ?? []).filter((r) => r.result === 'mismatch').map((r): LinkDiagnostic => ({ severity: 'warning', message: `Design check: ${r.section}: ${r.finding}` })),
		...(e.state !== 'missing' && e.state !== 'malformed' && !e.pipeline_current ? [{ severity: 'information' as const, message: TEST_CHANGED_DIAGNOSTIC }] : []),
	];
}

/**
 * "In line with the design": the note is ready, the report is ready, current and `pass`, and no Design
 * check row is a `mismatch`. Open deviations are allowed (the design accepted them) and counted.
 */
export function inLineOf(data: LinksData): { readonly open: number; readonly title: string } | undefined {
	const { design, test_report: report } = data;
	const inLine = design.state === 'ready'
		&& report.state === 'ready' && report.pipeline_current && report.verdict === 'pass'
		&& !(report.design_check ?? []).some((r) => r.result === 'mismatch');
	if (!inLine) {
		return undefined;
	}
	const open = design.open ?? 0;
	return { open, title: `${IN_LINE_TITLE}${open > 0 ? ` · ${openText(open)}` : ''}` };
}

/** The gutter mark on line 1: green in line, yellow something to look at, red a mismatch or a malformed file. */
export type LinkMark = 'inLine' | 'warn' | 'error';

/**
 * The gutter mark (8.15's manual check): none when all three files are missing; `error` for a Design check
 * `mismatch` row or any malformed file; `inLine` by `inLineOf` with no stale proposal; otherwise `warn` (a
 * stale report or proposal, open deviations short of in line, a file not ready, a note with no report, a failed report).
 */
export function markOf(data: LinksData): LinkMark | null {
	const entries = [data.design, data.test_report, data.change];
	if (entries.every((e) => e.state === 'missing')) {
		return null;
	}
	if (entries.some((e) => e.state === 'malformed') || (data.test_report.design_check ?? []).some((r) => r.result === 'mismatch')) {
		return 'error';
	}
	const staleChange = data.change.state !== 'missing' && !data.change.pipeline_current;
	return !staleChange && inLineOf(data) ? 'inLine' : 'warn';
}

/** The status bar item (8.15): its short text, and its tooltip's lines (`hoverOf`'s, each heading then its lines). */
export interface LinkStatus {
	readonly mark: LinkMark;
	readonly text: string;
	readonly lines: readonly string[];
}

/** Why the mark is what it is, in a word or two: `Design: in line`, `stale`, `mismatch`, `malformed`, …. */
function statusWord(data: LinksData, mark: LinkMark): string {
	const entries = [data.design, data.test_report, data.change];
	if (mark === 'inLine') {
		return 'in line';
	}
	if (mark === 'error') {
		return (data.test_report.design_check ?? []).some((r) => r.result === 'mismatch') ? 'mismatch' : 'malformed';
	}
	const report = data.test_report;
	if ((report.state !== 'missing' && !report.pipeline_current) || (data.change.state !== 'missing' && !data.change.pipeline_current)) {
		return 'stale';
	}
	if (entries.some((e) => e.state === 'not_ready')) {
		return 'not ready';
	}
	if (report.state === 'missing') {
		return 'not tested';
	}
	return report.verdict === 'fail' ? 'test failed' : 'not in line';
}

/** The status bar item's text and tooltip lines; `undefined` when there is no mark. */
export function statusOf(data: LinksData): LinkStatus | undefined {
	const mark = markOf(data);
	if (!mark) {
		return undefined;
	}
	const inLine = inLineOf(data);
	return {
		mark,
		text: `Design: ${statusWord(data, mark)}`,
		lines: [...(mark === 'inLine' && inLine ? [inLine.title] : []), ...hoverOf(data).flatMap((h) => [h.title, ...h.lines.map((l) => `  ${l}`)])],
	};
}

/** One quick pick entry: a hand-off file that is there, with its state. Story 72: or (`fix`) Fix from the report on the pipeline (`file`). */
export interface LinkPick {
	readonly label: string;
	readonly description: string;
	readonly file: string;
	/** A malformed file's `error.line`. */
	readonly line?: number;
	/** Story 72: the entry runs Fix from the report on `file`, the pipeline, instead of opening it. */
	readonly fix?: true;
	/** Story 72: the entry of a fix that is off: choosing it shows this reason. */
	readonly fixOff?: string;
}

/**
 * The quick pick's entries: the note, the report and the proposal that are there, in that order. Story 72: with the
 * fix on, Fix from the report right after the report; off, "Fix from the report — <reason>" there instead.
 */
export function pickItemsOf(data: LinksData, fix?: LinkFix): LinkPick[] {
	const items: [string, LinkEntry][] = [['Design note', data.design], ['Test report', data.test_report], ['Change proposal', data.change]];
	const files = items.filter(([, e]) => e.state !== 'missing').map(([label, e]): LinkPick => ({
		label,
		description: stateLabel(e.state),
		file: e.file,
		...(e.state === 'malformed' && typeof e.error?.line === 'number' ? { line: e.error.line } : {}),
	}));
	if (fix) {
		const at = files.findIndex((p) => p.label === 'Test report') + 1;
		files.splice(at, 0, fix.kind === 'on'
			? { label: FIX_FROM_REPORT_LABEL, description: countOf(fix.items, 'proposed change', 'proposed changes'), file: data.pipeline, fix: true }
			: { label: fixOffLabel(fix.hint), description: 'off', file: data.pipeline, fixOff: fix.hint });
	}
	return files;
}

/** The hand-off suffixes, in `links`'s order. */
export const HANDOFF_SUFFIXES = ['.design.md', '.test-report.md', '.change.md'] as const;

/** A hand-off file's `<dir>/<name>` (its path without the suffix); `undefined` for any other file. */
export function handoffStem(file: string): string | undefined {
	const suffix = HANDOFF_SUFFIXES.find((s) => file.endsWith(s));
	const stem = suffix ? file.slice(0, -suffix.length) : undefined;
	return stem && !/[\\/]$/.test(stem) ? stem : undefined;
}
