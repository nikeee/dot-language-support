import { type Position, TextEdit, type WorkspaceEdit } from "vscode-languageserver-types";

import { findNodeAtOffset } from "../checker.ts";
import { type DocumentLike, isIdentifierNode } from "../index.ts";
import { DefaultScanner } from "../scanner.ts";
import { type SourceFile, type SyntaxNode, syntaxKind } from "../types.ts";
import { escapeIdentifierText, syntaxNodesToRanges } from "./util.ts";

export function renameSymbol(
	doc: DocumentLike,
	sourceFile: SourceFile,
	position: Position,
	newName: string,
): WorkspaceEdit | undefined {
	if (!sourceFile.symbols) throw "sourceFile is not bound";

	if (!newName) return undefined;

	const g = sourceFile.graph;
	if (!g) return undefined;

	const offset = doc.offsetAt(position);

	const node = findNodeAtOffset(g, offset);
	if (!node) return undefined;

	const parent = node.parent;
	if (
		isIdentifierNode(node) &&
		!isUnterminated(sourceFile, node) &&
		!!parent &&
		isRenameableNode(parent)
	) {
		const nodeSymbol = node.symbol;
		if (!nodeSymbol) return undefined;

		const r = nodeSymbol.references;
		const refs = r ? [nodeSymbol.firstMention, ...r] : [nodeSymbol.firstMention];

		const ranges = syntaxNodesToRanges(doc, sourceFile, refs);

		const uri = doc.uri;
		const newText = isQuotedOrHtml(newName) ? newName : escapeIdentifierText(newName);

		const res = {
			changes: {
				[uri]: ranges.map(r => TextEdit.replace(r, newText)),
			},
		};
		return res;
	}

	return undefined;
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
