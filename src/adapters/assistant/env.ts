// The agent's whole environment (AD-26, story 8.1): the SDK's `env` replaces the process environment,
// so the adapter builds it, and nothing else of the extension host's environment reaches the agent.
//   - `HOME`, `PATH`, `LANG` (from the extension host). Story 8.5: `HOME` stays the user's real home on
//     purpose: `rpk` needs its profile and its connect plugin there. Everything the agent itself writes
//     goes under the folders below, and a test with a temporary `HOME` checks that nothing lands in it;
//   - `ANTHROPIC_BASE_URL` and the key, as `ANTHROPIC_AUTH_TOKEN` (bearer, the default) or
//     `ANTHROPIC_API_KEY` (x-api-key), never both;
//   - the four model variables, all the chosen model (no background call names another);
//   - `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC`, `DISABLE_AUTOUPDATER`;
//   - story 6: `CLAUDE_CODE_DISABLE_BUNDLED_SKILLS`, so Claude Code's own skills are not offered (its
//     built-in plugins have no supported off switch and stay; the epic's Notes record it);
//   - `RPCN_BINARY`, the binary AD-9 resolved;
//   - `CLAUDE_CONFIG_DIR`, `uv`'s and the XDG folders under the extension's global storage, so the
//     agent writes nothing under the user's home;
//   - review 6: when set, the network variables a proxy or a private CA needs (`PASS_THROUGH`), as they are;
//   - story 9: `TMPDIR`, the agent's own temporary folder under the extension's storage, one per window
//     (`agentTmpDir`: `tmp/<extension host pid>`, as global storage is shared by every window), emptied as
//     that window's runs start (`resetAgentTmp`); a window that starts removes the folders of windows that
//     have gone (`removeStaleAgentTmps`). rpcn-test's dry run and fix checks write their copies there, never
//     under `/tmp` or the user's home (the host's own `TMPDIR` no longer passes through).
// Story 6: a conversation's session (its transcript) is kept under `CLAUDE_CONFIG_DIR` (`projects/<cwd>/
// <id>.jsonl`, and the folders Claude Code names after the id), found by `sessionFiles` for deletion; each
// session is recorded with the extension host's process id (`recordSession`), so a window that starts
// deletes the sessions of windows that have gone (`staleSessions`), never those of one still open.
// No `vscode` or SDK import.

import * as fs from 'fs';
import * as path from 'path';
import type { AssistantAuth } from './host';

export interface AgentEnvInput {
	readonly baseEnv: Readonly<Record<string, string | undefined>>;
	readonly baseUrl: string;
	readonly auth: AssistantAuth;
	readonly apiKey: string;
	readonly model: string;
	readonly rpcnBinary: string;
	readonly storageDir: string;
}

/** Passed through when set (either case for the proxy ones): an endpoint behind a proxy or a private CA. */
export const PASS_THROUGH = [
	'HTTPS_PROXY', 'https_proxy', 'HTTP_PROXY', 'http_proxy', 'NO_PROXY', 'no_proxy', 'NODE_EXTRA_CA_CERTS', 'SSL_CERT_FILE',
] as const;

/** The folder under global storage the agent's own files go to. */
export const AGENT_STORAGE = 'assistant';

/** The environment variable the key goes in, for `auth`. */
export function keyVariable(auth: AssistantAuth): 'ANTHROPIC_AUTH_TOKEN' | 'ANTHROPIC_API_KEY' {
	return auth === 'x-api-key' ? 'ANTHROPIC_API_KEY' : 'ANTHROPIC_AUTH_TOKEN';
}

/** The folders the agent's environment points under `storageDir` (created by the adapter before a run). */
export function agentFolders(storageDir: string, pid: number = process.pid): Readonly<Record<string, string>> {
	const root = path.join(storageDir, AGENT_STORAGE);
	return {
		CLAUDE_CONFIG_DIR: path.join(root, 'claude-config'),
		UV_CACHE_DIR: path.join(root, 'uv-cache'),
		UV_PYTHON_INSTALL_DIR: path.join(root, 'uv-python'),
		UV_TOOL_DIR: path.join(root, 'uv-tools'),
		XDG_CONFIG_HOME: path.join(root, 'xdg-config'),
		XDG_DATA_HOME: path.join(root, 'xdg-data'),
		XDG_STATE_HOME: path.join(root, 'xdg-state'),
		XDG_CACHE_HOME: path.join(root, 'xdg-cache'),
		TMPDIR: agentTmpDir(storageDir, pid),
	};
}

/** Story 9: the folder that holds each window's temporary folder. */
export function agentTmpRoot(storageDir: string): string {
	return path.join(storageDir, AGENT_STORAGE, 'tmp');
}

/** Story 9: this window's agent temporary folder (its `TMPDIR`): `tmp/<pid>`, `pid` the extension host's. */
export function agentTmpDir(storageDir: string, pid: number = process.pid): string {
	return path.join(agentTmpRoot(storageDir), String(pid));
}

/** Story 9: this window's agent temporary folder emptied and made again (as each of its runs starts); other windows' are left alone. */
export function resetAgentTmp(storageDir: string, pid: number = process.pid): void {
	const dir = agentTmpDir(storageDir, pid);
	fs.rmSync(dir, { recursive: true, force: true });
	fs.mkdirSync(dir, { recursive: true });
}

/**
 * Story 9: removes the temporary folders of windows that have gone (a `tmp/<pid>` whose process no longer
 * runs, as for the sessions; anything else in `tmp/` too); the ones it removed.
 */
export function removeStaleAgentTmps(storageDir: string, alive: (pid: number) => boolean = processAlive): string[] {
	const root = agentTmpRoot(storageDir);
	const out: string[] = [];
	for (const e of entries(root)) {
		const pid = /^\d+$/.test(e.name) ? Number(e.name) : NaN;
		if (e.isDirectory() && !e.isSymbolicLink() && alive(pid)) {
			continue;
		}
		try {
			fs.rmSync(path.join(root, e.name), { recursive: true, force: true });
			out.push(e.name);
		} catch {
			// left for the next window start
		}
	}
	return out.sort();
}

/** The agent's environment: only these variables, nothing else from `baseEnv`. */
export function buildAgentEnv(input: AgentEnvInput): Record<string, string> {
	const passed: Record<string, string> = {};
	for (const name of PASS_THROUGH) {
		const value = input.baseEnv[name];
		if (value) {
			passed[name] = value;
		}
	}
	return {
		...passed,
		HOME: input.baseEnv.HOME ?? '',
		PATH: input.baseEnv.PATH ?? '',
		LANG: input.baseEnv.LANG || 'C.UTF-8',
		ANTHROPIC_BASE_URL: input.baseUrl,
		[keyVariable(input.auth)]: input.apiKey,
		ANTHROPIC_DEFAULT_HAIKU_MODEL: input.model,
		ANTHROPIC_DEFAULT_SONNET_MODEL: input.model,
		ANTHROPIC_DEFAULT_OPUS_MODEL: input.model,
		ANTHROPIC_SMALL_FAST_MODEL: input.model,
		CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
		CLAUDE_CODE_DISABLE_BUNDLED_SKILLS: '1',
		DISABLE_AUTOUPDATER: '1',
		RPCN_BINARY: input.rpcnBinary,
		...agentFolders(input.storageDir),
		NO_COLOR: '1',
	};
}

/** Story 6: a session id as Claude Code makes them (a UUID); anything else names no files. */
export function isSessionId(id: string): boolean {
	return /^[A-Za-z0-9][A-Za-z0-9-]{7,99}$/.test(id);
}

/** The entries of `dir` (none when it cannot be read). */
function entries(dir: string): fs.Dirent[] {
	try {
		return fs.readdirSync(dir, { withFileTypes: true });
	} catch {
		return [];
	}
}

/**
 * Story 6: the session's files under the agent's `CLAUDE_CONFIG_DIR`: its transcript and folder in every
 * project (`projects/<cwd>/<id>*`), and any entry named after it one level down in Claude Code's other
 * folders (`todos/<id>-…`, `session-env/<id>`, …). An id that is no session id: none.
 */
export function sessionFiles(storageDir: string, sessionId: string): string[] {
	if (!isSessionId(sessionId)) {
		return [];
	}
	const config = agentFolders(storageDir).CLAUDE_CONFIG_DIR;
	const out: string[] = [];
	for (const top of entries(config)) {
		if (!top.isDirectory() || top.isSymbolicLink()) {
			continue;
		}
		const dir = path.join(config, top.name);
		const dirs = top.name === 'projects' ? entries(dir).filter((e) => e.isDirectory() && !e.isSymbolicLink()).map((e) => path.join(dir, e.name)) : [dir];
		for (const d of dirs) {
			for (const e of entries(d)) {
				if (e.name.startsWith(sessionId)) {
					out.push(path.join(d, e.name));
				}
			}
		}
	}
	return out.sort();
}

/** Story 6: the folder the sessions' owner records go in (`<id>.pid`, holding the extension host's process id). */
export function sessionRecords(storageDir: string): string {
	return path.join(storageDir, AGENT_STORAGE, 'sessions');
}

/** Story 6: records that the process `pid` (this window's extension host) owns the session. */
export function recordSession(storageDir: string, sessionId: string, pid: number): void {
	if (!isSessionId(sessionId)) {
		return;
	}
	const dir = sessionRecords(storageDir);
	fs.mkdirSync(dir, { recursive: true });
	fs.writeFileSync(path.join(dir, `${sessionId}.pid`), String(pid));
}

/**
 * Story 6: deletes the session's files and its record; the paths it could not delete. `keepRecord`: the
 * record stays (a window closing while its agent may still write: the next window start's `staleSessions`
 * removes whatever is written later).
 */
export function deleteSession(storageDir: string, sessionId: string, keepRecord = false): string[] {
	const failed: string[] = [];
	const record = isSessionId(sessionId) && !keepRecord ? [path.join(sessionRecords(storageDir), `${sessionId}.pid`)] : [];
	for (const file of [...sessionFiles(storageDir, sessionId), ...record]) {
		try {
			fs.rmSync(file, { recursive: true, force: true });
		} catch {
			failed.push(file);
		}
	}
	return failed;
}

/** Story 6: whether a process runs (`kill(pid, 0)`; a process of another user counts as running). */
export function processAlive(pid: number): boolean {
	if (!Number.isInteger(pid) || pid <= 0) {
		return false;
	}
	try {
		process.kill(pid, 0);
		return true;
	} catch (err) {
		return (err as NodeJS.ErrnoException).code === 'EPERM';
	}
}

/** Story 6: a session record this old is stale whatever its process id (the id may have been reused). */
export const SESSION_RECORD_MAX_AGE_MS = 24 * 60 * 60_000;

/**
 * Story 6: the recorded sessions whose window has gone: its process no longer runs, its record is
 * unreadable, or the record is older than `SESSION_RECORD_MAX_AGE_MS`.
 */
export function staleSessions(storageDir: string, alive: (pid: number) => boolean = processAlive, now: number = Date.now()): string[] {
	const out: string[] = [];
	for (const e of entries(sessionRecords(storageDir))) {
		const m = /^(.*)\.pid$/.exec(e.name);
		if (!e.isFile() || !m || !isSessionId(m[1])) {
			continue;
		}
		let pid = NaN;
		let old = false;
		try {
			const file = path.join(sessionRecords(storageDir), e.name);
			old = now - fs.statSync(file).mtimeMs > SESSION_RECORD_MAX_AGE_MS;
			pid = Number(fs.readFileSync(file, 'utf8').trim());
		} catch {
			// unreadable: stale
		}
		if (old || !alive(pid)) {
			out.push(m[1]);
		}
	}
	return out.sort();
}
