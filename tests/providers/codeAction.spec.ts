import { describe, test } from "node:test";
import { expect } from "expect";
import { TextDocument } from "vscode-languageserver-textdocument";

import { ensureDocAndSourceFile } from "../testUtils.ts";
import { getCodeActions } from "../../src/service/codeAction.ts";
import { validateDocument } from "../../src/service/validation.ts";

/** Returns all actions at the "|" together with the document they result in */
function getActions(contentWithCursor: string) {
	const offset = contentWithCursor.indexOf("|");
	const [doc, sf] = ensureDocAndSourceFile(contentWithCursor.replace("|", ""));
	const position = doc.positionAt(offset);
	const actions = getCodeActions(doc, sf, { start: position, end: position }) ?? [];
	return {
		diagnostics: validateDocument(doc, sf),
		actions,
		results: actions.map(a => [
			a.title,
			a.kind,
			TextDocument.applyEdits(doc, a.edit!.changes![doc.uri]),
		]),
	};
}

void describe("Code actions", () => {
	void test("refactorings contain their edits", () => {
		expect(getActions("gr|aph { a -- b }").results).toEqual([
			["Convert graph to digraph", "refactor.rewrite", "digraph { a -> b }"],
		]);
		expect(getActions("graph { a -- b|; c; }").results).toEqual([
			["Remove optional semicolons", "refactor.rewrite", "graph { a -- b c }"],
		]);
		expect(getActions("graph { |a -- b; a -- c }").results).toEqual([
			[
				'Convert edges below from "a" to subgraph',
				"refactor.rewrite",
				"graph { a -- { b c }; }",
			],
		]);
	});

	void test("quick fixes contain their edits and the diagnostic", () => {
		const { actions, results, diagnostics } = getActions("graph { a -|> b; c -> d }");
		expect(results).toEqual([
			['Change "->" to "--".', "quickfix", "graph { a -- b; c -> d }"],
			["Fix all edges to match graph", "quickfix", "graph { a -- b; c -- d }"],
			["Convert graph to digraph", "quickfix", "digraph { a -> b; c -> d }"],
		]);
		expect(diagnostics).toHaveLength(2);
		for (const action of actions) expect(action.diagnostics).toEqual([diagnostics[0]]);
	});

	void test("do not need a command", () => {
		// Clients would execute the command in addition to the edit
		for (const content of ["gr|aph { a }", "graph { a -|> b }", "graph { a|; b }"]) {
			const { actions } = getActions(content);
			expect(actions).not.toHaveLength(0);
			for (const action of actions) expect(action.command).toBeUndefined();
		}
	});
});
