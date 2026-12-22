import { describe, test } from "node:test";
import { expect } from "expect";
import { TextDocument } from "vscode-languageserver-textdocument";
import type { TextEdit } from "vscode-languageserver-types";

import { ensureDocAndSourceFile, getLabel } from "../testUtils.ts";
import { getCompletions } from "../../src/service/completion.ts";
import { attributes } from "../../src/service/languageFacts.ts";

void describe("Attribute completion", () => {
	function invokeIndex(content: string) {
		return (location: string) => {
			const requestOffset = content.indexOf(location) + location.length;
			expect(requestOffset).toBeGreaterThan(-1);
			return requestOffset;
		};
	}

	void test("should provide completion for attributes (empty list)", () => {
		const content = `graph {
			node_name_a -- node_name_b [];
		}`;
		const requestOffset = invokeIndex(content)("["); // cursor is at space between [ and ]

		const [doc, sf] = ensureDocAndSourceFile(content);

		const completions = getCompletions(doc, sf, doc.positionAt(requestOffset));

		const labels = completions.map(getLabel);
		expect(labels).toEqual(attributes);
		expect(labels).not.toContain("node_name_a");
		expect(labels).not.toContain("node_name_b");
	});

	void test("should provide completion for attributes (empty list, a lot of whitespace)", () => {
		const content = `graph {
			node_name_a -- node_name_b [    ];
		}`;

		const requestOffset = invokeIndex(content)("[  ");

		const [doc, sf] = ensureDocAndSourceFile(content);

		const completions = getCompletions(doc, sf, doc.positionAt(requestOffset));

		const labels = completions.map(getLabel);
		expect(labels).toEqual(attributes);
		expect(labels).not.toContain("node_name_a");
		expect(labels).not.toContain("node_name_b");
	});

	void test("should provide completion for attributes (preceding item)", () => {
		const content = `graph {
			node_name_a -- node_name_b [color=blue,];
		}`;
		const requestOffset = invokeIndex(content)("color=blue,");

		const [doc, sf] = ensureDocAndSourceFile(content);

		const completions = getCompletions(doc, sf, doc.positionAt(requestOffset));

		const labels = completions.map(getLabel);
		expect(labels).toEqual(attributes);
		expect(labels).not.toContain("node_name_a");
		expect(labels).not.toContain("node_name_b");
	});

	void test("should provide completion for attributes (preceding item, leading whitespace)", () => {
		const content = `graph {
			node_name_a -- node_name_b [color=blue, ];
		}`;
		const requestOffset = invokeIndex(content)("color=blue, ");

		const [doc, sf] = ensureDocAndSourceFile(content);

		const completions = getCompletions(doc, sf, doc.positionAt(requestOffset));

		const labels = completions.map(getLabel);
		expect(labels).toEqual(attributes);
		expect(labels).not.toContain("node_name_a");
		expect(labels).not.toContain("node_name_b");
	});

	void test("should provide completion for attributes (preceding item, leading whitespace, line break)", () => {
		const content = `graph {
			node_name_a -- node_name_b [color=blue,
			];
		}`;
		const requestOffset = invokeIndex(content)("color=blue,\n\t\t\t");

		const [doc, sf] = ensureDocAndSourceFile(content);

		const completions = getCompletions(doc, sf, doc.positionAt(requestOffset));

		const labels = completions.map(getLabel);
		expect(labels).toEqual(attributes);
		expect(labels).not.toContain("node_name_a");
		expect(labels).not.toContain("node_name_b");
	});

	void test("should provide completion for attributes (empty list, first container)", () => {
		const content = `graph {
			node_name_a -- node_name_b [] [shape=box];
		}`;
		const requestOffset = invokeIndex(content)("[");

		const [doc, sf] = ensureDocAndSourceFile(content);

		const completions = getCompletions(doc, sf, doc.positionAt(requestOffset));

		const labels = completions.map(getLabel);
		expect(labels).toEqual(attributes);
		expect(labels).not.toContain("node_name_a");
		expect(labels).not.toContain("node_name_b");
	});

	void test("should provide completion for attributes (empty list, a lot of whitespace, first container)", () => {
		const content = `graph {
			node_name_a -- node_name_b [    ] [shape=box];
		}`;

		const requestOffset = invokeIndex(content)("[  ");

		const [doc, sf] = ensureDocAndSourceFile(content);

		const completions = getCompletions(doc, sf, doc.positionAt(requestOffset));

		const labels = completions.map(getLabel);
		expect(labels).toEqual(attributes);
		expect(labels).not.toContain("node_name_a");
		expect(labels).not.toContain("node_name_b");
	});

	void test("should provide completion for attributes (preceding item, first container)", () => {
		const content = `graph {
			node_name_a -- node_name_b [color=blue,] [shape=box];
		}`;
		const requestOffset = invokeIndex(content)("color=blue,");

		const [doc, sf] = ensureDocAndSourceFile(content);

		const completions = getCompletions(doc, sf, doc.positionAt(requestOffset));

		const labels = completions.map(getLabel);
		expect(labels).toEqual(attributes);
		expect(labels).not.toContain("node_name_a");
		expect(labels).not.toContain("node_name_b");
	});

	void test("should provide completion for attributes (preceding item, leading whitespace, first container)", () => {
		const content = `graph {
			node_name_a -- node_name_b [color=blue, ] [shape=box];
		}`;
		const requestOffset = invokeIndex(content)("color=blue, ");

		const [doc, sf] = ensureDocAndSourceFile(content);

		const completions = getCompletions(doc, sf, doc.positionAt(requestOffset));

		const labels = completions.map(getLabel);
		expect(labels).toEqual(attributes);
		expect(labels).not.toContain("node_name_a");
		expect(labels).not.toContain("node_name_b");
	});

	void test("should provide completion for attributes (preceding item, leading whitespace, line break, first container)", () => {
		const content = `graph {
			node_name_a -- node_name_b [color=blue,
			] [shape=box];
		}`;
		const requestOffset = invokeIndex(content)("color=blue,\n\t\t\t");

		const [doc, sf] = ensureDocAndSourceFile(content);

		const completions = getCompletions(doc, sf, doc.positionAt(requestOffset));

		const labels = completions.map(getLabel);
		expect(labels).toEqual(attributes);
		expect(labels).not.toContain("node_name_a");
		expect(labels).not.toContain("node_name_b");
	});

	void test("should provide completion for attributes (after a semicolon)", () => {
		const content = "graph { a [color=red;] }";
		const [doc, sf] = ensureDocAndSourceFile(content);
		const offset = invokeIndex(content)(";");
		const labels = getCompletions(doc, sf, doc.positionAt(offset)).map(getLabel);
		expect(labels).toEqual(attributes);
	});

	void test("knows all documented attributes", () => {
		for (const attribute of [
			"TBbalance",
			"beautify",
			"class",
			"cluster",
			"linelength",
			"oneblock",
			"radius",
			"rank",
		]) {
			expect(attributes).toContain(attribute);
		}
	});

	/** Applies the completion for `attribute` at the "|" */
	function complete(contentWithCursor: string, attribute: string) {
		const offset = contentWithCursor.indexOf("|");
		const [doc, sf] = ensureDocAndSourceFile(contentWithCursor.replace("|", ""));
		const item = getCompletions(doc, sf, doc.positionAt(offset)).find(
			c => c.label === attribute,
		);
		if (!item) return undefined;
		return TextDocument.applyEdits(doc, [item.textEdit as TextEdit]);
	}

	void test("replaces a partially typed attribute", () => {
		expect(complete("graph { a [co|] }", "color")).toBe("graph { a [color=] }");
		expect(complete("graph { a [co|, x=y] }", "color")).toBe("graph { a [color=, x=y] }");
		expect(complete("graph { a [x=y co|] }", "color")).toBe("graph { a [x=y color=] }");
		expect(complete("graph { a -- b [co|] }", "color")).toBe("graph { a -- b [color=] }");
		expect(complete("graph { node [co|] }", "color")).toBe("graph { node [color=] }");
	});

	void test("does not add a second equals sign", () => {
		expect(complete("graph { a [co|=red] }", "color")).toBe("graph { a [color=red] }");
		expect(complete("graph { a [co|lor = red] }", "shape")).toBe("graph { a [shape = red] }");
	});

	void test("attributes without a value do not create nodes", () => {
		const [, sf] = ensureDocAndSourceFile("graph { a [foo]; b }");
		expect([...sf.symbols!.keys()]).toEqual(["a", "b"]);
		expect(sf.diagnostics).toHaveLength(1);
	});

	void test("an unclosed bracket does not swallow the next statement", () => {
		const [, sf] = ensureDocAndSourceFile("graph { a [\n b -- c }");
		expect([...sf.symbols!.keys()].sort()).toEqual(["a", "b", "c"]);
	});

	void test("does not replace an attribute after the cursor", () => {
		expect(complete("graph { a [x=y,\n  |\n  color=red] }", "shape")).toBe(
			"graph { a [x=y,\n  shape=\n  color=red] }",
		);
		expect(complete("graph { a [ | color=red] }", "shape")).toBe(
			"graph { a [ shape= color=red] }",
		);
		expect(complete("graph { a [|color=red] }", "shape")).toBe("graph { a [shape=color=red] }");
	});

	void test("an unclosed bracket does not swallow a node list", () => {
		for (const [content, expected] of [
			["graph { a [\n b, c -- d }", ["a", "b", "c", "d"]],
			["graph { a [\n b, c [color=red] }", ["a", "b", "c"]],
			["graph { a [\n b, c; d }", ["a", "b", "c", "d"]],
			["graph { a [\n b, c }", ["a", "b", "c"]],
			["graph { a [foo, bar] }", ["a"]],
			["graph { a [foo, bar, x=y] }", ["a"]],
			["graph { a [foo,] }", ["a"]],
		] as const) {
			const [, sf] = ensureDocAndSourceFile(content);
			expect([...sf.symbols!.keys()].sort()).toEqual(expected);
		}
	});
});
