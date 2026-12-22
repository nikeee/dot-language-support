import type * as lst from "vscode-languageserver-types";

import { findNodeAtOffset, getIdentifierText } from "../checker.ts";
import type { DocumentLike } from "../index.ts";
import { isIdentifierNode } from "../parser.ts";
import {
	type Assignment,
	type EdgeRhs,
	type EdgeSourceOrTarget,
	type EdgeStatement,
	type Graph,
	type IdEqualsIdStatement,
	type Identifier,
	type SourceFile,
	type SubGraph,
	type SubGraphStatement,
	type SyntaxNode,
	syntaxKind,
	syntaxKindNames,
} from "../types.ts";
import { getEdgeStr } from "./command/common.ts";
import { attributeDescriptions } from "./languageFacts.ts";
import { getStart, posRangeToRange } from "./util.ts";

/** Text of the identifier like it was written, but without quotes and escapes */
function getDisplayText(id: Identifier): string {
	const text = getIdentifierText(id);
	return id.kind === syntaxKind.HtmlIdentifier ? `<${text}>` : text;
}

function getAttributeDescription(attribute: string): string | undefined {
	const name = attribute.toLowerCase();
	return Object.hasOwn(attributeDescriptions, name) ? attributeDescriptions[name] : undefined;
}

interface HoverResult {
	contents: string;
	range?: { pos: number; end: number };
}

export function hover(
	doc: DocumentLike,
	sourceFile: SourceFile,
	position: lst.Position,
): lst.Hover | undefined {
	const offset = doc.offsetAt(position);

	const g = sourceFile.graph;
	if (!g) return undefined;

	const node = findNodeAtOffset(g, offset);
	if (node === undefined) return undefined;

	return getNodeHover(doc, sourceFile, node);
}

function getNodeHover(doc: DocumentLike, sf: SourceFile, n: SyntaxNode): lst.Hover | undefined {
	const result = getHoverContents(sf, n);

	if (result) {
		const { pos, end } = result.range ?? { pos: n.pos, end: n.end };
		return {
			contents: result.contents,
			range: posRangeToRange(doc, sf, pos, end),
		};
	}
	return undefined;
}

function getAssignedLabel(node: Identifier): string | undefined {
	const label = node.symbol?.members?.get("label");
	if (!label) return undefined;

	// If there are multiple assignments, the last one wins
	// Mentions are not sorted, because the target of an edge is bound before its source
	const lastMention = (label.references ?? []).reduce(
		(last, curr) => (curr.pos > last.pos ? curr : last),
		label.firstMention,
	);
	const assignment = lastMention.parent as Assignment;
	return getDisplayText(assignment.rightId);
}

// TODO: Maybe improve this to use something like
// type HoverHandler = (node: SyntaxNode, parent?: SyntaxNode) => undefined | string;
// TODO: Handle all leafs of the syntax tree
function getHoverContents(sf: SourceFile, n: SyntaxNode): HoverResult | undefined {
	if (isIdentifierNode(n)) {
		const parent = n.parent;
		if (parent) {
			switch (parent.kind) {
				case syntaxKind.NodeId: {
					// See https://github.com/nikeee/dot-language-support/issues/83
					const label = getAssignedLabel(n);
					if (label) return { contents: `(node) ${getDisplayText(n)}: ${label}` };
					return { contents: `(node) ${getDisplayText(n)}` };
				}
				case syntaxKind.Assignment: {
					const assignment = parent as Assignment;
					const left = getDisplayText(assignment.leftId);
					const right = getDisplayText(assignment.rightId);
					const desc = getAttributeDescription(left);
					const base = `(assignment) \`${left}\` = \`${right}\``;
					return {
						contents: desc ? `${base}\n\n${desc}` : base,
						range: { pos: assignment.pos, end: assignment.end },
					};
				}
				case syntaxKind.DirectedGraph:
					return getGraphHover(parent as Graph);
				case syntaxKind.UndirectedGraph:
					return getGraphHover(parent as Graph);
				case syntaxKind.SubGraphStatement: {
					const sgs = parent as SubGraphStatement;
					const sg = sgs.subgraph;
					return {
						contents: sg.id ? `(sub graph) ${getDisplayText(sg.id)}` : "(sub graph)",
						range: { pos: sgs.pos, end: sgs.end },
					};
				}
				case syntaxKind.SubGraph: {
					const sg = parent as SubGraph;
					return {
						contents: sg.id ? `(sub graph) ${getDisplayText(sg.id)}` : "(sub graph)",
						range: { pos: sg.pos, end: sg.end },
					};
				}
				case syntaxKind.IdEqualsIdStatement: {
					const idEqId = parent as IdEqualsIdStatement;
					const left = getDisplayText(idEqId.leftId);
					const right = getDisplayText(idEqId.rightId);
					const desc = getAttributeDescription(left);
					const base = `(graph property) \`${left}\` = \`${right}\``;
					return {
						contents: desc ? `${base}\n\n${desc}` : base,
						range: { pos: idEqId.pos, end: idEqId.end },
					};
				}
				case syntaxKind.EdgeRhs:
					return getEdgeHover(parent as EdgeRhs);
			}
			const nodeId = findParentNodeId(parent);
			if (nodeId) {
				const text = sf.content.substring(getStart(sf, nodeId), nodeId.end);
				return {
					contents: `(port) ${text}`,
					range: { pos: nodeId.pos, end: nodeId.end },
				};
			}
			const fallbackParent = syntaxKindNames[parent.kind];
			return fallbackParent ? { contents: fallbackParent } : undefined;
		}

		const fallback = syntaxKindNames[n.kind];
		return fallback ? { contents: `(${fallback.toLowerCase()})` } : undefined;
	}

	switch (n.kind) {
		case syntaxKind.GraphKeyword:
		case syntaxKind.DigraphKeyword:
		case syntaxKind.StrictKeyword:
			return getGraphHover(n.parent as Graph);

		// TODO: Why does findNodeAtOffset() return a non-leaf node
		// Did not expect to need to have this here.
		case syntaxKind.DirectedGraph:
		case syntaxKind.UndirectedGraph:
			return getGraphHover(n as Graph);

		case syntaxKind.DirectedEdgeOp:
		case syntaxKind.UndirectedEdgeOp:
			return getEdgeHover(n.parent as EdgeRhs);

		default:
			return undefined;
	}
}

/** Finds the node that a port declaration belongs to */
function findParentNodeId(port: SyntaxNode): SyntaxNode | undefined {
	let curr: SyntaxNode | undefined = port;
	while (
		curr?.kind === syntaxKind.NormalPortDeclaration ||
		curr?.kind === syntaxKind.CompassPortDeclaration
	) {
		curr = curr.parent;
	}
	return curr?.kind === syntaxKind.NodeId ? curr : undefined;
}

function getGraphHover(g: Graph): HoverResult {
	const direction = g.kind === syntaxKind.DirectedGraph ? "directed" : "undirected";
	const graphId = g.id;
	const strict = g.strict ? "strict " : "";
	const contents = graphId
		? `(${strict}${direction} graph) ${getDisplayText(graphId)}`
		: `(${strict}${direction} graph)`;
	return { contents, range: { pos: g.pos, end: g.end } };
}

function getEdgeHover(n: EdgeRhs): HoverResult | undefined {
	const p = n.parent as EdgeStatement;
	if (!p || p.rhs.length === 0) return undefined;

	const index = p.rhs.indexOf(n);
	const source =
		index > 0
			? [p.rhs[index - 1].target, ...(p.rhs[index - 1].additionalTargets ?? [])]
			: [p.source, ...(p.additionalSources ?? [])];
	const target = [n.target, ...(n.additionalTargets ?? [])];

	const getText = (nodes: EdgeSourceOrTarget[]) =>
		nodes.map(getEdgeSourceOrTargetText).join(", ");

	return {
		contents: `(edge) ${getText(source)} ${getEdgeStr(n.operation.kind)} ${getText(target)}`,
		range: { pos: source[0].pos, end: n.end },
	};
}

function getEdgeSourceOrTargetText(n: EdgeSourceOrTarget): string {
	return n.kind === syntaxKind.NodeId
		? getDisplayText(n.id)
		: n.id !== undefined
			? `${getDisplayText(n.id)}`
			: "sub graph";
}
