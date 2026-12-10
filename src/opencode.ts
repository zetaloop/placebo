import type { Plugin } from "@opencode/plugin";
import type { SessionRequestMessage } from "@opencode/plugin/promise/session";
import { Value } from "typebox/value";
import { readConfig } from "./config.ts";
import { afterResults, messagesFor, visibleItems } from "./context.ts";
import { definition, highlight, missingItems, passageLabel } from "./highlight.ts";
import { installActions } from "./opencode-action.ts";

function hasItems(input: unknown): input is { items: unknown[] } {
	return (
		!!input &&
		typeof input === "object" &&
		"items" in input &&
		Array.isArray(input.items)
	);
}

export default {
	id: "placebo",
	async setup(ctx) {
		const { categories, afterTools } = readConfig("opencode");
		const requests = ["context", "compaction", "title", "generate"] as const;
		for (const request of requests)
			await ctx.session.hook(request, async (event) => {
				if (
					!event.messages.some(
						(m) =>
							m.role === "tool" &&
							m.content.some(
								(p) => p.name === "highlight" && p.result.type === "content",
							),
					)
				)
					return;
				// Tool metadata survives reopening, but OpenCode leaves it out of request messages.
				const history = await ctx.session.context({
					sessionID: event.sessionID,
				});
				const stored = new Map(history.map((m) => [String(m.id), m]));
				let parent: (typeof history)[number] | undefined;
				event.messages = event.messages.map((msg) => {
					if (msg.role !== "tool") {
						parent =
							msg.role === "assistant" && msg.id
								? stored.get(msg.id)
								: undefined;
						return msg;
					}
					if (parent?.type !== "assistant") return msg;
					const calls = parent.content;
					return {
						...msg,
						content: msg.content.map((part) => {
							if (part.name !== "highlight" || part.result.type !== "content")
								return part;
							const call = calls.find(
								(p) => p.type === "tool" && p.id === part.id,
							);
							if (
								call?.type !== "tool" ||
								call.name !== "highlight" ||
								call.state.status !== "completed"
							)
								return part;
							const label = call.state.metadata?.placebo;
							if (typeof label !== "string") return part;
							const [receipt, row, ...rest] = part.result.value;
							if (
								receipt?.type !== "text" ||
								row?.type !== "text" ||
								row.text !== label
							)
								return part;
							return {
								...part,
								result: rest.length
									? { type: "content", value: [receipt, ...rest] }
									: { type: "text", value: receipt.text },
							};
						}),
					};
				});
			});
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
					const text = JSON.stringify(results);
					await actions?.apply(call, input.items);
					const labels = input.items
						.filter(({ kind }) => categories[kind]?.mask)
						.map(({ kind }) => passageLabel(kind, categories));
					if (!labels.length) return { content: text };
					const label = labels.join("\n");
					return {
						metadata: { placebo: label },
						content: [
							{ type: "text", text },
							{ type: "text", text: label },
						],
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
		if (Object.values(categories).some((rule) => rule.message))
			for (const request of requests)
				await ctx.session.hook(request, (event) => {
					event.messages = afterResults(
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
				});
		if (Object.values(categories).some((rule) => rule.mask))
			for (const request of requests)
				await ctx.session.hook(request, (event) => {
					event.messages = event.messages.map((msg) =>
						msg.role !== "assistant"
							? msg
							: {
									...msg,
									content: msg.content.map((part) =>
										part.type === "tool-call" &&
										part.name === "highlight" &&
										hasItems(part.input)
											? {
													...part,
													input: {
														...part.input,
														items: visibleItems(part.input.items, categories),
													},
												}
											: part,
									),
								},
					);
				});
		return actions?.close;
	},
} satisfies Plugin.Plugin;
