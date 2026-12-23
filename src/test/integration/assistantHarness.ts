// The RPCN AI Assistant integration suites' shared harness (story 82, split out of suites/99c-assistant.ts):
// the helpers, the mutable recorders and the hooks every assistant suite file registers through
// `useAssistantSuite()`. See suites/99c-assistant.ts for what the suites cover.
import * as assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { type AssistantAccess, type AssistantAccessUi } from '../../adapters/vscode/assistantAccess';
import { ASSISTANT_VIEW_ID, bundledSkillsDir, type AssistantRunOutcome, type AssistantViewUi } from '../../adapters/vscode/assistantView';
import type { BinaryState } from '../../adapters/redpandaConnect/binary';
import {
	type AssistantApprovalDecision, type AssistantApprovalView, type AssistantStateMessage, type AssistantTurnView,
} from '../../shared/assistantProtocol';
import { type ExtensionApi } from '../../extension';
import { connectScript, fixtureBodies, makeTempDir, REPO_ROOT, VERSION_4_112_SCRIPT, writeFakeBinary } from '../helpers/fakeBinary';
import { EXTENSION_ID, userFilesHolding, waitFor, waitForAsync } from './helpers';

// Not sk-, so only the key mask itself can catch it. Random-looking throughout: the leak scan looks for any
// 12 of its characters, and none of them may be ordinary words of the suite's paths (`rpcn-assistant-…`).
export const KEY = 'Qz7wXkLp3mVt9rQs2NbHc8YdFg4JxWe6';
/** Story 6: the extension's global storage in the test run (the agent's sessions are under it). */
export const STORAGE_DIR = path.join(REPO_ROOT, '.vscode-test', 'user-data', 'User', 'globalStorage', EXTENSION_ID);
export const REQUEST = 'Design a Redpanda Connect pipeline: read orders from a topic and post them to an API; failures to a dead-letter topic.';

/**
 * Registers the assistant suites' hooks (`suiteSetup`, `suiteTeardown`, `teardown`, `setup`) in the calling
 * suite and returns its helpers and recorders: fresh ones on each call, so a suite never sees another's
 * cards or approvals. `root`, `ws` and `binary` are getters (set in `suiteSetup`); `undoWith` and
 * `approveWith` are set through the returned object.
 */
export function useAssistantSuite() {
	const api = () => vscode.extensions.getExtension<ExtensionApi>(EXTENSION_ID)!.exports;
	const assistant = () => api().assistant!;
	const view = () => assistant().view;
	const state = (): AssistantStateMessage => view().state();
	/** Story 8.12: the conversation's last turn (the current or last run's). */
	const turn = (): AssistantTurnView => {
		const t = state().turns.at(-1);
		assert.ok(t, `a turn: ${JSON.stringify(state())}`);
		return t;
	};
	/** Story 8.12: the last turn's step labels. */
	const labels = (): string[] => turn().steps.map((x) => x.label);
	/** Story 8.7: the graph of `file` is beside its editor (another view column). */
	const assertBeside = (file: string) => {
		const editor = vscode.window.visibleTextEditors.find((e) => e.document.uri.fsPath === file);
		const graph = api().graphPanels.panelFor(vscode.Uri.file(file))?.panel.viewColumn;
		assert.ok(editor && graph !== undefined && editor.viewColumn !== undefined && graph !== editor.viewColumn, `the graph (${graph}) beside the pipeline (${editor?.viewColumn})`);
	};
	let root: string;
	let ws: string;
	let binary: BinaryState;
	let originalViewUi: AssistantViewUi;
	let originalAccessUi: AssistantAccessUi;
	let originalEndpoint: AssistantAccess['endpoint'];
	/**
	 * Story 8.3: the suite's access UI: the base URL box keeps its prefilled value, the auth pick takes the
	 * current value (first), the key box gives KEY; confirms say yes; the progress runs the task.
	 */
	const accessUi: AssistantAccessUi = {
		input: async (o) => (o.password ? KEY : o.value),
		pick: async (items) => items[0],
		confirm: async () => true,
		progress: (_title, task) => task(),
		showInfo: async (m) => shown.push(m),
		showError: async (m) => {
			shown.push(m);
			return undefined;
		},
	};
	/** Story 8.3: the endpoint stub of the tests outside the access suite: every test call passes (no list), no network. */
	const passingEndpoint: AssistantAccess['endpoint'] = async () => ({ ok: true, models: null });
	/** Story 8.3: the assistant's user settings a set-up or the model pick writes, removed. */
	const resetSettings = async () => {
		const config = vscode.workspace.getConfiguration('redpandaConnect.assistant');
		for (const name of ['model', 'baseUrl', 'auth']) {
			if (config.inspect(name)?.globalValue !== undefined) {
				await config.update(name, undefined, vscode.ConfigurationTarget.Global);
			}
		}
	};
	const approvals: string[] = [];
	const shown: string[] = [];
	/** Story 8.12: Undo's questions, its answer, the info messages, the links opened outside. */
	const undoAsked: string[] = [];
	let undoWith = true;
	const infos: string[] = [];
	/** Story 13: the warnings shown (Ask RPCN Assistant on a file that is no pipeline). */
	const warnings: string[] = [];
	const externals: string[] = [];
	/** Manual check 3: what went to the clipboard seam. */
	const copied: string[] = [];
	/**
	 * Story 8.5: each approval card's decision (default: Deny), posted as the webview would
	 * (`approvalDecided`) once the card is in the current turn. `approvals` gets each card's summary,
	 * `cards` the whole card.
	 */
	let approveWith: (card: AssistantApprovalView) => AssistantApprovalDecision | Promise<AssistantApprovalDecision> = () => 'deny';
	const cards: AssistantApprovalView[] = [];
	const decided = new Set<string>();
	let approvalWatch: vscode.Disposable | undefined;

	/**
	 * Starts a run and waits until it has started (or ended without starting); resolves with a promise of
	 * its outcome, so the caller can act on the run while it goes.
	 */
	const startRun = async (request = REQUEST): Promise<{ readonly done: Promise<AssistantRunOutcome> }> => {
		const before = view().runsStarted;
		let settled = false;
		const done = view().run(request).finally(() => {
			settled = true;
		});
		await waitFor(() => view().runsStarted > before || settled, 10_000);
		return { done };
	};
	/** The posted answers for the open cards: each card's first option (the pick). */
	const answerPicks = async () => {
		const q = state().questions!;
		await view().receive({ type: 'answered', id: q.id, answers: q.questions.map((x) => x.options[0].label) });
	};
	/**
	 * NO_LEAK (review 11): neither the key nor any 12-character slice of it (its first and last 16 among
	 * them) is in a setting, a global storage file, a posted message or the output channel.
	 */
	const assertNoLeak = () => {
		const pieces = new Set([KEY, KEY.slice(0, 16), KEY.slice(-16)]);
		for (let i = 0; i + 12 <= KEY.length; i++) {
			pieces.add(KEY.slice(i, i + 12));
		}
		const posted = JSON.stringify(view().posted);
		const lines = api().outputLines().join('\n');
		for (const piece of pieces) {
			assert.deepStrictEqual(userFilesHolding(piece), [], `settings or global storage hold ${piece.length} characters of the key`);
			assert.ok(!posted.includes(piece), 'posted messages');
			assert.ok(!lines.includes(piece), 'output channel');
		}
	};
	/** Story 8.2: `redpandaConnect.assistant.skillsPath` in the user settings (`undefined`: removed). */
	const setSkillsPath = async (value: string | undefined) => {
		await vscode.workspace.getConfiguration('redpandaConnect.assistant').update('skillsPath', value, vscode.ConfigurationTarget.Global);
	};
	/** Story 10: `redpandaConnect.assistant.skillsSource` in the user settings (`undefined`: removed). */
	const setSkillsSource = async (value: string | undefined) => {
		await vscode.workspace.getConfiguration('redpandaConnect.assistant').update('skillsSource', value, vscode.ConfigurationTarget.Global);
	};
	/** Story 8.2: a local copy of the bundled skills (a checkout's layout: `.claude-plugin/` and `skills/`). */
	const localSkills = (): string => {
		const dir = path.join(root, 'local-rpcn-skills');
		fs.rmSync(dir, { recursive: true, force: true });
		fs.cpSync(bundledSkillsDir(vscode.extensions.getExtension(EXTENSION_ID)!.extensionUri), dir, { recursive: true });
		return dir;
	};
	const resetWorkspace = () => {
		fs.rmSync(ws, { recursive: true, force: true });
		fs.mkdirSync(ws, { recursive: true });
	};
	/** Epic 9, story 2: a test file with 3 cases (at lines 2, 4 and 6), as rpcn-test writes one. */
	const UNIT_CASES = 'tests:\n  - name: small order\n    input_batch: []\n  - name: large order\n    input_batch: []\n  - name: dropped order\n    input_batch: []\n';
	const UNIT_LINES = [2, 4, 6];
	/**
	 * Epic 9, story 2: runs `fn` with the extension's own binary (the Testing view's) a fake `rpk` first on PATH (the
	 * resolver takes `rpk` on PATH before anything; `binaryPath` is only a fallback) whose `rpk connect test` passes
	 * (`Test '<pipeline>' succeeded`), the Test Results panel and peek view kept shut; `fn` gets the fake's
	 * `redpanda-connect` (for the assistant's own binary). After it, PATH, the binary, those settings and the
	 * assistant view (Show in Testing view moved the sidebar) are back.
	 */
	const withTestingBinary = async (fn: (bin: string) => Promise<void>, run?: string) => {
		// Story 8.17: with `run`, the fake's `run` script (a local run that lives until stopped).
		const bin = writeFakeBinary(root, run ? 'redpanda-connect-run' : 'redpanda-connect-unit-tests', connectScript({ version: '4.112.0', ...fixtureBodies('4.112.0'), ...(run ? { run } : {}) }));
		const dir = path.join(root, 'unit-tests-path');
		fs.mkdirSync(dir, { recursive: true });
		const rpk = path.join(dir, 'rpk');
		fs.writeFileSync(rpk, `#!/bin/sh\nif [ "$1" = connect ]; then shift; fi\nexec '${bin}' "$@"\n`, { mode: 0o755 });
		const testing = vscode.workspace.getConfiguration('testing');
		const originalPath = process.env.PATH;
		await testing.update('automaticallyOpenTestResults', 'neverOpen', vscode.ConfigurationTarget.Global);
		await testing.update('automaticallyOpenPeekView', 'never', vscode.ConfigurationTarget.Global);
		process.env.PATH = `${dir}${path.delimiter}${originalPath ?? ''}`;
		try {
			// A refresh already in flight (an earlier suite's binary change) may still answer from the old PATH.
			let state = api().redpandaConnect.state;
			assert.ok(await waitForAsync(async () => {
				state = await api().redpandaConnect.refresh();
				return state.kind === 'ok' && state.path === rpk;
			}, 30_000), `the fake rpk is the extension's binary: ${JSON.stringify(state)}`);
			await fn(bin);
		} finally {
			process.env.PATH = originalPath;
			await api().redpandaConnect.refresh();
			await testing.update('automaticallyOpenTestResults', undefined, vscode.ConfigurationTarget.Global);
			await testing.update('automaticallyOpenPeekView', undefined, vscode.ConfigurationTarget.Global);
			await vscode.commands.executeCommand(`${ASSISTANT_VIEW_ID}.focus`);
			await waitFor(() => view().visible, 10_000);
		}
	};
	/** Epic 9, story 2: Show in Testing view on `turnId` ran `testFile`: the Testing view took the sidebar, each case passed. */
	const assertShownInTesting = async (turnId: string, testFile: string) => {
		const uri = vscode.Uri.file(testFile);
		const from = api().outputLines().length;
		await view().receive({ type: 'turnAction', turn: turnId, action: 'showInTesting' });
		assert.ok(await waitFor(() => UNIT_LINES.every((l) => api().pipelineTests.resultOf(uri, l)?.state === 'passed'), 30_000),
			`each case passed: ${JSON.stringify(UNIT_LINES.map((l) => api().pipelineTests.resultOf(uri, l)))}`);
		assert.ok(await waitFor(() => !view().visible, 5_000), 'the Testing view took the sidebar');
		assert.ok(api().outputLines().slice(from).some((l) => l === `Assistant: Show in Testing view: running ${path.relative(ws, testFile).split(path.sep).join('/')}.`), api().outputLines().slice(from).join('\n'));
	};

	suiteSetup(async () => {
		await vscode.extensions.getExtension(EXTENSION_ID)!.activate();
		root = fs.realpathSync(makeTempDir('rpcn-assistant-'));
		ws = path.join(root, 'ws');
		fs.mkdirSync(ws);
		const bin = writeFakeBinary(root, 'redpanda-connect', VERSION_4_112_SCRIPT);
		binary = { kind: 'ok', path: bin, version: '4.112.0', invocation: [bin] };
		originalViewUi = view().ui;
		originalAccessUi = assistant().access.ui;
		originalEndpoint = assistant().access.endpoint;
		assistant().access.endpoint = passingEndpoint;
		await resetSettings();
		approvalWatch = view().onDidChange(() => {
			const t = view().state().turns.at(-1);
			for (const card of t?.approvals ?? []) {
				// Each run's host numbers its approvals from 1: a card is its turn's and its id.
				const key = `${t!.id}/${card.id}`;
				if (!decided.has(key)) {
					decided.add(key);
					approvals.push(card.summary);
					cards.push(card);
					void Promise.resolve(approveWith(card)).then((decision) => view().receive({ type: 'approvalDecided', id: card.id, decision }));
				}
			}
		});
		view().ui = {
			confirmUndo: async (message) => {
				undoAsked.push(message);
				return undoWith;
			},
			info: async (message) => infos.push(message),
			warn: async (message) => warnings.push(message),
			writeClipboard: async (text) => {
				copied.push(text);
			},
			openExternal: async (uri) => {
				externals.push(uri.toString());
				return true;
			},
		};
		assistant().access.ui = accessUi;
		await assistant().setAccessForTest({ key: null, binary, workspace: ws, uv: true });
		await vscode.commands.executeCommand(`${ASSISTANT_VIEW_ID}.focus`);
		await waitFor(() => view().visible, 10_000);
	});

	suiteTeardown(async () => {
		if (!root) {
			return;
		}
		view().stop();
		await waitFor(() => !view().running, 10_000);
		approvalWatch?.dispose();
		view().forgetSessionForTest();
		assistant().setHostFactory(undefined);
		await setSkillsPath(undefined);
		await setSkillsSource(undefined);
		await assistant().setAccessForTest({ key: null, model: null, baseUrl: null, auth: null, binary: null, workspace: null, uv: null });
		view().idleTimeoutMs = undefined;
		view().ui = originalViewUi;
		assistant().access.ui = originalAccessUi;
		assistant().access.endpoint = originalEndpoint;
		await resetSettings();
		fs.rmSync(root, { recursive: true, force: true });
	});

	teardown(async () => {
		// A failed test may leave its run waiting: stopped, so the next one is not busy.
		view().stop();
		assert.ok(await waitFor(() => !view().running, 30_000), 'the run ended after Stop');
	});

	setup(async () => {
		approveWith = () => 'deny';
		approvals.length = 0;
		cards.length = 0;
		decided.clear();
		view().forgetSessionForTest();
		shown.length = 0;
		undoAsked.length = 0;
		undoWith = true;
		infos.length = 0;
		warnings.length = 0;
		externals.length = 0;
		copied.length = 0;
		// Story 8.12: each test starts a new conversation (the previous one's turns and snapshots go).
		await view().newConversation();
		resetWorkspace();
	});

	return {
		api,
		assistant,
		view,
		state,
		turn,
		labels,
		assertBeside,
		accessUi,
		passingEndpoint,
		resetSettings,
		approvals,
		shown,
		undoAsked,
		infos,
		warnings,
		externals,
		copied,
		cards,
		decided,
		startRun,
		answerPicks,
		assertNoLeak,
		setSkillsPath,
		setSkillsSource,
		localSkills,
		resetWorkspace,
		UNIT_CASES,
		UNIT_LINES,
		withTestingBinary,
		assertShownInTesting,
		get root() {
			return root;
		},
		get ws() {
			return ws;
		},
		get binary() {
			return binary;
		},
		get originalViewUi() {
			return originalViewUi;
		},
		get originalAccessUi() {
			return originalAccessUi;
		},
		get originalEndpoint() {
			return originalEndpoint;
		},
		get undoWith() {
			return undoWith;
		},
		set undoWith(value: typeof undoWith) {
			undoWith = value;
		},
		get approveWith() {
			return approveWith;
		},
		set approveWith(value: typeof approveWith) {
			approveWith = value;
		},
	};
}
