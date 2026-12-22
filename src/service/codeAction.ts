import type * as lst from "vscode-languageserver-types";
import { CodeActionKind } from "vscode-languageserver-types";

import {
	edgeStatementHasAttributes,
	findAllEdges,
	findNodeAtOffset,
	getAllowedEdgeOperation,
	isAttrStatement,
	isEdgeStatement,
	isNodeId,
	nodeContainsErrors,
} from "../checker.ts";
import {
	type CheckErrorCode,
	type CommandApplication,
	checkError,
	DefaultScanner,
	type DiagnosticMessage,
	type DocumentLike,
	type EdgeSourceOrTarget,
	type EdgeStatement,
	errorSource,
	forEachChild,
	type Graph,
	isIdentifierNode,
	type NodeId,
	type ParseErrorCode,
	type ScanErrorCode,
	type SourceFile,
	type SyntaxNode,
	syntaxKind,
	type TypeSymbol,
} from "../index.ts";
import * as ChangeAllOtherEdgeOpsAndFixGraphCommand from "./command/ChangeAllOtherEdgeOpsAndFixGraphCommand.ts";
import * as ChangeEdgeOpCommand from "./command/ChangeEdgeOpCommand.ts";
import * as ConsolidateDescendantsCommand from "./command/ConsolidateDescendantsCommand.ts";
import {
	type ExecutableCommand,
	getAllowedOp,
	getOppositeEdgeOp,
	getOppositeKind,
} from "./command/common.ts";
import * as RemoveSemicolonsCommand from "./command/RemoveSemicolons.ts";
import { assertNever, getStart } from "./util.ts";
import { convertDiagnostic } from "./validation.ts";

export function getCodeActions(
	doc: DocumentLike,
	sourceFile: SourceFile,
	range: lst.Range,
	_context?: lst.CodeActionContext,
): lst.CodeAction[] | undefined {
	const actions = getActionsFromDiagnostics(doc, sourceFile, range);

	for (const command of getGeneralRefactorings(doc, sourceFile, range) ?? []) {
		const action = createCodeAction(doc, sourceFile, command, CodeActionKind.RefactorRewrite);
		if (action) actions.push(action);
	}

	return actions.length === 0 ? undefined : actions;
}

/**
 * Resolves the command to its edit, so clients do not need to know how to execute the command. The
 * command must not be part of the action, because clients would execute it after applying the edit.
 */
function createCodeAction(
	doc: DocumentLike,
	file: SourceFile,
	command: lst.Command,
	kind: lst.CodeActionKind,
): lst.CodeAction | undefined {
	const application = executeCommand(doc, file, command as ExecutableCommand<unknown[]>);
	return application && { title: command.title, kind, edit: application.edit };
}

function getActionsFromDiagnostics(
	doc: DocumentLike,
	file: SourceFile,
	range: lst.Range,
): lst.CodeAction[] {
	const rangeStartOffset = doc.offsetAt(range.start);
	const rangeEndOffset = doc.offsetAt(range.end);

	const res: lst.CodeAction[] = [];
	for (const d of file.diagnostics) {
		// The code action request has to be for the error message range
		if (!isInRange(rangeStartOffset, rangeEndOffset, d.start, d.end)) continue;

		for (const command of getCommandsForDiagnostic(doc, file, d) ?? []) {
			const action = createCodeAction(doc, file, command, CodeActionKind.QuickFix);
			if (action) res.push({ ...action, diagnostics: [convertDiagnostic(doc, d)] });
		}
	}
	return res;
}

function getGeneralRefactorings(
	doc: DocumentLike,
	file: SourceFile,
	range: lst.Range,
): lst.Command[] | undefined {
	if (!file.graph) return undefined;

	const g = file.graph;
	const kw = g.keyword;

	const rangeStartOffset = doc.offsetAt(range.start);
	const rangeEndOffset = doc.offsetAt(range.end);

	const keywordStart = getStart(file, kw);

	// Check if the user clicked on "graph" or "digraph" so we can offer graph conversion

	const res = [];

	if (isInRange(rangeStartOffset, rangeEndOffset, keywordStart, kw.end)) {
		// Only offer graph refactoring if the graph has no errors
		if (!subtreeContainsErrors(g)) {
			const oppositeGraphType = getOppositeKind(kw.kind);
			const convertGraph = convertGraphTypeCommand(file, g, oppositeGraphType);
			res.push(convertGraph);
		}
	}

	if (rangeStartOffset === rangeEndOffset) {
		const candidates: EdgeStatement[] = [];

		let clickedNode = findNodeAtOffset(g, rangeStartOffset);
		if (clickedNode && !!clickedNode.parent) {
			if (clickedNode.kind === syntaxKind.SemicolonToken) {
				res.push(RemoveSemicolonsCommand.create());
			}

			if (isIdentifierNode(clickedNode)) {
				clickedNode = clickedNode.parent as SyntaxNode;
			}
			const clickedEdgeStatement = clickedNode.parent;
			if (clickedEdgeStatement && !subtreeContainsErrors(clickedEdgeStatement)) {
				if (
					isEdgeStatement(clickedEdgeStatement) &&
					clickedEdgeStatement.rhs.length === 1 &&
					!hasPort(clickedEdgeStatement.rhs[0].target) &&
					!usesNodeList(clickedEdgeStatement) &&
					isNodeId(clickedEdgeStatement.source) &&
					!edgeStatementHasAttributes(
						clickedEdgeStatement,
					) /* We only support edge statements that have no attributes */
				) {
					candidates.push(clickedEdgeStatement);

					// TODO: May use "getEdges"?

					const source = clickedEdgeStatement.source;

					const targetNodes = new Set(getNodeSymbols(clickedEdgeStatement.rhs[0].target));
					const graphParent = clickedEdgeStatement.parent;
					if (graphParent) {
						let hasVisitedStatement = false;
						let hasVisitedNodeModifier = false;
						forEachChild(graphParent, statement => {
							if (statement === clickedEdgeStatement) {
								hasVisitedStatement = true;
								return undefined;
							}

							if (hasVisitedNodeModifier) {
								return;
							}
							if (hasVisitedStatement) {
								// If we have visited the clicked statement AND...
								if (
									isAttrStatement(statement) || // we have encountered a semantic-changing AttrStatement
									subtreeContainsErrors(statement) // ...or there is an error in the sub tree
								) {
									// ... then we want to stop here.

									// TODO: We may make this less strict, allowing graph modifications or something

									// We have visited a statement that changes the behavior of the following notes
									// We dont want to proceed here
									hasVisitedNodeModifier = true;
									return true;
								}
							}

							if (hasVisitedStatement) {
								if (
									isEdgeStatement(statement) &&
									statement.rhs.length === 1 &&
									!hasPort(statement.rhs[0].target) &&
									!usesNodeList(statement) &&
									statement.attributes.length ===
										0 /* We only support edge statements that have no attributes */
								) {
									const statementSource = statement.source;
									if (
										isNodeId(statementSource) &&
										statementSource.id.symbol === source.id.symbol &&
										// Everything before the target will be removed
										!containsComment(
											file,
											statement.pos,
											statement.rhs[0].target.pos,
										) &&
										getPortText(file, statementSource) ===
											getPortText(file, source)
									) {
										// A subgraph contains every node only once
										const nodes = getNodeSymbols(statement.rhs[0].target);
										if (nodes.some(n => targetNodes.has(n))) return undefined;
										for (const n of nodes) targetNodes.add(n);

										candidates.push(statement);
									}
								}
							}
							return undefined;
						});
					}
				}

				if (candidates.length > 1) {
					const action = ConsolidateDescendantsCommand.create(candidates, true);
					res.push(action);
				}
			}
		}
	}

	return res.length === 0 ? undefined : res;
}

function getCommandsForDiagnostic(
	doc: DocumentLike,
	file: SourceFile,
	d: DiagnosticMessage,
): lst.Command[] | undefined {
	switch (d.code.source) {
		case errorSource.Scan:
			return getScannerErrorCommand(doc, file, d, d.code);
		case errorSource.Parse:
			return getParserErrorCommand(doc, file, d, d.code);
		case errorSource.Check:
			return getCheckerErrorCommand(doc, file, d, d.code);
		default:
			return assertNever(d.code);
	}
}
function getScannerErrorCommand(
	_doc: DocumentLike,
	_file: SourceFile,
	d: DiagnosticMessage,
	code: ScanErrorCode,
): lst.Command[] | undefined {
	console.assert(d.code.source === errorSource.Scan);
	console.assert(code.source === errorSource.Scan);
	return undefined; // TODO
}

function getParserErrorCommand(
	_doc: DocumentLike,
	_file: SourceFile,
	d: DiagnosticMessage,
	code: ParseErrorCode,
): lst.Command[] | undefined {
	console.assert(d.code.source === errorSource.Parse);
	console.assert(code.source === errorSource.Parse);
	return undefined; // TODO
}

function getCheckerErrorCommand(
	_doc: DocumentLike,
	file: SourceFile,
	d: DiagnosticMessage,
	code: CheckErrorCode,
): lst.Command[] | undefined {
	console.assert(d.code.source === errorSource.Check);
	console.assert(code.source === errorSource.Check);
	switch (code.sub) {
		case checkError.InvalidEdgeOperation: {
			const graph = file.graph;
			if (!graph) return undefined;

			const allowedOp = getAllowedEdgeOperation(graph);
			const wrongOp = getOppositeEdgeOp(allowedOp);

			const kwk = graph.keyword.kind;

			const fixSingleEdge = ChangeEdgeOpCommand.create(d.start, d.end, allowedOp, wrongOp);
			const fixAll = convertGraphTypeCommand(file, graph, kwk);
			const convertToThisWrongType = convertGraphTypeCommand(
				file,
				graph,
				getOppositeKind(kwk),
			);
			return [fixSingleEdge, fixAll, convertToThisWrongType];
		}
		case checkError.InvalidShapeName:
			return undefined; // Fixing spelling errors is not supported
	}
}

function convertGraphTypeCommand(
	file: SourceFile,
	graph: Graph,
	changeToGraphType: typeof syntaxKind.DigraphKeyword | typeof syntaxKind.GraphKeyword,
) {
	const changeToEdgeOp = getAllowedOp(changeToGraphType);

	const allEdges = findAllEdges(graph);
	const edgeOffsets = allEdges
		.filter(e => e.operation.kind !== changeToEdgeOp)
		.map(e => ({
			start: getStart(file, e.operation),
			end: e.operation.end,
		}));

	const graphTypeOffset = {
		start: getStart(file, graph.keyword),
		end: graph.keyword.end,
	};

	return ChangeAllOtherEdgeOpsAndFixGraphCommand.create(
		edgeOffsets,
		changeToEdgeOp,
		graphTypeOffset,
		graph.keyword.kind,
		changeToGraphType,
	);
}

function isInRange(
	rangeStartOffset: number,
	rangeEndOffset: number,
	startOffset: number,
	endOffset: number,
): boolean {
	if (rangeStartOffset === rangeEndOffset)
		return startOffset <= rangeStartOffset && rangeEndOffset <= endOffset;
	if (rangeStartOffset === startOffset && rangeEndOffset === endOffset) return true;
	return false; // TODO
}

export const commandIds = {
	ChangeEdgeOp: "DOT.changeEdgeOp",
	ConvertGraphType: "DOT.convertGraphType",
	ConsolidateDescendants: "DOT.consolidateDescendants",
	RemoveSemicolons: "DOT.removeSemicolons",
} as const;
export type CommandIds = (typeof commandIds)[keyof typeof commandIds];

type CommandHandler = (
	doc: DocumentLike,
	sourceFile: SourceFile,
	cmd: ExecutableCommand<unknown[]>,
) => CommandApplication | undefined;

interface CommandHandlers {
	[i: string]: CommandHandler;
}

const commandHandlers: CommandHandlers = {
	[commandIds.ChangeEdgeOp]: ChangeEdgeOpCommand.execute,
	[commandIds.ConvertGraphType]: ChangeAllOtherEdgeOpsAndFixGraphCommand.execute,
	[commandIds.ConsolidateDescendants]: ConsolidateDescendantsCommand.execute,
	[commandIds.RemoveSemicolons]: RemoveSemicolonsCommand.execute,
};

export function getAvailableCommands() {
	return Object.keys(commandHandlers);
}

export function executeCommand(
	doc: DocumentLike,
	sourceFile: SourceFile,
	cmd: ExecutableCommand<unknown[]>,
): CommandApplication | undefined {
	const handler = commandHandlers[cmd.command];
	return handler === undefined ? undefined : handler(doc, sourceFile, cmd);
}

/** Symbols of all nodes that are mentioned in the passed node or subgraph */
function getNodeSymbols(node: SyntaxNode): (TypeSymbol | undefined)[] {
	if (isNodeId(node)) return [node.id.symbol];

	const symbols: (TypeSymbol | undefined)[] = [];
	forEachChild(node, child => {
		symbols.push(...getNodeSymbols(child));
	});
	return symbols;
}

function usesNodeList(edge: EdgeStatement): boolean {
	return !!edge.additionalSources || edge.rhs.some(r => !!r.additionalTargets);
}

function hasPort(node: EdgeSourceOrTarget): boolean {
	return isNodeId(node) && node.port !== undefined;
}

function getPortText(file: SourceFile, { port }: NodeId): string | undefined {
	return port ? file.content.substring(getStart(file, port), port.end) : undefined;
}

function containsComment(file: SourceFile, pos: number, end: number): boolean {
	const scanner = new DefaultScanner();
	scanner.setText(file.content, pos, end - pos);
	while (true) {
		switch (scanner.scan(false)) {
			case syntaxKind.HashCommentTrivia:
			case syntaxKind.SingleLineCommentTrivia:
			case syntaxKind.MultiLineCommentTrivia:
				return true;
			case syntaxKind.EndOfFileToken:
				return false;
		}
	}
}

function subtreeContainsErrors(node: SyntaxNode): boolean {
	if (nodeContainsErrors(node)) return true;

	let hasError = false;
	forEachChild(node, child => {
		if (nodeContainsErrors(child)) {
			hasError = true;
		}
		if (!hasError) {
			hasError = subtreeContainsErrors(child);
		}
	});
	return hasError;
}
