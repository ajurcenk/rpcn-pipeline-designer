// The RPCN AI Assistant's integration tests (story 8.1), existing pipelines: split out of 99c-assistant.ts
// (story 82). The shared helpers, recorders and hooks are `useAssistantSuite()` (../assistantHarness.ts),
// registered in this file's own top-level suite, with recorders of its own.
import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as vscode from 'vscode';
import { PENDING_SCHEME } from '../../../adapters/vscode/assistantView';
import {
	editHeaderText, hunkNotFoundText, NO_ATTACHMENT_CHANGE_HINT, PIPELINE_EXISTS_BUILD_HINT, skippedEditsText, UPDATE_NOTE_LABEL, updateNoteRequest, ASK_ASSISTANT_COMMAND, ASK_ASSISTANT_LABEL,
	NO_EXPLAIN_SKILL_TEXT, ATTACHMENT_GONE_HINT, ATTACHMENT_OUTSIDE_HINT, notPipelineText, SAVE_FIRST_TEXT, PIPELINE_OUTSIDE_HINT, existingNoteChoice, NO_NOTE_BUILD_HINT,
} from '../../../shared/assistantProtocol';
import { promptFor } from '../../../adapters/assistant/agentSdkHost';
import {
	ASK_OFFLINE_REPLY, ASK_REPLY, askScript, CHANGE_DEVIATION, CHANGE_HUNKS, CHANGE_PIPELINE, changeScript, authorScript, describeScript, explainScript, HAND_WRITTEN_PIPELINE, EXISTING_NOTE_QUESTION, FAIL_CHANGES, FakeAssistantHosts,
	happyScript, lintRound, readyNote, reply, RUN_2_QUESTIONS, step, stepDone, testReport, type FakeAssistantStep,
} from '../../helpers/fakeAssistantHost';
import { EXTENSION_ID, waitFor } from '../helpers';
import { useAssistantSuite, KEY, REQUEST } from '../assistantHarness';

suite('RPCN AI assistant (integration, story 8.1) · existing pipelines', function () {
	this.timeout(120_000);
	const h = useAssistantSuite();
	const {
		api, assistant, view, state, turn, infos, warnings, cards, startRun, answerPicks, setSkillsPath, localSkills,
	} = h;

	// Story 86: `/ask <question>` runs rpcn-explain (the host's `ask` mode) on the question as typed, never on the attachment.
	suite('component questions (story 86)', () => {
		const QUESTION = 'how does the redpanda cache update its topic?';
		const hostsFor = async (script = askScript()) => {
			const hosts = new FakeAssistantHosts(script);
			assistant().setHostFactory(hosts.factory);
			await assistant().setAccessForTest({ key: KEY });
			return hosts;
		};

		test('ASK (fake host): /ask with nothing attached: an rpcn-explain run in ask mode; the header names rpcn-explain; the prompt names it and the question', async () => {
			const hosts = await hostsFor();
			assert.strictEqual(await view().run(`/ask ${QUESTION}`), 'done', JSON.stringify(state()));
			const request = hosts.last!.requests[0];
			assert.deepStrictEqual([request.skill, request.mode, request.pipeline, request.note, request.prompt], ['rpcn-explain', 'ask', undefined, undefined, QUESTION]);
			const prompt = promptFor(request);
			assert.ok(prompt.startsWith('Use the rpcn-explain skill (rpcn-skills:rpcn-explain)') && prompt.endsWith(`\n\n${QUESTION}`), prompt);
			assert.deepStrictEqual([turn().command, turn().skill, turn().mode, turn().text], ['ask', 'rpcn-explain', undefined, `/ask ${QUESTION}`]);
			// LABELS: the reply as the skill wrote it (its labels and its issue block untouched); nothing written.
			assert.strictEqual(turn().reply, ASK_REPLY.trim());
			assert.deepStrictEqual(turn().files, []);
			assert.strictEqual(turn().note, null);
			assert.ok(api().outputLines().includes(`Assistant: an ask run started (rpcn-explain, ${state().model}, the bundled skills).`), 'logged');
			// ASK_EMPTY: /ask alone starts nothing.
			const before = view().runsStarted;
			assert.strictEqual(await view().run('/ask'), 'empty');
			assert.strictEqual(await view().run('/ask   '), 'empty');
			assert.strictEqual(view().runsStarted, before);
		});

		test('ASK_ATTACHED (fake host): /ask with a pipeline attached: the same run; the request and the prompt name no pipeline; the attachment stays', async () => {
			fs.mkdirSync(path.join(h.ws, 'flows'), { recursive: true });
			fs.writeFileSync(path.join(h.ws, 'flows', 'a.yaml'), HAND_WRITTEN_PIPELINE);
			const hosts = await hostsFor();
			await view().askAbout(vscode.Uri.file(path.join(h.ws, 'flows', 'a.yaml')));
			assert.deepStrictEqual(state().attachment, { file: 'flows/a.yaml', name: 'a.yaml', hint: null });
			assert.strictEqual(await view().run(`/ask ${QUESTION}`), 'done', JSON.stringify(state()));
			const request = hosts.last!.requests[0];
			assert.deepStrictEqual([request.skill, request.mode, request.pipeline, request.prompt], ['rpcn-explain', 'ask', undefined, QUESTION]);
			const prompt = promptFor(request);
			assert.ok(!prompt.includes('a.yaml') && !prompt.includes('Explain the pipeline'), prompt);
			assert.deepStrictEqual([turn().skill, turn().mode], ['rpcn-explain', undefined]);
			assert.deepStrictEqual(state().attachment, { file: 'flows/a.yaml', name: 'a.yaml', hint: null }, 'the attachment chip stays');
			// A plain message still explains the attachment.
			hosts.script = explainScript({ dir: 'flows', workspace: h.ws });
			assert.strictEqual(await view().run('What does it batch?'), 'done');
			assert.deepStrictEqual([hosts.last!.requests[0].mode, hosts.last!.requests[0].pipeline, hosts.last!.requests[0].skill], ['explain', 'flows/a.yaml', undefined]);
		});

		test('NO_EXPLAIN_COPY (fake host): a path copy without rpcn-explain (or with no script) is valid; /ask is off with its hint and starts no run; /design still runs on it', async () => {
			const hosts = await hostsFor();
			assert.strictEqual(state().askHint, null, 'the bundled copy has it');
			const local = localSkills();
			// SKILL.md kept, its script gone: not the skill (an ask run uses the script).
			fs.rmSync(path.join(local, 'skills', 'rpcn-explain', 'scripts'), { recursive: true, force: true });
			await setSkillsPath(local);
			try {
				assert.ok(await waitFor(() => state().skills === 'local', 5_000), JSON.stringify(state()));
				assert.strictEqual(state().skillsProblem, null);
				assert.ok(await waitFor(() => state().askHint === NO_EXPLAIN_SKILL_TEXT, 5_000), JSON.stringify(state().askHint));
				fs.rmSync(path.join(local, 'skills', 'rpcn-explain'), { recursive: true, force: true });
				const before = view().runsStarted;
				// The fallback: a request that reaches the runner anyway runs nothing (logged; no error line).
				assert.strictEqual(await view().run(`/ask ${QUESTION}`), 'disabled');
				assert.strictEqual(view().runsStarted, before, 'no run');
				assert.strictEqual(hosts.made.length, 0, 'no host made');
				assert.strictEqual(state().error, null);
				assert.strictEqual(state().askHint, NO_EXPLAIN_SKILL_TEXT);
				assert.ok(NO_EXPLAIN_SKILL_TEXT.startsWith('rpcn-explain is not in this skills copy'), NO_EXPLAIN_SKILL_TEXT);
				assert.ok(api().outputLines().includes(`Assistant: /ask: ${NO_EXPLAIN_SKILL_TEXT}`), 'logged');
				hosts.script = happyScript();
				const { done } = await startRun('/design orders to an API');
				assert.ok(await waitFor(() => state().status === 'question', 10_000), JSON.stringify(state()));
				await answerPicks();
				assert.strictEqual(await done, 'done');
				assert.strictEqual(hosts.last!.config.skillsDir, local);
				assert.strictEqual(state().error, null);
			} finally {
				await setSkillsPath(undefined);
			}
			assert.ok(await waitFor(() => state().askHint === null, 5_000), 'the bundled copy again');
		});

		test('FRESH_SESSION (fake host): an Explain turn, then /ask (no session sent, its own not kept), then /design resumes the Explain session', async () => {
			fs.mkdirSync(path.join(h.ws, 'flows'), { recursive: true });
			fs.writeFileSync(path.join(h.ws, 'flows', 'a.yaml'), HAND_WRITTEN_PIPELINE);
			const hosts = await hostsFor(explainScript({ dir: 'flows', workspace: h.ws }));
			await view().askAbout(vscode.Uri.file(path.join(h.ws, 'flows', 'a.yaml')));
			assert.strictEqual(await view().run('What does it batch?'), 'done');
			const explainSession = view().conversationSession;
			assert.ok(explainSession, 'the Explain turn\'s session');
			hosts.script = askScript();
			assert.strictEqual(await view().run(`/ask ${QUESTION}`), 'done', JSON.stringify(state()));
			assert.strictEqual(hosts.last!.requests[0].sessionId, undefined, '/ask resumes nothing');
			assert.strictEqual(view().conversationSession, explainSession, 'the conversation\'s session stays');
			hosts.script = explainScript({ dir: 'flows', workspace: h.ws });
			assert.strictEqual(await view().run('/design and its DLQ?'), 'done', JSON.stringify(state()));
			assert.strictEqual(hosts.last!.requests[0].sessionId, explainSession, '/design resumes the Explain session');
		});

		test('OFFLINE (fake host): source fails (no network): the run completes with the reply as the skill writes it', async () => {
			await hostsFor(askScript({ offline: true }));
			assert.strictEqual(await view().run(`/ask ${QUESTION}`), 'done', JSON.stringify(state()));
			assert.strictEqual(turn().outcome, 'done');
			assert.strictEqual(turn().reply, ASK_OFFLINE_REPLY.trim());
			assert.strictEqual(state().error, null);
		});
	});

	suite('existing pipelines (story 13)', () => {
		const DIR = 'flows';
		const pipe = () => path.join(h.ws, DIR, 'a.yaml');
		const noteFile = () => path.join(h.ws, DIR, 'a.design.md');
		/** The hand-written pipeline on disk (no note), and its bytes. */
		const handWritten = (): Buffer => {
			fs.mkdirSync(path.join(h.ws, DIR), { recursive: true });
			fs.writeFileSync(pipe(), HAND_WRITTEN_PIPELINE);
			return fs.readFileSync(pipe());
		};
		const hostsFor = async (script: FakeAssistantStep[]) => {
			const hosts = new FakeAssistantHosts(script);
			assistant().setHostFactory(hosts.factory);
			await assistant().setAccessForTest({ key: KEY });
			return hosts;
		};
		const chipIds = () => state().startChips.map((c) => c.id);
		/** Acceptance 1: a hand-written pipeline attached: Author ✓ (existing), Design and Test open, the start chips (story 14: with Change it…). */
		const assertHandWritten = () => {
			assert.deepStrictEqual(state().stage, { design: false, author: true, test: false });
			assert.deepStrictEqual(state().startChips.map((c) => [c.id, c.enabled]), [['describe', true], ['explain', true], ['change', true], ['test', true], ['unittests', true]]);
		};

		teardown(async () => {
			await vscode.commands.executeCommand('workbench.action.closeAllEditors');
			await waitFor(() => api().graphPanels.size === 0, 10_000);
		});

		test('package.json: Ask RPCN Assistant in the editor title (a detected file on disk), the Explorer (YAML files) and the palette (an active pipeline)', () => {
			const pkg = vscode.extensions.getExtension(EXTENSION_ID)!.packageJSON as {
				contributes: { commands: { command: string; title: string }[]; menus: Record<string, { command: string; when?: string; group?: string }[]> };
			};
			const c = pkg.contributes;
			assert.strictEqual(c.commands.find((x) => x.command === ASK_ASSISTANT_COMMAND)?.title, ASK_ASSISTANT_LABEL);
			const showGraph = c.menus['editor/title'].find((m) => m.command === 'redpandaConnect.showGraph')!;
			const title = c.menus['editor/title'].find((m) => m.command === ASK_ASSISTANT_COMMAND);
			assert.ok(title?.when?.includes('resourcePath in redpandaConnect.detectedPaths') && showGraph.when?.includes('resourcePath in redpandaConnect.detectedPaths'), JSON.stringify(title));
			assert.ok(title?.when?.includes('resourceScheme == file'), 'only a file on disk');
			assert.strictEqual(title?.group, 'navigation');
			assert.deepStrictEqual(c.menus['explorer/context'].filter((m) => m.command === ASK_ASSISTANT_COMMAND).map((m) => m.when),
				['resourceScheme == file && resourceExtname =~ /\\.ya?ml$/']);
			assert.deepStrictEqual(c.menus.commandPalette.filter((m) => m.command === ASK_ASSISTANT_COMMAND).map((m) => m.when), ['redpandaConnect.activeEditorDetected && resourceScheme == file']);
		});

		test('HAND_WRITTEN (the command with a URI, as the Explorer passes it): attached a.yaml; the strip Author ✓ (existing), Design and Test open; Describe, Explain and Test', async () => {
			handWritten();
			assert.strictEqual(await vscode.commands.executeCommand(ASK_ASSISTANT_COMMAND, vscode.Uri.file(pipe())), 'attached');
			assert.ok(await waitFor(() => view().visible, 10_000), 'the view is focused');
			const s = state();
			assert.deepStrictEqual(s.attachment, { file: 'flows/a.yaml', name: 'a.yaml', hint: null });
			assert.deepStrictEqual(s.stage, { design: false, author: true, test: false });
			assert.strictEqual(s.folder, 'flows');
			assert.deepStrictEqual(chipIds(), ['describe', 'explain', 'change', 'test', 'unittests']);
			assert.deepStrictEqual(s.startChips.map((c) => [c.label, c.enabled]), [['Describe this pipeline', true], ['Explain it', true], ['Change it…', true], ['Test it', true], ['Write unit tests', true]]);
			assert.strictEqual(s.buildHint, NO_NOTE_BUILD_HINT, 'no note to build from');
			assert.strictEqual(s.testHint, null, '/test tests the attached pipeline');
			assert.deepStrictEqual(warnings, []);
			// New conversation clears it.
			await view().newConversation();
			assert.strictEqual(state().attachment, null);
			assert.deepStrictEqual(state().startChips, []);
		});

		test('HAND_WRITTEN (the editor title: the active editor) and the graph\'s toolbar: both attach the file', async () => {
			handWritten();
			const doc = await vscode.workspace.openTextDocument(pipe());
			await vscode.window.showTextDocument(doc);
			assert.strictEqual(await vscode.commands.executeCommand(ASK_ASSISTANT_COMMAND), 'attached');
			assert.strictEqual(view().attached, pipe());
			assertHandWritten();
			await view().receive({ type: 'detach' });
			assert.strictEqual(state().attachment, null, 'the chip\'s × detaches');
			// The graph's toolbar: its own file, whatever editor is active.
			await vscode.commands.executeCommand('redpandaConnect.showGraph', doc.uri);
			const handle = api().graphPanels.panelFor(doc.uri)!;
			assert.ok(handle, 'a graph panel');
			await handle.receive({ type: 'askAssistantRequested' });
			assert.ok(await waitFor(() => view().attached === pipe(), 10_000), String(view().attached));
			assert.deepStrictEqual(state().attachment, { file: 'flows/a.yaml', name: 'a.yaml', hint: null });
			assertHandWritten();
		});

		test('UNTITLED: the graph\'s Ask RPCN Assistant on an untitled pipeline says to save it first; nothing attached', async () => {
			const doc = await vscode.workspace.openTextDocument({ language: 'yaml', content: HAND_WRITTEN_PIPELINE });
			assert.strictEqual(doc.uri.scheme, 'untitled');
			assert.strictEqual(await view().askAbout(doc.uri), 'unsaved');
			assert.deepStrictEqual(warnings, [SAVE_FIRST_TEXT]);
			assert.strictEqual(SAVE_FIRST_TEXT, 'Save the pipeline first to ask RPCN Assistant about it.');
			assert.strictEqual(state().attachment, null);
		});

		test('NOT_PIPELINE: Explorer on a non-pipeline YAML (or a test cases file): a warning, no attachment', async () => {
			fs.mkdirSync(path.join(h.ws, DIR), { recursive: true });
			const compose = path.join(h.ws, DIR, 'docker-compose.yaml');
			fs.writeFileSync(compose, 'services:\n  web:\n    image: nginx\n');
			const cases = path.join(h.ws, DIR, 'a_benthos_test.yaml');
			fs.writeFileSync(cases, HAND_WRITTEN_PIPELINE);
			const runs = view().runsStarted;
			assert.strictEqual(await view().askAbout(vscode.Uri.file(compose)), 'notPipeline');
			assert.strictEqual(await view().askAbout(vscode.Uri.file(cases)), 'notPipeline');
			assert.strictEqual(await view().askAbout(vscode.Uri.file(path.join(h.ws, DIR, 'gone.yaml'))), 'notPipeline');
			assert.deepStrictEqual(warnings, [notPipelineText('docker-compose.yaml'), notPipelineText('a_benthos_test.yaml'), notPipelineText('gone.yaml')]);
			assert.strictEqual(warnings[0], 'docker-compose.yaml is not a Redpanda Connect pipeline.');
			assert.strictEqual(state().attachment, null);
			assert.strictEqual(view().runsStarted, runs);
		});

		test('DESCRIBE (fake host): rpcn-design with a describe prompt on the pipeline\'s path; the note written; the YAML byte-identical, listed unchanged', async () => {
			const before = handWritten();
			const hosts = await hostsFor(describeScript({ dir: DIR, workspace: h.ws }));
			await view().askAbout(vscode.Uri.file(pipe()));
			await view().receive({ type: 'startChipClicked', chip: 'describe' });
			assert.ok(await waitFor(() => !view().running && state().status === 'done', 10_000), JSON.stringify(state()));
			const request = hosts.last!.requests[0];
			assert.deepStrictEqual([request.skill, request.mode, request.pipeline, request.prompt], ['rpcn-design', 'describe', 'flows/a.yaml', '']);
			assert.ok(promptFor(request).includes('Describe the pipeline `flows/a.yaml`: write its design note `flows/a.design.md`'), promptFor(request));
			const t = turn();
			assert.strictEqual(t.mode, 'describe');
			assert.strictEqual(t.text, 'Describe this pipeline');
			assert.strictEqual(t.skill, 'rpcn-design');
			assert.deepStrictEqual(t.files.map((f) => [f.path, f.created, f.unchanged === true]), [['flows/a.design.md', true, false], ['flows/a.yaml', false, true]]);
			assert.deepStrictEqual(t.note, { file: 'flows/a.design.md', status: 'ready' });
			assert.ok(fs.readFileSync(pipe()).equals(before), 'the pipeline byte-identical');
			assert.deepStrictEqual(state().stage, { design: true, author: true, test: false }, 'Design ✓ from the note now beside it');
			assert.deepStrictEqual(state().startChips, [], 'the start chips go once a run started');
			assert.strictEqual(state().attachment?.name, 'a.yaml', 'still attached');
		});

		test('DESCRIBE_FOLLOW_UP (fake host): a /design follow-up after a describe turn on the attachment stays describe (its session resumed)', async () => {
			handWritten();
			const hosts = await hostsFor(describeScript({ dir: DIR, workspace: h.ws }));
			await view().askAbout(vscode.Uri.file(pipe()));
			assert.strictEqual(await view().startChip('describe'), 'done');
			const session = view().conversationSession;
			assert.strictEqual(await view().run('/design The DLQ is intended to be orders.dlq — '), 'done');
			const follow = hosts.last!.requests[0];
			assert.deepStrictEqual([follow.mode, follow.skill, follow.pipeline, follow.sessionId], ['describe', 'rpcn-design', 'flows/a.yaml', session]);
			assert.ok(!promptFor(follow).includes('Describe the pipeline'), 'no describe lead again');
			assert.strictEqual(turn().mode, 'describe');
			// After a New conversation the same /design is a plain design run.
			await view().newConversation();
			await view().askAbout(vscode.Uri.file(pipe()));
			assert.strictEqual(await view().run('/design orders to an API'), 'done');
			assert.strictEqual(hosts.last!.requests[0].mode, undefined);
		});

		test('NOTE_EXISTS: a ready note beside it: Design ✓ and Author ✓; Describe still offered (the skill asks update or leave)', async () => {
			handWritten();
			fs.writeFileSync(noteFile(), readyNote('a', 'ready', []));
			await view().askAbout(vscode.Uri.file(pipe()));
			assert.deepStrictEqual(state().stage, { design: true, author: true, test: false });
			assert.deepStrictEqual(chipIds(), ['describe', 'explain', 'change', 'test', 'unittests']);
			assert.strictEqual(state().buildHint, PIPELINE_EXISTS_BUILD_HINT, 'story 14 BUILD_EXISTING: its pipeline exists: /change, not /build');
			const hosts = await hostsFor([
				{ emit: { type: 'question', id: 'q1', questions: EXISTING_NOTE_QUESTION } },
				{ waitAnswer: 'q1' },
				reply('Left the note as it is.'),
				{ emit: { type: 'result', stopped: false } },
			]);
			const going = view().startChip('describe');
			assert.ok(await waitFor(() => state().status === 'question', 10_000));
			assert.ok(existingNoteChoice(state().questions!), 'the existing-note question\'s two buttons');
			await view().receive({ type: 'answered', id: state().questions!.id, answers: ['Leave it (My pick)'] });
			assert.strictEqual(await going, 'done');
			assert.strictEqual(hosts.last!.requests[0].mode, 'describe');
		});

		test('EXPLAIN (fake host): the Explain chip, or typed text with the attachment: a run with no skill named; the turn says explain', async () => {
			handWritten();
			const hosts = await hostsFor(explainScript({ dir: DIR, workspace: h.ws }));
			await view().askAbout(vscode.Uri.file(pipe()));
			assert.strictEqual(await view().startChip('explain'), 'done');
			const first = hosts.last!.requests[0];
			assert.deepStrictEqual([first.skill, first.mode, first.pipeline, first.prompt], [undefined, 'explain', 'flows/a.yaml', '']);
			assert.ok(!promptFor(first).includes('Use the'), 'no skill named');
			assert.strictEqual(turn().mode, 'explain');
			assert.strictEqual(turn().skill, '');
			assert.strictEqual(turn().note, null);
			assert.deepStrictEqual(turn().files, []);
			assert.ok(api().outputLines().some((l) => l === `Assistant: an explain run started (no skill, ${state().model}, the bundled skills).`), 'logged with no skill');
			// A typed message with no slash command explains it; /design still designs.
			assert.strictEqual(await view().run('What does it batch?'), 'done');
			assert.deepStrictEqual([hosts.last!.requests[0].mode, hosts.last!.requests[0].prompt, hosts.last!.requests[0].skill], ['explain', 'What does it batch?', undefined]);
			hosts.script = happyScript();
			const { done } = await startRun('/design orders to an API');
			assert.ok(await waitFor(() => state().status === 'question', 10_000));
			assert.deepStrictEqual([hosts.last!.requests[0].mode, hosts.last!.requests[0].skill], [undefined, 'rpcn-design']);
			await answerPicks();
			assert.strictEqual(await done, 'done');
		});

		test('NO_ATTACHMENT: typed text with no attachment is a design run, as today; after detach too', async () => {
			handWritten();
			const hosts = await hostsFor(happyScript());
			await view().askAbout(vscode.Uri.file(pipe()));
			assert.ok(view().detach());
			const { done } = await startRun(REQUEST);
			assert.ok(await waitFor(() => state().status === 'question', 10_000));
			assert.deepStrictEqual([hosts.last!.requests[0].mode, hosts.last!.requests[0].skill, hosts.last!.requests[0].pipeline], [undefined, 'rpcn-design', undefined]);
			await answerPicks();
			assert.strictEqual(await done, 'done');
		});

		test('BUSY: Ask while a run is in flight: the attachment changes only after the run; the × does nothing meanwhile', async () => {
			handWritten();
			const other = path.join(h.ws, DIR, 'b.yaml');
			fs.writeFileSync(other, HAND_WRITTEN_PIPELINE);
			await hostsFor([{ emit: { type: 'question', id: 'q1', questions: RUN_2_QUESTIONS } }, { waitAnswer: 'q1' }, { emit: { type: 'result', stopped: false } }]);
			await view().askAbout(vscode.Uri.file(pipe()));
			const { done } = await startRun('What is it for?');
			assert.ok(await waitFor(() => state().status === 'question', 10_000));
			assert.strictEqual(await view().askAbout(vscode.Uri.file(other)), 'queued');
			assert.strictEqual(state().attachment?.name, 'a.yaml', 'unchanged while the run goes');
			assert.ok(!view().detach(), 'no detach while a run goes');
			await answerPicks();
			assert.strictEqual(await done, 'done');
			assert.ok(await waitFor(() => state().attachment?.name === 'b.yaml', 5_000), JSON.stringify(state().attachment));
			assert.deepStrictEqual(chipIds(), ['describe', 'explain', 'change', 'test', 'unittests'], 'the new attachment\'s start chips');
		});

		test('the attachment is masked like any other text; outside the folder: Describe and Explain off with the hint', async () => {
			const outside = path.join(h.root, 'outside-13');
			fs.mkdirSync(outside, { recursive: true });
			const file = path.join(outside, 'c.yaml');
			fs.writeFileSync(file, HAND_WRITTEN_PIPELINE);
			const hosts = await hostsFor(explainScript());
			assert.strictEqual(await view().askAbout(vscode.Uri.file(file)), 'attached');
			assert.strictEqual(state().attachment?.file, file.startsWith(os.homedir() + path.sep) ? `~${file.slice(os.homedir().length)}` : file);
			assert.deepStrictEqual(state().startChips.map((c) => [c.id, c.enabled, c.hint]), [['describe', false, ATTACHMENT_OUTSIDE_HINT], ['explain', false, ATTACHMENT_OUTSIDE_HINT], ['change', false, ATTACHMENT_OUTSIDE_HINT], ['test', false, PIPELINE_OUTSIDE_HINT], ['unittests', false, PIPELINE_OUTSIDE_HINT]]);
			assert.strictEqual(state().attachment?.hint, ATTACHMENT_OUTSIDE_HINT, 'the composer shows it and keeps a plain message');
			assert.strictEqual(await view().startChip('describe'), 'disabled');
			assert.strictEqual(await view().run('what is it?'), 'disabled');
			assert.ok(api().outputLines().includes(`Assistant: explain has no attached pipeline in the workspace folder (${ATTACHMENT_OUTSIDE_HINT})`), 'logged');
			assert.strictEqual(hosts.made.length, 0);
			// GONE: an attachment deleted from disk says so (not "Build the pipeline first").
			fs.mkdirSync(path.join(h.ws, DIR), { recursive: true });
			fs.writeFileSync(pipe(), HAND_WRITTEN_PIPELINE);
			await view().newConversation();
			await view().askAbout(vscode.Uri.file(pipe()));
			fs.rmSync(pipe());
			assert.strictEqual(await view().run('what is it?'), 'disabled');
			assert.strictEqual(state().attachment?.hint, ATTACHMENT_GONE_HINT);
			assert.ok(api().outputLines().includes(`Assistant: explain has no attached pipeline in the workspace folder (${ATTACHMENT_GONE_HINT})`), 'logged');
			assert.strictEqual(hosts.made.length, 0);
		});
	});

	suite('change an existing pipeline (story 14)', () => {
		const DIR = 'flows';
		const pipe = () => path.join(h.ws, DIR, 'p.yaml');
		const noteFile = () => path.join(h.ws, DIR, 'p.design.md');
		/** The attached pipeline on disk (and its note, when `note`), its bytes. */
		const onDisk = (note = false): Buffer => {
			fs.mkdirSync(path.join(h.ws, DIR), { recursive: true });
			fs.writeFileSync(pipe(), CHANGE_PIPELINE);
			if (note) {
				fs.writeFileSync(noteFile(), readyNote('p', 'ready', []));
			}
			return fs.readFileSync(pipe());
		};
		const hostsFor = async (script: FakeAssistantStep[]) => {
			const hosts = new FakeAssistantHosts(script);
			assistant().setHostFactory(hosts.factory);
			await assistant().setAccessForTest({ key: KEY });
			return hosts;
		};
		const applied = (n: number) => CHANGE_HUNKS.slice(0, n).reduce((text, h) => text.replace(h.oldString, h.newString), CHANGE_PIPELINE);

		teardown(async () => {
			await vscode.commands.executeCommand('workbench.action.closeAllEditors');
			await waitFor(() => api().graphPanels.size === 0, 10_000);
		});

		test('APPLY, SKIP, NO_SESSION, OPEN_DIFF (fake host): /change on the attached pipeline: a diff card per Edit, never for the session; Apply lands its lines only; Skip leaves the file as it was; the turn counts it', async () => {
			onDisk();
			const hosts = await hostsFor(changeScript({ dir: DIR, workspace: h.ws }));
			assert.strictEqual(await view().askAbout(vscode.Uri.file(pipe())), 'attached');
			assert.strictEqual(state().changeHint, null);
			let diffShown: string | undefined;
			let providerText: string | undefined;
			let missing: boolean | undefined;
			h.approveWith = async (card) => {
				if (card.edit?.index === 1) {
					// OPEN_DIFF: the file now ↔ the file with the hunk, before it runs.
					assert.ok(await view().openEditDiff(card.id), 'the diff opened');
					diffShown = view().pendingContent(card.id);
					// The diff's right side, read through the provider.
					providerText = (await vscode.workspace.openTextDocument(vscode.Uri.from({ scheme: PENDING_SCHEME, path: `/${card.id}/flows/p.yaml` }))).getText();
					return 'once';
				}
				// The hunk no longer in the file: a message; the card stays.
				const now = fs.readFileSync(pipe(), 'utf8');
				fs.writeFileSync(pipe(), now.replace('output:', 'out:'));
				missing = await view().openEditDiff(card.id);
				fs.writeFileSync(pipe(), now);
				assert.ok(state().turns.at(-1)!.approvals.some((a) => a.id === card.id), 'the card stays');
				return 'deny';
			};
			assert.strictEqual(await view().run('/change drop test orders'), 'done', JSON.stringify(state()));
			const request = hosts.last!.requests[0];
			assert.deepStrictEqual([request.skill, request.mode, request.pipeline, request.prompt], ['rpcn-author', 'change', 'flows/p.yaml', 'drop test orders']);
			assert.ok(promptFor(request).includes('Change the pipeline `flows/p.yaml`') && promptFor(request).includes('drop test orders'), promptFor(request));
			// NO_SESSION: two cards, each Edit N · file with its hunk, neither with a session key.
			assert.deepStrictEqual(cards.map((c) => [c.edit?.index, c.edit?.file, c.sessionKey]), [[1, 'flows/p.yaml', null], [2, 'flows/p.yaml', null]], JSON.stringify(cards));
			assert.deepStrictEqual([cards[0].edit?.oldText, cards[0].edit?.newText], [CHANGE_HUNKS[0].oldString, CHANGE_HUNKS[0].newString]);
			assert.strictEqual(editHeaderText(1, 'flows/p.yaml'), 'Edit 1 · flows/p.yaml');
			assert.deepStrictEqual(hosts.last!.approvals.get('edit-1'), 'once');
			assert.deepStrictEqual(hosts.last!.approvals.get('edit-2'), 'deny');
			assert.deepStrictEqual(view().sessionKeys(), [], 'nothing remembered');
			assert.strictEqual(diffShown, applied(1), 'Open diff showed the hunk applied to the file');
			assert.strictEqual(providerText, applied(1), 'the pending document is the file with the hunk');
			assert.strictEqual(missing, false);
			assert.deepStrictEqual(infos, [hunkNotFoundText('flows/p.yaml')]);
			// APPLY: only those lines; SKIP: the second region byte-identical.
			assert.strictEqual(fs.readFileSync(pipe(), 'utf8'), applied(1));
			const t = turn();
			assert.deepStrictEqual([t.command, t.skill, t.text], ['change', 'rpcn-author', '/change drop test orders']);
			assert.deepStrictEqual(t.files.map((f) => [f.path, f.added, f.removed, f.created]), [['flows/p.yaml', 1, 0, false]]);
			assert.strictEqual(t.skippedEdits, 1);
			assert.strictEqual(skippedEditsText(1), '1 edit skipped');
			assert.deepStrictEqual(t.steps.filter((x) => x.id.startsWith('ce')).map((x) => x.approval), ['applied', 'skipped']);
			assert.deepStrictEqual(t.steps.find((x) => x.label.startsWith('Lint round'))?.label, 'Lint round 1: flows/p.yaml');
			assert.strictEqual(t.review, 'pending', 'Keep / Undo');
			assert.deepStrictEqual(t.actions.map((a) => a.id), ['openGraph']);
			// NO_DEVIATION: no note, no row: /test only (epic 9 story 2: and Write unit tests beside it).
			assert.deepStrictEqual(t.chips, [{ label: '/test', command: 'test', enabled: true, hint: null }, { label: 'Write unit tests', command: 'unittests', enabled: true, hint: null }]);
			assert.ok(api().outputLines().some((l) => l.startsWith('Assistant: a change run started (rpcn-author, ')), 'logged');
			// Open graph opens the pipeline's graph.
			await view().receive({ type: 'turnAction', turn: t.id, action: 'openGraph' });
			assert.ok(await waitFor(() => api().graphPanels.panelFor(vscode.Uri.file(pipe())) !== undefined, 15_000), 'the graph');
		});

		test('DEVIATION, UNDO (fake host): a departure adds a Deviations row with no card: the note row says "1 deviation added", its card lists it; Update the design note and /test; Undo restores both files byte-identical', async () => {
			const before = onDisk(true);
			const noteBefore = fs.readFileSync(noteFile());
			await hostsFor(changeScript({ dir: DIR, workspace: h.ws, hunks: [CHANGE_HUNKS[0]], note: readyNote('p', 'ready', []), deviation: CHANGE_DEVIATION }));
			await view().askAbout(vscode.Uri.file(pipe()));
			h.approveWith = () => 'once';
			assert.strictEqual(await view().run('/change drop test orders'), 'done', JSON.stringify(state()));
			assert.strictEqual(cards.length, 1, 'one card: the note\'s row needs none');
			const t = turn();
			assert.deepStrictEqual(t.files.map((f) => [f.path, f.added, f.removed, f.deviations]), [['flows/p.yaml', 1, 0, undefined], ['flows/p.design.md', 1, 0, 1]]);
			assert.deepStrictEqual(t.notePreview?.deviations?.map((d) => [d.section, d.what]), [['Outputs', 'drops test orders']]);
			assert.deepStrictEqual(t.chips, [
				{ label: UPDATE_NOTE_LABEL, command: 'design', enabled: true, hint: null, request: updateNoteRequest('flows/p.design.md') },
				{ label: '/test', command: 'test', enabled: true, hint: null },
				{ label: 'Write unit tests', command: 'unittests', enabled: true, hint: null },
			]);
			// UNDO: both files as they were.
			assert.strictEqual(await view().undo(t.id), 'undone');
			assert.ok(fs.readFileSync(pipe()).equals(before), 'the pipeline byte-identical');
			assert.ok(fs.readFileSync(noteFile()).equals(noteBefore), 'the note byte-identical');
			assert.deepStrictEqual(turn().chips, [], 'no chips on an undone turn');
		});

		test('NO_PIPELINE, Change it…: /change with no attachment says to attach one, no run; the chip needs a typed request; /change alone does not run', async () => {
			onDisk();
			const hosts = await hostsFor(changeScript({ dir: DIR, workspace: h.ws }));
			assert.strictEqual(state().changeHint, NO_ATTACHMENT_CHANGE_HINT);
			assert.strictEqual(NO_ATTACHMENT_CHANGE_HINT, 'Attach a pipeline first (Ask RPCN Assistant on it)');
			assert.strictEqual(await view().run('/change drop test orders'), 'disabled');
			assert.ok(api().outputLines().includes(`Assistant: /change has no attached pipeline in the workspace folder (${NO_ATTACHMENT_CHANGE_HINT})`));
			await view().askAbout(vscode.Uri.file(pipe()));
			assert.strictEqual(await view().startChip('change'), 'empty', 'Change it… puts /change in the composer');
			assert.strictEqual(await view().run('/change'), 'empty');
			assert.strictEqual(hosts.made.length, 0);
			assert.deepStrictEqual(state().turns, []);
			// Gone from disk: the attachment's own hint.
			fs.rmSync(pipe());
			assert.strictEqual(await view().run('/change drop test orders'), 'disabled');
			assert.strictEqual(state().changeHint, ATTACHMENT_GONE_HINT);
			assert.strictEqual(hosts.made.length, 0);
		});

		test('BUILD_EXISTING: /build on p.design.md while p.yaml exists: no run; the hint offers /change (with or without the attachment); a design turn\'s chip says so too', async () => {
			onDisk(true);
			const hosts = await hostsFor(authorScript({ pipeline: 'p', dir: DIR, workspace: h.ws }));
			await view().refreshStage();
			assert.strictEqual(state().buildHint, PIPELINE_EXISTS_BUILD_HINT);
			assert.strictEqual(PIPELINE_EXISTS_BUILD_HINT, 'The pipeline exists: change it with /change');
			assert.strictEqual(await view().run('/build'), 'disabled');
			await view().askAbout(vscode.Uri.file(pipe()));
			assert.strictEqual(state().buildHint, PIPELINE_EXISTS_BUILD_HINT);
			assert.strictEqual(await view().run('/build'), 'disabled');
			assert.strictEqual(hosts.made.length, 0);
			assert.deepStrictEqual(state().turns, []);
			// A passing report beside it still offers /change.
			fs.writeFileSync(path.join(h.ws, DIR, 'p.test-report.md'), testReport('pass', [], 'ready', 'p'));
			await view().refreshStage();
			assert.strictEqual(state().buildHint, PIPELINE_EXISTS_BUILD_HINT, 'a pass');
			// A design turn whose pipeline exists: its /build chip says so.
			await view().newConversation();
			hosts.script = [step('s1', 'Writing flows/p.design.md'), { write: { file: `${DIR}/p.design.md`, content: readyNote('p', 'ready', []) } }, stepDone('s1', true, 'written')];
			assert.strictEqual(await view().run('orders'), 'done');
			assert.deepStrictEqual(turn().chips.find((c) => c.command === 'build'), { label: '/build', command: 'build', enabled: false, hint: PIPELINE_EXISTS_BUILD_HINT });
		});

		test('REPORT_APPLY gone (story 72 BUILD): a failing report with Proposed changes beside the pipeline no longer turns /build on: off, with the /change hint; no run', async () => {
			onDisk(true);
			fs.writeFileSync(path.join(h.ws, DIR, 'p.test-report.md'), testReport('fail', FAIL_CHANGES, 'ready', 'p'));
			const hosts = await hostsFor(authorScript({ pipeline: 'p', dir: DIR, workspace: h.ws }));
			await view().refreshStage();
			assert.strictEqual(state().buildHint, PIPELINE_EXISTS_BUILD_HINT);
			assert.strictEqual(await view().run('/build'), 'disabled', JSON.stringify(state()));
			assert.strictEqual(hosts.made.length, 0);
			// A fail with no change proposed: /change as well.
			fs.writeFileSync(path.join(h.ws, DIR, 'p.test-report.md'), testReport('fail', [], 'ready', 'p'));
			await view().refreshStage();
			assert.strictEqual(state().buildHint, PIPELINE_EXISTS_BUILD_HINT);
		});

		test('LINT_COPIES (fake host): lints of the skill\'s TMPDIR copies that fail are no lint rounds; the clean lint of the pipeline is round 1; no failing state', async () => {
			onDisk();
			const copy = path.join(h.root, 'tmp-14', 'rpcn-author-x', 'p.yaml');
			const script = changeScript({ dir: DIR, workspace: h.ws, hunks: [CHANGE_HUNKS[0]] });
			const at = script.findIndex((x) => 'emit' in x && x.emit.type === 'step' && x.emit.lint !== undefined);
			script.splice(at, 0, ...lintRound('cc1', copy, 1), ...lintRound('cc2', copy, 1), ...lintRound('cc3', copy, 1), ...lintRound('cc4', copy, 1));
			await hostsFor(script);
			await view().askAbout(vscode.Uri.file(pipe()));
			h.approveWith = () => 'once';
			assert.strictEqual(await view().run('/change drop test orders'), 'done');
			assert.strictEqual(turn().lintRounds, 1);
			assert.strictEqual(turn().lintFailing, null);
			assert.deepStrictEqual(turn().steps.filter((x) => x.label.startsWith('Lint round')).map((x) => x.label), ['Lint round 1: flows/p.yaml']);
		});

		test('LINT_FAIL (fake host): lint still failing after 3 revisions: the failing line, Open pipeline and Show problems, as for /build', async () => {
			onDisk();
			await hostsFor(changeScript({ dir: DIR, workspace: h.ws, hunks: [CHANGE_HUNKS[0]], rounds: [1, 1, 1, 1] }));
			await view().askAbout(vscode.Uri.file(pipe()));
			h.approveWith = () => 'once';
			assert.strictEqual(await view().run('/change drop test orders'), 'done');
			assert.strictEqual(turn().lintFailing, 'field nope not recognised');
			assert.strictEqual(turn().lintRounds, 4);
			assert.deepStrictEqual(turn().actions.map((a) => a.id), ['openPipeline', 'showProblems']);
		});
	});
});
