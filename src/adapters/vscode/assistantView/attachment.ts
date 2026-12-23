// Story 81: the attached pipeline (split out of `assistantView.ts`; story 13, story 14): Ask RPCN Assistant, the
// attachment chip (and its ×), the start chips and `/change`'s hint. It owns the attached pipeline, whether no run
// went on it yet (its start chips show), and one asked for while a run went (attached once the run ends).

import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import {
	ATTACHMENT_GONE_HINT, ATTACHMENT_OUTSIDE_HINT, NO_ATTACHMENT_CHANGE_HINT, notPipelineText, SAVE_FIRST_TEXT, START_CHIP_IDS, START_CHIP_LABELS,
	type AssistantAttachmentView, type AssistantStartChipId, type AssistantStartChipView,
} from '../../../shared/assistantProtocol';
import { isRedpandaConnectConfig } from '../../../core/detection';
import { isInside, relativePosix } from '../../assistant/rules';
import { existingTestsHint, isPipelineFileName, readText } from './viewFiles';
import { ASSISTANT_VIEW_ID, type AssistantAskOutcome, type AssistantRunOutcome, type ViewContext } from './viewTypes';

export class Attachment {
	/** Story 13: the attached pipeline (absolute), its start chips' turn (no run on it yet), and one asked for while a run went. */
	private attachment: string | undefined;
	private attachmentFresh = false;
	private pendingAttachment: string | undefined;

	constructor(private readonly ctx: Pick<ViewContext, 'options' | 'ui' | 'post' | 'mask' | 'workspaceFolder' | 'claimed' | 'testHintOf' | 'computeStage' | 'refreshStage' | 'run'>) {}

	/** Story 13: the attached pipeline (absolute; `undefined`: none). */
	get file(): string | undefined {
		return this.attachment;
	}

	/**
	 * Story 13: Ask RPCN Assistant on `target` (a file URI; absent: the active editor's file): a pipeline (its
	 * name and its text, `isPipelineFileName` and `isRedpandaConnectConfig`) is attached and the view focused;
	 * while a run goes it is attached once the run ends. Anything else: a warning, and no attachment.
	 */
	async askAbout(target?: unknown): Promise<AssistantAskOutcome> {
		const uri = target instanceof vscode.Uri ? target : vscode.window.activeTextEditor?.document.uri;
		if (!uri) {
			return 'none';
		}
		const name = path.posix.basename(uri.path);
		// An untitled editor has no file to describe: save it first (it may well be a pipeline).
		if (uri.scheme === 'untitled') {
			this.ctx.options.log(`Assistant: ${this.ctx.mask(name)} is not saved; nothing attached.`);
			void this.ctx.ui().warn(SAVE_FIRST_TEXT);
			return 'unsaved';
		}
		const open = vscode.workspace.textDocuments.find((d) => d.uri.toString() === uri.toString());
		const text = uri.scheme === 'file' ? (open ? open.getText() : readText(uri.fsPath)) : null;
		if (uri.scheme !== 'file' || text === null || !isPipelineFileName(name) || !isRedpandaConnectConfig(text)) {
			this.ctx.options.log(`Assistant: ${this.ctx.mask(name)} is not a pipeline; nothing attached.`);
			void this.ctx.ui().warn(this.ctx.mask(notPipelineText(name)));
			return 'notPipeline';
		}
		await vscode.commands.executeCommand(`${ASSISTANT_VIEW_ID}.focus`);
		if (this.ctx.claimed()) {
			// The existing busy rule: the attachment changes only after the run.
			this.pendingAttachment = uri.fsPath;
			this.ctx.options.log(`Assistant: ${this.ctx.mask(name)} is attached once the run ends.`);
			return 'queued';
		}
		this.attach(uri.fsPath);
		return 'attached';
	}

	/** Story 13: `file` attached: its start chips, and the stage from its files. */
	private attach(file: string): void {
		this.attachment = file;
		this.attachmentFresh = true;
		this.pendingAttachment = undefined;
		this.ctx.options.log(`Assistant: ${this.ctx.mask(path.basename(file))} attached.`);
		this.ctx.computeStage();
		this.ctx.post();
	}

	/** Story 13: an Ask RPCN Assistant made while the run went, attached now that it ended. */
	attachPending(): void {
		if (this.pendingAttachment !== undefined) {
			this.attach(this.pendingAttachment);
		}
	}

	/** Story 13: the start chips go once a run starts on the attachment. */
	runStarted(): void {
		this.attachmentFresh = false;
	}

	/** Story 13: the attachment goes with the conversation. */
	clear(): void {
		this.attachment = undefined;
		this.attachmentFresh = false;
		this.pendingAttachment = undefined;
	}

	/** Story 13: the attachment chip's ×; nothing while a run goes. */
	detach(): boolean {
		if (this.ctx.claimed() || this.attachment === undefined) {
			return false;
		}
		this.attachment = undefined;
		this.attachmentFresh = false;
		this.ctx.options.log('Assistant: the pipeline was detached.');
		this.ctx.computeStage();
		this.ctx.post();
		void this.ctx.refreshStage();
		return true;
	}

	/** Story 13: why a describe or explain run on the attachment cannot start (none on disk, outside the folder); `null`: it can. */
	attachHint(): string | null {
		const file = this.attachment;
		if (!file) {
			return null;
		}
		if (!fs.existsSync(file)) {
			return ATTACHMENT_GONE_HINT;
		}
		const workspace = this.ctx.workspaceFolder();
		return workspace && isInside(workspace, file) ? null : ATTACHMENT_OUTSIDE_HINT;
	}

	/** Story 13: the attachment as posted (masked): workspace-relative inside the folder, else its path. */
	view(): AssistantAttachmentView | null {
		const file = this.attachment;
		if (!file) {
			return null;
		}
		const workspace = this.ctx.workspaceFolder();
		const shown = workspace && isInside(workspace, file) ? relativePosix(workspace, file) : file;
		const hint = this.attachHint();
		return { file: this.ctx.mask(shown), name: this.ctx.mask(path.basename(file)), hint: hint === null ? null : this.ctx.mask(hint) };
	}

	/** Story 13: the start chips while no run went on the attachment (none while a run goes). */
	startChips(): AssistantStartChipView[] {
		if (!this.attachment || !this.attachmentFresh || this.ctx.claimed()) {
			return [];
		}
		const hint = this.attachHint();
		const testHint = this.ctx.testHintOf(this.attachment);
		const hints: Readonly<Record<AssistantStartChipId, string | null>> = { describe: hint, explain: hint, change: hint, test: testHint, unittests: testHint };
		// Epic 9, story 2: Write unit tests on a pipeline with its test file stays on, and says rpcn-test only runs it.
		const words = (id: AssistantStartChipId) => hints[id] ?? (id === 'unittests' ? existingTestsHint(this.attachment) : null);
		return START_CHIP_IDS.map((id) => ({ id, label: START_CHIP_LABELS[id], enabled: hints[id] === null, hint: ((w) => (w === null ? null : this.ctx.mask(w)))(words(id)) }));
	}

	/**
	 * Story 13: a start chip: Describe (a describe run), Explain (an explain run), Test (`/test` on the attachment;
	 * epic 9 story 2: Write unit tests, `/unittests` on it).
	 * Story 14: Change it… needs the request typed (the webview puts `/change ` in the composer): nothing runs.
	 */
	async startChip(chip: AssistantStartChipId): Promise<AssistantRunOutcome> {
		if (!this.attachment) {
			return 'disabled';
		}
		if (chip === 'change') {
			return 'empty';
		}
		return chip === 'test' ? this.ctx.run('/test', 'test') : chip === 'unittests' ? this.ctx.run('/unittests', 'unittests')
			: this.ctx.run(START_CHIP_LABELS[chip], 'design', undefined, { mode: chip, prompt: '' });
	}

	/** Story 14: `/change`'s hint: none attached, else the attachment's own (gone, outside the folder); `null`: it runs. */
	changeHint(): string | null {
		// The same checks the run makes (the attachment's own hint, then `/test`'s on the pipeline: outside the folder).
		return this.attachment ? this.attachHint() ?? this.ctx.testHintOf(this.attachment) : NO_ATTACHMENT_CHANGE_HINT;
	}
}
