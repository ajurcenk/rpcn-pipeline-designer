// Story 81: whether a request can start, and if not, why (split out of `assistantView.ts`; the view keeps one-line
// delegates). It owns the access test seams (the binary state, the workspace folder, whether `uv` is found), the
// assistant runtime as last looked up (with a run's host finding it gone: story 8.2, review 3), the skills copy a
// run uses (story 10's source) and the skills fields of the last state posted (`recheckSkills`).

import * as vscode from 'vscode';
import type { AssistantAccess as AccessState, AssistantStateMessage } from '../../../shared/assistantProtocol';
import type { RuntimeView } from '../assistantRuntime';
import type { BinaryState } from '../../redpandaConnect/binary';
import { findOnPath } from '../../redpandaConnect/process';
import { usableBaseUrl } from '../assistantAccess';
import { bundledSkillsDir, skillsCopy, skillsSourceOf } from './viewFiles';
import type { AssistantTestAccess, SkillsChoice, ViewContext } from './viewTypes';

/** Story 8.3: whether a request can start in `state` (`unreachable` does not block). */
export function canStart(state: AccessState): boolean {
	return state === 'ready' || state === 'unreachable';
}

/** Story 10: the skills fields of a state (what `recheckSkills` compares). */
export function skillsKey(m: AssistantStateMessage): string {
	return JSON.stringify([m.access, m.skills, m.skillsProblem, m.skillsLatest]);
}

export class Gating {
	private testBinary: BinaryState | undefined;
	private testWorkspace: string | undefined;
	private testUv: boolean | undefined;
	/** Review 3: a run's host found the runtime gone after the view's check passed (until the next lookup). */
	private hostRuntimeGone = false;
	/** Story 10: `skillsKey` of the last state posted. */
	private postedSkills: string | undefined;

	constructor(private readonly ctx: Pick<ViewContext, 'options' | 'post' | 'state'>) {}

	/** Review 3: a run's host found the runtime gone (story 8.2: its state shows until the next lookup). */
	markRuntimeGone(): void {
		this.hostRuntimeGone = true;
	}

	/** Any lookup of the runtime replaces what a run's host found. */
	clearRuntimeGone(): void {
		this.hostRuntimeGone = false;
	}

	/** Review 3: whether a run's host found the runtime gone since the last lookup. */
	runtimeGone(): boolean {
		return this.hostRuntimeGone;
	}

	/** Story 10: the state just posted (what `recheckSkills` compares with). */
	recordPosted(message: AssistantStateMessage): void {
		this.postedSkills = skillsKey(message);
	}

	/** Test seam: see `AssistantTestAccess`. */
	async setAccessForTest(next: AssistantTestAccess): Promise<void> {
		if (next.binary !== undefined) {
			this.testBinary = next.binary ?? undefined;
		}
		if (next.workspace !== undefined) {
			this.testWorkspace = next.workspace ?? undefined;
		}
		if (next.uv !== undefined) {
			this.testUv = next.uv ?? undefined;
		}
		this.lookUp();
		await this.ctx.options.access.setAccessForTest(next);
		this.ctx.post();
	}

	private uvFound(): boolean {
		return this.testUv ?? (this.ctx.options.uvAvailable ? this.ctx.options.uvAvailable() : findOnPath('uv', process.env.PATH) !== undefined);
	}

	binary(): BinaryState {
		return this.testBinary ?? this.ctx.options.binaryState();
	}

	/** Every workspace folder on disk (the test seam's folder too): `skillsPath` may be in or around none of them. */
	workspaceFolders(): string[] {
		const folders = (vscode.workspace.workspaceFolders ?? []).filter((f) => f.uri.scheme === 'file').map((f) => f.uri.fsPath);
		return this.testWorkspace ? [this.testWorkspace, ...folders] : folders;
	}

	workspaceFolder(): string | undefined {
		return this.testWorkspace ?? vscode.workspace.workspaceFolders?.find((f) => f.uri.scheme === 'file')?.uri.fsPath;
	}

	/** Story 8.2, review 4: looks the runtime up again (clears a host's `runtimeMissing`). */
	lookUp(): RuntimeView {
		this.hostRuntimeGone = false;
		this.ctx.options.runtime.refresh();
		return this.runtime();
	}

	/** Story 8.2: the runtime, as last looked up (or as a run's host found it). */
	runtime(): RuntimeView {
		const view = this.ctx.options.runtime.view();
		return this.hostRuntimeGone && view.kind === 'installed' ? { kind: 'missing', platform: view.platform } : view;
	}

	/**
	 * Story 8.2: the skills copy a run uses, or why `skillsPath` gives none. Story 10: from `skillsSource`: the
	 * bundled copy, the downloaded one (`noDownload` without a valid one), or `skillsPath`'s (empty: `notFound`).
	 */
	skills(): SkillsChoice {
		const config = vscode.workspace.getConfiguration('redpandaConnect.assistant');
		const skillsPath = config.get<unknown>('skillsPath');
		const bundled = bundledSkillsDir(this.ctx.options.extensionUri);
		switch (skillsSourceOf(config.inspect('skillsSource'), skillsPath)) {
			case 'latest': {
				const copy = this.ctx.options.skills?.latestCopy();
				return copy ? { kind: 'latest', dir: copy.dir, sha: copy.sha, date: copy.date } : { kind: 'bad', problem: 'noDownload' };
			}
			case 'path':
				return typeof skillsPath === 'string' && skillsPath.trim() !== '' ? skillsCopy(skillsPath, bundled, this.workspaceFolders()) : { kind: 'bad', problem: 'notFound' };
			default:
				return { kind: 'bundled', dir: bundled };
		}
	}

	access(): { readonly state: AccessState; readonly runtime: RuntimeView; readonly skills: SkillsChoice } {
		const runtime = this.runtime();
		const skills = this.skills();
		const state: AccessState = runtime.kind === 'unavailable' ? 'unavailable'
			: runtime.kind === 'installing' ? 'runtimeInstalling'
				: runtime.kind === 'failed' ? 'runtimeFailed'
					: runtime.kind === 'outdated' ? 'runtimeOutdated'
						: runtime.kind === 'missing' ? 'runtimeMissing'
							: skills.kind === 'bad' ? 'badSkillsPath' : this.accessRest();
		return { state, runtime, skills };
	}

	private accessRest(): AccessState {
		const access = this.ctx.options.access;
		const settings = access.settings();
		if (!access.hasKey) {
			return 'noAccess';
		}
		if (!usableBaseUrl(settings.baseUrl)) {
			return 'badBaseUrl';
		}
		if (!access.keyMatchesBaseUrl) {
			return 'baseUrlChanged';
		}
		// Story 8.3: the failure held (key refused and model not allowed block; unreachable does not).
		const failure = access.failure;
		if (failure?.kind === 'keyRefused' || failure?.kind === 'modelNotAllowed') {
			return failure.kind;
		}
		if (this.binary().kind !== 'ok') {
			return 'noBinary';
		}
		if (!this.uvFound()) {
			return 'noUv';
		}
		if (!this.workspaceFolder()) {
			return 'noWorkspace';
		}
		return failure?.kind === 'unreachable' ? 'unreachable' : 'ready';
	}

	pinned(): string {
		try {
			return this.ctx.options.runtime.manifest().sdkVersion;
		} catch {
			return '';
		}
	}

	/** Story 10: posts the state when the skills copy's check gives another result than the last one posted. */
	recheckSkills(): void {
		if (skillsKey(this.ctx.state()) !== this.postedSkills) {
			this.ctx.post();
		}
	}
}
