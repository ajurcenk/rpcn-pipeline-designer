// The Bloblang test panel registry (ticket 4.2, AD-1, AD-5, AD-21): one WebviewPanel per mapping,
// keyed by the file's `uri.toString()` plus the processor's path, titled `Bloblang: <label, else
// path>`. It opens beside the YAML without taking focus (entry 10 settles the group); a second Test
// mapping on the same processor reveals it. The webview posts `ready` (again whenever it is
// recreated, since `retainContextWhenHidden` is off) and gets a `snapshot` of the processor, and
// a new snapshot whenever an edit changes the processor's kind or Bloblang. Each `run {content, meta}`
// runs the processor's current Bloblang, read from the open document then, on the content and its
// metadata through the AD-21 test run (4.7), and the panel gets the `result`. Runs are single flight
// per panel: an input that arrives during a run waits (only the latest one), and only the latest
// input's result is posted. Untitled files never run. The snapshot carries the binary's status and
// the samples (4.9).
// Ticket 4.8: each result's file positions come from 4.3's position map on the text the run used
// (`locate`); `goToLine` shows the YAML in its editor group with the cursor at that line's start,
// revealed in the centre; and while a panel's latest result is `failed` with a file line, that line
// ends with the shared end-of-line hint (`hint.ts`), which follows the mapping line through edits
// and clears on any other result, when the line leaves the processor, and when the panel closes.
// Ticket 4.15: every open panel gets `binary {status}` each time the binary state changes (AD-9),
// and the no-binary state's Install guide, Set path and Retry run the binary warning's own actions
// (`BinaryActions`, the graph's). A run that races a binary loss still gets the no-binary `error`.
// Ticket 4.9 (AD-22): the snapshot carries the mapping's saved samples and the selected one, from the
// config's samples file (`sampleStore.ts`), linked by the processor's label at open, else its path.
// `sampleAdded`, `sampleRenamed`, `sampleSwitched` and `inputEdited` change the file and post nothing
// back (the webview already shows the change). `sampleDeleted` asks first (a modal, `confirmDelete`),
// and on Delete the panel gets `samples`. A change the file can't take, or a file that can't be read, posts the file's state back
// (`samples: [], selected: null, samplesError: <reason>` when unreadable); a failed write shows
// `Couldn't save the samples: <reason>` and the config's panels get the file's state. An outside edit or a
// save of the file posts `samples` to the config's panels. The page's `data-samples` is the file's
// name (the "Saved in" line).
// Ticket 4.16 (AD-22): while the panel's processor has no label (and its samples are linked by its
// path), the snapshot carries `unlabelledPath`, and the webview offers Add label. `addLabelRequested`
// shows an input box (`askLabel`) prefilled with `<kind>_<N>` and checked with the binary's label rule,
// the document's labels and the samples file's label entries; on accept one edit inserts
// `label: <name>` as the processor's first key (the document is not saved), then the samples entry
// of the path, if any, is relinked to the label (`SampleStore.relink`); once it is, the panel's title,
// its link and a new snapshot follow. A processor that changed meanwhile, or an edit that did not
// apply, relinks nothing and shows the error; a relink that can't happen (the label taken, the file
// unreadable or not written) removes the inserted label again, keeps the path link and says why.
// Ticket 4.10 (AD-1, AD-22): each panel follows its processor through the document's changes
// (`processorTracking.ts`): its processor's map range is mapped through each change's
// `contentChanges`, and while the document parses all its panels are matched together, one panel per
// processor: by overlap, else by label; a removed panel by its last label, else by the same kind and
// Bloblang nearest its last path. While the YAML doesn't parse nothing is matched: the panels keep
// their processor, title and state (as the graph, AD-17), and runs use the last processor found. Its
// path, label, key (`uri#path`) and title follow, and a snapshot goes out when the title, kind,
// Bloblang or removed state changes. A processor that can't be found puts the panel in the removed
// state (the snapshot's `removed`): it keeps its last path, label, kind and Bloblang, runs nothing,
// and its hint clears. When the document closes with unsaved changes, each panel resets to its saved
// position (its label and path in the saved file) and is matched by it when the document opens again.
// On each save of the document, all of the config's panels whose
// processor's link (its label, else its path) differs from their samples link move their entries to
// the new links in one step (`SampleStore.relinkAll`); a link still taken moves nothing and says so
// (a panel with no samples to move keeps its link silently), and afterwards every panel of the
// config gets the file's samples. Until then a panel shows its samples under the old link. Two live
// panels never share a samples link: a removed panel whose link another panel took, or that comes
// back to a link a live panel has, is left with none (no samples, and a sample change says
// SAMPLES_WAIT_FOR_SAVE) until its next save. The hint is keyed by the panel itself, so it follows.
// Ticket 4.17 (AD-1, AD-22): as the graph's (`graphPanel/tabs.ts`), a panel closes once its file had a
// text tab and has none left, except while a rename of the file (or of a folder holding it, or onto
// it) is pending. A rename moves each panel of the renamed config to the new URI: its key, hint, samples
// watch, dirty-set entry and tracking (the panel is not reset or reopened, and the close of the old
// document the rename causes resets nothing); a panel landing on another panel's key closes; and the
// snapshot carries the new `fileName` and `samplesFile`. A single file's rename also renames its
// samples file (`SampleStore.moveFile`), unless the new one exists (both are left, and the user is
// told). Bug 24: a rename onto a config that existed (checked when it is announced) overwrote it, so
// that config's samples file goes to the OS trash and the moved one's takes its name; in a batch, a
// moved config whose content a later rename overwrote (not the name's winner) has its samples file
// moved to the trash. A failed trash leaves the files, and the user is told. Placement: a new panel
// goes into the test group (a group holding a test panel and no text editors or graph) when there is
// one; else, with the file's graph open, into a new group below the graph's group; else beside the
// YAML (never into a graph's group). Focus stays in the YAML.
// Ticket 4.11: `focusEditorRequested` (Esc in the panel, the graph's message) shows the YAML in its
// editor group and focuses it, with its cursor and selection unchanged; with no editor of it, nothing.
// Ticket 4.18 (AD-22): the snapshot names the previous step (`previousStep`: the `mapping` / `mutation`
// just before the processor in its own list, `previousSteps`), and `sampleFromPreviousRequested` runs
// the previous steps, from the nearest one with a selected sample up to the one before, each through
// the AD-21 runner (`runTest`) on the last one's output; the last output becomes a new selected sample
// "from <previousStep>" (made unique, again once if the name is taken meanwhile), saved and posted as
// `samples` (the webview runs it). A step that deletes the message or fails, a chain with no sample, a
// document with unsaved changes (samples are linked to the saved file) or one edited during the runs
// saves nothing and says so. One such request
// per panel at a time (another one meanwhile is ignored); the panel's own runs are untouched.
// Ticket 23: a document's top-level `input.generate` (not a broker) is the step before its
// `pipeline.processors[0]` (`previousSteps` on the unfiltered list): it starts the chain with its own
// run (16's empty message), and needs no sample; a processor's selected sample still starts it nearer.
// Ticket 16: a `generate` input's mapping (kind `generate`) has a panel too, from the lens, the
// command at the cursor and by path. It is output only: each `run` ignores the input it carries and
// runs the mapping on one empty message (`testConfig`'s `generate` run). It has no
// samples: it never reads, watches or writes the samples file, has no samples link (`ref`), its
// snapshot carries no `samplesFile`, `unlabelledPath` or `previousStep` (and the page no
// `data-samples`), a save moves nothing for it, and the sample intents (`sampleAdded`,
// `sampleRenamed`, `sampleSwitched`, `sampleDeleted`, `inputEdited`, `sampleFromPreviousRequested`,
// `addLabelRequested`) are refused (logged, nothing posted). Tracking keeps it on its side of the
// kinds (ticket 22's `sameSide`), so its kind never changes.
// Ticket 32: an `error` result may list the variables an unset `${VAR}` stopped the run on
// (`missingVariables`), and the webview offers Set NAME… for each. Each posted `result` has an `id`
// (ticket 36: one counter per panel), which the webview sends back with the request.
// `setVariableRequested {name, resultId}` for the id of the panel's latest posted result and a name
// that result lists (any other is logged and ignored) runs ticket 31's
// set action (`SET_MISSING_COMMAND`, for the name and the panel's config: plain or secret, as there);
// when it set a value, the panel gets `variableSet {name}` and the webview runs again with Run on
// change (as Retry's recovery does). A cancelled set, or a secret set under another name (its
// prefilled name can be edited), posts nothing. Nothing is offered once the webview drops its result
// (the no-binary or removed state), nor a name that secret masking would change. A reloaded webview's
// `ready` clears nothing (ticket 36): the id says which result the webview shows, so a result and a
// `ready` that cross do not lose its Set NAME….
// Story 68: Test mapping on a `.blobl` file (its lens, or the command in its editor) finds the
// processors that load it (`from "<path>"` from their pipeline's working directory: the open detected
// configs and the workspace's YAML files, `bloblImporters.ts`). One: that processor's panel opens, its
// YAML opened in the background when it is not open, with its samples. Several: a quick pick names each
// pipeline and processor (Esc opens nothing). None: a standalone panel on the file itself (key
// `<blobl>#`, title `Bloblang: <file>`), a `mapping` with an input and no samples (as a generate panel
// has none: no samples file, no watch, the sample intents refused, a save moves nothing). Every processor
// panel, however it was opened, whose mapping is only `from "<path>"` of a `.blobl` (from the pipeline's
// working directory) is linked to it: while the `.blobl` is open, each run inlines its text in place of
// the `from` line (so unsaved edits are tested), the snapshot shows that text and the `.blobl`'s name
// (also while VS Code has closed a config opened in the background), its error positions, Go to line,
// Esc and the end-of-line hint are in the `.blobl`, and each edit, open or close of the `.blobl` sends
// the panel a snapshot when it changes what it shows (the webview reruns with Run on change). Its run
// still uses the pipeline's working directory and settings.
// Story 69: the `.blobl` back lens's command (`openImporter`) opens the importing pipeline with the
// cursor on the processor's mapping line, through the same finder and pick (its own placeholder).
// Story 73: `addTestSamples` (the assistant's Add test samples to Test mapping) appends rpcn-test's
// `samples@1` inputs to the samples of the processors that load each `.blobl`, in one write, and
// the config's open panels get the file's samples (the store's own writes fire no `onDidChange`).
// Story 9.6 (epic 9): `addAsTestCaseRequested {resultId}` for the panel's latest posted result, an `ok` one whose
// input was not edited or run again since (any other is refused with NO_TEST_CASE_RUN, nothing written), turns
// that run's input, metadata and output into a case for the processor (`caseFromRun`, `targetOf`) named after
// the selected sample, and appends it through story 9.5's writer: to the pipeline's test file when it exists
// (its open document by an edit, else the file on disk), else to the pipeline's own top-level `tests:` (an edit
// of the open document), else a new test file with only that case. The file with the case opens (not a preview)
// in the pipeline editor's group with the case's name selected. A `tests:` that is not a list or a file that
// does not parse writes nothing and says so. Refused as the sample intents are (logged): a generate or
// standalone panel, and a processor in a later YAML document (its snapshot's `noTestCase`).

import * as path from 'path';
import * as vscode from 'vscode';
import {
	bloblangProcessorAt, bloblangProcessorByPath, bloblangProcessors, previousSteps, stepTitle, type BloblangProcessor,
} from '../../core/bloblangProcessors';
import { fromPathOf, fromTargetOf } from '../../core/bloblImporters';
import { plainPositions } from '../../core/bloblangPositions';
import { documentLabels, labelError, labelInsertion, suggestLabel, type TextInsertion } from '../../core/labelEdit';
import { caseFromRun, lastCaseNameRange, targetOf } from '../../core/testCaseFromSample';
import { mayHoldTests, testFileOf } from '../../core/testCases';
import { appendTestCase, newTestFileText, type TestCaseValue } from '../../core/testFileWriter';
import { parseYaml } from '../../core/yamlPath';
import { mapRange, matchProcessors, parses, type OffsetRange, type TextChange, type TrackedProcessor } from '../../core/processorTracking';
import {
	freeSampleName, inputMetaOf, linkOf, parseTestSamples, samplesFor, testSampleContent, type RelinkMove, type SampleChange, type SampleRef,
} from '../../core/samples';
import {
	parseBloblangWebviewMessage, type BinaryStatus, type BloblangHostMessage, type BloblangProcessorKind, type InputMeta,
} from '../../shared/bloblangProtocol';
import { errorText } from '../../shared/errorText';
import { BLOBLANG_VIEW_TYPE, holdsGraph, isTestGroup, newGroupNextTo, returnFocusTo, vscodeSource, type PanelSource } from '../graphPanel/groups';
import { webviewHtml } from '../graphPanel/html';
import { hasTextTab, isTextTabOf, overwrittenBy, PENDING_RENAME_MS, PendingRenames, renamedThrough, renameFate, renameWinners } from '../graphPanel/tabs';
import type { BinaryState } from '../redpandaConnect/binary';
import type { BinaryActions } from '../redpandaConnect/notify';
import { runMappingTest, type FilePosition, type MappingTestDependencies, type MappingTestOutcome } from '../redpandaConnect/bloblang';
import { activeSecretValues, WINDOW_SCOPE } from '../redpandaConnect/secretEnv';
import type { DetectionRegistry } from '../vscode/detection';
import { BLOBLANG_LANGUAGE_ID } from '../vscode/bloblang';
import { findImporters, importerSource, type BloblImporter } from '../vscode/bloblImporters';
import { SET_MISSING_COMMAND } from '../vscode/environmentView';
import { writeFailedMessage } from '../vscode/testFileLens';
import { parsedDocument } from '../vscode/parseCache';
import { workingDirectoryFor } from '../vscode/workingDirectory';
import { BloblangHints } from './hint';
import { legacySamplesUri, SampleStore, samplesUri, type DeleteFile, type SamplesAppend } from './sampleStore';

export const TEST_MAPPING_COMMAND = 'redpandaConnect.testMapping';
export { BLOBLANG_VIEW_TYPE };
/** Shown when Test mapping finds no mapping or mutation processor, or generate mapping (16), at the cursor. */
export const NO_MAPPING_AT_CURSOR = 'Put the cursor in a mapping or mutation processor, or a generate input\'s mapping.';
/** Shown when the CodeLens's processor or generate mapping is not in the open, detected document any more. */
export const NO_LONGER_THERE = 'That mapping is no longer there.';
/** The Delete modal's message and its button (4.9). */
export const deleteSampleMessage = (name: string): string => `Delete sample "${name}"?`;
export const DELETE_SAMPLE_BUTTON = 'Delete';
/** Shown (an error) when the samples file can't be written or deleted (4.9). */
export const couldNotSaveSamples = (reason: string): string => `Couldn't save the samples: ${reason}`;
/** Shown when Test mapping is used on an untitled file. */
export const SAVE_TO_TEST = 'Save the file to test its mappings.';
/** Add label's input box (4.16): its title and prompt. */
export const ADD_LABEL_TITLE = 'Add label';
export const addLabelPrompt = (processorPath: string): string =>
	`A label for the processor at ${processorPath}: its samples then follow it wherever it moves.`;
/** Shown (an error) when Add label writes nothing (4.16), with the reason. */
export const couldNotAddLabel = (reason: string): string => `Couldn't add the label: ${reason}`;
export const LABEL_PROCESSOR_CHANGED = 'the processor changed meanwhile.';
export const LABEL_EDIT_FAILED = 'the edit was not applied.';
export const labelSamplesUnreadable = (reason: string): string => `the samples file can't be read: ${reason}`;
export const labelSamplesNotSaved = (reason: string): string => `the samples could not be saved: ${reason}`;
export const labelInSamples = (label: string): string => `samples already use the label "${label}".`;
/** Shown (an error) when a save can't move the samples to the processor's new link (4.10). */
export const couldNotMoveSamples = (link: string, reason: string): string => `Couldn't move the samples to ${link}: ${reason}`;
export const SAMPLES_USE_IT = 'samples already use it.';
/** Shown when a panel with no samples link (4.10) gets a sample change. */
export const SAMPLES_WAIT_FOR_SAVE = 'This processor\'s samples can\'t be saved until the file is saved.';
/** Shown when a rename can't move the samples file (4.17): the new config's already exists. */
export const samplesNotMoved = (name: string): string => `Samples weren't moved: ${name} already exists.`;
/** From previous step (4.18): the new sample's name before it is made unique, and the messages. */
export const fromPreviousSampleName = (step: string): string => `from ${step}`;
export const previousDeleted = (step: string): string => `"${step}" deleted the message; no sample was saved.`;
export const previousFailed = (step: string, message: string): string => `"${step}" failed: ${message}`;
export const previousHasNoSample = (step: string): string => `"${step}" has no sample to run.`;
export const saveFirst = (file: string): string => `Save ${file} first: samples are linked to the saved file.`;
export const PREVIOUS_FILE_CHANGED = 'The file changed while the previous steps ran; try again.';
export const samplesUnreadable = (reason: string): string => `The samples file can't be read: ${reason}`;
/** Why From previous step's sample could not be added (4.18): its name was taken twice meanwhile. */
export const PREVIOUS_NAME_TAKEN = 'another sample took its name.';
/** The intents a generate mapping's panel refuses (16): its samples, Add label and (story 9.6) Add as test case. */
const SAMPLE_INTENTS: ReadonlySet<string> = new Set([
	'sampleAdded', 'sampleRenamed', 'sampleSwitched', 'sampleDeleted', 'inputEdited', 'sampleFromPreviousRequested', 'addLabelRequested',
	'addAsTestCaseRequested',
]);
/** Story 9.6: Add as test case with no successful run of the input shown (none yet, an error, or the input edited since). */
export const NO_TEST_CASE_RUN = 'Run the sample first: Add as test case needs a successful run of the input shown.';
/** Story 9.6: Add as test case with no sample selected (the case is named after it). */
export const NO_TEST_CASE_SAMPLE = 'Select a sample first: the test case is named after it.';
/** Story 9.6: the test file (or the pipeline's own `tests:`) could not take the case. */
export const testFileNotExtended = (file: string): string =>
	`The test file could not be extended: ${file}'s tests: is not a list, or the file does not parse. Nothing was written.`;
/** Story 9.6: Add as test case on a pipeline with no test file name (untitled, or not `.yaml` / `.yml`). */
export const TEST_CASE_NEEDS_SAVED_PIPELINE = 'Add as test case needs a saved pipeline (a .yaml or .yml file): save it and try again.';
/** Story 9.6: the case was appended. */
export const testCaseAdded = (name: string, file: string): string => `Added test case "${name}" to ${file}.`;

/**
 * Story 9.6: reads and writes test files on disk. `read` resolves `undefined` when the file does not exist and
 * rejects on any other failure.
 */
export interface TestFileStore {
	read(uri: vscode.Uri): Promise<string | undefined>;
	write(uri: vscode.Uri, text: string): Promise<void>;
}

/** The test file store on `vscode.workspace.fs`. */
const workspaceTestFiles: TestFileStore = {
	async read(uri) {
		try {
			return new TextDecoder().decode(await vscode.workspace.fs.readFile(uri));
		} catch (e) {
			if (e instanceof vscode.FileSystemError && e.code === 'FileNotFound') {
				return undefined;
			}
			throw e;
		}
	},
	async write(uri, text) {
		await vscode.workspace.fs.writeFile(uri, new TextEncoder().encode(text));
	},
};
/** A generate mapping's panel's samples watch (16): none. */
const NO_WATCH: vscode.Disposable = { dispose: () => undefined };
/** The quick pick's placeholder when several processors load a `.blobl` (story 68). */
export const PICK_IMPORTER_PLACEHOLDER = 'Several processors load this file: pick the one to test';

/** Story 69: the `.blobl` back lens's command: `[blobl, importer?]`. */
export const OPEN_IMPORTER_COMMAND = 'redpandaConnect.openBloblImporter';

/** Story 69: the back lens's quick pick placeholder when several processors load a `.blobl`. */
export const PICK_PIPELINE_PLACEHOLDER = 'Several processors load this file: pick the one to open';
/** How many of a panel's posted messages `posted` keeps (test seam). */
export const MAX_BLOBLANG_POSTED = 50;
/** Story 73: Add test samples to Test mapping's messages. */
export const noTestSamples = (file: string): string => `${file} holds no test samples to add.`;
export const testSamplesNotAdded = (reason: string): string => `The test samples were not added: ${reason}`;
/** Story 73: `Added 2 samples to shape` (several mappings: `…to shape, 1 sample to enrich`). */
export function addedTestSamplesText(added: readonly { readonly mapping: string; readonly count: number }[]): string {
	return `Added ${added.map((a) => `${a.count} sample${a.count === 1 ? '' : 's'} to ${a.mapping}`).join(', ')}`;
}
/** Story 73: the `samples@1` keys no processor of the pipeline loads. */
export const notLoadedText = (files: readonly string[]): string => `No mapping of the pipeline loads ${files.join(', ')}.`;

/** Story 73: what Add test samples to Test mapping did (`undefined`: nothing to add, or it failed). */
export interface TestSamplesAdded {
	readonly added: readonly { readonly mapping: string; readonly count: number }[];
	/** The `samples@1` keys that no processor loads. */
	readonly missing: readonly string[];
}

/** A rename's key in `BloblangPanels.targets` (bug 24). */
const targetKey = (from: vscode.Uri, to: vscode.Uri): string => `${from.toString()}\n${to.toString()}`;

/**
 * The slice of VS Code the Bloblang test panel registry and its panels reach themselves (story 55):
 * the workspace's document, file and rename events, `textDocuments`, `openTextDocument`, `applyEdit`,
 * `fs.stat` and `getWorkspaceFolder`; the window's tab groups, visible and active editors,
 * `showTextDocument` and `createWebviewPanel`; and `executeCommand`. The real API satisfies it
 * (`vscodeSource`, the default); unit tests pass a fake. Not through it: the samples store
 * (`SampleStore`: save events, `fs`, its file watchers) and the end-of-line hints (`BloblangHints`:
 * visible editors, `textDocuments`, decorations) still use VS Code directly; prompts and messages
 * stay on their own seams (`showMessage`, `confirmDelete`, `askLabel`, else VS Code's), and
 * commands are registered on VS Code's own.
 */
export interface BloblangPanelsSource extends PanelSource {
	readonly workspace: Pick<typeof vscode.workspace,
		| 'onDidChangeTextDocument' | 'onDidSaveTextDocument' | 'onDidCloseTextDocument' | 'onDidOpenTextDocument'
		| 'onWillRenameFiles' | 'onDidRenameFiles' | 'textDocuments' | 'openTextDocument' | 'applyEdit' | 'getWorkspaceFolder'
		| 'findFiles' | 'asRelativePath'>
		& { readonly fs: Pick<vscode.FileSystem, 'stat' | 'readFile'> };
	readonly window: Pick<typeof vscode.window,
		| 'tabGroups' | 'visibleTextEditors' | 'activeTextEditor' | 'onDidChangeActiveTextEditor' | 'showTextDocument' | 'createWebviewPanel'
		| 'showQuickPick'>;
}

/** Whether `uri` is a file (bug 24); `false` when it is missing or can't be read. */
async function isFile(uri: vscode.Uri, source: BloblangPanelsSource): Promise<boolean> {
	try {
		return ((await source.workspace.fs.stat(uri)).type & vscode.FileType.File) !== 0;
	} catch {
		return false;
	}
}

/** The tab title of a processor's panel. */
export function bloblangTitle(processor: Pick<BloblangProcessor, 'label' | 'path'>): string {
	return `Bloblang: ${processor.label ?? processor.path}`;
}

/** One mapping's panel, as seen by tests (the host-side seam). */
export interface BloblangPanelHandle {
	readonly uri: vscode.Uri;
	/** The path of the processor it follows now (4.10); while removed, its last path. */
	readonly path: string;
	/** Whether its processor can't be found (the removed state, 4.10). */
	readonly removed: boolean;
	readonly panel: vscode.WebviewPanel;
	/** The last MAX_BLOBLANG_POSTED messages posted to the webview, in order. */
	readonly posted: readonly BloblangHostMessage[];
	/** Handles `message` as if the webview had posted it; resolves once its reply is posted. */
	receive(message: unknown): Promise<void>;
}

/** Runs one test (the AD-21 adapter in production). */
export type MappingTestRunner = (
	state: BinaryState,
	kind: BloblangProcessorKind,
	source: string,
	content: string,
	meta: InputMeta,
	storageDir: string,
	deps: MappingTestDependencies,
) => Promise<MappingTestOutcome>;

/** The next hint key: one per panel, so its hint follows it through path changes (4.10). */
let nextHintKey = 0;

/** The processor at a panel's path and the document text it was read from. */
interface Current {
	readonly processor: BloblangProcessor | undefined;
	/** The document's text when the processor was read: the base of its position map. */
	readonly text: string;
	/** Every Bloblang entry of that text, `generate` mappings included (16); 4.18's previous steps are among its processors. */
	readonly processors: readonly BloblangProcessor[];
}

/** One run's input: the message content and its metadata. */
interface TestInput {
	readonly content: string;
	readonly meta: InputMeta;
}

export interface BloblangPanelsOptions {
	readonly extensionUri: vscode.Uri;
	readonly log: (line: string) => void;
	/** The current binary and its changes (AD-9): `RedpandaConnect` in production. */
	readonly binary: { readonly state: BinaryState; readonly onDidChange: vscode.Event<BinaryState> };
	/**
	 * The binary warning's actions, run by the no-binary state's buttons (AD-9): `RedpandaConnect.actions`
	 * in production, as the graph's. `undefined`: the buttons do nothing.
	 */
	readonly actions: BinaryActions | undefined;
	/** Where temporary test configs are written: the extension's global storage. */
	readonly storageDir: string;
	/** Which files are Redpanda Connect configs (AD-18): only their processors are tested. */
	readonly detection: Pick<DetectionRegistry, 'isDetected'>;
	/** Test seam: the test runner; `undefined`: `runMappingTest`. */
	readonly run?: MappingTestRunner;
	/**
	 * Shows a message, an information one unless `kind` is `error`; `undefined`:
	 * `window.showInformationMessage` / `window.showErrorMessage`.
	 */
	readonly showMessage?: (message: string, kind?: 'info' | 'error') => void;
	/**
	 * Asks whether to delete the sample `name` (4.9); `undefined`: a modal warning,
	 * `Delete sample "<name>"?` with Delete.
	 */
	readonly confirmDelete?: (name: string) => Promise<boolean>;
	/**
	 * Sets a missing variable for a config (ticket 32): the name a value was set for, `undefined` when
	 * none was. `undefined`: ticket 31's `SET_MISSING_COMMAND`.
	 */
	readonly setVariable?: (name: string, config: vscode.Uri) => Promise<string | undefined>;
	/**
	 * Asks for a label (4.16): `value` prefilled, `validate` the input box's check (`undefined`: valid);
	 * resolves with the accepted name, `undefined` on Esc. `undefined`: `window.showInputBox`.
	 */
	readonly askLabel?: (request: LabelRequest) => Promise<string | undefined>;
	/**
	 * The column of `config`'s open graph panel, if any (4.17: a new test panel goes below it).
	 * `undefined`: no graph is known.
	 */
	readonly graphColumn?: (config: vscode.Uri) => vscode.ViewColumn | undefined;
	/**
	 * Resolves when `config`'s graph lock sequence has ended (its `lockSettled`), at once with no
	 * graph (bug 19): a placement waits for it, so that the two never move focus at the same time.
	 */
	readonly graphSettled?: (config: vscode.Uri) => Promise<void>;
	/**
	 * Test seam (4.13, RENAME_NEVER): how long an announced rename that is never reported stays
	 * pending. `undefined`: `PENDING_RENAME_MS`.
	 */
	readonly pendingRenameMs?: number;
	/**
	 * Test seam (bug 24, TRASH_FAILS): deletes the samples files a rename moves to the OS trash.
	 * `undefined`: `vscode.workspace.fs.delete`.
	 */
	readonly deleteFile?: DeleteFile;
	/** The VS Code API the registry reaches (story 55). `undefined`: the real one. */
	readonly source?: BloblangPanelsSource;
	/**
	 * Story 68: the processors that load a `.blobl` file. `undefined`: the open detected configs and
	 * the workspace's YAML files (`findImporters`).
	 */
	readonly findImporters?: (blobl: vscode.Uri) => Promise<readonly BloblImporter[]>;
	/** Story 68: picks one of several importers; `undefined` on Esc. `undefined`: a quick pick. */
	readonly pickImporter?: (importers: readonly BloblImporter[], placeHolder: string) => Promise<BloblImporter | undefined>;
	/** Story 9.6: reads and writes test files that are not open. `undefined`: `vscode.workspace.fs`. */
	readonly testFiles?: TestFileStore;
}

/** Story 68: how a panel stands to a `.blobl` file. */
interface PanelLink {
	/** A standalone panel on a `.blobl` that no processor loads: the file itself is the mapping. */
	readonly standalone?: boolean;
}

/** What Add label's input box shows and checks (4.16). */
export interface LabelRequest {
	readonly title: string;
	readonly prompt: string;
	readonly value: string;
	readonly validate: (name: string) => string | undefined;
}

class BloblangPanel implements BloblangPanelHandle {
	readonly posted: BloblangHostMessage[] = [];
	/** The latest input waiting for the run in flight to end (single flight); `undefined`: none. */
	private pending: TestInput | undefined;
	/** The run loop in flight, if any. */
	private loop: Promise<void> | undefined;
	/** What the last snapshot showed (`sourceKey`), so that an edit elsewhere sends nothing. */
	private sentSource: string | undefined;
	/**
	 * The latest `failed` result with a file line: its mapping line and that line's text in the
	 * source the run used; `undefined`: no hint.
	 */
	private hint: { readonly line: number; readonly text: string; readonly file: vscode.Uri } | undefined;
	/** The file the latest posted result's positions are in (story 68: a linked `.blobl`, else the config). */
	private resultFile: vscode.Uri | undefined;
	private disposed = false;
	/** While Add label writes the label and relinks (4.16): sample changes wait for it, documentChanged posts nothing. */
	private labelling: Promise<void> | undefined;
	/** While a save moves the samples to the new link (4.10): sample changes wait for it. */
	private relinking: Promise<void> | undefined;
	/** While From previous step runs (4.18): another request is ignored. */
	private seeding = false;
	/**
	 * The latest posted result's id and the variables it offers to set (tickets 32, 36); none before
	 * the first result and once the webview drops its result (the no-binary or removed state was posted).
	 */
	private offered: { readonly id: number; readonly names: readonly string[] } | undefined;
	/** The next posted result's id (ticket 36). */
	private nextResultId = 0;
	/**
	 * Story 9.6: the latest posted result when it is `ok`: its id, the input it ran on and its output; none once
	 * the input is edited or run again with another one, and when the webview drops its result.
	 */
	private lastOk: { readonly id: number; readonly content: string; readonly meta: InputMeta; readonly output: string } | undefined;
	/** Story 9.6: the panel's input now, as the last `run` or `inputEdited` gave it. */
	private input: TestInput | undefined;
	/** Story 9.6: while Add as test case writes: another request is ignored. */
	private addingTestCase = false;
	/** The path of the processor the panel follows (4.10); while removed, its last one. */
	path: string;
	/** Its label (4.10); while removed, its last one. */
	private label: string | undefined;
	/** Its kind and Bloblang (4.10); while removed, the last ones. */
	private kind: BloblangProcessorKind;
	private source: string;
	/** Its map range in the document now, mapped through each change (4.10); `undefined`: reset to its samples link. */
	private range: OffsetRange | undefined;
	/** The processor last found and the text it was read from (4.10): what runs use while the YAML doesn't parse. */
	private last: Current | undefined;
	/** Whether its processor can't be found (the removed state, 4.10). */
	removed = false;
	/** The panel's hint key: its own, whatever its path (4.10). */
	private readonly hintKey = `bloblang-hint-${nextHintKey++}`;
	private readonly subscription: vscode.Disposable;
	/** The watch on the config's samples file, held while the panel is open; a rename replaces it (4.17). */
	private watch: vscode.Disposable;
	/** Whether its file had a text tab (4.17): once it has none left, the panel closes. */
	hadTab: boolean;
	/** The 0-based document line its hint is on now, if any (4.17: a rename re-sets it). */
	private hintLine: number | undefined;
	/** The file its hint is on (story 68: a linked `.blobl`'s hint stays there through a rename of the config). */
	private hintFile: vscode.Uri | undefined;
	/** Story 68: a standalone panel on a `.blobl` no processor loads (its `uri`): the whole file is the mapping. */
	readonly standalone: boolean;
	/** Story 68: the `.blobl` its processor's mapping is `from` (as last read): runs inline its open text. */
	blobl: vscode.Uri | undefined;
	/**
	 * What links the panel to its saved samples: the processor's label at open, else its path (4.9);
	 * the label Add label wrote (4.16); the processor's link at the last save that moved it (4.10).
	 * `undefined`: none, as another live panel has its link (4.10); it gets one at the next save.
	 */
	ref: SampleRef | undefined;
	/**
	 * Where its processor is in the saved file (4.10): its label and path as of the open, the last save,
	 * or the last match in a document with no unsaved changes. A close with unsaved changes resets to it.
	 */
	private saved: SampleRef;

	/** Story 73: where its processor is in the saved file (`saved`): what a processor parsed from the saved file matches. */
	get savedRef(): SampleRef {
		return this.saved;
	}

	constructor(
		public uri: vscode.Uri,
		processor: BloblangProcessor,
		text: string,
		processors: readonly BloblangProcessor[],
		readonly panel: vscode.WebviewPanel,
		private readonly owner: BloblangPanels,
		link: PanelLink = {},
	) {
		this.standalone = link.standalone === true;
		const { path, label } = processor;
		this.path = path;
		this.label = label;
		this.kind = processor.kind;
		this.source = processor.source;
		this.range = processor.range;
		this.last = { processor, text, processors };
		const ref: SampleRef = label !== undefined ? { label, path } : { path };
		// A generate mapping has no samples (16): no link and no watch; its kind never changes (sameSide).
		// Nor has a standalone `.blobl` panel (story 68).
		this.ref = this.sampleless ? undefined : ref;
		this.saved = ref;
		this.watch = this.sampleless ? NO_WATCH : owner.samples.watch(uri);
		this.hadTab = hasTextTab(uri.toString(), owner.source.window.tabGroups);
		this.subscription = panel.webview.onDidReceiveMessage((m) => this.receive(m));
		if (!this.standalone) {
			this.linkedDocument(this.last);
		}
	}

	async receive(message: unknown): Promise<void> {
		try {
			const msg = parseBloblangWebviewMessage(message);
			if (msg && this.sampleless && SAMPLE_INTENTS.has(msg.type)) {
				// A generate mapping has no samples and no Add label (16); nor has a standalone `.blobl` panel
				// (story 68), whose input edits are expected (its input lives only in the panel).
				if (!(this.standalone && msg.type === 'inputEdited')) {
					this.owner.log(`Test mapping: ${this.panel.title}: ${msg.type} ignored: ${this.standalone ? 'a .blobl no processor loads' : 'a generate mapping'} has no samples.`);
				}
				return;
			}
			if (msg && (msg.type === 'run' || msg.type === 'inputEdited')) {
				// Story 9.6: the input the panel shows now; a case needs the last successful run to be of it.
				this.input = { content: msg.content, meta: msg.meta };
			}
			if (msg?.type === 'ready') {
				await this.postSnapshot();
			} else if (msg?.type === 'run') {
				await this.run({ content: msg.content, meta: msg.meta });
			} else if (msg?.type === 'addAsTestCaseRequested') {
				await this.addAsTestCase(msg.resultId);
			} else if (msg?.type === 'goToLine') {
				// Story 68: in the file the result's positions are in (a linked `.blobl`).
				await this.owner.goToLine(this.resultFile ?? this.uri, msg.line);
			} else if (msg?.type === 'focusEditorRequested') {
				// Story 68: a linked `.blobl`'s editor, else (none) the config's.
				await this.owner.focusEditor(this.shown(this.current()).file, this.uri);
			} else if (msg?.type === 'installGuideRequested') {
				await this.owner.actions?.installGuide();
			} else if (msg?.type === 'setPathRequested') {
				await this.owner.actions?.setPath();
			} else if (msg?.type === 'retryRequested') {
				await this.owner.actions?.retry();
			} else if (msg?.type === 'setVariableRequested') {
				await this.setVariable(msg.name, msg.resultId);
			} else if (msg?.type === 'sampleAdded') {
				await this.change({ type: 'add', sample: { name: msg.name, content: '', meta: {} } });
			} else if (msg?.type === 'sampleRenamed') {
				await this.change({ type: 'rename', from: msg.from, to: msg.to });
			} else if (msg?.type === 'sampleSwitched') {
				await this.change({ type: 'select', name: msg.name });
			} else if (msg?.type === 'inputEdited') {
				await this.change({ type: 'edit', content: msg.content, meta: msg.meta });
			} else if (msg?.type === 'addLabelRequested') {
				await this.addLabel();
			} else if (msg?.type === 'sampleFromPreviousRequested') {
				await this.sampleFromPrevious();
			} else if (msg?.type === 'sampleDeleted') {
				if (await this.owner.confirmDelete(msg.name)) {
					await this.change({ type: 'delete', name: msg.name }, true);
				}
			}
		} catch (e) {
			this.fail(e);
		}
	}

	/** Maps its processor's range through a change of its document (4.10). */
	mapThrough(changes: readonly TextChange[]): void {
		if (this.range) {
			this.range = mapRange(this.range, changes);
		}
	}

	/**
	 * Its config was renamed to `uri` (4.17): the panel moves there with its tracking, hint and
	 * samples link; its samples watch follows. Synchronous, so the key is current at once.
	 */
	moveTo(uri: vscode.Uri): void {
		const old = this.uri;
		this.uri = uri;
		const watch = this.watch;
		this.watch = this.sampleless ? NO_WATCH : this.owner.samples.watch(uri);
		watch.dispose();
		if (this.resultFile?.toString() === old.toString()) {
			this.resultFile = uri;
		}
		// Its title (`Bloblang: <label ?? path>`) names no file: it stays (a standalone one's follows, story 68).
		if (this.standalone) {
			this.panel.title = standaloneTitle(uri);
		}
		// A hint on a linked `.blobl` (story 68) stays there.
		if (this.hintFile === undefined || this.hintFile.toString() === old.toString()) {
			this.hintFile = uri;
			this.owner.hints.set(this.hintKey, uri, this.hintLine);
		}
	}

	/** Story 68: its linked `.blobl` was renamed to `to`: the link, the last result's file and the hint follow. */
	moveBlobl(to: vscode.Uri): void {
		const old = this.blobl?.toString();
		this.blobl = to;
		if (old === undefined) {
			return;
		}
		if (this.resultFile?.toString() === old) {
			this.resultFile = to;
		}
		if (this.hint?.file.toString() === old) {
			this.hint = { ...this.hint, file: to };
		}
		if (this.hintFile?.toString() === old) {
			this.setHint(this.hintLine, to);
		}
	}

	/** What the panel tracks, for matching (4.10). */
	tracked(): TrackedProcessor {
		return {
			path: this.path, ...(this.label !== undefined ? { label: this.label } : {}), kind: this.kind, source: this.source,
			range: this.range, removed: this.removed,
		};
	}

	/**
	 * Follows the processor matched in `text` (4.10): its path, label, kind, Bloblang, range and title;
	 * none: the removed state, everything else kept. Synchronous, so the key is current at once.
	 */
	follow(found: BloblangProcessor | undefined, text: string, processors: readonly BloblangProcessor[]): void {
		if (!found) {
			this.removed = true;
			this.last = undefined;
			return;
		}
		this.removed = false;
		this.path = found.path;
		this.label = found.label;
		this.kind = found.kind;
		this.source = found.source;
		this.range = found.range;
		this.last = { processor: found, text, processors };
		const title = bloblangTitle(found);
		if (this.panel.title !== title) {
			this.panel.title = title;
		}
	}

	/** Its processor's place is the saved file's now (4.10): the document has no unsaved changes. */
	markSaved(): void {
		if (!this.removed && !this.isReset) {
			this.saved = this.link();
		}
	}

	/**
	 * Its document closed with unsaved changes (4.10): they are gone, so the panel resets to its saved
	 * position (label and path) and is matched by it when the document opens again.
	 */
	reset(): void {
		if (this.standalone) {
			// Story 68: the file itself is its mapping; there is nothing to match again.
			return;
		}
		this.path = this.saved.path;
		this.label = this.saved.label;
		this.range = undefined;
		this.last = undefined;
	}

	/** Whether it waits to be matched by its samples link (its document closed, 4.10). */
	get isReset(): boolean {
		return this.range === undefined;
	}

	/** Whether it tests a `generate` input's mapping (16): output only, no samples. */
	get generate(): boolean {
		return this.kind === 'generate';
	}

	/** Whether it has no samples: a generate mapping's (16) or a standalone `.blobl`'s (story 68). */
	get sampleless(): boolean {
		return this.generate || this.standalone;
	}

	/** Its processor's link now (4.10): its label, else its path. */
	link(): SampleRef {
		return this.label !== undefined ? { label: this.label, path: this.path } : { path: this.path };
	}

	/** Waits for Add label and a save's relink in flight, then holds sample changes until `done` is called (4.10). */
	async hold(): Promise<() => void> {
		await this.labelling;
		await this.relinking;
		let done!: () => void;
		this.relinking = new Promise((resolve) => (done = resolve));
		return () => {
			this.relinking = undefined;
			done();
		};
	}

	/** The panel's document changed: a snapshot when its title, kind, Bloblang or removed state changed. */
	async documentChanged(): Promise<void> {
		try {
			const current = this.current();
			this.updateHint();
			// While Add label runs, its own snapshot follows the relink.
			if (!this.labelling && this.sourceKey(current) !== this.sentSource) {
				await this.postSnapshot();
			}
		} catch (e) {
			this.fail(e);
		}
	}

	/** The binary state changed (4.15): its status, as the panel shows it. */
	binaryChanged(): Promise<void> {
		const status = this.owner.binaryStatus();
		if (status !== 'ok') {
			// The webview hides the failed result with no binary: its hint goes too, for good.
			this.hint = undefined;
			this.setHint(undefined);
		}
		// `post` logs a failed post; it never throws.
		return this.post({ type: 'binary', status });
	}

	/**
	 * What a snapshot shows: the title, the kind, the Bloblang, whether the offer shows, the removed
	 * state (4.10) and the previous step (4.18).
	 */
	private sourceKey(current: Current): string {
		const shown = this.shown(current);
		return JSON.stringify([
			this.panel.title, this.kind, shown.source, shown.file.toString(), this.unlabelled(current.processor) ? this.ref?.path : undefined, this.removed,
			previousStepOf(current), this.testCaseTarget() === undefined,
		]);
	}

	/**
	 * Whether the panel offers Add label (4.16): its samples are linked by path, the processor (there
	 * now) has no label and the config has a samples file (it is not untitled).
	 */
	private unlabelled(processor: BloblangProcessor | undefined): boolean {
		return !this.sampleless && this.ref !== undefined && this.ref.label === undefined && processor !== undefined && processor.label === undefined && samplesUri(this.uri) !== undefined;
	}

	private async postSnapshot(): Promise<void> {
		// A snapshot asked for during Add label shows its outcome (4.16).
		await this.labelling;
		const current = this.current();
		const { kind, removed } = this;
		// Story 68: a linked `.blobl`'s text and name, as the next run uses them.
		const shown = this.shown(current);
		this.sentSource = this.sourceKey(current);
		const unlabelled = this.unlabelled(current.processor);
		const previousStep = previousStepOf(current);
		const samples = await this.samples();
		// A generate mapping has no samples file (16), nor has a standalone `.blobl` panel (story 68).
		const samplesFile = this.sampleless ? undefined : samplesUri(this.uri);
		await this.post({
			type: 'snapshot', title: this.panel.title, kind, source: shown.source, binary: this.owner.binaryStatus(), ...samples,
			// The samples' link (4.10): until a save moves them, the path they are under.
			...(unlabelled && this.ref ? { unlabelledPath: this.ref.path } : {}),
			...(removed ? { removed: true as const } : {}),
			// The names now (4.17: a rename changes them; the page's are the first paint's).
			fileName: path.posix.basename(shown.file.path),
			...(samplesFile ? { samplesFile: path.posix.basename(samplesFile.path) } : {}),
			...(previousStep !== undefined ? { previousStep } : {}),
			...(!this.sampleless && this.testCaseTarget() === undefined ? { noTestCase: true as const } : {}),
		});
	}

	/**
	 * Story 9.6: the `target_processors` of a case for the panel's processor; none for a generate or standalone
	 * panel and for a processor in a later YAML document.
	 */
	private testCaseTarget(): string | undefined {
		return this.sampleless ? undefined : targetOf({ path: this.path, ...(this.label !== undefined ? { label: this.label } : {}) });
	}

	/**
	 * Story 9.6: Add as test case for the result `resultId`, which must be the latest posted one, `ok`, its input
	 * not edited since: its run as a case named after the selected sample, appended where the pipeline's cases
	 * are (see the header), then shown.
	 */
	private async addAsTestCase(resultId: number): Promise<void> {
		if (this.addingTestCase) {
			this.owner.log(`Test mapping: ${this.panel.title}: addAsTestCaseRequested ignored: one is in progress.`);
			return;
		}
		this.addingTestCase = true;
		try {
			await this.addTestCaseOnce(resultId);
		} finally {
			this.addingTestCase = false;
		}
	}

	private async addTestCaseOnce(resultId: number): Promise<void> {
		const target = this.testCaseTarget();
		if (target === undefined) {
			this.owner.log(`Test mapping: ${this.panel.title}: addAsTestCaseRequested ignored: a processor in a later YAML document can't be a test case's target.`);
			return;
		}
		const run = this.lastOk;
		if (!run || run.id !== resultId || !this.input || !sameInput(run, this.input)) {
			this.owner.tell(NO_TEST_CASE_RUN);
			return;
		}
		const samples = await this.samples();
		const name = samples.selected;
		if (name === null) {
			this.owner.tell(NO_TEST_CASE_SAMPLE);
			return;
		}
		const testFile = testFileOf(this.uri.fsPath);
		if (this.uri.scheme !== 'file' || testFile === undefined) {
			this.owner.tell(TEST_CASE_NEEDS_SAVED_PIPELINE);
			return;
		}
		const testCase = caseFromRun({ name, target, content: run.content, meta: run.meta, output: run.output });
		await this.owner.addTestCase(this.uri, vscode.Uri.file(testFile), testCase);
	}

	/**
	 * From previous step (4.18): one at a time (a request meanwhile is ignored). Runs the previous
	 * steps from the nearest one with a selected sample, each on the last one's output, and saves the
	 * last output as a new sample, selected; a deleted message, a failure or no sample saves nothing.
	 */
	private async sampleFromPrevious(): Promise<void> {
		if (this.seeding) {
			return;
		}
		this.seeding = true;
		try {
			await this.seed();
		} finally {
			this.seeding = false;
		}
	}

	private async seed(): Promise<void> {
		const current = this.current();
		// The unfiltered list: a document's generate input can be the last step (23).
		const steps = current.processor && !this.sampleless ? previousSteps(current.processors, this.path) : [];
		if (steps.length === 0 || samplesUri(this.uri) === undefined) {
			// Nothing to offer any more: the webview gets the panel's state.
			await this.postSnapshot();
			return;
		}
		const doc = this.document();
		if (!doc || doc.isDirty) {
			// Entries are linked to the saved file (AD-22): an unsaved text's links may name others.
			this.owner.tell(saveFirst(path.posix.basename(this.uri.path)));
			return;
		}
		const version = doc.version;
		const previous = stepTitle(steps[0]);
		const state = await this.owner.samples.read(this.uri);
		if (state.kind === 'unreadable') {
			this.owner.tell(samplesUnreadable(state.reason), 'error');
			return;
		}
		let input: TestInput | undefined;
		let start = -1;
		for (let i = 0; i < steps.length && !input; i++) {
			if (steps[i].kind === 'generate') {
				// A generate input starts the chain (23): its run ignores the input (one empty message).
				input = { content: '', meta: {} };
				start = i;
				break;
			}
			const { samples, selected } = samplesFor(state.file, linkOfProcessor(steps[i]));
			const sample = samples.find((s) => s.name === selected);
			if (sample) {
				input = { content: sample.content, meta: sample.meta };
				start = i;
			}
		}
		if (!input) {
			this.owner.tell(previousHasNoSample(previous));
			return;
		}
		for (const step of steps.slice(0, start + 1).reverse()) {
			const outcome = await this.owner.runTest(this.uri, { ...current, processor: step }, step.path, input);
			if (this.disposed) {
				return;
			}
			const result = outcome.result;
			if (result.kind === 'deleted') {
				this.owner.tell(previousDeleted(stepTitle(step)), 'error');
				return;
			}
			if (result.kind !== 'ok') {
				this.owner.tell(previousFailed(stepTitle(step), result.message), 'error');
				return;
			}
			input = { content: result.content, meta: inputMetaOf(result.meta) };
		}
		const after = this.document();
		if (!after || after.version !== version) {
			// The runs used the text as it was: their output may not be the steps' any more.
			this.owner.tell(PREVIOUS_FILE_CHANGED);
			return;
		}
		await this.addSeeded(fromPreviousSampleName(previous), input);
	}

	/**
	 * Adds `input` as a new selected sample named `base`, made unique against the file as it is then
	 * (4.18); a name taken meanwhile is made unique again once. Written: the panel gets `samples`.
	 */
	private async addSeeded(base: string, input: TestInput): Promise<void> {
		await this.labelling;
		await this.relinking;
		const ref = this.ref;
		if (!ref) {
			this.owner.tell(SAMPLES_WAIT_FOR_SAVE);
			await this.postSamples();
			return;
		}
		for (let attempt = 0; attempt < 2; attempt++) {
			const state = await this.owner.samples.read(this.uri);
			if (state.kind === 'unreadable') {
				this.owner.tell(samplesUnreadable(state.reason), 'error');
				await this.postSamples();
				return;
			}
			const name = freeSampleName(base, samplesFor(state.file, ref).samples);
			const outcome = await this.owner.samples.update(this.uri, ref, { type: 'add', sample: { name, content: input.content, meta: input.meta } });
			if (outcome === 'written') {
				await this.postSamples();
				return;
			}
			if (typeof outcome === 'object') {
				await this.owner.samplesFailed(this.uri, outcome.failed);
				return;
			}
			if (outcome === 'unreadable') {
				// It became unreadable after the read: the next read says why.
				continue;
			}
			// 'unchanged': the name was taken between the read and the write.
		}
		const state = await this.owner.samples.read(this.uri);
		this.owner.tell(state.kind === 'unreadable' ? samplesUnreadable(state.reason) : couldNotSaveSamples(PREVIOUS_NAME_TAKEN), 'error');
		await this.postSamples();
	}

	/** Posts a snapshot (4.10: after a save moved its samples link). */
	async refresh(): Promise<void> {
		try {
			await this.postSnapshot();
		} catch (e) {
			this.fail(e);
		}
	}

	/**
	 * Add label (4.16): asks for a label, writes it as the processor's first key, relinks the path's
	 * samples entry to it, and the title, the link and a snapshot follow. Esc changes nothing; a
	 * processor that changed meanwhile or an edit that did not apply shows the error and relinks nothing.
	 */
	private async addLabel(): Promise<void> {
		const processor = this.processor();
		if (!processor || !this.unlabelled(processor)) {
			// Nothing to offer any more: the webview gets the panel's state.
			await this.postSnapshot();
			return;
		}
		const state = await this.owner.samples.read(this.uri);
		if (state.kind === 'unreadable') {
			this.owner.tell(couldNotAddLabel(labelSamplesUnreadable(state.reason)), 'error');
			return;
		}
		const sampleLabels = new Set(state.file?.mappings.flatMap((m) => (m.label !== undefined ? [m.label] : [])) ?? []);
		const labels = () => {
			const doc = this.document();
			return documentLabels(doc ? parsedDocument(doc).parsed : undefined);
		};
		const name = await this.owner.askLabel({
			title: ADD_LABEL_TITLE,
			prompt: addLabelPrompt(this.path),
			value: suggestLabel(processor.kind, labels()),
			validate: (value) => labelError(value, labels(), sampleLabels),
		});
		if (name === undefined || this.disposed) {
			return;
		}
		// A save's relink in flight may change the samples link (4.10): read it once that is done.
		await this.relinking;
		if (this.disposed) {
			return;
		}
		const doc = this.document();
		const now = this.current();
		const at = now.processor;
		if (!doc || !at || !this.unlabelled(at) || at.kind !== processor.kind || at.source !== processor.source
			|| labelError(name, labels(), sampleLabels) !== undefined) {
			this.owner.tell(couldNotAddLabel(LABEL_PROCESSOR_CHANGED), 'error');
			return;
		}
		const insertion = labelInsertion(now.text, at, name);
		if (!insertion) {
			this.owner.tell(couldNotAddLabel(LABEL_EDIT_FAILED), 'error');
			return;
		}
		let done!: () => void;
		this.labelling = new Promise((resolve) => (done = resolve));
		try {
			await this.writeLabel(doc, insertion, name);
		} finally {
			this.labelling = undefined;
			done();
		}
		await this.postSnapshot();
	}

	/**
	 * Inserts the label and relinks the path's samples to it (4.16). Only once the relink wrote the
	 * file, or found no entry, do the link and the title follow; any other outcome removes the
	 * inserted text again (when it is still there), keeps the path link and shows why.
	 */
	private async writeLabel(doc: vscode.TextDocument, insertion: TextInsertion, name: string): Promise<void> {
		const edit = new vscode.WorkspaceEdit();
		edit.insert(doc.uri, doc.positionAt(insertion.offset), insertion.text);
		if (!await this.owner.source.workspace.applyEdit(edit) || this.processor()?.label !== name) {
			this.owner.tell(couldNotAddLabel(LABEL_EDIT_FAILED), 'error');
			return;
		}
		if (!this.ref) {
			this.owner.tell(couldNotAddLabel(LABEL_PROCESSOR_CHANGED), 'error');
			return;
		}
		const outcome = await this.owner.samples.relink(this.uri, this.ref, { label: name, path: this.path });
		if (outcome === 'written' || outcome === 'unchanged') {
			this.ref = { label: name, path: this.path };
			this.panel.title = bloblangTitle({ label: name, path: this.path });
			return;
		}
		const end = insertion.offset + insertion.text.length;
		if (doc.getText().slice(insertion.offset, end) === insertion.text) {
			const undo = new vscode.WorkspaceEdit();
			undo.delete(doc.uri, new vscode.Range(doc.positionAt(insertion.offset), doc.positionAt(end)));
			await this.owner.source.workspace.applyEdit(undo);
		}
		const reason = outcome === 'taken' ? labelInSamples(name)
			: 'failed' in outcome ? labelSamplesNotSaved(outcome.failed) : labelSamplesUnreadable(outcome.unreadable);
		this.owner.tell(couldNotAddLabel(reason), 'error');
	}

	/** The panel's samples as the file has them now, or the unreadable file's reason (4.9). */
	private async samples(): Promise<Pick<Extract<BloblangHostMessage, { type: 'samples' }>, 'samples' | 'selected' | 'samplesError'>> {
		// Add label's relink in flight changes the link (4.16): a read asked for meanwhile (a recreated
		// webview's `ready`) waits for it, else it would read the old link after the move.
		await this.labelling;
		// The link as it is when the read is asked for: the read is queued in that order (4.16).
		const ref = this.ref;
		if (this.sampleless) {
			// A generate mapping (16) reads no samples file, nor does a standalone `.blobl` panel (story 68).
			return { samples: [], selected: null };
		}
		if (!ref) {
			// No link (4.10): another live panel has it.
			return { samples: [], selected: null };
		}
		const state = await this.owner.samples.read(this.uri);
		return state.kind === 'ok'
			? samplesFor(state.file, ref)
			: { samples: [], selected: null, samplesError: state.reason };
	}

	/** Posts `samples`: the file's state now (4.9). */
	async postSamples(): Promise<void> {
		if (this.sampleless) {
			// No samples (16): a processor panel's samples file changing is nothing to it.
			return;
		}
		try {
			await this.post({ type: 'samples', ...await this.samples() });
		} catch (e) {
			this.fail(e);
		}
	}

	/**
	 * Applies `change` to the samples file (4.9). Written: the panel gets `samples` with `echo` only
	 * (the webview already shows the change; the other panels' entries did not change). Not written:
	 * it gets the file's state back, except for an edit that changed nothing (the webview may be
	 * ahead of the file by then). A failed write shows `Couldn't save the samples: <reason>` and the
	 * config's panels get the file's state, so they match the disk.
	 */
	private async change(change: SampleChange, echo = false): Promise<void> {
		if (this.sampleless) {
			// Refused in `receive` already (16): never a write for a generate mapping.
			return;
		}
		// A change during Add label's relink, or a save's (4.10), goes to the link that results (4.16).
		await this.labelling;
		await this.relinking;
		if (!this.ref) {
			// No link (4.10): nothing is saved, and the user is told; the webview gets the panel's state back.
			this.owner.tell(SAMPLES_WAIT_FOR_SAVE);
			await this.postSamples();
			return;
		}
		const outcome = await this.owner.samples.update(this.uri, this.ref, change);
		if (typeof outcome === 'object') {
			await this.owner.samplesFailed(this.uri, outcome.failed);
		} else if (outcome === 'written' ? echo : outcome === 'unreadable' || change.type !== 'edit') {
			await this.postSamples();
		}
	}

	/**
	 * Set NAME… (ticket 32): ticket 31's set action for `name`, which the latest result must list, and
	 * the panel's config; `variableSet` when it set a value. `resultId` must be the latest posted
	 * result's id (ticket 36).
	 */
	private async setVariable(name: string, resultId: number): Promise<void> {
		if (this.offered === undefined) {
			this.owner.log(`Test mapping: ${this.panel.title}: setVariableRequested ignored: no result is offered.`);
			return;
		}
		if (this.offered.id !== resultId) {
			this.owner.log(`Test mapping: ${this.panel.title}: setVariableRequested ignored: result ${resultId} is not the latest.`);
			return;
		}
		if (!this.offered.names.includes(name)) {
			this.owner.log(`Test mapping: ${this.panel.title}: setVariableRequested ignored: the latest result does not list ${name}.`);
			return;
		}
		// Only the requested name: a secret's prefilled name can be edited into another one.
		if (await this.owner.setVariable(name, this.uri) === name && !this.disposed) {
			await this.post({ type: 'variableSet', name });
		}
	}

	/**
	 * Single flight: one run child per panel at a time. An input arriving while one runs replaces
	 * any input still waiting, and starts when the current run ends; only a run with no input
	 * waiting after it posts its result. A run that throws posts an `error` result.
	 */
	private async run(input: TestInput): Promise<void> {
		this.pending = input;
		if (!this.loop) {
			this.loop = (async () => {
				try {
					while (this.pending !== undefined && !this.disposed) {
						const next = this.pending;
						this.pending = undefined;
						let outcome: MappingTestOutcome;
						let current: Current | undefined;
						let file = this.uri;
						try {
							// Story 68: a config opened in the background may have been closed since.
							if (!this.standalone && !this.document()) {
								await this.owner.ensureOpen(this.uri);
							}
							// Story 68: a linked `.blobl`'s open text in place of the `from` line, at its own positions.
							const effective = this.effective(this.current());
							current = effective.current;
							file = effective.file;
							outcome = await this.owner.runTest(this.uri, current, this.path, next);
						} catch (e) {
							this.fail(e);
							outcome = { result: { kind: 'error', message: errorText(e) }, durationMs: 0, binary: null };
						}
						if (this.pending === undefined && !this.disposed) {
							const result = outcome.result;
							const line = result.kind === 'failed' && result.fileLine !== undefined ? result.mappingLine : undefined;
							const text = line === undefined ? undefined : mappingLineText(current?.processor?.source ?? '', line);
							this.hint = line !== undefined && text !== undefined ? { line, text, file } : undefined;
							this.resultFile = file;
							this.updateHint();
							const shown = maskedResult(result, this.uri, this.owner.source);
							const id = this.nextResultId++;
							this.offered = { id, names: shown.kind === 'error' ? shown.missingVariables ?? [] : [] };
							this.lastOk = shown.kind === 'ok' ? { id, content: next.content, meta: next.meta, output: shown.content } : undefined;
							await this.post({ type: 'result', id, ...outcome, result: shown });
						}
					}
				} finally {
					this.loop = undefined;
				}
			})();
		}
		await this.loop;
	}

	/** The processor the panel follows in the open document, now; none while removed. */
	private processor(): BloblangProcessor | undefined {
		return this.current().processor;
	}

	/**
	 * The processor the panel follows and the text of the open document, now: the one at its tracked
	 * path (4.10: the path follows every change); while the YAML doesn't parse, the last one found and
	 * its text; none while removed.
	 */
	private current(): Current {
		const doc = this.document();
		if (!doc || this.removed) {
			return { processor: undefined, text: '', processors: [] };
		}
		if (this.standalone) {
			// Story 68: the file is the mapping, as it is now.
			const text = doc.getText();
			return { processor: wholeFileProcessor(this.uri, text), text, processors: [] };
		}
		const parsed = parsedDocument(doc).parsed;
		if (!parses(parsed)) {
			return this.last ?? { processor: undefined, text: '', processors: [] };
		}
		const processors = bloblangProcessors(parsed);
		return { processor: bloblangProcessorByPath(processors, this.path), text: doc.getText(), processors };
	}

	/** Whether its open document doesn't parse now (4.10: everything stays as it is). */
	private frozen(): boolean {
		const doc = this.document();
		return !this.standalone && doc !== undefined && !parses(parsedDocument(doc).parsed);
	}

	/**
	 * Story 68: what a run of `current` uses. A panel linked to a `.blobl`, whose processor is still only
	 * `from "<path>"` of it (from the config's working directory) while the `.blobl` is open: its text in
	 * place of the processor's, at the `.blobl`'s own positions, and the `.blobl` as the file. Else
	 * `current` as is, in the panel's file.
	 */
	private effective(current: Current): { readonly current: Current; readonly file: vscode.Uri } {
		const processor = current.processor;
		const doc = this.standalone ? undefined : this.linkedDocument(current);
		if (processor && doc) {
			const text = doc.getText();
			return {
				current: { ...current, processor: { ...processor, source: text, positions: plainPositions(text), range: [0, text.length] }, text },
				file: doc.uri,
			};
		}
		return { current, file: this.uri };
	}

	/**
	 * Story 68: the open `.blobl` the processor of `current` loads (its mapping only `from "<path>"`,
	 * from the config's working directory), remembered in `blobl`. With no processor (the config closed
	 * in the background; not removed), the one last remembered, while it is open.
	 */
	private linkedDocument(current: Current | undefined): vscode.TextDocument | undefined {
		const processor = current?.processor;
		if (!processor) {
			return !this.removed && this.blobl ? this.owner.documentOf(this.blobl) : undefined;
		}
		const from = fromPathOf(processor.source);
		this.blobl = from === undefined ? undefined : vscode.Uri.file(path.resolve(this.owner.workingDirectory(this.uri), from));
		return this.blobl ? this.owner.openFile(this.blobl.fsPath) : undefined;
	}

	/** Story 68: whether `uri` is the `.blobl` the panel's processor loads. */
	linkedTo(uri: vscode.Uri): boolean {
		return !this.standalone && uri.scheme === 'file' && this.blobl !== undefined && path.resolve(this.blobl.fsPath) === path.resolve(uri.fsPath);
	}

	/** What the snapshot shows (story 68): the Bloblang the next run uses and the file it is in. */
	private shown(current: Current): { readonly source: string; readonly file: vscode.Uri } {
		if (this.standalone) {
			return { source: current.processor?.source ?? this.source, file: this.uri };
		}
		const doc = this.linkedDocument(current);
		return doc ? { source: doc.getText(), file: doc.uri } : { source: this.source, file: this.uri };
	}

	private document(): vscode.TextDocument | undefined {
		return this.owner.source.workspace.textDocuments.find((d) => d.uri.toString() === this.uri.toString());
	}

	/**
	 * Puts the hint on the file line of the hint's mapping line in the processor now, or clears it
	 * for good: with no hint, no processor, or a mapping line whose text is not the failed run's any
	 * more (an edit that only shifts lines clears it too; the next run places it again).
	 */
	private updateHint(): void {
		if (this.hint && !this.removed && this.frozen()) {
			// The YAML doesn't parse (4.10): the hint stays where it is until it does.
			return;
		}
		let line: number | undefined;
		const hint = this.hint;
		if (hint && !this.standalone && hint.file.toString() !== this.uri.toString()) {
			// Story 68: a linked `.blobl`'s line, while its text there is the failed run's.
			const blobl = this.owner.documentOf(hint.file);
			if (blobl && !this.removed && mappingLineText(blobl.getText(), hint.line) === hint.text) {
				line = hint.line - 1;
			} else {
				this.hint = undefined;
			}
			this.setHint(line, hint.file);
			return;
		}
		const doc = this.document();
		const processor = hint && doc ? this.processor() : undefined;
		if (doc && processor && hint && mappingLineText(processor.source, hint.line) === hint.text) {
			const offset = processor.positions.lineStart(hint.line);
			if (offset >= processor.range[0] && offset < processor.range[1]) {
				line = doc.positionAt(offset).line;
			}
		}
		if (line === undefined) {
			// Gone for good: an edit that brings the line back does not bring the hint back.
			this.hint = undefined;
		}
		this.setHint(line);
	}

	/** Puts its hint on 0-based `line` of its file (story 68: or of `file`, a linked `.blobl`), or clears it (`undefined`). */
	private setHint(line: number | undefined, file: vscode.Uri = this.uri): void {
		this.hintLine = line;
		this.hintFile = file;
		this.owner.hints.set(this.hintKey, file, line);
	}

	/** `uri#path` of the processor it follows now (4.10). */
	get key(): string {
		return keyOf(this.uri, this.path);
	}

	private async post(message: BloblangHostMessage): Promise<void> {
		if (this.disposed) {
			return;
		}
		if ((message.type === 'binary' && message.status !== 'ok')
			|| (message.type === 'snapshot' && (message.removed === true || message.binary !== 'ok'))) {
			// Ticket 32: the webview drops its result in the no-binary and removed states, so nothing is offered.
			this.offered = undefined;
			this.lastOk = undefined;
		}
		this.posted.push(message);
		if (this.posted.length > MAX_BLOBLANG_POSTED) {
			this.posted.splice(0, this.posted.length - MAX_BLOBLANG_POSTED);
		}
		try {
			await this.panel.webview.postMessage(message);
		} catch (e) {
			this.fail(e);
		}
	}

	private fail(e: unknown): void {
		if (!this.disposed) {
			this.owner.log(`${this.panel.title}: ${errorText(e)}`);
		}
	}

	dispose(): void {
		this.disposed = true;
		this.hint = undefined;
		this.setHint(undefined);
		this.subscription.dispose();
		this.watch.dispose();
	}
}

/** All open Bloblang test panels, one per mapping processor. */
export class BloblangPanels implements vscode.Disposable {
	/** The open panels; each one's key follows its processor (4.10), so they are looked up by it. */
	private readonly panels = new Set<BloblangPanel>();
	/** The documents with panels that have unsaved changes, from change and save events (4.10). */
	private readonly dirty = new Set<string>();
	/**
	 * Renames announced by `onWillRenameFiles` and not done yet (4.17): their files' tabs closing is no
	 * close. One never reported expires (4.13).
	 */
	private readonly pendingRenames: PendingRenames;
	/**
	 * Per announced rename of a file (`from\nto`, bug 24): whether its new name held a file before the
	 * batch ran, so whether it overwrote a config. A folder's rename has none; each goes when reported,
	 * or when a pending rename would expire (4.13).
	 */
	private readonly targets = new Map<string, { readonly held: boolean }>();
	/** Panel creations run one at a time (4.17): each one's placement sees the groups the last one left. */
	private queue: Promise<unknown> = Promise.resolve();
	private readonly subscriptions: vscode.Disposable[];
	/** The end-of-line hints of all panels: one decoration type (4.8). */
	readonly hints = new BloblangHints();
	/** The configs' samples files (4.9). */
	readonly samples: SampleStore;
	/** The VS Code API the registry and its panels reach (story 55). */
	readonly source: BloblangPanelsSource;

	constructor(private readonly options: BloblangPanelsOptions) {
		this.source = options.source ?? vscodeSource;
		this.samples = new SampleStore((line) => this.log(line), options.deleteFile);
		this.pendingRenames = new PendingRenames(options.pendingRenameMs ?? PENDING_RENAME_MS);
		this.subscriptions = [
			// An outside edit of a samples file (4.9): its config's panels get `samples`.
			this.samples.onDidChange((config) => {
				for (const entry of this.panelsOf(config)) {
					void entry.postSamples();
				}
			}),
			// The shown Bloblang follows edits, so it always matches what the next run uses; each panel
			// follows its processor (4.10).
			this.source.workspace.onDidChangeTextDocument((e) => {
				// Story 68: an edit of a `.blobl` reaches the panels linked to it (their next run inlines it).
				if (e.contentChanges.length > 0) {
					this.linkedChanged(e.document.uri);
				}
				const entries = this.panelsOf(e.document.uri);
				if (entries.length === 0) {
					return;
				}
				// VS Code marks a document modified (or saved) in an event of its own, with no content
				// changes, after the edit's, whose `isDirty` is still the old one: the record and the saved
				// positions follow that event (bug 25). A rename's own revert of the old name is not a save (4.17).
				if (e.contentChanges.length === 0) {
					const key = e.document.uri.toString();
					if (this.renaming(key)) {
						return;
					}
					if (e.document.isDirty) {
						this.dirty.add(key);
					} else {
						this.dirty.delete(key);
						for (const entry of entries) {
							entry.markSaved();
						}
					}
					return;
				}
				const changes: TextChange[] = e.contentChanges.map((c) => ({ offset: c.rangeOffset, length: c.rangeLength, text: c.text }));
				for (const entry of entries) {
					entry.mapThrough(changes);
				}
				this.match(e.document, entries, false);
			}),
			// A save moves the samples of the panels whose processor's link changed (4.10).
			this.source.workspace.onDidSaveTextDocument((doc) => {
				this.dirty.delete(doc.uri.toString());
				for (const entry of this.panelsOf(doc.uri)) {
					entry.markSaved();
				}
				void this.relinkOnSave(doc.uri);
			}),
			// Closed with unsaved changes (4.10): each panel resets to its saved position, matched by it on reopen.
			this.source.workspace.onDidCloseTextDocument((doc) => {
				// A rename closes the old document (4.17): its panels move, they are not reset.
				if (this.renaming(doc.uri.toString())) {
					return;
				}
				// Story 68: a `.blobl` closed: its linked panels show (and run) the processor's own `from` again.
				this.linkedChanged(doc.uri);
				if (this.dirty.delete(doc.uri.toString())) {
					for (const entry of this.panelsOf(doc.uri)) {
						entry.reset();
					}
				}
			}),
			this.source.workspace.onDidOpenTextDocument((doc) => {
				// Story 68: a `.blobl` opened: its linked panels show (and run) its text.
				this.linkedChanged(doc.uri);
				const entries = this.panelsOf(doc.uri);
				if (entries.some((entry) => entry.isReset)) {
					this.match(doc, entries, !doc.isDirty);
				}
			}),
			// The no-binary state (4.15): every panel hears each binary change.
			options.binary.onDidChange(() => {
				for (const entry of this.panels.values()) {
					void entry.binaryChanged();
				}
			}),
			// TAB_CLOSE (4.17): a panel whose file had a text tab and has none left closes.
			this.source.window.tabGroups.onDidChangeTabs(() => this.tabsChanged()),
			this.source.workspace.onWillRenameFiles((e) => {
				this.pendingRenames.announce(e.files.map((f) => ({ from: f.oldUri.toString(), to: f.newUri.toString() })));
				// Bug 24: the rename waits for the check of which new names hold a file.
				e.waitUntil(this.checkTargets(e.files));
			}),
			this.source.workspace.onDidRenameFiles((e) => this.renamed(e.files)),
		];
	}

	/**
	 * Records, for each renamed file of a batch about to run (bug 24), whether its new name holds a
	 * file: only files' renames, and only their new names, are checked.
	 */
	private async checkTargets(files: readonly { readonly oldUri: vscode.Uri; readonly newUri: vscode.Uri }[]): Promise<void> {
		await Promise.all(files.map(async (f) => {
			if (await isFile(f.oldUri, this.source)) {
				const key = targetKey(f.oldUri, f.newUri);
				const target = { held: await isFile(f.newUri, this.source) };
				this.targets.set(key, target);
				setTimeout(() => {
					if (this.targets.get(key) === target) {
						this.targets.delete(key);
					}
				}, this.options.pendingRenameMs ?? PENDING_RENAME_MS);
			}
		}));
	}

	/** Whether a pending rename renames `key` (the file itself, or a folder holding it) (4.17). */
	private renaming(key: string): boolean {
		return this.pendingRenames.renaming(key);
	}

	/**
	 * A panel whose file had a text tab and has none left closes (4.17, TAB_CLOSE); a renaming file is
	 * skipped, and so is a file a pending rename overwrites (its tab comes back with the rename; its
	 * panels are closed by the rename, COLLISION, as they describe content that is gone).
	 */
	private tabsChanged(): void {
		for (const entry of [...this.panels]) {
			const key = entry.uri.toString();
			if (hasTextTab(key, this.source.window.tabGroups)) {
				entry.hadTab = true;
			} else if (entry.hadTab && !this.renaming(key) && !this.pendingRenames.creating(key)) {
				entry.panel.dispose();
			}
		}
	}

	/**
	 * RENAME (4.17): each panel of a renamed config (the file itself, or a folder holding it) moves to
	 * the new URI, as the graph's do (the batch is applied as a whole, `renamedThrough`). The moved
	 * panels win a collision (COLLISION, ticket 17): every panel of an overwritten config (a rename
	 * lands on it and it is not moved) closes, and so does every panel of a moved config a later
	 * rename of the batch overwrote (`renameWinners`). The dirty set follows the winner, a single
	 * file's samples file is renamed, and the moved panels get a snapshot with the new names.
	 */
	private renamed(files: readonly { readonly oldUri: vscode.Uri; readonly newUri: vscode.Uri }[]): void {
		const renames = files.map((f) => ({ from: f.oldUri.toString(), to: f.newUri.toString() }));
		this.pendingRenames.report(renames);
		const moved = (key: string) => renamedThrough(key, renames);
		const entries = [...this.panels];
		// Per new name, the moved config whose content survives there.
		const winners = renameWinners([...entries.map((entry) => entry.uri.toString()), ...this.dirty], renames);
		const movers: { readonly entry: BloblangPanel; readonly uri: vscode.Uri }[] = [];
		const configs = new Map<string, string>();
		for (const entry of entries) {
			const from = entry.uri.toString();
			const to = moved(from);
			if (to === undefined) {
				if (overwrittenBy(from, renames)) {
					entry.panel.dispose();
				}
				continue;
			}
			if (winners.get(to) !== from) {
				entry.panel.dispose();
				continue;
			}
			const uri = vscode.Uri.parse(to);
			configs.set(from, to);
			movers.push({ entry, uri });
		}
		// The store's names follow first (before the old watches go, which would drop its cache), and
		// the samples file's move is queued before the reads the moved panels ask for.
		for (const [from, to] of configs) {
			this.samples.rekey(vscode.Uri.parse(from), vscode.Uri.parse(to));
		}
		movers.forEach(({ entry, uri }) => entry.moveTo(uri));
		// Story 68: a linked `.blobl` that was renamed stays linked under its new name.
		for (const entry of this.panels) {
			const to = entry.blobl ? moved(entry.blobl.toString()) : undefined;
			if (to !== undefined) {
				entry.moveBlobl(vscode.Uri.parse(to));
			}
		}
		const dirty = [...this.dirty];
		this.dirty.clear();
		for (const key of dirty) {
			const to = moved(key);
			if (to === undefined ? !overwrittenBy(key, renames) : winners.get(to) === key) {
				this.dirty.add(to ?? key);
			}
		}
		for (const f of files) {
			void this.moveSamples(f.oldUri, f.newUri, renames);
		}
		for (const { entry } of movers) {
			void entry.refresh();
		}
		this.tabsChanged();
	}

	/**
	 * A single file's rename moves its samples file to the new config's name (4.17); when that one
	 * exists already, both are left and the user is told. Bug 24, by the batch `renames` (ticket 17's
	 * rules, over every renamed file, not only those with panels): a moved config whose content a
	 * later rename overwrote has its samples file moved to the trash; one onto a config that existed
	 * (its new name held a file when announced) and overwrote it moves its samples file over that
	 * config's, which goes to the trash. A rename that was not announced moves as 4.17.
	 */
	private async moveSamples(from: vscode.Uri, to: vscode.Uri, renames: readonly { readonly from: string; readonly to: string }[]): Promise<void> {
		const key = targetKey(from, to);
		const held = this.targets.get(key)?.held;
		this.targets.delete(key);
		const fate = renameFate(from.toString(), renames);
		if (held !== undefined && fate.to !== undefined && fate.destroyed) {
			await this.samples.discard(from);
			return;
		}
		const outcome = await this.samples.moveFile(from, to, held === true && overwrittenBy(to.toString(), renames));
		if (outcome === 'exists') {
			const target = samplesUri(to);
			this.tell(samplesNotMoved(target ? path.posix.basename(target.path) : ''));
		}
	}

	/** The binary warning's actions (AD-9), for the no-binary state's buttons. */
	get actions(): BinaryActions | undefined {
		return this.options.actions;
	}

	/** The binary's status, as the panel shows it. */
	binaryStatus(): BinaryStatus {
		return this.options.binary.state.kind;
	}

	/** Ticket 31's set action for `name` and `uri` (ticket 32): the name a value was set for, `undefined` when none was. */
	async setVariable(name: string, uri: vscode.Uri): Promise<string | undefined> {
		if (this.options.setVariable) {
			return this.options.setVariable(name, uri);
		}
		const set = await this.source.commands.executeCommand<unknown>(SET_MISSING_COMMAND, name, uri);
		return typeof set === 'string' ? set : undefined;
	}

	/** Asks whether to delete the sample `name` (4.9). */
	async confirmDelete(name: string): Promise<boolean> {
		if (this.options.confirmDelete) {
			return this.options.confirmDelete(name);
		}
		const picked = await vscode.window.showWarningMessage(deleteSampleMessage(name), { modal: true }, DELETE_SAMPLE_BUTTON);
		return picked === DELETE_SAMPLE_BUTTON;
	}

	/** Writing `config`'s samples file failed (4.9): the error, and its panels get the file's state. */
	async samplesFailed(config: vscode.Uri, reason: string): Promise<void> {
		this.tell(couldNotSaveSamples(reason), 'error');
		await Promise.all(this.panelsOf(config).map((entry) => entry.postSamples()));
	}

	/** Story 68: the panels linked to the `.blobl` `uri` (not its own standalone one) follow its open, edit or close. */
	private linkedChanged(uri: vscode.Uri): void {
		for (const entry of this.panels) {
			if (entry.linkedTo(uri) && entry.uri.toString() !== uri.toString()) {
				void entry.documentChanged();
			}
		}
	}

	/** The open panels of `config`. */
	private panelsOf(config: vscode.Uri): BloblangPanel[] {
		const key = config.toString();
		return [...this.panels].filter((entry) => entry.uri.toString() === key);
	}

	/**
	 * Matches `entries` (all the panels of `doc`) to its processors (4.10), when it parses; then each
	 * panel posts what changed. A panel back from the removed state whose samples link a live panel has
	 * is left with none, so two live panels never share one. `saved`: `doc` has no unsaved changes, so
	 * the matched places are the saved ones (an edit's own event can't tell, bug 25).
	 */
	private match(doc: vscode.TextDocument, all: readonly BloblangPanel[], saved: boolean): void {
		// Story 68: a standalone `.blobl` panel follows its whole file; it is never matched.
		const entries = all.filter((entry) => !entry.standalone);
		const parsed = entries.length > 0 ? parsedDocument(doc).parsed : undefined;
		if (entries.length > 0 && parses(parsed)) {
			try {
				const wasLive = new Set(entries.filter((entry) => !entry.removed && !entry.isReset));
				// Generate mappings too (16): `matchProcessors` keeps each panel on its side of the kinds.
				const processors = bloblangProcessors(parsed);
				const found = matchProcessors(processors, entries.map((entry) => entry.tracked()));
				const text = doc.getText();
				entries.forEach((entry, i) => entry.follow(found[i], text, processors));
				if (saved) {
					entries.forEach((entry) => entry.markSaved());
				}
				const links = new Set([...wasLive].filter((entry) => !entry.removed && entry.ref).map((entry) => linkOf(entry.ref!)));
				for (const entry of entries) {
					if (!wasLive.has(entry) && !entry.removed && entry.ref) {
						if (links.has(linkOf(entry.ref))) {
							this.log(`Test mapping: ${entry.panel.title}: another panel has the samples of ${linkName(entry.ref)}.`);
							entry.ref = undefined;
						} else {
							links.add(linkOf(entry.ref));
						}
					}
				}
			} catch (err) {
				this.log(`Test mapping: ${errorText(err)}`);
			}
		}
		for (const entry of all) {
			void entry.documentChanged();
		}
	}

	/** The panel following the processor at `processorPath` of `uri` (4.10: a removed panel never is). */
	private live(uri: vscode.Uri, processorPath: string): BloblangPanel | undefined {
		const key = keyOf(uri, processorPath);
		return [...this.panels].find((entry) => !entry.removed && entry.key === key);
	}

	/**
	 * `uri` was saved (4.10): all its panels whose processor's link differs from their samples link
	 * move their entries to it in one step (`relinkAll`); one whose link is still taken, by another
	 * entry or another live panel, keeps its old link and says so. A removed panel whose link another
	 * panel took is left with none. Once something moved, every panel of the config gets the file's
	 * samples (a moved one, a snapshot: its offer may change).
	 */
	private async relinkOnSave(uri: vscode.Uri): Promise<void> {
		if (samplesUri(uri) === undefined) {
			return;
		}
		const entries = this.panelsOf(uri);
		const releases = await Promise.all(entries.map((entry) => entry.hold()));
		const moved = new Set<BloblangPanel>();
		try {
			// A generate mapping's panel has no samples to move (16).
			const live = entries.filter((entry) => !entry.removed && !entry.isReset && !entry.sampleless && this.panels.has(entry));
			const movers: BloblangPanel[] = [];
			const moves: RelinkMove[] = [];
			const held: SampleRef[] = [];
			for (const entry of live) {
				const to = entry.link();
				if (entry.ref && linkOf(entry.ref) === linkOf(to)) {
					// The same link: only its path is brought up to date (the reset on close uses it).
					entry.ref = to;
					held.push(to);
				} else {
					movers.push(entry);
					moves.push({ from: entry.ref, to });
				}
			}
			if (moves.length === 0) {
				return;
			}
			const outcome = await this.samples.relinkAll(uri, moves, held);
			movers.forEach((entry, i) => {
				if (outcome.applied[i]) {
					entry.ref = moves[i].to;
					moved.add(entry);
				} else if (outcome.error !== undefined || outcome.hadEntry[i]) {
					// A panel with no samples to move keeps its link silently.
					this.tell(couldNotMoveSamples(linkName(moves[i].to), outcome.error ?? SAMPLES_USE_IT), 'error');
				}
			});
			const links = new Set(live.flatMap((entry) => (entry.ref ? [linkOf(entry.ref)] : [])));
			for (const entry of entries) {
				if (!live.includes(entry) && entry.ref && links.has(linkOf(entry.ref))) {
					entry.ref = undefined;
				}
			}
		} catch (e) {
			this.log(`Test mapping: ${errorText(e)}`);
		} finally {
			releases.forEach((release) => release());
		}
		if (moved.size > 0) {
			await Promise.all(entries.map((entry) => (moved.has(entry) ? entry.refresh() : entry.postSamples())));
		}
	}

	/**
	 * Story 9.6: appends `testCase` where `pipeline`'s cases are: its test file `testFile` when it exists (its open
	 * document by an edit, else on disk), else the pipeline's own top-level `tests:` (an edit of its open
	 * document), else a new `testFile` with only that case; then shows the file at the case's name. Never throws.
	 */
	async addTestCase(pipeline: vscode.Uri, testFile: vscode.Uri, testCase: TestCaseValue): Promise<void> {
		const fileName = path.posix.basename(testFile.path);
		const store = this.options.testFiles ?? workspaceTestFiles;
		let shown: vscode.Uri | undefined;
		try {
			const open = this.documentOf(testFile);
			if (open) {
				shown = await this.insertCase(open, testCase) ? testFile : undefined;
			} else {
				const disk = await store.read(testFile);
				// The pipeline's text even when it is not open (a panel opened from a `.blobl`): its own `tests:` decide INLINE.
				const ownDoc = disk === undefined ? this.documentOf(pipeline) : undefined;
				const ownText = disk !== undefined ? '' : ownDoc?.getText() ?? await store.read(pipeline) ?? '';
				if (disk !== undefined) {
					const at = appendTestCase(disk, testCase);
					if (!at) {
						this.tell(testFileNotExtended(fileName), 'error');
						return;
					}
					await store.write(testFile, `${disk.slice(0, at.offset)}${at.text}${disk.slice(at.offset)}`);
					shown = testFile;
				} else if (mayHoldTests(ownText)) {
					// INLINE: the pipeline keeps its cases in its own `tests:` (a document for the undoable edit); no test
					// file is written beside it, also when that `tests:` can't take the case.
					const own = ownDoc ?? await this.source.workspace.openTextDocument(pipeline);
					shown = await this.insertCase(own, testCase) ? pipeline : undefined;
				} else {
					const text = newTestFileText(testCase);
					if (text === undefined) {
						throw new Error('the test case could not be written as YAML');
					}
					await store.write(testFile, text);
					shown = testFile;
				}
			}
		} catch (e) {
			this.tell(writeFailedMessage(fileName, errorText(e)), 'error');
			return;
		}
		if (!shown) {
			return;
		}
		this.log(`Test mapping: ${testCaseAdded(testCase.name, path.posix.basename(shown.path))}`);
		try {
			const doc = this.documentOf(shown) ?? await this.source.workspace.openTextDocument(shown);
			const range = lastCaseNameRange(doc.getText());
			const selection = range ? new vscode.Range(doc.positionAt(range[0]), doc.positionAt(range[1])) : undefined;
			const editor = await this.source.window.showTextDocument(doc, {
				preview: false, viewColumn: editorColumn(pipeline, this.source), ...(selection ? { selection } : {}),
			});
			if (selection) {
				editor.revealRange(selection, vscode.TextEditorRevealType.InCenter);
			}
		} catch (e) {
			this.log(`Test mapping: could not open ${path.posix.basename(shown.path)}: ${errorText(e)}`);
		}
	}

	/** Story 9.6: appends `testCase` to the open `doc`'s `tests:` by an edit (undo works); whether it did, else says why. */
	private async insertCase(doc: vscode.TextDocument, testCase: TestCaseValue): Promise<boolean> {
		const name = path.posix.basename(doc.uri.path);
		const at = appendTestCase(doc.getText(), testCase);
		if (!at) {
			this.tell(testFileNotExtended(name), 'error');
			return false;
		}
		const edit = new vscode.WorkspaceEdit();
		edit.insert(doc.uri, doc.positionAt(at.offset), at.text);
		if (!await this.source.workspace.applyEdit(edit)) {
			this.tell(writeFailedMessage(name, LABEL_EDIT_FAILED), 'error');
			return false;
		}
		return true;
	}

	/** Writes `line` to the output channel. */
	log(line: string): void {
		this.options.log(line);
	}

	registerCommands(): vscode.Disposable[] {
		return [
			vscode.commands.registerCommand(TEST_MAPPING_COMMAND, (uri?: unknown, processorPath?: unknown) => this.testMapping(uri, processorPath)),
			vscode.commands.registerCommand(OPEN_IMPORTER_COMMAND, (blobl?: unknown, importer?: unknown) => this.openImporter(blobl, importer)),
		];
	}

	/**
	 * Test mapping: from the CodeLens, the processor at `processorPath` of `uri`; from the Command
	 * Palette (no arguments), the processor at the cursor of the active editor, else the message
	 * NO_MAPPING_AT_CURSOR. Never throws.
	 */
	async testMapping(uri?: unknown, processorPath?: unknown): Promise<BloblangPanelHandle | undefined> {
		try {
			if (uri instanceof vscode.Uri && typeof processorPath === 'string') {
				return await this.show(uri, processorPath);
			}
			if (uri instanceof vscode.Uri && processorPath === undefined && isBloblFile(uri, this.documentOf(uri))) {
				// Story 68: the `.blobl` lens.
				return await this.testBlobl(uri);
			}
			const editor = this.source.window.activeTextEditor;
			const doc = editor?.document;
			if (doc?.uri.scheme === 'untitled') {
				this.tell(SAVE_TO_TEST);
				return undefined;
			}
			if (doc && isBloblFile(doc.uri, doc)) {
				// Story 68: the command in a `.blobl`'s editor.
				return await this.testBlobl(doc.uri);
			}
			const processor = editor && doc && this.options.detection.isDetected(doc.uri)
				? bloblangProcessorAt(bloblangProcessors(parsedDocument(doc).parsed), doc.offsetAt(editor.selection.active))
				: undefined;
			if (!doc || !processor) {
				this.tell(NO_MAPPING_AT_CURSOR);
				return undefined;
			}
			return await this.show(doc.uri, processor.path);
		} catch (e) {
			this.log(`Test mapping: ${errorText(e)}`);
			return undefined;
		}
	}

	/** Asks for a label (4.16): the seam, else an input box. */
	askLabel(request: LabelRequest): Promise<string | undefined> {
		if (this.options.askLabel) {
			return this.options.askLabel(request);
		}
		return Promise.resolve(vscode.window.showInputBox({
			title: request.title, prompt: request.prompt, value: request.value, validateInput: request.validate,
		}));
	}

	/** Writes `message` to the output channel and shows it (secret values masked, ticket 30). */
	tell(raw: string, kind: 'info' | 'error' = 'info'): void {
		const message = activeSecretValues()?.mask(raw) ?? raw;
		this.log(`Test mapping: ${message}`);
		if (this.options.showMessage) {
			this.options.showMessage(message, kind);
		} else if (kind === 'error') {
			void vscode.window.showErrorMessage(message);
		} else {
			void vscode.window.showInformationMessage(message);
		}
	}

	/**
	 * Opens the panel of the processor at `processorPath` of `uri` beside the YAML without focus, or
	 * reveals its open panel. `undefined` (with the message) when the file is untitled, not detected,
	 * not open or has no such processor.
	 */
	async show(uri: vscode.Uri, processorPath: string): Promise<BloblangPanelHandle | undefined> {
		if (uri.scheme === 'untitled') {
			this.tell(SAVE_TO_TEST);
			return undefined;
		}
		return this.enqueue(() => this.open(uri, processorPath));
	}

	/**
	 * Story 68: Test mapping on the `.blobl` `blobl`: the panel of the one processor that loads it (its
	 * config opened in the background first when it is not open), of the one picked when several do
	 * (none on Esc), or a standalone panel on the file when none does.
	 */
	async testBlobl(blobl: vscode.Uri): Promise<BloblangPanelHandle | undefined> {
		if (blobl.scheme === 'untitled') {
			this.tell(SAVE_TO_TEST);
			return undefined;
		}
		const importers = await this.importersOf(blobl);
		if (importers.length === 0) {
			return this.enqueue(() => this.openStandalone(blobl));
		}
		const chosen = importers.length === 1 ? importers[0] : await this.pickImporter(importers);
		if (!chosen) {
			return undefined;
		}
		await this.ensureOpen(chosen.uri);
		return this.enqueue(() => this.open(chosen.uri, chosen.path, blobl));
	}

	/** The processors that load `blobl` (story 68): the seam, else the open configs and the workspace's YAML files. */
	async importersOf(blobl: vscode.Uri): Promise<readonly BloblImporter[]> {
		if (this.options.findImporters) {
			return this.options.findImporters(blobl);
		}
		return findImporters(blobl, importerSource(this.source.workspace, (uri) => this.options.detection.isDetected(uri), (uri) => this.workingDirectory(uri)));
	}

	/**
	 * Story 73: Add test samples to Test mapping: each sample's input of rpcn-test's `samples@1` file
	 * beside `pipeline` (`<name>.samples.json`) is appended to the samples of every `mapping` /
	 * `mutation` processor of the pipeline whose Bloblang is only `from "<path>"` of that key's
	 * `.blobl` (beside the samples file; the path from the pipeline's working directory). Inline
	 * Bloblang and `generate` inputs get none; a key no processor loads is skipped and named. Existing
	 * samples and the selected one are kept; the open panels of the pipeline show the result. The
	 * message says what was added.
	 */
	async addTestSamples(pipeline: vscode.Uri): Promise<TestSamplesAdded | undefined> {
		const samplesFile = legacySamplesUri(pipeline);
		if (!samplesFile) {
			return undefined;
		}
		const name = path.posix.basename(samplesFile.path);
		let text: string;
		try {
			text = new TextDecoder().decode(await vscode.workspace.fs.readFile(samplesFile));
		} catch {
			this.tell(noTestSamples(name), 'error');
			return undefined;
		}
		const tests = parseTestSamples(text);
		if (!tests) {
			this.tell(noTestSamples(name), 'error');
			return undefined;
		}
		// The saved pipeline: samples are linked to the saved file (an open document may lag behind it).
		let yaml: string;
		try {
			yaml = new TextDecoder().decode(await vscode.workspace.fs.readFile(pipeline));
		} catch (e) {
			this.tell(testSamplesNotAdded(`${path.posix.basename(pipeline.path)}: ${errorText(e)}`), 'error');
			return undefined;
		}
		const processors = bloblangProcessors(parseYaml(yaml)).filter((p) => p.kind !== 'generate');
		const cwd = this.workingDirectory(pipeline);
		const dir = path.dirname(samplesFile.fsPath);
		const entries = this.panelsOf(pipeline);
		// Held first: an in-flight Add label or save relink changes the panels' links (as `relinkOnSave`).
		const releases = await Promise.all(entries.map((entry) => entry.hold()));
		const appends: SamplesAppend[] = [];
		const mappings: string[] = [];
		const missing: string[] = [];
		const links = new Set<string>();
		for (const [key, list] of tests.mappings) {
			const file = path.resolve(dir, key);
			const loading = processors.filter((p) => {
				const target = fromTargetOf(p, cwd);
				return target !== undefined && path.resolve(target.file) === file;
			});
			if (loading.length === 0) {
				missing.push(key);
				continue;
			}
			for (const p of loading) {
				// An open panel's samples link (it may differ from the processor's until a save).
				// Matched by its saved place: `p` is from the saved file, and a panel's `path` follows unsaved edits.
				const panel = entries.find((entry) => !entry.removed && !entry.sampleless && entry.ref && linkOf(entry.savedRef) === linkOf(linkOfProcessor(p)));
				const ref = panel?.ref ?? linkOfProcessor(p);
				if (links.has(linkOf(ref))) {
					continue;
				}
				links.add(linkOf(ref));
				appends.push({ ref, samples: list.map((s) => ({ name: s.name, content: testSampleContent(s.input) })) });
				mappings.push(p.label ?? p.path);
			}
		}
		let outcome;
		try {
			outcome = await this.samples.append(pipeline, appends);
		} finally {
			releases.forEach((release) => release());
		}
		await Promise.all(entries.map((entry) => entry.postSamples()));
		if (outcome.kind !== 'written') {
			this.tell(testSamplesNotAdded(outcome.kind === 'unreadable' ? samplesUnreadable(outcome.reason) : outcome.reason), 'error');
			return undefined;
		}
		const added = mappings.map((mapping, i) => ({ mapping, count: outcome.added[i].length })).filter((a) => a.count > 0);
		const told = added.length > 0 ? addedTestSamplesText(added) : '';
		this.tell(missing.length === 0 ? told || noTestSamples(name) : told ? `${told}. ${notLoadedText(missing)}` : notLoadedText(missing));
		return { added, missing };
	}

	/**
	 * Picks one of several importers (story 68): the seam, else a quick pick naming each processor and
	 * pipeline, with `placeHolder` (story 69: Test mapping's, or the back lens's navigation one).
	 */
	private async pickImporter(importers: readonly BloblImporter[], placeHolder = PICK_IMPORTER_PLACEHOLDER): Promise<BloblImporter | undefined> {
		if (this.options.pickImporter) {
			return this.options.pickImporter(importers, placeHolder);
		}
		const items = importers.map((importer) => ({
			label: importer.title,
			description: this.source.workspace.asRelativePath(importer.uri, true),
			importer,
		}));
		const picked = await this.source.window.showQuickPick(items, { placeHolder, matchOnDescription: true });
		return picked?.importer;
	}

	/**
	 * Story 69: the `.blobl` back lens. Opens the pipeline of `importer` (given by a lens naming one),
	 * else of the one processor that loads `blobl`, else of the one picked when several do (none on
	 * Esc), with the cursor at the start of that processor's mapping line. With none, nothing opens.
	 * Never throws.
	 */
	async openImporter(blobl?: unknown, importer?: unknown): Promise<void> {
		try {
			if (!(blobl instanceof vscode.Uri)) {
				return;
			}
			let chosen = isImporter(importer) ? importer : undefined;
			if (!chosen) {
				const importers = await this.importersOf(blobl);
				chosen = importers.length <= 1 ? importers[0] : await this.pickImporter(importers, PICK_PIPELINE_PLACEHOLDER);
			}
			if (!chosen) {
				return;
			}
			const doc = this.documentOf(chosen.uri) ?? await this.source.workspace.openTextDocument(chosen.uri);
			const processor = bloblangProcessorByPath(bloblangProcessors(parsedDocument(doc).parsed), chosen.path);
			const at = processor ? new vscode.Position(doc.positionAt(processor.keyRange[0]).line, 0) : new vscode.Position(0, 0);
			const range = new vscode.Range(at, at);
			const editor = await this.source.window.showTextDocument(doc, { viewColumn: editorColumn(chosen.uri, this.source), preserveFocus: false, selection: range });
			editor.revealRange(range, vscode.TextEditorRevealType.InCenter);
		} catch (e) {
			this.log(`Open in pipeline: ${errorText(e)}`);
		}
	}

	/** The open document of the file at `fsPath`, if any (story 68). */
	openFile(fsPath: string): vscode.TextDocument | undefined {
		const target = path.resolve(fsPath);
		return this.source.workspace.textDocuments.find((d) => d.uri.scheme === 'file' && path.resolve(d.uri.fsPath) === target);
	}

	/** The open document of `uri`, if any. */
	documentOf(uri: vscode.Uri): vscode.TextDocument | undefined {
		const key = uri.toString();
		return this.source.workspace.textDocuments.find((d) => d.uri.toString() === key);
	}

	/** Opens `uri`'s document in the background when it is not open (story 68); a failure is logged. */
	async ensureOpen(uri: vscode.Uri): Promise<void> {
		if (this.documentOf(uri)) {
			return;
		}
		try {
			await this.source.workspace.openTextDocument(uri);
		} catch (e) {
			this.log(`Test mapping: could not open ${path.posix.basename(uri.path)}: ${errorText(e)}`);
		}
	}

	/** The working directory of a spawn about `uri` (bug 67's rule). */
	workingDirectory(uri: vscode.Uri): string {
		return workingDirectoryFor(uri, (u) => this.source.workspace.getWorkspaceFolder(u));
	}

	/** Story 68: `testBlobl`'s standalone panel on `blobl`, one at a time; a second one reveals it. */
	private async openStandalone(blobl: vscode.Uri): Promise<BloblangPanelHandle | undefined> {
		const open = this.live(blobl, '');
		if (open) {
			open.panel.reveal(undefined, true);
			return open;
		}
		await this.ensureOpen(blobl);
		const doc = this.documentOf(blobl);
		if (!doc) {
			this.tell(NO_LONGER_THERE);
			return undefined;
		}
		const text = doc.getText();
		const processor = wholeFileProcessor(blobl, text);
		const title = standaloneTitle(blobl);
		const yamlColumn = editorColumnOf(blobl, this.source);
		const placed = await this.placement(blobl, yamlColumn);
		const panel = this.createPanel(title, placed.column);
		const entry = new BloblangPanel(blobl, processor, text, [], panel, this, { standalone: true });
		this.panels.add(entry);
		panel.onDidDispose(() => {
			entry.dispose();
			this.panels.delete(entry);
		});
		// No samples file (`data-samples`): the input lives only in the panel.
		panel.webview.html = webviewHtml(panel.webview, this.options.extensionUri, 'bloblang', title, {
			file: path.posix.basename(blobl.path),
			kind: processor.kind,
		});
		const returnTo = !placed.movedFocus || yamlColumn === undefined ? undefined
			: placed.created !== undefined && yamlColumn >= placed.created ? (yamlColumn + 1) as vscode.ViewColumn : yamlColumn;
		if (returnTo !== undefined) {
			await this.returnFocus(doc, returnTo, placed.through);
		}
		return entry;
	}

	/** A new test panel in `column`, without focus. */
	private createPanel(title: string, column: vscode.ViewColumn): vscode.WebviewPanel {
		return this.source.window.createWebviewPanel(
			BLOBLANG_VIEW_TYPE,
			title,
			{ viewColumn: column, preserveFocus: true },
			{
				enableScripts: true,
				retainContextWhenHidden: false,
				localResourceRoots: [vscode.Uri.joinPath(this.options.extensionUri, 'dist')],
			},
		);
	}

	private enqueue<T>(run: () => Promise<T>): Promise<T> {
		const next = this.queue.then(run, run);
		this.queue = next.catch(() => undefined);
		return next;
	}

	/** `show`, one at a time; story 68: `blobl`, the `.blobl` it was opened from, gets focus back and names the page's file. */
	private async open(uri: vscode.Uri, processorPath: string, blobl?: vscode.Uri): Promise<BloblangPanelHandle | undefined> {
		const open = this.live(uri, processorPath);
		if (open) {
			open.panel.reveal(undefined, true);
			return open;
		}
		const doc = this.source.workspace.textDocuments.find((d) => d.uri.toString() === uri.toString());
		const processors = doc && this.options.detection.isDetected(uri) ? bloblangProcessors(parsedDocument(doc).parsed) : [];
		const processor = bloblangProcessorByPath(processors, processorPath);
		if (!processor) {
			this.tell(NO_LONGER_THERE);
			return undefined;
		}
		const title = bloblangTitle(processor);
		// The graph's lock sequence first (bug 19): it and the placement both move focus.
		try {
			await this.options.graphSettled?.(uri);
		} catch (e) {
			this.log(`Test mapping: ${errorText(e)}`);
		}
		// Story 68: opened from a `.blobl`, focus returns to its editor (a config opened in the background has none).
		const focusDoc = (blobl && this.documentOf(blobl)) ?? doc;
		const yamlColumn = editorColumnOf(focusDoc!.uri, this.source);
		const placed = await this.placement(uri, yamlColumn);
		const panel = this.createPanel(title, placed.column);
		const entry = new BloblangPanel(uri, processor, doc!.getText(), processors, panel, this);
		if (doc!.isDirty) {
			this.dirty.add(uri.toString());
		}
		this.panels.add(entry);
		panel.onDidDispose(() => {
			entry.dispose();
			this.panels.delete(entry);
		});
		// The file's name, for the error cards' "<file> line F" (4.8), and its samples file's (4.9).
		const samplesFile = processor.kind === 'generate' ? undefined : samplesUri(uri);
		panel.webview.html = webviewHtml(panel.webview, this.options.extensionUri, 'bloblang', title, {
			// Story 68: a linked `.blobl`'s name (its positions are the run's); the snapshot's wins.
			file: path.posix.basename((blobl && this.documentOf(blobl) ? blobl : uri).path),
			// The kind (16), so a generate panel's first paint is already output only.
			kind: processor.kind,
			...(samplesFile ? { samples: path.posix.basename(samplesFile.path) } : {}),
		});
		// A new group took focus: it goes back to the YAML editor, in its column now (a group created
		// before the YAML's renumbers the columns after it).
		const returnTo = !placed.movedFocus || yamlColumn === undefined ? undefined
			: placed.created !== undefined && yamlColumn >= placed.created ? (yamlColumn + 1) as vscode.ViewColumn : yamlColumn;
		if (focusDoc && returnTo !== undefined) {
			await this.returnFocus(focusDoc, returnTo, placed.through);
		}
		return entry;
	}

	/**
	 * Gives focus back to `doc` in `column` (4.17) and confirms it (`returnFocusTo`: 4.13, bug 19),
	 * taking it back only from the groups the placement moved focus through (`through`). A retake
	 * that did not hold is logged; focus the user moved elsewhere is left there.
	 */
	private async returnFocus(doc: vscode.TextDocument, column: vscode.ViewColumn, through: readonly vscode.ViewColumn[]): Promise<void> {
		try {
			if (await returnFocusTo(doc, column, through, this.source) === 'missed') {
				this.log('Test mapping: focus did not stay in the YAML.');
			}
		} catch (e) {
			this.log(`Test mapping: could not return focus to the YAML: ${errorText(e)}`);
		}
	}

	/**
	 * Where a new panel goes (4.17, AD-1): the test group, if there is one; else, with the file's
	 * graph open (or a graph's group beside the YAML), a new group below the graph's group; else
	 * beside the YAML. `movedFocus`: focus moved to another group; `created`: the column of a group
	 * created for it.
	 */
	private async placement(
		uri: vscode.Uri, yamlColumn: vscode.ViewColumn | undefined,
	): Promise<{
		readonly column: vscode.ViewColumn; readonly movedFocus: boolean; readonly created?: vscode.ViewColumn; readonly through: readonly vscode.ViewColumn[];
	}> {
		const groups = this.source.window.tabGroups;
		const testGroup = groups.all.find(isTestGroup);
		if (testGroup) {
			return { column: testGroup.viewColumn, movedFocus: false, through: [] };
		}
		let graph: vscode.ViewColumn | undefined;
		try {
			graph = this.options.graphColumn?.(uri);
		} catch (e) {
			this.log(`Test mapping: ${errorText(e)}`);
		}
		if (graph === undefined || graph === yamlColumn) {
			// Never into a graph's group: `Beside` would land in the one right of the active group.
			const beside = groups.all.find((g) => g.viewColumn === groups.activeTabGroup.viewColumn + 1);
			graph = beside && holdsGraph(beside) ? beside.viewColumn : undefined;
		}
		if (graph !== undefined) {
			const below = await newGroupNextTo(graph, 'below', this.source);
			if (below !== undefined) {
				// The new group's column: the groups from it on (the YAML's, maybe) are one further now.
				return { column: below, movedFocus: true, created: below, through: [graph, below] };
			}
			this.log('Test mapping: could not open a group below the graph.');
			return { column: vscode.ViewColumn.Beside, movedFocus: true, through: [graph] };
		}
		return { column: vscode.ViewColumn.Beside, movedFocus: false, through: [] };
	}

	/**
	 * Runs the processor of `current` (the one at `processorPath` of `uri`, now) on `input`. Its
	 * result's file positions are those of `current.text`, the document the run used.
	 */
	async runTest(uri: vscode.Uri, current: Current, processorPath: string, input: TestInput): Promise<MappingTestOutcome> {
		const state = this.options.binary.state;
		const { processor, text } = current;
		if (!processor) {
			return {
				result: { kind: 'error', message: `There is no mapping at ${processorPath} in ${path.posix.basename(uri.path)} any more.` },
				durationMs: 0,
				binary: null,
			};
		}
		const cwd = this.workingDirectory(uri);
		const locate = (line: number, char: number): FilePosition => positionIn(text, processor.positions.offsetAt(line, char));
		// A generate mapping runs on no input of the panel's (16): `testConfig` gives it an empty message.
		const { content, meta } = processor.kind === 'generate' ? { content: '', meta: {} } : input;
		return (this.options.run ?? runMappingTest)(state, processor.kind, processor.source, content, meta, this.options.storageDir, { cwd, locate, resource: uri });
	}

	/**
	 * Go to line (4.8): shows `uri` in its editor group with the cursor at the start of the 1-based
	 * `line` (past the end: the last line), revealed in the centre, and the editor takes focus.
	 */
	async goToLine(uri: vscode.Uri, line: number): Promise<void> {
		const doc = this.source.workspace.textDocuments.find((d) => d.uri.toString() === uri.toString())
			?? await this.source.workspace.openTextDocument(uri);
		const at = new vscode.Position(Math.max(0, Math.min(line, doc.lineCount) - 1), 0);
		const range = new vscode.Range(at, at);
		const editor = await this.source.window.showTextDocument(doc, { viewColumn: editorColumn(uri, this.source), preserveFocus: false, selection: range });
		editor.revealRange(range, vscode.TextEditorRevealType.InCenter);
	}

	/**
	 * Esc in the panel (4.11): shows `uri` in its editor group (`editorColumnOf`) and the editor takes
	 * focus; the cursor and selection stay as they were. With no editor or tab of it, nothing happens
	 * (as the graph's).
	 */
	async focusEditor(uri: vscode.Uri, fallback?: vscode.Uri): Promise<void> {
		const column = editorColumnOf(uri, this.source);
		if (column === undefined) {
			// Story 68: a linked `.blobl` with no editor: the config's.
			if (fallback && fallback.toString() !== uri.toString()) {
				await this.focusEditor(fallback);
			}
			return;
		}
		const doc = this.source.workspace.textDocuments.find((d) => d.uri.toString() === uri.toString()) ?? await this.source.workspace.openTextDocument(uri);
		await this.source.window.showTextDocument(doc, { viewColumn: column, preserveFocus: false });
	}

	/** The end-of-line hints' current ranges in `uri` (test seam: decorations can't be read back). */
	hintRanges(uri: vscode.Uri): vscode.Range[] {
		return this.hints.ranges(uri);
	}

	/**
	 * The open panel of the processor at `processorPath` of `uri`, if any; else a removed panel whose
	 * last path it is (4.10) (test seam).
	 */
	panelFor(uri: vscode.Uri, processorPath: string): BloblangPanelHandle | undefined {
		const key = keyOf(uri, processorPath);
		return this.live(uri, processorPath) ?? [...this.panels].find((entry) => entry.key === key);
	}

	/** Whether `uri`'s document counts as having unsaved changes (the dirty set, 4.10) (test seam). */
	hasUnsavedChanges(uri: vscode.Uri): boolean {
		return this.dirty.has(uri.toString());
	}

	/** How many Bloblang panels are open. */
	get size(): number {
		return this.panels.size;
	}

	dispose(): void {
		for (const subscription of this.subscriptions) {
			subscription.dispose();
		}
		for (const entry of [...this.panels.values()]) {
			entry.panel.dispose();
		}
		this.panels.clear();
		this.hints.dispose();
		this.samples.dispose();
	}
}

/**
 * The editor group of `uri`'s editor: a visible editor's, else the group with a tab of it, else the
 * first group.
 */
function editorColumn(uri: vscode.Uri, source: BloblangPanelsSource): vscode.ViewColumn {
	const key = uri.toString();
	const visible = source.window.visibleTextEditors.find((e) => e.document.uri.toString() === key)?.viewColumn;
	if (visible !== undefined) {
		return visible;
	}
	const group = source.window.tabGroups.all.find((g) => g.tabs.some((t) => t.input instanceof vscode.TabInputText && t.input.uri.toString() === key));
	return group?.viewColumn ?? vscode.ViewColumn.One;
}

/** The column of a visible editor of `uri`, else of a group with a tab of it (4.17: focus returns there). */
function editorColumnOf(uri: vscode.Uri, source: BloblangPanelsSource): vscode.ViewColumn | undefined {
	const key = uri.toString();
	const groups = source.window.tabGroups;
	if (isTextTabOf(groups.activeTabGroup.activeTab, key)) {
		return groups.activeTabGroup.viewColumn;
	}
	return source.window.visibleTextEditors.find((e) => e.document.uri.toString() === key && e.viewColumn !== undefined)?.viewColumn
		?? groups.all.find((g) => g.tabs.some((t) => isTextTabOf(t, key)))?.viewColumn;
}

/** Whether `value` is a `BloblImporter` (a back lens's argument, story 69). */
function isImporter(value: unknown): value is BloblImporter {
	const v = value as Partial<BloblImporter> | null | undefined;
	return typeof v === 'object' && v !== null && v.uri instanceof vscode.Uri && typeof v.path === 'string' && typeof v.title === 'string';
}

/** The text of the mapping's 1-based `line`; `undefined` past its lines (a final line break starts none). */
function mappingLineText(source: string, line: number): string | undefined {
	const lines = source.replace(/\n$/, '').split('\n');
	return line >= 1 && line <= lines.length ? lines[line - 1] : undefined;
}

/**
 * The 1-based line and UTF-16 character of `offset` in `text`, as `TextDocument.positionAt` gives
 * them plus 1 (line breaks: `\r\n`, `\n`, `\r`); an offset past the end is the end.
 */
export function positionIn(text: string, offset: number): FilePosition {
	const at = Math.max(0, Math.min(offset, text.length));
	let line = 1;
	let start = 0;
	for (let i = 0; i < at; i++) {
		const c = text.charCodeAt(i);
		if (c === 10 || (c === 13 && text.charCodeAt(i + 1) !== 10)) {
			line++;
			start = i + 1;
		}
	}
	return { line, char: at - start + 1 };
}

/**
 * The previous step's title (4.18): of the processor just before `current`'s in its own list, or
 * (23) the document's generate input before its `pipeline.processors[0]`; none: no such step.
 */
function previousStepOf(current: Current): string | undefined {
	const step = current.processor && current.processor.kind !== 'generate'
		? previousSteps(current.processors, current.processor.path)[0]
		: undefined;
	return step ? stepTitle(step) : undefined;
}

/** Story 9.6: whether `b` is the input `a` ran on (its content and metadata). */
function sameInput(a: TestInput, b: TestInput): boolean {
	const keys = Object.keys(a.meta);
	return a.content === b.content && keys.length === Object.keys(b.meta).length
		&& keys.every((k) => Object.prototype.hasOwnProperty.call(b.meta, k) && a.meta[k] === b.meta[k]);
}

/** What links a processor to its samples (4.18): its label, else its path (AD-22). */
function linkOfProcessor(processor: BloblangProcessor): SampleRef {
	return processor.label !== undefined ? { label: processor.label, path: processor.path } : { path: processor.path };
}

/** A samples link as messages name it (4.10): its label, else its path. */
function linkName(ref: SampleRef): string {
	return ref.label ?? ref.path;
}

/** Story 68: whether `uri` is a `.blobl` file (its open document's language, else its name). */
function isBloblFile(uri: vscode.Uri, doc: vscode.TextDocument | undefined): boolean {
	return doc ? doc.languageId === BLOBLANG_LANGUAGE_ID : uri.path.endsWith('.blobl');
}

/** Story 68: a standalone `.blobl` panel's title, `Bloblang: <file>`. */
function standaloneTitle(blobl: vscode.Uri): string {
	return `Bloblang: ${path.posix.basename(blobl.path)}`;
}

/** Story 68: a `.blobl` file as one `mapping`: the whole text, at its own positions; no path. */
function wholeFileProcessor(blobl: vscode.Uri, text: string): BloblangProcessor {
	return {
		path: '', kind: 'mapping', label: path.posix.basename(blobl.path), keyRange: [0, 0], range: [0, text.length], source: text,
		positions: plainPositions(text),
	};
}

function keyOf(uri: vscode.Uri, processorPath: string): string {
	return `${uri.toString()}#${processorPath}`;
}

/**
 * Ticket 30: an error result with the loaded secret values of `uri`'s folder masked (the binary's
 * text may quote one); a successful output or a deleted message is the pipeline's own data, as is.
 * Ticket 32: a missing variable's name that masking would change is left out (it would show a
 * secret value on its button).
 */
function maskedResult(result: MappingTestOutcome['result'], uri: vscode.Uri, source: BloblangPanelsSource): MappingTestOutcome['result'] {
	const values = activeSecretValues();
	if (!values || result.kind === 'ok' || result.kind === 'deleted') {
		return result;
	}
	const scope = source.workspace.getWorkspaceFolder(uri)?.uri.toString() ?? WINDOW_SCOPE;
	const mask = (text: string) => values.mask(text, scope);
	if (result.kind === 'parseError') {
		return { ...result, message: mask(result.message), excerpt: mask(result.excerpt) };
	}
	if (result.kind === 'error' && result.missingVariables !== undefined) {
		const { missingVariables, ...rest } = result;
		const names = missingVariables.filter((name) => mask(name) === name);
		return { ...rest, message: mask(result.message), ...(names.length > 0 ? { missingVariables: names } : {}) };
	}
	return { ...result, message: mask(result.message) };
}
