// Story 81: the operations on one turn the view and its modules share (split out of `assistantView.ts`): its step
// rows (the cap, an approval's outcome, a step's duration), its reply, its note and test report read from disk, the
// note a Read found, and the turn's note and pipeline as a chip or action uses them. Each takes the turn (or the
// turns) it changes; none posts. A change that a turn's posted view shows clears its render cache (`t.view`).

import * as fs from 'fs';
import * as path from 'path';
import { droppedStepsText, MAX_REPLY_CHARS, MAX_STEPS, SHELL_LABEL, type AssistantStepView } from '../../../shared/assistantProtocol';
import { designNoteStatus, hasBlockingDecision, isDesignNote, openDecisions } from '../../../core/designNote';
import { testReportOf } from '../../../core/testReport';
import { isInside, relativePosix } from '../../assistant/rules';
import { pipelineOfNote, readText } from './viewFiles';
import { DROPPED_STEP_ID, type StepDecision, type Turn } from './viewTypes';

/**
 * Story 8.12: a step row (at most `MAX_STEPS`). Manual check (8.3): over the cap, the oldest row that is
 * no shell command, approval or question round goes first (all of those kinds: the oldest), counted in an
 * "N earlier steps not shown" line at the top.
 */
export function addStep(turn: Turn, step: AssistantStepView): void {
	turn.steps.push(step);
	while (turn.steps.length > MAX_STEPS) {
		const hasLine = turn.steps[0]?.id === DROPPED_STEP_ID;
		const from = hasLine ? 1 : 0;
		const kept = (s: AssistantStepView) => s.label === SHELL_LABEL || s.approval !== undefined || s.qa !== undefined || s.label.startsWith('Asks to ');
		let at = turn.steps.findIndex((s, i) => i >= from && !kept(s));
		if (at < 0) {
			at = from;
		}
		turn.steps.splice(at, 1);
		turn.droppedSteps++;
		const line: AssistantStepView = { id: DROPPED_STEP_ID, label: droppedStepsText(turn.droppedSteps), mark: 'info', result: '' };
		if (hasLine) {
			turn.steps[0] = line;
		} else {
			turn.steps.unshift(line);
		}
	}
	turn.view = undefined;
}

export function addReply(turn: Turn, text: string): void {
	if (turn.reply.length >= MAX_REPLY_CHARS || text.trim() === '') {
		return;
	}
	const joined = turn.reply === '' ? text.trim() : `${turn.reply}\n\n${text.trim()}`;
	turn.reply = joined.length > MAX_REPLY_CHARS ? `${joined.slice(0, MAX_REPLY_CHARS - 1)}…` : joined;
	turn.view = undefined;
}

/** Manual check 2, (8.3): an approval's outcome on its tool's step row. */
export function recordDecision(turn: Turn, stepId: string, outcome: StepDecision): void {
	turn.decisions.set(stepId, outcome);
	const at = turn.steps.findIndex((s) => s.id === stepId);
	if (at >= 0) {
		turn.steps[at] = { ...turn.steps[at], ...stepApproval(outcome) };
	}
	turn.view = undefined;
}

/** Manual check (8.3): a step's approval fields (unmasked; masked when posted). */
export function stepApproval(decision: StepDecision | undefined): Pick<AssistantStepView, 'approval' | 'approvalDetail'> {
	return decision ? { approval: decision.approval, ...(decision.detail ? { approvalDetail: decision.detail } : {}) } : {};
}

/** Manual check 4: a step's duration from its start to `now` (none when its start is unknown). */
export function stepDuration(turn: Turn, id: string, now: number): { durationMs?: number } {
	const start = turn.stepStarts.get(id);
	turn.stepStarts.delete(id);
	return start === undefined ? {} : { durationMs: Math.max(0, Math.round(now - start)) };
}

/** The note the turn wrote, read from disk: its file and its frontmatter `status` (gone: none). */
export function readNote(turn: Turn): void {
	const file = turn.noteFile;
	if (!file) {
		return;
	}
	const text = readText(file);
	turn.note = text === null ? null : { file: relativePosix(turn.workspace, file), status: designNoteStatus(text) };
	// Story 6: its open decisions, for the preview card and the Build rule.
	turn.noteDecisions = text === null ? [] : openDecisions(text);
	turn.noteBlocking = text !== null && hasBlockingDecision(text);
	turn.view = undefined;
}

/** Story 9: the report a test turn wrote, read from disk (gone: none). */
export function readReport(turn: Turn): void {
	if (!turn.reportFile) {
		return;
	}
	const text = readText(turn.reportFile);
	turn.report = text === null ? null : testReportOf(text);
	turn.view = undefined;
}

/**
 * Story 6: a Read of a design note in the workspace (the tool's own `file_path`, never the step's label)
 * is the note the turn found, unless it wrote one (the existing-note question's run): its card shows it.
 */
export function foundNote(turn: Turn, file: string | undefined): void {
	if (!file || !isDesignNote(path.basename(file)) || (turn.noteFile !== undefined && turn.written.has(turn.noteFile))) {
		return;
	}
	if (isInside(turn.workspace, file) && fs.existsSync(file)) {
		turn.noteFile = file;
	}
}

/** Story 6 (manual check): the latest turn that changed `abs` and keeps its copy from before (the previous version), or none. */
export function previousCopy(turns: readonly Turn[], abs: string): Turn | undefined {
	return [...turns].reverse().find((t) => t.copiesKept && t.review !== 'undone' && t.files.some((f) => f.abs === abs && !f.tooLarge));
}

/** Story 8.7: a turn's note, while it is on disk and the turn not undone (a chip builds its own turn's note). */
export function turnNote(t: Turn | undefined): string | undefined {
	return t && t.review !== 'undone' && t.noteFile && fs.existsSync(t.noteFile) ? t.noteFile : undefined;
}

/**
 * Story 9: a turn's pipeline, while the turn is not undone: a build's (the one it linted), a test's (the
 * one it tested), else the one beside its note.
 */
export function turnPipeline(t: Turn | undefined): string | undefined {
	if (!t || t.review === 'undone') {
		return undefined;
	}
	const file = t.pipelineFile ?? t.testPipeline ?? (t.noteFile ? pipelineOfNote(t.noteFile) : undefined);
	return file && fs.existsSync(file) ? file : undefined;
}
