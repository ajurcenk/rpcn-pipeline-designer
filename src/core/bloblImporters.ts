// Story 68: which Bloblang entries of a pipeline load a `.blobl` file. Pure: an entry loads the file
// when its whole Bloblang is one `from "<path>"` statement (`rpcn-author`'s form: `mapping: 'from
// "./<dir>/<name>.<label>.blobl"'`) whose path, resolved from the pipeline's working directory (the
// shared rule, bug 67; the caller resolves), is the file. A `from` among other statements, or an
// `import`, does not make the entry the file's processor.
// Story 69: `fromTargetOf`, the file such an entry loads and its path's range in the document (the
// YAML side's link, definition, Open lens and graph node action).

import * as path from 'path';
import type { BloblangProcessor } from './bloblangProcessors';

/** A mapping that is only `from "<path>"` (spaces and line breaks around it allowed). */
const FROM_ONLY = /^\s*from\s+("(?:[^"\\]|\\.)*")\s*$/;

/** The path of a Bloblang source that is only `from "<path>"`; `undefined` for any other source. */
export function fromPathOf(source: string): string | undefined {
	const match = FROM_ONLY.exec(source);
	if (!match) {
		return undefined;
	}
	try {
		const parsed: unknown = JSON.parse(match[1]);
		return typeof parsed === 'string' && parsed !== '' ? parsed : undefined;
	} catch {
		return undefined;
	}
}

/**
 * Whether `source` is only `from "<path>"` and that path, resolved against `cwd` (an absolute path
 * stays as it is), is the file `blobl` (an absolute path).
 */
export function loadsFile(source: string, cwd: string, blobl: string): boolean {
	const from = fromPathOf(source);
	return from !== undefined && path.resolve(cwd, from) === path.resolve(blobl);
}

/** The entries of `processors` (one pipeline's, whose working directory is `cwd`) that load `blobl`. */
export function importersOf(processors: readonly BloblangProcessor[], cwd: string, blobl: string): BloblangProcessor[] {
	return processors.filter((p) => loadsFile(p.source, cwd, blobl));
}

/** Story 69: the file a `from "<path>"` entry loads, and where its path is in the document. */
export interface FromTarget {
	/** The absolute path, `<path>` resolved against the pipeline's working directory. */
	readonly file: string;
	/**
	 * UTF-16 document offsets `[start, end)` of `<path>` between its quotes (through the entry's
	 * position map); absent when the map cannot place it (a value it maps to one point).
	 */
	readonly range?: readonly [number, number];
}

/**
 * Story 69: the file `processor` loads when its Bloblang is only `from "<path>"` (`fromPathOf`),
 * resolved against `cwd`, with the path's document range. `undefined` for any other source. Pure: it
 * does not check that the file exists.
 */
export function fromTargetOf(processor: Pick<BloblangProcessor, 'source' | 'positions'>, cwd: string): FromTarget | undefined {
	const from = fromPathOf(processor.source);
	if (from === undefined) {
		return undefined;
	}
	const file = path.resolve(cwd, from);
	const source = processor.source;
	// Only spaces and `from` come before the opening quote; the quoted string runs to the last one.
	const open = source.indexOf('"');
	const close = source.lastIndexOf('"');
	if (open < 0 || close <= open + 1) {
		return { file };
	}
	const at = (index: number) => {
		const { line, char } = lineCharOf(source, index);
		return processor.positions.offsetAt(line, char);
	};
	const start = at(open + 1);
	const end = at(close);
	return end > start ? { file, range: [start, end] } : { file };
}

/** The 1-based line and code-point column of the UTF-16 `index` of `text` (lines split at `\n`). */
function lineCharOf(text: string, index: number): { readonly line: number; readonly char: number } {
	const before = text.slice(0, index);
	const lineStart = before.lastIndexOf('\n') + 1;
	const line = before.split('\n').length;
	return { line, char: [...before.slice(lineStart)].length + 1 };
}
