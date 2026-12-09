// RedpandaConnect adapter (epic 9, story 1; AD-9, AD-27): runs `rpk connect test` on one pipeline. Builds
// the command line with the shared builder (`buildTestCommand`: resources as story 71, env files,
// `NO_COLOR=1`), spawns it on the streaming spawn site (so a cancel kills it) in the working directory
// the caller passes (bug 67), with a timeout, and returns its whole output. Reading the output is
// `src/core/testOutput`; the Testing view is `src/adapters/tests`. No `vscode` import beyond the builder's.

import * as path from 'path';
import { type ArgsEnvironment, buildTestCommand, describeArgsFailure } from './args';
import type { BinaryState } from './binary';
import { runStreaming, type SpawnOptions, type StreamingChild, type StreamingHandlers } from './process';

/** A run that has printed nothing conclusive by then is stopped. */
export const UNIT_TEST_TIMEOUT_MS = 120_000;
/** How long a cancelled or timed-out run gets after SIGINT before SIGKILL. */
export const UNIT_TEST_STOP_GRACE_MS = 1_000;

export type UnitTestRun =
	/** The binary ran and exited: its stdout and stderr, in arrival order. */
	| { readonly kind: 'exited'; readonly exitCode: number | null; readonly output: string }
	/** It could not run: the reason, as a sentence. */
	| { readonly kind: 'failed'; readonly reason: string }
	/** It ran longer than the timeout and was stopped. */
	| { readonly kind: 'timeout'; readonly timeoutMs: number; readonly output: string }
	/** The caller cancelled it; the process was stopped. */
	| { readonly kind: 'cancelled'; readonly output: string };

export interface UnitTestDependencies {
	/** The binary's working directory (bug 67). Unset: inherited. */
	readonly cwd?: string;
	readonly argsEnvironment?: ArgsEnvironment;
	readonly timeoutMs?: number;
	/** Called with each output chunk as it arrives. */
	readonly onOutput?: (chunk: string) => void;
	/** Registers the caller's cancel; the returned function unregisters it. */
	readonly onCancel?: (cancel: () => void) => () => void;
	/** The spawn site (a test seam). */
	readonly spawn?: (invocation: readonly string[], args: readonly string[], handlers: StreamingHandlers, options: SpawnOptions) => StreamingChild;
}

/** Runs the unit tests of the pipeline at `pipeline` (absolute). Never throws or rejects. */
export async function runUnitTests(state: BinaryState, pipeline: string, deps: UnitTestDependencies = {}): Promise<UnitTestRun> {
	if (state.kind !== 'ok') {
		return { kind: 'failed', reason: 'No usable Redpanda Connect binary.' };
	}
	let built;
	try {
		built = buildTestCommand(state, { targets: [pipeline] }, deps.argsEnvironment);
	} catch (err) {
		return { kind: 'failed', reason: String(err) };
	}
	if (built.kind !== 'ok') {
		return { kind: 'failed', reason: describeArgsFailure(built) };
	}
	let output = '';
	const take = (chunk: string) => {
		output += chunk;
		try {
			deps.onOutput?.(chunk);
		} catch {
			// A consumer bug must not stop the run.
		}
	};
	const child = (deps.spawn ?? runStreaming)([built.command], built.args, { onStdout: take, onStderr: take },
		{ env: built.env, ...(deps.cwd !== undefined ? { cwd: deps.cwd } : {}) });
	let ended: 'cancelled' | 'timeout' | undefined;
	const stop = (why: 'cancelled' | 'timeout') => {
		if (!ended) {
			ended = why;
			void child.stop(UNIT_TEST_STOP_GRACE_MS);
		}
	};
	const timeoutMs = deps.timeoutMs ?? UNIT_TEST_TIMEOUT_MS;
	const timer = setTimeout(() => stop('timeout'), timeoutMs);
	const unregister = deps.onCancel?.(() => stop('cancelled'));
	const exit = await child.exited;
	clearTimeout(timer);
	unregister?.();
	if (ended === 'cancelled') {
		return { kind: 'cancelled', output };
	}
	if (ended === 'timeout') {
		return { kind: 'timeout', timeoutMs, output };
	}
	switch (exit.kind) {
		case 'notFound':
			return { kind: 'failed', reason: `The Redpanda Connect binary was not found (${path.basename(built.command)}).` };
		case 'spawnError':
			return { kind: 'failed', reason: `Could not start Redpanda Connect: ${exit.message}` };
		case 'exited':
			return { kind: 'exited', exitCode: exit.exitCode, output };
	}
}
