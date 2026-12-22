import { describe, test } from "node:test";
import { expect } from "expect";

import { ensureDocAndSourceFile } from "../testUtils.ts";
import { getDocumentHighlights } from "../../src/service/documentHighlight.ts";

/** Returns the start offsets of all highlights at the "|" */
function highlight(contentWithCursor: string): number[] {
	const offset = contentWithCursor.indexOf("|");
	const [doc, sf] = ensureDocAndSourceFile(contentWithCursor.replace("|", ""));
	return getDocumentHighlights(doc, sf, doc.positionAt(offset))
		.map(h => doc.offsetAt(h.range.start))
		.sort((a, b) => a - b);
}

void describe("Document highlights", () => {
	const cases: [content: string, expected: number[]][] = [
		['graph { |a -- b; "a" -- c }', [8, 16]],
		['graph { a -- b; "a|" -- c }', [8, 16]],
		["graph { a|--b; a }", [8, 14]],
		["graph { b -- |b }", [8, 13]],
		// Names are only equal if they are used for the same thing
		["graph |a { a -- b:a }", [6]],
		["graph { a:|p; a:p; b:p }", [10, 15]],
		["graph { a [|label=x]; a [label=y]; b [label=z] }", [11, 24]],
		// No symbols
		["graph { a [color=r|ed]; red }", []],
		["|graph { a }", []],
		["graph { /* | */ a }", []],
		["graph { a -- | }", []],
		["|", []],
	];
	for (const [content, expected] of cases) {
		void test(content, () => {
			expect(highlight(content)).toEqual(expected);
		});
	}
});
