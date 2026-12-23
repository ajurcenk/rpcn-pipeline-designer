// Story 81: a turn as posted (split out of `assistantView.ts`; story 8.12 and every story since that adds a card, a
// chip or an action): the masked view of a turn, kept on the turn (`t.view`) until it changes, plus what is always as
// of now: its times (manual check 4), its open approvals (story 8.5) and the live Test the pipeline, Write unit tests
// and Show in Testing view actions. It owns no state; the view's `state()` calls it for each turn.

import * as path from 'path';
import {
	ADD_TEST_SAMPLES_ACTION, ADD_TEST_SAMPLES_LABEL, capDetail, capQa, COMMAND_HINTS, existingTestsText, FIX_FROM_REPORT_ACTION, FIX_FROM_REPORT_LABEL, MAX_DECISIONS, MAX_DEVIATIONS,
	NO_NOTE_BUILD_HINT, OPEN_GRAPH_ACTION, OPEN_GRAPH_LABEL, OPEN_NOTE_ACTION, OPEN_NOTE_LABEL, OPEN_PIPELINE_ACTION, OPEN_PIPELINE_LABEL, OPEN_REPORT_ACTION, OPEN_REPORT_LABEL,
	PIPELINE_EXISTS_BUILD_HINT, SHOW_IN_TESTING_ACTION, SHOW_IN_TESTING_LABEL, SHOW_PROBLEMS_ACTION, SHOW_PROBLEMS_LABEL, TEST_AGAIN_LABEL, TEST_PIPELINE_ACTION, TEST_PIPELINE_LABEL, UPDATE_NOTE_LABEL,
	unitTestsText, updateNoteRequest, WRITE_UNIT_TESTS_ACTION, WRITE_UNIT_TESTS_LABEL,
	type AssistantActionView, type AssistantChipView, type AssistantNotePreviewView, type AssistantReportPreviewView, type AssistantTurnView,
} from '../../../shared/assistantProtocol';
import { testFileOf } from '../../../core/testCases';
import { relativePosix } from '../../assistant/rules';
import { reportFixOf } from '../reportFix';
import { previousCopy, turnPipeline } from './turns';
import { buildHintOf, existingTestFile, existingTestsHint, hasTestSamples, isTestCommand, pipelineExistsForBuild, pipelineOfNote } from './viewFiles';
import type { Turn, ViewContext } from './viewTypes';

/** Manual check 4: the turn's wall time and its time waiting on the user, as of `now()` (its end, once it ended). */
export function times(t: Turn, now: () => number): { readonly elapsedMs: number; readonly waitingMs: number } {
	const at = t.endedAt ?? now();
	const waiting = t.waitedMs + (t.waitingSince !== undefined ? at - t.waitingSince : 0);
	return { elapsedMs: Math.max(0, Math.round(at - t.startedAt)), waitingMs: Math.max(0, Math.round(waiting)) };
}

/** Story 72: Fix from the report on `report` (absolute): `reportFixOf`, and off when its pipeline is not in the folder (`testHintOf`). */
export function fixOf(report: string | undefined, testHintOf: (pipeline: string | undefined) => string | null): ReturnType<typeof reportFixOf> {
	const fix = reportFixOf(report);
	if (fix.kind !== 'on') {
		return fix;
	}
	const hint = testHintOf(fix.pipeline);
	return hint === null ? fix : { kind: 'off', hint };
}

export class TurnView {
	constructor(private readonly ctx: Pick<ViewContext, 'options' | 'mask' | 'now' | 'turns' | 'turn' | 'testHintOf' | 'approvalsOf'>) {}

	turnView(t: Turn): AssistantTurnView {
		const view = this.maskedTurn(t);
		// Story 9: Test the pipeline's state as of now, from the pipeline the run would test (`turnPipeline`).
		// Epic 9, story 2: Write unit tests' too (with a test file there, it says rpcn-test only runs it; a report card's
		// offer goes once the file is there), and Show in Testing view only while the test file is there.
		const live = (id: string) => id === TEST_PIPELINE_ACTION || id === WRITE_UNIT_TESTS_ACTION || id === SHOW_IN_TESTING_ACTION;
		const actions = view.actions.some((a) => live(a.id)) ? view.actions.flatMap((a) => {
			if (!live(a.id)) {
				return [a];
			}
			if (a.id === SHOW_IN_TESTING_ACTION) {
				return existingTestFile(t.testPipeline) ? [a] : [];
			}
			const pipeline = turnPipeline(this.ctx.turn(t.id));
			const existing = a.id === WRITE_UNIT_TESTS_ACTION ? existingTestsHint(pipeline) : null;
			if (existing !== null && t.command !== 'build') {
				return [];
			}
			const hint = this.ctx.testHintOf(pipeline);
			const words = hint ?? existing;
			return [{ ...a, enabled: hint === null, hint: words === null ? null : this.ctx.mask(words) }];
		}) : view.actions;
		return { ...view, actions, ...times(t, () => this.ctx.now()), approvals: this.ctx.approvalsOf(t) };
	}

	maskedTurn(t: Turn): Omit<AssistantTurnView, 'elapsedMs' | 'waitingMs' | 'approvals'> {
		if (t.view) {
			return t.view;
		}
		const ended = t.outcome !== 'running';
		const note = t.note && t.review !== 'undone' ? t.note : null;
		// Story 6: `/build` says why it is off while this turn's note has a blocking decision or is not ready (story 8.7: on for a ready one).
		// Story 9: `/test` tests this turn's note's pipeline.
		// Story 14: a note whose pipeline exists is changed, not built.
		const built = note && t.noteFile ? pipelineOfNote(t.noteFile) : undefined;
		const hints = {
			...COMMAND_HINTS, build: note ? (buildHintOf(note.status, t.noteBlocking) ?? (pipelineExistsForBuild(built) ? PIPELINE_EXISTS_BUILD_HINT : null)) : NO_NOTE_BUILD_HINT,
			test: ended && t.command === 'design' && note ? this.ctx.testHintOf(built) : COMMAND_HINTS.test,
		};
		const chips: AssistantChipView[] = ended && t.command === 'design' && note
			? (['build', 'test'] as const).map((command) => ({ label: `/${command}`, command, enabled: hints[command] === null, hint: hints[command] }))
			: [];
		// Story 14: a change turn: Update the design note (only when it added a Deviations row), then /test on its pipeline.
		if (ended && t.command === 'change' && t.review !== 'undone') {
			if (note && (t.deviations ?? []).length > 0) {
				chips.push({ label: UPDATE_NOTE_LABEL, command: 'design', enabled: true, hint: null, request: this.ctx.mask(updateNoteRequest(note.file)) });
			}
			const testHint = this.ctx.testHintOf(t.pipelineFile);
			// Story 72: after Fix from the report, Test again (rpcn-test on the pipeline, only on its click).
			chips.push({ label: t.fixReport ? TEST_AGAIN_LABEL : '/test', command: 'test', enabled: testHint === null, hint: testHint === null ? null : this.ctx.mask(testHint) });
			// Epic 9, story 2: Write unit tests beside /test (with a test file there: on, and saying rpcn-test only runs it).
			const words = testHint ?? existingTestsHint(t.pipelineFile);
			chips.push({ label: WRITE_UNIT_TESTS_LABEL, command: 'unittests', enabled: testHint === null, hint: words === null ? null : this.ctx.mask(words) });
		}
		const notePreview: AssistantNotePreviewView | null = note ? {
			file: this.ctx.mask(note.file),
			status: note.status === null ? null : this.ctx.mask(note.status),
			// The blocking ones first, then the others, each in the note's order.
			decisions: [...t.noteDecisions.filter((d) => d.blocking), ...t.noteDecisions.filter((d) => !d.blocking)].slice(0, MAX_DECISIONS).map((d) => ({
				blocking: d.blocking, text: capQa(this.ctx.mask(d.text)), pick: d.pick === null ? null : capQa(this.ctx.mask(d.pick)),
			})),
			canComparePrevious: t.noteFile !== undefined && previousCopy(this.ctx.turns(), t.noteFile) !== undefined,
			// Story 8.7: an ended Author turn lists the rows it added (story 14: a change turn too).
			deviations: (t.command === 'build' || t.command === 'change') && ended ? (t.deviations ?? []).slice(0, MAX_DEVIATIONS).map((d) => ({
				section: capQa(this.ctx.mask(d.section)), what: capQa(this.ctx.mask(d.what)), why: capQa(this.ctx.mask(d.why)), date: capQa(this.ctx.mask(d.date)),
			})) : null,
		} : null;
		const actions: AssistantActionView[] = [];
		if (ended && note) {
			actions.push({ id: OPEN_NOTE_ACTION, label: OPEN_NOTE_LABEL, enabled: true, hint: null });
		}
		// Story 8.7: lint still failing: the pipeline and the Problems view; a hidden graph: Open graph.
		if (ended && t.review !== 'undone' && t.pipelineFile) {
			if (t.lintFailing !== null) {
				actions.push({ id: OPEN_PIPELINE_ACTION, label: OPEN_PIPELINE_LABEL, enabled: true, hint: null }, { id: SHOW_PROBLEMS_ACTION, label: SHOW_PROBLEMS_LABEL, enabled: true, hint: null });
			} else if (t.graphHidden || t.command === 'change') {
				// Story 14: a change turn offers its pipeline's graph (it never opens it by itself).
				actions.push({ id: OPEN_GRAPH_ACTION, label: OPEN_GRAPH_LABEL, enabled: true, hint: null });
			}
			// Story 9: a clean build: Test the pipeline (a test turn on this turn's pipeline).
			// Its enabled state and hint are set as the turn is posted (`turnView`).
			// Epic 9, story 2: and Write unit tests beside it (both set as the turn is posted).
			if (t.command === 'build' && t.outcome === 'done' && t.lintFailing === null && t.lintClean) {
				actions.push({ id: TEST_PIPELINE_ACTION, label: TEST_PIPELINE_LABEL, enabled: true, hint: null }, { id: WRITE_UNIT_TESTS_ACTION, label: WRITE_UNIT_TESTS_LABEL, enabled: true, hint: null });
			}
		}
		// Story 9: a test turn's report card, and Open report (epic 9 story 2: a `/unittests` turn's too).
		const report = isTestCommand(t.command) && t.review !== 'undone' && t.reportFile && t.report ? t.report : null;
		// Epic 9, story 2: the pipeline's test file, when it is there (the unit-test line names it; Show in Testing view).
		const testFile = isTestCommand(t.command) && t.review !== 'undone' ? existingTestFile(t.testPipeline) : undefined;
		const reportPreview: AssistantReportPreviewView | null = report && t.reportFile ? {
			file: this.ctx.mask(relativePosix(t.workspace, t.reportFile)),
			verdict: report.verdict,
			status: report.status === null ? null : capQa(this.ctx.mask(report.status)),
			proposedChanges: report.proposedChanges,
			...(report.unitTests !== undefined ? {
				unitTests: this.ctx.mask(unitTestsText(report.unitTests, testFile ? relativePosix(t.workspace, testFile) : undefined)),
			} : {}),
		} : null;
		if (ended && reportPreview) {
			actions.push({ id: OPEN_REPORT_ACTION, label: OPEN_REPORT_LABEL, enabled: true, hint: null });
			// Story 72: a failed, current report with Proposed changes: Fix from the report (off, it says why; a pass: none).
			const fix = t.command === 'test' ? this.fixOf(t.reportFile) : { kind: 'none' as const };
			if (fix.kind !== 'none') {
				actions.push({ id: FIX_FROM_REPORT_ACTION, label: FIX_FROM_REPORT_LABEL, enabled: fix.kind === 'on', hint: fix.kind === 'on' ? null : this.ctx.mask(fix.hint) });
			}
			// Epic 9, story 2: a Test turn whose unit tests did not run, on a pipeline with no test file: Write unit tests.
			if (t.command === 'test' && report?.unitTests === 'not run' && !testFile) {
				actions.push({ id: WRITE_UNIT_TESTS_ACTION, label: WRITE_UNIT_TESTS_LABEL, enabled: true, hint: null });
			}
		}
		// Epic 9, story 2: the test file in the Testing view (never run by itself).
		if (ended && testFile && this.ctx.options.unitTests) {
			actions.push({ id: SHOW_IN_TESTING_ACTION, label: SHOW_IN_TESTING_LABEL, enabled: true, hint: null });
		}
		// Story 73: rpcn-test's samples into each mapping's Test mapping samples, when its file is valid `samples@1`.
		if (ended && reportPreview && this.ctx.options.addTestSamples && hasTestSamples(t.testPipeline)) {
			actions.push({ id: ADD_TEST_SAMPLES_ACTION, label: ADD_TEST_SAMPLES_LABEL, enabled: true, hint: null });
		}
		const view = {
			id: t.id,
			command: t.command,
			text: this.ctx.mask(t.text),
			skill: t.skill,
			model: this.ctx.mask(t.model),
			steps: t.steps.map((s) => ({
				id: s.id, label: this.ctx.mask(s.label), mark: s.mark, result: this.ctx.mask(s.result), ...(s.detail ? { detail: this.ctx.mask(s.detail) } : {}),
				...(s.fullDetail ? { fullDetail: capDetail(this.ctx.mask(s.fullDetail)) } : {}),
				...(s.qa ? {
					qa: s.qa.map((x) => ({
						header: capQa(this.ctx.mask(x.header)), question: capQa(this.ctx.mask(x.question)), pick: x.pick === null ? null : capQa(this.ctx.mask(x.pick)), answer: capQa(this.ctx.mask(x.answer)), kept: x.kept,
					})),
				} : {}),
				...(s.approval ? { approval: s.approval } : {}), ...(s.approvalDetail ? { approvalDetail: capDetail(this.ctx.mask(s.approvalDetail)) } : {}),
				...(s.durationMs !== undefined ? { durationMs: s.durationMs } : {}),
			})),
			reply: this.ctx.mask(t.reply),
			files: [
				...t.files.map((f) => ({
					path: this.ctx.mask(f.path), added: f.added, removed: f.removed, created: f.created, tooLarge: f.tooLarge, viewable: !f.tooLarge && t.copiesKept && t.review !== 'undone',
					// Story 14: a change turn's note row: the Deviations rows it added.
					...(t.command === 'change' && f.abs === t.noteFile && (t.deviations ?? []).length > 0 ? { deviations: t.deviations!.length } : {}),
				})),
				// Story 13: the described pipeline, byte-identical: "unchanged".
				...(ended && t.pipelineUnchanged && t.describedPipeline ? [{
					path: this.ctx.mask(relativePosix(t.workspace, t.describedPipeline)), added: 0, removed: 0, created: false, tooLarge: false, viewable: false, unchanged: true,
				}] : []),
			],
			review: t.review,
			note: note ? { file: this.ctx.mask(note.file), status: note.status === null ? null : this.ctx.mask(note.status) } : null,
			notePreview,
			actions,
			chips,
			outcome: t.outcome,
			notice: t.notice === null ? null : this.ctx.mask(t.notice),
			lintRounds: t.lintRounds.length,
			lintFailing: t.lintFailing === null ? null : capQa(this.ctx.mask(t.lintFailing)),
			reportPreview,
			...(t.mode ? { mode: t.mode } : {}),
			...(t.skippedEdits > 0 ? { skippedEdits: t.skippedEdits } : {}),
			// Epic 9, story 2: a `/unittests` turn on a pipeline whose test file was there: rpcn-test only ran it.
			...(t.command === 'unittests' && t.testFileExisted && t.testPipeline ? { testFileNote: this.ctx.mask(existingTestsText(path.basename(testFileOf(t.testPipeline) ?? ''))) } : {}),
		};
		t.view = view;
		return view;
	}

	private fixOf(report: string | undefined): ReturnType<typeof reportFixOf> {
		return fixOf(report, (pipeline) => this.ctx.testHintOf(pipeline));
	}
}
