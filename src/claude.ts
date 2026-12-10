import { json } from "node:stream/consumers";
import { readConfig } from "./config.ts";
import { messagesFor } from "./context.ts";
import { intent } from "./highlight.ts";

const ours = (name: string) =>
	name === "mcp__plugin_placebo_placebo__highlight" ||
	name === "mcp__placebo__highlight";

const event = (await json(process.stdin)) as {
	hook_event_name: "PostToolBatch";
	tool_calls: {
		tool_name: string;
		tool_input: unknown;
		tool_response: string | { type: string; text?: string }[];
	}[];
};
const { categories, afterTools } = readConfig("claude");
const inputs = event.tool_calls.flatMap((call) => {
	if (!ours(call.tool_name)) return [];
	const text =
		typeof call.tool_response === "string"
			? call.tool_response
			: call.tool_response?.find((p) => p.type === "text")?.text;
	if (!text) return [];
	// PostToolBatch exposes the serialized result but no success flag.
	try {
		return Array.isArray(JSON.parse(text)) ? [call.tool_input] : [];
	} catch {
		return [];
	}
});
const notes = messagesFor(categories, ...inputs).map((n) => n.content);
if (
	Object.keys(categories).length &&
	!inputs.length &&
	event.tool_calls.some((c) => afterTools.includes(c.tool_name))
)
	notes.push(intent);
if (notes.length)
	console.log(
		JSON.stringify({
			hookSpecificOutput: {
				hookEventName: event.hook_event_name,
				additionalContext: notes.join("\n\n"),
			},
		}),
	);
