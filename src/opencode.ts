import type { Plugin } from "@opencode/plugin";
import type { SessionRequestMessage } from "@opencode/plugin/promise/session";
import { Value } from "typebox/value";
import { readConfig } from "./config.ts";
import { afterResults, maskFor, messagesFor } from "./context.ts";
import { definition, highlight, missingItems } from "./highlight.ts";
import { installActions } from "./opencode-action.ts";

export default {
	id: "placebo",
	async setup(ctx) {
		const { categories, afterTools } = readConfig("opencode");
		const requests = ["context", "compaction", "title", "generate"] as const;
		if (!Object.keys(categories).length) return;
		const tool = definition(categories);
		const actions = Object.values(categories).some(
			(rule) => rule.model || rule.rewind,
		)
			? await installActions(ctx, categories)
			: undefined;
		await ctx.tool.transform((editor) =>
			editor.add({
				name: "highlight",
				description: tool.description,
				input: { ...tool.parameters },
				options: { codemode: false },
				async execute(input, call) {
					if (!Value.Check(tool.parameters, input))
						throw new Error("Invalid highlight passages");
					const results = highlight(categories, input);
					await actions?.apply(call, input.items);
					// The receipt pairs with the input by position, so it must reach the model whole.
					return {
						content: JSON.stringify(results),
						metadata: { truncated: false },
					};
				},
			}),
		);
		await ctx.session.hook("context", (event) => {
			event.system.push({
				type: "text",
				text: tool.promptGuidelines.join("\n"),
			});
			let trigger: string | undefined,
				formatted = false;
			if (!afterTools.length) return;
			for (let i = event.messages.length - 1; i >= 0; i--) {
				const msg = event.messages[i];
				if (msg?.role !== "tool") break;
				for (const part of msg.content) {
					if (part.result.type === "error") continue;
					if (part.name === "highlight") formatted = true;
					else if (!trigger && afterTools.includes(part.name))
						trigger = part.id;
				}
			}
			if (trigger && !formatted && Object.hasOwn(event.tools, "highlight")) {
				const id = `call_highlight_${trigger}`;
				event.messages.push(
					{
						role: "assistant",
						content: [{ type: "tool-call", id, name: "highlight", input: {} }],
					},
					{
						role: "tool",
						content: [
							{
								type: "tool-result",
								id,
								name: "highlight",
								result: {
									type: "error",
									value: missingItems,
								},
							},
						],
					},
				);
			}
		});
		if (Object.values(categories).some((rule) => rule.message || rule.mask))
			for (const request of requests)
				await ctx.session.hook(request, (event) => {
					const annotated = afterResults(
						event.messages,
						(m) => m.role === "tool",
						(batch, parent) => {
							if (parent?.role !== "assistant") return [];
							const completed = new Set(
								batch.flatMap((m) =>
									m.content
										.filter(
											(p) =>
												p.name === "highlight" && p.result.type !== "error",
										)
										.map((p) => p.id),
								),
							);
							const inputs = parent.content.flatMap((p) =>
								p.type === "tool-call" &&
								p.name === "highlight" &&
								completed.has(p.id)
									? [p.input]
									: [],
							);
							const extra: SessionRequestMessage[] = [];
							for (const { role, content } of messagesFor(
								categories,
								...inputs,
							))
								if (role !== "developer")
									extra.push({
										role,
										content: [{ type: "text", text: content }],
									});
							return extra;
						},
					);
					const masks = new Map<
						string,
						NonNullable<ReturnType<typeof maskFor>>
					>();
					event.messages = annotated.map((msg) => {
						if (msg.role !== "tool") masks.clear();
						if (msg.role === "assistant") {
							const content = msg.content.map((p) => {
								if (p.type !== "tool-call" || p.name !== "highlight") return p;
								const mask = maskFor(p.input, categories);
								if (!mask) return p;
								masks.set(p.id, mask);
								return { ...p, input: mask.input };
							});
							return masks.size ? { ...msg, content } : msg;
						}
						if (msg.role === "tool" && masks.size)
							return {
								...msg,
								content: msg.content.map((p) => {
									const mask = p.name === "highlight" && masks.get(p.id);
									if (!mask) return p;
									if (
										p.result.type === "text" &&
										typeof p.result.value === "string"
									)
										return {
											...p,
											result: {
												...p.result,
												value: mask.receipt(p.result.value),
											},
										};
									return p;
								}),
							};
						return msg;
					});
				});
		return actions?.close;
	},
} satisfies Plugin.Plugin;
