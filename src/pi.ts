import type {
	ExtensionAPI,
	ExtensionContext,
} from "@earendil-works/pi-coding-agent";
import { Container, Text } from "@earendil-works/pi-tui";
import { readConfig } from "./config.ts";
import { definition, highlight, type Passage } from "./highlight.ts";
import { markdown } from "./markdown.ts";
import { installIntent } from "./pi-intent.ts";
import { References } from "./references.ts";

export default function (pi: ExtensionAPI) {
	const { categories, injectHighlightAfterTools } = readConfig();
	const refs = new References();
	function restore(ctx: ExtensionContext) {
		refs.clear();
		for (const entry of ctx.sessionManager.getBranch()) {
			if (entry.type !== "message") continue;
			const msg = entry.message;
			if (
				msg.role === "toolResult" &&
				msg.toolName === "highlight" &&
				!msg.isError
			)
				refs.remember(
					categories,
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
	if (injectHighlightAfterTools?.length)
		installIntent(pi, injectHighlightAfterTools);
	pi.registerTool({
		name: "highlight",
		label: "Highlight",
		...definition(categories),
		async execute(_, input) {
			const { passages, results } = highlight(categories, input);
			refs.remember(categories, passages);
			return {
				content: [{ type: "text", text: JSON.stringify(results) }],
				details: { items: passages },
			};
		},
		renderShell: "self",
		renderCall({ items }, theme, { expanded }) {
			const row = new Container();
			for (const item of Array.isArray(items) ? items : []) {
				if (!item?.kind) continue;
				const rule = categories[item.kind];
				if (rule?.display === "inline" && !rule.reject) continue;
				row.addChild(new Text(theme.fg("muted", ` spam ${item.kind}`), 0, 0));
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
