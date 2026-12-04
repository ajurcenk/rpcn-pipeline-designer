// @vitest-environment happy-dom
// Story 6 (the Design stage, complete): the note preview card (its file, status badge and open decisions,
// the blocking ones first with Answer…, which fills the composer), "No open decisions."; the existing-note
// question as two buttons (Update it, Leave it; no Other, no "(My pick)"); the stage strip's three ticks;
// `/build`'s hint from the state; the slow-model line with its Stop link.

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
	ANSWER_LABEL, BUILD_BLOCKED_HINT, CHANGE_LABEL, COMPARE_PREVIOUS_LABEL, DEVIATIONS_TITLE, NO_DEVIATION_TEXT, NO_NOTE_BUILD_HINT, parseAssistantWebviewMessage, existingNoteChoice, LEAVE_IT_LABEL, NO_OPEN_DECISIONS_TEXT, OTHER_LABEL, orderOptions, parseAssistantHostMessage, UPDATE_IT_LABEL,
	type AssistantNotePreviewView, type AssistantQuestionsView, type AssistantStateMessage, type AssistantTurnView, type AssistantWebviewMessage,
} from '../../../src/shared/assistantProtocol';
import { STILL_WAITING_MS, STILL_WAITING_TEXT } from './Activity';
import { AssistantView } from './AssistantView';

let host: HTMLDivElement;
let root: Root;
let posted: AssistantWebviewMessage[];

const IDLE: AssistantStateMessage = {
	type: 'state', access: 'ready', platform: null, runtime: { pinned: '0.3.329', installed: null, error: null }, skills: 'bundled', skillsProblem: null, skillsLatest: null, status: 'idle',
	turns: [], folder: 'ws', stage: { design: false, author: false, test: false }, buildHint: 'Design a pipeline first (/design)', testHint: 'Build the pipeline first (/build)', questions: null, error: null,
	model: 'claude-opus-5-5', modelNotAllowed: null, host: 'api.anthropic.com', accessMessage: null, accessOrigin: null, attachment: null, startChips: [],
};
const DRAFT: AssistantNotePreviewView = {
	file: 'orders.design.md', status: 'draft',
	decisions: [
		{ blocking: true, text: 'Where should refused orders go', pick: null },
		{ blocking: false, text: 'Keep the HTTP error?', pick: 'yes, as metadata' },
		{ blocking: false, text: 'Batch the posts?', pick: 'no batching' },
	],
	canComparePrevious: true,
	deviations: null,
};
const TURN: AssistantTurnView = {
	id: 't1', command: 'design', text: 'orders to an API', skill: 'rpcn-design', model: 'm', steps: [], reply: 'The note is a draft.', files: [], review: 'none',
	note: { file: 'orders.design.md', status: 'draft' }, notePreview: DRAFT, actions: [], chips: [], outcome: 'done', notice: null, elapsedMs: 0, waitingMs: 0, approvals: [], lintRounds: 0, lintFailing: null, reportPreview: null,
};
const EXISTING: AssistantQuestionsView = {
	id: 'q9',
	questions: [{
		question: 'orders.design.md already exists. Update it, or leave it?', header: 'Existing note', multiSelect: false,
		options: orderOptions([{ label: 'Update it', description: 'Re-run' }, { label: 'Leave it (My pick)', description: 'Nothing written' }]),
	}],
};

const send = async (message: unknown) => {
	await act(async () => {
		window.dispatchEvent(new MessageEvent('message', { data: JSON.parse(JSON.stringify(message)) }));
	});
};
const buttons = () => [...host.querySelectorAll('button')];
const button = (text: string) => buttons().find((b) => b.textContent === text || b.getAttribute('aria-label') === text) as HTMLButtonElement | undefined;
const click = async (el: Element) => {
	await act(async () => {
		(el as HTMLElement).click();
	});
};

beforeEach(async () => {
	posted = [];
	host = document.createElement('div');
	document.body.appendChild(host);
	root = createRoot(host);
	await act(async () => {
		root.render(<AssistantView post={(m) => posted.push(m)} />);
	});
});
afterEach(() => {
	act(() => root.unmount());
	host.remove();
	vi.useRealTimers();
});

describe('the note preview card (story 6)', () => {
	it('PREVIEW_BLOCK: the file (opens the note), the draft badge, the blocking item first with Answer…, the others with their picks; under the reply', async () => {
		await send({ ...IDLE, status: 'done', turns: [TURN], buildHint: BUILD_BLOCKED_HINT });
		const card = host.querySelector('.rpcn-assistant-note-card')!;
		expect(card).not.toBeNull();
		expect(card.previousElementSibling?.className).toBe('rpcn-assistant-reply-wrap');
		expect(card.querySelector('.rpcn-assistant-note-status')?.textContent).toBe('draft');
		const items = [...card.querySelectorAll('.rpcn-assistant-decision')];
		expect(items.map((i) => i.querySelector('.rpcn-assistant-decision-text')?.textContent)).toEqual(['Where should refused orders go', 'Keep the HTTP error?', 'Batch the posts?']);
		expect(items[0].classList.contains('rpcn-assistant-decision-blocking')).toBe(true);
		expect(items[0].querySelector('.rpcn-assistant-decision-mark')?.textContent).toBe('blocking');
		expect(items.map((i) => i.querySelector('.rpcn-assistant-decision-pick')?.textContent ?? null)).toEqual([null, 'Picked: yes, as metadata', 'Picked: no batching']);
		expect(items.map((i) => i.querySelector('button')?.textContent)).toEqual(['Answer…', 'Change…', 'Change…']);
		await click(card.querySelector('.rpcn-assistant-note-card-file')!);
		expect(posted.at(-1)).toEqual({ type: 'turnAction', turn: 't1', action: 'openNote' });
	});

	it('manual check: Compare with previous version posts compareNotePrevious for the card\'s turn; hidden with no previous copy', async () => {
		await send({ ...IDLE, status: 'done', turns: [TURN] });
		expect(COMPARE_PREVIOUS_LABEL).toBe('Compare with previous version');
		expect(host.querySelector('.rpcn-assistant-note-card-compare')?.textContent).toBe('Compare with previous version');
		await click(button(COMPARE_PREVIOUS_LABEL)!);
		expect(posted.at(-1)).toEqual({ type: 'compareNotePrevious', turn: 't1' });
		await send({ ...IDLE, status: 'done', turns: [{ ...TURN, notePreview: { ...DRAFT, canComparePrevious: false } }] });
		expect(button(COMPARE_PREVIOUS_LABEL)).toBeUndefined();
		expect(parseAssistantWebviewMessage({ type: 'compareNotePrevious', turn: 't1' })).toEqual({ type: 'compareNotePrevious', turn: 't1' });
		expect(parseAssistantWebviewMessage({ type: 'compareNotePrevious' })).toBeUndefined();
	});

	it('ANSWER: Answer… puts "/design <question> — " in the composer', async () => {
		await send({ ...IDLE, status: 'done', turns: [TURN], buildHint: BUILD_BLOCKED_HINT });
		await click(button(`${ANSWER_LABEL} Where should refused orders go`)!);
		expect(host.querySelector('textarea')?.value).toBe('/design Where should refused orders go — ');
	});

	it('manual check: Change… on each non-blocking item fills the composer with its own question; Answer… unchanged', async () => {
		await send({ ...IDLE, status: 'done', turns: [TURN], buildHint: BUILD_BLOCKED_HINT });
		expect(button(`${CHANGE_LABEL} Where should refused orders go`)).toBeUndefined();
		await click(button(`${CHANGE_LABEL} Keep the HTTP error?`)!);
		expect(host.querySelector('textarea')?.value).toBe('/design Keep the HTTP error? — ');
		await click(button(`${CHANGE_LABEL} Batch the posts?`)!);
		expect(host.querySelector('textarea')?.value).toBe('/design Batch the posts? — ');
		await click(button(`${ANSWER_LABEL} Where should refused orders go`)!);
		expect(host.querySelector('textarea')?.value).toBe('/design Where should refused orders go — ');
	});

	it('PREVIEW_READY: a ready note with none: "No open decisions."; no turn note: no card', async () => {
		await send({ ...IDLE, status: 'done', turns: [{ ...TURN, note: { file: 'orders.design.md', status: 'ready' }, notePreview: { file: 'orders.design.md', status: 'ready', decisions: [], canComparePrevious: false, deviations: null } }] });
		expect(button(COMPARE_PREVIOUS_LABEL)).toBeUndefined();
		expect(host.querySelector('.rpcn-assistant-note-card .rpcn-assistant-note-status')?.textContent).toBe('ready');
		expect(host.querySelector('.rpcn-assistant-note-card-none')?.textContent).toBe(NO_OPEN_DECISIONS_TEXT);
		await send({ ...IDLE, status: 'done', turns: [{ ...TURN, note: null, notePreview: null }] });
		expect(host.querySelector('.rpcn-assistant-note-card')).toBeNull();
	});

	it('story 8.7 DEVIATION, NO_DEVIATION: an Author turn\'s card lists the rows it added (section, what, why), or says there were none; a design turn\'s none', async () => {
		const ready: AssistantNotePreviewView = { file: 'orders.design.md', status: 'ready', decisions: [], canComparePrevious: true, deviations: [{ section: 'Error handling', what: 'No DLQ', why: 'The request said so', date: '2026-12-01' }] };
		const author: AssistantTurnView = { ...TURN, command: 'build', skill: 'rpcn-author', note: { file: 'orders.design.md', status: 'ready' }, notePreview: ready };
		await send({ ...IDLE, status: 'done', turns: [author] });
		const titles = [...host.querySelectorAll('.rpcn-assistant-note-card-title')].map((t) => t.textContent);
		expect(titles).toEqual(['Open decisions', DEVIATIONS_TITLE]);
		expect(DEVIATIONS_TITLE).toBe('Deviations from the note');
		expect([...host.querySelectorAll('.rpcn-assistant-deviation')].map((d) => d.textContent)).toEqual(['Error handlingNo DLQThe request said so']);
		expect(host.querySelector('.rpcn-assistant-deviation-section')?.textContent).toBe('Error handling');
		await send({ ...IDLE, status: 'done', turns: [{ ...author, notePreview: { ...ready, deviations: [] } }] });
		expect(host.querySelector('.rpcn-assistant-deviation')).toBeNull();
		expect([...host.querySelectorAll('.rpcn-assistant-note-card-none')].map((n) => n.textContent)).toEqual([NO_OPEN_DECISIONS_TEXT, NO_DEVIATION_TEXT]);
		expect(NO_DEVIATION_TEXT).toBe('No deviation from the note.');
		await send({ ...IDLE, status: 'done', turns: [TURN] });
		expect(host.textContent).not.toContain(DEVIATIONS_TITLE);
		expect(parseAssistantHostMessage({ ...IDLE, turns: [author] })?.turns[0].notePreview?.deviations).toEqual(ready.deviations);
		expect(parseAssistantHostMessage({ ...IDLE, turns: [{ ...author, notePreview: { ...ready, deviations: [{ section: 1 }] } }] })).toBeUndefined();
	});

	it('the protocol: a card is parsed field by field', () => {
		expect(parseAssistantHostMessage({ ...IDLE, turns: [TURN] })?.turns[0].notePreview).toEqual(DRAFT);
		expect(parseAssistantHostMessage({ ...IDLE, turns: [{ ...TURN, notePreview: { ...DRAFT, decisions: 'x' } }] })).toBeUndefined();
		expect(parseAssistantHostMessage({ ...IDLE, turns: [{ ...TURN, notePreview: undefined }] })).toBeUndefined();
	});
});

describe('the existing-note question (story 6)', () => {
	it('EXISTING_NOTE: two buttons, Update it and Leave it, each answering with its option\'s own label; no Other, no "(My pick)"', async () => {
		await send({ ...IDLE, status: 'question', turns: [{ ...TURN, outcome: 'running', notePreview: null, note: null }], questions: EXISTING });
		expect(host.querySelector('.rpcn-assistant-existing-note .rpcn-assistant-question')?.textContent).toBe(EXISTING.questions[0].question);
		expect(button(OTHER_LABEL)).toBeUndefined();
		expect(host.querySelector('input')).toBeNull();
		expect(host.querySelector('.rpcn-assistant-existing-note')?.textContent).not.toContain('(My pick)');
		await click(button(LEAVE_IT_LABEL)!);
		expect(posted.at(-1)).toEqual({ type: 'answered', id: 'q9', answers: ['Leave it (My pick)'] });
		await click(button(UPDATE_IT_LABEL)!);
		expect(posted.at(-1)).toEqual({ type: 'answered', id: 'q9', answers: ['Update it'] });
	});

	it('only that question: two questions, a multi-select, a third option or other labels are normal cards', () => {
		expect(existingNoteChoice(EXISTING)).toEqual({ update: 'Update it', leave: 'Leave it (My pick)' });
		const q = EXISTING.questions[0];
		expect(existingNoteChoice({ id: 'x', questions: [q, q] })).toBeNull();
		expect(existingNoteChoice({ id: 'x', questions: [{ ...q, multiSelect: true }] })).toBeNull();
		expect(existingNoteChoice({ id: 'x', questions: [{ ...q, options: [...q.options, { label: 'Delete it', description: '', pick: false }] }] })).toBeNull();
		expect(existingNoteChoice({ id: 'x', questions: [{ ...q, options: orderOptions([{ label: 'Yes', description: '' }, { label: 'No', description: '' }]) }] })).toBeNull();
		expect(existingNoteChoice({ id: 'x', questions: [{ ...q, options: orderOptions([{ label: 'Update the note', description: '' }, { label: 'leave it as it is', description: '' }]) }] }))
			.toEqual({ update: 'Update the note', leave: 'leave it as it is' });
	});
});

describe('the stage strip and Build (story 6)', () => {
	it('RELOAD: each stage ticked from the state; the folder the note\'s', async () => {
		await send({ ...IDLE, folder: 'flows', stage: { design: true, author: true, test: false } });
		expect([...host.querySelectorAll('.rpcn-assistant-stage-done')].map((l) => l.textContent)).toEqual(['✓ Design', '✓ Author']);
		expect(host.querySelector('.rpcn-assistant-folder')?.textContent).toBe('flows');
		await send({ ...IDLE, stage: { design: true, author: true, test: true } });
		expect(host.querySelectorAll('.rpcn-assistant-stage-done').length).toBe(3);
		await send(IDLE);
		expect(host.querySelectorAll('.rpcn-assistant-stage-done').length).toBe(0);
	});

	it('the composer: /build says why it is off (the state\'s hint); Send stays off', async () => {
		await send({ ...IDLE, buildHint: BUILD_BLOCKED_HINT });
		const box = host.querySelector('textarea')!;
		await act(async () => {
			Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(box, '/build now');
			box.dispatchEvent(new Event('input', { bubbles: true }));
		});
		expect(host.querySelector('.rpcn-assistant-hint')?.textContent).toBe(BUILD_BLOCKED_HINT);
		expect(button('Send')?.disabled).toBe(true);
		await send({ ...IDLE, buildHint: NO_NOTE_BUILD_HINT });
		expect(host.querySelector('.rpcn-assistant-hint')?.textContent).toBe('Design a pipeline first (/design)');
		expect(button('Send')?.disabled).toBe(true);
		// Story 8.7 BUILD_ON: a ready note: no hint, Send on.
		await send({ ...IDLE, buildHint: null });
		expect(host.querySelector('.rpcn-assistant-hint')).toBeNull();
		expect(button('Send')?.disabled).toBe(false);
	});
});

describe('the slow-model line (story 6)', () => {
	const running: AssistantTurnView = { ...TURN, outcome: 'running', note: null, notePreview: null, reply: '', steps: [{ id: 'p1', label: 'Started (m)', mark: 'info', result: '' }] };

	it('SLOW_MODEL: after 30 s with no event, "Still waiting for the model." with Stop; an event takes it away; the timers go on', async () => {
		vi.useFakeTimers();
		await send({ ...IDLE, status: 'running', turns: [running] });
		const slow = () => host.querySelector('.rpcn-assistant-activity-slow');
		await act(async () => vi.advanceTimersByTime(STILL_WAITING_MS - 1_000));
		expect(slow()).toBeNull();
		await act(async () => vi.advanceTimersByTime(1_000));
		expect(slow()?.textContent).toBe(`${STILL_WAITING_TEXT} Stop`);
		expect(host.querySelector('.rpcn-assistant-activity-time')?.textContent).toBe('0:30');
		await click(slow()!.querySelector('button')!);
		expect(posted.at(-1)).toEqual({ type: 'stopRequested' });
		// A step began and ended: an event, so the wait starts again.
		await send({ ...IDLE, status: 'running', turns: [{ ...running, steps: [...running.steps, { id: 's1', label: 'Reading a', mark: 'ok', result: '' }] }] });
		expect(slow()).toBeNull();
	});

	it('cards open for a long time, then closed: the 30 s start again (no slow line at once)', async () => {
		vi.useFakeTimers();
		const cards: AssistantQuestionsView = { id: 'q1', questions: [{ question: 'Q?', header: 'H', multiSelect: false, options: orderOptions([{ label: 'a (My pick)', description: '' }, { label: 'b', description: '' }]) }] };
		await send({ ...IDLE, status: 'question', turns: [running], questions: cards });
		await act(async () => vi.advanceTimersByTime(STILL_WAITING_MS + 10_000));
		expect(host.querySelector('.rpcn-assistant-activity')).toBeNull();
		await send({ ...IDLE, status: 'running', turns: [running] });
		expect(host.querySelector('.rpcn-assistant-activity')).not.toBeNull();
		expect(host.querySelector('.rpcn-assistant-activity-slow')).toBeNull();
		await act(async () => vi.advanceTimersByTime(STILL_WAITING_MS));
		expect(host.querySelector('.rpcn-assistant-activity-slow')?.textContent).toBe(`${STILL_WAITING_TEXT} Stop`);
	});

	it('not while a tool step runs (that is no wait on the model)', async () => {
		vi.useFakeTimers();
		await send({ ...IDLE, status: 'running', turns: [{ ...running, steps: [{ id: 's1', label: 'Ran a shell command', mark: 'running', result: '' }] }] });
		await act(async () => vi.advanceTimersByTime(STILL_WAITING_MS + 5_000));
		expect(host.querySelector('.rpcn-assistant-activity-slow')).toBeNull();
	});
});
