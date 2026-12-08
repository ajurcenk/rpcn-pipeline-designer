// The files a turn changed (story 8.12): each with its +N/−N; a click opens its diff against the copy
// from before the turn while that copy is kept (until Keep or Undo); a file over 1 MB says "too large to
// undo", with no diff. Story 13: a describe turn's pipeline row says "unchanged" (no counts, no diff). Story 6 (manual check): a row is clickable while its copy is kept (`viewable`:
// after Keep and later Sends too, until New conversation; never for an undone turn). Manual check 1: the design note's row also shows its status badge.

// Story 14: a change turn's note row also says how many Deviations rows the turn added ("1 deviation added").

import { deviationsAddedText, TOO_LARGE_TEXT, UNCHANGED_TEXT, type AssistantFileView, type AssistantNoteView } from '../../../src/shared/assistantProtocol';

/** Manual check 1: the design note's status badge (`ready`, `draft`, …). */
export function NoteStatus({ status }: { readonly status: string | null }) {
	return <span className={`rpcn-assistant-note-status rpcn-assistant-status-${status ?? 'none'}`}>{status ?? 'no status'}</span>;
}

function Counts({ file }: { readonly file: AssistantFileView }) {
	if (file.tooLarge) {
		return <span className="rpcn-assistant-file-large">{TOO_LARGE_TEXT}</span>;
	}
	// Story 13: the described pipeline, byte-identical.
	if (file.unchanged) {
		return <span className="rpcn-assistant-file-unchanged">{UNCHANGED_TEXT}</span>;
	}
	return (
		<span className="rpcn-assistant-file-counts">
			<span className="rpcn-assistant-added">+{file.added}</span>
			<span className="rpcn-assistant-removed">−{file.removed}</span>
			{file.created ? <span className="rpcn-assistant-file-new">new</span> : null}
			{file.deviations ? <span className="rpcn-assistant-file-deviations">{deviationsAddedText(file.deviations)}</span> : null}
		</span>
	);
}

export function FileRows({ files, clickable, open, note = null }: {
	readonly files: readonly AssistantFileView[]; readonly clickable: boolean; readonly open: (path: string) => void;
	/** The turn's design note: its row also shows its status. */
	readonly note?: AssistantNoteView | null;
}) {
	if (files.length === 0) {
		return null;
	}
	return (
		<ul className="rpcn-assistant-files" aria-label="Files changed">
			{files.map((f) => (
				<li key={f.path} className="rpcn-assistant-file">
					{clickable && f.viewable && !f.tooLarge ? (
						<button type="button" className="rpcn-assistant-file-open" title={`Open the diff of ${f.path}`} onClick={() => open(f.path)}>
							<span className="rpcn-assistant-file-path">{f.path}</span>
							<span className="rpcn-assistant-file-end">
								{note?.file === f.path ? <NoteStatus status={note.status} /> : null}
								<Counts file={f} />
							</span>
						</button>
					) : (
						<span className="rpcn-assistant-file-text">
							<span className="rpcn-assistant-file-path">{f.path}</span>
							<span className="rpcn-assistant-file-end">
								{note?.file === f.path ? <NoteStatus status={note.status} /> : null}
								<Counts file={f} />
							</span>
						</span>
					)}
				</li>
			))}
		</ul>
	);
}
