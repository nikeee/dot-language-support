import { describe, test } from "node:test";
import { expect } from "expect";

import { ensureDocAndSourceFile, ensureGraph } from "./testUtils.ts";
import { commandIds, getCodeActions } from "../src/service/codeAction.ts";
import { getDocumentColors } from "../src/service/colorProvider.ts";
import { getDocumentSymbols } from "../src/service/documentSymbol.ts";
import { hover } from "../src/service/hover.ts";
import { findReferences } from "../src/service/reference.ts";
import {
	type EdgeStatement,
	type NodeId,
	type NodeStatement,
	type SourceFile,
	syntaxKind,
} from "../src/types.ts";

const text = (sf: SourceFile, nodes?: readonly NodeId[]) =>
	nodes?.map(n => sf.content.substring(n.pos, n.end).trim());

void describe("Node lists", () => {
	void test("in node statements", () => {
		const [, sf] = ensureDocAndSourceFile("graph { a, b:p , c [shape=box]; d }");
		expect(sf.diagnostics).toEqual([]);

		const [list, single] = ensureGraph(sf).statements as unknown as NodeStatement[];
		expect(list.kind).toBe(syntaxKind.NodeStatement);
		expect(text(sf, [list.id])).toEqual(["a"]);
		expect(text(sf, list.additionalIds)).toEqual(["b:p", "c"]);
		expect(list.attributes).toHaveLength(1);
		expect(single.additionalIds).toBeUndefined();
	});

	void test("in edge statements", () => {
		const [, sf] = ensureDocAndSourceFile("digraph { a, b -> c, d -> { e } -> f; g }");
		expect(sf.diagnostics).toEqual([]);
		expect(ensureGraph(sf).statements).toHaveLength(2);

		const edge = ensureGraph(sf).statements[0] as EdgeStatement;
		expect(text(sf, edge.additionalSources)).toEqual(["b"]);
		expect(edge.rhs.map(r => text(sf, r.additionalTargets))).toEqual([
			["d"],
			undefined,
			undefined,
		]);
	});

	for (const content of [
		"digraph { a, }",
		"digraph { a, ; b }",
		"digraph { a, { b } }",
		"digraph { { b }, a }",
		"digraph { a -> b, { c } }",
		"digraph { , a }",
		"digraph { a, node }",
		"digraph { a [x=y], b }",
	]) {
		void test(`reports ${content}`, () => {
			expect(ensureDocAndSourceFile(content)[1].diagnostics.length).toBeGreaterThan(0);
		});
	}

	void test("all nodes are supported by the language service", () => {
		const content = 'digraph { a, b [label="x" color=red]; b, c -> d, e }';
		const [doc, sf] = ensureDocAndSourceFile(content);
		const at = (needle: string) => doc.positionAt(content.indexOf(needle));

		expect([...sf.symbols!.keys()].sort()).toEqual(["a", "b", "c", "d", "e"]);
		expect(getDocumentSymbols(doc, sf)[0].children!.map(c => c.name)).toEqual([
			"a",
			"b",
			"c",
			"d",
			"e",
		]);
		expect(findReferences(doc, sf, at("b ["), { includeDeclaration: true })).toHaveLength(2);
		expect(hover(doc, sf, at("a, b"))?.contents).toBe("(node) a: x");
		expect(hover(doc, sf, at("b, c"))?.contents).toBe("(node) b: x");
		expect(hover(doc, sf, at("->"))?.contents).toBe("(edge) b, c -> d, e");
		expect(getDocumentColors(doc, sf)).toHaveLength(1);
	});

	void test("the color scheme applies to all nodes", () => {
		const [doc, sf] = ensureDocAndSourceFile(
			"graph { a, b [colorscheme=svg]; b [color=green] }",
		);
		expect(getDocumentColors(doc, sf)![0].color.green).toBeCloseTo(0x80 / 255);
	});

	void test("edges using node lists are not consolidated", () => {
		for (const content of [
			"digraph { x, y -> b; x -> c }",
			"digraph { x -> b, c; x -> d }",
			"digraph { x -> b; x, y -> c }",
			"digraph { x -> b; x -> c, d }",
		]) {
			const [doc, sf] = ensureDocAndSourceFile(content);
			const position = doc.positionAt(content.indexOf("x"));
			const actions = getCodeActions(doc, sf, { start: position, end: position }) ?? [];
			expect(actions.map(a => a.command)).not.toContain(commandIds.ConsolidateDescendants);
		}
	});
});
