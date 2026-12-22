import type {
	Color,
	ColorInformation,
	ColorPresentation,
	Range,
} from "vscode-languageserver-types";

import { findNodeAtOffset, getIdentifierText } from "../checker.ts";
import type { DocumentLike } from "../index.ts";
import { type ColorInfo, type Identifier, type SourceFile, syntaxKind } from "../types.ts";
import * as languageFacts from "./languageFacts.ts";
import { getStart, syntaxNodeToRange } from "./util.ts";

const defaultColorScheme = "x11";

/** Brewer color schemes are not supported. */
const colorSchemes = new Map<string, Map<string, string>>([
	[defaultColorScheme, new Map(Object.entries(languageFacts.colors))],
	["svg", new Map(Object.entries(languageFacts.svgColors))],
]);

/** Graphviz resolves these before looking at the color scheme */
const schemeIndependentColorNames = new Set(["black", "white", "lightgrey"]);

const transparentColorNames = new Set(["transparent", "none", "invis"]);

export function getDocumentColors(
	doc: DocumentLike,
	sourceFile: SourceFile,
): ColorInformation[] | undefined {
	return sourceFile.colors?.flatMap(c => getColorInformation(doc, sourceFile, c));
}

export function getColorRepresentations(
	doc: DocumentLike,
	sourceFile: SourceFile,
	color: Color,
	range: Range,
): ColorPresentation[] | undefined {
	if (!color || !range) return undefined;

	// The label is displayed in the color picker, the quotes are only relevant for the document
	const label = getColorStringFromColor(color);
	const newText = isInsideOfString(doc, sourceFile, range) ? label : `"${label}"`;
	return [{ label, textEdit: { range, newText } }];
}

/** Entries of a color list are only a part of a string (or HTML string), so they must not be quoted again. */
function isInsideOfString(doc: DocumentLike, sf: SourceFile, range: Range): boolean {
	if (!sf.graph) return false;

	const offset = doc.offsetAt(range.start);
	const node = findNodeAtOffset(sf.graph, offset);
	return (
		(node?.kind === syntaxKind.QuotedTextIdentifier ||
			node?.kind === syntaxKind.HtmlIdentifier) &&
		getStart(sf, node) < offset
	);
}

function getColorInformation(
	doc: DocumentLike,
	sf: SourceFile,
	{ node, scheme }: ColorInfo,
): ColorInformation[] {
	const text = getIdentifierText(node);

	if (!/[:;]/.test(text)) {
		const color = parseColor(text, scheme);
		return color ? [{ range: syntaxNodeToRange(doc, sf, node), color }] : [];
	}

	const textStart = getTextStart(sf, node, text);
	if (textStart === undefined) return [];

	// Color list, for example "red;0.3:blue". The number is the fraction used by the color.
	const res: ColorInformation[] = [];
	let start = textStart;
	for (const entry of text.split(":")) {
		const colorText = entry.split(";", 1)[0];
		const color = parseColor(colorText, scheme);
		if (color) {
			res.push({
				range: {
					start: doc.positionAt(start),
					end: doc.positionAt(start + colorText.length),
				},
				color,
			});
		}
		start += entry.length + 1;
	}
	return res;
}

/**
 * Offset of the identifier's text in the document. `undefined` if the text is not contiguous in
 * the document, because it contains escapes or concatenations.
 */
function getTextStart(sf: SourceFile, node: Identifier, text: string): number | undefined {
	const start = getStart(sf, node) + 1; // skip opening quote
	return sf.content.startsWith(text, start) && start + text.length + 1 === node.end
		? start
		: undefined;
}

/**
 * Ref: https://graphviz.org/docs/attr-types/color/
 */
function parseColor(text: string, scheme: string | undefined): Color | undefined {
	return text.startsWith("#")
		? parseHexColor(text)
		: (parseHsvColor(text) ?? parseNamedColor(text, scheme));
}

function parseHexColor(text: string): Color | undefined {
	let hex = text.substring(1);
	if (!/^(?:[\da-f]{3}|[\da-f]{6}|[\da-f]{8})$/i.test(hex)) return undefined;

	if (hex.length === 3) hex = hex.replace(/./g, "$&$&");

	const component = (index: number) =>
		Number.parseInt(hex.substring(index * 2, index * 2 + 2), 16) / 255;
	return {
		red: component(0),
		green: component(1),
		blue: component(2),
		alpha: hex.length === 8 ? component(3) : 1,
	};
}

/** "H S V" or "H S V A", separated by spaces and/or commas. Values are in the range [0-1]. */
function parseHsvColor(text: string): Color | undefined {
	const parts = text.trim().split(/[\s,]+/);
	if (parts.length < 3 || parts.length > 4) return undefined;
	if (!parts.every(p => /^(?:\d+\.?\d*|\.\d+)$/.test(p))) return undefined;

	const [hue, saturation, value, alpha = 1] = parts.map(p => Math.min(Number(p), 1));
	const component = (n: number) => {
		const k = (n + hue * 6) % 6;
		return value - value * saturation * Math.max(0, Math.min(k, 4 - k, 1));
	};
	return { red: component(5), green: component(3), blue: component(1), alpha };
}

/** "name", "/name" (always X11), "//name" (current scheme) or "/scheme/name" */
function parseNamedColor(text: string, currentScheme: string | undefined): Color | undefined {
	let scheme = currentScheme;
	let name = text.toLowerCase();

	if (name.startsWith("/")) {
		const separator = name.indexOf("/", 1);
		if (separator < 0) scheme = defaultColorScheme;
		else if (separator > 1) scheme = name.substring(1, separator);
		name = name.substring(Math.max(separator, 0) + 1);
	} else if (schemeIndependentColorNames.has(name)) {
		scheme = defaultColorScheme;
	}

	const hex = colorSchemes.get(scheme || defaultColorScheme)?.get(name);
	if (hex === undefined) return undefined;

	return transparentColorNames.has(name)
		? { red: 0, green: 0, blue: 0, alpha: 0 }
		: parseHexColor(hex);
}

function getColorStringFromColor(c: Color): string {
	const components = [c.red, c.green, c.blue];
	if (c.alpha < 1) components.push(c.alpha);
	return `#${components.map(componentToHex).join("")}`;
}

function componentToHex(component: number): string {
	return Math.round(component * 255)
		.toString(16)
		.padStart(2, "0");
}
