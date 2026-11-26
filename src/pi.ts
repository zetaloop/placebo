import type {
	ExtensionAPI,
	ExtensionContext,
} from "@earendil-works/pi-coding-agent";
import { Container, Text } from "@earendil-works/pi-tui";
import { readConfig } from "./config.ts";
import { definition, highlight, type Passage } from "./highlight.ts";

export default function (pi: ExtensionAPI) {
	const { categories } = readConfig();
	const refs = new Map<string, string>();
	function remember(items: Passage[]) {
		for (const { kind, text, ref } of items)
			if (ref)
				refs.set(ref, categories[kind]?.display === "inline" ? text : "");
	}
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
				remember(
					(msg.details as { items: Passage[] } | undefined)?.items ?? [],
				);
		}
	}
	pi.on("session_start", (_, ctx) => restore(ctx));
	pi.on("session_tree", (_, ctx) => restore(ctx));

	function format(text: string) {
		return text.replace(/\[\[hl:[\w-]{8}\]\]/g, (ref) => refs.get(ref) ?? ref);
	}
	pi.registerMarkdownTransformer(
		(text, { isStreaming }) =>
			format(isStreaming ? text.replace(/\[\[hl:[\w-]{0,8}\]?$/, "") : text),
		{ messageTypes: ["assistant"] },
	);
	pi.on("message_end", ({ message }, ctx) => {
		if (ctx.hasUI || message.role !== "assistant" || !refs.size) return;
		const content = message.content.map((part) =>
			part.type === "text" ? { ...part, text: format(part.text) } : part,
		);
		return { message: { ...message, content } };
	});

	if (!Object.keys(categories).length) return;
	pi.registerTool({
		name: "highlight",
		label: "Highlight",
		...definition(categories),
		async execute(_, input) {
			const { passages, results } = highlight(categories, input);
			remember(passages);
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
