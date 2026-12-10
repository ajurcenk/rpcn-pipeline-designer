// The chat's transcript (story 8.12): before any turn, the panel saying why a request cannot start (with
// its one button) and the "Skills: local copy" line; then the turns, oldest first, the latest with what
// its run needs now (`live`) and the run's error line (story 8.3: and after it, `turnPanel`: the
// unreachable state's panel). An error with no turn to hold it stands alone. Story 13: an attached pipeline's
// start chips (Describe this pipeline, Explain it, Test it; epic 9 story 2: Write unit tests, its hint as a tooltip
// even while on) after the turns, while no run went on it. Story 14: Change it… puts `/change ` in the composer (the
// request is typed there).

import type { ReactNode } from 'react';
import { ATTACHED_EMPTY_TEXT, type AssistantCommand, type AssistantStateMessage, type AssistantWebviewMessage } from '../../../src/shared/assistantProtocol';
import { Turn } from './Turn';

export const EMPTY_TEXT = 'Describe the pipeline you want. Type / for the commands.';

export function Transcript({ state, panel, live, turnPanel, post, insert, fill }: {
	readonly state: AssistantStateMessage;
	/** The access panel and the skills line (`null`: none). */
	readonly panel: ReactNode;
	readonly live: ReactNode;
	/** Story 8.3: a panel for the latest turn, after its error line (`null`: none). */
	readonly turnPanel?: ReactNode;
	readonly post: (m: AssistantWebviewMessage) => void;
	readonly insert: (command: AssistantCommand) => void;
	/** Story 6: puts text in the composer. */
	readonly fill?: (text: string) => void;
}) {
	const last = state.turns.at(-1);
	const loneError = state.error && !(last && last.outcome === 'error') ? state.error : null;
	return (
		<div className="rpcn-assistant-transcript" aria-label="Conversation">
			{panel}
			{state.turns.length === 0 && (state.access === 'ready' || state.access === 'unreachable')
				? <p className="rpcn-assistant-empty">{state.attachment ? ATTACHED_EMPTY_TEXT : EMPTY_TEXT}</p> : null}
			{state.turns.map((t) => (
				<Turn
					key={t.id}
					turn={t}
					latest={t === last}
					live={t === last && t.outcome === 'running' ? live : undefined}
					error={t === last ? state.error : null}
					after={t === last ? turnPanel : undefined}
					post={post}
					insert={insert}
					fill={fill}
				/>
			))}
			{state.startChips.length > 0 ? (
				<div className="rpcn-assistant-chips rpcn-assistant-start-chips" aria-label="Start">
					{state.startChips.map((c) => (
						<button
							type="button"
							key={c.id}
							className="rpcn-assistant-chip"
							disabled={!c.enabled}
							title={c.hint ?? undefined}
							aria-description={c.hint ?? undefined}
							onClick={() => (c.id === 'change' ? insert('change') : post({ type: 'startChipClicked', chip: c.id }))}
						>
							{c.label}
						</button>
					))}
				</div>
			) : null}
			{loneError ? <p className="rpcn-assistant-error" role="alert">{loneError}</p> : null}
		</div>
	);
}
