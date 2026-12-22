import { getIdentifierText, nodeContainsErrors } from "./checker.ts";
import { isIdentifierNode } from "./parser.ts";
import {
	type Assignment,
	type AttributeContainer,
	type AttributeStatement,
	type ColorTable,
	type CompassPortDeclaration,
	type EdgeRhs,
	type EdgeStatement,
	type Graph,
	type GraphContext,
	graphContext,
	type IdEqualsIdStatement,
	type Identifier,
	type NodeId,
	type NodeStatement,
	type NormalPortDeclaration,
	type QuotedTextIdentifier,
	type SourceFile,
	type Statement,
	type SubGraph,
	type SubGraphStatement,
	type SymbolTable,
	type SyntaxNode,
	type SyntaxNodeArray,
	syntaxKind,
	type TypeSymbol,
} from "./types.ts";

/** Attributes whose value is a color or a list of colors. Lower cased. */
const colorAttributes = new Set([
	"color",
	"fillcolor",
	"bgcolor",
	"fontcolor",
	"pencolor",
	"labelfontcolor",
]);

/** Values of "colorscheme" that are in effect for the elements of a (sub) graph */
interface ColorSchemes {
	graph?: string;
	node?: string;
	edge?: string;
}

interface Binder {
	bind(file: SourceFile): void;
}

const binder = createBinder();

export function bindSourceFile(file: SourceFile) {
	binder.bind(file);
}

function createBinder(): Binder {
	let parent: SyntaxNode | undefined;
	let symbolTable: SymbolTable | undefined;
	let colorTable: ColorTable | undefined;
	let colorSchemes: ColorSchemes = {};
	let gc: GraphContext = graphContext.None;

	function bind(node: SyntaxNode): void {
		if (!node) return;

		const saveParent = parent;
		const saveContext = gc;

		node.parent = saveParent;
		node.graphContext = saveContext;

		parent = node;

		innerBind(node);

		parent = saveParent;
		gc = saveContext;
	}

	function innerBind(node: SyntaxNode): void {
		switch (node.kind) {
			case syntaxKind.DirectedGraph:
			case syntaxKind.UndirectedGraph:
				return bindGraph(node as Graph);
			case syntaxKind.AttributeStatement:
				return bindAttributeStatement(node as AttributeStatement);
			case syntaxKind.EdgeStatement:
				return bindEdgeStatement(node as EdgeStatement);
			case syntaxKind.NodeStatement:
				return bindNodeStatement(node as NodeStatement);
			case syntaxKind.SubGraph:
				return bindSubGraph(node as SubGraph);
			case syntaxKind.SubGraphStatement:
				return bindSubGraphStatement(node as SubGraphStatement);
			case syntaxKind.IdEqualsIdStatement:
				return bindIdEqualsIdStatement(node as IdEqualsIdStatement);
			case syntaxKind.QuotedTextIdentifier:
				return bindQuotedTextIdentifier(node as QuotedTextIdentifier);
			case syntaxKind.EdgeRhs:
				return bindEdgeRhs(node as EdgeRhs);
			case syntaxKind.AttributeContainer:
				return bindAttributeContainer(node as AttributeContainer);
			case syntaxKind.Assignment:
				return bindAssignment(node as Assignment);
			case syntaxKind.NormalPortDeclaration:
				return bindNormalPortDeclaration(node as NormalPortDeclaration);
			case syntaxKind.CompassPortDeclaration:
				return bindCompassPortDeclaration(node as CompassPortDeclaration);
			case syntaxKind.NodeId:
				return bindNodeId(node as NodeId);
			default:
				if (node.kind >= syntaxKind.FirstNode) throw "TODO";
		}
	}

	function bindGraph(node: Graph) {
		if (node.strict) {
			gc |= graphContext.Strict;
		}
		switch (node.kind) {
			case syntaxKind.DirectedGraph:
				gc |= graphContext.Directed;
				break;
			case syntaxKind.UndirectedGraph:
				gc |= graphContext.Undirected;
				break;
		}

		if (node.id) {
			bind(node.id);
			ensureGlobalSymbol(node.id); // needs the concatenated text, see bindNodeId
		}
		if (node.strict) bind(node.strict);
		bindChildren(node.statements);
	}

	function bindAttributeStatement(node: AttributeStatement) {
		// ensureGlobalSymbol(node.subject); // TODO: this treats "node", "edge", "graph" as symbols. is this correct?
		bind(node.subject);
		bindChildren(node.attributes);

		const target = getAttributeStatementTarget(node);
		colorSchemes[target] = getOwnColorScheme(node.attributes) ?? colorSchemes[target];
		bindColors(node.attributes, colorSchemes[target]);

		if (node.terminator) bind(node.terminator);
	}

	function bindEdgeStatement(node: EdgeStatement) {
		bindChildren(node.attributes);
		bindColors(node.attributes, getOwnColorScheme(node.attributes) ?? colorSchemes.edge);
		bindChildren(node.rhs);
		bind(node.source);
		if (node.terminator) bind(node.terminator);
	}

	function bindNodeStatement(node: NodeStatement) {
		// not calling "ensureSymbol(node.id)" because "node.id" is a NodeId which has the ID property
		bind(node.id);

		bindChildren(node.attributes);
		bindColors(node.attributes, getOwnColorScheme(node.attributes) ?? colorSchemes.node);
		if (node.terminator) bind(node.terminator);
	}

	function bindSubGraph(node: SubGraph) {
		if (node.id) {
			/* ensureSymbol(node.id); */ bind(node.id);
		}

		// Sub graphs inherit the defaults, but do not change those of their parent
		const saveColorSchemes = colorSchemes;
		colorSchemes = { ...saveColorSchemes };
		bindChildren(node.statements);
		colorSchemes = saveColorSchemes;
	}

	function bindSubGraphStatement(node: SubGraphStatement) {
		bind(node.subgraph);
		if (node.terminator) bind(node.terminator);
	}

	function bindIdEqualsIdStatement(node: IdEqualsIdStatement) {
		bind(node.leftId);

		bind(node.rightId); // TODO: What to do with rightId? Also add it to the symbol table? Or create a value table?

		if (node.rightId && !nodeContainsErrors(node.rightId)) {
			// if right-id is all-okay, we can look if it provides something for our tables

			const attributeName = getAttributeName(node.leftId);
			if (attributeName === "colorscheme") {
				colorSchemes.graph = getColorSchemeName(node.rightId);
			} else if (colorAttributes.has(attributeName)) {
				addColor(node.rightId, colorSchemes.graph);
			}
		}

		if (node.terminator) bind(node.terminator);
	}

	function bindQuotedTextIdentifier(node: QuotedTextIdentifier) {
		bindChildren(node.values);
		node.concatenation = node.values.map(v => v.text).join("");
	}

	function bindEdgeRhs(node: EdgeRhs) {
		bind(node.operation);
		bind(node.target);
	}

	function bindAttributeContainer(node: AttributeContainer) {
		bind(node.openBracket);
		bindChildren(node.assignments);
		bind(node.closeBracket);
	}

	function bindAssignment(node: Assignment) {
		const attrContainer = node.parent as AttributeContainer;
		console.assert(!!attrContainer);
		const superParentStatement = attrContainer.parent as Statement;
		console.assert(!!superParentStatement);

		bind(node.leftId);

		// TODO: This is crap, fix it

		let carrierIdentifier: Identifier | undefined;
		switch (superParentStatement.kind) {
			case syntaxKind.NodeStatement:
				carrierIdentifier = superParentStatement.id.id;
				break;
			case syntaxKind.EdgeStatement:
				// carrierIdentifier = superParentStatement.source.id;
				break;
			case syntaxKind.SubGraphStatement:
				// carrierIdentifier = superParentStatement.id;
				break;
			case syntaxKind.AttributeStatement:
				// carrierIdentifier = superParentStatement.subject;
				break;
		}

		if (carrierIdentifier) ensureMemberSymbol(node.leftId, carrierIdentifier);

		bind(node.rightId); // TODO: What to do with rightId? Also add it to the symbol table? Or create a value table?

		if (node.terminator) bind(node.terminator);
	}

	function bindNormalPortDeclaration(node: NormalPortDeclaration) {
		bind(node.colon);
		bind(node.id);
		ensureGlobalSymbol(node.id); // needs the concatenated text, see bindNodeId
		if (node.compassPt) bind(node.compassPt);
	}

	function bindCompassPortDeclaration(node: CompassPortDeclaration) {
		bind(node.colon);
		if (node.compassPt) bind(node.compassPt);
	}

	function bindNodeId(node: NodeId) {
		bind(node.id);
		ensureGlobalSymbol(node.id); // global symbol calls concatenated text, we need to bind the id beforehand
		if (node.port) bind(node.port);
	}

	function bindChildren(nodes: SyntaxNodeArray<SyntaxNode>): void {
		for (const n of nodes) bind(n);
	}

	function createSymbolTable(): SymbolTable {
		return new Map<string, TypeSymbol>();
	}

	function ensureMemberSymbol(node: SyntaxNode, carrier: Identifier) {
		if (node && carrier && isIdentifierNode(node)) {
			const name = getSymbolName(node);
			if (name === undefined) return;

			const carrierSymbol = carrier.symbol;
			if (carrierSymbol === undefined) return; // Empty identifiers do not have a symbol

			let symbols = carrierSymbol.members;
			if (symbols === undefined) carrierSymbol.members = symbols = createSymbolTable();

			ensureSymbolOnTable(name, node, symbols);
			return;
		}
		console.warn("ensureSymbol called on non-identifier node");
	}

	function ensureGlobalSymbol(node: SyntaxNode) {
		if (node && isIdentifierNode(node)) {
			const symbols = symbolTable;
			const name = getSymbolName(node);

			if (name === undefined) return;
			if (symbols === undefined) throw "symbolTable is undefined";

			ensureSymbolOnTable(name, node, symbols);
			return;
		}
		console.warn("ensureSymbol called on non-identifier node");
	}

	function ensureSymbolOnTable(name: string, node: SyntaxNode, symbols: SymbolTable) {
		if (!name) return;
		let sym = symbols.get(name);
		if (sym === undefined) {
			sym = createSymbol(name, node);
			symbols.set(name, sym);
		} else {
			if (!sym.references) sym.references = [node];
			else sym.references.push(node);
		}
		node.symbol = sym;
	}

	function addColor(node: Identifier, scheme: string | undefined) {
		if (colorTable === undefined) throw "colorTable is undefined";
		colorTable.push({ node, scheme });
	}

	/** Needs to be called after the attributes have been bound */
	function bindColors(
		attributes: SyntaxNodeArray<AttributeContainer>,
		scheme: string | undefined,
	) {
		for (const { assignments } of attributes) {
			for (const { leftId, rightId } of assignments) {
				if (colorAttributes.has(getAttributeName(leftId)) && !nodeContainsErrors(rightId)) {
					addColor(rightId, scheme);
				}
			}
		}
	}

	function getOwnColorScheme(
		attributes: SyntaxNodeArray<AttributeContainer>,
	): string | undefined {
		let scheme: string | undefined;
		for (const { assignments } of attributes) {
			for (const { leftId, rightId } of assignments) {
				if (getAttributeName(leftId) === "colorscheme")
					scheme = getColorSchemeName(rightId);
			}
		}
		return scheme;
	}

	function getColorSchemeName(id: Identifier): string {
		return getIdentifierText(id).toLowerCase();
	}

	function getAttributeStatementTarget(node: AttributeStatement): keyof ColorSchemes {
		switch (node.subject.kind) {
			case syntaxKind.GraphKeyword:
				return "graph";
			case syntaxKind.NodeKeyword:
				return "node";
			case syntaxKind.EdgeKeyword:
				return "edge";
		}
	}

	function createSymbol(name: string, node: SyntaxNode): TypeSymbol {
		if (!name) throw "name is falsy";
		if (!node) throw "node is undefined or null";
		return {
			name,
			firstMention: node,
			references: undefined,
		};
	}

	function getAttributeName(id: Identifier): string {
		return getIdentifierText(id).trim().toLowerCase();
	}

	/** `<a>` and `a` are different nodes, so the brackets have to be part of the symbol name */
	function getSymbolName(id: Identifier): string {
		const text = getIdentifierText(id);
		return id.kind === syntaxKind.HtmlIdentifier ? `<${text}>` : text;
	}

	return {
		bind: file => {
			symbolTable = createSymbolTable();
			colorTable = [];
			colorSchemes = {};
			const { graph } = file;
			if (graph) bind(graph);
			file.symbols = symbolTable;
			file.colors = colorTable;
		},
	};
}
