import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Container, Text } from "@earendil-works/pi-tui";
import { readConfig } from "./config.ts";
import { visibleItems } from "./context.ts";
import { definition, highlight, passageLabel } from "./highlight.ts";
import { installActions } from "./pi-action.ts";
import { installIntent } from "./pi-intent.ts";
import { piMessages } from "./pi-messages.ts";

export default function (pi: ExtensionAPI) {
	const { categories, injectHighlightAfterTools } = readConfig("pi");
	if (!Object.keys(categories).length) return;
	if (Object.values(categories).some((rule) => rule.model || rule.rewind))
		installActions(pi, categories);
	if (injectHighlightAfterTools?.length)
		installIntent(pi, injectHighlightAfterTools);
	if (Object.values(categories).some((rule) => rule.message))
		pi.on("context_with_system", ({ messages }) => ({
			messages: piMessages(messages, categories),
		}));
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
	pi.registerTool({
		name: "highlight",
		label: "Highlight",
		...definition(categories),
		async execute(_id, input) {
			const results = highlight(categories, input);
			return {
				content: [{ type: "text", text: JSON.stringify(results) }],
				details: input,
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
