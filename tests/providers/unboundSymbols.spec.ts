import { describe, test } from "node:test";
import { expect } from "expect";

import { ensureDocAndSourceFile } from "../testUtils.ts";
import { getCompletions } from "../../src/service/completion.ts";
import { findDeclaration, findDefinition, findReferences } from "../../src/service/reference.ts";
import { renameSymbol } from "../../src/service/rename.ts";

function request(content: string, offset: number) {
	const [doc, sf] = ensureDocAndSourceFile(content);
	const position = doc.positionAt(offset);
	return {
		references: findReferences(doc, sf, position, { includeDeclaration: true }).map(
			r => r.range.start.character,
		),
		definition: findDefinition(doc, sf, position)?.range.start.character,
		declaration: findDeclaration(doc, sf, position)?.range.start.character,
	};
}

void describe("Identifiers without a symbol", () => {
	const cases: [content: string, needle: string][] = [
		["graph { a [color=red] }", "red"],
		["graph { node [color=red] }", "color"],
		["graph { rankdir=LR }", "rankdir"],
		["graph { rankdir=LR }", "LR"],
		["graph { subgraph foo { a } }", "foo"],
		['graph { "" }', '""'],
		["graph { a:p:n }", "n }"],
	];
	for (const [content, needle] of cases) {
		void test(`returns nothing for ${needle} in ${content}`, () => {
			expect(request(content, content.indexOf(needle))).toEqual({
				references: [],
				definition: undefined,
				declaration: undefined,
			});
		});
	}

	void test("no position of incomplete documents throws", () => {
		for (const content of [
			"digraph { a -> ; b }",
			"digraph { a [color=] }",
			'digraph "" { "" [label=x] "" -> a:"" }',
			"digraph { a: }",
			"digraph { x= }",
			"digraph { <> $ }",
		]) {
			const [doc, sf] = ensureDocAndSourceFile(content);
			for (let offset = 0; offset <= content.length; offset++) {
				request(content, offset);
				renameSymbol(doc, sf, doc.positionAt(offset), "foo");
				getCompletions(doc, sf, doc.positionAt(offset));
			}
		}
	});
});

void describe("Quoted identifiers have a symbol", () => {
	for (const [content, needle] of [
		['graph "G" { a }', '"G"'],
		['graph { a:"p" }', '"p"'],
	]) {
		void test(content, () => {
			const start = content.indexOf(needle);
			expect(request(content, start)).toEqual({
				references: [start],
				definition: start,
				declaration: start,
			});
		});
	}
});
