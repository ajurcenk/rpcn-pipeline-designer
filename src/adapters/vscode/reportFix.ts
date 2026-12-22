// Story 72 (Fix from the report): whether a pipeline's `<name>.test-report.md` can be fixed from, read from disk.
// It is offered (on) only when the report is `status: ready` with the verdict `fail`, has at least one Proposed
// changes item rpcn-author would apply (not `(applied by rpcn-test)`), and is current: the sha256 of every header
// `inputs` file (relative to the report's folder) matches the bytes on disk now, as `rpcn_check.py`'s `sha256_file`
// hashes them. A report whose Summary verdict is not `fail` (a pass, none), or no report, offers nothing. Otherwise
// it is off with why (not ready, no proposed changes, a report that records no inputs, or the pipeline changed since
// it was tested, and to test it again: so after a partial fix, Test again before the next item). The report card, the design-links lens and status pick, and the
// fix run itself all ask here (one definition). The answer is kept per report until the report or one of its inputs
// changes on disk (their mtimes and sizes), so a view build does not hash files again. No `vscode` import.

import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import { TEST_CHANGED_LINE } from '../../core/designLinks';
import { isTestFile } from '../../core/testCases';
import { proposedChangeItems, reportInputs, testReportOf, type ProposedChangeItem } from '../../core/testReport';
import { NO_PROPOSED_CHANGES_HINT, NO_REPORT_INPUTS_HINT, NOT_FAILED_REPORT_HINT } from '../../shared/assistantProtocol';

/** Story 72: why the fix is off on a stale report (after a partial fix too): test the pipeline again first. */
export const REPORT_STALE_HINT = `${TEST_CHANGED_LINE}: test it again (Test again or /test), then fix from the new report`;

export type ReportFix =
	| { readonly kind: 'none' }
	| { readonly kind: 'off'; readonly hint: string }
	| { readonly kind: 'on'; readonly items: readonly ProposedChangeItem[]; readonly pipeline: string };

function readText(file: string): string | null {
	try {
		return fs.readFileSync(file, 'utf8');
	} catch {
		return null;
	}
}

/** A file's sha256 (hex) over its raw bytes; `null`: no such file. */
export function sha256Of(file: string): string | null {
	try {
		return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
	} catch {
		return null;
	}
}

/** Whether every header input of the report `text` (at `report`) is on disk with the recorded sha256 (none: not current). */
export function reportIsCurrent(report: string, text: string): boolean {
	const inputs = reportInputs(text);
	const dir = path.dirname(report);
	return inputs.length > 0 && inputs.every((i) => sha256Of(path.resolve(dir, i.file)) === i.sha256.toLowerCase());
}

/**
 * The report's pipeline: `<stem>.yaml`/`.yml` beside it when one exists (the naming rule), else its first input that is
 * a `.yaml`/`.yml` but no resources or test file, else `<stem>.yaml`.
 */
export function pipelineOfReport(report: string, text: string): string {
	const dir = path.dirname(report);
	const base = path.join(dir, path.basename(report).replace(/\.test-report\.md$/, ''));
	const beside = [`${base}.yaml`, `${base}.yml`].find((f) => fs.existsSync(f));
	if (beside) {
		return beside;
	}
	const input = reportInputs(text).map((i) => path.resolve(dir, i.file))
		.find((f) => /\.ya?ml$/.test(f) && !/\.resources\.ya?ml$/.test(f) && !isTestFile(f));
	return input ?? `${base}.yaml`;
}

/** A file's change stamp (its mtime in ns and its size; `''`: no such file). */
function stampOf(file: string): string {
	try {
		const st = fs.statSync(file, { bigint: true });
		return `${st.mtimeNs}:${st.size}`;
	} catch {
		return '';
	}
}

/** The last answer per report, with the stamps of the report and of its inputs it was read at. */
const cache = new Map<string, { readonly report: string; readonly text: string | null; readonly inputs: string; readonly fix: ReportFix }>();

/** The stamps of the report `text`'s inputs (at `report`), joined. */
function inputStamps(report: string, text: string | null): string {
	const dir = path.dirname(report);
	return text === null ? '' : reportInputs(text).map((i) => stampOf(path.resolve(dir, i.file))).join('|');
}

/** Whether Fix from the report is offered on `report` (absolute), and its items and pipeline when it is on. */
export function reportFixOf(report: string | undefined): ReportFix {
	if (!report) {
		return { kind: 'none' };
	}
	const stamp = stampOf(report);
	const kept = cache.get(report);
	const text = kept && kept.report === stamp ? kept.text : readText(report);
	const inputs = inputStamps(report, text);
	if (kept && kept.report === stamp && kept.inputs === inputs) {
		return kept.fix;
	}
	const fix = computeFix(report, text);
	cache.set(report, { report: stamp, text, inputs, fix });
	return fix;
}

function computeFix(report: string, text: string | null): ReportFix {
	if (text === null) {
		return { kind: 'none' };
	}
	const summary = testReportOf(text);
	// Only a failed report has a fix to offer: a pass, or no Summary verdict, offers nothing.
	if (summary.verdict !== 'fail') {
		return { kind: 'none' };
	}
	if (summary.status !== 'ready') {
		return { kind: 'off', hint: NOT_FAILED_REPORT_HINT };
	}
	const items = proposedChangeItems(text);
	if (items.length === 0) {
		return { kind: 'off', hint: NO_PROPOSED_CHANGES_HINT };
	}
	if (reportInputs(text).length === 0) {
		return { kind: 'off', hint: NO_REPORT_INPUTS_HINT };
	}
	if (!reportIsCurrent(report, text)) {
		return { kind: 'off', hint: REPORT_STALE_HINT };
	}
	return { kind: 'on', items, pipeline: pipelineOfReport(report, text) };
}
