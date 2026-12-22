import {
	type DocumentHighlight,
	DocumentHighlightKind,
	type Position,
} from "vscode-languageserver-types";

import { findIdentifierAtOffset } from "../checker.ts";
import type { DocumentLike } from "../index.ts";
import type { SourceFile } from "../types.ts";
import { syntaxNodesToRanges } from "./util.ts";

export function getDocumentHighlights(
	doc: DocumentLike,
	sourceFile: SourceFile,
	position: Position,
): DocumentHighlight[] {
	if (!sourceFile.symbols) throw "sourceFile is not bound";

	const symbol = findIdentifierAtOffset(sourceFile, doc.offsetAt(position))?.symbol;
	if (!symbol) return [];

	const mentions = [symbol.firstMention, ...(symbol.references ?? [])];
	return syntaxNodesToRanges(doc, sourceFile, mentions).map(range => ({
		range,
		kind: DocumentHighlightKind.Text,
	}));
}
