import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {
	agentFolders, agentTmpDir, buildAgentEnv, removeStaleAgentTmps, resetAgentTmp, deleteSession, isSessionId, keyVariable, PASS_THROUGH, recordSession, SESSION_RECORD_MAX_AGE_MS, sessionFiles, sessionRecords, staleSessions,
} from '../../../adapters/assistant/env';

// Story 8.1 (AD-26): the agent's whole environment, and nothing else of the extension host's.
suite('assistant environment (story 8.1)', () => {
	const base = {
		HOME: '/home/u', PATH: '/usr/bin:/bin', LANG: 'en_US.UTF-8',
		ANTHROPIC_API_KEY: 'from-the-host', AWS_SECRET_ACCESS_KEY: 'aws', RPCN_BINARY: '/elsewhere', CLAUDE_CONFIG_DIR: '/home/u/.claude', XDG_CACHE_HOME: '/home/u/.cache',
	};
	const input = { baseEnv: base, baseUrl: 'https://adp.example/v1', auth: 'bearer' as const, apiKey: 'the-key-0001', model: 'claude-opus-5-5', rpcnBinary: '/opt/rpk', storageDir: '/gs' };

	test('bearer: the key as ANTHROPIC_AUTH_TOKEN only; every listed variable and no other', () => {
		const env = buildAgentEnv(input);
		const root = path.join('/gs', 'assistant');
		assert.deepStrictEqual(env, {
			HOME: '/home/u', PATH: '/usr/bin:/bin', LANG: 'en_US.UTF-8',
			ANTHROPIC_BASE_URL: 'https://adp.example/v1',
			ANTHROPIC_AUTH_TOKEN: 'the-key-0001',
			ANTHROPIC_DEFAULT_HAIKU_MODEL: 'claude-opus-5-5',
			ANTHROPIC_DEFAULT_SONNET_MODEL: 'claude-opus-5-5',
			ANTHROPIC_DEFAULT_OPUS_MODEL: 'claude-opus-5-5',
			ANTHROPIC_SMALL_FAST_MODEL: 'claude-opus-5-5',
			CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
			CLAUDE_CODE_DISABLE_BUNDLED_SKILLS: '1',
			DISABLE_AUTOUPDATER: '1',
			RPCN_BINARY: '/opt/rpk',
			CLAUDE_CONFIG_DIR: path.join(root, 'claude-config'),
			UV_CACHE_DIR: path.join(root, 'uv-cache'),
			UV_PYTHON_INSTALL_DIR: path.join(root, 'uv-python'),
			UV_TOOL_DIR: path.join(root, 'uv-tools'),
			XDG_CONFIG_HOME: path.join(root, 'xdg-config'),
			XDG_DATA_HOME: path.join(root, 'xdg-data'),
			XDG_STATE_HOME: path.join(root, 'xdg-state'),
			XDG_CACHE_HOME: path.join(root, 'xdg-cache'),
			TMPDIR: path.join(root, 'tmp', String(process.pid)),
			NO_COLOR: '1',
		});
		assert.ok(!('ANTHROPIC_API_KEY' in env), 'the host\'s own key does not pass through');
		assert.ok(!('AWS_SECRET_ACCESS_KEY' in env));
	});

	test('x-api-key: the key as ANTHROPIC_API_KEY only', () => {
		const env = buildAgentEnv({ ...input, auth: 'x-api-key' });
		assert.strictEqual(env.ANTHROPIC_API_KEY, 'the-key-0001');
		assert.ok(!('ANTHROPIC_AUTH_TOKEN' in env));
		assert.strictEqual(keyVariable('bearer'), 'ANTHROPIC_AUTH_TOKEN');
		assert.strictEqual(keyVariable('x-api-key'), 'ANTHROPIC_API_KEY');
	});

	test('review 6: the proxy and CA variables pass through when set, either case; unset ones are absent. Story 9: TMPDIR is the agent\'s own', () => {
		const env = buildAgentEnv({ ...input, baseEnv: {
			...base, HTTPS_PROXY: 'http://proxy:3128', http_proxy: 'http://proxy:3128', no_proxy: 'localhost', NODE_EXTRA_CA_CERTS: '/etc/ca.pem',
			SSL_CERT_FILE: '/etc/ssl.pem', TMPDIR: '/var/tmp', HTTP_PROXY: '',
		} });
		assert.strictEqual(env.HTTPS_PROXY, 'http://proxy:3128');
		assert.strictEqual(env.http_proxy, 'http://proxy:3128');
		assert.strictEqual(env.no_proxy, 'localhost');
		assert.strictEqual(env.NODE_EXTRA_CA_CERTS, '/etc/ca.pem');
		assert.strictEqual(env.SSL_CERT_FILE, '/etc/ssl.pem');
		assert.strictEqual(env.TMPDIR, path.join('/gs', 'assistant', 'tmp', String(process.pid)), 'the agent\'s own temporary folder, not the host\'s');
		assert.ok(!('HTTP_PROXY' in env) && !('NO_PROXY' in env) && !('https_proxy' in env));
		for (const name of PASS_THROUGH) {
			assert.ok(!(name in buildAgentEnv(input)), name);
		}
		assert.ok(!(PASS_THROUGH as readonly string[]).includes('TMPDIR'));
	});

	test('story 9: each window\'s temporary folder (tmp/<pid>) is emptied at its own run start; another window\'s is left alone; gone windows\' are removed', () => {
		const storage = fs.mkdtempSync(path.join(os.tmpdir(), 'rpcn-tmpdir-'));
		try {
			const dir = agentTmpDir(storage);
			assert.strictEqual(dir, path.join(storage, 'assistant', 'tmp', String(process.pid)));
			assert.strictEqual(dir, agentFolders(storage).TMPDIR);
			assert.strictEqual(agentTmpDir(storage, 42), path.join(storage, 'assistant', 'tmp', '42'));
			fs.mkdirSync(path.join(dir, 'rpcn-test-1'), { recursive: true });
			fs.writeFileSync(path.join(dir, 'rpcn-test-1', 'x.yaml'), 'a');
			const other = agentTmpDir(storage, 42);
			fs.mkdirSync(other, { recursive: true });
			fs.writeFileSync(path.join(other, 'keep'), 'b');
			resetAgentTmp(storage);
			assert.deepStrictEqual(fs.readdirSync(dir), []);
			assert.ok(fs.existsSync(path.join(other, 'keep')), 'another window\'s files stay');
			// Window start: the folders of gone windows (and stray entries) go; live ones stay.
			fs.writeFileSync(path.join(storage, 'assistant', 'tmp', 'stray'), 'x');
			const gone = agentTmpDir(storage, 43);
			fs.mkdirSync(gone, { recursive: true });
			assert.deepStrictEqual(removeStaleAgentTmps(storage, (pid) => pid === process.pid || pid === 42), ['43', 'stray']);
			assert.ok(fs.existsSync(other) && fs.existsSync(dir) && !fs.existsSync(gone));
			assert.deepStrictEqual(removeStaleAgentTmps(path.join(storage, 'none')), []);
			resetAgentTmp(path.join(storage, 'new'));
			assert.ok(fs.statSync(agentTmpDir(path.join(storage, 'new'))).isDirectory());
		} finally {
			fs.rmSync(storage, { recursive: true, force: true });
		}
	});

	test('no folder the agent writes is under HOME; LANG falls back', () => {
		for (const dir of Object.values(agentFolders('/gs'))) {
			assert.ok(dir.startsWith(path.join('/gs', 'assistant') + path.sep), dir);
		}
		assert.strictEqual(buildAgentEnv({ ...input, baseEnv: { HOME: '/h', PATH: '/p' } }).LANG, 'C.UTF-8');
	});
});

// Story 6 (the Design stage, complete): a conversation's session files, found for deletion; the sessions of gone windows.
suite('assistant session files (story 6)', () => {
	const ID = '0b6c2a4e-1f3d-4c8a-9e7b-5d2f1a3c4b6e';
	const OTHER = '9f8e7d6c-5b4a-4321-8fed-cba987654321';
	let storage: string;

	setup(() => {
		storage = fs.mkdtempSync(path.join(os.tmpdir(), 'rpcn-sessions-'));
		const config = agentFolders(storage).CLAUDE_CONFIG_DIR;
		for (const f of [`projects/-ws-a/${ID}.jsonl`, `projects/-ws-a/${ID}/tool-results/x.txt`, `projects/-ws-b/${ID}.jsonl`, `projects/-ws-a/${OTHER}.jsonl`, `todos/${ID}-agent-${ID}.json`, 'settings.json']) {
			fs.mkdirSync(path.dirname(path.join(config, f)), { recursive: true });
			fs.writeFileSync(path.join(config, f), 'x');
		}
	});
	teardown(() => fs.rmSync(storage, { recursive: true, force: true }));

	test('BUNDLED: every run\'s environment turns Claude Code\'s bundled skills off', () => {
		const env = buildAgentEnv({ baseEnv: {}, baseUrl: 'https://x', auth: 'bearer', apiKey: 'k', model: 'm', rpcnBinary: '/b', storageDir: '/gs' });
		assert.strictEqual(env.CLAUDE_CODE_DISABLE_BUNDLED_SKILLS, '1');
	});

	test('the session\'s transcript and folder in every project, and its entries in the other folders; not another session\'s', () => {
		const config = agentFolders(storage).CLAUDE_CONFIG_DIR;
		assert.deepStrictEqual(sessionFiles(storage, ID), [
			path.join(config, 'projects', '-ws-a', ID), path.join(config, 'projects', '-ws-a', `${ID}.jsonl`), path.join(config, 'projects', '-ws-b', `${ID}.jsonl`),
			path.join(config, 'todos', `${ID}-agent-${ID}.json`),
		].sort());
		assert.deepStrictEqual(sessionFiles(storage, '../..'), [], 'no session id: no files');
		assert.deepStrictEqual(sessionFiles(storage, ''), []);
		assert.ok(!isSessionId('a/b') && !isSessionId('..') && isSessionId(ID));
	});

	test('deleteSession: its files and its record go; the other session\'s and the config stay', () => {
		recordSession(storage, ID, 1);
		assert.deepStrictEqual(deleteSession(storage, ID), []);
		assert.deepStrictEqual(sessionFiles(storage, ID), []);
		assert.strictEqual(sessionFiles(storage, OTHER).length, 1);
		assert.ok(fs.existsSync(path.join(agentFolders(storage).CLAUDE_CONFIG_DIR, 'settings.json')));
		assert.ok(!fs.existsSync(path.join(sessionRecords(storage), `${ID}.pid`)));
	});

	test('dispose: the files go, the record stays; what the agent writes later is removed at the next window start', () => {
		recordSession(storage, ID, 4194399);
		assert.deepStrictEqual(deleteSession(storage, ID, true), []);
		assert.deepStrictEqual(sessionFiles(storage, ID), []);
		assert.ok(fs.existsSync(path.join(sessionRecords(storage), `${ID}.pid`)), 'the record stays');
		// The cancelled agent writes its transcript once more.
		const late = path.join(agentFolders(storage).CLAUDE_CONFIG_DIR, 'projects', '-ws-a', `${ID}.jsonl`);
		fs.writeFileSync(late, 'x');
		assert.deepStrictEqual(staleSessions(storage, () => false), [ID]);
		deleteSession(storage, ID);
		assert.ok(!fs.existsSync(late) && !fs.existsSync(path.join(sessionRecords(storage), `${ID}.pid`)));
	});

	test('staleSessions: a record older than 24 h is stale even when its process id runs (a reused id)', () => {
		recordSession(storage, ID, process.pid);
		const record = path.join(sessionRecords(storage), `${ID}.pid`);
		assert.deepStrictEqual(staleSessions(storage, () => true), []);
		assert.deepStrictEqual(staleSessions(storage, () => true, Date.now() + SESSION_RECORD_MAX_AGE_MS + 60_000), [ID]);
		const old = new Date(Date.now() - SESSION_RECORD_MAX_AGE_MS - 60_000);
		fs.utimesSync(record, old, old);
		assert.deepStrictEqual(staleSessions(storage, () => true), [ID]);
	});

	test('staleSessions: a record whose process has gone, or unreadable, is stale; a running one is not', () => {
		recordSession(storage, ID, 111);
		recordSession(storage, OTHER, 222);
		fs.writeFileSync(path.join(sessionRecords(storage), 'not-a-session.txt'), '1');
		assert.deepStrictEqual(staleSessions(storage, (pid) => pid === 222), [ID]);
		assert.deepStrictEqual(staleSessions(storage, () => false), [ID, OTHER].sort());
		recordSession(storage, OTHER, process.pid);
		assert.ok(!staleSessions(storage).includes(OTHER), 'this process runs');
		assert.deepStrictEqual(staleSessions(storage, (pid) => pid === process.pid), [ID]);
	});
});
