// Story 8.8: the assistant's feature tools' port (`FeatureData`, `assistant/featureTools.ts`), filled from the
// extension's own objects, read now and read-only:
//   - the model: the file's open document (its cached parse) or its text on disk (never opened or shown),
//     detection's answer (an open document's entry or a session mark; a closed file: the pure rule), and
//     `buildPipelineModel` with the current schema's catalogue;
//   - Problems: `vscode.languages.getDiagnostics`, every source;
//   - environment variable names: the Environment view's `modelFor`, of which only each name, its source, its
//     state and whether the config uses it are copied (never a value), the missing names and the env file's note;
//   - Cloud: the Cloud view's `cachedPipelines()` (its cache, masked by it; no request).

import * as fs from 'fs';
import * as vscode from 'vscode';
import { detect } from '../../core/detection';
import { buildPipelineModel } from '../../core/graph';
import type { ComponentCatalog } from '../../core/catalogue';
import { parseYaml, type ParsedYaml } from '../../core/yamlPath';
import type { CloudData, EnvData, FeatureData, FeatureEnvName, FeatureProblem, ModelData, ProblemSeverity } from '../assistant/featureTools';
import type { EnvironmentModel } from './environmentModel';
import { parsedDocument } from './parseCache';

export interface AssistantFeaturesOptions {
	readonly detection: { isDetected(uri: vscode.Uri): boolean; has(uri: vscode.Uri): boolean };
	readonly catalogue: () => ComponentCatalog | undefined;
	readonly environment: { modelFor(uri: vscode.Uri): EnvironmentModel };
	readonly cloud: { cachedPipelines(): CloudData };
	/** The Problems entries of a file (default: `vscode.languages.getDiagnostics`). */
	readonly diagnostics?: (uri: vscode.Uri) => readonly vscode.Diagnostic[];
}

const SEVERITY: Readonly<Record<number, ProblemSeverity>> = {
	[vscode.DiagnosticSeverity.Error]: 'error',
	[vscode.DiagnosticSeverity.Warning]: 'warning',
	[vscode.DiagnosticSeverity.Information]: 'information',
	[vscode.DiagnosticSeverity.Hint]: 'hint',
};

/** The port over the extension's objects. */
export function assistantFeatures(options: AssistantFeaturesOptions): FeatureData {
	const diagnostics = options.diagnostics ?? ((uri: vscode.Uri) => vscode.languages.getDiagnostics(uri));
	/** The file's text and parse: its open document's (cached per version), else its text on disk. */
	const read = (file: string): { readonly uri: vscode.Uri; readonly text: string; readonly parsed: ParsedYaml | undefined; readonly open: boolean } => {
		const uri = vscode.Uri.file(file);
		const doc = vscode.workspace.textDocuments.find((d) => d.uri.toString() === uri.toString());
		if (doc) {
			return { uri, ...parsedDocument(doc), open: true };
		}
		const text = fs.readFileSync(file, 'utf8');
		return { uri, text, parsed: parseYaml(text), open: false };
	};
	const isPipeline = (r: ReturnType<typeof read>): boolean => (options.detection.isDetected(r.uri)
		|| (!(r.open && options.detection.has(r.uri)) && /\.ya?ml$/i.test(r.uri.fsPath) && detect(r.text, false, r.uri.path)));
	/** Not a YAML file: not read at all (a large log or binary is never read and parsed on the host thread). */
	const yamlFile = (file: string) => /\.ya?ml$/i.test(file);
	return {
		pipelineModel: async (file): Promise<ModelData> => {
			if (!yamlFile(file)) {
				return { kind: 'notPipeline' };
			}
			const r = read(file);
			if (!isPipeline(r)) {
				return { kind: 'notPipeline' };
			}
			const catalogue = options.catalogue();
			const model = buildPipelineModel(r.parsed, r.text, catalogue);
			const lineOf = (offset: number) => r.parsed?.lineCounter.linePos(offset).line ?? 1;
			const note = model.nodes.length > 0 ? undefined
				: !catalogue ? 'The model is empty: the component schema is not loaded yet (it needs the binary)'
					: (r.parsed?.docs[0]?.errors.length ?? 0) > 0 ? 'The model is empty: the YAML does not parse (see problems)'
						: 'The model is empty: no components found';
			return {
				kind: 'model',
				nodes: model.nodes.map((n) => ({
					id: n.id, role: n.role, line: lineOf(n.range[0]),
					...(n.component !== undefined ? { component: n.component } : {}),
					...(n.label !== undefined ? { label: n.label } : {}),
					...(n.caption !== undefined ? { caption: n.caption } : {}),
					...(n.parent !== undefined ? { parent: n.parent } : {}),
				})),
				edges: model.edges.map((e) => ({ source: e.source, target: e.target, ...(e.label !== undefined ? { label: e.label } : {}) })),
				...(note ? { note } : {}),
			};
		},
		problems: async (file): Promise<readonly FeatureProblem[]> => diagnostics(vscode.Uri.file(file)).map((d) => ({
			source: d.source ?? null,
			severity: SEVERITY[d.severity] ?? 'information',
			line: d.range.start.line + 1,
			message: d.message,
		})),
		envNames: async (file): Promise<EnvData> => {
			if (!yamlFile(file)) {
				return { kind: 'notPipeline' };
			}
			const r = read(file);
			if (!isPipeline(r)) {
				return { kind: 'notPipeline' };
			}
			const model = options.environment.modelFor(r.uri);
			// Only these four fields: a value (shown in the view or not) never leaves here.
			const names: FeatureEnvName[] = model.groups.flatMap((g) => g.variables.map((v) => ({ name: v.name, source: v.source, state: v.state, referenced: v.referenced })));
			return { kind: 'env', names, missing: [...model.missing], ...(model.envFileNote !== undefined ? { envFileNote: model.envFileNote } : {}) };
		},
		cloudPipelines: async () => options.cloud.cachedPipelines(),
	};
}
