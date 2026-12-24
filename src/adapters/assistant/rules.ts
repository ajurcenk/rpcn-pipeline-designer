// The assistant's boundaries (AD-26; story 8.1, completed by story 8.5), ported from spike 65
// (`scripts/spike/assistant-host/src/extension.ts`). One decision, `decide`, which the PreToolUse hook
// and `canUseTool` both wrap, so the same call gets the same answer from either:
//   - Bash: allowed without asking only for `uv run <script> <subcommand> …` with no shell
//     metacharacter, where the script is an absolute path that resolves (symlinks followed) to an
//     `rpcn_check.py` inside the skills copy in use, and every path argument resolves inside the
//     workspace or the skills. Bug 76: a `run` only bounded (`boundedRunArgs`); any other `run` asks, never
//     remembered. Story 84: a `source` (a download from GitHub) always asks, keyed `rpcn_check source`, and
//     is denied in Explain. Anything else asks, with its `shellKey` (or none: it always asks). Story 70:
//     a redirect into the agent's own temporary folder (`> TMPDIR`) and a chain of keyed parts can have one.
//   - Reads (Read, Glob, Grep) inside the workspace or the skills copy, or the agent's own
//     `<CLAUDE_CONFIG_DIR>/projects/` (tool results Claude Code spilled there), are allowed without asking;
//     others ask. Writes there are outside the workspace: denied. Claude Code's own Skill, TodoWrite and ToolSearch are allowed.
//   - Writes (Write, Edit, MultiEdit, NotebookEdit) outside the workspace folder are denied, without
//     asking. Inside it, the running stage's own artifact (`STAGE_ARTIFACTS`, by skill: for
//     `rpcn-design`, a Write, Edit or MultiEdit of a `*.design.md`; story 8.7, for `rpcn-author`, a Write
//     of a new `<name>.yaml`/`.yml`, `<name>.resources.yaml`/`.yml` or `<name>.<label>.blobl`, a Write or
//     Edit of `.env.example`, an Edit or MultiEdit of a `*.design.md`) is written without asking; any
//     other write asks, with the tool's name as its session key (under `.git/` or `.vscode/`, or to
//     `.envrc` or `.env*` but an author's `.env.example`: with none). Story 8.7: an author's Write over an
//     existing pipeline file (`.yaml`, `.yml`, `.blobl`) is denied: it never writes over a pipeline.
//     Story 9, for `rpcn-test` (`<name>` the tested pipeline's, never another's): a Write or Edit of
//     `<name>.test-report.md` and a Write of a new `<name>_benthos_test.yaml`/`.yml` or `<name>.samples.json`
//     need no card (an Edit of an existing test cases file asks; another pipeline's files ask, as in 8.5); any write of the pipeline, its resources or a `.blobl` is denied (`NO_PIPELINE_EDIT_TEXT`);
//     a `<name>.samples.json` in the Bloblang test panel's format (`{version, mappings: [...]}`) is never
//     written (`PANEL_SAMPLES_TEXT`), one in `samples@1` may be edited with no card.
//   - Story 9: writes (and reads) inside the agent's own temporary folder (its `TMPDIR`, in the extension's
//     storage) need no card: the only place outside the workspace a write is allowed.
//   - Story 13, a run on an attached pipeline: `describe` writes only `<name>.design.md` beside the pipeline
//     with no card (another note asks); a write of the pipeline, its resources, any `.blobl` or `.env.example`
//     is denied (`NO_DESCRIBE_EDIT_TEXT`). `explain` denies every write (`EXPLAIN_NO_WRITE_TEXT`, even in its
//     TMPDIR) and every shell command but the skills' own `rpcn_check` call (`EXPLAIN_NO_SHELL_TEXT`); bug 76:
//     its `run` is denied too. Story 84: its `source` (a download of Redpanda Connect source from GitHub) is
//     denied in Explain and asks, with the normal card (`rpcn_check source`), in every other mode.
//   - Story 14, `change` (rpcn-author's change mode on the attached pipeline): a Write, MultiEdit or NotebookEdit
//     of an existing pipeline file (the pipeline, its resources, any `.blobl` or `.env.example`), and an Edit
//     whose `old_string` is the whole file, are denied (`NO_CHANGE_OVERWRITE_TEXT`); a Write over the pipeline's
//     own note (and its MultiEdit or NotebookEdit) is denied (`NO_NOTE_REWRITE_TEXT`); an Edit of that note that only adds Deviations rows (after the table's separator), or only
//     changes its `updated:` line, needs no card; every other write of an existing file asks with no session
//     key (an Edit: its diff card); a new file's Write asks with the normal card (`Write`). Story 72: any write of the
//     pipeline's `<name>.test-report.md`, and of a fix run's own report (its path, `report`), is denied
//     (`NO_REPORT_EDIT_TEXT`): Fix from the report never edits it; a fix run's shell command naming the report is denied
//     too (`NO_REPORT_SHELL_TEXT`), but for the skills' own rpcn_check call (Step 7's `hash --check`).
//   - The extension's own in-process tools (`mcp__rpcn__*`) are allowed.
//   - `AskUserQuestion` becomes a question card.
//   - Anything else (WebFetch, WebSearch, Task, unknown tools) asks, with no session key. Story 85: but an
//     explain run's WebFetch and WebSearch are denied (`EXPLAIN_NO_WEB_TEXT`): Explain never reaches the network.
//   - Story 86, `ask` (`/ask`: rpcn-explain on a component question, no pipeline; `decideAsk`): only the skills'
//     `rpcn_check` binary, list, fields, lint and source checks run (`source`, the one download rpcn-explain makes, with
//     no card in `ask` only), and of the extension's own tools only rpcn_binary, rpcn_list, rpcn_fields, rpcn_lint,
//     pipeline_model, problems and env_names; reads and Claude Code's own tools as in any run. Every write
//     (`ASK_NO_WRITE_TEXT`, even in its TMPDIR), WebSearch and WebFetch (`ASK_NO_WEB_TEXT`), every other shell command
//     or check, `run` included (`ASK_NO_SHELL_TEXT`), `rpcn_run` (`ASK_NO_RUN_TEXT`) and every other tool (Task,
//     rpcn_test, rpcn_blobl, the Cloud tools, an unknown tool: `ASK_NO_TOOL_TEXT`) is denied with no card.
// The hook says `ask` for every ask, so none is left to Claude Code's own allow rules.
// The session memory (which keys the user allowed for this session) is the view's; the adapter asks it.
// Bug 77: a write of an existing pipeline file (`isExistingPipelineFile`) asks with no session key in every
// mode, so Allow for this session never covers it.
// No `vscode` or SDK import.

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { isRedpandaConnectConfig } from '../../core/detection';
import { addedDeviations } from '../../core/designNote';

export interface BoundaryContext {
	/** The workspace folder (the agent's `cwd`). */
	readonly workspace: string;
	/** The skills copy in use. */
	readonly skillsDir: string;
	/** Story 8.5: the running stage's skill (its own artifact is written without asking). */
	readonly skill?: string;
	/**
	 * Manual check 1 of 8.5: the agent's own Claude Code config folder (its `CLAUDE_CONFIG_DIR`). Claude
	 * Code spills large tool results under its `projects/` folder and reads them back: those reads are allowed.
	 */
	readonly agentConfigDir?: string;
	/**
	 * Story 8.7: the pipeline a build runs for (its note's name, `orders` for `orders.design.md`): only its
	 * own files (`<pipeline>.yaml`, …) are never written over. Absent: no build.
	 */
	readonly pipeline?: string;
	/**
	 * Story 8.7: the files this run created (absolute; absent when the run first wrote them): the run may go
	 * on writing and editing its own new pipeline files with no card (lint's fix-and-relint loop).
	 */
	readonly createdFiles?: ReadonlySet<string>;
	/**
	 * Story 9: the agent's own temporary folder (its `TMPDIR`, under the extension's storage, emptied as each
	 * run starts): writes and reads inside it need no card. Absent: none.
	 */
	readonly agentTmpDir?: string;
	/**
	 * Story 13: a run on an attached pipeline: `describe` (rpcn-design's describe mode: only the pipeline's
	 * `<name>.design.md` beside it is its artifact; the pipeline's own files are denied) or `explain` (every
	 * write and every shell command but the skills' `rpcn_check.py` denied). Story 14: or `change`
	 * (rpcn-author's change mode: one approved Edit per hunk). Story 86: or `ask` (`/ask`, rpcn-explain, no pipeline:
	 * read-only and offline but for `rpcn_check source`). Absent: none of them.
	 */
	readonly mode?: 'describe' | 'explain' | 'change' | 'ask';
	/** Story 13: the attached pipeline (absolute), with `mode`. */
	readonly pipelineFile?: string;
	/** Story 72: a fix's test report (absolute), with `mode: 'change'`: never written, nor named by a shell command. */
	readonly report?: string;
}

/** Shell metacharacters: with any of these a command can chain, substitute, expand or redirect. */
const SHELL_META = /[;&|`$<>(){}\\\n\r*?![\]~#]/;
const WRITE_TOOLS: ReadonlySet<string> = new Set(['Write', 'Edit', 'MultiEdit', 'NotebookEdit']);
const READ_TOOLS: ReadonlySet<string> = new Set(['Read', 'Glob', 'Grep']);
export const QUESTION_TOOL = 'AskUserQuestion';
export const OWN_TOOL_PREFIX = 'mcp__rpcn__';

/** `p`'s real path: its nearest existing parent's, resolved, with the rest appended (a symlink out does not stay inside). */
function realish(p: string): string {
	const abs = path.resolve(p);
	for (let d = abs; ; d = path.dirname(d)) {
		if (fs.existsSync(d)) {
			try {
				return path.join(fs.realpathSync(d), path.relative(d, abs));
			} catch {
				return abs;
			}
		}
		if (path.dirname(d) === d) {
			return abs;
		}
	}
}

/** Whether `p` (relative paths against `root`) is `root` or inside it, symlinks followed. */
export function isInside(root: string, p: string): boolean {
	if (typeof p !== 'string' || p === '') {
		return false;
	}
	const top = realish(root);
	const real = realish(path.resolve(root, p));
	return real === top || real.startsWith(top + path.sep);
}

/** `to` relative to `from`, `/`-separated (as the view and the tools' results name a file). */
export function relativePosix(from: string, to: string): string {
	return path.relative(from, to).split(path.sep).join('/');
}

/** The most a bounded `rpcn_check.py run` (and `rpcn_run`) may ask for (`--timeout`), in seconds. */
export const RUN_MAX_TIMEOUT_S = 300;

/** Bug 76: `run`'s options that take a value (`--opt value` or `--opt=value`). */
const RUN_VALUE_OPTIONS: ReadonlySet<string> = new Set(['--input', '--resources', '--env-file', '--timeout']);
/** Bug 76: a timeout as Python's `float` reads it, plain decimal only (no `inf`, `nan`, `_` or sign). */
const RUN_TIMEOUT_NUMBER = /^(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;

/**
 * Bug 76: whether `run`'s arguments (after the subcommand) are a bounded dry run: one config path,
 * `--bounded`, `--input`, `--resources`, `--env-file` and `--timeout` (each `--opt value` or `--opt=value`)
 * and nothing else (no abbreviation, `-h`, `--`), with every `--timeout` a finite `0 < t ≤ RUN_MAX_TIMEOUT_S`.
 */
export function boundedRunArgs(args: readonly string[]): boolean {
	let bounded = false;
	let configs = 0;
	for (let i = 0; i < args.length; i++) {
		const arg = args[i];
		if (arg === '--bounded') {
			bounded = true;
			continue;
		}
		if (!arg.startsWith('-')) {
			configs++;
			continue;
		}
		const eq = arg.indexOf('=');
		const option = eq < 0 ? arg : arg.slice(0, eq);
		if (!RUN_VALUE_OPTIONS.has(option)) {
			return false;
		}
		const value = eq < 0 ? args[++i] : arg.slice(eq + 1);
		if (value === undefined || value === '' || value.startsWith('-')) {
			return false;
		}
		if (option === '--timeout') {
			const t = RUN_TIMEOUT_NUMBER.test(value) ? Number(value) : NaN;
			if (!Number.isFinite(t) || t <= 0 || t > RUN_MAX_TIMEOUT_S) {
				return false;
			}
		}
	}
	return bounded && configs === 1;
}

/**
 * Whether `command` is the skills' own `rpcn_check` call (the one shell rule). Story 9: a path argument
 * may also be inside `tmpDir`, the agent's own temporary folder (rpcn-test's checks of its fixed copies).
 * Bug 76: a `run` only when it is bounded (`boundedRunArgs`).
 */
export function isRpcnCheckCall(command: unknown, cwd: string, skillsDir: string, tmpDir?: string): boolean {
	return rpcnCheckSubcommand(command, cwd, skillsDir, tmpDir) !== undefined;
}

/** The subcommand of the skills' own `rpcn_check` call (see `isRpcnCheckCall`); `undefined`: it is not one. */
function rpcnCheckSubcommand(command: unknown, cwd: string, skillsDir: string, tmpDir?: string): string | undefined {
	if (typeof command !== 'string') {
		return undefined;
	}
	const c = command.trim();
	if (SHELL_META.test(c)) {
		return undefined;
	}
	// Story 10: quote-aware (a skills copy under a folder with a space, macOS's `Application Support`, is
	// quoted): `uv run <script> <subcommand> …`, every token a plain word.
	const tokens = tokenize(c);
	if (!tokens || tokens.some((t) => t.kind !== 'word' || t.expands)) {
		return undefined;
	}
	const words = tokens.map((t) => (t.kind === 'word' ? t.text : ''));
	const scriptPath = words[2] ?? '';
	// Review 18: the script path is absolute (as the skills run it), never relative to the cwd.
	if (words[0] !== 'uv' || words[1] !== 'run' || !/\/rpcn_check\.py$/.test(scriptPath) || !/^[a-z][a-z-]*$/.test(words[3] ?? '') || !path.isAbsolute(scriptPath)) {
		return undefined;
	}
	let script: string;
	let root: string;
	try {
		script = fs.realpathSync(scriptPath);
		root = fs.realpathSync(path.resolve(skillsDir));
	} catch {
		return undefined;
	}
	if (path.basename(script) !== 'rpcn_check.py' || !script.startsWith(root + path.sep)) {
		return undefined;
	}
	// Review 1: every argument that is a path (absolute, or with a `/` or `..`; an option's `=` value too)
	// resolves inside the workspace or the skills copy; one that does not makes the call ask.
	const args = words.slice(4).filter((a) => a !== '');
	if (words[3] === 'run' && !boundedRunArgs(args)) {
		return undefined;
	}
	const inside = args.every((arg) => {
		// Bug 76 (review): only an option's `--opt=value` is split at `=`; a bare path is checked whole.
		const value = arg.startsWith('-') && arg.includes('=') ? arg.slice(arg.indexOf('=') + 1) : arg;
		if (!path.isAbsolute(value) && !value.includes('/') && !value.split(/[\\/]/).includes('..') && value !== '..') {
			return true;
		}
		const abs = path.resolve(cwd, value);
		return isInside(cwd, abs) || isInside(skillsDir, abs) || (tmpDir !== undefined && isInside(tmpDir, abs));
	});
	return inside ? words[3] : undefined;
}

const pathOf = (input: Record<string, unknown>): unknown => input.file_path ?? input.notebook_path ?? input.path;

/**
 * Story 8.5: each stage's own artifact, by skill: the write tools that may write it without asking, the
 * file name it has (inside the workspace), and (story 8.7) `newOnly`: only while no such file exists.
 * Story 8.7: `rpcn-author`'s files: a new pipeline (`<name>.yaml`/`.yml`), its resources
 * (`<name>.resources.yaml`/`.yml`) and mappings (`<name>.<label>.blobl`); `.env.example` (that exact
 * name); and Edits of the note (its Deviations rows).
 */
/** A stage artifact's file name: a pattern, or (story 9) one made from the run's pipeline name (no pipeline: no match). */
type ArtifactName = RegExp | ((pipeline: string) => RegExp);

/** Whether `name` matches `pattern` for the run's `pipeline`. */
function nameMatches(pattern: ArtifactName, name: string, pipeline: string | undefined): boolean {
	return typeof pattern === 'function' ? pipeline !== undefined && pipeline !== '' && pattern(pipeline).test(name) : pattern.test(name);
}

/** Story 9: rpcn-test's own files, for the tested pipeline only. */
const TEST_REPORT_NAME = (p: string) => new RegExp(`^${escapeRe(p)}\\.test-report\\.md$`);
const TEST_CASES_NAME = (p: string) => new RegExp(`^${escapeRe(p)}_benthos_test\\.ya?ml$`);
const TEST_SAMPLES_NAME = (p: string) => new RegExp(`^${escapeRe(p)}\\.samples\\.json$`);

export const STAGE_ARTIFACTS: Readonly<Record<string, readonly { readonly tools: ReadonlySet<string>; readonly name: ArtifactName; readonly newOnly?: boolean; readonly noDotFolder?: boolean }[]>> = {
	'rpcn-design': [{ tools: new Set(['Write', 'Edit', 'MultiEdit']), name: /\.design\.md$/ }],
	'rpcn-author': [
		{ tools: new Set(['Write']), name: /^[^.].*\.ya?ml$/, newOnly: true, noDotFolder: true },
		{ tools: new Set(['Write']), name: /^[^.][^.]*\.[^.]+\.blobl$/, newOnly: true, noDotFolder: true },
		{ tools: new Set(['Write', 'Edit']), name: /^\.env\.example$/, noDotFolder: true },
		{ tools: new Set(['Edit', 'MultiEdit']), name: /\.design\.md$/ },
	],
	// Story 9: the tested pipeline's report (written again on each run), a new test cases file, a new samples
	// file (an existing `samples@1` one: its Edit, in `decide`).
	'rpcn-test': [
		{ tools: new Set(['Write', 'Edit']), name: TEST_REPORT_NAME, noDotFolder: true },
		{ tools: new Set(['Write']), name: TEST_CASES_NAME, newOnly: true, noDotFolder: true },
		{ tools: new Set(['Write']), name: TEST_SAMPLES_NAME, newOnly: true, noDotFolder: true },
	],
};

/** Story 8.7: whether `p` (absolute) lies under a hidden folder of the workspace (`.github/…`). */
function inDotFolder(workspace: string, p: string): boolean {
	return path.relative(realish(workspace), realish(p)).split(path.sep).slice(0, -1).some((d) => d.startsWith('.'));
}

const escapeRe = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Story 8.7: whether `p` (absolute) is one of the build's own pipeline files, which it never writes over:
 * `<pipeline>.yaml`/`.yml`, `<pipeline>.resources.yaml`/`.yml` or `<pipeline>.<label>.blobl`, outside
 * dot-folders. Other YAML files (CI, docker-compose) are not.
 */
function isOwnPipelineFile(workspace: string, p: string, pipeline: string | undefined): boolean {
	if (!pipeline) {
		return false;
	}
	const name = escapeRe(pipeline);
	return new RegExp(`^${name}(?:\\.resources)?\\.ya?ml$|^${name}\\.[^.]+\\.blobl$`).test(path.basename(p)) && !inDotFolder(workspace, p);
}

/**
 * Bug 77: whether `p` (absolute) is an existing pipeline file, whose write is never remembered for the session:
 * the run's own pipeline files (`isOwnPipelineFile`), any `.blobl`, any `<name>.resources.yaml`/`.yml`, or a
 * `.yaml`/`.yml` that is a Redpanda Connect config by its content; outside dot-folders, and only when it exists.
 */
export function isExistingPipelineFile(workspace: string, p: string, pipeline: string | undefined): boolean {
	const name = path.basename(p);
	if (inDotFolder(workspace, p) || !/\.(?:ya?ml|blobl)$/i.test(name)) {
		return false;
	}
	let text: string;
	try {
		if (!fs.statSync(p).isFile()) {
			return false;
		}
		if (isOwnPipelineFile(workspace, p, pipeline) || /\.blobl$/i.test(name) || /\.resources\.ya?ml$/i.test(name)) {
			return true;
		}
		text = fs.readFileSync(p, 'utf8');
	} catch {
		return false;
	}
	return isRedpandaConnectConfig(text);
}

/** Story 8.7: the run's own new pipeline files (created by it, outside dot-folders), which it writes and edits with no card. */
const RUN_CREATED_TOOLS: ReadonlySet<string> = new Set(['Write', 'Edit', 'MultiEdit']);
/** Story 8.7, by skill (story 9: rpcn-test's own files). */
const RUN_CREATED_NAMES: Readonly<Record<string, readonly ArtifactName[]>> = {
	'rpcn-author': [/^[^.].*\.ya?ml$/, /^[^.][^.]*\.[^.]+\.blobl$/, /^\.env\.example$/],
	'rpcn-test': [TEST_REPORT_NAME, TEST_CASES_NAME, TEST_SAMPLES_NAME],
};
/** Story 8.7: the deny of an author's Write over an existing pipeline file. */
export const NO_OVERWRITE_TEXT = 'rpcn-author never writes over an existing pipeline; the skill asks for a new name.';
/** Story 9: the deny of any rpcn-test write of the pipeline, its resources or a `.blobl`. */
export const NO_PIPELINE_EDIT_TEXT = 'rpcn-test never changes the pipeline; its fixes are in the report.';
/** Story 13: the deny of a describe run's write of the pipeline, its resources, a `.blobl` or `.env.example`. */
export const NO_DESCRIBE_EDIT_TEXT = 'The pipeline is never changed in describe: only its design note is written.';
/** Story 13: the deny of every write of an explain run. */
export const EXPLAIN_NO_WRITE_TEXT = 'Explain writes nothing: answer from the files.';
/** Story 13: the deny of an explain run's shell command (other than the skills' own rpcn_check.py). Bug 74: it says the command did not run, and names the tools that list and read files. */
export const EXPLAIN_NO_SHELL_TEXT = 'Not run: Explain runs no shell command but the skills\' rpcn_check.py checks (never its run or source), so nothing is running. To list or read the workspace\'s files, use Read, Glob and Grep (no card), or the rpcn tools.';

/** Bug 76 (review loop 1): the deny of an explain run's `rpcn_run` tool call. */
export const EXPLAIN_NO_RUN_TEXT = 'Explain runs no pipeline: answer from the files.';
/** Story 85: the deny of an explain run's WebSearch or WebFetch call (Explain never reaches the network). */
export const EXPLAIN_NO_WEB_TEXT = 'Not run: Explain never reaches the network (no web search or fetch); it reads only the workspace and the rpcn tools. Answer from the files (Read, Glob and Grep, no card) and the rpcn tools.';
/** Story 86: the deny of every write of an ask run (`/ask`). */
export const ASK_NO_WRITE_TEXT = 'Not written: /ask writes nothing; answer the question in the reply.';
/** Story 86: the deny of an ask run's shell command (other than the skills' own rpcn_check.py), its `run` included. */
export const ASK_NO_SHELL_TEXT = 'Not run: /ask runs no shell command but the skills\' rpcn_check.py binary, list, fields, lint and source checks, so nothing is running. To list or read files, use Read, Glob and Grep (no card), or the rpcn tools.';
/** Story 86: the deny of an ask run's `rpcn_run` tool call. */
export const ASK_NO_RUN_TEXT = 'Not run: /ask runs no pipeline; answer from the checks, the source and the files.';
/** Story 86: the deny of any other tool in an ask run (Task, the test and Cloud tools, an unknown tool). */
export const ASK_NO_TOOL_TEXT = 'Not run: /ask uses only Read, Glob and Grep, the rpcn_binary, rpcn_list, rpcn_fields and rpcn_lint tools, pipeline_model, problems and env_names, and the skills\' rpcn_check.py checks.';
/** Story 86: the `rpcn_check.py` subcommands an ask run runs (no card). */
const ASK_SUBCOMMANDS: ReadonlySet<string> = new Set(['binary', 'list', 'fields', 'lint', 'source']);
/** Story 86: the extension's own tools an ask run uses (no card); the rest (`rpcn_test`, `rpcn_blobl`, the Cloud ones, …) are denied. */
const ASK_OWN_TOOLS: ReadonlySet<string> = new Set(['rpcn_binary', 'rpcn_list', 'rpcn_fields', 'rpcn_lint', 'pipeline_model', 'problems', 'env_names'].map((t) => `${OWN_TOOL_PREFIX}${t}`));
/** Story 86: the deny of an ask run's WebSearch or WebFetch call. */
export const ASK_NO_WEB_TEXT = 'Not run: /ask makes no web search or fetch; for Redpanda Connect\'s source use rpcn_check.py source, and answer from it, the other checks and the files.';
/** Story 85: the web tools an explain run is denied. */
const WEB_TOOLS: ReadonlySet<string> = new Set(['WebSearch', 'WebFetch']);
/** The extension's own dry-run tool, as the model calls it. */
const RPCN_RUN_TOOL = `${OWN_TOOL_PREFIX}rpcn_run`;

/** Story 14: the deny of a change run's whole-file write over an existing pipeline file (no card). */
export const NO_CHANGE_OVERWRITE_TEXT = 'rpcn-author never writes over an existing pipeline: a change is one Edit per hunk, never a Write or a whole-file Edit.';
/** Story 14: the deny of a change run's Write over the pipeline's design note. */
export const NO_NOTE_REWRITE_TEXT = 'A change never rewrites the design note: only its Deviations rows and its updated: line, each by one Edit.';
/** Story 72: the deny of a change run's write of the pipeline's test report (Fix from the report never edits it). */
export const NO_REPORT_EDIT_TEXT = 'A change never edits the test report: rpcn-test is its only writer.';
/** Story 72: the deny of a fix run's shell command that names its report (other than the skills' own rpcn_check call). */
export const NO_REPORT_SHELL_TEXT = 'Not run: a fix runs no shell command on the test report (read it with Read; rpcn_check.py hash --check may check it).';
/** Story 14: what the model gets for a diff card the user skipped (change.md §6: reported, never retried). */
export const SKIPPED_EDIT_TEXT = 'The user skipped this edit.';

/**
 * Story 13: whether `p` (absolute) is a file a describe run never writes: the attached pipeline itself, its
 * `<name>.resources.yaml`/`.yml` and `<name>.<label>.blobl` (`isOwnPipelineFile`), any `.blobl`, or a `.env.example`.
 * Story 14: the same files are the pipeline's, which a change run only Edits hunk by hunk.
 */
function isDescribeDenied(ctx: BoundaryContext, p: string): boolean {
	const name = path.basename(p);
	const same = ctx.pipelineFile !== undefined && realish(ctx.pipelineFile) === realish(p);
	return same || isOwnPipelineFile(ctx.workspace, p, ctx.pipeline) || /\.blobl$/.test(name) || name === '.env.example';
}

/** Story 13: whether `p` (absolute) is the describe run's one artifact: `<name>.design.md` beside the attached pipeline. */
function isDescribeNote(ctx: BoundaryContext, p: string): boolean {
	if (ctx.pipelineFile === undefined || !ctx.pipeline || !nameMatches(DESCRIBE_NOTE_NAME, path.basename(p), ctx.pipeline)) {
		return false;
	}
	return realish(path.dirname(p)) === realish(path.dirname(ctx.pipelineFile));
}

/** Story 72: whether `p` (absolute) is the fix's report, or `<name>.test-report.md` beside the run's pipeline. */
function isOwnTestReport(ctx: BoundaryContext, p: string): boolean {
	if (ctx.report !== undefined && realish(ctx.report) === realish(p)) {
		return true;
	}
	if (!nameMatches(TEST_REPORT_NAME, path.basename(p), ctx.pipeline)) {
		return false;
	}
	return ctx.pipelineFile === undefined || realish(path.dirname(p)) === realish(path.dirname(ctx.pipelineFile));
}

/** Story 13: the describe run's note name (the function form: for the attached pipeline only). */
const DESCRIBE_NOTE_NAME: ArtifactName = (p: string) => new RegExp(`^${escapeRe(p)}\\.design\\.md$`);
const DESCRIBE_NOTE_TOOLS: ReadonlySet<string> = new Set(['Write', 'Edit', 'MultiEdit']);

/** Story 14: `text` with the first occurrence of `from` replaced by `to` (every one, with `all`); `undefined`: none, or more than one without `all`. */
export function applyEdit(text: string, from: string, to: string, all = false): string | undefined {
	if (from === '') {
		return undefined;
	}
	const at = text.indexOf(from);
	if (at < 0) {
		return undefined;
	}
	if (all) {
		return text.split(from).join(to);
	}
	return text.indexOf(from, at + 1) >= 0 ? undefined : text.slice(0, at) + to + text.slice(at + from.length);
}

/** Story 14: whether an Edit's `old_string` is the whole of `file` (whitespace at the ends aside), or empty, or not text: a whole-file change. */
function isWholeFileEdit(file: string, input: Record<string, unknown>): boolean {
	const old = input.old_string;
	if (typeof old !== 'string' || old.trim() === '') {
		return true;
	}
	let text: string;
	try {
		text = fs.readFileSync(file, 'utf8');
	} catch {
		return false;
	}
	return old.trim() === text.trim();
}

/**
 * Story 14: whether `after` is `before` with only lines inserted, every one a Deviations table row the note
 * did not hold (`addedDeviations`).
 */
function onlyAddsDeviationRows(before: string, after: string): boolean {
	const a = before.split('\n');
	const b = after.split('\n');
	let head = 0;
	while (head < a.length && head < b.length && a[head] === b[head]) {
		head++;
	}
	let tail = 0;
	while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) {
		tail++;
	}
	if (head + tail !== a.length) {
		return false;
	}
	const inserted = b.slice(head, b.length - tail);
	// Every inserted line after the Deviations table's separator row (`|---|…`), with only table rows between them.
	const heading = a.findIndex((l) => /^##\s+(?:\d+\.\s*)?Deviations\s*#*\s*$/i.test(l.trim()));
	const separator = heading < 0 ? -1 : a.findIndex((l, i) => i > heading && /^\s*\|(\s*:?-+:?\s*\|)+\s*$/.test(l));
	if (separator < 0 || head <= separator || a.slice(separator + 1, head).some((l) => !/^\s*\|.*\|\s*$/.test(l))) {
		return false;
	}
	return inserted.length > 0 && inserted.every((l) => /^\s*\|.*\|\s*$/.test(l)) && addedDeviations(before, after).length === inserted.length;
}

/** Story 14: whether `after` is `before` with only its frontmatter's `updated:` line changed. */
function onlyChangesUpdated(before: string, after: string): boolean {
	const a = before.split('\n');
	const b = after.split('\n');
	if (a.length !== b.length || a[0]?.trim() !== '---') {
		return false;
	}
	const end = a.findIndex((l, i) => i > 0 && l.trim() === '---');
	const changed = a.map((_, i) => i).filter((i) => a[i] !== b[i]);
	return changed.length === 1 && changed[0] < end && /^updated:/.test(a[changed[0]]) && /^updated:/.test(b[changed[0]]);
}

/** Story 14: whether an Edit of the note `file` only adds Deviations rows, or only changes `updated:` (change.md §6's two note Edits). */
function isNoteOwnEdit(file: string, input: Record<string, unknown>): boolean {
	if (typeof input.old_string !== 'string' || typeof input.new_string !== 'string') {
		return false;
	}
	let before: string;
	try {
		before = fs.readFileSync(file, 'utf8');
	} catch {
		return false;
	}
	const after = applyEdit(before, input.old_string, input.new_string, input.replace_all === true);
	return after !== undefined && after !== before && (onlyAddsDeviationRows(before, after) || onlyChangesUpdated(before, after));
}

/**
 * Story 14: a change run's write inside the workspace (after the TMPDIR allow and the run's own new files):
 * see the header. `abs` is the write's file, absolute.
 */
function decideChange(tool: string, input: Record<string, unknown>, ctx: BoundaryContext, abs: string): ToolDecision {
	// Story 72 (REPORT_SAFE): the pipeline's own test report is never written, in any change run (no card).
	if (isOwnTestReport(ctx, abs)) {
		return { kind: 'deny', message: NO_REPORT_EDIT_TEXT };
	}
	const exists = fs.existsSync(abs);
	if (exists && isDescribeNote(ctx, abs)) {
		if (tool !== 'Edit') {
			return { kind: 'deny', message: NO_NOTE_REWRITE_TEXT };
		}
		return tool === 'Edit' && isNoteOwnEdit(abs, input) ? { kind: 'allow', reason: 'the note\'s own change edit (a Deviations row, or updated:)' } : { kind: 'ask', sessionKey: null };
	}
	if (exists && isDescribeDenied(ctx, abs)) {
		return tool !== 'Edit' || isWholeFileEdit(abs, input) ? { kind: 'deny', message: NO_CHANGE_OVERWRITE_TEXT } : { kind: 'ask', sessionKey: null };
	}
	// An Edit never has a session choice in change mode (even of a file that is gone).
	if (exists || tool === 'Edit' || isRiskyWrite(ctx.workspace, abs, tool === 'Write' || tool === 'Edit')) {
		return { kind: 'ask', sessionKey: null };
	}
	return { kind: 'ask', sessionKey: tool };
}

/** Story 9: the deny of an rpcn-test write of a samples file in the Bloblang test panel's format. */
export const PANEL_SAMPLES_TEXT = 'This file holds the Bloblang test panel\'s samples.';

/**
 * Story 9: what an existing `<name>.samples.json` holds: the Bloblang test panel's samples (`{version,
 * mappings: [...]}`, `src/core/samples.ts`), rpcn-test's `samples@1` (`{format: "samples@1", …}`), or
 * neither (unreadable, or another shape).
 */
export function samplesFileKind(file: string): 'panel' | 'samples@1' | 'other' {
	let value: unknown;
	try {
		value = JSON.parse(fs.readFileSync(file, 'utf8'));
	} catch {
		return 'other';
	}
	if (typeof value !== 'object' || value === null || Array.isArray(value)) {
		return 'other';
	}
	const v = value as Record<string, unknown>;
	if (v.version !== undefined && Array.isArray(v.mappings)) {
		return 'panel';
	}
	return v.format === 'samples@1' ? 'samples@1' : 'other';
}

/**
 * Whether `p` (an absolute workspace path) is the running stage's own artifact for `tool`. Story 8.7: a
 * `newOnly` one only while it does not exist, and never under a hidden folder (`.github/workflows/…`).
 */
function isStageArtifact(tool: string, p: string, skill: string | undefined, workspace: string, pipeline: string | undefined): boolean {
	const name = path.basename(p);
	return (STAGE_ARTIFACTS[skill ?? ''] ?? []).some((a) => a.tools.has(tool) && nameMatches(a.name, name, pipeline)
		&& !(a.newOnly && fs.existsSync(p)) && !(a.noDotFolder && inDotFolder(workspace, p)));
}

/**
 * The one decision for a tool call (story 8.5): answer a question, allow, deny, or ask the user. An ask
 * carries the call's session key (`shellKey` for a shell command, the tool's name for a write inside the
 * workspace), or `null` when the call always asks. The session memory itself is the adapter's.
 */
export type ToolDecision =
	| { readonly kind: 'question' }
	| { readonly kind: 'allow'; readonly reason: string }
	| { readonly kind: 'deny'; readonly message: string }
	| { readonly kind: 'ask'; readonly sessionKey: string | null };

/**
 * Claude Code's own tools the run needs, allowed with no card: Skill (the `skills` allowlist limits it
 * to the RPCN skills), TodoWrite (its task list, no effect outside the run), ToolSearch (looks up tools).
 */
export const INTERNAL_TOOLS: ReadonlySet<string> = new Set(['Skill', 'TodoWrite', 'ToolSearch']);

/**
 * Story 8.5 (amended): a workspace write that always asks, with no session choice: under `.git/` or
 * `.vscode/` (hooks, tasks that run code), or to `.envrc` or a `.env*` file. Story 8.7: `envExample`, a
 * `.env.example` (that exact name, outside those folders) is no such write (rpcn-author's own file).
 */
export function isRiskyWrite(workspace: string, p: string, envExample = false): boolean {
	const rel = path.relative(realish(workspace), realish(path.resolve(workspace, p)));
	const parts = rel.split(path.sep);
	const name = parts[parts.length - 1] ?? '';
	return parts.slice(0, -1).some((d) => d === '.git' || d === '.vscode') || name === '.git' || name === '.vscode' || name === '.envrc'
		|| (name.startsWith('.env') && !(envExample && name === '.env.example' && !parts.slice(0, -1).some((d) => d.startsWith('.'))));
}

/** The folder part of a glob pattern (up to its first wildcard). */
function globBase(pattern: string): string {
	const at = pattern.search(/[*?[{]/);
	return at < 0 ? pattern : pattern.slice(0, at);
}

/**
 * Story 8.5 (amended): whether a Read, Glob or Grep stays inside the workspace or the skills copy (no
 * path: the workspace), or (manual check 1) the agent's own `<CLAUDE_CONFIG_DIR>/projects/` (spilled tool results).
 */
function readStaysInside(tool: string, input: Record<string, unknown>, ctx: BoundaryContext): boolean {
	const projects = ctx.agentConfigDir !== undefined ? path.join(ctx.agentConfigDir, 'projects') : undefined;
	const inside = (p: string) => isInside(ctx.workspace, p) || isInside(ctx.skillsDir, path.resolve(ctx.workspace, p))
		|| (projects !== undefined && path.isAbsolute(p) && isInside(projects, p)) || inAgentTmp(ctx, p);
	const targets: unknown[] = tool === 'Read' ? [input.file_path] : [input.path ?? ctx.workspace];
	if (tool === 'Glob' && typeof input.pattern === 'string') {
		const base = globBase(expandHome(input.pattern));
		if (base !== '') {
			targets.push(base);
		}
	}
	return targets.every((t) => typeof t === 'string' && t !== '' && inside(expandHome(t)));
}

/** Story 9: whether `p` (absolute only) is inside the agent's own temporary folder. */
function inAgentTmp(ctx: BoundaryContext, p: string): boolean {
	return ctx.agentTmpDir !== undefined && path.isAbsolute(p) && isInside(ctx.agentTmpDir, p);
}

/** `~` or a leading `~/` as the real home folder (nothing else). */
function expandHome(p: string, home: string = os.homedir()): string {
	return p === '~' ? home : p.startsWith('~/') ? path.join(home, p.slice(2)) : p;
}

/**
 * Story 86: an ask run's decision (`/ask`, rpcn-explain): only the checks in `ASK_SUBCOMMANDS` and the tools in
 * `ASK_OWN_TOOLS` run, with no card; reads and Claude Code's own tools as in any run; everything else is denied with no card.
 */
function decideAsk(tool: string, input: Record<string, unknown>, ctx: BoundaryContext): ToolDecision {
	if (tool === 'Bash') {
		const sub = rpcnCheckSubcommand(input.command, ctx.workspace, ctx.skillsDir, ctx.agentTmpDir);
		return sub !== undefined && ASK_SUBCOMMANDS.has(sub) ? { kind: 'allow', reason: 'the skills\' own rpcn_check call' } : { kind: 'deny', message: ASK_NO_SHELL_TEXT };
	}
	if (WRITE_TOOLS.has(tool)) {
		return { kind: 'deny', message: ASK_NO_WRITE_TEXT };
	}
	if (WEB_TOOLS.has(tool)) {
		return { kind: 'deny', message: ASK_NO_WEB_TEXT };
	}
	if (tool === RPCN_RUN_TOOL) {
		return { kind: 'deny', message: ASK_NO_RUN_TEXT };
	}
	if (ASK_OWN_TOOLS.has(tool)) {
		return { kind: 'allow', reason: 'the extension\'s own tools' };
	}
	if (INTERNAL_TOOLS.has(tool)) {
		return { kind: 'allow', reason: 'Claude Code\'s own tool' };
	}
	if (READ_TOOLS.has(tool)) {
		return readStaysInside(tool, input, ctx) ? { kind: 'allow', reason: 'a read inside the workspace or the skills copy' } : { kind: 'ask', sessionKey: null };
	}
	return { kind: 'deny', message: ASK_NO_TOOL_TEXT };
}

export function decide(tool: string, input: Record<string, unknown>, ctx: BoundaryContext): ToolDecision {
	if (tool === QUESTION_TOOL) {
		return { kind: 'question' };
	}
	if (ctx.mode === 'ask') {
		return decideAsk(tool, input, ctx);
	}
	if (tool === 'Bash') {
		const sub = rpcnCheckSubcommand(input.command, ctx.workspace, ctx.skillsDir, ctx.agentTmpDir);
		// Bug 76: an explain run runs no pipeline. Only a recognised (bounded) `run` reaches this; an
		// unbounded one is refused by the story 13 fallback below.
		if (sub === 'run' && ctx.mode === 'explain') {
			return { kind: 'deny', message: EXPLAIN_NO_SHELL_TEXT };
		}
		// Story 84: `source` reaches the network (Redpanda Connect source from GitHub): denied in Explain,
		// asked elsewhere (its session key is `rpcn_check source`).
		if (sub === 'source') {
			return ctx.mode === 'explain'
				? { kind: 'deny', message: EXPLAIN_NO_SHELL_TEXT }
				: { kind: 'ask', sessionKey: shellKey(input.command as string, ctx.workspace, ctx.skillsDir, undefined, ctx.agentTmpDir) };
		}
		if (sub !== undefined) {
			return { kind: 'allow', reason: 'the skills\' own rpcn_check call' };
		}
		// Story 72: a fix run's shell command that names its report (a write by redirect, sed -i, …): denied.
		if (ctx.mode === 'change' && ctx.report !== undefined && typeof input.command === 'string' && input.command.includes(path.basename(ctx.report))) {
			return { kind: 'deny', message: NO_REPORT_SHELL_TEXT };
		}
		// Story 13: an explain run runs no other shell command (denied, not asked).
		if (ctx.mode === 'explain') {
			return { kind: 'deny', message: EXPLAIN_NO_SHELL_TEXT };
		}
		// Story 70: the run's temporary folder, so a redirect into it (and a chain) can be remembered.
		return { kind: 'ask', sessionKey: typeof input.command === 'string' ? shellKey(input.command, ctx.workspace, ctx.skillsDir, undefined, ctx.agentTmpDir) : null };
	}
	if (WRITE_TOOLS.has(tool)) {
		// Story 13: an explain run writes nothing, anywhere.
		if (ctx.mode === 'explain') {
			return { kind: 'deny', message: EXPLAIN_NO_WRITE_TEXT };
		}
		const p = pathOf(input);
		// Story 9: the agent's own temporary folder, the one place outside the workspace it may write.
		if (typeof p === 'string' && inAgentTmp(ctx, p)) {
			return { kind: 'allow', reason: 'the agent\'s own temporary folder' };
		}
		// Story 13: a describe run never changes the pipeline's own files (denied, not asked).
		if (ctx.mode === 'describe' && typeof p === 'string' && isDescribeDenied(ctx, path.resolve(ctx.workspace, p))) {
			return { kind: 'deny', message: NO_DESCRIBE_EDIT_TEXT };
		}
		if (typeof p !== 'string' || !isInside(ctx.workspace, p)) {
			return { kind: 'deny', message: 'Writes stay inside the workspace folder.' };
		}
		const abs = path.resolve(ctx.workspace, p);
		// Story 9: rpcn-test never changes the pipeline, its resources or a mapping, nor the test panel's samples.
		if (ctx.skill === 'rpcn-test' && isOwnPipelineFile(ctx.workspace, abs, ctx.pipeline)) {
			return { kind: 'deny', message: NO_PIPELINE_EDIT_TEXT };
		}
		const samples = ctx.skill === 'rpcn-test' && /\.samples\.json$/.test(path.basename(abs)) && fs.existsSync(abs) ? samplesFileKind(abs) : undefined;
		if (samples === 'panel') {
			return { kind: 'deny', message: PANEL_SAMPLES_TEXT };
		}
		// Story 8.7: the run's own new files: written and edited again with no card (lint revisions; story 9: rpcn-test's own).
		const created = ctx.createdFiles?.has(abs) === true && RUN_CREATED_TOOLS.has(tool)
			&& (RUN_CREATED_NAMES[ctx.skill ?? ''] ?? []).some((n) => nameMatches(n, path.basename(abs), ctx.pipeline)) && !inDotFolder(ctx.workspace, abs);
		if (created) {
			return { kind: 'allow', reason: 'a file this run created' };
		}
		// Bug 77: an existing pipeline file's write always asks, never remembered for the session (in every mode).
		const pipelineFile = isExistingPipelineFile(ctx.workspace, abs, ctx.pipeline);
		const ask = (key: string | null): ToolDecision => ({ kind: 'ask', sessionKey: pipelineFile ? null : key });
		// Story 14: a change run's edits of the pipeline, one approved hunk at a time.
		// (Its asks already have no key for every existing file.)
		if (ctx.mode === 'change') {
			return decideChange(tool, input, ctx, abs);
		}
		if (samples === 'samples@1' && (tool === 'Edit' || tool === 'MultiEdit') && nameMatches(TEST_SAMPLES_NAME, path.basename(abs), ctx.pipeline) && !inDotFolder(ctx.workspace, abs)) {
			return { kind: 'allow', reason: 'rpcn-test\'s own samples file' };
		}
		// Story 8.7: rpcn-author never writes over its pipeline, resources or a mapping that existed before the run.
		if (ctx.skill === 'rpcn-author' && tool === 'Write' && isOwnPipelineFile(ctx.workspace, abs, ctx.pipeline) && fs.existsSync(abs)) {
			return { kind: 'deny', message: NO_OVERWRITE_TEXT };
		}
		if (isRiskyWrite(ctx.workspace, p, ctx.skill === 'rpcn-author' && (tool === 'Write' || tool === 'Edit'))) {
			return { kind: 'ask', sessionKey: null };
		}
		// Story 13: in describe, rpcn-design's artifact is narrowed to the attached pipeline's own note.
		if (ctx.mode === 'describe') {
			return DESCRIBE_NOTE_TOOLS.has(tool) && isDescribeNote(ctx, abs) ? { kind: 'allow', reason: 'the stage\'s own artifact' } : ask(tool);
		}
		return isStageArtifact(tool, abs, ctx.skill, ctx.workspace, ctx.pipeline) ? { kind: 'allow', reason: 'the stage\'s own artifact' } : ask(tool);
	}
	// Bug 76 (review loop 1): an explain run runs no pipeline, not even the tools' bounded `rpcn_run`.
	if (tool === RPCN_RUN_TOOL && ctx.mode === 'explain') {
		return { kind: 'deny', message: EXPLAIN_NO_RUN_TEXT };
	}
	// Story 85: an explain run never reaches the network: its WebSearch and WebFetch are denied (the other modes ask, below).
	if (WEB_TOOLS.has(tool) && ctx.mode === 'explain') {
		return { kind: 'deny', message: EXPLAIN_NO_WEB_TEXT };
	}
	if (tool.startsWith(OWN_TOOL_PREFIX)) {
		return { kind: 'allow', reason: 'the extension\'s own tools' };
	}
	if (INTERNAL_TOOLS.has(tool)) {
		return { kind: 'allow', reason: 'Claude Code\'s own tool' };
	}
	if (READ_TOOLS.has(tool) && readStaysInside(tool, input, ctx)) {
		return { kind: 'allow', reason: 'a read inside the workspace or the skills copy' };
	}
	return { kind: 'ask', sessionKey: null };
}

export type HookDecision = { readonly decision: 'allow' | 'deny' | 'ask'; readonly reason: string } | undefined;

/**
 * The PreToolUse hook's decision (`decide`'s). Story 8.5: every ask is `ask`, so it reaches
 * `canUseTool` (its card) even when Claude Code would allow it unasked (a command it deems read-only, a
 * workspace read). A question is `undefined`: `canUseTool` turns it into cards.
 */
export function preToolUseDecision(tool: string, input: Record<string, unknown>, ctx: BoundaryContext): HookDecision {
	const d = decide(tool, input, ctx);
	switch (d.kind) {
		case 'allow':
			return { decision: 'allow', reason: d.reason };
		case 'deny':
			return { decision: 'deny', reason: d.message };
		case 'ask':
			return { decision: 'ask', reason: 'this call asks first' };
		default:
			return undefined;
	}
}

/** `canUseTool`'s decision: `decide`'s. */
export function canUseToolDecision(tool: string, input: Record<string, unknown>, ctx: BoundaryContext): ToolDecision {
	return decide(tool, input, ctx);
}

// ---- Story 8.5: the shell key -------------------------------------------------------------------

/** The programs a session key may name (the read-only list); `rpk` and `redpanda-connect` only with their read-only subcommands. */
export const READ_ONLY_PROGRAMS: ReadonlySet<string> = new Set([
	'rpk', 'redpanda-connect', 'strings', 'grep', 'egrep', 'head', 'tail', 'cut', 'sort', 'uniq', 'wc', 'jq', 'cat', 'ls', 'echo', 'printf', 'python3',
]);
const CONNECT_SUBCOMMANDS = ['list', 'lint', 'blobl', 'version', 'fields'];
/** `rpk`'s read-only subcommands, as its key words after `rpk`. */
const RPK_SUBCOMMANDS: ReadonlySet<string> = new Set([
	...CONNECT_SUBCOMMANDS.map((c) => `connect ${c}`), 'cluster info', 'cluster health', 'topic list', 'topic describe', 'version',
]);
const REDPANDA_CONNECT_SUBCOMMANDS: ReadonlySet<string> = new Set(CONNECT_SUBCOMMANDS);

type Token =
	/** `expands`: it holds a `$` expansion (unquoted or in double quotes). */
	| ({ readonly kind: 'word' } & Word)
	| { readonly kind: 'pipe' }
	/**
	 * A redirect: its operator, and its target (`undefined`: a dup such as `2>&1`, or an input redirect's
	 * file). Story 70: the target keeps its `raw` and `expands`, so `~/…` and `$TMPDIR/…` can be read.
	 */
	| { readonly kind: 'redirect'; readonly op: string; readonly target?: Word };

/**
 * The command's tokens (quote-aware: single quotes literal, double quotes with `\\` escapes, `\\`
 * outside quotes), or `null` when it holds anything that makes it ask always: `;`, `&&`, `||`, a lone
 * `&`, a newline outside quotes, backticks, `$(`, `<(`, `>(`, or an input redirect.
 */
function tokenize(command: string): Token[] | null {
	const tokens: Token[] = [];
	let i = 0;
	const n = command.length;
	const isSpace = (c: string) => c === ' ' || c === '\t';
	const readWord = (): Word | null => {
		let text = '';
		let expands = false;
		// Story 70: where in `text` each expanding `$` stands (to read a leading `$TMPDIR`).
		const dollars: number[] = [];
		const from = i;
		while (i < n) {
			const c = command[i];
			if (isSpace(c) || c === '\n' || c === '\r' || c === '|' || c === '&' || c === ';' || c === '<' || c === '>') {
				break;
			}
			if (c === '`' || (c === '$' && command[i + 1] === '(')) {
				return null;
			}
			if (c === '$') {
				expands = true;
				dollars.push(text.length);
			}
			if (c === '\\') {
				// Review (story 70): a backslash-newline is a line continuation: bash deletes both.
				if (i + 1 < n && command[i + 1] !== '\n') {
					text += command[i + 1];
				}
				i += 2;
				continue;
			}
			if (c === "'") {
				const end = command.indexOf("'", i + 1);
				if (end < 0) {
					return null;
				}
				text += command.slice(i + 1, end);
				i = end + 1;
				continue;
			}
			if (c === '"') {
				i++;
				for (;;) {
					if (i >= n) {
						return null;
					}
					const d = command[i];
					if (d === '"') {
						i++;
						break;
					}
					if (d === '`' || (d === '$' && command[i + 1] === '(')) {
						return null;
					}
					if (d === '$') {
						expands = true;
						dollars.push(text.length);
					}
					if (d === '\\' && i + 1 < n && '"\\$`\n'.includes(command[i + 1])) {
						// A line continuation inside double quotes too: both deleted.
						text += command[i + 1] === '\n' ? '' : command[i + 1];
						i += 2;
						continue;
					}
					text += d;
					i++;
				}
				continue;
			}
			text += c;
			i++;
		}
		// Review (story 70): the raw word itself starts with the expansion (`$'TMPDIR'`, `$"TMPDIR"` and `"$"TMPDIR` expand nothing).
		const rawTmp = /^"?\$(?:TMPDIR|\{TMPDIR\})(?=[/"]|$)/.test(command.slice(from, i));
		const tmp = rawTmp && dollars.length === 1 && dollars[0] === 0 ? /^\$(?:TMPDIR|\{TMPDIR\})(?=\/|$)/.exec(text) : null;
		return { text, raw: command.slice(from, i), expands, ...(tmp ? { tmpRest: text.slice(tmp[0].length) } : {}) };
	};
	while (i < n) {
		const c = command[i];
		if (isSpace(c)) {
			i++;
			continue;
		}
		if (c === '\n' || c === '\r' || c === ';') {
			return null;
		}
		if (c === '|') {
			if (command[i + 1] === '|') {
				return null;
			}
			// `|&` pipes stderr too: still a pipe.
			i += command[i + 1] === '&' ? 2 : 1;
			tokens.push({ kind: 'pipe' });
			continue;
		}
		// A redirect, with an optional fd number before it (`2>`, `2>>`, `2>&1`) or `&>` / `&>>`.
		const m = /^(\d*>>?|&>>?|\d*<)(&\d+|&-)?/.exec(command.slice(i));
		if (c === '&' && !m) {
			// `&&`, or a lone `&` (background).
			return null;
		}
		if (m && (/^\d/.test(c) ? /^\d+[<>]/.test(command.slice(i)) : c === '>' || c === '<' || c === '&')) {
			const op = m[1];
			if (op.endsWith('<')) {
				// An input redirect, `<(` or a here-document.
				return null;
			}
			if (command[i + m[0].length] === '(') {
				return null;
			}
			i += m[0].length;
			if (m[2]) {
				tokens.push({ kind: 'redirect', op: op + m[2] });
				continue;
			}
			while (i < n && isSpace(command[i])) {
				i++;
			}
			const target = readWord();
			if (!target || target.text === '') {
				return null;
			}
			tokens.push({ kind: 'redirect', op, target });
			continue;
		}
		const word = readWord();
		if (!word) {
			return null;
		}
		tokens.push({ kind: 'word', ...word });
	}
	return tokens;
}

const ASSIGNMENT = /^[A-Za-z_][A-Za-z0-9_]*=/;
const DURATION = /^\d+(?:\.\d+)?[smhd]?$/;

/**
 * Where a shell key is read: the workspace and the skills copy (paths must stay inside), the home folder
 * (`~`), and (story 70) the run's temporary folder (its `TMPDIR`: a redirect into it, or a path or
 * `$TMPDIR` argument inside it, may be remembered).
 */
export interface ShellKeyContext {
	readonly workspace: string;
	readonly skillsDir?: string;
	readonly home?: string;
	readonly tmpDir?: string;
}

/**
 * `tmpRest` (story 70): the word is `$TMPDIR` or `${TMPDIR}` (unquoted or in double quotes) with no other
 * expansion, followed by this rest (`''` or `/…`).
 */
type Word = { readonly text: string; readonly raw: string; readonly expands: boolean; readonly tmpRest?: string };

/**
 * Story 70: whether a word names a path inside the run's temporary folder (`$TMPDIR/…`, `~/…` or
 * absolute; `..` and symlinks followed, as `isInside` does). No folder, another expansion, a quoted `~`,
 * a glob or brace character, or a relative path: not.
 */
function inTmpDir(w: Word, ctx: ShellKeyContext): boolean {
	if (ctx.tmpDir === undefined) {
		return false;
	}
	let p: string;
	if (w.tmpRest !== undefined) {
		// Review (story 70): unquoted, bash splits `$TMPDIR` on whitespace and globs it: only a plain folder path.
		if (!w.raw.startsWith('"') && /[\s*?[]/.test(ctx.tmpDir)) {
			return false;
		}
		p = ctx.tmpDir + w.tmpRest;
	} else if (w.expands) {
		return false;
	} else if (w.text.startsWith('~')) {
		if (!(w.raw === '~' || w.raw.startsWith('~/'))) {
			return false;
		}
		p = expandHome(w.text, ctx.home);
	} else {
		p = w.text;
	}
	if (/[*?[{]/.test(w.tmpRest ?? p) || !path.isAbsolute(p)) {
		return false;
	}
	if (!isInside(ctx.tmpDir, p)) {
		return false;
	}
	// Review (story 70): a dangling symlink (its target missing, so `realish` keeps the path) is followed by `>`, out of the folder.
	try {
		return !(fs.lstatSync(p).isSymbolicLink() && !fs.existsSync(p));
	} catch {
		return true;
	}
}

/**
 * The words of a stage from its program on, the `timeout <n>` and bare `env` wrappers skipped; `null`
 * (no key): a leading assignment or `env VAR=…`, a wrapper it cannot read, or a program that is not a
 * bare name or an absolute or `~/` path that exists outside the workspace (story 8.5, amended).
 */
function programWords(words: readonly Word[], ctx: ShellKeyContext): Word[] | null {
	let k = 0;
	for (;;) {
		const w = words[k];
		if (!w) {
			return null;
		}
		if (ASSIGNMENT.test(w.raw)) {
			return null;
		}
		if (w.raw === 'env') {
			k++;
			// A bare `env` only: an option (`-S` can hide a command line) or an assignment means no key.
			if (words[k] && (words[k].text.startsWith('-') || ASSIGNMENT.test(words[k].raw))) {
				return null;
			}
			continue;
		}
		if (w.raw === 'timeout') {
			k++;
			while (k < words.length && words[k].text.startsWith('-')) {
				const opt = words[k].text;
				k += opt === '-s' || opt === '-k' || opt === '--signal' || opt === '--kill-after' ? 2 : 1;
			}
			if (!words[k] || !DURATION.test(words[k].text)) {
				return null;
			}
			k++;
			continue;
		}
		break;
	}
	const program = words[k];
	// A quoted `~` (or `~user`) is not the home folder the shell would give.
	if (program.text.startsWith('~') && !program.raw.startsWith('~/')) {
		return null;
	}
	if (program.expands) {
		return null;
	}
	if (program.text.includes('/')) {
		const abs = expandHome(program.text, ctx.home);
		// Story 70: nor in the run's temporary folder (the agent writes there with no card).
		if (!path.isAbsolute(abs) || isInside(ctx.workspace, abs) || (ctx.tmpDir !== undefined && isInside(ctx.tmpDir, abs))) {
			return null;
		}
		try {
			if (!fs.statSync(abs).isFile()) {
				return null;
			}
		} catch {
			return null;
		}
	}
	return words.slice(k);
}

/**
 * Story 8.5 (amended): whether an argument may go in a remembered call: no `$` expansion, and when it is
 * path-like (absolute, `~`, a `/`, `.` or `..`; an option's `=` value too) it resolves inside the
 * workspace or the skills copy.
 */
function argStaysInside(arg: Word, ctx: ShellKeyContext): boolean {
	if (arg.expands) {
		// Story 70: `$TMPDIR/…` inside the run's temporary folder (any other expansion: no key).
		return arg.tmpRest !== undefined && inTmpDir(arg, ctx);
	}
	const value = arg.text.startsWith('-') && arg.text.includes('=') ? arg.text.slice(arg.text.indexOf('=') + 1) : arg.text;
	const pathLike = value.startsWith('~') || path.isAbsolute(value) || value.includes('/') || value === '.' || value === '..' || value.startsWith('../');
	if (!pathLike) {
		return true;
	}
	if (value.startsWith('~') && value !== '~' && !value.startsWith('~/')) {
		return false;
	}
	const abs = path.resolve(ctx.workspace, expandHome(value, ctx.home));
	return isInside(ctx.workspace, abs) || (ctx.skillsDir !== undefined && isInside(ctx.skillsDir, abs))
		|| (ctx.tmpDir !== undefined && inTmpDir({ text: abs, raw: abs, expands: false }, ctx));
}

/** The leading words of `args` that are no option, at most `max`. */
function leadingWords(args: readonly string[], max: number): string[] {
	const out: string[] = [];
	for (const a of args) {
		if (out.length >= max || a.startsWith('-')) {
			break;
		}
		out.push(a);
	}
	return out;
}

/** Whether any argument is one of `options` (or `--option=…`), or a short option cluster holding one of `shortLetters`. */
function hasOption(args: readonly string[], options: readonly string[], shortLetters = ''): boolean {
	return args.some((a) => options.some((o) => a === o || (o.startsWith('--') && a.startsWith(`${o}=`)))
		|| (shortLetters !== '' && /^-[^-]/.test(a) && [...a.slice(1)].some((c) => shortLetters.includes(c))));
}

/**
 * One stage's key word (its program, plus `rpk`'s or `redpanda-connect`'s subcommand), or `null` when
 * it is not on the read-only list, or its options write, follow, serve or read other files. `index`:
 * the stage's place in the pipeline.
 */
function stageKey(words: readonly string[], index: number): string | null {
	const [first, ...args] = words;
	const program = path.posix.basename(first);
	if (!READ_ONLY_PROGRAMS.has(program)) {
		return null;
	}
	switch (program) {
		case 'rpk':
		case 'redpanda-connect': {
			const sub = leadingWords(args, program === 'rpk' ? 2 : 1);
			const connect = program === 'redpanda-connect' || sub[0] === 'connect';
			if (connect && hasOption(args, ['-w', '--watch'])) {
				return null;
			}
			// `blobl server` serves; plain `blobl` maps its input.
			if (sub[sub.length - 1] === 'blobl' && args.includes('server')) {
				return null;
			}
			const known = program === 'rpk' ? RPK_SUBCOMMANDS : REDPANDA_CONNECT_SUBCOMMANDS;
			return known.has(sub.join(' ')) ? [program, ...sub].join(' ') : null;
		}
		case 'python3':
			// Only `python3 -I -c <code>` reading a pipe (not the first stage); its code is not checked (the user's decision).
			return index > 0 && args.length === 3 && args[0] === '-I' && args[1] === '-c' ? program : null;
		case 'sort':
			// `-o` writes a file; `--compress-program` runs one; `-T` writes temporary files where it is told.
			return hasOption(args, ['-o', '--output', '--compress-program', '-T', '--temporary-directory'], 'oT') ? null : program;
		case 'uniq':
			// `uniq <in> <out>` writes its second file.
			return args.filter((a) => !a.startsWith('-')).length > 1 ? null : program;
		case 'printf':
			// Review (story 70): `-v VAR` assigns a variable (`TMPDIR` too, for a later part of a chain).
			return args.some((a) => a.startsWith('-v')) ? null : program;
		case 'tail':
			// Following never ends.
			return hasOption(args, ['-f', '-F', '--follow', '--retry'], 'fF') ? null : program;
		case 'wc':
			return hasOption(args, ['--files0-from']) ? null : program;
		case 'jq':
			return hasOption(args, ['--rawfile', '--slurpfile', '--args', '--jsonargs']) ? null : program;
		default:
			return program;
	}
}

/**
 * Manual check (8.3): the key of a first stage that is the skills' own check, `uv run <script> <subcommand>
 * [args]` with `<script>` an absolute path that resolves to an `rpcn_check.py` inside the skills copy in
 * use: `rpcn_check <subcommand>`. Anything else (a relative script, one in the workspace or outside the
 * copy, no subcommand): `null`, and the stage is read as any other (`uv` is not on the read-only list).
 */
function rpcnCheckKey(words: readonly Word[], ctx: ShellKeyContext): string | null {
	const [uv, run, script, sub] = words;
	if (!ctx.skillsDir || uv?.text !== 'uv' || run?.text !== 'run' || !script || !sub || !/^[a-z][a-z-]*$/.test(sub.text) || !path.isAbsolute(script.text)) {
		return null;
	}
	try {
		const real = fs.realpathSync(script.text);
		const root = fs.realpathSync(path.resolve(ctx.skillsDir));
		if (path.basename(real) !== 'rpcn_check.py' || !real.startsWith(root + path.sep)) {
			return null;
		}
		// Bug 76: a `run` that is not bounded is never remembered.
		return sub.text !== 'run' || boundedRunArgs(words.slice(4).map((w) => w.text).filter((a) => a !== '')) ? `rpcn_check ${sub.text}` : null;
	} catch {
		return null;
	}
}

/**
 * Story 70: the parts of a command chained by a newline, `;` or `&&` outside quotes (a backslash escapes
 * the next character, so a line continuation is no newline), whitespace-only parts dropped; `null` (no
 * key) on an unterminated quote, or a `#` starting a word outside quotes (a comment can hide a newline in
 * quotes from this split). `||`, a lone `&` and the rest stay in their part, for `tokenize` to refuse.
 */
function splitChain(command: string): string[] | null {
	const parts: string[] = [];
	let start = 0;
	let i = 0;
	const n = command.length;
	const wordStart = (at: number) => at === 0 || /[\s;&|<>()]/.test(command[at - 1]);
	while (i < n) {
		const c = command[i];
		if (c === '\\') {
			i += 2;
			continue;
		}
		if (c === "'") {
			const end = command.indexOf("'", i + 1);
			if (end < 0) {
				return null;
			}
			i = end + 1;
			continue;
		}
		if (c === '"') {
			i++;
			while (i < n && command[i] !== '"') {
				i += command[i] === '\\' ? 2 : 1;
			}
			if (i >= n) {
				return null;
			}
			i++;
			continue;
		}
		if (c === '#' && wordStart(i)) {
			return null;
		}
		const sep = c === '\n' || c === ';' ? 1 : c === '&' && command[i + 1] === '&' ? 2 : 0;
		if (sep > 0) {
			parts.push(command.slice(start, i));
			i += sep;
			start = i;
			continue;
		}
		i++;
	}
	parts.push(command.slice(start));
	return parts.filter((p) => p.trim() !== '');
}

/**
 * Story 8.5: a shell command's session key: each `|` stage's key word (its program's name, after the
 * `timeout <n>` and bare `env` wrappers; `rpk` and `redpanda-connect` with their subcommand), joined with
 * ` | `. `null` (the command always asks): it chains, substitutes or runs in the background, redirects to
 * a file other than `/dev/null`, starts with an assignment, runs `rpk connect run`, `blobl server` or
 * watches, a stage's program is not on the read-only list (or is not a bare name or an existing program
 * outside the workspace), or an argument expands `$…` or is a path outside the workspace and the skills
 * copy. Never the exact command text. Manual check (8.3): a first stage running the skills' own
 * `rpcn_check.py` (see `rpcnCheckKey`) makes the whole key `rpcn_check <subcommand>` (its later stages
 * must still be read-only filters).
 *
 * Story 70, with `tmpDir` (the run's temporary folder, its `TMPDIR`): a `>` or `>>` whose target resolves
 * inside it (`$TMPDIR/…`, `~/…` or absolute) adds `> TMPDIR` to its stage's key (`printf > TMPDIR`); a path
 * or `$TMPDIR/…` argument inside it stays inside; and a chain joined by a newline, `;` or `&&` gets its
 * parts' keys joined with ` ; ` when every part has one. Without `tmpDir`: as before, for every command.
 */
export function shellKey(command: string, workspace: string, skillsDir?: string, home?: string, tmpDir?: string): string | null {
	const ctx: ShellKeyContext = {
		workspace, ...(skillsDir !== undefined ? { skillsDir } : {}), ...(home !== undefined ? { home } : {}), ...(tmpDir !== undefined ? { tmpDir } : {}),
	};
	if (tmpDir === undefined) {
		return commandKey(command, ctx);
	}
	const parts = splitChain(command);
	if (!parts || parts.length === 0) {
		return null;
	}
	const keys = parts.map((p) => commandKey(p, ctx));
	return keys.every((k) => k !== null) ? keys.join(' ; ') : null;
}

/** Story 70: the marker a redirect into the run's temporary folder adds to its stage's key. */
const TMP_REDIRECT_KEY = '> TMPDIR';

/** One command's key (no chain; `shellKey` reads a chain part by part). */
function commandKey(command: string, ctx: ShellKeyContext): string | null {
	const tokens = tokenize(command);
	if (!tokens || tokens.length === 0) {
		return null;
	}
	const stages: Word[][] = [[]];
	// Story 70: the stages with a redirect into the run's temporary folder.
	const toTmp = new Set<number>();
	for (const t of tokens) {
		if (t.kind === 'pipe') {
			stages.push([]);
		} else if (t.kind === 'redirect') {
			if (t.target === undefined || t.target.text === '/dev/null') {
				continue;
			}
			if ((t.op === '>' || t.op === '>>') && inTmpDir(t.target, ctx)) {
				toTmp.add(stages.length - 1);
				continue;
			}
			return null;
		} else {
			stages[stages.length - 1].push(t);
		}
	}
	const keys: string[] = [];
	let check: string | null = null;
	for (const [index, stage] of stages.entries()) {
		const words = programWords(stage, ctx);
		const inside = words !== null && words.slice(1).every((w) => argStaysInside(w, ctx));
		check = check ?? (inside && index === 0 ? rpcnCheckKey(words, ctx) : null);
		const key = !inside ? null : index === 0 && check !== null ? check : stageKey(words.map((w) => w.text), index);
		if (key === null) {
			return null;
		}
		keys.push(toTmp.has(index) ? `${key} ${TMP_REDIRECT_KEY}` : key);
	}
	// Manual check (8.3): the skills' check is remembered by its subcommand alone; its filters must still be read-only.
	if (check !== null) {
		return toTmp.size > 0 ? `${check} ${TMP_REDIRECT_KEY}` : check;
	}
	return keys.join(' | ');
}

/** The full text of a call that asks, for its card (`undefined`: none beyond the summary): a shell command, a URL, a search query, or the file. */
export function approvalDetail(tool: string, input: Record<string, unknown>): string | undefined {
	const field = tool === 'Bash' ? input.command : tool === 'WebFetch' ? input.url : tool === 'WebSearch' ? input.query : undefined;
	if (field !== undefined || tool === 'Bash' || tool === 'WebFetch' || tool === 'WebSearch') {
		return typeof field === 'string' && field !== '' ? field : undefined;
	}
	const p = pathOf(input);
	return typeof p === 'string' && p !== '' ? p : undefined;
}

/** A short description of a call that asks, for its approval prompt (the vscode glue masks it). */
export function approvalSummary(tool: string, input: Record<string, unknown>): string {
	if (tool === 'Bash') {
		return `run \`${String(input.command ?? '').slice(0, 200)}\``;
	}
	const p = pathOf(input);
	if (WRITE_TOOLS.has(tool) && typeof p === 'string') {
		return `write ${p}`;
	}
	if (typeof p === 'string') {
		return `use ${tool} on ${p}`;
	}
	return `use ${tool}`;
}
