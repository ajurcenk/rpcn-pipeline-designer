// Story 78: the one Show pipeline logs (`redpandaConnect.cloud.showLogs`). A Cloud view row's argument goes
// straight to the Cloud view (that pipeline's log, as before); a file (the graph's button) or nothing (the
// palette) comes here, and this picks the log for the file:
//
// - the file: the `Uri` argument, else the active detected config on disk;
// - it ran in this window (the local run log store) and has no `.cloud.json` beside it: its local tab;
// - it has a `.cloud.json` (read now; a bad or an old shared one counts too, so its messages show) and did
//   not run: the Cloud flow for that file (Connect offered, the mapped pipeline, or the gone message and the pick);
// - both: a pick of its local run, its mapped Cloud pipeline and "Another Cloud pipeline…";
// - neither: a pick of "Run <file> and show its log" and "A Cloud pipeline…";
// - no file: nothing ran, the Cloud flow; else a pick of the files that ran, the Cloud pipelines the Cloud
//   view has loaded, and "A Cloud pipeline…".
//
// Escape on a pick opens nothing. An old VS Code (the Cloud logs' `notSupported`) affects only the Cloud
// choices: the Cloud view says so when one is chosen; a local log still opens.

import * as path from 'path';
import * as vscode from 'vscode';
import { errorText } from '../../shared/errorText';
import { findMapping } from './cloudShared';
import type { ShowLogsResult } from './cloudView';
import type { LoadedCloudPipeline } from './metricsPanel';

export const PIPELINE_LOGS_PICK_TITLE = 'Show pipeline logs';
export const ANOTHER_CLOUD_PIPELINE = 'Another Cloud pipeline…';
export const A_CLOUD_PIPELINE = 'A Cloud pipeline…';
/** "Local run · <file>". */
export const localRunLabel = (file: string) => `Local run · ${file}`;
/** "Redpanda Cloud · <pipeline> · <cluster>" (the names from the `.cloud.json`, its ids as fallback). */
export const mappedCloudLabel = (pipeline: string, cluster: string) => `Redpanda Cloud · ${pipeline} · ${cluster}`;
/** "Run <file> and show its log". */
export const runAndShowLabel = (file: string) => `Run ${file} and show its log`;

/** How Show pipeline logs ended (the command's result, for tests): the Cloud view's, or the local tab opened. */
export type PipelineLogsResult = ShowLogsResult | { readonly kind: 'local'; readonly uri: vscode.Uri };

/** A file's `.cloud.json` as the resolver sees it: none, or present (with its names when it could be read). */
export type LogsMapping =
	| { readonly kind: 'none' }
	| { readonly kind: 'mapped'; readonly file: string; readonly names?: { readonly pipeline: string; readonly cluster: string } };

/** What a pick's entry does. */
export type PipelineLogsChoice =
	| { readonly kind: 'local'; readonly uri: vscode.Uri }
	/** The Cloud flow for `uri`'s mapping (BOTH's Redpanda Cloud entry). */
	| { readonly kind: 'mapped'; readonly uri: vscode.Uri }
	/** The Cloud flow with no file: the pick of every cluster's pipelines. */
	| { readonly kind: 'anyCloud' }
	| { readonly kind: 'run'; readonly uri: vscode.Uri }
	| { readonly kind: 'loaded'; readonly pipeline: LoadedCloudPipeline };

export interface PipelineLogsPickItem {
	readonly label: string;
	readonly description: string;
	readonly choice: PipelineLogsChoice;
}

/** The pick's seam (`PipelineLogs.ui`). */
export interface PipelineLogsUi {
	pick(title: string, items: readonly PipelineLogsPickItem[]): Thenable<PipelineLogsPickItem | undefined>;
}

const defaultUi: PipelineLogsUi = {
	pick: async (title, items) => (await vscode.window.showQuickPick(items.map((i) => ({ label: i.label, description: i.description, item: i })), { title }))?.item,
};

export interface PipelineLogsOptions {
	readonly log: (line: string) => void;
	/** The active editor's config on disk (a detected file), if any. */
	readonly activeConfig: () => vscode.Uri | undefined;
	/** Whether `uri` ran in this window, and every file that did (the local run log store). */
	readonly ran: (uri: vscode.Uri) => boolean;
	readonly ranUris: () => readonly vscode.Uri[];
	/** `uri`'s `.cloud.json`, read now (default: `logsMappingOf`). */
	readonly mapping?: (uri: vscode.Uri) => Promise<LogsMapping>;
	/** Opens `uri`'s local run log tab. */
	readonly showLocal: (uri: vscode.Uri) => Promise<void>;
	/** The Cloud flow on the config `configOf` gives (none: the pick of every cluster's pipelines). */
	readonly showCloud: (configOf: () => vscode.Uri | undefined) => Promise<ShowLogsResult>;
	/** A Cloud pipeline's log, as from its row. */
	readonly showCloudPipeline: (clusterId: string, pipelineId: string) => Promise<ShowLogsResult>;
	/** The pipelines the Cloud view has already loaded (nothing is requested). */
	readonly loadedPipelines: () => readonly LoadedCloudPipeline[];
	/** Runs `uri` (Run, as from the editor). */
	readonly run: (uri: vscode.Uri) => Promise<unknown>;
	/** A file's folder as the pick says it (default: relative to the workspace). */
	readonly folderOf?: (uri: vscode.Uri) => string;
}

/** `uri`'s `.cloud.json` (bug 47's names too): present when it is there, read or not (a bad or a shared one counts). */
export async function logsMappingOf(uri: vscode.Uri): Promise<LogsMapping> {
	const at = await findMapping(uri.fsPath);
	if (at.kind === 'shared') {
		return { kind: 'mapped', file: at.file };
	}
	if (at.read.kind === 'none') {
		return { kind: 'none' };
	}
	if (at.read.kind === 'bad') {
		return { kind: 'mapped', file: at.file };
	}
	const m = at.read.mapping;
	return { kind: 'mapped', file: at.file, names: { pipeline: m.pipelineName ?? m.pipelineId, cluster: m.clusterName ?? m.clusterId } };
}

const NOT_STARTED: PipelineLogsResult = { kind: 'notStarted' };

export class PipelineLogs {
	/** The pick (a test seam). */
	ui: PipelineLogsUi = defaultUi;

	constructor(private readonly options: PipelineLogsOptions) {}

	/** Show pipeline logs for `uri` (default: the active config), as the header says. Never throws. */
	async show(uri?: vscode.Uri): Promise<PipelineLogsResult> {
		try {
			// Only a file on disk is a config here (an untitled or Cloud document can't run): else no file.
			const file = uri ? (uri.scheme === 'file' ? uri : undefined) : this.options.activeConfig();
			return file ? await this.showFile(file) : await this.showNoFile();
		} catch (err) {
			this.options.log(`Show pipeline logs failed: ${errorText(err)}`);
			return NOT_STARTED;
		}
	}

	private async showFile(uri: vscode.Uri): Promise<PipelineLogsResult> {
		const name = path.basename(uri.fsPath);
		const ran = this.options.ran(uri);
		const mapping = await (this.options.mapping ?? logsMappingOf)(uri).then((m) => m, (): LogsMapping => ({ kind: 'none' }));
		if (ran && mapping.kind === 'none') {
			return this.choose({ kind: 'local', uri });
		}
		if (!ran && mapping.kind === 'mapped') {
			return this.choose({ kind: 'mapped', uri });
		}
		if (mapping.kind === 'mapped') {
			const cloud = mapping.names ? mappedCloudLabel(mapping.names.pipeline, mapping.names.cluster) : `Redpanda Cloud · ${path.basename(mapping.file)}`;
			return this.pick([
				{ label: localRunLabel(name), description: this.folderOf(uri), choice: { kind: 'local', uri } },
				{ label: cloud, description: `mapped by ${path.basename(mapping.file)}`, choice: { kind: 'mapped', uri } },
				{ label: ANOTHER_CLOUD_PIPELINE, description: '', choice: { kind: 'anyCloud' } },
			]);
		}
		return this.pick([
			{ label: runAndShowLabel(name), description: this.folderOf(uri), choice: { kind: 'run', uri } },
			{ label: A_CLOUD_PIPELINE, description: '', choice: { kind: 'anyCloud' } },
		]);
	}

	private async showNoFile(): Promise<PipelineLogsResult> {
		const ran = this.options.ranUris();
		if (ran.length === 0) {
			return this.choose({ kind: 'anyCloud' });
		}
		return this.pick([
			...ran.map((uri): PipelineLogsPickItem => ({
				label: localRunLabel(path.basename(uri.fsPath)), description: this.folderOf(uri), choice: { kind: 'local', uri },
			})),
			...this.options.loadedPipelines().map((p): PipelineLogsPickItem => ({
				label: p.pipelineName, description: `Redpanda Cloud · ${p.clusterName}`, choice: { kind: 'loaded', pipeline: p },
			})),
			{ label: A_CLOUD_PIPELINE, description: '', choice: { kind: 'anyCloud' } },
		]);
	}

	private async pick(items: readonly PipelineLogsPickItem[]): Promise<PipelineLogsResult> {
		const picked = await this.ui.pick(PIPELINE_LOGS_PICK_TITLE, items);
		return picked ? this.choose(picked.choice) : NOT_STARTED;
	}

	private async choose(choice: PipelineLogsChoice): Promise<PipelineLogsResult> {
		switch (choice.kind) {
			case 'local':
				this.options.log(`Show pipeline logs: the local run log of ${path.basename(choice.uri.fsPath)}.`);
				await this.options.showLocal(choice.uri);
				return { kind: 'local', uri: choice.uri };
			case 'run':
				this.options.log(`Show pipeline logs: running ${path.basename(choice.uri.fsPath)}, then its local run log.`);
				await this.options.run(choice.uri);
				await this.options.showLocal(choice.uri);
				return { kind: 'local', uri: choice.uri };
			case 'mapped':
				return this.options.showCloud(() => choice.uri);
			case 'anyCloud':
				return this.options.showCloud(() => undefined);
			case 'loaded':
				return this.options.showCloudPipeline(choice.pipeline.clusterId, choice.pipeline.pipelineId);
		}
	}

	private folderOf(uri: vscode.Uri): string {
		return (this.options.folderOf ?? ((u: vscode.Uri) => vscode.workspace.asRelativePath(vscode.Uri.joinPath(u, '..'))))(uri);
	}
}
