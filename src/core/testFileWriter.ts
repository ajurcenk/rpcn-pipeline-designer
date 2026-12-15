// The case writer (epic 9, story 5; AD-2): a new test file's text with one case, and the one insertion that
// appends a case to an existing file's top-level `tests:` sequence (story 9.6 passes a sample's case). The
// insertion matches the sequence's style (block: at its dashes' column, with the file's line ending; flow:
// `, {…}` before its `]`), gives the case a name no case of the file has (`base`, `base 2`, … as
// `freeSampleName`, never cut), leaves every other byte as it was, and is checked by parsing the result: the cases
// before it unchanged and the new last case equal to the one written. It also holds the messages New test file and
// Add as test case share (story 9.7). No `vscode`.

import { isDeepStrictEqual } from 'util';
import { isMap, isScalar, isSeq } from 'yaml';
import type { TextInsertion } from './labelEdit';
import { testCasesOf } from './testCases';
import { parseYaml, yamlString } from './yamlPath';

/** One message of a case's `input_batch`. */
export interface TestCaseMessage {
	readonly content: string;
	readonly metadata?: Readonly<Record<string, string>>;
}

/** A JSON-like value a case may hold (an output condition's `json_equals`, …). */
export type CaseValue = string | number | boolean | null | readonly CaseValue[] | { readonly [key: string]: CaseValue };

/** A case to write, as a plain object (the binary's own keys). */
export interface TestCaseValue {
	readonly name: string;
	readonly target_processors: string;
	readonly input_batch: readonly TestCaseMessage[];
	/** Per output batch, per message, its conditions (`{json_equals: …}`, `{content_equals: …}`, …). */
	readonly output_batches: readonly (readonly { readonly [condition: string]: CaseValue }[])[];
}

/** A case's keys, in the order they are written. */
export type TestCaseField = keyof TestCaseValue;
const FIELDS: readonly TestCaseField[] = ['name', 'target_processors', 'input_batch', 'output_batches'];

/** Comment lines (without `# `) written above a new file's `tests:` and above a case's keys (block style only). */
export interface TestCaseComments {
	readonly file?: readonly string[];
	readonly fields?: Partial<Record<TestCaseField, readonly string[]>>;
}

/** Why a write fails when the case would not read back (New test file, Add as test case). */
export const CASE_NOT_YAML = 'the test case could not be written as YAML';

/** New test file on a pipeline with its own top-level `tests:`. */
export function inlineTestsMessage(pipeline: string): string {
	return `${pipeline} has its test cases in the config (its own tests:). No test file was written: with one beside it, rpk connect test runs only the test file's cases and those would stop running.`;
}

/** A test file (or a pipeline's own `tests:`) write that fails. */
export function writeFailedMessage(testFile: string, reason: string): string {
	return `Could not write ${testFile}: ${reason}`;
}

/** The New test file starter case (the user, 2026-12-10): a placeholder that fails until it is filled in. */
export const PLACEHOLDER_CASE: TestCaseValue = {
	name: 'describe what this checks',
	target_processors: '/pipeline/processors',
	input_batch: [{ content: '{}' }],
	output_batches: [[{ json_equals: {} }]],
};

/** What to replace in the starter case. */
export const PLACEHOLDER_COMMENTS: TestCaseComments = {
	file: [
		'Unit tests for the pipeline beside this file, run by `rpk connect test` (the Testing view runs them).',
		'Format: https://docs.redpanda.com/redpanda-connect/configuration/unit_testing',
	],
	fields: {
		name: ['Replace the name with what this case checks.'],
		target_processors: ['The processors the input goes through: all of the pipeline\'s, or one (/pipeline/processors/0, or its label).'],
		input_batch: ['The messages sent in: replace {} with a message\'s content.'],
		output_batches: ['What each message must come out as: replace {} with the expected JSON (or use content_equals, bloblang, …).'],
	},
};

/**
 * A new test file's text: `tests:` with `testCase` (and `comments`), `\n` line endings; `undefined` when it would
 * not read back as that one case.
 */
export function newTestFileText(testCase: TestCaseValue, comments: TestCaseComments = {}): string | undefined {
	const header = (comments.file ?? []).map((line) => `# ${line}`);
	const text = [...header, 'tests:', ...caseLines(testCase, 2, comments), ''].join('\n');
	const tests = (parseYaml(text)?.docs[0]?.toJS() as { tests?: unknown } | undefined)?.tests;
	return testCasesOf(text).kind === 'cases' && isDeepStrictEqual(tests, [plain(testCase)]) ? text : undefined;
}

/** `base` as a case name not among `cases`: `base`, else `base 2`, `base 3`, … (as `freeSampleName`, never cut). */
function freeCaseName(base: string, cases: readonly { readonly name: string }[]): string {
	const names = new Set(cases.map((c) => c.name));
	let name = base;
	for (let n = 2; names.has(name); n++) {
		name = `${base} ${n}`;
	}
	return name;
}

/** `value`'s keys that hold a value (an `undefined` one is not written). */
function definedKeys(value: { readonly [key: string]: CaseValue | undefined }): string[] {
	return Object.keys(value).filter((key) => value[key] !== undefined);
}

/**
 * The insertion that appends `testCase` at the end of `text`'s top-level `tests:` sequence (the first YAML
 * document), named `testCase.name` or, when a case has that name, `<name> 2`, `<name> 3`, … `undefined` when the
 * text does not parse, has no top-level `tests:` sequence, or the result would not read back as the same cases
 * followed by this one.
 */
export function appendTestCase(text: string, testCase: TestCaseValue, comments: TestCaseComments = {}): TextInsertion | undefined {
	const before = testCasesOf(text);
	const parsed = parseYaml(text);
	const doc = parsed?.docs[0];
	if (before.kind !== 'cases' || !doc || !isMap(doc.contents)) {
		return undefined;
	}
	const seq = doc.contents.items.find((pair) => isScalar(pair.key) && pair.key.value === 'tests')?.value;
	if (!isSeq(seq) || !seq.range) {
		return undefined;
	}
	const named: TestCaseValue = { ...testCase, name: freeCaseName(testCase.name, before.cases) };
	const last = seq.items[seq.items.length - 1] as { range?: [number, number, number] } | undefined;
	let insertion: TextInsertion;
	if (seq.flow) {
		const close = seq.range[1] - 1;
		if (text[close] !== ']') {
			return undefined;
		}
		insertion = last?.range
			? { offset: last.range[1], text: `, ${flowValue(named as unknown as CaseValue)}` }
			: { offset: close, text: flowValue(named as unknown as CaseValue) };
	} else {
		const start = seq.range[0];
		if (text[start] !== '-' || !last?.range) {
			return undefined;
		}
		const column = start - (text.lastIndexOf('\n', start - 1) + 1);
		const eol = text.includes('\r\n') ? '\r\n' : '\n';
		const end = last.range[1];
		const next = text.indexOf('\n', end);
		const offset = end > 0 && text[end - 1] === '\n' ? end : next === -1 ? text.length : next + 1;
		const lead = offset === text.length && !text.endsWith('\n') ? eol : '';
		insertion = { offset, text: `${lead}${eol}${caseLines(named, column, comments).join(eol)}${eol}` };
	}
	const after = `${text.slice(0, insertion.offset)}${insertion.text}${text.slice(insertion.offset)}`;
	return readsBack(text, after, named) ? insertion : undefined;
}

/** Whether `after` holds `text`'s cases, at the same lines, then `added` as its last case. */
function readsBack(text: string, after: string, added: TestCaseValue): boolean {
	const was = testCasesOf(text);
	const now = testCasesOf(after);
	if (was.kind !== 'cases' || now.kind !== 'cases' || now.cases.length !== was.cases.length + 1
		|| !isDeepStrictEqual(now.cases.slice(0, -1), was.cases) || now.cases[now.cases.length - 1].name !== added.name) {
		return false;
	}
	const value = parseYaml(after)?.docs[0]?.toJS() as { tests?: unknown[] } | undefined;
	const tests = value?.tests;
	return Array.isArray(tests) && isDeepStrictEqual(tests[tests.length - 1], plain(added));
}

/** `testCase` as the parser reads it back: a plain object with only its own keys. */
function plain(testCase: TestCaseValue): unknown {
	return JSON.parse(JSON.stringify(testCase));
}

/** `testCase` as a block sequence item whose `-` is at `column`, its keys in FIELDS order then any other. */
function caseLines(testCase: TestCaseValue, column: number, comments: TestCaseComments): string[] {
	const pad = ' '.repeat(column);
	const value = testCase as unknown as { readonly [key: string]: CaseValue };
	const keys = [...FIELDS.filter((k) => value[k] !== undefined), ...definedKeys(value).filter((k) => !FIELDS.includes(k as TestCaseField))];
	const out: string[] = [];
	for (const [i, key] of keys.entries()) {
		const notes = comments.fields?.[key as TestCaseField] ?? [];
		out.push(...notes.map((line) => `${pad}${i === 0 ? '' : '  '}# ${line}`));
		const lines = pairLines(key, value[key], column + 2);
		if (i === 0) {
			lines[0] = `${pad}- ${lines[0].slice(column + 2)}`;
		}
		out.push(...lines);
	}
	return out;
}

/** `key: value` in block style, the key at `column`. */
function pairLines(key: string, value: CaseValue, column: number): string[] {
	const head = `${' '.repeat(column)}${yamlString(key)}:`;
	const flat = inline(value);
	if (flat !== undefined) {
		return [`${head} ${flat}`];
	}
	return [head, ...(Array.isArray(value) ? seqLines(value, column + 2) : mapLines(value as { readonly [key: string]: CaseValue }, column + 2))];
}

function mapLines(value: { readonly [key: string]: CaseValue }, column: number): string[] {
	return definedKeys(value).flatMap((key) => pairLines(key, value[key], column));
}

/** A block sequence at `column`: `- item`, a nested container's first line after its `- `. */
function seqLines(items: readonly CaseValue[], column: number): string[] {
	const pad = ' '.repeat(column);
	return items.flatMap((item) => {
		const flat = inline(item);
		if (flat !== undefined) {
			return [`${pad}- ${flat}`];
		}
		const lines = Array.isArray(item) ? seqLines(item, column + 2) : mapLines(item as { readonly [key: string]: CaseValue }, column + 2);
		return [`${pad}- ${lines[0].slice(column + 2)}`, ...lines.slice(1)];
	});
}

/** A scalar or an empty container on one line; `undefined` for a container with items. */
function inline(value: CaseValue): string | undefined {
	if (typeof value === 'string') {
		return yamlString(value);
	}
	if (value === null || typeof value !== 'object') {
		return value === null ? 'null' : String(value);
	}
	if (Array.isArray(value)) {
		return value.length === 0 ? '[]' : undefined;
	}
	return definedKeys(value as { readonly [key: string]: CaseValue }).length === 0 ? '{}' : undefined;
}

/** `value` in flow style (`{name: x, input_batch: [{content: "{}"}]}`), strings as `yamlString` writes them. */
function flowValue(value: CaseValue): string {
	if (Array.isArray(value)) {
		return `[${value.map(flowValue).join(', ')}]`;
	}
	if (value !== null && typeof value === 'object') {
		const map = value as { readonly [key: string]: CaseValue };
		return `{${definedKeys(map).map((key) => `${yamlString(key)}: ${flowValue(map[key])}`).join(', ')}}`;
	}
	return inline(value)!;
}
