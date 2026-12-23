// The RPCN AI Assistant's integration tests (story 8.1), testing a pipeline: split out of 99c-assistant.ts
// (story 82). The shared helpers, recorders and hooks are `useAssistantSuite()` (../assistantHarness.ts),
// registered in this file's own top-level suite, with recorders of its own.
import * as assert from 'assert';
import * as crypto from 'crypto';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as vscode from 'vscode';
import { FIX_FROM_REPORT_COMMAND, type FixPickItem } from '../../../adapters/vscode/assistantView';
import { CREDENTIAL_MASK } from '../../../adapters/cloud/errors';
import {
	ADD_TEST_SAMPLES_ACTION, ADD_TEST_SAMPLES_LABEL, UPDATE_NOTE_LABEL, existingTestsText, SHOW_IN_TESTING_ACTION, unitTestsText, WRITE_UNIT_TESTS_ACTION, WRITE_UNIT_TESTS_LABEL, NO_PIPELINE_TEST_HINT,
	PIPELINE_OUTSIDE_HINT, fixOffText, NO_REPORT_INPUTS_HINT, FIX_FROM_REPORT_ACTION, FIX_FROM_REPORT_LABEL, fixTurnText, NO_PROPOSED_CHANGES_HINT, NOT_FAILED_REPORT_HINT, TEST_AGAIN_LABEL,
	proposedChangesText, type AssistantTurnView,
} from '../../../shared/assistantProtocol';
import { promptFor } from '../../../adapters/assistant/agentSdkHost';
import {
	CHANGE_DEVIATION, CHANGE_HUNKS, CHANGE_PIPELINE, changeScript, AUTHOR_PIPELINE, authorScript, HAND_WRITTEN_PIPELINE, FAIL_CHANGES, FakeAssistantHosts, readyNote, reply, step, stepDone, testReport,
	testScript, type FakeAssistantStep,
} from '../../helpers/fakeAssistantHost';
import { REPORT_STALE_HINT } from '../../../adapters/vscode/reportFix';
import { waitFor, waitForAsync } from '../helpers';
import { useAssistantSuite, KEY, REQUEST } from '../assistantHarness';

suite('RPCN AI assistant (integration, story 8.1) · testing a pipeline', function () {
	this.timeout(120_000);
	const h = useAssistantSuite();
	const {
		api, assistant, view, state, turn, infos, cards, resetWorkspace, UNIT_CASES, withTestingBinary, assertShownInTesting,
	} = h;

	suite('the Test hand-off (story 9)', () => {
		const NOTE = 'x.design.md';
		const REPORT = 'x.test-report.md';
		const pipe = () => path.join(h.ws, 'x.yaml');
		/** A ready note for `x` and its built `x.yaml` on disk (`yaml` false: the note only), and the stage looked up again. */
		const built = async (yaml = true) => {
			fs.writeFileSync(path.join(h.ws, NOTE), readyNote('x', 'ready', []));
			if (yaml) {
				fs.writeFileSync(pipe(), AUTHOR_PIPELINE);
			}
			await view().refreshStage();
		};
		const hostsFor = async (script: FakeAssistantStep[]) => {
			const hosts = new FakeAssistantHosts(script);
			assistant().setHostFactory(hosts.factory);
			await assistant().setAccessForTest({ key: KEY });
			return hosts;
		};

		teardown(async () => {
			await assistant().setAccessForTest({ workspace: h.ws });
			await vscode.commands.executeCommand('workbench.action.closeAllEditors');
			await waitFor(() => api().graphPanels.size === 0, 10_000);
		});

		test('TEST_OFF: no pipeline: "Build the pipeline first (/build)"; a note alone is not enough; nothing runs. Multi-root: the pipeline outside the folder', async () => {
			const hosts = await hostsFor(testScript('pass'));
			await view().refreshStage();
			assert.strictEqual(state().testHint, NO_PIPELINE_TEST_HINT);
			assert.strictEqual(await view().run('/test'), 'disabled');
			await built(false);
			assert.strictEqual(state().testHint, NO_PIPELINE_TEST_HINT, 'a note with no pipeline');
			assert.strictEqual(await view().run('/test the pipeline'), 'disabled');
			assert.strictEqual(hosts.made.length, 0);
			assert.deepStrictEqual(state().turns, []);
			// The pipeline outside the folder the assistant works in.
			await built();
			assert.strictEqual(state().testHint, null);
			const other = path.join(h.root, 'ws-other-9');
			fs.mkdirSync(other, { recursive: true });
			await assistant().setAccessForTest({ workspace: other });
			assert.strictEqual(await view().run('/test'), 'disabled');
			assert.strictEqual(state().testHint, PIPELINE_OUTSIDE_HINT);
			assert.strictEqual(PIPELINE_OUTSIDE_HINT, 'The pipeline is outside the folder the assistant works in.');
			assert.strictEqual(hosts.made.length, 0);
		});

		test('TEST_ON, PASS: /test runs rpcn-test on x.yaml; the report card shows pass; Open report opens it; Test ✓; x.yaml unchanged', async () => {
			await built();
			assert.strictEqual(state().testHint, null);
			assert.deepStrictEqual(state().stage, { design: true, author: true, test: false });
			const hosts = await hostsFor(testScript('pass'));
			assert.strictEqual(await view().run('/test'), 'done', JSON.stringify(state()));
			const request = hosts.last!.requests[0];
			assert.deepStrictEqual([request.skill, request.pipeline, request.prompt, request.note], ['rpcn-test', 'x.yaml', '', undefined]);
			const t = turn();
			assert.deepStrictEqual([t.command, t.skill, t.text, t.outcome], ['test', 'rpcn-test', '/test', 'done']);
			assert.deepStrictEqual(t.reportPreview, { file: REPORT, verdict: 'pass', status: 'ready', proposedChanges: 0 });
			assert.strictEqual(t.notePreview, null, 'a test turn has no note card');
			assert.deepStrictEqual(t.files.map((f) => [f.path, f.created]), [['x_benthos_test.yaml', true], [REPORT, true]]);
			// Epic 9, story 2: its test cases file is there: Show in Testing view.
			assert.deepStrictEqual(t.actions.map((a) => [a.id, a.label]), [['openReport', 'Open report'], ['showInTesting', 'Show in Testing view']]);
			assert.deepStrictEqual(cards, [], 'no approval card');
			assert.deepStrictEqual(state().stage, { design: true, author: true, test: true }, 'Test ✓ on a pass');
			assert.strictEqual(fs.readFileSync(pipe(), 'utf8'), AUTHOR_PIPELINE, 'the pipeline is never changed');
			assert.ok(api().outputLines().some((l) => l.includes('a test run started (rpcn-test')), 'the log line names the skill');
			await view().receive({ type: 'turnAction', turn: t.id, action: 'openReport' });
			assert.ok(await waitFor(() => vscode.window.activeTextEditor?.document.uri.fsPath === path.join(h.ws, REPORT), 5_000), 'Open report');
			// With text after /test: the prompt is that text, the pipeline still named.
			await view().newConversation();
			const second = await hostsFor(testScript('pass'));
			assert.strictEqual(await view().run('/test  with three orders'), 'done');
			assert.deepStrictEqual([second.last!.requests[0].prompt, second.last!.requests[0].pipeline], ['with three orders', 'x.yaml']);
		});

		test('TEST_ON (the active editor): opening a hand-written pipeline with no note turns /test on (the view follows the editor); it is the one /test tests', async () => {
			await view().refreshStage();
			assert.strictEqual(state().testHint, NO_PIPELINE_TEST_HINT);
			const own = path.join(h.ws, 'flows', 'y.yml');
			fs.mkdirSync(path.dirname(own), { recursive: true });
			fs.writeFileSync(own, AUTHOR_PIPELINE);
			await vscode.window.showTextDocument(vscode.Uri.file(own));
			// No refreshStage here: the view looks the stage up again after the active editor changes.
			assert.ok(await waitFor(() => state().testHint === null, 5_000), `the editor's pipeline turns /test on: ${state().testHint}`);
			const hosts = await hostsFor(testScript('pass', { pipeline: 'y', dir: 'flows' }));
			assert.strictEqual(await view().run('/test'), 'done', JSON.stringify(state()));
			assert.strictEqual(hosts.last!.requests[0].pipeline, 'flows/y.yml');
			assert.deepStrictEqual(turn().reportPreview, { file: 'flows/y.test-report.md', verdict: 'pass', status: 'ready', proposedChanges: 0 });
			// A test cases file in the editor is no pipeline.
			fs.writeFileSync(path.join(h.ws, 'z_benthos_test.yaml'), 'input:\n  stdin: {}\n');
			await vscode.window.showTextDocument(vscode.Uri.file(path.join(h.ws, 'z_benthos_test.yaml')));
			assert.ok(await waitFor(() => state().testHint === NO_PIPELINE_TEST_HINT, 5_000), `a test cases file is no pipeline: ${state().testHint}`);
		});

		test('ACTION, FAIL: a clean build turn offers Test the pipeline; it runs a test turn on that pipeline; fail with 2 proposed changes, Fix from the report (story 72; off: the report is not current); no Test ✓', async () => {
			await built(false);
			const hosts = await hostsFor(authorScript({ workspace: h.ws }));
			assert.strictEqual(await view().run('/build'), 'done', JSON.stringify(state()));
			const build = turn();
			const action = build.actions.find((a) => a.id === 'testPipeline');
			assert.deepStrictEqual(action, { id: 'testPipeline', label: 'Test the pipeline', enabled: true, hint: null });
			hosts.script = testScript('fail');
			await view().receive({ type: 'turnAction', turn: build.id, action: 'testPipeline' });
			assert.ok(await waitFor(() => !view().running && state().turns.length === 2, 10_000), JSON.stringify(state().turns.map((x) => x.command)));
			const request = hosts.last!.requests[0];
			assert.deepStrictEqual([request.skill, request.pipeline], ['rpcn-test', 'x.yaml']);
			assert.strictEqual(request.sessionId, view().conversationSession, 'the test resumes the conversation\'s session');
			const t = turn();
			assert.deepStrictEqual([t.command, t.text], ['test', '/test']);
			assert.deepStrictEqual(t.reportPreview, { file: REPORT, verdict: 'fail', status: 'ready', proposedChanges: 2 });
			assert.strictEqual(proposedChangesText(2), '2 proposed changes in the report');
			// Story 72: the card's Fix from the report (the fake report's sha256 is no pipeline's: changed since tested).
			assert.deepStrictEqual(t.actions.find((a) => a.id === FIX_FROM_REPORT_ACTION), { id: 'fixFromReport', label: FIX_FROM_REPORT_LABEL, enabled: false, hint: REPORT_STALE_HINT });
			assert.strictEqual(state().stage.test, false, 'no Test ✓ on a fail');
			assert.strictEqual(fs.readFileSync(pipe(), 'utf8'), AUTHOR_PIPELINE, 'no proposed diff applied');
			assert.strictEqual(state().turns[0].review, 'kept', 'the build\'s changes kept as the test started');
			// A build whose lint still fails (or whose last round fails) offers no Test the pipeline.
			await view().newConversation();
			resetWorkspace();
			await built(false);
			hosts.script = authorScript({ workspace: h.ws, rounds: [1, 1] });
			assert.strictEqual(await view().run('/build'), 'done');
			assert.deepStrictEqual(turn().actions.map((a) => a.id), ['openNote']);
		});

		test('ACTION (the chip): a design turn\'s /test chip tests its note\'s pipeline once it is built', async () => {
			await built();
			const hosts = await hostsFor([step('s1', 'Reading x.design.md'), stepDone('s1'), { write: { file: NOTE, content: readyNote('x', 'ready', []) } }, reply('Ready.')]);
			assert.strictEqual(await view().run(REQUEST), 'done');
			assert.deepStrictEqual(turn().chips.find((c) => c.command === 'test'), { label: '/test', command: 'test', enabled: true, hint: null });
			hosts.script = testScript('pass');
			await view().receive({ type: 'runRequested', command: 'test', request: '/test', turn: turn().id });
			assert.ok(await waitFor(() => !view().running && state().turns.length === 2, 10_000));
			assert.deepStrictEqual([hosts.last!.requests[0].skill, hosts.last!.requests[0].pipeline], ['rpcn-test', 'x.yaml']);
		});

		test('NO_VERDICT: a report with no Verdict line: "Verdict unknown" (verdict null); no Test ✓', async () => {
			await built();
			await hostsFor(testScript(null, { report: testReport(null, [], 'draft') }));
			assert.strictEqual(await view().run('/test'), 'done');
			assert.deepStrictEqual(turn().reportPreview, { file: REPORT, verdict: null, status: 'draft', proposedChanges: 0 });
			assert.strictEqual(state().stage.test, false);
			// Undo: the report goes, and its card with it.
			assert.strictEqual(await view().undo(turn().id), 'undone');
			assert.ok(!fs.existsSync(path.join(h.ws, REPORT)));
			assert.strictEqual(turn().reportPreview, null);
		});

		test('story 73 ACTION + ADD: a valid samples@1 file beside the pipeline: the report card offers Add test samples to Test mapping; it adds them to the mapping\'s Test mapping samples; none or an invalid one: not offered', async () => {
			const samples = path.join(h.ws, 'x.samples.json');
			const panelSamples = path.join(h.ws, 'x.mapping-samples.json');
			const PIPE = ['input:', '  stdin: {}', 'pipeline:', '  processors:', '    - label: shape', '      mapping: \'from "./x.shape.blobl"\'', '    - mapping: \'root = this\'', 'output:', '  stdout: {}', ''].join('\n');
			try {
				await built();
				fs.writeFileSync(pipe(), PIPE);
				fs.writeFileSync(path.join(h.ws, 'x.shape.blobl'), 'root = this\n');
				const at1 = JSON.stringify({ format: 'samples@1', pipeline: 'x', mappings: { 'x.shape.blobl': [
					{ name: 'small', input: { a: 1 }, output: { a: 1 } }, { name: 'raw', input: 'hello', deleted: true },
				] } });
				fs.writeFileSync(samples, at1);
				await hostsFor(testScript('pass'));
				assert.strictEqual(await view().run('/test'), 'done', JSON.stringify(state()));
				const t = turn();
				assert.deepStrictEqual(t.actions.map((a) => [a.id, a.label, a.enabled]), [['openReport', 'Open report', true], ['showInTesting', 'Show in Testing view', true], [ADD_TEST_SAMPLES_ACTION, ADD_TEST_SAMPLES_LABEL, true]]);
				assert.strictEqual(ADD_TEST_SAMPLES_LABEL, 'Add test samples to Test mapping');
				assert.ok(!fs.existsSync(panelSamples), 'never added by itself');
				const from = api().outputLines().length;
				await view().receive({ type: 'turnAction', turn: t.id, action: ADD_TEST_SAMPLES_ACTION });
				assert.ok(await waitFor(() => fs.existsSync(panelSamples), 10_000), `the samples were added: ${api().outputLines().slice(from).join('\n')}`);
				assert.deepStrictEqual(JSON.parse(fs.readFileSync(panelSamples, 'utf8')), { version: 1, mappings: [{ label: 'shape', selected: null, samples: [
					{ name: 'small', content: '{\n  "a": 1\n}', meta: {} }, { name: 'raw', content: 'hello', meta: {} },
				] }] }, 'the inline mapping gets none');
				assert.ok(api().outputLines().slice(from).some((l) => l.includes('Added 2 samples to shape')), api().outputLines().slice(from).join('\n'));
				assert.strictEqual(fs.readFileSync(samples, 'utf8'), at1, 'the samples@1 file is never written');

				// Not offered: an invalid samples@1 file, or none.
				for (const content of [JSON.stringify({ format: 'samples@1', pipeline: 'x', mappings: { 'x.shape.blobl': [{ name: 'a', input: 1 }] } }), undefined]) {
					await view().newConversation();
					if (content === undefined) {
						fs.rmSync(samples);
					} else {
						fs.writeFileSync(samples, content);
					}
					await hostsFor(testScript('pass'));
					assert.strictEqual(await view().run('/test'), 'done');
					assert.deepStrictEqual(turn().actions.map((a) => a.id), ['openReport', 'showInTesting'], content ?? 'no file');
				}
			} finally {
				fs.rmSync(samples, { force: true });
				fs.rmSync(panelSamples, { force: true });
				fs.rmSync(path.join(h.ws, 'x.shape.blobl'), { force: true });
			}
		});

		test('LEAK: the key and the home folder in the report\'s status, the reply and the path are masked in every posted message', async () => {
			await built();
			const home = os.homedir();
			await hostsFor(testScript('pass', { report: testReport('pass', [], `ready ${KEY} ${home}/x`) }).map((x) => ('emit' in x && x.emit.type === 'reply' ? reply(`See ${home}/x and ${KEY}.`) : x)));
			assert.strictEqual(await view().run('/test'), 'done');
			const card = turn().reportPreview;
			assert.ok(card && card.status !== null && !card.status.includes(KEY) && card.status.includes('~/x') && card.status.includes(CREDENTIAL_MASK), JSON.stringify(card));
			assert.ok(!turn().reply.includes(KEY) && !turn().reply.includes(home + path.sep), turn().reply);
			const posted = JSON.stringify(view().posted);
			assert.ok(!posted.includes(KEY), 'no key posted');
			assert.ok(!posted.includes(home + path.sep), 'no home path posted');
		});
	});

	suite('write unit tests (epic 9 story 2)', () => {
		const pipe = () => path.join(h.ws, 'x.yaml');
		const testFile = () => path.join(h.ws, 'x_benthos_test.yaml');
		const REPORT = 'x.test-report.md';
		const NOTE = existingTestsText('x_benthos_test.yaml');
		/** A ready note for `x` and its built `x.yaml` on disk (`yaml` false: the note only), and the stage looked up again. */
		const built = async (yaml = true) => {
			fs.writeFileSync(path.join(h.ws, 'x.design.md'), readyNote('x', 'ready', []));
			if (yaml) {
				fs.writeFileSync(pipe(), AUTHOR_PIPELINE);
			}
			await view().refreshStage();
		};
		const hostsFor = async (script: FakeAssistantStep[]) => {
			const hosts = new FakeAssistantHosts(script);
			assistant().setHostFactory(hosts.factory);
			await assistant().setAccessForTest({ key: KEY });
			return hosts;
		};
		const ids = (t: AssistantTurnView) => t.actions.map((a) => a.id);

		teardown(async () => {
			await vscode.commands.executeCommand('workbench.action.closeAllEditors');
			await waitFor(() => api().graphPanels.size === 0, 10_000);
		});

		test('COMMAND (no pipeline): /unittests, alone or with text, says /test\'s hint and runs nothing', async () => {
			const hosts = await hostsFor(testScript('pass'));
			await view().refreshStage();
			assert.strictEqual(state().testHint, NO_PIPELINE_TEST_HINT);
			assert.strictEqual(state().unitTestsNote, null);
			assert.strictEqual(await view().run('/unittests'), 'disabled');
			assert.strictEqual(await view().run('/unittests with three orders'), 'disabled');
			assert.strictEqual(hosts.made.length, 0);
			assert.deepStrictEqual(state().turns, []);
		});

		test('COMMAND, NEW_FILE, CARD_NONE, SHOW: /unittests runs rpcn-test on x.yaml asking for its unit tests; the file written; the card\'s line; Show in Testing view runs it; gone: not shown', async () => {
			await built();
			assert.strictEqual(state().unitTestsNote, null, 'no test file yet');
			const hosts = await hostsFor(testScript('pass', { testCases: UNIT_CASES, unitTests: '3 passed, 0 failed' }));
			assert.strictEqual(await view().run('/unittests'), 'done', JSON.stringify(state()));
			const request = hosts.last!.requests[0];
			assert.deepStrictEqual([request.skill, request.pipeline, request.prompt, request.unitTests], ['rpcn-test', 'x.yaml', '', true]);
			assert.strictEqual(promptFor(request).includes('Write and run the `rpk connect test` unit tests of the pipeline `x.yaml`'), true, promptFor(request));
			const t = turn();
			assert.deepStrictEqual([t.command, t.skill, t.text, t.outcome, t.testFileNote], ['unittests', 'rpcn-test', '/unittests', 'done', undefined]);
			assert.deepStrictEqual(t.reportPreview, { file: REPORT, verdict: 'pass', status: 'ready', proposedChanges: 0, unitTests: 'Unit tests: 3 passed, 0 failed · x_benthos_test.yaml' });
			assert.deepStrictEqual(t.files.map((f) => [f.path, f.created]), [['x_benthos_test.yaml', true], [REPORT, true]]);
			assert.strictEqual(fs.readFileSync(testFile(), 'utf8'), UNIT_CASES);
			assert.deepStrictEqual(ids(t), ['openReport', SHOW_IN_TESTING_ACTION], 'no Write unit tests on its own turn');
			assert.deepStrictEqual(cards, [], 'no approval card');
			assert.ok(api().outputLines().some((l) => l.includes('a unittests run started (rpcn-test')), 'the log line names the skill');
			assert.strictEqual(fs.readFileSync(pipe(), 'utf8'), AUTHOR_PIPELINE, 'the pipeline is never changed');
			// SHOW: the Testing view runs the file (never by itself before).
			assert.strictEqual(api().pipelineTests.resultOf(vscode.Uri.file(testFile()), 2), undefined, 'not run by itself');
			await withTestingBinary(async () => assertShownInTesting(t.id, testFile()));
			// The file gone: no Show in Testing view.
			fs.rmSync(testFile());
			assert.deepStrictEqual(ids(turn()), ['openReport']);
			// With text after it: the prompt is that text, the pipeline still named.
			await view().newConversation();
			const second = await hostsFor(testScript('pass'));
			assert.strictEqual(await view().run('/unittests  with three orders'), 'done');
			assert.deepStrictEqual([second.last!.requests[0].prompt, second.last!.requests[0].pipeline, second.last!.requests[0].unitTests], ['with three orders', 'x.yaml', true]);
		});

		test('EXISTING: with x_benthos_test.yaml there, /unittests says rpcn-test only runs it and still runs; the turn says so; the file unchanged; /test says nothing of it', async () => {
			await built();
			fs.writeFileSync(testFile(), UNIT_CASES);
			await view().refreshStage();
			assert.strictEqual(NOTE, 'x_benthos_test.yaml exists: rpcn-test only runs it and adds no cases');
			assert.deepStrictEqual([state().testHint, state().unitTestsNote], [null, NOTE]);
			await hostsFor(testScript('pass', { testCases: null, unitTests: '3 passed, 0 failed' }));
			const from = api().outputLines().length;
			assert.strictEqual(await view().run('/unittests'), 'done', JSON.stringify(state()));
			const t = turn();
			assert.strictEqual(t.testFileNote, NOTE);
			assert.strictEqual(t.reportPreview?.unitTests, 'Unit tests: 3 passed, 0 failed · x_benthos_test.yaml');
			assert.deepStrictEqual(t.files.map((f) => f.path), [REPORT], 'the test file is no row');
			assert.strictEqual(fs.readFileSync(testFile(), 'utf8'), UNIT_CASES, 'unchanged');
			assert.ok(api().outputLines().slice(from).includes(`Assistant: ${NOTE}.`), api().outputLines().slice(from).join('\n'));
			assert.deepStrictEqual(ids(t), ['openReport', SHOW_IN_TESTING_ACTION]);
			await hostsFor(testScript('pass', { testCases: null }));
			assert.strictEqual(await view().run('/test'), 'done');
			assert.strictEqual(turn().testFileNote, undefined, 'a /test turn says nothing of it');
		});

		test('BUILD_BUTTON: a clean build offers Write unit tests beside Test the pipeline; with a test file it says rpcn-test only runs it; it runs /unittests on that pipeline; lint failing: not shown', async () => {
			await built(false);
			const hosts = await hostsFor(authorScript({ workspace: h.ws }));
			assert.strictEqual(await view().run('/build'), 'done', JSON.stringify(state()));
			const build = turn();
			assert.deepStrictEqual(build.actions.filter((a) => a.id === 'testPipeline' || a.id === WRITE_UNIT_TESTS_ACTION),
				[{ id: 'testPipeline', label: 'Test the pipeline', enabled: true, hint: null }, { id: WRITE_UNIT_TESTS_ACTION, label: WRITE_UNIT_TESTS_LABEL, enabled: true, hint: null }]);
			fs.writeFileSync(testFile(), UNIT_CASES);
			assert.deepStrictEqual(turn().actions.find((a) => a.id === WRITE_UNIT_TESTS_ACTION), { id: WRITE_UNIT_TESTS_ACTION, label: WRITE_UNIT_TESTS_LABEL, enabled: true, hint: NOTE });
			// The pipeline gone: both off, with /test's hint.
			fs.renameSync(pipe(), `${pipe()}.away`);
			assert.deepStrictEqual(turn().actions.filter((a) => a.id === 'testPipeline' || a.id === WRITE_UNIT_TESTS_ACTION).map((a) => [a.id, a.enabled, a.hint]),
				[['testPipeline', false, NO_PIPELINE_TEST_HINT], [WRITE_UNIT_TESTS_ACTION, false, NO_PIPELINE_TEST_HINT]]);
			fs.renameSync(`${pipe()}.away`, pipe());
			fs.rmSync(testFile());
			hosts.script = testScript('pass', { unitTests: '0 passed, 0 failed' });
			await view().receive({ type: 'turnAction', turn: build.id, action: WRITE_UNIT_TESTS_ACTION });
			assert.ok(await waitFor(() => !view().running && state().turns.length === 2, 10_000), JSON.stringify(state().turns.map((x) => x.command)));
			const request = hosts.last!.requests[0];
			assert.deepStrictEqual([request.skill, request.pipeline, request.unitTests], ['rpcn-test', 'x.yaml', true]);
			assert.strictEqual(request.sessionId, view().conversationSession, 'it resumes the conversation\'s session');
			assert.deepStrictEqual([turn().command, turn().text], ['unittests', '/unittests']);
			// Lint failing: no Write unit tests.
			await view().newConversation();
			resetWorkspace();
			await built(false);
			hosts.script = authorScript({ workspace: h.ws, rounds: [1, 1] });
			assert.strictEqual(await view().run('/build'), 'done');
			assert.deepStrictEqual(ids(turn()), ['openNote']);
		});

		test('START_CHIP: an attached pipeline offers Write unit tests beside Test it and Change it…; it runs /unittests on it; with a test file it says rpcn-test only runs it', async () => {
			const own = path.join(h.ws, 'flows', 'a.yaml');
			fs.mkdirSync(path.dirname(own), { recursive: true });
			fs.writeFileSync(own, HAND_WRITTEN_PIPELINE);
			const hosts = await hostsFor(testScript('pass', { pipeline: 'a', dir: 'flows', testCases: null }));
			assert.strictEqual(await view().askAbout(vscode.Uri.file(own)), 'attached');
			assert.deepStrictEqual(state().startChips.slice(-3).map((c) => [c.label, c.enabled, c.hint]), [['Change it…', true, null], ['Test it', true, null], ['Write unit tests', true, null]]);
			fs.writeFileSync(path.join(h.ws, 'flows', 'a_benthos_test.yaml'), UNIT_CASES);
			const note = existingTestsText('a_benthos_test.yaml');
			assert.deepStrictEqual(state().startChips.at(-1), { id: 'unittests', label: 'Write unit tests', enabled: true, hint: note });
			await view().refreshStage();
			assert.strictEqual(state().unitTestsNote, note);
			assert.strictEqual(await view().startChip('unittests'), 'done', JSON.stringify(state()));
			const request = hosts.last!.requests[0];
			assert.deepStrictEqual([request.skill, request.pipeline, request.unitTests], ['rpcn-test', 'flows/a.yaml', true]);
			assert.deepStrictEqual([turn().command, turn().text, turn().testFileNote], ['unittests', '/unittests', note]);
			assert.deepStrictEqual(state().startChips, [], 'the start chips go once a run started');
		});

		test('CHANGE_CHIP: an ended /change turn offers Write unit tests beside /test; it runs /unittests on the changed pipeline', async () => {
			const own = path.join(h.ws, 'flows', 'p.yaml');
			fs.mkdirSync(path.dirname(own), { recursive: true });
			fs.writeFileSync(own, CHANGE_PIPELINE);
			const hosts = await hostsFor(changeScript({ dir: 'flows', workspace: h.ws }));
			await view().askAbout(vscode.Uri.file(own));
			h.approveWith = () => 'once';
			assert.strictEqual(await view().run('/change drop test orders'), 'done', JSON.stringify(state()));
			const change = turn();
			assert.deepStrictEqual(change.chips.map((c) => [c.label, c.command, c.enabled, c.hint]), [['/test', 'test', true, null], [WRITE_UNIT_TESTS_LABEL, 'unittests', true, null]]);
			hosts.script = testScript('pass', { pipeline: 'p', dir: 'flows' });
			await view().receive({ type: 'runRequested', command: 'unittests', request: '/unittests', turn: change.id });
			assert.ok(await waitFor(() => !view().running && state().turns.length === 2, 10_000), JSON.stringify(state().turns.map((x) => x.command)));
			assert.deepStrictEqual([hosts.last!.requests[0].skill, hosts.last!.requests[0].pipeline, hosts.last!.requests[0].unitTests], ['rpcn-test', 'flows/p.yaml', true]);
			assert.strictEqual(turn().command, 'unittests');
		});

		test('CARD_OFFER, NOT_RUN, CARD_NONE: a /test report with "Unit tests: not run" and no test file offers Write unit tests; once the file is there it goes; a report with counts: the line, no offer', async () => {
			await built();
			const hosts = await hostsFor(testScript('pass', { testCases: null, unitTests: 'not run' }));
			assert.strictEqual(await view().run('/test'), 'done', JSON.stringify(state()));
			const tested = turn();
			assert.strictEqual(tested.reportPreview?.unitTests, unitTestsText('not run'));
			assert.strictEqual(tested.reportPreview?.unitTests, 'Unit tests: not run');
			assert.deepStrictEqual(tested.actions, [{ id: 'openReport', label: 'Open report', enabled: true, hint: null }, { id: WRITE_UNIT_TESTS_ACTION, label: WRITE_UNIT_TESTS_LABEL, enabled: true, hint: null }]);
			hosts.script = testScript('pass', { testCases: UNIT_CASES, unitTests: '3 passed, 0 failed' });
			await view().receive({ type: 'turnAction', turn: tested.id, action: WRITE_UNIT_TESTS_ACTION });
			assert.ok(await waitFor(() => !view().running && state().turns.length === 2, 10_000), JSON.stringify(state().turns.map((x) => x.command)));
			assert.deepStrictEqual([hosts.last!.requests[0].pipeline, hosts.last!.requests[0].unitTests, turn().command], ['x.yaml', true, 'unittests']);
			assert.deepStrictEqual(ids(state().turns[0]), ['openReport', SHOW_IN_TESTING_ACTION], 'the file is there now: no offer, Show in Testing view');
			// NOT_RUN on a /unittests turn: the line, no offer.
			await view().newConversation();
			resetWorkspace();
			await built();
			hosts.script = testScript('pass', { testCases: null, unitTests: 'not run' });
			assert.strictEqual(await view().run('/unittests'), 'done');
			assert.strictEqual(turn().reportPreview?.unitTests, 'Unit tests: not run');
			assert.deepStrictEqual(ids(turn()), ['openReport']);
			// CARD_NONE: counts on a /test turn.
			hosts.script = testScript('fail', { unitTests: '2 passed, 1 failed' });
			assert.strictEqual(await view().run('/test'), 'done');
			assert.strictEqual(turn().reportPreview?.unitTests, 'Unit tests: 2 passed, 1 failed · x_benthos_test.yaml');
			// Story 72: a failed report also offers Fix from the report (off here: its fake sha256 is not current).
			assert.deepStrictEqual(ids(turn()), ['openReport', FIX_FROM_REPORT_ACTION, SHOW_IN_TESTING_ACTION]);
		});
	});

	suite('fix from the report (story 72)', () => {
		const DIR = 'flows';
		const pipe = () => path.join(h.ws, DIR, 'p.yaml');
		const noteFile = () => path.join(h.ws, DIR, 'p.design.md');
		const reportFile = () => path.join(h.ws, DIR, 'p.test-report.md');
		const REPORT_REL = `${DIR}/p.test-report.md`;
		const sha = (file: string) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
		/** The pipeline on disk (and its note, when `note`), its bytes. */
		const onDisk = (note = false): Buffer => {
			fs.mkdirSync(path.join(h.ws, DIR), { recursive: true });
			fs.writeFileSync(pipe(), CHANGE_PIPELINE);
			if (note) {
				fs.writeFileSync(noteFile(), readyNote('p', 'ready', []));
			}
			return fs.readFileSync(pipe());
		};
		/** A report as rpcn-test writes one, current for the pipeline on disk now (its one input's sha256). */
		const current = (verdict: 'pass' | 'fail' = 'fail', changes: readonly string[] = FAIL_CHANGES) =>
			testReport(verdict, changes, 'ready', 'p').replace('    sha256: 0000', `    sha256: ${sha(pipe())}`);
		const hostsFor = async (script: FakeAssistantStep[]) => {
			const hosts = new FakeAssistantHosts(script);
			assistant().setHostFactory(hosts.factory);
			await assistant().setAccessForTest({ key: KEY });
			return hosts;
		};
		/** A Test turn on the attached pipeline that writes `report`; the turn. */
		const tested = async (hosts: FakeAssistantHosts, report: string): Promise<AssistantTurnView> => {
			hosts.script = testScript('fail', { pipeline: 'p', dir: DIR, report, testCases: null });
			assert.strictEqual(await view().run('/test'), 'done', JSON.stringify(state()));
			return turn();
		};
		const fixAction = (t: AssistantTurnView) => t.actions.find((a) => a.id === FIX_FROM_REPORT_ACTION);
		/** The pick's labels each time it showed. */
		let picked: string[][] = [];
		let originalPick: ReturnType<typeof view>['pickFixItem'];
		/** What the pick answers (its entries in): the first (All N items) by default. */
		let pickWith: (items: FixPickItem[]) => FixPickItem | undefined = (items) => items[0];
		const applied = (hunks: readonly { readonly oldString: string; readonly newString: string }[]) => hunks.reduce((text, h) => text.replace(h.oldString, h.newString), CHANGE_PIPELINE);

		setup(() => {
			picked = [];
			pickWith = (items) => items[0];
			originalPick = view().pickFixItem;
			view().pickFixItem = async (items) => {
				picked.push(items.map((i) => i.label));
				return pickWith(items);
			};
		});
		teardown(async () => {
			view().pickFixItem = originalPick;
			await vscode.commands.executeCommand('workbench.action.closeAllEditors');
			await waitFor(() => api().graphPanels.size === 0, 10_000);
		});

		test('OFFER, PICK_ALL, NOT_APPLIED, LINT_KEEP_UNDO, TEST_AGAIN (fake host): a failed, current report offers Fix from the report; All 2 items: a change run naming the report; one hunk applied, one skipped; Test again reruns rpcn-test only on its click', async () => {
			onDisk();
			const hosts = await hostsFor([]);
			await view().askAbout(vscode.Uri.file(pipe()));
			const report = current();
			const t = await tested(hosts, report);
			// OFFER: on the card, on; the editor's lens too.
			assert.deepStrictEqual(fixAction(t), { id: 'fixFromReport', label: 'Fix from the report', enabled: true, hint: null });
			const doc = await vscode.workspace.openTextDocument(pipe());
			await vscode.window.showTextDocument(doc);
			const fixLens = async () => ((await vscode.commands.executeCommand<vscode.CodeLens[]>('vscode.executeCodeLensProvider', doc.uri)) ?? [])
				.some((l) => l.command?.command === FIX_FROM_REPORT_COMMAND);
			assert.ok(await waitForAsync(fixLens, 30_000), 'the editor offers the fix');
			assert.strictEqual(hosts.made.length, 1, 'nothing more ran by itself');
			// PICK_ALL: the change run; the first hunk applied, the second skipped; the reply lists the item not applied.
			const script = changeScript({ dir: DIR, workspace: h.ws });
			const why = `2. ${FAIL_CHANGES[1]}: not applied (the user skipped its edit).`;
			script.splice(script.findIndex((x) => 'emit' in x && x.emit.type === 'reply'), 1, reply(`1. ${FAIL_CHANGES[0]}: applied.\n${why}`));
			hosts.script = script;
			h.approveWith = (card) => (card.edit?.index === 1 ? 'once' : 'deny');
			await view().receive({ type: 'turnAction', turn: t.id, action: 'fixFromReport' });
			assert.ok(await waitFor(() => !view().running && state().turns.length === 2, 10_000), JSON.stringify(state().turns.map((x) => x.command)));
			assert.deepStrictEqual(picked, [['All 2 items', `1. ${FAIL_CHANGES[0]}`, `2. ${FAIL_CHANGES[1]}`]]);
			const request = hosts.last!.requests[0];
			assert.deepStrictEqual([request.skill, request.mode, request.pipeline, request.report, request.reportItem, request.prompt], ['rpcn-author', 'change', 'flows/p.yaml', REPORT_REL, undefined, '']);
			const prompt = promptFor(request);
			assert.ok(prompt.includes('Apply the test report `flows/p.test-report.md` to the pipeline `flows/p.yaml` (Step 7, interactively).') && prompt.includes('Never edit the report.') && !prompt.includes('Apply only item'), prompt);
			const fix = turn();
			assert.deepStrictEqual([fix.command, fix.skill, fix.text], ['change', 'rpcn-author', fixTurnText(REPORT_REL)]);
			assert.deepStrictEqual(cards.map((c) => [c.edit?.index, c.edit?.file, c.sessionKey]), [[1, 'flows/p.yaml', null], [2, 'flows/p.yaml', null]]);
			assert.strictEqual(fs.readFileSync(pipe(), 'utf8'), applied([CHANGE_HUNKS[0]]), 'only the applied hunk');
			assert.strictEqual(fix.skippedEdits, 1);
			// NOT_APPLIED: listed with its reason.
			assert.ok(fix.reply.includes(why), fix.reply);
			// LINT_KEEP_UNDO: lint on the changed file; its +N/−N; Keep / Undo.
			assert.deepStrictEqual(fix.steps.filter((x) => x.label.startsWith('Lint round')).map((x) => x.label), ['Lint round 1: flows/p.yaml']);
			assert.deepStrictEqual(fix.files.map((f) => [f.path, f.added, f.removed]), [['flows/p.yaml', 1, 0]]);
			assert.strictEqual(fix.review, 'pending');
			assert.strictEqual(fs.readFileSync(reportFile(), 'utf8'), report, 'the report is never written');
			// The report is stale now: the test turn's card says so.
			assert.deepStrictEqual(fixAction(state().turns[0]), { id: 'fixFromReport', label: 'Fix from the report', enabled: false, hint: REPORT_STALE_HINT });
			// TEST_AGAIN: the chip, not run by itself.
			assert.deepStrictEqual(fix.chips[0], { label: TEST_AGAIN_LABEL, command: 'test', enabled: true, hint: null });
			assert.strictEqual(hosts.made.length, 2);
			hosts.script = testScript('pass', { pipeline: 'p', dir: DIR, testCases: null, report: current('pass', []) });
			await view().receive({ type: 'runRequested', command: 'test', request: '/test', turn: fix.id });
			assert.ok(await waitFor(() => !view().running && state().turns.length === 3, 10_000));
			assert.deepStrictEqual([hosts.last!.requests[0].skill, hosts.last!.requests[0].pipeline], ['rpcn-test', 'flows/p.yaml']);
			assert.strictEqual(turn().reportPreview?.verdict, 'pass');
			assert.strictEqual(fixAction(turn()), undefined, 'PASS: nothing new');
			assert.ok(await waitFor(() => state().stage.test, 5_000), 'the Test stage from the new report');
			// And the design links: the new report's data, no fix lens.
			assert.ok(await waitFor(() => api().designLinks.dataFor(pipe())?.test_report.verdict === 'pass' && api().designLinks.dataFor(pipe())?.test_report.pipeline_current === true, 30_000),
				JSON.stringify(api().designLinks.dataFor(pipe())?.test_report));
			assert.strictEqual(await fixLens(), false, 'no fix lens on a pass');
			assert.strictEqual(state().turns[1].review, 'kept', 'the fix kept as the test started');
		});

		test('LENS_PICK, CANCEL, PICK_ONE, DEVIATION, UNDO (fake host): the editor\'s Fix from the report attaches the pipeline and picks; Escape runs nothing; item 2: only its cards, the lead names only it; its Deviations row shown; Undo restores', async () => {
			const before = onDisk(true);
			const noteBefore = fs.readFileSync(noteFile());
			fs.writeFileSync(reportFile(), current());
			const hosts = await hostsFor(changeScript({ dir: DIR, workspace: h.ws, hunks: [CHANGE_HUNKS[1]], note: readyNote('p', 'ready', []), deviation: CHANGE_DEVIATION }));
			// CANCEL: Escape on the pick.
			pickWith = () => undefined;
			assert.strictEqual(await vscode.commands.executeCommand(FIX_FROM_REPORT_COMMAND, vscode.Uri.file(pipe())), 'cancelled');
			assert.strictEqual(view().attached, pipe(), 'Ask RPCN Assistant on the pipeline first');
			assert.strictEqual(picked.length, 1);
			assert.deepStrictEqual([hosts.made.length, state().turns.length], [0, 0], 'nothing ran');
			// PICK_ONE: item 2.
			pickWith = (items) => items[2];
			h.approveWith = () => 'once';
			assert.strictEqual(await vscode.commands.executeCommand(FIX_FROM_REPORT_COMMAND, vscode.Uri.file(pipe())), 'done', JSON.stringify(state()));
			const request = hosts.last!.requests[0];
			assert.deepStrictEqual([request.mode, request.pipeline, request.report, request.reportItem], ['change', 'flows/p.yaml', REPORT_REL, { number: 2, title: FAIL_CHANGES[1] }]);
			assert.ok(promptFor(request).includes(`Apply only item 2 (titled ${JSON.stringify(FAIL_CHANGES[1])}) of its Proposed changes, and leave every other item untouched.`), promptFor(request));
			const t = turn();
			assert.strictEqual(t.text, fixTurnText(REPORT_REL, { number: 2, title: FAIL_CHANGES[1] }));
			assert.deepStrictEqual(cards.map((c) => c.edit?.index), [1], 'only its card');
			assert.strictEqual(fs.readFileSync(pipe(), 'utf8'), applied([CHANGE_HUNKS[1]]));
			// DEVIATION: the row, as in 8.14.
			assert.deepStrictEqual(t.files.map((f) => [f.path, f.deviations]), [['flows/p.yaml', undefined], ['flows/p.design.md', 1]]);
			assert.deepStrictEqual(t.notePreview?.deviations?.map((d) => [d.section, d.what]), [['Outputs', 'drops test orders']]);
			assert.deepStrictEqual(t.chips.map((c) => c.label), [UPDATE_NOTE_LABEL, TEST_AGAIN_LABEL, 'Write unit tests']);
			// UNDO: both files byte-identical.
			assert.strictEqual(await view().undo(t.id), 'undone');
			assert.ok(fs.readFileSync(pipe()).equals(before), 'the pipeline byte-identical');
			assert.ok(fs.readFileSync(noteFile()).equals(noteBefore), 'the note byte-identical');
		});

		test('NONE, STALE, PASS, NOT_FAILED (fake host): Fix off with its reason (no proposed changes, all applied by rpcn-test, changed since tested, a draft), none on a pass; off at the click too, with no pick', async () => {
			onDisk();
			const hosts = await hostsFor([]);
			await view().askAbout(vscode.Uri.file(pipe()));
			const off = (hint: string) => ({ id: 'fixFromReport', label: 'Fix from the report', enabled: false, hint });
			assert.deepStrictEqual(fixAction(await tested(hosts, current('fail', []))), off(NO_PROPOSED_CHANGES_HINT), 'NONE');
			assert.deepStrictEqual(fixAction(await tested(hosts, current('fail', ['Fix the samples (applied by rpcn-test).']))), off(NO_PROPOSED_CHANGES_HINT), 'all applied by rpcn-test');
			assert.deepStrictEqual(fixAction(await tested(hosts, testReport('fail', FAIL_CHANGES, 'ready', 'p'))), off(REPORT_STALE_HINT), 'STALE');
			assert.deepStrictEqual(fixAction(await tested(hosts, current('fail').replace('status: ready', 'status: draft'))), off(NOT_FAILED_REPORT_HINT), 'a draft');
			assert.strictEqual(fixAction(await tested(hosts, current('pass', []))), undefined, 'PASS');
			// A current report, then the pipeline edited: off at the click, no pick, no run.
			const t = await tested(hosts, current());
			assert.strictEqual(fixAction(t)?.enabled, true);
			fs.appendFileSync(pipe(), '# edited\n');
			const runs = hosts.made.length;
			await view().receive({ type: 'turnAction', turn: t.id, action: 'fixFromReport' });
			assert.deepStrictEqual([picked.length, hosts.made.length], [0, runs]);
			assert.strictEqual(await view().fixFromReport(reportFile()), 'disabled');
			assert.ok(api().outputLines().some((l) => l === `Assistant: Fix from the report is off (${REPORT_STALE_HINT}).`));
			// The message says why; the clicked card turned off with its hint.
			assert.ok(infos.includes(fixOffText(REPORT_STALE_HINT)), JSON.stringify(infos));
			assert.deepStrictEqual(fixAction(state().turns.find((x) => x.id === t.id)!), off(REPORT_STALE_HINT));
			assert.ok(REPORT_STALE_HINT.startsWith('The pipeline changed since it was tested: test it again'), REPORT_STALE_HINT);
			// A report that records no inputs: its own reason.
			fs.writeFileSync(pipe(), CHANGE_PIPELINE);
			assert.deepStrictEqual(fixAction(await tested(hosts, testReport('fail', FAIL_CHANGES, 'ready', 'p').replace(/inputs:\n {2}- file: p\.yaml\n {4}sha256: 0000/, 'inputs: []'))), off(NO_REPORT_INPUTS_HINT), 'no inputs');
		});
	});
});
