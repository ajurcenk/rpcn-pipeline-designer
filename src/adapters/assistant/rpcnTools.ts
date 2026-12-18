// Story 8.4 (AD-26, R5): the `rpcn_*` tools the in-process tool server (`rpcn`) serves. Each one runs the
// active skills copy's own `rpcn_check.py` (never a port of it) with the extension's binary, and returns
// the script's JSON envelope as printed (masked):
//   - the tool table: name, description, the zod input shape (mirroring the script's arguments) and the
//     argument builder (`rpcn_run` always `--bounded`, so it needs `input`);
//   - `runRpcnCheck`: `uv run <script> <subcommand> <args>` through `execFile` (no shell, arguments as an
//     array), in the workspace, with the agent's own environment; the script's own timeout plus 15 s, then
//     it is killed (SIGTERM, which uv passes on to the script, then SIGKILL);
//   - the path check: every path argument resolves against the workspace and stays inside it or the skills
//     copy (`isInside`; story 9: or the agent's own temporary folder, where rpcn-test checks its fixed
//     copies), else a usage envelope and nothing runs;
//   - the usage envelope (the script's shape) for a refusal, a timeout, or a script that printed no JSON;
//   - `rpcnSummary`: a step row's short result from the envelope.
// No tool writes a file. No `vscode` or SDK import.

import { execFile } from 'child_process';
import * as path from 'path';
import { z } from 'zod';
import { countOf } from '../../core/textLines';
import { isInside, OWN_TOOL_PREFIX, RUN_MAX_TIMEOUT_S } from './rules';

/** The script's subcommands the tools run. */
export type RpcnSubcommand = 'binary' | 'list' | 'fields' | 'lint' | 'blobl' | 'run' | 'test' | 'hash';

/** One argument: plain text, or a path (checked against the workspace and the skills copy first). */
type Arg = string | { readonly path: string };

export interface RpcnToolSpec {
	/** The tool's name on the server (`rpcn_lint`); the model sees `mcp__rpcn__rpcn_lint`. */
	readonly name: string;
	readonly subcommand: RpcnSubcommand;
	readonly description: string;
	readonly shape: z.ZodRawShape;
	/** The script's arguments after the subcommand (the input already checked by the shape). */
	readonly argv: (input: Record<string, unknown>) => Arg[];
	/** The script's own worst-case time for this input, in ms (its binary probe and its command's timeout). */
	readonly scriptTimeoutMs: (input: Record<string, unknown>) => number;
	/** Why this input is refused before anything runs (a "one of" the shape cannot say); `undefined`: it is not. */
	readonly refuse?: (input: Record<string, unknown>) => string | undefined;
}

/** The script's timeouts (`rpcn_check.py`: `VERSION_TIMEOUT_S`, `CHECK_TIMEOUT_S` / `LINT_TIMEOUT_S`, `RUN_TIMEOUT_S`). */
const VERSION_S = 10;
const CHECK_S = 60;
const RUN_DEFAULT_S = 10;
/** Past the script's own timeout, this long before the call is killed. */
export const KILL_GRACE_MS = 15_000;
/** The most `rpcn_run` may ask for (`--timeout`), in seconds (bug 76: kept in `rules`, which the shell rule shares). */
export { RUN_MAX_TIMEOUT_S };
/** After a SIGTERM, this long before SIGKILL. */
const TERM_GRACE_MS = 2_000;
/** The most stdout or stderr kept from one call. */
const MAX_BUFFER = 16 * 1024 * 1024;
/** The longest stderr text a usage envelope carries. */
const STDERR_CHARS = 2000;

/** A category or component name: never an option (`-…`), never a path. */
const NAME = /^[A-Za-z0-9_][A-Za-z0-9_.-]*$/;

const name = (what: string) => z.string().regex(NAME).describe(what);
/** A file input: `what`, relative to the workspace folder or absolute inside it (the feature tools' too). */
export const file = (what: string) => z.string().min(1).describe(`${what}, relative to the workspace folder (or absolute inside it)`);
const resources = () => z.array(file('A resources file')).optional().describe('Resources files (--resources, repeatable)');
const envFile = () => file('A dotenv file for interpolations (--env-file)').optional();

/** Typed per tool, stored loosely: the server's zod shape has already checked the input. */
function define<S extends z.ZodRawShape>(spec: {
	readonly name: string; readonly subcommand: RpcnSubcommand; readonly description: string; readonly shape: S;
	readonly argv: (input: z.infer<z.ZodObject<S>>) => Arg[];
	readonly scriptTimeoutMs?: (input: z.infer<z.ZodObject<S>>) => number;
	readonly refuse?: (input: z.infer<z.ZodObject<S>>) => string | undefined;
}): RpcnToolSpec {
	const refuse = spec.refuse;
	const timeout = spec.scriptTimeoutMs ?? (() => (VERSION_S + CHECK_S) * 1000);
	return {
		name: spec.name, subcommand: spec.subcommand, description: spec.description, shape: spec.shape,
		argv: (input) => spec.argv(input as z.infer<z.ZodObject<S>>),
		scriptTimeoutMs: (input) => timeout(input as z.infer<z.ZodObject<S>>),
		...(refuse ? { refuse: (input: Record<string, unknown>) => refuse(input as z.infer<z.ZodObject<S>>) } : {}),
	};
}

const paths = (list: readonly string[] | undefined): Arg[] => (list ?? []).map((p) => ({ path: p }));
const repeated = (option: string, list: readonly string[] | undefined): Arg[] => (list ?? []).flatMap((p) => [option, { path: p }]);
const optional = (option: string, p: string | undefined): Arg[] => (p === undefined ? [] : [option, { path: p }]);

const ENVELOPE = 'Returns rpcn_check.py\'s JSON envelope (schema 1) as printed: {schema, ok, command, binary, errors[{file, line, column, message}], data}.';
const SAME = 'It runs the skills\' own rpcn_check.py on the Redpanda Connect binary this editor resolved (the user\'s own); prefer it to running rpcn_check.py through the shell.';

/** The eight tools, in the order the server lists them. */
export const RPCN_TOOLS: readonly RpcnToolSpec[] = [
	define({
		name: 'rpcn_binary', subcommand: 'binary',
		description: `rpcn_check.py binary: the Redpanda Connect binary in use and its version. ${SAME} ${ENVELOPE}`,
		shape: {},
		argv: () => [],
		scriptTimeoutMs: () => VERSION_S * 1000,
	}),
	define({
		name: 'rpcn_list', subcommand: 'list',
		description: `rpcn_check.py list <category> [--status]: the components of a category, from the binary. ${SAME} ${ENVELOPE}`,
		shape: {
			category: name('The plural category: inputs, outputs, processors, caches, rate-limits, buffers, metrics, tracers, scanners'),
			status: z.enum(['stable', 'beta', 'experimental']).optional().describe('Only components with this status'),
		},
		argv: (a) => [a.category, ...(a.status ? ['--status', a.status] : [])],
	}),
	define({
		name: 'rpcn_fields', subcommand: 'fields',
		description: `rpcn_check.py fields <category> <component>: every config field of one component, from the binary (close matches when it is unknown). ${SAME} ${ENVELOPE}`,
		shape: {
			category: name('The plural category, such as inputs, processors or outputs'),
			component: name('The component name, such as kafka_franz'),
		},
		argv: (a) => [a.category, a.component],
	}),
	define({
		name: 'rpcn_lint', subcommand: 'lint',
		description: `rpcn_check.py lint <file>... [--resources] [--env-file]: lints pipeline config files with the binary. ${SAME} ${ENVELOPE}`,
		shape: {
			files: z.array(file('A config file')).min(1).describe('The config files to lint'),
			resources: resources(),
			envFile: envFile(),
		},
		argv: (a) => [...paths(a.files), ...repeated('--resources', a.resources), ...optional('--env-file', a.envFile)],
	}),
	define({
		name: 'rpcn_blobl', subcommand: 'blobl',
		description: `rpcn_check.py blobl <mapping> [--input | --samples] [--env-file]: runs a Bloblang mapping over JSON lines, or checks it against its <name>.samples.json. ${SAME} ${ENVELOPE}`,
		shape: {
			mapping: file('The Bloblang mapping file'),
			input: file('An input file, one JSON document per line (not with samples)').optional(),
			samples: file('A <name>.samples.json whose samples are run and compared (not with input)').optional(),
			envFile: envFile(),
		},
		argv: (a) => [{ path: a.mapping }, ...optional('--input', a.input), ...optional('--samples', a.samples), ...optional('--env-file', a.envFile)],
		refuse: (a) => (a.input !== undefined && a.samples !== undefined ? 'give input or samples, not both' : undefined),
	}),
	define({
		name: 'rpcn_run', subcommand: 'run',
		description: `rpcn_check.py run <config> --bounded --input <file>: a bounded dry run, the config's input replaced by the input file and its output by stdout, stopped after the timeout. Always bounded: a real input or output never runs here (Run stays the user's). ${SAME} ${ENVELOPE}`,
		shape: {
			config: file('The pipeline config file'),
			input: file('The file passed to the pipeline as its input, one message per line'),
			resources: resources(),
			envFile: envFile(),
			timeout: z.number().positive().max(RUN_MAX_TIMEOUT_S).optional().describe(`Seconds before the run is stopped (default ${RUN_DEFAULT_S})`),
		},
		argv: (a) => [
			{ path: a.config }, '--bounded', '--input', { path: a.input }, ...repeated('--resources', a.resources), ...optional('--env-file', a.envFile),
			...(a.timeout === undefined ? [] : ['--timeout', String(a.timeout)]),
		],
		scriptTimeoutMs: (a) => (VERSION_S + (a.timeout ?? RUN_DEFAULT_S)) * 1000,
	}),
	define({
		name: 'rpcn_test', subcommand: 'test',
		description: `rpcn_check.py test <target> [--resources] [--env-file]: runs the \`rpk connect test\` cases of a config or a <name>_benthos_test.yaml. ${SAME} ${ENVELOPE}`,
		shape: {
			target: file('A config, or a <name>_benthos_test.yaml file'),
			resources: resources(),
			envFile: envFile(),
		},
		argv: (a) => [{ path: a.target }, ...repeated('--resources', a.resources), ...optional('--env-file', a.envFile)],
	}),
	define({
		name: 'rpcn_hash', subcommand: 'hash',
		description: `rpcn_check.py hash [<file>...] [--check <handoff.md>]: the files' sha256 hashes, or a hand-off file's header and recorded input hashes checked (ready or not). ${SAME} ${ENVELOPE}`,
		shape: {
			files: z.array(file('A file to hash')).optional().describe('Files to hash'),
			check: file('A hand-off file (such as <name>.design.md) whose header and input hashes are checked').optional(),
		},
		argv: (a) => [...paths(a.files), ...optional('--check', a.check)],
		refuse: (a) => {
			const files = (a.files ?? []).length > 0;
			return files && a.check !== undefined ? 'give files or check, not both' : !files && a.check === undefined ? 'give files to hash, or check' : undefined;
		},
		scriptTimeoutMs: () => CHECK_S * 1000,
	}),
];

/** The tools' names as the model sees them (`mcp__rpcn__rpcn_lint`, …). */
export const RPCN_TOOL_NAMES: readonly string[] = RPCN_TOOLS.map((t) => `${OWN_TOOL_PREFIX}${t.name}`);

/** The subcommand of an rpcn tool's full name (`mcp__rpcn__rpcn_lint` → `lint`); `undefined` for any other tool. */
export function rpcnSubcommandOf(toolName: string): RpcnSubcommand | undefined {
	return RPCN_TOOLS.find((t) => `${OWN_TOOL_PREFIX}${t.name}` === toolName)?.subcommand;
}

/** The script a run's skill uses: `<skills copy>/skills/<skill>/scripts/rpcn_check.py` (the copies are identical). */
export function rpcnCheckScript(skillsDir: string, skill: string): string {
	return path.join(skillsDir, 'skills', skill, 'scripts', 'rpcn_check.py');
}

/** A usage envelope in the script's shape: nothing ran, or the script printed no JSON. */
export function usageEnvelope(command: string, message: string, file: string | null = null): Record<string, unknown> {
	return { schema: 1, ok: false, command, binary: null, errors: [{ file, line: 0, column: 0, message }], data: {} };
}

export interface RpcnCheckOutcome {
	readonly code: number | null;
	readonly stdout: string;
	readonly stderr: string;
	readonly timedOut: boolean;
	/** Why `uv` could not be started (such as `spawn uv ENOENT`). */
	readonly spawnError?: string;
	readonly aborted?: boolean;
}

/**
 * `uv run <script> <argv>` through `execFile` (no shell), in `cwd`, with `env` only. After `timeoutMs`
 * (or on `signal`) uv is stopped (SIGTERM, which it passes on to the script; SIGKILL after 2 s), and the
 * outcome is `timedOut` (or `aborted`) at once.
 */
export function runRpcnCheck(script: string, argv: readonly string[], env: Readonly<Record<string, string>>, cwd: string, timeoutMs: number, signal?: AbortSignal): Promise<RpcnCheckOutcome> {
	return new Promise((resolve) => {
		let settled = false;
		let timer: ReturnType<typeof setTimeout> | undefined;
		const finish = (outcome: RpcnCheckOutcome) => {
			if (!settled) {
				settled = true;
				if (timer) {
					clearTimeout(timer);
				}
				signal?.removeEventListener('abort', onAbort);
				resolve(outcome);
			}
		};
		const child = execFile('uv', ['run', script, ...argv], { cwd, env: { ...env }, maxBuffer: MAX_BUFFER, encoding: 'utf8', windowsHide: true }, (err, stdout, stderr) => {
			const e = err as (NodeJS.ErrnoException & { code?: unknown }) | null;
			if (e && typeof e.code === 'string' && e.code !== 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') {
				finish({ code: null, stdout: String(stdout ?? ''), stderr: String(stderr ?? ''), timedOut: false, spawnError: e.message });
				return;
			}
			finish({ code: child.exitCode ?? (typeof e?.code === 'number' ? e.code : e ? null : 0), stdout: String(stdout ?? ''), stderr: String(stderr ?? ''), timedOut: false });
		});
		// SIGTERM first: `uv run` passes it on to the script (which stops the binary it runs); SIGKILL after
		// `TERM_GRACE_MS` if uv is still there.
		const kill = () => {
			child.kill('SIGTERM');
			setTimeout(() => {
				if (child.exitCode === null && child.signalCode === null) {
					child.kill('SIGKILL');
				}
			}, TERM_GRACE_MS).unref();
		};
		const onAbort = () => {
			kill();
			finish({ code: null, stdout: '', stderr: '', timedOut: false, aborted: true });
		};
		timer = setTimeout(() => {
			kill();
			finish({ code: null, stdout: '', stderr: '', timedOut: true });
		}, timeoutMs);
		if (signal?.aborted) {
			onAbort();
		} else {
			signal?.addEventListener('abort', onAbort, { once: true });
		}
	});
}

/** What one tool call needs from its run. */
export interface RpcnToolContext {
	readonly workspace: string;
	readonly skillsDir: string;
	/** The run's `rpcn_check.py` (`rpcnCheckScript`). */
	readonly script: string;
	/** The agent's own environment (`buildAgentEnv`: `RPCN_BINARY` is the extension's binary). */
	readonly env: Readonly<Record<string, string>>;
	/** The host's masking (the key, the home folder): applied to every text the tool returns. */
	readonly mask: (text: string) => string;
	/** A test's seam: the time limit in ms, in place of the script's own timeout plus `KILL_GRACE_MS`. */
	readonly timeoutMs?: number;
	/** A test's seam: what runs the script (default `runRpcnCheck`). */
	readonly run?: typeof runRpcnCheck;
	/** Story 9: the agent's own temporary folder (its `TMPDIR`): paths inside it may be used too. */
	readonly tmpDir?: string;
}

/** A tool result as the MCP server returns it. */
export interface RpcnToolResult {
	readonly content: { readonly type: 'text'; readonly text: string }[];
	readonly isError?: boolean;
	[key: string]: unknown;
}

export const textResult = (text: string, isError: boolean): RpcnToolResult => ({ content: [{ type: 'text', text }], ...(isError ? { isError: true } : {}) });

/** The usage envelope as a tool's (error) result, masked. Story 8.8: the feature tools' too. */
export function usageResult(command: string, message: string, ctx: Pick<RpcnToolContext, 'mask'>, file: string | null = null): RpcnToolResult {
	return textResult(ctx.mask(JSON.stringify(usageEnvelope(command, message, file), null, 2)), true);
}

/** Why a path argument may not be used (`undefined`: it may). Story 8.8: the feature tools' `file` too. */
export function refusal(p: string, ctx: Pick<RpcnToolContext, 'workspace' | 'skillsDir' | 'tmpDir'>): string | undefined {
	if (p.startsWith('-')) {
		return `${p} is not a file path`;
	}
	const abs = path.resolve(ctx.workspace, p);
	return isInside(ctx.workspace, abs) || isInside(ctx.skillsDir, abs) || (ctx.tmpDir !== undefined && isInside(ctx.tmpDir, abs)) ? undefined : `${p} is outside the workspace`;
}

/** The tail of a text, at most `max` characters. */
function tail(text: string, max: number): string {
	const t = text.trim();
	return t.length > max ? `…${t.slice(t.length - max + 1)}` : t;
}

/** Whether stdout is one of the script's envelopes. */
function envelopeOf(stdout: string): Record<string, unknown> | undefined {
	try {
		const v = JSON.parse(stdout) as unknown;
		return v && typeof v === 'object' && !Array.isArray(v) && typeof (v as { ok?: unknown }).ok === 'boolean' ? v as Record<string, unknown> : undefined;
	} catch {
		return undefined;
	}
}

/**
 * Story 8.7: the envelope in a shell call's output (Claude Code may put an exit-code line around the
 * script's JSON): the whole text, else its outermost `{…}`; `undefined`: none.
 */
function envelopeIn(output: string): Record<string, unknown> | undefined {
	const whole = envelopeOf(output.trim());
	if (whole) {
		return whole;
	}
	const from = output.indexOf('{');
	const to = output.lastIndexOf('}');
	return from >= 0 && to > from ? envelopeOf(output.slice(from, to + 1)) : undefined;
}

/** Story 8.7: the JSON envelope of a call's output as text (`undefined`: none), for `rpcnSummary`. */
export function envelopeText(output: string): string | undefined {
	const env = envelopeIn(output);
	return env ? JSON.stringify(env) : undefined;
}

/**
 * Story 8.7: a lint call's outcome from its envelope (the tool's output, or a shell call's): its error
 * count (`data.error_count`, else its errors; 0 when `ok`) and the first error's first line. `undefined`:
 * no envelope (the call never ran the check).
 */
export function lintOutcome(output: string): { readonly errors: number; readonly first: string | null } | undefined {
	const env = envelopeIn(output);
	if (!env) {
		return undefined;
	}
	const data = (env.data && typeof env.data === 'object' ? env.data : {}) as Record<string, unknown>;
	const errors = arr(env.errors) as { message?: unknown }[];
	// Not `ok` is never clean, whatever the count says.
	const count = env.ok === true ? 0 : Math.max(typeof data.error_count === 'number' ? data.error_count : errors.length, 1);
	const message = errors.map((e) => e?.message).find((m): m is string => typeof m === 'string' && m.trim() !== '');
	return { errors: count, first: count > 0 && message ? message.split(/\r?\n/).map((l) => l.trim()).find((l) => l !== '') ?? null : null };
}

/**
 * One tool call: the paths checked (any outside: a usage envelope, nothing spawned), the script run, and
 * its stdout returned as printed (masked); `isError` when `ok` is false or the exit code is not 0. A
 * script that printed no JSON (uv missing, a crash, a timeout): a usage envelope with the reason.
 */
export async function callRpcnTool(spec: RpcnToolSpec, input: Record<string, unknown>, ctx: RpcnToolContext, signal?: AbortSignal): Promise<RpcnToolResult> {
	const command = spec.subcommand;
	const refused = spec.refuse?.(input ?? {});
	if (refused !== undefined) {
		return usageResult(command, refused, ctx);
	}
	let args: Arg[];
	try {
		args = spec.argv(input ?? {});
	} catch {
		return usageResult(command, 'the arguments could not be read', ctx);
	}
	const argv: string[] = [];
	for (const a of args) {
		if (typeof a === 'string') {
			argv.push(a);
			continue;
		}
		if (typeof a.path !== 'string' || a.path === '') {
			return usageResult(command, 'a path argument is missing', ctx);
		}
		const why = refusal(a.path, ctx);
		if (why) {
			return usageResult(command, why, ctx, a.path);
		}
		argv.push(a.path);
	}
	const limit = ctx.timeoutMs ?? spec.scriptTimeoutMs(input ?? {}) + KILL_GRACE_MS;
	const outcome = await (ctx.run ?? runRpcnCheck)(ctx.script, [command, ...argv], ctx.env, ctx.workspace, limit, signal);
	if (outcome.timedOut) {
		return usageResult(command, `rpcn_check.py ${command} timed out after ${Math.round(limit / 1000)} s and was stopped`, ctx);
	}
	if (outcome.aborted) {
		return usageResult(command, `rpcn_check.py ${command} was stopped`, ctx);
	}
	if (outcome.spawnError !== undefined) {
		return usageResult(command, `uv could not be started: ${tail(outcome.spawnError, STDERR_CHARS)}`, ctx);
	}
	const envelope = envelopeOf(outcome.stdout);
	if (!envelope) {
		const why = tail(outcome.stderr, STDERR_CHARS) || tail(outcome.stdout, STDERR_CHARS);
		return usageResult(command, `rpcn_check.py ${command} printed no JSON (exit ${outcome.code ?? 'none'})${why ? `: ${why}` : ''}`, ctx);
	}
	return textResult(ctx.mask(outcome.stdout.trimEnd()), envelope.ok !== true || outcome.code !== 0);
}

/** A masking for a host with no masking of its own: the key, then the home folder as `~`. */
export function basicMask(apiKey: string, home: string | undefined): (text: string) => string {
	return (text) => {
		let out = apiKey.length >= 4 ? text.split(apiKey).join('•••••') : text;
		if (home && home.length > 1) {
			const escaped = home.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
			out = out.replace(new RegExp(`${escaped}(?=[\\\\/]|$|[\\s"'\`,;:)\\]}])`, 'g'), '~');
		}
		return out;
	};
}

const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

/**
 * A step row's short result from an rpcn tool's envelope (`0 errors`, `ready`, `12 fields`, …); a failed
 * call with no count: its first error's message. Not an envelope (such as the SDK's own refusal of an
 * input): `undefined`, so the row shows the default.
 */
export function rpcnSummary(subcommand: RpcnSubcommand, output: string): string | undefined {
	const env = envelopeOf(output);
	if (!env) {
		return undefined;
	}
	const data = (env.data && typeof env.data === 'object' ? env.data : {}) as Record<string, unknown>;
	const errors = arr(env.errors) as { message?: unknown }[];
	const ok = env.ok === true;
	const firstError = typeof errors[0]?.message === 'string' ? (errors[0].message as string).split(/\r?\n/)[0] : 'failed';
	switch (subcommand) {
		case 'binary': {
			const version = (env.binary as { version?: unknown } | null)?.version;
			return ok ? (typeof version === 'string' ? version : 'found') : firstError;
		}
		case 'lint': {
			const count = typeof data.error_count === 'number' ? data.error_count : errors.length;
			return ok || count > 0 ? countOf(ok ? 0 : count, 'error', 'errors') : firstError;
		}
		case 'list':
			return ok ? countOf(arr(data.components).length, 'component', 'components') : firstError;
		case 'fields':
			return ok ? countOf(arr(data.fields).length, 'field', 'fields') : firstError;
		case 'blobl':
			if (Array.isArray(data.samples) && data.samples.length > 0) {
				return `${typeof data.passed === 'number' ? data.passed : 0}/${data.samples.length} samples`;
			}
			if (ok) {
				return countOf(arr(data.results).length, 'result', 'results');
			}
			return arr(data.results).length > 0 ? countOf(errors.length, 'error', 'errors') : firstError;
		case 'run':
			if (ok) {
				return countOf(arr(data.outputs).length, 'output', 'outputs');
			}
			return typeof data.exit === 'number' && errors.length > 0 ? countOf(errors.length, 'error', 'errors') : firstError;
		case 'test':
			if (ok) {
				return 'tests passed';
			}
			return typeof data.failed === 'number' && data.failed > 0 ? `${data.failed} failed` : firstError;
		case 'hash':
			if (typeof data.ready === 'boolean') {
				return data.ready ? 'ready' : 'not ready';
			}
			return ok ? countOf(arr(data.hashes).length, 'hash', 'hashes') : firstError;
	}
}
