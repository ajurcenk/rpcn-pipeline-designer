// The RPCN AI Assistant's view (story 8.1, AD-26; story 8.12: a chat, the prototype's option A): the
// header with New conversation, the stage strip (Design › Author › Test, Design ✓ once this
// conversation's note is `ready`; the target folder), the transcript (`Transcript.tsx`: the turns, and
// before them the reason a request cannot start, with its button, and "Skills: local copy" or, story 10,
// "Skills: latest (<sha>, <day>)"), and the
// composer (`Composer.tsx`). The current turn holds the skill's questions as cards (the skill's pick
// first and chosen until another is, an Other text answer); story 8.5: its approvals are cards too
// (`ApprovalCard.tsx`, rendered by the turn). Story 8.3: the access states key refused (Set up assistant
// access…), model not allowed (Choose a model) and unreachable (Test connection; in the failed turn, with
// the composer still there); the composer's model chip. Story 6: the stage strip's ticks come from the
// state's `stage` (the files on disk); the existing-note question is two buttons, Update it and Leave it;
// the note card's Answer… fills the composer. Every state comes from the host; the view keeps only what is being typed and chosen,
// and which folded steps are open. Story 13: with a pipeline attached, the strip's Author reads "Author ✓
// (existing)" when the pipeline exists, the transcript holds its start chips, and the composer its chip. Theme colours only.

import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import {
	BAD_BASE_URL_TEXT, BAD_SKILLS_PATH_TEXT, BAD_SKILLS_PATH_TEXTS, BASE_URL_CHANGED_TEXT, LOCAL_SKILLS_TEXT, latestSkillsText, TRY_LATEST_SKILLS_LABEL, unavailableText,
	INSTALL_RUNTIME_LABEL, RETRY_LABEL, RUNTIME_INSTALLING_TEXT, RUNTIME_MISSING_TEXT, runtimeFailedText, runtimeOutdatedText, UPDATE_RUNTIME_LABEL, NO_ACCESS_TEXT, NO_BINARY_TEXT, NO_UV_TEXT, NO_WORKSPACE_TEXT, OPEN_SETTINGS_LABEL,
	CHOOSE_MODEL_LABEL, KEY_REFUSED_TEXT, modelNotAllowedText, TEST_CONNECTION_LABEL, unreachableText,
	existingNoteChoice, LEAVE_IT_LABEL, UPDATE_IT_LABEL, EXISTING_SUFFIX, type AssistantStageView,
	MAX_COPY_CHARS, NEW_CONVERSATION_LABEL, OTHER_LABEL, OTHER_PLACEHOLDER, parseAssistantHostMessage, SET_UP_ACCESS_LABEL, STAGES,
	type AssistantAccess, type AssistantRuntimeView, type SkillsPathProblem, type AssistantQuestionsView, type AssistantQuestionView, type AssistantStateMessage, type AssistantWebviewMessage,
} from '../../../src/shared/assistantProtocol';

import { Composer } from './Composer';
import { CopyContext } from './CopyButton';
import { Transcript } from './Transcript';

/**
 * Manual check 3: what a copy in the view puts on the clipboard: the selection in a text field (the
 * composer, an Other answer) or the page's selection inside the view, at most `MAX_COPY_CHARS`; `''`:
 * nothing selected there (the copy is left alone). The webview's own clipboard writes nothing in the
 * assistant's view, so the host writes it (`copyText`).
 */
export function copiedText(doc: Document, root: HTMLElement | null): string {
	const active = doc.activeElement;
	if ((active instanceof HTMLTextAreaElement || (active instanceof HTMLInputElement && active.type === 'text')) && root?.contains(active)) {
		const start = active.selectionStart ?? 0;
		const end = active.selectionEnd ?? 0;
		return active.value.slice(Math.min(start, end), Math.max(start, end)).slice(0, MAX_COPY_CHARS);
	}
	const selection = doc.getSelection();
	if (!selection || selection.isCollapsed || !root || !selection.anchorNode || !root.contains(selection.anchorNode)) {
		return '';
	}
	return selection.toString().slice(0, MAX_COPY_CHARS);
}

/** Story 8.12: the header (option A's "RPCN ASSISTANT"). */
export const HEADER_TITLE = 'RPCN ASSISTANT';
export const SEND_ANSWERS_LABEL = 'Send answers';

/** One card's choice: the chosen option labels, and the Other text when Other is chosen. */
interface Choice {
	readonly labels: readonly string[];
	readonly other: boolean;
	readonly otherText: string;
}

/** The first choices of a set of cards, by card index (review 20): each card's pick, else nothing. */
export function initialChoices(questions: AssistantQuestionsView): Choice[] {
	return questions.questions.map((q) => {
		const pick = q.options.find((o) => o.pick);
		return { labels: pick ? [pick.label] : [], other: false, otherText: '' };
	});
}

/** Story 8.3: what the endpoint's access states name: the refused model, the host, the endpoint's message. */
export interface AccessDetails {
	readonly modelNotAllowed?: string | null;
	readonly host?: string | null;
	readonly message?: string | null;
}

/** Each state a request cannot start in (story 8.3: and `unreachable`, which does not block): its text, and its button (`undefined`: none). */
export function accessPanel(
	access: Exclude<AssistantAccess, 'ready'>, platform: string | null = null, skillsProblem: SkillsPathProblem | null = null, runtime: AssistantRuntimeView | null = null,
	details: AccessDetails = {},
): { readonly text: string; readonly button?: { readonly label: string; readonly message: AssistantWebviewMessage } } {
	const install = { label: INSTALL_RUNTIME_LABEL, message: { type: 'installRuntimeRequested' } as const };
	const setUp = { label: SET_UP_ACCESS_LABEL, message: { type: 'setUpAccessRequested' } as const };
	const openSettings = { label: OPEN_SETTINGS_LABEL, message: { type: 'openSettingsRequested' } as const };
	switch (access) {
		case 'unavailable': return { text: unavailableText(platform ?? 'this platform') };
		case 'runtimeMissing': return { text: RUNTIME_MISSING_TEXT, button: install };
		case 'runtimeInstalling': return { text: RUNTIME_INSTALLING_TEXT };
		case 'runtimeOutdated': return {
			text: runtimeOutdatedText(runtime?.installed ?? 'another version', runtime?.pinned ?? 'a newer one'),
			button: { label: UPDATE_RUNTIME_LABEL, message: { type: 'updateRuntimeRequested' } },
		};
		case 'runtimeFailed': return { text: runtimeFailedText(runtime?.error ?? null), button: { label: RETRY_LABEL, message: install.message } };
		case 'badSkillsPath': return {
			text: skillsProblem ? BAD_SKILLS_PATH_TEXTS[skillsProblem] : BAD_SKILLS_PATH_TEXT,
			// Story 10: no downloaded copy: Try the latest skills…; any other reason: the settings.
			button: skillsProblem === 'noDownload' ? { label: TRY_LATEST_SKILLS_LABEL, message: { type: 'tryLatestSkillsRequested' } } : openSettings,
		};
		case 'noAccess': return { text: NO_ACCESS_TEXT, button: setUp };
		case 'badBaseUrl': return { text: BAD_BASE_URL_TEXT, button: openSettings };
		case 'baseUrlChanged': return { text: BASE_URL_CHANGED_TEXT, button: setUp };
		case 'keyRefused': {
			const why = details.message?.trim().replace(/[.\s]+$/, '');
			return { text: why ? `${KEY_REFUSED_TEXT} ${why}.` : KEY_REFUSED_TEXT, button: setUp };
		}
		case 'modelNotAllowed': return {
			text: details.modelNotAllowed ? modelNotAllowedText(details.modelNotAllowed) : 'The endpoint does not allow the model.',
			button: { label: CHOOSE_MODEL_LABEL, message: { type: 'chooseModelRequested' } },
		};
		case 'unreachable': return {
			text: details.host ? unreachableText(details.host) : 'Could not reach the endpoint.', button: { label: TEST_CONNECTION_LABEL, message: { type: 'testConnectionRequested' } },
		};
		case 'noBinary': return { text: NO_BINARY_TEXT };
		case 'noUv': return { text: NO_UV_TEXT };
		case 'noWorkspace': return { text: NO_WORKSPACE_TEXT };
	}
}

/** A card's answer, or `undefined` while it has none. */
export function answerOf(q: AssistantQuestionView, choice: Choice | undefined): string | undefined {
	if (!choice) {
		return undefined;
	}
	const other = choice.other ? choice.otherText.trim() : '';
	if (choice.other && !other) {
		return undefined;
	}
	const parts = q.multiSelect ? [...choice.labels, ...(other ? [other] : [])] : [other || choice.labels[0]].filter((p): p is string => !!p);
	return parts.length ? parts.join(', ') : undefined;
}

/**
 * Story 6: rpcn-design's existing-note question as two buttons (no Other, no "(My pick)"): each answers
 * with its option's own label.
 */
function ExistingNoteQuestion({ questions, choice, post }: {
	readonly questions: AssistantQuestionsView; readonly choice: { readonly update: string; readonly leave: string }; readonly post: (m: AssistantWebviewMessage) => void;
}) {
	const q = questions.questions[0];
	return (
		<div className="rpcn-assistant-questions rpcn-assistant-existing-note" role="group" aria-label={q.header || q.question}>
			<p className="rpcn-assistant-question">{q.question}</p>
			<div className="rpcn-assistant-actions">
				<button type="button" onClick={() => post({ type: 'answered', id: questions.id, answers: [choice.update] })}>{UPDATE_IT_LABEL}</button>
				<button type="button" className="rpcn-assistant-secondary" onClick={() => post({ type: 'answered', id: questions.id, answers: [choice.leave] })}>{LEAVE_IT_LABEL}</button>
			</div>
		</div>
	);
}

/** Story 6: which stages are ticked (Design, Author, Test, in `STAGES` order). */
export function stageTicks(stage: AssistantStageView): readonly boolean[] {
	return [stage.design, stage.author, stage.test];
}

/** Story 13: a stage's label: Author of an attached pipeline that exists is "Author (existing)" (its tick before it). */
export function stageLabel(stage: string, done: boolean, attached: boolean): string {
	return stage === 'Author' && done && attached ? `${stage}${EXISTING_SUFFIX}` : stage;
}

function QuestionCards({ questions, post }: { readonly questions: AssistantQuestionsView; readonly post: (m: AssistantWebviewMessage) => void }) {
	const existing = existingNoteChoice(questions);
	return existing ? <ExistingNoteQuestion questions={questions} choice={existing} post={post} /> : <ChoiceCards questions={questions} post={post} />;
}

function ChoiceCards({ questions, post }: { readonly questions: AssistantQuestionsView; readonly post: (m: AssistantWebviewMessage) => void }) {
	const [choices, setChoices] = useState<Choice[]>(() => initialChoices(questions));
	useEffect(() => setChoices(initialChoices(questions)), [questions.id]);
	const answers = questions.questions.map((q, i) => answerOf(q, choices[i]));
	const complete = answers.every((a) => a !== undefined);
	const set = (index: number, next: Choice) => setChoices((c) => c.map((x, i) => (i === index ? next : x)));
	const submit = (e: FormEvent) => {
		e.preventDefault();
		if (complete) {
			post({ type: 'answered', id: questions.id, answers: answers as string[] });
		}
	};
	return (
		<form className="rpcn-assistant-questions" onSubmit={submit}>
			{questions.questions.map((q, qi) => {
				const choice = choices[qi] ?? { labels: [], other: false, otherText: '' };
				const type = q.multiSelect ? 'checkbox' : 'radio';
				const name = `q-${questions.id}-${qi}`;
				return (
					<fieldset className="rpcn-assistant-card" key={qi}>
						<legend>{q.header || `Question ${qi + 1}`}</legend>
						<p className="rpcn-assistant-question">{q.question}</p>
						{q.options.map((o) => {
							const checked = choice.labels.includes(o.label);
							return (
								<label className={`rpcn-assistant-option${o.pick ? ' rpcn-assistant-pick' : ''}`} key={o.label}>
									<input
										type={type}
										name={name}
										value={o.label}
										checked={checked}
										onChange={() => set(qi, q.multiSelect
											? { ...choice, labels: checked ? choice.labels.filter((l) => l !== o.label) : [...choice.labels, o.label] }
											: { ...choice, labels: [o.label], other: false })}
									/>
									<span className="rpcn-assistant-option-label">{o.label}</span>
									{o.description ? <span className="rpcn-assistant-option-description">{o.description}</span> : null}
								</label>
							);
						})}
						<label className="rpcn-assistant-option rpcn-assistant-other">
							<input
								type={type}
								name={name}
								value={OTHER_LABEL}
								checked={choice.other}
								onChange={() => set(qi, q.multiSelect ? { ...choice, other: !choice.other } : { ...choice, labels: [], other: true })}
							/>
							<span className="rpcn-assistant-option-label">{OTHER_LABEL}</span>
							<input
								type="text"
								className="rpcn-assistant-other-text"
								aria-label={`${OTHER_LABEL}: ${q.header || q.question}`}
								placeholder={OTHER_PLACEHOLDER}
								value={choice.otherText}
								onChange={(e) => set(qi, { ...choice, other: true, labels: q.multiSelect ? choice.labels : [], otherText: e.target.value })}
							/>
						</label>
					</fieldset>
				);
			})}
			<button type="submit" disabled={!complete}>{SEND_ANSWERS_LABEL}</button>
		</form>
	);
}

function AccessPanel({ access, platform, skillsProblem, runtime, details, post }: {
	readonly access: Exclude<AssistantAccess, 'ready'>; readonly platform: string | null; readonly skillsProblem: SkillsPathProblem | null;
	readonly runtime: AssistantRuntimeView; readonly details: AccessDetails; readonly post: (m: AssistantWebviewMessage) => void;
}) {
	const panel = accessPanel(access, platform, skillsProblem, runtime, details);
	return (
		<section className="rpcn-assistant-state" role="status">
			<p className="rpcn-assistant-state-body">{panel.text}</p>
			{panel.button ? <button type="button" onClick={() => post(panel.button!.message)}>{panel.button.label}</button> : null}
		</section>
	);
}

export function AssistantView({ post }: { readonly post: (m: AssistantWebviewMessage) => void }) {
	const [state, setState] = useState<AssistantStateMessage | null>(null);
	const [text, setText] = useState('');
	useEffect(() => {
		const listener = (e: MessageEvent) => {
			const m = parseAssistantHostMessage(e.data);
			if (m) {
				setState(m);
			}
		};
		window.addEventListener('message', listener);
		post({ type: 'ready' });
		return () => window.removeEventListener('message', listener);
	}, [post]);
	// Manual check 3: Ctrl/Cmd+C and the context menu's Copy go through the host (see `copiedText`).
	const rootRef = useRef<HTMLDivElement>(null);
	useEffect(() => {
		const onCopy = (e: ClipboardEvent) => {
			const text = copiedText(document, rootRef.current);
			if (text) {
				e.preventDefault();
				post({ type: 'copyText', text });
			}
		};
		document.addEventListener('copy', onCopy);
		return () => document.removeEventListener('copy', onCopy);
	}, [post]);
	const copy = useCallback((text: string) => {
		if (text !== '') {
			post({ type: 'copyText', text: text.slice(0, MAX_COPY_CHARS) });
		}
	}, [post]);

	const busy = state?.status === 'running' || state?.status === 'question' || state?.status === 'approval';
	// Story 8.3: a run's unreachable shows in its failed turn (the last); a Test connection's above the transcript.
	const last = state?.turns.at(-1);
	const inTurn = state?.access === 'unreachable' && state.accessOrigin === 'run' && last?.outcome === 'error';
	const accessPanelOf = (s: AssistantStateMessage) => (s.access !== 'ready' ? (
		<AccessPanel
			access={s.access} platform={s.platform} skillsProblem={s.skillsProblem} runtime={s.runtime}
			details={{ modelNotAllowed: s.modelNotAllowed, host: s.host, message: s.accessMessage }} post={post}
		/>
	) : null);
	const panel = state ? (
		<>
			{!inTurn ? accessPanelOf(state) : null}
			{state.skills === 'local' && state.access !== 'unavailable' ? <p className="rpcn-assistant-skills">{LOCAL_SKILLS_TEXT}</p> : null}
			{state.skills === 'latest' && state.skillsLatest && state.access !== 'unavailable'
				? <p className="rpcn-assistant-skills">{latestSkillsText(state.skillsLatest.sha, state.skillsLatest.date)}</p> : null}
		</>
	) : null;
	const live = state?.questions ? <QuestionCards key={state.questions.id} questions={state.questions} post={post} /> : null;

	return (
		<CopyContext.Provider value={copy}>
		<div className="rpcn-assistant" ref={rootRef}>
			<header className="rpcn-assistant-header">
				<h1 className="rpcn-assistant-title">{HEADER_TITLE}</h1>
				{state && (state.turns.length > 0 || busy) ? (
					<button type="button" className="rpcn-assistant-new" aria-label={NEW_CONVERSATION_LABEL} title={NEW_CONVERSATION_LABEL} onClick={() => post({ type: 'newConversation' })}>
						<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" aria-hidden="true"><path d="M8 3v10M3 8h10" /></svg>
					</button>
				) : null}
			</header>
			{state ? (
				<nav className="rpcn-assistant-stages" aria-label="Stages">
					<ol>
						{STAGES.map((stage, i) => {
							const done = stageTicks(state.stage)[i] === true;
							return (
								<li key={stage} className={`rpcn-assistant-stage${done ? ' rpcn-assistant-stage-done' : ''}`}>
									{done ? <span className="rpcn-assistant-stage-check" aria-label="done">✓ </span> : null}
									{stageLabel(stage, done, state.attachment !== null)}
								</li>
							);
						})}
					</ol>
					{state.folder ? <span className="rpcn-assistant-folder" title="Target folder">{state.folder}</span> : null}
				</nav>
			) : null}
			{state ? (
				<Transcript
					state={state}
					panel={panel}
					live={live}
					turnPanel={state && inTurn ? accessPanelOf(state) : null}
					post={post}
					insert={(command) => setText(`/${command} `)}
					fill={setText}
				/>
			) : null}
			{/* Review 4: the composer (and Stop) whenever a run is going, whatever the access says now. */}
			{state && (state.access === 'ready' || state.access === 'unreachable' || busy)
				? <Composer text={text} setText={setText} busy={busy} model={state.model} buildHint={state.buildHint} testHint={state.testHint} changeHint={state.changeHint} askHint={state.askHint} unitTestsNote={state.unitTestsNote ?? null} attachment={state.attachment} post={post} /> : null}
		</div>
		</CopyContext.Provider>
	);
}
