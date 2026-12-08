// Story 8.5: an approval as a card in the current turn, under its step row (`StepRows.tsx` places it; one
// card per open approval): what the call does, its full command, URL or file (selectable, with Copy
// command, or Copy path for a write), and Allow once, Allow `<key>` for this session (only for a call with
// a session key; otherwise "This command always asks.") and Deny. Focus moves to a card when it appears,
// unless focus is already somewhere (the composer, an earlier card); Escape on it is Deny. Every text arrives masked from
// the host. Theme colours only. Story 14: an approval with an `edit` is a diff card instead: "Edit N · <file>", Open
// diff, the hunk (its removed lines, then its added ones) and Apply / Skip (no session choice); Escape is Skip.

import { useEffect, useRef, type KeyboardEvent } from 'react';
import {
	APPLY_LABEL, editHeaderText, OPEN_DIFF_LABEL, REPLACES_EVERY_TEXT, SKIP_LABEL, type AssistantEditView,
	ALLOW_ONCE_LABEL, ALLOW_SESSION_PREFIX, ALLOW_SESSION_SUFFIX, allowSessionLabel, ALWAYS_ASKS_TEXT, COPY_COMMAND_LABEL, COPY_PATH_LABEL, DENY_LABEL,
	type AssistantApprovalDecision, type AssistantApprovalView, type AssistantWebviewMessage,
} from '../../../src/shared/assistantProtocol';
import { CopyButton } from './CopyButton';

/**
 * Story 14: a hunk's lines: the lines both sides start and end with once, as context; between them `-` for the
 * text it replaces and `+` for its replacement (a final newline adds no line).
 */
export function hunkLines(edit: Pick<AssistantEditView, 'oldText' | 'newText'>): { readonly kind: 'context' | 'removed' | 'added'; readonly text: string }[] {
	const lines = (text: string) => (text === '' ? [] : text.replace(/\n$/, '').split('\n'));
	const a = lines(edit.oldText);
	const b = lines(edit.newText);
	let head = 0;
	while (head < a.length && head < b.length && a[head] === b[head]) {
		head++;
	}
	let tail = 0;
	while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) {
		tail++;
	}
	const ctx = (text: string) => ({ kind: 'context' as const, text });
	return [
		...a.slice(0, head).map(ctx),
		...a.slice(head, a.length - tail).map((text) => ({ kind: 'removed' as const, text })),
		...b.slice(head, b.length - tail).map((text) => ({ kind: 'added' as const, text })),
		...a.slice(a.length - tail).map(ctx),
	];
}

/** Story 14: the diff card of a change turn's Edit. */
function DiffCard({ approval, edit, post }: { readonly approval: AssistantApprovalView; readonly edit: AssistantEditView; readonly post: (m: AssistantWebviewMessage) => void }) {
	const ref = useRef<HTMLElement>(null);
	useEffect(() => {
		const active = ref.current?.ownerDocument.activeElement;
		if (!active || active === ref.current?.ownerDocument.body) {
			ref.current?.focus();
		}
	}, [approval.id]);
	const decide = (decision: AssistantApprovalDecision) => post({ type: 'approvalDecided', id: approval.id, decision });
	const onKeyDown = (e: KeyboardEvent) => {
		if (e.key === 'Escape') {
			e.preventDefault();
			e.stopPropagation();
			decide('deny');
		}
	};
	const header = editHeaderText(edit.index, edit.file);
	return (
		<section
			className="rpcn-assistant-approval rpcn-assistant-diff-card"
			role="group"
			aria-label={header}
			aria-description={approvalLead(approval.summary)}
			data-approval={approval.id}
			tabIndex={-1}
			ref={ref}
			onKeyDown={onKeyDown}
		>
			<p className="rpcn-assistant-diff-head">
				<span className="rpcn-assistant-diff-title">{header}</span>
				<button type="button" className="rpcn-assistant-link rpcn-assistant-open-diff" onClick={() => post({ type: 'openEditDiff', id: approval.id })}>{OPEN_DIFF_LABEL}</button>
				{approval.detail ? <CopyButton label={COPY_PATH_LABEL} text={approval.detail} /> : null}
			</p>
			{edit.replaceAll ? <p className="rpcn-assistant-approval-always rpcn-assistant-replace-all">{REPLACES_EVERY_TEXT}</p> : null}
			<pre className="rpcn-assistant-hunk"><code>
				{hunkLines(edit).map((l, i) => (
					<span key={i} className={`rpcn-assistant-hunk-line rpcn-assistant-hunk-${l.kind}`}>{l.kind === 'removed' ? '-' : l.kind === 'added' ? '+' : ' '}{l.text}{'\n'}</span>
				))}
			</code></pre>
			<div className="rpcn-assistant-approval-buttons">
				<button type="button" className="rpcn-assistant-apply" onClick={() => decide('once')}>{APPLY_LABEL}</button>
				<button type="button" className="rpcn-assistant-skip rpcn-assistant-secondary" onClick={() => decide('deny')}>{SKIP_LABEL}</button>
			</div>
		</section>
	);
}

/** The card's lead line. */
export function approvalLead(summary: string): string {
	return `The assistant asks to ${summary}.`;
}

export function ApprovalCard({ approval, post }: { readonly approval: AssistantApprovalView; readonly post: (m: AssistantWebviewMessage) => void }) {
	return approval.edit ? <DiffCard approval={approval} edit={approval.edit} post={post} /> : <AskCard approval={approval} post={post} />;
}

function AskCard({ approval, post }: { readonly approval: AssistantApprovalView; readonly post: (m: AssistantWebviewMessage) => void }) {
	const ref = useRef<HTMLElement>(null);
	useEffect(() => {
		const active = ref.current?.ownerDocument.activeElement;
		if (!active || active === ref.current?.ownerDocument.body) {
			ref.current?.focus();
		}
	}, [approval.id]);
	const decide = (decision: AssistantApprovalDecision) => post({ type: 'approvalDecided', id: approval.id, decision });
	const onKeyDown = (e: KeyboardEvent) => {
		if (e.key === 'Escape') {
			e.preventDefault();
			e.stopPropagation();
			decide('deny');
		}
	};
	const key = approval.sessionKey;
	return (
		<section
			className="rpcn-assistant-approval"
			role="group"
			aria-label={approvalLead(approval.summary)}
			data-approval={approval.id}
			tabIndex={-1}
			ref={ref}
			onKeyDown={onKeyDown}
		>
			<p className="rpcn-assistant-approval-summary">{approvalLead(approval.summary)}</p>
			{approval.detail ? (
				<div className="rpcn-assistant-approval-detail">
					<pre><code>{approval.detail}</code></pre>
					<CopyButton label={approval.write ? COPY_PATH_LABEL : COPY_COMMAND_LABEL} text={approval.detail} />
				</div>
			) : null}
			{key === null ? <p className="rpcn-assistant-approval-always">{ALWAYS_ASKS_TEXT}</p> : null}
			<div className="rpcn-assistant-approval-buttons">
				<button type="button" className="rpcn-assistant-allow-once" onClick={() => decide('once')}>{ALLOW_ONCE_LABEL}</button>
				{key !== null ? (
					<button type="button" className="rpcn-assistant-allow-session rpcn-assistant-secondary" aria-label={allowSessionLabel(key)} onClick={() => decide('session')}>
						{ALLOW_SESSION_PREFIX}<code>{key}</code>{ALLOW_SESSION_SUFFIX}
					</button>
				) : null}
				<button type="button" className="rpcn-assistant-deny rpcn-assistant-secondary" onClick={() => decide('deny')}>{DENY_LABEL}</button>
			</div>
		</section>
	);
}

/** Open approvals, oldest first. */
export function ApprovalCards({ approvals, post }: { readonly approvals: readonly AssistantApprovalView[]; readonly post: (m: AssistantWebviewMessage) => void }) {
	if (approvals.length === 0) {
		return null;
	}
	return (
		<div className="rpcn-assistant-approvals">
			{approvals.map((a) => <ApprovalCard key={a.id} approval={a} post={post} />)}
		</div>
	);
}
