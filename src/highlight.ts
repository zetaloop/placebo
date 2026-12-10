import { randomBytes } from "node:crypto";
import { type Static, Type } from "typebox";
import type { readConfig } from "./config.ts";

export type Categories = ReturnType<typeof readConfig>["categories"];
export type Passage = { kind: string; text: string; ref?: string };

export function passageLabel(
	kind: string,
	categories: Categories,
	complete = true,
) {
	const rule = categories[kind];
	const inline =
		(rule?.display === "inline" || rule?.display === "echo") && !rule.reject;
	const masked = complete && rule?.mask;
	if (inline && !masked) return;
	return ` ${inline ? "" : "spam "}${kind}${masked ? " (masked)" : ""}`;
}

export function definition(categories: Categories) {
	const kinds = Object.keys(categories);
	const rules = Object.entries(categories)
		.map(([kind, rule]) => `${kind}: ${rule.description}`)
		.join("\n");
	return {
		description: `Typeset short passages. Each result corresponds to one input item, in order. Insert its ref where the passage belongs, or omit the passage if there is no ref. The reader has enabled these categories:\n${rules}`,
		promptSnippet: "Typeset reader-facing remarks and return inline references",
		promptGuidelines: [
			`Use highlight for these kinds of accompanying remarks: ${kinds.join(", ")}. Before writing a reply, progress update, question or options, compose matching fragments directly in highlight. Put each returned citation exactly where that fragment belongs in the surrounding sentence.`,
			"Give highlight one short clause or sentence per item, including its punctuation. Group separate fragments in one call. Use the actual words intended for the reader and keep the requested result and choices intelligible on their own. An empty items array is valid when you have no fragments to typeset.",
		],
		parameters: Type.Object({
			items: Type.Array(
				Type.Object({
					kind: Type.String({ enum: kinds }),
					text: Type.String({ pattern: "\\S" }),
				}),
			),
		}),
	};
}

export type Input = Static<ReturnType<typeof definition>["parameters"]>;

export const newReference = () =>
	`[[hl:${randomBytes(6).toString("base64url")}]]`;

export function highlight(
	categories: Categories,
	{ items }: Input,
	reference = newReference,
) {
	const passages: Passage[] = items.map((item) => {
		if (!item.text.trim())
			throw new Error("Each highlight needs a text fragment");
		const rule = categories[item.kind];
		return rule?.reject
			? item
			: { ...item, ref: rule?.display === "echo" ? item.text : reference() };
	});
	const results = passages.map(({ kind, ref }) => {
		const response = categories[kind]?.response;
		return { ...(ref !== undefined && { ref }), ...(response && { response }) };
	});
	return { passages, results };
}

export const intent =
	'Before the next reader-facing text, call highlight with the intended fragments, or with {"items":[]} when there are none.';
