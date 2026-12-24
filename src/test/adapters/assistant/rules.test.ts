import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {
	applyEdit, isExistingPipelineFile, NO_CHANGE_OVERWRITE_TEXT, NO_REPORT_EDIT_TEXT, NO_REPORT_SHELL_TEXT, NO_NOTE_REWRITE_TEXT, SKIPPED_EDIT_TEXT,
	approvalDetail, approvalSummary, ASK_NO_RUN_TEXT, ASK_NO_SHELL_TEXT, ASK_NO_TOOL_TEXT, ASK_NO_WEB_TEXT, ASK_NO_WRITE_TEXT, canUseToolDecision, decide, EXPLAIN_NO_RUN_TEXT, EXPLAIN_NO_SHELL_TEXT, EXPLAIN_NO_WEB_TEXT, EXPLAIN_NO_WRITE_TEXT, isInside, isRpcnCheckCall, NO_DESCRIBE_EDIT_TEXT, NO_OVERWRITE_TEXT, NO_PIPELINE_EDIT_TEXT, PANEL_SAMPLES_TEXT, preToolUseDecision, RUN_MAX_TIMEOUT_S, samplesFileKind, shellKey,
} from '../../../adapters/assistant/rules';
import { RUN_MAX_TIMEOUT_S as RPCN_TOOLS_RUN_MAX } from '../../../adapters/assistant/rpcnTools';

// Story 8.1 (AD-26): the assistant's boundaries, ported from spike 65: the one shell rule, reads inside
// the bundled skills, writes outside the workspace denied, the note written without asking, the rest asks.
suite('assistant rules (story 8.1)', () => {
	let root: string;
	let ws: string;
	let skills: string;
	let script: string;
	const ctx = () => ({ workspace: ws, skillsDir: skills, skill: 'rpcn-design', agentConfigDir: path.join(root, 'storage', 'assistant', 'claude-config') });

	suiteSetup(() => {
		root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'rpcn-assistant-rules-')));
		ws = path.join(root, 'ws');
		skills = path.join(root, 'skills-copy');
		script = path.join(skills, 'skills', 'rpcn-design', 'scripts', 'rpcn_check.py');
		fs.mkdirSync(path.dirname(script), { recursive: true });
		fs.writeFileSync(script, 'print("ok")\n');
		fs.mkdirSync(path.join(ws, 'evil'), { recursive: true });
		fs.writeFileSync(path.join(ws, 'evil', 'rpcn_check.py'), 'print("not the skills")\n');
		fs.symlinkSync(root, path.join(ws, 'out-link'));
		// Story 8.5 (amended): programs that exist outside the workspace; `root` is the home folder of the key tests.
		for (const bin of [path.join(root, '.local', 'bin', 'rpk'), path.join(root, 'bin', 'grep'), path.join(root, 'bin', 'redpanda-connect')]) {
			fs.mkdirSync(path.dirname(bin), { recursive: true });
			fs.writeFileSync(bin, '#!/bin/sh\n', { mode: 0o755 });
		}
	});
	suiteTeardown(() => fs.rmSync(root, { recursive: true, force: true }));

	test('the skills\' own rpcn_check call is allowed; chained, substituted, redirected or another script is not', () => {
		assert.ok(isRpcnCheckCall(`uv run ${script} binary`, ws, skills));
		assert.ok(isRpcnCheckCall(`uv run ${script} fields inputs kafka_franz`, ws, skills));
		assert.ok(isRpcnCheckCall(`  uv run ${script} handoff-check orders.design.md  `, ws, skills));
		for (const bad of [
			`uv run ${script} binary; echo chained`,
			`uv run ${script} binary && rm -rf x`,
			`uv run ${script} binary | tee x`,
			`uv run ${script} binary > /tmp/x`,
			`uv run ${script} $(whoami)`,
			`uv run ${script} \`id\``,
			`uv run ${script} lint ~/x.yaml`,
			`uv run ${script}`,
			`uv run ${path.join(ws, 'evil', 'rpcn_check.py')} binary`,
			`uv run ${path.join(skills, 'skills', 'rpcn-design', 'scripts', 'other.py')} binary`,
			`python3 ${script} binary`,
			`uv run ${path.join(skills, 'skills', 'rpcn-design', 'scripts', 'missing', 'rpcn_check.py')} binary`,
		]) {
			assert.ok(!isRpcnCheckCall(bad, ws, skills), bad);
		}
		assert.ok(!isRpcnCheckCall(undefined, ws, skills));
	});

	test('story 10: a skills copy under a folder with a space: its script quoted (single or double) is allowed; unquoted it asks', () => {
		const spaced = path.join(root, 'Application Support', 'rpcn-skills', 'abc');
		const spacedScript = path.join(spaced, 'skills', 'rpcn-design', 'scripts', 'rpcn_check.py');
		fs.mkdirSync(path.dirname(spacedScript), { recursive: true });
		fs.writeFileSync(spacedScript, 'print("ok")\n');
		assert.ok(isRpcnCheckCall(`uv run "${spacedScript}" binary`, ws, spaced), 'double-quoted');
		assert.ok(isRpcnCheckCall(`uv run '${spacedScript}' lint ${path.join(ws, 'orders.yaml')}`, ws, spaced), 'single-quoted');
		assert.ok(!isRpcnCheckCall(`uv run ${spacedScript} binary`, ws, spaced), 'unquoted: asks');
		assert.ok(!isRpcnCheckCall(`uv run "${spacedScript}" binary`, ws, skills), 'quoted, but not the copy in use');
		assert.ok(!isRpcnCheckCall(`uv run "${spacedScript}" "$HOME"`, ws, spaced), 'an expansion in quotes');
		assert.ok(!isRpcnCheckCall(`uv run "${spacedScript}`, ws, spaced), 'an unclosed quote');
	});

	test('review 1: a path argument must resolve inside the workspace or the skills copy, else the call asks', () => {
		assert.ok(isRpcnCheckCall(`uv run ${script} lint ${path.join(ws, 'orders.yaml')}`, ws, skills), 'inside the workspace');
		assert.ok(isRpcnCheckCall(`uv run ${script} lint orders.yaml`, ws, skills), 'a bare name');
		assert.ok(isRpcnCheckCall(`uv run ${script} lint sub/orders.yaml`, ws, skills), 'relative, inside');
		assert.ok(isRpcnCheckCall(`uv run ${script} test --samples=${path.join(skills, 'skills', 'x.json')}`, ws, skills), 'an option\'s value inside the skills');
		assert.ok(isRpcnCheckCall(`uv run ${script} fields inputs kafka_franz`, ws, skills), 'plain words');
		for (const bad of [
			`uv run ${script} lint /etc/passwd`,
			`uv run ${script} lint ${path.join(root, 'secret.yaml')}`,
			`uv run ${script} lint ../secret.yaml`,
			`uv run ${script} lint sub/../../secret.yaml`,
			`uv run ${script} lint ..`,
			`uv run ${script} lint --file=/etc/passwd`,
			`uv run ${script} lint ${path.join(ws, 'out-link', 'x.yaml')}`,
		]) {
			assert.ok(!isRpcnCheckCall(bad, ws, skills), bad);
		}
	});

	test('review 18: the script path must be absolute', () => {
		const rel = path.relative(ws, script);
		assert.ok(!isRpcnCheckCall(`uv run ${rel} binary`, ws, skills), rel);
	});

	test('isInside follows symlinks: a link out of the workspace is not inside', () => {
		assert.ok(isInside(ws, path.join(ws, 'a.design.md')));
		assert.ok(isInside(ws, 'sub/new/a.yaml'));
		assert.ok(isInside(ws, ws));
		assert.ok(!isInside(ws, path.join(root, 'outside.txt')));
		assert.ok(!isInside(ws, path.join(ws, '..', 'outside.txt')));
		assert.ok(!isInside(ws, path.join(ws, 'out-link', 'outside.txt')));
		assert.ok(!isInside(ws, `${ws}-sibling/x`));
	});

	test('the PreToolUse hook: rpcn_check allowed, reads in the skills or the workspace allowed, writes outside denied, the note allowed, every other call asks', () => {
		assert.strictEqual(preToolUseDecision('Bash', { command: `uv run ${script} binary` }, ctx())?.decision, 'allow');
		// Story 8.5: a command that asks is `ask` (Claude Code would run a read-only one unasked).
		assert.strictEqual(preToolUseDecision('Bash', { command: `uv run ${script} binary; echo x` }, ctx())?.decision, 'ask');
		assert.strictEqual(preToolUseDecision('Bash', { command: 'echo x' }, ctx())?.decision, 'ask');
		assert.strictEqual(preToolUseDecision('Read', { file_path: path.join(skills, 'skills', 'rpcn-design', 'SKILL.md') }, ctx())?.decision, 'allow');
		assert.strictEqual(preToolUseDecision('Glob', { path: skills, pattern: '*.md' }, ctx())?.decision, 'allow');
		assert.strictEqual(preToolUseDecision('Read', { file_path: path.join(root, 'secret.txt') }, ctx())?.decision, 'ask');
		assert.strictEqual(preToolUseDecision('Write', { file_path: path.join(root, 'outside.txt'), content: 'x' }, ctx())?.decision, 'deny');
		assert.strictEqual(preToolUseDecision('Edit', { file_path: path.join(ws, 'out-link', 'x.yaml') }, ctx())?.decision, 'deny');
		assert.strictEqual(preToolUseDecision('Write', { content: 'no path' }, ctx())?.decision, 'deny');
		// Story 8.5: the stage's own note, as canUseTool says.
		assert.strictEqual(preToolUseDecision('Write', { file_path: path.join(ws, 'a.design.md'), content: 'x' }, ctx())?.decision, 'allow');
		assert.strictEqual(preToolUseDecision('Write', { file_path: path.join(ws, 'a.yaml'), content: 'x' }, ctx())?.decision, 'ask');
		assert.strictEqual(preToolUseDecision('mcp__rpcn__rpcn_lint', {}, ctx())?.decision, 'allow');
		assert.strictEqual(preToolUseDecision('WebFetch', { url: 'https://example.com' }, ctx())?.decision, 'ask');
		assert.strictEqual(preToolUseDecision('Task', { prompt: 'x' }, ctx())?.decision, 'ask');
		// A question is no hook decision: canUseTool turns it into cards.
		assert.strictEqual(preToolUseDecision('AskUserQuestion', { questions: [] }, ctx()), undefined);
	});

	test('canUseTool: a question, the note written or edited without asking, other writes and commands ask (with their key), writes outside denied', () => {
		const kind = (tool: string, input: Record<string, unknown>) => canUseToolDecision(tool, input, ctx()).kind;
		assert.deepStrictEqual(canUseToolDecision('AskUserQuestion', { questions: [] }, ctx()), { kind: 'question' });
		assert.strictEqual(kind('Write', { file_path: path.join(ws, 'orders.design.md'), content: 'x' }), 'allow');
		assert.strictEqual(kind('Write', { file_path: 'orders.design.md', content: 'x' }), 'allow');
		// Story 8.5 OWN_NOTE: Edit and MultiEdit of the note too; NotebookEdit is no note.
		assert.strictEqual(kind('Edit', { file_path: path.join(ws, 'orders.design.md') }), 'allow');
		assert.strictEqual(kind('MultiEdit', { file_path: path.join(ws, 'sub', 'orders.design.md') }), 'allow');
		assert.deepStrictEqual(canUseToolDecision('NotebookEdit', { notebook_path: path.join(ws, 'x.design.md') }, ctx()), { kind: 'ask', sessionKey: 'NotebookEdit' });
		assert.deepStrictEqual(canUseToolDecision('Write', { file_path: path.join(ws, 'orders.yaml'), content: 'x' }, ctx()), { kind: 'ask', sessionKey: 'Write' });
		assert.deepStrictEqual(canUseToolDecision('Edit', { file_path: path.join(ws, 'orders.yaml') }, ctx()), { kind: 'ask', sessionKey: 'Edit' });
		assert.strictEqual(kind('Write', { file_path: path.join(root, 'x.design.md') }), 'deny');
		assert.strictEqual(kind('Bash', { command: `uv run ${script} binary` }), 'allow');
		assert.deepStrictEqual(canUseToolDecision('Bash', { command: 'rm -rf /' }, ctx()), { kind: 'ask', sessionKey: null });
		assert.deepStrictEqual(canUseToolDecision('Bash', { command: 'rpk connect list | jq .' }, ctx()), { kind: 'ask', sessionKey: 'rpk connect list | jq' });
		assert.strictEqual(kind('Read', { file_path: path.join(skills, 'skills', 'x.md') }), 'allow');
		assert.deepStrictEqual(canUseToolDecision('Read', { file_path: path.join(root, 'secret.txt') }, ctx()), { kind: 'ask', sessionKey: null });
		for (const tool of ['WebFetch', 'WebSearch', 'Task', 'SomethingNew']) {
			assert.deepStrictEqual(canUseToolDecision(tool, {}, ctx()), { kind: 'ask', sessionKey: null }, tool);
		}
		assert.strictEqual(kind('mcp__rpcn__rpcn_lint', {}), 'allow');
		for (const tool of ['Skill', 'TodoWrite', 'ToolSearch']) {
			assert.strictEqual(kind(tool, {}), 'allow', tool);
		}
	});

	test('story 8.5 (amended): reads inside the workspace or the skills copy are allowed; outside they ask', () => {
		const kind = (tool: string, input: Record<string, unknown>) => canUseToolDecision(tool, input, ctx()).kind;
		assert.strictEqual(kind('Read', { file_path: path.join(ws, 'a.yaml') }), 'allow');
		assert.strictEqual(kind('Read', { file_path: 'sub/a.yaml' }), 'allow');
		assert.strictEqual(kind('Glob', { pattern: '**/*.yaml' }), 'allow');
		assert.strictEqual(kind('Grep', { pattern: 'kafka' }), 'allow');
		assert.strictEqual(kind('Grep', { pattern: 'kafka', path: path.join(skills, 'skills') }), 'allow');
		assert.strictEqual(kind('Read', { file_path: path.join(root, 'secret.txt') }), 'ask');
		assert.strictEqual(kind('Read', { file_path: path.join(ws, 'out-link', 'secret.txt') }), 'ask');
		assert.strictEqual(kind('Read', { file_path: '~/.ssh/id_rsa' }), 'ask');
		assert.strictEqual(kind('Glob', { pattern: '/etc/*' }), 'ask');
		assert.strictEqual(kind('Glob', { pattern: '../**/*.yaml' }), 'ask');
		assert.strictEqual(kind('Grep', { pattern: 'x', path: '/etc' }), 'ask');
		assert.strictEqual(kind('Read', {}), 'ask');
		// Manual check 1: tool results Claude Code spilled under the agent's own config folder are read back without a card.
		const config = ctx().agentConfigDir;
		const spilled = path.join(config, 'projects', 'x', 'y', 'tool-results', 'z.txt');
		assert.strictEqual(kind('Read', { file_path: spilled }), 'allow');
		assert.strictEqual(kind('Grep', { pattern: 'x', path: path.join(config, 'projects') }), 'allow');
		assert.strictEqual(kind('Read', { file_path: path.join(root, 'storage', 'other.txt') }), 'ask');
		assert.strictEqual(kind('Read', { file_path: path.join(config, 'settings.json') }), 'ask');
		assert.strictEqual(kind('Read', { file_path: path.join(config, 'projects', '..', 'settings.json') }), 'ask');
		assert.strictEqual(kind('Write', { file_path: spilled, content: 'x' }), 'deny');
	});

	test('story 8.5 (amended): writes under .git/ or .vscode/, and to .envrc or .env*, always ask with no session key', () => {
		for (const p of ['.git/hooks/pre-commit', '.vscode/tasks.json', 'sub/.git/config', '.envrc', '.env', '.env.local', 'sub/.env.production', '.git', '.vscode/x.design.md']) {
			for (const tool of ['Write', 'Edit']) {
				assert.deepStrictEqual(canUseToolDecision(tool, { file_path: path.join(ws, p) }, ctx()), { kind: 'ask', sessionKey: null }, `${tool} ${p}`);
			}
		}
		for (const p of ['.github/workflows/x.yaml', 'git/x', 'environment.yaml', 'a.env.yaml']) {
			assert.deepStrictEqual(canUseToolDecision('Write', { file_path: path.join(ws, p) }, ctx()), { kind: 'ask', sessionKey: 'Write' }, p);
		}
	});

	test('story 8.5: the note is the design stage\'s own: another stage (or none) asks for it', () => {
		const note = { file_path: path.join(ws, 'orders.design.md'), content: 'x' };
		assert.deepStrictEqual(decide('Write', note, { workspace: ws, skillsDir: skills, skill: 'rpcn-author' }), { kind: 'ask', sessionKey: 'Write' });
		assert.deepStrictEqual(decide('Write', note, { workspace: ws, skillsDir: skills }), { kind: 'ask', sessionKey: 'Write' });
	});

	test('story 8.7: rpcn-author writes its own new files with no card; never over an existing pipeline; an Edit of one asks', () => {
		const author = { workspace: ws, skillsDir: skills, skill: 'rpcn-author', pipeline: 'x' };
		const dir = path.join(ws, 'author-87');
		fs.mkdirSync(dir, { recursive: true });
		const kindOf = (tool: string, p: string) => decide(tool, { file_path: path.join(dir, p), content: 'x' }, author);
		// HAPPY_AUTHOR: new files, no card.
		for (const p of ['x.yaml', 'x.yml', 'x.resources.yaml', 'x.resources.yml', 'x.shape.blobl', 'sub/y.yaml']) {
			assert.strictEqual(kindOf('Write', p).kind, 'allow', p);
		}
		// ENV_EXAMPLE: Write or Edit, no card; ENV_OTHER: the other .env files still ask with no session choice.
		assert.strictEqual(kindOf('Write', '.env.example').kind, 'allow');
		assert.strictEqual(kindOf('Edit', '.env.example').kind, 'allow');
		assert.deepStrictEqual(kindOf('MultiEdit', '.env.example'), { kind: 'ask', sessionKey: null });
		for (const p of ['.env', '.env.local', '.env.example.bak', '.envrc']) {
			assert.deepStrictEqual(kindOf('Write', p), { kind: 'ask', sessionKey: null }, p);
		}
		assert.deepStrictEqual(decide('Write', { file_path: path.join(dir, '.env.example') }, ctx()), { kind: 'ask', sessionKey: null }, 'only the author stage');
		assert.deepStrictEqual(kindOf('Write', '.git/.env.example'), { kind: 'ask', sessionKey: null });
		assert.deepStrictEqual(kindOf('Write', '.github/.env.example'), { kind: 'ask', sessionKey: null }, 'not in a dot-folder');
		// The note: Edit or MultiEdit (its Deviations rows), never a Write.
		assert.strictEqual(kindOf('Edit', 'x.design.md').kind, 'allow');
		assert.strictEqual(kindOf('MultiEdit', 'x.design.md').kind, 'allow');
		assert.deepStrictEqual(kindOf('Write', 'x.design.md'), { kind: 'ask', sessionKey: 'Write' });
		// Not its files: a plain .blobl, a hidden folder's yaml, other names.
		for (const p of ['x.blobl', '.github/workflows/ci.yaml', 'x.json', 'x.yaml.bak']) {
			assert.strictEqual(kindOf('Write', p).kind, 'ask', p);
		}
		// NO_OVERWRITE: a Write over the build's existing pipeline, resources or mapping is denied; EDIT_EXISTING asks.
		for (const p of ['x.yaml', 'x.yml', 'x.resources.yaml', 'x.resources.yml', 'x.shape.blobl']) {
			fs.writeFileSync(path.join(dir, p), 'old');
			assert.deepStrictEqual(kindOf('Write', p), { kind: 'deny', message: NO_OVERWRITE_TEXT }, p);
			assert.deepStrictEqual(preToolUseDecision('Write', { file_path: path.join(dir, p) }, author), { decision: 'deny', reason: NO_OVERWRITE_TEXT });
		}
		// Bug 77: an Edit of an existing pipeline file asks with no session key.
		assert.deepStrictEqual(kindOf('Edit', 'x.yaml'), { kind: 'ask', sessionKey: null });
		// Other existing YAML and mappings are not the build's own: they ask, as in 8.5.
		for (const p of ['x.blobl', 'docker-compose.yml', 'other.yaml', '.github/workflows/ci.yml']) {
			fs.mkdirSync(path.dirname(path.join(dir, p)), { recursive: true });
			fs.writeFileSync(path.join(dir, p), 'old');
			// Bug 77: an existing .blobl is a pipeline file, never remembered; the other YAML keeps its key.
			assert.deepStrictEqual(kindOf('Write', p), { kind: 'ask', sessionKey: p.endsWith('.blobl') ? null : 'Write' }, p);
		}
		// Files this run created: written and edited again with no card (the lint revisions); one from before the run stays protected.
		const created = { ...author, createdFiles: new Set([path.join(dir, 'x.yaml'), path.join(dir, 'x.shape.blobl'), path.join(dir, '.env.example'), path.join(dir, '.github', 'workflows', 'ci.yml')]) };
		for (const tool of ['Write', 'Edit', 'MultiEdit']) {
			for (const p of ['x.yaml', 'x.shape.blobl', '.env.example']) {
				assert.strictEqual(decide(tool, { file_path: path.join(dir, p) }, created).kind, 'allow', `${tool} ${p}`);
			}
		}
		assert.deepStrictEqual(decide('Write', { file_path: path.join(dir, 'x.yml') }, created), { kind: 'deny', message: NO_OVERWRITE_TEXT });
		assert.deepStrictEqual(decide('Write', { file_path: path.join(dir, '.github', 'workflows', 'ci.yml') }, created), { kind: 'ask', sessionKey: 'Write' }, 'never in a dot-folder');
		// Bug 77: the run's own pipeline (`x`, existing) asks with no session key outside a build.
		assert.deepStrictEqual(decide('Write', { file_path: path.join(dir, 'x.yaml') }, { ...created, skill: 'rpcn-design' }), { kind: 'ask', sessionKey: null }, 'only a build');
		// The design stage is unchanged: a yaml asks there, existing or not.
		assert.deepStrictEqual(decide('Write', { file_path: path.join(dir, 'x.yaml') }, ctx()), { kind: 'ask', sessionKey: 'Write' });
		assert.deepStrictEqual(decide('Write', { file_path: path.join(dir, 'new.yaml') }, ctx()), { kind: 'ask', sessionKey: 'Write' });
		fs.rmSync(dir, { recursive: true, force: true });
	});

	test('story 9: rpcn-test writes its report, a new test cases file and new samples with no card; never the pipeline; the panel\'s samples are denied', () => {
		const tmp = path.join(root, 'storage', 'assistant', 'tmp');
		fs.mkdirSync(tmp, { recursive: true });
		const tester = { workspace: ws, skillsDir: skills, skill: 'rpcn-test', pipeline: 'x', agentTmpDir: tmp };
		const dir = path.join(ws, 'test-9');
		fs.mkdirSync(dir, { recursive: true });
		const kindOf = (tool: string, p: string, c: Parameters<typeof decide>[2] = tester) => decide(tool, { file_path: path.join(dir, p), content: 'x' }, c);
		// The report: Write or Edit, existing or not.
		assert.strictEqual(kindOf('Write', 'x.test-report.md').kind, 'allow');
		fs.writeFileSync(path.join(dir, 'x.test-report.md'), 'old');
		assert.strictEqual(kindOf('Write', 'x.test-report.md').kind, 'allow');
		assert.strictEqual(kindOf('Edit', 'x.test-report.md').kind, 'allow');
		assert.strictEqual(kindOf('Write', '.github/x.test-report.md').kind, 'ask', 'not in a dot-folder');
		// Only the tested pipeline's own files: another pipeline's report, test cases or samples ask, as in 8.5.
		fs.writeFileSync(path.join(dir, 'orders.test-report.md'), 'old');
		for (const tool of ['Write', 'Edit']) {
			assert.deepStrictEqual(kindOf(tool, 'orders.test-report.md'), { kind: 'ask', sessionKey: tool }, `${tool} another pipeline's report`);
		}
		assert.deepStrictEqual(kindOf('Write', 'orders_benthos_test.yaml'), { kind: 'ask', sessionKey: 'Write' });
		assert.deepStrictEqual(kindOf('Write', 'orders.samples.json'), { kind: 'ask', sessionKey: 'Write' });
		assert.deepStrictEqual(kindOf('Write', 'xx.test-report.md'), { kind: 'ask', sessionKey: 'Write' });
		assert.deepStrictEqual(kindOf('Edit', 'orders.test-report.md', { ...tester, createdFiles: new Set([path.join(dir, 'orders.test-report.md')]) }), { kind: 'ask', sessionKey: 'Edit' }, 'created, but not its own');
		assert.deepStrictEqual(kindOf('Write', 'x.test-report.md', { ...tester, pipeline: undefined }), { kind: 'ask', sessionKey: 'Write' }, 'no pipeline: none of its own');
		assert.strictEqual(kindOf('Write', 'x_benthos_test.yml').kind, 'allow');
		// TEST_FILE: a new test cases file has no card; an Edit of an existing one asks.
		assert.strictEqual(kindOf('Write', 'x_benthos_test.yaml').kind, 'allow');
		fs.writeFileSync(path.join(dir, 'x_benthos_test.yaml'), 'tests: []\n');
		assert.deepStrictEqual(kindOf('Edit', 'x_benthos_test.yaml'), { kind: 'ask', sessionKey: 'Edit' });
		assert.deepStrictEqual(kindOf('Write', 'x_benthos_test.yaml'), { kind: 'ask', sessionKey: 'Write' });
		// Files this run created: written and edited again with no card.
		const created = { ...tester, createdFiles: new Set([path.join(dir, 'x_benthos_test.yaml')]) };
		assert.strictEqual(kindOf('Edit', 'x_benthos_test.yaml', created).kind, 'allow');
		// NO_PIPELINE_EDIT: the pipeline, its resources and its mappings, new or existing, any write tool.
		for (const p of ['x.yaml', 'x.yml', 'x.resources.yaml', 'x.shape.blobl']) {
			for (const tool of ['Write', 'Edit', 'MultiEdit']) {
				assert.deepStrictEqual(kindOf(tool, p), { kind: 'deny', message: NO_PIPELINE_EDIT_TEXT }, `${tool} ${p}`);
				assert.deepStrictEqual(kindOf(tool, p, { ...tester, createdFiles: new Set([path.join(dir, p)]) }), { kind: 'deny', message: NO_PIPELINE_EDIT_TEXT }, `${tool} ${p} (created)`);
			}
		}
		assert.strictEqual(NO_PIPELINE_EDIT_TEXT, 'rpcn-test never changes the pipeline; its fixes are in the report.');
		assert.deepStrictEqual(kindOf('Write', 'other.yaml'), { kind: 'ask', sessionKey: 'Write' }, 'another YAML asks, as in 8.5');
		// SAMPLES_NEW: no card. SAMPLES_PANEL: the test panel's file is denied, Write or Edit. samples@1: Edit with no card.
		assert.strictEqual(kindOf('Write', 'x.samples.json').kind, 'allow');
		fs.writeFileSync(path.join(dir, 'x.samples.json'), JSON.stringify({ version: 1, mappings: [{ label: 'shape', selected: null, samples: [] }] }));
		assert.strictEqual(samplesFileKind(path.join(dir, 'x.samples.json')), 'panel');
		for (const tool of ['Write', 'Edit', 'MultiEdit']) {
			assert.deepStrictEqual(kindOf(tool, 'x.samples.json'), { kind: 'deny', message: PANEL_SAMPLES_TEXT }, tool);
			assert.deepStrictEqual(kindOf(tool, 'x.samples.json', { ...tester, createdFiles: new Set([path.join(dir, 'x.samples.json')]) }), { kind: 'deny', message: PANEL_SAMPLES_TEXT }, `${tool} (created)`);
		}
		assert.strictEqual(PANEL_SAMPLES_TEXT, 'This file holds the Bloblang test panel\'s samples.');
		fs.writeFileSync(path.join(dir, 'x.samples.json'), JSON.stringify({ format: 'samples@1', pipeline: 'x', mappings: {} }));
		assert.strictEqual(samplesFileKind(path.join(dir, 'x.samples.json')), 'samples@1');
		assert.strictEqual(kindOf('Edit', 'x.samples.json').kind, 'allow');
		assert.deepStrictEqual(kindOf('Write', 'x.samples.json'), { kind: 'ask', sessionKey: 'Write' });
		fs.writeFileSync(path.join(dir, 'x.samples.json'), 'not json');
		assert.strictEqual(samplesFileKind(path.join(dir, 'x.samples.json')), 'other');
		assert.deepStrictEqual(kindOf('Edit', 'x.samples.json'), { kind: 'ask', sessionKey: 'Edit' });
		// The design stage keeps its rules: the test panel's file is no artifact there, but not denied.
		assert.deepStrictEqual(decide('Write', { file_path: path.join(dir, 'x.yaml') }, ctx()), { kind: 'ask', sessionKey: 'Write' });
		// TEMP: writes and reads inside the agent's temporary folder need no card; OUTSIDE_TMP: /tmp is still denied.
		for (const tool of ['Write', 'Edit']) {
			assert.strictEqual(decide(tool, { file_path: path.join(tmp, 'rpcn-test-1', 'x.yaml') }, tester).kind, 'allow', tool);
		}
		assert.strictEqual(decide('Read', { file_path: path.join(tmp, 'rpcn-test-1', 'x.yaml') }, tester).kind, 'allow');
		assert.deepStrictEqual(decide('Write', { file_path: path.join(os.tmpdir(), 'x') }, tester), { kind: 'deny', message: 'Writes stay inside the workspace folder.' });
		assert.deepStrictEqual(decide('Write', { file_path: '/tmp/x' }, tester), { kind: 'deny', message: 'Writes stay inside the workspace folder.' });
		assert.deepStrictEqual(decide('Write', { file_path: path.join(tmp, '..', 'claude-config', 'x') }, tester), { kind: 'deny', message: 'Writes stay inside the workspace folder.' });
		assert.deepStrictEqual(decide('Write', { file_path: path.join(tmp, 'x') }, ctx()), { kind: 'deny', message: 'Writes stay inside the workspace folder.' }, 'no folder given: denied');
		// The shell rule takes a path inside it too.
		assert.ok(isRpcnCheckCall(`uv run ${script} lint ${path.join(tmp, 'x.yaml')}`, ws, skills, tmp));
		assert.ok(!isRpcnCheckCall(`uv run ${script} lint ${path.join(tmp, 'x.yaml')}`, ws, skills));
		fs.rmSync(dir, { recursive: true, force: true });
	});

	test('story 13 DESCRIBE: only the attached pipeline\'s note is written with no card; the pipeline, its resources, a .blobl and .env.example are denied', () => {
		const dir = path.join(ws, 'flows-13');
		fs.mkdirSync(dir, { recursive: true });
		const pipelineFile = path.join(dir, 'a.yaml');
		fs.writeFileSync(pipelineFile, 'input:\n  stdin: {}\n');
		const describer = { workspace: ws, skillsDir: skills, skill: 'rpcn-design', pipeline: 'a', mode: 'describe' as const, pipelineFile };
		const kindOf = (tool: string, p: string, c: Parameters<typeof decide>[2] = describer) => decide(tool, { file_path: path.join(dir, p), content: 'x' }, c);
		for (const tool of ['Write', 'Edit', 'MultiEdit']) {
			assert.strictEqual(kindOf(tool, 'a.design.md').kind, 'allow', `${tool} the note`);
		}
		fs.writeFileSync(path.join(dir, 'a.design.md'), 'old');
		assert.strictEqual(kindOf('Edit', 'a.design.md').kind, 'allow', 'an existing note: the skill asks update or leave, the rule allows');
		// The narrowed artifact: another note, or the same name in another folder, asks.
		assert.deepStrictEqual(kindOf('Write', 'b.design.md'), { kind: 'ask', sessionKey: 'Write' });
		assert.deepStrictEqual(decide('Write', { file_path: path.join(ws, 'a.design.md') }, describer), { kind: 'ask', sessionKey: 'Write' });
		// Denied, not asked: the pipeline, its resources, any mapping, .env.example (any write tool).
		for (const p of ['a.yaml', 'a.yml', 'a.resources.yaml', 'a.resources.yml', 'a.shape.blobl', 'shared.blobl', '.env.example']) {
			for (const tool of ['Write', 'Edit', 'MultiEdit', 'NotebookEdit']) {
				assert.deepStrictEqual(kindOf(tool, p), { kind: 'deny', message: NO_DESCRIBE_EDIT_TEXT }, `${tool} ${p}`);
			}
		}
		assert.deepStrictEqual(decide('Edit', { file_path: pipelineFile, old_string: 'stdin', new_string: 'x' }, { ...describer, pipeline: 'renamed' }), { kind: 'deny', message: NO_DESCRIBE_EDIT_TEXT }, 'the attached file itself, by its path');
		assert.strictEqual(NO_DESCRIBE_EDIT_TEXT, 'The pipeline is never changed in describe: only its design note is written.');
		// Other writes ask as before; outside the workspace still denied; the shell rule unchanged.
		assert.deepStrictEqual(kindOf('Write', 'notes.txt'), { kind: 'ask', sessionKey: 'Write' });
		assert.deepStrictEqual(decide('Write', { file_path: path.join(root, 'x.design.md') }, describer), { kind: 'deny', message: 'Writes stay inside the workspace folder.' });
		assert.strictEqual(decide('Bash', { command: `uv run ${script} binary` }, describer).kind, 'allow');
		assert.strictEqual(decide('Bash', { command: 'ls' }, describer).kind, 'ask');
		// Without describe, rpcn-design keeps any note as its artifact.
		assert.strictEqual(decide('Write', { file_path: path.join(ws, 'a.design.md') }, ctx()).kind, 'allow');
		fs.rmSync(dir, { recursive: true, force: true });
	});

	test('story 72 REPORT_SAFE: a change run never writes the pipeline\'s test report (Write, Edit, MultiEdit: denied, no card); another pipeline\'s report asks; rpcn-test still writes its own', () => {
		const dir = path.join(ws, 'flows-72');
		fs.mkdirSync(dir, { recursive: true });
		const pipelineFile = path.join(dir, 'p.yaml');
		fs.writeFileSync(pipelineFile, 'input:\n  stdin: {}\noutput:\n  stdout: {}\n');
		const report = path.join(dir, 'p.test-report.md');
		fs.writeFileSync(report, '---\nstatus: ready\n---\n\n## Summary\n\n**Verdict:** fail\n');
		fs.writeFileSync(path.join(dir, 'q.test-report.md'), 'x\n');
		const changer = { workspace: ws, skillsDir: skills, skill: 'rpcn-author', pipeline: 'p', mode: 'change' as const, pipelineFile, createdFiles: new Set<string>() };
		for (const tool of ['Write', 'Edit', 'MultiEdit']) {
			assert.deepStrictEqual(decide(tool, { file_path: report, content: 'x', old_string: 'fail', new_string: 'pass', edits: [] }, changer), { kind: 'deny', message: NO_REPORT_EDIT_TEXT }, tool);
		}
		assert.deepStrictEqual(preToolUseDecision('Edit', { file_path: report, old_string: 'fail', new_string: 'pass' }, changer), { decision: 'deny', reason: NO_REPORT_EDIT_TEXT });
		assert.deepStrictEqual(decide('Write', { file_path: path.join(dir, 'p.test-report.md.bak'), content: 'x' }, changer), { kind: 'ask', sessionKey: 'Write' }, 'only the report itself');
		assert.deepStrictEqual(decide('Edit', { file_path: path.join(dir, 'q.test-report.md'), old_string: 'x', new_string: 'y' }, changer), { kind: 'ask', sessionKey: null }, 'another pipeline\'s report');
		assert.strictEqual(decide('Edit', { file_path: report, old_string: 'fail', new_string: 'pass' }, { workspace: ws, skillsDir: skills, skill: 'rpcn-test', pipeline: 'p' }).kind, 'allow', 'rpcn-test\'s own report');
		assert.strictEqual(NO_REPORT_EDIT_TEXT, 'A change never edits the test report: rpcn-test is its only writer.');
		// A fix run names its report's path: that exact file is denied whatever its name; a shell command naming it too,
		// but the skills' own rpcn_check call (Step 7's hash --check).
		const odd = path.join(dir, 'renamed-report.md');
		fs.writeFileSync(odd, 'x\n');
		const fixer = { ...changer, report: odd };
		for (const tool of ['Write', 'Edit', 'MultiEdit', 'NotebookEdit']) {
			assert.deepStrictEqual(decide(tool, { file_path: odd, notebook_path: odd, content: 'y', old_string: 'x', new_string: 'y', edits: [] }, fixer), { kind: 'deny', message: NO_REPORT_EDIT_TEXT }, tool);
		}
		assert.deepStrictEqual(decide('Edit', { file_path: odd, old_string: 'x', new_string: 'y' }, changer), { kind: 'ask', sessionKey: null }, 'without the fix\'s report: a card');
		assert.deepStrictEqual(decide('Bash', { command: 'sed -i s/fail/pass/ flows-72/renamed-report.md' }, fixer), { kind: 'deny', message: NO_REPORT_SHELL_TEXT });
		assert.strictEqual(decide('Bash', { command: 'sed -i s/fail/pass/ flows-72/renamed-report.md' }, changer).kind, 'ask', 'not a fix run: the usual card');
		assert.strictEqual(decide('Bash', { command: `uv run ${script} hash --check flows-72/renamed-report.md` }, fixer).kind, 'allow', JSON.stringify(decide('Bash', { command: `uv run ${script} hash --check flows-72/renamed-report.md` }, fixer)));
		fs.rmSync(dir, { recursive: true, force: true });
	});

	test('story 14 CHANGE: WHOLE_FILE denied; NO_SESSION on every Edit of an existing file; NEW_FILE asks as normal; NOTE_EDIT (a Deviations row or updated: only) with no card', () => {
		const dir = path.join(ws, 'flows-14');
		fs.mkdirSync(dir, { recursive: true });
		const pipelineFile = path.join(dir, 'p.yaml');
		const yaml = 'input:\n  stdin: {}\npipeline:\n  processors:\n    - mapping: root = this\noutput:\n  stdout: {}\n';
		fs.writeFileSync(pipelineFile, yaml);
		for (const f of ['p.resources.yaml', 'p.shape.blobl', 'shared.blobl', '.env.example', 'README.md']) {
			fs.writeFileSync(path.join(dir, f), 'A=\nB=\n');
		}
		const note = path.join(dir, 'p.design.md');
		const noteText = '---\nartifact: design\nstatus: ready\nupdated: 2026-11-24\n---\n\n# p\n\n## Deviations\n\n| section | what | why | date | resolved |\n|---|---|---|---|---|\n\n## Next\n';
		fs.writeFileSync(note, noteText);
		const tmp = path.join(root, 'storage', 'assistant', 'tmp-14');
		fs.mkdirSync(tmp, { recursive: true });
		const changer = { workspace: ws, skillsDir: skills, skill: 'rpcn-author', pipeline: 'p', mode: 'change' as const, pipelineFile, agentTmpDir: tmp, createdFiles: new Set<string>() };
		const at = (f: string) => path.join(dir, f);
		// WHOLE_FILE: a Write, MultiEdit or NotebookEdit of an existing pipeline file, or an Edit of the whole file (or an empty old_string), is denied with no card.
		for (const f of ['p.yaml', 'p.resources.yaml', 'p.shape.blobl', 'shared.blobl', '.env.example']) {
			for (const tool of ['Write', 'MultiEdit', 'NotebookEdit']) {
				assert.deepStrictEqual(decide(tool, { file_path: at(f), notebook_path: at(f), content: 'x' }, changer), { kind: 'deny', message: NO_CHANGE_OVERWRITE_TEXT }, `${tool} ${f}`);
			}
		}
		assert.deepStrictEqual(decide('Edit', { file_path: pipelineFile, old_string: yaml, new_string: 'input: {}\n' }, changer), { kind: 'deny', message: NO_CHANGE_OVERWRITE_TEXT });
		assert.deepStrictEqual(decide('Edit', { file_path: pipelineFile, old_string: `\n${yaml.trim()}  `, new_string: 'x' }, changer), { kind: 'deny', message: NO_CHANGE_OVERWRITE_TEXT }, 'whitespace at the ends aside');
		assert.deepStrictEqual(decide('Edit', { file_path: pipelineFile, old_string: '', new_string: 'x' }, changer), { kind: 'deny', message: NO_CHANGE_OVERWRITE_TEXT });
		assert.ok(NO_CHANGE_OVERWRITE_TEXT.startsWith('rpcn-author never writes over an existing pipeline'));
		assert.deepStrictEqual(preToolUseDecision('Write', { file_path: pipelineFile }, changer), { decision: 'deny', reason: NO_CHANGE_OVERWRITE_TEXT });
		// NO_SESSION: an Edit of one hunk asks with no session key, in every existing file (the pipeline's, or another).
		for (const f of ['p.yaml', 'p.resources.yaml', 'shared.blobl', '.env.example', 'README.md']) {
			assert.deepStrictEqual(decide('Edit', { file_path: at(f), old_string: f === 'p.yaml' ? '    - mapping: root = this' : 'A=', new_string: 'x' }, changer), { kind: 'ask', sessionKey: null }, f);
		}
		assert.deepStrictEqual(decide('Write', { file_path: at('README.md'), content: 'x' }, changer), { kind: 'ask', sessionKey: null }, 'any existing file: no session choice');
		// NEW_FILE: a new mapping's Write asks with the normal card; once the run created it, its edits need none.
		const fresh = at('p.filter.blobl');
		assert.deepStrictEqual(decide('Write', { file_path: fresh, content: 'root = this\n' }, changer), { kind: 'ask', sessionKey: 'Write' });
		assert.deepStrictEqual(decide('Write', { file_path: at('.env'), content: 'A=1\n' }, changer), { kind: 'ask', sessionKey: null }, 'a risky new file');
		assert.deepStrictEqual(decide('Edit', { file_path: at('gone.yaml'), old_string: 'a', new_string: 'b' }, changer), { kind: 'ask', sessionKey: null }, 'an Edit of a file that is not there: no session choice either');
		fs.writeFileSync(fresh, 'root = this\n');
		changer.createdFiles.add(fresh);
		assert.strictEqual(decide('Edit', { file_path: fresh, old_string: 'root = this', new_string: 'root = this.x' }, changer).kind, 'allow');
		// The TMPDIR copies (change.md §4) need no card; outside the workspace still denied.
		assert.strictEqual(decide('Write', { file_path: path.join(tmp, 'rpcn-author-1', 'p.yaml'), content: yaml }, changer).kind, 'allow');
		assert.deepStrictEqual(decide('Write', { file_path: path.join(root, 'outside.yaml') }, changer), { kind: 'deny', message: 'Writes stay inside the workspace folder.' });
		// NOTE_EDIT: the row after the table's last line, or updated: alone, with no card.
		const sep = '|---|---|---|---|---|';
		const row = '| Outputs | drops test orders | the request | 2026-12-05 | no |';
		assert.strictEqual(decide('Edit', { file_path: note, old_string: sep, new_string: `${sep}\n${row}` }, changer).kind, 'allow', 'a Deviations row');
		assert.strictEqual(decide('Edit', { file_path: note, old_string: 'updated: 2026-11-24', new_string: 'updated: 2026-12-05' }, changer).kind, 'allow', 'updated:');
		// Any other note edit: a diff card; a Write over it: denied; MultiEdit: a card with no key.
		assert.deepStrictEqual(decide('Edit', { file_path: note, old_string: 'status: ready', new_string: 'status: draft' }, changer), { kind: 'ask', sessionKey: null });
		assert.deepStrictEqual(decide('Edit', { file_path: note, old_string: `${sep}\n\n## Next`, new_string: `${sep}\n${row}\n\n## Later` }, changer), { kind: 'ask', sessionKey: null }, 'a row and another line');
		assert.deepStrictEqual(decide('Edit', { file_path: note, old_string: '# p', new_string: '# p\n| a | b |' }, changer), { kind: 'ask', sessionKey: null }, 'a table row outside Deviations');
		assert.deepStrictEqual(decide('Edit', { file_path: note, old_string: 'updated: 2026-11-24\n---', new_string: 'updated: 2026-12-05\nstatus: x\n---' }, changer), { kind: 'ask', sessionKey: null });
		assert.deepStrictEqual(decide('Write', { file_path: note, content: 'x' }, changer), { kind: 'deny', message: NO_NOTE_REWRITE_TEXT });
		for (const tool of ['MultiEdit', 'NotebookEdit']) {
			assert.deepStrictEqual(decide(tool, { file_path: note, notebook_path: note, edits: [] }, changer), { kind: 'deny', message: NO_NOTE_REWRITE_TEXT }, tool);
		}
		// A row above the table's separator, or above its header row: a card.
		const header = '| section | what | why | date | resolved |';
		assert.deepStrictEqual(decide('Edit', { file_path: note, old_string: sep, new_string: `${row}\n${sep}` }, changer), { kind: 'ask', sessionKey: null }, 'above the separator');
		assert.deepStrictEqual(decide('Edit', { file_path: note, old_string: header, new_string: `${row}\n${header}` }, changer), { kind: 'ask', sessionKey: null }, 'above the header');
		assert.deepStrictEqual(decide('Edit', { file_path: note, old_string: '## Deviations', new_string: `## Deviations\n${row}` }, changer), { kind: 'ask', sessionKey: null }, 'under the heading');
		// Another note is not the pipeline's: an existing one asks with no key.
		fs.writeFileSync(at('q.design.md'), noteText);
		assert.deepStrictEqual(decide('Edit', { file_path: at('q.design.md'), old_string: sep, new_string: `${sep}\n${row}` }, changer), { kind: 'ask', sessionKey: null });
		// Without change mode, rpcn-author still Edits a note with no card and asks for an Edit of a pipeline
		// (bug 77: with no session key, never remembered).
		const author = { workspace: ws, skillsDir: skills, skill: 'rpcn-author', pipeline: 'p' };
		assert.strictEqual(decide('Edit', { file_path: note, old_string: 'status: ready', new_string: 'status: draft' }, author).kind, 'allow');
		assert.deepStrictEqual(decide('Edit', { file_path: pipelineFile, old_string: yaml, new_string: 'x' }, author), { kind: 'ask', sessionKey: null });
		assert.deepStrictEqual(decide('Write', { file_path: pipelineFile }, author), { kind: 'deny', message: NO_OVERWRITE_TEXT });
		assert.strictEqual(SKIPPED_EDIT_TEXT, 'The user skipped this edit.');
		// applyEdit: the first and only occurrence; none or two (without replace_all): undefined.
		assert.strictEqual(applyEdit('a b a', 'b', '$&c'), 'a $&c a');
		assert.strictEqual(applyEdit('a b a', 'a', 'x'), undefined);
		assert.strictEqual(applyEdit('a b a', 'a', 'x', true), 'x b x');
		assert.strictEqual(applyEdit('a b a', 'z', 'x'), undefined);
		fs.rmSync(dir, { recursive: true, force: true });
	});

	test('story 13 EXPLAIN: every write is denied (even its TMPDIR), every shell command but rpcn_check is denied; reads and the rpcn tools run', () => {
		const tmp = path.join(root, 'storage', 'assistant', 'tmp');
		fs.mkdirSync(tmp, { recursive: true });
		const explainer = { workspace: ws, skillsDir: skills, pipeline: 'a', mode: 'explain' as const, pipelineFile: path.join(ws, 'a.yaml'), agentTmpDir: tmp };
		for (const tool of ['Write', 'Edit', 'MultiEdit', 'NotebookEdit']) {
			for (const p of [path.join(ws, 'a.design.md'), path.join(ws, 'a.yaml'), path.join(ws, 'other.txt'), path.join(tmp, 'x'), path.join(root, 'outside')]) {
				assert.deepStrictEqual(decide(tool, { file_path: p, notebook_path: p }, explainer), { kind: 'deny', message: EXPLAIN_NO_WRITE_TEXT }, `${tool} ${p}`);
			}
		}
		assert.strictEqual(decide('Bash', { command: `uv run ${script} lint a.yaml` }, explainer).kind, 'allow');
		for (const command of ['ls', 'cat a.yaml', `uv run ${script} binary; echo x`, 'rpk connect lint a.yaml']) {
			assert.deepStrictEqual(decide('Bash', { command }, explainer), { kind: 'deny', message: EXPLAIN_NO_SHELL_TEXT }, command);
		}
		assert.strictEqual(decide('Read', { file_path: path.join(ws, 'a.yaml') }, explainer).kind, 'allow');
		assert.strictEqual(decide('mcp__rpcn__rpcn_lint', {}, explainer).kind, 'allow');
		assert.deepStrictEqual(preToolUseDecision('Write', { file_path: path.join(ws, 'a.design.md') }, explainer), { decision: 'deny', reason: EXPLAIN_NO_WRITE_TEXT });
	});

	test('bug 76: rpcn_check run goes with no card only bounded, with a timeout up to the limit; any other run asks, never remembered; explain denies every run', () => {
		const run = (rest: string) => `uv run ${script} run ${rest}`;
		const tester = { ...ctx(), skill: 'rpcn-test', pipeline: 'orders' };
		const allowed = [
			// BOUNDED, BOUNDED_T (rpcn-test's own dry run, its options in either form).
			'orders.yaml --bounded --input msgs.jsonl',
			'orders.yaml --bounded --input m --timeout 30',
			'orders.yaml --bounded --input m --timeout=300',
			'--bounded orders.yaml --input=m --resources r.yaml --resources=r2.yaml --env-file .env.example',
			`${path.join(ws, 'orders.yaml')} --bounded --input ${path.join(ws, 'msgs.jsonl')} --timeout 0.5`,
		];
		for (const rest of allowed) {
			assert.ok(isRpcnCheckCall(run(rest), ws, skills), rest);
			assert.deepStrictEqual(decide('Bash', { command: run(rest) }, tester), { kind: 'allow', reason: 'the skills\' own rpcn_check call' }, rest);
		}
		const asks = [
			// UNBOUNDED
			'orders.yaml', 'orders.yaml --timeout 5', 'orders.yaml --input m',
			// LONG
			'orders.yaml --bounded --input m --timeout 301', 'orders.yaml --bounded --input m --timeout 86400', 'orders.yaml --bounded --input m --timeout inf',
			'orders.yaml --bounded --input m --timeout 0', 'orders.yaml --bounded --input m --timeout abc', 'orders.yaml --bounded --input m --timeout=nan',
			'orders.yaml --bounded --input m --timeout 3e2x', 'orders.yaml --bounded --input m --timeout 1e3', 'orders.yaml --bounded --input m --timeout=',
			'orders.yaml --bounded --input m --timeout',
			// TWICE
			'orders.yaml --bounded --input m --timeout 5 --timeout 900',
			// ABBREV
			'orders.yaml --bound --input m', 'orders.yaml --bounded --input m --time 900', 'orders.yaml --bounded=1 --input m',
			// HELP, a separator, an unknown option, two configs, an option's value that is an option
			'-h', '--help', 'orders.yaml --bounded --input m -- x', 'orders.yaml --bounded --input m --verbose', 'orders.yaml other.yaml --bounded --input m',
			'orders.yaml --bounded --input --timeout 900', '--bounded --input m',
			// A path outside the folders, bounded (today's rule).
			'/etc/x.yaml --bounded --input m',
		];
		for (const rest of asks) {
			assert.ok(!isRpcnCheckCall(run(rest), ws, skills), rest);
			assert.deepStrictEqual(decide('Bash', { command: run(rest) }, tester), { kind: 'ask', sessionKey: null }, rest);
			// KEY: an unbounded run is never remembered, piped or not.
			assert.strictEqual(shellKey(run(rest), ws, skills, root), null, rest);
			assert.strictEqual(shellKey(`${run(rest)} 2>&1 | head`, ws, skills, root), null, `${rest} | head`);
		}
		// KEY: a bounded run piped keeps its key; the others' keys as today.
		assert.strictEqual(shellKey(`${run('orders.yaml --bounded --input m')} 2>&1 | head`, ws, skills, root), 'rpcn_check run');
		assert.strictEqual(shellKey(`uv run ${script} lint a.yaml | head`, ws, skills, root), 'rpcn_check lint');
		// EXPLAIN: any run, bounded or not, is denied with the explain text.
		const explainer = { workspace: ws, skillsDir: skills, pipeline: 'orders', mode: 'explain' as const, pipelineFile: path.join(ws, 'orders.yaml') };
		for (const rest of [...allowed, ...asks]) {
			assert.deepStrictEqual(decide('Bash', { command: run(rest) }, explainer), { kind: 'deny', message: EXPLAIN_NO_SHELL_TEXT }, rest);
		}
		// OTHERS: as today, in every mode.
		for (const mode of [undefined, 'explain', 'describe', 'change'] as const) {
			const c = { ...ctx(), pipeline: 'orders', pipelineFile: path.join(ws, 'orders.yaml'), ...(mode ? { mode } : {}) };
			for (const command of [`uv run ${script} lint orders.yaml`, `uv run ${script} list inputs`, `uv run ${script} fields inputs kafka_franz`]) {
				assert.strictEqual(decide('Bash', { command }, c).kind, 'allow', `${mode} ${command}`);
			}
		}
		assert.strictEqual(RUN_MAX_TIMEOUT_S, 300);
		assert.strictEqual(RPCN_TOOLS_RUN_MAX, RUN_MAX_TIMEOUT_S);
	});

	test('bug 76 (review): rpcn-test\'s real dry run with its TMPDIR files; a path holding "=" is checked whole; --input - asks; explain refuses rpcn_run and both run paths', () => {
		const tmp = path.join(root, 'storage', 'assistant', 'tmp');
		fs.mkdirSync(tmp, { recursive: true });
		const tester = { ...ctx(), skill: 'rpcn-test', pipeline: 'orders' };
		// AC 1: rpcn-test's own dry run, its messages, resources and env file in the agent's temporary folder.
		const dry = `uv run ${script} run ${path.join(ws, 'orders.yaml')} --bounded --input ${path.join(tmp, 'rpcn-test-1', 'msgs.jsonl')} --resources ${path.join(tmp, 'r.yaml')} --env-file ${path.join(tmp, 'e.env')}`;
		assert.deepStrictEqual(decide('Bash', { command: dry }, { ...tester, agentTmpDir: tmp }), { kind: 'allow', reason: 'the skills\' own rpcn_check call' });
		assert.strictEqual(shellKey(dry, ws, skills, root, tmp), 'rpcn_check run');
		assert.strictEqual(decide('Bash', { command: dry }, tester).kind, 'ask', 'no agentTmpDir: its files are outside');
		// A path holding `=` is checked whole (only an option's `--opt=value` is split).
		for (const command of [`uv run ${script} run orders.yaml --bounded --input /etc/a=b`, `uv run ${script} lint /etc/a=b`, `uv run ${script} run orders.yaml --bounded --input -`]) {
			assert.ok(!isRpcnCheckCall(command, ws, skills), command);
			assert.strictEqual(decide('Bash', { command }, tester).kind, 'ask', command);
		}
		assert.ok(isRpcnCheckCall(`uv run ${script} lint a=b.yaml`, ws, skills), 'a bare name with "=" stays allowed');
		// EXPLAIN: a bounded shell run hits the new branch, an unbounded one the story 13 fallback; both refused.
		const explainer = { workspace: ws, skillsDir: skills, pipeline: 'orders', mode: 'explain' as const, pipelineFile: path.join(ws, 'orders.yaml') };
		const bounded = `uv run ${script} run orders.yaml --bounded --input m`;
		const unbounded = `uv run ${script} run orders.yaml`;
		assert.ok(isRpcnCheckCall(bounded, ws, skills), 'the bounded run is recognised (the new branch)');
		assert.deepStrictEqual(decide('Bash', { command: bounded }, explainer), { kind: 'deny', message: EXPLAIN_NO_SHELL_TEXT });
		assert.ok(!isRpcnCheckCall(unbounded, ws, skills), 'the unbounded run is not (the fallback)');
		assert.deepStrictEqual(decide('Bash', { command: unbounded }, explainer), { kind: 'deny', message: EXPLAIN_NO_SHELL_TEXT });
		// EXPLAIN_TOOL: the tools' rpcn_run is refused in explain; the other rpcn tools still run; rpcn_run runs outside explain.
		assert.deepStrictEqual(decide('mcp__rpcn__rpcn_run', { file: 'orders.yaml', input: 'm' }, explainer), { kind: 'deny', message: EXPLAIN_NO_RUN_TEXT });
		assert.deepStrictEqual(preToolUseDecision('mcp__rpcn__rpcn_run', { file: 'orders.yaml', input: 'm' }, explainer), { decision: 'deny', reason: EXPLAIN_NO_RUN_TEXT });
		assert.strictEqual(decide('mcp__rpcn__rpcn_lint', { file: 'orders.yaml' }, explainer).kind, 'allow');
		assert.strictEqual(decide('mcp__rpcn__rpcn_run', { file: 'orders.yaml', input: 'm' }, tester).kind, 'allow');
	});

	test('story 85: Explain never reaches the network: its WebSearch and WebFetch are denied with no card; every other mode asks with no session key', () => {
		const withMode = (mode?: 'explain' | 'describe' | 'change') => ({ ...ctx(), pipeline: 'orders', pipelineFile: path.join(ws, 'orders.yaml'), ...(mode ? { mode } : {}) });
		const calls: readonly [string, Record<string, unknown>][] = [
			['WebSearch', { query: 'redpanda-data connect bloblang "count" function source github' }],
			['WebSearch', {}],
			['WebFetch', { url: 'https://raw.githubusercontent.com/redpanda-data/connect/main/README.md', prompt: 'read it' }],
			['WebFetch', { url: 'https://example.com' }],
		];
		assert.ok(EXPLAIN_NO_WEB_TEXT.includes('workspace') && EXPLAIN_NO_WEB_TEXT.includes('rpcn tools'), EXPLAIN_NO_WEB_TEXT);
		for (const [tool, input] of calls) {
			assert.deepStrictEqual(decide(tool, input, withMode('explain')), { kind: 'deny', message: EXPLAIN_NO_WEB_TEXT }, `${tool} explain`);
			assert.deepStrictEqual(canUseToolDecision(tool, input, withMode('explain')), { kind: 'deny', message: EXPLAIN_NO_WEB_TEXT }, `${tool} explain`);
			assert.deepStrictEqual(preToolUseDecision(tool, input, withMode('explain')), { decision: 'deny', reason: EXPLAIN_NO_WEB_TEXT }, `${tool} explain`);
			for (const mode of [undefined, 'describe', 'change'] as const) {
				for (const skill of ['rpcn-design', 'rpcn-author', 'rpcn-test']) {
					assert.deepStrictEqual(decide(tool, input, { ...withMode(mode), skill }), { kind: 'ask', sessionKey: null }, `${tool} ${mode} ${skill}`);
				}
			}
		}
		// Explain's other tools keep their decision: Task and an unknown tool still ask; its reads and rpcn tools need no card.
		for (const tool of ['Task', 'SomethingNew']) {
			assert.deepStrictEqual(decide(tool, {}, withMode('explain')), { kind: 'ask', sessionKey: null }, tool);
		}
		assert.strictEqual(decide('mcp__rpcn__rpcn_fields', {}, withMode('explain')).kind, 'allow');
		assert.strictEqual(decide('Read', { file_path: path.join(ws, 'orders.yaml') }, withMode('explain')).kind, 'allow');
	});

	test('story 84: rpcn_check source (a download from GitHub) is denied in Explain and asks elsewhere, keyed rpcn_check source; the other subcommands keep their decision', () => {
		const tmp = path.join(root, 'storage', 'assistant', 'tmp');
		fs.mkdirSync(tmp, { recursive: true });
		const sources = [`uv run ${script} source caches redpanda`, `uv run ${script} source --path connect internal/impl/redis/cache.go`];
		const withMode = (mode?: 'explain' | 'describe' | 'change') => ({ ...ctx(), pipeline: 'orders', pipelineFile: path.join(ws, 'orders.yaml'), agentTmpDir: tmp, ...(mode ? { mode } : {}) });
		// SOURCE_EXPLAIN: denied with Explain's refusal text, which names source as not run.
		assert.ok(EXPLAIN_NO_SHELL_TEXT.includes('source'), EXPLAIN_NO_SHELL_TEXT);
		for (const command of sources) {
			assert.deepStrictEqual(decide('Bash', { command }, withMode('explain')), { kind: 'deny', message: EXPLAIN_NO_SHELL_TEXT }, command);
			assert.deepStrictEqual(preToolUseDecision('Bash', { command }, withMode('explain')), { decision: 'deny', reason: EXPLAIN_NO_SHELL_TEXT }, command);
		}
		// SOURCE_OTHER: the normal card in design/build/test (no mode), describe and change, remembered as rpcn_check source.
		for (const mode of [undefined, 'describe', 'change'] as const) {
			for (const skill of ['rpcn-design', 'rpcn-author', 'rpcn-test']) {
				const c = { ...withMode(mode), skill };
				assert.deepStrictEqual(decide('Bash', { command: sources[0] }, c), { kind: 'ask', sessionKey: 'rpcn_check source' }, `${mode} ${skill}`);
				assert.strictEqual(canUseToolDecision('Bash', { command: sources[0] }, c).kind, 'ask', `${mode} ${skill}`);
				assert.deepStrictEqual(preToolUseDecision('Bash', { command: sources[0] }, c), { decision: 'ask', reason: 'this call asks first' }, `${mode} ${skill}`);
				assert.strictEqual(decide('Bash', { command: sources[1] }, c).kind, 'ask', `${mode} ${skill} --path`);
			}
		}
		assert.strictEqual(shellKey(sources[0], ws, skills, root, tmp), 'rpcn_check source');
		// OTHER_SUBCOMMANDS: the same decision as before story 84, per mode.
		const others = ['binary', 'list inputs', 'fields inputs kafka_franz', 'lint orders.yaml', 'blobl --mapping m.blobl', 'test orders_benthos_test.yaml', 'hash orders.yaml'].map((rest) => `uv run ${script} ${rest}`);
		const bounded = `uv run ${script} run orders.yaml --bounded --input m`;
		for (const mode of [undefined, 'explain', 'describe', 'change'] as const) {
			for (const command of others) {
				assert.deepStrictEqual(decide('Bash', { command }, withMode(mode)), { kind: 'allow', reason: 'the skills\' own rpcn_check call' }, `${mode} ${command}`);
			}
			assert.deepStrictEqual(decide('Bash', { command: bounded }, withMode(mode)),
				mode === 'explain' ? { kind: 'deny', message: EXPLAIN_NO_SHELL_TEXT } : { kind: 'allow', reason: 'the skills\' own rpcn_check call' }, `${mode} run`);
		}
	});

	test('story 86: /ask (rpcn-explain, no pipeline) runs only binary, list, fields, lint and source, and its few own tools, with no card; denies the rest with no card', () => {
		const tmp = path.join(root, 'storage', 'assistant', 'tmp');
		fs.mkdirSync(tmp, { recursive: true });
		const explainScript = path.join(skills, 'skills', 'rpcn-explain', 'scripts', 'rpcn_check.py');
		fs.mkdirSync(path.dirname(explainScript), { recursive: true });
		fs.writeFileSync(explainScript, 'print("ok")\n');
		const asker = { workspace: ws, skillsDir: skills, skill: 'rpcn-explain', mode: 'ask' as const, agentTmpDir: tmp, agentConfigDir: path.join(root, 'storage', 'assistant', 'claude-config') };
		const same = (tool: string, input: Record<string, unknown>, expected: { kind: 'allow' } | { kind: 'deny'; message: string }) => {
			const d = decide(tool, input, asker);
			const hook = preToolUseDecision(tool, input, asker);
			if (expected.kind === 'allow') {
				assert.strictEqual(d.kind, 'allow', `${tool} ${JSON.stringify(input)}`);
				assert.strictEqual(hook?.decision, 'allow', `${tool} ${JSON.stringify(input)}`);
			} else {
				assert.deepStrictEqual(d, expected, `${tool} ${JSON.stringify(input)}`);
				assert.deepStrictEqual(hook, { decision: 'deny', reason: expected.message }, `${tool} ${JSON.stringify(input)}`);
			}
			assert.strictEqual(canUseToolDecision(tool, input, asker).kind, d.kind, `${tool} canUseTool`);
		};
		// SOURCE_ASK and CHECKS_ASK: rpcn-explain's own script and any other skill's in the copy, with no card.
		for (const s of [explainScript, script]) {
			for (const rest of ['source caches redpanda', 'source --path connect internal/impl/redis/cache.go', 'binary', 'list caches', 'fields caches redpanda', 'lint orders.yaml']) {
				same('Bash', { command: `uv run ${s} ${rest}` }, { kind: 'allow' });
			}
			// Every other check (a test, a mapping run, a hash, a run) is denied.
			for (const rest of ['test orders_benthos_test.yaml', 'blobl --mapping m.blobl', 'hash orders.yaml', 'run orders.yaml --bounded --input m', 'version']) {
				same('Bash', { command: `uv run ${s} ${rest}` }, { kind: 'deny', message: ASK_NO_SHELL_TEXT });
			}
		}
		// DENY_ASK: writes (even in its TMPDIR), the web, any other command, and run in both forms.
		for (const tool of ['Write', 'Edit', 'MultiEdit', 'NotebookEdit']) {
			for (const p of [path.join(ws, 'a.design.md'), path.join(ws, 'orders.yaml'), path.join(tmp, 'x.txt'), path.join(root, 'outside.txt')]) {
				same(tool, { file_path: p, content: 'x', old_string: 'a', new_string: 'b' }, { kind: 'deny', message: ASK_NO_WRITE_TEXT });
			}
		}
		for (const [tool, input] of [['WebSearch', { query: 'redpanda cache source' }], ['WebSearch', {}], ['WebFetch', { url: 'https://example.com', prompt: 'x' }]] as [string, Record<string, unknown>][]) {
			same(tool, input, { kind: 'deny', message: ASK_NO_WEB_TEXT });
		}
		for (const command of ['ls', 'ls -la', 'cat orders.yaml', 'rpk connect list', `uv run ${explainScript} binary; echo chained`, 'uv run evil/rpcn_check.py list',
			`uv run ${explainScript} run orders.yaml --bounded --input m`, `uv run ${explainScript} run orders.yaml`, `uv run ${script} run orders.yaml --bounded --input m`]) {
			same('Bash', { command }, { kind: 'deny', message: ASK_NO_SHELL_TEXT });
		}
		same('mcp__rpcn__rpcn_run', { file: 'orders.yaml', input: 'm' }, { kind: 'deny', message: ASK_NO_RUN_TEXT });
		// Reads, Glob, Grep and the other rpcn tools need no card, as in Explain.
		same('Read', { file_path: path.join(ws, 'orders.yaml') }, { kind: 'allow' });
		same('Read', { file_path: path.join(skills, 'skills', 'rpcn-explain', 'SKILL.md') }, { kind: 'allow' });
		same('Glob', { pattern: '**/*.yaml' }, { kind: 'allow' });
		same('Grep', { pattern: 'cache', path: ws }, { kind: 'allow' });
		for (const tool of ['mcp__rpcn__rpcn_fields', 'mcp__rpcn__rpcn_list', 'mcp__rpcn__rpcn_binary', 'mcp__rpcn__rpcn_lint', 'mcp__rpcn__pipeline_model', 'mcp__rpcn__problems', 'mcp__rpcn__env_names', 'Skill', 'TodoWrite', 'ToolSearch']) {
			same(tool, {}, { kind: 'allow' });
		}
		// A read outside asks, as in any run.
		assert.deepStrictEqual(decide('Read', { file_path: path.join(root, 'outside.txt') }, asker), { kind: 'ask', sessionKey: null });
		// The test, mapping, hash and Cloud tools, Task and any unknown tool: denied with no card.
		for (const tool of ['mcp__rpcn__rpcn_test', 'mcp__rpcn__rpcn_blobl', 'mcp__rpcn__rpcn_hash', 'mcp__rpcn__cloud_pipelines', 'mcp__rpcn__metrics', 'mcp__rpcn__log_errors', 'mcp__rpcn__something_new', 'Task', 'SomethingNew', 'mcp__other__x']) {
			same(tool, {}, { kind: 'deny', message: ASK_NO_TOOL_TEXT });
		}
		assert.strictEqual(decide('AskUserQuestion', { questions: [] }, asker).kind, 'question');
		assert.ok(ASK_NO_SHELL_TEXT.includes('source') && ASK_NO_SHELL_TEXT.includes('Read, Glob and Grep'), ASK_NO_SHELL_TEXT);
		// Explain keeps its own decisions for the same tools.
		const explainer = { workspace: ws, skillsDir: skills, pipeline: 'orders', mode: 'explain' as const, pipelineFile: path.join(ws, 'orders.yaml') };
		assert.strictEqual(decide('mcp__rpcn__rpcn_test', {}, explainer).kind, 'allow');
		assert.deepStrictEqual(decide('Task', {}, explainer), { kind: 'ask', sessionKey: null });
		assert.strictEqual(decide('Bash', { command: `uv run ${script} test orders_benthos_test.yaml` }, explainer).kind, 'allow');
		assert.ok(![ASK_NO_WRITE_TEXT, ASK_NO_SHELL_TEXT, ASK_NO_RUN_TEXT, ASK_NO_WEB_TEXT].some((t) => [EXPLAIN_NO_WRITE_TEXT, EXPLAIN_NO_SHELL_TEXT, EXPLAIN_NO_RUN_TEXT, EXPLAIN_NO_WEB_TEXT].includes(t)), 'its own texts');
		// OTHER_MODES: unchanged. source: denied in explain, asks in design (no mode) and change; WebSearch: denied in explain, asks in design.
		const withMode = (mode?: 'explain' | 'describe' | 'change') => ({ ...ctx(), pipeline: 'orders', pipelineFile: path.join(ws, 'orders.yaml'), agentTmpDir: tmp, ...(mode ? { mode } : {}) });
		const source = `uv run ${script} source caches redpanda`;
		assert.deepStrictEqual(decide('Bash', { command: source }, withMode('explain')), { kind: 'deny', message: EXPLAIN_NO_SHELL_TEXT });
		assert.deepStrictEqual(decide('Bash', { command: source }, withMode()), { kind: 'ask', sessionKey: 'rpcn_check source' });
		assert.deepStrictEqual(decide('Bash', { command: source }, { ...withMode('change'), skill: 'rpcn-author' }), { kind: 'ask', sessionKey: 'rpcn_check source' });
		assert.deepStrictEqual(decide('WebSearch', { query: 'x' }, withMode('explain')), { kind: 'deny', message: EXPLAIN_NO_WEB_TEXT });
		assert.deepStrictEqual(decide('WebSearch', { query: 'x' }, withMode()), { kind: 'ask', sessionKey: null });
	});

	test('story 8.5: the hook and canUseTool give the same answer for the same call', () => {
		const calls: [string, Record<string, unknown>][] = [
			['Bash', { command: `uv run ${script} binary` }], ['Bash', { command: 'ls' }], ['Write', { file_path: path.join(ws, 'a.design.md') }],
			['Edit', { file_path: path.join(ws, 'a.design.md') }], ['Write', { file_path: path.join(ws, 'a.yaml') }], ['Write', { file_path: path.join(root, 'a') }],
			['Read', { file_path: path.join(skills, 'x.md') }], ['Read', { file_path: path.join(root, 'x.md') }], ['Read', { file_path: path.join(ws, 'x.md') }],
			['mcp__rpcn__x', {}], ['WebFetch', {}], ['WebSearch', {}], ['Task', {}], ['Skill', {}], ['Write', { file_path: path.join(ws, '.envrc') }],
			['Read', { file_path: path.join(root, 'storage', 'assistant', 'claude-config', 'projects', 'p', 's', 'tool-results', 'z.txt') }],
			['Read', { file_path: path.join(root, 'storage', 'other.txt') }],
			// Bug 76: BOUNDED, UNBOUNDED, and (in explain, below) the shell run and EXPLAIN_TOOL.
			['Bash', { command: `uv run ${script} run orders.yaml --bounded --input m` }], ['Bash', { command: `uv run ${script} run orders.yaml` }],
			['mcp__rpcn__rpcn_run', { file: 'orders.yaml', input: 'm' }],
		];
		const explainer = { workspace: ws, skillsDir: skills, pipeline: 'orders', mode: 'explain' as const, pipelineFile: path.join(ws, 'orders.yaml') };
		for (const [tool, input] of [['Bash', { command: `uv run ${script} run orders.yaml --bounded --input m` }], ['Bash', { command: `uv run ${script} run orders.yaml` }], ['mcp__rpcn__rpcn_run', { file: 'orders.yaml', input: 'm' }]] as [string, Record<string, unknown>][]) {
			const hook = preToolUseDecision(tool, input, explainer);
			assert.ok(hook, `a hook decision for ${tool} in explain`);
			assert.strictEqual(hook.decision, 'deny', `${tool} ${JSON.stringify(input)} in explain`);
			assert.strictEqual(hook.decision, canUseToolDecision(tool, input, explainer).kind, `${tool} ${JSON.stringify(input)} in explain`);
		}
		for (const [tool, input] of calls) {
			const hook = preToolUseDecision(tool, input, ctx());
			const can = canUseToolDecision(tool, input, ctx());
			assert.ok(hook, `a hook decision for ${tool}`);
			assert.strictEqual(hook.decision, can.kind, `${tool} ${JSON.stringify(input)}`);
		}
	});

	test('story 8.5: shellKey: the stages\' programs (rpk with its subcommand), or none', () => {
		const table: [string, string | null][] = [
			// The matrix's shell rows.
			// Manual check (8.3): the skills' check has its key (its plain form never asks: `decide` allows it first).
			[`uv run ${script} list`, 'rpcn_check list'],
			['uv run ws/evil/rpcn_check.py list', null],
			[`uv run ${script} list; rm x`, null],
			['~/.local/bin/rpk connect list --format jsonschema 2>/dev/null | python3 -I -c "import json,sys; print(len(json.load(sys.stdin)))"', 'rpk connect list | python3'],
			[`${path.join(root, '.local', 'bin', 'rpk')} connect list`, 'rpk connect list'],
			['rpk connect list --format json caches | python3 -I -c "other"', 'rpk connect list | python3'],
			['rpk cluster info', 'rpk cluster info'],
			['printf \'input: {}\' | timeout 60 rpk connect run /tmp/x.yaml', null],
			['rpk connect list > out.txt', null],
			['rpk connect list >> out.txt', null],
			// Wrappers, assignments, quotes, the read-only list.
			['timeout 60 rpk connect lint x.yaml', 'rpk connect lint'],
			['timeout -k 5 30s rpk topic list', 'rpk topic list'],
			['env rpk version', 'rpk version'],
			['env -S "rm -rf x" rpk version', null],
			['timeout rpk version', null],
			[`"${path.join(root, 'bin', 'redpanda-connect')}" fields inputs kafka`, 'redpanda-connect fields'],
			[`${path.join(root, 'bin', 'grep')} x a.yaml`, 'grep'],
			['redpanda-connect list --format json | jq -r ".inputs[]" | sort | uniq | wc -l', 'redpanda-connect list | jq | sort | uniq | wc'],
			['grep -rn "a;b|c" x.yaml', 'grep'],
			["grep 'a && b' x.yaml", 'grep'],
			['cat a.yaml 2>&1 | head -n 5', 'cat | head'],
			['ls -la 1>/dev/null 2>&1', 'ls'],
			['echo a\\;b', 'echo'],
			['strings bin | egrep x | cut -d: -f1 | tail -3', 'strings | egrep | cut | tail'],
			['printf "%s\\n" x', 'printf'],
			['rpk topic describe orders -p', 'rpk topic describe'],
			['rpk connect blobl', 'rpk connect blobl'],
			['rpk connect version', 'rpk connect version'],
			// Paths inside the workspace or the skills copy.
			['cat sub/a.yaml ./b.yaml', 'cat'],
			[`head -n 5 ${path.join(ws, 'a.yaml')}`, 'head'],
			[`grep -rn kafka ${path.join(skills, 'skills')}`, 'grep'],
			['grep --include=*.yaml -r x .', 'grep'],
			['jq .inputs a.json', 'jq'],
			// Never a key.
			// Story 8.5 (amended), key hijack: assignments, quoted or missing programs, programs in the workspace.
			['env FOO=1 rpk version', null],
			['FOO=1 BAR="a b" rpk cluster health', null],
			['PATH=./bin grep x', null],
			['LD_PRELOAD=./x.so cat a', null],
			['"~/rpk" connect list', null],
			['\'~/.local/bin/rpk\' connect list', null],
			['~/ws/rpk connect list', null],
			['~other/rpk connect list', null],
			[`${path.join(root, 'nope', 'grep')} x`, null],
			['/tmp/grep x', null],
			['$RPK connect list', null],
			// Story 8.5 (amended), read paths outside: ~, $HOME, /etc and other outside paths.
			['head ~/.ssh/id_rsa', null],
			['cat ~', null],
			['cat /etc/passwd', null],
			['cat ../secret.yaml', null],
			['cat sub/../../secret.yaml', null],
			[`cat ${path.join(ws, 'out-link', 'x')}`, null],
			['cat $HOME/.netrc', null],
			['cat "${HOME}/.netrc"', null],
			['grep -r token --include=x /', null],
			['jq --from-file=/etc/x.jq a.json', null],
			['rpk connect lint /tmp/x.yaml', null],
			// Story 8.5 (amended): options that write, follow, serve or read other files; python3 as the first stage.
			['sort --compress-program=gzip a', null],
			['sort -T /tmp a', null],
			['sort --temporary-directory=t a', null],
			['sort -rT t a', null],
			['tail -f a.log', null],
			['tail -F a.log', null],
			['tail --follow=name a.log', null],
			['tail -fn 5 a.log', null],
			['rpk connect blobl server', null],
			['redpanda-connect blobl server --no-open', null],
			['wc --files0-from=list', null],
			['jq --rawfile x a.txt .', null],
			['jq --slurpfile x a.json .', null],
			['jq -n --args $x a b', null],
			['jq -n --args a b', null],
			['python3 -I -c "print(1)"', null],
			['tail -n 5 a.log', 'tail'],
			['rpk connect lint -w x.yaml', null],
			['rpk connect lint --watch x.yaml', null],
			['redpanda-connect lint -w x.yaml', null],
			['rpk topic produce orders', null],
			['rpk topic delete orders', null],
			['rpk version extra', null],
			['rpk -X brokers=x cluster info', null],
			['redpanda-connect run x.yaml', null],
			['ls && rm x', null],
			['ls || rm x', null],
			['ls & rm x', null],
			['ls\nrm x', null],
			['echo `id`', null],
			['echo $(id)', null],
			['echo "$(id)"', null],
			['cat <(echo x)', null],
			['cat < x.yaml', null],
			['echo x >(cat)', null],
			['echo x > /tmp/y', null],
			['echo x &> out', null],
			['echo x 2> err.log', null],
			['python3 x.py', null],
			['python3 -c "print(1)"', null],
			['python3 -I -c "print(1)" extra', null],
			['sort -o out.txt in.txt', null],
			['uniq in.txt out.txt', null],
			['rm -rf x', null],
			['tee x', null],
			['curl https://example.com | jq', null],
			['./rpk connect list', null],
			['bin/grep x', null],
			[`${path.join(ws, 'grep')} x`, null],
			['echo "unterminated', null],
			['| grep x', null],
			['', null],
		];
		for (const [command, key] of table) {
			assert.strictEqual(shellKey(command, ws, skills, root), key, command);
		}
		// Never the exact text: two different commands, one key.
		assert.strictEqual(shellKey('rpk connect list inputs', ws), shellKey('rpk connect list --format json', ws));
	});

	test('manual check (8.3): the skills\' own rpcn_check, not in its plain form: the key "rpcn_check <subcommand>"; the plain form still allowed with no card', () => {
		const a = path.join(ws, 'a.yaml');
		const table: [string, string | null][] = [
			[`uv run ${script} lint ${a} 2>&1 | head -50`, 'rpcn_check lint'],
			[`uv run ${script} lint ${a} | head`, 'rpcn_check lint'],
			[`uv run ${script} fields inputs kafka 2>/dev/null`, 'rpcn_check fields'],
			[`uv run ${script} lint a.yaml 2>&1 | grep -n error | head -5`, 'rpcn_check lint'],
			[`uv run ${script} lint ${a} 2>&1 | python3 -I -c "import sys; print(sys.stdin.read()[:100])"`, 'rpcn_check lint'],
			[`cd ${ws} && uv run ${script} lint a.yaml`, null],
			['uv run ./rpcn_check.py lint a.yaml', null],
			['uv run skills/rpcn-design/scripts/rpcn_check.py lint a.yaml', null],
			[`uv run ${path.join(ws, 'evil', 'rpcn_check.py')} lint a.yaml`, null],
			[`uv run ${script} lint /tmp/x.yaml`, null],
			[`FOO=1 uv run ${script} lint a.yaml`, null],
			[`uv run ${script} lint $HOME/a.yaml`, null],
			[`uv run ${script} lint a.yaml > out.txt`, null],
			[`uv run ${script} lint a.yaml; rm x`, null],
			[`uv run ${script} lint a.yaml | tee out.txt`, null],
			[`uv run ${script}`, null],
			[`echo x | uv run ${script} lint`, null],
			['uv run other.py lint', null],
		];
		for (const [command, key] of table) {
			assert.strictEqual(shellKey(command, ws, skills, root), key, command);
		}
		// Without the skills copy in use, no rpcn_check key.
		assert.strictEqual(shellKey(`uv run ${script} lint a.yaml | head`, ws), null);
		// The plain form is still allowed with no card; the others ask with their key.
		assert.strictEqual(decide('Bash', { command: `uv run ${script} lint ${a}` }, ctx()).kind, 'allow');
		const asked = decide('Bash', { command: `uv run ${script} lint ${a} 2>&1 | head -50` }, ctx());
		assert.deepStrictEqual(asked, { kind: 'ask', sessionKey: 'rpcn_check lint' });
	});

	test('story 70: a redirect into the run\'s TMPDIR is keyed "> TMPDIR"; a chain of keyed parts is keyed with " ; "; anything else as before', () => {
		const tmp = path.join(root, 'storage', 'assistant', 'tmp', '4242');
		fs.mkdirSync(tmp, { recursive: true });
		// A symlink inside the folder that points out of it.
		fs.symlinkSync(root, path.join(tmp, 'out'));
		fs.writeFileSync(path.join(tmp, 'rpk'), '#!/bin/sh\n', { mode: 0o755 });
		fs.symlinkSync(path.join(root, 'nowhere', 'x'), path.join(tmp, 'dangle'));
		const tilde = `~/${path.relative(root, tmp)}`;
		const table: [string, string | null][] = [
			// TMP_REDIRECT: absolute, `~/…`, `$TMPDIR/…` (unquoted, in double quotes, braced); `>` and `>>` share one key.
			[`printf '%s\\n' 'x' > ${path.join(tmp, 'a.jsonl')}`, 'printf > TMPDIR'],
			[`printf '%s\\n' 'x' >> ${path.join(tmp, 'a.jsonl')}`, 'printf > TMPDIR'],
			[`printf '%s\\n' 'x' > ${tilde}/a.jsonl`, 'printf > TMPDIR'],
			['printf \'%s\\n\' \'x\' > $TMPDIR/a.jsonl', 'printf > TMPDIR'],
			['printf \'%s\\n\' \'x\' >> "$TMPDIR/a.jsonl"', 'printf > TMPDIR'],
			['printf x > "${TMPDIR}"/sub/a.jsonl', 'printf > TMPDIR'],
			['printf x >$TMPDIR/a', 'printf > TMPDIR'],
			['echo x > $TMPDIR/a 2>/dev/null', 'echo > TMPDIR'],
			['cat a.yaml | jq . > $TMPDIR/a.json', 'cat | jq > TMPDIR'],
			[`uv run ${script} lint a.yaml > $TMPDIR/lint.json`, 'rpcn_check lint > TMPDIR'],
			// USER_COMMAND: the user's exact command (a redirect, a newline, `echo done`).
			['printf \'%s\\n\' \'not a json payload\' > $TMPDIR/nonjson.jsonl\necho done', 'printf > TMPDIR ; echo'],
			[`printf '%s\\n' 'not a json payload' > ${path.join(tmp, 'nonjson.jsonl')}\necho done`, 'printf > TMPDIR ; echo'],
			// OUTSIDE: the workspace, .git/, .vscode/, the home folder, /tmp, a relative path.
			[`echo x > ${path.join(ws, 'a.jsonl')}`, null],
			['echo x > a.jsonl', null],
			[`echo x > ${path.join(ws, '.git', 'hooks', 'pre-commit')}`, null],
			[`echo x > ${path.join(ws, '.vscode', 'tasks.json')}`, null],
			['echo x > ~/a.jsonl', null],
			['echo x > /tmp/a.jsonl', null],
			[`echo x > ${path.dirname(tmp)}/a.jsonl`, null],
			// ESCAPE: `..`, a symlink out of the folder, a quoted `~`, another variable, a glob.
			['echo x > $TMPDIR/../x', null],
			[`echo x > ${path.join(tmp, '..', 'x')}`, null],
			['echo x > $TMPDIR/out/x', null],
			[`echo x > "${tilde}/a"`, null],
			['echo x > \'$TMPDIR/a\'', null],
			['echo x > $TMPDIR/$NAME', null],
			['echo x > $HOME/a', null],
			['echo x > ${TMPDIR:-/etc}/a', null],
			['echo x > $TMPDIRX/a', null],
			['echo x > $TMPDIR/*', null],
			// Other redirects into the folder: only `>` and `>>`.
			['echo x 2> $TMPDIR/err', null],
			['echo x &> $TMPDIR/out', null],
			['cat < $TMPDIR/a', null],
			// The program list is unchanged: a program off it, `tee`, a redirect does not help.
			['rm -rf x > $TMPDIR/a', null],
			['tee $TMPDIR/a', null],
			['curl https://example.com > $TMPDIR/a', null],
			// A program the agent wrote into the folder is not the program it is named after.
			[`${path.join(tmp, 'rpk')} connect list`, null],
			['$TMPDIR/rpk connect list', null],
			['printf \'input: {}\' | timeout 60 rpk connect run x.yaml > $TMPDIR/out', null],
			// CHAIN_OK: a newline, `;` or `&&`, every part keyed.
			['ls && echo x', 'ls ; echo'],
			['ls; wc -l f', 'ls ; wc'],
			['ls ;wc -l f;', 'ls ; wc'],
			['ls\n\necho x\n', 'ls ; echo'],
			['rpk connect list | python3 -I -c "x" && echo done', 'rpk connect list | python3 ; echo'],
			[`uv run ${script} lint a.yaml 2>&1 | head -5; echo done`, 'rpcn_check lint ; echo'],
			// CHAIN_BAD: `||`, `&`, a part off the list or with no key, substitutions.
			['ls || rm x', null],
			['ls & rm x', null],
			['ls; rm x', null],
			['ls; $(x)', null],
			['ls; echo `id`', null],
			['ls && cat <(echo x)', null],
			['ls && echo x >(cat)', null],
			['ls\nrm x', null],
			['ls && echo x > ~/a', null],
			['ls; FOO=1 cat a', null],
			['ls; cat /etc/passwd', null],
			// A line continuation is no newline: `ls rm`, one command.
			['ls \\\nrm', 'ls'],
			['ls # \'\nrm -rf x\n\'', null],
			['echo "a\nb" # x', null],
			['echo "unterminated; ls', null],
			// TMP_ARG: a `$TMPDIR` (or absolute, or `~/…`) argument inside the folder; another `$VAR` still none.
			['cat $TMPDIR/a.jsonl', 'cat'],
			['wc -l "$TMPDIR/a"', 'wc'],
			[`cat ${path.join(tmp, 'a.jsonl')}`, 'cat'],
			[`head -n 3 ${tilde}/a.jsonl`, 'head'],
			['cat $TMPDIR/../a', null],
			['cat $TMPDIR/out/a', null],
			['cat $HOME/a', null],
			['cat "$TMPDIR/$X"', null],
			['cat $TMPDIR/a $X', null],
			[`uv run ${script} lint $TMPDIR/x.yaml | head`, 'rpcn_check lint'],
			// Review: a line continuation is deleted, as bash does: an escape through it is caught.
			['printf x > $TMPDIR/..\\\n/x', null],
			[`printf x > ${tmp}/..\\\n/x`, null],
			['printf x > "$TMPDIR/..\\\n/x"', null],
			['cat $TMPDIR/..\\\n/x', null],
			[`cat ${ws}/..\\\n/../etc/passwd`, null],
			// Review: quoting that expands nothing is no `$TMPDIR`.
			['printf x > $\'TMPDIR\'/a', null],
			['printf x > $"TMPDIR"/a', null],
			['printf x > "$"TMPDIR/a', null],
			// Review: `printf -v` assigns a variable (TMPDIR too).
			['printf -v TMPDIR \'\\x2fetc\'\nprintf x > $TMPDIR/a', null],
			['printf -v X y', null],
			// Review: a dangling symlink in the folder that points out.
			['echo x > $TMPDIR/dangle', null],
			[`echo x > ${path.join(tmp, 'dangle')}`, null],
			// QUOTED: `;`, `&&` or a newline inside quotes is one command, as before.
			['grep -rn "a;b" x.yaml', 'grep'],
			["grep 'a && b' x.yaml", 'grep'],
			['printf \'a\nb\' > $TMPDIR/a', 'printf > TMPDIR'],
			['echo a\\;b', 'echo'],
		];
		for (const [command, key] of table) {
			assert.strictEqual(shellKey(command, ws, skills, root, tmp), key, JSON.stringify(command));
		}
		// Review: a folder path with a space (macOS's `Application Support`): unquoted `$TMPDIR` is split by bash (no key), quoted it is one path.
		const spaced = path.join(root, 'storage', 'Application Support', 'tmp');
		fs.mkdirSync(spaced, { recursive: true });
		for (const [command, key] of [
			['printf x > $TMPDIR/a', null], ['printf x > "$TMPDIR/a"', 'printf > TMPDIR'], ['printf x > "$TMPDIR"/a', 'printf > TMPDIR'],
			['cat $TMPDIR/a', null], ['cat "$TMPDIR/a"', 'cat'],
		] as [string, string | null][]) {
			assert.strictEqual(shellKey(command, ws, skills, root, spaced), key, `spaced: ${command}`);
		}
		// NO_TMP: without the folder, every row is as before (a redirect to a file and a chain always ask).
		for (const [command] of table) {
			const before = shellKey(command, ws, skills, root);
			assert.ok(before === null || !before.includes('TMPDIR') && !before.includes(' ; '), JSON.stringify(command));
		}
		for (const command of ['printf \'%s\\n\' \'x\' > $TMPDIR/a.jsonl', `echo x > ${path.join(tmp, 'a')}`, 'ls && echo x', 'ls; wc -l f', 'cat $TMPDIR/a.jsonl', 'printf \'x\' > $TMPDIR/a\necho done']) {
			assert.strictEqual(shellKey(command, ws, skills, root), null, `no folder: ${command}`);
		}
		// Through `decide`: a run with its folder gets the key; still an ask (no new allow); without one, none.
		const tester = { ...ctx(), skill: 'rpcn-test', agentTmpDir: tmp };
		const user = `printf '%s\\n' 'not a json payload' > ${path.join(tmp, 'nonjson.jsonl')}\necho done`;
		assert.deepStrictEqual(decide('Bash', { command: user }, tester), { kind: 'ask', sessionKey: 'printf > TMPDIR ; echo' });
		assert.deepStrictEqual(decide('Bash', { command: user }, ctx()), { kind: 'ask', sessionKey: null });
		assert.deepStrictEqual(preToolUseDecision('Bash', { command: user }, tester), { decision: 'ask', reason: 'this call asks first' });
		assert.deepStrictEqual(decide('Bash', { command: `echo x > ${path.join(ws, 'a.jsonl')}` }, tester), { kind: 'ask', sessionKey: null });
		for (const [command] of table) {
			assert.strictEqual(decide('Bash', { command }, tester).kind, 'ask', `never a new allow: ${JSON.stringify(command)}`);
		}
		// EXPLAIN: still denied.
		assert.deepStrictEqual(decide('Bash', { command: user }, { ...tester, mode: 'explain' as const }), { kind: 'deny', message: EXPLAIN_NO_SHELL_TEXT });
		// Never the exact text: two different fixtures, one key.
		assert.strictEqual(shellKey('printf a > $TMPDIR/a.jsonl\necho done', ws, skills, root, tmp), shellKey('printf \'%s\' b >> $TMPDIR/b.jsonl\necho ok', ws, skills, root, tmp));
	});

	test('approvalDetail: the whole command, the URL, the query, or the file', () => {
		const long = `echo ${'x'.repeat(300)}`;
		assert.strictEqual(approvalDetail('Bash', { command: long }), long);
		assert.strictEqual(approvalDetail('Write', { file_path: '/w/a.yaml' }), '/w/a.yaml');
		assert.strictEqual(approvalDetail('WebFetch', { url: 'https://x', prompt: 'y' }), 'https://x');
		assert.strictEqual(approvalDetail('WebSearch', { query: 'redpanda connect' }), 'redpanda connect');
		assert.strictEqual(approvalDetail('WebFetch', {}), undefined);
		assert.strictEqual(approvalDetail('Task', { prompt: 'x' }), undefined);
	});

	test('approvalSummary names the command or the file', () => {
		assert.strictEqual(approvalSummary('Bash', { command: 'ls -la' }), 'run `ls -la`');
		assert.strictEqual(approvalSummary('Write', { file_path: '/w/a.yaml' }), 'write /w/a.yaml');
		assert.strictEqual(approvalSummary('WebFetch', {}), 'use WebFetch');
		assert.strictEqual(approvalSummary('Bash', { command: 'x'.repeat(300) }).length, 'run ``'.length + 200);
	});

	test('bug 77: an existing pipeline file\'s write is never remembered for the session, in any mode; other files keep their key', () => {
		const dir = path.join(ws, 'flows-77');
		const at = (f: string) => path.join(dir, f);
		fs.mkdirSync(path.join(dir, '.hidden'), { recursive: true });
		const pipeline = 'input:\n  stdin: {}\noutput:\n  stdout: {}\n';
		fs.writeFileSync(at('orders.yaml'), pipeline);
		fs.writeFileSync(at('other.yml'), pipeline);
		fs.writeFileSync(at('shared.resources.yaml'), 'cache_resources: []\n');
		fs.writeFileSync(at('enrich.blobl'), 'root = this\n');
		fs.writeFileSync(at('compose.yaml'), 'services:\n  app:\n    image: x\n');
		fs.writeFileSync(at('README.md'), '# x\n');
		fs.writeFileSync(path.join(dir, '.hidden', 'p.yaml'), pipeline);
		fs.writeFileSync(at('Upper.YAML'), pipeline);
		fs.writeFileSync(at('MAP.BLOBL'), 'root = this\n');
		try {
			// The helper: pipelines by content, any .blobl and resources file; not other YAML, a missing file or a dot-folder.
			for (const f of ['orders.yaml', 'other.yml', 'shared.resources.yaml', 'enrich.blobl', 'Upper.YAML', 'MAP.BLOBL']) {
				assert.ok(isExistingPipelineFile(ws, at(f), undefined), f);
			}
			for (const f of [at('compose.yaml'), at('README.md'), at('gone.yaml'), at('gone.blobl'), path.join(dir, '.hidden', 'p.yaml'), dir]) {
				assert.ok(!isExistingPipelineFile(ws, f, undefined), f);
			}
			// A design turn (the user allowed Edit for the session): an Edit of the pipeline still asks with no key.
			const designer = { workspace: ws, skillsDir: skills, skill: 'rpcn-design' };
			for (const f of ['orders.yaml', 'other.yml', 'shared.resources.yaml', 'enrich.blobl']) {
				for (const tool of ['Edit', 'Write', 'MultiEdit']) {
					assert.deepStrictEqual(decide(tool, { file_path: at(f), old_string: 'a', new_string: 'b', content: 'x' }, designer), { kind: 'ask', sessionKey: null }, `${tool} ${f}`);
					assert.deepStrictEqual(canUseToolDecision(tool, { file_path: at(f), old_string: 'a', new_string: 'b', content: 'x' }, designer), { kind: 'ask', sessionKey: null }, `canUseTool ${tool} ${f}`);
				}
			}
			// Other files keep the rememberable key: other YAML, a Markdown file, a new pipeline-named file.
			for (const f of ['compose.yaml', 'README.md', 'new.yaml', 'new.blobl']) {
				assert.deepStrictEqual(decide('Edit', { file_path: at(f), old_string: 'a', new_string: 'b' }, designer), { kind: 'ask', sessionKey: 'Edit' }, f);
			}
			// rpcn-author on its own pipeline, outside change mode: no key; describe on another pipeline: no key.
			assert.deepStrictEqual(decide('Edit', { file_path: at('orders.yaml'), old_string: 'a', new_string: 'b' }, { ...designer, skill: 'rpcn-author', pipeline: 'orders' }), { kind: 'ask', sessionKey: null });
			assert.deepStrictEqual(decide('Write', { file_path: at('other.yml'), content: 'x' }, { ...designer, mode: 'describe' as const, pipelineFile: at('orders.yaml') }), { kind: 'ask', sessionKey: null });
			// Change mode: another pipeline's Edit has no key either; a non-pipeline file keeps today's rule.
			const changer = { ...designer, skill: 'rpcn-author', mode: 'change' as const, pipeline: 'orders', pipelineFile: at('orders.yaml') };
			assert.deepStrictEqual(decide('Edit', { file_path: at('other.yml'), old_string: 'stdin', new_string: 'x' }, changer), { kind: 'ask', sessionKey: null });
			assert.deepStrictEqual(decide('Write', { file_path: at('fresh.md'), content: 'x' }, changer), { kind: 'ask', sessionKey: 'Write' });
		} finally {
			fs.rmSync(dir, { recursive: true, force: true });
		}
	});

	test('bug 74: Explain\'s shell refusal says the command did not run and names the tools that list and read files', () => {
		assert.ok(EXPLAIN_NO_SHELL_TEXT.startsWith('Not run:'), EXPLAIN_NO_SHELL_TEXT);
		assert.ok(/nothing is running/.test(EXPLAIN_NO_SHELL_TEXT), EXPLAIN_NO_SHELL_TEXT);
		// Review: a refused rpcn_check.py run gets the same text, so it says the run is not the allowed call.
		assert.ok(EXPLAIN_NO_SHELL_TEXT.includes('never its run or source'), EXPLAIN_NO_SHELL_TEXT);
		for (const tool of ['Read', 'Glob', 'Grep', 'rpcn tools', 'rpcn_check.py']) {
			assert.ok(EXPLAIN_NO_SHELL_TEXT.includes(tool), tool);
		}
		// The rule itself is unchanged: a shell command is denied with it, the skills' rpcn_check call still runs.
		const explainer = { workspace: ws, skillsDir: skills, mode: 'explain' as const };
		assert.deepStrictEqual(decide('Bash', { command: 'ls -la' }, explainer), { kind: 'deny', message: EXPLAIN_NO_SHELL_TEXT });
		assert.strictEqual(decide('Bash', { command: `uv run ${script} lint ${path.join(ws, 'orders.yaml')}` }, explainer).kind, 'allow');
	});
});
