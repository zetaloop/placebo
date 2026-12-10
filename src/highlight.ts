import { type Static, Type } from "typebox";
import type { readConfig } from "./config.ts";

export type Categories = ReturnType<typeof readConfig>["categories"];

export function passageLabel(
	kind: string,
	categories: Categories,
	complete = true,
) {
	const rule = categories[kind];
	const inline = rule?.display === "echo";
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
		description: `Typeset short passages. Results match the input items in order. Insert each ref verbatim in your reply. An item with aside: true is already shown as a side note; do not repeat it in your reply. If neither field is present, omit the passage. Enabled categories:\n${rules}`,
		promptSnippet: "Typeset reader-facing remarks",
		promptGuidelines: [
			`Use highlight for these kinds of accompanying remarks: ${kinds.join(", ")}. Before writing a reply, progress update, question, or options, pass matching passages to highlight. Place returned citation markers only in reader-facing Markdown replies, never in tool arguments.`,
			"Pass one short clause or sentence per item, including its punctuation, and batch separate passages in a single call. Write the exact words intended for the reader while keeping the surrounding prose and choices self-contained.",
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

export const citation = (position: number) => `[](<> "hl-${position}")`;

export function highlight(
	categories: Categories,
	{ items }: Input,
	reference = citation,
) {
	return items.map(({ kind, text }, i) => {
		if (!text.trim()) throw new Error("Each highlight needs a text fragment");
		const rule = categories[kind];
		if (!rule) throw new Error(`Unknown highlight category: ${kind}`);
		const feedback = rule.response ? { response: rule.response } : {};
		switch (rule.display) {
			case "aside":
				return { aside: true, ...feedback };
			case "reject":
				return feedback;
			case "cite":
				return { ref: reference(i + 1), ...feedback };
			case "echo":
				return { ref: text, ...feedback };
			default:
				return { ref: rule.display.text, ...feedback };
		}
	});
}

export const intent =
	'Before the next reader-facing text, call highlight with any matching passages, or with {"items":[]} if there are none.';

export const missingItems =
	'Missing items. Call highlight with any matching passages for this reply, or with {"items":[]} if there are none.';
