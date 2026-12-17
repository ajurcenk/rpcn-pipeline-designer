import * as assert from 'assert';
import * as path from 'path';
import { displayPath, isNoConversation, resultEventOf, retryOf, stepResult, StreamMapper } from '../../../adapters/assistant/events';
import { questionsOf } from '../../../adapters/assistant/host';

// Story 8.1 (AD-26): the SDK's stream as the port's events (story 8.12: steps, their ends and the reply), the result or error, and
// `AskUserQuestion`'s input as question data.
suite('assistant event mapping (story 8.1)', () => {
	const ws = path.resolve('/w/project');
	const skills = path.resolve('/ext/assets/rpcn-skills');
	const ctx = { workspace: ws, skillsDir: skills };
	const assistant = (...content: unknown[]) => ({ type: 'assistant', parent_tool_use_id: null, message: { content } });

	let n = 0;
	const use = (name: string, input: unknown) => ({ type: 'tool_use', id: `toolu_${++n}`, name, input });
	const result = (id: string, content: unknown, isError = false) => ({ type: 'user', parent_tool_use_id: null, message: { content: [{ type: 'tool_result', tool_use_id: id, content, is_error: isError }] } });
	const labels = (events: unknown[]) => events.map((e) => (e as { label?: string }).label);

	test('story 8.12: each top-level tool call is a step with its label; each text block a reply, in full', () => {
		const mapper = new StreamMapper(ctx);
		const events = mapper.map(assistant(
			{ type: 'text', text: '\n  I will design it.\nMore detail.' },
			use('Skill', { skill: 'rpcn-skills:rpcn-design' }),
			use('Bash', { command: `uv run ${skills}/skills/rpcn-design/scripts/rpcn_check.py fields inputs redpanda` }),
			use('Bash', { command: 'ls -la' }),
			use('Read', { file_path: path.join(skills, 'skills', 'rpcn-design', 'references', 'questions.md') }),
			use('Write', { file_path: path.join(ws, 'orders.design.md') }),
			use('AskUserQuestion', { questions: [{}, {}] }),
			use('NotebookEdit', { notebook_path: path.join(ws, 'n.ipynb') }),
			use('TodoWrite', {}),
		));
		assert.deepStrictEqual(events[0], { type: 'reply', text: '\n  I will design it.\nMore detail.' });
		assert.ok(events.slice(1).every((e) => e.type === 'step'));
		// Manual check 2: a shell command is the step's detail, not its label (an rpcn_check call has none).
		assert.deepStrictEqual(events.slice(1).map((e) => (e as { detail?: string }).detail), [undefined, undefined, 'ls -la', undefined, undefined, undefined, undefined, undefined]);
		assert.deepStrictEqual(labels(events.slice(1)), [
			'Running the rpcn-design skill',
			'Checking with rpcn_check fields',
			'Ran a shell command',
			'Reading a skill reference',
			'Writing orders.design.md',
			'Asking 2 questions',
			'Writing n.ipynb',
			'Using TodoWrite',
		]);
	});

	test('manual check (8.3): a 500-character multi-line command: the detail one line, clipped; fullDetail all of it, new lines kept', () => {
		const command = `python3 -I -c "\nimport json\nwith open('${ws}/${'a'.repeat(450)}.json') as f:\n    print(json.load(f))\n"`;
		assert.ok(command.length > 500);
		const [step] = new StreamMapper(ctx).map(assistant(use('Bash', { command }))) as { detail?: string; fullDetail?: string }[];
		assert.strictEqual(step.fullDetail, command);
		assert.ok(step.detail && step.detail.length === 200 && step.detail.endsWith('…') && !step.detail.includes('\n'), step.detail);
		const [short] = new StreamMapper(ctx).map(assistant(use('Bash', { command: 'ls -la' }))) as { detail?: string; fullDetail?: string }[];
		assert.deepStrictEqual([short.detail, short.fullDetail], ['ls -la', undefined]);
	});

	test('story 8.12: a tool_result ends its step (by tool_use_id): ok with the summary, failed with the error\'s first line', () => {
		const mapper = new StreamMapper(ctx);
		const [read] = mapper.map(assistant(use('Read', { file_path: path.join(ws, 'a.yaml') }))) as { id: string }[];
		const [bash] = mapper.map(assistant(use('Bash', { command: 'ls' }))) as { id: string }[];
		assert.deepStrictEqual(mapper.map(result(read.id, [{ type: 'text', text: '1\tinput:\n2\t  x: 1\n' }])), [{ type: 'stepDone', id: read.id, ok: true, result: '2 lines' }]);
		assert.deepStrictEqual(mapper.map(result(bash.id, '<tool_use_error>The user denied this.\nmore</tool_use_error>', true)),
			[{ type: 'stepDone', id: bash.id, ok: false, result: 'The user denied this.' }]);
		assert.deepStrictEqual(mapper.map(result(bash.id, 'again')), [], 'only once');
		assert.deepStrictEqual(mapper.map(result('toolu_unknown', 'x')), [], 'no step, no end');
	});

	test('manual check 1: reads and searches inside the skills copy share one label; the workspace\'s keep their paths', () => {
		const mapper = new StreamMapper(ctx);
		const events = mapper.map(assistant(
			use('Read', { file_path: path.join(skills, 'skills', 'rpcn-design', 'references', 'a.md') }),
			use('Glob', { pattern: `${skills}/skills/**/*.md` }),
			use('Grep', { path: path.join(skills, 'skills'), pattern: 'x' }),
			use('Read', { file_path: path.join(ws, 'a.yaml') }),
			use('Glob', { pattern: '**/*.yaml' }),
		));
		assert.deepStrictEqual(labels(events), ['Reading a skill reference', 'Reading a skill reference', 'Reading a skill reference', 'Reading a.yaml', 'Searching the workspace']);
	});

	test('story 6: a Read\'s step carries its file (absolute, from the tool input, not the label); other tools none', () => {
		const mapper = new StreamMapper(ctx);
		const events = mapper.map(assistant(
			use('Read', { file_path: 'notes/x.design.md' }),
			use('Read', { file_path: path.join(ws, '..', 'elsewhere', 'x.design.md') }),
			use('Write', { file_path: path.join(ws, 'y.design.md') }),
		)) as { readPath?: string }[];
		assert.deepStrictEqual(events.map((e) => e.readPath), [path.join(ws, 'notes', 'x.design.md'), path.resolve(ws, '..', 'elsewhere', 'x.design.md'), undefined]);
	});

	test('story 8.12: short results: at most 60 characters; no summariser: empty', () => {
		assert.strictEqual(stepResult('Bash', {}, 'lots of output', true), '');
		assert.strictEqual(stepResult('Bash', {}, `Error: ${'x'.repeat(100)}`, false).length, 60);
		assert.strictEqual(stepResult('Glob', {}, 'No files found', true), '0 files');
		assert.strictEqual(stepResult('Glob', {}, 'a.yaml\nb.yaml', true), '2 files');
	});

	test('story 8.4: an rpcn tool reads as the shell form ("Checking with rpcn_check <subcommand>"), its result from the envelope, failed or not', () => {
		const mapper = new StreamMapper(ctx);
		const lint = use('mcp__rpcn__rpcn_lint', { files: ['a.yaml'] });
		const hash = use('mcp__rpcn__rpcn_hash', { check: 'x.design.md' });
		const other = use('mcp__rpcn__other', {});
		assert.deepStrictEqual(labels(mapper.map(assistant(lint, hash, other))), ['Checking with rpcn_check lint', 'Checking with rpcn_check hash', 'Using mcp__rpcn__other']);
		const envelope = (command: string, ok: boolean, data: Record<string, unknown>, errors: unknown[] = []) => JSON.stringify({ schema: 1, ok, command, binary: null, errors, data }, null, 2);
		assert.deepStrictEqual(mapper.map(result(lint.id, [{ type: 'text', text: envelope('lint', false, { files: ['a.yaml'], error_count: 3 }, [{}, {}, {}]) }], true)),
			[{ type: 'stepDone', id: lint.id, ok: false, result: '3 errors', lint: { errors: 3, first: null } }]);
		assert.deepStrictEqual(mapper.map(result(hash.id, [{ type: 'text', text: envelope('hash', true, { ready: true }) }])), [{ type: 'stepDone', id: hash.id, ok: true, result: 'ready' }]);
		assert.strictEqual(stepResult('mcp__rpcn__rpcn_lint', {}, envelope('lint', true, { files: ['a.yaml'], error_count: 0 }), true), '0 errors');
		assert.strictEqual(stepResult('mcp__rpcn__rpcn_fields', {}, envelope('fields', true, { fields: [{}, {}] }), true), '2 fields');
		// The SDK refused the input before the tool ran (no envelope): the default failed-step text, tag stripped.
		const refusal = '<tool_use_error>MCP error -32602: Input validation error: Invalid arguments for tool rpcn_run: [\n  {\n    "code": "invalid_type"</tool_use_error>';
		const refused = stepResult('mcp__rpcn__rpcn_run', {}, refusal, false);
		assert.strictEqual(refused, stepResult('Bash', {}, refusal, false));
		assert.ok(refused.startsWith('MCP error -32602: Input validation error') && !refused.includes('<tool_use_error>'), refused);
		assert.strictEqual(stepResult('Write', {}, '<tool_use_error>File has not been read yet.</tool_use_error>', false), 'File has not been read yet.');
	});

	test('story 8.8: the feature tools\' step rows: their labels, and short results from their envelopes', () => {
		const mapper = new StreamMapper(ctx);
		const model = use('mcp__rpcn__pipeline_model', { file: 'a.yaml' });
		const problems = use('mcp__rpcn__problems', { file: 'a.yaml' });
		const env = use('mcp__rpcn__env_names', { file: 'a.yaml' });
		const cloud = use('mcp__rpcn__cloud_pipelines', {});
		assert.deepStrictEqual(labels(mapper.map(assistant(model, problems, env, cloud))),
			['Reading the pipeline model', 'Reading problems', 'Reading environment variable names', 'Reading Cloud pipelines']);
		const envelope = (tool: string, data: Record<string, unknown>) => JSON.stringify({ schema: 1, ok: true, tool, data, errors: [] }, null, 2);
		assert.deepStrictEqual(mapper.map(result(model.id, [{ type: 'text', text: envelope('pipeline_model', { nodes: [{}], edges: [], components: 12 }) }])),
			[{ type: 'stepDone', id: model.id, ok: true, result: '12 components' }]);
		assert.strictEqual(stepResult('mcp__rpcn__problems', {}, envelope('problems', { problems: [{}, {}, {}], errors: 2, warnings: 1 }), true), '2 errors, 1 warning');
		assert.strictEqual(stepResult('mcp__rpcn__problems', {}, envelope('problems', { problems: [], errors: 0, warnings: 0 }), true), 'no problems');
		assert.strictEqual(stepResult('mcp__rpcn__env_names', {}, envelope('env_names', { names: [{}, {}], missing: ['B'] }), true), '1 missing');
		assert.strictEqual(stepResult('mcp__rpcn__env_names', {}, envelope('env_names', { names: [{}, {}], missing: [] }), true), '2 names');
		assert.strictEqual(stepResult('mcp__rpcn__cloud_pipelines', {}, envelope('cloud_pipelines', { clusters: [{}], pipelines: 3 }), true), '3 pipelines');
		assert.strictEqual(stepResult('mcp__rpcn__cloud_pipelines', {}, envelope('cloud_pipelines', { note: 'Not connected: run it', clusters: [] }), true), 'Not connected');
		assert.strictEqual(stepResult('mcp__rpcn__pipeline_model', {}, envelope('pipeline_model', { note: 'not a Redpanda Connect pipeline', nodes: [], edges: [] }), true), 'not a Redpanda Connect pipeline');
		// Story 8.17: metrics: "slowest: <name>", or the note's first clause.
		assert.deepStrictEqual(labels(mapper.map(assistant(use('mcp__rpcn__metrics', { file: 'a.yaml' })))), ['Reading metrics']);
		assert.strictEqual(stepResult('mcp__rpcn__metrics', {}, envelope('metrics', { rows: [{}], summary: { slowest: { name: 'sleep' } } }), true), 'slowest: sleep');
		assert.strictEqual(stepResult('mcp__rpcn__metrics', {}, envelope('metrics', { note: 'Not running: run a.yaml, then ask again', rows: [] }), true), 'Not running');
		// One reading: rows, no summary: the note's first clause.
		assert.strictEqual(stepResult('mcp__rpcn__metrics', {}, envelope('metrics', { rows: [{}, {}], summary: null, note: 'One reading only: the rates need two; ask again in a few seconds' }), true), 'One reading only');
		// Story 8.18: log_errors: "N errors", or the note's first clause.
		assert.deepStrictEqual(labels(mapper.map(assistant(use('mcp__rpcn__log_errors', { pipeline: 'p1' })))), ['Reading recent log errors']);
		assert.strictEqual(stepResult('mcp__rpcn__log_errors', {}, envelope('log_errors', { errors: 3, untrusted: { note: 'n', items: [{}, {}, {}] } }), true), '3 errors');
		assert.strictEqual(stepResult('mcp__rpcn__log_errors', {}, envelope('log_errors', { note: 'No log access: run Set up log access… on c in the Cloud view, then ask again', untrusted: { note: 'n', items: [] } }), true), 'No log access');
		// The usage envelope (a path outside): its message.
		const usage = JSON.stringify({ schema: 1, ok: false, command: 'problems', binary: null, errors: [{ file: '/etc/hosts', line: 0, column: 0, message: '/etc/hosts is outside the workspace' }], data: {} });
		assert.strictEqual(stepResult('mcp__rpcn__problems', {}, usage, false), '/etc/hosts is outside the workspace');
	});

	test('story 8.7: a lint call (the shell form or the tool) names its file and ends with its outcome; the shell form reads "N errors"', () => {
		const mapper = new StreamMapper(ctx);
		const envelope = (ok: boolean, count: number, errors: unknown[] = []) => JSON.stringify({ schema: 1, ok, command: 'lint', binary: null, errors, data: { files: ['x.yaml'], error_count: count } });
		const shell = use('Bash', { command: `uv run ${skills}/skills/rpcn-author/scripts/rpcn_check.py lint --resources x.resources.yaml x.yaml` });
		const tool = use('mcp__rpcn__rpcn_lint', { files: ['sub/x.yaml'], resources: ['x.resources.yaml'] });
		const other = use('Bash', { command: `uv run ${skills}/skills/rpcn-author/scripts/rpcn_check.py binary` });
		const steps = mapper.map(assistant(shell, tool, other)) as { lint?: string }[];
		assert.deepStrictEqual(steps.map((e) => e.lint), [path.join(ws, 'x.yaml'), path.join(ws, 'sub', 'x.yaml'), undefined]);
		const failed = mapper.map(result(shell.id, `Exit code 1\n${envelope(false, 2, [{ message: 'x.yaml(3,1) field foo not recognised\nmore' }, { message: 'b' }])}`, true));
		assert.deepStrictEqual(failed, [{ type: 'stepDone', id: shell.id, ok: false, result: '2 errors', lint: { errors: 2, first: 'x.yaml(3,1) field foo not recognised' } }]);
		assert.deepStrictEqual(mapper.map(result(tool.id, [{ type: 'text', text: envelope(true, 0) }])), [{ type: 'stepDone', id: tool.id, ok: true, result: '0 errors', lint: { errors: 0, first: null } }]);
		assert.deepStrictEqual(mapper.map(result(other.id, 'whatever')), [{ type: 'stepDone', id: other.id, ok: true, result: '' }]);
		// Not ok with a count of 0 (the check could not run): still a failed round.
		const zero = use('mcp__rpcn__rpcn_lint', { files: ['x.yaml'] });
		mapper.map(assistant(zero));
		assert.deepStrictEqual((mapper.map(result(zero.id, envelope(false, 0, [{ message: 'file not found: x.yaml' }]), true))[0] as { lint?: unknown }).lint, { errors: 1, first: 'file not found: x.yaml' });
		// No envelope (the check never ran): a failed round with the output's text.
		const broken = use('mcp__rpcn__rpcn_lint', { files: ['x.yaml'] });
		mapper.map(assistant(broken));
		assert.deepStrictEqual((mapper.map(result(broken.id, '<tool_use_error>bad input</tool_use_error>', true))[0] as { lint?: unknown }).lint, { errors: 1, first: 'bad input' });
	});

	test('init names the model; subagent turns (SUBAGENT) and other messages give none', () => {
		const mapper = new StreamMapper(ctx);
		assert.deepStrictEqual(mapper.map({ type: 'system', subtype: 'init', model: 'claude-opus-5-5' }), [{ type: 'progress', text: 'Started (claude-opus-5-5)' }]);
		// Story 6: the session id first, for the conversation's next request.
		assert.deepStrictEqual(mapper.map({ type: 'system', subtype: 'init', model: 'm', session_id: 'abc-123' }), [{ type: 'session', id: 'abc-123' }, { type: 'progress', text: 'Started (m)' }]);
		assert.deepStrictEqual(mapper.map({ ...assistant({ type: 'text', text: 'x' }, use('Read', {})), parent_tool_use_id: 'toolu_1' }), []);
		assert.deepStrictEqual(mapper.map({ type: 'user', message: { content: [{ type: 'tool_result' }] } }), []);
		assert.deepStrictEqual(mapper.map(assistant({ type: 'text', text: '   ' })), [], 'blank text');
		assert.deepStrictEqual(mapper.map({ type: 'stream_event' }), []);
		assert.deepStrictEqual(mapper.map(null), []);
	});

	test('a path outside the workspace and the skills shows only its name', () => {
		assert.strictEqual(displayPath('/home/someone/secret/notes.txt', ctx), 'notes.txt');
		assert.strictEqual(displayPath('sub/a.yaml', ctx), 'sub/a.yaml');
	});

	test('the result message: success is a result, an error result an error with its text', () => {
		assert.deepStrictEqual(resultEventOf({ type: 'result', subtype: 'success', is_error: false, result: 'Done.' }), { type: 'result', stopped: false, text: 'Done.' });
		assert.deepStrictEqual(resultEventOf({ type: 'result', subtype: 'success', is_error: true, result: 'API Error: 401 invalid api key' }),
			{ type: 'error', message: 'API Error: 401 invalid api key' });
		assert.deepStrictEqual(resultEventOf({ type: 'result', subtype: 'error_max_turns', is_error: true, errors: ['too many turns'] }), { type: 'error', message: 'too many turns' });
		assert.deepStrictEqual(resultEventOf({ type: 'result', subtype: 'error_during_execution', is_error: true }), { type: 'error', message: 'The assistant stopped (error_during_execution).' });
		assert.strictEqual(resultEventOf({ type: 'assistant' }), undefined);
	});

	test('api_retry: a 401 or 403 is a refusal that ends the run; another failure a progress line', () => {
		assert.deepStrictEqual(retryOf({ type: 'system', subtype: 'api_retry', attempt: 1, max_retries: 10, error_status: 401, error: 'authentication_failed' }),
			{ refused: true, text: 'The endpoint refused the request (HTTP 401, authentication_failed).' });
		assert.strictEqual(retryOf({ type: 'system', subtype: 'api_retry', attempt: 1, max_retries: 10, error_status: 403, error: 'unknown' })?.refused, true);
		assert.deepStrictEqual(retryOf({ type: 'system', subtype: 'api_retry', attempt: 2, max_retries: 10, error_status: 529, error: 'server_error' }),
			{ refused: false, text: 'The endpoint answered HTTP 529; retrying (attempt 2 of 10)' });
		assert.deepStrictEqual(retryOf({ type: 'system', subtype: 'api_retry', error_status: null }), { refused: false, text: 'The endpoint did not answer; retrying' });
		assert.strictEqual(retryOf({ type: 'system', subtype: 'init' }), undefined);
		// Story 6: a resume whose session is gone.
		assert.ok(isNoConversation('No conversation found with session ID: 0b6c2a4e'));
		assert.ok(!isNoConversation('API Error: 401'));
	});

	test('AskUserQuestion input becomes question data; a malformed one none', () => {
		assert.deepStrictEqual(questionsOf({
			questions: [{ question: 'Ordering?', header: 'Ordering', multiSelect: false, options: [{ label: 'No ordering (My pick)', description: 'Fastest' }, { label: 'Overall' }, { bad: 1 }] }],
		}), [{ question: 'Ordering?', header: 'Ordering', multiSelect: false, options: [{ label: 'No ordering (My pick)', description: 'Fastest' }, { label: 'Overall', description: '' }] }]);
		assert.strictEqual(questionsOf({ questions: [] }), undefined);
		assert.strictEqual(questionsOf({ questions: [{ question: 1, options: [] }] }), undefined);
		assert.strictEqual(questionsOf(undefined), undefined);
	});
});
