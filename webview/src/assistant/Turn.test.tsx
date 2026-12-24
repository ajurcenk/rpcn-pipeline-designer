// @vitest-environment happy-dom
// Story 8.12: one turn in option A's order: the user's message with its command highlighted, the rpcn
// header with the skill, the steps, the reply, the file rows, Keep, Undo and Open note, the chips (a
// disabled /build with its hint); Undone after Undo; the stopped line.

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
	existingTestsText, SHOW_IN_TESTING_ACTION, SHOW_IN_TESTING_LABEL, unitTestsText, WRITE_UNIT_TESTS_ACTION, WRITE_UNIT_TESTS_LABEL,
	ADD_TEST_SAMPLES_ACTION, ADD_TEST_SAMPLES_LABEL, FIX_FROM_REPORT_ACTION, FIX_FROM_REPORT_LABEL, NO_PROPOSED_CHANGES_HINT, TEST_AGAIN_LABEL, KEEP_LABEL, lintStillFailsText, OPEN_NOTE_LABEL, OPEN_REPORT_ACTION, OPEN_REPORT_LABEL, proposedChangesText, TEST_PIPELINE_ACTION, TEST_PIPELINE_LABEL, OPEN_PIPELINE_LABEL, SHOW_PROBLEMS_LABEL, UNDO_LABEL, UNDONE_TEXT, type AssistantCommand, type AssistantTurnView, type AssistantWebviewMessage,
} from '../../../src/shared/assistantProtocol';
import { CopyContext } from './CopyButton';
import { COPY_REPLY_LABEL, SETTLE_ARM_MS, splitCommand, Turn, TURN_MODEL_TITLE } from './Turn';

let host: HTMLDivElement;
let root: Root;
let posted: AssistantWebviewMessage[];
let inserted: AssistantCommand[];

const DONE_TURN: AssistantTurnView = {
	id: 't1', command: 'design', text: '/design orders to an API', skill: 'rpcn-design', model: 'claude-sonnet-4-6',
	steps: [{ id: 's1', label: 'Running the rpcn-design skill', mark: 'ok', result: '' }],
	reply: 'The note is **ready**.',
	files: [{ path: 'orders.design.md', added: 12, removed: 0, created: true, tooLarge: false, viewable: true }],
	review: 'pending', note: { file: 'orders.design.md', status: 'ready' }, notePreview: null,
	actions: [{ id: 'openNote', label: OPEN_NOTE_LABEL, enabled: true, hint: null }],
	chips: [
		{ label: '/build', command: 'build', enabled: false, hint: 'A blocking decision is open: answer it first' },
		{ label: '/test', command: 'test', enabled: false, hint: 'Build the pipeline first (/build)' },
	],
	outcome: 'done', notice: null, elapsedMs: 65_000, waitingMs: 500, approvals: [], lintRounds: 0, lintFailing: null, reportPreview: null,
};
const render = async (turn: AssistantTurnView, latest = true) => {
	await act(async () => {
		root.render(
			<CopyContext.Provider value={(text) => posted.push({ type: 'copyText', text })}>
				<Turn turn={turn} latest={latest} error={null} post={(m) => posted.push(m)} insert={(c) => inserted.push(c)} />
			</CopyContext.Provider>,
		);
	});
};
const button = (text: string) => [...host.querySelectorAll('button')].find((b) => b.textContent === text) as HTMLButtonElement | undefined;
const click = async (el: Element) => {
	await act(async () => (el as HTMLElement).click());
};

beforeEach(() => {
	posted = [];
	inserted = [];
	host = document.createElement('div');
	document.body.appendChild(host);
	root = createRoot(host);
});
afterEach(() => {
	act(() => root.unmount());
	host.remove();
});

describe('Turn', () => {
	it('HAPPY_DESIGN: the parts in order; "You" with its avatar; the command highlighted; the header\'s badge names the skill', async () => {
		await render(DONE_TURN);
		expect(host.querySelector('.rpcn-assistant-who')?.textContent).toBe('YouYou');
		expect(host.querySelector('.rpcn-assistant-avatar')?.getAttribute('aria-hidden')).toBe('true');
		expect(host.querySelector('.rpcn-assistant-command')?.textContent).toBe('/design');
		expect(host.querySelector('.rpcn-assistant-user')?.textContent).toBe('/design orders to an API');
		expect(host.querySelector('.rpcn-assistant-rpcn-header .rpcn-assistant-badge svg')).not.toBeNull();
		expect(host.querySelector('.rpcn-assistant-rpcn-header')?.textContent).toBe('rpcn· rpcn-design· claude-sonnet-4-6');
		// The note's file row shows its status badge.
		expect(host.querySelector('.rpcn-assistant-file .rpcn-assistant-status-ready')?.textContent).toBe('ready');
		const order = ['.rpcn-assistant-fold', '.rpcn-assistant-reply', '.rpcn-assistant-files', '.rpcn-assistant-actions', '.rpcn-assistant-chips']
			.map((sel) => host.querySelector(sel)!);
		for (let i = 1; i < order.length; i++) {
			expect(order[i - 1].compareDocumentPosition(order[i]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
		}
		expect(host.querySelector('.rpcn-assistant-reply strong')?.textContent).toBe('ready');
	});

	it('Keep, Undo, Open note and the file row post their messages; a disabled chip shows its hint', async () => {
		vi.useFakeTimers();
		try {
			await render(DONE_TURN);
			await act(async () => vi.advanceTimersByTime(SETTLE_ARM_MS));
		} finally {
			vi.useRealTimers();
		}
		await click(button(KEEP_LABEL)!);
		await click(button(UNDO_LABEL)!);
		await click(button(OPEN_NOTE_LABEL)!);
		await click(host.querySelector('.rpcn-assistant-file-open')!);
		expect(posted).toEqual([
			{ type: 'keepTurn', turn: 't1' }, { type: 'undoTurn', turn: 't1' }, { type: 'turnAction', turn: 't1', action: 'openNote' },
			{ type: 'openFileDiff', turn: 't1', path: 'orders.design.md' },
		]);
		const chip = button('/build')!;
		expect(chip.disabled).toBe(true);
		expect(chip.title).toBe('A blocking decision is open: answer it first');
		await click(chip);
		expect(posted.length).toBe(4);
		// Story 8.7: an enabled /build chip sends /build (story 9: /test too, for that turn); a disabled one does nothing.
		await render({ ...DONE_TURN, chips: [{ ...DONE_TURN.chips[0], enabled: true, hint: null }, { ...DONE_TURN.chips[1], enabled: true, hint: null }] });
		await click(button('/build')!);
		expect(posted.at(-1)).toEqual({ type: 'runRequested', command: 'build', request: '/build', turn: 't1' });
		await click(button('/test')!);
		expect(posted.at(-1)).toEqual({ type: 'runRequested', command: 'test', request: '/test', turn: 't1' });
		const before = posted.length;
		await render(DONE_TURN);
		expect(button('/test')!.disabled).toBe(true);
		expect(button('/test')!.title).toBe('Build the pipeline first (/build)');
		await click(button('/test')!);
		expect([posted.length, inserted]).toEqual([before, []]);
	});

	it('KEEP: no buttons, the rows still open their diff (story 6) until their copy goes; UNDO: "Undone", rows as text; while running: no Keep, Undo or chips', async () => {
		await render({ ...DONE_TURN, review: 'kept' });
		expect(button(KEEP_LABEL)).toBeUndefined();
		expect(button(UNDO_LABEL)).toBeUndefined();
		expect(host.querySelector('.rpcn-assistant-file-open')).not.toBeNull();
		await render({ ...DONE_TURN, review: 'kept', files: DONE_TURN.files.map((f) => ({ ...f, viewable: false })) });
		expect(host.querySelector('.rpcn-assistant-file-open')).toBeNull();
		expect(host.querySelector('.rpcn-assistant-file-text')).not.toBeNull();
		await render({ ...DONE_TURN, review: 'undone', actions: [], chips: [] });
		expect(host.querySelector('.rpcn-assistant-file-open')).toBeNull();
		expect(host.querySelector('.rpcn-assistant-undone')?.textContent).toBe(UNDONE_TEXT);
		expect(button(UNDO_LABEL)).toBeUndefined();
		await render({ ...DONE_TURN, outcome: 'running', review: 'none' });
		expect(button(KEEP_LABEL)).toBeUndefined();
		expect(button('/build')).toBeUndefined();
	});

	it('stopped: the muted line; an undo error: an alert; a reply link posts openLink', async () => {
		await render({ ...DONE_TURN, outcome: 'stopped', reply: 'See [docs](https://x.example)', notice: 'Could not undo a.yaml (EACCES).' });
		expect(host.querySelector('.rpcn-assistant-stopped')?.textContent).toBe('Stopped after 1m 5s. Nothing more was written.');
		expect(host.querySelector('[role="alert"]')?.textContent).toBe('Could not undo a.yaml (EACCES).');
		await click(host.querySelector('.rpcn-assistant-link')!);
		expect(posted.at(-1)).toEqual({ type: 'openLink', href: 'https://x.example' });
	});

	it('manual check 1: Keep and Undo take no click until they have shown for a moment (no stray settle as the run ends)', async () => {
		vi.useFakeTimers();
		try {
			await render({ ...DONE_TURN, outcome: 'running', review: 'none' });
			await render(DONE_TURN);
			await click(button(KEEP_LABEL)!);
			await click(button(UNDO_LABEL)!);
			expect(posted).toEqual([]);
			expect(button(KEEP_LABEL)!.getAttribute('aria-disabled')).toBe('true');
			await act(async () => vi.advanceTimersByTime(SETTLE_ARM_MS));
			expect(button(KEEP_LABEL)!.getAttribute('aria-disabled')).toBeNull();
			await click(button(KEEP_LABEL)!);
			expect(posted).toEqual([{ type: 'keepTurn', turn: 't1' }]);
		} finally {
			vi.useRealTimers();
		}
	});

	it('manual check 3: Copy reply copies the reply\'s Markdown source, then says Copied for a moment', async () => {
		vi.useFakeTimers();
		try {
			await render(DONE_TURN);
			const copy = host.querySelector(`button[aria-label="${COPY_REPLY_LABEL}"]`) as HTMLButtonElement;
			expect(copy.title).toBe(COPY_REPLY_LABEL);
			await click(copy);
			expect(posted).toEqual([{ type: 'copyText', text: 'The note is **ready**.' }]);
			expect(copy.getAttribute('aria-label')).toBe('Copied');
			expect(copy.textContent).toBe('Copied');
			await act(async () => vi.advanceTimersByTime(2000));
			expect(copy.getAttribute('aria-label')).toBe(COPY_REPLY_LABEL);
		} finally {
			vi.useRealTimers();
		}
	});

	it('manual check (8.3): the header names the model after the skill, muted, with its title; the clock after it while running', async () => {
		await render({ ...DONE_TURN, outcome: 'running', review: 'none', elapsedMs: 66_000 });
		const header = host.querySelector('.rpcn-assistant-rpcn-header')!;
		expect(header.textContent).toBe('rpcn· rpcn-design· claude-sonnet-4-6· 1:06');
		const model = header.querySelector('.rpcn-assistant-rpcn-model') as HTMLElement;
		expect(model.textContent).toBe('· claude-sonnet-4-6');
		expect(model.title).toBe(TURN_MODEL_TITLE);
		expect(TURN_MODEL_TITLE).toBe('Model used for this request');
		expect([...header.children].map((c) => c.className).slice(-3)).toEqual(['rpcn-assistant-rpcn-skill', 'rpcn-assistant-rpcn-model', 'rpcn-assistant-clock']);
		await render(DONE_TURN);
		expect(host.querySelector('.rpcn-assistant-rpcn-header')?.textContent).toBe('rpcn· rpcn-design· claude-sonnet-4-6');
	});

	it('manual check 4: a running turn\'s header clock ticks each second from the posted time; an ended one shows the total in its summary', async () => {
		vi.useFakeTimers();
		try {
			await render({ ...DONE_TURN, outcome: 'running', review: 'none', elapsedMs: 41_500 });
			const clock = () => host.querySelector('.rpcn-assistant-rpcn-header .rpcn-assistant-clock')?.textContent;
			expect(clock()).toBe('· 0:41');
			await act(async () => vi.advanceTimersByTime(1000));
			expect(clock()).toBe('· 0:42');
			await act(async () => vi.advanceTimersByTime(60_000));
			expect(clock()).toBe('· 1:42');
			// A new post resets the base.
			await render({ ...DONE_TURN, outcome: 'running', review: 'none', elapsedMs: 5_000 });
			expect(clock()).toBe('· 0:05');
		} finally {
			vi.useRealTimers();
		}
		await render(DONE_TURN);
		expect(host.querySelector('.rpcn-assistant-clock')).toBeNull();
		expect(host.querySelector('.rpcn-assistant-fold-line')?.textContent).toBe('▸ 1 step · 1m 5s');
		await render({ ...DONE_TURN, outcome: 'error' });
		expect(host.querySelector('.rpcn-assistant-time')?.textContent).toBe('Failed after 1m 5s.');
	});

	it('story 8.7 LINT_FAILS: an ended Author turn still failing shows the line with its first error, then Open pipeline and Show problems', async () => {
		const author: AssistantTurnView = {
			...DONE_TURN, command: 'build', text: '/build', skill: 'rpcn-author', chips: [], lintRounds: 4, lintFailing: 'x.yaml(3,1) field foo not recognised',
			actions: [{ id: 'openNote', label: OPEN_NOTE_LABEL, enabled: true, hint: null }, { id: 'openPipeline', label: OPEN_PIPELINE_LABEL, enabled: true, hint: null }, { id: 'showProblems', label: SHOW_PROBLEMS_LABEL, enabled: true, hint: null }],
		};
		await render(author);
		expect(host.querySelector('.rpcn-assistant-lint-failing')?.textContent).toBe('Lint still fails after 3 revisions: x.yaml(3,1) field foo not recognised');
		expect(host.querySelector('.rpcn-assistant-rpcn-header')?.textContent).toBe('rpcn· rpcn-author· claude-sonnet-4-6');
		await click(button(OPEN_PIPELINE_LABEL)!);
		await click(button(SHOW_PROBLEMS_LABEL)!);
		expect(posted).toEqual([{ type: 'turnAction', turn: 't1', action: 'openPipeline' }, { type: 'turnAction', turn: 't1', action: 'showProblems' }]);
		expect(lintStillFailsText('')).toBe('Lint still fails after 3 revisions.');
		// LINT_FIX: not failing: no line.
		await render({ ...author, lintRounds: 2, lintFailing: null });
		expect(host.querySelector('.rpcn-assistant-lint-failing')).toBeNull();
		// Running: no line yet.
		await render({ ...author, outcome: 'running', review: 'none' });
		expect(host.querySelector('.rpcn-assistant-lint-failing')).toBeNull();
	});

	it('story 9 ACTION: a clean build turn\'s Test the pipeline posts its action', async () => {
		await render({
			...DONE_TURN, command: 'build', text: '/build', skill: 'rpcn-author', chips: [], lintRounds: 1,
			actions: [{ id: 'openNote', label: OPEN_NOTE_LABEL, enabled: true, hint: null }, { id: TEST_PIPELINE_ACTION, label: TEST_PIPELINE_LABEL, enabled: true, hint: null }],
		});
		await click(button(TEST_PIPELINE_LABEL)!);
		expect(posted).toEqual([{ type: 'turnAction', turn: 't1', action: 'testPipeline' }]);
	});

	it('story 9 PASS, FAIL, NO_VERDICT: a test turn\'s report card: the file opens the report; the verdict badge; the count; on a fail, Fix from the report (story 72)', async () => {
		const tested: AssistantTurnView = {
			...DONE_TURN, command: 'test', text: '/test', skill: 'rpcn-test', chips: [], note: null, notePreview: null,
			files: [{ path: 'x.test-report.md', added: 20, removed: 0, created: true, tooLarge: false, viewable: true }],
			actions: [{ id: OPEN_REPORT_ACTION, label: OPEN_REPORT_LABEL, enabled: true, hint: null }],
			reportPreview: { file: 'x.test-report.md', verdict: 'pass', status: 'ready', proposedChanges: 0 },
		};
		await render(tested);
		const card = host.querySelector('.rpcn-assistant-report-card')!;
		expect(card.getAttribute('aria-label')).toBe('Test report x.test-report.md');
		expect(card.querySelector('.rpcn-assistant-verdict')?.textContent).toBe('pass');
		expect(card.querySelector('.rpcn-assistant-verdict-pass')).not.toBeNull();
		expect(card.querySelector('.rpcn-assistant-report-status')?.textContent).toBe('ready');
		expect(card.querySelector('.rpcn-assistant-report-changes')?.textContent).toBe('No changes proposed');
		expect(card.querySelector('.rpcn-assistant-report-apply')).toBeNull();
		await click(card.querySelector('.rpcn-assistant-note-card-file')!);
		await click(button(OPEN_REPORT_LABEL)!);
		expect(posted).toEqual([{ type: 'turnAction', turn: 't1', action: 'openReport' }, { type: 'turnAction', turn: 't1', action: 'openReport' }]);
		// The card sits under the reply, before the file rows.
		const order = ['.rpcn-assistant-reply', '.rpcn-assistant-report-card', '.rpcn-assistant-files'].map((sel) => host.querySelector(sel));
		expect(order.every((el, i) => i === 0 || (order[i - 1]!.compareDocumentPosition(el!) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0)).toBe(true);
		await render({
			...tested, reportPreview: { file: 'x.test-report.md', verdict: 'fail', status: 'ready', proposedChanges: 2 },
			actions: [...tested.actions, { id: FIX_FROM_REPORT_ACTION, label: FIX_FROM_REPORT_LABEL, enabled: true, hint: null }],
		});
		expect(host.querySelector('.rpcn-assistant-verdict-fail')?.textContent).toBe('fail');
		expect(host.querySelector('.rpcn-assistant-report-changes')?.textContent).toBe('2 proposed changes in the report');
		expect(host.querySelector('.rpcn-assistant-report-apply')?.textContent).toBe(FIX_FROM_REPORT_LABEL);
		expect(FIX_FROM_REPORT_LABEL).toBe('Fix from the report');
		expect(proposedChangesText(1)).toBe('1 proposed change in the report');
		await render({ ...tested, reportPreview: { file: 'x.test-report.md', verdict: null, status: null, proposedChanges: 0 } });
		expect(host.querySelector('.rpcn-assistant-verdict-unknown')?.textContent).toBe('Verdict unknown');
		expect(host.querySelector('.rpcn-assistant-report-status')).toBeNull();
		// No diff-apply button anywhere on the card.
		expect([...host.querySelectorAll('.rpcn-assistant-report-card button')].map((b) => b.textContent)).toEqual(['x.test-report.md']);
	});

	it('story 72 OFFER, NONE, STALE: the report card\'s Fix from the report posts its action (on the card, not with the other buttons); off: its hint as tooltip and line, no post', async () => {
		const failed: AssistantTurnView = {
			...DONE_TURN, command: 'test', text: '/test', skill: 'rpcn-test', chips: [], note: null, notePreview: null,
			actions: [{ id: OPEN_REPORT_ACTION, label: OPEN_REPORT_LABEL, enabled: true, hint: null }, { id: FIX_FROM_REPORT_ACTION, label: FIX_FROM_REPORT_LABEL, enabled: true, hint: null }],
			reportPreview: { file: 'x.test-report.md', verdict: 'fail', status: 'ready', proposedChanges: 2 },
		};
		await render(failed);
		const fix = host.querySelector<HTMLButtonElement>('.rpcn-assistant-report-card .rpcn-assistant-report-fix')!;
		expect(fix.textContent).toBe(FIX_FROM_REPORT_LABEL);
		expect([...host.querySelectorAll('.rpcn-assistant-actions button')].map((b) => b.textContent)).toEqual([KEEP_LABEL, UNDO_LABEL, OPEN_REPORT_LABEL]);
		await click(fix);
		expect(posted).toEqual([{ type: 'turnAction', turn: 't1', action: 'fixFromReport' }]);
		await render({ ...failed, reportPreview: { ...failed.reportPreview!, proposedChanges: 0 }, actions: [failed.actions[0], { ...failed.actions[1], enabled: false, hint: NO_PROPOSED_CHANGES_HINT }] });
		const off = host.querySelector<HTMLButtonElement>('.rpcn-assistant-report-fix')!;
		expect([off.disabled, off.title]).toEqual([true, NO_PROPOSED_CHANGES_HINT]);
		expect(host.querySelector('.rpcn-assistant-report-fix-hint')?.textContent).toBe(NO_PROPOSED_CHANGES_HINT);
		await click(off);
		expect(posted).toHaveLength(1);
	});

	it('story 72 TEST_AGAIN: a fix\'s change turn\'s Test again chip sends /test at once for that turn', async () => {
		await render({
			...DONE_TURN, command: 'change', text: 'Fix from the report x.test-report.md: all items', skill: 'rpcn-author', actions: [], review: 'kept',
			chips: [{ label: TEST_AGAIN_LABEL, command: 'test', enabled: true, hint: null }],
		});
		expect(TEST_AGAIN_LABEL).toBe('Test again');
		await click(button(TEST_AGAIN_LABEL)!);
		expect(posted).toEqual([{ type: 'runRequested', command: 'test', request: '/test', turn: 't1' }]);
	});

	it('story 73: the report card\'s Add test samples to Test mapping posts its action', async () => {
		await render({
			...DONE_TURN, command: 'test', text: '/test', skill: 'rpcn-test', chips: [], note: null, notePreview: null,
			actions: [{ id: OPEN_REPORT_ACTION, label: OPEN_REPORT_LABEL, enabled: true, hint: null }, { id: ADD_TEST_SAMPLES_ACTION, label: ADD_TEST_SAMPLES_LABEL, enabled: true, hint: null }],
			reportPreview: { file: 'x.test-report.md', verdict: 'pass', status: 'ready', proposedChanges: 0 },
		});
		expect(ADD_TEST_SAMPLES_LABEL).toBe('Add test samples to Test mapping');
		await click(button(ADD_TEST_SAMPLES_LABEL)!);
		expect(posted).toEqual([{ type: 'turnAction', turn: 't1', action: 'addTestSamples' }]);
	});

	it('epic 9 story 2 BUILD_BUTTON: a clean build turn\'s Write unit tests beside Test the pipeline posts its action; with a test file, its hint is its tooltip, still on', async () => {
		const note = existingTestsText('x_benthos_test.yaml');
		await render({
			...DONE_TURN, command: 'build', text: '/build', skill: 'rpcn-author', chips: [], lintRounds: 1,
			actions: [{ id: TEST_PIPELINE_ACTION, label: TEST_PIPELINE_LABEL, enabled: true, hint: null }, { id: WRITE_UNIT_TESTS_ACTION, label: WRITE_UNIT_TESTS_LABEL, enabled: true, hint: note }],
		});
		expect([...host.querySelectorAll('.rpcn-assistant-actions button')].map((b) => b.textContent).slice(-2)).toEqual([TEST_PIPELINE_LABEL, 'Write unit tests']);
		expect(button(WRITE_UNIT_TESTS_LABEL)?.title).toBe(note);
		expect(button(WRITE_UNIT_TESTS_LABEL)?.disabled).toBe(false);
		await click(button(WRITE_UNIT_TESTS_LABEL)!);
		expect(posted).toEqual([{ type: 'turnAction', turn: 't1', action: 'writeUnitTests' }]);
	});

	it('epic 9 story 2 CHANGE_CHIP: an ended /change turn\'s Write unit tests chip sends /unittests at once for that turn; off: nothing', async () => {
		const changed: AssistantTurnView = {
			...DONE_TURN, command: 'change', text: '/change drop test orders', skill: 'rpcn-author', actions: [], review: 'kept',
			chips: [{ label: '/test', command: 'test', enabled: true, hint: null }, { label: WRITE_UNIT_TESTS_LABEL, command: 'unittests', enabled: true, hint: null }],
		};
		await render(changed);
		expect([...host.querySelectorAll('.rpcn-assistant-chips button')].map((b) => b.textContent)).toEqual(['/test', 'Write unit tests']);
		await click(button(WRITE_UNIT_TESTS_LABEL)!);
		expect(posted).toEqual([{ type: 'runRequested', command: 'unittests', request: '/unittests', turn: 't1' }]);
		await render({ ...changed, chips: [{ label: WRITE_UNIT_TESTS_LABEL, command: 'unittests', enabled: false, hint: 'Build the pipeline first (/build)' }] });
		expect(button(WRITE_UNIT_TESTS_LABEL)?.disabled).toBe(true);
	});

	it('epic 9 story 2 NEW_FILE, NOT_RUN, CARD_OFFER, SHOW, EXISTING: a /unittests turn: the command highlighted, the unit-test line on the card, Show in Testing view and Write unit tests post their actions; the existing file\'s line', async () => {
		const line = unitTestsText({ passed: 3, failed: 0 }, 'p_benthos_test.yaml');
		expect(line).toBe('Unit tests: 3 passed, 0 failed · p_benthos_test.yaml');
		expect(unitTestsText('not run', 'p_benthos_test.yaml')).toBe('Unit tests: not run');
		const unit: AssistantTurnView = {
			...DONE_TURN, command: 'unittests', text: '/unittests', skill: 'rpcn-test', chips: [], note: null, notePreview: null,
			actions: [{ id: OPEN_REPORT_ACTION, label: OPEN_REPORT_LABEL, enabled: true, hint: null }, { id: SHOW_IN_TESTING_ACTION, label: SHOW_IN_TESTING_LABEL, enabled: true, hint: null }],
			reportPreview: { file: 'p.test-report.md', verdict: 'pass', status: 'ready', proposedChanges: 0, unitTests: line },
		};
		await render(unit);
		expect(host.querySelector('.rpcn-assistant-command')?.textContent).toBe('/unittests');
		expect(host.querySelector('.rpcn-assistant-report-card .rpcn-assistant-report-unit-tests')?.textContent).toBe(line);
		expect(host.querySelector('.rpcn-assistant-test-file-note')).toBeNull();
		expect(SHOW_IN_TESTING_LABEL).toBe('Show in Testing view');
		await click(button(SHOW_IN_TESTING_LABEL)!);
		expect(posted).toEqual([{ type: 'turnAction', turn: 't1', action: 'showInTesting' }]);
		// A Test turn whose unit tests did not run: the line, and the card's Write unit tests.
		await render({
			...unit, command: 'test', text: '/test',
			actions: [{ id: OPEN_REPORT_ACTION, label: OPEN_REPORT_LABEL, enabled: true, hint: null }, { id: WRITE_UNIT_TESTS_ACTION, label: WRITE_UNIT_TESTS_LABEL, enabled: true, hint: null }],
			reportPreview: { ...unit.reportPreview!, unitTests: 'Unit tests: not run' },
		});
		expect(host.querySelector('.rpcn-assistant-report-unit-tests')?.textContent).toBe('Unit tests: not run');
		await click(button(WRITE_UNIT_TESTS_LABEL)!);
		expect(posted.at(-1)).toEqual({ type: 'turnAction', turn: 't1', action: 'writeUnitTests' });
		// No Unit tests line in the report: none on the card. EXISTING: the turn's line.
		const note = existingTestsText('p_benthos_test.yaml');
		await render({ ...unit, reportPreview: { file: 'p.test-report.md', verdict: 'pass', status: 'ready', proposedChanges: 0 }, testFileNote: note });
		expect(host.querySelector('.rpcn-assistant-report-unit-tests')).toBeNull();
		expect(host.querySelector('.rpcn-assistant-test-file-note')?.textContent).toBe(note);
		expect(splitCommand('/unittests now')).toEqual({ command: '/unittests', rest: ' now' });
	});

	it('story 86 ASK and LABELS: an /ask turn: the command highlighted, the header names rpcn-explain; the claim labels as written, not links; the issue block has Copy', async () => {
		const reply = [
			'The redpanda cache writes each key to its topic [binary 4.123.0], lets a dedupe\'s repeats through [curated fact dedupe-redpanda-lets-repeats-through 4.100.0–4.123.0], compacted [source connect internal/impl/redpanda/cache.go], and never expires one [not known].',
			'',
			'```text',
			'rpcn-explain: is a redpanda cache entry ever expired?',
			'```',
		].join('\n');
		await render({
			...DONE_TURN, command: 'ask', text: '/ask how does the redpanda cache update its topic?', skill: 'rpcn-explain', reply,
			steps: [{ id: 's1', label: 'Running the rpcn-explain skill', mark: 'ok', result: '' }], files: [], review: 'none', note: null, actions: [], chips: [],
		});
		expect(host.querySelector('.rpcn-assistant-command')?.textContent).toBe('/ask');
		expect(host.querySelector('.rpcn-assistant-rpcn-header')?.textContent).toBe('rpcn· rpcn-explain· claude-sonnet-4-6');
		const text = host.querySelector('.rpcn-assistant-reply')?.textContent ?? '';
		for (const label of ['[binary 4.123.0]', '[curated fact dedupe-redpanda-lets-repeats-through 4.100.0–4.123.0]', '[source connect internal/impl/redpanda/cache.go]', '[not known]']) {
			expect(text).toContain(label);
		}
		expect(host.querySelector('.rpcn-assistant-reply a, .rpcn-assistant-reply .rpcn-assistant-link')).toBeNull();
		const block = host.querySelector('.rpcn-assistant-reply .rpcn-assistant-code-block');
		expect(block?.querySelector('code')?.textContent).toBe('rpcn-explain: is a redpanda cache entry ever expired?');
		const copy = block?.querySelector('button') as HTMLButtonElement;
		expect(copy).toBeTruthy();
		await click(copy);
		expect(posted.at(-1)).toEqual({ type: 'copyText', text: 'rpcn-explain: is a redpanda cache entry ever expired?' });
		expect(splitCommand('/ask x')).toEqual({ command: '/ask', rest: ' x' });
	});

	it('PLAIN: a message with no command shows as typed, nothing highlighted', async () => {
		await render({ ...DONE_TURN, text: 'orders to an API' });
		expect(host.querySelector('.rpcn-assistant-command')).toBeNull();
		expect(host.querySelector('.rpcn-assistant-user')?.textContent).toBe('orders to an API');
		expect(splitCommand('/designer x')).toEqual({ command: null, rest: '/designer x' });
	});
});
