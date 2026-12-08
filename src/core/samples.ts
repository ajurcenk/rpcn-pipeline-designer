// The saved samples file (ticket 4.9, AD-22), pure: each config's samples live in one JSON file beside
// it, `<config without .yaml/.yml>.mapping-samples.json` (story 73; `.samples.json` before, now
// rpcn-test's `samples@1` file's name), as `{"version": 1, "mappings": [{label?, path?,
// selected, samples: [{name, content, meta}]}]}`. A labelled processor links to the entry with its
// `label`; an unlabelled one to the entry with its `path` (and no label). New entries are written with
// the label when there is one. Every update returns the next file value, or `undefined` once no entry
// is left (the file is then deleted); an entry left with no samples is removed. No `vscode`: the
// store (`src/adapters/bloblangPanel/sampleStore.ts`) reads and writes the file. Ticket 4.16: the
// lens's count (`sampleCount`) and the relink of an unlabelled entry to a new label (`relinkSamples`);
// ticket 4.10 generalizes the relink to any pair of links (label or path, either way) and adds a
// config's save relink, all its panels' moves in one step (`relinkAll`). Ticket 4.18: a free name
// for a new sample (`freeSampleName`) and a run's output metadata as a sample's (`inputMetaOf`).
// Story 73: rpcn-test's `samples@1` file (`parseTestSamples`) and its samples' inputs appended to an
// entry (`appendSamples`, never changing `selected` or an existing sample).

import {
	isSampleName, MAX_SAMPLE_NAME_LENGTH, type BloblangSample, type InputMeta, type ResultMeta,
} from '../shared/bloblangProtocol';
import { errorText } from '../shared/errorText';

export const SAMPLES_FILE_VERSION = 1;

/** One mapping's samples in the file. */
export interface SampleEntry {
	readonly label?: string;
	readonly path?: string;
	/** The selected sample's name; `null`: none. */
	readonly selected: string | null;
	readonly samples: readonly BloblangSample[];
}

/** The samples file's value. */
export interface SamplesFile {
	readonly version: typeof SAMPLES_FILE_VERSION;
	readonly mappings: readonly SampleEntry[];
}

/** What links a processor to its entry: its label, else its path. */
export interface SampleRef {
	readonly label?: string;
	readonly path: string;
}

/** A change to one mapping's samples. */
export type SampleChange =
	/** Adds the sample and selects it. */
	| { readonly type: 'add'; readonly sample: BloblangSample }
	| { readonly type: 'rename'; readonly from: string; readonly to: string }
	/** Removes the sample; when it was selected, its neighbour (the next, else the previous) is. */
	| { readonly type: 'delete'; readonly name: string }
	| { readonly type: 'select'; readonly name: string }
	/** Saves the content and metadata into the selected sample. */
	| { readonly type: 'edit'; readonly content: string; readonly meta: InputMeta };

/** A parsed samples file, or why it can't be read. */
export type SamplesParse =
	| { readonly ok: true; readonly file: SamplesFile }
	| { readonly ok: false; readonly reason: string };

/** Story 73: the end of every samples file's name. */
export const SAMPLES_FILE_SUFFIX = '.mapping-samples.json';

/** The samples file's name for a config's file name (`orders.yaml` → `orders.mapping-samples.json`, story 73). */
export function samplesFileName(configName: string): string {
	return `${configName.replace(/\.ya?ml$/i, '')}${SAMPLES_FILE_SUFFIX}`;
}

/**
 * Story 73: the name the samples file had before (`orders.yaml` → `orders.samples.json`), now
 * rpcn-test's `samples@1` file's; a panel-format file there is moved to `samplesFileName` once.
 */
export function legacySamplesFileName(configName: string): string {
	return `${configName.replace(/\.ya?ml$/i, '')}.samples.json`;
}

type Obj = Record<string, unknown>;
const isObject = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

class ShapeError extends Error {}

function fail(message: string): never {
	throw new ShapeError(message);
}

function readMeta(v: unknown, at: string): InputMeta {
	if (!isObject(v)) {
		fail(`${at} must be an object`);
	}
	const entries: [string, string][] = [];
	for (const key of Object.keys(v)) {
		const value = v[key];
		if (key === '' || typeof value !== 'string') {
			fail(`${at} must map non-empty keys to strings`);
		}
		entries.push([key, value]);
	}
	return Object.fromEntries(entries);
}

function readSample(v: unknown, at: string): BloblangSample {
	if (!isObject(v)) {
		fail(`${at} must be an object`);
	}
	if (!isSampleName(v.name)) {
		fail(`${at}.name must be a string of 1–100 characters`);
	}
	if (typeof v.content !== 'string') {
		fail(`${at}.content must be a string`);
	}
	return { name: v.name, content: v.content, meta: readMeta(v.meta, `${at}.meta`) };
}

function readEntry(v: unknown, at: string): SampleEntry {
	if (!isObject(v)) {
		fail(`${at} must be an object`);
	}
	const { label, path, selected } = v;
	if (label !== undefined && (typeof label !== 'string' || label === '')) {
		fail(`${at}.label must be a non-empty string`);
	}
	if (path !== undefined && (typeof path !== 'string' || path === '')) {
		fail(`${at}.path must be a non-empty string`);
	}
	if (label === undefined && path === undefined) {
		fail(`${at} needs a label or a path`);
	}
	if (!Array.isArray(v.samples)) {
		fail(`${at}.samples must be an array`);
	}
	const samples = v.samples.map((s, i) => readSample(s, `${at}.samples[${i}]`));
	const names = new Set<string>();
	for (const s of samples) {
		if (names.has(s.name)) {
			fail(`${at} has two samples named "${s.name}"`);
		}
		names.add(s.name);
	}
	if (selected !== null && (typeof selected !== 'string' || !names.has(selected))) {
		fail(`${at}.selected must be null or the name of one of its samples`);
	}
	return {
		...(label !== undefined ? { label: label as string } : {}),
		...(path !== undefined ? { path: path as string } : {}),
		selected: selected as string | null,
		samples,
	};
}

/** Parses and validates the samples file's text. Never throws. */
export function parseSamplesFile(text: string): SamplesParse {
	let value: unknown;
	try {
		value = JSON.parse(text.replace(/^﻿/, ''));
	} catch (e) {
		return { ok: false, reason: errorText(e) };
	}
	try {
		if (!isObject(value)) {
			fail('the file must hold a JSON object');
		}
		if (value.version !== SAMPLES_FILE_VERSION) {
			fail(`version must be ${SAMPLES_FILE_VERSION}`);
		}
		if (!Array.isArray(value.mappings)) {
			fail('mappings must be an array');
		}
		const mappings = value.mappings.map((m, i) => readEntry(m, `mappings[${i}]`));
		const keys = new Set<string>();
		for (const m of mappings) {
			const key = m.label !== undefined ? `label ${JSON.stringify(m.label)}` : `path ${JSON.stringify(m.path)}`;
			if (keys.has(key)) {
				fail(`two mappings have the ${key}`);
			}
			keys.add(key);
		}
		return { ok: true, file: { version: SAMPLES_FILE_VERSION, mappings } };
	} catch (e) {
		return { ok: false, reason: e instanceof ShapeError ? e.message : String(e) };
	}
}

/** The file's text: 2-space indentation and a trailing newline. */
export function serializeSamplesFile(file: SamplesFile): string {
	const mappings = file.mappings.map((m) => ({
		...(m.label !== undefined ? { label: m.label } : {}),
		...(m.path !== undefined ? { path: m.path } : {}),
		selected: m.selected,
		samples: m.samples.map((s) => ({ name: s.name, content: s.content, meta: s.meta })),
	}));
	return `${JSON.stringify({ version: file.version, mappings }, null, 2)}\n`;
}

/** The index of `ref`'s entry in `file`: by label when it has one, else by path (an unlabelled entry). */
function indexOf(file: SamplesFile | undefined, ref: SampleRef): number {
	if (!file) {
		return -1;
	}
	return ref.label !== undefined
		? file.mappings.findIndex((m) => m.label === ref.label)
		: file.mappings.findIndex((m) => m.label === undefined && m.path === ref.path);
}

/** `ref`'s entry in `file`, if any. */
export function entryFor(file: SamplesFile | undefined, ref: SampleRef): SampleEntry | undefined {
	const i = indexOf(file, ref);
	return i < 0 ? undefined : file!.mappings[i];
}

/** `ref`'s samples and selected one (none: `[]` and `null`). */
export function samplesFor(file: SamplesFile | undefined, ref: SampleRef): Pick<SampleEntry, 'samples' | 'selected'> {
	const entry = entryFor(file, ref);
	return entry ? { samples: entry.samples, selected: entry.selected } : { samples: [], selected: null };
}

/**
 * `base` as a sample name not among `samples` (4.18): `base`, else `base 2`, `base 3`, …; `base` is cut
 * so that the name fits MAX_SAMPLE_NAME_LENGTH characters.
 */
export function freeSampleName(base: string, samples: readonly Pick<BloblangSample, 'name'>[]): string {
	const names = new Set(samples.map((s) => s.name));
	const fit = (suffix: string) => `${base.slice(0, MAX_SAMPLE_NAME_LENGTH - suffix.length)}${suffix}`;
	let name = fit('');
	for (let n = 2; names.has(name); n++) {
		name = fit(` ${n}`);
	}
	return name;
}

/** A run's output metadata as a sample's (4.18): strings as they are, any other value as its JSON text. */
export function inputMetaOf(meta: ResultMeta): InputMeta {
	return Object.fromEntries(Object.keys(meta).map((key) => {
		const value = meta[key];
		return [key, typeof value === 'string' ? value : JSON.stringify(value)];
	}));
}

function sameMeta(a: InputMeta, b: InputMeta): boolean {
	const ka = Object.keys(a);
	return ka.length === Object.keys(b).length && ka.every((k) => Object.prototype.hasOwnProperty.call(b, k) && a[k] === b[k]);
}

/** The entry after `change`; `undefined`: the change does not apply (nothing to write). */
function changed(entry: SampleEntry, change: SampleChange): SampleEntry | undefined {
	const { samples } = entry;
	const has = (name: string) => samples.some((s) => s.name === name);
	switch (change.type) {
		case 'add': {
			if (!isSampleName(change.sample.name) || has(change.sample.name)) {
				return undefined;
			}
			return { ...entry, samples: [...samples, change.sample], selected: change.sample.name };
		}
		case 'rename': {
			const to = change.to.trim();
			if (!has(change.from) || !isSampleName(to) || to === change.from || has(to)) {
				return undefined;
			}
			return {
				...entry,
				samples: samples.map((s) => (s.name === change.from ? { ...s, name: to } : s)),
				selected: entry.selected === change.from ? to : entry.selected,
			};
		}
		case 'delete': {
			const i = samples.findIndex((s) => s.name === change.name);
			if (i < 0) {
				return undefined;
			}
			const rest = samples.filter((_, j) => j !== i);
			const neighbour = rest[i] ?? rest[i - 1];
			const selected = entry.selected !== change.name ? entry.selected : neighbour ? neighbour.name : null;
			return { ...entry, samples: rest, selected };
		}
		case 'select':
			return has(change.name) && entry.selected !== change.name ? { ...entry, selected: change.name } : undefined;
		case 'edit': {
			const at = samples.findIndex((s) => s.name === entry.selected);
			const s = samples[at];
			if (!s || (s.content === change.content && sameMeta(s.meta, change.meta))) {
				return undefined;
			}
			return { ...entry, samples: samples.map((x, j) => (j === at ? { ...x, content: change.content, meta: change.meta } : x)) };
		}
	}
}

/**
 * Applies `change` to `ref`'s samples in `file` (`undefined`: no file yet). `undefined`: nothing
 * changes; else `{file}`, the next file value, `undefined` once it has no entry left.
 */
export function applySampleChange(
	file: SamplesFile | undefined, ref: SampleRef, change: SampleChange,
): { readonly file: SamplesFile | undefined } | undefined {
	const i = indexOf(file, ref);
	const mappings = file?.mappings ?? [];
	const entry: SampleEntry = i >= 0
		? mappings[i]
		: { ...(ref.label !== undefined ? { label: ref.label } : { path: ref.path }), selected: null, samples: [] };
	const next = changed(entry, change);
	if (!next) {
		return undefined;
	}
	const rest = next.samples.length === 0
		? mappings.filter((_, j) => j !== i)
		: i >= 0 ? mappings.map((m, j) => (j === i ? next : m)) : [...mappings, next];
	return { file: rest.length === 0 ? undefined : { version: SAMPLES_FILE_VERSION, mappings: rest } };
}

/** How many samples `ref` has in `file` (none: 0), by the panel's linking rule (ticket 4.16). */
export function sampleCount(file: SamplesFile | undefined, ref: SampleRef): number {
	return entryFor(file, ref)?.samples.length ?? 0;
}

/** Whether `file` has an entry linked by `label` (ticket 4.16). */
export function hasLabelEntry(file: SamplesFile | undefined, label: string): boolean {
	return indexOf(file, { label, path: '' }) >= 0;
}

/** The link of `ref`: `label <name>` or `path <path>`, for comparing two refs. */
export function linkOf(ref: SampleRef): string {
	return ref.label !== undefined ? `label ${ref.label}` : `path ${ref.path}`;
}

/**
 * Relinks the entry of `from` to `to` (tickets 4.16, 4.10): label → label, label → path, path → label
 * or path → path. The entry is written with `to`'s link (its label, else its path) instead of its
 * own, its samples and `selected` kept. `'none'`: `from` has no entry, or both are the same link
 * (nothing to write); `'taken'`: `to` already has an entry (two entries are never merged).
 */
export function relinkSamples(file: SamplesFile | undefined, from: SampleRef, to: SampleRef): { readonly file: SamplesFile } | 'none' | 'taken' {
	const i = indexOf(file, from);
	if (i < 0 || linkOf(from) === linkOf(to)) {
		return 'none';
	}
	if (indexOf(file, to) >= 0) {
		return 'taken';
	}
	const { selected, samples } = file!.mappings[i];
	const next: SampleEntry = { ...(to.label !== undefined ? { label: to.label } : { path: to.path }), selected, samples };
	return { file: { version: SAMPLES_FILE_VERSION, mappings: file!.mappings.map((m, j) => (j === i ? next : m)) } };
}

/** One panel's move at a save (ticket 4.10): from its samples link (`undefined`: none) to its processor's. */
export interface RelinkMove {
	readonly from: SampleRef | undefined;
	readonly to: SampleRef;
}

/**
 * A config's save relink (ticket 4.10), all its panels in one step. Each move whose target link is
 * free moves its entry there (no entry: only the link follows), samples and `selected` kept. A target
 * is taken while an entry has it that no applied move frees, while `held` (the links of the live
 * panels that don't move) has it, while a move that doesn't apply keeps it, or while an earlier move
 * takes it too. The moves are applied together, so one move freeing a link lets another take it (a
 * chain or a swap). `applied[i]`: whether move `i` applies; `hadEntry[i]`: whether its `from` has an
 * entry; `file`: the next file, `undefined` when no entry moved (nothing to write).
 */
export function relinkAll(
	file: SamplesFile | undefined, moves: readonly RelinkMove[], held: readonly SampleRef[],
): { readonly file: SamplesFile | undefined; readonly applied: readonly boolean[]; readonly hadEntry: readonly boolean[] } {
	const active = new Set(moves.map((_, i) => i).filter((i) => !moves[i].from || linkOf(moves[i].from!) !== linkOf(moves[i].to)));
	const heldLinks = new Set(held.map(linkOf));
	const entryLinks = new Set((file?.mappings ?? []).map((m) => linkOf(m.label !== undefined ? { label: m.label, path: '' } : { path: m.path ?? '' })));
	for (let changed = true; changed;) {
		changed = false;
		const freed = new Set([...active].flatMap((i) => (moves[i].from ? [linkOf(moves[i].from!)] : [])));
		const kept = new Set(moves.flatMap((m, i) => (!active.has(i) && m.from ? [linkOf(m.from)] : [])));
		const targets = new Set<string>();
		for (const i of [...active].sort((a, b) => a - b)) {
			const to = linkOf(moves[i].to);
			if (heldLinks.has(to) || kept.has(to) || targets.has(to) || (entryLinks.has(to) && !freed.has(to))) {
				active.delete(i);
				changed = true;
				break;
			}
			targets.add(to);
		}
	}
	const applied = moves.map((_, i) => active.has(i));
	const hadEntry = moves.map((m) => m.from !== undefined && indexOf(file, m.from) >= 0);
	const rewrites = new Map<number, SampleRef>();
	for (const i of active) {
		const from = moves[i].from;
		const at = from ? indexOf(file, from) : -1;
		if (at >= 0) {
			rewrites.set(at, moves[i].to);
		}
	}
	if (rewrites.size === 0) {
		return { file: undefined, applied, hadEntry };
	}
	const mappings = file!.mappings.map((m, j): SampleEntry => {
		const to = rewrites.get(j);
		return to ? { ...(to.label !== undefined ? { label: to.label } : { path: to.path }), selected: m.selected, samples: m.samples } : m;
	});
	return { file: { version: SAMPLES_FILE_VERSION, mappings }, applied, hadEntry };
}

/** Story 73: one sample of rpcn-test's `samples@1` file (its expected output is not kept). */
export interface TestSample {
	readonly name: string;
	readonly input: unknown;
}

/** Story 73: rpcn-test's `samples@1` file: per bare `.blobl` file name, its samples in order. */
export interface TestSamplesFile {
	readonly pipeline: string;
	readonly mappings: ReadonlyMap<string, readonly TestSample[]>;
}

const TEST_SAMPLES_KEYS = ['format', 'pipeline', 'mappings'];

/**
 * Story 73: parses rpcn-test's `samples@1` file (`assets/rpcn-skills/skills/rpcn-test/references/
 * samples-format.md`): exactly `format` (`samples@1`), `pipeline` and `mappings`; each key a bare
 * `.blobl` file name with a non-empty array of samples, each with a `name` unique in its mapping, an
 * `input`, and exactly one of `output` and `deleted: true`. `undefined` for any other text. Never throws.
 */
export function parseTestSamples(text: string): TestSamplesFile | undefined {
	let value: unknown;
	try {
		value = JSON.parse(text.replace(/^\uFEFF/, ''));
	} catch {
		return undefined;
	}
	if (!isObject(value) || Object.keys(value).length !== TEST_SAMPLES_KEYS.length || !TEST_SAMPLES_KEYS.every((k) => k in value)) {
		return undefined;
	}
	if (value.format !== 'samples@1' || typeof value.pipeline !== 'string' || !isObject(value.mappings)) {
		return undefined;
	}
	const mappings = new Map<string, TestSample[]>();
	for (const [key, list] of Object.entries(value.mappings)) {
		if (!/^[^/\\]+\.blobl$/.test(key) || !Array.isArray(list) || list.length === 0) {
			return undefined;
		}
		const names = new Set<string>();
		const samples: TestSample[] = [];
		for (const s of list) {
			if (!isObject(s) || typeof s.name !== 'string' || names.has(s.name) || !('input' in s)) {
				return undefined;
			}
			const rest = Object.keys(s).filter((k) => k !== 'name' && k !== 'input');
			if (rest.length !== 1 || (rest[0] !== 'output' && !(rest[0] === 'deleted' && s.deleted === true))) {
				return undefined;
			}
			names.add(s.name);
			samples.push({ name: s.name, input: s.input });
		}
		mappings.set(key, samples);
	}
	return { pipeline: value.pipeline, mappings };
}

/** Story 73: a `samples@1` input as a sample's content: a string as its raw text, any other value as JSON (2-space indentation). */
export function testSampleContent(input: unknown): string {
	return typeof input === 'string' ? input : JSON.stringify(input, null, 2);
}

/** Story 73: the name a test sample with no usable name gets. */
export const TEST_SAMPLE_FALLBACK_NAME = 'test sample';

/**
 * Story 73: appends `samples` to `ref`'s entry in `file` (`undefined`: no file yet), each with no
 * metadata, named by `freeSampleName` (a taken name gets a suffix). Existing samples and `selected`
 * are unchanged (a new entry has none selected). `added`: the new samples' names, in order.
 */
export function appendSamples(
	file: SamplesFile | undefined, ref: SampleRef, samples: readonly { readonly name: string; readonly content: string }[],
): { readonly file: SamplesFile | undefined; readonly added: readonly string[] } {
	if (samples.length === 0) {
		return { file, added: [] };
	}
	const i = indexOf(file, ref);
	const mappings = file?.mappings ?? [];
	const entry: SampleEntry = i >= 0
		? mappings[i]
		: { ...(ref.label !== undefined ? { label: ref.label } : { path: ref.path }), selected: null, samples: [] };
	const all: BloblangSample[] = [...entry.samples];
	const added: string[] = [];
	for (const s of samples) {
		const base = s.name.trim() === '' ? TEST_SAMPLE_FALLBACK_NAME : s.name.trim();
		const name = freeSampleName(base, all);
		all.push({ name, content: s.content, meta: {} });
		added.push(name);
	}
	const next: SampleEntry = { ...entry, samples: all };
	const rest = i >= 0 ? mappings.map((m, j) => (j === i ? next : m)) : [...mappings, next];
	return { file: { version: SAMPLES_FILE_VERSION, mappings: rest }, added };
}
