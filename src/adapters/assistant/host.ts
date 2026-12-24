// The RPCN AI Assistant's host port (AD-26, story 8.1): the one boundary between the assistant view and
// whatever runs the agent. The view and its controller see only this port; the first adapter is the
// embedded Claude Agent SDK (`agentSdkHost.ts`), the integration tests use a scripted in-memory one
// (`src/test/helpers/fakeAssistantHost.ts`). No `vscode` or SDK import here (eslint keeps `vscode` out).
//
// A run: `start` with the request, events through the listener while it goes, then exactly one
// `result` or `error` as its last event, and the promise settles. While a `question` or an `approval`
// is open the run waits for `answer` or `approve` with its id (several may be open at once, each by its
// id; `withdrawn` closes one the agent gave up on); `cancel` ends it (the open ones are refused, and the
// run's last event is a `result` with `stopped`). Story 6: a run reports its session (`session`), and a
// request with `sessionId` resumes that session (a follow-up in the same conversation). Story 8.5: a call whose session key the view's session
// memory holds (`isRemembered`) does not ask: a `remembered` event instead.

import * as fs from 'fs';
import * as path from 'path';
import type { FeatureData } from './featureTools';
import type { RuntimeFiles } from './runtime';

/**
 * The skills every `rpcn-skills` copy must have (a `path` or `latest` copy without one is refused), and that the
 * model is always offered (the `skills` allowlist).
 */
export const RPCN_SKILLS = ['rpcn-design', 'rpcn-author', 'rpcn-test'] as const;
/** Story 86: the skill `/ask` runs: offered when the copy has it, never required. */
export const EXPLAIN_SKILL = 'rpcn-explain';
export type RpcnSkill = typeof RPCN_SKILLS[number] | typeof EXPLAIN_SKILL;

/** Story 86: whether the skills copy `skillsDir` has rpcn-explain (its `SKILL.md` and its `scripts/rpcn_check.py`, which an ask run uses). */
export function hasExplainSkill(skillsDir: string): boolean {
	const isFile = (rel: string) => {
		try {
			return fs.statSync(path.join(skillsDir, 'skills', EXPLAIN_SKILL, rel)).isFile();
		} catch {
			return false;
		}
	};
	return isFile('SKILL.md') && isFile(path.join('scripts', 'rpcn_check.py'));
}

/** Story 86: the skills the model is offered from the copy `skillsDir`: the required three, and rpcn-explain when the copy has it. */
export function offeredSkills(skillsDir: string): string[] {
	return [...RPCN_SKILLS, ...(hasExplainSkill(skillsDir) ? [EXPLAIN_SKILL] : [])];
}

/**
 * Story 13: the run kinds on an attached pipeline (see `AssistantRequest.mode`; story 14: `change`). Story 86: `ask`,
 * rpcn-explain on a component question (`/ask`), never on the attached pipeline.
 */
export type AssistantMode = 'describe' | 'explain' | 'change' | 'ask';

/** How the key is sent: `Authorization: Bearer` (`ANTHROPIC_AUTH_TOKEN`) or `x-api-key` (`ANTHROPIC_API_KEY`). */
export type AssistantAuth = 'bearer' | 'x-api-key';

export interface AssistantQuestionOption {
	readonly label: string;
	readonly description: string;
}

/** One `AskUserQuestion` question, as the skill asked it. */
export interface AssistantQuestion {
	readonly question: string;
	readonly header: string;
	readonly options: readonly AssistantQuestionOption[];
	readonly multiSelect: boolean;
}

/** The answers to one `question` event, by question text (as `AskUserQuestion` takes them back). */
export type AssistantAnswers = Readonly<Record<string, string>>;

export type AssistantEvent =
	/**
	 * Story 6: the agent's session id (the SDK's init message): the view passes it back as `sessionId` on the
	 * conversation's next request, which resumes it.
	 */
	| { readonly type: 'session'; readonly id: string }
	/** A line of the run that is no tool call, already short and plain (such as "Started (model)", a retry). */
	| { readonly type: 'progress'; readonly text: string }
	/** Story 8.12: a top-level tool call began: its step row (`label` from `toolProgress`). */
	/** `detail`: a shell step's command on one line, clipped; `fullDetail`: all of it (new lines kept, unmasked), when longer or multi-line. */
	/** Story 6: `readPath`, a Read's file (absolute, unmasked; the view keeps it to itself, never posts it). */
	/**
	 * Story 8.7: `lint`, an `rpcn_check lint` call (the shell form or the `rpcn_lint` tool): the file it lints
	 * (its first, absolute and unmasked; `''`: none named). The view numbers an author turn's lint rounds.
	 */
	| { readonly type: 'step'; readonly id: string; readonly label: string; readonly detail?: string; readonly fullDetail?: string; readonly readPath?: string; readonly lint?: string }
	/**
	 * Story 8.12: that tool call's result: ok or failed, and a short result (at most `STEP_RESULT_CHARS`; may be empty).
	 * Story 8.7: `lint`, a lint call's outcome from its envelope: its error count and its first error's
	 * first line (`null`: none, or no envelope).
	 */
	| { readonly type: 'stepDone'; readonly id: string; readonly ok: boolean; readonly result: string; readonly lint?: LintOutcome }
	/** Story 8.12: top-level text of the model's reply, in order (the view joins the pieces). */
	| { readonly type: 'reply'; readonly text: string }
	/**
	 * Story 8.12: the run is about to write `path` (absolute) for the first time: its content before
	 * (`null`: it did not exist). `tooLarge`: over `SNAPSHOT_MAX_BYTES`, so not kept (`before` is `null`).
	 */
	| { readonly type: 'fileChanging'; readonly path: string; readonly before: string | null; readonly tooLarge?: boolean }
	/** The skill asks; answer with `answer(id, …)`. */
	| { readonly type: 'question'; readonly id: string; readonly questions: readonly AssistantQuestion[] }
	/**
	 * A tool call outside the boundaries asks; decide with `approve(id, …)`. Story 8.5: `sessionKey`, from
	 * the rules, is what Allow for this session remembers (`null`: the call always asks). Story 14: `edit`, an
	 * Edit's hunk (its `old_string` and `new_string`, unmasked; `replaceAll` its `replace_all`), for the diff card.
	 */
	| {
		readonly type: 'approval'; readonly id: string; readonly tool: string; readonly summary: string; readonly detail?: string; readonly stepId?: string;
		readonly sessionKey: string | null; readonly edit?: AssistantEdit;
	}
	/** Story 8.5: a call that would ask, allowed without a card because the session memory holds its key. */
	| { readonly type: 'remembered'; readonly sessionKey: string; readonly stepId?: string }
	/** An open `question` or `approval` the agent no longer waits for (its request was aborted): its card goes. */
	| { readonly type: 'withdrawn'; readonly id: string }
	/** A file the agent wrote (absolute path). */
	| { readonly type: 'fileWritten'; readonly path: string }
	/** The run ended: done, or (`stopped`) cancelled. */
	| { readonly type: 'result'; readonly stopped: boolean; readonly text?: string }
	/**
	 * The run ended with an error (its text, not yet masked by the view). Story 8.2: `runtimeMissing` when
	 * the assistant runtime the view found is gone (or cannot be loaded) as the run starts; the view then
	 * shows its runtime state, not an error.
	 */
	| { readonly type: 'error'; readonly message: string; readonly runtimeMissing?: boolean };

/** Story 14: an Edit's hunk, as the approval carries it. */
export interface AssistantEdit {
	readonly oldString: string;
	readonly newString: string;
	readonly replaceAll?: boolean;
}

/** Story 14: an Edit call's hunk (`undefined`: not an Edit, or no strings in its input). */
export function editOf(tool: string, input: Record<string, unknown>): AssistantEdit | undefined {
	if (tool !== 'Edit' || typeof input.old_string !== 'string' || typeof input.new_string !== 'string') {
		return undefined;
	}
	return { oldString: input.old_string, newString: input.new_string, ...(input.replace_all === true ? { replaceAll: true } : {}) };
}

/** Story 8.7: a lint call's outcome (`errors` 0: clean). */
export interface LintOutcome {
	readonly errors: number;
	readonly first: string | null;
}

/** Story 8.12: the longest short result of a step row. */
export const STEP_RESULT_CHARS = 60;
/** Story 8.12: files larger than this are not snapshotted before a write (their row says "too large to undo"). */
export const SNAPSHOT_MAX_BYTES = 1024 * 1024;

/** Story 8.5: the user's decision on an approval: allow this call, allow its key for the session, or deny. */
export type ApprovalDecision = 'once' | 'session' | 'deny';

export type AssistantListener = (event: AssistantEvent) => void;

/** What one run is asked to do. */
export interface AssistantRequest {
	/** The user's request, as typed (the text after its slash command; story 8.7: may be empty for `/build`). */
	readonly prompt: string;
	/**
	 * The skill the request runs (story 8.1: `rpcn-design`; story 8.7: `rpcn-author` for `/build`; story 9: `rpcn-test` for `/test`).
	 * Story 13: absent only with `mode: 'explain'` (a run that names no skill). Story 86: `rpcn-explain` with `mode: 'ask'`.
	 */
	readonly skill?: RpcnSkill;
	/**
	 * Story 13: a run on an attached pipeline (`pipeline`): `describe`, rpcn-design's describe mode (only the
	 * pipeline's `<name>.design.md` is written; the pipeline's own files are never changed); `explain`, a
	 * read-only answer with no skill named (every write, and every shell command but the skills' own
	 * `rpcn_check.py`, is denied). Story 14: `change`, rpcn-author's change mode on the attached pipeline (each
	 * Edit of an existing file asks with its own diff card; a whole-file write over a pipeline file is denied).
	 * Story 86: `ask`, rpcn-explain on the question as typed (no pipeline: never the attached one): every write, WebSearch and
	 * WebFetch, every shell command but the skills' own `rpcn_check.py` (its `source` included, with no card), and every
	 * `run` are denied. Absent: the request as its skill runs it.
	 */
	readonly mode?: AssistantMode;
	/** Story 8.7: the ready design note a build runs from (workspace-relative, `/`-separated); absent: none. */
	readonly note?: string;
	/**
	 * Story 9: the pipeline a test run tests (`<name>.yaml`/`.yml`, workspace-relative, `/`-separated); absent: none.
	 * Story 13: with `mode`, the attached pipeline the run describes or explains (story 14: or changes).
	 */
	readonly pipeline?: string;
	/**
	 * Epic 9, story 2: a `/unittests` run (rpcn-test on `pipeline`, as `/test`, its prompt asking for the pipeline's
	 * `rpk connect test` unit tests); absent: not one.
	 */
	readonly unitTests?: boolean;
	/**
	 * Story 72: a change run (`mode: 'change'`) that applies this test report's Proposed changes (Fix from the report;
	 * workspace-relative, `/`-separated) to `pipeline`; absent: a change as the request asks.
	 */
	readonly report?: string;
	/** Story 72: with `report`, the one item to apply (its number and title); absent: every item. */
	readonly reportItem?: { readonly number: number; readonly title: string };
	/**
	 * Story 6: the conversation's session (a `session` event's id) to resume: a follow-up. Absent: the
	 * conversation's first request, a new session.
	 */
	readonly sessionId?: string;
}

/** Everything an adapter needs, as plain values (read by the vscode glue). */
export interface AssistantHostConfig {
	readonly model: string;
	readonly baseUrl: string;
	readonly auth: AssistantAuth;
	/** The key, from the secret storage; only ever passed on in the agent's environment. */
	readonly apiKey: string;
	/** The workspace folder: the agent's `cwd`, the only place it may write. */
	readonly workspace: string;
	/** The `rpcn-skills` copy in use (a Claude Code plugin folder): the bundled one, or `skillsPath`'s (story 8.2). */
	readonly skillsDir: string;
	/** The Redpanda Connect binary AD-9 resolved (`RPCN_BINARY`). */
	readonly rpcnBinary: string;
	/** The extension's global storage: the agent's config, `uv` and XDG folders go under it. */
	readonly storageDir: string;
	/** The extension's environment the agent's is built from (only `PATH`, `HOME`, `LANG` and `PASS_THROUGH` are taken). */
	readonly baseEnv: Readonly<Record<string, string | undefined>>;
	/** A log line (the vscode glue masks it). */
	readonly log: (line: string) => void;
	/** No message from the agent this long, while nothing waits on the user, ends the run (default 5 min; a test's seam). */
	readonly idleTimeoutMs?: number;
	/**
	 * Story 8.2 (review 3): the installed assistant runtime's SDK entry and Claude Code binary, as the view
	 * found them when the run started; loaded only from there (gone by then: a `runtimeMissing` error).
	 */
	readonly runtime: RuntimeFiles;
	/**
	 * Story 8.5: whether the session memory (the view's, in memory, for the window's life) holds a call's
	 * session key; such a call is allowed without asking (`remembered`). Absent: nothing is remembered.
	 */
	readonly isRemembered?: (sessionKey: string) => boolean;
	/**
	 * Story 8.4: the host's masking (the key, the home folder), applied to the rpcn tools' results before the
	 * model sees them. Absent: the key and `baseEnv.HOME` only.
	 */
	readonly mask?: (text: string) => string;
	/**
	 * Story 8.8: the read-only feature tools' data (the graph model, Problems, environment variable names, the
	 * Cloud view's cache), plain data the vscode glue reads. Story 8.17: and the metrics; story 8.18: and the recent log errors. Absent: those tools are not offered.
	 */
	readonly features?: FeatureData;
}

export interface AssistantHost {
	/** Runs one request; settles once its last event (`result` or `error`) is sent. Never rejects. */
	start(request: AssistantRequest, listener: AssistantListener): Promise<void>;
	/** Answers an open `question` (`undefined`: dismissed, the skill gets a refusal). */
	answer(id: string, answers: AssistantAnswers | undefined): void;
	/** Decides an open `approval` (`once` and `session` allow it, `deny` denies it). */
	approve(id: string, decision: ApprovalDecision): void;
	/** Stops the run (no effect when none runs). */
	cancel(): void;
}

export type AssistantHostFactory = (config: AssistantHostConfig) => AssistantHost;

/** The questions of an `AskUserQuestion` input, or `undefined` when it holds none in the expected shape. */
export function questionsOf(input: unknown): AssistantQuestion[] | undefined {
	const list = (input as { questions?: unknown } | null)?.questions;
	if (!Array.isArray(list) || list.length === 0) {
		return undefined;
	}
	const out: AssistantQuestion[] = [];
	for (const q of list as Record<string, unknown>[]) {
		if (!q || typeof q.question !== 'string' || !Array.isArray(q.options)) {
			return undefined;
		}
		const options = (q.options as Record<string, unknown>[])
			.filter((o) => o && typeof o.label === 'string')
			.map((o) => ({ label: o.label as string, description: typeof o.description === 'string' ? o.description : '' }));
		out.push({ question: q.question, header: typeof q.header === 'string' ? q.header : '', options, multiSelect: q.multiSelect === true });
	}
	return out;
}
