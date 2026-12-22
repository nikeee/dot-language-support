import { describe, test } from "node:test";
import { expect } from "expect";

import { createParserWithText, ensureGraph } from "./testUtils.ts";
import type { Identifier, NodeStatement } from "../src/types.ts";

function parseSingleNode(content: string) {
	const sf = createParserWithText(content, true);
	const g = ensureGraph(sf);
	expect(sf.diagnostics).toEqual([]);
	expect(g.statements).toHaveLength(1);
	return g.statements[0] as NodeStatement;
}

function parseLabel(rawLabel: string): Identifier {
	return parseSingleNode(`graph { a [label=${rawLabel}] }`).attributes[0].assignments[0].rightId;
}

void describe("Scanner", () => {
	void describe("quoted strings", () => {
		const cases: [name: string, raw: string, expected: string][] = [
			["LF inside a string", '"x\ny"', "x\ny"],
			["CRLF inside a string", '"x\r\ny"', "x\r\ny"],
			["escaped quote", String.raw`"x\"y"`, 'x"y'],
			["escaped backslash before the closing quote", String.raw`"x\\"`, String.raw`x\\`],
			["escaped backslash and escaped quote", String.raw`"x\\\"y"`, String.raw`x\\"y`],
			["other escapes are kept", String.raw`"x\ny\l"`, String.raw`x\ny\l`],
			["line continuation using LF", '"x\\\ny"', "xy"],
			["line continuation using CRLF", '"x\\\r\ny"', "xy"],
		];

		for (const [name, raw, expected] of cases) {
			void test(name, () => {
				expect(parseLabel(raw)).toMatchObject({ concatenation: expected });
			});
		}

		void test("reports an unterminated string at its opening quote", () => {
			const content = 'graph { a [label="x] }\n';
			const sf = createParserWithText(content);
			const quote = content.indexOf('"');
			expect(sf.diagnostics[0]).toMatchObject({
				message: "Unterminated string",
				start: quote,
				end: quote + 1,
			});
		});
	});

	void describe("unicode identifiers", () => {
		for (const name of ["über", "привет", "日本", "😀", "a日1"]) {
			void test(name, () => {
				expect(parseSingleNode(`graph { ${name} }`).id.id).toMatchObject({ text: name });
			});
		}

		void test("skips a leading byte order mark", () => {
			expect(parseSingleNode("\ufeffgraph { a }").id.id).toMatchObject({ text: "a" });
		});
	});

	void describe("HTML identifiers", () => {
		void test("does not include the enclosing angle brackets", () => {
			expect(parseLabel("<b>")).toMatchObject({ htmlContent: "b" });
			expect(parseLabel("<<b>x</b>>")).toMatchObject({ htmlContent: "<b>x</b>" });
		});

		void test("is a different node than the text identifier with the same content", () => {
			const sf = createParserWithText("graph { <b>; b }", true);
			expect([...sf.symbols!.values()].map(s => s.name)).toEqual(["<b>", "b"]);
		});
	});
});
