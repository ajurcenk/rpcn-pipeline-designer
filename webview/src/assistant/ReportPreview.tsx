// Story 9 (the Test hand-off): a test turn's report card, under its reply: the report's file name (a click
// opens it), its verdict badge (pass in the pass colour, fail in the error colour, unknown muted), its header
// status, and "N proposed changes in the report" or "No changes proposed" (items `(applied by rpcn-test)` not
// counted: nothing left for rpcn-author). Story 72: the turn's Fix from the report action, when the host offers it (a
// failed report; off, its hint as the tooltip and a line under it): a click asks the host, which picks the items and runs
// rpcn-author's change mode (each hunk its own diff card). No diff is ever applied from here. Every
// text comes masked from the host. Theme colours only. Epic 9, story 2: the Summary's unit-test line ("Unit tests: 3
// passed, 0 failed · p_benthos_test.yaml", "Unit tests: not run"), when it has one.

import {
	OPEN_REPORT_ACTION, proposedChangesText, VERDICT_FAIL_TEXT, VERDICT_PASS_TEXT, VERDICT_UNKNOWN_TEXT, type AssistantActionView, type AssistantReportPreviewView, type AssistantWebviewMessage,
} from '../../../src/shared/assistantProtocol';

/** The verdict badge's text. */
export function verdictText(verdict: AssistantReportPreviewView['verdict']): string {
	return verdict === 'pass' ? VERDICT_PASS_TEXT : verdict === 'fail' ? VERDICT_FAIL_TEXT : VERDICT_UNKNOWN_TEXT;
}

export function ReportPreview({ turn, preview, post, fix }: {
	readonly turn: string;
	readonly preview: AssistantReportPreviewView;
	readonly post: (m: AssistantWebviewMessage) => void;
	/** Story 72: the turn's Fix from the report action (absent: not offered). */
	readonly fix?: AssistantActionView;
}) {
	return (
		<section className="rpcn-assistant-note-card rpcn-assistant-report-card" aria-label={`Test report ${preview.file}`}>
			<p className="rpcn-assistant-note-card-head">
				<button type="button" className="rpcn-assistant-note-card-file" title={`Open ${preview.file}`} onClick={() => post({ type: 'turnAction', turn, action: OPEN_REPORT_ACTION })}>
					{preview.file}
				</button>
				<span className={`rpcn-assistant-verdict rpcn-assistant-verdict-${preview.verdict ?? 'unknown'}`} role="status">{verdictText(preview.verdict)}</span>
				{preview.status !== null ? <span className="rpcn-assistant-report-status">{preview.status}</span> : null}
			</p>
			{preview.unitTests !== undefined ? <p className="rpcn-assistant-report-unit-tests">{preview.unitTests}</p> : null}
			<p className="rpcn-assistant-report-changes">{proposedChangesText(preview.proposedChanges)}</p>
			{fix ? (
				<p className="rpcn-assistant-report-apply">
					<button
						type="button"
						className="rpcn-assistant-secondary rpcn-assistant-report-fix"
						disabled={!fix.enabled}
						title={fix.hint ?? undefined}
						aria-description={fix.hint ?? undefined}
						onClick={() => post({ type: 'turnAction', turn, action: fix.id })}
					>
						{fix.label}
					</button>
					{!fix.enabled && fix.hint ? <span className="rpcn-assistant-report-fix-hint">{fix.hint}</span> : null}
				</p>
			) : null}
		</section>
	);
}
