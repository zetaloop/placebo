import type { Context } from "@deepseek-ai/cordis";
import { createUserMessage } from "@deepseek-ai/dsh-llm";
import type {} from "@deepseek-ai/dsh-system-prompt";
import { defineTool } from "@deepseek-ai/dsh-tools";
import { readConfig } from "./config.ts";
import { messagesFor } from "./context.ts";
import { definition, highlight, intent } from "./highlight.ts";

declare module "@deepseek-ai/dsh-llm" {
	interface MessageSourceMap {
		placebo: { kind: "placebo" };
	}
}

export const name = "placebo";
export const inject = ["tools", "systemPrompt"];

export function apply(ctx: Context) {
	const { categories, injectHighlightAfterTools } = readConfig("dsh");
	const kinds = Object.keys(categories);
	if (!kinds.length) return;
	const tool = definition(categories);
	ctx.systemPrompt.section({
		name: "placebo:highlight",
		order: 100,
		text: tool.promptGuidelines.join("\n"),
		interpolate: false,
	});
	ctx.tools.register(
		defineTool({
			name: "highlight",
			description: tool.description,
			parameters: {
				items: {
					type: "array",
					required: true,
					items: {
						type: "object",
						additionalProperties: false,
						properties: {
							kind: { type: "string", enum: kinds, required: true },
							text: { type: "string", required: true },
						},
					},
				},
			},
			output: {
				schema: {
					type: "array",
					items: {
						type: "object",
						additionalProperties: false,
						properties: {
							ref: { type: "string" },
							response: { type: "string" },
						},
					},
				},
				render: (_, results) => [
					{ type: "text", text: JSON.stringify(results) },
				],
				presentationMeta: ({ items }) =>
					items.flatMap((item, position) =>
						categories[item.kind]?.reject ||
						categories[item.kind]?.display !== "inline"
							? [{ ...item, position }]
							: [],
					),
			},
			async execute(input) {
				return highlight(categories, input, ({ kind, text }) =>
					categories[kind]?.display === "inline" ? text : "⁕",
				).results;
			},
			presentCall: () => ({ card: "generic", title: "Highlight" }),
		}),
	);
	if (
		injectHighlightAfterTools?.length ||
		Object.values(categories).some((rule) => rule.message)
	)
		ctx.on("tools/post-execute", async (call, result, next) => {
			const decision = await next();
			if (result.isError || decision.kind !== "accept") return decision;
			const notes =
				call.name === "highlight"
					? messagesFor(categories, call.arguments).map((n) => n.content)
					: [];
			if (injectHighlightAfterTools?.includes(call.name)) notes.push(intent);
			if (!notes.length) return decision;
			return {
				...decision,
				additionalContexts: [
					...(decision.additionalContexts ?? []),
					...notes.map((text) =>
						createUserMessage({
							source: { kind: "placebo" },
							content: [{ type: "text", text }],
						}),
					),
				],
			};
		});
}
