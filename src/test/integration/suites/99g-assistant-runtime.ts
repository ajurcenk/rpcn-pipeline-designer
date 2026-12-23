// The RPCN AI Assistant's integration tests (story 8.1), the runtime and the skills: split out of 99c-assistant.ts
// (story 82). The shared helpers, recorders and hooks are `useAssistantSuite()` (../assistantHarness.ts),
// registered in this file's own top-level suite, with recorders of its own.
import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as vscode from 'vscode';
import { bundledSkillsDir, type AssistantRunOutcome } from '../../../adapters/vscode/assistantView';
import { BAD_SKILLS_PATH_TEXTS, latestSkillsText, RUNTIME_MISSING_TEXT, unavailableText } from '../../../shared/assistantProtocol';
import { agentSdkHost } from '../../../adapters/assistant/agentSdkHost';
import { hostPlatform } from '../../../adapters/assistant/platform';
import {
	AGREE_AND_INSTALL, INSTALL_RUNTIME_COMMAND, READ_TERMS, REMOVE_RUNTIME_COMMAND, RUNTIME_BUSY_TEXT, RUNTIME_TERMS_URL, UPDATE_RUNTIME_COMMAND, type AssistantRuntimeUi, type RuntimeInstallOutcome,
} from '../../../adapters/vscode/assistantRuntime';
import { FakeAssistantHosts, happyScript } from '../../helpers/fakeAssistantHost';
import { REPO_ROOT } from '../../helpers/fakeBinary';
import { FakeProxy, FakeRegistry, fakeRuntime, SDK, selfSignedCert, tarball, tarballPath } from '../../helpers/fakeRegistry';
import { registryAgent } from '../../../adapters/assistant/runtime';
import { FakeGitHub, randomSha, skillsTarball, type SkillsTarballOptions } from '../../helpers/fakeGitHub';
import {
	BAD_REPOSITORY_TEXT, RUNS_CODE_TEXT, SKILLS_BUSY_TEXT, SKILLS_TRYING_TEXT, TRY_LATEST_SKILLS_COMMAND, USE_BUNDLED_SKILLS_COMMAND, USE_THESE_SKILLS, type AssistantSkillsUi, type TrySkillsOutcome,
	type UseBundledOutcome,
} from '../../../adapters/vscode/assistantSkills';
import { LATEST_RECORD_FILE, notCopyText, SAME_SKILLS_TEXT } from '../../../adapters/assistant/skillsDownload';
import { EXTENSION_ID, waitFor } from '../helpers';
import { useAssistantSuite, KEY, REQUEST } from '../assistantHarness';

suite('RPCN AI assistant (integration, story 8.1) · the runtime and the skills', function () {
	this.timeout(120_000);
	const h = useAssistantSuite();
	const {
		api, assistant, view, state, shown, startRun, answerPicks, setSkillsPath, setSkillsSource, localSkills,
	} = h;

	// Story 8.2: the assistant runtime, installed by the user from VS Code, against a fake registry (never the
	// real one). Each test starts with no runtime in a temporary folder, the development override off, no
	// proxy, and no agreement remembered. Every row of the plan's matrix has a test.
	suite('the assistant runtime (story 8.2)', () => {
		const runtime = () => assistant().runtime;
		const V1 = '9.0.1';
		const V2 = '9.0.2';
		const platform = hostPlatform();
		let registry: FakeRegistry;
		let rtRoot: string;
		let originalRuntimeUi: AssistantRuntimeUi;
		/** The terms modal's answers, in order (then Escape), and what it was shown. */
		let agreeWith: (string | undefined)[] = [];
		const asked: { readonly message: string; readonly detail: string }[] = [];
		const opened: string[] = [];
		const progressTitles: string[] = [];
		let cancelInstall: (() => void) | undefined;
		/** Everything under the runtime folder, relative. */
		const tree = () => (fs.existsSync(rtRoot) ? fs.readdirSync(rtRoot, { recursive: true }).map(String).sort() : []);
		const install = () => vscode.commands.executeCommand<RuntimeInstallOutcome>(INSTALL_RUNTIME_COMMAND);
		const binaryOf = (version: string) => path.join(rtRoot, version, 'node_modules', '@anthropic-ai', `claude-agent-sdk-${platform}`, platform.startsWith('win32') ? 'claude.exe' : 'claude');

		suiteSetup(async () => {
			registry = new FakeRegistry();
			await registry.start();
			originalRuntimeUi = runtime().ui;
			runtime().ui = {
				agree: async (message, detail) => {
					asked.push({ message, detail });
					return agreeWith.shift();
				},
				openTerms: async (url) => opened.push(url),
				progress: async (title, task, cancel) => {
					progressTitles.push(title);
					cancelInstall = cancel;
					return task(() => undefined);
				},
				showInfo: async (m) => shown.push(m),
				showError: async (m) => shown.push(m),
			};
			await assistant().setAccessForTest({ key: KEY });
		});
		suiteTeardown(async () => {
			runtime().ui = originalRuntimeUi;
			await runtime().setForTest({ root: null, manifest: null, devOverride: null, platform: null, proxy: null, agreed: null });
			await registry?.stop();
		});
		setup(async () => {
			registry.reset();
			registry.files.clear();
			registry.serve(V1, platform);
			rtRoot = path.join(h.root, 'agent-runtime');
			fs.rmSync(rtRoot, { recursive: true, force: true });
			agreeWith = [AGREE_AND_INSTALL];
			asked.length = 0;
			opened.length = 0;
			progressTitles.length = 0;
			cancelInstall = undefined;
			assistant().setHostFactory(new FakeAssistantHosts(happyScript()).factory);
			await runtime().setForTest({ root: rtRoot, manifest: registry.manifest(V1, [platform, 'darwin-arm64']), devOverride: false, platform: null, proxy: {}, agreed: null });
			await assistant().setAccessForTest({ key: KEY });
		});
		teardown(async () => {
			registry.release();
			assert.ok(await waitFor(() => !runtime().busy, 10_000), 'no install left going');
		});

		test('FIRST_USE: no runtime: runtimeMissing with Install assistant runtime…; nothing starts; the runtime folder is in global storage', async () => {
			const hosts = new FakeAssistantHosts(happyScript());
			assistant().setHostFactory(hosts.factory);
			const s = state();
			assert.strictEqual(s.access, 'runtimeMissing', JSON.stringify(s));
			assert.deepStrictEqual(s.runtime, { pinned: V1, installed: null, error: null });
			assert.ok(RUNTIME_MISSING_TEXT.includes('Install assistant runtime…'));
			assert.strictEqual(await view().run(REQUEST), 'runtimeMissing');
			assert.strictEqual(hosts.made.length, 0, 'nothing starts');
			assert.strictEqual(registry.requests.length, 0, 'nothing downloaded');
			await runtime().setForTest({ root: null });
			try {
				assert.strictEqual(runtime().root(), path.join(REPO_ROOT, '.vscode-test', 'user-data', 'User', 'globalStorage', EXTENSION_ID, 'agent-runtime'));
			} finally {
				await runtime().setForTest({ root: rtRoot });
			}
		});

		test('AGREE_AND_INSTALL: the terms named and linked; progress; the two tarballs; claude executable; ready; a run uses only that runtime', async () => {
			agreeWith = [READ_TERMS, AGREE_AND_INSTALL];
			// The view's button posts installRuntimeRequested, which runs the command.
			await view().receive({ type: 'installRuntimeRequested' });
			assert.deepStrictEqual(opened, [RUNTIME_TERMS_URL], 'the terms link opened, then the modal again');
			assert.strictEqual(asked.length, 2);
			const detail = asked[0].detail;
			for (const text of [`${SDK} ${V1}`, `${SDK}-${platform} ${V1}`, registry.url, RUNTIME_TERMS_URL, AGREE_AND_INSTALL]) {
				assert.ok(detail.includes(text), `${text} in ${detail}`);
			}
			assert.deepStrictEqual(progressTitles, ['Installing the assistant runtime']);
			assert.deepStrictEqual(registry.requests.map((r) => r.url).sort(), [tarballPath(SDK, V1), tarballPath(`${SDK}-${platform}`, V1)].sort(), 'exactly the two tarballs');
			assert.ok(fs.statSync(binaryOf(V1)).mode & 0o111, 'claude keeps its executable bit');
			assert.deepStrictEqual(fs.readdirSync(rtRoot), [V1], 'no temporary folder left');
			assert.strictEqual(state().access, 'ready', JSON.stringify(state()));
			const hosts = new FakeAssistantHosts(happyScript());
			assistant().setHostFactory(hosts.factory);
			const { done } = await startRun();
			assert.ok(await waitFor(() => state().status === 'question', 10_000));
			await answerPicks();
			assert.strictEqual(await done, 'done');
			assert.deepStrictEqual(hosts.last?.config.runtime, {
				version: V1,
				sdk: path.join(rtRoot, V1, 'node_modules', '@anthropic-ai', 'claude-agent-sdk', 'sdk.mjs'),
				binary: binaryOf(V1),
			});
			// Already installed: nothing asked, nothing downloaded.
			const requests = registry.requests.length;
			assert.strictEqual(await install(), 'current');
			assert.strictEqual(registry.requests.length, requests);
			assert.strictEqual(asked.length, 2);
		});

		test('DECLINE: Escape: nothing downloaded; still runtimeMissing. The agreement is remembered for that version only', async () => {
			agreeWith = [undefined];
			assert.strictEqual(await install(), 'declined');
			assert.strictEqual(registry.requests.length, 0, 'nothing downloaded');
			assert.deepStrictEqual(tree(), []);
			assert.strictEqual(state().access, 'runtimeMissing');
			agreeWith = [AGREE_AND_INSTALL];
			assert.strictEqual(await install(), 'installed');
			assert.strictEqual(asked.length, 2);
			assert.strictEqual(await vscode.commands.executeCommand(REMOVE_RUNTIME_COMMAND), 'removed');
			agreeWith = [];
			assert.strictEqual(await install(), 'installed', 'agreed to this version already: not asked again');
			assert.strictEqual(asked.length, 2);
		});

		test('BAD_HASH: nothing unpacked; runtimeFailed with the reason (masked) and Retry; Retry installs', async () => {
			registry.corrupt.add(tarballPath(`${SDK}-${platform}`, V1));
			assert.strictEqual(await install(), 'failed');
			assert.deepStrictEqual(tree(), [], 'nothing unpacked, no partial folder');
			const s = state();
			assert.strictEqual(s.access, 'runtimeFailed');
			assert.ok(s.runtime.error?.includes('didn\'t match the expected integrity'), JSON.stringify(s.runtime));
			assert.ok(api().outputLines().some((l) => l.startsWith('Assistant: the runtime install failed:') && l.includes('didn\'t match the expected integrity')));
			assert.ok(!JSON.stringify(view().posted).includes(os.homedir() + path.sep), 'masked');
			registry.corrupt.clear();
			await view().receive({ type: 'installRuntimeRequested' });
			assert.strictEqual(state().access, 'ready', JSON.stringify(state()));
			assert.strictEqual(asked.length, 1, 'Retry does not ask again for the same version');
		});

		test('OFFLINE / PROXY: the download fails, or the proxy refuses: runtimeFailed with the reason; no partial folder', async () => {
			await runtime().setForTest({ manifest: registry.manifest(V1, [platform], 'http://127.0.0.1:1') });
			assert.strictEqual(await install(), 'failed');
			assert.strictEqual(state().access, 'runtimeFailed');
			assert.ok(state().runtime.error?.includes('ECONNREFUSED'), JSON.stringify(state().runtime));
			assert.deepStrictEqual(tree(), []);
			const proxy = new FakeProxy();
			await proxy.start();
			try {
				await runtime().setForTest({ manifest: registry.manifest(V1, [platform], 'https://registry.example.invalid'), proxy: { proxy: proxy.url } });
				assert.strictEqual(await install(), 'failed');
				assert.ok(state().runtime.error?.includes('the proxy refused the connection (407)'), JSON.stringify(state().runtime));
				assert.deepStrictEqual(proxy.connects, ['registry.example.invalid:443'], 'through the proxy');
				assert.deepStrictEqual(tree(), []);
			} finally {
				await proxy.stop();
			}
		});

		test('CANCEL: Cancel during the download: no partial folder; runtimeMissing; nothing starts meanwhile', async () => {
			registry.hold = true;
			const going = install();
			assert.ok(await waitFor(() => registry.requests.length > 0 && cancelInstall !== undefined, 10_000));
			assert.strictEqual(state().access, 'runtimeInstalling');
			assert.strictEqual(await view().run(REQUEST), 'runtimeInstalling', 'nothing starts while it installs');
			assert.strictEqual(await install(), 'busy');
			cancelInstall!();
			assert.strictEqual(await going, 'cancelled');
			assert.deepStrictEqual(tree(), [], 'no partial folder');
			assert.strictEqual(state().access, 'runtimeMissing');
			assert.strictEqual(state().runtime.error, null);
		});

		test('UNSAFE_ARCHIVE: a tar entry with .. (its hash matching): refused; runtimeFailed; nothing outside', async () => {
			registry.serve(V1, platform, { ...fakeRuntime(V1, platform), binary: tarball([{ name: 'package/../../escaped', content: 'x' }]) });
			await runtime().setForTest({ manifest: registry.manifest(V1, [platform]) });
			assert.strictEqual(await install(), 'failed');
			assert.ok(state().runtime.error?.includes('the archive is unsafe'), JSON.stringify(state().runtime));
			assert.strictEqual(state().access, 'runtimeFailed');
			assert.deepStrictEqual(tree(), []);
			assert.ok(!fs.existsSync(path.join(h.root, 'escaped')) && !fs.existsSync(path.join(path.dirname(h.root), 'escaped')));
		});

		test('NEW_PIN: an older version installed: runtimeOutdated with Update; Update asks for the new version, installs it, then removes the old', async () => {
			assert.strictEqual(await install(), 'installed');
			registry.serve(V2, platform);
			await runtime().setForTest({ manifest: registry.manifest(V2, [platform]) });
			const s = state();
			assert.strictEqual(s.access, 'runtimeOutdated');
			assert.deepStrictEqual(s.runtime, { pinned: V2, installed: V1, error: null });
			assert.strictEqual(await view().run(REQUEST), 'runtimeOutdated', 'nothing starts on the old version');
			agreeWith = [AGREE_AND_INSTALL];
			await view().receive({ type: 'updateRuntimeRequested' });
			assert.strictEqual(asked.length, 2, 'the new version asks again');
			assert.ok(asked[1].message.includes(V2));
			assert.deepStrictEqual(fs.readdirSync(rtRoot), [V2], 'the old one removed');
			assert.strictEqual(state().access, 'ready');
			assert.strictEqual(await vscode.commands.executeCommand(UPDATE_RUNTIME_COMMAND), 'current');
		});

		test('REMOVE: the folder is deleted; runtimeMissing', async () => {
			assert.strictEqual(await install(), 'installed');
			assert.strictEqual(state().access, 'ready');
			assert.strictEqual(await vscode.commands.executeCommand(REMOVE_RUNTIME_COMMAND), 'removed');
			assert.ok(!fs.existsSync(rtRoot));
			assert.strictEqual(state().access, 'runtimeMissing');
			assert.strictEqual(await vscode.commands.executeCommand(REMOVE_RUNTIME_COMMAND), 'none');
		});

		test('FOREIGN_COPY: an SDK in an ancestor node_modules and on NODE_PATH, no runtime: still runtimeMissing, never loaded', async () => {
			const foreign = path.join(h.root, 'node_modules');
			fs.mkdirSync(path.join(foreign, '@anthropic-ai'), { recursive: true });
			fs.cpSync(path.join(REPO_ROOT, 'node_modules', '@anthropic-ai', 'claude-agent-sdk'), path.join(foreign, '@anthropic-ai', 'claude-agent-sdk'), { recursive: true });
			const before = process.env.NODE_PATH;
			process.env.NODE_PATH = foreign;
			const hosts = new FakeAssistantHosts(happyScript());
			assistant().setHostFactory(hosts.factory);
			try {
				await runtime().setForTest({ manifest: registry.manifest(V1, [platform]) });
				assert.strictEqual(state().access, 'runtimeMissing');
				assert.strictEqual(await view().run(REQUEST), 'runtimeMissing');
				assert.strictEqual(hosts.made.length, 0);
			} finally {
				if (before === undefined) {
					delete process.env.NODE_PATH;
				} else {
					process.env.NODE_PATH = before;
				}
				fs.rmSync(foreign, { recursive: true, force: true });
			}
		});

		test('NO_BINARY_FOR_PLATFORM: no package for the platform: unavailable "isn\'t available for <platform> yet"; no install, nothing starts', async () => {
			await runtime().setForTest({ platform: 'aix-ppc64' });
			const s = state();
			assert.strictEqual(s.access, 'unavailable');
			assert.strictEqual(s.platform, 'aix-ppc64');
			assert.strictEqual(unavailableText('aix-ppc64'), 'The RPCN AI Assistant isn\'t available for aix-ppc64 yet: Anthropic publishes no Claude Code binary package for it.');
			assert.strictEqual(await install(), 'unavailable');
			assert.strictEqual(asked.length, 0);
			assert.strictEqual(await view().run(REQUEST), 'unavailable');
		});

		test('REAL_HOST: the real SDK host imports the installed sdk.mjs (the fake SDK\'s own error); the SDK\'s binary-not-found: runtimeMissing, no error line', async () => {
			assert.strictEqual(await install(), 'installed');
			assistant().setHostFactory(undefined);
			assert.strictEqual(await view().run(REQUEST), 'error');
			assert.ok(state().error?.includes('fake SDK'), `the installed sdk.mjs ran: ${state().error}`);
			// Another version whose SDK throws the SDK's own "binary not found".
			const missing = 'export const query = () => { throw new Error("Native CLI binary for linux-x64 not found. Reinstall @anthropic-ai/claude-agent-sdk."); };\nexport const createSdkMcpServer = () => ({});\nexport const tool = () => ({});\n';
			registry.serve(V2, platform, { ...fakeRuntime(V2, platform), sdk: tarball([
				{ name: 'package/package.json', content: JSON.stringify({ name: SDK, version: V2, type: 'module' }) },
				{ name: 'package/sdk.mjs', content: missing },
			]) });
			await runtime().setForTest({ manifest: registry.manifest(V2, [platform]) });
			agreeWith = [AGREE_AND_INSTALL];
			assert.strictEqual(await install(), 'installed');
			assert.strictEqual(state().access, 'ready');
			const turnsBefore = state().turns.map((t) => t.id);
			assert.strictEqual(await view().run(REQUEST), 'runtimeMissing');
			assert.strictEqual(state().error, null, 'no error line');
			assert.deepStrictEqual(state().turns.map((t) => t.id), turnsBefore, 'the run left no turn');
			assert.strictEqual(state().access, 'runtimeMissing');
		});

		test('BUSY: Install, Update and Remove while a run goes: busy, the runtime kept, the reason shown', async () => {
			assert.strictEqual(await install(), 'installed');
			assistant().setHostFactory(new FakeAssistantHosts(happyScript()).factory);
			const { done } = await startRun();
			assert.ok(await waitFor(() => state().status === 'question', 10_000));
			shown.length = 0;
			assert.strictEqual(await vscode.commands.executeCommand(REMOVE_RUNTIME_COMMAND), 'busy');
			assert.strictEqual(await vscode.commands.executeCommand(UPDATE_RUNTIME_COMMAND), 'busy');
			assert.strictEqual(await install(), 'busy');
			assert.ok(fs.existsSync(binaryOf(V1)), 'the runtime is still there');
			assert.deepStrictEqual(shown, [RUNTIME_BUSY_TEXT, RUNTIME_BUSY_TEXT, RUNTIME_BUSY_TEXT]);
			await answerPicks();
			assert.strictEqual(await done, 'done');
		});

		test('BINARY_VANISHES: the runtime passes the view\'s check, then the host cannot load it: runtimeMissing; request cleared; no "run started" line, no error line', async () => {
			assert.strictEqual(await install(), 'installed');
			assert.strictEqual(state().access, 'ready');
			const lines = api().outputLines().length;
			// The real SDK host, with the binary removed between the view's check and the host's start.
			assistant().setHostFactory((config) => {
				fs.rmSync(config.runtime.binary);
				return agentSdkHost(config);
			});
			assert.strictEqual(await view().run(REQUEST), 'runtimeMissing');
			let s = state();
			assert.strictEqual(s.access, 'runtimeMissing');
			assert.strictEqual(s.status, 'idle');
			assert.deepStrictEqual(s.turns, [], 'the request cleared: no turn');
			assert.strictEqual(s.error, null, 'no error line');
			const added = api().outputLines().slice(lines);
			assert.ok(!added.some((l) => l.includes('a design run started')), added.join('\n'));
			assert.ok(!added.some((l) => l.includes('the run failed')), added.join('\n'));
			// Installed again from the view: ready at once, without the view being shown again.
			assistant().setHostFactory(new FakeAssistantHosts(happyScript()).factory);
			await view().receive({ type: 'installRuntimeRequested' });
			assert.strictEqual(state().access, 'ready', JSON.stringify(state()));
			// A host that reports the runtime gone while its files are there: the same, until the next lookup.
			assistant().setHostFactory(new FakeAssistantHosts([{ emit: { type: 'error', message: 'gone', runtimeMissing: true } }]).factory);
			assert.strictEqual(await view().run(REQUEST), 'runtimeMissing');
			s = state();
			assert.strictEqual(s.access, 'runtimeMissing');
			assert.strictEqual(s.error, null);
			assert.deepStrictEqual(s.turns, []);
			assistant().setHostFactory(new FakeAssistantHosts(happyScript()).factory);
			const { done } = await startRun();
			assert.ok(await waitFor(() => state().status === 'question', 10_000), 'the next run looks the runtime up again');
			await answerPicks();
			assert.strictEqual(await done, 'done');
		});
	});

	// Story 10: Try the latest skills… and Use the bundled skills, against the local fake GitHub (every row of
	// the plan's matrix but ACTIVE_RULE, which is in the fake model's suite).
	suite('the latest skills (story 10)', () => {
		const skills = () => assistant().skills;
		let github: FakeGitHub;
		let dlRoot: string;
		let originalSkillsUi: AssistantSkillsUi;
		/** The confirm's answer (`undefined`: Cancel), and what it was shown. */
		let confirmWith: string | undefined = USE_THESE_SKILLS;
		const confirms: { readonly message: string; readonly detail: string }[] = [];
		const progressTitles: string[] = [];
		const bundled = () => bundledSkillsDir(vscode.extensions.getExtension(EXTENSION_ID)!.extensionUri);
		const tryLatest = () => vscode.commands.executeCommand<TrySkillsOutcome>(TRY_LATEST_SKILLS_COMMAND);
		const useBundled = () => vscode.commands.executeCommand<UseBundledOutcome>(USE_BUNDLED_SKILLS_COMMAND);
		const source = () => vscode.workspace.getConfiguration('redpandaConnect.assistant').inspect('skillsSource')?.globalValue;
		/** What `dlRoot` holds (sha folders, use records and leftovers; not the record of the latest copy). */
		const held = () => (fs.existsSync(dlRoot) ? fs.readdirSync(dlRoot).filter((n) => n !== LATEST_RECORD_FILE).sort() : []);
		/** A newer valid copy at a new sha on the fake GitHub, with `titles` since the bundled copy. */
		const serveNewer = (options: SkillsTarballOptions = {}, titles: readonly string[] = ['feat: one', 'fix: two', 'docs: three']): string => {
			const sha = randomSha();
			github.head = { sha, date: '2026-12-02T10:20:30Z' };
			github.tarballs.set(sha, skillsTarball(bundled(), sha, options));
			github.compare.set(`${skills().bundledSha()}...${sha}`, { titles });
			return sha;
		};
		/** Switches to a newer copy (TRY_OK's path); resolves with its sha. */
		const switched = async (): Promise<string> => {
			const sha = serveNewer();
			assert.strictEqual(await tryLatest(), 'switched', shown.join('\n'));
			return sha;
		};

		suiteSetup(async () => {
			github = new FakeGitHub();
			await github.start();
			originalSkillsUi = skills().ui;
			skills().ui = {
				confirm: async (message, detail) => {
					confirms.push({ message, detail });
					return confirmWith;
				},
				progress: async (title, task) => {
					progressTitles.push(title);
					return task(() => undefined);
				},
				showInfo: async (m) => shown.push(m),
				showError: async (m) => shown.push(m),
			};
		});
		suiteTeardown(async () => {
			skills().ui = originalSkillsUi;
			await skills().setForTest({ endpoints: null, root: null, proxy: null, idleTimeoutMs: null, record: null });
			await setSkillsSource(undefined);
			await github?.stop();
		});
		setup(async () => {
			github.reset();
			dlRoot = path.join(h.root, 'rpcn-skills-downloads');
			fs.rmSync(dlRoot, { recursive: true, force: true });
			confirmWith = USE_THESE_SKILLS;
			confirms.length = 0;
			progressTitles.length = 0;
			await setSkillsSource(undefined);
			await skills().setForTest({ endpoints: github.endpoints, root: dlRoot, proxy: {}, idleTimeoutMs: null, agentFor: null, record: null });
			await assistant().setAccessForTest({ key: KEY, binary: h.binary });
		});
		teardown(async () => {
			await setSkillsSource(undefined);
			await setSkillsPath(undefined);
		});

		test('TRY_OK, CHANGES: the newer copy confirmed: in storage, skillsSource latest, the line names the sha; the next run uses it', async () => {
			assert.strictEqual(state().skills, 'bundled');
			const sha = serveNewer({ version: '0.2.0' });
			assert.strictEqual(await tryLatest(), 'switched', shown.join('\n'));
			assert.strictEqual(confirms.length, 1);
			const { message, detail } = confirms[0];
			assert.ok(message.includes(sha.slice(0, 7)) && message.includes('2 Dec 2026'), message);
			for (const text of ['Version 0.2.0 (plugin.json)', sha.slice(0, 7), 'not a reviewed release', 'Changes since the bundled copy:', '  • docs: three', '  • fix: two', '  • feat: one', RUNS_CODE_TEXT]) {
				assert.ok(detail.includes(text), `${text} in ${detail}`);
			}
			assert.ok(detail.indexOf('docs: three') < detail.indexOf('feat: one'), 'the newest change first');
			assert.ok(!detail.includes('The body.'), 'titles only');
			assert.deepStrictEqual(held(), [sha], 'the copy, and no staging left');
			const copy = path.join(dlRoot, sha);
			assert.ok(fs.existsSync(path.join(copy, 'skills', 'rpcn-design', 'scripts', 'rpcn_check.py')));
			assert.deepStrictEqual(fs.readdirSync(copy).sort(), ['.claude-plugin', 'skills'], 'only skills/ and .claude-plugin/ kept');
			assert.strictEqual(source(), 'latest');
			assert.deepStrictEqual(skills().record(), { sha, date: '2026-12-02T10:20:30Z', version: '0.2.0' });
			assert.ok(await waitFor(() => state().skills === 'latest', 5_000), JSON.stringify(state()));
			assert.deepStrictEqual(state().skillsLatest, { sha: sha.slice(0, 7), date: '2026-12-02T10:20:30Z' });
			assert.strictEqual(latestSkillsText(state().skillsLatest!.sha, state().skillsLatest!.date), `Skills: latest (${sha.slice(0, 7)}, 2 Dec)`);
			// GitHub was asked as the plan says: the API's media type and the extension's name; no credentials.
			assert.deepStrictEqual(github.requestsOf('head').length, 1);
			assert.deepStrictEqual(github.requestsOf('tarball'), [`/ajurcenk/rpcn-skills/tar.gz/${sha}`]);
			for (const r of github.requests) {
				assert.strictEqual(r.headers['user-agent'], 'rpcn-pipeline-designer');
				assert.strictEqual(r.headers.accept, 'application/vnd.github+json');
				assert.strictEqual(r.headers.authorization, undefined);
			}
			const hosts = new FakeAssistantHosts(happyScript());
			assistant().setHostFactory(hosts.factory);
			const { done } = await startRun();
			assert.ok(await waitFor(() => state().status === 'question', 10_000), JSON.stringify(state()));
			await answerPicks();
			assert.strictEqual(await done, 'done');
			assert.strictEqual(hosts.last?.config.skillsDir, copy, 'the run\'s skills copy');
			assert.ok(api().outputLines().some((l) => l.includes('a design run started') && l.includes(`the latest skills ${sha.slice(0, 7)}`)), 'the start log names the copy');
			// A newer one again: the changes are since the copy in use; the older copy stays (this window's runs used it).
			const next = randomSha();
			github.head = { sha: next, date: '2026-12-03T00:00:00Z' };
			github.tarballs.set(next, skillsTarball(bundled(), next));
			github.compare.set(`${sha}...${next}`, { titles: Array.from({ length: 25 }, (_, i) => `change ${i + 1}`), total: 30 });
			assert.strictEqual(await tryLatest(), 'switched');
			const second = confirms[1].detail;
			assert.ok(second.includes('Changes since the copy in use:') && second.includes('  • change 25') && !second.includes('  • change 5\n') && second.includes('  …and 10 more'), second);
			assert.deepStrictEqual(held(), [`${sha}.${process.pid}`, next, sha].sort(), 'the older copy kept, with this window\'s record of it');
		});

		test('TRY_CANCEL: Cancel at the confirm: nothing changed; the staging removed', async () => {
			serveNewer();
			confirmWith = undefined;
			assert.strictEqual(await tryLatest(), 'cancelled');
			assert.strictEqual(confirms.length, 1, 'asked');
			assert.deepStrictEqual(held(), [], 'no copy, no staging');
			assert.strictEqual(source(), undefined);
			assert.strictEqual(skills().record(), undefined);
			assert.strictEqual(state().skills, 'bundled');
		});

		test('SAME: the latest sha is the one in use: "You already use the latest skills"; no download (the bundled copy\'s sha too)', async () => {
			const sha = await switched();
			github.requests.length = 0;
			confirms.length = 0;
			shown.length = 0;
			assert.strictEqual(await tryLatest(), 'same');
			assert.deepStrictEqual(shown, [SAME_SKILLS_TEXT]);
			assert.strictEqual(SAME_SKILLS_TEXT, 'You already use the latest skills.');
			assert.deepStrictEqual(github.requestsOf('tarball'), [], 'no download');
			assert.strictEqual(confirms.length, 0, 'nothing asked');
			assert.deepStrictEqual(held(), [sha]);
			await useBundled();
			github.head = { sha: skills().bundledSha()!, date: '2026-12-01T00:00:00Z' };
			assert.strictEqual(await tryLatest(), 'same', 'the bundled copy is the newest commit');
			assert.deepStrictEqual(github.requestsOf('tarball'), []);
		});

		test('NET_FAIL: a 500, a 403 rate limit, an unreachable GitHub and a timeout: a message; the current copy kept', async () => {
			const sha = await switched();
			const kept = () => {
				assert.strictEqual(source(), 'latest');
				assert.strictEqual(skills().record()?.sha, sha);
				assert.deepStrictEqual(held(), [sha], 'the copy in use kept, no staging left');
				assert.strictEqual(state().skills, 'latest');
			};
			serveNewer();
			const failed = async (expected: RegExp) => {
				shown.length = 0;
				assert.strictEqual(await tryLatest(), 'failed');
				assert.strictEqual(shown.length, 1, shown.join('\n'));
				assert.match(shown[0], expected);
				assert.ok(shown[0].endsWith('The skills in use are kept.'), shown[0]);
				assert.ok(api().outputLines().some((l) => l.startsWith('Assistant: the latest skills were not used:')));
				kept();
			};
			github.failStatus.set('head', 500);
			await failed(/^GitHub answered 500\./);
			github.failStatus.clear();
			github.failStatus.set('tarball', 500);
			await failed(/^GitHub answered 500 for the skills' archive\./);
			github.failStatus.clear();
			github.rateLimited = true;
			await failed(/^GitHub's rate limit was reached; try again after \d\d:\d\d UTC\./);
			github.rateLimited = false;
			await skills().setForTest({ endpoints: { api: 'http://127.0.0.1:1', codeload: 'http://127.0.0.1:1' } });
			await failed(/^Couldn't reach GitHub: .*ECONNREFUSED/);
			await skills().setForTest({ endpoints: github.endpoints, idleTimeoutMs: 300 });
			github.hang = true;
			await failed(/^Couldn't reach GitHub: GitHub did not answer in time\./);
		});

		test('BAD_TAR: a link entry, or a .. path: refused; the current copy kept', async () => {
			for (const extra of [
				{ name: 'skills/rpcn-design/evil', type: '2', linkname: '/etc/passwd' },
				{ name: 'README-link', type: '2', linkname: 'README.md' },
				{ name: 'skills/../../escape.txt', content: 'x' },
			]) {
				serveNewer({ extra: [extra] });
				shown.length = 0;
				assert.strictEqual(await tryLatest(), 'failed', extra.name);
				assert.match(shown[0], /^The download was refused: the archive is unsafe: /, shown[0]);
				assert.deepStrictEqual(held(), [], 'nothing kept');
				assert.strictEqual(source(), undefined);
				assert.ok(!fs.existsSync(path.join(h.root, 'escape.txt')) && !fs.existsSync(path.join(dlRoot, 'escape.txt')));
			}
			assert.strictEqual(confirms.length, 0, 'nothing asked');
		});

		test('MISSING: the tarball lacks rpcn-test/SKILL.md (or a skill\'s rpcn_check.py): "The download is not a skills copy"; kept', async () => {
			const sha = await switched();
			for (const missing of ['skills/rpcn-test/SKILL.md', 'skills/rpcn-author/scripts/rpcn_check.py']) {
				serveNewer({ omit: [missing] });
				shown.length = 0;
				assert.strictEqual(await tryLatest(), 'failed');
				assert.strictEqual(shown[0], `${notCopyText(missing)} The skills in use are kept.`);
				assert.ok(shown[0].startsWith('The download is not a skills copy'), shown[0]);
				assert.deepStrictEqual(held(), [sha]);
				assert.strictEqual(skills().record()?.sha, sha);
			}
		});

		test('OLD_BINARY: MIN_VERSION_STR 4.130.0, binary 4.112.0: the needs-newer message; kept', async () => {
			serveNewer({ minVersion: '4.130.0' });
			assert.strictEqual(await tryLatest(), 'failed');
			assert.strictEqual(shown.at(-1), 'These skills need Redpanda Connect ≥ 4.130.0; yours is 4.112.0. The skills in use are kept.');
			assert.deepStrictEqual(held(), []);
			assert.strictEqual(source(), undefined);
			// 4.112.0 itself is enough.
			serveNewer({ minVersion: '4.112.0' });
			assert.strictEqual(await tryLatest(), 'switched');
			assert.ok(confirms.at(-1)!.detail.includes('It needs Redpanda Connect 4.112.0 or newer.'));
		});

		test('REVERT: Use the bundled skills: skillsSource bundled; the line gone; the downloaded copy stays on disk', async () => {
			const sha = await switched();
			assert.ok(await waitFor(() => state().skills === 'latest', 5_000));
			assert.strictEqual(await useBundled(), 'bundled');
			assert.strictEqual(source(), 'bundled');
			assert.ok(await waitFor(() => state().skills === 'bundled', 5_000), JSON.stringify(state()));
			assert.strictEqual(state().skillsLatest, null);
			assert.deepStrictEqual(held(), [sha], 'kept until the next Try');
			const hosts = new FakeAssistantHosts(happyScript());
			assistant().setHostFactory(hosts.factory);
			const { done } = await startRun();
			assert.ok(await waitFor(() => state().status === 'question', 10_000));
			await answerPicks();
			assert.strictEqual(await done, 'done');
			assert.strictEqual(hosts.last?.config.skillsDir, bundled());
		});

		test('NO_COPY: skillsSource latest, the copy deleted (or never downloaded): badSkillsPath with the no-download text and its button', async () => {
			const sha = await switched();
			fs.rmSync(path.join(dlRoot, sha), { recursive: true, force: true });
			assert.ok(await waitFor(() => state().access === 'badSkillsPath', 5_000), JSON.stringify(state()));
			assert.strictEqual(state().skillsProblem, 'noDownload');
			assert.strictEqual(state().skills, null);
			assert.strictEqual(BAD_SKILLS_PATH_TEXTS.noDownload, 'No downloaded skills: run Try the latest skills…');
			const hosts = new FakeAssistantHosts(happyScript());
			assistant().setHostFactory(hosts.factory);
			// `posted` is capped: the new messages are those after the last one before the run.
			const mark = view().posted.at(-1);
			assert.strictEqual(await view().run(REQUEST), 'badSkillsPath');
			assert.strictEqual(hosts.made.length, 0, 'nothing starts');
			// The webview is told: the copy is checked again before the run, and the state posted.
			const posted = view().posted.slice(mark ? view().posted.lastIndexOf(mark) + 1 : 0);
			assert.ok(posted.length > 0 && posted.every((m) => m.access === 'badSkillsPath' && m.skillsProblem === 'noDownload' && m.skills === null), JSON.stringify(posted.map((m) => [m.access, m.skillsProblem])));
			// Its button runs Try the latest skills… (the same sha is no longer the one in use: downloaded again).
			await view().receive({ type: 'tryLatestSkillsRequested' });
			assert.deepStrictEqual(held(), [sha]);
			assert.ok(await waitFor(() => state().access === 'ready', 5_000), JSON.stringify(state()));
			// Never downloaded: the same state.
			await skills().setForTest({ record: null });
			assert.ok(await waitFor(() => state().skillsProblem === 'noDownload', 5_000), JSON.stringify(state()));
		});

		test('LEGACY_PATH: only skillsPath set: treated as path; skillsSource path with an empty skillsPath: badSkillsPath', async () => {
			const local = localSkills();
			await setSkillsPath(local);
			assert.ok(await waitFor(() => state().skills === 'local', 5_000), JSON.stringify(state()));
			await setSkillsSource('bundled');
			assert.ok(await waitFor(() => state().skills === 'bundled', 5_000), 'skillsSource set wins');
			await setSkillsSource('path');
			assert.ok(await waitFor(() => state().skills === 'local', 5_000));
			await setSkillsPath(undefined);
			assert.ok(await waitFor(() => state().access === 'badSkillsPath', 5_000), JSON.stringify(state()));
			assert.strictEqual(state().skillsProblem, 'notFound');
		});

		test('BUSY: Try or Use during a run: refused, with the wait text; nothing asked or downloaded', async () => {
			serveNewer();
			assistant().setHostFactory(new FakeAssistantHosts(happyScript()).factory);
			const { done } = await startRun();
			assert.ok(await waitFor(() => state().status === 'question', 10_000));
			shown.length = 0;
			assert.strictEqual(await tryLatest(), 'busy');
			assert.strictEqual(await useBundled(), 'busy');
			assert.deepStrictEqual(shown, [SKILLS_BUSY_TEXT, SKILLS_BUSY_TEXT]);
			assert.strictEqual(SKILLS_BUSY_TEXT, 'Wait for the current request to finish.');
			assert.deepStrictEqual(github.requests, []);
			assert.strictEqual(source(), undefined);
			await answerPicks();
			assert.strictEqual(await done, 'done');
			// A run that starts while the confirm is up: Use these skills is refused then; nothing changes.
			const hosts = new FakeAssistantHosts(happyScript());
			assistant().setHostFactory(hosts.factory);
			let during: Promise<AssistantRunOutcome> | undefined;
			const saved = skills().ui;
			skills().ui = {
				...saved,
				confirm: async () => {
					during = (await startRun()).done;
					await waitFor(() => state().status === 'question', 10_000);
					return USE_THESE_SKILLS;
				},
			};
			try {
				assert.strictEqual(await tryLatest(), 'busy');
			} finally {
				skills().ui = saved;
			}
			assert.deepStrictEqual(held(), [], 'the staging removed');
			assert.strictEqual(source(), undefined);
			await answerPicks();
			assert.strictEqual(await during, 'done');
		});

		test('PROXY: an HTTPS proxy set: the API calls and the tarball go through it (8.2\'s agent); the switch succeeds. Refused there: a message, kept', async function () {
			const cert = selfSignedCert();
			if (!cert) {
				this.skip();
			}
			const secure = new FakeGitHub();
			await secure.start(cert);
			const proxy = new FakeProxy();
			proxy.accept = true;
			await proxy.start();
			try {
				const sha = randomSha();
				secure.head = { sha, date: '2026-12-02T10:20:30Z' };
				secure.tarballs.set(sha, skillsTarball(bundled(), sha));
				secure.compare.set(`${skills().bundledSha()}...${sha}`, { titles: ['feat: one'] });
				// 8.2's agent for a non-loopback URL with the proxy set (a loopback target is never proxied), trusting the fake's certificate.
				await skills().setForTest({ endpoints: secure.endpoints, agentFor: () => registryAgent(new URL('https://api.github.com'), { proxy: proxy.url, ca: [cert!.cert] }) });
				assert.strictEqual(await tryLatest(), 'switched', shown.join('\n'));
				const target = new URL(secure.url).host;
				assert.deepStrictEqual(proxy.connects, [target, target, target], 'commits/HEAD, the tarball and compare, each through the proxy');
				assert.deepStrictEqual(secure.requests.map((r) => r.url), [`/repos/ajurcenk/rpcn-skills/commits/HEAD`, `/ajurcenk/rpcn-skills/tar.gz/${sha}`, `/repos/ajurcenk/rpcn-skills/compare/${skills().bundledSha()}...${sha}`]);
				assert.strictEqual(source(), 'latest');
				assert.deepStrictEqual(held(), [sha]);
				// A proxy that refuses: a message; the copy in use kept.
				proxy.accept = false;
				proxy.connects.length = 0;
				secure.head = { sha: randomSha(), date: '2026-12-03T00:00:00Z' };
				assert.strictEqual(await tryLatest(), 'failed');
				assert.match(shown.at(-1)!, /^Couldn't reach GitHub: .*the proxy refused the connection \(407\)/);
				assert.deepStrictEqual(proxy.connects, [target], 'through the proxy');
				assert.deepStrictEqual(held(), [sha]);
				assert.strictEqual(skills().record()?.sha, sha);
			} finally {
				await skills().setForTest({ agentFor: null });
				await proxy.stop();
				await secure.stop();
			}
		});

		test('BAD_REPOSITORY: skillsRepository not owner/name: Try refused with the reason; nothing downloaded', async () => {
			const config = () => vscode.workspace.getConfiguration('redpandaConnect.assistant');
			serveNewer();
			await config().update('skillsRepository', 'not a repository', vscode.ConfigurationTarget.Global);
			try {
				shown.length = 0;
				assert.strictEqual(await tryLatest(), 'failed');
				assert.deepStrictEqual(shown, [BAD_REPOSITORY_TEXT]);
				assert.strictEqual(BAD_REPOSITORY_TEXT, '`redpandaConnect.assistant.skillsRepository` must be owner/name.');
				assert.deepStrictEqual(github.requests, [], 'nothing asked of GitHub');
				assert.strictEqual(source(), undefined);
			} finally {
				await config().update('skillsRepository', undefined, vscode.ConfigurationTarget.Global);
			}
		});

		test('TRY_BUSY: Try and Use the bundled skills during a Try\'s download: refused ("A download of the skills is in progress."); the Try then switches', async () => {
			const sha = serveNewer();
			await setSkillsSource('bundled');
			const saved = skills().ui;
			const during: (TrySkillsOutcome | UseBundledOutcome)[] = [];
			skills().ui = {
				...saved,
				progress: async (title, task, cancel) => {
					during.push(await tryLatest(), await useBundled());
					return saved.progress(title, task, cancel);
				},
			};
			shown.length = 0;
			try {
				assert.strictEqual(await tryLatest(), 'switched');
			} finally {
				skills().ui = saved;
			}
			assert.deepStrictEqual(during, ['busy', 'busy']);
			assert.deepStrictEqual(shown.slice(0, 2), [SKILLS_TRYING_TEXT, SKILLS_TRYING_TEXT]);
			assert.strictEqual(SKILLS_TRYING_TEXT, 'A download of the skills is in progress.');
			assert.strictEqual(source(), 'latest');
			assert.strictEqual(skills().record()?.sha, sha);
		});
	});
});
