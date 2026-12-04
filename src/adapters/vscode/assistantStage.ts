// The assistant's stage from the workspace's files (story 6, AD-26 "stage from files"): after a reload the
// stage strip comes from the files on disk, never from a conversation (which starts fresh).
//   - The notes: the workspace's `**/*.design.md`, without `node_modules`, `.git` and dot-folders, at most
//     200, found through `vscode.workspace.findFiles`.
//   - The note that sets the stage: the active editor's note, or the note its pipeline (or another of its
//     files) belongs to, wins; otherwise the most recently modified note. Multi-root: the first folder that
//     holds a note (the active editor's note may be in any).
//   - The ticks: Design ✓ when the note's `status` is `ready` (`designNoteStatus`, the one parser), Author ✓
//     when its `<name>.yaml` exists beside it, Test ✓ when its `<name>.test-report.md` does (story 9: and its
//     verdict is `pass`, `testReportOf`, the one parser).
//   - Story 13: with a pipeline attached (Ask RPCN Assistant), its own files set the ticks instead (`stageOfPipeline`).
// The rule itself (`chooseStageNote`, `noteOfFile`, `stageOfNote`) is pure; `findStageNote` is the glue.

import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { designNoteStatus, isDesignNote } from '../../core/designNote';
import { testReportOf } from '../../core/testReport';
import type { AssistantStageView } from '../../shared/assistantProtocol';
import { isInside } from '../assistant/rules';

export const STAGE_NOTES_GLOB = '**/*.design.md';
/** `node_modules`, `.git` and every dot-folder (`.git` is one). */
export const STAGE_NOTES_EXCLUDE = '{**/node_modules/**,**/.*/**}';
export const MAX_STAGE_NOTES = 200;

/** A note found on disk, and when it last changed. */
export interface FoundNote {
	readonly file: string;
	readonly mtimeMs: number;
}

/** One workspace folder's notes, in the workspace's folder order. */
export interface FolderNotes {
	readonly folder: string;
	readonly notes: readonly FoundNote[];
}

export const NO_STAGE: AssistantStageView = { design: false, author: false, test: false };

/** The pipeline name of a note (`orders.design.md` → `orders`). */
export function noteName(note: string): string {
	return path.basename(note).replace(/\.design\.md$/, '');
}

/** The other files of a note's pipeline, by suffix (`<name><suffix>`, beside the note). */
const PIPELINE_SUFFIXES = ['.test-report.md', '.resources.yaml', '.env.example', '.yaml', '.yml', '.blobl'] as const;

/**
 * The note `file` belongs to: itself when it is a note; for a pipeline's file (`<name>.yaml`, its
 * `.test-report.md`, …) the `<name>.design.md` beside it, when that exists; otherwise none.
 */
export function noteOfFile(file: string, exists: (file: string) => boolean = fs.existsSync): string | undefined {
	const base = path.basename(file);
	if (isDesignNote(base)) {
		return exists(file) ? file : undefined;
	}
	const suffix = PIPELINE_SUFFIXES.find((s) => base.endsWith(s) && base.length > s.length);
	if (!suffix) {
		return undefined;
	}
	const note = path.join(path.dirname(file), `${base.slice(0, -suffix.length)}.design.md`);
	return exists(note) ? note : undefined;
}

/**
 * The note that sets the stage: `active` (the active editor's note, already resolved) when it is inside
 * one of the folders; otherwise, in the first folder that holds a note, the most recently modified one
 * (equal times: the first by path).
 */
export function chooseStageNote(folders: readonly FolderNotes[], active: string | undefined): string | undefined {
	if (active && folders.some((f) => isInside(f.folder, active))) {
		return active;
	}
	const first = folders.find((f) => f.notes.length > 0);
	if (!first) {
		return undefined;
	}
	return [...first.notes].sort((a, b) => b.mtimeMs - a.mtimeMs || (a.file < b.file ? -1 : a.file > b.file ? 1 : 0))[0].file;
}

/** The ticks a note gives: Design (its status `ready`), Author (its `.yaml`), Test (story 9: its test report's verdict `pass`). */
export function stageOfNote(note: string, read: (file: string) => string | null, exists: (file: string) => boolean = fs.existsSync): AssistantStageView {
	const text = read(note);
	if (text === null) {
		return NO_STAGE;
	}
	const dir = path.dirname(note);
	const name = noteName(note);
	return {
		design: designNoteStatus(text) === 'ready',
		author: exists(path.join(dir, `${name}.yaml`)),
		test: testPassed(path.join(dir, `${name}.test-report.md`), read),
	};
}

/**
 * Story 13: the ticks of an attached pipeline, from its own files: Author when the pipeline exists ("Author ✓
 * (existing)"), Design when the `<name>.design.md` beside it is `ready`, Test when its `<name>.test-report.md`'s
 * verdict is `pass`.
 */
export function stageOfPipeline(pipeline: string, read: (file: string) => string | null, exists: (file: string) => boolean = fs.existsSync): AssistantStageView {
	const note = noteOfFile(pipeline, exists);
	const text = note ? read(note) : null;
	return {
		design: text !== null && designNoteStatus(text) === 'ready',
		author: exists(pipeline),
		test: testPassed(path.join(path.dirname(pipeline), `${path.basename(pipeline).replace(/\.ya?ml$/, '')}.test-report.md`), read),
	};
}

/** Story 9: whether the report on disk says `**Verdict:** pass` (none, or another verdict: no). */
function testPassed(report: string, read: (file: string) => string | null): boolean {
	const text = read(report);
	return text !== null && testReportOf(text).verdict === 'pass';
}

function mtimeOf(file: string): number {
	try {
		return fs.statSync(file).mtimeMs;
	} catch {
		return -1;
	}
}

/**
 * The note that sets the stage now, from the folders' files (`findFiles`, at most `MAX_STAGE_NOTES` in all)
 * and the active editor's file; `undefined`: no note.
 */
export async function findStageNote(folders: readonly string[], activeFile: string | undefined): Promise<string | undefined> {
	const found: FolderNotes[] = [];
	let left = MAX_STAGE_NOTES;
	for (const folder of folders) {
		if (left <= 0) {
			found.push({ folder, notes: [] });
			continue;
		}
		let uris: vscode.Uri[] = [];
		try {
			uris = await vscode.workspace.findFiles(new vscode.RelativePattern(vscode.Uri.file(folder), STAGE_NOTES_GLOB), STAGE_NOTES_EXCLUDE, left);
		} catch {
			uris = [];
		}
		const notes = uris.filter((u) => u.scheme === 'file').map((u) => ({ file: u.fsPath, mtimeMs: mtimeOf(u.fsPath) })).filter((n) => n.mtimeMs >= 0);
		left -= notes.length;
		found.push({ folder, notes });
	}
	const active = activeFile ? noteOfFile(activeFile) : undefined;
	return chooseStageNote(found, active);
}
