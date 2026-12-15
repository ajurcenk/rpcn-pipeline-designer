// Pure model of `rpk connect test` cases (epic 9, story 1; AD-2, AD-27): the cases of a test file
// (`<name>_benthos_test.yaml`/`.yml` beside its pipeline, holding only `tests:`) and of a config's own
// top-level `tests:`, each with the 1-based line of its `- name:` item, the line the binary reports as
// `<case> [line N]` (its mapping's first line; probed on 4.100.0 and 4.112.0, 2026-12-08). Which file a test file tests, and
// which cases a pipeline's run runs: with a test file beside it, the binary runs that file's cases and
// ignores the config's own `tests:` (probed the same day). No `vscode` import; YAML is parsed here only.

import * as path from 'path';
import { isMap, isScalar, isSeq } from 'yaml';
import { parseYaml } from './yamlPath';

/** One test case: its `name` (may repeat in a file) and the 1-based line of its sequence item. */
export interface TestCase {
	readonly name: string;
	readonly line: number;
}

/** A test file's name: `<name>_benthos_test.yaml` or `.yml` (with a non-empty `<name>`). */
const TEST_FILE_NAME = /^(.+)_benthos_test\.(ya?ml)$/;

/** The glob of test files in one folder (a folder watcher's pattern). */
export const TEST_FILE_NAME_GLOB = '*_benthos_test.{yaml,yml}';

/** The glob of test files, for the workspace search and the watcher. */
export const TEST_FILE_GLOB = `**/${TEST_FILE_NAME_GLOB}`;

/** Whether `fsPath`'s base name is a test file's. */
export function isTestFile(fsPath: string): boolean {
	return TEST_FILE_NAME.test(path.basename(fsPath));
}

/**
 * The pipeline a test file at `fsPath` tests: `<dir>/<name>.yaml` for `<name>_benthos_test.yaml`, `.yml`
 * for `.yml` (the binary pairs only the same extension: `a.yaml` beside only `a_benthos_test.yml` prints
 * `No tests were found`, probed on 4.112.0). None for a file that is not a test file.
 */
export function pipelineOfTestFile(fsPath: string): string | undefined {
	const match = TEST_FILE_NAME.exec(path.basename(fsPath));
	return match ? path.join(path.dirname(fsPath), `${match[1]}.${match[2]}`) : undefined;
}

/** The test file the binary reads for the pipeline at `fsPath`: `<dir>/<name>_benthos_test.<its extension>`. */
export function testFileOf(fsPath: string): string | undefined {
	const ext = path.extname(fsPath);
	if ((ext !== '.yaml' && ext !== '.yml') || isTestFile(fsPath)) {
		return undefined;
	}
	const name = path.basename(fsPath, ext);
	return name ? path.join(path.dirname(fsPath), `${name}_benthos_test${ext}`) : undefined;
}

/** A cheap check before a parse: whether the text may hold a top-level `tests:` key. */
export function mayHoldTests(text: string): boolean {
	return /^tests[ \t]*:/m.test(text);
}

/** What a file's `tests:` gives. */
export type TestCasesResult =
	/** The cases, in file order (possibly none: `tests: []`). */
	| { readonly kind: 'cases'; readonly cases: readonly TestCase[] }
	/** The YAML does not parse; `message` is the parser's first error. */
	| { readonly kind: 'unparsable'; readonly message: string }
	/** The first document has no top-level `tests:` sequence. */
	| { readonly kind: 'none' };

/**
 * The cases of `text`'s top-level `tests:` (the first YAML document), each named by its `name` (a
 * non-string `name` is written as the parser reads it, a missing one as `''`) at the line of its
 * sequence item: where the item's mapping starts, as the binary counts it (`-\n    name: x` is on the
 * `name:` line; probed on 4.112.0, 2026-12-08). Never throws.
 */
export function testCasesOf(text: string): TestCasesResult {
	const parsed = parseYaml(text);
	const doc = parsed?.docs[0];
	if (!parsed || !doc) {
		return parsed ? { kind: 'none' } : { kind: 'unparsable', message: 'the YAML could not be read' };
	}
	if (doc.errors.length > 0) {
		return { kind: 'unparsable', message: doc.errors[0].message.split('\n')[0] };
	}
	const root = doc.contents;
	if (!isMap(root)) {
		return { kind: 'none' };
	}
	const tests = root.items.find((pair) => isScalar(pair.key) && pair.key.value === 'tests');
	if (!tests || !isSeq(tests.value)) {
		return { kind: 'none' };
	}
	const cases: TestCase[] = [];
	for (const item of tests.value.items) {
		const start = (item as { range?: [number, number, number] } | null)?.range?.[0];
		if (start === undefined) {
			continue;
		}
		const name = isMap(item) ? item.items.find((pair) => isScalar(pair.key) && pair.key.value === 'name')?.value : undefined;
		cases.push({ name: isScalar(name) ? String(name.value ?? '') : '', line: parsed.lineCounter.linePos(start).line });
	}
	return { kind: 'cases', cases };
}

