// Pure parsing of `rpk connect test --verbose` text output (epic 9, story 1; AD-27), ported from
// rpcn-test's `parse_test_output` (`assets/rpcn-skills/skills/rpcn-test/scripts/rpcn_check.py`), and the
// outcome of each case of one pipeline's run. Probed 2026-12-08 on 4.100.0 and 4.112.0 (same text, all on
// stdout; colour codes survive `NO_COLOR=1`):
//
//     - <case>                                  per case, before its target's result (`--verbose`)
//   Test '<f>' succeeded|failed
//   Failed to execute test target '<f>': …      (a missing resource, a mock for a label that is gone, lint)
//   Failed to obtain test targets: …            (no pipeline, a test file that does not parse)
//   No tests were found
//
//   Failures:
//
//   --- <f> ---
//
//   <case> [line N]:
//   <detail lines>
//
// `<f>` is the target as given. `rpk connect test` consumes `--verbose`, so through rpk no case is named:
// then a target that succeeded passed every case and one that failed every case but its failures. No `vscode`.

import type { TestCase } from './testCases';

const ANSI = /\x1b\[[0-9;?]*[A-Za-z]/g;
const RESULT = /^Test '(.+)' (failed|succeeded)$/;
const INIT = /^Failed to execute test target '(.+?)': (.*)$/;
const OBTAIN = /^Failed to obtain test targets: (.*)$/;
const SECTION = /^--- (.+) ---$/;
const CASE = /^(\S.*?)(?: \[line (\d+)\])?:$/;
const VERBOSE = /^ {2}- (.*)$/;
const NO_TESTS = 'No tests were found';

/** `text` without ANSI colour codes. */
export function stripAnsi(text: string): string {
	return text.replace(ANSI, '');
}

/** One failing case of the `Failures:` block. */
export interface TestFailure {
	/** The target of its `--- <f> ---` section. */
	readonly target: string;
	readonly name: string;
	/** Its `[line N]` (1-based, in the file that holds it); none when not printed. */
	readonly line: number | undefined;
	/** Its detail lines, trailing blank lines dropped. */
	readonly message: string;
}

export interface TestOutput {
	/** Each target's result: `true` succeeded, `false` failed. */
	readonly targets: ReadonlyMap<string, boolean>;
	/** Each target's case names `--verbose` listed before its result. */
	readonly verbose: ReadonlyMap<string, readonly string[]>;
	readonly failures: readonly TestFailure[];
	/** `Failed to execute test target '<f>': <message>`, by target. */
	readonly initErrors: ReadonlyMap<string, string>;
	/** `Failed to obtain test targets: <message>`: the messages. */
	readonly obtainErrors: readonly string[];
	readonly noTests: boolean;
}

/** Parses one stream of `rpk connect test` output (ANSI codes are stripped here). Never throws. */
export function parseTestOutput(raw: string): TestOutput {
	const targets = new Map<string, boolean>();
	const verbose = new Map<string, string[]>();
	const failures: TestFailure[] = [];
	const initErrors = new Map<string, string>();
	const obtainErrors: string[] = [];
	let noTests = false;
	let section: string | undefined;
	let current: { target: string; name: string; line: number | undefined } | undefined;
	let detail: string[] = [];
	let pending: string[] = [];
	let prevBlank = true;

	const closeCase = () => {
		if (current) {
			while (detail.length > 0 && !detail[detail.length - 1].trim()) {
				detail.pop();
			}
			failures.push({ ...current, message: detail.join('\n') });
		}
		current = undefined;
		detail = [];
	};
	const named = (target: string) => {
		if (pending.length > 0) {
			verbose.set(target, [...(verbose.get(target) ?? []), ...pending]);
			pending = [];
		}
	};

	for (const rawLine of stripAnsi(raw).split(/\r?\n/)) {
		const line = rawLine.trimEnd();
		const blank = !line.trim();
		const result = RESULT.exec(line);
		const init = INIT.exec(line);
		const obtain = OBTAIN.exec(line);
		const sec = SECTION.exec(line);
		const kase = section !== undefined && prevBlank ? CASE.exec(line) : null;
		const listed = section === undefined ? VERBOSE.exec(line) : null;
		if (result && section === undefined) {
			named(result[1]);
			targets.set(result[1], result[2] === 'succeeded');
		} else if (init && !current) {
			named(init[1]);
			targets.set(init[1], false);
			initErrors.set(init[1], init[2]);
		} else if (obtain && !current) {
			obtainErrors.push(obtain[1]);
		} else if (line.trim() === NO_TESTS && !current) {
			noTests = true;
		} else if (listed) {
			pending.push(listed[1]);
		} else if (sec && prevBlank) {
			closeCase();
			section = sec[1];
			if (!targets.has(section)) {
				targets.set(section, false);
			}
		} else if (kase && section !== undefined) {
			closeCase();
			current = { target: section, name: kase[1], line: kase[2] ? Number(kase[2]) : undefined };
		} else if (current && (detail.length > 0 || !blank)) {
			detail.push(line);
		}
		prevBlank = blank;
	}
	closeCase();
	return { targets, verbose, failures, initErrors, obtainErrors, noTests };
}

/** What became of one case. */
export type CaseOutcome =
	| { readonly kind: 'passed' }
	| { readonly kind: 'failed'; readonly message: string }
	| { readonly kind: 'errored'; readonly message: string }
	/** The binary did not run it (a verbose run that did not name it). */
	| { readonly kind: 'skipped' };

/** One pipeline's run, read: the outcome of each case (in `cases` order), or of the whole run. */
export type PipelineOutcome =
	| { readonly kind: 'cases'; readonly outcomes: readonly CaseOutcome[] }
	/** Not a case's result (the pipeline does not load, no pipeline, nothing recognisable): every case errored. */
	| { readonly kind: 'errored'; readonly message: string };

/**
 * Reads `output` for the run of `target` (the path as given to the binary) whose `cases` are the cases it
 * runs (the test file's, else the config's own). The target's result is the line naming `target`, or
 * the only one printed. A failure is a case's by its `[line N]`, else (no line printed) by its name; a
 * case a verbose run names and no failure has passed; one it does not name was skipped; with no case
 * named (rpk), a succeeded target passed every case and a failed one every case but its failures. A
 * failed target whose failures match no case errors every case with those failures' text.
 * `fallback` describes a run with no recognisable result (its exit and last output line). Never throws.
 */
export function pipelineOutcome(output: TestOutput, target: string, cases: readonly TestCase[], fallback: string): PipelineOutcome {
	const key = targetKey(output, target);
	const init = key !== undefined ? output.initErrors.get(key) : undefined;
	if (init !== undefined) {
		return { kind: 'errored', message: init };
	}
	if (output.obtainErrors.length > 0) {
		return { kind: 'errored', message: output.obtainErrors.join('\n') };
	}
	if (key === undefined) {
		return { kind: 'errored', message: output.noTests ? `${NO_TESTS}.` : fallback };
	}
	const succeeded = output.targets.get(key) === true;
	const failures = output.failures.filter((f) => f.target === key);
	const verbose = output.verbose.get(key) ?? [];
	const used = new Set<TestFailure>();
	const outcomes = cases.map((c): CaseOutcome => {
		const failure = failures.find((f) => !used.has(f) && f.line === c.line)
			?? failures.find((f) => !used.has(f) && f.line === undefined && f.name === c.name);
		if (failure) {
			used.add(failure);
			return { kind: 'failed', message: failure.message || `${failure.name} failed.` };
		}
		if (verbose.length > 0) {
			return verbose.includes(c.name) ? { kind: 'passed' } : { kind: 'skipped' };
		}
		return { kind: 'passed' };
	});
	if (!succeeded && failures.length === 0) {
		return { kind: 'errored', message: fallback };
	}
	// A failed target none of whose failures is a listed case's (a case renamed or moved since): no case may
	// pass, so every case is errored with the failures as printed.
	if (!succeeded && used.size === 0) {
		return { kind: 'errored', message: failures.map(describeFailure).join('\n\n') };
	}
	return { kind: 'cases', outcomes };
}

/** A failure as the binary printed it: `<name> [line N]:` and its detail lines. */
function describeFailure(f: TestFailure): string {
	const head = `${f.name}${f.line === undefined ? '' : ` [line ${f.line}]`}:`;
	return f.message ? `${head}\n${f.message}` : head;
}

/** The key of `target`'s result in `output`: its own, else the only target printed. */
function targetKey(output: TestOutput, target: string): string | undefined {
	if (output.targets.has(target)) {
		return target;
	}
	return output.targets.size === 1 ? [...output.targets.keys()][0] : undefined;
}
