// The RPCN AI Assistant's integration tests (story 8.1), the Design and Author stages: split out of 99c-assistant.ts
// (story 82). The shared helpers, recorders and hooks are `useAssistantSuite()` (../assistantHarness.ts),
// registered in this file's own top-level suite, with recorders of its own.
import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as vscode from 'vscode';
import { type AssistantRunOutcome } from '../../../adapters/vscode/assistantView';
import { CREDENTIAL_MASK } from '../../../adapters/cloud/errors';
import {
	PIPELINE_EXISTS_BUILD_HINT, answerText, BUILD_BLOCKED_HINT, existingNoteChoice, lintStillFailsText, NO_NOTE_BUILD_HINT, NOTE_OUTSIDE_HINT,
} from '../../../shared/assistantProtocol';
import {
	authorScript, DRAFT_DECISIONS, EXISTING_NOTE_QUESTION, FakeAssistantHosts, happyScript, lintRound, readyNote, reply, RUN_2_QUESTIONS, step, stepDone, testReport, type FakeAssistantStep,
} from '../../helpers/fakeAssistantHost';
import { waitFor } from '../helpers';
import { useAssistantSuite, KEY, STORAGE_DIR, REQUEST } from '../assistantHarness';

suite('RPCN AI assistant (integration, story 8.1) · the Design and Author stages', function () {
	this.timeout(120_000);
	const h = useAssistantSuite();
	const {
		api, assistant, view, state, turn, assertBeside, cards, startRun, assertNoLeak, resetWorkspace,
	} = h;

	// Story 6 (the Design stage, complete), with the scripted host: follow-ups resume the conversation's
	// session, New conversation and a window start delete it, the note's preview card, Build's hint, the
	// existing-note question, and the stage from the files.
	suite('the Design stage (story 6)', () => {
		const STORAGE = STORAGE_DIR;
		const CONFIG = path.join(STORAGE, 'assistant', 'claude-config');
		/** A session's files as Claude Code writes them (a transcript and its folder), for the deletion checks. */
		const writeSessionFiles = (id: string): string[] => {
			const files = [path.join(CONFIG, 'projects', '-rpcn-story-6', `${id}.jsonl`), path.join(CONFIG, 'projects', '-rpcn-story-6', id, 'tool-results', 'a.txt')];
			for (const f of files) {
				fs.mkdirSync(path.dirname(f), { recursive: true });
				fs.writeFileSync(f, '{}\n');
			}
			return files;
		};
		const noteScript = (pipeline: string, status: string, decisions: readonly string[] | undefined): FakeAssistantStep[] => [
			step('s1', `Writing ${pipeline}.design.md`),
			{ write: { file: `${pipeline}.design.md`, content: readyNote(pipeline, status, decisions) } },
			stepDone('s1', true, 'written'),
			reply(`The design note is \`${status}\`.`),
		];
		const send = async (hosts: FakeAssistantHosts, script: FakeAssistantStep[], request: string): Promise<AssistantRunOutcome> => {
			hosts.script = script;
			return view().run(request);
		};

		teardown(async () => {
			await vscode.commands.executeCommand('workbench.action.closeAllEditors');
			fs.rmSync(path.join(CONFIG, 'projects', '-rpcn-story-6'), { recursive: true, force: true });
		});

		test('FOLLOW_UP: the first Send starts a session; the follow-up resumes it, with the same skill', async () => {
			const hosts = new FakeAssistantHosts([]);
			assistant().setHostFactory(hosts.factory);
			await assistant().setAccessForTest({ key: KEY });
			assert.strictEqual(await send(hosts, noteScript('orders_to_api', 'ready', []), REQUEST), 'done');
			const first = view().conversationSession;
			assert.ok(first, 'the session the host reported');
			assert.strictEqual(hosts.made[0].requests[0].sessionId, undefined, 'the first Send: a new session');
			assert.strictEqual(await send(hosts, [reply('The window is 1 hour now.')], 'make the window 1 hour'), 'done');
			assert.strictEqual(hosts.made[1].requests[0].sessionId, first, 'the follow-up resumes it');
			assert.strictEqual(hosts.made[1].requests[0].skill, 'rpcn-design');
			assert.strictEqual(await send(hosts, [reply('Again.')], '/design and the DLQ too'), 'done');
			assert.strictEqual(hosts.made[2].requests[0].sessionId, first);
			assert.strictEqual(hosts.made[2].requests[0].prompt, 'and the DLQ too');
			assert.strictEqual(state().turns.length, 3);
		});

		test('FOLLOW_STOP: Stop during Send 2 cancels that Send only; Send 3 resumes the same session', async () => {
			const hosts = new FakeAssistantHosts([]);
			assistant().setHostFactory(hosts.factory);
			assert.strictEqual(await send(hosts, [reply('One.')], REQUEST), 'done');
			const first = view().conversationSession;
			hosts.script = happyScript();
			const { done } = await startRun('make the window 1 hour');
			assert.ok(await waitFor(() => state().status === 'question', 10_000));
			view().stop();
			assert.strictEqual(await done, 'stopped');
			assert.strictEqual(view().conversationSession, first, 'Stop keeps the session');
			assert.strictEqual(await send(hosts, [reply('Three.')], 'go on'), 'done');
			assert.strictEqual(hosts.made[2].requests[0].sessionId, first);
		});

		test('NEW_CONV: New conversation after 2 turns deletes the session\'s files; the next Send starts a new session', async () => {
			const hosts = new FakeAssistantHosts([]);
			assistant().setHostFactory(hosts.factory);
			assert.strictEqual(await send(hosts, [reply('One.')], REQUEST), 'done');
			assert.strictEqual(await send(hosts, [reply('Two.')], 'make the window 1 hour'), 'done');
			const id = view().conversationSession!;
			const files = writeSessionFiles(id);
			const other = writeSessionFiles('0b6c2a4e-1f3d-4c8a-9e7b-5d2f1a3c4b6e');
			assert.ok(fs.existsSync(path.join(STORAGE, 'assistant', 'sessions', `${id}.pid`)), 'the session is recorded with this window\'s process');
			await view().newConversation();
			assert.ok(files.every((f) => !fs.existsSync(f)), 'its files are gone');
			assert.ok(!fs.existsSync(path.join(CONFIG, 'projects', '-rpcn-story-6', id)));
			assert.ok(!fs.existsSync(path.join(STORAGE, 'assistant', 'sessions', `${id}.pid`)));
			assert.ok(other.every((f) => fs.existsSync(f)), 'another session\'s stay');
			assert.strictEqual(view().conversationSession, undefined);
			assert.strictEqual(await send(hosts, [reply('Fresh.')], REQUEST), 'done');
			assert.strictEqual(hosts.last!.requests[0].sessionId, undefined, 'never resumed across New conversation');
		});

		test('window start: the sessions of a window that has gone are deleted; this window\'s stay', async () => {
			const hosts = new FakeAssistantHosts([reply('One.')]);
			assistant().setHostFactory(hosts.factory);
			assert.strictEqual(await view().run(REQUEST), 'done');
			const mine = view().conversationSession!;
			const gone = '7c1d2e3f-4a5b-4c6d-8e9f-0a1b2c3d4e5f';
			const goneFiles = writeSessionFiles(gone);
			const mineFiles = writeSessionFiles(mine);
			// A process id no process has (above the kernel's limit).
			fs.writeFileSync(path.join(STORAGE, 'assistant', 'sessions', `${gone}.pid`), '4194399');
			const logged = api().outputLines().length;
			assert.strictEqual(view().deleteStaleSessions(), 1);
			assert.ok(goneFiles.every((f) => !fs.existsSync(f)), 'the gone window\'s session is deleted');
			assert.ok(mineFiles.every((f) => fs.existsSync(f)), 'this window\'s is kept');
			assert.deepStrictEqual(api().outputLines().slice(logged), [], 'a start that deletes stale sessions writes nothing to the log');
		});

		test('PREVIEW_READY: a ready note with no open decisions: the card has the ready badge and none; story 8.7: /build is on', async () => {
			const hosts = new FakeAssistantHosts([]);
			assistant().setHostFactory(hosts.factory);
			assert.strictEqual(await send(hosts, noteScript('orders_to_api', 'ready', []), REQUEST), 'done');
			assert.deepStrictEqual(turn().notePreview, { file: 'orders_to_api.design.md', status: 'ready', decisions: [], canComparePrevious: true, deviations: null });
			assert.strictEqual(state().buildHint, null);
			assert.deepStrictEqual(turn().chips.find((c) => c.command === 'build'), { label: '/build', command: 'build', enabled: true, hint: null });
			// No section at all: no decisions either.
			assert.strictEqual(await send(hosts, noteScript('clicks', 'ready', undefined), 'another'), 'done');
			assert.deepStrictEqual(turn().notePreview?.decisions, []);
		});

		test('PREVIEW_BLOCK, ANSWER, RERUN_CLEARS: a draft with 1 blocking and 2 non-blocking: blocking first; Build off with the blocking hint; a follow-up\'s ready note clears it, in the same conversation', async () => {
			const hosts = new FakeAssistantHosts([]);
			assistant().setHostFactory(hosts.factory);
			assert.strictEqual(await send(hosts, noteScript('orders_to_api', 'draft', DRAFT_DECISIONS), REQUEST), 'done');
			const card = turn().notePreview!;
			assert.strictEqual(card.status, 'draft');
			assert.deepStrictEqual(card.decisions, [
				{ blocking: true, text: 'Where should orders the API refuses go', pick: null },
				{ blocking: false, text: 'Should the DLQ keep the HTTP error?', pick: 'yes, as metadata' },
				{ blocking: false, text: 'Batch the posts?', pick: 'no batching' },
			]);
			assert.strictEqual(state().buildHint, BUILD_BLOCKED_HINT);
			assert.deepStrictEqual(turn().chips.find((c) => c.command === 'build'), { label: '/build', command: 'build', enabled: false, hint: BUILD_BLOCKED_HINT });
			assert.strictEqual(await view().run('/build'), 'disabled', 'story 8.7: BUILD_OFF, a draft note');
			assert.strictEqual(await view().run('/build now'), 'disabled', 'Build stays off');
			assert.strictEqual(hosts.made.length, 1, 'no build ran');
			assert.strictEqual(state().stage.design, false);
			// ANSWER: what Answer… puts in the composer (the webview fills it from the card).
			const answer = answerText(card.decisions[0].text);
			assert.strictEqual(answer, '/design Where should orders the API refuses go — ');
			const first = view().conversationSession;
			assert.strictEqual(await send(hosts, noteScript('orders_to_api', 'ready', ['[non-blocking] Batch the posts? Picked: no batching.']), `${answer}to orders.dlq`), 'done');
			assert.strictEqual(hosts.last!.requests[0].sessionId, first, 'the answer resumes the session');
			assert.strictEqual(hosts.last!.requests[0].prompt, 'Where should orders the API refuses go — to orders.dlq');
			assert.strictEqual(turn().notePreview?.status, 'ready');
			assert.deepStrictEqual(turn().notePreview?.decisions, [{ blocking: false, text: 'Batch the posts?', pick: 'no batching' }]);
			assert.strictEqual(state().buildHint, null, 'story 8.7: Build is on');
			assert.ok(state().stage.design, 'Design ✓');
			assert.strictEqual(state().turns.length, 2, 'the same conversation');
			assert.deepStrictEqual(turn().chips.find((c) => c.command === 'build'), { label: '/build', command: 'build', enabled: true, hint: null }, 'story 8.7: the chip is on');
		});

		test('PREVIEW: a note the turn only read (an existing one) is its card too', async () => {
			fs.writeFileSync(path.join(h.ws, 'orders_to_api.design.md'), readyNote('orders_to_api', 'draft', DRAFT_DECISIONS));
			const read = (file: string): FakeAssistantStep => ({ emit: { type: 'step', id: 's1', label: 'Reading orders_to_api.design.md', readPath: file } });
			const hosts = new FakeAssistantHosts([read(path.join(h.ws, 'orders_to_api.design.md')), stepDone('s1', true, '20 lines'), reply('It has one blocking decision.')]);
			assistant().setHostFactory(hosts.factory);
			assert.strictEqual(await view().run('what is open in my design?'), 'done');
			assert.strictEqual(turn().notePreview?.file, 'orders_to_api.design.md');
			assert.strictEqual(turn().notePreview?.decisions[0].blocking, true);
			assert.deepStrictEqual(turn().files, [], 'nothing written');
			assert.ok(!JSON.stringify(view().posted).includes('readPath'), 'the read\'s path is never posted');
			// A note of the same name outside the workspace (its label only its name) is not the workspace's.
			const outside = path.join(h.root, 'elsewhere', 'orders_to_api.design.md');
			fs.mkdirSync(path.dirname(outside), { recursive: true });
			fs.writeFileSync(outside, readyNote('orders_to_api', 'ready', []));
			hosts.script = [read(outside), stepDone('s1', true, '20 lines'), reply('Read it.')];
			assert.strictEqual(await view().run('and that one?'), 'done');
			assert.strictEqual(turn().notePreview, null, 'a read outside the workspace finds no note');
			// A label naming a note, with no path, finds none either.
			hosts.script = [step('s1', 'Reading orders_to_api.design.md'), stepDone('s1'), reply('x')];
			assert.strictEqual(await view().run('again'), 'done');
			assert.strictEqual(turn().notePreview, null);
		});

		test('EXISTING_NOTE: the skill asks update or leave: recognised as the two-button question; Leave it ends the run with nothing written', async () => {
			const before = readyNote('orders_to_api', 'ready', []);
			fs.writeFileSync(path.join(h.ws, 'orders_to_api.design.md'), before);
			const hosts = new FakeAssistantHosts([
				step('s1', 'Asking 1 question'),
				{ emit: { type: 'question', id: 'q1', questions: EXISTING_NOTE_QUESTION } },
				{ waitAnswer: 'q1' },
				stepDone('s1'),
				reply('Left as it is.'),
			]);
			assistant().setHostFactory(hosts.factory);
			const { done } = await startRun();
			assert.ok(await waitFor(() => state().status === 'question', 10_000));
			const choice = existingNoteChoice(state().questions!);
			assert.deepStrictEqual(choice, { update: 'Update it', leave: 'Leave it (My pick)' });
			await view().receive({ type: 'answered', id: state().questions!.id, answers: [choice!.leave] });
			assert.strictEqual(await done, 'done');
			assert.deepStrictEqual(hosts.last!.answers.get('q1'), { [EXISTING_NOTE_QUESTION[0].question]: 'Leave it (My pick)' });
			assert.strictEqual(fs.readFileSync(path.join(h.ws, 'orders_to_api.design.md'), 'utf8'), before, 'nothing written');
			assert.deepStrictEqual(turn().files, []);
			// Any other question is a normal card.
			assert.strictEqual(existingNoteChoice({ id: 'x', questions: RUN_2_QUESTIONS.map((q) => ({ ...q, options: q.options.map((o) => ({ ...o, pick: false })) })) }), null);
		});

		test('RELOAD: a ready note and its .yaml on disk, then the view reopens: Design ✓ and Author ✓ (story 9: Test ✓ with a passing report); the folder the note\'s; an empty transcript', async () => {
			fs.mkdirSync(path.join(h.ws, 'flows'));
			fs.writeFileSync(path.join(h.ws, 'flows', 'orders.design.md'), readyNote('orders', 'ready', []));
			fs.writeFileSync(path.join(h.ws, 'flows', 'orders.yaml'), 'input: {}\n');
			await view().refreshStage();
			assert.deepStrictEqual(state().stage, { design: true, author: true, test: false });
			assert.strictEqual(state().folder, 'flows');
			assert.deepStrictEqual(state().turns, []);
			assert.strictEqual(state().buildHint, PIPELINE_EXISTS_BUILD_HINT, 'story 14 BUILD_EXISTING: a ready note whose pipeline exists: /change, not /build');
			// Story 9: Test ✓ only for a report whose verdict is pass.
			fs.writeFileSync(path.join(h.ws, 'flows', 'orders.test-report.md'), '# report\n');
			await view().refreshStage();
			assert.deepStrictEqual(state().stage, { design: true, author: true, test: false });
			fs.writeFileSync(path.join(h.ws, 'flows', 'orders.test-report.md'), testReport('pass', [], 'ready', 'orders'));
			await view().refreshStage();
			assert.deepStrictEqual(state().stage, { design: true, author: true, test: true });
			// node_modules and dot-folders are not looked in.
			resetWorkspace();
			for (const dir of ['node_modules/x', '.git', '.hidden']) {
				fs.mkdirSync(path.join(h.ws, dir), { recursive: true });
				fs.writeFileSync(path.join(h.ws, dir, 'n.design.md'), readyNote('n'));
			}
			await view().refreshStage();
			assert.deepStrictEqual(state().stage, { design: false, author: false, test: false });
		});

		test('RELOAD_ACTIVE: two notes; the active editor is note B\'s pipeline: the strip follows B, not the newer A', async () => {
			fs.mkdirSync(path.join(h.ws, 'a'));
			fs.mkdirSync(path.join(h.ws, 'b'));
			fs.writeFileSync(path.join(h.ws, 'b', 'clicks.design.md'), readyNote('clicks', 'draft', DRAFT_DECISIONS));
			fs.writeFileSync(path.join(h.ws, 'b', 'clicks.yaml'), 'x: 1\n');
			fs.writeFileSync(path.join(h.ws, 'a', 'orders.design.md'), readyNote('orders', 'ready', []));
			const old = new Date(Date.now() - 60_000);
			fs.utimesSync(path.join(h.ws, 'b', 'clicks.design.md'), old, old);
			await view().refreshStage();
			assert.strictEqual(state().folder, 'a', 'the most recently changed note');
			assert.deepStrictEqual(state().stage, { design: true, author: false, test: false });
			await vscode.window.showTextDocument(vscode.Uri.file(path.join(h.ws, 'b', 'clicks.yaml')));
			await view().refreshStage();
			assert.strictEqual(state().folder, 'b', 'the active editor\'s pipeline wins');
			assert.deepStrictEqual(state().stage, { design: false, author: true, test: false });
			assert.strictEqual(state().buildHint, BUILD_BLOCKED_HINT, 'B\'s blocking decision');
		});

		test('NO_NOTE: no *.design.md: nothing ticked; the folder is the workspace folder', async () => {
			fs.writeFileSync(path.join(h.ws, 'orders.yaml'), 'input: {}\n');
			await view().refreshStage();
			assert.deepStrictEqual(state().stage, { design: false, author: false, test: false });
			assert.strictEqual(state().folder, path.basename(h.ws));
			assert.strictEqual(state().buildHint, NO_NOTE_BUILD_HINT, 'story 8.7: no note');
		});

		test('LEAK: the key and the home folder in a note\'s decisions are masked on the card; the session record holds no key', async () => {
			const home = os.homedir();
			const hosts = new FakeAssistantHosts(noteScript('orders_to_api', 'draft', [`[blocking] Should ${home}/secrets hold ${KEY}.`, `[non-blocking] Use Bearer ${KEY}? Picked: ${KEY}.`]));
			assistant().setHostFactory(hosts.factory);
			assert.strictEqual(await view().run(REQUEST), 'done');
			const card = JSON.stringify(turn().notePreview);
			assert.ok(!card.includes(KEY) && card.includes(CREDENTIAL_MASK), card);
			assert.ok(!card.includes(home + path.sep) && card.includes('~/secrets'), card);
			assert.ok(!JSON.stringify(state().buildHint).includes(KEY));
			assertNoLeak();
		});
	});

	suite('the Author stage (story 8.7)', () => {
		const NOTE = 'x.design.md';
		const pipe = () => path.join(h.ws, 'x.yaml');
		const panel = (file: string) => api().graphPanels.panelFor(vscode.Uri.file(file));
		/** A note for `x` on disk, and the stage looked up again (as the view does when it opens). */
		const writeNote = async (status = 'ready', decisions: readonly string[] | undefined = []) => {
			fs.writeFileSync(path.join(h.ws, NOTE), readyNote('x', status, decisions));
			await view().refreshStage();
		};
		const build = async (script: FakeAssistantStep[], request = '/build') => {
			const hosts = new FakeAssistantHosts(script);
			assistant().setHostFactory(hosts.factory);
			await assistant().setAccessForTest({ key: KEY });
			const outcome = await view().run(request);
			return { outcome, hosts };
		};
		const row = (label: string) => turn().steps.find((x) => x.label === label);

		teardown(async () => {
			await assistant().setAccessForTest({ workspace: h.ws });
			await vscode.commands.executeCommand('workbench.action.closeAllEditors');
			await waitFor(() => api().graphPanels.size === 0, 10_000);
		});

		test('BUILD_OFF: no note: "Design a pipeline first (/design)"; a draft, or a ready note with a blocking decision: the blocking hint; nothing runs', async () => {
			const hosts = new FakeAssistantHosts(authorScript({ workspace: h.ws }));
			assistant().setHostFactory(hosts.factory);
			await assistant().setAccessForTest({ key: KEY });
			await view().refreshStage();
			assert.strictEqual(state().buildHint, NO_NOTE_BUILD_HINT);
			assert.strictEqual(NO_NOTE_BUILD_HINT, 'Design a pipeline first (/design)');
			assert.strictEqual(await view().run('/build'), 'disabled');
			await writeNote('draft', DRAFT_DECISIONS);
			assert.strictEqual(state().buildHint, BUILD_BLOCKED_HINT);
			assert.strictEqual(await view().run('/build'), 'disabled');
			await writeNote('ready', ['[blocking] Where should refused orders go.']);
			assert.strictEqual(state().buildHint, BUILD_BLOCKED_HINT);
			await view().receive({ type: 'runRequested', command: 'build', request: '/build' });
			assert.strictEqual(hosts.made.length, 0);
			assert.deepStrictEqual(state().turns, []);
			assert.ok(!fs.existsSync(pipe()));
		});

		test('BUILD_ON, HAPPY_AUTHOR, NO_DEVIATION, STAGE: /build runs rpcn-author with the note; lint round 1 clean; the file rows; the graph opens beside x.yaml; Author ✓', async () => {
			await writeNote();
			assert.strictEqual(state().buildHint, null);
			assert.deepStrictEqual(state().stage, { design: true, author: false, test: false });
			const { outcome, hosts } = await build(authorScript({ workspace: h.ws }));
			assert.strictEqual(outcome, 'done', JSON.stringify(state()));
			const request = hosts.last!.requests[0];
			assert.deepStrictEqual([request.skill, request.note, request.prompt], ['rpcn-author', NOTE, '']);
			const t = turn();
			assert.deepStrictEqual([t.command, t.skill, t.text], ['build', 'rpcn-author', '/build']);
			assert.deepStrictEqual([row('Lint round 1: x.yaml')?.mark, row('Lint round 1: x.yaml')?.result], ['ok', '0 errors'], JSON.stringify(t.steps));
			assert.strictEqual(t.lintRounds, 1);
			assert.strictEqual(t.lintFailing, null);
			assert.deepStrictEqual(t.files.map((f) => [f.path, f.created]), [['x.yaml', true], ['x.shape.blobl', true], ['.env.example', true]]);
			assert.strictEqual(t.review, 'pending');
			assert.deepStrictEqual(cards, [], 'no approval card');
			// NO_DEVIATION: the note card says so; its status stays as it is.
			assert.deepStrictEqual(t.notePreview, { file: NOTE, status: 'ready', decisions: [], canComparePrevious: false, deviations: [] });
			// Story 9: a clean build offers Test the pipeline.
			assert.deepStrictEqual(t.actions.map((a) => [a.id, a.label, a.enabled]), [['openNote', 'Open note', true], ['testPipeline', 'Test the pipeline', true], ['writeUnitTests', 'Write unit tests', true]]);
			assert.deepStrictEqual(t.chips, []);
			// The graph beside the pipeline, the pipeline in the editor.
			assert.ok(await waitFor(() => panel(pipe()) !== undefined, 15_000), 'the graph opened');
			assertBeside(pipe());
			assert.deepStrictEqual(state().stage, { design: true, author: true, test: false }, 'Author ✓');
			assert.ok(api().outputLines().some((l) => l.includes('a build run started (rpcn-author')), 'the log line names the skill');
			// With text after /build: the prompt is that text, the note still named.
			resetWorkspace();
			await view().newConversation();
			await writeNote();
			const second = await build(authorScript({ workspace: h.ws }), '/build  with a DLQ');
			assert.strictEqual(second.outcome, 'done');
			assert.deepStrictEqual([second.hosts.last!.requests[0].prompt, second.hosts.last!.requests[0].note], ['with a DLQ', NOTE]);
		});

		test('BUILD_ON (the chip, two notes): each design turn\'s chip builds its own turn\'s note, not the latest; a chip whose note is no longer ready is off', async () => {
			const hosts = new FakeAssistantHosts([]);
			assistant().setHostFactory(hosts.factory);
			await assistant().setAccessForTest({ key: KEY });
			const design = (name: string): FakeAssistantStep[] => [
				step('s1', `Writing ${name}.design.md`), { write: { file: `${name}.design.md`, content: readyNote(name, 'ready', []) } }, stepDone('s1', true, 'written'),
			];
			hosts.script = design('a');
			assert.strictEqual(await view().run('orders'), 'done');
			const first = turn().id;
			hosts.script = design('b');
			assert.strictEqual(await view().run('clicks'), 'done');
			// The composer's /build: the stage's (latest) note.
			hosts.script = authorScript({ pipeline: 'b', workspace: h.ws });
			assert.strictEqual(await view().run('/build'), 'done');
			assert.strictEqual(hosts.last!.requests[0].note, 'b.design.md', 'the stage note');
			// The first turn's chip: its own note.
			hosts.script = authorScript({ pipeline: 'a', workspace: h.ws });
			await view().receive({ type: 'runRequested', command: 'build', request: '/build', turn: first });
			assert.ok(await waitFor(() => !view().running && state().turns.length === 4, 10_000));
			assert.deepStrictEqual([hosts.last!.requests[0].skill, hosts.last!.requests[0].note], ['rpcn-author', 'a.design.md'], 'the first turn\'s note');
			// No longer ready: the chip is off.
			fs.writeFileSync(path.join(h.ws, 'a.design.md'), readyNote('a', 'draft', DRAFT_DECISIONS));
			const made = hosts.made.length;
			assert.strictEqual(await view().run('/build', 'build', first), 'disabled');
			assert.strictEqual(hosts.made.length, made);
		});

		test('NOTE_OUTSIDE (multi-root): the stage note is outside the folder the assistant works in: /build says so and stays off', async () => {
			await writeNote();
			assert.strictEqual(state().buildHint, null);
			const other = path.join(h.root, 'ws-other');
			fs.mkdirSync(other, { recursive: true });
			const hosts = new FakeAssistantHosts(authorScript({ workspace: other }));
			assistant().setHostFactory(hosts.factory);
			await assistant().setAccessForTest({ key: KEY, workspace: other });
			assert.strictEqual(await view().run('/build'), 'disabled');
			assert.strictEqual(state().buildHint, NOTE_OUTSIDE_HINT);
			assert.strictEqual(NOTE_OUTSIDE_HINT, 'The note is outside the folder the assistant works in.');
			assert.strictEqual(hosts.made.length, 0);
		});

		test('BUILD_ON (the chip): a design turn\'s ready note turns its /build chip on; the chip\'s /build runs rpcn-author in the same conversation', async () => {
			const hosts = new FakeAssistantHosts([
				step('s1', 'Writing x.design.md'), { write: { file: NOTE, content: readyNote('x', 'ready', []) } }, stepDone('s1', true, 'written'), reply('Ready.'),
			]);
			assistant().setHostFactory(hosts.factory);
			await assistant().setAccessForTest({ key: KEY });
			assert.strictEqual(await view().run(REQUEST), 'done');
			assert.deepStrictEqual(turn().chips.find((c) => c.command === 'build'), { label: '/build', command: 'build', enabled: true, hint: null });
			hosts.script = authorScript({ workspace: h.ws });
			await view().receive({ type: 'runRequested', command: 'build', request: '/build', turn: turn().id });
			assert.ok(await waitFor(() => !view().running && state().turns.length === 2, 10_000), JSON.stringify(state().turns.map((x) => x.command)));
			assert.deepStrictEqual([hosts.last!.requests[0].skill, hosts.last!.requests[0].note], ['rpcn-author', NOTE]);
			assert.strictEqual(hosts.last!.requests[0].sessionId, view().conversationSession, 'the build resumes the conversation\'s session');
			assert.strictEqual(turn().outcome, 'done');
		});

		test('LINT_FIX: round 1 fails, round 2 is clean: two rows with their results; no failing state; the graph opens', async () => {
			await writeNote();
			assert.strictEqual((await build(authorScript({ workspace: h.ws, rounds: [2, 0] }))).outcome, 'done');
			assert.deepStrictEqual([row('Lint round 1: x.yaml')?.mark, row('Lint round 1: x.yaml')?.result], ['failed', '2 errors'], JSON.stringify(turn().steps));
			assert.deepStrictEqual([row('Lint round 2: x.yaml')?.mark, row('Lint round 2: x.yaml')?.result], ['ok', '0 errors']);
			assert.strictEqual(turn().lintRounds, 2);
			assert.strictEqual(turn().lintFailing, null);
			assert.ok(await waitFor(() => panel(pipe()) !== undefined, 15_000), 'the graph opened');
		});

		test('LINT_FAILS: 4 rounds, all failing: "Lint still fails after 3 revisions: <err>" (masked), Open pipeline and Show problems; no graph. An earlier failure (2 rounds): only the rows', async () => {
			await writeNote();
			const home = os.homedir();
			const first = `field nope not recognised in ${home}/x with ${KEY}`;
			const script = authorScript({ workspace: h.ws, rounds: [] });
			const rounds = [1, 2, 3, 4].flatMap((n) => lintRound(`l${n}`, pipe(), 1, first));
			assert.strictEqual((await build([...script.slice(0, -2), ...rounds, ...script.slice(-2)])).outcome, 'done');
			const t = turn();
			assert.strictEqual(t.lintRounds, 4);
			assert.deepStrictEqual(t.steps.filter((x) => x.label.startsWith('Lint round')).map((x) => [x.label, x.mark, x.result]),
				[1, 2, 3, 4].map((n) => [`Lint round ${n}: x.yaml`, 'failed', '1 error']));
			assert.ok(t.lintFailing !== null && t.lintFailing.startsWith('field nope not recognised in ~/x with ') && !t.lintFailing.includes(KEY) && t.lintFailing.includes(CREDENTIAL_MASK), String(t.lintFailing));
			assert.strictEqual(lintStillFailsText(t.lintFailing), `Lint still fails after 3 revisions: ${t.lintFailing}`);
			assert.deepStrictEqual(t.actions.map((a) => [a.id, a.label]), [['openNote', 'Open note'], ['openPipeline', 'Open pipeline'], ['showProblems', 'Show problems']]);
			assert.ok(!JSON.stringify(view().posted).includes(KEY), 'masked everywhere');
			await new Promise((r) => setTimeout(r, 500));
			assert.strictEqual(panel(pipe()), undefined, 'the graph is not auto-opened');
			await view().receive({ type: 'turnAction', turn: t.id, action: 'openPipeline' });
			assert.ok(await waitFor(() => vscode.window.activeTextEditor?.document.uri.fsPath === pipe(), 5_000), 'Open pipeline');
			await view().receive({ type: 'turnAction', turn: t.id, action: 'showProblems' });
			// An earlier failure: fewer rounds; only the rows say so.
			await vscode.commands.executeCommand('workbench.action.closeAllEditors');
			assert.ok(await waitFor(() => api().graphPanels.size === 0, 10_000));
			resetWorkspace();
			await view().newConversation();
			await writeNote();
			assert.strictEqual((await build(authorScript({ workspace: h.ws, rounds: [1, 1] }))).outcome, 'done');
			assert.strictEqual(turn().lintFailing, null);
			assert.deepStrictEqual(turn().actions.map((a) => a.id), ['openNote']);
			assert.strictEqual(row('Lint round 2: x.yaml')?.result, '1 error');
			await new Promise((r) => setTimeout(r, 300));
			assert.strictEqual(panel(pipe()), undefined, 'a failing pipeline: no graph');
		});

		test('DEVIATION: the run adds one Deviations row to the note: the card lists it; the note\'s file row has a diff', async () => {
			await writeNote();
			const before = readyNote('x', 'ready', []);
			const deviation = '| Error handling | No DLQ: failed posts are dropped | The request asked for no DLQ | 2026-12-01 | no |';
			assert.strictEqual((await build(authorScript({ workspace: h.ws, note: before, deviation }))).outcome, 'done');
			const t = turn();
			assert.deepStrictEqual(t.notePreview?.deviations, [{ section: 'Error handling', what: 'No DLQ: failed posts are dropped', why: 'The request asked for no DLQ', date: '2026-12-01' }]);
			assert.strictEqual(t.notePreview?.status, 'ready', 'the status stays as it is');
			const noteRow = t.files.find((f) => f.path === NOTE);
			assert.deepStrictEqual([noteRow?.added, noteRow?.removed, noteRow?.created, noteRow?.viewable], [1, 0, false, true]);
			assert.ok(await view().openFileDiff(t.id, NOTE), 'the note\'s diff opens');
		});

		test('HIDDEN_GRAPH: the user hid x.yaml\'s graph: a clean build does not open it; Open graph does', async () => {
			await writeNote();
			const uri = vscode.Uri.file(pipe());
			await vscode.commands.executeCommand('redpandaConnect.hideGraph', uri);
			assert.ok(api().graphPanels.isHidden(uri));
			assert.strictEqual((await build(authorScript({ workspace: h.ws }))).outcome, 'done');
			await new Promise((r) => setTimeout(r, 500));
			assert.strictEqual(panel(pipe()), undefined, 'not opened');
			const t = turn();
			assert.deepStrictEqual(t.actions.map((a) => [a.id, a.label]), [['openNote', 'Open note'], ['openGraph', 'Open graph'], ['testPipeline', 'Test the pipeline'], ['writeUnitTests', 'Write unit tests']]);
			await view().receive({ type: 'turnAction', turn: t.id, action: 'openGraph' });
			assert.ok(await waitFor(() => panel(pipe()) !== undefined, 15_000), 'Open graph opened it');
			assert.ok(!api().graphPanels.isHidden(uri), 'Show graph cleared the Hide');
			assert.deepStrictEqual(turn().actions.map((a) => a.id), ['openNote', 'testPipeline', 'writeUnitTests']);
		});
	});
});
