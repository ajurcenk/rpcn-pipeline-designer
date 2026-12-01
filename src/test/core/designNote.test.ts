import * as assert from 'assert';
import { addedDeviations, designNoteStatus, deviations, hasBlockingDecision, isDesignNote, openDecisions } from '../../core/designNote';

// Story 8.1 (AD-26, stage from files): a design note's frontmatter `status`, as the assistant view shows it.
suite('assistant design note status (story 8.1)', () => {
	test('the frontmatter status, quotes and a comment dropped', () => {
		assert.strictEqual(designNoteStatus('---\nartifact: design\nstatus: ready\n---\n# x\n'), 'ready');
		assert.strictEqual(designNoteStatus('---\r\nstatus: "draft"\r\n---\r\n'), 'draft');
		assert.strictEqual(designNoteStatus('﻿---\nstatus: \'ready\'  # all decided\n---\n'), 'ready');
	});

	test('no frontmatter, no status in it, or a status only in the body: none', () => {
		assert.strictEqual(designNoteStatus('# x\nstatus: ready\n'), null);
		assert.strictEqual(designNoteStatus('---\nartifact: design\n---\nstatus: ready\n'), null);
		assert.strictEqual(designNoteStatus('---\nstatus:\n---\n'), null);
		assert.strictEqual(designNoteStatus(''), null);
	});

	test('review 19: an unclosed frontmatter has no status; a quoted value keeps a # inside its quotes', () => {
		assert.strictEqual(designNoteStatus('---\nstatus: ready\n# no closing line\n'), null);
		assert.strictEqual(designNoteStatus('---\nstatus: "re#ady" # a comment\n---\n'), 're#ady');
		assert.strictEqual(designNoteStatus('---\nstatus: \'a # b\'\n---\n'), 'a # b');
		assert.strictEqual(designNoteStatus('---\nstatus: ready#x\n---\n'), 'ready#x');
	});

	test('a design note is a *.design.md file', () => {
		assert.ok(isDesignNote('orders_to_api.design.md'));
		assert.ok(!isDesignNote('orders.md'));
		assert.ok(!isDesignNote('orders.design.md.bak'));
	});
});

// Story 6 (the Design stage, complete): the note's Open decisions (section 10), the preview card's and the Build rule's one parser.
suite('assistant design note open decisions (story 6)', () => {
	const note = (section: string) => `---\nstatus: draft\n---\n\n# x\n\n## Idempotency\n\n- [blocking] Not this one.\n\n## Open decisions\n\n${section}\n\n## Deviations\n\n| section | what |\n|---|---|\n`;

	test('a blocking item and two non-blocking with their picks, in the note\'s order', () => {
		const text = note('- [non-blocking] Should the DLQ keep the HTTP error? Picked: yes, as metadata.\n- [blocking] Where should failed posts go.\n- [non-blocking] Batch the posts? Picked: no batching.');
		assert.deepStrictEqual(openDecisions(text), [
			{ blocking: false, text: 'Should the DLQ keep the HTTP error?', pick: 'yes, as metadata' },
			{ blocking: true, text: 'Where should failed posts go', pick: null },
			{ blocking: false, text: 'Batch the posts?', pick: 'no batching' },
		]);
		assert.ok(hasBlockingDecision(text));
	});

	test('None., an empty section, or no section: none', () => {
		assert.deepStrictEqual(openDecisions(note('None.')), []);
		assert.deepStrictEqual(openDecisions(note('')), []);
		assert.deepStrictEqual(openDecisions('---\nstatus: ready\n---\n# x\n\n## Purpose\n\nA note.\n'), []);
		assert.ok(!hasBlockingDecision(note('None.')));
	});

	test('a non-blocking item with no pick; a wrapped bullet; an untagged bullet skipped; a numbered heading; CRLF', () => {
		const text = '# x\r\n\r\n## 10. Open decisions\r\n\r\n* [non-blocking] Should the DLQ keep the HTTP error message as metadata?\r\n- [BLOCKING] Which field\r\n  identifies an order.\r\n- a stray note\r\n';
		assert.deepStrictEqual(openDecisions(text), [
			{ blocking: false, text: 'Should the DLQ keep the HTTP error message as metadata?', pick: null },
			{ blocking: true, text: 'Which field identifies an order', pick: null },
		]);
	});

	test('a bullet inside a code fence or after the next heading does not count', () => {
		const text = '## Open decisions\n\n```\n- [blocking] In a fence.\n```\n\n## Deviations\n\n- [blocking] After.\n';
		assert.deepStrictEqual(openDecisions(text), []);
	});
});

// Story 8.7 (the Author stage): the note's Deviations table (section 11), the Author turn's note card's one parser.
suite('assistant design note deviations (story 8.7)', () => {
	const table = (rows: readonly string[]) => `---\nstatus: ready\n---\n\n# x\n\n## Open decisions\n\nNone.\n\n## Deviations\n\n| section | what | why | date | resolved |\n|---|---|---|---|---|\n${rows.map((r) => `${r}\n`).join('')}`;

	test('the rows by the header\'s columns; none, no table or no section: none', () => {
		const text = table(['| Error handling | No DLQ | The request said so | 2026-11-30 | no |', '| Batching | Batches of 10 | The API limit | 2026-11-30 | yes |']);
		assert.deepStrictEqual(deviations(text), [
			{ section: 'Error handling', what: 'No DLQ', why: 'The request said so', date: '2026-11-30', resolved: 'no' },
			{ section: 'Batching', what: 'Batches of 10', why: 'The API limit', date: '2026-11-30', resolved: 'yes' },
		]);
		assert.deepStrictEqual(deviations(table([])), []);
		assert.deepStrictEqual(deviations('# x\n\n## Deviations\n\nNone.\n'), []);
		assert.deepStrictEqual(deviations('# x\n\n## Purpose\n\n| a | b |\n|---|---|\n| 1 | 2 |\n'), []);
	});

	test('columns in another order; an escaped pipe; CRLF; the table ends at the next heading or text', () => {
		const text = '## 11. Deviations\r\n\r\n| what | section | why | resolved | date |\r\n| :-- | --- | --- | --- | --- |\r\n| A \\| B | Inputs | why | no | 2026-12-01 |\r\n\r\nAfter text.\r\n| x | y | z | w | v |\r\n';
		assert.deepStrictEqual(deviations(text), [{ section: 'Inputs', what: 'A | B', why: 'why', date: '2026-12-01', resolved: 'no' }]);
	});

	test('addedDeviations: the rows after minus the rows before (a repeated row counted once per copy)', () => {
		const row = '| Error handling | No DLQ | The request said so | 2026-11-30 | no |';
		const other = '| Batching | Batches of 10 | The API limit | 2026-12-01 | no |';
		assert.deepStrictEqual(addedDeviations(table([row]), table([row, other])).map((r) => r.section), ['Batching']);
		assert.deepStrictEqual(addedDeviations(table([row]), table([row])), []);
		assert.deepStrictEqual(addedDeviations(table([row]), table([row, row])).length, 1);
		assert.deepStrictEqual(addedDeviations(null, table([row])).length, 1);
	});
});
