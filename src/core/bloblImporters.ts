// Story 68: which Bloblang entries of a pipeline load a `.blobl` file. Pure: an entry loads the file
// when its whole Bloblang is one `from "<path>"` statement (`rpcn-author`'s form: `mapping: 'from
// "./<dir>/<name>.<label>.blobl"'`) whose path, resolved from the pipeline's working directory (the
// shared rule, bug 67; the caller resolves), is the file. A `from` among other statements, or an
// `import`, does not make the entry the file's processor.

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
