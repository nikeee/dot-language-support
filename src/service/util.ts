import type { Range } from "vscode-languageserver-types";

import type { DocumentLike } from "../index.ts";
import { DefaultScanner, skipTrivia } from "../scanner.ts";
import { type SourceFile, type SyntaxNode, syntaxKind } from "../types.ts";

export function posRangeToRange(
	doc: DocumentLike,
	sourceFile: SourceFile,
	pos: number,
	end: number,
): Range {
	const start = pos === end ? pos : skipTrivia(sourceFile.content, pos);
	return {
		start: doc.positionAt(start),
		end: doc.positionAt(end),
	};
}

export function getStart(sourceFile: SourceFile, node: SyntaxNode) {
	return getTokenPosOfNode(sourceFile, node);
}

function getTokenPosOfNode(sourceFile: SourceFile, node: SyntaxNode): number {
	// Missing nodes have the same start pos as end pos.
	// Skipping trivia would lead us to the next token.
	if (nodeIsMissing(node)) return node.pos;

	return getTokenStart(sourceFile.content, node.pos);
}

/** In contrast to `skipTrivia`, this also skips invalid characters, like the parser does. */
export function getTokenStart(content: string, pos: number): number {
	const scanner = new DefaultScanner();
	scanner.setText(content, pos);
	scanner.scan();
	return scanner.tokenPos;
}
function nodeIsMissing(node: SyntaxNode) {
	return node === undefined
		? true
		: node.pos === node.end && node.pos >= 0 && node.kind !== syntaxKind.EndOfFileToken;
}

export function syntaxNodesToRanges(
	doc: DocumentLike,
	sourceFile: SourceFile,
	nodes: SyntaxNode[],
): Range[] {
	return nodes.map(node => syntaxNodeToRange(doc, sourceFile, node));
}

export function syntaxNodeToRange(doc: DocumentLike, sourceFile: SourceFile, node: SyntaxNode) {
	const start = getStart(sourceFile, node);
	return {
		start: doc.positionAt(start),
		end: doc.positionAt(node.end),
	};
}

const keywords = new Set(["graph", "digraph", "subgraph", "node", "edge", "strict"]);

/** Returns the text as an ID that can be used in a document. Adds quotes only if necessary. */
export function escapeIdentifierText(text: string): string {
	return isUnquotedIdentifier(text) ? text : quote(text);
}

function isUnquotedIdentifier(text: string): boolean {
	if (/^-?(?:\.\d+|\d+(?:\.\d*)?)$/.test(text)) return true;

	return (
		/^(?!\ufeff)[a-z_\u0080-\uffff][a-z\d_\u0080-\uffff]*$/i.test(text) &&
		!keywords.has(text.toLowerCase())
	);
}

function quote(text: string): string {
	// A quote or the end of the text must not be preceded by an odd number of backslashes, since
	// the last one would escape the quote.
	const escaped = text.replace(
		/(\\*)("|$)/g,
		(_, backslashes: string, quoteChar: string) =>
			backslashes + (backslashes.length % 2 ? "\\" : "") + (quoteChar && '\\"'),
	);
	return `"${escaped}"`;
}

export function assertNever(v: never): never {
	throw new Error(`Should not have reached this. Value: ${v ?? ""}`);
}
