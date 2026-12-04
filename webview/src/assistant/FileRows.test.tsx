// @vitest-environment happy-dom
// Story 8.12: the file rows: the path with +N/−N, a click opening the diff while the turn's copies are
// kept; as text after Keep or Undo; "too large to undo" with no diff.

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { TOO_LARGE_TEXT, UNCHANGED_TEXT, type AssistantFileView } from '../../../src/shared/assistantProtocol';
import { FileRows } from './FileRows';

let host: HTMLDivElement;
let root: Root;
let opened: string[];
const FILES: AssistantFileView[] = [
	{ path: 'orders.design.md', added: 42, removed: 0, created: true, tooLarge: false, viewable: true },
	{ path: 'sub/a.yaml', added: 3, removed: 1, created: false, tooLarge: false, viewable: true },
	{ path: 'big.json', added: 0, removed: 0, created: false, tooLarge: true, viewable: false },
];
const render = async (clickable: boolean) => {
	await act(async () => {
		root.render(<FileRows files={FILES} clickable={clickable} open={(p) => opened.push(p)} />);
	});
};

beforeEach(() => {
	opened = [];
	host = document.createElement('div');
	document.body.appendChild(host);
	root = createRoot(host);
});
afterEach(() => {
	act(() => root.unmount());
	host.remove();
});

describe('FileRows', () => {
	it('each row: its path and counts; a click opens its diff; the large one is text', async () => {
		await render(true);
		const rows = [...host.querySelectorAll('.rpcn-assistant-file')];
		expect(rows.map((r) => r.querySelector('.rpcn-assistant-file-path')?.textContent)).toEqual(['orders.design.md', 'sub/a.yaml', 'big.json']);
		expect(rows[0].querySelector('.rpcn-assistant-added')?.textContent).toBe('+42');
		expect(rows[1].querySelector('.rpcn-assistant-removed')?.textContent).toBe('−1');
		expect(rows[0].querySelector('.rpcn-assistant-file-new')).not.toBeNull();
		expect(rows[2].querySelector('button')).toBeNull();
		expect(rows[2].querySelector('.rpcn-assistant-file-large')?.textContent).toBe(TOO_LARGE_TEXT);
		await act(async () => (rows[1].querySelector('button') as HTMLButtonElement).click());
		expect(opened).toEqual(['sub/a.yaml']);
	});

	it('manual check 1: the design note\'s row shows its status badge beside its counts', async () => {
		await act(async () => {
			root.render(<FileRows files={FILES} clickable note={{ file: 'orders.design.md', status: 'draft' }} open={(p) => opened.push(p)} />);
		});
		const rows = [...host.querySelectorAll('.rpcn-assistant-file')];
		expect(rows[0].querySelector('.rpcn-assistant-note-status')?.textContent).toBe('draft');
		expect(rows[0].querySelector('.rpcn-assistant-status-draft')).not.toBeNull();
		expect(rows[0].querySelector('.rpcn-assistant-added')?.textContent).toBe('+42');
		expect(rows[1].querySelector('.rpcn-assistant-note-status')).toBeNull();
	});

	it('story 6 (manual check): a row is clickable while it is viewable (its copy kept, after Keep too); not once its copy went', async () => {
		await act(async () => {
			root.render(<FileRows files={FILES.map((f, i) => ({ ...f, viewable: i === 0 }))} clickable open={(p) => opened.push(p)} />);
		});
		const rows = [...host.querySelectorAll('.rpcn-assistant-file')];
		expect(rows.map((r) => r.querySelector('button') !== null)).toEqual([true, false, false]);
		await act(async () => (rows[0].querySelector('button') as HTMLButtonElement).click());
		expect(opened).toEqual(['orders.design.md']);
	});

	it('not clickable (an undone turn): the rows stay, as text', async () => {
		await render(false);
		expect(host.querySelectorAll('.rpcn-assistant-file')).toHaveLength(3);
		expect(host.querySelector('button')).toBeNull();
	});

	it('story 13: the described pipeline\'s row says unchanged, with no counts and no diff', async () => {
		await act(async () => {
			root.render(<FileRows files={[FILES[0], { path: 'flows/a.yaml', added: 0, removed: 0, created: false, tooLarge: false, viewable: false, unchanged: true }]} clickable open={(p) => opened.push(p)} />);
		});
		const rows = [...host.querySelectorAll('.rpcn-assistant-file')];
		expect(rows[1].querySelector('.rpcn-assistant-file-unchanged')?.textContent).toBe(UNCHANGED_TEXT);
		expect(rows[1].querySelector('.rpcn-assistant-file-counts')).toBeNull();
		expect(rows[1].querySelector('button')).toBeNull();
	});
});
