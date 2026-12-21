import * as assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { serializeMapping } from '../../../adapters/cloud/sidecar';
import type { ShowLogsResult } from '../../../adapters/vscode/cloudView';
import type { LoadedCloudPipeline } from '../../../adapters/vscode/metricsPanel';
import {
	A_CLOUD_PIPELINE, ANOTHER_CLOUD_PIPELINE, localRunLabel, logsMappingOf, mappedCloudLabel, PIPELINE_LOGS_PICK_TITLE, PipelineLogs, runAndShowLabel,
	type LogsMapping, type PipelineLogsPickItem,
} from '../../../adapters/vscode/pipelineLogs';
import { makeTempDir } from '../../helpers/fakeBinary';

// Story 78: the one Show pipeline logs' resolver against fake seams (what ran, the `.cloud.json`, the
// pick, the local tab and the Cloud flow): every row of its I/O matrix that the resolver decides.
const FILE = vscode.Uri.file('/ws/orders.yaml');
const OTHER = vscode.Uri.file('/ws/clicks.yaml');
const MAPPED: LogsMapping = { kind: 'mapped', file: '/ws/orders.yaml.cloud.json', names: { pipeline: 'orders', cluster: 'rpc-vilnius' } };
const LOADED: LoadedCloudPipeline = { clusterId: 'c1', clusterName: 'rpc-vilnius', pipelineId: 'p1', pipelineName: 'orders' };

suite('Show pipeline logs: the resolver (story 78)', () => {
	let active: vscode.Uri | undefined;
	let ranFiles: vscode.Uri[];
	let mappings: Map<string, LogsMapping>;
	let loaded: LoadedCloudPipeline[];
	/** What happened, in order: `local <file>`, `cloud <file or none>`, `row <cluster>/<pipeline>`, `run <file>`. */
	let calls: string[];
	let picks: { title: string; items: readonly PipelineLogsPickItem[] }[];
	/** The label the next pick chooses (`undefined`: Escape). */
	let answer: string | undefined;
	let cloudResult: ShowLogsResult;
	let resolver: PipelineLogs;

	setup(() => {
		active = undefined;
		ranFiles = [];
		mappings = new Map();
		loaded = [];
		calls = [];
		picks = [];
		answer = undefined;
		cloudResult = { kind: 'shown', pipelineId: 'p1' };
		resolver = new PipelineLogs({
			log: () => undefined,
			activeConfig: () => active,
			ran: (uri) => ranFiles.some((u) => u.toString() === uri.toString()),
			ranUris: () => ranFiles,
			mapping: async (uri) => mappings.get(uri.toString()) ?? { kind: 'none' },
			showLocal: async (uri) => { calls.push(`local ${path.basename(uri.fsPath)}`); },
			showCloud: async (configOf) => {
				const config = configOf();
				calls.push(`cloud ${config ? path.basename(config.fsPath) : 'none'}`);
				return cloudResult;
			},
			showCloudPipeline: async (clusterId, pipelineId) => {
				calls.push(`row ${clusterId}/${pipelineId}`);
				return cloudResult;
			},
			loadedPipelines: () => loaded,
			run: async (uri) => { calls.push(`run ${path.basename(uri.fsPath)}`); },
			folderOf: () => 'ws',
		});
		resolver.ui = {
			pick: async (title, items) => {
				picks.push({ title, items });
				return items.find((i) => i.label === answer);
			},
		};
	});

	const labels = () => picks.map((p) => p.items.map((i) => i.label));

	test('RAN_ONLY: the active file ran and has no .cloud.json: its local tab, no pick', async () => {
		active = FILE;
		ranFiles = [FILE];
		assert.deepStrictEqual(await resolver.show(), { kind: 'local', uri: FILE });
		assert.deepStrictEqual(calls, ['local orders.yaml']);
		assert.deepStrictEqual(picks, []);
	});

	test('MAPPED_ONLY: the active file is mapped and did not run: the Cloud flow for that file, no pick', async () => {
		active = FILE;
		mappings.set(FILE.toString(), MAPPED);
		assert.deepStrictEqual(await resolver.show(), { kind: 'shown', pipelineId: 'p1' });
		assert.deepStrictEqual(calls, ['cloud orders.yaml']);
		assert.deepStrictEqual(picks, []);
	});

	test('BOTH: ran and mapped: Local run · <file> / Redpanda Cloud · <pipeline> · <cluster> / Another Cloud pipeline…; each opens its log', async () => {
		active = FILE;
		ranFiles = [FILE];
		mappings.set(FILE.toString(), MAPPED);
		answer = localRunLabel('orders.yaml');
		assert.deepStrictEqual(await resolver.show(), { kind: 'local', uri: FILE });
		answer = mappedCloudLabel('orders', 'rpc-vilnius');
		assert.deepStrictEqual(await resolver.show(), { kind: 'shown', pipelineId: 'p1' });
		answer = ANOTHER_CLOUD_PIPELINE;
		assert.deepStrictEqual(await resolver.show(), { kind: 'shown', pipelineId: 'p1' });
		assert.deepStrictEqual(labels(), Array(3).fill(['Local run · orders.yaml', 'Redpanda Cloud · orders · rpc-vilnius', 'Another Cloud pipeline…']));
		assert.ok(picks.every((p) => p.title === PIPELINE_LOGS_PICK_TITLE));
		assert.deepStrictEqual(calls, ['local orders.yaml', 'cloud orders.yaml', 'cloud none']);
	});

	test('BOTH: a mapping with no names (a bad or a shared .cloud.json) names its file', async () => {
		active = FILE;
		ranFiles = [FILE];
		mappings.set(FILE.toString(), { kind: 'mapped', file: '/ws/orders.cloud.json' });
		answer = 'Redpanda Cloud · orders.cloud.json';
		assert.deepStrictEqual(await resolver.show(), { kind: 'shown', pipelineId: 'p1' });
		assert.deepStrictEqual(calls, ['cloud orders.yaml'], 'the Cloud flow for the file says what is wrong with it');
	});

	test('NEITHER: not run, not mapped: Run <file> and show its log (runs it, then its tab) / A Cloud pipeline…', async () => {
		active = FILE;
		answer = runAndShowLabel('orders.yaml');
		assert.deepStrictEqual(await resolver.show(), { kind: 'local', uri: FILE });
		assert.deepStrictEqual(calls, ['run orders.yaml', 'local orders.yaml']);
		answer = A_CLOUD_PIPELINE;
		calls = [];
		assert.deepStrictEqual(await resolver.show(), { kind: 'shown', pipelineId: 'p1' });
		assert.deepStrictEqual(calls, ['cloud none']);
		assert.deepStrictEqual(labels(), Array(2).fill(['Run orders.yaml and show its log', 'A Cloud pipeline…']));
	});

	test('BAD_MAP: a bad .cloud.json counts as mapped: the Cloud flow for the file (its message), no pick', async () => {
		active = FILE;
		mappings.set(FILE.toString(), { kind: 'mapped', file: '/ws/orders.yaml.cloud.json' });
		await resolver.show();
		assert.deepStrictEqual(calls, ['cloud orders.yaml']);
		assert.deepStrictEqual(picks, []);
	});

	test('NO_FILE_NONE: no active file and nothing ran: the Cloud flow, no pick', async () => {
		loaded = [LOADED];
		assert.deepStrictEqual(await resolver.show(), { kind: 'shown', pipelineId: 'p1' });
		assert.deepStrictEqual(calls, ['cloud none']);
		assert.deepStrictEqual(picks, []);
	});

	test('NO_FILE_RAN: no active file, two files ran: a pick of both, the loaded Cloud pipelines and A Cloud pipeline…; each opens its log', async () => {
		ranFiles = [FILE, OTHER];
		loaded = [LOADED];
		answer = localRunLabel('clicks.yaml');
		assert.deepStrictEqual(await resolver.show(), { kind: 'local', uri: OTHER });
		answer = 'orders';
		assert.deepStrictEqual(await resolver.show(), { kind: 'shown', pipelineId: 'p1' });
		answer = A_CLOUD_PIPELINE;
		await resolver.show();
		assert.deepStrictEqual(picks[0].items.map((i) => [i.label, i.description]), [
			['Local run · orders.yaml', 'ws'],
			['Local run · clicks.yaml', 'ws'],
			['orders', 'Redpanda Cloud · rpc-vilnius'],
			['A Cloud pipeline…', ''],
		]);
		assert.deepStrictEqual(calls, ['local clicks.yaml', 'row c1/p1', 'cloud none']);
	});

	test('CANCEL: Escape on any pick opens nothing', async () => {
		answer = undefined;
		ranFiles = [FILE];
		assert.deepStrictEqual(await resolver.show(), { kind: 'notStarted' }, 'no file');
		active = FILE;
		mappings.set(FILE.toString(), MAPPED);
		assert.deepStrictEqual(await resolver.show(), { kind: 'notStarted' }, 'both');
		active = OTHER;
		assert.deepStrictEqual(await resolver.show(), { kind: 'notStarted' }, 'neither');
		assert.strictEqual(picks.length, 3);
		assert.deepStrictEqual(calls, []);
	});

	test('GRAPH: a file argument is the file (not the active editor); one not on disk is no file', async () => {
		active = OTHER;
		ranFiles = [FILE];
		assert.deepStrictEqual(await resolver.show(FILE), { kind: 'local', uri: FILE });
		assert.deepStrictEqual(calls, ['local orders.yaml']);
		calls = [];
		answer = A_CLOUD_PIPELINE;
		await resolver.show(vscode.Uri.parse('untitled:Untitled-1'));
		assert.deepStrictEqual(labels(), [['Local run · orders.yaml', 'A Cloud pipeline…']], 'the no-file pick');
	});

	test('an old VS Code (the Cloud logs not supported) affects only the Cloud choices: a local log still opens', async () => {
		cloudResult = { kind: 'notSupported', message: 'needs a newer VS Code' };
		active = FILE;
		ranFiles = [FILE];
		mappings.set(FILE.toString(), MAPPED);
		answer = localRunLabel('orders.yaml');
		assert.deepStrictEqual(await resolver.show(), { kind: 'local', uri: FILE });
		answer = mappedCloudLabel('orders', 'rpc-vilnius');
		assert.deepStrictEqual(await resolver.show(), cloudResult);
	});

	test('logsMappingOf: none, a mapping (its names, the ids as fallback), a bad one (still mapped)', async () => {
		const dir = makeTempDir('rpcn-pipeline-logs-');
		try {
			const config = path.join(dir, 'orders.yaml');
			fs.writeFileSync(config, 'input: {}\n');
			const uri = vscode.Uri.file(config);
			assert.deepStrictEqual(await logsMappingOf(uri), { kind: 'none' });
			fs.writeFileSync(`${config}.cloud.json`, serializeMapping({ clusterId: 'c1', pipelineId: 'p1', clusterName: 'rpc-vilnius', pipelineName: 'orders' }));
			assert.deepStrictEqual(await logsMappingOf(uri), { kind: 'mapped', file: `${config}.cloud.json`, names: { pipeline: 'orders', cluster: 'rpc-vilnius' } });
			fs.writeFileSync(`${config}.cloud.json`, serializeMapping({ clusterId: 'c1', pipelineId: 'p1' }));
			assert.deepStrictEqual(await logsMappingOf(uri), { kind: 'mapped', file: `${config}.cloud.json`, names: { pipeline: 'p1', cluster: 'c1' } });
			fs.writeFileSync(`${config}.cloud.json`, '{ not json');
			assert.deepStrictEqual(await logsMappingOf(uri), { kind: 'mapped', file: `${config}.cloud.json` });
		} finally {
			fs.rmSync(dir, { recursive: true, force: true });
		}
	});
});
