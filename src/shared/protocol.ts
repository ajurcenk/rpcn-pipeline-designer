// The host<->webview contract (AD-5): `PipelineModel` and every message, as discriminated unions
// on `type`, plus the pure validators both sides use on what they receive. Both the graph panel
// adapter and `webview/` import it; no message or model type is defined anywhere else. This
// module imports nothing (AD-15).

// ---------------------------------------------------------------------------------------------
// The model (AD-4, AD-7, AD-16): one flat list of nodes with `parent` pointers, plus edges.
// No coordinates or sizes.
// ---------------------------------------------------------------------------------------------

/** What a node stands for in the pipeline. */
export type PipelineNodeRole = 'input' | 'processor' | 'output' | 'resource' | 'route';

export const PIPELINE_NODE_ROLES: readonly PipelineNodeRole[] = ['input', 'processor', 'output', 'resource', 'route'];

/** UTF-16 document offsets `[start, end)`, from the key (or `- ` item) to the value's end (AD-16). */
export type TextRange = readonly [number, number];

/**
 * One node of the graph: a component, a resource, or a `route` (a group-internal container with
 * no component, such as a `switch` case, a broker's output list, a `try` or `catch` body).
 */
export interface PipelineNode {
	/**
	 * Assigned by the core only (AD-7): `label:<label>` for a labelled component,
	 * `res:<kind>:<label>` for a resource, `path:<yamlPath>` otherwise, for example
	 * `path:pipeline.processors[2]` or `path:output.switch.cases[0].output`.
	 */
	readonly id: string;
	readonly role: PipelineNodeRole;
	/** The component name, for example `generate` or `switch`. A `route` has none. */
	readonly component?: string;
	/** The component's `label` field, when it has one. */
	readonly label?: string;
	/** Text shown on a `route`, for example `case 0` or an excerpt of the case's `check`. */
	readonly caption?: string;
	readonly range: TextRange;
	/** The id of the enclosing group or route; absent at the top level. */
	readonly parent?: string;
	/** A component whose children name it as `parent`, for example a `switch` processor. */
	readonly group?: boolean;
	/** A later occurrence of a label already used, which therefore gets its path id (AD-7). */
	readonly duplicateLabel?: boolean;
}

export interface PipelineEdge {
	readonly id: string;
	readonly source: string;
	readonly target: string;
	readonly label?: string;
}

/** The model of one config. Groups are nodes (`group: true`), so there is no third list. */
export interface PipelineModel {
	readonly nodes: readonly PipelineNode[];
	readonly edges: readonly PipelineEdge[];
}

/** The empty model (no nodes). */
export const EMPTY_MODEL: PipelineModel = { nodes: [], edges: [] };

// ---------------------------------------------------------------------------------------------
// Host to webview.
// ---------------------------------------------------------------------------------------------

export interface ParseError {
	readonly message: string;
	readonly range: TextRange;
}

export type NodeSeverity = 'error' | 'warning';

/**
 * A node's markers (AD-17). `severity` is the worst of the node's own diagnostics and its
 * descendants' (rolled up), `own` the worst of its own only (absent when it has none, never worse
 * than `severity`), and `messages` its own messages followed by its descendants', verbatim, in
 * document order. `ownMessages`, present exactly when `own` is, holds the node's own messages
 * only, deduplicated, in document order.
 */
export interface NodeStatus {
	readonly severity: NodeSeverity;
	readonly own?: NodeSeverity;
	readonly messages: readonly string[];
	readonly ownMessages?: readonly string[];
}

/** Node status by node id (AD-17). */
export type NodeStatusById = Readonly<Record<string, NodeStatus>>;

/**
 * A node's figures line (ticket 7.3, AD-25), from the host's mapping of a metrics reading: rates per
 * second, latencies in nanoseconds, `null` for none ("—", the first reading's rates). The input shows
 * its Out/s only (its latency is end-to-end).
 */
export type NodeFigures =
	| { readonly kind: 'input'; readonly outRate: number | null }
	| {
		readonly kind: 'component';
		readonly inRate: number | null;
		readonly outRate: number | null;
		readonly errorRate: number | null;
		readonly p50: number | null;
		readonly p99: number | null;
		/** Ticket 7.7: its share of the pipeline's time over the window, 0–1; `null`: none yet. */
		readonly share: number | null;
		/** Ticket 7.7: present on the slowest component (board 2's band). */
		readonly slowest?: true;
		/** Ticket 7.7: present when it had errors over the window. */
		readonly hasErrors?: true;
	};

/** Node figures by node id; empty while no local run of the config is live. */
export type NodeFiguresById = Readonly<Record<string, NodeFigures>>;

/**
 * Story 69: by node id, the file name of the `.blobl` a processor node's mapping loads (only
 * `from "<path>"`, the file on disk); a node with none is absent.
 */
export type NodeFilesById = Readonly<Record<string, string>>;

export type BinaryStatus = 'ok' | 'missing' | 'invalid' | 'unresolved';
export type SchemaStatus = 'ok' | 'loading' | 'none';

export interface HostStatus {
	readonly binary: BinaryStatus;
	readonly schema: SchemaStatus;
}

/**
 * The complete current state, answering `ready` (AD-1), and sent when a schema returns while the
 * YAML does not parse. The webview's live region announces nothing for it (F4).
 */
export interface SnapshotMessage {
	readonly type: 'snapshot';
	readonly model: PipelineModel | null;
	readonly parseError?: ParseError;
	readonly nodeStatus: NodeStatusById;
	readonly selection: string | null;
	readonly hostStatus: HostStatus;
	/** The current node figures (ticket 7.3); absent: none. */
	readonly nodeFigures?: NodeFiguresById;
	/** Story 69: the files the processor nodes load; absent: none. */
	readonly nodeFiles?: NodeFilesById;
}

/** Messages from the host to the webview. */
export type HostMessage =
	| SnapshotMessage
	/** Contract (F4): sent only while the file parses; the live region counts it as the file seen parsing. */
	| { readonly type: 'model'; readonly model: PipelineModel }
	/**
	 * Contract (F4): sent only while there is a schema and the file does not parse; a schema
	 * returning while it does not parse sends a `snapshot` instead.
	 */
	| ({ readonly type: 'parseError' } & ParseError)
	| { readonly type: 'nodeStatus'; readonly byId: NodeStatusById }
	/** Ticket 7.3: the figures of each node, beside `nodeStatus` (AD-17); `{}` clears them. */
	| { readonly type: 'nodeFigures'; readonly byId: NodeFiguresById }
	/** Story 69: the files the processor nodes load, sent when they changed; `{}` clears them. */
	| { readonly type: 'nodeFiles'; readonly byId: NodeFilesById }
	| { readonly type: 'selection'; readonly nodeId: string | null }
	| ({ readonly type: 'hostStatus' } & HostStatus);

// ---------------------------------------------------------------------------------------------
// Webview to host (user intents, AD-3).
// ---------------------------------------------------------------------------------------------

export type ActivationVia = 'click' | 'keyboard';

/** Messages from the webview to the host. */
export type WebviewMessage =
	| { readonly type: 'ready' }
	| { readonly type: 'nodeActivated'; readonly nodeId: string; readonly via: ActivationVia }
	| { readonly type: 'bannerClicked' }
	| { readonly type: 'installGuideRequested' }
	| { readonly type: 'setPathRequested' }
	| { readonly type: 'retryRequested' }
	/** Esc on the graph container (ticket 3.11): focus the file's driving editor, cursor unchanged. */
	| { readonly type: 'focusEditorRequested' }
	/** Ticket 9: the toolbar's Open Pipeline Metrics: the tab on the file's source (as Show Pipeline Metrics for it). */
	| { readonly type: 'metricsRequested' }
	/** Story 78: the toolbar's Open Pipeline Logs: Show pipeline logs for the file (the local run's log or a Cloud pipeline's). */
	| { readonly type: 'logsRequested' }
	/** Story 13: the toolbar's Ask RPCN Assistant: the assistant with the file attached (as the command for it). */
	| { readonly type: 'askAssistantRequested' }
	/** Story 69: a node's Open <file> action: the `.blobl` its processor loads, in the YAML's editor group. */
	| { readonly type: 'openFileRequested'; readonly nodeId: string };

// ---------------------------------------------------------------------------------------------
// Validators: pure, never throw; the typed message, or `undefined` for anything malformed.
// ---------------------------------------------------------------------------------------------

type Obj = Record<string, unknown>;

function isObject(value: unknown): value is Obj {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isOffset(value: unknown): value is number {
	return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

function isRange(value: unknown): value is TextRange {
	return Array.isArray(value) && value.length === 2 && isOffset(value[0]) && isOffset(value[1]) && value[0] <= value[1];
}

function isOptional(value: unknown, check: (v: unknown) => boolean): boolean {
	return value === undefined || check(value);
}

const isString = (v: unknown): v is string => typeof v === 'string';
const isTrue = (v: unknown): boolean => v === true;

function isNode(value: unknown): value is PipelineNode {
	return isObject(value)
		&& isString(value.id)
		&& (PIPELINE_NODE_ROLES as readonly unknown[]).includes(value.role)
		&& isOptional(value.component, isString)
		&& isOptional(value.label, isString)
		&& isOptional(value.caption, isString)
		&& isRange(value.range)
		&& isOptional(value.parent, isString)
		&& isOptional(value.group, isTrue)
		&& isOptional(value.duplicateLabel, isTrue);
}

function isEdge(value: unknown): value is PipelineEdge {
	return isObject(value)
		&& isString(value.id)
		&& isString(value.source)
		&& isString(value.target)
		&& isOptional(value.label, isString);
}

/** A structurally valid `PipelineModel` (it does not check that ids resolve). */
export function isPipelineModel(value: unknown): value is PipelineModel {
	return isObject(value)
		&& Array.isArray(value.nodes) && value.nodes.every(isNode)
		&& Array.isArray(value.edges) && value.edges.every(isEdge);
}

function isParseError(value: Obj): boolean {
	return isString(value.message) && isRange(value.range);
}

const isSeverity = (v: unknown): v is NodeSeverity => v === 'error' || v === 'warning';

const isStrings = (v: unknown): v is string[] => Array.isArray(v) && v.every(isString);

function isNodeStatus(s: unknown): s is NodeStatus {
	return isObject(s)
		&& isSeverity(s.severity)
		&& isOptional(s.own, isSeverity)
		// `own` is never worse than the roll-up.
		&& !(s.own === 'error' && s.severity === 'warning')
		&& isStrings(s.messages)
		// `ownMessages` only with `own` (old messages without either still validate).
		&& (s.ownMessages === undefined || (s.own !== undefined && isStrings(s.ownMessages)));
}

function isNodeStatusById(value: unknown): value is NodeStatusById {
	return isObject(value) && Object.values(value).every(isNodeStatus);
}

function isHostStatus(value: unknown): value is HostStatus {
	return isObject(value)
		&& (value.binary === 'ok' || value.binary === 'missing' || value.binary === 'invalid' || value.binary === 'unresolved')
		&& (value.schema === 'ok' || value.schema === 'loading' || value.schema === 'none');
}

const isFigure = (v: unknown): boolean => v === null || (typeof v === 'number' && Number.isFinite(v));

function isNodeFigures(f: unknown): f is NodeFigures {
	if (!isObject(f)) {
		return false;
	}
	if (f.kind === 'input') {
		return isFigure(f.outRate);
	}
	return f.kind === 'component'
		&& isFigure(f.inRate) && isFigure(f.outRate) && isFigure(f.errorRate) && isFigure(f.p50) && isFigure(f.p99) && isFigure(f.share)
		&& (f.slowest === undefined || f.slowest === true) && (f.hasErrors === undefined || f.hasErrors === true);
}

function isNodeFiguresById(value: unknown): value is NodeFiguresById {
	return isObject(value) && Object.values(value).every(isNodeFigures);
}

function isNodeFilesById(value: unknown): value is NodeFilesById {
	return isObject(value) && Object.values(value).every((v) => isString(v) && v !== '');
}

const isNodeIdOrNull = (v: unknown): boolean => v === null || isString(v);

function isValidHostMessage(m: Obj): boolean {
	switch (m.type) {
		case 'snapshot':
			return (m.model === null || isPipelineModel(m.model))
				&& isOptional(m.parseError, (e) => isObject(e) && isParseError(e))
				&& isNodeStatusById(m.nodeStatus)
				&& isNodeIdOrNull(m.selection)
				&& isHostStatus(m.hostStatus)
				&& isOptional(m.nodeFigures, isNodeFiguresById)
				&& isOptional(m.nodeFiles, isNodeFilesById);
		case 'model':
			return isPipelineModel(m.model);
		case 'parseError':
			return isParseError(m);
		case 'nodeStatus':
			return isNodeStatusById(m.byId);
		case 'nodeFigures':
			return isNodeFiguresById(m.byId);
		case 'nodeFiles':
			return isNodeFilesById(m.byId);
		case 'selection':
			return isNodeIdOrNull(m.nodeId);
		case 'hostStatus':
			return isHostStatus(m);
		default:
			return false;
	}
}

/** Validates a message from the host; it is returned unchanged when well formed. */
export function parseHostMessage(message: unknown): HostMessage | undefined {
	try {
		return isObject(message) && isValidHostMessage(message) ? message as unknown as HostMessage : undefined;
	} catch {
		return undefined;
	}
}

/** Validates a message from the webview; a fresh, typed copy with only the message's own fields. */
export function parseWebviewMessage(message: unknown): WebviewMessage | undefined {
	try {
		if (!isObject(message)) {
			return undefined;
		}
		switch (message.type) {
			case 'ready':
			case 'bannerClicked':
			case 'installGuideRequested':
			case 'setPathRequested':
			case 'retryRequested':
			case 'focusEditorRequested':
			case 'metricsRequested':
			case 'logsRequested':
			case 'askAssistantRequested':
				return { type: message.type };
			case 'openFileRequested':
				return isString(message.nodeId) ? { type: 'openFileRequested', nodeId: message.nodeId } : undefined;
			case 'nodeActivated':
				return isString(message.nodeId) && (message.via === 'click' || message.via === 'keyboard')
					? { type: 'nodeActivated', nodeId: message.nodeId, via: message.via }
					: undefined;
			default:
				return undefined;
		}
	} catch {
		return undefined;
	}
}
