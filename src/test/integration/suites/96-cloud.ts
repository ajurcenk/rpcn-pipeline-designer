// The Cloud view and Deploy (ticket 5.2, AD-23), end to end in the stable run against a local fake
// of the auth, Control Plane and Data Plane APIs (`helpers/fakeCloud.ts`). The view is read through
// the test seam (`api().cloud.items()`), its prompts replaced by a script of answers, the three
// hosts' base URLs pointed at the fake, and the deploy's poll interval shortened. Every request the
// fake received, every message, output line and view item is checked for the client secret and the
// tokens at the end (NO_LEAK). Ticket 5.3's update flow (the mapping beside the config, `PUT`, the
// diff and confirmation, the compute-unit setting) is the second half; ticket 5.4's Start, Stop and
// Delete pipeline… (rows, palette, the mapping deleted with its pipeline) the third; ticket 5.6's translation
// of variables into secrets (what the fake receives, the refusals, UNCHANGED and the diff) the fourth;
// ticket 5.5's row file, Open deployed config (the row's click), Compare, Deploy again and Copy pipeline
// ID the fifth (the stable run opens no folder, so those tests point the view's workspace folders at
// the temporary directory); ticket 5.7's missing secrets (the questions, what the fake's secrets hold,
// the order of the requests, and every value checked by NO_LEAK) the sixth; ticket 8's check before
// sending (the fake's components list, the lint and the local version through the test seam, the
// Problems entries through `vscode.languages.getDiagnostics`) the seventh.
import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as vscode from 'vscode';
import { parse } from 'yaml';
import {
	CloudView, CLIENT_ID_KEY, CLIENT_SECRET_KEY, NOT_READ_TEXT, CONNECT_ACTION, CONNECT_COMMAND, DEPLOY_COMMAND, DEPLOY_UNTITLED_MESSAGE, DISCONNECT_COMMAND, type CloudItem, type CloudUi,
	CLOUD_REFRESH_COMMAND, DETAILS_UNREAD, NO_PIPELINE_API, NO_REASON, NOT_CONNECTED_MESSAGE,
	CREATE_NEW_ACTION, CREATE_NEW_PIPELINE_ACTION, DEPLOY_WITHOUT_ACTION, DEPLOYED_SCHEME, REPLACE_ACTION,
	DELETE_ACTION, DELETE_COMMAND, START_COMMAND, STOP_COMMAND, type PipelineChoice,
	COMPARE_COMMAND, COPY_ID_COMMAND, DEPLOY_AGAIN_COMMAND, NOT_IN_WORKSPACE, OPEN_DEPLOYED_COMMAND,
	ADD_NOW_ACTION, ENTER_ANOTHER_ACTION, STOP_DEPLOY_ACTION, USE_DEFAULT_ACTION, CHECK_SOURCE, DEPLOY_ANYWAY_ACTION,
	SET_UP_LOG_ACCESS_ACTION, INCLUDE_RESOURCES_ACTION, includeResourcesText,
} from '../../../adapters/vscode/cloudView';
import type { LintResult } from '../../../adapters/redpandaConnect/lint';
import { componentCatalogue } from '../../../core/catalogue';
import { servedSchema } from '../../helpers/schemas';
import type { CloudCluster } from '../../../adapters/cloud/controlPlane';
import { CREDENTIAL_MASK } from '../../../adapters/cloud/errors';
import { CONFIG_TAG, type PipelineResources, resourcesOf } from '../../../adapters/cloud/dataPlane';
import { type ExtensionApi } from '../../../extension';
import { FAKE_LINT_MARKER, FakeCloud, type FakePipeline } from '../../helpers/fakeCloud';
import { connectScript, fixtureBodies, makeTempDir, readCwdCapture, toolPath, writeFakeBinary } from '../../helpers/fakeBinary';
import { EXTENSION_ID, waitFor } from '../helpers';

const CLIENT_ID = 'fake-client-id-5-2';
const CLIENT_SECRET = 'fake-client-secret-5-2-Qx7';
const WRONG_SECRET = 'wrong-secret-5-2-Zr9';
/** On rpc-vilnius before each test: what the configs of tickets 5.5 and 5.6 use without a default. */
const PRESENT_SECRETS = ['BROKER', 'X', 'LATE'];
/** Ticket 5.7: the local and typed secret values (NO_LEAK checks every one, and its base64 form). */
const SECRET_VALUES = {
	brokerLocal: 'tok-57-broker-local-Vb3q',
	brokerTyped: 'tok-57-broker-typed-Lp2w',
	tokenTyped: 'tok-57-token-typed-Qm8z',
	otherTyped: 'tok-57-other-typed-Jd4r',
	topicLocal: 'tok-57-topic-local-Hs5k',
	topicTyped: 'tok-57-topic-typed-Wn6c',
	declineTyped: 'tok-57-decline-typed-Rf9t',
	/** Bug 44: kept from secret storage, then typed; each echoed by a failing API answer. */
	keptLocal44: 'tok-44-kept-local-Ue7n',
	typed44: 'tok-44-typed-Gy3v',
	/** Bug 45: created before an unchanged, rejected, failed, declined or stopped deploy. */
	unchanged45a: 'tok-45-unchanged-first-Kc2p',
	unchanged45b: 'tok-45-unchanged-again-Tz8m',
	rejected45: 'tok-45-rejected-Na4x',
	failed45: 'tok-45-failed-Bq6h',
	meanwhile45: 'tok-45-meanwhile-Yr1d',
	account45: 'tok-45-account-Pf5s',
	/** Bug 45: another service account's secret (switched to during a deploy's prompts). */
	otherClient45: 'tok-45-other-client-secret-Hm3e',
	/** Ticket 49 (AGAIN_FULL): typed for a missing secret during Deploy again. */
	again49: 'tok-49-again-typed-Xc5v',
	/** Ticket 49 (TWO_SOURCES): TWO_49 in redpandaConnect.env, the stronger source. */
	setting49: 'tok-49-setting-Rb8q',
	/** Ticket 49 (TWO_SOURCES): TWO_49 in the env file, the weaker source. */
	envFile49: 'tok-49-env-file-Mw2j',
	/** Story 42 (MERGED): typed for TOKEN, which only the resource file uses. */
	token42: 'tok-42-token-typed-Dv6s',
};
const CONFIG = [
	'input:',
	'  generate:',
	'    interval: 5s',
	'    mapping: |',
	'      root.n = 1',
	'output:',
	'  drop: {}',
	'',
].join('\n');

type Input = string | undefined | ((o: vscode.InputBoxOptions) => string | undefined);

suite('Cloud view and Deploy (integration, ticket 5.2)', function () {
	this.timeout(60_000);
	const api = () => vscode.extensions.getExtension<ExtensionApi>(EXTENSION_ID)!.exports;
	const cloud = () => api().cloud!;
	let fake: FakeCloud;
	let dir: string;
	let configFile: string;
	let originalUi: CloudUi;
	let originalFolders: CloudView['workspaceFolders'];
	/** Ticket 8: the check's seams, restored at the end. */
	let originalLint: CloudView['lint'];
	let originalLocalVersion: CloudView['localVersion'];
	let originalLocalCatalogue: CloudView['localCatalogue'];
	/** Ticket 8: a clean lint (the suite does not depend on a binary on PATH). */
	const CLEAN_LINT = async (): Promise<LintResult> => ({ kind: 'findings', findings: [], logLines: [] });
	const errors: string[] = [];
	/** The actions each error offered. */
	const errorActions: string[][] = [];
	const infos: string[] = [];
	/** Ticket 43: the actions each information message offered. */
	const infoActions: string[][] = [];
	const progressTitles: string[] = [];
	const progressReports: string[] = [];
	/** Every item shown, every input box's options, for NO_LEAK. */
	const seenItems: CloudItem[] = [];
	/** Every message of the suite (`errors` and `infos` are per test). */
	const allMessages: string[] = [];
	let inputs: Input[] = [];
	let asked: vscode.InputBoxOptions[] = [];
	let picks: (string | undefined)[] = [];
	let pickedFrom: CloudCluster[][] = [];
	let actions: (string | undefined)[] = [];
	let confirms: (string | undefined)[] = [];
	/** Each modal question with its actions. */
	let confirmed: { message: string; actions: string[] }[] = [];
	/** The size picks, in order: a number of units, or `undefined` (Escape); none left: the pre-set size is accepted. */
	let units: (number | undefined)[] = [];
	let unitsAsked = 0;
	/** Run while the size pick is open (ticket 5.6: an edit made during the prompts). */
	let duringUnits: (() => Promise<void>) | undefined;
	/** The size each pick was pre-set to (`undefined`: a new pipeline, pre-set to 1 unit). */
	let unitsPresets: (PipelineResources | undefined)[] = [];
	/** The palette's pipeline picks (by name), and what each offered. */
	let pipelinePicks: (string | undefined)[] = [];
	let pipelinesOffered: PipelineChoice[][] = [];
	/** Ticket 5.7: the answers to the missing secrets' questions, in order (none left: Escape), and each question asked. */
	let choices: (string | undefined)[] = [];
	let questions: { title: string; question: string; choices: string[] }[] = [];

	/**
	 * VS Code's secret storage resolves a delete before its application storage has settled it, and
	 * a store of the same key within some tens of milliseconds can be undone by it (the account then
	 * reads as gone mid-test). A user cannot disconnect and connect again that fast; the tests wait.
	 */
	const settleSecrets = () => new Promise<void>((r) => setTimeout(r, 300));

	const items = () => {
		const now = cloud().items();
		seenItems.push(...now);
		return now;
	};
	const labels = () => items().map((i) => i.label);
	const clusterItem = (name: string) => items().find((i) => i.node.kind === 'cluster' && i.label === name);
	const tokenRequests = () => fake.requestsTo('/oauth/token').length;

	function script(next: {
		inputs?: Input[]; picks?: (string | undefined)[]; actions?: (string | undefined)[]; confirms?: (string | undefined)[]; units?: (number | undefined)[];
		pipelinePicks?: (string | undefined)[]; choices?: (string | undefined)[];
	}): void {
		pipelinePicks = next.pipelinePicks ?? [];
		choices = next.choices ?? [];
		questions = [];
		pipelinesOffered = [];
		inputs = next.inputs ?? [];
		picks = next.picks ?? [];
		actions = next.actions ?? [];
		confirms = next.confirms ?? [];
		confirmed = [];
		units = next.units ?? [];
		unitsAsked = 0;
		duringUnits = undefined;
		unitsPresets = [];
		asked = [];
		pickedFrom = [];
	}

	async function connect(): Promise<void> {
		script({ inputs: [CLIENT_ID, CLIENT_SECRET] });
		assert.strictEqual(await vscode.commands.executeCommand(CONNECT_COMMAND), true, errors.join('\n'));
	}

	async function openConfig(file: string, text = CONFIG): Promise<vscode.TextDocument> {
		fs.writeFileSync(file, text);
		const doc = await vscode.workspace.openTextDocument(file);
		await vscode.window.showTextDocument(doc, { preview: false });
		assert.ok(await waitFor(() => api().detection.isDetected(doc.uri), 10_000), `${file} is not detected`);
		return doc;
	}

	/** Bug 47: `<file name>.cloud.json`. */
	const sidecarFile = () => path.join(dir, 'orders.yaml.cloud.json');
	/** The fake's requests since this test began. */
	let firstRequest = 0;
	const puts = () => fake.requests.slice(firstRequest).filter((r) => r.method === 'PUT');
	const posts = () => fake.requests.slice(firstRequest).filter((r) => r.method === 'POST' && r.url.endsWith('/v1/redpanda-connect/pipelines'));
	const diffTabs = () => vscode.window.tabGroups.all.flatMap((g) => g.tabs)
		.filter((t) => t.input instanceof vscode.TabInputTextDiff && t.input.original.scheme === DEPLOYED_SCHEME);

	/** Replaces the document's text in the editor (unsaved: the deploy saves it). */
	async function editConfig(doc: vscode.TextDocument, text: string): Promise<void> {
		const edit = new vscode.WorkspaceEdit();
		edit.replace(doc.uri, new vscode.Range(doc.positionAt(0), doc.positionAt(doc.getText().length)), text);
		assert.ok(await vscode.workspace.applyEdit(edit));
	}

	/** Connects and deploys `orders.yaml` once as `orders` on rpc-vilnius (running); its pipeline id. */
	async function deployOnce(text = CONFIG, actions?: (string | undefined)[]): Promise<{ doc: vscode.TextDocument; id: string }> {
		await connect();
		const doc = await openConfig(configFile, text);
		script({ picks: ['rpc-vilnius'], inputs: ['orders'], actions });
		const result = await vscode.commands.executeCommand<{ kind: string; pipelineId?: string }>(DEPLOY_COMMAND, doc.uri);
		assert.strictEqual(result?.kind, 'final', errors.join('\n'));
		assert.ok(fs.existsSync(sidecarFile()));
		return { doc, id: result!.pipelineId! };
	}

	const lastCreate = () => {
		const posts = fake.requests.filter((r) => r.method === 'POST' && r.url.endsWith('/v1/redpanda-connect/pipelines'));
		return posts.length > 0 ? JSON.parse(posts[posts.length - 1].body) as Record<string, unknown> : undefined;
	};

	suiteSetup(async () => {
		await vscode.extensions.getExtension(EXTENSION_ID)!.activate();
		fake = new FakeCloud({
			clientId: CLIENT_ID,
			clientSecret: CLIENT_SECRET,
			clientName: 'deploy-bot',
			clusters: [
				// Ticket 6.5: rpc-vilnius has a Kafka address (its Error notifications offer the log), byoc-eu none.
				{ id: 'cvilnius0000000000aa', name: 'rpc-vilnius', type: 'TYPE_DEDICATED', cloudProvider: 'CLOUD_PROVIDER_AWS', region: 'us-east-2', connectVersion: '4.115.0', seedBrokers: ['seed-0.vilnius.example:9092'], pipelines: [] },
				{ id: 'cbyoc000000000000bbb', name: 'byoc-eu', type: 'TYPE_BYOC', cloudProvider: 'CLOUD_PROVIDER_GCP', region: 'europe-west1', connectVersion: '4.116.0', pipelines: [] },
				{ id: 'cnodp000000000000ccc', name: 'no-dp', type: 'TYPE_DEDICATED', cloudProvider: 'CLOUD_PROVIDER_AWS', region: 'us-west-2', dataplane: false, pipelines: [] },
				{ id: 'cserverless000000ddd', name: 'serverless-one', type: 'TYPE_SERVERLESS', cloudProvider: 'CLOUD_PROVIDER_AWS', region: 'us-east-1', pipelines: [] },
			],
		});
		await fake.start();
		dir = makeTempDir('rpcn-cloud-');
		configFile = path.join(dir, 'orders.yaml');
		originalUi = cloud().ui;
		originalFolders = cloud().workspaceFolders;
		originalLint = cloud().lint;
		originalLocalVersion = cloud().localVersion;
		originalLocalCatalogue = cloud().localCatalogue;
		cloud().endpoints = { authUrl: fake.url, controlPlaneUrl: fake.url, requireHttps: false };
		cloud().pollMs = 20;
		cloud().timeoutMs = 10_000;
		cloud().ui = {
			input: async (options) => {
				asked.push(options);
				const next = inputs.shift();
				return typeof next === 'function' ? next(options) : next;
			},
			pickCluster: async (clusters) => {
				pickedFrom.push([...clusters]);
				const name = picks.shift();
				return clusters.find((c) => c.name === name);
			},
			error: async (m, ...offered) => {
				errors.push(m);
				errorActions.push(offered);
				allMessages.push(m);
				return actions.shift();
			},
			info: async (m, ...offered) => {
				infos.push(m);
				infoActions.push(offered);
				allMessages.push(m);
				return actions.shift();
			},
			progress: async (title, task) => {
				progressTitles.push(title);
				return task((m) => progressReports.push(m));
			},
			confirm: async (m, ...offered) => {
				confirmed.push({ message: m, actions: offered });
				allMessages.push(m);
				return confirms.shift();
			},
			pickUnits: async (_title, current) => {
				unitsAsked++;
				unitsPresets.push(current);
				await duringUnits?.();
				if (units.length === 0) {
					return current ?? resourcesOf(1);
				}
				const next = units.shift();
				return next === undefined ? undefined : resourcesOf(next);
			},
			pickPipeline: async (offered) => {
				pipelinesOffered.push([...offered]);
				allMessages.push(...offered.flatMap((c) => [c.label, c.description]));
				const name = pipelinePicks.shift();
				return offered.find((c) => c.pipeline.displayName === name);
			},
			pickChoice: async (title, question, offered) => {
				questions.push({ title, question, choices: [...offered] });
				allMessages.push(title, question, ...offered);
				return choices.shift();
			},
		};
	});

	setup(async () => {
		const wasConnected = cloud().connected;
		await cloud().disconnect();
		if (wasConnected) {
			await settleSecrets();
		}
		errors.length = 0;
		infos.length = 0;
		progressTitles.length = 0;
		progressReports.length = 0;
		fake.clustersError = undefined;
		fake.refuseTokens = false;
		errorActions.length = 0;
		infoActions.length = 0;
		fake.pageSize = 100;
		fake.createSequence = [{ state: 'STATE_STARTING' }, { state: 'STATE_RUNNING' }];
		fake.startSequence = [{ state: 'STATE_STARTING' }, { state: 'STATE_RUNNING' }];
		fake.stopSequence = [{ state: 'STATE_STOPPING' }, { state: 'STATE_STOPPED' }];
		fake.failures = [];
		fake.errorUpdateSequence = undefined;
		fake.secretsPageSize = 100;
		for (const c of fake.options.clusters) {
			c.pipelines = [];
			c.pipelinesError = undefined;
			c.getError = undefined;
			c.secrets = new Map();
		}
		// The secrets the 5.5 and 5.6 tests' configs use without a default (ticket 5.7 asks for missing ones).
		fake.cluster('cvilnius0000000000aa').secrets = new Map(PRESENT_SECRETS.map((n) => [n, `tok-57-present-${n}`]));
		cloud().timeoutMs = 10_000;
		cloud().restartGraceMs = 2_000;
		cloud().workspaceFolders = originalFolders;
		// Ticket 8: a clean lint, no local version, no local schema (the cluster's catalogue), the full components list.
		cloud().lint = CLEAN_LINT;
		cloud().localVersion = () => undefined;
		cloud().localCatalogue = () => undefined;
		for (const c of fake.options.clusters) {
			c.missingComponents = undefined;
			c.componentsError = undefined;
		}
		fake.restartSequence = [{ state: 'STATE_RUNNING' }, { state: 'STATE_RUNNING' }, { state: 'STATE_STARTING' }, { state: 'STATE_RUNNING' }];
		for (const f of fs.readdirSync(dir)) {
			if (f.endsWith('.cloud.json')) {
				fs.rmSync(path.join(dir, f));
			}
		}
		firstRequest = fake.requests.length;
		script({});
	});

	teardown(async () => {
		await vscode.commands.executeCommand('workbench.action.closeAllEditors');
		// Story 42's resource file goes with its test.
		fs.rmSync(path.join(dir, 'res42.yaml'), { force: true });
		fs.rmSync(path.join(dir, 'res42b.yaml'), { force: true });
	});

	suiteTeardown(async () => {
		await cloud().disconnect();
		cloud().ui = originalUi;
		cloud().workspaceFolders = originalFolders;
		cloud().lint = originalLint;
		cloud().localVersion = originalLocalVersion;
		cloud().localCatalogue = originalLocalCatalogue;
		await fake?.stop();
		if (dir) {
			fs.rmSync(dir, { recursive: true, force: true });
		}
	});

	test('package.json: the Cloud view, its empty state and the commands\' menus', () => {
		const pkg = vscode.extensions.getExtension(EXTENSION_ID)!.packageJSON as {
			contributes: {
				views: Record<string, { id: string; name: string }[]>;
				viewsWelcome: { view: string; contents: string; when?: string }[];
				menus: Record<string, { command: string; when?: string; group?: string }[]>;
			};
		};
		assert.ok(pkg.contributes.views.redpandaConnect.some((v) => v.id === 'redpandaConnect.cloud' && v.name === 'Cloud'));
		const welcome = pkg.contributes.viewsWelcome.find((w) => w.view === 'redpandaConnect.cloud');
		assert.ok(welcome?.contents.includes(`(command:${CONNECT_COMMAND})`));
		const title = pkg.contributes.menus['editor/title'].find((m) => m.command === DEPLOY_COMMAND);
		assert.strictEqual(title?.when, 'resourceScheme != untitled && resourceScheme != redpanda-cloud && resourcePath in redpandaConnect.detectedPaths', 'as Run: detected, saved configs');
		assert.ok(pkg.contributes.menus['view/title'].some((m) => m.command === CLOUD_REFRESH_COMMAND && m.when?.includes('view == redpandaConnect.cloud')));
	});

	test('NOT_CONNECTED: the view is empty (its welcome offers Connect); Deploy offers Connect first and does nothing without it', async () => {
		assert.strictEqual(cloud().connected, false);
		assert.deepStrictEqual(items(), []);
		const before = fake.requests.length;
		const doc = await openConfig(configFile);
		script({ actions: [undefined] });
		const result = await vscode.commands.executeCommand<{ kind: string }>(DEPLOY_COMMAND, doc.uri);
		assert.strictEqual(result?.kind, 'notStarted');
		assert.deepStrictEqual(infos, [NOT_CONNECTED_MESSAGE]);
		assert.strictEqual(fake.requests.length, before, 'no request');
	});

	test('CONNECT_CANCEL: Escape at either prompt stores nothing and requests nothing', async () => {
		const before = fake.requests.length;
		script({ inputs: [undefined] });
		assert.strictEqual(await vscode.commands.executeCommand(CONNECT_COMMAND), false);
		script({ inputs: [CLIENT_ID, undefined] });
		assert.strictEqual(await vscode.commands.executeCommand(CONNECT_COMMAND), false);
		assert.strictEqual(asked[1].password, true, 'the secret is a password box');
		assert.deepStrictEqual(await cloud().stored(), { clientId: false, clientSecret: false });
		assert.strictEqual(fake.requests.length, before);
		assert.strictEqual(cloud().connected, false);
	});

	test('CONNECT 401: "the client ID or secret is wrong", nothing stored', async () => {
		const before = tokenRequests();
		script({ inputs: [CLIENT_ID, WRONG_SECRET] });
		assert.strictEqual(await vscode.commands.executeCommand(CONNECT_COMMAND), false);
		assert.deepStrictEqual(errors, ['Could not connect the service account: the client ID or secret is wrong.']);
		assert.deepStrictEqual(await cloud().stored(), { clientId: false, clientSecret: false });
		assert.strictEqual(cloud().connected, false);
		assert.strictEqual(tokenRequests(), before + 1);
	});

	test('CONNECT and CLUSTERS: stored in the secret storage, one token; the account by its client_name and its BYOC and Dedicated clusters', async () => {
		const before = tokenRequests();
		await connect();
		assert.strictEqual(asked[0].password, undefined, 'the client ID is not a password box');
		assert.strictEqual(asked[1].password, true);
		assert.deepStrictEqual(await cloud().stored(), { clientId: true, clientSecret: true });
		assert.strictEqual(cloud().connected, true);
		assert.strictEqual(tokenRequests(), before + 1, 'one token request');
		assert.deepStrictEqual(labels(), ['deploy-bot', 'rpc-vilnius', 'byoc-eu', 'no-dp'], 'Serverless is left out');
		assert.strictEqual(clusterItem('rpc-vilnius')!.description, 'Dedicated · AWS us-east-2 · Connect 4.115.0');
		assert.strictEqual(clusterItem('byoc-eu')!.description, 'BYOC · GCP europe-west1 · Connect 4.116.0');
		assert.strictEqual(clusterItem('no-dp')!.description, `Dedicated · AWS us-west-2 · ${NO_PIPELINE_API}`);
		assert.strictEqual(clusterItem('no-dp')!.expandable, false);
		assert.strictEqual(clusterItem('no-dp')!.contextValue, 'cloudCluster noPipelineApi');
		assert.strictEqual(clusterItem('rpc-vilnius')!.expandable, true);
		assert.strictEqual(items()[0].contextValue, 'cloudAccount');
		assert.ok(infos.some((m) => m.includes('deploy-bot')), infos.join('\n'));
		// The settings and the workspace hold nothing of it.
		assert.ok(!JSON.stringify(vscode.workspace.getConfiguration('redpandaConnect')).includes(CLIENT_SECRET));
	});

	test('CLUSTERS: the list is followed across pages; a Control Plane error is shown in the view and as a message', async () => {
		fake.pageSize = 1;
		await connect();
		assert.deepStrictEqual(labels(), ['deploy-bot', 'rpc-vilnius', 'byoc-eu', 'no-dp']);
		fake.clustersError = { status: 503, body: { code: 'UNAVAILABLE', message: 'control plane is down', details: [{ secret: 'x' }] } };
		await cloud().refresh();
		const error = items().find((i) => i.node.kind === 'note');
		assert.strictEqual(error?.label, 'Could not list the clusters: control plane is down');
		assert.strictEqual(error?.contextValue, 'cloudError');
		assert.deepStrictEqual(errors, ['Could not list the Redpanda Cloud clusters: control plane is down']);
	});

	test('TOKEN_CACHE: refreshes, expands and a deploy within the token\'s lifetime use one token', async () => {
		const before = tokenRequests();
		await connect();
		await cloud().refresh();
		await cloud().refresh();
		await cloud().expanded({ kind: 'cluster', id: 'cvilnius0000000000aa' });
		await openConfig(configFile);
		script({ picks: ['rpc-vilnius'], inputs: ['cached'] });
		const result = await vscode.commands.executeCommand<{ kind: string }>(DEPLOY_COMMAND);
		assert.strictEqual(result?.kind, 'final');
		assert.strictEqual(tokenRequests(), before + 1);
	});

	test('DEPLOY: the file\'s text unchanged, the tracer\'s resources, a tag naming the file; progress until Running; the pipeline in the view', async () => {
		await connect();
		const doc = await openConfig(configFile);
		const mtime = fs.statSync(configFile).mtimeMs;
		script({ picks: ['rpc-vilnius'], inputs: [(o) => o.value] });
		const result = await vscode.commands.executeCommand<{ kind: string; state?: string; pipelineId?: string }>(DEPLOY_COMMAND, doc.uri);
		assert.strictEqual(result?.kind, 'final', errors.join('\n'));
		assert.strictEqual(result?.state, 'STATE_RUNNING');
		assert.deepStrictEqual(pickedFrom[0].map((c) => c.name), ['rpc-vilnius', 'byoc-eu'], 'a cluster without a pipeline API is not offered');
		assert.strictEqual(asked[0].value, 'orders', 'the name defaults to the file\'s name');
		assert.strictEqual(asked[0].validateInput?.('  ') !== undefined, true, 'an empty name is refused');
		const body = lastCreate()!;
		assert.strictEqual(body.config_yaml, CONFIG, 'the file\'s text, unchanged');
		assert.strictEqual(body.display_name, 'orders');
		assert.deepStrictEqual(body.resources, resourcesOf(1));
		assert.deepStrictEqual(body.tags, { [CONFIG_TAG]: 'orders.yaml' });
		// Bug 47 OUTSIDE: no workspace folder (the stable run opens none): the tag is the base name; no local path in any request.
		for (const r of fake.requests.slice(firstRequest)) {
			assert.ok(!r.body.includes(dir) && !r.body.includes(os.homedir()), `a local path in ${r.method} ${r.url}`);
		}
		assert.deepStrictEqual(progressTitles.filter((t) => t.startsWith('Deploying')), ['Deploying orders to rpc-vilnius']);
		assert.ok(progressReports.includes('Starting…'), progressReports.join(', '));
		assert.ok(infos.includes('Pipeline orders is running on rpc-vilnius.'), infos.join('\n'));
		const pipeline = items().find((i) => i.node.kind === 'pipeline');
		assert.strictEqual(pipeline?.label, 'orders');
		// Ticket 5.5: the tag names a file outside every workspace folder (the stable run opens none).
		assert.strictEqual(pipeline?.description, `Running · ${NOT_IN_WORKSPACE}`);
		assert.strictEqual(fs.readFileSync(configFile, 'utf8'), CONFIG, 'the file is not changed');
		assert.strictEqual(fs.statSync(configFile).mtimeMs, mtime);
		assert.deepStrictEqual(JSON.parse(fs.readFileSync(sidecarFile(), 'utf8')), {
			clusterId: 'cvilnius0000000000aa', pipelineId: result?.pipelineId, clusterName: 'rpc-vilnius', pipelineName: 'orders',
		}, 'the mapping beside the file');
	});

	test('DEPLOY from NOT_CONNECTED: Connect first, then the deploy goes on', async () => {
		const doc = await openConfig(configFile);
		script({ actions: [CONNECT_ACTION], inputs: [CLIENT_ID, CLIENT_SECRET, 'after-connect'], picks: ['byoc-eu'] });
		const result = await vscode.commands.executeCommand<{ kind: string }>(DEPLOY_COMMAND, doc.uri);
		assert.strictEqual(result?.kind, 'final', errors.join('\n'));
		assert.strictEqual(fake.cluster('cbyoc000000000000bbb').pipelines[0]?.display_name, 'after-connect');
	});

	test('DEPLOY_REJECTED: each LintHint\'s line and text; nothing created', async () => {
		await connect();
		const text = CONFIG.replace('  generate:', `  ${FAKE_LINT_MARKER}: {}\n  generate:`);
		const doc = await openConfig(configFile, text);
		script({ picks: ['rpc-vilnius'], inputs: ['bad'] });
		const result = await vscode.commands.executeCommand<{ kind: string; hints?: string[] }>(DEPLOY_COMMAND, doc.uri);
		assert.strictEqual(result?.kind, 'rejected');
		assert.strictEqual(errors.length, 1, errors.join('\n'));
		assert.ok(errors[0].includes(`line 2, column 3: unable to infer component type: ${FAKE_LINT_MARKER}`), errors[0]);
		assert.ok(errors[0].includes('second fake hint') && errors[0].includes('invalid pipeline configuration'), errors[0]);
		assert.ok(!errors[0].includes('REASON_CONNECT'), 'nothing else from the body');
		assert.strictEqual(fake.cluster('cvilnius0000000000aa').pipelines.length, 0);
		assert.ok(api().outputLines().some((l) => l.includes(`unable to infer component type: ${FAKE_LINT_MARKER}`)));
	});

	test('DEPLOY_ERROR_STATE: the cluster\'s message, or "the cluster gave no reason"; the view shows Error', async () => {
		await connect();
		const doc = await openConfig(configFile);
		fake.createSequence = [{ state: 'STATE_STARTING' }, { state: 'STATE_ERROR', error: 'out of memory' }];
		script({ picks: ['rpc-vilnius'], inputs: ['with-reason'] });
		const first = await vscode.commands.executeCommand<{ kind: string; state?: string }>(DEPLOY_COMMAND, doc.uri);
		assert.strictEqual(first?.state, 'STATE_ERROR');
		assert.deepStrictEqual(errors, ['Pipeline with-reason on rpc-vilnius is in Error: out of memory.']);
		// Ticket 6.5: the cluster has no log access: Set up log access… (then the log), not chosen here.
		assert.deepStrictEqual(errorActions, [[SET_UP_LOG_ACCESS_ACTION]]);
		fake.createSequence = [{ state: 'STATE_STARTING' }, { state: 'STATE_ERROR' }];
		fs.rmSync(sidecarFile());
		script({ picks: ['rpc-vilnius'], confirms: [CREATE_NEW_ACTION], inputs: ['no-reason'] });
		await vscode.commands.executeCommand(DEPLOY_COMMAND, doc.uri);
		assert.strictEqual(errors[1], `Pipeline no-reason on rpc-vilnius is in Error: ${NO_REASON}.`);
		const shown = items().filter((i) => i.node.kind === 'pipeline').map((i) => [i.label, i.description]);
		assert.deepStrictEqual(shown, [['with-reason', `Error (out of memory) · ${NOT_IN_WORKSPACE}`], ['no-reason', `Error (${NO_REASON}) · ${NOT_IN_WORKSPACE}`]]);
	});

	test('DEPLOY: still starting after the timeout: it says so and leaves the view to show it', async () => {
		await connect();
		const doc = await openConfig(configFile);
		fake.createSequence = [{ state: 'STATE_STARTING' }];
		cloud().timeoutMs = 200;
		script({ picks: ['rpc-vilnius'], inputs: ['slow'] });
		const result = await vscode.commands.executeCommand<{ kind: string }>(DEPLOY_COMMAND, doc.uri);
		assert.strictEqual(result?.kind, 'timedOut');
		assert.deepStrictEqual(infos.slice(-1), ['Pipeline slow is still starting on rpc-vilnius; the Cloud view shows its state.']);
		assert.strictEqual(items().find((i) => i.node.kind === 'pipeline')?.description, `Starting · ${NOT_IN_WORKSPACE}`);
		// Ticket 49 (FOLLOW_TIMEOUT): the mapping was written at the create, so it holds the new pipeline's ids.
		const slow = fake.cluster('cvilnius0000000000aa').pipelines.find((p) => p.display_name === 'slow');
		assert.ok(slow, 'created');
		assert.deepStrictEqual(JSON.parse(fs.readFileSync(sidecarFile(), 'utf8')), { clusterId: 'cvilnius0000000000aa', pipelineId: slow!.id, clusterName: 'rpc-vilnius', pipelineName: 'slow' });
	});

	test('DEPLOY_UNSAVED: a dirty config is saved first and its saved text sent; an untitled one is refused', async () => {
		await connect();
		const doc = await openConfig(configFile);
		const editor = await vscode.window.showTextDocument(doc);
		await editor.edit((e) => e.insert(new vscode.Position(0, 0), '# edited\n'));
		assert.ok(doc.isDirty);
		script({ picks: ['rpc-vilnius'], inputs: ['dirty'] });
		const result = await vscode.commands.executeCommand<{ kind: string }>(DEPLOY_COMMAND, doc.uri);
		assert.strictEqual(result?.kind, 'final', errors.join('\n'));
		assert.strictEqual(doc.isDirty, false, 'saved first');
		assert.strictEqual(lastCreate()!.config_yaml, `# edited\n${CONFIG}`);
		assert.strictEqual(fs.readFileSync(configFile, 'utf8'), `# edited\n${CONFIG}`);

		const before = fake.requests.length;
		const untitled = await vscode.workspace.openTextDocument({ language: 'yaml', content: CONFIG });
		await vscode.window.showTextDocument(untitled);
		script({});
		const refused = await vscode.commands.executeCommand<{ kind: string }>(DEPLOY_COMMAND);
		assert.strictEqual(refused?.kind, 'notStarted');
		assert.deepStrictEqual(infos.slice(-1), [DEPLOY_UNTITLED_MESSAGE]);
		assert.strictEqual(fake.requests.length, before);
		await vscode.commands.executeCommand('workbench.action.revertAndCloseActiveEditor');
	});

	test('VIEW_REFRESH: expanding a cluster and Refresh read the pipelines and clusters again; a failing list is an error row in the cluster', async () => {
		await connect();
		const vilnius = { kind: 'cluster' as const, id: 'cvilnius0000000000aa' };
		assert.deepStrictEqual(await cloud().getChildren(vilnius), [{ kind: 'note', id: 'pipelines:cvilnius0000000000aa:none', text: 'No pipelines.', error: false }]);
		fake.cluster(vilnius.id).pipelines.push({
			id: 'elsewhere00000000001', display_name: 'from-the-ui', description: '', config_yaml: CONFIG,
			resources: { cpu_shares: '100m', memory_shares: '400M' }, tags: {}, state: 'STATE_STOPPED', sequence: [],
		});
		await new Promise((r) => setTimeout(r, 1_100));
		await cloud().expanded(vilnius);
		assert.deepStrictEqual(items().filter((i) => i.node.kind === 'pipeline').map((i) => [i.label, i.description]), [['from-the-ui', 'Stopped']]);

		const listsBefore = fake.requests.filter((r) => r.url.startsWith('/v1/clusters?')).length;
		fake.cluster(vilnius.id).pipelinesError = { status: 403, body: { code: 'PERMISSION_DENIED', message: 'you are not authorized to call this endpoint', details: [] } };
		await vscode.commands.executeCommand(CLOUD_REFRESH_COMMAND);
		assert.strictEqual(fake.requests.filter((r) => r.url.startsWith('/v1/clusters?')).length, listsBefore + 1, 'the clusters are read again');
		const row = items().find((i) => i.node.kind === 'note' && i.node.id.startsWith('pipelines:'));
		assert.strictEqual(row?.label, 'Could not list the pipelines: you are not authorized to call this endpoint');
		fake.cluster(vilnius.id).pipelinesError = undefined;
		await vscode.commands.executeCommand(CLOUD_REFRESH_COMMAND, vilnius);
		assert.ok(items().some((i) => i.label === 'from-the-ui'));
	});

	test('DISCONNECT: the stored ID and secret and the cached token are removed; the view is empty', async () => {
		await connect();
		assert.ok(cloud().tokens.values().length > 0);
		assert.strictEqual(await vscode.commands.executeCommand(DISCONNECT_COMMAND), true);
		assert.deepStrictEqual(await cloud().stored(), { clientId: false, clientSecret: false });
		assert.deepStrictEqual(cloud().tokens.values(), []);
		assert.strictEqual(cloud().connected, false);
		assert.deepStrictEqual(items(), []);
		await settleSecrets();
		const before = tokenRequests();
		await connect();
		assert.strictEqual(tokenRequests(), before + 1, 'a new token after a disconnect');
	});

	test('TOKEN_REVOKED: a 401 with the cached token drops it and retries once with one new token; a second 401 suggests Connect again', async () => {
		await connect();
		await cloud().expanded({ kind: 'cluster', id: 'cvilnius0000000000aa' });
		const before = tokenRequests();
		fake.revokeAll();
		await cloud().refresh();
		assert.deepStrictEqual(errors, [], 'recovered');
		assert.deepStrictEqual(labels().filter((l) => l !== 'No pipelines.'), ['deploy-bot', 'rpc-vilnius', 'byoc-eu', 'no-dp']);
		assert.ok(items().some((i) => i.label === 'No pipelines.'), 'the pipelines were read again too');
		assert.strictEqual(tokenRequests(), before + 1, 'exactly one new token');

		fake.refuseTokens = true;
		await cloud().refresh();
		assert.strictEqual(tokenRequests(), before + 2, 'one retry, not a loop');
		assert.strictEqual(errors.length, 1, errors.join('\n'));
		assert.match(errors[0], /Connect the service account again/);
		assert.deepStrictEqual(errorActions[0], [CONNECT_ACTION]);
		assert.ok(items().some((i) => i.contextValue === 'cloudError'));
	});

	test('DEPLOY to a cluster whose pipelines were never read: the view shows them all, not only the new one', async () => {
		fake.cluster('cbyoc000000000000bbb').pipelines.push({
			id: 'existing000000000001', display_name: 'existing', description: '', config_yaml: CONFIG,
			resources: { cpu_shares: '100m', memory_shares: '400M' }, tags: {}, state: 'STATE_RUNNING', sequence: [],
		});
		await connect();
		const doc = await openConfig(configFile);
		script({ picks: ['byoc-eu'], inputs: ['orders'] });
		const result = await vscode.commands.executeCommand<{ kind: string }>(DEPLOY_COMMAND, doc.uri);
		assert.strictEqual(result?.kind, 'final', errors.join('\n'));
		assert.deepStrictEqual(items().filter((i) => i.node.kind === 'pipeline').map((i) => [i.label, i.description]),
			[['existing', 'Running'], ['orders', `Running · ${NOT_IN_WORKSPACE}`]]);
	});

	test('DETAILS_UNREAD: a cluster whose details fail is not "no pipeline API"; Deploy says the details could not be read', async () => {
		fake.cluster('cvilnius0000000000aa').getError = { status: 500, body: { code: 'UNKNOWN', message: 'details exploded', details: [] } };
		await connect();
		assert.strictEqual(clusterItem('rpc-vilnius')!.description, `Dedicated · AWS us-east-2 · ${DETAILS_UNREAD}: details exploded`);
		assert.strictEqual(clusterItem('rpc-vilnius')!.contextValue, 'cloudCluster detailsUnread');
		assert.strictEqual(clusterItem('no-dp')!.description, `Dedicated · AWS us-west-2 · ${NO_PIPELINE_API}`);
		fake.cluster('cbyoc000000000000bbb').getError = { status: 503, body: { code: 'UNAVAILABLE', message: 'try later', details: [] } };
		await cloud().refresh();
		const doc = await openConfig(configFile);
		errors.length = 0;
		script({});
		const result = await vscode.commands.executeCommand<{ kind: string }>(DEPLOY_COMMAND, doc.uri);
		assert.strictEqual(result?.kind, 'notStarted');
		assert.strictEqual(errors.length, 1, errors.join('\n'));
		assert.match(errors[0], /^Could not read the details of rpc-vilnius \(details exploded\), byoc-eu \(try later\)/);
		assert.ok(!errors[0].includes('offers the pipeline API'));
	});

	test('CONNECT superseded: a Disconnect while the token is requested leaves nothing stored or connected', async () => {
		const ui = cloud().ui;
		cloud().ui = {
			...ui,
			progress: async (_title, task) => {
				const running = task(() => undefined);
				await cloud().disconnect();
				return running;
			},
		};
		try {
			script({ inputs: [CLIENT_ID, CLIENT_SECRET] });
			assert.strictEqual(await vscode.commands.executeCommand(CONNECT_COMMAND), false);
		} finally {
			cloud().ui = ui;
		}
		assert.strictEqual(cloud().connected, false);
		assert.deepStrictEqual(await cloud().stored(), { clientId: false, clientSecret: false });
		assert.deepStrictEqual(items(), []);
	});

	test('Disconnect while not connected, then Connect: the account stays stored (no late delete of an absent key wipes it)', async () => {
		await cloud().disconnect();
		await cloud().disconnect();
		await connect();
		await new Promise((r) => setTimeout(r, 300));
		await cloud().ready;
		assert.strictEqual(cloud().connected, true);
		assert.deepStrictEqual(await cloud().stored(), { clientId: true, clientSecret: true });
	});

	test('CONNECT again with the same client ID and a wrong secret keeps the valid token', async () => {
		await connect();
		const kept = cloud().tokens.values();
		assert.strictEqual(kept.length, 1);
		script({ inputs: [CLIENT_ID, WRONG_SECRET] });
		assert.strictEqual(await vscode.commands.executeCommand(CONNECT_COMMAND), false);
		assert.deepStrictEqual(cloud().tokens.values(), kept);
		assert.strictEqual(cloud().connected, true);
		const before = tokenRequests();
		await cloud().refresh();
		assert.strictEqual(tokenRequests(), before, 'the kept token is used');
		assert.deepStrictEqual(await cloud().stored(), { clientId: true, clientSecret: true });
	});

	test('a stored account (a new window) requests nothing until the user expands or refreshes', async () => {
		const stored = new Map([[CLIENT_ID_KEY, CLIENT_ID], [CLIENT_SECRET_KEY, CLIENT_SECRET]]);
		const changed = new vscode.EventEmitter<{ key: string }>();
		const view = new CloudView({
			store: { get: async (k) => stored.get(k), store: async (k, v) => void stored.set(k, v), delete: async (k) => void stored.delete(k), onDidChange: changed.event },
			log: () => undefined,
			endpoints: cloud().endpoints,
			isDetected: () => true,
		});
		try {
			view.ui = cloud().ui;
			const before = fake.requests.length;
			const root = await view.getChildren();
			assert.deepStrictEqual(root, [{ kind: 'account' }]);
			assert.deepStrictEqual((await view.getChildren(root[0])).map((n) => n.kind === 'note' && n.text), [NOT_READ_TEXT]);
			assert.strictEqual(fake.requests.length, before, 'opening the view requests nothing');
			await view.expanded(root[0]);
			assert.deepStrictEqual(view.items().map((i) => i.label), ['deploy-bot', 'rpc-vilnius', 'byoc-eu', 'no-dp']);
			seenItems.push(...view.items());

			// Another window connects another account: back to the startup row, nothing requested by itself.
			const afterExpand = fake.requests.length;
			stored.set(CLIENT_SECRET_KEY, 'other-window-secret-5-2');
			stored.set(CLIENT_ID_KEY, 'other-window-client');
			changed.fire({ key: CLIENT_ID_KEY });
			await view.ready;
			const account = (await view.getChildren())[0];
			assert.deepStrictEqual((await view.getChildren(account)).map((n) => n.kind === 'note' && n.text), [NOT_READ_TEXT]);
			assert.deepStrictEqual(view.items().map((i) => i.label), ['other-window-client', NOT_READ_TEXT]);
			// A half-written pair (the client ID without its secret) is no account, silently.
			stored.delete(CLIENT_SECRET_KEY);
			changed.fire({ key: CLIENT_SECRET_KEY });
			await view.ready;
			assert.strictEqual(view.connected, false);
			assert.deepStrictEqual(await view.getChildren(), []);
			assert.strictEqual(fake.requests.length, afterExpand, 'another window\'s change sends nothing');
		} finally {
			view.dispose();
			changed.dispose();
		}
	});

	// --- ticket 5.3: deploy again updates the mapped pipeline ---

	test('FIRST_DEPLOY: the size pick, pre-set to 1 unit (Escape creates nothing); created with the picked size; the mapping written; nothing saved', async () => {
		await connect();
		const doc = await openConfig(configFile);
		const before = fake.requests.length;
		script({ units: [undefined], picks: ['rpc-vilnius'], inputs: ['orders'] });
		const cancelled = await vscode.commands.executeCommand<{ kind: string }>(DEPLOY_COMMAND, doc.uri);
		assert.strictEqual(cancelled?.kind, 'notStarted');
		assert.strictEqual(unitsAsked, 1);
		assert.deepStrictEqual(unitsPresets, [undefined], 'a new pipeline: pre-set to 1 unit');
		assert.ok(fake.requests.slice(before).every((r) => r.method === 'GET'), 'nothing created');
		assert.ok(!fs.existsSync(sidecarFile()));

		script({ units: [2], picks: ['rpc-vilnius'], inputs: ['orders'] });
		const result = await vscode.commands.executeCommand<{ kind: string; pipelineId?: string }>(DEPLOY_COMMAND, doc.uri);
		assert.strictEqual(result?.kind, 'final', errors.join('\n'));
		assert.deepStrictEqual(lastCreate()!.resources, { cpu_shares: '200m', memory_shares: '800M' });
		assert.ok(!('redpandaConnect.cloud.computeUnits' in vscode.extensions.getExtension(EXTENSION_ID)!.packageJSON.contributes.configuration.properties), 'no size setting');
		const mapping = fs.readFileSync(sidecarFile(), 'utf8');
		assert.ok(mapping.endsWith('}\n'));
		assert.deepStrictEqual(JSON.parse(mapping), { clusterId: 'cvilnius0000000000aa', pipelineId: result?.pipelineId, clusterName: 'rpc-vilnius', pipelineName: 'orders' });
		assert.ok(!mapping.includes('input:'), 'no config text in the mapping');

		// Deploying the same pipeline again: the pick is shown again, pre-set to its deployed size.
		script({});
		assert.strictEqual((await vscode.commands.executeCommand<{ kind: string }>(DEPLOY_COMMAND, doc.uri))?.kind, 'unchanged');
		assert.strictEqual(unitsAsked, 1, 'asked on every deploy');
		assert.deepStrictEqual(unitsPresets, [{ cpu_shares: '200m', memory_shares: '800M' }]);
	});

	test('UPDATE_RUNNING: a diff of the deployed and local config and "Replace and restart"; one create and one PUT to the same id with the kept name, description and tags; followed through the restart', async () => {
		const { doc, id } = await deployOnce();
		const deployed = fake.cluster('cvilnius0000000000aa').pipelines[0];
		deployed.description = 'set in the Cloud UI';
		deployed.tags = { ...deployed.tags, team: 'payments' };
		const changed = CONFIG.replace('interval: 5s', 'interval: 7s');
		await editConfig(doc, changed);

		// Cancel: nothing sent.
		const before = fake.requests.length;
		script({ confirms: [undefined] });
		const cancelled = await vscode.commands.executeCommand<{ kind: string }>(DEPLOY_COMMAND, doc.uri);
		assert.strictEqual(cancelled?.kind, 'notStarted');
		assert.strictEqual(puts().length, 0);
		assert.deepStrictEqual(fake.requests.slice(before).map((r) => `${r.method} ${r.url.replace(/^\/dp\/[^/]+/, '')}`),
			[`GET /v1/redpanda-connect/pipelines/${id}`, 'GET /v1/redpanda-connect/components'], 'only the mapped pipeline and the components are read (ticket 8)');
		assert.strictEqual(confirmed.length, 1);
		assert.deepStrictEqual(confirmed[0].actions, [REPLACE_ACTION]);
		assert.match(confirmed[0].message, /^Pipeline orders on rpc-vilnius is running\. Replacing its config with orders\.yaml/);
		const tabs = diffTabs();
		assert.strictEqual(tabs.length, 1, 'the diff opened');
		const input = tabs[0].input as vscode.TabInputTextDiff;
		assert.strictEqual(input.modified.scheme, DEPLOYED_SCHEME, 'deployed ↔ as sent (ticket 5.6), both read-only');
		assert.ok(input.modified.path.endsWith('/orders.local.yaml'), input.modified.path);
		assert.strictEqual(tabs[0].label, 'orders (deployed) ↔ orders.yaml (as sent)');
		const left = await vscode.workspace.openTextDocument(input.original);
		assert.strictEqual(left.getText(), CONFIG, 'the deployed config, read-only');
		assert.strictEqual((await vscode.workspace.openTextDocument(input.modified)).getText(), changed, 'no variable: the text as saved');
		assert.strictEqual(fs.readdirSync(dir).filter((f) => f.endsWith('.yaml')).length, 1, 'the deployed config is not written to disk');

		script({ confirms: [REPLACE_ACTION] });
		const mapping = fs.readFileSync(sidecarFile(), 'utf8');
		const result = await vscode.commands.executeCommand<{ kind: string; state?: string; pipelineId?: string }>(DEPLOY_COMMAND, doc.uri);
		assert.strictEqual(result?.kind, 'final', errors.join('\n'));
		assert.strictEqual(result?.state, 'STATE_RUNNING');
		assert.strictEqual(result?.pipelineId, id);
		assert.strictEqual(posts().length, 1, 'one create');
		assert.deepStrictEqual(puts().map((r) => r.url), [`/dp/cvilnius0000000000aa/v1/redpanda-connect/pipelines/${id}`], 'one PUT to the same id');
		assert.strictEqual(fake.cluster('cvilnius0000000000aa').pipelines.length, 1, 'one pipeline on the cluster');
		assert.deepStrictEqual(JSON.parse(puts()[0].body), {
			display_name: 'orders', description: 'set in the Cloud UI', config_yaml: changed, resources: resourcesOf(1),
			tags: { [CONFIG_TAG]: 'orders.yaml', team: 'payments' },
		});
		assert.ok(progressReports.includes('waiting for the restart…'), progressReports.join(', '));
		assert.ok(progressReports.includes('Starting…'), 'followed through the restart');
		assert.deepStrictEqual(progressTitles.slice(-1), ['Updating orders on rpc-vilnius']);
		assert.ok(infos.includes('Updated pipeline orders on rpc-vilnius; it is running.'), infos.join('\n'));
		assert.strictEqual(fs.readFileSync(sidecarFile(), 'utf8'), mapping, 'the mapping is unchanged');
		assert.strictEqual(fs.readFileSync(configFile, 'utf8'), changed, 'the config as saved, not changed');
	});

	test('UPDATE_RUNNING: still running 20 s (the grace) after the PUT with no change: reported running', async () => {
		const { doc } = await deployOnce();
		fake.restartSequence = [{ state: 'STATE_RUNNING' }];
		cloud().restartGraceMs = 300;
		await editConfig(doc, `${CONFIG}# more\n`);
		script({ confirms: [REPLACE_ACTION] });
		const result = await vscode.commands.executeCommand<{ kind: string; state?: string }>(DEPLOY_COMMAND, doc.uri);
		assert.strictEqual(result?.kind, 'final');
		assert.strictEqual(result?.state, 'STATE_RUNNING');
	});

	test('UNCHANGED: config and resources as deployed: "already deployed, nothing changed", no PUT', async () => {
		const { doc } = await deployOnce();
		script({});
		const result = await vscode.commands.executeCommand<{ kind: string }>(DEPLOY_COMMAND, doc.uri);
		assert.strictEqual(result?.kind, 'unchanged');
		assert.strictEqual(puts().length, 0);
		assert.strictEqual(confirmed.length, 0);
		assert.strictEqual(diffTabs().length, 0);
		assert.deepStrictEqual(infos.slice(-1), ['Pipeline orders on rpc-vilnius is already deployed from orders.yaml, nothing changed.']);
	});

	test('RESOURCES_ONLY: another size picked, the config unchanged: a confirmation naming the old and new size, no diff; PUT with the new resources', async () => {
		const { doc } = await deployOnce();
		script({ units: [3], confirms: [REPLACE_ACTION] });
		const result = await vscode.commands.executeCommand<{ kind: string }>(DEPLOY_COMMAND, doc.uri);
		assert.strictEqual(result?.kind, 'final', errors.join('\n'));
		assert.strictEqual(diffTabs().length, 0, 'no diff');
		assert.strictEqual(confirmed.length, 1);
		assert.ok(confirmed[0].message.includes('from 1 compute unit (0.1 CPU, 400 MB) to 3 compute units (0.3 CPU, 1200 MB)'), confirmed[0].message);
		assert.deepStrictEqual(JSON.parse(puts()[0].body).resources, { cpu_shares: '300m', memory_shares: '1200M' });
		assert.strictEqual(JSON.parse(puts()[0].body).config_yaml, CONFIG);
	});

	test('UPDATE_STOPPED: no confirmation; PUT, the state followed, the mapping unchanged; a rejected update: "not updated"', async () => {
		const { doc, id } = await deployOnce();
		const p = fake.cluster('cvilnius0000000000aa').pipelines[0];
		p.state = 'STATE_STOPPED';
		p.sequence = [];
		const mapping = fs.readFileSync(sidecarFile(), 'utf8');
		const mtime = fs.statSync(sidecarFile()).mtimeMs;
		await editConfig(doc, CONFIG.replace('interval: 5s', 'interval: 9s'));
		script({});
		const result = await vscode.commands.executeCommand<{ kind: string; state?: string; pipelineId?: string }>(DEPLOY_COMMAND, doc.uri);
		assert.strictEqual(result?.kind, 'final', errors.join('\n'));
		assert.strictEqual(result?.state, 'STATE_STOPPED');
		assert.strictEqual(result?.pipelineId, id);
		assert.strictEqual(confirmed.length, 0, 'a stopped pipeline is updated without asking');
		assert.strictEqual(diffTabs().length, 0);
		assert.strictEqual(puts().length, 1);
		assert.strictEqual(fs.readFileSync(sidecarFile(), 'utf8'), mapping);
		assert.strictEqual(fs.statSync(sidecarFile()).mtimeMs, mtime, 'not rewritten');

		await editConfig(doc, CONFIG.replace('  generate:', `  ${FAKE_LINT_MARKER}: {}\n  generate:`));
		const rejected = await vscode.commands.executeCommand<{ kind: string }>(DEPLOY_COMMAND, doc.uri);
		assert.strictEqual(rejected?.kind, 'rejected');
		assert.ok(errors.some((e) => e.includes(`line 2, column 3: unable to infer component type: ${FAKE_LINT_MARKER}`) && e.endsWith('Pipeline orders was not updated.')), errors.join('\n'));
		assert.strictEqual(p.config_yaml, CONFIG.replace('interval: 5s', 'interval: 9s'), 'the pipeline keeps its config');
	});

	test('MAPPED_GONE: the pipeline deleted in the Cloud: offer "Create a new pipeline", then create and rewrite the mapping; a cluster gone: the same with a cluster pick', async () => {
		const { doc, id } = await deployOnce();
		fake.cluster('cvilnius0000000000aa').pipelines = [];
		script({ actions: [undefined] });
		assert.strictEqual((await vscode.commands.executeCommand<{ kind: string }>(DEPLOY_COMMAND, doc.uri))?.kind, 'notStarted');
		assert.strictEqual(posts().length, 1, 'declined: nothing created');
		assert.match(infos[infos.length - 1], /^Pipeline orders, which orders\.yaml\.cloud\.json maps orders\.yaml to, is no longer on rpc-vilnius\. Create a new pipeline\?$/);

		script({ actions: [CREATE_NEW_PIPELINE_ACTION], inputs: [(o) => o.value] });
		const result = await vscode.commands.executeCommand<{ kind: string; pipelineId?: string }>(DEPLOY_COMMAND, doc.uri);
		assert.strictEqual(result?.kind, 'final', errors.join('\n'));
		assert.strictEqual(asked[0].value, 'orders', 'the old name offered');
		assert.notStrictEqual(result?.pipelineId, id);
		assert.strictEqual(JSON.parse(fs.readFileSync(sidecarFile(), 'utf8')).pipelineId, result?.pipelineId, 'the mapping rewritten');

		fs.writeFileSync(sidecarFile(), JSON.stringify({ clusterId: 'cgone0000000000000zz', pipelineId: 'p-gone', clusterName: 'old-cluster' }));
		script({ actions: [CREATE_NEW_PIPELINE_ACTION], picks: ['byoc-eu'], inputs: ['moved'] });
		const moved = await vscode.commands.executeCommand<{ kind: string; pipelineId?: string }>(DEPLOY_COMMAND, doc.uri);
		assert.strictEqual(moved?.kind, 'final', errors.join('\n'));
		assert.ok(infos.some((m) => m.startsWith('The cluster old-cluster that orders.yaml.cloud.json maps orders.yaml to is gone or no longer offers the pipeline API.')), infos.join('\n'));
		assert.strictEqual(pickedFrom.length, 1, 'a cluster pick');
		assert.deepStrictEqual(JSON.parse(fs.readFileSync(sidecarFile(), 'utf8')), { clusterId: 'cbyoc000000000000bbb', pipelineId: moved?.pipelineId, clusterName: 'byoc-eu', pipelineName: 'moved' });
		assert.strictEqual(confirmed.length, 0, 'no tagged offer when re-creating');
	});

	test('BAD_SIDECAR: a mapping that is not JSON or lacks an id is named as not read; deploying without it replaces it', async () => {
		await connect();
		const doc = await openConfig(configFile);
		fs.writeFileSync(sidecarFile(), '{"clusterId": "c1"}');
		const before = fake.requests.length;
		script({ actions: [undefined] });
		assert.strictEqual((await vscode.commands.executeCommand<{ kind: string }>(DEPLOY_COMMAND, doc.uri))?.kind, 'notStarted');
		assert.strictEqual(errors.length, 1);
		assert.match(errors[0], /^orders\.yaml\.cloud\.json could not be read as a deploy mapping: it has no pipelineId\. Deploy orders\.yaml without it\? orders\.yaml\.cloud\.json is then replaced\.$/);
		assert.deepStrictEqual(errorActions[0], [DEPLOY_WITHOUT_ACTION]);
		assert.ok(fake.requests.slice(before).every((r) => r.method === 'GET'), 'nothing created');

		fs.writeFileSync(sidecarFile(), 'not json {');
		script({ actions: [DEPLOY_WITHOUT_ACTION], picks: ['rpc-vilnius'], inputs: ['orders'] });
		const result = await vscode.commands.executeCommand<{ kind: string; pipelineId?: string }>(DEPLOY_COMMAND, doc.uri);
		assert.strictEqual(result?.kind, 'final', errors.join('\n'));
		assert.match(errors[1], /^orders\.yaml\.cloud\.json could not be read as a deploy mapping: it is not JSON/);
		assert.strictEqual(JSON.parse(fs.readFileSync(sidecarFile(), 'utf8')).pipelineId, result?.pipelineId, 'replaced');
	});

	test('BAD_MAPPING_DEPLOY 48: a mapping that cannot be read and a pipeline tagged with the config: said so, then the tagged pipeline offered as with no mapping', async () => {
		await connect();
		const doc = await openConfig(configFile);
		fake.cluster('cvilnius0000000000aa').pipelines.push({
			id: 'tagged00000000000048', display_name: 'tagged-48', description: '', config_yaml: CONFIG,
			resources: { cpu_shares: '100m', memory_shares: '400M' }, tags: { [CONFIG_TAG]: 'orders.yaml' }, state: 'STATE_STOPPED', sequence: [],
		});
		fs.writeFileSync(sidecarFile(), 'not json {');
		script({ actions: [DEPLOY_WITHOUT_ACTION], picks: ['rpc-vilnius'], confirms: ['Update tagged-48'] });
		const result = await vscode.commands.executeCommand<{ kind: string; pipelineId?: string }>(DEPLOY_COMMAND, doc.uri);
		assert.strictEqual(result?.kind, 'unchanged', errors.join('\n'));
		assert.match(errors[0], /^orders\.yaml\.cloud\.json could not be read as a deploy mapping: it is not JSON/);
		assert.strictEqual(confirmed.length, 1, 'the tagged offer');
		assert.deepStrictEqual(confirmed[0].actions, ['Update tagged-48', CREATE_NEW_ACTION]);
		assert.strictEqual(asked.length, 0, 'no name prompt');
		assert.strictEqual(posts().length + puts().length, 0);
		assert.strictEqual(JSON.parse(fs.readFileSync(sidecarFile(), 'utf8')).pipelineId, 'tagged00000000000048', 'the mapping replaced');
	});

	test('TAGGED: no mapping, the cluster has a pipeline tagged with this file: "Update <name>" or "Create new"; Escape sends nothing; the mapping written either way', async () => {
		await connect();
		const doc = await openConfig(configFile);
		const rel = 'orders.yaml';
		fake.cluster('cvilnius0000000000aa').pipelines.push({
			id: 'tagged00000000000001', display_name: 'from-a-colleague', description: 'theirs', config_yaml: CONFIG,
			resources: { cpu_shares: '100m', memory_shares: '400M' }, tags: { [CONFIG_TAG]: rel }, state: 'STATE_STOPPED', sequence: [],
		});
		const before = fake.requests.length;
		script({ picks: ['rpc-vilnius'], confirms: [undefined] });
		assert.strictEqual((await vscode.commands.executeCommand<{ kind: string }>(DEPLOY_COMMAND, doc.uri))?.kind, 'notStarted');
		assert.deepStrictEqual(confirmed[0].actions, ['Update from-a-colleague', CREATE_NEW_ACTION]);
		assert.ok(confirmed[0].message.includes(`deployed from ${rel}: from-a-colleague`), confirmed[0].message);
		assert.ok(fake.requests.slice(before).every((r) => r.method === 'GET'), 'Escape: nothing sent');
		assert.ok(!fs.existsSync(sidecarFile()));

		// Update: config and size as deployed, so nothing is sent, and the mapping is written.
		script({ picks: ['rpc-vilnius'], confirms: ['Update from-a-colleague'] });
		const unchanged = await vscode.commands.executeCommand<{ kind: string }>(DEPLOY_COMMAND, doc.uri);
		assert.strictEqual(unchanged?.kind, 'unchanged');
		assert.strictEqual(JSON.parse(fs.readFileSync(sidecarFile(), 'utf8')).pipelineId, 'tagged00000000000001');
		assert.strictEqual(asked.length, 0, 'no name prompt');

		// Create new.
		fs.rmSync(sidecarFile());
		script({ picks: ['rpc-vilnius'], confirms: [CREATE_NEW_ACTION], inputs: ['mine'] });
		const created = await vscode.commands.executeCommand<{ kind: string; pipelineId?: string }>(DEPLOY_COMMAND, doc.uri);
		assert.strictEqual(created?.kind, 'final', errors.join('\n'));
		assert.strictEqual(JSON.parse(fs.readFileSync(sidecarFile(), 'utf8')).pipelineId, created?.pipelineId);
		assert.strictEqual(posts().length, 1);
		assert.strictEqual(puts().length, 0);
	});

	test('a valid hand-written mapping naming the same ids is left byte for byte after an unchanged and an updating deploy', async () => {
		const { doc, id } = await deployOnce();
		const handWritten = `{ "pipelineId": "${id}",\n\t"clusterId": "cvilnius0000000000aa" }`;
		fs.writeFileSync(sidecarFile(), handWritten);
		fake.cluster('cvilnius0000000000aa').pipelines[0].display_name = 'renamed-in-the-cloud';
		script({});
		assert.strictEqual((await vscode.commands.executeCommand<{ kind: string }>(DEPLOY_COMMAND, doc.uri))?.kind, 'unchanged');
		assert.strictEqual(fs.readFileSync(sidecarFile(), 'utf8'), handWritten);
		await editConfig(doc, `${CONFIG}# changed\n`);
		script({ confirms: [REPLACE_ACTION] });
		assert.strictEqual((await vscode.commands.executeCommand<{ kind: string }>(DEPLOY_COMMAND, doc.uri))?.kind, 'final', errors.join('\n'));
		assert.strictEqual(puts().length, 1);
		assert.strictEqual(fs.readFileSync(sidecarFile(), 'utf8'), handWritten);
	});

	test('a mapped pipeline of another size: the pick is pre-set to its deployed size, so deploying again keeps it', async () => {
		const { doc } = await deployOnce();
		const p = fake.cluster('cvilnius0000000000aa').pipelines[0];
		p.resources = { cpu_shares: '300m', memory_shares: '1200M' };
		script({});
		assert.strictEqual((await vscode.commands.executeCommand<{ kind: string }>(DEPLOY_COMMAND, doc.uri))?.kind, 'unchanged');
		await editConfig(doc, `${CONFIG}# changed\n`);
		script({ confirms: [REPLACE_ACTION] });
		assert.strictEqual((await vscode.commands.executeCommand<{ kind: string }>(DEPLOY_COMMAND, doc.uri))?.kind, 'final', errors.join('\n'));
		assert.strictEqual(unitsAsked, 1);
		assert.deepStrictEqual(unitsPresets, [{ cpu_shares: '300m', memory_shares: '1200M' }], 'pre-set to the deployed size');
		assert.deepStrictEqual(JSON.parse(puts()[0].body).resources, { cpu_shares: '300m', memory_shares: '1200M' });
	});

	test('no mapping, the cluster\'s pipeline list fails: the tagged check cannot run, so nothing is created', async () => {
		await connect();
		const doc = await openConfig(configFile);
		fake.cluster('cvilnius0000000000aa').pipelinesError = { status: 503, body: { code: 'UNAVAILABLE', message: 'list is down', details: [] } };
		script({ picks: ['rpc-vilnius'], inputs: ['orders'] });
		assert.strictEqual((await vscode.commands.executeCommand<{ kind: string }>(DEPLOY_COMMAND, doc.uri))?.kind, 'notStarted');
		assert.deepStrictEqual(errors, ['Could not check whether rpc-vilnius already has a pipeline deployed from orders.yaml: list is down. Nothing was deployed.']);
		assert.strictEqual(posts().length, 0);
		assert.strictEqual(asked.length, 0, 'no name prompt');
	});

	test('NOT_CONNECTED with a mapping: Connect is offered first; declined, nothing is sent', async () => {
		const doc = await openConfig(configFile);
		fs.writeFileSync(sidecarFile(), JSON.stringify({ clusterId: 'cvilnius0000000000aa', pipelineId: 'p1' }));
		const before = fake.requests.length;
		script({ actions: [undefined] });
		assert.strictEqual((await vscode.commands.executeCommand<{ kind: string }>(DEPLOY_COMMAND, doc.uri))?.kind, 'notStarted');
		assert.deepStrictEqual(infos, [NOT_CONNECTED_MESSAGE]);
		assert.strictEqual(fake.requests.length, before);
	});

	// --- ticket 5.6: variables become secrets ---

	/** A config with variables (PLAIN, DEFAULT, MANY, UNTOUCHED) and the text the Cloud is sent. */
	const VARS = [
		'# brokers: ${BROKER}',
		'input:',
		'  generate:',
		'    interval: ${INTERVAL:5s}',
		'    mapping: |',
		'      root.broker = "${BROKER}"',
		'      root.topic = "${TOPIC:orders}"',
		'      root.opt = "${OPT:}"',
		'      root.kept = "${secrets.X}"',
		'      root.meta = "${!meta("k")}"',
		'output:',
		'  drop: {}',
		'',
	].join('\n');
	const VARS_SENT = [
		'# brokers: ${secrets.BROKER}',
		'input:',
		'  generate:',
		'    interval: ${secrets.INTERVAL:5s}',
		'    mapping: |',
		'      root.broker = "${secrets.BROKER}"',
		'      root.topic = "${secrets.TOPIC:orders}"',
		'      root.opt = "${secrets.OPT:}"',
		'      root.kept = "${secrets.X}"',
		'      root.meta = "${!meta("k")}"',
		'output:',
		'  drop: {}',
		'',
	].join('\n');

	test('ACCEPTANCE 5.6: ${BROKER} and ${TOPIC:orders} reach the fake as ${secrets.BROKER} and ${secrets.TOPIC:orders}; ${!…} and ${secrets.X} as written; the local file byte for byte unchanged', async () => {
		await connect();
		const doc = await openConfig(configFile, VARS);
		const mtime = fs.statSync(configFile).mtimeMs;
		script({ picks: ['rpc-vilnius'], inputs: ['orders'] });
		const result = await vscode.commands.executeCommand<{ kind: string }>(DEPLOY_COMMAND, doc.uri);
		assert.strictEqual(result?.kind, 'final', errors.join('\n'));
		assert.strictEqual(lastCreate()!.config_yaml, VARS_SENT);
		assert.strictEqual(fake.cluster('cvilnius0000000000aa').pipelines[0].config_yaml, VARS_SENT);
		assert.strictEqual(fs.readFileSync(configFile, 'utf8'), VARS, 'the local file is not changed');
		assert.strictEqual(fs.statSync(configFile).mtimeMs, mtime);
		assert.strictEqual(doc.getText(), VARS);
	});

	test('BAD_NAME and ENV_CALL: refused before any prompt or request, one error naming each with its line, one output line each; a dirty config is still saved', async () => {
		await connect();
		const text = [
			'input:',
			'  generate:',
			'    interval: 5s',
			'    mapping: |',
			'      root.t = "${my_token}"',
			'      root.u = "${_X} ${1X}"',
			'      root.k = env("KEY")',
			'output:',
			'  drop: {}',
			'',
		].join('\n');
		const doc = await openConfig(configFile, text);
		// The document may still hold the previous test's text until VS Code reads the file again.
		assert.ok(await waitFor(() => doc.getText() === text, 10_000));
		const dirty = `${text}# unsaved\n`;
		await editConfig(doc, dirty);
		const before = fake.requests.length;
		const outputBefore = api().outputLines().length;
		script({ picks: ['rpc-vilnius'], inputs: ['orders'] });
		const result = await vscode.commands.executeCommand<{ kind: string }>(DEPLOY_COMMAND, doc.uri);
		assert.strictEqual(result?.kind, 'notStarted');
		assert.strictEqual(fake.requests.length, before, 'nothing sent');
		assert.strictEqual(pickedFrom.length + asked.length + unitsAsked, 0, 'nothing asked');
		const problems = [
			'my_token (line 5): a Redpanda Cloud secret name must match ^[A-Z][A-Z0-9_]*$',
			'_X (line 6): a Redpanda Cloud secret name must match ^[A-Z][A-Z0-9_]*$',
			'1X (line 6): a Redpanda Cloud secret name must match ^[A-Z][A-Z0-9_]*$',
			'line 7: env("KEY") reads an environment variable, which Redpanda Cloud pipelines do not have; use "${KEY}"',
		];
		assert.deepStrictEqual(errors, [`orders.yaml can't be deployed to Redpanda Cloud: ${problems.join('; ')}. Nothing was sent.`]);
		const lines = api().outputLines().slice(outputBefore);
		for (const p of problems) {
			assert.strictEqual(lines.filter((l) => l === `  orders.yaml: ${p}`).length, 1, `one output line for ${p}`);
		}
		assert.strictEqual(doc.isDirty, false, 'saved, as Run');
		assert.strictEqual(fs.readFileSync(configFile, 'utf8'), dirty, 'the file as saved, not translated');
	});

	test('EDIT_DURING_PROMPTS 5.6: an edit made while the size pick is open is saved, translated and sent; one refused then sends nothing', async () => {
		await connect();
		const doc = await openConfig(configFile, VARS);
		assert.ok(await waitFor(() => doc.getText() === VARS, 10_000));
		const edited = VARS.replace('drop: {}', 'drop: {} # ${LATE}');
		script({ picks: ['rpc-vilnius'], inputs: ['orders'] });
		duringUnits = () => editConfig(doc, edited);
		const result = await vscode.commands.executeCommand<{ kind: string }>(DEPLOY_COMMAND, doc.uri);
		assert.strictEqual(result?.kind, 'final', errors.join('\n'));
		assert.strictEqual(lastCreate()!.config_yaml, VARS_SENT.replace('drop: {}', 'drop: {} # ${secrets.LATE}'));
		assert.strictEqual(fs.readFileSync(configFile, 'utf8'), edited, 'saved, not translated');

		const refusedText = edited.replace('${LATE}', '${late}');
		script({});
		duringUnits = () => editConfig(doc, refusedText);
		const before = fake.requests.length;
		assert.strictEqual((await vscode.commands.executeCommand<{ kind: string }>(DEPLOY_COMMAND, doc.uri))?.kind, 'notStarted');
		assert.ok(fake.requests.slice(before).every((r) => r.method === 'GET'), 'nothing sent');
		assert.ok(errors.some((e) => e.includes('late (line 12): a Redpanda Cloud secret name must match')), errors.join('\n'));
	});

	test('UNCHANGED 5.6: the deployed config is the translation of the saved file: "nothing changed", no PUT', async () => {
		const { doc } = await deployOnce(VARS);
		assert.strictEqual(fake.cluster('cvilnius0000000000aa').pipelines[0].config_yaml, VARS_SENT);
		script({});
		const result = await vscode.commands.executeCommand<{ kind: string }>(DEPLOY_COMMAND, doc.uri);
		assert.strictEqual(result?.kind, 'unchanged', errors.join('\n'));
		assert.strictEqual(puts().length, 0);
		assert.strictEqual(diffTabs().length, 0);
	});

	test('DIFF 5.6: an update of a running pipeline: the diff\'s right side is the translated text (read-only), and that text is sent', async () => {
		const { doc } = await deployOnce(VARS);
		const changed = VARS.replace('${TOPIC:orders}', '${TOPIC:payments}');
		await editConfig(doc, changed);
		script({ confirms: [undefined] });
		assert.strictEqual((await vscode.commands.executeCommand<{ kind: string }>(DEPLOY_COMMAND, doc.uri))?.kind, 'notStarted');
		const tabs = diffTabs();
		assert.strictEqual(tabs.length, 1);
		const input = tabs[0].input as vscode.TabInputTextDiff;
		assert.strictEqual(input.modified.scheme, DEPLOYED_SCHEME, 'not the file');
		assert.strictEqual((await vscode.workspace.openTextDocument(input.original)).getText(), VARS_SENT);
		assert.strictEqual((await vscode.workspace.openTextDocument(input.modified)).getText(), VARS_SENT.replace('${secrets.TOPIC:orders}', '${secrets.TOPIC:payments}'));
		script({ confirms: [REPLACE_ACTION] });
		assert.strictEqual((await vscode.commands.executeCommand<{ kind: string }>(DEPLOY_COMMAND, doc.uri))?.kind, 'final', errors.join('\n'));
		assert.strictEqual(JSON.parse(puts()[0].body).config_yaml, VARS_SENT.replace('${secrets.TOPIC:orders}', '${secrets.TOPIC:payments}'));
		assert.strictEqual(fs.readFileSync(configFile, 'utf8'), changed, 'the file as saved');
	});

	// --- ticket 5.7: create the missing cloud secrets ---

	const VILNIUS_ID = 'cvilnius0000000000aa';
	const vilnius = () => fake.cluster(VILNIUS_ID);
	const b64 = (v: string) => Buffer.from(v, 'utf8').toString('base64');
	const secretPosts = () => fake.requests.slice(firstRequest).filter((r) => r.method === 'POST' && /\/v1\/secrets$/.test(r.url));
	const secretLists = () => fake.requests.slice(firstRequest).filter((r) => r.method === 'GET' && /\/v1\/secrets\?/.test(r.url));
	const rc = () => vscode.workspace.getConfiguration('redpandaConnect');
	/** A config using `refs` (each a `${…}` body) in its mapping. */
	const usingSecrets = (...refs: string[]) => [
		'input:',
		'  generate:',
		'    interval: 5s',
		'    mapping: |',
		...refs.map((r, i) => `      root.v${i} = "\${${r}}"`),
		'output:',
		'  drop: {}',
		'',
	].join('\n');
	/** Runs `body`, then removes the local values it set (secret storage, `redpandaConnect.env`). */
	async function withLocal(body: () => Promise<void>): Promise<void> {
		try {
			await body();
		} finally {
			await api().secrets!.clear(async () => true);
			await rc().update('secretEnv', undefined, vscode.ConfigurationTarget.Global);
			await rc().update('env', undefined, vscode.ConfigurationTarget.Global);
		}
	}
	/** Connects and opens `orders.yaml` with `text` (waiting for VS Code to read it). */
	async function openForSecrets(text: string): Promise<vscode.TextDocument> {
		await connect();
		const doc = await openConfig(configFile, text);
		assert.ok(await waitFor(() => doc.getText() === text, 10_000));
		return doc;
	}
	const deployNow = async (doc: vscode.TextDocument) => (await vscode.commands.executeCommand<{ kind: string; pipelineId?: string }>(DEPLOY_COMMAND, doc.uri))?.kind;
	const nothingSentSince = (at: number) => fake.requests.slice(at).every((r) => r.method === 'GET' || r.url === '/oauth/token');

	test('ACCEPTANCE 5.7 and KEEP_LOCAL / ADD_MANUAL: BROKER kept from secret storage, TOKEN typed; both created, then the pipeline; no value in a message, a log line or the YAML sent', () => withLocal(async () => {
		assert.ok(await api().secrets!.set(undefined, 'BROKER', SECRET_VALUES.brokerLocal));
		vilnius().secrets = new Map();
		const text = usingSecrets('BROKER', 'TOKEN');
		const doc = await openForSecrets(text);
		const outputBefore = api().outputLines().length;
		const messagesBefore = allMessages.length;
		script({ picks: ['rpc-vilnius'], inputs: ['orders', SECRET_VALUES.tokenTyped], choices: ['Keep the value from secret storage', ADD_NOW_ACTION] });
		assert.strictEqual(await deployNow(doc), 'final', errors.join('\n'));
		assert.deepStrictEqual(questions.map((q) => q.choices), [['Keep the value from secret storage', ENTER_ANOTHER_ACTION], [ADD_NOW_ACTION, STOP_DEPLOY_ACTION]]);
		assert.ok(questions[0].question.includes('BROKER is set in secret storage'), questions[0].question);
		assert.ok(questions[1].question.includes('Add TOKEN now?'), questions[1].question);
		assert.strictEqual(asked[1].password, true, 'the typed value in a password box');
		assert.deepStrictEqual([...vilnius().secrets!], [['BROKER', SECRET_VALUES.brokerLocal], ['TOKEN', SECRET_VALUES.tokenTyped]]);
		assert.deepStrictEqual(secretPosts().map((r) => JSON.parse(r.body)), [
			{ id: 'BROKER', scopes: ['SCOPE_REDPANDA_CONNECT'], secret_data: b64(SECRET_VALUES.brokerLocal) },
			{ id: 'TOKEN', scopes: ['SCOPE_REDPANDA_CONNECT'], secret_data: b64(SECRET_VALUES.tokenTyped) },
		]);
		assert.strictEqual(secretLists().length, 1, 'the list is read once');
		const reqs = fake.requests.slice(firstRequest);
		const pipelineAt = reqs.findIndex((r) => r.method === 'POST' && r.url.endsWith('/v1/redpanda-connect/pipelines'));
		assert.ok(pipelineAt > reqs.indexOf(secretPosts()[1]), 'the pipeline is created after the secrets');
		assert.strictEqual(lastCreate()!.config_yaml, usingSecrets('secrets.BROKER', 'secrets.TOKEN'));
		const shown = JSON.stringify({ output: api().outputLines().slice(outputBefore), messages: allMessages.slice(messagesBefore), asked, yaml: lastCreate() });
		for (const v of [SECRET_VALUES.brokerLocal, SECRET_VALUES.tokenTyped]) {
			assert.ok(!shown.includes(v) && !shown.includes(b64(v)), 'no value in a message, a log line or the YAML sent');
		}
		assert.ok(api().outputLines().slice(outputBefore).includes('Redpanda Cloud: created the secret TOKEN on rpc-vilnius.'));
		assert.strictEqual(api().secrets!.values.get('window', 'TOKEN'), undefined, 'nothing local changes');
		assert.strictEqual(api().secrets!.values.get('window', 'BROKER'), SECRET_VALUES.brokerLocal);
		assert.strictEqual(fs.readFileSync(configFile, 'utf8'), text);
	}));

	test('ALL_PRESENT: every referenced secret on the cluster (the list followed across pages): no question, deployed as 5.6; no reference: the list is not read; the list fails: the API\'s message, nothing sent', async () => {
		const { doc } = await deployOnce(CONFIG);
		assert.strictEqual(secretLists().length, 0, 'no reference: no list');
		fake.secretsPageSize = 1;
		await editConfig(doc, VARS);
		firstRequest = fake.requests.length;
		script({ confirms: [REPLACE_ACTION] });
		assert.strictEqual(await deployNow(doc), 'final', errors.join('\n'));
		assert.strictEqual(questions.length, 0);
		assert.strictEqual(secretLists().length, PRESENT_SECRETS.length, 'one page per secret');
		assert.strictEqual(secretPosts().length, 0);
		assert.strictEqual(JSON.parse(puts()[0].body).config_yaml, VARS_SENT);

		await vscode.commands.executeCommand('workbench.action.closeAllEditors');
		fs.rmSync(sidecarFile());
		const freshText = usingSecrets('BROKER', 'NEW_57');
		const fresh = await openConfig(configFile, freshText);
		assert.ok(await waitFor(() => fresh.getText() === freshText, 10_000));
		fake.failures = [{ when: (r) => r.method === 'GET' && r.url.includes('/v1/secrets'), status: 403, body: { code: 'PERMISSION_DENIED', message: 'you are not authorized to call this endpoint', details: [] } }];
		const before = fake.requests.length;
		errors.length = 0;
		script({ picks: ['rpc-vilnius'], inputs: ['orders'], confirms: [CREATE_NEW_ACTION] });
		assert.strictEqual(await deployNow(fresh), 'failed');
		assert.ok(errors.some((e) => e.startsWith('Could not read the secrets of rpc-vilnius: ') && e.includes('you are not authorized') && e.endsWith('Nothing was sent.')), errors.join('\n'));
		assert.strictEqual(questions.length, 0);
		assert.ok(nothingSentSince(before), 'nothing sent');
	});

	test('CHANGE_LOCAL: "Enter another value…" opens a password box and creates the typed value (the local one unchanged); Escape there or at the question stops; a failed create: the API\'s message, the pipeline not sent', () => withLocal(async () => {
		assert.ok(await api().secrets!.set(undefined, 'BROKER', SECRET_VALUES.brokerLocal));
		vilnius().secrets = new Map();
		const doc = await openForSecrets(usingSecrets('BROKER'));

		let before = fake.requests.length;
		script({ picks: ['rpc-vilnius'], inputs: ['orders', undefined], choices: [ENTER_ANOTHER_ACTION] });
		assert.strictEqual(await deployNow(doc), 'notStarted');
		assert.strictEqual(asked[1]?.password, true);
		assert.ok(nothingSentSince(before), 'Escape in the box: nothing sent');

		before = fake.requests.length;
		script({ picks: ['rpc-vilnius'], inputs: ['orders'], choices: [undefined] });
		assert.strictEqual(await deployNow(doc), 'notStarted');
		assert.ok(nothingSentSince(before), 'Escape at the question: nothing sent');

		before = fake.requests.length;
		fake.failures = [{ when: (r) => r.method === 'POST' && /\/v1\/secrets$/.test(r.url), status: 403, body: { code: 'PERMISSION_DENIED', message: 'not allowed to create secrets', details: [] } }];
		errors.length = 0;
		script({ picks: ['rpc-vilnius'], inputs: ['orders'], choices: ['Keep the value from secret storage'] });
		assert.strictEqual(await deployNow(doc), 'failed');
		assert.ok(errors.some((e) => e.startsWith('Could not create the secret BROKER on rpc-vilnius: ') && e.includes('not allowed to create secrets') && e.endsWith('The pipeline was not sent.')), errors.join('\n'));
		assert.ok(fake.requests.slice(before).every((r) => !r.url.endsWith('/v1/redpanda-connect/pipelines') || r.method === 'GET'), 'the pipeline not sent');
		assert.deepStrictEqual([...vilnius().secrets!], []);

		script({ picks: ['rpc-vilnius'], inputs: ['orders', SECRET_VALUES.brokerTyped], choices: [ENTER_ANOTHER_ACTION] });
		assert.strictEqual(await deployNow(doc), 'final', errors.join('\n'));
		assert.deepStrictEqual([...vilnius().secrets!], [['BROKER', SECRET_VALUES.brokerTyped]]);
		assert.strictEqual(api().secrets!.values.get('window', 'BROKER'), SECRET_VALUES.brokerLocal, 'the local value unchanged');
	}));

	test('ADD_MANUAL: no local value: "Add it now?"; No, Escape at the question or in the box stops with nothing sent; a later No keeps the secrets already created and sends no pipeline', async () => {
		vilnius().secrets = new Map();
		const doc = await openForSecrets(usingSecrets('TOKEN', 'OTHER_57'));
		for (const [answer, typed] of [[STOP_DEPLOY_ACTION, []], [undefined, []], [ADD_NOW_ACTION, [undefined]]] as const) {
			const before = fake.requests.length;
			script({ picks: ['rpc-vilnius'], inputs: ['orders', ...typed], choices: [answer] });
			assert.strictEqual(await deployNow(doc), 'notStarted', String(answer));
			assert.strictEqual(questions.length, 1);
			assert.ok(nothingSentSince(before), `${String(answer)}: nothing sent`);
		}
		script({ picks: ['rpc-vilnius'], inputs: ['orders', SECRET_VALUES.tokenTyped], choices: [ADD_NOW_ACTION, STOP_DEPLOY_ACTION] });
		assert.strictEqual(await deployNow(doc), 'notStarted');
		assert.deepStrictEqual([...vilnius().secrets!], [['TOKEN', SECRET_VALUES.tokenTyped]], 'the first stays');
		assert.strictEqual(posts().length, 0, 'no pipeline');
		assert.ok(!fs.existsSync(sidecarFile()));

		script({ picks: ['rpc-vilnius'], inputs: ['orders', SECRET_VALUES.otherTyped], choices: [ADD_NOW_ACTION] });
		assert.strictEqual(await deployNow(doc), 'final', errors.join('\n'));
		assert.strictEqual(questions.length, 1, 'only the one still missing');
		assert.ok(questions[0].question.includes('OTHER_57'));
		assert.deepStrictEqual([...vilnius().secrets!], [['TOKEN', SECRET_VALUES.tokenTyped], ['OTHER_57', SECRET_VALUES.otherTyped]]);
	});

	test('SECRETS_REF / SAME_SECRET / SECRETS_PRESENT 48: a written ${secrets.TOKEN_48} is asked for as a translated one, once with ${TOKEN_48}, its default optional; sent as written; present: nothing asked', async () => {
		vilnius().secrets = new Map();
		const text = usingSecrets('secrets.TOKEN_48', 'TOKEN_48', 'secrets.OPT_48:x');
		const doc = await openForSecrets(text);
		script({ picks: ['rpc-vilnius'], inputs: ['orders', SECRET_VALUES.tokenTyped], choices: [ADD_NOW_ACTION] });
		assert.strictEqual(await deployNow(doc), 'final', errors.join('\n'));
		assert.strictEqual(questions.length, 1, 'TOKEN_48 asked once; OPT_48 has a default and no local value');
		assert.ok(questions[0].question.includes('has no secret TOKEN_48') && questions[0].question.includes('Add TOKEN_48 now?'), questions[0].question);
		assert.deepStrictEqual([...vilnius().secrets!], [['TOKEN_48', SECRET_VALUES.tokenTyped]]);
		assert.strictEqual(lastCreate()!.config_yaml, usingSecrets('secrets.TOKEN_48', 'secrets.TOKEN_48', 'secrets.OPT_48:x'), 'the written reference as written');

		const only = usingSecrets('secrets.TOKEN_48');
		await editConfig(doc, only);
		script({ confirms: [REPLACE_ACTION] });
		assert.strictEqual(await deployNow(doc), 'final', errors.join('\n'));
		assert.strictEqual(questions.length, 0, 'present: nothing asked');
		assert.strictEqual(secretPosts().length, 1, 'nothing more created');
		assert.strictEqual(JSON.parse(puts()[0].body).config_yaml, only);
	});

	test('SECRETS_REF 48 with a local value: a written ${secrets.BROKER} is offered the local BROKER as ${BROKER} is (keep or enter another)', () => withLocal(async () => {
		assert.ok(await api().secrets!.set(undefined, 'BROKER', SECRET_VALUES.brokerLocal));
		vilnius().secrets = new Map();
		const doc = await openForSecrets(usingSecrets('secrets.BROKER'));
		script({ picks: ['rpc-vilnius'], inputs: ['orders'], choices: ['Keep the value from secret storage'] });
		assert.strictEqual(await deployNow(doc), 'final', errors.join('\n'));
		assert.deepStrictEqual(questions.map((q) => q.choices), [['Keep the value from secret storage', ENTER_ANOTHER_ACTION]]);
		assert.ok(questions[0].question.includes('BROKER is set in secret storage'), questions[0].question);
		assert.deepStrictEqual([...vilnius().secrets!], [['BROKER', SECRET_VALUES.brokerLocal]]);
		assert.strictEqual(lastCreate()!.config_yaml, usingSecrets('secrets.BROKER'));
	}));

	test('SECRETS_BAD / NESTED 48: ${secrets.my_x}, ${secrets.A.B} and ${A_48:${B_48}} are refused with their lines before any prompt; nothing sent', async () => {
		vilnius().secrets = new Map();
		const doc = await openForSecrets(usingSecrets('secrets.my_x', 'secrets.A.B', 'A_48:${B_48}'));
		const before = fake.requests.length;
		script({ picks: ['rpc-vilnius'], inputs: ['orders'] });
		assert.strictEqual(await deployNow(doc), 'notStarted');
		assert.strictEqual(fake.requests.length, before, 'nothing sent');
		assert.strictEqual(pickedFrom.length + asked.length + unitsAsked + questions.length, 0, 'nothing asked');
		assert.deepStrictEqual(errors, [`orders.yaml can't be deployed to Redpanda Cloud: ${[
			'secrets.my_x (line 5): my_x, the secret name, must match ^[A-Z][A-Z0-9_]*$',
			'secrets.A.B (line 6): A.B, the secret name, must match ^[A-Z][A-Z0-9_]*$',
			'line 7: ${A_48:${B_48}} has a reference in its default, which is never expanded (a default is literal text); use a default without ${…}',
		].join('; ')}. Nothing was sent.`]);
	});

	test('ENV_COMMENT 48: env( only in a # comment is not refused: deployed', async () => {
		const { doc } = await deployOnce(CONFIG.replace('root.n = 1', 'root.n = 1 # not env("KEY")').replace('output:', '# env(this.name)\noutput:'));
		assert.strictEqual(errors.length, 0, errors.join('\n'));
		assert.ok(String(lastCreate()!.config_yaml).includes('# not env("KEY")'));
		assert.strictEqual(doc.isDirty, false);
	});

	test('DEFAULT_NONE and DEFAULT_LOCAL: ${TOPIC:orders} with no local value: nothing asked or created; with one (redpandaConnect.env): keep, change or "Don\'t create it"; before the UNCHANGED comparison', () => withLocal(async () => {
		const doc = await openForSecrets(usingSecrets('TOPIC:orders'));
		script({ picks: ['rpc-vilnius'], inputs: ['orders'] });
		assert.strictEqual(await deployNow(doc), 'final', errors.join('\n'));
		assert.strictEqual(questions.length, 0);
		assert.strictEqual(secretLists().length, 1);
		assert.strictEqual(secretPosts().length, 0);

		await rc().update('env', { TOPIC: SECRET_VALUES.topicLocal }, vscode.ConfigurationTarget.Global);
		const keep = 'Keep the value from redpandaConnect.env (user settings)';
		let before = fake.requests.length;
		script({ choices: [undefined] });
		assert.strictEqual(await deployNow(doc), 'notStarted');
		assert.deepStrictEqual(questions[0].choices, [keep, ENTER_ANOTHER_ACTION, USE_DEFAULT_ACTION]);
		assert.ok(nothingSentSince(before), 'Escape: nothing sent');

		script({ choices: [USE_DEFAULT_ACTION] });
		assert.strictEqual(await deployNow(doc), 'unchanged', errors.join('\n'));
		assert.strictEqual(secretPosts().length, 0, 'not created');

		script({ choices: [ENTER_ANOTHER_ACTION], inputs: [SECRET_VALUES.topicTyped] });
		assert.strictEqual(await deployNow(doc), 'unchanged', errors.join('\n'));
		assert.strictEqual(asked[0]?.password, true);
		assert.strictEqual(vilnius().secrets!.get('TOPIC'), SECRET_VALUES.topicTyped, 'the typed value created');
		assert.deepStrictEqual(rc().get('env'), { TOPIC: SECRET_VALUES.topicLocal }, 'the local value unchanged');
		vilnius().secrets!.delete('TOPIC');

		before = fake.requests.length;
		script({ choices: [keep] });
		assert.strictEqual(await deployNow(doc), 'unchanged', errors.join('\n'));
		assert.deepStrictEqual([...vilnius().secrets!].filter(([n]) => n === 'TOPIC'), [['TOPIC', SECRET_VALUES.topicLocal]]);
		assert.ok(fake.requests.slice(before).every((r) => r.method !== 'PUT'), 'the pipeline unchanged');
	}));

	test('EMPTY_LOCAL: an empty local value is no local value: a required secret gets "Add it now?", a defaulted one is not asked', () => withLocal(async () => {
		vilnius().secrets = new Map();
		await rc().update('env', { X: '', Y_57: '' }, vscode.ConfigurationTarget.Global);
		const doc = await openForSecrets(usingSecrets('X', 'Y_57:d'));
		const before = fake.requests.length;
		script({ picks: ['rpc-vilnius'], inputs: ['orders'], choices: [STOP_DEPLOY_ACTION] });
		assert.strictEqual(await deployNow(doc), 'notStarted');
		assert.strictEqual(questions.length, 1, 'Y_57 (with a default) is not asked');
		assert.deepStrictEqual(questions[0].choices, [ADD_NOW_ACTION, STOP_DEPLOY_ACTION]);
		assert.ok(questions[0].question.includes('Add X now?'), questions[0].question);
		assert.ok(nothingSentSince(before), 'nothing sent, no empty secret_data');
	}));

	test('DECLINED_RESTART: secrets created, then "Replace and restart" declined: says they stay and the pipeline was not updated', async () => {
		const { doc } = await deployOnce(CONFIG);
		await editConfig(doc, usingSecrets('NEWSEC_57'));
		script({ confirms: [undefined], choices: [ADD_NOW_ACTION], inputs: [SECRET_VALUES.declineTyped] });
		const outputBefore = api().outputLines().length;
		assert.strictEqual(await deployNow(doc), 'notStarted');
		const kept = 'Created NEWSEC_57 on rpc-vilnius; they stay. The pipeline was not updated.';
		assert.ok(infos.includes(kept), infos.join('\n'));
		assert.ok(api().outputLines().slice(outputBefore).includes(`Redpanda Cloud: ${kept}`));
		assert.strictEqual(vilnius().secrets!.get('NEWSEC_57'), SECRET_VALUES.declineTyped);
		assert.strictEqual(puts().length, 0, 'not updated');
	});

	test('CONFLICT: a secret created by someone else meanwhile (409) counts as existing and is not changed; the deploy goes on', async () => {
		vilnius().secrets = new Map();
		const doc = await openForSecrets(usingSecrets('BROKER'));
		fake.failures = [{
			// Never answers: it only creates the secret just before the deploy's POST reaches the route.
			when: (r) => {
				if (r.method === 'POST' && /\/v1\/secrets$/.test(r.url)) {
					vilnius().secrets!.set('BROKER', 'tok-57-theirs');
				}
				return false;
			},
			status: 500, body: {},
		}];
		const outputBefore = api().outputLines().length;
		script({ picks: ['rpc-vilnius'], inputs: ['orders', SECRET_VALUES.brokerTyped], choices: [ADD_NOW_ACTION] });
		assert.strictEqual(await deployNow(doc), 'final', errors.join('\n'));
		assert.strictEqual(vilnius().secrets!.get('BROKER'), 'tok-57-theirs', 'not changed');
		assert.ok(api().outputLines().slice(outputBefore).some((l) => l.includes('the secret BROKER already exists on rpc-vilnius')));
		assert.strictEqual(posts().length, 1);
	});

	test('MASK_SENT (bug 44): only sent values are masked: NOT_SENT shows as is; KEPT and TYPED masked with their base64 once sent, when an API error echoes them (ECHO); a short sent value masked in the API\'s text only (SHORT)', () => withLocal(async () => {
		const notSent = 'kafka-topic-44';
		const short = 'Q9Z';
		const { keptLocal44: kept, typed44: typed } = SECRET_VALUES;
		const mask = CREDENTIAL_MASK;
		vilnius().secrets = new Map();
		await rc().update('env', { A_44: notSent }, vscode.ConfigurationTarget.Global);
		assert.ok(await api().secrets!.set(undefined, 'B_44', kept));
		const doc = await openForSecrets(usingSecrets('A_44:dflt', 'B_44', 'C_44'));
		const keepStorage = 'Keep the value from secret storage';
		const deploy = async () => (await vscode.commands.executeCommand<{ kind: string; message?: string }>(DEPLOY_COMMAND, doc.uri))!;
		/** The errors, the messages and questions since `messagesAt`, the output lines since `outputAt` and the result, as one text. */
		const shownSince = (outputAt: number, messagesAt: number, result: { message?: string }) => JSON.stringify({
			errors, messages: allMessages.slice(messagesAt), output: api().outputLines().slice(outputAt), message: result.message,
		});
		const secretCreate = (r: { method: string; url: string }) => r.method === 'POST' && /\/v1\/secrets$/.test(r.url);

		// ECHO on the secret's create: B_44 kept (A_44 not created), the error body echoes its value and base64.
		fake.failures = [{ when: secretCreate, status: 400, body: { code: 'INVALID_ARGUMENT', message: `secret_data ${b64(kept)} (${kept}) is not allowed`, details: [] } }];
		let outputAt = api().outputLines().length;
		let messagesAt = allMessages.length;
		errors.length = 0;
		script({ picks: ['rpc-vilnius'], inputs: [notSent], choices: [USE_DEFAULT_ACTION, keepStorage] });
		let result = await deploy();
		assert.strictEqual(result.kind, 'failed', errors.join('\n'));
		let shown = shownSince(outputAt, messagesAt, result);
		assert.ok(!shown.includes(kept) && !shown.includes(b64(kept)), shown);
		assert.ok(errors.some((e) => e.startsWith('Could not create the secret B_44 on rpc-vilnius: ') && e.includes(`secret_data ${mask} (${mask}) is not allowed`)), errors.join('\n'));
		assert.ok(api().outputLines().slice(outputAt).some((l) => l.includes(`could not create the secret B_44 on rpc-vilnius: secret_data ${mask} (${mask})`)), 'the output channel masked');
		assert.ok(result.message?.includes(`secret_data ${mask} (${mask})`), result.message);
		assert.strictEqual(posts().length, 0, 'the deploy stops');

		// ECHO on the pipeline's create, after B_44 (kept) and C_44 (typed) were created; NOT_SENT: A_44's local value is the pipeline name, shown as is.
		fake.failures = [{
			when: (r) => r.method === 'POST' && r.url.endsWith('/v1/redpanda-connect/pipelines'), status: 500,
			body: { code: 'INTERNAL', message: `boom ${kept} ${b64(kept)} ${typed} ${b64(typed)}`, details: [] },
		}];
		outputAt = api().outputLines().length;
		messagesAt = allMessages.length;
		errors.length = 0;
		script({ picks: ['rpc-vilnius'], inputs: [notSent, typed], choices: [USE_DEFAULT_ACTION, keepStorage, ADD_NOW_ACTION] });
		result = await deploy();
		assert.strictEqual(result.kind, 'failed', errors.join('\n'));
		assert.deepStrictEqual([...vilnius().secrets!], [['B_44', kept], ['C_44', typed]], 'A_44 not created');
		shown = shownSince(outputAt, messagesAt, result);
		for (const v of [kept, typed]) {
			assert.ok(!shown.includes(v) && !shown.includes(b64(v)), shown);
		}
		// Bug 45: the secrets created before the failed create are named.
		const failed = `Deploying orders.yaml as ${notSent} on rpc-vilnius failed: boom ${mask} ${mask} ${mask} ${mask}. Created B_44, C_44 on rpc-vilnius; they stay.`;
		assert.ok(errors.includes(failed), errors.join('\n'));
		assert.ok(api().outputLines().slice(outputAt).includes(`Redpanda Cloud: ${failed}`), 'the output channel: the name as is, the values masked');
		assert.strictEqual(result.message, `boom ${mask} ${mask} ${mask} ${mask}`);

		// SHORT: a 3-character typed value echoed by the API: masked in the API's text; the secret's name, holding the same characters, as is.
		await editConfig(doc, usingSecrets('Q9Z_44'));
		fake.failures = [{ when: secretCreate, status: 400, body: { code: 'INVALID_ARGUMENT', message: `value ${short} is too short`, details: [] } }];
		outputAt = api().outputLines().length;
		errors.length = 0;
		script({ picks: ['rpc-vilnius'], inputs: ['orders', short], choices: [ADD_NOW_ACTION] });
		result = await deploy();
		assert.strictEqual(result.kind, 'failed', errors.join('\n'));
		assert.ok(errors.includes(`Could not create the secret Q9Z_44 on rpc-vilnius: value ${mask} is too short. The pipeline was not sent.`), errors.join('\n'));
		assert.ok(api().outputLines().slice(outputAt).includes(`Redpanda Cloud: could not create the secret Q9Z_44 on rpc-vilnius: value ${mask} is too short`), 'the output channel');
		assert.strictEqual(result.message, `could not create the secret Q9Z_44: value ${mask} is too short`);
		assert.ok(!vilnius().secrets!.has('Q9Z_44'));
	}));

	// --- ticket 5.4: start, stop and delete a pipeline ---

	const VILNIUS = 'cvilnius0000000000aa';
	const pipelineRow = (name: string) => items().find((i) => i.node.kind === 'pipeline' && i.label === name);
	/** The starts, stops and deletes since this test began. */
	const lifecycle = () => fake.requests.slice(firstRequest)
		.filter((r) => r.method === 'DELETE' || (r.method === 'PUT' && /\/(start|stop)$/.test(r.url)))
		.map((r) => `${r.method} ${r.url}`);
	const pipelineUrl = (id: string) => `/dp/${VILNIUS}/v1/redpanda-connect/pipelines/${id}`;
	type ActionResult = { kind: string; state?: string; error?: string; alreadyGone?: boolean; mappings?: string[]; pipelineId?: string };
	const run = (command: string, node?: CloudItem['node']) => vscode.commands.executeCommand<ActionResult>(command, node);

	function seed(id: string, name: string, state: string, extra: Partial<FakePipeline> = {}): FakePipeline {
		const p: FakePipeline = {
			id, display_name: name, description: '', config_yaml: CONFIG, resources: { cpu_shares: '100m', memory_shares: '400M' }, tags: {}, state, sequence: [], ...extra,
		};
		fake.cluster(VILNIUS).pipelines.push(p);
		return p;
	}

	async function showPipelines(): Promise<void> {
		await connect();
		await cloud().refresh({ kind: 'cluster', id: VILNIUS });
	}

	/** The commands a pipeline row with `contextValue` offers, per package.json's `view/item/context` regexes. */
	function offers(contextValue: string): string[] {
		const pkg = vscode.extensions.getExtension(EXTENSION_ID)!.packageJSON as { contributes: { menus: Record<string, { command: string; when?: string }[]> } };
		const out = new Set<string>();
		for (const m of pkg.contributes.menus['view/item/context']) {
			const regex = /viewItem =~ \/(.+)\/$/.exec(m.when ?? '');
			if ([START_COMMAND, STOP_COMMAND, DELETE_COMMAND].includes(m.command) && regex && new RegExp(regex[1]).test(contextValue)) {
				out.add(m.command);
			}
		}
		return [START_COMMAND, STOP_COMMAND, DELETE_COMMAND].filter((c) => out.has(c));
	}

	test('package.json: Start, Stop and Delete pipeline… in the palette when connected, inline and in the row\'s menu by state (Delete last)', () => {
		const pkg = vscode.extensions.getExtension(EXTENSION_ID)!.packageJSON as {
			contributes: { commands: { command: string; title: string }[]; menus: Record<string, { command: string; when?: string; group?: string }[]> };
		};
		assert.deepStrictEqual([START_COMMAND, STOP_COMMAND, DELETE_COMMAND].map((c) => pkg.contributes.commands.find((x) => x.command === c)?.title),
			['Start pipeline', 'Stop pipeline', 'Delete pipeline…']);
		for (const c of [START_COMMAND, STOP_COMMAND, DELETE_COMMAND]) {
			assert.strictEqual(pkg.contributes.menus.commandPalette.find((m) => m.command === c)?.when, 'redpandaConnect.cloud.connected');
			const groups = pkg.contributes.menus['view/item/context'].filter((m) => m.command === c).map((m) => m.group?.split('@')[0]);
			assert.deepStrictEqual(groups, ['inline', c === DELETE_COMMAND ? '9_delete' : '1_actions']);
		}
		assert.deepStrictEqual(offers('cloudPipeline state-stopping'), [DELETE_COMMAND], 'not "stopped"');
		assert.deepStrictEqual(offers('cloudCluster'), []);
	});

	test('STATES and ERROR_ROW: each state its own label, icon and actions; an unknown state by its raw name, Delete only; Error with its reason or none', async () => {
		seed('p00000000000000start', 'starting', 'STATE_STARTING');
		seed('p0000000000000000run', 'running', 'STATE_RUNNING');
		seed('p0000000000000stopng', 'stopping', 'STATE_STOPPING');
		seed('p000000000000stopped', 'stopped', 'STATE_STOPPED');
		seed('p00000000000complete', 'completed', 'STATE_COMPLETED');
		seed('p000000000000errwhy', 'error-why', 'STATE_ERROR', { status: { error: 'out of memory' } });
		seed('p00000000000errnowhy', 'error-none', 'STATE_ERROR');
		seed('p000000000000paused', 'paused', 'STATE_PAUSED');
		await showPipelines();
		const rows = items().filter((i) => i.node.kind === 'pipeline').map((i) => [i.label, i.description, i.icon, i.contextValue, offers(i.contextValue)]);
		assert.deepStrictEqual(rows, [
			['starting', 'Starting', 'sync~spin', 'cloudPipeline state-starting', [STOP_COMMAND, DELETE_COMMAND]],
			['running', 'Running', 'pass', 'cloudPipeline state-running', [STOP_COMMAND, DELETE_COMMAND]],
			['stopping', 'Stopping', 'loading~spin', 'cloudPipeline state-stopping', [DELETE_COMMAND]],
			['stopped', 'Stopped', 'circle-slash', 'cloudPipeline state-stopped', [START_COMMAND, DELETE_COMMAND]],
			['completed', 'Completed', 'check', 'cloudPipeline state-completed', [START_COMMAND, DELETE_COMMAND]],
			['error-why', 'Error (out of memory)', 'error', 'cloudPipeline state-error', [START_COMMAND, DELETE_COMMAND]],
			['error-none', `Error (${NO_REASON})`, 'error', 'cloudPipeline state-error', [START_COMMAND, DELETE_COMMAND]],
			['paused', 'STATE_PAUSED', 'circle-large-outline', 'cloudPipeline state-unknown', [DELETE_COMMAND]],
		]);
		const icons = ['starting', 'stopping', 'completed', 'paused'].map((n) => pipelineRow(n)!.icon);
		assert.strictEqual(new Set(icons).size, icons.length, `each its own icon: ${icons.join(', ')}`);
		assert.ok(pipelineRow('error-why')!.tooltip.includes('Error (out of memory)'), pipelineRow('error-why')!.tooltip);
		assert.ok(pipelineRow('error-none')!.tooltip.includes(`Error (${NO_REASON})`));
	});

	test('ACCEPTANCE: a running pipeline stopped, started and deleted from its row: PUT …/stop, PUT …/start and one DELETE for that id, in that order; the row ends gone', async () => {
		const id = 'p0000000000000orders';
		seed(id, 'orders', 'STATE_RUNNING');
		await showPipelines();
		const stopped = await run(STOP_COMMAND, pipelineRow('orders')!.node);
		assert.strictEqual(stopped?.kind, 'final', errors.join('\n'));
		assert.strictEqual(stopped?.state, 'STATE_STOPPED');
		assert.deepStrictEqual(progressTitles.slice(-1), ['Stopping orders on rpc-vilnius']);
		assert.ok(progressReports.includes('Stopping…'), progressReports.join(', '));
		assert.deepStrictEqual(infos.slice(-1), ['Pipeline orders on rpc-vilnius is stopped.']);
		assert.strictEqual(pipelineRow('orders')!.description, 'Stopped');
		assert.deepStrictEqual(offers(pipelineRow('orders')!.contextValue), [START_COMMAND, DELETE_COMMAND], 'the row offers Start');

		const started = await run(START_COMMAND, pipelineRow('orders')!.node);
		assert.strictEqual(started?.kind, 'final', errors.join('\n'));
		assert.strictEqual(started?.state, 'STATE_RUNNING');
		assert.ok(progressReports.includes('Starting…'));
		assert.deepStrictEqual(infos.slice(-1), ['Pipeline orders on rpc-vilnius is running.']);
		assert.strictEqual(pipelineRow('orders')!.description, 'Running');

		script({ confirms: [DELETE_ACTION] });
		const deleted = await run(DELETE_COMMAND, pipelineRow('orders')!.node);
		assert.strictEqual(deleted?.kind, 'deleted', errors.join('\n'));
		assert.strictEqual(deleted?.alreadyGone, false);
		assert.deepStrictEqual(confirmed, [{ message: 'Delete orders on rpc-vilnius? This cannot be undone.', actions: [DELETE_ACTION] }]);
		assert.deepStrictEqual(lifecycle(), [`PUT ${pipelineUrl(id)}/stop`, `PUT ${pipelineUrl(id)}/start`, `DELETE ${pipelineUrl(id)}`]);
		const afterDelete = fake.requests.slice(fake.requests.findIndex((r) => r.method === 'DELETE' && r.url === pipelineUrl(id)));
		assert.ok(afterDelete.some((r) => r.method === 'GET' && r.url === pipelineUrl(id)), 'followed until a GET answers 404');
		assert.strictEqual(pipelineRow('orders'), undefined, 'the row is gone');
		assert.deepStrictEqual(infos.slice(-1), ['Deleted pipeline orders on rpc-vilnius.']);
		assert.strictEqual(fake.cluster(VILNIUS).pipelines.length, 0);
		assert.strictEqual(errors.length, 0, errors.join('\n'));
	});

	test('STOP failing: the API\'s message; the cluster\'s pipelines read again', async () => {
		seed('p0000000000000orders', 'orders', 'STATE_RUNNING');
		await showPipelines();
		fake.failures = [{ when: (r) => r.method === 'PUT' && r.url.endsWith('/stop'), status: 503, body: { code: 'UNAVAILABLE', message: 'stop is down', details: [] } }];
		const at = fake.requests.length;
		const result = await run(STOP_COMMAND, pipelineRow('orders')!.node);
		assert.strictEqual(result?.kind, 'failed');
		assert.deepStrictEqual(errors, ['Could not stop pipeline orders on rpc-vilnius: stop is down']);
		assert.deepStrictEqual(fake.requests.slice(at).map((r) => `${r.method} ${r.url.replace(/\?.*$/, '')}`),
			[`GET ${pipelineUrl('p0000000000000orders')}`, `PUT ${pipelineUrl('p0000000000000orders')}/stop`, `GET /dp/${VILNIUS}/v1/redpanda-connect/pipelines`],
			'read first, then the row re-read');
		assert.strictEqual(pipelineRow('orders')!.description, 'Running');
	});

	test('STOP accepted, its state unreadable: "Stopped …, but its state could not be read"; a 401 while following offers Connect', async () => {
		const id = 'p0000000000000orders';
		seed(id, 'orders', 'STATE_RUNNING');
		await showPipelines();
		const stopSent = () => fake.requests.slice(firstRequest).some((r) => r.method === 'PUT' && r.url === `${pipelineUrl(id)}/stop`);
		fake.failures = [{
			when: (r) => r.method === 'GET' && r.url === pipelineUrl(id) && stopSent(),
			status: 401, body: { code: 'UNAUTHENTICATED', message: 'token is expired or revoked', details: [] }, times: 100,
		}];
		script({ actions: [undefined] });
		const result = await run(STOP_COMMAND, pipelineRow('orders')!.node);
		assert.strictEqual(result?.kind, 'failed');
		assert.strictEqual(errors.length, 1, errors.join('\n'));
		assert.match(errors[0], /^Stopped pipeline orders on rpc-vilnius, but its state could not be read: /);
		assert.ok(!errors[0].includes('Could not stop'), errors[0]);
		assert.deepStrictEqual(errorActions[0], [CONNECT_ACTION]);
	});

	test('STALE state: a row cached as Stopped while the cluster has it in Error: the state is read first and followed from Error', async () => {
		const p = seed('p0000000000000orders', 'orders', 'STATE_STOPPED');
		await showPipelines();
		p.state = 'STATE_ERROR';
		// The start's answer still in Error: from the fresh state it is not final until it changes.
		fake.startSequence = [{ state: 'STATE_ERROR' }, { state: 'STATE_STARTING' }, { state: 'STATE_RUNNING' }];
		assert.strictEqual(pipelineRow('orders')!.description, 'Stopped');
		const result = await run(START_COMMAND, pipelineRow('orders')!.node);
		assert.strictEqual(result?.kind, 'final', errors.join('\n'));
		assert.strictEqual(result?.state, 'STATE_RUNNING');
		assert.deepStrictEqual(errors, []);
	});

	test('START: progress until Running or Error; Error with the cluster\'s reason or "the cluster gave no reason"', async () => {
		seed('p0000000000000orders', 'orders', 'STATE_STOPPED');
		await showPipelines();
		fake.startSequence = [{ state: 'STATE_STARTING' }, { state: 'STATE_STARTING' }, { state: 'STATE_ERROR', error: 'bad input' }];
		const first = await run(START_COMMAND, pipelineRow('orders')!.node);
		assert.strictEqual(first?.state, 'STATE_ERROR');
		assert.strictEqual(first?.error, 'bad input');
		assert.deepStrictEqual(errors, ['Pipeline orders on rpc-vilnius is in Error: bad input.']);
		assert.strictEqual(pipelineRow('orders')!.description, 'Error (bad input)');
		fake.startSequence = [{ state: 'STATE_STARTING' }, { state: 'STATE_ERROR' }];
		const second = await run(START_COMMAND, pipelineRow('orders')!.node);
		assert.strictEqual(second?.state, 'STATE_ERROR');
		assert.strictEqual(errors[1], `Pipeline orders on rpc-vilnius is in Error: ${NO_REASON}.`);
		assert.strictEqual(pipelineRow('orders')!.description, `Error (${NO_REASON})`);
		assert.strictEqual(lifecycle().length, 2);
	});

	test('ERROR_NOTIFICATION (ticket 6.5): an update and a start that end in Error offer Set up log access… (no access set); a cluster without a Kafka address offers nothing', async () => {
		const { doc } = await deployOnce();
		fake.restartSequence = [{ state: 'STATE_RUNNING' }, { state: 'STATE_STARTING' }, { state: 'STATE_ERROR', error: 'bad update' }];
		await editConfig(doc, `${CONFIG}# changed\n`);
		script({ confirms: [REPLACE_ACTION] });
		const updated = await vscode.commands.executeCommand<{ kind: string; state?: string }>(DEPLOY_COMMAND, doc.uri);
		assert.strictEqual(updated?.state, 'STATE_ERROR', errors.join('\n'));
		assert.deepStrictEqual(errors, ['Pipeline orders on rpc-vilnius is in Error: bad update.']);
		assert.deepStrictEqual(errorActions, [[SET_UP_LOG_ACCESS_ACTION]], 'the update\'s Error');
		errors.length = 0;
		errorActions.length = 0;
		seed('p0000000000000start', 'to-start', 'STATE_STOPPED');
		fake.cluster('cbyoc000000000000bbb').pipelines.push({
			id: 'p00000000000000byoc', display_name: 'on-byoc', description: '', config_yaml: CONFIG, resources: { cpu_shares: '100m', memory_shares: '400M' }, tags: {}, state: 'STATE_STOPPED', sequence: [],
		});
		await cloud().refresh({ kind: 'cluster', id: VILNIUS });
		await cloud().refresh({ kind: 'cluster', id: 'cbyoc000000000000bbb' });
		fake.startSequence = [{ state: 'STATE_STARTING' }, { state: 'STATE_ERROR', error: 'bad input' }];
		assert.strictEqual((await run(START_COMMAND, pipelineRow('to-start')!.node))?.state, 'STATE_ERROR');
		fake.startSequence = [{ state: 'STATE_STARTING' }, { state: 'STATE_ERROR', error: 'bad input' }];
		assert.strictEqual((await run(START_COMMAND, pipelineRow('on-byoc')!.node))?.state, 'STATE_ERROR');
		assert.deepStrictEqual(errors, ['Pipeline to-start on rpc-vilnius is in Error: bad input.', 'Pipeline on-byoc on byoc-eu is in Error: bad input.']);
		assert.deepStrictEqual(errorActions, [[SET_UP_LOG_ACCESS_ACTION], []], 'the start\'s Error; none without a Kafka address');
	});

	test('DELETE: Cancel sends nothing; already gone (404): the row removed, said so', async () => {
		const id = 'p0000000000000orders';
		seed(id, 'orders', 'STATE_STOPPED');
		await showPipelines();
		script({ confirms: [undefined] });
		assert.strictEqual((await run(DELETE_COMMAND, pipelineRow('orders')!.node))?.kind, 'notStarted');
		assert.deepStrictEqual(lifecycle(), [], 'nothing sent');
		assert.ok(pipelineRow('orders'));
		fake.cluster(VILNIUS).pipelines = [];
		script({ confirms: [DELETE_ACTION] });
		const gone = await run(DELETE_COMMAND, pipelineRow('orders')!.node);
		assert.strictEqual(gone?.kind, 'deleted');
		assert.strictEqual(gone?.alreadyGone, true);
		assert.deepStrictEqual(infos.slice(-1), ['Pipeline orders was already gone from rpc-vilnius; it is removed from the view.']);
		assert.strictEqual(pipelineRow('orders'), undefined);
		assert.deepStrictEqual(errors, []);
	});

	test('DELETE_TIMEOUT (story 50): the DELETE accepted, the pipeline still listed past the timeout: "is being deleted … until it is gone", "still listed N s after its delete"', async () => {
		const id = 'p0000000000000orders';
		seed(id, 'orders', 'STATE_STOPPED');
		await showPipelines();
		cloud().timeoutMs = 600;
		// One wait longer than the timeout: a GET, the wait, a second GET, then the deadline (it is checked after each read).
		cloud().pollMs = 700;
		// The DELETE answers 200 `{}` without removing the pipeline: every GET still finds it.
		fake.failures = [{ when: (r) => r.method === 'DELETE' && r.url === pipelineUrl(id), status: 200, body: {} }];
		const outputAt = api().outputLines().length;
		script({ confirms: [DELETE_ACTION] });
		let result: ActionResult | undefined;
		try {
			result = await run(DELETE_COMMAND, pipelineRow('orders')!.node);
		} finally {
			cloud().pollMs = 20;
		}
		assert.strictEqual(result?.kind, 'timedOut', errors.join('\n'));
		assert.strictEqual(result?.pipelineId, id);
		assert.deepStrictEqual(lifecycle(), [`DELETE ${pipelineUrl(id)}`]);
		const sinceStart = fake.requests.slice(firstRequest);
		const afterDelete = sinceStart.slice(sinceStart.findIndex((r) => r.method === 'DELETE' && r.url === pipelineUrl(id)));
		assert.strictEqual(afterDelete.filter((r) => r.method === 'GET' && r.url === pipelineUrl(id)).length, 2, 'the GETs of the wait');
		assert.ok(progressReports.includes('waiting for it to go…'), progressReports.join(', '));
		assert.deepStrictEqual(infos.slice(-1), ['Pipeline orders is being deleted on rpc-vilnius; the Cloud view shows it until it is gone.']);
		assert.ok(api().outputLines().slice(outputAt).includes('Redpanda Cloud: pipeline orders on rpc-vilnius is still listed 1 s after its delete.'),
			api().outputLines().slice(outputAt).join('\n'));
		assert.ok(pipelineRow('orders'), 'the view still shows it');
		assert.deepStrictEqual(errors, []);
	});

	test('DELETE_UNREADABLE (story 50): the DELETE accepted, then its state unreadable: "it was deleted, but its state could not be read", never "Could not delete"', async () => {
		const id = 'p0000000000000orders';
		seed(id, 'orders', 'STATE_STOPPED');
		await showPipelines();
		const deleteSent = () => fake.requests.slice(firstRequest).some((r) => r.method === 'DELETE' && r.url === pipelineUrl(id));
		fake.failures = [{
			when: (r) => r.method === 'GET' && r.url === pipelineUrl(id) && deleteSent(),
			status: 503, body: { code: 'UNAVAILABLE', message: 'the data plane is unavailable', details: [] }, times: 100,
		}];
		script({ confirms: [DELETE_ACTION] });
		const result = await run(DELETE_COMMAND, pipelineRow('orders')!.node);
		assert.strictEqual(result?.kind, 'failed', errors.join('\n'));
		assert.deepStrictEqual(lifecycle(), [`DELETE ${pipelineUrl(id)}`]);
		assert.deepStrictEqual(errors, ['Pipeline orders on rpc-vilnius: it was deleted, but its state could not be read: the data plane is unavailable.']);
		assert.ok(!errors.some((e) => e.startsWith('Could not delete')), errors.join('\n'));
	});

	test('STALE: a pipeline deleted in the Cloud meanwhile: Stop shows the API\'s error and the cluster\'s pipelines are read again', async () => {
		const id = 'p0000000000000orders';
		seed(id, 'orders', 'STATE_RUNNING');
		await showPipelines();
		fake.cluster(VILNIUS).pipelines = [];
		const result = await run(STOP_COMMAND, pipelineRow('orders')!.node);
		assert.strictEqual(result?.kind, 'failed');
		assert.deepStrictEqual(errors, ['Could not stop pipeline orders on rpc-vilnius: pipeline not found']);
		assert.deepStrictEqual(lifecycle(), [], 'the read found it gone: nothing sent');
		assert.strictEqual(pipelineRow('orders'), undefined, 're-read: the row is gone');
		assert.ok(items().some((i) => i.label === 'No pipelines.'));
	});

	test('DELETE_MAPPED: the confirmation names the .cloud.json mapping a config to the pipeline; it is deleted after the DELETE, the config untouched; another pipeline\'s mapping is left', async () => {
		const { doc, id } = await deployOnce();
		const rel = 'orders.yaml';
		// A second pipeline tagged with the same file, which the mapping does not name.
		seed('p00000000000000copy', 'copy', 'STATE_STOPPED', { tags: { [CONFIG_TAG]: rel } });
		await cloud().refresh({ kind: 'cluster', id: VILNIUS });
		const mapping = fs.readFileSync(sidecarFile(), 'utf8');
		script({ confirms: [DELETE_ACTION] });
		assert.strictEqual((await run(DELETE_COMMAND, pipelineRow('copy')!.node))?.kind, 'deleted', errors.join('\n'));
		assert.strictEqual(confirmed[0].message, 'Delete copy on rpc-vilnius? This cannot be undone.', 'the mapping names another pipeline');
		assert.strictEqual(fs.readFileSync(sidecarFile(), 'utf8'), mapping, 'left');

		// No active config: the tag names a file outside every workspace folder (none is open), so it is not looked at.
		await vscode.commands.executeCommand('workbench.action.closeAllEditors');
		script({ confirms: [undefined] });
		assert.strictEqual((await run(DELETE_COMMAND, pipelineRow('orders')!.node))?.kind, 'notStarted');
		assert.strictEqual(confirmed[0].message, 'Delete orders on rpc-vilnius? This cannot be undone.', 'a tag outside the workspace is ignored');

		await vscode.window.showTextDocument(doc.uri);
		script({ confirms: [DELETE_ACTION] });
		const deleted = await run(DELETE_COMMAND, pipelineRow('orders')!.node);
		assert.strictEqual(deleted?.kind, 'deleted', errors.join('\n'));
		const shown = vscode.workspace.asRelativePath(sidecarFile());
		assert.strictEqual(confirmed[0].message,
			`Delete orders on rpc-vilnius? This cannot be undone. ${shown}, which maps a config to it, is deleted too; the config is not changed.`);
		assert.deepStrictEqual(deleted?.mappings, [sidecarFile()]);
		assert.ok(!fs.existsSync(sidecarFile()), 'the mapping is deleted');
		assert.strictEqual(fs.readFileSync(configFile, 'utf8'), CONFIG, 'the config is untouched');
		assert.deepStrictEqual(infos.slice(-1), [`Deleted pipeline orders on rpc-vilnius. Deleted ${shown}.`]);
		assert.ok(lifecycle().includes(`DELETE ${pipelineUrl(id)}`));
	});

	test('PALETTE: the active config\'s mapped pipeline (its state checked), else a pick of every pipeline; none chosen: nothing sent; the mapped pipeline gone: said so', async () => {
		const { doc, id } = await deployOnce();
		// Start on the mapped running pipeline: not offered, nothing sent.
		const notOffered = await run(START_COMMAND);
		assert.strictEqual(notOffered?.kind, 'notOffered');
		assert.deepStrictEqual(infos.slice(-1), ['Pipeline orders on rpc-vilnius is running: only a stopped, failed or completed pipeline can be started.']);
		const stopped = await run(STOP_COMMAND);
		assert.strictEqual(stopped?.kind, 'final', errors.join('\n'));
		assert.strictEqual(stopped?.pipelineId, id);
		assert.strictEqual(pipelinesOffered.length, 0, 'no pick: the mapping names it');
		assert.deepStrictEqual(lifecycle(), [`PUT ${pipelineUrl(id)}/stop`]);

		// No active config: a pick of every pipeline on the clusters.
		await vscode.commands.executeCommand('workbench.action.closeAllEditors');
		fake.cluster('cbyoc000000000000bbb').pipelines.push({
			id: 'pbyoc00000000000other', display_name: 'other', description: '', config_yaml: CONFIG,
			resources: { cpu_shares: '100m', memory_shares: '400M' }, tags: {}, state: 'STATE_STOPPED', sequence: [],
		});
		script({ pipelinePicks: [undefined] });
		assert.strictEqual((await run(START_COMMAND))?.kind, 'notStarted');
		assert.deepStrictEqual(pipelinesOffered[0].map((c) => `${c.pipeline.displayName}@${c.cluster.name}`), ['orders@rpc-vilnius', 'other@byoc-eu']);
		assert.strictEqual(lifecycle().length, 1, 'none chosen: nothing sent');
		script({ pipelinePicks: ['other'] });
		const started = await run(START_COMMAND);
		assert.strictEqual(started?.kind, 'final', errors.join('\n'));
		assert.strictEqual(started?.state, 'STATE_RUNNING');
		assert.deepStrictEqual(lifecycle().slice(-1), ['PUT /dp/cbyoc000000000000bbb/v1/redpanda-connect/pipelines/pbyoc00000000000other/start']);

		// The mapped pipeline deleted in the Cloud: said so, nothing sent, no pick.
		await vscode.window.showTextDocument(doc.uri);
		fake.cluster(VILNIUS).pipelines = [];
		script({ confirms: [DELETE_ACTION] });
		assert.strictEqual((await run(DELETE_COMMAND))?.kind, 'notStarted');
		assert.deepStrictEqual(infos.slice(-1), ['Pipeline orders, which orders.yaml.cloud.json maps orders.yaml to, is no longer on rpc-vilnius.']);
		assert.strictEqual(confirmed.length, 0);
		assert.strictEqual(pipelinesOffered.length, 0);
		assert.ok(!lifecycle().some((l) => l.startsWith('DELETE')));
		assert.ok(fs.existsSync(sidecarFile()), 'the mapping stays');
	});

	test('PALETTE delete of the mapped pipeline: the active config\'s .cloud.json named and deleted', async () => {
		const { id } = await deployOnce();
		script({ confirms: [DELETE_ACTION] });
		const deleted = await run(DELETE_COMMAND);
		assert.strictEqual(deleted?.kind, 'deleted', errors.join('\n'));
		assert.strictEqual(deleted?.pipelineId, id);
		assert.ok(confirmed[0].message.includes('orders.yaml.cloud.json'), confirmed[0].message);
		assert.ok(!fs.existsSync(sidecarFile()));
		assert.strictEqual(fs.readFileSync(configFile, 'utf8'), CONFIG);
	});

	test('BAD_MAPPING_DELETE 48: Delete, Start and Stop with the active config\'s mapping unreadable: said so before the pick; none chosen: nothing sent', async () => {
		await deployOnce();
		fs.writeFileSync(sidecarFile(), 'not json {');
		for (const command of [DELETE_COMMAND, START_COMMAND, STOP_COMMAND]) {
			const messages = allMessages.length;
			script({ pipelinePicks: [undefined] });
			assert.strictEqual((await run(command))?.kind, 'notStarted', command);
			const said = allMessages.slice(messages);
			const at = said.findIndex((m) => /^orders\.yaml\.cloud\.json could not be read as a deploy mapping: it is not JSON .*\.$/.test(m));
			assert.ok(at >= 0, `${command}: ${said.join('\n')}`);
			assert.strictEqual(pipelinesOffered.length, 1, `${command}: the pick`);
			assert.ok(at < said.indexOf('orders'), `${command}: said before the pick`);
		}
		assert.strictEqual(lifecycle().length, 0, 'nothing sent');
		assert.strictEqual(fs.readFileSync(sidecarFile(), 'utf8'), 'not json {', 'the mapping left as it is');
	});

	// --- ticket 5.5: the row's file, the deployed config, Compare, Deploy again and Copy pipeline ID ---

	const ROW_COMMANDS = [OPEN_DEPLOYED_COMMAND, COMPARE_COMMAND, DEPLOY_AGAIN_COMMAND, START_COMMAND, STOP_COMMAND, COPY_ID_COMMAND, DELETE_COMMAND];
	/** Every row command a `contextValue` offers in the row's menu, per package.json. */
	function rowOffers(contextValue: string): string[] {
		const pkg = vscode.extensions.getExtension(EXTENSION_ID)!.packageJSON as { contributes: { menus: Record<string, { command: string; when?: string; group?: string }[]> } };
		const out = new Set<string>();
		for (const m of pkg.contributes.menus['view/item/context']) {
			const regex = /viewItem =~ \/(.+)\/$/.exec(m.when ?? '');
			if (m.group?.startsWith('inline') !== true && regex && new RegExp(regex[1]).test(contextValue)) {
				out.add(m.command);
			}
		}
		return ROW_COMMANDS.filter((c) => out.has(c));
	}
	const inWorkspace = () => {
		cloud().workspaceFolders = () => [{ name: path.basename(dir), path: dir }];
	};
	const activeTabLabel = () => vscode.window.tabGroups.activeTabGroup.activeTab?.label;
	const gets = (id: string) => fake.requests.slice(firstRequest).filter((r) => r.method === 'GET' && r.url === pipelineUrl(id)).length;

	test('package.json 5.5: the four row commands hidden from the palette; Open inline; menus by state and file, Delete last', () => {
		const pkg = vscode.extensions.getExtension(EXTENSION_ID)!.packageJSON as {
			contributes: { commands: { command: string; title: string }[]; menus: Record<string, { command: string; when?: string; group?: string }[]> };
		};
		const added = [OPEN_DEPLOYED_COMMAND, COMPARE_COMMAND, DEPLOY_AGAIN_COMMAND, COPY_ID_COMMAND];
		assert.deepStrictEqual(added.map((c) => pkg.contributes.commands.find((x) => x.command === c)?.title),
			['Open deployed config', 'Compare with local file', 'Deploy local file again', 'Copy pipeline ID']);
		for (const c of added) {
			assert.strictEqual(pkg.contributes.menus.commandPalette.find((m) => m.command === c)?.when, 'false', `${c}: needs a row`);
		}
		const groups = pkg.contributes.menus['view/item/context'].filter((m) => ROW_COMMANDS.includes(m.command) && !m.group?.startsWith('inline'))
			.map((m) => `${m.group}:${m.command}`).sort();
		assert.deepStrictEqual(groups, [
			`0_open@1:${OPEN_DEPLOYED_COMMAND}`, `0_open@2:${COMPARE_COMMAND}`, `0_open@3:${DEPLOY_AGAIN_COMMAND}`,
			`1_actions@1:${START_COMMAND}`, `1_actions@2:${STOP_COMMAND}`, `8_copy@1:${COPY_ID_COMMAND}`, `9_delete@1:${DELETE_COMMAND}`,
		]);
		assert.ok(pkg.contributes.menus['view/item/context'].some((m) => m.command === OPEN_DEPLOYED_COMMAND && m.group === 'inline@0'), 'an inline icon for Open');
		const always = [OPEN_DEPLOYED_COMMAND, COMPARE_COMMAND, COPY_ID_COMMAND, DELETE_COMMAND];
		const lifecycle = { running: [STOP_COMMAND], starting: [STOP_COMMAND], stopping: [], stopped: [START_COMMAND], error: [START_COMMAND], completed: [START_COMMAND], unknown: [] };
		for (const [state, actions] of Object.entries(lifecycle)) {
			for (const hasFile of [false, true]) {
				const value = `cloudPipeline state-${state}${hasFile ? ' hasFile' : ''}`;
				const expected = ROW_COMMANDS.filter((c) => always.includes(c) || (actions as string[]).includes(c) || (hasFile && c === DEPLOY_AGAIN_COMMAND));
				assert.deepStrictEqual(rowOffers(value), expected, value);
			}
		}
		assert.deepStrictEqual(rowOffers('cloudCluster'), []);
	});

	test('ROW_FILE: "Running · orders.yaml" for a workspace file (the tooltip its path); "· not in this workspace" outside or missing; no tag: the state only', async () => {
		inWorkspace();
		fs.writeFileSync(configFile, CONFIG);
		seed('p0000000000000orders', 'orders', 'STATE_RUNNING', { tags: { [CONFIG_TAG]: 'orders.yaml' } });
		seed('p00000000000absolute', 'absolute', 'STATE_STOPPED', { tags: { [CONFIG_TAG]: configFile } });
		seed('p00000000000000error', 'failing', 'STATE_ERROR', { tags: { [CONFIG_TAG]: 'orders.yaml' }, status: { error: 'boom' } });
		seed('p0000000000outside', 'outside', 'STATE_RUNNING', { tags: { [CONFIG_TAG]: path.resolve('/elsewhere/orders.yaml') } });
		seed('p00000000000climbs', 'climbs', 'STATE_RUNNING', { tags: { [CONFIG_TAG]: '../orders.yaml' } });
		seed('p0000000000missing', 'missing', 'STATE_RUNNING', { tags: { [CONFIG_TAG]: 'gone.yaml' } });
		seed('p000000000000untagged', 'untagged', 'STATE_RUNNING');
		await showPipelines();
		const rows = items().filter((i) => i.node.kind === 'pipeline').map((i) => [i.label, i.description, i.contextValue]);
		assert.deepStrictEqual(rows, [
			['orders', 'Running · orders.yaml', 'cloudPipeline state-running hasFile'],
			['absolute', 'Stopped · orders.yaml', 'cloudPipeline state-stopped hasFile'],
			['failing', 'Error (boom) · orders.yaml', 'cloudPipeline state-error hasFile'],
			['outside', `Running · ${NOT_IN_WORKSPACE}`, 'cloudPipeline state-running'],
			['climbs', `Running · ${NOT_IN_WORKSPACE}`, 'cloudPipeline state-running'],
			['missing', `Running · ${NOT_IN_WORKSPACE}`, 'cloudPipeline state-running'],
			['untagged', 'Running', 'cloudPipeline state-running'],
		]);
		assert.ok(pipelineRow('orders')!.tooltip.includes(`Deployed from ${configFile}.`), pipelineRow('orders')!.tooltip);
		assert.ok(pipelineRow('missing')!.tooltip.includes(`Deployed from gone.yaml, which is ${NOT_IN_WORKSPACE}.`), pipelineRow('missing')!.tooltip);
		assert.ok(pipelineRow('orders')!.accessibility.includes('orders.yaml'));
		// Outside every workspace folder (the stable run's default: none), the same tag is not looked at.
		cloud().workspaceFolders = () => [];
		assert.strictEqual(pipelineRow('orders')!.description, `Running · ${NOT_IN_WORKSPACE}`);
		assert.deepStrictEqual(rowOffers(pipelineRow('orders')!.contextValue), [OPEN_DEPLOYED_COMMAND, COMPARE_COMMAND, STOP_COMMAND, COPY_ID_COMMAND, DELETE_COMMAND]);
	});

	test('ACCEPTANCE 5.5 and OPEN: a click on the row reads the pipeline now and shows its config read-only, titled "<name> (deployed)"', async () => {
		inWorkspace();
		fs.writeFileSync(configFile, CONFIG);
		const id = 'p0000000000000orders';
		const p = seed(id, 'orders', 'STATE_RUNNING', { tags: { [CONFIG_TAG]: 'orders.yaml' } });
		await showPipelines();
		const click = async () => {
			const item = cloud().getTreeItem(pipelineRow('orders')!.node);
			assert.strictEqual(item.command?.command, OPEN_DEPLOYED_COMMAND);
			return vscode.commands.executeCommand<{ kind: string; uri?: string }>(item.command!.command, ...(item.command!.arguments ?? []));
		};
		const first = await click();
		assert.strictEqual(first?.kind, 'opened', errors.join('\n'));
		assert.strictEqual(gets(id), 1, 'read now');
		let editor = vscode.window.activeTextEditor!;
		assert.strictEqual(editor.document.uri.scheme, DEPLOYED_SCHEME);
		assert.strictEqual(editor.document.uri.toString(), first!.uri);
		assert.strictEqual(editor.document.getText(), CONFIG);
		assert.strictEqual(editor.document.languageId, 'yaml');
		assert.strictEqual(activeTabLabel(), 'orders (deployed)');

		// Changed in the Cloud: the next click shows the config the fake holds now.
		p.config_yaml = CONFIG.replace('root.n = 1', 'root.n = 2');
		const second = await click();
		assert.strictEqual(second?.kind, 'opened');
		assert.strictEqual(gets(id), 2);
		editor = vscode.window.activeTextEditor!;
		assert.strictEqual(editor.document.getText(), p.config_yaml);
		assert.ok(!fs.readdirSync(dir).some((f) => f.includes('deployed')), 'nothing written to disk');
		assert.strictEqual(fs.readFileSync(configFile, 'utf8'), CONFIG);
		assert.deepStrictEqual(errors, []);
	});

	test('OPEN: 404 "the pipeline is gone" and the cluster\'s pipelines read again; another error: the API\'s message', async () => {
		const id = 'p0000000000000orders';
		seed(id, 'orders', 'STATE_RUNNING');
		await showPipelines();
		fake.failures = [{ when: (r) => r.method === 'GET' && r.url === pipelineUrl(id), status: 503, body: { code: 'UNAVAILABLE', message: 'the data plane is down', details: [] } }];
		assert.strictEqual((await run(OPEN_DEPLOYED_COMMAND, pipelineRow('orders')!.node))?.kind, 'failed');
		assert.deepStrictEqual(errors, ['Could not read pipeline orders on rpc-vilnius: the data plane is down']);
		assert.ok(pipelineRow('orders'));
		fake.cluster(VILNIUS).pipelines = [];
		const at = fake.requests.length;
		assert.strictEqual((await run(OPEN_DEPLOYED_COMMAND, pipelineRow('orders')!.node))?.kind, 'gone');
		assert.deepStrictEqual(infos.slice(-1), ['Pipeline orders is gone from rpc-vilnius; the Cloud view reads its pipelines again.']);
		assert.ok(fake.requests.slice(at).some((r) => r.method === 'GET' && r.url.replace(/\?.*$/, '') === `/dp/${VILNIUS}/v1/redpanda-connect/pipelines`), 're-read');
		assert.strictEqual(pipelineRow('orders'), undefined);
		assert.ok(items().some((i) => i.label === 'No pipelines.'));
		assert.strictEqual(errors.length, 1);
	});

	test('COMPARE 48: deployed (read now) ↔ the local file as Deploy would send it (translated, read-only), "<name> (deployed) ↔ orders.yaml (as sent)": no change for ${VAR}; unsaved edits compared; a refused translation said as Deploy says it; not in the workspace: said so, nothing opened', async () => {
		inWorkspace();
		const { doc, id } = await deployOnce(VARS);
		const at = gets(id);
		const result = await run(COMPARE_COMMAND, pipelineRow('orders')!.node);
		assert.strictEqual(result?.kind, 'opened', errors.join('\n'));
		assert.strictEqual(gets(id), at + 1, 'read now');
		const tabs = diffTabs();
		assert.strictEqual(tabs.length, 1);
		assert.strictEqual(tabs[0].label, 'orders (deployed) ↔ orders.yaml (as sent)');
		const input = tabs[0].input as vscode.TabInputTextDiff;
		assert.strictEqual(input.modified.scheme, DEPLOYED_SCHEME, 'not the file: read-only');
		assert.strictEqual((await vscode.workspace.openTextDocument(input.original)).getText(), VARS_SENT, 'the deployed config');
		assert.strictEqual((await vscode.workspace.openTextDocument(input.modified)).getText(), VARS_SENT, '${VAR} as ${secrets.VAR}: no change');

		// Unsaved edits: what Deploy would save and send; the file is not saved.
		const edited = VARS.replace('${TOPIC:orders}', '${TOPIC:payments}');
		await editConfig(doc, edited);
		assert.strictEqual((await run(COMPARE_COMMAND, pipelineRow('orders')!.node))?.kind, 'opened', errors.join('\n'));
		const again = diffTabs()[0].input as vscode.TabInputTextDiff;
		assert.strictEqual((await vscode.workspace.openTextDocument(again.modified)).getText(), VARS_SENT.replace('${secrets.TOPIC:orders}', '${secrets.TOPIC:payments}'));
		assert.strictEqual(fs.readFileSync(configFile, 'utf8'), VARS, 'not saved');

		// A translation Deploy refuses: said as Deploy says it; nothing requested.
		await editConfig(doc, `${VARS}bad: \${my_x}\n`);
		const before = fake.requests.length;
		assert.strictEqual((await run(COMPARE_COMMAND, pipelineRow('orders')!.node))?.kind, 'notStarted');
		assert.deepStrictEqual(errors.slice(-1), ['orders.yaml can\'t be deployed to Redpanda Cloud: my_x (line 13): a Redpanda Cloud secret name must match ^[A-Z][A-Z0-9_]*$. Nothing was compared.']);
		assert.strictEqual(fake.requests.length, before, 'nothing requested');
		await editConfig(doc, VARS);
		assert.ok(await doc.save());
		await vscode.commands.executeCommand('workbench.action.closeAllEditors');

		// A file that cannot be read: said and logged; nothing requested (POSIX permissions; not as root).
		if (process.platform !== 'win32' && process.getuid?.() !== 0) {
			const outputBefore = api().outputLines().length;
			fs.chmodSync(configFile, 0o000);
			try {
				const before2 = fake.requests.length;
				assert.strictEqual((await run(COMPARE_COMMAND, pipelineRow('orders')!.node))?.kind, 'notStarted');
				assert.match(errors[errors.length - 1], /^Could not read orders\.yaml: .+\. Nothing was compared\.$/);
				assert.ok(api().outputLines().slice(outputBefore).some((l) => l.startsWith(`Redpanda Cloud: did not compare ${configFile}: it could not be read: `)));
				assert.strictEqual(fake.requests.length, before2, 'nothing requested');
			} finally {
				fs.chmodSync(configFile, 0o644);
			}
		}

		cloud().workspaceFolders = () => [];
		const unread = fake.requests.length;
		assert.strictEqual((await run(COMPARE_COMMAND, pipelineRow('orders')!.node))?.kind, 'notInWorkspace');
		assert.deepStrictEqual(infos.slice(-1), [`Pipeline orders was deployed from orders.yaml, which is ${NOT_IN_WORKSPACE}, so there is no local file to compare with.`]);
		assert.strictEqual(diffTabs().length, 0);
		assert.strictEqual(fake.requests.length, unread, 'nothing requested');
	});

	// --- story 42: the resource files are sent with the config ---

	/** A config using a cache and a processor resource of `res42.yaml`. */
	const CONFIG42 = [
		'# orders, its resources in res42.yaml',
		'input:',
		'  generate:',
		'    interval: 5s',
		'    mapping: root.n = 1',
		'pipeline:',
		'  processors:',
		'    - resource: enrich42',
		'    - cache:',
		'        resource: store42',
		'        operator: set',
		'        key: k',
		'        value: v',
		'output:',
		'  drop: {}',
		'',
	].join('\n');
	const RES42 = [
		'# shared',
		'cache_resources:',
		'  - label: store42',
		'    memory: {}',
		'processor_resources:',
		'  # the enrichment',
		'  - label: enrich42',
		'    mapping: |',
		'      root = this',
		'      root.token = "${TOKEN}"',
		'',
	].join('\n');
	/** What the Cloud is sent: the config as written, then the file's two blocks, translated. */
	const SENT42 = [
		CONFIG42,
		'cache_resources:',
		'  - label: store42',
		'    memory: {}',
		'',
		'processor_resources:',
		'  # the enrichment',
		'  - label: enrich42',
		'    mapping: |',
		'      root = this',
		'      root.token = "${secrets.TOKEN}"',
		'',
	].join('\n');
	const res42 = () => path.join(dir, 'res42.yaml');
	const shownRes42 = () => vscode.workspace.asRelativePath(res42());
	/** Runs `body` with `redpandaConnect.resourceFiles` set to `entries` (user settings), then unsets it. */
	async function withResourceFiles(entries: string[], body: () => Promise<void>): Promise<void> {
		await rc().update('resourceFiles', entries, vscode.ConfigurationTarget.Global);
		try {
			await body();
		} finally {
			await rc().update('resourceFiles', undefined, vscode.ConfigurationTarget.Global);
		}
	}
	/** Deploys `doc` and expects it refused before any prompt or request, with `problems` in one error. */
	async function refused42(doc: vscode.TextDocument, problems: string | RegExp): Promise<void> {
		const before = fake.requests.length;
		const outputBefore = api().outputLines().length;
		script({ picks: ['rpc-vilnius'], inputs: ['orders'] });
		assert.strictEqual(await deployNow(doc), 'notStarted');
		assert.strictEqual(fake.requests.length, before, 'nothing sent');
		assert.strictEqual(pickedFrom.length + asked.length + unitsAsked + questions.length, 0, 'nothing asked');
		const shown = errors[errors.length - 1];
		assert.deepStrictEqual(errorActions[errorActions.length - 1], [], 'a refusal offers no button');
		assert.ok(!errors.some((e) => e.includes(' uses resources from ')), 'not asked to include them');
		if (typeof problems === 'string') {
			assert.strictEqual(shown, `orders.yaml can't be deployed to Redpanda Cloud: ${problems}. Nothing was sent.`);
		} else {
			assert.match(shown, problems);
		}
		const lines = api().outputLines().slice(outputBefore);
		assert.ok(lines.some((l) => l.startsWith('Redpanda Cloud: orders.yaml was not deployed: ')), lines.join('\n'));
		assert.ok(lines.some((l) => l.startsWith('  orders.yaml: ')), lines.join('\n'));
	}

	test('MERGED 42: the config sent is its own text and the resource file\'s blocks, ${TOKEN} as ${secrets.TOKEN}; TOKEN asked as a missing secret; the local files unchanged', () => withLocal(async () => {
		fs.writeFileSync(res42(), RES42);
		await withResourceFiles([res42()], async () => {
			const doc = await openForSecrets(CONFIG42);
			const resMtime = fs.statSync(res42()).mtimeMs;
			script({ picks: ['rpc-vilnius'], inputs: ['orders', SECRET_VALUES.token42], choices: [ADD_NOW_ACTION], actions: [INCLUDE_RESOURCES_ACTION] });
			assert.strictEqual(await deployNow(doc), 'final', errors.join('\n'));
			assert.strictEqual(lastCreate()!.config_yaml, SENT42);
			assert.deepStrictEqual(questions.map((q) => q.choices), [[ADD_NOW_ACTION, STOP_DEPLOY_ACTION]]);
			assert.ok(questions[0].question.includes('Add TOKEN now?'), questions[0].question);
			assert.deepStrictEqual(secretPosts().map((r) => (JSON.parse(r.body) as { id: string }).id), ['TOKEN']);
			assert.strictEqual(fs.readFileSync(configFile, 'utf8'), CONFIG42, 'the config is not changed');
			assert.strictEqual(fs.readFileSync(res42(), 'utf8'), RES42, 'the resource file is not changed');
			assert.strictEqual(fs.statSync(res42()).mtimeMs, resMtime);
			assert.strictEqual(vscode.languages.getDiagnostics(doc.uri).filter((d) => d.source === CHECK_SOURCE).length, 0, 'the check found nothing');
		});
	}));

	test('PROMPT 42: resources from the resource files: an error naming them, before any other prompt, with one button; Escape sends nothing; Deploy again asks the same', async () => {
		fs.writeFileSync(res42(), RES42);
		vilnius().secrets!.set('TOKEN', 'tok-42-present');
		inWorkspace();
		await withResourceFiles([res42()], async () => {
			const doc = await openForSecrets(CONFIG42);
			const before = fake.requests.length;
			script({ picks: ['rpc-vilnius'], inputs: ['orders'], actions: [undefined] });
			const result = await vscode.commands.executeCommand<{ kind: string; files?: string[] }>(DEPLOY_COMMAND, doc.uri);
			assert.deepStrictEqual(result, { kind: 'resourcesStopped', files: [shownRes42()] });
			assert.deepStrictEqual(errors, [`orders.yaml uses resources from ${shownRes42()}, which Redpanda Cloud does not get. Nothing was sent.`]);
			assert.deepStrictEqual(errorActions, [[INCLUDE_RESOURCES_ACTION]]);
			assert.strictEqual(pickedFrom.length + asked.length + unitsAsked + questions.length + confirmed.length, 0, 'asked first');
			assert.strictEqual(fake.requests.length, before, 'nothing requested or sent');
			assert.strictEqual(fs.readFileSync(res42(), 'utf8'), RES42);

			// Include: the merged text sent; asked once in that deploy, though it reads the files again after the size pick.
			script({ picks: ['rpc-vilnius'], inputs: ['orders'], actions: [INCLUDE_RESOURCES_ACTION] });
			assert.strictEqual(await deployNow(doc), 'final', errors.join('\n'));
			assert.strictEqual(lastCreate()!.config_yaml, SENT42);
			assert.strictEqual(errors.filter((e) => e.includes(' uses resources from ')).length, 2, 'once in this deploy');
			assert.strictEqual(fs.readFileSync(configFile, 'utf8'), CONFIG42, 'the config is not changed');

			// The next deploy asks again; so does Deploy again from the row (Escape: nothing sent).
			const again = fake.requests.length;
			script({ actions: [undefined] });
			assert.strictEqual(await deployNow(doc), 'resourcesStopped');
			script({ actions: [undefined] });
			assert.strictEqual((await run(DEPLOY_AGAIN_COMMAND, pipelineRow('orders')!.node))?.kind, 'resourcesStopped');
			assert.strictEqual(errors.filter((e) => e.includes(' uses resources from ')).length, 4);
			assert.ok(fake.requests.slice(again).every((r) => r.method === 'GET' || r.url === '/oauth/token'), 'nothing sent');
		});
	});

	test('NONE 42: no resource files, or files without resources: no question, the config sent as before', async () => {
		fs.writeFileSync(res42(), 'logger:\n  level: INFO\n');
		await withResourceFiles([res42()], async () => {
			const doc = await openForSecrets(CONFIG);
			script({ picks: ['rpc-vilnius'], inputs: ['orders'] });
			assert.strictEqual(await deployNow(doc), 'final', errors.join('\n'));
			assert.strictEqual(lastCreate()!.config_yaml, CONFIG);
			assert.deepStrictEqual(errors, []);
		});
		// No resourceFiles at all: no question either (the pipeline already runs this config).
		script({});
		assert.strictEqual(await deployNow(await vscode.workspace.openTextDocument(configFile)), 'unchanged', errors.join('\n'));
		assert.deepStrictEqual(errors, []);
		assert.ok(errorActions.every((a) => !a.includes(INCLUDE_RESOURCES_ACTION)), 'no include button');
	});

	const res42b = () => path.join(dir, 'res42b.yaml');
	const RES42B = 'rate_limit_resources:\n  - label: other42\n    local: {}\n';
	const includeErrors = () => errors.filter((e) => e.includes(' uses resources from '));

	test('RACE 42: a resource file that gains resources during the prompts is asked about then; Escape sends nothing; Include sends them', async () => {
		vilnius().secrets!.set('TOKEN', 'tok-42-present');
		fs.writeFileSync(res42(), 'logger:\n  level: INFO\n');
		await withResourceFiles([res42()], async () => {
			const doc = await openForSecrets(CONFIG42);
			const outputBefore = api().outputLines().length;
			script({ picks: ['rpc-vilnius'], inputs: ['orders'], actions: [undefined] });
			duringUnits = async () => fs.writeFileSync(res42(), RES42);
			assert.strictEqual(await deployNow(doc), 'resourcesStopped');
			assert.strictEqual(unitsAsked, 1, 'asked after the size pick');
			assert.deepStrictEqual(includeErrors(), [includeResourcesText('orders.yaml', [shownRes42()])]);
			assert.strictEqual(puts().length + posts().length, 0, 'nothing sent');
			assert.ok(api().outputLines().slice(outputBefore).some((l) => l.startsWith('Redpanda Cloud: the resource files of orders.yaml changed during the deploy;')));

			fs.writeFileSync(res42(), 'logger:\n  level: INFO\n');
			script({ picks: ['rpc-vilnius'], inputs: ['orders'], actions: [INCLUDE_RESOURCES_ACTION] });
			duringUnits = async () => fs.writeFileSync(res42(), RES42);
			assert.strictEqual(await deployNow(doc), 'final', errors.join('\n'));
			assert.strictEqual(lastCreate()!.config_yaml, SENT42);
		});
	});

	test('NEW_FILE 42: after Include, a listed file that gains resources during the prompts is asked about, naming only it', async () => {
		vilnius().secrets!.set('TOKEN', 'tok-42-present');
		fs.writeFileSync(res42(), RES42);
		fs.writeFileSync(res42b(), '# none yet\n');
		await withResourceFiles([res42(), res42b()], async () => {
			const doc = await openForSecrets(CONFIG42);
			script({ picks: ['rpc-vilnius'], inputs: ['orders'], actions: [INCLUDE_RESOURCES_ACTION, INCLUDE_RESOURCES_ACTION] });
			duringUnits = async () => fs.writeFileSync(res42b(), RES42B);
			assert.strictEqual(await deployNow(doc), 'final', errors.join('\n'));
			const shownB = vscode.workspace.asRelativePath(res42b());
			assert.deepStrictEqual(includeErrors(), [includeResourcesText('orders.yaml', [shownRes42()]), includeResourcesText('orders.yaml', [shownB])]);
			assert.strictEqual(lastCreate()!.config_yaml, `${SENT42}\n${RES42B}`);
		});
	});

	test('TWO_FILES 42: two files adding resources: the error names both, in order; Escape lists both', async () => {
		fs.writeFileSync(res42(), RES42);
		fs.writeFileSync(res42b(), RES42B);
		await withResourceFiles([res42(), res42b()], async () => {
			const doc = await openForSecrets(CONFIG42);
			const shownB = vscode.workspace.asRelativePath(res42b());
			script({ actions: [undefined] });
			const result = await vscode.commands.executeCommand<{ kind: string; files?: string[] }>(DEPLOY_COMMAND, doc.uri);
			assert.deepStrictEqual(result, { kind: 'resourcesStopped', files: [shownRes42(), shownB] });
			assert.deepStrictEqual(errors, [`orders.yaml uses resources from ${shownRes42()} and ${shownB}, which Redpanda Cloud does not get. Nothing was sent.`]);
		});
	});

	test('GLOB_NONE 42: an entry matching no file adds nothing; a glob adds what it matches', async () => {
		fs.writeFileSync(res42(), RES42);
		vilnius().secrets!.set('TOKEN', 'tok-42-present');
		await withResourceFiles([path.join(dir, 'none42-*.yaml'), path.join(dir, 'res4[2].yaml')], async () => {
			const doc = await openForSecrets(CONFIG42);
			script({ picks: ['rpc-vilnius'], inputs: ['orders'], actions: [INCLUDE_RESOURCES_ACTION] });
			assert.strictEqual(await deployNow(doc), 'final', errors.join('\n'));
			assert.strictEqual(lastCreate()!.config_yaml, SENT42);
		});
	});

	test('UNCHANGED, DIFF and COMPARE 42: deployed again, nothing changed; a changed resource file: the update\'s diff and Compare show the change, and it is sent', async () => {
		fs.writeFileSync(res42(), RES42);
		vilnius().secrets!.set('TOKEN', 'tok-42-present');
		inWorkspace();
		await withResourceFiles([res42()], async () => {
			const { doc } = await deployOnce(CONFIG42, [INCLUDE_RESOURCES_ACTION]);
			assert.strictEqual(lastCreate()!.config_yaml, SENT42);
			script({ actions: [INCLUDE_RESOURCES_ACTION] });
			assert.strictEqual(await deployNow(doc), 'unchanged', errors.join('\n'));
			assert.strictEqual(puts().length, 0);

			const changedRes = RES42.replace('memory: {}', 'memory:\n      default_ttl: 60s');
			const changedSent = SENT42.replace('memory: {}', 'memory:\n      default_ttl: 60s');
			fs.writeFileSync(res42(), changedRes);
			script({ confirms: [undefined], actions: [INCLUDE_RESOURCES_ACTION] });
			assert.strictEqual(await deployNow(doc), 'notStarted');
			const tabs = diffTabs();
			assert.strictEqual(tabs.length, 1);
			const input = tabs[0].input as vscode.TabInputTextDiff;
			assert.strictEqual((await vscode.workspace.openTextDocument(input.original)).getText(), SENT42);
			assert.strictEqual((await vscode.workspace.openTextDocument(input.modified)).getText(), changedSent);
			await vscode.commands.executeCommand('workbench.action.closeAllEditors');

			assert.strictEqual((await run(COMPARE_COMMAND, pipelineRow('orders')!.node))?.kind, 'opened', errors.join('\n'));
			const compared = diffTabs()[0].input as vscode.TabInputTextDiff;
			assert.strictEqual((await vscode.workspace.openTextDocument(compared.original)).getText(), SENT42, 'the deployed config');
			assert.strictEqual((await vscode.workspace.openTextDocument(compared.modified)).getText(), changedSent, 'the changed resource');

			// A resource file Compare can't use: said as Deploy says it, "Nothing was compared.".
			fs.writeFileSync(res42(), changedRes.replace('root = this', 'root = env("KEY")'));
			const before = fake.requests.length;
			assert.strictEqual((await run(COMPARE_COMMAND, pipelineRow('orders')!.node))?.kind, 'notStarted');
			assert.deepStrictEqual(errors.slice(-1), [`orders.yaml can't be deployed to Redpanda Cloud: ${shownRes42()}: line 10: env("KEY") reads an environment variable, which Redpanda Cloud pipelines do not have; use "\${KEY}". Nothing was compared.`]);
			assert.strictEqual(fake.requests.length, before, 'nothing requested');
			fs.writeFileSync(res42(), changedRes);

			const doc2 = await vscode.workspace.openTextDocument(configFile);
			script({ confirms: [REPLACE_ACTION], actions: [INCLUDE_RESOURCES_ACTION] });
			assert.strictEqual(await deployNow(doc2), 'final', errors.join('\n'));
			assert.strictEqual((JSON.parse(puts()[0].body) as { config_yaml: string }).config_yaml, changedSent);
		});
	});

	test('JOINED 42: the config\'s own cache_resources list gets the file\'s cache; the text sent parses to one list holding both', async () => {
		const config = [
			'input:',
			'  generate:',
			'    interval: 5s',
			'    mapping: root.n = 1',
			'cache_resources:',
			'  - label: mine42 # the config\'s own',
			'    memory: {}',
			'output:',
			'  drop: {}',
			'',
		].join('\n');
		fs.writeFileSync(res42(), 'cache_resources:\n- label: theirs42\n  memory: {}\n');
		await withResourceFiles([res42()], async () => {
			const doc = await openForSecrets(config);
			script({ picks: ['rpc-vilnius'], inputs: ['orders'], actions: [INCLUDE_RESOURCES_ACTION] });
			assert.strictEqual(await deployNow(doc), 'final', errors.join('\n'));
			const sent = lastCreate()!.config_yaml as string;
			assert.strictEqual(sent, config.replace('    memory: {}\n', '    memory: {}\n  - label: theirs42\n    memory: {}\n'));
			assert.deepStrictEqual((parse(sent) as { cache_resources: { label: string }[] }).cache_resources.map((c) => c.label), ['mine42', 'theirs42']);
		});
	});

	test('ONCE 42: a file listed twice, and a glob matching the config itself: the file merged once, the config not at all', async () => {
		fs.writeFileSync(res42(), RES42);
		vilnius().secrets!.set('TOKEN', 'tok-42-present');
		await withResourceFiles([res42(), res42(), path.join(dir, 'orders.yam[l]')], async () => {
			const doc = await openForSecrets(CONFIG42);
			script({ picks: ['rpc-vilnius'], inputs: ['orders'], actions: [INCLUDE_RESOURCES_ACTION] });
			assert.strictEqual(await deployNow(doc), 'final', errors.join('\n'));
			assert.strictEqual(lastCreate()!.config_yaml, SENT42);
		});
	});

	test('ENV_FILE 42: a relative envFile with no workspace folder does not stop a deploy with an absolute resourceFiles entry', async () => {
		fs.writeFileSync(res42(), RES42);
		vilnius().secrets!.set('TOKEN', 'tok-42-present');
		await rc().update('envFile', '.env42', vscode.ConfigurationTarget.Global);
		try {
			await withResourceFiles([res42()], async () => {
				const doc = await openForSecrets(CONFIG42);
				script({ picks: ['rpc-vilnius'], inputs: ['orders'], actions: [INCLUDE_RESOURCES_ACTION] });
				assert.strictEqual(await deployNow(doc), 'final', errors.join('\n'));
				assert.strictEqual(lastCreate()!.config_yaml, SENT42);
			});
		} finally {
			await rc().update('envFile', undefined, vscode.ConfigurationTarget.Global);
		}
	});

	test('CONFIG_ONLY 42: a local-only input resource and a problem outside the *_resources blocks: deployed with no further prompt; the check reads the config only, and only the blocks are sent', async () => {
		const resource = 'input_resources:\n  - label: in42\n    stdin: {}\n';
		fs.writeFileSync(res42(), `logger:\n  level: \${bad_name}\n${resource}`);
		await withResourceFiles([res42()], async () => {
			const doc = await openForSecrets(CONFIG);
			script({ picks: ['rpc-vilnius'], inputs: ['orders'], actions: [INCLUDE_RESOURCES_ACTION] });
			assert.strictEqual(await deployNow(doc), 'final', errors.join('\n'));
			assert.strictEqual(lastCreate()!.config_yaml, `${CONFIG}\n${resource}`);
			assert.deepStrictEqual(errors, [includeResourcesText('orders.yaml', [shownRes42()])], 'only the include question');
			assert.strictEqual(confirmed.length + questions.length, 0, 'no question');
			assert.ok(infoActions.every((a) => !a.includes(DEPLOY_ANYWAY_ACTION)), 'no check message');
			assert.strictEqual(vscode.languages.getDiagnostics(doc.uri).filter((d) => d.source === CHECK_SOURCE).length, 0);
		});
	});

	test('DUP_LABEL, UNREADABLE, BAD_IN_FILE, a flow list, UNSET_SETTING 42: refused before any prompt or request, the file or the resource named and why', async () => {
		await connect();
		const doc = await openConfig(configFile, CONFIG42.replace('output:', 'cache_resources:\n  - label: store42\n    memory: {}\noutput:'));
		assert.ok(await waitFor(() => doc.getText().includes('cache_resources'), 10_000));
		const shown = shownRes42();
		await withResourceFiles([res42()], async () => {
			fs.writeFileSync(res42(), RES42);
			await refused42(doc, `the cache resource "store42" is defined in orders.yaml (line 15) and in ${shown} (line 3)`);

			await editConfig(doc, CONFIG42);
			fs.rmSync(res42());
			await refused42(doc, new RegExp(`^orders\\.yaml can't be deployed to Redpanda Cloud: the resource file ${shown.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} could not be read \\(.*ENOENT.*\\)\\. Nothing was sent\\.$`));

			fs.writeFileSync(res42(), 'cache_resources:\n  - [\n');
			await refused42(doc, new RegExp(`^orders\\.yaml can't be deployed to Redpanda Cloud: ${shown.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} is not valid YAML \\(line \\d+: .+\\)\\. Nothing was sent\\.$`));

			fs.writeFileSync(res42(), '- a\n- b\n');
			await refused42(doc, `${shown} is not a YAML map`);

			fs.writeFileSync(res42(), RES42.replace('root = this', 'root = env("my_key")'));
			await refused42(doc, `${shown}: line 9: env("my_key") reads an environment variable, which Redpanda Cloud pipelines do not have; use "\${MY_KEY}" (a Redpanda Cloud secret name must match ^[A-Z][A-Z0-9_]*$)`);

			fs.writeFileSync(res42(), 'processor_resources:\n  - label: p42\n    mapping: root = "${bad_name}"\n');
			await refused42(doc, `${shown}: bad_name (line 3): a Redpanda Cloud secret name must match ^[A-Z][A-Z0-9_]*$`);

			await editConfig(doc, CONFIG42.replace('output:', 'cache_resources: [{label: own42, memory: {}}]\noutput:'));
			fs.writeFileSync(res42(), RES42);
			await refused42(doc, `cache_resources in orders.yaml is a flow list ([…]), so the cache resources of ${shown} can't be added to it; write it as a block list (- …)`);
		});
		await editConfig(doc, CONFIG42);
		await withResourceFiles(['res42.yaml'], async () => {
			await refused42(doc, 'redpandaConnect.resourceFiles "res42.yaml" is a relative path, but no workspace folder is open');
		});
		assert.strictEqual(fs.readFileSync(res42(), 'utf8'), RES42, 'never written');
	});

	test('COMPARE_APART 48: a Compare run while a Deploy\'s "Replace and restart" diff is open leaves that diff\'s right side as it was', async () => {
		inWorkspace();
		const { doc } = await deployOnce(VARS);
		const toDeploy = VARS.replace('${TOPIC:orders}', '${TOPIC:payments}');
		await editConfig(doc, toDeploy);
		script({ confirms: [undefined] });
		assert.strictEqual((await vscode.commands.executeCommand<{ kind: string }>(DEPLOY_COMMAND, doc.uri))?.kind, 'notStarted');
		const sent = VARS_SENT.replace('${secrets.TOPIC:orders}', '${secrets.TOPIC:payments}');
		const deployRight = (diffTabs()[0].input as vscode.TabInputTextDiff).modified;
		assert.strictEqual((await vscode.workspace.openTextDocument(deployRight)).getText(), sent);

		await editConfig(doc, VARS.replace('${TOPIC:orders}', '${TOPIC:refunds}'));
		assert.strictEqual((await run(COMPARE_COMMAND, pipelineRow('orders')!.node))?.kind, 'opened', errors.join('\n'));
		const compareRight = diffTabs().map((t) => (t.input as vscode.TabInputTextDiff).modified).find((u) => u.toString() !== deployRight.toString());
		assert.ok(compareRight, 'Compare has its own right side');
		assert.strictEqual((await vscode.workspace.openTextDocument(compareRight)).getText(), VARS_SENT.replace('${secrets.TOPIC:orders}', '${secrets.TOPIC:refunds}'));
		assert.strictEqual((await vscode.workspace.openTextDocument(deployRight)).getText(), sent, 'the Deploy diff unchanged');
		await editConfig(doc, VARS);
		assert.ok(await doc.save());
	});

	test('DEPLOY_AGAIN: the file\'s .cloud.json maps to this pipeline: the normal Deploy (diff, confirmation, PUT); another pipeline or none: explained, nothing sent; not in the workspace: said so', async () => {
		inWorkspace();
		const { doc, id } = await deployOnce();
		await editConfig(doc, CONFIG.replace('root.n = 1', 'root.n = 3'));
		await doc.save();
		await vscode.commands.executeCommand('workbench.action.closeAllEditors');
		assert.ok(rowOffers(pipelineRow('orders')!.contextValue).includes(DEPLOY_AGAIN_COMMAND));
		script({ confirms: [REPLACE_ACTION] });
		const again = await run(DEPLOY_AGAIN_COMMAND, pipelineRow('orders')!.node);
		assert.strictEqual(again?.kind, 'final', errors.join('\n'));
		assert.strictEqual(again?.pipelineId, id);
		assert.strictEqual(confirmed.length, 1, 'running: the update flow\'s confirmation');
		assert.strictEqual(unitsAsked, 1, 'the size pick');
		assert.deepStrictEqual(puts().map((r) => r.url), [pipelineUrl(id)]);
		assert.strictEqual(JSON.parse(puts()[0].body).config_yaml, CONFIG.replace('root.n = 1', 'root.n = 3'));
		assert.strictEqual(posts().length, 1, 'only deployOnce\'s create');

		// Gone by the time the deploy reads it (after the row's mapping check): explained, no create offered, nothing sent.
		fake.failures = [{ when: (r) => r.method === 'GET' && r.url === pipelineUrl(id), status: 404, body: { code: 'NOT_FOUND', message: 'pipeline not found', details: [] } }];
		// Were Create a new pipeline offered, this script would take it.
		script({ actions: [CREATE_NEW_PIPELINE_ACTION], inputs: ['new-one'], picks: ['rpc-vilnius'] });
		const putsBefore = puts().length;
		const gone = await run(DEPLOY_AGAIN_COMMAND, pipelineRow('orders')!.node);
		assert.strictEqual(gone?.kind, 'notStarted');
		assert.deepStrictEqual(infos.slice(-1), ['Pipeline orders, which orders.yaml.cloud.json maps orders.yaml to, is no longer on rpc-vilnius. Nothing was sent.']);
		assert.ok(!infos.some((m) => m.includes('Create a new pipeline')), 'no create offer');
		assert.strictEqual(asked.length, 0, 'no name asked');
		assert.strictEqual(posts().length, 1, 'no POST');
		assert.strictEqual(puts().length, putsBefore, 'no PUT');
		assert.strictEqual(unitsAsked, 0);
		fake.failures = [];

		// A second pipeline tagged with the same file: the mapping names the first.
		seed('p00000000000000copy', 'copy', 'STATE_STOPPED', { tags: { [CONFIG_TAG]: 'orders.yaml' } });
		await cloud().refresh({ kind: 'cluster', id: VILNIUS });
		const sent = fake.requests.length;
		script({});
		const other = await run(DEPLOY_AGAIN_COMMAND, pipelineRow('copy')!.node);
		assert.strictEqual(other?.kind, 'notMapped');
		assert.deepStrictEqual(infos.slice(-1), ['orders.yaml.cloud.json maps orders.yaml to pipeline orders, not to copy on rpc-vilnius. Deploy orders.yaml from its editor to choose where it goes. Nothing was sent.']);
		fs.rmSync(sidecarFile());
		const none = await run(DEPLOY_AGAIN_COMMAND, pipelineRow('orders')!.node);
		assert.strictEqual(none?.kind, 'notMapped');
		assert.deepStrictEqual(infos.slice(-1), ['orders.yaml has no orders.yaml.cloud.json, so a Deploy of it would not update orders. Deploy orders.yaml from its editor to choose where it goes. Nothing was sent.']);
		fs.writeFileSync(sidecarFile(), 'not json');
		assert.strictEqual((await run(DEPLOY_AGAIN_COMMAND, pipelineRow('orders')!.node))?.kind, 'notMapped');
		assert.match(infos[infos.length - 1], /^orders\.yaml\.cloud\.json could not be read as a deploy mapping: it is not JSON/);
		cloud().workspaceFolders = () => [];
		assert.strictEqual((await run(DEPLOY_AGAIN_COMMAND, pipelineRow('orders')!.node))?.kind, 'notInWorkspace');
		assert.deepStrictEqual(infos.slice(-1), [`Pipeline orders was deployed from orders.yaml, which is ${NOT_IN_WORKSPACE}, so there is no local file to deploy.`]);
		assert.strictEqual(fake.requests.length, sent, 'nothing sent');
		assert.strictEqual(unitsAsked, 0);
		assert.deepStrictEqual(errors, []);
	});

	test('NOT_CONNECTED row action: Connect is offered as Deploy does; declined, nothing is sent', async () => {
		seed('p0000000000000orders', 'orders', 'STATE_RUNNING');
		await showPipelines();
		const node = pipelineRow('orders')!.node;
		await cloud().disconnect();
		await settleSecrets();
		const before = fake.requests.length;
		script({ actions: [undefined] });
		for (const command of [OPEN_DEPLOYED_COMMAND, COMPARE_COMMAND, DEPLOY_AGAIN_COMMAND, COPY_ID_COMMAND]) {
			assert.strictEqual((await run(command, node))?.kind, 'notStarted', command);
		}
		assert.deepStrictEqual(infos.slice(-4), Array(4).fill(NOT_CONNECTED_MESSAGE));
		assert.strictEqual(fake.requests.length, before, 'nothing sent');
	});

	test('COPY_ID: the id on the clipboard, "Copied the ID of <name>", in any state, nothing requested', async () => {
		seed('p000000000000paused', 'paused', 'STATE_PAUSED');
		await showPipelines();
		await vscode.env.clipboard.writeText('');
		const before = fake.requests.length;
		const result = await run(COPY_ID_COMMAND, pipelineRow('paused')!.node);
		assert.strictEqual(result?.kind, 'copied');
		assert.strictEqual(await vscode.env.clipboard.readText(), 'p000000000000paused');
		assert.deepStrictEqual(infos.slice(-1), ['Copied the ID of paused.']);
		assert.strictEqual(fake.requests.length, before);
		assert.deepStrictEqual(rowOffers(pipelineRow('paused')!.contextValue), [OPEN_DEPLOYED_COMMAND, COMPARE_COMMAND, COPY_ID_COMMAND, DELETE_COMMAND]);
	});

	// --- ticket 8: the check against the cluster before deploying ---

	/** The check's entries; ticket 43: a Warning is prefixed `warning ` (an Error, as before, is not). */
	const checkEntries = (doc: vscode.TextDocument) => vscode.languages.getDiagnostics(doc.uri).filter((d) => d.source === CHECK_SOURCE)
		.map((d) => `${d.severity === vscode.DiagnosticSeverity.Warning ? 'warning ' : ''}${d.range.start.line + 1}:${d.range.start.character}-${d.range.end.character}: ${d.message}`);
	const componentReads = () => fake.requests.slice(firstRequest).filter((r) => r.method === 'GET' && r.url.endsWith('/v1/redpanda-connect/components'));
	const STDIN = ['input:', '  stdin: {}', 'output:', '  drop: {}', ''].join('\n');
	const finding = (line: number, text: string) => ({ path: configFile, line, message: text, severity: 'error' as const, syntax: false });

	test('ACCEPTANCE 8 and MISSING_COMPONENT: input stdin the cluster lacks: a Problems entry on its line naming the cluster, the message with Deploy anyway; Escape sends nothing; Deploy anyway sends it; the entry goes when the file changes', async () => {
		vilnius().missingComponents = { inputs: ['stdin'] };
		await connect();
		const doc = await openConfig(configFile, STDIN);
		script({ picks: ['rpc-vilnius'], inputs: ['orders'], actions: [undefined] });
		const stopped = await vscode.commands.executeCommand<{ kind: string; findings?: string[] }>(DEPLOY_COMMAND, doc.uri);
		assert.strictEqual(stopped?.kind, 'checkStopped', errors.join('\n'));
		const expected = 'line 2: input `stdin` is not available on rpc-vilnius (Redpanda Connect 4.115.0)';
		assert.deepStrictEqual(stopped?.findings, [expected]);
		assert.strictEqual(posts().length, 0, 'Escape: nothing sent');
		assert.deepStrictEqual(errors, [`orders.yaml may not run on rpc-vilnius: ${expected}. Nothing was sent.`]);
		assert.deepStrictEqual(errorActions.slice(-1), [[DEPLOY_ANYWAY_ACTION]]);
		assert.ok(await waitFor(() => checkEntries(doc).length === 1, 5_000));
		assert.deepStrictEqual(checkEntries(doc), ['2:2-7: input `stdin` is not available on rpc-vilnius (Redpanda Connect 4.115.0)']);
		assert.strictEqual(componentReads().length, 1, 'the list is read once per deploy');
		assert.ok(progressTitles.includes('Checking orders.yaml against rpc-vilnius'), progressTitles.join(', '));
		assert.ok(api().outputLines().some((l) => l.includes(`orders.yaml: ${expected}`)));

		script({ picks: ['rpc-vilnius'], inputs: ['orders'], actions: [DEPLOY_ANYWAY_ACTION] });
		const sent = await vscode.commands.executeCommand<{ kind: string }>(DEPLOY_COMMAND, doc.uri);
		assert.strictEqual(sent?.kind, 'final', errors.join('\n'));
		assert.strictEqual(posts().length, 1, 'Deploy anyway: sent as before');
		assert.strictEqual(lastCreate()!.config_yaml, STDIN);
		assert.strictEqual(componentReads().length, 2);
		assert.deepStrictEqual(checkEntries(doc), ['2:2-7: input `stdin` is not available on rpc-vilnius (Redpanda Connect 4.115.0)'], 'the entries stay');
		await editConfig(doc, `${STDIN}# changed\n`);
		assert.ok(await waitFor(() => checkEntries(doc).length === 0, 5_000), 'gone when the file changes');
	});

	test('MISSING_COMPONENT before the secrets: Escape at the check asks no secret question and creates no secret', async () => {
		vilnius().missingComponents = { inputs: ['stdin'] };
		await connect();
		const text = ['input:', '  stdin: {}', 'pipeline:', '  processors:', '    - mapping: \'root = "${CHECK_58_SECRET}"\'', 'output:', '  drop: {}', ''].join('\n');
		const doc = await openConfig(configFile, text);
		script({ picks: ['rpc-vilnius'], inputs: ['orders'], actions: [undefined] });
		const stopped = await vscode.commands.executeCommand<{ kind: string }>(DEPLOY_COMMAND, doc.uri);
		assert.strictEqual(stopped?.kind, 'checkStopped', errors.join('\n'));
		const secretRequests = fake.requests.slice(firstRequest).filter((r) => r.url.includes('/v1/secrets'));
		assert.deepStrictEqual(secretRequests, [], 'the secrets are not read or created when the check stops the deploy');
		assert.strictEqual(posts().length, 0);
		assert.ok(!infos.some((m) => m.includes('they stay')), infos.join('\n'));
	});

	test('DEPLOY_ANYWAY then the cluster\'s rejection: shown as 5.2 shows it, nothing created', async () => {
		vilnius().missingComponents = { inputs: ['stdin'] };
		await connect();
		const doc = await openConfig(configFile, `${STDIN}# ${FAKE_LINT_MARKER}\n`);
		const before = vilnius().pipelines.length;
		script({ picks: ['rpc-vilnius'], inputs: ['orders'], actions: [DEPLOY_ANYWAY_ACTION] });
		const result = await vscode.commands.executeCommand<{ kind: string }>(DEPLOY_COMMAND, doc.uri);
		assert.strictEqual(result?.kind, 'rejected', errors.join('\n'));
		assert.ok(errors.some((e) => e.includes(`unable to infer component type: ${FAKE_LINT_MARKER}`) && e.endsWith('No pipeline was created.')), errors.join('\n'));
		assert.strictEqual(vilnius().pipelines.length, before, 'nothing created');
	});

	test('MISSING_COMPONENT nested: a processor in a switch case and a cache resource, with the local schema\'s catalogue; the entries go when the file closes', async () => {
		vilnius().missingComponents = { processors: ['sleep'], caches: ['memory'] };
		cloud().localCatalogue = () => componentCatalogue(servedSchema('4.112.0'));
		const text = [
			'input:', '  generate:', '    mapping: root = 1', 'pipeline:', '  processors:', '    - switch:', '        - check: this.a == 1',
			'          processors:', '            - sleep:', '                duration: 1s', 'output:', '  drop: {}', 'cache_resources:', '  - label: c', '    memory: {}', '',
		].join('\n');
		await connect();
		const doc = await openConfig(configFile, text);
		script({ picks: ['rpc-vilnius'], inputs: ['orders'], actions: [undefined] });
		assert.strictEqual((await vscode.commands.executeCommand<{ kind: string }>(DEPLOY_COMMAND, doc.uri))?.kind, 'checkStopped');
		assert.ok(await waitFor(() => checkEntries(doc).length === 2, 5_000), checkEntries(doc).join('\n'));
		assert.deepStrictEqual(checkEntries(doc), [
			'9:14-19: processor `sleep` is not available on rpc-vilnius (Redpanda Connect 4.115.0)',
			'15:4-10: cache `memory` is not available on rpc-vilnius (Redpanda Connect 4.115.0)',
		]);
		assert.strictEqual(posts().length, 0);
		await vscode.commands.executeCommand('workbench.action.closeAllEditors');
		// Closing the editor does not close the document at once; it goes when VS Code closes it.
		await waitFor(() => !vscode.workspace.textDocuments.some((d) => d.uri.toString() === doc.uri.toString()), 10_000);
		if (!vscode.workspace.textDocuments.some((d) => d.uri.toString() === doc.uri.toString())) {
			assert.ok(await waitFor(() => vscode.languages.getDiagnostics(doc.uri).every((d) => d.source !== CHECK_SOURCE), 5_000), 'gone when the file closes');
		}
	});

	test('MISSING_BLOBLANG: a function and a method the cluster lacks, on the call\'s line; Escape sends nothing', async () => {
		vilnius().missingComponents = { bloblang_functions: ['uuid_v4'], bloblang_methods: ['uppercase'] };
		const text = ['input:', '  generate:', '    interval: 5s', '    mapping: |', '      root.id = uuid_v4()', '      root.n = "a".uppercase()', 'output:', '  drop: {}', ''].join('\n');
		await connect();
		const doc = await openConfig(configFile, text);
		script({ picks: ['rpc-vilnius'], inputs: ['orders'], actions: [undefined] });
		const result = await vscode.commands.executeCommand<{ kind: string; findings?: string[] }>(DEPLOY_COMMAND, doc.uri);
		assert.strictEqual(result?.kind, 'checkStopped');
		assert.deepStrictEqual(result?.findings, [
			'line 5: Bloblang function `uuid_v4()` is not available on rpc-vilnius',
			'line 6: Bloblang method `.uppercase()` is not available on rpc-vilnius',
		]);
		assert.ok(await waitFor(() => checkEntries(doc).length === 2, 5_000));
		assert.deepStrictEqual(checkEntries(doc), [
			'5:16-23: Bloblang function `uuid_v4()` is not available on rpc-vilnius',
			'6:19-28: Bloblang method `.uppercase()` is not available on rpc-vilnius',
		]);
		assert.strictEqual(posts().length, 0);
	});

	test('LINT_ERROR: a local lint error is a finding with the same message; warnings only: no finding, no prompt', async () => {
		cloud().lint = async () => ({ kind: 'findings', findings: [finding(3, 'field interval is invalid')], logLines: [] });
		await connect();
		const doc = await openConfig(configFile);
		script({ picks: ['rpc-vilnius'], inputs: ['orders'], actions: [undefined] });
		const result = await vscode.commands.executeCommand<{ kind: string; findings?: string[] }>(DEPLOY_COMMAND, doc.uri);
		assert.strictEqual(result?.kind, 'checkStopped');
		assert.deepStrictEqual(errors, ['orders.yaml may not run on rpc-vilnius: line 3: field interval is invalid. Nothing was sent.']);
		assert.ok(await waitFor(() => checkEntries(doc).length === 1, 5_000));
		assert.deepStrictEqual(checkEntries(doc), ['3:0-16: field interval is invalid'], 'on its whole line');
		assert.strictEqual(posts().length, 0);

		errors.length = 0;
		cloud().lint = async () => ({ kind: 'findings', findings: [{ ...finding(3, 'field interval is deprecated'), severity: 'warning' }], logLines: [] });
		script({ picks: ['rpc-vilnius'], inputs: ['orders'] });
		assert.strictEqual((await vscode.commands.executeCommand<{ kind: string }>(DEPLOY_COMMAND, doc.uri))?.kind, 'final', errors.join('\n'));
		assert.deepStrictEqual(errors, []);
		assert.deepStrictEqual(checkEntries(doc), [], 'cleared at the next deploy');
		assert.strictEqual(posts().length, 1);
	});

	test('NO_BINARY: the lint skipped with one note in the output channel; the cluster check still runs', async () => {
		cloud().lint = async () => ({ kind: 'skipped' });
		vilnius().missingComponents = { inputs: ['stdin'] };
		await connect();
		const doc = await openConfig(configFile, STDIN);
		const outputBefore = api().outputLines().length;
		script({ picks: ['rpc-vilnius'], inputs: ['orders'], actions: [undefined] });
		assert.strictEqual((await vscode.commands.executeCommand<{ kind: string }>(DEPLOY_COMMAND, doc.uri))?.kind, 'checkStopped');
		const notes = api().outputLines().slice(outputBefore).filter((l) => l.includes('was not linted before the deploy'));
		assert.deepStrictEqual(notes, ['Redpanda Cloud: no usable local Redpanda Connect binary, so orders.yaml was not linted before the deploy; the check against rpc-vilnius still runs.']);
		assert.ok(errors[0]?.includes('input `stdin` is not available on rpc-vilnius'), errors.join('\n'));
		// Clean otherwise: deployed without a prompt (ticket 43: a config with no local-only part, as `stdin` now warns).
		vilnius().missingComponents = undefined;
		await editConfig(doc, CONFIG);
		errors.length = 0;
		script({ picks: ['rpc-vilnius'], inputs: ['orders'] });
		assert.strictEqual((await vscode.commands.executeCommand<{ kind: string }>(DEPLOY_COMMAND, doc.uri))?.kind, 'final', errors.join('\n'));
		assert.deepStrictEqual(errors, []);
	});

	test('LIST_FAILS: the API\'s message with Deploy anyway, the lint still counts; Escape sends nothing; Deploy anyway sends it', async () => {
		vilnius().componentsError = { status: 403, body: { code: 'PERMISSION_DENIED', message: 'you are not authorized to call this endpoint', details: [] } };
		cloud().lint = async () => ({ kind: 'findings', findings: [finding(3, 'field interval is invalid')], logLines: [] });
		await connect();
		const doc = await openConfig(configFile);
		script({ picks: ['rpc-vilnius'], inputs: ['orders'], actions: [undefined] });
		const result = await vscode.commands.executeCommand<{ kind: string; listError?: string }>(DEPLOY_COMMAND, doc.uri);
		assert.strictEqual(result?.kind, 'checkStopped');
		assert.match(result?.listError ?? '', /you are not authorized to call this endpoint/);
		assert.strictEqual(errors.length, 1, errors.join('\n'));
		assert.match(errors[0], /^Could not read the components of rpc-vilnius, so orders\.yaml was not checked against it: .*you are not authorized to call this endpoint.* The local lint found: line 3: field interval is invalid\. Nothing was sent\.$/);
		assert.deepStrictEqual(errorActions.slice(-1), [[DEPLOY_ANYWAY_ACTION]]);
		assert.strictEqual(posts().length, 0);
		cloud().lint = CLEAN_LINT;
		errors.length = 0;
		script({ picks: ['rpc-vilnius'], inputs: ['orders'], actions: [DEPLOY_ANYWAY_ACTION] });
		assert.strictEqual((await vscode.commands.executeCommand<{ kind: string }>(DEPLOY_COMMAND, doc.uri))?.kind, 'final', errors.join('\n'));
		assert.match(errors[0] ?? '', /^Could not read the components of rpc-vilnius, so orders\.yaml was not checked against it: .*\. Nothing was sent\.$/, 'no lint part with a clean lint');
		assert.strictEqual(posts().length, 1);
	});

	test('VERSIONS: cluster 4.115.0 and local 4.120.0 are named in the message; equal or unknown are not', async () => {
		vilnius().missingComponents = { inputs: ['stdin'] };
		await connect();
		const doc = await openConfig(configFile, STDIN);
		for (const [local, named] of [['4.120.0', true], ['4.115.0', false], [undefined, false]] as const) {
			cloud().localVersion = () => local;
			errors.length = 0;
			script({ picks: ['rpc-vilnius'], inputs: ['orders'], actions: [undefined] });
			assert.strictEqual((await vscode.commands.executeCommand<{ kind: string }>(DEPLOY_COMMAND, doc.uri))?.kind, 'checkStopped');
			assert.strictEqual(errors[0]?.includes('rpc-vilnius runs Redpanda Connect 4.115.0; this machine has 4.120.0.'), named, `${local}: ${errors[0]}`);
		}
	});

	test('CLEAN: every component and function offered, lint clean: no finding, no prompt, deployed as before', async () => {
		await connect();
		const doc = await openConfig(configFile);
		script({ picks: ['rpc-vilnius'], inputs: ['orders'] });
		assert.strictEqual((await vscode.commands.executeCommand<{ kind: string }>(DEPLOY_COMMAND, doc.uri))?.kind, 'final', errors.join('\n'));
		assert.deepStrictEqual(errors, []);
		assert.deepStrictEqual(checkEntries(doc), []);
		assert.strictEqual(componentReads().length, 1);
	});

	// --- ticket 43: the config's local-only parts ---

	const LOCAL_TEXT = ' runs on this machine; on Redpanda Cloud it cannot work as it does locally';
	const STDIN_FILE = ['input:', '  stdin: {}', 'output:', '  file:', '    path: out.txt', ''].join('\n');

	test('WARN_ONLY 43: stdin and file the cluster lists: a Warning on each line, one message naming them with Deploy anyway; Escape sends nothing; Deploy anyway sends it', async () => {
		await connect();
		const doc = await openConfig(configFile, STDIN_FILE);
		const outputBefore = api().outputLines().length;
		script({ picks: ['rpc-vilnius'], inputs: ['orders'], actions: [undefined] });
		const stopped = await vscode.commands.executeCommand<{ kind: string; findings?: string[]; warnings?: string[] }>(DEPLOY_COMMAND, doc.uri);
		assert.strictEqual(stopped?.kind, 'checkStopped', [...errors, ...infos].join('\n'));
		assert.deepStrictEqual(stopped?.findings, []);
		assert.deepStrictEqual(stopped?.warnings, [`line 2: input \`stdin\`${LOCAL_TEXT}`, `line 4: output \`file\`${LOCAL_TEXT}`]);
		const logged = api().outputLines().slice(outputBefore);
		assert.ok(logged.includes('Redpanda Cloud: orders.yaml uses 2 local-only parts.'), logged.join('\n'));
		assert.ok(!logged.some((l) => l.includes('found 0 problems')), logged.join('\n'));
		assert.deepStrictEqual(errors, []);
		assert.deepStrictEqual(infos.slice(-1), [
			'orders.yaml uses parts that run on this machine and cannot work on Redpanda Cloud as they do locally: line 2: input `stdin`; line 4: output `file`. Nothing was sent.',
		]);
		assert.deepStrictEqual(infoActions.slice(-1), [[DEPLOY_ANYWAY_ACTION]]);
		assert.strictEqual(posts().length, 0, 'Escape: nothing sent');
		assert.deepStrictEqual(fake.requests.slice(firstRequest).filter((r) => r.url.includes('/v1/secrets')), [], 'before the secrets');
		assert.ok(await waitFor(() => checkEntries(doc).length === 2, 5_000), checkEntries(doc).join('\n'));
		assert.deepStrictEqual(checkEntries(doc), [`warning 2:2-7: input \`stdin\`${LOCAL_TEXT}`, `warning 4:2-6: output \`file\`${LOCAL_TEXT}`]);
		assert.strictEqual(componentReads().length, 1, 'the list is read once per deploy');
		assert.ok(api().outputLines().some((l) => l.includes(`orders.yaml: line 4: output \`file\`${LOCAL_TEXT}`)));

		script({ picks: ['rpc-vilnius'], inputs: ['orders'], actions: [DEPLOY_ANYWAY_ACTION] });
		assert.strictEqual((await vscode.commands.executeCommand<{ kind: string }>(DEPLOY_COMMAND, doc.uri))?.kind, 'final', errors.join('\n'));
		assert.strictEqual(posts().length, 1, 'Deploy anyway: sent as before');
		assert.strictEqual(lastCreate()!.config_yaml, STDIN_FILE);
		assert.strictEqual(componentReads().length, 2);
	});

	test('MIXED 43: a missing processor and an http_server input the cluster lists: the error and the Warning, one error message with the error clause as today, then the part', async () => {
		vilnius().missingComponents = { processors: ['sleep'] };
		const text = ['input:', '  http_server:', '    path: /post', 'pipeline:', '  processors:', '    - sleep:', '        duration: 1s', 'output:', '  drop: {}', ''].join('\n');
		await connect();
		const doc = await openConfig(configFile, text);
		script({ picks: ['rpc-vilnius'], inputs: ['orders'], actions: [undefined] });
		const stopped = await vscode.commands.executeCommand<{ kind: string; findings?: string[]; warnings?: string[] }>(DEPLOY_COMMAND, doc.uri);
		assert.strictEqual(stopped?.kind, 'checkStopped', errors.join('\n'));
		const error = 'line 6: processor `sleep` is not available on rpc-vilnius (Redpanda Connect 4.115.0)';
		assert.deepStrictEqual(stopped?.findings, [error]);
		assert.deepStrictEqual(stopped?.warnings, [`line 2: input \`http_server\`${LOCAL_TEXT}`]);
		assert.deepStrictEqual(errors, [
			`orders.yaml may not run on rpc-vilnius: ${error}. This part runs on this machine and cannot work on Redpanda Cloud as it does locally: line 2: input \`http_server\`. Nothing was sent.`,
		]);
		assert.deepStrictEqual(errorActions.slice(-1), [[DEPLOY_ANYWAY_ACTION]]);
		assert.deepStrictEqual(infos.filter((m) => m.includes('on this machine')), [], 'one prompt');
		assert.ok(await waitFor(() => checkEntries(doc).length === 2, 5_000), checkEntries(doc).join('\n'));
		assert.deepStrictEqual(checkEntries(doc), [`warning 2:2-13: input \`http_server\`${LOCAL_TEXT}`, `6:6-11: ${error.slice('line 6: '.length)}`], 'in line order');
		assert.strictEqual(posts().length, 0);
	});

	test('ALREADY_ERROR 43: stdin the cluster leaves out: the 5.8 error only, its message as today, no Warning for it', async () => {
		vilnius().missingComponents = { inputs: ['stdin'] };
		await connect();
		const doc = await openConfig(configFile, STDIN);
		script({ picks: ['rpc-vilnius'], inputs: ['orders'], actions: [undefined] });
		const stopped = await vscode.commands.executeCommand<{ kind: string; findings?: string[]; warnings?: string[] }>(DEPLOY_COMMAND, doc.uri);
		const expected = 'line 2: input `stdin` is not available on rpc-vilnius (Redpanda Connect 4.115.0)';
		assert.deepStrictEqual(stopped?.findings, [expected]);
		assert.strictEqual(stopped?.warnings, undefined);
		assert.deepStrictEqual(errors, [`orders.yaml may not run on rpc-vilnius: ${expected}. Nothing was sent.`]);
		assert.ok(await waitFor(() => checkEntries(doc).length === 1, 5_000));
		assert.deepStrictEqual(checkEntries(doc), ['2:2-7: input `stdin` is not available on rpc-vilnius (Redpanda Connect 4.115.0)']);
	});

	test('LISTED 43: a stdin config the cluster lists gets no Error entry, only the Warning', async () => {
		await connect();
		const doc = await openConfig(configFile, STDIN);
		script({ picks: ['rpc-vilnius'], inputs: ['orders'], actions: [undefined] });
		assert.strictEqual((await vscode.commands.executeCommand<{ kind: string }>(DEPLOY_COMMAND, doc.uri))?.kind, 'checkStopped');
		assert.ok(await waitFor(() => checkEntries(doc).length === 1, 5_000), checkEntries(doc).join('\n'));
		assert.deepStrictEqual(checkEntries(doc), [`warning 2:2-7: input \`stdin\`${LOCAL_TEXT}`]);
		assert.deepStrictEqual(errors, []);
	});

	test('LINT_AND_LOCAL 43: a lint error and local-only parts: one error prompt, the lint clause then the parts clause', async () => {
		cloud().lint = async () => ({ kind: 'findings', findings: [finding(5, 'field path is invalid')], logLines: [] });
		await connect();
		const doc = await openConfig(configFile, STDIN_FILE);
		script({ picks: ['rpc-vilnius'], inputs: ['orders'], actions: [undefined] });
		const stopped = await vscode.commands.executeCommand<{ kind: string; findings?: string[]; warnings?: string[] }>(DEPLOY_COMMAND, doc.uri);
		assert.strictEqual(stopped?.kind, 'checkStopped');
		assert.deepStrictEqual(stopped?.findings, ['line 5: field path is invalid']);
		assert.deepStrictEqual(errors, [
			'orders.yaml may not run on rpc-vilnius: line 5: field path is invalid. These parts run on this machine and cannot work on Redpanda Cloud as they do locally: line 2: input `stdin`; line 4: output `file`. Nothing was sent.',
		]);
		assert.deepStrictEqual(errorActions.slice(-1), [[DEPLOY_ANYWAY_ACTION]]);
		assert.deepStrictEqual(infos.filter((m) => m.includes('on this machine')), [], 'one prompt');
		assert.strictEqual(posts().length, 0);
	});

	test('CAPPED 43: six local-only parts the cluster lists: five named, the sixth counted', async () => {
		const text = [
			'input:', '  stdin: {}', 'pipeline:', '  processors:', '    - command: {}', '    - subprocess: {}', '    - command: {}', '    - subprocess: {}',
			'output:', '  stdout: {}', '',
		].join('\n');
		await connect();
		const doc = await openConfig(configFile, text);
		script({ picks: ['rpc-vilnius'], inputs: ['orders'], actions: [undefined] });
		const stopped = await vscode.commands.executeCommand<{ kind: string; warnings?: string[] }>(DEPLOY_COMMAND, doc.uri);
		assert.strictEqual(stopped?.kind, 'checkStopped');
		assert.strictEqual(stopped?.warnings?.length, 6);
		assert.deepStrictEqual(infos.slice(-1), [
			'orders.yaml uses parts that run on this machine and cannot work on Redpanda Cloud as they do locally: line 2: input `stdin`; line 5: processor `command`; '
			+ 'line 6: processor `subprocess`; line 7: processor `command`; line 8: processor `subprocess`; and 1 more (see the Problems panel). Nothing was sent.',
		]);
		assert.ok(await waitFor(() => checkEntries(doc).length === 6, 5_000), checkEntries(doc).join('\n'));
	});

	test('NESTED 43: a command processor in a switch case is a Warning on its line, with the cluster\'s catalogue and with the local schema\'s', async () => {
		const text = [
			'input:', '  generate:', '    mapping: root = 1', 'pipeline:', '  processors:', '    - switch:', '        - check: this.a == 1',
			'          processors:', '            - command:', '                name: ls', 'output:', '  drop: {}', '',
		].join('\n');
		await connect();
		const doc = await openConfig(configFile, text);
		for (const local of [undefined, componentCatalogue(servedSchema('4.112.0'))]) {
			cloud().localCatalogue = () => local;
			infos.length = 0;
			script({ picks: ['rpc-vilnius'], inputs: ['orders'], actions: [undefined] });
			assert.strictEqual((await vscode.commands.executeCommand<{ kind: string }>(DEPLOY_COMMAND, doc.uri))?.kind, 'checkStopped');
			assert.ok(await waitFor(() => checkEntries(doc).length === 1, 5_000), checkEntries(doc).join('\n'));
			assert.deepStrictEqual(checkEntries(doc), [`warning 9:14-21: processor \`command\`${LOCAL_TEXT}`]);
			assert.deepStrictEqual(infos.slice(-1), [
				'orders.yaml uses a part that runs on this machine and cannot work on Redpanda Cloud as it does locally: line 9: processor `command`. Nothing was sent.',
			]);
		}
		assert.strictEqual(posts().length, 0);
	});

	test('CLEARED 43: the Warnings go when the file changes, at the next deploy, and when the file closes', async () => {
		await connect();
		const doc = await openConfig(configFile, STDIN_FILE);
		const deploy = async () => {
			script({ picks: ['rpc-vilnius'], inputs: ['orders'], actions: [undefined] });
			assert.strictEqual((await vscode.commands.executeCommand<{ kind: string }>(DEPLOY_COMMAND, doc.uri))?.kind, 'checkStopped');
		};
		await deploy();
		assert.ok(await waitFor(() => checkEntries(doc).length === 2, 5_000), checkEntries(doc).join('\n'));
		await editConfig(doc, `${STDIN_FILE}# changed\n`);
		assert.ok(await waitFor(() => checkEntries(doc).length === 0, 5_000), 'gone when the file changes');

		await deploy();
		assert.ok(await waitFor(() => checkEntries(doc).length === 2, 5_000), checkEntries(doc).join('\n'));
		// The next deploy replaces them: both parts now missing on the cluster, only the errors.
		vilnius().missingComponents = { inputs: ['stdin'], outputs: ['file'] };
		await deploy();
		assert.ok(await waitFor(() => checkEntries(doc).every((e) => !e.startsWith('warning ')), 5_000), checkEntries(doc).join('\n'));
		assert.deepStrictEqual(checkEntries(doc), [
			'2:2-7: input `stdin` is not available on rpc-vilnius (Redpanda Connect 4.115.0)',
			'4:2-6: output `file` is not available on rpc-vilnius (Redpanda Connect 4.115.0)',
		], 'the next deploy\'s entries only');
		vilnius().missingComponents = undefined;
		await deploy();
		assert.ok(await waitFor(() => checkEntries(doc).every((e) => e.startsWith('warning ')) && checkEntries(doc).length === 2, 5_000), checkEntries(doc).join('\n'));

		await vscode.commands.executeCommand('workbench.action.closeAllEditors');
		// Closing the editor does not close the document at once; it goes when VS Code closes it.
		await waitFor(() => !vscode.workspace.textDocuments.some((d) => d.uri.toString() === doc.uri.toString()), 10_000);
		if (!vscode.workspace.textDocuments.some((d) => d.uri.toString() === doc.uri.toString())) {
			assert.ok(await waitFor(() => vscode.languages.getDiagnostics(doc.uri).every((d) => d.source !== CHECK_SOURCE), 5_000), 'gone when the file closes');
		}
		assert.strictEqual(posts().length, 0);
	});

	test('NO_CATALOGUE 43: the list fails and no local schema: the list-failure message as today, no Warning; with a local schema the parts are named too', async () => {
		vilnius().componentsError = { status: 403, body: { code: 'PERMISSION_DENIED', message: 'you are not authorized to call this endpoint', details: [] } };
		await connect();
		const doc = await openConfig(configFile, STDIN_FILE);
		script({ picks: ['rpc-vilnius'], inputs: ['orders'], actions: [undefined] });
		const stopped = await vscode.commands.executeCommand<{ kind: string; findings?: string[]; warnings?: string[] }>(DEPLOY_COMMAND, doc.uri);
		assert.strictEqual(stopped?.kind, 'checkStopped');
		assert.deepStrictEqual(stopped?.findings, []);
		assert.strictEqual(stopped?.warnings, undefined);
		assert.strictEqual(errors.length, 1, errors.join('\n'));
		assert.match(errors[0], /^Could not read the components of rpc-vilnius, so orders\.yaml was not checked against it: .*you are not authorized to call this endpoint.*\. Nothing was sent\.$/);
		assert.ok(!errors[0].includes('on this machine'), errors[0]);
		assert.deepStrictEqual(checkEntries(doc), []);

		cloud().localCatalogue = () => componentCatalogue(servedSchema('4.112.0'));
		errors.length = 0;
		const outputBefore = api().outputLines().length;
		script({ picks: ['rpc-vilnius'], inputs: ['orders'], actions: [undefined] });
		assert.strictEqual((await vscode.commands.executeCommand<{ kind: string }>(DEPLOY_COMMAND, doc.uri))?.kind, 'checkStopped');
		const logged = api().outputLines().slice(outputBefore);
		assert.ok(logged.includes('Redpanda Cloud: the check of orders.yaml against rpc-vilnius found 0 problems.'), logged.join('\n'));
		assert.ok(logged.includes('Redpanda Cloud: orders.yaml uses 2 local-only parts.'), logged.join('\n'));
		assert.strictEqual(errors.length, 1, errors.join('\n'));
		assert.match(errors[0], /\. These parts run on this machine and cannot work on Redpanda Cloud as they do locally: line 2: input `stdin`; line 4: output `file`\. Nothing was sent\.$/);
		assert.ok(await waitFor(() => checkEntries(doc).length === 2, 5_000), checkEntries(doc).join('\n'));
		assert.strictEqual(posts().length, 0);
	});

	// --- bug 45 (group A): a second deploy, a stale target, old states, what was sent ---

	const vilniusPipeline = () => fake.cluster(VILNIUS_ID).pipelines[0];
	/** Runs `body` once, while the next size pick is open. */
	const onceDuringUnits = (body: () => Promise<void>) => {
		duringUnits = async () => {
			duringUnits = undefined;
			await body();
		};
	};
	/** Stops the mapped pipeline in the fake (its GETs then keep the state). */
	const stopInFake = () => {
		const p = vilniusPipeline();
		p.state = 'STATE_STOPPED';
		p.sequence = [];
		return p;
	};

	test('DOUBLE 45: a second Deploy of the same file while one waits (by URI, from the active editor and the row\'s Deploy again) is refused, nothing sent by it; the first ends alone; after a result, Escape or a thrown error the file deploys again', async () => {
		inWorkspace();
		await connect();
		const doc = await openConfig(configFile);
		script({ picks: ['rpc-vilnius'], inputs: ['orders'] });
		const seconds: ({ kind: string } | undefined)[] = [];
		let requestsDuring = -1;
		onceDuringUnits(async () => {
			const at = fake.requests.length;
			seconds.push(await vscode.commands.executeCommand<{ kind: string }>(DEPLOY_COMMAND, doc.uri));
			seconds.push(await vscode.commands.executeCommand<{ kind: string }>(DEPLOY_COMMAND));
			requestsDuring = fake.requests.length - at;
		});
		const first = await vscode.commands.executeCommand<{ kind: string }>(DEPLOY_COMMAND, doc.uri);
		assert.strictEqual(first?.kind, 'final', errors.join('\n'));
		assert.deepStrictEqual(seconds.map((r) => r?.kind), ['notStarted', 'notStarted']);
		assert.strictEqual(requestsDuring, 0, 'nothing sent or read by the second');
		const refused = 'A deploy of orders.yaml is already running; this request was ignored. Nothing was sent.';
		assert.strictEqual(infos.filter((m) => m === refused).length, 2, infos.join('\n'));
		assert.strictEqual(posts().length, 1, 'one pipeline created');
		assert.strictEqual(fake.cluster(VILNIUS_ID).pipelines.length, 1);
		assert.strictEqual(unitsAsked, 1, 'the second asked nothing');

		// After a result: deployed again (unchanged); the row's Deploy again meanwhile is refused the same way.
		script({});
		let fromRow: { kind: string } | undefined;
		onceDuringUnits(async () => {
			fromRow = await run(DEPLOY_AGAIN_COMMAND, pipelineRow('orders')!.node);
		});
		assert.strictEqual(await deployNow(doc), 'unchanged', errors.join('\n'));
		assert.strictEqual(fromRow?.kind, 'notStarted');
		assert.strictEqual(infos.filter((m) => m === refused).length, 3, infos.join('\n'));
		assert.strictEqual(unitsAsked, 1, 'the row\'s deploy asked nothing');
		// After Escape.
		script({ units: [undefined] });
		assert.strictEqual(await deployNow(doc), 'notStarted');
		script({});
		assert.strictEqual(await deployNow(doc), 'unchanged', errors.join('\n'));
		// After a thrown error.
		script({});
		onceDuringUnits(async () => {
			throw new Error('a prompt broke');
		});
		assert.strictEqual(await deployNow(doc), 'failed');
		script({});
		assert.strictEqual(await deployNow(doc), 'unchanged', errors.join('\n'));
		assert.strictEqual(infos.filter((m) => m === refused).length, 3, 'never refused after it ended');
	});

	test('OTHER_FILE 45: a deploy of another file while one waits runs as today', async () => {
		const otherFile = path.join(dir, 'other.yaml');
		try {
			await connect();
			const other = await openConfig(otherFile);
			const doc = await openConfig(configFile);
			script({ picks: ['rpc-vilnius', 'rpc-vilnius'], inputs: ['orders', 'other'] });
			let second: { kind: string } | undefined;
			onceDuringUnits(async () => {
				second = await vscode.commands.executeCommand<{ kind: string }>(DEPLOY_COMMAND, other.uri);
			});
			const first = await vscode.commands.executeCommand<{ kind: string }>(DEPLOY_COMMAND, doc.uri);
			assert.strictEqual(first?.kind, 'final', errors.join('\n'));
			assert.strictEqual(second?.kind, 'final', errors.join('\n'));
			assert.deepStrictEqual(fake.cluster(VILNIUS_ID).pipelines.map((p) => p.display_name).sort(), ['orders', 'other']);
			assert.ok(!infos.some((m) => m.includes('is already running')), infos.join('\n'));
		} finally {
			fs.rmSync(otherFile, { force: true });
		}
	});

	test('SENT_UNCHANGED 45: the config unchanged, a missing secret created: the log and message name it, never "nothing was sent"', async () => {
		const doc = await openForSecrets(usingSecrets('NEWSEC_45'));
		script({ picks: ['rpc-vilnius'], inputs: ['orders', SECRET_VALUES.unchanged45a], choices: [ADD_NOW_ACTION] });
		assert.strictEqual(await deployNow(doc), 'final', errors.join('\n'));
		vilnius().secrets!.delete('NEWSEC_45');
		const outputBefore = api().outputLines().length;
		script({ inputs: [SECRET_VALUES.unchanged45b], choices: [ADD_NOW_ACTION] });
		const result = await vscode.commands.executeCommand<{ kind: string; createdSecrets?: string[] }>(DEPLOY_COMMAND, doc.uri);
		assert.strictEqual(result?.kind, 'unchanged', errors.join('\n'));
		assert.deepStrictEqual(result?.createdSecrets, ['NEWSEC_45']);
		assert.strictEqual(vilnius().secrets!.get('NEWSEC_45'), SECRET_VALUES.unchanged45b);
		assert.strictEqual(puts().length, 0);
		assert.deepStrictEqual(infos.slice(-1), ['Pipeline orders on rpc-vilnius is already deployed from orders.yaml, so it was not updated; created NEWSEC_45 on rpc-vilnius.']);
		const lines = api().outputLines().slice(outputBefore);
		assert.ok(lines.some((l) => l.endsWith('; created NEWSEC_45 on rpc-vilnius, nothing else was sent.')), lines.join('\n'));
		assert.ok(!lines.some((l) => l.includes('nothing was sent')), lines.join('\n'));
	});

	test('SENT_FAILED 45: secrets created, then the create rejected or failing: the message names the secrets created, with the API\'s message', async () => {
		const doc = await openForSecrets(usingSecrets('FAILSEC_45').replace('  generate:', `  ${FAKE_LINT_MARKER}: {}\n  generate:`));
		const outputBefore = api().outputLines().length;
		script({ picks: ['rpc-vilnius'], inputs: ['orders', SECRET_VALUES.rejected45], choices: [ADD_NOW_ACTION] });
		const rejected = await vscode.commands.executeCommand<{ kind: string; createdSecrets?: string[] }>(DEPLOY_COMMAND, doc.uri);
		assert.strictEqual(rejected?.kind, 'rejected', errors.join('\n'));
		assert.deepStrictEqual(rejected?.createdSecrets, ['FAILSEC_45']);
		assert.match(errors[errors.length - 1], new RegExp(`unable to infer component type: ${FAKE_LINT_MARKER}.*No pipeline was created\\. Created FAILSEC_45 on rpc-vilnius; they stay\\.$`));
		assert.ok(api().outputLines().slice(outputBefore).some((l) => l.includes('rejected orders.yaml') && l.endsWith('Created FAILSEC_45 on rpc-vilnius; they stay.')));

		await editConfig(doc, usingSecrets('FAILSEC2_45'));
		fake.failures = [{
			when: (r) => r.method === 'POST' && r.url.endsWith('/v1/redpanda-connect/pipelines'),
			status: 503, body: { code: 'UNAVAILABLE', message: 'the data plane is down', details: [] }, times: 5,
		}];
		script({ picks: ['rpc-vilnius'], inputs: ['orders', SECRET_VALUES.failed45], choices: [ADD_NOW_ACTION] });
		const failed = await vscode.commands.executeCommand<{ kind: string; createdSecrets?: string[] }>(DEPLOY_COMMAND, doc.uri);
		assert.strictEqual(failed?.kind, 'failed', errors.join('\n'));
		assert.deepStrictEqual(failed?.createdSecrets, ['FAILSEC2_45']);
		const last = errors[errors.length - 1];
		assert.ok(last.startsWith('Deploying orders.yaml as orders on rpc-vilnius failed: ') && last.includes('the data plane is down'), last);
		assert.ok(last.endsWith('Created FAILSEC2_45 on rpc-vilnius; they stay.'), last);
		assert.strictEqual(fake.cluster(VILNIUS_ID).pipelines.length, 0);
	});

	test('STARTED_MEANWHILE 45: a stopped mapped pipeline started elsewhere while Deploy waits: read again, the restart confirmed; declined keeps the secrets created; confirmed restarts it', async () => {
		const { doc } = await deployOnce();
		const p = stopInFake();
		const startMeanwhile = () => onceDuringUnits(async () => {
			p.state = 'STATE_RUNNING';
		});
		await editConfig(doc, CONFIG.replace('interval: 5s', 'interval: 6s'));
		script({ confirms: [undefined] });
		startMeanwhile();
		assert.strictEqual(await deployNow(doc), 'notStarted');
		assert.strictEqual(confirmed.length, 1, 'the restart is asked');
		assert.deepStrictEqual(confirmed[0].actions, [REPLACE_ACTION]);
		assert.match(confirmed[0].message, /^Pipeline orders on rpc-vilnius is running\. Replacing its config with orders\.yaml/);
		assert.strictEqual(puts().length, 0);

		stopInFake();
		await editConfig(doc, usingSecrets('MEANWHILE_45'));
		script({ confirms: [undefined], choices: [ADD_NOW_ACTION], inputs: [SECRET_VALUES.meanwhile45] });
		startMeanwhile();
		assert.strictEqual(await deployNow(doc), 'notStarted');
		assert.ok(infos.includes('Created MEANWHILE_45 on rpc-vilnius; they stay. The pipeline was not updated.'), infos.join('\n'));
		assert.strictEqual(vilnius().secrets!.get('MEANWHILE_45'), SECRET_VALUES.meanwhile45);
		assert.strictEqual(puts().length, 0);

		stopInFake();
		script({ confirms: [REPLACE_ACTION] });
		startMeanwhile();
		const result = await vscode.commands.executeCommand<{ kind: string; state?: string }>(DEPLOY_COMMAND, doc.uri);
		assert.strictEqual(result?.kind, 'final', errors.join('\n'));
		assert.strictEqual(result?.state, 'STATE_RUNNING');
		assert.strictEqual(confirmed.length, 1);
		assert.strictEqual(puts().length, 1);
		assert.ok(progressReports.includes('waiting for the restart…'), progressReports.join(', '));
	});

	test('RETAGGED 45: description and tags changed elsewhere while Deploy waits: the update keeps the current ones', async () => {
		const { doc } = await deployOnce();
		const p = stopInFake();
		const changed = CONFIG.replace('interval: 5s', 'interval: 8s');
		await editConfig(doc, changed);
		script({});
		onceDuringUnits(async () => {
			p.description = 'changed meanwhile';
			p.tags = { ...p.tags, team: 'meanwhile' };
		});
		assert.strictEqual(await deployNow(doc), 'final', errors.join('\n'));
		assert.deepStrictEqual(JSON.parse(puts()[0].body), {
			display_name: 'orders', description: 'changed meanwhile', config_yaml: changed, resources: resourcesOf(1),
			tags: { [CONFIG_TAG]: 'orders.yaml', team: 'meanwhile' },
		});
	});

	test('CHANGED_MEANWHILE 45: as deployed on the first read, changed elsewhere while Deploy waits: read again, not "nothing changed"; the update is sent', async () => {
		const { doc, id } = await deployOnce();
		const p = vilniusPipeline();
		script({ confirms: [REPLACE_ACTION] });
		onceDuringUnits(async () => {
			p.config_yaml = CONFIG.replace('interval: 5s', 'interval: 13s');
		});
		const result = await vscode.commands.executeCommand<{ kind: string; pipelineId?: string }>(DEPLOY_COMMAND, doc.uri);
		assert.strictEqual(result?.kind, 'final', errors.join('\n'));
		assert.strictEqual(result?.pipelineId, id);
		assert.ok(!infos.some((m) => m.includes('nothing changed')), infos.join('\n'));
		assert.strictEqual(confirmed.length, 1, 'running: the restart confirmed');
		assert.deepStrictEqual(puts().map((r) => JSON.parse(r.body).config_yaml), [CONFIG]);
	});

	test('GONE 45: the mapped pipeline deleted while Deploy waits: offered to be created anew, as a mapped pipeline found gone', async () => {
		const { doc, id } = await deployOnce();
		stopInFake();
		const changed = CONFIG.replace('interval: 5s', 'interval: 4s');
		await editConfig(doc, changed);
		script({ actions: [CREATE_NEW_PIPELINE_ACTION], inputs: [(o) => o.value] });
		onceDuringUnits(async () => {
			fake.cluster(VILNIUS_ID).pipelines = [];
		});
		const result = await vscode.commands.executeCommand<{ kind: string; pipelineId?: string }>(DEPLOY_COMMAND, doc.uri);
		assert.strictEqual(result?.kind, 'final', errors.join('\n'));
		assert.ok(infos.some((m) => /^Pipeline orders, which orders\.yaml\.cloud\.json maps orders\.yaml to, is no longer on rpc-vilnius\. Create a new pipeline\?$/.test(m)), infos.join('\n'));
		assert.strictEqual(asked[asked.length - 1].value, 'orders', 'the old name offered');
		assert.notStrictEqual(result?.pipelineId, id);
		assert.strictEqual(puts().length, 0);
		assert.strictEqual(posts().length, 2, 'deployOnce\'s and the new one');
		assert.strictEqual(lastCreate()!.config_yaml, changed);
		assert.strictEqual(JSON.parse(fs.readFileSync(sidecarFile(), 'utf8')).pipelineId, result?.pipelineId, 'the mapping rewritten');
	});

	test('ACCOUNT 45: the account changes during the prompts: the deploy stops before sending, said so; after a secret was created: named', async () => {
		const { doc } = await deployOnce();
		stopInFake();
		await editConfig(doc, CONFIG.replace('interval: 5s', 'interval: 3s'));
		script({});
		onceDuringUnits(async () => {
			await cloud().disconnect();
		});
		let before = fake.requests.length;
		assert.strictEqual(await deployNow(doc), 'notStarted');
		assert.ok(infos.includes('The Redpanda Cloud service account changed during the deploy of orders.yaml, so the deploy stopped. Nothing was sent.'), infos.join('\n'));
		assert.ok(nothingSentSince(before), 'nothing sent');
		assert.deepStrictEqual(errors, [], 'no failed read reported');
		await settleSecrets();

		await connect();
		await editConfig(doc, usingSecrets('ACCOUNT_45'));
		// The account is disconnected while the secret is being created.
		fake.failures = [{
			when: (r) => {
				if (r.method === 'POST' && /\/v1\/secrets$/.test(r.url)) {
					void cloud().disconnect();
				}
				return false;
			},
			status: 500, body: {},
		}];
		script({ choices: [ADD_NOW_ACTION], inputs: [SECRET_VALUES.account45] });
		before = fake.requests.length;
		const result = await vscode.commands.executeCommand<{ kind: string; createdSecrets?: string[] }>(DEPLOY_COMMAND, doc.uri);
		assert.strictEqual(result?.kind, 'notStarted', errors.join('\n'));
		assert.deepStrictEqual(result?.createdSecrets, ['ACCOUNT_45']);
		assert.strictEqual(vilnius().secrets!.get('ACCOUNT_45'), SECRET_VALUES.account45);
		assert.ok(infos.includes('The Redpanda Cloud service account changed during the deploy of orders.yaml, so the deploy stopped. Created ACCOUNT_45 on rpc-vilnius before that; they stay. Nothing more was sent.'), infos.join('\n'));
		assert.ok(fake.requests.slice(before).every((r) => r.method === 'GET' || r.url === '/oauth/token' || /\/v1\/secrets$/.test(r.url)), 'only the secret sent');
		assert.strictEqual(puts().length, 0);
		fake.failures = [];
		await settleSecrets();

		// Another service account connected during the prompts: stopped, nothing sent.
		await connect();
		await editConfig(doc, CONFIG.replace('interval: 5s', 'interval: 14s'));
		fake.otherClients.set('other-client-45', SECRET_VALUES.otherClient45);
		try {
			script({});
			onceDuringUnits(async () => {
				inputs.push('other-client-45', SECRET_VALUES.otherClient45);
				assert.strictEqual(await cloud().connect(), true, errors.join('\n'));
			});
			before = fake.requests.length;
			assert.strictEqual(await deployNow(doc), 'notStarted');
			assert.ok(infos.includes('The Redpanda Cloud service account changed during the deploy of orders.yaml, so the deploy stopped. Nothing was sent.'), infos.join('\n'));
			assert.ok(nothingSentSince(before), 'nothing sent');
			assert.strictEqual(puts().length, 0);
			await settleSecrets();
		} finally {
			fake.otherClients.clear();
		}

		// A Connect attempt that fails during the prompts leaves the account: the deploy goes on.
		await connect();
		const stopsBefore = infos.filter((m) => m.includes('service account changed')).length;
		script({});
		onceDuringUnits(async () => {
			inputs.push(CLIENT_ID, WRONG_SECRET);
			assert.strictEqual(await cloud().connect(), false);
		});
		assert.strictEqual(await deployNow(doc), 'final', errors.join('\n'));
		assert.strictEqual(infos.filter((m) => m.includes('service account changed')).length, stopsBefore, 'not stopped');
		assert.strictEqual(puts().length, 1, 'the update sent');
		await settleSecrets();
	});

	test('FROM_ERROR 45: an update of a pipeline in Error still answering Error: followed through the grace, then "still in Error, may be from before this deploy"; one that leaves Error: reported in its new state', async () => {
		const { doc } = await deployOnce();
		const p = vilniusPipeline();
		const inError = () => {
			p.state = 'STATE_ERROR';
			p.status = { error: 'old failure' };
			p.sequence = [];
		};
		inError();
		cloud().restartGraceMs = 300;
		await editConfig(doc, CONFIG.replace('interval: 5s', 'interval: 2s'));
		script({});
		const stale = await vscode.commands.executeCommand<{ kind: string; state?: string; error?: string; errorFromBefore?: boolean }>(DEPLOY_COMMAND, doc.uri);
		assert.strictEqual(stale?.kind, 'final', errors.join('\n'));
		assert.strictEqual(stale?.state, 'STATE_ERROR');
		assert.strictEqual(stale?.error, 'old failure');
		assert.strictEqual(stale?.errorFromBefore, true);
		assert.ok(progressReports.includes('waiting for the update…'), progressReports.join(', '));
		assert.deepStrictEqual(errors.slice(-1), ['Pipeline orders on rpc-vilnius is still in Error: old failure. The error shown may be from before this deploy.']);

		inError();
		fake.errorUpdateSequence = [{ state: 'STATE_ERROR', error: 'old failure' }, { state: 'STATE_STARTING' }, { state: 'STATE_RUNNING' }];
		cloud().restartGraceMs = 5_000;
		await editConfig(doc, CONFIG.replace('interval: 5s', 'interval: 1s'));
		script({});
		const left = await vscode.commands.executeCommand<{ kind: string; state?: string; errorFromBefore?: boolean }>(DEPLOY_COMMAND, doc.uri);
		assert.strictEqual(left?.kind, 'final', errors.join('\n'));
		assert.strictEqual(left?.state, 'STATE_RUNNING');
		assert.strictEqual(left?.errorFromBefore, undefined);
		assert.deepStrictEqual(infos.slice(-1), ['Updated pipeline orders on rpc-vilnius; it is running.']);
	});

	test('UNKNOWN 45: the follow sees a state the extension does not know: it ends at once, the result naming it', async () => {
		const { doc, id } = await deployOnce();
		const p = vilniusPipeline();
		p.state = 'STATE_PAUSED';
		p.sequence = [];
		await editConfig(doc, CONFIG.replace('interval: 5s', 'interval: 11s'));
		script({});
		const result = await vscode.commands.executeCommand<{ kind: string; state?: string }>(DEPLOY_COMMAND, doc.uri);
		assert.strictEqual(result?.kind, 'final', errors.join('\n'));
		assert.strictEqual(result?.state, 'STATE_PAUSED');
		const url = `/dp/${VILNIUS_ID}/v1/redpanda-connect/pipelines/${id}`;
		const afterPut = fake.requests.slice(fake.requests.findIndex((r) => r.method === 'PUT' && r.url === url) + 1);
		assert.ok(!afterPut.some((r) => r.method === 'GET' && r.url === url), 'not polled');
		assert.deepStrictEqual(infos.slice(-1), ['Updated pipeline orders on rpc-vilnius; it is STATE_PAUSED.']);
	});

	test('STOPPING 45: Stopping until the timeout: the message names the last state seen, not "still starting"', async () => {
		const { doc } = await deployOnce();
		const p = vilniusPipeline();
		p.state = 'STATE_STOPPING';
		p.sequence = [];
		cloud().timeoutMs = 300;
		await editConfig(doc, CONFIG.replace('interval: 5s', 'interval: 12s'));
		script({});
		const result = await vscode.commands.executeCommand<{ kind: string; state?: string }>(DEPLOY_COMMAND, doc.uri);
		assert.strictEqual(result?.kind, 'timedOut', errors.join('\n'));
		assert.strictEqual(result?.state, 'STATE_STOPPING');
		assert.deepStrictEqual(infos.slice(-1), ['Pipeline orders is still stopping on rpc-vilnius; the Cloud view shows its state.']);
	});

	// --- bug 47: the tag carries no local path, and each file keeps its own mapping ---

	test('ONE_FOLDER 47: in a one-folder workspace the tag is the folder-relative path, as before; the row shows the file; the mapping <file name>.cloud.json beside it', async () => {
		inWorkspace();
		await connect();
		const sub = path.join(dir, 'pipes');
		fs.mkdirSync(sub, { recursive: true });
		const file = path.join(sub, 'orders.yaml');
		try {
			const doc = await openConfig(file);
			script({ picks: ['rpc-vilnius'], inputs: ['piped'] });
			const result = await vscode.commands.executeCommand<{ kind: string; pipelineId?: string }>(DEPLOY_COMMAND, doc.uri);
			assert.strictEqual(result?.kind, 'final', errors.join('\n'));
			assert.deepStrictEqual(lastCreate()!.tags, { [CONFIG_TAG]: 'pipes/orders.yaml' });
			assert.strictEqual(JSON.parse(fs.readFileSync(path.join(sub, 'orders.yaml.cloud.json'), 'utf8')).pipelineId, result?.pipelineId);
			assert.strictEqual(pipelineRow('piped')!.description, 'Running · orders.yaml');
			assert.ok(pipelineRow('piped')!.tooltip.includes(`Deployed from ${file}.`), pipelineRow('piped')!.tooltip);
		} finally {
			await vscode.commands.executeCommand('workbench.action.closeAllEditors');
			fs.rmSync(sub, { recursive: true, force: true });
		}
	});

	test('TWO_EXTS 47: orders.yaml and orders.yml in one folder, each deployed: each its own pipeline and mapping (<file name>.cloud.json); deploying one again updates only its own', async () => {
		inWorkspace();
		const yml = path.join(dir, 'orders.yml');
		try {
			const { id } = await deployOnce();
			const other = await openConfig(yml, CONFIG.replace('interval: 5s', 'interval: 6s'));
			script({ picks: ['rpc-vilnius'], inputs: ['orders-yml'] });
			const second = await vscode.commands.executeCommand<{ kind: string; pipelineId?: string }>(DEPLOY_COMMAND, other.uri);
			assert.strictEqual(second?.kind, 'final', errors.join('\n'));
			assert.strictEqual(confirmed.length, 0, 'orders.yaml\'s pipeline is not offered: its tag names the other file');
			assert.notStrictEqual(second?.pipelineId, id);
			assert.deepStrictEqual(lastCreate()!.tags, { [CONFIG_TAG]: 'orders.yml' });
			assert.strictEqual(JSON.parse(fs.readFileSync(sidecarFile(), 'utf8')).pipelineId, id);
			assert.strictEqual(JSON.parse(fs.readFileSync(path.join(dir, 'orders.yml.cloud.json'), 'utf8')).pipelineId, second?.pipelineId);
			assert.ok(!fs.existsSync(path.join(dir, 'orders.cloud.json')), 'no shared mapping');
			assert.strictEqual(fake.cluster(VILNIUS).pipelines.length, 2);

			await editConfig(other, CONFIG.replace('interval: 5s', 'interval: 7s'));
			script({ confirms: [REPLACE_ACTION] });
			const again = await vscode.commands.executeCommand<{ kind: string; pipelineId?: string }>(DEPLOY_COMMAND, other.uri);
			assert.strictEqual(again?.kind, 'final', errors.join('\n'));
			assert.strictEqual(again?.pipelineId, second?.pipelineId);
			assert.deepStrictEqual(puts().map((r) => r.url), [pipelineUrl(second!.pipelineId!)], 'orders.yaml\'s pipeline is not touched');
			assert.strictEqual(fake.cluster(VILNIUS).pipelines.find((p) => p.id === id)!.config_yaml, CONFIG);
			assert.deepStrictEqual([pipelineRow('orders')!.description, pipelineRow('orders-yml')!.description], ['Running · orders.yaml', 'Running · orders.yml']);
		} finally {
			await vscode.commands.executeCommand('workbench.action.closeAllEditors');
			fs.rmSync(yml, { force: true });
		}
	});

	test('OLD_MAPPING 47: a mapping written before the fix (orders.cloud.json), no other config of that name: Deploy, the palette, Deploy again and Delete use it; it is never renamed', async () => {
		inWorkspace();
		const { doc, id } = await deployOnce();
		const old = path.join(dir, 'orders.cloud.json');
		fs.renameSync(sidecarFile(), old);
		const text = fs.readFileSync(old, 'utf8');
		script({});
		const unchanged = await vscode.commands.executeCommand<{ kind: string; pipelineId?: string }>(DEPLOY_COMMAND, doc.uri);
		assert.strictEqual(unchanged?.kind, 'unchanged', errors.join('\n'));
		assert.strictEqual(unchanged?.pipelineId, id);
		assert.strictEqual(pickedFrom.length, 0, 'no cluster pick: the mapping names it');

		const stopped = await run(STOP_COMMAND);
		assert.strictEqual(stopped?.kind, 'final', errors.join('\n'));
		assert.strictEqual(stopped?.pipelineId, id);
		assert.strictEqual(pipelinesOffered.length, 0, 'the palette: no pick');

		await editConfig(doc, CONFIG.replace('root.n = 1', 'root.n = 4'));
		await doc.save();
		script({});
		const again = await run(DEPLOY_AGAIN_COMMAND, pipelineRow('orders')!.node);
		assert.strictEqual(again?.kind, 'final', errors.join('\n'));
		assert.strictEqual(again?.pipelineId, id);
		assert.deepStrictEqual(puts().filter((r) => r.url === pipelineUrl(id)).map((r) => JSON.parse(r.body).config_yaml), [CONFIG.replace('root.n = 1', 'root.n = 4')]);
		assert.strictEqual(fs.readFileSync(old, 'utf8'), text, 'the old mapping unchanged');
		assert.ok(!fs.existsSync(sidecarFile()), 'never renamed or copied');

		script({ confirms: [DELETE_ACTION] });
		const deleted = await run(DELETE_COMMAND, pipelineRow('orders')!.node);
		assert.strictEqual(deleted?.kind, 'deleted', errors.join('\n'));
		assert.ok(confirmed[0].message.includes('orders.cloud.json, which maps a config to it, is deleted too'), confirmed[0].message);
		assert.deepStrictEqual(deleted?.mappings, [old]);
		assert.ok(!fs.existsSync(old), 'deleted with its pipeline, as Delete does');
	});

	test('OLD_MAPPING_SHARED 47: an old orders.cloud.json that orders.yaml and orders.yml could both own, its pipeline\'s tag naming neither: used for neither, with a message naming it and the fix', async () => {
		inWorkspace();
		const yml = path.join(dir, 'orders.yml');
		try {
			const { doc, id } = await deployOnce();
			const old = path.join(dir, 'orders.cloud.json');
			fs.renameSync(sidecarFile(), old);
			const text = fs.readFileSync(old, 'utf8');
			fs.writeFileSync(yml, CONFIG);
			// The mapped pipeline's tag names neither config (so it cannot decide); another pipeline is tagged with orders.yaml.
			fake.cluster(VILNIUS).pipelines[0].tags = {};
			seed('p00000000000000copy', 'copy', 'STATE_STOPPED', { tags: { [CONFIG_TAG]: 'orders.yaml' } });
			await cloud().refresh({ kind: 'cluster', id: VILNIUS });
			const shared = 'orders.cloud.json could map orders.yaml or orders.yml, so it is not used for orders.yaml'
				+ ' (rename it to <file name>.cloud.json for the config it belongs to, such as orders.yaml.cloud.json, or remove it)';

			// Deploy: said so; declined, nothing sent.
			const before = fake.requests.length;
			script({ actions: [undefined] });
			assert.strictEqual((await vscode.commands.executeCommand<{ kind: string }>(DEPLOY_COMMAND, doc.uri))?.kind, 'notStarted');
			assert.deepStrictEqual(infos.slice(-1), [`${shared}. Deploy orders.yaml without it? Its mapping is then orders.yaml.cloud.json; orders.cloud.json is not changed.`]);
			assert.ok(fake.requests.slice(before).every((r) => r.method === 'GET'), 'nothing sent');

			// The palette: said so, then the pick; Delete of the picked mapped pipeline does not name the old mapping.
			script({ pipelinePicks: ['orders'], confirms: [undefined] });
			assert.strictEqual((await run(DELETE_COMMAND))?.kind, 'notStarted');
			assert.ok(infos.includes(`${shared}.`), infos.join('\n'));
			assert.strictEqual(pipelinesOffered.length, 1, 'the pick');
			assert.strictEqual(confirmed[0].message, 'Delete orders on rpc-vilnius? This cannot be undone.');
			assert.strictEqual(lifecycle().length, 0);

			// Deploy again from the row tagged with orders.yaml: explained, nothing sent.
			script({});
			assert.strictEqual((await run(DEPLOY_AGAIN_COMMAND, pipelineRow('copy')!.node))?.kind, 'notMapped');
			assert.deepStrictEqual(infos.slice(-1), [`${shared}. Deploy orders.yaml from its editor to choose where it goes. Nothing was sent.`]);

			// Deploy without it: the pipeline tagged with orders.yaml is offered; a new one created, its mapping the new name, the old one unchanged.
			script({ actions: [DEPLOY_WITHOUT_ACTION], picks: ['rpc-vilnius'], confirms: [CREATE_NEW_ACTION], inputs: ['orders-new'] });
			const result = await vscode.commands.executeCommand<{ kind: string; pipelineId?: string }>(DEPLOY_COMMAND, doc.uri);
			assert.strictEqual(result?.kind, 'final', errors.join('\n'));
			assert.deepStrictEqual(confirmed[0].actions, ['Update copy', CREATE_NEW_ACTION]);
			assert.notStrictEqual(result?.pipelineId, id);
			assert.strictEqual(JSON.parse(fs.readFileSync(sidecarFile(), 'utf8')).pipelineId, result?.pipelineId);
			assert.strictEqual(fs.readFileSync(old, 'utf8'), text, 'never renamed or changed');

			// Deploy again: the new mapping, with no shared message and no pick.
			const messages = infos.length;
			script({});
			const again = await vscode.commands.executeCommand<{ kind: string; pipelineId?: string }>(DEPLOY_COMMAND, doc.uri);
			assert.strictEqual(again?.kind, 'unchanged', errors.join('\n'));
			assert.strictEqual(again?.pipelineId, result?.pipelineId);
			assert.ok(!infos.slice(messages).some((m) => m.includes('orders.cloud.json')), infos.join('\n'));
			assert.strictEqual(pickedFrom.length, 0);
		} finally {
			await vscode.commands.executeCommand('workbench.action.closeAllEditors');
			fs.rmSync(yml, { force: true });
		}
	});

	test('OLD_MAPPING_TAGGED 47: an old orders.cloud.json that orders.yaml and orders.yml could both own, its pipeline tagged with orders.yaml: the tag decides', async () => {
		inWorkspace();
		const yml = path.join(dir, 'orders.yml');
		try {
			const { doc, id } = await deployOnce();
			const old = path.join(dir, 'orders.cloud.json');
			fs.renameSync(sidecarFile(), old);
			const text = fs.readFileSync(old, 'utf8');
			const other = await openConfig(yml, CONFIG.replace('interval: 5s', 'interval: 6s'));
			script({});
			const same = await vscode.commands.executeCommand<{ kind: string; pipelineId?: string }>(DEPLOY_COMMAND, doc.uri);
			assert.strictEqual(same?.kind, 'unchanged', errors.join('\n'));
			assert.strictEqual(same?.pipelineId, id);
			assert.strictEqual(pickedFrom.length, 0);
			// orders.yml: not its mapping, so a first deploy (a cluster pick; Escape), with no message about it.
			script({ picks: [undefined] });
			assert.strictEqual((await vscode.commands.executeCommand<{ kind: string }>(DEPLOY_COMMAND, other.uri))?.kind, 'notStarted');
			assert.strictEqual(pickedFrom.length, 1);
			assert.ok(!infos.some((m) => m.includes('orders.cloud.json')), infos.join('\n'));
			assert.strictEqual(fs.readFileSync(old, 'utf8'), text);
			assert.ok(!fs.existsSync(sidecarFile()));
		} finally {
			await vscode.commands.executeCommand('workbench.action.closeAllEditors');
			fs.rmSync(yml, { force: true });
		}
	});

	test('OLD_MAPPING_GONE 47: an old mapping whose pipeline is gone: Create a new pipeline writes orders.yaml.cloud.json, the old file left as it is; an old mapping that does not parse: named, Deploy without it writes the new name', async () => {
		const { doc, id } = await deployOnce();
		const old = path.join(dir, 'orders.cloud.json');
		fs.renameSync(sidecarFile(), old);
		const text = fs.readFileSync(old, 'utf8');
		fake.cluster(VILNIUS).pipelines = [];
		script({ actions: [CREATE_NEW_PIPELINE_ACTION], inputs: [(o) => o.value] });
		const result = await vscode.commands.executeCommand<{ kind: string; pipelineId?: string }>(DEPLOY_COMMAND, doc.uri);
		assert.strictEqual(result?.kind, 'final', errors.join('\n'));
		assert.match(infos.find((m) => m.startsWith('Pipeline orders, which'))!, /^Pipeline orders, which orders\.cloud\.json maps orders\.yaml to, is no longer on rpc-vilnius\./);
		assert.notStrictEqual(result?.pipelineId, id);
		assert.strictEqual(JSON.parse(fs.readFileSync(sidecarFile(), 'utf8')).pipelineId, result?.pipelineId, 'the new name');
		assert.strictEqual(fs.readFileSync(old, 'utf8'), text, 'the old file left as it is');

		// BAD_SIDECAR through the old name (one owner).
		fs.rmSync(sidecarFile());
		fs.writeFileSync(old, 'not json {');
		script({ actions: [DEPLOY_WITHOUT_ACTION], picks: ['rpc-vilnius'], confirms: [CREATE_NEW_ACTION], inputs: ['again'] });
		const asNew = await vscode.commands.executeCommand<{ kind: string; pipelineId?: string }>(DEPLOY_COMMAND, doc.uri);
		assert.strictEqual(asNew?.kind, 'final', errors.join('\n'));
		assert.match(errors[0], /^orders\.cloud\.json could not be read as a deploy mapping: it is not JSON.*Deploy orders\.yaml without it\? Its mapping is then orders\.yaml\.cloud\.json; orders\.cloud\.json is not changed\.$/);
		assert.deepStrictEqual(confirmed[0]?.actions, ['Update orders', CREATE_NEW_ACTION], 'bug 48: the pipeline tagged with orders.yaml offered');
		assert.strictEqual(JSON.parse(fs.readFileSync(sidecarFile(), 'utf8')).pipelineId, asNew?.pipelineId);
		assert.strictEqual(fs.readFileSync(old, 'utf8'), 'not json {');
	});

	test('OLD_ABSOLUTE_TAG 47: no mapping, a pipeline tagged with the file\'s absolute path (sent before the fix, no folder open): offered; the update rewrites the tag to the base name', async () => {
		await connect();
		const doc = await openConfig(configFile);
		seed('pabsolute00000000047', 'from-before', 'STATE_STOPPED', { tags: { [CONFIG_TAG]: configFile, team: 'kept' } });
		await editConfig(doc, CONFIG.replace('interval: 5s', 'interval: 3s'));
		script({ picks: ['rpc-vilnius'], confirms: ['Update from-before'] });
		const result = await vscode.commands.executeCommand<{ kind: string; pipelineId?: string }>(DEPLOY_COMMAND, doc.uri);
		assert.strictEqual(result?.kind, 'final', errors.join('\n'));
		assert.deepStrictEqual(confirmed[0].actions, ['Update from-before', CREATE_NEW_ACTION]);
		assert.strictEqual(result?.pipelineId, 'pabsolute00000000047');
		assert.deepStrictEqual(JSON.parse(puts()[0].body).tags, { [CONFIG_TAG]: 'orders.yaml', team: 'kept' });
	});

	test('OUTSIDE_SAME_NAME 47: a file outside every folder whose name a workspace file also has: offered its own tagged pipeline, not taken for the workspace file', async () => {
		const other = makeTempDir('rpcn-cloud-ws-');
		try {
			fs.writeFileSync(path.join(other, 'orders.yaml'), CONFIG);
			cloud().workspaceFolders = () => [{ name: 'ws', path: other }];
			await connect();
			const doc = await openConfig(configFile);
			seed('poutside0000000000047', 'outside-one', 'STATE_STOPPED', { tags: { [CONFIG_TAG]: 'orders.yaml' } });
			script({ picks: ['rpc-vilnius'], confirms: [undefined] });
			assert.strictEqual((await vscode.commands.executeCommand<{ kind: string }>(DEPLOY_COMMAND, doc.uri))?.kind, 'notStarted');
			assert.deepStrictEqual(confirmed[0]?.actions, ['Update outside-one', CREATE_NEW_ACTION]);
			assert.strictEqual(posts().length, 0, 'no duplicate created');
		} finally {
			fs.rmSync(other, { recursive: true, force: true });
		}
	});

	// --- ticket 49: the Deploy paths the epic 5 retrospective found untested ---

	test('AGAIN_FULL 49: Deploy again from the row with a ${VAR}, a missing secret and a check finding: the finding shown (Deploy anyway), the secret asked and created, the translated config sent', async () => {
		inWorkspace();
		const { doc, id } = await deployOnce(usingSecrets('BROKER'));
		const text = usingSecrets('BROKER', 'AGAIN_49');
		await editConfig(doc, text);
		assert.ok(await doc.save());
		await vscode.commands.executeCommand('workbench.action.closeAllEditors');
		cloud().lint = async () => ({ kind: 'findings', findings: [finding(6, 'field mapping is suspect')], logLines: [] });
		const outputBefore = api().outputLines().length;
		const messagesBefore = allMessages.length;
		script({ actions: [DEPLOY_ANYWAY_ACTION], choices: [ADD_NOW_ACTION], inputs: [SECRET_VALUES.again49], confirms: [REPLACE_ACTION] });
		const again = await run(DEPLOY_AGAIN_COMMAND, pipelineRow('orders')!.node);
		assert.strictEqual(again?.kind, 'final', errors.join('\n'));
		assert.strictEqual(again?.pipelineId, id);
		assert.deepStrictEqual(errors, ['orders.yaml may not run on rpc-vilnius: line 6: field mapping is suspect. Nothing was sent.'], 'the check finding shown');
		assert.deepStrictEqual(errorActions, [[DEPLOY_ANYWAY_ACTION]]);
		assert.deepStrictEqual(confirmed.map((c) => c.actions), [[REPLACE_ACTION]], 'running: the update flow\'s confirmation');
		assert.deepStrictEqual(questions.map((q) => q.choices), [[ADD_NOW_ACTION, STOP_DEPLOY_ACTION]], 'the missing secret asked');
		assert.ok(questions[0].question.includes('Add AGAIN_49 now?'), questions[0].question);
		assert.strictEqual(asked[0]?.password, true);
		assert.strictEqual(vilnius().secrets!.get('AGAIN_49'), SECRET_VALUES.again49, 'created with the typed value');
		assert.deepStrictEqual(puts().map((r) => r.url), [pipelineUrl(id)]);
		assert.strictEqual(JSON.parse(puts()[0].body).config_yaml, usingSecrets('secrets.BROKER', 'secrets.AGAIN_49'), 'the translated config sent');
		assert.strictEqual(posts().length, 1, 'only deployOnce\'s create');
		const shown = JSON.stringify({ output: api().outputLines().slice(outputBefore), messages: allMessages.slice(messagesBefore), asked, put: puts()[0].body });
		assert.ok(!shown.includes(SECRET_VALUES.again49) && !shown.includes(b64(SECRET_VALUES.again49)), 'no value in a message, a log line or the YAML sent');
	});

	test('MAP_WRITE_FAILS 49: the config\'s folder read-only after it is saved: the pipeline created and followed; "Could not write orders.yaml.cloud.json: …" shown; no mapping', async function () {
		// POSIX permissions; not as root.
		if (process.platform === 'win32' || process.getuid?.() === 0) {
			this.skip();
		}
		const ro = makeTempDir('rpcn-cloud-ro-');
		const file = path.join(ro, 'orders.yaml');
		const mapping = path.join(ro, 'orders.yaml.cloud.json');
		try {
			await connect();
			const doc = await openConfig(file);
			assert.strictEqual(doc.isDirty, false, 'saved');
			fs.chmodSync(ro, 0o555);
			const outputBefore = api().outputLines().length;
			script({ picks: ['rpc-vilnius'], inputs: ['read-only'] });
			const result = await vscode.commands.executeCommand<{ kind: string; state?: string; pipelineId?: string }>(DEPLOY_COMMAND, doc.uri);
			assert.strictEqual(result?.kind, 'final', errors.join('\n'));
			assert.strictEqual(result?.state, 'STATE_RUNNING', 'followed until Running');
			assert.strictEqual(posts().length, 1, 'created');
			assert.strictEqual(vilnius().pipelines.find((p) => p.display_name === 'read-only')?.id, result?.pipelineId);
			assert.strictEqual(errors.length, 1, errors.join('\n'));
			assert.match(errors[0], /^Could not write orders\.yaml\.cloud\.json: .+\. The next Deploy will not know the pipeline it went to\.$/);
			assert.ok(api().outputLines().slice(outputBefore).some((l) => l.startsWith(`Redpanda Cloud: could not write ${mapping}: `)));
			assert.ok(!fs.existsSync(mapping), 'no mapping file');
			assert.ok(infos.includes('Pipeline read-only is running on rpc-vilnius.'), infos.join('\n'));
		} finally {
			fs.chmodSync(ro, 0o755);
			await vscode.commands.executeCommand('workbench.action.closeAllEditors');
			fs.rmSync(ro, { recursive: true, force: true });
		}
	});

	test('REAL_WIRING 49: the extension\'s own lint and local version (a fake binary 4.120.0 with a lint finding): the check shows the finding and the version line; bug 67: the lint runs in the config\'s folder', async function () {
		this.timeout(120_000);
		const binDir = makeTempDir('rpcn-cloud-bin-');
		const grep = toolPath('grep');
		const cut = toolPath('cut');
		const lint = [
			'found=0',
			`for n in $('${grep}' -n 'nope_49:' "$last" | '${cut}' -d: -f1); do echo "$last($n,1) field nope_49 not recognised" >&2; found=1; done`,
			'exit $found',
		].join('\n');
		// 4.112.0 is the schema fixture set, 4.120.0 the local version it reports, 4.115.0 rpc-vilnius's version in the fake.
		const cwds = path.join(binDir, 'cwds');
		const bin = writeFakeBinary(binDir, 'redpanda-connect', connectScript({ version: '4.120.0', ...fixtureBodies('4.112.0'), lint, cwdCapture: cwds }));
		const binaryState = () => api().redpandaConnect.state as { kind: string; path?: string };
		// binaryPath is the fallback when PATH yields no binary: PATH is filtered of rpk and redpanda-connect (the fake calls its tools by absolute path).
		const originalPath = process.env.PATH;
		try {
			process.env.PATH = (originalPath ?? '').split(path.delimiter)
				.filter((d) => d && !['rpk', 'redpanda-connect'].some((b) => fs.existsSync(path.join(d, b))))
				.join(path.delimiter);
			await rc().update('binaryPath', bin, vscode.ConfigurationTarget.Global);
			assert.ok(await waitFor(() => binaryState().kind === 'ok' && binaryState().path === bin, 30_000), JSON.stringify(binaryState()));
			cloud().lint = originalLint;
			cloud().localVersion = originalLocalVersion;
			await connect();
			const text = CONFIG.replace('    interval: 5s\n', '    interval: 5s\n    nope_49: 1\n');
			const doc = await openConfig(configFile, text);
			assert.ok(await waitFor(() => doc.getText() === text, 10_000));
			script({ picks: ['rpc-vilnius'], inputs: ['orders'], actions: [undefined] });
			const result = await vscode.commands.executeCommand<{ kind: string; findings?: string[] }>(DEPLOY_COMMAND, doc.uri);
			assert.strictEqual(result?.kind, 'checkStopped', errors.join('\n'));
			assert.deepStrictEqual(result?.findings, ['line 4: field nope_49 not recognised']);
			// Bug 67: no workspace folder, so the config's own folder, as Run and lint on save (the editor's lint may also have run).
			assert.ok(readCwdCapture(cwds).some(([command]) => command === 'lint'), 'the pre-deploy lint ran');
			assert.deepStrictEqual([...new Set(readCwdCapture(cwds).filter(([command]) => command === 'lint').map(([, cwd]) => cwd))], [fs.realpathSync(path.dirname(configFile))]);
			assert.deepStrictEqual(errors, ['orders.yaml may not run on rpc-vilnius: line 4: field nope_49 not recognised. rpc-vilnius runs Redpanda Connect 4.115.0; this machine has 4.120.0. Nothing was sent.']);
			assert.deepStrictEqual(errorActions, [[DEPLOY_ANYWAY_ACTION]]);
			assert.strictEqual(posts().length, 0);
		} finally {
			cloud().lint = CLEAN_LINT;
			cloud().localVersion = () => undefined;
			process.env.PATH = originalPath;
			await rc().update('binaryPath', undefined, vscode.ConfigurationTarget.Global);
			assert.ok(await waitFor(() => binaryState().path !== bin, 30_000), `binaryPath restored: ${JSON.stringify(binaryState())}`);
			fs.rmSync(binDir, { recursive: true, force: true });
		}
	});

	test('story 71 DEPLOY: no resourceFiles setting: the pre-deploy lint passes orders.resources.yaml beside the config, and the config sent merges its resources', () => withLocal(async () => {
		const binDir = makeTempDir('rpcn-cloud-bin-');
		const lintArgv = path.join(binDir, 'lint-argv');
		const lint = [`printf '%s\\n' "$*" >> '${lintArgv}'`, 'exit 0'].join('\n');
		const bin = writeFakeBinary(binDir, 'redpanda-connect', connectScript({ version: '4.115.0', ...fixtureBodies('4.112.0'), lint }));
		const binaryState = () => api().redpandaConnect.state as { kind: string; path?: string };
		const own = path.join(path.dirname(configFile), 'orders.resources.yaml');
		const originalPath = process.env.PATH;
		try {
			process.env.PATH = (originalPath ?? '').split(path.delimiter)
				.filter((d) => d && !['rpk', 'redpanda-connect'].some((b) => fs.existsSync(path.join(d, b))))
				.join(path.delimiter);
			await rc().update('binaryPath', bin, vscode.ConfigurationTarget.Global);
			assert.ok(await waitFor(() => binaryState().kind === 'ok' && binaryState().path === bin, 30_000), JSON.stringify(binaryState()));
			fs.writeFileSync(own, RES42);
			cloud().lint = originalLint;
			const doc = await openForSecrets(CONFIG42);
			const lintsBefore = fs.existsSync(lintArgv) ? fs.readFileSync(lintArgv, 'utf8').split('\n').filter(Boolean).length : 0;
			script({ picks: ['rpc-vilnius'], inputs: ['orders', SECRET_VALUES.token42], choices: [ADD_NOW_ACTION], actions: [INCLUDE_RESOURCES_ACTION] });
			assert.strictEqual(await deployNow(doc), 'final', errors.join('\n'));
			assert.strictEqual(lastCreate()!.config_yaml, SENT42, 'the own file\'s resources merged, as a setting\'s file');
			const lints = fs.readFileSync(lintArgv, 'utf8').split('\n').filter(Boolean).slice(lintsBefore);
			assert.ok(lints.length > 0, 'the pre-deploy lint ran');
			for (const line of lints) {
				assert.strictEqual(line, `lint --deprecated --skip-env-var-check --resources ${own} ${doc.uri.fsPath}`);
			}
			assert.strictEqual(fs.readFileSync(own, 'utf8'), RES42, 'the resources file is not changed');
		} finally {
			cloud().lint = CLEAN_LINT;
			fs.rmSync(own, { force: true });
			process.env.PATH = originalPath;
			await rc().update('binaryPath', undefined, vscode.ConfigurationTarget.Global);
			assert.ok(await waitFor(() => binaryState().path !== bin, 30_000), `binaryPath restored: ${JSON.stringify(binaryState())}`);
			fs.rmSync(binDir, { recursive: true, force: true });
		}
	}));

	test('TWO_SOURCES 49: a name in the env file only: offered from the env file; in redpandaConnect.env too, missing in the Cloud: the offer names redpandaConnect.env, the secret created with its value', () => withLocal(async () => {
		vilnius().secrets = new Map();
		const envDir = makeTempDir('rpcn-cloud-env-');
		const envFile = path.join(envDir, 'cloud.env');
		try {
			fs.writeFileSync(envFile, `TWO_49=${SECRET_VALUES.envFile49}\n`);
			await rc().update('envFile', envFile, vscode.ConfigurationTarget.Global);
			const doc = await openForSecrets(usingSecrets('TWO_49'));

			// The env file only: it is a live source.
			const keepFile = 'Keep the value from the env file';
			script({ picks: ['rpc-vilnius'], inputs: ['orders'], choices: [keepFile] });
			assert.strictEqual(await deployNow(doc), 'final', errors.join('\n'));
			assert.deepStrictEqual(questions.map((q) => q.choices), [[keepFile, ENTER_ANOTHER_ACTION]]);
			assert.strictEqual(vilnius().secrets!.get('TWO_49'), SECRET_VALUES.envFile49, 'the env file\'s value');
			assert.strictEqual(lastCreate()!.config_yaml, usingSecrets('secrets.TWO_49'));

			// redpandaConnect.env too (the secret gone from the Cloud): the setting is offered and its value created.
			vilnius().secrets!.delete('TWO_49');
			await rc().update('env', { TWO_49: SECRET_VALUES.setting49 }, vscode.ConfigurationTarget.Global);
			const keep = 'Keep the value from redpandaConnect.env (user settings)';
			script({ choices: [keep] });
			assert.strictEqual(await deployNow(doc), 'unchanged', errors.join('\n'));
			assert.deepStrictEqual(questions.map((q) => q.choices), [[keep, ENTER_ANOTHER_ACTION]]);
			assert.ok(questions[0].question.includes('redpandaConnect.env') && !questions[0].question.includes('the env file'), questions[0].question);
			assert.strictEqual(vilnius().secrets!.get('TWO_49'), SECRET_VALUES.setting49, 'the stronger source\'s value');
			assert.deepStrictEqual(secretPosts().map((r) => JSON.parse(r.body)), [
				{ id: 'TWO_49', scopes: ['SCOPE_REDPANDA_CONNECT'], secret_data: b64(SECRET_VALUES.envFile49) },
				{ id: 'TWO_49', scopes: ['SCOPE_REDPANDA_CONNECT'], secret_data: b64(SECRET_VALUES.setting49) },
			]);
		} finally {
			await rc().update('envFile', undefined, vscode.ConfigurationTarget.Global);
			fs.rmSync(envDir, { recursive: true, force: true });
		}
	}));

	test('NO_LEAK: no secret or token in a request outside its place, a message, the output channel, a setting, a file or the view', () => {
		// Ticket 5.7: every secret value used, and its base64 form, only in the body of its secret's create.
		const values = Object.values(SECRET_VALUES);
		const secrets = [CLIENT_SECRET, WRONG_SECRET, ...values, ...values.map((v) => Buffer.from(v, 'utf8').toString('base64'))];
		assert.ok(fake.tokens.length > 0);
		for (const r of fake.requests) {
			const { authorization, ...headers } = r.headers;
			const secretCreate = r.method === 'POST' && /\/v1\/secrets$/.test(r.url);
			const outside = JSON.stringify({ url: r.url, headers, body: r.url === '/oauth/token' || secretCreate ? '' : r.body });
			for (const value of [...secrets, ...fake.tokens]) {
				assert.ok(!outside.includes(value), `${r.method} ${r.url} holds a credential outside its place`);
			}
			if (secretCreate) {
				assert.ok(!values.some((v) => r.body.includes(v)), 'a secret value is sent base64-encoded only');
			}
			if (r.url === '/oauth/token') {
				assert.strictEqual(authorization, undefined);
				assert.ok(!fake.tokens.some((t) => r.body.includes(t)));
			} else {
				assert.ok(authorization && fake.tokens.includes(authorization.replace(/^Bearer /, '')), `${r.url}: a Bearer token it issued`);
				assert.ok(!secrets.some((s) => (authorization ?? '').includes(s)));
			}
		}
		const shown = JSON.stringify({
			messages: allMessages, output: api().outputLines(), items: seenItems, settings: vscode.workspace.getConfiguration('redpandaConnect'),
			files: fs.readdirSync(dir).map((f) => fs.readFileSync(path.join(dir, f), 'utf8')),
		});
		for (const value of [...secrets, ...fake.tokens]) {
			assert.ok(!shown.includes(value), 'a credential in a message, the output, the view, a setting or a file');
		}
		// The output channel names the requests, so the check above reads real lines.
		assert.ok(api().outputLines().some((l) => l.startsWith('Redpanda Cloud: POST ') && l.includes('/oauth/token')));
	});
});
