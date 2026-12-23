// Story 81: the stage strip (split out of `assistantView.ts`; story 6, story 9, story 13): the note and pipeline that
// set the stage, its ticks, folder and the `/build`, `/test` and `/unittests` hints, as last computed from the files.
// It owns the stage as last computed, the workspace's note as last looked up, the lookups' order (an overtaken one
// changes nothing) and the debounced lookup after an active-editor change. The view's `refreshStage` delegates.

import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { NO_NOTE_BUILD_HINT, NO_PIPELINE_TEST_HINT, NOTE_OUTSIDE_HINT, PIPELINE_EXISTS_BUILD_HINT, PIPELINE_OUTSIDE_HINT, type AssistantStageView } from '../../../shared/assistantProtocol';
import { errorText } from '../../../shared/errorText';
import { designNoteStatus, hasBlockingDecision } from '../../../core/designNote';
import { isRedpandaConnectConfig } from '../../../core/detection';
import { findStageNote, noteOfFile, NO_STAGE, stageOfNote, stageOfPipeline } from '../assistantStage';
import { isInside } from '../../assistant/rules';
import { buildHintOf, existingTestsHint, isPipelineFileName, pipelineExistsForBuild, pipelineOfNote, readText } from './viewFiles';
import { STAGE_REFRESH_MS, type ViewContext } from './viewTypes';

/** Story 6: the stage as last computed (`computeStage`). */
export interface StageCache {
	readonly stage: AssistantStageView;
	readonly buildHint: string | null;
	readonly testHint: string | null;
	readonly unitTestsNote: string | null;
	readonly folder: string | undefined;
}

export class StageStrip {
	/** Story 6: the note the workspace's files give the stage (`findStageNote`), as last looked up. */
	private diskNote: string | undefined;
	private stageLookedUp = false;
	private stageCache: StageCache = {
		stage: NO_STAGE, buildHint: NO_NOTE_BUILD_HINT, testHint: NO_PIPELINE_TEST_HINT, unitTestsNote: null, folder: undefined,
	};
	private stageSeq = 0;
	/** The latest stage lookup (`refresh`); an overtaken one waits for it. */
	private stageLookup: Promise<void> = Promise.resolve();
	private stageTimer: ReturnType<typeof setTimeout> | undefined;

	constructor(private readonly ctx: Pick<ViewContext, 'options' | 'post' | 'mask' | 'workspaceFolder' | 'workspaceFolders' | 'turns' | 'attachment' | 'resolved' | 'visible'>) {}

	/** The stage as last computed. */
	get cache(): StageCache {
		return this.stageCache;
	}

	/** Whether the stage was looked up since the view was resolved. */
	get lookedUp(): boolean {
		return this.stageLookedUp;
	}

	/**
	 * Story 8.7: `/build`'s hint for a note on disk: none (no such note), outside the folder the assistant
	 * works in, else the note's own (blocked, or none: it runs).
	 */
	noteBuildHint(note: string | undefined): string | null {
		const text = note ? readText(note) : null;
		if (!note || text === null) {
			return NO_NOTE_BUILD_HINT;
		}
		const workspace = this.ctx.workspaceFolder();
		if (!workspace || !isInside(workspace, note)) {
			return NOTE_OUTSIDE_HINT;
		}
		// Story 14: a buildable note whose pipeline exists: `/change` it, never `/build` it again (rpcn-author would go
		// into change mode). A note that is not buildable keeps its own hint.
		const own = buildHintOf(designNoteStatus(text), hasBlockingDecision(text));
		return own === null && pipelineExistsForBuild(pipelineOfNote(note)) ? PIPELINE_EXISTS_BUILD_HINT : own;
	}

	/**
	 * Story 9: `/test`'s hint for a pipeline on disk: none to test ("Build the pipeline first (/build)"),
	 * outside the folder the assistant works in, else none (it runs).
	 */
	testHintOf(pipeline: string | undefined): string | null {
		if (!pipeline || !fs.existsSync(pipeline)) {
			return NO_PIPELINE_TEST_HINT;
		}
		const workspace = this.ctx.workspaceFolder();
		return workspace && isInside(workspace, pipeline) ? null : PIPELINE_OUTSIDE_HINT;
	}

	/**
	 * Story 9: the pipeline `/test` tests: the active editor's pipeline (a `.yaml`/`.yml` file holding a
	 * Redpanda Connect config, not a test cases or resources file), else the `<name>.yaml`/`.yml` beside the
	 * stage's note.
	 */
	stagePipeline(): string | undefined {
		// Story 13: the attached pipeline.
		const attachment = this.ctx.attachment();
		if (attachment) {
			return attachment;
		}
		const doc = vscode.window.activeTextEditor?.document;
		if (doc && doc.uri.scheme === 'file' && isPipelineFileName(path.basename(doc.uri.fsPath)) && isRedpandaConnectConfig(doc.getText())) {
			return doc.uri.fsPath;
		}
		const note = this.stageNote();
		return note ? pipelineOfNote(note) : undefined;
	}

	/**
	 * Story 6: the stage strip's note, ticks, folder and `/build` hint (story 9: and `/test`'s), read from disk
	 * (the note, its pipeline's files) only when it is looked up again (`refresh`), never on each post.
	 */
	computeStage(): void {
		// Story 13: an attached pipeline's own files set the stage (its note, if any, for `/build`).
		const attached = this.ctx.attachment();
		if (attached) {
			const testHint = this.testHintOf(attached);
			this.stageCache = {
				stage: stageOfPipeline(attached, readText), buildHint: this.noteBuildHint(noteOfFile(attached)), testHint,
				unitTestsNote: testHint === null ? existingTestsHint(attached) : null, folder: path.dirname(attached),
			};
			return;
		}
		const note = this.stageNote();
		const text = note ? readText(note) : null;
		const pipeline = this.stagePipeline();
		const testHint = this.testHintOf(pipeline);
		// Epic 9, story 2: `/unittests` on a pipeline whose test file is there says rpcn-test only runs it.
		const unitTestsNote = testHint === null ? existingTestsHint(pipeline) : null;
		this.stageCache = note && text !== null ? {
			stage: stageOfNote(note, (file) => (file === note ? text : readText(file))),
			buildHint: this.noteBuildHint(note),
			testHint,
			unitTestsNote,
			folder: path.dirname(note),
		} : { stage: NO_STAGE, buildHint: NO_NOTE_BUILD_HINT, testHint, unitTestsNote, folder: undefined };
	}

	/** Story 6: the note that sets the stage: this conversation's latest (not undone, still on disk), else the workspace's. */
	stageNote(): string | undefined {
		// Story 13: the attached pipeline's note (none: no note to build from).
		const attachment = this.ctx.attachment();
		if (attachment) {
			return noteOfFile(attachment);
		}
		const turns = this.ctx.turns();
		for (let i = turns.length - 1; i >= 0; i--) {
			const t = turns[i];
			if (t.note && t.review !== 'undone' && t.noteFile && fs.existsSync(t.noteFile)) {
				return t.noteFile;
			}
		}
		return this.diskNote && fs.existsSync(this.diskNote) ? this.diskNote : undefined;
	}

	/**
	 * Story 6: looks the workspace's note up again (its files, the active editor), then posts. Called on the
	 * view's first state, after each turn ends, after Undo and New conversation (a test's seam too: the
	 * view reopening). A lookup overtaken by a newer one changes nothing; it resolves once the newest has (so
	 * the stage is then read from the files as they were at the call, or later: the debounced refresh of an
	 * active-editor change cannot leave it stale). Until the view is resolved it does
	 * nothing (no `findFiles`, no reads); there is no tracking of files or documents (story 9: the active editor, debounced, while the view shows).
	 */
	async refresh(): Promise<void> {
		// Nothing before the view is resolved: an assistant never opened costs no file search (the first post after it is, looks up).
		if (!this.ctx.resolved()) {
			this.stageLookedUp = false;
			return;
		}
		this.stageLookedUp = true;
		this.stageLookup = this.lookUpStage(++this.stageSeq);
		let lookup: Promise<void>;
		do {
			lookup = this.stageLookup;
			await lookup;
		} while (lookup !== this.stageLookup);
	}

	/** `refresh`'s lookup number `seq`: applied only while no newer one has started. */
	private async lookUpStage(seq: number): Promise<void> {
		const active = vscode.window.activeTextEditor?.document.uri;
		let note: string | undefined;
		try {
			note = await findStageNote(this.ctx.workspaceFolders(), active?.scheme === 'file' ? active.fsPath : undefined);
		} catch (err) {
			this.ctx.options.log(`Assistant: the stage could not be read from the files: ${this.ctx.mask(errorText(err))}`);
		}
		if (seq === this.stageSeq) {
			this.diskNote = note;
			this.computeStage();
			this.ctx.post();
		}
	}

	/**
	 * Story 9: the stage looked up again `STAGE_REFRESH_MS` after the last active-editor change, only while the
	 * view is resolved and visible (no work while hidden; it shows again: once).
	 */
	schedule(): void {
		if (!this.ctx.visible()) {
			return;
		}
		if (this.stageTimer) {
			clearTimeout(this.stageTimer);
		}
		this.stageTimer = setTimeout(() => {
			this.stageTimer = undefined;
			if (this.ctx.visible()) {
				void this.refresh();
			}
		}, STAGE_REFRESH_MS);
	}

	dispose(): void {
		if (this.stageTimer) {
			clearTimeout(this.stageTimer);
			this.stageTimer = undefined;
		}
	}
}
