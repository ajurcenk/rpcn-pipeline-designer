import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import type { AssistantStatus } from '../../../shared/assistantProtocol';
import { agentFolders, sessionRecords } from '../../../adapters/assistant/env';
import type { AssistantHost, AssistantHostFactory, AssistantListener } from '../../../adapters/assistant/host';
import { Runner, type RunnerModules } from '../../../adapters/vscode/assistantView/runner';
import { dropTurn, findTurn, newTurnStore, nextStepId, type TurnStore } from '../../../adapters/vscode/assistantView/turnStore';
import type { AssistantViewOptions, Turn } from '../../../adapters/vscode/assistantView/viewTypes';

/** A fake host the test drives: its listener, its start settled by hand, and its `cancel` calls in `log`. */
interface FakeHost extends AssistantHost {
	readonly name: string;
	listener: AssistantListener | undefined;
	/** Ends the run: `result`, then `start` settles. */
	finish(stopped: boolean): void;
	/** Ends the run with no `result`: only `start` settles. */
	settle(): void;
}

function fakeHost(name: string, log: string[], onCancel: (host: FakeHost) => void = (h) => h.finish(true)): FakeHost {
	let settle: () => void = () => undefined;
	const host: FakeHost = {
		name,
		listener: undefined,
		start: (_request, listener) => {
			host.listener = listener;
			return new Promise<void>((resolve) => {
				settle = resolve;
			});
		},
		answer: () => undefined,
		approve: () => undefined,
		cancel: () => {
			log.push(`cancel ${name}`);
			onCancel(host);
		},
		finish: (stopped) => {
			host.listener?.({ type: 'result', stopped, text: '' });
			settle();
		},
		settle: () => settle(),
	};
	return host;
}

/** A real runner over `store` with stub modules that let a `/design` run start in `workspace`. */
function runnerOf(store: TurnStore, storageDir: string, workspace: string, factory: AssistantHostFactory, posts: { count: number }): Runner {
	let gone = false;
	const modules = {
		gating: {
			lookUp: () => ({ kind: 'installed', files: {} }),
			recheckSkills: () => undefined,
			access: () => ({ state: 'ready', skills: { kind: 'bundled', dir: workspace } }),
			binary: () => ({ kind: 'ok', path: '/rpk' }),
			workspaceFolder: () => workspace,
			runtimeGone: () => gone,
			markRuntimeGone: () => {
				gone = true;
			},
		},
		stage: {},
		approvals: { closeOpen: () => undefined, isRemembered: () => false, openStatus: () => 'running' },
		review: { settleReview: () => undefined, clearPending: () => undefined, capCopies: () => undefined },
		attachments: { file: undefined, changeHint: () => null, attachHint: () => null, runStarted: () => undefined, attachPending: () => undefined, clear: () => undefined },
	} as unknown as RunnerModules;
	const options = {
		storageDir,
		log: () => undefined,
		runtime: { busy: false },
		access: {
			ready: Promise.resolve(),
			apiKey: () => Promise.resolve('key'),
			settings: () => ({ model: 'm', baseUrl: 'https://api.example.com' }),
			runStarting: () => undefined,
			recordRunError: () => ({ kind: 'other' }),
		},
	} as unknown as AssistantViewOptions;
	return new Runner({
		options,
		post: () => {
			posts.count++;
		},
		mask: (text) => text,
		now: () => 0,
		refreshStage: () => Promise.resolve(),
	}, store, modules, { factory: () => factory, idleTimeoutMs: () => undefined });
}

/** Waits until `cond` holds (the run's awaits before its host starts). */
async function until(cond: () => boolean): Promise<void> {
	for (let i = 0; i < 200 && !cond(); i++) {
		await new Promise((r) => setTimeout(r, 5));
	}
	assert.ok(cond(), 'timed out');
}

// Story 83: the view, its `ViewContext` and the runner hold one turn store and read it live.
suite('assistant runner and turn store (story 83)', () => {
	const turn = (id: string) => ({ id }) as unknown as Turn;

	test('RUNTIME_GONE (store): a turn dropped reassigns the store\'s turns, and a live reader sees the new array', () => {
		const store = newTurnStore();
		const a = turn('t1');
		const b = turn('t2');
		store.turns.push(a, b);
		// As the view's `ctx.turns` and `state()` read it.
		const turns = () => store.turns;
		const before = turns();
		dropTurn(store, a);
		assert.notStrictEqual(turns(), before, 'reassigned, not spliced');
		assert.strictEqual(turns(), store.turns);
		assert.deepStrictEqual(turns().map((t) => t.id), ['t2']);
		assert.strictEqual(findTurn(store, 't1'), undefined);
		assert.strictEqual(findTurn(store, 't2'), b);
	});

	test('RUNTIME_GONE (runner): the runtime-missing error takes the run\'s turn out of the store; the run is runtimeMissing', async () => {
		const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rpcn-runner-'));
		try {
			const host = fakeHost('h1', []);
			const store = newTurnStore();
			const turns = () => store.turns;
			const runner = runnerOf(store, root, root, () => host, { count: 0 });
			const going = runner.run('/design one');
			await until(() => host.listener !== undefined);
			const ran = store.current!;
			assert.ok(turns().includes(ran));
			host.listener!({ type: 'error', message: 'no runtime', runtimeMissing: true });
			assert.ok(!store.turns.includes(ran), 'gone from the store');
			assert.ok(!turns().includes(ran), 'a store reader sees it gone');
			assert.strictEqual(store.status, 'idle');
			assert.strictEqual(store.error, null);
			host.settle();
			assert.strictEqual(await going, 'runtimeMissing');
			assert.deepStrictEqual(turns(), []);
		} finally {
			fs.rmSync(root, { recursive: true, force: true });
		}
	});

	test('one step counter for every holder: a runner progress step and `nextStepId` interleave with distinct ids', async () => {
		const store = newTurnStore();
		assert.strictEqual(nextStepId(store), 'p1');
		store.stepSeq += 4;
		assert.strictEqual(nextStepId(store), 'p6');
		const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rpcn-runner-'));
		try {
			const host = fakeHost('h1', []);
			const runner = runnerOf(store, root, root, () => host, { count: 0 });
			const going = runner.run('/design one');
			await until(() => host.listener !== undefined);
			const ran = store.current!;
			host.listener!({ type: 'progress', text: 'one' });
			// As the view's `ctx.nextStepId` (Approvals' question rows) takes one.
			const between = nextStepId(store);
			host.listener!({ type: 'progress', text: 'two' });
			const ids = ran.steps.map((x) => x.id);
			assert.deepStrictEqual(ids, ['p7', 'p9']);
			assert.strictEqual(between, 'p8');
			host.finish(false);
			assert.strictEqual(await going, 'done');
		} finally {
			fs.rmSync(root, { recursive: true, force: true });
		}
	});

	test('APPROVAL_STATUS: a status `setStatus` writes during a run is the one the runner ends on (ended without a result)', async () => {
		const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rpcn-runner-'));
		try {
			const host = fakeHost('h1', []);
			const store = newTurnStore();
			// As the view's `ctx` builds them.
			const setStatus = (status: AssistantStatus) => {
				store.status = status;
			};
			const status = () => store.status;
			const runner = runnerOf(store, root, root, () => host, { count: 0 });
			const going = runner.run('/design one');
			await until(() => host.listener !== undefined);
			assert.strictEqual(status(), 'running', 'the runner\'s write, seen by a store reader');
			const ran = store.current!;
			// As Approvals sets it when a card opens.
			setStatus('approval');
			// The host settles with no result while the card is open.
			host.settle();
			assert.strictEqual(await going, 'error');
			assert.strictEqual(status(), 'error');
			assert.strictEqual(store.error, 'The assistant ended without a result.');
			assert.strictEqual(ran.outcome, 'error');
			assert.strictEqual(store.current, undefined);
		} finally {
			fs.rmSync(root, { recursive: true, force: true });
		}
	});

	test('STALE_LISTENER: an event from a cancelled run\'s host changes nothing and posts nothing', async () => {
		const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rpcn-turn-store-'));
		try {
			const log: string[] = [];
			const hosts: FakeHost[] = [];
			const factory: AssistantHostFactory = () => {
				const h = fakeHost(`h${hosts.length + 1}`, log);
				hosts.push(h);
				return h;
			};
			const store = newTurnStore();
			const posts = { count: 0 };
			const runner = runnerOf(store, root, root, factory, posts);
			const first = runner.run('/design one');
			await until(() => hosts[0]?.listener !== undefined);
			runner.stop();
			assert.strictEqual(await first, 'stopped');
			const second = runner.run('/design two');
			await until(() => hosts[1]?.listener !== undefined);
			assert.strictEqual(runner.currentHost, hosts[1]);
			const turns = store.turns;
			const steps = store.turns.map((t) => t.steps.length);
			const replies = store.turns.map((t) => t.reply);
			const before = { status: store.status, error: store.error, current: store.current, posts: posts.count };
			hosts[0].listener!({ type: 'progress', text: 'late' });
			hosts[0].listener!({ type: 'reply', text: 'late reply' });
			hosts[0].listener!({ type: 'error', message: 'late error' });
			assert.strictEqual(store.turns, turns);
			assert.deepStrictEqual(store.turns.map((t) => t.steps.length), steps);
			assert.deepStrictEqual(store.turns.map((t) => t.reply), replies);
			assert.deepStrictEqual({ status: store.status, error: store.error, current: store.current, posts: posts.count }, before);
			assert.strictEqual(store.status, 'running');
			hosts[1].finish(false);
			assert.strictEqual(await second, 'done');
			assert.deepStrictEqual(log, ['cancel h1']);
		} finally {
			fs.rmSync(root, { recursive: true, force: true });
		}
	});

	test('DISPOSE: during a run, the host is cancelled, then the session is forgotten (its files go, its record stays)', async () => {
		const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rpcn-turn-store-'));
		try {
			const id = 'session-dispose-0001';
			const log: string[] = [];
			const store = newTurnStore();
			const posts = { count: 0 };
			let runner: Runner | undefined;
			// The host's cancel records whether the session was still there (cancel comes first); the run ends later.
			const host = fakeHost('h1', log, () => log.push(`session at cancel: ${runner?.conversationSession ?? 'none'}`));
			runner = runnerOf(store, root, root, () => host, posts);
			const going = runner.run('/design one');
			await until(() => host.listener !== undefined);
			host.listener!({ type: 'session', id });
			assert.strictEqual(runner.conversationSession, id);
			const record = path.join(sessionRecords(root), `${id}.pid`);
			assert.ok(fs.existsSync(record), 'the session is recorded');
			const transcript = path.join(agentFolders(root).CLAUDE_CONFIG_DIR, 'projects', '-rpcn-story-83', `${id}.jsonl`);
			fs.mkdirSync(path.dirname(transcript), { recursive: true });
			fs.writeFileSync(transcript, '{}');
			// The view's dispose order: the host's cancel, then the session forgotten (its records kept).
			runner.cancel();
			runner.forgetSession(true);
			assert.deepStrictEqual(log, ['cancel h1', `session at cancel: ${id}`]);
			assert.strictEqual(runner.conversationSession, undefined);
			assert.ok(!fs.existsSync(transcript), 'the session\'s files are deleted');
			assert.ok(fs.existsSync(record), 'its record stays (the next window start deletes what is written later)');
			host.finish(true);
			assert.strictEqual(await going, 'stopped');
			assert.strictEqual(runner.conversationSession, undefined);
		} finally {
			fs.rmSync(root, { recursive: true, force: true });
		}
	});
});
