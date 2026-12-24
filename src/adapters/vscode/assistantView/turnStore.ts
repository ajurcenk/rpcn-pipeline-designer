// Story 83: the conversation's one turn store (the turns, the turn of the run going now, the status and the error
// line, and the turn and step counters). The view's `state()`, its `ViewContext` (`turns`, `turn`, `current`,
// `setStatus`, `nextStepId`) and the runner all hold this same object and read and write its fields live: nobody
// keeps a copy, so a reassigned `turns` (the runtime-missing filter, New conversation) is seen everywhere.

import type { AssistantStatus } from '../../../shared/assistantProtocol';
import type { Turn } from './viewTypes';

export interface TurnStore {
	/** Story 8.12: the conversation, oldest first. */
	turns: Turn[];
	/** The turn of the run going now. */
	current: Turn | undefined;
	status: AssistantStatus;
	/** The run's error line (unmasked; `null`: none). */
	error: string | null;
	turnSeq: number;
	stepSeq: number;
}

/** An empty conversation, idle. */
export function newTurnStore(): TurnStore {
	return { turns: [], current: undefined, status: 'idle', error: null, turnSeq: 0, stepSeq: 0 };
}

/** The store's turn by its id (`undefined`: none). */
export function findTurn(store: TurnStore, id: string): Turn | undefined {
	return store.turns.find((t) => t.id === id);
}

/** A new progress step's id (`p<N>`). */
export function nextStepId(store: TurnStore): string {
	return `p${++store.stepSeq}`;
}

/** The turn taken out of the conversation (`turns` reassigned in the store, as every holder sees it). */
export function dropTurn(store: TurnStore, turn: Turn): void {
	store.turns = store.turns.filter((t) => t !== turn);
}
