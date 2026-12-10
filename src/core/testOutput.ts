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
//
// Story 9.3: a failure's condition as an expected/actual pair (`failureDiff`, read from the coloured detail
// lines: yellow `<actual> => <expected>` a changed value, green a line only in expected, red a line only in
// actual; `expected:`/`received:` for `content_equals` and `metadata_equals`), and the run errors classified
// (`classifyRunError`: a test file that does not parse, a mock for a label that is gone, a case that could not
// start, a missing resource) with what to do. Probed 2026-12-10 on 4.100.0 and 4.112.0 (the same text).

import * as path from 'path';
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
	/** Its detail lines, trailing blank lines dropped (ANSI codes stripped). */
	readonly message: string;
	/** The same lines as printed (ANSI codes kept), for `failureDiff`. */
	readonly raw: string;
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
	let rawDetail: string[] = [];
	let pending: string[] = [];
	let prevBlank = true;

	const closeCase = () => {
		if (current) {
			while (detail.length > 0 && !detail[detail.length - 1].trim()) {
				detail.pop();
				rawDetail.pop();
			}
			failures.push({ ...current, message: detail.join('\n'), raw: rawDetail.join('\n') });
		}
		current = undefined;
		detail = [];
		rawDetail = [];
	};
	const named = (target: string) => {
		if (pending.length > 0) {
			verbose.set(target, [...(verbose.get(target) ?? []), ...pending]);
			pending = [];
		}
	};

	for (const printed of raw.split(/\r?\n/)) {
		const line = stripAnsi(printed).trimEnd();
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
			rawDetail.push(printed.trimEnd());
		}
		prevBlank = blank;
	}
	closeCase();
	return { targets, verbose, failures, initErrors, obtainErrors, noTests };
}

/** What became of one case. */
export type CaseOutcome =
	| { readonly kind: 'passed' }
	/** `message`: its detail lines; `diff`: its condition's expected and actual values, when the binary gives both. */
	| { readonly kind: 'failed'; readonly message: string; readonly diff?: FailureDiff }
	| { readonly kind: 'errored'; readonly message: string }
	/** The binary did not run it (a verbose run that did not name it; `message`: another case could not start). */
	| { readonly kind: 'skipped'; readonly message?: string };

/** One pipeline's run, read: the outcome of each case (in `cases` order), or of the whole run. */
export type PipelineOutcome =
	/** `error`: the run error that left one case errored and the others skipped (a case that could not start). */
	| { readonly kind: 'cases'; readonly outcomes: readonly CaseOutcome[]; readonly error?: RunError }
	/**
	 * Not a case's result (the pipeline does not load, no pipeline, nothing recognisable): every case errored.
	 * `error`: the `Failed to execute test target` / `Failed to obtain test targets` error, classified.
	 */
	| { readonly kind: 'errored'; readonly message: string; readonly error?: RunError };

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
		const error = classifyRunError(init, 'init');
		const failing = error.caseIndex !== undefined && (error.kind === 'staleMock' || error.kind === 'caseStart') ? cases[error.caseIndex] : undefined;
		if (failing) {
			const skipped = `Not run: case ${failing.name || '(no name)'} could not start.`;
			return {
				kind: 'cases',
				error,
				outcomes: cases.map((c): CaseOutcome => (c === failing ? { kind: 'errored', message: runErrorText(error, target) } : { kind: 'skipped', message: skipped })),
			};
		}
		return { kind: 'errored', message: runErrorText(error, target), error };
	}
	if (output.obtainErrors.length > 0) {
		const errors = output.obtainErrors.map((m) => classifyRunError(m, 'obtain'));
		return { kind: 'errored', message: errors.map((e) => runErrorText(e, target)).join('\n'), error: errors[0] };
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
			const diff = failureDiff(failure.raw);
			return { kind: 'failed', message: failure.message || `${failure.name} failed.`, ...(diff ? { diff } : {}) };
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

// --- story 9.3: the condition diff ----------------------------------------------------------------

/** A failure's condition as two texts for a diff, and its lines without the values the diff shows. */
export interface FailureDiff {
	/** The detail lines (ANSI stripped) without the JSON bodies and `expected:`/`received:` values. */
	readonly summary: string;
	readonly expected: string;
	readonly actual: string;
}

const CONDITION = /^batch \d+ message \d+: (\S+): /;
const JSON_CONDITION = /^batch \d+ message \d+: json_(?:equals|contains): /;
/** `  expected: <value>` / `  received: <value>` (an empty value is stored trimmed: `  expected:`). */
const EXPECTED_LINE = /^ {2}expected:(?: |$)/;
const RECEIVED_LINE = /^ {2}received:(?: |$)/;
const valueOf = (line: string, key: RegExp) => line.replace(key, '');

/**
 * The expected and actual values of `raw`'s conditions (a failure's detail lines as printed, ANSI codes kept):
 * each `json_equals`/`json_contains` JSON body (a yellow `<actual> => <expected>` is a changed value, a green
 * line is only in expected, a red line only in actual) and each `expected:`/`received:` pair (`content_equals`,
 * `metadata_equals`; a value may run on several lines). With several, each side is the conditions' lines and
 * values in turn. None when no condition gives both (`bloblang`, a message count, JSON that does not parse).
 */
export function failureDiff(raw: string): FailureDiff | undefined {
	const lines = raw.split('\n');
	const plain = lines.map((l) => stripAnsi(l));
	const summary: string[] = [];
	const blocks: { head: string; expected: string; actual: string }[] = [];
	let i = 0;
	while (i < lines.length) {
		const head = plain[i];
		if (JSON_CONDITION.test(head) && (plain[i + 1] === '{' || plain[i + 1] === '[')) {
			const close = plain[i + 1] === '{' ? '}' : ']';
			const end = plain.findIndex((l, k) => k > i + 1 && l === close);
			if (end > 0) {
				const sides = jsonSides(lines.slice(i + 1, end + 1));
				blocks.push({ head, ...sides });
				summary.push(head);
				i = end + 1;
				continue;
			}
		}
		if (CONDITION.test(head) && EXPECTED_LINE.test(plain[i + 1] ?? '')) {
			const received = plain.findIndex((l, k) => k > i + 1 && RECEIVED_LINE.test(l));
			if (received > 0) {
				let end = plain.findIndex((l, k) => k > received && CONDITION.test(l));
				end = end < 0 ? lines.length : end;
				blocks.push({
					head,
					expected: [valueOf(plain[i + 1], EXPECTED_LINE), ...plain.slice(i + 2, received)].join('\n'),
					actual: [valueOf(plain[received], RECEIVED_LINE), ...plain.slice(received + 1, end)].join('\n'),
				});
				summary.push(head);
				i = end;
				continue;
			}
		}
		summary.push(head);
		i++;
	}
	if (blocks.length === 0) {
		return undefined;
	}
	if (blocks.length === 1) {
		return { summary: summary.join('\n'), expected: blocks[0].expected, actual: blocks[0].actual };
	}
	return {
		summary: summary.join('\n'),
		expected: blocks.map((b) => `${b.head}\n${b.expected}`).join('\n\n'),
		actual: blocks.map((b) => `${b.head}\n${b.actual}`).join('\n\n'),
	};
}

const SGR = /\x1b\[([0-9;]*)m|\x1b\[[0-9;?]*[A-Za-z]/g;

/** A coloured JSON body as the expected and the actual text (a comma left before a closing bracket dropped). */
function jsonSides(body: readonly string[]): { expected: string; actual: string } {
	const expected: string[] = [];
	const actual: string[] = [];
	for (const line of body) {
		let exp = '';
		let act = '';
		let onlyExpected = false;
		let onlyActual = false;
		let colour = '';
		let at = 0;
		const add = (text: string) => {
			if (colour === '33') {
				const [was, now] = splitArrow(text);
				act += was;
				exp += now;
			} else if (colour === '32') {
				exp += text;
				onlyExpected ||= text.trim() !== '';
			} else if (colour === '31') {
				act += text;
				onlyActual ||= text.trim() !== '';
			} else {
				exp += text;
				act += text;
			}
		};
		for (const m of line.matchAll(SGR)) {
			add(line.slice(at, m.index));
			at = m.index + m[0].length;
			if (m[1] !== undefined) {
				const codes = m[1].split(';').filter((c) => c !== '');
				colour = codes.length === 0 ? '' : codes.reduce((c, code) => (code === '0' ? '' : ['31', '32', '33'].includes(code) ? code : c), colour);
			}
		}
		add(line.slice(at));
		if (!onlyActual) {
			expected.push(exp);
		}
		if (!onlyExpected) {
			actual.push(act);
		}
	}
	return { expected: dropDanglingCommas(expected).join('\n'), actual: dropDanglingCommas(actual).join('\n') };
}

/** `<actual> => <expected>`, split at the first ` => ` outside a JSON string; both sides `text` when none. */
function splitArrow(text: string): [string, string] {
	let inString = false;
	for (let k = 0; k < text.length; k++) {
		const ch = text[k];
		if (inString) {
			if (ch === '\\') {
				k++;
			} else if (ch === '"') {
				inString = false;
			}
		} else if (ch === '"') {
			inString = true;
		} else if (text.startsWith(' => ', k)) {
			return [text.slice(0, k), text.slice(k + 4)];
		}
	}
	return [text, text];
}

function dropDanglingCommas(lines: string[]): string[] {
	return lines.map((l, k) => {
		const next = lines.slice(k + 1).find((n) => n.trim() !== '')?.trim() ?? '';
		return l.endsWith(',') && (next.startsWith('}') || next.startsWith(']')) ? l.slice(0, -1) : l;
	});
}

// --- story 9.3: run errors ------------------------------------------------------------------------

/** What a `Failed to execute test target` / `Failed to obtain test targets` error is. */
export type RunErrorKind =
	/** The test file does not parse (`yaml: line N`). */
	| 'parse'
	/** A case's mock names a label the pipeline does not have. */
	| 'staleMock'
	/** A case could not start for another reason. */
	| 'caseStart'
	/** A resource the pipeline uses is missing, or its resources file is. */
	| 'missingResource'
	| 'other';

export interface RunError {
	readonly kind: RunErrorKind;
	/** Which line printed it. */
	readonly source: 'init' | 'obtain';
	/** What went wrong: the message without `test case N failed: ` (and, for `parse`, the file it names). */
	readonly reason: string;
	/** The 1-based `yaml: line N` it names, when any. */
	readonly line?: number;
	/** The 0-based `test case N` it names, when any. */
	readonly caseIndex?: number;
}

const CASE_FAILED = /^test case (\d+) failed: ([\s\S]*)$/;
const MISSING_RESOURCE = /failed to parse resources config file|\b\w+ resource '[^']*' was not found/;
const STALE_MOCK = /mock for label '[^']*' could not be applied/;
const TEST_DEFINITION = /^failed to parse test definition from '.*?': ([\s\S]*)$/;
const YAML_LINE = /\byaml: line (\d+)\b/;

/** Classifies the message of a `Failed to execute test target` (`init`) or `Failed to obtain test targets` (`obtain`) line. */
export function classifyRunError(message: string, source: 'init' | 'obtain'): RunError {
	const kase = CASE_FAILED.exec(message);
	const reason = kase ? kase[2] : message;
	const caseIndex = kase ? Number(kase[1]) : undefined;
	const yamlLine = YAML_LINE.exec(reason);
	const line = yamlLine ? Number(yamlLine[1]) : undefined;
	const withCase = caseIndex === undefined ? {} : { caseIndex };
	if (MISSING_RESOURCE.test(reason)) {
		return { kind: 'missingResource', source, reason, ...withCase };
	}
	if (kase) {
		return { kind: STALE_MOCK.test(reason) ? 'staleMock' : 'caseStart', source, reason, caseIndex: Number(kase[1]) };
	}
	const definition = TEST_DEFINITION.exec(reason);
	if (source === 'obtain' && (definition || line !== undefined)) {
		return { kind: 'parse', source, reason: definition ? definition[1] : reason, ...(line === undefined ? {} : { line }) };
	}
	return { kind: 'other', source, reason, ...(line === undefined ? {} : { line }) };
}

/** What a case shows for `error` in the run of the pipeline at `pipeline`: what went wrong and what to do. */
export function runErrorText(error: RunError, pipeline: string): string {
	switch (error.kind) {
		case 'parse':
			return `The test file does not parse: ${error.reason}`;
		case 'staleMock':
			return `${error.reason}\nMock a label the pipeline has, or remove the mock.`;
		case 'missingResource': {
			const ext = path.extname(pipeline) === '.yml' ? '.yml' : '.yaml';
			const own = `${path.basename(pipeline, path.extname(pipeline))}.resources${ext}`;
			return `${error.reason}\nAdd the resource, or pass its file (redpandaConnect.resourceFiles, or \`${own}\`).`;
		}
		case 'caseStart':
		case 'other':
			return error.reason;
	}
}
