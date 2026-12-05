// Bloblang completion and hover (AD-14 amended, ticket 2.19): functions and methods from the
// binary's docs (carried in the served schema), inside Bloblang only. The context rules and
// docs are pure (`src/core/bloblang.ts`); this module maps them to VS Code items.
// Story 68: a `bloblang` document (a `.blobl` file) is one mapping, the whole text: it gets the same
// items and hovers whether or not a pipeline loads it (no detection), and is never parsed as YAML.

import * as vscode from 'vscode';
import {
	bloblangCatalogOf, bloblangContext, bloblangHoverAt, bloblangItems, bloblangMarkdown, bloblangSnippet, methodsFor, wholeDocument,
	type BloblangSource,
} from '../../core/bloblang';
import type { JsonObject } from '../../core/schema';
import { fieldSuggestions, knownNames, nameSuggestions, NameSuggestion, originText, typeOfPath } from '../../core/bloblangNames';
import { parsedDocument } from './parseCache';

/** Story 68: the language of a `.blobl` file. */
export const BLOBLANG_LANGUAGE_ID = 'bloblang';

/** The document's text and where its Bloblang is: a `.blobl` file's whole text, else its parsed YAML. */
function bloblangOf(doc: vscode.TextDocument): { readonly text: string; readonly parsed: BloblangSource | undefined } {
	if (doc.languageId === BLOBLANG_LANGUAGE_ID) {
		const text = doc.getText();
		return { text, parsed: wholeDocument(text) };
	}
	return parsedDocument(doc);
}

export interface BloblangProviderOptions {
	readonly schema: () => JsonObject | undefined;
	readonly isDetected: (uri: vscode.Uri) => boolean;
}

export class BloblangProvider implements vscode.CompletionItemProvider, vscode.HoverProvider {
	static readonly triggerCharacters = ['.'];

	constructor(private readonly options: BloblangProviderOptions) {}

	/** A detected config, or (story 68) any `.blobl` file. */
	private applies(doc: vscode.TextDocument): boolean {
		return doc.languageId === BLOBLANG_LANGUAGE_ID || this.options.isDetected(doc.uri);
	}

	provideCompletionItems(doc: vscode.TextDocument, position: vscode.Position): vscode.CompletionItem[] | undefined {
		try {
			const schema = this.options.schema();
			const catalog = schema && this.applies(doc) ? bloblangCatalogOf(schema) : undefined;
			if (!catalog) {
				return undefined;
			}
			const { text, parsed } = bloblangOf(doc);
			const context = bloblangContext(parsed, text, doc.offsetAt(position));
			if (!context) {
				return undefined;
			}
			// Replace the whole word under the cursor; keep an existing `(` instead of adding a second.
			const offset = doc.offsetAt(position);
			const wordEnd = offset + (/^\w*/.exec(text.slice(offset))?.[0].length ?? 0);
			const parenFollows = /^\s*\(/.test(text.slice(wordEnd));
			const range = { inserting: new vscode.Range(doc.positionAt(context.start), position),
				replacing: new vscode.Range(doc.positionAt(context.start), doc.positionAt(wordEnd)) };
			// Names already written above the cursor (2.20): fields after `this.` / `root.`, `$` variables, `@` metadata.
			const names = context.receiver || context.kind === 'variable' || context.kind === 'metadata'
				? knownNames(parsed, text, offset, context) : undefined;
			const suggestions: NameSuggestion[] = !names ? []
				: context.kind === 'variable' ? nameSuggestions(names.variables)
					: context.kind === 'metadata' ? nameSuggestions(names.metadata)
						: fieldSuggestions(names, context.receiver!.path);
			const nameItems = suggestions.map((s, i) => {
				const item = new vscode.CompletionItem(s.name, context.kind === 'method'
					? vscode.CompletionItemKind.Field : vscode.CompletionItemKind.Variable);
				item.range = range;
				item.detail = originText(s);
				const shown = context.kind === 'variable' ? `$${s.name}` : context.kind === 'metadata' ? `@${s.name}`
					: [context.receiver!.base, ...(s.path ?? [])].join('.');
				item.documentation = new vscode.MarkdownString(`\`${shown}\` — ${originText(s)}${s.hasChildren ? '; it has known fields of its own' : ''}.`);
				item.sortText = `0${String(i).padStart(4, '0')}`;
				return item;
			});
			// A known type before the dot (a literal, or a field assigned one) narrows the methods (2.21).
			const type = context.kind === 'method'
				? context.literal ?? (context.receiver && context.receiver.path.length > 0 && names ? typeOfPath(names, context.receiver.path) : undefined)
				: undefined;
			const entries = type ? bloblangItems({ functions: catalog.functions, methods: methodsFor(catalog, type) }, context) : bloblangItems(catalog, context);
			const catalogItems = entries.map((entry, i) => {
				const item = new vscode.CompletionItem(entry.name,
					entry.kind === 'method' ? vscode.CompletionItemKind.Method : vscode.CompletionItemKind.Function);
				item.insertText = new vscode.SnippetString(bloblangSnippet(entry, parenFollows));
				item.range = range;
				item.detail = `${entry.kind}${entry.category ? ` · ${entry.category}` : ''}${type ? ` · for ${type}s` : ''}`;
				item.documentation = new vscode.MarkdownString(bloblangMarkdown(entry));
				item.sortText = `1${String(i).padStart(4, '0')}`;
				if (entry.status === 'deprecated') {
					item.tags = [vscode.CompletionItemTag.Deprecated];
				}
				return item;
			});
			const items = [...nameItems, ...catalogItems];
			return items.length > 0 ? items : undefined;
		} catch {
			return undefined;
		}
	}

	provideHover(doc: vscode.TextDocument, position: vscode.Position): vscode.Hover | undefined {
		try {
			const schema = this.options.schema();
			const catalog = schema && this.applies(doc) ? bloblangCatalogOf(schema) : undefined;
			if (!catalog) {
				return undefined;
			}
			const { text, parsed } = bloblangOf(doc);
			const found = bloblangHoverAt(catalog, parsed, text, doc.offsetAt(position));
			return found
				? new vscode.Hover(new vscode.MarkdownString(bloblangMarkdown(found.entry)),
					new vscode.Range(doc.positionAt(found.start), doc.positionAt(found.end)))
				: undefined;
		} catch {
			return undefined;
		}
	}
}
