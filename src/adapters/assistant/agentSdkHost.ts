// The first `AssistantHost` adapter (AD-26, story 8.1): the Claude Agent SDK, embedded in the extension
// host, ported from spike 65 (`scripts/spike/assistant-host/src/extension.ts`). One `query()` per run:
//   - `model`, and `env` built whole (`env.ts`: the base URL and the key only there);
//   - the bundled `rpcn-skills` copy as a local plugin, `skills` limited to the RPCN skills (story 86: rpcn-explain
//     among them only in an `ask` run, when the copy has it, `offeredSkills`);
//   - `settingSources: []` (the user's own Claude configuration is not loaded);
//   - story 6: the session kept (`persistSession`, its transcript under the agent's `CLAUDE_CONFIG_DIR`),
//     reported as a `session` event from the init message; a request with `sessionId` resumes it, and a
//     resume whose session is gone starts a new one once, with a "Started a new session" line;
//   - `cwd` the workspace folder;
//   - an in-process tool server, `rpcn`, with `alwaysLoad`; story 8.4: its eight `rpcn_*` tools
//     (`rpcnTools.ts`) run the run's skill's `rpcn_check.py` with the agent's environment, and the prompt
//     tells the agent to prefer them to the shell form; story 8.8: with `features`, its four read-only
//     feature tools (`featureTools.ts`) too (story 8.17: and `metrics`; story 8.18: and `log_errors`);
//   - a PreToolUse hook and `canUseTool` over the same rules (`rules.ts`, `decide`); each
//     `AskUserQuestion` becomes a `question` event and waits for `answer`, any other call that asks an
//     `approval` event (with its session key) that waits for `approve`; story 8.5: a call whose session
//     key the view remembers (`isRemembered`) is allowed at once, with a `remembered` event. The hook says
//     `ask` for a shell command that asks, so it reaches `canUseTool` even when Claude Code deems it
//     read-only (it would run it unasked otherwise);
//   - a PostToolUse hook on the write tools, which becomes `fileWritten`;
//   - story 8.12: each top-level tool call a `step` and its result a `stepDone`, the model's text `reply`;
//     before a run's first write to a path in the workspace (the PreToolUse hook, unless denied), that
//     file's content as a `fileChanging` (its snapshot, in memory only);
//   - story 13: a request with `mode` runs on an attached pipeline: `describe` (rpcn-design's describe mode,
//     "Describe the pipeline `<file>`: …") or `explain` (no skill named; the rules deny every write); story 14:
//     `change` (rpcn-author's change mode, "Change the pipeline `<file>`: …"): an Edit that asks carries its hunk
//     (`edit`, the diff card), and a skipped one is denied with "The user skipped this edit."; story 86: `ask`
//     (`/ask`, rpcn-explain named, the question as typed; no pipeline; the rules' read-only, offline `ask` mode);
//   - story 9: a `/test` request names its pipeline (`Test the pipeline \`<file>\`.`); the agent's `TMPDIR` is
//     its own folder in the extension's storage, emptied as each run starts, where writes need no card;
//   - a refusal by the endpoint (401, 403), which Claude Code retries for about three minutes, ends the
//     run at its first `api_retry` with an error (the other retries are progress lines).
// The SDK is ESM only: loaded with a dynamic `import()` on the first run (it is external to the bundle).
// Story 8.2: it is never in the extension; the view hands over the installed assistant runtime it found
// (`runtime.ts`: `<globalStorage>/agent-runtime/<sdkVersion>/`, or the development override): the SDK is
// imported from that runtime's `sdk.mjs` by its path (review 2: never looked up by name), and its Claude
// Code binary is `pathToClaudeCodeExecutable`. When either is gone as the run starts, or the SDK says its
// binary is not found, the run ends with a `runtimeMissing` error (the view shows its runtime state).
// No `vscode` import.

import * as fs from 'fs';
import * as path from 'path';
import { pathToFileURL } from 'url';
import type { CanUseTool, HookCallback, Options, PermissionResult } from '@anthropic-ai/claude-agent-sdk' with { 'resolution-mode': 'import' };
import { agentFolders, agentTmpDir, buildAgentEnv, resetAgentTmp } from './env';
import { isNoConversation, NEW_SESSION_TEXT, resultEventOf, retryOf, StreamMapper } from './events';
import {
	editOf, offeredSkills, questionsOf, RPCN_SKILLS, type ApprovalDecision, type AssistantAnswers, type AssistantEvent, type AssistantHost, type AssistantHostConfig, type AssistantListener, type AssistantRequest,
} from './host';
import { isExecutable } from './runtime';
import { callFeatureTool, FEATURE_TOOLS, type FeatureToolContext } from './featureTools';
import { basicMask, callRpcnTool, rpcnCheckScript, RPCN_TOOLS, type RpcnToolContext } from './rpcnTools';
import { snapshotOf, SNAPSHOT_TOOLS } from './snapshot';
import { approvalDetail, approvalSummary, canUseToolDecision, isInside, preToolUseDecision, SKIPPED_EDIT_TEXT, type BoundaryContext } from './rules';
import { testFileOf } from '../../core/testCases';

type Sdk = typeof import('@anthropic-ai/claude-agent-sdk', { with: { 'resolution-mode': 'import' } });

let loading: Promise<Sdk> | undefined;
let loadingEntry = '';

/** The error of a run whose runtime went after the view's check. */
export const RUNTIME_GONE_TEXT = 'The assistant runtime is no longer installed.';

/** Whether an error is the SDK's own "binary not found" (its runtime is incomplete). */
export function isBinaryMissing(message: string): boolean {
	return /native cli binary[\s\S]*not found|claude code (executable|native binary) not found/i.test(message);
}

/** Review 2: the SDK imported from its own entry file (never looked up by name, which walks every ancestor `node_modules`). */
export function importSdkFrom(entry: string): Promise<Sdk> {
	return import(pathToFileURL(entry).href) as Promise<Sdk>;
}

/** The SDK module, imported once per entry (ESM from a CommonJS bundle); a failed import is tried again next time (review 16). */
export function loadSdk(importer: () => Promise<Sdk>, entry = ''): Promise<Sdk> {
	if (loading && loadingEntry !== entry) {
		loading = undefined;
	}
	loadingEntry = entry;
	if (!loading) {
		const attempt = importer();
		loading = attempt;
		attempt.catch(() => {
			if (loading === attempt) {
				loading = undefined;
			}
		});
	}
	return loading;
}

/** Review 8: no message from the agent this long (while nothing waits on the user) ends the run. */
export const IDLE_TIMEOUT_MS = 5 * 60_000;

/** The idle timeout's error line. */
export function idleTimeoutText(ms: number): string {
	const minutes = ms / 60_000;
	return Number.isInteger(minutes) && minutes >= 1
		? `No answer from the assistant for ${minutes} minute${minutes === 1 ? '' : 's'}: the run was stopped.`
		: `No answer from the assistant for ${Math.round(ms / 1000)} s: the run was stopped.`;
}

/** The in-process tool server's name: its tools are `mcp__rpcn__<name>`. */
export const TOOL_SERVER = 'rpcn';
/** How many turns one run may take. */
export const MAX_TURNS = 80;
const STDERR_CHARS = 300;

/** Story 8.4: the prompt's rule on the host's own rpcn tools. */
export const PREFER_TOOLS_RULE = `The host offers mcp__${TOOL_SERVER}__rpcn_* tools that run the same rpcn_check checks on the user's own binary: `
	+ 'prefer them to running rpcn_check.py through the shell.';

/** Story 8.7: the line of a build's prompt that names the ready note it builds from. */
export function buildFromNoteText(note: string): string {
	return `Build the pipeline from \`${note}\`.`;
}

/** Story 9: the line of a test run's prompt that names the pipeline it tests. */
export function testPipelineText(pipeline: string): string {
	return `Test the pipeline \`${pipeline}\`.`;
}

/** Epic 9, story 2: a pipeline's test file as the binary pairs it (`flows/a.yaml` → `flows/a_benthos_test.yaml`), `/`-separated as given. */
export function testFileOfPipelineText(pipeline: string): string {
	return path.posix.join(path.posix.dirname(pipeline), path.basename(testFileOf(pipeline) ?? pipeline));
}

/**
 * Epic 9, story 2: the lead of a `/unittests` run's prompt: rpcn-test's full check (it has no unit-tests-only mode),
 * its unit tests written only when the test file is not there yet, and run.
 */
export function unitTestsPipelineText(pipeline: string): string {
	return `Write and run the \`rpk connect test\` unit tests of the pipeline \`${pipeline}\`: test the pipeline as usual, with every check, `
		+ `writing its unit tests \`${testFileOfPipelineText(pipeline)}\` only when that file does not exist yet; an existing test file is run as it is, never added to.`;
}

/**
 * Story 9: the test run's rule on temporary files (the agent's own `TMPDIR`; writes under `/tmp` are denied).
 * Story 84: since rpcn-skills `ec6aa38` the skills put their copies in the temp folder the host names (change
 * request fix-pin-versions-and-the-author-header-doc, landed), else `/tmp`; this rule is how the host names it.
 */
export function tmpDirRule(tmpDir: string): string {
	return `Put temporary files (the dry run's, the fix checks' and the change copies) in \`${tmpDir}\`, this run's TMPDIR, never under /tmp: writes there are denied.`;
}

/** Story 13: the design note of a pipeline (`flows/a.yaml` → `flows/a.design.md`), `/`-separated as given. */
export function noteOfPipelineText(pipeline: string): string {
	return pipeline.replace(/\.ya?ml$/, '.design.md');
}

/**
 * Story 13: the line of a describe run's prompt (rpcn-design's describe mode: "describe my pipeline
 * `<dir>/<name>.yaml`", `references/describe.md`).
 */
export function describePipelineText(pipeline: string): string {
	return `Describe the pipeline \`${pipeline}\`: write its design note \`${noteOfPipelineText(pipeline)}\` for what the config does today. `
		+ 'Never change the pipeline, its resources, .blobl or .env.example files: those writes are denied.';
}

/**
 * Story 14: the lead of a change run's prompt (rpcn-author's change mode, interactive: `references/change.md`,
 * "change `orders.yaml` to …").
 */
export function changePipelineText(pipeline: string): string {
	return `Change the pipeline \`${pipeline}\` as the request below asks (change mode, interactive): apply each change to the files with Edit, one hunk per Edit; `
		+ 'the user applies or skips each one. Never Write an existing file nor replace a whole file; a skipped Edit is reported, never retried another way. '
		+ 'Write no .change.md proposal.';
}

/**
 * Story 72: the lead of Fix from the report's change run: rpcn-author applies the test report (its Step 7,
 * `references/apply-report.md`) interactively, one hunk per Edit, each applied or skipped by the user; the report is
 * never edited, no `.change.md` is written. With `item`: only that item, every other one left untouched.
 */
export function fixFromReportText(pipeline: string, report: string, item?: { readonly number: number; readonly title: string }): string {
	// The title is the report's (model-written) text: quoted as a JSON string, the item named by its number.
	const which = item
		? ` Apply only item ${item.number} (titled ${JSON.stringify(item.title)}) of its Proposed changes, and leave every other item untouched.`
		: ' Apply each item of its Proposed changes, in the report\'s order.';
	return `Apply the test report \`${report}\` to the pipeline \`${pipeline}\` (Step 7, interactively).${which} `
		+ 'Apply each diff with Edit, one hunk per Edit; the user applies or skips each one. Never Write an existing file nor replace a whole file; '
		+ 'a skipped Edit is reported, never retried another way. Never edit the report. Write no .change.md proposal.';
}

/** Story 13: the line of an explain run's prompt (no skill: an answer from the files, nothing written). */
export function explainPipelineText(pipeline: string): string {
	return `Explain the pipeline \`${pipeline}\`: answer from its files (the pipeline, its resources, .blobl and .env.example files, its design note and test report when they exist) `
		+ 'and the rpcn tools. Write nothing: every file write is denied, and so is every shell command but rpcn_check.py.';
}

/**
 * The prompt one request runs with: the skill named, the tools rule (story 8.4), then the request as typed.
 * Story 8.7: with a note (`/build`), the line naming it first, then the user's text if any. Story 9: with a
 * pipeline (`/test`), "Test the pipeline `<file>`." first, and (`tmpDir`) the temporary files rule.
 * Story 13: `mode` first: `describe` leads with "Describe the pipeline `<file>`: …" (rpcn-design named);
 * `explain` names no skill, and leads with "Explain the pipeline `<file>`: …". A describe follow-up (`sessionId`) has no lead.
 * Story 14: `change` leads with "Change the pipeline `<file>` …" (rpcn-author named), on every request (story 72: with
 * `report`, "Apply the test report `<report>` …", `fixFromReportText`).
 * Epic 9, story 2: `unitTests` (`/unittests`) leads with "Write and run the `rpk connect test` unit tests of the pipeline `<file>` …"
 * in place of the Test line, with the same temporary files rule.
 * Story 86: `ask` (`/ask`) names rpcn-explain, then the question as typed: no lead (never a pipeline), no temporary files rule.
 */
export function promptFor(request: AssistantRequest, tmpDir?: string): string {
	const pipeline = request.pipeline ?? '';
	// Story 13: a describe follow-up (a resumed session) sends the user's text after the skill line, with no lead again.
	const lead = request.mode === 'ask' ? undefined
		: request.mode === 'describe' ? (request.sessionId === undefined ? describePipelineText(pipeline) : undefined)
		: request.mode === 'explain' ? explainPipelineText(pipeline)
			: request.mode === 'change' ? (request.report !== undefined ? fixFromReportText(pipeline, request.report, request.reportItem) : changePipelineText(pipeline))
			: request.pipeline !== undefined ? (request.unitTests === true ? unitTestsPipelineText(request.pipeline) : testPipelineText(request.pipeline)) : request.note !== undefined ? buildFromNoteText(request.note) : undefined;
	const text = lead !== undefined ? [lead, request.prompt.trim()].filter((x) => x !== '').join('\n\n') : request.prompt;
	if (request.mode === 'explain' || request.skill === undefined) {
		return `${PREFER_TOOLS_RULE}\n\n${text}`;
	}
	// Story 8.16: rpcn-author's change mode (rpcn-skills 3b66fdb) also lints copies in a temp folder.
	const tmp = (request.skill === 'rpcn-test' || request.skill === 'rpcn-author') && tmpDir !== undefined ? ` ${tmpDirRule(tmpDir)}` : '';
	return `Use the ${request.skill} skill (rpcn-skills:${request.skill}) for this request. ${PREFER_TOOLS_RULE}${tmp}\n\n${text}`;
}

/**
 * Story 14: whether a denied approval is a diff card's Skip: an explicit Deny (`decided`; not a Stop or a withdrawn
 * card, `undefined`) of a change run's Edit that asks with no key (`skippable`), carrying its hunk, of a file that
 * exists. Anything else gets the usual "The user denied this.".
 */
export function isSkippedEdit(decided: unknown, skippable: boolean, hasEdit: boolean, fileExists: boolean): boolean {
	return decided === 'deny' && skippable && hasEdit && fileExists;
}

/** The text of an error, without a stack. */
function errorMessage(err: unknown): string {
	if (err instanceof Error) {
		return err.message || err.name;
	}
	return String(err);
}

/**
 * The rules' context of one request (story 86: an ask run carries no pipeline, whatever the request holds).
 */
export function boundaryContextFor(request: AssistantRequest, config: Pick<AssistantHostConfig, 'workspace' | 'skillsDir' | 'storageDir'>): BoundaryContext {
	// Story 8.7: a build's pipeline (its note's name), and the files the run creates (filled as their first write lands).
	// Story 9: a test's, its pipeline file's name; the agent's own temporary folder.
	const pipeline = request.pipeline !== undefined ? path.basename(request.pipeline).replace(/\.ya?ml$/, '')
		: request.note !== undefined ? path.basename(request.note).replace(/\.design\.md$/, '') : undefined;
	// Story 13: a describe or explain run on an attached pipeline (its file, for the describe rules).
	const ctx: BoundaryContext = {
		workspace: config.workspace, skillsDir: config.skillsDir, ...(request.skill !== undefined && request.mode !== 'explain' ? { skill: request.skill } : {}),
		agentConfigDir: agentFolders(config.storageDir).CLAUDE_CONFIG_DIR,
		...(pipeline && request.mode !== 'ask' ? { pipeline } : {}), createdFiles: new Set<string>(), agentTmpDir: agentTmpDir(config.storageDir),
		...(request.mode ? { mode: request.mode } : {}),
		...(request.mode && request.mode !== 'ask' && request.pipeline !== undefined ? { pipelineFile: path.resolve(config.workspace, request.pipeline) } : {}),
		// Story 72: a fix's report, never written by the run.
		...(request.mode === 'change' && request.report !== undefined ? { report: path.resolve(config.workspace, request.report) } : {}),
	};
	return ctx;
}

export class AgentSdkHost implements AssistantHost {
	private abort: AbortController | undefined;
	private readonly pending = new Map<string, (value: unknown) => void>();
	private seq = 0;
	private idle: ReturnType<typeof setTimeout> | undefined;
	private onIdle: (() => void) | undefined;

	constructor(private readonly config: AssistantHostConfig) {}

	async start(request: AssistantRequest, listener: AssistantListener): Promise<void> {
		if (this.abort) {
			listener({ type: 'error', message: 'A run is already going.' });
			return;
		}
		const runtime = this.config.runtime;
		if (!fs.existsSync(runtime.sdk) || !isExecutable(runtime.binary)) {
			listener({ type: 'error', message: RUNTIME_GONE_TEXT, runtimeMissing: true });
			return;
		}
		const abort = new AbortController();
		this.abort = abort;
		let ended = false;
		const emit = (event: AssistantEvent) => {
			if (ended) {
				return;
			}
			if (event.type === 'result' || event.type === 'error') {
				ended = true;
			}
			listener(event);
		};
		const ctx = boundaryContextFor(request, this.config);
		const idleMs = this.config.idleTimeoutMs ?? IDLE_TIMEOUT_MS;
		this.onIdle = () => {
			emit({ type: 'error', message: idleTimeoutText(idleMs) });
			abort.abort();
		};
		this.arm(idleMs);
		try {
			for (const dir of Object.values(agentFolders(this.config.storageDir))) {
				fs.mkdirSync(dir, { recursive: true });
			}
			// Story 9: the agent's temporary folder starts empty on each run.
			resetAgentTmp(this.config.storageDir);
			let sdk: Sdk;
			try {
				sdk = await loadSdk(() => importSdkFrom(runtime.sdk), runtime.sdk);
			} catch (err) {
				this.config.log(`Assistant: the SDK could not be loaded from the runtime: ${errorMessage(err)}`);
				emit({ type: 'error', message: RUNTIME_GONE_TEXT, runtimeMissing: true });
				return;
			}
			if (abort.signal.aborted) {
				emit({ type: 'result', stopped: true });
				return;
			}
			// Story 6: a follow-up resumes the conversation's session; one that is gone starts a new session, once.
			const first = await this.attempt(sdk, ctx, abort, emit, request, request.sessionId, idleMs);
			if (first === 'resumeFailed' && !abort.signal.aborted) {
				this.config.log('Assistant: the session could not be resumed; a new session started.');
				emit({ type: 'progress', text: NEW_SESSION_TEXT });
				await this.attempt(sdk, ctx, abort, emit, request, undefined, idleMs);
			}
			if (abort.signal.aborted) {
				emit({ type: 'result', stopped: true });
			} else {
				emit({ type: 'error', message: 'The assistant ended without a result.' });
			}
		} catch (err) {
			const message = errorMessage(err);
			emit(abort.signal.aborted ? { type: 'result', stopped: true }
				: isBinaryMissing(message) ? { type: 'error', message: RUNTIME_GONE_TEXT, runtimeMissing: true } : { type: 'error', message });
		} finally {
			this.disarm();
			this.onIdle = undefined;
			this.refuseOpen();
			if (this.abort === abort) {
				this.abort = undefined;
			}
		}
	}

	/**
	 * Story 6: one `query()` of a run, resuming `resume` when set. `resumeFailed`: the session to resume is
	 * gone (Claude Code's "No conversation found", in the error or on stderr), before any step, reply or last
	 * event was sent; the caller starts a new session. Any other error ends the run as it is. Otherwise `done` once the stream ends (its
	 * last event sent, or not: the caller ends the run).
	 */
	private async attempt(
		sdk: Sdk, ctx: BoundaryContext, abort: AbortController, emit: (event: AssistantEvent) => void, request: AssistantRequest, resume: string | undefined, idleMs: number,
	): Promise<'done' | 'resumeFailed'> {
		const stderr: string[] = [];
		const options: Options = {
			...this.options(sdk, ctx, abort, emit, (line) => stderr.push(line)), pathToClaudeCodeExecutable: this.config.runtime.binary, ...(resume ? { resume } : {}),
		};
		const mapper = new StreamMapper(ctx);
		// Whether the run got further than its init message (a step, a reply, a question…): then no new session.
		let progressed = false;
		// Whether this attempt sent the run's last event (a result or an error): the run is over, never tried again.
		let finished = false;
		// Only a resume whose session is gone ("No conversation found") starts a new session; any other error is the run's.
		const gone = (text: string) => resume !== undefined && !progressed && !finished && !abort.signal.aborted && (isNoConversation(text) || stderr.some(isNoConversation));
		try {
			for await (const message of sdk.query({ prompt: promptFor(request, ctx.agentTmpDir), options })) {
				if (abort.signal.aborted) {
					break;
				}
				this.arm(idleMs);
				const last = resultEventOf(message);
				if (last?.type === 'error' && gone(last.message)) {
					return 'resumeFailed';
				}
				for (const event of mapper.map(message)) {
					if (event.type !== 'session' && event.type !== 'progress') {
						progressed = true;
					}
					emit(event);
				}
				const retry = retryOf(message);
				if (retry?.refused) {
					// Claude Code would retry a refusal for minutes: the run ends now, with its error.
					finished = true;
					emit({ type: 'error', message: retry.text });
					abort.abort();
					break;
				}
				if (retry) {
					emit({ type: 'progress', text: retry.text });
				}
				if (last) {
					finished = true;
					emit(last);
				}
			}
		} catch (err) {
			const message = errorMessage(err);
			if (gone(message)) {
				return 'resumeFailed';
			}
			throw err;
		}
		if (gone('')) {
			return 'resumeFailed';
		}
		return 'done';
	}

	answer(id: string, answers: AssistantAnswers | undefined): void {
		this.settle(id, answers);
	}

	approve(id: string, decision: ApprovalDecision): void {
		this.settle(id, decision);
	}

	cancel(): void {
		this.abort?.abort();
		this.refuseOpen();
	}

	private settle(id: string, value: unknown): void {
		const resolve = this.pending.get(id);
		if (resolve) {
			this.pending.delete(id);
			resolve(value);
			// The agent's turn again: the idle timer runs once nothing waits on the user.
			if (this.pending.size === 0 && this.abort && !this.abort.signal.aborted) {
				this.arm(this.config.idleTimeoutMs ?? IDLE_TIMEOUT_MS);
			}
		}
	}

	/** (Re)starts the idle timer; not while a question or an approval waits on the user. */
	private arm(ms: number): void {
		this.disarm();
		if (this.pending.size === 0 && this.onIdle) {
			const onIdle = this.onIdle;
			this.idle = setTimeout(() => onIdle(), ms);
		}
	}

	private disarm(): void {
		if (this.idle) {
			clearTimeout(this.idle);
			this.idle = undefined;
		}
	}

	/** Every open question and approval refused (the run stopped or ended). */
	private refuseOpen(): void {
		for (const [id, resolve] of [...this.pending]) {
			this.pending.delete(id);
			resolve(undefined);
		}
	}

	/**
	 * Waits for `answer` / `approve` on `id`; `undefined` once the run is aborted. Review 5: the SDK
	 * aborting this one request withdraws its card (`withdrawn`). Review 26: its abort listener goes once settled.
	 */
	private wait(id: string, signal: AbortSignal, emit: (event: AssistantEvent) => void): Promise<unknown> {
		if (signal.aborted || this.abort?.signal.aborted) {
			return Promise.resolve(undefined);
		}
		return new Promise((resolve) => {
			const onAbort = () => {
				if (this.pending.has(id)) {
					this.settle(id, undefined);
					emit({ type: 'withdrawn', id });
				}
			};
			this.pending.set(id, (value) => {
				signal.removeEventListener('abort', onAbort);
				resolve(value);
			});
			this.disarm();
			signal.addEventListener('abort', onAbort, { once: true });
		});
	}

	/**
	 * Story 8.5: asks the user about a call (whether it may go ahead): allowed at once, with a `remembered`
	 * event, when the session memory holds its key; else an `approval` event (with its key), waiting for
	 * `approve` (`once` and `session` allow). `stepId`: the tool call's id, so the view folds the approval
	 * into its step row (manual check 2).
	 */
	private async ask(
		tool: string, input: Record<string, unknown>, sessionKey: string | null, stepId: string | undefined, title: string | undefined, signal: AbortSignal,
		emit: (event: AssistantEvent) => void, skippable = false,
	): Promise<'allowed' | 'skipped' | 'denied'> {
		const step = stepId ? { stepId } : {};
		if (sessionKey !== null && this.config.isRemembered?.(sessionKey) === true) {
			emit({ type: 'remembered', sessionKey, ...step });
			return 'allowed';
		}
		const id = `approval-${++this.seq}`;
		const detail = approvalDetail(tool, input) ?? title;
		// Story 14: an Edit's hunk, for the view's diff card.
		const edit = editOf(tool, input);
		emit({ type: 'approval', id, tool, summary: approvalSummary(tool, input), sessionKey, ...(detail ? { detail } : {}), ...step, ...(edit ? { edit } : {}) });
		const decided = await this.wait(id, signal, emit);
		if (decided === 'once' || decided === 'session') {
			return 'allowed';
		}
		const p = input.file_path;
		return isSkippedEdit(decided, skippable, edit !== undefined, typeof p === 'string' && fs.existsSync(path.resolve(this.config.workspace, p))) ? 'skipped' : 'denied';
	}

	private options(sdk: Sdk, ctx: BoundaryContext, abort: AbortController, emit: (event: AssistantEvent) => void, onStderr: (line: string) => void = () => undefined): Options {
		// Story 8.12: the paths this run has snapshotted (the first write to each only).
		const snapshotted = new Set<string>();
		// Story 14: the files absent before the run's first write to them, counted as the run's own once that write lands
		// (PostToolUse): a write the user still has to approve (a change run's new file) is not allowed by it.
		const creating = new Set<string>();
		const preToolUse: HookCallback = async (input) => {
			if (input.hook_event_name !== 'PreToolUse') {
				return {};
			}
			const toolInput = (input.tool_input ?? {}) as Record<string, unknown>;
			const decision = preToolUseDecision(input.tool_name, toolInput, ctx);
			if (SNAPSHOT_TOOLS.has(input.tool_name) && decision?.decision !== 'deny') {
				const p = toolInput.file_path ?? toolInput.notebook_path;
				const file = typeof p === 'string' ? path.resolve(ctx.workspace, p) : undefined;
				if (file && isInside(ctx.workspace, file) && !snapshotted.has(file)) {
					snapshotted.add(file);
					const snapshot = await snapshotOf(file);
					if (snapshot) {
						// Story 8.7: absent before the run's first write to it: a file this run creates.
						if (snapshot.type === 'fileChanging' && snapshot.before === null && !snapshot.tooLarge) {
							creating.add(file);
						}
						emit(snapshot);
					}
				}
			}
			return decision
				? { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: decision.decision, permissionDecisionReason: decision.reason } }
				: {};
		};
		const postToolUse: HookCallback = async (input) => {
			if (input.hook_event_name === 'PostToolUse') {
				const ti = (input.tool_input ?? {}) as Record<string, unknown>;
				const p = ti.file_path ?? ti.notebook_path;
				if (typeof p === 'string') {
					const file = path.resolve(ctx.workspace, p);
					if (creating.delete(file)) {
						(ctx.createdFiles as Set<string>).add(file);
					}
					emit({ type: 'fileWritten', path: file });
				}
			}
			return {};
		};
		const canUseTool: CanUseTool = async (toolName, input, opts): Promise<PermissionResult> => {
			const decision = canUseToolDecision(toolName, input, ctx);
			switch (decision.kind) {
				case 'allow':
					return { behavior: 'allow', updatedInput: input };
				case 'deny':
					return { behavior: 'deny', message: decision.message };
				case 'question': {
					const questions = questionsOf(input);
					if (!questions) {
						return { behavior: 'deny', message: 'The question could not be shown.' };
					}
					const id = `question-${++this.seq}`;
					emit({ type: 'question', id, questions });
					const answers = await this.wait(id, opts.signal, emit) as AssistantAnswers | undefined;
					return answers
						? { behavior: 'allow', updatedInput: { ...input, answers } }
						: { behavior: 'deny', message: 'The user dismissed the question.' };
				}
				case 'ask': {
					const asked = await this.ask(toolName, input, decision.sessionKey, opts.toolUseID, opts.title, opts.signal, emit, ctx.mode === 'change' && decision.sessionKey === null);
					// Story 14: a skipped diff card (change.md §6: the skill reports it and does not retry).
					return asked === 'allowed' ? { behavior: 'allow', updatedInput: input }
						: { behavior: 'deny', message: asked === 'skipped' ? SKIPPED_EDIT_TEXT : 'The user denied this.' };
				}
			}
		};
		const env = buildAgentEnv({ ...this.config });
		// Story 8.4: the tools run the run's skill's own script, in the workspace, with the agent's environment.
		const toolCtx: RpcnToolContext = {
			workspace: ctx.workspace, skillsDir: ctx.skillsDir, script: rpcnCheckScript(ctx.skillsDir, ctx.skill ?? 'rpcn-design'), env,
			mask: this.config.mask ?? basicMask(this.config.apiKey, this.config.baseEnv.HOME),
			...(ctx.agentTmpDir !== undefined ? { tmpDir: ctx.agentTmpDir } : {}),
		};
		const tools = RPCN_TOOLS.map((spec) => sdk.tool(
			spec.name, spec.description, spec.shape,
			(args, extra) => {
				// The call stops with its own request or with the run (Stop).
				const own = (extra as { signal?: AbortSignal } | undefined)?.signal;
				const signal = own ? AbortSignal.any([own, abort.signal]) : abort.signal;
				return callRpcnTool(spec, args as Record<string, unknown>, toolCtx, signal);
			},
			{ alwaysLoad: true },
		));
		// Story 8.8: the read-only feature tools, beside them, when the view gives their data.
		const features = this.config.features;
		if (features) {
			const featureCtx: FeatureToolContext = {
				workspace: ctx.workspace, skillsDir: ctx.skillsDir, mask: toolCtx.mask, features,
				...(ctx.agentTmpDir !== undefined ? { tmpDir: ctx.agentTmpDir } : {}),
			};
			tools.push(...FEATURE_TOOLS.map((spec) => sdk.tool(
				spec.name, spec.description, spec.shape,
				(args) => callFeatureTool(spec, args as Record<string, unknown>, featureCtx),
				{ alwaysLoad: true },
			)));
		}
		return {
			model: this.config.model,
			env,
			cwd: this.config.workspace,
			plugins: [{ type: 'local', path: this.config.skillsDir }],
			// Story 86: rpcn-explain only in an ask run (no other run routes to it on its own).
			skills: ctx.mode === 'ask' ? offeredSkills(this.config.skillsDir) : [...RPCN_SKILLS],
			settingSources: [],
			// Story 6: the session is kept (under `CLAUDE_CONFIG_DIR`, the extension's storage), so a follow-up resumes it.
			persistSession: true,
			canUseTool,
			hooks: {
				PreToolUse: [{ hooks: [preToolUse] }],
				PostToolUse: [{ matcher: 'Write|Edit|MultiEdit|NotebookEdit', hooks: [postToolUse] }],
			},
			// alwaysLoad: the tools are in the model's tool list from the first turn, not behind tool search.
			mcpServers: { [TOOL_SERVER]: sdk.createSdkMcpServer({ name: TOOL_SERVER, version: '0.0.1', tools, alwaysLoad: true }) },
			abortController: abort,
			maxTurns: MAX_TURNS,
			stderr: (data) => {
				const line = data.trim();
				if (line) {
					onStderr(line);
					this.config.log(`Assistant (agent): ${line.length > STDERR_CHARS ? `${line.slice(0, STDERR_CHARS)}…` : line}`);
				}
			},
		};
	}
}

/** The SDK adapter's factory (`AssistantHostFactory`). */
export const agentSdkHost = (config: AssistantHostConfig): AssistantHost => new AgentSdkHost(config);
