// The RPCN AI Assistant view's messages (AD-26, story 8.1; story 8.12: the chat's turns), host↔webview. As the metrics tab's
// (`metricsProtocol.ts`): the webview posts `ready` each time it loads and gets the whole state then
// and on every change; it keeps no state of its own but the text being typed. Webview → host: past-tense
// intents. Both directions are parsed from unknown input, field by field. Story 13: the attached pipeline
// (Ask RPCN Assistant), its start chips, `detach` and `startChipClicked`; a turn's `mode` (describe, explain).
// Story 14: `/change` (and the Change it… start chip) on the attached pipeline; an approval's `edit` (the diff
// card: Apply or Skip, Open diff); a file row's added Deviations count; a chip's own request. Epic 9, story 2:
// `/unittests` (Write unit tests), the report card's unit-test line, a turn's test file note, the state's `unitTestsNote`.

/**
 * Whether a request can start, and if not, why. Story 8.3: `keyRefused` and `modelNotAllowed` are sticky
 * (a failed Test connection or a run's error sets them; a set-up, a passing Test connection, or for
 * `modelNotAllowed` a change of the model, clears them); `unreachable` is not, and a request can start in it.
 */
export type AssistantAccess = 'ready' | 'unavailable' | 'runtimeMissing' | 'runtimeInstalling' | 'runtimeOutdated' | 'runtimeFailed' | 'badSkillsPath' | 'noAccess' | 'badBaseUrl' | 'baseUrlChanged'
	| 'keyRefused' | 'modelNotAllowed' | 'unreachable' | 'noBinary' | 'noUv' | 'noWorkspace';

/**
 * Story 8.2: the `rpcn-skills` copy in use: the bundled one, or the local checkout `skillsPath` names. Story 10:
 * or the latest copy downloaded from GitHub (`skillsSource: latest`).
 */
export type AssistantSkills = 'bundled' | 'local' | 'latest';

/**
 * Story 8.2: why `skillsPath` gives no copy to use (review 1, 7, 15). Story 10: `noDownload`, `skillsSource:
 * latest` with no valid downloaded copy.
 */
export type SkillsPathProblem = 'notAbsolute' | 'notFound' | 'notCheckout' | 'inWorkspace' | 'noDownload';

/** Story 10: the downloaded copy in use: its short sha and its commit's date (ISO 8601, `''`: unknown). */
export interface AssistantLatestSkillsView {
	readonly sha: string;
	readonly date: string;
}

/** Story 8.2: the assistant runtime (the Agent SDK and this platform's Claude Code binary, installed by the user). */
export interface AssistantRuntimeView {
	/** The SDK version this extension pins. */
	readonly pinned: string;
	/** Another installed version, with `runtimeOutdated`; else `null`. */
	readonly installed: string | null;
	/** Why the last install failed (masked), with `runtimeFailed`; else `null`. */
	readonly error: string | null;
}

/** Where the run is. */
export type AssistantStatus = 'idle' | 'running' | 'question' | 'approval' | 'done' | 'stopped' | 'error';

export interface AssistantOptionView {
	readonly label: string;
	readonly description: string;
	/** The skill's own pick ("(My pick)" in its label): shown first, chosen until another is. */
	readonly pick: boolean;
}

export interface AssistantQuestionView {
	readonly question: string;
	readonly header: string;
	/** The pick first, then the others in the skill's order. */
	readonly options: readonly AssistantOptionView[];
	readonly multiSelect: boolean;
}

/** One open `AskUserQuestion`: its cards, answered together. */
export interface AssistantQuestionsView {
	readonly id: string;
	readonly questions: readonly AssistantQuestionView[];
}

/** The design note on disk: its workspace-relative file and its frontmatter `status` (`null`: none). */
export interface AssistantNoteView {
	readonly file: string;
	readonly status: string | null;
}

/** Story 6: one open decision of the note (its Open decisions section): blocking, the question, and the pick of a non-blocking one. */
export interface AssistantDecisionView {
	readonly blocking: boolean;
	readonly text: string;
	/** A non-blocking decision's pick (`null`: none given, or a blocking one). */
	readonly pick: string | null;
}

/**
 * Story 6: the note preview card, in the turn that wrote or found the note: its file (a click opens it),
 * its status badge, and its open decisions, the blocking ones first (each masked).
 */
export interface AssistantNotePreviewView {
	readonly file: string;
	readonly status: string | null;
	readonly decisions: readonly AssistantDecisionView[];
	/** Story 6 (manual check): the conversation keeps the note's copy from before the latest turn that changed it (Compare with previous version). */
	readonly canComparePrevious: boolean;
	/**
	 * Story 8.7: an Author turn's card: the Deviations rows the turn added to the note (the rows after it
	 * minus the rows before it; `[]`: "No deviation from the note."); `null`: not an Author turn (no list).
	 */
	readonly deviations: readonly AssistantDeviationView[] | null;
}

/** Story 8.7: one Deviations row of the note (every text masked). */
export interface AssistantDeviationView {
	readonly section: string;
	readonly what: string;
	readonly why: string;
	readonly date: string;
}

/** Story 8.7: the most deviation rows a card lists. */
export const MAX_DEVIATIONS = 50;

/** Story 6: the most open decisions a card lists. */
export const MAX_DECISIONS = 50;

/**
 * Story 9: the report card, in a test turn that wrote `<name>.test-report.md`: its file (a click opens it),
 * its verdict (`null`: no `**Verdict:**` line, "Verdict unknown"), its header `status`, and how many changes
 * its Proposed changes section proposes (every text masked). The proposed diffs are never applied from the view.
 */
export interface AssistantReportPreviewView {
	readonly file: string;
	readonly verdict: 'pass' | 'fail' | null;
	readonly status: string | null;
	readonly proposedChanges: number;
	/**
	 * Epic 9, story 2: the report's unit-test line (`unitTestsText`: "Unit tests: 3 passed, 0 failed · p_benthos_test.yaml",
	 * "Unit tests: not run"); absent: its Summary has no `Unit tests:` line.
	 */
	readonly unitTests?: string;
}

/** Story 6: the stage strip's ticks, from the note on disk (or this conversation's): Design (`ready`), Author (its `.yaml`), Test (story 9: its test report's verdict `pass`). */
export interface AssistantStageView {
	readonly design: boolean;
	readonly author: boolean;
	readonly test: boolean;
}

/**
 * Story 13: a pipeline attached by Ask RPCN Assistant (its chip in the composer): its file, workspace-relative
 * and `/`-separated (absolute when outside the folder the assistant works in), and its name (every text masked).
 */
export interface AssistantAttachmentView {
	readonly file: string;
	readonly name: string;
	/** Why a describe or explain run on it cannot start (gone from disk, outside the folder); `null`: it can. */
	readonly hint: string | null;
}

/** Story 13: the run kinds on an attached pipeline (a turn's `mode`). */
export type AssistantMode = 'describe' | 'explain';
const MODES: readonly string[] = ['describe', 'explain'];

/**
 * Story 13: the start chips of an attached pipeline (story 14: "Change it…", which puts `/change ` in the composer;
 * epic 9 story 2: "Write unit tests", `/unittests` on it).
 */
export type AssistantStartChipId = 'describe' | 'explain' | 'change' | 'test' | 'unittests';
export const START_CHIP_IDS: readonly AssistantStartChipId[] = ['describe', 'explain', 'change', 'test', 'unittests'];

/** Story 13: a start chip, under the attachment while no turn ran on it yet. */
export interface AssistantStartChipView {
	readonly id: AssistantStartChipId;
	readonly label: string;
	readonly enabled: boolean;
	readonly hint: string | null;
}

/**
 * Story 8.12: the composer's slash commands (`design` the default; story 8.7: `build` runs `rpcn-author`; story 9: `test` runs `rpcn-test`;
 * story 14: `change` runs rpcn-author's change mode on the attached pipeline; epic 9 story 2: `unittests` runs `rpcn-test`
 * as `/test` does, asking it for the pipeline's `rpk connect test` unit tests; story 86: `ask` runs rpcn-explain on a component
 * question, read-only, never on the attached pipeline).
 */
export type AssistantCommand = 'design' | 'build' | 'test' | 'unittests' | 'change' | 'ask';
export const ASSISTANT_COMMANDS: readonly AssistantCommand[] = ['design', 'build', 'test', 'unittests', 'change', 'ask'];

/** Story 8.12: a step row's mark (`info`: a line that is no tool call, such as "Started (model)" or "Allowed"). */
export type AssistantStepMark = 'running' | 'ok' | 'failed' | 'info';

export interface AssistantStepView {
	readonly id: string;
	readonly label: string;
	readonly mark: AssistantStepMark;
	/** The short result (at most 60 characters; may be empty). */
	readonly result: string;
	/** Manual check 2: a secondary line (a shell step's command, one line, clipped); absent: none. */
	readonly detail?: string;
	/**
	 * Manual check (8.3): the whole command, as Copy command copies it and the tooltip shows it (masked,
	 * new lines kept, at most `MAX_FULL_DETAIL_CHARS` with `CUT_MARK`); absent: `detail` is all of it.
	 */
	readonly fullDetail?: string;
	/**
	 * Manual check (8.3): how the step's approval went: the user decided its card (`once`, `session`,
	 * `deny`), or the session memory allowed it with no card (`remembered`); absent: it was never asked.
	 * `result` is then the step's own short result only (empty for a denial).
	 */
	readonly approval?: AssistantStepApproval;
	/** Manual check (8.3): what the card asked about (the whole command or path, masked), with `once`, `session` or `deny`. */
	readonly approvalDetail?: string;
	/** Manual check (8.3): a question step's round: each question and the answer given (masked; at most `MAX_QA`). */
	readonly qa?: readonly AssistantQaView[];
	/** Manual check 4: how long the step took (ended steps only); absent: not timed. */
	readonly durationMs?: number;
}

/** Manual check (8.3): one answered question, as the question step keeps it (every text masked, at most `MAX_QA_CHARS`). */
export interface AssistantQaView {
	readonly header: string;
	readonly question: string;
	/** The skill's pick (its label, with its "(My pick)" mark), or `null`: none. */
	readonly pick: string | null;
	/** The answer given: the chosen label(s), joined by ", ", or the Other text. */
	readonly answer: string;
	/** The answer is the pick. */
	readonly kept: boolean;
}
/** Manual check (8.3): the most questions a step keeps, and the longest text of each. */
export const MAX_QA = 20;
export const MAX_QA_CHARS = 2_000;
/** Manual check (8.3): `text` at most `MAX_QA_CHARS`. */
export function capQa(text: string): string {
	return text.length > MAX_QA_CHARS ? `${text.slice(0, MAX_QA_CHARS - 1)}…` : text;
}
/** Manual check (8.3): a label or answer without the skill's "(My pick)" mark. */
export function withoutPickMark(text: string): string {
	return text.split(PICK_MARK).join('').replace(/\s+,/g, ',').replace(/\s{2,}/g, ' ').trim();
}

/** Manual check (8.3): a step's approval outcome. Story 14: a diff card's Apply (`applied`) or Skip (`skipped`). */
export type AssistantStepApproval = 'once' | 'session' | 'deny' | 'remembered' | 'applied' | 'skipped';
const STEP_APPROVALS: readonly string[] = ['once', 'session', 'deny', 'remembered', 'applied', 'skipped'];
/** Manual check (8.3): the row's words for each approval outcome. */
export const STEP_APPROVAL_TEXTS: Readonly<Record<AssistantStepApproval, string>> = {
	once: 'you allowed once',
	session: 'you allowed for this session',
	deny: 'you denied',
	remembered: 'allowed by this session\'s approval',
	applied: 'Applied',
	skipped: 'Skipped',
};
/** Manual check (8.3): the badge of a row the user was asked about, and its tooltip's lead. */
export const ASKED_YOU_TEXT = 'asked you';
/** Manual check (8.3): a row's result: the approval's words, then its own result (`you allowed once · written`). */
export function stepResultText(result: string, approval: AssistantStepApproval | undefined): string {
	const words = approval ? STEP_APPROVAL_TEXTS[approval] : '';
	return [words, result].filter((x) => x !== '').join(' · ');
}

/** Story 8.12: a file the turn changed. */
export interface AssistantFileView {
	/** Workspace-relative, `/`-separated. */
	readonly path: string;
	readonly added: number;
	readonly removed: number;
	/** The turn created it (no file before). */
	readonly created: boolean;
	/** Over 1 MB before the turn: no snapshot, so no diff and no undo. */
	readonly tooLarge: boolean;
	/** Story 13: a describe turn's attached pipeline, byte-identical after it (no counts, no diff). */
	readonly unchanged?: boolean;
	/** Story 14: a change turn's design note: how many Deviations rows the turn added to it (absent: none). */
	readonly deviations?: number;
	/**
	 * Story 6 (manual check): a click opens its diff: the turn waiting for Keep or Undo, before it ↔ the file
	 * now; a kept turn, its own change (before it ↔ as it left the file). Until New conversation or the copies'
	 * cap; not for an undone turn.
	 */
	readonly viewable: boolean;
}

/** Story 8.12: what became of a turn's changes: none written, waiting for Keep or Undo, kept, or undone. */
export type AssistantReview = 'none' | 'pending' | 'kept' | 'undone';

/** Story 8.12: how a turn's run ended (`running` while it goes). */
export type AssistantOutcome = 'running' | 'done' | 'stopped' | 'error';

/** Story 8.12: a next-step button of a turn (the host's slot: this story fills Open note). */
export interface AssistantActionView {
	readonly id: string;
	readonly label: string;
	readonly enabled: boolean;
	/** Why it is off (with `enabled` false); else `null`. */
	readonly hint: string | null;
}

/** Story 8.12: a chip under a turn: a slash command for the composer. */
export interface AssistantChipView {
	readonly label: string;
	readonly command: AssistantCommand;
	readonly enabled: boolean;
	readonly hint: string | null;
	/** Story 14: the message the chip sends as it is (Update the design note); absent: the command alone, or the composer. */
	readonly request?: string;
}

/** Story 8.5: what the user decides on an approval card: this call, its key for the session, or deny. */
export type AssistantApprovalDecision = 'once' | 'session' | 'deny';
export const APPROVAL_DECISIONS: readonly AssistantApprovalDecision[] = ['once', 'session', 'deny'];

/** Story 8.5: an open approval, as a card in the current turn (every text masked). */
export interface AssistantApprovalView {
	readonly id: string;
	/** What the call does ("run `…`", "write …"), clipped. */
	readonly summary: string;
	/** The full command or file (`null`: none beyond the summary). */
	readonly detail: string | null;
	/** What Allow for this session remembers (`null`: the call always asks, no session choice). */
	readonly sessionKey: string | null;
	/** The step row the card goes under (`null`: none; after the steps). */
	readonly stepId: string | null;
	/** Whether it writes a file (its detail is a path: Copy path). */
	readonly write: boolean;
	/** Story 14: a change turn's Edit of an existing file: the diff card (Apply or Skip; never for the session); absent: a normal card. */
	readonly edit?: AssistantEditView;
}

/** Story 14: the hunk an Edit asks to apply (every text masked, each side at most `MAX_FULL_DETAIL_CHARS`). */
export interface AssistantEditView {
	/** The turn's Nth diff card (from 1). */
	readonly index: number;
	/** The file, workspace-relative and `/`-separated. */
	readonly file: string;
	/** The text the Edit replaces, and its replacement. */
	readonly oldText: string;
	readonly newText: string;
	/** The Edit replaces every occurrence of `oldText` (its `replace_all`); absent: the one occurrence. */
	readonly replaceAll?: boolean;
}

/** Story 8.12: one turn of the conversation: the user's message and rpcn's answer to it. */
export interface AssistantTurnView {
	readonly id: string;
	readonly command: AssistantCommand;
	/** The message as typed. */
	readonly text: string;
	/** The skill it ran. */
	readonly skill: string;
	/** Manual check (8.3): the model the run started on (the setting then; it never changes for the turn). */
	readonly model: string;
	readonly steps: readonly AssistantStepView[];
	/** The reply, as Markdown (at most `MAX_REPLY_CHARS`). */
	readonly reply: string;
	readonly files: readonly AssistantFileView[];
	readonly review: AssistantReview;
	/** The design note the turn wrote, read from disk (its frontmatter `status`), or `null`. */
	readonly note: AssistantNoteView | null;
	/** Story 6: the note's preview card (its status and open decisions), or `null`: the turn wrote or found none. */
	readonly notePreview: AssistantNotePreviewView | null;
	readonly actions: readonly AssistantActionView[];
	readonly chips: readonly AssistantChipView[];
	readonly outcome: AssistantOutcome;
	/** A line about Keep or Undo (an undo that could not restore every file); else `null`. */
	readonly notice: string | null;
	/**
	 * Manual check 4: the turn's wall time from its start, as of this post (while `outcome` is `running`
	 * the view ticks on from it), and how much of it was spent waiting on the user (questions, approvals).
	 */
	readonly elapsedMs: number;
	readonly waitingMs: number;
	/** Story 8.5: the run's open approvals, oldest first, as cards (only on the current turn). */
	readonly approvals: readonly AssistantApprovalView[];
	/** Story 8.7: how many lint rounds (`rpcn_check lint` calls) an Author turn made so far (0 for any other turn). */
	readonly lintRounds: number;
	/**
	 * Story 8.7: the turn ended with its last lint round failing after the first round and `MAX_LINT_REVISIONS`
	 * revisions: that round's first error (masked; `''`: none given); `null`: not so.
	 */
	readonly lintFailing: string | null;
	/** Story 9: a test turn's report card (the report it wrote, read from disk), or `null`: none. */
	readonly reportPreview: AssistantReportPreviewView | null;
	/** Story 13: a describe or explain turn on an attached pipeline (absent: neither). */
	readonly mode?: AssistantMode;
	/** Story 14: how many diff cards of a change turn the user skipped (absent: none). */
	readonly skippedEdits?: number;
	/**
	 * Epic 9, story 2: a `/unittests` turn on a pipeline whose test file was there as it started: `existingTestsText`
	 * (rpcn-test only runs it); absent: none was there, or another turn.
	 */
	readonly testFileNote?: string;
}

export interface AssistantStateMessage {
	readonly type: 'state';
	readonly access: AssistantAccess;
	/** Story 8.2: the platform no Claude Code binary package exists for (`win32-x64`, …), with `unavailable`; else `null`. */
	readonly platform: string | null;
	/** Story 8.2: the assistant runtime's versions and last install error. */
	readonly runtime: AssistantRuntimeView;
	/** Story 8.2: the skills copy a run uses (`null`: `skillsPath` gives none, review 14). */
	readonly skills: AssistantSkills | null;
	/** Story 8.2: why, with `badSkillsPath`; else `null`. */
	readonly skillsProblem: SkillsPathProblem | null;
	/** Story 10: the downloaded copy, with `skills: latest`; else `null`. */
	readonly skillsLatest: AssistantLatestSkillsView | null;
	readonly status: AssistantStatus;
	/** Story 8.12: the conversation, oldest first (at most `MAX_TURNS`); the last is the current or last run's. */
	readonly turns: readonly AssistantTurnView[];
	/**
	 * Story 8.12: the stage strip's target folder, or `null`. Story 6: the folder of the note that sets the
	 * stage; with none, the workspace folder's name.
	 */
	readonly folder: string | null;
	/**
	 * Story 6: the stage strip's ticks, from this conversation's latest note, else the note the workspace's
	 * files give (the active editor's pipeline or note, else the most recently changed note).
	 */
	readonly stage: AssistantStageView;
	/**
	 * Story 6: why `/build` is off (`BUILD_BLOCKED_HINT` while the latest note has a blocking decision or is
	 * not `ready`; story 8.7: `NO_NOTE_BUILD_HINT` with no note); `null`: it runs (a ready note, no blocking decision).
	 */
	readonly buildHint: string | null;
	/**
	 * Story 9: why `/test` is off (`NO_PIPELINE_TEST_HINT` with no pipeline, `PIPELINE_OUTSIDE_HINT` when it is
	 * outside the folder the assistant works in); `null`: it runs (the stage's pipeline, or the active editor's).
	 */
	readonly testHint: string | null;
	/**
	 * Story 14: why `/change` is off (`NO_ATTACHMENT_CHANGE_HINT` with no attached pipeline; the attachment's own
	 * hint when it is gone or outside the folder); `null`: it runs. Absent: as `null`.
	 */
	readonly changeHint?: string | null;
	/** Story 86: why `/ask` is off (`NO_EXPLAIN_SKILL_TEXT`: the skills copy in use has no rpcn-explain); `null` or absent: it runs. */
	readonly askHint?: string | null;
	/**
	 * Epic 9, story 2: what `/unittests` says while it runs on a pipeline whose test file exists (`existingTestsText`:
	 * rpcn-test only runs it, it adds no cases); `null` or absent: none there (or `/test`'s hint holds it off).
	 */
	readonly unitTestsNote?: string | null;
	/** The current run's open question, shown in the current turn. */
	readonly questions: AssistantQuestionsView | null;
	/** The error line (masked) of the last run. */
	readonly error: string | null;
	/** Story 8.3: the model setting (the composer's chip). */
	readonly model: string;
	/** Story 8.3: the model the endpoint refused, with `modelNotAllowed`; else `null`. */
	readonly modelNotAllowed: string | null;
	/** Story 8.3: the endpoint's host (the base URL setting's), for `unreachable`; `null`: not a URL. */
	readonly host: string | null;
	/** Story 8.3: the endpoint's own message (masked) with `keyRefused` when it was a 403 (forbidden); else `null`. */
	readonly accessMessage: string | null;
	/** Story 8.3: what found the endpoint failure (`keyRefused`, `modelNotAllowed`, `unreachable`): a run, or Test connection; else `null`. */
	readonly accessOrigin: 'run' | 'test' | null;
	/** Story 13: the pipeline Ask RPCN Assistant attached (`null`: none). */
	readonly attachment: AssistantAttachmentView | null;
	/** Story 13: the attachment's start chips while no turn ran on it yet (`[]`: none). */
	readonly startChips: readonly AssistantStartChipView[];
}

export type AssistantHostMessage = AssistantStateMessage;

export type AssistantWebviewMessage =
	| { readonly type: 'ready' }
	/** Story 8.12: the message as typed, and its command (no slash command: `design`). */
	/** Story 8.7: `turn`, a design turn's `/build` chip: build that turn's note (not the stage's). Story 9: a `/test` from a turn tests that turn's pipeline. */
	| { readonly type: 'runRequested'; readonly command: AssistantCommand; readonly request: string; readonly turn?: string }
	/** The open question's answers, one per card in the cards' order (review 20: by index, never by text). */
	| { readonly type: 'answered'; readonly id: string; readonly answers: readonly string[] }
	| { readonly type: 'stopRequested' }
	| { readonly type: 'setUpAccessRequested' }
	/** Story 8.3: the composer's model chip, or Choose a model. */
	| { readonly type: 'chooseModelRequested' }
	/** Story 8.3: Test connection. */
	| { readonly type: 'testConnectionRequested' }
	/** Review 15: the bad base URL's Open settings. */
	| { readonly type: 'openSettingsRequested' }
	/** Story 8.2: Install assistant runtime… (and Retry). */
	| { readonly type: 'installRuntimeRequested' }
	/** Story 8.2: Update assistant runtime…. */
	| { readonly type: 'updateRuntimeRequested' }
	/** Story 10: the no-download state's Try the latest skills…. */
	| { readonly type: 'tryLatestSkillsRequested' }
	/** Story 8.12: a file row clicked: its diff against the copy from before the turn. */
	| { readonly type: 'openFileDiff'; readonly turn: string; readonly path: string }
	| { readonly type: 'keepTurn'; readonly turn: string }
	| { readonly type: 'undoTurn'; readonly turn: string }
	/** Story 8.12: a next-step button (`action`: its id). */
	| { readonly type: 'turnAction'; readonly turn: string; readonly action: string }
	/** Story 6 (manual check): the note card's Compare with previous version (the turn's note). */
	| { readonly type: 'compareNotePrevious'; readonly turn: string }
	/** Story 8.12: a link in a reply clicked (the host opens only http(s) links and workspace files). */
	| { readonly type: 'openLink'; readonly href: string }
	| { readonly type: 'newConversation' }
	/** Manual check 3: text to put on the clipboard (the host writes it; at most `MAX_COPY_CHARS`). */
	| { readonly type: 'copyText'; readonly text: string }
	/** Story 8.5: an approval card's button (or Escape: `deny`). */
	| { readonly type: 'approvalDecided'; readonly id: string; readonly decision: AssistantApprovalDecision }
	/** Story 13: the attachment chip's ×. */
	| { readonly type: 'detach' }
	/** Story 13: a start chip clicked (Describe this pipeline, Explain it, Test it; epic 9 story 2: Write unit tests). */
	| { readonly type: 'startChipClicked'; readonly chip: AssistantStartChipId }
	/** Story 14: a diff card's Open diff (`id`: the approval's). */
	| { readonly type: 'openEditDiff'; readonly id: string };

/** Story 13: Ask RPCN Assistant (editor title, Explorer, the graph's toolbar): the view with that pipeline attached. */
export const ASK_ASSISTANT_COMMAND = 'redpandaConnect.assistant.askAbout';
export const ASK_ASSISTANT_LABEL = 'Ask RPCN Assistant';
/** Story 13: the start chips' labels. */
export const START_CHIP_LABELS: Readonly<Record<AssistantStartChipId, string>> = {
	describe: 'Describe this pipeline', explain: 'Explain it', change: 'Change it…', test: 'Test it', unittests: 'Write unit tests',
};
/** Story 13: the strip's Author label of an attached pipeline that exists. */
export const EXISTING_SUFFIX = ' (existing)';
/** Story 13: a describe turn's row of the pipeline it left byte-identical. */
export const UNCHANGED_TEXT = 'unchanged';
/** Story 13: the attachment chip's × (its accessible name). */
export const DETACH_LABEL = 'Remove the attached pipeline';
/** Story 13: the composer's placeholder with a pipeline attached (a message with no command explains it). */
export const ATTACHED_PLACEHOLDER = 'Ask about the attached pipeline; / for commands';
/** Story 13: an explain turn's header (it names no skill). */
export const EXPLAIN_HEADER = 'explain, no skill';
/** Story 13: the empty state with a pipeline attached. */
export const ATTACHED_EMPTY_TEXT = 'Describe it, explain it or test it; or ask about it.';
/** Story 13: why a describe or explain run on the attachment cannot start. */
export const ATTACHMENT_GONE_HINT = 'The attached pipeline is no longer on disk.';
export const ATTACHMENT_OUTSIDE_HINT = 'The attached pipeline is outside the folder the assistant works in.';
/** Story 13: Ask RPCN Assistant on an untitled editor. */
export const SAVE_FIRST_TEXT = 'Save the pipeline first to ask RPCN Assistant about it.';
/** Story 13: Ask RPCN Assistant on a file that is no pipeline. */
export function notPipelineText(name: string): string {
	return `${name} is not a Redpanda Connect pipeline.`;
}
/** Story 8.5: the approval card. */
export const ALLOW_ONCE_LABEL = 'Allow once';
export const DENY_LABEL = 'Deny';
export const COPY_COMMAND_LABEL = 'Copy command';
export const COPY_PATH_LABEL = 'Copy path';
/** Story 14: the diff card. */
export const APPLY_LABEL = 'Apply';
export const SKIP_LABEL = 'Skip';
export const OPEN_DIFF_LABEL = 'Open diff';
/** Story 14: a diff card whose Edit replaces every occurrence of its text. */
export const REPLACES_EVERY_TEXT = 'Replaces every occurrence in the file.';
/** Story 14: the diff card's header ("Edit 2 · flows/p.yaml"). */
export function editHeaderText(index: number, file: string): string {
	return `Edit ${index} · ${file}`;
}
/** Story 14: a change turn's line of the diff cards the user skipped. */
export function skippedEditsText(n: number): string {
	return `${n} edit${n === 1 ? '' : 's'} skipped`;
}
/** Story 14: a change turn's note row: the Deviations rows it added. */
export function deviationsAddedText(n: number): string {
	return `${n} deviation${n === 1 ? '' : 's'} added`;
}
/** Story 14: `/change` with no pipeline attached. */
export const NO_ATTACHMENT_CHANGE_HINT = 'Attach a pipeline first (Ask RPCN Assistant on it)';
/** Story 14: `/build` on a note whose pipeline exists: no run, `/change` instead. */
export const PIPELINE_EXISTS_BUILD_HINT = 'The pipeline exists: change it with /change';
/** Story 14: Open diff when the hunk is no longer in the file. */
export function hunkNotFoundText(file: string): string {
	return `The text this edit replaces is no longer in ${file}, so there is no diff to show.`;
}
/** Story 14: a change turn's chip: rpcn-design's re-run over the note (only when the turn added a Deviations row). */
export const UPDATE_NOTE_LABEL = 'Update the design note';
/** Story 14: what Update the design note sends (rpcn-design's re-run, `references/rerun.md`). */
export function updateNoteRequest(note: string): string {
	return `/design Update the design note \`${note}\`: the pipeline was changed, and its Deviations rows record how; bring the note in line with the pipeline as it is now.`;
}
/** Story 8.5: the card of a call with no session key. */
export const ALWAYS_ASKS_TEXT = 'This command always asks.';
/** Story 8.5: the session button's text, around its key (the key in code). */
export const ALLOW_SESSION_PREFIX = 'Allow ';
export const ALLOW_SESSION_SUFFIX = ' for this session';
/** Story 8.5: the session button's whole text. */
export function allowSessionLabel(key: string): string {
	return `${ALLOW_SESSION_PREFIX}\`${key}\`${ALLOW_SESSION_SUFFIX}`;
}
/** How a skill marks its pick in an option's label. */
export const PICK_MARK = '(My pick)';
export const OTHER_LABEL = 'Other';
export const OTHER_PLACEHOLDER = 'Type your answer';
export const SET_UP_ACCESS_LABEL = 'Set up assistant access…';
export const NO_ACCESS_TEXT = 'Assistant access isn\'t set up. Set the endpoint and model in the settings (redpandaConnect.assistant.*) and store the key.';
export const BAD_BASE_URL_TEXT = 'The assistant\'s base URL (redpandaConnect.assistant.baseUrl) is not usable: it must be an https:// URL (http:// only for localhost), with no user or password in it.';
export const BASE_URL_CHANGED_TEXT = 'The base URL changed since the key was set up; set up access again to send the key there. Nothing was sent.';
export const NO_UV_TEXT = 'The assistant needs uv on the PATH to run the skills\' checks. Install uv (https://docs.astral.sh/uv/) and reload the window.';
export const OPEN_SETTINGS_LABEL = 'Open settings';
/** Story 8.3: the access states' texts and buttons. */
export const KEY_REFUSED_TEXT = 'The endpoint refused the key.';
export function modelNotAllowedText(model: string): string {
	return `The endpoint does not allow \`${model}\`.`;
}
export function unreachableText(host: string): string {
	return `Could not reach \`${host}\`.`;
}
export const CHOOSE_MODEL_LABEL = 'Choose a model';
export const TEST_CONNECTION_LABEL = 'Test connection';
/** Story 8.3: the chip's caret after the model's name. */
export const MODEL_CHIP_CARET = '▾';
/** Story 8.2: no Claude Code binary package exists for the platform, so no runtime can be installed. */
export function unavailableText(platform: string): string {
	return `The RPCN AI Assistant isn't available for ${platform} yet: Anthropic publishes no Claude Code binary package for it.`;
}
export const INSTALL_RUNTIME_LABEL = 'Install assistant runtime…';
export const UPDATE_RUNTIME_LABEL = 'Update assistant runtime…';
export const RETRY_LABEL = 'Retry';
export const RUNTIME_MISSING_TEXT = 'The assistant needs Anthropic\'s Claude Agent SDK and its Claude Code binary, which this extension doesn\'t include. Install assistant runtime… downloads them from the npm registry, after you agree to Anthropic\'s terms.';
export const RUNTIME_INSTALLING_TEXT = 'Installing the assistant runtime…';
/** Story 8.2: another runtime version is installed than the one this extension pins. */
export function runtimeOutdatedText(installed: string, pinned: string): string {
	return `The installed assistant runtime is ${installed}; this extension needs ${pinned}. Update assistant runtime… installs it and removes the old one.`;
}
/** Story 8.2: the last install failed (`reason` already masked). */
export function runtimeFailedText(reason: string | null): string {
	const why = (reason ?? 'unknown error').trim().replace(/[.\s]+$/, '');
	return `The assistant runtime couldn't be installed: ${why}.`;
}
const SKILLS_PATH_FIX = 'Fix redpandaConnect.assistant.skillsPath, or run Use the bundled skills.';
/** Story 8.2 (review 15): each `badSkillsPath` reason's text. */
export const BAD_SKILLS_PATH_TEXTS: Readonly<Record<SkillsPathProblem, string>> = {
	notAbsolute: `The skills path must be absolute (a leading ~ is the home folder). ${SKILLS_PATH_FIX}`,
	notFound: `The skills path is not a folder that exists. ${SKILLS_PATH_FIX}`,
	notCheckout: `The skills path isn't an rpcn-skills checkout: it needs .claude-plugin/plugin.json and the rpcn-design, rpcn-author and rpcn-test skills. ${SKILLS_PATH_FIX}`,
	inWorkspace: `The skills path is the workspace folder, inside it or around it; the assistant writes there, and the skills' scripts run without asking. Use a checkout outside the workspace. ${SKILLS_PATH_FIX}`,
	noDownload: 'No downloaded skills: run Try the latest skills…',
};
/** Story 10: Try the latest skills… (the command's title, and the no-download state's button). */
export const TRY_LATEST_SKILLS_LABEL = 'Try the latest skills…';
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** Story 10: an ISO date as `2 Dec` (UTC), or `2 Dec 2026` with the year; `''` for no date. */
export function shortDate(iso: string, year = false): string {
	const t = Date.parse(iso);
	if (!iso || Number.isNaN(t)) {
		return '';
	}
	const d = new Date(t);
	return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}${year ? ` ${d.getUTCFullYear()}` : ''}`;
}
/** Story 10: the view's line for the downloaded copy: `Skills: latest (abc1234, 2 Dec)`. */
export function latestSkillsText(sha: string, date: string): string {
	const day = shortDate(date);
	return `Skills: latest (${sha.slice(0, 7)}${day ? `, ${day}` : ''})`;
}
/** The `badSkillsPath` text of a state with no reason given. */
export const BAD_SKILLS_PATH_TEXT = BAD_SKILLS_PATH_TEXTS.notCheckout;
export const LOCAL_SKILLS_TEXT = 'Skills: local copy';
export const NO_BINARY_TEXT = 'The assistant needs Redpanda Connect: it checks every design against your own binary. Install rpk or redpanda-connect, or set redpandaConnect.binaryPath.';
export const NO_WORKSPACE_TEXT = 'Open a folder first: the assistant writes its design note there.';
export const STOPPED_TEXT = 'Stopped. Nothing more was written.';
/** Manual check 4: a stopped turn's line, with its time. */
export function stoppedText(elapsedMs: number): string {
	return `Stopped after ${formatDuration(elapsedMs)}. Nothing more was written.`;
}
/** Manual check 4: a failed turn's time line. */
export function failedAfterText(elapsedMs: number): string {
	return `Failed after ${formatDuration(elapsedMs)}.`;
}
export const REQUEST_PLACEHOLDER = 'Describe the pipeline you want, in plain words; / for commands';
/** Story 8.12: the most step rows a turn carries (the oldest dropped first). */
export const MAX_STEPS = 200;
/** Manual check (8.3): the line of a turn whose step cap dropped rows (never a shell command, approval or question round first). */
export function droppedStepsText(n: number): string {
	return `${n} earlier step${n === 1 ? '' : 's'} not shown`;
}
/** Story 8.12: the most turns a conversation keeps (the oldest dropped first). */
export const MAX_TURNS = 50;
/** Story 8.12: the longest reply of a turn. */
export const MAX_REPLY_CHARS = 20_000;
export const NEW_CONVERSATION_LABEL = 'New conversation';
export const KEEP_LABEL = 'Keep';
export const UNDO_LABEL = 'Undo';
export const UNDONE_TEXT = 'Undone';
export const TOO_LARGE_TEXT = 'too large to undo';
export const OPEN_NOTE_ACTION = 'openNote';
export const OPEN_NOTE_LABEL = 'Open note';
/** Story 8.7: the Author turn's buttons: the pipeline in the editor, the Problems view, and the graph (a file whose graph the user hid). */
export const OPEN_PIPELINE_ACTION = 'openPipeline';
export const OPEN_PIPELINE_LABEL = 'Open pipeline';
export const SHOW_PROBLEMS_ACTION = 'showProblems';
export const SHOW_PROBLEMS_LABEL = 'Show problems';
export const OPEN_GRAPH_ACTION = 'openGraph';
export const OPEN_GRAPH_LABEL = 'Open graph';
/** Story 9: a clean build turn's Test the pipeline (a test turn on that turn's pipeline), and the report card's Open report. */
export const TEST_PIPELINE_ACTION = 'testPipeline';
export const TEST_PIPELINE_LABEL = 'Test the pipeline';
export const OPEN_REPORT_ACTION = 'openReport';
export const OPEN_REPORT_LABEL = 'Open report';
/** Story 73: the report card's Add test samples to Test mapping (rpcn-test's `samples@1` inputs into each mapping's Test mapping samples). */
export const ADD_TEST_SAMPLES_ACTION = 'addTestSamples';
export const ADD_TEST_SAMPLES_LABEL = 'Add test samples to Test mapping';
/**
 * Epic 9, story 2: Write unit tests (a clean build turn's button, a `/change` turn's chip, a start chip, and a Test
 * turn's report card while its unit tests did not run and there is no test file): `/unittests` on that pipeline.
 * Show in Testing view (a Test or `/unittests` turn whose pipeline's test file exists): the Testing view, running that file.
 */
export const WRITE_UNIT_TESTS_ACTION = 'writeUnitTests';
export const WRITE_UNIT_TESTS_LABEL = 'Write unit tests';
export const SHOW_IN_TESTING_ACTION = 'showInTesting';
export const SHOW_IN_TESTING_LABEL = 'Show in Testing view';
/** Epic 9, story 2: Write unit tests' and `/unittests`' words on a pipeline whose test file exists (the run is still allowed). */
export function existingTestsText(file: string): string {
	return `${file} exists: rpcn-test only runs it and adds no cases`;
}
/**
 * Epic 9, story 2: a report's unit-test line: "Unit tests: 3 passed, 0 failed", then " · <file>" when the test file is
 * there (`file`), or "Unit tests: not run".
 */
export function unitTestsText(result: { readonly passed: number; readonly failed: number } | 'not run', file?: string): string {
	return result === 'not run' ? 'Unit tests: not run' : `Unit tests: ${result.passed} passed, ${result.failed} failed${file ? ` · ${file}` : ''}`;
}
/** Story 9: the report card's texts. */
export const VERDICT_PASS_TEXT = 'pass';
export const VERDICT_FAIL_TEXT = 'fail';
export const VERDICT_UNKNOWN_TEXT = 'Verdict unknown';
export const NO_CHANGES_PROPOSED_TEXT = 'No changes proposed';
/**
 * Story 72: the report card's Fix from the report (a Test turn's failed, current report with Proposed changes):
 * rpcn-author's change mode applies all of its items, or one picked by title, each hunk a diff card. Off, it says why.
 * (It replaces story 9's "Apply them with /build": `/build` never applies a report.)
 */
export const FIX_FROM_REPORT_ACTION = 'fixFromReport';
export const FIX_FROM_REPORT_LABEL = 'Fix from the report';
/** Story 72: why Fix from the report is off (the stale reason, `reportFix.ts`'s `REPORT_STALE_HINT`, starts with design links' `TEST_CHANGED_LINE`). */
export const NO_PROPOSED_CHANGES_HINT = 'The report has no proposed changes to apply';
export const NO_REPORT_INPUTS_HINT = 'The report records no inputs: test the pipeline again';
export const NOT_FAILED_REPORT_HINT = 'The report is not ready: only a ready report with the verdict fail is fixed from';
/** Story 72: no report to fix from (gone, or a pass). */
export const NO_FIX_REPORT_HINT = 'There is no failed test report to fix from';
/** Story 72: the message of a Fix from the report that is off. */
export function fixOffText(hint: string): string {
	return `${FIX_FROM_REPORT_LABEL} is off: ${hint}.`;
}
/** Story 72: the message of a Fix from the report while a run goes. */
export const FIX_BUSY_TEXT = 'The assistant is busy with a run: use Fix from the report again once it ends.';
/** Story 72: the `/test` chip of a change turn that applied a report (it reruns rpcn-test, only on its click). */
export const TEST_AGAIN_LABEL = 'Test again';
/** Story 72: Fix from the report's pick: every item, then each by its number and title. */
export function fixAllItemsLabel(n: number): string {
	return `All ${n} item${n === 1 ? '' : 's'}`;
}
export function fixItemLabel(item: { readonly number: number; readonly title: string }): string {
	return `${item.number}. ${item.title}`;
}
/** Story 72: a fix turn's message (`report` workspace-relative): all of the report's items, or the one picked. */
export function fixTurnText(report: string, item?: { readonly number: number; readonly title: string }): string {
	return `${FIX_FROM_REPORT_LABEL} ${report}: ${item ? `item ${fixItemLabel(item)}` : 'all items'}`;
}
/** Story 9: the report card's count line ("2 proposed changes in the report"; none: "No changes proposed"). */
export function proposedChangesText(n: number): string {
	return n === 0 ? NO_CHANGES_PROPOSED_TEXT : `${n} proposed change${n === 1 ? '' : 's'} in the report`;
}
/** Story 8.7: the most revisions after the first lint round (rpcn-author's Step 6). */
export const MAX_LINT_REVISIONS = 3;
/** Story 8.7: an Author turn's lint step row (`file`: the pipeline it lints, workspace-relative). */
export function lintRoundLabel(round: number, file: string): string {
	return `Lint round ${round}: ${file || 'the pipeline'}`;
}
/** Story 8.7: the still-failing line (`first`: the last round's first error). */
export function lintStillFailsText(first: string): string {
	const why = first.trim();
	return `Lint still fails after ${MAX_LINT_REVISIONS} revisions${why ? `: ${why}` : '.'}`;
}
/** Story 8.7: the Author turn's note card. */
export const DEVIATIONS_TITLE = 'Deviations from the note';
export const NO_DEVIATION_TEXT = 'No deviation from the note.';
/** Story 8.12: the stage strip. */
export const STAGES = ['Design', 'Author', 'Test'] as const;
/** Story 8.12: why a command is not offered yet (`null`: it runs; story 8.7: `/build` runs, as the state's hint allows). */
export const COMMAND_HINTS: Readonly<Record<AssistantCommand, string | null>> = {
	design: null,
	build: null,
	test: null,
	unittests: null,
	change: null,
	ask: null,
};
/** Story 6: `/build`'s hint while the latest note has a `[blocking]` decision or is not `ready`. */
export const BUILD_BLOCKED_HINT = 'A blocking decision is open: answer it first';
/** Story 8.7: `/build`'s hint with no design note at all. */
export const NO_NOTE_BUILD_HINT = 'Design a pipeline first (/design)';
/** Story 8.7: `/build`'s hint when the note is outside the folder the assistant works in (multi-root). */
export const NOTE_OUTSIDE_HINT = 'The note is outside the folder the assistant works in.';
/** Story 9: `/test`'s hint with no pipeline to test. */
export const NO_PIPELINE_TEST_HINT = 'Build the pipeline first (/build)';
/** Story 9: `/test`'s hint when the pipeline is outside the folder the assistant works in (multi-root; 8.7's text, for the pipeline). */
export const PIPELINE_OUTSIDE_HINT = 'The pipeline is outside the folder the assistant works in.';
/**
 * Story 6: the commands' hints with `/build`'s (story 9: and `/test`'s; epic 9 story 2: `/unittests` takes `/test`'s) as the
 * state gives it. A command off by its own hint stays off whatever the state says.
 */
export function commandHints(buildHint: string | null | undefined, testHint?: string | null, changeHint?: string | null, askHint?: string | null): Readonly<Record<AssistantCommand, string | null>> {
	return {
		...COMMAND_HINTS,
		...(buildHint === undefined || buildHint === null ? {} : { build: buildHint }),
		...(testHint === undefined || testHint === null ? {} : { test: testHint, unittests: testHint }),
		...(changeHint === undefined || changeHint === null ? {} : { change: changeHint }),
		...(askHint === undefined || askHint === null ? {} : { ask: askHint }),
	};
}
/** Story 6: the note preview card. */
export const OPEN_DECISIONS_TITLE = 'Open decisions';
export const NO_OPEN_DECISIONS_TEXT = 'No open decisions.';
export const ANSWER_LABEL = 'Answer…';
/** Story 6 (manual check): the note card's diff of the note from before the latest turn that changed it to now. */
export const COMPARE_PREVIOUS_LABEL = 'Compare with previous version';
/** Story 6 (manual check): a non-blocking decision's button: override the skill's pick (fills the composer as Answer… does). */
export const CHANGE_LABEL = 'Change…';
export const BLOCKING_LABEL = 'blocking';
export const PICKED_LABEL = 'Picked:';
/** Story 6: what Answer… puts in the composer for a blocking decision (the user completes it). */
export function answerText(question: string): string {
	return `/design ${question} — `;
}
/** Story 6: the existing-note question's two buttons. */
export const UPDATE_IT_LABEL = 'Update it';
export const LEAVE_IT_LABEL = 'Leave it';
/**
 * Story 6: whether the open question is rpcn-design's existing-note question (one question, single choice,
 * exactly two options: one that updates the note, one that leaves it, by the skill's labels): the options'
 * labels to answer with, or `null`: a normal card.
 */
export function existingNoteChoice(questions: AssistantQuestionsView): { readonly update: string; readonly leave: string } | null {
	if (questions.questions.length !== 1) {
		return null;
	}
	const q = questions.questions[0];
	if (q.multiSelect || q.options.length !== 2) {
		return null;
	}
	const meaning = (label: string) => {
		const plain = withoutPickMark(label).toLowerCase();
		return /^update\b/.test(plain) ? 'update' : /^leave\b/.test(plain) ? 'leave' : null;
	};
	const update = q.options.find((o) => meaning(o.label) === 'update');
	const leave = q.options.find((o) => meaning(o.label) === 'leave');
	return update && leave ? { update: update.label, leave: leave.label } : null;
}
/** Story 8.12: each command's line in the composer's list. */
export const COMMAND_DESCRIPTIONS: Readonly<Record<AssistantCommand, string>> = {
	design: 'Design a pipeline: a checked design note',
	build: 'Build the pipeline from a ready note',
	test: 'Test the built pipeline',
	unittests: 'Write and run the pipeline\'s unit tests (rpk connect test)',
	change: 'Change the attached pipeline, one approved edit at a time',
	ask: 'Ask how a component works: rpcn-explain answers, writing nothing',
};
/**
 * Story 8.12: the skill each command runs (story 14: `/change`, rpcn-author's change mode; epic 9 story 2: `/unittests`, rpcn-test;
 * story 86: `/ask`, rpcn-explain).
 */
export const COMMAND_SKILLS: Readonly<Record<AssistantCommand, 'rpcn-design' | 'rpcn-author' | 'rpcn-test' | 'rpcn-explain'>> = {
	design: 'rpcn-design', build: 'rpcn-author', test: 'rpcn-test', unittests: 'rpcn-test', change: 'rpcn-author', ask: 'rpcn-explain',
};
/** Story 86: what `/ask` says, with no run, when the skills copy in use has no rpcn-explain (a `path` or `latest` copy). */
export const NO_EXPLAIN_SKILL_TEXT = 'rpcn-explain is not in this skills copy: /ask needs a copy that has skills/rpcn-explain.';

/**
 * Story 8.12: a message's slash command, if it starts with one (`/design`, `/build`, `/test`, story 14 `/change`, epic 9 `/unittests`, story 86 `/ask`, alone or
 * followed by whitespace), and the text after it; else `command` `null` and the text trimmed.
 */
export function parseCommand(text: string): { readonly command: AssistantCommand | null; readonly rest: string } {
	const m = /^\s*\/(design|build|test|unittests|change|ask)(?=\s|$)/.exec(text);
	return m ? { command: m[1] as AssistantCommand, rest: text.slice(m[0].length).trim() } : { command: null, rest: text.trim() };
}

/** Manual check 1: the step label of a read or search inside the skills copy in use (the view folds them into one row). */
export const SKILL_READ_LABEL = 'Reading a skill reference';
/** Manual check 2: a shell command's step label (the command is its detail). */
export const SHELL_LABEL = 'Ran a shell command';
/**
 * Manual check 4: a duration as the view and the log say it: under a minute "42s", under an hour
 * "1m 12s", else "1h 3m" (whole seconds, rounded down).
 */
export function formatDuration(ms: number): string {
	const s = Math.max(0, Math.floor(ms / 1000));
	if (s < 60) {
		return `${s}s`;
	}
	if (s < 3600) {
		return `${Math.floor(s / 60)}m ${s % 60}s`;
	}
	return `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`;
}

/** Manual check 4: a running turn's clock: "0:42", "12:05", "1:03:09". */
export function formatClock(ms: number): string {
	const s = Math.max(0, Math.floor(ms / 1000));
	const pad = (n: number) => String(n).padStart(2, '0');
	const h = Math.floor(s / 3600);
	const m = Math.floor((s % 3600) / 60);
	return h > 0 ? `${h}:${pad(m)}:${pad(s % 60)}` : `${m}:${pad(s % 60)}`;
}

/** Manual check 4: a turn's time ("1m 12s", with "(38s waiting on you)" once that is 1s or more). */
export function turnTimeText(elapsedMs: number, waitingMs: number): string {
	return `${formatDuration(elapsedMs)}${waitingMs >= 1000 ? ` (${formatDuration(waitingMs)} waiting on you)` : ''}`;
}

/** Manual check (8.3): the longest full command a step or an approval card carries, and what marks one cut. */
export const MAX_FULL_DETAIL_CHARS = 20_000;
export const CUT_MARK = '… (cut)';
/** Manual check (8.3): `text` at most `MAX_FULL_DETAIL_CHARS`, with `CUT_MARK` when longer (cut after masking). */
export function capDetail(text: string): string {
	return text.length > MAX_FULL_DETAIL_CHARS ? `${text.slice(0, MAX_FULL_DETAIL_CHARS - CUT_MARK.length)}${CUT_MARK}` : text;
}

/** Manual check 3: the longest text one copy puts on the clipboard. */
export const MAX_COPY_CHARS = 100_000;
/** Manual check 1: the folded row of a turn's skill reads. */
export function skillReadsText(n: number): string {
	return `Read ${n} skill reference${n === 1 ? '' : 's'}`;
}
/** Manual check 1: one question step once answered: how many of the skill's picks were kept. */
export function askedText(asked: number, kept: number): string {
	const answered = asked - kept;
	const parts = [kept > 0 ? `you kept ${kept} pick${kept === 1 ? '' : 's'}` : '', answered > 0 ? `${kept > 0 ? '' : 'you '}answered ${answered}` : ''].filter((x) => x);
	return `Asked ${asked} question${asked === 1 ? '' : 's'} · ${parts.join(', ')}`;
}

/** Story 8.12: Undo's question when files changed after the turn ended. */
export function undoLaterEditsText(files: readonly string[]): string {
	return `Undo will discard your edits to ${files.map((f) => `\`${f}\``).join(', ')} since the turn.`;
}
/** The longest request accepted. */
export const MAX_REQUEST_CHARS = 8000;

/** Whether an option label is the skill's pick. */
export function isPick(label: string): boolean {
	return label.includes(PICK_MARK);
}

/** The options with the pick first (stable otherwise). */
export function orderOptions<T extends { readonly label: string }>(options: readonly T[]): (T & { readonly pick: boolean })[] {
	const marked = options.map((o) => ({ ...o, pick: isPick(o.label) }));
	return [...marked.filter((o) => o.pick), ...marked.filter((o) => !o.pick)];
}

/** A JSON object (not null, not an array). */
export const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isString = (v: unknown): v is string => typeof v === 'string';
const isNullableString = (v: unknown): v is string | null => v === null || typeof v === 'string';
const ACCESS: readonly string[] = ['ready', 'unavailable', 'runtimeMissing', 'runtimeInstalling', 'runtimeOutdated', 'runtimeFailed', 'badSkillsPath', 'noAccess', 'badBaseUrl', 'baseUrlChanged',
	'keyRefused', 'modelNotAllowed', 'unreachable', 'noBinary', 'noUv', 'noWorkspace'];
const STATUS: readonly string[] = ['idle', 'running', 'question', 'approval', 'done', 'stopped', 'error'];

function parseOption(v: unknown): AssistantOptionView | undefined {
	return isObject(v) && isString(v.label) && isString(v.description) && typeof v.pick === 'boolean'
		? { label: v.label, description: v.description, pick: v.pick } : undefined;
}

function parseQuestion(v: unknown): AssistantQuestionView | undefined {
	if (!isObject(v) || !isString(v.question) || !isString(v.header) || !Array.isArray(v.options) || typeof v.multiSelect !== 'boolean') {
		return undefined;
	}
	const options = v.options.map(parseOption);
	return options.every((o) => o !== undefined)
		? { question: v.question, header: v.header, options: options as AssistantOptionView[], multiSelect: v.multiSelect } : undefined;
}

function parseQuestions(v: unknown): AssistantQuestionsView | null | undefined {
	if (v === null) {
		return null;
	}
	if (!isObject(v) || !isString(v.id) || !Array.isArray(v.questions)) {
		return undefined;
	}
	const questions = v.questions.map(parseQuestion);
	return questions.every((q) => q !== undefined) ? { id: v.id, questions: questions as AssistantQuestionView[] } : undefined;
}

function parseRuntime(v: unknown): AssistantRuntimeView | undefined {
	return isObject(v) && isString(v.pinned) && isNullableString(v.installed) && isNullableString(v.error)
		? { pinned: v.pinned, installed: v.installed, error: v.error } : undefined;
}

function parseNote(v: unknown): AssistantNoteView | null | undefined {
	if (v === null) {
		return null;
	}
	return isObject(v) && isString(v.file) && isNullableString(v.status) ? { file: v.file, status: v.status } : undefined;
}

const isCount = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0;
const isCommand = (v: unknown): v is AssistantCommand => isString(v) && (ASSISTANT_COMMANDS as readonly string[]).includes(v);
const MARKS: readonly string[] = ['running', 'ok', 'failed', 'info'];
const REVIEWS: readonly string[] = ['none', 'pending', 'kept', 'undone'];
const OUTCOMES: readonly string[] = ['running', 'done', 'stopped', 'error'];

function parseList<T>(v: unknown, item: (x: unknown) => T | undefined): T[] | undefined {
	if (!Array.isArray(v)) {
		return undefined;
	}
	const out = v.map(item);
	return out.every((x) => x !== undefined) ? out as T[] : undefined;
}

function parseQa(v: unknown): AssistantQaView | undefined {
	return isObject(v) && isString(v.header) && isString(v.question) && isNullableString(v.pick) && isString(v.answer) && typeof v.kept === 'boolean'
		? { header: v.header, question: v.question, pick: v.pick, answer: v.answer, kept: v.kept } : undefined;
}

function parseStep(v: unknown): AssistantStepView | undefined {
	return isObject(v) && isString(v.id) && isString(v.label) && isString(v.mark) && MARKS.includes(v.mark) && isString(v.result)
		&& (v.detail === undefined || isString(v.detail)) && (v.fullDetail === undefined || isString(v.fullDetail))
		&& (v.approval === undefined || (isString(v.approval) && STEP_APPROVALS.includes(v.approval))) && (v.approvalDetail === undefined || isString(v.approvalDetail))
		&& (v.qa === undefined || parseList(v.qa, parseQa) !== undefined) && (v.durationMs === undefined || isCount(v.durationMs))
		? {
			id: v.id, label: v.label, mark: v.mark as AssistantStepMark, result: v.result, ...(isString(v.detail) ? { detail: v.detail } : {}),
			...(isString(v.fullDetail) ? { fullDetail: v.fullDetail } : {}),
			...(isString(v.approval) ? { approval: v.approval as AssistantStepApproval } : {}), ...(isString(v.approvalDetail) ? { approvalDetail: v.approvalDetail } : {}),
			...(v.qa !== undefined ? { qa: parseList(v.qa, parseQa)! } : {}),
			...(isCount(v.durationMs) ? { durationMs: v.durationMs } : {}),
		} : undefined;
}

function parseFile(v: unknown): AssistantFileView | undefined {
	return isObject(v) && isString(v.path) && isCount(v.added) && isCount(v.removed) && typeof v.created === 'boolean' && typeof v.tooLarge === 'boolean'
		&& typeof v.viewable === 'boolean' && (v.unchanged === undefined || typeof v.unchanged === 'boolean') && (v.deviations === undefined || isCount(v.deviations))
		? {
			path: v.path, added: v.added, removed: v.removed, created: v.created, tooLarge: v.tooLarge, viewable: v.viewable, ...(v.unchanged === true ? { unchanged: true } : {}),
			...(isCount(v.deviations) && v.deviations > 0 ? { deviations: v.deviations } : {}),
		} : undefined;
}

function parseAction(v: unknown): AssistantActionView | undefined {
	return isObject(v) && isString(v.id) && isString(v.label) && typeof v.enabled === 'boolean' && isNullableString(v.hint)
		? { id: v.id, label: v.label, enabled: v.enabled, hint: v.hint } : undefined;
}

function parseChip(v: unknown): AssistantChipView | undefined {
	return isObject(v) && isString(v.label) && isCommand(v.command) && typeof v.enabled === 'boolean' && isNullableString(v.hint) && (v.request === undefined || isString(v.request))
		? { label: v.label, command: v.command, enabled: v.enabled, hint: v.hint, ...(isString(v.request) ? { request: v.request } : {}) } : undefined;
}

function parseApproval(v: unknown): AssistantApprovalView | undefined {
	return isObject(v) && isString(v.id) && isString(v.summary) && isNullableString(v.detail) && isNullableString(v.sessionKey) && isNullableString(v.stepId)
		&& typeof v.write === 'boolean' && (v.edit === undefined || parseEdit(v.edit) !== undefined)
		? { id: v.id, summary: v.summary, detail: v.detail, sessionKey: v.sessionKey, stepId: v.stepId, write: v.write, ...(v.edit !== undefined ? { edit: parseEdit(v.edit)! } : {}) } : undefined;
}

function parseEdit(v: unknown): AssistantEditView | undefined {
	return isObject(v) && isCount(v.index) && v.index > 0 && isString(v.file) && isString(v.oldText) && isString(v.newText) && (v.replaceAll === undefined || typeof v.replaceAll === 'boolean')
		? { index: v.index, file: v.file, oldText: v.oldText, newText: v.newText, ...(v.replaceAll === true ? { replaceAll: true } : {}) } : undefined;
}

function parseDecision(v: unknown): AssistantDecisionView | undefined {
	return isObject(v) && typeof v.blocking === 'boolean' && isString(v.text) && isNullableString(v.pick) ? { blocking: v.blocking, text: v.text, pick: v.pick } : undefined;
}

function parseDeviation(v: unknown): AssistantDeviationView | undefined {
	return isObject(v) && isString(v.section) && isString(v.what) && isString(v.why) && isString(v.date)
		? { section: v.section, what: v.what, why: v.why, date: v.date } : undefined;
}

function parseNotePreview(v: unknown): AssistantNotePreviewView | null | undefined {
	if (v === null) {
		return null;
	}
	if (!isObject(v) || !isString(v.file) || !isNullableString(v.status) || typeof v.canComparePrevious !== 'boolean') {
		return undefined;
	}
	const decisions = parseList(v.decisions, parseDecision);
	const deviations = v.deviations === null ? null : parseList(v.deviations, parseDeviation);
	return decisions && deviations !== undefined ? { file: v.file, status: v.status, decisions, canComparePrevious: v.canComparePrevious, deviations } : undefined;
}

function parseReportPreview(v: unknown): AssistantReportPreviewView | null | undefined {
	if (v === null) {
		return null;
	}
	return isObject(v) && isString(v.file) && (v.verdict === null || v.verdict === 'pass' || v.verdict === 'fail') && isNullableString(v.status) && isCount(v.proposedChanges)
		&& (v.unitTests === undefined || isString(v.unitTests))
		? { file: v.file, verdict: v.verdict, status: v.status, proposedChanges: v.proposedChanges, ...(isString(v.unitTests) ? { unitTests: v.unitTests } : {}) } : undefined;
}

function parseStage(v: unknown): AssistantStageView | undefined {
	return isObject(v) && typeof v.design === 'boolean' && typeof v.author === 'boolean' && typeof v.test === 'boolean'
		? { design: v.design, author: v.author, test: v.test } : undefined;
}

function parseAttachment(v: unknown): AssistantAttachmentView | null | undefined {
	if (v === null) {
		return null;
	}
	return isObject(v) && isString(v.file) && isString(v.name) && isNullableString(v.hint) ? { file: v.file, name: v.name, hint: v.hint } : undefined;
}

function parseStartChip(v: unknown): AssistantStartChipView | undefined {
	return isObject(v) && isString(v.id) && (START_CHIP_IDS as readonly string[]).includes(v.id) && isString(v.label) && typeof v.enabled === 'boolean' && isNullableString(v.hint)
		? { id: v.id as AssistantStartChipId, label: v.label, enabled: v.enabled, hint: v.hint } : undefined;
}

function parseTurn(v: unknown): AssistantTurnView | undefined {
	if (!isObject(v) || !isString(v.id) || !isCommand(v.command) || !isString(v.text) || !isString(v.skill) || !isString(v.model) || !isString(v.reply)
		|| !isString(v.review) || !REVIEWS.includes(v.review) || !isString(v.outcome) || !OUTCOMES.includes(v.outcome) || !isNullableString(v.notice)
		|| !isCount(v.elapsedMs) || !isCount(v.waitingMs) || !isCount(v.lintRounds) || !isNullableString(v.lintFailing)
		|| (v.mode !== undefined && !(isString(v.mode) && MODES.includes(v.mode))) || (v.skippedEdits !== undefined && !isCount(v.skippedEdits))
		|| (v.testFileNote !== undefined && !isString(v.testFileNote))) {
		return undefined;
	}
	const steps = parseList(v.steps, parseStep);
	const files = parseList(v.files, parseFile);
	const actions = parseList(v.actions, parseAction);
	const chips = parseList(v.chips, parseChip);
	const note = parseNote(v.note);
	const approvals = parseList(v.approvals, parseApproval);
	const notePreview = parseNotePreview(v.notePreview);
	const reportPreview = parseReportPreview(v.reportPreview);
	if (!steps || !files || !actions || !chips || note === undefined || !approvals || notePreview === undefined || reportPreview === undefined) {
		return undefined;
	}
	return {
		id: v.id, command: v.command, text: v.text, skill: v.skill, model: v.model, steps, reply: v.reply, files, review: v.review as AssistantReview, note, notePreview,
		actions, chips, outcome: v.outcome as AssistantOutcome, notice: v.notice, elapsedMs: v.elapsedMs, waitingMs: v.waitingMs, approvals,
		lintRounds: v.lintRounds, lintFailing: v.lintFailing, reportPreview, ...(isString(v.mode) ? { mode: v.mode as AssistantMode } : {}),
		...(isCount(v.skippedEdits) && v.skippedEdits > 0 ? { skippedEdits: v.skippedEdits } : {}),
		...(isString(v.testFileNote) ? { testFileNote: v.testFileNote } : {}),
	};
}

/** A host message, copied with only its own fields, or `undefined` for anything malformed. */
export function parseAssistantHostMessage(v: unknown): AssistantHostMessage | undefined {
	if (!isObject(v) || v.type !== 'state' || !isString(v.access) || !ACCESS.includes(v.access) || !isString(v.status) || !STATUS.includes(v.status)
		|| !isNullableString(v.error) || !isNullableString(v.folder) || !isNullableString(v.buildHint) || !isNullableString(v.testHint)
		|| (v.changeHint !== undefined && !isNullableString(v.changeHint)) || (v.askHint !== undefined && !isNullableString(v.askHint)) || (v.unitTestsNote !== undefined && !isNullableString(v.unitTestsNote))
		|| !isNullableString(v.platform) || (v.skills !== 'bundled' && v.skills !== 'local' && v.skills !== 'latest' && v.skills !== null)
		|| !(v.skillsProblem === null || (isString(v.skillsProblem) && Object.hasOwn(BAD_SKILLS_PATH_TEXTS, v.skillsProblem)))
		|| !isString(v.model) || !isNullableString(v.modelNotAllowed) || !isNullableString(v.host) || !isNullableString(v.accessMessage)
		|| !(v.accessOrigin === null || v.accessOrigin === 'run' || v.accessOrigin === 'test')) {
		return undefined;
	}
	const questions = parseQuestions(v.questions);
	const turns = parseList(v.turns, parseTurn);
	const runtime = parseRuntime(v.runtime);
	const stage = parseStage(v.stage);
	const latest = v.skillsLatest;
	// Story 10: the downloaded copy's commit with `latest`, and only then.
	const skillsLatest = v.skills !== 'latest' ? (latest === null ? null : undefined)
		: isObject(latest) && isString(latest.sha) && /^[0-9a-f]{7,40}$/.test(latest.sha) && isString(latest.date) ? { sha: latest.sha, date: latest.date } : undefined;
	if (questions === undefined || turns === undefined || runtime === undefined || stage === undefined || skillsLatest === undefined) {
		return undefined;
	}
	const attachment = parseAttachment(v.attachment);
	const startChips = parseList(v.startChips, parseStartChip);
	if (attachment === undefined || startChips === undefined) {
		return undefined;
	}
	return {
		type: 'state', access: v.access as AssistantAccess, platform: v.platform, runtime, skills: v.skills, skillsProblem: v.skillsProblem as SkillsPathProblem | null, skillsLatest,
		status: v.status as AssistantStatus, turns, folder: v.folder, stage, buildHint: v.buildHint, testHint: v.testHint, questions, error: v.error,
		model: v.model, modelNotAllowed: v.modelNotAllowed, host: v.host, accessMessage: v.accessMessage, accessOrigin: v.accessOrigin, attachment, startChips,
		...(v.changeHint !== undefined ? { changeHint: v.changeHint as string | null } : {}),
		...(v.askHint !== undefined ? { askHint: v.askHint as string | null } : {}),
		...(v.unitTestsNote !== undefined ? { unitTestsNote: v.unitTestsNote as string | null } : {}),
	};
}

/** A webview message, copied with only its own fields, or `undefined` for anything malformed. */
export function parseAssistantWebviewMessage(v: unknown): AssistantWebviewMessage | undefined {
	if (!isObject(v)) {
		return undefined;
	}
	switch (v.type) {
		case 'ready':
		case 'stopRequested':
		case 'setUpAccessRequested':
		case 'chooseModelRequested':
		case 'testConnectionRequested':
		case 'openSettingsRequested':
		case 'installRuntimeRequested':
		case 'updateRuntimeRequested':
		case 'tryLatestSkillsRequested':
		case 'newConversation':
		case 'detach':
			return { type: v.type };
		case 'openEditDiff':
			return isString(v.id) ? { type: 'openEditDiff', id: v.id } : undefined;
		case 'startChipClicked':
			return isString(v.chip) && (START_CHIP_IDS as readonly string[]).includes(v.chip) ? { type: 'startChipClicked', chip: v.chip as AssistantStartChipId } : undefined;
		case 'runRequested':
			if (!isString(v.request) || v.request.trim() === '' || v.request.length > MAX_REQUEST_CHARS || (v.command !== undefined && !isCommand(v.command))
				|| (v.turn !== undefined && !isString(v.turn))) {
				return undefined;
			}
			return { type: 'runRequested', command: v.command ?? 'design', request: v.request, ...(isString(v.turn) ? { turn: v.turn } : {}) };
		case 'openFileDiff':
			return isString(v.turn) && isString(v.path) ? { type: 'openFileDiff', turn: v.turn, path: v.path } : undefined;
		case 'compareNotePrevious':
		case 'keepTurn':
		case 'undoTurn':
			return isString(v.turn) ? { type: v.type, turn: v.turn } : undefined;
		case 'turnAction':
			return isString(v.turn) && isString(v.action) ? { type: 'turnAction', turn: v.turn, action: v.action } : undefined;
		case 'copyText':
			return isString(v.text) && v.text !== '' && v.text.length <= MAX_COPY_CHARS ? { type: 'copyText', text: v.text } : undefined;
		case 'openLink':
			return isString(v.href) && v.href.length <= 4096 ? { type: 'openLink', href: v.href } : undefined;
		case 'approvalDecided':
			return isString(v.id) && isString(v.decision) && (APPROVAL_DECISIONS as readonly string[]).includes(v.decision)
				? { type: 'approvalDecided', id: v.id, decision: v.decision as AssistantApprovalDecision } : undefined;
		case 'answered': {
			if (!isString(v.id) || !Array.isArray(v.answers) || !v.answers.every(isString)) {
				return undefined;
			}
			return { type: 'answered', id: v.id, answers: [...v.answers as string[]] };
		}
		default:
			return undefined;
	}
}
