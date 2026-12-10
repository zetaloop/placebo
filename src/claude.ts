import { json } from "node:stream/consumers";
import { readConfig } from "./config.ts";
import { intent } from "./highlight.ts";

const ours = (name: string) =>
	name === "mcp__plugin_placebo_placebo__highlight" ||
	name === "mcp__placebo__highlight";

const event = (await json(process.stdin)) as {
	hook_event_name: "PostToolBatch";
	tool_calls: { tool_name: string }[];
};
const { categories, injectHighlightAfterTools } = readConfig("claude");
if (
	Object.keys(categories).length &&
	!event.tool_calls.some((c) => ours(c.tool_name)) &&
	event.tool_calls.some((c) => injectHighlightAfterTools?.includes(c.tool_name))
)
	console.log(
		JSON.stringify({
			hookSpecificOutput: {
				hookEventName: event.hook_event_name,
				additionalContext: intent,
			},
		}),
	);
