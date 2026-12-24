// @vitest-environment happy-dom
// Story 8.12: the composer: Enter sends, Shift+Enter does not; `/` opens the command list (SLASH: ↓ then
// Enter inserts `/build `, and the list closes), Tab picks too, Escape closes it; story 9: `/test` is off with the
// state's hint and sends alone when on (story 8.7: `/build` can, alone too); while busy Send becomes Stop.

import { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ATTACHED_PLACEHOLDER, ATTACHMENT_GONE_HINT, DETACH_LABEL, REQUEST_PLACEHOLDER, COMMAND_DESCRIPTIONS, COMMAND_HINTS, commandHints, existingTestsText, NO_EXPLAIN_SKILL_TEXT, NO_PIPELINE_TEST_HINT, PIPELINE_OUTSIDE_HINT, type AssistantWebviewMessage } from '../../../src/shared/assistantProtocol';
import { commandsFor, Composer, MODEL_CHIP_LABEL, SEND_LABEL, sendable, STOP_LABEL } from './Composer';

let host: HTMLDivElement;
let root: Root;
let posted: AssistantWebviewMessage[];

function Harness({ busy, model, testHint, unitTestsNote, askHint }: { readonly busy: boolean; readonly model?: string; readonly testHint?: string | null; readonly unitTestsNote?: string | null; readonly askHint?: string | null }) {
	const [text, setText] = useState('');
	return <Composer text={text} setText={setText} busy={busy} model={model} testHint={testHint} unitTestsNote={unitTestsNote} askHint={askHint} post={(m) => posted.push(m)} />;
}
const render = async (busy = false, model?: string, testHint?: string | null, unitTestsNote?: string | null, askHint?: string | null) => {
	await act(async () => {
		root.render(<Harness busy={busy} model={model} testHint={testHint} unitTestsNote={unitTestsNote} askHint={askHint} />);
	});
};
const area = () => host.querySelector('textarea') as HTMLTextAreaElement;
const type = async (text: string) => {
	await act(async () => {
		Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(area(), text);
		area().dispatchEvent(new Event('input', { bubbles: true }));
	});
};
const key = async (k: string, shiftKey = false) => {
	await act(async () => {
		area().dispatchEvent(new KeyboardEvent('keydown', { key: k, shiftKey, bubbles: true, cancelable: true }));
	});
};
const options = () => [...host.querySelectorAll('[role="option"]')].map((o) => o.querySelector('.rpcn-assistant-command-name')?.textContent);
const button = (text: string) => [...host.querySelectorAll('button')].find((b) => b.textContent === text) as HTMLButtonElement | undefined;

beforeEach(() => {
	posted = [];
	host = document.createElement('div');
	document.body.appendChild(host);
	root = createRoot(host);
});
afterEach(() => {
	act(() => root.unmount());
	host.remove();
});

describe('Composer', () => {
	it('Enter sends the message as typed (no command: design); Shift+Enter does not send', async () => {
		await render();
		await type('orders to an API');
		await key('Enter', true);
		expect(posted).toEqual([]);
		await key('Enter');
		expect(posted).toEqual([{ type: 'runRequested', command: 'design', request: 'orders to an API' }]);
		expect(area().value).toBe('');
		await type('/design  clicks ');
		await key('Enter');
		expect(posted.at(-1)).toEqual({ type: 'runRequested', command: 'design', request: '/design  clicks' });
	});

	it('SLASH: / opens the six commands (story 14: /change; epic 9: /unittests after /test; story 86: /ask last); ↓ then Enter inserts "/build " and closes the list', async () => {
		await render();
		await type('/');
		expect(options()).toEqual(['/design', '/build', '/test', '/unittests', '/change', '/ask']);
		expect(host.querySelector('[aria-selected="true"] .rpcn-assistant-command-name')?.textContent).toBe('/design');
		await key('ArrowDown');
		expect(host.querySelector('[aria-selected="true"] .rpcn-assistant-command-name')?.textContent).toBe('/build');
		await key('Enter');
		expect(area().value).toBe('/build ');
		expect(options()).toEqual([]);
		expect(posted).toEqual([]);
	});

	it('the list narrows as more is typed; Tab picks; Escape closes; ↑ wraps', async () => {
		await render();
		await type('/t');
		expect(options()).toEqual(['/test']);
		await key('Tab');
		expect(area().value).toBe('/test ');
		await type('/');
		await key('ArrowUp');
		expect(host.querySelector('[aria-selected="true"] .rpcn-assistant-command-name')?.textContent).toBe('/ask');
		await key('Escape');
		expect(options()).toEqual([]);
		await type('/x');
		expect(options()).toEqual([]);
	});

	it('story 9 TEST_OFF: /test with no pipeline: the state\'s hint shows and nothing is sent', async () => {
		expect(COMMAND_HINTS.test).toBeNull();
		await render(false, undefined, NO_PIPELINE_TEST_HINT);
		await type('/test the pipeline');
		expect(host.querySelector('.rpcn-assistant-hint')?.textContent).toBe('Build the pipeline first (/build)');
		expect(button(SEND_LABEL)?.disabled).toBe(true);
		await key('Enter');
		expect(posted).toEqual([]);
		expect(commandHints(null, PIPELINE_OUTSIDE_HINT).test).toBe(PIPELINE_OUTSIDE_HINT);
		expect(commandHints('x', null)).toEqual({ design: null, build: 'x', test: null, unittests: null, change: null, ask: null });
	});

	it('epic 9 story 2 COMMAND: /unittests is listed with its description; off with /test\'s hint; alone it sends; with a test file there it says rpcn-test only runs it, and still sends', async () => {
		await render(false, undefined, NO_PIPELINE_TEST_HINT);
		await type('/u');
		expect(options()).toEqual(['/unittests']);
		expect(host.querySelector('.rpcn-assistant-command-description')?.textContent).toBe(NO_PIPELINE_TEST_HINT);
		await type('/unittests');
		expect(host.querySelector('.rpcn-assistant-hint')?.textContent).toBe(NO_PIPELINE_TEST_HINT);
		expect(button(SEND_LABEL)?.disabled).toBe(true);
		expect(commandHints(null, PIPELINE_OUTSIDE_HINT).unittests).toBe(PIPELINE_OUTSIDE_HINT);
		await render(false, undefined, null);
		await type('/u');
		expect(host.querySelector('.rpcn-assistant-command-description')?.textContent).toBe(COMMAND_DESCRIPTIONS.unittests);
		expect(COMMAND_DESCRIPTIONS.unittests).toBe('Write and run the pipeline\'s unit tests (rpk connect test)');
		await type('/unittests');
		await key('Enter');
		expect(area().value).toBe('/unittests ');
		expect(host.querySelector('.rpcn-assistant-hint')).toBeNull();
		await key('Enter');
		expect(posted).toEqual([{ type: 'runRequested', command: 'unittests', request: '/unittests' }]);
		// EXISTING: the state's note in the list and the hint row; Send stays on.
		const note = existingTestsText('p_benthos_test.yaml');
		expect(note).toBe('p_benthos_test.yaml exists: rpcn-test only runs it and adds no cases');
		await render(false, undefined, null, note);
		await type('/u');
		expect(host.querySelector('.rpcn-assistant-command-description')?.textContent).toBe(note);
		await type('/unittests with three orders');
		expect(host.querySelector('.rpcn-assistant-hint')?.textContent).toBe(note);
		expect(button(SEND_LABEL)?.disabled).toBe(false);
		await key('Enter');
		expect(posted.at(-1)).toEqual({ type: 'runRequested', command: 'unittests', request: '/unittests with three orders' });
		// /test never shows it.
		await type('/test');
		expect(host.querySelector('.rpcn-assistant-hint')).toBeNull();
	});

	it('story 9 TEST_ON: /test alone sends, and with text', async () => {
		await render(false, undefined, null);
		await type('/test');
		await key('Enter');
		expect(area().value).toBe('/test ');
		expect(host.querySelector('.rpcn-assistant-hint')).toBeNull();
		await key('Enter');
		expect(posted).toEqual([{ type: 'runRequested', command: 'test', request: '/test' }]);
		await type('/test with 3 messages');
		await key('Enter');
		expect(posted.at(-1)).toEqual({ type: 'runRequested', command: 'test', request: '/test with 3 messages' });
	});

	it('story 8.7 BUILD_ON: /build is on by its own hint; /build alone sends (the stage\'s note), and with text', async () => {
		expect(COMMAND_HINTS.build).toBeNull();
		expect(sendable('/build')).toEqual({ command: 'build', ok: true, hint: null });
		expect(sendable('/design')).toEqual({ command: 'design', ok: false, hint: null });
		expect(sendable('/build', { ...COMMAND_HINTS, build: 'Design a pipeline first (/design)' })).toEqual({ command: 'build', ok: false, hint: 'Design a pipeline first (/design)' });
		await render();
		// The command list is open on a bare `/build`: Enter picks it; then Enter sends.
		await type('/build');
		await key('Enter');
		expect(area().value).toBe('/build ');
		expect(host.querySelector('.rpcn-assistant-hint')).toBeNull();
		await key('Enter');
		expect(posted).toEqual([{ type: 'runRequested', command: 'build', request: '/build' }]);
		await type('/build with a DLQ');
		await key('Enter');
		expect(posted.at(-1)).toEqual({ type: 'runRequested', command: 'build', request: '/build with a DLQ' });
		expect(sendable('/test x')).toEqual({ command: 'test', ok: true, hint: null });
		expect(sendable('/test', commandHints(null, NO_PIPELINE_TEST_HINT))).toEqual({ command: 'test', ok: false, hint: NO_PIPELINE_TEST_HINT });
		expect(commandsFor('/design x')).toBeUndefined();
	});

	it('story 86 ASK and ASK_EMPTY: /ask is listed with its description; alone Send stays off; with a question it sends as typed', async () => {
		await render();
		await type('/a');
		expect(options()).toEqual(['/ask']);
		expect(host.querySelector('.rpcn-assistant-command-description')?.textContent).toBe(COMMAND_DESCRIPTIONS.ask);
		await key('Enter');
		expect(area().value).toBe('/ask ');
		expect(button(SEND_LABEL)?.disabled).toBe(true);
		await key('Enter');
		expect(posted).toEqual([]);
		expect(sendable('/ask')).toEqual({ command: 'ask', ok: false, hint: null });
		expect(sendable('/ask   ')).toEqual({ command: 'ask', ok: false, hint: null });
		await type('/ask how does the redpanda cache update its topic?');
		expect(button(SEND_LABEL)?.disabled).toBe(false);
		await key('Enter');
		expect(posted).toEqual([{ type: 'runRequested', command: 'ask', request: '/ask how does the redpanda cache update its topic?' }]);
		expect(sendable('/askme x')).toEqual({ command: 'design', ok: true, hint: null });
	});

	it('story 86 NO_EXPLAIN_COPY: with the state\'s /ask hint (no rpcn-explain in the copy), /ask shows it and Send stays off; the text stays', async () => {
		await render(false, undefined, undefined, undefined, NO_EXPLAIN_SKILL_TEXT);
		await type('/a');
		expect(host.querySelector('.rpcn-assistant-command-description')?.textContent).toBe(NO_EXPLAIN_SKILL_TEXT);
		await type('/ask how does the redpanda cache update its topic?');
		expect(host.querySelector('.rpcn-assistant-hint')?.textContent).toBe(NO_EXPLAIN_SKILL_TEXT);
		expect(button(SEND_LABEL)?.disabled).toBe(true);
		await key('Enter');
		expect(posted).toEqual([]);
		expect(area().value).toBe('/ask how does the redpanda cache update its topic?');
		expect(commandHints(null, null, null, NO_EXPLAIN_SKILL_TEXT).ask).toBe(NO_EXPLAIN_SKILL_TEXT);
		expect(commandHints(null, null, null, NO_EXPLAIN_SKILL_TEXT).design).toBeNull();
	});

	it('busy: the composer stays, Send becomes Stop, Enter sends nothing', async () => {
		await render(true);
		expect(button(SEND_LABEL)).toBeUndefined();
		await type('more');
		await key('Enter');
		expect(posted).toEqual([]);
		await act(async () => button(STOP_LABEL)!.click());
		expect(posted).toEqual([{ type: 'stopRequested' }]);
	});

	it('story 8.3: the model chip: left of the hint, `<model> ▾`; it posts chooseModelRequested, even while busy; none without a model', async () => {
		await render(false, 'claude-opus-5-5', NO_PIPELINE_TEST_HINT);
		await type('/test x');
		const left = host.querySelector('.rpcn-assistant-composer-left')!;
		expect([...left.children].map((c) => c.className)).toEqual(['rpcn-assistant-model-chip', 'rpcn-assistant-hint']);
		const chip = left.querySelector('button')!;
		expect(chip.textContent).toBe('claude-opus-5-5 ▾');
		expect(chip.title).toBe(MODEL_CHIP_LABEL);
		await act(async () => chip.click());
		expect(posted).toEqual([{ type: 'chooseModelRequested' }]);
		await render(true, 'claude-opus-5-5', NO_PIPELINE_TEST_HINT);
		await act(async () => (host.querySelector('.rpcn-assistant-model-chip') as HTMLButtonElement).click());
		expect(posted).toHaveLength(2);
		await render(false);
		expect(host.querySelector('.rpcn-assistant-model-chip')).toBeNull();
	});

	it('story 13: the attached pipeline\'s chip above the box; its × posts detach (off while busy); a plain message still posts design', async () => {
		const Attached = ({ busy, hint = null }: { readonly busy: boolean; readonly hint?: string | null }) => {
			const [text, setText] = useState('');
			return <Composer text={text} setText={setText} busy={busy} attachment={{ file: 'flows/a.yaml', name: 'a.yaml', hint }} post={(m) => posted.push(m)} />;
		};
		await act(async () => {
			root.render(<Attached busy={false} />);
		});
		expect(host.querySelector('.rpcn-assistant-attachment-name')?.textContent).toBe('a.yaml');
		expect(area().placeholder).toBe(ATTACHED_PLACEHOLDER);
		const x = host.querySelector(`button[aria-label="${DETACH_LABEL}"]`) as HTMLButtonElement;
		await act(async () => x.click());
		expect(posted).toEqual([{ type: 'detach' }]);
		await type('what does it batch?');
		await key('Enter');
		expect(posted.at(-1)).toEqual({ type: 'runRequested', command: 'design', request: 'what does it batch?' });
		await act(async () => {
			root.render(<Attached busy />);
		});
		expect((host.querySelector(`button[aria-label="${DETACH_LABEL}"]`) as HTMLButtonElement).disabled).toBe(true);
		// The attachment has a hint (gone, outside the folder): a plain message is kept, with the hint; a command still sends.
		await act(async () => {
			root.render(<Attached busy={false} hint={ATTACHMENT_GONE_HINT} />);
		});
		posted.length = 0;
		await type('what is it?');
		await key('Enter');
		expect(posted).toEqual([]);
		expect(area().value).toBe('what is it?');
		expect(host.querySelector('.rpcn-assistant-hint')?.textContent).toBe(ATTACHMENT_GONE_HINT);
		expect(button(SEND_LABEL)?.disabled).toBe(true);
		await type('/design orders');
		await key('Enter');
		expect(posted).toEqual([{ type: 'runRequested', command: 'design', request: '/design orders' }]);
		await render(false);
		expect(host.querySelector('.rpcn-assistant-attachment')).toBeNull();
		expect(area().placeholder).toBe(REQUEST_PLACEHOLDER);
	});
});
