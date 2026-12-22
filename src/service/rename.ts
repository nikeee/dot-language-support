import {
	type Position,
	type Range,
	TextEdit,
	type WorkspaceEdit,
} from "vscode-languageserver-types";

import { findIdentifierAtOffset, getIdentifierText } from "../checker.ts";
import type { DocumentLike } from "../index.ts";
import { DefaultScanner } from "../scanner.ts";
import { type Identifier, type SourceFile, type SyntaxNode, syntaxKind } from "../types.ts";
import { escapeIdentifierText, getStart, syntaxNodeToRange } from "./util.ts";

export interface PrepareRenameResult {
	range: Range;
	placeholder: string;
}

export function renameSymbol(
	doc: DocumentLike,
	sourceFile: SourceFile,
	position: Position,
	newName: string,
): WorkspaceEdit | undefined {
	if (!sourceFile.symbols) throw "sourceFile is not bound";

	if (!newName) return undefined;

	const symbol = getRenamableIdentifier(doc, sourceFile, position)?.symbol;
	if (!symbol) return undefined;

	const refs = [symbol.firstMention, ...(symbol.references ?? [])];
	const newText = isQuotedOrHtml(newName) ? newName : escapeIdentifierText(newName);

	return {
		changes: {
			[doc.uri]: refs.map(ref =>
				TextEdit.replace(
					syntaxNodeToRange(doc, sourceFile, ref),
					isAdjacentToIdentifier(sourceFile, ref) ? ensureQuoted(newText) : newText,
				),
			),
		},
	};
}

/** `a"b"` are two identifiers, but `ab` is only one, so the quotes must be kept. */
function isAdjacentToIdentifier(sourceFile: SourceFile, node: SyntaxNode): boolean {
	const { content } = sourceFile;
	const start = getStart(sourceFile, node);
	// The neighbor may be a quoted or HTML ID that loses its delimiters, because it is renamed as well
	return (
		/(?:[\w."\u0080-\uffff]|[^-]>)$/.test(content.substring(start - 2, start)) ||
		/^[\w."<\u0080-\uffff]/.test(content.charAt(node.end))
	);
}

function ensureQuoted(id: string): string {
	return /^["<]/.test(id) ? id : `"${id}"`;
}

/** Range and current name of the symbol, or `undefined` if there is nothing to rename. */
export function prepareRename(
	doc: DocumentLike,
	sourceFile: SourceFile,
	position: Position,
): PrepareRenameResult | undefined {
	if (!sourceFile.symbols) throw "sourceFile is not bound";

	const node = getRenamableIdentifier(doc, sourceFile, position);
	if (!node) return undefined;

	const range = syntaxNodeToRange(doc, sourceFile, node);
	const name = getIdentifierText(node);

	// `renameSymbol` would take a name that looks like a quoted or HTML ID literally
	const useSource = node.kind === syntaxKind.HtmlIdentifier || isQuotedOrHtml(name);
	const placeholder = useSource
		? sourceFile.content.substring(getStart(sourceFile, node), node.end)
		: name;
	return { range, placeholder };
}

function getRenamableIdentifier(
	doc: DocumentLike,
	sourceFile: SourceFile,
	position: Position,
): Identifier | undefined {
	const node = findIdentifierAtOffset(sourceFile, doc.offsetAt(position));
	return node?.symbol &&
		node.parent &&
		isRenameableNode(node.parent) &&
		!isUnterminated(sourceFile, node)
		? node
		: undefined;
}

/** Whether the user already entered a complete `"quoted"` or `<HTML>` ID */
function isQuotedOrHtml(text: string): boolean {
	const scanner = new DefaultScanner();
	scanner.setText(text);
	const token = scanner.scan(false);
	return (
		(token === syntaxKind.StringLiteral || token === syntaxKind.HtmlIdentifier) &&
		!scanner.isUnterminated &&
		scanner.pos === text.length
	);
}

function isRenameableNode(node: SyntaxNode): boolean {
	return (
		node.kind === syntaxKind.NodeId ||
		node.kind === syntaxKind.DirectedGraph ||
		node.kind === syntaxKind.UndirectedGraph
	);
}

/**
 * Unterminated strings extend to the end of the document, so renaming them would replace everything
 * that follows. In a complete document, the last token is always a closing brace.
 */
function isUnterminated(sourceFile: SourceFile, node: SyntaxNode): boolean {
	return (
		(node.kind === syntaxKind.QuotedTextIdentifier ||
			node.kind === syntaxKind.HtmlIdentifier) &&
		node.end === sourceFile.content.length
	);
}
