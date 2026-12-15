// Add as test case (epic 9, story 6; AD-2): the `rpk connect test` case a Test mapping sample's successful run
// gives, written by story 9.5's writer (`testFileWriter.ts`). Its `target_processors` is the panel's processor:
// a `processor_resources` item by its label (the binary resolves a resource label), anything else by its path as
// a JSON pointer (`pipeline.processors[0].branch.processors[1]` → `/pipeline/processors/0/branch/processors/1`);
// none for a processor in a later YAML document (`documents[i].…`), which the binary's pointer can't name. Its
// input is the run's content and metadata (none when empty), its output condition `json_equals` when the run's
// output parses as JSON, else `content_equals`. No `vscode`.

import { isMap, isScalar, isSeq } from 'yaml';
import type { CaseValue, TestCaseMessage, TestCaseValue } from './testFileWriter';
import { parseYaml } from './yamlPath';

/** A processor as the panel knows it: its YAML path (`bloblangProcessors`' form) and its label. */
export interface CaseProcessor {
	readonly path: string;
	readonly label?: string;
}

/** A top-level `processor_resources` item's path: `processor_resources[n]`. */
const RESOURCE_ITEM = /^processor_resources\[\d+\]$/;

/** One step of a dotted path: `.key` or `[n]`. */
const STEP = /^(?:\.?([^.[\]]+)|\[(\d+)\])/;

/** `pipeline.processors[0]` as the JSON pointer `/pipeline/processors/0` (RFC 6901 escapes); `undefined` when it does not read as a path. */
export function pointerOf(processorPath: string): string | undefined {
	const parts: string[] = [];
	let rest = processorPath;
	while (rest !== '') {
		const step = STEP.exec(rest);
		if (!step || (parts.length === 0 && rest.startsWith('.'))) {
			return undefined;
		}
		const part = step[1] ?? step[2];
		parts.push(part.replace(/~/g, '~0').replace(/\//g, '~1'));
		rest = rest.slice(step[0].length);
	}
	return parts.length === 0 ? undefined : `/${parts.join('/')}`;
}

/**
 * The `target_processors` of a case for `processor`: its label when it is a `processor_resources` item
 * (`inResources`, by default: its path is `processor_resources[n]`) with one, else its path as a JSON pointer.
 * `undefined` for a processor in a later YAML document (`documents[i].…`) or a path that does not read as one.
 */
export function targetOf(processor: CaseProcessor, inResources = RESOURCE_ITEM.test(processor.path)): string | undefined {
	if (processor.path.startsWith('documents[')) {
		return undefined;
	}
	if (inResources && processor.label !== undefined && processor.label !== '') {
		return processor.label;
	}
	return pointerOf(processor.path);
}

/** A successful run of a sample: its name, the case's target, the input content and metadata, and the output content. */
export interface SampleRun {
	readonly name: string;
	readonly target: string;
	readonly content: string;
	readonly meta: Readonly<Record<string, string>>;
	readonly output: string;
}

/** The output's JSON value, when it parses as JSON (any JSON value); `undefined` when it does not. */
function jsonOf(output: string): CaseValue | undefined {
	try {
		return JSON.parse(output) as CaseValue;
	} catch {
		return undefined;
	}
}

/** The case for `run`: one input message (its metadata only when it has some) and one output condition. */
export function caseFromRun(run: SampleRun): TestCaseValue {
	const message: TestCaseMessage = Object.keys(run.meta).length > 0
		? { content: run.content, metadata: { ...run.meta } }
		: { content: run.content };
	const json = jsonOf(run.output);
	return {
		name: run.name,
		target_processors: run.target,
		input_batch: [message],
		output_batches: [[json !== undefined ? { json_equals: json } : { content_equals: run.output }]],
	};
}

/**
 * The offsets of the last case's `name` value in `text`'s top-level `tests:` (where an appended case is), to
 * select; `undefined` when there is none.
 */
export function lastCaseNameRange(text: string): readonly [number, number] | undefined {
	const doc = parseYaml(text)?.docs[0];
	if (!doc || !isMap(doc.contents)) {
		return undefined;
	}
	const seq = doc.contents.items.find((pair) => isScalar(pair.key) && pair.key.value === 'tests')?.value;
	const last = isSeq(seq) ? seq.items[seq.items.length - 1] : undefined;
	const name = isMap(last) ? last.items.find((pair) => isScalar(pair.key) && pair.key.value === 'name')?.value : undefined;
	const range = isScalar(name) ? name.range : undefined;
	return range ? [range[0], range[1]] : undefined;
}
