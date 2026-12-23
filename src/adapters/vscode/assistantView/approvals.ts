// Story 81: the open questions and approvals (split out of `assistantView.ts`; story 8.5, review 5, manual checks
// 1–4). It owns the open questions and approvals by id (oldest first) and the session memory: the keys (shell keys,
// write tool names) the user allowed for this session, in memory only, for the window's life (New conversation keeps
// it; a reload empties it). The view's host events open and withdraw them through its methods, never its maps.

import {
	askedText, capDetail, isPick, MAX_QA, type AssistantApprovalDecision, type AssistantApprovalView, type AssistantEditView, type AssistantStatus, type AssistantStepApproval,
} from '../../../shared/assistantProtocol';
import type { AssistantHost, AssistantQuestion } from '../../assistant/host';
import { relativePosix } from '../../assistant/rules';
import { addStep, recordDecision, stepApproval } from './turns';
import { WRITE_TOOL_NAMES, type OpenApproval, type StepDecision, type Turn, type ViewContext } from './viewTypes';

export class Approvals {
	/** Review 5: the open questions and approvals by id, oldest first (the oldest question's cards are shown). */
	private readonly openQuestions = new Map<string, readonly AssistantQuestion[]>();
	private readonly openApprovals = new Map<string, OpenApproval>();
	/**
	 * Story 8.5: the session memory: the keys (shell keys, write tool names) the user allowed for this
	 * session. In memory only, for the window's life: New conversation keeps it; a reload empties it.
	 */
	private readonly sessionApprovals = new Set<string>();

	constructor(private readonly ctx: Pick<ViewContext, 'options' | 'post' | 'mask' | 'now' | 'current' | 'host' | 'setStatus' | 'nextStepId' | 'dropPendingContent'>) {}

	/** Story 8.5, test seam: the keys allowed for this session, in the order allowed. */
	sessionKeys(): readonly string[] {
		return [...this.sessionApprovals];
	}

	/** Story 8.5, test seam: the session memory emptied (as a reload empties it). */
	forgetSessionForTest(): void {
		this.sessionApprovals.clear();
	}

	/** Story 8.5: whether the session memory holds `key` (the host allows the call without a card). */
	isRemembered(key: string): boolean {
		return this.sessionApprovals.has(key);
	}

	/** The oldest open question round (its cards are shown), or none. */
	firstQuestion(): { readonly id: string; readonly asked: readonly AssistantQuestion[] } | undefined {
		const first = [...this.openQuestions][0];
		return first ? { id: first[0], asked: first[1] } : undefined;
	}

	/** An open approval by id (`undefined`: none open). */
	approval(id: string): OpenApproval | undefined {
		return this.openApprovals.get(id);
	}

	/** A host's `question`: its round is open until answered or withdrawn. */
	openQuestion(id: string, questions: readonly AssistantQuestion[]): void {
		this.openQuestions.set(id, questions);
	}

	/** A host's `approval`: its card is open until decided or withdrawn. */
	openApproval(id: string, open: OpenApproval): void {
		this.openApprovals.set(id, open);
	}

	/** Review 5: the agent no longer waits for it (its request was aborted). */
	withdraw(id: string): void {
		this.openQuestions.delete(id);
		this.openApprovals.delete(id);
		this.ctx.dropPendingContent(id);
	}

	/** Review 5: while a run goes, `approval` while any approval is open, else `question` while any question is, else `running`. */
	openStatus(): AssistantStatus {
		return this.openApprovals.size > 0 ? 'approval' : this.openQuestions.size > 0 ? 'question' : 'running';
	}

	closeOpen(): void {
		this.openQuestions.clear();
		this.openApprovals.clear();
	}

	/** Manual check 4: starts or stops the current turn's waiting time as questions and approvals open and close. */
	trackWaiting(): void {
		const t = this.ctx.current();
		if (!t || t.endedAt !== undefined) {
			return;
		}
		const waiting = this.openQuestions.size + this.openApprovals.size > 0;
		if (waiting && t.waitingSince === undefined) {
			t.waitingSince = this.ctx.now();
		} else if (!waiting && t.waitingSince !== undefined) {
			t.waitedMs += this.ctx.now() - t.waitingSince;
			t.waitingSince = undefined;
		}
	}

	/** Story 8.5: the turn's open approvals, oldest first, masked. */
	approvalsOf(t: Turn): AssistantApprovalView[] {
		const mask = (text: string) => this.ctx.mask(text);
		const out: AssistantApprovalView[] = [];
		for (const [id, a] of this.openApprovals) {
			if (a.turn === t) {
				// Under its tool's step row, else under its own row ("Asks to …"), else after the steps.
				const stepId = a.stepId && t.steps.some((s) => s.id === a.stepId) ? a.stepId : t.steps.some((s) => s.id === id) ? id : null;
				// Story 14: a diff card's hunk.
				const edit: AssistantEditView | undefined = a.edit ? {
					index: a.edit.index, file: mask(relativePosix(t.workspace, a.edit.file)),
					oldText: capDetail(mask(a.edit.hunk.oldString)), newText: capDetail(mask(a.edit.hunk.newString)),
					...(a.edit.hunk.replaceAll === true ? { replaceAll: true } : {}),
				} : undefined;
				out.push({
					id, summary: mask(a.summary), detail: a.detail === undefined ? null : capDetail(mask(a.detail)), sessionKey: a.sessionKey === null ? null : mask(a.sessionKey),
					stepId, write: WRITE_TOOL_NAMES.has(a.tool), ...(edit ? { edit } : {}),
				});
			}
		}
		return out;
	}

	/**
	 * Story 8.5: an approval card's decision: `once` and `session` allow the call (`session` remembers its
	 * key first, when it has one), `deny` denies it. Its step row records the outcome. Ignored for an
	 * approval no longer open (decided, withdrawn, or its run ended).
	 */
	decideApproval(id: string, decision: AssistantApprovalDecision): boolean {
		const open = this.openApprovals.get(id);
		const host = this.ctx.host();
		if (!open || !host || open.turn !== this.ctx.current()) {
			return false;
		}
		const remember = decision === 'session' && open.sessionKey !== null;
		if (remember) {
			this.sessionApprovals.add(open.sessionKey!);
			this.ctx.options.log(`Assistant: ${this.ctx.mask(open.sessionKey!)} allowed for this session.`);
		}
		// `session` without a key cannot be remembered: it is Allow once.
		this.settleApproval(host, id, open, decision === 'session' && !remember ? 'once' : decision);
		if (remember) {
			// The other open cards with the same key are allowed by it now.
			for (const [other, a] of [...this.openApprovals]) {
				if (a.sessionKey === open.sessionKey) {
					this.settleApproval(host, other, a, 'session');
				}
			}
		}
		this.ctx.setStatus(this.openStatus());
		this.ctx.post();
		return true;
	}

	/** Story 8.5: one open approval decided: closed, its step row's outcome recorded, the host told. */
	private settleApproval(host: AssistantHost, id: string, open: OpenApproval, decision: AssistantApprovalDecision): void {
		this.openApprovals.delete(id);
		this.ctx.dropPendingContent(id);
		// Story 14: a diff card is applied or skipped (and the turn counts the skipped ones).
		if (open.edit && decision === 'deny') {
			open.turn.skippedEdits++;
		}
		const approval: AssistantStepApproval = open.edit ? (decision === 'deny' ? 'skipped' : 'applied') : decision;
		const outcome: StepDecision = { approval, detail: open.detail ?? open.summary };
		const own = open.turn.steps.findIndex((s) => s.id === id);
		if (own >= 0) {
			open.turn.steps[own] = { ...open.turn.steps[own], mark: decision === 'deny' ? 'failed' : 'ok', result: '', ...stepApproval(outcome) };
			open.turn.view = undefined;
		} else if (open.stepId) {
			recordDecision(open.turn, open.stepId, outcome);
		}
		host.approve(id, decision);
	}

	/** A question round's answers (by card index): its step row says what came of it, the host gets them. */
	answered(id: string, answers: readonly string[]): void {
		const asked = this.openQuestions.get(id);
		const host = this.ctx.host();
		const turn = this.ctx.current();
		if (!asked || !host || !turn || answers.length !== asked.length || answers.some((a) => a.trim() === '')) {
			return;
		}
		// Review 20: the answers come by card index, and go back under each question's own (unmasked) text.
		const back: Record<string, string> = {};
		asked.forEach((q, i) => {
			back[q.question] = answers[i];
		});
		this.openQuestions.delete(id);
		this.ctx.setStatus(this.openStatus());
		// Manual check 1: the question's own step row says what came of it (no second "Answered" row).
		const kept = asked.filter((q, i) => q.options.some((o) => isPick(o.label) && o.label === answers[i])).length;
		const label = askedText(asked.length, kept);
		// Manual check (8.3): the round kept on its step, so the history shows what was asked and answered.
		const qa = asked.slice(0, MAX_QA).map((q, i) => {
			const pick = q.options.find((o) => isPick(o.label))?.label ?? null;
			return { header: q.header, question: q.question, pick, answer: answers[i], kept: pick !== null && pick === answers[i] };
		});
		let at = -1;
		for (let i = turn.steps.length - 1; i >= 0 && at < 0; i--) {
			if (turn.steps[i].mark === 'running' && turn.steps[i].label.startsWith('Asking ')) {
				at = i;
			}
		}
		if (at >= 0) {
			turn.steps[at] = { ...turn.steps[at], label, qa };
			turn.view = undefined;
		} else {
			addStep(turn, { id: this.ctx.nextStepId(), label, mark: 'info', result: '', qa });
		}
		host.answer(id, back);
		this.ctx.post();
	}
}
