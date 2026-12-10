import { randomBytes } from "node:crypto";
import type { Plugin } from "@opencode/plugin";
import type { SessionRequestMessage } from "@opencode/plugin/promise/session";
import { Value } from "typebox/value";
import { readConfig } from "./config.ts";
import { afterTools, messagesFor, visibleItems } from "./context.ts";
import { definition, highlight, passageLabel } from "./highlight.ts";
import { installActions } from "./opencode-action.ts";
import { References } from "./references.ts";

// OpenTUI can print a link's URL beside its label. Both stay empty; the title carries the ID.
const citation = /\[\]\(<> "hl-[\w-]{8}"\)/g;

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
		const { categories, injectHighlightAfterTools } = readConfig("opencode");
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
		const sessions = new Map<string, References>();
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
					const { results } = highlight(categories, input, ({ kind, text }) =>
						categories[kind]?.display === "inline"
							? text
							: `[](<> "hl-${randomBytes(6).toString("base64url")}")`,
					);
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
		await ctx.tool.hook("execute.before", (event) => {
			if (
				event.tool === "highlight" ||
				!event.input ||
				typeof event.input !== "object"
			)
				return;
			const refs = sessions.get(event.sessionID);
			if (!refs) return;
			const input = structuredClone(event.input) as Record<string, unknown>;
			if (refs.arguments(input)) event.input = input;
		});
		await ctx.session.hook("context", (event) => {
			event.system.push({
				type: "text",
				text: tool.promptGuidelines.join("\n"),
			});
			const refs = new References(citation);
			let trigger: string | undefined,
				formatted = false;
			const originals = new Map<string, string[]>();
			for (const msg of event.messages) {
				if (msg.role !== "tool") {
					trigger = undefined;
					formatted = false;
				}
				if (msg.role === "assistant") {
					for (const part of msg.content)
						if (
							part.type === "tool-call" &&
							part.name === "highlight" &&
							hasItems(part.input)
						)
							originals.set(
								part.id,
								part.input.items.map((item) =>
									item &&
									typeof item === "object" &&
									"text" in item &&
									typeof item.text === "string"
										? item.text
										: "",
								),
							);
				}
				if (msg.role === "tool")
					for (const part of msg.content) {
						if (part.result.type === "error") continue;
						if (part.name !== "highlight") {
							if (injectHighlightAfterTools?.includes(part.name))
								trigger = part.id;
							continue;
						}
						formatted = true;
						const input = originals.get(part.id);
						if (
							!input ||
							part.result.type !== "text" ||
							typeof part.result.value !== "string"
						)
							continue;
						let items: unknown;
						try {
							items = JSON.parse(part.result.value);
						} catch {
							continue;
						}
						if (Array.isArray(items))
							for (const [i, result] of items.entries()) {
								if (
									typeof result?.ref === "string" &&
									result.ref !== input[i] &&
									result.ref.match(citation)?.[0] === result.ref
								)
									refs.set(result.ref, "");
							}
					}
			}
			if (refs.size) sessions.set(event.sessionID, refs);
			else sessions.delete(event.sessionID);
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
									value:
										'Missing items. Call highlight with the fragments for this reply, or with {"items":[]} when there are none.',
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
					const calls = new Map<string, ReturnType<typeof messagesFor>>();
					event.messages = afterTools(event.messages, (msg) => {
						if (msg.role === "assistant")
							for (const part of msg.content)
								if (part.type === "tool-call" && part.name === "highlight")
									calls.set(part.id, messagesFor(categories, part.input));
						if (msg.role !== "tool") return;
						const extra: SessionRequestMessage[] = [];
						for (const part of msg.content) {
							if (part.name !== "highlight" || part.result.type === "error")
								continue;
							for (const { role, content } of calls.get(part.id) ?? [])
								if (role !== "developer")
									extra.push({
										role,
										content: [{ type: "text", text: content }],
									});
						}
						return extra;
					});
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
