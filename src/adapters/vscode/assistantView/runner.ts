// Story 83: the view's run core (split out of `assistantView.ts`): a request's checks and its claim (`run`), the run
// itself (`runClaimed`: the host made, started and ended), a turn added and ended (its files, its build's lint and
// Deviations rows, the built pipeline and its graph opened), the host's events mapped onto the turn (`event`), Stop,
// the conversation's agent session and its files (story 6), and New conversation. It reads and writes the one turn
// store (`turnStore.ts`) the view and its `ViewContext` hold; it owns the claim, the run going, the host, and the
// session ids. The modules it calls come as constructor arguments; the view's test seams (the host factory and the
// idle timeout) through accessors, read as each run starts.

import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import {
	COMMAND_HINTS, COMMAND_SKILLS, existingTestsText, NO_EXPLAIN_SKILL_TEXT, formatDuration, lintRoundLabel, MAX_LINT_REVISIONS, MAX_TURNS, parseCommand,
	type AssistantCommand, type AssistantMode, type AssistantOutcome, type AssistantStatus,
} from '../../../shared/assistantProtocol';
import { errorText } from '../../../shared/errorText';
import { addedDeviations, isDesignNote } from '../../../core/designNote';
import { testFileOf } from '../../../core/testCases';
import { noteOfFile } from '../assistantStage';
import { deleteSession, recordSession, staleSessions } from '../../assistant/env';
import { hasExplainSkill, type AssistantEvent, type AssistantHost, type AssistantHostFactory } from '../../assistant/host';
import { isInside, relativePosix } from '../../assistant/rules';
import { hostOf } from '../assistantAccess';
import type { Approvals } from './approvals';
import type { Attachment } from './attachment';
import { canStart, type Gating } from './gating';
import type { Review } from './review';
import type { StageStrip } from './stageStrip';
import { showGraphOf } from './turnActions';
import { addReply, addStep, foundNote, readNote, readReport, recordDecision, stepApproval, stepDuration, turnNote, turnPipeline } from './turns';
import { dropTurn, findTurn, nextStepId, type TurnStore } from './turnStore';
import { times } from './turnView';
import { existingTestFile, firstMissingFolder, isTestCommand, readBytes, readText, reportOfPipeline, turnFiles } from './viewFiles';
import type { AssistantRunOutcome, AssistantRunStart, FixTarget, Turn, ViewContext } from './viewTypes';

/** The modules the runner calls (the view's own, built before it). */
export interface RunnerModules {
	readonly gating: Gating;
	readonly stage: StageStrip;
	readonly approvals: Approvals;
	readonly review: Review;
	readonly attachments: Attachment;
}

/** The view's test seams the runner reads as it needs them (never a copy: a later `setHostFactory` or `idleTimeoutMs` takes effect). */
export interface RunnerSeams {
	/** The factory each run's host is made with. */
	factory(): AssistantHostFactory;
	/** Review 8: the idle timeout handed to each run's host (`undefined`: the host's 5 minutes). */
	idleTimeoutMs(): number | undefined;
}

export class Runner {
	/** How many runs started (the view's test seam: "nothing starts"). */
	private started = 0;
	/** Review 2: a run is claimed (from the first line of `run`, before any await) until it ends. */
	private claim = false;
	/** Story 8.12: the claimed run, until it ends (New conversation waits for it). */
	private going: Promise<AssistantRunOutcome> | undefined;
	private host: AssistantHost | undefined;
	/** Story 6: the conversation's agent session (the host's `session` event), resumed by each later Send. */
	private sessionId: string | undefined;
	/** Story 6: earlier sessions of this conversation a resume replaced (deleted once the run ends). */
	private readonly retiredSessions = new Set<string>();
	private readonly gating: Gating;
	private readonly stage: StageStrip;
	private readonly approvals: Approvals;
	private readonly review: Review;
	private readonly attachments: Attachment;

	constructor(
		private readonly ctx: Pick<ViewContext, 'options' | 'post' | 'mask' | 'now' | 'refreshStage'>,
		private readonly store: TurnStore,
		modules: RunnerModules,
		private readonly seams: RunnerSeams,
	) {
		this.gating = modules.gating;
		this.stage = modules.stage;
		this.approvals = modules.approvals;
		this.review = modules.review;
		this.attachments = modules.attachments;
	}

	/** Review 2: whether a run is claimed. */
	get claimed(): boolean {
		return this.claim;
	}

	/** The host of the run going now. */
	get currentHost(): AssistantHost | undefined {
		return this.host;
	}

	/** How many runs started. */
	get runsStarted(): number {
		return this.started;
	}

	/** The run going now cancelled (nothing logged; the view's dispose). */
	cancel(): void {
		this.host?.cancel();
	}

	/** Stops the run (nothing when none runs). */
	stop(): void {
		if (this.host) {
			this.ctx.options.log('Assistant: Stop.');
			this.host.cancel();
		}
	}

	/**
	 * Runs one message (its slash command, else `command`; story 8.12: `design` runs `rpcn-design`; story
	 * 8.7: `build` runs `rpcn-author` on the stage's note, with or without text after it, while the stage's
	 * build hint is none); settles when the run ends (or did not start). Never throws. Story 13: `start`, a
	 * describe or explain run on the attached pipeline (a start chip); with a pipeline attached, a message with
	 * no slash command is an explain run. Story 86: `/ask <question>` runs rpcn-explain (the host's `ask` mode) on the
	 * question as typed: never on the attached pipeline (none needed, none named; the attachment stays), and only with
	 * a skills copy that has rpcn-explain (else `NO_EXPLAIN_SKILL_TEXT`, and no run).
	 */
	run(request: string, command: AssistantCommand = 'design', fromTurn?: string, start?: AssistantRunStart): Promise<AssistantRunOutcome> {
		const text = request.trim();
		const parsed = parseCommand(text);
		const cmd = parsed.command ?? command;
		const fix = cmd === 'change' ? start?.fix : undefined;
		// Story 72: a fix runs on its report's pipeline, which must be in the folder.
		if (fix && this.stage.testHintOf(fix.pipeline) !== null) {
			this.ctx.options.log(`Assistant: Fix from the report has no pipeline in the workspace folder (${this.stage.testHintOf(fix.pipeline)})`);
			this.ctx.post();
			return Promise.resolve('disabled');
		}
		// Story 14: `/change` needs an attached pipeline in the folder (NO_PIPELINE: the hint, no run).
		if (cmd === 'change' && !fix && this.attachments.changeHint() !== null) {
			this.ctx.options.log(`Assistant: /change has no attached pipeline in the workspace folder (${this.attachments.changeHint()})`);
			this.ctx.post();
			return Promise.resolve('disabled');
		}
		if (!parsed.rest && cmd !== 'build' && !isTestCommand(cmd)) {
			return Promise.resolve('empty');
		}
		if (COMMAND_HINTS[cmd] !== null) {
			return Promise.resolve('disabled');
		}
		// Story 13: with a pipeline attached, a message with no slash command explains it.
		// A `/design` follow-up after a describe turn on the attachment stays in describe (its rules and its note).
		const describing = this.attachments.file !== undefined && parsed.command === 'design' && this.store.turns.some((t) => t.mode === 'describe' && t.describedPipeline === this.attachments.file);
		const mode = start?.mode ?? (this.attachments.file && parsed.command === null && cmd === 'design' && fromTurn === undefined ? 'explain' : describing ? 'describe' : undefined);
		if (mode !== undefined && this.attachments.attachHint() !== null) {
			this.ctx.options.log(`Assistant: ${mode} has no attached pipeline in the workspace folder (${this.attachments.attachHint()})`);
			this.ctx.post();
			return Promise.resolve('disabled');
		}
		// Story 8.7: the state's build hint, from the stage's note as it is on disk now (a chip: its own turn's note).
		if (cmd === 'build') {
			let hint: string | null;
			if (fromTurn !== undefined) {
				hint = this.stage.noteBuildHint(turnNote(this.turn(fromTurn)));
			} else {
				this.stage.computeStage();
				hint = this.stage.cache.buildHint;
			}
			if (hint !== null) {
				this.ctx.post();
				return Promise.resolve('disabled');
			}
		}
		// Story 9: the state's test hint, from the stage's pipeline as it is on disk now (a turn's: its own pipeline).
		// Epic 9, story 2: `/unittests` as `/test`.
		if (isTestCommand(cmd)) {
			let hint: string | null;
			if (fromTurn !== undefined) {
				hint = this.stage.testHintOf(turnPipeline(this.turn(fromTurn)));
			} else {
				this.stage.computeStage();
				hint = this.stage.cache.testHint;
			}
			if (hint !== null) {
				this.ctx.post();
				return Promise.resolve('disabled');
			}
		}
		// Review 2: claimed before the first await, released on every exit.
		if (this.claim) {
			return Promise.resolve('busy');
		}
		this.claim = true;
		const prompt = fix ? '' : mode !== undefined && start?.prompt !== undefined ? start.prompt : parsed.rest;
		const going = this.runClaimed(text, cmd, prompt, fromTurn, mode, fix).finally(() => {
			this.claim = false;
			if (this.going === going) {
				this.going = undefined;
			}
			// Story 13: an Ask RPCN Assistant made while the run went.
			this.attachments.attachPending();
		});
		this.going = going;
		return going;
	}

	private async runClaimed(text: string, command: AssistantCommand, prompt: string, fromTurn?: string, mode?: AssistantMode, fix?: FixTarget): Promise<AssistantRunOutcome> {
		await this.ctx.options.access.ready;
		const apiKey = await this.ctx.options.access.apiKey();
		// Review 1, 3: looked up again, and the skills path checked against the workspace, at each run's start.
		const runtime = this.gating.lookUp();
		// Story 10: the copy checked again (a deleted download is posted at once).
		this.gating.recheckSkills();
		const { state: access, skills } = this.gating.access();
		const binary = this.gating.binary();
		const workspace = this.gating.workspaceFolder();
		if (!canStart(access) || binary.kind !== 'ok' || !workspace || !apiKey || skills.kind === 'bad' || runtime.kind !== 'installed' || this.ctx.options.runtime.busy) {
			this.ctx.post();
			return this.ctx.options.runtime.busy ? 'runtimeInstalling' : access === 'ready' || access === 'unreachable' ? 'noAccess' : access;
		}
		// Story 8.7: a build runs from the stage's note (in the workspace folder the agent writes in).
		const note = command === 'build' ? (fromTurn !== undefined ? turnNote(this.turn(fromTurn)) : this.stage.stageNote()) : undefined;
		if (command === 'build' && (!note || !isInside(workspace, note) || this.stage.noteBuildHint(note) !== null)) {
			this.ctx.options.log('Assistant: /build has no ready note in the workspace folder to build from.');
			this.ctx.post();
			return 'disabled';
		}
		// Story 86: `/ask` needs rpcn-explain in the copy in use (a `path` or `latest` copy may not have it). The composer's
		// `/ask` hint says so first; this is the fallback (the copy changed since): logged, and nothing runs.
		if (command === 'ask' && !hasExplainSkill(skills.dir)) {
			this.ctx.options.log(`Assistant: /ask: ${NO_EXPLAIN_SKILL_TEXT}`);
			this.ctx.post();
			return 'disabled';
		}
		// Story 9: a test runs on the stage's pipeline (a turn's: its own), in the workspace folder the agent writes in.
		// Story 13: a describe or explain run, on the attached pipeline (story 14: and a change run).
		// Story 86: an ask run has no pipeline (`mode` is only a run on the attachment).
		// Epic 9, story 2: `/unittests` takes its pipeline as `/test` does.
		const changing = command === 'change';
		const testing = isTestCommand(command);
		// Story 72: a fix changes its report's pipeline (not the attachment's).
		const pipeline = testing ? (fromTurn !== undefined ? turnPipeline(this.turn(fromTurn)) : this.stage.stagePipeline()) : fix ? fix.pipeline : mode !== undefined || changing ? this.attachments.file : undefined;
		if ((testing || mode !== undefined || changing) && (!pipeline || !isInside(workspace, pipeline) || this.stage.testHintOf(pipeline) !== null)) {
			this.ctx.options.log(mode !== undefined || changing ? `Assistant: ${mode ?? 'change'} has no attached pipeline in the workspace folder.` : `Assistant: /${command} has no pipeline in the workspace folder to test.`);
			this.ctx.post();
			return 'disabled';
		}
		// Story 10: this window's runs use this downloaded copy (no other window's start removes it).
		if (skills.kind === 'latest') {
			this.ctx.options.skills?.recordUse(skills.sha);
		}
		const settings = this.ctx.options.access.settings();
		const turn = this.addTurn(command, text, workspace, settings.model, mode);
		if (note) {
			turn.noteFile = note;
		}
		if (mode === undefined && !changing) {
			turn.testPipeline = pipeline;
		}
		// Epic 9, story 2: a `/unittests` turn on a pipeline whose test file is there (rpcn-test only runs it).
		if (command === 'unittests') {
			turn.testFileExisted = existingTestFile(pipeline) !== undefined;
			if (turn.testFileExisted && pipeline) {
				this.ctx.options.log(`Assistant: ${this.ctx.mask(existingTestsText(path.basename(testFileOf(pipeline) ?? '')))}.`);
			}
		}
		// Story 14: a change turn's pipeline and its note (the Deviations rows it adds, its Open graph and /test).
		if (changing && pipeline) {
			turn.pipelineFile = pipeline;
			turn.fixReport = fix?.report;
			const own = noteOfFile(pipeline);
			if (own && isInside(workspace, own)) {
				turn.noteFile = own;
			}
		}
		// Story 13: a describe turn's pipeline, and its bytes now (its "unchanged" row compares them at the end).
		if (mode === 'describe' && pipeline) {
			turn.describedPipeline = pipeline;
			turn.describedBefore = readBytes(pipeline);
		}
		// Story 13: the start chips go once a run starts on the attachment.
		this.attachments.runStarted();
		// Story 8.3: an unreachable endpoint is not sticky: a new run tries again.
		this.ctx.options.access.runStarting();
		this.approvals.closeOpen();
		this.store.error = null;
		let host: AssistantHost;
		try {
			host = this.seams.factory()({
				...settings,
				apiKey,
				workspace,
				skillsDir: skills.dir,
				rpcnBinary: binary.path,
				runtime: runtime.files,
				storageDir: this.ctx.options.storageDir,
				baseEnv: process.env,
				log: (line) => this.ctx.options.log(this.ctx.mask(line)),
				isRemembered: (key) => this.approvals.isRemembered(key),
				mask: (text) => this.ctx.mask(text),
				...(this.ctx.options.features ? { features: this.ctx.options.features } : {}),
				...(this.seams.idleTimeoutMs() !== undefined ? { idleTimeoutMs: this.seams.idleTimeoutMs() } : {}),
			});
		} catch (err) {
			this.store.error = errorText(err);
			this.store.status = 'error';
			this.endTurn(turn, 'error');
			this.ctx.post();
			return 'error';
		}
		// Story 8.12: a new Send keeps the previous turn's changes (only once its host is made: a failed one keeps their Undo).
		for (const t of this.store.turns) {
			if (t !== turn && t.review === 'pending') {
				this.review.settleReview(t, 'kept');
			}
		}
		this.host = host;
		this.store.current = turn;
		this.started++;
		// Manual check 4: the turn's clock starts as the host takes the run.
		turn.startedAt = this.ctx.now();
		this.store.status = 'running';
		this.ctx.post();
		// Review 3: "started" only once the host takes the run (its first event that is not `unavailable`).
		let accepted = false;
		// Story 13: an explain run names no skill. Story 86: an ask run, rpcn-explain in the host's `ask` mode.
		const skill = mode === 'explain' ? undefined : COMMAND_SKILLS[command];
		const asking = command === 'ask';
		const copyName = skills.kind === 'local' ? 'the local skills copy' : skills.kind === 'latest' ? `the latest skills ${skills.sha.slice(0, 7)}` : 'the bundled skills';
		const kind = mode ?? command;
		const started = `Assistant: ${kind === 'explain' || kind === 'ask' ? 'an' : 'a'} ${kind} run started (${skill ?? 'no skill'}, ${settings.model}, ${copyName}).`;
		const noteRel = note ? relativePosix(workspace, note) : undefined;
		const pipelineRel = pipeline ? relativePosix(workspace, pipeline) : undefined;
		// Story 72: a fix's change run names the report, and the item picked (none: every item).
		const fixRequest = fix ? { report: relativePosix(workspace, fix.report), ...(fix.item ? { reportItem: { number: fix.item.number, title: fix.item.title } } : {}) } : {};
		try {
			// Story 6: a follow-up resumes the conversation's session (story 86: never an ask run: a fresh session each time). Story 8.7: the command's skill; a build names its note (story 9: a test its pipeline).
			await host.start({
				prompt, ...(skill !== undefined ? { skill } : {}), ...(mode !== undefined ? { mode } : changing ? { mode: 'change' as const } : asking ? { mode: 'ask' as const } : {}), ...(noteRel !== undefined ? { note: noteRel } : {}), ...(pipelineRel !== undefined ? { pipeline: pipelineRel } : {}), ...(this.sessionId && !asking ? { sessionId: this.sessionId } : {}),
				...(command === 'unittests' ? { unitTests: true } : {}), ...fixRequest,
			}, (event) => {
				if (this.host === host) {
					if (!accepted && !(event.type === 'error' && event.runtimeMissing)) {
						accepted = true;
						this.ctx.options.log(started);
					}
					this.event(host, turn, event);
				}
			});
		} catch (err) {
			// The port never rejects; an adapter that does is an error of the run.
			this.event(host, turn, { type: 'error', message: errorText(err) });
		}
		// The listener changed the status meanwhile (TypeScript cannot tell).
		const ended = (): AssistantStatus => this.store.status;
		if (ended() === 'running' || ended() === 'question' || ended() === 'approval') {
			this.event(host, turn, { type: 'error', message: 'The assistant ended without a result.' });
		}
		this.host = undefined;
		this.store.current = undefined;
		this.approvals.closeOpen();
		this.review.clearPending();
		if (this.store.turns.includes(turn)) {
			this.endTurn(turn, ended() === 'done' ? 'done' : ended() === 'stopped' ? 'stopped' : 'error');
		}
		// Story 6: the sessions a resume replaced go; the stage is looked up again from the files.
		for (const id of this.retiredSessions) {
			this.deleteSessionFiles(id);
		}
		this.retiredSessions.clear();
		this.ctx.post();
		// Story 8.7: a lint-clean pipeline the build wrote: the editor, then its graph beside it.
		if (this.store.turns.includes(turn)) {
			await this.openBuiltPipeline(turn);
		}
		await this.ctx.refreshStage();
		const status = ended();
		if (this.gating.runtimeGone()) {
			return 'runtimeMissing';
		}
		return status === 'done' ? 'done' : status === 'stopped' ? 'stopped' : 'error';
	}

	private addTurn(command: AssistantCommand, text: string, workspace: string, model: string, mode?: AssistantMode): Turn {
		const turn: Turn = {
			id: `t${++this.store.turnSeq}`, command, text, skill: mode === 'explain' ? '' : COMMAND_SKILLS[command], model, mode, describedPipeline: undefined, describedBefore: null, pipelineUnchanged: false, workspace, steps: [], reply: '', snapshots: new Map(), written: new Set(), createdFolders: new Set(), decisions: new Map(),
			droppedSteps: 0, startedAt: this.ctx.now(), endedAt: undefined, waitedMs: 0, waitingSince: undefined, stepStarts: new Map(),
			files: [], review: 'none', noteFile: undefined, note: null, noteDecisions: [], noteBlocking: false, copiesKept: false, outcome: 'running', notice: null, view: undefined,
			lintRounds: [], deviations: null, pipelineFile: undefined, lintFailing: null, graphHidden: false, lintClean: false, testPipeline: undefined, testFileExisted: false, reportFile: undefined, report: null,
			editCards: 0, skippedEdits: 0, fixReport: undefined,
		};
		this.store.turns.push(turn);
		if (this.store.turns.length > MAX_TURNS) {
			this.store.turns.splice(0, this.store.turns.length - MAX_TURNS);
		}
		return turn;
	}

	/** Story 8.12: the turn's run ended: its open steps closed, its file rows from the snapshots, its note read. */
	private endTurn(turn: Turn, outcome: Exclude<AssistantOutcome, 'running'>): void {
		turn.outcome = outcome;
		// Manual check 4: the clock stops (a wait still open ends with it).
		const now = this.ctx.now();
		if (turn.waitingSince !== undefined) {
			turn.waitedMs += now - turn.waitingSince;
			turn.waitingSince = undefined;
		}
		turn.endedAt = now;
		turn.steps = turn.steps.map((s) => (s.mark === 'running' ? {
			...s, mark: outcome === 'done' ? 'ok' : 'failed', result: outcome === 'stopped' ? 'stopped' : s.result, ...stepDuration(turn, s.id, now),
		} : s));
		turn.files = turnFiles(turn.snapshots, turn.written, turn.workspace, readText);
		// Story 13: a describe turn's pipeline, byte for byte as it started.
		if (turn.describedPipeline) {
			const now = readBytes(turn.describedPipeline);
			turn.pipelineUnchanged = turn.describedBefore !== null && now !== null && now.equals(turn.describedBefore) && !turn.files.some((f) => f.abs === turn.describedPipeline);
			turn.describedBefore = null;
		}
		if (turn.command === 'build' || turn.command === 'change') {
			this.endBuild(turn, outcome);
		}
		readReport(turn);
		turn.review = turn.files.some((f) => !f.tooLarge) ? 'pending' : 'none';
		turn.copiesKept = turn.review === 'pending';
		if (turn.review === 'none') {
			turn.snapshots.clear();
			turn.createdFolders.clear();
		}
		readNote(turn);
		this.review.capCopies();
		// Story 6 (manual check): an earlier turn's card may now have a copy to compare with.
		this.store.turns.forEach((t) => (t.view = undefined));
	}

	/**
	 * Story 8.7: an Author turn's end: the Deviations rows it added (the note now against its copy from
	 * before the turn's first write to it; never written: none), the pipeline it linted last, and whether
	 * its last lint round still fails after the first round and `MAX_LINT_REVISIONS` revisions.
	 */
	private endBuild(turn: Turn, outcome: Exclude<AssistantOutcome, 'running'>): void {
		const note = turn.noteFile;
		const after = note ? readText(note) : null;
		const snap = note ? turn.snapshots.get(note) : undefined;
		turn.deviations = after === null ? [] : snap && !snap.tooLarge ? addedDeviations(snap.before, after) : [];
		const last = turn.lintRounds.at(-1);
		// Story 14: a change turn's pipeline is the attached one (its lint rounds may lint copies in its TMPDIR).
		turn.pipelineFile = turn.command === 'change' ? (turn.pipelineFile && fs.existsSync(turn.pipelineFile) ? turn.pipelineFile : undefined)
			: last && last.file !== '' && isInside(turn.workspace, last.file) && fs.existsSync(last.file) ? last.file : undefined;
		const failed = last !== undefined && (last.outcome === undefined || last.outcome.errors > 0);
		turn.lintClean = last !== undefined && last.outcome?.errors === 0;
		turn.lintFailing = failed && outcome === 'done' && turn.lintRounds.length > MAX_LINT_REVISIONS ? (last.outcome?.first ?? '') : null;
		if (turn.lintFailing !== null) {
			this.ctx.options.log(`Assistant: lint still fails after ${MAX_LINT_REVISIONS} revisions: ${this.ctx.mask(turn.lintFailing)}`);
		}
	}

	/**
	 * Story 8.7: after an Author turn that ended done with its last lint round clean on a pipeline it wrote:
	 * the pipeline opens in the editor, then its graph beside it (`redpandaConnect.showGraph`); a file whose
	 * graph the user hid is not opened (the turn offers Open graph).
	 */
	private async openBuiltPipeline(turn: Turn): Promise<void> {
		const last = turn.lintRounds.at(-1);
		const file = turn.pipelineFile;
		if (turn.command !== 'build' || turn.outcome !== 'done' || !file || !last || last.outcome?.errors !== 0 || !turn.written.has(file) || turn.lintFailing !== null) {
			return;
		}
		const uri = vscode.Uri.file(file);
		if (this.ctx.options.graphHidden?.(uri) === true) {
			turn.graphHidden = true;
			turn.view = undefined;
			this.ctx.options.log(`Assistant: the graph of ${this.ctx.mask(path.basename(file))} is hidden; not opened.`);
			this.ctx.post();
			return;
		}
		await showGraphOf(uri, this.ctx);
	}

	private event(host: AssistantHost, turn: Turn, event: AssistantEvent): void {
		switch (event.type) {
			case 'session':
				// Story 86: an ask run's own fresh session leaves the conversation's as it was; it goes when the run ends.
				if (turn.command === 'ask') {
					if (event.id !== this.sessionId) {
						this.retiredSessions.add(event.id);
						try {
							recordSession(this.ctx.options.storageDir, event.id, process.pid);
						} catch (err) {
							this.ctx.options.log(`Assistant: could not record the session: ${this.ctx.mask(errorText(err))}`);
						}
					}
					return;
				}
				// Story 6: the conversation's session; a new one (a resume that could not be) replaces the old.
				if (event.id !== this.sessionId) {
					if (this.sessionId) {
						this.retiredSessions.add(this.sessionId);
					}
					this.sessionId = event.id;
					try {
						recordSession(this.ctx.options.storageDir, event.id, process.pid);
					} catch (err) {
						this.ctx.options.log(`Assistant: could not record the session: ${this.ctx.mask(errorText(err))}`);
					}
				}
				return;
			case 'progress':
				addStep(turn, { id: nextStepId(this.store), label: event.text, mark: 'info', result: '' });
				break;
			case 'step': {
				// Story 8.7: a build runs from its own note: a Read of another note does not replace it (story 9: nor a test's Read).
				// Story 13: an explain turn reads; its note card is none.
				if (turn.command === 'design' && turn.mode !== 'explain') {
					foundNote(turn, event.readPath);
				}
				turn.stepStarts.set(event.id, this.ctx.now());
				let label = event.label;
				// Story 8.7: an Author turn's lint call is its next lint round (story 14: a change turn's too).
				// Story 14: a change turn counts only lints of files in the workspace (not its TMPDIR copies, change.md §4).
				if (event.lint !== undefined && (turn.command === 'build' || (turn.command === 'change' && event.lint !== '' && isInside(turn.workspace, event.lint)))) {
					turn.lintRounds.push({ stepId: event.id, file: event.lint, outcome: undefined });
					const shown = event.lint === '' ? '' : isInside(turn.workspace, event.lint)
						? relativePosix(turn.workspace, event.lint) : path.basename(event.lint);
					label = lintRoundLabel(turn.lintRounds.length, shown);
				}
				addStep(turn, {
					id: event.id, label, mark: 'running', result: '', ...(event.detail ? { detail: event.detail } : {}), ...(event.fullDetail ? { fullDetail: event.fullDetail } : {}),
				});
				break;
			}
			case 'stepDone': {
				const i = turn.steps.findIndex((s) => s.id === event.id && s.mark === 'running');
				if (i >= 0) {
					// Manual check (8.3): the approval is its own field; a denied step's result is the denial itself, so none.
					const decision = turn.decisions.get(event.id);
					const result = decision?.approval === 'deny' ? '' : event.result.slice(0, 60);
					turn.steps[i] = { ...turn.steps[i], mark: event.ok ? 'ok' : 'failed', result, ...stepApproval(decision), ...stepDuration(turn, event.id, this.ctx.now()) };
				}
				// Story 8.7: a lint round's outcome (none from the host: by the step's own mark).
				const round = turn.lintRounds.find((r) => r.stepId === event.id);
				if (round && round.outcome === undefined) {
					round.outcome = event.lint ?? { errors: event.ok ? 0 : 1, first: event.ok ? null : event.result || null };
				}
				break;
			}
			case 'reply':
				addReply(turn, event.text);
				break;
			case 'fileChanging':
				// The first snapshot of a path in the turn wins; only files in its workspace folder.
				if (isInside(turn.workspace, event.path) && !turn.snapshots.has(event.path)) {
					turn.snapshots.set(event.path, { before: event.tooLarge ? null : event.before, tooLarge: event.tooLarge === true });
					// A new file: the folder its write will create (looked up now, before the write), for Undo.
					const folder = event.before === null && !event.tooLarge ? firstMissingFolder(turn.workspace, event.path) : undefined;
					if (folder) {
						turn.createdFolders.add(folder);
					}
				}
				break;
			case 'question':
				this.approvals.openQuestion(event.id, event.questions);
				this.store.status = this.approvals.openStatus();
				break;
			case 'approval': {
				// Story 14: a change turn's Edit of an existing file is a diff card (its hunk, its number; never for the session).
				const file = event.detail !== undefined ? path.resolve(turn.workspace, event.detail) : undefined;
				const edit = turn.command === 'change' && event.tool === 'Edit' && event.edit && event.sessionKey === null && file && isInside(turn.workspace, file) && fs.existsSync(file)
					? { hunk: event.edit, file, index: ++turn.editCards } : undefined;
				// Story 8.5: a card in the turn, until decided (`approvalDecided`) or withdrawn.
				this.approvals.openApproval(event.id, {
					turn, summary: event.summary, detail: event.detail, sessionKey: event.sessionKey ?? null, stepId: event.stepId, tool: event.tool, ...(edit ? { edit } : {}),
				});
				this.store.status = this.approvals.openStatus();
				// Manual check 2: the approval folds into its tool's step row; with no such row, one row of its own.
				if (!(event.stepId && turn.steps.some((s) => s.id === event.stepId && s.mark === 'running'))) {
					addStep(turn, { id: event.id, label: `Asks to ${event.summary}`, mark: 'running', result: '' });
				}
				break;
			}
			case 'remembered':
				// Story 8.5: allowed without a card; its step row says so.
				if (event.stepId) {
					recordDecision(turn, event.stepId, { approval: 'remembered', detail: undefined });
				}
				this.ctx.options.log(`Assistant: allowed for this session: ${this.ctx.mask(event.sessionKey)}.`);
				break;
			case 'withdrawn':
				// Review 5: the agent no longer waits for it (its request was aborted).
				this.approvals.withdraw(event.id);
				this.store.status = this.approvals.openStatus();
				break;
			case 'fileWritten':
				turn.written.add(event.path);
				if (isDesignNote(path.basename(event.path)) && isInside(turn.workspace, event.path) && turn.mode !== 'explain') {
					turn.noteFile = event.path;
					readNote(turn);
				}
				// Story 9: the tested pipeline's report a test turn wrote: its card (another pipeline's report: none).
				if (isTestCommand(turn.command) && turn.testPipeline && path.resolve(event.path) === reportOfPipeline(turn.testPipeline) && isInside(turn.workspace, event.path)) {
					turn.reportFile = event.path;
					readReport(turn);
				}
				break;
			case 'result':
				this.approvals.closeOpen();
				this.store.status = event.stopped ? 'stopped' : 'done';
				if (!event.stopped && turn.reply === '' && event.text) {
					addReply(turn, event.text);
				}
				{
					// Manual check 4: how long it took, and how much of that waited on the user.
					const { elapsedMs, waitingMs } = times(turn, () => this.ctx.now());
					const waited = waitingMs >= 1000 ? `, ${formatDuration(waitingMs)} waiting on you` : '';
					this.ctx.options.log(`Assistant: the run ${event.stopped ? 'was stopped' : 'ended'} after ${formatDuration(elapsedMs)}${waited}.`);
				}
				break;
			case 'error':
				this.approvals.closeOpen();
				if (event.runtimeMissing) {
					// Story 8.2, review 3: the runtime went after the view's check: its state shows (until the next
					// lookup), not an error line, and the request is not left as if it ran: its turn goes.
					this.gating.markRuntimeGone();
					this.store.status = 'idle';
					this.store.error = null;
					dropTurn(this.store, turn);
					this.ctx.options.log('Assistant: the assistant runtime is not installed; nothing ran.');
					break;
				}
				this.store.status = 'error';
				this.store.error = event.message;
				this.ctx.options.log(`Assistant: the run failed: ${this.ctx.mask(event.message)}`);
				{
					// Story 8.3: the error as an access state (key refused, model not allowed: sticky; unreachable).
					const failure = this.ctx.options.access.recordRunError(event.message);
					if (failure.kind !== 'other') {
						this.ctx.options.log(`Assistant: the run's error is an access failure (${failure.kind === 'forbidden' ? 'keyRefused' : failure.kind}${failure.model ? `: ${this.ctx.mask(failure.model)}` : ''}) at ${this.ctx.mask(hostOf(this.ctx.options.access.settings().baseUrl))}.`);
					}
				}
				break;
		}
		turn.view = undefined;
		this.ctx.post();
	}

	/** Story 6: deletes a session's files (logged when some could not be); `keepRecord`: its record stays. */
	private deleteSessionFiles(id: string, keepRecord = false): void {
		try {
			const failed = deleteSession(this.ctx.options.storageDir, id, keepRecord);
			if (failed.length > 0) {
				this.ctx.options.log(`Assistant: could not delete ${failed.length} file${failed.length === 1 ? '' : 's'} of a session.`);
			}
		} catch (err) {
			this.ctx.options.log(`Assistant: could not delete a session: ${this.ctx.mask(errorText(err))}`);
		}
	}

	/**
	 * Story 6: the conversation's session (and any it replaced) deleted; the next Send starts a new one.
	 * `keepRecords`: their records stay (dispose).
	 */
	forgetSession(keepRecords = false): void {
		for (const id of [...this.retiredSessions, ...(this.sessionId ? [this.sessionId] : [])]) {
			this.deleteSessionFiles(id, keepRecords);
		}
		this.retiredSessions.clear();
		this.sessionId = undefined;
	}

	/** Story 6: the sessions of the windows that have gone, deleted (as the window starts; a test's seam too). */
	deleteStaleSessions(): number {
		let ids: string[] = [];
		try {
			ids = staleSessions(this.ctx.options.storageDir).filter((id) => id !== this.sessionId);
		} catch (err) {
			this.ctx.options.log(`Assistant: could not look for old sessions: ${this.ctx.mask(errorText(err))}`);
		}
		// Housekeeping, silent: only a deletion that fails is logged (by `deleteSessionFiles`).
		for (const id of ids) {
			this.deleteSessionFiles(id);
		}
		return ids.length;
	}

	/** Story 6, test seam: the conversation's session id (`undefined`: none yet). */
	get conversationSession(): string | undefined {
		return this.sessionId;
	}

	/** The store's turn by its id (`undefined`: none). */
	turn(id: string): Turn | undefined {
		return findTurn(this.store, id);
	}

	/** Story 8.12: New conversation: a run going is stopped first; then the turns and their snapshots go. */
	async newConversation(): Promise<void> {
		// A run claimed but not yet started has no host to stop: tried again until no run is going.
		while (this.going) {
			const going = this.going;
			this.stop();
			await Promise.race([going, new Promise((r) => setTimeout(r, 100))]);
		}
		this.store.turns = [];
		this.store.current = undefined;
		this.approvals.closeOpen();
		this.store.error = null;
		this.store.status = 'idle';
		// Story 13: the attachment goes with the conversation.
		this.attachments.clear();
		// Story 6: never resumed across a new conversation: its session's files go.
		this.forgetSession();
		this.ctx.options.log('Assistant: a new conversation.');
		this.ctx.post();
		await this.ctx.refreshStage();
	}
}
