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
});
