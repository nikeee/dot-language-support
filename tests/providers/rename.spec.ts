import { describe, test } from "node:test";
import { expect } from "expect";
import { TextDocument } from "vscode-languageserver-textdocument";

import { ensureDocAndSourceFile } from "../testUtils.ts";
import { getCodeActions } from "../../src/service/codeAction.ts";
import { getCompletions } from "../../src/service/completion.ts";
import { getDocumentSymbols } from "../../src/service/documentSymbol.ts";
import { findReferences } from "../../src/service/reference.ts";
import { prepareRename, renameSymbol } from "../../src/service/rename.ts";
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

	void test("does not merge adjacent identifiers", () => {
		expect(rename('graph { a"|x"; "x" }', "y")).toBe('graph { a"y"; y }');
		expect(rename('graph { |"x"日 }', "y")).toBe('graph { "y"日 }');
		expect(rename('graph { |"x".5 }', "1")).toBe('graph { "1".5 }');
		// The neighbor is renamed as well
		expect(rename('graph { |"x""x" }', "y")).toBe('graph { "y""y" }');
		expect(rename("graph { |<x><x> }", "y")).toBe('graph { "y""y" }');
		expect(rename('digraph { |"x"->"x" }', "y")).toBe("digraph { y->y }");
		expect(rename('graph { a--|"x"--b }', "y")).toBe("graph { a--y--b }");
	});

	void test("does not replace the rest of the document", () => {
		expect(rename('graph { |"a -- b; c }', "x")).toBeUndefined();
		expect(rename("graph { |<a -- b; c }", "x")).toBeUndefined();
	});

	void test("renames terminated identifiers at the end of an incomplete document", () => {
		expect(rename('graph { a -- |"b"', "x")).toBe("graph { a -- x");
		expect(rename("graph { a -- |<b>", "x")).toBe("graph { a -- x");
		expect(rename('graph { |"a" + "b', "x")).toBeUndefined();
	});

	void test("does not remove invalid characters and comments in front of the identifier", () => {
		expect(rename("graph { @ /* note */ |a }", "x")).toBe("graph { @ /* note */ x }");
		expect(rename('graph { b -|"a" }', "x")).toBe("graph { b -x }");
	});

	void test("graph, nodes and ports are independent of each other", () => {
		expect(rename("digraph |a { a -> b:a }", "x")).toBe("digraph x { a -> b:a }");
		expect(rename("digraph a { |a -> b:a }", "x")).toBe("digraph a { x -> b:a }");
	});
});

void describe("Prepare rename", () => {
	/** Returns the text that will be replaced and the placeholder */
	function prepare(contentWithCursor: string): [text: string, placeholder: string] | undefined {
		const offset = contentWithCursor.indexOf("|");
		const [doc, sf] = ensureDocAndSourceFile(contentWithCursor.replace("|", ""));
		const res = prepareRename(doc, sf, doc.positionAt(offset));
		return res && [doc.getText(res.range), res.placeholder];
	}

	const cases: [content: string, expected: [text: string, placeholder: string] | undefined][] = [
		["graph { |foo -- b }", ["foo", "foo"]],
		["graph { f|oo -- b }", ["foo", "foo"]],
		["graph { foo|--b }", ["foo", "foo"]],
		['graph { a -- "my| node" }', ['"my node"', "my node"]],
		['graph { "my node"| }', ['"my node"', "my node"]],
		["graph { |<<b>x</b>> }", ["<<b>x</b>>", "<<b>x</b>>"]],
		["graph g| { a }", ["g", "g"]],
		// The identifier on the right wins
		['graph { "a"|"b" }', ['"b"', "b"]],
		// Not renamable
		["graph { a:p| }", undefined],
		["graph { a [col|or=red] }", undefined],
		["graph { a [color=r|ed] }", undefined],
		["gr|aph { a }", undefined],
		['graph { "a| }', undefined],
		// Whitespace and comments belong to the following node
		["graph { | a }", undefined],
		["graph { /* | */ a }", undefined],
		["|", undefined],
	];
	for (const [content, expected] of cases) {
		void test(content, () => {
			expect(prepare(content)).toEqual(expected);
			expect(rename(content, "x") !== undefined).toBe(expected !== undefined);
		});
	}

	void test("confirming the placeholder does not change the name", () => {
		for (const id of [
			'"\\"a\\""',
			'"<a>"',
			'"node"',
			'"a b"',
			"<a>",
			"a",
			'"a\\\\"',
			'"<a" + ">"',
		]) {
			const content = `graph { ${id} }`;
			const placeholder = prepare(`graph { |${id} }`)![1];
			// Concatenations are joined, but it is still the same node
			const expected = content.replace('" + "', "");
			expect(rename(`graph { |${id} }`, placeholder)).toBe(expected);
		}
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
