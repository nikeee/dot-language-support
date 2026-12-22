import { describe, test } from "node:test";
import { expect } from "expect";
import { TextDocument } from "vscode-languageserver-textdocument";

import { ensureDocAndSourceFile } from "../testUtils.ts";
import { getCodeActions } from "../../src/service/codeAction.ts";
import { getCompletions } from "../../src/service/completion.ts";
import { getDocumentSymbols } from "../../src/service/documentSymbol.ts";
import { findReferences } from "../../src/service/reference.ts";
import { renameSymbol } from "../../src/service/rename.ts";
import { escapeIdentifierText } from "../../src/service/util.ts";

/** Renames the identifier at the "|" and returns the resulting document */
function rename(contentWithCursor: string, newName: string): string | undefined {
	const offset = contentWithCursor.indexOf("|");
	const [doc, sf] = ensureDocAndSourceFile(contentWithCursor.replace("|", ""));
	const edit = renameSymbol(doc, sf, doc.positionAt(offset), newName);
	return edit ? TextDocument.applyEdits(doc, edit.changes![doc.uri]) : undefined;
}

void describe("Rename", () => {
	void test("renames all mentions of a node", () => {
		expect(rename('graph { |a -- b; "a" -- c }', "x")).toBe("graph { x -- b; x -- c }");
	});

	const names: [newName: string, expected: string][] = [
		["foo bar", '"foo bar"'],
		["foo-bar", '"foo-bar"'],
		["node", '"node"'],
		['say "hi" "you"', String.raw`"say \"hi\" \"you\""`],
		["-1.5", "-1.5"],
		["日本", "日本"],
		// Already valid DOT
		['"foo bar"', '"foo bar"'],
		["<<b>x</b>>", "<<b>x</b>>"],
		// Only looks like DOT
		['"a" b', String.raw`"\"a\" b"`],
		['"a', String.raw`"\"a"`],
		["<a", '"<a"'],
	];
	for (const [newName, expected] of names) {
		void test(`uses ${expected} for ${newName}`, () => {
			expect(rename("graph { |a }", newName)).toBe(`graph { ${expected} }`);
		});
	}

	void test("renames quoted identifiers", () => {
		expect(rename('graph { |"my node" -- b; "my node" }', "x")).toBe("graph { x -- b; x }");
		expect(rename('graph { |"a" -- b; a }', "x y")).toBe('graph { "x y" -- b; "x y" }');
		expect(rename('graph |"g" { a }', "x")).toBe("graph x { a }");
		expect(rename('graph { |"a" + "b"; ab }', "x")).toBe("graph { x; x }");
	});

	void test("does not replace the rest of the document", () => {
		expect(rename('graph { |"a -- b; c }', "x")).toBeUndefined();
		expect(rename("graph { |<a -- b; c }", "x")).toBeUndefined();
	});

	void test("graph, nodes and ports are independent of each other", () => {
		expect(rename("digraph |a { a -> b:a }", "x")).toBe("digraph x { a -> b:a }");
		expect(rename("digraph a { |a -> b:a }", "x")).toBe("digraph a { x -> b:a }");
	});
});

void describe("Symbols", () => {
	void test("only nodes are part of the node completion", () => {
		const content = "digraph g { a:p -> b:n; b -> ; }";
		const [doc, sf] = ensureDocAndSourceFile(content);
		const completions = getCompletions(doc, sf, doc.positionAt(content.indexOf("; }")));
		expect(completions.map(c => c.label).sort()).toEqual(["a", "b"]);
	});

	void test("completes HTML identifiers as they are", () => {
		const content = "digraph { <x y> -> ; }";
		const [doc, sf] = ensureDocAndSourceFile(content);
		const completions = getCompletions(doc, sf, doc.positionAt(content.indexOf("; }")));
		expect(completions.map(c => c.label)).toEqual(["<x y>"]);
	});

	void test("HTML, quoted and text identifiers are different nodes", () => {
		expect(rename('graph { |<b>; "<b>"; b; "b" }', "x")).toBe('graph { x; "<b>"; b; "b" }');

		const [doc, sf] = ensureDocAndSourceFile('graph { <b>; b; "b" }');
		expect(getDocumentSymbols(doc, sf)[0].children!.map(c => c.name)).toEqual(["<b>", "b"]);
	});

	void test("only consolidates edges of the same node", () => {
		const getActions = (content: string) => {
			const [doc, sf] = ensureDocAndSourceFile(content);
			const position = doc.positionAt(content.indexOf("b"));
			return getCodeActions(doc, sf, { start: position, end: position });
		};
		expect(getActions("digraph { <b> -> x; b -> y }")).toBeUndefined();
		expect(getActions('digraph { b -> x; "b" -> y }')).toHaveLength(1);
	});

	void test("ports belong to their node", () => {
		const content = "digraph { a:p -> b:p; a:p }";
		const [doc, sf] = ensureDocAndSourceFile(content);
		const references = (offset: number) =>
			findReferences(doc, sf, doc.positionAt(offset), { includeDeclaration: true }).map(
				r => r.range.start.character,
			);
		expect(references(content.indexOf("p ->"))).toEqual([12, 24]);
		expect(references(content.indexOf("p; a"))).toEqual([19]);
	});
});

void describe("escapeIdentifierText", () => {
	const cases: [text: string, expected: string][] = [
		["", '""'],
		["a_1", "a_1"],
		["n", "n"],
		["SW", "SW"],
		["über", "über"],
		["1", "1"],
		["-.5", "-.5"],
		["1.", "1."],
		["1a", '"1a"'],
		["1.2.3", '"1.2.3"'],
		[".", '"."'],
		["-", '"-"'],
		["a-b", '"a-b"'],
		["a:b", '"a:b"'],
		["Graph", '"Graph"'],
		["strict", '"strict"'],
		["a\nb\nc", '"a\nb\nc"'],
		["a\u00a0b", "a\u00a0b"],
		["\ufeffa", '"\ufeffa"'],
		[String.raw`a\nb`, String.raw`"a\nb"`],
		["a\\", String.raw`"a\\"`],
		[String.raw`a\\`, String.raw`"a\\"`],
		[String.raw`a\"b`, String.raw`"a\\\"b"`],
	];
	for (const [text, expected] of cases) {
		void test(JSON.stringify(text), () => {
			expect(escapeIdentifierText(text)).toBe(expected);
		});
	}
});
