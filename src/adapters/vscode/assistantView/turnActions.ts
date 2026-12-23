// Story 81: a turn's next-step buttons and a reply's links (split out of `assistantView.ts`; story 8.12, story 8.7,
// story 9, story 72, story 73, epic 9 story 2): Open note, Open pipeline, Show problems, Open graph, Test the
// pipeline, Open report, Write unit tests, Show in Testing view, Fix from the report (its pick and its change run) and
// Add test samples. It owns no state: a run goes through the view's `run`, the pick through its live `pickFixItem`.

import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import {
	ADD_TEST_SAMPLES_ACTION, FIX_BUSY_TEXT, FIX_FROM_REPORT_ACTION, fixAllItemsLabel, fixItemLabel, fixOffText, fixTurnText, NO_FIX_REPORT_HINT, OPEN_GRAPH_ACTION, OPEN_NOTE_ACTION,
	OPEN_PIPELINE_ACTION, OPEN_REPORT_ACTION, SHOW_IN_TESTING_ACTION, SHOW_PROBLEMS_ACTION, TEST_PIPELINE_ACTION, WRITE_UNIT_TESTS_ACTION,
} from '../../../shared/assistantProtocol';
import { errorText } from '../../../shared/errorText';
import { SHOW_GRAPH_COMMAND } from '../../graphPanel/panels';
import { isInside, relativePosix } from '../../assistant/rules';
import type { reportFixOf } from '../reportFix';
import { fixOf } from './turnView';
import { existingTestFile, isTestCommand, linkTarget, reportOfPipeline } from './viewFiles';
import { SHOW_PROBLEMS_COMMAND, type AssistantAskOutcome, type FixOutcome, type FixPickItem, type LinkTarget, type ViewContext } from './viewTypes';

/** Story 8.7: the pipeline in the editor, then its graph beside it. */
export async function showGraphOf(uri: vscode.Uri, ctx: Pick<ViewContext, 'options' | 'mask'>): Promise<void> {
	try {
		await vscode.window.showTextDocument(uri, { preview: false });
		await vscode.commands.executeCommand(SHOW_GRAPH_COMMAND, uri);
	} catch (err) {
		ctx.options.log(`Assistant: could not open the graph of ${ctx.mask(path.basename(uri.fsPath))}: ${ctx.mask(errorText(err))}`);
	}
}

export class TurnActions {
	constructor(private readonly ctx: Pick<ViewContext, 'options' | 'ui' | 'post' | 'mask' | 'turn' | 'workspaceFolder' | 'claimed' | 'testHintOf' | 'run' | 'askAbout' | 'pickFixItem'>) {}

	/**
	 * Story 8.12: a next-step button (Open note; story 8.7: Open pipeline, Show problems, Open graph; story 9: Test the pipeline, Open report;
	 * story 73: Add test samples to Test mapping; epic 9 story 2: Write unit tests, Show in Testing view).
	 */
	async turnAction(turnId: string, action: string): Promise<void> {
		const turn = this.ctx.turn(turnId);
		if (!turn || turn.review === 'undone') {
			return;
		}
		const options = this.ctx.options;
		if (action === OPEN_NOTE_ACTION && turn.noteFile && fs.existsSync(turn.noteFile)) {
			await vscode.window.showTextDocument(vscode.Uri.file(turn.noteFile), { preview: false });
		} else if (action === OPEN_PIPELINE_ACTION && turn.pipelineFile && fs.existsSync(turn.pipelineFile)) {
			await vscode.window.showTextDocument(vscode.Uri.file(turn.pipelineFile), { preview: false });
		} else if (action === SHOW_PROBLEMS_ACTION && turn.pipelineFile) {
			await vscode.commands.executeCommand(SHOW_PROBLEMS_COMMAND);
		} else if (action === OPEN_GRAPH_ACTION && turn.pipelineFile && fs.existsSync(turn.pipelineFile)) {
			await showGraphOf(vscode.Uri.file(turn.pipelineFile), this.ctx);
			turn.graphHidden = options.graphHidden?.(vscode.Uri.file(turn.pipelineFile)) === true;
			turn.view = undefined;
			this.ctx.post();
		} else if (action === TEST_PIPELINE_ACTION && turn.command === 'build') {
			// Story 9: a test turn on this build turn's pipeline.
			await this.ctx.run('/test', 'test', turn.id);
		} else if (action === OPEN_REPORT_ACTION && turn.reportFile && fs.existsSync(turn.reportFile)) {
			await vscode.window.showTextDocument(vscode.Uri.file(turn.reportFile), { preview: false });
		} else if (action === WRITE_UNIT_TESTS_ACTION && (turn.command === 'build' || turn.command === 'test')) {
			// Epic 9, story 2: a `/unittests` turn on this turn's pipeline.
			await this.ctx.run('/unittests', 'unittests', turn.id);
		} else if (action === SHOW_IN_TESTING_ACTION && isTestCommand(turn.command) && options.unitTests) {
			// Epic 9, story 2: the Testing view, running the turn's test file (only while it is there).
			const file = existingTestFile(turn.testPipeline);
			if (file) {
				options.log(`Assistant: Show in Testing view: running ${this.ctx.mask(relativePosix(turn.workspace, file))}.`);
				await vscode.commands.executeCommand('workbench.view.testing.focus');
				await options.unitTests.runFile(vscode.Uri.file(file));
			}
		} else if (action === FIX_FROM_REPORT_ACTION && turn.command === 'test' && turn.reportFile) {
			// Story 72: the pick, then the change run on the report's pipeline (never by itself).
			await this.fixFromReport(turn.reportFile, turn.id);
		} else if (action === ADD_TEST_SAMPLES_ACTION && isTestCommand(turn.command) && turn.testPipeline && options.addTestSamples) {
			// Story 73: never automatic; the samples' own messages say what was added.
			await options.addTestSamples(vscode.Uri.file(turn.testPipeline));
		}
	}

	/**
	 * Story 72: Fix from the report on `report` (absolute): while it is on, the pick ("All N items", then each item as
	 * "<number>. <title>"; Escape: nothing runs), then a change run on the report's pipeline that applies the report
	 * (the picked item only, or every one), each hunk its diff card. Off (checked again after the pick) or busy: a
	 * message says why, nothing runs; `turnId`, the card it was clicked on, is shown again (off, with its hint).
	 */
	async fixFromReport(report: string, turnId?: string): Promise<FixOutcome> {
		const off = (fix: ReturnType<typeof reportFixOf>): FixOutcome => {
			const hint = fix.kind === 'off' ? fix.hint : NO_FIX_REPORT_HINT;
			this.ctx.options.log(`Assistant: Fix from the report is off (${this.ctx.mask(hint)}).`);
			void this.ctx.ui().info(this.ctx.mask(fixOffText(hint)));
			const t = turnId !== undefined ? this.ctx.turn(turnId) : undefined;
			if (t) {
				t.view = undefined;
			}
			this.ctx.post();
			return 'disabled';
		};
		const busy = (): FixOutcome => {
			void this.ctx.ui().info(FIX_BUSY_TEXT);
			return 'busy';
		};
		const testHintOf = (pipeline: string | undefined) => this.ctx.testHintOf(pipeline);
		const fix = fixOf(report, testHintOf);
		if (fix.kind !== 'on') {
			return off(fix);
		}
		if (this.ctx.claimed()) {
			return busy();
		}
		const picks: FixPickItem[] = [
			{ label: fixAllItemsLabel(fix.items.length) },
			...fix.items.map((item) => ({ label: this.ctx.mask(fixItemLabel(item)), item })),
		];
		const chosen = await this.ctx.pickFixItem(picks);
		if (!chosen) {
			this.ctx.options.log('Assistant: Fix from the report cancelled.');
			return 'cancelled';
		}
		// The report or the pipeline may have changed while the pick was open.
		const again = fixOf(report, testHintOf);
		if (again.kind !== 'on') {
			return off(again);
		}
		if (this.ctx.claimed()) {
			return busy();
		}
		const workspace = this.ctx.workspaceFolder();
		const shown = workspace && isInside(workspace, report) ? relativePosix(workspace, report) : path.basename(report);
		return this.ctx.run(fixTurnText(shown, chosen.item), 'change', undefined, { fix: { report, pipeline: again.pipeline, ...(chosen.item ? { item: chosen.item } : {}) } });
	}

	/**
	 * Story 72: the editor's Fix from the report on a pipeline (its URI; absent: the active editor's): Ask RPCN Assistant
	 * on it (attached, the view focused), then the pick and the run on its `<name>.test-report.md`.
	 */
	async fixFromReportOf(target?: unknown): Promise<FixOutcome | AssistantAskOutcome> {
		const uri = target instanceof vscode.Uri ? target : vscode.window.activeTextEditor?.document.uri;
		const asked = await this.ctx.askAbout(uri);
		if (asked === 'queued') {
			void this.ctx.ui().info(FIX_BUSY_TEXT);
		}
		if (asked !== 'attached' || !uri) {
			return asked;
		}
		return this.fixFromReport(reportOfPipeline(uri.fsPath));
	}

	/** Story 8.12: a reply's link: an http(s) page in the browser, a workspace file in the editor; anything else nothing. */
	async openLink(href: string): Promise<LinkTarget> {
		const target = linkTarget(href, this.ctx.workspaceFolder());
		if (target?.kind === 'external') {
			await this.ctx.ui().openExternal(vscode.Uri.parse(target.url, true));
		} else if (target?.kind === 'file' && fs.existsSync(target.path) && fs.statSync(target.path).isFile()) {
			await vscode.window.showTextDocument(vscode.Uri.file(target.path), { preview: true });
		} else {
			return undefined;
		}
		return target;
	}
}
