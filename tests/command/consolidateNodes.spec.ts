import { describe, test } from "node:test";
import { expect } from "expect";
import { TextDocument } from "vscode-languageserver-textdocument";

import { ensureDocAndSourceFile, ensureGraph } from "../testUtils.ts";
import * as ConsolidateDescendantsCommand from "../../src/service/command/ConsolidateDescendantsCommand.ts";
import { commandIds, getCodeActions } from "../../src/service/codeAction.ts";
import type { ExecutableCommand } from "../../src/service/command/common.ts";

void describe("Consolidate graph command execution", () => {
	void test("should correclty consolidate descendents", () => {
		const content = `graph{a -- b;a -- c;}`;
		const expected = `graph{a -- { b c };}`;

		const [doc, sf] = ensureDocAndSourceFile(content);
		const pg = ensureGraph(sf);

		const start = pg.statements[0].pos;
		const end = pg.statements[0].pos;

		const range = {
			start: doc.positionAt(start),
			end: doc.positionAt(end),
		};

		const actions = getCodeActions(doc, sf, range, undefined);

		expect(actions).toBeDefined();
		if (!actions) throw "Just for the type checker";
		expect(actions).toHaveLength(1);
		expect(actions[0]).toBeDefined();

		const command = actions[0] as ExecutableCommand<unknown[]>;

		const execution = ConsolidateDescendantsCommand.execute(doc, sf, command);

		expect(execution).toBeDefined();
		if (!execution) throw "Just for the type checker";

		expect(execution.edit.changes).toBeDefined();
		if (!execution.edit.changes) throw "Just for the type checker";

		const edits = execution.edit.changes[doc.uri];
		expect(edits).toBeDefined();
		if (!edits) throw "Just for the type checker";

		const actual = TextDocument.applyEdits(doc, edits);

		expect(actual).toEqual(expected);
	});

	void test("should correclty consolidate descendents (leading assigment statement)", () => {
		const content = `graph{node[shape=box];a -- b;a -- c;}`;
		const expected = `graph{node[shape=box];a -- { b c };}`;

		const [doc, sf] = ensureDocAndSourceFile(content);
		const pg = ensureGraph(sf);

		const start = pg.statements[1].pos;
		const end = pg.statements[1].pos;

		const range = {
			start: doc.positionAt(start),
			end: doc.positionAt(end),
		};

		const actions = getCodeActions(doc, sf, range, undefined);

		expect(actions).toBeDefined();
		if (!actions) throw "Just for the type checker";
		expect(actions).toHaveLength(1);
		expect(actions[0]).toBeDefined();

		const command = actions[0] as ExecutableCommand<unknown[]>;

		const execution = ConsolidateDescendantsCommand.execute(doc, sf, command);

		expect(execution).toBeDefined();
		if (!execution) throw "Just for the type checker";

		expect(execution.edit.changes).toBeDefined();
		if (!execution.edit.changes) throw "Just for the type checker";

		const edits = execution.edit.changes[doc.uri];
		expect(edits).toBeDefined();
		if (!edits) throw "Just for the type checker";

		const actual = TextDocument.applyEdits(doc, edits);

		expect(actual).toEqual(expected);
	});

	void test("should offer code action", () => {
		const content = `graph{a -- b;a -- c;}`;

		const [doc, sf] = ensureDocAndSourceFile(content);
		const pg = ensureGraph(sf);

		const start = pg.statements[0].pos;
		const end = pg.statements[0].pos;

		const range = {
			start: doc.positionAt(start),
			end: doc.positionAt(end),
		};

		const actions = getCodeActions(doc, sf, range, undefined);
		expect(actions).toBeDefined();
		if (!actions) throw "Just for the type checker";

		const firstAction = actions[0];
		expect(firstAction).toBeDefined();
		if (!firstAction) throw "Just for the type checker";

		expect(firstAction.command).toEqual(commandIds.ConsolidateDescendants);
		expect(firstAction.arguments).toBeDefined();
		expect(firstAction.arguments).toHaveLength(2);
		expect(firstAction.title).toBeDefined();
	});

	void test("should offer code action (leading assigment statement)", () => {
		const content = `graph{node[shape=box];a -- b;a -- c;}`;

		const [doc, sf] = ensureDocAndSourceFile(content);
		const pg = ensureGraph(sf);

		const start = pg.statements[1].pos;
		const _end = pg.statements[1].pos;

		const range = {
			start: doc.positionAt(start),
			end: doc.positionAt(start),
		};

		const actions = getCodeActions(doc, sf, range, undefined);
		expect(actions).toBeDefined();
		if (!actions) throw "Just for the type checker";

		const firstAction = actions[0];
		expect(firstAction).toBeDefined();
		if (!firstAction) throw "Just for the type checker";

		expect(firstAction.command).toEqual(commandIds.ConsolidateDescendants);
		expect(firstAction.arguments).toBeDefined();
		expect(firstAction.arguments).toHaveLength(2);
		expect(firstAction.title).toBeDefined();
	});

	/** Applies the action offered for the first "a" and returns the new document */
	function consolidate(content: string): string | undefined {
		const [doc, sf] = ensureDocAndSourceFile(content);
		const position = doc.positionAt(content.indexOf(" a") + 1);
		const actions = getCodeActions(doc, sf, { start: position, end: position });
		const command = actions?.find(a => a.command === commandIds.ConsolidateDescendants);
		if (!command) return undefined;
		const execution = ConsolidateDescendantsCommand.execute(
			doc,
			sf,
			command as ExecutableCommand<unknown[]>,
		);
		return TextDocument.applyEdits(doc, execution!.edit.changes![doc.uri]);
	}

	void test("only consolidates edges that use the same port", () => {
		expect(consolidate("digraph { a:p -> b; a:q -> c }")).toBeUndefined();
		expect(consolidate("digraph { a -> b; a:q -> c }")).toBeUndefined();
		expect(consolidate("digraph { a:p:n -> b; a:p:s -> c }")).toBeUndefined();
		expect(consolidate("digraph { a:p -> b; a:q -> c; a:p -> d }")).toBe(
			"digraph { a:p -> { b d }; a:q -> c; }",
		);
	});

	void test("does not remove comments", () => {
		expect(consolidate("digraph { a -> b\n// note\na -> c }")).toBeUndefined();
		expect(consolidate("digraph { a -> b; a /* x */ -> c }")).toBeUndefined();
		expect(consolidate("digraph { a -> b; a -> c // x\n a -> d }")).toBe(
			"digraph { a -> { b c }; // x\n a -> d }",
		);
	});

	void test("creates valid documents", () => {
		// The brackets of the second statement would be left over
		expect(consolidate("digraph { a -> b; a -> c [] }")).toBeUndefined();
		// The removed terminator separates x and d
		expect(consolidate("digraph { a -> b x a -> c;d }")).toBe("digraph { a -> { b c } x d }");
	});

	void test("does not lose ports of the targets", () => {
		// Ports are ignored for nodes inside of a subgraph
		expect(consolidate("digraph { a -> b:p; a -> c }")).toBeUndefined();
		expect(consolidate("digraph { a -> b; a -> c:p; a -> d }")).toBe(
			"digraph { a -> { b d }; a -> c:p; }",
		);
	});

	void test("does not merge multiple edges to the same node", () => {
		expect(consolidate("digraph { a -> b; a -> b }")).toBeUndefined();
		expect(consolidate("digraph { a -> b; a -> { c; { b } } }")).toBeUndefined();
		expect(consolidate("digraph { a -> b; a -> b; a -> c }")).toBe(
			"digraph { a -> { b c }; a -> b; }",
		);
	});

	void test("separates the statements around a removed subgraph target", () => {
		expect(consolidate("digraph { a -> b x a -> { c };d }")).toBe(
			"digraph { a -> { b { c } } x d }",
		);
	});
});
