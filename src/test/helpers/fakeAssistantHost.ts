// A scripted, in-memory `AssistantHost` (story 8.1, AD-26): the integration suites run the assistant
// view against it without the SDK or a model. Each run plays `script` in order:
//   { emit }         sends one event;
//   { write }        story 8.12: the file's snapshot first (`fileChanging`, the first write to it in the run
//                    only), then writes it in the run's workspace folder and sends its `fileWritten`
//                    (`content` `null`: deletes it instead);
//   { waitAnswer }   waits for `answer(id, …)` of the question it names (send the `question` first);
//   { waitApproval } waits for `approve(id, …)`; story 8.5: with a `sessionKey`, it first sends the
//                    approval itself (`summary`, `stepId`), unless the view's session memory holds the
//                    key (`isRemembered`): then a `remembered` event, and no wait (story 14: `tool`, the
//                    approval's tool; default `Bash`);
//   { edit }         story 14: an approval-gated Edit, as the SDK host plays one that asks: the file's snapshot
//                    (its first write in the run), an `approval` (tool `Edit`, no session key, the hunk as
//                    `edit`), then on Apply (`once`, `session`) the hunk replaced in the file and its
//                    `fileWritten`; on Skip nothing is written;
//   { delayMs }      waits that long.
// Story 8.7: `authorScript()` plays rpcn-author building a pipeline from a ready note, with its lint rounds
// (`lintRound`) and an optional Deviations row. Story 9: `testScript(verdict)` plays rpcn-test writing its
// test cases file and `<name>.test-report.md` (`testReport`) with that verdict.
// Story 13: `describeScript()` plays rpcn-design's describe mode writing `<name>.design.md` beside a hand-written
// pipeline (never the pipeline); `explainScript()` an explain run that reads and answers. Story 14:
// `changeScript()` plays rpcn-author's change mode on an attached pipeline: one gated Edit per hunk, an optional
// Deviations row on the note, and its lint rounds.
// Story 6: each run first sends its `session` (the request's `sessionId`, else a new id), as the SDK host
// does from its init message.
// A script that ends without a `result` or `error` gets `{ result, stopped: false }`. `cancel` stops the
// script where it is: the open wait is refused and the run's last event is `{ result, stopped: true }`.
// Every run is recorded (its config, request, answers, approvals, events). No vscode or SDK import.

import * as fs from 'fs';
import * as path from 'path';
import { snapshotOf } from '../../adapters/assistant/snapshot';
import type {
	ApprovalDecision, AssistantAnswers, AssistantEvent, AssistantHost, AssistantHostConfig, AssistantHostFactory, AssistantListener, AssistantQuestion, AssistantRequest,
} from '../../adapters/assistant/host';

export type FakeAssistantStep =
	| { readonly emit: AssistantEvent }
	| { readonly write: { readonly file: string; readonly content: string | Buffer | null } }
	| { readonly waitAnswer: string }
	| { readonly waitApproval: string; readonly sessionKey?: string | null; readonly summary?: string; readonly stepId?: string; readonly detail?: string; readonly tool?: string }
	| { readonly edit: { readonly id: string; readonly file: string; readonly oldString: string; readonly newString: string; readonly stepId?: string } }
	| { readonly delayMs: number };

/** Spike 65 run 2's two questions, as `rpcn-design` asked them (the pick marked "(My pick)", not first). */
export const RUN_2_QUESTIONS: readonly AssistantQuestion[] = [
	{
		question: 'Do orders need to reach the API in order?', header: 'Ordering', multiSelect: false,
		options: [
			{ label: 'Per customer_id', description: 'Keep each customer\'s orders in order' },
			{ label: 'No ordering (My pick)', description: 'Fastest; the API does not depend on order' },
			{ label: 'Overall', description: 'One at a time, in topic order' },
		],
	},
	{
		question: 'What should happen to duplicate orders?', header: 'Duplicates', multiSelect: false,
		options: [
			{ label: 'No dedupe (My pick)', description: 'At-least-once; the API tolerates a repeat' },
			{ label: 'Dedupe on order id', description: 'A cache keyed on the order id' },
			{ label: 'API dedupes on id', description: 'Rely on the API' },
		],
	},
];

/**
 * A `ready` design note as `rpcn-design` writes one (its handoff header; the body shortened). Story 6:
 * `decisions`, its Open decisions section's bullets (`[]`: `None.`; absent: no such section).
 */
export function readyNote(pipeline: string, status = 'ready', decisions?: readonly string[]): string {
	const open = decisions === undefined ? '' : `\n## Open decisions\n\n${decisions.length === 0 ? 'None.' : decisions.map((d) => `- ${d}`).join('\n')}\n\n## Deviations\n\n| section | what | why | date | resolved |\n|---|---|---|---|---|\n`;
	return `---\nartifact: design\nformat: design@1\npipeline: ${pipeline}\nstatus: ${status}\nproduced_by: rpcn-design@0.1.0\nrpcn_version: 4.112.0\ninputs: []\nupdated: 2026-11-24\n---\n\n# ${pipeline}\n\nA fake note.\n${open}`;
}

/** Story 6: a draft note's open decisions: one blocking, two non-blocking with their picks. */
export const DRAFT_DECISIONS: readonly string[] = [
	'[non-blocking] Should the DLQ keep the HTTP error? Picked: yes, as metadata.',
	'[blocking] Where should orders the API refuses go.',
	'[non-blocking] Batch the posts? Picked: no batching.',
];

/** Story 6: rpcn-design's existing-note question (update it or leave it). */
export const EXISTING_NOTE_QUESTION: readonly AssistantQuestion[] = [{
	question: 'orders_to_api.design.md already exists. Update it, or leave it as it is?', header: 'Existing note', multiSelect: false,
	options: [
		{ label: 'Update it', description: 'Re-run the design with this request as the change' },
		{ label: 'Leave it (My pick)', description: 'End here; nothing is written' },
	],
}];

/** Story 8.12: a step row begins. */
export const step = (id: string, label: string): FakeAssistantStep => ({ emit: { type: 'step', id, label } });
/** Story 8.12: a step row ends. */
export const stepDone = (id: string, ok = true, result = ''): FakeAssistantStep => ({ emit: { type: 'stepDone', id, ok, result } });
/** Story 8.12: a piece of the reply. */
export const reply = (text: string): FakeAssistantStep => ({ emit: { type: 'reply', text } });

/** The happy path: the skill and its check as steps, the two questions, then the note written, the reply, and the run done. */
export function happyScript(pipeline = 'orders_to_api'): FakeAssistantStep[] {
	return [
		step('s1', 'Running the rpcn-design skill'),
		stepDone('s1'),
		step('s2', 'Checking with rpcn_check binary'),
		stepDone('s2', true, 'ok · 4.112.0'),
		step('s3', 'Asking 2 questions'),
		{ emit: { type: 'question', id: 'q1', questions: RUN_2_QUESTIONS } },
		{ waitAnswer: 'q1' },
		stepDone('s3'),
		step('s4', `Writing ${pipeline}.design.md`),
		{ write: { file: `${pipeline}.design.md`, content: readyNote(pipeline) } },
		stepDone('s4', true, 'written'),
		reply(`The design note **${pipeline}.design.md** is \`ready\`.`),
		{ emit: { type: 'result', stopped: false, text: 'The design note is ready.' } },
	];
}

/** Story 8.7: a lint round: its step (with the file it lints, as the SDK host names it) and its end, clean or with `errors`. */
export function lintRound(id: string, file: string, errors = 0, first = 'field nope not recognised'): FakeAssistantStep[] {
	return [
		{ emit: { type: 'step', id, label: 'Checking with rpcn_check lint', lint: file } },
		{ emit: { type: 'stepDone', id, ok: errors === 0, result: `${errors} error${errors === 1 ? '' : 's'}`, lint: { errors, first: errors === 0 ? null : first } } },
	];
}

/** Story 8.7: a pipeline as rpcn-author writes one (plain YAML, the secrets as `${ENV_VAR}`). */
export const AUTHOR_PIPELINE = 'input:\n  kafka_franz:\n    seed_brokers: [ "${BROKERS}" ]\n    topics: [ orders ]\noutput:\n  stdout: {}\n';

/**
 * Story 8.7: rpcn-author building `<pipeline>.yaml` from its note: the skill, the pipeline, a mapping and
 * `.env.example` written (in `dir`, workspace-relative), then a lint round per entry of `rounds` (each its
 * error count: `[0]` clean in round 1), the reply, and the run done. `deviation`: a Deviations row the run
 * appends to the note (written whole, as an Edit leaves it).
 */
export function authorScript(options: {
	readonly pipeline?: string; readonly dir?: string; readonly rounds?: readonly number[]; readonly note?: string; readonly deviation?: string; readonly workspace?: string;
} = {}): FakeAssistantStep[] {
	const name = options.pipeline ?? 'x';
	const at = (f: string) => (options.dir ? `${options.dir}/${f}` : f);
	const abs = (f: string) => (options.workspace ? path.join(options.workspace, at(f)) : at(f));
	const out: FakeAssistantStep[] = [
		step('a1', 'Running the rpcn-author skill'),
		stepDone('a1'),
		step('a2', `Writing ${at(`${name}.yaml`)}`),
		{ write: { file: at(`${name}.yaml`), content: AUTHOR_PIPELINE } },
		stepDone('a2', true, 'written'),
		step('a3', `Writing ${at(`${name}.shape.blobl`)}`),
		{ write: { file: at(`${name}.shape.blobl`), content: 'root = this\n' } },
		stepDone('a3', true, 'written'),
		step('a4', `Writing ${at('.env.example')}`),
		{ write: { file: at('.env.example'), content: 'BROKERS=\n' } },
		stepDone('a4', true, 'written'),
	];
	if (options.deviation !== undefined && options.note !== undefined) {
		out.push(step('a5', `Writing ${at(`${name}.design.md`)}`), { write: { file: at(`${name}.design.md`), content: `${options.note}${options.deviation}\n` } }, stepDone('a5', true, 'edited'));
	}
	(options.rounds ?? [0]).forEach((errors, i) => out.push(...lintRound(`l${i + 1}`, abs(`${name}.yaml`), errors)));
	out.push(reply(`Built **${at(`${name}.yaml`)}** from the note.`), { emit: { type: 'result', stopped: false, text: 'Built.' } });
	return out;
}

/**
 * Story 9: a test report as rpcn-test writes one (`test-report@2`; the sections shortened): `verdict` on
 * the Summary's `**Verdict:**` line (`null`: no such line), one numbered Proposed changes item per entry
 * of `changes` (each with its cause and a `diff` block), the header's `status`. Epic 9, story 2: `unitTests`, the
 * Summary's `- Unit tests: <unitTests>` line (`3 passed, 0 failed`, `not run`; absent: no such line).
 */
export function testReport(verdict: string | null, changes: readonly string[] = [], status = 'ready', pipeline = 'x', unitTests?: string): string {
	const items = changes.length === 0 ? 'None.' : changes.map((c, i) => `${i + 1}. ${c}\n   Cause: it fails.\n\n\`\`\`diff\n--- a/${pipeline}.yaml\n+++ b/${pipeline}.yaml\n@@ -1,1 +1,1 @@\n-1. not an item\n+2. not an item\n\`\`\``).join('\n\n');
	return `---\nartifact: test-report\nformat: test-report@2\npipeline: ${pipeline}\nstatus: ${status}\nproduced_by: rpcn-test@0.1.0\nrpcn_version: 4.112.0\ninputs:\n  - file: ${pipeline}.yaml\n    sha256: 0000\nupdated: 2026-12-01\n---\n\n# ${pipeline}: test report\n\n## Summary\n\n${verdict === null ? '' : `**Verdict:** ${verdict}\n`}\n- Lint: 0 errors\n${unitTests === undefined ? '' : `- Unit tests: ${unitTests}\n`}- Proposed changes: ${changes.length}\n\n## Lint\n\n0 errors.\n\n## Proposed changes\n\n${items}\n`;
}

/** Story 9: two proposed changes, as a failing report lists them. */
export const FAIL_CHANGES: readonly string[] = ['Fix the total in x.shape.blobl (Bloblang samples).', 'Key DLQ messages by customer_id (Design check: Delivery and ordering).'];

/**
 * Story 9: rpcn-test testing `<pipeline>.yaml`: the skill, a lint round, the test cases file and the report
 * (its verdict; a `fail` with `FAIL_CHANGES`) written beside the pipeline (`dir`, workspace-relative), the
 * reply, and the run done. Epic 9, story 2: `testCases`, the test file's content (`null`: not written, as for an
 * existing one); `unitTests`, the report's Summary line.
 */
export function testScript(verdict: 'pass' | 'fail' | null, options: {
	readonly pipeline?: string; readonly dir?: string; readonly report?: string; readonly testCases?: string | null; readonly unitTests?: string;
} = {}): FakeAssistantStep[] {
	const name = options.pipeline ?? 'x';
	const at = (f: string) => (options.dir ? `${options.dir}/${f}` : f);
	return [
		step('t1', 'Running the rpcn-test skill'),
		stepDone('t1'),
		...(options.testCases === null ? [] : [
			step('t2', `Writing ${at(`${name}_benthos_test.yaml`)}`),
			{ write: { file: at(`${name}_benthos_test.yaml`), content: options.testCases ?? 'tests: []\n' } },
			stepDone('t2', true, 'written'),
		]),
		step('t3', `Writing ${at(`${name}.test-report.md`)}`),
		{ write: { file: at(`${name}.test-report.md`), content: options.report ?? testReport(verdict, verdict === 'fail' ? FAIL_CHANGES : [], 'ready', name, options.unitTests) } },
		stepDone('t3', true, 'written'),
		reply(`The verdict is **${verdict ?? 'unknown'}**: see ${at(`${name}.test-report.md`)}.`),
		{ emit: { type: 'result', stopped: false, text: 'Tested.' } },
	];
}

/** Story 13: a hand-written pipeline with no note (Ask RPCN Assistant attaches it). */
export const HAND_WRITTEN_PIPELINE = 'input:\n  kafka_franz:\n    seed_brokers: [ "${BROKERS}" ]\n    topics: [ orders ]\npipeline:\n  processors:\n    - mapping: root = this\noutput:\n  stdout: {}\n';

/**
 * Story 13: rpcn-design's describe mode on `<dir>/<pipeline>.yaml` (`dir` workspace-relative): it reads the
 * pipeline, checks its components, writes `<dir>/<pipeline>.design.md` (`status`) and replies; the pipeline
 * itself is never written.
 */
export function describeScript(options: { readonly pipeline?: string; readonly dir?: string; readonly workspace?: string; readonly status?: string } = {}): FakeAssistantStep[] {
	const name = options.pipeline ?? 'a';
	const at = (f: string) => (options.dir ? `${options.dir}/${f}` : f);
	const abs = (f: string) => (options.workspace ? path.join(options.workspace, at(f)) : at(f));
	return [
		step('d1', 'Running the rpcn-design skill'),
		stepDone('d1'),
		{ emit: { type: 'step', id: 'd2', label: `Reading ${at(`${name}.yaml`)}`, readPath: abs(`${name}.yaml`) } },
		stepDone('d2', true, 'read'),
		step('d3', 'Checking with rpcn_check fields'),
		stepDone('d3', true, 'ok'),
		step('d4', `Writing ${at(`${name}.design.md`)}`),
		{ write: { file: at(`${name}.design.md`), content: readyNote(name, options.status ?? 'ready', []) } },
		stepDone('d4', true, 'written'),
		reply(`The design note **${at(`${name}.design.md`)}** describes the pipeline as it is.`),
		{ emit: { type: 'result', stopped: false, text: 'Described.' } },
	];
}

/** Story 13: an explain run: it reads the pipeline and answers; nothing is written. */
export function explainScript(options: { readonly pipeline?: string; readonly dir?: string; readonly workspace?: string } = {}): FakeAssistantStep[] {
	const name = options.pipeline ?? 'a';
	const at = (f: string) => (options.dir ? `${options.dir}/${f}` : f);
	const abs = (f: string) => (options.workspace ? path.join(options.workspace, at(f)) : at(f));
	return [
		{ emit: { type: 'step', id: 'e1', label: `Reading ${at(`${name}.yaml`)}`, readPath: abs(`${name}.yaml`) } },
		stepDone('e1', true, 'read'),
		reply(`It reads \`orders\` from Kafka and prints each message (${at(`${name}.yaml`)}).`),
		{ emit: { type: 'result', stopped: false, text: 'Explained.' } },
	];
}

/** Story 86: rpcn-explain's labelled answer (a claim from the binary, a curated fact, one from source, one not known, and its issue text block). */
export const ASK_REPLY = 'The redpanda cache writes each key to its topic [binary 4.123.0], lets a dedupe\'s repeats through [curated fact dedupe-redpanda-lets-repeats-through 4.100.0–4.123.0], compacted [source connect internal/impl/redpanda/cache.go], and never expires one [not known].\n\n```text\nrpcn-explain: is a redpanda cache entry ever expired?\n```\n';
/** Story 86 OFFLINE: the same answer when `source` could not fetch: its claims not known. */
export const ASK_OFFLINE_REPLY = 'The redpanda cache writes each key to its topic [binary 4.123.0]; whether it is compacted, or ever expires one, is [not known] (source could not be fetched).\n';

/**
 * Story 86: an `/ask` run (rpcn-explain): the skill, its `binary` and `source` checks (`offline`: the source fetch fails,
 * no network), then its reply as the skill writes it.
 */
export function askScript(options: { readonly offline?: boolean } = {}): FakeAssistantStep[] {
	return [
		step('k1', 'Running the rpcn-explain skill'), stepDone('k1'),
		step('k2', 'Checking with rpcn_check binary'), stepDone('k2', true, 'redpanda-connect 4.123.0'),
		step('k3', 'Checking with rpcn_check source'), stepDone('k3', !options.offline, options.offline ? 'could not reach GitHub' : 'cache.go'),
		reply(options.offline ? ASK_OFFLINE_REPLY : ASK_REPLY),
		{ emit: { type: 'result', stopped: false, text: 'Answered.' } },
	];
}

/** Story 14: a hand-written pipeline with test orders to drop (`/change drop test orders`). */
export const CHANGE_PIPELINE = 'input:\n  kafka_franz:\n    seed_brokers: [ "${BROKERS}" ]\n    topics: [ orders ]\npipeline:\n  processors:\n    - mapping: root = this\noutput:\n  stdout: {}\n';
/** Story 14: the two hunks `changeScript` asks to apply: a filter after the mapping, and a label on the output. */
export const CHANGE_HUNKS = [
	{ oldString: '    - mapping: root = this\n', newString: '    - mapping: root = this\n    - mapping: root = if this.test == true { deleted() }\n' },
	{ oldString: 'output:\n  stdout: {}\n', newString: 'output:\n  label: out\n  stdout: {}\n' },
] as const;
/** Story 14: the Deviations row a change's departure adds. */
export const CHANGE_DEVIATION = '| Outputs | drops test orders | the user asked | 2026-12-05 | no |';

/**
 * Story 14: rpcn-author's change mode on `<dir>/<pipeline>.yaml` (`dir` workspace-relative): the skill, a Read,
 * one gated Edit per entry of `hunks` (approval ids `edit-1`, `edit-2`, …), with `deviation` the row appended
 * after the note's Deviations table (`note`: the note as it is on disk; written whole, as its Edit leaves it),
 * then a lint round per entry of `rounds` on the pipeline, the reply, and the run done.
 */
export function changeScript(options: {
	readonly pipeline?: string; readonly dir?: string; readonly workspace?: string; readonly hunks?: readonly { readonly oldString: string; readonly newString: string }[];
	readonly rounds?: readonly number[]; readonly note?: string; readonly deviation?: string;
} = {}): FakeAssistantStep[] {
	const name = options.pipeline ?? 'p';
	const at = (f: string) => (options.dir ? `${options.dir}/${f}` : f);
	const abs = (f: string) => (options.workspace ? path.join(options.workspace, at(f)) : at(f));
	const out: FakeAssistantStep[] = [
		step('c1', 'Running the rpcn-author skill'),
		stepDone('c1'),
		{ emit: { type: 'step', id: 'c2', label: `Reading ${at(`${name}.yaml`)}`, readPath: abs(`${name}.yaml`) } },
		stepDone('c2', true, 'read'),
	];
	(options.hunks ?? CHANGE_HUNKS).forEach((h, i) => {
		const id = `ce${i + 1}`;
		out.push(step(id, `Editing ${at(`${name}.yaml`)}`), { edit: { id: `edit-${i + 1}`, file: at(`${name}.yaml`), oldString: h.oldString, newString: h.newString, stepId: id } }, stepDone(id, true, ''));
	});
	if (options.deviation !== undefined && options.note !== undefined) {
		const sep = '|---|---|---|---|---|';
		out.push(step('cn', `Editing ${at(`${name}.design.md`)}`), { write: { file: at(`${name}.design.md`), content: options.note.replace(sep, `${sep}\n${options.deviation}`) } }, stepDone('cn', true, 'edited'));
	}
	(options.rounds ?? [0]).forEach((errors, i) => out.push(...lintRound(`cl${i + 1}`, abs(`${name}.yaml`), errors)));
	out.push(reply(`Changed **${at(`${name}.yaml`)}**.`), { emit: { type: 'result', stopped: false, text: 'Changed.' } });
	return out;
}

let sessions = 0;

export class FakeAssistantHost implements AssistantHost {
	readonly requests: AssistantRequest[] = [];
	readonly events: AssistantEvent[] = [];
	readonly answers = new Map<string, AssistantAnswers | undefined>();
	readonly approvals = new Map<string, ApprovalDecision>();
	cancelled = false;
	private readonly snapshotted = new Set<string>();
	private waiting: { readonly id: string; readonly resolve: () => void } | undefined;
	private stopped = false;

	constructor(readonly config: AssistantHostConfig, private readonly script: readonly FakeAssistantStep[]) {}

	async start(request: AssistantRequest, listener: AssistantListener): Promise<void> {
		this.requests.push(request);
		let ended = false;
		const emit = (event: AssistantEvent) => {
			if (ended) {
				return;
			}
			ended = event.type === 'result' || event.type === 'error';
			this.events.push(event);
			listener(event);
		};
		emit({ type: 'session', id: request.sessionId ?? `fake-session-${String(++sessions).padStart(4, '0')}` });
		for (const step of this.script) {
			if (this.stopped || ended) {
				break;
			}
			if ('emit' in step) {
				emit(step.emit);
			} else if ('write' in step) {
				const file = path.resolve(this.config.workspace, step.write.file);
				if (!this.snapshotted.has(file)) {
					this.snapshotted.add(file);
					const snapshot = await snapshotOf(file);
					if (snapshot) {
						emit(snapshot);
					}
				}
				if (step.write.content === null) {
					fs.rmSync(file, { force: true });
				} else {
					fs.mkdirSync(path.dirname(file), { recursive: true });
					fs.writeFileSync(file, step.write.content);
				}
				emit({ type: 'fileWritten', path: file });
			} else if ('waitAnswer' in step) {
				await this.wait(step.waitAnswer, () => this.answers.has(step.waitAnswer));
			} else if ('waitApproval' in step) {
				if (step.sessionKey !== undefined) {
					const stepId = step.stepId ? { stepId: step.stepId } : {};
					if (step.sessionKey !== null && this.config.isRemembered?.(step.sessionKey) === true) {
						emit({ type: 'remembered', sessionKey: step.sessionKey, ...stepId });
						continue;
					}
					emit({
						type: 'approval', id: step.waitApproval, tool: step.tool ?? 'Bash', summary: step.summary ?? `use ${step.waitApproval}`, sessionKey: step.sessionKey,
						...(step.detail ? { detail: step.detail } : {}), ...stepId,
					});
				}
				await this.wait(step.waitApproval, () => this.approvals.has(step.waitApproval));
			} else if ('edit' in step) {
				const e = step.edit;
				const file = path.resolve(this.config.workspace, e.file);
				if (!this.snapshotted.has(file)) {
					this.snapshotted.add(file);
					const snapshot = await snapshotOf(file);
					if (snapshot) {
						emit(snapshot);
					}
				}
				emit({
					type: 'approval', id: e.id, tool: 'Edit', summary: `write ${file}`, sessionKey: null, detail: file, edit: { oldString: e.oldString, newString: e.newString },
					...(e.stepId ? { stepId: e.stepId } : {}),
				});
				await this.wait(e.id, () => this.approvals.has(e.id));
				const decision = this.approvals.get(e.id);
				if (!this.stopped && (decision === 'once' || decision === 'session')) {
					const text = fs.readFileSync(file, 'utf8');
					fs.writeFileSync(file, text.replace(e.oldString, () => e.newString));
					emit({ type: 'fileWritten', path: file });
				}
			} else {
				await new Promise((r) => setTimeout(r, step.delayMs));
			}
		}
		emit(this.stopped ? { type: 'result', stopped: true } : { type: 'result', stopped: false });
	}

	answer(id: string, answers: AssistantAnswers | undefined): void {
		this.answers.set(id, answers);
		if (this.waiting?.id === id) {
			this.waiting.resolve();
		}
	}

	approve(id: string, decision: ApprovalDecision): void {
		this.approvals.set(id, decision);
		if (this.waiting?.id === id) {
			this.waiting.resolve();
		}
	}

	cancel(): void {
		this.cancelled = true;
		this.stopped = true;
		this.waiting?.resolve();
	}

	/** Whether the run waits on `id` now. */
	isWaitingOn(id: string): boolean {
		return this.waiting?.id === id;
	}

	private wait(id: string, done: () => boolean): Promise<void> {
		if (done() || this.stopped) {
			return Promise.resolve();
		}
		return new Promise((resolve) => {
			this.waiting = {
				id, resolve: () => {
					this.waiting = undefined;
					resolve();
				},
			};
		});
	}
}

/** The factory a suite hands the view: every run gets a new host playing `script`. */
export class FakeAssistantHosts {
	readonly made: FakeAssistantHost[] = [];

	constructor(public script: readonly FakeAssistantStep[]) {}

	readonly factory: AssistantHostFactory = (config) => {
		const host = new FakeAssistantHost(config, this.script);
		this.made.push(host);
		return host;
	};

	get last(): FakeAssistantHost | undefined {
		return this.made[this.made.length - 1];
	}
}
