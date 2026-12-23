// Story 81: a turn's review (split out of `assistantView.ts`; story 8.12, story 6's manual check, story 14): Keep and
// Undo, the copies kept for viewing (and their cap), a file row's diff, the note's previous version, and a diff
// card's Open diff. It owns Open diff's right sides by approval id (dropped as a card closes or the run ends) and the
// emitter both read-only content providers fire; the view's `register()` keeps the providers, which call it.

import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { hunkNotFoundText, undoLaterEditsText } from '../../../shared/assistantProtocol';
import { errorText } from '../../../shared/errorText';
import { applyEdit, isInside, relativePosix } from '../../assistant/rules';
import { previousCopy, readNote, readReport } from './turns';
import { readText, removeEmptyFolders } from './viewFiles';
import { AFTER_SEGMENT, BEFORE_SCHEME, PENDING_SCHEME, type AssistantUndoOutcome, type Turn, type ViewContext } from './viewTypes';

export class Review {
	/** Fires as a diff opens on an `rpcn-assistant-before:` or `rpcn-assistant-pending:` copy (both providers' `onDidChange`). */
	readonly beforeChanged = new vscode.EventEmitter<vscode.Uri>();
	/** Story 14: Open diff's right sides, by approval id (dropped as the run ends). */
	private readonly pendingContents = new Map<string, string>();

	constructor(private readonly ctx: Pick<ViewContext, 'options' | 'ui' | 'post' | 'mask' | 'turns' | 'turn' | 'workspaceFolder' | 'refreshStage' | 'keptCopyBytes' | 'approval'>) {}

	/**
	 * Story 8.12: the turn's changes are settled (kept or undone): its snapshots go, and Undo with them.
	 * Story 6 (manual check): a kept turn keeps its files' copies from before it, for viewing their diffs.
	 */
	settleReview(turn: Turn, review: 'kept' | 'undone'): void {
		turn.review = review;
		turn.snapshots.clear();
		turn.createdFolders.clear();
		// Story 6 (manual check): a kept turn keeps both copies: its rows show its own change (before ↔ after it).
		turn.files = turn.files.map((f) => (review === 'kept' && turn.copiesKept ? f : { ...f, before: null, after: null }));
		if (review === 'undone') {
			turn.copiesKept = false;
		}
		this.ctx.turns().forEach((t) => (t.view = undefined));
	}

	/**
	 * Story 6 (manual check): past `keptCopyBytes` of kept copies, the oldest settled turns' go (a turn
	 * waiting for Keep or Undo keeps its own, Undo needs them).
	 */
	capCopies(): void {
		const turns = this.ctx.turns();
		const size = (t: Turn) => (t.copiesKept ? t.files.reduce((n, f) => n + (f.before === null ? 0 : Buffer.byteLength(f.before)) + (f.after === null ? 0 : Buffer.byteLength(f.after)), 0) : 0);
		let total = turns.reduce((n, t) => n + size(t), 0);
		let dropped = false;
		for (const t of turns) {
			if (total <= this.ctx.keptCopyBytes()) {
				break;
			}
			if (t.copiesKept && t.review !== 'pending') {
				total -= size(t);
				t.copiesKept = false;
				t.files = t.files.map((f) => ({ ...f, before: null, after: null }));
				dropped = true;
			}
		}
		if (dropped) {
			turns.forEach((t) => (t.view = undefined));
		}
	}

	/** Story 8.12: Keep: the turn's snapshots dropped, its buttons gone (the rows stay, as text). */
	keep(turnId: string): boolean {
		const turn = this.ctx.turn(turnId);
		if (!turn || turn.review !== 'pending') {
			return false;
		}
		this.settleReview(turn, 'kept');
		this.ctx.options.log('Assistant: the turn\'s changes kept.');
		this.ctx.post();
		return true;
	}

	/**
	 * Story 8.12: Undo: every file restored to its copy from before the turn (a file it created deleted;
	 * one over 1 MB left alone). A file changed since the turn ended asks first. A file that cannot be
	 * restored is an error line in the turn; the others are still restored.
	 */
	async undo(turnId: string): Promise<AssistantUndoOutcome> {
		const turn = this.ctx.turn(turnId);
		if (!turn || turn.review !== 'pending') {
			return 'none';
		}
		const files = turn.files.filter((f) => !f.tooLarge);
		const edited = files.filter((f) => readText(f.abs) !== f.after);
		if (edited.length > 0) {
			let go = false;
			try {
				go = await this.ctx.ui().confirmUndo(this.ctx.mask(undoLaterEditsText(edited.map((f) => f.path))));
			} catch (err) {
				this.ctx.options.log(`Assistant: the undo prompt failed: ${this.ctx.mask(errorText(err))}`);
			}
			if (!go || turn.review !== 'pending') {
				return 'cancelled';
			}
		}
		const failed: string[] = [];
		for (const f of files) {
			const uri = vscode.Uri.file(f.abs);
			try {
				if (f.before === null) {
					if (fs.existsSync(f.abs)) {
						await vscode.workspace.fs.delete(uri, { useTrash: false });
					}
				} else {
					await vscode.workspace.fs.writeFile(uri, Buffer.from(f.before, 'utf8'));
				}
			} catch (err) {
				failed.push(`${f.path} (${errorText(err)})`);
			}
		}
		// The folders the turn created for its new files go too, where they hold no file now (never a file).
		for (const folder of turn.createdFolders) {
			removeEmptyFolders(folder);
		}
		turn.notice = failed.length > 0 ? `Could not undo ${failed.join('; ')}.` : null;
		this.settleReview(turn, 'undone');
		readNote(turn);
		readReport(turn);
		this.ctx.options.log(failed.length > 0 ? `Assistant: the turn was undone, except: ${this.ctx.mask(failed.join('; '))}` : 'Assistant: the turn was undone.');
		this.ctx.post();
		await this.ctx.refreshStage();
		return 'undone';
	}

	/**
	 * Story 8.12: the left side of a file row's diff: `/<turn>/<path>` → its copy from before the turn. Story
	 * 6 (manual check): `/after/<turn>/<path>` → the file as a kept turn left it (read-only, like the other).
	 */
	beforeContent(uri: vscode.Uri): string {
		const parts = uri.path.split('/').slice(1);
		const after = parts[0] === AFTER_SEGMENT;
		const [turnId, ...rest] = after ? parts.slice(1) : parts;
		const file = this.ctx.turn(turnId ?? '')?.files.find((f) => f.path === rest.join('/'));
		return (after ? file?.after : file?.before) ?? '';
	}

	/** Story 8.12: a file row's diff: its copy from before the turn (empty for a new file) ↔ the file now. */
	async openFileDiff(turnId: string, shown: string): Promise<boolean> {
		const turn = this.ctx.turn(turnId);
		// Story 6 (manual check): every turn whose copies are kept (pending or kept), not an undone one.
		const file = turn && turn.copiesKept && turn.review !== 'undone' ? turn.files.find((f) => !f.tooLarge && this.ctx.mask(f.path) === shown) : undefined;
		if (!turn || !file) {
			return false;
		}
		const left = vscode.Uri.from({ scheme: BEFORE_SCHEME, path: `/${turn.id}/${file.path}` });
		this.beforeChanged.fire(left);
		// Story 6 (manual check): a kept turn shows its own change (before it ↔ as it left the file); the turn
		// waiting for Keep or Undo, before it ↔ now (what Undo would put back).
		let right = vscode.Uri.file(file.abs);
		let title = `${path.basename(file.abs)} (before the turn) ↔ now`;
		if (turn.review === 'kept') {
			right = vscode.Uri.from({ scheme: BEFORE_SCHEME, path: `/${AFTER_SEGMENT}/${turn.id}/${file.path}` });
			this.beforeChanged.fire(right);
			const n = this.ctx.turns().indexOf(turn) + 1;
			title = `${path.basename(file.abs)} (before turn ${n}) ↔ (after turn ${n})`;
		} else if (!fs.existsSync(file.abs)) {
			await this.ctx.ui().info(this.ctx.mask(`${file.path} no longer exists, so there is no diff to show.`));
			return false;
		}
		try {
			await vscode.commands.executeCommand('vscode.diff', left, right, title, { preview: true });
			return true;
		} catch (err) {
			this.ctx.options.log(`Assistant: could not open the diff of ${this.ctx.mask(file.path)}: ${this.ctx.mask(errorText(err))}`);
			return false;
		}
	}

	/**
	 * Story 14: a pending diff card's Open diff: the file now ↔ the file with the card's hunk applied (before it
	 * runs). The hunk no longer in the file (or in it more than once): an info message; the card stays.
	 */
	async openEditDiff(id: string): Promise<boolean> {
		const open = this.ctx.approval(id);
		const edit = open?.edit;
		if (!open || !edit) {
			return false;
		}
		const rel = relativePosix(open.turn.workspace, edit.file);
		const now = readText(edit.file);
		const applied = now === null ? undefined : applyEdit(now, edit.hunk.oldString, edit.hunk.newString, edit.hunk.replaceAll === true);
		if (applied === undefined) {
			this.ctx.options.log(`Assistant: the hunk of edit ${edit.index} is not in ${this.ctx.mask(rel)}; no diff.`);
			await this.ctx.ui().info(this.ctx.mask(hunkNotFoundText(rel)));
			return false;
		}
		this.pendingContents.set(id, applied);
		const right = vscode.Uri.from({ scheme: PENDING_SCHEME, path: `/${id}/${rel}` });
		this.beforeChanged.fire(right);
		try {
			await vscode.commands.executeCommand('vscode.diff', vscode.Uri.file(edit.file), right, `${path.basename(edit.file)} ↔ with edit ${edit.index}`, { preview: true });
			return true;
		} catch (err) {
			this.ctx.options.log(`Assistant: could not open the diff of ${this.ctx.mask(rel)}: ${this.ctx.mask(errorText(err))}`);
			return false;
		}
	}

	/** Story 14: a reopened Open diff whose card is decided (or whose run ended): the file's text now (`''`: none). */
	pendingFileText(uri: vscode.Uri): string {
		const workspace = this.ctx.workspaceFolder();
		const rel = uri.path.split('/').slice(2).join('/');
		const file = workspace && rel ? path.resolve(workspace, rel) : undefined;
		return file && isInside(workspace!, file) ? readText(file) ?? '' : '';
	}

	/** Story 14, test seam: Open diff's right side of an open diff card (`undefined`: none shown). */
	pendingContent(id: string): string | undefined {
		return this.pendingContents.get(id);
	}

	/** Story 14: a card closed (decided or withdrawn): its Open diff's right side goes. */
	dropPending(id: string): void {
		this.pendingContents.delete(id);
	}

	/** Story 14: the run ended: every Open diff's right side goes. */
	clearPending(): void {
		this.pendingContents.clear();
	}

	/**
	 * Story 6 (manual check): the turn's note from its previous version (the copy before the latest turn that
	 * changed it; empty when that turn created it) ↔ the note now.
	 */
	async compareNotePrevious(turnId: string): Promise<boolean> {
		const turn = this.ctx.turn(turnId);
		const abs = turn && turn.review !== 'undone' ? turn.noteFile : undefined;
		const start = abs ? previousCopy(this.ctx.turns(), abs) : undefined;
		const file = start?.files.find((f) => f.abs === abs);
		if (!abs || !start || !file) {
			return false;
		}
		if (!fs.existsSync(abs)) {
			await this.ctx.ui().info(this.ctx.mask(`${file.path} no longer exists, so there is no diff to show.`));
			return false;
		}
		const left = vscode.Uri.from({ scheme: BEFORE_SCHEME, path: `/${start.id}/${file.path}` });
		this.beforeChanged.fire(left);
		try {
			await vscode.commands.executeCommand('vscode.diff', left, vscode.Uri.file(abs), `${path.basename(abs)} (previous version) ↔ now`, { preview: true });
			return true;
		} catch (err) {
			this.ctx.options.log(`Assistant: could not open the diff of ${this.ctx.mask(file.path)}: ${this.ctx.mask(errorText(err))}`);
			return false;
		}
	}
}
