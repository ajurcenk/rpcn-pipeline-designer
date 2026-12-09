// RedpandaConnect adapter: the lint/run argument builder bound to VS Code's settings (AD-9). Lint
// (AD-12) and Run (AD-13) get their `{ command, args, env }` here, so they pass identical
// `--resources` and `--env-file` arguments; the Bloblang test run and live parse (AD-21) build theirs
// in `bloblangRunner.ts` from the same settings (`commandSettings`). Resource files come from the
// `redpandaConnect.resourceFiles` setting, then (story 71) the pipeline's own `<name>.resources.yaml`
// (`.resources.yml` for a `.yml` pipeline) beside it, when that exists (`pipelineArgsEnvironment`:
// lint, Run, the unset-variable checks and Deploy; never the Bloblang test run or the license check).
// The command lines themselves are built in `commandLine.ts` (no `vscode`), the flags in
// `src/core/args`; this module reads and resolves the settings. It spawns nothing and never checks
// whether the setting's resource or env files exist (lint and run report missing files); only the
// pipeline's own file is added when it exists. Run a result as
// `runProcess([command], args, …, { env })`. The two settings are `resource`-scoped (ticket 4): each
// is read for the config the command is for, and a relative value its own workspace folder's
// settings define resolves against that folder; a workspace or user value against the first one.
// `redpandaConnect.env` (ticket 29, also `resource`-scoped; VS Code merges its levels by key) becomes
// an env file written by `envSetting.ts`, passed after `envFile`'s, so its variables win. The
// secrets `redpandaConnect.secretEnv` declares (ticket 30) are added to the child's process
// environment only (`secretEnv.ts`), from the values loaded for the config's folder.

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as vscode from 'vscode';
import { buildLintArgs, buildRunArgs, buildTestArgs, escapeGlob } from '../../core/args';
import { BinaryState, firstWorkspaceFolderPath, resolveSettingPath } from './binary';
import { HomeOf, userHomeLookup } from './userHome';
import {
	type ArgsFailure, type ArgsFiles, type ArgsResult, buildCommandLine, type CommandLine, type CommandSettings,
	describeArgsFailure, ENV_FILE_SETTING, ENV_SETTING, type EnvFileResult, RESOURCE_FILES_SETTING,
} from './commandLine';
import { activeEnvSettingFiles, encodeEnvFile, type EnvSettingFiles, validateEnvSetting } from './envSetting';
import { expandResourceEntry } from './resourceGlob';
import { activeSecretValues, type SecretValues, WINDOW_SCOPE } from './secretEnv';

export type { ArgsFailure, ArgsFiles, ArgsResult, CommandLine, EnvFileResult };
export { describeArgsFailure, ENV_FILE_SETTING, ENV_SETTING, RESOURCE_FILES_SETTING };

/** Everything the builder reads from the outside world, as plain values. */
export interface ArgsEnvironment {
	/** Raw `redpandaConnect.resourceFiles` value (may be malformed user input). */
	readonly resourceFilesSetting: unknown;
	/** Raw `redpandaConnect.envFile` value (may be malformed user input). */
	readonly envFileSetting: unknown;
	readonly homeDir: string;
	/** Other users' homes, for `~user` (story 2); `undefined` (Windows): `~` only. */
	readonly homeOf?: HomeOf;
	/** File-system path of the first workspace folder, if any. */
	readonly workspaceFolder: string | undefined;
	/** Per setting, the folder a value its folder's settings define resolves against (ticket 4); else `workspaceFolder`. */
	readonly settingFolders?: { readonly resourceFiles?: string; readonly envFile?: string };
	/** The environment children inherit; `NO_COLOR=1` is added on top. */
	readonly processEnv: NodeJS.ProcessEnv;
	/** Raw `redpandaConnect.env` value, merged across levels (ticket 29; may be malformed user input). */
	readonly envSetting?: unknown;
	/** Where its env file is written (`<globalStorage>/env-setting`); without it, a non-empty setting fails. */
	readonly envSettingFiles?: EnvSettingFiles;
	/** Raw `redpandaConnect.secretEnv` value (ticket 30; may be malformed user input). */
	readonly secretEnvSetting?: unknown;
	/** Whose secrets: the config's folder URI string (or `WINDOW_SCOPE`) and how a log line names it. */
	readonly secretScope?: { readonly scope: string; readonly label: string };
	/** The loaded secret values; without them (or `secretScope`), no secret is added. */
	readonly secretValues?: SecretValues;
	/**
	 * Story 71: the absolute path of the pipeline's own resources file (`ownResourceFileOf`), passed
	 * after the setting's files unless one of them already names it; absent, none.
	 */
	readonly ownResourceFile?: string;
}

export interface ArgsRequest {
	/** Absolute target config paths. Lint: at least one. Run: exactly one. */
	readonly targets: readonly string[];
	/** Run only (AD-25): the 127.0.0.1 port the run serves its metrics on; absent, the HTTP server is off. */
	readonly httpPort?: number;
}

/** Builds the `lint` command line (the settings of its first target's folder, ticket 4). Never throws. */
export function buildLintCommand(state: BinaryState, request: ArgsRequest, env: ArgsEnvironment = pipelineArgsEnvironment(targetUri(request))): ArgsResult {
	return buildCommandLine(buildLintArgs, state, request.targets, commandSettings(() => env));
}

/** Builds the `run` command line (the settings of its target's folder, ticket 4). Never throws. */
export function buildRunCommand(state: BinaryState, request: ArgsRequest, env: ArgsEnvironment = pipelineArgsEnvironment(targetUri(request))): ArgsResult {
	const httpPort = request.httpPort;
	const argv = httpPort === undefined ? buildRunArgs : (input: Parameters<typeof buildRunArgs>[0]) => buildRunArgs({ ...input, httpPort });
	return buildCommandLine(argv, state, request.targets, commandSettings(() => env));
}

/**
 * Epic 9: the `test` command line of one pipeline (`targets`: exactly one), with lint's and Run's
 * `--resources` (the setting's, then the pipeline's own `<name>.resources.yaml`, story 71) and `--env-file`s,
 * read for the pipeline's folder (ticket 4). Never throws.
 */
export function buildTestCommand(state: BinaryState, request: ArgsRequest, env: ArgsEnvironment = pipelineArgsEnvironment(targetUri(request))): ArgsResult {
	return buildCommandLine(buildTestArgs, state, request.targets, commandSettings(() => env));
}

/** The first target as a URI, for reading its folder's settings; none for a relative one (reported as such). */
function targetUri(request: ArgsRequest): vscode.Uri | undefined {
	const first = request.targets[0];
	return first !== undefined && path.isAbsolute(first) ? vscode.Uri.file(first) : undefined;
}

/**
 * The settings as `commandLine.ts` reads them, from the environment `env` gives (called on each
 * read, so with `defaultArgsEnvironment` a read happens only when a builder needs it).
 */
export function commandSettings(env: () => ArgsEnvironment = defaultArgsEnvironment): CommandSettings {
	return {
		files: () => resolveArgsFiles(env()),
		envFile: () => resolveEnvFile(env()),
		settingEnvFile: () => resolveSettingEnvFile(env()),
		processEnv: () => processEnvOf(env()),
	};
}

/**
 * The children's environment: `processEnv` plus the declared secrets (ticket 30) that have a value
 * for the config's folder (one `redpandaConnect.env` or the env file also sets still goes: their
 * `--env-file` wins in the binary). With none, `processEnv` itself. Never throws.
 */
function processEnvOf(env: ArgsEnvironment): NodeJS.ProcessEnv {
	const values = env.secretValues;
	if (!values || !env.secretScope) {
		return env.processEnv;
	}
	const envFile = resolveEnvFile(env);
	const secrets = values.environment({
		scope: env.secretScope.scope,
		scopeLabel: env.secretScope.label,
		declared: env.secretEnvSetting,
		envSettingNames: new Set(validateEnvSetting(env.envSetting).variables.map(([name]) => name)),
		envFile: envFile.kind === 'ok' ? envFile.path : undefined,
	});
	return Object.keys(secrets).length === 0 ? env.processEnv : { ...env.processEnv, ...secrets };
}

/**
 * Reads the two settings for `resource` (the config a command is for; ticket 4), home dir,
 * workspace folder and `process.env`. Without `resource`, the window's values.
 */
export function defaultArgsEnvironment(resource?: vscode.Uri): ArgsEnvironment {
	const config = vscode.workspace.getConfiguration('redpandaConnect', resource);
	const folder = resource ? vscode.workspace.getWorkspaceFolder(resource) : undefined;
	const folderPath = folder?.uri.scheme === 'file' ? folder.uri.fsPath : undefined;
	return {
		resourceFilesSetting: config.get<unknown>('resourceFiles', []),
		envFileSetting: config.get<unknown>('envFile', ''),
		homeDir: os.homedir(),
		homeOf: userHomeLookup(),
		workspaceFolder: firstWorkspaceFolderPath(),
		settingFolders: {
			resourceFiles: definingFolder(config.inspect('resourceFiles'), folderPath),
			envFile: definingFolder(config.inspect('envFile'), folderPath),
		},
		processEnv: process.env,
		envSetting: config.get<unknown>('env', {}),
		envSettingFiles: activeEnvSettingFiles(),
		secretEnvSetting: config.get<unknown>('secretEnv', []),
		secretScope: folder
			? { scope: folder.uri.toString(), label: `folder "${folder.name}"` }
			: { scope: WINDOW_SCOPE, label: 'this window' },
		secretValues: activeSecretValues(),
	};
}

/**
 * Story 71: `defaultArgsEnvironment(resource)` plus the pipeline's own resources file beside it
 * (`ownResourceFileOf`), for lint, Run, the unset-variable checks and Deploy. Without a `file:`
 * `resource`, exactly `defaultArgsEnvironment`'s.
 */
export function pipelineArgsEnvironment(resource?: vscode.Uri): ArgsEnvironment {
	const env = defaultArgsEnvironment(resource);
	const own = resource?.scheme === 'file' ? ownResourceFileOf(resource.fsPath) : undefined;
	return own === undefined ? env : { ...env, ownResourceFile: own };
}

/** A regular file (not a directory) at `file`; false on any error. */
function isRegularFile(file: string): boolean {
	try {
		return fs.statSync(file).isFile();
	} catch {
		return false;
	}
}

const OWN_RESOURCE_SUFFIX = /\.resources\.ya?ml$/;

/**
 * Story 71: the resources file of the pipeline at `fsPath` (absolute): `<dir>/<name>.resources.yaml`
 * for `<dir>/<name>.yaml`, `.resources.yml` for a `.yml`, when `exists` says it does (default: a regular file). None for a
 * relative path, any other extension, or a file that is itself `*.resources.yaml`/`.yml`. Never throws.
 */
export function ownResourceFileOf(fsPath: string, exists: (file: string) => boolean = isRegularFile): string | undefined {
	if (!path.isAbsolute(fsPath)) {
		return undefined;
	}
	const base = path.basename(fsPath);
	const ext = path.extname(base);
	if ((ext !== '.yaml' && ext !== '.yml') || base.length === ext.length || OWN_RESOURCE_SUFFIX.test(base)) {
		return undefined;
	}
	const own = path.join(path.dirname(fsPath), `${base.slice(0, -ext.length)}.resources${ext}`);
	try {
		return exists(own) ? path.normalize(own) : undefined;
	} catch {
		return undefined;
	}
}

/**
 * The folder a setting's value resolves against (ticket 4): `folderPath` (the config's own folder)
 * when that folder's settings define the value; `undefined` (the first folder) for a workspace or user value.
 */
export function definingFolder(inspected: { readonly workspaceFolderValue?: unknown } | undefined, folderPath: string | undefined): string | undefined {
	return folderPath !== undefined && inspected?.workspaceFolderValue !== undefined ? folderPath : undefined;
}

type FileSetting = { readonly kind: 'path'; readonly path: string } | { readonly kind: 'relativeWithoutWorkspace' };

/**
 * The `binaryPath` path rules for a file setting: `~` expands, a relative path (including a bare
 * name such as `.env`, which for files is never a PATH lookup) resolves against the workspace folder.
 */
function resolveFileSettingPath(setting: string, env: ArgsEnvironment, folder: string | undefined): FileSetting {
	const { homeDir } = env;
	const workspaceFolder = folder ?? env.workspaceFolder;
	const resolved = resolveSettingPath(setting, homeDir, workspaceFolder, env.homeOf);
	if (resolved.kind !== 'command') {
		return resolved;
	}
	return workspaceFolder
		? { kind: 'path', path: path.resolve(workspaceFolder, resolved.name) }
		: { kind: 'relativeWithoutWorkspace' };
}

/**
 * The `redpandaConnect.resourceFiles` and `redpandaConnect.envFile` settings as absolute paths
 * (resources first, so a bad resource setting is the failure reported). Never throws.
 */
function resolveArgsFiles(env: ArgsEnvironment): ArgsFiles | ArgsFailure {
	const resourceFiles = resolveResourceFiles(env);
	if (resourceFiles.kind !== 'ok') {
		return resourceFiles;
	}
	const envFile = resolveEnvFile(env);
	return envFile.kind === 'ok' ? { kind: 'ok', resourceFiles: resourceFiles.files, envFile: envFile.path } : envFile;
}

/**
 * The `redpandaConnect.resourceFiles` entries as the `--resources` paths lint and Run pass (normalized,
 * in the setting's order; globs not expanded), then (story 71) `ownResourceFile` unless an entry, or a
 * glob's match, already names it. Story 42: Deploy reads them alone, so a bad `envFile` (which a
 * deploy does not use) does not stop it. Never throws.
 */
export function resolveResourceFiles(env: ArgsEnvironment): { readonly kind: 'ok'; readonly files: readonly string[] } | ArgsFailure {
	const files: string[] = [];
	for (const raw of stringList(env.resourceFilesSetting)) {
		const resolved = resolveFileSettingPath(raw, env, env.settingFolders?.resourceFiles);
		if (resolved.kind === 'relativeWithoutWorkspace') {
			return { kind: 'unusableSetting', setting: RESOURCE_FILES_SETTING, value: raw, reason: 'relativePathWithoutWorkspace' };
		}
		files.push(path.normalize(resolved.path));
	}
	const own = ownResourceEntry(env.ownResourceFile, files);
	return { kind: 'ok', files: own === undefined ? files : [...files, own] };
}

/**
 * Story 71: the `--resources` entry for the pipeline's own file, or none when the setting's `files`
 * (each expanded as the binary expands it) already name it (case-insensitively on Windows, whose
 * `Uri.fsPath` lowercases the drive letter). The binary reads each entry as a glob, so a path holding
 * `*`, `?`, `[` (or `\` off Windows) is escaped on POSIX; on Windows (no escape) it is not added.
 * `platform` is `process.platform` (tests pass another). Never throws.
 */
export function ownResourceEntry(own: string | undefined, files: readonly string[], platform: string = process.platform): string | undefined {
	if (own === undefined) {
		return undefined;
	}
	const windows = platform === 'win32';
	const key = (file: string) => (windows ? path.normalize(file).toLowerCase() : path.normalize(file));
	const ownKey = key(own);
	const named = files.some((entry) => {
		try {
			return expandResourceEntry(entry).some((f) => key(f) === ownKey);
		} catch {
			return false;
		}
	});
	if (named) {
		return undefined;
	}
	if (!(windows ? /[*?[]/ : /[*?[\\]/).test(own)) {
		return own;
	}
	return windows ? undefined : escapeGlob(own);
}

/**
 * The `redpandaConnect.envFile` path the commands pass for a config (`resource`), resolved as they
 * resolve it; the Environment view (ticket 31) reads it for display. Never throws.
 */
export function envFileFor(resource?: vscode.Uri): EnvFileResult {
	return resolveEnvFile(defaultArgsEnvironment(resource));
}

/** The `redpandaConnect.envFile` setting as an absolute path (`undefined` when unset). Never throws. */
function resolveEnvFile(env: ArgsEnvironment): EnvFileResult {
	const envSetting = typeof env.envFileSetting === 'string' ? env.envFileSetting.trim() : '';
	if (!envSetting) {
		return { kind: 'ok', path: undefined };
	}
	const resolved = resolveFileSettingPath(envSetting, env, env.settingFolders?.envFile);
	if (resolved.kind === 'relativeWithoutWorkspace') {
		return { kind: 'unusableSetting', setting: ENV_FILE_SETTING, value: envSetting, reason: 'relativePathWithoutWorkspace' };
	}
	return { kind: 'ok', path: resolved.path };
}

/**
 * The env file of `redpandaConnect.env` (ticket 29), written now: `undefined` when the setting holds
 * no valid variable; a failure when it cannot be written (the command then does not run). Never throws.
 */
function resolveSettingEnvFile(env: ArgsEnvironment): EnvFileResult {
	const files = env.envSettingFiles;
	const { variables } = files ? files.variables(env.envSetting) : validateEnvSetting(env.envSetting);
	if (variables.length === 0) {
		return { kind: 'ok', path: undefined };
	}
	if (!files) {
		return { kind: 'envSettingUnwritable', path: undefined, reason: 'the extension has no storage folder.' };
	}
	const written = files.write(encodeEnvFile(variables));
	return written.kind === 'ok'
		? { kind: 'ok', path: written.path }
		: { kind: 'envSettingUnwritable', path: written.path, reason: written.reason };
}

/** The trimmed, non-empty strings of a `string[]` setting; anything else is ignored. */
function stringList(value: unknown): string[] {
	if (!Array.isArray(value)) {
		return [];
	}
	return value.filter((v): v is string => typeof v === 'string').map((v) => v.trim()).filter((v) => v.length > 0);
}
