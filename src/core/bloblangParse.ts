// The AD-21 live parse, pure (ticket 4.5): what `blobl --file <mapping>` with stdin closed means.
// Spike 4.1 (B parse-only): exit 0 means the mapping parses; a parse error exits 1 with
//
//   failed to parse mapping: line 3 char 8: required: expected comma or closing bracket
//     |
//   3 | root.c = 3
//     |        ^---
//
// on stderr, `line` and `char` 1-based and relative to the mapping (`char` in code points). Any
// other failure (an unset `${VAR}`: `failed to replace env vars: …`, a crash, a signal) is not a
// parse error: it is `other`, its stderr kept for the log.

export type BloblParseOutcome =
	| { readonly kind: 'ok' }
	| {
		readonly kind: 'parseError';
		/** The binary's message, without the `failed to parse mapping: line L char C: ` prefix. */
		readonly message: string;
		readonly line: number;
		readonly char: number;
		/** The caret excerpt below the message, verbatim (`''` when there is none). */
		readonly excerpt: string;
	}
	| { readonly kind: 'other'; readonly message: string };

const PARSE_ERROR = /^failed to parse mapping: line (\d+) char (\d+): ?(.*)$/;
/** An excerpt line: `  |`, `3 | root.c = 3`, `  |        ^---`. */
const EXCERPT_LINE = /^\s*\d*\s*\|/;

/** Reads a `blobl --file` parse run's exit code (`null`: a signal) and stderr. Never throws. */
export function parseBloblParseOutput(exitCode: number | null, stderr: string): BloblParseOutcome {
	if (exitCode === 0) {
		return { kind: 'ok' };
	}
	const lines = stderr.split(/\r?\n/);
	const first = lines.findIndex((l) => l.trim() !== '');
	const match = first >= 0 ? PARSE_ERROR.exec(lines[first].trim()) : null;
	if (match) {
		// The message runs until the excerpt (a message of several lines keeps them).
		let i = first + 1;
		const more: string[] = [];
		for (; i < lines.length && !EXCERPT_LINE.test(lines[i]); i++) {
			more.push(lines[i]);
		}
		const excerpt = lines.slice(i);
		while (excerpt.length > 0 && excerpt[excerpt.length - 1].trim() === '') {
			excerpt.pop();
		}
		const message = [match[3], ...more].join('\n').trim();
		return {
			kind: 'parseError',
			message: message || 'Bloblang parse error.',
			line: Number(match[1]),
			char: Number(match[2]),
			excerpt: excerpt.join('\n'),
		};
	}
	const text = lines.filter((l) => l.trim() !== '').join('\n');
	if (text) {
		return { kind: 'other', message: text };
	}
	return { kind: 'other', message: exitCode === null ? 'blobl was stopped by a signal.' : `blobl exited with code ${exitCode}.` };
}

/** Bug 67: one rewritten import path, on its 1-based `line`, in code points. */
interface ImportRewrite {
	readonly line: number;
	/** The 1-based column of the path's opening quote. */
	readonly start: number;
	readonly oldLength: number;
	readonly newLength: number;
}

/** A mapping with its import paths rewritten, and how to map a position in it back to the original. */
export interface RewrittenImports {
	readonly text: string;
	/** The original mapping's (line, char) for a (line, char) in `text`; unchanged off a rewritten line. */
	readonly positionIn: (line: number, char: number) => { readonly line: number; readonly char: number };
}

/** A `from "<path>"` or `import "<path>"` statement at the start of a line, its path a quoted string. */
const IMPORT_STATEMENT = /^(\s*(?:from|import)\s+)("(?:[^"\\]|\\.)*")/;

const codePoints = (s: string): number => [...s].length;

/**
 * Bug 67: `blobl --file <temp file>` resolves a relative `from`/`import` path against the temp file's
 * folder, not the working directory as lint and run do. For the temp copy only, each such path is
 * replaced by `resolve(path)` (`undefined`: kept, as for an absolute path), written as a quoted string.
 * Line numbers do not change; a column after a rewritten path on its line is mapped back.
 */
export function rewriteImports(source: string, resolve: (importPath: string) => string | undefined): RewrittenImports {
	const rewrites: ImportRewrite[] = [];
	const lines = source.split('\n').map((line, i) => {
		const match = IMPORT_STATEMENT.exec(line);
		if (!match) {
			return line;
		}
		let original: unknown;
		try {
			original = JSON.parse(match[2]);
		} catch {
			return line;
		}
		const resolved = typeof original === 'string' ? resolve(original) : undefined;
		if (resolved === undefined || resolved === original) {
			return line;
		}
		const literal = JSON.stringify(resolved);
		rewrites.push({ line: i + 1, start: codePoints(match[1]) + 1, oldLength: codePoints(match[2]), newLength: codePoints(literal) });
		return match[1] + literal + line.slice(match[0].length);
	});
	return {
		text: lines.join('\n'),
		positionIn: (line, char) => {
			const rewrite = rewrites.find((r) => r.line === line);
			if (!rewrite || char <= rewrite.start) {
				return { line, char };
			}
			if (char >= rewrite.start + rewrite.newLength) {
				return { line, char: char - rewrite.newLength + rewrite.oldLength };
			}
			// Inside the rewritten path: its opening quote.
			return { line, char: rewrite.start };
		},
	};
}
