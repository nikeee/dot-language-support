import { describe, test } from "node:test";
import { expect } from "expect";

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
});
