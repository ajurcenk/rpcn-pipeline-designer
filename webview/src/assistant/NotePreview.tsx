// Story 6 (the Design stage, complete): the note preview card, under the reply of the turn that wrote or
// found the design note. Its file name (a click opens the note), its status badge, and "Open decisions":
// the blocking ones first, marked, each with Answer… (which puts `/design <question> — ` in the composer
// for the user to complete); then the non-blocking ones with their picks, each with Change… (manual check:
// the same fill, so the user can override a pick the skill made). None: "No open decisions."
// Story 6 (manual check): Compare with previous version, when the conversation keeps the note's copy from
// before the latest turn that changed it: one diff of that copy (empty when that turn created it) ↔ the note now. Every text comes masked from the host. Theme colours only.
// Story 8.7: an Author turn's card also lists "Deviations from the note", the rows the turn added (section,
// what, why), or "No deviation from the note.".

import {
	ANSWER_LABEL, answerText, BLOCKING_LABEL, CHANGE_LABEL, COMPARE_PREVIOUS_LABEL, DEVIATIONS_TITLE, NO_DEVIATION_TEXT, NO_OPEN_DECISIONS_TEXT, OPEN_DECISIONS_TITLE, OPEN_NOTE_ACTION, PICKED_LABEL, type AssistantNotePreviewView, type AssistantWebviewMessage,
} from '../../../src/shared/assistantProtocol';
import { NoteStatus } from './FileRows';

export function NotePreview({ turn, preview, post, fill }: {
	readonly turn: string;
	readonly preview: AssistantNotePreviewView;
	readonly post: (m: AssistantWebviewMessage) => void;
	/** Puts text in the composer (Answer…). */
	readonly fill: (text: string) => void;
}) {
	const blocking = preview.decisions.filter((d) => d.blocking);
	const others = preview.decisions.filter((d) => !d.blocking);
	return (
		<section className="rpcn-assistant-note-card" aria-label={`Design note ${preview.file}`}>
			<p className="rpcn-assistant-note-card-head">
				<button type="button" className="rpcn-assistant-note-card-file" title={`Open ${preview.file}`} onClick={() => post({ type: 'turnAction', turn, action: OPEN_NOTE_ACTION })}>
					{preview.file}
				</button>
				<NoteStatus status={preview.status} />
				{preview.canComparePrevious ? (
					<button type="button" className="rpcn-assistant-link rpcn-assistant-note-card-compare" onClick={() => post({ type: 'compareNotePrevious', turn })}>{COMPARE_PREVIOUS_LABEL}</button>
				) : null}
			</p>
			<p className="rpcn-assistant-note-card-title">{OPEN_DECISIONS_TITLE}</p>
			{preview.decisions.length === 0 ? <p className="rpcn-assistant-note-card-none">{NO_OPEN_DECISIONS_TEXT}</p> : (
				<ul className="rpcn-assistant-decisions">
					{blocking.map((d, i) => (
						<li key={`b${i}`} className="rpcn-assistant-decision rpcn-assistant-decision-blocking">
							<span className="rpcn-assistant-decision-mark">{BLOCKING_LABEL}</span>
							<span className="rpcn-assistant-decision-text">{d.text}</span>
							<button type="button" className="rpcn-assistant-secondary rpcn-assistant-answer" aria-label={`${ANSWER_LABEL} ${d.text}`} onClick={() => fill(answerText(d.text))}>
								{ANSWER_LABEL}
							</button>
						</li>
					))}
					{others.map((d, i) => (
						<li key={`n${i}`} className="rpcn-assistant-decision">
							<span className="rpcn-assistant-decision-text">{d.text}</span>
							<button type="button" className="rpcn-assistant-secondary rpcn-assistant-answer" aria-label={`${CHANGE_LABEL} ${d.text}`} onClick={() => fill(answerText(d.text))}>
								{CHANGE_LABEL}
							</button>
							{d.pick !== null ? <span className="rpcn-assistant-decision-pick">{PICKED_LABEL} {d.pick}</span> : null}
						</li>
					))}
				</ul>
			)}
			{preview.deviations !== null ? (
				<>
					<p className="rpcn-assistant-note-card-title">{DEVIATIONS_TITLE}</p>
					{preview.deviations.length === 0 ? <p className="rpcn-assistant-note-card-none">{NO_DEVIATION_TEXT}</p> : (
						<ul className="rpcn-assistant-deviations">
							{preview.deviations.map((d, i) => (
								<li key={`d${i}`} className="rpcn-assistant-deviation">
									<span className="rpcn-assistant-deviation-section">{d.section}</span>
									<span className="rpcn-assistant-deviation-what">{d.what}</span>
									{d.why ? <span className="rpcn-assistant-deviation-why">{d.why}</span> : null}
								</li>
							))}
						</ul>
					)}
				</>
			) : null}
		</section>
	);
}
