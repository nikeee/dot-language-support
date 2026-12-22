import { describe, test } from "node:test";
import { expect } from "expect";

import { ensureDocAndSourceFile } from "./testUtils.ts";

void describe("Shape validation", () => {
	function getDiagnostics(content: string) {
		return ensureDocAndSourceFile(content)[1].diagnostics;
	}

	for (const shape of ["Mrecord", "epsf"]) {
		void test(`knows the shape ${shape}`, () => {
			expect(getDiagnostics(`graph { a [shape=${shape}] }`)).toEqual([]);
		});
	}

	for (const content of [
		"digraph { a -> { b [shape=foo] } }",
		"digraph { { b [shape=foo] } -> a }",
		"digraph { a -> { b -> { c [shape=foo] } } }",
		"digraph { { { a [shape=foo] } } }",
	]) {
		void test(`reports the unknown shape in ${content}`, () => {
			expect(getDiagnostics(content).map(d => d.message)).toEqual(['Unknown shape "foo".']);
		});
	}

	void test("does not include whitespace in the range", () => {
		const content = "graph { a [shape= /* x */ foo] }";
		const start = content.indexOf("foo");
		expect(getDiagnostics(content)).toMatchObject([{ start, end: start + 3 }]);
	});
});
