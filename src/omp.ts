import type { ExtensionAPI } from "@oh-my-pi/pi-coding-agent/extensibility/extensions";
import { jsx } from "@oh-my-pi/pi-tui";
import { Value } from "typebox/value";
import { readConfig } from "./config.ts";
import { visibleItems } from "./context.ts";
import {
	definition,
	highlight,
	type Input,
	missingItems,
	passageLabel,
} from "./highlight.ts";
import { emptyUsage, piMessages } from "./pi-messages.ts";

export default function (omp: ExtensionAPI) {
	const { categories, injectHighlightAfterTools } = readConfig("omp");
	const kinds = Object.keys(categories);
	if (!kinds.length) return;
	const tool = definition(categories);
	omp.on("before_agent_start", (event) => ({
		systemPrompt: [...event.systemPrompt, tool.promptGuidelines.join("\n")],
	}));
	const masked = Object.values(categories).some((rule) => rule.mask);
	const annotate = Object.values(categories).some((rule) => rule.message);
	omp.on("context", ({ messages }, ctx) => {
		const context = annotate ? piMessages(messages, categories) : messages;
		const projected = masked
			? context.map((msg) => {
					if (msg.role === "assistant")
						return {
							...msg,
							content: msg.content.map((part) =>
								part.type === "toolCall" &&
								part.name === "highlight" &&
								Array.isArray(part.arguments.items)
									? {
											...part,
											arguments: {
												...part.arguments,
												items: visibleItems(part.arguments.items, categories),
											},
										}
									: part,
							),
						};
					if (
						msg.role === "toolResult" &&
						msg.toolName === "highlight" &&
						msg.details &&
						typeof msg.details === "object" &&
						"items" in msg.details &&
						Array.isArray(msg.details.items)
					)
						return {
							...msg,
							details: {
								...msg.details,
								items: visibleItems(msg.details.items, categories),
							},
						};
					return msg;
				})
			: context;
		let trigger: { id: string; timestamp: number } | undefined;
		if (
			injectHighlightAfterTools?.length &&
			ctx.model &&
			omp.getActiveTools().includes("highlight")
		) {
			for (let i = messages.length - 1; i >= 0; i--) {
				const msg = messages[i];
				if (
					msg?.role === "assistant" &&
					(msg.stopReason === "aborted" || msg.stopReason === "error")
				)
					continue;
				if (msg?.role !== "toolResult") break;
				if (msg.isError) continue;
				if (msg.toolName === "highlight") {
					trigger = undefined;
					break;
				}
				if (!trigger && injectHighlightAfterTools.includes(msg.toolName))
					trigger = {
						id: `call_highlight_${msg.toolCallId.split("|", 1)[0]}`,
						timestamp: msg.timestamp,
					};
			}
		}
		if (!trigger || !ctx.model)
			return projected !== messages ? { messages: projected } : undefined;
		const { id, timestamp } = trigger;
		return {
			messages: [
				...projected,
				{
					role: "assistant",
					api: ctx.model.api,
					provider: ctx.model.provider,
					model: ctx.model.id,
					timestamp,
					stopReason: "toolUse",
					usage: emptyUsage(),
					content: [{ type: "toolCall", id, name: "highlight", arguments: {} }],
				},
				{
					role: "toolResult",
					toolName: "highlight",
					toolCallId: id,
					timestamp,
					isError: true,
					content: [{ type: "text", text: missingItems }],
				},
			],
		};
	});
	const parameters = { ...tool.parameters };
	omp.registerTool<typeof parameters, Input>({
		name: "highlight",
		label: "Highlight",
		description: tool.description,
		loadMode: "essential",
		approval: "read",
		parameters,
		async execute(_id, input) {
			if (!Value.Check(tool.parameters, input))
				throw new Error("Invalid highlight passages");
			const results = highlight(categories, input);
			return {
				content: [{ type: "text", text: JSON.stringify(results) }],
				details: input,
			};
		},
		renderCall(input, { expanded, isPartial }) {
			if (!Value.Check(tool.parameters, input)) return;
			const { items } = input;
			return jsx("col", {
				children: items.flatMap((item) => {
					const label = passageLabel(item.kind, categories, !isPartial);
					if (!label) return [];
					return [
						jsx("text", { spans: [{ t: label, s: "dim" }] }),
						...(expanded
							? [jsx("text", { spans: [{ t: ` ${item.text}` }] })]
							: []),
					];
				}),
			});
		},
		renderResult(result) {
			if (result.details?.items) return;
			return jsx("text", {
				spans: [
					{
						t:
							result.content.find((part) => part.type === "text")?.text ??
							"Highlight failed",
						s: "error",
					},
				],
			});
		},
	});
}
