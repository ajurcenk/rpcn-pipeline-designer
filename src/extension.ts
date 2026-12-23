// Composition root (AD-15): creates the single "Redpanda Connect" output channel
// and wires the adapters. Activated on `onLanguage:yaml` and (story 68) `onLanguage:bloblang`.

import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import * as vscode from 'vscode';
import { BinaryState, LogLine, RedpandaConnect } from './adapters/redpandaConnect/binary';
import { BinaryNotifier } from './adapters/redpandaConnect/notify';
import { EnvSettingFiles, envSettingContent, setActiveEnvSettingFiles } from './adapters/redpandaConnect/envSetting';
import { SchemaStore } from './adapters/redpandaConnect/schema';
import { registerSchemaContributor, SchemaContributor } from './adapters/redhatYaml/contributor';
import { DetectionRegistry } from './adapters/vscode/detection';
import { LintDiagnostics } from './adapters/vscode/diagnostics';
import { BloblangDiagnostics } from './adapters/vscode/bloblangDiagnostics';
import { parseMapping } from './adapters/redpandaConnect/bloblang';
import { LintQuickFix } from './adapters/vscode/quickFix';
import { GapCompletionProvider } from './adapters/vscode/completion';
import { BLOBLANG_LANGUAGE_ID, BloblangProvider } from './adapters/vscode/bloblang';
import { SnippetCompletionProvider } from './adapters/vscode/snippets';
import { forgetDocument } from './adapters/vscode/parseCache';
import { RUN_COMMAND, RunController } from './adapters/vscode/run';
import { PipelineTests } from './adapters/tests/pipelineTests';
import { lintFile } from './adapters/redpandaConnect/lint';
import { GraphPanels } from './adapters/graphPanel/panels';
import { BloblangPanels } from './adapters/bloblangPanel/panels';
import { BloblangLensProvider } from './adapters/vscode/bloblangLens';
import { BloblBackLensProvider } from './adapters/vscode/bloblBackLens';
import { NEW_TEST_FILE_COMMAND, TestFileLensProvider } from './adapters/vscode/testFileLens';
import { BloblLinkProvider, OPEN_BLOBL_COMMAND, openBlobl } from './adapters/vscode/bloblLinks';
import { SecretVariables } from './adapters/vscode/secrets';
import { EnvHoverProvider } from './adapters/vscode/envHover';
import { UnsetVariables } from './adapters/vscode/unsetVariables';
import { commandSettings, describeArgsFailure, pipelineArgsEnvironment, resolveResourceFiles } from './adapters/redpandaConnect/args';
import { expandResourceEntry } from './adapters/redpandaConnect/resourceGlob';
import { DEFAULT_LICENSE_README_URL, EnvironmentView, LICENSE_README_ANCHOR } from './adapters/vscode/environmentView';
import { activeSecretValues, setActiveSecretValues } from './adapters/redpandaConnect/secretEnv';
import { CloudView, PRODUCTION_ENDPOINTS, UNREACHABLE_ENDPOINTS } from './adapters/vscode/cloudView';
import { assistantFeatures } from './adapters/vscode/assistantFeatures';
import { LogsPanel } from './adapters/vscode/logsPanel';
import { RunLogPanels } from './adapters/vscode/runLogsPanel';
import { PipelineLogs } from './adapters/vscode/pipelineLogs';
import { checkClient } from './adapters/logs/platformaticReader';
import type { JsonObject } from './core/schema';
import { catalogueOf } from './adapters/graphPanel/status';
import { MetricsFeeds, type MetricsConfig } from './adapters/vscode/metricsFeed';
import { MetricsPanel, SHOW_METRICS_COMMAND, type LoadedCloudPipeline } from './adapters/vscode/metricsPanel';
import { findMapping } from './adapters/vscode/cloudShared';
import { parsedDocument } from './adapters/vscode/parseCache';
import { buildPipelineModel, componentPaths } from './core/graph';
import { metricsTypeOf } from './core/metrics';
import { parseYaml } from './core/yamlPath';
import { AssistantAccess } from './adapters/vscode/assistantAccess';
import { AssistantView, maskHome } from './adapters/vscode/assistantView';
import { AssistantRuntime } from './adapters/vscode/assistantRuntime';
import { AssistantSkills } from './adapters/vscode/assistantSkills';
import { agentSdkHost } from './adapters/assistant/agentSdkHost';
import { agentFolders } from './adapters/assistant/env';
import { workingDirectoryFor } from './adapters/vscode/workingDirectory';
import { DesignLinks, DesignLinksLensProvider, DesignLinksMarks, DesignLinksStatus, HandoffLensProvider, OPEN_LINK_COMMAND, openLink } from './adapters/vscode/designLinks';

const OUTPUT_CHANNEL_NAME = 'Redpanda Connect';
export const REFRESH_SCHEMA_COMMAND = 'redpandaConnect.refreshSchema';

/** Logged when Refresh Schema finds no usable binary (2.8, retro A1). */
export const REFRESH_NO_BINARY_LINE = 'Refresh Schema: no usable Redpanda Connect binary, so there is no schema. Completion, hover and lint need one.';

/**
 * Refresh Schema (2.8): re-resolves the binary and regenerates the schema. With no usable binary
 * the user gets visible feedback: one log line and the binary warning again (same actions as at
 * activation). Open files follow the new schema without reopening (AD-10, AD-11).
 */
export async function refreshSchema(deps: {
	readonly schemaStore: { refresh(): Promise<unknown> };
	readonly binary: { readonly state: BinaryState; showBinaryWarning(): boolean };
	readonly log: (line: string) => void;
}): Promise<void> {
	await deps.schemaStore.refresh();
	if (deps.binary.state.kind !== 'ok') {
		deps.log(REFRESH_NO_BINARY_LINE);
		deps.binary.showBinaryWarning();
	}
}

/** Returned from `activate`; used by integration tests. */
export interface ExtensionApi {
	/** The single owner of `binaryState` (AD-9). */
	readonly redpandaConnect: RedpandaConnect;
	/** Resolves with the state after the activation-time resolution. */
	readonly activationResolved: Promise<BinaryState>;
	/** The single owner of the generated schema (AD-10). */
	readonly schemaStore: SchemaStore;
	/** Which open YAML documents are Redpanda Connect configs (AD-18). */
	readonly detection: DetectionRegistry;
	/** Lint on save (2.4); epic 3 reads `diagnosticsFor` / `onDidChangeDiagnostics`. */
	readonly lintDiagnostics: Pick<LintDiagnostics, 'diagnosticsFor' | 'onDidChangeDiagnostics'>;
	/** Live Bloblang syntax diagnostics (4.5); tests read its diagnostics and count its parses. */
	readonly bloblangDiagnostics: Pick<BloblangDiagnostics, 'diagnostics' | 'parseCount' | 'inFlight' | 'onDidParse' | 'onDidChangeDiagnostics'>;
	/** Run and Stop (2.7). */
	readonly run: RunController;
	/** Epic 9: the Testing view's pipeline tests; tests list, run and read results through it. */
	readonly pipelineTests: Pick<PipelineTests, 'controller' | 'discover' | 'listedFiles' | 'resultOf' | 'run' | 'runFile' | 'onDidFinishRun' | 'onDidChangeList'>;
	/** The pipeline graph panels, one per file (3.1); tests use `panelFor` as their seam. */
	readonly graphPanels: GraphPanels;
	/** The Bloblang test panels, one per mapping (4.2); tests use `panelFor` as their seam. */
	readonly bloblangPanels: BloblangPanels;
	/** The "▷ Test mapping" CodeLens (4.2); tests hear its refreshes (4.16). */
	readonly bloblangLens: Pick<BloblangLensProvider, 'onDidChangeCodeLenses'>;
	/** Story 9.5: the New test file CodeLens; tests hear its refreshes and replace its messages. */
	readonly testFileLens: Pick<TestFileLensProvider, 'onDidChangeCodeLenses' | 'ui'>;
	/** The design links (story 15): a pipeline's last `links` data, the runs started and going, and each update. */
	readonly designLinks: Pick<DesignLinks, 'dataFor' | 'runCount' | 'inFlight' | 'onDidUpdate'> & Pick<DesignLinksMarks, 'markFor'> & Pick<DesignLinksStatus, 'statusFor' | 'pickItems'>
		& { readonly status: Pick<DesignLinksStatus, 'pick' | 'info'> };
	/** The Red Hat YAML schema contributor's callbacks (AD-11). */
	readonly schemaContributor: SchemaContributor;
	/** Resolves with whether the `rpcn-schema` contributor was registered with Red Hat YAML. Never rejects. */
	readonly contributorRegistered: Promise<boolean>;
	/**
	 * Secret environment variables (ticket 30): set, remove (ticket 39: also the name) and clear
	 * without the input boxes. Only in `ExtensionMode.Test`: elsewhere any extension could read the
	 * values through it.
	 */
	readonly secrets?: Pick<SecretVariables, 'set' | 'remove' | 'removeName' | 'removeValueAndName' | 'declaredAt' | 'clear' | 'reload' | 'settled' | 'recordedKeys' | 'values' | 'onDidChange'>;
	/**
	 * The Environment view (ticket 31): its items, the config it shows, its refreshes, and its prompts
	 * and settings write to replace. Only in `ExtensionMode.Test`, as `secrets`: its items carry values.
	 */
	readonly environment?: Pick<EnvironmentView, 'items' | 'model' | 'modelFor' | 'configUri' | 'visible' | 'message' | 'refresh' | 'onDidRefresh' | 'ui' | 'writeSetting'
		| 'license' | 'licenseState' | 'licenseDefaultPath' | 'openExternal'>;
	/** Ticket 46: the unset variable Warnings and Run's check. Only in `ExtensionMode.Test`, as `environment`. */
	readonly unsetVariables?: Pick<UnsetVariables, 'diagnosticsFor' | 'forRun' | 'onDidUpdate'>;
	/**
	 * The Cloud view and deploy (ticket 5.2): its items, its prompts to replace, the three hosts' base
	 * URLs (production otherwise; unreachable in test mode until a suite sets its fake's), the deploy's
	 * poll interval, timeout and restart grace, the token cache, and the workspace folders a pipeline's tag
	 * is resolved in (ticket 5.5), and the pre-deploy check's lint, local version and catalogue (ticket 8),
	 * and (ticket 7.4) the metrics access and the Cloud metrics read's timeout.
	 * Only in `ExtensionMode.Test`.
	 */
	readonly cloud?: Pick<CloudView, 'items' | 'ui' | 'lint' | 'localVersion' | 'localCatalogue' | 'endpoints' | 'pollMs' | 'timeoutMs' | 'restartGraceMs' | 'tokens' | 'connected' | 'accountName' | 'ready'
		| 'connect' | 'disconnect' | 'deploy' | 'refresh' | 'expanded' | 'getChildren' | 'onDidChangeTreeData' | 'stored' | 'mask' | 'workspaceFolders' | 'getTreeItem'
		| 'logReader' | 'nodeVersion' | 'setUpLogAccess' | 'showLogs' | 'storedLogAccess' | 'removeLogAccess' | 'storedValue' | 'showLogsAroundError' | 'errorFollowUp'
		| 'forgetLogAccess' | 'storeAsAnotherWindow' | 'setUpMetricsAccess' | 'forgetMetricsAccess' | 'removeMetricsAccess' | 'storedMetricsAccess' | 'metricsTimeoutMs'
		| 'showMetrics'>;
	/**
	 * The Pipeline Logs tab (tickets 6.2, 6.3, 6.8): the shown pipeline, its kept rows and status, whether it
	 * reads, its range state, the cap and window to change, the posted messages, the menu's actions, Export…
	 * (`exportShown`) and its save dialog and messages seam (`ui`); and the bundled Kafka client's check
	 * (no native module). Only in `ExtensionMode.Test`.
	 */
	readonly logs?: Pick<LogsPanel, 'title' | 'statusText' | 'reading' | 'readingOlder' | 'visible' | 'rows' | 'droppedCount' | 'viewState' | 'cap' | 'windowMs' | 'errorWindowMs' | 'posted' | 'onDidChange' | 'chooseRange' | 'loadOlder' | 'setLive' | 'requestRetention' | 'setFilter' | 'around' | 'copyJson' | 'panelState' | 'retryDelaysMs' | 'retry' | 'stopReading' | 'setUpAccess' | 'chooseSlot' | 'exportShown' | 'ui'>
		& { checkClient: typeof checkClient };
	/** Story 75: the local run log tabs' test seams. Only in `ExtensionMode.Test`. */
	readonly runLog?: Pick<RunLogPanels, 'show' | 'isOpen' | 'posted' | 'rows' | 'viewStateOf' | 'droppedOf' | 'panelOf' | 'receive' | 'onDidChange' | 'ui' | 'exportUi' | 'ran' | 'ranUris'
		| 'showInView' | 'viewFile' | 'viewPosted' | 'viewRows' | 'viewStateOfView' | 'receiveView' | 'viewVisible' | 'viewDescription'>;
	/** Story 78: the one Show pipeline logs' resolver (its pick's seam). Only in `ExtensionMode.Test`. */
	readonly pipelineLogs?: Pick<PipelineLogs, 'show' | 'ui'>;
	/**
	 * The Pipeline Metrics tab's test seams (tickets 7.2–7.9). Only in `ExtensionMode.Test`.
	 */
	readonly metrics?: Pick<MetricsPanel, 'file' | 'state' | 'rows' | 'readCount' | 'visible' | 'title' | 'posted' | 'onDidChange' | 'show' | 'setSourceFactory' | 'receive' | 'windowMinutes' | 'actions'
		| 'ui' | 'readingRun' | 'unbind'>
		& { feeds: Pick<MetricsFeeds, 'feedOf' | 'cloudTiming'> };
	/**
	 * The RPCN AI Assistant view (story 8.1, AD-26): the view (its state, posted messages, `receive`, its
	 * approval prompt), the host factory each run uses (the suites' fake host), and the access a request
	 * sees (the key stored or removed, settings, the binary state and the folder held in memory). Only in
	 * `ExtensionMode.Test`.
	 */
	readonly assistant?: {
		readonly view: Pick<AssistantView, 'state' | 'posted' | 'receive' | 'run' | 'stop' | 'running' | 'runsStarted' | 'visible' | 'onDidChange' | 'ui' | 'accessState' | 'idleTimeoutMs'
			| 'keep' | 'undo' | 'openFileDiff' | 'openLink' | 'newConversation' | 'sessionKeys' | 'forgetSessionForTest' | 'conversationSession' | 'deleteStaleSessions' | 'refreshStage' | 'compareNotePrevious' | 'keptCopyBytes' | 'turnAction'
			| 'askAbout' | 'detach' | 'attached' | 'startChip' | 'openEditDiff' | 'pendingContent' | 'pickFixItem' | 'fixFromReport'>;
		readonly access: Pick<AssistantAccess, 'ui' | 'setUpAccess' | 'mask' | 'hasKey' | 'storedSecret' | 'testConnection' | 'forget' | 'chooseModel' | 'models' | 'modelPickItems'
			| 'failure' | 'settings' | 'endpoint' | 'endpointTimeoutMs' | 'now' | 'cachedModels'>;
		setHostFactory: AssistantView['setHostFactory'];
		setAccessForTest: AssistantView['setAccessForTest'];
		/** Story 8.2: the assistant runtime (its UI, the test overrides, install, remove and cancel). */
		readonly runtime: Pick<AssistantRuntime, 'ui' | 'setForTest' | 'install' | 'remove' | 'cancel' | 'view' | 'root' | 'manifest' | 'busy' | 'onDidChange' | 'termsDetail'>;
		/** Story 10: the latest skills (its UI, the test overrides, the two commands' work, the record). */
		readonly skills: Pick<AssistantSkills, 'ui' | 'setForTest' | 'tryLatest' | 'useBundled' | 'cancel' | 'root' | 'record' | 'latestCopy' | 'busy' | 'bundledSha' | 'repository'>;
	};
	/** Lines written to the output channel by this extension, in order. */
	outputLines(): readonly string[];
}

/** The VS Code side of the binary-missing notification: non-modal warning, browser, picker, user setting. */
export function createVsCodeNotifier(log: LogLine): BinaryNotifier {
	return {
		showWarning: (message, actions) => vscode.window.showWarningMessage(message, ...actions),
		openExternal: (url) => vscode.env.openExternal(vscode.Uri.parse(url)),
		pickBinary: async () => {
			const picked = await vscode.window.showOpenDialog({
				canSelectFiles: true,
				canSelectFolders: false,
				canSelectMany: false,
				openLabel: 'Set path',
				title: 'Redpanda Connect binary (rpk or redpanda-connect)',
			});
			const uri = picked?.[0];
			if (!uri) {
				return undefined;
			}
			if (uri.scheme !== 'file') {
				log(`Set path: only local files are supported; ignoring ${uri.toString()}.`);
				return undefined;
			}
			return uri.fsPath;
		},
		setBinaryPath: async (binaryPath) => {
			await vscode.workspace.getConfiguration('redpandaConnect')
				.update('binaryPath', binaryPath, vscode.ConfigurationTarget.Global);
			// `machine-overridable`: a workspace or folder value silently wins over the user value.
			const folder = vscode.workspace.workspaceFolders?.[0]?.uri;
			const inspected = vscode.workspace.getConfiguration('redpandaConnect', folder).inspect<string>('binaryPath');
			const override = inspected?.workspaceFolderValue !== undefined
				? { scope: 'folder', value: inspected.workspaceFolderValue }
				: inspected?.workspaceValue !== undefined
					? { scope: 'workspace', value: inspected.workspaceValue }
					: undefined;
			if (override) {
				log(`Set path: saved "${binaryPath}" to the user setting redpandaConnect.binaryPath, but the `
					+ `${override.scope} value "${override.value}" overrides it.`);
			}
		},
	};
}

/**
 * The editor features on YAML documents (2.5, 2.14, 2.16, 2.19, 2.10): Quick Fixes on lint findings, completion
 * where Red Hat returns none, Bloblang completion and hover, and pipeline snippets. All share one parse per
 * document version (`parseCache`), which is dropped when the document closes.
 */
function registerEditorProviders(schema: () => JsonObject | undefined, detection: DetectionRegistry): vscode.Disposable[] {
	const yaml: vscode.DocumentSelector = { language: 'yaml' };
	// Story 68: a `.blobl` file gets the Bloblang completion and hover too (only those).
	const yamlAndBloblang: vscode.DocumentSelector = [yaml, { language: BLOBLANG_LANGUAGE_ID }];
	const isDetected = (uri: vscode.Uri) => detection.isDetected(uri);
	const bloblang = new BloblangProvider({ schema, isDetected });
	return [
		vscode.languages.registerCodeActionsProvider(yaml, new LintQuickFix(schema), {
			providedCodeActionKinds: LintQuickFix.providedCodeActionKinds,
		}),
		vscode.languages.registerCompletionItemProvider(yaml, new GapCompletionProvider({ schema, isDetected })),
		vscode.languages.registerCompletionItemProvider(yamlAndBloblang, bloblang, ...BloblangProvider.triggerCharacters),
		vscode.languages.registerHoverProvider(yamlAndBloblang, bloblang),
		vscode.languages.registerCompletionItemProvider(yaml, new SnippetCompletionProvider(isDetected)),
		vscode.workspace.onDidCloseTextDocument((doc) => forgetDocument(doc.uri)),
	];
}

/**
 * Sets where the `redpandaConnect.env` env files go (ticket 29) and removes the ones no longer
 * current: those of no value this window's settings hold (the window's and each folder's). Only
 * here, since a command may still be starting on an older file.
 */
export function activateEnvSetting(storageDir: string, log: (line: string) => void): vscode.Disposable {
	const files = EnvSettingFiles.in(storageDir, log);
	setActiveEnvSettingFiles(files);
	const scopes = [undefined, ...(vscode.workspace.workspaceFolders ?? []).map((f) => f.uri)];
	const current = scopes
		.map((scope) => envSettingContent(vscode.workspace.getConfiguration('redpandaConnect', scope).get<unknown>('env', {})))
		.filter((c): c is string => c !== undefined);
	const failed = files.sweep(current);
	if (failed.length > 0) {
		log(`redpandaConnect.env: could not remove ${failed.length} old env file(s) in ${files.dir}.`);
	}
	return new vscode.Disposable(() => setActiveEnvSettingFiles(undefined));
}

export function activate(context: vscode.ExtensionContext): ExtensionApi {
	const channel = vscode.window.createOutputChannel(OUTPUT_CHANNEL_NAME);
	context.subscriptions.push(channel);

	const lines: string[] = [];
	// Story 8.1: the assistant's key (every value this window held) is masked too; the access is built below.
	let assistantMask: (text: string) => string = (text) => text;
	// Ticket 30: every loaded secret value is masked in the output channel (text from the binary may quote one).
	const log = (raw: string) => {
		const line = assistantMask(activeSecretValues()?.mask(raw) ?? raw);
		lines.push(line);
		channel.appendLine(line);
	};

	// `redpandaConnect.env` (ticket 29): the commands write its env file under global storage.
	context.subscriptions.push(activateEnvSetting(context.globalStorageUri.fsPath, log));
	// `redpandaConnect.secretEnv` (ticket 30): the values, loaded from the secret storage, for every command.
	const secrets = new SecretVariables({ store: context.secrets, memento: context.globalState, log });
	setActiveSecretValues(secrets.values);
	context.subscriptions.push(secrets, ...secrets.registerCommands(), new vscode.Disposable(() => setActiveSecretValues(undefined)));

	const redpandaConnect = new RedpandaConnect({ log, notifier: createVsCodeNotifier(log) });
	context.subscriptions.push(redpandaConnect);

	// Subscribed before the first resolution, so activation's `unresolved` → `ok` generates (or reads the cache).
	const schemaStore = new SchemaStore({ binary: redpandaConnect, storageUri: context.globalStorageUri, log });
	context.subscriptions.push(
		schemaStore,
		vscode.commands.registerCommand(REFRESH_SCHEMA_COMMAND, () => refreshSchema({ schemaStore, binary: redpandaConnect, log })),
	);

	const detection = new DetectionRegistry();
	context.subscriptions.push(detection);
	const schemaContributor = new SchemaContributor(schemaStore, detection);
	const contributorRegistered = registerSchemaContributor({ contributor: schemaContributor, log });

	// Live Bloblang parse errors (4.5, AD-21): their own collection; lint hides its duplicate.
	const bloblangDiagnostics = new BloblangDiagnostics({
		detection,
		binary: redpandaConnect,
		parse: (source, uri) => parseMapping(redpandaConnect.state, source, context.globalStorageUri.fsPath, { resource: uri, cwd: workingDirectoryFor(uri) }),
		// Bug 67: a folder-less file parses in its own folder, so its results are kept apart by that folder.
		cacheScope: (uri) => workingDirectoryFor(uri),
		log,
		secretsChanged: secrets.onDidChange,
	});
	const lintDiagnostics = new LintDiagnostics({
		detection,
		lint: (doc) => lintFile(redpandaConnect.state, doc.uri.fsPath, { cwd: workingDirectoryFor(doc.uri) }),
		log,
		bloblangErrors: bloblangDiagnostics,
	});
	context.subscriptions.push(lintDiagnostics, bloblangDiagnostics);
	context.subscriptions.push(...registerEditorProviders(() => schemaStore.current?.json, detection));

	// Ticket 46: Run refuses a config that would stop on unset variables (`unsetVariables`, built below with the Environment view).
	let unsetVariables: UnsetVariables | undefined;
	const run = new RunController({
		binary: redpandaConnect, detection, log, unsetVariables: (uri) => unsetVariables?.forRun(uri) ?? [],
		// Ticket 9: the running status bar item's Show pipeline metrics, through the tab's resolver.
		showMetrics: (uri) => vscode.commands.executeCommand(SHOW_METRICS_COMMAND, uri),
		// Story 75: the menu's Show pipeline logs (story 78: still the local run's log; story 79: at its newest error line;
		// story 80: in the Run Log view).
		showLog: (uri): Promise<void> => runLog.showInView(uri, { atError: true }),
	});
	context.subscriptions.push(run, ...run.registerCommands());
	// Story 75: each file's run log (its last 10,000 lines), fed by the run's output, and its Pipeline Logs tab.
	const runLog = new RunLogPanels({
		extensionUri: context.extensionUri, log, runs: run,
		mask: (text) => maskHome(text, [os.homedir(), process.env.HOME ?? '']),
		// Every secret value loaded in this window stays masked, also after it is removed.
		secretValues: () => activeSecretValues()?.valuesNow() ?? [],
		onMaskChanged: secrets.onDidChange,
		isConfig: (uri) => detection.isDetected(uri),
		// Story 80: the Run Log view follows the active pipeline file.
		onDidChangeDetection: detection.onDidChangeDetection,
	});
	context.subscriptions.push(runLog, ...runLog.register());
	// Epic 9: the pipelines' `rpk connect test` cases in the Testing view, and their Run (AD-27).
	const pipelineTests = new PipelineTests({ binary: redpandaConnect, log });
	context.subscriptions.push(pipelineTests);
	// The metrics feeds (tickets 7.2, 7.3, AD-25): one reader of the run's `/metrics` per file, shared by its
	// Pipeline Metrics tab and its graph, reading while either is visible.
	// Ticket 9: the Cloud view's loaded pipelines, for the tab's pick (the view is built below).
	let loadedCloudPipelines: () => readonly LoadedCloudPipeline[] = () => [];
	// Story 62 (C9): whether the Cloud view knows a pipeline is gone (the view is built below).
	let cloudPipelineGone: (clusterId: string, pipelineId: string) => boolean = () => false;
	// Bug 58: the Cloud view's data changed (connect, disconnect, refresh), for the tab's bind on opening (the view is built below).
	const cloudChanged = new vscode.EventEmitter<void>();
	context.subscriptions.push(cloudChanged);
	// Ticket 8: a config's own `.cloud.json` pipeline (the tab's mapped-pipeline button; story 62: a Cloud-bound feed's check).
	const mappingOf = async (uri: vscode.Uri) => {
		const at = await findMapping(uri.fsPath);
		if (at.kind !== 'own' || at.read.kind !== 'ok') {
			return undefined;
		}
		const m = at.read.mapping;
		return { clusterId: m.clusterId, pipelineId: m.pipelineId, cluster: m.clusterName ?? m.clusterId, pipeline: m.pipelineName ?? m.pipelineId };
	};
	// Story 62 (C12): read and parsed once per file version (and per change on disk), not per reading.
	const metricsConfig = metricsConfigReader({
		documents: () => vscode.workspace.textDocuments,
		readFile: (fsPath) => fs.readFileSync(fsPath, 'utf8'),
		stat: (fsPath) => fs.statSync(fsPath),
		schema: () => schemaStore.current?.json,
	});
	const metricsFeeds = new MetricsFeeds({
		log,
		run,
		configFor: metricsConfig,
		forgetConfig: (uri) => metricsConfig.forget(uri),
		onWillRenameFiles: vscode.workspace.onWillRenameFiles,
		// Story 62: renames are followed (before the graph panels, built below, hear them); a Cloud-bound feed
		// whose pipeline is gone or remapped goes back to the local run.
		onDidRenameFiles: vscode.workspace.onDidRenameFiles,
		onCloudChanged: cloudChanged.event,
		cloudPipelineGone: (clusterId, pipelineId) => cloudPipelineGone(clusterId, pipelineId),
		mappedPipelineOf: mappingOf,
	});
	// The Pipeline Metrics tab (ticket 7.2, AD-25): in the bottom panel next to Pipeline Logs.
	const metricsPanel = new MetricsPanel({
		extensionUri: context.extensionUri,
		log,
		feeds: metricsFeeds,
		// Ticket 8 (board 5): the state buttons' Show output and a not-running file's mapped Cloud pipeline.
		showOutput: () => channel.show(true),
		mappingOf,
		// Ticket 9: the resolver's runs, the active config, and the pick's Cloud pipelines (the Cloud view's loaded ones).
		runningUris: () => run.runningUris(),
		isConfig: (uri) => detection.isDetected(uri),
		cloudPipelines: () => loadedCloudPipelines(),
		onCloudChanged: cloudChanged.event,
	});
	context.subscriptions.push(metricsFeeds, metricsPanel, ...metricsPanel.register());
	// Ticket 9: the running status bar item shows the output rate while the tab reads that run (no read of its own).
	context.subscriptions.push(metricsPanel.onDidChange(() => run.setOutputRate(metricsPanel.readingRun)));

	const graphPanels = new GraphPanels({
		extensionUri: context.extensionUri,
		log,
		binary: redpandaConnect,
		schema: schemaStore,
		diagnostics: lintDiagnostics,
		// The same actions as the binary warning's (built on `createVsCodeNotifier(log)`).
		actions: redpandaConnect.actions,
		detection,
		memento: context.workspaceState,
		autoOpen: () => vscode.workspace.getConfiguration('redpandaConnect').get<boolean>('autoOpenGraph', true) !== false,
		// Ticket 7.3: the node figures, from the file's metrics feed.
		metrics: metricsFeeds,
	});
	context.subscriptions.push(graphPanels, ...graphPanels.registerCommands());

	// Test mapping (4.2, AD-21): a CodeLens per mapping / mutation processor and one panel per mapping.
	const bloblangPanels = new BloblangPanels({
		extensionUri: context.extensionUri,
		log,
		binary: redpandaConnect,
		// The graph's actions (4.15): the no-binary state's buttons.
		actions: redpandaConnect.actions,
		storageDir: context.globalStorageUri.fsPath,
		detection,
		// 4.17: a new test panel goes below the file's graph.
		graphColumn: (uri) => graphPanels.panelFor(uri)?.panel.viewColumn,
		// Bug 19: a placement waits for the file's graph lock sequence.
		graphSettled: async (uri) => {
			await graphPanels.panelFor(uri)?.lockSettled;
		},
	});
	// The lens counts each processor's samples (4.16) through the panels' store; it disposes its watchers.
	const bloblangLens = new BloblangLensProvider(detection, bloblangPanels.samples);
	// Story 69: a `.blobl`'s back lens, from the processors that load it (its own provider: the scan never holds up Test mapping).
	const bloblBackLens = new BloblBackLensProvider((blobl) => bloblangPanels.importersOf(blobl), detection);
	// Story 9.5: New test file on a pipeline with no tests.
	const testFileLens = new TestFileLensProvider(detection);
	// Story 69: a `from "<path>"` path of an existing file is a link and a definition.
	const bloblLinks = new BloblLinkProvider(detection);
	context.subscriptions.push(
		bloblangPanels,
		...bloblangPanels.registerCommands(),
		bloblangLens,
		// Story 68: a `.blobl` file's lens opens the panel of the processor that loads it.
		vscode.languages.registerCodeLensProvider([{ language: 'yaml' }, { language: BLOBLANG_LANGUAGE_ID }], bloblangLens),
		bloblBackLens,
		vscode.languages.registerCodeLensProvider({ language: BLOBLANG_LANGUAGE_ID }, bloblBackLens),
		testFileLens,
		vscode.languages.registerCodeLensProvider({ language: 'yaml' }, testFileLens),
		vscode.commands.registerCommand(NEW_TEST_FILE_COMMAND, (uri?: unknown) => testFileLens.newTestFile(uri)),
		vscode.languages.registerDocumentLinkProvider({ language: 'yaml' }, bloblLinks),
		vscode.languages.registerDefinitionProvider({ language: 'yaml' }, bloblLinks),
		vscode.commands.registerCommand(OPEN_BLOBL_COMMAND, (blobl?: unknown, pipeline?: unknown) => openBlobl(blobl, pipeline, log)),
	);

	// The Environment view (ticket 31): reads the four sources for the active config; writes through the settings and `secrets`.
	// Ticket 38: its License group's check runs the binary with the config's command line, its temporary config in global storage.
	const environment = new EnvironmentView({
		detection,
		secrets,
		log,
		binaryState: () => redpandaConnect.state,
		storageDir: context.globalStorageUri.fsPath,
		licenseReadmeUrl: licenseReadmeUrl(context.extension.packageJSON as { repository?: { url?: unknown } }),
	});
	context.subscriptions.push(environment, ...environment.register());
	// Ticket 46: a Warning at each `${NAME}` a local Run stops on, from the view's sources; its quick fix runs the view's Set.
	unsetVariables = new UnsetVariables({
		detection,
		inputsFor: (uri) => environment.inputsAt(uri),
		resourceFilesFor: (uri) => {
			const files = commandSettings(() => pipelineArgsEnvironment(uri)).files();
			return files.kind === 'ok' ? files.resourceFiles : [];
		},
		secretsChanged: secrets.onDidChange,
		log,
	});
	context.subscriptions.push(unsetVariables, vscode.languages.registerCodeActionsProvider({ language: 'yaml' }, unsetVariables, {
		providedCodeActionKinds: UnsetVariables.providedCodeActionKinds,
	}));
	// The variable hover (ticket 34), beside the Bloblang and YAML hovers: the view's model for the hovered config, read on each hover.
	context.subscriptions.push(vscode.languages.registerHoverProvider({ language: 'yaml' }, new EnvHoverProvider({
		isDetected: (uri) => detection.isDetected(uri),
		modelFor: (uri) => environment.modelFor(uri),
	})));

	// The Cloud view and Deploy (ticket 5.2, AD-23): the service account in the secret storage, the token in memory.
	const testMode = context.extensionMode === vscode.ExtensionMode.Test;
	// The Pipeline Logs tab (ticket 6.2, AD-24): in the bottom panel, next to Output.
	const logsPanel = new LogsPanel({ extensionUri: context.extensionUri, log });
	context.subscriptions.push(logsPanel, ...logsPanel.register());
	const cloud = new CloudView({
		store: context.secrets,
		log,
		endpoints: testMode ? UNREACHABLE_ENDPOINTS : PRODUCTION_ENDPOINTS,
		isDetected: (uri) => detection.isDetected(uri),
		// Ticket 5.7: a missing cloud secret's local value, as the binary would get it.
		localValues: (uri, names) => environment.localValues(uri, names),
		// Ticket 8: the pre-deploy check's lint (as lint on save), local version (the status bar's) and catalogue (the graph's).
		lint: (doc) => lintFile(redpandaConnect.state, doc.uri.fsPath, { cwd: workingDirectoryFor(doc.uri) }),
		localVersion: () => (redpandaConnect.state.kind === 'ok' ? redpandaConnect.state.version : undefined),
		catalogue: () => catalogueOf(schemaStore.current?.json),
		// Story 42: the resource files lint and Run pass the config (story 71: its own `<name>.resources.yaml` too), each entry expanded as the binary does (as `UnsetVariables.forRun`).
		resourceFiles: (uri) => {
			const files = resolveResourceFiles(pipelineArgsEnvironment(uri));
			if (files.kind !== 'ok') {
				return { kind: 'unusable', message: describeArgsFailure(files) };
			}
			// Each file once (two entries or a glob may name it twice), and never the config itself.
			const own = path.normalize(uri.fsPath);
			const expanded = files.files.flatMap((entry) => expandResourceEntry(entry)).map((f) => path.normalize(f));
			return { kind: 'ok', files: [...new Set(expanded)].filter((f) => f !== own) };
		},
		logs: logsPanel,
		// Ticket 7.5: Show metrics on a pipeline row opens the Pipeline Metrics tab on it.
		metrics: { showCloud: (binding) => metricsPanel.showCloud(binding) },
		// Story 78: Show pipeline logs with a file or nothing (the palette, the graph's button): the resolver.
		resolveLogs: (uri): Promise<unknown> => pipelineLogs.show(uri),
	});
	context.subscriptions.push(cloud, ...cloud.register());
	// Story 78: the one Show pipeline logs: the local run's log (story 75's tab) or a Cloud pipeline's.
	const pipelineLogs: PipelineLogs = new PipelineLogs({
		log,
		activeConfig: () => {
			const doc = vscode.window.activeTextEditor?.document;
			return doc && !doc.isUntitled && doc.uri.scheme === 'file' && detection.isDetected(doc.uri) ? doc.uri : undefined;
		},
		ran: (uri) => runLog.ran(uri),
		ranUris: () => runLog.ranUris(),
		// Story 80: a local run's log opens in the Run Log view.
		showLocal: (uri) => runLog.showInView(uri),
		showCloud: (configOf) => cloud.showLogs(undefined, {}, configOf),
		showCloudPipeline: (clusterId, id) => cloud.showLogs({ kind: 'pipeline', clusterId, id }),
		loadedPipelines: () => cloud.loadedPipelines(),
		// Run needs the document open (as the local tab's own Run).
		run: async (uri) => {
			await vscode.workspace.openTextDocument(uri);
			await vscode.commands.executeCommand(RUN_COMMAND, uri);
		},
	});
	loadedCloudPipelines = () => cloud.loadedPipelines();
	cloudPipelineGone = (clusterId, pipelineId) => cloud.pipelineGone(clusterId, pipelineId);
	context.subscriptions.push(cloud.onDidChangeTreeData(() => cloudChanged.fire()));

	// The RPCN AI Assistant (story 8.1, AD-26): its access (the key in the secret storage, masked in every
	// log line) and its view, in its own activity-bar container; each run's host is the embedded Agent SDK.
	const assistantAccess = new AssistantAccess({ store: context.secrets, log });
	assistantMask = (text) => assistantAccess.mask(text);
	// Story 8.2: the assistant runtime, installed by the user into global storage (never shipped). The
	// development override, the repository's node_modules, only in Development and Test (and not with
	// RPCN_ASSISTANT_DEV_RUNTIME=0, for trying the install from the dev host).
	const devRuntime = (context.extensionMode === vscode.ExtensionMode.Development || testMode) && process.env.RPCN_ASSISTANT_DEV_RUNTIME !== '0';
	let assistantRunning = () => false;
	const assistantRuntime = new AssistantRuntime({
		extensionUri: context.extensionUri,
		storageDir: context.globalStorageUri.fsPath,
		globalState: context.globalState,
		log,
		mask: (text) => maskHome(assistantAccess.mask(text), [os.homedir(), process.env.HOME ?? '']),
		...(devRuntime ? { devModules: path.join(context.extensionUri.fsPath, 'node_modules') } : {}),
		running: () => assistantRunning(),
	});
	// Story 10: the latest skills from GitHub (Try the latest skills…, Use the bundled skills).
	let assistantSkillsInUse: () => { readonly kind: string; readonly sha?: string } = () => ({ kind: 'bundled' });
	let assistantBinaryVersion: () => string | undefined = () => undefined;
	const assistantSkills = new AssistantSkills({
		extensionUri: context.extensionUri,
		storageDir: context.globalStorageUri.fsPath,
		log,
		mask: (text) => maskHome(assistantAccess.mask(text), [os.homedir(), process.env.HOME ?? '']),
		running: () => assistantRunning(),
		binaryVersion: () => assistantBinaryVersion(),
		inUse: () => assistantSkillsInUse(),
	});
	const assistantView = new AssistantView({
		skills: assistantSkills,
		runtime: assistantRuntime,
		extensionUri: context.extensionUri,
		storageDir: context.globalStorageUri.fsPath,
		log,
		access: assistantAccess,
		binaryState: () => redpandaConnect.state,
		onBinaryChange: redpandaConnect.onDidChange,
		hostFactory: agentSdkHost,
		// Story 8.7: a build does not open the graph of a file the user hid.
		graphHidden: (uri) => graphPanels.isHidden(uri),
		// Story 73: the test report card's Add test samples to Test mapping.
		addTestSamples: (pipeline) => bloblangPanels.addTestSamples(pipeline),
		// Epic 9, story 2: Show in Testing view runs a turn's test file through the Testing view's controller.
		unitTests: { runFile: (testFile) => pipelineTests.runFile(testFile) },
		// Story 8.8: the assistant's read-only feature tools read the model, Problems, the Environment view and the Cloud view's cache;
		// story 8.17: and the metrics; story 8.18: and the recent log errors.
		features: assistantFeatures({
			detection,
			catalogue: () => catalogueOf(schemaStore.current?.json),
			environment,
			cloud,
			// Story 8.17: `metrics` reads a file's feed (subscribed for the call) or a Cloud pipeline's own source.
			metrics: metricsFeeds,
			// Story 8.18: `log_errors` reads a file's run output or a Cloud pipeline's log with the access held now.
			run,
		}),
	});
	assistantRunning = () => assistantView.running;
	assistantSkillsInUse = () => {
		const copy = assistantView.skills();
		return copy.kind === 'latest' ? { kind: copy.kind, sha: copy.sha } : { kind: copy.kind };
	};
	assistantBinaryVersion = () => {
		const binary = assistantView.currentBinary();
		return binary.kind === 'ok' ? binary.version : undefined;
	};
	context.subscriptions.push(assistantAccess, ...assistantAccess.register(), assistantRuntime, ...assistantRuntime.register(), assistantSkills, ...assistantSkills.register(),
		assistantView, ...assistantView.register());

	// Design links (story 15): a pipeline's design note, test report and change proposal, from the assistant's
	// active skills copy's `rpcn_check.py links`, as line-1 lenses, a gutter mark, a status bar item with the detail,
	// diagnostics in their own collection, and a reverse lens on each hand-off file.
	const designLinks = new DesignLinks({
		detection,
		skillsDir: () => {
			const copy = assistantView.skills();
			return copy.kind === 'bad' ? undefined : copy.dir;
		},
		skillsChanged: assistantSkills.onDidChange,
		uvCacheDir: agentFolders(context.globalStorageUri.fsPath).UV_CACHE_DIR,
		log,
		mask: (text) => maskHome(text, [os.homedir(), process.env.HOME ?? '']),
	});
	// 8.15's manual check: an icon-only gutter mark on line 1, and a status bar item with the detail and a pick
	// of the hand-off files (no line-1 hover provider).
	const designLinkMarks = new DesignLinksMarks(designLinks, vscode.Uri.joinPath(context.extensionUri, 'media'));
	const designLinkStatus = new DesignLinksStatus(designLinks);
	context.subscriptions.push(
		designLinks,
		designLinkMarks,
		designLinkStatus,
		vscode.commands.registerCommand(OPEN_LINK_COMMAND, (file: string, line?: number) => openLink(file, line)),
		vscode.languages.registerCodeLensProvider({ language: 'yaml' }, new DesignLinksLensProvider(designLinks)),
		vscode.languages.registerCodeLensProvider(HandoffLensProvider.selector, new HandoffLensProvider(designLinks)),
	);

	return {
		redpandaConnect,
		activationResolved: redpandaConnect.refresh(),
		schemaStore,
		detection,
		lintDiagnostics,
		bloblangDiagnostics,
		run,
		pipelineTests,
		graphPanels,
		bloblangPanels,
		bloblangLens,
		testFileLens,
		designLinks: Object.assign(designLinks, {
			markFor: (uri: vscode.Uri) => designLinkMarks.markFor(uri),
			statusFor: () => designLinkStatus.statusFor(),
			pickItems: () => designLinkStatus.pickItems(),
			// Story 72: the status pick's seams (its quick pick, its message).
			status: designLinkStatus,
		}),
		schemaContributor,
		contributorRegistered,
		...(testMode ? { secrets, environment, unsetVariables, cloud, runLog, pipelineLogs, logs: Object.assign(logsPanel, { checkClient }), metrics: Object.assign(metricsPanel, { feeds: metricsFeeds }),
				assistant: {
					view: assistantView,
					access: assistantAccess,
					setHostFactory: (factory) => assistantView.setHostFactory(factory),
					setAccessForTest: (next) => assistantView.setAccessForTest(next),
					runtime: assistantRuntime,
					skills: assistantSkills,
				} } : {}),
		outputLines: () => [...lines],
	};
}

/**
 * A config as the metrics need it (`MetricsFeedsOptions.configFor`): the open document's text, else the
 * file's; its `metrics` type from disk (the run runs the saved file, not unsaved edits). Story 62 (C12):
 * kept per file, and read and parsed again only when the document's version, the file on disk (its
 * modification time and size) or the schema changed, not on each reading. Throws when there is neither
 * an open document nor a file. `forget` drops a file's entry (its feed released, or the file renamed).
 */
export function metricsConfigReader(deps: {
	readonly documents: () => readonly vscode.TextDocument[];
	readonly readFile: (fsPath: string) => string;
	readonly stat: (fsPath: string) => { readonly mtimeMs: number; readonly size: number };
	readonly schema: () => JsonObject | undefined;
}): ((uri: vscode.Uri) => MetricsConfig) & { forget(uri: vscode.Uri): void } {
	const kept = new Map<string, { readonly key: string; readonly schema: JsonObject | undefined; readonly config: MetricsConfig }>();
	const read = (uri: vscode.Uri): MetricsConfig => {
		const id = uri.toString();
		const doc = deps.documents().find((d) => d.uri.toString() === id);
		let disk: string;
		try {
			const stat = deps.stat(uri.fsPath);
			disk = `${stat.mtimeMs}:${stat.size}`;
		} catch (err) {
			if (!doc) {
				kept.delete(id);
				throw err;
			}
			disk = 'none';
		}
		const key = `${doc ? `open:${doc.version}` : 'closed'}|${disk}`;
		const schema = deps.schema();
		const hit = kept.get(id);
		if (hit && hit.key === key && hit.schema === schema) {
			return hit.config;
		}
		const { text, parsed } = doc ? parsedDocument(doc) : ((t: string) => ({ text: t, parsed: parseYaml(t) }))(deps.readFile(uri.fsPath));
		const catalogue = catalogueOf(schema);
		let saved = parsed;
		if (doc) {
			try {
				saved = parseYaml(deps.readFile(uri.fsPath));
			} catch {
				saved = undefined;
			}
		}
		const config: MetricsConfig = { model: buildPipelineModel(parsed, text, catalogue), paths: componentPaths(parsed, text, catalogue), metricsType: metricsTypeOf(saved) };
		kept.set(id, { key, schema, config });
		return config;
	};
	// Story 62: a file's entry goes with its feed (released, or renamed away).
	return Object.assign(read, { forget: (uri: vscode.Uri) => { kept.delete(uri.toString()); } });
}

/** Ticket 38: the README's license section, from `package.json`'s repository (else the default). */
export function licenseReadmeUrl(packageJson: { repository?: { url?: unknown } } | undefined): string {
	const url = packageJson?.repository?.url;
	return typeof url === 'string' && /^https:\/\//.test(url)
		? `${url.replace(/\.git$/, '').replace(/\/+$/, '')}#${LICENSE_README_ANCHOR}`
		: DEFAULT_LICENSE_README_URL;
}

export function deactivate() {}
