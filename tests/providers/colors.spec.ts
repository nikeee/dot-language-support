import { describe, test } from "node:test";
import { expect } from "expect";
import { TextDocument } from "vscode-languageserver-textdocument";

import { ensureDocAndSourceFile } from "../testUtils.ts";
import { getColorRepresentations, getDocumentColors } from "../../src/service/colorProvider.ts";

void describe("Reference Finding", () => {
	function getColorsSample(content: string) {
		const [doc, sf] = ensureDocAndSourceFile(content);
		const refs = getDocumentColors(doc, sf);
		expect(refs).toBeDefined();
		return refs!;
	}

	void test("should correctly return all colors ", () => {
		const refs = getColorsSample(`graph {a [color=red] b [color="#00ff00"] c [color="blue"]}`);
		expect(refs).toHaveLength(3);

		expect(refs[0]).toMatchObject({
			range: expect.objectContaining({
				start: expect.objectContaining({ character: 16, line: 0 }),
				end: expect.objectContaining({ character: 19, line: 0 }),
			}),
		});

		expect(refs[1]).toMatchObject({
			range: expect.objectContaining({
				start: expect.objectContaining({ character: 30, line: 0 }),
				end: expect.objectContaining({ character: 39, line: 0 }),
			}),
		});

		expect(refs[2]).toMatchObject({
			range: expect.objectContaining({
				start: expect.objectContaining({ character: 50, line: 0 }),
				end: expect.objectContaining({ character: 56, line: 0 }),
			}),
		});
	});

	/** Returns [source text, #rrggbbaa] of every color */
	function getColors(content: string): [string, string][] {
		const [doc, sf] = ensureDocAndSourceFile(content);
		return getDocumentColors(doc, sf)!.map(({ range, color }) => [
			doc.getText(range),
			`#${[color.red, color.green, color.blue, color.alpha]
				.map(c =>
					Math.round(c * 255)
						.toString(16)
						.padStart(2, "0"),
				)
				.join("")}`,
		]);
	}

	void test("returns every occurrence of the same color", () => {
		const [doc, sf] = ensureDocAndSourceFile("graph { a [color=red] b [color=red] }");
		expect(getDocumentColors(doc, sf)!.map(c => c.range.start.character)).toEqual([17, 31]);
	});

	void test("returns an empty list without colors", () => {
		expect(getColors("")).toEqual([]);
		expect(getColors("graph { a }")).toEqual([]);
	});

	for (const attribute of [
		"color",
		"fillcolor",
		"bgcolor",
		"fontcolor",
		"pencolor",
		"labelfontcolor",
	]) {
		void test(`supports the attribute ${attribute}`, () => {
			expect(getColors(`graph { a [${attribute}=red] }`)).toEqual([["red", "#ff0000ff"]]);
			expect(getColors(`graph { ${attribute}=red }`)).toEqual([["red", "#ff0000ff"]]);
		});
	}

	// Expected values are what Graphviz 16.1.2 renders
	const validValues: [value: string, expected: string][] = [
		["RED", "#ff0000ff"],
		["<red>", "#ff0000ff"],
		['"r"+"ed"', "#ff0000ff"],
		['"#f00"', "#ff0000ff"],
		['"#FF0000"', "#ff0000ff"],
		['"#ff000080"', "#ff000080"],
		['"0.5 1 1"', "#00ffffff"],
		['".5, 1.0,1"', "#00ffffff"],
		['"0.5 1 1 0"', "#00ffff00"],
		['"2 1 1"', "#ff0000ff"],
		["transparent", "#00000000"],
		["green", "#00ff00ff"],
		['"/green"', "#00ff00ff"],
		['"//green"', "#00ff00ff"],
		['"/x11/green"', "#00ff00ff"],
		['"/svg/green"', "#008000ff"],
	];
	for (const [value, expected] of validValues) {
		void test(`resolves ${value}`, () => {
			expect(getColors(`graph { a [color=${value}] }`)).toEqual([[value, expected]]);
		});
	}

	for (const value of [
		'"#zzz"',
		'"#f008"',
		'"#ff00"',
		'"0.5 1"',
		'"/svg/red4"',
		'"/unknown/red"',
		"nope",
		"constructor",
		"__proto__",
		'""',
	]) {
		void test(`ignores the invalid value ${value}`, () => {
			expect(getColors(`graph { a [color=${value}] }`)).toEqual([]);
		});
	}

	void test("returns every color of a color list", () => {
		expect(getColors('graph { a -- b [color="red;0.3:#0000ff:/svg/green"] }')).toEqual([
			["red", "#ff0000ff"],
			["#0000ff", "#0000ffff"],
			["/svg/green", "#008000ff"],
		]);
	});

	void describe("colorscheme", () => {
		const svg = "#008000ff";
		const x11 = "#00ff00ff";
		const cases: [content: string, expected: string[]][] = [
			["graph { a [colorscheme=svg color=green] }", [svg]],
			["graph { a [color=green][colorscheme=SVG] }", [svg]],
			['graph { a [colorscheme=svg color="//green"] }', [svg]],
			['graph { a [colorscheme=svg color="/green"] }', [x11]],
			["graph { a [colorscheme=svg color=red4] }", []],
			["graph { a [colorscheme=blues9 color=red] }", []],
			["graph { node [colorscheme=svg] a [color=green] a -- b [color=green] }", [svg, x11]],
			["graph { edge [colorscheme=svg] a [color=green] a -- b [color=green] }", [x11, svg]],
			["graph { node [colorscheme=svg] a [colorscheme=x11 color=green] }", [x11]],
			["graph { colorscheme=svg bgcolor=green a [color=green] }", [svg, x11]],
			// The order within the same element does not matter
			["graph { bgcolor=green colorscheme=svg }", [svg]],
			["graph { graph [bgcolor=green] graph [colorscheme=svg] }", [svg]],
			["graph { a [color=green] a [colorscheme=svg] }", [svg]],
			["graph { node [color=green] node [colorscheme=svg] }", [svg]],
			// Defaults only apply to elements that are created afterwards
			["graph { a [color=green] node [colorscheme=svg] }", [x11]],
			["graph { a -- b; node [colorscheme=svg] b [color=green] }", [x11]],
			["graph { subgraph cluster { bgcolor=green } colorscheme=svg }", [x11]],
			["graph { colorscheme=svg subgraph cluster { bgcolor=green } colorscheme=x11 }", [svg]],
			// These are available in every scheme
			["graph { a [colorscheme=blues9 color=black] }", ["#000000ff"]],
			["graph { a [colorscheme=blues9 color=White] }", ["#ffffffff"]],
			["graph { a [colorscheme=blues9 color=lightgrey] }", ["#d3d3d3ff"]],
			["graph { a [colorscheme=blues9 color=lightgray] }", []],
			['graph { a [colorscheme=blues9 color="//white"] }', []],
			["graph { graph [colorscheme=svg] subgraph cluster { bgcolor=green } }", [svg]],
			[
				"graph { subgraph { node [colorscheme=svg] a [color=green] } b [color=green] }",
				[svg, x11],
			],
		];
		for (const [content, expected] of cases) {
			void test(content, () => {
				expect(getColors(content).map(([, color]) => color)).toEqual(expected);
			});
		}
	});

	void describe("color representations", () => {
		/** Picks a color for `needle` and returns the label and the new document */
		function represent(content: string, needle: string, alpha = 1) {
			const [doc, sf] = ensureDocAndSourceFile(content);
			const start = content.indexOf(needle);
			const range = {
				start: doc.positionAt(start),
				end: doc.positionAt(start + needle.length),
			};
			const color = { red: 0.999, green: 0.5, blue: 0, alpha };
			const [{ label, textEdit }] = getColorRepresentations(doc, sf, color, range)!;
			return [label, textEdit && TextDocument.applyEdits(doc, [textEdit])];
		}

		void test("rounds components and adds quotes only to the document", () => {
			expect(represent("graph { a [color=red] }", "red")).toEqual([
				"#ff8000",
				'graph { a [color="#ff8000"] }',
			]);
		});

		void test("keeps the alpha component", () => {
			expect(represent("graph { a [color=red] }", "red", 0.5)).toEqual([
				"#ff800080",
				'graph { a [color="#ff800080"] }',
			]);
		});

		void test("replaces a whole quoted string including its quotes", () => {
			expect(represent('graph { a [color="red"] }', '"red"')).toEqual([
				"#ff8000",
				'graph { a [color="#ff8000"] }',
			]);
		});

		void test("does not add quotes inside of a color list", () => {
			const content = 'graph { a [color="red:blue"] }';
			expect(represent(content, "red")).toEqual([
				"#ff8000",
				'graph { a [color="#ff8000:blue"] }',
			]);
			expect(represent(content, "blue")).toEqual([
				"#ff8000",
				'graph { a [color="red:#ff8000"] }',
			]);
			expect(represent("graph { a [color=<red:blue>] }", "red")).toEqual([
				"#ff8000",
				"graph { a [color=<#ff8000:blue>] }",
			]);
		});
	});
});
