// Story 8.8: the assistant's feature tools' port (`FeatureData`, `assistant/featureTools.ts`), filled from the
// extension's own objects, read now and read-only:
//   - the model: the file's open document (its cached parse) or its text on disk (never opened or shown),
//     detection's answer (an open document's entry or a session mark; a closed file: the pure rule), and
//     `buildPipelineModel` with the current schema's catalogue;
//   - Problems: `vscode.languages.getDiagnostics`, every source;
//   - environment variable names: the Environment view's `modelFor`, of which only each name, its source, its
//     state and whether the config uses it are copied (never a value), the missing names and the env file's note;
//   - Cloud: the Cloud view's `cachedPipelines()` (its cache, masked by it; no request);
//   - story 8.17, metrics: a file's local run through its `MetricsFeeds` feed, subscribed visible until it has a
//     summary (at once when a tab already shows one, else at the second reading), a terminal state, or
//     `LOCAL_METRICS_WAIT_MS`, and disposed in a `finally` (a feed bound to a Cloud pipeline is not touched:
//     never subscribed, never bound); a Cloud pipeline through its own source (`cloudMetricsSourceOf`, the access
//     held now), read twice the Cloud floor apart within `CLOUD_METRICS_WAIT_MS`, on the model of its deployed
//     config. No tab's feed or binding changes; no prompt;
//   - story 8.18, log errors: a file's local run through `RunController.outputOf` (its last 64 KiB, running or
//     stopped; `runLogErrors`), masked with the run's secret values; a Cloud pipeline through a reader of its
//     cluster's log with the access held now (`cloudLogReaderOf`), read in windows newest first over the last
//     `minutes` until more than `MAX_LOG_ERRORS` of the pipeline's ERROR records are found, the log's start or
//     `LOG_ERRORS_WAIT_MS`, its signal aborted in a `finally` (so its client is closed). No prompt, no set-up.

import * as fs from 'fs';
import * as vscode from 'vscode';
import { detect } from '../../core/detection';
import { buildPipelineModel, componentPaths } from '../../core/graph';
import { compactReading, figures, MAX_WINDOW_MS, metricRows, metricsSummary } from '../../core/metrics';
import { errorText } from '../../shared/errorText';
import type { LogRow } from '../../shared/logsProtocol';
import { runLogErrors } from '../../core/runLogErrors';
import { levelOf } from '../logs/filter';
import { atLogStart } from '../logs/history';
import { isLogReadError } from '../logs/logReader';
import type { LogRecord } from '../logs/logReader';
import { isPipelineRecord, licenseOrgOf, toLogRow } from '../logs/records';
import { activeSecretValues } from '../redpandaConnect/secretEnv';
import { isMetricsReadError } from '../metrics/source';
import type { CloudLogReaderTarget } from './cloudLogs';
import type { RunController } from './run';
import type { CloudMetricsTarget } from './cloudMetrics';
import type { MetricsFeeds, MetricsUpdate } from './metricsFeed';
import type { ComponentCatalog } from '../../core/catalogue';
import { parseYaml, type ParsedYaml } from '../../core/yamlPath';
import {
	type CloudData, type EnvData, type FeatureData, type FeatureEnvName, type FeatureLogError, type FeatureProblem, type LogErrorsData, MAX_LOG_ERRORS, type MetricsData,
	type ModelData, type ProblemSeverity,
} from '../assistant/featureTools';
import type { EnvironmentModel } from './environmentModel';
import { parsedDocument } from './parseCache';

export interface AssistantFeaturesOptions {
	readonly detection: { isDetected(uri: vscode.Uri): boolean; has(uri: vscode.Uri): boolean };
	readonly catalogue: () => ComponentCatalog | undefined;
	readonly environment: { modelFor(uri: vscode.Uri): EnvironmentModel };
	readonly cloud: {
		cachedPipelines(): CloudData;
		cloudMetricsSourceOf(pipelineId: string): CloudMetricsTarget;
		/** Story 8.18: a reader of a Cloud pipeline's log with the access held now. */
		cloudLogReaderOf(pipelineId: string): CloudLogReaderTarget;
	};
	/** Story 8.18: the local runs' output and phase. */
	readonly run: Pick<RunController, 'outputOf' | 'phaseOf'>;
	/** Story 8.18: how long a Cloud log read may take in all (default `LOG_ERRORS_WAIT_MS`; the test seam). */
	readonly logErrorsWaitMs?: () => number;
	/** Story 8.17: the files' metrics feeds (a local run's figures; the Cloud floor per cluster). */
	readonly metrics: Pick<MetricsFeeds, 'subscribe' | 'feedOf' | 'configOf' | 'lastCloudReadOf' | 'cloudReadStarted' | 'cloudTiming'>;
	/** Story 8.17: the time between a Cloud pipeline's two reads (default: the feeds' Cloud floor, 5 s; the test seam). */
	readonly cloudGapMs?: () => number;
	/** The Problems entries of a file (default: `vscode.languages.getDiagnostics`). */
	readonly diagnostics?: (uri: vscode.Uri) => readonly vscode.Diagnostic[];
}

/** Story 8.17: how long a local run's feed is waited on for a summary. */
export const LOCAL_METRICS_WAIT_MS = 6_000;
/** Story 8.17: how long a Cloud pipeline's two reads may take in all. */
export const CLOUD_METRICS_WAIT_MS = 15_000;

/** Story 8.18: how long a Cloud pipeline's log read may take in all. */
export const LOG_ERRORS_WAIT_MS = 20_000;
/** Story 8.18: the window of the log read at a time, newest first. */
export const LOG_ERRORS_WINDOW_MS = 60 * 60_000;

/** A recognisable error level in a record's JSON text (a cheap check before the record is shaped). */
const ERROR_LEVEL_TEXT = /"level"\s*:\s*"\s*(error|fatal|panic|critical)\s*"/i;
/** A component path as Redpanda Connect logs it (`root.pipeline.processors.0`), not a config file's. */
const COMPONENT_PATH = /^root(\.|\[|$)/;

/** Waits `ms`, or less when `signal` aborts. */
function sleep(ms: number, signal: AbortSignal): Promise<void> {
	return new Promise<void>((resolve) => {
		if (ms <= 0 || signal.aborted) {
			resolve();
			return;
		}
		const done = () => {
			clearTimeout(timer);
			signal.removeEventListener('abort', done);
			resolve();
		};
		const timer = setTimeout(done, ms);
		signal.addEventListener('abort', done);
	});
}

const SEVERITY: Readonly<Record<number, ProblemSeverity>> = {
	[vscode.DiagnosticSeverity.Error]: 'error',
	[vscode.DiagnosticSeverity.Warning]: 'warning',
	[vscode.DiagnosticSeverity.Information]: 'information',
	[vscode.DiagnosticSeverity.Hint]: 'hint',
};

/** The port over the extension's objects. */
export function assistantFeatures(options: AssistantFeaturesOptions): FeatureData {
	const diagnostics = options.diagnostics ?? ((uri: vscode.Uri) => vscode.languages.getDiagnostics(uri));
	/** The file's text and parse: its open document's (cached per version), else its text on disk. */
	const read = (file: string): { readonly uri: vscode.Uri; readonly text: string; readonly parsed: ParsedYaml | undefined; readonly open: boolean } => {
		const uri = vscode.Uri.file(file);
		const doc = vscode.workspace.textDocuments.find((d) => d.uri.toString() === uri.toString());
		if (doc) {
			return { uri, ...parsedDocument(doc), open: true };
		}
		const text = fs.readFileSync(file, 'utf8');
		return { uri, text, parsed: parseYaml(text), open: false };
	};
	const isPipeline = (r: ReturnType<typeof read>): boolean => (options.detection.isDetected(r.uri)
		|| (!(r.open && options.detection.has(r.uri)) && /\.ya?ml$/i.test(r.uri.fsPath) && detect(r.text, false, r.uri.path)));
	/** Not a YAML file: not read at all (a large log or binary is never read and parsed on the host thread). */
	const yamlFile = (file: string) => /\.ya?ml$/i.test(file);
	return {
		pipelineModel: async (file): Promise<ModelData> => {
			if (!yamlFile(file)) {
				return { kind: 'notPipeline' };
			}
			const r = read(file);
			if (!isPipeline(r)) {
				return { kind: 'notPipeline' };
			}
			const catalogue = options.catalogue();
			const model = buildPipelineModel(r.parsed, r.text, catalogue);
			const lineOf = (offset: number) => r.parsed?.lineCounter.linePos(offset).line ?? 1;
			const note = model.nodes.length > 0 ? undefined
				: !catalogue ? 'The model is empty: the component schema is not loaded yet (it needs the binary)'
					: (r.parsed?.docs[0]?.errors.length ?? 0) > 0 ? 'The model is empty: the YAML does not parse (see problems)'
						: 'The model is empty: no components found';
			return {
				kind: 'model',
				nodes: model.nodes.map((n) => ({
					id: n.id, role: n.role, line: lineOf(n.range[0]),
					...(n.component !== undefined ? { component: n.component } : {}),
					...(n.label !== undefined ? { label: n.label } : {}),
					...(n.caption !== undefined ? { caption: n.caption } : {}),
					...(n.parent !== undefined ? { parent: n.parent } : {}),
				})),
				edges: model.edges.map((e) => ({ source: e.source, target: e.target, ...(e.label !== undefined ? { label: e.label } : {}) })),
				...(note ? { note } : {}),
			};
		},
		problems: async (file): Promise<readonly FeatureProblem[]> => diagnostics(vscode.Uri.file(file)).map((d) => ({
			source: d.source ?? null,
			severity: SEVERITY[d.severity] ?? 'information',
			line: d.range.start.line + 1,
			message: d.message,
		})),
		envNames: async (file): Promise<EnvData> => {
			if (!yamlFile(file)) {
				return { kind: 'notPipeline' };
			}
			const r = read(file);
			if (!isPipeline(r)) {
				return { kind: 'notPipeline' };
			}
			const model = options.environment.modelFor(r.uri);
			// Only these four fields: a value (shown in the view or not) never leaves here.
			const names: FeatureEnvName[] = model.groups.flatMap((g) => g.variables.map((v) => ({ name: v.name, source: v.source, state: v.state, referenced: v.referenced })));
			return { kind: 'env', names, missing: [...model.missing], ...(model.envFileNote !== undefined ? { envFileNote: model.envFileNote } : {}) };
		},
		cloudPipelines: async () => options.cloud.cachedPipelines(),
		metrics: async (target): Promise<MetricsData> => {
			if (target.kind === 'pipeline') {
				return cloudMetrics(target.id);
			}
			if (!yamlFile(target.file) || !isPipeline(read(target.file))) {
				return { kind: 'notPipeline' };
			}
			return localMetrics(vscode.Uri.file(target.file));
		},
		logErrors: async (target): Promise<LogErrorsData> => (target.kind === 'pipeline' ? cloudLogErrors(target.id, target.minutes) : localLogErrors(target.file)),
	};

	/** Story 8.18: the error lines of a file's local run (see the header). */
	function localLogErrors(file: string): LogErrorsData {
		const uri = vscode.Uri.file(file);
		const output = options.run.outputOf(uri);
		if (output === undefined) {
			// Ran, but its terminal was closed (its output went with it).
			return options.run.phaseOf(uri) !== undefined ? { kind: 'terminalClosed' } : { kind: 'notRun' };
		}
		const secrets = activeSecretValues();
		const m = (text: string) => secrets?.mask(text) ?? text;
		const { items, total } = runLogErrors(output, MAX_LOG_ERRORS);
		return {
			kind: 'errors',
			items: items.map((e) => ({ ...e, level: m(e.level), message: m(e.message), ...(e.path !== undefined ? { path: m(e.path) } : {}) })),
			total, truncated: total > items.length, running: options.run.phaseOf(uri) === 'running', readAt: Date.now(),
		};
	}

	/** Story 8.18: a Cloud pipeline's ERROR records over the last `minutes` (see the header). */
	async function cloudLogErrors(pipelineId: string, minutes: number): Promise<LogErrorsData> {
		const target = options.cloud.cloudLogReaderOf(pipelineId);
		if (target.kind !== 'ok') {
			return target;
		}
		const abort = new AbortController();
		let timedOut = false;
		const deadline = setTimeout(() => {
			timedOut = true;
			abort.abort();
		}, options.logErrorsWaitMs?.() ?? LOG_ERRORS_WAIT_MS);
		const now = Date.now();
		const since = now - minutes * 60_000;
		const orgs = new Set<string>();
		/**
		 * The error records found, newest first per window, windows newest first; each record once. Kept as
		 * records and shaped at the end, so a `license_org` first seen later is masked in all of them.
		 */
		const found: { readonly record: LogRecord; readonly row: LogRow }[] = [];
		const seen = new Set<string>();
		const notRead = new Set<number>();
		const byTime = (a: { row: LogRow }, b: { row: LogRow }) => b.row.time - a.row.time;
		try {
			const first = await target.reader.logStart(abort.signal);
			let to = now;
			while (!abort.signal.aborted && to > since && found.length <= MAX_LOG_ERRORS) {
				const from = Math.max(to - LOG_ERRORS_WINDOW_MS, since);
				let window: { record: LogRecord; row: LogRow }[] = [];
				const end = await target.reader.range(pipelineId, from, to, (records) => {
					for (const r of records) {
						// The pipeline's records only (the topic holds every pipeline of the cluster).
						if (!isPipelineRecord(r, pipelineId)) {
							continue;
						}
						if (r.value === null || !ERROR_LEVEL_TEXT.test(r.value)) {
							// Not shaped, but its license_org is masked in the rows shaped later.
							const org = licenseOrgOf(r);
							if (org) {
								orgs.add(org);
							}
							continue;
						}
						const id = `${r.partition}:${r.offset}`;
						if (seen.has(id) || r.timestamp > now || (r.timestamp >= 0 && r.timestamp < since)) {
							continue;
						}
						// Shaped now for its level and time (and its license_org); shaped again at the end.
						const row = toLogRow(r, target.mask, orgs, target.exact);
						if (levelOf(row) === 'error') {
							seen.add(id);
							window.push({ record: r, row });
						}
					}
					// Only the newest few of a window are kept.
					if (window.length > 4 * MAX_LOG_ERRORS) {
						window = window.sort(byTime).slice(0, MAX_LOG_ERRORS + 1);
					}
				}, abort.signal);
				found.push(...window.sort(byTime));
				// Partitions given up (no records for the reader's time limit, or no leader): said, not taken as no errors.
				end.stalled?.forEach((p) => notRead.add(p));
				end.leaderless?.forEach((p) => notRead.add(p));
				if (atLogStart(end.start, first)) {
					break;
				}
				to = from;
			}
		} catch (err) {
			if (!timedOut) {
				const message = target.maskError(isLogReadError(err) ? err.message : errorText(err));
				return isLogReadError(err) && err.kind === 'signIn'
					? { kind: 'refused', cluster: target.cluster, message }
					: { kind: 'readError', cluster: target.cluster, message };
			}
		} finally {
			clearTimeout(deadline);
			// Closes the reader's client (the reader is this call's own).
			abort.abort();
		}
		const items = found.slice(0, MAX_LOG_ERRORS).map(({ record }): FeatureLogError => {
			// Shaped with every license_org the read saw.
			const row = toLogRow(record, target.mask, orgs, target.exact);
			const pathField = row.fields.find(([k]) => k === 'path')?.[1];
			const label = row.fields.find(([k]) => k === 'label')?.[1];
			const component = pathField !== undefined && COMPONENT_PATH.test(pathField) ? pathField : label;
			return { time: row.time, level: row.level, message: row.message, ...(component ? { path: component } : {}) };
		});
		return {
			kind: 'errors', items, truncated: found.length > MAX_LOG_ERRORS, readAt: now, ...(timedOut ? { timedOut: true } : {}),
			...(notRead.size > 0 ? { partitionsNotRead: [...notRead].sort((a, b) => a - b) } : {}),
			pipeline: { name: target.pipeline, cluster: target.cluster },
		};
	}

	/** Story 8.17: a local run's figures through the file's feed (see the header). */
	async function localMetrics(uri: vscode.Uri): Promise<MetricsData> {
		const feeds = options.metrics;
		// A tab on a Cloud pipeline: its feed is left alone (no subscriber added, so no read is brought forward).
		const bound = feeds.feedOf(uri)?.cloudBinding;
		if (bound) {
			return { kind: 'cloudBound', pipeline: bound.mask(bound.pipelineName), id: bound.pipelineId, cluster: bound.mask(bound.clusterName) };
		}
		// A Cloud bind made during the call (Show metrics): that pipeline named, masked by its binding.
		const boundNow = (): MetricsData => {
			const b = feeds.feedOf(uri)?.cloudBinding;
			return b ? { kind: 'cloudBound', pipeline: b.mask(b.pipelineName), id: b.pipelineId, cluster: b.mask(b.clusterName) } : { kind: 'noReading' };
		};
		let subscription: ReturnType<typeof feeds.subscribe> | undefined;
		let timer: ReturnType<typeof setTimeout> | undefined;
		try {
			return await new Promise<MetricsData>((resolve) => {
				let settled = false;
				let last: MetricsData = { kind: 'noReading' };
				const settle = (data: MetricsData) => {
					if (!settled) {
						settled = true;
						resolve(data);
					}
				};
				const check = (u: MetricsUpdate) => {
					if (settled) {
						return;
					}
					switch (u.state.kind) {
						case 'notRunning':
						case 'stopped':
							return settle({ kind: 'notRunning' });
						case 'notServed':
							return settle({ kind: 'notServed', reason: u.state.reason, cause: u.state.cause });
						case 'unreachable':
							return settle({ kind: 'unreachable', message: u.state.message });
						case 'noAccess':
						case 'refused':
							// A Cloud bind made meanwhile (Show metrics): not this file's run.
							return settle(boundNow());
						default:
							break;
					}
					if (u.source.kind === 'cloud') {
						return settle(boundNow());
					}
					if (!u.figures) {
						return;
					}
					const config = feeds.configOf(uri);
					const rows = metricRows(config?.model ?? { nodes: [], edges: [] }, config?.paths ?? new Map(), u.figures);
					const summary = metricsSummary(rows);
					last = { kind: 'metrics', rows, summary, intervalMs: u.intervalMs, ...(u.time !== undefined ? { readAt: u.time } : {}) };
					if (summary) {
						settle(last);
					}
				};
				timer = setTimeout(() => settle(last), LOCAL_METRICS_WAIT_MS);
				subscription = feeds.subscribe(uri, check, true);
				check(subscription.feed.update);
			});
		} finally {
			clearTimeout(timer);
			subscription?.dispose();
		}
	}

	/** Story 8.17: a Cloud pipeline's figures: two reads of its own source, the floor apart (see the header). */
	async function cloudMetrics(pipelineId: string): Promise<MetricsData> {
		const target = options.cloud.cloudMetricsSourceOf(pipelineId);
		if (target.kind !== 'ok') {
			return target;
		}
		const feeds = options.metrics;
		const gap = Math.max(options.cloudGapMs?.() ?? feeds.cloudTiming.minGapMs, 0);
		const abort = new AbortController();
		const deadline = setTimeout(() => abort.abort(), CLOUD_METRICS_WAIT_MS);
		const readOnce = async () => {
			// The floor is the cluster's, shared with the tabs' feeds (each read is the whole cluster's).
			const lastRead = feeds.lastCloudReadOf(target.clusterId);
			await sleep(lastRead === undefined ? 0 : lastRead + gap - Date.now(), abort.signal);
			if (abort.signal.aborted) {
				throw new Error('timed out');
			}
			feeds.cloudReadStarted(target.clusterId);
			return compactReading(await target.source.read(abort.signal));
		};
		try {
			// The second read waits on the floor, at least `gap` after the first (`cloudReadStarted`).
			const first = await readOnce();
			const second = await readOnce();
			const parsed = parseYaml(target.configYaml);
			const catalogue = options.catalogue();
			const model = buildPipelineModel(parsed, target.configYaml, catalogue);
			const paths = componentPaths(parsed, target.configYaml, catalogue);
			// The names and paths come from the deployed config and the endpoint's labels: the Cloud view's mask too.
			const m = target.mask;
			const rows = metricRows(model, paths, figures([first, second], MAX_WINDOW_MS)).map((r) => ({ ...r, name: m(r.name), path: m(r.path) }));
			return { kind: 'metrics', rows, summary: metricsSummary(rows), readAt: second.time, pipeline: { name: target.pipeline, cluster: target.cluster } };
		} catch (err) {
			if (abort.signal.aborted) {
				return { kind: 'timeout' };
			}
			const message = target.mask(isMetricsReadError(err) ? err.message : errorText(err));
			if (isMetricsReadError(err) && err.kind === 'refused') {
				return { kind: 'refused', cluster: target.cluster, message };
			}
			if (isMetricsReadError(err) && err.kind === 'notServed') {
				return { kind: 'cloudNotServed', cluster: target.cluster, message, noSeries: err.noSeries === true };
			}
			return { kind: 'unreachable', message };
		} finally {
			clearTimeout(deadline);
			// Ends this call's wait on a read still in flight (the source is this call's own: nothing else reads it).
			abort.abort();
		}
	}
}
