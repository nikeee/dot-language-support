import * as lst from "vscode-languageserver-types";

import { findNodeAtOffset, getIdentifierText, isEdgeStatement } from "../checker.ts";
import { type DocumentLike, isIdentifierNode, skipTrivia } from "../index.ts";
import {
	type Assignment,
	type AttributeContainer,
	type IdEqualsIdStatement,
	type SourceFile,
	type SymbolTable,
	type SyntaxNode,
	syntaxKind,
	syntaxNodeFlags,
} from "../types.ts";
import * as languageFacts from "./languageFacts.ts";
import { escapeIdentifierText, getStart, syntaxNodeToRange } from "./util.ts";

// TODO: Rewrite pattern matching + completion
// Currently, we use this hack with "inclusiveEnd"
// TODO: May add "| undefined" to rettype
export function getCompletions(
	doc: DocumentLike,
	sourceFile: SourceFile,
	position: lst.Position,
): lst.CompletionItem[] {
	const symbols = sourceFile.symbols;
	if (!symbols) throw "sourceFile is not bound";

	const g = sourceFile.graph;
	if (!g) return [];

	const offset = doc.offsetAt(position);

	const node = findNodeAtOffset(g, offset, true);
	if (!node) return [];
	const prevOffsetNode = findNodeAtOffset(g, offset - 1, true);

	const parent = node.parent;
	if (parent?.kind === syntaxKind.Assignment && (parent as Assignment).leftId === node) {
		// The range of the node includes the whitespace before it
		const isInsideOfName = offset > getStart(sourceFile, node);
		return getAttributeCompletions(
			doc,
			sourceFile,
			position,
			isInsideOfName ? node : undefined,
		);
	}

	const prevOffsetNodeParent = prevOffsetNode?.parent;

	if (
		(parent?.parent && isEdgeStatement(parent.parent)) ||
		(prevOffsetNodeParent?.parent && isEdgeStatement(prevOffsetNodeParent.parent))
	) {
		// const edgeStatement = parent.parent as EdgeStatement;
		return getNodeCompletions(symbols);
	}

	// Hack to fix GitHub issue #17
	// We have problems handling whitespace when finding a node at a specific offset
	// So we check if the current cursor is in an AttributeContainer ("   [   ]") and if the cursor is before the end
	if (node.kind === syntaxKind.AttributeContainer) {
		const openingBracket = (node as AttributeContainer).openBracket;
		if (openingBracket.end - 1 > offset - 1) {
			// - 1 for semantic clarity

			const exclusions =
				prevOffsetNode?.kind === syntaxKind.TextIdentifier && prevOffsetNode.symbol
					? [prevOffsetNode.symbol.name]
					: undefined;
			return getNodeCompletions(symbols, exclusions);
		}
	}

	if (node.kind === syntaxKind.TextIdentifier && parent?.kind === syntaxKind.NodeId) {
		const exclusions = node.symbol ? [node.symbol.name] : undefined;
		return getNodeCompletions(symbols, exclusions);
	}

	if (
		node.kind === syntaxKind.AttributeContainer ||
		((node.kind === syntaxKind.CommaToken || node.kind === syntaxKind.SemicolonToken) &&
			parent?.kind === syntaxKind.Assignment &&
			offset >= node.end) // The range of the separator includes the whitespace before it
	) {
		return getAttributeCompletions(doc, sourceFile, position);
	}

	const prevNode = findNodeAtOffset(g, node.pos - 1, true);
	if (!prevNode) return [];

	if (isIdentifierNode(prevNode)) {
		const p = prevNode.parent;
		if (p) {
			switch (p.kind) {
				case syntaxKind.NodeId:
					return getNodeCompletions(symbols);
				case syntaxKind.Assignment:
					return getAssignmentCompletion(p as Assignment);
				case syntaxKind.IdEqualsIdStatement:
					return getAssignmentCompletion(p as IdEqualsIdStatement);
			}
		}
	}

	if (node.flags & syntaxNodeFlags.ContainsErrors || node.end === node.pos) {
		const attribute = prevNode;
		if (!attribute) return [];

		if (!attribute.parent) return []; // The graph itself does not have a parent

		const parent = attribute.parent;
		if (parent.kind === syntaxKind.Assignment) {
			return getAssignmentCompletion(parent as Assignment);
		}
		if (parent.kind === syntaxKind.IdEqualsIdStatement) {
			return getAssignmentCompletion(parent as IdEqualsIdStatement);
		}
	}

	return [];
}

function getAssignmentCompletion(
	assignment: Assignment | IdEqualsIdStatement,
): lst.CompletionItem[] {
	const property = getIdentifierText(assignment.leftId);
	if (!property) return [];

	const attribute = property.toLowerCase();
	if (languageFacts.colorAttributes.has(attribute)) return getColorCompletions();

	switch (attribute) {
		case "shape":
			return getShapeCompletions();
		default:
			return [];
	}
}

function getShapeCompletions(): lst.CompletionItem[] {
	const kind = lst.CompletionItemKind.EnumMember;
	return languageFacts.shapes.map(s => ({
		kind,
		label: escapeIdentifierText(s),
	}));
}

function getColorCompletions(): lst.CompletionItem[] {
	const kind = lst.CompletionItemKind.Color;
	const colors = languageFacts.colors;

	return Object.keys(colors).map(label => ({
		kind,
		label,
		// If the completion kind is "color", the documentation can hold the color code
		// The color name is then displayed along with a preview of the color
		documentation: (colors as { [i: string]: string })[label],
	}));
}

/**
 * @param partialAttribute The attribute name at the position, which will be replaced
 */
function getAttributeCompletions(
	doc: DocumentLike,
	sourceFile: SourceFile,
	position: lst.Position,
	partialAttribute?: SyntaxNode,
): lst.CompletionItem[] {
	const kind = lst.CompletionItemKind.Property;
	const range = partialAttribute
		? syntaxNodeToRange(doc, sourceFile, partialAttribute)
		: { start: position, end: position };

	const { content } = sourceFile;
	const hasEqualsSign =
		partialAttribute && content.charAt(skipTrivia(content, partialAttribute.end)) === "=";

	return languageFacts.attributes.map(label => ({
		kind,
		label,
		documentation: languageFacts.attributeDescriptions[label.toLowerCase()],
		textEdit: {
			range,
			newText: escapeIdentifierText(label) + (hasEqualsSign ? "" : "="),
		},
	}));
}

function getNodeCompletions(
	symbols: SymbolTable,
	exlucdedSymbols?: string[],
): lst.CompletionItem[] {
	const res: lst.CompletionItem[] = [];
	for (const value of symbols.values()) {
		if (exlucdedSymbols?.includes(value.name)) continue;

		const isHtml = value.firstMention.kind === syntaxKind.HtmlIdentifier;
		res.push({
			label: isHtml ? value.name : escapeIdentifierText(value.name),
			kind: lst.CompletionItemKind.Variable,
		});
	}

	return res;
}
