import { describe, test } from "node:test";
import { expect } from "expect";

import { ensureDocAndSourceFile } from "../testUtils.ts";
import { getSemanticTokens, getSemanticTokensLegend } from "../../src/service/semanticTokens.ts";

/** Decodes the tokens to "type:text" */
function getTokens(content: string): string[] {
	const [doc, sf] = ensureDocAndSourceFile(content);
	const { data } = getSemanticTokens(doc, sf);
	const { tokenTypes } = getSemanticTokensLegend();
	expect(data.length % 5).toBe(0);

	const res: string[] = [];
	let line = 0;
	let character = 0;
	for (let i = 0; i < data.length; i += 5) {
		const [deltaLine, deltaStart, length, type, modifiers] = data.slice(i, i + 5);
		character = deltaLine === 0 ? character + deltaStart : deltaStart;
		line += deltaLine;
		expect(modifiers).toBe(0);

		const start = { line, character };
		const text = doc.getText({ start, end: { line, character: character + length } });
		expect(text).toHaveLength(length);
		res.push(`${tokenTypes[type]}:${text}`);
	}
	return res;
}

void describe("Semantic tokens", () => {
	const cases: [content: string, expected: string[]][] = [
		["", []],
		["strict digraph { }", []],
		["digraph g { a }", ["class:g", "variable:a"]],
		["graph { subgraph s { a } }", ["namespace:s", "variable:a"]],
		// Tokens have to be sorted by their position
		[
			"digraph { a, b -> c, d [color=red] }",
			[
				"variable:a",
				"variable:b",
				"variable:c",
				"variable:d",
				"property:color",
				"string:red",
			],
		],
		["graph { a:p:n }", ["variable:a", "label:p", "label:n"]],
		["graph { n:n }", ["variable:n", "label:n"]],
		["graph { rankdir=LR; x=1 }", ["property:rankdir", "string:LR", "property:x", "number:1"]],
		["graph { 1 [width=-.5] }", ["variable:1", "property:width", "number:-.5"]],
		// Quoted and HTML values are left to the syntax highlighting, since it knows their content
		[
			'graph { a ["label"="x\\n"; label=<<b>x</b>>] }',
			["variable:a", 'property:"label"', "property:label"],
		],
		["graph { <<b>x</b>> }", ["variable:<<b>x</b>>"]],
		["graph { /* a */ a // b\n}", ["variable:a"]],
		// Only the strings of a concatenation
		['graph { "a" /* x */ + /* + */ "b" }', ['variable:"a"', 'variable:"b"']],
		// Tokens must not span multiple lines
		['graph { "a\nb\r\n\r\nc" d }', ['variable:"a', "variable:b", 'variable:c"', "variable:d"]],
		// Invalid characters do not belong to the identifier that follows
		["graph { a; @ // note\n b }", ["variable:a", "variable:b"]],
		['graph { "a" + @ "b" }', ['variable:"a"', 'variable:"b"']],
		// Incomplete documents
		["digraph { a -> ; b [color=] }", ["variable:a", "variable:b", "property:color"]],
		['graph { "a" + }', ['variable:"a"']],
	];
	for (const [content, expected] of cases) {
		void test(JSON.stringify(content), () => {
			expect(getTokens(content)).toEqual(expected);
		});
	}
});
