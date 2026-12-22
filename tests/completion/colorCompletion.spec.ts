import { describe, test } from "node:test";
import { expect } from "expect";

import { ensureDocAndSourceFile, getLabel } from "../testUtils.ts";
import { getCompletions } from "../../src/service/completion.ts";
import { colors } from "../../src/service/languageFacts.ts";

const allColors = Object.keys(colors);

void describe("Color completion", () => {
	void test("should provide completion for colors (trailing attribute)", () => {
		const content = `graph {
			a -- b [color=];
		}`;
		const requestOffset = content.indexOf("color=") + "color=".length;

		const [doc, sf] = ensureDocAndSourceFile(content);

		const completions = getCompletions(doc, sf, doc.positionAt(requestOffset));
		expect(completions).toBeTruthy();

		const labels = completions.map(getLabel);
		expect(labels).toEqual(allColors);
	});

	void test("should provide completion for colors (leading attribute)", () => {
		const content = `graph {
			a -- b [color=,shape=box];
		}`;
		const requestOffset = content.indexOf("color=") + "color=".length;

		const [doc, sf] = ensureDocAndSourceFile(content);

		const completions = getCompletions(doc, sf, doc.positionAt(requestOffset));
		expect(completions).toBeTruthy();

		const labels = completions.map(getLabel);
		expect(labels).toEqual(allColors);
	});

	void test("should provide completion for colors (center attribute)", () => {
		const content = `graph {
			a -- b [label="hi!",color=,shape=box];
		}`;
		const requestOffset = content.indexOf("color=") + "color=".length;

		const [doc, sf] = ensureDocAndSourceFile(content);

		const completions = getCompletions(doc, sf, doc.positionAt(requestOffset));
		expect(completions).toBeTruthy();

		const labels = completions.map(getLabel);
		expect(labels).toEqual(allColors);
	});

	void test("should provide completion for colors (center attribute with spaces)", () => {
		const content = `graph {
			a -- b [label="hi!" , color=,  shape=box];
		}`;
		const requestOffset = content.indexOf("color=") + "color=".length;

		const [doc, sf] = ensureDocAndSourceFile(content);

		const completions = getCompletions(doc, sf, doc.positionAt(requestOffset));
		expect(completions).toBeTruthy();

		const labels = completions.map(getLabel);
		expect(labels).toEqual(allColors);
	});

	void test("should provide completion for colors (center attribute with spaces and semicolons)", () => {
		const content = `graph {
			a -- b [label="hi!" ; color=;  shape=box];
		}`;
		const requestOffset = content.indexOf("color=") + "color=".length;

		const [doc, sf] = ensureDocAndSourceFile(content);

		const completions = getCompletions(doc, sf, doc.positionAt(requestOffset));
		expect(completions).toBeTruthy();

		const labels = completions.map(getLabel);
		expect(labels).toEqual(allColors);
	});

	void test("should provide completion for colors (center attribute mixed spaces and separators)", () => {
		const content = `graph {
			a -- b [label="hi!" ,color=;
				shape=box];
		}`;
		const requestOffset = content.indexOf("color=") + "color=".length;

		const [doc, sf] = ensureDocAndSourceFile(content);

		const completions = getCompletions(doc, sf, doc.positionAt(requestOffset));
		expect(completions).toBeTruthy();

		const labels = completions.map(getLabel);
		expect(labels).toEqual(allColors);
	});

	void test("should provide completion for colors (graph-level attribute)", () => {
		const content = `graph {
			color=
		}`;
		const requestOffset = content.indexOf("color=") + "color=".length;

		const [doc, sf] = ensureDocAndSourceFile(content);

		const completions = getCompletions(doc, sf, doc.positionAt(requestOffset));
		expect(completions).toBeTruthy();

		const labels = completions.map(getLabel);
		expect(labels).toEqual(allColors);
	});

	void test("should provide completion for colors (subgraph-level attribute)", () => {
		const content = `graph {
			subgraph cluster_1 {
				a -- b
				color=
			}
		}`;
		const requestOffset = content.indexOf("color=") + "color=".length;

		const [doc, sf] = ensureDocAndSourceFile(content);

		const completions = getCompletions(doc, sf, doc.positionAt(requestOffset));
		expect(completions).toBeTruthy();

		const labels = completions.map(getLabel);
		expect(labels).toEqual(allColors);
	});

	for (const attribute of ["fillcolor", "bgcolor", "fontcolor", "pencolor", "labelfontcolor"]) {
		void test(`should provide completion for the attribute ${attribute}`, () => {
			for (const content of [`graph { a [${attribute}=] }`, `graph { ${attribute}= }`]) {
				const [doc, sf] = ensureDocAndSourceFile(content);
				const offset = content.indexOf("=") + 1;
				const labels = getCompletions(doc, sf, doc.positionAt(offset)).map(getLabel);
				expect(labels).toEqual(allColors);
			}
		});
	}
});
