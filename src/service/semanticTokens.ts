import {
	type SemanticTokens,
	type SemanticTokensLegend,
	SemanticTokenTypes,
} from "vscode-languageserver-types";

import type { DocumentLike } from "../index.ts";
import { isIdentifierNode } from "../parser.ts";
import { skipTrivia } from "../scanner.ts";
import {
	type Assignment,
	type IdEqualsIdStatement,
	type Identifier,
	type SourceFile,
	type SyntaxNode,
	syntaxKind,
} from "../types.ts";
import { forEachChild } from "../visitor.ts";
import { getStart } from "./util.ts";

const tokenTypes: SemanticTokenTypes[] = [
	SemanticTokenTypes.class, // graph
	SemanticTokenTypes.namespace, // sub graph
	SemanticTokenTypes.variable, // node
	SemanticTokenTypes.label, // port and compass point
	SemanticTokenTypes.property, // attribute name
	SemanticTokenTypes.string, // unquoted attribute value
	SemanticTokenTypes.number, // numeric attribute value
];

interface Token {
	start: number;
	end: number;
	type: SemanticTokenTypes;
}

export function getSemanticTokensLegend(): SemanticTokensLegend {
	return { tokenTypes: [...tokenTypes], tokenModifiers: [] };
}

/**
 * Only contains identifiers, because their meaning depends on the context. Everything else can be
 * handled by the syntax highlighting of the editor.
 */
export function getSemanticTokens(doc: DocumentLike, sourceFile: SourceFile): SemanticTokens {
	const tokens: Token[] = [];
	if (sourceFile.graph) collectTokens(sourceFile, sourceFile.graph, tokens);
	// Children are not visited in the order of the document
	tokens.sort((a, b) => a.start - b.start);

	const data: number[] = [];
	let previous = { line: 0, character: 0 };
	for (const { start, end, type } of tokens) {
		// Not every client supports tokens that span multiple lines
		for (const line of sourceFile.content.substring(start, end).matchAll(/[^\r\n]+/g)) {
			const position = doc.positionAt(start + line.index);
			const deltaLine = position.line - previous.line;
			data.push(
				deltaLine,
				deltaLine === 0 ? position.character - previous.character : position.character,
				line[0].length,
				tokenTypes.indexOf(type),
				0,
			);
			previous = position;
		}
	}
	return { data };
}

function collectTokens(sf: SourceFile, node: SyntaxNode, tokens: Token[]): void {
	forEachChild(node, child => {
		if (!isIdentifierNode(child)) {
			collectTokens(sf, child, tokens);
			return;
		}

		const type = getTokenType(child, node);
		if (type === undefined) return;

		const parts = child.kind === syntaxKind.QuotedTextIdentifier ? child.values : [child];
		for (const part of parts) {
			let start = getStart(sf, part);
			// The "+" of a concatenation is part of the string that follows
			if (sf.content.charAt(start) === "+") start = skipTrivia(sf.content, start + 1);
			if (start < part.end) tokens.push({ start, end: part.end, type });
		}
	});
}

function getTokenType(id: Identifier, parent: SyntaxNode): SemanticTokenTypes | undefined {
	switch (parent.kind) {
		case syntaxKind.DirectedGraph:
		case syntaxKind.UndirectedGraph:
			return SemanticTokenTypes.class;
		case syntaxKind.SubGraph:
			return SemanticTokenTypes.namespace;
		case syntaxKind.NodeId:
			return SemanticTokenTypes.variable;
		case syntaxKind.NormalPortDeclaration:
		case syntaxKind.CompassPortDeclaration:
			return SemanticTokenTypes.label;
		case syntaxKind.Assignment:
		case syntaxKind.IdEqualsIdStatement:
			return (parent as Assignment | IdEqualsIdStatement).leftId === id
				? SemanticTokenTypes.property
				: getValueType(id);
		default:
			return undefined;
	}
}

function getValueType(value: Identifier): SemanticTokenTypes | undefined {
	switch (value.kind) {
		case syntaxKind.TextIdentifier:
			return SemanticTokenTypes.string;
		case syntaxKind.NumericIdentifier:
			return SemanticTokenTypes.number;
		default:
			// The syntax highlighting knows more about escapes and HTML
			return undefined;
	}
}
