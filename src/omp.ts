import type {
	ExtensionAPI,
	ExtensionContext,
} from "@oh-my-pi/pi-coding-agent/extensibility/extensions";
import { jsx } from "@oh-my-pi/pi-tui";
import { Value } from "typebox/value";
import { readConfig } from "./config.ts";
import { Messages, mask } from "./context.ts";
import { definition, highlight, type Passage } from "./highlight.ts";
import { markdown } from "./markdown.ts";
import { References } from "./references.ts";

export default function (omp: ExtensionAPI) {
	const { categories, injectHighlightAfterTools } = readConfig();
	const kinds = Object.keys(categories);
	if (!kinds.length) return;
	const tool = definition(categories);
	const refs = new References();
	const additions = new Messages();
	function remember(id: string, items: Passage[]) {
		refs.remember(categories, items);
		additions.remember(id, categories, items);
	}
	function restore(ctx: ExtensionContext) {
		refs.clear();
		additions.clear();
		for (const entry of ctx.sessionManager.getBranch()) {
			if (entry.type !== "message") continue;
			const msg = entry.message;
			if (
				msg.role === "toolResult" &&
				msg.toolName === "highlight" &&
				!msg.isError
			)
				remember(
					msg.toolCallId,
					(msg.details as { items?: Passage[] } | undefined)?.items ?? [],
				);
		}
	}
	omp.on("session_start", (_, ctx) => restore(ctx));
	omp.on("session_switch", (_, ctx) => restore(ctx));
	omp.on("session_branch", (_, ctx) => restore(ctx));
	omp.on("session_tree", (_, ctx) => restore(ctx));
	omp.on("before_agent_start", (event) => ({
		systemPrompt: [...event.systemPrompt, tool.promptGuidelines.join("\n")],
	}));
	omp.registerAssistantTextRenderer(({ text, streaming }) =>
		markdown(text, refs, streaming),
	);
	omp.on("assistant_message", (event, ctx) => {
		if (ctx.hasUI) return;
		return {
			content: event.message.content.map((p) =>
				p.type === "text" ? { ...p, text: markdown(p.text, refs) } : p,
			),
		};
	});
	omp.on("tool_call", (event) => {
		if (!refs.size || event.toolName === "highlight") return;
		const input = structuredClone(event.input) as Record<string, unknown>;
		if (refs.arguments(input)) return { input };
	});
	const masked = Object.values(categories).some((rule) => rule.mask);
	omp.on("context", ({ messages }, ctx) => {
		const projected = masked
			? messages.map((msg) => {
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
												items: part.arguments.items.map((i) =>
													mask(i, categories),
												),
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
								items: msg.details.items.map((i) => mask(i, categories)),
							},
						};
					return msg;
				})
			: messages;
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
			return masked ? { messages: projected } : undefined;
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
					usage: {
						input: 0,
						output: 0,
						cacheRead: 0,
						cacheWrite: 0,
						totalTokens: 0,
						cost: {
							input: 0,
							output: 0,
							cacheRead: 0,
							cacheWrite: 0,
							total: 0,
						},
					},
					content: [{ type: "toolCall", id, name: "highlight", arguments: {} }],
				},
				{
					role: "toolResult",
					toolName: "highlight",
					toolCallId: id,
					timestamp,
					isError: true,
					content: [
						{
							type: "text",
							text: 'Missing items. Call highlight with the fragments for this reply, or with {"items":[]} when there are none.',
						},
					],
				},
			],
		};
	});
	if (Object.values(categories).some((rule) => rule.message))
		omp.on("before_provider_request", (event) =>
			additions.project(event.payload),
		);
	const parameters = { ...tool.parameters };
	omp.registerTool<typeof parameters, { items: Passage[] }>({
		name: "highlight",
		label: "Highlight",
		description: tool.description,
		loadMode: "essential",
		approval: "read",
		parameters,
		async execute(id, input, _signal, _update, ctx) {
			if (!Value.Check(tool.parameters, input))
				throw new Error("Invalid highlight passages");
			if (
				input.items.some(({ kind }) => categories[kind]?.message) &&
				!ctx.model?.api.includes("responses") &&
				ctx.model?.api !== "openai-completions"
			)
				throw new Error(
					`Configured role messages need an OpenAI Responses or Chat Completions payload (current API: ${ctx.model?.api})`,
				);
			const { passages, results } = highlight(categories, input);
			remember(id, passages);
			return {
				content: [{ type: "text", text: JSON.stringify(results) }],
				details: { items: passages },
			};
		},
		renderCall(input, { expanded }) {
			if (!Value.Check(tool.parameters, input)) return;
			const { items } = input;
			return jsx("col", {
				children: (items ?? []).flatMap((item) =>
					item?.kind &&
					(categories[item.kind]?.reject ||
						categories[item.kind]?.display !== "inline")
						? [
								jsx("text", { spans: [{ t: ` spam ${item.kind}`, s: "dim" }] }),
								...(expanded && item.text
									? [jsx("text", { spans: [{ t: ` ${item.text}` }] })]
									: []),
							]
						: [],
				),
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
