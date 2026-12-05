// Bloblang in a document (AD-14 amended, tickets 2.19–2.21). Pure: from the document text and a
// cursor offset, decide whether the cursor is in Bloblang (the value of a Bloblang field, or a
// `${! }` interpolation) and what to offer there: functions (expression positions), methods
// (after a dot, narrowed by a known type), names (`$`, `@`), and hover docs for the name under
// the cursor. The catalog itself is `./bloblangCatalog` (re-exported here).
// Story 68: a `.blobl` file is Bloblang as a whole: its callers pass `wholeDocument(text)` in place
// of the parsed YAML, and every rule here runs on that one region unchanged.

import { isMap, isScalar, isSeq, visit } from 'yaml';
import { BloblangCatalog, BloblangEntry, LiteralType } from './bloblangCatalog';
import type { ParsedYaml } from './yamlPath';

export * from './bloblangCatalog';

/**
 * Fields whose values are Bloblang: the same names as the injection grammar
 * (`syntaxes/bloblang.injection.tmLanguage.json`; a test keeps the two equal).
 */
export const BLOBLANG_FIELDS: readonly string[] = [
	'application_properties_map', 'args_mapping', 'bloblang', 'check', 'document_map', 'extract_tracing_map', 'fields_mapping',
	'filter_map', 'hint_map', 'inject_tracing_map', 'keys_mapping', 'mapping', 'metadata_mapping', 'mutation',
	'new_column_type_mapping', 'open_message_mapping', 'partition_keys_map', 'payload_mapping', 'request_map', 'result_map',
	'skip_on', 'tags_mapping', 'text_mapping', 'timestamp_mapping', 'value_map', 'vector_mapping',
];

/** The literal type of a Bloblang value that starts `source` (`"…"`, `[…]`, `{…}`, a number, true/false). */
export function literalTypeAtStart(source: string): LiteralType | undefined {
	const s = source.trimStart();
	if (s.startsWith('"')) {
		return 'string';
	}
	if (s.startsWith('[')) {
		return 'array';
	}
	if (s.startsWith('{')) {
		return 'object';
	}
	if (/^-?\d+(?:\.\d+)?(?![\w.])/.test(s)) {
		return 'number';
	}
	return /^(?:true|false)\b/.test(s) ? 'boolean' : undefined;
}

/**
 * The literal that ends right before the dot at the end of `raw` (the region source up to the
 * cursor, with `code` its blanked form): `"…".`, `[…].`, `{…}.`, `true.`. An index (`this.a[0].`)
 * or a block is not a literal.
 */
function literalBeforeDot(raw: string, code: string): LiteralType | undefined {
	let i = code.length - 1;
	while (i >= 0 && code[i] !== '.') {
		i--;
	}
	let j = i - 1;
	while (j >= 0 && /\s/.test(raw[j])) {
		j--; // skip spaces in the raw text (in `code` a whole string is spaces)
	}
	if (j < 0) {
		return undefined;
	}
	if (raw[j] === '"' && code[j] === ' ') {
		return 'string'; // the closing quote of a string (blanked in `code`)
	}
	if (/\b(?:true|false)$/.test(code.slice(0, j + 1))) {
		return 'boolean';
	}
	const close = code[j];
	if (close !== ']' && close !== '}') {
		return undefined;
	}
	const open = close === ']' ? '[' : '{';
	let depth = 0;
	for (let k = j; k >= 0; k--) {
		if (code[k] === close) {
			depth++;
		} else if (code[k] === open && --depth === 0) {
			// A literal starts an expression: after an operator, `(`, `,`, `:`, `=`, or the start.
			const before = code.slice(0, k).trimEnd();
			// After `if …` / `else` / `match …` a brace opens a block, not an object.
			if (close === '}' && /(?:\belse|\bif\b[^{}]*|\bmatch\b[^{}]*)$/.test(before)) {
				return undefined;
			}
			return before === '' || /[=(,:[{+\-*/%<>!&|?]$/.test(before) ? (close === ']' ? 'array' : 'object') : undefined;
		}
	}
	return undefined;
}

export type BloblangContext = {
	/** `method` after a dot, `variable` after `$`, `metadata` after `@`, `function` elsewhere. */
	readonly kind: 'function' | 'method' | 'variable' | 'metadata';
	/** The identifier typed so far, and where it starts. */
	readonly prefix: string;
	readonly start: number;
	/** After a dot on a plain path from `this` or `root` (`this.user.`): that path (ticket 2.20). */
	readonly receiver?: { readonly base: 'this' | 'root'; readonly path: readonly string[] };
	/** Start of the Bloblang region the cursor is in (for collecting names above it). */
	readonly regionStart?: number;
	/** After a dot on a literal (`"test".`): its type, to narrow the methods (2.21). */
	readonly literal?: LiteralType;
	/** On the left of `=` (`root.user.§ = …`, `let v§ =`): a path being assigned, no method or function fits (ticket 8). */
	readonly target?: true;
};

export interface Region {
	readonly start: number;
	readonly end: number;
	/** A YAML double-quoted scalar: `\"` in the source is a `"` in Bloblang. */
	readonly yamlDoubleQuoted?: boolean;
	/** A literal block scalar (`|`): its line breaks are Bloblang's (other scalars fold them). */
	readonly literalBlock?: boolean;
}

/**
 * Where the Bloblang of a document is: its parsed YAML (the Bloblang fields and `${! }`
 * interpolations), or (story 68) the regions themselves, as a `.blobl` file gives them
 * (`wholeDocument`).
 */
export type BloblangSource = ParsedYaml | readonly Region[];

/** Story 68: a `.blobl` file's one region, the whole text (its line breaks are Bloblang's). */
export function wholeDocument(text: string): readonly Region[] {
	return [{ start: 0, end: text.length, literalBlock: true }];
}

/** The Bloblang regions of the document: Bloblang field values and `${! }` interpolations, or the given regions (story 68). */
export function bloblangRegions(source: BloblangSource, text: string): readonly Region[] {
	return regionsOf(source, text);
}

function regionsOf(source: BloblangSource, text: string): readonly Region[] {
	return isRegionList(source) ? source : regions(source, text);
}

function isRegionList(source: BloblangSource): source is readonly Region[] {
	return Array.isArray(source);
}

function regions(parsed: ParsedYaml, text: string): Region[] {
	const out: Region[] = [];
	const fields = new Set(BLOBLANG_FIELDS);
	const visit = (node: unknown): void => {
		if (isMap(node)) {
			for (const pair of node.items) {
				const v = pair.value;
				if (isScalar(pair.key) && fields.has(String(pair.key.value)) && isScalar(v) && v.range && typeof v.value === 'string') {
					const quoted = v.type === 'QUOTE_DOUBLE' || v.type === 'QUOTE_SINGLE';
					const block = v.type === 'BLOCK_LITERAL' || v.type === 'BLOCK_FOLDED';
					// A block starts after its header line; a quoted value inside its quotes.
					const start = block ? text.indexOf('\n', v.range[0]) + 1 || v.range[1] : v.range[0] + (quoted ? 1 : 0);
					out.push({ start, end: v.range[1] - (quoted ? 1 : 0), yamlDoubleQuoted: v.type === 'QUOTE_DOUBLE', literalBlock: v.type === 'BLOCK_LITERAL' });
				}
				visit(v);
			}
		} else if (isSeq(node)) {
			node.items.forEach(visit);
		}
	};
	parsed.docs.forEach((doc) => visit(doc.contents));
	// `${! … }`: to its matching `}` by brace depth, never past the end of its line.
	for (let i = text.indexOf('${!'); i >= 0; i = text.indexOf('${!', i + 3)) {
		let depth = 0;
		let j = i + 3;
		for (; j < text.length && text[j] !== '\n'; j++) {
			if (text[j] === '{') {
				depth++;
			} else if (text[j] === '}') {
				if (depth === 0) {
					break;
				}
				depth--;
			}
		}
		out.push({ start: i + 3, end: j });
	}
	return out;
}

/** Bloblang code of `source` with strings and comments blanked (same length, newlines kept). */
export function bloblangCode(source: string): string {
	return codeOf(source).code;
}

/** Bug 48: whether the end of `source` (a region's text from its start) is inside a Bloblang `#` comment. */
export function endsInBloblangComment(source: string): boolean {
	return codeOf(source).state === 'comment';
}

/**
 * Blanks Bloblang comments and string literals in `source` (from a region's start to the cursor)
 * so they cannot look like code, and says whether the end is inside one. Strings end at their
 * line, triple-quoted ones may span lines; comments run to the end of their line.
 */
function codeOf(source: string): { code: string; inString: boolean; state: 'code' | 'string' | 'triple' | 'comment' } {
	let code = '';
	let state: 'code' | 'string' | 'triple' | 'comment' = 'code';
	for (let i = 0; i < source.length; i++) {
		const c = source[i];
		if (c === '\n') {
			if (state !== 'triple') {
				state = 'code';
			}
			code += c;
			continue;
		}
		if (state === 'comment') {
			code += ' ';
		} else if (state === 'triple') {
			if (source.startsWith('"""', i)) {
				state = 'code';
				code += '   ';
				i += 2;
			} else {
				code += ' ';
			}
		} else if (state === 'string') {
			if (c === '\\') {
				code += ' ';
				i++;
				if (i < source.length && source[i] !== '\n') {
					code += ' ';
				} else {
					i--;
				}
			} else {
				if (c === '"') {
					state = 'code';
				}
				code += ' ';
			}
		} else if (source.startsWith('"""', i)) {
			state = 'triple';
			code += '   ';
			i += 2;
		} else if (c === '"') {
			state = 'string';
			code += ' ';
		} else if (c === '#') {
			state = 'comment';
			code += ' ';
		} else {
			code += c;
		}
	}
	return { code, inString: state !== 'code', state };
}

/** The region's source up to `offset`, with YAML double-quote escapes turned into Bloblang text. */
function sourceUpTo(text: string, region: Region, offset: number): string {
	const raw = text.slice(region.start, offset);
	return region.yamlDoubleQuoted ? raw.replace(/\\(["\\])/g, ' $1') : raw;
}

/** Where the cursor is in Bloblang, if it is. Never throws. */
export function bloblangContext(parsed: BloblangSource | undefined, text: string, offset: number): BloblangContext | undefined {
	try {
		const region = parsed && regionsOf(parsed, text).find((r) => offset >= r.start && offset <= r.end);
		if (!region) {
			return undefined;
		}
		const scanned = codeOf(sourceUpTo(text, region, offset));
		if (scanned.inString) {
			return undefined; // inside a string literal or a comment
		}
		const code = scanned.code.slice(scanned.code.lastIndexOf('\n') + 1);
		const m = /([A-Za-z_][\w]*)?$/.exec(code)!;
		const prefix = m[1] ?? '';
		const before = code.slice(0, code.length - prefix.length).trimEnd();
		const sigil = /([@$])([\w]*)$/.exec(code);
		if (sigil) {
			// `$name` and `@name` (ticket 2.20); `meta("x")`-style keys are not tracked here.
			return { kind: sigil[1] === '$' ? 'variable' : 'metadata', prefix: sigil[2], start: offset - sigil[2].length, regionStart: region.start };
		}
		if (/\d\.$/.test(before)) {
			return undefined; // a decimal point
		}
		const target = isAssignmentTarget(code, text, region, offset) ? { target: true as const } : {};
		if (!before.endsWith('.')) {
			return { kind: 'function', prefix, start: offset - prefix.length, regionStart: region.start, ...target };
		}
		const chain = /(?:^|[^\w.$@])(this|root)((?:\.[A-Za-z_]\w*)*)\.$/.exec(before);
		const receiver = chain ? { base: chain[1] as 'this' | 'root', path: chain[2].split('.').filter(Boolean) } : undefined;
		const raw = sourceUpTo(text, region, offset);
		const literal = receiver ? undefined : literalBeforeDot(raw.slice(0, raw.length - prefix.length), scanned.code.slice(0, scanned.code.length - prefix.length));
		return { kind: 'method', prefix, start: offset - prefix.length, regionStart: region.start,
			...(receiver ? { receiver } : {}), ...(literal ? { literal } : {}), ...target };
	} catch {
		return undefined;
	}
}

/**
 * Whether the cursor is on the left of an assignment (ticket 8): `line` (the cursor's line in the
 * region, up to the cursor, blanked) is only a target (`root…`, `this…`, a bare path, `let x`,
 * `meta x`, also before the name), and the line goes on after the word under the cursor (and the
 * rest of its path) with `=`, not `==` or `=>`.
 * Bloblang statements start a line, so the line start is the statement's.
 */
function isAssignmentTarget(line: string, text: string, region: Region, offset: number): boolean {
	if (!/^\s*(?:(?:let|meta)\s+(?:[A-Za-z_]\w*)?|[A-Za-z_]\w*(?:\.[A-Za-z_]\w*)*\.?)$/.test(line)) {
		return false;
	}
	const lineEnd = text.indexOf('\n', offset);
	const rest = text.slice(offset, Math.min(lineEnd < 0 ? text.length : lineEnd, region.end));
	return /^\w*(?:\.[A-Za-z_]\w*)*\s*=(?![=>])/.test(rest); // the rest of the path may follow (`root.a.§.b =`)
}

/** The entries to offer for `context`, deprecated ones last. */
export function bloblangItems(catalog: BloblangCatalog, context: BloblangContext): BloblangEntry[] {
	if (context.kind === 'variable' || context.kind === 'metadata' || context.target) {
		return [];
	}
	const list = context.kind === 'method' ? catalog.methods : catalog.functions;
	return [...list].sort((a, b) => Number(a.status === 'deprecated') - Number(b.status === 'deprecated'));
}

/** The function or method named at `offset` in Bloblang, for hover; with its range. */
export function bloblangHoverAt(
	catalog: BloblangCatalog, parsed: BloblangSource | undefined, text: string, offset: number,
): { readonly entry: BloblangEntry; readonly start: number; readonly end: number } | undefined {
	try {
		const region = parsed && regionsOf(parsed, text).find((r) => offset >= r.start && offset <= r.end);
		if (!region) {
			return undefined;
		}
		let start = offset;
		let end = offset;
		while (start > 0 && /\w/.test(text[start - 1])) {
			start--;
		}
		while (end < text.length && /\w/.test(text[end])) {
			end++;
		}
		const name = text.slice(start, end);
		if (!name || !/^\s*\(/.test(text.slice(end))) {
			return undefined;
		}
		const scanned = codeOf(sourceUpTo(text, region, start));
		if (scanned.inString) {
			return undefined;
		}
		const isMethod = /\.\s*$/.test(scanned.code);
		const entry = (isMethod ? catalog.methods : catalog.functions).find((e) => e.name === name);
		return entry ? { entry, start, end } : undefined;
	} catch {
		return undefined;
	}
}

/** Ticket 8: a Bloblang function (`now(`) or method (`.uppercase(`) call, at the offset of its name. */
export interface BloblangCall {
	readonly kind: 'function' | 'method';
	readonly name: string;
	readonly offset: number;
}

/** Words that can stand before `(` without being a call. */
const NOT_CALLS: ReadonlySet<string> = new Set(['if', 'else', 'match', 'let', 'map', 'import', 'root', 'this']);

/**
 * Ticket 8: the function and method calls of the Bloblang `source`, in order, with their offsets
 * in it: `name(` is a function, `.name(` (spaces and line breaks allowed around the dot) a method.
 * Strings and comments are skipped; so are `if (`, `match (` and the like. Never throws.
 */
export function bloblangCalls(source: string): BloblangCall[] {
	const out: BloblangCall[] = [];
	const code = codeOf(source).code;
	const call = /[A-Za-z_]\w*(?=\s*\()/g;
	for (let m = call.exec(code); m; m = call.exec(code)) {
		const before = m.index > 0 ? code[m.index - 1] : '';
		if (/[\w$@]/.test(before) || NOT_CALLS.has(m[0])) {
			continue;
		}
		let i = m.index - 1;
		while (i >= 0 && /\s/.test(code[i])) {
			i--;
		}
		const isMethod = i >= 0 && code[i] === '.';
		out.push({ kind: isMethod ? 'method' : 'function', name: m[0], offset: m.index });
	}
	return out;
}

/**
 * Ticket 8: every function and method call in the Bloblang of the config (its Bloblang fields and
 * `${! }` interpolations), at document offsets, each once, in document order. Only calls inside a
 * scalar value of the first YAML document count, as for the components the check reads: a `${! }`
 * in a YAML comment, or in a later document, is never run as part of the pipeline.
 */
export function documentBloblangCalls(parsed: ParsedYaml | undefined, text: string): BloblangCall[] {
	if (!parsed) {
		return [];
	}
	try {
		const scalars: [number, number][] = [];
		const first = parsed.docs[0];
		if (first) {
			visit(first, {
				Scalar(_key, node) {
					if (node.range) {
						scalars.push([node.range[0], node.range[1]]);
					}
				},
			});
		}
		const inScalar = (offset: number) => scalars.some(([start, end]) => offset >= start && offset < end);
		const seen = new Map<number, BloblangCall>();
		for (const region of regions(parsed, text)) {
			const raw = text.slice(region.start, region.end);
			const source = region.yamlDoubleQuoted ? raw.replace(/\\(["\\])/g, ' $1') : raw;
			for (const c of bloblangCalls(source)) {
				const offset = region.start + c.offset;
				if (inScalar(offset) && !seen.has(offset)) {
					seen.set(offset, { ...c, offset });
				}
			}
		}
		return [...seen.values()].sort((a, b) => a.offset - b.offset);
	} catch {
		return [];
	}
}
