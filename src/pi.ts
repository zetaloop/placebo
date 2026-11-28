import type {
	ExtensionAPI,
	ExtensionContext,
} from "@earendil-works/pi-coding-agent";
import { Container, Text } from "@earendil-works/pi-tui";
import { readConfig } from "./config.ts";
import { Messages, visibleItems } from "./context.ts";
import {
	definition,
	highlight,
	type Passage,
	passageLabel,
} from "./highlight.ts";
import { markdown } from "./markdown.ts";
import { installActions } from "./pi-action.ts";
import { installIntent } from "./pi-intent.ts";
import { References } from "./references.ts";

export default function (pi: ExtensionAPI) {
	const { categories, injectHighlightAfterTools } = readConfig();
	const refs = new References();
	const additions = new Messages();
	function remember(id: string, passages: Passage[]) {
		refs.remember(categories, passages);
		additions.remember(id, categories, passages);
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
					(msg.details as { items: Passage[] } | undefined)?.items ?? [],
				);
		}
	}
	pi.on("session_start", (_, ctx) => restore(ctx));
	pi.on("session_tree", (_, ctx) => restore(ctx));

	pi.registerMarkdownTransformer(
		(text, { isStreaming }) => markdown(text, refs, isStreaming),
		{ messageTypes: ["assistant"] },
	);
	pi.on("tool_call", (event) => {
		if (refs.size && event.toolName !== "highlight")
			refs.arguments(event.input);
	});
	pi.on("message_end", ({ message }, ctx) => {
		if (message.role !== "assistant" || !refs.size) return;
		const content = message.content.map((part) => {
			if (part.type === "text" && !ctx.hasUI && part.text.includes("[[hl:"))
				return { ...part, text: markdown(part.text, refs) };
			if (part.type !== "toolCall" || part.name === "highlight") return part;
			const args = structuredClone(part.arguments);
			return refs.arguments(args) ? { ...part, arguments: args } : part;
		});
		if (content.some((part, i) => part !== message.content[i]))
			return { message: { ...message, content } };
	});

	if (!Object.keys(categories).length) return;
	if (Object.values(categories).some((rule) => rule.model || rule.rewind))
		installActions(pi, categories, restore);
	if (injectHighlightAfterTools?.length)
		installIntent(pi, injectHighlightAfterTools);
	if (Object.values(categories).some((rule) => rule.mask))
		pi.on("context_with_system", ({ messages }) => ({
			messages: messages.map((message) => {
				if (message.role === "assistant")
					return {
						...message,
						content: message.content.map((part) =>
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
					message.role === "toolResult" &&
					message.toolName === "highlight" &&
					message.details &&
					typeof message.details === "object" &&
					"items" in message.details &&
					Array.isArray(message.details.items)
				)
					return {
						...message,
						details: {
							...message.details,
							items: visibleItems(message.details.items, categories),
						},
					};
				return message;
			}),
		}));
	if (Object.values(categories).some((rule) => rule.message))
		pi.on("before_provider_request", ({ payload }) =>
			additions.project(payload),
		);
	pi.registerTool({
		name: "highlight",
		label: "Highlight",
		...definition(categories),
		async execute(id, input, _signal, _update, ctx) {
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
		renderShell: "self",
		renderCall({ items }, theme, { expanded, isPartial, isError }) {
			const row = new Container();
			for (const item of Array.isArray(items) ? items : []) {
				if (!item?.kind) continue;
				const label = passageLabel(
					item.kind,
					categories,
					!isPartial && !isError,
				);
				if (!label) continue;
				row.addChild(new Text(theme.fg("muted", label), 0, 0));
				if (expanded && item.text) row.addChild(new Text(item.text, 1, 0));
			}
			return row;
		},
		renderResult(result, _, theme, { isError }) {
			if (!isError) return new Container();
			const error = result.content.find((part) => part.type === "text");
			return new Text(
				theme.fg("error", error?.text ?? "Highlight failed"),
				0,
				0,
			);
		},
	});
}
