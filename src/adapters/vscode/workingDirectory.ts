// The working directory every Redpanda Connect spawn for a file uses (ticket 67): the file's
// workspace folder, or the file's own folder when it has none. The binary opens a `from "<path>"`
// import relative to it, so parse, lint, the pre-deploy lint, Run and Test mapping all agree.

import * as path from 'path';
import * as vscode from 'vscode';

export type FolderLookup = (uri: vscode.Uri) => vscode.WorkspaceFolder | undefined;

/** The working directory for a spawn about `uri`; `folderOf` is the workspace-folder lookup (a test seam). */
export function workingDirectoryFor(uri: vscode.Uri, folderOf: FolderLookup = (u) => vscode.workspace.getWorkspaceFolder(u)): string {
	return folderOf(uri)?.uri.fsPath ?? path.dirname(uri.fsPath);
}
