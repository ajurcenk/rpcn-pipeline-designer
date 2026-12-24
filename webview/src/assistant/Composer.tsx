// The composer (story 8.12): Enter sends, Shift+Enter starts a new line. Typing `/` at the start opens
// the list of `/design`, `/build` and `/test` (narrowed as more is typed): the arrow keys move through it,
// Enter or Tab picks (the command and a space are inserted), Escape closes it. `/build` and `/test` can be
// picked but not sent while off: Send is off, with the command's hint (story 8.7: `/build`'s is the state's: a
// ready note with no blocking decision turns it on, and `/build` alone sends). A message with no command is `/design`.
// While a run goes the composer stays, and Send becomes Stop. The text is the parent's (a chip sets it).
// Story 8.3: the bottom row's left holds the model chip (`<model> ▾`), which posts `chooseModelRequested`
// (the host's quick pick of the endpoint's models). Story 6: `/build`'s hint is the state's (why it is
// off: a blocking decision open, or the Author stage not here yet). Story 9: `/test`'s hint is the state's too
// (no pipeline: "Build the pipeline first (/build)"), and `/test` alone sends (the stage's pipeline). Story 13:
// the attached pipeline's chip above the box (its name; × posts `detach`, off while a run goes); a message
// with no command then explains the pipeline (the host decides). Story 14: `/change` in the list; its hint is the
// state's (no attached pipeline: "Attach a pipeline first …"), and it sends only with a request after it. Epic 9,
// story 2: `/unittests` in the list, off with `/test`'s hint and sent alone as `/test` is; with the pipeline's test
// file there, its line and the hint row say rpcn-test only runs it (the state's `unitTestsNote`; it still sends).
// Story 86: `/ask` in the list (rpcn-explain on a component question); like `/design`, it sends only with text after it;
// off with the state's hint while the skills copy has no rpcn-explain.

import { useState, type KeyboardEvent } from 'react';
import {
	ATTACHED_PLACEHOLDER, DETACH_LABEL, type AssistantAttachmentView,
	ASSISTANT_COMMANDS, COMMAND_DESCRIPTIONS, COMMAND_HINTS, commandHints, MAX_REQUEST_CHARS, MODEL_CHIP_CARET, parseCommand, REQUEST_PLACEHOLDER,
	type AssistantCommand, type AssistantWebviewMessage,
} from '../../../src/shared/assistantProtocol';

export const SEND_LABEL = 'Send';
export const STOP_LABEL = 'Stop';
/** Story 8.3: the chip's accessible name (its text is the model). */
export const MODEL_CHIP_LABEL = 'Choose the model';

/** The commands the list offers for `text` (`undefined`: no list: the text is no bare `/…` start). */
export function commandsFor(text: string): AssistantCommand[] | undefined {
	const m = /^\/(\S*)$/.exec(text);
	return m ? ASSISTANT_COMMANDS.filter((c) => c.startsWith(m[1])) : undefined;
}

/** What Send would post for `text`, or why not (`hint`: the command is off). Story 8.7: `/build` alone sends (it builds the stage's note; story 9: `/test`, its pipeline). */
export function sendable(text: string, hints: Readonly<Record<AssistantCommand, string | null>> = COMMAND_HINTS): { readonly command: AssistantCommand; readonly ok: boolean; readonly hint: string | null } {
	const parsed = parseCommand(text);
	const command = parsed.command ?? 'design';
	const hint = hints[command];
	return { command, ok: hint === null && (parsed.rest !== '' || command === 'build' || command === 'test' || command === 'unittests'), hint };
}

export function Composer({ text, setText, busy, model, buildHint, testHint, changeHint, askHint, unitTestsNote = null, attachment = null, post }: {
	readonly text: string; readonly setText: (text: string) => void; readonly busy: boolean;
	/** Story 6: why `/build` is off, as the state gives it (`undefined`: the command's own hint). */
	readonly buildHint?: string | null;
	/** Story 9: why `/test` is off, as the state gives it (`undefined`: the command's own hint). */
	readonly testHint?: string | null;
	/** Story 14: why `/change` is off, as the state gives it (`undefined`: the command's own hint). */
	readonly changeHint?: string | null;
	/** Story 86: why `/ask` is off, as the state gives it (the copy has no rpcn-explain). */
	readonly askHint?: string | null;
	/** Epic 9, story 2: what `/unittests` says while on (the pipeline's test file is there); `null`: nothing. */
	readonly unitTestsNote?: string | null;
	/** Story 8.3: the model setting, on the chip (`undefined`: no chip). */
	readonly model?: string;
	/** Story 13: the attached pipeline (`null`: none). */
	readonly attachment?: AssistantAttachmentView | null;
	readonly post: (m: AssistantWebviewMessage) => void;
}) {
	const [index, setIndex] = useState(0);
	const [closed, setClosed] = useState(false);
	const offered = closed ? undefined : commandsFor(text);
	const list = offered && offered.length > 0 ? offered : undefined;
	const at = list ? Math.min(index, list.length - 1) : 0;
	const hints = commandHints(buildHint, testHint, changeHint, askHint);
	// Story 13: a plain message explains the attachment: not while it has a hint (gone, outside the folder).
	const plain = parseCommand(text).command === null;
	const send = attachment?.hint && plain ? { command: 'design' as const, ok: false, hint: attachment.hint } : sendable(text, hints);
	// Epic 9, story 2: `/unittests` on a pipeline with its test file: it sends, and says rpcn-test only runs it.
	const note = send.command === 'unittests' && send.hint === null ? unitTestsNote : null;

	const change = (value: string) => {
		setText(value);
		setClosed(false);
		setIndex(0);
	};
	const pick = (command: AssistantCommand) => {
		setText(`/${command} `);
		setClosed(true);
	};
	const submit = () => {
		if (!busy && send.ok) {
			post({ type: 'runRequested', command: send.command, request: text.trim() });
			setText('');
		}
	};
	const keyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
		if (list) {
			if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
				e.preventDefault();
				setIndex((at + (e.key === 'ArrowDown' ? 1 : list.length - 1)) % list.length);
				return;
			}
			if (e.key === 'Enter' || e.key === 'Tab') {
				e.preventDefault();
				pick(list[at]);
				return;
			}
			if (e.key === 'Escape') {
				e.preventDefault();
				setClosed(true);
				return;
			}
		}
		if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
			e.preventDefault();
			submit();
		}
	};

	return (
		<div className="rpcn-assistant-composer">
			{attachment ? (
				<div className="rpcn-assistant-attachment" aria-label="Attached pipeline">
					<span className="rpcn-assistant-attachment-name" title={attachment.file}>{attachment.name}</span>
					<button
						type="button"
						className="rpcn-assistant-detach"
						aria-label={DETACH_LABEL}
						title={DETACH_LABEL}
						disabled={busy}
						onClick={() => post({ type: 'detach' })}
					>
						×
					</button>
				</div>
			) : null}
			{list ? (
				<ul className="rpcn-assistant-commands" role="listbox" aria-label="Commands" id="rpcn-assistant-commands">
					{list.map((c, i) => (
						<li
							key={c}
							id={`rpcn-assistant-command-${c}`}
							role="option"
							aria-selected={i === at}
							aria-disabled={hints[c] !== null || undefined}
							className={`rpcn-assistant-command-option${i === at ? ' rpcn-assistant-command-active' : ''}${hints[c] !== null ? ' rpcn-assistant-command-off' : ''}`}
							onMouseDown={(e) => {
								e.preventDefault();
								pick(c);
							}}
						>
							<span className="rpcn-assistant-command-name">/{c}</span>
							<span className="rpcn-assistant-command-description">{hints[c] ?? (c === 'unittests' && unitTestsNote ? unitTestsNote : COMMAND_DESCRIPTIONS[c])}</span>
						</li>
					))}
				</ul>
			) : null}
			<textarea
				aria-label="Message"
				placeholder={attachment ? ATTACHED_PLACEHOLDER : REQUEST_PLACEHOLDER}
				maxLength={MAX_REQUEST_CHARS}
				value={text}
				rows={3}
				aria-expanded={list ? true : undefined}
				aria-controls={list ? 'rpcn-assistant-commands' : undefined}
				aria-activedescendant={list ? `rpcn-assistant-command-${list[at]}` : undefined}
				onChange={(e) => change(e.target.value)}
				onKeyDown={keyDown}
			/>
			<div className="rpcn-assistant-composer-bar">
				<span className="rpcn-assistant-composer-left">
					{model !== undefined ? (
						<button
							type="button"
							className="rpcn-assistant-model-chip"
							aria-label={`${MODEL_CHIP_LABEL}: ${model}`}
							title={MODEL_CHIP_LABEL}
							onClick={() => post({ type: 'chooseModelRequested' })}
						>
							<span className="rpcn-assistant-model-name">{model}</span> <span aria-hidden="true">{MODEL_CHIP_CARET}</span>
						</button>
					) : null}
					{send.hint ? <span className="rpcn-assistant-hint" role="status">{send.hint}</span> : null}
					{note ? <span className="rpcn-assistant-hint" role="status">{note}</span> : null}
				</span>
				{busy ? (
					<button type="button" className="rpcn-assistant-stop" onClick={() => post({ type: 'stopRequested' })}>{STOP_LABEL}</button>
				) : (
					<button type="button" className="rpcn-assistant-send" disabled={!send.ok} onClick={submit}>{SEND_LABEL}</button>
				)}
			</div>
		</div>
	);
}
