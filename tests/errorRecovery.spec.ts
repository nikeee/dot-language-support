import { describe, test } from "node:test";
import { expect } from "expect";

import { createParserWithText, ensureDocAndSourceFile, ensureGraph } from "./testUtils.ts";
import { skipTrivia } from "../src/scanner.ts";
import { hover } from "../src/service/hover.ts";
import { syntaxKind } from "../src/types.ts";

void describe("Error Recovery", () => {
	void describe("attribute statement without attribute list", () => {
		for (const keyword of ["graph", "node", "edge"]) {
			void test(`"${keyword}" without "[" does not crash binding`, () => {
				const [, sf] = ensureDocAndSourceFile(`graph { ${keyword} }`);

				const g = ensureGraph(sf);
				expect(g.statements).toHaveLength(1);

				const statement = g.statements[0];
				expect(statement).toMatchObject({ kind: syntaxKind.AttributeStatement });
				expect(sf.diagnostics.length).toBeGreaterThan(0);
			});
		}

		void test("attributes are an empty list instead of undefined", () => {
			const sf = createParserWithText("graph { edge }");
			const g = ensureGraph(sf);

			const statement = g.statements[0];
			expect(statement.kind).toBe(syntaxKind.AttributeStatement);
			expect((statement as { attributes: unknown }).attributes).toHaveLength(0);
		});

		void test("terminator is still parsed", () => {
			const sf = createParserWithText("graph { node; }");
			const g = ensureGraph(sf);

			expect(g.statements[0]).toMatchObject({
				kind: syntaxKind.AttributeStatement,
				terminator: expect.objectContaining({ kind: syntaxKind.SemicolonToken }),
			});
		});
	});

	void describe("incomplete input does not swallow the following token", () => {
		for (const id of ['"a" +', "a:p:"]) {
			void test(`"${id}" before "}"`, () => {
				const [, sf] = ensureDocAndSourceFile(`graph { ${id} }`);
				expect(sf.diagnostics).toHaveLength(1);
				// The error is at the closing brace, which still closes the graph
				expect(sf.diagnostics[0].start).toBe(`graph { ${id} `.length);
			});
		}

		void test("only quoted strings can be concatenated", () => {
			const [, sf] = ensureDocAndSourceFile(`graph { "a" + b }`);
			expect(sf.diagnostics).toHaveLength(1);
			expect([...sf.symbols!.keys()]).toEqual(["a", "b"]);
		});

		void test("complete compass ports are still accepted", () => {
			const [, sf] = ensureDocAndSourceFile(`graph { a:n -- b:p:se -- c:p:"n" -- d:p:_ }`);
			expect(sf.diagnostics).toEqual([]);
		});
	});

	void describe("carriage returns", () => {
		void test("skipTrivia terminates on a lone CR", () => {
			expect(skipTrivia("a\rb", 1)).toBe(2);
		});

		void test("skipTrivia handles CRLF, lone CR and mixed runs", () => {
			expect(skipTrivia("a\r\nb", 1)).toBe(3);
			expect(skipTrivia("a\r\r\rb", 1)).toBe(4);
			expect(skipTrivia("a\r \r\n\tb", 1)).toBe(6);
			expect(skipTrivia("a\r", 1)).toBe(2);
		});

		void test("hover on a document with CR line endings terminates", () => {
			const content = "graph {\ra -- b\r}";
			const [doc, sf] = ensureDocAndSourceFile(content);

			const g = ensureGraph(sf);
			expect(g.statements).toHaveLength(1);

			// getStart() -> skipTrivia() used to loop forever on the lone CR in front of "a"
			const h = hover(doc, sf, doc.positionAt(content.indexOf("a --")));
			expect(h?.contents).toBe("(node) a");
		});
	});

	void test("trailing content is covered up to its last character", () => {
		for (const trailing of ["x", "foo bar"]) {
			const content = `graph {}${trailing}`;
			const [, sf] = ensureDocAndSourceFile(content);
			expect(sf.diagnostics).toMatchObject([{ start: 8, end: content.length }]);
		}
	});

	void test("a dot without digits is not a number", () => {
		for (const id of [".", "-."]) {
			const [, sf] = ensureDocAndSourceFile(`graph { ${id} }`);
			expect(sf.diagnostics.length).toBeGreaterThan(0);
			expect(ensureGraph(sf).statements).toHaveLength(0);
		}
		const [, sf] = ensureDocAndSourceFile("graph { .5 -.5 5. -5. }");
		expect(sf.diagnostics).toEqual([]);
		expect([...sf.symbols!.keys()]).toEqual([".5", "-.5", "5.", "-5."]);
	});

	void test("reports unterminated comments at their start", () => {
		for (const content of ["graph { a /* foo }", "graph { a } /* foo", "/* foo *", "/*/"]) {
			const [, sf] = ensureDocAndSourceFile(content);
			const start = content.indexOf("/*");
			expect(sf.diagnostics[0]).toMatchObject({
				message: "Unterminated comment",
				start,
				end: start + 2,
			});
		}
		expect(ensureDocAndSourceFile("graph { a /* foo */ }")[1].diagnostics).toEqual([]);
	});
});
